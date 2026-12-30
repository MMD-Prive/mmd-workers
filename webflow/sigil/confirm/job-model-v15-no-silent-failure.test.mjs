// Behavioral regression tests for /sigil/confirm/job-model (EMs16 silent failure).
// Runs the mirrored Webflow runtime inside a vm with a minimal fake DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const RUNTIME = readFileSync(new URL("./job-model-v15-i18n.js", import.meta.url), "utf8");
const BUNDLED_RUNTIME = readFileSync(new URL("./job-model-runtime-v1.js", import.meta.url), "utf8").split("/* script: mmd-model-confirm-runtime-v15-1 */")[1].split("/* script: mmd-model-confirm-current-photo-v1 */")[0];
const GATE = readFileSync(new URL("./model-direct-first-job-gate-v1.js", import.meta.url), "utf8");

function b64url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}
const TOKEN = `${b64url({ kind: "model_confirm", role: "model", session_id: "sess_test_a97c529604a34602", payment_ref: "pay_x", payment_type: "deposit", iat: 1, exp: 9999999999 })}.sig`;

class FakeEl {
  constructor(tag = "div", attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.dataset = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.textContent = "";
    this.className = "";
    this.style = {};
    this._classes = new Set();
    this.classList = {
      add: (c) => this._classes.add(c),
      remove: (c) => this._classes.delete(c),
      toggle: (c, on) => { const v = on === undefined ? !this._classes.has(c) : Boolean(on); v ? this._classes.add(c) : this._classes.delete(c); return v; },
      contains: (c) => this._classes.has(c),
    };
    for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  hasAttribute(k) { return this.attributes.has(k); }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  async click() {
    if (this.disabled) return;
    for (const fn of this.listeners.click || []) await fn({ preventDefault() {}, target: this });
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...kids) { kids.forEach((k) => this.appendChild(k)); }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  insertBefore(child, ref) {
    child.parentNode = this;
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
    return child;
  }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; }
  closest() { return null; }
  focus() { this.focused = true; }
  querySelector(sel) { return this.find(sel)[0] || null; }
  querySelectorAll(sel) { return this.find(sel); }
  find(sel) {
    const out = [];
    const m = /^\[([a-z0-9-]+)\]$/i.exec(sel);
    const walk = (n) => n.children.forEach((c) => { if (m && c.hasAttribute(m[1])) out.push(c); walk(c); });
    walk(this);
    return out;
  }
  contains(node) { return this.children.some((c) => c === node || c.contains(node)); }
  get allText() { return [this.textContent, ...this.children.map((c) => c.allText)].join(" "); }
}

function buildRoot() {
  const root = new FakeEl("section", { id: "mmd-model-confirm-v15" });
  const names = ["data-m-pill", "data-m-status", "data-m-retry", "data-m-client", "data-m-type", "data-m-date", "data-m-time", "data-m-location", "data-m-vip-row", "data-m-vip", "data-m-map", "data-m-check", "data-m-confirm", "data-m-success"];
  const el = {};
  for (const name of names) {
    const tag = name === "data-m-check" ? "input" : name === "data-m-confirm" || name === "data-m-retry" ? "button" : "div";
    el[name] = root.appendChild(new FakeEl(tag, { [name]: "" }));
  }
  el["data-m-payout-card"] = root.appendChild(new FakeEl("section", { "data-m-payout-card": "" }));
  el.payoutRow = el["data-m-payout-card"].appendChild(new FakeEl("div", { "data-m-payout-row": "" }));
  el["data-m-payout"] = el.payoutRow.appendChild(new FakeEl("strong", { "data-m-payout": "" }));
  el["data-m-success"].hidden = true;
  el["data-m-retry"].hidden = true;
  return { root, el };
}

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body), json: async () => body };
}

