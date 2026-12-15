import { RED_CARD_CHECKOUT_MARKER, RED_CARD_SESSION } from "../shared/red-card-purchase-contract.mjs";
import baseWorker from "./index.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const SLIP_EVIDENCE_PATH = "/v1/pay/slip/evidence";
const canonicalProofRequests = new WeakSet();

// In-process provenance, not a browser header. Unified intake calls this only
// after customer-token validation and canonical Payment lookup have succeeded.
export async function withCanonicalProofRequest(request, downstream) {
  canonicalProofRequests.add(request);
  try {
    return await downstream(request);
  } finally {
    canonicalProofRequests.delete(request);
  }
}

function toStr(value) {
  return value == null ? "" : String(value).trim();
}

function nowIso() {
  return new Date().toISOString();
}

function esc(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined && value !== ""));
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

function getAllowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || "")
    .replace(/^\"+|\"+$/g, "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildCorsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = getAllowedOrigins(env);
  const headers = new Headers();

  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }

  headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Internal-Token, X-Confirm-Key");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

function withCors(req, env, res) {
  const headers = new Headers(res.headers);
  const cors = buildCorsHeaders(req, env);
  cors.forEach((value, key) => headers.set(key, value));

  return new Response(res.body, {
    status: res.status,
    headers,
  });
}

function atField(env, envKey, fallbackName) {
  return toStr(env[envKey] || fallbackName);
}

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

function getPaymentRefFormulaField(env) {
  return toStr(
    env.AT_PAYMENTS__PAYMENT_REF_NAME ||
      env.AIRTABLE_PAYMENTS_FIELD_PAYMENT_REF_NAME ||
      env.AIRTABLE_FIELD_PAYMENT_REF_NAME ||
      "Payment Reference"
  );
}

