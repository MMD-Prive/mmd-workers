const CUSTOMER_TIERS = ["public_member", "elite", "red_card", "standard", "premium", "vip_black_card", "svip"];
const CONTACT_KINDS = ["email", "phone"];

// Server-only discovery policy. Never project this field or a deny reason to clients.
export const DISCOVERY_POLICY_FIELD = "customer_discovery_policy_json";
const MEMBER_REF = /^[a-f0-9]{64}$/;
const SESSION_COOKIE = "__Host-mmd_liff_session";
const DISCOVERY_COOKIE = "__Secure-mmd_discovery_session";

export function visibilityRequirements(records) {
  const result = { tiers:false, points:false, contacts:false };
  for (const record of records) {
    try {
      const policy = JSON.parse(record?.fields?.[DISCOVERY_POLICY_FIELD] || "{}");
      result.tiers ||= Boolean(policy.customer_tiers?.length);
      result.points ||= policy.minimum_earned_points != null;
      result.contacts ||= Boolean(policy.blocked_contacts?.length);
    } catch { /* Malformed policies are denied at evaluation. */ }
  }
  return result;
}

export function customerDiscoveryAllowed(fields = {}, viewer = "") {
  const viewerRef = typeof viewer === "string" ? viewer : viewer?.memberRef;
  const raw = fields[DISCOVERY_POLICY_FIELD];
  if (raw === undefined || raw === null || raw === "") return true;
  let policy;
  try { policy = typeof raw === "string" && raw.length <= 64000 ? JSON.parse(raw) : null; } catch { return false; }
  if (!policy || policy.schema_version !== "model_customer_discovery_v1"
    || typeof policy.require_verified_customer !== "boolean"
    || !Array.isArray(policy.blocked_member_refs) || policy.blocked_member_refs.length > 500
    || policy.blocked_member_refs.some(ref => typeof ref !== "string" || !MEMBER_REF.test(ref))) return false;
  // A restricted Model cannot be rediscovered simply by signing out.
  if ((policy.require_verified_customer || policy.blocked_member_refs.length) && !MEMBER_REF.test(viewerRef)) return false;
  if (policy.blocked_member_refs.includes(viewerRef)) return false;
  const { customer_tiers:tiers = [], minimum_earned_points:minimum = null, blocked_contacts:contacts = [] } = policy;
  if (!Array.isArray(tiers) || !tiers.every(tier => CUSTOMER_TIERS.includes(tier))
    || minimum !== null && (!Number.isSafeInteger(minimum) || minimum < 0)
    || !Array.isArray(contacts) || contacts.length > 100
    || !contacts.every(item => CONTACT_KINDS.includes(item?.kind) && MEMBER_REF.test(item.ref))) return false;
  if (contacts.some(item => !Array.isArray(viewer?.contactRefs?.[item.kind]) || viewer.contactRefs[item.kind].includes(item.ref))) return false;
  if (tiers.length && !tiers.some(tier => viewer?.tiers?.includes(tier))) return false;
  return minimum === null || Number.isSafeInteger(viewer?.earnedPoints) && viewer.earnedPoints >= minimum;
}

