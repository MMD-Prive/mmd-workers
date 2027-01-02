import { memberWorldForPackage } from "./member-worlds.mjs";

// Route a price match for human review only. Never change proof classification or settlement.
export function membershipReviewHint(evidence, route, result) {
  const a = evidence.analysis;
  const job = a?.job_correlation;
  if (evidence.sourceType !== "user" || evidence.sourceContext !== "direct_user_image_without_context"
    || String(evidence.paymentContextText || "").trim() || result.deduped || a?.web_slip_twin
    || route.should_alert !== false || route.reason !== "amount_matches_membership_but_context_unconfirmed"
    || a?.classification?.image_class !== "bank_transfer_slip" || a.proof_precheck?.status !== "clear"
    || a.customer?.status !== "matched" || !(a.links?.client || a.links?.member)
    || a.links.session || a.links.payment || a.links.renewal || a.session_binding?.session_id
    || a.canonical_payment?.status !== "unresolved" || a.canonical_payment.reason !== "explicit_session_or_exact_duplicate_required"
    || a.payment_intelligence?.tracking_kind !== "unresolved_payment"
    || job?.status !== "unresolved" || job.candidate_count !== 0 || job.selected || job.candidates?.length
    || !Number.isInteger(Number(a.extraction?.amount_thb))) return "";
  const tier = memberWorldForPackage(route.inference?.inferred_package_code);
  if (!tier) return "";
  const intent = route.inference.inferred_intent === "renewal" ? "ต่ออายุ" : "สมัครใหม่";
  return `${tier[0] === "public" ? "CURATED" : "SĪGIL"} ${tier[1]} · ราคาสำหรับ${intent}`;
}
