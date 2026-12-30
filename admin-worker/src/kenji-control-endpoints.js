import { archiveQaContext } from "../../shared/airtable-archive-qa.mjs";
import { resolveKenjiMatrixReply, historyArchiveRequested, readKenjiHistoryArchive, mergeKenjiHistoryRows, historyRowBelongsTo } from "../../shared/kenji-history-archive.mjs";
const DEFAULT_BASE_ID = "appsV1ILPRfIjkaYg";
const DEFAULT_TABLES = Object.freeze({
  clients: "tblVv58TCbwh5j1fS",
  members: "tblgWc5VRon5o8Mhk",
  entitlements: "tblNImdF9PKAxhXGi",
  aiMessageEvents: "tbljCYfYqfm8gBTPq",
  consoleInbox: "tblFHmfpB2TTrzO2e",
  modelReviewRequests: "tblJ52hVu0f4uhEmS",
  conversationMatrix: "tblS6iRgPjYLBqZJh",
});

const CLIENT_FIELDS = [
  "Client Name",
  "mmd_client_name",
  "nickname",
  "username",
  "Status",
  "Verification Status",
  "Privacy Level",
  "Date Added",
  "Last Contacted",
  "primary_channel",
  "line_user_id",
  "email",
  "Contact Email",
  "memberstack_id",
];

const MEMBER_FIELDS = ["member_id", "Clients"];
const ENTITLEMENT_FIELDS = [
  "line_user_id",
  "member_email",
  "memberstack_id",
  "member_status",
  "access_status",
  "entitlement_level",
  "package_code",
  "start_at",
  "expire_at",
  "renewal_status",
  "relationship_tier",
  "points_balance_snapshot",
];
const CONVERSATION_FIELDS = [
  "event_id",
  "created_at",
  "channel",
  "source_path",
  "line_user_id",
  "contact_value",
  "detected_intent",
  "risk_level",
  "response_mode",
  "handoff_required",
  "handoff_reason",
  "final_status",
  "linked_session_id",
];
const MATRIX_FIELDS = [
  "matrix_id",
  "Client",
  "schema_version",
  "channel",
  "conversation_scope",
  "topic",
  "subtopic",
  "relationship_context",
  "last_customer_intent",
  "last_customer_action",
  "last_kenji_action",
  "last_confirmed_outcome",
  "conversation_stage",
  "awaiting_from",
  "pending_action",
  "pending_reference",
  "continuity_summary",
  "do_not_ask_again_json",
  "important_open_loops_json",
  "handoff_required",
  "handoff_owner",
  "handoff_reason",
  "live_truth_required",
  "live_truth_domains",
  "last_event_id",
  "last_interaction_at",
  "state_updated_at",
  "state_expires_at",
  "matrix_status",
  "version",
];
const CONSOLE_FIELDS = ["inbox_id", "created_at", "created_by", "source", "intent", "status"];
const HISTORY_CONSOLE_FIELDS = ["inbox_id", "line_id", "created_at", "source", "admin_note", "payload_json", "status", "line_user_id"];
const HISTORY_AI_FIELDS = ["event_id", "created_at", "channel", "line_user_id", "generated_reply", "response_mode", "final_status", "payload_json"];
const MODEL_REVIEW_FIELDS = [
  "request_id",
  "request_type",
  "request_status",
  "requested_by",
  "requested_at",
  "requested_visibility",
];

export const KENJI_CONTROL_ENDPOINTS = Object.freeze({
  memory: "/v1/admin/kenji/control/memory",
  conversations: "/v1/admin/kenji/control/conversations",
  approvals: "/v1/admin/kenji/control/approvals",
});

export function isKenjiControlRequest(path, method = "GET") {
  return method === "GET" && Object.values(KENJI_CONTROL_ENDPOINTS).includes(normalizePath(path));
}

