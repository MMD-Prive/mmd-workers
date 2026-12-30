// Scoped follow-up releases for the active admin-worker version, after the urgent LINE release:
//   phase1       pages and job rules added since (#3894 to #3899), with the confirmation page for old customers
//   two-models   jobs with two models (#3895), after payments-worker and the member pages carry them
//   read-fields  stop reading names, levels and dates out of the owner's LINE rename
// phase1 runs first; the other two may run in either order. read-fields also needs the owner to have confirmed the old VIP, SVIP and Black
// Card customers: some of them may have their level only through that name.
// Deploys code only. Bindings, variables, routes and schedules are kept.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './admin-line-signup-approval-overlay.mjs';
import { checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { readActiveModule, TARGET as URGENT } from './admin-line-signup-approval-release.mjs';
import { checkLineNoticeCandidate } from './admin-line-notice-fixture-check.mjs';
import { checkOwnerOffersCandidate } from './admin-owner-offers-fixture-check.mjs';
import { outside, overlayStage } from './admin-read-fields-overlay.mjs';
import { ACCOUNT, createBuildEvidence, createTransport, releaseCurrentSession, uploadMetadata, validateSourceState } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// The active module outside the added block, reviewed 2026-12-24. Every stage starts from the result before it.
export const OUTSIDE = Object.freeze({
  urgent: 'd31efdda17ef9827722d086a5700b2a34933665e28fa08538acbef36b89fe37f',
  phase1: URGENT.edited,
});
export const STAGE = Object.freeze({
  phase1: { from: OUTSIDE.urgent, to: OUTSIDE.phase1, message: 'Phase 1 pages and job rules' },
  'two-models': { from: OUTSIDE.phase1, message: 'Jobs with two models' },
  'read-fields': { from: OUTSIDE.phase1, message: 'Read customer fields, not the LINE rename' },
});
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function readRequest(env) {
  const stage = env.RELEASE_STAGE;
  assert.ok(Object.hasOwn(STAGE, stage), 'unknown stage');
  assert.match(env.EXPECTED_VERSION || '', ID, 'active version needed');
  assert.match(env.EXPECTED_DEPLOYMENT || '', ID, 'active deployment needed');
  assert.notEqual(env.EXPECTED_VERSION, URGENT.version, 'release the urgent LINE work first');
  if (stage === 'read-fields') assert.equal(env.OLD_LEVELS_CONFIRMED, 'true', 'the owner must confirm the old VIP, SVIP and Black Card customers first');
  if (stage === 'two-models') assert.equal(env.TWO_MODEL_SERVICES_RELEASED, 'true', 'release two-model jobs in payments-worker and the member pages first');
  if (env.ACTIVE_SHA256) assert.match(env.ACTIVE_SHA256, /^[a-f0-9]{64}$/, 'active module digest expected');
  return { stage, version: env.EXPECTED_VERSION, deployment: env.EXPECTED_DEPLOYMENT, active: env.ACTIVE_SHA256 || '' };
}

// The block is built from the approved commit, so read-fields needs the source change (#3900) in it.
export const sourceReady = (stage, search) => stage !== 'read-fields' || !/parsePerRenameDateSuffix/.test(search);

// After the other later stage the module is no longer the pinned one; `active` is then its digest from that
// stage's release receipt.
export async function buildStage(stage, live, plan = STAGE[stage], active = '') {
  const known = digest(outside(live)) === plan.from || (stage !== 'phase1' && Boolean(active) && digest(live) === active);
  assert.ok(known, 'the active module is not the one this stage was reviewed on');
  const candidate = await overlayStage(stage, live);
  if (plan.to) assert.equal(digest(outside(candidate)), plan.to, 'the edits differ from the reviewed ones');
  await checkCandidate(candidate);
  await checkOwnerOffersCandidate(candidate);
  await checkLineNoticeCandidate(candidate);
  return candidate;
}

export async function main(env = process.env) {
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  const { stage, version, deployment, active } = readRequest(env);
  assert.ok(sourceReady(stage, readFileSync('admin-worker/src/per-rename-client-search.js', 'utf8')), 'merge the source change that stops reading the rename first');
  const sha = env.GITHUB_SHA, token = env.CLOUDFLARE_API_TOKEN;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const approve = async () => {
    await verifyProductionApproval(env);
    assert.equal((await inspectEnvironment(env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git('rev-parse', 'HEAD'),
      dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all') });
  };
  const root = `/accounts/${ACCOUNT}/workers/scripts/${URGENT.worker}`;
  await releaseCurrentSession({
    sha, approve, root, entry: URGENT.module, expectedVersion: version, expectedDeployment: deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (active, source) => ({ ...uploadMetadata(active, source), main_module: URGENT.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': `${STAGE[stage].message} on ${version.slice(0, 8)}` } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, version);
      return { commit_sha: sha, dirty_tree: false, method: 'admin-read-fields-overlay:' + stage, baseline_version: baseline.id };
    },
    bundle: async () => new TextEncoder().encode(await buildStage(stage, await readActiveModule(token), STAGE[stage], active)),
    buildEvidence: code => createBuildEvidence({ code, moduleName: URGENT.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-read-fields-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(join(env.RUNNER_TEMP, 'admin-read-fields-receipt.json'), JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
