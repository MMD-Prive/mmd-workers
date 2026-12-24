// Adds only the arrival-time route to the live events-worker. The live module is
// kept byte for byte; two small modules are placed beside it.
//   prepare: Durable Object, bucket binding and new modules, with every request still served by the live module
//   enable:  sends the arrival-time route to the new module
//   disable: sends it back to the live module
// Cloudflare cannot roll back past a Durable Object migration, so "prepare" is the version to return to.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ACCOUNT, ZONE, activeVersion, uploadMetadata, validateSourceState, versionConfiguration } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const PIN = JSON.parse(readFileSync(new URL('../release/events-eta/baseline.json', import.meta.url), 'utf8'));
export const WORKER = 'events-worker';
export const ORIGIN = 'https://events-worker.malemodel-bkk.workers.dev';
const ROOT = `/accounts/${ACCOUNT}/workers/scripts/${WORKER}`;
const VERSIONS = `/accounts/${ACCOUNT}/workers/workers/${WORKER}/versions/`;
const UUID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const LIVE = 'model-eta-wrapper.js', ETA = 'eta.js', ENTRY = 'entry.js', CLASS = 'EtaIntentCoordinator';
export const ADDED = [
  { type: 'durable_object_namespace', name: 'ETA_INTENTS', class_name: CLASS },
  { type: 'r2_bucket', name: 'ETA_TRAVEL_LEDGER', bucket_name: 'mmd-private-model-media' },
];
// Same tag as events-worker/wrangler.toml, so a later full deploy does not create the class twice.
export const MIGRATION = { new_tag: 'eta-intents-v1', new_sqlite_classes: [CLASS] };
const ENTRIES = {
  off: `export { default } from './${LIVE}';\nexport { ${CLASS} } from './${ETA}';\n`,
  on: `import live from './${LIVE}';\nimport { handleEta, isEtaPath } from './${ETA}';\nexport { ${CLASS} } from './${ETA}';\n`
    + 'export default {\n  ...live,\n  fetch: (request, env, ctx) => isEtaPath(new URL(request.url).pathname) ? handleEta(request, env, ctx) : live.fetch(request, env, ctx),\n};\n',
};
const MODES = { prepare: ['baseline', 'off'], enable: ['off', 'on'], disable: ['on', 'off'] };

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sort = value => Array.isArray(value) ? value.map(sort) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sort(value[key])])) : value;
const same = (a, b, reason) => assert.equal(JSON.stringify(sort(a)), JSON.stringify(sort(b)), reason);
const byId = rows => [...rows].sort((a, b) => JSON.stringify(sort(a)).localeCompare(JSON.stringify(sort(b))));

export async function buildEtaModule() {
  const { build } = await import('esbuild');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const result = await build({ absWorkingDir: root, entryPoints: ['release/events-eta/source.js'], bundle: true, format: 'esm',
    platform: 'neutral', target: 'es2022', external: ['cloudflare:*', 'node:*'], write: false, logLevel: 'error' });
  return Buffer.from(result.outputFiles[0].contents);
}

// Recognises the exact module set this release may start from.
export function stateOf(modules) {
  const files = Object.fromEntries(modules.map(module => [module.name, module.bytes]));
  assert.equal(Object.keys(files).length, modules.length, 'duplicate module');
  assert.ok(files[LIVE] && digest(files[LIVE]) === PIN.module_sha256, 'live module differs from the reviewed baseline');
  if (modules.length === 1) return 'baseline';
  same(Object.keys(files).sort(), [ENTRY, ETA, LIVE].sort(), 'unexpected module set');
  const state = Object.keys(ENTRIES).find(key => ENTRIES[key] === files[ENTRY].toString('utf8'));
  assert.ok(state, 'unexpected entry module');
  return state;
}

export const modulesFor = (target, live, eta) => [
  { name: ENTRY, bytes: Buffer.from(ENTRIES[target]) }, { name: LIVE, bytes: live }, { name: ETA, bytes: eta },
];

export function metadataFor(mode, version, settings, sha) {
  const metadata = { ...uploadMetadata(version, sha), main_module: ENTRY,
    annotations: { 'workers/message': `Arrival time route ${mode}; source ${sha}` } };
  if (mode !== 'prepare') return metadata;
  metadata.bindings.push(...structuredClone(ADDED));
  metadata.migrations = structuredClone(MIGRATION);
  // A full upload replaces the script, so its settings are sent back unchanged.
  for (const key of ['observability', 'tail_consumers', 'tags', 'logpush']) if (settings[key] != null) metadata[key] = structuredClone(settings[key]);
  return metadata;
}

