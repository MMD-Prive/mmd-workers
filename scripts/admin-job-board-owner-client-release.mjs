// Fixed owner presentation page overlay over the observed Admin artifact. No calls on import.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareMatchingSource, preserveKenjiPins, verifyMatchingBundle, decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { createCredentialBoundAdminSession } from '../admin-worker/src/credential-bound-admin-session.js';
import { verifyByYourRequestBrowser } from './admin-by-your-request-browser-proof.mjs';

export const BASELINE_VERSION = 'a3cc7745-6ca3-4faf-b4af-327091c5b631';
export const BASELINE_DEPLOYMENT = '64bf4792-cd60-4a70-ab72-1ec8741c894e';
export const BASELINE_MODULE_SHA256 = 'c4d574c88c3b25d395c736d537d0e649c89f9dc0dc66fd12524459f918e9f48d';
export const BASELINE_SOURCE = '7cc51b7b48fa91107627ed5d328e6106cf88492b';
export const PRESERVED_SOURCE = '691baa4bf885a916ef78bacb6960ba05199e27e4';
export const BASELINE_RELEASE = '3e9eaf1cfc28ee6fe1a58d5fb433665682a1f73e';
export const PRESERVED_IDENTITY_SOURCE = '7a45c686955d7b0f4b9d741e3c9b78eac12e03f1';
export const PRESERVED_IDENTITY_PATH = 'admin-worker/src/job-board-curated-admission.js';
export const BASELINE_MESSAGE = 'By Your Request browser bootstrap only; baseline=7ca5981a-6e1a-48ac-920e-124e346ac3a9; runtime=' + BASELINE_RELEASE;
export const PRESERVED_OWNER_PATHS = Object.freeze(['admin-worker/src/by-your-request-admin.js', 'admin-worker/src/job-board-owner-request-create.js', 'admin-worker/src/applicant-matching-page.js']);
export const RUNTIME_PATHS = Object.freeze(['admin-worker/src/applicant-matching-page.js']);
const MATCHING_MODULE_START = '\n// ../source/admin-worker/src/applicant-matching-page.js\n';
const MATCHING_MODULE_END = '\n// ../source/admin-worker/src/by-your-request-admin.js\ninit_per_rename_client_search();\n';
export const digest = x => createHash('sha256').update(x).digest('hex');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options });
const git = (repo, ...args) => run('git', args, { cwd: repo });
const bytes = path => lstatSync(path).isSymbolicLink() ? Buffer.from(readlinkSync(path)) : readFileSync(path);
function inventory(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap(x => x.isDirectory()
    ? inventory(join(directory, x.name), prefix + x.name + '/') : [prefix + x.name]).sort();
}
function snapshot(directory) {
  return Object.fromEntries(inventory(directory).map(path => [path, { hash: digest(bytes(join(directory, path))), mode: lstatSync(join(directory, path)).mode }]));
}
export function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'reviewed baseline version drift');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'reviewed baseline deployment drift');
  assert.equal(deployment.strategy, 'percentage');
  assert.deepEqual(deployment.versions, [{ version_id: BASELINE_VERSION, percentage: 100 }]);
  assert.equal(version.annotations?.['workers/commit_sha'], BASELINE_RELEASE, 'baseline release drift');
  assert.equal(version.annotations?.['workers/message'], BASELINE_MESSAGE, 'baseline source drift');
  assert.equal(version.annotations?.['workers/triggered_by'], 'version_upload', 'baseline upload provenance drift');
}
function validatePreservedSource(prepared) {
  assert.equal(prepared.manifest.baseline_source_sha, BASELINE_SOURCE);
  assert.equal(prepared.manifest.baseline_version, BASELINE_VERSION);
  assert.equal(prepared.manifest.preserved_source_sha, PRESERVED_SOURCE);
  assert.deepEqual(snapshot(prepared.directory), prepared.expected, 'isolated source or configuration drift');
  const identity = prepared.manifest.preserved_identity_guard;
  assert.equal(identity?.path, PRESERVED_IDENTITY_PATH);
  assert.equal(identity?.source_sha, PRESERVED_IDENTITY_SOURCE);
  assert.equal(digest(bytes(join(prepared.directory, PRESERVED_IDENTITY_PATH))), identity.sha256, 'preserved identity guard drift');
  assert.equal(prepared.manifest.preserved_owner_source_sha, BASELINE_RELEASE);
  assert.deepEqual(prepared.manifest.preserved_owner_runtime_modules.map(item => item.path), [...PRESERVED_OWNER_PATHS]);
  for (const item of prepared.manifest.preserved_owner_runtime_modules) {
    if (!RUNTIME_PATHS.includes(item.path)) assert.equal(digest(bytes(join(prepared.directory, item.path))), item.sha256, 'preserved owner binding drift');
  }
}
export function validatePreparedSource(prepared) {
  validatePreservedSource(prepared);
  assert.match(prepared.manifest.runtime_source_sha, /^[a-f0-9]{40}$/);
  assert.deepEqual(prepared.manifest.runtime_paths, [...RUNTIME_PATHS]);
  for (const item of prepared.manifest.runtime_modules) {
    assert.ok(RUNTIME_PATHS.includes(item.path));
    assert.equal(digest(bytes(join(prepared.directory, item.path))), item.sha256, 'reviewed runtime drift');
  }
  assert.equal(prepared.manifest.runtime_modules.length, RUNTIME_PATHS.length);
}
function preparePreservedSource({ directory, repository }) {
  const prepared = prepareMatchingSource({ directory, repository });
  const identity = git(repository, 'show', PRESERVED_IDENTITY_SOURCE + ':' + PRESERVED_IDENTITY_PATH);
  writeFileSync(join(directory, PRESERVED_IDENTITY_PATH), identity);
  const ownerModules = PRESERVED_OWNER_PATHS.map(path => {
    const content = git(repository, 'show', BASELINE_RELEASE + ':' + path);
    writeFileSync(join(directory, path), content, { mode: 0o644 });
    return { path, sha256: digest(content) };
  });
  const result = { directory, expected: snapshot(directory), manifest: {
    baseline_source_sha: BASELINE_SOURCE, baseline_version: BASELINE_VERSION,
    preserved_source_sha: PRESERVED_SOURCE, preserved_runtime_modules: prepared.manifest.runtime_modules,
    preserved_identity_guard: { path: PRESERVED_IDENTITY_PATH, source_sha: PRESERVED_IDENTITY_SOURCE, sha256: digest(identity) },
    preserved_owner_source_sha: BASELINE_RELEASE, preserved_owner_runtime_modules: ownerModules,
  } };
  validatePreservedSource(result);
  return result;
}
export function prepareOwnerClientSource({ directory, repository = process.cwd(), sourceSha, readRuntime }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const prepared = preparePreservedSource({ directory, repository });
  const expected = prepared.expected;
  const read = readRuntime || (path => git(repository, 'show', sourceSha + ':' + path));
  const modules = [];
  for (const path of RUNTIME_PATHS) {
    const content = Buffer.from(read(path));
    assert.ok(content.length > 0 && content.length < 2 * 1024 * 1024);
    writeFileSync(join(directory, path), content, { mode: 0o644 });
    expected[path] = { hash: digest(content), mode: lstatSync(join(directory, path)).mode };
    modules.push({ path, sha256: digest(content) });
  }
  const result = { directory, expected, manifest: {
    ...prepared.manifest,
    runtime_source_sha: sourceSha, runtime_paths: [...RUNTIME_PATHS], runtime_modules: modules,
    all_other_baseline_source_unchanged: true, source_configuration_unchanged: true,
  } };
  validatePreparedSource(result);
  return result;
}
export function buildOwnerClientBundle({ prepared, directory, wrangler = 'wrangler' }) {
  validatePreparedSource(prepared);
  return buildIsolatedBundle({ prepared, directory, wrangler });
}
function buildIsolatedBundle({ prepared, directory, wrangler }) {
  validatePreservedSource(prepared);
  const build = resolve(directory); assert.ok(!existsSync(build)); mkdirSync(build, { recursive: true });
  const env = { ...process.env, CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_API_KEY: '', CLOUDFLARE_ROUTES_API_TOKEN: '',
    CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_EMAIL: '', GH_TOKEN: '', GITHUB_TOKEN: '', WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_PATH: join(build, 'wrangler.log') };
  assert.equal(run(wrangler, ['--version'], { env }).toString().replace(/\u001b\[[0-9;]*m/g, '').trim(), WRANGLER_VERSION);
  const config = join(build, 'config.json');
  writeFileSync(config, JSON.stringify({ name: 'admin-worker', main: join(prepared.directory, 'admin-worker/src/admin-login-hero-worker.js'), compatibility_date: '2026-01-01', compatibility_flags: [], send_metrics: false }));
  const output = join(build, 'bundle');
  run(wrangler, ['versions', 'upload', '--dry-run', '--config', config, '--outdir', output], { env, cwd: prepared.directory, timeout: 60000 });
  assert.deepEqual(readdirSync(output).filter(x => !['README.md', 'admin-login-hero-worker.js.map'].includes(x)), ['admin-login-hero-worker.js']);
  const code = preserveKenjiPins(readFileSync(join(output, 'admin-login-hero-worker.js')));
  const artifact = join(build, 'owner-client-candidate.mjs'); writeFileSync(artifact, code);
  run(process.execPath, ['--check', artifact], { env });
  return { code, artifact };
}
export function validateReconstructedBaseline(code) {
  const sha256 = digest(code);
  assert.equal(sha256, BASELINE_MODULE_SHA256, 'reconstructed baseline differs from the observed live artifact');
  return { baseline_version: BASELINE_VERSION, sha256, byte_identical_to_live_baseline: true };
}
function matchingArtifactParts(code) {
  const source = Buffer.from(code).toString('utf8');
  assert.deepEqual(Buffer.from(source), Buffer.from(code), 'Admin artifact is not UTF-8');
  assert.equal(source.split(MATCHING_MODULE_START).length, 2, 'ambiguous applicant matching module start');
  assert.equal(source.split(MATCHING_MODULE_END).length, 2, 'ambiguous applicant matching module end');
  const start = source.indexOf(MATCHING_MODULE_START) + MATCHING_MODULE_START.length;
  const end = source.indexOf(MATCHING_MODULE_END);
  assert.ok(end > start, 'invalid applicant matching module boundaries');
  const script = source.slice(start, end);
  assert.ok(script.startsWith('var applicantMatchingScript = String.raw`\n') && script.endsWith('})();`;\n'),
    'unexpected compiled applicant matching script');
  return { prefix: source.slice(0, start), script, suffix: source.slice(end) };
}
export function validateApplicantMatchingArtifactDelta(baseline, candidate) {
  validateReconstructedBaseline(baseline);
  const before = matchingArtifactParts(baseline), after = matchingArtifactParts(candidate);
  assert.equal(after.prefix, before.prefix, 'unrelated compiled Admin bytes changed before matching script');
  assert.equal(after.suffix, before.suffix, 'unrelated compiled Admin bytes changed after matching script');
  assert.notEqual(after.script, before.script, 'applicant matching script has no reviewed delta');
  assert.deepEqual(Buffer.from(after.prefix + before.script + after.suffix), Buffer.from(baseline),
    'reverse matching script patch changed baseline');
  return { baseline_sha256: digest(baseline), candidate_sha256: digest(candidate),
    runtime_path: RUNTIME_PATHS[0], before_script_sha256: digest(before.script), after_script_sha256: digest(after.script),
    before_bytes: baseline.byteLength, after_bytes: candidate.byteLength,
    replacements: 1, reverse_restores_live_baseline: true, all_other_artifact_bytes_unchanged: true };
}
export function verifyBaselineReconstruction({ directory, repository = process.cwd(), wrangler = 'wrangler' }) {
  const prepared = preparePreservedSource({ directory: join(directory, 'source'), repository });
  const built = buildIsolatedBundle({ prepared, directory: join(directory, 'build'), wrangler });
  return validateReconstructedBaseline(built.code);
}
export async function verifyOwnerClientBundle(artifact) {
  await verifyMatchingBundle(artifact);
  const original = globalThis.fetch; globalThis.fetch = async () => { throw Error('network forbidden in artifact test'); };
  try {
    const worker = (await import(pathToFileURL(artifact))).default;
    const origin = 'https://www.mmdbkk.com', id = 'JOB-RELEASE', url = origin + '/v1/admin/my-mmd/your-request?owner_job=' + id;
    let reads = 0, renderFixture = false;
    const recordId = 'recDDDDDDDDDDDDDD', clientId = 'rec12345678901234', createdAt = '2026-12-14T12:00:00.000Z';
    const row = { id: recordId, fields: { source: 'admin_console', intent: 'note_only', status: 'new', payload_json: JSON.stringify({
      schema: 'mmd_customer_request_v1', request_type: 'your_request', request_id: 'req_fixture_owner_serialized',
      canonical_client_id: clientId, line_user_id: 'U' + '1'.repeat(32), created_at: createdAt,
      status: 'received', source: 'owner_job_board', source_job_id: id, archival: false, quota_exempt: true, visibility: 'internal_only',
      model: { display_name: 'หาโมเดลใหม่ตามสเปก', audience: 'public', reason: 'คำขอหาโมเดลใหม่ สเปก EN 3 คน งบรวม 15000 บาท วันเวลา 2030-12-18 20:00 (Asia/Bangkok) ย่าน สาทร' },
      evidence_ids: [], owner_assignment: { confirmed: true, actor_id: 'fixture', confirmed_at: createdAt, per_rename: 'Fixture client',
        identity_index_record_id: 'recBBBBBBBBBBBBBB', identity_source_record_id: 'recCCCCCCCCCCCCCC', job_updated_at: createdAt,
        job_brief_revision: 1, operation_id: 'fixture-operation-123456', request_fingerprint: 'a'.repeat(64) },
    }) } };
    const env = { ADMIN_LOGIN_CREDENTIAL: 'fixture', ADMIN_SESSION_SECRET: 'fixture-secret', AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'fixture',
      AIRTABLE_TABLE_CONSOLE_INBOX: 'tblInboxFixture',
      AIRTABLE_HTTP: { async fetch(input, init = {}) {
        assert.equal(init.method || 'GET', 'GET'); reads++;
        const table = new URL(input.url || input).pathname.split('/').at(-1);
        assert.ok(['tblInboxFixture', 'tblwn6I9VWie5d7Ui', 'tblVv58TCbwh5j1fS'].includes(table), 'unexpected fixture source read');
        return Response.json({ records: renderFixture && table === 'tblInboxFixture' ? [row] : [] });
      } },
      PUBLIC_JOB_BOARD_WORKER: { async fetch(request) {
        assert.equal(request.method, 'GET'); assert.equal(new URL(request.url).pathname, '/__internal/job-board/jobs/' + id); reads++;
        return Response.json({ ok: true, job: { schema: 'mmd_public_job_board_v2.job', id, updated_at: '2030-12-15T10:00:00.000Z', status: 'published', public: { world: 'public', listing_kind: 'job', title: 'Fixture', area: 'สาทร' } } });
      } },
    };
    assert.equal((await worker.fetch(new Request(url), env, {})).status, 401); assert.equal(reads, 0);
    const token = await createCredentialBoundAdminSession(new Request(url), { id: 'fixture', role: 'owner' }, env);
    const headers = { cookie: 'mmd_admin_gate_v1=' + token };
    const response = await worker.fetch(new Request(url, { headers }), env, {});
    assert.equal(response.status, 200);
    const result = await response.json(); assert.equal(result.job.id, id); assert.equal(result.job.eligible, true);
    assert.equal(result.binding, null); assert.equal(result.defaults.budget_thb, null); assert.equal(result.defaults.starts_at, null);
    const rejected = await worker.fetch(new Request(origin + '/v1/admin/my-mmd/your-request', { method: 'POST', headers: { ...headers, 'content-type': 'application/json', origin: 'https://untrusted.example' }, body: JSON.stringify({ action: 'create_owner_job_request' }) }), env, {});
    assert.equal(rejected.status, 403);
    renderFixture = true;
    const pageUrl = origin + '/internal/admin/my-mmd/your-request?q=' + id;
    const page = await worker.fetch(new Request(pageUrl, { headers }), env, {});
    assert.equal(page.status, 200, 'actual compiled Admin page must render');
    const browser = await verifyByYourRequestBrowser(await page.text(), {
      url: pageUrl, expectedRecordId: recordId, expectedSourceJobId: id, expectedQuery: id,
    });
    return { compiled_ingress: 'passed', browser };
  } finally { globalThis.fetch = original; }
}
async function main() {
  const mode = process.argv[2], repo = process.cwd(), sha = process.env.GITHUB_SHA || git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-owner-client-release-'));
  if (mode === '--test-bundle') {
    try {
      verifyBaselineReconstruction({ directory: join(directory, 'baseline') });
      const prepared = prepareOwnerClientSource({ directory: join(directory, 'source'), sourceSha: sha });
      const built = buildOwnerClientBundle({ prepared, directory: join(directory, 'build') });
      const baseline = readFileSync(join(directory, 'baseline/build/owner-client-candidate.mjs'));
      const artifactDelta = validateApplicantMatchingArtifactDelta(baseline, built.code);
      for (const drift of [Buffer.concat([built.code, Buffer.from('\n// unrelated drift')]),
        Buffer.concat([Buffer.from('// unrelated drift\n'), built.code])]) {
        assert.throws(() => validateApplicantMatchingArtifactDelta(baseline, drift), /unrelated compiled Admin bytes changed/);
      }
      assert.throws(() => validateApplicantMatchingArtifactDelta(baseline, baseline), /no reviewed delta/);
      assert.throws(() => validateApplicantMatchingArtifactDelta(baseline, Buffer.concat([built.code, Buffer.from(MATCHING_MODULE_START)])), /ambiguous/);
      const proof = await verifyOwnerClientBundle(built.artifact);
      console.log(JSON.stringify({ ...proof, artifact_delta: artifactDelta, production_requests: false }));
    } finally { rmSync(directory, { recursive: true, force: true }); }
    return;
  }
  assert.equal(mode, '--execute-approved');
  assert.equal(process.env.PRODUCTION_APPROVED, 'true');
  assert.equal(process.env.PRODUCTION_ENVIRONMENT_NAME, 'mmd-production-mutation');
  assert.equal(process.env.GITHUB_REPOSITORY, 'MMD-Prive/mmd-workers');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION); assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT);
  const releaseId = process.env.GITHUB_RUN_ID + '.1'; assert.match(releaseId, /^\d+\.1$/); assert.ok(process.env.RUNNER_TEMP);
  const approve = async () => {
    await verifyProductionApproval(process.env);
    assert.equal((await inspectEnvironment(process.env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git(repo, 'rev-parse', 'HEAD').toString().trim(), dirtyStatus: git(repo, 'status', '--porcelain=v1', '--untracked-files=all').toString().trim() });
    git(repo, 'merge-base', '--is-ancestor', BASELINE_RELEASE, sha);
    const response = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200); assert.equal((await response.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const baseCall = (path, options) => (path === '/zones/' + ZONE + '/workers/routes' ? routeCall : scriptCall)(path, options);
  const readModule = async id => decodeVersionModule(await baseCall('/accounts/' + ACCOUNT + '/workers/workers/admin-worker/versions/' + id + '?include=modules,sourcemaps'), id, 'worker.js');
  let prepared, built, baselineReconstruction, artifactDelta, browserProof;
  const call = async (path, options) => {
    const result = await baseCall(path, options);
    if (options?.method === 'POST' && path === ROOT + '/versions?bindings_inherit=strict') assert.equal(digest(await readModule(result.id)), digest(built.code), 'uploaded artifact bytes differ');
    return result;
  };
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-owner-client-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      baselineReconstruction = verifyBaselineReconstruction({ directory: join(directory, 'baseline') });
      prepared = prepareOwnerClientSource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'owner-presentation-page-only-over-reviewed-live-artifact', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256, baseline_reconstruction: baselineReconstruction };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board owner presentation controls only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => {
      built = buildOwnerClientBundle({ prepared, directory: join(directory, 'build') });
      artifactDelta = validateApplicantMatchingArtifactDelta(readFileSync(join(directory, 'baseline/build/owner-client-candidate.mjs')), built.code);
      browserProof = await verifyOwnerClientBundle(built.artifact);
      return built.code;
    },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, baseline_reconstruction: baselineReconstruction, artifact_delta: artifactDelta, rendered_browser_proof: browserProof, kenji_shell_asset_pin: BASELINE_SOURCE, configuration: 'inherit-live-strict', delivered_artifact_contracts: 'passed' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete');
  const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, digest(built.code));
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-owner-client-binding' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

