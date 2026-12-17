// Canonical Create Job pricing records the requested percent separately from
// the effective ratio after rounding. Use the recorded baht amount as the gate.
export function privateThirtyPercentDeposit(fields = {}) {
  const note = String(fields.fldEcDkF7CH9VixWM || fields.note || fields.fldwl9Gs5tYlXG5ls || fields.notes || '');
  const line = note.split('\n').findLast(value => value.startsWith('[SIGIL Pricing v1] '));
  if (!line) return null;
  let pricing;
  try { pricing = JSON.parse(line.slice('[SIGIL Pricing v1] '.length)); }
  catch { return null; }
  return ['private_model_v1', 'private_model_v2'].includes(pricing?.deposit_policy) && pricing.deposit_requested_percent === 30 &&
    Number.isFinite(pricing.deposit_due_thb) && pricing.deposit_due_thb > 0
    ? pricing.deposit_due_thb : null;
}

export function jobAcknowledgements(env, fields = {}) {
  return {
    customer: Date.parse(fields[env.AT_SESSIONS__CUSTOMER_ACK_AT] ?? fields.fldJSS5GNN7quJwa8 ?? fields.customer_ack_at),
    model: Date.parse(fields[env.AT_SESSIONS__MODEL_ACK_AT] ?? fields.fldFgkHXivIAThfDz ?? fields.model_ack_at),
  };
}

export function privateDepositConfirmationPending(env, fields) {
  if (!privateThirtyPercentDeposit(fields)) return null;
  const ack = jobAcknowledgements(env, fields);
  if (!Number.isFinite(ack.customer)) return 'customer_confirmation_pending';
  if (!Number.isFinite(ack.model)) return 'model_confirmation_pending';
  return null;
}
