import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MODE, BASE_VERSION, BASE_DEPLOYMENT, MAIN_MODULE, PATCH_MODULE, MANIFEST_PATH,
  MANIFEST_SHA256, BASE_MODULE_SHA256, CANDIDATE_MODULE_SHA256,
  readOwnerJobRequestManifest, mapReviewedSource, verifyOwnerJobRequestInventory,
  buildOwnerJobRequestModules, compileReviewedHandler, ownerJobRequestForm,
  ownerJobRequestInputs, createOwnerJobRequestTransport, releaseOwnerJobRequest,
} from './member-pages-job-board-owner-request-release.mjs';
import { sha256 } from './care-back-november-policy-release.mjs';
import { ACCOUNT, ROOT, VERSION_ROOT, uploadMetadata, versionConfiguration } from './member-pages-code-only-release.mjs';

const pinned = readOwnerJobRequestManifest();
const source = readFileSync(new URL('../' + pinned.source.path, import.meta.url), 'utf8');
const OTHER = '11111111-1111-4111-8111-111111111111';

// Real names/MIME/handler with small deterministic bodies; no production data or network.
function fixture() {
  const manifest = structuredClone(pinned);
  const modules = manifest.modules.map((p, i) => {
    const before = p.name === PATCH_MODULE ? 'const retained = true;\n' + manifest.patch.before + '\nexport { retained };\n'
      : p.content_type === 'application/source-map' ? '{"version":3,"mappings":"","sources":["unchanged.js"]}\n'
      : 'export const fixture' + i + ' = "unchanged";\n';
    const after = p.name === PATCH_MODULE ? before.replace(manifest.patch.before, manifest.patch.after) : before;
    Object.assign(p, { before_bytes: Buffer.byteLength(before), after_bytes: Buffer.byteLength(after), before_sha256: sha256(before), after_sha256: sha256(after) });
    return { name: p.name, content_type: p.content_type, content_base64: Buffer.from(before).toString('base64') };
  });
  return { manifest, artifact: { id: BASE_VERSION, main_module: MAIN_MODULE, modules } };
}

test('manifest fixes the reviewed live artifact and the raw source maps exactly to its sole compiled function', () => {
  assert.equal(sha256(readFileSync(new URL('./member-pages-job-board-owner-request-manifest.json', import.meta.url))), MANIFEST_SHA256);
  assert.equal(pinned.modules.length, 65);
  assert.equal(pinned.modules.filter(p => p.before_sha256 !== p.after_sha256).length, 1);
  const part = pinned.modules.find(p => p.name === PATCH_MODULE);
  assert.equal(part.before_sha256, BASE_MODULE_SHA256); assert.equal(part.after_sha256, CANDIDATE_MODULE_SHA256);
  assert.equal(mapReviewedSource(source), pinned.lease_handler.content);
  assert.throws(() => mapReviewedSource(source.replace('owner_job_request', 'other_job_request')), /source function drift/);
  assert.throws(() => readOwnerJobRequestManifest(Buffer.from(JSON.stringify({ ...pinned, binding_count: 61 }))), /manifest drift/);
});

