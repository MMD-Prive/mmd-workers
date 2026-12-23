// Scoped release: MMD Member 690 signup approval (#3855) as an overlay on the active admin-worker version only.
// Deploys code only and keeps every setting, including MEMBERSHIP_LINE_BINDING_ENABLED (already on).
// Release payments-worker first: it is the side that accepts and records the 690 approval.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { overlayMmdMember, digest } from './admin-line-signup-approval-overlay.mjs';
import { checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-23: active version, deployment and module bytes, and the module this overlay makes from them.
export const TARGET = Object.freeze({
  worker: 'admin-worker', module: 'admin-login-hero-worker.js',
  version: '77d5a0d6-4e77-4f8c-9989-673857e4c29f', deployment: '8b097976-f176-43c8-8ec3-d1cbfd164512',
  live: '33e39b39980c8446cf98d57191449b2373b862c6caf2353b6be29a2a91efd638',
  candidate: '6026898f0b944245fc5742c088b7b75b4e6642adbd3a9df22606cdeedab95ca1',
  message: 'MMD Member 690 signup approval (#3855) on 77d5a0d6',
});

async function readActiveModule(token) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${TARGET.worker}/content/v2`, {
    method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'active module read failed');
  const form = await response.formData();
  assert.deepEqual([...form.keys()], [TARGET.module], 'unreviewed module part');
  const part = form.get(TARGET.module);
  return typeof part === 'string' ? part : await part.text();
}

export async function main(env = process.env) {
  const sha = env.GITHUB_SHA;
  const token = env.CLOUDFLARE_API_TOKEN;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  const approve = async () => {
    await verifyProductionApproval(env);
    assert.equal((await inspectEnvironment(env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git('rev-parse', 'HEAD'),
      dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all') });
  };
  const root = `/accounts/${ACCOUNT}/workers/scripts/${TARGET.worker}`;
  const journal = join(env.RUNNER_TEMP, 'admin-line-signup-approval-receipt.json');
  await releaseCurrentSession({
    sha, approve, root, entry: TARGET.module,
    expectedVersion: TARGET.version, expectedDeployment: TARGET.deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source), main_module: TARGET.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': TARGET.message } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, TARGET.version);
      return { commit_sha: sha, dirty_tree: false, method: 'admin-line-signup-approval-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(token);
      assert.equal(digest(live), TARGET.live, 'active module digest changed');
      const candidate = overlayMmdMember(live);
      assert.equal(digest(candidate), TARGET.candidate, 'candidate differs from the reviewed one');
      await checkCandidate(candidate);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, moduleName: TARGET.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-line-signup-approval-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
