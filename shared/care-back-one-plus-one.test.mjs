import test from "node:test";
import assert from "node:assert/strict";
import { guardOnePlusOne, withheldRule } from "./care-back-one-plus-one.mjs";

const promotion = { code: "reconfirmed_care_back_private_premium_2026", bonus_years: 1 };
const PAID = "2026-12-24T05:00:00.000Z";
const row = fields => ({ fields: { package_code: "premium", start_at: "2025-01-01T00:00:00Z", ...fields } });
const signup = (fields = {}) => row({ start_at: "2026-10-05T00:00:00Z", notes: "Official payment write-through; action=signup; amount=2999", ...fields });
const check = (rows, extra = {}) => guardOnePlusOne(promotion, { paid_at: PAID, rows, ...extra }).withheld;

test("a member from before 30 September without an earlier 1+1 keeps the bonus", () => {
  assert.equal(check([row()]), "");
  assert.equal(guardOnePlusOne(promotion, { paid_at: PAID, rows: [row()] }).promotion, promotion);
});

test("any earlier 1+1 withholds the bonus, whichever way it was recorded", () => {
  for (const had of [
    { membership_term: "1_year_plus_1_year" },
    { membership_expiry_rule: "1_year_from_current_expiry_plus_october_prepaid_premium_2026" },
    { notes: "action=renewal; promotion=reconfirmed_care_back_private_premium_2026" },
    { campaign_code: "6-years-care-back", extension_months: 12, benefit_applied_at: "2026-09-01" },
  ]) assert.equal(check([row(), row(had)]), "already_received", JSON.stringify(had));
});

test("a revoked or reversed 1+1 does not count, nor does a withheld one", () => {
  assert.equal(check([row(), row({ membership_term: "1_year_plus_1_year", access_status: "revoked" })]), "");
  assert.equal(check([row(), row({ membership_term: "1_year_plus_1_year", benefit_reversed_at: "2026-10-01" })]), "");
  assert.equal(check([row(), row({ membership_term: "1_year", membership_expiry_rule: "1_year_from_current_expiry" + withheldRule("already_received") })]), "");
});

test("a member who joined on or after 30 September does not get it", () => {
  assert.equal(check([signup()]), "joined_from_30_sep_2026");
  assert.equal(check([signup({ notes: "" })], { date_joined: "2026-10-05" }), "joined_from_30_sep_2026");
  assert.equal(check([signup({ start_at: "2026-09-29T17:00:00Z" })]), "joined_from_30_sep_2026");
  assert.equal(check([signup({ start_at: "2026-09-29T16:59:59Z" })]), "");
});

test("an unclear joining date changes nothing", () => {
  assert.equal(check([]), "");
  assert.equal(check([], { date_joined: "2026-11-01" }), "");
  assert.equal(check([signup({ notes: "" })]), "");
  assert.equal(check([signup({ start_at: "" })]), "");
  assert.equal(check([signup()], { date_joined: "2026-08-01" }), "");
  assert.equal(check([signup(), row()]), "");
  assert.equal(check([signup({ notes: "action=renewal" })], { date_joined: "2026-10-05" }), "");
});

test("payments before 3 December and owner-scheduled promotions are untouched", () => {
  const rows = [row({ membership_term: "1_year_plus_1_year" })];
  assert.equal(guardOnePlusOne(promotion, { paid_at: "2026-12-02T16:59:59.999Z", rows }).withheld, "");
  assert.equal(guardOnePlusOne(promotion, { paid_at: "2026-12-02T17:00:00.000Z", rows }).withheld, "already_received");
  const own = { code: "promo_new_year", bonus_years: 1 };
  assert.deepEqual(guardOnePlusOne(own, { paid_at: PAID, rows }), { promotion: own, withheld: "" });
  assert.deepEqual(guardOnePlusOne(null, { paid_at: PAID, rows }), { promotion: null, withheld: "" });
});
