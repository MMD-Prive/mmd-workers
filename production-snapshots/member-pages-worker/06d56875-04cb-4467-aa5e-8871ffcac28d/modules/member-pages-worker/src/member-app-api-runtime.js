import { readMemberHistoryPreload, recentServicesFromPreload } from "./member-history-preload.js";
import { serializeMemberWorlds } from "../../shared/member-worlds.mjs";
import liffFoundation from "./liff-identity-foundation.js";
import { fixedTierExpiry } from "./fixed-tier-expiry.js";
import { readClientBackedHistoryResult, resolveCanonicalClientForLine } from "./member-app-client-history.js";
import { readOriginalBookingEvidence, mergeOriginalBookingEvidence } from "../../shared/original-booking-evidence.mjs";
import { handleMemberAppSessionApi, isMemberAppSessionPath } from "./member-app-session.js";
import { handleMemberAppSessionExtensionApi, isMemberAppSessionExtensionPath } from "./member-app-session-extension.js";
import {
  MY_MMD_FAST_TRUST_SCHEMA,
  fastTrustHasCanonicalClient,
  fastTrustLineFormula,
  fastTrustRenamedName,
  resolveFastTrustAirtableSource,
} from "../../shared/my-mmd-fast-trust-source.mjs";

const API_PREFIX = "/api/member/app/";
const AIRTABLE_API = "https://api.airtable.com/v0";
const LEGACY_STAGING_TABLE = "tbl1u0foFBvgFpT9G";
const LEGACY_PAGE_SIZE = 100;
const LEGACY_MAX_PAGES = 10;
const IDENTITY_MERGE_REQUESTS_TABLE = "MMD — Identity Merge Requests";
const IDENTITY_RECOVERY_MANUAL_SOURCE = "membership_payment_e2e_first_real_payment_acceptance";
const SESSION_COOKIE = "__Host-mmd_liff_session";
const MEMBERSHIP_SIGNUP_URL = "/sigil/member/membership?source=line&intent=signup";
const MEMBERSHIP_RENEW_URL = "/sigil/member/membership?source=line&intent=renew";
const CARE_BACK_WISH_URL = "/promotion/6-years-care-back/wish";
const CARE_BACK_CONTINUATION_END_AT = "2026-10-31T16:59:59.999Z";

const ROUTES = new Set([
  `${API_PREFIX}dashboard`,
  `${API_PREFIX}profile`,
  `${API_PREFIX}membership`,
  `${API_PREFIX}points`,
  `${API_PREFIX}coupons`,
  `${API_PREFIX}history`,
  `${API_PREFIX}care`,
]);

function normalizePath(value) {
  const path = String(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

export function isMemberAppApiPath(input) {
  const url = input instanceof URL ? input : new URL(String(input));
  return ROUTES.has(normalizePath(url.pathname)) || isMemberAppSessionPath(url) || isMemberAppSessionExtensionPath(url);
}

function methodNotAllowed() {
  return Response.json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "GET required." } }, {
    status: 405,
    headers: { allow: "GET", "cache-control": "no-store" },
  });
}

function routeNotFound() {
  return Response.json({ ok: false, error: { code: "MEMBER_APP_ROUTE_NOT_FOUND", message: "Unknown member app route." } }, {
    status: 404,
    headers: { "cache-control": "no-store" },
  });
}

