import { resolveMemberEntitlements } from "../../auth-worker/src/member-entitlement-resolver.js";
import {
  fastTrustHasCanonicalClient,
  fastTrustLineFormula,
  fastTrustRenamedName,
  resolveFastTrustAirtableSource,
} from "../../shared/my-mmd-fast-trust-source.mjs";

const AIRTABLE_API = "https://api.airtable.com/v0";
const SESSION_COOKIE = "__Host-mmd_liff_session";
const FAST_TRUST_SOURCE = "line_oa_renamed_name_fast_trust";
const FAST_TRUST_RANK = { vip: 1, svip: 2, black_card: 3 };
const FAST_TRUST_LABEL = { vip: "VIP", svip: "SVIP", black_card: "Black Card" };
const FAST_TRUST_DURATION_YEARS = 2;
const APP_PREFIX = "/api/member/app/";
const DASHBOARD_PATHS = new Set(["/api/member/dashboard", "/api/member/dashboard/"]);
const LIFF_PROFILE_PATHS = new Set(["/member/api/liff/profile", "/member/api/liff/profile/"]);

export function trustedTierFromRenamedName(value) {
  const text = normalizeRenamedName(value);
  if (!text) return null;
  if (/(?:^|[^A-Za-z0-9])black\s*card$/i.test(text)) return "black_card";
  if (/(?:^|[^A-Za-z0-9])svip$/i.test(text)) return "svip";
  if (/(?:^|[^A-Za-z0-9])vip$/i.test(text)) return "vip";
  return null;
}

export function displayNameFromRenamedName(value) {
  const text = normalizeRenamedName(value);
  return text
    .replace(/(?:\s|[-–—|/])*(?:black\s*card|svip|vip)\s*$/i, "")
    .trim()
    .slice(0, 120);
}

function normalizeRenamedName(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\s*[-–—|/]\s*)+$/, "")
    .trim();
}

// OA import rows may repeat. Require one exact LINE/client pair across the
// complete result. The separate member and entitlement checks remain strict.
function uniqueStatusClient(payload, source, lineId) {
  const rows = payload.records;
  if (payload.offset || !rows.length || rows.length >= 20) return null;
  let client = null;
  for (const { fields } of rows) {
    const links = fields?.[source.canonicalClientField];
    if (fields?.[source.lineUserIdField] !== lineId ||
        !Array.isArray(links) || links.length !== 1 ||
        typeof links[0] !== "string" || !/^rec[A-Za-z0-9]{14,24}$/.test(links[0]) ||
        (client !== null && client !== links[0])) return null;
    client = links[0];
  }
  return client;
}

