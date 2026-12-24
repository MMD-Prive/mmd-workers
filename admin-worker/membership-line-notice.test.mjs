import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { MY_STATUS_URL, NOTICE_LANE, drainMembershipNotices, notifyMembershipApproved, noticeStatus } from "./src/membership-line-notice.js";
import { handleLineNoticeAdmin, LINE_NOTICE_PATH } from "./src/membership-line-notice-admin.js";
import { handleByYourRequestAdmin, isByYourRequestAdminApi, isByYourRequestAdminPage } from "./src/by-your-request-admin.js";
import { notificationDigest, recordManualNotice } from "../shared/payment-notification-outbox.mjs";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";

const QA = "U" + "a".repeat(32), CUSTOMER = "U" + "b".repeat(32), ORIGIN = "https://mmdbkk.com";
const owner = { id: "per", role: "owner" }, admin = { id: "staff", role: "admin" };
const membership = ref => ({ payment_ref: ref, payment_stage: "membership" });

function world(t) {
  const w = { rights: [], payments: [], pushes: [], alerts: [], profile: 200, push: [], points: { status: "verified", active_points: 1250 }, telegramOk: true, bucket: memoryR2(), clock: Date.now() };
  w.add = (ref, to, extra = {}) => {
    w.rights.push({ id: "e" + ref, fields: { payment_ref: ref, line_user_id: to, package_code: "premium", access_status: "active", member_status: "active", expire_at: "2099-06-21T16:59:59.000Z", ...extra } });
    w.payments.push({ id: "p" + ref, fields: { "Payment Reference": ref, "Payment Status": "Paid", "Verification Status": "Verified" } });
  };
  w.env = { AIRTABLE_API_KEY: "x", AIRTABLE_BASE_ID: "app", LINE_SLIP_EVIDENCE: w.bucket, LINE_CHANNEL_ACCESS_TOKEN: "t", TELEGRAM_CHAT_ID: "-1", AUTH_SERVICE_ADMIN_TO_TELEGRAM: "s",
    MEMBER_PAGES_MEMBER_WALLET: { fetch: async r => { assert.deepEqual(await r.json().then(b => b.scope), "points"); return Response.json({ ok: true, points: w.points }); } },
    TELEGRAM_ROUTER: { fetch: async r => { if (!w.telegramOk) return Response.json({ ok: false }, { status: 500 }); w.alerts.push(await r.json()); return Response.json({ ok: true, telegram: { ok: true } }); } } };
  t.mock.method(Date, "now", () => w.clock);
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "api.airtable.com") {
      const [, field, ref] = url.searchParams.get("filterByFormula").match(/^\{(.+)\}="(.+)"$/);
      return Response.json({ records: (field === "payment_ref" ? w.rights : w.payments).filter(r => r.fields[field] === ref) });
    }
    if (url.pathname.startsWith("/v2/bot/profile/")) return new Response("{}", { status: w.profile });
    assert.equal(url.href, "https://api.line.me/v2/bot/message/push");
    w.pushes.push({ key: init.headers["x-line-retry-key"], ...JSON.parse(init.body) });
    const next = w.push.shift() ?? 200;
    if (next === "timeout") throw new DOMException("timeout", "TimeoutError");
    return new Response("{}", { status: next, headers: next === 409 ? { "x-line-accepted-request-id": "r" } : {} });
  });
  const settings = async () => JSON.parse(await (await w.bucket.get("membership-line-notice/v1/settings.json"))?.text() ?? '{"revision":0}');
  w.act = async (body, actor = owner, headers = {}) => {
    const r = await handleLineNoticeAdmin(new Request(ORIGIN + LINE_NOTICE_PATH, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
      body: JSON.stringify({ revision: (await settings()).revision, ...body }) }), w.env, actor);
    return { http: r.status, ...await r.json() };
  };
  w.later = async minutes => { w.clock += minutes * 60000; return drainMembershipNotices(w.env, { now: w.clock }); };
  w.qa = async () => { w.add("pay_qa_0001", QA); assert.equal((await w.act({ action: "set_qa", payment_ref: "pay_qa_0001" })).http, 200); };
  w.live = async () => {
    await w.qa();
    assert.equal((await w.act({ action: "test", payment_ref: "pay_qa_0001", nonce: crypto.randomUUID() })).http, 200);
    assert.equal((await w.act({ action: "set_mode", mode: "live", received: true })).mode, "live");
    w.pushes.length = 0;
  };
  return w;
}

