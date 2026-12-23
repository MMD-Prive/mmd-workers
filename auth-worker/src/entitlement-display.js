// Standard, Premium, Elite or MMD Member shown to the customer when member_packages does not know the
// current term. That table is looked up by email and approval does not write it,
// so a paid member could hold verified rights and still see "checking".
// Off unless ENTITLEMENT_TIER_DISPLAY_ENABLED="true". Display only: access still
// comes from the entitlement itself.
import { projectMemberWorlds, serializeMemberWorlds } from "../../shared/member-worlds.mjs";

const TIERS = { private_premium: ["premium", "Premium", "sigil"], private_standard: ["standard", "Standard", "sigil"], elite: ["elite", "Elite", "public"], public_member: ["mmd_member", "MMD Member", "public"] };
// A private level the customer can still use comes before a Public one; an ended one does not.
const PRIVATE = ["private_premium", "private_standard"], PUBLIC = ["elite", "public_member"];
const ORDER = [["active", PRIVATE], ["grace", PRIVATE], ["active", PUBLIC], ["grace", PUBLIC], ["expired", PRIVATE], ["expired", PUBLIC]];
// Elite rights usually carry the public_member capability, with their own package name.
const levelOf = item => item?.capability === "public_member" && !["", "mmd_member"].includes(item.package_code || "") ? item.package_code : item?.capability;
const STATE = { active: "active", expiring_soon: "active", grace: "grace", expired: "expired" };
const PROTECTED = new Set(["vip", "svip", "black_card"]);
const bangkokDate = time => new Date(time + 7 * 3600000).toISOString().slice(0, 10);

export function entitlementTerm(snapshot) {
  if (snapshot?.source_status !== "verified" || snapshot.member_blocked !== false || !Array.isArray(snapshot.entitlements)) return null;
  if (snapshot.entitlements.some(item => PROTECTED.has(item?.capability) || ["blocked", "revoked"].includes(item?.lifecycle))) return null;
  for (const [state, capabilities] of ORDER) for (const capability of capabilities) {
    const [code, tier, world] = TIERS[capability];
    const rows = snapshot.entitlements.filter(item => levelOf(item) === capability);
    if (!rows.some(item => STATE[item.lifecycle] === state)) continue;
    // A renewal bought early is a second row that starts when the first one ends.
    const terms = rows.filter(item => STATE[item.lifecycle] === state || item.lifecycle === "pending")
      .map(item => [Date.parse(item.start_at), Date.parse(item.expire_at)]);
    if (terms.some(([start, end]) => !Number.isFinite(start) || !(end > start))) return null;
    terms.sort((a, b) => a[0] - b[0]);
    let [start, end] = terms[0];
    for (const [from, to] of terms.slice(1)) if (from <= end) end = Math.max(end, to);
    return { code, tier, world, status: state, start_date: bangkokDate(start), end_date: bangkokDate(end) };
  }
  return null;
}

export function applyEntitlementTier(env, profile, snapshot) {
  if (String(env?.ENTITLEMENT_TIER_DISPLAY_ENABLED || "").toLowerCase() !== "true" || !profile) return;
  const term = entitlementTerm(snapshot);
  const packages = profile.customer_360?.packages;
  if (!term || !packages) return;
  const unknown = !packages.package_history?.length && profile.tier === "Member";
  const outdated = profile.tier === term.tier && (profile.membership_expires_at || "") < term.end_date;
  if (!unknown && !outdated) return;
  const shown = { tier: term.tier, membership_status: term.status, membership_start: term.start_date, membership_expires_at: term.end_date };
  Object.assign(profile, shown);
  if (profile.customer_360.member) Object.assign(profile.customer_360.member, shown);
  const row = { code: term.code, customer_safe_name: term.tier, tier: term.tier, status: term.status, start_date: term.start_date, end_date: term.end_date, duration_days: null };
  Object.assign(packages, { status: "verified", current_package: term.status === "expired" ? null : row, ...(unknown ? { package_history: [row] } : {}) });
  const worlds = projectMemberWorlds([row], { status: "verified" });
  profile.customer_360.membership_worlds = { ...serializeMemberWorlds(profile.customer_360.membership_worlds), [term.world]: worlds[term.world] };
}
