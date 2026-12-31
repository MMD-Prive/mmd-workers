import { checkinMessage, createTapLink } from '../../shared/model-line-checkin.mjs';
import { worldOf } from '../../shared/model-line-page.mjs';
import { stepsOn } from '../../shared/model-line-steps.mjs';
import { jobAcknowledgements, privateDepositConfirmationPending, privateThirtyPercentDeposit } from "../../shared/sigil-deposit-start.mjs";
import {
  FOLLOWUP_OWNER_ACTION,
  FOLLOWUP_REVIEW_REQUIRED,
  GUARD_ACTIONS,
  MAX_SEND_ATTEMPTS,
  buildOwnerFallbackText,
  classifyModelRef,
  decideReconfirmAction,
  isGuardV2Enabled,
  ictDateOf,
  nextIctDate,
  normalizeJobDate,
  parseSendFailures,
  resolveOwnerDestination,
  sendFailureStatus,
} from "./model-reconfirm-guard.js";
import { checkReconfirmFreshness, reconfirmRevision, reconfirmSnapshot } from "./model-reconfirm-freshness.js";
import { CANONICAL_MODEL_FIELD, canonicalModelIds } from "./model-current-session.js";
import { normalizeSessionState } from "./modelSessionContractV1.js";
import { buildModelJobBoardBroadcastLink } from "../../shared/model-job-board-links.mjs";
import { sendReconfirmOwnerOnce } from './model-reconfirm-owner-delivery.js';
import {readReconfirmLifecycle} from './model-reconfirm-lifecycle.js';

const AIRTABLE_API = "https://api.airtable.com/v0";

export const ADMIN_JOB_CREATE_PATH = "/v1/admin/job/create";
export const MODEL_SESSION_CURRENT_PATH = "/v1/model/session/current";
export const MODEL_SESSION_ACTION_PATH = "/v1/model/session/action";
export const ACK_RECONFIRM_ACTION = "acknowledge_reconfirm";

const RECONFIRM_LIFECYCLE_STATES = new Set(["confirmed", "accepted"]);
const RECONFIRM_OPEN_STATUSES = new Set(["scheduled", "pending", "overdue"]);
const SESSION_TABLE_DEFAULT = "tblC98mKWbzmPuNzX";
const MODEL_TABLE_DEFAULT = "models";
const SHORT_NOTICE_SENT = "short_notice_sent";

export function isModelReconfirmRequest(path, method = "GET") {
  const verb = String(method || "GET").toUpperCase();
  return (
    (path === ADMIN_JOB_CREATE_PATH && verb === "POST") ||
    (path === MODEL_SESSION_CURRENT_PATH && verb === "GET") ||
    (path === MODEL_SESSION_ACTION_PATH && verb === "POST")
  );
}

export async function handleModelReconfirmRequest(request, env, ctx, downstream) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  const method = request.method.toUpperCase();

  if (path === ADMIN_JOB_CREATE_PATH && method === "POST") {
    return handleCreateSessionWithReconfirm(request, env, ctx, downstream);
  }

  if (path === MODEL_SESSION_CURRENT_PATH && method === "GET") {
    return handleCurrentSessionWithReconfirm(request, env, ctx, downstream);
  }

  if (path === MODEL_SESSION_ACTION_PATH && method === "POST") {
    const body = await request.clone().json().catch(() => ({}));
    if (normalizeWord(body?.action) === ACK_RECONFIRM_ACTION) {
      return handleAcknowledgeReconfirm(request, env, ctx, downstream, body);
    }
  }

  return downstream.fetch(request, env, ctx);
}

async function dispatchModelNewJobNotification(env, sessionId) {
  const service = env.EVENTS_WORKER;
  const token = clean(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY);
  if (!service || typeof service.fetch !== "function" || !token) return;
  try {
    await service.fetch(new Request("https://events-worker.internal/__internal/model/session/new-job-notification", {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-token": token },
      body: JSON.stringify({ session_id: sessionId }),
    }));
  } catch {
    // Notification delivery is best-effort and never rolls back canonical Job creation.
  }
}

async function handleCreateSessionWithReconfirm(request, env, ctx, downstream) {
  const body = await request.clone().json().catch(() => ({}));
  const response = await downstream.fetch(request, env, ctx);
  if (!response.ok) return response;

  const payload = await response.clone().json().catch(() => null);
  if (!payload || payload.ok === false) return response;
  if (payload.operational_status === "pending_client_link") return response;

  const sessionId = clean(payload.session_id || payload.session_ref || payload?.raw?.session_id);
  if (!sessionId) return response;

  const notificationTask = dispatchModelNewJobNotification(env, sessionId);
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(notificationTask);
  else await notificationTask;

  const jobDate = clean(body.job_date || body?.job_details?.job_date);
  if (!jobDate) {
    return mergeJsonResponse(response, payload, {
      reconfirm: null,
      warnings: unique([...(Array.isArray(payload.warnings) ? payload.warnings : []), "reconfirm_schedule_input_missing"]),
    });
  }

  const schedule = buildReconfirmSchedule(jobDate);
  if (!schedule) {
    return mergeJsonResponse(response, payload, {
      reconfirm: null,
      warnings: unique([...(Array.isArray(payload.warnings) ? payload.warnings : []), "reconfirm_job_date_invalid"]),
    });
  }

  const persisted = await persistReconfirmSchedule(env, sessionId, schedule);
  if (!persisted.ok) {
    return mergeJsonResponse(response, payload, {
      reconfirm: null,
      warnings: unique([...(Array.isArray(payload.warnings) ? payload.warnings : []), persisted.error || "reconfirm_schema_not_ready"]),
    });
  }

  const reconfirm = reconfirmFromFields(env, persisted.record.fields || {}, Date.now());
  return mergeJsonResponse(response, payload, { reconfirm });
}

async function handleCurrentSessionWithReconfirm(request, env, ctx, downstream) {
  const response = await downstream.fetch(request, env, ctx);
  if (!response.ok) return response;

  const payload = await response.clone().json().catch(() => null);
  const session = payload?.session;
  const sessionId = clean(session?.session_id);
  if (!payload || !session || !sessionId) return response;

  const found = await findSessionBySessionId(env, sessionId);
  if (!found.ok || !found.record) return response;

  // GET projects persisted metadata only. Creation, explicit acknowledgement
  // and the enabled sweep own schedule writes, including legacy backfill.
  const reconfirm = reconfirmFromFields(env, found.record.fields || {}, Date.now());

  if (!reconfirm) return response;

  const allowedActions = unique(Array.isArray(session.allowed_actions) ? session.allowed_actions : []);
  if (shouldOfferReconfirmAction(session.normalized_state || session.state, reconfirm.status)) {
    allowedActions.push(ACK_RECONFIRM_ACTION);
  }

  return mergeJsonResponse(response, payload, {
    session: {
      ...session,
      allowed_actions: unique(allowedActions),
      reconfirm,
      ...flatReconfirm(reconfirm),
    },
  });
}

