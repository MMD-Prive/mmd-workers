import { resolveMemberEntitlements } from "./member-entitlement-resolver.js";
import { planDownstreamAccess } from "./member-downstream-access-reconciler.js";

const ENTITLEMENT_TABLE = "MMD — Member Entitlements";
const DEFAULT_MAX_MEMBERS = 500;

export function lifecycleMode(env = {}, requested = "dry_run") {
  if (requested === "grant_only") {
    return env.LIFECYCLE_HYPE_MEMBERSHIP_REGRANT_ENABLED === "true" ? "grant_only" : "dry_run";
  }
  return requested === "apply" && env.LIFECYCLE_RECONCILIATION_APPLY_ENABLED === "true" ? "apply" : "dry_run";
}

export async function runLifecycleReconciliation(env = {}, options = {}) {
  const mode = lifecycleMode(env, options.mode);
  if (String(env.LIFECYCLE_RECONCILIATION_ENABLED || "true").toLowerCase() === "false" && !(mode === "dry_run" && options.manualDryRun === true)) {
    return report({ disabled: true, mode });
  }
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) {
    throw new Error("lifecycle_airtable_not_configured");
  }
  if (mode !== "dry_run" && typeof options.reconcileMember !== "function") {
    throw new TypeError("reconcileMember callback is required");
  }

  const now = parseNow(options.now);
  const rows = await airtableListAll(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE);
  const groups = groupEntitlementsByMember(rows);
  const maxMembers = Math.min(DEFAULT_MAX_MEMBERS, positiveInteger(env.LIFECYCLE_RECONCILIATION_MAX_MEMBERS, DEFAULT_MAX_MEMBERS));
  if (groups.length > maxMembers) {
    throw new Error(`lifecycle_member_limit_exceeded_${groups.length}_${maxMembers}`);
  }

  const results = [];
  for (const group of groups) {
    const snapshot = resolveMemberEntitlements(group.records, { now });
    const identity = {
      member_email: group.member_email,
      line_user_id: group.line_user_id,
      telegram_user_id: group.telegram_user_id,
    };

    const reviewReason = identityReview(group.records) || snapshotReview(snapshot, now);
    if (reviewReason || (!identity.member_email && !identity.line_user_id)) {
      let audit_event_id, audit_error;
      if (mode !== "dry_run" && typeof options.recordReview === "function") {
        try { audit_event_id = (await options.recordReview(identity, snapshot, reviewReason || "no_canonical_identity", group.records.map(row => String(row?.id || "")).filter(Boolean)))?.event_id; }
        catch (error) { audit_error = safeText(error?.message || "review_audit_failed"); }
      }
      results.push({
        audit_event_id, audit_error,
        ok: false,
        skipped: true,
        reason: reviewReason || "no_canonical_identity",
        evidence_record_ids: group.records.map(row => String(row?.id || "")).filter(Boolean).slice(0, 30),
        review_required: true,
        identity: /^(conflicting_|invalid_)/.test(reviewReason || "") ? {} : safeIdentity(identity),
        lifecycle: lifecycleSummary(snapshot),
      });
      continue;
    }

    try {
      const callback = mode === "dry_run" ? options.inspectMember : options.reconcileMember;
      // A dry run must never invoke the mutating callback, including on retries.
      const outcome = callback ? await callback(identity, snapshot) : { ok: true, state: "candidate_only" };
      results.push({
        ok: outcome?.ok === true,
        skipped: false,
        review_required: outcome?.review_required === true || outcome?.payload?.review_required === true,
        state: safeText(outcome?.state || outcome?.payload?.state || (mode === "dry_run" ? "preview" : "reconciled")),
        ...(mode === "grant_only" ? {
          drive_regrant_verified: outcome?.payload?.drive_regrant_verified === true,
          telegram_regrant_queued: outcome?.payload?.telegram_regrant_queued === true,
        } : {}),
        ...(mode === "dry_run" && outcome?.payload?.audit_preview ? { audit_preview: outcome.payload.audit_preview } : {}),
        identity: safeIdentity(identity),
        lifecycle: lifecycleSummary(snapshot),
        http_status: Number(outcome?.http_status || outcome?.status || 0) || undefined,
        error: outcome?.ok === true ? undefined : safeText(outcome?.error || outcome?.payload?.error || "reconcile_failed"),
      });
    } catch (error) {
      results.push({
        ok: false,
        skipped: false,
        identity: safeIdentity(identity),
        lifecycle: lifecycleSummary(snapshot),
        error: safeText(error?.message || "reconcile_exception"),
      });
    }
  }

  return report({ mode, results, total_records: rows.length, total_members: groups.length, evaluated_at: new Date(now).toISOString() });
}

