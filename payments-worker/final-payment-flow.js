import { customerChoiceTerms } from "./customer-choice-terms.js";
import { readCuratedPaymentTerms, hasFinishedCuratedWork } from "../shared/curated-payment-terms.mjs";
import { requestSessionPaidProjection } from './session-paid-projection.js';
import { stablePaymentRef } from "./unified-payment-proof.js";
import { formulaValue, httpError } from "./lib/payment-primitives.js";
import { BALANCE_FIELDS, readVerifiedSessionBalance, balancePayment } from "./verified-session-balance.js";
import {sessionCreditIdentity,sessionNeedsCreditRead,creditActorRequest} from './double-moment-balance.js';
import {sessionBalanceView} from '../shared/session-balance-view.mjs';
import { pairedFirstId, pairedSecond } from '../shared/paired-job.mjs';

const AIRTABLE_API = "https://api.airtable.com/v0";

export const FINAL_PAYMENT_ACTIVATE_PATH = "/v1/internal/payments/final/activate";
export const FINAL_PAYMENT_STATUS_PATH = "/v1/internal/payments/final/status";
export const VERIFIED_BALANCE_PATH = "/v1/internal/payments/balance";
export const VERIFIED_REPORT_PATH = "/v1/internal/payments/report";

const PAYMENT_FIELDS = Object.freeze({
  paymentRef: "fldOO6SY49iDw8VBZ",
  sessionId: "fld2wdhBvc8xrV6y5",
  amount: "fldvCSwrUW8OMAooS",
  paymentStatus: "fldEJ1hmm7KwWuI6q",
  paymentMethod: "fldsblzIn0wzan3c9",
  notes: "fldjsZIKoJPawlb2u",
  verificationStatus: "fldJ7a0Ube9F0bmRy",
  intentStatus: "fld04fr3bRJTohO6y",
  createdAt: "flduxcPpowBxEZSLu",
  paymentStage: "fldrr9g8ZZjqAbdKQ",
  paymentType: "fldydUWHhqVLMkNSC",
});

const FINAL_WAITING_STATES = new Set(["arrived", "met_customer", "final_payment_pending"]);
const BEFORE_ARRIVAL_STATES = new Set(["pending_confirmation", "offered", "confirmed", "preparing", "en_route", "nearby"]);

export function isFinalPaymentFlowRequest(path, method) {
  const normalized = normalizePath(path);
  return String(method || "GET").toUpperCase() === "POST"
    && [FINAL_PAYMENT_ACTIVATE_PATH, FINAL_PAYMENT_STATUS_PATH, VERIFIED_BALANCE_PATH, VERIFIED_REPORT_PATH].includes(normalized);
}

