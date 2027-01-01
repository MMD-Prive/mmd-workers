import modelCurated from "./hito-guides/model-curated.js";
import modelSigil from "./hito-guides/model-sigil.js";
import jobCurated from "./hito-guides/confirmation-curated.js";
import jobSigil from "./hito-guides/confirmation-sigil.js";

const STATUS_PATH = "/v1/model/profile/job-day-guide";
const LINK_SCRIPT = STATUS_PATH + "/link.js";
const ACK_PATH = "/v1/model/profile/job-day-guide/ack";
const COOKIE_NAME = "mmd_model_session_v1";
const MODELS_TABLE_DEFAULT = "Models";
const ACK_FIELD_DEFAULT = "job_day_guide_acknowledged_at";
const GUIDE_VERSION = "job-day-v1";
const GUIDE_URL = "https://mmdbkk.com/rules/model/private/job-day";

export const MODEL_JOB_DAY_GUIDE_STATUS_PATH = STATUS_PATH;
export const MODEL_JOB_DAY_GUIDE_ACK_PATH = ACK_PATH;
export const MODEL_JOB_DAY_GUIDE_VERSION = GUIDE_VERSION;

export function isModelJobDayGuideRequest(path = "") {
  const normalized = normalizePath(path);
  return normalized === LINK_SCRIPT || normalized === STATUS_PATH || normalized === ACK_PATH || isGuidePage(normalized);
}

export async function handleModelJobDayGuideRequest(request, env = {}) {
  const path = normalizePath(new URL(request.url).pathname);
  const method = request.method.toUpperCase();

  if (!isModelJobDayGuideRequest(path)) return null;

  if (method === "OPTIONS") {
    if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  if (!isAllowedOrigin(request, env)) {
    return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
  }

  const page = isGuidePage(path);
  if (path === LINK_SCRIPT && method === "GET") {
    return new Response(GUIDE_LINK_JS, { headers: {
      "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin",
    } });
  }
  if (path !== ACK_PATH && method !== "GET" && !(page && method === "HEAD")) {
    return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
  }
  if (path === ACK_PATH && method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
  }

  const auth = await requireModelSession(request, env);
  if (page && !auth.ok && [401, 403].includes(auth.status)) return guideNotice(auth.status);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);

  const model = await airtableGetRecord(env, modelsTable(env), auth.payload.model_record_id);
  if (!model.ok) {
    const error = model.status === 404 ? "model_not_found" : "model_lookup_unavailable";
    return json({ ok: false, error }, model.status || 503, request, env);
  }
  if (!isActiveModel(model.record?.fields || {}, env)) {
    if (page) return guideNotice(403);
    return json({ ok: false, error: "model_not_active" }, 403, request, env);
  }

  if (isGuidePage(path)) return guidePage(request, path, model.record.fields, env);

  const currentAck = readAcknowledgedAt(model.record?.fields || {}, env);
  if (path === STATUS_PATH) {
    return statusResponse(request, env, currentAck);
  }

  const body = await request.json().catch(() => null);
  if (!body || body.completed !== true) {
    return json({ ok: false, error: "job_day_guide_completion_required" }, 400, request, env);
  }
  if (body.guide_version !== undefined && clean(body.guide_version) !== GUIDE_VERSION) {
    return json({
      ok: false,
      error: "job_day_guide_version_mismatch",
      expected_guide_version: GUIDE_VERSION,
    }, 409, request, env);
  }

  // Idempotent: once the canonical model has acknowledged this guide, never
  // replace the original server timestamp with a browser-supplied or later value.
  if (currentAck) return statusResponse(request, env, currentAck);

  const acknowledgedAt = new Date().toISOString();
  const updated = await airtableUpdateRecord(
    env,
    modelsTable(env),
    auth.payload.model_record_id,
    { [ackField(env)]: acknowledgedAt },
    true,
  );
  if (!updated.ok) {
    return json({ ok: false, error: "job_day_guide_ack_write_failed" }, updated.status || 503, request, env);
  }

  const persistedAck = readAcknowledgedAt(updated.record?.fields || {}, env) || acknowledgedAt;
  return statusResponse(request, env, persistedAck);
}