async function handleAcknowledgeReconfirm(request, env, ctx, downstream, body) {
  const currentUrl = new URL(MODEL_SESSION_CURRENT_PATH, request.url);
  const suppliedT = clean(body?.t || new URL(request.url).searchParams.get("t"));
  if (suppliedT) currentUrl.searchParams.set("t", suppliedT);

  const currentHeaders = new Headers(request.headers);
  currentHeaders.delete("content-type");
  currentHeaders.delete("content-length");
  const currentRequest = new Request(currentUrl.toString(), { method: "GET", headers: currentHeaders });
  const currentResponse = await downstream.fetch(currentRequest, env, ctx);
  const currentPayload = await currentResponse.clone().json().catch(() => null);
  if (!currentResponse.ok || currentPayload?.ok === false) return currentResponse;

  const session = currentPayload?.session;
  const authenticatedSessionId = clean(session?.session_id);
  if (!authenticatedSessionId) return jsonLike(currentResponse, { ok: false, error: "session_not_found" }, 404);

  const requestedSessionId = clean(body?.session_id);
  if (requestedSessionId && requestedSessionId !== authenticatedSessionId) {
    return jsonLike(currentResponse, { ok: false, error: "session_mismatch" }, 403);
  }

  if (!isReconfirmLifecycleState(session?.normalized_state || session?.state)) {
    return jsonLike(currentResponse, { ok: false, error: "reconfirm_not_available" }, 409);
  }

  const found = await findSessionBySessionId(env, authenticatedSessionId);
  if (!found.ok || !found.record) {
    return jsonLike(currentResponse, { ok: false, error: found.error || "session_not_found" }, found.status || 404);
  }

  let reconfirm = reconfirmFromFields(env, found.record.fields || {}, Date.now());
  if (!reconfirm) {
    const schedule = buildReconfirmSchedule(sessionJobDate(env, found.record.fields || {}));
    if (!schedule) return jsonLike(currentResponse, { ok: false, error: "reconfirm_schema_not_ready" }, 503);
    const persisted = await persistReconfirmSchedule(env, authenticatedSessionId, schedule, found.record);
    if (!persisted.ok) return jsonLike(currentResponse, { ok: false, error: persisted.error }, persisted.status || 503);
    found.record = persisted.record;
    reconfirm = reconfirmFromFields(env, found.record.fields || {}, Date.now());
  }

  if (reconfirm?.status === "acknowledged") {
    return jsonLike(currentResponse, {
      ok: true,
      idempotent: true,
      session: enrichSessionWithReconfirm(session, reconfirm, false),
    });
  }

  const fields = reconfirmFields(env);
  const acknowledgedAt = new Date().toISOString();
  const patched = await patchSessionById(env, found.record.id, {
    [fields.status]: "acknowledged",
    [fields.acknowledgedAt]: acknowledgedAt,
    [fields.followupStatus]: "acknowledged",
    [fields.riskLevel]: "normal",
    [fields.backupRequired]: false,
  });
  if (!patched.ok) return jsonLike(currentResponse, { ok: false, error: patched.error || "reconfirm_write_failed" }, patched.status || 503);

  reconfirm = reconfirmFromFields(env, patched.record.fields || {}, Date.now());
  return jsonLike(currentResponse, {
    ok: true,
    session: enrichSessionWithReconfirm(session, reconfirm, false),
  });
}

export function buildReconfirmSchedule(jobDate) {
  const value = clean(jobDate);
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const base = new Date(Date.UTC(year, month - 1, day));
  if (
    base.getUTCFullYear() !== year ||
    base.getUTCMonth() !== month - 1 ||
    base.getUTCDate() !== day
  ) return null;
  base.setUTCDate(base.getUTCDate() - 1);
  const ymd = base.toISOString().slice(0, 10);
  return {
    status: "scheduled",
    required_at: `${ymd}T12:00:00+07:00`,
    reminder_at: `${ymd}T16:00:00+07:00`,
    overdue_at: `${ymd}T19:00:00+07:00`,
    acknowledged_at: null,
    notified_at: null,
    reminder_notified_at: null,
    ops_alerted_at: null,
    followup_status: "none",
    risk_level: "normal",
    backup_required: false,
  };
}

export function deriveReconfirmStatus(reconfirm, nowMs = Date.now()) {
  if (!reconfirm) return null;
  if (clean(reconfirm.acknowledged_at)) return "acknowledged";
  const overdue = Date.parse(clean(reconfirm.overdue_at));
  const required = Date.parse(clean(reconfirm.required_at));
  if (Number.isFinite(overdue) && nowMs >= overdue) return "overdue";
  if (Number.isFinite(required) && nowMs >= required) return "pending";
  return "scheduled";
}

export function shouldOfferReconfirmAction(lifecycleState, reconfirmStatus) {
  return isReconfirmLifecycleState(lifecycleState) && RECONFIRM_OPEN_STATUSES.has(normalizeWord(reconfirmStatus));
}

const runningSweeps = new Set();
export async function runModelReconfirmSweep(env, options = {}) {
  const key = `${env.AIRTABLE_BASE_ID || ""}/${sessionTable(env)}`;
  if (runningSweeps.has(key)) return { ok: true, skipped: true, reason: "reconfirm_sweep_in_progress" };
  runningSweeps.add(key);
  try { return await runModelReconfirmSweepOnce(env, options); }
  finally { runningSweeps.delete(key); }
}
async function runModelReconfirmSweepOnce(env, { now = Date.now(), maxRecords = 500 } = {}) {
  if (normalizeWord(env.MODEL_RECONFIRM_ENABLED || "false") !== "true") {
    return { ok: true, enabled: false, processed: 0, notified: 0, reminded: 0, escalated: 0 };
  }

  // Guard v2 is a separate, default-off flag. When it is off the legacy sweep below runs unchanged.
  if (isGuardV2Enabled(env)) return runGuardedReconfirmSweep(env, { now, maxRecords });

  const listed = await listSessions(env, Math.max(1, Math.min(1000, Number(maxRecords) || 500)));
  if (!listed.ok) return { ok: false, error: listed.error, processed: 0 };

  const counters = { processed: 0, notified: 0, reminded: 0, escalated: 0, errors: 0 };
  for (const record of listed.records) {
    const fields = record.fields || {};
    if (!isReconfirmLifecycleState(sessionLifecycleState(env, fields))) continue;
    if (privateDepositConfirmationPending(env, fields) || usesShortNotice(env, record)) continue;
    if (!await freshForDispatch(env, record, now, counters)) continue;

    let reconfirm = reconfirmFromFields(env, fields, now);
    if (!reconfirm) {
      const schedule = buildReconfirmSchedule(sessionJobDate(env, fields));
      if (!schedule) continue;
      const persisted = await persistReconfirmSchedule(env, sessionIdFromFields(env, fields), schedule, record);
      if (!persisted.ok) { counters.errors += 1; continue; }
      record.fields = persisted.record.fields || {};
      reconfirm = reconfirmFromFields(env, record.fields, now);
    }
    if (!reconfirm || reconfirm.status === "acknowledged") continue;

    counters.processed += 1;
    await runReconfirmSteps(env, record, reconfirm, now, counters);
  }

  return { ok: counters.errors === 0, enabled: true, ...counters };
}