export function groupEntitlementsByMember(records = []) {
  const groups = [];
  const byEmail = new Map();
  const byLine = new Map();
  const byTelegram = new Map();

  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || {};
    const email = normalizeEmail(fields.member_email);
    const lineUserId = canonicalLineId(fields.line_user_id);
    const telegramUserId = canonicalTelegramUserId(fields.telegram_user_id);

    const matches = uniqueObjects([
      email ? byEmail.get(email) : null,
      lineUserId ? byLine.get(lineUserId) : null,
      telegramUserId ? byTelegram.get(telegramUserId) : null,
    ].filter(Boolean));

    let group = matches[0];
    if (!group) {
      group = { member_email: "", line_user_id: "", telegram_user_id: "", records: [] };
      groups.push(group);
    }

    if (matches.length > 1) {
      for (const other of matches.slice(1)) mergeGroups(groups, group, other, byEmail, byLine, byTelegram);
    }

    if (email) group.member_email = chooseStable(group.member_email, email, "email");
    if (lineUserId) group.line_user_id = chooseStable(group.line_user_id, lineUserId, "line_user_id");
    if (telegramUserId) group.telegram_user_id = chooseStable(group.telegram_user_id, telegramUserId, "telegram_user_id");
    group.records.push(record);

    if (group.member_email) byEmail.set(group.member_email, group);
    if (group.line_user_id) byLine.set(group.line_user_id, group);
    if (group.telegram_user_id) byTelegram.set(group.telegram_user_id, group);
  }

  return groups.filter((group) => group.records.length > 0);
}

function mergeGroups(groups, target, source, byEmail, byLine, byTelegram) {
  if (!source || source === target) return;
  target.member_email = chooseStable(target.member_email, source.member_email, "email");
  target.line_user_id = chooseStable(target.line_user_id, source.line_user_id, "line_user_id");
  target.telegram_user_id = chooseStable(target.telegram_user_id, source.telegram_user_id, "telegram_user_id");
  target.records.push(...source.records);
  const index = groups.indexOf(source);
  if (index >= 0) groups.splice(index, 1);
  for (const [key, value] of byEmail) if (value === source) byEmail.set(key, target);
  for (const [key, value] of byLine) if (value === source) byLine.set(key, target);
  for (const [key, value] of byTelegram) if (value === source) byTelegram.set(key, target);
}

function chooseStable(existing, incoming, field) {
  if (!existing) return incoming || "";
  if (!incoming || incoming === existing) return existing;
  // Keep the connected component; identityReview rejects all conflicting aliases.
  return existing;
}

export async function airtableListAll(env, tableName, formula = "") {
  const records = [];
  let offset = "";
  const seen = new Set();
  do {
    if (seen.has(offset)) throw new Error("lifecycle_airtable_repeated_cursor");
    seen.add(offset);
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableName)}`);
    url.searchParams.set("pageSize", "100");
    if (formula) url.searchParams.set("filterByFormula", formula);
    if (offset) url.searchParams.set("offset", offset);
    const init = { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` } };
    const response = env.AIRTABLE_HTTP?.fetch
      ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init))
      : await fetch(url.toString(), init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.records)) throw new Error(`lifecycle_airtable_${response.status || "malformed"}`);
    records.push(...data.records);
    offset = String(data.offset || "").trim();
  } while (offset);
  return records;
}

