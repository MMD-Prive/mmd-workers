import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { CookieJar } from "jsdom";

import worker, {
  PUBLISHED_MODEL_LIFF_ID,
  STAGING_ASSET_PREFIX,
  STAGING_FOLD_ROOT,
  STAGING_LINE_URL,
  STAGING_LOGIN_REDIRECT_URI,
  STAGING_ORIGIN,
  STAGING_ROOT,
  STAGING_VERIFY_URL,
  adaptStagingVerifyHtml,
  stagingVerifyHtml,
} from "../src/index.js";
import { R5_ASSET_MANIFEST } from "../../model-console-page-worker/src/r5-assets-manifest.js";
import * as primarySource from "../../model-dashboard-presentation-worker/src/index.js";

const { liffPrimaryBootstrapHtml } = primarySource;

const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const request = (path = STAGING_ROOT, init) => new Request(STAGING_ORIGIN + path, init);
const clearNavigationHint = "mmd_liff_boot=; Path=/; Max-Age=0; Secure; SameSite=Lax";
const primaryRoot = `${STAGING_ORIGIN}/sigil/model/dashboard`;
const browserRequest = (jar, url, method = "GET") => new Request(url, {
  method,
  headers: { cookie: jar.getCookieStringSync(url) },
});
const responseCookies = response => response.headers.getSetCookie?.()
  ?? (response.headers.get("set-cookie") || "").split(/,\s*(?=[^;,=]+=[^;,]*)/).filter(Boolean);
const rememberResponseCookies = (jar, response, url) => {
  for (const cookie of responseCookies(response)) jar.setCookieSync(cookie, url);
};
const primaryCallbackUrl = flow => {
  const callback = new URL(primaryRoot);
  callback.searchParams.set("liff.state", "/r5-qa" + (flow ? "?flow=verify" : ""));
  return callback.href;
};

async function runVerify(html, {
  status = 200,
  body = { ok: true },
  idToken = "SYNTHETIC_MODEL_IDENTITY_FOR_OFFLINE_TEST_ONLY",
  invalidJson = false,
  networkError = false,
  initError = false,
  loggedIn = true,
  inClient = false,
  missingSdkMethods = [],
} = {}) {
  const nodes = Object.fromEntries(["status", "session-pill", "fallback", "detail", "loading-meter"]
    .map(id => [id, { hidden: false, textContent: "", addEventListener() {} }]));
  const events = [], calls = [], redirects = [], initCalls = [], loginCalls = [], sdkChecks = [];
  const sdk = {
    init: async options => {
      initCalls.push({ ...options });
      events.push("init");
      if (initError) throw new Error("synthetic initialization failure");
      await Promise.resolve();
      events.push("ready");
    },
    isLoggedIn: () => { sdkChecks.push("isLoggedIn"); return loggedIn; },
    isInClient: () => { sdkChecks.push("isInClient"); return inClient; },
    login: options => { events.push("login"); loginCalls.push({ ...options }); },
    getIDToken: () => { events.push("token"); return idToken; },
  };
  for (const method of missingSdkMethods) delete sdk[method];
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "the returned Verify document must contain its canonical bootstrap");
  await runInNewContext(script, {
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    document: { getElementById: id => nodes[id] },
    window: {
      liff: sdk,
      location: { origin: STAGING_ORIGIN, replace: url => { events.push("redirect"); redirects.push(url); } },
    },
    fetch: async (url, options) => {
      events.push("exchange");
      calls.push({ url, options });
      if (networkError) throw new Error("synthetic network failure");
      return {
        status,
        ok: status >= 200 && status < 300,
        json: async () => {
          if (invalidJson) throw new SyntaxError("synthetic non-JSON response");
          return body;
        },
      };
    },
  });
  return { nodes, events, calls, redirects, initCalls, loginCalls, sdkChecks };
}

test("staging stays closed without its exact server-side flag and canonical origin", async () => {
  for (const env of [undefined, {}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }]) {
    const response = await worker.fetch(request(STAGING_ROOT + "?MODEL_R5_FOLD_ENABLED=true", {
      headers: { cookie: "MODEL_R5_FOLD_ENABLED=true; mmd_model_session_v1=SYNTHETIC_HINT_ONLY" },
    }), env);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("set-cookie"), null);
  }
  for (const origin of ["https://www.mmdbkk.com", "http://mmdbkk.com", "https://example.invalid"]) {
    const response = await worker.fetch(new Request(origin + STAGING_ROOT), enabled);
    assert.equal(response.status, 404, origin);
    assert.equal(response.headers.get("set-cookie"), null, origin);
  }
});

