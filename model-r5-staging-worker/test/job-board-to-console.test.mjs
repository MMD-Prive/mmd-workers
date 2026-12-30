import assert from "node:assert/strict";
import test from "node:test";
import { createHmac, webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import net from "node:net";
import tls from "node:tls";
import { syncBuiltinESMExports } from "node:module";
import { JSDOM, VirtualConsole } from "jsdom";
import { memoryR2 } from "../../shared/test/payment-memory-r2.mjs";

// A transport guard is installed BEFORE importing any business handler. Even
// an import-time captured native fetch cannot open a real socket. The only
// permitted requests below are calls to in-process Worker/fixture functions;
// no environment credentials are read. Any transport attempt fails the test.
const networkAttempts = [];
const denyNetwork = name => function () {
  networkAttempts.push(name);
  throw new Error("Offline fixture rejected network transport: " + name);
};
for (const [target, key, name] of [
  [http, "request", "http.request"], [http, "get", "http.get"],
  [https, "request", "https.request"], [https, "get", "https.get"],
  [http2, "connect", "http2.connect"], [net, "connect", "net.connect"],
  [net, "createConnection", "net.createConnection"], [net.Socket.prototype, "connect", "Socket.connect"],
  [tls, "connect", "tls.connect"],
]) target[key] = denyNetwork(name);
for (const name of ["WebSocket", "EventSource"]) {
  if (typeof globalThis[name] === "function") globalThis[name] = denyNetwork(name);
}
globalThis.fetch = denyNetwork("fetch outside fixture");
syncBuiltinESMExports();

const [
  { handlePublicJobBoardV2Request }, { handleAdminBroadcastRead },
  { handleByYourRequestAdmin, checkCuratedRequestActive }, { handleShortlist },
  { setup: createJobFixture }, { default: adminWorker }, { createCredentialBoundAdminSession },
  { handleCreateJobWorkerPage }, { handleConfirmationAck }, { default: modelApi },
  { r5ConsoleResponse }, { renderProductionFold },
] = await Promise.all([
  import("../../public-access-worker/src/public-job-board-v2.js"),
  import("../../admin-worker/src/job-board-owner-publish.js"),
  import("../../admin-worker/src/by-your-request-admin.js"),
  import("../../partner-shortlist-worker/src/index.js"),
  import("../../admin-worker/test/fixtures/create-job-form-runtime.mjs"),
  import("../../admin-worker/src/admin-login-hero-worker.js"),
  import("../../admin-worker/src/credential-bound-admin-session.js"),
  import("../../admin-worker/src/create-job-worker-page.js"),
  import("../../payments-worker/confirmation-ack.js"),
  import("../../admin-worker/src/model-liff-worker.js"),
  import("../../model-console-page-worker/src/r5-console-routes.js"),
  import("../../model-console-page-worker/src/r5-fold-browser.js"),
]);

// Every record and credential below is synthetic. All Worker service bindings
// call the real handlers in process; unexpected network calls fail the test.
const ORIGIN = "https://mmdbkk.com";
const BOARD = "https://sigil.mmdbkk.com";
const JOB = "JOB-SYNTHETIC-R5-INTEGRATION";
const CLIENT = "recCLIENT00000001";
const MODEL = "recMODEL000000001";
const REQUEST = "recREQUEST0000001";
const SESSIONS = "tblC98mKWbzmPuNzX";
const JOBS = "tbl0jxIjN8QYwGABX";
const OWNER_COOKIE = "mmd_admin_gate_v1=synthetic.owner.credential";
const jpeg = new Uint8Array([255, 216, 255, 224, 0, 1, 2, 3, 255, 217]);
const webp = new TextEncoder().encode("RIFF0000WEBPsynthetic-preview");
const stage = {
  foldRoot: "/sigil/model/dashboard/r5-qa/fold",
  assetPrefix: "/sigil/model/dashboard/r5-qa/assets/",
  loginPath: "/sigil/model/dashboard/r5-qa",
  accountRoot: "/sigil/model/dashboard/r5-qa",
};
async function waitFor(check, description) {
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    const result = check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail("Timed out waiting for " + description);
}

function bucket() {
  const store = memoryR2(), get = store.get.bind(store);
  store.get = async key => {
    const row = await get(key);
    if (!row) return null;
    const bytes = await row.arrayBuffer();
    return { ...row, size: bytes.byteLength, body: new Response(bytes).body,
      json: async () => JSON.parse(await row.text()) };
  };
  return store;
}

async function json(response, status = 200) {
  assert.ok(response instanceof Response, "the actual Worker must handle this route");
  const text = await response.text();
  assert.equal(response.status, status, text);
  return JSON.parse(text);
}

function post(url, body, headers = {}) {
  return new Request(url, { method: "POST", headers: { origin: new URL(url).origin,
    "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

function modelSessionToken(modelId) {
  const encoded = Buffer.from(JSON.stringify({ kind: "model_session", role: "model", model_record_id: modelId,
    exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  return encoded + "." + createHmac("sha256", "fixture-core").update(encoded).digest("hex");
}

async function applicationAndSelection() {
  const source = bucket(), shortlist = bucket(), deliveries = [];
  const sourceEnv = {
    PUBLIC_ACCESS_EVIDENCE: source,
    PUBLIC_JOB_BOARD_SIGNING_SECRET: "synthetic-r5-signing-secret-at-least-32",
    INTERNAL_TOKEN: "synthetic-owner-token",
    ALLOWED_ORIGINS: BOARD,
  };
  const sourceCall = request => handlePublicJobBoardV2Request(request, sourceEnv);
  const ownerHeaders = { "x-internal-token": sourceEnv.INTERNAL_TOKEN };
  await json(await sourceCall(post(BOARD + "/public/api/jobs/internal/jobs", {
    id: JOB, world: "public", listing_kind: "job", status: "published", application_entry_mode: "direct",
    title: "SYNTHETIC r5 event", brief: "SYNTHETIC event host · no real customer", media_count: 1,
  }, ownerHeaders)), 201);
  const landing = await sourceCall(new Request(BOARD + "/public/api/jobs/" + JOB));
  assert.equal(landing.status, 200);
  const cookie = landing.headers.get("set-cookie").split(";", 1)[0];
  const apply = (suffix, body) => sourceCall(post(BOARD + "/public/api/jobs/" + JOB + suffix, body, { cookie }));
  const interested = await json(await apply("/interest", { form_version: "job-interest-short-v1" }), 201);
  const applicationPath = "/applications/" + interested.application_ref;
  const grant = await json(await apply(applicationPath + "/upload-grant", {
    slot: 1, content_type: "image/jpeg", size: jpeg.byteLength,
  }));
  await json(await sourceCall(new Request(new URL(grant.upload.url, BOARD), {
    method: "PUT", headers: { cookie, origin: BOARD, "content-type": "image/jpeg" }, body: jpeg,
  })));
  const submitted = await json(await apply(applicationPath + "/submit", {
    form_version: "job-interest-short-v1", nickname: "SYNTHETIC applicant", line_id: "qa-no-contact",
    customer_message: "SYNTHETIC customer message", share_profile_consent: true,
  }));
  assert.equal(submitted.auto_bound, false);
  assert.equal(submitted.auto_reply, false);

  const adminBoardEnv = { PUBLIC_JOB_BOARD_WORKER: { fetch: sourceCall } };
  const owner = { id: "synthetic-owner", role: "owner" };
  const candidates = () => handleAdminBroadcastRead(new Request(ORIGIN + "/v1/admin/jobs/broadcast/" + JOB + "/candidates?page=1"), adminBoardEnv, owner);
  let queue = await json(await candidates());
  const applicant = queue.candidates.find(row => row.application_ref === interested.application_ref);
  assert.equal(applicant.submission_status, "submitted");
  assert.equal(applicant.identity.verified_model_record_id, null);
  assert.equal(applicant.uploads.length, 1);
  const decision = await json(await sourceCall(post(BOARD + "/public/api/jobs/internal/jobs/" + JOB +
    "/candidates/" + interested.application_ref + "/decision", {
    decision: "bind_to_existing_model", model_record_id: MODEL,
  }, ownerHeaders)));
  assert.deepEqual(decision.side_effects, { model_created: false, booked: false, rated: false, customer_replied: false });
  queue = await json(await candidates());
  const bound = queue.candidates.find(row => row.application_ref === interested.application_ref);
  assert.equal(bound.identity.verified_model_record_id, MODEL);
  assert.equal(bound.workflow_status, "bound_after_owner_review");

  const requestPayload = { schema: "mmd_customer_request_v1", request_type: "your_request", status: "received",
    request_id: "req_0123456789abcdef", canonical_client_id: CLIENT, line_user_id: "U" + "a".repeat(32),
    model: { display_name: "หาโมเดลใหม่ตามสเปก", audience: "public",
      reason: "คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 12,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร" } };
  const adminEnv = { AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture",
    AIRTABLE_HTTP: { fetch: async input => {
      const url = new URL(input instanceof Request ? input.url : input);
      assert.equal(url.hostname, "api.airtable.com");
      assert.equal(url.pathname.split("/").at(-1), REQUEST);
      return Response.json({ id: REQUEST, fields: { payload_json: JSON.stringify(requestPayload) } });
    } } };
  const env = { SHORTLIST_STORE: shortlist,
    IMAGES: { input: () => ({ transform: () => ({ output: async () => ({ response: () => new Response(webp,
      { headers: { "content-type": "image/webp" } }) }) }) }) },
    PUBLIC_JOB_BOARD_SOURCE: { fetch: async request => {
      if (new URL(request.url).pathname === "/__internal/job-board/curated-finalize") deliveries.push(await request.clone().json());
      return sourceCall(request);
    } },
    ADMIN: { fetch: request => {
      const url = new URL(request.url);
      if (url.hostname === "curated-selection-admin.internal") return checkCuratedRequestActive(request, adminEnv);
      assert.equal(request.headers.get("cookie"), OWNER_COOKIE);
      if (url.pathname === "/v1/admin/compcards/config") return Response.json({ ok: true, drive_roots: [] });
      if (url.pathname === "/v1/admin/my-mmd/your-request") return handleByYourRequestAdmin(request, adminEnv, owner);
      assert.ok(url.pathname.startsWith("/v1/admin/jobs/broadcast/"));
      return handleAdminBroadcastRead(request, adminBoardEnv, owner);
    } },
  };
  sourceEnv.PARTNER_SHORTLIST = { fetch: request => handleShortlist(request, env) };
  sourceEnv.MODEL_AUTH = { fetch: async () => { throw new Error("No unselected applicant or external notification is expected"); } };
  const create = await json(await handleShortlist(post(ORIGIN + "/v1/admin/model-selections/curated", {
    action: "generate", record_id: REQUEST,
    candidates: [{ job_id: JOB, application_ref: interested.application_ref, slots: [1], display_name: "SYNTHETIC applicant",
      reviewed: true, guest_share: true, guest_consent_reference: "synthetic-reviewed-group-consent" }],
    brief: { title: "SYNTHETIC selection", details: "Select the synthetic candidate", selection_limit: 1 },
    participants: [{ label: "SYNTHETIC primary", brief: "No real customer" }],
  }, { cookie: OWNER_COOKIE }), env), 201);
  const invitation = new URL(create.invitations[0].url);
  const fragment = new URLSearchParams(invitation.hash.slice(1));
  const id = fragment.get("p");
  const token = fragment.get("t");
  assert.ok(token);
  const participant = (action, body) => handleShortlist(body === undefined
    ? new Request(ORIGIN + "/v1/partner/model-selections/curated/" + id + "/" + action, { headers: { authorization: "Bearer " + token } })
    : post(ORIGIN + "/v1/partner/model-selections/curated/" + id + "/" + action, body, { authorization: "Bearer " + token }), env);
  let view = await json(await participant("view"));
  assert.equal(view.models.length, 1);
  assert.equal(view.models[0].customer_message, "SYNTHETIC customer message");
  await json(await participant("save", { operation_id: "synthetic-r5-submit-0001", revision: view.participant.revision,
    selection_version: view.selectionVersion, model_ids: [view.models[0].id], note: "", no_match: false, status: "submitted" }));
  view = await json(await participant("view"));
  const final = await json(await participant("finalize", { operation_id: "synthetic-r5-final-0001", revision: view.participant.revision,
    selection_version: view.selectionVersion, confirmed: true }));
  assert.equal(final.finalization.deliveryStatus, "delivered");
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0].selected, [{ job_id: JOB, application_ref: interested.application_ref }]);
  assert.deepEqual(deliveries[0].released, []);
  assert.equal([...source.objects.keys()].some(key => key.includes("curated-prefills/")), false);
  return { application: bound, finalization: final.finalization, source, shortlist };
}

async function mountConsole(fetcher, sessionId) {
  const url = ORIGIN + stage.foldRoot + "/job?session_id=" + encodeURIComponent(sessionId) + "&lang=en";
  const response = await r5ConsoleResponse(new Request(url), stage);
  assert.equal(response.status, 200);
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", error => {
    if (!["css parsing", "not implemented"].includes(error.type)) errors.push(error);
  });
  const dom = new JSDOM(await response.text(), { url, runScripts: "outside-only", pretendToBeVisual: true, virtualConsole });
  const win = dom.window;
  Object.assign(win, { fetch: fetcher, Request, Response, Headers, AbortController, AbortSignal,
    TextEncoder, TextDecoder, WebFont: { load() {} } });
  Object.defineProperty(win, "crypto", { value: webcrypto });
  win.matchMedia = media => ({ media, matches: false, addListener() {}, removeListener() {} });
  win.scrollTo = () => {};
  const labels = await readFile(new URL("../../r5/worker/assets/r5-console-labels.js", import.meta.url), "utf8");
  for (const script of [...win.document.scripts]) {
    if (!script.src && (!script.type || /javascript|module/.test(script.type))) win.eval(script.textContent);
    else if (new URL(script.src).pathname === stage.assetPrefix + "r5-console-labels.js") win.eval(labels);
  }
  await waitFor(() => {
    assert.deepEqual(errors, []);
    const root = win.document.getElementById("sigil-model-console-v3");
    const work = root?.querySelector('[data-view="work"]');
    return work && !work.hidden && /SYNTHETIC venue/.test(root.textContent);
  }, "the original Console to render the authorized synthetic job");
  assert.deepEqual(errors, []);
  return { dom, root: win.document.getElementById("sigil-model-console-v3") };
}

async function createThroughOwnerPage(t, backend, modelId, date) {
  const ownerToken = await createCredentialBoundAdminSession(new Request(ORIGIN), { id: "synthetic-owner", role: "owner" }, backend.env);
  const html = await handleCreateJobWorkerPage(new Request(ORIGIN + "/internal/admin/jobs/create-job")).text();
  const errors = [], creates = [];
  const dom = new JSDOM(html, { url: ORIGIN + "/internal/admin/jobs/create-job", runScripts: "dangerously",
    beforeParse(win) {
      win.scrollTo = () => {};
      win.addEventListener("error", event => errors.push(event.error));
      win.fetch = async (path, options = {}) => {
        const url = new URL(path, ORIGIN);
        assert.equal(url.origin, ORIGIN);
        // These are the two human search selections. Creation, preflight,
        // source choice and all following Session reads execute real handlers.
        if (url.pathname === "/v1/admin/clients/lineage-lookup") return Response.json({ records: [{
          client_id: CLIENT, client_name: "SYNTHETIC client", canonical_name: "SYNTHETIC client",
          per_rename: "SYNTHETIC client", line_user_id: "U-client", lineage_source: "canonical_client",
        }] });
        if (url.pathname === "/v1/admin/models/search") return Response.json({ items: [{
          model_id: modelId, model_name: "Mira", model_lookup_key: "public/travel/Mira",
          visibility: "public", access_folder: "travel", availability_state: "unknown",
        }] });
        assert.ok(["/internal/admin/jobs/create-job/model-sources", "/internal/admin/jobs/create-job/preflight",
          "/v1/admin/job/create"].includes(url.pathname), "Unexpected owner request: " + url.pathname);
        if (url.pathname === "/v1/admin/job/create") creates.push(JSON.parse(options.body));
        const response = await adminWorker.fetch(new Request(url, { ...options,
          headers: { ...options.headers, origin: ORIGIN, cookie: "mmd_admin_gate_v1=" + ownerToken } }), backend.env, {});
        if (url.pathname === "/v1/admin/job/create") backend.data = await json(response.clone());
        return response;
      };
    },
  });
  t.after(() => dom.window.close());
  const win = dom.window, doc = win.document, el = id => doc.getElementById(id);
  const fill = (id, value) => { assert.ok(el(id), "Missing original form control: " + id); el(id).value = value;
    el(id).dispatchEvent(new win.Event("input", { bubbles: true })); el(id).dispatchEvent(new win.Event("change", { bubbles: true })); };
  const ready = (check, description) => waitFor(() => { assert.deepEqual(errors, []); return check(); }, description);
  const click = async id => {
    const button = await ready(() => el(id) && !el(id).disabled && el(id), "enabled owner control #" + id);
    assert.equal(typeof button.onclick, "function", "Missing original owner handler: " + id);
    await button.onclick.call(button, new win.MouseEvent("click"));
  };
  const choose = async selector => {
    const result = await ready(() => doc.querySelector(selector), "owner result " + selector);
    result.click();
  };
  const step = number => ready(() => doc.querySelector('.step:not(.hide)')?.dataset.step === String(number), "owner step " + number);
  fill("initialVisibility", "public"); fill("initialModelQuery", "Mira"); await click("initialModelSearch");
  await choose("#initialModelResults .result");
  await choose('#initialModelSources [data-source-choice="direct"]');
  await click("initialModelNext"); await step(1); fill("cq", "SYNTHETIC client"); await click("cs");
  await choose("#clients .result"); await click("next1"); await step(2);
  doc.querySelector('input[name="visibility"][value="public"]').click();
  fill("publicFormat", "event"); fill("publicFolder", "travel"); await click("next2"); await step(3);
  fill("mq", "Mira"); await click("ms"); await choose("#models .result"); await click("next3"); await step(4);
  fill("date", date); fill("time", "19:00"); fill("duration", "180"); fill("location", "SYNTHETIC venue");
  fill("duties", "SYNTHETIC event host"); fill("customerCount", "1"); fill("careCount", "0"); await click("next4"); await step(5);
  assert.equal(el("modelWorkLane").value, "", "Public presentation must not silently choose the model's compensation lane");
  fill("modelWorkLane", "public_model"); fill("amount", "10000"); fill("payout", "7000");
  const zeroDeposit = doc.querySelector('[data-public-deposit="0"]');
  if (zeroDeposit) {
    zeroDeposit.click();
    assert.equal(zeroDeposit.getAttribute("aria-checked"), "true");
  } else {
    fill("curatedDeposit", "0");
  }
  fill("curatedBalanceDue", "after_work");
  el("brief").closest("details").open = true;
  fill("brief", "SYNTHETIC job from " + JOB); fill("note", "SYNTHETIC only · no real customer");
  await click("next5"); await step(7);
  await click("create");
  await ready(() => backend.data?.ok === true, "the actual create handler's confirmed response");
  assert.deepEqual(errors, []);
  assert.equal(creates.length, 1);
  assert.equal(creates[0].model.model_id, modelId);
  assert.equal(creates[0].model_work_lane, "public_model");
  assert.deepEqual(creates[0].curated_payment_terms, { deposit_amount_thb: 0, balance_due_when: "after_work" });
}

test("a reviewed Job Board applicant reaches r5 only through explicit canonical Create Job and signed acknowledgements", async t => {
  const savedFetch = globalThis.fetch;
  const created = createJobFixture();
  const env = { ...created.env, ALLOWED_ORIGINS: ORIGIN, AIRTABLE_TABLE_SESSIONS: SESSIONS, PRIVATE_MODEL_MEDIA: bucket(),
    AT_SESSIONS__SESSION_ID: "fldLTq2kZbyRv22IA", AT_SESSIONS__PAYMENT_REF: "fldojgjSQLaO0uQLX",
    AT_SESSIONS__CANONICAL_STATE: "fld57fhdWqIcOy4Jp", AT_SESSIONS__STATE: "fld57fhdWqIcOy4Jp",
    AT_SESSIONS__MODEL_NAME: "flddVz6eoWRHrzIQr", AT_SESSIONS__CLIENT_NAME: "fldMvnQ0BzDfHUYjT",
    AT_SESSIONS__JOB_TYPE: "fldjK3U9bghnj7xUe", AT_SESSIONS__JOB_DATE: "fldpnqoIsUMfN7y3c",
    AT_SESSIONS__START_TIME: "fldBeG0FkWwa8kgnp", AT_SESSIONS__END_TIME: "fldiDSz0wW9Ct9I3P",
    AT_SESSIONS__LOCATION_NAME: "fldIiRpaxoafjTkFt", AT_SESSIONS__GOOGLE_MAP_URL: "fldoUDQ8sH93idPx0",
    AT_SESSIONS__MODEL_PAYOUT_AMOUNT_THB: "fldlTO5aNfqUmlNWm", AT_SESSIONS__MODEL_WORK_LANE: "fldzYGziqLqTQaoaK",
  };
  const credential = modelSessionToken(MODEL);
  const current = async (id, token = credential) => {
    const url = new URL(ORIGIN + "/v1/model/session/current");
    if (id) url.searchParams.set("session_id", id);
    return modelApi.fetch(new Request(url, { headers: { cookie: "mmd_model_session_v1=" + token } }), env);
  };
  globalThis.fetch = created.fetch;
  t.after(() => {
    globalThis.fetch = savedFetch;
    assert.deepEqual(networkAttempts, [], "no real network or notification transport may be attempted");
  });
  const before = await json(await current(), 404);
  assert.equal(before.error, "session_not_found");
  globalThis.fetch = async () => { throw new Error("Unexpected network call outside the synthetic Worker bindings"); };
  const selected = await applicationAndSelection();
  const canonicalModel = selected.application.identity.verified_model_record_id;
  assert.equal(canonicalModel, MODEL);
  assert.equal(created.records.size, 0, "submitting, owner binding and Final never create an operational Session");
  assert.equal(created.calls.some(call => call.table === "notification" || call.method === "POST"), false);
  globalThis.fetch = created.fetch;
  assert.equal((await current()).status, 404);
  // Application IDs and publication IDs remain references, never Session IDs.
  const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(Date.now() + 86400000));
  await createThroughOwnerPage(t, created, canonicalModel, tomorrow);
  assert.equal(created.data.linkage.model_record_id, canonicalModel);
  assert.equal(created.data.linkage.client_record_id, CLIENT);
  assert.equal(created.records.get(SESSIONS).length, 1);
  assert.equal(created.records.get(JOBS).length, 1);
  const session = created.records.get(SESSIONS)[0];
  const sessionId = created.data.session_id;
  assert.deepEqual(session.fields["Canonical Model"], [canonicalModel]);
  assert.notEqual(sessionId, JOB);
  assert.notEqual(sessionId, selected.application.application_ref);
  assert.equal(created.data.confirmation_release_state, "agreed_no_deposit");
  const unconfirmed = await json(await current(), 409);
  assert.equal(unconfirmed.error, "current_session_review_required", "creating a job cannot skip signed acknowledgements");
  for (const role of ["customer", "model"]) {
    const token = new URL(created.data[role + "_confirmation_url"]).searchParams.get("t");
    assert.ok(token, "only the actual issued confirmation token may acknowledge this job");
    await json(await handleConfirmationAck(post(ORIGIN + "/v1/confirm/ack", { t: token, expected_role: role }), env));
  }
  assert.equal(session.fields.fld57fhdWqIcOy4Jp, "confirmed");
  const data = await json(await current(sessionId));
  assert.equal(data.session.session_id, sessionId);
  assert.equal(data.session.normalized_state, "confirmed");
  assert.equal(data.session.pay_model_thb, 7000);
  const wrongModel = await json(await current(sessionId, modelSessionToken("recOTHER000000001")), 404);
  assert.equal(wrongModel.error, "session_not_found");
  assert.equal(wrongModel.session, undefined);
  assert.ok((await current(selected.application.application_ref)).status >= 400);
  assert.equal((await json(await current())).session.session_id, sessionId);
  assert.equal(data.session.model_work_lane, "public_model", "Create Job must persist the canonical work lane before r5 may show the job");
  const apiFetch = async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, ORIGIN);
    assert.equal(url.origin, ORIGIN);
    assert.equal(init.method || "GET", "GET", "viewing the Console must not create or advance a job");
    assert.ok(["/v1/model/session/current", "/v1/model/profile", "/v1/model/session/travel"].includes(url.pathname),
      "Unexpected Console read: " + url.pathname);
    assert.ok(["include", "same-origin"].includes(init.credentials));
    return modelApi.fetch(new Request(url, { headers: { cookie: "mmd_model_session_v1=" + credential } }), env);
  };
  const fold = await renderProductionFold(ORIGIN + "/sigil/model/console/fold?session_id=" + encodeURIComponent(sessionId), apiFetch);
  assert.equal(fold.status, 200);
  assert.equal(fold.headers.get("x-mmd-fold-state"), "ready");
  const ui = await mountConsole(apiFetch, sessionId);
  t.after(() => {
    // A real navigation runs the restored pagehide lifecycle before disposing
    // the document. It aborts the original travel controller's pending reads.
    ui.dom.window.dispatchEvent(new ui.dom.window.PageTransitionEvent("pagehide"));
    ui.dom.window.close();
  });
  assert.equal(ui.root.getAttribute("data-r5-operational-console"), "1");
  assert.equal(ui.root.querySelector('[data-view="work"]').hidden, false);
  assert.equal(ui.root.querySelector('[data-view="empty"]').hidden, true);
  assert.match(ui.root.textContent, /SYNTHETIC venue/);
  assert.equal(ui.root.querySelector('a[href^="/sigil/model/console"]'), null);
  assert.equal(created.records.get(SESSIONS).length, 1, "Console reads must not create a second Session");
});
