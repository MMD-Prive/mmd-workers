// Scoped release. Order: payments first, then admin. Each run changes one Worker.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adminOverlay, digest, paymentsOverlay, readSourceFor } from './private-deposit-v2-overlay.mjs';
import { checkPayments } from './private-deposit-v2-fixture-check.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-17: active version, deployment and module bytes of each Worker.
export const TARGETS = Object.freeze({
  payments: {
    worker: 'payments-worker', module: 'index.session-paid-projection-wrapper.js',
    version: 'e3139843-a57c-4283-980f-654e6e84bcb1', deployment: 'f721f36e-995c-4524-b6cb-6f0f835f58e8',
    live: '05c5f0de01ab575fee8576767ed1d6e20c2955e8c5e151c0902f960a7040d243',
    candidate: 'e0ca94a9b55175a648965afe22b23016d2582263c0c483230e8745d1bc3e4fa8',
    message: 'Accept private_model_v2 deposit (#3715) on e3139843',
  },
  admin: {
    worker: 'admin-worker', module: 'worker.js',
    version: '7e70a5b1-c68d-4e7b-b201-2a3a24d5deea', deployment: 'dee93d41-1ad5-4a2d-8cfe-8842d00e86ac',
    live: '30a5d1aeef3196721e5a627709f864f04aff2b5e244e9b457067c19800f29480',
    message: 'Private deposit after discount (#3715) on 7e70a5b1',
  },
});

async function readActiveModule(token, worker, name) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/workers/scripts/${worker}/content/v2`, {
    method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'active module read failed');
  const form = await response.formData();
  assert.deepEqual([...form.keys()], [name], 'unreviewed module part');
  const part = form.get(name);
  return typeof part === 'string' ? part : await part.text();
}

export async function main(name, env = process.env) {
  const target = TARGETS[name];
  assert.ok(target, 'target must be payments or admin');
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
  const root = `/accounts/${ACCOUNT}/workers/scripts/${target.worker}`;
  const journal = join(env.RUNNER_TEMP, 'private-deposit-v2-receipt.json');
  await releaseCurrentSession({
    sha, approve, root, entry: target.module,
    expectedVersion: target.version, expectedDeployment: target.deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source), main_module: target.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': target.message } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, target.version);
      return { commit_sha: sha, dirty_tree: false, method: 'private-deposit-v2-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(token, target.worker, target.module);
      assert.equal(digest(live), target.live, 'active module digest changed');
      if (name === 'payments') {
        const candidate = paymentsOverlay(live);
        assert.equal(digest(candidate), target.candidate, 'candidate differs from the reviewed one');
        await checkPayments(candidate);
        return new TextEncoder().encode(candidate);
      }
      // Admin issues v2 links, so the active Payments Worker must already accept them.
      const payments = await readActiveModule(token, 'payments-worker', TARGETS.payments.module);
      assert.ok(payments.includes('["private_model_v1", "private_model_v2"].includes(body.deposit_policy)'),
        'release payments first');
      const candidate = adminOverlay(live);
      await checkCandidate(candidate, readSourceFor);
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, moduleName: target.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/private-deposit-v2-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main(process.argv[3]);
