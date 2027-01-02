import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import worker, { shouldServeLiffPrimaryBootstrap } from "./src/index.js";
import { modelLiffDigitalBootstrapHtml } from "./src/model-liff-digital-shell.js";

const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const endpoint = "https://mmdbkk.com/sigil/model/dashboard";
const options = {
  liffId: "2010864854-N34SgCqq",
  sdk: "https://static.line-scdn.net/liff/edge/2/sdk.js",
  fallback: "https://miniapp.line.me/2010864854-N34SgCqq",
};

test("bare Android LINE endpoint serves bootstrap, not a Mini App redirect", async () => {
  const request = new Request(endpoint, { headers: { "user-agent": "Mozilla/5.0 Android Line/15.0.0" } });
  const response = await worker.fetch(request, enabled);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
  assert.equal(response.headers.get("set-cookie"), "mmd_liff_boot=1; Path=/; Max-Age=120; Secure; SameSite=Lax");
  const html = await response.text();
  assert.match(html, /await initializeLine\(\);[\s\S]*getIDToken\(\)[\s\S]*boundedFetch\("\/v1\/model\/liff\/exchange"/);
  assert.doesNotMatch(html, /\/v1\/model\/profile/);
  assert.match(html, /openRegisteredMiniApp/);
});

test("UA is presentation-only; sessions, bootstrap cookie and other namespaces stay unchanged", () => {
  for (const cookie of ["mmd_liff_boot=1", "mmd_model_session_v1=opaque"]) {
    assert.equal(shouldServeLiffPrimaryBootstrap(new Request(endpoint, {
      headers: { "user-agent": "LINE/15.0.0 LIFF", cookie },
    })), false);
  }
  for (const url of [endpoint + "/profile", "https://mmdbkk.com/v1/model/profile", endpoint + "?session_id=sess_example123"]) {
    assert.equal(shouldServeLiffPrimaryBootstrap(new Request(url, {
      headers: { "user-agent": "LINE/15.0.0 LIFF" },
    })), false);
  }
  assert.equal(shouldServeLiffPrimaryBootstrap(new Request(endpoint, { method: "POST", headers: { "user-agent": "LINE/15.0.0" } })), false);
});

test("ordinary browser retains the registered Mini App handoff", async () => {
  const response = await worker.fetch(new Request(endpoint, { headers: { "user-agent": "Mozilla/5.0 Chrome/140" } }), enabled);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), options.fallback);
});

