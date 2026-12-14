import test from 'node:test';
import assert from 'node:assert/strict';
import {handleCuratedSelectionPayment, CURATED_PAYMENT_CHECK_PATH} from './src/curated-selection-payment.js';
import {stablePaymentRef} from '../payments-worker/unified-payment-proof.js';
import {BALANCE_FIELDS as F} from '../payments-worker/verified-session-balance.js';
import {handleCanonicalConfirmLink} from '../payments-worker/canonical-confirm-link.js';

const SID = 'sess_curated_20261214', CLIENT = 'recCCCCCCCCCCCCCC', OTHER = 'recDDDDDDDDDDDDDD';
const TOKEN = 'fixture_customer_claims.' + 'a'.repeat(64), REF = 'pay_curated_deposit';
const HOST = 'https://curated-selection-admin.internal' + CURATED_PAYMENT_CHECK_PATH;
const clone = value => JSON.parse(JSON.stringify(value));

async function fixture() {
  const finalRef = await stablePaymentRef(SID, 'final');
  const state = {
    token: TOKEN,
    sessionReads: 0, airtableCalls: [], paymentCalls: [], proofs: [], proofError: false, proofMalformed: false,
    sessionExtra: false, sessionOffset: false, detailsOverride: {}, instructionsOverride: {}, beforeFinalRead: null,
    quote: {deposit_policy: 'curated_agreed_v1', deposit_below_minimum: false,
      net_price_thb: 10000, full_price_thb: 10000, deposit_due_thb: 2000, balance_thb: 8000, balance_due_when: 'before_start'},
    session: {id: 'recSSSSSSSSSSSSSS', fields: {
      [F.sessionId]: SID, fld6P6if0vDZCeV0C: [CLIENT], fldHw5HdDDdkHXMhG: 'JOB-CURATED-01',
      [F.total]: 10000, [F.sessionStatus]: 'Pending', fldTY5lE6m0kQf72n: 'pending',
      fldojgjSQLaO0uQLX: REF, fldi9ZdoiUXzSv1rI: 'https://mmdbkk.com/sigil/confirm/job-confirmation?t=' + TOKEN,
      fldzYGziqLqTQaoaK: 'public_model', fldlTO5aNfqUmlNWm: 3500,
      fldMvnQ0BzDfHUYjT: 'private customer name', flddVz6eoWRHrzIQr: 'private model name',
    }},
    payments: [{id: 'recPPPPPPPPPPPPPP', fields: {
      [F.ref]: REF, [F.paymentSession]: SID, [F.stage]: 'deposit', [F.amount]: 2000,
      [F.status]: 'Pending', [F.verification]: 'pending_review', [F.intent]: 'Pending Confirmation',
      fldcrLuJijj7xr0y8: [CLIENT],
    }}],
    balance: {schema: 'verified_session_balance_v1', session_id: SID, total_amount_thb: 10000,
      verified_paid_thb: 0, verified_deposit_thb: 0, paid_credit_thb: 0, bonus_credit_thb: 0,
      credit_applied_thb: 0, remaining_amount_thb: 10000, overpaid_amount_thb: 0},
  };
  state.syncQuote = () => {
    const note = '[SIGIL Pricing v1] ' + JSON.stringify(state.quote);
    state.session.fields.fldEcDkF7CH9VixWM = note;
    state.session.fields.fldwl9Gs5tYlXG5ls = note;
  };
  state.syncQuote();
  const current = () => {
    const paid = state.balance.verified_deposit_thb > 0;
    const ref = paid ? finalRef : REF;
    const amount = paid ? state.balance.remaining_amount_thb : 2000;
    const proof = state.proofs.some(p => p.fields?.payment_ref === ref);
    return {ref, amount, proof, stage: paid ? 'final' : 'deposit', verified: state.balance.remaining_amount_thb === 0};
  };
  const env = {
    AIRTABLE_API_KEY: 'synthetic-key', AIRTABLE_BASE_ID: 'appAAAAAAAAAAAAAA',
    AIRTABLE_TABLE_SESSIONS: 'sessions', AIRTABLE_TABLE_PAYMENTS: 'payments', AIRTABLE_TABLE_PAYMENT_PROOFS: 'proofs',
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'synthetic-service-token',
    AIRTABLE_HTTP: {fetch: async request => {
      assert.equal(request.method, 'GET', 'authority must never mutate Airtable');
      state.airtableCalls.push(request.url);
      const url = new URL(request.url), table = url.pathname.split('/').at(-1);
      if (table === 'sessions') {
        state.sessionReads++;
        if (state.sessionReads > 1) state.beforeFinalRead?.();
        return Response.json({records: [clone(state.session), ...(state.sessionExtra ? [clone(state.session)] : [])], ...(state.sessionOffset ? {offset: 'more'} : {})});
      }
      if (table === 'payments') return Response.json({records: clone(state.payments)});
      if (table === 'proofs') {
        if (state.proofError) return Response.json({error: 'offline'}, {status: 503});
        if (state.proofMalformed) return Response.json({unexpected: true});
        return Response.json({records: clone(state.proofs)});
      }
      throw Error('unexpected table');
    }},
    PAYMENTS_WORKER: {fetch: async request => {
      assert.equal(request.method, 'POST');
      const url = new URL(request.url), input = await request.json();
      state.paymentCalls.push(url.pathname);
      if (url.pathname === '/v1/internal/payments/balance') {
        assert.deepEqual(input, {session_id: SID});
        return Response.json({ok: true, authority: 'payments-worker', balance: clone(state.balance)});
      }
      assert.ok(['/v1/confirm/details', '/v1/confirm/payment-instructions'].includes(url.pathname), 'only read APIs allowed');
      assert.equal(input.t, state.token);
      assert.equal(input.expected_role, 'customer');
      const c = current();
      if (url.pathname === '/v1/confirm/details') return Response.json({
        ok: true, authority: 'payments-worker', role: 'customer', session_id: SID, payment_ref: c.ref,
        amount_thb: 10000, model_work_lane: 'public_model',
        pricing: {net_price_thb: 10000, deposit_due_thb: 2000, balance_thb: state.balance.remaining_amount_thb},
        payment: {stage: c.stage, amount_due_thb: c.amount, proof_received: c.proof, verified: c.verified, accepting_payment: true},
        ...state.detailsOverride,
      });
      return Response.json({
        ok: true, authority: 'payments-worker', schema: 'mmd_payment_instructions_v1',
        session_id: SID, payment_ref: c.ref, stage: c.stage, amount_due_thb: c.amount,
        available: !c.proof && !c.verified,
        instructions: {bank_transfer: {account_number: 'must-not-expose'}},
        ...state.instructionsOverride,
      });
    }},
  };
  const request = (extra = {}, url = HOST, caller = 'partner-shortlist-worker') => new Request(url, {
    method: 'POST', headers: {'content-type': 'application/json', 'x-mmd-service-caller': caller},
    body: JSON.stringify({session_id: SID, canonical_client_id: CLIENT, ...extra}),
  });
  const check = (extra, url, caller) => handleCuratedSelectionPayment(request(extra, url, caller), env);
  const paidDeposit = (withFinal = true) => {
    state.balance.verified_paid_thb = 2000;
    state.balance.verified_deposit_thb = 2000;
    state.balance.remaining_amount_thb = 8000;
    state.session.fields[F.sessionStatus] = 'Confirmed';
    state.session.fields.fldTY5lE6m0kQf72n = 'partial';
    Object.assign(state.payments[0].fields, {[F.status]: 'Paid', [F.verification]: 'verified', [F.intent]: 'Verified'});
    if (withFinal) state.payments.push({id: 'recFFFFFFFFFFFFFF', fields: {
      [F.ref]: finalRef, [F.paymentSession]: SID, [F.stage]: 'final', [F.amount]: 8000,
      [F.status]: 'Pending', [F.verification]: 'pending_review', [F.intent]: 'Pending Confirmation', fldcrLuJijj7xr0y8: [CLIENT],
    }});
  };
  return {state, env, request, check, paidDeposit, finalRef};
}

