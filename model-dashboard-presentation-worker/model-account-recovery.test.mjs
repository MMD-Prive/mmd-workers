import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { CookieJar, JSDOM } from "jsdom";
import { attachModelAccountRecovery, modelAccountResetResponse } from "./src/model-account-recovery.js";
import { modelLiffDigitalBootstrapHtml } from "./src/model-liff-digital-shell.js";

const ORIGIN = "https://mmdbkk.com";
const ROOT = "/sigil/model/dashboard/r5-qa";
const VERIFY = `${ORIGIN}${ROOT}?flow=verify`;
const RESET = `${ORIGIN}${ROOT}`;
const SUCCESS = { ok: true, action: "model_browser_session_cleared" };
const REVIEW = { ok: false, state: "identity_review_required", error: "identity_review_required" };
const TOKEN = "SYNTHETIC_IDENTITY_FOR_OFFLINE_TEST_ONLY";
const CLEAR_COOKIES = [
  "mmd_model_session_v1=; Path=/v1/model; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
  "mmd_liff_boot=; Path=/; Max-Age=0; Secure; SameSite=Lax",
  "mmd_model_selected_job=; Path=/sigil/model/dashboard; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
  "mmd_model_selected_job_session=; Path=/sigil/model/dashboard; Max-Age=0; HttpOnly; Secure; SameSite=Lax",
];
const cookiesOf = response => response.headers.getSetCookie?.()
  ?? (response.headers.get("set-cookie") || "").split(/,\s*(?=[^;,=]+=[^;,]*)/).filter(Boolean);
const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const resetRequest = (url = RESET, options = {}) => new Request(url, {
  method: "POST",
  headers: { origin: new URL(url).origin, "x-mmd-account-action": "restart" },
  ...options,
});
const config = { enabled: true, origin: ORIGIN, path: new URL(RESET).pathname };
const options = { enabled: true, verifyUrl: VERIFY, resetUrl: RESET };
const bootstrap = overrides => modelLiffDigitalBootstrapHtml({
  liffId: "2010864854-N34SgCqq", fallback: VERIFY,
  sdk: "https://static.line-scdn.net/liff/edge/2/sdk.js",
  environment: "published", mode: "primary", foldAfterVerify: true,
  ...overrides,
});
const tick = () => new Promise(resolve => setImmediate(resolve));
async function flush() { await tick(); await tick(); }

