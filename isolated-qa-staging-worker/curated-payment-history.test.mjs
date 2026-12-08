import test from 'node:test';
import assert from 'node:assert/strict';
import {curatedPaymentHistory, curatedPaymentHistoryHtml, paymentHistoryPath} from './curated-payment-history.mjs';

// Markup as /qa/kenji-cta/resume/member/payments serves it on staging (receipt refs shortened).
const served = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>ประวัติชำระเงิน · Kenji</title><link rel="stylesheet" href="/qa/kenji-cta/assets/skin.css"></head>
<body>
<header class="masthead"><div class="masthead-inner"><a class="brand" href="/qa/kenji-cta" aria-label="กลับหน้า Kenji"><img src="/qa/kenji-cta/assets/sigil.svg" alt="SĪGIL" width="91" height="30"><span>MY MMD</span></a><span class="preview">LINE QA session · HTTP 200</span></div></header>
<main><a class="back content" href="/qa/kenji-cta"><span aria-hidden="true">←</span> กลับหน้า Kenji</a><header class="stage stage--desk"><img src="/qa/kenji-cta/assets/kenji-payment.webp" alt=""><div><p class="eyebrow">KENJI · MY MMD</p><h1>ประวัติชำระเงิน</h1><p>ดูสถานะและรายละเอียดรายการเดิม</p></div></header>
      <a class="promotion-link" href="/qa/kenji-cta/blackcard">Black Card · ดู Companion</a><details data-blackcard-payment><summary>Black Card · 1 รายการ</summary><code>BC-QA</code> · <a href="/qa/kenji-cta/blackcard">เปิดรายการ Black Card</a></details><section class="flow content"><p class="intro">ใบรับจำลองของบัญชีนี้ · 1 รายการ</p>
      <details><summary><strong>Standard</strong><span>1,199 บาท</span></summary><div class="receipt-detail"><code>QA-REF</code><a class="promotion-link" href="/qa/kenji-cta/private-new/checkout/standard?ref=QA-REF">ดูใบรับ Standard ↗</a></div></details></section></main>
<nav class="navigation" aria-label="เมนู Kenji"><a href="/my-mmd/home"><i class="icon icon-home" aria-hidden="true"></i>หน้าหลัก</a><a href="/qa/kenji-cta/packages"><i class="icon icon-card" aria-hidden="true"></i>สมาชิก</a><a href="/qa/kenji-cta/resume/member/payments" aria-current="page"><i class="icon icon-history" aria-hidden="true"></i>ประวัติ</a></nav>
</body></html>`;

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const page = () => new Response(served, {headers: {'content-type': 'text/html; charset=utf-8', 'content-security-policy': "img-src 'self'"}});
const run = (access, path = paymentHistoryPath, method = 'GET') =>
  curatedPaymentHistory(new Request(origin + path, {method}), {}, async () => page(), async () => access);

test('Curated payment history drops SĪGIL branding, Black Card and the way into Kenji', () => {
  const html = curatedPaymentHistoryHtml(served);
  for (const gone of ['sigil.svg', 'alt="SĪGIL"', 'กลับหน้า Kenji', '/qa/kenji-cta/blackcard', 'Black Card', 'href="/qa/kenji-cta"', '/qa/kenji-cta/packages', 'เมนู Kenji', '· Kenji</title>']) {
    assert.ok(!html.includes(gone), gone);
  }
  assert.match(html, /<a class="brand" href="\/my-mmd\/home" aria-label="กลับหน้าหลัก"><img src="\/my-mmd-next-lv\/brand\/mmd-2027\.webp" alt="MMD Privé"/);
  assert.match(html, /<a class="back content" href="\/my-mmd\/home"><span aria-hidden="true">←<\/span> กลับหน้าหลัก<\/a>/);
  assert.match(html, /href="\/my-mmd\/home\?view=membership&world=curated"><i class="icon icon-card" aria-hidden="true"><\/i>สมาชิก/);
  assert.match(html, /<a href="\/my-mmd\/home"><i class="icon icon-home" aria-hidden="true"><\/i>หน้าหลัก<\/a>/);
  assert.match(html, /ดูใบรับ Standard ↗/, 'receipts stay');
  assert.match(html, /<title>ประวัติชำระเงิน · MY MMD<\/title>/);
});

test('only a verified Curated GET of the exact path is rewritten', async () => {
  const curated = await run({status: 200, privateMember: false});
  assert.equal(curated.status, 200);
  assert.equal(curated.headers.get('content-security-policy'), "img-src 'self'", 'page headers kept');
  assert.ok(!(await curated.text()).includes('Black Card'));
  assert.equal(await run({status: 200, privateMember: true}), null, 'SĪGIL unchanged');
  for (const status of [401, 403, 503]) assert.equal(await run({status}), null, 'no verified Home: unchanged ' + status);
  assert.equal(await run({status: 200, privateMember: false}, paymentHistoryPath + '/care-back/QA-CB'), null);
  assert.equal(await run({status: 200, privateMember: false}, paymentHistoryPath + '?x=1'), null);
  assert.equal(await run({status: 200, privateMember: false}, paymentHistoryPath, 'POST'), null);
});

test('a failed history read is passed through untouched', async () => {
  const failed = await curatedPaymentHistory(new Request(origin + paymentHistoryPath), {},
    async () => Response.json({error: 'qa_identity_required'}, {status: 401}), async () => ({status: 200, privateMember: false}));
  assert.equal(failed.status, 401);
  assert.deepEqual(await failed.json(), {error: 'qa_identity_required'});
});
