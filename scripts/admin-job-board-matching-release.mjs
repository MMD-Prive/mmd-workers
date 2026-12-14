// Reviewed Job Board applicant matching only. Importing this file never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { createCredentialBoundAdminSession } from '../admin-worker/src/credential-bound-admin-session.js';

export const BASELINE = '7cc51b7b48fa91107627ed5d328e6106cf88492b';
export const BASELINE_VERSION = 'c09ae622-b5c3-484a-b898-a5dbc6556e43';
export const BASELINE_DEPLOYMENT = '8fc31cca-f355-4d31-ac15-7753cc1096bd';
export const BASELINE_MODULE_SHA256 = '19ac19bc65632bd140aa2ee8f431ba694f5ef766b4c87cde1cef87b2b8b325cf';
export const WRANGLER_VERSION = '4.173.1';
export const RUNTIME_SOURCE = '691baa4bf885a916ef78bacb6960ba05199e27e4';
export const RUNTIME_PATHS = Object.freeze([
  'admin-worker/src/applicant-matching.js',
  'admin-worker/src/applicant-matching-page.js',
]);
const PRIOR_KENJI_PIN = '0caeb7176f642fb4866e9bf7687777271fc49f6a';
const ENTRY_SOURCE = 'admin-worker/src/admin-login-hero-worker.js';
export const digest = value => createHash('sha256').update(value).digest('hex');
const blobHash = value => createHash('sha1').update('blob ' + value.byteLength + '\0').update(value).digest('hex');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options });
const git = (repository, ...args) => run('git', args, { cwd: repository });
const cleanEnvironment = () => ({ ...process.env, CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_API_KEY: '', CLOUDFLARE_ROUTES_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_EMAIL: '', GH_TOKEN: '', GITHUB_TOKEN: '', WRANGLER_SEND_METRICS: 'false' });

export function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'reviewed baseline version drift');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'reviewed baseline deployment drift');
  assert.equal(deployment.strategy, 'percentage');
  assert.deepEqual(deployment.versions, [{ version_id: BASELINE_VERSION, percentage: 100 }]);
  assert.equal(version.annotations?.['workers/message'], 'GitHub Actions ' + BASELINE, 'baseline source mismatch');
  assert.equal(version.annotations?.['workers/tag'], 'gha-' + BASELINE.slice(0, 12), 'baseline tag mismatch');
}

function treeEntries(repository) {
  return git(repository, 'ls-tree', '-r', '-z', BASELINE).toString().split('\0').filter(Boolean).map(line => {
    const match = /^(100644|100755|120000) blob ([a-f0-9]{40})\t(.+)$/.exec(line);
    assert.ok(match && !match[3].startsWith('/') && !match[3].split('/').includes('..'), 'invalid baseline tree entry');
    return { mode: match[1], blob: match[2], path: match[3] };
  });
}
function entryBytes(directory, entry) {
  const path = join(directory, entry.path), stat = lstatSync(path);
  if (entry.mode === '120000') { assert.ok(stat.isSymbolicLink()); return Buffer.from(readlinkSync(path)); }
  assert.ok(stat.isFile() && !stat.isSymbolicLink());
  assert.equal(Boolean(stat.mode & 0o111), entry.mode === '100755');
  return readFileSync(path);
}
function files(directory, prefix = '') {
  return readdirSync(directory, { withFileTypes: true }).flatMap(item => item.isDirectory()
    ? files(join(directory, item.name), prefix + item.name + '/') : [prefix + item.name]).sort();
}

// Both source revisions and the two-file allowlist are fixed by this review.
// Neither workflow inputs nor the release checkout can select other runtime code.
export function validatePreparedSource(prepared, repository = process.cwd()) {
  assert.equal(prepared.manifest.baseline_source_sha, BASELINE);
  assert.equal(prepared.manifest.runtime_source_sha, RUNTIME_SOURCE);
  assert.deepEqual(prepared.manifest.runtime_paths, [...RUNTIME_PATHS], 'unexpected runtime module');
  const entries = treeEntries(repository);
  assert.deepEqual(files(prepared.directory), entries.map(entry => entry.path).sort(), 'unexpected isolated source');
  const runtime = [];
  for (const entry of entries) {
    const bytes = entryBytes(prepared.directory, entry);
    if (RUNTIME_PATHS.includes(entry.path)) {
      assert.deepEqual(bytes, git(repository, 'show', RUNTIME_SOURCE + ':' + entry.path), 'reviewed runtime bytes changed: ' + entry.path);
      runtime.push({ path: entry.path, sha256: digest(bytes) });
    } else assert.equal(blobHash(bytes), entry.blob, 'unrelated source changed: ' + entry.path);
  }
  assert.deepEqual(prepared.manifest.runtime_modules, RUNTIME_PATHS.map(path => runtime.find(item => item.path === path)));
  assert.equal(prepared.manifest.all_other_baseline_files_unchanged, true);
  assert.equal(prepared.manifest.source_configuration_unchanged, true);
  return true;
}

