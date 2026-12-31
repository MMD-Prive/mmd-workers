import { paidCandidateSnapshot } from "./auth-worker/src/paid-term-scope.mjs";
export const cases = {
  active: { membership:{level:"private_standard",lifecycle:"active",expire_at:"2028-01-01"}, points:{status:"verified",active_points:100}, service_history:{status:"verified",dates:["2026-01-12","2025-08-12"]} },
  expired: { membership:{level:"private_standard",lifecycle:"expired",expire_at:"2026-09-01"}, points:{status:"verified",active_points:50}, service_history:{status:"verified",dates:["2025-08-12"]} },
  prospect: { customer_status:"prospect", service_history:{status:"verified",dates:[]} },
};
export const fixtures = Object.keys(cases);

// Synthetic replica of the legacy manual term. No LINE identifier or member data.
export const temporaryTerm = Object.freeze({
  source:"manual", package_code:"premium", capability:"private_premium",
  access_status:"active", member_lifecycle_status:"active",
  start_at:"2026-12-01T23:00:50.567Z", expire_at:"2026-12-02T01:00:50.567Z"
});
const linkedFixtures = Object.freeze({
  "qa-private-line-second-fixture": [{ package_code: "premium", expire_at: "2028-01-01" }],
  "qa-private-flush-standard-fixture": [{ package_code: "standard", expire_at: "2028-01-01" }],
  "QA-P08": [temporaryTerm],
});

export function linkedMyStatusFixture(fixtureId) {
  if (!Object.hasOwn(linkedFixtures, fixtureId)) return null;
  const paid = paidCandidateSnapshot({entitlements:linkedFixtures[fixtureId]});
  const term = paid?.entitlements.length === 1 && paid.entitlements[0];
  if (!term || !["premium","standard"].includes(term.package_code)) return {status:"review"};
  return {fixtureId, package:term.package_code === "premium" ? "Premium" : "Standard", expireAt:term.expire_at};
}
export function fixture(name) {
  if (!Object.hasOwn(cases,name)) return null;
  return {ok:true, authority:"my_mmd_entitlement_resolver_v1", identity_status:"resolved", ...cases[name]};
}
