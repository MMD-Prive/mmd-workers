import { paymentPrices } from "./membership-promotions-read.js";
import { LIFF_RENEWAL_SESSION } from "../shared/public-renewal.mjs";
import { hasLegacyLiffSignupRenewalAmount, isPrivateLiffSignupPayment } from "../shared/private-liff-signup-payment.mjs";
import {doubleMomentTestDeadline} from './double-moment-test-access.js';
import { validateExistingPublicMembershipOrder } from './reviewed-proof.js';
import { requestSessionPaidProjection } from './session-paid-projection.js';
/**
 * =========================================================
 * MMD Privé — payments-worker (Production / Clean)
 * =========================================================
 */

const LOCK = "payments-production-v10-clean";
const AIRTABLE_API = "https://api.airtable.com/v0";

/* -------------------------------------------------- */
/* basic helpers */
/* -------------------------------------------------- */
function toStr(v) {
  return v == null ? "" : String(v).trim();
}

function toNum(v) {
  const n = Number(String(v ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
}

function nowIso() {
  return new Date().toISOString();
}

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

async function readJson(req) {
  try {
    const text = await req.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function getAllowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildCorsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allow = getAllowedOrigins(env);
  const headers = new Headers();

  if (origin && allow.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }

  headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Internal-Token");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

function withCors(req, env, res) {
  const headers = new Headers(res.headers);
  const cors = buildCorsHeaders(req, env);
  cors.forEach((v, k) => headers.set(k, v));
  return new Response(res.body, {
    status: res.status,
    headers,
  });
}

function isInternalAuthed(req, env) {
  const headerToken =
    toStr(req.headers.get("X-Internal-Token")) ||
    toStr(req.headers.get("Authorization")).replace(/^Bearer\s+/i, "");

  return !!env.INTERNAL_TOKEN && headerToken === env.INTERNAL_TOKEN;
}

function isServiceAuthed(req, env, secretNames) {
  const expected = (Array.isArray(secretNames) ? secretNames : [secretNames])
    .map((secretName) => toStr(env[secretName]))
    .filter(Boolean);
  if (!expected.length) return false;
  const direct = toStr(req.headers.get("X-Internal-Token"));
  const bearer = toStr(req.headers.get("Authorization")).replace(/^Bearer\s+/i, "");
  return expected.includes(direct || bearer);
}

function serviceAuthRequired(req, env, secretNames) {
  if (isServiceAuthed(req, env, secretNames)) return null;
  return withCors(req, env, jsonResponse({ ok: false, error: "service_auth_required" }, 401));
}

function assertRequired(value, field) {
  if (!toStr(value)) throw new Error(`${field}_required`);
  return value;
}

function ensurePositiveNumber(value, field) {
  const n = toNum(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`${field}_must_be_positive_number`);
  }
  return n;
}

function ensureNonNegativeNumber(value, field) {
  const n = toNum(value);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${field}_must_be_non_negative_number`);
  }
  return n;
}

function makePaymentRef(prefix = "pay") {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function normalizeStage(value) {
  const s = toStr(value).toLowerCase();
  const allowed = ["deposit", "final", "tips", "full", "extension", "membership", "shop"];
  if (!allowed.includes(s)) throw new Error("invalid_payment_stage");
  return s;
}

function paymentStatusFromStage(stage) {
  if (stage === "deposit") return "deposit_paid";
  if (stage === "final") return "paid";
  if (stage === "full") return "paid";
  if (stage === "tips") return "tips_paid";
  if (stage === "membership") return "paid";
  return "paid";
}

function computePoints(env, amountThb) {
  const rate = toNum(env.POINTS_RATE) || 100;
  return Math.max(0, Math.floor(Number(amountThb || 0) / rate));
}

function stageEligibleForPoints(stage) {
  return ["deposit", "full", "membership"].includes(stage);
}

function truthy(v) {
  return v === true || v === "true" || v === 1 || v === "1";
}

function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

/* -------------------------------------------------- */
/* confirm link helpers */
/* -------------------------------------------------- */
function base64UrlEncode(input) {
  const bytes = new TextEncoder().encode(String(input || ""));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(input) {
  const value = String(input || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = value.padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha256Hex(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(message || "")));
  return bytesToHex(sig);
}

async function verifyHmacSha256Hex(message, signature, secret) {
  if (!/^[a-f0-9]{64}$/i.test(String(signature || ""))) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signatureBytes = Uint8Array.from(
    String(signature).match(/.{2}/g) || [],
    (byte) => Number.parseInt(byte, 16)
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, enc.encode(String(message || "")));
}

async function sha256Hex(text) {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(text || "")));
  return bytesToHex(digest);
}

async function signConfirmToken(payload, secret) {
  const encoded = base64UrlEncode(JSON.stringify(payload || {}));
  const signature = await hmacSha256Hex(encoded, secret);
  return `${encoded}.${signature}`;
}

async function tokenSig(token) {
  const hex = await sha256Hex(token);
  return hex.slice(0, 24);
}

function getConfirmKey(env) {
  const key = toStr(env.PAYMENT_CONFIRMATION_SIGNING_SECRET || env.CONFIRM_KEY);
  if (!key) throw new Error("missing_payment_confirmation_signing_secret");
  return key;
}

function getConfirmTokenTtlSeconds(env) {
  const requested = Math.floor(toNum(env.PAY_TOKEN_TTL_SECONDS) || 60 * 60 * 24 * 30);
  return Math.min(Math.max(requested, 60), 60 * 60 * 24 * 30);
}

function getPayKv(env) {
  if (!env.PAY_SESSIONS_KV) throw new Error("missing_pay_sessions_kv");
  return env.PAY_SESSIONS_KV;
}

function getWebBaseUrl(env) {
  return toStr(env.WEB_BASE_URL || "https://mmdbkk.com").replace(/\/+$/, "");
}

function buildAbsoluteUrl(value, fallbackBase) {
  const raw = toStr(value);
  if (!raw) return fallbackBase;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${fallbackBase}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

function makeSessionId(prefix = "sess") {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

async function createConfirmTokenRecord(env, token, payload) {
  const kv = getPayKv(env);
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expirationTtl = Math.min(
    getConfirmTokenTtlSeconds(env),
    Math.max(60, Math.floor(Number(payload.exp) - nowSeconds))
  );
  await kv.put(`sig:${await tokenSig(token)}`, JSON.stringify(payload), {
    expirationTtl,
  });
}

function validateConfirmClaims(payload, expectedRole = "", nowSeconds = Math.floor(Date.now() / 1000)) {
  const role = toStr(payload?.role);
  const kind = toStr(payload?.kind);
  const validKindForRole =
    (role === "customer" && kind === "customer_confirm") ||
    (role === "model" && kind === "model_confirm");

  if (!validKindForRole || (expectedRole && role !== expectedRole)) {
    throw new Error("invalid_confirmation_token_purpose");
  }
  if (!toStr(payload?.session_id) || !toStr(payload?.payment_ref)) {
    throw new Error("invalid_confirmation_token_subject");
  }
  if (!Number.isInteger(payload?.iat) || !Number.isInteger(payload?.exp) || payload.exp <= payload.iat) {
    throw new Error("invalid_confirmation_token_lifetime");
  }
  if (payload.iat > nowSeconds + 60) throw new Error("confirmation_token_not_yet_valid");
  if (payload.exp <= nowSeconds) throw new Error("confirmation_token_expired");
}

async function verifyConfirmToken(env, token, options = {}) {
  const rawToken = toStr(token);
  const parts = rawToken.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("invalid_confirmation_token");
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(parts[0]));
  } catch {
    throw new Error("invalid_confirmation_token");
  }

  const signatureValid = await verifyHmacSha256Hex(parts[0], parts[1], getConfirmKey(env));
  if (!signatureValid) throw new Error("invalid_confirmation_token_signature");

  validateConfirmClaims(payload, toStr(options.expectedRole), options.nowSeconds);

  const storedRaw = await getPayKv(env).get(`sig:${await tokenSig(rawToken)}`);
  if (!storedRaw) throw new Error("confirmation_token_not_active");

  let stored;
  try {
    stored = JSON.parse(storedRaw);
  } catch {
    throw new Error("confirmation_token_record_invalid");
  }

  for (const field of ["kind", "role", "session_id", "payment_ref", "payment_type", "iat", "exp"]) {
    if (stored?.[field] !== payload?.[field]) {
      throw new Error("confirmation_token_record_mismatch");
    }
  }

  await doubleMomentTestDeadline(env,payload.session_id,(options.nowSeconds ?? Math.floor(Date.now()/1000))*1000);
  return payload;
}

async function createSessionIfMissing(env, payload) {
  const existing = await findSessionBySessionId(env, payload.session_id);

  if (existing?.id) {
    await airtablePatch(env, getSessionsTable(env), existing.id, compact({
      status: payload.status || "pending",
      "Session Status": payload.status || "pending",
      "Payment Status": payload.payment_status || "pending",
      payment_ref: payload.payment_ref,
      payment_type: payload.payment_type,
      amount_thb: payload.amount_thb,
      pay_model_thb: payload.pay_model_thb,
      client_name: payload.client_name,
      model_name: payload.model_name,
      job_type: payload.job_type,
      job_date: payload.job_date,
      start_time: payload.start_time,
      end_time: payload.end_time,
      location_name: payload.location_name,
      google_map_url: payload.google_map_url,
      note: payload.note,
      notes: payload.note,
      created_at: payload.created_at,
    }));
    return { ok: true, mode: "update", record_id: existing.id };
  }

  const created = await airtableCreate(env, getSessionsTable(env), compact({
    session_id: payload.session_id,
    status: payload.status || "pending",
    "Session Status": payload.status || "pending",
    "Payment Status": payload.payment_status || "pending",
    payment_ref: payload.payment_ref,
    payment_type: payload.payment_type,
    amount_thb: payload.amount_thb,
    pay_model_thb: payload.pay_model_thb,
    client_name: payload.client_name,
    model_name: payload.model_name,
    job_type: payload.job_type,
    job_date: payload.job_date,
    start_time: payload.start_time,
    end_time: payload.end_time,
    location_name: payload.location_name,
    google_map_url: payload.google_map_url,
    note: payload.note,
    notes: payload.note,
    created_at: payload.created_at || nowIso(),
  }));
  return { ok: true, mode: "create", record_id: created?.id || null };
}

/* -------------------------------------------------- */
/* telegram */
/* -------------------------------------------------- */
async function telegramSend(env, text, threadId = null) {
  const service = env.TELEGRAM_WORKER;
  const token = toStr(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM);
  if (!service || typeof service.fetch !== "function") return { ok: false, skipped: true, reason: "telegram_router_binding_missing" };
  if (!token) return { ok: false, skipped: true, reason: "telegram_router_auth_missing" };

  const thread = Number(toStr(threadId || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "22"));
  const flow = thread === 17 ? "points_threshold" : thread === 20 ? "membership" : "payment";
  const res = await service.fetch(new Request("https://telegram-worker.internal/telegram/internal/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify({
      flow,
      text: toStr(text),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  }));

  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data?.ok === true && data?.telegram?.ok === true, status: res.status, data, flow };
}

/* -------------------------------------------------- */
/* airtable */
/* -------------------------------------------------- */
function getAirtableBaseId(env) {
  const baseId = toStr(env.AIRTABLE_BASE_ID);
  if (!baseId) throw new Error("missing_airtable_base_id");
  return baseId;
}

function getAirtableApiKey(env) {
  const apiKey = toStr(env.AIRTABLE_API_KEY);
  if (!apiKey) throw new Error("missing_airtable_api_key");
  return apiKey;
}

function getPaymentsTable(env) {
  return toStr(env.AIRTABLE_TABLE_PAYMENTS || "payments");
}

function getSessionsTable(env) {
  return toStr(env.AIRTABLE_TABLE_SESSIONS || "sessions");
}

function getPointsLedgerTable(env) {
  return toStr(env.AIRTABLE_TABLE_POINTS_LEDGER || "points_ledger");
}

async function airtableFetch(env, path, init = {}) {
  const apiKey = getAirtableApiKey(env);
  const baseId = getAirtableBaseId(env);

  const res = await fetch(`${AIRTABLE_API}/${baseId}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(`airtable_error_${res.status}:${JSON.stringify(data)}`);
  }

  return data;
}

function encodeFormulaValue(v) {
  return String(v || "").replace(/'/g, "\\'");
}

async function airtableFindFirstByFormula(env, table, formula) {
  const path = `${encodeURIComponent(table)}?maxRecords=1&filterByFormula=${encodeURIComponent(formula)}`;
  const data = await airtableFetch(env, path, { method: "GET" });
  return data?.records?.[0] || null;
}

async function airtableCreate(env, table, fields, options = {}) {
  const data = await airtableFetch(env, encodeURIComponent(table), {
    method: "POST",
    body: JSON.stringify({
      records: [{ fields }],
      ...(options.typecast === true ? { typecast: true } : {}),
    }),
  });
  return data?.records?.[0] || null;
}

async function airtablePatch(env, table, recordId, fields, options = {}) {
  const data = await airtableFetch(env, `${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    body: JSON.stringify({
      fields,
      ...(options.typecast === true ? { typecast: true } : {}),
    }),
  });
  return data || null;
}

// AT_PAYMENTS__* may hold field ids: right for writes, but these reads come back
// keyed by field name, so a lookup by id alone never matches.
function storedPaymentField(env, fields, key, name) {
  return fields?.[toStr(env[`AT_PAYMENTS__${key}`] || name)] ?? fields?.[name];
}

async function findPaymentByPaymentRef(env, paymentRef) {
  const table = getPaymentsTable(env);
  const formula = `{payment_ref}='${encodeFormulaValue(paymentRef)}'`;
  return airtableFindFirstByFormula(env, table, formula);
}

async function findSuccessfulPaymentBySessionAndType(env, sessionId, stage) {
  const table = getPaymentsTable(env);
  const formula =
    `AND(` +
    `{session_id}='${encodeFormulaValue(sessionId)}',` +
    `{payment_type}='${encodeFormulaValue(stage)}',` +
    `OR({Payment Status}='success',{Payment Status}='paid',{Payment Status}='verified')` +
    `)`;
  return airtableFindFirstByFormula(env, table, formula);
}

async function findSessionBySessionId(env, sessionId) {
  const table = getSessionsTable(env);
  const formula = `{session_id}='${encodeFormulaValue(sessionId)}'`;
  return airtableFindFirstByFormula(env, table, formula);
}

async function findPointLedgerByPaymentRef(env, paymentRef) {
  const table = getPointsLedgerTable(env);
  const formula = `{payment_ref}='${encodeFormulaValue(paymentRef)}'`;
  return airtableFindFirstByFormula(env, table, formula);
}

/* -------------------------------------------------- */
/* core actions */
/* -------------------------------------------------- */
const CANONICAL_MEMBERSHIP_PACKAGES = new Set(["mmd_member", "elite", "red_card", "standard", "premium"]);

export function reviewedMembershipSchemaTypecast(payload = {}, options = {}) {
  if (options.allow_membership_schema_typecast !== true) return false;
  if (toStr(payload.payment_stage).toLowerCase() !== "membership") return false;
  return CANONICAL_MEMBERSHIP_PACKAGES.has(toStr(payload.package_code).toLowerCase());
}

function readMatchingLiffSignupIntentAmount(env, record, expected) {
  const f = record.fields || {};
  const amount = toNum(storedPaymentField(env, f, "AMOUNT", "Amount"));
  if (toStr(storedPaymentField(env, f, "SESSION_ID", "session_id")) !== expected.session_id
    || toStr(storedPaymentField(env, f, "PAYMENT_STAGE", "payment_stage")) !== expected.payment_stage
    || toStr(storedPaymentField(env, f, "PACKAGE_CODE", "Package Code")) !== expected.package_code
    || amount !== expected.amount) {
    throw new Error("liff_signup_payment_identity_conflict");
  }
  return amount;
}

async function createOrUpdatePaymentIntent(env, payload, options = {}) {
  const table = getPaymentsTable(env);
  const existing = await findPaymentByPaymentRef(env, payload.payment_ref);
  if (existing && options.allow_membership_schema_typecast === true) {
    validateExistingPublicMembershipOrder(env, existing, {
      paymentRef: payload.payment_ref,
      paymentStage: payload.payment_stage,
      sessionId: payload.session_id,
      packageCode: payload.package_code,
      amountThb: payload.amount,
    }, await paymentPrices(env));
  }
  const typecast = reviewedMembershipSchemaTypecast(payload, options);

  // Canonical Payments writes use only schema-backed fields. Do not write to
  // formula aliases such as `payment_ref` / `verification_status`, and do
  // not send legacy field names that are absent from the production table.
  // The customer picks the method on the payment page and the reviewer confirms it at
  // verification. An intent that names no method leaves Payment Method untouched.
  const paymentMethodRaw = toStr(payload.payment_method).toLowerCase();
  const paymentMethod =
    !paymentMethodRaw ? undefined :
    paymentMethodRaw.includes("prompt") ? "PromptPay" :
    paymentMethodRaw.includes("bank") ? "Bank Transfer" :
    (paymentMethodRaw.includes("credit") || paymentMethodRaw.includes("paypal") || paymentMethodRaw.includes("card")) ? "Credit Card" :
    paymentMethodRaw.includes("cash") ? "Cash" : "Other";
  const paymentDate = toStr(payload.paid_at || nowIso()).slice(0, 10);
  const alreadyVerified = toStr(storedPaymentField(env, existing?.fields, "PAYMENT_STATUS", "Payment Status")).toLowerCase() === "paid"
    && toStr(storedPaymentField(env, existing?.fields, "VERIFICATION_STATUS", "Verification Status")).toLowerCase() === "verified";
  const verified = alreadyVerified || (toStr(payload.payment_status).toLowerCase() === "paid"
    && toStr(payload.verification_status).toLowerCase() === "verified");

  const fields = compact({
    [toStr(env.AT_PAYMENTS__PAYMENT_REF || "Payment Reference")]: payload.payment_ref,
    [toStr(env.AT_PAYMENTS__PAYMENT_DATE || "Payment Date")]: paymentDate,
    [toStr(env.AT_PAYMENTS__AMOUNT || "Amount")]: payload.amount,
    [toStr(env.AT_PAYMENTS__PAYMENT_STATUS || "Payment Status")]: verified ? "Paid" : "Pending",
    [toStr(env.AT_PAYMENTS__PAYMENT_METHOD || "Payment Method")]: paymentMethod,
    [toStr(env.AT_PAYMENTS__NOTES || "Notes")]: toStr(payload.notes) || undefined,
    [toStr(env.AT_PAYMENTS__VERIFICATION_STATUS || "Verification Status")]: verified ? "verified" : "pending_review",
    [toStr(env.AT_PAYMENTS__PAYMENT_INTENT_STATUS || "Payment Intent Status")]: verified ? "Confirmed" : "Pending Confirmation",
    [toStr(env.AT_PAYMENTS__PACKAGE_CODE || "Package Code")]: toStr(payload.package_code) || undefined,
    [toStr(env.AT_PAYMENTS__SESSION_ID || "session_id")]: toStr(payload.session_id) || undefined,
    [toStr(env.AT_PAYMENTS__PAYMENT_STAGE || "payment_stage")]: toStr(payload.payment_stage) || undefined,
    [toStr(env.AT_PAYMENTS__PAYMENT_TYPE || "payment_type")]:
      ["deposit", "final", "tips", "full", "extension"].includes(toStr(payload.payment_stage)) ? toStr(payload.payment_stage) : undefined,
    [toStr(env.AT_PAYMENTS__CREATED_AT || "Created At")]: existing?.id ? undefined : (payload.created_at || nowIso()),
  });

  if (existing?.id) {
    if (options.protect_liff_signup_intent) {
      const amount = readMatchingLiffSignupIntentAmount(env, existing, payload);
      return { ok: true, mode: "reuse", record_id: existing.id, amount };
    }
    if (payload.payment_stage === "membership" && LIFF_RENEWAL_SESSION.test(toStr(payload.session_id))) {
      for (const key of ["SESSION_ID", "PACKAGE_CODE", "AMOUNT", "PAYMENT_STAGE"]) {
        const fallback={SESSION_ID:"session_id",PACKAGE_CODE:"Package Code",AMOUNT:"Amount",PAYMENT_STAGE:"payment_stage"}[key];
        const field=toStr(env[`AT_PAYMENTS__${key}`] || fallback);
        if (String(storedPaymentField(env, existing.fields, key, fallback) ?? "") !== String(fields[field] ?? "")) throw new Error("renewal_payment_identity_conflict");
      }
      if (!verified || alreadyVerified) return { ok:true, mode:"reuse", record_id:existing.id };
      // Official Verify settles the pending renewal: money status only, the rest of the intent stays.
      await airtablePatch(env, table, existing.id, {
        [toStr(env.AT_PAYMENTS__PAYMENT_DATE || "Payment Date")]: paymentDate,
        [toStr(env.AT_PAYMENTS__PAYMENT_STATUS || "Payment Status")]: "Paid",
        [toStr(env.AT_PAYMENTS__VERIFICATION_STATUS || "Verification Status")]: "verified",
        [toStr(env.AT_PAYMENTS__PAYMENT_INTENT_STATUS || "Payment Intent Status")]: "Confirmed",
      }, { typecast });
      return { ok:true, mode:"update", record_id:existing.id };
    }
    await airtablePatch(env, table, existing.id, fields, { typecast });
    return { ok: true, mode: "update", record_id: existing.id };
  }

  if (payload.payment_stage === "membership" && LIFF_RENEWAL_SESSION.test(toStr(payload.session_id))) {
    // Concurrent creation must never reset money truth written by Official
    // Verify between the lookup and upsert. Blank new rows are pending, not paid.
    const intentFields = { ...fields };
    for (const name of ["PAYMENT_STATUS", "VERIFICATION_STATUS", "PAYMENT_INTENT_STATUS", "PAYMENT_DATE"]) {
      const fallback = { PAYMENT_STATUS:"Payment Status", VERIFICATION_STATUS:"Verification Status", PAYMENT_INTENT_STATUS:"Payment Intent Status", PAYMENT_DATE:"Payment Date" }[name];
      delete intentFields[toStr(env[`AT_PAYMENTS__${name}`] || fallback)];
    }
    const data = await airtableFetch(env, encodeURIComponent(table), {
      method: "PATCH",
      body: JSON.stringify({ performUpsert: { fieldsToMergeOn: [toStr(env.AT_PAYMENTS__PAYMENT_REF || "Payment Reference")] }, records: [{ fields:intentFields }], ...(typecast ? { typecast:true } : {}) }),
    });
    if (data?.records?.length !== 1 || !data.records[0]?.id) throw new Error("renewal_payment_upsert_failed");
    return { ok:true, mode:"upsert", record_id:data.records[0].id };
  }

  const created = await airtableCreate(env, table, fields, { typecast });
  return { ok: true, mode: "create", record_id: created?.id || null };
}

async function updateSessionFromPayment(env, payload) {
  const session = await findSessionBySessionId(env, payload.session_id);
  if (!session?.id) {
    return { ok: false, skipped: true, reason: "session_not_found" };
  }

  // Money truth must not advance the booking/model lifecycle. Session Status,
  // status/session_state and model_session_state stay owned by their existing
  // lifecycle contracts. This write only projects payment state.
  const currentPaymentStatus = toStr(
    session.fields?.[toStr(env.AT_SESSIONS__PAYMENT_STATUS || "payment_status")] ||
    session.fields?.payment_status
  ).toLowerCase();
  const nextPaymentStatus =
    payload.stage === "deposit" ? "partial" :
    ["final", "full", "membership"].includes(payload.stage) ? "paid" :
    currentPaymentStatus;

  const fields = compact({
    [toStr(env.AT_SESSIONS__PAYMENT_STATUS || "payment_status")]: nextPaymentStatus || undefined,
    [toStr(env.AT_SESSIONS__PAYMENT_REF || "payment_ref")]:
      // Read back by name: AT_SESSIONS__PAYMENT_REF holds a field id. Replacing the
      // reference a job was issued with breaks the customer's and the model's links.
      payload.stage === "deposit" && !toStr(session.fields?.[toStr(env.AT_SESSIONS__PAYMENT_REF || "payment_ref")] ?? session.fields?.payment_ref)
        ? payload.payment_ref
        : undefined,
  });

  if (Object.keys(fields).length) {
    await airtablePatch(env, getSessionsTable(env), session.id, fields);
  }

  return {
    ok: true,
    session_record_id: session.id,
    payment_status: nextPaymentStatus || null,
    lifecycle_unchanged: true,
  };
}

async function awardPointsIfEligible(env, payload) {
  // Retired: Base Points Phase 1 in index.phase1.js is the only canonical
  // points writer. This legacy hook must never touch Airtable after money
  // truth is committed, otherwise an auxiliary ledger failure can make an
  // Official Verify look failed after Payments is already Paid/verified.
  return {
    ok: true,
    skipped: true,
    awarded: false,
    reason: "legacy_points_writer_retired",
    canonical_writer: "points_phase1",
    payment_ref: toStr(payload?.payment_ref) || null,
  };
}

/* -------------------------------------------------- */
/* handlers */
/* -------------------------------------------------- */
async function handlePing(req, env) {
  return withCors(
    req,
    env,
    jsonResponse({
      ok: true,
      worker: "payments-worker",
      lock: LOCK,
      ts: Date.now(),
      env: {
        airtable_base_id: toStr(env.AIRTABLE_BASE_ID),
        payments_table: getPaymentsTable(env),
        sessions_table: getSessionsTable(env),
        points_ledger_table: getPointsLedgerTable(env),
        telegram_chat_id: toStr(env.TELEGRAM_CHAT_ID || "-1003546439681"),
        tg_thread_confirm: toStr(env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "21"),
        tg_thread_points: toStr(env.TG_THREAD_POINTS || "17"),
      },
    })
  );
}

async function handleVerify(req, env) {
  const body = await readJson(req);

  try {
    const session_id = toStr(assertRequired(body.session_id, "session_id"));
    const payment_stage = normalizeStage(body.payment_stage || body.payment_type || "deposit");
    const amount = ensurePositiveNumber(body.amount, "amount");
    const payment_method = toStr(body.payment_method);
    const member_email = toStr(body.member_email || body.email);
    const package_code = toStr(body.package_code || body.package);
    const notes = toStr(body.notes || body.note);
    const receipt_url = toStr(body.receipt_url || body.slip_url);
    const paid_at = toStr(body.paid_at || nowIso());
    const payment_ref = toStr(body.payment_ref || body.transaction_ref || makePaymentRef("pay"));
    const verify_strict = truthy(env.VERIFY_STRICT);
    const signupIntent = isPrivateLiffSignupPayment({ sessionId: session_id, stage: payment_stage, packageCode: package_code, notes });
    if (signupIntent && hasLegacyLiffSignupRenewalAmount(package_code, amount)) {
      throw new Error("liff_signup_legacy_renewal_amount");
    }

    const duplicateByRef = await findPaymentByPaymentRef(env, payment_ref);
    if (duplicateByRef?.id) {
      const signupAmount = signupIntent
        ? readMatchingLiffSignupIntentAmount(env, duplicateByRef, { session_id, payment_stage, package_code, amount })
        : undefined;
      if (LIFF_RENEWAL_SESSION.test(session_id)) {
        const f = duplicateByRef.fields || {};
        if (toStr(storedPaymentField(env, f, "SESSION_ID", "session_id")) !== session_id
          || toStr(storedPaymentField(env, f, "PACKAGE_CODE", "Package Code")) !== package_code
          || toNum(storedPaymentField(env, f, "AMOUNT", "Amount")) !== amount
          || toStr(storedPaymentField(env, f, "PAYMENT_STAGE", "payment_stage")) !== payment_stage) {
          throw new Error("renewal_payment_identity_conflict");
        }
      }
      return withCors(
        req,
        env,
        jsonResponse({
          ok: true,
          duplicated: true,
          idempotent: true,
          reason: "payment_ref_already_exists",
          ...(signupIntent ? { amount: signupAmount, payment_stage, package_code } : {}),
          payment_ref,
          session_id,
          existing_record_id: duplicateByRef.id,
        })
      );
    }

    const duplicateByStage = await findSuccessfulPaymentBySessionAndType(env, session_id, payment_stage);
    if (duplicateByStage?.id && verify_strict) {
      if (signupIntent) throw new Error("liff_signup_already_verified");
      return withCors(
        req,
        env,
        jsonResponse({
          ok: true,
          duplicated: true,
          idempotent: true,
          reason: "session_id_payment_type_already_verified",
          payment_ref,
          session_id,
          existing_record_id: duplicateByStage.id,
        })
      );
    }

    const paymentWrite = await createOrUpdatePaymentIntent(env, {
      session_id,
      payment_stage,
      amount,
      payment_method,
      member_email,
      package_code,
      notes,
      receipt_url,
      paid_at,
      payment_ref,
      payment_status: "pending",
      verification_status: "pending",
      intent_status: receipt_url ? "manual_slip_submitted" : "manual_review",
      created_at: nowIso(),
    }, { protect_liff_signup_intent: signupIntent });

    try {
      await telegramSend(
        env,
        payment_stage === "membership" ? [
          "🧾 <b>เปิดรายการชำระค่าสมาชิกแล้ว</b>",
          `แพ็กเกจ ${esc(package_code || "รอตรวจสอบ")} · <b>${Number(amount).toLocaleString("th-TH")} บาท</b>`,
          receipt_url ? "มีหลักฐานแนบ · รอตรวจยอดรับเงินจริง" : "รอหลักฐานการชำระ · ยังไม่ยืนยันยอดรับเงิน",
          "หากลูกค้าเปิด QR ไม่ได้ ให้ตรวจรายการตามเลขอ้างอิงนี้ก่อนส่งลิงก์เฉพาะรายการในแชตส่วนตัว",
          `เลขอ้างอิง <code>${esc(payment_ref)}</code>`,
        ].join("\n") : [
          "🧾 <b>PAYMENT INTENT CREATED</b>",
          `Session: <code>${esc(session_id)}</code>`,
          `Stage: <b>${esc(payment_stage)}</b>`,
          `Amount: <b>${Number(amount || 0)} THB</b>`,
          `Payment Ref: <code>${esc(payment_ref)}</code>`,
          package_code ? `Package: <b>${esc(package_code)}</b>` : "",
          member_email ? `Member: ${esc(member_email)}` : "",
        ].filter(Boolean).join("\n"),
        env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "21"
      );
    } catch (_) {}

    return withCors(
      req,
      env,
      jsonResponse({
        ok: true,
        session_id,
        payment_stage,
        payment_ref,
        amount,
        payment_method,
        payment_write: paymentWrite,
        status: "pending",
        verification_status: "pending",
      })
    );
  } catch (err) {
    return withCors(
      req,
      env,
      jsonResponse({ ok: false, error: String(err?.message || err) }, /^liff_signup_/.test(String(err?.message)) ? 409 : 400)
    );
  }
}

async function handleNotify(req, env) {
  if (!isInternalAuthed(req, env)) {
    return withCors(req, env, jsonResponse({ ok: false, error: "unauthorized" }, 401));
  }

  const body = await readJson(req);

  try {
    const payment_ref = toStr(assertRequired(body.payment_ref || body.transaction_ref, "payment_ref"));
    const stage = normalizeStage(body.stage || body.payment_stage || body.payment_type || "deposit");
    const session_id = toStr(body.session_id);
    const amount_thb = ensurePositiveNumber(body.amount_thb || body.amount, "amount_thb");
    const member_email = toStr(body.member_email || body.email);
    const package_code = toStr(body.package_code || body.package);
    const payment_method = toStr(body.payment_method);
    const receipt_url = toStr(body.receipt_url || body.slip_url);
    const paid_at = toStr(body.paid_at || nowIso());

    const paymentWrite = await createOrUpdatePaymentIntent(env, {
      session_id,
      payment_stage: stage,
      amount: amount_thb,
      payment_method,
      member_email,
      package_code,
      receipt_url,
      paid_at,
      payment_ref,
      payment_status: "paid",
      verification_status: "verified",
      intent_status: receipt_url ? "manual_slip_submitted" : "manual_review",
      created_at: nowIso(),
    }, {
      // Only the internal Official Verify path may extend Airtable select choices
      // for canonical membership packages. Public/browser verify paths keep
      // schema typecasting disabled.
      allow_membership_schema_typecast: true,
    });

    const session_updated = session_id && stage !== "shop"
      ? await updateSessionFromPayment(env, {
          payment_ref,
          stage,
          session_id,
          amount_thb,
          member_email,
          package_code,
          receipt_url,
          paid_at,
        })
      : { ok: false, skipped: true, reason: "missing_session_id" };

    // Re-read committed money truth into the derived Session cache. A cache
    // failure must never reclassify an already committed payment as failed.
    const paid_received_projection = await requestSessionPaidProjection(env, {
      session_id, stage, payment_ref,
    });

    const points_ledger = await awardPointsIfEligible(env, {
      payment_ref,
      stage,
      session_id,
      amount_thb,
      member_email,
      package_code,
    });

    try {
      await telegramSend(
        env,
        [
          "✅ <b>PAYMENT NOTIFIED / PAID</b>",
          `Ref: <code>${esc(payment_ref)}</code>`,
          stage ? `Stage: <b>${esc(stage)}</b>` : "",
          session_id ? `Session: <code>${esc(session_id)}</code>` : "",
          package_code ? `Package: <b>${esc(package_code)}</b>` : "",
          amount_thb ? `Amount: <b>${Number(amount_thb)} THB</b>` : "",
          member_email ? `Member: ${esc(member_email)}` : "",
          session_updated?.ok ? "Session updated: <b>yes</b>" : "Session updated: <b>no</b>",
        ].filter(Boolean).join("\n"),
        env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "21"
      );
    } catch (_) {}

    if (points_ledger && points_ledger.ok && points_ledger.awarded) {
      try {
        await telegramSend(
          env,
          [
            "🎯 <b>POINTS AWARDED</b>",
            `Ref: <code>${esc(payment_ref)}</code>`,
            `Points: <b>${Number(points_ledger.points || 0)}</b>`,
            amount_thb ? `Amount: <b>${Number(amount_thb)} THB</b>` : "",
            member_email ? `Member: ${esc(member_email)}` : "",
          ].filter(Boolean).join("\n"),
          env.TG_THREAD_POINTS || "17"
        );
      } catch (_) {}
    }

    return withCors(
      req,
      env,
      jsonResponse({
        ok: true,
        payment_ref,
        stage,
        session_id,
        amount_thb,
        payment_write: paymentWrite,
        ...(paid_received_projection.status !== "skipped" ? { paid_received_projection } : {}),
        session_updated,
        points_ledger,
      })
    );
  } catch (err) {
    return withCors(
      req,
      env,
      jsonResponse({ ok: false, error: String(err?.message || err) }, 400)
    );
  }
}

async function handleConfirmLink(req, env) {
  const denied = serviceAuthRequired(req, env, [
    "AUTH_SERVICE_ADMIN_TO_PAYMENTS",
    "AUTH_SERVICE_IMMIGRATE_TO_PAYMENTS",
  ]);
  if (denied) return denied;

  const body = await readJson(req);

  try {
    const session_id = toStr(body.session_id || makeSessionId("sess"));
    const client_name = toStr(assertRequired(body.client_name, "client_name"));
    const model_name = toStr(assertRequired(body.model_name, "model_name"));
    const job_type = toStr(assertRequired(body.job_type, "job_type"));
    const job_date = toStr(assertRequired(body.job_date, "job_date"));
    const start_time = toStr(assertRequired(body.start_time, "start_time"));
    const end_time = toStr(assertRequired(body.end_time, "end_time"));
    const location_name = toStr(assertRequired(body.location_name, "location_name"));
    const google_map_url = toStr(body.google_map_url);
    const amount_thb = ensurePositiveNumber(body.amount_thb || body.amount, "amount_thb");
    const pay_model_thb =
      body.pay_model_thb == null &&
      body.pay_model == null &&
      body.model_pay_thb == null &&
      body.model_pay == null
        ? undefined
        : ensureNonNegativeNumber(
            body.pay_model_thb ?? body.pay_model ?? body.model_pay_thb ?? body.model_pay,
            "pay_model_thb"
          );
    const payment_type = normalizeStage(body.payment_type || body.payment_stage || "full");
    const payment_method = toStr(body.payment_method);
    const note = toStr(body.note || body.notes);

    const payment_ref = toStr(body.payment_ref || makePaymentRef("pay"));
    const created_at = nowIso();
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + getConfirmTokenTtlSeconds(env);

    const base = getWebBaseUrl(env);
    const customerConfirmPage = buildAbsoluteUrl(body.confirm_page || "/confirm/job-confirmation", base);
    const modelConfirmPage = buildAbsoluteUrl(body.model_confirm_page || "/confirm/job-model", base);

    const confirmKey = getConfirmKey(env);

    const customerPayload = {
      kind: "customer_confirm",
      role: "customer",
      session_id,
      payment_ref,
      payment_type,
      iat: issuedAt,
      exp: expiresAt,
    };

    const modelPayload = {
      kind: "model_confirm",
      role: "model",
      session_id,
      payment_ref,
      payment_type,
      iat: issuedAt,
      exp: expiresAt,
    };

    const customer_t = await signConfirmToken(customerPayload, confirmKey);
    const model_t = await signConfirmToken(modelPayload, confirmKey);

    await createConfirmTokenRecord(env, customer_t, customerPayload);
    await createConfirmTokenRecord(env, model_t, modelPayload);

    const session_write = await createSessionIfMissing(env, {
      session_id,
      payment_ref,
      payment_type,
      payment_status: "pending",
      status: "pending",
      amount_thb,
      pay_model_thb,
      client_name,
      model_name,
      job_type,
      job_date,
      start_time,
      end_time,
      location_name,
      google_map_url,
      note,
      created_at,
    });

    const payment_write = await createOrUpdatePaymentIntent(env, {
      session_id,
      payment_ref,
      payment_stage: payment_type,
      amount: amount_thb,
      payment_method,
      notes: note,
      created_at,
      payment_status: "pending",
      verification_status: "pending",
      intent_status: "manual_review",
    });

    const customer_confirmation_url = `${customerConfirmPage}?t=${encodeURIComponent(customer_t)}`;
    const model_confirmation_url = `${modelConfirmPage}?t=${encodeURIComponent(model_t)}`;

    try {
      await telegramSend(
        env,
        [
          "🔗 <b>CONFIRM LINKS CREATED</b>",
          `Session: <code>${esc(session_id)}</code>`,
          `Payment Ref: <code>${esc(payment_ref)}</code>`,
          `Client: <b>${esc(client_name)}</b>`,
          `Model: <b>${esc(model_name)}</b>`,
          `Type: <b>${esc(job_type)}</b>`,
          `Amount: <b>${Number(amount_thb)} THB</b>`,
          pay_model_thb != null ? `Pay Model: <b>${Number(pay_model_thb)} THB</b>` : "",
        ].join("\n"),
        env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "21"
      );
    } catch (_) {}

    return withCors(
      req,
      env,
      jsonResponse({
        ok: true,
        session_id,
        payment_ref,
        customer_t,
        model_t,
        customer_confirmation_url,
        model_confirmation_url,
        payment_write,
        session_write,
      })
    );
  } catch (err) {
    return withCors(
      req,
      env,
      jsonResponse({ ok: false, error: String(err?.message || err) }, 400)
    );
  }
}

async function handleConfirmVerify(req, env) {
  const body = await readJson(req);

  try {
    const claims = await verifyConfirmToken(env, body.t || body.token, {
      expectedRole: toStr(body.expected_role),
    });
    return withCors(
      req,
      env,
      jsonResponse({
        ok: true,
        claims: {
          kind: claims.kind,
          role: claims.role,
          session_id: claims.session_id,
          payment_ref: claims.payment_ref,
          payment_type: claims.payment_type,
          iat: claims.iat,
          exp: claims.exp,
        },
      })
    );
  } catch (err) {
    return withCors(
      req,
      env,
      jsonResponse({ ok: false, error: String(err?.message || err) }, 401)
    );
  }
}

/* -------------------------------------------------- */
/* worker */
/* -------------------------------------------------- */
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method.toUpperCase();

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(req, env),
      });
    }

    if (method === "GET" && (path === "/ping" || path === "/health")) {
      return handlePing(req, env);
    }

    if (method === "POST" && path === "/v1/internal/pay/verify") {
      const denied = serviceAuthRequired(req, env, "AUTH_SERVICE_EVENTS_TO_PAYMENTS");
      if (denied) return denied;
      return handleVerify(req, env);
    }

    if (method === "POST" && path === "/v1/confirm/link") {
      return handleConfirmLink(req, env);
    }

    if (method === "POST" && path === "/v1/confirm/verify") {
      return handleConfirmVerify(req, env);
    }

    if (method === "POST" && path === "/v1/pay/verify") {
      return handleVerify(req, env);
    }

    if (method === "POST" && path === "/v1/payments/notify") {
      return handleNotify(req, env);
    }

    return withCors(req, env, jsonResponse({ ok: false, error: "not_found" }, 404));
  },
};

export {
  createConfirmTokenRecord,
  getConfirmTokenTtlSeconds,
  signConfirmToken,
  verifyConfirmToken,
};
