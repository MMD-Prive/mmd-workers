import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bindings, buildReviewedModules, checkSettings, checkTraffic, fingerprint, pins, sha } from './validate.mjs';

const root = '/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
const script = root + '/scripts/member-dashboard-chat-worker';
const versions = root + '/workers/0879743e79f14eb1999a93cabe328397/versions';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const uploadedOnly = versions + '?deploy=false';
const previousDryRun = 47916771285;
const changes = {
  'kenji-live.mjs': '25291ca20f096843451e349b8f091797c4eb5994ba163cf57149984591338d59',
  'kenji-live-skin.mjs': 'b540ae91bffc54b53b52e4ed52c4e18e2cd8d2ce4a6f97133256b0de468d8f6b',
};
const bindingFingerprint = entries => fingerprint(bindings(entries));
const moduleBytes = module => Buffer.from(module.content_base64, 'base64');
export const paths = {
  deployments: script + '/deployments?per_page=1',
  settings: script + '/settings',
  subdomain: script + '/subdomain',
  recent: script + '/versions?per_page=10',
  legacyVersion: id => script + '/versions/' + id,
  artifact: id => versions + '/' + id + '?include=modules,sourcemaps',
  upload: uploadedOnly,
};

export function inheritLiveBindings(version) {
  assert.equal(version.id, pins.id, 'Refusing binding source outside the pinned live version');
  const keys = version.bindings.map(binding => binding.name);
  assert.ok(keys.every(key => typeof key === 'string' && key.length), 'Invalid binding name');
  assert.equal(new Set(keys).size, keys.length, 'Duplicate binding name');
  return keys.sort().map(name => ({ name, type: 'inherit', version_id: version.id }));
}

const config = version => ({
  main_module: version.main_module,
  compatibility_date: version.compatibility_date,
  compatibility_flags: version.compatibility_flags ?? [],
  usage_model: version.usage_model,
  placement: version.placement ?? null,
  limits: version.limits ?? null,
  cache_options: version.cache_options ?? null,
});
const fieldsWithSeparateMutations = ['assets', 'containers', 'exports', 'migrations', 'package_dependencies', 'exports_reconciliation'];
const checkNoExtras = version => {
  for (const field of fieldsWithSeparateMutations) assert.ok(version[field] === undefined, 'Unreviewed version field: ' + field);
};

export function makePayload(active, legacy) {
  assert.equal(active.id, pins.id);
  assert.equal(legacy.id, pins.id);
  assert.equal(bindingFingerprint(active.bindings), bindingFingerprint(legacy.resources.bindings), 'Cloudflare read APIs disagree on active bindings');
  assert.equal(active.compatibility_date, legacy.resources.script_runtime.compatibility_date);
  assert.equal(active.usage_model, legacy.resources.script_runtime.usage_model);
  assert.equal(active.migration_tag, legacy.resources.script_runtime.migration_tag);
  checkNoExtras(active);
  const moduleList = buildReviewedModules(active);
  for (const module of moduleList) {
    assert.equal(sha(moduleBytes(module)), changes[module.name] ?? pins.modules[module.name].sha256, 'Candidate drift: ' + module.name);
  }

  // Only version-scoped fields admitted by the active version are copied.
  const metadata = Object.fromEntries(Object.entries(config(active)).filter(([, value]) => value !== null));
  const annotation = 'Kenji NEXT LV UI only; baseline=' + pins.id + '; dry-run=' + previousDryRun
    + '; candidate=' + fingerprint(changes);
  return {
    ...metadata,
    bindings: inheritLiveBindings(active),
    modules: moduleList,
    annotations: { 'workers/message': annotation },
  };
}

export function checkReadback(expected, uploaded) {
  const { bindings: _reference, modules, annotations, ...versionConfig } = expected;
  assert.equal(fingerprint(config(uploaded)), fingerprint({
    placement: null, limits: null, cache_options: null, ...versionConfig,
  }), 'Uploaded runtime settings differ');
  assert.equal(uploaded.annotations?.['workers/message'], annotations['workers/message']);
  assert.ok(Array.isArray(uploaded.urls) && uploaded.urls.length === 0, 'Uploaded version has routable URLs');
  checkNoExtras(uploaded);
  assert.deepEqual(uploaded.modules.map(m => m.name).sort(), modules.map(m => m.name).sort(), 'Uploaded module inventory differs');
  const actual = new Map(uploaded.modules.map(m => [m.name, m]));
  let canonicalSourceMap = 0;
  for (const module of modules) {
    const read = actual.get(module.name);
    assert.equal(read.content_type, module.content_type, module.name);
    if (module.content_type === 'application/source-map') {
      // Cloudflare can reserialize source maps. Compare the complete decoded map.
      const checksum = value => fingerprint(JSON.parse(moduleBytes(value).toString('utf8')));
      assert.equal(checksum(module), checksum(read), module.name);
      canonicalSourceMap++;
    } else {
      assert.equal(sha(moduleBytes(module)), sha(moduleBytes(read)), module.name);
    }
  }
  return { exactModules: modules.length - canonicalSourceMap, canonicalSourceMaps: canonicalSourceMap };
}

function checkPreviews(subdomain) {
  assert.equal(subdomain.enabled, false, 'workers.dev is enabled');
  assert.equal(subdomain.previews_enabled, false, 'Worker Version URLs are enabled');
}

