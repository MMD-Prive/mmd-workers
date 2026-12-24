// Owner offer, Dec 2026: new Premium 2,999 = 2 years + 180 days, new Standard 1,199 = 1 year + 180 days.
import assert from "node:assert/strict";
import test from "node:test";
import { currentPrivateMembershipPromotion as promo } from "../shared/membership-promotion-policy.mjs";
import { resolveWriteThroughPlan } from "./reviewed-membership-write-through.js";

const MEMBER = { id: "recMember12345678", fields: { member_id: "MMD-001", "Contact Email": "member@example.com" } };
const PACKAGES = {
  standard: { code: "standard", is_active: true, duration_days: 365, price: 1199, renew_price: 1000 },
  premium: { code: "premium", is_active: true, duration_days: 730, price: 2999, renew_price: 2500 },
};
const held = (packageCode, expireAt) => ({ id: "recEnt00000000001", fields: { entitlement_id: "ent-1", member: [MEMBER.id],
  member_id: "MMD-001", member_email: "member@example.com", member_status: "active", member_lifecycle_status: "active", access_status: "active",
  capability: `private_${packageCode}`, entitlement_level: `private_${packageCode}`, package_code: packageCode,
  start_at: "2025-01-01T00:00:00.000Z", expire_at: expireAt, source_ref: "existing:ent-1" } });

function plan(packageCode, amount, paidAt, entitlements = []) {
  const env = { AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP: { async fetch(request) {
    const table = decodeURIComponent(new URL(request.url).pathname.split("/")[3]);
    if (/package|tblg2z8dENx75yHka/i.test(table)) return Response.json({ records: [{ id: "recPackage0000001", fields: PACKAGES[packageCode] }] });
    if (/entitlement|tblNImdF9PKAxhXGi/i.test(table)) return Response.json({ records: entitlements });
    return Response.json({ records: [MEMBER] });
  } } };
  return resolveWriteThroughPlan(env, { payment_ref: "PAY-XMAS", amount_thb: amount, member_email: "member@example.com",
    package_code: packageCode, payment_stage: "membership" }, { paid_at: paidAt });
}

test("new Premium signup is two years plus 180 days", async () => {
  const p = await plan("premium", 2999, "2026-12-24T05:00:00.000Z");
  assert.equal(p.status, "ready");
  assert.equal(p.action, "signup");
  assert.equal(p.proposed_expire_at, "2029-06-22T05:00:00.000Z"); // 24 Dec 2028 + 180 days
  assert.equal(p.membership_term, "2_years_plus_180_days");
  assert.equal(p.membership_expiry_rule, "2_years_from_verified_payment_plus_care_back_xmas_premium_signup_2026");
});

test("new Standard signup stays one year plus 180 days", async () => {
  const p = await plan("standard", 1199, "2026-12-24T05:00:00.000Z");
  assert.equal(p.status, "ready");
  assert.equal(p.proposed_expire_at, "2028-06-21T05:00:00.000Z"); // 24 Dec 2027 + 180 days
  assert.equal(p.promotion.code, "care_back_first_standard_december_2026");
});

test("the offer follows Bangkok payment time at both ends", async () => {
  const term = async paidAt => { const p = await plan("premium", 2999, paidAt); return [p.status, p.membership_term]; };
  assert.deepEqual(await term("2026-12-22T16:59:59.999Z"), ["ready", "2_years_plus_90_days"]);
  assert.deepEqual(await term("2026-12-22T17:00:00.000Z"), ["ready", "2_years_plus_180_days"]);
  assert.deepEqual(await term("2026-12-31T16:59:59.999Z"), ["ready", "2_years_plus_180_days"]);
  assert.deepEqual(await term("2026-12-31T17:00:00.000Z"), ["ready", "2_years"]);
});

test("existing Premium renewal gets 1+1 and 90 days and does not receive the signup offer", async () => {
  const p = await plan("premium", 2500, "2026-12-24T05:00:00.000Z", [held("premium", "2027-02-01T00:00:00.000Z")]);
  assert.equal(p.status, "ready");
  assert.equal(p.action, "renewal");
  assert.equal(p.membership_term, "1_year_plus_1_year");
  assert.equal(p.proposed_expire_at, "2029-05-02T00:00:00.000Z");
});

test("known existing members never get the new-signup promotion code", () => {
  for (const prior_expire_at of ["2027-02-01T00:00:00Z", "2026-11-24T00:00:00Z", ""]) for (const action of ["signup", "renewal"])
    assert.notEqual(promo({ package_code: "premium", paid_at: "2026-12-24T05:00:00Z", action, existing_member: true, prior_expire_at })?.code,
      "care_back_xmas_premium_signup_2026");
});
