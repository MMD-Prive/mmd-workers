// Persist Job Board clips as Airtable's existing video kind over the exact live Admin artifact.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prepareOwnerCloseSource, buildOwnerCloseBundle, verifyOwnerCloseBundle } from './admin-job-board-owner-close-release.mjs';
import { decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const BASELINE_VERSION = '9a6ea725-196b-471b-b5d6-5bed892dfccd';
export const BASELINE_DEPLOYMENT = '3ff0b8d7-8ce5-4b16-8210-4566ad0250fc';
export const BASELINE_SOURCE = 'fa2beb2517fc417b12c8a1c0a07d2c9b57b32cbe';
export const BASELINE_MODULE_SHA256 = '4de20622abab9ce0c94eee1c6026aea6721994dd8c5b40a79ee3c5a70c65dd37';
export const RUNTIME_PATHS = Object.freeze(['admin-worker/src/job-board-curated-admission.js']);
const BEFORE = '    [PUBLIC_MODEL_ASSET_FIELDS.kind]: upload.kind,\n';
const AFTER = '    [PUBLIC_MODEL_ASSET_FIELDS.kind]: upload.kind === "clip" ? "video" : upload.kind,\n';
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
}

export function prepareCuratedMediaSource({ directory, repository = process.cwd(), sourceSha, readRuntime }) {
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const preserved = prepareOwnerCloseSource({ directory, repository, sourceSha: BASELINE_SOURCE });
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
  return { directory, expected, manifest: {
    baseline_version: BASELINE_VERSION, baseline_source: BASELINE_SOURCE,
    runtime_source_sha: sourceSha, runtime_paths: [...RUNTIME_PATHS], runtime_modules: modules,
    preserved_source: preserved.manifest, all_other_source_unchanged: true, configuration_unchanged: true,
  } };
}

export function buildCuratedMediaBundle({ prepared, directory, wrangler = 'wrangler' }) {
  const built = buildOwnerCloseBundle({ prepared, directory, wrangler });
  const artifact = join(directory, 'curated-media-candidate.mjs');
  writeFileSync(artifact, built.code);
  return { ...built, artifact };
}

export function reconstructBaseline({ directory, repository = process.cwd(), wrangler = 'wrangler' }) {
  const prepared = prepareOwnerCloseSource({ directory: join(directory, 'source'), repository, sourceSha: BASELINE_SOURCE });
  const built = buildOwnerCloseBundle({ prepared, directory: join(directory, 'build'), wrangler });
  assert.equal(digest(built.code), BASELINE_MODULE_SHA256, 'baseline reconstruction mismatch');
  return built;
}

export function validateCuratedMediaDelta(baseline, candidate) {
  assert.equal(digest(baseline), BASELINE_MODULE_SHA256, 'baseline differs from live Admin');
  const before = Buffer.from(baseline).toString('utf8'), after = Buffer.from(candidate).toString('utf8');
  assert.deepEqual(Buffer.from(before), Buffer.from(baseline), 'baseline is not UTF-8');
  assert.deepEqual(Buffer.from(after), Buffer.from(candidate), 'candidate is not UTF-8');
  assert.equal(before.split(BEFORE).length, 2, 'baseline asset-kind assignment missing or ambiguous');
  assert.equal(before.includes(AFTER), false);
  assert.equal(after.split(AFTER).length, 2, 'canonical video mapping must occur exactly once');
  assert.equal(after.includes(BEFORE), false, 'old asset-kind assignment remains');
  assert.equal(after.replace(AFTER, BEFORE), before, 'unrelated compiled Admin bytes changed');
  return { baseline_sha256: digest(baseline), candidate_sha256: digest(candidate), runtime_paths: [...RUNTIME_PATHS],
    compiled_change: 'clip-to-video-at-asset-persistence', reverse_restores_live_baseline: true, all_other_artifact_bytes_unchanged: true };
}

async function main() {
  const mode = process.argv[2], repo = process.cwd(), sha = process.env.GITHUB_SHA || git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-curated-media-release-'));
  if (mode === '--test-bundle') {
    try {
      const baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      const prepared = prepareCuratedMediaSource({ directory: join(directory, 'source'), sourceSha: sha });
      const built = buildCuratedMediaBundle({ prepared, directory: join(directory, 'build') });
      const delta = validateCuratedMediaDelta(baseline.code, built.code);
      assert.throws(() => validateCuratedMediaDelta(baseline.code, Buffer.concat([built.code, Buffer.from('\n// unrelated')])), /unrelated compiled/);
      assert.throws(() => validateCuratedMediaDelta(baseline.code, baseline.code), /canonical video mapping/);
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
    if (options?.method === 'POST' && path === ROOT + '/versions?bindings_inherit=strict') assert.equal(digest(await readModule(result.id)), digest(built.code), 'uploaded artifact differs');
    return result;
  };
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-curated-media-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      baseline = reconstructBaseline({ directory: join(directory, 'baseline') });
      prepared = prepareCuratedMediaSource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'curated-media-over-exact-live-artifact', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board Curated media kind only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => { built = buildCuratedMediaBundle({ prepared, directory: join(directory, 'build') }); delta = validateCuratedMediaDelta(baseline.code, built.code); proof = await verifyOwnerCloseBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, artifact_delta: delta, compiled_proof: proof, configuration: 'inherit-live-strict' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete'); const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, digest(built.code));
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-curated-media' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
