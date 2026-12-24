#!/usr/bin/env node

import assert from "node:assert/strict";
import test from "node:test";

import worker from "./src/index.js";
import { handleFinalPaymentFlow, FINAL_PAYMENT_STATUS_PATH } from "../payments-worker/final-payment-flow.js";
import { handleConfirmationAck } from "../payments-worker/confirmation-ack.js";
import { createConfirmTokenRecord, signConfirmToken } from "../payments-worker/index.js";
import { BALANCE_FIELDS as F } from "../payments-worker/verified-session-balance.js";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";
import { drainTravelNotices } from "./src/model-travel-notification.js";
import { drainModelCompletionOwner } from "./src/model-completion-notification.js";

const CONFIRM_KEY = "test_confirm_key_runtime_v1a";
const AUTH_SERVICE_ADMIN_TO_PAYMENTS = "test_admin_to_payments_runtime_v1a";
const bangkokToday = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
const BASE_ENV = {
  CONFIRM_KEY,
  AUTH_SERVICE_ADMIN_TO_PAYMENTS,
  AIRTABLE_API_KEY: "test_airtable_key",
  AIRTABLE_BASE_ID: "appRuntime",
  AIRTABLE_TABLE_SESSIONS: "sessions",
  AT_SESSIONS__MODEL_RECORD_ID: "model_record_id",
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function base64UrlEncode(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(message, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

async function signedModelT(overrides = {}, secret = CONFIRM_KEY) {
  const encoded = base64UrlEncode(JSON.stringify({
    kind: "model_confirm",
    role: "model",
    session_id: "session_runtime_v1a",
    payment_ref: "payment_runtime_v1a",
    model_record_id: "recRuntimeModel",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  }));
  return `${encoded}.${await hmacSha256Hex(encoded, secret)}`;
}

function makeSession(state) {
  return {
    id: "recRuntimeSession",
    fields: {
      session_id: "session_runtime_v1a",
      payment_ref: "payment_runtime_v1a",
      model_record_id: "recRuntimeModel",
      "Canonical Model": ["recRuntimeModel"],
      model_session_state: state,
      model_name: "Book EI",
      job_type: "LIVE JOB",
      client_name: "คุณเอ · ชื่อที่ใช้ในงาน",
      job_date: "2026-09-17",
      start_time: "2026-09-17T18:00:00.000Z",
      end_time: "2026-09-17T22:00:00.000Z",
      location_name: "Bangkok",
      google_map_url: "https://maps.google.com/?q=Bangkok",
      pay_model_thb: 10000,
      package_code: "night_out",
      model_work_lane: "public_model",
      state,
    },
  };
}

function installRuntimeFetchMock({
  initialState = "offered",
  paymentTruth = null,
  finalActivation = null,
  expectedPaymentServiceToken = AUTH_SERVICE_ADMIN_TO_PAYMENTS,
  currentRecords = null,
  recordsForRead = null,
  sessionFields = {},
  ledger = null,
} = {}) {
  const previousFetch = globalThis.fetch;
  const calls = [];
  let session = makeSession(initialState);
  Object.assign(session.fields, sessionFields);
  let sessionReads = 0;

  globalThis.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    calls.push({
      method,
      url: request.url,
      headers: Object.fromEntries(request.headers.entries()),
    });

    if (!ledger && url.pathname === "/v1/internal/payments/final/activate") {
      if (request.headers.get("X-Internal-Token") !== expectedPaymentServiceToken) {
        return jsonResponse({ ok: false, error: "service_auth_required" }, 401);
      }
      if (finalActivation instanceof Response) return finalActivation;
      if (finalActivation) return jsonResponse(finalActivation);
      return jsonResponse({
        ok: true,
        activated: true,
        payment_ref: "pay_final_runtime_v1a",
        payment_stage: "final",
        amount_due_thb: 7000,
      });
    }

    if (url.hostname === "payments.test") {
      if (request.headers.get("X-Internal-Token") !== expectedPaymentServiceToken) {
        return jsonResponse({ ok: false, error: "service_auth_required" }, 401);
      }
      if (paymentTruth instanceof Response) return paymentTruth;
      return jsonResponse(paymentTruth || { ok: true, final_payment_confirmed: false });
    }

    const parts = url.pathname.split("/").filter(Boolean);
    const table = decodeURIComponent(parts[2] || parts.at(-1) || "");

    if (table === "payments" && ledger) {
      if (method === "POST") {
        const body = await request.json();
        ledger.push({ id: "recFinal", fields: body.records[0].fields });
        return jsonResponse({ records: ledger.filter(row => row.id === "recFinal") });
      }
      const formula = url.searchParams.get("filterByFormula") || "";
      const ref = formula.match(/\{Payment Reference\}='([^']+)'/)?.[1];
      return jsonResponse({ records: ref ? ledger.filter(row => row.fields[F.ref] === ref) : ledger });
    }
    if (table === "test_proofs" && ledger) return jsonResponse({ records: [] });

    if (table === "sessions" && method === "GET") {
      return jsonResponse({ records: recordsForRead ? recordsForRead(++sessionReads) : currentRecords || [session] });
    }

    if (table === "sessions" && method === "PATCH") {
      const body = await request.json();
      session = {
        id: session.id,
        fields: {
          ...session.fields,
          ...(body.fields || {}),
        },
      };
      return jsonResponse({ id: session.id, fields: session.fields });
    }

    return jsonResponse({ records: [] }, 404);
  };

  return {
    calls,
    get session() {
      return session;
    },
    paymentsWorker: {
      fetch(request) {
        return globalThis.fetch(request);
      },
    },
    restore() {
      globalThis.fetch = previousFetch;
    },
  };
}

async function getCurrent(t, env = BASE_ENV) {
  const url = t
    ? `https://admin-worker.test/v1/model/session/current?t=${encodeURIComponent(t)}`
    : "https://admin-worker.test/v1/model/session/current";
  const response = await worker.fetch(new Request(url), env);
  return { response, body: await response.json() };
}

async function postAction(t, action, options = {}) {
  const response = await worker.fetch(
    new Request("https://admin-worker.test/v1/model/session/action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ t, action, session_id: "session_runtime_v1a", ...(options.body || {}) }),
    }),
    options.env || BASE_ENV,
  );
  return { response, body: await response.json() };
}