export async function handleFinalPaymentFlow(request, env = {}) {
  if (!(await serviceAuthed(request, env))) {
    return json({ ok: false, error: "service_auth_required", authority: "payments-worker" }, 401);
  }

  const path = normalizePath(new URL(request.url).pathname);
  const body = await request.json().catch(() => null);
  const sessionId = clean(body?.session_id, 220);
  if (!sessionId) return json({ ok: false, error: "session_id_required", authority: "payments-worker" }, 400);

  let balanceStage = "session_lookup";
  try {
    if (path === VERIFIED_BALANCE_PATH || path === VERIFIED_REPORT_PATH) {
      if (!body || Object.keys(body).length !== 1 || typeof body.session_id !== 'string' || !/^[-\w]{1,220}$/.test(body.session_id)) return json({ok:false,error:'invalid_balance_request'},400);
      const session = await findSession(env, sessionId, true);
      if (!session?.id) throw httpError(404, 'session_not_found');
      if(path===VERIFIED_REPORT_PATH){
        const ns=env.SESSION_PAID_PROJECTION_COORDINATOR;
        if(!ns?.get||!ns.idFromName)return json({ok:false,error:'report_unavailable',balance:null},503);
        const response=await ns.get(ns.idFromName('session:'+sessionId)).fetch('https://projection.internal/report',{method:'POST',body:JSON.stringify({session_id:sessionId})});
        const data=await response.json();
        if(!response.ok||data.status!=='verified')return json({ok:false,error:'report_unavailable',balance:null},503);
        return json({ok:true,authority:'payments-worker',balance:sessionBalanceView(data.balance,sessionId)});
      }
      balanceStage = "payment_ledger";
      const summary = await readVerifiedSessionBalance(env, session, (stage) => {
        balanceStage = stage;
      });
      balanceStage = "response_projection";
      const balance = sessionBalanceView(summary, sessionId);
      return json({ok:true,authority:'payments-worker',balance});
    }
    if (path === FINAL_PAYMENT_ACTIVATE_PATH) {
      const intent = await ensureFinalPaymentIntent(env, sessionId);
      return json({ ok: true, authority: "payments-worker", ...intent });
    }

    // The second model asks about the customer's bill, and only that model's own work moves on.
    const pairedId = clean(body?.paired_session_id, 220);
    if (pairedId) {
      const paired = await findSession(env, pairedId, true);
      const first = await findSession(env, sessionId, true);
      if (pairedFirstId(paired?.fields) !== sessionId || pairedSecond(first?.fields)?.session_id !== pairedId) {
        throw httpError(409, "paired_job_changed");
      }
    }
    const snapshot = await finalPaymentSnapshot(env, sessionId);
    if (snapshot.final_payment_confirmed) {
      await promoteFinalPaymentLifecycle(env, pairedId || sessionId);
    }
    return json({ ok: true, authority: "payments-worker", ...snapshot });
  } catch (error) {
    if (path === VERIFIED_BALANCE_PATH) {
      const knownCodes = [
        "airtable_not_ready", "balance_ledger_unavailable",
        "balance_ledger_pagination_invalid", "balance_ledger_incomplete",
        "balance_payment_client_mismatch", "credit_session_fields_conflict", "credit_session_identity_unconfirmed",
        "credit_session_lane_conflict", "credit_authority_unavailable",
      ];
      const requestId = request.headers.get("x-request-id");
      console.warn(JSON.stringify({
        event: "verified_balance_read_failed",
        stage: balanceStage,
        status: Number(error?.status || 500),
        code: knownCodes.includes(error?.message) ? error.message : "unclassified",
        ...(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId || "")
          ? { request_id: requestId }
          : {}),
      }));
    }
    return json({
      ok: false,
      ...(path===VERIFIED_REPORT_PATH?{balance:null}:{}),
      error: clean(error?.message || error || "final_payment_flow_failed", 300),
      authority: "payments-worker",
    }, Number(error?.status || 500));
  }
}

export async function ensureFinalPaymentIntent(env, sessionId) {
  const session=await findSession(env,sessionId,true);
  if(!session?.id)throw httpError(404,'session_not_found');
  if(sessionNeedsCreditRead(env,session)){
    const result=await creditActorRequest(env,sessionCreditIdentity(session),'final-intent');
    await refreshFinalPaymentBalanceCache(env,sessionId);
    return result;
  }
  return ensureFinalPaymentIntentUnlocked(env,sessionId);
}

export async function refreshFinalPaymentBalanceCache(env,sessionId){
  const session=await findSession(env,sessionId,true);
  if(!session?.id)throw httpError(404,'session_not_found');
  const summary=await readVerifiedSessionBalance(env,session);
  await syncDerivedBalance(env,session.id,summary);
  return summary;
}