export async function handleKenjiControlRequest(request, env) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  if (!isKenjiControlRequest(path, request.method.toUpperCase())) {
    return json({ ok: false, error: "not_found" }, 404);
  }

  const limit = boundedLimit(url.searchParams.get("limit"));
  try {
    if (path === KENJI_CONTROL_ENDPOINTS.memory) {
      return json(await readMemory(url.searchParams, env));
    }
    if (path === KENJI_CONTROL_ENDPOINTS.conversations) {
      const view = clean(url.searchParams.get("view")).toLowerCase();
      if (view === "matrix") return json(await readMatrix(url.searchParams, env));
      if (view === "history") return json(await readConversationHistory(url.searchParams, env));
      return json(await readConversations(url.searchParams, env, limit));
    }
    return json(await readApprovals(url.searchParams, env, limit));
  } catch (error) {
    const code = String(error?.message || "endpoint_error");
    if (code === "query_required" || code === "archive_identity_required" || code === "archive_identity_mismatch") return json({ ok: false, error: code }, 400);
    if (code === "archive_qa_isolation_required") return json({ ok: false, error: code }, 503);
    if (code === "airtable_config_missing") return json({ ok: false, error: code }, 503);
    return json({ ok: false, error: "endpoint_unavailable" }, 503);
  }
}

async function readMemory(params, env) {
  requireIdentity(params);
  const client = await resolveClient(params, env);
  if (!client) return { ok: true, data_status: "empty", memory: null };

  const entitlement = await resolveEntitlement(client, params, env);
  const fields = client.fields || {};
  const entitlementFields = entitlement?.fields || {};

  return {
    ok: true,
    data_status: "live",
    memory: {
      record_id: client.id,
      display_name: safeValue(fields, ["Client Name", "mmd_client_name", "nickname", "username"]),
      status: safeValue(fields, ["Status"]),
      verification_status: safeValue(fields, ["Verification Status"]),
      privacy_level: safeValue(fields, ["Privacy Level"]),
      date_added: safeValue(fields, ["Date Added"]),
      last_contact_at: safeValue(fields, ["Last Contacted"]),
      primary_channel: safeValue(fields, ["primary_channel"]),
      membership_status: safeValue(entitlementFields, ["member_status"]),
      access_status: safeValue(entitlementFields, ["access_status"]),
      membership_tier: safeValue(entitlementFields, ["entitlement_level", "relationship_tier"]),
      relationship_tier: safeValue(entitlementFields, ["relationship_tier"]),
      package_code: safeValue(entitlementFields, ["package_code"]),
      member_since: safeValue(entitlementFields, ["start_at"]),
      renewal_due: safeValue(entitlementFields, ["expire_at"]),
      renewal_status: safeValue(entitlementFields, ["renewal_status"]),
      points_confirmed: safeValue(entitlementFields, ["points_balance_snapshot"]),
      source: entitlement ? "Clients + MMD — Member Entitlements" : "Clients",
      privacy: "internal_admin_projection",
    },
  };
}

async function readConversations(params, env, limit) {
  requireIdentity(params);
  const client = await resolveClient(params, env);
  const conditions = conversationIdentityConditions(params, client);
  if (!conditions.length) {
    return { ok: true, data_status: "empty", count: 0, conversations: [], privacy: "internal_admin_projection" };
  }

  const records = await listRecords(
    env,
    tableName(env, "aiMessageEvents"),
    conditions,
    limit,
    CONVERSATION_FIELDS,
    "created_at"
  );

  return {
    ok: true,
    data_status: records.length ? "live" : "empty",
    count: records.length,
    conversations: records.map(projectConversation),
    privacy: "internal_admin_projection",
  };
}


function parseObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(clean(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    return {};
  }
}