const SHORT_NOTICE_MS = 90 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

function shortNoticeStart(env, record) {
  const fields = record.fields || {};
  const start = Date.parse(fields[sessionFields(env).startTime] ?? reconfirmSnapshot(fields).start_time);
  if (!Number.isFinite(start)) return null;
  const schedule = buildReconfirmSchedule(sessionJobDate(env, fields));
  if (!schedule || ictDateOf(start) !== normalizeJobDate(sessionJobDate(env, fields))) return null;

  const ack = jobAcknowledgements(env, fields);
  const confirmedAt = Math.max(...[
    ack.customer, ack.model, Date.parse(fields.model_session_state_updated_at), Date.parse(record.createdTime),
  ].filter(Number.isFinite));
  const noon = Date.parse(schedule.required_at);
  const notifiedAt = Date.parse(fields[reconfirmFields(env).notifiedAt]);
  if (Number.isFinite(notifiedAt)) return null;
  return confirmedAt > noon && confirmedAt >= start - DAY_MS && confirmedAt < start ? start : null;
}

function usesShortNotice(env, record) {
  return record.fields?.[reconfirmFields(env).followupStatus] === SHORT_NOTICE_SENT || shortNoticeStart(env, record) !== null;
}

// The same LINE recipient, freshness check and retry receipt used by D-1.
export async function runShortNoticeModelReconfirm(env, { now = Date.now(), maxRecords = 500 } = {}) {
  const counters = { processed: 0, notified: 0, errors: 0 };
  if (normalizeWord(env.MODEL_RECONFIRM_ENABLED) !== "true") return { ok: true, enabled: false, ...counters };

  const startField = sessionFields(env).startTime;
  const notifiedField = reconfirmFields(env).notifiedAt;
  const near = new Date(now + SHORT_NOTICE_MS + 1).toISOString();
  const formula = `AND({${notifiedField}}=BLANK(),{${startField}},IS_AFTER({${startField}},DATETIME_PARSE("${new Date(now).toISOString()}")),IS_BEFORE({${startField}},DATETIME_PARSE("${near}")))`;
  const listed = await listSessions(env, maxRecords, formula);
  if (!listed.ok) return { ok: false, error: listed.error, ...counters };
  for (const record of listed.records) {
    const fields = record.fields || {};
    if (!isReconfirmLifecycleState(sessionLifecycleState(env, fields)) || privateDepositConfirmationPending(env, fields)) continue;
    const start = shortNoticeStart(env, record);
    if (start === null || start <= now || start > now + SHORT_NOTICE_MS) continue;
    const names = reconfirmFields(env);
    if (fields[names.notifiedAt] || fields[names.acknowledgedAt] ||
        [FOLLOWUP_OWNER_ACTION, FOLLOWUP_REVIEW_REQUIRED].includes(fields[names.followupStatus])) continue;
    if (!await freshForDispatch(env, record, now, counters)) continue;
    if (!reconfirmFromFields(env, record.fields, now)) {
      const schedule = buildReconfirmSchedule(sessionJobDate(env, record.fields));
      const persisted = await persistReconfirmSchedule(env, sessionIdFromFields(env, record.fields), schedule, record);
      if (!persisted.ok) { counters.errors += 1; continue; }
      record.fields = persisted.record.fields;
      if (!await freshForDispatch(env, record, now, counters)) continue;
    }

    counters.processed += 1;
    const sent = await pushModelReconfirm(env, record, false, start)
      .catch(() => ({ ok: false, error: "model_line_transport_unavailable" }));
    if (!sent.ok) {
      await recordGuardedSendFailure(env, record, now, counters);
      continue;
    }
    const patched = await patchReconfirm(env, record, {
      status: "pending", notifiedAt: new Date(now).toISOString(), followupStatus: SHORT_NOTICE_SENT,
    });
    if (patched.ok) counters.notified += 1;
    else counters.errors += 1;
  }
  return { ok: counters.errors === 0, enabled: true, ...counters };
}