export async function ensureFinalPaymentIntentUnlocked(env, sessionId, beforeCreate=null) {
  requireAirtable(env);
  const session = await findSession(env, sessionId, true);
  if (!session?.id) throw httpError(404, "session_not_found");

  const collection = readCuratedPaymentTerms(session.fields);
  if (collection?.balance_due_when === "after_work" && !hasFinishedCuratedWork(session.fields, env)) {
    throw httpError(409, "curated_balance_due_after_work");
  }
  const summary = await readVerifiedSessionBalance(env, session);
  const balance = summary.remaining_amount_thb;
  if (balance > 0 && summary.verified_deposit_thb <= 0) throw httpError(409, "verified_deposit_required");

  const paymentRef = await stablePaymentRef(sessionId, "final");
  const existing = await findPaymentByRef(env, paymentRef, true);
  if (existing?.id) {
    const snapshot = paymentSnapshot(existing);
    if (["cancelled", "canceled", "void", "failed", "rejected"].includes(balancePayment(existing, env).status)) throw httpError(409, "final_payment_not_payable");
    if (snapshot.session_id !== sessionId) throw httpError(409, "final_payment_session_mismatch");
    if (snapshot.stage !== "final") throw httpError(409, "final_payment_stage_mismatch");
    if (paymentVerified(existing) && balance > 0) throw httpError(409, "balance_after_final_review_required");
    if (!paymentVerified(existing) && (!(snapshot.amount_thb > 0) || Math.abs(snapshot.amount_thb - balance) > 0.009)) {
      throw httpError(409, "final_payment_amount_mismatch");
    }
    if(!beforeCreate)await syncDerivedBalance(env, session.id, summary);
    return {
      schema: "final_payment_intent_v1",
      activated: true,
      idempotent: true,
      session_id: sessionId,
      payment_ref: paymentRef,
      payment_stage: "final",
      amount_due_thb: balance,
      final_payment_confirmed: paymentVerified(existing),
    };
  }

  if (!(balance > 0)) {
    const verifiedFull = summary.records.some(record => record.verified && record.stage === "full");
    if (!verifiedFull) throw httpError(409, "no_amount_due");
    if(!beforeCreate)await syncDerivedBalance(env, session.id, summary);
    return {
      schema: "final_payment_intent_v1",
      activated: true,
      idempotent: true,
      session_id: sessionId,
      payment_ref: null,
      payment_stage: "full",
      amount_due_thb: 0,
      final_payment_confirmed: true,
      already_paid_in_full: true,
    };
  }
  if(beforeCreate)await beforeCreate();
  const now = new Date().toISOString();
  const created = await createRecord(env, paymentsTable(env), {
    [field(env.AT_PAYMENTS__PAYMENT_REF, PAYMENT_FIELDS.paymentRef)]: paymentRef,
    [PAYMENT_FIELDS.sessionId]: sessionId,
    [field(env.AT_PAYMENTS__AMOUNT, PAYMENT_FIELDS.amount)]: balance,
    [field(env.AT_PAYMENTS__PAYMENT_STATUS, PAYMENT_FIELDS.paymentStatus)]: "Pending",
    [field(env.AT_PAYMENTS__PAYMENT_METHOD, PAYMENT_FIELDS.paymentMethod)]: "PromptPay",
    [field(env.AT_PAYMENTS__NOTES, PAYMENT_FIELDS.notes)]: "Final balance based on verified session payments and applied credits.",
    [field(env.AT_PAYMENTS__VERIFICATION_STATUS, PAYMENT_FIELDS.verificationStatus)]: "pending_review",
    [field(env.AT_PAYMENTS__PAYMENT_INTENT_STATUS, PAYMENT_FIELDS.intentStatus)]: "Pending Confirmation",
    [field(env.AT_PAYMENTS__CREATED_AT, PAYMENT_FIELDS.createdAt)]: now,
    [PAYMENT_FIELDS.paymentStage]: "final",
    [PAYMENT_FIELDS.paymentType]: "final",
  });

  if(!beforeCreate)await syncDerivedBalance(env, session.id, summary);
  return {
    schema: "final_payment_intent_v1",
    activated: true,
    idempotent: false,
    session_id: sessionId,
    payment_ref: paymentRef,
    payment_stage: "final",
    amount_due_thb: balance,
    final_payment_confirmed: false,
    payment_record_id: created?.id || null,
  };
}