test('owner-linked exact20/80 bill returns existing signed checkout with no private payout or banking data', async () => {
  const f = await fixture(), res = await f.check(), body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  const p = body.payment;
  assert.equal(p.total_thb, 10000); assert.equal(p.deposit_thb, 2000); assert.equal(p.balance_thb, 8000);
  assert.equal(p.remaining_thb, 10000); assert.equal(p.verified_paid_thb, 0); assert.equal(p.proof_received, false);
  assert.equal(p.can_pay, true); assert.equal(p.stage, 'deposit'); assert.equal(p.status, 'awaiting_deposit');
  assert.equal(p.balance_due_when, 'before_start');
  assert.equal(p.checkout_url, 'https://mmdbkk.com/sigil/pay?t=' + TOKEN);
  assert.equal(p.recovery_url, 'https://mmdbkk.com/sigil/recovery?t=' + TOKEN);
  assert.doesNotMatch(JSON.stringify(body), /3500|payout|private customer|private model|must-not-expose|bank_transfer|canonical_client/);
  assert.equal(f.state.sessionReads, 2);
  assert.deepEqual(f.state.paymentCalls.sort(), ['/v1/confirm/details', '/v1/confirm/payment-instructions', '/v1/internal/payments/balance'].sort());
});

test('actual canonical public20percent mint fields produce a ready checkout after canonical Session linkage', async () => {
  const f = await fixture(), writes = new Map(), tokenRecords = new Map();
  // Execute the real mint implementation only against isolated in-memory
  // Airtable/KV. No notification binding or external network is available.
  const mintEnv = {
    AIRTABLE_BASE_ID: 'appAAAAAAAAAAAAAA', AIRTABLE_API_KEY: 'synthetic-mint-key',
    AIRTABLE_TABLE_SESSIONS: 'sessions', AIRTABLE_TABLE_PAYMENTS: 'payments',
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'synthetic-mint-service',
    PAYMENT_CONFIRMATION_SIGNING_SECRET: 'synthetic-mint-signing', PAY_TOKEN_TTL_SECONDS: '3600',
    WEB_BASE_URL: 'https://mmdbkk.com',
    PAY_SESSIONS_KV: {put: async (key, value) => {tokenRecords.set(key, value);}, get: async key => tokenRecords.get(key) || null},
    AIRTABLE_HTTP: {fetch: async request => {
      const table = new URL(request.url).pathname.split('/').at(-1);
      assert.ok(['sessions', 'payments'].includes(table));
      if (request.method === 'GET') return Response.json({records: []});
      assert.equal(request.method, 'POST');
      const fields = (await request.json()).records[0].fields;
      const record = {id: table === 'sessions' ? 'recSSSSSSSSSSSSSS' : 'recPPPPPPPPPPPPPP', fields};
      writes.set(table, clone(record));
      return Response.json({records: [record]});
    }},
  };
  const result = await handleCanonicalConfirmLink(new Request('https://payments.internal/v1/confirm/link', {
    method: 'POST', headers: {'content-type': 'application/json', 'x-internal-token': 'synthetic-mint-service'},
    body: JSON.stringify({session_id: SID, payment_ref: REF, client_name: 'Fixture customer', model_name: 'Fixture model',
      // The owner explicitly selected Public Money in Create Job. Deposit
      // pricing is independent and must not assign this compensation lane.
      model_work_lane: 'public_model',
      job_type: 'dinner', job_date: '2026-12-14', start_time: '19:00', end_time: '22:00', location_name: 'Bangkok',
      amount_thb: 10000, pay_model_thb: 3500, payment_type: 'deposit', deposit_policy: 'public_model_v1'}),
  }), mintEnv);
  const issued = await result.json();
  assert.equal(result.status, 200, issued.error);
  assert.equal(issued.pricing_breakdown.deposit_below_minimum, false);
  assert.equal(issued.pricing_breakdown.deposit_due_thb, 2000);
  assert.equal(issued.pricing_breakdown.balance_thb, 8000);
  assert.equal(tokenRecords.size, 2);
  f.state.session = writes.get('sessions');
  f.state.payments = [writes.get('payments')];
  f.state.token = issued.customer_t;
  assert.equal(f.state.session.fields.fldzYGziqLqTQaoaK, 'public_model');
  assert.equal(f.state.session.fields[F.sessionStatus], 'Pending');
  assert.equal(f.state.session.fields.fldTY5lE6m0kQf72n, 'pending');
  assert.equal(f.state.session.fields.fldEcDkF7CH9VixWM, f.state.session.fields.fldwl9Gs5tYlXG5ls);
  assert.equal(f.state.payments[0].fields[F.status], 'Pending');
  assert.equal(f.state.payments[0].fields[F.verification], 'pending_review');
  assert.equal(f.state.payments[0].fields[F.intent], 'Pending Confirmation');
  assert.equal(f.state.payments[0].fields.fldcrLuJijj7xr0y8, undefined);
  // create-session-canonical-link-runtime reconciles these exact Session
  // links after mint; it does not synthesize a Payment Client link.
  f.state.session.fields.fld6P6if0vDZCeV0C = [CLIENT];
  f.state.session.fields.fldHw5HdDDdkHXMhG = 'JOB-CURATED-01';
  const response = await f.check(), body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.payment.can_pay, true);
  assert.equal(body.payment.deposit_thb, 2000); assert.equal(body.payment.balance_thb, 8000);
  assert.equal(body.payment.balance_due_when, null, 'public policy alone must not invent due terms');
  assert.equal(body.payment.checkout_url, issued.customer_payment_url);
  const {checkout_url, recovery_url, ...paymentProjection} = body.payment;
  assert.doesNotMatch(JSON.stringify({...body, payment: paymentProjection}), /3500|Fixture customer|Fixture model|pay_model/);
  // HMAC hex can contain "3500" by chance. Inspect the actual link claims,
  // while keeping all non-token projection fields covered by the leak check.
  for (const [link, path] of [[checkout_url, '/sigil/pay'], [recovery_url, '/sigil/recovery']]) {
    const url = new URL(link);
    assert.equal(url.origin, 'https://mmdbkk.com');
    assert.equal(url.pathname, path);
    assert.equal(url.hash, '');
    assert.deepEqual([...url.searchParams.keys()], ['t']);
    assert.equal(url.searchParams.get('t'), issued.customer_t);
    const parts = url.searchParams.get('t').split('.');
    assert.equal(parts.length, 2);
    assert.match(parts[1], /^[a-f0-9]{64}$/);
    const claims = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const {iat, exp, ...publicClaims} = claims;
    assert.equal(Number.isInteger(iat), true);
    assert.equal(Number.isInteger(exp) && exp > iat, true);
    assert.deepEqual(publicClaims, {kind: 'customer_confirm', role: 'customer',
      session_id: SID, payment_ref: REF, payment_type: 'deposit'});
    assert.doesNotMatch(JSON.stringify(publicClaims), /3500|Fixture customer|Fixture model|pay_model/);
  }
});

