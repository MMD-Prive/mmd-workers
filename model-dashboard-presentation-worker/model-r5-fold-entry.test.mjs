import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import worker, { isModelR5FoldEntry, liffPrimaryBootstrapHtml } from "./src/index.js";
import { modelLiffDigitalBootstrapHtml } from "./src/model-liff-digital-shell.js";

const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const root = "https://www.mmdbkk.com/sigil/model/dashboard";

async function runBootstrap(html, {
  origin = "https://www.mmdbkk.com",
  idToken = "SYNTHETIC_NO_REAL_CREDENTIAL",
  status = 200,
  body = { ok: true },
  invalidJson = false,
  exchangeStall = "",
} = {}) {
  const nodes = Object.fromEntries(["status", "session-pill", "fallback", "detail", "loading-meter"].map((id) => [id, {
    textContent: "", hidden: false, addEventListener() {},
  }]));
  const requests = [], redirects = [], events = [];
  const timers = new Map();
  let timerId = 0, releasePending;
  const stall = value => new Promise(resolve => {
    releasePending = () => resolve(value);
    queueMicrotask(() => {
      const deadline = [...timers.values()].find(timer => timer.delay === 15000);
      assert.ok(deadline, "Fold exchange must have a 15-second deadline");
      deadline.callback();
    });
  });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  await runInNewContext(script, {
    URL, URLSearchParams, AbortController,
    setTimeout: exchangeStall ? (callback, delay) => {
      timers.set(++timerId, { callback, delay });
      return timerId;
    } : setTimeout,
    clearTimeout: exchangeStall ? id => timers.delete(id) : clearTimeout,
    document: { getElementById: (id) => nodes[id] },
    window: {
      liff: {
        init: async () => { events.push("init"); await Promise.resolve(); events.push("ready"); },
        getIDToken: () => { events.push("token"); return idToken; },
      },
      location: { origin, replace: (url) => { events.push("redirect"); redirects.push(url); } },
    },
    fetch: async (url, options) => {
      events.push("exchange");
      requests.push({ url, options });
      const response = {
        status, ok: status >= 200 && status < 300,
        json: async () => {
          if (invalidJson) throw new SyntaxError("synthetic invalid JSON");
          return exchangeStall === "body" ? stall(body) : body;
        },
      };
      return exchangeStall === "headers" ? stall(response) : response;
    },
  });
  return { requests, redirects, events, nodes, releasePending };
}

test("r5 destination is default-off and cannot be enabled by browser query or cookie", async () => {
  const request = new Request(`${root}?flow=verify&MODEL_R5_FOLD_ENABLED=true`, {
    headers: { cookie: "MODEL_R5_FOLD_ENABLED=true" },
  });
  for (const env of [undefined, {}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }]) {
    assert.equal(isModelR5FoldEntry(request, env), false);
    const result = await runBootstrap(liffPrimaryBootstrapHtml(request, env));
    assert.deepEqual(result.redirects, ["/sigil/model/dashboard"]);
  }
});

test("generic LINE entry consumes SDK and canonical exchange before same-host Fold navigation", async () => {
  for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
    for (const environment of ["published", "review", "developing"]) {
      const url = new URL(`https://${host}/sigil/model/dashboard`);
      url.searchParams.set("liff.state", `/?flow=verify&source=model_login&liff_env=${environment}`);
      const request = new Request(url, { headers: { "user-agent": "Line/15.0.0" } });
      assert.equal(isModelR5FoldEntry(request, enabled), true);
      const result = await runBootstrap(liffPrimaryBootstrapHtml(request, enabled), { origin: url.origin });
      assert.deepEqual(result.events, ["init", "ready", "token", "exchange", "redirect"]);
      assert.equal(result.requests.length, 1);
      assert.equal(result.requests[0].url, "/v1/model/liff/exchange");
      assert.equal(result.requests[0].options.credentials, "include");
      assert.equal(result.requests[0].options.cache, "no-store");
      assert.ok(result.requests[0].options.signal instanceof AbortSignal);
      assert.equal(JSON.parse(result.requests[0].options.body).environment, environment);
      assert.deepEqual(result.redirects, ["/sigil/model/console/fold" + (environment === "published" ? "" : `?liff_env=${environment}`)]);
      assert.equal(new URL(result.redirects[0], url).origin, url.origin);
    }
  }
});

