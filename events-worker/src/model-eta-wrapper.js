import { JOB_BOARD_MODEL_LINE_PATH, handleJobBoardModelLine } from "./job-board-model-line.js";
import baseWorker from "./index.js";
import {drainAftercareOwner} from './owner-aftercare-notification.js';
import { runModelReconfirmSweep, runShortNoticeModelReconfirm, sendModelNewJobNotification } from "../../admin-worker/src/model-reconfirm-runtime.js";
import {normalizeWrongLocation} from '../../shared/model-meeting-details.mjs';
import {agreedMeetingLocation, assertTravelModel, readTravelSession, travelBinding, travelState, ETA_AUTHORITY_HEADER} from '../../shared/model-travel-store.mjs';
import {getAllowedModelSessionActions} from '../../admin-worker/src/modelSessionContractV1.js';
import {
  handleCustomerAftercare,
  isCustomerAftercareRequest,
} from "./customer-aftercare-v2.js";

const ETA_PATH = "/__internal/model/session/eta";
const MODEL_AVAILABILITY_REMINDER_PATH = "/__internal/model/availability-reminder";
const MODEL_AVAILABILITY_REMINDER_PREFLIGHT_PATH = "/__internal/model/availability-reminder/preflight";
const MODEL_NEW_JOB_NOTIFICATION_PATH = "/__internal/model/session/new-job-notification";
const MODEL_LINE_IDENTITY_RECOVERY_PREFLIGHT_PATH = "/__internal/model/line-identity/recovery-preflight";
const LINE_PROFILE_BASE_URL = "https://api.line.me/v2/bot/profile";
const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";
const AIRTABLE_API = "https://api.airtable.com/v0";
const ETA_PATCH_TIMEOUT_MS = 5000;
const ETA_READBACK_TIMEOUT_MS = 3000;