test('public endpoint, wrong service caller and browser amount fields are rejected before any source read', async () => {
  for (const kind of ['public', 'caller', 'extra']) {
    const f = await fixture();
    const res = kind === 'public' ? await f.check({}, 'https://mmdbkk.com' + CURATED_PAYMENT_CHECK_PATH)
      : kind === 'caller' ? await f.check({}, HOST, 'member-pages-worker') : await f.check({amount_thb: 2000});
    assert.equal(res.status, kind === 'extra' ? 400 : 403);
    assert.equal(f.state.airtableCalls.length, 0); assert.equal(f.state.paymentCalls.length, 0);
  }
});

test('canonical Session and Payment ownership both fail closed; names never establish ownership', async () => {
  for (const kind of ['other-client', 'session-link', 'payment-link', 'payment-ambiguous', 'paid-missing-client', 'changed-during-read']) {
    const f = await fixture();
    if (kind === 'session-link') f.state.session.fields.fld6P6if0vDZCeV0C = [OTHER];
    if (kind === 'payment-link') f.state.payments[0].fields.fldcrLuJijj7xr0y8 = [OTHER];
    if (kind === 'payment-ambiguous') f.state.payments[0].fields.fldcrLuJijj7xr0y8 = [CLIENT, OTHER];
    if (kind === 'paid-missing-client') {f.paidDeposit(); delete f.state.payments[0].fields.fldcrLuJijj7xr0y8;}
    if (kind === 'changed-during-read') f.state.beforeFinalRead = () => {f.state.session.fields.fld6P6if0vDZCeV0C = [OTHER];};
    const res = await f.check(kind === 'other-client' ? {canonical_client_id: OTHER} : {});
    assert.equal(res.status, 403, kind);
    assert.equal((await res.json()).payment, undefined);
  }
});