function remapRequest(request, pathname) {
  const url = new URL(request.url);
  url.pathname = pathname;
  return new Request(url, request);
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function asString(value, max = 240) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeLevel(value) {
  const key = asString(value, 64).toLowerCase().replace(/[\s_-]+/g, " ");
  if (["guest", "visitor"].includes(key)) return "guest";
  if (["public", "public member", "mmd member", "mmd_member", "public_member"].includes(key)) return "public_member";
  if (["elite", "elite member", "elite_membership"].includes(key)) return "elite";
  if (["red", "red card", "red_card"].includes(key)) return "red_card";
  if (["7 days", "7 day", "7d", "trial", "trial 7d"].includes(key)) return "trial_7d";
  if (["standard", "lite"].includes(key)) return "standard";
  if (key === "premium") return "premium";
  if (key === "vip") return "vip";
  if (["black card", "blackcard"].includes(key)) return "black_card";
  if (key === "svip") return "svip";
  return "unknown";
}

function normalizeStatus(value) {
  const key = asString(value, 64).toLowerCase().replace(/[\s-]+/g, "_");
  if (["active", "grace", "expired", "pending_review", "suspended", "blocked", "revoked"].includes(key)) return key;
  if (["pending", "under_review"].includes(key)) return "pending_review";
  return "checking";
}

function normalizeLegacyStatus(value) {
  const key = asString(value, 64).toLowerCase().replace(/[\s-]+/g, "_");
  if (["member", "purchased", "review_required", "none"].includes(key)) return key;
  return "unknown";
}

function responseFrom(upstream, data) {
  const headers = new Headers(upstream.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-member-app-api", "v1");
  return new Response(JSON.stringify(data), {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

async function readUpstream(request, env, delegate, pathname) {
  const upstream = await delegate.fetch(remapRequest(request, pathname), env);
  if (!upstream.ok) return { ok: false, response: upstream };
  const payload = await upstream.json().catch(() => null);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      ok: false,
      response: Response.json({ ok: false, error: { code: "MEMBER_APP_UPSTREAM_INVALID", message: "Member data is temporarily unavailable." } }, { status: 502 }),
    };
  }
  return { ok: true, upstream, payload };
}

function cookieValue(request, name) {
  const raw = String(request.headers.get("cookie") || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function canonicalMemberPaymentUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const keys = [...url.searchParams.keys()];
    if (url.protocol !== "https:" || url.hostname !== "mmdbkk.com" || url.port || url.username || url.password || url.hash) return "";
    if (!["/pay/checkout", "/sigil/pay"].includes(url.pathname)) return "";
    if (keys.length !== 1 || keys[0] !== "t" || !asString(url.searchParams.get("t"), 8192)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function paymentSnapshotFromSession(session = {}) {
  const selected = asObject(session.selected_package);
  const renewal = asObject(session.renewal_offer);
  const amountValue = session.payment_amount_thb ?? renewal.amount_thb ?? selected.amount_thb;
  const amount = Number(amountValue);
  const packageCode = asString(session.payment_package_code || renewal.package_code || selected.package_code, 80)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "");
  return {
    paymentRef: asString(session.payment_ref, 220) || null,
    sessionId: asString(session.payment_intent_session_id || session.session_id, 220) || null,
    paymentStage: asString(session.payment_stage, 80) || null,
    packageCode: packageCode || null,
    amountThb: Number.isFinite(amount) && amount > 0 && amount <= 100000000 ? Math.round(amount * 100) / 100 : null,
    bindingStatus: asString(session.payment_binding_status, 80) || null,
    customerPaymentUrl: canonicalMemberPaymentUrl(session.customer_payment_url) || null,
    createdAt: asString(session.payment_intent_created_at, 80) || null,
  };
}

async function loadMemberAppSessionState(request, env = {}, {throwOnUnavailable=false} = {}) {
  const store = env.LIFF_IDENTITY_KV;
  const secret = String(env.LIFF_SESSION_SECRET || "");
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  if (!store?.get || secret.length < 32) { if(throwOnUnavailable)throw Error("session_unavailable"); return null; }
  try {
    const hash = await hmacHex(secret, `session:${token}`);
    const sessionKey = `liff:session:${hash}`;
    const session = await store.get(sessionKey, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = asString(session.line_user_id, 160);
    if (!/^U[a-f0-9]{32}$/i.test(lineUserId)) return null;
    return { store, sessionKey, session, lineUserId };
  } catch(error) {
    if(throwOnUnavailable)throw error;
    return null;
  }
}

export async function readMemberAppSession(request, env = {}, options = {}) {
  const state = await loadMemberAppSessionState(request, env, options);
  if (!state) return null;
  return {
    lineUserId: state.lineUserId,
    memberExists: state.session.member_exists === true,
    readGraceOnly: state.session.read_grace_only === true,
    memberId: asString(state.session.member_id, 160) || null,
    memberProfile: asObject(state.session.member_profile),
    paymentSnapshot: paymentSnapshotFromSession(state.session),
    identityRecoveryState: asString(state.session.identity_recovery_state, 64) || null,
  };
}

function normalizedRecoveryStatus(value) {
  return asString(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
}

export function identityRecoveryStateFromEvidence(session = null, record = null) {
  if (!session?.lineUserId) return null;
  if (session.memberExists === true) return "linked";

  const sessionState = normalizedRecoveryStatus(session.identityRecoveryState);
  if (["linked", "already_linked", "applied"].includes(sessionState)) return "linked";
  if (["known_identity", "review_required"].includes(sessionState)) return "review_required";

  if (!record || typeof record !== "object") return "auto_resolving";
  const fields = asObject(record.fields);
  const status = normalizedRecoveryStatus(fields.status);
  const matchType = normalizedRecoveryStatus(fields.match_type);
  const sourcePath = asString(fields.source_path, 240);

  if (status === "applied") return "linked";
  if (
    status === "review_required"
    && matchType === "not_found"
    && sourcePath === IDENTITY_RECOVERY_MANUAL_SOURCE
  ) {
    return "manual_required";
  }
  if (
    ["pending_verification", "email_verified", "approved", "review_required"].includes(status)
    || sourcePath === "/member/api/liff/recovery"
  ) {
    return "review_required";
  }
  return "auto_resolving";
}

export async function readIdentityRecoveryState(env = {}, session = null) {
  const base = identityRecoveryStateFromEvidence(session, null);
  if (base === null || base === "linked" || base === "review_required") return base;

  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  const lineUserId = asString(session?.lineUserId, 160);
  const table = String(env.AIRTABLE_TABLE_IDENTITY_MERGE_REQUESTS || IDENTITY_MERGE_REQUESTS_TABLE).trim();
  if (!apiKey || !baseId || !table || !/^U[a-f0-9]{32}$/i.test(lineUserId)) return base;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`);
    url.searchParams.set("filterByFormula", `{line_user_id}=${formulaString(lineUserId)}`);
    url.searchParams.set("maxRecords", "5");
    url.searchParams.set("sort[0][field]", "created_at");
    url.searchParams.set("sort[0][direction]", "desc");
    const request = new Request(url.toString(), {
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      signal: controller.signal,
    });
    const response = env.AIRTABLE_HTTP?.fetch
      ? await env.AIRTABLE_HTTP.fetch(request)
      : await fetch(request);
    const payload = await response.json().catch(() => null);
    const record = response.ok && Array.isArray(payload?.records) ? payload.records[0] : null;
    return identityRecoveryStateFromEvidence(session, record);
  } catch {
    return base;
  } finally {
    clearTimeout(timeout);
  }
}

function withIdentityRecovery(membership, state) {
  // A successful canonical negative lookup is the one path allowed to present
  // a real new customer. Do not keep showing a stale automatic-recovery banner
  // on that settled state; manual/review states remain visible.
  if (!state || (membership?.lifecycle === "new" && state === "auto_resolving")) return membership;
  return { ...membership, identity_recovery: { state } };
}

export async function rememberMemberPaymentSnapshot(request, env = {}, input = {}, expectedSession = null) {
  const state = await loadMemberAppSessionState(request, env);
  if (!state?.store?.put) return false;
  if (expectedSession && (state.session.read_grace_only === true
    || expectedSession.readGraceOnly || state.lineUserId !== expectedSession.lineUserId
    || state.session.member_exists !== true || state.session.member_id !== expectedSession.memberId
    || state.session.member_profile?.tier !== expectedSession.memberProfile?.tier
    || state.session.member_profile?.membership_status !== expectedSession.memberProfile?.membership_status
    || state.session.member_profile?.membership_expires_at !== expectedSession.memberProfile?.membership_expires_at)) return false;
  const paymentUrl = canonicalMemberPaymentUrl(input.customerPaymentUrl || input.customer_payment_url);
  const paymentRef = asString(input.paymentRef || input.payment_ref, 220);
  const sessionId = asString(input.sessionId || input.session_id, 220);
  const packageCode = asString(input.packageCode || input.package_code, 80).toLowerCase().replace(/[^a-z0-9_-]+/g, "");
  const stage = asString(input.paymentStage || input.payment_stage, 80).toLowerCase().replace(/[^a-z0-9_-]+/g, "");
  const amount = Number(input.amountThb ?? input.amount_thb);
  if (!paymentUrl || !paymentRef || !sessionId || !packageCode || !stage || !Number.isFinite(amount) || amount <= 0 || amount > 100000000) return false;

  state.session.payment_intent_session_id = sessionId;
  state.session.payment_binding_status = "canonical_pending";
  state.session.payment_ref = paymentRef;
  state.session.payment_stage = stage;
  state.session.payment_package_code = packageCode;
  state.session.payment_amount_thb = Math.round(amount * 100) / 100;
  state.session.customer_payment_url = paymentUrl;
  state.session.payment_intent_created_at = new Date().toISOString();
  state.session.route_after_liff = "/member/payments";

  const remainingSeconds = Math.ceil((Number(state.session.expires_at || 0) - Date.now()) / 1000);
  if (remainingSeconds <= 0) return false;
  const ttl = Math.min(15 * 60, Math.max(60, remainingSeconds));
  try {
    await state.store.put(state.sessionKey, JSON.stringify(state.session), { expirationTtl: ttl });
    return true;
  } catch {
    return false;
  }
}

export const MEMBER_PAYMENT_SNAPSHOT_INTERNALS = Object.freeze({
  canonicalMemberPaymentUrl,
  paymentSnapshotFromSession,
});

function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function levelFromRenamedName(value) {
  const text = asString(value, 240).replace(/\s+/g, " ");
  if (!text) return "unknown";
  const tokens = [
    ["black_card", /(?:^|[^A-Za-z0-9])black\s*card(?:$|[^A-Za-z0-9])/i],
    ["svip", /(?:^|[^A-Za-z0-9])svip(?:$|[^A-Za-z0-9])/i],
    ["vip", /(?:^|[^A-Za-z0-9])vip(?:$|[^A-Za-z0-9])/i],
    ["premium", /(?:^|[^A-Za-z0-9])premium(?:$|[^A-Za-z0-9])/i],
    ["standard", /(?:^|[^A-Za-z0-9])(?:standard|lite)(?:$|[^A-Za-z0-9])/i],
    ["trial_7d", /(?:^|[^A-Za-z0-9])(?:7\s*days?|7d|trial)(?:$|[^A-Za-z0-9])/i],
  ];
  for (const [level, pattern] of tokens) {
    if (pattern.test(text)) return level;
  }
  return "unknown";
}

function statusFromRenamedName(value, level) {
  if (level !== "unknown") return "member";
  const text = asString(value, 240).replace(/\s+/g, " ");
  return /(?:^|[^A-Za-z0-9])member(?:$|[^A-Za-z0-9])/i.test(text) ? "member" : "unknown";
}

function parsedJson(value) {
  if (value && typeof value === "object") return value;
  const text = asString(value, 20_000);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function containsHistoricalService(value) {
  if (Array.isArray(value)) return value.some(containsHistoricalService);
  if (!value || typeof value !== "object") return false;
  const record = asObject(value);
  const type = asString(record.type, 80).toLowerCase();
  if (type === "service" || type.startsWith("service_") || type === "booking") return true;
  return Object.values(record).some((item) => item && typeof item === "object" && containsHistoricalService(item));
}

function hasHistoricalServiceEvidence(fields) {
  return containsHistoricalService(parsedJson(fields.historical_events_json));
}

function legacySignal(record) {
  const fields = asObject(record?.fields);
  const rename = asString(fields.line_renamed_name, 240);
  const renameLevel = levelFromRenamedName(rename);
  const renameStatus = statusFromRenamedName(rename, renameLevel);
  const parsedLevel = normalizeLevel(fields.parsed_client_level || fields.parsed_membership_tier);
  const parsedStatus = normalizeLegacyStatus(fields.parsed_membership_status);
  const renameSignal = renameLevel !== "unknown" || renameStatus !== "unknown";
  const level = renameLevel !== "unknown" ? renameLevel : parsedLevel;
  const membershipStatus = renameStatus !== "unknown" ? renameStatus : parsedStatus;
  const createdAt = Number.isFinite(Date.parse(asString(record?.createdTime, 80)))
    ? Date.parse(asString(record?.createdTime, 80))
    : 0;
  return {
    level,
    membershipStatus,
    parseConfidence: asNumber(fields.parse_confidence),
    renameSignal,
    createdAt,
  };
}

function selectLegacySignal(records) {
  const candidates = (Array.isArray(records) ? records : [])
    .map(legacySignal)
    .filter((item) => item.renameSignal || item.level !== "unknown" || item.membershipStatus !== "unknown");
  candidates.sort((a, b) => {
    if (a.renameSignal !== b.renameSignal) return a.renameSignal ? -1 : 1;
    if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
    const aInfo = Number(a.level !== "unknown") + Number(a.membershipStatus !== "unknown");
    const bInfo = Number(b.level !== "unknown") + Number(b.membershipStatus !== "unknown");
    if (aInfo !== bInfo) return bInfo - aInfo;
    return Number(b.parseConfidence || 0) - Number(a.parseConfidence || 0);
  });
  return candidates[0] || null;
}

function canonicalDisplaySignal(record, source) {
  const fields = asObject(record?.fields);
  const rename = fastTrustRenamedName(record, source);
  const level = levelFromRenamedName(rename);
  const membershipStatus = statusFromRenamedName(rename, level);
  const createdAt = Number.isFinite(Date.parse(asString(record?.createdTime, 80)))
    ? Date.parse(asString(record?.createdTime, 80))
    : 0;
  return {
    level,
    membershipStatus,
    parseConfidence: asNumber(fields.parse_confidence || fields["Parse Confidence"]),
    renameSignal: level !== "unknown" || membershipStatus !== "unknown",
    createdAt,
  };
}

function selectCanonicalDisplaySignal(records, source) {
  const candidates = (Array.isArray(records) ? records : [])
    .map((record) => canonicalDisplaySignal(record, source))
    .filter((item) => item.renameSignal);
  candidates.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
    const aInfo = Number(a.level !== "unknown") + Number(a.membershipStatus !== "unknown");
    const bInfo = Number(b.level !== "unknown") + Number(b.membershipStatus !== "unknown");
    if (aInfo !== bInfo) return bInfo - aInfo;
    return Number(b.parseConfidence || 0) - Number(a.parseConfidence || 0);
  });
  return candidates[0] || null;
}

function displayFromRecords(records, selectSignal, displaySource, signalSource = undefined) {
  const selected = selectSignal(records, signalSource);
  const historicalServiceEvidence = (Array.isArray(records) ? records : [])
    .some((record) => hasHistoricalServiceEvidence(asObject(record?.fields)));
  if (!selected && !historicalServiceEvidence) return null;
  return {
    level: selected?.level || "unknown",
    membershipStatus: selected?.membershipStatus || "unknown",
    parseConfidence: selected?.parseConfidence ?? null,
    historicalServiceEvidence,
    source: displaySource,
  };
}

function sourceUsesLegacyFields(source) {
  return source?.lineUserIdField === MY_MMD_FAST_TRUST_SCHEMA.legacyLineUserIdField
    || source?.table === MY_MMD_FAST_TRUST_SCHEMA.legacyTable;
}

function legacyStagingTable(env = {}) {
  return String(
    env.AIRTABLE_LINE_OFC_CLIENT_IMPORT_STAGING_TABLE_ID
    || env.AIRTABLE_TABLE_LINE_OFC_STAGING
    || LEGACY_STAGING_TABLE,
  ).trim();
}

function sameAirtableTable(left, right) {
  return String(left || "").trim().toLowerCase() === String(right || "").trim().toLowerCase();
}

async function listExactLineAirtableRecords(env = {}, table = "", filterByFormula = "") {
  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  if (!apiKey || !baseId || !table || !filterByFormula) return { state: "unavailable", records: [] };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  const records = [];
  let offset = "";
  try {
    for (let page = 0; page < LEGACY_MAX_PAGES; page += 1) {
      const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`);
      url.searchParams.set("filterByFormula", filterByFormula);
      url.searchParams.set("pageSize", String(LEGACY_PAGE_SIZE));
      if (offset) url.searchParams.set("offset", offset);
      const init = {
        method: "GET",
        headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
        signal: controller.signal,
      };
      const response = env.AIRTABLE_HTTP?.fetch
        ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init))
        : await fetch(url.toString(), init);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || !Array.isArray(payload.records)) {
        return { state: "unavailable", records };
      }
      records.push(...payload.records);
      offset = asString(payload.offset, 512);
      if (!offset) break;
    }
    return { state: "resolved", records };
  } catch {
    return { state: "unavailable", records };
  } finally {
    clearTimeout(timeout);
  }
}

// The canonical LINE→Client projection is the only negative proof that may
// show a verified LINE identity as a genuine new customer. The older staging
// table remains display/history evidence only; an outage there cannot turn a
// resolved canonical negative lookup into an indefinite signup block.
async function readLegacyDisplayResult(env = {}, lineUserId = "") {
  if (!/^U[a-f0-9]{32}$/i.test(lineUserId)) {
    return { identityState: "unavailable", historyState: "unavailable", canonicalClientKnown: false, display: null };
  }

  const canonicalSource = resolveFastTrustAirtableSource(env);
  const canonicalFormula = fastTrustLineFormula(lineUserId, canonicalSource);
  const canonical = await listExactLineAirtableRecords(env, canonicalSource.table, canonicalFormula);
  const legacyTable = legacyStagingTable(env);
  const legacy = sameAirtableTable(canonicalSource.table, legacyTable)
    ? canonical
    : await listExactLineAirtableRecords(env, legacyTable, `{line_user_id}=${formulaString(lineUserId)}`);
  const canonicalDisplay = sourceUsesLegacyFields(canonicalSource)
    ? displayFromRecords(canonical.records, selectLegacySignal, "line_ofc_legacy_display_only", canonicalSource)
    : displayFromRecords(canonical.records, selectCanonicalDisplaySignal, "line_ofc_canonical_display_only", canonicalSource);
  const legacyDisplay = sameAirtableTable(canonicalSource.table, legacyTable)
    ? null
    : displayFromRecords(legacy.records, selectLegacySignal, "line_ofc_legacy_display_only");

  return {
    identityState: canonical.state,
    historyState: legacy.state,
    canonicalClientKnown: canonical.records.some((record) => fastTrustHasCanonicalClient(record, canonicalSource)),
    display: canonicalDisplay || legacyDisplay,
  };
}

function identityFromProfile(profile) {
  const emailMasked = asString(profile.email_masked || profile.emailMasked, 254) || null;
  const phoneMasked = asString(profile.phone_masked || profile.phoneMasked, 64) || null;
  return {
    displayName: asString(profile.display_name || profile.displayName, 120) || null,
    lineDisplayName: asString(profile.line_display_name || profile.lineDisplayName, 120) || null,
    lineAccountSummary: asString(profile.line_account_summary || profile.lineAccountSummary, 160) || null,
    emailMasked,
    emailVerified: profile.email_verified === true || profile.emailVerified === true,
    emailSafeToDisplay: Boolean(emailMasked) && (profile.email_safe_to_display === true || profile.emailSafeToDisplay === true),
    phoneMasked,
    phoneVerified: profile.phone_verified === true || profile.phoneVerified === true,
    phoneSafeToDisplay: Boolean(phoneMasked) && (profile.phone_safe_to_display === true || profile.phoneSafeToDisplay === true),
    memberSince: asString(profile.member_since || profile.memberSince, 40) || null,
    primaryChannel: "line",
    avatarUrl: null,
    memberRef: /^[a-f0-9]{64}$/.test(String(profile.member_binding || '')) ? profile.member_binding : null,
  };
}

function identityFromDashboard(data) {
  const member = asObject(data.member);
  return {
    displayName: asString(member.display_name || member.displayName, 120) || null,
    lineDisplayName: null,
    lineAccountSummary: null,
    emailMasked: null,
    emailVerified: false,
    emailSafeToDisplay: false,
    phoneMasked: null,
    phoneVerified: false,
    phoneSafeToDisplay: false,
    memberSince: null,
    primaryChannel: "line",
    avatarUrl: null,
    memberRef: null,
  };
}

function couponCardVariant(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[ -]+/g, "_");
  const variants = { public: "public", public_member: "public", standard: "standard", vip: "vip", svip: "svip", blackcard: "black_card", black_card: "black_card", elite: "elite", red: "red_card", red_card: "red_card" };
  return Object.hasOwn(variants, key) ? variants[key] : null;
}

