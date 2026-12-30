import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { handleMembershipPromotionsAdmin, PRICES, PROMOTIONS_PATH } from "./src/membership-promotions-admin.js";
import { handlePaymentsWorkspacePage, wantsPaymentsWorkspace } from "./src/payments-workspace-page.js";
import { current, render } from "../scripts/build-payments-workspace-page.mjs";
import worker from "./src/admin-login-hero-worker.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const ORIGIN = "https://mmdbkk.com", NOW = Date.parse("2026-12-23T12:00:00+07:00"), OWNER = { id: "per", role: "owner" };
function bucket() {
  let object = null, version = 0;
  return { get: async () => object && { etag: object.etag, text: async () => object.text },
    put: async (_key, text, { onlyIf }) => (onlyIf.etagMatches ? object?.etag === onlyIf.etagMatches : !object) ? (object = { text, etag: "e" + (++version) }) : null };
}
function packages() {
  const rows = { standard: { code: "standard", price: 1199, renew_price: 1000 }, premium: { code: "premium", price: 2999, renew_price: 2500 } };
  const table = { rows, down: false, async fetch(request) {
    if (table.down) return new Response("", { status: 500 });
    const url = new URL(request.url), id = url.pathname.split("/")[4];
    if (request.method === "PATCH") { Object.assign(rows[id], (await request.json()).fields); return Response.json({ id }); }
    const code = /"(\w+)"/.exec(url.searchParams.get("filterByFormula"))[1];
    return Response.json({ records: [{ id: code, fields: { ...rows[code] } }] });
  } };
  return table;
}
const store = () => ({ LINE_SLIP_EVIDENCE: bucket(), AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "app", AIRTABLE_HTTP: packages() });
const read = (env, actor = OWNER) => handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH + "?data=1"), env, actor, NOW);
const post = (env, body, { actor = OWNER, headers = { origin: ORIGIN, "content-type": "application/json" } } = {}) =>
  handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH, { method: "POST", headers, body: JSON.stringify(body) }), env, actor, NOW);
const draft = { action: "create", revision: 0, name: "ปีใหม่", audience: "signup", package_code: "standard", bonus: { unit: "days", amount: 30 }, first_day: "2027-01-01", last_day: "2027-01-31" };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test("owner schedules a promotion; an admin can only look; anyone else gets nothing", async () => {
  const env = store();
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
  const env = store();
  const before = await (await read(env)).json();
  assert.deepEqual(before.now.map(x => [x.audience, x.package_code, x.source, x.days, x.years]), [["signup", "standard", "built_in", 180, 0], ["signup", "premium", "built_in", 180, 0], ["renewal", "standard", "built_in", 180, 0], ["renewal", "premium", "built_in", 0, 1]]);
  await post(env, { ...draft, first_day: "2026-12-24", bonus: { unit: "none", amount: 0 } });
  const after = await (await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH + "?data=1"), env, OWNER, NOW + 86400000)).json();
  assert.deepEqual([after.now[0].source, after.now[0].days], ["scheduled", 0]);
});

