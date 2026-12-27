import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { JSDOM } from "jsdom";
import { isRetainedAccountPath, renderRetainedAccountPage } from "../src/retained-account-pages.js";
import { RETAINED_ACCOUNT_BASELINE, RETAINED_ACCOUNT_TEMPLATES } from "../src/artifacts/retained-account-templates.js";
import { buildRetainedAccountSnapshot, loadPinnedRetainedFactory, serializeRetainedAccountSnapshot } from "../scripts/build-retained-account-pages.mjs";

const ORIGIN = "https://mmdbkk.com";
const CANONICAL = "/sigil/model/dashboard";
const STAGE = `${CANONICAL}/r5-qa`;
const VIEWS = ["jobs", "profile", "availability", "photos", "support", "more"];
const PIN = "9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b";
const sha256 = value => createHash("sha256").update(value).digest("hex");
const request = (path, options) => new Request(ORIGIN + path, options);
const apiPaths = html => [...new Set([...html.matchAll(/["'](\/v1\/model\/[^"']*)["']/g)].map(match => match[1]))].sort();
const tick = () => new Promise(resolve => setImmediate(resolve));

test("all six retained artifacts carry the pinned production receipt and their exact per-view hashes", () => {
  assert.equal(RETAINED_ACCOUNT_BASELINE.baseline_sha256, PIN);
  assert.equal(RETAINED_ACCOUNT_BASELINE.baseline_bytes, 422441);
  assert.equal(RETAINED_ACCOUNT_BASELINE.renderer, "digitalDashboardResponse");
  assert.equal(RETAINED_ACCOUNT_BASELINE.source_rebuild, false);
  assert.equal(RETAINED_ACCOUNT_BASELINE.server_fetches, 0);
  assert.deepEqual(Object.keys(RETAINED_ACCOUNT_TEMPLATES).sort(), [...VIEWS].sort());
  assert.deepEqual(Object.keys(RETAINED_ACCOUNT_BASELINE.pages).sort(), [...VIEWS].sort());
  for (const view of VIEWS) {
    const html = RETAINED_ACCOUNT_TEMPLATES[view];
    const receipt = RETAINED_ACCOUNT_BASELINE.pages[view];
    assert.equal(receipt.canonical_url, `${ORIGIN}${CANONICAL}/${view}?lang=th`);
    assert.equal(Buffer.byteLength(html), receipt.bytes, view);
    assert.equal(sha256(html), receipt.sha256, view);
    assert.equal(html.split("?lang=th").length - 1, receipt.language_href_slots, view);
  }
});

test("retained templates reproduce the actual saved live factory before any staging rewrite", {
  skip: !process.env.MODEL_R5_LIVE_BASELINE,
}, async () => {
  const bytes = await readFile(process.env.MODEL_R5_LIVE_BASELINE);
  assert.equal(sha256(bytes), PIN);
  const pinned = await loadPinnedRetainedFactory(bytes);
  const snapshot = await buildRetainedAccountSnapshot(bytes);
  assert.deepEqual(snapshot.receipt, RETAINED_ACCOUNT_BASELINE);
  for (const view of VIEWS) {
    const live = pinned.retainedLiveResponse(new Request(RETAINED_ACCOUNT_BASELINE.pages[view].canonical_url));
    assert.equal(live.status, 200);
    assert.equal(live.headers.get("set-cookie"), null);
    assert.ok(await live.text() === RETAINED_ACCOUNT_TEMPLATES[view], view + " must use the unchanged pinned factory output");
    assert.ok(snapshot.templates[view] === RETAINED_ACCOUNT_TEMPLATES[view], view + " snapshot must be deterministic");
  }
  const serialized = serializeRetainedAccountSnapshot(snapshot);
  const saved = await readFile(new URL("../src/artifacts/retained-account-templates.js", import.meta.url), "utf8");
  assert.ok(serialized === saved, "generated artifact bytes must be reproducible");
  await assert.rejects(loadPinnedRetainedFactory(Buffer.concat([bytes, Buffer.from("\n")])));
});

