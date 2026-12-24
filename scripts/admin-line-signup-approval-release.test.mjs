import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { digest, functionRange, overlay, overlayElite, overlayMmdMember } from './admin-line-signup-approval-overlay.mjs';
import { editOwnerOffers, overlayOwnerOffers } from './admin-owner-offers-overlay.mjs';
import { checkOwnerOffersCandidate } from './admin-owner-offers-fixture-check.mjs';
import { ENTRIES, buildLineUrgent, editLineUrgent, overlayLineUrgent } from './admin-line-urgent-overlay.mjs';
import { checkLineNoticeCandidate } from './admin-line-notice-fixture-check.mjs';
import { approve, checkApproval, checkCandidate } from './admin-line-signup-approval-fixture-check.mjs';
import { TARGET, main } from './admin-line-signup-approval-release.mjs';
import { editStage, outside, splitBlock } from './admin-read-fields-overlay.mjs';
import { buildStage } from './admin-read-fields-release.mjs';
import { TWO_MODEL_ENTRIES, usesTwoModels } from './admin-two-model-overlay.mjs';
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
  await checkCandidate(candidate, { mmdMember: false, elite: false });
});

test('the MMD Member overlay changes two lines of one function and approves 690 signups', async () => {
  const before = overlay(live);
  const candidate = overlayMmdMember(before);
  const [a, b] = [before, candidate].map(code => code.split('\n'));
  assert.equal(a.length, b.length);
  assert.equal(a.filter((line, index) => line !== b[index]).length, 2);
  assert.equal(digest(candidate.slice(0, functionRange(candidate, 'buildApprovalContext')[0])), digest(before.slice(0, functionRange(before, 'buildApprovalContext')[0])));
  await checkCandidate(candidate, { elite: false });
  await assert.rejects(checkCandidate(before, { elite: false }), 'the earlier version must refuse 690');
  assert.throws(() => overlayMmdMember(candidate), /already present/);
  assert.throws(() => overlayMmdMember(live), /signup packages/);
});

test('the Elite overlay changes two lines of one function and approves 4,990 signups', async () => {
  const before = overlayMmdMember(overlay(live));
  const candidate = overlayElite(before);
  const [a, b] = [before, candidate].map(code => code.split('\n'));
  assert.equal(a.length, b.length);
  assert.equal(a.filter((line, index) => line !== b[index]).length, 2);
  await checkCandidate(candidate);
  await assert.rejects(checkCandidate(before), 'the active version must still refuse Elite');
  assert.throws(() => overlayElite(candidate), /already present/);
  assert.throws(() => overlayElite(overlay(live)), /paid package/);
});

test('the owner offers overlay adds the two pages and keeps every approval', async () => {
  const before = overlayElite(overlayMmdMember(overlay(live)));
  const candidate = overlayOwnerOffers(before), edited = editOwnerOffers(before);
  const at = candidate.indexOf('// owner offers: begin'), end = '// owner offers: end\n';
  assert.equal(candidate.slice(0, at) + candidate.slice(candidate.indexOf(end) + end.length), edited, 'only the marked block is added');
  const kept = new Set(edited.split('\n'));
  assert.equal(before.split('\n').filter(line => !kept.has(line)).length, 4, 'four lines change, the rest are additions');
  await checkCandidate(candidate);
  await checkOwnerOffersCandidate(candidate);
  await assert.rejects(checkOwnerOffersCandidate(before));
  assert.throws(() => overlayOwnerOffers(candidate), /already present/);
  assert.throws(() => overlayOwnerOffers(before.replace('/payment|refund|shop/', '/payment/')), /menu group/);
});

