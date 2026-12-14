// Job Board entry options only. Importing this file never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { createCredentialBoundAdminSession } from '../admin-worker/src/credential-bound-admin-session.js';

export const BASELINE = '904ca5476f9b9d688cf546f61ae0ed88c1327b82';
export const BASELINE_VERSION = '14b08081-801d-4d34-8204-91b0bdfec9dc';
export const BASELINE_DEPLOYMENT = 'e593e0db-cfce-4155-a374-0bcec3a6235d';
export const BASELINE_MODULE_SHA256 = '4dfc0e32d20c8676a9486c7abdd80f65f64aa1cecd3e966a7251dd6a9e721c56';
export const WRANGLER_VERSION = '4.173.1';
export const RUNTIME_PATHS = Object.freeze([
  'admin-worker/src/admin-login-hero-worker.js',
  'admin-worker/src/job-board-owner-publish.js',
  'admin-worker/src/job-board-candidate-review.js',
  'admin-worker/src/job-board-telegram-bridge.js',
  'admin-worker/src/telegram-identity-bind-authority.js',
  'shared/job-board-entry-mode.mjs',
]);
const PRIOR_KENJI_PIN = '0caeb7176f642fb4866e9bf7687777271fc49f6a';
const COMPOSER = 'admin-worker/src/applicant-matching-page.js';
const CANDIDATE_REVIEW = 'admin-worker/src/job-board-candidate-review.js';
const OWNER_PANEL_ANCHORS = Object.freeze([
  Object.freeze({ before: 'export function jobBoardCandidateReview() {',
    after: "import { jobBoardOwnerRequest } from './job-board-owner-request.js';\nexport function jobBoardCandidateReview() {" }),
  Object.freeze({ before: '<div id="jb-results"></div>', after: '${jobBoardOwnerRequest()}<div id="jb-results"></div>' }),
  Object.freeze({ before: 'function showEntry(job){entryJob=job?.id?job:null;',
    after: "function showEntry(job){entryJob=job?.id?job:null;root.dispatchEvent?.(new CustomEvent('mmd-job-board-selected',{detail:{job:entryJob}}));" }),
]);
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

// Owner-client binding has its own reviewed release. Keep that panel and its new
// dependency outside this historical six-module entry/Telegram release scope.
export function entryReviewSource(bytes) {
  const original = Buffer.from(bytes), source = original.toString('utf8');
  assert.ok(Buffer.from(source).equals(original), 'review source must be UTF-8');
  if (!/jobBoardOwnerRequest|job-board-owner-request|mmd-job-board-selected/.test(source)) return { bytes: original, transformation: null };
  let stripped = source;
  for (const anchor of [...OWNER_PANEL_ANCHORS].reverse()) {
    assert.equal(stripped.split(anchor.after).length, 2, 'partial or ambiguous owner-panel integration');
    stripped = stripped.replace(anchor.after, anchor.before);
  }
  assert.doesNotMatch(stripped, /jobBoardOwnerRequest|job-board-owner-request|mmd-job-board-selected/, 'unknown owner-panel integration');
  let restored = stripped;
  for (const anchor of OWNER_PANEL_ANCHORS) {
    assert.equal(restored.split(anchor.before).length, 2, 'ambiguous entry integration anchor');
    restored = restored.replace(anchor.before, anchor.after);
  }
  assert.equal(restored, source, 'owner-panel exclusion changed unrelated bytes');
  const result = Buffer.from(stripped);
  return { bytes: result, transformation: {
    path: CANDIDATE_REVIEW, operation: 'exclude-owner-client-panel-from-entry-only-scope', integration_anchors: 3,
    reviewed_sha256: digest(original), entry_scope_sha256: digest(result), reversible: true,
  } };
}