function harness({ runtime = RUNTIME, routes = {}, token = TOKEN, ua = "Mozilla/5.0 Line/14.0.0", withRoot = true, readyState = "complete", sessionStore = new Map(), withGate = false, host = "mmdbkk.com" }) {
  const calls = [];
  const { root, el } = buildRoot();
  const body = new FakeEl("body");
  const head = new FakeEl("head");
  const docListeners = {};
  const replaced = [];
  const document = {
    readyState,
    body,
    head,
    documentElement: { lang: "th" },
    getElementById: (id) => (withRoot && id === "mmd-model-confirm-v15" ? root : null),
    querySelector: (sel) => {
      if (sel === "[data-mmd-direct-first-job-gate]") return body.children.find((c) => c.hasAttribute("data-mmd-direct-first-job-gate")) || null;
      if (sel === "[data-mmd-model-confirm-fallback]") return body.children.find((c) => c.hasAttribute("data-mmd-model-confirm-fallback")) || null;
      return null;
    },
    createElement: (tag) => new FakeEl(tag),
    addEventListener: (type, fn) => (docListeners[type] ||= []).push(fn),
  };
  const href = `https://${host}/sigil/confirm/job-model?t=${encodeURIComponent(token)}`;
  const location = { href, pathname: "/sigil/confirm/job-model", search: `?t=${encodeURIComponent(token)}`, replace: (u) => replaced.push(u) };
  const fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, href);
    const payload = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: url.pathname, origin: url.origin, payload, credentials: init.credentials });
    const route = routes[url.pathname];
    const next = Array.isArray(route) ? route.shift() : route;
    if (!next) throw new TypeError("Failed to fetch");
    if (next === "hang") return new Promise(() => {});
    if (next instanceof Error) throw next;
    if (next.wait) await next.wait;
    return jsonResponse(next.status, next.body);
  };
  const warnings = [];
  const context = {
    document, location, navigator: { userAgent: ua }, fetch, URL, URLSearchParams, AbortController, TextDecoder, Uint8Array, Intl, Date, Promise, JSON, Number, String, Boolean, Array, Object, Set, Map, Math, RegExp, Error, TypeError,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    setTimeout: (fn, ms) => setTimeout(fn, ms >= 1000 ? 5 : ms),
    clearTimeout,
    console: { warn: (...a) => warnings.push(a), log() {}, error() {} },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i?.detail; } },
    history: { state: null, replaceState() {} },
    localStorage: { getItem: () => "", setItem() {} },
    sessionStorage: { getItem: (k) => sessionStore.get(k) ?? null, setItem: (k, v) => sessionStore.set(k, v) },
  };
  context.window = context;
  context.Request = class { constructor(u) { this.url = u; } };
  vm.createContext(context);
  if (withGate) vm.runInContext(GATE, context);
  vm.runInContext(runtime, context);
  const fireReady = async () => { for (const fn of docListeners.DOMContentLoaded || []) fn(); await settle(); };
  return { root, el, body, calls, replaced, warnings, fireReady, sessionStore };
}

const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms));
// client_name (display name) and model_payout_thb (the model's own pay) are both shown to the model.
const DETAILS_OK = { status: 200, body: { ok: true, role: "model", client_name: "เชน - SVIP -", job_type: "private", job_date: "2026-10-02", start_time: "19:00", end_time: "21:00", location_name: "Hotel", model_payout_thb: 17500, confirmation_revision: "rev123", already_confirmed: false, model_acknowledged_at: null } };
const feedback = (h) => h.root.querySelector("[data-m-confirm-feedback]");
const diag = (h) => h.root.querySelector("[data-m-diag]");
const status = (h) => h.el["data-m-status"];

test("valid model confirm: one tap shows loading then success and sends revision", async () => {
  const h = harness({ routes: { "/v1/confirm/details": DETAILS_OK, "/v1/confirm/ack": { status: 200, body: { ok: true, idempotent: false } } } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "ready");
  const confirm = h.el["data-m-confirm"];
  assert.equal(confirm.disabled, false);
  assert.equal(confirm.getAttribute("aria-disabled"), "false");
  assert.equal(confirm.textContent, "ยืนยันตัวตนและรับงาน");
  assert.equal(h.el["data-m-check"].hidden, true);
  assert.equal(h.el["data-m-check"].checked, false);
  assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 0);
  const pending = confirm.click();
  assert.equal(confirm.textContent, "กำลังยืนยัน…");
  assert.equal(confirm.getAttribute("aria-busy"), "true");
  await pending;
  await settle();
  const ack = h.calls.find((c) => c.path === "/v1/confirm/ack");
  assert.deepEqual(ack.payload, { t: TOKEN, expected_role: "model", confirmation_revision: "rev123" });
  assert.equal(h.root.dataset.mmdState, "confirmed");
  assert.equal(h.el["data-m-success"].hidden, false);
  assert.equal(confirm.textContent, "ยืนยันแล้ว");
});

