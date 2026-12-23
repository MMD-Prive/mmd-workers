// Promotions the owner schedules from the admin console. One private JSON document in the
// bucket that admin-worker and payments-worker already share; no new binding or table.
// A promotion only adds membership time. It never sets a price, and the time a customer
// paid decides whether it applies, not the time somebody approves the slip.
export const PROMOTIONS_KEY = "membership-promotions/v1/current.json";
export const PROMOTIONS_SCHEMA = "mmd_membership_promotions_v1";
export const PROMOTION_LANES = Object.freeze({ audience: ["signup", "renewal"], package_code: ["standard", "premium"] });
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
const overlap = (a, b) => a.audience === b.audience && a.package_code === b.package_code
  && time(a.starts_at) < time(b.ends_at) && time(b.starts_at) < time(a.ends_at);

export const emptyPromotions = () => ({ schema: PROMOTIONS_SCHEMA, revision: 0, items: [], log: [] });

export function parsePromotions(text) {
  let doc;
  try { doc = JSON.parse(text); } catch { throw new PromotionError("promotions_unreadable", 503); }
  const items = doc?.items;
  refuse(doc?.schema === PROMOTIONS_SCHEMA && Number.isSafeInteger(doc.revision) && Array.isArray(items) && Array.isArray(doc.log)
    && items.every(validItem) && !items.some((item, i) => items.slice(i + 1).some(other => overlap(item, other))), "promotions_unreadable", 503);
  return doc;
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
  return parsePromotions(JSON.stringify({ schema: PROMOTIONS_SCHEMA, revision: doc.revision + 1, items, log: log.slice(-MAX_LOG) }));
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
export const isPromotionList = items => Array.isArray(items) && items.every(validItem);