export const checkSameResources = (before, candidate) => {
  assert.equal(bindingFingerprint(candidate.bindings), bindingFingerprint(before.bindings), 'Uploaded binding metadata differs');
  const { migration_tag: _deployedOnly, ...activeRuntime } = before.script_runtime;
  const { migration_tag: candidateMigration, ...candidateRuntime } = candidate.script_runtime;
  assert.equal(fingerprint(candidateRuntime), fingerprint(activeRuntime), 'Uploaded runtime differs');
  if (candidateMigration !== undefined) assert.equal(candidateMigration, before.script_runtime.migration_tag);
  for (const key of ['handlers', 'named_handlers']) {
    assert.equal(fingerprint(candidate.script[key]), fingerprint(before.script[key]), 'Uploaded Worker exports differ');
  }
};

export async function run({request, upload = false, report = console.log}) {
  const checkLive = async legacy => {
    const [deployments, settings, subdomain] = await Promise.all([
      request(paths.deployments), request(paths.settings), request(paths.subdomain),
    ]);
    checkTraffic(deployments);
    checkSettings(settings, legacy.resources);
    checkPreviews(subdomain);
  };
  checkTraffic(await request(paths.deployments));
  const [legacy, active] = await Promise.all([request(paths.legacyVersion(pins.id)), request(paths.artifact(pins.id))]);
  assert.ok(Array.isArray(active.urls) && active.urls.length === 0, 'Active version has a preview URL');
  const payload = makePayload(active, legacy);
  await checkLive(legacy);
  const plan = {
    baseline_version: pins.id,
    deployment: pins.deployment,
    candidate_hashes: changes,
    binding_count: payload.bindings.length,
    module_count: payload.modules.length,
    previous_dry_run: previousDryRun,
    settings_fingerprint: pins.settingsFingerprint,
    traffic_mutation_requested: false,
  };
  if (!upload) return { ...plan, status: 'prepared-no-upload' };

  const message = payload.annotations['workers/message'];
  const recent = await request(paths.recent);
  const existing = recent.items.filter(version => version.annotations?.['workers/message'] === message);
  assert.ok(existing.length < 2, 'More than one upload has this review fingerprint');
  if (existing.length === 0) {
    await checkLive(legacy);
    report(JSON.stringify({ ...plan, status: 'upload-attempted-outcome-unknown' }));
  }
  const result = existing[0] ?? await request(paths.upload, { method: 'POST', payload });
  assert.match(result.id, UUID);
  assert.notEqual(result.id, pins.id);
  report(JSON.stringify({ ...plan, status: 'uploaded-not-promoted-verification-pending', candidate_version: result.id }));
  await checkLive(legacy);
  const [artifact, candidate] = await Promise.all([request(paths.artifact(result.id)), request(paths.legacyVersion(result.id))]);
  assert.equal(artifact.id, result.id);
  assert.equal(candidate.id, result.id);
  checkSameResources(legacy.resources, candidate.resources);
  assert.equal(bindingFingerprint(artifact.bindings), bindingFingerprint(active.bindings), 'Uploaded beta binding metadata differs');
  const parity = checkReadback(payload, artifact);
  await checkLive(legacy);
  return { ...plan, ...parity, status: 'uploaded-not-promoted-verified', candidate_version: result.id, baseline_traffic: 100 };
}

export function cloudflareRequest(token, fetcher = fetch, allowUpload = false) {
  assert.ok(token, 'Cloudflare credential is required');
  const readPaths = new Set([paths.deployments, paths.settings, paths.subdomain, paths.recent]);
  return async (path, { method = 'GET', payload } = {}) => {
    const id = path.match(/\/versions\/([0-9a-f-]+)(?:\?include=modules,sourcemaps)?$/)?.[1];
    const read = method === 'GET' && payload === undefined &&
      (readPaths.has(path) || (UUID.test(id ?? '') && [paths.legacyVersion(id), paths.artifact(id)].includes(path)));
    const write = allowUpload && method === 'POST' && path === paths.upload &&
      payload?.bindings.length > 0 && payload.bindings.every(binding =>
        typeof binding.name === 'string' && binding.type === 'inherit' && binding.version_id === pins.id &&
        Object.keys(binding).length === 3) &&
      !fieldsWithSeparateMutations.some(field => Object.hasOwn(payload, field));
    assert.ok(read || write, 'Request is outside the upload-only Cloudflare API scope');
    const response = await fetcher('https://api.cloudflare.com/client/v4' + path, {
      method, body: write ? JSON.stringify(payload) : undefined,
      headers: { authorization: 'Bearer ' + token, ...(write ? { 'content-type': 'application/json' } : {}) },
      redirect: 'error', signal: AbortSignal.timeout(90_000),
    });
    const result = await response.json();
    if (!response.ok || result.success !== true) {
      const codes = result.errors?.map(error => error.code).filter(Number.isInteger) ?? [];
      throw new Error('Cloudflare ' + method + ' returned HTTP ' + response.status + ' (codes: ' + codes.join(', ') + ')');
    }
    return result.result;
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--upload'), 'Unknown upload option');
  const upload = args[0] === '--upload';
  if (upload) {
    const env = process.env;
    assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
    assert.equal(env.GITHUB_REF, 'refs/heads/main');
    assert.equal(env.GITHUB_ACTOR, 'mmdprive');
    assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(env.KENJI_UPLOAD_APPROVED, 'true');
    assert.ok(/^[0-9a-f]{40}$/.test(env.GITHUB_SHA));
    assert.equal(env.APPROVED_WORKFLOW_SHA, env.GITHUB_SHA);
  }
  const result = await run({
    request: cloudflareRequest(process.env.CLOUDFLARE_API_TOKEN, fetch, upload), upload,
  });
  console.log(JSON.stringify(result, null, 2));
}
