import test from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { isR5ConsolePath, r5ConsoleResponse } from "../src/r5-console-routes.js";
import { R5_CONSOLE_ORIGINAL_HTML, R5_CONSOLE_SOURCE_RECEIPT } from "../src/artifacts/r5-console-original.js";

const origin = "https://mmdbkk.com";
const production = {
  foldRoot: "/sigil/model/console/fold",
  assetPrefix: "/sigil/model/console/r5-assets/",
  loginPath: "/sigil/model/login",
  accountRoot: "/sigil/model/dashboard",
};
const staging = {
  foldRoot: "/sigil/model/dashboard/r5-qa/fold",
  assetPrefix: "/sigil/model/dashboard/r5-qa/assets/",
  loginPath: "/sigil/model/dashboard/r5-qa",
  accountRoot: "/sigil/model/dashboard/r5-qa",
};
const labels = readFileSync(new URL("../../r5/worker/assets/r5-console-labels.js", import.meta.url), "utf8");
const sha = value => createHash("sha256").update(value).digest("hex");
const tick = () => new Promise(setImmediate);
async function settle() { for (let i = 0; i < 8; i++) await tick(); }
const baseJob = {
  session_id: "session_A", state: "confirmed", normalized_state: "confirmed",
  allowed_actions: ["start_travel"], model_work_lane: "public_model",
  payout_terms: { money_lane: "public_model" }, pay_model_thb: 12000,
  job_type: "Fixture dinner", job_date: "2026-12-14", start_time: "2026-12-14T19:00:00+07:00",
  location_name: "Fixture venue", client_name: "Fixture client",
};
const stages = {
  offered: ["accept_job", "decline_job"], confirmed: ["start_travel"],
  en_route: ["mark_arrived"], arrived: ["mark_met_customer"],
  met_customer: [], final_payment_confirmed: ["start_work"],
  work_started: ["mark_work_finished"], work_finished: ["confirm_separated"], separated: [],
};
const transitions = {
  accept_job: "confirmed", start_travel: "en_route", mark_arrived: "arrived",
  mark_met_customer: "met_customer", start_work: "work_started",
  mark_work_finished: "work_finished", confirm_separated: "separated",
};

function fixture({ state = "confirmed", session = null, currentStatus = 200, currentBody } = {}) {
  const data = {
    requests: [], currentStatus, currentBody,
    session: session || { ...baseJob, state, normalized_state: state, allowed_actions: stages[state] || [] },
    currentWait: null, postWait: null, actionError: null,
  };
  data.fetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), origin);
    const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const body = typeof init.body === "string" ? JSON.parse(init.body) : null;
    data.requests.push({ url, method, body, init });
    assert.equal(url.origin, origin, "no provider or live API calls leave the fixture");
    assert.ok(["include", "same-origin"].includes(init.credentials), "retain the existing API cookie");
    if (url.pathname === "/v1/model/session/current" && method === "GET") {
      if (data.currentWait) await data.currentWait;
      return Response.json(data.currentBody === undefined ? { ok: true, session: data.session } : data.currentBody,
        { status: data.currentStatus });
    }
    if (url.pathname === "/v1/model/session/travel" && method === "GET") {
      return Response.json({ ok: true, session_id: data.session.session_id, state: data.session.normalized_state,
        server_now: "2026-12-14T09:00:00Z", submissions: [], eta: { status: "missing" },
        binding: "fixture-binding", revision: 1, can_send: false, can_edit_transport: false,
        can_report_wrong_location: false, messages_remaining: 0, photos_remaining: 0 });
    }
    if (url.pathname === "/v1/model/session/action" && method === "POST") {
      if (data.postWait) await data.postWait;
      if (data.actionError) return Response.json({ ok: false, error: data.actionError.error }, { status: data.actionError.status });
      if (body?.session_id !== data.session.session_id || !data.session.allowed_actions.includes(body.action)) {
        return Response.json({ ok: false, error: "session_context_changed" }, { status: 409 });
      }
      const next = transitions[body.action];
      assert.ok(next, "fixture refuses unsupported mutations");
      data.session = { ...data.session, state: next, normalized_state: next, allowed_actions: stages[next] };
      return Response.json({ ok: true, session: data.session });
    }
    throw new Error("Unexpected fixture request: " + method + " " + url.pathname);
  };
  return data;
}

