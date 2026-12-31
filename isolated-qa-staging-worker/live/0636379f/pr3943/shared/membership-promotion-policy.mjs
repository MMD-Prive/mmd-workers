import { managedPromotion } from "./membership-promotions.mjs";

const CARE_BACK_START_AT = "2026-08-01T00:00:00+07:00";
const CARE_BACK_START_MS = Date.parse(CARE_BACK_START_AT);
// Announced deadline (customer-facing copy, `ends_before`) vs. the date payments are actually honored through.
// Historical payments keep the October rules. Owner decision 2026-11-01:
// the new public wave was extended through 3 Dec by the owner on Nov 30; existing-member bonuses are six
// calendar months, including both groups of expired members. Prices and base
// membership terms remain the responsibility of the calling payment policy.
const OCTOBER_PUBLIC_ENDS_BEFORE = "2026-11-01T00:00:00+07:00";
const NOVEMBER_START_AT = "2026-11-01T00:00:00+07:00";
const NOVEMBER_START_MS = Date.parse(NOVEMBER_START_AT);
// Owner reconfirmed tier-specific renewal bonuses on 4 Nov 2026. Apply only
// to payments from this explicit Bangkok boundary; older paid-time decisions
// and already-materialized entitlements retain their original terms.
export const RENEWAL_BONUS_RECONFIRMED_AT = "2026-11-04T16:00:00+07:00";
const RENEWAL_BONUS_RECONFIRMED_MS = Date.parse(RENEWAL_BONUS_RECONFIRMED_AT);
// Historical paid-time policy metadata remains pinned to the original wave.
const PROMO_PUBLIC_ENDS_BEFORE = "2026-12-01T00:00:00+07:00";
const PHASE2_PUBLIC_ENDS_BEFORE = "2026-12-04T00:00:00+07:00";
export const PROMO_HONORED_BEFORE = "2027-01-01T00:00:00+07:00";
const PROMO_HONORED_BEFORE_MS = Date.parse(PROMO_HONORED_BEFORE);

const DECEMBER_PHASE2_START_AT = "2026-12-03T00:00:00+07:00";
// Owner offer received 2026-12-23: a new Premium signup is 2 years + 180 days
// for payments through 31 Dec 2026 (PROMO_HONORED_BEFORE). The owner gave no
// start date; this one is the day the offer arrived. Earlier payments keep
// their original two-year term.
const XMAS_PREMIUM_SIGNUP_START_AT = "2026-12-23T00:00:00+07:00";

const PRIVATE_CARE_BACK = Object.freeze({
  standard: Object.freeze({
    code: "care_back_private_standard_2026",
    bonus_days: 180,
    bonus_years: 0,
    label: "CARE BACK +180 days",
  }),
  premium: Object.freeze({
    code: "care_back_private_premium_2026",
    bonus_days: 0,
    bonus_years: 1,
    label: "CARE BACK +1 year",
  }),
});

const NOVEMBER_RETURNING_CARE_BACK = Object.freeze({
  bonus_days: 0,
  bonus_years: 0,
  bonus_months: 6,
  label: "CARE BACK +6 months",
});

// Read-only presentation window, separate from paid-time eligibility below.
// Callers must opt into Phase 2 only after updating their customer copy.
// Existing October-only callers retain their cutoff; neither window gates settlement.
export function isPrivateCareBackAnnouncementVisible(at = new Date(), wave = "october") {
  const time = at instanceof Date ? at.getTime() : Date.parse(String(at || ""));
  const endsBefore = wave === "phase2" ? PHASE2_PUBLIC_ENDS_BEFORE
    : wave === "november" ? PROMO_PUBLIC_ENDS_BEFORE : OCTOBER_PUBLIC_ENDS_BEFORE;
  return Number.isFinite(time) && time >= CARE_BACK_START_MS
    && time < Date.parse(endsBefore);
}

export function isProtectedPrivateMembership(value) {
  return new Set(["vip", "svip", "blackcard", "black_card"]).has(token(value));
}

// Owner decision 2026-10-12: a Private renewal buys ONE year for both Standard and
// Premium; the applicable paid-time CARE BACK bonus adds on top. The 2-year
// Premium term is the SIGNUP package only, not the renewal base term.
const PRIVATE_RENEWAL_BASE_YEARS = Object.freeze({ standard: 1, premium: 1 });
export function privateRenewalBaseYears(packageCode) {
  return PRIVATE_RENEWAL_BASE_YEARS[token(packageCode)] || 0;
}

// Owner decision 2026-10-27: the existing renewal price is available through
// day 90 after expiry. Thailand has no DST; the exact expiry instant is kept.
export function privateRenewalPriceEligible(timing) {
  return timing?.expiry_known === true && (timing.active === true || timing.expired_within_90_days === true);
}

export function privateRenewalTiming(expireAtValue, renewalAtValue) {
  const renewalAt = new Date(renewalAtValue);
  const expiry = new Date(expireAtValue || "invalid");
  if (!Number.isFinite(renewalAt.getTime())) return null;
  const knownExpiry = Number.isFinite(expiry.getTime());
  const active = knownExpiry && expiry > renewalAt;
  const oneYearAfterExpiry = knownExpiry ? new Date(expiry) : null;
  if (oneYearAfterExpiry) addBangkokCalendarYears(oneYearAfterExpiry, 1);
  return {expiry_known:knownExpiry, active,
    expired_within_90_days:knownExpiry && !active && renewalAt.getTime() - expiry.getTime() <= 90 * 86400000,
    expired_less_than_one_year:knownExpiry && !active && renewalAt < oneYearAfterExpiry, expired_one_year_or_more:knownExpiry && !active && renewalAt >= oneYearAfterExpiry, start_at:(active ? expiry : renewalAt).toISOString(), expired_over_one_year:!!oneYearAfterExpiry && oneYearAfterExpiry < renewalAt};
}

