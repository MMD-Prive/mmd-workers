import test from "node:test";
import assert from "node:assert/strict";
import {createKenjiReceiptRestoreFixtureSession} from "../../auth-staging-airtable-fixtures-worker/src/index.mjs";
import {handleKenjiDeliveryReceiptQaEvents,runKenjiDeliveryReceiptQaTurn,deliveryReceiptKey} from "../kenji-delivery-receipt-qa.mjs";
import {backupKenjiOriginalsQa} from "../airtable-archive-qa.mjs";
import {restoreKenjiOriginalsQa} from "../kenji-original-restore-qa.mjs";
const BASE="app_auth_staging_fixture",AI="tbljCYfYqfm8gBTPq",INBOX="tblFHmfpB2TTrzO2e",CLIENTS="tblVv58TCbwh5j1fS",PREFIX="qa/"+BASE+"/";
const F1="fld00000000000001",F2="fld00000000000002",F3="fld00000000000003",F4="fld00000000000004";
const id=n=>"rec"+String(n).padStart(14,"0");
const event=(msg="receipt-3924",isRedelivery=false)=>({type:"message",source:{type:"user",userId:"U00000000000000000000000000000001"},message:{id:msg,text:"Synthetic only"},deliveryContext:{isRedelivery},replyToken:"never-copy-token"});
function setup(options={}){
  const fixture=createKenjiReceiptRestoreFixtureSession(options),objects=new Map();let seq=0;
  const bucket={async put(key,raw,opts={}){
    const old=objects.get(key),headers=opts.onlyIf;
    if(headers?.get("if-none-match")==="*"&&old)return null;
    if(headers?.has("if-match")&&headers.get("if-match")!=='"'+old?.etag+'"')return null;
    const etag="fixture-"+(++seq);objects.set(key,{raw,etag});return {etag};},
    async get(key){const row=objects.get(key);return row?{etag:row.etag,size:new TextEncoder().encode(row.raw).length,text:async()=>row.raw}:null;}};
  const env={AIRTABLE_BASE_ID:BASE,AIRTABLE_API_KEY:"synthetic-only",AIRTABLE_HTTP:fixture.airtable,LINE_HTTP:fixture.line,MMD_AIRTABLE_ARCHIVE:bucket,MMD_AIRTABLE_ARCHIVE_MODE:"qa",MMD_AIRTABLE_ARCHIVE_QA_BASE_ID:BASE,KENJI_DELIVERY_RECEIPT_MODE:"qa",KENJI_ORIGINAL_RESTORE_MODE:"qa"};
  return {fixture,objects,env,bucket};
}
const send=async(f,e)=> (await handleKenjiDeliveryReceiptQaEvents(f.env,[e])).json();
test("one synthetic dispatch in concurrent same-id requests, later redelivery suppressed by permanent receipt",async()=>{
  const f=setup();
  const result=await Promise.all(Array.from({length:8},()=>send(f,event())));
  assert.equal(result.filter(r=>r.dispatched).length,1);assert.equal(f.fixture.counts.dispatches,1);
  assert.equal((await send(f,event("receipt-3924",true))).reason,"receipt_sent");
  const key=PREFIX+await deliveryReceiptKey(event());
  const data=JSON.parse(f.objects.get(key).raw);
  assert.equal(data.state,"sent");assert.doesNotMatch(JSON.stringify(data),/never-copy-token|Synthetic only|U000000000/);
});
test("exact old hot receipt gets archived and suppresses replay, then survives missing Airtable",async()=>{
  const f=setup({hotEvents:[{id:id(12),fields:{event_id:"kai_line_receipt-3924",final_status:"sent",payload_json:'{"line_delivery_succeeded":true}'}}]});
  assert.equal((await send(f,event("receipt-3924",true))).reason,"hot_receipt_sent");
  f.env.AIRTABLE_HTTP.fetch=async()=>{throw Error("offline")};
  assert.equal((await send(f,event("receipt-3924",true))).reason,"receipt_sent");
  assert.equal(f.fixture.counts.dispatches,0);
});
test("missing receipt for redelivery, ambiguous hot duplicate, offline storage, invalid event and production all block",async()=>{
  const f=setup();
  assert.equal((await send(f,event("receipt-3924",true))).reason,"redelivery_receipt_missing");
  assert.equal((await send(f,{...event(),message:{text:"no id"}})).reason,"receipt_event_identity_invalid");
  const duplicate={id:id(12),fields:{event_id:"kai_line_receipt-3924",final_status:"sent",payload_json:"{}"}};
  const d=setup({hotEvents:[duplicate,{...duplicate,id:id(13)}]});assert.equal((await send(d,event())).reason,"hot_receipt_ambiguous");
  const off=setup({hotFailure:true});assert.equal((await send(off,event())).reason,"hot_receipt_unavailable");
  f.env.AIRTABLE_BASE_ID=f.env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID="appsV1ILPRfIjkaYg";
  assert.equal((await send(f,event())).reason,"receipt_qa_isolation_required");
  for(const x of [f,d,off])assert.equal(x.fixture.counts.dispatches,0);
});
test("uncertain transport or failed final receipt stays non-retryable",async()=>{
  const f=setup({dispatchOutcome:{sent:false}});
  assert.equal((await send(f,event())).status,"uncertain");
  assert.equal((await send(f,event("receipt-3924",true))).reason,"receipt_uncertain");assert.equal(f.fixture.counts.dispatches,1);
  const g=setup(),put=g.bucket.put.bind(g.bucket);
  g.bucket.put=(k,v,o)=>o?.onlyIf?.has("if-match")?null:put(k,v,o);
  assert.equal((await send(g,event())).status,"reserved");
  assert.equal((await send(g,event("receipt-3924",true))).reason,"receipt_reserved");
  assert.equal(g.fixture.counts.dispatches,1);
});
test("R2 corruption or outage never falls through to dispatch; multi event rejected",async()=>{
  const f=setup();const key=PREFIX+await deliveryReceiptKey(event());
  f.objects.set(key,{raw:"{broken",etag:"x"});assert.equal((await send(f,event())).dispatched,false);
  f.bucket.get=async()=>{throw Error("R2 unavailable")};assert.equal((await send(f,event())).reason,"receipt_unavailable");
  assert.equal((await handleKenjiDeliveryReceiptQaEvents(f.env,[event(),event("other")])).status,400);
  assert.equal(f.fixture.counts.dispatches,0);
});
test("handoff is terminal and no duplicate dispatch",async()=>{
  const f=setup({dispatchOutcome:{handoff:true}});assert.equal((await send(f,event())).status,"handoff");
  assert.equal((await send(f,event())).reason,"receipt_handoff");assert.equal(f.fixture.counts.dispatches,1);
});
const str={id:F1,name:"Text",type:"singleLineText"}, flag={id:F2,name:"Flag",type:"checkbox"}, num={id:F3,name:"Number",type:"number"};
const link=(t)=>({id:F4,name:"Links",type:"multipleRecordLinks",options:{linkedTableId:t}});
const original=(n,fields)=>({id:id(n),createdTime:"2026-09-22T10:00:00Z",cellValuesByFieldId:fields});
test("restore 401 original synthetic records, cyclic cross-table links, false and zero; map and full readback, second run blocked",async()=>{
  const f=setup(),receipts=[];
  const a=Array.from({length:400},(_,i)=>original(1000+i,{[F1]:"ต้นฉบับ "+i,[F2]:false,[F3]:0,[F4]:[id(2000)]}));
  for(let i=0;i<a.length;i+=200)receipts.push(await backupKenjiOriginalsQa(f.env,AI,[str,flag,num,link(INBOX)],a.slice(i,i+200)));
  receipts.push(await backupKenjiOriginalsQa(f.env,INBOX,[str,flag,num,link(AI)],[original(2000,{[F1]:"inbox",[F2]:false,[F3]:0,[F4]:[id(1000),id(1399)]})]));
  const result=await restoreKenjiOriginalsQa(f.env,receipts);
  assert.equal(result.status,"verified");assert.equal(result.created,401);assert.equal(result.verified,401);
  assert.equal(new Set(result.record_id_mapping.map(m=>m.new_id)).size,401);assert.ok(result.record_id_mapping.every(m=>m.old_id!==m.new_id));
  assert.equal(f.fixture.counts.patches,401);assert.equal(f.fixture.counts.deletes,0);
  assert.equal((await restoreKenjiOriginalsQa(f.env,receipts)).status,"blocked");assert.equal(f.fixture.counts.creates,401);
});
test("verified external Client mapping read, never patch original Client or invent foreign keys",async()=>{
  const f=setup(),r=await backupKenjiOriginalsQa(f.env,AI,[str,link(CLIENTS)],[original(100,{[F1]:"test",[F4]:[id(99)]})]);
  await assert.rejects(restoreKenjiOriginalsQa(f.env,[r]),/restore_unresolved_reference/);assert.equal(f.fixture.counts.creates,0);
  const result=await restoreKenjiOriginalsQa(f.env,[r],[{table_id:CLIENTS,old_id:id(99),new_id:f.fixture.clientId}]);
  assert.equal(result.status,"verified");assert.equal(result.verified,1);assert.equal(f.fixture.counts.creates,1);assert.equal(f.fixture.counts.patches,1);
});
test("unsupported attachment binary and cross-reference errors stop before any create; production denied",async()=>{
  const f=setup(),r=await backupKenjiOriginalsQa(f.env,AI,[str,{id:F4,name:"Attachment",type:"multipleAttachments"}],[original(100,{[F1]:"test",[F4]:[{id:"att00000000000001",url:"https://example.invalid/fixture"}]})]);
  await assert.rejects(restoreKenjiOriginalsQa(f.env,[r]),/restore_attachment_binary_required/);
  assert.equal(f.fixture.counts.creates,0);
  f.env.AIRTABLE_BASE_ID=f.env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID="appsV1ILPRfIjkaYg";
  await assert.rejects(restoreKenjiOriginalsQa(f.env,[r]),/archive_qa_isolation_required/);
  assert.equal(f.fixture.counts.creates,0);
});
test("readback mismatch leaves restore claim reserved, no automatic recreation or delete",async()=>{
  const f=setup({badReadback:true}),r=await backupKenjiOriginalsQa(f.env,AI,[str],[original(100,{[F1]:"test"})]);
  const a=await restoreKenjiOriginalsQa(f.env,[r]);assert.equal(a.status,"partial_review_required");assert.equal(a.reason,"restore_readback_mismatch");
  assert.equal((await restoreKenjiOriginalsQa(f.env,[r])).status,"blocked");assert.equal(f.fixture.counts.creates,1);assert.equal(f.fixture.counts.deletes,0);
});

