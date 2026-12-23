import assert from "node:assert/strict";
import test from "node:test";
import { changePromotions, currentPromotions, emptyPromotions, managedPromotion, parsePromotions, readPromotions, writePromotions } from "./membership-promotions.mjs";
import { applyMembershipPromotion, currentPrivateMembershipPromotion } from "./membership-promotion-policy.mjs";

const NOW = Date.parse("2026-12-23T12:00:00+07:00"), DAY = 86400000;
const draft = { action: "create", name: "New year", audience: "signup", package_code: "standard", bonus: { unit: "days", amount: 30 }, first_day: "2027-01-01", last_day: "2027-01-31" };
let n = 0;
const change = (doc, command, now = NOW) => changePromotions(doc, command, { now, actor: "per", id: "pr_" + String(++n).padStart(12, "0") });
const refused = (code, run) => assert.throws(run, error => error.code === code, code);
const buy = (paid_at, extra = {}) => ({ package_code: "standard", paid_at, action: "signup", existing_member: false, ...extra });

test("a scheduled promotion decides by paid time and covers whole Bangkok days", () => {
  const { items } = change(emptyPromotions(), draft);
  const at = time => managedPromotion(items, buy(time));
  assert.equal(at("2026-12-31T23:59:59+07:00"), undefined);
  assert.equal(at("2027-01-01T00:00:00+07:00").bonus_days, 30);
  assert.equal(at("2027-01-31T23:59:59+07:00").bonus_days, 30);
  assert.equal(at("2027-02-01T00:00:00+07:00"), undefined);
  assert.equal(managedPromotion(items, buy("2027-01-05T00:00:00+07:00", { package_code: "premium" })), undefined);
  assert.equal(managedPromotion(items, buy("2027-01-05T00:00:00+07:00", { action: "renewal", existing_member: true })), undefined);
  assert.equal(managedPromotion(items, buy("2027-01-05T00:00:00+07:00", { existing_member: true })), undefined, "an existing member paying the signup price is not a new signup");
});

test("without a schedule every built-in answer is unchanged; with one only its own dates change", () => {
  const { items } = change(emptyPromotions(), { ...draft, first_day: "2026-12-24", last_day: "2026-12-26", bonus: { unit: "none", amount: 0 } });
  for (let day = -80; day < 40; day += 1) for (const package_code of ["standard", "premium"]) for (const renewal of [false, true]) {
    const paid = NOW + day * DAY + 1000;
    const input = { package_code, paid_at: new Date(paid).toISOString(), action: renewal ? "renewal" : "signup", existing_member: renewal, prior_expire_at: renewal ? new Date(paid + 5 * DAY).toISOString() : "" };
    const before = currentPrivateMembershipPromotion(input);
    assert.deepEqual(currentPrivateMembershipPromotion({ ...input, promotions: [] }), before);
    const replaced = package_code === "standard" && !renewal && day >= 1 && day < 4;
    assert.deepEqual(currentPrivateMembershipPromotion({ ...input, promotions: items }), replaced ? null : before);
  }
});

test("days, months and years all extend the paid term", () => {
  const start = "2027-01-05T03:00:00.000Z", end = new Date("2028-01-05T03:00:00.000Z");
  for (const [unit, amount, expected] of [["days", 30, "2028-02-04"], ["months", 2, "2028-03-05"], ["years", 1, "2029-01-05"]]) {
    const { items } = change(emptyPromotions(), { ...draft, bonus: { unit, amount } });
    const got = applyMembershipPromotion(new Date(end), managedPromotion(items, buy(start)), { start_at: start });
    assert.equal(new Date(got).toISOString().slice(0, 10), expected, unit);
  }
});