function membershipFromDashboard(data) {
  const member = asObject(data.member);
  const tier = asObject(member.tier);
  const status = asObject(member.membership_status);
  const level = tier.status === "verified" ? normalizeLevel(tier.value) : "unknown";
  return {
    level,
    worlds: serializeMemberWorlds(member.worlds),
    couponCardVariant: tier.status === "verified" ? couponCardVariant(tier.value) : null,
    couponCardVerified: tier.status === "verified" && Boolean(couponCardVariant(tier.value)),
    levelVerified: tier.status === "verified" && level !== "unknown",
    status: status.status === "verified" ? normalizeStatus(status.value) : "checking",
    packageLabel: null,
    renewalDueAt: asString(member.membership_expires_at, 40) || null,
    renewalState: "unknown",
    access: ["blocked", "suspended", "revoked", "expired"].includes(status.value) && status.status === "verified" ? "restricted" : "checking",
  };
}

function careBackOpen(now = new Date()) {
  return now.getTime() <= Date.parse(CARE_BACK_CONTINUATION_END_AT);
}

function legacyIndicatesPriorMembership(legacy, canonicalClientKnown = false) {
  if (canonicalClientKnown) return true;
  if (!legacy) return false;
  if (legacy.historicalServiceEvidence === true) return true;
  if (["member", "review_required"].includes(legacy.membershipStatus)) return true;
  return !["unknown", "guest"].includes(legacy.level);
}

