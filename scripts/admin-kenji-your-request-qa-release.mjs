// Owner-only Kenji QA readback overlay over the exact live Per Rename artifact.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { preparePerRenameDisplaySource, buildPerRenameDisplayBundle, digest } from './admin-per-rename-display-release.mjs';
import { verifyOwnerCloseBundle } from './admin-job-board-owner-close-release.mjs';
import { decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
const BASELINE_VERSION = 'af6af555-4412-44bc-989f-7c3b5240b9b6';
const BASELINE_DEPLOYMENT = 'c3adb389-5aac-4ad2-b860-660bdd67dd6f';
const BASELINE_SOURCE = '69b5b56679197ed6b7052ce2d84e5c3f2cadd7f2';
const BASELINE_MODULE_SHA256 = 'abf7df0617929eee002f843eddc2af661aed83c7ee69fbd06c303e2ba0ef6b8e';
const EXPECTED_CANDIDATE_SHA256 = '38240b455cfb2d386e829f7cc3a6d2e7524170002f05e454391656cbb8b67c86';
const EXPECTED_BINDING_COUNT = 153;
const git = (repo, ...args) => execFileSync('git', args, {cwd:repo,stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024});
function validateBaseline(version, deployment) {
  assert.equal(version?.id, BASELINE_VERSION, 'live Admin version changed');
  assert.equal(deployment?.id, BASELINE_DEPLOYMENT, 'live Admin deployment changed');
  assert.equal(deployment.strategy, 'percentage');
  assert.deepEqual(deployment.versions, [{version_id:BASELINE_VERSION,percentage:100}]);
  assert.equal(version.annotations?.['workers/commit_sha'], BASELINE_SOURCE);
  assert.equal(version.resources?.bindings?.length, EXPECTED_BINDING_COUNT);
}
function reconstructQaBaseline({directory}) {
  const prepared=preparePerRenameDisplaySource({directory:join(directory,'source'),sourceSha:BASELINE_SOURCE});
  const built=buildPerRenameDisplayBundle({prepared,directory:join(directory,'build')});
  assert.equal(digest(built.code), BASELINE_MODULE_SHA256, 'baseline reconstruction mismatch');
  return built;
}
const start='\n// ../source/admin-worker/src/by-your-request-admin.js\nvar API10 = "https://api.airtable.com/v0";\n';
const end='\n// ../source/admin-worker/src/curated-selection-payment.js\ninit_double_moment_balance();\ninit_verified_session_balance();\n';
function block(code) {
  const source=Buffer.from(code).toString('utf8');
  assert.deepEqual(Buffer.from(source),Buffer.from(code));
  assert.equal(source.split(start).length,2,'compiled start ambiguous');
  assert.equal(source.split(end).length,2,'compiled end ambiguous');
  const from=source.indexOf(start)+start.length, to=source.indexOf(end);
  assert.ok(to>from);
  return {source,from,to,body:source.slice(from,to)};
}
function validateQaDelta(baseline,candidate) {
  assert.equal(digest(baseline),BASELINE_MODULE_SHA256);
  const before=block(baseline), after=block(candidate);
  assert.notEqual(after.body,before.body,'no reviewed delta');
  assert.equal(after.source.slice(0,after.from)+before.body+after.source.slice(after.to),before.source,'unrelated compiled bytes changed');
  for(const marker of ['qa_followups','qa_photo','readYourRequestPhoto','by-your-request-qa','SEND_LOCKED']) assert.ok(after.body.includes(marker),'missing reviewed marker '+marker);
  assert.equal(digest(candidate),EXPECTED_CANDIDATE_SHA256,'candidate differs from reviewed QA artifact');
  return {baseline_sha256:digest(baseline),candidate_sha256:digest(candidate),runtime_paths:['admin-worker/src/by-your-request-admin.js'],reverse_restores_live_baseline:true,all_other_artifact_bytes_unchanged:true};
}
async function main() {
  const mode = process.argv[2], repo = process.cwd(), sha = process.env.GITHUB_SHA || git(repo, 'rev-parse', 'HEAD').toString().trim();
  const directory = mkdtempSync(join(tmpdir(), 'mmd-kenji-your-request-qa-release-'));
  if (mode === '--test-bundle') {
    try {
      const baseline = reconstructQaBaseline({ directory: join(directory, 'baseline') });
      const prepared = preparePerRenameDisplaySource({ directory: join(directory, 'source'), sourceSha: sha });
      const built = buildPerRenameDisplayBundle({ prepared, directory: join(directory, 'build') });
      const delta = validateQaDelta(baseline.code, built.code);
      assert.throws(() => validateQaDelta(baseline.code, Buffer.concat([built.code, Buffer.from('\n// unrelated')])), /unrelated compiled/);
      assert.throws(() => validateQaDelta(baseline.code, baseline.code), /reviewed delta/);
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
  const receipt = join(process.env.RUNNER_TEMP, 'admin-kenji-your-request-qa-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      baseline = reconstructQaBaseline({ directory: join(directory, 'baseline') });
      prepared = preparePerRenameDisplaySource({ directory: join(directory, 'source'), sourceSha: sha });
      return { commit_sha: sha, dirty_tree: false, method: 'kenji-your-request-qa-over-exact-live-artifact', ...prepared.manifest, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Kenji Owner QA readback only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => { built = buildPerRenameDisplayBundle({ prepared, directory: join(directory, 'build') }); delta = validateQaDelta(baseline.code, built.code); proof = await verifyOwnerCloseBundle(built.artifact); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: prepared.manifest, artifact_delta: delta, compiled_proof: proof, expected_binding_count: EXPECTED_BINDING_COUNT, configuration: 'inherit-live-strict' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete'); const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, EXPECTED_CANDIDATE_SHA256);
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'kenji-your-request-qa' }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
