import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {JSDOM, VirtualConsole} from "jsdom";
import {memoryR2} from "../../shared/test/payment-memory-r2.mjs";
import {handlePublicJobBoardV2Request, createJobRecord} from "../src/public-job-board-v2.js";

const ROOT = "public-job-board/v2", JOB = "JOB-20261214-CURATED", FINAL = "b".repeat(32);
const selected = {job_id: JOB, application_ref: "APP-SELECTED-123"};
const released = {job_id: JOB, application_ref: "APP-RELEASED-456"};
const hash = value => createHash("sha256").update(value).digest("hex");
const transferId = "jbc_" + hash(JOB + ":" + released.application_ref).slice(0, 32);
const prefillKey = `${ROOT}/curated-prefills/${transferId}.json`;
const sourceKey = ref => `${ROOT}/applications/${ref.job_id}/${ref.application_ref}.json`;
const read = async (env, key) => JSON.parse(await (await env.PUBLIC_ACCESS_EVIDENCE.get(key)).text());
async function call(env, path, {method = "GET", body, headers = {}, internal = false} = {}) {
  return handlePublicJobBoardV2Request(new Request((internal ? "https://public-job-board.internal" : "https://sigil.mmdbkk.com") + path, {
    method, headers: {"content-type": "application/json", ...headers}, ...(body === undefined ? {} : {body: JSON.stringify(body)}),
  }), env);
}
const finalize = (env, body = env.proof, options = {}) => call(env, "/__internal/job-board/curated-finalize", {
  method: "POST", body, internal: true, headers: {"x-mmd-service-caller": "partner-shortlist-worker"}, ...options,
});
async function fixture({contactUnverified = false, listingKind = "recruitment"} = {}) {
  const store = memoryR2(), calls = [], notices = new Set(), completions = new Map();
  const job = createJobRecord({id: JOB, status: "published", world: "public", listing_kind: listingKind, title: "Fixture event", brief: "Fixture event"});
  await store.put(`${ROOT}/jobs/${JOB}.json`, JSON.stringify(job));
  const photo = {slot: 1, sha256: hash("photo")};
  for (const ref of [selected, released]) {
    await store.put(sourceKey(ref), JSON.stringify({schema: "mmd_public_job_board_v2.application", ...ref,
      submission_status: "submitted", workflow_status: "owner_approved", identity: {identity_class: "UNVERIFIED_CANDIDATE", verified_model_record_id: null},
      applicant: {nickname: ref === released ? "Existing applicant" : "Selected applicant", line_id: "private-alias", phone: "", age: 27,
        height_cm: 180, weight_kg: 72, area: "สาทร", work_scope: "งานอีเวนต์", available_at: "2026-12-18T18:00", share_profile_consent: true},
      uploads: [{...photo, content_type: "image/jpeg", bytes: 5, kind: "photo", key: `${ROOT}/private-media/${JOB}/${ref.application_ref}/1.jpg`}],
      controls: {auto_bind: false, auto_book: false, auto_rate: false},
    }));
  }
  const env = {PUBLIC_ACCESS_EVIDENCE: store, PUBLIC_JOB_BOARD_SIGNING_SECRET: "local-test-signing-secret-32-characters",
    INTERNAL_TOKEN: "owner-test-token", ALLOWED_ORIGINS: "https://sigil.mmdbkk.com", calls, notices, completions,
    failPrepare: false, failCompleteResponse: false,
    proof: {presentation_id: "a".repeat(32), finalization_id: FINAL, finalized_at: new Date().toISOString(), selected: [selected], released: [released],
      source_candidates: [selected, released].map(ref => ({...ref, photos: [photo]}))},
  };
  env.PARTNER_SHORTLIST = {fetch: async request => {
    assert.equal(request.url, "https://curated-selection.internal/__internal/curated-finalization/proof");
    assert.equal(request.headers.get("x-mmd-service-caller"), "public-access-worker");
    assert.deepEqual(await request.json(), {presentation_id: env.proof.presentation_id, finalization_id: FINAL});
    return Response.json({ok: true, finalization: env.proof});
  }};
  env.MODEL_AUTH = {fetch: async request => {
    assert.equal(request.url, "https://model-auth.internal/__internal/job-board/curated-admission", "only synthetic adapter is reachable");
    assert.equal(request.headers.get("x-mmd-service-caller"), "public-access-worker");
    const input = await request.json(); calls.push(input);
    assert.equal(input.transfer_id, transferId);
    assert.equal(input.finalization_id, FINAL);
    if (input.action === "notify_release") {
      assert.equal((await read(env, `${ROOT}/curated-queue-releases/${FINAL}/${transferId}.json`)).state, "released");
      if (!contactUnverified) notices.add(FINAL + ":" + transferId);
      return Response.json({ok: true, delivery: contactUnverified ? "contact_unverified" : "sent"});
    }
    if (input.action === "prepare") {
      if (env.failPrepare) return Response.json({ok: false, error: "fixture_prepare_failed"}, {status: 503});
      return Response.json({ok: true, application_id: "pma_jb_" + "c".repeat(32), model_id: "mdl_pub_app_jb_" + "c".repeat(32), model_record_id: "rec12345678901234", admission_round: "R2", reused: false});
    }
    assert.equal(input.action, "complete");
    if (completions.has(input.operation_id)) assert.deepEqual(completions.get(input.operation_id), input);
    completions.set(input.operation_id, input);
    if (env.failCompleteResponse) { env.failCompleteResponse = false; throw Error("fixture_response_lost"); }
    return Response.json({ok: true});
  }};
  return env;
}
async function invitation(env) {
  const prefill = await read(env, prefillKey), url = new URL(prefill.continuation.url);
  return {prefill, path: url.pathname, headers: {authorization: "Bearer " + new URLSearchParams(url.hash.slice(1)).get("t")}};
}

