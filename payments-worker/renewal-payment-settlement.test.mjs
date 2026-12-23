import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './index.js';

// Production sets AT_PAYMENTS__* to field ids; Airtable still returns names.
const IDS = { PAYMENT_REF: ['fldRef', 'Payment Reference'], PAYMENT_DATE: ['fldDate', 'Payment Date'], AMOUNT: ['fldAmount', 'Amount'], PAYMENT_STATUS: ['fldStatus', 'Payment Status'],
  VERIFICATION_STATUS: ['fldVerify', 'Verification Status'], PAYMENT_INTENT_STATUS: ['fldIntent', 'Payment Intent Status'], PACKAGE_CODE: ['fldPackage', 'Package Code'],
  SESSION_ID: ['fldSession', 'session_id'], PAYMENT_STAGE: ['fldStage', 'payment_stage'], NOTES: ['fldNotes', 'Notes'] };
const nameOf = Object.fromEntries(Object.values(IDS));
const session = 'liffrenew_standard_' + 'a'.repeat(24);
const input = { session_id: session, payment_stage: 'membership', package_code: 'standard', amount: 1000, payment_ref: 'FIXTURE-REF', notes: 'renewal_price_rule=x' };

async function run(work) {
  const rows = [], original = globalThis.fetch;
  const env = { AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'fixture', AIRTABLE_TABLE_PAYMENTS: 'Payments', INTERNAL_TOKEN: 'fixture-internal',
    ...Object.fromEntries(Object.entries(IDS).map(([key, [id]]) => ['AT_PAYMENTS__' + key, id])) };
  globalThis.fetch = async (url, init = {}) => {
    const { hostname, pathname, searchParams } = new URL(url);
    if (hostname !== 'api.airtable.com' || !pathname.includes('/Payments')) return Response.json({ records: [] });
    if ((init.method || 'GET') === 'GET') return Response.json({ records: searchParams.get('filterByFormula').startsWith('{payment_ref}') ? structuredClone(rows) : [] });
    const body = JSON.parse(init.body), fields = body.records?.[0].fields || body.fields;
    if (!rows.length) rows.push({ id: 'recFixture', fields: {} });
    for (const [key, value] of Object.entries(fields)) rows[0].fields[nameOf[key] || key] = value;
    return Response.json(body.records ? { records: rows } : rows[0]);
  };
  const post = (path, body) => worker.fetch(new Request('https://payments.local' + path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: 'Bearer fixture-internal' } }), env);
  try { await work(post, rows); } finally { globalThis.fetch = original; }
}

test('pressing pay again resumes the same renewal when columns are configured by id', () => run(async (post, rows) => {
  assert.equal((await post('/v1/pay/verify', input)).status, 200);
  assert.equal((await post('/v1/pay/verify', input)).status, 200);
  assert.equal(rows.length, 1);
  assert.equal((await post('/v1/pay/verify', { ...input, amount: 1 })).status, 400);
  assert.equal(rows[0].fields.Amount, 1000);
}));

test('Official Verify marks the pending renewal Paid and keeps its notes', () => run(async (post, rows) => {
  await post('/v1/pay/verify', input);
  assert.equal(rows[0].fields['Payment Status'], undefined);
  const notify = { ...input, amount_thb: 1000, paid_at: '2026-12-20T03:00:00.000Z' };
  assert.equal((await post('/v1/payments/notify', { ...notify, amount_thb: 999, amount: 999 })).status, 400);
  assert.equal(rows[0].fields['Payment Status'], undefined);
  assert.equal((await post('/v1/payments/notify', notify)).status, 200);
  const f = rows[0].fields;
  assert.deepEqual([f['Payment Status'], f['Verification Status'], f['Payment Date'], f.Notes], ['Paid', 'verified', '2026-12-20', 'renewal_price_rule=x']);
  // A later press never takes a paid row back to pending.
  await post('/v1/pay/verify', input);
  assert.deepEqual(rows[0].fields, f);
}));
