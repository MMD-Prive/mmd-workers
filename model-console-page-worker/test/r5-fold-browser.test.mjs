import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { bootProductionFold, renderProductionFold, R5_FOLD_ASSET_PREFIX } from "../src/r5-fold-browser.js";
import { foldJobPage } from "../../r5/worker/fold-job-pages.mjs";

const origin = "https://mmdbkk.com";
const root = "/sigil/model/console/fold";
const model = { id: "recAAAAAAAAAAAAAA", working_name: "Model <A>" };
const job = {
  session_id: "session_A",
  state: "confirmed",
  normalized_state: "confirmed",
  allowed_actions: ["start_travel"],
  job_type: "Dinner",
  job_date: "2026-12-14",
  start_time: "19:00",
  location_name: "Bangkok",
  client_name: "Client A",
  model_work_lane: "public_model",
  pay_model_thb: 12000,
  payout_terms: { money_lane: "public_model" },
};
function api({ profile = { ok: true, model }, profileStatus = 200, current = { ok: true, session: job }, currentStatus = 200 } = {}) {
  const requests = [];
  return {
    requests,
    fetch: async (url, init) => {
      const parsed = new URL(url);
      requests.push({ url: parsed, init });
      assert.equal(parsed.origin, origin);
      assert.equal(init.method, "GET");
      assert.equal(init.credentials, "include");
      assert.equal(init.cache, "no-store");
      assert.equal(init.redirect, "error");
      assert.equal(new Headers(init.headers).has("authorization"), false);
      assert.equal(new Headers(init.headers).has("cookie"), false);
      if (parsed.pathname === "/v1/model/profile") return Response.json(profile, { status: profileStatus });
      assert.equal(parsed.pathname, "/v1/model/session/current");
      return Response.json(current, { status: currentStatus });
    },
  };
}