test("only the dedicated staging documents are served and no backend is called or session issued", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("staging documents must not proxy APIs or identity"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const path of [STAGING_ROOT, STAGING_ROOT + "/", STAGING_FOLD_ROOT, STAGING_FOLD_ROOT + "/job", STAGING_FOLD_ROOT + "/tart",
    ...["profile", "jobs", "more", "availability", "photos", "support"].map(view => STAGING_ROOT + "/" + view)]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await worker.fetch(request(path, {
        method,
        headers: { cookie: "mmd_model_session_v1=SYNTHETIC_MUST_NOT_BE_EMBEDDED" },
      }), enabled);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get("set-cookie"), [STAGING_ROOT, STAGING_ROOT + "/"].includes(path) ? clearNavigationHint : null);
      assert.equal(response.headers.get("x-mmd-r5-environment"), "staging");
      assert.match(response.headers.get("cache-control"), /private.*no-store/);
      assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow");
      const html = await response.text();
      if (method === "HEAD") assert.equal(html, "");
      else assert.doesNotMatch(html, /SYNTHETIC_MUST_NOT_BE_EMBEDDED/);
    }
  }
});

test("production routes, APIs and mutations remain closed outside explicit same-origin account restart", async () => {
  for (const path of [
    "/sigil/model/login", "/sigil/model/dashboard", "/sigil/model/dashboard/profile",
    "/sigil/model/console", "/v1/model/profile", "/v1/model/session/current",
    "/v1/model/liff/exchange", STAGING_ROOT + "-other", STAGING_ROOT + "/unknown",
    STAGING_FOLD_ROOT + "/private-jobs", STAGING_FOLD_ROOT + "/profile/edit", STAGING_FOLD_ROOT + "/my-card/other",
  ]) {
    const response = await worker.fetch(request(path), enabled);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("set-cookie"), null, path);
  }
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "OPTIONS"]) {
    for (const path of [STAGING_ROOT, STAGING_FOLD_ROOT, STAGING_ROOT + "/profile", STAGING_ROOT + "/jobs", STAGING_ROOT + "/more", STAGING_ASSET_PREFIX + "r5-home.css"]) {
      const response = await worker.fetch(request(path, { method }), enabled);
      const accountRestartWithoutOrigin = method === "POST" && path === STAGING_ROOT;
      assert.equal(response.status, accountRestartWithoutOrigin ? 403 : 405, method + " " + path);
      assert.equal(response.headers.get("allow"), accountRestartWithoutOrigin ? null : "GET, HEAD");
      assert.equal(response.headers.get("set-cookie"), null);
    }
  }
});

test("R7 Dashboard and TarT use the canonical bridge even when the previous React flag remains enabled", async () => {
  for (const env of [enabled, { ...enabled, MODEL_R5_ORIGINAL_ENABLED: "true" }]) {
    for (const view of ["", "/tart"]) for (const suffix of ["", "/"]) {
      const path = STAGING_FOLD_ROOT + view + suffix;
      const response = await worker.fetch(request(path), env);
      assert.equal(response.status, 200, path);
      const html = await response.text();
      assert.ok(html.includes('data-r5-fold-root="' + STAGING_FOLD_ROOT + '"'));
      assert.ok(html.includes('data-r5-assets-prefix="' + STAGING_ASSET_PREFIX + '"'));
      assert.ok(html.includes('data-r5-login-path="' + STAGING_ROOT + '"'));
      assert.ok(html.includes('data-r5-account-root="' + STAGING_ROOT + '"'));
      assert.ok(html.includes('src="' + STAGING_ASSET_PREFIX + 'r5-fold-runtime.js"'));
      assert.doesNotMatch(html, /r5-original|idToken|model_record_id|line_user_id|__Host-modelqa|\/v1\/model\/session\/action/);
      const csp = response.headers.get("content-security-policy");
      assert.match(csp, /connect-src 'self'/);
      assert.doesNotMatch(csp, /unsafe-inline[^;]*;[^;]*script-src|https:/);
      assert.match(csp, /script-src 'self';/);
      const head = await worker.fetch(request(path, { method: "HEAD" }), env);
      assert.equal(head.status, 200);
      assert.equal(await head.text(), "");
    }
  }
});

