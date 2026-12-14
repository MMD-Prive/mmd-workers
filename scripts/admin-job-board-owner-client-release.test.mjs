import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASELINE_VERSION, BASELINE_DEPLOYMENT, BASELINE_SOURCE, BASELINE_RELEASE, BASELINE_MESSAGE, PRESERVED_SOURCE, PRESERVED_IDENTITY_PATH, RUNTIME_PATHS, validateBaseline, prepareOwnerClientSource, validatePreparedSource, validateReconstructedBaseline, buildOwnerClientBundle } from './admin-job-board-owner-client-release.mjs';

test('the owner overlay requires the exact verified identity-guard deployment and review provenance', () => {
  const version = { id: BASELINE_VERSION, annotations: { 'workers/commit_sha': BASELINE_RELEASE, 'workers/message': BASELINE_MESSAGE,
    'workers/pull_request_number': '3610', 'workers/pull_request_url': 'https://github.com/MMD-Prive/mmd-workers/pull/3610' } };
  const deployment = { id: BASELINE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: BASELINE_VERSION, percentage: 100 }] };
  validateBaseline(version, deployment);
  assert.throws(() => validateBaseline({ ...version, id: 'drift' }, deployment));
  assert.throws(() => validateBaseline(version, { ...deployment, id: 'drift' }));
  assert.throws(() => validateBaseline(version, { ...deployment, versions: [{ version_id: BASELINE_VERSION, percentage: 99 }] }));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/commit_sha': PRESERVED_SOURCE } }, deployment));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/message': BASELINE_MESSAGE + ' changed' } }, deployment));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/pull_request_number': '3609' } }, deployment));
  assert.throws(() => validateReconstructedBaseline(Buffer.from('an earlier or different Admin bundle')), /reconstructed baseline differs/);
});

test('request creation and bound matching UI preserve the live identity guard, matching backend and all unrelated source', () => {
  const root = mkdtempSync(join(tmpdir(), 'owner-client-source-test-'));
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
  try {
    const prepared = prepareOwnerClientSource({ directory: join(root, 'source'), sourceSha,
      readRuntime: path => Buffer.from('export const fixture = ' + JSON.stringify(path) + ';\n') });
    assert.deepEqual(prepared.manifest.runtime_paths, ['admin-worker/src/by-your-request-admin.js', 'admin-worker/src/job-board-owner-request-create.js', 'admin-worker/src/applicant-matching-page.js']);
    for (const path of ['admin-worker/src/applicant-matching.js']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), execFileSync('git', ['show', PRESERVED_SOURCE + ':' + path]));
    }
    assert.equal(RUNTIME_PATHS.includes(PRESERVED_IDENTITY_PATH), false);
    assert.deepEqual(readFileSync(join(prepared.directory, PRESERVED_IDENTITY_PATH)), execFileSync('git', ['show', BASELINE_RELEASE + ':' + PRESERVED_IDENTITY_PATH]));
    assert.equal(prepared.manifest.preserved_identity_guard.source_sha, BASELINE_RELEASE);
    assert.equal(prepared.manifest.preserved_identity_guard.path, PRESERVED_IDENTITY_PATH);
    assert.equal(readFileSync(join(prepared.directory, 'admin-worker/src/applicant-matching-page.js'), 'utf8'), 'export const fixture = "admin-worker/src/applicant-matching-page.js";\n');
    for (const path of ['admin-worker/wrangler.toml', 'admin-worker/src/admin-login-hero-worker.js', 'admin-worker/src/job-board-candidate-review.js', 'admin-worker/src/credential-bound-admin-session.js']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), execFileSync('git', ['show', BASELINE_SOURCE + ':' + path], { maxBuffer: 32 * 1024 * 1024 }));
    }
    validatePreparedSource(prepared);
    const extra = join(prepared.directory, 'unreviewed.js'); writeFileSync(extra, 'export default 1;');
    assert.throws(() => validatePreparedSource(prepared), /drift/); rmSync(extra);
    for (const path of [RUNTIME_PATHS[0], PRESERVED_IDENTITY_PATH, 'admin-worker/wrangler.toml']) {
      const file = join(prepared.directory, path), saved = readFileSync(file); writeFileSync(file, Buffer.concat([saved, Buffer.from('\n// drift')]));
      assert.throws(() => buildOwnerClientBundle({ prepared, directory: join(root, 'never-built'), wrangler: '/never-run' }), /drift/); writeFileSync(file, saved);
    }
    validatePreparedSource(prepared);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('owner scope preserves native approval, exact main, fixed baseline and both receipts', () => {
  const script = readFileSync(new URL('./admin-job-board-owner-client-release.mjs', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../.github/workflows/deploy-admin-job-board-matching-code-only.yml', import.meta.url), 'utf8');
  assert.match(script, /verifyProductionApproval\(process\.env\)/);
  assert.match(script, /inspectEnvironment\(process\.env\)/);
  assert.match(script, /approved source is no longer current main/);
  assert.match(script, /uploaded artifact bytes differ/);
  assert.match(script, /releaseCurrentSession\(/);
  assert.match(script, /baselineReconstruction = verifyBaselineReconstruction/);
  assert.match(script, /baseline_reconstruction: baselineReconstruction/);
  assert.match(workflow, /default: matching/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /inputs\.scope == 'owner_client_binding' && '7e928312-b474-428a-9fa7-2bf72355f1f7' \|\| 'c09ae622-b5c3-484a-b898-a5dbc6556e43'/);
  assert.match(workflow, /inputs\.scope == 'owner_client_binding' && 'f61f8776-1bca-4c9f-97b6-ff6a5c02f85b' \|\| '8fc31cca-f355-4d31-ac15-7753cc1096bd'/);
  assert.match(workflow, /inputs\.scope == 'owner_client_binding' && 'admin-job-board-owner-client-release.mjs' \|\| 'admin-job-board-matching-release.mjs'/);
  assert.match(workflow, /admin-job-board-owner-client-receipt\.json/);
  assert.doesNotMatch(workflow, /inputs\.(?:baseline|source|expected_version|expected_deployment)/);
});