test('unbound and ambiguous Sessions never receive a checkout', async () => {
  for (const kind of ['missing-client', 'two-clients', 'two-sessions', 'pagination']) {
    const f = await fixture();
    if (kind === 'missing-client') delete f.state.session.fields.fld6P6if0vDZCeV0C;
    if (kind === 'two-clients') f.state.session.fields.fld6P6if0vDZCeV0C = [CLIENT, OTHER];
    if (kind === 'two-sessions') f.state.sessionExtra = true;
    if (kind === 'pagination') f.state.sessionOffset = true;
    const res = await f.check(); assert.ok([403, 409, 503].includes(res.status), kind);
    assert.equal(f.state.paymentCalls.length, 0);
  }
});

test('30percent, travel/gross-basis mismatch, held/private, review-required or cancelled quotes cannot be labelled20/80', async () => {
  for (const kind of ['30percent', 'total-mismatch', 'held', 'cancelled', 'private', 'needs-review', 'unknown-lane', 'unsafe-link', 'model-link']) {
    const f = await fixture();
    if (kind === '30percent') {f.state.quote.deposit_due_thb = 3000; f.state.quote.balance_thb = 7000; f.state.syncQuote();}
    if (kind === 'total-mismatch') f.state.session.fields[F.total] = 10500;
    if (kind === 'held') for (const field of ['fldEcDkF7CH9VixWM', 'fldwl9Gs5tYlXG5ls']) f.state.session.fields[field] += '\n[MMD_JOB_HOLD_V1] {}';
    if (kind === 'cancelled') f.state.session.fields[F.sessionStatus] = 'Cancelled';
    if (kind === 'private') f.state.session.fields.fldzYGziqLqTQaoaK = 'private_model';
    if (kind === 'needs-review') f.state.session.fields.fldzYGziqLqTQaoaK = 'needs_review';
    if (kind === 'unknown-lane') f.state.session.fields.fldzYGziqLqTQaoaK = 'unrecognized';
    if (kind === 'unsafe-link') f.state.session.fields.fldi9ZdoiUXzSv1rI = 'https://example.com/sigil/confirm/job-confirmation?t=' + TOKEN;
    if (kind === 'model-link') f.state.session.fields.fldi9ZdoiUXzSv1rI = 'https://mmdbkk.com/sigil/confirm/job-model?t=' + TOKEN;
    const res = await f.check(); assert.equal(res.status, 409, kind);
    assert.equal((await res.json()).payment, undefined);
  }
});

