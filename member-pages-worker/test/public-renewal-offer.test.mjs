import test from "node:test";
import assert from "node:assert/strict";
import { resolvePublicRenewalOffer } from "../src/public-renewal-offer.js";
import { PUBLIC_RENEWALS } from "../../shared/public-renewal.mjs";
import { withSpend } from "./fixtures/renewal-spend.mjs";

const NOW = new Date("2026-12-24T05:00:00.000Z"), DAY = 86400000, LINE = "U1234567890abcdef1234567890abcdef";
const row = (package_code, days, extra = {}) => ({ package_code, capability: package_code === "red_card" ? "red_card" : "public_member",
  lifecycle: days > 0 ? "active" : "expired", expire_at: new Date(NOW.getTime() + days * DAY).toISOString(), ...extra });
const quote = (rows, { spend = {}, env = {}, session = {}, snapshot = {} } = {}) => resolvePublicRenewalOffer(
  withSpend({ LIFF_PUBLIC_RENEWAL_ENABLED: "true", ...env }, { member_id: "mem_1", ...spend }),
  { member_exists: true, member_id: "mem_1", line_user_id: LINE, member_profile: { tier: "Member", membership_status: "active" }, ...session }, NOW,
  { readEntitlement: async () => ({ source_status: "verified", member_blocked: false, entitlements: rows, ...snapshot }) });

for (const [code, regular, special, min, years, days] of [["mmd_member", 590, 490, 5000, 1], ["elite", 4490, 3990, 20000, 2], ["red_card", 10499, 9499, 50000, 1, 365]]) {
  test(`${code}: the special price starts exactly at ${min} THB of verified spend`, async () => {
    for (const [spent, amount, kind] of [[0, regular, "regular"], [min - 0.01, regular, "regular"], [min, special, "special"]]) {
      const offer = await quote([row(code, 20)], { spend: { eligible_service_spend_365d_thb: spent } });
      assert.equal(offer.status, "ready");
      assert.deepEqual([offer.package_code, offer.amount_thb, offer.price_rule, offer.membership_years, offer.membership_days, offer.promotion],
        [code, amount, `public_${code}_renewal_${kind}`, years, days, null]);
    }
    assert.equal(PUBLIC_RENEWALS[code].regular_thb, regular);
  });
}

test("the term continues from the old expiry, or from today within 90 days after it", async () => {
  assert.equal((await quote([row("elite", 20)])).membership_start_at, row("elite", 20).expire_at);
  assert.equal((await quote([row("elite", -90)])).membership_start_at, NOW.toISOString());
  const late = await quote([row("elite", -90.01)]);
  assert.deepEqual([late.status, late.reason, late.amount_thb], ["review_required", "renewal_expired_over_90_days_review_required", undefined]);
});

test("spend that is missing, under review or somebody else's gives no price", async () => {
  for (const spend of [{ unresolved_history_reviews: 1 }, { unqueued_legacy_history_count: 1 }, { private_history_candidate_count: 1 }, { amount_anomaly_count: 1 },
    { missing_or_unverified_amount_count: undefined }, { history_backfill_status: "partial" }, { member_id: "mem_2" }, { eligible_service_spend_365d_thb: null },
    { eligible_service_spend_365d_thb: "50000" }, { identity: { state: "ready", member_linked: true, member_match_count: 2 } }]) {
    const offer = await quote([row("red_card", 20)], { spend });
    assert.deepEqual([offer.status, offer.amount_thb], ["pending_verification", undefined], JSON.stringify(spend));
  }
});

test("Private customers and a switch that is off stay with the existing quote", async () => {
  const rows = [row("elite", 20)];
  assert.equal(await quote(rows, { env: { LIFF_PUBLIC_RENEWAL_ENABLED: "" } }), null);
  for (const tier of ["Standard", "Premium", "VIP", "SVIP", "Black Card"]) assert.equal(await quote(rows, { session: { member_profile: { tier } } }), null);
  assert.equal(await quote([...rows, row("premium", 5, { capability: "private_premium" })]), null);
  assert.equal(await quote([]), null);
  assert.equal((await quote([...rows, row("premium", -200, { capability: "private_premium" })])).status, "ready");
});

test("the highest level still running is renewed, otherwise the one that ended last", async () => {
  assert.equal((await quote([row("elite", 20), row("mmd_member", 300)])).package_code, "elite");
  assert.equal((await quote([row("red_card", -40), row("mmd_member", 30)])).package_code, "mmd_member");
  assert.equal((await quote([row("red_card", -80), row("mmd_member", -10)])).package_code, "mmd_member");
});

test("an unreadable, blocked or undated membership goes to a person", async () => {
  const rows = [row("elite", 20)];
  for (const snapshot of [{ source_status: "unavailable" }, { member_blocked: true }, { entitlements: [...rows, row("elite", 5, { lifecycle: "revoked" })] },
    { entitlements: [row("elite", 20, { expire_at: "" })] }]) assert.equal((await quote(rows, { snapshot })).status, "review_required");
  assert.equal((await quote(rows, { session: { member_profile: { tier: "Member", membership_status: "blocked" } } })).status, "review_required");
});
