import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { JSDOM, VirtualConsole } from "jsdom";
import { adaptOriginalR5 } from "../scripts/build-r5-original.mjs";
import { renderOriginalR5Shell, isOriginalR5Path } from "../src/r5-original-routes.js";
import { readR5OriginalDeployment, installR5OriginalBoundary, originalSelectedSession, originalVerifyUrl, prepareR5OriginalEntry, withOriginalNoJobSkin } from "../src/r5-original-runtime.js";
import staging, { STAGING_FOLD_ROOT, STAGING_ASSET_PREFIX } from "../../model-r5-staging-worker/src/index.js";

const source = await readFile(new URL("../../r5/original/app.original.js", import.meta.url));
const lock = JSON.parse(await readFile(new URL("../../r5/original/source-lock.json", import.meta.url), "utf8"));
const adapted = adaptOriginalR5(source, lock);
const root = "/sigil/model/console/fold";
const profile = {
  id: "recOriginalModel", working_name: "Model QA", height_cm: 180, weight_kg: 72,
  languages: ["thai", "english"], skills_summary: "Saved studio skill", experience_summary: "Saved portrait experience",
  available_now: false, availability_status: "available", rate_editable: false,
  readiness: { line_identity_verified: true }, telegram_connected: false,
};
const session = (lane = "public_model") => ({
  session_id: "sess_original_A", model_work_lane: lane, payout_terms: { money_lane: lane },
  state: "confirmed", normalized_state: "confirmed", allowed_actions: ["start_travel"],
  job_type: "Studio QA", pay_model_thb: 2500,
});
async function until(check) {
  const end = Date.now() + 6000;
  while (!check()) {
    if (Date.now() > end) throw new Error("original React page did not settle");
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}

async function originalBrowser(t, { pathname = root, current = session(), currentStatus = 404, currentError = "session_not_found", historyState, entryGuard = true, profileStatus = 200, profileBody = { ok: true, model: profile } } = {}) {
  const calls = [], errors = [];
  let nextProfile = { body: profileBody, status: profileStatus };
  const console = new VirtualConsole();
  console.on("jsdomError", error => { if (!String(error).includes("scrollTo")) errors.push(String(error)); });
  console.on("error", error => errors.push(String(error)));
  const isStage = pathname.startsWith(STAGING_FOLD_ROOT);
  const dom = new JSDOM(renderOriginalR5Shell(isStage ? { root: STAGING_FOLD_ROOT, assets: STAGING_ASSET_PREFIX } : undefined), {
    url: "https://mmdbkk.com" + pathname, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: console,
  });
  t.after(() => dom.window.close());
  const window = dom.window;
  window.Headers = Headers; window.Response = Response; window.Request = Request;
  window.AbortController = AbortController; window.AbortSignal = AbortSignal;
  window.TextEncoder = TextEncoder; window.TextDecoder = TextDecoder;
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event("close")); };
  window.scrollTo = () => {};
  if (historyState) window.history.replaceState(historyState, "", window.location.href);
  window.fetch = async (path, init = {}) => {
    calls.push({ path: String(path), method: init.method || "GET" });
    assert.equal(init.method || "GET", "GET", "rendering original pages must not mutate real data");
    if (path === "/v1/model/profile") return Response.json(nextProfile.body, { status: nextProfile.status });
    if (String(path).startsWith("/v1/model/session/current")) return current
      ? Response.json({ ok: true, session: current })
      : Response.json({ ok: false, error: currentError }, { status: currentStatus });
    if (path === "/v1/model/history") return Response.json({ ok: true, summary: { completed_job_count: 1, earned_total_thb: 2500, paid_confirmed_total_thb: 1200 }, items: [{ id: "history_qa", work_type: "Studio QA", work_date: "2026-12-12", earned_amount_thb: 2500, paid_amount_thb: 1200 }] });
    if (path === "/v1/model/media") return Response.json({ ok: true, media: [] });
    if (path === "/v1/model/settings/gps-visibility") return Response.json({ ok: true, data: { enabled: false } });
    return Response.json({ ok: false, error: "unexpected_test_request" }, { status: 503 });
  };
  window.readR5OriginalDeployment = readR5OriginalDeployment;
  window.prepareR5OriginalEntry = (deployment) => entryGuard && prepareR5OriginalEntry(deployment, window);
  window.installR5OriginalBoundary = (deployment, bindings) => installR5OriginalBoundary(deployment, bindings, window);
  // Execute the generated production entry and retained React components. The
  // test injects only the module exports; it never replaces a route component.
  const executable = adapted.output.toString().replace(/^import[^\n]+\n/, "");
  window.eval(executable);
  return { window, calls, errors,
    refetchProfile: (body, status) => {
      nextProfile = { body, status };
      return window.eval("eb").invalidateQueries({ queryKey: ["model", "profile"] });
    },
  };
}