const coordinated = Symbol('eta-intent-coordinator');
// The prototype store needs the env flag and the LOCAL_ETA_HISTORY service binding that only the test harness provides.
// One without the other is a half configuration: refuse instead of choosing a store.
export function etaAuthority(env) {
  const flag = env?.ETA_LOCAL_AUTHORITY === 'prototype', bound = typeof env?.LOCAL_ETA_HISTORY?.fetch === 'function';
  return flag && bound ? 'prototype' : !flag && !bound ? 'airtable' : 'misconfigured';
}
const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const method = request.method.toUpperCase();

    if (isCustomerAftercareRequest(path, method)) {
      return handleCustomerAftercare(request, env);
    }

    if (path === MODEL_AVAILABILITY_REMINDER_PREFLIGHT_PATH) {
      return handleModelAvailabilityReminderPreflight(request, env);
    }

    if (path === MODEL_LINE_IDENTITY_RECOVERY_PREFLIGHT_PATH) {
      return handleModelLineIdentityRecoveryPreflight(request, env);
    }

    if (path === MODEL_AVAILABILITY_REMINDER_PATH) {
      return handleModelAvailabilityReminder(request, env);
    }

    if (path === JOB_BOARD_MODEL_LINE_PATH) {
      return handleJobBoardModelLine(request, env, requireAdminServiceAuth);
    }

    if (path === MODEL_NEW_JOB_NOTIFICATION_PATH) {
      return handleModelNewJobNotification(request, env);
    }

    const authorityRead = path === ETA_PATH+'/current';
    if (path !== ETA_PATH && !authorityRead) return baseWorker.fetch(request, env, ctx);
    if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

    const auth = requireAdminServiceAuth(request, env);
    if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

    const authority = etaAuthority(env);
    if (authority === 'misconfigured') return json({ ok: false, error: 'eta_authority_misconfigured' }, 503);
    if ((request.headers.get(ETA_AUTHORITY_HEADER) || 'airtable') !== authority) return json({ ok: false, error: 'eta_authority_mismatch' }, 409);
    if (authorityRead && authority !== 'prototype') return json({ ok: false, error: 'eta_authority_mismatch' }, 409);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_json" }, 400);

    const sessionId = clean(body.session_id);
    const etaMinutes = normalizeEtaMinutes(body.eta_minutes);
    if (!sessionId) return json({ ok: false, error: "session_id_required" }, 400);
    if (authorityRead) return env.ETA_INTENTS.get(env.ETA_INTENTS.idFromName(sessionId)).fetch(new Request(request.url,{method:'POST',body:JSON.stringify(body)}));
    if (!etaMinutes) return json({ ok: false, error: "eta_minutes_invalid", min: 1, max: 240 }, 400);
    const attempt = env[coordinated];
    if(!attempt){
      if(Object.hasOwn(body,'location_report')){
        try{body.location_report=normalizeWrongLocation(body.location_report);}catch(error){return json({ok:false,error:error.code||'location_report_invalid'},400);}
        try{
          const record=await readTravelSession(env,sessionId);assertTravelModel(record,body.model_record_id,true);
          if(!agreedMeetingLocation(env,record)||agreedMeetingLocation(env,record)!==body.agreed_location)return json({ok:false,error:'location_report_context_changed'},409);
        }catch(error){return json({ok:false,error:error.code||'location_report_unavailable'},error.status||503);}
        body.intent_key=body.location_report.report_id;
      }
      if(!/^[a-zA-Z0-9_-]{16,80}$/.test(body.intent_key||''))return json({ok:false,error:'eta_intent_required'},400);
      if(!env.ETA_INTENTS)return json({ok:false,error:'eta_coordinator_unavailable'},503);
      return env.ETA_INTENTS.get(env.ETA_INTENTS.idFromName(sessionId)).fetch(new Request(request.url,{method:'POST',headers:request.headers,body:JSON.stringify(body)}));
    }

    let locationReport=null,locationBinding='';
    if (Object.hasOwn(body,'location_report')) {
      try {
        locationReport=normalizeWrongLocation(body.location_report);
        if (locationReport.eta_minutes!==etaMinutes) return json({ok:false,error:'eta_minutes_invalid'},400);
        const session=await readTravelSession(env,sessionId);
        assertTravelModel(session,body.model_record_id,true);
        if (!agreedMeetingLocation(env,session) || agreedMeetingLocation(env,session)!==body.agreed_location) return json({ok:false,error:'location_report_context_changed'},409);
        locationBinding=await travelBinding(session);
      } catch(error) {return json({ok:false,error:error.code || 'location_report_unavailable'},error.status || 503);}
    }

    const job = attempt.job;
    const existingEvents = attempt.events;
    const last = latestEtaTimestamp(existingEvents);
    let updatedAt = new Date(Math.max(Date.now(), Number.isFinite(Date.parse(last)) ? Date.parse(last) + 1 : 0)).toISOString();
    let replay=null;
    if (locationReport) {
      const raw=job.fields?.events_json;
      if (typeof raw === 'string' && raw.length > 64000) return json({ok:false,error:'eta_history_unavailable'},503);
      replay=existingEvents.findLast(event=>event.location_issue?.report_id===locationReport.report_id);
      if (replay) {
        const prior=replay.location_issue;
        if (prior.binding!==locationBinding || prior.current_place!==locationReport.current_place || prior.transport_mode!==locationReport.transport_mode || prior.agreed_location!==body.agreed_location || replay.eta_minutes!==etaMinutes) return json({ok:false,error:'location_report_conflict'},409);
        updatedAt=replay.ts;
      }
      try {
        const fresh=await readTravelSession(env,sessionId);assertTravelModel(fresh,body.model_record_id,true);
        if (await travelBinding(fresh)!==locationBinding || agreedMeetingLocation(env,fresh)!==body.agreed_location) return json({ok:false,error:'location_report_context_changed'},409);
      } catch(error) {return json({ok:false,error:error.code || 'location_report_unavailable'},error.status || 503);}
    }
    const event = {
      ts: updatedAt,
      event: "eta_update",
      by: "model",
      eta_minutes: etaMinutes,
      source: "mmd_model_dashboard",
      ...(body.intent_key?{intent_key:body.intent_key}:{}),
      ...(locationReport?{location_issue:{...locationReport,binding:locationBinding,agreed_location:body.agreed_location}}:{}),
    };
    const nextEvents = appendEtaEvent(existingEvents, event);
    if (attempt.commitEvent) return attempt.commitEvent(event);

    const patched = replay?{ok:true,record:job}:await patchJob(env, job.id, {
      events_json: JSON.stringify(nextEvents),
      last_update_at: updatedAt,
    }, attempt);
    if (!patched.ok) return json({ ok: false, error: patched.error }, patched.status);

    return json({
      ok: true,
      owner: "events-worker",
      session_id: sessionId,
      job_id: clean(patched.record.fields?.job_id || job.fields?.job_id),
      eta_minutes: etaMinutes,
      eta_updated_at: updatedAt,
      eta_arrival_at: new Date(Date.parse(updatedAt) + etaMinutes * 60000).toISOString(),
      server_now: new Date().toISOString(),
      ...(locationReport?{idempotent:Boolean(replay)}:{}),
    }, 200);
  },

  // Only the short-notice lookup runs each minute. Other scheduled work
  // retains its existing 15-minute cadence.
  async scheduled(controller, env, ctx) {
    const scheduledAt = Number(controller?.scheduledTime || Date.now());
    const shortNoticeJob = runShortNoticeModelReconfirm(env).then(result => {
      if (!result.ok || result.review_required) console.warn(JSON.stringify({
        event: "model_short_notice_reconfirm_review", errors: result.errors, reviews: result.reviews || [],
      }));
      return result;
    });
    if (new Date(scheduledAt).getUTCMinutes() % 15 !== 0) {
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(shortNoticeJob);
      else await shortNoticeJob;
      return;
    }
    const reconfirmJob = runModelReconfirmSweep(env, { now: scheduledAt }).then(result => {
      if (result.review_required) console.warn(JSON.stringify({ event: "model_reconfirm_data_review", reviews: result.reviews || [], review_required: result.review_required }));
      return result;
    });
    const legacyJob = typeof baseWorker.scheduled === "function"
      ? baseWorker.scheduled(controller, env, ctx)
      : Promise.resolve();
    // The legacy automatic compcard rotation is retired. Keep the shared
    // clock for reconfirmation, legacy events and aftercare.
    const job = Promise.allSettled([shortNoticeJob, reconfirmJob, legacyJob, drainAftercareOwner(env, scheduledAt)]);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job);
    else await job;
  },
};
export default worker;

