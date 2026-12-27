// Scoped release: Elite signup approval (4,990), the Pricing & Promotion page and the payments
// workspace as overlays on the active admin-worker version only.
// Deploys code only and keeps every setting, including MEMBERSHIP_LINE_BINDING_ENABLED (already on).
// Release payments-worker first: it is the side that accepts and records the Elite approval
// and owner prices. Release member-pages-worker before a price or promotion is changed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { overlayElite, digest } from './admin-line-signup-approval-overlay.mjs';
import { editOwnerOffers, overlayOwnerOffers } from './admin-owner-offers-overlay.mjs';
import { checkOwnerOffersCandidate } from './admin-owner-offers-fixture-check.mjs';
import { checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-23: active version, deployment and module bytes, the module after the Elite
// edits, and the module after the owner-offers edits (its added code comes from the approved commit).
export const TARGET = Object.freeze({
  worker: 'admin-worker', module: 'admin-login-hero-worker.js',
  version: '22652bc7-fd43-4487-bff8-6b4fda946181', deployment: 'dd3c1198-98e3-4e6d-87e9-655643e7ea38',
  live: '6026898f0b944245fc5742c088b7b75b4e6642adbd3a9df22606cdeedab95ca1',
  candidate: 'a01e82f1fac7a2237f9938487448c89e63e2fc142b5a7b66f15cde05e55896e3',
  edited: '347a5709cfc2c3a46ace81e51135c51b32f6ed349251ac7707d7e107bd147666',
  message: 'Elite signup, owner prices and promotions on 22652bc7',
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
      const elite = overlayElite(live);
      assert.equal(digest(elite), TARGET.candidate, 'candidate differs from the reviewed one');
      assert.equal(digest(editOwnerOffers(elite)), TARGET.edited, 'owner offers edits differ from the reviewed ones');
      const candidate = overlayOwnerOffers(elite);
      await checkCandidate(candidate);
      await checkOwnerOffersCandidate(candidate);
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
