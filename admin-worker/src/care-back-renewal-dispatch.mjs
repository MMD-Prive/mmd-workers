// Private service RPC. Never submit a client-supplied plan, member or expiry.
// A lost response is a separate review case. Never retry a payment to fix it.
export async function dispatchCareBackRenewal(service, approval, payload, audit) {
  const term = payload?.membership_write_through;
  if (!service || approval?.payment_stage !== 'membership' || term?.action !== 'renewal' ||
      term.package_code !== 'premium' || term.membership_term !== '1_year_plus_1_year') return {};
  const review = { care_back_premium90: 'review' };
  if (!audit?.ok || !audit.event_id || !approval.payment_ref ||
      payload.ok !== true || payload.manual_membership_review_required || term.manual_reconciliation_required ||
      term.status !== 'materialized' || term.capability !== 'private_premium' ||
      (payload.payment_ref && payload.payment_ref !== approval.payment_ref)) return review;
  // A duplicate settlement must not retroactively enroll an older payment.
  if (payload.duplicate || term.duplicate) return review;
  try {
    const result = await service.settleRenewal({
      eventId: audit.event_id, paymentRef: approval.payment_ref,
    });
    if (['applied','already_applied'].includes(result?.status)) return { care_back_premium90: result.status };
  } catch { /* Preserve successful payment and surface pending reconciliation. */ }
  return review;
}
