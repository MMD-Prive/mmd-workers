// Makes two renewal quotes payable. Off by default.
//   LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT = "below_threshold"
//       spend proven short: signup price and term (owner rule 2026-12-17)
//                                      = "below_threshold_and_no_history"
//       same rule; the old name is kept so a deployed setting still works.
// To be confirmed by the owner: history fully checked and empty is proven zero spend,
// so it is below the threshold and pays the signup price, not the renewal price.
// History that is missing, stale or still under review stays pending: unknown is never zero.
// Only the renewal card uses this. renewal-offer.js stays identical to the
// copy pinned in scripts/liff-2027-production-rc/renewal-spend-overlay.
import { privateRenewalTiming } from "../../shared/membership-promotion-policy.mjs";
import { readMemberHistoryPreload } from "./member-history-preload.js";
import { PRIVATE_RENEWAL_POLICY } from "./renewal-offer.js";

const MODES = new Set(["below_threshold", "below_threshold_and_no_history"]);

export async function payableRenewalOffer(env, session, offer, now = new Date()) {
  const mode = String(env?.LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT || "").trim().toLowerCase();
  if (!MODES.has(mode)) return offer;
  if (offer?.status === "signup_terms") {
    // Owner rule 2026-12-23: the bonus on the signup price is for new signups only.
    return { ...offer, status: "ready", signup_terms: true, amount_thb: offer.applicable_price_thb, promotion: null,
      price_rule: `signup_terms_${offer.package_code}` };
  }
  if (offer?.status !== "pending_verification") return offer;

  const policy = PRIVATE_RENEWAL_POLICY[offer.package_code];
  const expiry = session.member_profile?.membership_expires_at;
  const timing = privateRenewalTiming(expiry, now);
  const preload = await readMemberHistoryPreload(env, session.line_user_id, { now }).catch(() => null);
  if (!policy || !timing?.expiry_known || !checkedWithNoHistory(preload, session.member_id)) return offer;
  return { ...offer, status: "ready", signup_terms: true, eligibility: "below_threshold", service_spend_365_thb: 0,
    history_status: "verified", discount_verified: false, amount_thb: policy.signup_amount_thb,
    membership_years: policy.signup_years, promotion: null, membership_start_at: timing.start_at,
    price_rule: `signup_terms_${offer.package_code}` };
}

// One known member, every source reconciled, and nothing found or left to review.
function checkedWithNoHistory(preload, memberId) {
  const projection = preload?.available === true ? preload.projection : null;
  const identity = projection?.identity || {};
  return Boolean(projection) && identity.member_linked === true && identity.member_match_count === 1
    && ["ready", "contact_enrichment_pending"].includes(identity.state)
    && Boolean(memberId) && projection.member_id === memberId
    && projection.history_backfill_status === "reconciled"
    && ["completed_service_count", "eligible_service_spend_365d_thb", "unresolved_history_reviews",
      "unqueued_legacy_history_count", "private_history_candidate_count", "amount_anomaly_count",
      "missing_or_unverified_amount_count"].every(key => projection[key] === 0);
}
