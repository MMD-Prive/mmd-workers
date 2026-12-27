// Makes two renewal quotes payable. Off by default.
//   LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT = "below_threshold"
//       spend proven short: signup price and term (owner rule 2026-12-17)
//                                      = "below_threshold_and_no_history"
//       also: history fully checked and empty: renewal price, 1 year (proposed; needs the owner to confirm)
// History that is missing, stale or still under review stays pending: unknown is never zero.
// Only the renewal card uses this. renewal-offer.js stays identical to the
// copy pinned in scripts/liff-2027-production-rc/renewal-spend-overlay.
import { currentPrivateMembershipPromotion, privateRenewalTiming } from "../../shared/membership-promotion-policy.mjs";
import { readMemberHistoryPreload } from "./member-history-preload.js";
import { renewalPriceForSpend } from "./renewal-offer.js";

const NO_HISTORY_MODE = "below_threshold_and_no_history";

export async function payableRenewalOffer(env, session, offer, now = new Date()) {
  const mode = String(env?.LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT || "").trim().toLowerCase();
  if (!["below_threshold", NO_HISTORY_MODE].includes(mode)) return offer;
  if (offer?.status === "signup_terms") {
    // Owner rule 2026-12-23: the bonus on the signup price is for new signups only.
    return { ...offer, status: "ready", signup_terms: true, amount_thb: offer.applicable_price_thb, promotion: null,
      price_rule: `signup_terms_${offer.package_code}` };
  }
  if (mode !== NO_HISTORY_MODE || offer?.status !== "pending_verification") return offer;

  const price = renewalPriceForSpend(offer.package_code, 0);
  const expiry = session.member_profile?.membership_expires_at;
  const timing = privateRenewalTiming(expiry, now);
  const preload = await readMemberHistoryPreload(env, session.line_user_id, { now }).catch(() => null);
  if (!price || !timing?.expiry_known || !checkedWithNoHistory(preload, session.member_id)) return offer;
  return { ...offer, ...price, status: "ready", reason: "renewal_no_service_history", eligibility: "no_history",
    price_rule: `no_history_${offer.package_code}`, membership_start_at: timing.start_at,
    promotion: currentPrivateMembershipPromotion({ package_code: offer.package_code, paid_at: now.toISOString(),
      action: "renewal", existing_member: true, prior_expire_at: expiry }) };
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