export function prepareMatchingSource({ directory, repository = process.cwd() }) {
  const repo = resolve(repository), target = resolve(directory), outside = relative(repo, target);
  assert.ok(outside === '..' || outside.startsWith('../'), 'source must be outside approved checkout');
  assert.ok(!existsSync(target), 'isolated directory already exists');
  const entries = treeEntries(repo), baselinePaths = entries.map(entry => entry.path).sort();
  const runtime = RUNTIME_PATHS.map(path => ({ path, bytes: git(repo, 'show', RUNTIME_SOURCE + ':' + path) }));
  for (const item of runtime) {
    assert.ok(baselinePaths.includes(item.path), 'reviewed module missing from baseline');
    assert.ok(item.bytes.length > 0 && item.bytes.length < 2 * 1024 * 1024);
  }
  mkdirSync(target, { recursive: true });
  const archive = target + '.tar';
  assert.ok(!existsSync(archive));
  run('git', ['archive', '--format=tar', '--output=' + archive, BASELINE], { cwd: repo });
  try { run('tar', ['-xf', archive, '--no-same-owner', '-C', target]); }
  finally { rmSync(archive); }
  assert.deepEqual(files(target), baselinePaths, 'baseline archive inventory differs');
  for (const entry of entries) assert.equal(blobHash(entryBytes(target, entry)), entry.blob, 'baseline bytes changed: ' + entry.path);
  for (const item of runtime) writeFileSync(join(target, item.path), item.bytes);
  const prepared = { directory: target, manifest: {
    baseline_source_sha: BASELINE, runtime_source_sha: RUNTIME_SOURCE, runtime_paths: [...RUNTIME_PATHS],
    runtime_modules: runtime.map(item => ({ path: item.path, sha256: digest(item.bytes) })),
    all_other_baseline_files_unchanged: true, source_configuration_unchanged: true,
  } };
  validatePreparedSource(prepared, repo);
  return prepared;
}

export function preserveKenjiPins(bytes) {
  const original = Buffer.from(bytes).toString('utf8');
  assert.ok(Buffer.from(original).equals(Buffer.from(bytes)), 'bundle must be UTF-8');
  let code = original;
  for (const ext of ['css', 'js']) {
    const base = 'https://models.mmdbkk.com/webflow/internal/admin/kenji/kenji-admin-v1.' + ext;
    const before = base + '?v=' + PRIOR_KENJI_PIN;
    assert.equal(code.split(base).length, 2, 'ambiguous Kenji asset');
    assert.equal(code.split(before).length, 2, 'unexpected Kenji asset pin');
    code = code.replace(before, base + '?v=' + BASELINE + '?v=' + PRIOR_KENJI_PIN);
  }
  assert.equal(code.replaceAll('?v=' + BASELINE + '?v=' + PRIOR_KENJI_PIN, '?v=' + PRIOR_KENJI_PIN), original);
  return Buffer.from(code);
}