function lifecycleSummary(snapshot = {}) {
  return {
    active: [...(snapshot?.capability_state?.active || [])],
    expiring_soon: [...(snapshot?.capability_state?.expiring_soon || [])],
    grace: [...(snapshot?.capability_state?.grace || [])],
    inactive: [...(snapshot?.capability_state?.inactive || [])],
    member_blocked: snapshot?.member_blocked === true,
  };
}

function report(input = {}) {
  const results = Array.isArray(input.results) ? input.results : [];
  return {
    schema_version: "my_mmd_lifecycle_reconciliation_v1",
    authority: "my_mmd_entitlement_resolver_v1",
    disabled: input.disabled === true,
    mode: input.mode || "dry_run",
    review_required: results.filter((item) => item.review_required).length,
    evaluated_at: input.evaluated_at || new Date().toISOString(),
    total_records: Number(input.total_records || 0),
    total_members: Number(input.total_members || 0),
    reconciled: ["apply", "grant_only"].includes(input.mode) ? results.filter((item) => !item.skipped && item.ok && !item.review_required).length : 0,
    previewed: input.mode === "dry_run" ? results.filter((item) => !item.skipped && item.ok).length : 0,
    failed: results.filter((item) => !item.skipped && !item.ok).length,
    skipped: results.filter((item) => item.skipped).length,
    results,
  };
}

