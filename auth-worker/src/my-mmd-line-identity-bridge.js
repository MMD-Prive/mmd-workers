import currentWorker from "./my-mmd-runtime-index.js";
import { withRequestReads } from "../../shared/airtable-request-reads.mjs";
import { chatContactBlocker } from "./signup-chat-contact.js";
import {
  fastTrustHasCanonicalClient,
  fastTrustLineFormula,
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
const NO_PRIOR_IDENTITY = "no_prior_identity";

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

    // A level comes only from an entitlement row. Without one, keep the read-only
    // recovery hints for owner review; the owner's LINE rename decides nothing.
    if (firstPayload.data.member_exists !== false) {
      return firstResponse;
    }

    const recovery = await recoverCanonicalMemberLineLink(env, lineUserId);
    // A new customer has nothing to recover. The hint would block their signup.
    if (recovery.reason === NO_PRIOR_IDENTITY) return firstResponse;
    return withRecoveryHeader(firstResponse, recovery.reason || "unresolved");
  },

  scheduled(controller, env, ctx) {
    if (typeof currentWorker.scheduled === "function") return currentWorker.scheduled(controller, env, ctx);
  },
};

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
