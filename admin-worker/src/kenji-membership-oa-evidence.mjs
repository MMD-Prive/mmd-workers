import { notificationDigest } from "../../shared/payment-notification-outbox.mjs";
import { validRecipient } from "../../shared/owner-membership-line.mjs";

// Read a single server-side snapshot. No browser-supplied tags, room IDs,
// legacy imports or outbox-only summaries can establish OA eligibility.
const MAX_AGE_MS = 30_000;
const excluded = /(?:^|[^\p{L}\p{N}_])#?(?:block|ban)(?![\p{L}\p{N}_])/iu;
const normalizeTag = tag => tag.normalize("NFKC").replace(/\p{Cf}/gu, "").trim();

const sameRecipient = (row, target) =>
  row?.oa === target.oa && row.line_user_id === target.line_user_id &&
  row.member === target.member && row.client === target.client &&
  row.qa_link_sha256 === target.qa_link_sha256;

// The trusted binding must scope manual history to this membership result,
// including uncertain/failed sends. Missing pages or unclassified attempts
// are not evidence of an empty history. Never return raw tags or messages.
export async function readMembershipOaEvidence(feed, target, inboxOnly) {
  // Split sources are diagnostic only, never inputs to a write or sender.
  const qa = target.qa_link_sha256 !== undefined;
  const split = inboxOnly?.liveOnly === true && (qa || typeof feed?.read !== "function") &&
    typeof feed?.readContact === "function";
  if (!split && (qa || typeof feed?.read !== "function")) {
    const error = "live_oa_evidence_unavailable";
    if (!inboxOnly || inboxOnly.liveOnly) return { error };
    const inbox = await readMembershipInbox(inboxOnly.list, target, inboxOnly.paymentId, inboxOnly.readContexts)
      .catch(() => ({ state: "unverified" }));
    return { error, inbox };
  }
  if (!validRecipient(target.line_user_id) || !target.member || !target.client || !target.payment_ref) {
    return { error: "oa_identity_unverified" };
  }
  // A new envelope must not make a cached contact or history current again.
  const startedAt = Date.now();
  const readId = crypto.randomUUID();
  const scope = { ...target, read_id: readId };
  const snapshot = split ? await feed.readContact({ ...scope }) : await feed.read(scope);
  let now = Date.now();
  const fresh = stamp => Number.isSafeInteger(stamp) && stamp >= startedAt &&
    stamp <= now && now - stamp < MAX_AGE_MS;
  if (snapshot?.source !== "line_oa_live" || snapshot.read_id !== readId || !fresh(snapshot.checked_at)) {
    return { error: "live_oa_evidence_unavailable" };
  }

  const { provider, contacts } = snapshot;
  const contact = Array.isArray(contacts) && contacts.length === 1 ? contacts[0] : null;
  if (!sameRecipient(snapshot, target) || snapshot.payment_ref !== target.payment_ref ||
      typeof provider !== "string" || !provider.trim() || provider !== snapshot.sender_provider ||
      snapshot.sender_oa !== target.oa || snapshot.identity_verified !== true || snapshot.owner_hold !== false ||
      !sameRecipient(contact, target) || contact.provider !== provider ||
      contact.identity_source !== "messaging_api_user_id" || snapshot.contacts_complete !== true ||
      snapshot.next_cursor !== null) {
    return { error: "oa_identity_unverified" };
  }

  let history = snapshot.history;
  if (split) {
    if ("history" in snapshot || !fresh(contact.checked_at)) return { error: "live_oa_evidence_unavailable" };
    try {
      if (typeof feed.readManualHistory === "function") {
        const result = await feed.readManualHistory({ ...scope, provider });
        if (result?.read_id === readId && result.source === "line_oa_live") history = result;
      }
    } catch { /* unreadable does not mean empty */ }
    now = Date.now();
    if (!fresh(snapshot.checked_at) || !fresh(contact.checked_at)) return { error: "live_oa_evidence_unavailable" };
  }
  const tags = checkTags(contact, snapshot, fresh);
  const attempts = checkHistory(history, snapshot, target, provider, fresh);
  const manual = attempts === "clear" ? "clear" : attempts === "unverified" ? "incomplete"
    : history.attempts.some(a => !["sent", "failed", "rejected"].includes(a.result)) ? "unknown" : "prior_attempt";
  const error = tags === "excluded" ? "recipient_excluded" : tags !== "clear" ? "tags_unverified"
    : attempts !== "clear" ? "prior_delivery_unresolved" : null;
  const checks = {
    contact_at: snapshot.checked_at,
    tags_at: tags === "unverified" ? null : contact.checked_at,
    history_at: attempts === "unverified" ? null : history.checked_at,
  };
  return { provider, tags, history: attempts, manual, error, checks };
}

