import { therapistReadySteps } from "./workspace-admin-runtime.mjs";
import { SESSION_COOKIE, readCookie, sessionMatchesTherapist, verifySessionToken } from "./therapist-auth-runtime.mjs";
import { TELEGRAM_ID_FIELD, therapistTelegramRequired } from "./therapist-telegram-oidc.mjs";
const AIRTABLE_API = "https://api.airtable.com/v0";
const INTERNAL_HOST = "mms.internal";
const SELF_ACCESS_PATH = "/male-massage/therapists/api/app/access";
const SELF_AVAILABILITY_PATH = "/male-massage/therapists/api/app/availability";
const ADMIN_ACCESS_RE = /^\/internal\/mms\/admin\/therapists\/([A-Za-z0-9_-]{4,80})\/my-mms-access$/;
const ADMIN_THERAPIST_RE = /^\/internal\/mms\/admin\/therapists\/([A-Za-z0-9_-]{4,80})$/;
const APP_ROUTE = "/male-massage/therapists/app";
const MY_MMS_VALUES = new Set(["Locked", "Approved", "Revoked"]);

export function isMyMmsAccessRequest(pathname = "") {
  const path = normalizePath(pathname);
  return path === SELF_ACCESS_PATH || path === SELF_AVAILABILITY_PATH || ADMIN_ACCESS_RE.test(path) || ADMIN_THERAPIST_RE.test(path);
}

export async function maybeHandleMyMmsAccess(request, env = {}) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);

  try {
    if (path === SELF_AVAILABILITY_PATH) {
      if (request.method === "OPTIONS") {
        requireTrustedOrigin(request, env);
        return new Response(null, { status: 204, headers: responseHeaders(request, env) });
      }
      if (request.method !== "PUT") return methodNotAllowed(request, env);
      requireTrustedOrigin(request, env);
      const therapist = await requireMyMmsApprovedTherapist(request, env);
      const body = await readJson(request);
      if (!body || Array.isArray(body) || Object.keys(body).some((key) => key !== "availability_status")) throw accessError(400, "AVAILABILITY_BODY_INVALID");
      if (!["Available", "Unavailable", "Paused"].includes(body.availability_status)) throw accessError(400, "AVAILABILITY_STATUS_INVALID");
      const updated = await updateTherapist(env, therapist.id, { "Availability Status": body.availability_status });
      return json({ ok: true, data: safeAccessProjection(updated) }, 200, request, env);
    }
    if (path === SELF_ACCESS_PATH) {
      if (request.method === "OPTIONS") {
        requireTrustedOrigin(request, env);
        return new Response(null, { status: 204, headers: responseHeaders(request, env) });
      }
      if (request.method !== "GET") return methodNotAllowed(request, env);
      const therapist = await requireCurrentTherapist(request, env);
      return json({ ok: true, data: safeAccessProjection(therapist) }, 200, request, env);
    }

    const explicitAdmin = path.match(ADMIN_ACCESS_RE);
    if (explicitAdmin) {
      await requireInternalRequest(request, env);
      if (request.method === "GET") {
        const record = await findUniqueTherapist(env, explicitAdmin[1]);
        if (!record) throw accessError(404, "THERAPIST_NOT_FOUND");
        return json({ ok: true, therapist: adminAccessProjection(record) }, 200, request, env);
      }
      if (request.method !== "PATCH") return methodNotAllowed(request, env);
      return json(await patchAdminAccess(request, env, explicitAdmin[1]), 200, request, env);
    }

    // Alias through the existing internal Therapist PATCH route. This keeps the browser
    // admin surface on its existing authenticated /v1/admin/mms/therapists/:id bridge.
    const therapistAdmin = path.match(ADMIN_THERAPIST_RE);
    if (therapistAdmin && request.method === "PATCH") {
      const probe = await readJson(request.clone());
      const hasMyMmsField = Object.prototype.hasOwnProperty.call(probe, "my_mms_access") ||
        Object.prototype.hasOwnProperty.call(probe, "my_mms_review_note") ||
        Object.prototype.hasOwnProperty.call(probe, "my_mms_approved_by");
      if (!hasMyMmsField) return null;
      await requireInternalRequest(request, env);
      return json(await patchAdminAccessFromAlias(probe, env, therapistAdmin[1]), 200, request, env);
    }

    return null;
  } catch (error) {
    if (error instanceof MyMmsAccessError) {
      return json({ ok: false, error: { code: error.code } }, error.status, request, env);
    }
    return json({ ok: false, error: { code: "MY_MMS_ACCESS_UNAVAILABLE" } }, 503, request, env);
  }
}

