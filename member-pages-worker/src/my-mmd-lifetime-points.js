import { readMemberAppSession } from "./member-app-api.js";
import { readMemberHistoryRecoveryStatus } from "./member-history-recovery.js";
import {
  guardPointsDisplaySources,
  pendingPointsForDisplay,
  paymentRefsForPoints,
  sessionIdsForHistoricalPoints,
  isHistoricalPointsRecord,
} from "./points-display-source-guard.js";
import { matchingVisibility } from "./member-matching-visibility.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const MEMBERS_TABLE = "tblgWc5VRon5o8Mhk";
const POINTS_LEDGER_TABLE = "tbl5dfnwjUFMLbnWL";
const MAX_RECORDS = 2000;
const TIMEOUT_MS = 8000;
const POLICY = "mmd_points_expiring_lots_365d";
const POINTS_TTL_MS = 365 * 24 * 60 * 60 * 1000;

const ELIGIBLE_PATHS = new Set([
  "/api/member/app/points",
  "/api/member/app/points/",
  "/api/member/app/dashboard",
  "/api/member/app/dashboard/",
  "/api/member/app/profile",
  "/api/member/app/profile/",
  "/api/member/dashboard",
  "/api/member/dashboard/",
  "/member/api/liff/profile",
  "/member/api/liff/profile/",
]);

export function isMyMmdLifetimePointsPath(requestOrUrl) {
  let url;
  try {
    url = requestOrUrl instanceof URL
      ? requestOrUrl
      : new URL(requestOrUrl instanceof Request ? requestOrUrl.url : String(requestOrUrl));
  } catch {
    return false;
  }
  return ELIGIBLE_PATHS.has(url.pathname);
}

// Match the Payments writer's base_phase1 chain, including zero-point lots.
// Read only after the payment, session, member and owner checks. Never rebuild
// the carry from available points, which can expire or be redeemed.
function verifiedCarry(records, verified) {
  const base = row => normalizeToken(row.fields?.points_bucket?.name ?? row.fields?.points_bucket) === "base_phase1";
  const rows = verified.filter(base);
  if (!rows.length || records.filter(base).length !== rows.length) return null;
  const chain = rows.map(({fields: f}) => ({
    at: Date.parse(f.posted_at), prior: Number(f.prior_remainder_thb),
    after: Number(f.remainder_after_thb), policy: f.rate_policy,
  })).sort((a, b) => a.at - b.at);
  let last = -Infinity, carry = 0;
  for (const row of chain) {
    if (row.policy !== "phase1_100_thb_1_pt_remainder" ||
        !Number.isFinite(row.at) || row.at <= last || row.at > Date.now() ||
        row.prior !== carry || !Number.isSafeInteger(row.after) ||
        row.after < 0 || row.after >= 100) return null;
    last = row.at;
    carry = row.after;
  }
  return carry;
}

export async function prepareMyMmdLifetimePointsContext(request, env = {}) {
  if (!(request instanceof Request) || request.method !== "GET" || !isMyMmdLifetimePointsPath(request)) return null;
  try {
    const session = await readMemberAppSession(request, env);
    return await readMyMmdVerifiedPointsContext(env, session && { ...session, strictIdentity: true });
  } catch { return { state: "checking", pointsRecoveryPending: true }; }
}

