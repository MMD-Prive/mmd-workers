// Test-only projection from admin-worker/src/payment-review-runtime.js @ f8e030f0.
function canonicalPackageCode(value) {
  const raw = safeCode(value).replace(/-/g, "_");
  if (!raw) return "";
  if (raw === "guest7" || raw === "guest_7" || raw.includes("guest7")) return "guest7";
  if (raw === "mmd_member" || raw === "member_690" || raw === "membership" || raw === "public_member") return "mmd_member";
  if (raw === "elite" || raw === "elite_membership") return "elite";
  if (raw === "red_card" || raw === "redcard" || raw.includes("red_card") || raw.includes("redcard")) return "red_card";
  if (raw === "blackcard" || raw === "black_card" || raw.includes("black_card") || raw.includes("blackcard")) return "blackcard";
  if (raw.includes("premium")) return "premium";
  if (raw.includes("standard") || raw.includes("lite")) return "standard";
  return "";
}

function safeMembershipWriteThrough(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return {
    status: safeCode(value.status),
    reason: safeCode(value.reason),
    action: safeCode(value.action),
    package_code: canonicalPackageCode(value.package_code) || safeCode(value.package_code),
    capability: safeCode(value.capability),
    current_expire_at: isoOrText(value.current_expire_at) || null,
    start_at: isoOrText(value.start_at) || null,
    expire_at: isoOrText(value.expire_at) || null,
    membership_term: safeCode(value.membership_term),
    membership_expiry_rule: safeCode(value.membership_expiry_rule),
    confidence: confidenceOrNull(value.confidence),
    duplicate: value.duplicate === true,
    manual_reconciliation_required: value.manual_reconciliation_required === true,
  };
}

function confidenceOrNull(value) {
  if (value == null || clean(value) === "") return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

function isoOrText(value) {
  const raw = safeText(value, 100);
  if (!raw) return "";
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : raw;
}

function safeCode(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9_:\-.]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 160);
}

function safeText(value, max = 500) {
  return String(value ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
}

function clean(value) {
  return String(value ?? "").trim();
}
export {safeMembershipWriteThrough};
