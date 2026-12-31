// Points-based model visibility for the member app, carried over from the
// Production build (member-pages-worker 06d56875) on 2027-01-01.
//
// Owner decision 2027-01-01: keep these visibility levels, but they never
// set, extend or revoke membership. Membership expiry stays on the membership
// calendar (fixed-tier-expiry.js); the six-month VIP window is not used.
//
// Production thresholds, unchanged (score = confirmed MMD Points + bonus):
export const MATCHING_LEVELS = Object.freeze([
  Object.freeze([5000, "Priority Matching"]),
  Object.freeze([2500, "EMs Matching"]),
  Object.freeze([1200, "GWs Matching"]),
  Object.freeze([500, "Expanded"]),
  Object.freeze([0, "Basic"]),
]);
// An active verified VIP starts at the GWs level, as in Production.
export const VIP_MATCHING_BONUS = 1200;

function activeVerified(membership) {
  return membership?.levelVerified === true && membership.lifecycle === "active"
    && membership.displayOnly !== true && membership.access !== "restricted";
}

// Returns null when points are not confirmed: unknown is never shown as Basic.
export function matchingVisibility(confirmedPoints, membership) {
  if (!Number.isSafeInteger(confirmedPoints) || confirmedPoints < 0) return null;
  const active = activeVerified(membership);
  // SVIP stays an owner decision (The Chamber); it is never scored here.
  if (active && membership.level === "svip") return { visibility: null, review: "owner" };
  const bonus = active && membership.level === "vip" ? VIP_MATCHING_BONUS : 0;
  const score = confirmedPoints + bonus;
  if (!Number.isSafeInteger(score)) return null;
  if (active && membership.level === "black_card") {
    return { earnedPoints: confirmedPoints, bonus: 0, score, visibility: "Full" };
  }
  const level = MATCHING_LEVELS.find(([min]) => score >= min)[1];
  return { earnedPoints: confirmedPoints, bonus, score, visibility: level };
}
