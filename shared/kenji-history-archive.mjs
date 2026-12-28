// Private R2, bounded per-account read projection; never business authority.
// QA only. No list scan, external request, write or deletion in this reader.
import { archiveQaContext } from "./airtable-archive-qa.mjs";

export const KENJI_HISTORY_ARCHIVE_SCHEMA = "mmd.kenji_history_archive.v1";
export const KENJI_HISTORY_ARCHIVE_MANIFEST_SCHEMA = "mmd.kenji_history_archive_manifest.v2";
const MAX_ROWS = 200;
const MAX_PARTS = 8;
const MAX_TOTAL_BYTES = 4_000_000;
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
      const read = async (path, maxBytes) => {
        let object, raw;
        try { object = await context.bucket.get(context.prefix + "/" + path); } catch (_) { return {status:"unavailable"}; }
        if (!object) return {status:"missing"};
        if (typeof object.size === "number" && object.size > maxBytes) return {status:"invalid"};
        try { raw = await object.text(); } catch (_) { return {status:"unavailable"}; }
        const bytes = new TextEncoder().encode(raw);
        if (bytes.length > maxBytes) return {status:"invalid"};
        try { return {status:"ready", data:JSON.parse(raw), bytes}; } catch (_) { return {status:"invalid"}; }
      };
      const root = await read(key, MAX_BYTES);
      if (root.status !== "ready") return empty(root.status);
      const sameAccount = d => d?.base_id === context.baseId && d.line_user_id === lineUserId;
      const data = root.data;
      if (!sameAccount(data)) return empty("invalid");
      if (data.schema === KENJI_HISTORY_ARCHIVE_SCHEMA) return {
        status:"ready", inbox:validateRows(data.inbox,lineUserId,"inbox"), ai:validateRows(data.ai,lineUserId,"ai")
      };
      if (data.schema !== KENJI_HISTORY_ARCHIVE_MANIFEST_SCHEMA || !Array.isArray(data.parts) ||
          data.parts.length < 1 || data.parts.length > MAX_PARTS) return empty("invalid");
      const parts = data.parts;
      const countOk = n => Number.isInteger(n) && n >= 0 && n <= MAX_ROWS;
      if (!parts.every(p => /^[0-9a-f]{64}$/.test(p?.sha256 || "") &&
          Number.isInteger(p.bytes) && p.bytes > 0 && p.bytes <= MAX_BYTES &&
          countOk(p.inbox_count) && countOk(p.ai_count)) ||
          new Set(parts.map(p=>p.sha256)).size !== parts.length ||
          parts.reduce((sum,p)=>sum+p.bytes,0) > MAX_TOTAL_BYTES) return empty("invalid");
      // No pointer to a foreign account/bucket is accepted. Every shard key
      // is derived from the same identity hash and its immutable SHA-256.
      const loaded = await Promise.all(parts.map(p=>read(key.slice(0,-5)+"/parts/"+p.sha256+".json",p.bytes)));
      if (loaded.some(p=>p.status === "unavailable")) return empty("unavailable");
      if (loaded.some(p=>p.status !== "ready")) return empty("invalid");
      const ids = {inbox:new Set(), ai:new Set()};
      const all = {inbox:[], ai:[]};
      for (let i=0;i<parts.length;i++) {
        const p=parts[i], part=loaded[i];
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",part.bytes)),b=>b.toString(16).padStart(2,"0")).join("");
        if (part.bytes.length!==p.bytes || hash!==p.sha256 || !sameAccount(part.data) ||
            part.data.schema!==KENJI_HISTORY_ARCHIVE_SCHEMA ||
            part.data.inbox?.length!==p.inbox_count || part.data.ai?.length!==p.ai_count) return empty("invalid");
        for (const kind of ["inbox","ai"]) {
          const validated=validateRows(part.data[kind],lineUserId,kind);
          for (const row of part.data[kind]) {
            if (ids[kind].has(row.id)) return empty("invalid");
            ids[kind].add(row.id);
          }
          all[kind].push(...validated);
        }
      }
      return {status:"ready",...all,shards:parts.length};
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