test("missing identity and failed, review-only, or malformed exchanges never reach Fold", async () => {
  const html = liffPrimaryBootstrapHtml(new Request(`${root}?flow=verify`), enabled);
  for (const reply of [
    { idToken: "" },
    { status: 401, body: { ok: false } },
    { status: 503, body: { ok: true } },
    { status: 202, body: { ok: false, state: "identity_review_required" } },
    { status: 202, body: { ok: true } },
    { status: 200, body: { ok: true, state: "identity_review_required" } },
    { body: { ok: "true" } },
    { body: null },
    { invalidJson: true },
  ]) {
    const result = await runBootstrap(html, reply);
    assert.deepEqual(result.redirects, []);
    assert.equal(result.nodes.fallback.hidden, false);
  }
});

test("Fold review responses retain the safe identity hold instead of a generic connection error", async () => {
  const html = liffPrimaryBootstrapHtml(new Request(`${root}?flow=verify`), enabled);
  for (const body of [
    { ok: false, state: "identity_review_required", error: "model_not_linked" },
    { ok: false, error: "identity_review_required" },
  ]) {
    const result = await runBootstrap(html, { status: 202, body });
    assert.deepEqual(result.redirects, []);
    assert.equal(result.nodes.detail.textContent, "identity_review_required");
    assert.match(result.nodes.status.textContent, /กำลังตรวจสอบการเชื่อมข้อมูลเดิม/);
    assert.equal(result.nodes.fallback.href, "https://lin.ee/xRqsALs");
  }
});

test("Fold exchange deadline covers stalled headers and JSON and ignores a late successful response", async () => {
  const html = liffPrimaryBootstrapHtml(new Request(`${root}?flow=verify`), enabled);
  for (const exchangeStall of ["headers", "body"]) {
    const result = await runBootstrap(html, { exchangeStall });
    assert.equal(result.requests.length, 1);
    assert.equal(result.requests[0].options.signal.aborted, true);
    assert.deepEqual(result.redirects, []);
    assert.equal(result.nodes.fallback.hidden, false);
    assert.equal(result.nodes.detail.textContent, "model_job_request_timeout");
    result.releasePending();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(result.redirects, [], "late success cannot navigate after " + exchangeStall + " timeout");
  }
});

test("flagged root handles primary and secondary LINE callbacks before the Webflow branch", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected Webflow proxy"); };
  try {
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      for (const suffix of ["", "/", "?flow=verify&source=model_login", "?liff.state=%3Fflow%3Dverify", "?liff.state=%2F%3Fliff_env%3Ddeveloping"]) {
        for (const cookie of ["", "mmd_liff_boot=1", "mmd_model_session_v1=SYNTHETIC_HINT_ONLY; mmd_liff_boot=1"]) {
          const request = new Request(`https://${host}/sigil/model/dashboard${suffix}`, {
            headers: { "user-agent": "Mozilla/5.0 Line/15.0.0", cookie },
          });
          const response = await worker.fetch(request, enabled);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get("location"), null);
          assert.equal(response.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
          assert.match(response.headers.get("cache-control"), /no-store/);
          const result = await runBootstrap(await response.text(), { status: 401, body: { ok: false } });
          assert.deepEqual(result.redirects, []);
        }
      }
    }
    const head = await worker.fetch(new Request(`${root}?liff.state=%3Fflow%3Dverify`, { method: "HEAD" }), enabled);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  } finally { globalThis.fetch = originalFetch; }
});