test("Stage Fold/job serves the original operational Console directly with the same route and method gates", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("the Console document must not fetch identity or change a job"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  for (const env of [enabled, { ...enabled, MODEL_R5_ORIGINAL_ENABLED: "true" }]) {
    for (const suffix of ["", "/"]) for (const method of ["GET", "HEAD"]) {
      const response = await worker.fetch(request(STAGING_FOLD_ROOT + "/job" + suffix + "?session_id=synthetic-stage-console&lang=en", { method }), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-mmd-r5-environment"), "staging");
      assert.equal(response.headers.get("set-cookie"), null);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.match(response.headers.get("content-security-policy"), /connect-src 'self'/);
      const html = await response.text();
      if (method === "HEAD") assert.equal(html, "");
      else {
        assert.match(html, /id=["']sigil-model-console-v3["']/);
        assert.match(html, /\/v1\/model\/session\/current/);
        assert.match(html, /\/v1\/model\/session\/action/);
        assert.doesNotMatch(html, /r5-fold-runtime\.js|r5-original-app\.js|data-r5-fold-shell/);
      }
    }
  }
  for (const method of ["POST", "PATCH", "DELETE", "OPTIONS"]) {
    const response = await worker.fetch(request(STAGING_FOLD_ROOT + "/job", { method }), enabled);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
  }
  assert.equal((await worker.fetch(request(STAGING_FOLD_ROOT + "/job"), {})).status, 404);
  assert.equal((await worker.fetch(new Request("https://www.mmdbkk.com" + STAGING_FOLD_ROOT + "/job"), enabled)).status, 404);
});

test("previous React account bookmarks redirect to retained pages or the R7 account anchor", async t => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("redirects must not fetch or change identity"); };
  t.after(() => { globalThis.fetch = originalFetch; });
  const views = ["jobs", "profile", "availability", "photos", "support", "more", "my-card"];
  for (const env of [enabled, { ...enabled, MODEL_R5_ORIGINAL_ENABLED: "true" }]) {
    for (const view of views) for (const lang of [null, "th", "en", "zh"]) for (const method of ["GET", "HEAD"]) {
      const query = lang === null ? "" : "?lang=" + lang;
      const path = STAGING_FOLD_ROOT + "/" + view + (method === "HEAD" ? "/" : "") + query;
      const expected = view === "my-card" ? STAGING_FOLD_ROOT + query + "#account" : STAGING_ROOT + "/" + view + query;
      const response = await worker.fetch(request(path, { method }), env);
      assert.equal(response.status, 302, path);
      assert.equal(response.headers.get("location"), expected, path);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(await response.text(), "");
      const destination = await worker.fetch(request(expected), env);
      assert.equal(destination.status, 200, expected);
      const html = await destination.text();
      assert.doesNotMatch(html, /r5-original-app\.js/);
      if (view === "my-card") assert.match(html, /data-r5-fold-shell/);
      else assert.ok(html.includes('id="screen-' + view + '" class="view active"'), expected);
    }
  }
});

test("previous Fold redirects have fixed destinations, bounded language and the same Stage/method gates", async () => {
  const path = STAGING_FOLD_ROOT + "/profile";
  const query = "?lang=en&next=https%3A%2F%2Fexample.invalid&return_to=%2Fv1%2Fmodel%2Fprofile&model_record_id=recOther&session_id=sessOther&world=sigil&liff_env=developing";
  const redirected = await worker.fetch(request(path + query), enabled);
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.get("location"), STAGING_ROOT + "/profile?lang=en");
  assert.equal(redirected.headers.get("set-cookie"), null);
  for (const invalid of ["?lang=", "?lang=TH", "?lang=unknown", "?lang=th&lang=en", "?lang=en&lang=en"]) {
    const response = await worker.fetch(request(path + invalid), enabled);
    assert.equal(response.status, 404, invalid);
    assert.equal(response.headers.get("location"), null);
  }
  for (const env of [{}, { MODEL_R5_FOLD_ENABLED: "false", MODEL_R5_ORIGINAL_ENABLED: "true" }]) {
    assert.equal((await worker.fetch(request(path), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request("https://www.mmdbkk.com" + path), enabled)).status, 404);
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "OPTIONS"]) {
    const response = await worker.fetch(request(path, { method }), enabled);
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("set-cookie"), null);
  }
});

test("retained account pages stay gated by Stage configuration and cannot consume identity or job query overrides", async () => {
  for (const path of ["profile", "jobs", "more", "availability", "photos", "support"].map(view => STAGING_ROOT + "/" + view)) {
    for (const env of [{}, { MODEL_R5_FOLD_ENABLED: "false" }]) {
      assert.equal((await worker.fetch(request(path), env)).status, 404);
    }
    for (const query of ["?session_id=session_A", "?liff_env=developing", "?lang=th&lang=en", "?lang=unknown", "?model_record_id=recOther"] ) {
      const response = await worker.fetch(request(path + query), enabled);
      assert.equal(response.status, 404, path + query);
      assert.equal(response.headers.get("set-cookie"), null);
    }
  }
});