function nextActionFor(lifecycle) {
  if (lifecycle === "new") {
    return { kind: "signup", label: "สมัครสมาชิก", url: MEMBERSHIP_SIGNUP_URL };
  }
  if (lifecycle === "expired") {
    return { kind: "renew", label: "ต่ออายุสมาชิก", url: MEMBERSHIP_RENEW_URL };
  }
  if (lifecycle === "active" && careBackOpen()) {
    return { kind: "care_back_wish", label: "อวยพร MMD · รับ CARE BACK", url: CARE_BACK_WISH_URL };
  }
  if (lifecycle === "checking") {
    return { kind: "checking", label: null, url: null };
  }
  return { kind: "none", label: null, url: null };
}

function enrichMembership(baseMembership, session, legacy, {
  canonicalClientKnown = false,
  identityLookupUnavailable = false,
} = {}) {
  const membership = { ...baseMembership };
  const canonicalLevel = membership.levelVerified === true && membership.level !== "unknown";
  let expiry = baseMembership.renewalDueAt || asString(session?.memberProfile?.membership_expires_at, 40) || null;
  let displayOnly = false;

  if (!canonicalLevel && legacy && legacy.level !== "unknown") {
    membership.level = legacy.level;
    membership.levelVerified = false;
    displayOnly = true;
  }

  let lifecycle = "checking";
  if (session?.memberExists === false) {
    lifecycle = identityLookupUnavailable || legacyIndicatesPriorMembership(legacy, canonicalClientKnown)
      ? "checking"
      : "new";
  } else if (["active", "grace"].includes(membership.status)) {
    lifecycle = "active";
  } else if (membership.status === "expired") {
    lifecycle = "expired";
  }

  const fixedExpiry = membership.level==="vip" ? null : fixedTierExpiry(membership);
  if(membership.vipTerm){
    expiry=membership.vipTerm.expiresAt;
    lifecycle=membership.vipTerm.state==="review"?"checking":membership.vipTerm.state;
    membership.status=lifecycle;
    if(lifecycle!=="active")membership.access="restricted";
  }
  if (fixedExpiry) {
    expiry = fixedExpiry.expiresAt;
    lifecycle = fixedExpiry.lifecycle;
    if (["active", "expired", "checking"].includes(membership.status)) membership.status = fixedExpiry.lifecycle;
  }

  membership.lifecycle = lifecycle;
  membership.expiresAt = expiry;
  membership.renewalDueAt = expiry;
  membership.displayOnly = displayOnly;
  membership.displaySource = displayOnly ? legacy.source : null;
  membership.legacyStatus = legacy?.membershipStatus && legacy.membershipStatus !== "unknown"
    ? legacy.membershipStatus
    : null;
  membership.nextAction = nextActionFor(lifecycle);
  return membership;
}

