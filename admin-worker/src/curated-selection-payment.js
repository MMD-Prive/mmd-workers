// Read-only bridge for an owner-attached, already issued customer bill.
// This route never creates an intent, issues a token, advances a job or sends a message.
import {readCreditSession, sessionCreditIdentity} from '../../payments-worker/double-moment-balance.js';
import {balancePayment, BALANCE_FIELDS as F} from '../../payments-worker/verified-session-balance.js';
import {stablePaymentRef} from '../../payments-worker/unified-payment-proof.js';
import {readCuratedPaymentTerms, hasFinishedCuratedWork} from '../../shared/curated-payment-terms.mjs';
import {readVerifiedPaymentBalance} from './verified-payment-balance.js';

export const CURATED_PAYMENT_CHECK_PATH = '/__internal/admin/curated-payment-check';
const HOST = 'curated-selection-admin.internal';
const SID = /^[-\w]{1,220}$/;
const REC = /^rec[A-Za-z0-9]{14}$/;
const REF = /^[-\w]{1,200}$/;
const URL_FIELD = 'fldi9ZdoiUXzSv1rI';
const SESSION_REF = 'fldojgjSQLaO0uQLX';
const SESSION_MONEY = 'fldTY5lE6m0kQf72n';
const CLIENT = 'fldcrLuJijj7xr0y8';
const CLOSED = new Set(['cancelled', 'canceled', 'expired', 'refunded', 'reversed', 'void', 'failed', 'rejected', 'chargeback', 'disputed']);
const RECEIVED = new Set(['evidence_received', 'proof_received', 'submitted', 'pending_review', 'reviewing', 'manual_slip_evidence_received']);
const normalize = v => String(v?.name ?? v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const error = (code = 'quote_review_required', status = 409) => { throw Object.assign(new Error(code), {status, code}); };
const ensure = (ok, code, status) => { if (!ok) error(code, status); };
const json = (data, status = 200) => Response.json(data, {status, headers: {
  'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex,nofollow,noarchive',
}});
const cents = value => {
  ensure(typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    Number.isSafeInteger(Math.round(value * 100)) && Math.abs(value * 100 - Math.round(value * 100)) < .00001);
  return Math.round(value * 100);
};
function exactField(fields, id, alias) {
  if (fields[id] !== undefined && fields[alias] !== undefined) {
    ensure(JSON.stringify(fields[id]) === JSON.stringify(fields[alias]));
  }
  return fields[id] ?? fields[alias];
}
function storedCustomerToken(fields) {
  const raw = exactField(fields, URL_FIELD, 'customer_confirmation_url');
  let url;
  try { url = new URL(raw); } catch { error(); }
  ensure(['https://mmdbkk.com', 'https://www.mmdbkk.com'].includes(url.origin) &&
    !url.username && !url.password && !url.hash &&
    /^\/(?:sigil\/)?confirm\/job-confirmation\/?$/.test(url.pathname) &&
    [...url.searchParams.keys()].join() === 't');
  const token = url.searchParams.get('t');
  ensure(typeof token === 'string' && token.length <= 12000 && /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(token));
  return token;
}
function quote(session, expectedSession, expectedClient) {
  let identity;
  try { identity = sessionCreditIdentity(session); } catch { error('payment_scope_required', 403); }
  ensure(identity.session_id === expectedSession && identity.client_record_id === expectedClient, 'payment_scope_mismatch', 403);
  const f = session.fields;
  const state = normalize(exactField(f, F.sessionStatus, 'Session Status'));
  ensure(['pending', 'confirmed', 'completed'].includes(state));
  const paymentState = normalize(exactField(f, SESSION_MONEY, 'payment_status'));
  ensure(['pending', 'unpaid', 'partially_paid', 'partial', 'paid'].includes(paymentState));
  const notes = [f.fldEcDkF7CH9VixWM, f.fldwl9Gs5tYlXG5ls, f.note, f.notes].filter(v => v !== undefined && v !== null && v !== '');
  ensure(notes.length && notes.every(v => typeof v === 'string') && new Set(notes).size === 1);
  const note = notes[0];
  ensure(!/\[(?:MMD_JOB_HOLD_V1|MMD_PENDING_IDENTITY_V1|MMD_SELECTED_MODEL_HOLD_V1)\]/.test(note));
  const marker = '[SIGIL Pricing v1] ';
  const lines = note.split(/\r?\n/).filter(line => line.startsWith(marker));
  ensure(lines.length === 1);
  let price;
  try { price = JSON.parse(lines[0].slice(marker.length)); } catch { error(); }
  ensure(object(price) && ['public_model_v1', 'curated_agreed_v1'].includes(price.deposit_policy) &&
    price.deposit_below_minimum === false);
  const total = cents(exactField(f, F.total, 'amount_thb')), deposit = cents(price.deposit_due_thb);
  ensure(total > 0 && total === cents(price.net_price_thb) && deposit > 0 && deposit * 5 === total);
  ensure(cents(price.balance_thb) === total - deposit);
  const terms = readCuratedPaymentTerms(f);
  if (price.deposit_policy === 'curated_agreed_v1') ensure(terms && cents(terms.deposit_amount_thb) === deposit);
  const reference = exactField(f, SESSION_REF, 'payment_ref');
  ensure(typeof reference === 'string' && REF.test(reference));
  const token = storedCustomerToken(f);
  const lane = normalize(exactField(f, 'fldzYGziqLqTQaoaK', 'model_work_lane'));
  ensure(!lane || lane === 'public_model');
  return {
    identity, state, paymentState, total, deposit, reference, token,
    dueWhen: terms?.balance_due_when || null, finished: hasFinishedCuratedWork(f),
    // Comparing this again after reads catches ownership, quote and link changes.
    snapshot: JSON.stringify({record: session.id, identity, state, paymentState, total, deposit, reference, token, note, lane}),
  };
}
async function rows(env, table, formula, byId) {
  ensure(env.AIRTABLE_API_KEY && env.AIRTABLE_BASE_ID, 'payment_unavailable', 503);
  const url = new URL('https://api.airtable.com/v0/' + encodeURIComponent(env.AIRTABLE_BASE_ID) + '/' + encodeURIComponent(table));
  url.searchParams.set('filterByFormula', formula);
  url.searchParams.set('pageSize', '100');
  if (byId) url.searchParams.set('returnFieldsByFieldId', 'true');
  const req = new Request(url, {headers: {authorization: 'Bearer ' + env.AIRTABLE_API_KEY, accept: 'application/json'}, redirect: 'manual', signal: AbortSignal.timeout(10000)});
  const res = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await res.json().catch(() => null);
  ensure(res.ok && !res.redirected && Array.isArray(data?.records) && !data.offset, 'payment_unavailable', 503);
  return data.records;
}
async function paymentRead(env, path, token) {
  ensure(env.PAYMENTS_WORKER?.fetch, 'payment_unavailable', 503);
  const res = await env.PAYMENTS_WORKER.fetch(new Request('https://payments.internal' + path, {
    method: 'POST', headers: {'content-type': 'application/json', origin: 'https://mmdbkk.com'},
    body: JSON.stringify({t: token, expected_role: 'customer'}), redirect: 'manual', signal: AbortSignal.timeout(12000),
  }));
  const data = await res.json().catch(() => null);
  ensure(res.ok && !res.redirected && data?.ok === true && data.authority === 'payments-worker',
    res.status >= 500 || res.status >= 300 && res.status < 400 ? 'payment_unavailable' : 'quote_review_required',
    res.status >= 500 || res.status >= 300 && res.status < 400 ? 503 : 409);
  return data;
}
async function projection(env, sessionId, clientId) {
  let session;
  try { session = await readCreditSession(env, sessionId); }
  catch (cause) {
    error(cause?.message === 'credit_session_not_unique' ? 'quote_review_required' : 'payment_unavailable',
      cause?.message === 'credit_session_not_unique' ? 409 : 503);
  }
  const q = quote(session, sessionId, clientId);
  const finalRef = await stablePaymentRef(sessionId, 'final');
  const refs = [q.reference, finalRef];
  const [balance, details, instructions, paymentRows, proofRows] = await Promise.all([
    readVerifiedPaymentBalance(env, sessionId),
    paymentRead(env, '/v1/confirm/details', q.token),
    paymentRead(env, '/v1/confirm/payment-instructions', q.token),
    rows(env, env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || 'tblWGGJJOx5eBvBZJ', "{session_id}='" + sessionId + "'", true),
    rows(env, env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || env.AIRTABLE_TABLE_PAYMENT_PROOFS || 'tblfJfM4Sqag9zrLi',
      'OR(' + refs.map(ref => "{payment_ref}='" + ref + "'").join(',') + ')', false),
  ]);
  ensure(balance.session_id === sessionId && cents(balance.total_amount_thb) === q.total && cents(balance.overpaid_amount_thb) === 0);
  ensure(details.role === 'customer' && details.session_id === sessionId && details.model_work_lane === 'public_model' &&
    cents(details.amount_thb) === q.total && cents(details.pricing?.net_price_thb) === q.total &&
    cents(details.pricing?.deposit_due_thb) === q.deposit && object(details.payment));
  ensure(instructions.schema === 'mmd_payment_instructions_v1' && instructions.session_id === sessionId &&
    instructions.payment_ref === details.payment_ref && instructions.stage === details.payment.stage &&
    cents(instructions.amount_due_thb) === cents(details.payment.amount_due_thb));
  ensure(paymentRows.length >= 1 && paymentRows.length <= 2);
  const payments = paymentRows.map(row => {
    const p = balancePayment(row, env);
    const clients = exactField(row.fields || {}, CLIENT, 'Client');
    // Canonical mint initially binds the bill through session_id + Payment
    // Reference. Admin links the canonical Client on Session, not on that
    // unpaid Payment. Never infer an owner from its display name, and require
    // explicit matching Payment provenance once money has been verified.
    const canonicalUnpaid = !p.verified && !p.transaction && p.status === 'pending' && p.verification === 'pending_review';
    ensure(clients === undefined && canonicalUnpaid ||
      Array.isArray(clients) && clients.length === 1 && clients[0] === clientId, 'payment_scope_mismatch', 403);
    ensure(REC.test(row.id || '') && p.sessionId === sessionId && refs.includes(p.ref) &&
      ['deposit', 'final'].includes(p.stage) && !p.reversed && !CLOSED.has(p.status) &&
      !CLOSED.has(p.verification) && !CLOSED.has(p.intent));
    return {...p, amountCents: cents(p.amount), fields: row.fields};
  });
  ensure(new Set(payments.map(p => p.ref)).size === payments.length);
  const original = payments.filter(p => p.ref === q.reference && p.stage === 'deposit');
  ensure(original.length === 1 && original[0].amountCents === q.deposit);
  const finals = payments.filter(p => p.ref === finalRef);
  ensure(finals.length <= 1 && finals.every(p => p.stage === 'final'));
  ensure(proofRows.every(row => REC.test(row.id || '') && refs.includes(row.fields?.payment_ref)), 'payment_unavailable', 503);
  const paid = cents(balance.verified_paid_thb), received = cents(balance.verified_deposit_thb);
  const credits = cents(balance.credit_applied_thb), remaining = cents(balance.remaining_amount_thb);
  const anyProof = proofRows.length > 0 || payments.some(p => RECEIVED.has(p.intent)) || details.payment.proof_received === true;
  const base = {
    session_id: sessionId, currency: 'THB', total_thb: q.total / 100, deposit_thb: q.deposit / 100,
    balance_thb: (q.total - q.deposit) / 100, remaining_thb: remaining / 100,
    verified_paid_thb: paid / 100, proof_received: anyProof,
    stage: 'review', status: 'review_required', can_pay: false, checkout_url: null,
    recovery_url: 'https://mmdbkk.com/sigil/recovery?t=' + encodeURIComponent(q.token),
    balance_due_when: q.dueWhen,
  };
  if (remaining === 0 && paid + credits === q.total) {
    base.stage = 'paid'; base.status = 'paid';
  } else {
    const stage = received === 0 ? 'deposit' : received === q.deposit ? 'balance' : 'review';
    const activeRef = stage === 'deposit' ? q.reference : finalRef;
    const bill = payments.find(p => p.ref === activeRef);
    const activeProof = proofRows.some(row => row.fields.payment_ref === activeRef) ||
      RECEIVED.has(bill?.intent) || details.payment.proof_received === true;
    const expectedDue = stage === 'deposit' ? q.deposit : remaining;
    const moneyConsistent = stage === 'deposit'
      ? paid === 0 && credits === 0 && remaining === q.total && q.state !== 'completed'
      : stage === 'balance' && paid >= q.deposit && remaining <= q.total - q.deposit;
    const detailsConsistent = details.payment_ref === activeRef &&
      details.payment.stage === (stage === 'deposit' ? 'deposit' : 'final') &&
      cents(details.payment.amount_due_thb) === expectedDue;
    if (activeProof) {
      base.status = 'pending_review';
    } else if (moneyConsistent && detailsConsistent) {
      base.stage = stage;
      if (stage === 'balance' && q.dueWhen === 'after_work' && !q.finished) {
        base.status = 'balance_pending';
      } else if (!bill) {
        base.status = 'balance_pending';
      } else if (bill.amountCents === expectedDue && !bill.verified && !bill.transaction &&
          bill.status === 'pending' && bill.verification === 'pending_review' && bill.intent === 'pending_confirmation' &&
          !bill.fields.fld42LJQsJZgnbNnL && ['pending', 'unpaid', 'partially_paid', 'partial'].includes(q.paymentState) &&
          details.payment.accepting_payment !== false && details.payment.verified === false &&
          details.payment.proof_received === false && instructions.available === true) {
        base.status = stage === 'deposit' ? 'awaiting_deposit' : 'awaiting_balance';
        base.can_pay = true;
        base.checkout_url = 'https://mmdbkk.com/sigil/pay?t=' + encodeURIComponent(q.token);
      }
    }
  }
  // Do not expose a checkout if the owner relinked, cancelled, repriced or
  // rotated the stored customer invoice while its money state was being read.
  const fresh = quote(await readCreditSession(env, sessionId), sessionId, clientId);
  ensure(fresh.snapshot === q.snapshot);
  return base;
}

export async function handleCuratedSelectionPayment(request, env) {
  const url = new URL(request.url);
  if (url.hostname !== HOST || url.pathname !== CURATED_PAYMENT_CHECK_PATH || url.search ||
      request.method !== 'POST' || request.headers.get('x-mmd-service-caller') !== 'partner-shortlist-worker') {
    return json({ok: false, error: 'service_auth_required'}, 403);
  }
  try {
    ensure((request.headers.get('content-type') || '').split(';')[0] === 'application/json', 'invalid_payment_scope', 400);
    const input = await request.json().catch(() => null);
    ensure(object(input) && Object.keys(input).length === 2 && SID.test(input.session_id || '') && REC.test(input.canonical_client_id || ''),
      'invalid_payment_scope', 400);
    return json({ok: true, payment: await projection(env, input.session_id, input.canonical_client_id)});
  } catch (cause) {
    const status = [400, 403, 409].includes(cause?.status) ? cause.status : 503;
    const code = ['invalid_payment_scope', 'payment_scope_mismatch', 'payment_scope_required', 'quote_review_required'].includes(cause?.code)
      ? cause.code : status === 409 ? 'quote_review_required' : 'payment_unavailable';
    return json({ok: false, error: code}, status);
  }
}
