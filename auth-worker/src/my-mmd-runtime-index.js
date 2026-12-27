import runtime from "./runtime-index.js";
import { applyEntitlementTier } from "./entitlement-display.js";
import { resolveMemberEntitlements } from "./member-entitlement-resolver.js";
import { buildFastTrustEntitlement } from "./my-mmd-fast-trust-entitlement.js";
import { planDownstreamAccess } from "./member-downstream-access-reconciler.js";
import { lifecycleMode, readLifecycleSubject, readRenewalGuard, reconcileGuardedLifecycle, runLifecycleReconciliation } from "./member-lifecycle-reconciliation.js";
import { buildReconciliationAuditPreview, writeReconciliationAudit } from "./member-reconciliation-audit.js";
import { handleOperatorPaymentEvent, OPERATOR_PAYMENT_EVENT_PATH } from "./operator-payment-event.js";

const AUTH_ME_PATH = "/v1/auth/me";
const MEMBER_PROFILE_PATH = "/__internal/member-profile/read";
const ACCESS_RECONCILE_PATH = "/__internal/member-access/reconcile";
const LEGACY_DRIVE_BOOTSTRAP_PATH = "/__internal/member-drive/bootstrap";
const ENTITLEMENT_TABLE = "MMD — Member Entitlements";
const FAST_TRUST_SOURCE = "line_oa_renamed_name_fast_trust";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === OPERATOR_PAYMENT_EVENT_PATH) {
      if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
      return handleOperatorPaymentEvent(request, env);
    }
    if (request.method === "POST" && url.pathname === LEGACY_DRIVE_BOOTSTRAP_PATH && String(env.DRIVE_LEGACY_BOOTSTRAP_ENABLED || "").toLowerCase() !== "true") {
      return json({ ok: false, error: "legacy_drive_source_disabled", authority: "my_mmd_entitlement_resolver_v1" }, 410);
    }
    if (request.method === "POST" && url.pathname === ACCESS_RECONCILE_PATH) return handleAccessReconcile(request, env);

    const shouldEnrich = request.method === "GET" && url.pathname === AUTH_ME_PATH
      || request.method === "POST" && url.pathname === MEMBER_PROFILE_PATH;
    if (!shouldEnrich) return runtime.fetch(request, env, ctx);

    const identityRequest = request.clone();
    const response = await runtime.fetch(request, env, ctx);
    if (!response.ok) return response;
    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) return response;
    const payload = await response.clone().json().catch(() => null);
    if (!payload || typeof payload !== "object") return response;

    const identity = await resolveIdentity(url.pathname, identityRequest, payload);
    const entitlementSnapshot = await readEntitlementSnapshot(env, identity);
    if (url.pathname === AUTH_ME_PATH && payload.profile && typeof payload.profile === "object") payload.profile.entitlement_snapshot = entitlementSnapshot;
    if (url.pathname === MEMBER_PROFILE_PATH && payload.data && typeof payload.data === "object") {
      payload.data.entitlement_snapshot = entitlementSnapshot;
      if (payload.data.profile && typeof payload.data.profile === "object") {
        payload.data.profile.entitlement_snapshot = entitlementSnapshot;
        applyEntitlementTier(env, payload.data.profile, entitlementSnapshot);
      }
    }
    const headers = new Headers(response.headers);
    headers.set("content-type", "application/json; charset=utf-8");
    headers.set("cache-control", "no-store");
    return new Response(JSON.stringify(payload), { status: response.status, headers });
  },

  async scheduled(controller, env, ctx) {
    const scheduledAt = Number(controller?.scheduledTime || Date.now());
    const sourceRef = `lifecycle:${new Date(scheduledAt).toISOString()}`;
    // The same scheduled job is the authority reader; existing Telegram
    // transport/room bot performs downstream work. HYPE never owns the ledger.
    const scheduledMode = env.LIFECYCLE_HYPE_MEMBERSHIP_REGRANT_ENABLED === "true" ? "grant_only"
      : env.LIFECYCLE_RECONCILIATION_APPLY_ENABLED === "true" ? "apply" : "dry_run";
    const job = runLifecycleReconciliation(env, {
      now: scheduledAt,
      mode: scheduledMode,
      inspectMember: (identity) => reconcileLifecycleMember(env, identity, { source_ref: sourceRef, actor: "lifecycle_cron", mode: "dry_run" }),
      recordReview: (_identity, snapshot, reason, recordIds) => writeReconciliationAudit(env, { snapshot, actor: "lifecycle_cron", source_ref: sourceRef + ":review:" + recordIds.slice(0, 10).map(id => id.replace(/[^a-zA-Z0-9_:-]/g, "")).join(","), reason, error_code: reason, ok: false }),
      reconcileMember: (identity) => reconcileLifecycleMember(env, identity, { source_ref: sourceRef, actor: "lifecycle_cron", mode: scheduledMode }),
    }).then(async (summary) => {
      console.log({
        event: "my_mmd_lifecycle_reconciliation_complete",
        authority: summary.authority,
        evaluated_at: summary.evaluated_at,
        total_members: summary.total_members,
        mode: summary.mode,
        previewed: summary.previewed,
        review_required: summary.review_required,
        reconciled: summary.reconciled,
        failed: summary.failed,
        skipped: summary.skipped,
      });
      if (summary.mode === "grant_only" && env.LIFECYCLE_HYPE_ALERT_ENABLED === "true" &&
          !summary.disabled && shouldSendHypeMembershipDigest(scheduledAt)) {
        await notifyLifecycleReview(env, summary, sourceRef).catch(() => console.error({ event: "my_mmd_lifecycle_alert_failed" }));
      }
      if (summary.mode === "apply" && env.LIFECYCLE_HYPE_ALERT_ENABLED === "true" && (summary.failed || summary.review_required)) {
        await notifyLifecycleReview(env, summary, sourceRef).catch(() => console.error({ event: "my_mmd_lifecycle_alert_failed" }));
      }
      // Review is an expected HYPE outcome, not a reason to replay a possibly
      // completed provider write. The next hourly sweep re-observes current access.
      if (summary.mode === "grant_only" && summary.failed > 0) {
        console.warn({ event: "my_mmd_hype_membership_review_pending", review_required: summary.review_required, failed: summary.failed });
      } else if (summary.failed > 0) throw new Error(`lifecycle_reconciliation_failed_${summary.failed}`);
      return summary;
    }).catch((error) => {
      console.error({ event: "my_mmd_lifecycle_reconciliation_failed", failure_class: safeFailure(error) });
      throw error;
    });
    ctx.waitUntil(job);
  },
};

