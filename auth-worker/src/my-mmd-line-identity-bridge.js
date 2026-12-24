import currentWorker from "./my-mmd-runtime-index.js";
import { withRequestReads } from "../../shared/airtable-request-reads.mjs";
import { chatContactBlocker } from "./signup-chat-contact.js";
import {
  fastTrustHasCanonicalClient,
  fastTrustLineFormula,
  fastTrustRenamedName,
  resolveFastTrustAirtableSource,
} from "../../shared/my-mmd-fast-trust-source.mjs";

const STATUS_PATH = "/__internal/member-status/resolve";
const PROFILE_PATH = "/__internal/member-profile/read";
const MEMBER_TABLE = "Members";
const CLIENT_TABLE = "Clients";
const LEGACY_STAGING_TABLE = "LINE OFC Client Import Staging";
const ENTITLEMENT_TABLE = "MMD — Member Entitlements";
const COMMITTED_LINE_MATCH_TYPE = "line_user_id_exact";
const COMMITTED_LINE_DECISION = "link_existing_client";
const COMMITTED_LINE_REVIEW_STATUS = "committed";
const FAST_TRUST_SOURCE = "line_oa_renamed_name_fast_trust";
const FAST_TRUST_RANK = { vip: 1, svip: 2, black_card: 3 };
const FAST_TRUST_LABEL = { vip: "VIP", svip: "SVIP", black_card: "Black Card" };
const FAST_TRUST_DURATION_YEARS = 2;
const NO_PRIOR_IDENTITY = "no_prior_identity";
const MY_MMD_ALERT_FLOW = "my_mmd_resolution_alert";

export default {
  async fetch(request, env = {}, ctx) {
    let path = "";
    try { path = new URL(request.url).pathname; } catch { return currentWorker.fetch(request, env, ctx); }
    // Browser visits to the service root use the canonical LIFF member entry.
    // API paths, internal service hosts and non-read methods keep their owners.
    if ((request.method === "GET" || request.method === "HEAD")
      && path === "/"
      && new URL(request.url).hostname === "mmd-auth-worker.malemodel-bkk.workers.dev") {
      return new Response(null, { status: 302, headers: {
        location: "https://mmdbkk.com/member/liff?intent=status",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      } });
    }
    const eligible = request.method === "POST" && (path === STATUS_PATH || path === PROFILE_PATH);
    if (!eligible) return currentWorker.fetch(request, env, ctx);
    // The resolver and the checks below look up the same rows for this one LINE account.
    // The renamed-name row is always needed next, so it is asked together with the resolver's
    // first read. That read only happens after the resolver has accepted the caller.
    const inspected = request.clone().json().catch(() => null);
    env = withRequestReads(env, async reads => {
      const lineId = canonicalLineId((await inspected)?.line_user_id);
      const source = resolveFastTrustAirtableSource(reads);
      const filterByFormula = lineId && fastTrustLineFormula(lineId, source);
      if (source.table && filterByFormula) await airtableList(reads, source.table, { filterByFormula, maxRecords: 20 });
    });

    const firstResponse = await currentWorker.fetch(request, env, ctx);
    const firstPayload = await jsonPayload(firstResponse);
    if (!firstResponse.ok || firstPayload?.ok !== true || typeof firstPayload?.data?.member_exists !== "boolean") {
      return firstResponse;
    }

    const currentProfile = firstPayload.data.profile;
    const snapshot = firstPayload.data.entitlement_snapshot || currentProfile?.entitlement_snapshot;
    const currentStatus = currentProfile?.customer_360?.member?.membership_status || currentProfile?.membership_status;
    if (snapshot?.member_blocked === true || ["blocked", "suspended", "revoked", "expired", "under_review", "pending_review"].includes(currentStatus)) return firstResponse;

    const body = await inspected;
    const lineUserId = canonicalLineId(body?.line_user_id);
    if (!lineUserId) return withRecoveryHeader(firstResponse, "invalid_line_identity");

    // MMD Fast Trust is deliberately narrow. Only an MMD-controlled LINE OA
    // renamed name associated with the exact verified LINE user id can trigger
    // this path. Customer display names, browser claims, tags, email matches,
    // and generic legacy parsing never enter this branch.
    const fastTrust = await resolveLineOaFastTrust(env, lineUserId);
    if (fastTrust.tier) {
      const upstreamGuest = firstPayload.data.member_exists === false;
      if (upstreamGuest) {
        console.error({
          event: "my_mmd_impossible_guest_state_prevented",
          severity: "critical",
          alert: true,
          component: "auth-worker",
          route: path,
          protected_tier: fastTrust.tier,
          lookup_reason: fastTrust.reason,
        });
        console.warn({
          event: "protected_member_recovery",
          component: "auth-worker",
          route: path,
          protected_tier: fastTrust.tier,
          recovery_reason: "protected_marker_guest_prevented",
        });
        if (path === STATUS_PATH) {
          const alertTask = notifyImpossibleGuestAlert(env, {
            route: path,
            tier: fastTrust.tier,
            reason: fastTrust.reason,
          }).then((result) => {
            if (!result.ok) {
              console.warn({
                event: "my_mmd_impossible_guest_alert_failed",
                component: "auth-worker",
                failure_class: safeFailure(result.reason || result.error || "alert_failed"),
              });
            }
          }).catch((error) => {
            console.warn({
              event: "my_mmd_impossible_guest_alert_failed",
              component: "auth-worker",
              failure_class: safeFailure(error),
            });
          });
          if (ctx?.waitUntil) ctx.waitUntil(alertTask);
          else await alertTask;
        }
      }
      if (path === STATUS_PATH) {
        return fastTrustStatusResponse(firstResponse, firstPayload, fastTrust);
      }
      return fastTrustProfileResponse(firstResponse, firstPayload, lineUserId, fastTrust);
    }

    // No Fast Trust marker: retain read-only recovery hints for owner review.
    if (firstPayload.data.member_exists !== false) {
      return firstResponse;
    }

    const recovery = await recoverCanonicalMemberLineLink(env, lineUserId);
    // A new customer has nothing to recover. The hint would block their signup.
    if (recovery.reason === NO_PRIOR_IDENTITY) return firstResponse;
    return withRecoveryHeader(firstResponse, recovery.reason || fastTrust.reason || "unresolved");
  },

  scheduled(controller, env, ctx) {
    if (typeof currentWorker.scheduled === "function") return currentWorker.scheduled(controller, env, ctx);
  },
};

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
  const stripped = text
    .replace(/(?:\s|[-–—|/])*(?:black\s*card|svip|vip)\s*$/i, "")
    .trim();
  return stripped.slice(0, 120) || "สมาชิก MMD";
}

