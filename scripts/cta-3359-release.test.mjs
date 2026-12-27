import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadManifest, parseManifest, preserveParts, requireMemberCandidate } from './cta-3359-release.mjs';
import { sha256, createKenjiArtifactTransport } from './care-back-november-policy-release.mjs';

const member = loadManifest('member-pages-worker');
const kenji = loadManifest('member-dashboard-chat-worker');
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('only the reviewed entry points change across both pinned inventories', () => {
  for (const [spec, count, edits] of [[member, 1, ['entryHint','presentation']],
    [kenji, 19, ['privateMembership','privateMembershipSignup','privateSignup','booking','legacyPrivateLink']]]) {
    assert.equal(spec.modules.length, count);
    const changed = spec.modules.filter(m => m.before_sha256 !== m.after_sha256);
    assert.deepEqual(changed.map(m => m.name), [spec.main_module]);
    assert.deepEqual(changed[0].patches.map(p => p.id), edits);
    for (const patch of changed[0].patches) {
      assert.equal(sha256(patch.before), patch.before_sha256);
      assert.equal(sha256(patch.after), patch.after_sha256);
    }
    for (const module of spec.modules.filter(m => m !== changed[0])) assert.deepEqual(module.patches, []);
    assert.match(spec.source_map_sha256, /^[a-f0-9]{64}$/);
  }
});

test('Member Pages replacement contains the reviewed return handler verbatim', () => {
  const [hint, presentation] = member.modules[0].patches;
  const handler = read('member-pages-worker/src/red-card-liff-return.js').replace(/^export /gm, '');
  assert.equal(hint.after, '// src/red-card-liff-return.js\nconst applyCta3359LiffEntryHint = (() => {\n' +
    handler + '  return applyLiffEntryHint;\n})();\n');
  assert.equal(presentation.after, presentation.before.replace('applyRedCardLiffReturn', 'applyCta3359LiffEntryHint'));
  assert.ok(read('member-pages-worker/src/model-console-live-presentation.js').includes('return applyLiffEntryHint(request,'));
});

test('Kenji replacements agree with the reviewed booking, signup and legacy-link handlers', () => {
  const root = 'member-dashboard-chat-worker/src/';
  const next = read(root + 'kenji-line-next-action.mjs');
  const sales = read(root + 'kenji-sales-reply-v2-policy.mjs');
  const topics = read(root + 'kenji-entry-topics.mjs');
  const edits = kenji.modules.find(m => m.name === kenji.main_module).patches;
  for (const patch of edits.slice(0,3)) assert.ok((patch.id === 'privateSignup' ? sales : next).includes(patch.after));
  assert.ok(topics.includes('const ' + edits[3].after.replace(' = ', '=').replaceAll('"', "'")));
  const actual = edits[4].after.replace('text27(', 'text(').replaceAll('ROUTES2.', 'ROUTES.');
  assert.ok(next.includes(actual + '\n  const mayAppend'));
});

test('a different worker or manifest cannot be substituted', () => {
  assert.throws(() => loadManifest('payments-worker'));
  const bytes = Buffer.from(JSON.stringify({ ...kenji, baseline_version: member.baseline_version }));
  assert.throws(() => parseManifest(bytes, sha256(bytes), kenji.worker));
});

test('Kenji transport denies writes to routes, settings or another worker', async () => {
  const transport = createKenjiArtifactTransport('fixture', {allowWrites: true, request: () => assert.fail('unexpected request')});
  for (const path of ['/zones/fixture/workers/routes', '/accounts/fixture/workers/scripts/member-pages-worker/deployments']) {
    await assert.rejects(transport(path, {method: 'POST'}), /outside bounded/);
  }
});

test('Kenji requires the Member Pages candidate at 100 percent', async () => {
  const id = member.baseline_version;
  const deployment = {id: member.baseline_deployment, strategy: 'percentage'};
  await assert.rejects(requireMemberCandidate(async () => ({deployments: [{...deployment,
    versions: [{version_id: id, percentage: 50}]}]})), /100%/);
  await assert.rejects(requireMemberCandidate(async path => path.endsWith('/deployments')
    ? {deployments: [{...deployment, versions: [{version_id: id, percentage: 100}]}]}
    : {id, main_module: member.main_module, modules: []}), /inventory/);
});

const root = 'https://api.cloudflare.com/client/v4/accounts/b176eda1172b741fd2e58904cc9d77c5/workers/scripts/';
for (const fault of ['none','map','extra','missing','baseline','candidate']) {
  test('upload inventory and map checks with fixture ' + fault, async () => {
    const name = 'entry.js';
    const original = 'original';
    const updated = 'reviewed';
    const map = 'original map';
    const spec = {worker: kenji.worker, main_module: name, source_map_sha256: sha256(map),
      modules: [{name, before_sha256: sha256(original), after_sha256: sha256(updated)}]};
    const live = new FormData();
    const put = (form, key, value, type) => form.set(key, new Blob([value], {type}), key);
    if (fault !== 'missing') put(live, name, fault === 'baseline' ? '' : original, 'application/javascript+module');
    put(live, name + '.map', fault === 'map' ? '' : map, 'application/source-map');
    if (fault === 'extra') put(live, 'drift.js', original, 'application/javascript+module');
    const upload = new FormData();
    upload.set('metadata', '{}');
    put(upload, name, fault === 'candidate' ? '' : updated, 'application/javascript+module');
    let sent = 0;
    const run = preserveParts(spec, async (url, init) => {
      if (url.endsWith('/content/v2')) return new Response(live);
      sent++;
      assert.equal(await init.body.get(name + '.map').text(), map);
      assert.equal(await init.body.get(name).text(), updated);
      return new Response();
    });
    const pending = run(root + kenji.worker + '/versions?bindings_inherit=strict',
      {method: 'POST', headers: {}, body: upload});
    if (fault === 'none') await pending;
    else await assert.rejects(pending);
    assert.equal(sent, fault === 'none' ? 1 : 0);
  });
}
