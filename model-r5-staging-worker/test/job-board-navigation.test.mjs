import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";
import worker, { stagingVerifyHtml, STAGING_ROOT, STAGING_ORIGIN, STAGING_FOLD_ROOT } from "../src/index.js";
import { stagingJobBoardHtml } from "../src/job-board.js";
import { renderRetainedAccountPage } from "../src/retained-account-pages.js";
import { bootProductionFold } from "../../model-console-page-worker/src/r5-fold-browser.js";
import { MODEL_R5_JOB_BOARD_PATH, readR5JobBoardContext, r5JobBoardEntryUrl, r5JobBoardVerifyUrl,
  r5JobBoardPublicUrl, r5JobBoardPhotosUrl } from "../../shared/model-r5-job-board-navigation.mjs";

const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const jobId = "JOB-20991231-SYNTHETIC-R5";
const options = { jobId, lang: "en" };
const request = (path, init) => new Request(STAGING_ORIGIN + path, init);
const serial = value => JSON.parse(JSON.stringify(value));

function browserHarness(html, { bridge = false, response = Response.json({ ok: true }), loggedIn = true,
  inClient = false, fetcher = null } = {}) {
  const nodes = Object.fromEntries(["status", "session-pill", "fallback", "detail", "loading-meter",
    "model-account-recovery", "model-account-switch", "model-account-message", "r5-board-status", "r5-board-retry"]
    .map(id => [id, { hidden: true, textContent: "", addEventListener(type, fn) { this[type] = fn; } }]));
  const calls = [], redirects = [], logins = [], events = {};
  const window = {
    addEventListener: (type, fn) => { events[type] = fn; },
    location: { origin: STAGING_ORIGIN, replace: url => redirects.push(url), reload: () => redirects.push("RELOAD") },
    liff: { init: async () => {}, isLoggedIn: () => loggedIn, isInClient: () => inClient,
      getIDToken: () => "OFFLINE_SYNTHETIC_ID_TOKEN", login: input => logins.push(serial(input)), logout: async () => {} },
  };
  const script = bridge ? html.match(/<script data-r5-job-board-handoff>([\s\S]*?)<\/script>/)?.[1]
    : html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const done = runInNewContext(script, {
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout, window,
    document: { getElementById: id => nodes[id] },
    fetch: async (url, init) => { calls.push({ url, init }); return fetcher ? fetcher(url, init) : response; },
  });
  return { done, nodes, calls, redirects, logins, events };
}

test("only the dedicated enabled Stage route serves the Job Board bridge; never a server-side auth proxy", async t => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("server must not proxy identity or Board APIs"); };
  t.after(() => { globalThis.fetch = previous; });
  for (const method of ["GET", "HEAD"]) {
    const response = await worker.fetch(request(MODEL_R5_JOB_BOARD_PATH + "?job_id=" + jobId + "&lang=en", { method }), enabled);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(response.headers.get("x-mmd-r5-environment"), "staging");
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
    const html = await response.text();
    if (method === "HEAD") assert.equal(html, "");
    else assert.match(html, /data-r5-job-board-entry/);
  }
  assert.equal((await worker.fetch(request(MODEL_R5_JOB_BOARD_PATH), {})).status, 404);
  assert.equal((await worker.fetch(new Request("https://www.mmdbkk.com" + MODEL_R5_JOB_BOARD_PATH), enabled)).status, 404);
  assert.equal((await worker.fetch(request(MODEL_R5_JOB_BOARD_PATH, { method: "POST" }), enabled)).status, 405);
  for (const query of ["job_id=", "job_id=a/b", "job_id=../a", "job_id=A&job_id=B", "lang=", "lang=th&lang=en", "lang=xx",
    "next=https://example.invalid", "session_id=sess_other", "model_record_id=recOther"]) {
    assert.equal((await worker.fetch(request(MODEL_R5_JOB_BOARD_PATH + "?" + query), enabled)).status, 400, query);
  }
});

test("linked entry reuses the credentialed canonical handoff and adds only bounded r5 presentation context", async () => {
  const target = new URL("https://sigil.mmdbkk.com/public/api/jobs/" + jobId);
  target.searchParams.set("mmd_job_board_handoff", "OFFLINE_SYNTHETIC_HANDOFF");
  const run = browserHarness(stagingJobBoardHtml(options), { bridge: true, response: Response.json({ ok: true, redirect_url: target.href }) });
  await run.done;
  assert.equal(run.calls.length, 1);
  assert.equal(run.calls[0].init.method, "GET");
  assert.equal(run.calls[0].init.credentials, "include");
  const api = new URL(run.calls[0].url, STAGING_ORIGIN);
  assert.equal(api.pathname, "/v1/model/job-board/handoff");
  assert.equal(api.searchParams.get("job_id"), jobId);
  assert.equal(api.searchParams.get("next"), "https://sigil.mmdbkk.com/public/api/jobs/" + jobId);
  const landed = new URL(run.redirects[0]);
  assert.equal(landed.pathname, target.pathname);
  assert.equal(landed.searchParams.get("mmd_job_board_handoff"), "OFFLINE_SYNTHETIC_HANDOFF");
  assert.equal(landed.searchParams.get("model_ui"), "r5");
  assert.equal(landed.searchParams.get("lang"), "en");
});

