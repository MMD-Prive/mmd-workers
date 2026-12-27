import { handleCanonicalLinkedJobCreate } from "./create-session-canonical-link-runtime.js";
import { requestPaymentsConfirmLink } from "./payments-issuer-transport.js";
import { enforcePrivateCreateAccess } from "./index.js";

export const SIGIL_JOB_RECONCILE_PATH = "/v1/admin/job/reconcile-held";

const AIRTABLE_API = "https://api.airtable.com/v0";
const DEFAULT_SESSIONS_TABLE = "tblC98mKWbzmPuNzX";
const HOLD_MARKER = "[MMD_JOB_HOLD_V1]";
const IDENTITY_MARKER = "[MMD_PENDING_IDENTITY_V1]";
const PRICING_MARKER = "[SIGIL Pricing v1]";

const SESSION_FIELDS = Object.freeze({
  sessionId: "fldLTq2kZbyRv22IA",
  amountThb: "fldhwC79ndbnEXSZz",
  travelFeeThb: "fld703jI4zQ0CYMHh",
  modelTravelFeeThb: "fldqYkGm9Vd3P366W",
  paymentRef: "fldojgjSQLaO0uQLX",
  clientName: "fldMvnQ0BzDfHUYjT",
  modelName: "flddVz6eoWRHrzIQr",
  jobType: "fldjK3U9bghnj7xUe",
  jobDate: "fldpnqoIsUMfN7y3c",
  startTime: "fldBeG0FkWwa8kgnp",
  endTime: "fldiDSz0wW9Ct9I3P",
  locationName: "fldIiRpaxoafjTkFt",
  googleMapUrl: "fldoUDQ8sH93idPx0",
  note: "fldEcDkF7CH9VixWM",
  notes: "fldwl9Gs5tYlXG5ls",
  payModelThb: "fldlTO5aNfqUmlNWm",
  customerConfirmationUrl: "fldi9ZdoiUXzSv1rI",
  modelConfirmationUrl: "fld0mFma9J9yfEaKb",
});

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function token(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function isRecordId(value) {
  return /^rec[A-Za-z0-9]{14,}$/.test(clean(value));
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, private", ...headers },
  });
}