test("stage assets are hash-checked and fail closed before unapproved or corrupt bytes reach the browser", async () => {
  const name = "r5-worker.css";
  const asset = R5_ASSET_MANIFEST[name];
  const bytes = await readFile(new URL("../../r5/worker/assets/" + name, import.meta.url));
  const calls = [];
  const env = { ...enabled, MODEL_R5_ASSETS: { get: async (key, options) => {
    calls.push({ key, options });
    return bytes;
  } } };
  const response = await worker.fetch(request(STAGING_ASSET_PREFIX + name), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("x-mmd-r5-source-sha256"), asset.sha256);
  assert.equal(response.headers.get("content-type"), asset.contentType);
  assert.deepEqual(calls, [{ key: asset.key, options: { type: "arrayBuffer" } }]);
  assert.equal(await response.text(), bytes.toString().replaceAll("/sigil/model/dashboard-assets/", STAGING_ASSET_PREFIX));
  const head = await worker.fetch(request(STAGING_ASSET_PREFIX + name, { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("set-cookie"), null);
  assert.equal(await head.text(), "");
  const cached = await worker.fetch(request(STAGING_ASSET_PREFIX + name, { headers: { "if-none-match": response.headers.get("etag") } }), env);
  assert.equal(cached.status, 304);
  assert.equal(cached.headers.get("set-cookie"), null);
  assert.equal(await cached.text(), "");
  for (const storage of [undefined, { get: async () => null }, { get: async () => new TextEncoder().encode("modified asset") }, { get: async () => { throw new Error("unavailable"); } }]) {
    const unavailable = await worker.fetch(request(STAGING_ASSET_PREFIX + name), { ...enabled, MODEL_R5_ASSETS: storage });
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get("set-cookie"), null);
  }
  const unknown = await worker.fetch(request(STAGING_ASSET_PREFIX + "unapproved.js"), env);
  assert.equal(unknown.status, 404);
  assert.equal(unknown.headers.get("set-cookie"), null);
});

test("Verify consumes the Published MY MODEL SDK and canonical exchange before its fixed stage destination", async () => {
  const response = await worker.fetch(request(STAGING_ROOT + "?next=https%3A%2F%2Fexample.invalid&liff_env=developing&world=sigil", {
    headers: { cookie: "mmd_model_selected_job_session=sess_SYNTHETIC_PREVIOUS; mmd_liff_boot=1" },
  }), enabled);
  const html = await response.text();
  assert.equal(response.headers.get("set-cookie"), clearNavigationHint);
  assert.equal(html, stagingVerifyHtml());
  const result = await runVerify(html);
  assert.deepEqual(result.events, ["init", "ready", "token", "exchange", "redirect"]);
  assert.deepEqual(result.initCalls, [{ liffId: PUBLISHED_MODEL_LIFF_ID }]);
  assert.deepEqual(result.loginCalls, []);
  assert.deepEqual(result.redirects, [STAGING_FOLD_ROOT]);
  assert.equal(result.calls.length, 1);
  const { url, options } = result.calls[0];
  assert.equal(url, "/v1/model/liff/exchange");
  assert.equal(options.method, "POST");
  assert.equal(options.credentials, "include");
  assert.equal(options.cache, "no-store");
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(options.body), { idToken: "SYNTHETIC_MODEL_IDENTITY_FOR_OFFLINE_TEST_ONLY", environment: "published" });
  assert.ok(html.includes('id="fallback" href="' + STAGING_VERIFY_URL + '"'));
  assert.equal(html.includes(STAGING_LINE_URL), false);
  assert.doesNotMatch(html, /example\.invalid|sess_SYNTHETIC_PREVIOUS|2012247942-w3oDpgpB|__Host-modelqa/);
});

