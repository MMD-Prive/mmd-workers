// QA-only exact-event receipt gate, same private R2 bucket. No message text,
// reply token or user ID is copied into a receipt. No LINE production calls.
import { archiveQaContext } from "./airtable-archive-qa.mjs";

const SCHEMA="mmd.kenji_delivery_receipt.v1";
const TABLE="tbljCYfYqfm8gBTPq";
const MAX_BYTES=4096;
const STATES=new Set(["reserved","sent","handoff","uncertain"]);
async function bounded(task,ms=1500){
  let timer;
  try{return await Promise.race([Promise.resolve().then(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("receipt_timeout")),ms);})]);}
  finally{clearTimeout(timer);}
}
export const deliveryReceiptQaRequested=env=>env.KENJI_DELIVERY_RECEIPT_MODE==="qa";
function contextFor(env) {
  return deliveryReceiptQaRequested(env)&&env.AIRTABLE_API_KEY==="synthetic-only"?archiveQaContext(env):null;
}
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
function eventKey(event) {
  const source=event?.message?.id || event?.webhookEventId;
  return typeof source==="string"&&/^[A-Za-z0-9._:-]{3,111}$/.test(source)? "kai_line_"+source:"";
}
export async function deliveryReceiptKey(event) {
  const id=eventKey(event);
  if(!id)throw Error("receipt_event_identity_invalid");
  return "kenji-delivery/v1/"+await hash(id)+".json";
}
function valid(data,baseId,eventHash) {
  return data?.schema===SCHEMA&&data.base_id===baseId&&data.event_sha256===eventHash&&STATES.has(data.state)&&
    typeof data.claim==="string"&&/^[0-9a-f-]{36}$/.test(data.claim)&&Number.isFinite(Date.parse(data.updated_at));
}
async function readReceipt(ctx,key,eventHash) {
  try {
    const o=await bounded(()=>ctx.bucket.get(ctx.prefix+"/"+key));
    if(!o)return {status:"missing"};
    if(typeof o.size==="number"&&o.size>MAX_BYTES)return {status:"invalid"};
    const raw=await bounded(()=>o.text());
    if(new TextEncoder().encode(raw).length>MAX_BYTES)return {status:"invalid"};
    const data=JSON.parse(raw);
    if(!valid(data,ctx.baseId,eventHash)||typeof o.etag!=="string"||!o.etag)return {status:"invalid"};
    return {status:"ready",data,etag:o.etag};
  } catch {return {status:"unavailable"};}
}
function decision(status,reason) {
  return {ok:true,synthetic:true,dispatched:false,status,reason};
}
async function readHot(env,ctx,id) {
  try {
    const url=new URL("https://api.airtable.com/v0/"+ctx.baseId+"/"+TABLE);
    url.searchParams.set("maxRecords","2");
    url.searchParams.set("filterByFormula",'{event_id}="'+id+'"');
    for(const field of ["event_id","final_status","handoff_required","payload_json"])url.searchParams.append("fields[]",field);
    const res=await bounded(()=>env.AIRTABLE_HTTP.fetch(new Request(url,{headers:{authorization:"Bearer synthetic-only"}})));
    if(!res.ok)return {status:"unavailable"};
    const data=await bounded(()=>res.json());
    if(!Array.isArray(data?.records)||data.records.length>1)return {status:"ambiguous"};
    if(!data.records.length)return {status:"missing"};
    const row=data.records[0],f=row.fields;
    if(!/^rec[A-Za-z0-9]{14}$/.test(row.id||"")||f?.event_id!==id)return {status:"ambiguous"};
    let p;
    try {p=JSON.parse(f.payload_json||"{}");}catch{return {status:"ambiguous"};}
    if(!p||typeof p!=="object"||Array.isArray(p))return {status:"ambiguous"};
    // A conflicting sent/failed status is uncertainty, never permission to retry.
    if(f.handoff_required===true||f.final_status==="escalated")return {status:"handoff"};
    if(p.line_delivery_succeeded===true||f.final_status==="sent")return {status:"sent"};
    return {status:"ambiguous"};
  }catch{return {status:"unavailable"};}
}
function body(ctx,eventHash,state,claim=crypto.randomUUID()) {
  return {schema:SCHEMA,base_id:ctx.baseId,event_sha256:eventHash,state,claim,updated_at:new Date().toISOString()};
}
async function conditionalPut(ctx,key,data,headers) {
  const raw=JSON.stringify(data);
  try {
    const put=await bounded(()=>ctx.bucket.put(ctx.prefix+"/"+key,raw,{onlyIf:new Headers(headers),httpMetadata:{contentType:"application/json"}}));
    if(!put)return null;
    const verified=await readReceipt(ctx,key,data.event_sha256);
    return verified.status==="ready"&&JSON.stringify(verified.data)===raw?verified:null;
  } catch {return null;}
}
// Both signed QA entry points call this before legacy intake, per-case,
// payment routing or any normal LINE send. The injected synthetic callback
// is the only dispatch. This is deliberately not a production send path.
export async function runKenjiDeliveryReceiptQaTurn(env,event,dispatch) {
  const ctx=contextFor(env);
  if(!ctx)return decision("blocked","receipt_qa_isolation_required");
  const id=eventKey(event);
  if(!id||event?.source?.type!=="user"||!["U00000000000000000000000000000001","U00000000000000000000000000000002"].includes(event.source.userId))return decision("blocked","receipt_event_identity_invalid");
  const eventHash=await hash(id),key=await deliveryReceiptKey(event);
  const archived=await readReceipt(ctx,key,eventHash);
  if(archived.status==="ready")return decision("blocked","receipt_"+archived.data.state);
  if(archived.status!=="missing")return decision("blocked","receipt_"+archived.status);
  const hot=await readHot(env,ctx,id);
  if(["sent","handoff"].includes(hot.status)){
    // Copy only terminal, exact-event evidence. A competing claim cannot
    // overwrite an existing receipt; whichever wins still suppresses retry.
    await conditionalPut(ctx,key,body(ctx,eventHash,hot.status),{"if-none-match":"*"});
    return decision("blocked","hot_receipt_"+hot.status);
  }
  if(hot.status!=="missing")return decision("blocked","hot_receipt_"+hot.status);
  // A missing archive is not proof an old event was never sent.
  if(event.deliveryContext?.isRedelivery!==false)return decision("blocked","redelivery_receipt_missing");
  if(typeof dispatch!=="function")return decision("blocked","synthetic_dispatch_unavailable");
  const reserved=await conditionalPut(ctx,key,body(ctx,eventHash,"reserved"),{"if-none-match":"*"});
  if(!reserved)return decision("blocked","receipt_claim_unavailable_or_exists");
  let outcome="uncertain",dispatched=false;
  try {
    dispatched=true;
    const r=await bounded(()=>dispatch({event_sha256:eventHash}));
    if(r?.sent===true&&r?.handoff!==true)outcome="sent";
    else if(r?.handoff===true&&r?.sent!==true)outcome="handoff";
  }catch {}
  const finalized=await conditionalPut(ctx,key,body(ctx,eventHash,outcome,reserved.data.claim),{"if-match":'"'+reserved.etag+'"'});
  return {ok:true,synthetic:true,dispatched,status:finalized?outcome:"reserved",reason:finalized?"receipt_recorded":"receipt_finalize_unverified"};
}
// Fixture-specific endpoint, never LINE API. No raw customer text/token.
export async function handleKenjiDeliveryReceiptQaEvents(env,events) {
  if(!Array.isArray(events)||events.length!==1)return Response.json({ok:false,synthetic:true,error:"qa_single_event_required"},{status:400});
  const dispatch=typeof env.LINE_HTTP?.fetch==="function"?async evidence=>{
    const res=await env.LINE_HTTP.fetch(new Request("https://qa.invalid/kenji-delivery-simulated",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer synthetic-only"},body:JSON.stringify(evidence)}));
    if(!res.ok)return {};
    return res.json();
  }:null;
  return Response.json(await runKenjiDeliveryReceiptQaTurn(env,events[0],dispatch));
}
