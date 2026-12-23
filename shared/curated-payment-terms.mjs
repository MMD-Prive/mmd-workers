// Create Job and Payments validate the same quote. Deposit is an agreed baht
// amount and is independent of payout or margin.
export const CURATED_DEPOSIT_POLICY = "curated_agreed_v1";

export function validateCuratedPaymentTerms(terms, serviceAmount) {
  const deposit = terms?.deposit_amount_thb;
  const collection = terms?.balance_due_when;
  if (!Number.isSafeInteger(deposit) || deposit < 0 || !Number.isFinite(serviceAmount) || deposit >= serviceAmount ||
      !["before_start", "after_work"].includes(collection)) {
    throw Object.assign(new Error("curated_payment_terms_invalid"), { status: 400 });
  }
  return { deposit_amount_thb: deposit, balance_due_when: collection };
}

// Agreed no-deposit job whose whole balance is paid before the work starts.
export function isNoDepositPayBeforeStart(terms) {
  return terms?.deposit_amount_thb === 0 && terms?.balance_due_when === "before_start";
}

export function readCuratedPaymentTerms(fields = {}) {
  const note = String(fields.fldEcDkF7CH9VixWM || fields.note || fields.fldwl9Gs5tYlXG5ls || fields.notes || "");
  const prefix = "[SIGIL Pricing v1] ";
  const line = note.split("\n").findLast(value => value.startsWith(prefix));
  if (!line) return null;
  try {
    const pricing = JSON.parse(line.slice(prefix.length));
    if (pricing.deposit_policy !== CURATED_DEPOSIT_POLICY || !Number.isFinite(pricing.net_price_thb)) return null;
    return validateCuratedPaymentTerms({
      deposit_amount_thb: pricing.deposit_due_thb,
      balance_due_when: pricing.balance_due_when,
    }, pricing.net_price_thb);
  } catch { return null; }
}

export function hasFinishedCuratedWork(fields = {}, env = {}) {
  const state = String(fields.fld57fhdWqIcOy4Jp || fields.model_session_state ||
    fields[env.AT_SESSIONS__STATE] || fields.session_state || "").trim().toLowerCase();
  return ["work_finished", "separated", "under_review", "payout_pending", "closed"].includes(state);
}