test("the browser uses the existing API-scoped cookie and renders the original r5 Public assets", async () => {
  const backend = api();
  const response = await renderProductionFold(origin + root + "?lang=en&t=do-not-forward&world=sigil&model_id=other", backend.fetch);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-MMD-Fold-State"), "ready");
  const html = await response.text();
  assert.match(html, /data-fold-world="public"/);
  assert.match(html, /Model &lt;A&gt;/);
  assert.ok(html.includes(R5_FOLD_ASSET_PREFIX + "tart-dash-public-r5.png"));
  assert.ok(html.includes(R5_FOLD_ASSET_PREFIX + "r5-opening.js"));
  assert.match(html, /data-r5-jobs-link href="\/sigil\/model\/dashboard\/jobs\?lang=en"/);
  assert.doesNotMatch(html, /href="(?:#jobs|\/sigil\/model\/console\/fold\?lang=en#jobs)"/);
  assert.doesNotMatch(html, /\/sigil\/model\/dashboard-assets\//);
  assert.doesNotMatch(html, /do-not-forward|QA preview|__Host-modelqa|PRIVATE_HANDOFF_QA/);
  assert.deepEqual(backend.requests.map(x => x.url.pathname + x.url.search), ["/v1/model/profile", "/v1/model/session/current"]);
});

test("SĪGIL presentation requires the current backend job lane and ignores URL theme choices", async () => {
  const backend = api({ current: { ok: true, session: { ...job, model_work_lane: "private_model", payout_terms: { money_lane: "private_model" } } } });
  const response = await renderProductionFold(origin + root + "?lang=th&world=public", backend.fetch);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /data-fold-world="sigil"/);
  assert.ok(html.includes(R5_FOLD_ASSET_PREFIX + "tart-dash-sigil-r5.png"));
  assert.match(html, /data-r5-jobs-link href="\/sigil\/model\/dashboard\/jobs\?lang=th"/);
  assert.doesNotMatch(html, /href="\/sigil\/model\/console\/private-jobs/);
});

test("Public, SĪGIL and no-job visuals match the authoritative R7 renderer without a replacement Home", async () => {
  for (const lane of ["public_model", "private_model", null]) {
    const session = lane ? { ...job, model_work_lane: lane, payout_terms: { money_lane: lane } } : null;
    const url = origin + root + "?lang=en";
    const baseline = await foldJobPage(new Request(url), {}, {
      fetch: async () => Response.json({ ok: true, model: {
        working_name: model.working_name, jobs: session ? [session] : [], private_jobs_enabled: false,
      } }),
    });
    const backend = api(session ? { current: { ok: true, session } } : {
      currentStatus: 404, current: { ok: false, error: "active_session_not_found" },
    });
    const expected = new JSDOM((await baseline.text()).replaceAll("/sigil/model/dashboard-assets/", R5_FOLD_ASSET_PREFIX), { url });
    const actual = new JSDOM(await (await renderProductionFold(url, backend.fetch)).text(), { url });
    try {
      const before = expected.window.document;
      const after = actual.window.document;
      assert.equal(after.head.outerHTML, before.head.outerHTML);
      const selectors = session
        ? ["dialog.blend-opening", ".r5-bar", ".max-greeting", '[data-view="dashboard"]', "#account > summary"]
        : [".r5-bar.neutral-top", ".neutral"];
      for (const selector of selectors) {
        assert.ok(before.querySelector(selector), "R7 reference must contain " + selector);
        assert.equal(after.querySelector(selector)?.outerHTML, before.querySelector(selector).outerHTML, lane + ": " + selector);
      }
      if (session) {
        // Jobs alone goes to its retained canonical page. You must still open
        // the original account Fold, whose summary and controls remain present.
        before.querySelector(".r5-dock a:nth-child(2)").setAttribute("href", "/sigil/model/dashboard/jobs?lang=en");
        assert.equal(after.querySelector(".r5-dock").outerHTML, before.querySelector(".r5-dock").outerHTML);
        assert.equal(after.querySelector(".r5-dock a:last-child").hash, "#account");
        assert.ok(after.querySelector("#account [data-r5-profile-link]"));
        assert.ok(after.querySelector("#account [data-r5-history-link]"));
      }
      assert.deepEqual(backend.requests.map(x => x.url.pathname), ["/v1/model/profile", "/v1/model/session/current"]);
    } finally {
      expected.window.close();
      actual.window.close();
    }
  }
});

test("a selected authorized job stays in the restored Console with profile and earnings navigation", async () => {
  const backend = api();
  const response = await renderProductionFold(origin + root + "/job?session_id=session_A&lang=en", backend.fetch);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.equal(backend.requests[1].url.search, "?session_id=session_A");
  assert.match(html, /data-r5-console-link href="\/sigil\/model\/console\/fold\/job\?session_id=session_A&amp;lang=en"/);
  assert.match(html, /data-r5-profile-link href="\/sigil\/model\/dashboard\/profile\?lang=en"/);
  assert.match(html, /data-r5-jobs-link href="\/sigil\/model\/dashboard\/jobs\?lang=en"/);
  assert.match(html, /data-r5-history-link href="\/sigil\/model\/dashboard\/more\?lang=en#history"/);
  assert.match(html, /12,000 THB/);
  assert.match(html, /data-action="start_travel" disabled/);
  assert.doesNotMatch(html, /\/v1\/model\/session\/action|QA preview/);
});

test("job details and model names cannot insert HTML or additional scripts", async () => {
  const backend = api({ current: { ok: true, session: { ...job, client_name: '<img src=x onerror="alert(1)">', location_name: "<script>alert(1)</script>" } } });
  const html = await (await renderProductionFold(origin + root + "/job?session_id=session_A", backend.fetch)).text();
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img src=x|<script>alert/);
});

for (const error of ["session_not_found", "active_session_not_found"]) {
  test("only the known no-job response becomes an empty dashboard: " + error, async () => {
    const backend = api({ currentStatus: 404, current: { ok: false, error } });
    const response = await renderProductionFold(origin + root, backend.fetch);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-MMD-Fold-State"), "empty");
    assert.match(html, /ยังไม่มีงานที่ได้รับมอบหมาย/);
    assert.match(html, /data-r5-profile-link/);
    assert.match(html, /data-r5-jobs-link/);
    assert.match(html, /data-r5-history-link/);
    assert.match(html, /data-job-status="no_jobs" data-visible-count="0"/);
    assert.match(html, /class="r5-bar neutral-top"/);
    assert.doesNotMatch(html, /data-r5-empty-home|data-r5-brand-art|class="r5-dock"|data-portrait=|blend-opening|data-fold-world="public"|data-fold-world="sigil"|session_A|Client A/);
  });
}