function checkTags(contact, snapshot, fresh) {
  const { tags } = contact;
  if ("tags" in snapshot || "tags_complete" in snapshot || !fresh(contact.checked_at) ||
      contact.tags_complete !== true || contact.next_cursor !== null ||
      !Array.isArray(tags) || contact.tag_count !== tags.length) return "unverified";
  for (const raw of tags) {
    const tag = typeof raw === "string" && normalizeTag(raw);
    if (!tag) return "unverified";
    if (excluded.test(tag)) return "excluded";
  }
  return "clear";
}

function checkHistory(history, snapshot, target, provider, fresh) {
  if ("prior_attempts" in snapshot || "history_complete" in snapshot ||
      !sameRecipient(history, target) || history.provider !== provider ||
      history.payment_ref !== target.payment_ref || history.scope !== "membership_result_all_attempts" ||
      !fresh(history.checked_at) || history.includes_manual !== true || history.complete !== true ||
      history.next_cursor !== null || history.unresolved_count !== 0 ||
      !Array.isArray(history.attempts) || history.total !== history.attempts.length) return "unverified";
  // A bot reply, Outbox row or an unclassified event is not a manual
  // attempt. A mixed feed cannot prove complete manual coverage either.
  for (const a of history.attempts) {
    if (a?.channel !== "manual" || (a.payment_ref !== undefined && a.payment_ref !== target.payment_ref) ||
        (a.line_user_id !== undefined && a.line_user_id !== target.line_user_id)) return "unverified";
  }
  return history.total === 0 ? "clear" : "prior_attempt";
}

// Owner-only cross-check. These two projections come from the server, never
// from a review body. The chat key binds the observed tags to a 1:1 thread;
// it is NOT a Messaging API UID. Neither source can grant send permission.
const lineMessage = id => typeof id === "string" && /^[1-9][0-9]{0,31}$/.test(id);
const scopedRead = (row, scope) => sameRecipient(row, scope) &&
  row.payment_ref === scope.payment_ref && row.read_id === scope.read_id;