function statusResponse(request, env, acknowledgedAt = "") {
  return json({
    ok: true,
    guide_version: GUIDE_VERSION,
    guide_url: GUIDE_URL,
    required: !acknowledgedAt,
    acknowledged_at: acknowledgedAt || null,
    authority: "models.job_day_guide_acknowledged_at",
  }, 200, request, env);
}

function readAcknowledgedAt(fields = {}, env = {}) {
  return firstText(fields, [ackField(env), ACK_FIELD_DEFAULT]);
}

function ackField(env = {}) {
  return clean(env.AT_MODELS__JOB_DAY_GUIDE_ACK) || ACK_FIELD_DEFAULT;
}

async function requireModelSession(request, env) {
  const token = readCookie(request.headers.get("cookie"), COOKIE_NAME);
  if (!token) return { ok: false, status: 401, error: "model_session_required" };
  const verified = await verifySessionToken(token, env);
  if (!verified.ok) return verified;
  if (
    verified.payload.kind !== "model_session" ||
    verified.payload.role !== "model" ||
    !clean(verified.payload.model_record_id)
  ) {
    return { ok: false, status: 403, error: "model_session_invalid" };
  }
  return verified;
}

async function verifySessionToken(token, env) {
  const value = clean(token);
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return { ok: false, status: 401, error: "model_session_invalid" };
  const encoded = value.slice(0, dot);
  const suppliedSignature = value.slice(dot + 1);
  const secret = clean(env.MODEL_SESSION_SIGNING_SECRET || env.CONFIRM_KEY || env.INTERNAL_TOKEN);
  if (!secret) return { ok: false, status: 503, error: "signing_not_ready" };
  const expectedSignature = await hmacHex(encoded, secret);
  if (!constantTimeEqual(expectedSignature, suppliedSignature)) {
    return { ok: false, status: 401, error: "model_session_invalid" };
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encoded));
  } catch {
    return { ok: false, status: 401, error: "model_session_invalid" };
  }
  const exp = Number(payload?.exp || 0);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return { ok: false, status: 401, error: "model_session_expired" };
  }
  return { ok: true, status: 200, payload };
}

function isActiveModel(fields, env) {
  const status = firstText(fields, [env.AT_MODELS__STATUS, "status", "Status", "model_status", "Model Status"]);
  if (!status) return true;
  return !/inactive|disabled|suspended|blocked|archived|rejected|offboard/i.test(status);
}

async function airtableGetRecord(env, table, recordId) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table || !recordId) return { ok: false, status: 503 };
  const response = await fetch(
    `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`,
    { headers: { authorization: `Bearer ${apiKey}` } },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status };
  return { ok: true, status: 200, record: data };
}

async function airtableUpdateRecord(env, table, recordId, fields, typecast = false) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table || !recordId) return { ok: false, status: 503 };
  const response = await fetch(
    `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`,
    {
      method: "PATCH",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ records: [{ id: recordId, fields }], typecast }),
    },
  );
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, error: data };
  return { ok: true, status: 200, record: data.records?.[0] || null };
}

function modelsTable(env = {}) {
  return clean(env.AIRTABLE_TABLE_MODELS || MODELS_TABLE_DEFAULT);
}

function isAllowedOrigin(request, env) {
  const origin = clean(request.headers.get("origin"));
  if (!origin) return true;
  const allowed = new Set(String(env.ALLOWED_ORIGINS || "").split(",").map(clean).filter(Boolean));
  return allowed.has(origin);
}

function corsHeaders(request, env) {
  const origin = clean(request.headers.get("origin"));
  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-allow-credentials": "true",
    vary: "Origin",
  });
  if (origin && isAllowedOrigin(request, env)) headers.set("access-control-allow-origin", origin);
  return headers;
}

function json(payload, status, request, env) {
  const headers = corsHeaders(request, env);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-job-day-guide", GUIDE_VERSION);
  return new Response(JSON.stringify(payload), { status, headers });
}

function readCookie(header, name) {
  const cookies = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies[name] || "";
}