test("dashboard reverify reaches Fold after verification for direct and nested callbacks despite old boot hints", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("reverify must not fetch the legacy Webflow dashboard"); };
  try {
    for (const query of ["source=model_dashboard_reverify", "flow=verify&source=model_dashboard_reverify"]) {
      for (const suffix of [`?${query}`, `?liff.state=${encodeURIComponent("/?" + query)}`]) {
        for (const cookie of ["", "mmd_liff_boot=1", "mmd_model_session_v1=SYNTHETIC_HINT_ONLY; mmd_liff_boot=1"]) {
          const request = new Request(root + suffix, { headers: { "user-agent": "Line/15.0.0", cookie } });
          assert.equal(isModelR5FoldEntry(request), false, "reverify remains default-off");
          assert.equal(isModelR5FoldEntry(request, enabled), true);
          const response = await worker.fetch(request, enabled);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
          const html = await response.text();
          const run = await runBootstrap(html);
          assert.deepEqual(run.events, ["init", "ready", "token", "exchange", "redirect"]);
          assert.equal(run.requests.length, 1);
          assert.equal(run.requests[0].url, "/v1/model/liff/exchange");
          assert.equal(run.requests[0].options.credentials, "include");
          assert.deepEqual(run.redirects, ["/sigil/model/console/fold"]);
          assert.deepEqual((await runBootstrap(html, { status: 401, body: { ok: false } })).redirects, []);
        }
      }
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("external entry uses the existing MiniApp handoff for the selected environment, without trusting a session hint", async () => {
  for (const [environment, liffId] of [["published", "2010864854-N34SgCqq"], ["review", "2010864853-7SqCQVxy"], ["developing", "2010864852-MuzunIKU"]]) {
    const request = new Request(`${root}?flow=verify&liff_env=${environment}&lang=en`, {
      headers: { "user-agent": "Mozilla/5.0", cookie: "mmd_model_session_v1=SYNTHETIC_HINT_ONLY" },
    });
    const response = await worker.fetch(request, enabled);
    assert.equal(response.status, 302);
    const location = new URL(response.headers.get("location"));
    assert.equal(location.origin, "https://miniapp.line.me");
    assert.equal(location.pathname, `/${liffId}/`);
    assert.equal(location.searchParams.get("flow"), "verify");
    assert.equal(location.searchParams.get("lang"), "en");
    assert.equal(response.headers.get("x-mmd-model-entry"), "line-miniapp-handoff-v1");
  }
});

test("explicit account choice opens Verify directly and ignores only remembered navigation intent", async () => {
  const request = new Request(`${root}?account=change`, {
    headers: { "user-agent": "Mozilla/5.0", cookie: "mmd_model_selected_job_session=sess_synthetic1234; mmd_liff_boot=1" },
  });
  assert.equal(isModelR5FoldEntry(request, enabled), true);
  const response = await worker.fetch(request, enabled);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  const html = await response.text();
  assert.match(html, /id="model-account-switch"/);
  assert.doesNotMatch(html, /sess_synthetic1234/);
  const result = await runBootstrap(html);
  assert.deepEqual(result.events, []);
  assert.deepEqual(result.requests, []);
  assert.deepEqual(result.redirects, []);
  assert.match(result.nodes.status.textContent, /เลือกบัญชี LINE/);
  for (const suffix of ["&flow=apply", "&intent=job_board&job_id=JOB-123", "&return_to=console"]) {
    assert.equal(isModelR5FoldEntry(new Request(root + "?account=change" + suffix), enabled), false);
  }
});

test("browser session reset is flag-gated and uses strict same-origin POST only", async () => {
  for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
    const origin = "https://" + host;
    const url = origin + "/sigil/model/dashboard";
    const reset = () => new Request(url, { method: "POST", headers: { origin, "x-mmd-account-action": "restart" } });
    const closed = await worker.fetch(reset(), {});
    assert.equal(closed.status, 405);
    assert.equal(closed.headers.get("set-cookie"), null);
    const response = await worker.fetch(reset(), enabled);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, action: "model_browser_session_cleared" });
    const cookies = response.headers.get("set-cookie");
    assert.match(cookies, /mmd_model_session_v1=; Path=\/v1\/model; Max-Age=0/);
    assert.doesNotMatch(cookies, /Domain=|mmd_auth|mmd_member/);
    const denied = await worker.fetch(new Request(url, { method: "POST", headers: { origin: "https://example.invalid", "x-mmd-account-action": "restart" } }), enabled);
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("set-cookie"), null);
  }
});