export async function requireMyMmsApprovedTherapist(request, env = {}) {
  const therapist = await requireCurrentTherapist(request, env);
  if (normalizeAccess(therapist.fields?.["MY MMS Access"]) !== "Approved") {
    throw accessError(403, "MY_MMS_ACCESS_REQUIRED");
  }
  return therapist;
}

export async function augmentAdminSnapshotWithMyMmsAccess(snapshot, env = {}) {
  if (!snapshot || snapshot.ok !== true || !Array.isArray(snapshot.therapists)) return snapshot;
  const accessMap = await listAccessMap(env);
  return {
    ...snapshot,
    therapists: snapshot.therapists.map((therapist) => {
      const therapistId = clean(therapist?.therapist_id, 80);
      const access = accessMap.get(therapistId) || {
        my_mms_access: "locked",
        my_mms_can_open: false,
        my_mms_approved_at: null,
        my_mms_approved_by: null,
        my_mms_review_note: "",
      };
      return { ...therapist, ...access };
    }),
  };
}

async function patchAdminAccess(request, env, therapistId) {
  const body = await readJson(request);
  return patchAdminAccessBody(body, env, therapistId);
}

async function patchAdminAccessFromAlias(body, env, therapistId) {
  return patchAdminAccessBody({
    access: body.my_mms_access,
    review_note: body.my_mms_review_note,
    approved_by: body.my_mms_approved_by,
  }, env, therapistId);
}

async function patchAdminAccessBody(body, env, therapistId) {
  const allowed = new Set(["access", "review_note", "approved_by"]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw accessError(400, "UNKNOWN_FIELD");
  }

  const normalized = canonicalAccess(body.access);
  if (!MY_MMS_VALUES.has(normalized)) throw accessError(400, "MY_MMS_ACCESS_INVALID");

  const record = await findUniqueTherapist(env, therapistId);
  if (!record) throw accessError(404, "THERAPIST_NOT_FOUND");

  const fields = { "MY MMS Access": normalized };
  if (body.review_note !== undefined) fields["MY MMS Review Note"] = clean(body.review_note, 4000);

  if (normalized === "Approved") {
    fields["MY MMS Approved At"] = new Date().toISOString();
    fields["MY MMS Approved By"] = clean(body.approved_by, 160) || "internal/admin/mms";
  } else if (normalized === "Locked") {
    fields["MY MMS Approved At"] = null;
    fields["MY MMS Approved By"] = null;
  } else if (body.approved_by !== undefined) {
    fields["MY MMS Approved By"] = clean(body.approved_by, 160) || "internal/admin/mms";
  }

  const updated = await updateTherapist(env, record.id, fields);
  return { ok: true, therapist: adminAccessProjection(updated) };
}

async function requireCurrentTherapist(request, env) {
  requireRuntimeConfig(env);
  const cookie = readCookie(request.headers.get("Cookie") || "", SESSION_COOKIE);
  if (!cookie) throw accessError(401, "THERAPIST_SESSION_REQUIRED");
  const session = await verifySessionToken(cookie, env, accessError);
  const record = await findUniqueTherapist(env, session.therapist_id);
  if (!record) throw accessError(401, "THERAPIST_SESSION_INVALID");
  assertTherapistCanAuthenticate(record);
  if (!await sessionMatchesTherapist(session, record, env)) throw accessError(401, "THERAPIST_SESSION_INVALID");
  return record;
}