test("retained routes are six exact apex paths with one optional trailing slash and bounded language only", () => {
  for (const view of VIEWS) for (const suffix of ["", "/"]) {
    const path = `${STAGE}/${view}${suffix}`;
    assert.equal(isRetainedAccountPath(path), true, path);
    for (const method of ["GET", "HEAD"]) for (const query of ["", "?lang=th", "?lang=en", "?lang=zh"]) {
      assert.equal(typeof renderRetainedAccountPage(request(path + query, { method })), "string", method + path + query);
    }
  }
  for (const path of [STAGE, STAGE + "/", STAGE + "/fold", STAGE + "/history", STAGE + "/income", STAGE + "/profile//", STAGE + "/profile/other", STAGE + "/Profile", STAGE + "-other/profile", CANONICAL + "/profile", "/v1/model/profile"]) {
    assert.equal(isRetainedAccountPath(path), false, path);
    assert.equal(renderRetainedAccountPage(request(path)), null, path);
  }
  for (const query of ["?lang=", "?lang=TH", "?lang=fr", "?Lang=th", "?lang=th&lang=th", "?lang=th&lang=en", "?liff_env=published", "?lang=th&liff_env=review", "?return_to=console", "?next=https%3A%2F%2Fexample.invalid", "?account=change"]) {
    assert.equal(renderRetainedAccountPage(request(STAGE + "/profile" + query)), null, query);
  }
  for (const origin of ["https://www.mmdbkk.com", "http://mmdbkk.com", "https://example.invalid"]) {
    assert.equal(renderRetainedAccountPage(new Request(origin + STAGE + "/profile")), null, origin);
  }
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "OPTIONS"]) {
    assert.equal(renderRetainedAccountPage(request(STAGE + "/profile", { method })), null, method);
  }
});

test("public-shell rendering reads no headers, cookies, body or backend", t => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("retained presentation must not call a backend"); };
  t.after(() => { globalThis.fetch = previousFetch; });
  const req = request(STAGE + "/profile?lang=th");
  for (const property of ["headers", "body"]) Object.defineProperty(req, property, { get() { throw new Error("render must not inspect " + property); } });
  for (const method of ["json", "text", "clone", "arrayBuffer"]) req[method] = () => { throw new Error("render must not read a request body"); };
  const html = renderRetainedAccountPage(req);
  assert.equal(typeof html, "string", "presentation returns HTML, not an auth/cookie response");
  assert.ok(html.includes('id="profile-form"'));
});