test("decline alternatives persist only in reason and replay cannot write again", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock();
  try {
    const body = { reason: "ติดธุระ", availability_options: ["2099-10-22T12:00"] };
    const invalid = await postAction(t, "decline_job", { body: { availability_options: [] } });
    assert.equal(invalid.response.status, 400);
    assert.equal(mock.calls.filter(c => c.method === "PATCH").length, 0);
    const first = await postAction(t, "decline_job", { body });
    assert.equal(first.response.status, 200);
    assert.match(mock.session.fields.decline_reason, /Proposed only/);
    const writes = mock.calls.filter(c => c.method === "PATCH").length;
    assert.ok(writes > 0);
    const replay = await postAction(t, "decline_job", { body });
    assert.ok(replay.response.status >= 400);
    assert.equal(mock.calls.filter(c => c.method === "PATCH").length, writes);
    assert.equal(mock.calls.filter(c => c.method === "POST").length, 0);
  } finally { mock.restore(); }
});

test("GET /v1/model/session/current requires signed t before Airtable access", async () => {
  const mock = installRuntimeFetchMock();
  try {
    const { response, body } = await getCurrent("");
    assert.equal(response.status, 401);
    assert.equal(body.error, "unauthorized");
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("invalid signed t returns 401 before Airtable access", async () => {
  const mock = installRuntimeFetchMock();
  try {
    const { response, body } = await getCurrent("bad.access.value");
    assert.equal(response.status, 401);
    assert.equal(body.error, "unauthorized");
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("dedicated model-session signing secret rejects the legacy fallback key", async () => {
  const dedicated = "test_dedicated_model_session_secret";
  const env = { ...BASE_ENV, MODEL_SESSION_SIGNING_SECRET: dedicated };
  const legacyT = await signedModelT({ kind: "model_session" });
  const dedicatedT = await signedModelT({ kind: "model_session" }, dedicated);
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    const rejected = await getCurrent(legacyT, env);
    assert.equal(rejected.response.status, 401);
    assert.equal(rejected.body.error, "unauthorized");

    const accepted = await getCurrent(dedicatedT, env);
    assert.equal(accepted.response.status, 200);
    assert.equal(accepted.body.ok, true);
  } finally {
    mock.restore();
  }
});

test("payment confirmation tokens use their own verifier secret when configured", async () => {
  const paymentSecret = "test_payment_confirmation_signing_secret";
  const env = { ...BASE_ENV, PAYMENT_CONFIRMATION_SIGNING_SECRET: paymentSecret };
  const legacyT = await signedModelT({ kind: "model_confirm" });
  const paymentT = await signedModelT({ kind: "model_confirm" }, paymentSecret);
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    assert.equal((await getCurrent(legacyT, env)).response.status, 401);
    assert.equal((await getCurrent(paymentT, env)).response.status, 200);
  } finally {
    mock.restore();
  }
});

test("expired signed t is rejected before Airtable access", async () => {
  const t = await signedModelT({ exp: Math.floor(Date.now() / 1000) - 1 });
  const mock = installRuntimeFetchMock();
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 401);
    assert.equal(body.error, "unauthorized");
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("wrong model/session returns 403 after signed t resolves", async () => {
  const t = await signedModelT({ model_record_id: "different_model_runtime_v1a" });
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 403);
    assert.equal(body.error, "forbidden");
  } finally {
    mock.restore();
  }
});

test("GET /v1/model/session/current returns owned job details, model payout, state, route, and allowed actions", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "assigned" });
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.session.state, "assigned");
    assert.equal(body.session.normalized_state, "confirmed");
    assert.equal(body.session.page, "assigned");
    assert.equal(body.session.route, "/model/session/assigned");
    assert.deepEqual(body.session.allowed_actions, []);
    assert.equal(body.session.job_type, "LIVE JOB");
    assert.equal(body.session.client_name, "คุณเอ · ชื่อที่ใช้ในงาน");
    assert.equal(body.session.customer_phone, undefined);
    assert.equal(body.session.bank_account, undefined);
    assert.equal(body.session.job_date, "2026-09-17");
    assert.equal(body.session.start_time, "2026-09-17T18:00:00.000Z");
    assert.equal(body.session.end_time, "2026-09-17T22:00:00.000Z");
    assert.equal(body.session.location_name, "Bangkok");
    assert.equal(body.session.google_map_url, "https://maps.google.com/?q=Bangkok");
    assert.equal(body.session.pay_model_thb, 10000);
    assert.equal(body.session.package_code, "night_out");
    assert.equal(body.session.model_work_lane, "public_model");
    assert.equal(body.session.payout_terms.money_lane, "public_model");
    assert.equal(body.session.payout_terms.compensation_mode, "public_package_matrix");
    assert.equal(body.session.payout_terms.public_package_matrix_applies, true);
    assert.equal(body.session.payout_terms.base_payout_thb, 10000);
    assert.equal(body.session.payout_terms.overtime_before_midnight_payout_thb_per_hour, 650);
    assert.equal(body.session.payout_terms.after_midnight_prebook_premium_payout_thb_per_hour, 350);
    assert.equal(body.session.payout_terms.overtime_after_midnight_payout_thb_per_hour, 1000);
    assert.equal(body.session.payout_terms.overtime_after_0300_payout_thb_per_hour, 1200);
    assert.equal(body.session.payout_terms.extension_requires_mmd_confirmation, true);
    assert.doesNotMatch(JSON.stringify(body.session.payout_terms), /customer|margin|commission|sell_rate|client_price/i);
    assert.equal(body.session.t, undefined);
  } finally {
    mock.restore();
  }
});