for (const [status, error, expectedState] of [
  [404, "route_not_found", "unavailable"],
  [202, "identity_review_required", "review_required"],
  [409, "current_session_review_required", "review_required"],
  [503, "schema_not_ready", "unavailable"],
  [503, "session_lookup_unavailable", "unavailable"],
  [401, "unauthorized", "auth_required"],
  [403, "forbidden", "review_required"],
]) {
  test("current-job failure is never disguised as no jobs: " + error, async () => {
    const backend = api({ currentStatus: status, current: { ok: false, error } });
    const response = await renderProductionFold(origin + root, backend.fetch);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("X-MMD-Fold-State"), expectedState);
    const html = await response.text();
    assert.match(html, /data-fold-world="neutral"/);
    assert.doesNotMatch(html, /ยังไม่มีงานที่ได้รับมอบหมาย|Dinner|Client A/);
  });
}

for (const [status, error, expectedState] of [
  [401, "model_session_expired", "auth_required"],
  [403, "model_session_invalid", "auth_required"],
  [403, "model_not_linked", "review_required"],
  [202, "identity_review_required", "review_required"],
]) {
  test("profile access denial stops before reading any job: " + error, async () => {
    const backend = api({ profileStatus: status, profile: { ok: false, error } });
    const response = await renderProductionFold(origin + root + "?lang=en", backend.fetch);
    const html = await response.text();
    assert.equal(response.status, status);
    assert.equal(response.headers.get("X-MMD-Fold-State"), expectedState);
    assert.equal(backend.requests.length, 1);
    assert.doesNotMatch(html, /data-r5-profile-link|Dinner|Client A/);
    if (expectedState === "auth_required") assert.match(html, /data-r5-login-link href="\/sigil\/model\/login\?lang=en"/);
  });
}

test("a malformed successful profile cannot be used as proof of model identity", async () => {
  const backend = api({ profile: { ok: true, model: { working_name: "Forged profile" } } });
  const response = await renderProductionFold(origin + root, backend.fetch);
  assert.equal(response.status, 503);
  assert.equal(backend.requests.length, 1);
  assert.doesNotMatch(await response.text(), /Forged profile|Dinner/);
});

test("profile.jobs and QA private grants cannot replace the authoritative current job", async () => {
  const backend = api({
    profile: { ok: true, model: { ...model, jobs: [{ ...job, job_type: "Wrong account" }], private_jobs_enabled: true } },
    currentStatus: 404, current: { ok: false, error: "session_not_found" },
  });
  const response = await renderProductionFold(origin + root + "?private_jobs_enabled=true", backend.fetch);
  assert.equal(response.headers.get("X-MMD-Fold-State"), "empty");
  assert.doesNotMatch(await response.text(), /Wrong account|private-jobs/);
});

for (const [name, patch] of [
  ["missing lane", { model_work_lane: null }],
  ["unknown lane", { model_work_lane: "exclusive" }],
  ["money lane conflict", { payout_terms: { money_lane: "private_model" } }],
  ["invalid action contract", { allowed_actions: "start_travel" }],
  ["unverified money string", { pay_model_thb: "12000" }],
  ["negative payout", { pay_model_thb: -1 }],
]) {
  test("unresolved current-job data remains neutral: " + name, async () => {
    const backend = api({ current: { ok: true, session: { ...job, ...patch } } });
    const response = await renderProductionFold(origin + root, backend.fetch);
    const html = await response.text();
    assert.equal(response.status, 409);
    assert.equal(response.headers.get("X-MMD-Fold-State"), "review_required");
    assert.match(html, /data-fold-world="neutral"/);
    assert.doesNotMatch(html, /Dinner|Client A|tart-dash|ยังไม่มีงานที่ได้รับมอบหมาย/);
  });
}