function legacyDisplayPayload(legacy) {
  if (!legacy) return null;
  return {
    source: legacy.source,
    level: legacy.level,
    membershipStatus: legacy.membershipStatus,
    parseConfidence: legacy.parseConfidence,
    displayOnly: true,
    grantsEntitlement: false,
    grantsPoints: false,
  };
}

function pointsSummaryFromDashboard(data) {
  const points = asObject(data.points);
  return {
    confirmedBalance: points.status === "verified" ? asNumber(points.value) : null,
    earnedTotal: null,
    redeemedTotal: null,
    currencyLabel: points.status === "verified" ? "MMD Points" : null,
  };
}

function pointsLedgerFromDashboard(data) {
  const history = asObject(data.history);
  const points = asObject(data.points);
  const dedicated = Array.isArray(points.history);
  const events = dedicated ? points.history.map((item) => ({ ...item, type: "points" })) : history.events;
  if (!Array.isArray(events) || (dedicated ? points.status !== "verified" : history.status !== "verified")) return [];
  return events.flatMap((event, index) => {
    const item = asObject(event);
    if (asString(item.type, 40).toLowerCase() !== "points") return [];
    const delta = asNumber(item.points_delta);
    if (delta === null) return [];
    return [{
      id: `points-${index + 1}`,
      occurredAt: asString(item.date || item.occurred_at, 40),
      label: asString(item.title, 160) || "MMD Points",
      delta,
      balanceAfter: null,
      state: ["posted", "verified", "confirmed"].includes(asString(item.status, 40)) ? "confirmed" : "pending",
    }];
  });
}

function historyFromDashboard(data) {
  const history = asObject(data.history);
  const paymentHistory = asObject(data.payment_history);
  const events = Array.isArray(history.events) ? history.events : [];
  const records = Array.isArray(paymentHistory.records) ? paymentHistory.records : [];
  const mapped = events.flatMap((event, index) => {
    const item = asObject(event);
    const type = asString(item.type, 40).toLowerCase();
    if (type === "points") return [];
    const kind = type === "service" || type === "booking" ? "booking"
      : type === "payment" ? "payment"
        : type === "care" ? "care"
          : type === "membership" || type === "package" ? "membership"
            : null;
    if (!kind) return [];
    return [{
      id: `history-${index + 1}`,
      kind,
      occurredAt: asString(item.date || item.occurred_at, 40),
      title: asString(item.title, 160) || "MMD activity",
      detail: asString(item.detail || item.description, 240) || null,
      statusLabel: asString(item.status, 80) || null,
    }];
  });
  const paymentMapped = records.map((record, index) => {
    const item = asObject(record);
    return {
      id: `payment-${index + 1}`,
      kind: "payment",
      occurredAt: asString(item.date || item.occurred_at, 40),
      title: asString(item.title, 160) || "Payment history",
      detail: null,
      statusLabel: asString(item.status, 80) || null,
    };
  });
  return [...mapped, ...paymentMapped];
}

function homeFeedFromDashboard(data, historyItems) {
  const history = asObject(data.history);
  const state = asString(history.status, 48).toLowerCase().replace(/[\s-]+/g, "_");
  if (!["verified", "empty"].includes(state)) {
    return {
      authority: "member_app_dashboard_v1",
      state: "checking",
      items: [],
    };
  }

  if (state === "empty") {
    return {
      authority: "member_app_dashboard_v1",
      state: "resolved",
      items: [],
    };
  }

  const allowedViews = {
    booking: "history",
    payment: "history",
    membership: "package",
    care: "care",
  };
  const candidates = (Array.isArray(historyItems) ? historyItems : [])
    .filter((item) => String(item?.id || "").startsWith("history-") && Object.hasOwn(allowedViews, item?.kind))
    .map((item) => {
      const occurredAt = asString(item.occurredAt, 40);
      const timestamp = Date.parse(occurredAt || "");
      return { item, timestamp: Number.isFinite(timestamp) ? timestamp : 0 };
    })
    .sort((a, b) => b.timestamp - a.timestamp);

  const latest = candidates[0]?.item || null;
  if (!latest) {
    return {
      authority: "member_app_dashboard_v1",
      state: "resolved",
      items: [],
    };
  }

  return {
    authority: "member_app_dashboard_v1",
    state: "resolved",
    items: [{
      id: `for-you-${asString(latest.id, 80) || "latest"}`,
      category: "FOR YOU",
      title: asString(latest.title, 160) || "อัปเดตของคุณ",
      excerpt: asString(latest.detail, 180) || "อัปเดตจากประวัติที่ MMD ยืนยันแล้ว",
      occurredAt: asString(latest.occurredAt, 40) || null,
      view: allowedViews[latest.kind] || "history",
      source: "verified_member_history",
      priority: 20,
    }],
  };
}

function couponState(value) {
  const key = asString(value, 48).toLowerCase().replace(/[\s-]+/g, "_");
  if (["ready", "active", "coupon_ready", "issued"].includes(key)) return "issued";
  if (["eligible", "wish_available"].includes(key)) return "eligible";
  if (key === "used") return "used";
  if (key === "expired") return "expired";
  if (["unavailable", "revoked", "invalid"].includes(key)) return "unavailable";
  return "checking";
}

function couponsFromWallet(payload) {
  const wallet = asObject(payload.data || payload.wallet || payload);
  const state = couponState(wallet.status || wallet.state || wallet.code_status);
  const code = asString(wallet.code || wallet.personal_code, 64);
  const approved = asNumber(wallet.approved_discount_percent);
  const hasSignal = Boolean(code || wallet.status || wallet.state || wallet.code_status || approved !== null);
  if (!hasSignal) return [];
  return [{
    id: `care-back-${state}`,
    wishRequired: String(wallet.status || wallet.state || wallet.code_status) === "wish_required",
    title: "CARE BACK",
    description: state === "issued" ? "ระบบจะตรวจสอบคูปองอีกครั้งเมื่อจอง" : null,
    state,
    approvedDiscountPercent: approved,
    issuedAt: asString(wallet.activated_at || wallet.issued_at, 40) || null,
    expiresAt: asString(wallet.expires_at, 40) || null,
    reference: code || null,
  }];
}