test('one reversible function replacement preserves all other modules and the source map bytes and MIME', async () => {
  const { manifest, artifact } = fixture();
  const candidate = buildOwnerJobRequestModules(artifact, manifest);
  assert.equal(candidate.length, 65);
  let changed = 0;
  for (const p of candidate) {
    const old = artifact.modules.find(m => m.name === p.name);
    assert.equal(p.content_type, old.content_type);
    if (p.name === PATCH_MODULE) {
      assert.equal(p.bytes.toString(), Buffer.from(old.content_base64, 'base64').toString().replace(manifest.patch.before, manifest.patch.after));
      changed += 1;
    } else assert.deepEqual(p.bytes, Buffer.from(old.content_base64, 'base64'));
  }
  assert.equal(changed, 1);
  const bindings = Array.from({ length: 62 }, (_, i) => ({ name: 'BINDING_' + i, type: i === 0 ? 'secret_text' : 'plain_text', ...(i === 0 ? {} : { text: 'retained' }) }));
  const version = { resources: { bindings, script: { handlers: ['fetch'], placement_mode: 'off' }, script_runtime: { compatibility_date: '2026-06-20', usage_model: 'standard', migration_tag: 'retained' } } };
  const metadata = uploadMetadata(version, 'a'.repeat(40)); metadata.main_module = MAIN_MODULE;
  assert.equal(versionConfiguration(version).bindings.length, 62);
  assert.deepEqual(metadata.bindings, bindings.map(b => ({ name: b.name, type: 'inherit' })));
  assert.equal(metadata.compatibility_date, '2026-06-20'); assert.equal(metadata.migrations, undefined);
  const form = ownerJobRequestForm(candidate, metadata);
  assert.equal([...form.keys()].length, 66);
  const readback = { id: OTHER, main_module: MAIN_MODULE, modules: [] };
  for (const [name, value] of form) {
    if (name === 'metadata') continue;
    readback.modules.push({ name, content_type: value.type, content_base64: Buffer.from(await value.arrayBuffer()).toString('base64') });
  }
  const verified = verifyOwnerJobRequestInventory(readback, OTHER, manifest, 'after');
  assert.equal(verified.length, 65);
  assert.equal(verified.find(p => p.name.endsWith('.map')).content_type, 'application/source-map');
});

test('missing, added, duplicate, MIME-changed, byte-changed and ambiguous module artifacts fail closed', () => {
  const cases = [
    a => a.modules.pop(),
    a => a.modules.push({ ...a.modules[0], name: 'extra.js' }),
    a => { a.modules[1] = structuredClone(a.modules[0]); },
    a => { a.modules.find(p => p.name.endsWith('.map')).content_type = 'application/javascript+module'; },
    a => { a.modules.find(p => p.name.endsWith('.map')).content_base64 = Buffer.from('{}\n').toString('base64'); },
    a => { a.modules[0].content_base64 += '\n'; },
    a => { a.main_module = 'other.js'; },
  ];
  for (const mutate of cases) {
    const f = fixture(); mutate(f.artifact);
    assert.throws(() => buildOwnerJobRequestModules(f.artifact, f.manifest));
  }
  const f = fixture(); const module = f.artifact.modules.find(p => p.name === PATCH_MODULE);
  const code = f.manifest.patch.before + '\n' + f.manifest.patch.before;
  module.content_base64 = Buffer.from(code).toString('base64');
  Object.assign(f.manifest.modules.find(p => p.name === PATCH_MODULE), { before_bytes: Buffer.byteLength(code), before_sha256: sha256(code) });
  assert.throws(() => buildOwnerJobRequestModules(f.artifact, f.manifest), /ambiguous artifact anchor/);
});