test("HEAD bootstrap has no response body", async () => {
  const response = await worker.fetch(new Request(endpoint, { method: "HEAD", headers: { "user-agent": "LINE/15.0.0" } }), enabled);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

function runtime(liff, context = {}, fetch) {
  const html = modelLiffDigitalBootstrapHtml({ ...options, foldAfterVerify: true });
  const nodes = Object.fromEntries(["status", "session-pill", "fallback", "detail", "loading-meter", "handoff-help", "handoff-sub"].map(id => [id, { hidden: true, textContent: "", addEventListener() {} }]));
  const timers = new Map();
  const scripts = [];
  const window = { liff, ...context };
  let sequence = 0;
  const document = {
    getElementById: id => nodes[id],
    createElement: () => ({ remove() { this.removed = true; } }),
    head: { appendChild: script => scripts.push(script) },
  };
  const code = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  const done = vm.runInNewContext(code, {
    window, document, fetch, AbortController, URL,
    setTimeout: (fn, ms) => { const id = ++sequence; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id),
  });
  return {
    html, nodes, scripts, window, timers, done,
    expire() { const [id, timer] = timers.entries().next().value; timers.delete(id); assert.equal(timer.ms, 12000); timer.fn(); },
  };
}

test("waiting content exists before any SDK load and external script is not parser-blocking", () => {
  const r = runtime();
  assert.doesNotMatch(r.html, /<script\s+src=/);
  assert.ok(r.html.indexOf('id="status"') < r.html.indexOf("document.head.appendChild"));
  assert.equal(r.scripts.length, 1);
  assert.equal(r.scripts[0].async, true);
  assert.equal(r.scripts[0].src, options.sdk);
  assert.match(r.html, /\.mmd-digital-action\[hidden\]\{display:none\}/);
  r.expire();
  return r.done;
});

test("SDK stall shows a bounded error and user-operated fallback", async () => {
  const r = runtime();
  r.expire();
  await r.done;
  assert.equal(r.nodes.detail.textContent, "line_sdk_timeout");
  assert.equal(r.nodes.fallback.hidden, false);
  assert.equal(r.scripts[0].removed, true);
  assert.equal(r.scripts[0].onload, null);
});

test("SDK network failure and loaded-without-SDK fail visibly", async () => {
  for (const event of ["onerror", "onload"]) {
    const r = runtime();
    r.scripts[0][event]();
    await r.done;
    assert.equal(r.nodes.detail.textContent, "line_sdk_unavailable");
    assert.equal(r.nodes.fallback.hidden, false);
    assert.equal(r.timers.size, 0);
  }
});

test("async SDK load completes before a single init and a single Mini App handoff", async () => {
  let calls = 0;
  const r = runtime(undefined, {
    navigator: { userAgent: "Android Line/15" },
    location: { pathname: "/sigil/model/dashboard", replace() {} },
    sessionStorage: { getItem() {}, setItem() {} },
  });
  r.window.liff = { isInClient: () => false, init: async config => { calls++; assert.equal(config.liffId, options.liffId); } };
  r.scripts[0].onload();
  await r.done;
  assert.equal(calls, 1);
  assert.equal(r.nodes.fallback.hidden, false);
  assert.equal(r.scripts[0].onload, null);
  assert.equal(r.timers.size, 0);
});

test("init timeout cannot resume after late SDK success", async () => {
  let resolveInit;
  const r = runtime({ init: () => new Promise(resolve => { resolveInit = resolve; }) });
  await Promise.resolve();
  await Promise.resolve();
  r.expire();
  await r.done;
  resolveInit();
  await Promise.resolve();
  assert.equal(r.nodes.detail.textContent, "line_init_timeout");
  assert.equal(r.nodes.fallback.hidden, false);
  assert.equal(r.timers.size, 0);
});

test("missing identity in the Mini App shows manual fallback without retry", async () => {
  const r = keepMemo({ inClient: true });
  await r.done;
  assert.equal(r.nodes.fallback.hidden, false);
  assert.equal(r.timers.size, 0);
  assert.deepEqual(r.redirects, []);
  assert.deepEqual(r.requests, []);
});

test("raw SDK errors never expose credential URLs", async () => {
  const r = runtime({ init: async () => { throw new Error("https://example.invalid/#access_token=secret-fixture"); } });
  await r.done;
  assert.equal(r.nodes.detail.textContent, "line_connection_failed");
  assert.doesNotMatch(r.nodes.detail.textContent, /access_token|secret-fixture/);
});

// Keep Memo opens an ordinary LINE webview first. The Mini App owns login.
function keepMemo({ hash = "", search = "", inClient = false, ua = "iPhone Line/15.0", storage = new Map(), blocked = false, token = null, initError = false } = {}) {
  const redirects = [], requests = [];
  const r = runtime({
    init: async () => { if (initError) throw new Error("init rejected"); },
    isInClient: () => inClient,
    getIDToken: () => token,
  }, {
    navigator: { userAgent: ua },
    location: { pathname: "/sigil/model/dashboard", search, hash, replace: url => redirects.push(url) },
    sessionStorage: {
      getItem: key => storage.get(key),
      setItem(key, value) { if (blocked) throw new Error("unavailable"); storage.set(key, value); },
    },
  }, async url => { requests.push(url); return { status: 403, ok: false, json: async () => ({ ok: false }) }; });
  return { ...r, redirects, requests };
}

test("Keep Memo stays neutral after returning from the Mini App, even without visibility events", async () => {
  const storage = new Map();
  const first = keepMemo({ storage, ua: "Mozilla/5.0 (iPhone) Mobile/15E148 Line/15.0" });
  await first.done;
  assert.deepEqual(first.redirects, [options.fallback]);
  assert.deepEqual(first.requests, []);
  assert.equal(first.timers.size, 0, "no delayed failure after returning from LINE");
  assert.doesNotMatch(first.html, /line_redirect_timeout/);
  const again = keepMemo({ storage });
  await again.done;
  assert.deepEqual(again.redirects, []);
  for (const r of [first, again]) {
    assert.equal(r.timers.size, 0);
    assert.equal(r.nodes.detail.textContent, "");
    assert.equal(r.nodes["session-pill"].textContent, "MY MODEL");
    assert.equal(r.nodes["loading-meter"].hidden, true);
    assert.equal(r.nodes["handoff-sub"].hidden, true);
    assert.match(r.nodes["handoff-help"].textContent, /ปิดหน้านี้/);
    assert.equal(r.nodes.fallback.hidden, false);
    assert.equal(r.nodes.fallback.textContent, "เปิด MY MODEL");
    assert.deepEqual(r.requests, []);
  }
});

test("preserve callbacks, client, external browser and manual fallback when storage is blocked", async () => {
  for (const args of [{ hash: "#fixture" }, { search: "?liff.state=/" }, { inClient: true }, { ua: "Safari" }, { blocked: true }]) {
    const r = keepMemo(args);
    await r.done;
    assert.deepEqual(r.redirects, []);
    assert.deepEqual(r.requests, []);
    assert.equal(r.nodes.fallback.hidden, false);
  }
});

test("external LINE init rejection hands off once without exchanging identity", async () => {
  const r = keepMemo({ initError: true });
  await r.done;
  assert.deepEqual(r.redirects, [options.fallback]);
  assert.deepEqual(r.requests, []);
});

test("a refused exchange never causes a second login", async () => {
  const r = keepMemo({ token: "fixture" });
  await r.done;
  assert.deepEqual(r.requests, ["/v1/model/liff/exchange"]);
  assert.deepEqual(r.redirects, []);
  assert.equal(r.nodes.fallback.hidden, false);
});