function careFromState(payload) {
  const data = asObject(payload.data || payload);
  const state = asString(data.state || payload.state, 64).toLowerCase().replace(/[\s-]+/g, "_");
  const approved = asNumber(data.approved_discount_percent ?? payload.approved_discount_percent);
  let stage = "not_started";
  if (["verification_required", "identity_pending"].includes(state)) stage = "identity_pending";
  else if (["eligibility_pending", "review_required", "claim_required", "wish_available"].includes(state)) stage = "eligibility_pending";
  else if (["wish_saved", "completed"].includes(state)) stage = approved === null ? "wish_saved" : "approved";
  else if (["approved", "coupon_active", "coupon_ready"].includes(state)) stage = approved === null ? "wish_saved" : "approved";
  else if (["unavailable", "blocked", "expired", "rejected", "revoked", "invalid", "error"].includes(state)) stage = "unavailable";
  const finalDisplay = asObject(data.final_display || payload.final_display);
  return {
    stage,
    approvedDiscountPercent: approved,
    note: asString(finalDisplay.message || data.message || payload.message, 240) || null,
  };
}

async function legacyEvidenceForRecoveryCheck(request, env) {
  const session = await readMemberAppSession(request, env);
  if (!session?.lineUserId) return null;
  return readLegacyDisplayResult(env, session.lineUserId);
}

async function adaptDashboard(request, env, delegate) {
  const sessionSnapshot = await readMemberAppSession(request, env);
  const result = await readUpstream(request, env, delegate, "/api/member/dashboard");
  if (!result.ok) return result.response;
  const data = asObject(result.payload.data);
  const baseMembership = membershipFromDashboard(data);
  const points = pointsSummaryFromDashboard(data);
  const canonicalHistory = historyFromDashboard(data);
  const membershipNeedsLegacy = Boolean(sessionSnapshot?.lineUserId)
    && (sessionSnapshot.memberExists === false || baseMembership.levelVerified !== true || baseMembership.status === "checking");
  const pointsNeedsRecoveryCheck = Boolean(sessionSnapshot?.lineUserId)
    && canonicalHistory.length === 0
    && (points.confirmedBalance === null || points.confirmedBalance === 0);
  const legacyEvidence = membershipNeedsLegacy || pointsNeedsRecoveryCheck
    ? await readLegacyDisplayResult(env, sessionSnapshot.lineUserId)
    : null;
  const legacy = legacyEvidence?.display || null;
  const identityRecoveryState = await readIdentityRecoveryState(env, sessionSnapshot);
  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {
    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));
    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);
  }
  const membership = withIdentityRecovery(
    enrichMembership(baseMembership, sessionSnapshot, membershipNeedsLegacy ? legacy : null, {
      canonicalClientKnown: legacyEvidence?.canonicalClientKnown === true,
      identityLookupUnavailable: legacyEvidence?.identityState === "unavailable",
    }),
    identityRecoveryState,
  );
  const pointsRecoveryPending = Boolean(
    pointsNeedsRecoveryCheck
    && (legacy?.historicalServiceEvidence || legacyEvidence?.historyState === "unavailable"),
  );
  return responseFrom(result.upstream, {
    greetingName: asString(asObject(data.member).display_name, 120) || null,
    identity: identityFromDashboard(data),
    membership,
    lifecycle: membership.lifecycle,
    nextAction: membership.nextAction,
    legacyDisplay: membershipNeedsLegacy ? legacyDisplayPayload(legacy) : null,
    points: pointsRecoveryPending
      ? { ...points, confirmedBalance: null, currencyLabel: null }
      : points,
    pointsRecoveryPending,
    couponHighlight: null,
    homeFeed: homeFeedFromDashboard(data, canonicalHistory),
  });
}

async function adaptProfile(request, env, delegate) {
  const sessionSnapshot = await readMemberAppSession(request, env);
  const result = await readUpstream(request, env, delegate, "/member/api/liff/profile");
  if (!result.ok) return result.response;
  const profile = asObject(result.payload.data);
  const status = normalizeStatus(profile.membership_status);
  const matched = (sessionSnapshot?.memberExists === true || Boolean(profile.member_id)) && !["checking", "pending_review"].includes(status);
  const count = asNumber(profile.points_records_count);
  const points = count !== null && Number.isInteger(count) && count >= 0 ? asNumber(profile.points) : null;
  return responseFrom(result.upstream, {
    ...identityFromProfile(profile),
    match_state: matched ? "matched" : "pending_review",
    member_display_name: asString(profile.display_name, 120) || null,
    line_display_name: asString(profile.line_display_name, 120) || null,
    line_connected: true,
    membership_worlds: serializeMemberWorlds(profile.membership_worlds || profile.customer_360?.membership_worlds),
    membership_tier: matched ? normalizeLevel(profile.tier) : null,
    membership_status: matched ? status : null,
    points_confirmed: matched ? points : null,
    active_through: matched ? asString(profile.membership_expires_at, 40) || null : null,
    member_since: asString(profile.membership_start, 40) || null,
    verified_service_count: null,
    service_history_summary: { items: matched ? (Array.isArray(profile.history) ? profile.history : [])
      .filter((item) => item.type === "service" && ["completed", "verified"].includes(item.status))
      .map((item, index) => ({ id: `service-${index + 1}`, occurred_at: item.date, title: item.title, status_label: item.status })) : [] },
    actual_access: ["blocked", "suspended", "revoked", "expired"].includes(status) ? "restricted" : "checking",
  });
}

async function adaptMembership(request, env, delegate) {
  const sessionSnapshot = await readMemberAppSession(request, env);
  const result = await readUpstream(request, env, delegate, "/api/member/dashboard");
  if (!result.ok) return result.response;
  const baseMembership = membershipFromDashboard(asObject(result.payload.data));
  const needsLegacy = Boolean(sessionSnapshot?.lineUserId)
    && (sessionSnapshot.memberExists === false || baseMembership.levelVerified !== true || baseMembership.status === "checking");
  const legacyEvidence = needsLegacy ? await readLegacyDisplayResult(env, sessionSnapshot.lineUserId) : null;
  const legacy = legacyEvidence?.display || null;
  const identityRecoveryState = await readIdentityRecoveryState(env, sessionSnapshot);
  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {
    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));
    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);
  }
  return responseFrom(
    result.upstream,
    withIdentityRecovery(enrichMembership(baseMembership, sessionSnapshot, legacy, {
      canonicalClientKnown: legacyEvidence?.canonicalClientKnown === true,
      identityLookupUnavailable: legacyEvidence?.identityState === "unavailable",
    }), identityRecoveryState),
  );
}

async function adaptPoints(request, env, delegate) {
  const result = await readUpstream(request, env, delegate, "/api/member/dashboard");
  if (!result.ok) return result.response;
  const data = asObject(result.payload.data);
  const summary = pointsSummaryFromDashboard(data);
  const ledger = pointsLedgerFromDashboard(data);
  const canonicalHistory = historyFromDashboard(data);
  const needsRecoveryCheck = ledger.length === 0
    && canonicalHistory.length === 0
    && (summary.confirmedBalance === null || summary.confirmedBalance === 0);
  if (needsRecoveryCheck) {
    const legacyEvidence = await legacyEvidenceForRecoveryCheck(request, env);
    if (legacyEvidence?.display?.historicalServiceEvidence || legacyEvidence?.historyState === "unavailable") {
      return responseFrom(result.upstream, {
        state: "checking",
        summary: { ...summary, confirmedBalance: null, currencyLabel: null },
        ledger: [],
      });
    }
  }
  return responseFrom(result.upstream, {
    state: summary.confirmedBalance === null ? "checking" : "resolved",
    summary, ledger,
  });
}