test("authoritative Final releases only unchosen sources, privately reuses data and creates no application/profile writes before Final", async () => {
  const env = await fixture(), before = await read(env, sourceKey(released));
  assert.equal(env.calls.length, 0);
  const response = await finalize(env);
  assert.equal(response.status, 200, await response.clone().text());
  assert.deepEqual(await response.json(), {ok: true, finalization_id: FINAL, released_count: 1, delivery_complete: true, pending_count: 0, manual_followup_count: 0});
  const {prefill} = await invitation(env);
  assert.deepEqual(prefill.profile, before.applicant);
  assert.deepEqual(prefill.uploads, before.uploads);
  assert.deepEqual(prefill.review, {status: "shortlisted", admission_round: "R2", repeat_review_required: false});
  assert.equal(prefill.identity.verified_model_record_id, null);
  assert.deepEqual(await read(env, sourceKey(released)), before, "no speculative source binding or booking mutation");
  assert.equal(env.notices.size, 1);
  const chosenTransfer = "jbc_" + hash(JOB + ":" + selected.application_ref).slice(0, 32);
  assert.equal(await env.PUBLIC_ACCESS_EVIDENCE.get(`${ROOT}/curated-prefills/${chosenTransfer}.json`), null);
  const owner = await call(env, `/public/api/jobs/internal/jobs/${JOB}/candidates`, {headers: {"x-internal-token": "owner-test-token"}});
  const ownerRows = (await owner.json()).candidates;
  assert.equal(ownerRows.find(x => x.application_ref === released.application_ref).curated_application.queue_state, "released");
  assert.equal(ownerRows.find(x => x.application_ref === released.application_ref).curated_application.admission_round, "R2");
  assert.equal(ownerRows.find(x => x.application_ref === selected.application_ref).curated_application, undefined);
  assert.equal((await call(env, `/public/api/jobs/internal/jobs/${JOB}/candidates`)).status, 403);
});