// Durable per-job serialization; unresolved external writes block newer intents.
export class EtaIntentCoordinator {
  constructor(state,env){this.state=state;this.env=env;}
  async fetch(request){
    return this.state.blockConcurrencyWhile(async()=>{
      const body=await request.clone().json(),key='intent:'+body.intent_key;
      try {
        const session=await readTravelSession(this.env,body.session_id);
        if(etaAuthority(this.env)==='prototype' && new URL(request.url).pathname===ETA_PATH+'/current'){
          assertTravelModel(session,body.model_record_id);
          const latest=await this.state.storage.get('prototype:latest');
          return json({authority:'prototype',events:latest && latest.binding===await travelBinding(session)?[latest.event]:[]});
        }
        assertTravelModel(session,body.model_record_id,true);
        const action=body.location_report?'report_wrong_location':'send_eta';
        if(!getAllowedModelSessionActions(travelState(session)).includes(action))
          return json({ok:false,error:'invalid_transition'},409);
      }catch(error){return json({ok:false,error:error.code||'eta_session_unavailable'},error.status||503);}
      const storage = this.state.storage;
      const fingerprint = JSON.stringify([body.session_id,body.model_record_id,body.eta_minutes,body.expected_eta_updated_at??null,body.location_report??null,body.agreed_location??null]);
      if(etaAuthority(this.env)==='prototype'){
        return this.localAuthority(request,body,key,fingerprint);
      }
      let prior = await storage.get(key);
      if (prior && prior.fingerprint !== fingerprint) return json({ok:false,error:'eta_intent_conflict'},409);
      if (prior?.result) return this.replay(prior, body);

      const pending = await storage.get('pending');
      if (pending) {
        // Recover the blocked intent even if this request is for a different ETA.
        const outcome = await this.reconcile(body.session_id, pending);
        if (outcome) return outcome;
        prior = await storage.get(key);
        if (prior?.result) return this.replay(prior, body);
      }
      if (prior) return json({ok:false,error:'eta_write_uncertain'},409);

      const job=await findJobBySessionId(this.env,body.session_id);
      if(!job.ok)return json({ok:false,error:job.error},job.status);
      const events = parseEtaHistory(job.record.fields?.events_json, true);
      if (!events) return json({ok:false,error:'eta_history_unavailable'},503);
      if ((body.expected_eta_updated_at??null) !== latestEtaTimestamp(events)) return json({ok:false,error:'eta_context_changed'},409);

      await storage.put({[key]:{fingerprint,jobId:job.record.id},pending:body.intent_key});
      const attempt = { job:job.record, events, started:false, rejected:false };
      let response;
      try {
        response = await worker.fetch(request,{...this.env,[coordinated]:attempt},{});
        if (response.ok) {
          const result = await response.clone().json();
          await this.saveReceipt(key, fingerprint, result, response.status);
          return response;
        }
      } catch {
        response = json({ok:false,error:'eta_write_uncertain'},503);
      }

      if (!attempt.started || attempt.rejected) {
        await storage.delete(['pending', key]);
        return response;
      }

      // A timed-out PATCH may already have committed. Read back the original
      // intent once, with no retry of the write or release on an empty read.
      try {
        const hold = await this.reconcile(body.session_id, body.intent_key);
        if (hold) return response;
        const receipt = await storage.get(key);
        return receipt?.result ? this.replay(receipt, body) : response;
      } catch {
        return response;
      }
    });
  }