test("expired token shows model-safe expiry copy, no retry, and owner-safe reference", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 410, body: { ok: false, error: "confirmation_token_expired" } } } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "load_failed");
  assert.match(status(h).textContent, /หมดอายุ/);
  assert.equal(h.el["data-m-retry"].hidden, true);
  assert.match(diag(h).textContent, /MC-D410-confirmation_token_expired-a34602-\d{4}/);
});

test("missing session shows not-found copy with reference", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 404, body: { ok: false, error: "session_not_found" } } } });
  await settle();
  assert.match(status(h).textContent, /ไม่พบงานนี้/);
  assert.match(diag(h).textContent, /MC-D404-session_not_found/);
});

test("missing payment_ref (invalid subject) shows bad-link copy with reference", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 401, body: { ok: false, error: "invalid_confirmation_token_subject" } } } });
  await settle();
  assert.match(status(h).textContent, /ลิงก์นี้ไม่สมบูรณ์/);
  assert.match(diag(h).textContent, /MC-D401-invalid_confirmation_token_subject/);
});

test("replaced / inactive link is explained instead of a generic failure", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 401, body: { ok: false, error: "confirmation_token_not_active" } } } });
  await settle();
  assert.match(status(h).textContent, /ลิงก์ล่าสุด/);
});

test("already confirmed shows รับทราบแล้ว and never posts ack", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 200, body: { ...DETAILS_OK.body, already_confirmed: true, model_acknowledged_at: "2026-09-24T11:31:39.146Z" } } } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "already_confirmed");
  assert.equal(h.el["data-m-pill"].textContent, "รับทราบแล้ว");
  assert.equal(h.el["data-m-success"].hidden, false);
  assert.equal(h.el["data-m-confirm"].disabled, true);
  await h.el["data-m-confirm"].click();
  assert.equal(h.calls.filter((c) => c.path === "/v1/confirm/ack").length, 0);
});

test("confirm POST failure shows a visible error next to the button with a reference code", async () => {
  const h = harness({ routes: { "/v1/confirm/details": DETAILS_OK, "/v1/confirm/ack": { status: 503, body: { ok: false, error: "airtable_request_failed" } } } });
  await settle();
  h.el["data-m-check"].checked = true;
  await h.el["data-m-confirm"].click();
  await settle();
  assert.equal(h.root.dataset.mmdState, "confirm_failed");
  assert.equal(feedback(h).hidden, false);
  assert.ok(feedback(h).classList.contains("is-error"));
  assert.match(feedback(h).textContent, /ตรวจสถานะงานกับ MMD ก่อนกดยืนยันซ้ำ/);
  assert.match(diag(h).textContent, /MC-A503-airtable_request_failed/);
  assert.equal(h.el["data-m-confirm"].textContent, "ยืนยันตัวตนและรับงาน");
  assert.equal(h.el["data-m-confirm"].disabled, false, "model can retry the confirm");
});

test("confirm network failure is visible, not silent", async () => {
  const h = harness({ routes: { "/v1/confirm/details": DETAILS_OK } });
  await settle();
  h.el["data-m-check"].checked = true;
  await h.el["data-m-confirm"].click();
  await settle();
  assert.match(feedback(h).textContent, /ตรวจสถานะงานกับ MMD ก่อนกดยืนยันซ้ำ/);
  assert.match(diag(h).textContent, /MC-A000-network_error/);
});