test("a backend mismatch cannot expose a different job after selecting a session", async () => {
  const backend = api();
  const response = await renderProductionFold(origin + root + "/job?session_id=session_B", backend.fetch);
  assert.equal(response.status, 404);
  assert.doesNotMatch(await response.text(), /session_A|Dinner|Client A|data-r5-console-link/);
});

test("duplicate or invalid session selectors and unregistered paths do not make API requests", async () => {
  const fetcher = () => { throw new Error("must not request a job"); };
  for (const path of [root + "/job?session_id=A&session_id=B", root + "?session_id=", root + "?session_id=%3Cscript%3E"]) {
    assert.equal((await renderProductionFold(origin + path, fetcher)).status, 400);
  }
  for (const path of [root + "/unknown", "/sigil/model/console/private-jobs", "/qa/admin/verify-fold"]) {
    assert.equal((await renderProductionFold(origin + path, fetcher)).status, 404);
  }
});

test("network failure and non-JSON responses show unavailable without model data", async () => {
  for (const fetcher of [async () => { throw new Error("offline"); }, async () => new Response("<html>login wall</html>")]) {
    const response = await renderProductionFold(origin + root, fetcher);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("X-MMD-Fold-State"), "unavailable");
    assert.doesNotMatch(await response.text(), /Dinner|Client A|login wall/);
  }
});

function shell(path = root, paths = {}) {
  const dom = new JSDOM('<!doctype html><html lang="en"><head><title>Loading</title></head><body><main data-r5-fold-shell role="status">Loading</main></body></html>', {
    url: origin + path,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const marker = dom.window.document.querySelector("[data-r5-fold-shell]");
  for (const [attribute, value] of Object.entries(paths)) marker.setAttribute(attribute, value);
  return dom;
}

test("mounting restores the approved styles and opening script after inserting the rendered page", async () => {
  const dom = shell(root + "?lang=en");
  const win = dom.window;
  try {
    win.fetch = api().fetch;
    await bootProductionFold(win);
    const doc = win.document;
    assert.equal(doc.querySelector("[data-r5-fold-shell]"), null);
    assert.equal(doc.documentElement.lang, "en");
    assert.equal(doc.documentElement.dataset.world, "curated");
    assert.equal(doc.body.dataset.foldWorld, "public");
    assert.equal(doc.body.dataset.r5FoldState, "ready");
    assert.ok(doc.body.textContent.includes(model.working_name));
    assert.deepEqual([...doc.querySelectorAll('link[rel="stylesheet"]')].map(el => el.getAttribute("href")), [
      "r5-home.css", "r5-console.css", "r5-worker.css", "r5-language.css",
    ].map(file => R5_FOLD_ASSET_PREFIX + file));
    assert.deepEqual([...doc.scripts].map(el => el.getAttribute("src")), [R5_FOLD_ASSET_PREFIX + "r5-opening.js"]);
    assert.equal(doc.querySelector(".r5-dock a:last-child").href, origin + root + "?lang=en#account");
    assert.equal(doc.querySelectorAll("dialog.blend-opening .opening-lang a").length, 3);

    // JSDOM does not implement modal dialogs or load external scripts. Execute
    // the unchanged approved script with just those browser facilities stubbed.
    const scheduled = [];
    win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    win.HTMLDialogElement.prototype.close = function () { this.open = false; };
    win.setTimeout = (callback, delay) => { scheduled.push({ callback, delay }); return scheduled.length; };
    win.eval(readFileSync(new URL("../../r5/worker/assets/r5-opening.js", import.meta.url), "utf8"));
    const opening = doc.querySelector("dialog.blend-opening");
    assert.ok(opening);
    assert.equal(opening.open, true);
    assert.equal(win.sessionStorage.getItem("tart.r5.opening.public"), "1");
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].delay, 3200);
    scheduled[0].callback();
    assert.equal(opening.open, false);
  } finally {
    win.close();
  }
});