function normalizeRenamedName(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\s*[-–—|/]\s*)+$/, "")
    .trim();
}

export async function resolveLineOaFastTrust(env = {}, lineUserId) {
  const lineId = canonicalLineId(lineUserId);
  if (!lineId) return { tier: null, reason: "invalid_line_identity" };
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return { tier: null, reason: "airtable_unavailable" };

  const source = resolveFastTrustAirtableSource(env);
  const filterByFormula = fastTrustLineFormula(lineId, source);
  if (!source.table || !filterByFormula) return { tier: null, reason: "fast_trust_source_invalid", lookupUnavailable: true };
  try {
    const records = await airtableList(env, source.table, {
      filterByFormula,
      maxRecords: 20,
    });
    const knownCanonicalClient = records.some((record) => fastTrustHasCanonicalClient(record, source));
    const candidates = records.flatMap((record) => {
      const renamedName = fastTrustRenamedName(record, source);
      const tier = trustedTierFromRenamedName(renamedName);
      return tier ? [{ tier, renamedName }] : [];
    });
    if (!candidates.length) return { tier: null, reason: "fast_trust_marker_missing", knownCanonicalClient };

    // Rename history can contain more than one MMD-authored recognition marker.
    // Per policy, do not downgrade a trusted holder while history is backfilled;
    // the strongest MMD-authored marker wins: Black Card > SVIP > VIP.
    candidates.sort((a, b) => FAST_TRUST_RANK[b.tier] - FAST_TRUST_RANK[a.tier]);
    const winner = candidates[0];
    return {
      tier: winner.tier,
      label: FAST_TRUST_LABEL[winner.tier],
      displayName: displayNameFromRenamedName(winner.renamedName),
      source: FAST_TRUST_SOURCE,
      evidenceCount: candidates.length,
      membershipStart: todayDate(),
      membershipExpiresAt: addYearsDate(todayDate(), FAST_TRUST_DURATION_YEARS),
      reason: "trusted_line_oa_renamed_name",
      knownCanonicalClient,
    };
  } catch (error) {
    console.warn({ event: "fast_trust_lookup_error", component: "auth-worker", failure_class: safeFailure(error) });
    return { tier: null, reason: "fast_trust_lookup_unavailable", lookupUnavailable: true };
  }
}

