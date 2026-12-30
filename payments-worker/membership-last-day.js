// The last day of a membership, as the reviewer saw and confirmed it before the money was recorded.
// docs/ops/MEMBERSHIP_EXPIRY_RULE.md: the UTC day of a stored expiry is the last valid day, and a new
// date runs to the end of that day in Bangkok.
import { httpError } from "./lib/payment-primitives.js";

const DAY = 86400000, BANGKOK = 7 * 3600000, MAX_YEARS = 6;
export const lastDayOf = value => { const at = typeof value === "number" ? value : Date.parse(String(value || "")); return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : ""; };
const endOf = day => day + "T16:59:59.999Z";
const realDay = day => /^\d{4}-\d\d-\d\d$/.test(day) && lastDayOf(day + "T00:00:00Z") === day;

export function confirmedLastDay(body) {
  const day = String(body?.membership_last_day ?? "").trim();
  if (day && !realDay(day)) throw httpError(400, "membership_last_day_invalid");
  return day;
}

// A calculated date the reviewer kept is stored untouched; a changed one ends with that day.
export function withConfirmedLastDay(expireAt, day) {
  return !day || lastDayOf(expireAt) === day ? { expire_at: expireAt, changed: false } : { expire_at: endOf(day), changed: true };
}

export function membershipPreview(plan, { stops = false } = {}) {
  const ready = plan?.status === "ready";
  return { ready, stops: !ready && stops, reason: ready ? null : plan?.reason || "membership_term_unavailable",
    package_code: plan?.package_code || null, action: plan?.action || null,
    start_day: lastDayOf(plan?.start_at) || null, current_last_day: lastDayOf(plan?.current_expire_at) || null,
    last_day: ready ? lastDayOf(plan.proposed_expire_at) : null, already_granted: ready && plan.action === "existing_paid",
    rule: plan?.membership_expiry_rule || null, promotion: plan?.promotion?.label || plan?.promotion?.code || null };
}

// Runs before any money is recorded, so a refusal leaves the slip in the queue.
export function checkConfirmedTerm(plan, { day, noRights, stops }, now = Date.now()) {
  const view = membershipPreview(plan, { stops });
  if (view.stops) throw httpError(409, view.reason);
  if (noRights) { if (view.ready) throw httpError(409, "membership_last_day_confirmation_required"); return; }
  if (!view.ready) throw httpError(409, "membership_rights_not_ready");
  if (view.already_granted) { if (day !== view.last_day) throw httpError(409, "membership_rights_already_granted"); return; }
  if (day === view.last_day) return;
  const end = Date.parse(endOf(day));
  if (end <= Date.parse(plan.start_at)) throw httpError(409, "membership_last_day_before_start");
  if (end <= now || day > lastDayOf(now + BANGKOK + MAX_YEARS * 366 * DAY)) throw httpError(409, "membership_last_day_out_of_range");
}
