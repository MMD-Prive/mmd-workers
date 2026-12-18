/**
 * Link from a job to the Partner's My Partner dashboard.
 * Partner jobs are coordinated through the Partner (the model is reached via
 * them), so the team needs one stable place to open the job for that Partner.
 * The URL carries only the session id: no token, no signed link. The Partner
 * signs in with LINE on /partner/dashboard.
 */
export const PARTNER_SOURCE_SNAPSHOT_FIELD = "fldxyZ7S3tjF8chGR";
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;

/**
 * Returns { name } for a Partner job. Two snapshot shapes exist in Airtable:
 * the owner source selection (source_kind = "partner") and the canonical
 * agreement capture ({ partner_record_id, ... } with no source_kind), which
 * overwrites it. A "direct" source is never a Partner job.
 */
export function partnerSourceFromSnapshot(raw) {
  let snap = raw;
  if (typeof raw === "string") {
    try { snap = JSON.parse(raw); } catch { return null; }
  }
  if (!snap || typeof snap !== "object" || snap.source_kind === "direct") return null;
  const hasPartnerRecord = /^rec[A-Za-z0-9]{14}$/.test(String(snap.partner_record_id ?? ""));
  if (snap.source_kind !== "partner" && !hasPartnerRecord) return null;
  const name = typeof snap.partner_name === "string" ? snap.partner_name.trim().slice(0, 80) : "";
  return { name: name || "Partner" };
}

export function partnerDashboardUrl(sessionId) {
  const id = String(sessionId ?? "").trim();
  if (!SESSION_ID.test(id)) return null;
  return `https://www.mmdbkk.com/partner/dashboard?session_id=${encodeURIComponent(id)}`;
}

/** { name, dashboard_url } for a Partner job, otherwise null. */
export function partnerJobLink(snapshotRaw, sessionId) {
  const source = partnerSourceFromSnapshot(snapshotRaw);
  const url = source ? partnerDashboardUrl(sessionId) : null;
  return source && url ? { name: source.name, dashboard_url: url } : null;
}