function noticeAge(reconfirm, now) {
  const at = Date.parse(reconfirm.notified_at);
  return Number.isFinite(at) && at <= now ? now - at : -1;
}
function isLegacyReconfirmSchedule(reconfirm, schedule) {
  if (!reconfirm || !schedule) return false;
  const day = schedule.required_at.slice(0, 10);
  // Persisted 16:00 and 18:00 notice schedules predate the D-1 12:00 notice and stay valid.
  return [`${day}T16:00:00+07:00`, `${day}T18:00:00+07:00`].includes(reconfirm.required_at) &&
    [schedule.reminder_at, `${day}T12:00:00+07:00`, `${day}T18:00:00+07:00`].includes(reconfirm.reminder_at) &&
    reconfirm.overdue_at === schedule.overdue_at;
}
async function reconfirmRetryKey(record, step) {
  const hash = await reconfirmRevision({ record:record.id, snapshot:reconfirmSnapshot(record.fields), step });
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
async function freshForDispatch(env, record, now, counters) {
  const original = await reconfirmRevision(reconfirmSnapshot(record.fields));
  const fresh = await findSessionBySessionId(env, sessionIdFromFields(env, record.fields));
  let reason = "";
  if (!fresh.ok || fresh.record.id !== record.id) reason = fresh.error || "canonical_session_unavailable";
  else if (!isReconfirmLifecycleState(sessionLifecycleState(env, fresh.record.fields)) || privateDepositConfirmationPending(env, fresh.record.fields)) return false;
  else if (original !== await reconfirmRevision(reconfirmSnapshot(fresh.record.fields)) || JSON.stringify(record.fields)!==JSON.stringify(fresh.record.fields)) reason = "canonical_snapshot_changed";
  else {
    const result = await checkReconfirmFreshness(env, fresh.record, { now, readChanges: async () => {
      const params = new URLSearchParams({ pageSize:"100", returnFieldsByFieldId:"true",
        filterByFormula:`{session_id}="${escapeFormula(sessionIdFromFields(env, fresh.record.fields))}"` });
      const result = await airtable(env, clean(env.AIRTABLE_TABLE_CUSTOMER_CHANGE_REQUESTS || "tblhQGfJc4GgiteZr"), `?${params}`);
      if (!result.ok || !Array.isArray(result.data?.records) || result.data.offset) throw new Error("changes_unavailable");
      return result.data.records;
    }});
    reason = result.action === "current" ? "" : result.reason;
    const schedule = buildReconfirmSchedule(sessionJobDate(env, fresh.record.fields));
    const reconfirm = reconfirmFromFields(env, fresh.record.fields, now);
    if (!reason && reconfirm && !isLegacyReconfirmSchedule(reconfirm, schedule) &&
        ["required_at","reminder_at","overdue_at"].some(k=>Date.parse(reconfirm[k])!==Date.parse(schedule?.[k]))) reason="reconfirm_schedule_superseded";
    if (!reason && result.resolved_at && reconfirm?.acknowledged_at && Date.parse(reconfirm.acknowledged_at)<Date.parse(result.resolved_at)) reason="reconfirm_ack_superseded";
    // One more read after resolution lookup; no send based on an earlier snapshot.
    if (!reason) {
      const verified = await findSessionBySessionId(env, sessionIdFromFields(env, fresh.record.fields));
      if (!verified.ok || JSON.stringify(verified.record.fields)!==JSON.stringify(fresh.record.fields)) reason="canonical_snapshot_changed";
      else record.fields=verified.record.fields;
    }
  }
  if (!reason) return true;
  counters.review_required = (counters.review_required || 0) + 1;
  (counters.reviews ||= []).push({ session_id:sessionIdFromFields(env, record.fields), action:"review_required", reason });
  // Return structured data review; do not send a speculative overdue alert or alter stale truth.
  return false;
}

// D-1 notice at 12:00, second model reminder at 16:00 and owner alert at 19:00. Older persisted 16:00/18:00 schedules remain readable.
// `guard` is only passed by guard v2; without it the behavior is exactly the legacy one.
async function runReconfirmSteps(env, record, reconfirm, now, counters, guard = null) {
  const requiredMs = Date.parse(reconfirm.required_at);
  const reminderMs = Date.parse(reconfirm.reminder_at);
  const overdueMs = Date.parse(reconfirm.overdue_at);
  const currentSchedule = buildReconfirmSchedule(sessionJobDate(env, record.fields || {}));
  const effectiveRequiredMs = Math.max(requiredMs, Date.parse(currentSchedule?.required_at));

  if (Number.isFinite(effectiveRequiredMs) && now >= effectiveRequiredMs && !reconfirm.notified_at) {
    if (!await freshForDispatch(env, record, now, counters)) return;
    const sent = await pushModelReconfirm(env, record, false);
    if (sent.ok) {
      const patched = await patchReconfirm(env, record, {
        status: now >= overdueMs ? "overdue" : "pending",
        notifiedAt: new Date(now).toISOString(),
      });
      if (patched.ok) { record.fields = patched.record.fields; counters.notified += 1; }
      else counters.errors += 1;
    } else if (guard) {
      const halted = await recordGuardedSendFailure(env, record, now, counters);
      if (halted) return;
    } else counters.errors += 1;
    reconfirm = reconfirmFromFields(env, record.fields || {}, now) || reconfirm;
  }

  if (Number.isFinite(reminderMs) && now >= reminderMs && now < overdueMs && !reconfirm.reminder_notified_at && reconfirm.status !== "acknowledged" && noticeAge(reconfirm, now) >= 2 * 3600000) {
    if (!await freshForDispatch(env, record, now, counters)) return;
    const sent = await pushModelReconfirm(env, record, true);
    if (sent.ok) {
      const patched = await patchReconfirm(env, record, {
        reminderNotifiedAt: new Date(now).toISOString(),
        followupStatus: "reminded",
        riskLevel: "normal",
      });
      if (patched.ok) { record.fields = patched.record.fields; counters.reminded += 1; }
      else counters.errors += 1;
    } else counters.errors += 1;
    reconfirm = reconfirmFromFields(env, record.fields || {}, now) || reconfirm;
  }

  if (Number.isFinite(overdueMs) && now >= overdueMs && !reconfirm.ops_alerted_at && reconfirm.status !== "acknowledged" && reconfirm.notified_at) {
    if (!await freshForDispatch(env, record, now, counters)) return;
    const alert = await sendOpsReconfirmOverdue(env, record, now);
    if (alert.ok) {
      const patched = await patchReconfirm(env, record, {
        status: "overdue",
        opsAlertedAt: new Date(now).toISOString(),
        followupStatus: "followup_required",
        riskLevel: "elevated",
        backupRequired: false,
      });
      if (patched.ok) { record.fields = patched.record.fields; counters.escalated += 1; }
      else counters.errors += 1;
    } else counters.errors += 1;
  }
}

// ---- Guard v2 -------------------------------------------------------------------------------------------------

// Read-only: lists ONLY sessions whose job date is the next ICT date, reads each assigned model once, and decides.
// Used by the guarded sweep and by the owner dry-run/preview, so the preview shows exactly what the sweep would do.
export async function collectReconfirmDecisions(env, { now = Date.now(), maxRecords = 300, lineTransportReady = null } = {}) {
  const target = nextIctDate(now);
  const names = sessionFields(env);
  const formula = `LEFT({${names.jobDate}}&"",10)="${escapeFormula(target)}"`;
  const listed = await listSessions(env, Math.max(1, Math.min(1000, Number(maxRecords) || 300)), formula);
  if (!listed.ok) return { ok: false, error: listed.error || "reconfirm_sessions_unavailable", target_date: target, items: [] };

  const transport = lineTransportReady === null ? Boolean(clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN || env.LINE_CHANNEL_ACCESS_TOKEN)) : lineTransportReady;
  const modelCache = new Map();
  const items = [];
  for (const record of listed.records) {
    const fields = record.fields || {};
    const modelRef = sessionModelRef(env, fields);
    // Cheap pre-check so we never read a Model for a job that will be skipped anyway.
    const pre = decideReconfirmAction({
      lifecycleState: sessionLifecycleState(env, fields), jobDate: sessionJobDate(env, fields), now,
      reconfirm: reconfirmFromFields(env, fields, now),
      followupStatus: fields?.[reconfirmFields(env).followupStatus],
      modelRef, model: { line_user_id: "" }, lineTransportReady: transport,
    });
    const ref = classifyModelRef(modelRef);
    let model = null;
    if (ref.status === "one" && (pre.action !== GUARD_ACTIONS.SKIP)) {
      if (!modelCache.has(ref.id)) {
        const read = await airtable(env, modelTable(env), `/${encodeURIComponent(ref.id)}`);
        modelCache.set(ref.id, read.ok ? { line_user_id: clean(read.data?.fields?.[clean(env.AT_MODELS__LINE_USER_ID || "line_user_id")]) } : null);
      }
      model = modelCache.get(ref.id);
    }
    const decision = decideReconfirmAction({
      lifecycleState: sessionLifecycleState(env, fields), jobDate: sessionJobDate(env, fields), now,
      reconfirm: reconfirmFromFields(env, fields, now),
      followupStatus: fields?.[reconfirmFields(env).followupStatus],
      modelRef, model, lineTransportReady: transport,
    });
    items.push({ record, decision });
  }
  return { ok: true, target_date: target, items };
}