export async function finalPaymentSnapshot(env, sessionId) {
  const paymentRef = await stablePaymentRef(sessionId, "final");
  const payment = await findPaymentByRef(env, paymentRef, true);
  if (!payment?.id) {
    // A customer-chosen full payment settles the original Public checkout;
    // there is no final intent to find or create. Only verified ledger money
    // can confirm the work gate.
    const session = await findSession(env, sessionId, true);
    if (session?.id && customerChoiceTerms(session.fields, env)) {
      const summary = await readVerifiedSessionBalance(env, session);
      const verifiedFull = summary.records.some(record => record.verified && record.stage === "full");
      if (verifiedFull && summary.verified_paid_thb >= summary.total_amount_thb && summary.remaining_amount_thb <= 0) {
        return {
          schema: "final_payment_status_v1",
          session_id: sessionId,
          payment_ref: paymentRef,
          payment_stage: "full",
          intent_exists: false,
          final_payment_confirmed: true,
          final_payment_status: "final_payment_confirmed",
        };
      }
    }
    return {
      schema: "final_payment_status_v1",
      session_id: sessionId,
      payment_ref: paymentRef,
      payment_stage: "final",
      intent_exists: false,
      final_payment_confirmed: false,
    };
  }
  const snapshot = paymentSnapshot(payment);
  if (snapshot.session_id !== sessionId) throw httpError(409, "final_payment_session_mismatch");
  return {
    schema: "final_payment_status_v1",
    session_id: sessionId,
    payment_ref: paymentRef,
    payment_stage: "final",
    amount_due_thb: snapshot.amount_thb,
    intent_exists: true,
    final_payment_confirmed: paymentVerified(payment),
    final_payment_status: paymentVerified(payment) ? "final_payment_confirmed" : "final_payment_pending",
  };
}

export async function reconcileReviewedFinalPayment(request, response, env = {}) {
  if (!response?.ok) return response;
  const body = await request.clone().json().catch(() => null);
  const decision = code(body?.decision);
  const stage = code(body?.payment_stage || body?.stage || body?.payment_type);
  const sessionId = clean(body?.session_id, 220);
  if (!new Set(["approve", "approved"]).has(decision) || !["final", "full"].includes(stage) || !sessionId) return response;

  const payload = await response.clone().json().catch(() => null);
  if (!payload?.ok) return response;
  // A job paid in one bill before the work has no final bill whose approval would open "start work".
  const opensFirst = stage !== "full" || await fullPaymentOpensWork(env, sessionId).catch(() => false);
  try {
    await promoteSecondModel(env, sessionId, stage);
    if (!opensFirst) return response;
    const lifecycle = await promoteFinalPaymentLifecycle(env, sessionId);
    return rebuildJson(response, { ...payload, final_payment_lifecycle: lifecycle });
  } catch (error) {
    return json({
      ok: false,
      authority: "payments-worker",
      error: "final_payment_lifecycle_reconcile_failed",
      detail: clean(error?.message || error, 300),
      payment_review_committed: true,
      session_id: sessionId,
    }, 502);
  }
}

// The same approval opens "start work" for the second model, who may have arrived first.
async function promoteSecondModel(env, sessionId, stage) {
  const first = await findSession(env, sessionId, true).catch((error) => { if (stage === "full") return null; throw error; });
  const second = pairedSecond(first?.fields);
  if (!second) return;
  const record = await findSession(env, second.session_id, false);
  if (!record?.id) return;
  const state = code(record.fields?.[resolveLifecycleField(record.fields || {})]);
  if (!(stage === "full" ? ["met_customer", "final_payment_pending"] : [...FINAL_WAITING_STATES]).includes(state)) return;
  if ((await finalPaymentSnapshot(env, sessionId)).final_payment_confirmed) await promoteFinalPaymentLifecycle(env, second.session_id);
}

async function fullPaymentOpensWork(env, sessionId) {
  const session = await findSession(env, sessionId, true);
  if (!session?.id || customerChoiceTerms(session.fields, env)?.balance_due_when !== "before_start") return false;
  // Earlier, meeting the customer opens it; later, the money is recorded and the job keeps its place.
  const current = await findSession(env, sessionId, false);
  const state = code(current?.fields?.[resolveLifecycleField(current?.fields || {})]);
  if (!["met_customer", "final_payment_pending"].includes(state)) return false;
  return (await finalPaymentSnapshot(env, sessionId)).final_payment_confirmed === true;
}

