// Close intake through the existing owner session. Preserve the observed Admin artifact.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareOwnerClientSource, buildOwnerClientBundle, verifyOwnerClientBundle } from './admin-job-board-owner-client-release.mjs';
import { preserveKenjiPins, decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { createCredentialBoundAdminSession } from '../admin-worker/src/credential-bound-admin-session.js';

export const BASELINE_VERSION = 'e566add0-dd30-46f7-996e-7489ab4f9f26';
export const BASELINE_DEPLOYMENT = '33369c1d-ce9b-41ae-8c5c-0a9bd2b4d766';
export const BASELINE_SOURCE = '73e96e7636a5cf955680a067d9cc1e6c98a7a666';
// The live annotation names the reviewed PR head; GitHub squash-merged it here.
export const BASELINE_MERGED_SOURCE = '595e736ef7ae72e08c424f42529c3faa069be0b7';
export const BASELINE_MODULE_SHA256 = '80e99b6604d7801522dbea9bea92ac8b71639809953219bcb84d06461ac693be';
export const PRESERVED_OWNER_SOURCE = 'ef949e6b5341e650eeef74971cea714a068e2b72';
export const PRESERVED_OWNER_SHA256 = 'f11b56ef23a70c465776fdc328142b02f1b36c82ee3943eca99b1ee8605dd6ee';
// The seven insertions already deployed by PR #3620 were published with exact
// hashes and anchors. Replay that manifest, then prove only the close delta
// differs from the current live artifact. Do not rebuild unrelated main code.
const PRESERVED_LANE = JSON.parse(readFileSync(new URL('./admin-job-board-owner-close-preserved-lane.json', import.meta.url), 'utf8'));
export const RUNTIME_PATHS = Object.freeze(['admin-worker/src/job-board-owner-publish.js', 'admin-worker/src/admin-login-hero-worker.js']);
const START = '\n// ../source/admin-worker/src/job-board-owner-publish.js\n';
const END = '\n// ../source/admin-worker/src/applicant-matching.js\n';
const CLOSE_DISPATCH = '    if (isAdminJobBoardCloseRequest(normalizedPath3, method)) {\n      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);\n      return handleAdminJobBoardClose(request, runtimeEnv, actor);\n    }\n';
export const digest = value => createHash('sha256').update(value).digest('hex');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options });
const git = (repo, ...args) => run('git', args, { cwd: repo });
const bytes = path => lstatSync(path).isSymbolicLink() ? Buffer.from(readlinkSync(path)) : readFileSync(path);
const inventory = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap(x => x.isDirectory() ? inventory(join(dir, x.name), prefix + x.name + '/') : [prefix + x.name]).sort();
const snapshot = dir => Object.fromEntries(inventory(dir).map(path => [path, { hash: digest(bytes(join(dir, path))), mode: lstatSync(join(dir, path)).mode }]));
const cleanEnv = () => ({ ...process.env, CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_API_KEY: '', CLOUDFLARE_ROUTES_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '', CLOUDFLARE_EMAIL: '', GH_TOKEN: '', GITHUB_TOKEN: '', WRANGLER_SEND_METRICS: 'false' });

export function preserveLiveCompensationLane(code, { baseline = false } = {}) {
  const before = Buffer.from(code).toString('utf8');
  assert.deepEqual(Buffer.from(before), Buffer.from(code), 'Admin artifact is not UTF-8');
  assert.equal(PRESERVED_LANE.schema, 'mmd.exact-live-admin-insertions.v1');
  assert.equal(PRESERVED_LANE.baseline_sha256, PRESERVED_OWNER_SHA256);
  assert.equal(PRESERVED_LANE.candidate_sha256, BASELINE_MODULE_SHA256);
  assert.equal(PRESERVED_LANE.insertions.length, 7);
  if (baseline) assert.equal(digest(code), PRESERVED_OWNER_SHA256, 'preserved owner baseline differs');
  const insertions = PRESERVED_LANE.insertions.map(item => {
    assert.equal(digest(item.insert_text), item.insert_sha256, 'preserved compensation insertion drift');
    const anchor = item.before_context + item.after_context;
    assert.equal(before.split(anchor).length, 2, 'preserved compensation anchor is missing or ambiguous: ' + item.label);
    const offset = before.indexOf(anchor) + item.before_context.length;
    if (baseline) {
      assert.equal(offset, item.js_utf16_offset, 'preserved compensation offset drift');
      assert.equal(Buffer.byteLength(before.slice(0, offset)), item.utf8_byte_offset);
    }
    return { ...item, offset };
  }).sort((a, b) => b.offset - a.offset);
  let after = before;
  for (const item of insertions) after = after.slice(0, item.offset) + item.insert_text + after.slice(item.offset);
  let restored = after;
  for (const item of [...insertions].reverse()) {
    assert.equal(restored.slice(item.offset, item.offset + item.insert_text.length), item.insert_text);
    restored = restored.slice(0, item.offset) + restored.slice(item.offset + item.insert_text.length);
  }
  assert.equal(restored, before, 'compensation preservation changed unrelated bytes');
  if (baseline) assert.equal(digest(after), BASELINE_MODULE_SHA256, 'current live baseline reconstruction mismatch');
  return Buffer.from(after);
}