test('received slip or persisted evidence state closes deposit CTA and exposes lock signal', async () => {
  for (const kind of ['proof', 'intent']) {
    const f = await fixture();
    if (kind === 'proof') f.state.proofs.push({id: 'recEEEEEEEEEEEEEE', fields: {payment_ref: REF, status: 'pending'}});
    else f.state.payments[0].fields[F.intent] = 'evidence_received';
    const res = await f.check(), body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.payment.proof_received, true); assert.equal(body.payment.status, 'pending_review');
    assert.equal(body.payment.can_pay, false); assert.equal(body.payment.checkout_url, null);
  }
});

test('proof lookup failures and malformed replies never mean no proof', async () => {
  for (const malformed of [false, true]) {
    const f = await fixture(); f.state.proofError = !malformed; f.state.proofMalformed = malformed;
    const res = await f.check(); assert.equal(res.status, 503); assert.equal((await res.json()).payment, undefined);
  }
});

test('verified deposit exposes live80percent remaining and preserves proof history for edit lock', async () => {
  const f = await fixture(); f.paidDeposit();
  f.state.proofs.push({id: 'recEEEEEEEEEEEEEE', fields: {payment_ref: REF, status: 'verified'}});
  const res = await f.check(), body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.payment.stage, 'balance'); assert.equal(body.payment.remaining_thb, 8000);
  assert.equal(body.payment.verified_paid_thb, 2000); assert.equal(body.payment.proof_received, true);
  assert.equal(body.payment.can_pay, true); assert.equal(body.payment.status, 'awaiting_balance');
});