function comparable(version) {
  const { bindings, runtime, script, cache_options } = versionConfiguration(version);
  const { migration_tag, compatibility_flags = [], ...rest } = runtime;
  const { named_handlers, ...scriptRest } = script;
  const names = ADDED.map(binding => binding.name);
  return { bindings: byId(bindings.filter(binding => !names.includes(binding.name))), runtime: { ...rest, compatibility_flags }, script: scriptRest, cache_options };
}

export function verifyConfiguration(before, after) {
  same(comparable(after), comparable(before), 'existing configuration changed');
  for (const wanted of ADDED) {
    const found = after.resources.bindings.find(binding => binding.name === wanted.name);
    assert.ok(found && Object.keys(wanted).every(key => found[key] === wanted[key]), 'missing binding ' + wanted.name);
  }
}

export function createTransport(token, request = fetch) {
  assert.ok(token, 'Cloudflare credential required');
  const uuid = '[a-f0-9-]{36}';
  const reads = [new RegExp(`^${ROOT}/(deployments|versions|versions/${uuid}|script-settings|schedules|subdomain)$`),
    new RegExp(`^${VERSIONS}${uuid}\\?include=modules$`), new RegExp(`^/zones/${ZONE}/workers/routes$`)];
  const writes = [`PUT ${ROOT}?bindings_inherit=strict`, `POST ${ROOT}/versions?bindings_inherit=strict`, `POST ${ROOT}/deployments`];
  return async (path, { method = 'GET', body } = {}) => {
    assert.ok(method === 'GET' ? reads.some(rule => rule.test(path)) : writes.includes(`${method} ${path}`), 'request outside this release');
    let response;
    try {
      response = await request('https://api.cloudflare.com/client/v4' + path, { method, body, redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: { Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) } });
    } catch { throw new Error('Cloudflare did not answer; a write may have happened; do not retry'); }
    const data = await response.json().catch(() => null);
    assert.ok(response.ok && data?.success === true, `Cloudflare ${method} failed (${response.status}); do not retry`);
    return data.result;
  };
}