export async function promoteFinalPaymentLifecycle(env, sessionId) {
  const session = await findSession(env, sessionId, false);
  if (!session?.id) throw httpError(404, "session_not_found");
  const sessionFields = session.fields || {};
  const lifecycleField = resolveLifecycleField(sessionFields);
  const current = code(sessionFields[lifecycleField]);
  if (readCuratedPaymentTerms(sessionFields)?.balance_due_when === "after_work" && hasFinishedCuratedWork(sessionFields, env)) {
    // Verification belongs to Payments. A payment after the job cannot rewind the work lifecycle.
    return { ok: true, session_id: sessionId, state: current, session_updated: false, job_updated: false };
  }
  if (BEFORE_ARRIVAL_STATES.has(current)) {
    // Paid early: the money is recorded, and the job still has to go through travel and meeting.
    return { ok: true, session_id: sessionId, state: current, session_updated: false, job_updated: false, waiting_for_arrival: true };
  }
  if (current && current !== "final_payment_confirmed" && !FINAL_WAITING_STATES.has(current)) {
    throw httpError(409, "final_payment_lifecycle_conflict");
  }
  if (current !== "final_payment_confirmed") {
    await patchRecord(env, sessionsTable(env), session.id, {
      [lifecycleField]: "final_payment_confirmed",
    });
  }

  let jobUpdated = false;
  const job = await findBySessionId(env, jobsTable(env), sessionId, false).catch(() => null);
  // Sessions holds the work state. A Jobs row is only mirrored when it carries a `status` value:
  // Airtable refuses the whole write (422) for a column the table does not have.
  if (job?.id) {
    const jobState = code(job.fields?.status);
    if (FINAL_WAITING_STATES.has(jobState) || jobState === "final_payment_confirmed") {
      if (jobState !== "final_payment_confirmed") {
        await patchRecord(env, jobsTable(env), job.id, {
          status: "final_payment_confirmed",
        });
      }
      jobUpdated = true;
    }
  }
  return {
    ok: true,
    session_id: sessionId,
    state: "final_payment_confirmed",
    session_updated: current !== "final_payment_confirmed",
    job_updated: jobUpdated,
  };
}

function paymentSnapshot(record) {
  const fields = record?.fields || {};
  return {
    payment_ref: clean(fields[PAYMENT_FIELDS.paymentRef] || fields["Payment Reference"] || fields.payment_ref, 220),
    session_id: clean(fields[PAYMENT_FIELDS.sessionId] || fields.session_id, 220),
    amount_thb: positive(fields[PAYMENT_FIELDS.amount] ?? fields.amount_thb ?? fields.amount),
    stage: code(fields[PAYMENT_FIELDS.paymentStage] || fields.payment_stage || fields.payment_type),
  };
}

function paymentVerified(record) {
  return balancePayment(record).verified;
}

// Derived display snapshots only. Never changes payment/session verification,
// overwrites the original deposit reference, or creates a second received amount.
async function syncDerivedBalance(env, sessionRecordId, summary) {
  if (env.SESSION_PAID_PROJECTION_COORDINATOR) {
    const projection = await requestSessionPaidProjection(env, { session_id: summary.session_id, stage: 'final' });
    // The new MMD writer owns only paid_received_sum; balance_due_calc is the
    // existing Airtable formula. Excluded lanes retain their legacy path.
    if (projection.status === 'skipped' && projection.reason === 'excluded_lane') {
      // Continue through the unchanged legacy behavior below.
    } else if (['updated', 'unchanged'].includes(projection.status)) return;
    else throw httpError(503, 'session_paid_projection_pending');
  }
  await patchRecord(env, sessionsTable(env), sessionRecordId, {
    [BALANCE_FIELDS.paidSum]: summary.verified_paid_thb,
    [BALANCE_FIELDS.customerDue]: summary.remaining_amount_thb,
  });
}

function resolveLifecycleField(fields = {}) {
  for (const candidate of ["model_session_state", "fld57fhdWqIcOy4Jp", "session_state", "state", "status"]) {
    if (Object.prototype.hasOwnProperty.call(fields, candidate)) return candidate;
  }
  return "status";
}