async function reconcileLifecycleMember(env, identity, context = {}) {
  const secret = String(env.AUTH_RECONCILE_SECRET || "").trim();
  if (!secret) return { ok: false, error: "auth_reconcile_secret_missing" };
  const response = await handleAccessReconcile(new Request("https://mmd-auth-worker.internal/__internal/member-access/reconcile", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-mmd-access-reconcile-secret": secret,
    },
    body: JSON.stringify({ ...identity, source_ref: context.source_ref, actor: context.actor, mode: context.mode }),
  }), env);
  const payload = await response.clone().json().catch(() => null);
  return {
    ok: response.ok && payload?.ok === true,
    http_status: response.status,
    payload,
    error: payload?.error || "",
  };
}

async function handleAccessReconcile(request, env) {
  if (!internalAuthorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const body = await request.json().catch(() => null);
  if (body?.mode === "dry_run" && body?.scope === "lifecycle_batch") {
    // Existing authenticated internal endpoint, not a new public route or Cron.
    try {
      const summary = await runLifecycleReconciliation(env, { mode: "dry_run", manualDryRun: true,
        inspectMember: identity => reconcileLifecycleMember(env, identity, { mode: "dry_run", actor: "lifecycle_cron", source_ref: "manual_dry_run" }),
      });
      return json({ ok: true, ...summary });
    } catch (error) {
      return json({ ok: false, mode: "dry_run", error: safeFailure(error), authority: "my_mmd_entitlement_resolver_v1" }, 409);
    }
  }
  // Explicit apply must never fall through to the historical ungated route.
  if (body?.mode === "dry_run" || body?.mode === "apply" || body?.mode === "grant_only" || body?.actor === "lifecycle_cron") return handleGuardedLifecycle(env, body || {});
  const identity = { email: normalizeEmail(body?.member_email), line_user_id: canonicalLineId(body?.line_user_id) };
  const telegramUserId = canonicalTelegramUserId(body?.telegram_user_id);
  if (body?.scope === "telegram") {
    if (!telegramUserId) return json({ ok: false, error: "stable_telegram_user_id_required" }, 400);
    // The Telegram worker re-resolves the exact verified binding before queueing actions.
    const telegram = await downstream(env.TELEGRAM_ACCESS_RECONCILER,
      "https://telegram-worker.internal/telegram/internal/access/reconcile",
      env.AUTH_SERVICE_AUTH_TO_TELEGRAM, { mode: "schedule", telegram_user_id: telegramUserId });
    return json({ ok: telegram.ok, state: telegram.payload?.state || "telegram_unavailable" }, telegram.ok ? 200 : 503);
  }
  const actor = body?.actor === "lifecycle_cron" ? "lifecycle_cron" : "trusted_internal_request";
  const sourceRef = String(body?.source_ref || "").trim();
  if (!identity.email && !identity.line_user_id) return json({ ok: false, error: "canonical_identity_required" }, 400);

  const snapshot = await readEntitlementSnapshot(env, identity);
  if (snapshot.source_status !== "verified") {
    return auditedResult(env, {
      ok: false,
      error: "entitlement_snapshot_unavailable",
      entitlement_snapshot: snapshot,
    }, 503, { identity, telegram_user_id: telegramUserId, snapshot, actor, source_ref: sourceRef, reason: "entitlement_snapshot_unavailable" });
  }

  const current = { drive_layers: [], telegram_rooms: [] };
  const observations = {};

  if (identity.email) {
    observations.drive = await downstream(env.DRIVE_ACCESS_RECONCILER, "https://member-pages-worker.internal/__internal/member-drive/reconcile", env.AUTH_SERVICE_AUTH_TO_MEMBER_PAGES, { mode: "inspect", member_email: identity.email });
    if (observations.drive.ok && Array.isArray(observations.drive.payload?.drive_layers)) current.drive_layers = observations.drive.payload.drive_layers;
    else return auditedResult(env, { ok: false, error: "drive_observation_failed", observations }, 503, { identity, telegram_user_id: telegramUserId, snapshot, observations, actor, source_ref: sourceRef, reason: "drive_observation_failed" });
  }



  const plan = planDownstreamAccess(snapshot, current);
  const applied = {};
  // Older trusted callers may still use the implicit mode for grants. A
  // proposed removal must go through the current guarded lifecycle review,
  // not an older request with stale or incomplete membership evidence.
  if (identity.email && plan.drive.revoke.length) {
    const reason = "drive_revoke_requires_guarded_lifecycle_review";
    const payload = { ok: false, review_required: true, error: reason, entitlement_snapshot: snapshot, reconciliation_plan: plan, observations, applied };
    return auditedResult(env, payload, 409, { identity, telegram_user_id: telegramUserId, snapshot, observations, plan, applied, actor, source_ref: sourceRef, reason, error_code: reason });
  }
  if (identity.email) applied.drive = await downstream(env.DRIVE_ACCESS_RECONCILER, "https://member-pages-worker.internal/__internal/member-drive/reconcile", env.AUTH_SERVICE_AUTH_TO_MEMBER_PAGES, { member_email: identity.email, actions: plan.drive });
  if (telegramUserId) applied.telegram = await downstream(env.TELEGRAM_ACCESS_RECONCILER, "https://telegram-worker.internal/telegram/internal/access/reconcile", env.AUTH_SERVICE_AUTH_TO_TELEGRAM, { mode: "schedule", telegram_user_id: telegramUserId });

  const appliedItems = Object.values(applied);
  if (!appliedItems.length) {
    const payload = { ok: false, error: "no_actionable_downstream_identity", entitlement_snapshot: snapshot, reconciliation_plan: plan, observations, applied };
    return auditedResult(env, payload, 409, { identity, telegram_user_id: telegramUserId, snapshot, observations, plan, applied, actor, source_ref: sourceRef, reason: "no_actionable_downstream_identity" });
  }
  const ok = appliedItems.every((item) => item?.ok === true);
  const payload = { ok, authority: "my_mmd_entitlement_resolver_v1", entitlement_snapshot: snapshot, reconciliation_plan: plan, observations, applied };
  return auditedResult(env, payload, ok ? 200 : 409, { identity, telegram_user_id: telegramUserId, snapshot, observations, plan, applied, actor, source_ref: sourceRef, reason: plan.reason, error_code: ok ? "" : firstDownstreamError(applied) });
}


// The existing cron is hourly at :07. Report once at 09:07 Bangkok;
// manual dry runs never send anything. Do not expose identities or evidence IDs.
export function shouldSendHypeMembershipDigest(scheduledAt) {
  const date = new Date(Number(scheduledAt) + 7 * 60 * 60 * 1000);
  return date.getUTCHours() === 9 && date.getUTCMinutes() === 7;
}
export function buildHypeMembershipDigest(summary = {}) {
  const rows = Array.isArray(summary.results) ? summary.results : [];
  const count = condition => rows.filter(condition).length;
  const safeCount = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  return [
    "MY MMD • HYPE Membership Desk · รอบ 09:07 น.",
    "ตรวจทั้งหมด: " + safeCount(summary.total_members),
    "สิทธิ์ยังใช้งานได้: " + count(r => r.lifecycle?.active?.length && !r.lifecycle?.member_blocked),
    "ใกล้หมดอายุ: " + count(r => r.lifecycle?.expiring_soon?.length && !r.lifecycle?.member_blocked),
    "หมดสิทธิ์/ถูกระงับ (ตรวจสอบ ไม่ถอน): " + count(r => r.lifecycle?.member_blocked || (!r.lifecycle?.active?.length && !r.lifecycle?.grace?.length && r.lifecycle?.inactive?.length)),
    "คืนสิทธิ์ Drive ตรวจแล้ว: " + count(r => r.drive_regrant_verified === true),
    "Telegram รอผลคำเชิญ: " + count(r => r.telegram_regrant_queued === true),
    "รอตรวจสอบโดยเจ้าของ: " + safeCount(summary.review_required),
    "รายการไม่สำเร็จ: " + safeCount(summary.failed),
    "ไม่มีการถอนสิทธิ์หรือแก้ทะเบียน/Points",
    "ตรวจเคสใน Internal Admin: https://mmdbkk.com/internal/admin/console",
  ].join("\n");
}

async function notifyLifecycleReview(env, summary, sourceRef) {
  const secret = String(env.AUTH_SERVICE_AUTH_TO_TELEGRAM || "").trim();
  const chatId = String(env.MY_MMD_ALERT_CHAT_ID || "").trim();
  const threadId = Number(env.MY_MMD_ALERT_THREAD_ID || 0);
  if (!secret || !chatId || !env.TELEGRAM_ACCESS_RECONCILER?.fetch) throw new Error("lifecycle_alert_unconfigured");
  const response = await env.TELEGRAM_ACCESS_RECONCILER.fetch(new Request("https://telegram-worker/telegram/internal/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ flow: "my_mmd_resolution_alert", chat_id: chatId,
      ...(Number.isInteger(threadId) && threadId > 0 ? { message_thread_id: threadId } : {}),
      text: summary.mode === "grant_only" ? buildHypeMembershipDigest(summary) : `MY MMD Lifecycle • ${sourceRef}\nReviewed: ${summary.review_required}\nFailed: ${summary.failed}\nCheck existing System — Access Log. No membership or points writes.` }),
  }));
  const outcome = await response.json().catch(() => ({}));
  if (!response.ok || outcome?.telegram?.ok !== true) throw new Error("lifecycle_alert_failed");
}