// Server-internal only. Resolve the owner before reading either ledger.
// History may be shown during review, but balances always require reconciliation.
export async function resolveActivityOwner(env, session, allowPendingHistory = false) {
  const unavailable = { state: "checking", recoveryState: "review_required", pointsRecoveryPending: true };
  if (session?.memberExists === false || session?.readGraceOnly === true) return unavailable;
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID || !session?.memberId || !/^U[0-9a-f]{32}$/i.test(session?.lineUserId || "")) return unavailable;
  // Allow a validated preload on a cache miss without writing during a status read.
  const store = env.LIFF_IDENTITY_KV;
  const readOnly = { ...env, LIFF_IDENTITY_KV: store?.get ? { get: store.get.bind(store) } : null };
  const recoveryStatus = await readMemberHistoryRecoveryStatus(readOnly, session.lineUserId, {
    readPreloadOnMiss: session.strictIdentity === true, memberId: session.memberId,
  });
  const recoveryState = normalizeToken(recoveryStatus?.state);
  const pending = recoveryState !== "reconciled" && recoveryState !== "blocked";
  if (pending && !allowPendingHistory) {
    return { state: "checking", recoveryState, pointsRecoveryPending: true };
  }
  if (recoveryState === "blocked") {
    return { state: "blocked", recoveryState, pointsRecoveryPending: false };
  }

  const member = await resolveMember(env, session.memberId, session.lineUserId);
  if (!member) return unavailable;
  const clients = await airtableList(env, env.AIRTABLE_TABLE_CLIENTS || "tblVv58TCbwh5j1fS", {
    filterByFormula: `{line_user_id}=${formulaString(session.lineUserId)}`, maxRecords: 3,
  });
  if (clients.length !== 1 || clean(clients[0]?.fields?.line_user_id) !== session.lineUserId) {
    return { ...unavailable, reason: clients.length > 1 ? "canonical_client_ambiguous" : "canonical_client_unresolved" };
  }
  const clientId = clean(clients[0]?.id);
  if (!/^rec[A-Za-z0-9]+$/.test(clientId) || member.clientIds.length !== 1 || member.clientIds[0] !== clientId) {
    return { ...unavailable, reason: "member_client_mismatch" };
  }
  return { state: "linked", clientId, member, pending, recoveryState };
}

// Internal callers must supply identity from the canonical resolver, never a
// browser/query identity. Historical posted awards use their existing writer
// contract; new payment-backed awards still require verified payment truth.
export async function readMyMmdVerifiedPointsContext(env = {}, session = {}, onVerifiedOwner) {
  const unavailable = { state: "checking", recoveryState: "review_required", pointsRecoveryPending: true };
  try {
    const owner = await resolveActivityOwner(env, session, Boolean(onVerifiedOwner));
    if (owner.reason === "canonical_client_ambiguous") return { ...unavailable, reason: "canonical_client_unresolved" };
    if (owner.state !== "linked") return owner;
    const { member, clientId, pending, recoveryState } = owner;
    const formula = pointsFormula(member.memberId);
    if (!formula) return unavailable;
    // Keep the verified client identifier internal.
    if (onVerifiedOwner) onVerifiedOwner(clientId, pending, member);
    if (pending) return { state: "checking", recoveryState, pointsRecoveryPending: true };
    const records = await airtableList(env, env.AIRTABLE_TABLE_POINTS_LEDGER || POINTS_LEDGER_TABLE, {
      filterByFormula: formula,
      maxRecords: MAX_RECORDS,
    });
    if (records.some(row => typeof row?.fields?.member_id !== "string" || clean(row.fields.member_id) !== member.memberId || !matchesMemberEvidence(row.fields, member))) {
      return { ...unavailable, reason: "ledger_owner_mismatch" };
    }
    const refs = paymentRefsForPoints(records);
    const payments = [];
    // Bound each formula and fail closed rather than falling back to profile
    // points if canonical Payments cannot be read completely.
    for (let offset = 0; offset < refs.length; offset += 40) {
      const clauses = refs.slice(offset, offset + 40).map(ref => `{Payment Reference}=${formulaString(ref)}`);
      payments.push(...await airtableList(env, env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ", {
        filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`, maxRecords: MAX_RECORDS,
      }));
    }
    if (payments.some(row => !matchesMemberEvidence(row.fields, member))) return unavailable;
    const sessionIds = sessionIdsForHistoricalPoints(records);
    const sessions = [];
    for (let offset = 0; offset < sessionIds.length; offset += 40) {
      const clauses = sessionIds.slice(offset, offset + 40).map(id => `{session_id}=${formulaString(id)}`);
      sessions.push(...await airtableList(env, env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX", {
        filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`, maxRecords: MAX_RECORDS,
      }));
    }
    if (sessions.some(row => !matchesMemberEvidence(row.fields, member))) return unavailable;
    const guarded = guardPointsDisplaySources(records, payments, { clientId, sessions });
    if (guarded.state !== "verified") return {
      ...unavailable, sourceReviewRequired: true, historicalPoints: guarded.historicalPoints,
    };
    // Discounts require explicit canonical service classification as well as
    // the payment/amount/session guard. Missing category is owner review.
    const spendRows = guarded.verifiedRecords.filter(row => Number(row?.fields?.points) > 0);
    const serviceSpendVerified = spendRows.every(row => {
      // Historical Points acceptance must not certify current payment truth
      // or newly unlock spend-based discounts/entitlements.
      if (isHistoricalPointsRecord(row)) return false;
      const matches = payments.filter(p => p?.fields?.["Payment Reference"] === row?.fields?.payment_ref);
      return matches.length === 1 && row?.fields?.session_id && ["service", "service_payment"].includes(normalizeToken(matches[0].fields.payment_kind || matches[0].fields.payment_type));
    });
    const cutoff = Date.now() - POINTS_TTL_MS;
    const serviceSpend365Thb = serviceSpendVerified ? spendRows.reduce((sum, row) => {
      const f = row.fields;
      return Date.parse(f.posted_at || f.created_at || row.createdTime) >= cutoff ? sum + Number(f.eligible_amount_thb ?? f.amount_thb) : sum;
    }, 0) : null;
    return {
      ...summarizeLifetimePoints(guarded.verifiedRecords),
      carryThb: verifiedCarry(records, guarded.verifiedRecords),
      pendingBalance: pendingPointsForDisplay(records, payments, clientId),
      historicalPoints: guarded.historicalPoints,
      sourceVerified: true,
      serviceSpendVerified,
      serviceSpend365Thb,
      recoveryState,
      pointsRecoveryPending: false,
    };
  } catch (error) {
    console.warn({ event: "my_mmd_lifetime_points_lookup_failed", failure_class: safeFailure(error) });
    return unavailable;
  }
}

