import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {applyExact, paths} from './kenji-3322-upload.mjs';
import {pins, runUpload, settingsParity} from './line-direct-slip-upload.mjs';

const sha = x => createHash('sha256').update(x).digest('hex');
// The fixture carries the real anchors but is not a whole program; the real
// bundle is syntax-checked by the release run itself.
const syntax = () => {};
const baseId = '11111111-1111-4111-8111-111111111111', newId = '22222222-2222-4222-8222-222222222222';
const deploymentId = '33333333-3333-4333-8333-333333333333';
const sourceSha = 'a'.repeat(40);

// A small stand-in for the live bundle that carries the three real anchors.
function fixture({withMap = true} = {}) {
  const base = '// ไทย 🔎\nasync function f(env, event, options, analysis, source, proofId, hold, contextText, recentContext) {\n' +
    pins.patches.map(h => h.before).join('\n  }\n') + '\n  }\n}\n';
  let code = base;
  const patches = pins.patches.map(h => { const offset = code.indexOf(h.before); code = code.replace(h.before, () => h.after); return {...h, offset}; });
  const other = Buffer.from('export const art = 1;\n');
  const manifest = {...pins, patches, baseline_version: baseId, baseline_deployment: deploymentId, source_merge_sha: sourceSha,
    baseline_sha256: sha(base), candidate_sha256: sha(code),
    baseline_module_sha256: {[pins.module]: sha(base), 'home-art.mjs': sha(other)}};
  const bindings = [{name: 'LINE_SLIP_EVIDENCE', type: 'r2_bucket', bucket_name: 'b'}, {name: 'LINE_TOKEN', type: 'secret_text'}];
  const version = id => ({id, annotations: {}, resources: {script: {etag: id, handlers: ['fetch']},
    script_runtime: {compatibility_date: '2026-07-02', compatibility_flags: [], usage_model: 'standard'}, bindings}});
  const mod = (name, bytes, type = 'application/javascript+module') => ({name, content_type: type, content_base64: Buffer.from(bytes).toString('base64')});
  const state = {posts: [], uploaded: null, deployments: [{id: deploymentId, created_on: '2026-12-21T17:57:54Z', versions: [{version_id: baseId, percentage: 100}]}],
    list: [{id: baseId}], settings: {bindings, compatibility_date: '2026-07-02', compatibility_flags: [], usage_model: 'standard'},
    baseModules: [mod(pins.module, base), mod('home-art.mjs', other),
      ...(withMap ? [mod(pins.module + '.map', '{"version":3}', 'application/source-map')] : [])]};
  const call = async (path, method = 'GET', body) => {
    if (method === 'POST') {
      assert.equal(path, paths.upload);
      state.posts.push(body);
      const metadata = JSON.parse(body.get('metadata'));
      const modules = [];
      for (const [name, value] of body) if (name !== 'metadata') modules.push(mod(name, Buffer.from(await value.arrayBuffer()), value.type));
      state.uploaded = {metadata, modules};
      return {id: newId};
    }
    if (path === paths.deployment) return {deployments: state.deployments};
    if (path === paths.settings) return state.settings;
    if (path === paths.list) return {items: state.list};
    if (path === paths.version(baseId)) return version(baseId);
    if (path === paths.artifact(baseId)) return {id: baseId, main_module: pins.module, modules: state.baseModules};
    if (path === paths.version(newId)) return {...version(newId), annotations: state.uploaded.metadata.annotations};
    if (path === paths.artifact(newId)) return {id: newId, main_module: state.uploaded.metadata.main_module, modules: state.uploaded.modules};
    assert.fail('unexpected read ' + path);
  };
  return {manifest, state, call, base, code};
}
const run = (f, phases = []) => runUpload({approve: async () => {}, save: r => phases.push(r.phase), syntax, call: f.call, manifest: f.manifest});

test('real manifest: reviewed anchors, hashes and scope', () => {
  assert.equal(pins.pull_request, 3748);
  assert.equal(pins.worker, 'member-dashboard-chat-worker');
  assert.equal(pins.module, 'guide-notification-entry.js');
  assert.match(pins.source_merge_sha, /^[a-f0-9]{40}$/);
  assert.equal(pins.baseline_module_sha256[pins.module], pins.baseline_sha256);
  assert.equal(pins.patches.length, 3);
  for (const h of pins.patches) { assert.equal(sha(h.before), h.before_sha256); assert.equal(sha(h.after), h.after_sha256); }
  const after = pins.patches.map(h => h.after).join('\n');
  assert.match(after, /options\.acceptedOnly === true && !partialTransferEvidence/);
  assert.match(after, /sourceContext: "direct_user_image_without_context", acceptedOnly: true/);
  assert.match(after, /direct_image_analysis_failed/);
  // The wordless image stays a follow-up candidate when it is not a slip.
  assert.match(after, /const candidate = await storeDirectUserImageCandidate\(env, event\);/);
  assert.throws(() => applyExact(Buffer.from('other bundle'), pins), /baseline entry drift/);
});

