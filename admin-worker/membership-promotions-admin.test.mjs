import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { handleMembershipPromotionsAdmin, PRICES, PROMOTIONS_PATH } from "./src/membership-promotions-admin.js";
import { handlePaymentsWorkspacePage, wantsPaymentsWorkspace } from "./src/payments-workspace-page.js";
import { current, render } from "../scripts/build-payments-workspace-page.mjs";
import worker from "./src/admin-login-hero-worker.js";
import { SIGNUP_AMOUNT } from "../payments-worker/membership-line-binding.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const ORIGIN = "https://mmdbkk.com", NOW = Date.parse("2026-12-23T12:00:00+07:00"), OWNER = { id: "per", role: "owner" };
function bucket() {
  let object = null, version = 0;
  return { get: async () => object && { etag: object.etag, text: async () => object.text },
    put: async (_key, text, { onlyIf }) => (onlyIf.etagMatches ? object?.etag === onlyIf.etagMatches : !object) ? (object = { text, etag: "e" + (++version) }) : null };
}
const read = (env, actor = OWNER) => handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH + "?data=1"), env, actor, NOW);
const post = (env, body, { actor = OWNER, headers = { origin: ORIGIN, "content-type": "application/json" } } = {}) =>
  handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH, { method: "POST", headers, body: JSON.stringify(body) }), env, actor, NOW);
const draft = { action: "create", revision: 0, name: "ปีใหม่", audience: "signup", package_code: "standard", bonus: { unit: "days", amount: 30 }, first_day: "2027-01-01", last_day: "2027-01-31" };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test("owner schedules a promotion; an admin can only look; anyone else gets nothing", async () => {
  const env = { LINE_SLIP_EVIDENCE: bucket() };
  assert.equal((await post(env, draft, { actor: { id: "a", role: "admin" } })).status, 403);
  assert.equal((await post(env, draft, { headers: { origin: "https://evil.test", "content-type": "application/json" } })).status, 403);
  assert.equal((await post(env, draft, { headers: { origin: ORIGIN, "content-type": "text/plain" } })).status, 403);
  for (const actor of [null, { id: "p", role: "mms_partner" }]) assert.equal((await read(env, actor)).status, 403);
  const saved = await (await post(env, draft)).json();
  assert.deepEqual([saved.revision, saved.items[0].state, saved.log[0].actor], [1, "scheduled", "per"]);
  assert.equal((await post(env, { ...draft, package_code: "premium" })).status, 409, "a stale page cannot save");
  const seen = await (await read(env, { id: "a", role: "admin" })).json();
  assert.deepEqual([seen.can_edit, seen.items.length], [false, 1]);
});

test("the page states what a payment made now gets, built-in rule included", async () => {
  const env = { LINE_SLIP_EVIDENCE: bucket() };
  const before = await (await read(env)).json();
  assert.deepEqual(before.now.map(x => [x.audience, x.package_code, x.source, x.days, x.years]), [["signup", "standard", "built_in", 180, 0], ["signup", "premium", "built_in", 180, 0], ["renewal", "standard", "built_in", 180, 0], ["renewal", "premium", "built_in", 0, 1]]);
  await post(env, { ...draft, first_day: "2026-12-24", bonus: { unit: "none", amount: 0 } });
  const after = await (await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH + "?data=1"), env, OWNER, NOW + 86400000)).json();
  assert.deepEqual([after.now[0].source, after.now[0].days], ["scheduled", 0]);
});

test("shown prices are the prices approval accepts", () => {
  for (const [code, amount] of Object.entries(SIGNUP_AMOUNT)) assert.equal(PRICES.find(row => row.package_code === code).signup_thb, amount);
});

test("unreadable storage is an error, never an empty schedule", async () => {
  assert.equal((await read({})).status, 503);
  const env = { LINE_SLIP_EVIDENCE: { get: async () => ({ etag: "x", text: async () => "{" }), put: async () => assert.fail("must not overwrite") } };
  assert.equal((await read(env)).status, 503);
  assert.equal((await post(env, draft)).status, 503);
});

test("page: names are text, and a click sends the revision that was shown", async () => {
  const env = { LINE_SLIP_EVIDENCE: bucket() }, html = await (await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH), env, OWNER, NOW)).text();
  const sent = [], dom = new JSDOM(html, { url: ORIGIN + PROMOTIONS_PATH, runScripts: "dangerously", beforeParse(w) {
    w.fetch = async (url, init = {}) => { if (init.method === "POST") sent.push(JSON.parse(init.body));
      return handleMembershipPromotionsAdmin(new Request(ORIGIN + url, { ...init, headers: { ...init.headers, origin: ORIGIN } }), env, OWNER, NOW); };
  } });
  try {
    await tick();
    const d = dom.window.document, form = d.getElementById("form");
    assert.equal(d.getElementById("create").hidden, false);
    assert.equal(d.querySelectorAll("#prices tr").length, PRICES.length);
    form.elements.name.value = "ปีใหม่ & เพื่อน"; form.elements.first_day.value = "2027-01-01"; form.elements.last_day.value = "2027-01-31";
    form.dispatchEvent(new dom.window.Event("submit", { cancelable: true })); await tick();
    assert.equal(sent[0]?.revision, 0, d.getElementById("message").textContent);
    assert.equal(d.getElementById("message").textContent, "บันทึกโปรแล้ว");
    assert.match(d.getElementById("items").textContent, /ปีใหม่ & เพื่อน.*ยังไม่เริ่ม.*\+30 วัน/);
    const remove = () => d.querySelector("#items .danger");
    remove().click(); await tick(); assert.equal(sent.length, 1, "the first press only asks");
    remove().click(); await tick(); assert.deepEqual([sent[1].action, sent[1].revision], ["delete", 1]);
  } finally { dom.window.close(); }
});

test("payments page: built file is current, earlier views stay reachable, login comes first", async () => {
  assert.equal(current(), render(), "run node scripts/build-payments-workspace-page.mjs");
  const at = query => wantsPaymentsWorkspace(ORIGIN + "/internal/admin/payments" + query);
  assert.deepEqual(["", "?session_id=s", "?payment_ref=p", "?proof_id=p", "?view=held-images", "?mmd_worker_view=home", "?mmd_worker_view=existing"].map(at), [true, true, true, false, false, false, false]);
  const response = handlePaymentsWorkspacePage(new Request(ORIGIN + "/internal/admin/payments"));
  const html = await response.text();
  assert.match(html, /id="mmd-payment-review"/);
  assert.doesNotMatch(html, /<script[^>]+src=/, "no third-party script runs with an admin session");
  for (const path of ["/internal/admin/payments", PROMOTIONS_PATH, PROMOTIONS_PATH + "?data=1"]) {
    const gated = await worker.fetch(new Request(ORIGIN + path), {}, { waitUntil() {} });
    assert.equal(gated.status, 303, path);
    assert.match(gated.headers.get("location"), /\/internal\/admin\/login/);
  }
});
