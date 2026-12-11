import { readSigilAftercareInput, readSigilOwnerAftercare, resolveSigilOwnerComplaint, sigilAftercareError, sigilAftercareJson } from "../../shared/sigil-aftercare.mjs";
import delegatedWorker from "./cancellation-credit-recovery.js";
import { readCredentialBoundAdminActor } from './credential-bound-admin-session.js';
import { COMPLETION_OWNER_PAGE, completionOwnerPage } from "./session-completion-owner-page.js";
import { OWNER_TRAVEL_PATH, ownerTravelResponse } from "./model-travel-owner.js";
import { MANUAL_REVIEW_PATH, listNotificationReviews, resolveNotificationReview } from './notification-manual-review.js';
import {
  OWNER_JOB_ACTIONS_PATH,
  applyOwnerJobAction,
  augmentDashboardPayload,
  isOwnerJobActionsRequest,
  listOwnerJobActions,
  ownerActionHttpResponse,
} from "./job-orchestrator-owner-ops-runtime.js";
import { calendarApiResponse, calendarJsonResponse, calendarPageResponse, calendarModelPhotoResponse, calendarTherapistPhotoResponse, readCalendarOwnerActor, calendarDate } from "./admin-calendar-visibility.js";
import { readAdminCalendar } from "./admin-calendar-runtime-v2.js";
import {
  handleSigilAvailabilityInternalRequest,
  preflightAvailabilityAdoptionReminder,
  readAvailabilityAdoptionCohort,
  startAvailabilityAdoptionCohort,
} from "./sigil-availability-snapshot.js";

const DASHBOARD_PATH = "/v1/admin/dashboard";
const AUTH_ME_PATH = "/v1/admin/auth/me";
const CALENDAR_API_PATH = "/v1/admin/calendar";
const CALENDAR_RECONCILE_API_PATH = "/v1/admin/calendar/reconcile";
const CALENDAR_MODEL_PHOTO_API_PATH = "/v1/admin/calendar/model-photo";
const CALENDAR_THERAPIST_PHOTO_API_PATH = "/v1/admin/calendar/therapist-photo";
const CALENDAR_AVAILABILITY_REMINDER_API_PATH = "/v1/admin/calendar/availability-reminder";
const CALENDAR_AVAILABILITY_REMINDER_PREFLIGHT_API_PATH = "/v1/admin/calendar/availability-reminder/preflight";
const CALENDAR_AVAILABILITY_ACTIVATION_API_PATH = "/v1/admin/calendar/availability-activation";
const CALENDAR_AVAILABILITY_COHORT_START_API_PATH = "/v1/admin/calendar/availability-cohort/start";
const CALENDAR_PAGE_PATH = "/internal/admin/calendar";
const ALL_JOBS_PAGE_PATH = "/internal/admin/jobs/all";
const OWNER_ROLES = new Set(["owner", "admin", "super_admin", "superadmin"]);
const MODEL_SESSION_RUNTIME_PATHS = new Set(["/v1/model/session/current", "/v1/model/session/action"]);

