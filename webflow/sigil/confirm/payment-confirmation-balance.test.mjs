import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const src = readFileSync(new URL('./payment-confirmation-runtime-v1.js', import.meta.url), 'utf8');

async function priceRows(t, overrides = {}, lang = 'th', includeDetails = false) {
  const dom = new JSDOM(`<section data-mpc data-atelier-world="private">
    <a class="mpc-brand"></a><main class="mpc-card"></main></section>`, {
    url: 'https://preview.invalid/sigil/confirm/payment-confirmation?t=fixture&lang=' + lang,
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  Object.defineProperty(document, 'currentScript', { value: { src: 'https://preview.invalid/runtime.js' } });
  dom.window.fetch = async () => ({ ok: true, json: async () => ({
    ok: true, role: 'customer', model_work_lane: 'private_model',
    billing: { schema: 'customer_billing_breakdown_v1', original_price_thb: 10000,
      discount_thb: 2000, total_thb: 8000 },
    pricing: { deposit_due_thb: 3000, balance_thb: 5000 },
    payment: { stage: 'deposit', proof_received: true },
    ...overrides
  }) });
  dom.window.eval(src);
  await new Promise(resolve => setImmediate(resolve));
  const panel = document.querySelector('.mpc-quote-cover:last-child');
  assert.equal(panel.hidden, false);
  const rows = [...panel.querySelectorAll(':scope > dl > .mpc-quote-row')];
  if (lang === 'th' && rows.length === 3) assert.deepEqual(rows.map(r => r.querySelector('dt').textContent), ['ราคาปกติ','ส่วนลด','ราคาทั้งหมด']);
  assert.ok(rows.length <= 3);
  return includeDetails ? [...panel.querySelectorAll('.mpc-quote-row')] : rows;
}

async function summary(t, overrides) {
  const rows = await priceRows(t, overrides, 'th', true);
  assert.ok(rows.some(row => row.textContent.includes('ราคาทั้งหมด')));
  return rows.filter(row => row.querySelector('dt').textContent === 'ยอดคงเหลือ')
    .map(row => row.querySelector('dd').textContent);
}

test('Private deposit shows the same server balance as Member without Curated terms', async t => {
  assert.deepEqual(await summary(t), ['฿5,000.00']);
  assert.deepEqual(await summary(t, { pricing: { deposit_due_thb: 3000, balance_thb: 4250 } }), ['฿4,250.00']);
});

test('Public terms and pending collection retain their existing priority', async t => {
  assert.deepEqual(await summary(t, { model_work_lane: 'public_model',
    curated_payment_terms: { deposit_amount_thb: 2000 }, pricing: { balance_thb: 6000 } }), ['฿6,000.00']);
  assert.deepEqual(await summary(t, { payment: { stage: 'deposit', collection_pending: true,
    amount_due_thb: 900 } }), ['฿900.00']);
});

test('Missing or invalid balances and other payment stages do not produce a remaining row', async t => {
  for (const balance_thb of [undefined, null, -1, '5000']) {
    assert.deepEqual(await summary(t, { pricing: { deposit_due_thb: 3000, balance_thb } }), []);
  }
  assert.deepEqual(await summary(t, { payment: { stage: 'balance', amount_due_thb: 5000 } }), []);
  assert.deepEqual(await summary(t, { model_work_lane: 'public_model' }), []);
});

test('No discount appears in the visible summary in all three languages, including added travel', async t => {
  for (const [lang, label] of [['th','-'], ['en','-'], ['zh','-']]) {
    const rows = await priceRows(t, { billing: { schema:'customer_billing_breakdown_v1',
      original_price_thb: 9500, travel_treatment:'added', travel_fee_thb:500, discount_thb:0,
      total_thb:10000, discount_reason:'old' } }, lang);
    const values = rows.map(row => row.querySelector('dd').textContent);
    assert.match(values[0], /10,000/);
    assert.equal(values[1], label);
    assert.equal(values[0], values[2]);
    assert.ok(!values.includes('old'));
  }
});

test('Payment accepts pricing without billing, preserving positive discounts and unknown data', async t => {
  for (const [discount, expected] of [[0,'-'],[2000,'−฿2,000.00']]) {
    const rows = await priceRows(t, { billing:null, pricing:{
      full_price_thb:10000, discount_thb:discount, net_price_thb:10000-discount } });
    assert.equal(rows[0].querySelector('dd').textContent, '฿10,000.00');
    assert.equal(rows[1].querySelector('dd').textContent, expected);
  }
  const rows = await priceRows(t, { billing:null, pricing:{ net_price_thb:8000 } });
  assert.ok(rows.every(row => row.querySelector('dt').textContent !== 'ส่วนลด'));
});
