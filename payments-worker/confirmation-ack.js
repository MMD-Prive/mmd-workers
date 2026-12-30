import { modelLinkReplaced } from "../shared/model-link-currency.mjs";
import { privateThirtyPercentDeposit } from "../shared/sigil-deposit-start.mjs";
import { readVerifiedSessionBalance } from "./verified-session-balance.js";
import { confirmationRevision } from "../shared/confirmation-revision.mjs";
import { stablePaymentRef } from "./unified-payment-proof.js";
import { formulaValue } from "./lib/payment-primitives.js";
import { bothModelNames, moneyRecordFor } from "../shared/paired-job.mjs";
const AIRTABLE_API = "https://api.airtable.com/v0";
export const CONFIRM_ACK_PATH = "/v1/confirm/ack";
export const CONFIRM_CONTEXT_PATH = "/v1/confirm/context";

function clean(value, max = 5000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function json(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

function allowedOrigins(env = {}) {
  return clean(env.ALLOWED_ORIGINS || "", 5000)
    .replace(/^['\"]|['\"]$/g, "")
    .split(",")
    .map((value) => value.trim().replace(/^['\"]|['\"]$/g, ""))
    .filter(Boolean);
}

function corsHeaders(request, env = {}) {
  const origin = clean(request.headers.get("origin"), 500);
  const allowed = allowedOrigins(env);
  const headers = {
    "access-control-allow-methods": "POST,OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
  if (origin && allowed.includes(origin)) headers["access-control-allow-origin"] = origin;
  return headers;
}

function withCors(request, env, response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env))) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isAllowedOrigin(request, env = {}) {
  const origin = clean(request.headers.get("origin"), 500);
  return Boolean(origin && allowedOrigins(env).includes(origin));
}

function base64UrlDecode(input) {
  const value = clean(input).replace(/-/g, "+").replace(/_/g, "/");
  const padded = value.padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToHex(digest);
}

function confirmationSecret(env = {}) {
  return clean(env.PAYMENT_CONFIRMATION_SIGNING_SECRET || env.CONFIRM_KEY, 5000);
}

async function verifyToken(env, token, expectedRole) {
  const raw = clean(token, 12000);
  const [payloadPart, suppliedSignature, extra] = raw.split(".");
  if (!payloadPart || !suppliedSignature || extra !== undefined) throw new Error("invalid_confirmation_token");

  const secret = confirmationSecret(env);
  if (!secret) {
    const error = new Error("confirmation_signing_not_ready");
    error.status = 503;
    throw error;
  }

  const expectedSignature = await hmacSha256Hex(payloadPart, secret);
  if (expectedSignature.length !== suppliedSignature.length) throw new Error("invalid_confirmation_token_signature");
  let mismatch = 0;
  for (let i = 0; i < expectedSignature.length; i += 1) {
    mismatch |= expectedSignature.charCodeAt(i) ^ suppliedSignature.charCodeAt(i);
  }
  if (mismatch !== 0) throw new Error("invalid_confirmation_token_signature");

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadPart));
  } catch {
    throw new Error("invalid_confirmation_token");
  }

  const role = clean(payload?.role, 40);
  const kind = clean(payload?.kind, 80);
  const validKind =
    (role === "customer" && kind === "customer_confirm") ||
    (role === "model" && kind === "model_confirm");
  if (!validKind || !["customer", "model"].includes(role)) throw new Error("invalid_confirmation_token_purpose");
  if (!expectedRole || expectedRole !== role) throw new Error("confirmation_role_mismatch");
  if (!clean(payload?.session_id, 200) || !clean(payload?.payment_ref, 200)) throw new Error("invalid_confirmation_token_subject");

  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(payload?.iat) || !Number.isInteger(payload?.exp) || payload.exp <= payload.iat) {
    throw new Error("invalid_confirmation_token_lifetime");
  }
  if (payload.iat > now + 60) throw new Error("confirmation_token_not_yet_valid");
  if (payload.exp <= now) {
    const error = new Error("confirmation_token_expired");
    error.status = 410;
    throw error;
  }

  if (!env.PAY_SESSIONS_KV) {
    const error = new Error("confirmation_token_store_not_ready");
    error.status = 503;
    throw error;
  }
  const tokenHash = await sha256Hex(raw);
  const storedRaw = await env.PAY_SESSIONS_KV.get(`sig:${tokenHash.slice(0, 24)}`);
  if (!storedRaw) throw new Error("confirmation_token_not_active");

  let stored;
  try {
    stored = JSON.parse(storedRaw);
  } catch {
    throw new Error("confirmation_token_record_invalid");
  }
  for (const field of ["kind", "role", "session_id", "payment_ref", "payment_type", "iat", "exp"]) {
    if (stored?.[field] !== payload?.[field]) throw new Error("confirmation_token_record_mismatch");
  }
  return payload;
}

function airtableConfig(env = {}) {
  const baseId = clean(env.AIRTABLE_BASE_ID, 100);
  const tableId = clean(env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX", 100);
  const apiKey = clean(env.AIRTABLE_API_KEY, 5000);
  if (!baseId || !tableId || !apiKey) {
    const error = new Error("airtable_not_ready");
    error.status = 503;
    throw error;
  }
  return { baseId, tableId, apiKey };
}

function sessionFields(env = {}) {
  return {
    paymentRef: clean(env.AT_SESSIONS__PAYMENT_REF || "fldojgjSQLaO0uQLX", 100),
    customerAck: clean(env.AT_SESSIONS__CUSTOMER_ACK_AT || "fldJSS5GNN7quJwa8", 100),
    modelAck: clean(env.AT_SESSIONS__MODEL_ACK_AT || "fldFgkHXivIAThfDz", 100),
    sessionStatus: clean(
      env.AT_SESSIONS__SESSION_STATUS || env.AIRTABLE_SESSIONS_STATUS_FIELD || "fldmwuvOaiCFdzzRa",
      100,
    ),
    modelSessionState: clean(env.AT_SESSIONS__MODEL_SESSION_STATE || "fld57fhdWqIcOy4Jp", 100),
    modelSessionStateUpdatedAt: clean(env.AT_SESSIONS__MODEL_SESSION_STATE_UPDATED_AT || "fldFJI1Leni6wvzR4", 100),
    clientName: clean(env.AT_SESSIONS__CLIENT_NAME || "fldMvnQ0BzDfHUYjT", 100),
    modelName: clean(env.AT_SESSIONS__MODEL_NAME || "flddVz6eoWRHrzIQr", 100),
    jobType: clean(env.AT_SESSIONS__JOB_TYPE || "fldjK3U9bghnj7xUe", 100),
    jobDate: clean(env.AT_SESSIONS__JOB_DATE || "fldpnqoIsUMfN7y3c", 100),
    startTime: clean(env.AT_SESSIONS__START_TIME || "fldBeG0FkWwa8kgnp", 100),
    endTime: clean(env.AT_SESSIONS__END_TIME || "fldiDSz0wW9Ct9I3P", 100),
    locationName: clean(env.AT_SESSIONS__LOCATION_NAME || "fldIiRpaxoafjTkFt", 100),
  };
}

async function airtableRequest(env, path, init = {}) {
  const { baseId, apiKey } = airtableConfig(env);
  const response = await fetch(`${AIRTABLE_API}/${baseId}/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error("airtable_request_failed");
    error.status = response.status >= 500 ? 503 : 500;
    throw error;
  }
  return data;
}

async function findSession(env, sessionId) {
  const { tableId } = airtableConfig(env);
  const formula = `{session_id}='${formulaValue(sessionId)}'`;
  const query = new URLSearchParams({
    maxRecords: "1",
    filterByFormula: formula,
    returnFieldsByFieldId: "true",
  });
  const data = await airtableRequest(env, `${encodeURIComponent(tableId)}?${query.toString()}`, { method: "GET" });
  return data?.records?.[0] || null;
}

async function assertSessionMatchesClaims(env, session, claims) {
  const fields = sessionFields(env);
  const sessionPaymentRef = clean(session?.fields?.[fields.paymentRef], 200);
  // Same subject rule as /v1/confirm/details: the signed ref, or the session's
  // stable final ref once the balance intent exists. Details and ack must agree,
  // otherwise a link can render but never be acknowledged.
  const accepted = new Set([clean(claims.payment_ref, 200), await stablePaymentRef(claims.session_id, "final")]);
  if (sessionPaymentRef && !accepted.has(sessionPaymentRef)) {
    const error = new Error("confirmation_session_mismatch");
    error.status = 409;
    throw error;
  }
}

function safeConfirmationContext(env, session, role) {
  const fields = sessionFields(env);
  const source = session?.fields || {};
  return {
    job_type: clean(source[fields.jobType], 120) || null,
    job_date: clean(source[fields.jobDate], 120) || null,
    start_time: clean(source[fields.startTime], 120) || null,
    end_time: clean(source[fields.endTime], 120) || null,
    location_name: clean(source[fields.locationName], 300) || null,
    counterpart_name:
      role === "customer"
        ? clean(bothModelNames(source, clean(source[fields.modelName], 120)), 240) || null
        : clean(source[fields.clientName], 120) || null,
    acknowledged_at:
      clean(source[role === "customer" ? fields.customerAck : fields.modelAck], 200) || null,
  };
}

function shouldPromoteCustomerStatus(value) {
  const normalized = clean(value, 80).toLowerCase();
  return !normalized || normalized === "pending";
}

async function patchAcknowledgement(env, session, role) {
  const { tableId } = airtableConfig(env);
  const fields = sessionFields(env);
  const fieldId = role === "customer" ? fields.customerAck : fields.modelAck;
  const existing = clean(session?.fields?.[fieldId], 200);
  const promoteCustomerStatus =
    role === "customer" && shouldPromoteCustomerStatus(session?.fields?.[fields.sessionStatus]);
  const currentModelSessionState = clean(session?.fields?.[fields.modelSessionState], 80).toLowerCase();
  const seedModelSessionState = role === "model" && !currentModelSessionState;

  if (existing && !promoteCustomerStatus && !seedModelSessionState) {
    return {
      acknowledged_at: existing,
      idempotent: true,
      session_status_promoted: false,
      model_session_state_seeded: false,
    };
  }

  const acknowledgedAt = existing || new Date().toISOString();
  const patchFields = {};
  if (!existing) patchFields[fieldId] = acknowledgedAt;
  if (promoteCustomerStatus) patchFields[fields.sessionStatus] = "Confirmed";
  if (seedModelSessionState) {
    patchFields[fields.modelSessionState] = "confirmed";
    patchFields[fields.modelSessionStateUpdatedAt] = acknowledgedAt;
  }

  await airtableRequest(env, `${encodeURIComponent(tableId)}/${encodeURIComponent(session.id)}?returnFieldsByFieldId=true`, {
    method: "PATCH",
    body: JSON.stringify({ fields: patchFields }),
  });
  return {
    acknowledged_at: acknowledgedAt,
    idempotent: Boolean(existing),
    session_status_promoted: promoteCustomerStatus,
    model_session_state_seeded: seedModelSessionState,
  };
}

function errorStatus(error) {
  if (Number.isInteger(error?.status)) return error.status;
  const code = clean(error?.message, 200);
  if (code === "confirmation_token_expired") return 410;
  if (code.startsWith("airtable_")) return 503;
  return 401;
}

export async function authorizeConfirmationRequest(request, env) {
  if (!isAllowedOrigin(request, env)) return { response: withCors(request, env, json({ ok: false, error: "origin_not_allowed" }, 403)) };
  const body = await request.json().catch(() => null);
  const token = clean(body?.t || body?.token, 12000);
  const expectedRole = clean(body?.expected_role || body?.role, 40).toLowerCase();
  if (!token) return { response: withCors(request, env, json({ ok: false, error: "confirmation_token_required" }, 400)) };
  if (!["customer", "model"].includes(expectedRole)) {
    return { response: withCors(request, env, json({ ok: false, error: "expected_role_required" }, 400)) };
  }
  try {
    const claims = await verifyToken(env, token, expectedRole);
    const session = await findSession(env, claims.session_id);
    if (!session?.id) return { response: withCors(request, env, json({ ok: false, error: "session_not_found" }, 404)) };
    await assertSessionMatchesClaims(env, session, claims);
    // The job now belongs to another model. Show nothing and accept nothing.
    if (modelLinkReplaced(session.fields, claims)) throw new Error("confirmation_token_not_active");
    // The second model's money is the customer's job. A second model who was taken off the job has none.
    const money = await moneyRecordFor(session, (id) => findSession(env, id), env).catch((error) => {
      if (error?.message === "paired_job_changed") throw new Error("confirmation_token_not_active");
      throw error;
    });
    return { claims, session, expectedRole, body, money };
  } catch (error) {
    return {
      response: withCors(request, env, json({ ok: false, error: clean(error?.message || "confirmation_authorization_failed", 200) }, errorStatus(error))),
    };
  }
}

export async function handleConfirmationContext(request, env = {}) {
  if (request.method.toUpperCase() === "OPTIONS") return withCors(request, env, new Response(null, { status: 204 }));
  if (request.method.toUpperCase() !== "POST") return withCors(request, env, json({ ok: false, error: "method_not_allowed" }, 405));

  const authorized = await authorizeConfirmationRequest(request, env);
  if (authorized.response) return authorized.response;

  return withCors(request, env, json({
    ok: true,
    role: authorized.expectedRole,
    session_id: authorized.claims.session_id,
    confirmation: safeConfirmationContext(env, authorized.session, authorized.expectedRole),
  }));
}

async function runConfirmationAck(request, env, trace) {
  if (request.method.toUpperCase() === "OPTIONS") return withCors(request, env, new Response(null, { status: 204 }));
  if (request.method.toUpperCase() !== "POST") return withCors(request, env, json({ ok: false, error: "method_not_allowed" }, 405));

  trace.stage = "authorization";
  const authorized = await authorizeConfirmationRequest(request, env);
  if (authorized.response) return authorized.response;

  trace.role = authorized.expectedRole;
  trace.session_id = authorized.claims.session_id;
  try {
    trace.stage = "revision";
    const revision = await confirmationRevision(env, authorized.session, authorized.claims.session_id);
    if (revision.confirmation_change_pending) return withCors(request, env, json({ok:false,error:"confirmation_change_pending"},409));
    const seenRevision = clean(authorized.body?.confirmation_revision, 80);
    if ((revision.confirmation_revision_required || seenRevision) && seenRevision !== revision.confirmation_revision) {
      return withCors(request, env, json({ok:false,error:"confirmation_details_changed_reload_required"},409));
    }
    const depositDue = privateThirtyPercentDeposit(authorized.money.fields);
    if (depositDue) {
      trace.stage = "payment";
      const balance = await readVerifiedSessionBalance(env, authorized.money);
      if (balance.verified_deposit_thb < depositDue) {
        return withCors(request, env, json({ok:false,error:"verified_deposit_required"},409));
      }
    }
    trace.stage = "write";
    const ack = await patchAcknowledgement(env, authorized.session, authorized.expectedRole);
    trace.stage = "complete";
    return withCors(request, env, json({
      ok: true,
      role: authorized.expectedRole,
      session_id: authorized.claims.session_id,
      acknowledged_at: ack.acknowledged_at,
      idempotent: ack.idempotent,
      session_status_promoted: ack.session_status_promoted,
      model_session_state_seeded: ack.model_session_state_seeded,
    }));
  } catch (error) {
    return withCors(request, env, json({ ok: false, error: clean(error?.message || "confirmation_ack_failed", 200) }, errorStatus(error)));
  }
}

// Only allowlisted metadata enters the receipt/log; never serialize requests or errors.
const ACK_RECEIPT_CODES = new Set([
  "origin_not_allowed", "confirmation_token_required", "expected_role_required",
  "invalid_confirmation_token", "invalid_confirmation_token_signature",
  "invalid_confirmation_token_purpose", "confirmation_role_mismatch",
  "invalid_confirmation_token_subject", "invalid_confirmation_token_lifetime",
  "confirmation_token_not_yet_valid", "confirmation_token_expired",
  "confirmation_signing_not_ready", "confirmation_token_store_not_ready",
  "confirmation_token_not_active", "confirmation_token_record_invalid",
  "confirmation_token_record_mismatch", "session_not_found", "session_id_ambiguous",
  "confirmation_session_mismatch", "confirmation_change_pending",
  "confirmation_details_changed_reload_required", "verified_deposit_required", "airtable_not_ready",
  "airtable_request_failed", "confirmation_ack_failed"
]);

export async function handleConfirmationAck(request, env = {}) {
  if (request.method.toUpperCase() !== "POST") return runConfirmationAck(request, env, {});
  const trace = { stage: "authorization" };
  let response;
  try { response = await runConfirmationAck(request, env, trace); }
  catch { response = withCors(request, env, json({ ok: false, error: "confirmation_ack_failed" }, 503)); }
  const payload = await response.clone().json();
  const code = payload.ok === true ? "ok" : ACK_RECEIPT_CODES.has(payload.error) ? payload.error : "confirmation_ack_failed";
  const receipt = {
    schema: "mmd_confirmation_ack_receipt_v1",
    request_id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    route: CONFIRM_ACK_PATH,
    stage: trace.stage,
    status: response.status,
    outcome: payload.ok === true ? "success" : response.status >= 500 || trace.stage === "write" ? "unknown" : "rejected",
    code,
    ...(trace.role ? { role: trace.role } : {}),
    ...(/^sess_[a-zA-Z0-9_]{1,160}$/.test(trace.session_id || "") ? { session_id: trace.session_id } : {}),
    ...(payload.ok === true ? { idempotent: payload.idempotent === true, model_session_state_seeded: payload.model_session_state_seeded === true } : {})
  };
  try { console.info(JSON.stringify(receipt)); } catch { /* logging must not change acknowledgement */ }
  return withCors(request, env, json({ ...payload, ...(payload.ok === true ? {} : { error: code }), receipt }, response.status));
}