// The optional reader is for credential-free test fixtures. The release entry
// below always reads the reviewed files from the exact approved Git SHA.
export function prepareEntrySource({ directory, repository = process.cwd(), sourceSha, readRuntime }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const repo = resolve(repository), target = resolve(directory), outside = relative(repo, target);
  assert.ok(outside === '..' || outside.startsWith('../'), 'source must be outside approved checkout');
  assert.ok(!existsSync(target), 'isolated directory already exists');
  const entries = treeEntries(repo), baselinePaths = entries.map(entry => entry.path).sort();
  const read = readRuntime || (path => git(repo, 'show', sourceSha + ':' + path));
  const runtime = RUNTIME_PATHS.map(path => {
    const bytes = Buffer.from(read(path));
    return { path, ...(path === CANDIDATE_REVIEW ? entryReviewSource(bytes) : { bytes }) };
  });
  for (const item of runtime) assert.ok(item.bytes.length > 0 && item.bytes.length < 2 * 1024 * 1024);
  mkdirSync(target, { recursive: true });
  const archive = target + '.tar';
  assert.ok(!existsSync(archive));
  run('git', ['archive', '--format=tar', '--output=' + archive, BASELINE], { cwd: repo });
  try { run('tar', ['-xf', archive, '--no-same-owner', '-C', target]); }
  finally { rmSync(archive); }
  assert.deepEqual(files(target), baselinePaths, 'baseline archive inventory differs');
  for (const entry of entries) assert.equal(blobHash(entryBytes(target, entry)), entry.blob, 'baseline bytes changed: ' + entry.path);
  for (const item of runtime) { mkdirSync(dirname(join(target, item.path)), { recursive: true }); writeFileSync(join(target, item.path), item.bytes); }
  assert.deepEqual(files(target), [...new Set([...baselinePaths, ...RUNTIME_PATHS])].sort(), 'unexpected isolated source');
  for (const entry of entries.filter(entry => !RUNTIME_PATHS.includes(entry.path))) {
    assert.equal(blobHash(entryBytes(target, entry)), entry.blob, 'unrelated source changed: ' + entry.path);
  }
  assert.deepEqual(readFileSync(join(target, COMPOSER)), git(repo, 'show', BASELINE + ':' + COMPOSER));
  return { directory: target, manifest: {
    baseline_source_sha: BASELINE, runtime_source_sha: sourceSha, runtime_paths: [...RUNTIME_PATHS],
    runtime_modules: runtime.map(item => ({ path: item.path, sha256: digest(item.bytes) })),
    source_transformations: runtime.filter(item => item.transformation).map(item => item.transformation),
    all_other_baseline_files_unchanged: true, source_configuration_unchanged: true,
    curated_composer_sha256: digest(readFileSync(join(target, COMPOSER))),
  } };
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

export function buildEntryBundle({ prepared, directory, wrangler = 'wrangler' }) {
  assert.equal(prepared.manifest.baseline_source_sha, BASELINE);
  assert.deepEqual(prepared.manifest.runtime_paths, [...RUNTIME_PATHS]);
  const build = resolve(directory); assert.ok(!existsSync(build)); mkdirSync(build, { recursive: true });
  const env = { ...cleanEnvironment(), WRANGLER_LOG_PATH: join(build, 'wrangler.log') };
  const version = run(wrangler, ['--version'], { env }).toString().replace(/\u001b\[[0-9;]*m/g, '').trim();
  assert.equal(version, WRANGLER_VERSION, 'pinned Wrangler required');
  const config = { name: 'admin-worker', main: join(prepared.directory, RUNTIME_PATHS[0]), compatibility_date: '2026-01-01', compatibility_flags: [], send_metrics: false };
  const configPath = join(build, 'config.json'); writeFileSync(configPath, JSON.stringify(config));
  const output = join(build, 'bundle');
  run(wrangler, ['versions', 'upload', '--dry-run', '--config', configPath, '--outdir', output], { env, cwd: prepared.directory, timeout: 60000 });
  assert.deepEqual(readdirSync(output).filter(name => !['README.md', 'admin-login-hero-worker.js.map'].includes(name)), ['admin-login-hero-worker.js']);
  const code = preserveKenjiPins(readFileSync(join(output, 'admin-login-hero-worker.js')));
  const artifact = join(build, 'job-board-entry-candidate.mjs'); writeFileSync(artifact, code);
  run(process.execPath, ['--check', artifact], { env });
  return { code, artifact, config };
}

export async function verifyEntryBundle(artifact) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('network forbidden in artifact test'); };
  try {
    const worker = (await import(pathToFileURL(artifact))).default;
    const id = 'JOB-20261214-4B0C9E512589', origin = 'https://www.mmdbkk.com';
    const url = origin + '/v1/admin/jobs/broadcast/' + id + '/entry-mode', forwarded = [];
    let telegramHealth = { ok: true, worker: 'telegram' }, healthReads = 0;
    const env = { ADMIN_LOGIN_CREDENTIAL: 'local-fixture-credential', ADMIN_SESSION_SECRET: 'local-fixture-secret',
      TELEGRAM_ROUTER: { async fetch(request) {
        assert.equal(request.method, 'GET'); assert.equal(request.url, 'https://telegram-worker/health'); healthReads++;
        return Response.json(telegramHealth);
      } },
      PUBLIC_JOB_BOARD_WORKER: { async fetch(request) {
        forwarded.push({ url: request.url, body: await request.json() });
        if (new URL(request.url).pathname === '/__internal/job-board/telegram/consume') {
          return Response.json({ ok: true, state: 'verified', telegram_verified: true, newly_verified: true });
        }
        return Response.json({ ok: true, job: { id, broadcast_url: 'https://mmdbkk.com/j/4B0C9E512589', public: { application_entry_mode: 'direct' } } });
      } },
    };
    const request = headers => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ application_entry_mode: 'direct', expected_updated_at: '2026-12-14T12:00:00.000Z', status: 'closed' }) });
    assert.equal((await worker.fetch(request(), env, { waitUntil() {} })).status, 401);
    const token = await createCredentialBoundAdminSession(new Request(url), { id: 'fixture', role: 'owner' }, env);
    assert.equal((await worker.fetch(request({ cookie: 'mmd_admin_gate_v1=' + token, origin: 'https://untrusted.example' }), env, { waitUntil() {} })).status, 403);
    const response = await worker.fetch(request({ cookie: 'mmd_admin_gate_v1=' + token, origin }), env, { waitUntil() {} });
    assert.equal(response.status, 200); assert.equal((await response.json()).job.public.application_entry_mode, 'direct');
    assert.deepEqual(forwarded, [{ url: 'https://public-job-board.internal/__internal/job-board/jobs/' + id + '/entry-mode', body: { application_entry_mode: 'direct', expected_updated_at: '2026-12-14T12:00:00.000Z' } }]);
    const telegramInput = { operation: 'consume_job_board_contact', start_arg: 'jbt_' + 'a'.repeat(43),
      telegram_user_id: '12345678', telegram_chat_id: '12345678', chat_type: 'private', is_bot: false, telegram_username: 'fixture' };
    const bridge = (host, caller, input = telegramInput) => new Request('https://' + host + '/__internal/telegram-identity-bind', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mmd-service-binding': caller }, body: JSON.stringify(input) });
    assert.equal((await worker.fetch(bridge('www.mmdbkk.com', 'telegram-worker'), env, { waitUntil() {} })).status, 403);
    assert.equal((await worker.fetch(bridge('admin-worker.internal', 'public-access-worker'), env, { waitUntil() {} })).status, 403);
    const verified = await worker.fetch(bridge('admin-worker.internal', 'telegram-worker'), env, { waitUntil() {} });
    assert.equal(verified.status, 200); assert.equal((await verified.json()).telegram_verified, true);
    assert.deepEqual(forwarded.at(-1), { url: 'https://public-job-board.internal/__internal/job-board/telegram/consume', body: {
      start_arg: telegramInput.start_arg, telegram_user_id: '12345678', telegram_username: 'fixture', telegram_chat_id: '12345678', chat_type: 'private', is_bot: false } });
    assert.equal(forwarded.length, 2);
    const readiness = () => bridge('admin-worker.internal', 'public-access-worker', { operation: 'job_board_telegram_ready' });
    assert.equal((await worker.fetch(bridge('admin-worker.internal', 'telegram-worker', { operation: 'job_board_telegram_ready' }), env, { waitUntil() {} })).status, 403);
    assert.equal(healthReads, 0);
    assert.equal((await worker.fetch(readiness(), env, { waitUntil() {} })).status, 503, 'old Telegram must not issue new links');
    telegramHealth = { ...telegramHealth, job_board_telegram_contact: { schema: 'mmd_job_board_telegram_contact_v1', ready: false } };
    assert.equal((await worker.fetch(readiness(), env, { waitUntil() {} })).status, 503, 'unconfigured Telegram must not issue new links');
    telegramHealth.job_board_telegram_contact.ready = true;
    const ready = await worker.fetch(readiness(), env, { waitUntil() {} });
    assert.equal(ready.status, 200); assert.deepEqual(await ready.json(), { ok: true, ready: true, schema: 'mmd_job_board_telegram_contact_v1' });
    assert.equal(healthReads, 3);
    assert.ok(!readFileSync(artifact, 'utf8').includes('เริ่มจากลูกค้าหลัก 1 คนได้'), 'unreleased Curated composer entered artifact');
    assert.doesNotMatch(readFileSync(artifact, 'utf8'), /jb-owner-request|create_owner_job_request|mmd-job-board-selected/, 'owner-client feature entered the entry-only artifact');
  } finally { globalThis.fetch = originalFetch; }
}