export async function readSessionBookingEvidence(env, sessionSnapshot) {
  if (!sessionSnapshot?.lineUserId) return { state: "unavailable", items: [] };
  try {
    const client = await resolveCanonicalClientForLine(env, sessionSnapshot.lineUserId);
    if (!client?.id) return { state: "unavailable", items: [] };
    const lineField = String(env.AIRTABLE_CLIENTS_LINE_USER_ID_FIELD || "line_user_id");
    if (client.fields?.[lineField] && client.fields[lineField] !== sessionSnapshot.lineUserId) return { state: "unavailable", items: [] };
    return readOriginalBookingEvidence(env, client.id);
  } catch { return { state: "unavailable", items: [] }; }
}

async function adaptHistory(request, env, delegate) {
  const sessionSnapshot = await readMemberAppSession(request, env);
  const evidence = await readSessionBookingEvidence(env, sessionSnapshot);
  const withEvidence = items => mergeOriginalBookingEvidence(items, evidence.items);
  if (sessionSnapshot?.lineUserId && sessionSnapshot?.memberId) {
    const preload = await readMemberHistoryPreload(env, sessionSnapshot.lineUserId).catch(() => null);
    const recent = recentServicesFromPreload(preload, sessionSnapshot.memberId);
    if (recent?.length) return Response.json(withEvidence(recent), { headers: { "cache-control": "no-store" } });
  }
  const result = await readUpstream(request, env, delegate, "/api/member/dashboard");
  if (!result.ok) return result.response;
  const data = asObject(result.payload.data);
  const items = historyFromDashboard(data);
  if (items.length === 0 && sessionSnapshot?.lineUserId) {
    const linkedHistory = await readClientBackedHistoryResult(env, sessionSnapshot.lineUserId);
    if (linkedHistory.items.length) return responseFrom(result.upstream, withEvidence(linkedHistory.items));
    if (evidence.items.length) return responseFrom(result.upstream, withEvidence([]));
    if (linkedHistory.state !== "resolved") return responseFrom(result.upstream, { state: "checking", items: [] });
  }
  if (items.length === 0 && evidence.items.length === 0) {
    const legacyEvidence = await legacyEvidenceForRecoveryCheck(request, env);
    if (legacyEvidence?.display?.historicalServiceEvidence || legacyEvidence?.historyState === "unavailable") {
      return responseFrom(result.upstream, { state: "checking", items: [] });
    }
  }
  if (items.length || evidence.items.length) return responseFrom(result.upstream, withEvidence(items));
  const complete = ["verified", "empty"].includes(data.history?.status)
    && ["verified_history", "empty"].includes(data.payment_history?.status);
  return responseFrom(result.upstream, { state: complete ? "resolved" : "checking", items: [] });
}

async function adaptCoupons(request, env, delegate) {
  const result = await readUpstream(request, env, delegate, "/member/api/liff/care-back/wallet");
  if (!result.ok) return result.response;
  const coupons = couponsFromWallet(result.payload);
  // Missing wallet fields are not evidence that a customer has no benefit.
  return responseFrom(result.upstream, coupons.length ? coupons : { state: 'checking', items: [] });
}

async function adaptCare(request, env, delegate) {
  const result = await readUpstream(request, env, delegate, "/member/api/liff/care-back/state");
  if (!result.ok) return result.response;
  return responseFrom(result.upstream, careFromState(result.payload));
}

export async function handleMemberAppApi(request, env = {}, delegate = liffFoundation) {
  if (isMemberAppSessionPath(request.url)) return handleMemberAppSessionApi(request, env, readMemberAppSession);
  if (isMemberAppSessionExtensionPath(request.url)) return handleMemberAppSessionExtensionApi(request, env, readMemberAppSession, rememberMemberPaymentSnapshot);
  if (request.method !== "GET") return methodNotAllowed();
  const path = normalizePath(new URL(request.url).pathname);
  if (!ROUTES.has(path)) return routeNotFound();
  if (path === `${API_PREFIX}dashboard`) return adaptDashboard(request, env, delegate);
  if (path === `${API_PREFIX}profile`) return adaptProfile(request, env, delegate);
  if (path === `${API_PREFIX}membership`) return adaptMembership(request, env, delegate);
  if (path === `${API_PREFIX}points`) return adaptPoints(request, env, delegate);
  if (path === `${API_PREFIX}coupons`) return adaptCoupons(request, env, delegate);
  if (path === `${API_PREFIX}history`) return adaptHistory(request, env, delegate);
  if (path === `${API_PREFIX}care`) return adaptCare(request, env, delegate);
  return routeNotFound();
}