test("nothing is sent or queued until the owner switches it on", async t => {
  const w = world(t); w.add("pay_0001", CUSTOMER);
  assert.deepEqual(await notifyMembershipApproved(w.env, membership("pay_0001")), { status: "off" });
  assert.equal(w.bucket.objects.size, 0); assert.equal(w.pushes.length, 0);
});

test("customers can be switched on only after a QA test was sent and seen", async t => {
  const w = world(t);
  assert.equal((await w.act({ action: "set_mode", mode: "qa" })).error, "qa_required");
  await w.qa();
  assert.equal((await w.act({ action: "set_mode", mode: "live", received: true })).error, "qa_test_required");
  w.push = [400];
  assert.equal((await w.act({ action: "test", payment_ref: "pay_qa_0001", nonce: crypto.randomUUID() })).error, "line_http_400");
  assert.equal((await w.act({ action: "set_mode", mode: "live", received: true })).error, "qa_test_required");
  const nonce = crypto.randomUUID();
  await w.act({ action: "test", payment_ref: "pay_qa_0001", nonce });
  await w.act({ action: "test", payment_ref: "pay_qa_0001", nonce });
  assert.equal(w.pushes.length, 2); // the refused one and one accepted; the repeated press sent nothing
  assert.equal((await w.act({ action: "set_mode", mode: "live" })).error, "qa_test_required");
  assert.equal((await w.act({ action: "set_mode", mode: "live", received: true })).mode, "live");
  w.add("pay_qa_0002", CUSTOMER);
  assert.equal((await w.act({ action: "test", payment_ref: "pay_qa_0002", nonce: crypto.randomUUID() })).error, "not_the_qa_account");
  const changed = await w.act({ action: "set_qa", payment_ref: "pay_qa_0002" });
  assert.equal(changed.mode, "off"); assert.equal(changed.qa.tested_at, null);
});

test("QA mode sends to the QA account only and leaves no record for others", async t => {
  const w = world(t); await w.qa(); await w.act({ action: "set_mode", mode: "qa" });
  w.add("pay_0001", CUSTOMER); w.add("pay_qa_0003", QA);
  assert.deepEqual(await notifyMembershipApproved(w.env, membership("pay_0001")), { status: "qa_only" });
  assert.equal((await noticeStatus(w.env, "pay_0001")).status, "none");
  assert.equal((await notifyMembershipApproved(w.env, membership("pay_qa_0003"))).status, "sent");
  assert.deepEqual(w.pushes.map(p => p.to), [QA]);
});

test("the message has package, expiry, verified points and MY STATUS, and is sent once", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER);
  const all = await Promise.all([1, 2, 3].map(() => notifyMembershipApproved(w.env, membership("pay_0001"))));
  assert.ok(all.some(r => r.status === "sent"));
  await notifyMembershipApproved(w.env, membership("pay_0001")); await w.later(10); await w.later(1500);
  assert.equal(w.pushes.length, 1); assert.equal(w.pushes[0].to, CUSTOMER); assert.equal(w.alerts.length, 0);
  assert.equal(w.pushes[0].messages[0].text, "ยืนยันสมาชิกเรียบร้อยแล้วค่ะ\n\nแพ็กเกจ: Premium\nวันหมดอายุ: 21 มิถุนายน 2642\nแต้มสะสม: 1,250 แต้ม\n\nMY STATUS\n" + MY_STATUS_URL);
  assert.equal(MY_STATUS_URL, "https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22");
});

