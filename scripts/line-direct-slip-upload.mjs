// Upload-only. Stages the merged #3748 direct-chat slip fix on top of the exact
// Gateway version that serves Production, as a new version with no traffic.
// Every other module, binding and setting is carried over unchanged; promotion
// is a separate approved step (kenji-code-only-promote). No route, secret,
// flag, model, customer-message or traffic change happens here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {applyExact, paths, transport, readbackModuleHashes, verifyReadbackHashes} from './kenji-3322-upload.mjs';
import {alignedSourceMap} from './kenji-3322-upload-evidence.mjs';
import {validateSourceState, uploadMetadata, versionConfiguration} from './admin-current-session-code-only.mjs';
import {verifyProductionApproval, environmentName} from './admin-production-approval.mjs';
import {inspectEnvironment} from './admin-production-validation.mjs';

export const pins = JSON.parse(readFileSync(new URL('./line-direct-slip-upload-manifest.json', import.meta.url)));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const moduleType = 'application/javascript+module';
const stable = x => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(k => [k, stable(x[k])])) : x;
const canon = x => JSON.stringify(stable(x));
const project = bindings => bindings.map(b => ['secret_text', 'secret_key'].includes(b.type) ? {type: b.type, name: b.name} : b)
  .sort((a, b) => a.name.localeCompare(b.name));

// Live script settings must equal the baseline version: nothing was changed by
// hand since that version was deployed. Secret values are never compared.
export function settingsParity(settings, version) {
  assert.equal(canon(project(settings.bindings)), canon(project(version.resources.bindings)), 'live bindings differ from baseline version');
  for (const key of ['compatibility_date', 'compatibility_flags', 'usage_model'])
    assert.equal(canon(settings[key] ?? []), canon(version.resources.script_runtime[key] ?? []), 'live runtime differs from baseline version');
}

export async function runUpload({approve, call, save, syntax, manifest = pins}) {
  const sidecar = manifest.module + '.map';
  const receipt = {worker: manifest.worker, pull_request: manifest.pull_request, source_sha: manifest.source_merge_sha,
    baseline_version: manifest.baseline_version, candidate_sha256: manifest.candidate_sha256,
    scope: manifest.scope, traffic_change_requested: false};
  const stage = phase => { receipt.phase = phase; save({...receipt}); };
  stage('preflight');
  assert.equal(manifest.release_ready, true, 'manifest release_ready must be true');
  const versionId = manifest.baseline_version;
  assert.match(versionId, uuid);
  const active = async () => {
    const all = (await call(paths.deployment)).deployments;
    const latest = [...all].sort((a, b) => String(b.created_on).localeCompare(String(a.created_on)))[0];
    assert.equal(latest.id, all[0].id, 'deployment order is ambiguous');
    assert.equal(latest.id, manifest.baseline_deployment, 'active deployment is not the reviewed baseline');
    assert.deepEqual(latest.versions, [{version_id: versionId, percentage: 100}], 'active version is not the reviewed baseline at 100%');
  };
  await approve(); await active();
  const version = await call(paths.version(versionId));
  assert.equal(version.id, versionId);
  settingsParity(await call(paths.settings), version);
  const artifact = await call(paths.artifact(versionId));
  assert.equal(artifact.id, versionId);
  assert.equal(artifact.main_module, manifest.module, 'baseline entry module changed');
  const modules = new Map(artifact.modules.map(m => [m.name, Buffer.from(m.content_base64, 'base64')]));
  assert.equal(modules.size, artifact.modules.length, 'duplicate baseline module');
  for (const m of artifact.modules) if (m.name !== sidecar) assert.equal(m.content_type, moduleType, 'unexpected module type: ' + m.name);
  const codeNames = [...modules.keys()].filter(name => name !== sidecar).sort();
  assert.deepEqual(codeNames, Object.keys(manifest.baseline_module_sha256).sort(), 'baseline module set drift');
  for (const name of codeNames) assert.equal(sha(modules.get(name)), manifest.baseline_module_sha256[name], 'baseline module drift: ' + name);
  const entry = applyExact(modules.get(manifest.module), manifest);
  syntax(entry);
  const candidate = new Map(modules);
  candidate.set(manifest.module, entry);
  // Keep stack traces honest: lines that did not change still point at the
  // baseline bundle; the changed lines carry no mapping.
  if (modules.has(sidecar)) candidate.set(sidecar, alignedSourceMap(modules.get(manifest.module), entry, manifest.patches,
    {file: manifest.module, baselineVersion: versionId}));
  receipt.config_parity = true; receipt.baseline_traffic = 100; receipt.source_map = modules.has(sidecar) ? 'realigned' : 'none';
  await approve(); await active(); settingsParity(await call(paths.settings), version);
  assert.equal((await call(paths.list)).items[0]?.id, versionId, 'strict inheritance baseline is not the latest version');
  const metadata = uploadMetadata(version, manifest.source_merge_sha);
  metadata.main_module = manifest.module;
  metadata.annotations['workers/message'] = 'LINE direct slip #' + manifest.pull_request + ' upload-only ' + manifest.candidate_sha256;
  const form = new FormData();
  form.set('metadata', JSON.stringify(metadata));
  for (const [name, bytes] of candidate)
    form.set(name, new Blob([bytes], {type: name === sidecar ? 'application/source-map' : moduleType}), name);
  // One write, never retried: after this point the outcome is read back, not assumed.
  stage('upload-attempted-outcome-unknown');
  const result = await call(paths.upload, 'POST', form);
  assert.match(result.id, uuid); assert.notEqual(result.id, versionId);
  receipt.candidate_version = result.id; stage('uploaded-not-promoted');
  const read = await call(paths.version(result.id));
  assert.equal(read.id, result.id);
  assert.deepEqual(versionConfiguration(read), versionConfiguration(version), 'candidate configuration differs from baseline');
  assert.equal(read.annotations?.['workers/commit_sha'], manifest.source_merge_sha);
  assert.equal(read.annotations?.['workers/message'], metadata.annotations['workers/message']);
  const readBundle = await call(paths.artifact(result.id));
  assert.equal(readBundle.id, result.id);
  assert.equal(readBundle.main_module, manifest.module);
  const readModules = new Map(readBundle.modules.map(m => [m.name, Buffer.from(m.content_base64, 'base64')]));
  assert.equal(readModules.size, readBundle.modules.length);
  if (candidate.has(sidecar)) {
    receipt.source_map_readback = verifyReadbackHashes(readbackModuleHashes(candidate), readbackModuleHashes(readModules), sidecar);
  } else {
    assert.deepEqual([...readModules.keys()].sort(), [...candidate.keys()].sort(), 'readback module set drift');
    for (const [name, bytes] of candidate) assert.equal(sha(readModules.get(name)), sha(bytes), 'readback drift: ' + name);
  }
  assert.equal(sha(readModules.get(manifest.module)), manifest.candidate_sha256, 'candidate entry readback drift');
  await active(); settingsParity(await call(paths.settings), version);
  receipt.exact_code_hash_verified = true; receipt.traffic_unchanged = true;
  stage('upload-readback-complete');
  return receipt;
}