test("private-model money never inherits the public package or OT matrix", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  mock.session.fields.model_work_lane = "private_model";
  mock.session.fields.package_code = "night_out";
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 200);
    assert.equal(body.session.model_work_lane, "private_model");
    assert.equal(body.session.payout_terms.money_lane, "private_model");
    assert.equal(body.session.payout_terms.compensation_mode, "case_locked");
    assert.equal(body.session.payout_terms.base_payout_thb, 10000);
    assert.equal(body.session.payout_terms.public_package_matrix_applies, false);
    assert.equal(body.session.payout_terms.public_ot_matrix_applies, false);
    assert.equal(body.session.payout_terms.extension_rate_mode, "mmd_case_quote_required");
    assert.equal(body.session.payout_terms.overtime_before_midnight_payout_thb_per_hour, undefined);
    assert.equal(body.session.payout_terms.overtime_after_midnight_payout_thb_per_hour, undefined);
  } finally {
    mock.restore();
  }
});

test("needs-review money lane fails closed without payout terms", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  mock.session.fields.model_work_lane = "needs_review";
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 200);
    assert.equal(body.session.model_work_lane, "needs_review");
    assert.equal(body.session.payout_terms, null);
  } finally {
    mock.restore();
  }
});

test("model payout terms stay model-safe and use session pay_model_thb as base truth", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 200);
    assert.equal(body.session.payout_terms.policy_version, "mmd_public_model_money_v1_20260922");
    assert.equal(body.session.payout_terms.money_lane, "public_model");
    assert.equal(body.session.payout_terms.compensation_mode, "public_package_matrix");
    assert.equal(body.session.payout_terms.base_payout_thb, body.session.pay_model_thb);
    const json = JSON.stringify(body.session.payout_terms);
    assert.doesNotMatch(json, /customer_amount_due|customer_sell|margin|commission|payment_ref|bank|slip/i);
  } finally {
    mock.restore();
  }
});

test("LINE-linked model session without job keys resolves the current job by canonical Model id", async () => {
  const t = await signedModelT({
    kind: "model_session",
    session_id: undefined,
    payment_ref: undefined,
  });
  const mock = installRuntimeFetchMock({ initialState: "assigned" });
  const upcoming = new Date(Date.now() + 86400000).toISOString();
  mock.session.fields.start_time = upcoming;
  mock.session.fields.job_date = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(upcoming));
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.session.session_id, "session_runtime_v1a");
    assert.equal(body.session.normalized_state, "confirmed");
    assert.equal(body.session.pay_model_thb, 10000);
    assert.equal(
      mock.calls.some((call) =>
        call.method === "GET" &&
        decodeURIComponent(call.url.replaceAll('+', '%20')).includes('FIND("recRuntimeModel",ARRAYJOIN({Canonical Model}))')
      ),
      true,
    );
  } finally {
    mock.restore();
  }
});

test("LINE-linked model session without an active job returns session_not_found, not an auth error", async () => {
  const t = await signedModelT({
    kind: "model_session",
    session_id: undefined,
    payment_ref: undefined,
  });
  const mock = installRuntimeFetchMock({ initialState: "closed" });
  try {
    const { response, body } = await getCurrent(t);
    assert.equal(response.status, 404);
    assert.equal(body.ok, false);
    assert.equal(body.error, "session_not_found");
  } finally {
    mock.restore();
  }
});

test("current handler: BOOK EI missing lifecycle returns review, not legacy Confirmed or an older job", async () => {
  const t = await signedModelT({kind:'model_session',session_id:undefined,payment_ref:undefined});
  const record = makeSession('confirmed');
  delete record.fields.model_session_state;
  record.fields['Session Status']='Confirmed';
  record.fields.start_time=new Date(Date.now()+86400000).toISOString();
  delete record.fields.job_date;
  const before=JSON.stringify(record);
  const stale=makeSession('confirmed');stale.fields.session_id='old-book-job';stale.fields.start_time='2026-09-17T11:00:00Z';
  const mock=installRuntimeFetchMock({currentRecords:[stale,record]});
  try {
    const {response,body}=await getCurrent(t,{...BASE_ENV,AT_SESSIONS__STATE:'model_session_state'});
    assert.equal(response.status,409);assert.equal(body.error,'current_session_review_required');
    assert.equal(body.session,undefined);assert.equal(JSON.stringify(record),before);
    assert.ok(mock.calls.every(c=>c.method==='GET'));
  } finally {mock.restore();}
});

test("current handler: Bank EI returns canonical job and leaves private payout terms unchanged", async () => {
  const t = await signedModelT({kind:'model_session',session_id:undefined,payment_ref:undefined});
  const record=makeSession('confirmed');record.fields.model_name='Bank EI';record.fields['Assigned Model']='Bank EI';
  record.fields.model_work_lane='private_model';record.fields.start_time=new Date(Date.now()+86400000).toISOString();delete record.fields.job_date;
  const old=makeSession('confirmed');old.fields.session_id='stale';old.fields.start_time='2026-09-17T11:00:00Z';
  const mock=installRuntimeFetchMock({currentRecords:[old,record]});
  try {
    const {response,body}=await getCurrent(t,{...BASE_ENV,AT_SESSIONS__STATE:'model_session_state'});
    assert.equal(response.status,200);assert.equal(body.session.session_id,record.fields.session_id);
    assert.equal(body.session.normalized_state,'confirmed');assert.equal(body.session.model_work_lane,'private_model');
    assert.equal(body.session.pay_model_thb,10000);assert.equal(body.session.payout_terms.public_package_matrix_applies,false);
    assert.ok(mock.calls.every(c=>c.method==='GET'));
  } finally {mock.restore();}
});

