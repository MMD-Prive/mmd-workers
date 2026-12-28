// Private R2, bounded per-account read projection; never business authority.
// QA only. No list scan, external request, write or deletion in this reader.
import { archiveQaContext } from "./airtable-archive-qa.mjs";

export const KENJI_HISTORY_ARCHIVE_SCHEMA = "mmd.kenji_history_archive.v1";
const MAX_ROWS = 200;
const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 1200;
export const historyArchiveRequested = env => env.KENJI_HISTORY_ARCHIVE_READ_MODE === "qa";

export async function historyArchiveKey(lineUserId) {
  if (!/^U[0-9a-f]{32}$/i.test(lineUserId || "")) throw new Error("archive_identity_invalid");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lineUserId));
  return "kenji-history/v1/" + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("") + ".json";
}
const validId = value => typeof value === "string" && /^rec[a-zA-Z0-9]{14}$/.test(value);
const safeEvent = value => typeof value === "string" && /^[a-zA-Z0-9._:-]{3,160}$/.test(value);
function payloadFor(fields) {
  const raw = fields.payload_json;
  if (raw === undefined || raw === null || raw === "") return {};
  const value = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("archive_payload_invalid");
  return value;
}
export function historyRowBelongsTo(row, lineUserId, allowMissingField = false) {
  const f = row?.fields;
  if (!f || (f.line_user_id !== lineUserId && !(allowMissingField && !f.line_user_id))) return false;
  try {
    const p = payloadFor(f);
    return ["source_user_id", "line_user_id"].every(key => p[key] == null || p[key] === "" || p[key] === lineUserId);
  } catch (_) { return false; }
}
function validateRows(rows, lineUserId, kind) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS || new Set(rows.map(r=>r?.id)).size !== rows.length)
    throw new Error("archive_rows_invalid");
  for (const row of rows) {
    const f = row?.fields;
    if (!validId(row?.id) || !historyRowBelongsTo(row, lineUserId) ||
        !Number.isFinite(Date.parse(f.created_at || row.createdTime))) throw new Error("archive_identity_invalid");
    if (kind === "inbox" && (!safeEvent(f.inbox_id) || !["line", "line_oa", "line_ofc_outbound"].includes(f.source))) throw new Error("archive_lineage_invalid");
    if (kind === "ai" && (!safeEvent(f.event_id) || f.channel !== "LINE_OFC")) throw new Error("archive_lineage_invalid");
  }
  return rows.filter(row => {
    const f = row.fields, p = payloadFor(f);
    if (kind === "ai") {
      return f.final_status === "sent" && p.line_delivery_succeeded !== false &&
        (p.line_delivery_succeeded === true ||
         (p.line_delivery_attempted === true && Number(p.line_delivery_status) >= 200 && Number(p.line_delivery_status) < 300));
    }
    const outbound = f.source === "line_ofc_outbound" || String(p.direction || "").toLowerCase() === "outbound";
    // A DONE inbox workflow is not itself proof of LINE delivery.
    return !outbound || (p.line_delivery_succeeded !== false &&
      (p.actual_sent === true || p.line_delivery_succeeded === true ||
       ["sent", "delivered", "confirmed_sent"].includes(String(p.delivery_status || p.line_delivery_status || "").toLowerCase())));
  });
}
const empty = status => ({status, inbox: [], ai: []});
export async function readKenjiHistoryArchive(env, lineUserId) {
  if (!historyArchiveRequested(env)) return empty("disabled");
  const context = archiveQaContext(env);
  if (!context || !/^U[0-9a-f]{32}$/i.test(lineUserId || "")) return empty("isolation_required");
  let timer;
  try {
    const result = (async () => {
      const key = await historyArchiveKey(lineUserId);
      let object;
      try { object = await context.bucket.get(context.prefix + "/" + key); } catch (_) { return empty("unavailable"); }
      if (!object) return empty("missing");
      if (typeof object.size === "number" && object.size > MAX_BYTES) return empty("invalid");
      let raw;
      try { raw = await object.text(); } catch (_) { return empty("unavailable"); }
      if (new TextEncoder().encode(raw).length > MAX_BYTES) return empty("invalid");
      const data = JSON.parse(raw);
      if (data?.schema !== KENJI_HISTORY_ARCHIVE_SCHEMA || data.base_id !== context.baseId ||
          data.line_user_id !== lineUserId) return empty("invalid");
      return {
        status: "ready",
        inbox: validateRows(data.inbox, lineUserId, "inbox"),
        ai: validateRows(data.ai, lineUserId, "ai"),
      };
    })();
    return await Promise.race([result, new Promise(resolve => { timer = setTimeout(() => resolve(empty("unavailable")), TIMEOUT_MS); })]);
  } catch (_) {
    // No payload, identity or object key is logged or returned on corruption.
    return empty("invalid");
  } finally {
    clearTimeout(timer);
  }
}
// Hot rows always win collisions. The existing turn-level dedupe then removes
// overlaps between the Console Inbox and AI Message Events.
export function mergeKenjiHistoryRows(hot = [], archived = [], identityField) {
  const ids = new Set();
  const logical = new Set();
  return [...hot, ...archived].filter(row => {
    const id = row?.id;
    const logicalId = row?.fields?.[identityField];
    if ((id && ids.has(id)) || (logicalId && logical.has(logicalId))) return false;
    if (id) ids.add(id);
    if (logicalId) logical.add(logicalId);
    return true;
  });
}