export async function resolveFastTrustEvidenceForLine(env = {}, lineUserId = "") {
  const lineId = canonicalLineId(lineUserId);
  if (!lineId) return { state: "invalid", reason: "invalid_line_identity", knownCanonicalClient: false, fastTrust: null, recordCount: 0 };

  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  const source = resolveFastTrustAirtableSource(env);
  const filterByFormula = fastTrustLineFormula(lineId, source);
  if (!apiKey || !baseId || !source.table || !filterByFormula) {
    return { state: "unavailable", reason: "fast_trust_source_unavailable", knownCanonicalClient: false, fastTrust: null, recordCount: 0 };
  }

  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(source.table)}`);
  url.searchParams.set("filterByFormula", filterByFormula);
  url.searchParams.set("maxRecords", "20");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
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
      console.warn({
        event: "fast_trust_lookup_error",
        component: "member-pages-worker",
        failure_class: `airtable_${response.status || "malformed"}`,
      });
      return { state: "unavailable", reason: `fast_trust_airtable_${response.status || "malformed"}`, knownCanonicalClient: false, fastTrust: null, recordCount: 0 };
    }

    const records = payload.records;
    const knownCanonicalClient = records.some((record) => fastTrustHasCanonicalClient(record, source));
    const candidates = records.flatMap((record) => {
      const renamedName = fastTrustRenamedName(record, source);
      const tier = trustedTierFromRenamedName(renamedName);
      return tier ? [{ tier, renamedName }] : [];
    });
    if (!candidates.length) {
      if (knownCanonicalClient) {
        console.info({
          event: "protected_member_recovery",
          component: "member-pages-worker",
          recovery_reason: "known_canonical_client_history_pending",
        });
      } else {
        console.info({
          event: "guest_negative_lookup_confirmed",
          component: "member-pages-worker",
          canonical_client: false,
          protected_marker: false,
        });
      }
      return {
        state: "resolved",
        reason: knownCanonicalClient ? "known_client_no_protected_marker" : "no_protected_marker",
        knownCanonicalClient,
        fastTrust: null,
        statusClient: uniqueStatusClient(payload, source, lineId),
        recordCount: records.length,
      };
    }

    candidates.sort((a, b) => FAST_TRUST_RANK[b.tier] - FAST_TRUST_RANK[a.tier]);
    const winner = candidates[0];
    return {
      state: "resolved",
      reason: "trusted_line_oa_renamed_name",
      knownCanonicalClient,
      recordCount: records.length,
      fastTrust: {
        tier: winner.tier,
        label: FAST_TRUST_LABEL[winner.tier],
        displayName: displayNameFromRenamedName(winner.renamedName) || null,
        source: FAST_TRUST_SOURCE,
        membershipStart: todayDate(),
        membershipExpiresAt: addYearsDate(todayDate(), FAST_TRUST_DURATION_YEARS),
        historyState: "recovery_pending",
      },
    };
  } catch (error) {
    console.warn({
      event: "fast_trust_lookup_error",
      component: "member-pages-worker",
      failure_class: String(error?.name || "lookup_unavailable").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80),
    });
    return { state: "unavailable", reason: "fast_trust_lookup_unavailable", knownCanonicalClient: false, fastTrust: null, recordCount: 0 };
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveFastTrustForLine(env = {}, lineUserId = "") {
  const evidence = await resolveFastTrustEvidenceForLine(env, lineUserId);
  return evidence.fastTrust || null;
}

export async function applyMyMmdFastTrustResponse(request, response, env = {}) {
  if (!(request instanceof Request) || !(response instanceof Response) || request.method !== "GET" || !response.ok) return response;
  let path = "";
  try { path = new URL(request.url).pathname; } catch { return response; }
  const isDashboard = DASHBOARD_PATHS.has(path);
  const isMemberApp = path.startsWith(APP_PREFIX);
  const isLiffProfile = LIFF_PROFILE_PATHS.has(path);
  if (!isDashboard && !isMemberApp && !isLiffProfile) return response;

  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return response;
  const payload = await response.clone().json().catch(() => null);
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return response;

  const session = await readSessionFromRequestOrResponse(request, response, env);
  if (!session?.lineUserId) return response;

  // Fresh canonical entitlement decisions always outrank recovery evidence, but
  // successful dashboard resolution is still production-acceptance evidence.
  if (response.headers.get("x-mmd-member-display-authority") === "my_mmd_entitlement_resolver_v1") {
    const tier = canonicalAcceptedTier(path, payload);
    if (!tier) return response;
    const acceptance = await recordMyMmdAcceptanceEvidence(env, session.lineUserId, {
      tier,
      source: "my_mmd_entitlement_resolver_v1",
      historyState: "canonical_resolved",
    }, path);
    if (!acceptance?.evidenceId) return response;
    const headers = new Headers(response.headers);
    headers.set("x-mmd-acceptance-evidence", acceptance.evidenceId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const evidence = await resolveFastTrustEvidenceForLine(env, session.lineUserId);
  const unproven = isUnprovenMemberPayload(path, payload);
  if (evidence.state === "unavailable" && unproven) {
    console.info({
      event: "protected_member_recovery",
      component: "member-pages-worker",
      recovery_reason: "fast_trust_source_unavailable",
      route: path,
    });
    return pendingResolutionResponse(response, path, payload, "fast_trust_source_unavailable");
  }
  if (!evidence.fastTrust?.tier) {
    if (evidence.knownCanonicalClient && unproven) {
      if (path === APP_PREFIX + "membership" && request.method === "GET" && response.status === 200 &&
          payload.ok !== false && cookieValue(request, SESSION_COOKIE)) {
        const statusSession = await linkedStatusSessionForResponse(request, response, env, session);
        const day = statusSession
          ? await linkedStatusExpiry(env, statusSession, evidence.statusClient, payload)
          : statusPending("response_session");
        if (day) {
          console.info({ event: "status22_linked_registry_display", outcome: "verified" });
          const headers = new Headers(response.headers);
          headers.delete("content-length");
          headers.set("cache-control", "private, no-store");
          return Response.json({ ...payload, level: "premium", status: "active", lifecycle: "active",
            levelVerified: true, expiresAt: day, renewalDueAt: day, nextAction: null }, { headers });
        }
      } else if (path === APP_PREFIX + "membership") {
        statusPending("response_guard");
      }
      console.info({
        event: "protected_member_recovery",
        component: "member-pages-worker",
        recovery_reason: "known_client_resolution_pending",
        route: path,
      });
      return pendingResolutionResponse(response, path, payload, "known_client_resolution_pending");
    }
    return response;
  }

  const fastTrust = evidence.fastTrust;
  const currentStatus = isDashboard
    ? payload.data?.member?.membership_status?.value
    : (payload.membership?.status || payload.membership_status || payload.status);
  if (["blocked", "suspended", "revoked", "expired", "pending_review", "under_review"].includes(currentStatus)) return response;

  const patched = isDashboard
    ? patchDashboardPayload(payload, fastTrust)
    : isLiffProfile
      ? patchLiffProfilePayload(payload, fastTrust)
      : patchMemberAppPayload(path, payload, fastTrust);
  if (!patched) return response;

  const acceptance = await recordMyMmdAcceptanceEvidence(env, session.lineUserId, fastTrust, path);
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-fast-trust", "true");
  headers.set("x-mmd-fast-trust-lookup", evidence.state);
  headers.set("x-mmd-tier-source", FAST_TRUST_SOURCE);
  headers.set("x-mmd-fast-trust-tier", fastTrust.tier);
  if (acceptance?.evidenceId) headers.set("x-mmd-acceptance-evidence", acceptance.evidenceId);
  return new Response(JSON.stringify(patched), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function recordMyMmdAcceptanceEvidence(env = {}, lineUserId = "", fastTrust = {}, path = "") {
  const store = env.LIFF_IDENTITY_KV;
  const secret = String(env.LIFF_SESSION_SECRET || "");
  const lineId = canonicalLineId(lineUserId);
  if (!store?.put || secret.length < 32 || !lineId) return { ok: false, reason: "evidence_store_unavailable" };
  if (!DASHBOARD_PATHS.has(path) && path !== `${APP_PREFIX}dashboard`) return { ok: false, reason: "not_acceptance_surface" };

  try {
    const fingerprint = (await hmacHex(secret, `my-mmd-acceptance:${lineId}`)).slice(0, 24);
    const tier = asString(fastTrust.tier, 40) || "protected";
    const evidenceId = `mmdacc_${fingerprint}`;
    const record = {
      version: 1,
      evidence_id: evidenceId,
      identity_fingerprint: fingerprint,
      result: "protected_member_resolved",
      tier,
      tier_source: asString(fastTrust.source || fastTrust.tierSource, 80) || FAST_TRUST_SOURCE,
      route: asString(path, 160),
      history_state: asString(fastTrust.historyState, 80) || "recovery_pending",
      recorded_at: new Date().toISOString(),
      contains_raw_line_id: false,
      contains_session_token: false,
    };
    await store.put(`ops:my-mmd:acceptance:${fingerprint}`, JSON.stringify(record), { expirationTtl: 60 * 60 * 24 * 30 });
    console.info({
      event: "my_mmd_acceptance_evidence_recorded",
      component: "member-pages-worker",
      evidence_id: evidenceId,
      tier,
      route: record.route,
    });
    return { ok: true, evidenceId };
  } catch (error) {
    console.warn({
      event: "my_mmd_acceptance_evidence_write_failed",
      component: "member-pages-worker",
      failure_class: String(error?.name || "write_failed").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80),
    });
    return { ok: false, reason: "evidence_write_failed" };
  }
}

function canonicalAcceptedTier(path, payload) {
  if (DASHBOARD_PATHS.has(path)) {
    const member = asObject(asObject(payload.data).member);
    const tier = asObject(member.tier);
    const status = asObject(member.membership_status);
    const tierValue = asString(tier.value, 64);
    const membershipStatus = asString(status.value, 64).toLowerCase();
    if (tier.status === "verified" && status.status === "verified" && tierValue && membershipStatus === "active") return tierValue;
    return "";
  }
  if (path === `${APP_PREFIX}dashboard`) {
    const membership = asObject(payload.membership);
    const tierValue = asString(membership.level, 64);
    const status = asString(membership.status, 64).toLowerCase();
    const access = asString(membership.access, 64).toLowerCase();
    if (membership.levelVerified === true && tierValue && status === "active" && access === "granted") return tierValue;
    return "";
  }
  return "";
}

function isUnprovenMemberPayload(path, payload) {
  if (DASHBOARD_PATHS.has(path)) {
    const member = asObject(asObject(payload.data).member);
    const tier = asObject(member.tier);
    const status = asObject(member.membership_status);
    return tier.status !== "verified" || status.status !== "verified";
  }
  if (LIFF_PROFILE_PATHS.has(path)) {
    const data = asObject(payload.data);
    const tier = asString(data.tier, 64).toLowerCase();
    const status = asString(data.membership_status, 64).toLowerCase();
    return !status || status === "checking" || ["", "guest", "member", "unknown"].includes(tier);
  }
  if (path === `${APP_PREFIX}profile`) {
    const status = asString(payload.membership_status, 64).toLowerCase();
    const match = asString(payload.match_state, 64).toLowerCase();
    return match !== "matched" || !status || status === "checking";
  }
  if (path === `${APP_PREFIX}dashboard`) {
    const membership = asObject(payload.membership);
    const level = asString(membership.level, 64).toLowerCase();
    const lifecycle = asString(payload.lifecycle || membership.lifecycle, 64).toLowerCase();
    const action = asString(asObject(payload.nextAction || membership.nextAction).kind, 64).toLowerCase();
    return ["", "guest", "unknown"].includes(level) || ["", "new", "checking"].includes(lifecycle) || action === "signup";
  }
  if (path === `${APP_PREFIX}membership`) {
    const membership = asObject(payload);
    const level = asString(membership.level, 64).toLowerCase();
    const lifecycle = asString(membership.lifecycle, 64).toLowerCase();
    const action = asString(asObject(membership.nextAction).kind, 64).toLowerCase();
    return ["", "guest", "unknown"].includes(level) || ["", "new", "checking"].includes(lifecycle) || action === "signup";
  }
  return false;
}

function pendingResolutionResponse(response, path, payload, reason) {
  const patched = patchPendingResolution(path, payload, reason);
  if (!patched) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-member-resolution-guard", reason);
  headers.set("x-mmd-fast-trust-lookup", reason === "fast_trust_source_unavailable" ? "unavailable" : "resolved");
  return new Response(JSON.stringify(patched), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function patchPendingResolution(path, payload, reason) {
  const checkingAction = { kind: "checking", label: null, url: null };
  if (DASHBOARD_PATHS.has(path)) {
    const data = asObject(payload.data);
    const member = asObject(data.member);
    const messages = Array.isArray(data.messages)
      ? data.messages.filter((item) => !["member_new", "signup"].includes(asString(asObject(item).code, 64)))
      : [];
    if (!messages.some((item) => asString(asObject(item).code, 64) === "member_checking")) {
      messages.push({ code: "member_checking", text: "กำลังตรวจสอบข้อมูลสมาชิก" });
    }
    return {
      ...payload,
      state: "checking",
      data: {
        ...data,
        dashboard_state: "checking",
        data_status: "checking",
        member: {
          ...member,
          tier: { value: null, status: "checking", source: "member_resolution_guard" },
          membership_status: { value: null, status: "checking", source: "member_resolution_guard" },
        },
        messages,
        resolution_guard: { state: "checking", reason },
      },
    };
  }
  if (LIFF_PROFILE_PATHS.has(path)) {
    const data = asObject(payload.data);
    return {
      ...payload,
      data: {
        ...data,
        membership_status: "checking",
        actual_access: "checking",
        pending_identity: true,
        resolution_guard: { state: "checking", reason },
      },
    };
  }
  if (path === `${APP_PREFIX}profile`) {
    return {
      ...payload,
      match_state: "checking",
      membership_tier: "unknown",
      membership_status: "checking",
      actual_access: "checking",
      resolution: "unresolved",
      resolution_guard: { state: "checking", reason },
    };
  }
  if (path === `${APP_PREFIX}dashboard`) {
    const membership = asObject(payload.membership);
    return {
      ...payload,
      state: "checking",
      membership: {
        ...membership,
        level: "unknown",
        levelVerified: false,
        status: "checking",
        access: "checking",
        lifecycle: "checking",
        displayOnly: false,
        nextAction: checkingAction,
        resolution: "unresolved",
      },
      lifecycle: "checking",
      nextAction: checkingAction,
      legacyDisplay: null,
      resolution_guard: { state: "checking", reason },
    };
  }
  if (path === `${APP_PREFIX}membership`) {
    return {
      ...payload,
      level: "unknown",
      levelVerified: false,
      status: "checking",
      access: "checking",
      lifecycle: "checking",
      displayOnly: false,
      nextAction: checkingAction,
      resolution: "unresolved",
      resolution_guard: { state: "checking", reason },
    };
  }
  return payload;
}

function patchLiffProfilePayload(payload, fastTrust) {
  const data = asObject(payload.data);
  if (!Object.keys(data).length) return payload;
  const customer360 = asObject(data.customer_360);
  const member = asObject(customer360.member);
  const membershipStart = data.membership_start || fastTrust.membershipStart;
  const membershipExpiresAt = data.membership_expires_at || fastTrust.membershipExpiresAt;
  return {
    ...payload,
    data: {
      ...data,
      display_name: asString(data.display_name, 120) || fastTrust.displayName || "สมาชิก MMD",
      tier: fastTrust.label,
      membership_status: "active",
      membership_start: membershipStart,
      membership_expires_at: membershipExpiresAt,
      active_through: data.active_through || membershipExpiresAt,
      tier_source: FAST_TRUST_SOURCE,
      history_recovery_state: fastTrust.historyState,
      customer_360: {
        ...customer360,
        member: {
          ...member,
          display_name: asString(member.display_name, 120) || fastTrust.displayName || "สมาชิก MMD",
          tier: fastTrust.label,
          membership_status: "active",
          membership_start: member.membership_start || membershipStart,
          membership_expires_at: member.membership_expires_at || membershipExpiresAt,
        },
      },
      fastTrust: fastTrustMeta(fastTrust),
    },
  };
}

function patchDashboardPayload(payload, fastTrust) {
  const data = asObject(payload.data);
  if (!Object.keys(data).length) return null;
  const member = asObject(data.member);
  const nextMessages = Array.isArray(data.messages)
    ? data.messages.filter((item) => asObject(item).code !== "member_checking")
    : [];
  if (!nextMessages.some((item) => asObject(item).code === "history_recovery_pending")) {
    nextMessages.push({ code: "history_recovery_pending", text: "กำลังดึงประวัติเดิม" });
  }
  return {
    ...payload,
    state: payload.state === "checking" ? "resolved" : payload.state,
    data: {
      ...data,
      dashboard_state: data.dashboard_state === "checking" ? "partial" : data.dashboard_state,
      data_status: data.data_status === "checking" ? "partial" : data.data_status,
      member: {
        ...member,
        display_name: asString(member.display_name, 120) || fastTrust.displayName || "สมาชิก MMD",
        tier: { value: fastTrust.label, status: "verified", source: FAST_TRUST_SOURCE },
        membership_status: { value: "active", status: "verified", source: FAST_TRUST_SOURCE },
      },
      fast_trust: {
        tier: fastTrust.tier,
        tier_verified: true,
        tier_source: FAST_TRUST_SOURCE,
        history_state: fastTrust.historyState,
        membership_start: fastTrust.membershipStart,
        membership_expires_at: fastTrust.membershipExpiresAt,
      },
      messages: nextMessages,
    },
  };
}

function patchMemberAppPayload(path, payload, fastTrust) {
  if (path === `${APP_PREFIX}profile`) {
    return { ...payload, match_state: "matched", membership_tier: fastTrust.tier, membership_status: "active", active_through: payload.active_through || fastTrust.membershipExpiresAt, member_since: payload.member_since || fastTrust.membershipStart, actual_access: "granted", fastTrust: fastTrustMeta(fastTrust) };
  }
  if (path === `${APP_PREFIX}dashboard`) {
    const membership = patchMembership(asObject(payload.membership), fastTrust);
    return {
      ...payload,
      state: payload.state === "checking" ? "resolved" : payload.state,
      greetingName: asString(payload.greetingName, 120) || fastTrust.displayName || null,
      membership,
      active_through: payload.active_through || fastTrust.membershipExpiresAt,
      member_since: payload.member_since || fastTrust.membershipStart,
      lifecycle: "active",
      nextAction: membership.nextAction,
      legacyDisplay: null,
      fastTrust: fastTrustMeta(fastTrust),
    };
  }
  if (path === `${APP_PREFIX}membership`) {
    return {
      ...patchMembership(asObject(payload), fastTrust),
      fastTrust: fastTrustMeta(fastTrust),
    };
  }
  return payload;
}

function patchMembership(membership, fastTrust) {
  const nextAction = {
    kind: "care_back_wish",
    label: "อวยพร MMD · รับ CARE BACK",
    url: "/promotion/6-years-care-back/wish",
  };
  return {
    ...membership,
    level: fastTrust.tier,
    levelVerified: true,
    status: "active",
    access: "granted",
    lifecycle: "active",
    displayOnly: false,
    displaySource: FAST_TRUST_SOURCE,
    resolution: "resolved",
    memberSince: membership.memberSince || fastTrust.membershipStart,
    expiresAt: membership.expiresAt || fastTrust.membershipExpiresAt,
    activeThrough: membership.activeThrough || membership.active_through || fastTrust.membershipExpiresAt,
    nextAction,
    fastTrust: fastTrustMeta(fastTrust),
  };
}

function fastTrustMeta(fastTrust) {
  return {
    tier: fastTrust.tier,
    tierVerified: true,
    tierSource: FAST_TRUST_SOURCE,
    historyState: fastTrust.historyState,
    membershipStart: fastTrust.membershipStart,
    membershipExpiresAt: fastTrust.membershipExpiresAt,
  };
}

async function readSessionFromRequestOrResponse(request, response, env) {
  const requestToken = cookieValue(request, SESSION_COOKIE);
  const requestSession = await readSessionToken(requestToken, env);
  if (requestSession) return requestSession;
  const responseToken = setCookieValue(response, SESSION_COOKIE);
  return readSessionToken(responseToken, env);
}

async function readSessionToken(token, env) {
  const store = env.LIFF_IDENTITY_KV;
  const secret = String(env.LIFF_SESSION_SECRET || "");
  if (!store?.get || secret.length < 32 || !token) return null;
  try {
    const hash = await hmacHex(secret, `session:${token}`);
    const session = await store.get(`liff:session:${hash}`, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = canonicalLineId(session.line_user_id);
    if (!lineUserId) return null;
    const statusSession = session.liff_intent === "status" && session.member_exists === true &&
      !session.read_grace_only && Number.isFinite(Number(session.expires_at)) &&
      typeof session.member_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(session.member_id) &&
      !/^(CB_QA_|mmd_rec_|mmd-staging-)/i.test(session.member_id) &&
      session.identity_key === await hmacHex(secret, "identity:" + lineUserId)
      ? { memberId: session.member_id, expiresAt: Number(session.expires_at) } : null;
    return { lineUserId, statusSession };
  } catch {
    return null;
  }
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function asString(value, max = 240) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function canonicalLineId(value) {
  const id = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}
function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function todayDate() { return new Date().toISOString().slice(0, 10); }
function addYearsDate(value, years) { const date = new Date(`${String(value || "").slice(0, 10)}T00:00:00.000Z`); if (!Number.isFinite(date.getTime())) return null; date.setUTCFullYear(date.getUTCFullYear() + Number(years || 0)); return date.toISOString().slice(0, 10); }
function cookieValue(request, name) {
  const raw = String(request.headers.get("cookie") || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
function setCookieValue(response, name) {
  const raw = String(response.headers.get("set-cookie") || "");
  const match = raw.match(new RegExp(`(?:^|,\\s*|;\\s*)${name}=([^;,\\s]+)`));
  return match ? match[1] : "";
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

function unsafeRegistryRow(fields) {
  return fields.simulated || fields.is_test || fields.revoked_at || fields.reversed_at ||
    /^(qa|test|simulated)(?:$|[_:-])/i.test(String(fields.source_ref || "")) ||
    [fields.status, fields.member_status, fields.membership_status, fields.member_lifecycle_status,
      fields.access_status].some(value => /^(blocked|suspended|revoked|cancelled|refunded|expired|pending|reversed)$/i.test(String(value || "").trim()));
}

// Status22 presentation only. No QA subject mapping, session writes or grants.
function statusPending(stage) {
  // Fixed labels only. Never log request, session or registry values.
  console.info({ event: "status22_linked_registry_pending", stage });
  return null;
}

// Dashboard GET rotates its authenticated LIFF session before returning membership.
// When it issues a cookie, use only that committed session for registry display.
// Never use an old session to override a failed rotation or a different identity.
async function linkedStatusSessionForResponse(request, response, env, original) {
  if (!response.headers.has("set-cookie")) return original;
  if (response.headers.get("x-mmd-member-app-api") !== "v1") return null;
  const raw = response.headers.get("set-cookie") || "";
  const match = raw.match(/^__Host-mmd_liff_session=([a-f0-9]{64}); HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=[1-9][0-9]*$/);
  if (!match || match[1] === cookieValue(request, SESSION_COOKIE)) return null;
  const rotated = await readSessionToken(match[1], env);
  if (!rotated?.statusSession || rotated.lineUserId !== original.lineUserId ||
      (original.statusSession && original.statusSession.memberId !== rotated.statusSession.memberId)) return null;
  return rotated;
}

async function linkedStatusExpiry(env, session, client, payload) {
  const s = session.statusSession;
  if (!s) return statusPending("session");
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(client || "")) return statusPending("oa_links");
  if (payload.identity_recovery?.state !== "linked") return statusPending("identity_state");
  if (!["unknown", "checking", "guest"].includes(payload.level) ||
      payload.levelVerified !== false || payload.status !== "checking" ||
      payload.lifecycle !== "checking" ||
      payload.displayOnly || payload.expiresAt || payload.renewalDueAt ||
      !["checking", undefined].includes(payload.access)) return statusPending("dashboard_shape");

  const signal = AbortSignal.timeout(3500);
  async function unique(table, formula) {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    url.searchParams.set("filterByFormula", formula);
    url.searchParams.set("maxRecords", "2");
    const req = new Request(url, { signal, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}` } });
    const res = await (env.AIRTABLE_HTTP ? env.AIRTABLE_HTTP.fetch(req) : fetch(req));
    if (!res.ok) return null;
    const body = await res.json();
    return !body.offset && Array.isArray(body.records) && body.records.length === 1 ? body.records[0] : null;
  }
  try {
    const row = await unique(env.AIRTABLE_TABLE_MEMBERS_ID || env.AIRTABLE_TABLE_MEMBERS || "Members",
      `{line_id}="${session.lineUserId}"`);
    const f = row?.fields;
    const ids = f?.["MMD — Member Entitlements"];
    if (!f || unsafeRegistryRow(f) || !/^rec[A-Za-z0-9]{14,24}$/.test(row.id) || f.line_id !== session.lineUserId ||
        f.member_id !== s.memberId || f["Verification Status"] !== "Verified" ||
        f["Membership Status"] !== "Active" || f["Membership Tier"] !== "Premium" ||
        !Array.isArray(ids) || ids.length !== 1 || !/^rec[A-Za-z0-9]{14,24}$/.test(ids[0])) return statusPending("member_record");
    const term = await unique(env.AIRTABLE_TABLE_ENTITLEMENTS_ID || env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID ||
      env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || "MMD — Member Entitlements", `RECORD_ID()="${ids[0]}"`);
    const t = term?.fields;
    const sole = (links, id) => Array.isArray(links) && links.length === 1 && links[0] === id;
    if (!t || unsafeRegistryRow(t) || term.id !== ids[0] || !sole(t.member, row.id) || !sole(t.client, client) ||
        t.member_id !== s.memberId || t.line_user_id !== session.lineUserId ||
        t.capability !== "private_premium" || t.package_code !== "premium" ||
        t.member_lifecycle_status !== "active" || t.access_status !== "active") return statusPending("entitlement_record");
    const snapshot = resolveMemberEntitlements([term]);
    if (snapshot.member_blocked || !snapshot.capability_state.active.includes("private_premium")) return statusPending("capability");
    const now = Date.now();
    if (!(Date.parse(t.start_at) <= now && now < Date.parse(t.expire_at) && now < s.expiresAt)) return statusPending("validity_window");
    const day = new Date(Date.parse(t.expire_at) + 7 * 3600000).toISOString().slice(0, 10);
    return day === f["Membership Expiry"] ? day : statusPending("expiry_mismatch");
  } catch {
    return statusPending("lookup_error");
  }
}