test("details changed on ack reloads details and asks the model to confirm again", async () => {
  const h = harness({ routes: {
    "/v1/confirm/details": [DETAILS_OK, { status: 200, body: { ...DETAILS_OK.body, confirmation_revision: "rev456" } }],
    "/v1/confirm/ack": { status: 409, body: { ok: false, error: "confirmation_details_changed_reload_required" } },
  } });
  await settle();
  h.el["data-m-check"].checked = true;
  await h.el["data-m-confirm"].click();
  await settle();
  assert.equal(h.calls.filter((c) => c.path === "/v1/confirm/details").length, 2);
  assert.equal(h.root.dataset.mmdState, "ready");
  assert.match(status(h).textContent, /เพิ่งถูกอัปเดต/);
});

test("a hanging details request ends in a visible timeout with retry", async () => {
  const h = harness({ routes: { "/v1/confirm/details": ["hang", DETAILS_OK] } });
  await settle(80);
  assert.equal(h.root.dataset.mmdState, "load_failed");
  assert.match(status(h).textContent, /ตอบช้า/);
  assert.equal(h.el["data-m-retry"].hidden, false);
  await h.el["data-m-retry"].click();
  await settle();
  assert.equal(h.root.dataset.mmdState, "ready");
});

test("no customer payment amount, rate, token or payment ref leaks into model-visible diagnostics", async () => {
  const h = harness({ routes: { "/v1/confirm/details": DETAILS_OK, "/v1/confirm/ack": { status: 500, body: { ok: false, error: "confirmation_ack_failed" } } } });
  await settle();
  h.el["data-m-check"].checked = true;
  await h.el["data-m-confirm"].click();
  await settle();
  const text = `${diag(h).textContent} ${JSON.stringify(h.warnings)} ${h.root.dataset.mmdDiag}`;
  assert.doesNotMatch(text, /17500|17,500|pay_|sig\b|THB|amount|price/i);
  assert.ok(!text.includes(TOKEN));
});

test("missing root never exits silently", async () => {
  const h = harness({ routes: {}, withRoot: false });
  await settle();
  const box = h.body.children.find((c) => c.hasAttribute("data-mmd-model-confirm-fallback"));
  assert.ok(box, "fallback notice rendered");
  assert.match(box.allText, /MC-ROOT/);
});

test("runtime pasted in <head> waits for DOMContentLoaded instead of exiting", async () => {
  const h = harness({ routes: { "/v1/confirm/details": DETAILS_OK }, readyState: "loading", withRoot: false });
  assert.equal(h.calls.length, 0);
  assert.equal(h.body.children.length, 0);
  await h.fireReady();
  assert.ok(h.body.children.find((c) => c.hasAttribute("data-mmd-model-confirm-fallback")), "after DOM ready it renders, never silent");
});

test("gate: mobile first 401 redirects to LINE Mini App once; a bounce back within the window shows a manual screen instead of looping", async () => {
  const store = new Map();
  const unauth = { status: 401, body: { ok: false, error: "model_session_required" } };
  const h1 = harness({ withGate: true, ua: "Mozilla/5.0 iPhone", sessionStore: store, routes: { "/v1/model/direct-job-gate/status": unauth } });
  await settle();
  assert.equal(h1.replaced.length, 1);
  assert.match(h1.replaced[0], /miniapp\.line\.me/);
  assert.equal(h1.root.dataset.mmdState, "gate");
  const firstOverlay = h1.body.children.find((c) => c.hasAttribute("data-mmd-direct-first-job-gate"));
  assert.ok(firstOverlay, "manual fallback is visible even if navigation does not leave the page");
  assert.match(firstOverlay.allText, /เปิดใน MY MODEL/);
  assert.equal(h1.calls.filter(c => c.path === "/v1/confirm/details").length, 0, "no details read before LINE identity succeeds");

  const h2 = harness({ withGate: true, ua: "Mozilla/5.0 iPhone", sessionStore: store, routes: { "/v1/model/direct-job-gate/status": unauth } });
  await settle();
  assert.equal(h2.replaced.length, 0, "no second automatic redirect");
  const overlay = h2.body.children.find((c) => c.hasAttribute("data-mmd-direct-first-job-gate"));
  assert.ok(overlay);
  assert.match(overlay.allText, /MC-G-model_session_required/);
  assert.match(overlay.allText, /เปิดใน MY MODEL/);
  assert.equal(h2.root.dataset.mmdState, "gate");
});