function visibility(earnedPoints,bonus=0,full=false) {
  if (!Number.isSafeInteger(earnedPoints) || earnedPoints<0) return {visibility:null};
  const score=earnedPoints+bonus;
  if (!Number.isSafeInteger(score)) return {visibility:null};
  return {earnedPoints,bonus,score,visibility:full?'Full':score>=5000?'Priority Matching':
    score>=2500?'EMs Matching':score>=1200?'GWs Matching':score>=500?'Expanded':'Basic'};
}
function day(value) {
  return typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
function plusSixMonths(date) {
  const [y,m,d]=date.split('-').map(Number);
  const last=new Date(Date.UTC(y,m+6,0)).getUTCDate();
  return new Date(Date.UTC(y,m+5,Math.min(d,last))).toISOString().slice(0,10);
}
function specialTerm(tier,subject,grant,input,now) {
  const today=new Date(now+7*3600000).toISOString().slice(0,10);
  if (!day(grant.start) || grant.start>today || input?.lineUserId!==subject) return null;
  // Black Card follows the existing contract. Chamber admission is always a separate owner decision.
  if (tier==='SVIP') return {state:'owner_review',room:'The Chamber',visibility:null,expiresAt:null};
  let end=grant.expiresAt;
  if (tier==='VIP') {
    if (input.historyComplete!==true || !Array.isArray(input.services)) return null;
    const jobs=new Map();
    for (const row of input.services) {
      if (!row || row.lineUserId!==subject) return null;
      if (row.kind==='membership' || row.kind==='tip') continue;
      if (row.kind!=='service' || typeof row.completed!=='boolean' || typeof row.verified!=='boolean') return null;
      if (!row.completed || !row.verified) continue;
      if (!Number.isSafeInteger(row.netSatang)) return null;
      if (row.netSatang<=0) continue;
      if (!day(row.serviceDay) || typeof row.jobId!=='string' || !row.jobId.trim() ||
          (jobs.has(row.jobId) && jobs.get(row.jobId)!==row.serviceDay)) return null;
      jobs.set(row.jobId,row.serviceDay);
    }
    end=plusSixMonths(grant.start);
    for (const date of [...jobs.values()].sort()) {
      if (date>today || date>end) break;
      if (date>=grant.start) end=plusSixMonths(date);
    }
  }
  if (!day(end) || end<grant.start) return null;
  const active=today<=end;
  const remaining=(Date.parse(end)-Date.parse(today))/86400000;
  const reminder=tier==='VIP' && [30,7].includes(remaining) ? remaining : null;
  return {state:active?'active':'expired',expiresAt:end,earlyPreview:active?['EMs','GWs']:[],
    room:active && tier==='BLACKCARD'?'The Black Room':null,reminderDays:reminder,
    ...visibility(input.earnedPoints,active && tier==='VIP'?1200:0,active && tier==='BLACKCARD')};
}


export async function readVipTerm(env,session,base,points,now=Date.now()){
  if(base.level!=='vip'||base.levelVerified!==true||base.status!=='active')return null;
  const pending={state:'review',expiresAt:null,reminderDays:null};
  const uid=session?.lineUserId,id=session?.memberId;
  if(!session?.memberExists||session.readGraceOnly||!/^U[a-f0-9]{32}$/i.test(uid)||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(id||'')||env.AIRTABLE_BASE_ID!=='appsV1ILPRfIjkaYg'||
      !env.AIRTABLE_API_KEY||!Number.isSafeInteger(points)||points<0)return pending;
  const signal=AbortSignal.timeout(4500);
  const one=(links,target)=>Array.isArray(links)&&links.length===1&&links[0]===target;
  const single=rows=>{if(rows.length!==1)throw Error('ambiguous');return rows[0]};
  const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
  const bangkok=iso=>{
    if(day(iso))return iso;
    if(typeof iso!=='string'||!day(iso.slice(0,10))||!/T.*(Z|[+-]\d\d:\d\d)$/.test(iso))throw Error('missing date');
    return new Date(Date.parse(iso)+25200000).toISOString().slice(0,10);
  };
  const read=async(table,formula,fields)=>{
    const u=new URL('https://api.airtable.com/v0/'+env.AIRTABLE_BASE_ID+'/'+table);
    u.searchParams.set('filterByFormula',formula);
    for(const f of fields)u.searchParams.append('fields[]',f);
    const req=new Request(u,{signal,redirect:'error',headers:{authorization:'Bearer '+env.AIRTABLE_API_KEY}});
    const res=await (env.AIRTABLE_HTTP?.fetch?env.AIRTABLE_HTTP.fetch(req):fetch(req));
    if(!res.ok)throw Error('unavailable');
    const result=await res.json();
    if(result.offset||!Array.isArray(result.records))throw Error('incomplete');
    return result.records;
  };
  try{
    const [members,clients,terms]=await Promise.all([
      read('tblgWc5VRon5o8Mhk','{member_id}="'+id+'"',['member_id','Membership Tier','Verification Status','Membership Status','Clients']),
      read('tblVv58TCbwh5j1fS','{line_user_id}="'+uid+'"',['line_user_id','Sessions']),
      read('tblNImdF9PKAxhXGi','{line_user_id}="'+uid+'"',['line_user_id','member','client','member_id','capability','entitlement_level','package_code','start_at','access_status','member_lifecycle_status','source'])
    ]);
    const m=single(members),c=single(clients),f=m.fields;
    if(!validId(m.id)||!validId(c.id)||f.member_id!==id||f['Membership Tier']!=='VIP'||
       f['Verification Status']!=='Verified'||!['Active','active'].includes(f['Membership Status'])||
       !one(f.Clients,c.id)||c.fields.line_user_id!==uid)return pending;
    const t=single(terms.filter(({fields:x})=>x.access_status==='active'&&
      [x.capability,x.entitlement_level,x.package_code].some(v=>/^(s?vip|black_?card)$/i.test(v)))).fields;
    if(t.line_user_id!==uid||!one(t.member,m.id)||!one(t.client,c.id)||(t.member_id&&t.member_id!==id)||
       t.capability!=='vip'||t.entitlement_level!=='vip'||(t.package_code&&t.package_code!=='vip')||
       t.source!=='manual'||t.member_lifecycle_status!=='active')return pending;
    const start=bangkok(t.start_at);
    const links=c.fields.Sessions??[];
    if(!Array.isArray(links)||links.length>100||!links.every(validId)||new Set(links).size!==links.length)return pending;
    const rows=links.length?await read('tblC98mKWbzmPuNzX','OR('+links.map(k=>'RECORD_ID()="'+k+'"').join(',')+')',
      ['session_id','Client','member_id','Session Status','job_date','Session Date','import_review_status']):[];
    if(rows.length!==links.length||new Set(rows.map(x=>x.id)).size!==links.length)return pending;
    const jobs=new Map();
    const today=new Date(now+25200000).toISOString().slice(0,10);
    for(const {id:rid,fields:j} of rows){
      if(!links.includes(rid)||!one(j.Client,c.id)||(j.member_id&&j.member_id!==id))return pending;
      if(['Pending','Cancelled','Incomplete','Confirmed'].includes(j['Session Status']))continue;
      if(j['Session Status']!=='Completed')return pending;
      const date=bangkok(j.job_date||j['Session Date']);
      if(date<start)continue;
      if(date>today||!validId(j.session_id)||jobs.has(j.session_id)||
         (j.import_review_status&&!['approved','verified','materialized'].includes(j.import_review_status)))return pending;
      jobs.set(j.session_id,date);
    }
    const payments=jobs.size?await read('tblWGGJJOx5eBvBZJ','OR('+[...jobs.keys()].map(k=>'{session_id}="'+k+'"').join(',')+')',
      ['session_id','Client','Member','payment_stage','Payment Status','Verification Status','Amount','Payment Reference','needs_billing_review']):[];
    const seen=new Set(),paid=new Map();
    for(const {fields:p} of payments){
      if(!jobs.has(p.session_id)||!one(p.Client,c.id)||(p.Member&&!one(p.Member,m.id)))return pending;
      if(['tips','membership'].includes(p.payment_stage)||p['Payment Status']==='Failed')continue;
      const ref=p['Payment Reference']?.trim();
      if(!ref||seen.has(ref)||p.needs_billing_review||p['Verification Status']!=='verified'||
         !['full','final','deposit','extension'].includes(p.payment_stage)||
         !Number.isFinite(p.Amount)||p.Amount<=0)return pending;
      seen.add(ref);
      if(['Paid','Full Payment'].includes(p['Payment Status'])&&['full','final'].includes(p.payment_stage)){
        if(paid.has(p.session_id))return pending;
        paid.set(p.session_id,Math.round(p.Amount*100));
      }else if(p.payment_stage!=='deposit'||!['Paid','Deposit','Partial Payment'].includes(p['Payment Status']))return pending;
    }
    if(paid.size!==jobs.size)return pending;
    const services=[...jobs].map(([jobId,serviceDay])=>({jobId,serviceDay,lineUserId:uid,
      completed:true,verified:true,kind:'service',netSatang:paid.get(jobId)}));
    const term=specialTerm('VIP',uid,{start},{lineUserId:uid,earnedPoints:points,services,historyComplete:true},now);
    if(!term||!term.visibility)return pending;
    return {state:term.state,expiresAt:term.expiresAt,reminderDays:term.reminderDays,
      matchingBonus:term.bonus,matchingScore:term.score,visibility:term.visibility};
  }catch{return pending}
}