test("a mounted no-job dashboard keeps working profile and earnings links without sample job or income", async () => {
  const dom = shell(root + "?lang=en");
  const win = dom.window;
  try {
    win.fetch = api({ currentStatus: 404, current: { ok: false, error: "session_not_found" } }).fetch;
    await bootProductionFold(win);
    const doc = win.document;
    assert.equal(doc.body.dataset.foldWorld, "neutral");
    assert.equal(doc.body.dataset.r5FoldState, "empty");
    assert.equal(doc.querySelector("[data-r5-profile-link]").href, origin + "/sigil/model/dashboard/profile?lang=en");
    assert.equal(doc.querySelector("[data-r5-history-link]").href, origin + "/sigil/model/dashboard/more?lang=en#history");
    assert.equal(doc.querySelectorAll('link[rel="stylesheet"]').length, 4);
    assert.equal(doc.querySelector("dialog.blend-opening"), null);
    assert.equal(doc.querySelector("[data-r5-console-link]"), null);
    assert.ok(doc.querySelector(".r5-bar.neutral-top"));
    assert.equal(doc.querySelector('[data-job-status="no_jobs"]').dataset.visibleCount, "0");
    assert.equal(doc.querySelector(".r5-dock"), null);
    assert.equal(doc.querySelector("[data-portrait], [data-r5-empty-home], [data-r5-brand-art]"), null);
    assert.equal(doc.scripts.length, 0);
    assert.equal(doc.querySelector("[data-r5-photos-link]").href, origin + "/sigil/model/dashboard/photos?lang=en");
    assert.equal(doc.querySelector("[data-r5-availability-link]").href, origin + "/sigil/model/dashboard/availability?lang=en");
    assert.doesNotMatch(doc.body.textContent, /Dinner|Client A|12,000|THB/);
  } finally {
    win.close();
  }
});

test("leaving while the API is pending clears the page and cannot remount an authenticated snapshot", async () => {
  const dom = shell();
  const win = dom.window;
  try {
    let resolveProfile;
    const waiting = new Promise(resolve => { resolveProfile = resolve; });
    const backend = api();
    win.fetch = async (url, init) => {
      if (new URL(url).pathname === "/v1/model/profile") await waiting;
      return backend.fetch(url, init);
    };
    const mounted = bootProductionFold(win);
    win.dispatchEvent(new win.Event("pagehide"));
    assert.equal(win.document.body.childNodes.length, 0);
    resolveProfile();
    await mounted;
    assert.equal(win.document.body.childNodes.length, 0);
    assert.doesNotMatch(win.document.documentElement.textContent, /Dinner|Client A/);
  } finally {
    win.close();
  }
});

const stagedRoot = "/sigil/model/dashboard/r5-qa";
const stagedPaths = {
  "data-r5-fold-root": stagedRoot + "/fold",
  "data-r5-assets-prefix": stagedRoot + "/assets/",
  "data-r5-login-path": stagedRoot,
  "data-r5-account-root": stagedRoot,
};

