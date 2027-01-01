import { LIFF_RENEWAL_SESSION } from "./public-renewal.mjs";
import { webMembershipOrder } from "./web-membership-order.mjs";
// Presentation only: never supplies settlement, eligibility or payment purpose.
export function paymentProofOpsSummary({ customer = {}, extraction = {}, intelligence = {}, copy }) {
  const clean = value => String(value ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 180);
  const rename = customer.status === "matched" && customer.rename_source === "exact_line_client_per_rename_v1"
    ? clean(customer.per_rename) : "";
  const name = rename || clean(customer.display_name) || copy.customerUnknown;
  const value = extraction.amount_thb;
  const amount = typeof value === "number" && Number.isFinite(value) && value > 0
    ? value.toLocaleString("th-TH", { maximumFractionDigits: 2 }) + " " + copy.currency
    : extraction.extraction_error ? copy.amountUnreadable : copy.amountPending;
  const purpose = intelligence.tracking_kind === "membership_renewal" ? copy.renewal
    : intelligence.tracking_kind === "membership_signup" ? copy.signup : copy.purposeUnknown;
  return { name, amount, purpose, bankStatus: copy.bankUnverified };
}

// Display categories only. Neither a matching amount nor a payer's name establishes identity.
export const slipLabels = Object.freeze({
  signup: "สมัครสมาชิก", renewal: "ต่ออายุสมาชิก",
  deposit: "มัดจำจอง", final: "ยอดจบงาน",
  unresolved: "🔴 ยังระบุลูกค้าหรืองานไม่ได้", other: "รายการอื่น"
});

export function receiptPurpose(stage, session, notes = "") {
  const tags = new Set();
  if (["membership", "member", "signup", "renewal", "member_renewal", "membership_fee"].includes(stage)) {
    if (stage === "signup") tags.add("signup");
    if (["renewal", "member_renewal"].includes(stage) || LIFF_RENEWAL_SESSION.test(session)) tags.add("renewal");
    const web = webMembershipOrder(session);
    if (web) tags.add(web.audience);
    const tag = /^source=line_liff;intent=(signup|renew|renewal);requested_stage=membership(?:;|$)/.exec(String(notes));
    if (tag) tags.add(tag[1] === "signup" ? "signup" : "renewal");
    return tags.size === 1 ? [...tags][0] : tags.size ? "conflict" : "";
  }
  if (stage === "deposit") return "deposit";
  if (stage === "final" || stage === "balance") return "final";
  return ["full", "tips", "tip", "shop", "tmib_story"].includes(stage) ? "other" : "";
}

export function lineReceiptPurpose(analysis, context, alert) {
  if (alert || analysis.job_correlation?.status === "ambiguous") return "conflict";
  const selected = analysis.job_correlation?.status === "exact" && analysis.job_correlation.selected;
  const kind = analysis.payment_intelligence?.tracking_kind;
  const stage = selected?.payment_stage || analysis.canonical_payment?.payment_stage;
  const intent = /สมัครสมาชิก|\bsignup\b/i.test(context);
  const renew = Boolean(analysis.links?.renewal) || /ต่ออายุ|\brenew(?:al)?\b/i.test(context);
  if (intent && renew) return "conflict";
  if (selected) {
    const value = receiptPurpose(stage || String(kind).replace(/^job_/, ""));
    if (intent || renew || kind?.startsWith("membership_") || (stage && kind?.startsWith("job_") && receiptPurpose(kind.slice(4)) !== value)) return "conflict";
    return selected.session_id || selected.job_id ? value : "";
  }
  if (kind === "membership_signup" && intent) return "signup";
  if (kind === "membership_renewal" && renew) return "renewal";
  return "";
}

export function queuePurpose(item) {
  // MY MMD links signups and renewals to the same session table, so its own bill decides which one it is.
  const linked = item.match_flags?.linked_renewal_present && !item.app_membership_bill ? "renewal" : "";
  const values = new Set([item.receipt_purpose, item.line_receipt_purpose, item.recorded_purpose, linked].filter(Boolean));
  const key = [...values][0];
  // The bill of a web or MY MMD membership order fixes its purpose before anyone is matched to it.
  const known = item.customer_display_state === "matched" ||
    ([item.membership_bill, item.app_membership_bill].includes(key) && item.customer_display_state === "missing");
  if (values.size !== 1 || !Object.hasOwn(slipLabels, key) || !known ||
      item.context_issues?.some(issue => /mismatch|ambiguous|cancelled|conflict/.test(issue) && issue !== "payment_amount_mismatch")) return "unresolved";
  if (["deposit", "final"].includes(key) && (!item.session_id || !item.receipt_job_linked)) return "unresolved";
  return key;
}

export function receiptCents(row) {
  const cents = Math.round(Number(row.evidence_amount_thb)*100);
  if (row.session_binding?.duplicate_of_proof_id || row.context_issues?.some(i=>/duplicate|payment_amount_mismatch/.test(i)) ||
      !Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

export function summarizeReceipts(items) {
  const totals = Object.entries(slipLabels).map(([key,label]) => ({key,label,count:0,amount_thb:0,excluded:0}));
  const seen = new Set();
  for (const row of items) {
    if (row.historical_backfill || row.settlement_recovery || row.reviewable === false) continue;
    if (row.proof_id && seen.has(row.proof_id)) continue;
    seen.add(row.proof_id);
    const total = totals.find(t=>t.key===row.slip_category) || totals.find(t=>t.key==="unresolved");
    total.count++;
    const cents = receiptCents(row);
    if (!cents) total.excluded++;
    else total.amount_thb = (Math.round(total.amount_thb*100)+cents)/100;
  }
  return totals.filter(t=>t.key!=="other" || t.count);
}