function parse(html, url = origin + production.foldRoot + "/job") {
  const virtualConsole = new VirtualConsole();
  // JSDOM lacks the nested CSS syntax in the immutable source. Do not run
  // external resources; JavaScript exceptions are still collected below.
  const errors = [];
  virtualConsole.on("jsdomError", error => {
    if (error.type !== "css parsing" && error.type !== "not implemented") errors.push(error);
  });
  const dom = new JSDOM(html, { url, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole });
  return { dom, errors };
}

async function mount(backend, { config = staging, query = "?session_id=session_A&lang=en" } = {}) {
  const url = origin + config.foldRoot + "/job" + query;
  const response = await r5ConsoleResponse(new Request(url), config);
  assert.equal(response.status, 200);
  const { dom, errors } = parse(await response.text(), url);
  const win = dom.window;
  Object.assign(win, { fetch: backend.fetch, Request, Response, Headers, AbortController, AbortSignal,
    TextEncoder, TextDecoder, WebFont: { load() {} } });
  Object.defineProperty(win, "crypto", { value: webcrypto });
  win.matchMedia = query => ({ matches: false, media: query, addListener() {}, removeListener() {} });
  win.scrollTo = () => {};
  for (const script of [...win.document.scripts]) {
    if (!script.src && (!script.type || /javascript|module/.test(script.type))) win.eval(script.textContent);
    else if (new URL(script.src).pathname === config.assetPrefix + "r5-console-labels.js") win.eval(labels);
  }
  await settle();
  assert.deepEqual(errors, [], "actual served inline scripts must run without a JavaScript exception");
  const root = win.document.getElementById("sigil-model-console-v3");
  assert.ok(root?.hasAttribute("data-smc"));
  return { win, doc: win.document, root, backend, close: () => win.close() };
}

const enabledActions = root => [...root.querySelectorAll("[data-primary-actions] [data-action]")]
  .filter(button => !button.disabled && !button.closest("[hidden]"))
  .map(button => button.dataset.action);
const posts = backend => backend.requests.filter(request => request.method === "POST");

