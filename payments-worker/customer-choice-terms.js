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