async function runGuardedReconfirmSweep(env, { now, maxRecords }) {
  const counters = { processed: 0, notified: 0, reminded: 0, escalated: 0, errors: 0, skipped: 0, owner_actions: 0, review_required: 0, owner_destination_missing: 0, guard_v2: true };
  const collected = await collectReconfirmDecisions(env, { now, maxRecords });
  if (!collected.ok) return { ok: false, enabled: true, error: collected.error, ...counters };

  for (const { record, decision } of collected.items) {
    const fields = record.fields || {};
    if (!isReconfirmLifecycleState(sessionLifecycleState(env, fields)) ||
        privateDepositConfirmationPending(env, fields) || usesShortNotice(env, record)) { counters.skipped += 1; continue; }
    if (!await freshForDispatch(env, record, now, counters)) continue;
    if (decision.action === GUARD_ACTIONS.SKIP) { counters.skipped += 1; continue; }

    let reconfirm = reconfirmFromFields(env, fields, now);
    if (!reconfirm) {
      const schedule = buildReconfirmSchedule(sessionJobDate(env, fields));
      if (!schedule) { counters.review_required += 1; continue; }
      const persisted = await persistReconfirmSchedule(env, sessionIdFromFields(env, fields), schedule, record);
      if (!persisted.ok) { counters.errors += 1; continue; }
      record.fields = persisted.record.fields || {};
      reconfirm = reconfirmFromFields(env, record.fields, now);
    }
    if (!reconfirm || reconfirm.status === "acknowledged") { counters.skipped += 1; continue; }
    // Un-notified legacy (16:00/18:00) schedules are read as the current D-1 12:00 ICT schedule.
    const schedule = buildReconfirmSchedule(sessionJobDate(env, record.fields || {}));
    const requiredMs = Math.max(Date.parse(reconfirm.required_at), Date.parse(schedule?.required_at));
    if (Number.isFinite(requiredMs) && now < requiredMs) { counters.skipped += 1; continue; }

    counters.processed += 1;
    if (decision.action === GUARD_ACTIONS.SEND) {
      await runReconfirmSteps(env, record, reconfirm, now, counters, { modelRecordId: decision.model_record_id });
      continue;
    }
    await escalateToOwner(env, record, decision.action, decision.reason, now, counters);
  }
  return { ok: counters.errors === 0, enabled: true, ...counters };
}

async function escalateToOwner(env, record, kind, reason, now, counters) {
  const fields = record.fields || {};
  const destination = resolveOwnerDestination(env);
  if (!destination) { counters.owner_destination_missing += 1; return { ok: false, error: "owner_destination_missing" }; }
  const sent = await sendOwnerFallback(env, destination, {
    text: buildOwnerFallbackText({
      kind, reason,
      sessionId: sessionIdFromFields(env, fields) || record.id,
      jobDate: normalizeJobDate(sessionJobDate(env, fields)),
      modelName: sessionModelName(env, fields),
    }),
    sessionId: sessionIdFromFields(env, fields) || record.id,
    intent: kind === GUARD_ACTIONS.REVIEW_REQUIRED ? "model_reconfirm_review_required" : "model_reconfirm_owner_action",
  });
  if (!sent.ok) { counters.errors += 1; return sent; }
  const patched = await patchReconfirm(env, record, {
    followupStatus: kind === GUARD_ACTIONS.REVIEW_REQUIRED ? FOLLOWUP_REVIEW_REQUIRED : FOLLOWUP_OWNER_ACTION,
  });
  if (patched.ok) { record.fields = patched.record.fields; } else counters.errors += 1;
  if (kind === GUARD_ACTIONS.REVIEW_REQUIRED) counters.review_required += 1; else counters.owner_actions += 1;
  return { ok: true };
}

// A failed model send is counted in the existing followup_status field (`send_failed_N`).
// After MAX_SEND_ATTEMPTS the job stops retrying and goes to the owner as review_required.
async function recordGuardedSendFailure(env, record, now, counters) {
  const names = reconfirmFields(env);
  const failures = parseSendFailures(record.fields?.[names.followupStatus]) + 1;
  if (failures >= MAX_SEND_ATTEMPTS) {
    await escalateToOwner(env, record, GUARD_ACTIONS.REVIEW_REQUIRED, "send_failed_repeatedly", now, counters);
    return true;
  }
  const patched = await patchReconfirm(env, record, { followupStatus: sendFailureStatus(failures) });
  if (patched.ok) record.fields = patched.record.fields;
  counters.errors += 1;
  return false;
}

export async function sendOwnerFallback(env, destination, { text, sessionId = "", intent = "model_reconfirm_owner_action" } = {}) {
  const endpoint = clean(env.TELEGRAM_INTERNAL_SEND_URL);
  const token = clean(env.AUTH_SERVICE_EVENTS_TO_TELEGRAM || env.AUTH_SERVICE_STUDIO_TO_TELEGRAM);
  if (!endpoint || !token || !destination?.chat_id) return { ok: false, error: "owner_notify_config_missing" };
  const payload = {
    chat_id: destination.chat_id,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    source: "events-worker",
    intent,
  };
  if (sessionId) payload.session_id = sessionId;
  if (destination.thread_id) { payload.message_thread_id = destination.thread_id; payload.thread_id = destination.thread_id; }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { "content-type": "application/json", "x-internal-token": token },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    // Success only when Telegram itself confirms delivery, same contract as HYPE_JOB_DAILY.
    return response.ok && body?.telegram?.ok === true ? { ok: true } : { ok: false, error: `telegram_http_${response.status}` };
  } catch {
    return { ok: false, error: "telegram_transport_unavailable" };
  }
}

function enrichSessionWithReconfirm(session, reconfirm, offerAction = true) {
  const allowed = unique(Array.isArray(session?.allowed_actions) ? session.allowed_actions : []);
  const filtered = allowed.filter((action) => action !== ACK_RECONFIRM_ACTION);
  if (offerAction && shouldOfferReconfirmAction(session?.normalized_state || session?.state, reconfirm?.status)) {
    filtered.push(ACK_RECONFIRM_ACTION);
  }
  return {
    ...session,
    allowed_actions: unique(filtered),
    reconfirm,
    ...flatReconfirm(reconfirm),
  };
}

function flatReconfirm(reconfirm) {
  if (!reconfirm) return {};
  return {
    reconfirm_status: reconfirm.status,
    reconfirm_required_at: reconfirm.required_at,
    reconfirm_notified_at: reconfirm.notified_at,
    reconfirm_acknowledged_at: reconfirm.acknowledged_at,
    followup_status: reconfirm.followup_status,
    risk_level: reconfirm.risk_level,
    backup_required: reconfirm.backup_required,
  };
}

function reconfirmFields(env) {
  return {
    status: clean(env.AT_SESSIONS__RECONFIRM_STATUS || "reconfirm_status"),
    requiredAt: clean(env.AT_SESSIONS__RECONFIRM_REQUIRED_AT || "reconfirm_required_at"),
    reminderAt: clean(env.AT_SESSIONS__RECONFIRM_REMINDER_AT || "reconfirm_reminder_at"),
    overdueAt: clean(env.AT_SESSIONS__RECONFIRM_OVERDUE_AT || "reconfirm_overdue_at"),
    notifiedAt: clean(env.AT_SESSIONS__RECONFIRM_NOTIFIED_AT || "reconfirm_notified_at"),
    reminderNotifiedAt: clean(env.AT_SESSIONS__RECONFIRM_REMINDER_NOTIFIED_AT || "reconfirm_reminder_notified_at"),
    acknowledgedAt: clean(env.AT_SESSIONS__RECONFIRM_ACKNOWLEDGED_AT || "reconfirm_acknowledged_at"),
    followupStatus: clean(env.AT_SESSIONS__RECONFIRM_FOLLOWUP_STATUS || "reconfirm_followup_status"),
    riskLevel: clean(env.AT_SESSIONS__RECONFIRM_RISK_LEVEL || "reconfirm_risk_level"),
    backupRequired: clean(env.AT_SESSIONS__RECONFIRM_BACKUP_REQUIRED || "reconfirm_backup_required"),
    opsAlertedAt: clean(env.AT_SESSIONS__RECONFIRM_OPS_ALERTED_AT || "reconfirm_ops_alerted_at"),
  };
}