function safeIdentity(identity = {}) {
  return {
    member_email: normalizeEmail(identity.member_email),
    line_user_id: canonicalLineId(identity.line_user_id),
    telegram_user_id: canonicalTelegramUserId(identity.telegram_user_id),
  };
}
function canonicalLineId(value) { const id = String(value || "").trim(); return /^U[0-9a-f]{32}$/i.test(id) ? id : ""; }
function canonicalTelegramUserId(value) { const id = String(value || "").trim(); return /^\d{5,20}$/.test(id) ? id : ""; }
function normalizeEmail(value) { const email = String(value || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ""; }
function parseNow(value) { if (value === undefined || value === null || value === "") return Date.now(); const parsed = typeof value === "number" ? value : Date.parse(String(value)); if (!Number.isFinite(parsed)) throw new TypeError("now must be a valid timestamp"); return parsed; }
function positiveInteger(value, fallback) { const number = Number(value); return Number.isInteger(number) && number > 0 ? number : fallback; }
function safeText(value) { return String(value || "").replace(/[^a-zA-Z0-9_:\-. ]+/g, "_").slice(0, 160); }
function uniqueObjects(values) { return [...new Set(values)]; }


const PRIVATE = new Set(["private_standard", "private_premium", "vip", "svip", "black_card"]);
const LEGACY_VIP_REVIEW_UNTIL = Date.parse("2028-07-31T23:59:59+07:00");
const PENDING_STATES = new Set(["pending", "pending_payment", "payment_pending", "renewal_pending", "pending_review", "under_review"]);

function identityReview(records) {
  const normalizers = { member_email: normalizeEmail, line_user_id: canonicalLineId, telegram_user_id: canonicalTelegramUserId };
  for (const [field, normalize] of Object.entries(normalizers)) {
    const values = new Set();
    for (const row of records) {
      const value = row?.fields?.[field];
      if (!String(value || "").trim()) continue;
      const normalized = normalize(value);
      if (!normalized) return "invalid_" + field;
      values.add(normalized);
    }
    if (values.size > 1) return "conflicting_" + field;
  }
  return "";
}

export function snapshotReview(snapshot, now = Date.now()) {
  if (!snapshot?.entitlements?.length || snapshot.schema_version !== "my_mmd_entitlement_resolver_v1") return "entitlement_unavailable";
  for (const row of snapshot.entitlements) {
    if (row.capability === "unknown") return "unrecognized_entitlement";
    if (row.lifecycle === "pending" || PENDING_STATES.has(row.access_status) || PENDING_STATES.has(row.member_status)) return "pending_entitlement";
    if (PRIVATE.has(row.capability) && !row.expire_at) return "missing_canonical_expiry";
    // VIP privilege/points expiry is not membership expiry. Before the legacy
    // protection cutoff, do not infer loss of membership from an older date.
    if (["vip", "svip"].includes(row.capability) && now <= LEGACY_VIP_REVIEW_UNTIL &&
        ["expired", "inactive"].includes(row.lifecycle)) return "legacy_protected_membership_review";
  }
  return "";
}

function formulaValue(value) { return JSON.stringify(String(value)); }
function fieldName(value, fallback) {
  const field = String(value || fallback);
  if (/[{}]/.test(field)) throw new Error("lifecycle_invalid_field");
  return field;
}

export async function readLifecycleSubject(env, input, now = Date.now()) {
  const identity = safeIdentity(input);
  const clauses = [];
  if (identity.member_email) clauses.push(`LOWER({${fieldName(env.AIRTABLE_ENTITLEMENT_MEMBER_EMAIL_FIELD, "member_email")}})=${formulaValue(identity.member_email)}`);
  if (identity.line_user_id) clauses.push(`{${fieldName(env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD, "line_user_id")}}=${formulaValue(identity.line_user_id)}`);
  if (identity.telegram_user_id) clauses.push(`{${fieldName(env.AIRTABLE_ENTITLEMENT_TELEGRAM_USER_ID_FIELD, "telegram_user_id")}}=${formulaValue(identity.telegram_user_id)}`);
  if (!clauses.length || (!identity.member_email && !identity.line_user_id)) return { review: "no_canonical_identity" };
  const rows = await airtableListAll(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE, clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`);
  const groups = groupEntitlementsByMember(rows);
  if (groups.length !== 1) return { review: groups.length ? "conflicting_identity" : "entitlement_unavailable" };
  const group = groups[0];
  const review = identityReview(group.records);
  if (review) return { review };
  const current = safeIdentity(group);
  // New aliases are not silently bound during the sweep.
  if (Object.keys(identity).some(k => identity[k] !== current[k])) return { review: "identity_changed" };
  const snapshot = { ...resolveMemberEntitlements(group.records, { now }), source_status: "verified" };
  const snapshotReason = snapshotReview(snapshot, now);
  if (snapshotReason) return { review: snapshotReason, snapshot };
  // Reorder-invariant evidence includes row identity and all source fields.
  const fingerprint = stableJSON(group.records.map(row => ({ id: row.id, fields: row.fields })).sort((a, b) => String(a.id).localeCompare(String(b.id))));
  return { identity, snapshot, fingerprint };
}

export async function readRenewalGuard(env, identity, snapshot) {
  if (!identity.member_email) return { review: "payment_identity_unavailable" };
  const emailField = fieldName(env.AIRTABLE_PAYMENTS_EMAIL_FIELD, "Member Email");
  const records = await airtableListAll(env, env.AIRTABLE_TABLE_PAYMENTS || "Payments", `LOWER({${emailField}})=${formulaValue(identity.member_email)}`);
  if (!records.length) return { review: "payment_history_unverified" };
  const expiryDates = snapshot.entitlements.filter(r => PRIVATE.has(r.capability) && ["expired", "inactive", "revoked", "blocked"].includes(r.lifecycle) && r.expire_at).map(r => Date.parse(r.expire_at)).filter(Number.isFinite);
  const cutoff = expiryDates.length ? Math.min(...expiryDates) : 0;
  const terminal = new Set(["cancelled", "canceled", "rejected", "failed", "refunded", "void", "expired"]);
  const settled = new Set(["paid", "verified", "approved", "completed", "succeeded"]);
  const ordinary = new Set(["deposit", "final", "full", "tips", "extension", "shop", "service", "job"]);
  let membershipEvidence = false;
  for (const record of records) {
    const f = record?.fields || {};
    const stage = String(f["Payment Stage"] || f.payment_stage || f["Payment Type"] || f.payment_type || "").trim().toLowerCase();
    if (ordinary.has(stage)) continue;
    if (!stage || !stage.includes("member")) return { review: "payment_stage_unverified" };
    membershipEvidence = true;
    const status = String(f[env.AIRTABLE_PAYMENTS_STATUS_FIELD || "Payment Status"] || f.payment_status || "").toLowerCase().trim();
    const verification = String(f[env.AIRTABLE_PAYMENTS_VERIFICATION_FIELD || "Verification Status"] || f.verification_status || "").toLowerCase().trim();
    if (terminal.has(status) && !settled.has(verification)) continue;
    const dates = [f[env.AIRTABLE_PAYMENTS_UPDATED_FIELD || "Updated At"], f[env.AIRTABLE_PAYMENTS_DATE_FIELD || "Payment Date"], f[env.AIRTABLE_PAYMENTS_CREATED_FIELD || "Created At"], f.updated_at, f.verified_at, record.createdTime].map(v => Date.parse(v)).filter(Number.isFinite);
    if (!dates.length || !settled.has(status) || !settled.has(verification)) return { review: "payment_or_renewal_pending" };
    if (!cutoff || Math.max(...dates) >= cutoff) return { review: "payment_newer_than_entitlement" };
  }
  if (!membershipEvidence) return { review: "payment_history_unverified" };
  return { fingerprint: stableJSON(records.map(row => ({ id: row.id, fields: row.fields })).sort((a, b) => String(a.id).localeCompare(String(b.id)))) };
}

function stableJSON(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJSON).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + stableJSON(value[k])).join(",") + "}";
  return JSON.stringify(value ?? null);
}

// Shared, dependency-injected path for both the existing schedule and internal
// preview. The write adapters are never called in dry_run.
export async function reconcileGuardedLifecycle({ mode = "dry_run", identity, revokeEnabled = false, readSubject, readPayments, drive, telegram }) {
  let snapshot, plan, observations = {}, applied = {};
  const result = (ok, reason, review_required = false) => ({ ok, reason, review_required, snapshot, plan, observations, applied });
  const review = reason => result(mode === "dry_run", reason, true);
  try {
    const subject = await readSubject();
    snapshot = subject.snapshot;
    if (subject.review || !subject.snapshot || !subject.fingerprint) return review(subject.review || "authority_unavailable");
    snapshot = subject.snapshot;
    if (identity.member_email) observations.drive = await drive({ mode: "inspect", member_email: identity.member_email });
    if (identity.telegram_user_id) observations.telegram = await telegram({ mode: "inspect", telegram_user_id: identity.telegram_user_id });
    if (Object.values(observations).some(value => !value?.ok)) return review("downstream_observation_failed");
    if (!Object.keys(observations).length) return review("no_actionable_downstream_identity");
    const current = {
      drive_layers: observations.drive?.payload?.drive_layers || [],
      telegram_rooms: observations.telegram?.payload?.telegram_rooms || [],
    };
    if (identity.member_email && !Array.isArray(observations.drive?.payload?.drive_layers)) return review("drive_observation_incomplete");
    if (identity.telegram_user_id && !Array.isArray(observations.telegram?.payload?.telegram_rooms)) return review("telegram_observation_incomplete");
    plan = planDownstreamAccess(snapshot, current);
    const roomObservation = observations.telegram?.payload?.observations || [];
    const unobservedRoom = Boolean(identity.telegram_user_id && [...plan.telegram.grant, ...plan.telegram.retain].some(room => !roomObservation.some(o => o.room === room && o.configured === true)));
    const telegramReview = Boolean(identity.telegram_user_id && (unobservedRoom || Object.values(plan.telegram.review).some(x => x.state === "review")));
    let paymentFingerprint;
    const guard = async (readPayment) => {
      const payment = readPayment ? await readPayments(snapshot) : null;
      if (payment?.review) return payment.review;
      if (readPayment) {
        if (!payment?.fingerprint) return "payment_evidence_unavailable";
        if (paymentFingerprint !== undefined && paymentFingerprint !== payment.fingerprint) return "payment_evidence_changed_review";
        paymentFingerprint = payment.fingerprint;
      }
      const latest = await readSubject(); // last read directly before dispatch
      if (latest.review || latest.fingerprint !== subject.fingerprint) return "entitlement_changed_review";
      if (JSON.stringify(latest.snapshot.capability_state) !== JSON.stringify(snapshot.capability_state) ||
          latest.snapshot.member_blocked !== snapshot.member_blocked) return "entitlement_changed_review";
      return "";
    };
    const revoking = Boolean(identity.member_email && plan.drive.revoke.length);
    // HYPE membership operations may only restore current rights. Even a
    // mistakenly enabled legacy revoke flag cannot make this mode remove access.
    if (mode === "grant_only" && revoking) return review("hype_grant_only_revoke_review");
    if (mode === "grant_only" && telegramReview) return review("telegram_owner_review");
    const changed = await guard(revoking);
    if (changed) return review(changed);
    if (revoking) {
      const layers = observations.drive?.payload?.permission_safety;
      if (!layers || plan.drive.revoke.some(layer => layers[layer] !== "single_reader")) return review("drive_permission_role_review");
      if (mode === "apply" && !revokeEnabled) return review("revoke_gate_disabled");
    }
    if (identity.member_email && plan.drive.grant.some(layer => observations.drive?.payload?.permission_safety?.[layer] !== "absent")) return review("drive_grant_observation_unverified");
    if (mode !== "apply" && mode !== "grant_only") return result(true, telegramReview ? "telegram_owner_review" : "dry_run_candidate", Boolean(telegramReview));

    // Retain means no mutation. Apply only exact current diffs. Receiver must
    // enforce lifecycle_guard for reader-only revocation; old receiver has no
    // permission_safety readback and cannot pass the gate.
    if (identity.member_email && (plan.drive.grant.length || plan.drive.revoke.length)) {
      const before = await guard(revoking);
      if (before) return review(before);
      applied.drive = await drive({ member_email: identity.member_email, lifecycle_guard: true, actions: { grant: plan.drive.grant, retain: [], revoke: plan.drive.revoke } });
      const after = await readSubject();
      if (after.review || after.fingerprint !== subject.fingerprint ||
          JSON.stringify(after.snapshot?.capability_state) !== JSON.stringify(snapshot.capability_state)) {
        // A newly approved renewal can arrive even after the last read. Restore
        // only a removed layer authorized by the new complete canonical snapshot.
        if (!after.review && after.snapshot && revoking) {
          const observed = await drive({ mode: "inspect", member_email: identity.member_email });
          if (observed?.ok && Array.isArray(observed.payload?.drive_layers)) {
            const repair = planDownstreamAccess(after.snapshot, { drive_layers: observed.payload.drive_layers });
            const restore = repair.drive.grant.filter(layer => plan.drive.revoke.includes(layer));
            const latest = await readSubject();
            if (restore.length && !latest.review && latest.fingerprint === after.fingerprint &&
                JSON.stringify(latest.snapshot?.capability_state) === JSON.stringify(after.snapshot.capability_state)) {
              applied.drive_regrant = await drive({ member_email: identity.member_email, lifecycle_guard: true, actions: { grant: restore, retain: [], revoke: [] } });
              return result(false, applied.drive_regrant?.ok ? "concurrent_renewal_regrant_dispatched_review" : "concurrent_renewal_regrant_failed", true);
            }
          }
        }
        return review("entitlement_changed_after_dispatch");
      }
      if (!applied.drive?.ok) return result(false, "drive_partial_failure_retry_review", true);
      if (mode === "grant_only" && plan.drive.grant.length) {
        const verified = await drive({ mode: "inspect", member_email: identity.member_email });
        if (!verified?.ok || !Array.isArray(verified.payload?.drive_layers) ||
            !plan.drive.grant.every(layer => verified.payload.drive_layers.includes(layer))) {
          return review("drive_regrant_readback_review");
        }
        const current = await readSubject();
        if (current.review || current.fingerprint !== subject.fingerprint ||
            JSON.stringify(current.snapshot?.capability_state) !== JSON.stringify(snapshot.capability_state)) {
          return review("entitlement_changed_after_regrant_readback");
        }
        applied.drive_regrant_verified = { ok: true, http_status: verified.http_status };
      }
    }
    // The existing Telegram DO independently re-resolves exact identity and
    // entitlement before invitation. Removal remains owner review, never ban.
    if (identity.telegram_user_id && plan.telegram.grant.length && !unobservedRoom) {
      const before = await guard(false);
      if (before) return review(before);
      applied.telegram = await telegram({ mode: "schedule", telegram_user_id: identity.telegram_user_id });
      if (!applied.telegram?.ok || applied.telegram?.payload?.state !== "queued") return review("telegram_invite_not_queued");
    }
    return result(!telegramReview, telegramReview ? "telegram_owner_review" : (applied.telegram ? "telegram_regrant_queued" : applied.drive_regrant_verified?.ok === true ? "drive_regrant_verified" : "reconciled"), Boolean(telegramReview));
  } catch {
    return result(false, "lifecycle_evidence_or_provider_unavailable", true);
  }
}


// Compare a separate Drive principal against one verified lifecycle subject.
// No downstream bindings, writes or candidate e-mail addresses in the result.
// Only a dry-run observation: it is never an alias for sign-in or entitlement.
export function previewSeparateDriveAccess(subject, evidence) {
  const hold = reason => ({ state:"review", reason, write_allowed:false });
  const snapshot = subject?.snapshot;
  const identity = safeIdentity(subject?.identity || {});
  if (!identity.member_email || !identity.line_user_id || !subject?.fingerprint ||
      subject.review || snapshot?.source_status!=="verified" || snapshot.member_blocked!==false ||
      snapshot.schema_version!=="my_mmd_entitlement_resolver_v1" ||
      snapshot.access?.new_drive_grants_allowed!==true) return hold("authority_review");
  if (!evidence || evidence.subject_fingerprint!==subject.fingerprint ||
      evidence.line_user_id!==identity.line_user_id ||
      normalizeEmail(evidence.registry_email)!==identity.member_email ||
      !evidence.client_id || evidence.client_id!==evidence.canonical_client_id ||
      evidence.source_user_id!==identity.line_user_id || evidence.unique_owner!==true ||
      evidence.source!=="line" || !normalizeEmail(evidence.message_email) ||
      normalizeEmail(evidence.message_email)===identity.member_email)
    return hold("drive_identity_review");
  const expected=planDownstreamAccess(snapshot,{drive_layers:[],telegram_rooms:[]}).desired.drive_layers;
  if (!expected.length || !Array.isArray(evidence.registry_permissions) ||
      evidence.registry_permissions.length!==0 || !Array.isArray(evidence.permissions) ||
      evidence.permissions.length!==expected.length) return hold("drive_permission_review");
  for(const layer of expected){
    const matches=evidence.permissions.filter(p=>p?.layer===layer);
    if(matches.length!==1 || matches[0].type!=="user" || matches[0].role!=="reader" ||
        normalizeEmail(matches[0].emailAddress)!==normalizeEmail(evidence.message_email))
      return hold("drive_permission_review");
  }
  return {state:"already_covered",layers:expected,grant:[],revoke:[],write_allowed:false};
}