async function readLiveModule(token, moduleName) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + ROOT + '/content/v2', {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'active artifact read failed');
  assert.match(response.headers.get('content-type') || '', /multipart\/form-data/);
  const parts = [...(await response.formData()).entries()];
  assert.ok(parts.length >= 1 && parts.length <= 2 && parts.every(([name, value]) => [moduleName, moduleName + '.map'].includes(name) && typeof value !== 'string'));
  const entries = parts.filter(([name]) => name === moduleName); assert.equal(entries.length, 1);
  assert.ok(entries[0][1].size > 0 && entries[0][1].size < 20 * 1024 * 1024);
  return new Uint8Array(await entries[0][1].arrayBuffer());
}

async function main() {
  const mode = process.argv[2], repo = process.cwd(), sourceSha = git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-job-board-entry-'));
  if (mode === '--test-bundle') {
    try { const prepared = prepareEntrySource({ directory: join(directory, 'source'), sourceSha }); const built = buildEntryBundle({ prepared, directory: join(directory, 'build') }); await verifyEntryBundle(built.artifact); console.log('Isolated Job Board artifact passed; no production requests.'); }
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
    const current = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(current.status, 200); assert.equal((await current.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const call = (path, options) => (path === `/zones/${ZONE}/workers/routes` ? routeCall : scriptCall)(path, options);
  let prepared, built;
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-entry-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment);
      assert.equal(digest(await readLiveModule(process.env.CLOUDFLARE_API_TOKEN, 'admin-login-hero-worker.js')), BASELINE_MODULE_SHA256, 'active artifact drift');
      prepared = prepareEntrySource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'pinned-live-source-plus-job-board-entry-and-telegram-modules', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board entry options and Telegram verification only; baseline=' + BASELINE + '; release=' + commit } }),
    bundle: async () => { built = buildEntryBundle({ prepared, directory: join(directory, 'build') }); await verifyEntryBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, kenji_shell_asset_pin: BASELINE, configuration: 'inherit-live-strict', delivered_artifact_contracts: 'passed' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete');
  try {
    const actual = digest(await readLiveModule(process.env.CLOUDFLARE_API_TOKEN, 'worker.js'));
    assert.equal(actual, digest(built.code), 'delivered artifact mismatch');
    const active = (await call(ROOT + '/deployments')).deployments?.[0];
    assert.equal(active?.id, released.deployment, 'deployment changed during final readback');
    assert.deepEqual(active?.versions, [{ version_id: released.uploaded_version, percentage: 100 }]);
    save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
    console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-entry-options-only' }));
  } catch { save({ ...released, phase: 'post-release-readback-failed' }); throw Error('Release deployed but final artifact readback failed; inspect receipt without rerunning.'); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