test("explicit session lookup rejects another Canonical Model even when legacy name/id matches", async () => {
  const t=await signedModelT({kind:'model_session'});const record=makeSession('confirmed');record.fields['Canonical Model']=['recOtherModel'];
  const mock=installRuntimeFetchMock({currentRecords:[record]});
  try {const {response}=await getCurrent(t);assert.equal(response.status,403);assert.ok(mock.calls.every(c=>c.method==='GET'));} finally {mock.restore();}
});

test("valid transition: offered + accept_job -> confirmed", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "offered" });
  try {
    const { response, body } = await postAction(t, "accept_job");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "confirmed");
    assert.equal(mock.session.fields.state, "confirmed");
  } finally {
    mock.restore();
  }
});

test("valid transition: confirmed + start_travel -> en_route", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    mock.session.fields.job_date = bangkokToday();
    const { response, body } = await postAction(t, "start_travel");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "en_route");
  } finally {
    mock.restore();
  }
});

test("legacy action alias: confirmed + go_en_route -> en_route", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    mock.session.fields.job_date = bangkokToday();
    const { response, body } = await postAction(t, "go_en_route");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "en_route");
  } finally {
    mock.restore();
  }
});

test("D-1 travel is hidden and rejected without a state write", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    mock.session.fields.job_date = new Date(Date.parse(`${bangkokToday()}T00:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const current = await getCurrent(t);
    assert.deepEqual(current.body.session.allowed_actions, []);
    const action = await postAction(t, "start_travel");
    assert.equal(action.response.status, 409);
    assert.equal(action.body.error, "travel_not_on_job_day");
    assert.equal(mock.calls.filter(call => call.method === "PATCH").length, 0);
  } finally { mock.restore(); }
});

test("valid transition: en_route + mark_arrived -> arrived", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "en_route" });
  try {
    const { response, body } = await postAction(t, "mark_arrived", {
      env: { ...BASE_ENV, PAYMENTS_WORKER: mock.paymentsWorker },
    });
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "arrived");
  } finally {
    mock.restore();
  }
});

test("valid transition: nearby + mark_arrived -> arrived", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "nearby" });
  try {
    const { response, body } = await postAction(t, "mark_arrived", {
      env: { ...BASE_ENV, PAYMENTS_WORKER: mock.paymentsWorker },
    });
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "arrived");
  } finally {
    mock.restore();
  }
});

test("mark_arrived fails closed and keeps travel state when final intent activation fails", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({
    initialState: "nearby",
    finalActivation: new Response(JSON.stringify({ ok: false, error: "final_payment_amount_missing" }), {
      status: 409,
      headers: { "content-type": "application/json" },
    }),
  });
  try {
    const { response, body } = await postAction(t, "mark_arrived", {
      env: { ...BASE_ENV, PAYMENTS_WORKER: mock.paymentsWorker },
    });
    assert.equal(response.status, 503);
    assert.equal(body.error, "final_payment_amount_missing");
    assert.equal(mock.session.fields.state, "nearby");
  } finally {
    mock.restore();
  }
});

test("valid transition: arrived + mark_met_customer -> met_customer", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "arrived" });
  try {
    const { response, body } = await postAction(t, "mark_met_customer");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "met_customer");
  } finally {
    mock.restore();
  }
});

test("valid transition: work_started + mark_work_finished -> work_finished", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "work_started" });
  try {
    const { response, body } = await postAction(t, "mark_work_finished");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "work_finished");
  } finally {
    mock.restore();
  }
});

test("valid transition: work_finished + confirm_separated -> separated", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "work_finished" });
  try {
    const { response, body } = await postAction(t, "confirm_separated");
    assert.equal(response.status, 200);
    assert.equal(body.session.normalized_state, "separated");
  } finally {
    mock.restore();
  }
});

test("job finish and separation retry without rewriting Airtable or duplicating LINE and HYPE", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "work_started", sessionFields: {
    line_user_id: "U" + "1".repeat(32), session_state: "work_started",
  } });
  const line = [], telegram = [];
  const env = {
    ...BASE_ENV,
    AT_SESSIONS__STATE: "model_session_state",
    PRIVATE_MODEL_MEDIA: memoryR2(),
    INTERNAL_TOKEN: "fixture-line-service",
    MODEL_RECONFIRM_OWNER_CHAT_ID: "12345",
    AUTH_SERVICE_STUDIO_TO_TELEGRAM: "fixture-telegram-service",
    MEMBER_DASHBOARD_CHAT_WORKER: { async fetch(request) {
      assert.equal(request.headers.get("authorization"), "Bearer fixture-line-service");
      line.push(await request.json());
      return jsonResponse({ ok: line.length > 1 }, line.length > 1 ? 200 : 503);
    } },
    TELEGRAM_WORKER: { async fetch(request) {
      telegram.push(await request.json());
      return jsonResponse({ telegram: { ok: true } });
    } },
  };
  try {
    const first = await postAction(t, "mark_work_finished", { env });
    assert.equal(first.response.status, 200);
    assert.ok(Number.isFinite(Date.parse(first.body.session.state_updated_at)));
    const retryFinish = await postAction(t, "mark_work_finished", { env });
    assert.equal(retryFinish.body.idempotent, true);
    assert.equal(retryFinish.body.session.state_updated_at, first.body.session.state_updated_at);
    const separate = await postAction(t, "confirm_separated", { env });
    assert.equal(separate.body.session.normalized_state, "separated");
    assert.equal(separate.body.notification.status, "pending");
    assert.equal(separate.body.owner_notification.delivered, true);
    assert.equal(telegram[0].chat_id, "12345");
    assert.doesNotMatch(JSON.stringify(telegram), /คุณเอ|Book EI|10000|fixture-line-service/);
    assert.equal((await postAction(t, "confirm_separated", { env })).body.idempotent, true);
    assert.equal(line.length, 1);
    const retryTime = Date.now() + 120_000;
    assert.equal((await drainTravelNotices(env, retryTime)).delivered, 1);
    assert.equal(line[0].retry_key, line[1].retry_key);
    assert.equal((await postAction(t, "confirm_separated", { env })).body.notification.delivered, true);
    await drainModelCompletionOwner(env, retryTime);
    assert.equal(line.length, 2);
    assert.equal(telegram.length, 1);
    assert.equal(mock.calls.filter(call => call.method === "PATCH").length, 2);
  } finally {
    mock.restore();
  }
});

test("model-only token can recover its completed job without switching to an upcoming assignment", async () => {
  const t = await signedModelT({ kind: "model_session", session_id: undefined, payment_ref: undefined });
  const mine = makeSession("payout_pending");
  const other = makeSession("separated");
  other.fields.session_id = "other-job";
  other.fields["Canonical Model"] = ["recOtherModel"];
  const upcoming = makeSession("confirmed");
  upcoming.fields.session_id = "upcoming-job";
  delete upcoming.fields.job_date;
  upcoming.fields.start_time = new Date(Date.now() + 86400000).toISOString();
  const original = globalThis.fetch;
  const mock = installRuntimeFetchMock({ currentRecords: [mine, other, upcoming] });
  const baseFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const selector = /^\{session_id\}="([^"]+)"$/.exec(url.searchParams.get("filterByFormula") || "");
    return selector && url.pathname.endsWith("/sessions")
      ? Promise.resolve(jsonResponse({ records: [mine, other, upcoming].filter(r => r.fields.session_id === selector[1]) }))
      : baseFetch(input, init);
  };
  const env = { ...BASE_ENV, AT_SESSIONS__STATE: "model_session_state", PRIVATE_MODEL_MEDIA: memoryR2() };
  try {
    assert.equal((await getCurrent(t, env)).body.session.session_id, "upcoming-job");
    const read = async id => worker.fetch(new Request("https://admin-worker.test/v1/model/session/current?" +
      new URLSearchParams({ t, session_id: id })), env);
    const exact = await read(mine.fields.session_id);
    assert.equal(exact.status, 200);
    assert.equal((await exact.json()).session.normalized_state, "payout_pending");
    assert.equal((await read(other.fields.session_id)).status, 404);
    const replay = await postAction(t, "confirm_separated", { env });
    assert.equal(replay.body.idempotent, true);
    assert.equal(replay.body.session.session_id, mine.fields.session_id);
    assert.ok(mock.calls.every(call => call.method !== "PATCH"));
  } finally {
    globalThis.fetch = original;
  }
});

test("invalid transition returns 409 invalid_transition", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "offered" });
  try {
    const { response, body } = await postAction(t, "mark_arrived");
    assert.equal(response.status, 409);
    assert.equal(body.error, "invalid_transition");
    assert.equal(mock.session.fields.state, "offered");
  } finally {
    mock.restore();
  }
});

test("allowed_actions is a UI hint but POST revalidates current server state", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "confirmed" });
  try {
    mock.session.fields.job_date = bangkokToday();
    const current = await getCurrent(t);
    assert.deepEqual(current.body.session.allowed_actions, ["start_travel"]);

    mock.session.fields.state = "offered";
    const action = await postAction(t, "start_travel");
    assert.equal(action.response.status, 409);
    assert.equal(action.body.error, "invalid_transition");
  } finally {
    mock.restore();
  }
});

test("after the meeting, money that is already verified opens start work", async () => {
  const t = await signedModelT();
  for (const paid of [true, false]) {
    const mock = installRuntimeFetchMock({ initialState: "arrived" }), asked = [];
    const env = { ...BASE_ENV, AUTH_SERVICE_ADMIN_TO_PAYMENTS: "service-test", PAYMENTS_WORKER: { fetch: async request => {
      asked.push(new URL(request.url).pathname);
      if (paid) mock.session.fields.state = "final_payment_confirmed";
      return Response.json({ ok: true, final_payment_confirmed: paid });
    } } };
    try {
      const { response, body } = await postAction(t, "mark_met_customer", { env });
      assert.equal(response.status, 200, JSON.stringify(body));
      assert.ok(asked.includes("/v1/internal/payments/final/status"));
      assert.equal(body.session.normalized_state, paid ? "final_payment_confirmed" : "met_customer");
      assert.equal(body.session.allowed_actions.includes("start_work"), paid);
    } finally { mock.restore(); }
  }
});

test("model cannot call confirm_final_payment", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "final_payment_pending" });
  try {
    const { response, body } = await postAction(t, "confirm_final_payment");
    assert.equal(response.status, 409);
    assert.equal(body.error, "invalid_transition");
  } finally {
    mock.restore();
  }
});

test("model cannot set final_payment_confirmed", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "final_payment_pending" });
  try {
    const { response, body } = await postAction(t, "set_final_payment_confirmed");
    assert.equal(response.status, 409);
    assert.equal(body.error, "invalid_transition");
    assert.equal(mock.session.fields.state, "final_payment_pending");
  } finally {
    mock.restore();
  }
});

test("start_work is rejected when payment truth endpoint is unavailable", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({ initialState: "final_payment_confirmed" });
  try {
    const { response, body } = await postAction(t, "start_work");
    assert.equal(response.status, 403);
    assert.equal(body.error, "payment_gate_not_ready");
    assert.equal(mock.session.fields.state, "final_payment_confirmed");
  } finally {
    mock.restore();
  }
});

test("start_work is rejected when live payment truth is not confirmed", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({
    initialState: "final_payment_confirmed",
    paymentTruth: { ok: true, final_payment_confirmed: false },
  });
  try {
    const { response, body } = await postAction(t, "start_work", {
      env: { ...BASE_ENV, MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status" },
    });
    assert.equal(response.status, 403);
    assert.equal(body.error, "payment_not_confirmed");
    assert.equal(mock.session.fields.state, "final_payment_confirmed");

    const withoutDedicatedServiceAuth = { ...BASE_ENV };
    delete withoutDedicatedServiceAuth.AUTH_SERVICE_ADMIN_TO_PAYMENTS;
    const paymentCallsBeforeMissing = mock.calls.filter(
      (call) => call.url === "https://payments.test/final-payment/status",
    ).length;
    const missing = await postAction(t, "start_work", {
      env: {
        ...withoutDedicatedServiceAuth,
        MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status",
      },
    });
    assert.equal(missing.response.status, 403);
    assert.equal(missing.body.error, "payment_service_auth_not_ready");
    assert.equal(
      mock.calls.filter((call) => call.url === "https://payments.test/final-payment/status").length,
      paymentCallsBeforeMissing,
    );

    const wrong = await postAction(t, "start_work", {
      env: {
        ...BASE_ENV,
        AUTH_SERVICE_ADMIN_TO_PAYMENTS: "wrong_synthetic_service_credential",
        MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status",
      },
    });
    assert.equal(wrong.response.status, 403);
    assert.equal(wrong.body.error, "payment_not_confirmed");
    const wrongPaymentCall = mock.calls.find(
      (call) => call.headers["x-internal-token"] === "wrong_synthetic_service_credential",
    );
    assert.ok(wrongPaymentCall, "receiver must observe and reject the wrong dedicated credential");

    const paymentCallsBeforeConfirmKeyOnly = mock.calls.filter(
      (call) => call.url === "https://payments.test/final-payment/status",
    ).length;
    const confirmKeyOnly = await postAction(t, "start_work", {
      env: {
        ...withoutDedicatedServiceAuth,
        MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status",
      },
    });
    assert.equal(confirmKeyOnly.response.status, 403);
    assert.equal(confirmKeyOnly.body.error, "payment_service_auth_not_ready");
    assert.equal(
      mock.calls.filter((call) => call.url === "https://payments.test/final-payment/status").length,
      paymentCallsBeforeConfirmKeyOnly,
    );
    const paymentCallsBeforeAdminBearer = mock.calls.filter(
      (call) => call.url === "https://payments.test/final-payment/status",
    ).length;

    const adminBearerOnly = await postAction(t, "start_work", {
      env: {
        ...withoutDedicatedServiceAuth,
        ADMIN_BEARER: "synthetic_admin_bearer_only",
        MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status",
      },
    });
    assert.equal(adminBearerOnly.response.status, 403);
    assert.equal(adminBearerOnly.body.error, "payment_service_auth_not_ready");
    assert.equal(
      mock.calls.filter((call) => call.url === "https://payments.test/final-payment/status").length,
      paymentCallsBeforeAdminBearer,
    );
    assert.equal(mock.session.fields.state, "final_payment_confirmed");
  } finally {
    mock.restore();
  }
});

test("start_work succeeds after live payment truth confirms final payment", async () => {
  const t = await signedModelT();
  const mock = installRuntimeFetchMock({
    initialState: "final_payment_confirmed",
    paymentTruth: { ok: true, final_payment_confirmed: true },
  });
  try {
    const { response, body } = await postAction(t, "start_work", {
      env: { ...BASE_ENV, MODEL_SESSION_PAYMENT_TRUTH_URL: "https://payments.test/final-payment/status" },
    });
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.session.normalized_state, "work_started");
    assert.equal(mock.session.fields.state, "work_started");

    const paymentCallIndex = mock.calls.findIndex((call) => call.url === "https://payments.test/final-payment/status");
    const patchCallIndex = mock.calls.findIndex((call) => call.method === "PATCH" && call.url.includes("/sessions/"));
    assert.notEqual(paymentCallIndex, -1);
    assert.notEqual(patchCallIndex, -1);
    assert(paymentCallIndex < patchCallIndex);
    const paymentCall = mock.calls[paymentCallIndex];
    assert.equal(paymentCall.headers["x-internal-token"], AUTH_SERVICE_ADMIN_TO_PAYMENTS);
    assert.equal("x-confirm-key" in paymentCall.headers, false);
    assert.equal("authorization" in paymentCall.headers, false);
  } finally {
    mock.restore();
  }
});

// Security regressions use signed fixture tokens and mocked stores only.
test('legacy signed links without an exact Canonical Model fail closed for reads and actions', async () => {
  const token = await signedModelT();
  for (const canonical of [undefined, [], ['recOtherModel'], ['recRuntimeModel', 'recOtherModel'], ['recRuntimeModel', 'recRuntimeModel']]) {
    const record = makeSession('confirmed');
    if (canonical === undefined) delete record.fields['Canonical Model'];
    else record.fields['Canonical Model'] = canonical;
    // Matching legacy Model/name fields intentionally remain present.
    const before = JSON.stringify(record);
    const mock = installRuntimeFetchMock({ currentRecords: [record] });
    try {
      const read = await getCurrent(token);
      const action = await postAction(token, 'start_travel');
      assert.equal(read.response.status, 403);
      assert.equal(action.response.status, 403);
      assert.equal(action.body.error, 'forbidden');
      assert.ok(mock.calls.every(call => call.method === 'GET'));
      assert.equal(JSON.stringify(record), before);
    } finally { mock.restore(); }
  }
});

test('signed action requires the displayed session id without any write or notification', async () => {
  const token = await signedModelT();
  for (const session_id of [undefined, null, '', 5, 'another_session']) {
    const mock = installRuntimeFetchMock({initialState:'confirmed'});
    try {
      const result = await postAction(token, 'start_travel', {body:{session_id}});
      assert.equal(result.response.status, 409);
      assert.equal(result.body.error, 'session_context_changed');
      assert.equal(mock.session.fields.state, 'confirmed');
      assert.ok(mock.calls.every(call => call.method === 'GET'));
    } finally { mock.restore(); }
  }
});

test('model-only signed token cannot act on a new current job selected during reread', async () => {
  const token = await signedModelT({kind:'model_session',session_id:undefined,payment_ref:undefined});
  const first = makeSession('en_route');
  const next = makeSession('en_route');
  next.id = 'recDifferentJob'; next.fields.session_id = 'another_session';
  const mock = installRuntimeFetchMock({recordsForRead:count=>[count===1?first:next]});
  try {
    const result = await postAction(token, 'mark_arrived');
    assert.equal(result.response.status, 409);
    assert.equal(result.body.error, 'session_context_changed');
    assert.ok(mock.calls.every(call => call.method === 'GET'));
    assert.equal(first.fields.model_session_state, 'en_route');
    assert.equal(next.fields.model_session_state, 'en_route');
  } finally { mock.restore(); }
});

test("Private 30% from proof review and signed acknowledgements to verified balance and work start", async () => {
  const sessionId = "session_runtime_v1a";
  const ref = "payment_runtime_v1a";
  // 30% of 17,100 rounded up to the agreed 500-baht increment.
  const deposit = { id: "recDeposit", fields: {
    [F.ref]: ref, [F.paymentSession]: sessionId, [F.amount]: 5500,
    [F.stage]: "deposit", [F.status]: "Pending", [F.verification]: "pending_review",
  } };
  const ledger = [deposit];
  const mock = installRuntimeFetchMock({ initialState: "confirmed", ledger, sessionFields: {
    [F.sessionId]: sessionId, [F.total]: 17100,
    fldojgjSQLaO0uQLX: ref, fldmwuvOaiCFdzzRa: "Pending",
    fldEcDkF7CH9VixWM: '[SIGIL Pricing v1] {"deposit_policy":"private_model_v1","deposit_requested_percent":30,"deposit_due_thb":5500}',
    job_date: bangkokToday(), model_work_lane: "private_model",
  } });
  try {
    const kv = new Map();
    const env = {
      ...BASE_ENV, AT_SESSIONS__STATE: "model_session_state",
      ALLOWED_ORIGINS: "https://www.mmdbkk.com", AIRTABLE_TABLE_PAYMENTS: "payments",
      PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-only-sigil-job-signature",
      PAY_SESSIONS_KV: { get: async key => kv.get(key), put: async (key, value) => kv.set(key, value) },
    };
    env.PAYMENTS_WORKER = { fetch: request => handleFinalPaymentFlow(request, env) };
    const tokens = {};
    for (const role of ["customer", "model"]) {
      const iat = Math.floor(Date.now() / 1000);
      const claims = { kind: role + "_confirm", role, session_id: sessionId, payment_ref: ref,
        payment_type: "deposit", ...(role === "model" ? { model_record_id: "recRuntimeModel" } : {}), iat, exp: iat + 3600 };
      tokens[role] = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
      await createConfirmTokenRecord(env, tokens[role], claims);
    }
    const ack = role => handleConfirmationAck(new Request("https://sigil.mmdbkk.com/v1/confirm/ack", {
      method: "POST", headers: { origin: "https://www.mmdbkk.com", "content-type": "application/json" },
      body: JSON.stringify({ t: tokens[role], expected_role: role }),
    }), env);
    const action = name => postAction(tokens.model, name, { env });

    assert.equal((await (await ack("customer")).json()).error, "verified_deposit_required");
    assert.equal((await (await ack("model")).json()).error, "verified_deposit_required");
    assert.equal((await action("start_travel")).body.error, "customer_confirmation_pending");
    assert.equal(mock.calls.filter(call => call.method === "PATCH").length, 0);

    Object.assign(deposit.fields, { [F.verification]: "verified", [F.status]: "Paid", [F.amount]: 5000 });
    assert.equal((await (await ack("model")).json()).error, "verified_deposit_required");
    deposit.fields[F.amount] = 5500;
    assert.equal((await ack("customer")).status, 200);
    assert.equal((await action("start_travel")).body.error, "model_confirmation_pending");
    assert.equal((await ack("model")).status, 200);
    assert.equal((await action("start_travel")).body.session.normalized_state, "en_route");
    assert.equal((await action("mark_arrived")).body.session.normalized_state, "arrived");
    assert.equal(ledger.length, 2);
    assert.equal(ledger[1].fields[F.amount], 11600);
    assert.equal((await action("mark_met_customer")).body.session.normalized_state, "met_customer");
    assert.equal((await action("start_work")).response.status, 409);

    const paymentStatus = () => handleFinalPaymentFlow(new Request(`https://sigil.mmdbkk.com${FINAL_PAYMENT_STATUS_PATH}`, {
      method: "POST", headers: { "x-internal-token": AUTH_SERVICE_ADMIN_TO_PAYMENTS, "content-type": "application/json" },
      body: JSON.stringify({ session_id: sessionId }),
    }), env);
    assert.equal((await (await paymentStatus()).json()).final_payment_confirmed, false);
    Object.assign(ledger[1].fields, { [F.status]: "Paid", [F.verification]: "verified" });
    const verified = await (await paymentStatus()).json();
    assert.equal(verified.final_payment_confirmed, true, JSON.stringify(verified));
    assert.equal(mock.session.fields.model_session_state, "final_payment_confirmed");
    assert.equal((await action("start_work")).body.session.normalized_state, "work_started");
    assert.equal(ledger.length, 2);
  } finally {
    mock.restore();
  }
});