test("notification is independent of admission failures; concurrent/retried Final keeps one prefill and does not resend confirmed notices", async () => {
  const env = await fixture(); env.failPrepare = true;
  const first = await finalize(env);
  assert.equal(first.status, 202); assert.equal((await first.json()).delivery_complete, false);
  assert.equal(env.notices.size, 1, "notice sent without waiting for media/admission readiness");
  const original = await read(env, prefillKey);
  env.failPrepare = false;
  const retries = await Promise.all([finalize(env), finalize(env)]);
  for (const r of retries) assert.equal(r.status, 200);
  assert.deepEqual(await read(env, prefillKey), original);
  assert.equal(env.calls.filter(x => x.action === "notify_release").length, 1);
  assert.equal(env.notices.size, 1);
});

test("ordinary public job sources retain authoritative Final and continuation checks without reclassifying the listing", async () => {
  const env = await fixture({listingKind: "job"}), before = await read(env, sourceKey(released));
  assert.equal(env.calls.length, 0);
  const response = await finalize(env);
  assert.equal(response.status, 200, await response.clone().text());
  const {path, headers, prefill} = await invitation(env);
  assert.deepEqual(prefill.profile, before.applicant);
  assert.equal((await call(env, path + "/data", {headers})).status, 200);
  assert.equal((await read(env, `${ROOT}/jobs/${JOB}.json`)).public.listing_kind, "job");
  assert.deepEqual(await read(env, sourceKey(released)), before);
  before.workflow_status = "owner_rejected";
  await env.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(released), JSON.stringify(before));
  assert.equal((await call(env, path + "/data", {headers})).status, 409);
});

test("unknown listing kinds and private jobs cannot create a Final release", async () => {
  for (const alter of [
    job => { job.public.listing_kind = "unknown"; },
    job => { delete job.public.listing_kind; },
    job => { job.public.world = "private"; },
  ]) {
    const env = await fixture({listingKind: "job"}), jobKey = `${ROOT}/jobs/${JOB}.json`;
    const job = await read(env, jobKey); alter(job);
    await env.PUBLIC_ACCESS_EVIDENCE.put(jobKey, JSON.stringify(job));
    assert.equal((await finalize(env)).status, 409);
    assert.equal(env.calls.length, 0);
    assert.equal(await env.PUBLIC_ACCESS_EVIDENCE.get(prefillKey), null);
  }
});

test("unverified LINE aliases remain an explicit owner follow-up without a false sent receipt", async () => {
  const env = await fixture({contactUnverified: true});
  const response = await finalize(env), result = await response.json();
  assert.equal(response.status, 200); assert.equal(result.manual_followup_count, 1); assert.equal(result.delivery_complete, true);
  assert.equal(env.notices.size, 0);
  const owner = await call(env, `/public/api/jobs/internal/jobs/${JOB}/candidates`, {headers: {"x-internal-token": "owner-test-token"}});
  assert.equal((await owner.json()).candidates.find(x => x.application_ref === released.application_ref).curated_application.delivery, "contact_unverified");
});

test("a person selected through another authoritative source application is never released or admitted as unchosen", async () => {
  const env = await fixture();
  for (const ref of [selected, released]) {
    const row = await read(env, sourceKey(ref));
    row.identity = {identity_class: "VERIFIED_LINE_MODEL", verified_model_record_id: "rec12345678901234"};
    await env.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(ref), JSON.stringify(row));
  }
  const response = await finalize(env), result = await response.json();
  assert.equal(response.status, 200); assert.equal(result.delivery_complete, true); assert.equal(result.released_count, 0);
  assert.equal(env.calls.length, 0); assert.equal(env.notices.size, 0);
  assert.equal(await env.PUBLIC_ACCESS_EVIDENCE.get(prefillKey), null);
});

