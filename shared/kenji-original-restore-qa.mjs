// Two-pass fixture-only restore. Raw original backup remains immutable.
// No production Airtable, delete, raw LINE, or attachment upload is permitted.
import {archiveQaContext,recoverKenjiOriginalsQa} from "./airtable-archive-qa.mjs";
const TABLES=new Set(["tblFHmfpB2TTrzO2e","tbljCYfYqfm8gBTPq","tblS6iRgPjYLBqZJh","tblBKz15qVNQPhbAf"]);
const EXTERNAL=new Set(["tblVv58TCbwh5j1fS"]);
// Exact field and option pairs audited for the historical LINE fixture.
const HISTORY_CHOICES = new Map(Object.entries({
  "tbljCYfYqfm8gBTPq:fldcGOkrUaRFqYasJ": [
    "selRp0EqnGWNjVmGT",
    "LINE_OFC"
  ],
  "tbljCYfYqfm8gBTPq:fldGtZK4CDhYIiw95": [
    "sel9OqMMfZAiNZFLh",
    "unknown"
  ],
  "tbljCYfYqfm8gBTPq:fld3gn8ScK27kKBb2": [
    "sel2XDjbRQCj7DZiH",
    "medium"
  ],
  "tbljCYfYqfm8gBTPq:fldluuhc2oKQq5lud": [
    "selmIiSld0oKKuE6E",
    "auto_reply_sent"
  ],
  "tbljCYfYqfm8gBTPq:fldvKTGtn5zalmqQU": [
    "selbDHbGDYNMixoAe",
    "sent"
  ],
  "tblFHmfpB2TTrzO2e:fldft1PjSMU18coRz": [
    "selD5PwOjkE8fnyik",
    "line_oa"
  ],
  "tblFHmfpB2TTrzO2e:fldCiOnawlgMkRPju": [
    "selGbu97epAB1puEg",
    "done"
  ]
}));
const SCALARS=new Set(["singleLineText","multilineText","number","checkbox","date","dateTime","email","url","phoneNumber","currency","percent","rating"]);
const rid=id=>typeof id==="string"&&/^rec[A-Za-z0-9]{14}$/.test(id);
const ref=(t,id)=>t+":"+id;
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
function ctxFor(env) {
  return env.KENJI_ORIGINAL_RESTORE_MODE==="qa"&&env.AIRTABLE_API_KEY==="synthetic-only"?archiveQaContext(env):null;
}
async function call(env,ctx,table,method,body,id="") {
  if(!TABLES.has(table)&&!(method==="GET"&&EXTERNAL.has(table)))throw Error("restore_table_denied");
  const url=new URL("https://api.airtable.com/v0/"+ctx.baseId+"/"+table+(id?"/"+id:""));
  url.searchParams.set("returnFieldsByFieldId","true");
  const r=await env.AIRTABLE_HTTP.fetch(new Request(url,{method,headers:{authorization:"Bearer synthetic-only","content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})}));
  if(!r.ok)throw Error("restore_fixture_http_"+r.status);
  return r.json();
}
export async function restoreKenjiOriginalsQa(env,receipts,externalMappings=[]) {
  const ctx=ctxFor(env);
  if(!ctx)throw Error("archive_qa_isolation_required");
  if(!Array.isArray(receipts)||!receipts.length||receipts.length>8||!Array.isArray(externalMappings)||externalMappings.length>200)throw Error("restore_manifest_invalid");
  const rows=[],schemas=new Map(),sourceRefs=new Set(),mapping=new Map(),newIds=new Set();
  for(const receipt of receipts){
    const {snapshot}=await recoverKenjiOriginalsQa(env,receipt);
    if(schemas.has(snapshot.table_id)&&!same(schemas.get(snapshot.table_id),snapshot.fields))throw Error("restore_schema_mismatch");
    schemas.set(snapshot.table_id,snapshot.fields);
    for(const row of snapshot.records){
      const k=ref(snapshot.table_id,row.id);
      if(sourceRefs.has(k)||rows.some(r=>r.row.id===row.id))throw Error("restore_duplicate_original_id");
      sourceRefs.add(k);rows.push({table:snapshot.table_id,row,scalars:{},links:[]});
    }
  }
  // Entire graph and writable values checked before any create.
  const sourceIds=new Set(rows.map(x=>x.row.id));
  for(const row of rows){
    const fields=new Map(schemas.get(row.table).map(f=>[f.id,f]));
    for(const [id,value] of Object.entries(row.row.cellValuesByFieldId)){
      const f=fields.get(id);
      if(!f)throw Error("restore_unknown_field");
      if(f.type==="multipleAttachments"){
        if(value!=null&&(!Array.isArray(value)||value.length))throw Error("restore_attachment_binary_required");
        continue;
      }
      if(f.type==="multipleRecordLinks"){
        const target=f.options?.linkedTableId;
        if((!TABLES.has(target)&&!EXTERNAL.has(target))||!Array.isArray(value)||!value.every(rid)||new Set(value).size!==value.length)throw Error("restore_link_invalid");
        row.links.push({id,target,oldIds:value});continue;
      }
      // Airtable returns a choice object, but writes take the choice name.
      // Keep the original object intact in the archive, never enable typecast.
      if(row.table==="tblBKz15qVNQPhbAf" && id==="fld2C5aVkRQmGNiNN" && f.type==="singleSelect"){
        if(value?.id!=="selUd7JdX6Igs6Ajc" || value.name!=="success")throw Error("restore_access_result_invalid");
        row.scalars[id]=value.name;continue;
      }
      if(f.type==="singleSelect"){
        const option=HISTORY_CHOICES.get(row.table+":"+id);
        if(!option || value?.id!==option[0] || value.name!==option[1])
          throw Error("restore_history_choice_invalid");
        row.scalars[id]=value.name;continue;
      }
      // Airtable assigns createdTime on create. Validate against the original
      // metadata and preserve it only in the immutable snapshot.
      if(row.table==="tblFHmfpB2TTrzO2e" && id==="fldvkKwCgOtDq0UNn" && f.type==="createdTime"){
        if(typeof value!=="string" || value!==row.row.createdTime)throw Error("restore_history_time_invalid");
        continue;
      }
      if(!SCALARS.has(f.type)||!(value===null||["string","number","boolean"].includes(typeof value))||
         (typeof value==="number"&&!Number.isFinite(value)))throw Error("restore_field_type_not_supported");
      row.scalars[id]=value;
    }
  }
  for(const m of externalMappings){
    if(!EXTERNAL.has(m?.table_id)||!rid(m.old_id)||!rid(m.new_id)||sourceIds.has(m.old_id)||sourceIds.has(m.new_id)||
       mapping.has(ref(m.table_id,m.old_id))||newIds.has(m.new_id))throw Error("restore_external_mapping_invalid");
    // Exact synthetic fixture lookup, never create/update external Client.
    const target=await call(env,ctx,m.table_id,"GET",null,m.new_id);
    if(target?.id!==m.new_id)throw Error("restore_external_mapping_unverified");
    mapping.set(ref(m.table_id,m.old_id),m.new_id);newIds.add(m.new_id);
  }
  for(const row of rows)for(const link of row.links)for(const oldId of link.oldIds){
    const key=ref(link.target,oldId);
    if(!sourceRefs.has(key)&&!mapping.has(key))throw Error("restore_unresolved_reference");
  }
  // Claim the exact source set once in private QA R2. A partial failure
  // stays reserved and requires review; never create a second set blindly.
  const jobHash=await sha(JSON.stringify({receipts:receipts.map(r=>r.sha256).sort(),externalMappings:[...externalMappings].sort((a,b)=>ref(a.table_id,a.old_id).localeCompare(ref(b.table_id,b.old_id)))}));
  const path=ctx.prefix+"/kenji-restore/v1/"+jobHash+".json";
  const claim=JSON.stringify({schema:"mmd.kenji_restore_fixture.v1",state:"reserved",job_sha256:jobHash,count:rows.length});
  const put=await ctx.bucket.put(path,claim,{onlyIf:new Headers({"if-none-match":"*"}),httpMetadata:{contentType:"application/json"}});
  if(!put)return {status:"blocked",reason:"restore_claim_exists",created:0,verified:0,record_id_mapping:[],no_delete:true};
  const loaded=await ctx.bucket.get(path);
  if(!loaded||!loaded.etag||await loaded.text()!==claim)throw Error("restore_claim_unverified");
  const mapped=[],verified=[];
  try{
    // Pass 1: create non-linked values and retain the old -> new IDs returned
    // by the fixture API. Never try to set Airtable id or createdTime.
    for(const table of schemas.keys()){
      const tableRows=rows.filter(x=>x.table===table);
      for(let i=0;i<tableRows.length;i+=10){
        const batch=tableRows.slice(i,i+10);
        const response=await call(env,ctx,table,"POST",{records:batch.map(x=>({fields:x.scalars}))});
        if(!Array.isArray(response?.records)||response.records.length!==batch.length)throw Error("restore_create_receipt_invalid");
        for(let j=0;j<batch.length;j++){
          const newRow=response.records[j],old=batch[j];
          if(!rid(newRow?.id)||sourceIds.has(newRow.id)||newIds.has(newRow.id)||!same(newRow.fields||{},old.scalars))throw Error("restore_create_receipt_invalid");
          newIds.add(newRow.id);mapping.set(ref(table,old.row.id),newRow.id);mapped.push({table_id:table,old_id:old.row.id,new_id:newRow.id});
        }
      }
    }
    // Pass 2: patch remapped links, including cross-table and cycles.
    for(const table of schemas.keys()){
      const tableRows=rows.filter(x=>x.table===table&&x.links.length);
      for(let i=0;i<tableRows.length;i+=10){
        const records=tableRows.slice(i,i+10).map(x=>({id:mapping.get(ref(table,x.row.id)),fields:Object.fromEntries(x.links.map(l=>[l.id,l.oldIds.map(id=>mapping.get(ref(l.target,id)))]))}));
        const response=await call(env,ctx,table,"PATCH",{records});
        if(!Array.isArray(response?.records)||response.records.length!==records.length)throw Error("restore_link_receipt_invalid");
        for(const expected of records){const row=response.records.find(x=>x.id===expected.id);
          if(!row||!Object.entries(expected.fields).every(([k,v])=>same(row.fields?.[k],v)))throw Error("restore_link_receipt_invalid");}
      }
    }
    // Full readback: the fixture values and every mapped link must match.
    for(const x of rows){
      const newId=mapping.get(ref(x.table,x.row.id));
      const expected={...x.scalars,...Object.fromEntries(x.links.map(l=>[l.id,l.oldIds.map(id=>mapping.get(ref(l.target,id)))]))};
      const result=await call(env,ctx,x.table,"GET",null,newId);
      if(result.id!==newId||!same(result.fields||{},expected))throw Error("restore_readback_mismatch");
      verified.push(newId);
    }
    const completed=JSON.stringify({schema:"mmd.kenji_restore_fixture.v1",state:"verified",job_sha256:jobHash,count:rows.length,mapping:mapped});
    const done=await ctx.bucket.put(path,completed,{onlyIf:new Headers({"if-match":'"'+loaded.etag+'"'}),httpMetadata:{contentType:"application/json"}});
    const confirmation=done?await ctx.bucket.get(path):null;
    if(!confirmation||await confirmation.text()!==completed)throw Error("restore_final_receipt_unverified");
    return {status:"verified",created:mapped.length,verified:verified.length,record_id_mapping:mapped,no_delete:true,original_created_time_preserved_in_backup:true};
  }catch(error){
    return {status:"partial_review_required",reason:String(error?.message||"restore_failed"),created:mapped.length,verified:verified.length,record_id_mapping:mapped,no_delete:true};
  }
}
