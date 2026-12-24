// Promotions the owner schedules from the admin console. One private JSON document in the
// bucket that admin-worker and payments-worker already share; no new binding or table.
// A promotion only adds membership time; prices are a separate list below. The time a customer
// paid decides whether it applies, not the time somebody approves the slip.
export const PROMOTIONS_KEY = "membership-promotions/v1/current.json";
export const PROMOTIONS_SCHEMA = "mmd_membership_promotions_v1";
export const PROMOTION_LANES = Object.freeze({ audience: ["signup", "renewal"], package_code: ["standard", "premium"] });
// Prices in force before the owner changed anything, and which of them the owner may change.
export const BUILT_IN_PRICES = Object.freeze({
  signup: Object.freeze({ mmd_member: 690, standard: 1199, premium: 2999, elite: 4990, red_card: 11499 }),
  renewal: Object.freeze({ standard: 1000, premium: 2500, mmd_member: 590, elite: 4490, red_card: 10499 }),
  // Public renewal after enough service spend; also in public-renewal.mjs.
  renewal_special: Object.freeze({ mmd_member: 490, elite: 3990, red_card: 9499 }),
});
export const PRICE_AUDIENCES = Object.freeze(Object.keys(BUILT_IN_PRICES));
// Verified service spend in the last 365 days that earns the renewal price (Private) or the special
// renewal price (Public).
export const BUILT_IN_SPEND = Object.freeze({ standard: 10000, premium: 20000, mmd_member: 5000, elite: 20000, red_card: 50000 });
// Slips are matched to a package by amount, so one amount may only ever mean one thing.
const TAKEN_AMOUNTS = Object.freeze({ 499: "renewal:standard", 799: "renewal:standard", 999: "renewal:premium", 1999: "renewal:premium" });
const LIMITS = Object.freeze({ none: 0, days: 365, months: 12, years: 1 });
const MAX_ITEMS = 200, MAX_LOG = 300, DAY = 86400000, BANGKOK = 7 * 3600000;

export class PromotionError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const refuse = (ok, code, status) => { if (!ok) throw new PromotionError(code, status); };
const time = value => typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) ? Date.parse(value) : NaN;

function validItem(item) {
  return Boolean(item) && /^pr_[a-f0-9]{12}$/.test(item.id) && typeof item.name === "string" && item.name.length > 0
    && PROMOTION_LANES.audience.includes(item.audience) && PROMOTION_LANES.package_code.includes(item.package_code)
    && validBonus(item.bonus) && time(item.starts_at) < time(item.ends_at);
}
function validBonus(bonus) {
  if (!bonus || !Object.hasOwn(LIMITS, bonus.unit) || !Number.isInteger(bonus.amount)) return false;
  return bonus.unit === "none" ? bonus.amount === 0 : bonus.amount > 0 && bonus.amount <= LIMITS[bonus.unit];
}
const builtInPrice = (audience, code) => Object.hasOwn(BUILT_IN_PRICES, audience) && Object.hasOwn(BUILT_IN_PRICES[audience], code) ? BUILT_IN_PRICES[audience][code] : undefined;
const validPrice = row => Boolean(row) && builtInPrice(row.audience, row.package_code) !== undefined
  && Number.isInteger(row.amount_thb) && row.amount_thb >= 100 && row.amount_thb <= 50000 && Number.isFinite(time(row.set_at));
const validSpend = row => Boolean(row) && Object.hasOwn(BUILT_IN_SPEND, row.package_code)
  && Number.isInteger(row.min_spend_thb) && row.min_spend_thb >= 0 && row.min_spend_thb <= 1000000 && Number.isFinite(time(row.set_at));
const overlap = (a, b) => a.audience === b.audience && a.package_code === b.package_code
  && time(a.starts_at) < time(b.ends_at) && time(b.starts_at) < time(a.ends_at);

export const emptyPromotions = () => ({ schema: PROMOTIONS_SCHEMA, revision: 0, items: [], prices: [], spend_rules: [], renewal_approvals: [], log: [] });