test("points that are not verified are never shown as a number", async t => {
  const w = world(t); await w.live();
  const cases = [{ status: "unavailable", active_points: 900 }, { status: "verified", active_points: null }, { status: "verified", active_points: -5 }, null];
  for (const [i, points] of cases.entries()) { w.points = points; w.add("pay_000" + i, CUSTOMER); await notifyMembershipApproved(w.env, membership("pay_000" + i)); }
  w.env.MEMBER_PAGES_MEMBER_WALLET = undefined; w.add("pay_0009", CUSTOMER); await notifyMembershipApproved(w.env, membership("pay_0009"));
  assert.equal(w.pushes.length, 5);
  for (const p of w.pushes) { assert.match(p.messages[0].text, /แต้มสะสม: กำลังตรวจสอบ/); assert.ok(p.messages[0].text.endsWith(MY_STATUS_URL)); }
  w.points = { status: "verified", active_points: 0 };
});

test("a retry repeats the same message with the same LINE key, even if points changed", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER); w.push = ["timeout", 503, 409];
  assert.equal((await notifyMembershipApproved(w.env, membership("pay_0001"))).status, "queued");
  w.points = { status: "verified", active_points: 9 };
  await w.later(2); await w.later(5); await w.later(60);
  assert.equal(w.pushes.length, 3); assert.equal(new Set(w.pushes.map(p => JSON.stringify(p))).size, 1);
  assert.match(w.pushes[0].key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal((await noticeStatus(w.env, "pay_0001")).status, "sent"); assert.equal(w.alerts.length, 0);
});

test("an admin is told once when a customer cannot be reached, and nothing is pushed", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER); w.profile = 404;
  assert.deepEqual(await notifyMembershipApproved(w.env, membership("pay_0001")), { status: "failed", reason: "line_not_reachable" });
  await w.later(10); await w.later(100);
  assert.equal(w.pushes.length, 0); assert.equal(w.alerts.length, 1);
  assert.match(w.alerts[0].text, /ลูกค้าบล็อก[\s\S]*pay_0001[\s\S]*กรุณาแจ้งลูกค้าเอง/);
  assert.ok(!JSON.stringify(w.alerts).includes(CUSTOMER));
});

test("if Telegram is down the alert is retried without sending LINE again", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER); w.push = [400]; w.telegramOk = false;
  await notifyMembershipApproved(w.env, membership("pay_0001"));
  assert.equal((await noticeStatus(w.env, "pay_0001")).status, "failed");
  await w.later(2); w.telegramOk = true; await w.later(5); await w.later(60);
  assert.equal(w.pushes.length, 1); assert.equal(w.alerts.length, 1);
});

test("a long outage alerts early, alerts again when it gives up, then stops", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER); w.push = Array(50).fill(500);
  await notifyMembershipApproved(w.env, membership("pay_0001"));
  for (let i = 0; i < 20; i++) await w.later(61);
  assert.equal(w.pushes.length, 12); assert.equal(w.alerts.length, 2);
  assert.match(w.alerts[0].text, /กำลังลองส่งใหม่/); assert.match(w.alerts[1].text, /ระบบหยุดส่งแล้ว/);
});

test("every package that can be approved gets its own name", async t => {
  const w = world(t); await w.live();
  const cases = { Standard: { package_code: "standard" }, "MMD Member": { package_code: undefined, target_package_label: "MMD Member" }, Elite: { package_code: "", target_package_label: "Elite Membership" }, "Red Card": { package_code: "red_card" } };
  for (const [label, fields] of Object.entries(cases)) {
    const ref = "pay_" + label.replace(/\W/g, "") + "_1"; w.add(ref, CUSTOMER, fields);
    assert.equal((await notifyMembershipApproved(w.env, membership(ref))).status, "sent");
    assert.ok(w.pushes.at(-1).messages[0].text.includes("แพ็กเกจ: " + label + "\n"));
  }
});