test("Access Log QA round-trips 51 distinct events, verifies IDs and rejects replay",async()=>{
  const f=setup(),table="tblBKz15qVNQPhbAf",result="fld2C5aVkRQmGNiNN";
  const fields=[{id:F1,name:"Event ID",type:"singleLineText"},{id:result,name:"Result",type:"singleSelect"}];
  const rows=Array.from({length:51},(_,i)=>original(i+100,{[F1]:"qa-event-"+i,[result]:{id:"selUd7JdX6Igs6Ajc",name:"success",color:"blueLight2"}}));
  const receipt=await backupKenjiOriginalsQa(f.env,table,fields,rows);
  const restored=await restoreKenjiOriginalsQa(f.env,[receipt]);
  assert.equal(restored.status,"verified");assert.equal(restored.verified,51);
  assert.deepEqual(restored.record_id_mapping.map(m=>m.old_id),rows.map(r=>r.id));
  assert.equal(new Set(restored.record_id_mapping.map(m=>m.new_id)).size,51);
  assert.equal((await restoreKenjiOriginalsQa(f.env,[receipt])).status,"blocked");
  const bad=await backupKenjiOriginalsQa(f.env,table,fields,[original(900,{[result]:{name:"success",id:"wrong"}})]);
  await assert.rejects(restoreKenjiOriginalsQa(f.env,[bad]),/restore_access_result_invalid/);
  assert.equal(f.fixture.counts.creates,51);assert.equal(f.fixture.counts.deletes,0);
});