test("scoped Console Verify preserves only its selected session and language through login and successful exchange", async () => {
  for (const lang of [null, "th", "en", "zh"]) for (const sessionId of [null, "synthetic-stage-console_A", "synthetic.session:A-1", "s".repeat(160)]) {
    const verify = new URL(STAGING_LOGIN_REDIRECT_URI);
    verify.searchParams.set("return_to", "console");
    if (sessionId !== null) verify.searchParams.set("session_id", sessionId);
    if (lang !== null) verify.searchParams.set("lang", lang);
    const destination = new URL(STAGING_FOLD_ROOT + "/job", STAGING_ORIGIN);
    if (sessionId !== null) destination.searchParams.set("session_id", sessionId);
    if (lang !== null) destination.searchParams.set("lang", lang);
    const response = await worker.fetch(new Request(verify.href + "&next=https%3A%2F%2Fexample.invalid&liff_env=developing"), enabled);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), clearNavigationHint);
    const html = await response.text();
    assert.doesNotMatch(html, /example\.invalid|2010864852-MuzunIKU/);
    const external = await runVerify(html, { loggedIn: false });
    assert.deepEqual(external.events, ["init", "ready", "login"]);
    assert.deepEqual(external.loginCalls, [{ redirectUri: verify.href }]);
    assert.deepEqual(external.calls, []);
    const ready = await runVerify(html);
    assert.deepEqual(ready.initCalls, [{ liffId: PUBLISHED_MODEL_LIFF_ID }]);
    assert.deepEqual(ready.events, ["init", "ready", "token", "exchange", "redirect"]);
    assert.deepEqual(ready.redirects, [destination.pathname + destination.search]);
    const returned = await worker.fetch(new Request(destination), enabled);
    assert.equal(returned.status, 200, "the verified return must reach the operational Console");
    assert.equal(returned.headers.get("x-mmd-page"), "my-model-r5-console");
    assert.equal(ready.calls[0].url, "/v1/model/liff/exchange");
    assert.deepEqual(JSON.parse(ready.calls[0].options.body), {
      idToken: "SYNTHETIC_MODEL_IDENTITY_FOR_OFFLINE_TEST_ONLY", environment: "published",
    });
    // Published MINIAPP concat returns through the unchanged primary route.
    // The nested flow must still select the SDK before the Stage secondary.
    const callback = new URL(primaryRoot);
    callback.searchParams.set("liff.state", "/r5-qa" + verify.search);
    assert.equal(primarySource.shouldServeLiffPrimaryBootstrap(new Request(callback)), true);
    assert.equal(primarySource.shouldServeWebflowDashboard(new Request(callback)), false);
  }
});

test("Console Verify rejects ambiguous or invalid targets before loading the SDK or clearing navigation", async () => {
  for (const query of [
    "return_to=https%3A%2F%2Fexample.invalid", "return_to=%2Fsigil%2Fmodel%2Fconsole",
    "return_to=console&return_to=console", "return_to=console&return_to=other",
    "session_id=synthetic-session", "return_to=console&session_id=", "return_to=console&session_id=%3Cscript%3E",
    "return_to=console&session_id=A&session_id=B", "return_to=console&session_id=A&session_id=A",
    "return_to=console&session_id=" + "x".repeat(161), "return_to=console&session_id=synthetic%2Fother",
    "return_to=console&lang=TH", "return_to=console&lang=en&lang=en", "return_to=console&lang=en&lang=zh",
  ]) for (const method of ["GET", "HEAD"]) {
    const response = await worker.fetch(request(STAGING_ROOT + "?" + query, { method }), enabled);
    assert.equal(response.status, 400, query);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.doesNotMatch(await response.text(), /liff|<script|example\.invalid/);
  }
  assert.throws(() => stagingVerifyHtml({ returnTo: "https://example.invalid" }), /model_r5_verify_return_invalid/);
});

test("scoped Console returns require a successful exchange and account changes discard the old target", async () => {
  const url = STAGING_ROOT + "?return_to=console&session_id=synthetic-old-session&lang=en";
  const response = await worker.fetch(request(url), enabled);
  const html = await response.text();
  for (const reply of [
    { status: 401, body: { ok: false, error: "model_session_expired" } },
    { status: 202, body: { ok: true } },
    { status: 409, body: { ok: false, error: "identity_review_required" } },
    { invalidJson: true },
  ]) {
    const result = await runVerify(html, reply);
    assert.deepEqual(result.redirects, []);
  }
  const chooser = await worker.fetch(request(url + "&account=change"), enabled);
  const chooserHtml = await chooser.text();
  assert.doesNotMatch(chooserHtml, /synthetic-old-session/);
  const result = await runVerify(chooserHtml);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.redirects, []);
  assert.match(result.nodes.status.textContent, /เลือกบัญชี LINE/);
});