test("gate: inside LIFF a missing session shows a manual screen, never an automatic loop", async () => {
  const h = harness({ withGate: true, ua: "Mozilla/5.0 Line/14.0.0 LIFF", routes: { "/v1/model/direct-job-gate/status": { status: 401, body: { ok: false, error: "model_session_expired" } } } });
  await settle();
  assert.equal(h.replaced.length, 0);
  assert.ok(h.body.children.find((c) => c.hasAttribute("data-mmd-direct-first-job-gate")));
});

test("gate: first private job requiring rules leaves the loading state without reading details", async () => {
  const h = harness({ withGate: true, routes: {
    "/v1/model/direct-job-gate/status": { status: 200, body: { ok: true, applies: true, required: true, rules_url: "https://mmdbkk.com/rules/model/private/job-day" } },
    "/v1/confirm/details": DETAILS_OK,
  } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "gate");
  assert.equal(h.el["data-m-pill"].textContent, "");
  assert.ok(h.body.children.find(c => c.hasAttribute("data-mmd-direct-first-job-gate")));
  assert.equal(h.calls.filter(c => c.path === "/v1/confirm/details").length, 0);
  assert.equal(h.el["data-m-confirm"].disabled, true);
});

test("gate: failed preflight is not cached, so retry can recover", async () => {
  const ok = { status: 200, body: { ok: true, applies: false, required: false } };
  const h = harness({ withGate: true, routes: { "/v1/model/direct-job-gate/status": [new TypeError("Failed to fetch"), ok], "/v1/confirm/details": DETAILS_OK } });
  await settle();
  const overlay = h.body.children.find((c) => c.hasAttribute("data-mmd-direct-first-job-gate"));
  assert.match(overlay.allText, /MC-G-direct_job_gate_network/);
  h.body.children.splice(h.body.children.indexOf(overlay), 1);
  await h.el["data-m-retry"].click();
  await settle();
  assert.equal(h.calls.filter((c) => c.path === "/v1/model/direct-job-gate/status").length, 2);
  assert.equal(h.root.dataset.mmdState, "ready");
});

test("model page shows the actual client display name and the model's own payout, never payment or customer-amount data", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 200, body: { ...DETAILS_OK.body, payment_ref: "pay_leak", payment_status: "partial", amount_thb: 40500 } } } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "ready");
  assert.equal(h.el["data-m-client"].textContent, "เชน - SVIP -");
  assert.notEqual(h.el["data-m-client"].textContent, "ลูกค้า MMD");
  assert.equal(h.el["data-m-payout-card"].hidden, false);
  assert.match(h.el["data-m-payout"].textContent, /17,500 THB/);
  assert.equal(h.root.dataset.mmdPayout, "ok");
  const visible = h.root.allText;
  for (const leak of ["pay_leak", "partial", "40,500", "40500", "deposit"]) {
    assert.equal(visible.includes(leak), false, `model page leaked ${leak}`);
  }
});

test("missing client name falls back to a dash instead of a blank or a fake name", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 200, body: { ...DETAILS_OK.body, client_name: "" } } } });
  await settle();
  assert.equal(h.el["data-m-client"].textContent, "—");
});


test("model confirmation lists reconciled PN and MK payout parts under the total", async () => {
  const h = harness({ routes: { "/v1/confirm/details": { status: 200, body: { ...DETAILS_OK.body,
    job_type: "PN:mk", model_payout_thb: 11500,
    model_payout_breakdown: [{ label: "PN", amount_thb: 10000 }, { label: "MK", amount_thb: 1500 }] } } } });
  await settle();
  const breakdown = h.el["data-m-payout-card"].querySelector("[data-m-payout-breakdown]");
  assert.ok(breakdown);
  for (const text of ["PN", "10,000 THB", "MK", "1,500 THB"]) assert.ok(breakdown.allText.includes(text), text);
  assert.equal(h.el["data-m-type"].textContent, "PN · MK");
});