  replay(prior, body) {
    return json(body.location_report ? {...prior.result,idempotent:true} : prior.result, prior.status);
  }

  async localAuthority(request,body,key,fingerprint) {
    const storage=this.state.storage;
    const binding=await travelBinding(await readTravelSession(this.env,body.session_id));
    const receiptKey='prototype:'+key;
    const prior=await storage.get(receiptKey);
    if(prior){
      if(prior.binding!==binding || prior.fingerprint!==fingerprint)return json({ok:false,error:'eta_intent_conflict'},409);
      if(['immutable-v1','observe-v1'].includes(prior.historyProtocol) && await storage.get(receiptKey+':projection')!=='accepted')
        await this.projectLocalHistory(receiptKey,prior.fields,true,prior.historyProtocol);
      return this.replay(prior,body);
    }
    const job=await findJobBySessionId(this.env,body.session_id);
    if(!job.ok)return json({ok:false,error:job.error},job.status);
    const latest=await storage.get('prototype:latest');
    const events=latest?.binding===binding?[latest.event]:[];
    if((body.expected_eta_updated_at??null)!==latestEtaTimestamp(events))return json({ok:false,error:'eta_context_changed'},409);
    const commitEvent=async event=>{
      const result={ok:true,owner:'events-worker',session_id:body.session_id,job_id:job.record.fields.job_id,
        eta_minutes:event.eta_minutes,eta_updated_at:event.ts,server_now:event.ts,
        eta_arrival_at:new Date(Date.parse(event.ts)+event.eta_minutes*60000).toISOString()};
      const fields={session_id:body.session_id,job_id:result.job_id,intent_key:body.intent_key,event_json:JSON.stringify(event)};
      const historyProtocol=this.env.LOCAL_HISTORY_PROTOCOL==='immutable-v1'?'immutable-v1':'observe-v1';
      await storage.put({[receiptKey]:{binding,fingerprint,result,status:200,fields,historyProtocol},'prototype:latest':{binding,event}});
      await this.projectLocalHistory(receiptKey,fields,false,historyProtocol);
      return json(result);
    };
    return worker.fetch(request,{...this.env,[coordinated]:{job:job.record,events,commitEvent}},{});
  }

  async projectLocalHistory(receiptKey,fields,recovery,protocol){
    const sink=this.env.LOCAL_ETA_HISTORY;
    if(!sink)return;
    const url='https://history.invalid/EtaEvents/'+[fields.session_id,fields.intent_key].map(encodeURIComponent).join('/');
    const matches=row=>Object.keys(fields).every(k=>row?.fields?.[k]===fields[k]);
    let accepted=false;
    try{
      if(protocol==='observe-v1'){
        // An empty read does not cancel an earlier PATCH. Recovery never writes to this sink.
        const response=recovery?await sink.fetch(url):await sink.fetch(url,{method:'PATCH',
          headers:{'content-type':'application/json'},body:JSON.stringify({fields})});
        if(!response.ok)return;
        const data=await response.json();
        accepted=!data.offset && Array.isArray(data.records) && data.records.length===1 && matches(data.records[0]);
      }else if(this.env.LOCAL_HISTORY_PROTOCOL==='immutable-v1'){
        if(recovery){
          const read=await sink.fetch(url);
          if(read.status===200)accepted=matches(await read.json());
          if(read.status!==404 && !accepted)return;
        }
        if(!accepted){
          const saved=await sink.fetch(url,{method:'PUT',headers:{'if-none-match':'*','content-type':'application/json'},body:JSON.stringify({fields})});
          accepted=saved.status===201 && matches(await saved.json());
        }
      }
    }catch{return;}
    if(accepted)await this.state.storage.put(receiptKey+':projection','accepted');
  }