test("historical LINE choice and created time: validate before creation, preserve original metadata only",async()=>{
 const f=setup(),time="fldvkKwCgOtDq0UNn",status="fldCiOnawlgMkRPju",choice={id:"selGbu97epAB1puEg",name:"done"};
 const fields=[{id:time,name:"created_at",type:"createdTime"},{id:status,name:"status",type:"singleSelect"}];
 const source=original(300,{[status]:choice});source.cellValuesByFieldId[time]=source.createdTime;
 for(const [k,v,err] of [[status,{...choice,name:"new"},/choice_invalid/],[status,{...choice,id:"fake"},/choice_invalid/],[time,"2026-10-30T00:00:00Z",/time_invalid/]]){
   const bad=await backupKenjiOriginalsQa(f.env,INBOX,fields,[{...source,cellValuesByFieldId:{...source.cellValuesByFieldId,[k]:v}}]);
   await assert.rejects(restoreKenjiOriginalsQa(f.env,[bad]),err);
 }
 assert.equal(f.fixture.counts.creates,0);
 const receipt=await backupKenjiOriginalsQa(f.env,INBOX,fields,[source]);
 const restored=await restoreKenjiOriginalsQa(f.env,[receipt]);
 assert.equal(restored.verified,1);
 const row=await f.fixture.airtable.fetch(new Request("https://api.airtable.com/v0/"+BASE+"/"+INBOX+"/"+restored.record_id_mapping[0].new_id,{headers:{authorization:"Bearer synthetic-only"}}));
 assert.deepEqual((await row.json()).fields,{[status]:"done"});
});
