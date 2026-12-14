import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASELINE_VERSION, BASELINE_DEPLOYMENT, BASELINE_SOURCE, BASELINE_RELEASE, PRESERVED_SOURCE, RUNTIME_PATHS, validateBaseline, prepareOwnerClientSource, validatePreparedSource, buildOwnerClientBundle } from './admin-job-board-owner-client-release.mjs';

test('the owner overlay requires the exact verified matching deployment', () => {
  const version = { id: BASELINE_VERSION, annotations: { 'workers/commit_sha': BASELINE_RELEASE, 'workers/message': 'Job Board applicant matching only; baseline=' + BASELINE_SOURCE + '; runtime=' + PRESERVED_SOURCE + '; release=' + BASELINE_RELEASE } };
  const deployment = { id: BASELINE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: BASELINE_VERSION, percentage: 100 }] };
  validateBaseline(version, deployment);
  assert.throws(() => validateBaseline({ ...version, id: 'drift' }, deployment));
  assert.throws(() => validateBaseline(version, { ...deployment, id: 'drift' }));
  assert.throws(() => validateBaseline(version, { ...deployment, versions: [{ version_id: BASELINE_VERSION, percentage: 99 }] }));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/commit_sha': PRESERVED_SOURCE } }, deployment));
});

test('request creation and bound matching UI preserve the prior matching backend and all unrelated source', () => {
  const root = mkdtempSync(join(tmpdir(), 'owner-client-source-test-'));
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD']).toString().trim();
  try {
    const prepared = prepareOwnerClientSource({ directory: join(root, 'source'), sourceSha,
      readRuntime: path => Buffer.from('export const fixture = ' + JSON.stringify(path) + ';\n') });
    assert.deepEqual(prepared.manifest.runtime_paths, ['admin-worker/src/by-your-request-admin.js', 'admin-worker/src/job-board-owner-request-create.js', 'admin-worker/src/applicant-matching-page.js']);
    for (const path of ['admin-worker/src/applicant-matching.js']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), execFileSync('git', ['show', PRESERVED_SOURCE + ':' + path]));
    }
    assert.equal(readFileSync(join(prepared.directory, 'admin-worker/src/applicant-matching-page.js'), 'utf8'), 'export const fixture = "admin-worker/src/applicant-matching-page.js";\n');
    for (const path of ['admin-worker/wrangler.toml', 'admin-worker/src/admin-login-hero-worker.js', 'admin-worker/src/job-board-candidate-review.js', 'admin-worker/src/credential-bound-admin-session.js']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), execFileSync('git', ['show', BASELINE_SOURCE + ':' + path], { maxBuffer: 32 * 1024 * 1024 }));
    }
    validatePreparedSource(prepared);
    const extra = join(prepared.directory, 'unreviewed.js'); writeFileSync(extra, 'export default 1;');
    assert.throws(() => validatePreparedSource(prepared), /drift/); rmSync(extra);
    for (const path of [RUNTIME_PATHS[0], 'admin-worker/wrangler.toml']) {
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
  assert.match(workflow, /default: matching/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /inputs\.scope == 'owner_client_binding' && '4a1c84e7-4512-45d8-bcc1-1200a1e9b40d' \|\| 'c09ae622-b5c3-484a-b898-a5dbc6556e43'/);
  assert.match(workflow, /inputs\.scope == 'owner_client_binding' && 'admin-job-board-owner-client-release.mjs' \|\| 'admin-job-board-matching-release.mjs'/);
  assert.match(workflow, /admin-job-board-owner-client-receipt\.json/);
  assert.doesNotMatch(workflow, /inputs\.(?:baseline|source|expected_version|expected_deployment)/);
});