export async function applyMyMmdLifetimePointsResponse(request, response, context) {
  if (!(response instanceof Response) || !response.ok || !isMyMmdLifetimePointsPath(request)) return response;
  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return response;
  const payload = await response.clone().json().catch(() => null);
  if (!payload || typeof payload !== "object") return response;
  const path = new URL(request.url).pathname;
  const safeContext = context?.sourceVerified === true || context?.pointsRecoveryPending || context?.state === "blocked"
    ? context : { state: "checking", recoveryState: "review_required", pointsRecoveryPending: true };
  const patched = patchLifetimePointsPayload(path, payload, safeContext);
  if (JSON.stringify(patched) === JSON.stringify(payload)) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-points-policy", POLICY);
  return new Response(JSON.stringify(patched), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function summarizeLifetimePoints(records = [], now = new Date()) {
  const seen = new Set();
  let earnedTotal = 0;
  let redeemedTotal = 0;
  let recordsCount = 0;
  const lots = [];

  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || {};
    const status = normalizeToken(fields.transaction_status || fields.status);
    if (!["posted", "completed", "verified"].includes(status)) continue;
    if (fields.reversed_at || status === "reversed") continue;
    const dedupeKey = clean(fields.idempotency_key || fields.logical_source_id || fields.transaction_id || fields.source_event_id || fields.service_event_id || fields.session_id || record?.id);
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    const points = pointsValue(fields);
    if (points === null) continue;
    recordsCount += 1;
    if (points > 0) {
      earnedTotal += points;
      const enteredAt = parseDate(fields.posted_at || fields.created_at || record?.createdTime) || now;
      const expiresAt = parseDate(fields.expires_at) || new Date(enteredAt.getTime() + POINTS_TTL_MS);
      lots.push({ points, remaining: points, enteredAt, expiresAt });
    } else if (points < 0) {
      redeemedTotal += Math.abs(points);
      consumeLots(lots, Math.abs(points), parseDate(fields.posted_at || fields.created_at || record?.createdTime) || now);
    }
  }

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const activeLots = lots.filter((lot) => lot.expiresAt.getTime() > nowMs && lot.remaining > 0);
  const expiredLots = lots.filter((lot) => lot.expiresAt.getTime() <= nowMs && lot.remaining > 0);
  const available = activeLots.reduce((sum, lot) => sum + lot.remaining, 0);
  const nearest = activeLots.sort((a, b) => a.expiresAt - b.expiresAt)[0]?.expiresAt || null;
  const horizon = nowMs + 30 * 24 * 60 * 60 * 1000;

  return {
    state: "resolved",
    confirmedBalance: Math.max(0, Math.trunc(available)),
    earnedTotal: Math.max(0, Math.trunc(earnedTotal)),
    redeemedTotal: Math.max(0, Math.trunc(redeemedTotal)),
    recordsCount,
    currencyLabel: "MMD Points",
    pointsExpire: true,
    expiryPolicy: "lot_365d_from_entry",
    nearestExpiry: nearest ? nearest.toISOString() : null,
    expiringPoints: activeLots.filter((lot) => lot.expiresAt.getTime() <= horizon).reduce((sum, lot) => sum + lot.remaining, 0),
    expiredPoints: expiredLots.reduce((sum, lot) => sum + lot.remaining, 0),
    policy: POLICY,
  };
}

export function patchLifetimePointsPayload(path, payload, summary) {
  if (summary?.pointsRecoveryPending === true || ["checking", "in_progress", "review_required"].includes(normalizeToken(summary?.recoveryState))) {
    return patchPendingLifetimePointsPayload(path, payload);
  }
  if (normalizeToken(summary?.recoveryState) === "blocked" || summary?.state === "blocked") {
    return patchBlockedLifetimePointsPayload(path, patchPendingLifetimePointsPayload(path, payload));
  }

  const safeSummary = {
    confirmedBalance: summary.confirmedBalance,
    pendingBalance: summary.pendingBalance ?? null,
    carryThb: summary.sourceVerified === true && Number.isSafeInteger(summary.carryThb) &&
      summary.carryThb >= 0 && summary.carryThb < 100 ? summary.carryThb : null,
    expiredBalance: summary.expiredPoints ?? null,
    expiredPoints: summary.expiredPoints ?? null,
    earnedTotal: summary.earnedTotal,
    redeemedTotal: summary.redeemedTotal,
    currencyLabel: "MMD Points",
    recordsCount: summary.recordsCount,
    pointsExpire: true,
    expiryPolicy: "lot_365d_from_entry",
    nearestExpiry: summary.nearestExpiry || null,
    expiringPoints: nonNegativeInt(summary.expiringPoints),
    lifetimeServiceSpendThb: money(summary.lifetimeServiceSpendThb),
    serviceSpend365dThb: money(summary.serviceSpend365dThb),
    completedServiceCount: nonNegativeInt(summary.completedServiceCount),
  };

  if (/^\/api\/member\/app\/points\/?$/.test(path)) {
    const current = isObject(payload.summary) ? payload.summary : {};
    return {
      ...payload,
      state: "resolved",
      summary: { ...current, ...safeSummary },
      pointsPolicy: { expires: true, mode: "expiring_lots", ttlDays: 365 },
    };
  }

  if (/^\/api\/member\/app\/dashboard\/?$/.test(path)) {
    const current = isObject(payload.points) ? payload.points : {};
    return {
      ...payload,
      points: { ...current, ...safeSummary },
      pointsRecoveryPending: false,
      // Visibility follows the same confirmed balance the member sees.
      matching: matchingVisibility(safeSummary.confirmedBalance, payload.membership),
      pointsPolicy: { expires: true, mode: "expiring_lots", ttlDays: 365 },
    };
  }

  if (/^\/api\/member\/app\/profile\/?$/.test(path)) {
    return {
      ...payload,
      points_confirmed: summary.confirmedBalance,
      points_records_count: summary.recordsCount,
      lifetime_service_spend_thb: money(summary.lifetimeServiceSpendThb),
      service_spend_365d_thb: money(summary.serviceSpend365dThb),
      completed_service_count: nonNegativeInt(summary.completedServiceCount),
      points_expire: true,
      points_policy: "lot_365d_from_entry",
    };
  }

  if (/^\/api\/member\/dashboard\/?$/.test(path)) {
    const data = isObject(payload.data) ? payload.data : {};
    const points = isObject(data.points) ? data.points : {};
    return {
      ...payload,
      data: {
        ...data,
        points: {
          ...points,
          status: "verified",
          value: summary.confirmedBalance,
          active_points: summary.confirmedBalance,
          records_count: summary.recordsCount,
          expiring_points: nonNegativeInt(summary.expiringPoints),
          nearest_expiry: summary.nearestExpiry || null,
          expiry_policy: "lot_365d_from_entry",
          lifetime_service_spend_thb: money(summary.lifetimeServiceSpendThb),
          service_spend_365d_thb: money(summary.serviceSpend365dThb),
          completed_service_count: nonNegativeInt(summary.completedServiceCount),
        },
      },
    };
  }

  if (/^\/member\/api\/liff\/profile\/?$/.test(path)) {
    const data = isObject(payload.data) ? payload.data : {};
    const customer360 = isObject(data.customer_360) ? data.customer_360 : {};
    const points = isObject(customer360.points) ? customer360.points : {};
    return {
      ...payload,
      data: {
        ...data,
        points: summary.confirmedBalance,
        points_records_count: summary.recordsCount,
        lifetime_service_spend_thb: money(summary.lifetimeServiceSpendThb),
        service_spend_365d_thb: money(summary.serviceSpend365dThb),
        completed_service_count: nonNegativeInt(summary.completedServiceCount),
        points_expire: true,
        points_policy: "lot_365d_from_entry",
        customer_360: {
          ...customer360,
          points: {
            ...points,
            status: "verified",
            active_points: summary.confirmedBalance,
            records_count: summary.recordsCount,
            expiring_points: nonNegativeInt(summary.expiringPoints),
            nearest_expiry: summary.nearestExpiry || null,
            expiry_policy: "lot_365d_from_entry",
            lifetime_service_spend_thb: money(summary.lifetimeServiceSpendThb),
            service_spend_365d_thb: money(summary.serviceSpend365dThb),
            completed_service_count: nonNegativeInt(summary.completedServiceCount),
          },
        },
      },
    };
  }

  return payload;
}

function patchPendingLifetimePointsPayload(path, payload) {
  if (/^\/api\/member\/app\/points\/?$/.test(path)) {
    return {
      ...payload,
      state: "checking",
      summary: {
        ...(isObject(payload.summary) ? payload.summary : {}),
        confirmedBalance: null,
        carryThb: null,
        pendingBalance: null,
        expiredBalance: null,
        expiredPoints: null,
        earnedTotal: null,
        redeemedTotal: null,
      },
      pointsRecoveryPending: true,
    };
  }
  if (/^\/api\/member\/app\/dashboard\/?$/.test(path)) {
    return {
      ...payload,
      points: {
        ...(isObject(payload.points) ? payload.points : {}),
        confirmedBalance: null,
        carryThb: null,
        pendingBalance: null,
        expiredBalance: null,
        expiredPoints: null,
        earnedTotal: null,
        redeemedTotal: null,
      },
      pointsRecoveryPending: true,
      matching: null,
    };
  }
  if (/^\/api\/member\/app\/profile\/?$/.test(path)) {
    return { ...payload, points_confirmed: null, points_records_count: null, points_recovery_pending: true };
  }
  if (/^\/api\/member\/dashboard\/?$/.test(path)) {
    const data = isObject(payload.data) ? payload.data : {};
    return {
      ...payload,
      data: {
        ...data,
        points: {
          ...(isObject(data.points) ? data.points : {}),
          status: "checking",
          value: null,
          active_points: null,
        },
      },
    };
  }
  if (/^\/member\/api\/liff\/profile\/?$/.test(path)) {
    const data = isObject(payload.data) ? payload.data : {};
    const customer360 = isObject(data.customer_360) ? data.customer_360 : {};
    return {
      ...payload,
      data: {
        ...data,
        points: null,
        points_records_count: null,
        points_recovery_pending: true,
        customer_360: {
          ...customer360,
          points: {
            ...(isObject(customer360.points) ? customer360.points : {}),
            status: "checking",
            active_points: null,
          },
        },
      },
    };
  }
  return payload;
}

function patchBlockedLifetimePointsPayload(path, payload) {
  if (/^\/api\/member\/app\/dashboard\/?$/.test(path)) {
    return {
      ...payload,
      points: {
        ...(isObject(payload.points) ? payload.points : {}),
        confirmedBalance: null,
        carryThb: null,
        pendingBalance: null,
        expiredBalance: null,
        expiredPoints: null,
        earnedTotal: null,
        redeemedTotal: null,
      },
      pointsRecoveryPending: false,
      pointsRecoveryState: "blocked",
    };
  }
  if (/^\/api\/member\/app\/points\/?$/.test(path)) {
    return {
      ...payload,
      state: "checking",
      summary: {
        ...(isObject(payload.summary) ? payload.summary : {}),
        confirmedBalance: null,
        carryThb: null,
        pendingBalance: null,
        expiredBalance: null,
        expiredPoints: null,
        earnedTotal: null,
        redeemedTotal: null,
      },
      pointsRecoveryPending: false,
      pointsRecoveryState: "blocked",
    };
  }
  return payload;
}

async function resolveMember(env, memberId, lineUserId) {
  const rows = await airtableList(env, env.AIRTABLE_TABLE_MEMBERS || MEMBERS_TABLE, {
    filterByFormula: `{member_id}=${formulaString(memberId)}`,
    maxRecords: 2,
  });
  if (rows.length !== 1) return null;
  const fields = rows[0].fields || {};
  const canonicalMemberId = typeof fields.member_id === "string" ? clean(fields.member_id) : "";
  if (!canonicalMemberId || canonicalMemberId !== memberId) return null;
  // A populated LINE identity must agree with the authenticated owner.
  if (fields.line_id != null && (typeof fields.line_id !== "string" || clean(fields.line_id) !== lineUserId)) return null;
  return {
    memberId: canonicalMemberId, recordId: rows[0].id, lineUserId,
    clientIds: Array.isArray(fields.Clients) ? fields.Clients.map(value => clean(value?.id || value)) : [],
  };
}

// Airtable's Member link contains record IDs, not business member IDs.
// Optional legacy fields can be absent, but must not contradict the session.
export function matchesMemberEvidence(fields, member) {
  if (!fields || !member?.memberId || !member.lineUserId) return false;
  for (const [key, expected] of [["member_id", member.memberId], ["line_user_id", member.lineUserId]]) {
    const value = fields[key];
    if (value != null && (typeof value !== "string" || clean(value) !== expected)) return false;
  }
  if (fields.Member == null) return true;
  return /^rec[A-Za-z0-9]{14}$/.test(member.recordId || "") &&
    Array.isArray(fields.Member) && fields.Member.length === 1 && fields.Member[0] === member.recordId;
}

function pointsFormula(memberId) {
  return memberId ? `{member_id}=${formulaString(memberId)}` : "";
}

async function airtableList(env, table, { filterByFormula = "", maxRecords = MAX_RECORDS } = {}) {
  const records = [];
  let offset = "";
  do {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    if (filterByFormula) url.searchParams.set("filterByFormula", filterByFormula);
    url.searchParams.set("pageSize", String(Math.min(100, Math.max(1, maxRecords - records.length))));
    if (offset) url.searchParams.set("offset", offset);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const request = new Request(url.toString(), {
        headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" },
        signal: controller.signal,
      });
      const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || !Array.isArray(payload.records)) throw new Error(`airtable_${response.status || "malformed"}`);
      records.push(...payload.records.slice(0, maxRecords - records.length));
      offset = clean(payload.offset);
    } finally {
      clearTimeout(timeout);
    }
  } while (offset && records.length < maxRecords);
  if (offset) throw new Error("points_source_read_incomplete");
  return records;
}

function pointsValue(fields = {}) {
  const explicit = Number(fields.points);
  if (Number.isFinite(explicit)) return Math.trunc(explicit);
  const amount = Number(fields.eligible_amount_thb ?? fields.amount_thb);
  return Number.isFinite(amount) ? Math.floor(amount / 100) : null;
}

function consumeLots(lots, amount, at) {
  let remaining = Math.max(0, Math.trunc(amount));
  const eligible = lots
    .filter((lot) => lot.remaining > 0 && lot.expiresAt.getTime() >= at.getTime())
    .sort((a, b) => a.expiresAt - b.expiresAt);
  for (const lot of eligible) {
    if (!remaining) break;
    const used = Math.min(lot.remaining, remaining);
    lot.remaining -= used;
    remaining -= used;
  }
}

function parseDate(value) {
  const parsed = value instanceof Date ? value : new Date(value || "");
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function formulaString(value) {
  return `'${clean(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function normalizeToken(value) {
  return clean(value).toLowerCase().replace(/[\s-]+/g, "_");
}

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function nonNegativeInt(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}

function money(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function safeFailure(error) {
  return clean(error?.code || error?.message || "unavailable").replace(/[^A-Za-z0-9_:-]/g, "_").slice(0, 80) || "unavailable";
}