test('uploads one inactive version: only the entry changes, bindings inherit, traffic untouched', async () => {
  for (const withMap of [true, false]) {
    const f = fixture({withMap}), phases = [];
    const receipt = await run(f, phases);
    assert.equal(f.state.posts.length, 1);
    assert.deepEqual(phases, ['preflight', 'upload-attempted-outcome-unknown', 'uploaded-not-promoted', 'upload-readback-complete']);
    assert.equal(receipt.candidate_version, newId);
    assert.equal(receipt.traffic_change_requested, false);
    assert.equal(receipt.source_map, withMap ? 'realigned' : 'none');
    const {metadata, modules} = f.state.uploaded;
    assert.equal(metadata.main_module, pins.module);
    assert.deepEqual(metadata.bindings, [{name: 'LINE_SLIP_EVIDENCE', type: 'inherit'}, {name: 'LINE_TOKEN', type: 'inherit'}]);
    assert.equal(metadata.annotations['workers/commit_sha'], sourceSha);
    const sent = Object.fromEntries(modules.map(m => [m.name, Buffer.from(m.content_base64, 'base64')]));
    assert.equal(sent[pins.module].toString(), f.code);
    assert.equal(sha(sent['home-art.mjs']), f.manifest.baseline_module_sha256['home-art.mjs']);
    assert.deepEqual(Object.keys(sent).sort(), [pins.module, 'home-art.mjs', ...(withMap ? [pins.module + '.map'] : [])].sort());
    // The deployment list is never written: promotion is a separate step.
    assert.deepEqual(f.state.deployments[0].versions, [{version_id: baseId, percentage: 100}]);
  }
});

test('stops before any write when production is not the reviewed baseline', async () => {
  const cases = [
    [f => { f.state.deployments[0].versions[0].version_id = newId; }, /reviewed baseline at 100%/],
    [f => { f.state.deployments[0].versions = [{version_id: baseId, percentage: 50}, {version_id: newId, percentage: 50}]; }, /reviewed baseline at 100%/],
    [f => { f.state.deployments[0].id = newId; }, /not the reviewed baseline/],
    [f => { f.state.baseModules[1].content_base64 = Buffer.from('changed').toString('base64'); }, /baseline module drift: home-art\.mjs/],
    [f => { f.state.baseModules.push({name: 'extra.mjs', content_type: 'application/javascript+module', content_base64: ''}); }, /module set drift/],
    [f => { f.state.baseModules[0].content_base64 = Buffer.from(f.base + '\n').toString('base64'); }, /baseline module drift/],
    [f => { f.state.list.unshift({id: newId}); }, /not the latest version/],
    [f => { f.state.settings = {...f.state.settings, bindings: [...f.state.settings.bindings, {name: 'NEW_FLAG', type: 'plain_text', text: 'true'}]}; }, /live bindings differ/],
    [f => { f.manifest.release_ready = false; }, /release_ready must be true/],
  ];
  for (const [mutate, expected] of cases) {
    const f = fixture(); mutate(f);
    await assert.rejects(run(f), expected);
    assert.equal(f.state.posts.length, 0);
  }
});

test('a rejected approval makes no Cloudflare call', async () => {
  const f = fixture(); let calls = 0;
  await assert.rejects(runUpload({approve: async () => { throw new Error('not approved'); }, save: () => {}, syntax,
    call: async (...args) => { calls++; return f.call(...args); }, manifest: f.manifest}), /not approved/);
  assert.equal(calls, 0);
});

test('a candidate that does not parse is never uploaded', async () => {
  const f = fixture();
  await assert.rejects(runUpload({approve: async () => {}, save: () => {}, call: f.call, manifest: f.manifest,
    syntax: () => { throw new Error('syntax'); }}), /syntax/);
  assert.equal(f.state.posts.length, 0);
});

test('readback drift after upload fails the run and is never retried', async () => {
  const f = fixture({withMap: false});
  const call = async (path, method, body) => {
    const result = await f.call(path, method, body);
    if (path === paths.artifact(newId)) result.modules[0].content_base64 = Buffer.from('tampered').toString('base64');
    return result;
  };
  const phases = [];
  await assert.rejects(runUpload({approve: async () => {}, save: r => phases.push(r.phase), syntax, call, manifest: f.manifest}), /readback drift/);
  assert.equal(f.state.posts.length, 1);
  assert.equal(phases.at(-1), 'uploaded-not-promoted');
});

test('settings parity ignores secret values but not names', () => {
  const v = {resources: {bindings: [{name: 'S', type: 'secret_text'}], script_runtime: {compatibility_date: '2026-07-02'}}};
  settingsParity({bindings: [{name: 'S', type: 'secret_text', text: 'hidden'}], compatibility_date: '2026-07-02'}, v);
  assert.throws(() => settingsParity({bindings: [{name: 'T', type: 'secret_text'}], compatibility_date: '2026-07-02'}, v), /bindings differ/);
});

test('only an approved dispatch on main reaches the credential job; no push or traffic step', async () => {
  const {readFileSync} = await import('node:fs');
  const y = readFileSync(new URL('../.github/workflows/line-direct-slip-upload-only.yml', import.meta.url), 'utf8');
  assert.ok(!/^  push:/m.test(y));
  assert.equal(y.match(/github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main' && github.actor == 'mmdprive' && github.run_attempt == 1/g)?.length, 2);
  assert.match(y, /uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
  assert.match(y, /needs: \[contracts, production-approval\]/);
  assert.match(y, /environment: mmd-production-mutation/);
  assert.match(y, /group: \$\{\{ github\.event_name == 'workflow_dispatch' && 'deploy-member-dashboard-chat-worker-production'/);
  assert.doesNotMatch(y.split('  production-approval:')[0], /secrets\./);
  assert.doesNotMatch(y, /wrangler|versions deploy|AIRTABLE|ROUTES/);
  const driver = readFileSync(new URL('./line-direct-slip-upload.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(driver, /\/deployments['"`], *['"`]POST|percentage: *100\}\]\}\)/);
});