test("direct stage retains the shared recovery script with only fixed stage URLs and its external-login gate", () => {
  const scriptOf = html => html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const production = scriptOf(liffPrimaryBootstrapHtml(new Request(STAGING_ORIGIN + "/sigil/model/dashboard?flow=verify"), enabled));
  const stage = scriptOf(stagingVerifyHtml());
  const destination = 'var dashboard=new URL("/sigil/model/console/fold",window.location.origin);';
  const start = "\n      /* model-r5-staging-external-login */";
  const end = "      /* end-model-r5-staging-external-login */";
  assert.equal(stage.split(start).length, 2);
  assert.equal(stage.split(end).length, 2);
  const from = stage.indexOf(start);
  const to = stage.indexOf(end, from) + end.length;
  assert.ok(to > from);
  const loginGate = stage.slice(from, to);
  assert.match(loginGate, /window\.liff\.login\(\{redirectUri:/);
  assert.ok(loginGate.includes(JSON.stringify(STAGING_LOGIN_REDIRECT_URI)));
  assert.doesNotMatch(loginGate, /getIDToken|fetch\(|document\.cookie|withLoginOnExternalBrowser/);
  const withoutLoginGate = stage.slice(0, from) + stage.slice(to);
  assert.equal(production.split(destination).length, 2);
  const expected = production.replace(destination, `var dashboard=new URL(${JSON.stringify(STAGING_FOLD_ROOT)},window.location.origin);`)
    .replaceAll(JSON.stringify(primaryRoot + "?flow=verify&source=model_verify"), JSON.stringify(STAGING_LOGIN_REDIRECT_URI))
    .replaceAll(JSON.stringify(primaryRoot), JSON.stringify(STAGING_VERIFY_URL));
  assert.ok(withoutLoginGate === expected, "stage recovery must remain identical after fixed URL and stage-login substitutions");
});

test("explicit account chooser shows the same Verify without exchanging or clearing Model identity on GET", async () => {
  const response = await worker.fetch(request(STAGING_ROOT + "?account=change", {
    headers: { cookie: "mmd_model_session_v1=SYNTHETIC_EXISTING_SESSION" },
  }), enabled);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), clearNavigationHint);
  const html = await response.text();
  assert.match(html, /id="model-account-switch"/);
  assert.doesNotMatch(html, /SYNTHETIC_EXISTING_SESSION/);
  const result = await runVerify(html);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.loginCalls, []);
  assert.deepEqual(result.redirects, []);
  assert.match(result.nodes.status.textContent, /เลือกบัญชี LINE/);
});

test("explicit staging restart expires the browser Model session and old job hints without touching unrelated sessions", async () => {
  const jar = new CookieJar();
  jar.setCookieSync("mmd_model_session_v1=SYNTHETIC_MODEL; Path=/v1/model; HttpOnly; Secure; SameSite=Lax", STAGING_ORIGIN);
  jar.setCookieSync("mmd_liff_boot=1; Path=/; Secure; SameSite=Lax", STAGING_ORIGIN);
  jar.setCookieSync("mmd_model_selected_job_session=sess_SYNTHETIC_SELECTED; Path=/sigil/model/dashboard; HttpOnly; Secure; SameSite=Lax", STAGING_ORIGIN);
  jar.setCookieSync("unrelated_session=SYNTHETIC_UNRELATED; Path=/; HttpOnly; Secure; SameSite=Lax", STAGING_ORIGIN);
  const response = await worker.fetch(request(STAGING_ROOT, {
    method: "POST", headers: { origin: STAGING_ORIGIN, "x-mmd-account-action": "restart" },
  }), enabled);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, action: "model_browser_session_cleared" });
  rememberResponseCookies(jar, response, STAGING_VERIFY_URL);
  const apiCookies = jar.getCookieStringSync(STAGING_ORIGIN + "/v1/model/profile");
  assert.doesNotMatch(apiCookies, /mmd_model_session_v1|mmd_liff_boot/);
  assert.match(apiCookies, /unrelated_session=SYNTHETIC_UNRELATED/);
  assert.doesNotMatch(jar.getCookieStringSync(primaryRoot), /mmd_model_selected_job_session/);
});

test("staging refuses a changed template when either insertion anchor is absent or duplicated", () => {
  const production = liffPrimaryBootstrapHtml(new Request(STAGING_ORIGIN + "/sigil/model/dashboard?flow=verify"), enabled);
  for (const anchor of [
    "      await initializeLine();",
    'var dashboard=new URL("/sigil/model/console/fold",window.location.origin);',
  ]) {
    assert.equal(production.split(anchor).length, 2);
    assert.throws(() => adaptStagingVerifyHtml(production.replace(anchor, "")), /model_r5_verify_template_mismatch/);
    assert.throws(() => adaptStagingVerifyHtml(production + anchor), /model_r5_verify_template_mismatch/);
  }
});

