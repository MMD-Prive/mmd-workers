// This candidate is deliberately QA-only. Production cannot opt in through
// this version, even if a misconfigured deployment sets the archive flag.
const PRODUCTION_BASE = "appsV1ILPRfIjkaYg";
const SYNTHETIC_BASES = new Set(["app_auth_staging_fixture", "app00000000000000"]);
export function archiveQaContext(env = {}) {
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  const allowed = String(env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID || "").trim();
  const bucket = env.MMD_AIRTABLE_ARCHIVE;
  if (env.MMD_AIRTABLE_ARCHIVE_MODE !== "qa" || !SYNTHETIC_BASES.has(baseId) ||
      baseId === PRODUCTION_BASE || allowed !== baseId || typeof env.AIRTABLE_HTTP?.fetch !== "function" ||
      typeof bucket?.put !== "function" || typeof bucket?.get !== "function") return null;
  return { baseId, bucket, prefix: `qa/${baseId}` };
}

export async function verifiedArchivePut(context, key, value) {
  const body = JSON.stringify(value);
  const path = `${context.prefix}/${key}`;
  await context.bucket.put(path, body, { httpMetadata: { contentType: "application/json" } });
  const readback = await context.bucket.get(path);
  if (!readback || await readback.text() !== body) throw new Error("archive_readback_mismatch");
  return path;
}

export async function archiveReadJson(context, key) {
  const object = await context.bucket.get(`${context.prefix}/${key}`);
  return object ? JSON.parse(await object.text()) : null;
}

// Full-source QA backup/recovery contract. Unlike the conversation projection,
// keep the raw field-ID values, record IDs, createdTime and schema verbatim.
// This is a dry run only. Airtable creates new record IDs; linked records and
// attachment binaries require separate verified restoration before any purge.
const KENJI_ORIGINAL_TABLES = new Set(["tblFHmfpB2TTrzO2e","tbljCYfYqfm8gBTPq","tblS6iRgPjYLBqZJh","tblBKz15qVNQPhbAf"]);
const ORIGINAL_SCHEMA = "mmd.kenji_original_archive.v1";
const ORIGINAL_MAX_BYTES = 2_000_000;
async function digestBytes(bytes) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
}
function originalSnapshotValid(data, baseId) {
  if (data?.schema !== ORIGINAL_SCHEMA || data.base_id !== baseId || !KENJI_ORIGINAL_TABLES.has(data.table_id) ||
      !Array.isArray(data.fields) || !data.fields.length || !Array.isArray(data.records) ||
      !data.records.length || data.records.length > 200) return false;
  const fields = new Set(data.fields.map(f=>f?.id));
  if (fields.size !== data.fields.length || !data.fields.every(f=>/^fld[a-zA-Z0-9]{14}$/.test(f?.id || "")&&typeof f.type==="string"&&typeof f.name==="string")) return false;
  return new Set(data.records.map(r=>r?.id)).size===data.records.length &&
    data.records.every(r=>/^rec[a-zA-Z0-9]{14}$/.test(r?.id||"") &&
      Number.isFinite(Date.parse(r.createdTime)) && r.cellValuesByFieldId &&
      typeof r.cellValuesByFieldId==="object" && !Array.isArray(r.cellValuesByFieldId) &&
      Object.keys(r.cellValuesByFieldId).every(id=>fields.has(id)));
}
export async function backupKenjiOriginalsQa(env, tableId, fields, records) {
  const context=archiveQaContext(env);
  if (!context) throw Error("archive_qa_isolation_required");
  const data={schema:ORIGINAL_SCHEMA,base_id:context.baseId,table_id:tableId,fields,records};
  if (!originalSnapshotValid(data,context.baseId)) throw Error("archive_original_invalid");
  const body=JSON.stringify(data), bytes=new TextEncoder().encode(body);
  if (bytes.length>ORIGINAL_MAX_BYTES) throw Error("archive_original_too_large");
  const sha256=await digestBytes(bytes);
  const key="kenji-originals/v1/"+tableId+"/"+sha256+".json";
  await verifiedArchivePut(context,key,data);
  return {key,sha256,bytes:bytes.length,count:records.length,table_id:tableId};
}
export async function recoverKenjiOriginalsQa(env, receipt) {
  const context=archiveQaContext(env);
  if (!context) throw Error("archive_qa_isolation_required");
  if (!KENJI_ORIGINAL_TABLES.has(receipt?.table_id) || !/^[0-9a-f]{64}$/.test(receipt.sha256 || "") ||
      receipt.key !== "kenji-originals/v1/"+receipt.table_id+"/"+receipt.sha256+".json" ||
      !Number.isInteger(receipt.bytes) || receipt.bytes<1 || receipt.bytes>ORIGINAL_MAX_BYTES) throw Error("archive_receipt_invalid");
  const object=await context.bucket.get(context.prefix+"/"+receipt.key);
  if (!object || (typeof object.size==="number" && object.size!==receipt.bytes)) throw Error("archive_object_missing_or_changed");
  const raw=await object.text(), bytes=new TextEncoder().encode(raw);
  if(bytes.length!==receipt.bytes || await digestBytes(bytes)!==receipt.sha256) throw Error("archive_object_missing_or_changed");
  const data=JSON.parse(raw);
  if(!originalSnapshotValid(data,context.baseId)||data.table_id!==receipt.table_id||data.records.length!==receipt.count) throw Error("archive_original_invalid");
  return {snapshot:data,original_ids_preserved_in_backup:true,airtable_write_permitted:false,
    recreate_requires_new_record_ids:true,restore_references_requires_verified_remap:true,
    attachment_binary_backup_required:data.fields.some(f=>f.type==="multipleAttachments"&&data.records.some(row=>row.cellValuesByFieldId[f.id]?.length))};
}
// Migration preflight intentionally stays blocked until the existing
// event-id lookups (write dedup/redelivery), Inbox approvals/anchor and
// Matrix/legacy consumers are covered. Never treat failed or missing proof
// as permission to delete a source row.
export function kenjiHistoryRetentionGate(tableId, row, nowMs=Date.now()) {
  const reasons=[];
  if (tableId==="tbljCYfYqfm8gBTPq") {
    reasons.push("retain_event_id_receipt_for_dedup_redelivery_and_matrix");
    const timestamp=Date.parse(row?.fields?.created_at || row?.cellValuesByFieldId?.fldwQ7bkMtguRxqz7 || row?.createdTime || "");
    if(!Number.isFinite(timestamp) || timestamp>=nowMs-30*24*60*60*1000) reasons.push("retain_30d_activity_or_unknown_timestamp");
  } else if (tableId==="tblFHmfpB2TTrzO2e") reasons.push("retain_inbox_operational_and_profile_anchor");
  else if (tableId==="tblS6iRgPjYLBqZJh") reasons.push("retain_live_matrix_and_linked_event");
  else reasons.push("unsupported_table");
  return {delete_allowed:false, reasons};
}
