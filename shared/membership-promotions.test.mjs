import assert from "node:assert/strict";
import test from "node:test";
import { acceptedPrices, changePrice, changePromotions, currentPromotions, emptyPromotions, currentPrice, managedPromotion, parsePromotions, readPromotions, writePromotions, paidAtEndedPrice, priceHasEnded, BUILT_IN_PRICES, BUILT_IN_SPEND, changeSpend, currentSpend, packageForAmount } from "./membership-promotions.mjs";
import { PUBLIC_RENEWALS } from "./public-renewal.mjs";
import { applyMembershipPromotion, currentPrivateMembershipPromotion } from "./membership-promotion-policy.mjs";
import { inferMembershipPayment } from "./payment-intelligence.mjs";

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

test("a price change applies at once and every earlier price stays payable", () => {
  const set = (doc, audience, package_code, amount_thb) => changePrice(doc, { audience, package_code, amount_thb }, { actor: "per" });
  let doc = set(emptyPromotions(), "signup", "standard", 1290);
  doc = set(doc, "signup", "standard", 1390);
  assert.equal(currentPrice(doc.prices, "signup", "standard"), 1390);
  assert.equal(currentPrice([], "signup", "premium"), 2999);
  assert.deepEqual([...acceptedPrices(doc.prices, "signup", "standard")], [1199, 1290, 1390]);
  assert.equal(acceptedPrices(doc.prices, "signup", "vip").size, 0);
  assert.equal(set(doc, "signup", "standard", 1199).prices.length, 3, "an earlier price may return");
  assert.throws(() => set(doc, "signup", "standard", 1390), /price_unchanged/);
  for (const amount of [690, 1000, 2500, 2999, 999, 4990]) assert.throws(() => set(doc, "signup", "standard", amount), /price_means_another_package/);
  assert.throws(() => set(doc, "signup", "premium", 1290), /price_means_another_package/);
  assert.throws(() => set(doc, "constructor", "name", 1500), /package_invalid/);
  assert.deepEqual([inferMembershipPayment({ amount_thb: 1290 }), inferMembershipPayment({ amount_thb: 1290, prices: doc.prices }).inferred_package_code], [null, "standard"]);
  const promoted = changePromotions(doc, { action: "create", name: "x", audience: "signup", package_code: "premium", bonus: { unit: "days", amount: 30 }, first_day: "2027-01-01", last_day: "2027-01-31" },
    { now: Date.parse("2026-12-23T00:00:00Z"), actor: "per", id: "pr_000000000009" });
  assert.equal(promoted.prices.length, 2, "scheduling a promotion keeps the prices");
  assert.throws(() => parsePromotions(JSON.stringify({ ...doc, prices: [{ ...doc.prices[0], amount_thb: "1" }] })), /unreadable/);
});

test("an ended price stops selling, and a transfer is judged by the prices of its own day", () => {
  const row = (amount_thb, set_at) => ({ audience: "signup", package_code: "standard", amount_thb, set_at });
  // Promo 899 from 20 Dec 12:00 to 24 Dec 12:00 (Bangkok), then 1199 again.
  const prices = [row(899, "2026-12-20T05:00:00.000Z"), row(1199, "2026-12-24T05:00:00.000Z")];
  assert.deepEqual([priceHasEnded(prices, "signup", "standard", 899), priceHasEnded(prices, "signup", "standard", 1199), priceHasEnded(prices.slice(0, 1), "signup", "standard", 899)], [true, false, false]);
  assert.equal(priceHasEnded(prices, "signup", "standard", 4990), false, "an amount the list never knew is not judged");
  const paid = (amount, at) => paidAtEndedPrice(prices, "standard", amount, at);
  assert.deepEqual([paid(899, "2026-12-22T03:00:00Z"), paid(899, "2026-12-24"), paid(899, "2026-12-24T16:59:00Z")], [false, false, false], "during the promo, or on its last day");
  assert.deepEqual([paid(899, "2026-12-25"), paid(899, "2026-12-24T17:00:00Z"), paid(899, "2026-12-19")], [true, true, true], "after it, or before it began");
  assert.deepEqual([paid(1199, "2026-12-22"), paid(1199, "2026-12-25"), paid(499, "2026-12-25"), paid(899, "")], [false, false, false, false], "paying more, old renewal prices and unknown dates are not held here");
});

