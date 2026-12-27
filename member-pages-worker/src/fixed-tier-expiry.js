// Membership calendar only. Never use the six-month VIP window to grant or revoke membership.
export const FIXED_TIER_EXPIRY_DATE = "2028-07-31";
export function fixedTierExpiry(membership, now = new Date()) {
  if (membership?.levelVerified !== true || !["vip","svip"].includes(membership.level) ||
      membership.status !== "active" || membership.displayOnly) return null;
  const raw = membership.renewalDueAt || membership.expiresAt || FIXED_TIER_EXPIRY_DATE;
  if (typeof raw !== "string" || !/^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(raw) ||
      !Number.isFinite(Date.parse(raw)) || !Number.isFinite(Date.parse(raw.slice(0,10))) ||
      new Date(raw.slice(0,10)).toISOString().slice(0,10) !== raw.slice(0,10)) {
    return { expiresAt: null, lifecycle: "checking" };
  }
  const expiresAt = raw.length === 10 ? raw : new Date(Date.parse(raw) + 7*3600000).toISOString().slice(0,10);
  const end = Date.parse(expiresAt + "T23:59:59.999+07:00");
  return { expiresAt, lifecycle: now.getTime() > end ? "expired" : "active" };
}
