import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import { attachModelProfileReadiness } from "../../model-dashboard-presentation-worker/src/model-profile-readiness.js";
import { renderRetainedAccountPage } from "../src/retained-account-pages.js";
import { RETAINED_ACCOUNT_TEMPLATES } from "../src/artifacts/retained-account-templates.js";

const origin = "https://mmdbkk.com";
const stage = "/sigil/model/dashboard/r5-qa";
const controls = "#profile-form input,#profile-form textarea,#profile-save,[data-status],#available-now";
// Synthetic values only. No copied model identity, profile or payout data.
const model = {
  id: "recAAAAAAAAAAAAAA", working_name: "SYNTHETIC MODEL", height_cm: 178, weight_kg: 72,
  languages: ["thai", "english"], skills_summary: "SYNTHETIC SKILL", experience_summary: "SYNTHETIC EXPERIENCE",
  availability_status: "available", available_now: true, minimum_rate_90m: 12345,
  telegram_connected: false, telegram_verification_status: "not_connected", current_profile_image_url: "/v1/model/media/synthetic/file",
};
const profileBody = () => ({ ok: true, model: { ...model, languages: [...model.languages] } });
const response = (body, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const settle = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function mount(t, { view = "profile", query = "", html, currentSession = null, readProfile = () => response(profileBody()) } = {}) {
  let profileReader = readProfile;
  const calls = [], errors = [], deadlines = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", error => errors.push(error.message));
  const url = origin + stage + "/" + view + query;
  const dom = new JSDOM(html ?? renderRetainedAccountPage(new Request(url)), {
    url,
    // Exercise both original inline scripts, not only an extracted client.
    // Resources stay disabled; every API read/write below is an offline stub.
    runScripts: "dangerously", virtualConsole,
    beforeParse(window) {
      const set = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => {
        if (delay !== 15000) return set(callback, delay, ...args);
        const entry = { id: -1 - deadlines.length, callback, active: true };
        deadlines.push(entry);
        return entry.id;
      };
      window.clearTimeout = id => {
        const entry = deadlines.find(item => item.id === id);
        if (entry) entry.active = false;
        else clear(id);
      };
      window.fetch = async (path, init = {}) => {
        calls.push({ path, init });
        if (path === "/v1/model/profile") {
          if (init.method === "PATCH") return response(profileBody());
          return profileReader();
        }
        if (path === "/v1/model/session/current") return currentSession
          ? response({ ok: true, session: currentSession })
          : response({ ok: false, error: "session_not_found" }, 404);
        if (path === "/v1/model/settings/gps-visibility") return response({ enabled: false });
        if (path === "/v1/model/history") return response({ ok: true, summary: { earned_total_thb: 0, paid_confirmed_total_thb: 0 }, items: [] });
        throw new Error("Unexpected fixture API path " + path);
      };
    },
  });
  t.after(() => dom.window.close());
  return {
    window: dom.window, document: dom.window.document, calls, errors, deadlines,
    setProfileReader(reader) { profileReader = reader; },
  };
}

function assertLocked(document, state) {
  const fields = [...document.querySelectorAll(controls)];
  assert.equal(fields.length, 11);
  assert.ok(fields.every(field => field.disabled), "all profile and availability controls stay disabled");
  assert.equal(document.getElementById("profile-form").dataset.modelProfileReadState, state);
}

async function attemptBlockedWrites(result) {
  const form = result.document.getElementById("profile-form");
  const event = new result.window.Event("submit", { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  assert.equal(event.defaultPrevented, true);
  // Call the handler as well, proving the write guard is independent of the
  // native disabled button behavior.
  result.document.querySelector('[data-status="available"]').onclick();
  result.document.getElementById("available-now").onclick();
  await settle();
  assert.ok(result.calls.every(call => !call.init.method || call.init.method === "GET"));
}

test("retained profile controls are disabled in initial HTML before JavaScript executes", t => {
  const html = renderRetainedAccountPage(new Request(origin + stage + "/profile"));
  const dom = new JSDOM(html);
  t.after(() => dom.window.close());
  assertLocked(dom.window.document, "loading");
  assert.match(dom.window.document.getElementById("profile-msg").textContent, /กำลังโหลดข้อมูลที่บันทึกไว้/);
});

test("the self-contained adapter serializes into a pinned bundle and refuses unmatched templates", () => {
  const standalone = runInNewContext("(" + attachModelProfileReadiness.toString() + ")");
  const source = RETAINED_ACCOUNT_TEMPLATES.profile;
  assert.equal(standalone(source), attachModelProfileReadiness(source));
  assert.throws(() => attachModelProfileReadiness(source.replace('async function loadProfile()', 'async function changedProfile()')), /model_profile_readiness_template_mismatch/);
});

test("full retained HTML hydrates saved values before allowing edits using only existing GETs", async t => {
  const result = mount(t);
  await settle();
  const d = result.document;
  assert.equal(d.getElementById("height").value, "178");
  assert.equal(d.getElementById("weight").value, "72");
  assert.equal(d.getElementById("skills").value, model.skills_summary);
  assert.equal(d.getElementById("experience").value, model.experience_summary);
  assert.equal(d.getElementById("lang-th").checked, true);
  assert.equal(d.getElementById("lang-en").checked, true);
  assert.equal(d.getElementById("rate").textContent, "12,345 บาท");
  assert.equal(d.getElementById("profile-msg").textContent, "โหลดข้อมูลเดิมแล้ว");
  assert.equal(d.getElementById("profile-form").dataset.modelProfileReadState, "ready");
  assert.ok([...d.querySelectorAll(controls)].every(field => !field.disabled));
  assert.deepEqual(result.calls.map(call => call.path).sort(), ["/v1/model/profile", "/v1/model/session/current", "/v1/model/settings/gps-visibility", "/v1/model/history"].sort());
  for (const call of result.calls) {
    assert.equal(call.init.credentials, "include");
    assert.equal(call.init.cache, "no-store");
    assert.equal(call.init.method || "GET", "GET");
  }
  assert.equal(result.deadlines[0].active, false);
  assert.deepEqual(result.errors, []);
});

test("compiled Stage Jobs and Photos execute every inline script and retain r5 navigation", async t => {
  const unexpectedNetwork = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (...args) => { unexpectedNetwork.push(args[0]); throw new Error("compiled account rendering must stay offline"); };
  t.after(() => { globalThis.fetch = previousFetch; });
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../src/index.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022",
    keepNames: true, write: false,
  });
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  const currentSession = {
    session_id: "SYNTHETIC-R5-HELPERS", status: "confirmed", model_work_lane: "public_model",
    payout_terms: { money_lane: "public_model" }, start_at: "2026-12-15T12:00:00Z", end_at: "2026-12-15T13:00:00Z",
    location_name: "SYNTHETIC VENUE", pay_model_thb: 7000,
  };
  for (const view of ["jobs", "photos"]) await t.test(view, async sub => {
    const jobId = "JOB-SYNTHETIC-R5-HELPERS";
    const query = view === "photos" ? "?return_to=job_board&job_id=" + jobId + "&lang=th" : "?lang=th";
    const rendered = await worker.fetch(new Request(origin + stage + "/" + view + query), { MODEL_R5_FOLD_ENABLED: "true" });
    assert.equal(rendered.status, 200);
    const result = mount(sub, { view, query, html: await rendered.text(), currentSession });
    const d = result.document, root = d.querySelector(".app[data-mmd-app-digital]");
    assert.deepEqual(result.errors, [], "the serialized decorator executes without Worker globals");
    const ready = () => d.getElementById("profile-form").dataset.modelProfileReadState === "ready" && root.dataset.lv15World === "public";
    const deadline = performance.now() + 5000;
    while (!ready() && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(ready(), "the original decorator and API client finish hydrating the same page");
    assert.deepEqual(result.errors, []);
    assert.equal(d.getElementById("identity").textContent, "LINE · VERIFIED");
    assert.equal(root.dataset.lv15Installed, "1");
    assert.equal(d.querySelectorAll(".lv15-masthead").length, 1);
    assert.equal(d.querySelectorAll(".lv15-credits").length, 1);
    assert.deepEqual([...d.querySelectorAll(".view.active")].map(node => node.id), ["screen-" + view]);
    assert.equal(result.window.eval("typeof __name"), "undefined", "helpers do not leak into other scripts");
    assert.equal(result.window.eval("typeof __name2"), "undefined");
    const home = new URL(d.querySelector('.lv15-wordmark[aria-label="MY MODEL Home"]').href);
    assert.equal(home.pathname, stage + "/fold");
    const consoleLink = new URL(d.querySelector("#jobs-current a").href);
    assert.equal(consoleLink.pathname, stage + "/fold/job");
    assert.equal(consoleLink.searchParams.get("session_id"), currentSession.session_id);
    assert.equal(consoleLink.searchParams.get("lang"), "th");
    const board = new URL(d.querySelector("[data-r5-jobboard-link]").href);
    assert.equal(board.pathname, stage + "/job-board");
    assert.equal(board.searchParams.get("job_id"), view === "photos" ? jobId : null);
    assert.equal(board.searchParams.get("lang"), "th");
    for (const anchor of d.querySelectorAll("a[href]")) {
      const target = new URL(anchor.href);
      if (target.origin === origin && target.pathname.startsWith("/sigil/model/")) {
        assert.ok(target.pathname.startsWith(stage + "/"), "late generated Model link stays on r5: " + target.pathname);
      }
    }
    assert.deepEqual(result.calls.map(call => call.path).sort(), ["/v1/model/profile", "/v1/model/session/current", "/v1/model/settings/gps-visibility", "/v1/model/history"].sort());
    assert.ok(result.calls.every(({ init }) => (init.method || "GET") === "GET" && init.credentials === "include" && init.cache === "no-store"));
  });
  assert.deepEqual(unexpectedNetwork, []);
});

for (const [status, error] of [[401, "model_session_expired"], [403, "identity_review_required"], [503, "model_lookup_unavailable"]]) {
  test("profile " + status + " keeps blank controls locked and prevents writes", async t => {
    const result = mount(t, { readProfile: () => response({ ok: false, error }, status) });
    await settle();
    assertLocked(result.document, "unavailable");
    assert.match(result.document.getElementById("profile-msg").textContent, /ยังโหลดข้อมูลเดิมไม่ได้/);
    const retry = result.document.querySelector("[data-model-profile-retry]");
    assert.equal(retry.getAttribute("href"), "");
    assert.equal(retry.href, origin + stage + "/profile");
    if (status === 403) assert.equal(result.document.getElementById("identity").textContent, "LINE · REVIEW");
    await attemptBlockedWrites(result);
  });
}

for (const [name, body] of [
  ["not-ok", { ok: false, model }],
  ["missing-model", { ok: true }],
  ["legacy-id", { ok: true, model: { ...model, id: "mdl_synthetic" } }],
  ["id-only", { ok: true, model: { id: model.id } }],
]) {
  test("malformed successful profile " + name + " cannot enable a blank save", async t => {
    const result = mount(t, { readProfile: () => response(body) });
    await settle();
    assertLocked(result.document, "unavailable");
    assert.equal(result.document.getElementById("height").value, "");
    await attemptBlockedWrites(result);
  });
}

test("a missing or invalid editable field cannot turn a partial 200 into a blank save", async t => {
  const invalidValues = [
    ["height_cm", "178"], ["weight_kg", Number.NaN], ["weight_kg", Number.POSITIVE_INFINITY],
    ["languages", "thai"], ["languages", ["thai", 1]], ["languages", ["th"]],
    ["skills_summary", null], ["experience_summary", []], ["available_now", "false"], ["availability_status", false],
  ];
  const missingFields = ["height_cm", "weight_kg", "languages", "skills_summary", "experience_summary", "available_now", "availability_status"];
  const cases = missingFields.map(field => {
    const body = profileBody();
    delete body.model[field];
    return ["missing " + field, body];
  }).concat(invalidValues.map(([field, value], index) => ["invalid " + field + " " + index, { ok: true, model: { ...model, [field]: value } }]));
  for (const [name, body] of cases) {
    await t.test(name, async sub => {
      const result = mount(sub, { readProfile: () => response(body) });
      await settle();
      assertLocked(result.document, "unavailable");
      await attemptBlockedWrites(result);
    });
  }
});

test("an explicitly empty saved profile is valid when every editable field is present", async t => {
  const empty = { ...model, height_cm: null, weight_kg: null, languages: [], skills_summary: "", experience_summary: "", available_now: false, availability_status: "busy", current_profile_image_url: "" };
  const result = mount(t, { readProfile: () => response({ ok: true, model: empty }) });
  await settle();
  const d = result.document;
  assert.equal(d.getElementById("profile-form").dataset.modelProfileReadState, "ready");
  assert.equal(d.getElementById("profile-msg").textContent, "โหลดข้อมูลเดิมแล้ว");
  assert.ok([...d.querySelectorAll(controls)].every(field => !field.disabled));
  assert.equal(d.getElementById("height").value, "");
  assert.equal(d.getElementById("weight").value, "");
  assert.equal(d.getElementById("skills").value, "");
  assert.equal(d.getElementById("experience").value, "");
  assert.equal(d.getElementById("lang-th").checked, false);
  assert.equal(d.getElementById("lang-en").checked, false);
  assert.equal(d.getElementById("available-now").getAttribute("aria-pressed"), "false");
});

test("slow profile reads keep fields locked until saved values arrive", async t => {
  const pending = deferred();
  const result = mount(t, { view: "availability", readProfile: () => pending.promise });
  await settle();
  assertLocked(result.document, "loading");
  await attemptBlockedWrites(result);
  pending.resolve(response(profileBody()));
  await settle();
  assert.equal(result.document.getElementById("profile-form").dataset.modelProfileReadState, "ready");
  assert.equal(result.document.getElementById("height").value, "178");
  assert.equal(result.document.querySelector('[data-status="available"]').disabled, false);
});

test("the 15 second deadline includes JSON reading and late completion cannot unlock the form", async t => {
  const pending = deferred();
  const result = mount(t, { readProfile: () => ({ status: 200, ok: true, json: () => pending.promise }) });
  await settle();
  assertLocked(result.document, "loading");
  assert.equal(result.deadlines.length, 1);
  result.deadlines[0].callback();
  await settle();
  const request = result.calls.find(call => call.path === "/v1/model/profile");
  assert.equal(request.init.signal.aborted, true);
  assertLocked(result.document, "unavailable");
  pending.resolve(profileBody());
  await settle();
  assertLocked(result.document, "unavailable");
  assert.equal(result.document.getElementById("height").value, "");
  await attemptBlockedWrites(result);
});

test("a valid edit keeps the original PATCH payload, and a failed reread preserves values but blocks another write", async t => {
  const result = mount(t);
  await settle();
  result.document.getElementById("skills").value = "SYNTHETIC UPDATED SKILL";
  result.setProfileReader(() => response({ ok: false, error: "model_lookup_unavailable" }, 503));
  const form = result.document.getElementById("profile-form");
  form.dispatchEvent(new result.window.Event("submit", { bubbles: true, cancelable: true }));
  await settle();
  const writes = result.calls.filter(call => call.init.method === "PATCH");
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].init.body), {
    height_cm: 178, weight_kg: 72, languages: ["thai", "english"],
    skills_summary: "SYNTHETIC UPDATED SKILL", experience_summary: model.experience_summary,
  });
  assertLocked(result.document, "unavailable");
  assert.equal(result.document.getElementById("height").value, "178");
  assert.equal(result.document.getElementById("skills").value, "SYNTHETIC UPDATED SKILL");
  form.dispatchEvent(new result.window.Event("submit", { bubbles: true, cancelable: true }));
  result.document.querySelector('[data-status="busy"]').onclick();
  await settle();
  assert.equal(result.calls.filter(call => call.init.method === "PATCH").length, 1);
});