test("Elite, Red Card and Public renewals follow the owner's list, and a special price stays below the regular one", () => {
  const set = (doc, audience, package_code, amount_thb) => changePrice(doc, { audience, package_code, amount_thb }, { actor: "per" });
  let doc = set(emptyPromotions(), "signup", "elite", 5290);
  doc = set(doc, "signup", "red_card", 11990);
  doc = set(doc, "renewal_special", "elite", 3890);
  assert.deepEqual([["signup", "elite"], ["signup", "red_card"], ["renewal", "elite"], ["renewal_special", "elite"]].map(([a, c]) => currentPrice(doc.prices, a, c)), [5290, 11990, 4490, 3890]);
  assert.deepEqual([4990, 3990, 5290, 11990, 499, 590, 7777].map(amount => packageForAmount(doc.prices, amount)), ["elite", "elite", "elite", "red_card", "standard", "mmd_member", ""]);
  assert.deepEqual([[5290, "elite"], [3890, "elite"]].map(([amount_thb, package_code]) => inferMembershipPayment({ amount_thb, package_code, prices: doc.prices }).inferred_intent), ["membership", "renewal"]);
  assert.throws(() => set(doc, "renewal_special", "elite", 4600), /special_above_regular/);
  assert.throws(() => set(doc, "renewal", "elite", 3800), /special_above_regular/);
  assert.throws(() => set(doc, "renewal_special", "standard", 900), /package_invalid/);
  assert.throws(() => set(doc, "signup", "elite", 11499), /price_means_another_package/);
  assert.equal(paidAtEndedPrice([{ audience: "renewal_special", package_code: "elite", amount_thb: 4100, set_at: "2026-12-20T05:00:00.000Z" }], "elite", 3990, "2026-12-25"), true);
});

test("the built-in Public renewal figures are the same in both shared files", () => {
  for (const [code, rule] of Object.entries(PUBLIC_RENEWALS)) assert.deepEqual([rule.regular_thb, rule.special_thb, rule.min_spend_thb],
    [BUILT_IN_PRICES.renewal[code], BUILT_IN_PRICES.renewal_special[code], BUILT_IN_SPEND[code]]);
});

test("the owner sets how much service spend earns the price, and scheduling a promotion keeps it", () => {
  const set = (doc, package_code, min_spend_thb) => changeSpend(doc, { package_code, min_spend_thb }, { actor: "per" });
  const doc = set(emptyPromotions(), "premium", 15000);
  assert.deepEqual([currentSpend(doc.spend_rules, "premium"), currentSpend(doc.spend_rules, "standard"), currentSpend([], "vip")], [15000, 10000, undefined]);
  assert.deepEqual([doc.log[0].action, doc.log[0].spend.from_thb], ["set_spend", 20000]);
  assert.throws(() => set(doc, "premium", 15000), /spend_unchanged/);
  for (const bad of [-1, 1.5, "5", 1000001, null]) assert.throws(() => set(doc, "premium", bad), /spend_invalid/);
  assert.throws(() => set(doc, "constructor", 5), /package_invalid/);
  const next = changePrice(change(doc, draft), { audience: "signup", package_code: "elite", amount_thb: 5290 }, { actor: "per" });
  assert.deepEqual(next.spend_rules, doc.spend_rules);
  assert.throws(() => parsePromotions(JSON.stringify({ ...doc, spend_rules: [{ package_code: "premium", min_spend_thb: "1" }] })), /unreadable/);
});
