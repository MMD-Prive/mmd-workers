import {sessionBalanceView} from '../../shared/session-balance-view.mjs';
import {sessionCreditIdentity} from '../../payments-worker/double-moment-balance.js';

// Customer credit lives in Payments' Durable Object, which this Worker is not bound to.
// Jobs with a job_id need a positive credit read, so ask Payments for it; no answer still fails closed.
export function withPaymentsCredit(env) {
  if (env.DOUBLE_MOMENT_COORDINATOR || env.DOUBLE_MOMENT_CREDIT_READER) return env;
  return {...env, DOUBLE_MOMENT_CREDIT_READER: async session => {
    const identity = sessionCreditIdentity(session);
    const {paid_credit_thb, bonus_credit_thb} = await readVerifiedPaymentBalance(env, identity.session_id);
    return {ok: true, ...identity, paid_credit_thb, bonus_credit_thb};
  }};
}

export async function readVerifiedPaymentBalance(env, sessionId) {
  const requestId = crypto.randomUUID();
  try {
    if (!/^[-\w]{1,220}$/.test(sessionId || '') || !env.PAYMENTS_WORKER?.fetch || !env.AUTH_SERVICE_ADMIN_TO_PAYMENTS) throw Error();
    const response = await env.PAYMENTS_WORKER.fetch(new Request('https://payments.internal/v1/internal/payments/balance', {
      method: 'POST', headers: {'content-type': 'application/json', 'x-internal-token': env.AUTH_SERVICE_ADMIN_TO_PAYMENTS, 'x-request-id': requestId},
      body: JSON.stringify({session_id: sessionId}), signal: AbortSignal.timeout(12000),
    }));
    const data = await response.json();
    if (!response.ok || data?.ok !== true || data.authority !== 'payments-worker' || data.balance?.schema !== 'verified_session_balance_v1') throw Error();
    return sessionBalanceView(data.balance, sessionId);
  } catch {
    console.warn(JSON.stringify({event: "verified_payment_balance_failed", request_id: requestId, status: 503}));
    throw Object.assign(new Error('verified_balance_unavailable'), {status: 503});
  }
}