function formulaText(value) {
  return `"${clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function fieldValue(record, id) {
  return record?.fields?.[id];
}

function firstText(...values) {
  for (const value of values) {
    const out = clean(value);
    if (out) return out;
  }
  return "";
}

function firstLinkedRecord(value) {
  return Array.isArray(value) && value.length ? clean(value[0]) : "";
}

function dateOnly(value) {
  const raw = clean(value);
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : raw;
}

function timeOnly(value) {
  const raw = clean(value);
  const iso = raw.match(/T(\d{2}:\d{2})/);
  if (iso) return iso[1];
  const plain = raw.match(/^(\d{2}:\d{2})/);
  return plain ? plain[1] : raw;
}

function pendingStatus(hasClient, hasModel) {
  if (!hasClient && !hasModel) return "pending_identity_link";
  if (!hasClient) return "pending_client_link";
  if (!hasModel) return "pending_model_link";
  return "linked";
}

function noteSnapshot(note, marker) {
  const line = note.split(/\r?\n/).findLast(item => item.trimStart().startsWith(marker));
  if (!line) return {};
  try {
    const parsed = JSON.parse(line.trimStart().slice(marker.length));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function stablePaymentRef(sessionId) {
  return `job_${clean(sessionId).replace(/[^A-Za-z0-9_-]+/g, "_")}`.slice(0, 180);
}

function sessionNote(record) {
  return firstText(fieldValue(record, SESSION_FIELDS.note), fieldValue(record, SESSION_FIELDS.notes));
}

function isHeld(record) {
  return sessionNote(record).includes(HOLD_MARKER);
}

function existingRelease(record) {
  const paymentRef = clean(fieldValue(record, SESSION_FIELDS.paymentRef));
  const customerUrl = clean(fieldValue(record, SESSION_FIELDS.customerConfirmationUrl));
  const modelUrl = clean(fieldValue(record, SESSION_FIELDS.modelConfirmationUrl));
  return paymentRef && customerUrl && modelUrl
    ? { payment_ref: paymentRef, customer_confirmation_url: customerUrl, model_confirmation_url: modelUrl }
    : null;
}

export function resolveHeldIdentityIds(session = {}, body = {}) {
  const requestedClientId = clean(body.client_record_id || body.client_id || body?.client_lineage?.client_id);
  const requestedModelId = clean(body.model_record_id || body.model_id || body?.model?.model_id);
  return {
    requested_client_id: requestedClientId,
    requested_model_id: requestedModelId,
    client_record_id: requestedClientId || clean(session?.canonical_links?.client_record_id),
    model_record_id: requestedModelId || clean(session?.canonical_links?.model_record_id),
  };
}

async function findSession(env, sessionId) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  const table = clean(env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || DEFAULT_SESSIONS_TABLE);
  if (!apiKey || !baseId) throw new Error("missing_airtable_env");
  const params = new URLSearchParams({
    maxRecords: "1",
    filterByFormula: `{session_id}=${formulaText(sessionId)}`,
    returnFieldsByFieldId: "true",
  });
  const headers = { Authorization: `Bearer ${apiKey}` };
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?${params.toString()}`, { headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`airtable_session_lookup_failed:${response.status}`);
  const record = data?.records?.[0] || null;
  if (!record?.id) return null;

  // Read the same Session once by record ID without returnFieldsByFieldId so
  // existing linked identities survive partial reconciliation across requests.
  const detailResponse = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}/${encodeURIComponent(record.id)}`, { headers });
  const detail = await detailResponse.json().catch(() => ({}));
  if (!detailResponse.ok) throw new Error(`airtable_session_detail_failed:${detailResponse.status}`);
  record.canonical_links = {
    client_record_id: firstLinkedRecord(detail?.fields?.Client),
    model_record_id: firstLinkedRecord(detail?.fields?.["Canonical Model"]),
  };
  return record;
}

function canonicalRequestBody(body, session, clientId, modelId) {
  return {
    client_record_id: clientId || undefined,
    client_lineage: clientId ? { client_id: clientId, lineage_source: "sigil_jobs_held_reconcile" } : undefined,
    model_record_id: modelId || undefined,
    model: modelId ? { model_id: modelId, source: "airtable_models" } : undefined,
    job_date: dateOnly(fieldValue(session, SESSION_FIELDS.jobDate)),
    start_time: timeOnly(fieldValue(session, SESSION_FIELDS.startTime)),
    end_time: timeOnly(fieldValue(session, SESSION_FIELDS.endTime)),
    location_name: clean(fieldValue(session, SESSION_FIELDS.locationName)),
    amount_thb: Number(fieldValue(session, SESSION_FIELDS.amountThb) || 0),
    note: sessionNote(session),
    job_details: { source: "sigil_jobs_held_reconcile" },
  };
}

async function linkCanonicalIdentities(request, env, ctx, body, session, clientId, modelId) {
  const linkBody = canonicalRequestBody(body, session, clientId, modelId);
  const url = new URL(request.url);
  url.pathname = "/v1/admin/job/create";
  const linkRequest = new Request(url.toString(), {
    method: "POST",
    headers: { "content-type": "application/json", Origin: url.origin },
    body: JSON.stringify(linkBody),
  });
  const downstream = {
    fetch: async () => json({ ok: true, session_id: clean(body.session_id), job_id: clean(body.job_id) || null }),
  };
  const response = await handleCanonicalLinkedJobCreate(linkRequest, env, ctx, downstream);
  const data = await response.clone().json().catch(() => ({}));
  return { response, data };
}

async function verifyPrivateGate(env, body, meta, clientId, modelId) {
  const selectedFolder = clean(body?.private_access?.selected_private_folder || meta.folder || body?.job_details?.folder);
  const selectedOrientation = clean(body?.private_access?.selected_orientation || meta.lane || body?.job_details?.lane);
  const gateBody = {
    ...body,
    visibility: "private",
    job_visibility: "private",
    booking_visibility: "private",
    client_id: clientId,
    client_record_id: clientId,
    client_lineage: { ...(body.client_lineage || {}), client_id: clientId },
    model_id: modelId,
    model_record_id: modelId,
    model: { ...(body.model || {}), model_id: modelId },
    work: { ...(body.work || {}), job_visibility: "private", model_folder: selectedFolder },
    private_access: {
      ...(body.private_access || {}),
      selected_private_folder: selectedFolder,
      selected_orientation: selectedOrientation,
    },
    selected_orientation: selectedOrientation,
  };
  return enforcePrivateCreateAccess(env, gateBody);
}

function paymentPayload(body, session, meta) {
  const note = sessionNote(session);
  const paymentType = firstText(body.payment_type, body.payment_stage, meta.payment_type, "deposit");
  const paymentMethod = firstText(body.payment_method, meta.payment_method, "");
  const amountThb = Number(fieldValue(session, SESSION_FIELDS.amountThb) || 0);
  const pricing = noteSnapshot(note, PRICING_MARKER);
  const basis = pricing.deposit_basis_thb;
  const deposit = pricing.deposit_due_thb;
  const grossPolicy = ["public_model_v1", "private_model_v1", "private_model_v2"].includes(pricing.deposit_policy);
  const serviceAmount = grossPolicy
    ? amountThb - Number(fieldValue(session, SESSION_FIELDS.travelFeeThb) || 0)
    : basis;
  const heldDeposit = paymentType === "deposit" && pricing.net_price_thb === amountThb
    && Number.isFinite(basis) && basis > 0 && basis <= (grossPolicy ? pricing.full_price_thb : amountThb)
    && Number.isFinite(deposit) && deposit > 0 && deposit <= serviceAmount;
  const full = pricing.full_price_thb;
  const heldDiscount = heldDeposit && Number.isFinite(full) && full > amountThb
    && Math.abs(full - amountThb - pricing.discount_thb) < 0.005;
  return {
    session_id: clean(body.session_id),
    payment_ref: stablePaymentRef(body.session_id),
    client_name: firstText(body.client_name, fieldValue(session, SESSION_FIELDS.clientName)),
    model_name: firstText(body.model_name, fieldValue(session, SESSION_FIELDS.modelName)),
    job_type: clean(fieldValue(session, SESSION_FIELDS.jobType)),
    job_date: dateOnly(fieldValue(session, SESSION_FIELDS.jobDate)),
    start_time: timeOnly(fieldValue(session, SESSION_FIELDS.startTime)),
    end_time: timeOnly(fieldValue(session, SESSION_FIELDS.endTime)),
    location_name: clean(fieldValue(session, SESSION_FIELDS.locationName)),
    google_map_url: clean(fieldValue(session, SESSION_FIELDS.googleMapUrl)),
    amount_thb: amountThb,
    travel_fee_thb: fieldValue(session, SESSION_FIELDS.travelFeeThb),
    model_travel_fee_thb: fieldValue(session, SESSION_FIELDS.modelTravelFeeThb),
    ...(heldDeposit ? { service_amount_thb: serviceAmount, deposit_amount_thb: deposit } : {}),
    ...(heldDiscount ? { original_amount_thb: full, pricing_adjustment: "discount", discount_kind: pricing.discount_kind, discount_reason: pricing.discount_reason, discount_mode: pricing.discount_mode, discount_percent: pricing.discount_percent, discount_basis_thb: pricing.discount_basis_thb, discount_rounding: pricing.discount_rounding } : {}),
    ...(heldDeposit && grossPolicy ? { deposit_policy: pricing.deposit_policy, deposit_percent: pricing.deposit_requested_percent } : {}),
    pay_model_thb: fieldValue(session, SESSION_FIELDS.payModelThb),
    payment_type: paymentType,
    payment_method: paymentMethod,
    confirm_page: "/confirm/job-confirmation",
    model_confirm_page: "/confirm/job-model",
    note: `${note}\n[MMD_JOB_HOLD_RELEASED_V1] ${new Date().toISOString()}`,
  };
}

async function notifyReleased(env, data, payload) {
  const endpoint = clean(env.TELEGRAM_INTERNAL_SEND_URL);
  const internalToken = clean(env.INTERNAL_TOKEN);
  if (!endpoint || !internalToken) return { ok: false, skipped: true, reason: "missing_telegram_internal_env" };
  const body = {
    chat_id: clean(env.TELEGRAM_CHAT_ID) || "-1003546439681",
    message_thread_id: Number(env.TG_THREAD_CONFIRM || 61),
    text: [
      "🔗 <b>JOB LINKS CREATED · HELD RELEASE</b>",
      `Client: <b>${escapeHtml(payload.client_name)}</b>`,
      `Model: <b>${escapeHtml(payload.model_name)}</b>`,
      `Session: <code>${escapeHtml(payload.session_id)}</code>`,
      `Payment Ref: <code>${escapeHtml(data.payment_ref || payload.payment_ref || "-")}</code>`,
      "",
      `Customer URL: ${escapeHtml(data.customer_confirmation_url || "-")}`,
      `Model URL: ${escapeHtml(data.model_confirmation_url || "-")}`,
    ].join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "X-Internal-Token": internalToken },
    body: JSON.stringify(body),
  });
  const responseBody = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, error: response.ok ? undefined : clean(responseBody?.error || responseBody?.message) || undefined };
}

function escapeHtml(value) {
  return clean(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

export async function reconcileHeldSigilJob(request, env, ctx, downstream) {
  const body = await request.clone().json().catch(() => ({}));
  const sessionId = clean(body.session_id);
  if (!sessionId) return json({ ok: false, error: "session_id_required" }, 400);

  const requestedClientId = clean(body.client_record_id || body.client_id || body?.client_lineage?.client_id);
  const requestedModelId = clean(body.model_record_id || body.model_id || body?.model?.model_id);
  if (requestedClientId && !isRecordId(requestedClientId)) return json({ ok: false, error: "canonical_client_record_invalid" }, 400);
  if (requestedModelId && !isRecordId(requestedModelId)) return json({ ok: false, error: "canonical_model_record_invalid" }, 400);

  let session;
  try {
    session = await findSession(env, sessionId);
  } catch (error) {
    return json({ ok: false, error: clean(error?.message || error) }, 502);
  }
  if (!session?.id) return json({ ok: false, error: "held_session_not_found" }, 404);

  const already = existingRelease(session);
  if (already) {
    return json({ ok: true, session_id: sessionId, operational_status: "linked", released_from_hold: true, idempotent_replay: true, ...already });
  }
  if (!isHeld(session)) return json({ ok: false, error: "session_is_not_held" }, 409);

  const ids = resolveHeldIdentityIds(session, body);
  const clientId = ids.client_record_id;
  const modelId = ids.model_record_id;
  const status = pendingStatus(Boolean(clientId), Boolean(modelId));
  const linked = await linkCanonicalIdentities(request, env, ctx, body, session, clientId, modelId);
  if (!linked.response.ok) return linked.response;
  if (status !== "linked") {
    return json({
      ok: true,
      session_id: sessionId,
      operational_status: status,
      confirmations_held: true,
      dispatch_held: true,
      entitlement_release_held: true,
      customer_confirmation_url: null,
      model_confirmation_url: null,
      linkage: linked.data.linkage || null,
    });
  }

  const note = sessionNote(session);
  const meta = noteSnapshot(note, IDENTITY_MARKER);
  const requestedWorld = token(body.requested_world || meta.requested_world || body?.job_details?.world || "public");
  if (requestedWorld === "private") {
    try {
      await verifyPrivateGate(env, body, meta, clientId, modelId);
    } catch (error) {
      return json({
        ok: false,
        error: clean(error?.code || error?.message || "private_release_gate_failed"),
        operational_status: "identity_linked_release_blocked",
        confirmations_held: true,
        dispatch_held: true,
      }, Number.isInteger(error?.status) ? error.status : 403);
    }
  }

  const payload = paymentPayload(body, session, meta);
  let issuer;
  try {
    issuer = await requestPaymentsConfirmLink(env, payload);
  } catch (error) {
    return json({ ok: false, error: clean(error?.message || error || "payment_issuer_failed") }, 502);
  }
  const data = await issuer.clone().json().catch(() => ({}));
  if (!issuer.ok || data?.ok === false) {
    return json({ ok: false, error: data?.error || `payment_issuer_http_${issuer.status}` }, issuer.status || 502);
  }

  const telegram = await notifyReleased(env, data, payload).catch((error) => ({ ok: false, error: clean(error?.message || error) }));
  return json({
    ...data,
    ok: true,
    session_id: sessionId,
    operational_status: "linked",
    released_from_hold: true,
    confirmations_held: false,
    dispatch_held: false,
    entitlement_release_held: false,
    linkage: linked.data.linkage || null,
    notification_status: telegram,
  });
}
