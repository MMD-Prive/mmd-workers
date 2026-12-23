// The package a LIFF signup record was paid for. MMD Member payments carry it in
// their server-made session id; requested_package only ever holds Standard or
// Premium, and may still name one the customer looked at before choosing MMD Member.
export function liffPaidPackage(fields = {}) {
  return /^publicmem_mmd_member_[a-f0-9]{24}$/.test(String(fields.payment_intent_session_id || "").trim())
    ? "mmd_member" : fields.requested_package;
}
