import test from 'node:test';
import assert from 'node:assert/strict';
import {readModelCustomerPayment} from './src/model-customer-payment-read.js';
import {withPaymentsCredit} from './src/verified-payment-balance.js';
import {readVerifiedSessionBalance, BALANCE_FIELDS as F} from '../payments-worker/verified-session-balance.js';

// Real jobs carry job_id and one Client; that is what makes the ledger ask for customer credit.
const session = {id: 'recSession', fields: {session_id: 'sess_travel_1', amount_thb: 20000, job_id: 'JOB-1',
  Client: ['recClientAAAAAAAA'], model_work_lane: 'private_model'}};
const deposit = {id: 'recDeposit', fields: {[F.ref]: 'pay_travel_1', [F.paymentSession]: 'sess_travel_1', [F.amount]: 6000,
  [F.stage]: 'deposit', [F.status]: 'Paid', [F.verification]: 'verified'}};
const balance = (credit = 0) => ({schema: 'verified_session_balance_v1', session_id: 'sess_travel_1', total_amount_thb: 20000,
  verified_paid_thb: 6000, verified_deposit_thb: 6000, paid_credit_thb: credit, bonus_credit_thb: credit ? 3500 : 0,
  credit_applied_thb: credit ? 13500 : 0, remaining_amount_thb: credit ? 500 : 14000, overpaid_amount_thb: 0});
const world = (answer) => {
  const asked = [];
  return {asked, env: {AIRTABLE_API_KEY: 'test', AIRTABLE_BASE_ID: 'appTest', AUTH_SERVICE_ADMIN_TO_PAYMENTS: 'service-test',
    AIRTABLE_HTTP: {fetch: async () => Response.json({records: [deposit]})},
    PAYMENTS_WORKER: {fetch: async request => {
      asked.push(new URL(request.url).pathname);
      assert.equal(request.headers.get('x-internal-token'), 'service-test');
      return answer();
    }}}};
};
const verified = credit => () => Response.json({ok: true, authority: 'payments-worker', balance: balance(credit)});

test('a job with job_id reads its balance in admin-worker, which has no credit binding', async () => {
  const w = world(verified(0));
  await assert.rejects(readVerifiedSessionBalance(w.env, session), /credit_authority_unavailable/);
  const summary = await readVerifiedSessionBalance(withPaymentsCredit(w.env), session);
  assert.equal(summary.verified_deposit_thb, 6000);
  assert.equal(summary.remaining_amount_thb, 14000);
  assert.deepEqual(w.asked, ['/v1/internal/payments/balance']);
  assert.equal((await readModelCustomerPayment(w.env, session, {session_id: 'sess_travel_1'})).status, 'deposit_paid');
});

test('customer credit still counts', async () => {
  const summary = await readVerifiedSessionBalance(withPaymentsCredit(world(verified(10000)).env), session);
  assert.equal(summary.credit_applied_thb, 13500);
  assert.equal(summary.remaining_amount_thb, 500);
});

test('no answer from Payments never opens the gate', async () => {
  for (const answer of [() => Response.json({ok: false}, {status: 503}), () => Response.json({ok: true, authority: 'other', balance: balance(0)}),
    () => Response.json({ok: true, authority: 'payments-worker', balance: {...balance(0), session_id: 'sess_other'}}), () => { throw new Error('offline'); }]) {
    await assert.rejects(readVerifiedSessionBalance(withPaymentsCredit(world(answer).env), session));
  }
});
