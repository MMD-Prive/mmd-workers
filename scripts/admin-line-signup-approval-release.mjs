// Scoped release: the urgent LINE work (slip review, sign-up and renewal, prices, member notices) as an
// overlay on the active admin-worker version only. Release payments-worker and member-pages-worker first.
// Member notices stay off until the owner switches them on.
// Deploys code only and keeps every setting, including MEMBERSHIP_LINE_BINDING_ENABLED (already on).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './admin-line-signup-approval-overlay.mjs';
import { editLineUrgent, overlayLineUrgent } from './admin-line-urgent-overlay.mjs';
import { checkLineNoticeCandidate } from './admin-line-notice-fixture-check.mjs';
import { checkOwnerOffersCandidate } from './admin-owner-offers-fixture-check.mjs';
import { checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-24: active version, deployment and module bytes, and the module after the
// edits (the added block is built from the approved commit).
export const TARGET = Object.freeze({
  worker: 'admin-worker', module: 'admin-login-hero-worker.js',
  version: 'f83e2b52-6a29-48f7-b5dd-82acf3efecc9', deployment: '8e2e5cb6-94a1-4af2-9d9f-71d8cd73056c',
  live: '1b2b6525e299f9f438829ad40b6c89232842ce0304e828585552ee35d7e1b7e6',
  edited: 'f6134880fbb95067ec87d85b26e2568d4d884e63a64b0e9e4855a36d5f85320b',
  message: 'Urgent LINE work on f83e2b52',
});

export async function readActiveModule(token) {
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
      assert.equal(digest(editLineUrgent(live)), TARGET.edited, 'the edits differ from the reviewed ones');
      const candidate = await overlayLineUrgent(live);
      await checkCandidate(candidate);
      await checkOwnerOffersCandidate(candidate);
      await checkLineNoticeCandidate(candidate);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, moduleName: TARGET.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-line-urgent-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