test('after-work terms and unissued final bill keep balance visible without opening payment', async () => {
  for (const kind of ['after-work', 'missing-final']) {
    const f = await fixture(); f.paidDeposit(kind !== 'missing-final');
    if (kind === 'after-work') {f.state.quote.balance_due_when = 'after_work'; f.state.syncQuote();}
    const res = await f.check(), body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
    assert.equal(body.payment.stage, 'balance'); assert.equal(body.payment.status, 'balance_pending');
    assert.equal(body.payment.can_pay, false); assert.equal(body.payment.checkout_url, null);
    assert.equal(body.payment.remaining_thb, 8000);
  }
});

test('current balance proof closes CTA; fully verified payment reports paid', async () => {
  const f = await fixture(); f.paidDeposit();
  f.state.proofs.push({id: 'recEEEEEEEEEEEEEE', fields: {payment_ref: f.finalRef, status: 'pending'}});
  let res = await f.check(), body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.payment.can_pay, false); assert.equal(body.payment.status, 'pending_review'); assert.equal(body.payment.proof_received, true);
  f.state.balance.verified_paid_thb = 10000; f.state.balance.remaining_amount_thb = 0;
  f.state.session.fields.fldTY5lE6m0kQf72n = 'paid';
  Object.assign(f.state.payments[1].fields, {[F.status]: 'Paid', [F.verification]: 'verified', [F.intent]: 'Verified'});
  res = await f.check(); body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.payment.stage, 'paid'); assert.equal(body.payment.status, 'paid');
  assert.equal(body.payment.verified_paid_thb, 10000); assert.equal(body.payment.can_pay, false); assert.equal(body.payment.checkout_url, null);
});

test('wrong token role/ref, ledger mismatch, bill state and repricing fail closed', async () => {
  for (const kind of ['role', 'ref', 'balance', 'cancelled-payment', 'amount', 'repriced']) {
    const f = await fixture();
    if (kind === 'role') f.state.detailsOverride.role = 'model';
    if (kind === 'ref') f.state.detailsOverride.payment_ref = 'pay_other';
    if (kind === 'balance') f.state.balance.total_amount_thb = 12000;
    if (kind === 'cancelled-payment') f.state.payments[0].fields[F.status] = 'Cancelled';
    if (kind === 'amount') f.state.payments[0].fields[F.amount] = 3000;
    if (kind === 'repriced') f.state.beforeFinalRead = () => {f.state.quote.deposit_due_thb = 3000; f.state.syncQuote();};
    const res = await f.check(); assert.ok([409, 503].includes(res.status), kind);
    assert.equal((await res.json()).payment, undefined);
  }
});

test('expired or revoked customer token closes both checkout and recovery without minting a replacement', async () => {
  for (const reason of ['confirmation_token_expired', 'confirmation_token_revoked']) {
    const f = await fixture(), read = f.env.PAYMENTS_WORKER.fetch;
    f.env.PAYMENTS_WORKER.fetch = async request => new URL(request.url).pathname === '/v1/confirm/details'
      ? Response.json({ok: false, authority: 'payments-worker', error: reason}, {status: 401}) : read(request);
    const response = await f.check(), body = await response.json();
    assert.equal(response.status, 409); assert.equal(body.error, 'quote_review_required');
    assert.equal(body.payment, undefined);
    assert.doesNotMatch(JSON.stringify(body), /checkout_url|recovery_url|fixture_customer_claims/);
    assert.ok(f.state.paymentCalls.every(path => ['/v1/internal/payments/balance', '/v1/confirm/payment-instructions'].includes(path)));
  }
});