test("missing or expired identity returns to scoped LINE Verify; service errors remain retryable", async () => {
  for (const status of [401, 403]) {
    const run = browserHarness(stagingJobBoardHtml(options), { bridge: true, response: Response.json({ ok: false, error: "model_session_expired" }, { status }) });
    await run.done;
    assert.deepEqual(run.redirects, [r5JobBoardVerifyUrl(options)]);
  }
  for (const response of [Response.json({ ok: false, error: "model_identity_not_ready" }, { status: 403 }), Response.json({ ok: false }, { status: 503 }), new Response("not-json", { status: 502 })]) {
    const run = browserHarness(stagingJobBoardHtml(options), { bridge: true, response });
    await run.done;
    assert.deepEqual(run.redirects, []);
    assert.equal(run.nodes["r5-board-retry"].hidden, false);
  }
});

test("a handoff cannot change job, host, path, or carry arbitrary return parameters", async () => {
  for (const redirect_url of [
    "https://example.invalid/public/api/jobs/" + jobId + "?mmd_job_board_handoff=x",
    "https://sigil.mmdbkk.com/public/api/jobs/OTHER?mmd_job_board_handoff=x",
    "https://sigil.mmdbkk.com/public/api/jobs/" + jobId + "/apply?mmd_job_board_handoff=x",
    "https://sigil.mmdbkk.com/public/api/jobs/" + jobId + "?mmd_job_board_handoff=x&mmd_job_board_handoff=y",
    "https://sigil.mmdbkk.com/public/api/jobs/" + jobId + "?mmd_job_board_handoff=x&next=https://example.invalid",
    "https://sigil.mmdbkk.com/public/api/jobs/" + jobId,
  ]) {
    const run = browserHarness(stagingJobBoardHtml(options), { bridge: true, response: Response.json({ ok: true, redirect_url }) });
    await run.done;
    assert.deepEqual(run.redirects, [], redirect_url);
    assert.equal(run.nodes["r5-board-retry"].hidden, false);
  }
});

test("a late handoff cannot navigate a departed page and BFCache refreshes its state", async () => {
  let release;
  const run = browserHarness(stagingJobBoardHtml(options), { bridge: true,
    fetcher: () => new Promise(resolve => { release = resolve; }) });
  run.events.pagehide();
  release(Response.json({ ok: true, redirect_url: "https://sigil.mmdbkk.com/public/api/jobs/" + jobId + "?mmd_job_board_handoff=synthetic" }));
  await run.done;
  assert.deepEqual(run.redirects, []);
  run.events.pageshow({ persisted: true });
  assert.deepEqual(run.redirects, ["RELOAD"]);
});

test("LINE Verify keeps job and language, exchanges existing intent, then enters the same Stage bridge", async () => {
  for (const inClient of [false, true]) {
    const html = stagingVerifyHtml({ returnTo: "job_board", jobId, lang: "en" });
    const run = browserHarness(html, { inClient });
    await run.done;
    assert.equal(run.calls.length, 1);
    const body = JSON.parse(run.calls[0].init.body);
    assert.equal(body.intent, "job_board");
    assert.equal(body.job_id, jobId);
    assert.equal(body.environment, "published");
    assert.equal(Object.hasOwn(body, "model_record_id"), false);
    const landed = new URL(run.redirects[0], STAGING_ORIGIN);
    assert.equal(landed.href, r5JobBoardEntryUrl(options));
  }
  const run = browserHarness(stagingVerifyHtml({ returnTo: "job_board", jobId, lang: "en" }), { loggedIn: false });
  await run.done;
  assert.equal(run.calls.length, 0);
  assert.deepEqual(run.logins, [{ redirectUri: r5JobBoardVerifyUrl(options) }]);
});

test("unlinked 202 retains identity review and never opens a previous account's Board gate", async () => {
  const html = stagingVerifyHtml({ returnTo: "job_board", jobId, lang: "en" });
  const run = browserHarness(html, { response: Response.json({ ok: false, state: "identity_review_required" }, { status: 202 }) });
  await run.done;
  assert.deepEqual(run.redirects, []);
  assert.match(run.nodes.detail.textContent, /identity_review_required/);
  assert.ok(html.includes(r5JobBoardVerifyUrl(options)), "same opportunity remains the bounded retry target after review");
  for (const [status, body] of [[403, { ok: false, error: "identity_review_required" }], [202, { ok: true }], [200, { ok: false }]]) {
    const blocked = browserHarness(html, { response: Response.json(body, { status }) });
    await blocked.done;
    assert.deepEqual(blocked.redirects, []);
  }
});