export async function notifyImpossibleGuestAlert(env = {}, input = {}) {
  const secret = String(env.AUTH_SERVICE_AUTH_TO_TELEGRAM || "").trim();
  const service = env.TELEGRAM_ACCESS_RECONCILER;
  const chatId = String(env.MY_MMD_ALERT_CHAT_ID || "").trim();
  const threadId = Number(env.MY_MMD_ALERT_THREAD_ID || 0);
  if (!secret || !service?.fetch || !chatId) {
    return { ok: false, reason: "my_mmd_alert_not_configured" };
  }

  const tier = String(input.tier || "protected").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 40);
  const route = String(input.route || "").replace(/[\r\n]/g, "").slice(0, 160);
  const reason = String(input.reason || "").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 80);
  const text = [
    "🚨 MY MMD impossible Guest state prevented",
    "Invariant: LINE verified + protected marker must never resolve to Guest.",
    `Tier: ${tier || "protected"}`,
    `Route: ${route || "unknown"}`,
    `Reason: ${reason || "protected_marker_guest_prevented"}`,
    "Action: response was recovered automatically; review resolver trace and Fast Trust evidence.",
  ].join("\n");

  const response = await service.fetch(new Request("https://telegram-worker/telegram/internal/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      flow: MY_MMD_ALERT_FLOW,
      chat_id: chatId,
      ...(Number.isInteger(threadId) && threadId > 0 ? { message_thread_id: threadId } : {}),
      text,
    }),
  }));
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.telegram?.ok !== true) {
    return {
      ok: false,
      reason: String(body?.error || body?.telegram?.error || `telegram_http_${response.status}`).slice(0, 160),
    };
  }
  return { ok: true };
}

async function fastTrustStatusResponse(firstResponse, firstPayload, fastTrust) {
  const payload = {
    ...firstPayload,
    data: {
      ...firstPayload.data,
      member_exists: true,
      fast_trust: true,
      tier: fastTrust.label,
      tier_source: FAST_TRUST_SOURCE,
      membership_start: fastTrust.membershipStart,
      membership_expires_at: fastTrust.membershipExpiresAt,
      active_through: fastTrust.membershipExpiresAt,
      history_recovery_state: "pending",
    },
  };
  return replaceJsonResponse(firstResponse, payload, fastTrust);
}

async function fastTrustProfileResponse(firstResponse, firstPayload, lineUserId, fastTrust) {
  const existing = firstPayload?.data?.member_exists === true && firstPayload?.data?.profile
    ? firstPayload.data.profile
    : null;
  const memberId = firstPayload?.data?.member_id
    ? String(firstPayload.data.member_id).trim().slice(0, 160)
    : await syntheticFastTrustMemberId(lineUserId);
  const profile = overlayFastTrustProfile(existing, {
    ...fastTrust,
    memberId,
  });
  const payload = {
    ...firstPayload,
    data: {
      ...firstPayload.data,
      member_exists: true,
      member_id: memberId,
      profile,
      fast_trust: true,
      membership_start: fastTrust.membershipStart,
      membership_expires_at: fastTrust.membershipExpiresAt,
      tier_source: FAST_TRUST_SOURCE,
      history_recovery_state: "pending",
    },
  };
  return replaceJsonResponse(firstResponse, payload, fastTrust);
}