export function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'live Admin version changed');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'live Admin deployment changed');
  assert.equal(deployment.strategy, 'percentage');
  assert.deepEqual(deployment.versions, [{ version_id: BASELINE_VERSION, percentage: 100 }]);
  assert.equal(version.annotations?.['workers/commit_sha'], BASELINE_SOURCE, 'live source changed');
}
export function prepareOwnerCloseSource({ directory, repository = process.cwd(), sourceSha, readRuntime }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const baseline = prepareOwnerClientSource({ directory, repository, sourceSha: PRESERVED_OWNER_SOURCE });
  const expected = snapshot(directory);
  const read = readRuntime || (path => git(repository, 'show', sourceSha + ':' + path));
  const modules = RUNTIME_PATHS.map(path => {
    const before = bytes(join(directory, path)), content = Buffer.from(read(path));
    assert.ok(content.length > 0 && content.length < 2 * 1024 * 1024);
    writeFileSync(join(directory, path), content);
    expected[path] = { hash: digest(content), mode: lstatSync(join(directory, path)).mode };
    return { path, before_sha256: digest(before), sha256: digest(content) };
  });
  assert.deepEqual(snapshot(directory), expected, 'unrelated isolated source changed');
  return { directory, expected, manifest: { baseline_version: BASELINE_VERSION, baseline_source: BASELINE_SOURCE, baseline_merged_source: BASELINE_MERGED_SOURCE,
    runtime_source_sha: sourceSha, runtime_paths: [...RUNTIME_PATHS], runtime_modules: modules,
    preserved_source: baseline.manifest,
    preserved_compensation_lane: { source: BASELINE_SOURCE, insertions: 7, applied_to: 'compiled-artifact', baseline_sha256: BASELINE_MODULE_SHA256 },
    all_other_source_unchanged: true, configuration_unchanged: true } };
}
export function buildOwnerCloseBundle({ prepared, directory, wrangler = 'wrangler' }) {
  assert.deepEqual(snapshot(prepared.directory), prepared.expected, 'source drift after review');
  const build = resolve(directory); assert.ok(!existsSync(build)); mkdirSync(build, { recursive: true });
  const env = { ...cleanEnv(), WRANGLER_LOG_PATH: join(build, 'wrangler.log') };
  assert.equal(run(wrangler, ['--version'], { env }).toString().replace(/\u001b\[[0-9;]*m/g, '').trim(), WRANGLER_VERSION);
  const config = join(build, 'config.json');
  writeFileSync(config, JSON.stringify({ name: 'admin-worker', main: join(prepared.directory, RUNTIME_PATHS[1]), compatibility_date: '2026-01-01', compatibility_flags: [], send_metrics: false }));
  const output = join(build, 'bundle');
  run(wrangler, ['versions', 'upload', '--dry-run', '--config', config, '--outdir', output], { env, cwd: prepared.directory, timeout: 60000 });
  assert.deepEqual(readdirSync(output).filter(x => !['README.md', 'admin-login-hero-worker.js.map'].includes(x)), ['admin-login-hero-worker.js']);
  const code = preserveLiveCompensationLane(preserveKenjiPins(readFileSync(join(output, 'admin-login-hero-worker.js'))));
  const artifact = join(build, 'owner-close-candidate.mjs'); writeFileSync(artifact, code);
  run(process.execPath, ['--check', artifact], { env });
  return { code, artifact };
}
export function validateCloseArtifactDelta(baseline, candidate) {
  assert.equal(digest(baseline), BASELINE_MODULE_SHA256, 'baseline differs from live Admin');
  const before = Buffer.from(baseline).toString('utf8'), after = Buffer.from(candidate).toString('utf8');
  for (const source of [before, after]) {
    assert.equal(source.split(START).length, 2); assert.equal(source.split(END).length, 2);
    assert.ok(source.indexOf(END) > source.indexOf(START));
  }
  assert.equal(before.includes(CLOSE_DISPATCH), false);
  assert.equal(after.split(CLOSE_DISPATCH).length, 2, 'close route must dispatch once through the existing owner gate');
  const priorModule = before.slice(before.indexOf(START), before.indexOf(END));
  const nextModule = after.slice(after.indexOf(START), after.indexOf(END));
  assert.notEqual(nextModule, priorModule, 'close module unchanged');
  const restored = (after.slice(0, after.indexOf(START)) + priorModule + after.slice(after.indexOf(END))).replace(CLOSE_DISPATCH, '');
  assert.ok(restored === before, 'unrelated compiled Admin bytes changed');
  return { baseline_sha256: digest(baseline), candidate_sha256: digest(candidate), runtime_paths: [...RUNTIME_PATHS],
    reverse_restores_live_baseline: true, all_other_artifact_bytes_unchanged: true };
}
async function verifyCloseRoute(worker) {
  const origin = 'https://www.mmdbkk.com', id = 'JOB-CLOSE-FIXTURE', stamp = '2030-12-15T10:00:00.000Z';
  const url = origin + '/v1/admin/jobs/broadcast/' + id + '/close', calls = [];
  const env = { ADMIN_LOGIN_CREDENTIAL: 'fixture', ADMIN_SESSION_SECRET: 'fixture-secret',
    PUBLIC_JOB_BOARD_WORKER: { async fetch(request) {
      calls.push({ path: new URL(request.url).pathname, method: request.method, scope: request.headers.get('x-mmd-owner-scope'), body: await request.json() });
      return Response.json({ ok: true, job: { id, status: 'closed', updated_at: '2030-12-15T10:01:00.000Z', public: { world: 'public' } } });
    } },
  };
  const make = headers => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ expected_updated_at: stamp }) });
  assert.equal((await worker.fetch(make({}), env, {})).status, 401); assert.equal(calls.length, 0);
  const token = await createCredentialBoundAdminSession(new Request(url), { id: 'fixture-owner', role: 'owner' }, env);
  const cookie = 'mmd_admin_gate_v1=' + token;
  assert.equal((await worker.fetch(make({ cookie, origin: 'https://untrusted.example' }), env, {})).status, 403);
  assert.equal(calls.length, 0);
  const response = await worker.fetch(make({ cookie, origin }), env, {});
  assert.equal(response.status, 200); assert.equal((await response.json()).job.status, 'closed');
  assert.equal(calls.length, 1); assert.equal(calls[0].path, '/__internal/job-board/jobs/' + id + '/close');
  assert.equal(calls[0].method, 'POST'); assert.match(calls[0].scope, /^[a-f0-9]{64}$/);
  assert.deepEqual(calls[0].body, { expected_updated_at: stamp });
  return { origin, env, cookie };
}