test("logged-out external entry starts LINE login with the exact stage redirect and stops before reading a token", async () => {
  const response = await worker.fetch(request(STAGING_ROOT + "?redirectUri=https%3A%2F%2Fexample.invalid&next=%2Fsigil%2Fmodel%2Fdashboard", {
    headers: { cookie: "mmd_liff_boot=1; mmd_model_selected_job_session=sess_SYNTHETIC_PREVIOUS" },
  }), enabled);
  const result = await runVerify(await response.text(), { loggedIn: false, inClient: false });
  assert.deepEqual(result.initCalls, [{ liffId: PUBLISHED_MODEL_LIFF_ID }]);
  assert.deepEqual(result.sdkChecks, ["isLoggedIn", "isInClient"]);
  assert.deepEqual(result.events, ["init", "ready", "login"]);
  assert.deepEqual(result.loginCalls, [{ redirectUri: STAGING_LOGIN_REDIRECT_URI }]);
  assert.equal(STAGING_LOGIN_REDIRECT_URI, "https://mmdbkk.com/sigil/model/dashboard/r5-qa?flow=verify");
  assert.deepEqual(result.calls, []);
  assert.deepEqual(result.redirects, []);
  assert.equal(response.headers.get("set-cookie"), clearNavigationHint);
});

test("stage restart selects the existing primary SDK after MINIAPP concat without changing identity or job cookies", async t => {
  const runtimes = [["source primary with r5 disabled", primarySource]];
  if (process.env.MODEL_R5_LIVE_BASELINE) {
    const bytes = await readFile(process.env.MODEL_R5_LIVE_BASELINE);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), "9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b", "use the preserved production module, not a source rebuild");
    runtimes.push(["preserved live primary module", await import("data:text/javascript;base64," + bytes.toString("base64"))]);
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("the callback must select the SDK without a Webflow or API request"); };
  t.after(() => { globalThis.fetch = originalFetch; });

  for (const [name, primary] of runtimes) await t.test(name, async () => {
    const callbackUrl = primaryCallbackUrl(true);
    // Seed the actual old primary navigation cookie. No identity token or API
    // response participates in selecting this presentation route.
    const firstPrimary = await primary.default.fetch(new Request(callbackUrl), {});
    assert.equal(firstPrimary.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
    assert.equal(firstPrimary.headers.get("set-cookie"), "mmd_liff_boot=1; Path=/; Max-Age=120; Secure; SameSite=Lax");

    for (const rememberedJobs of [false, true]) {
      const jar = new CookieJar();
      rememberResponseCookies(jar, firstPrimary, callbackUrl);
      jar.setCookieSync("mmd_model_session_v1=SYNTHETIC_AUTH_UNCHANGED; Path=/v1/model; Secure; HttpOnly; SameSite=Lax", STAGING_ORIGIN + "/v1/model/liff/exchange");
      if (rememberedJobs) {
        jar.setCookieSync("mmd_model_selected_job=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3DSYNTHETIC_JOB; Path=/sigil/model/dashboard; Max-Age=180; Secure; HttpOnly; SameSite=Lax", primaryRoot);
        jar.setCookieSync("mmd_model_selected_job_session=sess_SYNTHETIC_PREVIOUS; Path=/sigil/model/dashboard; Max-Age=180; Secure; HttpOnly; SameSite=Lax", primaryRoot);
      }
      const snapshot = () => jar.serializeSync().cookies
        .filter(cookie => cookie.key !== "mmd_liff_boot")
        .map(({ lastAccessed, ...cookie }) => cookie);
      const protectedCookies = snapshot();

      // Reopening after a primary callback re-arms the hint must work too.
      for (const method of ["GET", "HEAD"]) {
        const suppressed = browserRequest(jar, callbackUrl);
        assert.equal(primary.shouldServeLiffPrimaryBootstrap(suppressed), false);
        if (!rememberedJobs) assert.equal(primary.shouldServeWebflowDashboard(suppressed), true, "flow alone does not defeat a previous navigation hint");

        const stageRequest = browserRequest(jar, STAGING_VERIFY_URL, method);
        assert.doesNotMatch(stageRequest.headers.get("cookie"), /mmd_model_session_v1/, "the API-path auth cookie must not reach stage");
        const stage = await worker.fetch(stageRequest, enabled);
        assert.equal(stage.status, 200);
        assert.deepEqual(responseCookies(stage), [clearNavigationHint]);
        assert.equal(stage.headers.get("cache-control"), "private, no-store");
        rememberResponseCookies(jar, stage, STAGING_VERIFY_URL);
        assert.deepEqual(snapshot(), protectedCookies, "stage must preserve auth and selected-job values, paths, flags and expiry");
        assert.equal(jar.getCookiesSync(STAGING_VERIFY_URL).some(cookie => cookie.key === "mmd_liff_boot"), false);

        if (!rememberedJobs) {
          const missingFlow = browserRequest(jar, primaryCallbackUrl(false));
          assert.equal(primary.shouldServeLiffPrimaryBootstrap(missingFlow), true);
          assert.equal(primary.shouldServeWebflowDashboard(missingFlow), true, "clearing the hint without nested flow still selects Webflow first");
        }
        const callback = browserRequest(jar, callbackUrl);
        assert.equal(primary.shouldServeLiffPrimaryBootstrap(callback), true);
        assert.equal(primary.shouldServeWebflowDashboard(callback), false);
        if (rememberedJobs) assert.match(callback.headers.get("cookie"), /mmd_model_selected_job_session=sess_SYNTHETIC_PREVIOUS/);
        const primaryResponse = await primary.default.fetch(callback, {});
        assert.equal(primaryResponse.status, 200);
        assert.equal(primaryResponse.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
        assert.match(await primaryResponse.text(), /await initializeLine\(\);/);
        rememberResponseCookies(jar, primaryResponse, callbackUrl);
        assert.equal(primary.hasLiffPrimaryBootstrapCookie(browserRequest(jar, callbackUrl)), true);

        // The SDK's secondary destination is stage-owned. Its script ignores
        // remembered jobs and exchanges the logged-in identity before Fold.
        const secondary = await worker.fetch(browserRequest(jar, STAGING_LOGIN_REDIRECT_URI), enabled);
        const result = await runVerify(await secondary.text());
        assert.deepEqual(result.events, ["init", "ready", "token", "exchange", "redirect"]);
        assert.deepEqual(result.redirects, [STAGING_FOLD_ROOT]);
        assert.equal(result.calls[0].url, "/v1/model/liff/exchange");
        assert.deepEqual(responseCookies(secondary), [clearNavigationHint]);
        // Keep the primary-issued hint in this jar to exercise a subsequent
        // direct Verify restart, as happens when another entry was opened.
      }
    }
  });
});