test("missing or wrong records never produce a message", async t => {
  const w = world(t); await w.live();
  w.add("pay_refund", CUSTOMER); w.payments.at(-1).fields["Payment Status"] = "Refunded";
  w.add("pay_twice1", CUSTOMER); w.add("pay_twice1", QA);
  w.add("pay_ended1", CUSTOMER, { expire_at: "2020-01-01T00:00:00.000Z" });
  w.add("pay_revoke", CUSTOMER, { access_status: "revoked" });
  w.add("pay_noline", ""); w.add("pay_nopack", CUSTOMER, { package_code: "vip" });
  for (const ref of ["pay_refund", "pay_twice1", "pay_ended1", "pay_revoke", "pay_noline", "pay_nopack", "pay_nothing"]) assert.notEqual((await notifyMembershipApproved(w.env, membership(ref))).status, "sent", ref);
  assert.equal(w.pushes.length, 0);
  assert.equal((await notifyMembershipApproved(w.env, { payment_ref: "pay_refund", payment_stage: "deposit" })).status, "not_applicable");
  assert.equal((await notifyMembershipApproved(w.env, { payment_ref: 'x"),1=1', payment_stage: "membership" })).status, "not_applicable");
  assert.equal((await notifyMembershipApproved({}, membership("pay_0001"))).status, "not_applicable");
});

test("switching off holds what is queued, and a notice handled by hand is not repeated", async t => {
  const w = world(t); await w.live(); w.add("pay_0001", CUSTOMER); w.push = [500];
  await notifyMembershipApproved(w.env, membership("pay_0001"));
  await w.act({ action: "set_mode", mode: "off" }); await w.later(2);
  assert.equal(w.pushes.length, 1);
  await w.act({ action: "set_mode", mode: "live", received: true }); await w.later(5);
  assert.equal(w.pushes.length, 2);
  w.add("pay_0002", CUSTOMER);
  await recordManualNotice(w.bucket, await notificationDigest("membership-result:@mmdprive:pay_0002"), "a".repeat(64), "b".repeat(64), "MANUAL_SENT");
  await notifyMembershipApproved(w.env, membership("pay_0002"));
  assert.equal(w.pushes.length, 2); assert.equal((await noticeStatus(w.env, "pay_0002")).status, "handled_by_hand");
});

test("unreadable settings send nothing and never break the approval", async t => {
  const w = world(t); w.add("pay_0001", CUSTOMER); await w.bucket.put("membership-line-notice/v1/settings.json", "{");
  assert.equal((await notifyMembershipApproved(w.env, membership("pay_0001"))).status, "failed"); assert.equal(w.pushes.length, 0);
});

test("admins may look, only the owner changes, and stale or cross-site requests are refused", async t => {
  const w = world(t); await w.qa();
  const seen = await w.act({ action: "check", payment_ref: "pay_qa_0001" }, admin);
  assert.equal(seen.http, 200); assert.equal(seen.can_edit, false); assert.match(seen.check.text, /Premium/); assert.equal(seen.check.status, "none");
  assert.ok(!JSON.stringify(seen).includes(QA));
  assert.equal((await w.act({ action: "set_mode", mode: "qa" }, admin)).http, 403);
  assert.equal((await w.act({ action: "check", payment_ref: "pay_qa_0001" }, { id: "x", role: "partner" })).http, 403);
  assert.equal((await w.act({ action: "set_mode", mode: "qa" }, owner, { origin: "https://evil.example" })).http, 403);
  assert.equal((await w.act({ action: "set_mode", mode: "qa", revision: 0 })).error, "settings_changed_reload");
  assert.equal((await w.act({ action: "check", payment_ref: "" })).http, 400);
  assert.equal(w.pushes.length, 0);
});

test("the page is served on the existing admin route and its script parses", async t => {
  const w = world(t);
  assert.ok(isByYourRequestAdminPage(LINE_NOTICE_PATH)); assert.ok(isByYourRequestAdminApi(LINE_NOTICE_PATH, "POST"));
  const html = await (await handleByYourRequestAdmin(new Request(ORIGIN + LINE_NOTICE_PATH), w.env, owner)).text();
  assert.match(html, /แจ้งสมาชิกทาง LINE/); assert.ok(!html.includes("__NONCE__"));
  new vm.Script(html.match(/<script nonce="[^"]+">([\s\S]+)<\/script>/)[1]);
  assert.equal(NOTICE_LANE, "membership-line-notice");
});
