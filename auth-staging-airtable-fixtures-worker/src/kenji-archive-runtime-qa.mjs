// PR #3924: one-shot private fixture Worker runtime QA. No public HTTP test route.
import fixtureWorker, { createKenjiReceiptRestoreFixtureSession } from "./index.mjs";
import { runKenjiDeliveryReceiptQaTurn } from "../../shared/kenji-delivery-receipt-qa.mjs";
import { restoreKenjiOriginalsQa } from "../../shared/kenji-original-restore-qa.mjs";
import { readKenjiHistoryArchive } from "../../shared/kenji-history-archive.mjs";
import { handleKenjiControlRequest } from "../../admin-worker/src/kenji-control-endpoints.js";
import { readCustomerActivity30d } from "../../admin-worker/src/audience-brief-live.js";

const BASE="app_auth_staging_fixture", PREFIX="qa/"+BASE+"/", USER="U00000000000000000000000000000001", OTHER="U00000000000000000000000000000002";
const RUN="pr3924-live-20261228-1646", END=Date.parse("2026-12-28T17:10:00Z");
const EVIDENCE=PREFIX+"kenji-runtime-evidence/v1/"+RUN+"/";
const INBOX="tblFHmfpB2TTrzO2e", AI="tbljCYfYqfm8gBTPq", MATRIX="tblS6iRgPjYLBqZJh", CLIENTS="tblVv58TCbwh5j1fS", CLIENT="rec00000000000099";
const EXPECTED=[["b5405c345effa5af5048b00f2fee9534a49aa26f87d1c26bb1c76ec2386d8150",47744,200],["81b1c165cbb6d8373fb36f1ae7d433799ce26377613c9987f2af23eb7543cf0c",47854,200],["4dd6c2769ba8ed564e36d2cc27110f07650427e38a582d2f312bc42a9c2f06cb",691,1]];
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const requireCase=(condition,label)=>{if(!condition)throw Error(label);};
const json=(x,status=200)=>Response.json(x,{status});
function guardedBucket(bucket) {
  const allowedRead=["kenji-history/v1/","kenji-originals/v1/","kenji-delivery/v1/","kenji-restore/v1/","kenji-runtime-evidence/v1/"];
  const allowedWrite=["kenji-delivery/v1/","kenji-restore/v1/","kenji-runtime-evidence/v1/"+RUN+"/"];
  const check=(key,types)=>typeof key==="string"&&types.some(p=>key.startsWith(PREFIX+p))&&!key.includes("..");
  return {async get(key){if(!check(key,allowedRead))throw Error("QA_READ_DENIED");return bucket.get(key);},
    async put(key,data,options){if(!check(key,allowedWrite))throw Error("QA_WRITE_DENIED");return bucket.put(key,data,options);}};
}
function scopedEnv(raw,fixture,bucket) {
  if(raw.AIRTABLE_BASE_ID!==BASE||raw.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID!==BASE||raw.AIRTABLE_API_KEY!=="synthetic-only"||
    ["MMD_AIRTABLE_ARCHIVE_MODE","KENJI_HISTORY_ARCHIVE_READ_MODE","KENJI_DELIVERY_RECEIPT_MODE","KENJI_ORIGINAL_RESTORE_MODE"].some(k=>raw[k]!=="qa"))throw Error("QA_CONFIG_DENIED");
  return {AIRTABLE_BASE_ID:BASE,MMD_AIRTABLE_ARCHIVE_QA_BASE_ID:BASE,AIRTABLE_API_KEY:"synthetic-only",MMD_AIRTABLE_ARCHIVE_MODE:"qa",
    KENJI_HISTORY_ARCHIVE_READ_MODE:"qa",KENJI_DELIVERY_RECEIPT_MODE:"qa",KENJI_ORIGINAL_RESTORE_MODE:"qa",
    AIRTABLE_HTTP:fixture.airtable,LINE_HTTP:fixture.line,MMD_AIRTABLE_ARCHIVE:bucket};
}
async function receiptTest(env) {
  let calls=0;const event=(suffix,redelivery=false)=>({type:"message",source:{type:"user",userId:OTHER},message:{id:RUN+"-"+suffix,text:"Synthetic only"},deliveryContext:{isRedelivery:redelivery}});
  const sent=async()=>{calls++;return {sent:true}};
  const result=await Promise.all(Array.from({length:8},()=>runKenjiDeliveryReceiptQaTurn(env,event("race"),sent)));
  const retry=await runKenjiDeliveryReceiptQaTurn(env,event("race",true),sent);
  requireCase(calls===1&&result.filter(x=>x.status==="sent").length===1&&retry.status==="blocked","receipt_duplicate");
  let uncertainCalls=0;const uncertain=async()=>{uncertainCalls++;return {}};
  const fail=await runKenjiDeliveryReceiptQaTurn(env,event("uncertain"),uncertain);
  const blocked=await runKenjiDeliveryReceiptQaTurn(env,event("uncertain",true),uncertain);
  const missing=await runKenjiDeliveryReceiptQaTurn(env,event("missing",true),sent);
  requireCase(fail.status==="uncertain"&&blocked.status==="blocked"&&uncertainCalls===1&&missing.status==="blocked"&&calls===1,"receipt_uncertain_or_missing");
  return {concurrent_requests:8,simulated_success_dispatches:calls,retry:retry.status,uncertain:fail.status,uncertain_replay:blocked.status,missing_redelivery:missing.status,real_R2_conditionals:true};
}
async function matrixTest(env) {
  const archive=await readKenjiHistoryArchive(env,OTHER);
  requireCase(archive.status==="ready"&&archive.inbox.length===401&&archive.ai.length===401&&archive.shards===3,"archive_401");
  const hash=await sha("line_ofc:"+OTHER),last="qa3924_ai_400",row=archive.ai.find(x=>x.fields.event_id===last);
  requireCase(Boolean(row),"archive_target_row");
  const cases={};
  for(const scenario of ["archive","live","wrong-owner","matrix-mismatch"]){
    const scoped={...env,AIRTABLE_HTTP:{async fetch(req){
      const u=new URL(req.url);if(req.method!=="GET"||u.origin!=="https://api.airtable.com"||!u.pathname.startsWith("/v0/"+BASE+"/")||req.headers.get("authorization")!=="Bearer synthetic-only")throw Error("QA_MATRIX_ENDPOINT_DENIED");
      if(u.pathname.endsWith(CLIENTS)||u.pathname.endsWith(CLIENTS+"/"+CLIENT))return json({records:[{id:CLIENT,fields:{"Client Name":"Synthetic QA Client",line_user_id:OTHER}}]});
      if(u.pathname.endsWith(MATRIX))return json({records:[{id:"rec00000000000091",fields:{Client:[CLIENT],conversation_id_hash:scenario==="matrix-mismatch"?"wrong":hash,last_event_id:last,topic:"synthetic current matrix",live_truth_required:true}}]});
      if(u.pathname.endsWith(AI))return json({records:scenario==="live"||scenario==="wrong-owner"?[{...row,fields:{...row.fields,line_user_id:scenario==="wrong-owner"?USER:OTHER}}]:[]});
      if(u.pathname.endsWith(INBOX))return json({records:[]});
      throw Error("QA_MATRIX_TABLE_DENIED");
    }}};
    const response=await handleKenjiControlRequest(new Request("https://qa.invalid/v1/admin/kenji/control/conversations?view=matrix&line_user_id="+OTHER),scoped);
    const data=await response.json();cases[scenario]={http:response.status,source:data.last_event_source??null,exact:data.last_event?.event_id===last};
    if(scenario==="matrix-mismatch"){requireCase(response.status===400,"matrix_mismatch");continue;}
    requireCase(response.status===200&&data.last_event_source===({"archive":"archive","live":"live","wrong-owner":"identity_mismatch"})[scenario]&&Boolean(data.last_event)=== (scenario!=="wrong-owner")&&data.live_truth_wins===true,"matrix_"+scenario);
    if(data.last_event)requireCase(data.last_event.event_id===last,"matrix_exact_id");
  }
  return {inbox:archive.inbox.length,ai:archive.ai.length,shards:archive.shards,cases};
}
async function reportTest(env) {
  const now=Date.parse("2026-12-28T00:00:00Z"),stamp="fldwQ7bkMtguRxqz7",who="fldll0EoyTHt0jHHP";
  const row=(n,at,user=USER)=>({id:"rec"+String(n).padStart(14,"0"),fields:{[stamp]:at,[who]:user}});
  const old=row(4,"2026-11-27T23:59:59Z");
  let active=[row(1,"2026-11-28T00:00:00Z"),row(2,"2026-12-27T00:00:00Z"),row(3,"2026-12-28T00:00:00Z",OTHER),old,row(5,"2026-12-28T00:06:00Z"),{id:"rec00000000000006",createdTime:"2026-12-25T00:00:00Z",fields:{[who]:OTHER}}];
  let fetchCount=0;const scoped={...env,AIRTABLE_HTTP:{async fetch(req){const u=new URL(req.url);requireCase(req.method==="GET"&&u.origin==="https://api.airtable.com"&&u.pathname==="/v0/"+BASE+"/"+AI&&u.searchParams.get("returnFieldsByFieldId")==="true"&&req.headers.get("authorization")==="Bearer synthetic-only","report_request_denied");fetchCount++;return json(u.searchParams.get("offset")?{records:active.slice(3)}:{records:active.slice(0,3),offset:"page2"});}}};
  const before=await readCustomerActivity30d(scoped,now);active=active.filter(x=>x!==old);const after=await readCustomerActivity30d(scoped,now);
  requireCase(before.available&&before.events_30d===4&&before.unique_contacts_30d===2&&JSON.stringify(before)===JSON.stringify(after)&&fetchCount===4,"report_boundary");
  const archive=await readKenjiHistoryArchive(env,OTHER);const anchor=Date.parse("2026-12-28T16:00:00Z"),cutoff=anchor-30*864e5;
  const inWindow=rows=>rows.filter(x=>{const t=Date.parse(x.fields.created_at);return t>=cutoff&&t<=anchor}).length;
  requireCase(archive.status==="ready"&&inWindow(archive.inbox)===380&&inWindow(archive.ai)===380,"report_archive_window");
  return {actual_audience_reader:{before,after,requests:fetchCount},archive_window:{anchor:new Date(anchor).toISOString(),inbox:380,ai:380,excluded_each:21},note:"audience reader remains hot-only; archive window separately verified"};
}
async function restoreTest(env,fixture) {
  const receipts=EXPECTED.map(([sha256,bytes,count])=>({key:"kenji-originals/v1/"+AI+"/"+sha256+".json",sha256,bytes,count,table_id:AI}));
  const links=[{table_id:CLIENTS,old_id:CLIENT,new_id:fixture.clientId}];
  const r=await restoreKenjiOriginalsQa(env,receipts,links);
  requireCase(r.status==="verified"&&r.created===401&&r.verified===401&&new Set(r.record_id_mapping.map(x=>x.new_id)).size===401,"restore_"+r.status+"_"+(r.reason||"invalid"));
  const again=await restoreKenjiOriginalsQa(env,receipts,links);
  requireCase(again.status==="blocked"&&fixture.counts.deletes===0&&fixture.counts.creates===401,"restore_duplicate");
  return {created:r.created,verified:r.verified,unique_new_ids:new Set(r.record_id_mapping.map(x=>x.new_id)).size,mapping_sha256:await sha(JSON.stringify(r.record_id_mapping)),duplicate_restore:again.status,fixture_counts:fixture.counts,original_sha256_verified:receipts.map(x=>x.sha256)};
}
async function run(raw,scheduledTime) {
  if(Date.now()>END||scheduledTime>END)return;
  const bucket=guardedBucket(raw.MMD_AIRTABLE_ARCHIVE),fixture=createKenjiReceiptRestoreFixtureSession(),env=scopedEnv(raw,fixture,bucket);
  const claim=await bucket.put(EVIDENCE+"claim.json",JSON.stringify({run:RUN,scheduledTime,started_at:new Date().toISOString()}),{onlyIf:new Headers({"if-none-match":"*"}),httpMetadata:{contentType:"application/json"}});
  if(!claim)return;
  const output={run:RUN,source_commit:"84112df21cd7ad71ac86dcb8068fc32382d4ec1c",worker:"auth-staging-airtable-fixtures-worker-staging",runtime:"cloudflare-worker",started_at:new Date().toISOString(),cases:{},actual_line:0,actual_airtable:0,real_record_deletes:0};
  for(const [name,fn] of [["delivery_receipt",()=>receiptTest(env)],["kenji_matrix",()=>matrixTest(env)],["report_30d",()=>reportTest(env)],["restore_mapping",()=>restoreTest(env,fixture)]]){
    try{output.cases[name]={pass:true,result:await fn()};}catch(error){output.cases[name]={pass:false,error:String(error?.message||"qa_failed").slice(0,250)};}
  }
  output.finished_at=new Date().toISOString();output.passed=Object.values(output.cases).filter(x=>x.pass).length;output.total=4;
  await bucket.put(EVIDENCE+"result.json",JSON.stringify(output),{onlyIf:new Headers({"if-none-match":"*"}),httpMetadata:{contentType:"application/json"}});
}
export default {fetch:fixtureWorker.fetch.bind(fixtureWorker),scheduled(controller,env,ctx){ctx.waitUntil(run(env,controller.scheduledTime));}};