function normalizePath(pathname) {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function firstText(fields, names) {
  for (const name of names) {
    if (!name) continue;
    const value = fields?.[name];
    if (Array.isArray(value) && value.length) return clean(value[0]);
    if (value !== undefined && value !== null && clean(value)) return clean(value);
  }
  return "";
}

async function hmacHex(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function constantTimeEqual(a, b) {
  const left = clean(a);
  const right = clean(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

function clean(value) {
  return String(value ?? "").trim();
}

function isGuidePage(path) {
  return path === STATUS_PATH + "/model" || path === STATUS_PATH + "/confirmation";
}

function guidePage(request, path, fields, env) {
  const status = firstText(fields, [env.AT_MODELS__STATUS, "status", "Status", "model_status", "Model Status"]);
  const curated = fields.can_work_public === true;
  const sigil = fields.can_work_private === true;
  const lanes = new URL(request.url).searchParams.getAll("lane");
  const lane = lanes.length ? lanes[0] : curated ? "curated" : "sigil";
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-store",
    "vary": "Cookie",
    "referrer-policy": "no-referrer",
    "x-robots-tag": "noindex, nofollow",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; img-src data:; font-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  };
  if (!/^active$/i.test(status) || lanes.length > 1 ||
      !(lane === "curated" && curated || lane === "sigil" && sigil)) {
    return guideNotice(403);
  }
  if (request.method === "HEAD") {
    return new Response(null, { status: 204, headers: { ...headers, "x-model-guide-access": "allowed" } });
  }
  if (!lanes.length && curated && sigil) {
    return new Response('<!doctype html><html lang="th"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HITO</title><style>body{background:#16191e;color:#fff;text-align:center;padding:15vh 20px;font:16px system-ui}a{display:block;padding:18px;margin:18px auto;border:1px solid;border-radius:14px;color:#bacfea;max-width:320px}a+a{color:#e0c59e}</style><h1>เลือกคู่มือ</h1><a href="?lane=curated">CURATED</a><a href="?lane=sigil">SĪGIL</a></html>', { headers });
  }
  const model = path === STATUS_PATH + "/model";
  return new Response(lane === "curated" ? (model ? modelCurated : jobCurated) : (model ? modelSigil : jobSigil), { headers });
}

const GUIDE_LINK_JS = `(function bindGuide() {
  const script = document.currentScript;
  const nav = script.previousElementSibling;
  if (!nav?.matches("nav[data-model-guide]")) return;
  const link = nav.querySelector("a");
  const shell = document.querySelector("[data-r5-fold-shell]");
  let generation = 0;
  function hide() {
    generation++;
    nav.hidden = true;
    if (shell) link.remove();
  }
  async function refresh() {
    hide();
    const current = generation;
    if (document.hidden) return;
    const historyLink = shell && document.querySelector("a[data-r5-history-link]");
    if (shell ? !historyLink : !nav.isConnected) return;
    try {
      const response = await fetch(link.href, {
        method: "HEAD", credentials: "same-origin", cache: "no-store",
        redirect: "error", mode: "same-origin", referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(8000),
      });
      if (generation === current && response.status === 204 &&
          response.headers.get("x-model-guide-access") === "allowed") {
        if (!shell) nav.hidden = false;
        else if (historyLink.isConnected) historyLink.after(link);
      }
    } catch { /* Leave hidden on unavailable session or network. */ }
  }
  // R5 replaces the entire shell after verification. Attach to the final
  // account menu, including the no-job dashboard, not to the loading page.
  if (shell) {
    link.removeAttribute("style");
    const observer = new MutationObserver(() => {
      if (shell.isConnected) return;
      observer.disconnect();
      refresh();
    });
    observer.observe(document.body, { childList: true });
  }
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
})();`;

function guideNotice(status) {
  const message = status === 401 ? "เปิด MY MODEL ผ่าน LINE อีกครั้งเพื่อยืนยันตัวตน" :
    "บัญชีนี้ยังเปิดคู่มือนี้ไม่ได้";
  return new Response('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MY MODEL</title><style>body{margin:0;background:#16191e;color:#fff;font:17px/1.65 system-ui;padding:20vh 24px;text-align:center}h1{font-size:22px;color:#e0c59e}a{display:inline-block;color:#fff;padding:14px}</style><h1>' + message + '</h1><a href="/sigil/model/dashboard">กลับไป MY MODEL</a></html>', {
    status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store",
      "x-robots-tag": "noindex", "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" },
  });
}