function encodeFormulaValue(value) {
  return String(value || "").replace(/'/g, "\\'");
}

async function airtableFetch(env, path, init = {}) {
  const res = await fetch(`${AIRTABLE_API}/${getAirtableBaseId(env)}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getAirtableApiKey(env)}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`airtable_error_${res.status}:${JSON.stringify(data)}`);
  return data;
}

async function findPaymentByPaymentRef(env, paymentRef) {
  if (!paymentRef) return { record: null, error: null, skipped: true };

  try {
    const table = getPaymentsTable(env);
    const fieldName = getPaymentRefFormulaField(env);
    const formula = `{${fieldName}}='${encodeFormulaValue(paymentRef)}'`;
    const path = `${encodeURIComponent(table)}?maxRecords=1&filterByFormula=${encodeURIComponent(formula)}`;
    const data = await airtableFetch(env, path, { method: "GET" });
    return { record: data?.records?.[0] || null, error: null, skipped: false, formula_field: fieldName };
  } catch (err) {
    return { record: null, error: String(err?.message || err), skipped: false };
  }
}

function buildEvidenceNote(payload, lookupInfo = null) {
  return [
    `slip_evidence_received_at=${nowIso()}`,
    "evidence_only=true",
    "official_verification_required=true",
    payload.payment_ref ? `payment_ref=${payload.payment_ref}` : "",
    payload.session_id ? `session_id=${payload.session_id}` : "",
    payload.payment_stage ? `payment_stage=${payload.payment_stage}` : "",
    payload.proof_type ? `proof_type=${payload.proof_type}` : "",
    payload.source_page ? `source_page=${payload.source_page}` : "",
    payload.file_meta?.name ? `file_name=${payload.file_meta.name}` : "",
    payload.file_meta?.type ? `file_type=${payload.file_meta.type}` : "",
    payload.file_meta?.size ? `file_size=${payload.file_meta.size}` : "",
    lookupInfo?.error ? `lookup_error=${lookupInfo.error}` : "",
  ].filter(Boolean).join("; ");
}

function putField(fields, key, value) {
  if (!key || value === undefined || value === "") return;
  fields[key] = value;
}

function buildAirtableFields(env, payload, lookupInfo = null, minimal = false) {
  const fields = {};
  const note = buildEvidenceNote(payload, lookupInfo);

  putField(fields, atField(env, "AT_PAYMENTS__PAYMENT_REF", "Payment Reference"), payload.payment_ref);
  putField(fields, atField(env, "AT_PAYMENTS__NOTES", "Notes"), note);

  if (!minimal) {
    // Use only schema-valid select values on the legacy compatibility writer.
    // Canonical proof receipt lives in MMD — Payment Proofs; do not invent a select option here.
    putField(fields, atField(env, "AT_PAYMENTS__PAYMENT_STATUS", "Payment Status"), "Pending");
    putField(fields, atField(env, "AT_PAYMENTS__VERIFICATION_STATUS", "Verification Status"), "pending_review");
  }

  return compact(fields);
}

async function createPaymentEvidenceRecord(env, fields) {
  const table = getPaymentsTable(env);
  const data = await airtableFetch(env, encodeURIComponent(table), {
    method: "POST",
    body: JSON.stringify({ records: [{ fields }] }),
  });
  return data?.records?.[0] || null;
}

async function patchPaymentEvidence(env, recordId, fields) {
  const table = getPaymentsTable(env);
  const data = await airtableFetch(env, `${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    body: JSON.stringify({ fields }),
  });
  return data || null;
}

async function writeEvidencePendingReview(env, payload) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID || !env.AIRTABLE_TABLE_PAYMENTS) {
    return { ok: true, skipped: true, reason: "missing_airtable_config" };
  }

  const lookup = await findPaymentByPaymentRef(env, payload.payment_ref);
  const record = lookup.record;
  const original = record?.fields || {};
  const accountBoundRedCard = RED_CARD_SESSION.test(original.session_id || "") &&
    String(original.Notes || "").split("; ").includes(RED_CARD_CHECKOUT_MARKER);
  if (accountBoundRedCard) {
    // The canonical unified intake writes the separate proof record. This
    // legacy compatibility write would replace the checkout binding marker
    // and can reset an already Paid order if a different slip is uploaded.
    return { ok: true, skipped: true, reason: "account_bound_red_card_order_preserved", record_id: record.id };
  }
  const fullFields = buildAirtableFields(env, payload, lookup, false);
  const minimalFields = buildAirtableFields(env, payload, lookup, true);

  try {
    if (record?.id) {
      await patchPaymentEvidence(env, record.id, fullFields);
      return { ok: true, mode: "update", record_id: record.id, lookup_error: lookup.error || null };
    }

    const created = await createPaymentEvidenceRecord(env, fullFields);
    return { ok: true, mode: "create", record_id: created?.id || null, lookup_error: lookup.error || null };
  } catch (err) {
    const firstError = String(err?.message || err);

    try {
      if (record?.id) {
        await patchPaymentEvidence(env, record.id, minimalFields);
        return { ok: true, mode: "update_minimal", record_id: record.id, retry_from: firstError, lookup_error: lookup.error || null };
      }

      const created = await createPaymentEvidenceRecord(env, minimalFields);
      return { ok: true, mode: "create_minimal", record_id: created?.id || null, retry_from: firstError, lookup_error: lookup.error || null };
    } catch (retryErr) {
      return {
        ok: false,
        error: String(retryErr?.message || retryErr),
        first_error: firstError,
        lookup_error: lookup.error || null,
      };
    }
  }
}

async function telegramSend(env, text, threadId = null) {
  const service = env.TELEGRAM_WORKER;
  const token = toStr(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM);
  if (!service || typeof service.fetch !== "function") return { ok: false, skipped: true, reason: "telegram_router_binding_missing" };
  if (!token) return { ok: false, skipped: true, reason: "telegram_router_auth_missing" };

  const thread = Number(toStr(threadId || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "22"));
  const flow = thread === 17 ? "points_threshold" : thread === 20 ? "membership" : "payment_proof";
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

function normalizeEvidenceStage(value) {
  const raw = toStr(value).toLowerCase();
  if (!raw) return "";

  const allowed = new Set(["deposit", "final", "tips", "full", "extension", "membership"]);
  if (allowed.has(raw)) return raw;
  return "";
}

function getFileMeta(value) {
  if (!value || typeof value !== "object") return null;
  const name = "name" in value ? toStr(value.name) : "";
  const type = "type" in value ? toStr(value.type) : "";
  const size = "size" in value ? Number(value.size || 0) : 0;
  if (!name && !type && !size) return null;
  return { name, type, size };
}

async function readSlipEvidenceForm(req) {
  const contentType = req.headers.get("Content-Type") || req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    const err = new Error("multipart_form_data_required");
    err.status = 415;
    throw err;
  }

  const form = await req.formData();
  const fileValue =
    form.get("file") ||
    form.get("slip") ||
    form.get("proof") ||
    form.get("receipt") ||
    form.get("receipt_photo") ||
    null;

  const payment_ref = toStr(form.get("payment_ref") || form.get("transaction_ref") || form.get("ref"));
  const session_id = toStr(form.get("session_id") || form.get("sid"));
  const payment_stage = normalizeEvidenceStage(form.get("payment_stage") || form.get("payment_type") || form.get("stage"));
  const proof_type = toStr(form.get("proof_type") || "payment_slip") || "payment_slip";
  const source_page = toStr(form.get("source_page") || form.get("from") || "payment_confirmation");
  const token_present = !!toStr(form.get("t") || form.get("token"));
  const file_meta = getFileMeta(fileValue);

  if (!payment_ref && !session_id) {
    const err = new Error("missing_payment_ref_or_session_id");
    err.status = 400;
    throw err;
  }

  return {
    payment_ref,
    session_id,
    payment_stage,
    proof_type,
    source_page,
    token_present,
    file_meta,
    file_received: !!file_meta,
  };
}

