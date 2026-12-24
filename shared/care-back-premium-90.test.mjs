import test from "node:test";
import assert from "node:assert/strict";
import { addPremium90, careBackPromotion, hadPremium90 } from "./care-back-premium-90.mjs";
import { applyMembershipPromotion } from "./membership-promotion-policy.mjs";

const PAID = "2026-12-24T05:00:00.000Z", OLD = "2026-12-31T00:00:00.000Z";
const row = fields => ({ fields: { package_code: "premium", start_at: "2025-01-01T00:00:00Z", ...fields } });
const renewal = (extra = {}) => ({ package_code: "premium", action: "renewal", existing_member: true, prior_expire_at: OLD, paid_at: PAID, ...extra });
const signup = (extra = {}) => ({ package_code: "premium", action: "signup", existing_member: false, paid_at: PAID, ...extra });
const days = promotion => promotion?.bonus_days || 0;

test("a Premium renewal gets 1+1 and 90 days, counted after the extra year", () => {
  const { promotion } = careBackPromotion(renewal(), { rows: [row()] });
  assert.deepEqual([promotion.bonus_years, promotion.bonus_days], [1, 90]);
  assert.equal(applyMembershipPromotion("2027-12-31T00:00:00.000Z", promotion).toISOString().slice(0, 10), "2029-03-31");
});

test("a member who already had 1+1 still gets the 90 days once", () => {
  const had = row({ membership_term: "1_year_plus_1_year" });
  const { promotion, withheld } = careBackPromotion(renewal(), { rows: [had] });
  assert.equal(withheld, "already_received");
  assert.deepEqual([promotion.code, promotion.bonus_years, promotion.bonus_days], ["care_back_premium_90_2026", 0, 90]);
  const again = careBackPromotion(renewal(), { rows: [had, row({ membership_expiry_rule: "1_year_from_current_expiry_plus_" + promotion.code })] });
  assert.equal(again.promotion, null);
});

test("an earlier grant counts however it was recorded, unless it was revoked", () => {
  assert.equal(hadPremium90([row({ notes: "promotion=x_plus_care_back_premium_90_2026" })]), true);
  assert.equal(hadPremium90([row({ notes: "CARE BACK +90 วัน" })]), true);
  assert.equal(hadPremium90([row({ notes: "premium90 applied" })]), true);
  assert.equal(hadPremium90([row({ notes: "CARE BACK +90 วัน", access_status: "revoked" })]), false);
  assert.equal(hadPremium90([row({ notes: "Premium 2 years; amount=2999" })]), false);
});

test("only payments from 27 November through 31 December 2026 in Bangkok qualify", () => {
  for (const [paid_at, expected] of [["2026-11-26T16:59:59.999Z", 0], ["2026-11-26T17:00:00.000Z", 90], ["2026-12-31T16:59:59.999Z", 90], ["2026-12-31T17:00:00.000Z", 0], ["", 0]])
    assert.equal(days(careBackPromotion(renewal({ paid_at }), { rows: [row()] }).promotion), expected, paid_at);
});

test("a signup before X'MAS gets two years and 90 days; an X'MAS signup keeps its 180 days only", () => {
  const early = careBackPromotion(signup({ paid_at: "2026-12-10T05:00:00.000Z" })).promotion;
  assert.equal(early.total_years, undefined);
  assert.equal(applyMembershipPromotion("2028-12-10T05:00:00.000Z", early).toISOString().slice(0, 10), "2029-03-10");
  assert.equal(days(careBackPromotion(signup()).promotion), 180);
});

test("a renewal at the signup price keeps the plain term", () => {
  assert.equal(careBackPromotion(renewal(), { rows: [row()], signup_terms: true }).promotion, null);
});

test("Standard and a period the owner scheduled are untouched", () => {
  assert.equal(careBackPromotion(renewal({ package_code: "standard" }), { rows: [row()] }).promotion.bonus_days, 180);
  const item = { id: "pr_0123456789ab", name: "Own", audience: "renewal", package_code: "premium", bonus: { unit: "none", amount: 0 }, starts_at: "2026-12-20T00:00:00.000Z", ends_at: "2026-12-30T00:00:00.000Z" };
  assert.equal(careBackPromotion(renewal({ promotions: [item] }), { rows: [row()] }).promotion, null);
  const own = { ...item, bonus: { unit: "months", amount: 3 } };
  assert.deepEqual([careBackPromotion(renewal({ promotions: [own] }), { rows: [row()] }).promotion].map(p => [p.bonus_months, p.bonus_days]), [[3, 0]]);
  assert.equal(addPremium90(null, { package_code: "standard", paid_at: PAID }), null);
});