function handlerFixture({ authorized = true, unavailable = false } = {}) {
  const calls = [];
  const handler = compileReviewedHandler(pinned, {
    internalAuthorized: () => authorized,
    fail5: (status, code) => new Response(JSON.stringify({ code }), { status }),
    safeText3: (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '',
  });
  const env = { CUSTOMER_REQUEST_MUTATION: {
    idFromName(name) { calls.push({ name }); return name; },
    get(id) { return { async fetch(url, init) {
      calls.push({ id, url, body: JSON.parse(init.body) });
      if (unavailable) throw new Error('fixture unavailable');
      return new Response('{"ok":true}', { status: 200, headers: { 'x-fixture': 'retained' } });
    } }; },
  } };
  const invoke = body => handler(new Request('https://internal.invalid/lease', { method: 'POST', body: JSON.stringify(body) }), env);
  return { calls, invoke };
}
const ownerBody = action => ({ scope: { type: 'owner_job_request', job_id: 'JOB-2026-fixture' }, action,
  operation_id: '00000000-0000-4000-8000-000000000001', mutation_fingerprint: 'a'.repeat(64) });

test('actual compiled handler keeps legacy record leases and routes approved typed leases to separate per-job objects', async () => {
  const f = handlerFixture();
  for (const action of ['begin', 'prepare', 'write_started', 'finish', 'inspect', 'reconcile']) {
    const body = ownerBody(action); if (action === 'inspect') { delete body.operation_id; delete body.mutation_fingerprint; }
    const response = await f.invoke(body);
    assert.equal(response.status, 200); assert.equal(response.headers.get('x-fixture'), 'retained');
    assert.equal(f.calls.at(-2).name, 'owner_job_request:JOB-2026-fixture');
    assert.equal(f.calls.at(-1).url, 'https://mutation/' + action);
  }
  const legacy = { action: 'resume', record_id: 'recAAAAAAAAAAAAAA', operation_id: 'legacy-operation' };
  assert.equal((await f.invoke(legacy)).status, 200);
  assert.equal(f.calls.at(-2).name, legacy.record_id);
  assert.equal(f.calls.at(-1).body.operation_id, legacy.operation_id);
});

test('actual compiled handler rejects mixed or forged scope, forbidden actions and missing proof without touching storage', async () => {
  const invalid = [
    b => { b.record_id = 'recAAAAAAAAAAAAAA'; },
    b => { b.scope.extra = true; }, b => { b.scope = null; }, b => { b.scope.type = 'other'; },
    b => { b.scope.job_id = '../job'; }, b => { b.scope.job_id = 'x'.repeat(101); },
    b => { b.action = 'resume'; }, b => { b.action = 'mark_item'; },
    b => { b.operation_id = 'short'; }, b => { b.mutation_fingerprint = 'not-a-hash'; },
  ];
  for (const mutate of invalid) {
    const f = handlerFixture(); const body = ownerBody('begin'); mutate(body);
    assert.equal((await f.invoke(body)).status, 400); assert.equal(f.calls.length, 0);
  }
  const unauthorized = handlerFixture({ authorized: false });
  assert.equal((await unauthorized.invoke(ownerBody('begin'))).status, 404); assert.equal(unauthorized.calls.length, 0);
  assert.equal((await handlerFixture({ unavailable: true }).invoke(ownerBody('begin'))).status, 503);
});

const env = () => ({ RELEASE_MODE: MODE, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'MMD-Prive/mmd-workers', GITHUB_REPOSITORY_ID: '1121397236', GITHUB_ACTOR: 'mmdprive',
  GITHUB_ACTOR_ID: '216427112', GITHUB_TRIGGERING_ACTOR: 'mmdprive', GITHUB_RUN_ID: '12345', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_SHA: 'a'.repeat(40), APPROVED_SHA: 'a'.repeat(40), GH_TOKEN: 'fixture-only',
  PRODUCTION_APPROVED: 'true', PRODUCTION_ENVIRONMENT_NAME: 'member-pages-code-only-owner', APPROVAL_REF: 'fixture-owner-approval' });

test('new mode retains exact manual main first-attempt owner approval and fixed source/artifact pins', () => {
  const input = ownerJobRequestInputs(env(), 'execute-approved');
  assert.equal(input.mode, 'execute-approved'); assert.equal(input.env.EXPECTED_VERSION, BASE_VERSION);
  assert.equal(input.env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT); assert.equal(input.env.PATCH_MANIFEST, MANIFEST_PATH);
  for (const [key, value] of Object.entries({ RELEASE_MODE: 'care-back-november', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/feature',
    GITHUB_ACTOR: 'other', GITHUB_RUN_ATTEMPT: '2', APPROVED_SHA: 'b'.repeat(40), PRODUCTION_APPROVED: 'false',
    PRODUCTION_ENVIRONMENT_NAME: 'other', EXPECTED_VERSION: OTHER, EXPECTED_DEPLOYMENT: OTHER,
    EXPECTED_MANIFEST_SHA256: '0'.repeat(64), PATCH_MANIFEST: 'other.json', CLOUDFLARE_ACCOUNT_ID: 'other' })) {
    assert.throws(() => ownerJobRequestInputs({ ...env(), [key]: value }, 'execute-approved'), key);
  }
  assert.throws(() => ownerJobRequestInputs(env(), 'promote-reviewed-upload'));
});

test('transport adds only the exact map-inclusive GET and keeps all writes under the existing strict-inherit allowlist', async () => {
  const calls = []; const request = async (url, init) => { calls.push({ url, init }); return Response.json({ success: true, result: { fixture: true } }); };
  const read = createOwnerJobRequestTransport('fixture-only', { request });
  const path = VERSION_ROOT + '/' + BASE_VERSION + '?include=modules,sourcemaps';
  await read(path); assert.equal(calls.length, 1); assert.equal(calls[0].init.redirect, 'error');
  for (const [p, options] of [
    [path, { method: 'POST' }], [path, { body: '{}' }], [path + '&extra=true', {}],
    [path.replace('member-pages-worker', 'admin-worker'), {}], [ROOT + '/versions?bindings_inherit=strict', { method: 'POST' }],
    [ROOT + '/deployments', { method: 'POST' }], [ROOT + '/script-settings', { method: 'PATCH' }],
  ]) await assert.rejects(read(p, options));
  assert.equal(calls.length, 1);
  const write = createOwnerJobRequestTransport('fixture-only', { request, allowWrites: true });
  await write(ROOT + '/versions?bindings_inherit=strict', { method: 'POST', body: new FormData() });
  await write(ROOT + '/deployments', { method: 'POST', body: '{}' });
  await assert.rejects(write(ROOT + '/versions', { method: 'POST' }));
  assert.equal(calls.length, 3);
});

test('source or native approval rejection stops before any Cloudflare request; active drift stops before writes', async () => {
  for (const gate of ['sourceCheck', 'approve']) {
    let calls = 0; let receipt;
    const io = { mode: 'execute-approved', releaseSha: 'a'.repeat(40), sourceCheck: async () => {}, approve: async () => {},
      call: async () => { calls++; throw new Error('unexpected request'); }, save: r => { receipt = r; } };
    io[gate] = async () => { throw new Error('fixture gate rejected'); };
    await assert.rejects(releaseOwnerJobRequest(io), /gate rejected/);
    assert.equal(calls, 0); assert.equal(receipt.phase, 'stopped'); assert.equal(receipt.stopped_after, 'preflight');
  }
  const calls = [];
  await assert.rejects(releaseOwnerJobRequest({ mode: 'execute-approved', releaseSha: 'a'.repeat(40), sourceCheck: async () => {}, approve: async () => {},
    call: async (path, init = {}) => { calls.push({ path, method: init.method || 'GET' }); return { deployments: [{ id: BASE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: OTHER, percentage: 100 }] }] }; },
  }), /active version drift/);
  assert.deepEqual(calls, [{ path: ROOT + '/deployments', method: 'GET' }]);
});