test("Curated after-work agreement accepts a customer-chosen verified full payment without a closing invoice", async () => {
  const sessionId = "session_runtime_v1a";
  const ref = "payment_runtime_v1a";
  const ackAt = "2026-09-17T11:00:00.000Z";
  const payment = { id: "recCuratedFullPayment", fields: {
    [F.ref]: ref, [F.paymentSession]: sessionId, [F.amount]: 9500,
    [F.stage]: "full", [F.status]: "Paid", [F.verification]: "verified",
  } };
  const ledger = [payment];
  const mock = installRuntimeFetchMock({ initialState: "confirmed", ledger, sessionFields: {
    [F.sessionId]: sessionId, [F.total]: 9500, fldojgjSQLaO0uQLX: ref,
    fldEcDkF7CH9VixWM: '[SIGIL Pricing v1] ' + JSON.stringify({
      deposit_policy: "curated_agreed_v1", balance_due_when: "after_work",
      deposit_due_thb: 900, net_price_thb: 9500,
    }),
    fldJSS5GNN7quJwa8: ackAt, fldFgkHXivIAThfDz: ackAt,
    job_date: bangkokToday(), model_work_lane: "public_model",
  } });
  const env = { ...BASE_ENV, AT_SESSIONS__STATE: "model_session_state", AIRTABLE_TABLE_PAYMENTS: "payments" };
  env.PAYMENTS_WORKER = { fetch: request => handleFinalPaymentFlow(request, env) };
  try {
    const t = await signedModelT();
    const action = name => postAction(t, name, { env });
    assert.equal((await action("start_travel")).body.session.normalized_state, "en_route");
    assert.equal((await action("mark_arrived")).body.session.normalized_state, "arrived");
    assert.equal((await action("mark_met_customer")).body.session.normalized_state, "met_customer");
    assert.equal((await action("start_work")).body.session.normalized_state, "work_started");
    const finished = await action("mark_work_finished");
    assert.equal(finished.body.session.normalized_state, "work_finished", JSON.stringify(finished.body));
    assert.equal(finished.body.final_payment_activation.ok, true);
    assert.equal(finished.body.final_payment_activation.error, undefined);
    assert.equal(ledger.length, 1, "verified full payment must not create a closing invoice");
  } finally {
    mock.restore();
  }
});