export function overlayFastTrustProfile(existingProfile, { label, displayName, memberId } = {}) {
  const existing = existingProfile && typeof existingProfile === "object" && !Array.isArray(existingProfile)
    ? existingProfile
    : {};
  if (["blocked", "suspended", "revoked", "expired", "under_review", "pending_review"].includes(existing.customer_360?.member?.membership_status || existing.membership_status)) return existing;
  const existing360 = existing.customer_360 && typeof existing.customer_360 === "object" && !Array.isArray(existing.customer_360)
    ? existing.customer_360
    : {};
  const existingMember = existing360.member && typeof existing360.member === "object" && !Array.isArray(existing360.member)
    ? existing360.member
    : {};
  const customer360 = {
    ...existing360,
    member: {
      ...existingMember,
      display_name: String(existingMember.display_name || existing.display_name || displayName || "สมาชิก MMD").slice(0, 120),
      member_id: String(existingMember.member_id || existing.member_id || memberId || "").slice(0, 160),
      tier: label,
      membership_status: "active",
      tier_source: FAST_TRUST_SOURCE,
      history_recovery_state: "pending",
    },
  };
  return {
    ...existing,
    display_name: String(existing.display_name || displayName || "สมาชิก MMD").slice(0, 120),
    member_id: String(existing.member_id || memberId || "").slice(0, 160),
    tier: label,
    membership_status: "active",
    membership_start: existing.membership_start || todayDate(),
    membership_expires_at: existing.membership_expires_at || addYearsDate(todayDate(), FAST_TRUST_DURATION_YEARS),
    active_through: existing.active_through || existing.membership_expires_at || addYearsDate(todayDate(), FAST_TRUST_DURATION_YEARS),
    points: existing.points != null && String(existing.points).trim() !== "" && Number.isFinite(Number(existing.points)) ? Number(existing.points) : null,
    points_records_count: existing.points_records_count != null && String(existing.points_records_count).trim() !== "" && Number.isInteger(Number(existing.points_records_count)) ? Number(existing.points_records_count) : null,
    payment_status: existing.payment_status || "unavailable",
    payment_history: Array.isArray(existing.payment_history) ? existing.payment_history : [],
    history: Array.isArray(existing.history) ? existing.history : [],
    tier_source: FAST_TRUST_SOURCE,
    fast_trust: true,
    history_recovery_state: "pending",
    customer_360: customer360,
  };
}

async function syntheticFastTrustMemberId(lineUserId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`mmd-fast-trust:${lineUserId}`));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `fasttrust_${hex.slice(0, 24)}`;
}

function replaceJsonResponse(response, payload, fastTrust) {
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-fast-trust", "true");
  headers.set("x-mmd-tier-source", FAST_TRUST_SOURCE);
  headers.set("x-mmd-fast-trust-tier", String(fastTrust?.tier || "").slice(0, 32));
  headers.set("x-mmd-identity-authority", "mmd-line-oa-renamed-name");
  return new Response(JSON.stringify(payload), { status: response.status, statusText: response.statusText, headers });
}