export function buildMatchingBundle({ prepared, directory, wrangler = 'wrangler', repository = process.cwd() }) {
  validatePreparedSource(prepared, repository);
  const build = resolve(directory); assert.ok(!existsSync(build)); mkdirSync(build, { recursive: true });
  const env = { ...cleanEnvironment(), WRANGLER_LOG_PATH: join(build, 'wrangler.log') };
  const version = run(wrangler, ['--version'], { env }).toString().replace(/\u001b\[[0-9;]*m/g, '').trim();
  assert.equal(version, WRANGLER_VERSION, 'pinned Wrangler required');
  const config = { name: 'admin-worker', main: join(prepared.directory, ENTRY_SOURCE), compatibility_date: '2026-01-01', compatibility_flags: [], send_metrics: false };
  const configPath = join(build, 'config.json'); writeFileSync(configPath, JSON.stringify(config));
  const output = join(build, 'bundle');
  run(wrangler, ['versions', 'upload', '--dry-run', '--config', configPath, '--outdir', output], { env, cwd: prepared.directory, timeout: 60000 });
  assert.deepEqual(readdirSync(output).filter(name => !['README.md', 'admin-login-hero-worker.js.map'].includes(name)), ['admin-login-hero-worker.js']);
  const code = preserveKenjiPins(readFileSync(join(output, 'admin-login-hero-worker.js')));
  const artifact = join(build, 'job-board-matching-candidate.mjs'); writeFileSync(artifact, code);
  run(process.execPath, ['--check', artifact], { env });
  return { code, artifact, config };
}

export async function verifyMatchingBundle(artifact) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('network forbidden in artifact test'); };
  try {
    const worker = (await import(pathToFileURL(artifact))).default;
    const origin = 'https://www.mmdbkk.com', record = 'rec0123456789abcd', jobId = 'JOB-TEST';
    const url = origin + '/v1/admin/my-mmd/your-request?match_record=' + record + '&job=' + jobId;
    const message = 'ข้อความถึงลูกค้า\n<img src=x onerror="alert(1)">';
    const payload = { schema: 'mmd_customer_request_v1', request_type: 'your_request', status: 'received',
      model: { display_name: 'หาโมเดลใหม่ตามสเปก', audience: 'public',
        reason: 'คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 12,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร' } };
    const row = { job_id: jobId, application_ref: 'APP-ONE', submission_status: 'submitted',
      workflow_status: 'candidate_pending_owner', applicant: { nickname: 'Fixture', share_profile_consent: true,
        customer_message: message, phone: 'secret-phone', line_id: 'secret-line' }, uploads: [{ slot: 1 }, { slot: 9 }, { slot: 10 }] };
    let job = { id: jobId, status: 'published', public: { world: 'public', listing_kind: 'job' } };
    let rows = [row], reads = 0, bindingReads = 0;
    const env = { ADMIN_LOGIN_CREDENTIAL: 'local-fixture-credential', ADMIN_SESSION_SECRET: 'local-fixture-secret',
      AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'fixture',
      AIRTABLE_HTTP: { async fetch(_url, init = {}) {
        assert.equal(init.method || 'GET', 'GET'); reads++;
        assert.equal(new URL(_url).href, 'https://api.airtable.com/v0/fixture/' + encodeURIComponent('MMD — Console Inbox') + '/' + record);
        return Response.json({ id: record, fields: { payload_json: JSON.stringify(payload) } });
      } }, PUBLIC_JOB_BOARD_WORKER: { async fetch(request) {
        assert.equal(request.method, 'GET'); bindingReads++;
        assert.equal(new URL(request.url).hostname, 'public-job-board.internal');
        assert.equal(request.headers.get('x-mmd-owner-scope'), digest('broadcast-owner:fixture'));
        assert.equal(new URL(request.url).pathname, '/__internal/job-board/jobs/' + jobId + '/candidates');
        return Response.json({ ok: true, job, candidates: rows, next_cursor: null });
      } },
    };
    const invoke = (cookie, extra = '') => worker.fetch(new Request(url + extra, { headers: cookie ? { cookie } : {} }), env, { waitUntil() {} });
    assert.equal((await invoke()).status, 401); assert.equal(reads, 0); assert.equal(bindingReads, 0);
    const token = await createCredentialBoundAdminSession(new Request(url), { id: 'fixture', role: 'owner' }, env);
    const cookie = 'mmd_admin_gate_v1=' + token;
    const response = await invoke(cookie); assert.equal(response.status, 200);
    const data = await response.json(); assert.equal(data.matches.length, 1);
    assert.equal(data.matches[0].customer_message, message);
    assert.deepEqual(data.matches[0].media_slots, [1, 9, 10]);
    assert.doesNotMatch(JSON.stringify(data), /secret-|line_id|phone/);
    for (const unsafe of [{ ...row, application_kind: 'direct_contact' }, { ...row, application_ref: 'APP-CONTACT-TEST' },
      { ...row, applicant: { ...row.applicant, share_profile_consent: false } }]) {
      rows = [unsafe]; const denied = await invoke(cookie); assert.equal(denied.status, 200);
      assert.deepEqual((await denied.json()).matches, []);
    }
    rows = [row]; job = { ...job, public: { world: 'private', listing_kind: 'job' } };
    assert.equal((await invoke(cookie)).status, 409);
    job = { ...job, public: { world: 'public', listing_kind: 'unknown' } };
    assert.equal((await invoke(cookie)).status, 409);
    job = { ...job, public: { world: 'public', listing_kind: 'job' }, status: 'closed' };
    assert.equal((await invoke(cookie)).status, 409);
    assert.equal((await invoke(cookie, '&include_closed=1')).status, 200);
    // The exact reviewed renderer is already exercised by the existing DOM suite;
    // ensure this compiled ingress contains its literal-text review affordance.
    const code = readFileSync(artifact, 'utf8');
    assert.ok(code.includes('curated-customer-message'));
    assert.ok(code.includes('ข้อความถึงลูกค้า'));
    assert.ok(code.includes('data-curated-reviewed'));
  } finally { globalThis.fetch = originalFetch; }
}