test("explicit destinations, work, applications, Wish, PWA and nested Partner routes retain current bootstrap bytes", () => {
  for (const suffix of [
    "?flow=apply", "?flow=other", "?source=model_wish", "?activation=signed",
    "?source=unknown", "?source=model_dashboard_reverify&intent=job_board&job_id=JOB-123",
    "?source=model_dashboard_reverify&return_to=console",
    "?liff.state=%2F%3Fsource%3Dmodel_dashboard_reverify%26intent%3Djob_board%26job_id%3DJOB-123",
    "?intent=job_board&job_id=JOB-123", "?handoff=job-confirmed",
    "?return_to=console", "?return_to=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Dsynthetic",
    "?next=%2Fsigil%2Fmodel%2Fprofile", "?job_id=JOB-123", "?session_id=sess_synthetic1234",
    "?briefs=1", "?brief_id=brf_synthetic1234", "?launch=pwa", "/jobs", "/wish",
    "?liff.state=%2Fpartner-login%3Fflow%3Dverify", "?liff_state=%2Fprofile",
    "?liff.state=%3Fnext%3D%252Fsigil%252Fmodel%252Fprofile",
    "?liff.state=%3Factivation%3Dsigned", "?liff.state=%3Fsource%3Dmodel_wish",
    "?liff.state=%2F&liff_state=%2Fpartner-login",
  ]) {
    const request = new Request(root + suffix);
    assert.equal(isModelR5FoldEntry(request, enabled), false, suffix);
    assert.equal(liffPrimaryBootstrapHtml(request, enabled), liffPrimaryBootstrapHtml(request), suffix);
  }
  for (const cookie of [
    "mmd_model_selected_job_session=sess_synthetic1234",
    "mmd_model_selected_job=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Dsynthetic",
  ]) {
    const request = new Request(root, { headers: { cookie } });
    assert.equal(isModelR5FoldEntry(request, enabled), false);
    assert.equal(liffPrimaryBootstrapHtml(request, enabled), liffPrimaryBootstrapHtml(request));
  }
  assert.equal(isModelR5FoldEntry(new Request(root, { method: "POST" }), enabled), false);
});

test("Partner callback still uses its own SDK flow without a Model exchange", async () => {
  const request = new Request("https://mmdbkk.com/sigil/model/dashboard?liff.state=%2Fpartner-login%3Fflow%3Dverify");
  const response = await worker.fetch(request, enabled);
  assert.equal(response.headers.get("x-mmd-model-entry"), "partner-liff-primary");
  const html = await response.text();
  assert.doesNotMatch(html, /\/v1\/model\/liff\/exchange|\/sigil\/model\/console\/fold/);
});

test("renderer routing option cannot override an explicit confirmed-job destination", async () => {
  const result = await runBootstrap(modelLiffDigitalBootstrapHtml({
    liffId: "synthetic-liff-id", fallback: "https://miniapp.line.me/", sdk: "",
    foldAfterVerify: true, returnTo: "/sigil/confirm/job-model?t=synthetic",
  }));
  assert.deepEqual(result.redirects, ["/sigil/confirm/job-model?t=synthetic"]);
  assert.equal(result.requests[0].url, "/v1/model/liff/exchange");
});
