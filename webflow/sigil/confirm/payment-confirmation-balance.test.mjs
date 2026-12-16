import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const src = readFileSync(new URL('./payment-confirmation-runtime-v1.js', import.meta.url), 'utf8');

async function summary(t, overrides = {}) {
  const dom = new JSDOM(`<section data-mpc data-atelier-world="private">
    <a class="mpc-brand"></a><main class="mpc-card"></main></section>`, {
    url: 'https://preview.invalid/sigil/confirm/payment-confirmation?t=fixture&lang=th',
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
  assert.ok(rows.some(row => row.textContent.includes('ราคาหลังลด')));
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