async function handleGuardedLifecycle(env, body) {
  const mode = lifecycleMode(env, body.mode);
  const identity = { member_email: normalizeEmail(body.member_email), line_user_id: canonicalLineId(body.line_user_id), telegram_user_id: canonicalTelegramUserId(body.telegram_user_id) };
  const sourceRef = String(body.source_ref || "").trim();
  const drive = (request) => downstream(env.DRIVE_ACCESS_RECONCILER, "https://member-pages-worker.internal/__internal/member-drive/reconcile", env.AUTH_SERVICE_AUTH_TO_MEMBER_PAGES, request);
  const telegram = (request) => downstream(env.TELEGRAM_ACCESS_RECONCILER, "https://telegram-worker.internal/telegram/internal/access/reconcile", env.AUTH_SERVICE_AUTH_TO_TELEGRAM, request);
  const outcome = await reconcileGuardedLifecycle({
    mode, identity, revokeEnabled: mode === "apply" && env.LIFECYCLE_RECONCILIATION_REVOKE_ENABLED === "true",
    readSubject: async () => {
      const canonical = await readLifecycleSubject(env, identity);
      if (canonical.review || !canonical.snapshot || !identity.line_user_id) return canonical;
      // Fast Trust is a protection signal only. It never authorizes a grant in
      // this lifecycle sweep, nor overrides the canonical expiry.
      const profile = await readEntitlementSnapshot(env, { email: identity.member_email, line_user_id: identity.line_user_id });
      if (profile.source_status !== "verified" || profile.fast_trust?.active) return { ...canonical, review: "identity_or_legacy_fast_trust_review" };
      return canonical;
    },
    readPayments: (snapshot) => readRenewalGuard(env, identity, snapshot),
    drive, telegram,
  });
  const context = { identity: { email: identity.member_email, line_user_id: identity.line_user_id }, telegram_user_id: identity.telegram_user_id,
    snapshot: outcome.snapshot, observations: outcome.observations, plan: outcome.plan, applied: outcome.applied,
    actor: "lifecycle_cron", source_ref: sourceRef, reason: outcome.reason };
  const payload = {
    ok: outcome.ok, mode, authority: "my_mmd_entitlement_resolver_v1", review_required: outcome.review_required,
    state: outcome.reason, ...(outcome.ok ? {} : { error: outcome.reason }),
    ...(mode === "grant_only" ? {
      drive_regrant_verified: outcome.applied?.drive_regrant_verified?.ok === true,
      telegram_regrant_queued: outcome.applied?.telegram?.ok === true && outcome.applied.telegram?.payload?.state === "queued",
    } : {}),
    // Preview is bounded using the existing audit formatter; never POST audit,
    // queue Telegram, request a Drive mutation or send HYPE when in dry_run.
    ...(mode === "dry_run" ? { audit_preview: buildReconciliationAuditPreview({
      ...context, member_email: identity.member_email, line_user_id: identity.line_user_id,
    }) } : {}),
  };
  if (mode === "dry_run") return json(payload, outcome.ok ? 200 : 409);
  return auditedResult(env, payload, outcome.ok ? 200 : 409, context);
}

