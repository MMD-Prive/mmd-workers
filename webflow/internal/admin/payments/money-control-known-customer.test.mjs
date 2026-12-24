// Runs the real approve handler from money-control-v3.html with a stubbed page.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("./money-control-v3.html", import.meta.url), "utf8");
const source = html.split("\n").find(line => line.startsWith("async function decide(kind)"));
const STOP = { status: 409, body: { ok: false, error: "line_binding_known_customer_review_required" } };
const DONE = { status: 200, body: { ok: true, membership_write_through: { status: "materialized", action: "signup" } } };

async function press(kind, answers, replies) {
  const sent = [], asked = [], toasts = [], buttons = [{ disabled: false }];
  const element = { value: "checked with the bank", focus() {}, disabled: false };
  const context = { state: { selected: { proof_id: "proof-1" } }, q: () => element, qa: () => buttons, contextIssue: () => false,
    toast: text => toasts.push(text), idem: () => "key-1", REVIEW: "/review", date: String, closeDrawer() {}, async load() {}, location: {},
    window: { confirm: text => { asked.push(text); return answers.shift(); } },
    fetch: async (_, init) => { sent.push(JSON.parse(init.body)); const r = replies.shift(); return { status: r.status, ok: r.status < 400, json: async () => r.body }; } };
  await runInNewContext(`${source}\ndecide(${JSON.stringify(kind)})`, context);
  return { sent, asked, toasts, buttons, state: context.state };
}

test("a normal approval is sent once without the extra confirmation", async () => {
  const x = await press("approve", [true], [DONE]);
  assert.equal(x.sent.length, 1); assert.equal("known_customer_checked" in x.sent[0], false); assert.equal(x.asked.length, 1);
});
test("possible earlier member: confirming resends the same request with the flag", async () => {
  const x = await press("approve", [true, true], [STOP, DONE]);
  assert.match(x.asked[1], /อาจเป็นสมาชิกเก่า/);
  assert.deepEqual(x.sent[1], { ...x.sent[0], known_customer_checked: true });
  assert.match(x.toasts.at(-1), /เปิดสมาชิก/);
});
test("possible earlier member: cancelling sends nothing more and frees the buttons", async () => {
  const x = await press("approve", [true, false], [STOP]);
  assert.equal(x.sent.length, 1); assert.match(x.toasts.at(-1), /รอตรวจประวัติ/);
  assert.equal(x.buttons[0].disabled, false); assert.equal(x.state.loading, false);
});
test("other errors never offer the override", async () => {
  const x = await press("approve", [true], [{ status: 409, body: { ok: false, error: "protected_membership_manual_review_required" } }]);
  assert.equal(x.sent.length, 1); assert.equal(x.asked.length, 1); assert.match(x.toasts.at(-1), /protected_membership/);
});

test("transferred after the price ended: the reviewer decides, and an earlier confirmation is kept", async () => {
  const ENDED = { status: 409, body: { ok: false, error: "membership_price_ended_review_required" } };
  const kept = await press("approve", [true, false], [ENDED]);
  assert.equal(kept.sent.length, 1); assert.match(kept.asked[1], /ราคานี้หมดแล้ว/); assert.match(kept.toasts.at(-1), /รอติดต่อลูกค้า/);
  const both = await press("approve", [true, true, true], [STOP, ENDED, DONE]);
  assert.deepEqual(both.sent[2], { ...both.sent[0], ended_price_checked: true, known_customer_checked: true });
});

test("a slip used on another bill: cancelling keeps it in the queue, confirming works in any order of stops", async () => {
  const REPEAT = { status: 409, body: { ok: false, error: "slip_used_for_another_payment_review_required" } };
  const kept = await press("approve", [true, false], [REPEAT]);
  assert.equal(kept.sent.length, 1); assert.match(kept.asked[1], /บิลอื่น/); assert.match(kept.toasts.at(-1), /สลิปซ้ำ/);
  const both = await press("approve", [true, true, true], [REPEAT, STOP, DONE]);
  assert.deepEqual(both.sent[2], { ...both.sent[0], repeated_slip_checked: true, known_customer_checked: true });
  const again = await press("approve", [true, true], [REPEAT, REPEAT]);
  assert.equal(again.sent.length, 2, "the same stop is never asked twice");
});