export async function readOwnerMessageLink(feed, target) {
  const unverified = { state: "unverified" };
  if (typeof feed?.readOwnerObservation !== "function") {
    return typeof feed?.readMessageIndex === "function" ? unverified : undefined;
  }
  if (target.oa !== "@mmdprive" || !validRecipient(target.line_user_id) ||
      typeof feed.readMessageIndex !== "function") return unverified;

  const start = Date.now();
  const scope = { ...target, read_id: crypto.randomUUID() };
  const view = await feed.readOwnerObservation({ ...scope });
  const seen = view?.observation;
  const incoming = seen?.incoming_ids;
  if (!scopedRead(view, scope) || view.source !== "owner_oa_manager" || view.owner_verified !== true ||
      view.sender_oa !== target.oa || !view.provider?.trim() || view.provider !== view.sender_provider ||
      seen?.oa !== target.oa || seen.chat_type !== "direct" || !seen.chat_key?.trim() ||
      !Number.isSafeInteger(seen.observed_at) || seen.observed_at <= 0 || seen.observed_at > Date.now() ||
      !Array.isArray(incoming) || !incoming.length || incoming.length > 100 ||
      !incoming.every(lineMessage) || new Set(incoming).size !== incoming.length) return unverified;

  // Query by message ID across this OA, not by UID alone: a second row on
  // another account or an ingress+group mirror must not disappear in a filter.
  const index = await feed.readMessageIndex({ ...scope, provider: view.provider, incoming_ids: [...incoming] });
  const now = Date.now();
  if (!scopedRead(index, scope) || index.source !== "console_inbox" ||
      index.provider !== view.provider || index.scope !== "oa_message_ids" ||
      ![view, index].every(r => Number.isSafeInteger(r.checked_at) &&
        r.checked_at >= start && r.checked_at <= now && now - r.checked_at < MAX_AGE_MS) ||
      seen.observed_at > view.checked_at || index.complete !== true || index.next_cursor !== null ||
      !Array.isArray(index.rows) || index.total !== index.rows.length || index.total > 2 * incoming.length ||
      !Array.isArray(index.queried_ids) || index.queried_ids.length !== incoming.length ||
      !incoming.every(id => index.queried_ids.includes(id))) return unverified;

  const matched = new Set(), replies = new Set();
  for (const row of index.rows) {
    const p = row?.metadata;
    const reply = row?.source === "line_oa";
    const id = reply ? p?.source_event_id : p?.source_message_id;
    if (!incoming.includes(id) || row.line_user_id !== target.line_user_id ||
        row.line_id !== (reply ? "outbound_" : "") + id || row.inbox_id !== "line_" + row.line_id ||
        row.oa !== target.oa || row.provider !== view.provider ||
        (row.member !== undefined && row.member !== target.member) ||
        (row.client !== undefined && row.client !== target.client) ||
        (row.payment_ref !== undefined && row.payment_ref !== target.payment_ref)) return unverified;
    if (reply) {
      if (replies.has(id) || row.status !== "done" || p.schema !== "mmd.kenji_line_conversation_history.v1" ||
          p.direction !== "outbound" || p.actual_sent !== true || p.delivery_status !== "sent") return unverified;
      replies.add(id);
      continue;
    }
    // Older inbound records omit source_type. Only the exact same incoming
    // ID on the Owner-observed direct thread disambiguates these legacy rows.
    if (matched.has(id) || row.source !== "line" || p.source_channel !== "line" ||
        p.source_user_id !== target.line_user_id || "source_group_id" in p || "source_room_id" in p ||
        ("source_type" in p && p.source_type !== "user") ||
        ("direction" in p && p.direction !== "inbound")) return unverified;
    matched.add(id);
  }
  // Hash only AFTER exact matching. Short references are display-only.
  if (!matched.size) return { ...unverified, kenji_replies: replies.size };
  const references = await Promise.all([...matched].sort().slice(0, 3).map(async id =>
    (await notificationDigest(id)).slice(0, 12)));
  const link = { provider: view.provider, state: "matched", matched: matched.size, references, kenji_replies: replies.size,
    observed_at: seen.observed_at };
  const tags = seen.tags;
  if (tags?.chat_key !== seen.chat_key || !Array.isArray(tags?.values) || tags.values.length > 100 ||
      !tags.values.every(v => typeof v === "string" && v.length <= 128 && normalizeTag(v))) return link;
  const values = tags.values.map(normalizeTag);
  const allowed = ["#Test", "#block", "#ban"];
  // Never echo arbitrary labels. Partial observations can warn but cannot clear.
  return { ...link, owner_tags: {
    seen: allowed.filter(tag => values.some(v => v.toLowerCase() === tag.toLowerCase())),
    exclusion: values.some(tag => excluded.test(tag)),
    complete: tags.complete === true && tags.next_cursor === null && tags.total === values.length,
  } };
}