export function decodeVersionModule(version, versionId, moduleName) {
  assert.equal(version?.id, versionId, 'artifact version drift');
  assert.equal(version.modules?.length, 1, 'unexpected deployed modules');
  const module = version.modules[0];
  assert.equal(module.name, moduleName, 'unexpected deployed module');
  assert.equal(module.content_type, 'application/javascript+module');
  assert.equal(typeof module.content_base64, 'string');
  const bytes = Buffer.from(module.content_base64, 'base64');
  assert.ok(bytes.length > 0 && bytes.length < 20 * 1024 * 1024);
  assert.equal(bytes.toString('base64'), module.content_base64, 'invalid artifact encoding');
  return bytes;
}
async function readVersionModule(call, version, moduleName) {
  return decodeVersionModule(await call(`/accounts/${ACCOUNT}/workers/workers/admin-worker/versions/${version}?include=modules,sourcemaps`), version, moduleName);
}

async function main() {
  const mode = process.argv[2], repo = process.cwd();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-job-board-matching-'));
  if (mode === '--test-bundle') {
    try { const prepared = prepareMatchingSource({ directory: join(directory, 'source') }); const built = buildMatchingBundle({ prepared, directory: join(directory, 'build') }); await verifyMatchingBundle(built.artifact); console.log('Isolated Job Board artifact passed; no production requests.'); }
    finally { rmSync(directory, { recursive: true, force: true }); }
    return;
  }
  assert.equal(mode, '--execute-approved');
  assert.equal(process.env.PRODUCTION_APPROVED, 'true');
  assert.equal(process.env.PRODUCTION_ENVIRONMENT_NAME, 'mmd-production-mutation');
  assert.equal(process.env.GITHUB_REPOSITORY, 'MMD-Prive/mmd-workers');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1', 'new dispatch required after failure');
  assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION); assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT);
  const sha = process.env.GITHUB_SHA, releaseId = process.env.GITHUB_RUN_ID + '.' + process.env.GITHUB_RUN_ATTEMPT;
  assert.match(releaseId, /^\d+\.1$/); assert.ok(process.env.RUNNER_TEMP);
  const approve = async () => {
    await verifyProductionApproval(process.env);
    assert.equal((await inspectEnvironment(process.env)).ready, true, 'main-only protected environment required');
    validateSourceState({ expectedSha: sha, headSha: git(repo, 'rev-parse', 'HEAD').toString().trim(), dirtyStatus: git(repo, 'status', '--porcelain=v1', '--untracked-files=all').toString().trim() });
    git(repo, 'merge-base', '--is-ancestor', BASELINE, sha);
    git(repo, 'merge-base', '--is-ancestor', RUNTIME_SOURCE, sha);
    const current = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(current.status, 200); assert.equal((await current.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const call = (path, options) => (path === `/zones/${ZONE}/workers/routes` ? routeCall : scriptCall)(path, options);
  let prepared, built;
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-matching-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment);
      assert.equal(digest(await readVersionModule(call, BASELINE_VERSION, 'admin-login-hero-worker.js')), BASELINE_MODULE_SHA256, 'active artifact drift');
      prepared = prepareMatchingSource({ directory: join(directory, 'source') });
      return { commit_sha: sha, dirty_tree: false, method: 'pinned-live-source-plus-two-reviewed-applicant-matching-modules', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board applicant matching only; baseline=' + BASELINE + '; runtime=' + RUNTIME_SOURCE + '; release=' + commit } }),
    bundle: async () => { built = buildMatchingBundle({ prepared, directory: join(directory, 'build') }); await verifyMatchingBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, kenji_shell_asset_pin: BASELINE, configuration: 'inherit-live-strict', delivered_artifact_contracts: 'passed' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete');
  try {
    const actual = digest(await readVersionModule(call, released.uploaded_version, 'worker.js'));
    assert.equal(actual, digest(built.code), 'delivered artifact mismatch');
    const active = (await call(ROOT + '/deployments')).deployments?.[0];
    assert.equal(active?.id, released.deployment, 'deployment changed during final readback');
    assert.deepEqual(active?.versions, [{ version_id: released.uploaded_version, percentage: 100 }]);
    save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
    console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-applicant-matching-only' }));
  } catch { save({ ...released, phase: 'post-release-readback-failed' }); throw Error('Release deployed but final artifact readback failed; inspect receipt without rerunning.'); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