async function main() {
  const e = {...process.env, PRODUCTION_ENVIRONMENT_NAME: environmentName};
  const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trimEnd();
  const approve = async () => {
    assert.equal(e.GITHUB_ACTOR, 'mmdprive'); assert.equal(e.GITHUB_RUN_ATTEMPT, '1');
    assert.equal(e.GITHUB_EVENT_NAME, 'workflow_dispatch'); assert.equal(e.GITHUB_REF, 'refs/heads/main');
    assert.equal(e.PRODUCTION_APPROVED, 'true'); assert.equal(e.APPROVED_SHA, e.GITHUB_SHA);
    await verifyProductionApproval(e); assert.equal((await inspectEnvironment(e)).ready, true);
    validateSourceState({expectedSha: e.GITHUB_SHA, headSha: git('rev-parse', 'HEAD'), dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all')});
    assert.equal(git('merge-base', pins.source_merge_sha, 'HEAD'), pins.source_merge_sha);
  };
  const save = x => writeFileSync(join(e.RUNNER_TEMP, 'line-direct-slip-upload-receipt.json'), JSON.stringify(x, null, 2), {mode: 0o600});
  const syntax = bytes => execFileSync(process.execPath, ['--input-type=module', '--check'], {input: bytes, stdio: ['pipe', 'pipe', 'pipe']});
  const receipt = await runUpload({approve, save, syntax, call: transport(e.CLOUDFLARE_API_TOKEN, fetch, true)});
  if (e.GITHUB_STEP_SUMMARY) writeFileSync(e.GITHUB_STEP_SUMMARY, [
    '### LINE direct slip #' + pins.pull_request + ' — uploaded, not promoted',
    '- Baseline (still serving 100%): `' + receipt.baseline_version + '`',
    '- Candidate (no traffic): `' + receipt.candidate_version + '`',
    '- Source SHA for promotion: `' + receipt.source_sha + '`', ''].join('\n'), {flag: 'a'});
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => { console.error('LINE direct slip upload-only stopped; inspect receipt. No retry.'); process.exitCode = 1; });
