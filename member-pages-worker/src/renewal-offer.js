import { membershipMinSpend, membershipPrice } from "./membership-promotions-client.js";
import { currentPrivateMembershipPromotion, privateRenewalBaseYears, privateRenewalTiming, privateRenewalPriceEligible } from "../../shared/membership-promotion-policy.mjs";
import { readCurrentPromotions } from "./membership-promotions-client.js";
import { readMemberHistoryPreload } from "./member-history-preload.js";

const PACKAGE_POLICY = Object.freeze({
  standard: Object.freeze({
    label: "Standard",
    years: privateRenewalBaseYears("standard"),
    get base_amount_thb() { return membershipPrice("renewal", "standard", 1000); },
    base_price_rule: "private_standard_renewal",
  }),
  premium: Object.freeze({
    label: "Premium",
    years: privateRenewalBaseYears("premium"),
    get base_amount_thb() { return membershipPrice("renewal", "premium", 2500); },
    base_price_rule: "private_premium_renewal",
  }),
});

export function canonicalRenewalPackageFromTier(value) {
  const tier = String(value || "").trim().toLowerCase();
  if (tier === "standard") return "standard";
  if (tier === "premium") return "premium";
  return "";
}

// Owner approved 2026-12-17: the renewal price needs this much verified service
// spend (not membership fees) in the last 365 days. Below it, signup terms apply.
export const PRIVATE_RENEWAL_POLICY = Object.freeze({
  standard: Object.freeze({ get min_spend_thb() { return membershipMinSpend("standard", 10000); }, get signup_amount_thb() { return membershipPrice("signup", "standard", 1199); }, signup_years: 1 }),
  premium: Object.freeze({ get min_spend_thb() { return membershipMinSpend("premium", 20000); }, get signup_amount_thb() { return membershipPrice("signup", "premium", 2999); }, signup_years: 2 }),
});

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

// Unknown is never zero. Reaching the threshold is proven by the confirmed
// events alone; falling short is only proven when the history is complete.
export function evaluateRenewalSpend(packageCode, preload, { memberId = "" } = {}) {
  const rule = PRIVATE_RENEWAL_POLICY[packageCode];
  const unverified = { eligibility: "unverified", service_spend_365_thb: null };
  const projection = preload?.available === true ? preload.projection : null;
  if (!rule || !projection) return unverified;
  const identity = projection.identity || {};
  if (identity.member_linked !== true || identity.member_match_count !== 1
    || !["ready", "contact_enrichment_pending"].includes(identity.state)
    || (memberId && projection.member_id !== memberId)) return unverified;
  const spend = projection.eligible_service_spend_365d_thb;
  if (typeof spend !== "number" || !Number.isFinite(spend) || spend < 0
    || projection.history_backfill_status === "blocked") return unverified;
  if (spend >= rule.min_spend_thb) return { eligibility: "eligible", service_spend_365_thb: spend };
  const completed = count(projection.completed_service_count);
  // To be confirmed by the owner: a fully checked history with no services is proven
  // zero spend, so it is below the threshold and pays the signup price.
  const complete = projection.history_backfill_status === "reconciled"
    && completed !== null && (completed > 0 || spend === 0)
    && ["unresolved_history_reviews", "unqueued_legacy_history_count", "private_history_candidate_count",
      "amount_anomaly_count", "missing_or_unverified_amount_count"].every(key => count(projection[key]) === 0);
  return complete ? { eligibility: "below_threshold", service_spend_365_thb: spend } : unverified;
}

export function renewalPriceForSpend(packageCode, spendThb) {
  const code = String(packageCode || "").trim().toLowerCase();
  const policy = PACKAGE_POLICY[code];
  if (!policy) return null;
  const spend = Number(spendThb);
  const verifiedSpend = Number.isFinite(spend) && spend > 0 ? Math.round((spend + Number.EPSILON) * 100) / 100 : 0;
  return {
    package_code: code,
    package_label: policy.label,
    amount_thb: policy.base_amount_thb,
    service_spend_365_thb: verifiedSpend,
    price_rule: policy.base_price_rule,
    membership_years: policy.years,
  };
}

export async function resolveCanonicalRenewalOffer(env = {}, session = {}, now = new Date()) {
  if (String(session?.liff_intent || "").trim().toLowerCase() !== "renew" || session?.member_exists !== true) {
    return { status: "not_applicable", reason: "renewal_member_session_required" };
  }

  const packageCode = canonicalRenewalPackageFromTier(session?.member_profile?.tier);
  if (!packageCode) return { status: "review_required", reason: "renewal_current_package_not_supported" };
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(
    String(session?.member_profile?.membership_status || "").trim().toLowerCase())) {
    return { status: "review_required", reason: "membership_review" };
  }
  const timing = privateRenewalTiming(session?.member_profile?.membership_expires_at, now);
  if (!timing?.expiry_known) return {status:"review_required",reason:"canonical_expiry_required"};
  // Owner decision 2026-10-27: active advance / expired within 90 days only.
  if (!privateRenewalPriceEligible(timing)) return {status:"review_required",classification:"new_signup",reason:"renewal_expired_over_90_days_review_required"};
  const term = {membership_years:PACKAGE_POLICY[packageCode].years, membership_start_at:timing.start_at};

  const lineUserId = canonicalLineId(session?.line_user_id);
  if (!lineUserId) return { status: "review_required", reason: "renewal_line_identity_required" };

  const preload = await readMemberHistoryPreload(env, lineUserId, { now }).catch(() => null);
  const spend = evaluateRenewalSpend(packageCode, preload, { memberId: session.member_id });
  const current = { package_code: packageCode, package_label: PACKAGE_POLICY[packageCode].label };
  if (spend.eligibility === "unverified") {
    return { status: "pending_verification", reason: "renewal_service_spend_unverified", ...current, ...spend };
  }
  if (spend.eligibility === "below_threshold") {
    const rule = PRIVATE_RENEWAL_POLICY[packageCode];
    // Deliberately no amount_thb: nothing may turn this quote into a renewal intent.
    return { status: "signup_terms", reason: "renewal_service_spend_below_threshold", ...current, ...spend,
      applicable_price_thb: rule.signup_amount_thb, membership_years: rule.signup_years,
      membership_start_at: timing.start_at,
      promotion: currentPrivateMembershipPromotion({ package_code: packageCode, paid_at: now.toISOString(), action: "signup",
        existing_member: true, prior_expire_at: session.member_profile.membership_expires_at }) };
  }

  const promotions = await readCurrentPromotions(env);
  return {status:"ready", ...renewalPriceForSpend(packageCode, spend.service_spend_365_thb), ...spend, ...term, price_rule:timing.active ? `active_advance_${packageCode}` : `expired_within_90_days_${packageCode}`, history_status:"verified", discount_verified:true,
    // Provisional bonus at quote time; payment writer re-evaluates canonical paid_at.
    promotion:promotions && currentPrivateMembershipPromotion({promotions,package_code:packageCode,paid_at:now.toISOString(),action:"renewal",existing_member:true,prior_expire_at:session.member_profile.membership_expires_at}),
    promotion_requires_verified_payment:true};
}

function canonicalLineId(value) {
  const lineId = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(lineId) ? lineId : "";
}
