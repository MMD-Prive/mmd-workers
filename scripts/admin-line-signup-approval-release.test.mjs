import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { digest, functionRange, overlay } from './admin-line-signup-approval-overlay.mjs';
import { checkApproval, checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { TARGET, main } from './admin-line-signup-approval-release.mjs';
import { handlePaymentReviewRequest } from '../admin-worker/src/payment-review-runtime.js';

// Newest admin source before the active version, bundled the way it is deployed.
const SOURCE = 'ca61061574d5f3042d72fcf711a288e341fc8f24';
async function standIn() {
  const dir = mkdtempSync(join(tmpdir(), 'admin-source-'));
  const tree = join(dir, 'tree');
  execFileSync('git', ['worktree', 'add', '--detach', '--quiet', tree, SOURCE]);
  try {
    const result = await build({ absWorkingDir: join(tree, 'admin-worker'), entryPoints: ['src/admin-login-hero-worker.js'], bundle: true, write: false,
      format: 'esm', target: 'es2024', keepNames: true, external: ['cloudflare:*', 'node:*'], conditions: ['workerd', 'worker', 'browser'],
      nodePaths: [join(process.cwd(), 'node_modules')], loader: { '.html': 'text', '.txt': 'text' }, logLevel: 'error' });
    return result.outputFiles[0].text;
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', tree]);
    rmSync(dir, { recursive: true, force: true });
  }
}
const live = await standIn();

test('changes only the two approval functions and approves LINE-only signups', async () => {
  const candidate = overlay(live);
  const outside = code => {
    const [review, context] = ['commitReview', 'buildApprovalContext'].map(name => functionRange(code, name));
    return code.slice(0, review[0]) + '|' + code.slice(review[1], context[0]) + '|' + code.slice(context[1]);
  };
  assert.equal(digest(outside(candidate)), digest(outside(live)));
  await checkCandidate(candidate);
});

test('the source in this repository passes the same approval checks', () => checkApproval(handlePaymentReviewRequest));

test('the fixture rejects a module without the overlay', () => assert.rejects(checkCandidate(live)));

test('stops on a second run or any drifted anchor', () => {
  assert.throws(() => overlay(overlay(live)), /already present/);
  assert.throws(() => overlay(live.replaceAll('...redCardMember || {},', '...redCardMember,')), /approval context/);
  assert.throws(() => overlay(live.replaceAll('...approval,', '...approved,')), /approval payload/);
  assert.throws(() => overlay(live.replace('// src/payment-review-runtime.js', '// src/other.js')), /payment review module/);
});

test('pins the reviewed production baseline and refuses to run without approval', async () => {
  assert.match(TARGET.live, /^[a-f0-9]{64}$/);
  assert.match(TARGET.candidate, /^[a-f0-9]{64}$/);
  assert.notEqual(TARGET.live, TARGET.candidate);
  await assert.rejects(main({}));
});