function clean(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}
function json(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "no-store, private", "content-type": "application/json; charset=utf-8" } });
}
function lifecycleEnv(env = {}, path = "") {
  if (!MODEL_SESSION_RUNTIME_PATHS.has(path)) return env;
  return {
    ...env,
    AT_SESSIONS__STATE: clean(env.AT_SESSIONS__CANONICAL_STATE, 120) || "model_session_state",
    AT_SESSIONS__STATE_UPDATED_AT: clean(env.AT_SESSIONS__STATE_UPDATED_AT, 120) || "model_session_state_updated_at",
  };
}
function isLegacyDynamicJobHref(value) {
  const href = clean(value, 500);
  return /^\/internal\/admin\/jobs\/(?!all(?:[/?#]|$)|create-job(?:[/?#]|$)|create-session(?:[/?#]|$)|prefill(?:[/?#]|$))[^/?#]+(?:[?#].*)?$/.test(href);
}
function allJobsHref(jobDate = "") {
  const date = clean(jobDate, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${ALL_JOBS_PAGE_PATH}?date=${date}` : ALL_JOBS_PAGE_PATH;
}
function exactJobHref(legacyHref, jobDate = "") {
  const match = /^\/internal\/admin\/jobs\/([^/?#]+)(?:[?#].*)?$/.exec(clean(legacyHref, 500));
  if (!match) return allJobsHref(jobDate);
  try {
    const sessionId = decodeURIComponent(match[1]);
    if (/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(sessionId)) {
      return `${ALL_JOBS_PAGE_PATH}?session_id=${encodeURIComponent(sessionId)}`;
    }
  } catch {}
  return allJobsHref(jobDate);
}
export function canonicalizeDashboardJobLinks(payload = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return payload;

  const sourceJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
  const dateByLegacyHref = new Map();
  for (const item of sourceJobs) {
    if (!item || typeof item !== "object" || !isLegacyDynamicJobHref(item.href)) continue;
    dateByLegacyHref.set(clean(item.href, 500), clean(item.job_date, 10));
  }

  const jobs = sourceJobs.map((item) => {
    if (!item || typeof item !== "object" || !isLegacyDynamicJobHref(item.href)) return item;
    return { ...item, href: exactJobHref(item.href, item.job_date) };
  });
  const todos = Array.isArray(payload.todos)
    ? payload.todos.map((item) => {
        if (!item || typeof item !== "object" || !isLegacyDynamicJobHref(item.href)) return item;
        return { ...item, href: exactJobHref(item.href, dateByLegacyHref.get(clean(item.href, 500))) };
      })
    : payload.todos;
  const queues = payload.queues && typeof payload.queues === "object" && !Array.isArray(payload.queues)
    ? Object.fromEntries(Object.entries(payload.queues).map(([key, value]) => {
        if (!value || typeof value !== "object") return [key, value];
        if (clean(value.href, 500) === "/internal/admin/jobs") {
          return [key, { ...value, href: `${ALL_JOBS_PAGE_PATH}?ops=confirm` }];
        }
        if (isLegacyDynamicJobHref(value.href)) {
          return [key, { ...value, href: ALL_JOBS_PAGE_PATH }];
        }
        return [key, value];
      }))
    : payload.queues;

  return {
    ...payload,
    ...(Array.isArray(payload.jobs) ? { jobs } : {}),
    ...(Array.isArray(payload.todos) ? { todos } : {}),
    ...(payload.queues && typeof payload.queues === "object" && !Array.isArray(payload.queues) ? { queues } : {}),
  };
}
async function readOwnerActor(request, env, ctx) {
  const verified = await readCredentialBoundAdminActor(request, env);
  if (verified && OWNER_ROLES.has(clean(verified.role, 80).toLowerCase())) return verified;
  const cookie = clean(request.headers.get("cookie"), 12000);
  if (!cookie) return null;
  const url = new URL(AUTH_ME_PATH, request.url);
  const headers = new Headers({ accept: "application/json", cookie });
  const response = await delegatedWorker.fetch(new Request(url.toString(), { method: "GET", headers }), env, ctx);
  if (!(response instanceof Response) || !response.ok) return null;
  const data = await response.json().catch(() => null);
  if (!data || data.authenticated === false || data.ok === false) return null;
  const actor = {
    id: clean(data.actor_id || data.actor?.id, 120),
    role: clean(data.actor_role || data.actor?.role, 80).toLowerCase(),
  };
  if (!actor.id || !OWNER_ROLES.has(actor.role)) return null;
  return actor;
}
async function augmentDashboard(response, env) {
  if (!(response instanceof Response) || !response.ok) return response;
  const type = clean(response.headers.get("content-type"), 120).toLowerCase();
  if (!type.includes("application/json")) return response;
  const payload = await response.clone().json().catch(() => null);
  if (!payload || payload.ok === false) return response;
  let ownerOps;
  try {
    ownerOps = await listOwnerJobActions(env);
  } catch (error) {
    ownerOps = { ok: false, error: clean(error?.message, 160) || "owner_ops_unavailable" };
  }
  const projected = ownerOps?.ok
    ? augmentDashboardPayload(payload, ownerOps)
    : { ...payload, owner_actions: { authority: "model_session_contract_v1", state: "degraded", error: ownerOps?.error || "owner_ops_unavailable" } };
  const canonicalized = canonicalizeDashboardJobLinks(projected);
  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, private");
  headers.set("x-mmd-job-orchestrator", ownerOps?.ok ? "owner-ops-v1" : "owner-ops-degraded");
  headers.set("x-mmd-dashboard-job-links", "all-jobs-v1");
  return new Response(JSON.stringify(canonicalized), { status: response.status, statusText: response.statusText, headers });
}
function calendarLoginRedirect(request) {
  const login = new URL("/internal/admin/login", request.url);
  login.searchParams.set("next", CALENDAR_PAGE_PATH);
  return Response.redirect(login.toString(), 302);
}
async function calendarReconcileResponse(request, env, url, method) {
  const binding = env?.CAL_SYNC_WORKER;
  if (!binding || typeof binding.fetch !== "function") {
    return calendarJsonResponse({ ok: false, error: "cal_sync_service_binding_missing" }, 503);
  }
  if (!["GET", "POST"].includes(method)) {
    return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }
  let targetedSessionId = "";
  if (method === "POST") {
    const body = await request.clone().json().catch(() => null);
    targetedSessionId = clean(body?.session_id, 180);
  }
  const target = new URL(targetedSessionId
    ? "https://cal-sync.internal/internal/holds/ensure"
    : "https://cal-sync.internal/internal/holds/reconcile");
  if (!targetedSessionId) {
    for (const name of ["horizon_days", "limit"]) {
      const value = clean(url.searchParams.get(name), 20);
      if (value) target.searchParams.set(name, value);
    }
  }
  try {
    const init = { method, headers: { accept: "application/json" } };
    if (targetedSessionId) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify({ session_id: targetedSessionId });
    }
    const response = await binding.fetch(new Request(target.toString(), init));
    const body = await response.text();
    const headers = new Headers({
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "x-mmd-calendar-write-authority": "cal-sync-worker",
    });
    return new Response(body || "{}", { status: response.status, headers });
  } catch (error) {
    console.warn("[admin-calendar] reconcile unavailable", { error: clean(error?.message, 120) });
    return calendarJsonResponse({ ok: false, error: "calendar_reconcile_unavailable" }, 503);
  }
}

async function calendarAvailabilityCohortStartResponse(request, env) {
  if (request.method.toUpperCase() !== "POST") return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  const current = await readAvailabilityAdoptionCohort(env);
  if (!current.ok) return calendarJsonResponse({ ok: false, error: current.error || "availability_cohort_unavailable" }, current.status || 503);
  if (current.receipt) {
    return calendarJsonResponse({ ok: true, already_started: true, cohort: current.receipt }, 200);
  }

  let calendar;
  try {
    calendar = await readAdminCalendar(env, "");
  } catch (error) {
    return calendarJsonResponse({ ok: false, error: "availability_cohort_seed_unavailable", detail: clean(error?.message, 120) }, 503);
  }
  const batch = Array.isArray(calendar?.availability?.onboarding?.current_batch)
    ? calendar.availability.onboarding.current_batch.slice(0, 5)
    : [];
  if (!batch.length) return calendarJsonResponse({ ok: false, error: "availability_cohort_empty" }, 409);

  const started = await startAvailabilityAdoptionCohort(env, {
    cohort_number: 1,
    members: batch.map((item, index) => ({
      position: index + 1,
      model_key: clean(item?.model_key, 120),
      record_id: clean(item?.record_id, 40),
      model_id: clean(item?.model_id, 120),
      display_name: clean(item?.name, 160),
      priority_bucket: clean(item?.priority_bucket, 60),
      priority_reason: clean(item?.priority_reason, 120),
      upcoming_job_at: clean(item?.upcoming_job_at, 100),
      partner_job: item?.partner_job === true,
      duplicate_records_collapsed: Math.max(0, Math.trunc(Number(item?.duplicate_records_collapsed) || 0)),
    })),
  });
  if (!started.ok) return calendarJsonResponse({ ok: false, error: started.error || "availability_cohort_start_failed" }, started.status || 503);
  return calendarJsonResponse({
    ok: true,
    already_started: started.already_started === true,
    cohort: started.receipt,
    outbound_messages_sent: false,
    activation_links_issued: false,
  }, 200);
}

async function requireAvailabilityCohortMember(env, modelKey = "") {
  const current = await readAvailabilityAdoptionCohort(env);
  if (!current.ok) return { ok: false, status: current.status || 503, error: current.error || "availability_cohort_unavailable" };
  if (!current.receipt) return { ok: false, status: 409, error: "availability_cohort_not_started" };
  const member = current.receipt.members.find(item => clean(item?.model_key, 120) === modelKey);
  if (!member) return { ok: false, status: 409, error: "model_not_in_current_availability_cohort" };
  return { ok: true, receipt: current.receipt, member };
}

async function calendarAvailabilityReminderPreflightResponse(request, env) {
  if (request.method.toUpperCase() !== "POST") {
    return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }
  const body = await request.clone().json().catch(() => null);
  const modelKey = clean(body?.model_key, 120);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,119}$/.test(modelKey)) {
    return calendarJsonResponse({ ok: false, error: "model_key_invalid" }, 400);
  }
  const cohort = await requireAvailabilityCohortMember(env, modelKey);
  if (!cohort.ok) return calendarJsonResponse({ ok: false, error: cohort.error }, cohort.status || 409);

  const result = await preflightAvailabilityAdoptionReminder(env, modelKey);
  if (!result.ok) {
    return calendarJsonResponse({ ok: false, error: result.error || "availability_reminder_preflight_failed" }, result.status || 503);
  }
  return calendarJsonResponse({
    ok: true,
    schema: "mmd.availability_reminder_preflight.v1",
    ready: result.ready === true,
    state: clean(result.state, 120) || "unknown",
    token_mode: clean(result.token_mode, 40) || "unknown",
    transport: clean(result.transport, 120) || "none",
    recipient_reachable: result.recipient_reachable === true,
    provider_status: Number.isInteger(result.provider_status) ? result.provider_status : null,
    message_sent: false,
  }, 200);
}

async function calendarAvailabilityReminderResponse(request, env, actor) {
  if (request.method.toUpperCase() !== "POST") {
    return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  }
  const body = await request.clone().json().catch(() => null);
  const modelKey = clean(body?.model_key, 120);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,119}$/.test(modelKey)) {
    return calendarJsonResponse({ ok: false, error: "model_key_invalid" }, 400);
  }
  const cohort = await requireAvailabilityCohortMember(env, modelKey);
  if (!cohort.ok) return calendarJsonResponse({ ok: false, error: cohort.error }, cohort.status || 409);

  const token = clean(env.INTERNAL_TOKEN, 5000);
  if (!token) return calendarJsonResponse({ ok: false, error: "availability_reminder_not_configured" }, 503);

  const internal = new Request("https://admin-worker.local/v1/internal/sigil/availability-adoption/remind", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-mmd-internal-call": "true",
      "x-mmd-service-binding": "calendar-owner",
      "x-mmd-owner-id": clean(actor?.id, 120) || "owner",
    },
    body: JSON.stringify({ model_key: modelKey }),
  });
  const response = await handleSigilAvailabilityInternalRequest(internal, env);
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store, private");
  headers.set("x-mmd-calendar-availability-adoption", "v1");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function calendarAvailabilityActivationResponse(request, env, ctx, actor) {
  if (request.method.toUpperCase() !== "POST") return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  const body = await request.clone().json().catch(() => null);
  const modelRecordId = clean(body?.model_record_id, 40);
  const modelKey = clean(body?.model_key, 120);
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(modelRecordId) || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{1,119}$/.test(modelKey)) {
    return calendarJsonResponse({ ok: false, error: "activation_evidence_invalid" }, 400);
  }
  const cohort = await requireAvailabilityCohortMember(env, modelKey);
  if (!cohort.ok) return calendarJsonResponse({ ok: false, error: cohort.error }, cohort.status || 409);

  const origin = clean(request.headers.get("origin"), 300);
  const cookie = clean(request.headers.get("cookie"), 12000);
  const issueRequest = new Request(new URL("/v1/admin/model/activation/issue", request.url).toString(), {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", ...(origin ? { origin } : {}), ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ model_record_id: modelRecordId, environment: "published", ttl_hours: 24 }),
  });
  const issued = await delegatedWorker.fetch(issueRequest, env, ctx);
  const payload = await issued.clone().json().catch(() => null);
  if (!issued.ok || !payload?.ok) return calendarJsonResponse(payload || { ok: false, error: "activation_issue_failed" }, issued.status || 502);

  const token = clean(env.INTERNAL_TOKEN, 5000);
  if (!token) return calendarJsonResponse({ ...payload, tracking_state: "evidence_not_configured" }, 503);
  const evidenceRequest = new Request("https://admin-worker.local/v1/internal/sigil/availability-adoption/activation-issued", {
    method: "POST",
    headers: {
      "content-type": "application/json", authorization: `Bearer ${token}`,
      "x-mmd-internal-call": "true", "x-mmd-service-binding": "calendar-owner",
      "x-mmd-owner-id": clean(actor?.id, 120) || "owner",
    },
    body: JSON.stringify({ model_key: modelKey, model_record_id: modelRecordId, expires_at: clean(payload.expires_at, 100) }),
  });
  const trackedResponse = await handleSigilAvailabilityInternalRequest(evidenceRequest, env);
  const tracked = await trackedResponse.json().catch(() => null);
  if (!trackedResponse.ok || !tracked?.ok) {
    return calendarJsonResponse({ ...payload, tracking_state: "evidence_failed", tracking_error: clean(tracked?.error, 120) || "availability_recovery_unavailable" }, 200);
  }
  return calendarJsonResponse({ ...payload, recovery_evidence: tracked.recovery_evidence, tracking_state: "tracked" }, 200);
}

async function handleCalendar(request, env, ctx, url, method) {
  const actor = await readCalendarOwnerActor(request, env);
  if (!actor) {
    if (url.pathname === CALENDAR_PAGE_PATH) return calendarLoginRedirect(request);
    return calendarJsonResponse({ ok: false, error: "owner_admin_session_required" }, 401);
  }
  if (url.pathname === CALENDAR_RECONCILE_API_PATH) {
    return calendarReconcileResponse(request, env, url, method);
  }
  if (url.pathname === CALENDAR_MODEL_PHOTO_API_PATH) {
    if (method !== "GET") return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return calendarModelPhotoResponse(request, env);
  }
  if (url.pathname === CALENDAR_THERAPIST_PHOTO_API_PATH) {
    if (method !== "GET") return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
    return calendarTherapistPhotoResponse(request, env);
  }
  if (url.pathname === CALENDAR_AVAILABILITY_COHORT_START_API_PATH) {
    return calendarAvailabilityCohortStartResponse(request, env);
  }
  if (url.pathname === CALENDAR_AVAILABILITY_REMINDER_PREFLIGHT_API_PATH) {
    return calendarAvailabilityReminderPreflightResponse(request, env);
  }
  if (url.pathname === CALENDAR_AVAILABILITY_REMINDER_API_PATH) {
    return calendarAvailabilityReminderResponse(request, env, actor);
  }
  if (url.pathname === CALENDAR_AVAILABILITY_ACTIVATION_API_PATH) {
    return calendarAvailabilityActivationResponse(request, env, ctx, actor);
  }
  const date = url.searchParams.get("date");
  if (date !== null && !calendarDate(date)) return calendarJsonResponse({ ok: false, error: "invalid_calendar_date" }, 400);
  if (url.pathname === CALENDAR_PAGE_PATH) {
    if (method !== "GET" && method !== "HEAD") return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    const page = await calendarPageResponse(request, env, date || "");
    return method === "HEAD" ? new Response(null, { status: page.status, headers: page.headers }) : page;
  }
  if (method !== "GET") return calendarJsonResponse({ ok: false, error: "method_not_allowed" }, 405);
  try {
    return await calendarApiResponse(env, url);
  } catch (error) {
    console.warn("[admin-calendar] read unavailable", { actor_id: actor.id, error: clean(error?.message, 120) });
    return calendarJsonResponse({ ok: false, error: "calendar_unavailable", schema: "mmd.admin.calendar.v1" }, 503);
  }
}

export default {
  ...delegatedWorker,
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = String(request.method || "GET").toUpperCase();
    if(url.pathname===MANUAL_REVIEW_PATH){
      if(!['GET','POST'].includes(method))return json({ok:false,error:'method_not_allowed'},405);
      if(method==='POST'&&(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site'))return json({ok:false,error:'origin_not_allowed'},403);
      const actor=await readOwnerActor(request,env,ctx);
      if(!actor)return json({ok:false,error:'owner_admin_session_required'},401);
      try{
        if(method==='GET')return json(await listNotificationReviews(env,{lane:url.searchParams.get('lane')||undefined,cursor:url.searchParams.get('cursor')||''}));
        if(Number(request.headers.get('content-length'))>4096)return json({ok:false,error:'request_too_large'},413);
        const raw=await request.text();
        if(new TextEncoder().encode(raw).length>4096)return json({ok:false,error:'request_too_large'},413);
        return json(await resolveNotificationReview(env,JSON.parse(raw),actor));
      }catch(error){return json({ok:false,error:clean(error.status?error.message:'notification_review_unavailable',160)},error.status||503);}
    }
    if (url.pathname === OWNER_TRAVEL_PATH) {
      const actor = await readOwnerActor(request, env, ctx);
      return actor ? ownerTravelResponse(request, env) : json({ok:false,error:"owner_admin_session_required"},401);
    }
    if (url.pathname === COMPLETION_OWNER_PAGE) {
      if (method !== "GET") return json({ok:false,error:"method_not_allowed"},405);
      const actor = await readOwnerActor(request,env,ctx);
      return actor ? completionOwnerPage() : json({ok:false,error:"owner_admin_session_required"},401);
    }
    const calendarPath = url.pathname.replace(/\/$/, "");
    if ([CALENDAR_PAGE_PATH, CALENDAR_API_PATH, CALENDAR_RECONCILE_API_PATH, CALENDAR_MODEL_PHOTO_API_PATH, CALENDAR_THERAPIST_PHOTO_API_PATH, CALENDAR_AVAILABILITY_COHORT_START_API_PATH, CALENDAR_AVAILABILITY_REMINDER_API_PATH, CALENDAR_AVAILABILITY_REMINDER_PREFLIGHT_API_PATH, CALENDAR_AVAILABILITY_ACTIVATION_API_PATH].includes(calendarPath)) {
      url.pathname = calendarPath;
      return handleCalendar(request, env, ctx, url, method);
    }

    if (isOwnerJobActionsRequest(url, method)) {
      if (method === "POST" && request.headers.get("origin") !== url.origin) return json({ok:false,error:"origin_not_allowed"},403);
      const actor = await readOwnerActor(request, env, ctx);
      if (!actor) return json({ ok: false, error: "owner_admin_session_required", authority: "model_session_contract_v1" }, 401);
      if (url.searchParams.get("view") === "sigil-aftercare") {
        if (actor.role !== "owner") return sigilAftercareJson({ ok: false, error: "owner_required" }, 403);
        try {
          if (method === "POST") {
            const input = await readSigilAftercareInput(request);
            return sigilAftercareJson({ ok: true, case: await resolveSigilOwnerComplaint(env, actor, input) });
          }
          const data = await readSigilOwnerAftercare(env, {
            sessionId: url.searchParams.get("session_id") || "",
            cursor: url.searchParams.get("cursor") || "",
          });
          return sigilAftercareJson({ ok: true, ...data });
        } catch (error) { return sigilAftercareError(error); }
      }
      try {
        if (method === "GET") {
          const sessionId = url.searchParams.get("session_id") || "";
          if (sessionId && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(sessionId)) return json({ok:false,error:"session_id_invalid"},400);
          return json(await listOwnerJobActions(env, sessionId));
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_owner_action_request" }, 400);
        return ownerActionHttpResponse(await applyOwnerJobAction(env, body, actor));
      } catch (error) {
        return json({ ok: false, error: "owner_job_action_failed", detail: clean(error?.message, 160), authority: "model_session_contract_v1" }, Number(error?.status) || 500);
      }
    }

    const response = await delegatedWorker.fetch(request, lifecycleEnv(env, url.pathname), ctx);
    if (url.pathname === DASHBOARD_PATH && method === "GET") return augmentDashboard(response, env);
    return response;
  },
};

export { OWNER_JOB_ACTIONS_PATH, lifecycleEnv, CALENDAR_API_PATH, CALENDAR_RECONCILE_API_PATH, CALENDAR_AVAILABILITY_COHORT_START_API_PATH, CALENDAR_AVAILABILITY_REMINDER_API_PATH, CALENDAR_AVAILABILITY_REMINDER_PREFLIGHT_API_PATH, CALENDAR_PAGE_PATH };