const setPrice = (revision, audience, package_code, amount_thb) => ({ action: "set_price", revision, audience, package_code, amount_thb });
test("a new price reaches the signup table, and only the owner can set one", async () => {
  const env = store(), rows = env.AIRTABLE_HTTP.rows;
  assert.equal((await post(env, setPrice(0, "signup", "standard", 1290), { actor: { id: "a", role: "admin" } })).status, 403);
  const saved = await (await post(env, setPrice(0, "signup", "standard", 1290))).json();
  assert.deepEqual([rows.standard.price, rows.standard.renew_price], [1290, 1000]);
  assert.deepEqual(saved.prices.map(row => [row.package_code, row.signup_thb, row.renewal_thb, row.renewal_special_thb, row.min_spend_thb, row.pending]),
    [["mmd_member", 690, 590, 490, 5000, false], ["standard", 1290, 1000, null, 10000, false], ["premium", 2999, 2500, null, 20000, false], ["elite", 4990, 4490, 3990, 20000, false], ["red_card", 11499, 10499, 9499, 50000, false]]);
  assert.deepEqual([saved.log[0].action, saved.log[0].price.from_thb, saved.log[0].price.amount_thb], ["set_price", 1199, 1290]);
  assert.equal((await post(env, setPrice(1, "renewal", "premium", 2700))).status, 200);
  assert.deepEqual([rows.premium.price, rows.premium.renew_price], [2999, 2700]);
  for (const [audience, code, amount, error] of [["signup", "premium", 1290, "price_means_another_package"], ["signup", "standard", 1000, "price_means_another_package"],
    ["signup", "standard", 1290.5, "price_invalid"], ["renewal_special", "standard", 900, "package_invalid"], ["renewal_special", "elite", 4600, "special_above_regular"]]) {
    assert.equal((await (await post(env, setPrice(2, audience, code, amount))).json()).error, error);
  }
});

test("a price that did not reach the signup table is shown as such and can be finished", async () => {
  const env = store(), table = env.AIRTABLE_HTTP;
  table.down = true;
  assert.equal((await (await post(env, setPrice(0, "signup", "standard", 1290))).json()).error, "packages_unavailable");
  table.down = false;
  const seen = (await (await read(env)).json()).prices[1];
  assert.deepEqual([seen.signup_thb, seen.shown_thb, seen.pending], [1290, 1199, true]);
  assert.equal((await post(env, setPrice(1, "signup", "standard", 1290))).status, 200);
  assert.deepEqual([(await (await read(env)).json()).prices[1].pending, table.rows.standard.price], [false, 1290]);
});

test("unreadable storage is an error, never an empty schedule", async () => {
  assert.equal((await read({})).status, 503);
  const env = { LINE_SLIP_EVIDENCE: { get: async () => ({ etag: "x", text: async () => "{" }), put: async () => assert.fail("must not overwrite") } };
  assert.equal((await read(env)).status, 503);
  assert.equal((await post(env, draft)).status, 503);
});

test("page: names are text, and a click sends the revision that was shown", async () => {
  const env = store(), html = await (await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH), env, OWNER, NOW)).text();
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

test("the owner changes Elite, Red Card and the spend rule from the page", async () => {
  const env = store(), html = await (await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH), env, OWNER, NOW)).text();
  assert.equal((await post(env, { action: "set_spend", revision: 0, package_code: "elite", min_spend_thb: 1 }, { actor: { id: "a", role: "admin" } })).status, 403);
  const dom = new JSDOM(html, { url: ORIGIN + PROMOTIONS_PATH, runScripts: "dangerously", beforeParse(w) {
    w.fetch = async (url, init = {}) => handleMembershipPromotionsAdmin(new Request(ORIGIN + url, { ...init, headers: { ...init.headers, origin: ORIGIN } }), env, OWNER, NOW);
  } });
  try {
    await tick();
    const d = dom.window.document, submit = async (id, values) => {
      const form = d.getElementById(id);
      for (const [name, value] of Object.entries(values)) form.elements[name].value = value;
      for (let press = 0; press < 2; press++) { form.dispatchEvent(new dom.window.Event("submit", { cancelable: true })); await tick(); }
      return d.getElementById("message").textContent;
    };
    assert.equal(await submit("price-form", { lane: "signup:red_card", amount: "11990" }), "เปลี่ยนราคา สมัครใหม่ Red Card แล้ว");
    assert.equal(await submit("spend-form", { package_code: "elite", amount: "15000" }), "เปลี่ยนเกณฑ์ Elite แล้ว");
    assert.match(d.getElementById("log").textContent, /เปลี่ยนเกณฑ์ยอดใช้บริการ · Elite 20,000 → 15,000.*Red Card 11,499 → 11,990/s);
    assert.match(d.getElementById("prices").textContent, /Elite4,9904,4903,99015,000/);
  } finally { dom.window.close(); }
});
