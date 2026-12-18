// Scoped release: Red Card 365 days on the deployed Payments module (3f7af9ae). Code only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest, overlay } from './red-card-365-overlay.mjs';
import { checkCandidate } from './red-card-365-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-18: active payments-worker after the Partner Bridge notice release (#3726).
// Rollback target for this release: 3f7af9ae.
export const TARGET = Object.freeze({
  worker: 'payments-worker', module: 'index.session-paid-projection-wrapper.js',
  version: '3f7af9ae-10f2-4009-b76f-4c4487fc2d0b', deployment: '5e6cfd1f-ebea-491e-bb10-10658d874598',
  live: '6a466d7852d517714286b5198a9be273b77e6957e4c6ae38db40af3703bf4558',
  candidate: 'c6b60b59fc5be84b52e1f32fd7ded174a9daf02aae5104452547de0550047def',
  message: 'Red Card 365 days (#3718, #3729) on 3f7af9ae',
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
  const journal = join(env.RUNNER_TEMP, 'red-card-365-receipt.json');
  await releaseCurrentSession({
    sha, approve, root, entry: TARGET.module,
    expectedVersion: TARGET.version, expectedDeployment: TARGET.deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source), main_module: TARGET.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': TARGET.message } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, TARGET.version);
      return { commit_sha: sha, dirty_tree: false, method: 'red-card-365-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(token);
      assert.equal(digest(live), TARGET.live, 'active module digest changed');
      // The Partner Bridge notice (#3726) must still be live: this release never replaces the whole module.
      assert.ok(live.includes('partnerBridgeModelRate'), 'partner bridge notice missing');
      assert.ok(live.includes('["private_model_v1", "private_model_v2"].includes(body.deposit_policy)'), 'private deposit v2 missing');
      const candidate = overlay(live);
      assert.equal(digest(candidate), TARGET.candidate, 'candidate differs from the reviewed one');
      await checkCandidate(candidate);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, moduleName: TARGET.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/red-card-365-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