async function findSession(env, sessionId, byFieldId) {
  return findBySessionId(env, sessionsTable(env), sessionId, byFieldId);
}

async function findBySessionId(env, table, sessionId, byFieldId) {
  const url = airtableUrl(env, table);
  url.searchParams.set("maxRecords", "2");
  url.searchParams.set("filterByFormula", `{session_id}='${formulaValue(sessionId)}'`);
  if (byFieldId) url.searchParams.set("returnFieldsByFieldId", "true");
  const payload = await airtableRequest(env, url.toString(), { method: "GET" });
  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (records.length > 1) throw httpError(409, "session_id_ambiguous");
  return records[0] || null;
}

async function findPaymentByRef(env, paymentRef, byFieldId) {
  const url = airtableUrl(env, paymentsTable(env));
  url.searchParams.set("maxRecords", "2");
  url.searchParams.set("filterByFormula", `{Payment Reference}='${formulaValue(paymentRef)}'`);
  if (byFieldId) url.searchParams.set("returnFieldsByFieldId", "true");
  const payload = await airtableRequest(env, url.toString(), { method: "GET" });
  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (records.length > 1) throw httpError(409, "final_payment_ref_ambiguous");
  return records[0] || null;
}

async function createRecord(env, table, fields) {
  const payload = await airtableRequest(env, airtableUrl(env, table).toString(), {
    method: "POST",
    body: JSON.stringify({ records: [{ fields }], typecast: false }),
  });
  const record = payload?.records?.[0];
  if (!record?.id) throw httpError(502, "airtable_create_malformed");
  return record;
}

async function patchRecord(env, table, recordId, fields) {
  return airtableRequest(env, `${airtableUrl(env, table).toString()}/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    body: JSON.stringify({ fields, typecast: false }),
  });
}

async function airtableRequest(env, url, init = {}) {
  requireAirtable(env);
  const request = new Request(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY, 5000)}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw httpError(response.status >= 500 ? 503 : response.status, `airtable_${response.status}`);
  return payload;
}

function airtableUrl(env, table) {
  return new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table)}`);
}

function sessionsTable(env) { return clean(env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX"); }
function paymentsTable(env) { return clean(env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ"); }
function jobsTable(env) { return clean(env.AIRTABLE_TABLE_JOBS || "tbl0jxIjN8QYwGABX"); }

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_BASE_ID) || !clean(env.AIRTABLE_API_KEY)) throw httpError(503, "airtable_not_ready");
}

async function serviceAuthed(request, env) {
  const direct = clean(request.headers.get("X-Internal-Token"), 5000);
  const bearer = clean(request.headers.get("Authorization"), 5000).replace(/^Bearer\s+/i, "");
  const candidate = direct || bearer;
  const expected = [
    clean(env.AUTH_SERVICE_ADMIN_TO_PAYMENTS, 5000),
    clean(env.AUTH_SERVICE_IMMIGRATE_TO_PAYMENTS, 5000),
  ].filter(Boolean);
  if (!candidate || !expected.length) return false;
  for (const secret of expected) {
    if (await constantTimeEqual(candidate, secret)) return true;
  }
  return false;
}

async function constantTimeEqual(left, right) {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(left || ""))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(right || ""))),
  ]);
  const aa = new Uint8Array(a);
  const bb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < aa.length; i += 1) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function inferResponseHeaders(response) {
  const headers = new Headers(response?.headers || {});
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, private");
  return headers;
}

function rebuildJson(response, payload) {
  return new Response(JSON.stringify(payload), {
    status: response.status,
    statusText: response.statusText,
    headers: inferResponseHeaders(response),
  });
}

function normalizePath(value) {
  const path = clean(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function field(configured, fallback) { return clean(configured, 120) || fallback; }
function positive(value) {
  if (value == null || clean(value) === "") return null;
  const number = Number(String(value).replace(/,/g, ""));
  return Number.isFinite(number) && number > 0 ? number : null;
}
function code(value) { return clean(value, 180).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); }
function clean(value, max = 5000) { return String(value == null ? "" : value).trim().slice(0, max); }
function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      "x-mmd-payment-authority": "payments-worker",
    },
  });
}
