// Scoped release (#3721): replaces only the Create Job page in the deployed module.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { overlay, readSourceFor } from './admin-create-job-bundled-addons-overlay.mjs';
import { digest } from './admin-create-job-form-overlay.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ROOT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-18: active admin-worker after the private deposit v2 release.
// Active and latest upload are the same version. Rollback target: 7e70a5b1 (before v2).
export const BASELINE_VERSION = '36066ee2-a00b-4a69-9b43-a5e53cf69375';
export const BASELINE_DEPLOYMENT = 'c8ab9a30-fdae-4b95-b8dd-20e406b8d298';
export const LATEST_UPLOAD = BASELINE_VERSION;
export const LIVE_SHA256 = '52bb59efeb0596c341a108eca88dbbdb7090b247d3f0294de20904cb01d9845f';
const MODULE = 'worker.js';

async function readActiveModule(token) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + ROOT + '/content/v2', {
    method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'active module read failed');
  const form = await response.formData();
  assert.deepEqual([...form.keys()], [MODULE], 'unreviewed module part');
  const part = form.get(MODULE);
  return typeof part === 'string' ? part : await part.text();
}

export async function main(env = process.env) {
  const sha = env.GITHUB_SHA;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  const approve = async () => {
    await verifyProductionApproval(env);
    assert.equal((await inspectEnvironment(env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git('rev-parse', 'HEAD'),
      dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all') });
  };
  const journal = join(env.RUNNER_TEMP, 'create-job-bundled-addons-receipt.json');
  await releaseCurrentSession({
    sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT,
    latestVersion: LATEST_UPLOAD,
    call: createTransport(env.CLOUDFLARE_API_TOKEN),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source),
      annotations: { 'workers/commit_sha': source,
        'workers/message': 'Create Job: add-ons without a rate (#3721) on 36066ee2' } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, BASELINE_VERSION);
      return { commit_sha: sha, dirty_tree: false, method: 'create-job-page-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(env.CLOUDFLARE_API_TOKEN);
      assert.equal(digest(live), LIVE_SHA256, 'active module digest changed');
      const candidate = overlay(live);
      await checkCandidate(candidate, readSourceFor);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT,
      nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-create-job-bundled-addons-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