export function parsePromotions(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { throw new PromotionError("promotions_unreadable", 503); }
  const items = doc?.items;
  refuse(doc?.schema === PROMOTIONS_SCHEMA && Number.isSafeInteger(doc.revision) && Array.isArray(items) && Array.isArray(doc.log)
    && items.every(validItem) && !items.some((item, i) => items.slice(i + 1).some(other => overlap(item, other))), "promotions_unreadable", 503);
  refuse(doc.prices === undefined || Array.isArray(doc.prices) && doc.prices.every(validPrice), "promotions_unreadable", 503);
  refuse(doc.spend_rules === undefined || isSpendList(doc.spend_rules), "promotions_unreadable", 503);
  // Owner renewal links; approval reads check each row with owner-renewal-approval.mjs.
  refuse(doc.renewal_approvals === undefined || Array.isArray(doc.renewal_approvals)
    && doc.renewal_approvals.every(row => row && typeof row === "object" && !Array.isArray(row)), "promotions_unreadable", 503);
  return { ...doc, prices: doc.prices || [], spend_rules: doc.spend_rules || [], renewal_approvals: doc.renewal_approvals || [] };
}

// A missing document means nothing was ever scheduled. A failed or damaged read is an
// error: the caller must stop, because guessing could give a paid member the wrong term.
export async function readPromotions(bucket) {
  let object;
  try { object = await bucket.get(PROMOTIONS_KEY); } catch { throw new PromotionError("promotions_unavailable", 503); }
  if (!object) return { doc: emptyPromotions(), etag: null };
  return { doc: parsePromotions(await object.text()), etag: object.etag };
}

