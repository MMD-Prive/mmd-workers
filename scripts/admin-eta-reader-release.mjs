// Scoped release: admin-worker reads the arrival time from Sessions, as an overlay on the active version only.
// Deploys code only and keeps every setting. Release it before the events-worker arrival time route.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './admin-line-signup-approval-overlay.mjs';
import { overlayEtaReader } from './eta-readers-overlay.mjs';
import { checkEtaReader } from './eta-readers-check.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-24: active version, deployment and module bytes, and the module after the overlay.
export const TARGET = Object.freeze({
  worker: 'admin-worker', module: 'admin-login-hero-worker.js',
  version: 'f83e2b52-6a29-48f7-b5dd-82acf3efecc9', deployment: '8e2e5cb6-94a1-4af2-9d9f-71d8cd73056c',
  live: 'e2fd19b2e3fa87915729849b9b4bc4261ee7ac1f49fd775134b32e52e1a1e0e5',
  candidate: '42fe97f4411b7f342e83072c11d6671814e247fb409b047a07ea432f07f855fe',
  message: 'Arrival time read from Sessions on f83e2b52',
});

export async function buildCandidate(live) {
  assert.equal(digest(live), TARGET.live, 'active module digest changed');
  const candidate = overlayEtaReader(live, 1);
  assert.equal(digest(candidate), TARGET.candidate, 'candidate differs from the reviewed one');
  await checkEtaReader(candidate);
  return candidate;
}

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
  const journal = join(env.RUNNER_TEMP, 'admin-eta-reader-receipt.json');
  await releaseCurrentSession({
    sha, approve, root, entry: TARGET.module,
    expectedVersion: TARGET.version, expectedDeployment: TARGET.deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source), main_module: TARGET.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': TARGET.message } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, TARGET.version);
      return { commit_sha: sha, dirty_tree: false, method: 'admin-eta-reader-overlay', baseline_version: baseline.id };
    },
    bundle: async () => new TextEncoder().encode(await buildCandidate(await readActiveModule(token))),
    buildEvidence: code => createBuildEvidence({ code, moduleName: TARGET.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/eta-readers-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