export async function release(io) {
  const { mode, sha, expected, call } = io;
  assert.ok(Object.hasOwn(MODES, mode), 'mode must be prepare, enable or disable');
  assert.match(sha || '', /^[a-f0-9]{40}$/, 'full source SHA required');
  assert.ok(UUID.test(expected?.version || '') && UUID.test(expected?.deployment || ''), 'exact version and deployment required');
  if (mode === 'prepare') same(expected, { version: PIN.version, deployment: PIN.deployment }, 'baseline is not the reviewed one');
  const [from, to] = MODES[mode];
  const receipt = { worker: WORKER, mode, source_sha: sha, phase: 'preflight' };
  const save = phase => { receipt.phase = phase; io.save(structuredClone(receipt)); };
  const modulesOf = async id => {
    const result = await call(`${VERSIONS}${id}?include=modules`);
    assert.equal(result.id, id, 'module version mismatch');
    return result.modules.map(module => ({ name: module.name, bytes: Buffer.from(module.content_base64, 'base64') }));
  };
  const environment = async () => {
    const [settings, routes, schedules, subdomain] = [await call(ROOT + '/script-settings'), await call(`/zones/${ZONE}/workers/routes`),
      await call(ROOT + '/schedules'), await call(ROOT + '/subdomain')];
    assert.ok(settings && Array.isArray(routes) && Array.isArray(schedules?.schedules) && typeof subdomain?.enabled === 'boolean', 'settings unavailable');
    return { settings, routes: byId(routes), schedules: byId(schedules.schedules.map(({ cron }) => ({ cron }))), subdomain };
  };
  const current = async () => {
    const deployment = (await call(ROOT + '/deployments')).deployments[0];
    return { deployment: deployment.id, version: activeVersion(deployment), latest: (await call(ROOT + '/versions')).items[0].id };
  };
  const unchanged = async (state, before) => {
    same(await current(), state, 'worker changed during the release');
    same(await environment(), before, 'settings, routes or schedule changed');
  };
  const verify = async (id, version, files) => {
    const uploaded = await call(`${ROOT}/versions/${id}`);
    assert.equal(uploaded.id, id);
    verifyConfiguration(version, uploaded);
    const found = await modulesOf(id);
    same(Object.fromEntries(found.map(file => [file.name, digest(file.bytes)])), Object.fromEntries(files.map(file => [file.name, digest(file.bytes)])), 'uploaded modules differ');
  };
  try {
    await io.approve();
    const state = { deployment: expected.deployment, version: expected.version, latest: expected.version };
    const before = await environment();
    await unchanged(state, before);
    const version = await call(`${ROOT}/versions/${expected.version}`);
    assert.equal(version.id, expected.version);
    const liveModules = await modulesOf(expected.version);
    assert.equal(stateOf(liveModules), from, `${mode} must start from ${from}`);
    const names = version.resources.bindings.map(binding => binding.name);
    for (const { name } of ADDED) assert.equal(names.includes(name), mode !== 'prepare', `unexpected binding state: ${name}`);
    if (mode === 'prepare') assert.ok(!version.resources.script_runtime.migration_tag, 'a migration already exists');
    const live = liveModules.find(file => file.name === LIVE).bytes;
    for (const { name } of ADDED) assert.ok(!live.includes(name), `live module already uses ${name}`);
    const files = modulesFor(to, live, await io.build());
    const form = new FormData();
    form.set('metadata', JSON.stringify(metadataFor(mode, version, before.settings, sha)));
    for (const { name, bytes } of files) form.set(name, new Blob([bytes], { type: 'application/javascript+module' }), name);
    receipt.before = state;
    receipt.modules = Object.fromEntries(files.map(file => [file.name, digest(file.bytes)]));
    await io.approve();
    await unchanged(state, before);
    save('write-attempted-outcome-unknown');
    if (mode === 'prepare') {
      await call(`${ROOT}?bindings_inherit=strict`, { method: 'PUT', body: form });
      const after = await current();
      assert.ok(after.version !== state.version && after.latest === after.version, 'upload is not active');
      receipt.after = after;
      save('live-not-verified');
      await verify(after.version, version, files);
      await unchanged(after, before);
    } else {
      const { id } = await call(`${ROOT}/versions?bindings_inherit=strict`, { method: 'POST', body: form });
      assert.ok(UUID.test(id || '') && id !== state.version, 'upload result unclear');
      receipt.uploaded = id;
      save('uploaded-not-live');
      await verify(id, version, files);
      await io.approve();
      await unchanged({ ...state, latest: id }, before);
      save('promotion-attempted-outcome-unknown');
      await call(ROOT + '/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: id, percentage: 100 }] }) });
      const after = await current();
      assert.equal(after.version, id, 'promotion is not active');
      receipt.after = after;
      save('live-not-verified');
      await unchanged(after, before);
    }
    await io.smoke();
    save('complete');
    return receipt;
  } catch (error) {
    receipt.stopped_after = receipt.phase;
    save('stopped'); // No retry and no automatic rollback.
    throw error;
  }
}

export async function smoke(request = fetch) {
  const health = await request(ORIGIN + '/health', { signal: AbortSignal.timeout(15000) });
  assert.equal(health.status, 200, 'health check failed');
  assert.equal((await health.json()).worker, WORKER);
  const eta = await request(ORIGIN + '/__internal/model/session/eta', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: '{"session_id":"smoke","eta_minutes":15}', signal: AbortSignal.timeout(15000) });
  assert.equal(eta.status, 401, 'arrival-time route must refuse an unsigned request');
}

async function main() {
  assert.equal(process.argv[2], '--execute-approved');
  const { env } = process, git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1', 'start a new run instead of re-running this one');
  const receipt = await release({
    mode: env.RELEASE_MODE, sha: env.GITHUB_SHA, expected: { version: env.EXPECTED_VERSION, deployment: env.EXPECTED_DEPLOYMENT },
    call: createTransport(env.CLOUDFLARE_API_TOKEN), build: buildEtaModule, smoke,
    approve: async () => {
      await verifyProductionApproval(env);
      assert.equal((await inspectEnvironment(env)).ready, true, 'protected main-only environment required');
      validateSourceState({ expectedSha: env.GITHUB_SHA, headSha: git('rev-parse', 'HEAD'), dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all') });
    },
    save: state => writeFileSync(join(env.RUNNER_TEMP, 'events-eta-release.json'), JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
  console.log(`${receipt.mode} complete: version ${receipt.after.version}, deployment ${receipt.after.deployment}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error('Release stopped: ' + error.message.split('\n')[0]); process.exitCode = 1; });
}