test("original components remain pinned with ten resource paths, one declared opening gate and the deployment entry", () => {
  assert.equal(adapted.receipt.original_components_reused, true);
  assert.equal(adapted.receipt.component_logic_unchanged, false);
  assert.equal(adapted.receipt.resource_path_edits.length, 10);
  assert.equal(adapted.receipt.presentation_gate_edits.length, 1);
  assert.equal(adapted.receipt.original_route_count, 8);
  assert.match(source.toString(), /Loopback only/);
  assert.doesNotMatch(adapted.output.toString(), /Loopback only|data-r5-empty-home|function renderEmptyHome/);
  assert.throws(() => adaptOriginalR5(Buffer.concat([source, Buffer.from(" ")]), lock));
});

test("archived React routes stay exact while Stage uses R7 and retains prior account bookmarks", async () => {
  for (const path of ["", "/jobs", "/profile", "/availability", "/photos", "/more", "/my-card", "/support"]) {
    assert.equal(isOriginalR5Path(root + path), true);
    const request = new Request("https://mmdbkk.com" + STAGING_FOLD_ROOT + path);
    const response = await staging.fetch(request, { MODEL_R5_FOLD_ENABLED: "true", MODEL_R5_ORIGINAL_ENABLED: "true" });
    assert.equal(response.status, path === "" ? 200 : 302);
    if (path === "") assert.match(await response.text(), /r5-fold-runtime\.js/);
    else assert.equal(response.headers.get("location"), path === "/my-card"
      ? STAGING_FOLD_ROOT + "#account" : STAGING_FOLD_ROOT.replace(/\/fold$/, "") + path);
  }
  assert.equal(isOriginalR5Path(root + "/profile/edit"), false);
  assert.equal(isOriginalR5Path(root + "er"), false);
  const disabled = await staging.fetch(new Request("https://mmdbkk.com" + STAGING_FOLD_ROOT + "/profile"), { MODEL_R5_FOLD_ENABLED: "false", MODEL_R5_ORIGINAL_ENABLED: "true" });
  assert.equal(disabled.status, 404);
});

test("deployment and Verify destinations cannot be chosen by world/identity/API query parameters", () => {
  const dom = new JSDOM(renderOriginalR5Shell({ root: STAGING_FOLD_ROOT, assets: STAGING_ASSET_PREFIX }), {
    url: "https://mmdbkk.com" + STAGING_FOLD_ROOT + "?world=sigil&api=https://example.com&lang=en",
  });
  const deployment = readR5OriginalDeployment(dom.window.document, dom.window.location);
  assert.equal(deployment.assets, STAGING_ASSET_PREFIX);
  assert.equal(originalVerifyUrl(deployment, dom.window.location), "https://mmdbkk.com/sigil/model/dashboard/r5-qa?flow=verify&source=model_dashboard_reverify&lang=en");
  dom.window.document.getElementById("root").setAttribute("data-r5-original-assets", "https://example.com/");
  assert.throws(() => readR5OriginalDeployment(dom.window.document, dom.window.location));
  assert.throws(() => originalSelectedSession({ href: "https://mmdbkk.com" + root + "?session_id=A&session_id=B" }));
  const production = { origin: "https://mmdbkk.com", root, verifyPath: "/sigil/model/dashboard" };
  for (const environment of ["review", "developing"]) {
    const url = originalVerifyUrl(production, { href: "https://mmdbkk.com" + root + "?lang=en&liff_env=" + environment + "&session_id=sess_original_A" });
    assert.equal(new URL(url).searchParams.get("liff_env"), environment);
    assert.equal(new URL(url).searchParams.get("session_id"), "sess_original_A");
  }
  dom.window.close();
});