test('the urgent LINE overlay only redirects its entry points and keeps every earlier check', async () => {
  const before = overlayOwnerOffers(overlayElite(overlayMmdMember(overlay(live))));
  const candidate = await overlayLineUrgent(before), edited = editLineUrgent(before);
  const at = candidate.indexOf('// urgent LINE work: begin'), end = '// urgent LINE work: end\n';
  assert.equal(candidate.slice(0, at) + candidate.slice(candidate.indexOf(end) + end.length), edited, 'only the marked block is added');
  const kept = new Set(edited.split('\n'));
  assert.equal(before.split('\n').filter(line => !kept.has(line)).length, 15, 'three balance reads, three model-change lines, the menu group, seven no-deposit lines and the closing queue change, the rest are additions');
  assert.doesNotMatch(edited, /deposit === 0 && collection|noDeposit \? "due_after_work"|deposit_amount_thb===0&&balance_due_when/);
  assert.match(edited, /noDeposit && !collectAfterWork \? \{ customer_payment_url \}/);
  const [, saved, met] = edited.match(/MODEL_COMPLETION_ACTIONS\d*\.has\((action\d*)\)[\s\S]*?if \((action\d*) === "mark_met_customer" && !deferredCollection\) \{/);
  assert.equal(met, saved, 'the added code must use the action name of the function it is in');
  for (const name of Object.values(ENTRIES).flat()) assert.equal(edited.split(`return lineUrgent.${name}(...arguments);`).length, 2, name);
  await checkCandidate(candidate);
  await checkOwnerOffersCandidate(candidate);
  await checkLineNoticeCandidate(candidate);
  await assert.rejects(checkLineNoticeCandidate(before));
  await assert.rejects(overlayLineUrgent(candidate), /already present/);
  assert.throws(() => editLineUrgent(before.replace('completion_write_unconfirmed', 'renamed')), /start work/);
});

test('the block carries no login check of its own and builds the same bytes every time', async () => {
  const [first, second] = await Promise.all([buildLineUrgent(), buildLineUrgent()]);
  assert.equal(first, second);
  assert.doesNotMatch(first, /readCredentialBoundAdminActor/);
});

test('a membership is not approved until its last day is confirmed', async () => {
  const refused = await approve(handlePaymentReviewRequest, { on: true, extra: { membership_last_day: undefined } });
  assert.deepEqual([refused.status, refused.body.error, refused.sent.length], [409, 'membership_last_day_confirmation_required', 0]);
  const confirmed = await approve(handlePaymentReviewRequest, { on: true });
  assert.equal(confirmed.sent.at(-1).membership_last_day, '2027-12-21');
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
  assert.match(TARGET.edited, /^[a-f0-9]{64}$/);
  assert.notEqual(TARGET.live, TARGET.edited);
  await assert.rejects(main({}));
});

test('the read-fields stage keeps every approval and stops reading the LINE rename', async () => {
  const urgent = await overlayLineUrgent(overlayOwnerOffers(overlayElite(overlayMmdMember(overlay(live)))));
  const plan = { from: digest(outside(urgent)) };
  const candidate = await buildStage('read-fields', urgent, plan); // runs all three fixture checks
  assert.equal(outside(candidate), editStage('read-fields', outside(urgent)), 'only the reviewed edits and the marked block');
  assert.equal(splitBlock(candidate).after.startsWith('export {\n'), true);
  // Only the importer, which stores the raw name as a draft, still mentions it.
  assert.deepEqual([...new Set(outside(candidate).split('\n').filter(line => /Current LINE Rename|line_renamed_name|per_manual_rename/.test(line)).map(line => line.trim().replace(/\s+/g, ' ')))].filter(line => !/input\.current_line_rename,$|RenamedNameField: /.test(line)), []);
  await assert.rejects(buildStage('read-fields', candidate, plan), /reviewed on/);
  await assert.rejects(buildStage('read-fields', urgent), /reviewed on/);
  assert.throws(() => editStage('read-fields', outside(candidate)), /unexpected number of places/);
  assert.throws(() => splitBlock(live), /release the urgent LINE work first/);
});

test('the two-models stage moves the job entry points, asks the deployed login check, and works before or after read-fields', async () => {
  const urgent = await overlayLineUrgent(overlayOwnerOffers(overlayElite(overlayMmdMember(overlay(live)))));
  const pinned = { from: digest(outside(urgent)) };
  const paired = await buildStage('two-models', urgent, pinned); // runs all three fixture checks
  assert.equal(usesTwoModels(urgent), false);
  for (const name of Object.values(TWO_MODEL_ENTRIES).flat()) assert.equal(outside(paired).split(`return lineUrgent.${name}(...arguments);`).length, 2, name);
  assert.equal(outside(paired).split('function deployedAdminLogin(').length, 2);
  assert.doesNotMatch(paired.slice(paired.indexOf('// urgent LINE work: begin')), /verifyCredentialBoundAdminToken|function readCredentialBoundAdminActor/);
  await assert.rejects(buildStage('two-models', paired, pinned), /reviewed on/);
  await assert.rejects(buildStage('two-models', paired, pinned, digest(paired)), /already present/);
  const fields = await buildStage('read-fields', urgent, pinned);
  await assert.rejects(buildStage('two-models', fields, pinned), /reviewed on/);
  const [one, two] = [await buildStage('two-models', fields, pinned, digest(fields)), await buildStage('read-fields', paired, pinned, digest(paired))];
  assert.equal(digest(one), digest(two), 'the order does not matter');
  await assert.rejects(buildStage('phase1', paired, pinned, digest(paired)), /reviewed on/);
});