test("terminal notification failure becomes visible owner follow-up instead of retrying forever", async () => {
  const env = await fixture(), adapter = env.MODEL_AUTH.fetch;
  env.MODEL_AUTH.fetch = async request => {
    const input = await request.clone().json();
    if (input.action === "notify_release") return Response.json({ok: true, delivery: "manual_review", manual_followup_required: true});
    return adapter(request);
  };
  const response = await finalize(env), result = await response.json();
  assert.equal(response.status, 200); assert.equal(result.delivery_complete, true); assert.equal(result.manual_followup_count, 1);
  const owner = await call(env, `/public/api/jobs/internal/jobs/${JOB}/candidates`, {headers: {"x-internal-token": "owner-test-token"}});
  assert.equal((await owner.json()).candidates.find(x => x.application_ref === released.application_ref).curated_application.delivery, "manual_review");
});

test("public calls, forged Final scopes, direct-contact and withdrawn consent cannot admit or release a candidate", async () => {
  const env = await fixture();
  assert.equal(await finalize(env, env.proof, {internal: false}), null);
  assert.equal((await finalize(env, env.proof, {headers: {}})).status, 403);
  const changed = structuredClone(env.proof); changed.released = [selected]; changed.selected = [released];
  assert.equal((await finalize(env, changed)).status, 409);
  assert.equal(await env.PUBLIC_ACCESS_EVIDENCE.get(prefillKey), null);
  for (const alteration of [{application_kind: "direct_contact"}, {workflow_status: "owner_rejected"}, {applicant: {nickname: "X", share_profile_consent: false}}]) {
    const isolated = await fixture({listingKind: "job"}), row = await read(isolated, sourceKey(released));
    await isolated.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(released), JSON.stringify({...row, ...alteration}));
    assert.equal((await finalize(isolated)).status, 409);
    assert.equal(isolated.calls.length, 0);
  }
});

test("continuation has no PII in HTML, requires its exact signed link and never submits merely on open", async () => {
  const env = await fixture(); await finalize(env);
  const {path, headers} = await invitation(env), initialCalls = env.calls.length;
  const page = await call(env, path), html = await page.text();
  assert.equal(page.status, 200); assert.match(html, /MY - MODEL · คืนคิว/);
  assert.doesNotMatch(html, /Existing applicant|private-alias/);
  assert.equal((await call(env, path + "/data")).status, 401);
  assert.equal((await call(env, path.replace(transferId, "jbc_" + "f".repeat(32)) + "/data", {headers})).status, 401);
  const data = await (await call(env, path + "/data", {headers})).json();
  assert.equal(data.profile.nickname, "Existing applicant"); assert.equal(data.profile.work_scope, "งานอีเวนต์");
  assert.equal(data.model_id, "mdl_pub_app_jb_" + "c".repeat(32));
  assert.deepEqual(Object.keys(data.job).sort(), ["area","compensation","date","duration","time","title"]);
  assert.equal(data.completion.future_matching_consent, null); assert.equal(data.completion.state, "pending");
  assert.equal(env.calls.length, initialCalls);
  assert.doesNotMatch(JSON.stringify(data), /photos\/.+|source_candidates|clientId|tokenHash|verified_model_record_id|private-media/);
});

