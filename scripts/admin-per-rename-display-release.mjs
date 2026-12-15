// Display-only Per Rename overlay over the exact live Curated preparation artifact.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareCuratedAutoSource, buildCuratedAutoBundle } from './admin-job-board-curated-auto-release.mjs';
import { verifyOwnerCloseBundle } from './admin-job-board-owner-close-release.mjs';
import { decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const BASELINE_VERSION = 'f08d2d8c-5edd-4846-b1a4-523dd81a1f66';
export const BASELINE_DEPLOYMENT = 'db038a0f-9e8e-49a5-b3c9-29ddd12e9571';
export const BASELINE_SOURCE = '84ce694c21150d348e61f31e4f03c7102bcde741';
export const BASELINE_MODULE_SHA256 = '87bc59f3e64175b52533af9b9ac84426f9a69dbef27cf35b7d68cad2f2d0f894';
export const EXPECTED_CANDIDATE_SHA256 = '4db594b6ddf01d36281f7a0e7ff0027deb56080126f626983a32e8aad0993e55';
export const EXPECTED_BINDING_COUNT = 153;
export const RUNTIME_PATHS = Object.freeze(['admin-worker/src/by-your-request-admin.js']);
const BLOCKS = Object.freeze([
  // Keep the intervening owner-request module entirely outside the allowed delta.
  { kind: 'bootstrap', path: RUNTIME_PATHS[0],
    start: '\n// ../source/admin-worker/src/by-your-request-admin.js\ninit_per_rename_client_search();',
    end: '\n// ../source/admin-worker/src/job-board-owner-request-create.js\n',
    allowedText: ['\n', '\ninit_per_rename_date_suffix();\n'] },
  { kind: 'body', path: RUNTIME_PATHS[0],
    start: '\n// ../source/admin-worker/src/by-your-request-admin.js\nvar API10 = "https://api.airtable.com/v0";\n',
    end: '\n// ../source/admin-worker/src/curated-selection-payment.js\ninit_double_moment_balance();\ninit_verified_session_balance();\n' },
]);
export const digest = value => createHash('sha256').update(value).digest('hex');
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024, ...options });
const git = (repo, ...args) => run('git', args, { cwd: repo });
const bytes = path => lstatSync(path).isSymbolicLink() ? Buffer.from(readlinkSync(path)) : readFileSync(path);
const inventory = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap(x => x.isDirectory() ? inventory(join(dir, x.name), prefix + x.name + '/') : [prefix + x.name]).sort();
const snapshot = dir => Object.fromEntries(inventory(dir).map(path => [path, { hash: digest(bytes(join(dir, path))), mode: lstatSync(join(dir, path)).mode }]));

export function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'live Admin version changed');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'live Admin deployment changed');
  assert.equal(deployment.strategy, 'percentage');
  assert.deepEqual(deployment.versions, [{ version_id: BASELINE_VERSION, percentage: 100 }]);
  assert.equal(version.annotations?.['workers/commit_sha'], BASELINE_SOURCE, 'live source changed');
  assert.ok(Array.isArray(version.resources?.bindings), 'live binding inventory incomplete');
  assert.equal(version.resources.bindings.length, EXPECTED_BINDING_COUNT, 'live binding count changed');
}

export function preparePerRenameDisplaySource({ directory, repository = process.cwd(), sourceSha, readRuntime }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const preserved = prepareCuratedAutoSource({ directory, repository, sourceSha: BASELINE_SOURCE });
  const expected = snapshot(directory);
  const path = RUNTIME_PATHS[0], before = bytes(join(directory, path));
  const content = Buffer.from(readRuntime ? readRuntime(path) : git(repository, 'show', sourceSha + ':' + path));
  assert.ok(content.length > 0 && content.length < 2 * 1024 * 1024);
  writeFileSync(join(directory, path), content);
  expected[path] = { hash: digest(content), mode: lstatSync(join(directory, path)).mode };
  assert.deepEqual(snapshot(directory), expected, 'unrelated isolated source changed');
  return { directory, expected, manifest: {
    baseline_version: BASELINE_VERSION, baseline_source: BASELINE_SOURCE,
    runtime_source_sha: sourceSha, runtime_paths: [...RUNTIME_PATHS],
    runtime_modules: [{ path, before_sha256: digest(before), sha256: digest(content) }],
    preserved_source: preserved.manifest, all_other_source_unchanged: true, configuration_unchanged: true,
  } };
}

export function buildPerRenameDisplayBundle({ prepared, directory, wrangler = 'wrangler' }) {
  const built = buildCuratedAutoBundle({ prepared, directory, wrangler });
  const artifact = join(directory, 'per-rename-display-candidate.mjs');
  writeFileSync(artifact, built.code);
  return { ...built, artifact };
}

export function reconstructBaseline({ directory, repository = process.cwd(), wrangler = 'wrangler' }) {
  const prepared = prepareCuratedAutoSource({ directory: join(directory, 'source'), repository, sourceSha: BASELINE_SOURCE });
  const built = buildCuratedAutoBundle({ prepared, directory: join(directory, 'build'), wrangler });
  assert.equal(digest(built.code), BASELINE_MODULE_SHA256, 'baseline reconstruction mismatch');
  return built;
}

