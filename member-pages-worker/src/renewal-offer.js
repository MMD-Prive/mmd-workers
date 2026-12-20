import { currentPrivateMembershipPromotion, privateRenewalBaseYears, privateRenewalTiming, privateRenewalPriceEligible } from "../../shared/membership-promotion-policy.mjs";
import { readMemberHistoryPreload } from "./member-history-preload.js";

// Public renewal only. The caller must supply the verified, eligible service
// total for the selected scope, never a signup price or a client-side amount.
const PUBLIC_RATES = Object.freeze({
  mmd_member: Object.freeze({ threshold: 5000, regular: 590, special: 490, years: 1 }),
  elite: Object.freeze({ threshold: 20000, regular: 4490, special: 3990, years: 2 }),
  red_card: Object.freeze({ threshold: 50000, regular: 10499, special: 9499, years: 1 }),
});

export function publicRenewalPriceForSpend(packageCode, preload, memberId, verifiedSpendThb) {
  if (!Object.hasOwn(PUBLIC_RATES, packageCode)) return null;
  const p = preload?.available === true && preload.projection;
  if (!p || !memberId || p.member_id !== memberId || p.identity?.member_linked !== true ||
      p.identity.member_match_count !== 1 || !["ready", "contact_enrichment_pending"].includes(p.identity.state) ||
      p.history_backfill_status !== "reconciled" || count(p.completed_service_count) === null ||
      !["unresolved_history_reviews", "unqueued_legacy_history_count", "private_history_candidate_count",
        "amount_anomaly_count", "missing_or_unverified_amount_count"].every(k => p[k] === 0) ||
      !Number.isFinite(verifiedSpendThb) || verifiedSpendThb < 0 || verifiedSpendThb > Number.MAX_SAFE_INTEGER ||
      (verifiedSpendThb > 0 && !p.completed_service_count)) return null;
  const rate = PUBLIC_RATES[packageCode];
  const special = verifiedSpendThb >= rate.threshold;
  return { package_code: packageCode, amount_thb: special ? rate.special : rate.regular,
    membership_years: rate.years, service_spend_365_thb: verifiedSpendThb,
    price_rule: `public_${packageCode}_renewal_${special ? "special" : "regular"}` };
}

const PACKAGE_POLICY = Object.freeze({
  standard: Object.freeze({
    label: "Standard",
    years: privateRenewalBaseYears("standard"),
    base_amount_thb: 1000,
    base_price_rule: "private_standard_renewal",
  }),
  premium: Object.freeze({
    label: "Premium",
    years: privateRenewalBaseYears("premium"),
    base_amount_thb: 2500,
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
  standard: Object.freeze({ min_spend_thb: 10000, signup_amount_thb: 1199, signup_years: 1 }),
  premium: Object.freeze({ min_spend_thb: 20000, signup_amount_thb: 2999, signup_years: 2 }),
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
  const complete = projection.history_backfill_status === "reconciled"
    && count(projection.completed_service_count) > 0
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
  if (!privateRenewalPriceEligible(timing)) return {status:"review_required",reason:"renewal_expired_over_90_days_review_required"};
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

  return {status:"ready", ...renewalPriceForSpend(packageCode, spend.service_spend_365_thb), ...spend, ...term, price_rule:timing.active ? `active_advance_${packageCode}` : `expired_within_90_days_${packageCode}`, history_status:"verified", discount_verified:true,
    // Provisional bonus at quote time; payment writer re-evaluates canonical paid_at.
    promotion:currentPrivateMembershipPromotion({package_code:packageCode,paid_at:now.toISOString(),action:"renewal",existing_member:true,prior_expire_at:session.member_profile.membership_expires_at}),
    promotion_requires_verified_payment:true};
}

function canonicalLineId(value) {
  const lineId = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(lineId) ? lineId : "";
}
