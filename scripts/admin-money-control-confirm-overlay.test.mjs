import {test} from 'node:test';
import assert from 'node:assert/strict';
import {currentPage, candidatePage, overlay, digest, CURRENT_PAGE_SHA256} from './admin-money-control-confirm-overlay.mjs';
import {renderCandidatePage, driveOwnerFlow} from './admin-money-control-confirm-check.mjs';

const wrap = page => '// src/money-control-worker-home.js\nvar PAGE6 = `' + page + '`;\nfunction next() {}\n';

test('#3979 page retains the #3948 confirmation and reviewed CSS order', () => {
  const page = currentPage();
  assert.equal(digest(page), CURRENT_PAGE_SHA256);
  assert.match(page, /id="owner-dialog"/);
  assert.match(page, /mmd3782_slipLabels/);
  assert.doesNotMatch(page, /JSON\.stringify\(slipLabels\)/);
});

test('#3969 web twin and #3979 readable button stay pinned outside the old release', () => {
  const html = renderCandidatePage(wrap(currentPage()));
  assert.match(html, /id="web-twin-open"[^>]*>เปิดใบเว็บ/);
  assert.match(html, /@layer adminNight\s*\{\s*#web-twin-open\{color:#141212!important\}/);
  assert.match(html, /id="web-twin-close"/);
  assert.throws(() => currentPage(() => 'unreviewed'), /unreviewed Money Control source/);
  assert.throws(() => candidatePage(), /unreviewed Money Control source/);
});

test('overlay refuses any active bundle other than the reviewed v1859 digest', () => {
  assert.throws(() => candidatePage(() => 'unreviewed'), /unreviewed Money Control source/);
  assert.throws(() => overlay(wrap('x')), /active code digest changed/);
});

test('rendered current page: first tap opens confirm, one settlement, receipt and package mismatch warning', async () => {
  const html = renderCandidatePage(wrap(currentPage()));
  const ok = await driveOwnerFlow(html);
  assert.match(ok, /AUD-T/);
  assert.match(ok, /ยืนยันสิทธิ์สมาชิกแล้ว/);
  assert.match(await driveOwnerFlow(html, 'standard'), /ไม่ตรงกับที่ตรวจ/);
});

test('#3955 keeps both slip choices, switching and the existing dark palette', async () => {
  const html = renderCandidatePage(wrap(currentPage()));
  for (const id of ['slip-type','type-member','type-job','type-help']) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /color-scheme:dark/);
  assert.match(html, /#owner-approve\{[^}]*background:#d98a5b/);
  await driveOwnerFlow(html, 'premium', {unbound:true});
});

test('membership receipt requires two complete, matching package codes', async () => {
  const html = renderCandidatePage(wrap(currentPage()));
  for (const missing of [undefined, null, '', '   ', '\u200b', {}, ['premium']]) {
    for (const receipt of [
      await driveOwnerFlow(html, 'premium', {preview:missing}),
      await driveOwnerFlow(html, 'premium', {result:{membership_write_through:{
        status:'materialized', action:'renewal', package_code:missing}}}),
    ]) {
      assert.match(receipt, /รับเงินแล้ว/);
      assert.match(receipt, /PAY-T/);
      assert.match(receipt, /AUD-T/);
      assert.match(receipt, /ข้อมูลแพ็กเกจไม่ครบ/);
      assert.doesNotMatch(receipt, /ยืนยันสิทธิ์สมาชิกแล้ว|ต่ออายุสมาชิกแล้ว/);
    }
  }
  const flagOnly = await driveOwnerFlow(html, null, {result:{entitlement_materialized:true, membership_write_through:null}});
  assert.match(flagOnly, /ข้อมูลแพ็กเกจไม่ครบ/);
  assert.doesNotMatch(flagOnly, /ยืนยันสิทธิ์สมาชิกแล้ว/);
  const manual = await driveOwnerFlow(html, 'premium', {result:{manual_membership_review_required:true}});
  assert.match(manual, /ระบบยังไม่ยืนยันสิทธิ์สมาชิก/);
  const renewal = await driveOwnerFlow(html, 'premium', {result:{membership_write_through:{
    status:'materialized', action:'renewal', package_code:' PREMIUM '}}});
  assert.match(renewal, /ต่ออายุสมาชิกแล้ว · PREMIUM/);
});