function assertTherapistCanAuthenticate(record) {
  const fields = record?.fields || {};
  const therapistId = clean(fields["Therapist ID"], 80);
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(therapistId)) throw accessError(403, "THERAPIST_ACCESS_DENIED");
  if (clean(fields.Status, 40) !== "Active") throw accessError(403, "THERAPIST_ACCESS_DENIED");
  if (clean(fields["Therapist Auth Status"], 40) !== "Active") throw accessError(403, "THERAPIST_ACCESS_DENIED");
  if (!clean(fields["LINE Subject Hash"], 200)) throw accessError(403, "THERAPIST_ACCESS_DENIED");
}

function safeAccessProjection(record) {
  const fields = record?.fields || {};
  const access = normalizeAccess(fields["MY MMS Access"]);
  return {
    therapist_id: clean(fields["Therapist ID"], 80),
    access: access.toLowerCase(),
    can_open: access === "Approved",
    app_route: access === "Approved" ? APP_ROUTE : null,
    approved_at: access === "Approved" ? clean(fields["MY MMS Approved At"], 80) || null : null,
    display_name: clean(fields["Display Name"], 120) || null,
    availability_status: clean(fields["Availability Status"], 40) || "Unavailable",
    matching_enabled: fields["Matching Enabled"] === true,
    ...therapistReadySteps(record),
    verified_skills: Array.isArray(fields["Verified Skills"]) ? fields["Verified Skills"].filter((item) => typeof item === "string").slice(0, 20) : [],
  };
}

function adminAccessProjection(record) {
  const fields = record?.fields || {};
  const access = normalizeAccess(fields["MY MMS Access"]);
  return {
    therapist_id: clean(fields["Therapist ID"], 80),
    display_name: clean(fields["Display Name"], 120),
    my_mms_access: access.toLowerCase(),
    my_mms_can_open: access === "Approved",
    my_mms_approved_at: clean(fields["MY MMS Approved At"], 80) || null,
    my_mms_approved_by: clean(fields["MY MMS Approved By"], 160) || null,
    my_mms_review_note: clean(fields["MY MMS Review Note"], 4000) || "",
  };
}

function canonicalAccess(value) {
  const lower = clean(value, 20).toLowerCase();
  if (lower === "approved") return "Approved";
  if (lower === "revoked") return "Revoked";
  if (lower === "locked") return "Locked";
  return "";
}

function normalizeAccess(value) {
  const cleanValue = clean(value, 20);
  return MY_MMS_VALUES.has(cleanValue) ? cleanValue : "Locked";
}

async function listAccessMap(env) {
  requireAirtableConfig(env);
  const map = new Map();
  let offset = "";
  let pages = 0;
  do {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableId(env))}`);
    url.searchParams.set("pageSize", "100");
    if (offset) url.searchParams.set("offset", offset);
    for (const field of ["Therapist ID", "Display Name", "MY MMS Access", "MY MMS Approved At", "MY MMS Approved By", "MY MMS Review Note"]) {
      url.searchParams.append("fields[]", field);
    }
    const data = await airtableFetch(url, { method: "GET" }, env);
    for (const record of Array.isArray(data.records) ? data.records : []) {
      const projection = adminAccessProjection(record);
      if (projection.therapist_id) map.set(projection.therapist_id, projection);
    }
    offset = clean(data.offset, 200);
    pages += 1;
  } while (offset && pages < 10);
  return map;
}

async function findUniqueTherapist(env, therapistId) {
  requireAirtableConfig(env);
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableId(env))}`);
  url.searchParams.set("maxRecords", "2");
  url.searchParams.set("filterByFormula", `{Therapist ID}=${formulaString(therapistId)}`);
  for (const field of [
    "Therapist ID", "Display Name", "Status", "Therapist Auth Status", "LINE Subject Hash",
    "MY MMS Access", "MY MMS Approved At", "MY MMS Approved By", "MY MMS Review Note",
    "Availability Status", "Matching Enabled", "Verified Skills",
    "Manual Review Only", "Base Service Zone", "Coverage Service Zones",
  ]) url.searchParams.append("fields[]", field);
  if (therapistTelegramRequired(env)) url.searchParams.append("fields[]", TELEGRAM_ID_FIELD);
  const data = await airtableFetch(url, { method: "GET" }, env);
  const records = Array.isArray(data.records) ? data.records : [];
  if (records.length > 1) throw accessError(503, "THERAPIST_IDENTITY_CONFLICT");
  return records[0] || null;
}