  async saveReceipt(key, fingerprint, result, status) {
    await this.state.storage.transaction(async txn => {
      await txn.put(key, {fingerprint,result,status});
      await txn.delete('pending');
    });
  }

  async reconcile(sessionId, pending) {
    const unavailable = () => json({ok:false,error:'eta_reconcile_unavailable'},503);
    const uncertain = () => json({ok:false,error:'eta_write_uncertain'},409);
    const storage = this.state.storage, key = 'intent:' + pending;
    const prior = await storage.get(key);
    if (!prior) return uncertain();
    if (prior.result) {
      await storage.delete('pending');
      return;
    }

    let job, events, intent;
    try {
      intent = JSON.parse(prior.fingerprint);
      if (!Array.isArray(intent) || intent[0] !== sessionId) return uncertain();
      const lookup = await findJobBySessionId(this.env, sessionId, AbortSignal.timeout(ETA_READBACK_TIMEOUT_MS));
      if (!lookup.ok) return unavailable();
      job = lookup.record;
      if (prior.jobId && job.id !== prior.jobId) return uncertain();
      events = parseEtaHistory(job.fields?.events_json);
      if (!events) return unavailable();
    } catch { return unavailable(); }

    const [, , etaMinutes, , report, agreedLocation] = intent;
    const matches = events.filter(e => e.intent_key === pending);
    if (!matches.length) {
      // Airtable can still commit an in-flight PATCH after this read.
      return uncertain();
    }
    const [event] = matches;
    if (matches.length !== 1 || event.event !== 'eta_update' || event.eta_minutes !== etaMinutes || !Number.isFinite(Date.parse(event.ts)))
      return uncertain();
    if (report) {
      const issue = event.location_issue;
      if (!issue || Object.entries(report).some(([k,v]) => issue[k] !== v) || issue.agreed_location !== agreedLocation) return uncertain();
    }
    await this.saveReceipt(key, prior.fingerprint, {
      ok:true,owner:'events-worker',session_id:sessionId,job_id:job.fields?.job_id,eta_minutes:event.eta_minutes,
      eta_updated_at:event.ts,eta_arrival_at:new Date(Date.parse(event.ts)+event.eta_minutes*60000).toISOString(),
      server_now:new Date().toISOString(),...(report ? {idempotent:true} : {}),
    },200);
  }
}

async function handleModelNewJobNotification(request, env = {}) {
  if (request.method.toUpperCase() !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const auth = requireAdminServiceAuth(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);
  const sessionId = clean(body.session_id);
  if (!sessionId) return json({ ok: false, error: "session_id_required" }, 400);
  const result = await sendModelNewJobNotification(env, sessionId);
  return json(result, result.ok || result.skipped ? 200 : 502);
}

export function normalizeEtaMinutes(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 240) return 0;
  return number;
}

export function appendEtaEvent(events, event) {
  const list = Array.isArray(events) ? events.slice(-199) : [];
  list.push(event);
  return list;
}

function requireAdminServiceAuth(request, env) {
  const expected = clean(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY);
  if (!expected) return { ok: false, status: 503, error: "eta_service_auth_not_ready" };
  const supplied = clean(request.headers.get("X-Internal-Token"));
  if (!supplied || supplied !== expected) return { ok: false, status: 401, error: "unauthorized" };
  return { ok: true, status: 200 };
}

function modelLineUserId(value) {
  const candidate = clean(value);
  return /^U[0-9a-f]{32}$/i.test(candidate) ? candidate : "";
}

function modelAvailabilityReminderText(displayName = "") {
  const name = clean(displayName).slice(0, 80);
  return [
    "MY MODEL · อัปเดตสถานะวันนี้",
    name ? `${name} กรุณาอัปเดตสถานะที่สะดวกตอนนี้` : "กรุณาอัปเดตสถานะที่สะดวกตอนนี้",
    "",
    "เปิด MY MODEL > Availability แล้วเลือกสถานะปัจจุบัน เพื่อให้คิวที่ MMD เห็นตรงกับคุณ",
    "ถ้ายังไม่สะดวก ไม่ต้องเลือก “ว่าง” — ระบบจะรอการยืนยันจากคุณ",
    "",
    "https://www.mmdbkk.com/sigil/model/dashboard/availability",
  ].join("\n");
}