test("all retained pages keep Stage Console navigation and unchanged API/assets/Rules", t => {
  for (const view of VIEWS) for (const lang of [null, "th", "en", "zh"]) {
    const query = lang === null ? "" : "?lang=" + lang;
    const html = renderRetainedAccountPage(request(`${STAGE}/${view}${query}`));
    const dom = new JSDOM(html, { url: ORIGIN + STAGE + "/" + view + query });
    t.after(() => dom.window.close());
    const doc = dom.window.document;
    assert.deepEqual([...doc.querySelectorAll(".view.active")].map(node => node.id), ["screen-" + view]);
    assert.equal(doc.getElementById("history").closest(".view").id, "screen-more");
    const hrefs = [...doc.querySelectorAll("a[href]")].map(node => node.getAttribute("href"));
    for (const destination of VIEWS) assert.ok(hrefs.includes(`${STAGE}/${destination}${query}`), view + " → " + destination);
    assert.ok(hrefs.includes(STAGE + "/fold" + query));
    assert.ok(hrefs.includes(STAGE + "/fold/job" + query));
    assert.doesNotMatch(html, /["']\/sigil\/model\/console(?=[?"'#])/);
    assert.ok(hrefs.includes("/rules/model"));
    assert.ok(hrefs.includes("/rules/model/private/job-day"));
    assert.equal(hrefs.some(href => new RegExp("^" + CANONICAL + "(?:/(?:" + VIEWS.join("|") + "))?(?:[?#]|$)").test(href)), false);
    assert.ok(html.includes('href="' + STAGE + '/fold" aria-label="MY MODEL Home"'), "runtime masthead Home must return to staging Fold");
    assert.deepEqual(apiPaths(html), apiPaths(RETAINED_ACCOUNT_TEMPLATES[view]));
    assert.ok(html.includes('href="/sigil/model/dashboard-assets/model-media-upload-v1.css"'));
    if (lang !== "th") assert.equal(html.includes("?lang=th"), false);
  }
  const photos = renderRetainedAccountPage(request(STAGE + "/photos"));
  assert.ok(photos.includes('src="/sigil/model/dashboard-assets/model-media-upload-v1.js"'));
});

async function runMainApi(t, { view = "profile", lang = null, identityStatus = 200, identityError = "", currentSession = null, historyResponse = null, historyStatus = 200 } = {}) {
  const query = lang === null ? "" : "?lang=" + lang;
  const html = renderRetainedAccountPage(request(STAGE + "/" + view + query));
  const dom = new JSDOM(html, { url: ORIGIN + STAGE + "/" + view + query });
  t.after(() => dom.window.close());
  const document = dom.window.document;
  // Execute the retained decorator and API client in order, as separate
  // browser scripts. Neither can rely on helpers from the Worker bundle.
  const inline = [...document.querySelectorAll("script:not([src])")];
  assert.equal(inline.length, 2);
  const script = inline[1].textContent;
  assert.match(script, /async function loadProfile\(\)/);
  assert.match(script, /Promise\.allSettled\(\[loadProfile\(\),loadSession\(\),loadGps\(\),loadHistory\(\)\]\)/);
  const calls = [], redirects = [];
  const location = { origin: ORIGIN, hash: "", assign: value => redirects.push(value) };
  const window = dom.window;
  window.setTimeout = () => 1;
  Object.defineProperty(window, "liff", { get() { throw new Error("retained pages must not initialize or exchange LINE identity"); } });
  Object.defineProperty(document, "cookie", { get() { throw new Error("client must use canonical credentialed APIs, not inspect cookies"); }, set() { throw new Error("client must not issue cookies"); } });
  const context = createContext({
    document, window, location, URL, URLSearchParams, Intl, AbortController,
    setTimeout: () => 1, clearTimeout() {},
    fetch: async (path, init) => {
      calls.push({ path, init });
      assert.equal(init.method || "GET", "GET", "page load must not automatically submit actions or identity exchanges");
      assert.equal(init.credentials, "include");
      assert.equal(init.cache, "no-store");
      assert.equal(init.headers.accept, "application/json");
      let status = 200, body;
      if (path === "/v1/model/profile") {
        status = identityStatus;
        body = status === 200 ? { ok: true, model: { id: "recAAAAAAAAAAAAAA", working_name: "SYNTHETIC TEST MODEL", height_cm: null, weight_kg: null, languages: [], skills_summary: "", experience_summary: "", available_now: false, availability_status: "busy" } } : { ok: false, error: identityError };
      } else if (path === "/v1/model/session/current") {
        status = identityStatus === 200 ? (currentSession ? 200 : 404) : identityStatus;
        body = status === 200 ? { ok: true, session: currentSession } : { ok: false, error: identityError || "no_current_session" };
      } else if (path === "/v1/model/settings/gps-visibility") body = { enabled: false };
      else if (path === "/v1/model/history") {
        status = historyStatus;
        body = historyResponse || { ok: true, summary: { earned_total_thb: 0, paid_confirmed_total_thb: 0 }, items: [] };
      }
      else throw new Error("unexpected API request " + path);
      return { status, ok: status >= 200 && status < 300, json: async () => body };
    },
  });
  for (const node of inline) runInContext(node.textContent, context, { timeout: 1000 });
  await tick(); await tick();
  assert.deepEqual(calls.map(call => call.path).sort(), ["/v1/model/profile", "/v1/model/session/current", "/v1/model/settings/gps-visibility", "/v1/model/history"].sort());
  // Assert outside the client too: its failure handlers intentionally catch
  // rejected requests, so an assertion inside fetch alone could be swallowed.
  for (const { init } of calls) {
    assert.equal(init.method || "GET", "GET");
    assert.equal(init.credentials, "include");
    assert.equal(init.cache, "no-store");
    assert.equal(init.headers.accept, "application/json");
  }
  return { document, calls, redirects };
}

test("retained API client performs credentialed reads only and preserves the authenticated no-job state", async t => {
  const result = await runMainApi(t, { view: "jobs" });
  assert.deepEqual(result.redirects, []);
  assert.equal(result.document.getElementById("identity").textContent, "LINE · VERIFIED");
  assert.equal(result.document.getElementById("active").hidden, true);
  assert.equal(result.document.getElementById("jobs-current").className, "empty");
  assert.match(result.document.getElementById("jobs-current").textContent, /ยังไม่มีงาน/);
});

test("unauthenticated retained pages return to staging Verify, never the old Mini App root", async t => {
  const result = await runMainApi(t, { identityStatus: 401, identityError: "model_session_required" });
  assert.ok(result.redirects.length > 0);
  assert.equal(result.redirects.every(value => value === STAGE), true);
});

test("403 identity-review failures retain the existing hold and never start a new login", async t => {
  for (const identityError of ["identity_review_required", "model_not_linked", "model_not_found", "model_identity_not_ready"]) {
    const result = await runMainApi(t, { view: "more", identityStatus: 403, identityError });
    assert.deepEqual(result.redirects, [], identityError);
    assert.equal(result.document.getElementById("identity").textContent, "LINE · REVIEW");
    assert.equal(result.document.getElementById("active").hidden, true);
    assert.equal(result.document.getElementById("needs").hidden, false);
    assert.match(result.document.getElementById("needs").textContent, /IDENTITY REVIEW/);
  }
});


// Offline fixtures only. No real model identity, production writes or payments.
test("retained Jobs renders a backend-confirmed job and preserves Console navigation", async t => {
  for (const lang of [null, "th", "en", "zh"]) for (const sessionId of ["synthetic-r5-session_A", "synthetic.session:A-1", "s".repeat(160)]) {
    const result = await runMainApi(t, {
      view: "jobs", lang,
      currentSession: { session_id: sessionId, normalized_state: "confirmed", allowed_actions: [] },
    });
    assert.deepEqual(result.redirects, []);
    assert.equal(result.document.getElementById("identity").textContent, "LINE · VERIFIED");
    assert.equal(result.document.getElementById("active").hidden, false);
    const jobs = result.document.getElementById("jobs-current");
    assert.match(jobs.textContent, /ยืนยันงานแล้ว/);
    const expected = new URL(STAGE + "/fold/job", ORIGIN);
    expected.searchParams.set("session_id", sessionId);
    if (lang !== null) expected.searchParams.set("lang", lang);
    for (const selector of ["#jobs-current a", "#needs a", "#jobs-needs a", "#active a"]) {
      assert.equal(result.document.querySelector(selector).getAttribute("href"), expected.pathname + expected.search, selector);
    }
    const consoleLinks = [...result.document.querySelectorAll("a[href]")].filter(a => a.pathname === STAGE + "/fold/job");
    assert.ok(consoleLinks.length >= 7, "static menu/dock and both generated cards retain the displayed job");
    assert.equal(consoleLinks.every(a => a.href === expected.href), true);
    assert.equal([...result.document.querySelectorAll("a[href]")].some(a => a.pathname === "/sigil/model/console"), false);
  }
});

test("retained History displays non-empty approved records and distinct earned and paid totals", async t => {
  const result = await runMainApi(t, {
    view: "more",
    historyResponse: {
      ok: true,
      summary: { earned_total_thb: 12500, paid_confirmed_total_thb: 5000 },
      items: [
        { id: "session:synthetic-r5-one", work_date: "2026-11-01", work_type: "SYNTHETIC PUBLIC", earned_amount_thb: 7500, source: "canonical_session" },
        { id: "synthetic-r5-import", work_date: "2026-11-02", work_type: "SYNTHETIC HISTORY", earned_amount_thb: 5000, source: "approved_historical_import" },
      ],
    },
  });
  assert.deepEqual(result.redirects, []);
  const box = result.document.getElementById("history");
  assert.deepEqual([...box.querySelectorAll(".value")].map(node => node.textContent), ["12,500 บาท", "5,000 บาท"]);
  const rows = [...box.querySelectorAll("article")];
  assert.equal(rows.length, 2);
  assert.match(rows[0].textContent, /2026-11-01.*SYNTHETIC PUBLIC.*7,500 บาท/);
  assert.match(rows[1].textContent, /2026-11-02.*SYNTHETIC HISTORY.*5,000 บาท/);
  assert.match(rows[1].textContent, /ประวัติที่ MMD รับรอง/);
  assert.doesNotMatch(box.textContent, /17,500 บาท|ยังไม่มีประวัติงาน/);
});

test("retained History shows an unavailable state rather than zero earnings when its API fails", async t => {
  const result = await runMainApi(t, { view: "more", historyStatus: 503, historyResponse: { ok: false, error: "service_unavailable" } });
  const box = result.document.getElementById("history");
  assert.match(box.textContent, /ยังตรวจสอบประวัติงานไม่ได้/);
  assert.doesNotMatch(box.textContent, /0 บาท|ยังไม่มีประวัติงาน/);
});