test("trusted shell routes keep staged navigation and assets together while using the real same-origin APIs", async () => {
  const path = stagedRoot + "/fold/job?session_id=session_A&lang=en";
  const dom = shell(path, stagedPaths);
  const win = dom.window;
  try {
    const backend = api();
    win.fetch = backend.fetch;
    await bootProductionFold(win);
    const doc = win.document;
    assert.equal(win.location.href, origin + path);
    assert.equal(doc.body.dataset.r5FoldState, "ready");
    assert.deepEqual(backend.requests.map(x => x.url.pathname + x.url.search), ["/v1/model/profile", "/v1/model/session/current?session_id=session_A"]);
    assert.ok([...doc.querySelectorAll("a[href]")].some(a => a.getAttribute("href").startsWith(stagedRoot + "/fold?")));
    assert.ok([...doc.querySelectorAll(".r5-lang a")].every(a => a.getAttribute("href").startsWith(stagedRoot + "/fold/job?")));
    assert.ok([...doc.querySelectorAll('link[rel="stylesheet"], img[src]')].every(el =>
      (el.getAttribute("href") || el.getAttribute("src")).startsWith(stagedRoot + "/assets/")));
    assert.equal(doc.querySelector("[data-r5-console-link]").href, origin + stagedRoot + "/fold/job?session_id=session_A&lang=en");
    assert.equal(doc.querySelector("[data-r5-profile-link]").href, origin + stagedRoot + "/profile?lang=en");
    assert.equal(doc.querySelector("[data-r5-history-link]").href, origin + stagedRoot + "/more?lang=en#history");
    assert.equal(doc.querySelector(".r5-dock a:last-child").href, origin + stagedRoot + "/fold?lang=en#account");
    assert.doesNotMatch(doc.documentElement.outerHTML, /\/sigil\/model\/console\/fold|\/sigil\/model\/console\/r5-assets\//);
  } finally {
    win.close();
  }
});

test("a staged dashboard restarts only its staged opening script and sends expired sessions to its login entry", async () => {
  for (const authenticated of [true, false]) {
    const dom = shell(stagedRoot + "/fold?lang=en", stagedPaths);
    const win = dom.window;
    try {
      win.fetch = api(authenticated ? {} : { profileStatus: 401, profile: { ok: false, error: "model_session_expired" } }).fetch;
      await bootProductionFold(win);
      if (authenticated) {
        assert.deepEqual([...win.document.scripts].map(el => el.getAttribute("src")), [stagedRoot + "/assets/r5-opening.js"]);
        assert.ok(win.document.querySelector("dialog.blend-opening"));
      } else {
        assert.equal(win.document.body.dataset.r5FoldState, "auth_required");
        assert.equal(win.document.querySelector("[data-r5-login-link]").href, origin + stagedRoot + "?lang=en");
        assert.equal(win.document.scripts.length, 0);
      }
    } finally {
      win.close();
    }
  }
});

test("presentation path overrides cannot send resources or login to another origin", async () => {
  const dom = shell(root, {
    "data-r5-fold-root": "//outside.example/fold",
    "data-r5-assets-prefix": "https://outside.example/assets/",
    "data-r5-login-path": "//outside.example/login",
    "data-r5-account-root": "//outside.example/account",
  });
  const win = dom.window;
  try {
    win.fetch = api({ profileStatus: 401, profile: { ok: false, error: "model_session_expired" } }).fetch;
    await bootProductionFold(win);
    assert.equal(win.document.querySelector("[data-r5-login-link]").href, origin + "/sigil/model/login?lang=th");
    assert.ok([...win.document.querySelectorAll('link[rel="stylesheet"]')].every(el => el.getAttribute("href").startsWith(R5_FOLD_ASSET_PREFIX)));
    assert.doesNotMatch(win.document.documentElement.outerHTML, /outside.example/);
  } finally {
    win.close();
  }
});

test("a staged no-job page keeps the exact R7 diagnostic and existing account destinations without granting a lane", async () => {
  const dom = shell(stagedRoot + "/fold?lang=zh&world=sigil", stagedPaths);
  const win = dom.window;
  try {
    win.fetch = api({ currentStatus: 404, current: { ok: false, error: "active_session_not_found" } }).fetch;
    await bootProductionFold(win);
    const doc = win.document;
    assert.equal(doc.body.dataset.foldWorld, "neutral");
    assert.equal(doc.body.dataset.r5FoldState, "empty");
    assert.equal(doc.documentElement.lang, "zh-Hans");
    assert.equal(doc.querySelector('[data-job-status="no_jobs"]').dataset.visibleCount, "0");
    assert.equal(doc.querySelector(".r5-dock"), null);
    assert.equal(doc.querySelector("[data-r5-jobs-link]").href, origin + stagedRoot + "/jobs?lang=zh");
    assert.equal(doc.querySelector("[data-r5-profile-link]").href, origin + stagedRoot + "/profile?lang=zh");
    assert.equal(doc.querySelector("[data-r5-history-link]").href, origin + stagedRoot + "/more?lang=zh#history");
    assert.ok([...doc.querySelectorAll(".r5-lang a")].every(a => a.href.startsWith(origin + stagedRoot + "/fold?lang=")));
    assert.ok([...doc.querySelectorAll('link[rel="stylesheet"], img[src]')].every(el => (el.getAttribute("href") || el.getAttribute("src")).startsWith(stagedRoot + "/assets/")));
    assert.doesNotMatch(doc.documentElement.outerHTML, /private-jobs|data-portrait|data-r5-empty-home|data-r5-brand-art|session_id=|data-tart-current-job/);
  } finally {
    win.close();
  }
});
test("an empty selected job is not silently converted into the Home screen", async () => {
  for (const path of [root, root + "/job", root + "/tart"]) {
    const backend = api({ currentStatus: 404, current: { ok: false, error: "session_not_found" } });
    const response = await renderProductionFold(origin + path + "?session_id=session_B", backend.fetch);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("X-MMD-Fold-State"), "not_found");
    assert.doesNotMatch(await response.text(), /data-job-status="no_jobs"|data-r5-empty-home|session_A|Client A/);
  }
});