function sessionFields(env) {
  return {
    sessionId: clean(env.AT_SESSIONS__SESSION_ID || "session_id"),
    state: clean(env.AT_SESSIONS__STATE || "session_state"),
    status: clean(env.AT_SESSIONS__STATUS || "status"),
    jobDate: clean(env.AT_SESSIONS__JOB_DATE || "job_date"),
    modelRecordId: clean(env.AT_SESSIONS__MODEL_RECORD_ID || "Assigned Model"),
    modelName: clean(env.AT_SESSIONS__MODEL_NAME || "model_name"),
    startTime: clean(env.AT_SESSIONS__START_TIME || "start_time"),
  };
}

function reconfirmFromFields(env, fields, nowMs) {
  const names = reconfirmFields(env);
  const requiredAt = clean(fields?.[names.requiredAt]);
  const reminderAt = clean(fields?.[names.reminderAt]);
  const overdueAt = clean(fields?.[names.overdueAt]);
  if (!requiredAt || !reminderAt || !overdueAt) return null;
  const reconfirm = {
    status: clean(fields?.[names.status]),
    required_at: requiredAt,
    reminder_at: reminderAt,
    overdue_at: overdueAt,
    notified_at: clean(fields?.[names.notifiedAt]) || null,
    reminder_notified_at: clean(fields?.[names.reminderNotifiedAt]) || null,
    acknowledged_at: clean(fields?.[names.acknowledgedAt]) || null,
    ops_alerted_at: clean(fields?.[names.opsAlertedAt]) || null,
    followup_status: clean(fields?.[names.followupStatus]) || "none",
    risk_level: clean(fields?.[names.riskLevel]) || "normal",
    backup_required: truthy(fields?.[names.backupRequired]),
  };
  const currentSchedule = buildReconfirmSchedule(sessionJobDate(env, fields));
  if (!reconfirm.notified_at && !reconfirm.acknowledged_at && isLegacyReconfirmSchedule(reconfirm, currentSchedule)) {
    reconfirm.required_at = currentSchedule.required_at;
    reconfirm.reminder_at = currentSchedule.reminder_at;
  }
  if (reconfirm.followup_status === SHORT_NOTICE_SENT) {
    const start = Date.parse(fields[sessionFields(env).startTime] ?? reconfirmSnapshot(fields).start_time);
    if (Number.isFinite(start)) {
      reconfirm.required_at = new Date(start - SHORT_NOTICE_MS).toISOString();
      reconfirm.reminder_at = reconfirm.overdue_at = new Date(start).toISOString();
    }
  }
  reconfirm.status = reconfirm.status === "acknowledged" ? "acknowledged" : deriveReconfirmStatus(reconfirm, nowMs);
  return reconfirm;
}

async function persistReconfirmSchedule(env, sessionId, schedule, knownRecord = null) {
  const found = knownRecord ? { ok: true, record: knownRecord } : await findSessionBySessionId(env, sessionId);
  if (!found.ok || !found.record) return { ok: false, status: found.status || 404, error: found.error || "reconfirm_session_not_found" };
  const names = reconfirmFields(env);
  return patchSessionById(env, found.record.id, {
    [names.status]: schedule.status,
    [names.requiredAt]: schedule.required_at,
    [names.reminderAt]: schedule.reminder_at,
    [names.overdueAt]: schedule.overdue_at,
    [names.followupStatus]: "none",
    [names.riskLevel]: "normal",
    [names.backupRequired]: false,
  });
}

async function patchReconfirm(env, record, patch) {
  const fresh = await findSessionBySessionId(env, sessionIdFromFields(env, record.fields));
  if (!fresh.ok || fresh.record.id !== record.id ||
      await reconfirmRevision(reconfirmSnapshot(fresh.record.fields)) !== await reconfirmRevision(reconfirmSnapshot(record.fields)) ||
      sessionLifecycleState(env, fresh.record.fields) !== sessionLifecycleState(env, record.fields) ||
      clean(fresh.record.fields?.[reconfirmFields(env).acknowledgedAt]) !== clean(record.fields?.[reconfirmFields(env).acknowledgedAt]))
    return { ok: false, error: "reconfirm_snapshot_changed" };
  const names = reconfirmFields(env);
  const fields = {};
  if (patch.status !== undefined) fields[names.status] = patch.status;
  if (patch.notifiedAt !== undefined) fields[names.notifiedAt] = patch.notifiedAt;
  if (patch.reminderNotifiedAt !== undefined) fields[names.reminderNotifiedAt] = patch.reminderNotifiedAt;
  if (patch.opsAlertedAt !== undefined) fields[names.opsAlertedAt] = patch.opsAlertedAt;
  if (patch.followupStatus !== undefined) fields[names.followupStatus] = patch.followupStatus;
  if (patch.riskLevel !== undefined) fields[names.riskLevel] = patch.riskLevel;
  if (patch.backupRequired !== undefined) fields[names.backupRequired] = patch.backupRequired;
  return patchSessionById(env, record.id, fields);
}

async function findSessionBySessionId(env, sessionId) {
  const id = clean(sessionId);
  if (!id) return { ok: false, status: 400, error: "session_id_required" };
  const names = sessionFields(env);
  const params = new URLSearchParams({ pageSize: "2", filterByFormula: `{${names.sessionId}}="${escapeFormula(id)}"` });
  const result = await airtable(env, sessionTable(env), `?${params.toString()}`);
  if (!result.ok) return result;
  if (result.data?.offset || (result.data?.records || []).length > 1) return { ok: false, status: 409, error: "session_ambiguous" };
  const record = result.data?.records?.[0];
  return record ? { ok: true, status: 200, record: { id: record.id, createdTime: record.createdTime, fields: record.fields || {} } } : { ok: false, status: 404, error: "session_not_found" };
}

async function listSessions(env, maxRecords, filterByFormula = "") {
  const records = [];
  let offset = "";
  while (records.length < maxRecords) {
    const params = new URLSearchParams({ pageSize: String(Math.min(100, maxRecords - records.length)) });
    if (offset) params.set("offset", offset);
    if (filterByFormula) params.set("filterByFormula", filterByFormula);
    const result = await airtable(env, sessionTable(env), `?${params.toString()}`);
    if (!result.ok) return { ok: false, status: result.status, error: result.error, records };
    records.push(...(result.data?.records || []).map((record) => ({ id: record.id, createdTime: record.createdTime, fields: record.fields || {} })));
    offset = clean(result.data?.offset);
    if (!offset) break;
  }
  return { ok: true, records };
}

