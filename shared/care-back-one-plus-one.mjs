// Historical rule before the 27 Dec poster revision: joined before 30 Sep 2026 and has
// not had 1+1 before. The bonus is withheld only when the records prove a condition is not met;
// missing records change nothing. Announced for Phase 2, so earlier payments keep their terms.

const CODES = /(?:care_back_private|october_prepaid)_premium_2026/;
const ONE_PLUS_ONE_FROM_MS = Date.parse("2026-12-03T00:00:00+07:00");
const JOINED_BEFORE = "2026-09-30";
const JOINED_BEFORE_MS = Date.parse(JOINED_BEFORE + "T00:00:00+07:00");
const BUILT_IN = /^(?:reconfirmed_care_back_private|october_prepaid)_premium_2026$/;

const text = value => String(value ?? "").trim();
const time = value => value ? Date.parse(value) : NaN;
const undone = f => [f.access_status, f.member_status, f.member_lifecycle_status].some(value => text(value).toLowerCase() === "revoked") || Boolean(f.benefit_reversed_at);
const hadOnePlusOne = f => text(f.membership_term) === "1_year_plus_1_year"
  || CODES.test(text(f.membership_expiry_rule)) || CODES.test(text(f.notes))
  || f.campaign_code === "6-years-care-back" && Number(f.extension_months) === 12 && Boolean(f.benefit_applied_at);
const isRenewal = f => text(f.source) === "renewal" || /from_current_expiry/.test(text(f.membership_expiry_rule))
  || /action=renewal|web renewal/i.test(text(f.notes));
const isSignup = f => /action=signup/.test(text(f.notes));

// Apply the revised terms by Bangkok payment date, never by replay time.
export const POSTER_FROM_MS = Date.parse("2026-12-27T00:00:00+07:00");
const priorCareBack = f => hadOnePlusOne(f)
  || (/care[_-]back/i.test(text(f.campaign_code)) && !!f.benefit_applied_at)
  || /care_back_(?:private_standard|first_standard_december|premium_90|xmas_premium_signup)_2026|november_returning_(?:premium|standard)_2026|october_prepaid_standard_2026|premium_?90|\+\s?90\s?(?:days|วัน)/i.test(
    [f.membership_expiry_rule, f.notes].map(text).join(" "));

// "" = allowed. `rows` are the member's other entitlement records, of any package.
export function onePlusOneBlock(rows = [], dateJoined = "", paidAt = "") {
  const terms = (Array.isArray(rows) ? rows : []).map(row => row?.fields || {}).filter(f => !undone(f));
  if (terms.some(hadOnePlusOne)) return "already_received";
  if (time(paidAt) >= POSTER_FROM_MS) {
    if (!terms.length) return "history_unverified";
    return terms.some(priorCareBack) ? "already_received" : "";
  }
  const started = terms.map(f => time(f.start_at || f.start_date));
  // An older, undated or renewed term means the membership may be older than its records say.
  if (!terms.length || terms.some(isRenewal) || !started.every(at => at >= JOINED_BEFORE_MS)) return "";
  const joined = text(dateJoined).slice(0, 10);
  const joinedLate = /^\d{4}-\d{2}-\d{2}$/.test(joined) ? joined >= JOINED_BEFORE : terms.every(isSignup);
  return joinedLate ? "joined_from_30_sep_2026" : "";
}

export const isBuiltInOnePlusOne = (promotion, paidAt) => BUILT_IN.test(text(promotion?.code)) && time(paidAt) >= ONE_PLUS_ONE_FROM_MS;

// A promotion the owner scheduled has its own code and is never touched.
export function guardOnePlusOne(promotion, { paid_at = "", rows = [], date_joined = "" } = {}) {
  const withheld = isBuiltInOnePlusOne(promotion, paid_at) ? onePlusOneBlock(rows, date_joined, paid_at) : "";
  return withheld ? { promotion: null, withheld } : { promotion, withheld: "" };
}

// Kept in the saved term rule, so a one-year Premium renewal is not mistaken for an old one-year signup.
export const withheldRule = withheld => withheld ? `_without_1plus1_${withheld}` : "";