test("only the Console child matches; malformed selectors and non-read methods cannot return an operational shell", async () => {
  for (const config of [production, staging]) {
    assert.equal(isR5ConsolePath(config.foldRoot + "/job", config.foldRoot), true);
    for (const path of [config.foldRoot, config.foldRoot + "/tart", config.foldRoot + "/job/extra"]) {
      assert.equal(isR5ConsolePath(path, config.foldRoot), false);
      assert.equal(await r5ConsoleResponse(new Request(origin + path), config), null);
    }
    for (const query of ["?session_id=A&session_id=B", "?session_id=", "?session_id=%3Cscript%3E", "?session_id=A%2FB", "?session_id=" + "s".repeat(161), "?lang=en&lang=th", "?lang=other"]) {
      const response = await r5ConsoleResponse(new Request(origin + config.foldRoot + "/job" + query), config);
      assert.equal(response.status, 400);
      assert.equal(response.headers.has("set-cookie"), false);
      assert.doesNotMatch(await response.text(), /data-smc|async function I\(/);
    }
    const response = await r5ConsoleResponse(new Request(origin + config.foldRoot + "/job", { method: "POST" }), config);
    assert.equal(response.status, 405);
    assert.equal(response.headers.has("set-cookie"), false);
  }
});

test("existing canonical session selectors survive Console reads and a permitted action unchanged", async () => {
  for (const sessionId of ["synthetic.session:A-1", "s".repeat(129), "s".repeat(160)]) {
    const backend = fixture({ session: { ...baseJob, session_id: sessionId } });
    const query = "?" + new URLSearchParams({ session_id: sessionId, lang: "en" });
    const page = await mount(backend, { query });
    try {
      assert.ok(enabledActions(page.root).includes("start_travel"));
      page.root.querySelector('[data-action="start_travel"]').click();
      await settle();
      assert.equal(posts(backend).length, 1);
      assert.equal(posts(backend)[0].body.session_id, sessionId);
      const reads = backend.requests.filter(request => request.url.pathname === "/v1/model/session/current");
      assert.ok(reads.length >= 2);
      assert.ok(reads.every(request => request.url.searchParams.get("session_id") === sessionId));
      assert.equal(page.win.location.pathname, staging.foldRoot + "/job");
    } finally { page.close(); }
  }
});

test("the restored skin explicitly hides the inactive work view during loading, LINE failure and no-job states", async () => {
  const loading = fixture();
  let release;
  loading.currentWait = new Promise(resolve => { release = resolve; });
  for (const [backend, query] of [
    [loading, "?lang=en"],
    [fixture({ currentStatus: 401, currentBody: { ok: false, error: "model_session_expired" } }), "?lang=en"],
    [fixture({ currentStatus: 404, currentBody: { ok: false, error: "session_not_found" } }), "?lang=en"],
  ]) {
    const page = await mount(backend, { query });
    try {
      const work = page.root.querySelector('[data-view="work"]');
      assert.equal(work.hidden, true);
      const rules = [...page.doc.getElementById("r5-console-state-visibility").sheet.cssRules];
      assert.ok(rules.some(rule => work.matches(rule.selectorText) && rule.style.display === "none" &&
        rule.style.getPropertyPriority("display") === "important"),
      "the authored skin must honor the controller's actual hidden attribute despite its important work layout");
      assert.equal(page.win.getComputedStyle(work).display, "none");
      assert.equal(posts(backend).length, 0);
    } finally { page.close(); }
  }
  release();
});

test("leaving the operational Console destroys the work view travel controller and aborts its reads", async () => {
  const backend = fixture({ state: "en_route" });
  const page = await mount(backend);
  try {
    const work = page.root.querySelector('[data-view="work"]');
    assert.ok(work._mmdTravel, "the original runtime owns travel state on the work view");
    const travel = backend.requests.filter(request => request.url.pathname === "/v1/model/session/travel");
    assert.ok(travel.length > 0);
    assert.ok(travel.every(request => request.init.signal?.aborted === false));
    page.win.dispatchEvent(new page.win.PageTransitionEvent("pagehide"));
    assert.equal(work._mmdTravel, undefined);
    assert.ok(travel.every(request => request.init.signal.aborted));
    assert.equal(page.doc.getElementById("sigil-model-console-v3"), null);
    assert.equal(posts(backend).length, 0);
  } finally { page.close(); }
});

test("served Production and Stage preserve the original operational tail, forms and styles with fixed presentation routes", async () => {
  assert.equal(sha(R5_CONSOLE_ORIGINAL_HTML), R5_CONSOLE_SOURCE_RECEIPT.sha256);
  assert.equal(Buffer.byteLength(R5_CONSOLE_ORIGINAL_HTML), R5_CONSOLE_SOURCE_RECEIPT.bytes);
  const original = parse(R5_CONSOLE_ORIGINAL_HTML).dom;
  try {
    const originals = [...original.window.document.scripts];
    for (const config of [production, staging]) {
      const url = origin + config.foldRoot + "/job?session_id=session_A&lang=en";
      const response = await r5ConsoleResponse(new Request(url), config);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.equal(response.headers.has("set-cookie"), false);
      const served = parse(await response.text(), url).dom;
      try {
        const doc = served.window.document;
        const root = doc.querySelector("#sigil-model-console-v3[data-smc]");
        assert.equal(root.dataset.currentEndpoint, "/v1/model/session/current?session_id=session_A");
        assert.equal(root.dataset.actionEndpoint, "/v1/model/session/action");
        assert.ok(doc.querySelector('link[href="' + config.assetPrefix + 'r5-console.css"]'));
        assert.ok(doc.querySelector('link[href="' + config.assetPrefix + 'r5-console-fold.css"]'));
        assert.ok(doc.querySelector('script[src="' + config.assetPrefix + 'r5-console-labels.js"]'));
        const scripts = [...doc.scripts].map(script => script.textContent);
        const recovery = new URL(config.loginPath, origin);
        recovery.searchParams.set("return_to", "console");
        recovery.searchParams.set("session_id", "session_A");
        recovery.searchParams.set("lang", "en");
        const undoPresentation = code => {
          let restored = code.replaceAll(config.assetPrefix, "/sigil/model/dashboard-assets/")
            .replace('root.dataset.foldSide = "neutral";', "delete root.dataset.foldSide;")
            .replace('card.closest("#sigil-model-console-v3").dataset.foldSide = "neutral";', 'delete card.closest("#sigil-model-console-v3").dataset.foldSide;')
            .replace("new URL(" + JSON.stringify(recovery.href) + ")", 'new URL("https://miniapp.line.me/2010864854-N34SgCqq/")');
          for (const [from, to] of [[config.accountRoot + "/jobs", "/sigil/model/dashboard/jobs"],
            [config.accountRoot + "/more", "/sigil/model/dashboard/more"], [config.foldRoot, "/sigil/model/dashboard"]]) {
            for (const quote of ['"', "'"]) restored = restored.replaceAll(quote + from + "?lang=en" + quote, quote + to + quote);
          }
          return restored;
        };
        const restoredScripts = scripts.map(undoPresentation);
        const originalInline = originals.filter(script => script.textContent.trim()).map(script => script.textContent);
        for (const script of originals.filter(script => script.textContent.trim())) {
          assert.ok(restoredScripts.includes(script.textContent), "every original inline script survives only the declared presentation bindings");
        }
        assert.deepEqual([...doc.scripts].filter(script => script.textContent.trim() &&
          !originalInline.includes(undoPresentation(script.textContent))).map(script => script.id), ["model-console-help", "r5-console-lifecycle"],
        "only the help button and the navigation lifecycle binding may be added; no second action engine");
        const main = scripts.filter(code => code.includes("function T(){"));
        assert.equal(main.length, 1, "one existing operational engine");
        const tail = main[0].slice(main[0].indexOf("function T(){"));
        assert.equal(sha(tail), R5_CONSOLE_SOURCE_RECEIPT.controller_tail.sha256);
        for (const index of [10, 11]) assert.ok(scripts.includes(originals[index].textContent), "original payout/decline handler unchanged");
        const styles = [...doc.querySelectorAll("style")].map(style => style.textContent);
        for (const style of original.window.document.querySelectorAll("style")) {
          assert.ok(styles.includes(style.textContent.replaceAll("/sigil/model/dashboard-assets/", config.assetPrefix)), "original style body retained");
        }
        assert.ok(doc.getElementById("r5-console-state-visibility")?.textContent.includes(".smcv3-hidden"),
          "the original work layout must not override inactive-state visibility");
        assert.equal(doc.querySelector("[data-r5-fold-shell]"), null, "Console document must not also boot the SSR bridge");
      } finally { served.window.close(); }
      const head = await r5ConsoleResponse(new Request(url, { method: "HEAD" }), config);
      assert.equal(head.status, 200);
      assert.equal(await head.text(), "");
    }
  } finally { original.window.close(); }
});

test("original Console completes its permitted lifecycle on the selected job without opening legacy Console", async () => {
  const backend = fixture({ state: "offered" });
  const page = await mount(backend);
  try {
    assert.deepEqual(enabledActions(page.root), ["accept_job", "decline_job"]);
    for (const action of ["accept_job", "start_travel", "mark_arrived", "mark_met_customer"]) {
      assert.ok(enabledActions(page.root).includes(action));
      page.root.querySelector('[data-action="' + action + '"]').click();
      await settle();
      assert.equal(posts(backend).at(-1).body.action, action);
      assert.equal(posts(backend).at(-1).body.session_id, "session_A");
    }
    assert.deepEqual(enabledActions(page.root), [], "meeting the customer cannot authorize start_work");
    backend.session = { ...backend.session, state: "final_payment_confirmed", normalized_state: "final_payment_confirmed",
      allowed_actions: ["start_work"], payment_readiness: { status: "ready" } };
    page.root.querySelector("[data-refresh]").click();
    await settle();
    for (const action of ["start_work", "mark_work_finished", "confirm_separated"]) {
      assert.ok(enabledActions(page.root).includes(action));
      page.root.querySelector('[data-action="' + action + '"]').click();
      await settle();
      assert.equal(posts(backend).at(-1).body.action, action);
    }
    assert.equal(backend.session.normalized_state, "separated");
    assert.deepEqual(enabledActions(page.root), []);
    assert.equal(page.win.location.pathname, staging.foldRoot + "/job");
    const reads = backend.requests.filter(request => request.url.pathname === "/v1/model/session/current");
    assert.ok(reads.length > 1);
    assert.ok(reads.every(request => request.url.searchParams.get("session_id") === "session_A"));
    assert.ok(posts(backend).every(request => request.url.pathname === "/v1/model/session/action" && request.body.session_id === "session_A"));
    assert.match(page.root.textContent, /12,000/);
  } finally { page.close(); }
});

test("an in-flight action is sent once and a backend payment denial never advances work", async () => {
  const backend = fixture();
  let release;
  backend.postWait = new Promise(resolve => { release = resolve; });
  const page = await mount(backend);
  try {
    const button = page.root.querySelector('[data-action="start_travel"]');
    button.click(); button.click();
    await settle();
    assert.equal(posts(backend).length, 1);
    assert.equal(button.disabled, true);
    release(); await settle();
    assert.equal(backend.session.normalized_state, "en_route");
  } finally { release(); page.close(); }
  const denied = fixture({ state: "final_payment_confirmed" });
  denied.actionError = { status: 403, error: "payment_not_confirmed" };
  const payment = await mount(denied);
  try {
    payment.root.querySelector('[data-action="start_work"]').click();
    await settle();
    assert.equal(posts(denied).length, 1);
    assert.equal(denied.session.normalized_state, "final_payment_confirmed");
    assert.equal(payment.root.querySelector('[data-action="mark_work_finished"]'), null);
    assert.ok(!/Status saved/.test(payment.root.querySelector("[data-toast]")?.textContent || ""));
  } finally { payment.close(); }
});

test("missing permissions and administrative actions never become enabled Model commands", async () => {
  for (const allowed of [undefined, null, {}, [], ["close_session", "mark_payout_pending", "confirm_final_payment", "request_review"]]) {
    const page = await mount(fixture({ session: { ...baseJob, allowed_actions: allowed } }));
    try {
      assert.deepEqual(enabledActions(page.root), []);
      assert.equal(posts(page.backend).length, 0);
    } finally { page.close(); }
  }
});

test("failed or malformed current reads and a selected-job mismatch cannot show operational controls or payout", async () => {
  for (const [status, body] of [
    [401, { ok: false, error: "model_session_expired" }],
    [403, { ok: false, error: "model_session_invalid" }],
    [409, { ok: false, error: "current_session_review_required" }],
    [503, { ok: false, error: "session_lookup_unavailable" }],
    [200, { ok: false, session: baseJob }], [200, { ok: true }],
    [200, { ok: true, session: "invalid" }],
    [200, { ok: true, session: { ...baseJob, session_id: "session_B" } }],
  ]) {
    const page = await mount(fixture({ currentStatus: status, currentBody: body }));
    try {
      assert.deepEqual(enabledActions(page.root), [], JSON.stringify(body));
      assert.equal(page.root.querySelector('[data-view="work"]').hidden, true);
      assert.equal(page.root.querySelector("[data-model-payout-card]"), null);
      assert.equal(posts(page.backend).length, 0);
    } finally { page.close(); }
  }
});

test("no-job Console stays read-only and neutral while its original empty state remains distinct from selected-job failure", async () => {
  for (const query of ["?lang=en", "?session_id=session_A&lang=en"]) {
    const page = await mount(fixture({ currentStatus: 404, currentBody: { ok: false, error: "session_not_found" } }), { query });
    try {
      assert.equal(page.root.dataset.foldSide, "neutral");
      assert.equal(page.root.querySelector('[data-view="empty"]').hidden, query.includes("session_id"));
      assert.equal(page.root.querySelector('[data-view="error"]').hidden, !query.includes("session_id"));
      assert.deepEqual(enabledActions(page.root), []);
      assert.equal(posts(page.backend).length, 0);
      assert.equal(page.root.querySelector("[data-model-payout-card]"), null);
    } finally { page.close(); }
  }
});

test("a current response arriving after pagehide cannot restore the departed job or payout", async () => {
  const backend = fixture();
  let release;
  backend.currentWait = new Promise(resolve => { release = resolve; });
  const page = await mount(backend);
  try {
    page.win.dispatchEvent(new page.win.PageTransitionEvent("pagehide"));
    release(); await settle();
    assert.equal(page.doc.querySelector('#sigil-model-console-v3 [data-view="work"]:not([hidden])'), null);
    assert.equal(page.doc.querySelector("[data-model-payout-card]"), null);
    assert.equal(posts(backend).length, 0);
  } finally { release(); page.close(); }
});

test("an action completing after pagehide cannot reopen the departed authenticated Console", async () => {
  const backend = fixture();
  let release;
  backend.postWait = new Promise(resolve => { release = resolve; });
  const page = await mount(backend);
  try {
    page.root.querySelector('[data-action="start_travel"]').click();
    await settle();
    assert.equal(posts(backend).length, 1);
    page.win.dispatchEvent(new page.win.PageTransitionEvent("pagehide"));
    release(); await settle();
    assert.equal(page.doc.querySelector('#sigil-model-console-v3 [data-view="work"]:not([hidden])'), null);
    assert.equal(page.doc.querySelector("[data-model-payout-card]"), null);
    assert.equal(posts(backend).length, 1, "leaving must not replay a mutation");
  } finally { release(); page.close(); }
});
