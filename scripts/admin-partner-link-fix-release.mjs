// Scoped release: My Partner link (#3752) as an overlay on the active admin-worker version only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adminOverlay } from './admin-partner-link-fix-overlay.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, createBuildEvidence, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Reviewed 2026-12-19: active version and deployment of admin-worker.
export const TARGET = Object.freeze({
  worker: 'admin-worker', module: 'admin-login-hero-worker.js',
  version: '6389b8bb-0e93-4a0e-867f-61e0057856e6', deployment: '849a58aa-c7a8-4e1e-8770-b3b9724334cc',
  message: 'My Partner link fix: recognise canonical agreement-capture snapshots (#3752 follow-up) on 6389b8bb',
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
  const journal = join(env.RUNNER_TEMP, 'admin-partner-link-fix-receipt.json');
  await releaseCurrentSession({
    sha, approve, root, entry: TARGET.module,
    expectedVersion: TARGET.version, expectedDeployment: TARGET.deployment,
    call: createTransport(token, fetch, root),
    metadataFactory: (version, source) => ({ ...uploadMetadata(version, source), main_module: TARGET.module,
      annotations: { 'workers/commit_sha': source, 'workers/message': TARGET.message } }),
    sourceCheck: async baseline => {
      assert.equal(baseline.id, TARGET.version);
      return { commit_sha: sha, dirty_tree: false, method: 'admin-partner-link-fix-overlay', baseline_version: baseline.id };
    },
    bundle: async () => {
      const live = await readActiveModule(token);
      // Version and deployment are pinned by releaseCurrentSession; the overlay asserts every anchor it edits.
      const candidate = adminOverlay(live);
      assert.ok(candidate !== live, 'overlay changed nothing');
      return new TextEncoder().encode(candidate);
    },
    buildEvidence: code => createBuildEvidence({ code, moduleName: TARGET.module,
      releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT, nodeVersion: process.version,
      wranglerVersion: execFileSync('wrangler', ['--version'], { encoding: 'utf8' }).match(/\d+\.\d+\.\d+/)?.[0],
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-partner-link-fix-overlay.mjs') }),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[2] === '--execute-approved') await main();