function modelLineTransport(env = {}) {
  const modelToken = clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN);
  if (modelToken) return { token: modelToken, transport: "events-worker-model-line", token_mode: "model" };
  return { token: "", transport: "none", token_mode: "missing" };
}

async function handleModelAvailabilityReminderPreflight(request, env = {}) {
  if (request.method.toUpperCase() !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const auth = requireAdminServiceAuth(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const to = modelLineUserId(body.line_user_id);
  if (!to) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_identity_invalid",
      token_mode: "unknown",
      recipient_reachable: false,
      message_sent: false,
    }, 200);
  }

  const transport = modelLineTransport(env);
  if (!transport.token) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_transport_not_ready",
      token_mode: transport.token_mode,
      transport: transport.transport,
      recipient_reachable: false,
      message_sent: false,
    }, 200);
  }

  let response;
  try {
    response = await fetch(`${LINE_PROFILE_BASE_URL}/${encodeURIComponent(to)}`, {
      method: "GET",
      headers: { authorization: `Bearer ${transport.token}` },
    });
  } catch {
    return json({
      ok: true,
      ready: false,
      state: "model_line_transport_unavailable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      recipient_reachable: false,
      message_sent: false,
    }, 200);
  }

  if (!response.ok) {
    const tokenRejected = response.status === 401 || response.status === 403;
    return json({
      ok: true,
      ready: false,
      state: tokenRejected ? "model_line_token_rejected" : "model_line_recipient_unreachable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      recipient_reachable: false,
      provider_status: response.status,
      message_sent: false,
    }, 200);
  }

  return json({
    ok: true,
    ready: true,
    state: "ready",
    token_mode: transport.token_mode,
    transport: transport.transport,
    recipient_reachable: true,
    provider_status: response.status,
    message_sent: false,
  }, 200);
}

// This endpoint is intentionally non-sending. It is the only proof accepted
// before an owner-reviewed verified claim can replace a stale Model LINE ID:
// the old ID must be unreachable while the claim's canonical LINE ID is
// reachable through the exact same MMD MODEL transport.
async function handleModelLineIdentityRecoveryPreflight(request, env = {}) {
  if (request.method.toUpperCase() !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const auth = requireAdminServiceAuth(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const previous = modelLineUserId(body.previous_line_user_id);
  const candidate = modelLineUserId(body.candidate_line_user_id);
  if (!previous || !candidate || previous === candidate) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_identity_recovery_invalid",
      token_mode: "unknown",
      previous_recipient_reachable: false,
      candidate_recipient_reachable: false,
      message_sent: false,
    }, 200);
  }

  const transport = modelLineTransport(env);
  if (!transport.token) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_transport_not_ready",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: false,
      message_sent: false,
    }, 200);
  }

  const lookup = async (lineUserId) => {
    try {
      return await fetch(`${LINE_PROFILE_BASE_URL}/${encodeURIComponent(lineUserId)}`, {
        method: "GET",
        headers: { authorization: `Bearer ${transport.token}` },
      });
    } catch {
      return null;
    }
  };

  // Validate the candidate first. A positive result proves that this token is
  // for the intended MMD MODEL LINE world before the old binding is examined.
  const candidateResponse = await lookup(candidate);
  if (!candidateResponse) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_transport_unavailable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: false,
      message_sent: false,
    }, 200);
  }
  if (!candidateResponse.ok) {
    const tokenRejected = candidateResponse.status === 401 || candidateResponse.status === 403;
    return json({
      ok: true,
      ready: false,
      state: tokenRejected ? "model_line_token_rejected" : "model_line_recovery_candidate_unreachable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: false,
      candidate_provider_status: candidateResponse.status,
      message_sent: false,
    }, 200);
  }

  const previousResponse = await lookup(previous);
  if (!previousResponse) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_transport_unavailable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: true,
      candidate_provider_status: candidateResponse.status,
      message_sent: false,
    }, 200);
  }
  if (previousResponse.ok) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_recovery_current_identity_reachable",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: true,
      candidate_recipient_reachable: true,
      previous_provider_status: previousResponse.status,
      candidate_provider_status: candidateResponse.status,
      message_sent: false,
    }, 200);
  }
  if (previousResponse.status === 401 || previousResponse.status === 403) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_token_rejected",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: true,
      previous_provider_status: previousResponse.status,
      candidate_provider_status: candidateResponse.status,
      message_sent: false,
    }, 200);
  }
  // LINE's profile endpoint uses 404 for a user that this OA cannot reach.
  // Rate limits and provider failures are inconclusive and must never permit
  // a canonical identity replacement.
  if (previousResponse.status !== 404) {
    return json({
      ok: true,
      ready: false,
      state: "model_line_recovery_previous_identity_unverified",
      token_mode: transport.token_mode,
      transport: transport.transport,
      previous_recipient_reachable: false,
      candidate_recipient_reachable: true,
      previous_provider_status: previousResponse.status,
      candidate_provider_status: candidateResponse.status,
      message_sent: false,
    }, 200);
  }

  return json({
    ok: true,
    ready: true,
    state: "model_line_identity_recovery_ready",
    token_mode: transport.token_mode,
    transport: transport.transport,
    previous_recipient_reachable: false,
    candidate_recipient_reachable: true,
    previous_provider_status: previousResponse.status,
    candidate_provider_status: candidateResponse.status,
    message_sent: false,
  }, 200);
}