export async function recoverCanonicalMemberLineLink(env = {}, lineUserId) {
  const lineId = canonicalLineId(lineUserId);
  if (!lineId) return { linked: false, reason: "invalid_line_identity" };
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return { linked: false, reason: "airtable_unavailable" };

  const memberTable = String(env.AIRTABLE_TABLE_MEMBERS || MEMBER_TABLE);
  const clientTable = String(env.AIRTABLE_TABLE_CLIENTS || CLIENT_TABLE);
  const stagingTable = String(env.AIRTABLE_TABLE_LINE_OFC_STAGING || LEGACY_STAGING_TABLE);
  const entitlementTable = String(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE);
  const memberLineField = String(env.AIRTABLE_MEMBERS_LINE_USER_ID_FIELD || "line_id").trim();
  const memberEmailField = String(env.AIRTABLE_MEMBERS_EMAIL_FIELD || "Contact Email").trim();
  const clientLineField = String(env.AIRTABLE_CLIENTS_LINE_USER_ID_FIELD || "line_user_id").trim();
  const clientEmailFields = csvFields(env.AIRTABLE_CLIENTS_EMAIL_FIELDS || "Contact Email,email");
  const entitlementLineField = String(env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD || "line_user_id").trim();
  const entitlementEmailField = String(env.AIRTABLE_ENTITLEMENT_MEMBER_EMAIL_FIELD || "member_email").trim();
  const canonicalStagingSource = resolveFastTrustAirtableSource(env);
  const canonicalStagingFormula = fastTrustLineFormula(lineId, canonicalStagingSource);

  try {
    const canonicalStagingRead = !canonicalStagingSource.table || !canonicalStagingFormula
      ? Promise.resolve({ state: "unavailable", records: [] })
      : airtableList(env, canonicalStagingSource.table, {
        filterByFormula: canonicalStagingFormula,
        maxRecords: 20,
      }).then((records) => ({ state: "resolved", records })).catch((error) => {
        console.warn({ event: "my_mmd_canonical_staging_link_lookup_failed", failure_class: safeFailure(error) });
        return { state: "unavailable", records: [] };
      });
    const [clients, entitlements, committed, canonicalStaging] = await Promise.all([
      airtableList(env, clientTable, {
        filterByFormula: `{${clientLineField}}=${formulaString(lineId)}`,
        maxRecords: 2,
      }),
      airtableList(env, entitlementTable, {
        filterByFormula: `{${entitlementLineField}}=${formulaString(lineId)}`,
        maxRecords: 100,
      }),
      airtableList(env, stagingTable, {
        filterByFormula: `AND({line_user_id}=${formulaString(lineId)},{match_type}=${formulaString(COMMITTED_LINE_MATCH_TYPE)},{decision}=${formulaString(COMMITTED_LINE_DECISION)},{review_status}=${formulaString(COMMITTED_LINE_REVIEW_STATUS)})`,
        maxRecords: 3,
      }),
      canonicalStagingRead,
    ]);

    if (clients.length > 1) return { linked: false, reason: "client_line_ambiguous" };

    const candidateEmails = new Set();
    if (clients.length === 1) addClientEmails(candidateEmails, clients[0], clientEmailFields);
    for (const entitlement of entitlements) addEmail(candidateEmails, entitlement?.fields?.[entitlementEmailField]);

    const canonicalClientIds = canonicalStagingClientRecordIds(canonicalStaging.records, lineId, canonicalStagingSource);
    if (canonicalClientIds.invalid) return { linked: false, reason: "canonical_staging_client_invalid" };
    if (canonicalClientIds.ambiguous) return { linked: false, reason: "canonical_staging_client_ambiguous" };
    const committedClientIds = committedClientRecordIds(committed, lineId);
    if (committedClientIds.ambiguous) return { linked: false, reason: "committed_line_ambiguous" };
    if (canonicalClientIds.id && committedClientIds.id && canonicalClientIds.id !== committedClientIds.id) {
      return { linked: false, reason: "canonical_staging_client_conflict" };
    }
    const linkedClientId = canonicalClientIds.id || committedClientIds.id;
    const knownClients = new Map(clients.map((record) => [record.id, record]));
    if (linkedClientId) {
      if (clients[0]?.id && String(clients[0].id) !== linkedClientId) {
        return { linked: false, reason: "client_line_conflict" };
      }
      const linkedClients = await airtableList(env, clientTable, {
        filterByFormula: `RECORD_ID()=${formulaString(linkedClientId)}`,
        maxRecords: 2,
      });
      if (linkedClients.length !== 1 || String(linkedClients[0]?.id || "") !== linkedClientId) {
        return { linked: false, reason: canonicalClientIds.id ? "canonical_staging_client_missing" : "committed_client_missing" };
      }
      const linkedLine = String(linkedClients[0]?.fields?.[clientLineField] || "").trim();
      if (linkedLine && linkedLine !== lineId) {
        return { linked: false, reason: canonicalClientIds.id ? "canonical_staging_client_line_conflict" : "committed_client_line_conflict" };
      }
      addClientEmails(candidateEmails, linkedClients[0], clientEmailFields);
      knownClients.set(linkedClientId, linkedClients[0]);
    }

    if (canonicalStaging.state === "resolved"
      && ![clients, entitlements, committed, canonicalStaging.records].some((records) => records.length)) {
      return { linked: false, reason: NO_PRIOR_IDENTITY };
    }

    if (canonicalStaging.state === "resolved" && !entitlements.length && !committed.length) {
      const blockedBy = chatContactBlocker({ rows: canonicalStaging.records, clients: [...knownClients.values()], lineId, source: canonicalStagingSource });
      console.info({ event: "my_mmd_signup_chat_contact", component: "auth-worker", cleared: !blockedBy, blocked_by: blockedBy || null });
      if (!blockedBy) {
        // An email given in chat that belongs to a Member still goes to review.
        const contactEmails = new Set(candidateEmails);
        for (const record of canonicalStaging.records) addEmail(contactEmails, record.fields.Email);
        for (const contactEmail of contactEmails) {
          const known = await airtableList(env, memberTable, {
            filterByFormula: `LOWER({${memberEmailField}})=${formulaString(contactEmail)}`,
            maxRecords: 1,
          });
          if (known.length) return { linked: false, reason: "owner_review_required" };
        }
        return { linked: false, reason: NO_PRIOR_IDENTITY };
      }
    }

    if (candidateEmails.size !== 1) {
      if (canonicalStaging.state !== "resolved") return { linked: false, reason: "canonical_staging_unavailable" };
      return { linked: false, reason: candidateEmails.size > 1 ? "canonical_email_ambiguous" : "canonical_email_missing" };
    }
    const email = candidateEmails.values().next().value;

    const members = await airtableList(env, memberTable, {
      filterByFormula: `LOWER({${memberEmailField}})=${formulaString(email)}`,
      maxRecords: 2,
    });
    if (members.length !== 1) {
      return { linked: false, reason: members.length > 1 ? "member_email_ambiguous" : "member_email_missing" };
    }

    const member = members[0];
    const existingLine = String(member?.fields?.[memberLineField] || "").trim();
    if (existingLine && existingLine !== lineId) return { linked: false, reason: "member_line_conflict" };
    // These email joins are recovery hints, not proof that this LINE subject
    // owns the Member. Do not create a link or certify an existing link whose
    // provenance may be the same email-only recovery. Existing members resolved
    // by the normal reader never enter this recovery branch.
    return { linked: false, reason: "owner_review_required" };
  } catch (error) {
    console.warn({ event: "my_mmd_line_identity_recovery_failed", failure_class: safeFailure(error) });
    return { linked: false, reason: "identity_recovery_unavailable" };
  }
}