test("missing model payout shows the clear warning and keeps the rate row visible", async () => {
  const body = { ...DETAILS_OK.body, model_payout_thb: null };
  const h = harness({ routes: { "/v1/confirm/details": { status: 200, body } } });
  await settle();
  assert.equal(h.root.dataset.mmdPayout, "missing");
  const warn = h.root.querySelector("[data-m-paywarn]");
  assert.ok(warn, "warning rendered");
  assert.equal(warn.hidden, false);
  assert.equal(warn.textContent, "ยังไม่พบเรทถึงตัว Model — ขอให้ MMD ระบุเรทก่อนกดยืนยัน");
  assert.equal(h.el["data-m-payout-card"].hidden, false);
  assert.equal(h.el["data-m-payout"].textContent, "—");
  assert.equal(h.el["data-m-confirm"].disabled, true);
  await h.el["data-m-confirm"].click();
  assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 0);
});


test("gate: ordinary LINE in-app browser never stalls on loading when Mini App navigation stays on page", async () => {
  const h = harness({ withGate: true, ua: "Mozilla/5.0 iPhone Line/15.0.0", routes: { "/v1/model/direct-job-gate/status": { status: 401, body: { ok: false, error: "model_session_required" } } } });
  await settle();
  const overlay = h.body.children.find(c => c.hasAttribute("data-mmd-direct-first-job-gate"));
  assert.ok(overlay);
  assert.match(overlay.allText, /หาก LINE ไม่เปิดอัตโนมัติ/);
  assert.match(overlay.allText, /เปิดใน MY MODEL/);
  assert.equal(h.root.dataset.mmdState, "gate");
  assert.equal(h.calls.some(c => c.path === "/v1/confirm/details"), false);
  assert.equal(h.replaced.length, 1);
  const handoff = new URL(h.replaced[0]);
  const returnTo = new URL(handoff.searchParams.get("return_to"), "https://mmdbkk.com");
  assert.equal(returnTo.pathname, "/sigil/confirm/job-model");
  assert.equal(returnTo.searchParams.get("t"), TOKEN);
  // MY MODEL, selected-job handoff and the Job Day gate accept a return_to with
  // exactly one query key (t); language travels on the Mini App URL instead.
  assert.deepEqual([...returnTo.searchParams.keys()], ["t"]);
  assert.equal(handoff.searchParams.get("lang"), "th");
});


test("www Webflow confirmation checks the host-only session on canonical apex before releasing details", async () => {
  const h = harness({ host: "www.mmdbkk.com", withGate: true, routes: {
    "/v1/model/direct-job-gate/status": { status: 200, body: { ok: true, required: false } },
    "/v1/confirm/details": DETAILS_OK,
  } });
  await settle();
  const gate = h.calls.find(c => c.path === "/v1/model/direct-job-gate/status");
  assert.equal(gate.origin, "https://mmdbkk.com");
  assert.equal(gate.credentials, "include");
  assert.equal(h.root.dataset.mmdState, "ready");
  assert.equal(h.replaced.length, 0);
});

const ACK_STORE = "mmd_model_ack_receipts_v1";
const RECEIPT_ID = "11111111-1111-4111-8111-111111111111";