test("explicit account change preserves only the Board opportunity and never a confirmed-session selector", async () => {
  const html = stagingVerifyHtml({ returnTo: "job_board", jobId, lang: "en", chooseAccount: true });
  const run = browserHarness(html);
  await run.done;
  assert.equal(run.calls.length, 0);
  assert.equal(run.nodes["model-account-recovery"].hidden, false);
  assert.ok(html.includes(JSON.stringify({ verifyUrl: r5JobBoardVerifyUrl(options), resetUrl: STAGING_ORIGIN + STAGING_ROOT, chooseAccount: true })));
  for (const query of ["return_to=job_board&job_id=A&job_id=B", "return_to=job_board&session_id=sess_other", "return_to=console&job_id=A",
    "return_to=job_board&job_id=%2Fother", "return_to=job_board&job_id=", "return_to=job_board&lang=xx"]) {
    assert.equal((await worker.fetch(request(STAGING_ROOT + "?" + query), enabled)).status, 400, query);
  }
});

test("retained Jobs and Photos use bounded Stage links and Photos reverify returns to the original photo page", async t => {
  const jobs = new JSDOM(renderRetainedAccountPage(request(STAGING_ROOT + "/jobs?lang=en")), { url: STAGING_ORIGIN });
  t.after(() => jobs.window.close());
  assert.equal(jobs.window.document.querySelector("#screen-jobs [data-r5-jobboard-link]").href, r5JobBoardEntryUrl({ lang: "en" }));
  const photosUrl = r5JobBoardPhotosUrl(options);
  const photos = renderRetainedAccountPage(new Request(photosUrl));
  const dom = new JSDOM(photos, { url: photosUrl });
  t.after(() => dom.window.close());
  assert.equal(dom.window.document.querySelector("#screen-photos [data-r5-jobboard-link]").href, r5JobBoardEntryUrl(options));
  assert.match(photos, /return_to=job_board_photos/);
  const run = browserHarness(stagingVerifyHtml({ returnTo: "job_board_photos", jobId, lang: "en" }));
  await run.done;
  assert.equal(new URL(run.redirects[0], STAGING_ORIGIN).href, photosUrl);
  assert.equal(JSON.parse(run.calls[0].init.body).intent, undefined);
  for (const tail of ["&job_id=other", "&session_id=sess_other", "&next=https://example.invalid"]) {
    assert.equal(renderRetainedAccountPage(new Request(photosUrl + tail)), null);
  }
});

test("authenticated no-job Fold offers the existing Board independently of assigned jobs and preserves the r5 dock", async t => {
  const response = await worker.fetch(request(STAGING_FOLD_ROOT + "?lang=en"), enabled);
  const dom = new JSDOM(await response.text(), { url: STAGING_ORIGIN + STAGING_FOLD_ROOT + "?lang=en" });
  t.after(() => dom.window.close());
  const seen = [];
  dom.window.fetch = async input => {
    const path = new URL(input).pathname; seen.push(path);
    if (path === "/v1/model/profile") return Response.json({ ok: true, model: { id: "recSYNTHETICR5MODEL", working_name: "SYNTHETIC TEST MODEL" } });
    if (path === "/v1/model/session/current") return Response.json({ ok: false, error: "active_session_not_found" }, { status: 404 });
    throw new Error("unexpected API " + path);
  };
  await bootProductionFold(dom.window);
  const document = dom.window.document;
  assert.equal(document.body.dataset.r5FoldState, "empty");
  assert.equal(document.querySelector("[data-r5-jobboard-link]").href, r5JobBoardEntryUrl({ lang: "en" }));
  assert.equal(document.querySelector("[data-r5-jobs-link]").textContent, "Assigned jobs");
  assert.deepEqual(seen, ["/v1/model/profile", "/v1/model/session/current"]);
  assert.equal(document.querySelector("[data-r5-jobboard-link]").closest(".r5-dock"), null);
});

test("the public marker is an exact presentation enum and never an arbitrary return destination", () => {
  assert.deepEqual(readR5JobBoardContext(r5JobBoardPublicUrl(options)), { lang: "en" });
  for (const suffix of ["", "?model_ui=https://example.invalid", "?model_ui=r5&model_ui=r5", "?model_ui=r5&lang=xx", "?model_ui=r5&lang=th&lang=en"]) {
    assert.equal(readR5JobBoardContext("https://sigil.mmdbkk.com/public/api/jobs" + suffix), null);
  }
});