function compiledBlocks(code) {
  const source = Buffer.from(code).toString('utf8');
  assert.deepEqual(Buffer.from(source), Buffer.from(code), 'Admin artifact is not UTF-8');
  const blocks = BLOCKS.map(block => {
    assert.equal(source.split(block.start).length, 2, 'missing or ambiguous compiled start: ' + block.kind);
    assert.equal(source.split(block.end).length, 2, 'missing or ambiguous compiled end: ' + block.kind);
    const start = source.indexOf(block.start) + block.start.length, end = source.indexOf(block.end);
    assert.ok(end > start, 'invalid compiled block: ' + block.kind);
    const text = source.slice(start, end);
    if (block.allowedText) assert.ok(block.allowedText.includes(text), 'unexpected compiled initialization');
    return { kind: block.kind, path: block.path, start, end, text };
  });
  for (let i = 1; i < blocks.length; i++) assert.ok(blocks[i - 1].end < blocks[i].start, 'overlapping compiled blocks');
  return { source, blocks };
}

export function validatePerRenameDisplayDelta(baseline, candidate) {
  assert.equal(digest(baseline), BASELINE_MODULE_SHA256, 'baseline differs from live Admin');
  const before = compiledBlocks(baseline), after = compiledBlocks(candidate);
  assert.equal(before.blocks[0].text, '\n', 'baseline initialization changed');
  assert.notEqual(after.blocks[1].text, before.blocks[1].text, 'display module has no reviewed delta');
  assert.equal(after.blocks[0].text, '\ninit_per_rename_date_suffix();\n', 'reviewed parser initialization missing');
  let restored = after.source;
  for (let i = after.blocks.length - 1; i >= 0; i--) {
    const block = after.blocks[i];
    restored = restored.slice(0, block.start) + before.blocks[i].text + restored.slice(block.end);
  }
  assert.ok(restored === before.source, 'unrelated compiled Admin bytes changed');
  assert.equal(digest(candidate), EXPECTED_CANDIDATE_SHA256, 'candidate differs from reviewed display artifact');
  return { baseline_sha256: digest(baseline), candidate_sha256: digest(candidate), runtime_paths: [...RUNTIME_PATHS],
    blocks: after.blocks.map((block, i) => ({ kind: block.kind, path: block.path, before_sha256: digest(before.blocks[i].text), after_sha256: digest(block.text) })),
    reverse_restores_live_baseline: true, all_other_artifact_bytes_unchanged: true };
}

async function main() {
  const mode = process.argv[2], repo = process.cwd(), sha = process.env.GITHUB_SHA || git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-per-rename-display-release-'));
  if (mode === '--test-bundle') {
    try {
      const baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      const prepared = preparePerRenameDisplaySource({ directory: join(directory, 'source'), sourceSha: sha });
      const built = buildPerRenameDisplayBundle({ prepared, directory: join(directory, 'build') });
      const delta = validatePerRenameDisplayDelta(baseline.code, built.code);
      assert.throws(() => validatePerRenameDisplayDelta(baseline.code, Buffer.concat([built.code, Buffer.from('\n// unrelated')])), /unrelated compiled/);
      assert.throws(() => validatePerRenameDisplayDelta(baseline.code, baseline.code), /reviewed delta/);
      const candidate = Buffer.from(built.code).toString('utf8'), initialization = BLOCKS[0];
      assert.throws(() => validatePerRenameDisplayDelta(baseline.code, Buffer.from(candidate.replace(initialization.start,
        initialization.start + '\ninit_unreviewed_dependency();'))), /unexpected compiled initialization/);
      assert.throws(() => validatePerRenameDisplayDelta(baseline.code, Buffer.from(candidate.replace(initialization.end,
        initialization.end + '// unrelated owner-request change\n'))), /unrelated compiled/);
      console.log(JSON.stringify({ delta, proof: await verifyOwnerCloseBundle(built.artifact) }));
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
    git(repo, 'merge-base', '--is-ancestor', BASELINE_SOURCE, sha);
    const response = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200); assert.equal((await response.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const baseCall = (path, options) => (path === '/zones/' + ZONE + '/workers/routes' ? routeCall : scriptCall)(path, options);
  const readModule = async id => decodeVersionModule(await baseCall('/accounts/' + ACCOUNT + '/workers/workers/admin-worker/versions/' + id + '?include=modules,sourcemaps'), id, 'worker.js');
  let prepared, built, baseline, delta, proof;
  const call = async (path, options) => {
    const result = await baseCall(path, options);
    if (options?.method === 'POST' && path === ROOT + '/versions?bindings_inherit=strict') assert.equal(digest(await readModule(result.id)), EXPECTED_CANDIDATE_SHA256, 'uploaded artifact differs');
    return result;
  };
  const receipt = join(process.env.RUNNER_TEMP, 'admin-per-rename-display-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      prepared = preparePerRenameDisplaySource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'per-rename-display-over-exact-live-artifact', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Per Rename display only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => { built = buildPerRenameDisplayBundle({ prepared, directory: join(directory, 'build') }); delta = validatePerRenameDisplayDelta(baseline.code, built.code); proof = await verifyOwnerCloseBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, artifact_delta: delta, compiled_proof: proof, expected_binding_count: EXPECTED_BINDING_COUNT, configuration: 'inherit-live-strict' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete'); const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, EXPECTED_CANDIDATE_SHA256);
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'per-rename-display' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