test('workflow uses the existing native environment and production concurrency with no selectable baseline/source', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml', import.meta.url), 'utf8');
  assert.match(workflow, /- job-board-owner-request\n/);
  assert.match(workflow, /production-approval:[\s\S]*inputs.execution_mode == 'job-board-owner-request'/);
  assert.match(workflow, /'deploy-member-pages-worker-production'/);
  const job = workflow.match(/^  job-board-owner-request-release:\s*\n[\s\S]*?(?=^  [\w-]+:|(?![\s\S]))/m)?.[0];
  assert.ok(job, 'missing job-board owner request release job');
  for (const value of ["github.event_name == 'workflow_dispatch'", "github.ref == 'refs/heads/main'", 'github.run_attempt == 1',
    'inputs.production_approved == true', "inputs.approval_ref != ''", 'inputs.approved_sha == github.sha',
    'needs: [production-approval]', 'environment: member-pages-code-only-owner', 'contents: read', 'actions: read',
    'ref: ${{ github.sha }}', 'persist-credentials: false', BASE_VERSION, BASE_DEPLOYMENT, '--execute-approved']) assert.ok(job.includes(value), value);
  assert.doesNotMatch(job, /inputs\.(expected_version|expected_deployment|patch_manifest|expected_manifest_sha256|source_sha)/);
  assert.ok(job.includes('scripts/member-pages-owner-approval.test.mjs'));
});