test("compiled continuation consumes its link, reads the original profile and records only the explicit consent choice", async t => {
  for (const consent of [false,true]) await t.test(String(consent), async t => {
  const built = await build({entryPoints: [fileURLToPath(new URL("../src/job-board-curated-continuation.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false});
  const code = built.outputFiles[0].text;
  assert.match(code, /\b__name\(/, "execute compiled keepNames output, not just source rendering");
  const compiled = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  const env = await fixture(); await finalize(env);
  const {prefill, path} = await invitation(env), errors = [], requests = [], console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error.detail?.message || error.message));
  const html = '<!doctype html><html><head>' + compiled.curatedContinuationBootstrap(transferId) + '</head><body>' + compiled.curatedContinuationMarkup(transferId) + '</body></html>';
  const dom = new JSDOM(html, {url: prefill.continuation.url, runScripts: "dangerously", virtualConsole: console,
    beforeParse(window) {
      Object.defineProperty(window, "crypto", {value: globalThis.crypto});
      window.AbortController = AbortController;
      window.fetch = async (url, options = {}) => {
        assert.equal(window.location.hash, "", "consume the bearer before the first request");
        const body = options.body ? JSON.parse(options.body) : undefined;
        requests.push({url, method: options.method || "GET", body});
        return call(env, url, {method: options.method || "GET", headers: options.headers || {}, body});
      };
    },
  });
  t.after(() => dom.window.close());
  const doc = dom.window.document, form = doc.querySelector("[data-continuation-form]"), body = doc.querySelector("[data-continuation-body]");
  for (let i = 0; i < 100 && body.hidden; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(body.hidden, false, JSON.stringify(errors));
  assert.deepEqual(errors, []);
  assert.equal(dom.window.__name, undefined);
  assert.equal(form.querySelectorAll('input,textarea').length, 1);
  assert.equal(form.querySelector('input').type, 'checkbox');
  assert.equal(form.querySelector('input').checked, true);
  assert.equal(doc.querySelector('.my-brand').textContent,'MY - MODEL');
  assert.equal(doc.querySelector('.my-job').hidden,false);
  assert.equal(form.querySelectorAll('button').length, 1);
  assert.equal(form.querySelector('button').textContent, 'รับทราบ');
  assert.doesNotMatch(doc.body.textContent, /Existing applicant/);
  assert.deepEqual(requests.map(request => [request.url, request.method]), [[path + "/data", "GET"]]);
  assert.equal(env.completions.size, 0, "opening the page never grants future matching consent");
  if (!consent) form.querySelector('input').click();
  form.querySelector('[data-continuation-ack]').click();
  for (let i = 0; i < 100 && !form.hidden; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(form.hidden, true);
  assert.equal(env.completions.size, 1);
  assert.equal(requests.filter(request => request.method === "POST").length, 1);
  assert.equal(requests.find(request => request.method === "POST").body.future_matching_consent, consent);
  assert.deepEqual(requests.find(request => request.method === "POST").body.extras, {});
  assert.deepEqual([...env.completions.values()][0].extras, {});
  assert.match(doc.querySelector("[data-continuation-status]").textContent, consent ? /ได้รับความยินยอม/ : /ยังไม่ได้ให้ความยินยอม/);
  assert.deepEqual(errors, []);
  });
});

test("completion explicitly asks for future work, permits declining, rejects authority fields, and recovers a lost acknowledgement", async () => {
  for (const consent of [true, false]) {
    const env = await fixture(); await finalize(env); const {path, headers} = await invitation(env);
    const body = {operation_id: "fixture-operation-123456", future_matching_consent: consent,
      extras: {occupation: "นักแสดง", work_scope: "งานอีเวนต์", available_at: "2026-12-18T18:00", note: "สะดวกคุยหลัง 18:00"}};
    assert.equal((await call(env, path + "/complete", {method: "POST", headers, body: {...body, model_id: "spoofed"}})).status, 400);
    assert.equal(env.completions.size, 0);
    env.failCompleteResponse = true;
    assert.equal((await call(env, path + "/complete", {method: "POST", headers, body})).status, 500);
    const retry = await call(env, path + "/complete", {method: "POST", headers, body});
    assert.equal(retry.status, 200, await retry.clone().text());
    assert.equal((await retry.json()).completion.state, consent ? "completed" : "declined");
    const duplicate = await call(env, path + "/complete", {method: "POST", headers, body});
    assert.equal((await duplicate.json()).duplicate, true); assert.equal(env.completions.size, 1);
    assert.equal((await call(env, path + "/complete", {method: "POST", headers, body: {...body, future_matching_consent: !consent}})).status, 409);
    const data = await (await call(env, path + "/data", {headers})).json();
    assert.equal(data.completion.future_matching_consent, consent);
  }
});

test("source revocation or expired invitation closes previously issued continuation without exposing profile data", async () => {
  const env = await fixture(); await finalize(env); const {path, headers, prefill} = await invitation(env);
  const row = await read(env, sourceKey(released)); row.applicant.share_profile_consent = false;
  await env.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(released), JSON.stringify(row));
  assert.equal((await call(env, path + "/data", {headers})).status, 409);
  row.applicant.share_profile_consent = true; await env.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(released), JSON.stringify(row));
  prefill.continuation.expires_at = "2000-01-01T00:00:00Z";
  await env.PUBLIC_ACCESS_EVIDENCE.put(prefillKey, JSON.stringify(prefill));
  assert.equal((await call(env, path + "/data", {headers})).status, 410);
});

test("completion of the job does not block its previously committed Final outbox or Model consent-only acknowledgement", async () => {
  const env = await fixture({listingKind: "job"});
  env.failPrepare = true;
  assert.equal((await finalize(env)).status, 202);
  await env.PUBLIC_ACCESS_EVIDENCE.put(`${ROOT}/owner-review/${JOB}.json`, JSON.stringify({
    schema: "mmd_job_board_owner_review_v1", job_id: JOB, kind: "real", completion: "completed", revision: "fixture"
  }));
  const check = await call(env, "/__internal/job-board/curated-source-check", {
    method: "POST", internal: true, headers: {"x-mmd-service-caller": "partner-shortlist-worker"},
    body: {audience: "public", source_job_id: JOB, candidates: env.proof.source_candidates}
  });
  assert.equal(check.status, 410);
  env.failPrepare = false;
  assert.equal((await finalize(env)).status, 200);
  const {path, headers} = await invitation(env);
  const ack = {operation_id: "fixture-ack-only-123456", future_matching_consent: true, extras: {}};
  assert.equal((await call(env,path+"/data",{headers})).status,200);
  const result = await call(env,path+"/complete",{method:"POST",headers,body:ack});
  assert.equal(result.status,200,await result.clone().text());
  assert.equal((await result.json()).completion.state,"completed");
  assert.deepEqual([...env.completions.values()][0].extras,{});
  assert.equal((await read(env,sourceKey(released))).applicant.work_scope,"งานอีเวนต์");
  assert.equal(env.notices.size,1);
});

test("new Job Board Final emits selected and released notification events without creating jobs or admitting selected people", async () => {
  const env = await fixture();
  const original = env.MODEL_AUTH.fetch, events = [];
  env.proof.notify_status = true;
  env.MODEL_AUTH.fetch = async request => {
    const input = await request.clone().json();
    if (input.action !== "notify_status") return original(request);
    events.push(input);
    const auth = await call(env,"/__internal/job-board/curated-status-authority",{method:"POST",internal:true,headers:{"x-mmd-service-caller":"admin-worker"},body:{event_id:input.finalization_id,transfer_id:input.transfer_id}});
    assert.equal(auth.status,200,await auth.clone().text());
    const data=await auth.json();
    assert.equal(data.event_id,FINAL);
    assert.ok(["selected","released"].includes(data.kind));
    assert.equal(data.model_record_id,null);
    return Response.json({ok:true,delivery:"manual_review",manual_followup_required:true,telegram_status:"sent",line_status:"contact_unverified"});
  };
  const response = await finalize(env);
  assert.equal(response.status,200,await response.clone().text());
  assert.equal(events.length,2);
  assert.equal((await response.json()).manual_followup_count,2,"count each person once across LINE and Telegram");
  assert.equal((await finalize(env)).status,200);
  assert.equal(events.length,2,"status receipts dedup retry");
  const owner=await call(env,`/public/api/jobs/internal/jobs/${JOB}/candidates`,{headers:{"x-internal-token":"owner-test-token"}});
  const rows=(await owner.json()).candidates;
  assert.equal(rows.find(x=>x.application_ref===selected.application_ref).curated_job_status.kind,"selected");
  assert.equal(rows.find(x=>x.application_ref===released.application_ref).curated_job_status.kind,"released");
  assert.equal(rows.find(x=>x.application_ref===selected.application_ref).curated_application,undefined);
});

for (const choice of [true,false]) test("TBC stores signed availability "+choice+" for a verified Telegram applicant until superseded", async () => {
  const env=await fixture();
  const event="c".repeat(32), presentation=env.proof.presentation_id, actor="d".repeat(64), telegram="123456789";
  const transfer="jbc_"+hash(JOB+":"+selected.application_ref).slice(0,32);
  await env.PUBLIC_ACCESS_EVIDENCE.put(`${ROOT}/telegram-contacts/${JOB}/${selected.application_ref}.json`,JSON.stringify({
    schema:"mmd_job_board_telegram_contact_v1",verified:true,notification_scope:"job_result",...selected,actor_hash:actor,
    telegram_user_id:telegram,verification:"telegram_bot_private_start",verified_at:new Date().toISOString()}));
  await env.PUBLIC_ACCESS_EVIDENCE.put(`${ROOT}/dedupe/${JOB}/${actor}.json`,JSON.stringify({application_ref:selected.application_ref}));
  const queue={presentation_id:presentation,event_id:event,expires_at:new Date(Date.now()+600000).toISOString(),source_candidates:[env.proof.source_candidates[0]]};
  let expired=false, link, calls=0;
  const original=env.PARTNER_SHORTLIST.fetch;
  env.PARTNER_SHORTLIST.fetch=async request=>request.url.endsWith("/queue-proof")?
    expired?Response.json({ok:false,error:"queue_notice_expired"},{status:410}):Response.json({ok:true,queue}):original(request);
  env.MODEL_AUTH.fetch=async request=>{
    const input=await request.json(); calls++;
    assert.equal(input.transfer_id,transfer);
    const data=await (await call(env,"/__internal/job-board/curated-status-authority",{method:"POST",internal:true,headers:{"x-mmd-service-caller":"admin-worker"},body:{event_id:event,transfer_id:transfer}})).json();
    assert.equal(data.telegram.id,telegram);
    assert.equal(data.kind,"tbc");
    link=new URL(data.url);
    return Response.json({ok:true,delivery:"sent",model_telegram_status:"sent",telegram_status:"sent"});
  };
  const notice=()=>call(env,"/__internal/job-board/curated-queue-notice",{method:"POST",internal:true,headers:{"x-mmd-service-caller":"partner-shortlist-worker"},body:queue});
  assert.equal((await notice()).status,200);
  const page = await call(env, link.pathname), html = await page.text();
  assert.equal(page.status,200);assert.ok(html.includes("ว่างและสะดวกรับงาน"));
  assert.ok(html.includes("MY - MODEL"));
  for (const key of ["date","time","duration","area","compensation"]) assert.ok(html.includes('data-field="'+key+'"'));
  assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]));
  assert.ok(!html.includes(telegram));assert.ok(!html.includes(link.hash));
  const path=link.pathname+"/response", headers={authorization:"Bearer "+new URLSearchParams(link.hash.slice(1)).get("t")};
  assert.equal((await call(env,path)).status,401);
  assert.equal((await call(env,path,{headers})).status,200);
  assert.equal((await notice()).status,200); assert.equal(calls,1);
  const response=await call(env,path,{method:"POST",headers,body:{available:choice}});
  assert.equal(response.status,200,await response.clone().text());
  assert.deepEqual((await response.json()).availability,{available:choice});
  assert.equal((await call(env,path,{method:"POST",headers,body:{available:!choice}})).status,409);
  const owner=await call(env,`/public/api/jobs/internal/jobs/${JOB}/candidates`,{headers:{"x-internal-token":"owner-test-token"}});
  const info=(await owner.json()).candidates.find(x=>x.application_ref===selected.application_ref).curated_job_status;
  assert.equal(info.available,choice); assert.equal(info.kind,"tbc");
  assert.equal(JSON.stringify(info).includes(link.hash),false);
  expired=true;
  assert.equal((await call(env,path,{headers})).status,410);
});

test("owner can repeat only the latest final to a newly verified personal Telegram without changing automatic delivery",async()=>{
  const env=await fixture({contactUnverified:true});
  env.proof.notify_status=true;
  const original=env.MODEL_AUTH.fetch;
  env.MODEL_AUTH.fetch=async request=>(await request.clone().json()).action==="notify_status" ?
    Response.json({ok:true,delivery:"manual_review",manual_followup_required:true}):original(request);
  assert.equal((await finalize(env)).status,200);
  const authority=body=>call(env,"/__internal/job-board/curated-status-authority",{method:"POST",internal:true,headers:{"x-mmd-service-caller":"admin-worker"},body});
  const body={action:"resend_final",kind:"selected",event_id:FINAL,...selected};
  assert.equal((await authority(body)).status,409);
  const actor="d".repeat(64), telegram="123456789";
  const bind=async(ref,key)=>{
    await env.PUBLIC_ACCESS_EVIDENCE.put(ROOT+"/telegram-contacts/"+JOB+"/"+ref.application_ref+".json",JSON.stringify({
      schema:"mmd_job_board_telegram_contact_v1",verified:true,notification_scope:"job_result",...ref,actor_hash:key,
      telegram_user_id:telegram,verification:"telegram_bot_private_start",verified_at:new Date().toISOString()}));
    await env.PUBLIC_ACCESS_EVIDENCE.put(ROOT+"/dedupe/"+JOB+"/"+key+".json",JSON.stringify({application_ref:ref.application_ref}));
  };
  await bind(selected,actor);
  assert.equal((await authority({...body,event_id:"f".repeat(32)})).status,409);
  assert.equal((await authority({...body,kind:"released"})).status,409);
  const ok=await authority(body);
  assert.equal(ok.status,200,await ok.clone().text());
  assert.equal((await ok.json()).telegram.id,telegram);
  const transfer_id="jbc_"+hash(JOB+":"+selected.application_ref).slice(0,32);
  assert.equal((await authority({event_id:FINAL,transfer_id})).status,409);
  await bind(released,"e".repeat(64));
  assert.equal((await authority({...body,...released,kind:"released"})).status,409);
});

test("Job Board Vol. 2 validates all 24 sources and releases only the unselected applications", async () => {
  const env = await fixture({listingKind:"job"});
  const transfers = new Set();
  env.MODEL_AUTH = {fetch: async request => {
    const {transfer_id, finalization_id, action} = await request.json();
    assert.equal(finalization_id, FINAL);
    assert.ok(transfers.has(transfer_id));
    if (action === "notify_release") env.notices.add(transfer_id);
    else assert.equal(action,"prepare");
    return Response.json({ok:true, delivery:"sent",application_id:"pma_jb_"+"c".repeat(32),model_id:"mdl_pub_app_jb_"+"c".repeat(32),model_record_id:"rec12345678901234",admission_round:"R2",reused:false});
  }};
  const template = await read(env,sourceKey(released));
  for (let i=2; i<24; i++) {
    const ref = {job_id:JOB, application_ref:"APP-VOLUME-"+i};
    const row = {...template,...ref,applicant:{...template.applicant,line_id:"fixture-person-"+i}};
    await env.PUBLIC_ACCESS_EVIDENCE.put(sourceKey(ref),JSON.stringify(row));
    env.proof[i===23?"selected":"released"].push(ref);
    env.proof.source_candidates.push({...ref,photos:env.proof.source_candidates[0].photos});
  }
  for (const ref of env.proof.released) transfers.add("jbc_"+hash(JOB+":"+ref.application_ref).slice(0,32));
  const response = await finalize(env);
  assert.equal(response.status,200,await response.clone().text());
  assert.equal((await response.json()).released_count,22);
  assert.equal(env.notices.size,22);
});