// PRs must also exercise the current ingress with its own dependency tree.
// Never mix today's imports into the historical two-module release overlay.
async function verifyCurrentCloseRoute(repository) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('network forbidden in current close contract'); };
  try {
    const worker = (await import(pathToFileURL(join(repository, RUNTIME_PATHS[1])))).default;
    await verifyCloseRoute(worker);
  } finally { globalThis.fetch = original; }
}

export async function verifyOwnerCloseBundle(artifact) {
  const preserved = await verifyOwnerClientBundle(artifact);
  const original = globalThis.fetch; globalThis.fetch = async () => { throw Error('network forbidden in close contract'); };
  try {
    const worker = (await import(pathToFileURL(artifact))).default;
    const { origin, env, cookie } = await verifyCloseRoute(worker);
    // Exercise the retained PR #3620 control from the delivered HTML. A missing
    // choice must still block Price, and both existing money lanes must work.
    const pageUrl = origin + '/internal/admin/jobs/create-job';
    const page = await worker.fetch(new Request(pageUrl, { headers: { cookie } }), env, {});
    assert.equal(page.status, 200);
    const { JSDOM, VirtualConsole } = await import('jsdom');
    const errors = [], virtualConsole = new VirtualConsole();
    virtualConsole.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(await page.text(), { url: pageUrl, runScripts: 'outside-only', virtualConsole });
    let browserRequests = 0;
    try {
      dom.window.scrollTo = () => {};
      dom.window.fetch = async () => { browserRequests++; throw Error('network forbidden in retained Create Job proof'); };
      for (const script of dom.window.document.scripts) {
        if (!script.type || script.type === 'text/javascript') dom.window.eval(script.textContent);
      }
      const lane = dom.window.document.getElementById('modelWorkLane');
      assert.ok(lane && lane.required);
      assert.deepEqual([...lane.options].map(option => option.value), ['', 'public_model', 'private_model']);
      dom.window.document.getElementById('amount').value = '10000';
      const next = dom.window.document.getElementById('next5');
      const notice = dom.window.document.getElementById('priceNotice');
      next.click(); assert.equal(notice.classList.contains('hide'), false);
      for (const value of ['public_model', 'private_model']) { lane.value = value; next.click(); assert.equal(notice.classList.contains('hide'), true); }
      assert.deepEqual(errors, []); assert.equal(browserRequests, 0);
    } finally { dom.window.close(); }
    return { preserved, preserved_compensation_lane: { required_choice: 'passed', public_and_private: 'passed', browser_requests: browserRequests, browser_errors: errors.length },
      close: { owner_session: 'passed', cross_origin: 'rejected', unauthenticated: 'rejected', fixture_writes: 1 }, production_requests: false };
  } finally { globalThis.fetch = original; }
}
export function reconstructBaseline({ directory, repository = process.cwd(), wrangler = 'wrangler' }) {
  const prepared = prepareOwnerClientSource({ directory: join(directory, 'source'), repository, sourceSha: PRESERVED_OWNER_SOURCE });
  const built = buildOwnerClientBundle({ prepared, directory: join(directory, 'build'), wrangler });
  const code = preserveLiveCompensationLane(built.code, { baseline: true });
  writeFileSync(built.artifact, code);
  return { ...built, code };
}
async function main() {
  const mode = process.argv[2], repo = process.cwd(), sha = process.env.GITHUB_SHA || git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-owner-close-release-'));
  if (mode === '--test-bundle') {
    try {
      const baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      // #3625 is the exact Owner Close artifact used as the Curated Media baseline.
      // Keep manual release validation on the requested SHA, including its delta guards.
      const pullRequest = process.env.GITHUB_EVENT_NAME === 'pull_request';
      const sourceSha = pullRequest ? 'fa2beb2517fc417b12c8a1c0a07d2c9b57b32cbe' : sha;
      if (pullRequest) await verifyCurrentCloseRoute(repo);
      const prepared = prepareOwnerCloseSource({ directory: join(directory, 'source'), sourceSha });
      const built = buildOwnerCloseBundle({ prepared, directory: join(directory, 'build') });
      const delta = validateCloseArtifactDelta(baseline.code, built.code);
      if (pullRequest) assert.equal(delta.candidate_sha256, '4de20622abab9ce0c94eee1c6026aea6721994dd8c5b40a79ee3c5a70c65dd37', 'reviewed Owner Close artifact changed');
      assert.throws(() => validateCloseArtifactDelta(baseline.code, Buffer.concat([built.code, Buffer.from('\n// unrelated')])), /unrelated compiled/);
      const missingLane = Buffer.from(built.code.toString().replace(PRESERVED_LANE.insertions[0].insert_text, ''));
      assert.throws(() => validateCloseArtifactDelta(baseline.code, missingLane), /unrelated compiled/);
      console.log(JSON.stringify({ sourceSha, currentIngressSha: pullRequest ? sha : undefined, delta, proof: await verifyOwnerCloseBundle(built.artifact) }));
    } finally { rmSync(directory, { recursive: true, force: true }); }
    return;
  }
  assert.equal(mode, '--execute-approved');
  assert.equal(process.env.PRODUCTION_APPROVED, 'true');
  assert.equal(process.env.PRODUCTION_ENVIRONMENT_NAME, 'mmd-production-mutation');
  assert.equal(process.env.GITHUB_REPOSITORY, 'MMD-Prive/mmd-workers'); assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION); assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT);
  const releaseId = process.env.GITHUB_RUN_ID + '.1'; assert.match(releaseId, /^\d+\.1$/); assert.ok(process.env.RUNNER_TEMP);
  const approve = async () => {
    await verifyProductionApproval(process.env); assert.equal((await inspectEnvironment(process.env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git(repo, 'rev-parse', 'HEAD').toString().trim(), dirtyStatus: git(repo, 'status', '--porcelain=v1', '--untracked-files=all').toString().trim() });
    git(repo, 'merge-base', '--is-ancestor', BASELINE_MERGED_SOURCE, sha);
    const response = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200); assert.equal((await response.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const baseCall = (path, options) => (path === '/zones/' + ZONE + '/workers/routes' ? routeCall : scriptCall)(path, options);
  const readModule = async id => decodeVersionModule(await baseCall('/accounts/' + ACCOUNT + '/workers/workers/admin-worker/versions/' + id + '?include=modules,sourcemaps'), id, 'worker.js');
  let prepared, built, baseline, delta, proof;
  const call = async (path, options) => {
    const result = await baseCall(path, options);
    if (options?.method === 'POST' && path === ROOT + '/versions?bindings_inherit=strict') assert.equal(digest(await readModule(result.id)), digest(built.code), 'uploaded artifact differs');
    return result;
  };
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-owner-close-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      prepared = prepareOwnerCloseSource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'owner-close-over-exact-live-artifact', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board owner close only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => { built = buildOwnerCloseBundle({ prepared, directory: join(directory, 'build') }); delta = validateCloseArtifactDelta(baseline.code, built.code); proof = await verifyOwnerCloseBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, artifact_delta: delta, compiled_proof: proof, configuration: 'inherit-live-strict' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete'); const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, digest(built.code));
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-owner-close' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