async function updateTherapist(env, recordId, fields) {
  const url = `${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableId(env))}/${encodeURIComponent(recordId)}`;
  return airtableFetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }),
  }, env);
}

async function airtableFetch(url, init, env) {
  if (!String(env.AIRTABLE_API_TOKEN || "")) throw accessError(503, "MY_MMS_ACCESS_NOT_CONFIGURED");
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${env.AIRTABLE_API_TOKEN}`, ...(init.headers || {}) },
    });
  } catch {
    throw accessError(503, "MY_MMS_ACCESS_UNAVAILABLE");
  }
  if (!response.ok) throw accessError(503, "MY_MMS_ACCESS_UNAVAILABLE");
  try { return await response.json(); }
  catch { throw accessError(503, "MY_MMS_ACCESS_UNAVAILABLE"); }
}

function tableId(env) {
  const id = clean(env.AIRTABLE_THERAPISTS_TABLE_ID, 80);
  if (!/^tbl[A-Za-z0-9]{10,30}$/.test(id)) throw accessError(503, "MY_MMS_ACCESS_NOT_CONFIGURED");
  return id;
}

function requireAirtableConfig(env) {
  if (!clean(env.AIRTABLE_BASE_ID, 80) || !String(env.AIRTABLE_API_TOKEN || "")) {
    throw accessError(503, "MY_MMS_ACCESS_NOT_CONFIGURED");
  }
  tableId(env);
}

function requireRuntimeConfig(env) {
  requireAirtableConfig(env);
  sessionSecret(env);
}

async function requireInternalRequest(request, env) {
  const hostname = new URL(request.url).hostname.toLowerCase();
  if (hostname !== String(env.MMS_INTERNAL_HOST || INTERNAL_HOST).toLowerCase()) throw accessError(404, "NOT_FOUND");
}

function requireTrustedOrigin(request, env) {
  const origin = clean(request.headers.get("Origin"), 300);
  const allowed = new Set(String(env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean));
  if (!origin || !allowed.has(origin)) throw accessError(403, "ORIGIN_NOT_ALLOWED");
}

function sessionSecret(env) {
  const secret = String(env.MMS_THERAPIST_SESSION_SECRET || "");
  if (secret.length < 32) throw accessError(503, "MY_MMS_ACCESS_NOT_CONFIGURED");
  return secret;
}

async function readJson(request) {
  const type = String(request.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("application/json")) throw accessError(415, "JSON_REQUIRED");
  const text = await request.text();
  if (text.length > 16 * 1024) throw accessError(413, "JSON_TOO_LARGE");
  try {
    const value = JSON.parse(text || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bad");
    return value;
  } catch {
    throw accessError(400, "INVALID_JSON");
  }
}

function responseHeaders(request, env) {
  const headers = {
    "Cache-Control": "no-store, max-age=0",
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  const origin = clean(request?.headers?.get?.("Origin"), 300);
  const allowed = new Set(String(env.ALLOWED_ORIGINS || "").split(",").map((item) => item.trim()).filter(Boolean));
  if (origin && allowed.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Allow-Methods"] = "GET,PUT,OPTIONS";
    headers.Vary = "Origin";
  }
  return headers;
}

function json(payload, status = 200, request = null, env = {}) {
  return Response.json(payload, { status, headers: responseHeaders(request, env) });
}

function methodNotAllowed(request, env) {
  return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405, request, env);
}

function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function normalizePath(pathname = "") {
  const path = String(pathname || "").trim() || "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function clean(value, max = 500) {
  if (value === undefined || value === null) return "";
  return String(value).trim().slice(0, max);
}

class MyMmsAccessError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function accessError(status, code) {
  return new MyMmsAccessError(status, code);
}

export const myMmsAccessContract = Object.freeze({
  self_access_path: SELF_ACCESS_PATH,
  admin_access_pattern: "/internal/mms/admin/therapists/:therapist_id/my-mms-access",
  admin_alias_pattern: "/internal/mms/admin/therapists/:therapist_id",
  app_route: APP_ROUTE,
  states: Object.freeze(["locked", "approved", "revoked"]),
  fail_closed_default: "locked",
});