function harness(t, {
  chooseAccount = false,
  inClient = false,
  exchangeStatus = 202,
  exchangeBody = REVIEW,
  pendingExchange = false,
  resetStatus = 200,
  resetBody = SUCCESS,
  resetError = false,
  resetInvalidJson = false,
  resetStall = "",
  omitRecoveryNodes = false,
} = {}) {
  const html = attachModelAccountRecovery(bootstrap(), { ...options, chooseAccount });
  const dom = new JSDOM(html, { url: VERIFY });
  t.after(() => dom.window.close());
  const document = dom.window.document;
  if (omitRecoveryNodes) {
    const getElementById = document.getElementById.bind(document);
    document.getElementById = id => id.startsWith("model-account-") ? null : getElementById(id);
  }
  const events = [], exchanges = [], resets = [], redirects = [], logins = [], external = [], timers = new Map();
  let timerId = 0, releaseOld, releaseReset;
  const deferred = pendingExchange ? new Promise(resolve => { releaseOld = resolve; }) : null;
  const fetchMock = (url, init = {}) => {
    if (new URL(String(url), ORIGIN).pathname === "/v1/model/liff/exchange") {
      events.push("exchange"); exchanges.push({ url, init });
      return deferred || Promise.resolve(response(exchangeStatus, exchangeBody));
    }
    assert.equal(String(url), RESET, "account reset must use its fixed configured URL");
    events.push("reset"); resets.push({ url, init });
    if (resetError) return Promise.reject(new Error("synthetic reset unavailable"));
    if (resetInvalidJson) return Promise.resolve({ status: 200, ok: true, json: async () => { throw new SyntaxError("synthetic invalid reset JSON"); } });
    if (resetStall === "headers") return new Promise(resolve => { releaseReset = () => resolve(response(resetStatus, resetBody)); });
    if (resetStall === "body") return Promise.resolve({ status: resetStatus, ok: true, json: () => new Promise(resolve => { releaseReset = () => resolve(resetBody); }) });
    return Promise.resolve(response(resetStatus, resetBody));
  };
  const sdk = {
    init: async () => { events.push("init"); },
    isInClient: () => inClient,
    isLoggedIn: () => true,
    getIDToken: () => { events.push("token"); return TOKEN; },
    logout: () => { events.push("logout"); },
    login: value => { events.push("login"); logins.push({ ...value }); },
    openWindow: value => { events.push("openWindow"); external.push({ ...value }); },
  };
  const location = { origin: ORIGIN, href: VERIFY, replace: url => { events.push("redirect"); redirects.push(url); } };
  const window = { document, liff: sdk, location, fetch: fetchMock };
  const sandbox = {
    URL, URLSearchParams, AbortController, Headers, Response, document, window, location, fetch: fetchMock,
    setTimeout: (callback, delay) => { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout: id => timers.delete(id),
  };
  const scripts = [...document.querySelectorAll("script:not([src])")].map(script => script.textContent).join("\n");
  assert.ok(scripts.includes("continueIntoApp"), "execute the complete emitted Verify bootstrap");
  const ready = runInNewContext(scripts, sandbox, { timeout: 1000 });
  const byId = id => document.getElementById(id);
  return {
    html, document, window, sandbox, sdk, ready, events, exchanges, resets, redirects, logins, external,
    recovery: () => byId("model-account-recovery"),
    message: () => byId("model-account-message"),
    button: () => byId("model-account-switch"),
    fallback: () => byId("fallback"),
    click: () => byId("model-account-switch").click(),
    timeout: delay => {
      const timer = [...timers.values()].find(value => value.delay === delay);
      assert.ok(timer, `expected a pending ${delay} ms deadline`);
      timer.callback();
    },
    releaseOld: () => { events.push("old-response-settled"); releaseOld(response(200, { ok: true })); },
    releaseReset: () => { assert.equal(typeof releaseReset, "function"); releaseReset(); },
    originalFetch: fetchMock,
  };
}

test("reset ownership requires the explicit flag and exact supported origin and UI path", async () => {
  for (const changed of [
    { enabled: undefined }, { enabled: false }, { enabled: "true" }, { enabled: 1 },
    { origin: "http://mmdbkk.com" }, { origin: "https://example.invalid" },
    { origin: "https://mmdbkk.com:444" }, { origin: ORIGIN + "/" },
    { path: "/v1/model/liff/exchange" }, { path: "/sigil/model/dashboard-other" },
    { path: "sigil/model/dashboard" }, { path: "//mmdbkk.com/sigil/model/dashboard" },
  ]) {
    const result = await modelAccountResetResponse(resetRequest(), { ...config, ...changed });
    assert.equal(result.status, 404, JSON.stringify(changed));
    assert.deepEqual(cookiesOf(result), []);
  }
  for (const url of [RESET + "/", `${ORIGIN}${ROOT}/other`, RESET.replace("mmdbkk.com", "www.mmdbkk.com")]) {
    const result = await modelAccountResetResponse(resetRequest(url), config);
    assert.equal(result.status, 404, url);
    assert.deepEqual(cookiesOf(result), []);
  }
});

test("reset requires POST, same-origin intent and the explicit restart header", async () => {
  for (const method of ["GET", "HEAD", "OPTIONS", "PATCH", "DELETE"]) {
    const result = await modelAccountResetResponse(resetRequest(RESET, { method }), config);
    assert.equal(result.status, 405, method);
    assert.equal(result.headers.get("allow"), "POST");
    assert.deepEqual(cookiesOf(result), []);
  }
  for (const headers of [
    {}, { origin: ORIGIN }, { "x-mmd-account-action": "restart" },
    { origin: "null", "x-mmd-account-action": "restart" },
    { origin: "https://www.mmdbkk.com", "x-mmd-account-action": "restart" },
    { origin: "https://example.invalid", "x-mmd-account-action": "restart" },
    { origin: ORIGIN, "x-mmd-account-action": "other" },
  ]) {
    const result = await modelAccountResetResponse(resetRequest(RESET, { headers, body: JSON.stringify({ action: "restart", enabled: true }) }), config);
    assert.equal(result.status, 403, JSON.stringify(headers));
    assert.deepEqual(cookiesOf(result), []);
  }
});

test("reset expires only four existing host/path cookies without reading identity or calling a backend", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("account reset must not call a backend"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const origin of [ORIGIN, "https://www.mmdbkk.com"]) {
    const url = origin + new URL(RESET).pathname;
    const req = resetRequest(url);
    const headers = req.headers;
    Object.defineProperty(req, "headers", { value: { get: name => {
      assert.doesNotMatch(String(name).toLowerCase(), /^(cookie|authorization)$/, "reset must not inspect auth or cookies");
      return headers.get(name);
    } } });
    for (const method of ["json", "text", "arrayBuffer", "clone"]) req[method] = () => { throw new Error("reset must not read the request body"); };
    const result = await modelAccountResetResponse(req, { ...config, origin });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), SUCCESS);
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.deepEqual(cookiesOf(result).sort(), [...CLEAR_COOKIES].sort());
    const jar = new CookieJar();
    for (const cookie of CLEAR_COOKIES) {
      jar.setCookieSync(cookie.replace("=;", "=SYNTHETIC_PREVIOUS;").replace("Max-Age=0", "Max-Age=3600"), origin);
    }
    jar.setCookieSync("mmd_auth=SYNTHETIC_UNRELATED_MEMBER; Path=/; HttpOnly; Secure; SameSite=Lax", origin);
    for (const cookie of cookiesOf(result)) jar.setCookieSync(cookie, url);
    assert.deepEqual(jar.getCookiesSync(origin + "/v1/model/profile").map(cookie => cookie.key), ["mmd_auth"]);
    assert.deepEqual(jar.getCookiesSync(origin + ROOT).map(cookie => cookie.key), ["mmd_auth"]);
  }
});