// Only ask Airtable for IDs. Match the compact, flat JSON emitted by the
// ingress writers; never request payload_json, message text or group IDs.
// Missing/ambiguous context is *not* a private conversation.
const inboxTable = "tblFHmfpB2TTrzO2e";
const recordId = value => typeof value === "string" && /^rec[a-zA-Z0-9]{14}$/.test(value);
export async function readInboxContexts({ base, token }, uid, duplicates) {
  if (!validRecipient(uid)) throw Error("invalid_uid");
  const has = text => "FIND('" + text + "',{payload_json})";
  const key = name => has('"' + name + '"');
  const one = name => "NOT(REGEX_MATCH({payload_json},'\"" + name + "\".*\"" + name + "\"'))";
  const fixed = [
    '{line_user_id}="' + uid + '"', '{source}="line"',
    "REGEX_MATCH({line_id}&'','^[0-9]{1,32}$')",
    "REGEX_MATCH({payload_json},'^[{][^{}]*[}]$')",
    has('"source_channel":"line"'), has('"source_user_id":"' + uid + '"'),
    "FIND('\"source_message_id\":\"'&{line_id}&'\"',{payload_json})",
    ...["source_channel","source_user_id","source_message_id","source_type","source_group_id"].map(one),
    "NOT(" + key("source_room_id") + ")",
  ];
  const noGroup = "NOT(" + key("source_group_id") + ")";
  const filters = {
    group: [has('"source_type":"group"'), "REGEX_MATCH({payload_json},'\"source_group_id\":\"C[0-9a-fA-F]{32}\"')"],
    direct: [has('"source_type":"user"'), noGroup],
  };
  if (duplicates) filters.generic = ["NOT(" + key("source_type") + ")", noGroup, has('"received_at":"')];
  const contexts = new Map();
  for (const [kind, predicates] of Object.entries(filters)) {
    const params = new URLSearchParams({
      pageSize: "100", maxRecords: "100", "fields[]": "line_id",
      filterByFormula: "AND(" + [...fixed, ...predicates].join(",") + ")",
    });
    const res = await fetch("https://api.airtable.com/v0/" + encodeURIComponent(base) + "/" + inboxTable + "?" + params, {
      method: "GET", redirect: "error", headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error("context_unavailable");
    const result = await res.json();
    if (result.offset || !Array.isArray(result.records) || result.records.length >= 100) throw Error("context_incomplete");
    for (const row of result.records) {
      if (!recordId(row.id) || contexts.has(row.id)) throw Error("ambiguous_context");
      contexts.set(row.id, { kind, message: row.fields?.line_id });
    }
  }
  return contexts;
}

// Partial, read-only evidence. Inbox rows do NOT establish the current OA
// contact, live tag set, manual attempts, owner approval or permission to send.
export async function readMembershipInbox(list, target, paymentId, readContexts) {
  const unavailable = { state: "unverified" };
  if (target?.oa !== "@mmdprive" || !validRecipient(target.line_user_id) ||
      ![target.client, target.member].every(v => typeof v === "string" && /^rec[a-zA-Z0-9]{14}$/.test(v))) {
    return unavailable;
  }
  const fields = ["line_user_id", "source", "inbox_id", "line_id", "linked_member",
    "Canonical Client", "linked_payment", "legacy_tags"];
  const rows = await list(inboxTable, "line_user_id", target.line_user_id, 100, fields);
  if (!Array.isArray(rows) || !rows.length || rows.length >= 100) return unavailable;
  const matches = (ids, id) => ids === undefined || (Array.isArray(ids) && ids.length === 1 && ids[0] === id);
  const byMessage = new Map(), ids = new Map();
  let exclusionHint = false;
  for (const row of rows) {
    const f = row.fields;
    if (f?.line_user_id !== target.line_user_id || !["line", "line_oa"].includes(f.source) ||
        typeof f.line_id !== "string" || !f.line_id || f.inbox_id !== "line_" + f.line_id ||
        !matches(f.linked_member, target.member) || !matches(f["Canonical Client"], target.client)) return unavailable;
    if (typeof f.legacy_tags === "string" && excluded.test(normalizeTag(f.legacy_tags))) exclusionHint = true;
    if (recordId(row.id)) {
      if (ids.has(row.id)) return unavailable;
      ids.set(row.id, f);
    }
    if (!byMessage.has(f.inbox_id)) byMessage.set(f.inbox_id, []);
    byMessage.get(f.inbox_id).push(row);
  }
  const conflict = { ...unavailable, reason: "duplicate_inbox_id", legacy_exclusion_hint: exclusionHint };
  const duplicates = rows.length !== byMessage.size;
  const inbound = f => f?.source === "line" && !f.line_id.startsWith("outbound_");
  if (!rows.some(row => inbound(row.fields))) return duplicates ? conflict : unavailable;
  let contexts = new Map();
  if (readContexts && ids.size === rows.length) {
    try {
      contexts = await readContexts(target.line_user_id, duplicates);
      for (const [id, context] of contexts) {
        const f = ids.get(id);
        if (!inbound(f) || context.message !== f.line_id || !/^[0-9]{1,32}$/.test(f.line_id)) return unavailable;
      }
    } catch {
      return duplicates ? conflict : { ...unavailable, reason: "context_unavailable", legacy_exclusion_hint: exclusionHint };
    }
  }
  let direct = 0, groups = 0, unknown = 0, combined = 0, linked = false;
  for (const records of byMessage.values()) {
    const f = records[0].fields;
    const kinds = records.map(r => contexts.get(r.id)?.kind);
    if (records.length > 1) {
      // Only a proven group ingress + its generic mirror. Never upgrade a
      // generic row to 1:1, even when UID and message ID are identical.
      if (records.length !== 2 || !kinds.includes("group") || !kinds.includes("generic") ||
          !records.every(r => r.fields["Canonical Client"]?.[0] === target.client) ||
          ["linked_payment", "linked_member"].some(k => JSON.stringify(f[k]) !== JSON.stringify(records[1].fields[k])) ||
          (f.linked_payment !== undefined && (!recordId(paymentId) || !matches(f.linked_payment, paymentId)))) return conflict;
      combined++;
    }
    if (!inbound(f)) continue;
    if (kinds.includes("group")) groups++;
    else if (kinds[0] === "direct") {
      direct++;
      if (recordId(paymentId) && f.linked_payment !== undefined && matches(f.linked_payment, paymentId)) linked = true;
    } else unknown++;
  }
  return { state: direct ? "uid_observed" : "unverified", direct, groups, unknown, combined,
    payment_link_observed: linked, legacy_exclusion_hint: exclusionHint };
}
