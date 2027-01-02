import { jobDepositStandard } from "../../shared/job-deposit-standard.mjs";
import { receiptPurpose } from "../../shared/payment-proof-ops-summary.mjs";
import { isWebMembershipNote, webMembershipClaimedName, webMembershipOrder, webMembershipPaidDay } from "../../shared/web-membership-order.mjs";
// Read-only display projection. Never release confirmation URLs or change money.
const text = (value) => String(value ?? "").trim().slice(0, 180);
const quote = (value) => `'${text(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const ids = (value) => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const amount = (value) => value !== null && value !== undefined && text(value) !== "" && Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
const serviceStages = new Set(["deposit", "full", "final", "tips"]);

export async function exactRows(list, table, field, values) {
  const unique = [...new Set(values.filter(Boolean))];
  const rows = [];
  // Bounded batches avoid one Airtable request per slip and preserve ambiguity.
  for (let index = 0; index < unique.length; index += 20) {
    const terms = unique.slice(index, index + 20).map(value => `${field === "RECORD_ID()" ? field : `{${field}}`}=${quote(value)}`);
    rows.push(...await list(table, { filterByFormula: `OR(${terms.join(",")})`, maxRecords: 1000, requireComplete: true }));
  }
  return rows;
}

// A saved proof link can precede the payment. It supplies display data only.
function boundJobDisplay(blocked, proof, sessions) {
  if (!blocked.session_binding?.bound || blocked.session_binding.duplicate_of_proof_id ||
      !blocked.session_id || ids(proof.payment || proof.Payment).length ||
      blocked.match_flags?.linked_renewal_present) return blocked;
  let binding;
  try { binding = JSON.parse(proof.note)?.session_binding; } catch { return blocked; }
  const stage = blocked.payment_stage;
  if (binding?.schema !== "proof_session_binding_v1" || binding.evidence_checked !== true ||
      binding.duplicate_of || binding.session_id !== blocked.session_id ||
      binding.payment_stage !== stage || !["deposit", "final", "full"].includes(stage)) return blocked;
  const matches = sessions.filter(row => text(row.fields?.session_id) === binding.session_id);
  if (matches.length !== 1) return blocked;
  const {id, fields:s} = matches[0];
  const sole = (values, target) => Boolean(target) && ids(values).length === 1 && ids(values)[0] === target;
  if (id !== binding.session_record_id || !sole(proof.session || proof.Session, id) ||
      !sole(proof.Client || proof.client, binding.client_record_id) ||
      !sole(s.Client, binding.client_record_id) || blocked.client_record_id !== binding.client_record_id ||
      !ids(s["MMD — Payment Proofs"]).includes(blocked.proof_record_id))
    return block(blocked, "payment_context_mismatch");
  if (["cancelled", "canceled", "rejected", "void"].includes(text(s["Session Status"] || s.status).toLowerCase()))
    return block(blocked, "session_cancelled");
  return {
    ...blocked, receipt_job_linked: true, receipt_purpose: receiptPurpose(stage),
    model_name: text(s.model_name), job_type: text(s.job_type), job_date: text(s.job_date),
    start_time: text(s.start_time),
  };
}

export async function enrichPaymentReviewContext(items, proofs, { list, paymentsTable, sessionsTable, collectCustomerEvidence }) {
  let payments, sessions;
  try {
    payments = await exactRows(list, paymentsTable, "Payment Reference", items.map(item => item.payment_ref));
    sessions = await exactRows(list, sessionsTable, "session_id", [
      ...payments.map(row => text(row.fields?.session_id)),
      ...items.filter(item => item.session_binding?.bound).map(item => item.session_id),
    ]);
  } catch {
    return items.map(item => {
      const blocked = block(item, "review_context_unavailable");
      collectCustomerEvidence?.(blocked, proofs.find(row => row.id === item.proof_record_id)?.fields || {});
      return blocked;
    });
  }
  return items.map(item => {
    const matches = payments.filter(row => text(row.fields?.["Payment Reference"] || row.fields?.payment_ref) === item.payment_ref);
    if (matches.length !== 1) {
      const proof = proofs.find(row => row.id === item.proof_record_id)?.fields || {};
      const blocked = matches.length ? block(item, "canonical_payment_ambiguous")
        : boundJobDisplay(block(item, "canonical_payment_context_missing"), proof, sessions);
      collectCustomerEvidence?.(blocked, proof);
      return blocked;
    }
    const payment = matches[0], p = payment.fields || {};
    const proof = proofs.find(row => row.id === item.proof_record_id)?.fields || {};
    const linkedPayments = ids(proof.payment || proof.Payment);
    if (linkedPayments.length > 1 || (linkedPayments.length === 1 && linkedPayments[0] !== payment.id)) {
      const blocked = block(item, "payment_context_mismatch");
      collectCustomerEvidence?.(blocked, proof);
      return blocked;
    }
    const stage = text(p.payment_stage || p.payment_type).toLowerCase();
    const sessionId = text(p.session_id);
    const sessionMatches = sessions.filter(row => text(row.fields?.session_id) === sessionId);
    const session = sessionMatches.length === 1 ? sessionMatches[0] : null;
    const s = session?.fields || {};
    const linkedSessions = ids(proof.session || proof.Session);
    const clientIds = [...new Set([...ids(proof.client || proof.Client), ...ids(p.Client), ...ids(s.Client)])];
    const expected = amount(p.amount_thb ?? p.Amount);
    const serviceTotal = amount(s.amount_thb ?? s.Amount ?? s["Amount"]);
    const evidenceAmount = amount(item.evidence_amount_thb);
    const depositStandard = stage === "deposit" ? jobDepositStandard(serviceTotal, s.note, s.notes) : null;
    const minimumDeposit = depositStandard?.minimum_thb ?? null;
    const depositPercent = stage === "deposit" && serviceTotal !== null && evidenceAmount !== null
      ? Number(((evidenceAmount / serviceTotal) * 100).toFixed(2))
      : null;
    const depositShortfall = minimumDeposit !== null && evidenceAmount !== null && evidenceAmount < minimumDeposit
      ? minimumDeposit - evidenceAmount
      : 0;
    const depositReviewState = stage !== "deposit" || evidenceAmount === null || serviceTotal === null
      ? null
      : evidenceAmount > serviceTotal
        ? "over_service_total"
        : evidenceAmount >= serviceTotal
          ? "full_amount_received"
          : evidenceAmount < minimumDeposit
            ? "under_standard_owner_review"
            : "standard_met";
    const reviewFlags = [];
    const issues = [];
    if (clientIds.length > 1) issues.push("canonical_client_link_ambiguous");
    if (!stage) issues.push("canonical_payment_stage_missing");
    if (expected === null) issues.push("canonical_payment_amount_missing");
    if (stage === "deposit") {
      if (serviceTotal === null) issues.push("canonical_service_amount_missing");
      if (expected !== null && evidenceAmount !== null && Math.abs(expected - evidenceAmount) > 0.009) reviewFlags.push("deposit_amount_differs_from_intent");
      if (depositReviewState === "under_standard_owner_review") reviewFlags.push("deposit_under_standard");
      if (depositReviewState === "full_amount_received") reviewFlags.push("deposit_full_amount_received");
      if (depositReviewState === "over_service_total") issues.push("deposit_exceeds_service_total");
    } else if (expected !== null && evidenceAmount !== null && Math.abs(expected - evidenceAmount) > 0.009) {
      issues.push("payment_amount_mismatch");
    }
    if (serviceStages.has(stage) && !session) issues.push("canonical_session_context_missing");
    if (linkedSessions.length > 1 || (session && linkedSessions.length === 1 && linkedSessions[0] !== session.id)) issues.push("payment_context_mismatch");
    const status = text(p["Payment Status"] || p.status).toLowerCase();
    const notes = p.Notes || p.notes || p.fldjsZIKoJPawlb2u;
    const webOrder = webMembershipOrder(sessionId);
    const webBill = stage === "membership" && webOrder && isWebMembershipNote(webOrder, notes) ? webOrder : null;
    // MY MMD writes the plan into its own bill too, but no name or email to show.
    const appBill = stage === "membership" && !webBill && /^source=line_liff;/.test(String(notes ?? "")) ? receiptPurpose(stage, sessionId, notes) : "";
    const settlementRecovery = ["paid", "verified", "approved"].includes(status);
    if (["cancelled", "canceled", "rejected", "void", "failed", "refunded"].includes(status)) issues.push("payment_not_pending");
    if (["cancelled", "canceled", "rejected", "void"].includes(text(s["Session Status"] || s.status).toLowerCase())) issues.push("session_cancelled");
    const result = {
      ...item,
      customer_name: item.customer_name || text(s.client_name),
      client_record_id: clientIds.length === 1 ? clientIds[0] : null,
      customer_aliases: [...new Set([item.customer_name, text(s.client_name)].filter(Boolean))],
      model_record_id: ids(s["Canonical Model"]).length === 1 ? ids(s["Canonical Model"])[0] : null,
      model_name: text(s.model_name),
      receipt_purpose: receiptPurpose(stage, sessionId, notes),
      ...(webBill ? { membership_bill: webBill.audience, claimed_customer: webMembershipClaimedName(sessionId, notes),
        ...(item.paid_at ? {} : { paid_at: webMembershipPaidDay(p["Created At"] || payment.createdTime, item.created_at) || null }) } : {}),
      ...(["signup", "renewal"].includes(appBill) ? { app_membership_bill: appBill } : {}),
      receipt_job_linked: Boolean(session),
      job_type: text(s.job_type),
      job_date: text(s.job_date),
      start_time: text(s.start_time),
      end_time: text(s.end_time),
      location_name: text(s.location_name),
      session_id: sessionId,
      payment_stage: stage,
      expected_amount_thb: expected,
      service_total_thb: serviceTotal,
      deposit_standard_percent: depositStandard?.percent ?? null,
      deposit_standard_minimum_thb: minimumDeposit,
      deposit_received_percent: depositPercent,
      deposit_shortfall_thb: depositShortfall,
      deposit_review_state: depositReviewState,
      owner_attention_required: reviewFlags.length > 0,
      review_flags: reviewFlags,
      payment_status: status,
      settlement_recovery: settlementRecovery,
      package_code: text(p.package_code),
      context_loaded: true,
    };
    const reviewed = issues.reduce((row, issue) => block(row, issue), result);
    collectCustomerEvidence?.(reviewed, proof, p);
    return reviewed;
  });
}

function block(item, issue) {
  return { ...item, context_loaded: true, can_approve: false, review_lane: "needs_enrichment", context_issues: [...new Set([...(item.context_issues || []), issue])] };
}