test("recovery is byte-identical when off and fails closed for unsupported destinations or explicit job templates", () => {
  const html = bootstrap();
  for (const enabled of [undefined, false, "true"]) assert.equal(attachModelAccountRecovery(html, { ...options, enabled }), html);
  for (const changed of [
    { verifyUrl: "https://example.invalid/sigil/model/dashboard" },
    { verifyUrl: "http://mmdbkk.com/sigil/model/dashboard" },
    { verifyUrl: ORIGIN + "/v1/model/profile" },
    { verifyUrl: ORIGIN + "/sigil/model/dashboard-other" },
    { verifyUrl: VERIFY + "&next=https%3A%2F%2Fexample.invalid" },
    { verifyUrl: VERIFY + "&flow=verify" },
    { verifyUrl: VERIFY.replace("flow=verify", "flow=apply") },
    { verifyUrl: VERIFY + "&source=other" },
    { verifyUrl: VERIFY + "&liff_env=other" },
    { resetUrl: RESET.replace("mmdbkk.com", "www.mmdbkk.com") },
    { resetUrl: RESET + "?action=restart" }, { resetUrl: RESET + "#restart" },
  ]) assert.throws(() => attachModelAccountRecovery(html, { ...options, ...changed }), undefined, JSON.stringify(changed));
  for (const query of ["", "?flow=verify", "?source=model_verify", "?liff_env=published", "?liff_env=review", "?liff_env=developing&source=model_verify&flow=verify"]) {
    assert.doesNotThrow(() => attachModelAccountRecovery(html, { ...options, verifyUrl: ORIGIN + ROOT + query }));
  }
  for (const template of [
    "<html></html>", html + html,
    bootstrap({ returnTo: "/sigil/confirm/job-model?t=synthetic" }),
    bootstrap({ selectedSessionId: "sess_SYNTHETIC_PREVIOUS" }),
    bootstrap({ jobBoard: { intent: "job_board", job_id: "JOB-SYNTHETIC", next: "/sigil/jobs/public" } }),
  ]) assert.throws(() => attachModelAccountRecovery(template, options));
});

