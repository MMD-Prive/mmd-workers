// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/shared/payment-notification-outbox.mjs
var LEASE_MS = 5 * 6e4;
var MAX_AGE_MS = 23 * 36e5;
async function notificationDigest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/admin-worker/src/kenji-membership-qa.mjs
var isQaRef = (ref) => typeof ref === "string" && /^pay_qaonly_[0-9a-f]{16}$/.test(ref);
var linked = (links, expected) => Array.isArray(links) && links.length === 1 && typeof links[0] === "string" && /^rec[A-Za-z0-9]{14}$/.test(links[0]) && links[0] === expected;
async function readMembershipQa(env, ref) {
  const map = env.PRIVATE_QA_CLIENT_BY_SUBJECT;
  const bucket = env.QA_STORAGE;
  if (!isQaRef(ref) || env.QA_ENABLED !== "true" || env.PRIVATE_HANDOFF_QA !== "true" || env.LINE_KENJI_MODEL_ENABLED !== void 0 && env.LINE_KENJI_MODEL_ENABLED !== "false" || !bucket?.get || bucket === env.LINE_SLIP_EVIDENCE || !map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length !== 1) {
    return { error: "qa_source_unavailable" };
  }
  const [[uid, client]] = Object.entries(map);
  if (!/^U[a-f0-9]{32}$/.test(uid) || client !== "qa-private-line-second-fixture") {
    return { error: "qa_identity_unverified" };
  }
  const account = await notificationDigest("kenji-cta/checkout/v2:" + await notificationDigest(uid));
  const link = await notificationDigest(JSON.stringify(["kenji-oa-qa/v1", uid, client]));
  const key = "qa/membership-oa-review/v1/" + account + "/" + ref + ".json";
  const object = await bucket.get(key);
  if (!object) return { error: "qa_fixture_missing" };
  const invalid = { error: "qa_fixture_invalid" };
  if (object.key !== key || !Number.isSafeInteger(object.size) || object.size < 1 || object.size > 8192 || object.range !== void 0) return invalid;
  const raw = await object.text();
  if (new TextEncoder().encode(raw).length !== object.size) return invalid;
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (data?.schema !== "mmd.kenji.qa.membership-oa-review.v1" || data.environment !== "isolated-qa" || data.synthetic !== true || data.scope !== "membership_review_only" || data.accountKey !== account || data.qa_link_sha256 !== link || data.payment_ref !== ref || data.model_enabled !== false || data.send_enabled !== false || data.apply_entitlement !== false || data.settle_payment !== false || data.manual_history_verified !== false || data.tags_verified !== false) return invalid;
  const p = data.payment?.fields, e = data.entitlement?.fields;
  if (!p || !e || p.payment_ref !== ref || p["Payment Reference"] !== ref || p["Package Code"] !== "premium" || p["Payment Status"] !== "Paid" || p["Verification Status"] !== "Verified" || e.payment_ref !== ref || e.entitlement_id !== "qa-only-" + ref || e.source_ref !== "payment:" + ref || e.package_code !== "premium" || e.capability !== "private_premium" || e.access_status !== "active" || e.member_status !== "active" || e.member_lifecycle_status !== "active" || e.benefit_reversed_at != null || "line_user_id" in e || "line_user_id" in p || !linked(p.Client, e.client?.[0]) || !linked(e.client, p.Client[0]) || !linked(p.Member, e.member?.[0]) || !linked(e.member, p.Member[0]) || e.member[0] === e.client[0]) return invalid;
  const dates = [e.start_at, e.updated_at, e.expire_at];
  const now = Date.now();
  if (!dates.every((d) => typeof d === "string" && Number.isFinite(Date.parse(d)) && new Date(d).toISOString() === d) || Date.parse(e.start_at) > Date.parse(e.updated_at) || Date.parse(e.updated_at) > now || Date.parse(e.expire_at) <= now) return invalid;
  return { target: {
    oa: "@mmdprive",
    line_user_id: uid,
    client: e.client[0],
    member: e.member[0],
    payment_ref: ref,
    qa_link_sha256: link
  } };
}

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/shared/owner-membership-line.mjs
var validRecipient = (value) => typeof value === "string" && /^U[0-9a-f]{32}$/.test(value);

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/shared/line-do-not-contact.mjs
var excluded = /(?:^|[^\p{L}\p{N}_])#?(?:block|ban|spam)(?![\p{L}\p{N}_])/iu;
var normalizeTag = (tag) => tag.normalize("NFKC").replace(/\p{Cf}/gu, "").trim();
var digest = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
var reasons = /* @__PURE__ */ new Set(["qa_spam_hold", "block", "ban", "spam", "owner"]);
var subjectKey = (uid) => "dnc:@mmdprive:v1:" + uid;
var roomKey = (room) => "dnc:@mmdprive:room:v1:" + room;
function registry(list, now = Date.now()) {
  if (list?.schema !== "mmd.line.dnc.v1" || list.oa !== "@mmdprive" || !Number.isSafeInteger(list.revision) || list.revision < 1 || !["incomplete", "complete"].includes(list.coverage) || !Array.isArray(list.entries) || !Array.isArray(list.room_holds)) return null;
  const keys = /* @__PURE__ */ new Set(), rooms = /* @__PURE__ */ new Set(), possible = /* @__PURE__ */ new Set();
  for (const row of list.entries) {
    if (!digest(row?.subject_sha256) || keys.has(row.subject_sha256) || !reasons.has(row.reason) || typeof row.recorded_on !== "string" || !/^\d{4}-\d\d-\d\d$/.test(row.recorded_on)) return null;
    keys.add(row.subject_sha256);
    if ("room_sha256" in row) {
      if (!digest(row.room_sha256) || rooms.has(row.room_sha256)) return null;
      rooms.add(row.room_sha256);
    }
  }
  for (const row of list.room_holds) {
    if (!digest(row?.room_sha256) || rooms.has(row.room_sha256) || !Array.isArray(row.signals) || !row.signals.length || !row.signals.every((t) => ["spam", "block", "#block", "ban", "#ban"].includes(t))) return null;
    rooms.add(row.room_sha256);
    if ("possible_subject_sha256" in row) {
      if (!digest(row.possible_subject_sha256) || !Number.isSafeInteger(row.message_matches) || row.message_matches < 1) return null;
      possible.add(row.possible_subject_sha256);
    }
  }
  const stamp = typeof list.reviewed_at === "string" && list.reviewed_at.endsWith("Z") ? Date.parse(list.reviewed_at) : NaN;
  const complete = !list.room_holds.length && list.coverage === "complete" && stamp <= now && now - stamp < 3e4;
  return { keys, rooms, possible, complete };
}
function exclusionState(index, subject, room, contact) {
  if (contact?.spam === true || index?.keys.has(subject) || index?.rooms.has(room)) return "excluded";
  if (Array.isArray(contact?.tags) && contact.tags.some((t) => typeof t === "string" && excluded.test(normalizeTag(t)))) return "excluded";
  if (contact?.spam !== false || !digest(subject) || !index?.complete || index.possible.has(subject))
    return "unverified";
  return "clear";
}

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/admin-worker/src/kenji-membership-oa-evidence.mjs
var MAX_AGE_MS2 = 3e4;
var sameRecipient = (row, target) => row?.oa === target.oa && row.line_user_id === target.line_user_id && row.member === target.member && row.client === target.client && row.qa_link_sha256 === target.qa_link_sha256;
async function readMembershipOaEvidence(feed, target, inboxOnly) {
  const qa = target.qa_link_sha256 !== void 0;
  const split = inboxOnly?.liveOnly === true && (qa || typeof feed?.read !== "function") && typeof feed?.readContact === "function";
  if (!split && (qa || typeof feed?.read !== "function")) {
    const error2 = "live_oa_evidence_unavailable";
    if (!inboxOnly || inboxOnly.liveOnly) return { error: error2 };
    const inbox = await readMembershipInbox(inboxOnly.list, target, inboxOnly.paymentId, inboxOnly.readContexts).catch(() => ({ state: "unverified" }));
    return { error: error2, inbox };
  }
  if (!validRecipient(target.line_user_id) || !target.member || !target.client || !target.payment_ref) {
    return { error: "oa_identity_unverified" };
  }
  const startedAt = Date.now();
  const readId = qa && inboxOnly?.readId ? inboxOnly.readId : crypto.randomUUID();
  const scope = { ...target, read_id: readId };
  const snapshot = split ? await feed.readContact({ ...scope }) : await feed.read(scope);
  let now = Date.now();
  const fresh = (stamp) => Number.isSafeInteger(stamp) && stamp >= startedAt && stamp <= now && now - stamp < MAX_AGE_MS2;
  if (snapshot?.source !== "line_oa_live" || snapshot.read_id !== readId || !fresh(snapshot.checked_at)) {
    return { error: "live_oa_evidence_unavailable" };
  }
  const { provider, contacts } = snapshot;
  const contact = Array.isArray(contacts) && contacts.length === 1 ? contacts[0] : null;
  if (!sameRecipient(snapshot, target) || snapshot.payment_ref !== target.payment_ref || typeof provider !== "string" || !provider.trim() || provider !== snapshot.sender_provider || snapshot.sender_oa !== target.oa || snapshot.identity_verified !== true || snapshot.owner_hold !== false || !sameRecipient(contact, target) || contact.provider !== provider || contact.identity_source !== "messaging_api_user_id" || snapshot.contacts_complete !== true || snapshot.next_cursor !== null) {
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
    } catch {
    }
    now = Date.now();
    if (!fresh(snapshot.checked_at) || !fresh(contact.checked_at)) return { error: "live_oa_evidence_unavailable" };
  }
  let index;
  try {
    const subject = await notificationDigest(subjectKey(target.line_user_id));
    const room = typeof snapshot.chat_key === "string" ? await notificationDigest(roomKey(snapshot.chat_key)) : null;
    const list = await feed.readDoNotContact?.();
    index = exclusionState(registry(list), subject, room, contact);
  } catch {
    index = "unverified";
  }
  now = Date.now();
  if (!fresh(snapshot.checked_at)) return { error: "live_oa_evidence_unavailable" };
  const rawTags = checkTags(contact, snapshot, fresh);
  const tags = index === "excluded" || rawTags === "excluded" ? "excluded" : index === "clear" && rawTags === "clear" ? "clear" : "unverified";
  const attempts = checkHistory(history, snapshot, target, provider, fresh);
  const manual = attempts === "clear" ? "clear" : attempts === "unverified" ? "incomplete" : history.attempts.some((a) => !["sent", "failed", "rejected"].includes(a.result)) ? "unknown" : "prior_attempt";
  const error = tags === "excluded" ? "recipient_excluded" : tags !== "clear" ? "tags_unverified" : attempts !== "clear" ? "prior_delivery_unresolved" : null;
  const checks = {
    contact_at: snapshot.checked_at,
    tags_at: tags === "unverified" ? null : contact.checked_at,
    history_at: attempts === "unverified" ? null : history.checked_at
  };
  // Never infer a success from an aggregate, an unscoped row or a bot reply.
  const row = attempts === "prior_attempt" && history.attempts.length === 1 ? history.attempts[0] : null;
  const scoped = row?.channel === "manual" && row.payment_ref === target.payment_ref && row.line_user_id === target.line_user_id;
  const manual_outcome = !scoped ? null : row.result === "sent" ? "sent" :
    ["failed", "rejected"].includes(row.result) ? "failed" : "unknown";
  return { provider, tags, history: attempts, manual, manual_outcome, error, checks };
}
function checkTags(contact, snapshot, fresh) {
  const { tags } = contact;
  if ("tags" in snapshot || "tags_complete" in snapshot || !fresh(contact.checked_at) || contact.tags_complete !== true || contact.next_cursor !== null || !Array.isArray(tags) || contact.tag_count !== tags.length) return "unverified";
  for (const raw of tags) {
    const tag = typeof raw === "string" && normalizeTag(raw);
    if (!tag) return "unverified";
    if (excluded.test(tag)) return "excluded";
  }
  return "clear";
}
function checkHistory(history, snapshot, target, provider, fresh) {
  if ("prior_attempts" in snapshot || "history_complete" in snapshot || !sameRecipient(history, target) || history.provider !== provider || history.payment_ref !== target.payment_ref || history.scope !== "membership_result_all_attempts" || !fresh(history.checked_at) || history.includes_manual !== true || history.complete !== true || history.next_cursor !== null || history.unresolved_count !== 0 || !Array.isArray(history.attempts) || history.total !== history.attempts.length) return "unverified";
  for (const a of history.attempts) {
    if (a?.channel !== "manual" || a.payment_ref !== void 0 && a.payment_ref !== target.payment_ref || a.line_user_id !== void 0 && a.line_user_id !== target.line_user_id) return "unverified";
  }
  return history.total === 0 ? "clear" : "prior_attempt";
}
var lineMessage = (id) => typeof id === "string" && /^[1-9][0-9]{0,31}$/.test(id);
var scopedRead = (row, scope) => sameRecipient(row, scope) && row.payment_ref === scope.payment_ref && row.read_id === scope.read_id;
async function readOwnerMessageLink(feed, target, readId = crypto.randomUUID()) {
  const unverified = { state: "unverified" };
  if (typeof feed?.readOwnerObservation !== "function") {
    return typeof feed?.readMessageIndex === "function" ? unverified : void 0;
  }
  if (target.oa !== "@mmdprive" || !validRecipient(target.line_user_id) || typeof feed.readMessageIndex !== "function") return unverified;
  const start = Date.now();
  const scope = { ...target, read_id: readId };
  const view = await feed.readOwnerObservation({ ...scope });
  const seen = view?.observation;
  const incoming = seen?.incoming_ids;
  if (!scopedRead(view, scope) || view.source !== "owner_oa_manager" || view.owner_verified !== true || view.sender_oa !== target.oa || !view.provider?.trim() || view.provider !== view.sender_provider || seen?.oa !== target.oa || seen.chat_type !== "direct" || !seen.chat_key?.trim() || !Number.isSafeInteger(seen.observed_at) || seen.observed_at <= 0 || seen.observed_at > Date.now() || !Array.isArray(incoming) || !incoming.length || incoming.length > 100 || !incoming.every(lineMessage) || new Set(incoming).size !== incoming.length) return unverified;
  const index = await feed.readMessageIndex({ ...scope, provider: view.provider, incoming_ids: [...incoming] });
  const now = Date.now();
  if (!scopedRead(index, scope) || index.source !== "console_inbox" || index.provider !== view.provider || index.scope !== "oa_message_ids" || ![view, index].every((r) => Number.isSafeInteger(r.checked_at) && r.checked_at >= start && r.checked_at <= now && now - r.checked_at < MAX_AGE_MS2) || seen.observed_at > view.checked_at || index.complete !== true || index.next_cursor !== null || !Array.isArray(index.rows) || index.total !== index.rows.length || index.total > 2 * incoming.length || !Array.isArray(index.queried_ids) || index.queried_ids.length !== incoming.length || !incoming.every((id) => index.queried_ids.includes(id))) return unverified;
  const matched = /* @__PURE__ */ new Set(), replies = /* @__PURE__ */ new Set();
  for (const row of index.rows) {
    const p = row?.metadata;
    const reply = row?.source === "line_oa";
    const id = reply ? p?.source_event_id : p?.source_message_id;
    if (!incoming.includes(id) || row.line_user_id !== target.line_user_id || row.line_id !== (reply ? "outbound_" : "") + id || row.inbox_id !== "line_" + row.line_id || row.oa !== target.oa || row.provider !== view.provider || row.member !== void 0 && row.member !== target.member || row.client !== void 0 && row.client !== target.client || row.payment_ref !== void 0 && row.payment_ref !== target.payment_ref) return unverified;
    if (reply) {
      if (replies.has(id) || row.status !== "done" || p.schema !== "mmd.kenji_line_conversation_history.v1" || p.direction !== "outbound" || p.actual_sent !== true || p.delivery_status !== "sent") return unverified;
      replies.add(id);
      continue;
    }
    if (matched.has(id) || row.source !== "line" || p.source_channel !== "line" || p.source_user_id !== target.line_user_id || "source_group_id" in p || "source_room_id" in p || "source_type" in p && p.source_type !== "user" || "direction" in p && p.direction !== "inbound") return unverified;
    matched.add(id);
  }
  if (!matched.size) return { ...unverified, kenji_replies: replies.size };
  const references = await Promise.all([...matched].sort().slice(0, 3).map(async (id) => (await notificationDigest(id)).slice(0, 12)));
  const link = {
    provider: view.provider,
    state: "matched",
    matched: matched.size,
    references,
    kenji_replies: replies.size,
    observed_at: seen.observed_at
  };
  const tags = seen.tags;
  if (tags?.chat_key !== seen.chat_key || !Array.isArray(tags?.values) || tags.values.length > 100 || !tags.values.every((v) => typeof v === "string" && v.length <= 128 && normalizeTag(v))) return link;
  const values = tags.values.map(normalizeTag);
  const allowed = ["#Test", "#block", "#ban"];
  return { ...link, owner_tags: {
    seen: allowed.filter((tag) => values.some((v) => v.toLowerCase() === tag.toLowerCase())),
    exclusion: values.some((tag) => excluded.test(tag)),
    complete: tags.complete === true && tags.next_cursor === null && tags.total === values.length
  } };
}
var inboxTable = "tblFHmfpB2TTrzO2e";
var recordId = (value) => typeof value === "string" && /^rec[a-zA-Z0-9]{14}$/.test(value);
async function readMembershipInbox(list, target, paymentId, readContexts) {
  const unavailable = { state: "unverified" };
  if (target?.oa !== "@mmdprive" || !validRecipient(target.line_user_id) || ![target.client, target.member].every((v) => typeof v === "string" && /^rec[a-zA-Z0-9]{14}$/.test(v))) {
    return unavailable;
  }
  const fields = [
    "line_user_id",
    "source",
    "inbox_id",
    "line_id",
    "linked_member",
    "Canonical Client",
    "linked_payment",
    "legacy_tags"
  ];
  const rows = await list(inboxTable, "line_user_id", target.line_user_id, 100, fields);
  if (!Array.isArray(rows) || !rows.length || rows.length >= 100) return unavailable;
  const matches = (ids2, id) => ids2 === void 0 || Array.isArray(ids2) && ids2.length === 1 && ids2[0] === id;
  const byMessage = /* @__PURE__ */ new Map(), ids = /* @__PURE__ */ new Map();
  let exclusionHint = false;
  for (const row of rows) {
    const f = row.fields;
    if (f?.line_user_id !== target.line_user_id || !["line", "line_oa"].includes(f.source) || typeof f.line_id !== "string" || !f.line_id || f.inbox_id !== "line_" + f.line_id || !matches(f.linked_member, target.member) || !matches(f["Canonical Client"], target.client)) return unavailable;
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
  const inbound = (f) => f?.source === "line" && !f.line_id.startsWith("outbound_");
  if (!rows.some((row) => inbound(row.fields))) return duplicates ? conflict : unavailable;
  let contexts = /* @__PURE__ */ new Map();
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
  let direct = 0, groups = 0, unknown = 0, combined = 0, linked2 = false;
  for (const records of byMessage.values()) {
    const f = records[0].fields;
    const kinds = records.map((r) => contexts.get(r.id)?.kind);
    if (records.length > 1) {
      if (records.length !== 2 || !kinds.includes("group") || !kinds.includes("generic") || !records.every((r) => r.fields["Canonical Client"]?.[0] === target.client) || ["linked_payment", "linked_member"].some((k) => JSON.stringify(f[k]) !== JSON.stringify(records[1].fields[k])) || f.linked_payment !== void 0 && (!recordId(paymentId) || !matches(f.linked_payment, paymentId))) return conflict;
      combined++;
    }
    if (!inbound(f)) continue;
    if (kinds.includes("group")) groups++;
    else if (kinds[0] === "direct") {
      direct++;
      if (recordId(paymentId) && f.linked_payment !== void 0 && matches(f.linked_payment, paymentId)) linked2 = true;
    } else unknown++;
  }
  return {
    state: direct ? "uid_observed" : "unverified",
    direct,
    groups,
    unknown,
    combined,
    payment_link_observed: linked2,
    legacy_exclusion_hint: exclusionHint
  };
}

// ../../../../.codex/worktrees/kenji-qa-oa-evidence/mmd-workers/admin-worker/src/kenji-membership-qa-connector.mjs
async function inspectQaOaEvidence(feed, target, readId = crypto.randomUUID()) {
  const missing = { error: "live_oa_evidence_unavailable" };
  if (!feed || target?.oa !== "@mmdprive" || !isQaRef(target.payment_ref) || !validRecipient(target.line_user_id) || !/^[a-f0-9]{64}$/.test(target.qa_link_sha256)) return missing;
  const read = { id: readId, started: Date.now() };
  const fresh = (ts) => Number.isSafeInteger(ts) && ts >= read.started && ts <= Date.now() && Date.now() - read.started < 3e4;
  let thread;
  const owner = {
    async readOwnerObservation(scope) {
      const view = await feed.readOwnerObservation(scope);
      thread = view?.observation?.chat_key;
      return view;
    },
    async readMessageIndex(scope) {
      const result = await feed.readMessageIndex({
        oa: scope.oa,
        provider: scope.provider,
        read_id: scope.read_id,
        incoming_ids: [...scope.incoming_ids]
      });
      if (!Array.isArray(result?.queried_ids) || new Set(result.queried_ids).size !== scope.incoming_ids.length) return;
      return result;
    }
  };
  const match = await readOwnerMessageLink(owner, target, read.id).catch(() => null);
  if (match?.state !== "matched") return { ...missing, message_link: match ?? { state: "unverified" } };
  const { provider, ...message_link } = match;
  const partial = { ...missing, message_link };
  if (match.owner_tags?.exclusion) return { ...partial, error: "owner_exclusion_observed" };
  if (!match.owner_tags?.complete) return { ...partial, error: "owner_evidence_incomplete" };
  if (!thread?.trim() || Date.now() - match.observed_at >= 3e4) {
    return { ...partial, error: "owner_evidence_incomplete" };
  }
  const live = {
    readDoNotContact: () => feed.readDoNotContact?.(),
    async readContact(scope) {
      const row = await feed.readContact({ ...scope, provider, chat_key: thread });
      if (row?.chat_key !== thread || row.provider !== provider || !fresh(row.checked_at)) return;
      return row;
    },
    async readManualHistory(scope) {
      const row = await feed.readManualHistory({ ...scope, chat_key: thread });
      if (row?.chat_key !== thread || !fresh(row.checked_at)) return;
      return row;
    }
  };
  const proof = await readMembershipOaEvidence(live, target, { liveOnly: true, readId: read.id }).catch(() => missing);
  if (!fresh(read.started) || Date.now() - match.observed_at >= 3e4) return partial;
  return { ...proof, message_link };
}
async function reviewPerQa(env, request) {
  const ref = request?.payment_ref, id = request?.read_id;
  if (!isQaRef(ref) || typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) || Object.keys(request).length !== 2 || env.LINE_SLIP_EVIDENCE || env.MEMBERSHIP_OA_EVIDENCE) return null;
  const qa = await readMembershipQa(env, ref).catch(() => null);
  if (!qa?.target) return null;
  const evidence = await inspectQaOaEvidence(env.QA_MEMBERSHIP_OA_EVIDENCE, qa.target, id);
  return {
    schema: "mmd.qa.oa.review.v1",
    scope: await notificationDigest(JSON.stringify([id, ref])),
    checked_at: Date.now(),
    send_enabled: false,
    lock: "SEND_LOCKED",
    identity: evidence.provider ? "verified" : "unverified",
    tags: evidence.tags ?? "unverified",
    history: evidence.history ?? "unverified",
    manual: evidence.manual ?? "incomplete",
    manual_outcome: evidence.manual_outcome ?? null,
    reason: evidence.error ?? null,
    checks: evidence.checks,
    message_link: evidence.message_link
  };
}
export {
  reviewPerQa
};