test("the actual original Home retains backend Public and SĪGIL worlds and original artwork", async t => {
  for (const [lane, world] of [["public_model", "curated"], ["private_model", "sigil"]]) {
    await t.test(world, async t => {
      const { window, calls, errors } = await originalBrowser(t, { current: session(lane) });
      try {
        await until(() => window.document.documentElement.dataset.world === world && window.document.body.textContent.includes("Model QA"));
      } catch (error) {
        throw new Error(error.message + ": " + JSON.stringify({ world: window.document.documentElement.dataset.world, errors, calls, text: window.document.body.textContent.slice(0, 700) }));
      }
      assert.ok(window.document.querySelector("[data-model-v1-header]"));
      assert.ok(window.document.querySelector("[data-model-v1-dock]"));
      assert.ok([...window.document.querySelectorAll("a")].some(a => a.pathname === root + "/jobs"));
      assert.ok(calls.some(call => call.path === "/v1/model/profile"));
      assert.ok(window.document.querySelector('[data-tart-current-job="dashboard"]'));
      assert.ok([...window.document.querySelectorAll("a")].some(a => new URL(a.href).searchParams.get("session_id") === "sess_original_A"));
      assert.deepEqual(errors, []);
    });
  }
});

test("known no-job Home keeps the empty job state and opens the existing Public TarT skin", async t => {
  const { window, calls, errors } = await originalBrowser(t, { current: null });
  await until(() => window.document.body.textContent.includes("ตอนนี้ยังไม่มีงานที่กำลังทำ") && window.document.querySelector("dialog[open]"));
  assert.equal(window.document.documentElement.dataset.world, "curated");
  assert.match(window.document.body.textContent, /Model QA/);
  assert.equal(window.document.querySelector("[data-r5-empty-home]"), null);
  assert.ok(window.document.querySelector('img[src$="tart-opening-public-r5.png"]'));
  assert.ok(window.document.querySelector(".blend-news"));
  assert.equal(window.document.querySelector("[data-tart-current-job],.max-job"), null);
  assert.equal([...window.document.querySelectorAll("a")].some(a => new URL(a.href).searchParams.has("session_id")), false);
  assert.equal(calls.some(call => call.method !== "GET"), false);
  assert.deepEqual(errors, []);
});

test("the no-job preset changes only the view skin and never manufactures job authority", () => {
  const view = { has_active_job: false, session_id: null, state: null, normalized_state: null, route: null,
    allowed_actions: [], reconfirm: { supported: false }, skin_world: "neutral" };
  const result = withOriginalNoJobSkin(view);
  assert.deepEqual(result, { ...view, skin_world: "curated" });
  assert.equal(view.skin_world, "neutral");
  for (const changed of [{ has_active_job: true }, { session_id: "selected" }, { state: "pending" },
    { allowed_actions: ["accept_job"] }, { skin_world: "sigil" }]) {
    const unsafe = { ...view, ...changed };
    assert.equal(withOriginalNoJobSkin(unsafe), unsafe);
  }
});

test("a failed profile refresh removes the opening even when the query retains an earlier profile", async t => {
  const { window, refetchProfile, errors } = await originalBrowser(t, { current: null });
  await until(() => window.document.querySelector("dialog[open]") && window.document.querySelector(".blend-news"));
  await refetchProfile({ ok: false, error: "model_lookup_unavailable" }, 503);
  await until(() => window.document.querySelector("dialog[open],.blend-news") === null);
  assert.equal(window.document.querySelector("[data-tart-current-job],.max-job"), null);
  assert.deepEqual(errors, []);
});

test("no-job Photos retains the original logo, Thai-font theme and TarT guide avatar", async t => {
  const { window, errors } = await originalBrowser(t, { pathname: STAGING_FOLD_ROOT + "/photos", current: null });
  await until(() => window.document.querySelector('[data-tart-guide="media"] img'));
  assert.equal(window.document.documentElement.dataset.world, "curated");
  assert.ok(window.document.querySelector('[data-model-v1-header] img[src$="MMD-2027-Wine-Red.svg"]'));
  assert.ok(window.document.querySelector('[data-tart-guide="media"] img[src$="tart-avatar-public-r5.png"]'));
  assert.equal(window.document.querySelector("dialog[open],[data-tart-current-job]"), null);
  assert.deepEqual(errors, []);
});

test("session errors never trigger the no-job skin or original opening", async t => {
  for (const [currentStatus, currentError] of [[503, "model_lookup_unavailable"], [404, "unknown_job_error"], [202, "identity_review_required"]]) {
    await t.test(String(currentStatus), async t => {
      const { window } = await originalBrowser(t, { current: null, currentStatus, currentError });
      // Unknown 404s show the API boundary's unavailable message, never an empty job.
      const errorText = currentStatus === 404
        ? /ยังไม่ได้เชื่อมต่อกับระบบ MMD กรุณาเปิดหน้านี้จากแอป LINE ของ MMD/
        : /ลอง|ตรวจสอบ/;
      await until(() => errorText.test(window.document.body.textContent));
      assert.equal(window.document.documentElement.dataset.world, "neutral");
      assert.equal(window.document.querySelector("dialog[open],.blend-news"), null);
      assert.equal(window.document.body.textContent.includes("ตอนนี้ยังไม่มีงานที่กำลังทำ"), false);
    });
  }
});