test("the exported helpers remain self-contained when serialized for the pinned live bundle", async () => {
  const attach = runInNewContext(`(${attachModelAccountRecovery.toString()})`, { URL });
  assert.equal(attach(bootstrap(), options), attachModelAccountRecovery(bootstrap(), options));
  const reset = runInNewContext(`(${modelAccountResetResponse.toString()})`, { URL, Response, Headers });
  const result = await reset(resetRequest(), config);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), SUCCESS);
  assert.deepEqual(cookiesOf(result).sort(), [...CLEAR_COOKIES].sort());
});

test("successful verification leaves recovery hidden and preserves the original exchange and Fold path", async t => {
  const h = harness(t, { exchangeStatus: 200, exchangeBody: { ok: true } });
  assert.equal(h.recovery().hidden, true);
  await h.ready;
  assert.equal(h.recovery().hidden, true);
  assert.deepEqual(h.events, ["init", "token", "exchange", "redirect"]);
  assert.deepEqual(h.redirects, ["/sigil/model/console/fold"]);
  assert.deepEqual(h.resets, []);
  assert.deepEqual(h.logins, []);
  assert.equal(h.window.fetch, h.originalFetch);
  assert.equal(h.sandbox.fetch, h.originalFetch, "account recovery must not replace the global fetch");
});

test("normal verification remains usable when a legacy VM consumer omits the optional recovery nodes", async t => {
  const h = harness(t, { exchangeStatus: 200, exchangeBody: { ok: true }, omitRecoveryNodes: true });
  await h.ready;
  assert.deepEqual(h.redirects, ["/sigil/model/console/fold"]);
  assert.equal(h.exchanges.length, 1);
  assert.deepEqual(h.resets, []);
  assert.deepEqual(h.logins, []);
});

test("review and failed verification expose account recovery while preserving the existing fallback and support CTA", async t => {
  for (const exchange of [
    { exchangeStatus: 202, exchangeBody: REVIEW },
    { exchangeStatus: 401, exchangeBody: { ok: false } },
    { exchangeStatus: 503, exchangeBody: { ok: false } },
  ]) {
    const h = harness(t, exchange);
    await h.ready;
    assert.equal(h.recovery().hidden, false);
    assert.equal(h.fallback().hidden, false);
    assert.equal(h.fallback().href, exchange.exchangeStatus === 202 ? "https://lin.ee/xRqsALs" : VERIFY);
    assert.deepEqual(h.resets, []);
    assert.deepEqual(h.logins, []);
    assert.deepEqual(h.redirects, []);
    assert.doesNotMatch(h.document.body.textContent, new RegExp(TOKEN));
  }
});

test("switch waits for raw exchange settlement after its UI timeout before reset, logout and fresh LINE login", async t => {
  const h = harness(t, { pendingExchange: true });
  await flush();
  assert.equal(h.exchanges.length, 1);
  h.timeout(15000);
  await h.ready;
  assert.equal(h.exchanges[0].init.signal.aborted, true);
  assert.equal(h.recovery().hidden, false);
  h.click();
  await flush();
  assert.deepEqual(h.resets, [], "an aborted UI deadline must not be mistaken for settled raw fetch headers");
  assert.deepEqual(h.logins, []);
  assert.equal(h.events.includes("logout"), false);
  assert.deepEqual(h.redirects, []);
  h.releaseOld();
  await flush();
  assert.equal(h.resets.length, 1);
  assert.equal(h.resets[0].init.method, "POST");
  assert.equal(new Headers(h.resets[0].init.headers).get("x-mmd-account-action"), "restart");
  assert.ok(["include", "same-origin"].includes(h.resets[0].init.credentials));
  assert.equal(h.resets[0].init.cache, "no-store");
  assert.ok(h.events.indexOf("reset") > h.events.indexOf("old-response-settled"));
  assert.ok(h.events.indexOf("logout") > h.events.indexOf("reset"));
  assert.ok(h.events.indexOf("login") > h.events.indexOf("logout"));
  assert.deepEqual(h.logins, [{ redirectUri: VERIFY }]);
  assert.deepEqual(h.redirects, [], "late success from the old account must never navigate into Fold");
  assert.equal(h.exchanges.length, 1, "switch must not exchange the previous account again");
});