async function notifySlipEvidence(env, payload, airtableWrite) {
  const text = [
    "🧾 <b>SLIP EVIDENCE RECEIVED</b>",
    "<b>Evidence only. Official verification required.</b>",
    payload.payment_ref ? `Ref: <code>${esc(payload.payment_ref)}</code>` : "",
    payload.session_id ? `Session: <code>${esc(payload.session_id)}</code>` : "",
    payload.payment_stage ? `Stage: <b>${esc(payload.payment_stage)}</b>` : "",
    payload.proof_type ? `Proof: <b>${esc(payload.proof_type)}</b>` : "",
    payload.source_page ? `Source: ${esc(payload.source_page)}` : "",
    payload.file_meta?.name ? `File: ${esc(payload.file_meta.name)}` : "File: not included",
    payload.file_meta?.size ? `Size: ${Number(payload.file_meta.size)} bytes` : "",
    airtableWrite?.record_id ? `Airtable: <code>${esc(airtableWrite.record_id)}</code>` : "",
  ].filter(Boolean).join("\n");

  return telegramSend(env, text, env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "21");
}

function methodNotAllowed(req, env) {
  return withCors(
    req,
    env,
    jsonResponse(
      {
        ok: false,
        error: "method_not_allowed",
        message: "Use POST multipart/form-data for slip evidence upload.",
      },
      405,
      { Allow: "POST" }
    )
  );
}

async function handleSlipEvidence(req, env) {
  try {
    const payload = await readSlipEvidenceForm(req);
    const airtable_write = canonicalProofRequests.has(req)
      ? { ok: true, skipped: true, reason: "canonical_unified_proof_only" }
      : await writeEvidencePendingReview(env, payload).catch((err) => ({
          ok: false,
          error: String(err?.message || err),
        }));

    const unifiedWrapped = req.headers.get("x-mmd-unified-slip-evidence") === "1";
    const telegram_notify = unifiedWrapped
      ? { ok: true, skipped: true, reason: "unified_wrapper_handles_telegram" }
      : await notifySlipEvidence(env, payload, airtable_write).catch((err) => ({
          ok: false,
          error: String(err?.message || err),
        }));

    return withCors(
      req,
      env,
      jsonResponse({
        ok: true,
        evidence_only: true,
        official_verification_required: true,
        verification_status: "pending",
        payment_status: "pending",
        payment_ref: payload.payment_ref || null,
        session_id: payload.session_id || null,
        payment_stage: payload.payment_stage || null,
        proof_type: payload.proof_type,
        source_page: payload.source_page,
        file_received: payload.file_received,
        file_meta: payload.file_meta,
        storage: "not_stored_by_this_route",
        airtable_write,
        telegram_notify,
        message: "Slip evidence received. Official verification is still required.",
      })
    );
  } catch (err) {
    const status = Number(err?.status || 400);
    return withCors(
      req,
      env,
      jsonResponse(
        {
          ok: false,
          evidence_only: true,
          official_verification_required: true,
          error: String(err?.message || err),
        },
        status
      )
    );
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/g, "") || "/";
    const method = req.method.toUpperCase();

    if (path === SLIP_EVIDENCE_PATH) {
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: buildCorsHeaders(req, env) });
      }

      if (method !== "POST") return methodNotAllowed(req, env);
      return handleSlipEvidence(req, env);
    }

    return baseWorker.fetch(req, env, ctx);
  },
};
