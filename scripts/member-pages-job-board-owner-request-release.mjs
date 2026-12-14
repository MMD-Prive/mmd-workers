// One reviewed ingress predicate over the pinned live artifact; never rebuilds source.
// The 64 other parts, including the original source map, retain their exact bytes and MIME types.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { ACCOUNT, ZONE, ROOT, VERSION_ROOT, activeVersion, versionConfiguration, uploadMetadata, versionAnnotations } from './member-pages-code-only-release.mjs';
import { applyReviewedArtifactDelta } from './member-pages-artifact-delta.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout, createPolicyTransport } from './care-back-november-policy-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { verifyOwnerJobRequestRuntime } from './member-pages-job-board-owner-request-runtime.mjs';

export const MODE = 'job-board-owner-request';
export const BASE_VERSION = '430da318-25b4-4e31-acb6-3f1efd96b095';
export const BASE_DEPLOYMENT = '1a74333d-1eb8-4df7-a905-b6ae0d0e84cb';
export const MAIN_MODULE = 'model-console-live-entrypoint.js';
export const PATCH_MODULE = MAIN_MODULE;
export const LEASE_MODULE = 'member-reads-3522.mjs';
export const LEASE_MODULE_SHA256 = 'f1c654401f3378eff1a6fdb15d9fb47e80cf61497504ef179bc12130840f6000';
export const MANIFEST_PATH = 'scripts/member-pages-job-board-owner-request-manifest.json';
export const MANIFEST_SHA256 = 'ec7469bf2a98d2f56b4ca5730ee59945b91743a5699e8b1500546104b2ff823b';
export const MAIN_SHA256 = '8fa5a6464001319ca3270d676466f8c53bb0263da339a65f3360ba3e302dd438';
export const BASE_MODULE_SHA256 = MAIN_SHA256;
export const CANDIDATE_MODULE_SHA256 = '5073933513e6ca671b8a64d9e2b94c59d9f5fd65c6e2f6bce32e5a3db158ea66';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const JS = 'application/javascript+module';
const MAP = 'application/source-map';
const sort = v => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
const canonical = v => JSON.stringify(sort(v));
const ordered = values => [...values].sort((a, b) => canonical(a).localeCompare(canonical(b)));
const same = (a, b, why) => assert.equal(canonical(a), canonical(b), why);
const objectHash = value => sha256(canonical(value));
const modulesPath = id => VERSION_ROOT + '/' + id + '?include=modules,sourcemaps';

export function readOwnerJobRequestManifest(raw = readFileSync(new URL('./member-pages-job-board-owner-request-manifest.json', import.meta.url))) {
  assert.equal(sha256(raw), MANIFEST_SHA256, 'reviewed manifest drift');
  const m = JSON.parse(raw);
  assert.equal(m.schema, 'member_pages_owner_job_request_delta_v1');
  assert.equal(m.worker, 'member-pages-worker');
  assert.equal(m.baseline_version, BASE_VERSION);
  assert.equal(m.baseline_deployment, BASE_DEPLOYMENT);
  assert.equal(m.main_module, MAIN_MODULE);
  assert.equal(m.binding_count, 62);
  assert.equal(m.modules.length, 65);
  assert.equal(m.modules.filter(p => p.content_type === JS).length, 64);
  assert.equal(m.modules.filter(p => p.content_type === MAP).length, 1);
  assert.equal(new Set(m.modules.map(p => p.name)).size, 65);
  assert.equal(m.patch.module, PATCH_MODULE);
  assert.equal(sha256(m.patch.before), m.patch.before_sha256);
  assert.equal(sha256(m.patch.after), m.patch.after_sha256);
  assert.equal(m.lease_handler.module, LEASE_MODULE);
  assert.equal(sha256(m.lease_handler.content), m.lease_handler.sha256);
  assert.equal(m.modules.find(p => p.name === LEASE_MODULE).before_sha256, LEASE_MODULE_SHA256);
  assert.equal(m.modules.find(p => p.name === MAIN_MODULE).before_sha256, MAIN_SHA256);
  assert.equal(m.modules.find(p => p.name === PATCH_MODULE).before_sha256, BASE_MODULE_SHA256);
  assert.equal(m.modules.find(p => p.name === PATCH_MODULE).after_sha256, CANDIDATE_MODULE_SHA256);
  for (const p of m.modules) {
    assert.ok(p.name.split('/').every(part => /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(part)), 'unsafe module path');
    assert.match(p.before_sha256, SHA256); assert.match(p.after_sha256, SHA256);
    if (p.name !== PATCH_MODULE) {
      assert.equal(p.before_sha256, p.after_sha256, 'unexpected second module delta');
      assert.equal(p.before_bytes, p.after_bytes, 'unexpected second module size delta');
    }
  }
  return m;
}

