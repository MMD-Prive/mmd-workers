import { readCuratedPaymentTerms } from "../shared/curated-payment-terms.mjs";

// Scope this compatibility rule to customer choice. Do not change the
// negotiated terms used by Create Job, payouts or other collection gates.
export function customerChoiceTerms(fields, env = {}) {
  const agreed = readCuratedPaymentTerms(fields);
  if (agreed) return agreed;
  if (fields[env.AT_SESSIONS__MODEL_WORK_LANE || "fldzYGziqLqTQaoaK"] !== "public_model") return null;
  const prefix = "[SIGIL Pricing v1] ";
  const lines = String(fields.fldEcDkF7CH9VixWM || fields.fldwl9Gs5tYlXG5ls || "")
    .split("\n").filter(line => line.startsWith(prefix));
  if (lines.length !== 1) return null;
  let p;
  try { p = JSON.parse(lines[0].slice(prefix.length)); } catch { return null; }
  if (p?.deposit_policy !== "public_model_v1" || p.deposit_percent !== 20 ||
      p.deposit_minimum_percent !== 20 || p.deposit_basis_thb !== p.full_price_thb ||
      !Number.isSafeInteger(p.full_price_thb) || !(p.full_price_thb > 0) ||
      !Number.isSafeInteger(p.discount_thb) || p.discount_thb < 0 ||
      p.full_price_thb - p.discount_thb !== p.net_price_thb ||
      p.net_price_thb !== fields[env.AT_SESSIONS__AMOUNT_THB || "fldhwC79ndbnEXSZz"] ||
      p.deposit_due_thb !== Math.ceil(p.full_price_thb / 5) ||
      p.deposit_due_thb !== p.deposit_minimum_thb || p.deposit_due_thb >= p.net_price_thb ||
      p.deposit_received_thb !== 0 || p.balance_thb !== p.net_price_thb - p.deposit_due_thb ||
      (p.balance_due_when != null && p.balance_due_when !== "before_start")) return null;
  return { deposit_amount_thb: p.deposit_due_thb, balance_due_when: "before_start" };
}

// Customer deposit choice (30/50/100%). The floor is the deposit Create Job
// already agreed for this Session; the browser never supplies an amount.
// Kept separate from customerChoiceTerms so Public collection gates, payouts
// and the final balance flow keep their existing behaviour.
export function customerDepositChoiceTerms(fields, env = {}) {
  const publicTerms = customerChoiceTerms(fields, env);
  if (publicTerms) return { deposit_amount_thb: publicTerms.deposit_amount_thb, lane: "public_model" };
  const lane = String(fields[env.AT_SESSIONS__MODEL_WORK_LANE || "fldzYGziqLqTQaoaK"] ?? fields.model_work_lane ?? "").trim().toLowerCase();
  if (lane === "public_model") return null;
  const prefix = "[SIGIL Pricing v1] ";
  const lines = String(fields.fldEcDkF7CH9VixWM || fields.fldwl9Gs5tYlXG5ls || "")
    .split("\n").filter(line => line.startsWith(prefix));
  if (lines.length !== 1) return null;
  let p;
  try { p = JSON.parse(lines[0].slice(prefix.length)); } catch { return null; }
  if (!["private_model_v1", "private_model_v2"].includes(p?.deposit_policy)) return null;
  const net = fields[env.AT_SESSIONS__AMOUNT_THB || "fldhwC79ndbnEXSZz"];
  if (!Number.isSafeInteger(p.deposit_due_thb) || !(p.deposit_due_thb > 0) ||
      !Number.isSafeInteger(p.net_price_thb) || p.net_price_thb !== net ||
      p.deposit_due_thb >= p.net_price_thb || (p.deposit_received_thb ?? 0) !== 0) return null;
  return { deposit_amount_thb: p.deposit_due_thb, lane: "private" };
}

export const CUSTOMER_DEPOSIT_CHOICE_PERCENTS = Object.freeze([30, 50]);

// Offered choices, lowest first: the agreed deposit, then any 30/50% amount that
// is strictly above it, then full payment. Whole baht, rounded up.
export function customerDepositChoiceOptions(depositThb, totalThb) {
  if (!Number.isSafeInteger(depositThb) || !Number.isSafeInteger(totalThb) || !(depositThb > 0) || !(depositThb < totalThb)) return [];
  const options = [{ choice: "deposit", percent: null, amount_thb: depositThb }];
  for (const percent of CUSTOMER_DEPOSIT_CHOICE_PERCENTS) {
    const amount = Math.ceil(totalThb * percent / 100);
    if (amount > depositThb && amount < totalThb) options.push({ choice: `deposit_${percent}`, percent, amount_thb: amount });
  }
  options.push({ choice: "full", percent: 100, amount_thb: totalThb });
  return options;
}