async function patchSessionById(env, recordId, fields) {
  const result = await airtable(env, sessionTable(env), `/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    body: JSON.stringify({ fields, typecast: true }),
  });
  if (!result.ok) return result;
  return { ok: true, status: 200, record: { id: result.data?.id || recordId, fields: result.data?.fields || {} } };
}

export async function sendModelNewJobNotification(env, sessionIdValue) {
  const sessionId = clean(sessionIdValue);
  if (!sessionId) return { ok: false, error: "session_id_required" };

  const found = await findSessionBySessionId(env, sessionId);
  if (!found.ok || !found.record) return { ok: false, error: found.error || "session_not_found" };
  const fields = found.record.fields || {};
  if (privateThirtyPercentDeposit(fields)) {
    return { ok: true, skipped: true, reason: "deposit_approval_owns_confirmation_delivery" };
  }
  const state = sessionLifecycleState(env, fields);
  if (!["confirmed", "assigned"].includes(state)) {
    return { ok: true, skipped: true, reason: "session_not_assigned" };
  }

  const names = sessionFields(env);
  const assigned = fields[names.modelRecordId];
  const modelRecordId = Array.isArray(assigned)
    ? clean(typeof assigned[0] === "object" ? assigned[0]?.id : assigned[0])
    : clean(typeof assigned === "object" ? assigned?.id : assigned);
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(modelRecordId)) {
    return { ok: false, error: "assigned_model_unavailable" };
  }

  const model = await airtable(env, modelTable(env), `/${encodeURIComponent(modelRecordId)}`);
  if (!model.ok) return { ok: false, error: "assigned_model_unavailable" };
  const modelFields = model.data?.fields || {};
  const lineUserId = clean(modelFields[clean(env.AT_MODELS__LINE_USER_ID || "line_user_id")]);
  const lineToken = clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN || env.LINE_CHANNEL_ACCESS_TOKEN);
  const telegramUserId = clean(modelFields[clean(env.AT_MODELS__TELEGRAM_USER_ID || "telegram_user_id")]);
  const telegramVerified = normalizeWord(modelFields[clean(env.AT_MODELS__TELEGRAM_VERIFICATION_STATUS || "telegram_verification_status")]) === "verified";
  const message = "MY MODEL · มีงานใหม่\nเปิด MY MODEL เพื่อตรวจรายละเอียดและดำเนินการ";
  const modelAppUrl = buildModelJobBoardBroadcastLink({ source: "model_new_job_notification" });
  let lineFailure = "model_line_identity_or_transport_missing";

  if (/^U[0-9a-f]{32}$/i.test(lineUserId) && lineToken) {
    try {
      const messages = [{
        type: "template",
        altText: "MY MODEL · มีงานใหม่",
        template: {
          type: "buttons",
          text: "มีงานใหม่รอให้ตรวจในแอป",
          actions: [{
            type: "uri",
            label: "เปิด MY MODEL",
            uri: modelAppUrl,
          }],
        },
      }];
      const response = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: { authorization: `Bearer ${lineToken}`, "content-type": "application/json" },
        body: JSON.stringify({ to: lineUserId, messages }),
      });
      if (response.ok) return { ok: true, channel: "line" };
      lineFailure = `line_push_http_${response.status}`;
    } catch {
      lineFailure = "line_push_unavailable";
    }
  }

  if (telegramVerified && /^[0-9]{5,20}$/.test(telegramUserId)) {
    const configuredEndpoint = clean(env.TELEGRAM_INTERNAL_SEND_URL);
    const telegramBase = clean(env.TELEGRAM_WORKER_BASE || env.TELEGRAM_WORKER_BASE_URL).replace(/\/+$/, "");
    const endpoint = configuredEndpoint || (telegramBase ? `${telegramBase}/telegram/internal/send` : "");
    const token = clean(env.AUTH_SERVICE_EVENTS_TO_TELEGRAM || env.AUTH_SERVICE_STUDIO_TO_TELEGRAM);
    if (endpoint && token) {
      const telegramText = `MY MODEL · มีงานใหม่\nเปิด <a href="${escapeHtml(modelAppUrl)}">MY MODEL</a> เพื่อตรวจรายละเอียดและดำเนินการ`;
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", "x-internal-token": token },
          body: JSON.stringify({
            chat_id: telegramUserId,
            text: telegramText,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            source: "events-worker",
            intent: "model_new_job_fallback",
            session_id: sessionId,
          }),
        });
        if (response.ok) return { ok: true, channel: "telegram", fallback_reason: lineFailure };
        return { ok: false, error: "model_notification_delivery_failed", line_reason: lineFailure, telegram_status: response.status };
      } catch {
        return { ok: false, error: "model_notification_delivery_failed", line_reason: lineFailure, telegram_reason: "telegram_transport_unavailable" };
      }
    }
  }

  return { ok: false, error: "model_notification_delivery_failed", line_reason: lineFailure, telegram_reason: "verified_telegram_unavailable" };
}

export async function pushModelReconfirm(env, sessionRecord, reminder, shortStart = null) {
  const lineUserId = await resolveModelLineUserId(env, sessionRecord.fields || {});
  if (!lineUserId) return { ok: false, error: "model_line_user_id_missing" };
  const token = clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN || env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) return { ok: false, error: "model_line_channel_access_token_missing" };

  const fields = sessionRecord.fields || {};
  const modelName = sessionModelName(env, fields) || "Model";
  const date = sessionJobDate(env, fields) || "วันพรุ่งนี้";
  const time = shortStart === null ? "" : new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(shortStart);
  const text = shortStart !== null
    ? `MY MODEL · เตือนก่อนเริ่มงาน
งานวันที่ ${date} เวลา ${time} น.
เปิด MY MODEL เพื่อเช็กเวลาและจุดนัด แล้วกด “รับทราบงานแล้ว”`
    : reminder
    ? `MY MODEL · Reminder\n${modelName} ยังไม่มีหลักฐานการกดรับทราบรายละเอียดล่าสุดของงานวันที่ ${date}\nกรุณาเปิด MY MODEL และกด “รับทราบงานแล้ว”`
    : `MY MODEL · งานของคุณพรุ่งนี้\nงานวันที่ ${date}\nกรุณาเปิด MY MODEL เพื่อตรวจรายละเอียดและกด “รับทราบงานแล้ว”`;
  // Open the authenticated Model dashboard. A URI action is navigation only:
  // acknowledgement remains an explicit action after the Model reads the job.
  // Keep the existing notice separate so variable text cannot exceed the
  // buttons template's shorter text limit.
  // Canonical TH: myModel.reconfirm.open/cardAlt/cardBody in
  // MMD-Prive/mmd-i18n/assets/i18n/i18n.dict.js. Inline server-side copies
  // keep reminder delivery independent of a runtime CDN request.
  const messages = [{ type: "text", text }, {
    type: "template",
    altText: "เปิด MY MODEL เพื่อตรวจรายละเอียดและรับทราบงาน",
    template: {
      type: "buttons",
      text: "ตรวจรายละเอียดงาน แล้วกด “รับทราบงานแล้ว” ใน MY MODEL",
      actions: [{
        type: "uri",
        label: "เปิด MY MODEL",
        uri: "https://www.mmdbkk.com/sigil/model/dashboard",
      }],
    },
  }];

  if (stepsOn(env) && shortStart === null) {
    // Every job button on: one card that opens the job page. Without it, keep the notice above.
    const model = classifyModelRef(sessionModelRef(env, fields)), clock = clean(fields.start_time);
    const start = Date.parse(/^\d{1,2}:\d{2}$/.test(clock) ? `${date}T${clock.padStart(5, "0")}:00+07:00` : clock);
    if (model.status === "one" && start > Date.now()) try {
      const link = await createTapLink(env, { sessionId: sessionIdFromFields(env, fields), modelId: model.id, kind: "ack", start, expected: start, world: worldOf(clean(fields.model_work_lane)) }, Date.now());
      messages.splice(0, messages.length, checkinMessage("ack", link, new Intl.DateTimeFormat("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(start)));
    } catch { /* The ordinary notice still goes out. */ }
  }

  const response = await fetch("https://api.line.me/v2/bot/message/push", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "X-Line-Retry-Key": await reconfirmRetryKey(sessionRecord, shortStart !== null ? "short_notice" : reminder ? "reminder" : "notice") },
    body: JSON.stringify({ to: lineUserId, messages }),
  });
  return response.ok || response.status === 409 && response.headers.has("x-line-accepted-request-id") ? { ok: true } : { ok: false, error: `line_push_http_${response.status}` };
}

async function sendOpsReconfirmOverdue(env, sessionRecord, now) {
  const destination = resolveOwnerDestination(env);
  if (!destination) return { ok: false, error: "owner_destination_missing" };

  const fields = sessionRecord.fields || {};
  const sessionId = sessionIdFromFields(env, fields) || sessionRecord.id;
  const modelName = sessionModelName(env, fields) || "Model";
  const jobDate = sessionJobDate(env, fields) || "-";
  const text = [
    "⚠️ <b>Reconfirm Overdue</b>",
    `Model: <b>${escapeHtml(modelName)}</b>`,
    `Job date: <b>${escapeHtml(jobDate)}</b>`,
    `Session: <code>${escapeHtml(sessionId)}</code>`,
    "",
    "ยังไม่มีหลักฐานการรับทราบรายละเอียดล่าสุดในระบบหลังส่งคำขอ reconfirm",
    "กรุณาติดตาม Model และเฝ้าดูความเสี่ยง / เตรียมแผนสำรองหากยังไม่มีการตอบกลับ",
    "งานยังไม่ถูกยกเลิก และยังไม่แจ้งลูกค้าว่างานมีปัญหา",
  ].join("\n");

  const revision=await reconfirmRevision(reconfirmSnapshot(fields));
  const schedule=buildReconfirmSchedule(sessionJobDate(env,fields));
  return sendReconfirmOwnerOnce(env,{destination,sessionId,overdueAt:schedule?.overdue_at,revision,text,now,validate:async()=>{
    const fresh=await findSessionBySessionId(env,sessionId);
    const current=fresh.record?.fields||{};
    return fresh.ok&&fresh.record.id===sessionRecord.id&&RECONFIRM_LIFECYCLE_STATES.has(sessionLifecycleState(env,current))&&
      !clean(current[reconfirmFields(env).acknowledgedAt])&&
      await reconfirmRevision(reconfirmSnapshot(current))===revision;
  }});
}

export async function resolveModelLineUserId(env, sessionFieldsValue) {
  const ref = classifyModelRef(sessionModelRef(env, sessionFieldsValue));
  if (ref.status !== "one") return "";
  const recordId = ref.id;
  const result = await airtable(env, modelTable(env), `/${encodeURIComponent(recordId)}`);
  if (!result.ok) return "";
  const modelFields = result.data?.fields || {};
  const lineField = clean(env.AT_MODELS__LINE_USER_ID || "line_user_id");
  return clean(modelFields?.[lineField]);
}

async function airtable(env, table, suffix = "", init = {}) {
  const baseId = clean(env.AIRTABLE_BASE_ID);
  const apiKey = clean(env.AIRTABLE_API_KEY);
  if (!baseId || !apiKey || !table) return { ok: false, status: 503, error: "reconfirm_storage_not_ready" };
  let response;
  try { response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}${suffix}`, {
    ...init,
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  } catch { return { ok: false, status: 503, error: "reconfirm_storage_request_failed" }; }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const type = clean(data?.error?.type || data?.error);
    const message = clean(data?.error?.message);
    const schema = response.status === 422 || /unknown field|field.*not found/i.test(`${type} ${message}`);
    return { ok: false, status: schema ? 503 : response.status, error: schema ? "reconfirm_schema_not_ready" : "reconfirm_storage_request_failed", detail: data };
  }
  return { ok: true, status: response.status, data };
}