// Payment time is canonical evidence; verification processing time is not eligibility.
export function currentPrivateMembershipPromotion({ package_code = "", paid_at = "", action = "", existing_member = false, prior_expire_at = "", promotions = [] } = {}) {
  const packageCode = token(package_code);
  // A promotion the owner scheduled replaces the built-in rule for its own dates only.
  const managed = managedPromotion(promotions, { package_code: packageCode, paid_at, action: token(action), existing_member });
  if (managed !== undefined) return managed;
  const paidMs = Date.parse(String(paid_at || ""));
  if (!Number.isFinite(paidMs) || paidMs < CARE_BACK_START_MS || paidMs >= PROMO_HONORED_BEFORE_MS) return null;
  if (token(action) === "signup" && existing_member === false) {
    // No total_years here: the signup package already sells two years, so the
    // days are added to that purchased term like any other bonus.
    if (packageCode === "premium" && paidMs >= Date.parse(XMAS_PREMIUM_SIGNUP_START_AT)) {
      return { code: "care_back_xmas_premium_signup_2026", bonus_days: 180, bonus_years: 0,
        label: "CARE BACK +180 days", starts_at: XMAS_PREMIUM_SIGNUP_START_AT, honored_before: PROMO_HONORED_BEFORE };
    }
    if (packageCode === "standard" && paidMs >= Date.parse(DECEMBER_PHASE2_START_AT)) {
      return { ...PRIVATE_CARE_BACK.standard, code: "care_back_first_standard_december_2026", starts_at: DECEMBER_PHASE2_START_AT };
    }
    return packageCode === "premium" ? { code:"private_premium_signup_total_two_years_2026", total_years:2, bonus_days:0, bonus_years:0, label:"Premium signup total 2 years", starts_at:CARE_BACK_START_AT } : null;
  }
  if (existing_member !== true) return null;
  const timing = privateRenewalTiming(prior_expire_at, paid_at);
  if (!timing?.expiry_known) return null;
  const actionCode = token(action);
  if (actionCode === "renewal" && paidMs >= RENEWAL_BONUS_RECONFIRMED_MS) {
    const policy = PRIVATE_CARE_BACK[packageCode];
    return policy ? { ...policy, code: `reconfirmed_${policy.code}`,
      starts_at: RENEWAL_BONUS_RECONFIRMED_AT,
      ends_before: OCTOBER_PUBLIC_ENDS_BEFORE,
      honored_before: PROMO_HONORED_BEFORE } : null;
  }
  if (paidMs >= NOVEMBER_START_MS) {
    // Returning signups require verified past membership and an expired term.
    // This selects only the bonus; it does not authorize a price, checkout,
    // membership write or a second signup while an existing term is active.
    if (actionCode !== "renewal" && !(actionCode === "signup" && !timing.active)) return null;
    return Object.hasOwn(PRIVATE_CARE_BACK, packageCode) ? {
      ...NOVEMBER_RETURNING_CARE_BACK,
      code: `november_returning_${packageCode}_2026`,
      starts_at: NOVEMBER_START_AT,
      ends_before: PROMO_PUBLIC_ENDS_BEFORE,
      honored_before: PROMO_HONORED_BEFORE,
    } : null;
  }
  if (actionCode !== "renewal" || timing.expired_one_year_or_more) return null;
  const policy = PRIVATE_CARE_BACK[packageCode];
  return policy ? {...policy, code:`october_prepaid_${packageCode}_2026`, starts_at:CARE_BACK_START_AT, ends_before:OCTOBER_PUBLIC_ENDS_BEFORE, honored_before:PROMO_HONORED_BEFORE} : null;
}

export function applyMembershipPromotion(expireAtValue, promotion, { start_at = "" } = {}) {
  const expireAt = new Date(expireAtValue);
  if (Number.isNaN(expireAt.getTime()) || !promotion) return null;
  if (promotion.total_years === 2) {
    const start = new Date(start_at);
    if (!Number.isFinite(start.getTime())) return null;
    addBangkokCalendarYears(start, 2);
    return start;
  }

  const bonusYears = Number(promotion.bonus_years || 0);
  if (Number.isInteger(bonusYears) && bonusYears > 0) addBangkokCalendarYears(expireAt, bonusYears);

  const bonusMonths = Number(promotion.bonus_months || 0);
  if (Number.isInteger(bonusMonths) && bonusMonths > 0) addBangkokCalendarMonths(expireAt, bonusMonths);

  const bonusDays = Number(promotion.bonus_days || 0);
  if (Number.isInteger(bonusDays) && bonusDays > 0) expireAt.setUTCDate(expireAt.getUTCDate() + bonusDays);
  return expireAt;
}

export function addBangkokCalendarMonths(date, months) {
  // Clamp in Bangkok's calendar, retaining the original local time of day.
  date.setTime(date.getTime() + 7 * 60 * 60 * 1000);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  date.setTime(date.getTime() - 7 * 60 * 60 * 1000);
  return date;
}

export function addBangkokCalendarYears(date, years) {
  // Thailand has no DST; shift to local calendar before leap-day clamping.
  date.setTime(date.getTime() + 7 * 60 * 60 * 1000);
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  date.setUTCMonth(month);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  date.setTime(date.getTime() - 7 * 60 * 60 * 1000);
  return date;
}

function token(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