export function mapReviewedSource(source, manifest = readOwnerJobRequestManifest()) {
  const startText = 'async function handleAdminMutationLease(request, env) {';
  const start = source.indexOf(startText);
  assert.ok(start >= 0 && source.indexOf(startText, start + 1) < 0, 'source function anchor drift');
  const end = source.indexOf('\n}\n', start);
  assert.ok(end > start, 'source function boundary drift');
  const raw = source.slice(start, end + 2);
  assert.equal(sha256(raw), manifest.source.sha256, 'reviewed source function drift');
  const mapped = raw.replace(/\bsafeText\(/g, 'safeText3(').replace(/\bfail\(/g, 'fail5(');
  assert.equal(mapped, manifest.lease_handler.content, 'source to artifact mapping drift');
  return mapped;
}

// This reader intentionally supports only the pinned 65-part inventory. The generic
// policy engine remains unchanged with its existing eight-JavaScript-module limit.
export function verifyOwnerJobRequestInventory(artifact, id, manifest, phase = 'before') {
  assert.ok(['before', 'after'].includes(phase));
  assert.equal(artifact?.id, id, 'artifact version drift');
  assert.equal(artifact.main_module, manifest.main_module, 'artifact main module drift');
  assert.ok(Array.isArray(artifact.modules), 'artifact modules missing');
  assert.equal(manifest.modules.length, 65);
  assert.deepEqual(artifact.modules.map(p => p.name).sort(), manifest.modules.map(p => p.name).sort(), 'artifact inventory drift');
  return artifact.modules.map(part => {
    assert.deepEqual(Object.keys(part).sort(), ['content_base64', 'content_type', 'name'], 'unknown artifact part fields');
    const spec = manifest.modules.find(p => p.name === part.name);
    assert.equal(part.content_type, spec.content_type, 'artifact MIME drift');
    assert.ok([JS, MAP].includes(part.content_type), 'unreviewed artifact MIME');
    assert.ok(typeof part.content_base64 === 'string' && part.content_base64.length > 0, 'artifact bytes missing');
    const bytes = Buffer.from(part.content_base64, 'base64');
    assert.equal(bytes.toString('base64'), part.content_base64, 'noncanonical artifact encoding');
    assert.equal(bytes.length, spec[phase + '_bytes'], 'artifact size drift');
    assert.equal(sha256(bytes), spec[phase + '_sha256'], 'artifact hash drift');
    return { name: part.name, content_type: part.content_type, bytes };
  });
}

export function buildOwnerJobRequestModules(artifact, manifest) {
  const baseline = verifyOwnerJobRequestInventory(artifact, manifest.baseline_version, manifest);
  const p = manifest.patch;
  return baseline.map(part => {
    if (part.name !== p.module) return { ...part, bytes: Buffer.from(part.bytes) };
    const spec = manifest.modules.find(m => m.name === part.name);
    const edit = { before: Buffer.from(p.before), after: Buffer.from(p.after), beforeHash: p.before_sha256, afterHash: p.after_sha256 };
    const bytes = applyReviewedArtifactDelta(part.bytes, [edit], spec.before_sha256);
    assert.equal(sha256(bytes), spec.after_sha256, 'candidate module hash drift');
    assert.equal(bytes.length, spec.after_bytes, 'candidate module size drift');
    const reverse = applyReviewedArtifactDelta(bytes, [{ before: edit.after, after: edit.before, beforeHash: edit.afterHash, afterHash: edit.beforeHash }], spec.after_sha256);
    assert.deepEqual(reverse, part.bytes, 'reverse patch changed baseline bytes');
    return { ...part, bytes };
  });
}

export function compileReviewedHandler(manifest = readOwnerJobRequestManifest(), globals = {}) {
  return vm.runInNewContext('(' + manifest.lease_handler.content + ')', { Response, ...globals }, { timeout: 1000 });
}

export function ownerJobRequestForm(candidate, metadata) {
  const form = new FormData(); form.set('metadata', JSON.stringify(metadata));
  for (const p of candidate) form.set(p.name, new Blob([p.bytes], { type: p.content_type }), p.name);
  return form;
}

export function ownerJobRequestInputs(env, mode = 'inspect') {
  assert.ok(['inspect', 'execute-approved'].includes(mode), 'unsupported execution mode');
  assert.equal(env.RELEASE_MODE, MODE, 'explicit owner-job-request mode required');
  const pins = {
    CARE_BACK_WORKER: 'member-pages-worker', CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
    PATCH_MANIFEST: MANIFEST_PATH, EXPECTED_MANIFEST_SHA256: MANIFEST_SHA256,
    EXPECTED_MODULE_SHA256: MAIN_SHA256, EXPECTED_VERSION: BASE_VERSION, EXPECTED_DEPLOYMENT: BASE_DEPLOYMENT,
  };
  for (const [key, value] of Object.entries(pins)) {
    if (env[key] !== undefined && env[key] !== '') assert.equal(env[key], value, 'fixed release pin drift: ' + key);
  }
  const fixed = { ...env, ...pins };
  return { env: fixed, ...validateReleaseInputs(fixed, mode) };
}

// The sole additional read is the official source-map-inclusive artifact endpoint.
// Every write is still authorized and bounded by the existing policy transport.
export function createOwnerJobRequestTransport(token, { allowWrites = false, request = fetch } = {}) {
  const policy = createPolicyTransport(token, 'member-pages-worker', { allowWrites, request });
  return async (path, options = {}) => {
    const prefix = VERSION_ROOT + '/';
    const suffix = '?include=modules,sourcemaps';
    const id = path.startsWith(prefix) && path.endsWith(suffix) ? path.slice(prefix.length, -suffix.length) : '';
    if (!UUID.test(id)) return policy(path, options);
    assert.equal(options.method || 'GET', 'GET', 'artifact extension is read only');
    assert.equal(options.body, undefined, 'artifact read body not allowed');
    let response;
    try {
      response = await request('https://api.cloudflare.com/client/v4' + path, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { Authorization: 'Bearer ' + token },
      });
    } catch { throw new Error('transport outcome unknown; do not retry automatically'); }
    const payload = await response.json().catch(() => null);
    assert.ok(response.ok && payload?.success === true, 'Cloudflare artifact read failed');
    return payload.result;
  };
}

export async function releaseOwnerJobRequest(io) {
  assert.ok(['inspect', 'execute-approved'].includes(io.mode));
  assert.match(io.releaseSha || '', /^[a-f0-9]{40}$/);
  const manifest = readOwnerJobRequestManifest();
  const state = { phase: 'preflight', mode: MODE, worker: manifest.worker, release_sha: io.releaseSha,
    manifest_sha256: MANIFEST_SHA256, source_function_sha256: manifest.source.sha256,
    baseline_version: BASE_VERSION, baseline_deployment: BASE_DEPLOYMENT };
  const save = phase => { state.phase = phase; io.save?.({ ...state }); };
  const call = (suffix, options) => io.call(ROOT + suffix, options);
  try {
    state.stage = 'source-and-owner-approval';
    await io.sourceCheck();
    if (io.mode === 'execute-approved') await io.approve();
    state.stage = 'baseline-read';
    const deployment = (await call('/deployments'))?.deployments?.[0];
    assert.equal(activeVersion(deployment), BASE_VERSION, 'active version drift');
    assert.equal(deployment.id, BASE_DEPLOYMENT, 'active deployment drift');
    const [baseline, artifact, settings, routes, schedules, subdomain, versions] = await Promise.all([
      call('/versions/' + BASE_VERSION), io.call(modulesPath(BASE_VERSION)), call('/script-settings'),
      io.call('/zones/' + ZONE + '/workers/routes'), call('/schedules'), call('/subdomain'), call('/versions'),
    ]);
    assert.equal(baseline.id, BASE_VERSION, 'baseline identity drift');
    assert.equal(versions?.items?.[0]?.id, BASE_VERSION, 'unreviewed latest upload');
    state.stage = 'configuration-and-artifact-check';
    const config = versionConfiguration(baseline);
    assert.equal(config.bindings.length, 62, 'binding inventory drift');
    assert.ok(Array.isArray(routes) && Array.isArray(schedules?.schedules), 'boundary inventory incomplete');
    const boundary = { routes: ordered(routes), schedules: ordered(schedules.schedules), subdomain };
    const metadata = uploadMetadata(baseline, io.releaseSha);
    metadata.main_module = MAIN_MODULE;
    delete metadata.annotations['workers/commit_sha'];
    metadata.annotations['workers/message'] = 'Job Board owner request exact ingress delta; base=' + BASE_VERSION + '; manifest=' + MANIFEST_SHA256 + '; tooling=' + io.releaseSha;
    const candidate = buildOwnerJobRequestModules(artifact, manifest);
    state.stage = 'whole-module-syntax';
    checkModuleSyntax(candidate.filter(p => p.content_type === JS));
    compileReviewedHandler(manifest);
    state.stage = 'composed-runtime';
    const baselineProof = await verifyOwnerJobRequestRuntime(verifyOwnerJobRequestInventory(artifact, BASE_VERSION, manifest), { expectedLeaseRoute: 'legacy' });
    state.runtime_proof = {
      baseline: baselineProof,
      candidate: await verifyOwnerJobRequestRuntime(candidate, { unchangedRoutes: baselineProof.routes }),
    };
    state.modules = candidate.map(p => ({ name: p.name, content_type: p.content_type, bytes: p.bytes.length, sha256: sha256(p.bytes) }));
    state.configuration_sha256 = objectHash(config);
    state.settings_sha256 = objectHash(settings);
    state.boundary_sha256 = objectHash(boundary);
    const unchanged = async (expectedDeployment, latestId) => {
      const [d, v, s, r, c, u] = await Promise.all([
        call('/deployments'), call('/versions'), call('/script-settings'),
        io.call('/zones/' + ZONE + '/workers/routes'), call('/schedules'), call('/subdomain'),
      ]);
      activeVersion(d?.deployments?.[0]);
      same(d.deployments[0], expectedDeployment, 'active deployment changed');
      assert.equal(v?.items?.[0]?.id, latestId, 'latest upload changed');
      assert.ok(Array.isArray(r) && Array.isArray(c?.schedules), 'boundary recheck incomplete');
      same(s, settings, 'script settings changed');
      same({ routes: ordered(r), schedules: ordered(c.schedules), subdomain: u }, boundary, 'routes, schedules or subdomain changed');
    };
    state.stage = 'baseline-recheck';
    await unchanged(deployment, BASE_VERSION);
    if (io.mode === 'inspect') { save('inspected'); return state; }
    state.stage = 'upload-approval';
    await io.sourceCheck(); await io.approve(); await unchanged(deployment, BASE_VERSION);
    const form = ownerJobRequestForm(candidate, metadata);
    save('upload-attempted-outcome-unknown'); state.stage = 'upload';
    const uploaded = await call('/versions?bindings_inherit=strict', { method: 'POST', body: form });
    assert.match(uploaded?.id || '', UUID); assert.notEqual(uploaded.id, BASE_VERSION);
    state.uploaded_version = uploaded.id; save('uploaded-not-promoted');
    state.stage = 'uploaded-readback';
    const [version, parts, annotations, latest] = await Promise.all([
      call('/versions/' + uploaded.id), io.call(modulesPath(uploaded.id)), io.call(VERSION_ROOT + '/' + uploaded.id), call('/versions'),
    ]);
    assert.equal(version.id, uploaded.id); assert.equal(annotations?.id, uploaded.id);
    same(versionConfiguration(version), config, 'uploaded configuration changed');
    same(versionAnnotations(annotations), { ...metadata.annotations, 'workers/triggered_by': 'version_upload' }, 'uploaded annotations changed');
    verifyOwnerJobRequestInventory(parts, uploaded.id, manifest, 'after');
    assert.equal(latest?.items?.[0]?.id, uploaded.id, 'uploaded version is not latest');
    assert.equal(latest?.items?.[1]?.id, BASE_VERSION, 'uploaded predecessor changed');
    state.stage = 'promotion-approval';
    await io.sourceCheck(); await io.approve(); await unchanged(deployment, uploaded.id);
    save('promotion-attempted-outcome-unknown'); state.stage = 'promotion';
    const promoted = await call('/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: uploaded.id, percentage: 100 }] }) });
    assert.match(promoted?.id || '', UUID); assert.notEqual(promoted.id, BASE_DEPLOYMENT);
    state.deployment = promoted.id; state.stage = 'post-promotion-readback';
    const receipt = await call('/deployments/' + promoted.id);
    assert.equal(receipt.id, promoted.id); assert.equal(activeVersion(receipt), uploaded.id);
    await unchanged(receipt, uploaded.id);
    const [finalVersion, finalArtifact] = await Promise.all([call('/versions/' + uploaded.id), io.call(modulesPath(uploaded.id))]);
    assert.equal(finalVersion.id, uploaded.id);
    same(versionConfiguration(finalVersion), config, 'post-promotion configuration changed');
    verifyOwnerJobRequestInventory(finalArtifact, uploaded.id, manifest, 'after');
    save('complete'); return state;
  } catch (error) { state.stopped_after = state.phase; save('stopped'); throw error; }
}

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.ok(argv.length <= 1 && (!argv.length || ['--inspect', '--execute-approved', '--test-handler'].includes(argv[0])), 'unsupported arguments');
  const manifest = readOwnerJobRequestManifest();
  const source = readFileSync(resolve(manifest.source.path), 'utf8');
  mapReviewedSource(source, manifest); compileReviewedHandler(manifest);
  if (argv[0] === '--test-handler') return { mode: MODE, source_function_sha256: manifest.source.sha256, candidate_module_sha256: CANDIDATE_MODULE_SHA256, handler: 'valid' };
  const { env, mode, releaseSha } = ownerJobRequestInputs(originalEnv, argv[0]?.slice(2) || 'inspect');
  const manifestPath = resolve(MANIFEST_PATH);
  const sourceCheck = async () => {
    await verifyPolicyCheckout(env, manifestPath);
    mapReviewedSource(readFileSync(resolve(manifest.source.path), 'utf8'), manifest);
  };
  return releaseOwnerJobRequest({
    mode, releaseSha, sourceCheck, approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: mode === 'execute-approved' }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-job-board-owner-request-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(({ modules, ...result }) => console.log(JSON.stringify(result)))
    .catch(() => { console.error('Job Board owner request release stopped; inspect the sanitized receipt. Do not retry automatically.'); process.exitCode = 1; });
}
