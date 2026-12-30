// Renewal quote for MMD Member, Elite and Red Card. Off unless LIFF_PUBLIC_RENEWAL_ENABLED="true".
// The level and expiry come from the entitlements that approval extends, not from the level
// shown on the profile. renewal-offer.js stays Private only.
import { readEntitlementSnapshot } from "../../auth-worker/src/my-mmd-runtime-index.js";
import { privateRenewalPriceEligible, privateRenewalTiming } from "../../shared/membership-promotion-policy.mjs";
import { PUBLIC_RENEWALS } from "../../shared/public-renewal.mjs";
import { membershipMinSpend, membershipPrice } from "./membership-promotions-client.js";
import { readMemberHistoryPreload } from "./member-history-preload.js";

const token = value => String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
const review = reason => ({ status: "review_required", reason });
// The names payments-worker accepts as history of the same package.
const NAMES = { mmd_member: "mmd_member", member_690: "mmd_member", elite: "elite", elite_membership: "elite", red_card: "red_card", redcard: "red_card" };
const PRIVATE_SIDE = new Set(["private_standard", "private_premium", "vip", "svip", "black_card"]);
const LEVELS = Object.keys(PUBLIC_RENEWALS);

// null: this customer has no Public level to renew, so the existing Private quote decides.
export async function resolvePublicRenewalOffer(env, session, now = new Date(), { readEntitlement = readEntitlementSnapshot } = {}) {
  if (token(env?.LIFF_PUBLIC_RENEWAL_ENABLED) !== "true" || session?.member_exists !== true) return null;
  const profile = session.member_profile || {};
  if (["standard", "premium", "vip", "svip", "black_card"].includes(token(profile.tier))) return null;
  if (!/^U[0-9a-f]{32}$/i.test(session.line_user_id || "") || !session.member_id) return null;
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(token(profile.membership_status))) return review("membership_review");

  const snapshot = await readEntitlement(env, { line_user_id: session.line_user_id });
  if (snapshot?.source_status !== "verified" || snapshot.member_blocked !== false || !Array.isArray(snapshot.entitlements)) return review("canonical_entitlement_unavailable");
  const rows = snapshot.entitlements;
  if (rows.some(row => ["blocked", "revoked"].includes(row.lifecycle))) return review("membership_review");
  if (rows.some(row => PRIVATE_SIDE.has(row.capability) && row.lifecycle !== "expired")) return null;
  const current = currentLevel(rows, now);
  if (!current) return null;
  if (!current.expires_at) return review("canonical_expiry_required");
  const timing = privateRenewalTiming(current.expires_at, now);
  if (!privateRenewalPriceEligible(timing)) return review("renewal_expired_over_90_days_review_required");

  const rule = PUBLIC_RENEWALS[current.package_code];
  const offer = { package_code: current.package_code, package_label: rule.label, current_expires_at: current.expires_at };
  const preload = await readMemberHistoryPreload(env, session.line_user_id, { now }).catch(() => null);
  const spend = verifiedPublicSpend(preload, session.member_id);
  if (spend === null) return { ...offer, status: "pending_verification", reason: "renewal_service_spend_unverified", eligibility: "unverified", service_spend_365_thb: null };
  const special = spend >= membershipMinSpend(current.package_code, rule.min_spend_thb);
  return { ...offer, status: "ready", public_renewal: true, 
    amount_thb: special ? membershipPrice("renewal_special", current.package_code, rule.special_thb) : membershipPrice("renewal", current.package_code, rule.regular_thb),
    price_rule: `public_${current.package_code}_renewal_${special ? "special" : "regular"}`,
    eligibility: special ? "eligible" : "regular_price", service_spend_365_thb: spend,
    membership_years: rule.years, membership_days: rule.days, membership_start_at: timing.start_at, promotion: null };
}

// The highest level still running, otherwise the one that ended last.
function currentLevel(rows, now) {
  const levels = LEVELS.flatMap(package_code => {
    const own = rows.filter(row => NAMES[token(row.package_code)] === package_code);
    const ends = own.map(row => Date.parse(row.expire_at));
    return own.length ? [{ package_code, end: ends.every(Number.isFinite) ? Math.max(...ends) : NaN }] : [];
  });
  const running = levels.filter(level => !(level.end <= now.getTime())).at(-1);
  const last = running || levels.toSorted((a, b) => a.end - b.end).at(-1);
  return last && { package_code: last.package_code, expires_at: Number.isFinite(last.end) ? new Date(last.end).toISOString() : "" };
}

// null when anything is missing or still under review: an unknown amount is never zero.
export function verifiedPublicSpend(preload, memberId) {
  const projection = preload?.available === true ? preload.projection : null, identity = projection?.identity || {};
  const spend = projection?.eligible_service_spend_365d_thb;
  const complete = Boolean(memberId) && projection?.member_id === memberId
    && identity.member_linked === true && identity.member_match_count === 1
    && ["ready", "contact_enrichment_pending"].includes(identity.state)
    && projection.history_backfill_status === "reconciled"
    && ["unresolved_history_reviews", "unqueued_legacy_history_count", "private_history_candidate_count",
      "amount_anomaly_count", "missing_or_unverified_amount_count"].every(key => projection[key] === 0);
  return complete && typeof spend === "number" && Number.isFinite(spend) && spend >= 0 ? spend : null;
}