function boundedHistoryText(value, max = 1200) {
  return clean(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").slice(0, max);
}

function historyTurnFromConsole(record) {
  const fields = record?.fields || {};
  const payload = parseObject(fields.payload_json);
  const source = clean(fields.source).toLowerCase();
  const outbound = source === "line_ofc_outbound" || clean(payload.direction).toLowerCase() === "outbound";
  const actuallySent = payload.actual_sent === true
    || clean(payload.delivery_status).toLowerCase() === "sent"
    || clean(fields.status).toLowerCase() === "done";
  if (outbound && !actuallySent) return null;
  const content = outbound
    ? boundedHistoryText(payload.sent_text || payload.reply_text || payload.actual_text || fields.admin_note)
    : boundedHistoryText(payload.raw_text || fields.admin_note);
  if (!content) return null;
  return {
    role: outbound ? "assistant" : "customer",
    content,
    occurred_at: clean(payload.sent_at || payload.received_at || fields.created_at || record.createdTime),
    evidence: outbound ? "actual_sent" : "customer_received",
    source_event_id: clean(payload.source_event_id || payload.source_message_id || fields.line_id || fields.inbox_id),
  };
}

function historyTurnFromAi(record) {
  const fields = record?.fields || {};
  const payload = parseObject(fields.payload_json);
  const finalStatus = clean(fields.final_status).toLowerCase();
  const channel = clean(fields.channel).toUpperCase();
  const delivered = payload.line_delivery_succeeded === true
    || (payload.line_delivery_attempted === true && Number(payload.line_delivery_status) >= 200 && Number(payload.line_delivery_status) < 300);
  if (channel !== "LINE_OFC" || finalStatus !== "sent" || !delivered) return null;
  const content = boundedHistoryText(fields.generated_reply || payload.sent_text || payload.reply_text);
  if (!content) return null;
  return {
    role: "assistant",
    content,
    occurred_at: clean(fields.created_at || record.createdTime),
    evidence: "line_delivery_succeeded",
    source_event_id: clean(fields.event_id).replace(/^kai_line_/, ""),
  };
}

function dedupeHistoryTurns(turns = []) {
  const seen = new Set();
  return turns.filter((turn) => {
    if (!turn || !turn.content) return false;
    const key = turn.source_event_id
      ? `${turn.role}|event:${turn.source_event_id}`
      : `${turn.role}|${turn.occurred_at}|${turn.content}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function readConversationHistory(params, env) {
  requireIdentity(params);
  const archiveRequested = historyArchiveRequested(env);
  if (archiveRequested && !archiveQaContext(env)) throw new Error("archive_qa_isolation_required");
  // The internal Admin history reader must resolve a canonical identity, not
  // use a name/email supplied by a caller as a key into the archive.
  if (archiveRequested && !isRecordId(params.get("client_id")) && !/^U[0-9a-f]{32}$/i.test(clean(params.get("line_user_id")))) {
    throw new Error("archive_identity_required");
  }
  const client = await resolveClient(params, env);
  if (!client) {
    return { ok: true, data_status: "empty", count: 0, turns: [], memory: null, context_only: true, live_truth_wins: true, privacy: "internal_admin_projection" };
  }
  const clientFields = client.fields || {};
  const lineUserId = archiveRequested ? clean(clientFields.line_user_id) : firstNonEmpty(params.get("line_user_id"), clientFields.line_user_id);
  if (archiveRequested && (!/^U[0-9a-f]{32}$/i.test(lineUserId) ||
      (params.get("line_user_id") && params.get("line_user_id") !== lineUserId) ||
      (isRecordId(params.get("client_id")) && params.get("client_id") !== client.id))) {
    throw new Error("archive_identity_mismatch");
  }
  if (!lineUserId) {
    return { ok: true, data_status: "empty", count: 0, turns: [], memory: { display_name: safeValue(clientFields, ["Client Name", "mmd_client_name", "nickname", "username"]) }, context_only: true, live_truth_wins: true, privacy: "internal_admin_projection" };
  }

  const archiveRead = readKenjiHistoryArchive(env, lineUserId);
  const [consoleRows, aiRows, matrixProjection, archived] = await Promise.all([
    listRecords(env, tableName(env, "consoleInbox"), [{ field: "line_user_id", value: lineUserId }], 25, HISTORY_CONSOLE_FIELDS, "created_at"),
    listRecords(env, tableName(env, "aiMessageEvents"), [{ field: "line_user_id", value: lineUserId }], 25, HISTORY_AI_FIELDS, "created_at"),
    readMatrix(archiveRequested ? new URLSearchParams({client_id:client.id, line_user_id:lineUserId}) : params, env, archiveRead),
    archiveRead,
  ]);
  const hotInbox = archiveRequested ? consoleRows.filter(row => historyRowBelongsTo(row, lineUserId)) : consoleRows;
  const hotAI = archiveRequested ? aiRows.filter(row => historyRowBelongsTo(row, lineUserId)) : aiRows;
  const inbox = archiveRequested ? mergeKenjiHistoryRows(hotInbox, archived.inbox, "inbox_id") : hotInbox;
  const ai = archiveRequested ? mergeKenjiHistoryRows(hotAI, archived.ai, "event_id") : hotAI;

  const query = clean(params.get("q")).toLowerCase();
  const requested = Number(params.get("history_limit") || params.get("limit") || 40);
  const limit = Number.isFinite(requested) ? Math.max(1, Math.min(50, Math.floor(requested))) : 40;
  const projected = archiveRequested ? [
    ...hotInbox.map(historyTurnFromConsole), ...hotAI.map(historyTurnFromAi),
    ...inbox.filter(row => !hotInbox.includes(row)).map(historyTurnFromConsole),
    ...ai.filter(row => !hotAI.includes(row)).map(historyTurnFromAi),
  ] : [...inbox.map(historyTurnFromConsole), ...ai.map(historyTurnFromAi)];
  const turns = dedupeHistoryTurns(projected)
    .sort((a, b) => String(a.occurred_at || "").localeCompare(String(b.occurred_at || "")))
    .filter((turn) => !query || turn.content.toLowerCase().includes(query))
    .slice(-limit);

  return {
    ok: true,
    data_status: turns.length ? "live" : "empty",
    count: turns.length,
    turns,
    memory: {
      display_name: safeValue(clientFields, ["Client Name", "mmd_client_name", "nickname", "username"]),
      last_contact_at: safeValue(clientFields, ["Last Contacted"]),
      continuity_summary: matrixProjection?.matrix?.continuity_summary || "",
      important_open_loops: matrixProjection?.matrix?.important_open_loops || [],
      do_not_ask_again: matrixProjection?.matrix?.do_not_ask_again || [],
      latest_topic: matrixProjection?.matrix?.topic || "",
      latest_subtopic: matrixProjection?.matrix?.subtopic || "",
    },
    coverage: {
      source: "Console Inbox + delivered AI Message Events",
      max_console_records: 25,
      max_ai_records: 25,
      max_returned_turns: 50,
      full_legacy_line_archive: false,
      ...(archiveRequested ? { archive_status: archived.status, archive_inbox_rows: archived.inbox.length, archive_ai_rows: archived.ai.length } : {}),
    },
    context_only: true,
    live_truth_wins: true,
    privacy: "internal_admin_projection",
  };
}

async function readMatrix(params, env, archiveRead) {
  requireIdentity(params);
  const archiveRequested = historyArchiveRequested(env);
  if (archiveRequested && !archiveQaContext(env)) throw new Error("archive_qa_isolation_required");
  if (archiveRequested && !isRecordId(params.get("client_id")) && !/^U[0-9a-f]{32}$/i.test(clean(params.get("line_user_id")))) throw new Error("archive_identity_required");
  const client = await resolveClient(params, env);
  if (!client) return emptyMatrixProjection();

  const clientFields = client.fields || {};
  const lineUserId = archiveRequested ? clean(clientFields.line_user_id) : firstNonEmpty(params.get("line_user_id"), clientFields.line_user_id);
  if (archiveRequested && (!/^U[0-9a-f]{32}$/i.test(lineUserId) ||
     (params.get("line_user_id") && params.get("line_user_id") !== lineUserId) ||
     (isRecordId(params.get("client_id")) && params.get("client_id") !== client.id))) throw new Error("archive_identity_mismatch");
  let matrixRecord = null;

  if (lineUserId) {
    const conversationHash = await sha256Hex(`line_ofc:${lineUserId}`);
    const records = await listRecords(
      env,
      tableName(env, "conversationMatrix"),
      [{ field: "conversation_id_hash", value: conversationHash }],
      1,
      archiveRequested ? [...MATRIX_FIELDS, "conversation_id_hash"] : MATRIX_FIELDS,
      "state_updated_at"
    );
    matrixRecord = records[0] || null;
    if (archiveRequested && matrixRecord && (matrixRecord.fields?.conversation_id_hash !== conversationHash ||
       (matrixRecord.fields?.Client?.length && !linkedRecordIncludes(matrixRecord.fields.Client, client.id)))) throw new Error("archive_identity_mismatch");
  } else {
    const recent = await listRecords(
      env,
      tableName(env, "conversationMatrix"),
      [],
      25,
      MATRIX_FIELDS,
      "state_updated_at"
    );
    matrixRecord = recent.find((record) => linkedRecordIncludes(record?.fields?.Client, client.id)) || null;
  }

  if (!matrixRecord) return emptyMatrixProjection();

  const matrix = projectMatrix(matrixRecord);
  let lastEvent = null;
  let lastEventSource = "none";
  if (matrix.last_event_id) {
    const events = await listRecords(
      env,
      tableName(env, "aiMessageEvents"),
      [{ field: "event_id", value: matrix.last_event_id }],
      archiveRequested ? 2 : 1,
      archiveRequested ? [...CONVERSATION_FIELDS,"linked_console_inbox_id","generated_reply","payload_json"] : CONVERSATION_FIELDS,
      "created_at"
    );
    if (!archiveRequested) {
      if (events[0]) lastEvent = projectMatrixEvent(events[0]);
    } else {
      const candidate = events.length === 1 && events[0].fields?.event_id === matrix.last_event_id ? events[0] : null;
      let event = historyRowBelongsTo(candidate,lineUserId) ? candidate : null;
      const suffix = /^kai_line_([A-Za-z0-9._:-]{3,120})$/.exec(matrix.last_event_id)?.[1];
      if (candidate && !candidate.fields.line_user_id && suffix && historyRowBelongsTo(candidate,lineUserId,true)) {
        const outbound = await listRecords(env,tableName(env,"consoleInbox"),
          [{field:"inbox_id",value:"line_outbound_"+suffix}],2,HISTORY_CONSOLE_FIELDS,"created_at");
        if (outbound.length) event = resolveKenjiMatrixReply(candidate,outbound,lineUserId);
        else {
          const history = await (archiveRead || readKenjiHistoryArchive(env,lineUserId));
          if (history.status === "ready") event = resolveKenjiMatrixReply(candidate,
            history.inbox.filter(r=>r.fields.inbox_id==="line_outbound_"+suffix),lineUserId);
        }
      }
      if (event) { lastEvent = projectMatrixEvent(event); lastEventSource = "live"; }
      else if (events.length) { lastEventSource = "identity_mismatch"; }
      else {
        const archived = await (archiveRead || readKenjiHistoryArchive(env,lineUserId));
        const matches = archived.ai.filter(row=>row.fields?.event_id === matrix.last_event_id);
        if (archived.status==="ready" && matches.length===1) {
          lastEvent=projectMatrixEvent(matches[0]); lastEventSource="archive";
        } else {
          lastEventSource=archived.status==="ready" ? (matches.length>1?"ambiguous":"not_found") : archived.status;
        }
      }
    }
  }

  return {
    ok: true,
    data_status: "live",
    matrix,
    last_event: lastEvent,
    ...(archiveRequested ? { last_event_source: lastEventSource } : {}),
    context_only: true,
    live_truth_wins: true,
    privacy: "internal_admin_projection",
  };
}

function emptyMatrixProjection() {
  return {
    ok: true,
    data_status: "empty",
    matrix: null,
    last_event: null,
    context_only: true,
    live_truth_wins: true,
    privacy: "internal_admin_projection",
  };
}

async function readApprovals(params, env, limit) {
  const status = firstNonEmpty(params.get("status"), "pending").toLowerCase();
  const [consoleRecords, modelReviewRecords] = await Promise.all([
    listRecords(env, tableName(env, "consoleInbox"), [], limit, CONSOLE_FIELDS, "created_at"),
    listRecords(env, tableName(env, "modelReviewRequests"), [], limit, MODEL_REVIEW_FIELDS, "requested_at"),
  ]);

  const rows = [
    ...consoleRecords.map(projectConsoleApproval),
    ...modelReviewRecords.map(projectModelApproval),
  ].filter((item) => status === "all" || matchesStatus(item.status, status));

  rows.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  const approvals = rows.slice(0, limit);
  return {
    ok: true,
    data_status: approvals.length ? "live" : "empty",
    count: approvals.length,
    approvals,
    privacy: "internal_admin_projection",
  };
}

function requireIdentity(params) {
  const identity = firstNonEmpty(
    params.get("client_id"),
    params.get("member_id"),
    params.get("line_user_id"),
    params.get("email")
  );
  if (!identity) throw new Error("query_required");
  return identity;
}

async function resolveClient(params, env) {
  const clientId = clean(params.get("client_id"));
  if (isRecordId(clientId)) {
    const direct = await findRecordById(env, tableName(env, "clients"), clientId, CLIENT_FIELDS);
    if (direct) return direct;
  }

  const memberId = clean(params.get("member_id"));
  if (memberId) {
    const members = await listRecords(
      env,
      tableName(env, "members"),
      [{ field: "member_id", value: memberId }],
      1,
      MEMBER_FIELDS
    );
    const linkedClientId = firstLinkedRecordId(members[0]?.fields?.Clients);
    if (linkedClientId) {
      const linked = await findRecordById(env, tableName(env, "clients"), linkedClientId, CLIENT_FIELDS);
      if (linked) return linked;
    }
  }

  const conditions = [];
  pushCondition(conditions, "line_user_id", params.get("line_user_id"));
  pushCondition(conditions, "email", params.get("email"));
  pushCondition(conditions, "Contact Email", params.get("email"));
  if (clientId) {
    for (const field of ["memberstack_id", "Client Name", "mmd_client_name", "username"]) {
      pushCondition(conditions, field, clientId);
    }
  }
  if (!conditions.length) return null;

  const records = await listRecords(env, tableName(env, "clients"), conditions, 1, CLIENT_FIELDS);
  return records[0] || null;
}

async function resolveEntitlement(client, params, env) {
  const fields = client?.fields || {};
  const conditions = [];
  pushCondition(conditions, "line_user_id", firstNonEmpty(params.get("line_user_id"), fields.line_user_id));
  pushCondition(conditions, "member_email", firstNonEmpty(params.get("email"), fields.email, fields["Contact Email"]));
  pushCondition(conditions, "memberstack_id", fields.memberstack_id);
  if (!conditions.length) return null;

  const records = await listRecords(
    env,
    tableName(env, "entitlements"),
    conditions,
    1,
    ENTITLEMENT_FIELDS,
    "expire_at"
  );
  return records[0] || null;
}

function conversationIdentityConditions(params, client) {
  const fields = client?.fields || {};
  const conditions = [];
  pushCondition(conditions, "line_user_id", firstNonEmpty(params.get("line_user_id"), fields.line_user_id));
  pushCondition(conditions, "contact_value", firstNonEmpty(params.get("email"), fields.email, fields["Contact Email"]));
  return conditions;
}

function projectConversation(record) {
  const fields = record.fields || {};
  return {
    record_id: record.id,
    event_id: safeValue(fields, ["event_id"]),
    created_at: safeValue(fields, ["created_at"]),
    channel: safeValue(fields, ["channel"]),
    source_path: safeValue(fields, ["source_path"]),
    intent: safeValue(fields, ["detected_intent"]),
    risk_level: safeValue(fields, ["risk_level"]),
    response_mode: safeValue(fields, ["response_mode"]),
    handoff_required: safeValue(fields, ["handoff_required"]),
    handoff_reason: safeValue(fields, ["handoff_reason"]),
    status: safeValue(fields, ["final_status"]),
    linked_session_id: safeValue(fields, ["linked_session_id"]),
  };
}

function projectMatrix(record) {
  const fields = record.fields || {};
  return {
    record_id: record.id,
    matrix_id: safeValue(fields, ["matrix_id"]),
    schema_version: safeValue(fields, ["schema_version"]),
    channel: safeValue(fields, ["channel"]),
    conversation_scope: safeValue(fields, ["conversation_scope"]),
    topic: safeValue(fields, ["topic"]),
    subtopic: safeValue(fields, ["subtopic"]),
    relationship_context: safeValue(fields, ["relationship_context"]),
    last_customer_intent: safeValue(fields, ["last_customer_intent"]),
    last_customer_action: safeValue(fields, ["last_customer_action"]),
    last_kenji_action: safeValue(fields, ["last_kenji_action"]),
    last_confirmed_outcome: safeValue(fields, ["last_confirmed_outcome"]),
    conversation_stage: safeValue(fields, ["conversation_stage"]),
    awaiting_from: safeValue(fields, ["awaiting_from"]),
    pending_action: safeValue(fields, ["pending_action"]),
    pending_reference: safeValue(fields, ["pending_reference"]),
    continuity_summary: safeValue(fields, ["continuity_summary"]),
    do_not_ask_again: safeJsonArray(fields.do_not_ask_again_json),
    important_open_loops: safeJsonArray(fields.important_open_loops_json),
    handoff_required: safeValue(fields, ["handoff_required"]),
    handoff_owner: safeValue(fields, ["handoff_owner"]),
    handoff_reason: safeValue(fields, ["handoff_reason"]),
    live_truth_required: safeValue(fields, ["live_truth_required"]),
    live_truth_domains: safeArrayValue(fields.live_truth_domains),
    last_event_id: safeValue(fields, ["last_event_id"]),
    last_interaction_at: safeValue(fields, ["last_interaction_at"]),
    state_updated_at: safeValue(fields, ["state_updated_at"]),
    state_expires_at: safeValue(fields, ["state_expires_at"]),
    matrix_status: safeValue(fields, ["matrix_status"]),
    version: safeValue(fields, ["version"]),
  };
}

function projectMatrixEvent(record) {
  const fields = record.fields || {};
  return {
    event_id: safeValue(fields, ["event_id"]),
    created_at: safeValue(fields, ["created_at"]),
    channel: safeValue(fields, ["channel"]),
    intent: safeValue(fields, ["detected_intent"]),
    risk_level: safeValue(fields, ["risk_level"]),
    response_mode: safeValue(fields, ["response_mode"]),
    handoff_required: safeValue(fields, ["handoff_required"]),
    handoff_reason: safeValue(fields, ["handoff_reason"]),
    status: safeValue(fields, ["final_status"]),
  };
}

function projectConsoleApproval(record) {
  const fields = record.fields || {};
  const intent = safeValue(fields, ["intent"]);
  return {
    record_id: record.id,
    request_id: safeValue(fields, ["inbox_id"]),
    source: "MMD — Console Inbox",
    type: intent,
    title: intent || "Console Inbox",
    status: safeValue(fields, ["status"]),
    created_at: safeValue(fields, ["created_at"]),
    owner: safeValue(fields, ["created_by"]),
  };
}

function projectModelApproval(record) {
  const fields = record.fields || {};
  const type = safeValue(fields, ["request_type"]);
  return {
    record_id: record.id,
    request_id: safeValue(fields, ["request_id"]),
    source: "MMD — Model Review Requests",
    type,
    title: type || "Model Review Request",
    status: safeValue(fields, ["request_status"]),
    created_at: safeValue(fields, ["requested_at"]),
    owner: safeValue(fields, ["requested_by"]),
    requested_visibility: safeValue(fields, ["requested_visibility"]),
  };
}

async function findRecordById(env, table, recordId, fields) {
  const formula = `RECORD_ID()="${escapeFormulaString(recordId)}"`;
  const records = await listRecordsByFormula(env, table, formula, 1, fields);
  return records[0] || null;
}

async function listRecords(env, table, conditions, limit, fields = [], sortField = "") {
  const formula = makeOrFormula(conditions);
  return listRecordsByFormula(env, table, formula, limit, fields, sortField);
}

async function listRecordsByFormula(env, table, formula, limit, fields = [], sortField = "") {
  const config = airtableConfig(env);
  const query = new URLSearchParams();
  const bounded = Math.min(Math.max(limit || 1, 1), 25);
  query.set("pageSize", String(bounded));
  query.set("maxRecords", String(bounded));
  if (formula) query.set("filterByFormula", formula);
  if (sortField) {
    query.set("sort[0][field]", sortField);
    query.set("sort[0][direction]", "desc");
  }
  for (const field of fields) query.append("fields[]", field);

  const url = `https://api.airtable.com/v0/${encodeURIComponent(config.baseId)}/${encodeURIComponent(table)}?${query.toString()}`;
  const init = { headers: { Authorization: `Bearer ${config.token}` } };
  if (historyArchiveRequested(env) && !archiveQaContext(env)) throw new Error("archive_qa_isolation_required");
  const response = historyArchiveRequested(env) ? await env.AIRTABLE_HTTP.fetch(new Request(url, init)) : await fetch(url, init);
  if (!response.ok) throw new Error(`airtable_${response.status}`);
  const data = await response.json();
  return Array.isArray(data.records) ? data.records.slice(0, bounded) : [];
}

function airtableConfig(env) {
  const baseId = clean(env.AIRTABLE_BASE_ID || DEFAULT_BASE_ID);
  const token = clean(env.AIRTABLE_API_KEY || env.AIRTABLE_TOKEN);
  if (!baseId || !token) throw new Error("airtable_config_missing");
  return { baseId, token };
}

function tableName(env, key) {
  const map = {
    clients: env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || DEFAULT_TABLES.clients,
    members: env.AIRTABLE_TABLE_MEMBERS_ID || DEFAULT_TABLES.members,
    entitlements: env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || DEFAULT_TABLES.entitlements,
    aiMessageEvents: env.AIRTABLE_TABLE_AI_MESSAGE_EVENTS_ID || env.AIRTABLE_TABLE_AI_MESSAGE_EVENTS || DEFAULT_TABLES.aiMessageEvents,
    consoleInbox: env.AIRTABLE_TABLE_CONSOLE_INBOX_ID || env.AIRTABLE_TABLE_CONSOLE_INBOX || DEFAULT_TABLES.consoleInbox,
    modelReviewRequests: env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS_ID || env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || DEFAULT_TABLES.modelReviewRequests,
    conversationMatrix: env.AIRTABLE_TABLE_KENJI_CONVERSATION_MATRIX_ID || DEFAULT_TABLES.conversationMatrix,
  };
  return clean(map[key]);
}

function makeOrFormula(conditions = []) {
  const normalized = conditions
    .filter((item) => item && clean(item.field) && clean(item.value))
    .map((item) => `{${item.field}}="${escapeFormulaString(item.value)}"`);
  if (!normalized.length) return "";
  if (normalized.length === 1) return normalized[0];
  return `OR(${normalized.join(",")})`;
}

function pushCondition(list, field, value) {
  const normalized = clean(value);
  if (normalized) list.push({ field, value: normalized });
}

function escapeFormulaString(value) {
  return clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function firstLinkedRecordId(value) {
  if (!Array.isArray(value) || !value.length) return "";
  const first = value[0];
  if (typeof first === "string") return first;
  return clean(first?.id);
}

function linkedRecordIncludes(value, recordId) {
  if (!Array.isArray(value)) return false;
  return value.some((item) => (typeof item === "string" ? item : item?.id) === recordId);
}

function safeValue(fields, names) {
  for (const name of names) {
    const value = fields[name];
    if (value === null || value === undefined || value === "") continue;
    if (["string", "number", "boolean"].includes(typeof value)) return value;
    if (Array.isArray(value)) {
      return value.slice(0, 10).map((item) => (typeof item === "object" ? item?.name || item?.id || "" : item));
    }
  }
  return null;
}

function safeArrayValue(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((item) => clean(typeof item === "object" ? item?.name || item?.id : item)).filter(Boolean);
}

function safeJsonArray(value) {
  if (Array.isArray(value)) return safeArrayValue(value);
  const raw = clean(value);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? safeArrayValue(parsed) : [];
  } catch (_) {
    return [];
  }
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(clean(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

function matchesStatus(value, expected) {
  const actual = clean(value).toLowerCase();
  const wanted = clean(expected).toLowerCase();
  if (wanted === "pending") {
    return !["approved", "published", "resolved", "closed", "done", "archived", "rejected", "cancelled", "canceled"].includes(actual);
  }
  return actual === wanted;
}

function boundedLimit(value) {
  const parsed = Number.parseInt(value || "25", 10);
  return Math.min(Math.max(Number.isFinite(parsed) ? parsed : 25, 1), 25);
}

function isRecordId(value) {
  return /^rec[A-Za-z0-9]{14}$/.test(clean(value));
}

function firstNonEmpty(...values) {
  return values.map(clean).find(Boolean) || "";
}

function clean(value) {
  return String(value ?? "").trim();
}

function normalizePath(pathname = "") {
  const value = String(pathname || "/").replace(/\/{2,}/g, "/");
  return value.length > 1 ? value.replace(/\/+$/g, "") : value;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Cache-Control": "no-store, private",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}
