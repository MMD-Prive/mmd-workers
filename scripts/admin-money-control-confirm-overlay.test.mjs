import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidatePage, overlay, digest, CANDIDATE_PAGE_SHA256} from './admin-money-control-confirm-overlay.mjs';
import {renderCandidatePage, driveOwnerFlow} from './admin-money-control-confirm-check.mjs';

const wrap = page => '// src/money-control-worker-home.js\nvar PAGE6 = `' + page + '`;\nfunction next() {}\n';

test('candidate page is rebuilt from the pinned main commit with the Production CSS order', () => {
  const page = candidatePage();
  assert.equal(digest(page), CANDIDATE_PAGE_SHA256);
  assert.match(page, /id="owner-dialog"/);
  assert.match(page, /mmd3782_slipLabels/);
  assert.doesNotMatch(page, /JSON\.stringify\(slipLabels\)/);
});

test('overlay refuses any active bundle other than the reviewed v1856 digest', () => {
  assert.throws(() => overlay(wrap('x')), /active code digest changed/);
});

test('rendered candidate page: first tap opens confirm, one settlement, receipt and package mismatch warning', async () => {
  const html = renderCandidatePage(wrap(candidatePage()));
  const ok = await driveOwnerFlow(html);
  assert.match(ok, /AUD-T/);
  assert.match(ok, /ยืนยันสิทธิ์สมาชิกแล้ว/);
  assert.match(await driveOwnerFlow(html, 'standard'), /ไม่ตรงกับที่ตรวจ/);
});