function committedClientRecordIds(records, lineUserId) {
  const ids = new Set();
  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || {};
    if (String(fields.line_user_id || "").trim() !== lineUserId) continue;
    if (String(fields.match_type || "").trim() !== COMMITTED_LINE_MATCH_TYPE) continue;
    if (String(fields.decision || "").trim() !== COMMITTED_LINE_DECISION) continue;
    if (String(fields.review_status || "").trim() !== COMMITTED_LINE_REVIEW_STATUS) continue;
    if (fields.dry_run_only === true) continue;
    const linked = Array.isArray(fields.matched_client) ? fields.matched_client : [];
    if (linked.length > 1) return { id: "", ambiguous: true };
    const id = safeRecordId(linked[0]);
    if (id) ids.add(id);
  }
  if (ids.size > 1) return { id: "", ambiguous: true };
  return { id: ids.values().next().value || "", ambiguous: false };
}

// An exact staging Client link can narrow recovery hints, but does not prove
// that a Member located only by email belongs to the verified LINE subject.
function canonicalStagingClientRecordIds(records, lineUserId, source) {
  const ids = new Set();
  let invalid = false;
  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || {};
    if (String(fields[source?.lineUserIdField] || "").trim() !== lineUserId) continue;
    const rawLink = fields[source?.canonicalClientField];
    if (!fastTrustHasCanonicalClient(record, source)) continue;
    const linked = Array.isArray(rawLink)
      ? rawLink
      : Array.isArray(rawLink?.linkedRecordIds)
        ? rawLink.linkedRecordIds
        : [rawLink];
    if (linked.length !== 1) return { id: "", ambiguous: true, invalid: false };
    const candidate = linked[0] && typeof linked[0] === "object" ? linked[0].id : linked[0];
    const id = safeRecordId(candidate);
    if (!id) {
      invalid = true;
      continue;
    }
    ids.add(id);
  }
  if (ids.size > 1) return { id: "", ambiguous: true, invalid: false };
  return { id: ids.values().next().value || "", ambiguous: false, invalid };
}

function addClientEmails(set, record, fields) {
  for (const field of fields) addEmail(set, record?.fields?.[field]);
}
function addEmail(set, value) {
  const email = normalizeEmail(value);
  if (email) set.add(email);
}
function csvFields(value) {
  return String(value || "").split(",").map((item) => item.trim()).filter(Boolean);
}
function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}
function canonicalLineId(value) {
  const id = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}
function safeRecordId(value) {
  const id = String(value || "").trim();
  return /^rec[A-Za-z0-9]{6,32}$/.test(id) ? id : "";
}
function formulaString(value) {
  return `'${String(value || "").replace(/'/g, "\\'")}'`;
}
function safeFailure(error) {
  return String(error?.message || error || "unknown").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80) || "unknown";
}

function todayDate() { return new Date().toISOString().slice(0, 10); }
function addYearsDate(value, years) {
  const date = new Date(`${String(value || "").slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return null;
  date.setUTCFullYear(date.getUTCFullYear() + Number(years || 0));
  return date.toISOString().slice(0, 10);
}

async function jsonPayload(response) {
  if (!(response instanceof Response)) return null;
  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return null;
  return response.clone().json().catch(() => null);
}
function withRecoveryHeader(response, state) {
  const headers = new Headers(response.headers);
  headers.set("x-mmd-line-identity-recovery", String(state || "unresolved").slice(0, 80));
  headers.set("x-mmd-identity-authority", "member-link-review");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function airtableList(env, tableName, params = {}) {
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableName)}`);
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  const init = { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" } };
  const response = env.AIRTABLE_HTTP?.fetch
    ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init))
    : await fetch(url.toString(), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.records)) throw new Error(`airtable_${response.status || "malformed"}`);
  return data.records;
}
