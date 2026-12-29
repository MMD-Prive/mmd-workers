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

// Read-only screening for a verified QA backup trial. Never changes the
// retention gate. A matching inbox row stays live as the identity anchor.
export function sameKenjiReply(left, right) {
  // Compare layout only. Preserve both originals and never join separate words.
  const layout = value => value.replace(/[ \t\r\n]+/g, " ");
  return typeof left === "string" && typeof right === "string" &&
    !!left.trim() && layout(left) === layout(right);
}

export function previewKenjiHistoryArchive({ai, inbox, matrix, inventory, nowMs} = {}) {
  if (!Number.isFinite(nowMs) || ![ai,inbox,matrix].every(Array.isArray) ||
      !Array.isArray(inventory?.ai) || !Array.isArray(inventory?.inbox) ||
      !inventory.ai.length || !inventory.inbox.length || !matrix.length ||
      inventory.complete!==true || new Set([...ai,...inbox].map(r=>r.id)).size!==ai.length+inbox.length ||
      [...ai,...inbox].some(r=>!/^rec[A-Za-z0-9]{14}$/.test(r.id))) throw Error("history_inventory_incomplete");
  const cutoff = nowMs - 30*86400000;
  const counts = keys => {
    const out=new Map();
    for(const k of keys) out.set(k,(out.get(k)||0)+1);
    return out;
  };
  const eventCounts=counts(inventory.ai), inboxCounts=counts(inventory.inbox);
  const refs = new Set(matrix.flatMap(m=>[m.last_event_id,m.pending_reference]).filter(Boolean));
  const sent = new Map(ai.map(r=>[r.fields.event_id,r]));
  const sources = new Map(inbox.map(r=>[r.fields.inbox_id,r]));
  const safeId = s=>typeof s==="string" && /^[A-Za-z0-9._:-]{3,120}$/.test(s);
  const exactUser = s=>typeof s==="string" && /^U[a-f0-9]{32}$/i.test(s);
  const old = s=>typeof s==="string" && Number.isFinite(Date.parse(s)) && Date.parse(s)<cutoff;
  const linked = f=>["linked_member","linked_session","linked_payment","Canonical Client",
    "MMD — Client Intelligence Evidence","MMD — LIFF Renewal Sessions","member_id",
    "linked_session_id","linked_payment_ref","error_message","handoff_required","handoff_reason"]
    .some(k=>Array.isArray(f[k])?f[k].length:Boolean(f[k]));
  const payload = f=>{try{return typeof f.payload_json==="string"?JSON.parse(f.payload_json):f.payload_json;}catch{return null;}};
  const held = (id,...keys)=>[id,"kai_line_"+id,"line_"+id,"line_outbound_"+id,...keys].some(k=>refs.has(k));
  const decide = (row,isAI)=>{
    const f=row.fields, p=payload(f);
    if(!old(f.created_at))return "recent_or_undated";
    if(!p||linked(f))return "linked_or_incomplete";
    const id=isAI?String(f.event_id||"").slice(9):p.source_event_id;
    if(!safeId(id)||held(id,row.id,f.inbox_id,f.event_id,f.linked_console_inbox_id))return "matrix_or_invalid_id";
    if(isAI){
      if(f.channel!=="LINE_OFC"||f.final_status!=="sent"||!["low","medium"].includes(f.risk_level)||
          p.guard_blocked!==false||p.line_delivery_attempted!==true||p.line_delivery_succeeded!==true||
          !Number.isInteger(p.line_delivery_status)||p.line_delivery_status<200||p.line_delivery_status>=300)
        return "delivery_or_review";
      if(f.event_id!=="kai_line_"+id||eventCounts.get(f.event_id)!==1||
          f.linked_console_inbox_id!=="line_"+id||inboxCounts.get(f.linked_console_inbox_id)!==1)
        return "unresolved_reference";
      const src=sources.get(f.linked_console_inbox_id)?.fields;
      if(!src||src.source!=="line"||src.line_id!==id||!old(src.created_at)||linked(src))return "source_held";
      const original=payload(src);
      if(!exactUser(src.line_user_id)||original?.source_user_id!==src.line_user_id||
          original?.source_message_id!==id||[f.line_user_id,p.line_user_id,p.source_user_id,original.line_user_id]
          .some(uid=>uid && uid!==src.line_user_id))return "owner_mismatch";
    }else{
      if(f.status!=="done"||f.source!=="line_oa"||f.inbox_id!=="line_outbound_"+id||
          inboxCounts.get(f.inbox_id)!==1||f.line_id!=="outbound_"+id||!exactUser(f.line_user_id)||
          [p.source_user_id,p.line_user_id].some(uid=>uid&&uid!==f.line_user_id)||
          p.direction!=="outbound"||p.actual_sent!==true||p.delivery_status!=="sent"||
          !old(p.sent_at)||!p.sent_text||p.sent_text!==f.admin_note)
        return "inbox_not_confirmed";
    }
    // A single turn has two stored rows. Never count an isolated draft,
    // a mismatched final reply or a held counterpart as a complete pair.
    return "backup_review";
  };
  const screen=(rows,isAI)=>rows.map(row=>({id:row.id,reason:decide(row,isAI),delete_allowed:false}));
  const results={ai:screen(ai,true),inbox:screen(inbox,false),delete_allowed:false};
  const byId=new Map([...results.ai,...results.inbox].map(r=>[r.id,r]));
  const pairs=new Set();
  for(const row of inbox){
    if(byId.get(row.id).reason!=="backup_review") continue;
    const f=row.fields, event="kai_line_"+payload(f).source_event_id;
    const reply=sent.get(event), a=reply?.fields;
    if(!reply || byId.get(reply.id).reason!=="backup_review" ||
        sources.get(a.linked_console_inbox_id)?.fields.line_user_id!==f.line_user_id ||
        !sameKenjiReply(a.generated_reply,f.admin_note) || pairs.has(reply.id)) continue;
    pairs.add(reply.id);pairs.add(row.id);
  }
  for(const item of byId.values()) if(item.reason==="backup_review"&&!pairs.has(item.id))
    item.reason="unverified_counterpart";
  return results;
}
