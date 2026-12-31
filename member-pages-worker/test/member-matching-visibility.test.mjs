import test from "node:test";
import assert from "node:assert/strict";
import { matchingVisibility, MATCHING_LEVELS, VIP_MATCHING_BONUS } from "../src/member-matching-visibility.js";
import { patchLifetimePointsPayload } from "../src/my-mmd-lifetime-points.js";

const member = (level, extra = {}) => ({ level, levelVerified: true, lifecycle: "active", displayOnly: false, access: "checking", ...extra });

test("Production thresholds are kept: 500 Expanded, 1,200 GWs, 2,500 EMs, 5,000 Priority", () => {
  assert.deepEqual(MATCHING_LEVELS.map(([min, name]) => [min, name]), [
    [5000, "Priority Matching"], [2500, "EMs Matching"], [1200, "GWs Matching"], [500, "Expanded"], [0, "Basic"],
  ]);
  const at = n => matchingVisibility(n, member("premium")).visibility;
  assert.equal(at(0), "Basic"); assert.equal(at(499), "Basic"); assert.equal(at(500), "Expanded");
  assert.equal(at(1199), "Expanded"); assert.equal(at(1200), "GWs Matching");
  assert.equal(at(2500), "EMs Matching"); assert.equal(at(5000), "Priority Matching");
});

test("unknown or unconfirmed points are never shown as Basic", () => {
  for (const points of [null, undefined, -1, 1.5, "1200", Number.NaN]) assert.equal(matchingVisibility(points, member("premium")), null);
});

test("an active verified VIP gets the 1,200 bonus; an unverified, expired or display-only VIP does not", () => {
  assert.deepEqual(matchingVisibility(300, member("vip")), { earnedPoints: 300, bonus: VIP_MATCHING_BONUS, score: 1500, visibility: "GWs Matching" });
  for (const m of [member("vip", { levelVerified: false }), member("vip", { lifecycle: "expired" }), member("vip", { displayOnly: true }), member("vip", { access: "restricted" })]) {
    assert.equal(matchingVisibility(300, m).bonus, 0);
  }
});

test("Black Card sees everything; SVIP stays an owner decision and is not scored", () => {
  assert.equal(matchingVisibility(0, member("black_card")).visibility, "Full");
  assert.deepEqual(matchingVisibility(9000, member("svip")), { visibility: null, review: "owner" });
});

test("visibility never touches membership expiry", () => {
  const m = member("vip", { expiresAt: "2028-07-31" });
  const out = matchingVisibility(100, m);
  assert.equal("expiresAt" in out, false);
  assert.equal(m.expiresAt, "2028-07-31");
});

test("dashboard visibility follows the patched lifetime balance and clears while points are pending", () => {
  const payload = { membership: member("premium"), points: { confirmedBalance: 100 }, matching: { visibility: "Basic" } };
  const resolved = patchLifetimePointsPayload("/api/member/app/dashboard", payload, {
    confirmedBalance: 2600, earnedTotal: 2600, redeemedTotal: 0, recordsCount: 3, sourceVerified: true,
  });
  assert.equal(resolved.points.confirmedBalance, 2600);
  assert.equal(resolved.matching.visibility, "EMs Matching");
  const pending = patchLifetimePointsPayload("/api/member/app/dashboard", payload, { pointsRecoveryPending: true });
  assert.equal(pending.matching, null);
});