test("LINE in-client entry never starts explicit external login", async () => {
  const loggedIn = await runVerify(stagingVerifyHtml(), { loggedIn: true, inClient: true });
  assert.deepEqual(loggedIn.loginCalls, []);
  assert.equal(loggedIn.calls.length, 1);
  assert.deepEqual(loggedIn.redirects, [STAGING_FOLD_ROOT]);

  const unavailable = await runVerify(stagingVerifyHtml(), { loggedIn: false, inClient: true });
  assert.deepEqual(unavailable.loginCalls, []);
  assert.deepEqual(unavailable.calls, []);
  assert.deepEqual(unavailable.redirects, []);
  assert.equal(unavailable.events.includes("token"), false);
  assert.equal(unavailable.nodes.fallback.hidden, false);
});

test("missing SDK identity or login methods fail safely without a token exchange", async () => {
  for (const [method, loggedIn] of [["isLoggedIn", true], ["isInClient", true], ["login", false], ["getIDToken", true]]) {
    const result = await runVerify(stagingVerifyHtml(), { loggedIn, inClient: false, missingSdkMethods: [method] });
    assert.deepEqual(result.loginCalls, [], method);
    assert.deepEqual(result.calls, [], method);
    assert.deepEqual(result.redirects, [], method);
    assert.equal(result.nodes.fallback.hidden, false, method);
  }
});

test("Verify never redirects after missing identity, rejected/review-only exchanges or unavailable services", async () => {
  for (const [name, reply] of [
    ["SDK failure", { initError: true }],
    ["missing token", { idToken: "" }],
    ["expired identity", { status: 401, body: { ok: false, error: "expired" } }],
    ["rejected model", { status: 403, body: { ok: false, error: "model_not_linked" } }],
    ["review required", { status: 202, body: { ok: false, state: "identity_review_required", error: "identity_review_required" } }],
    ["202 is not verified", { status: 202, body: { ok: true } }],
    ["review state overrides conflicting success", { status: 200, body: { ok: true, state: "identity_review_required" } }],
    ["service unavailable", { status: 503, body: { ok: true } }],
    ["network failure", { networkError: true }],
    ["invalid JSON", { invalidJson: true }],
    ["malformed success", { body: { ok: "true" } }],
    ["empty success", { body: null }],
  ]) {
    const result = await runVerify(stagingVerifyHtml(), reply);
    assert.deepEqual(result.redirects, [], name);
    assert.equal(result.nodes.fallback.hidden, false, name);
    if (reply.initError || reply.idToken === "") assert.equal(result.calls.length, 0, name);
    assert.doesNotMatch(result.nodes.detail.textContent, /SYNTHETIC_MODEL_IDENTITY/, name);
  }
});