function sessionTable(env) { return clean(env.AIRTABLE_TABLE_SESSIONS || SESSION_TABLE_DEFAULT); }
function modelTable(env) { return clean(env.AIRTABLE_TABLE_MODELS || MODEL_TABLE_DEFAULT); }
function sessionIdFromFields(env, fields) { return clean(fields?.[sessionFields(env).sessionId]); }
function sessionJobDate(env, fields) { return clean(fields?.[sessionFields(env).jobDate] || fields?.service_date || fields?.date); }
function sessionModelName(env, fields) { return clean(fields?.[sessionFields(env).modelName] || fields?.["Model Name"]); }
function sessionModelRef(env, fields) {
  if (Object.prototype.hasOwnProperty.call(fields || {}, CANONICAL_MODEL_FIELD)) {
    const value = fields[CANONICAL_MODEL_FIELD];
    const ids = canonicalModelIds({ fields });
    // A present canonical link is authoritative, including empty/invalid values.
    // Give the existing guard an invalid reference instead of a usable legacy one.
    return Array.isArray(value) && ids.length === value.length && new Set(ids).size === ids.length
      ? ids : "invalid_canonical_model";
  }
  return fields?.[sessionFields(env).modelRecordId];
}
function sessionLifecycleState(env, fields) {
  return readReconfirmLifecycle(env,fields);
}
function isReconfirmLifecycleState(value) { return RECONFIRM_LIFECYCLE_STATES.has(normalizeWord(value)); }

function mergeJsonResponse(response, original, additions) {
  return jsonLike(response, { ...original, ...additions }, response.status);
}

function jsonLike(response, payload, status = response.status || 200) {
  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(payload), { status, headers });
}

function normalizePath(pathname) {
  const value = String(pathname || "/").replace(/\/{2,}/g, "/");
  return value.length > 1 ? value.replace(/\/+$/g, "") : value;
}
function normalizeWord(value) { return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
function clean(value) { return String(value ?? "").trim(); }
function unique(values) { return [...new Set((values || []).map((value) => clean(value)).filter(Boolean))]; }
function truthy(value) { return value === true || ["true", "1", "yes", "y"].includes(normalizeWord(value)); }
function escapeFormula(value) { return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"'); }
function escapeHtml(value) { return clean(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

