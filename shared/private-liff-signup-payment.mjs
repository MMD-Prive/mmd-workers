// Identify the server-stamped Private LIFF signup payment, not a payment by
// price alone. The UUID and note format match the legacy issuance path.
export function isLiffSignupSessionId(sessionId) {
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(sessionId || ""));
}

export function isPrivateLiffSignupPayment({ sessionId, stage, packageCode, notes }) {
  return stage === "membership"
    && (packageCode === "standard" || packageCode === "premium")
    && isLiffSignupSessionId(sessionId)
    && /^source=line_liff;intent=signup;requested_stage=membership(?:;|$)/.test(String(notes || ""));
}

export function hasLegacyLiffSignupRenewalAmount(packageCode, amount) {
  return (packageCode === "standard" && amount === 1000)
    || (packageCode === "premium" && amount === 2500);
}
