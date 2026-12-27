// Scoped release: replaces only the Create Job page in the deployed module.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest, overlay } from './admin-create-job-form-overlay.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ROOT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-17: the active version is the Owner's rollback target. The
// latest upload is a rolled-back #3705 build whose code is deliberately not used.
export const BASELINE_VERSION = 'ef31f100-f328-4281-bb2b-f5f304a3ace6';
export const BASELINE_DEPLOYMENT = '0a35eb8d-2fad-44ef-8699-e930e1ee9c22';
export const LATEST_UPLOAD = 'a7c62a9d-5d1f-4ddf-b8ca-47812954f0cc';
export const LIVE_SHA256 = '3fa39573f6588e858e5904bfe1ce8e28391f83f81514ecaee565f7784be1b4e1';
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
  const journal = join(env.RUNNER_TEMP, 'create-job-form-receipt.json');
  await releaseCurrentSession({
    sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT,
    latestVersion: LATEST_UPLOAD,
    call: createTransport(env.CLOUDFLARE_API_TOKEN),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source),
      annotations: { 'workers/commit_sha': source,
        'workers/message': 'Create Job form only (#3713) on ef31f100' } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, BASELINE_VERSION);
      return { commit_sha: sha, dirty_tree: false, method: 'create-job-page-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(env.CLOUDFLARE_API_TOKEN);
      assert.equal(digest(live), LIVE_SHA256, 'active module digest changed');
      const candidate = overlay(live);
      await checkCandidate(candidate);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT,
      nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-create-job-form-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