async function handleModelAvailabilityReminder(request, env = {}) {
  if (request.method.toUpperCase() !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const auth = requireAdminServiceAuth(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const to = modelLineUserId(body.line_user_id);
  if (!to) return json({ ok: false, error: "model_line_user_id_invalid" }, 400);

  const lineTransport = modelLineTransport(env);
  const token = lineTransport.token;
  if (!token) return json({ ok: false, error: "model_line_transport_not_ready" }, 503);

  let response;
  try {
    response = await fetch(LINE_PUSH_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        to,
        messages: [{ type: "text", text: modelAvailabilityReminderText(body.display_name) }],
      }),
    });
  } catch {
    return json({ ok: false, error: "model_line_transport_unavailable" }, 503);
  }

  if (!response.ok) {
    return json({
      ok: false,
      error: `model_line_push_http_${response.status}`,
      provider_status: response.status,
    }, 502);
  }

  return json({
    ok: true,
    channel: "line",
    transport: lineTransport.transport,
  }, 200);
}

async function findJobBySessionId(env, sessionId, signal) {
  const baseId = clean(env.AIRTABLE_BASE_ID);
  const table = clean(env.AIRTABLE_TABLE_JOBS || "jobs");
  const apiKey = clean(env.AIRTABLE_API_KEY);
  if (!baseId || !table || !apiKey) return { ok: false, status: 503, error: "eta_storage_not_ready" };

  const params = new URLSearchParams();
  params.set("pageSize", "2");
  params.set("filterByFormula", `{session_id}="${escapeFormula(sessionId)}"`);
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?${params}`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: 503, error: "eta_storage_lookup_failed" };
  const record = data.records?.[0];
  if (!record) return { ok: false, status: 404, error: "eta_job_not_found" };
  if (data.records.length !== 1 || data.offset || clean(record.fields?.session_id) !== sessionId) return { ok: false, status: 409, error: "eta_job_review_required" };
  return { ok: true, status: 200, record };
}

async function patchJob(env, recordId, fields, attempt) {
  const baseId = clean(env.AIRTABLE_BASE_ID);
  const table = clean(env.AIRTABLE_TABLE_JOBS || "jobs");
  const apiKey = clean(env.AIRTABLE_API_KEY);
  if (!baseId || !table || !apiKey) return { ok: false, status: 503, error: "eta_storage_not_ready" };

  attempt.started = true;
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    signal: AbortSignal.timeout(ETA_PATCH_TIMEOUT_MS),
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) {
    attempt.rejected = response.status === 422 || response.status === 429;
    return { ok: false, status: attempt.rejected ? response.status : 503, error: "eta_storage_write_failed" };
  }
  const data = await response.json();
  if (data?.id !== recordId) return { ok: false, status: 503, error: "eta_storage_write_unconfirmed" };
  return { ok: true, status: 200, record: data };
}

function parseEtaHistory(value, allowEmpty = false) {
  if (allowEmpty && (value == null || value === "")) return [];
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return Array.isArray(parsed) && parsed.every(e => e && typeof e === "object" && typeof e.event === "string"
      && (e.event !== "eta_update" || Number.isFinite(Date.parse(e.ts)))) ? parsed : null;
  } catch {
    return null;
  }
}

const latestEtaTimestamp = events => events.findLast(e => e.event === "eta_update")?.ts ?? null;

function escapeFormula(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function normalizePath(pathname) {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function clean(value) {
  return String(value ?? "").trim();
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