test("fresh Stage Home ignores an old masked Photos history while preserving language and intended navigation", async t => {
  const historyState = { key: "retained-key", __TSR_key: "retained-key", __TSR_index: 2, retained: "kept",
    __tempLocation: { href: STAGING_FOLD_ROOT + "/photos", pathname: STAGING_FOLD_ROOT + "/photos", search: "", hash: "", state: {} } };
  const before = await originalBrowser(t, { pathname: STAGING_FOLD_ROOT + "?lang=en", current: null, historyState, entryGuard: false });
  try {
    await until(() => before.window.document.querySelector('[data-tart-guide="media"]'));
  } catch (error) {
    throw new Error(error.message + ": " + JSON.stringify({ href: before.window.location.href,
      text: before.window.document.body.textContent.slice(0, 500), errors: before.errors }));
  }
  assert.match(before.window.document.body.textContent, /Main Search Photo/i);
  const { window, errors } = await originalBrowser(t, { pathname: STAGING_FOLD_ROOT + "?lang=en", current: null, historyState });
  await until(() => window.document.body.textContent.includes("Model QA") && window.document.querySelector("dialog[open]"));
  assert.equal(window.location.pathname.replace(/\/$/, ""), STAGING_FOLD_ROOT);
  assert.equal(new URL(window.location.href).searchParams.get("lang"), "en");
  assert.equal(window.history.state.retained, "kept");
  assert.equal(window.history.state.__tempLocation, undefined);
  assert.equal(window.document.querySelector('[data-tart-guide="media"]'), null);
  const photos = [...window.document.querySelectorAll("a")].find(a => a.pathname === STAGING_FOLD_ROOT + "/photos");
  assert.ok(photos);
  photos.click();
  await until(() => window.location.pathname === STAGING_FOLD_ROOT + "/photos" && window.document.querySelector('[data-tart-guide="media"] img'));
  assert.deepEqual(errors, []);
});

test("original profile receives saved fields before editing and account snapshots clear on pagehide", async t => {
  const { window, errors } = await originalBrowser(t, { pathname: root + "/profile" });
  await until(() => [...window.document.querySelectorAll("input")].some(input => input.value === "180"));
  assert.ok([...window.document.querySelectorAll("textarea,input")].some(input => input.value === "Saved studio skill"));
  assert.deepEqual(errors, []);
  window.dispatchEvent(new window.PageTransitionEvent("pagehide"));
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(window.document.getElementById("root").childElementCount, 0);
});

test("original Stage Jobs retains nonempty history, distinct earned/paid amounts and the authorized Console link", async t => {
  const { window, calls, errors } = await originalBrowser(t, { pathname: STAGING_FOLD_ROOT + "/jobs" });
  await until(() => window.document.body.textContent.includes("฿2,500") && window.document.body.textContent.includes("฿1,200"));
  assert.match(window.document.body.textContent, /2026-12-12/);
  assert.match(window.document.body.textContent, /ยืนยันจ่ายแล้ว/);
  assert.ok([...window.document.querySelectorAll("a")].some(a => a.pathname === "/sigil/model/console"
    && new URL(a.href).searchParams.get("session_id") === "sess_original_A"));
  assert.ok([...window.document.querySelectorAll("a")].some(a => a.pathname === STAGING_FOLD_ROOT + "/more"));
  assert.ok(calls.some(call => call.path === "/v1/model/history"));
  assert.deepEqual(errors, []);
});

test("review-pending profile never mounts a blank editable original profile", async t => {
  const { window } = await originalBrowser(t, { pathname: root + "/profile", profileStatus: 202,
    profileBody: { ok: false, error: "identity_review_required", state: "identity_review_required" } });
  await until(() => window.document.body.textContent.includes("ยังโหลดข้อมูลเดิมไม่ได้"));
  assert.equal(window.document.querySelector("#height"), null);
  assert.equal(window.document.querySelector("input:not(:disabled),textarea:not(:disabled)"), null);
  assert.equal(window.document.body.textContent.includes("ตอนนี้ยังไม่มีงานที่กำลังทำ"), false);
  assert.equal(window.document.querySelector("dialog[open],.blend-news"), null);
});