test("failed, malformed and nonfinal reset responses never log out or start a new LINE login", async t => {
  for (const reset of [
    { resetStatus: 403, resetBody: { ok: false } },
    { resetStatus: 503, resetBody: SUCCESS },
    { resetStatus: 202, resetBody: SUCCESS },
    { resetBody: { ok: false, action: SUCCESS.action } },
    { resetBody: { ok: true, action: "different_action" } },
    { resetBody: null }, { resetInvalidJson: true }, { resetError: true },
  ]) {
    const h = harness(t, reset);
    await h.ready;
    h.click();
    await flush();
    assert.equal(h.resets.length, 1, JSON.stringify(reset));
    assert.equal(h.events.includes("logout"), false, JSON.stringify(reset));
    assert.deepEqual(h.logins, [], JSON.stringify(reset));
    assert.deepEqual(h.redirects, []);
    assert.ok(h.message().textContent.trim(), "failed reset must leave a safe visible explanation");
  }
});

test("reset deadline covers stalled headers and JSON while late success cannot restart LINE", async t => {
  for (const resetStall of ["headers", "body"]) {
    const h = harness(t, { resetStall });
    await h.ready;
    h.click();
    await flush();
    assert.equal(h.resets.length, 1, resetStall);
    assert.equal(h.button().disabled, true);
    h.timeout(15000);
    await flush();
    assert.equal(h.resets[0].init.signal.aborted, true, resetStall);
    assert.equal(h.button().disabled, false);
    assert.ok(h.message().textContent.trim());
    assert.equal(h.events.includes("logout"), false);
    assert.deepEqual(h.logins, []);
    assert.deepEqual(h.redirects, []);
    const message = h.message().textContent;
    h.releaseReset();
    await flush();
    assert.equal(h.message().textContent, message, "late " + resetStall + " must not overwrite the retry state");
    assert.equal(h.button().disabled, false);
    assert.equal(h.events.includes("logout"), false);
    assert.deepEqual(h.logins, []);
    assert.deepEqual(h.redirects, []);
  }
});

test("missing account-switch SDK methods stop before reset or relogin", async t => {
  for (const missing of ["isInClient", "logout", "login"]) {
    const h = harness(t);
    await h.ready;
    delete h.sdk[missing];
    h.click();
    await flush();
    assert.deepEqual(h.resets, [], missing);
    assert.equal(h.events.includes("logout"), false, missing);
    assert.deepEqual(h.logins, [], missing);
    assert.deepEqual(h.redirects, []);
    assert.ok(h.message().textContent.trim());
  }
});

test("native LINE recovery only opens the fixed external chooser and preserves the active account", async t => {
  const h = harness(t, { inClient: true });
  await h.ready;
  h.click();
  await flush();
  const chooser = new URL(VERIFY);
  chooser.searchParams.set("account", "change");
  assert.deepEqual(h.external, [{ url: chooser.href, external: true }]);
  assert.deepEqual(h.resets, []);
  assert.deepEqual(h.logins, []);
  assert.equal(h.events.includes("logout"), false);
  assert.deepEqual(h.redirects, []);
  assert.match(h.message().textContent, /LINE|บัญชี/);
});

test("account chooser GET waits for an explicit click before SDK initialization or any identity/reset request", async t => {
  const h = harness(t, { chooseAccount: true });
  await h.ready;
  assert.equal(h.recovery().hidden, false);
  assert.deepEqual(h.events, []);
  assert.deepEqual(h.exchanges, []);
  assert.deepEqual(h.resets, []);
  assert.deepEqual(h.logins, []);
  assert.deepEqual(h.redirects, []);
  assert.ok(h.fallback(), "the existing Verify fallback remains in the document");
  h.click();
  await flush();
  assert.equal(h.events[0], "init");
  assert.equal(h.events.includes("token"), false);
  assert.deepEqual(h.exchanges, []);
  assert.equal(h.resets.length, 1);
  assert.deepEqual(h.logins, [{ redirectUri: VERIFY }]);
  assert.deepEqual(h.redirects, []);
});