async function auditedResult(env, payload, status, context = {}) {
  try {
    const audit = await writeReconciliationAudit(env, {
      member_email: context?.identity?.email,
      line_user_id: context?.identity?.line_user_id,
      telegram_user_id: context.telegram_user_id,
      snapshot: context.snapshot,
      observations: context.observations,
      plan: context.plan,
      applied: context.applied,
      actor: context.actor,
      source_ref: context.source_ref,
      reason: context.reason,
      error_code: context.error_code || payload?.error,
      ok: payload?.ok === true,
    });
    return json({ ...payload, audit_event_id: audit.event_id }, status);
  } catch (error) {
    const failureClass = safeFailure(error);
    console.error({ event: "my_mmd_reconciliation_audit_write_failed", failure_class: failureClass, original_status: status });
    return json({
      ok: false,
      error: "reconciliation_audit_write_failed",
      failure_class: failureClass,
      original_error: safeFailure(payload?.error || (payload?.ok === false ? "reconcile_failed" : "reconcile_applied")),
      authority: "my_mmd_entitlement_resolver_v1",
    }, 503);
  }
}

async function downstream(binding, url, secret, body) {
  if (!binding?.fetch || !String(secret || "").trim()) return { ok: false, error: "downstream_binding_unavailable" };
  try {
    const response = await binding.fetch(new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-mmd-auth-reconcile-secret": String(secret) }, body: JSON.stringify(body) }));
    const payload = await response.json().catch(() => null);
    return { ok: response.ok && payload?.ok === true, http_status: response.status, payload };
  } catch { return { ok: false, error: "downstream_unavailable" }; }
}

async function resolveIdentity(path, request, payload) {
  if (path === AUTH_ME_PATH) return { email: normalizeEmail(payload?.profile?.email), line_user_id: "" };
  const body = await request.json().catch(() => null);
  return { email: "", line_user_id: canonicalLineId(body?.line_user_id) };
}

export async function readEntitlementSnapshot(env, identity = {}) {
  const empty = () => ({ ...resolveMemberEntitlements([]), source_status: "unavailable" });
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return empty();
  const clauses = [];
  const email = normalizeEmail(identity.email);
  const lineUserId = canonicalLineId(identity.line_user_id);
  if (email) clauses.push(`LOWER({${env.AIRTABLE_ENTITLEMENT_MEMBER_EMAIL_FIELD || "member_email"}})=${formulaString(email)}`);
  if (lineUserId) clauses.push(`{${env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD || "line_user_id"}}=${formulaString(lineUserId)}`);
  if (!clauses.length) return empty();
  try {
    const records = await airtableList(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE, {
      filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`,
      maxRecords: 100,
    });
    const adapted = records.map((record) => ({
      ...record,
      fields: {
        ...(record?.fields || {}),
        member_status: record?.fields?.member_lifecycle_status || record?.fields?.member_status || "",
      },
    }));

    let fastTrust = null;
    if (lineUserId) {
      try {
        fastTrust = await buildFastTrustEntitlement(
          env,
          lineUserId,
          (tableName, params) => airtableList(env, tableName, params),
          records,
        );
        if (fastTrust) adapted.push(fastTrust);
      } catch (error) {
        console.warn({ event: "my_mmd_fast_trust_entitlement_unavailable", failure_class: safeFailure(error) });
      }
    }

    const snapshot = resolveMemberEntitlements(adapted);
    return {
      ...snapshot,
      source_status: "verified",
      fast_trust: fastTrust ? {
        active: true,
        tier: fastTrust.fields.capability,
        tier_source: FAST_TRUST_SOURCE,
        history_state: "recovery_pending",
      } : null,
    };
  } catch (error) {
    console.warn({ event: "my_mmd_entitlement_snapshot_unavailable", failure_class: safeFailure(error) });
    return empty();
  }
}

async function airtableList(env, tableName, params = {}) {
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableName)}`);
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  const init = { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` } };
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init)) : await fetch(url.toString(), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.records)) throw new Error(`airtable_${response.status || "malformed"}`);
  return data.records;
}

function internalAuthorized(request, env) {
  const expected = String(env.AUTH_RECONCILE_SECRET || "").trim();
  const actual = String(request.headers.get("x-mmd-access-reconcile-secret") || "").trim();
  return Boolean(expected && actual && timingSafeEqual(expected, actual));
}
function firstDownstreamError(applied = {}) { for (const item of Object.values(applied)) if (item?.ok !== true) return item?.error || item?.payload?.error || "downstream_apply_failed"; return ""; }
function timingSafeEqual(a, b) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
function canonicalLineId(value) { const id = String(value || "").trim(); return /^U[0-9a-f]{32}$/i.test(id) ? id : ""; }
function canonicalTelegramUserId(value) { const id = String(value || "").trim(); return /^\d{5,20}$/.test(id) ? id : ""; }
function normalizeEmail(value) { const email = String(value || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ""; }
function formulaString(value) { return `'${String(value || "").replace(/'/g, "\\'")}'`; }
function safeFailure(error) { return String(error?.message || error || "unknown").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80) || "unknown"; }
function json(payload, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