for (const agreedDeposit of [0, 900]) {
  test(`Curated after-work collection starts with both acknowledgements and the agreed ${agreedDeposit} deposit`, async () => {
    const sessionId = "session_runtime_v1a";
    const ref = "payment_runtime_v1a";
    const ackAt = "2026-09-17T11:00:00.000Z";
    const payment = { id: "recCuratedPayment", fields: {
      [F.ref]: ref, [F.paymentSession]: sessionId, [F.amount]: agreedDeposit || 9500,
      [F.stage]: agreedDeposit ? "deposit" : "full", [F.status]: "Pending", [F.verification]: "pending_review",
    } };
    const ledger = [payment];
    const mock = installRuntimeFetchMock({ initialState: "confirmed", ledger, sessionFields: {
      [F.sessionId]: sessionId, [F.total]: 9500, fldojgjSQLaO0uQLX: ref,
      fldEcDkF7CH9VixWM: '[SIGIL Pricing v1] ' + JSON.stringify({
        deposit_policy: "curated_agreed_v1", balance_due_when: "after_work",
        deposit_due_thb: agreedDeposit, net_price_thb: 9500,
      }),
      fldJSS5GNN7quJwa8: ackAt, job_date: bangkokToday(), model_work_lane: "public_model",
    } });
    const env = { ...BASE_ENV, AT_SESSIONS__STATE: "model_session_state", AIRTABLE_TABLE_PAYMENTS: "payments" };
    env.PAYMENTS_WORKER = { fetch: request => handleFinalPaymentFlow(request, env) };
    try {
      const t = await signedModelT();
      const action = name => postAction(t, name, { env });
      assert.equal((await action("start_travel")).body.error, "curated_confirmation_required");
      mock.session.fields.fldFgkHXivIAThfDz = ackAt;
      if (agreedDeposit) {
        assert.equal((await action("start_travel")).body.error, "verified_deposit_required");
        Object.assign(payment.fields, { [F.status]: "Paid", [F.verification]: "verified" });
      }
      assert.equal((await action("start_travel")).body.session.normalized_state, "en_route");
      assert.equal((await action("mark_arrived")).body.session.normalized_state, "arrived");
      assert.equal(ledger.length, 1, "No final invoice before work finishes");
      const met = (await action("mark_met_customer")).body.session;
      assert.equal(met.normalized_state, "met_customer");
      assert.deepEqual(met.allowed_actions, ["start_work"]);
      assert.equal((await action("start_work")).body.session.normalized_state, "work_started");

      const finished = (await action("mark_work_finished")).body;
      assert.equal(finished.session.normalized_state, "work_finished");
      if (agreedDeposit) {
        assert.equal(finished.final_payment_activation.ok, true, JSON.stringify(finished));
        assert.equal(ledger[1].fields[F.amount], 9500 - agreedDeposit);
        assert.equal((await action("mark_work_finished")).body.idempotent, true);
        Object.assign(ledger[1].fields, { [F.status]: "Paid", [F.verification]: "verified" });
        const verified = await handleFinalPaymentFlow(new Request(`https://sigil.mmdbkk.com${FINAL_PAYMENT_STATUS_PATH}`, {
          method: "POST", headers: { "x-internal-token": AUTH_SERVICE_ADMIN_TO_PAYMENTS, "content-type": "application/json" },
          body: JSON.stringify({ session_id: sessionId }),
        }), env);
        assert.equal((await verified.json()).final_payment_confirmed, true);
        assert.equal(mock.session.fields.model_session_state, "work_finished");
      } else {
        assert.equal(ledger.length, 1, "The original full-payment intent is the closing invoice");
      }
    } finally {
      mock.restore();
    }
  });
}
