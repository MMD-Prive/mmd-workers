// Approves synthetic LIFF signups against a candidate bundle. No network, no real records.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const LINE = 'U' + 'a'.repeat(32);
const SESSION = 'recSession0000001';

export async function approve(handle, { on = false, members = [], intent = 'signup', packageCode = 'standard', requested = packageCode, extra = {}, ref = 'pay-1' } = {}) {
  const amount = { standard: 1199, premium: 2999, mmd_member: 690, elite: 4990 }[packageCode];
  const paySession = ['mmd_member', 'elite'].includes(packageCode) ? 'publicmem_' + packageCode + '_' + 'b'.repeat(24) : 'liff-1';
  const db = {
    Proofs: [{ id: 'recProof000000001', fields: { proof_id: 'proof-1', payment_ref: ref, amount_thb: amount, status: 'pending', channel: 'web_pay',
      paid_at: '2026-12-22T05:00:00.000Z', payment: ['recPayment0000001'], 'MMD — LIFF Renewal Sessions': [SESSION] } }],
    Payments: [{ id: 'recPayment0000001', fields: { 'Payment Reference': ref, payment_ref: ref, session_id: paySession, Amount: amount,
      payment_stage: 'membership', 'Package Code': packageCode, Notes: 'source=line_liff;intent=' + intent } }],
    Sessions: [{ id: SESSION, fields: { renewal_session_id: 'liff-1', payment_intent_session_id: paySession, line_user_id: LINE, liff_intent: intent,
      requested_package: requested, renewal_amount_thb: amount, renewal_flow_status: 'renewal_pending_payment' } }],
    Members: members, AccessLog: [],
  };
  const sent = [];
  const env = {
    AIRTABLE_BASE_ID: 'app-test', AIRTABLE_API_KEY: 'offline-fixture', AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'offline-fixture', INTERNAL_TOKEN: 'offline-fixture',
    AIRTABLE_TABLE_PAYMENT_PROOFS: 'Proofs', AIRTABLE_TABLE_PAYMENTS: 'Payments', AIRTABLE_TABLE_MEMBERS: 'Members', AIRTABLE_TABLE_ACCESS_LOG: 'AccessLog',
    ...(on ? { MEMBERSHIP_LINE_BINDING_ENABLED: 'true' } : {}),
    AIRTABLE_HTTP: { async fetch(request) {
      const url = new URL(request.url);
      const [, , table, id] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const rows = db[table] ?? (/^tbl/.test(table) ? db[{ tblfJfM4Sqag9zrLi: 'Proofs', tblWGGJJOx5eBvBZJ: 'Payments', tblgWc5VRon5o8Mhk: 'Members', tblXjQFwo0A2cHseh: 'Sessions' }[table]] : null) ?? [];
      if (request.method !== 'GET') {
        assert.equal(table, 'AccessLog', 'the approval may only write its audit log');
        const { records } = await request.json();
        const made = records.map((record, index) => ({ id: 'recAudit' + String(rows.length + index).padStart(9, '0'), fields: record.fields }));
        rows.push(...made);
        return Response.json({ records: made });
      }
      if (id) return Response.json(rows.find(row => row.id === id) ?? {}, { status: rows.some(row => row.id === id) ? 200 : 404 });
      const wants = [...(url.searchParams.get('filterByFormula') || '').matchAll(/\{([^}]+)\}\)?=(['"])(.*?)\2/g)];
      const any = (url.searchParams.get('filterByFormula') || '').startsWith('OR(');
      const hit = row => ([, field, , value]) => String(row.fields[field] ?? '').toLowerCase() === value.toLowerCase();
      return Response.json({ records: wants.length ? rows.filter(row => any ? wants.some(hit(row)) : wants.every(hit(row))) : rows });
    } },
    PAYMENTS_WORKER: { async fetch(request) { sent.push(await request.json()); return Response.json({ ok: true, entitlement_materialized: true }); } },
  };
  const response = await handle(new Request('https://offline.invalid/v1/admin/payments/review', {
    method: 'POST', headers: { 'content-type': 'application/json', 'Idempotency-Key': 'fixture-approval-0001' },
    body: JSON.stringify({ decision: 'approve', proof_id: 'proof-1', admin_reason: 'Owner checked the slip and bank', membership_last_day: '2027-12-21', ...extra }),
  }), env, { id: 'owner', role: 'owner' });
  return { status: response.status, body: await response.json(), sent, log: JSON.stringify(db.AccessLog) };
}

async function checkPublicLevel(handle, packageCode, amount) {
  for (const requested of ['', 'standard']) {
    const on = await approve(handle, { on: true, packageCode, requested });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.deepEqual([on.sent.length, on.sent[0].package_code, on.sent[0].amount_thb, on.sent[0].context_source, on.sent[0].renewal_record_id],
      [1, packageCode, amount, 'liff_line_member_binding', SESSION]);
  }
  for (const setup of [{ on: false }, { on: true, intent: 'renewal' }]) {
    const refused = await approve(handle, { ...setup, packageCode, requested: '' });
    assert.deepEqual([refused.status, refused.sent.length], [409, 0], packageCode + ' must stay refused');
  }
}

export async function checkApproval(handle, { mmdMember = true, elite = true } = {}) {
  if (mmdMember) await checkPublicLevel(handle, 'mmd_member', 690);
  if (elite) await checkPublicLevel(handle, 'elite', 4990);
  const off = await approve(handle);
  assert.deepEqual([off.status, off.body.error, off.sent.length], [409, 'canonical_member_context_missing', 0], 'switch off must still refuse');

  for (const packageCode of ['standard', 'premium']) {
    const on = await approve(handle, { on: true, packageCode });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.sent.length, 1);
    assert.equal(on.sent[0].context_source, 'liff_line_member_binding');
    assert.equal(on.sent[0].renewal_record_id, SESSION);
    assert.equal(on.sent[0].known_customer_checked, undefined);
  }
  const checked = await approve(handle, { on: true, extra: { known_customer_checked: true } });
  assert.equal(checked.sent[0].known_customer_checked, true);
  assert.match(checked.log, /known_customer_checked/, 'the confirmation must be in the audit log');

  const renewal = await approve(handle, { on: true, intent: 'renewal' });
  assert.deepEqual([renewal.status, renewal.sent.length], [409, 0], 'a renewal without a member must stay refused');

  const member = { id: 'recMember00000001', fields: { member_id: 'mem-1', line_id: LINE, 'Contact Email': 'member@example.test' } };
  for (const on of [false, true]) {
    const known = await approve(handle, { on, members: [member], extra: { known_customer_checked: true } });
    assert.equal(known.status, 200, JSON.stringify(known.body));
    assert.equal(known.sent[0].member_email, 'member@example.test');
    assert.equal(known.sent[0].renewal_record_id, undefined, 'members with an email keep the existing path');
    assert.equal(known.sent[0].known_customer_checked, undefined);
  }
}

export async function checkCandidate(candidate, options) {
  const dir = mkdtempSync(join(tmpdir(), 'line-signup-approval-'));
  const network = globalThis.fetch;
  try {
    const file = join(dir, 'candidate.mjs');
    writeFileSync(file, candidate + '\ninit_payment_review_runtime();\nexport { handlePaymentReviewRequest as checkedReview };\n', { mode: 0o600 });
    globalThis.fetch = () => { throw new Error('unexpected network request'); };
    const { checkedReview } = await import(pathToFileURL(file).href);
    await checkApproval(checkedReview, options);
  } finally {
    globalThis.fetch = network;
    rmSync(dir, { recursive: true, force: true });
  }
}