test("ack rejection displays backend reference and stores only bounded sanitized metadata", async () => {
  const sessionStore = new Map([[ACK_STORE, JSON.stringify(Array.from({length:15}, () => ({schema:"mmd_model_ack_browser_receipt_v1", code:"RAW_SECRET", token:TOKEN})))]]);
  const h = harness({ sessionStore, routes: { "/v1/confirm/details": DETAILS_OK, "/v1/confirm/ack": {
    status:410, body:{ok:false,error:"confirmation_token_expired", token:TOKEN, receipt:{request_id:RECEIPT_ID, raw:"RAW_SECRET"}}
  }}});
  await settle(); h.el["data-m-check"].checked = true; await h.el["data-m-confirm"].click();
  assert.match(feedback(h).textContent, /หมดอายุ/);
  assert.ok(diag(h).textContent.includes(RECEIPT_ID));
  const saved = JSON.parse(sessionStore.get(ACK_STORE));
  assert.equal(saved.length, 10);
  assert.equal(saved.at(-1).request_id, RECEIPT_ID);
  assert.equal(saved.at(-1).outcome, "rejected");
  assert.equal(saved.at(-1).code, "confirmation_token_expired");
  assert.deepEqual(Object.keys(saved.at(-1)).sort(), ["schema","timestamp","request_id","status","code","outcome"].sort());
  assert.doesNotMatch(sessionStore.get(ACK_STORE), /RAW_SECRET|payment_ref|"token"|pay_x|client_name/);
  assert.equal(h.calls.filter(c=>c.path==="/v1/confirm/ack").length,1);
});

test("successful ack stores the same backend reference without exposing the response payload", async () => {
  const h=harness({routes:{"/v1/confirm/details":DETAILS_OK,"/v1/confirm/ack":{status:200,body:{ok:true,receipt:{request_id:RECEIPT_ID},private_notes:"SECRET"}}}});
  await settle(); h.el["data-m-check"].checked=true; await h.el["data-m-confirm"].click();
  assert.equal(h.root.dataset.mmdState,"confirmed");
  const saved=JSON.parse(h.sessionStore.get(ACK_STORE));
  assert.equal(saved.length,1); assert.equal(saved[0].outcome,"success");
  assert.equal(saved[0].request_id,RECEIPT_ID);
  assert.doesNotMatch(h.sessionStore.get(ACK_STORE),/SECRET|private_notes/);
});

test("timeout, malformed success, and raw error retain unknown result without automatic resubmission or secret logs", async () => {
  for(const response of ["hang",{status:200,body:{message:"RAW_SECRET"}},{status:503,body:{ok:false,error:"RAW_SECRET",receipt:{request_id:"RAW_SECRET"}}}]) {
    const h=harness({routes:{"/v1/confirm/details":DETAILS_OK,"/v1/confirm/ack":response}});
    await settle(); h.el["data-m-check"].checked=true;
    await Promise.all([h.el["data-m-confirm"].click(),h.el["data-m-confirm"].click()]);
    await settle();
    assert.equal(h.root.dataset.mmdState,"confirm_failed");
    assert.match(feedback(h).textContent,/ตรวจสถานะงานกับ MMD/);
    const saved=JSON.parse(h.sessionStore.get(ACK_STORE));
    assert.equal(saved.length,1); assert.equal(saved[0].outcome,"unknown");
    assert.equal(h.calls.filter(c=>c.path==="/v1/confirm/ack").length,1);
    assert.doesNotMatch(JSON.stringify(saved)+JSON.stringify(h.warnings)+diag(h).textContent,/RAW_SECRET/);
  }
});

test("restricted receipt storage cannot turn a successful acknowledgement into failure", async () => {
  const h=harness({ sessionStore:{ get(){throw new Error("blocked")},set(){throw new Error("blocked")} },
    routes:{"/v1/confirm/details":DETAILS_OK,"/v1/confirm/ack":{status:200,body:{ok:true,receipt:{request_id:RECEIPT_ID}}}} });
  await settle(); h.el["data-m-check"].checked=true; await h.el["data-m-confirm"].click();
  assert.equal(h.root.dataset.mmdState,"confirmed");
  assert.equal(h.calls.filter(c=>c.path==="/v1/confirm/ack").length,1);
});

test("a late success after timeout never replaces the unknown receipt or submits again", async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const h = harness({routes:{"/v1/confirm/details":DETAILS_OK,"/v1/confirm/ack":{wait,status:200,body:{ok:true,receipt:{request_id:RECEIPT_ID}}}}});
  await settle(); h.el["data-m-check"].checked=true; await h.el["data-m-confirm"].click();
  const before = h.sessionStore.get(ACK_STORE);
  assert.equal(JSON.parse(before)[0].outcome,"unknown");
  release(); await settle();
  assert.equal(h.sessionStore.get(ACK_STORE),before);
  assert.equal(h.root.dataset.mmdState,"confirm_failed");
  assert.equal(h.calls.filter(c=>c.path==="/v1/confirm/ack").length,1);
});