test("bad schedules are refused", () => {
  const empty = emptyPromotions();
  for (const [code, patch] of [["name_invalid", { name: " " }], ["name_invalid", { name: "<b>" }], ["audience_invalid", { audience: "all" }], ["package_invalid", { package_code: "elite" }],
    ["bonus_invalid", { bonus: { unit: "days", amount: 366 } }], ["bonus_invalid", { bonus: { unit: "days", amount: 1.5 } }], ["bonus_invalid", { bonus: { unit: "none", amount: 1 } }], ["bonus_invalid", { bonus: { unit: "toString", amount: 1 } }],
    ["date_invalid", { last_day: "2027-02-30" }], ["first_day_too_early", { first_day: "2026-12-23" }], ["last_day_before_first", { last_day: "2026-12-31" }], ["period_too_long", { last_day: "2029-01-01" }]])
    refused(code, () => change(empty, { ...draft, ...patch }));
  refused("actor_required", () => changePromotions(empty, draft, { now: NOW, id: "pr_000000000000" }));
  const doc = change(empty, draft);
  refused("promotion_overlaps", () => change(doc, { ...draft, first_day: "2027-01-31", last_day: "2027-02-05" }));
  assert.equal(change(doc, { ...draft, first_day: "2027-02-01", last_day: "2027-02-05" }).items.length, 2);
  assert.equal(change(doc, { ...draft, package_code: "premium" }).items.length, 2);
});

test("a started promotion keeps what earlier payers were shown", () => {
  const doc = change(emptyPromotions(), { ...draft, first_day: "2026-12-24" }), id = doc.items[0].id, later = NOW + 2 * DAY;
  refused("promotion_already_started", () => change(doc, { action: "delete", id }, later));
  const ended = change(doc, { action: "set_last_day", id, last_day: "2026-12-25" }, later);
  assert.equal(managedPromotion(ended.items, buy("2026-12-25")).bonus_days, 30, "a date-only transfer still counts on the last day");
  assert.equal(managedPromotion(ended.items, buy("2026-12-26")), undefined);
  refused("promotion_already_ended", () => change(ended, { action: "set_last_day", id, last_day: "2027-03-01" }, later + DAY));
  refused("last_day_before_first", () => change(doc, { action: "set_last_day", id, last_day: "2026-12-24" }, later));
  assert.equal(change(doc, { action: "set_last_day", id, last_day: "2026-12-25" }, later).items[0].ends_at, "2026-12-25T17:00:00.000Z");
  const waiting = change(emptyPromotions(), draft);
  refused("action_invalid", () => change(waiting, { action: "stop", id: waiting.items[0].id }));
  const removed = change(waiting, { action: "delete", id: waiting.items[0].id });
  assert.deepEqual([removed.items.length, removed.log.map(row => row.action), removed.revision], [0, ["create", "delete"], 2]);
});

test("storage: missing is empty, unreadable is an error, and a stale write loses", async () => {
  let object = null, version = 0;
  const bucket = { get: async () => object && { etag: object.etag, text: async () => object.text },
    put: async (_key, text, { onlyIf }) => (onlyIf.etagMatches ? object?.etag === onlyIf.etagMatches : !object) ? (object = { text, etag: "e" + (++version) }) : null };
  const first = await readPromotions(bucket);
  assert.deepEqual([first.doc.items, first.etag], [[], null]);
  const doc = change(first.doc, draft), etag = await writePromotions(bucket, doc, null);
  await assert.rejects(writePromotions(bucket, doc, null), { code: "promotions_changed_reload" });
  await writePromotions(bucket, doc, etag);
  await assert.rejects(writePromotions(bucket, doc, etag), { code: "promotions_changed_reload" });
  assert.deepEqual((await readPromotions(bucket)).doc, doc);
  for (const text of ["", "{", "{}", JSON.stringify({ ...doc, items: [{ ...doc.items[0], bonus: { unit: "days", amount: "30" } }] }), JSON.stringify({ ...doc, items: [doc.items[0], doc.items[0]] })])
    refused("promotions_unreadable", () => parsePromotions(text));
  await assert.rejects(readPromotions({ get: async () => { throw new Error("down"); } }), { code: "promotions_unavailable", status: 503 });
});

test("other workers see only running promotions and no editor names", () => {
  const { items } = change(emptyPromotions(), draft);
  assert.deepEqual(currentPromotions(items, NOW), []);
  const [shown] = currentPromotions(items, Date.parse("2027-01-10T00:00:00Z"));
  assert.deepEqual(Object.keys(shown).sort(), ["audience", "bonus", "ends_at", "id", "name", "package_code", "starts_at"]);
});
