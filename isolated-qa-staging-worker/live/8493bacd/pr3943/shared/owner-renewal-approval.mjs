// Owner-issued renewal payment link for one member the owner reviewed, for example a member
// whose membership expired more than 90 days ago. The approval lives in the promotions
// document and is tied to the one payment session it created (`ownerrenew_<approval id>`).
// Approval checks read it again and fail closed when it is superseded or does not match.
export const OWNER_RENEWAL_PREFIX = "ownerrenew_";
const ID_RE = /^ra_[a-f0-9]{12}$/;

export const ownerRenewalSessionId = id => OWNER_RENEWAL_PREFIX + id;

export function ownerRenewalApprovalId(sessionId) {
  const value = String(sessionId == null ? "" : sessionId).trim();
  if (!value.startsWith(OWNER_RENEWAL_PREFIX)) return "";
  const id = value.slice(OWNER_RENEWAL_PREFIX.length);
  return ID_RE.test(id) ? id : "";
}

export const isOwnerRenewalSession = sessionId => Boolean(ownerRenewalApprovalId(sessionId));

export function validOwnerApproval(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  return ID_RE.test(String(row.id || ""))
    && typeof row.member_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(row.member_id)
    && /^U[0-9a-f]{32}$/i.test(String(row.line_user_id || ""))
    && ["standard", "premium"].includes(row.package_code)
    && Number.isSafeInteger(row.amount_thb) && row.amount_thb >= 100 && row.amount_thb <= 50000
    && row.session_id === ownerRenewalSessionId(row.id)
    && typeof row.issued_at === "string" && Number.isFinite(Date.parse(row.issued_at));
}

// The one active approval for this payment session, and only when every supplied fact matches.
export function activeOwnerApproval(doc, { sessionId = "", memberId = "", lineUserId = "", packageCode = "", amountThb = null } = {}) {
  const id = ownerRenewalApprovalId(sessionId);
  if (!id) return null;
  const row = (doc?.renewal_approvals || []).find(item => item?.id === id && !item.superseded_at);
  if (!validOwnerApproval(row) || row.session_id !== String(sessionId || "").trim()) return null;
  if (packageCode && row.package_code !== String(packageCode || "").trim().toLowerCase()) return null;
  if (amountThb != null && Number(amountThb) !== row.amount_thb) return null;
  if (memberId && row.member_id !== String(memberId || "").trim()) return null;
  if (lineUserId && row.line_user_id.toLowerCase() !== String(lineUserId || "").trim().toLowerCase()) return null;
  return row;
}

// Pure: appends a new approval and supersedes earlier active ones for the same member and
// package. The caller still creates the payment session and checks the saved document.
export function withOwnerApproval(doc, approval) {
  if (!validOwnerApproval(approval) || approval.superseded_at) throw new Error("owner_renewal_approval_invalid");
  const now = approval.issued_at;
  const rows = (doc.renewal_approvals || []).map(item =>
    item?.member_id === approval.member_id && item?.package_code === approval.package_code && !item.superseded_at
      ? { ...item, superseded_at: now, superseded_by: approval.id } : item);
  return { ...doc, renewal_approvals: [...rows, approval] };
}
