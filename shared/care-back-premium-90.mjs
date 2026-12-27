// CARE BACK Premium +90 days, as announced at /promotion/6-years-care-back: a Premium signup or
// renewal paid from 27 Nov through 31 Dec 2026 (Bangkok), once per account. It is written with the
// paid term itself, so approving the same payment again can never add it twice.
//
// Not decided by the owner yet: whether these 90 days also go to a new X'MAS Premium signup, which
// gets +180, or to an existing member renewing at the signup price, for whom the owner allowed no
// signup bonus. Until then both keep their present term.
import { currentPrivateMembershipPromotion } from "./membership-promotion-policy.mjs";
import { managedPromotion } from "./membership-promotions.mjs";
import { guardOnePlusOne } from "./care-back-one-plus-one.mjs";

const CODE = "care_back_premium_90_2026", DAYS = 90;
const FROM_MS = Date.parse("2026-11-27T00:00:00+07:00"), BEFORE_MS = Date.parse("2027-01-01T00:00:00+07:00");
const HAD = /premium_?90|\+\s?90\s?(?:days|วัน)/i;

const text = value => String(value ?? "").trim();
const undone = f => [f.access_status, f.member_status, f.member_lifecycle_status].some(value => text(value).toLowerCase() === "revoked") || Boolean(f.benefit_reversed_at);

export const inPremium90Window = (packageCode, paidAt) => {
  const paid = Date.parse(text(paidAt));
  return packageCode === "premium" && paid >= FROM_MS && paid < BEFORE_MS;
};

export const hadPremium90 = (rows = []) => rows.map(row => row?.fields || {})
  .some(f => !undone(f) && [f.membership_expiry_rule, f.notes].some(value => HAD.test(text(value))));

// `promotion` is what the payment already earns. Adds the 90 days to it, or returns it unchanged.
export function addPremium90(promotion, { package_code = "", paid_at = "", rows = [], owner_scheduled = false } = {}) {
  if (owner_scheduled || !inPremium90Window(package_code, paid_at) || hadPremium90(rows)) return promotion;
  if (!promotion) return { code: CODE, bonus_days: DAYS, bonus_years: 0, label: "CARE BACK +90 days" };
  if (promotion.bonus_days) return promotion;
  // A signup's two years are the purchased term, so the 90 days are simply added to it.
  const { total_years, ...rest } = promotion;
  return { ...rest, bonus_days: DAYS, code: total_years ? CODE : `${promotion.code}_plus_${CODE}`, label: `${promotion.label} +90 days` };
}

// The whole CARE BACK decision for one Private payment: owner schedule or built-in rule, then the
// 1+1 conditions, then the 90 days. `payment` is the input of currentPrivateMembershipPromotion.
export function careBackPromotion(payment, { rows = [], date_joined = "", signup_terms = false } = {}) {
  if (signup_terms) return { promotion: null, withheld: "" };
  const guarded = guardOnePlusOne(currentPrivateMembershipPromotion(payment), { paid_at: payment.paid_at, rows, date_joined });
  if (guarded.withheld === "history_unverified") return guarded;
  const owner_scheduled = managedPromotion(payment.promotions, payment) !== undefined;
  return { ...guarded, promotion: addPremium90(guarded.promotion, { package_code: payment.package_code, paid_at: payment.paid_at, rows, owner_scheduled }) };
}