test("saved profile details survive no-job, Public and SĪGIL Home without a second profile or write", async () => {
  const saved = {
    ...model, height_cm: 178, weight_kg: 72, languages: ["thai", "english"],
    skills_summary: 'Singing <b>and acting</b>', experience_summary: 'Studio work & events',
    private_real_name: 'MUST_NOT_RENDER', line_user_id: 'MUST_NOT_RENDER',
    payout_dest_ref: 'MUST_NOT_RENDER', jobs: [{ job_type: 'UNTRUSTED_JOB' }],
  };
  for (const lane of [null, "public_model", "private_model"]) {
    const dom = shell(stagedRoot + "/fold?lang=en", stagedPaths);
    const backend = api({
      profile: { ok: true, model: saved },
      currentStatus: lane ? 200 : 404,
      current: lane ? { ok: true, session: { ...job, model_work_lane: lane, payout_terms: { money_lane: lane } } }
        : { ok: false, error: "session_not_found" },
    });
    try {
      dom.window.fetch = backend.fetch;
      await bootProductionFold(dom.window);
      const doc = dom.window.document;
      assert.equal(doc.querySelector('[data-r5-profile-field="height_cm"]').textContent, "178 cm");
      assert.equal(doc.querySelector('[data-r5-profile-field="weight_kg"]').textContent, "72 kg");
      assert.equal(doc.querySelector('[data-r5-profile-field="languages"]').textContent, "Thai · English");
      assert.equal(doc.querySelector('[data-r5-profile-field="skills_summary"]').textContent, saved.skills_summary);
      assert.equal(doc.querySelector('[data-r5-profile-field="skills_summary"] b'), null);
      assert.equal(doc.querySelector('[data-r5-profile-field="experience_summary"]').textContent, saved.experience_summary);
      assert.equal(doc.querySelector("[data-r5-profile-link]").href, origin + stagedRoot + "/profile?lang=en");
      assert.equal(doc.querySelector("[data-r5-availability-link]").href, origin + stagedRoot + "/availability?lang=en");
      assert.equal(doc.querySelector("[data-r5-photos-link]").href, origin + stagedRoot + "/photos?lang=en");
      assert.equal(doc.querySelector("[data-r5-history-link]").href, origin + stagedRoot + "/more?lang=en#history");
      assert.doesNotMatch(doc.documentElement.outerHTML, /MUST_NOT_RENDER|UNTRUSTED_JOB/);
      assert.equal(doc.body.dataset.foldWorld, lane === "private_model" ? "sigil" : lane ? "public" : "neutral");
      assert.deepEqual(backend.requests.map(({ url, init }) => [url.pathname, init.method]), [
        ["/v1/model/profile", "GET"], ["/v1/model/session/current", "GET"],
      ]);
    } finally { dom.window.close(); }
  }
});

test("missing profile fields never become sample measurements or a completed profile", async () => {
  const backend = api({
    profile: { ok: true, model: { ...model, height_cm: null, weight_kg: "72", languages: ["unknown"], skills_summary: null } },
    currentStatus: 404, current: { ok: false, error: "session_not_found" },
  });
  const html = await (await renderProductionFold(origin + root, backend.fetch)).text();
  assert.doesNotMatch(html, /data-r5-profile-summary|72|100%/);
  assert.match(html, /data-r5-profile-link/);
});
