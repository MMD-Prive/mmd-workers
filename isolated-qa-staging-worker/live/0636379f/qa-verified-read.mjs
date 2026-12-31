/** Customer service balance from verified Payment rows, never planned deposits.
 * Read-only projection. Does not create/verify Payments or advance job state.
 */
import {readSessionCreditBalance,sessionNeedsCreditRead,sessionCreditIdentity} from './qa-credit-read.mjs';
export const BALANCE_FIELDS = Object.freeze({
  sessionId: 'fldLTq2kZbyRv22IA', total: 'fldhwC79ndbnEXSZz',
  sessionStatus: 'fldmwuvOaiCFdzzRa', paidSum: 'fldAdtXEaedGdfOKc',
  customerDue: 'fldvJowquu8RrsOMc',
  ref: 'fldOO6SY49iDw8VBZ', paymentSession: 'fld2wdhBvc8xrV6y5',
  amount: 'fldvCSwrUW8OMAooS', verification: 'fldJ7a0Ube9F0bmRy',
  status: 'fldEJ1hmm7KwWuI6q', intent: 'fld04fr3bRJTohO6y',
  stage: 'fldrr9g8ZZjqAbdKQ', type: 'fldydUWHhqVLMkNSC',
  transaction: 'fldHUvPn5CxK9i1Mq', provider: 'fldJNMenT0woUXbKG',
});
const F = BALANCE_FIELDS;
const VERIFIED = new Set(['verified', 'approved', 'official_verified']);
const REVERSED = new Set(['refunded', 'reversed', 'chargeback', 'disputed']);
const VOID = new Set(['cancelled', 'canceled', 'void', 'failed', 'rejected']);
const EXCLUDED = new Set(['tips', 'tip', 'membership', 'renewal', 'extension', 'shop']);
export function balanceError(code, status = 409) { return Object.assign(new Error(code), { status }); }
function text(value) { return String(value?.name ?? value ?? '').trim(); }
function code(value) { return text(value).toLowerCase().replace(/[\s-]+/g, '_'); }
function value(fields, configured, id, name) { return fields[configured || id] ?? fields[id] ?? fields[name]; }
function cents(value, allowZero = true) {
  if (value === null || value === undefined || text(value) === '') throw balanceError('balance_amount_missing');
  const n = Number(value);
  const result = Math.round(n * 100);
  if (!Number.isFinite(n) || !Number.isSafeInteger(result) || result < (allowZero ? 0 : 1) || Math.abs(n * 100 - result) > 0.00001) throw balanceError('balance_amount_invalid');
  return result;
}
export function balancePayment(record, env = {}) {
  const f = record?.fields || {};
  let stage = code(value(f, env.AT_PAYMENTS__PAYMENT_STAGE, F.stage, 'payment_stage') || value(f, env.AT_PAYMENTS__PAYMENT_TYPE, F.type, 'payment_type'));
  if (['balance', 'remaining', 'remainder', 'finalpayment', 'คงเหลือ'].includes(stage)) stage = 'final';
  if (stage === 'มัดจำ') stage = 'deposit';
  if (['fullpayment', 'payinfull'].includes(stage)) stage = 'full';
  const verification = code(value(f, env.AT_PAYMENTS__VERIFICATION_STATUS, F.verification, 'Verification Status'));
  const status = code(value(f, env.AT_PAYMENTS__PAYMENT_STATUS, F.status, 'Payment Status'));
  return {
    id: text(record?.id), ref: text(value(f, env.AT_PAYMENTS__PAYMENT_REF, F.ref, 'Payment Reference')),
    sessionId: text(value(f, env.AT_PAYMENTS__SESSION_ID, F.paymentSession, 'session_id')),
    amount: value(f, env.AT_PAYMENTS__AMOUNT, F.amount, 'Amount'), stage, verification, status,
    intent: code(value(f, env.AT_PAYMENTS__PAYMENT_INTENT_STATUS, F.intent, 'Payment Intent Status')),
    verified: VERIFIED.has(verification) && !VOID.has(status) && !REVERSED.has(status),
    reversed: REVERSED.has(status) || REVERSED.has(verification),
    transaction: text(f[F.transaction] ?? f.provider_txn_id),
    provider: code(f[F.provider] ?? f.provider),
  };
}
export function shouldResolveCustomerBalance(record, env = {}) {
  const p = balancePayment(record, env);
  return ['final', 'balance'].includes(p.stage) || (p.stage === 'deposit' && (p.verified || p.reversed));
}
export function calculateVerifiedSessionBalance(session, records, env = {}) {
  const fields = session?.fields || {};
  const sessionId = text(value(fields, env.AT_SESSIONS__SESSION_ID, F.sessionId, 'session_id'));
  if (!sessionId || !session?.id) throw balanceError('balance_session_missing');
  const state = code(fields[F.sessionStatus] ?? fields['Session Status']);
  if (VOID.has(state) || REVERSED.has(state)) throw balanceError('balance_session_not_payable');
  const total = cents(value(fields, env.AT_SESSIONS__AMOUNT_THB, F.total, 'amount_thb'), false);
  if (!Array.isArray(records)) throw balanceError('balance_ledger_unavailable', 503);
  let received = 0, deposit = 0;
  const seenIds = new Map(), seenRefs = new Set(), seenTransactions = new Set();
  const normalized = [];
  for (const record of records) {
    const p = balancePayment(record, env);
    if (p.sessionId !== sessionId) throw balanceError('balance_payment_session_mismatch');
    const fingerprint = JSON.stringify(p);
    if (seenIds.has(p.id)) {
      if (seenIds.get(p.id) !== fingerprint) throw balanceError('balance_ledger_changed');
      continue;
    }
    if (!p.id || !p.ref) throw balanceError('balance_payment_identity_missing');
    seenIds.set(p.id, fingerprint);
    normalized.push({ record, ...p });
    if (EXCLUDED.has(p.stage)) continue;
    if (p.reversed) throw balanceError('balance_refund_review_required');
    if (!p.verified) continue;
    if (!['deposit', 'full', 'final'].includes(p.stage)) throw balanceError('balance_stage_review_required');
    if (seenRefs.has(p.ref)) throw balanceError('balance_duplicate_verified_reference');
    seenRefs.add(p.ref);
    if (p.transaction) {
      const key = p.provider + ':' + p.transaction;
      if (seenTransactions.has(key)) throw balanceError('balance_duplicate_verified_transaction');
      seenTransactions.add(key);
    }
    const amount = cents(p.amount, false);
    received += amount;
    if (!Number.isSafeInteger(received)) throw balanceError('balance_amount_invalid');
    if (p.stage === 'deposit') deposit += amount;
  }
  return {
    session_id: sessionId, total_amount_thb: total / 100,
    verified_paid_thb: received / 100, verified_deposit_thb: deposit / 100,
    remaining_amount_thb: Math.max(0, total - received) / 100,
    overpaid_amount_thb: Math.max(0, received - total) / 100,
    records: normalized,
  };
}
export async function readVerifiedSessionBalance(env, session, onStage) {
  const fields = session?.fields || {};
  const sessionId = text(value(fields, env.AT_SESSIONS__SESSION_ID, F.sessionId, 'session_id'));
  if (!sessionId) throw balanceError('balance_session_missing');
  if (!env.AIRTABLE_BASE_ID || !env.AIRTABLE_API_KEY) throw balanceError('airtable_not_ready', 503);
  const table = env.AIRTABLE_TABLE_PAYMENTS || 'tblWGGJJOx5eBvBZJ';
  const url = new URL('https://api.airtable.com/v0/' + encodeURIComponent(env.AIRTABLE_BASE_ID) + '/' + encodeURIComponent(table));
  const escaped = sessionId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  url.searchParams.set('filterByFormula', "{session_id}='" + escaped + "'");
  url.searchParams.set('returnFieldsByFieldId', 'true');
  url.searchParams.set('pageSize', '100');
  const rows = [], offsets = new Set();
  for (let page = 0; page < 50; page += 1) {
    const req = new Request(url, { method: 'GET', headers: { authorization: 'Bearer ' + env.AIRTABLE_API_KEY, accept: 'application/json' } });
    const res = await env.AIRTABLE_HTTP.fetch(req);
    if (!res.ok) throw balanceError('balance_ledger_unavailable', 503);
    const data = await res.json().catch(() => null);
    if (!Array.isArray(data?.records)) throw balanceError('balance_ledger_unavailable', 503);
    rows.push(...data.records);
    if (!data.offset) {
      const summary=calculateVerifiedSessionBalance(session, rows, env);
      onStage?.("credit_session_validation");
      if(!sessionNeedsCreditRead(env,session))return {...summary,paid_credit_thb:0,bonus_credit_thb:0,credit_applied_thb:0,credit_claim_id:null};
      const identity=sessionCreditIdentity(session);
      for(const {record} of summary.records){
        const f=record.fields||{};
        for(const key of ['Client','fldcrLuJijj7xr0y8'])if(f[key]!==undefined&&JSON.stringify(f[key])!==JSON.stringify([identity.client_record_id]))throw balanceError('balance_payment_client_mismatch');
      }
      const credit=await readSessionCreditBalance(env,session,onStage);
      const applied=credit.paid_credit_thb+credit.bonus_credit_thb;
      const remainingCents=Math.round(summary.total_amount_thb*100)-Math.round(summary.verified_paid_thb*100)-applied*100;
      return {...summary,paid_credit_thb:credit.paid_credit_thb,bonus_credit_thb:credit.bonus_credit_thb,credit_applied_thb:applied,credit_claim_id:credit.claim_id||null,
        remaining_amount_thb:Math.max(0,remainingCents)/100,
        overpaid_amount_thb:Math.max(0,-remainingCents)/100};
    }
    if (typeof data.offset !== 'string' || offsets.has(data.offset)) throw balanceError('balance_ledger_pagination_invalid', 503);
    offsets.add(data.offset);
    url.searchParams.set('offset', data.offset);
  }
  throw balanceError('balance_ledger_incomplete', 503);
}