test("backend unknown survives 4xx responses in browser receipt and asks to check status without automatic retry", async () => {
  const cases = [
    { status: 401, error: "confirmation_ack_failed" },
    { status: 409, error: "confirmation_details_changed_reload_required" },
  ];
  for (const item of cases) {
    const h = harness({ routes: {
      "/v1/confirm/details": DETAILS_OK,
      "/v1/confirm/ack": { status: item.status, body: {
        ok: false, error: item.error,
        receipt: { request_id: RECEIPT_ID, stage: "write", outcome: "unknown", token: TOKEN, raw: "RAW_SECRET" }
      } }
    } });
    await settle();
    h.el["data-m-check"].checked = true;
    await h.el["data-m-confirm"].click();
    await settle();
    const saved = JSON.parse(h.sessionStore.get(ACK_STORE));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].outcome, "unknown");
    assert.equal(saved[0].status, item.status);
    assert.equal(saved[0].request_id, RECEIPT_ID);
    assert.match(feedback(h).textContent, /ตรวจสถานะงานกับ MMD ก่อนกดยืนยันซ้ำ/);
    assert.ok(diag(h).textContent.includes(RECEIPT_ID));
    assert.equal(h.root.dataset.mmdState, "confirm_failed");
    assert.equal(h.el["data-m-check"].checked, true);
    assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 1);
    assert.equal(h.calls.filter(c => c.path === "/v1/confirm/details").length, 1, "unknown must not trigger a revision reload");
    assert.doesNotMatch(h.sessionStore.get(ACK_STORE) + JSON.stringify(h.warnings), /RAW_SECRET|"token"|"raw"/);
  }
});

test("backend outcome allowlist never promotes an error response to success", async () => {
  for (const outcome of ["rejected", "success", "RAW_SECRET", { value: "unknown" }, undefined]) {
    const h = harness({ routes: {
      "/v1/confirm/details": DETAILS_OK,
      "/v1/confirm/ack": { status: 410, body: {
        ok: false, error: "confirmation_token_expired", receipt: { request_id: RECEIPT_ID, outcome }
      } }
    } });
    await settle();
    h.el["data-m-check"].checked = true;
    await h.el["data-m-confirm"].click();
    const saved = JSON.parse(h.sessionStore.get(ACK_STORE));
    assert.equal(saved[0].outcome, "rejected");
    assert.match(feedback(h).textContent, /หมดอายุ/);
    assert.equal(h.root.dataset.mmdState, "confirm_failed");
    assert.doesNotMatch(h.sessionStore.get(ACK_STORE), /RAW_SECRET/);
    assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 1);
  }
});

for (const [name, runtime] of [["source", RUNTIME], ["Webflow bundle", BUNDLED_RUNTIME]]) {
 test(`${name}: authenticated LINE return allows exactly one acceptance action, with current map and revision`, async () => {
  const h = harness({ runtime, withGate: true, routes: {
    "/v1/model/direct-job-gate/status": { status: 200, body: { ok: true, applies: true, required: false } },
    "/v1/confirm/details": { ...DETAILS_OK, body: { ...DETAILS_OK.body, location_name: "Updated hotel", google_map_url: "https://maps.app.goo.gl/test-location" } },
    "/v1/confirm/ack": { status: 200, body: { ok: true } },
  } });
  await settle();
  assert.equal(h.root.dataset.mmdState, "ready");
  assert.equal(h.el["data-m-map"].href, "https://maps.app.goo.gl/test-location");
  assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 0);
  await Promise.all([h.el["data-m-confirm"].click(), h.el["data-m-confirm"].click()]);
  assert.equal(h.root.dataset.mmdState, "confirmed");
  assert.equal(h.calls.filter(c => c.path === "/v1/confirm/ack").length, 1);
  assert.equal(h.calls.find(c => c.path === "/v1/confirm/ack").payload.confirmation_revision, "rev123");
});
}