export async function writePromotions(bucket, doc, etag) {
  const saved = await bucket.put(PROMOTIONS_KEY, JSON.stringify(doc), {
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
  refuse(saved?.etag, "promotions_changed_reload", 409);
  return saved.etag;
}

const bangkokDay = ms => new Date(ms + BANGKOK).toISOString().slice(0, 10);
function dayStart(day) {
  const ms = /^\d{4}-\d\d-\d\d$/.test(day || "") ? Date.parse(day + "T00:00:00+07:00") : NaN;
  refuse(Number.isFinite(ms) && bangkokDay(ms) === day, "date_invalid");
  return ms;
}

export function promotionState(item, now = Date.now()) {
  return now < time(item.starts_at) ? "scheduled" : now < time(item.ends_at) ? "active" : "ended";
}

// Pure: returns the next document. Promotions cover whole Bangkok days, because a reviewed
// slip keeps only the date of the transfer. A new one starts tomorrow at the earliest, and one
// that has started can only have its last day moved to today or later, so nobody who already
// paid gets a different bonus from the one in force on their day.
export function changePromotions(doc, command, { now = Date.now(), actor, id } = {}) {
  refuse(actor, "actor_required", 403);
  const { action } = command || {};
  const items = doc.items.map(item => ({ ...item }));
  let subject;
  if (action === "create") {
    const name = String(command.name || "").trim();
    refuse(name && name.length <= 80 && !/[<>\u0000-\u001f]/.test(name), "name_invalid");
    refuse(PROMOTION_LANES.audience.includes(command.audience), "audience_invalid");
    refuse(PROMOTION_LANES.package_code.includes(command.package_code), "package_invalid");
    const bonus = { unit: command.bonus?.unit, amount: command.bonus?.amount };
    refuse(validBonus(bonus), "bonus_invalid");
    const first = dayStart(command.first_day), end = dayStart(command.last_day) + DAY;
    refuse(first > now, "first_day_too_early");
    refuse(end > first, "last_day_before_first");
    refuse(end - first <= 400 * DAY, "period_too_long");
    refuse(items.length < MAX_ITEMS, "too_many_promotions", 409);
    subject = { id, name, audience: command.audience, package_code: command.package_code, bonus,
      starts_at: new Date(first).toISOString(), ends_at: new Date(end).toISOString() };
    refuse(!items.some(item => overlap(item, subject)), "promotion_overlaps", 409);
    items.push(subject);
  } else {
    const index = items.findIndex(item => item.id === command?.id);
    refuse(index >= 0, "promotion_not_found", 404);
    subject = items[index];
    const state = promotionState(subject, now);
    refuse(state !== "ended", "promotion_already_ended", 409);
    if (action === "delete") {
      refuse(state === "scheduled", "promotion_already_started", 409);
      items.splice(index, 1);
    } else if (action === "set_last_day") {
      const end = dayStart(command.last_day) + DAY;
      refuse(end > now && end > time(subject.starts_at), "last_day_before_first");
      refuse(end - time(subject.starts_at) <= 400 * DAY, "period_too_long");
      subject.ends_at = new Date(end).toISOString();
      refuse(!items.some((item, i) => i !== index && overlap(item, subject)), "promotion_overlaps", 409);
    } else refuse(false, "action_invalid");
  }
  const log = [...doc.log, { at: new Date(now).toISOString(), actor: String(actor).slice(0, 120), action, promotion: { ...subject } }];
  return parsePromotions(JSON.stringify({ schema: PROMOTIONS_SCHEMA, revision: doc.revision + 1, items, prices: doc.prices || [], spend_rules: doc.spend_rules || [], renewal_approvals: doc.renewal_approvals || [], log: log.slice(-MAX_LOG) }));
}

export function currentPrice(prices, audience, code) {
  return (prices || []).findLast(row => row.audience === audience && row.package_code === code)?.amount_thb ?? builtInPrice(audience, code);
}
// An order keeps the price it was made with, so approval accepts every price that was ever in force.
export function acceptedPrices(prices, audience, code) {
  const first = builtInPrice(audience, code);
  return new Set(first === undefined ? [] : [first, ...(prices || []).filter(row => row.audience === audience && row.package_code === code).map(row => row.amount_thb)]);
}
// An unpaid order is only for sale at the price in force now: a saved link must not keep selling a price
// that ended. False for amounts the price list never knew (older renewal prices).
export function priceHasEnded(prices, audience, code, amount) {
  return acceptedPrices(prices, audience, code).has(amount) && currentPrice(prices, audience, code) !== amount;
}
// Was this transfer below every price in force on the Bangkok day it was made? A reviewed slip may keep
// only the date, so the whole day counts. Paying more than the price in force is never held.
export function paidAtEndedPrice(prices, code, amount, paidAt) {
  const paid = Date.parse(String(paidAt || ""));
  const audience = PRICE_AUDIENCES.find(lane => acceptedPrices(prices, lane, code).has(amount));
  if (!audience || !Number.isFinite(paid)) return false;
  const from = dayStart(bangkokDay(paid)), rows = (prices || []).filter(row => row.audience === audience && row.package_code === code);
  const inForce = [currentPrice(rows.filter(row => time(row.set_at) <= from), audience, code),
    ...rows.filter(row => time(row.set_at) > from && time(row.set_at) < from + DAY).map(row => row.amount_thb)];
  return amount < Math.min(...inForce);
}
// What an amount means when only the owner's price list knows it.
export function priceMeaning(prices, amount) {
  return (prices || []).find(row => row.amount_thb === amount);
}

// The package an amount belongs to, whether built in, kept from the past or set by the owner.
export function packageForAmount(prices, amount) {
  const built = PRICE_AUDIENCES.flatMap(audience => Object.entries(BUILT_IN_PRICES[audience])).find(([, price]) => price === amount);
  return built?.[0] || TAKEN_AMOUNTS[amount]?.split(":")[1] || priceMeaning(prices, amount)?.package_code || "";
}

export const currentSpend = (rules, code) => (rules || []).findLast(row => row.package_code === code)?.min_spend_thb
  ?? (Object.hasOwn(BUILT_IN_SPEND, code) ? BUILT_IN_SPEND[code] : undefined);
// Pure, and in force at once. Approval never asks for the spend again, so an order already made keeps its price.
export function changeSpend(doc, command, { now = Date.now(), actor } = {}) {
  refuse(actor, "actor_required", 403);
  const { package_code, min_spend_thb } = command || {}, rules = doc.spend_rules || [];
  const row = { package_code, min_spend_thb, set_at: new Date(now).toISOString() };
  refuse(typeof package_code === "string" && Object.hasOwn(BUILT_IN_SPEND, package_code), "package_invalid");
  refuse(validSpend(row), "spend_invalid");
  refuse(currentSpend(rules, package_code) !== min_spend_thb, "spend_unchanged", 409);
  const log = [...doc.log, { at: row.set_at, actor: String(actor).slice(0, 120), action: "set_spend", spend: { ...row, from_thb: currentSpend(rules, package_code) } }];
  return parsePromotions(JSON.stringify({ ...doc, schema: PROMOTIONS_SCHEMA, revision: doc.revision + 1, spend_rules: [...rules, row], log: log.slice(-MAX_LOG) }));
}

// Pure, and in force at once.
export function changePrice(doc, command, { now = Date.now(), actor } = {}) {
  refuse(actor, "actor_required", 403);
  const { audience, package_code, amount_thb } = command || {}, prices = doc.prices || [], lane = audience + ":" + package_code;
  const row = { audience, package_code, amount_thb, set_at: new Date(now).toISOString() };
  refuse(builtInPrice(audience, package_code) !== undefined, "package_invalid");
  refuse(validPrice(row), "price_invalid");
  const other = Object.entries(BUILT_IN_PRICES).some(([a, codes]) => Object.entries(codes).some(([code, price]) => price === amount_thb && a + ":" + code !== lane))
    || (TAKEN_AMOUNTS[amount_thb] && TAKEN_AMOUNTS[amount_thb] !== lane)
    || prices.some(item => item.amount_thb === amount_thb && item.audience + ":" + item.package_code !== lane);
  refuse(!other, "price_means_another_package", 409);
  refuse(currentPrice(prices, audience, package_code) !== amount_thb, "price_unchanged", 409);
  // Spending more must never cost more.
  if (audience === "renewal_special") refuse(amount_thb <= currentPrice(prices, "renewal", package_code), "special_above_regular", 409);
  if (audience === "renewal") refuse(!(currentPrice(prices, "renewal_special", package_code) > amount_thb), "special_above_regular", 409);
  const log = [...doc.log, { at: row.set_at, actor: String(actor).slice(0, 120), action: "set_price", price: { ...row, from_thb: currentPrice(prices, audience, package_code) } }];
  return parsePromotions(JSON.stringify({ ...doc, schema: PROMOTIONS_SCHEMA, revision: doc.revision + 1, prices: [...prices, row], log: log.slice(-MAX_LOG) }));
}

// undefined: the owner scheduled nothing for this payment, so the built-in rule decides.
// null: the owner scheduled "no bonus". Otherwise the shape applyMembershipPromotion expects.
export function managedPromotion(items, { package_code, paid_at, action, existing_member } = {}) {
  const paid = Date.parse(String(paid_at || ""));
  const audience = action === "signup" && existing_member === false ? "signup"
    : action === "renewal" && existing_member === true ? "renewal" : "";
  if (!audience || !Number.isFinite(paid)) return undefined;
  const item = (items || []).find(row => row.audience === audience && row.package_code === package_code
    && time(row.starts_at) <= paid && paid < time(row.ends_at));
  if (!item) return undefined;
  if (item.bonus.unit === "none") return null;
  const amount = unit => item.bonus.unit === unit ? item.bonus.amount : 0;
  return { code: "owner_" + item.id, label: item.name, bonus_days: amount("days"), bonus_months: amount("months"), bonus_years: amount("years"),
    starts_at: item.starts_at, ends_before: item.ends_at, honored_before: item.ends_at };
}

// What other workers may read: promotions running now, without who changed them.
export function currentPromotions(items, now = Date.now()) {
  return items.filter(item => promotionState(item, now) === "active")
    .map(({ id, name, audience, package_code, bonus, starts_at, ends_at }) => ({ id, name, audience, package_code, bonus, starts_at, ends_at }));
}
export const isPriceList = prices => Array.isArray(prices) && prices.every(validPrice);
export const isSpendList = rules => Array.isArray(rules) && rules.every(validSpend);
export const isPromotionList = items => Array.isArray(items) && items.every(validItem);
