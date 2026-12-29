import "./kenji-delivery-restore-qa.test.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { archiveQaContext, verifiedArchivePut } from "../airtable-archive-qa.mjs";
import { KENJI_HISTORY_ARCHIVE_SCHEMA, historyArchiveKey, readKenjiHistoryArchive } from "../kenji-history-archive.mjs";
import { buildKenjiLineConversationHistory } from "../../member-dashboard-chat-worker/src/kenji-line-conversation-history.mjs";
import { handleKenjiControlRequest } from "../../admin-worker/src/kenji-control-endpoints.js";

const USER = "U00000000000000000000000000000001";
const OTHER = "U00000000000000000000000000000002";
const BASE = "app_auth_staging_fixture";
const INBOX = "tblFHmfpB2TTrzO2e";
const AI = "tbljCYfYqfm8gBTPq";
const CLIENT = "rec00000000000099";
const event = (user = USER, source = "user") => ({type:"message",source:{type:source,userId:user},message:{id:"msg-current",type:"text",text:"เปลี่ยนเป็นสามทุ่มนะ"}});
function inbox(id, msg, created, content, user=USER) {
  return {id:"rec"+String(id).padStart(14,"0"),fields:{line_user_id:user,inbox_id:"line_"+msg,line_id:msg,source:"line",created_at:created,payload_json:JSON.stringify({raw_text:content,source_user_id:user,source_message_id:msg})}};
}
function ai(id,msg,created,content,sent=true,user=USER) {
  return {id:"rec"+String(id).padStart(14,"0"),fields:{line_user_id:user,event_id:"kai_line_"+msg,channel:"LINE_OFC",created_at:created,generated_reply:content,final_status:"sent",payload_json:JSON.stringify({line_delivery_attempted:true,line_delivery_succeeded:sent,line_delivery_status:sent?200:500})}};
}
function archive(user=USER) {
  return {schema:KENJI_HISTORY_ARCHIVE_SCHEMA,base_id:BASE,line_user_id:user,
    inbox:[inbox(1,"msg-old","2026-09-22T10:00:00Z","เสาร์นี้ สองทุ่ม สุขุมวิท",user)],
    ai:[ai(2,"msg-old","2026-09-22T10:01:00Z","ตกลงเสาร์ สองทุ่ม สุขุมวิท",true,user),ai(3,"msg-failed","2026-09-22T10:02:00Z","FAILED MUST NOT RECALL",false,user)]};
}
function setup({hotInbox=[],hotAI=[],clientUser=USER,failHot=false}={}) {
  const objects=new Map(), requests=[], reads=[], writes=[];
  const bucket={async put(key,body){writes.push(key);objects.set(key,body)},async get(key){reads.push(key);return objects.has(key)?{size:new TextEncoder().encode(objects.get(key)).length,text:async()=>objects.get(key)}:null;}};
  const service={async fetch(req){
    assert.equal(req.method,"GET");
    const url=new URL(req.url); assert.equal(url.hostname,"api.airtable.com"); assert.equal(url.pathname.split("/")[2],BASE);
    requests.push(url.pathname);
    if(url.pathname.endsWith(INBOX))return failHot?Response.json({}, {status:503}):Response.json({records:hotInbox});
    if(url.pathname.endsWith(AI))return failHot?Response.json({}, {status:503}):Response.json({records:hotAI});
    if(url.pathname.endsWith("tblVv58TCbwh5j1fS"))return Response.json({records:[{id:CLIENT,fields:{"Client Name":"Synthetic Client",line_user_id:clientUser}}]});
    if(url.pathname.endsWith("tblS6iRgPjYLBqZJh"))return Response.json({records:[]});
    throw new Error("unexpected synthetic endpoint");
  }};
  const env={AIRTABLE_BASE_ID:BASE,AIRTABLE_API_KEY:"synthetic-only",AIRTABLE_HTTP:service,MMD_AIRTABLE_ARCHIVE:bucket,MMD_AIRTABLE_ARCHIVE_MODE:"qa",MMD_AIRTABLE_ARCHIVE_QA_BASE_ID:BASE,KENJI_HISTORY_ARCHIVE_READ_MODE:"qa",KENJI_LINE_CONVERSATION_SHADOW_ENABLED:"true"};
  return {env,objects,requests,reads,writes,async seed(data=archive(),keyUser=USER){const path=await verifiedArchivePut(archiveQaContext(env),await historyArchiveKey(keyUser),data);return path;}};
}
const readLine=(env,e=event())=>buildKenjiLineConversationHistory({env,event:e,fetchImpl:async()=>{throw Error("external fetch blocked")}});
const readAdmin=(env,query="line_user_id="+USER)=>handleKenjiControlRequest(new Request("https://qa.invalid/v1/admin/kenji/control/conversations?view=history&"+query),env);
test("archived-only LINE history restores day/time/area, proven reply, correction; no failed reply or writes",async()=>{
  const f=setup();const key=await f.seed(); const before=f.writes.length;
  const h=await readLine(f.env);
  assert.equal(h.available,true);assert.equal(h.coverage.archive_status,"ready");
  assert.deepEqual(h.turns.map(x=>x.role),["customer","assistant","customer"]);
  assert.equal(h.memory.summary,"ข้อมูลนัดหมายที่ลูกค้าระบุ: วัน เสาร์นี้ · เวลา 21:00 · พื้นที่ สุขุมวิท");
  assert.equal(h.memory.corrections[0].previous_value,"20:00");
  assert.doesNotMatch(JSON.stringify(h),/FAILED MUST NOT RECALL/);
  assert.ok(key.startsWith("qa/"+BASE+"/kenji-history/v1/"));
  assert.equal(f.writes.length,before);
});
test("current Airtable wins duplicate IDs and logical events, no cross-account hot rows",async()=>{
  const fresh=inbox(11,"msg-old","2026-09-22T10:00:00Z","เสาร์นี้ สองทุ่ม สาทร");
  const f=setup({hotInbox:[fresh,inbox(12,"msg-other","2026-09-22T10:30:00Z","OTHER SECRET",OTHER)],hotAI:[ai(13,"msg-old","2026-09-22T10:01:00Z","HOT REPLY"),ai(14,"msg-other","2026-09-22T10:30:00Z","OTHER REPLY",true,OTHER)]});
  await f.seed();const h=await readLine(f.env);
  assert.equal(h.turns.length,3); assert.equal(h.turns[1].content,"HOT REPLY");
  assert.match(h.memory.summary,/สาทร/);assert.doesNotMatch(JSON.stringify(h),/สุขุมวิท|OTHER SECRET|OTHER REPLY/);
});
test("same-account archive available if synthetic Airtable history unavailable; coverage explicit",async()=>{
  const f=setup({failHot:true});await f.seed();const h=await readLine(f.env);
  assert.equal(h.available,true);assert.equal(h.coverage.hot_history_available,false);
  assert.equal(h.coverage.archive_status,"ready");assert.equal(h.turns.length,3);
});
test("other LINE account never reads first account key or sees its history",async()=>{
  const f=setup();const first=await f.seed();f.reads.length=0;
  const h=await readLine(f.env,event(OTHER));
  assert.equal(h.coverage.archive_status,"missing");assert.equal(h.turns.length,1);
  assert.ok(!f.reads.includes(first));
});
test("corrupt archive identity/row identity/payload identity and base rejected together",async()=>{
  for(const mutate of [a=>{a.line_user_id=OTHER},a=>{a.inbox[0].fields.line_user_id=OTHER},a=>{a.ai[0].fields.payload_json=JSON.stringify({source_user_id:OTHER})},a=>{a.base_id="appsV1ILPRfIjkaYg"}]){
    const f=setup();const a=archive();mutate(a);await f.seed(a);const h=await readLine(f.env);
    assert.equal(h.coverage.archive_status,"invalid");assert.equal(h.turns.length,1);
  }
});
test("missing, malformed and oversized archive fail safely with current history",async()=>{
  const f=setup({hotInbox:[inbox(9,"msg-hot","2026-12-27T10:00:00Z","ข้อมูลปัจจุบัน")]});
  const h=await readLine(f.env);assert.equal(h.coverage.archive_status,"missing");assert.equal(h.turns.length,2);
  const key=await f.seed();f.objects.set(key,"{not json");
  const corrupt=await readLine(f.env);assert.equal(corrupt.coverage.archive_status,"invalid");assert.equal(corrupt.turns.length,2);
  f.objects.set(key,"x".repeat(2000001));
  assert.equal((await readKenjiHistoryArchive(f.env,USER)).status,"invalid");
  const over=archive();over.inbox=Array.from({length:201},(_,i)=>inbox(1000+i,"msg-"+i,"2026-09-22T10:00:00Z","synthetic"));await f.seed(over);
  assert.equal((await readKenjiHistoryArchive(f.env,USER)).status,"invalid");
});
test("archive unavailable: bounded returned without external call or fabricated history",async()=>{
  const f=setup();f.env.MMD_AIRTABLE_ARCHIVE.get=()=>new Promise(()=>{});
  assert.equal((await readLine(f.env)).coverage.archive_status,"unavailable");
});
test("production or non-user channel denied before R2/Airtable",async()=>{
  const f=setup();f.env.AIRTABLE_BASE_ID=f.env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID="appsV1ILPRfIjkaYg";
  assert.equal((await readLine(f.env)).reason,"archive_qa_isolation_required");
  assert.equal((await readAdmin(f.env)).status,503);
  f.env.AIRTABLE_BASE_ID=f.env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID=BASE;
  assert.equal((await readLine(f.env,event(USER,"group"))).reason,"archive_qa_isolation_required");
  assert.deepEqual(f.reads,[]);assert.deepEqual(f.requests,[]);
});
test("existing Admin q search retrieves archived matching text and only projection, no identity",async()=>{
  const f=setup();await f.seed();
  const r=await readAdmin(f.env,"client_id="+CLIENT+"&q="+encodeURIComponent("สุขุมวิท"));
  const h=await r.json();assert.equal(r.status,200);assert.equal(h.count,2);
  assert.equal(h.coverage.archive_status,"ready");assert.equal(h.coverage.full_legacy_line_archive,false);
  assert.equal(h.context_only,true);assert.equal(h.live_truth_wins,true);
  assert.doesNotMatch(JSON.stringify(h),new RegExp(USER+"|FAILED MUST NOT RECALL"));
});
test("Admin rejects ambiguous query or resolved/requested identity mismatch before R2",async()=>{
  const f=setup({clientUser:OTHER});await f.seed();f.reads.length=0;
  const a=await readAdmin(f.env,"email=synthetic@example.invalid");assert.equal(a.status,400);
  const b=await readAdmin(f.env,"line_user_id="+USER);assert.equal(b.status,400);
  assert.deepEqual(f.reads,[]);
});
test("disabled archive does not read R2 and default Airtable fetch contract unchanged",async()=>{
  const f=setup();f.env.KENJI_HISTORY_ARCHIVE_READ_MODE="";let calls=0;
  const h=await buildKenjiLineConversationHistory({env:f.env,event:event(),fetchImpl:async()=>{calls++;return Response.json({records:[]});}});
  assert.equal(calls,2);assert.equal(h.coverage.archive_status,undefined);assert.deepEqual(f.reads,[]);
});
test("live AI reply wins archive Inbox overlap and archive DONE without delivery is not a reply",async()=>{
  const f=setup({hotAI:[ai(33,"msg-old","2026-09-22T10:01:00Z","LIVE ANSWER")]});
  const a=archive();
  a.inbox.push({id:"rec00000000000041",fields:{line_user_id:USER,inbox_id:"line_outbound_msg-old",source:"line_oa",status:"done",created_at:"2026-09-22T10:01:00Z",payload_json:JSON.stringify({direction:"outbound",actual_sent:true,source_event_id:"msg-old",sent_text:"STALE ANSWER"})}});
  a.inbox.push({id:"rec00000000000042",fields:{line_user_id:USER,inbox_id:"line_outbound_msg-draft",source:"line_oa",status:"done",created_at:"2026-09-22T10:02:00Z",payload_json:JSON.stringify({direction:"outbound",source_event_id:"msg-draft",sent_text:"DRAFT ANSWER"})}});
  await f.seed(a);
  for (const h of [await readLine(f.env),await (await readAdmin(f.env)).json()]) {
    assert.equal(h.turns.filter(t=>t.role==="assistant").length,1);
    assert.equal(h.turns.find(t=>t.role==="assistant").content,"LIVE ANSWER");
    assert.doesNotMatch(JSON.stringify(h),/STALE ANSWER|DRAFT ANSWER/);
  }
});

import { KENJI_HISTORY_ARCHIVE_MANIFEST_SCHEMA } from "../kenji-history-archive.mjs";
import { backupKenjiOriginalsQa, recoverKenjiOriginalsQa, kenjiHistoryRetentionGate } from "../airtable-archive-qa.mjs";
import { redeliveryOutcomeFromAiEvent } from "../../member-dashboard-chat-worker/src/kenji-line-redelivery-policy.mjs";
import { readCustomerActivity30d } from "../../admin-worker/src/audience-brief-live.js";
const hashHex = async raw => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,"0")).join("");
async function seedShards(f, data, size=200) {
  const root=await historyArchiveKey(USER), parts=[], keys=[];
  for(let i=0;i<Math.max(data.inbox.length,data.ai.length);i+=size) {
    const part={...data,inbox:data.inbox.slice(i,i+size),ai:data.ai.slice(i,i+size)};
    const raw=JSON.stringify(part), sha256=await hashHex(raw);
    const receipt={sha256,bytes:new TextEncoder().encode(raw).length,inbox_count:part.inbox.length,ai_count:part.ai.length};
    parts.push(receipt);
    keys.push(await verifiedArchivePut(archiveQaContext(f.env),root.slice(0,-5)+"/parts/"+sha256+".json",part));
  }
  const manifest={schema:KENJI_HISTORY_ARCHIVE_MANIFEST_SCHEMA,base_id:BASE,line_user_id:USER,parts};
  const key=await f.seed(manifest);return {key,keys,manifest};
}
test("manifest shards restore 401 Inbox + 401 AI, including search past original 200-row cap",async()=>{
  const f=setup();const a=archive();a.inbox=Array.from({length:401},(_,i)=>inbox(1000+i,"shard-"+i,"2026-09-22T10:00:00Z","ARCHIVED INDEX "+i));
  a.ai=Array.from({length:401},(_,i)=>ai(2000+i,"shard-"+i,"2026-09-22T10:01:00Z","ARCHIVED ANSWER "+i));
  await seedShards(f,a);const r=await readKenjiHistoryArchive(f.env,USER);
  assert.equal(r.status,"ready");assert.equal(r.shards,3);assert.equal(r.inbox.length,401);assert.equal(r.ai.length,401);
  const admin=await (await readAdmin(f.env,"line_user_id="+USER+"&q="+encodeURIComponent("ARCHIVED INDEX 400"))).json();
  assert.equal(admin.count,1);assert.equal(admin.turns[0].content,"ARCHIVED INDEX 400");
  const line=await readLine(f.env);assert.equal(line.coverage.archive_inbox_rows,401);assert.equal(line.coverage.archive_ai_rows,401);
});
test("shard missing, checksum mismatch, duplicate archived IDs, excess pages fail without partial history",async()=>{
  const a=archive();a.inbox=[inbox(1,"shard-1","2026-09-22T10:00:00Z","one"),inbox(2,"shard-2","2026-09-22T10:00:00Z","two")];a.ai=[];
  for(const kind of ["missing","digest","duplicate","oversize"]) {
    const f=setup();let x={...a,inbox:[...a.inbox]};
    if(kind==="duplicate")x.inbox[1]={...x.inbox[1],id:x.inbox[0].id};
    const r=await seedShards(f,x,1);
    if(kind==="missing")f.objects.delete(r.keys[1]);
    if(kind==="digest")f.objects.set(r.keys[1],f.objects.get(r.keys[1]).replace("two","xxx"));
    if(kind==="oversize"){r.manifest.parts=Array(9).fill(r.manifest.parts[0]);await f.seed(r.manifest);}
    const read=await readKenjiHistoryArchive(f.env,USER);
    assert.equal(read.status,"invalid");assert.deepEqual(read.inbox,[]);
  }
});
test("Matrix resolves exact archived last event, live wins, invalid ownership never returns event",async()=>{
  const hash=await hashHex("line_ofc:"+USER);
  for(const scenario of ["archive","live","wrong-owner","missing","matrix-mismatch"]){
    const f=setup();if(scenario!=="missing")await f.seed();
    const original=f.env.AIRTABLE_HTTP.fetch.bind(f.env.AIRTABLE_HTTP);
    f.env.AIRTABLE_HTTP.fetch=async req=>{
      const url=new URL(req.url);
      if(url.pathname.endsWith("tblS6iRgPjYLBqZJh"))return Response.json({records:[{id:"rec00000000000091",fields:{Client:[CLIENT],conversation_id_hash:scenario==="matrix-mismatch"?"wrong":hash,last_event_id:"kai_line_msg-old",topic:"synthetic current matrix",live_truth_required:true}}]});
      if(url.pathname.endsWith(AI))return Response.json({records:scenario==="live"||scenario==="wrong-owner"?[ai(88,"msg-old","2026-12-01T10:00:00Z","CURRENT",true,scenario==="wrong-owner"?OTHER:USER)]:[]});
      return original(req);
    };
    const response=await handleKenjiControlRequest(new Request("https://qa.invalid/v1/admin/kenji/control/conversations?view=matrix&line_user_id="+USER),f.env);
    const result=await response.json();
    if(scenario==="matrix-mismatch"){assert.equal(response.status,400);continue;}
    assert.equal(response.status,200);assert.equal(result.matrix.topic,"synthetic current matrix");
    assert.equal(result.last_event_source,{archive:"archive",live:"live","wrong-owner":"identity_mismatch",missing:"missing"}[scenario]);
    assert.equal(Boolean(result.last_event),["archive","live"].includes(scenario));
    if(result.last_event)assert.equal(result.last_event.event_id,"kai_line_msg-old");
    assert.equal(result.live_truth_wins,true);assert.doesNotMatch(JSON.stringify(result),/CURRENT|ตกลงเสาร์|U0000000000000000000000000000000/);
  }
});
test("replaying sent/handoff event does not permit retry; deleting receipt would make event unseen",()=>{
  const sent=ai(99,"redelivery","2026-11-01T00:00:00Z","sent");
  assert.equal(redeliveryOutcomeFromAiEvent(sent).retry_allowed,false);
  assert.equal(redeliveryOutcomeFromAiEvent({id:sent.id,fields:{...sent.fields,final_status:"escalated",handoff_required:true,payload_json:"{}"}}).retry_allowed,false);
  assert.equal(redeliveryOutcomeFromAiEvent({id:sent.id,fields:{...sent.fields,final_status:"failed",payload_json:"{}"}}).retry_allowed,true);
  assert.equal(redeliveryOutcomeFromAiEvent(null).retry_allowed,true);
  assert.equal(kenjiHistoryRetentionGate(AI,sent).delete_allowed,false);
  assert.match(kenjiHistoryRetentionGate(AI,sent).reasons.join(),/dedup_redelivery/);
  assert.equal(kenjiHistoryRetentionGate(INBOX,sent).delete_allowed,false);
  assert.equal(kenjiHistoryRetentionGate("tblS6iRgPjYLBqZJh",sent).delete_allowed,false);
});
test("actual 30-day audience reader is unchanged after removing simulated old rows, boundary and contact dedupe correct",async()=>{
  const f=setup();const now=Date.parse("2026-12-28T00:00:00Z");
  const stamp="fldwQ7bkMtguRxqz7", who="fldll0EoyTHt0jHHP";
  const row=(n,at,user=USER)=>({id:"rec"+String(n).padStart(14,"0"),fields:{[stamp]:at,[who]:user}});
  const boundary=row(1,"2026-11-28T00:00:00Z"), recent=row(2,"2026-12-27T00:00:00Z"), other=row(3,"2026-12-28T00:00:00Z",OTHER), old=row(4,"2026-11-27T23:59:59Z"), future=row(5,"2026-12-28T00:06:00Z");
  const fallback={id:"rec00000000000006",createdTime:"2026-12-25T00:00:00Z",fields:{[who]:OTHER}};
  let active=[boundary,recent,other,old,future,fallback], fetchCount=0;
  f.env.AIRTABLE_HTTP.fetch=async req=>{fetchCount++;const u=new URL(req.url);assert.equal(u.pathname,"/v0/"+BASE+"/"+AI);assert.equal(u.searchParams.get("returnFieldsByFieldId"),"true");
    const offset=u.searchParams.get("offset");return Response.json(offset?{records:active.slice(3)}:{records:active.slice(0,3),offset:"page2"});};
  f.env.KENJI_REPORT_ARCHIVE_USERS=[USER];
  await f.seed({...archive(),inbox:[],ai:[]});
  const before=await readCustomerActivity30d(f.env,now);
  active=active.filter(x=>x!==old);
  const after=await readCustomerActivity30d(f.env,now);
  assert.equal(before.events_30d,4);assert.equal(before.unique_contacts_30d,2);assert.deepEqual(after,before);assert.equal(fetchCount,4);
  assert.match(kenjiHistoryRetentionGate(AI,{fields:{created_at:"2026-11-28T00:00:00Z"}},now).reasons.join(),/retain_30d/);
  assert.match(kenjiHistoryRetentionGate(AI,{fields:{created_at:"invalid"}},now).reasons.join(),/unknown_timestamp/);
});
test("report pagination malformed/repeated/duplicate returns unavailable instead of false totals",async()=>{
  for(const reason of ["airtable_metric_page_invalid","airtable_metric_offset_repeated","airtable_metric_duplicate_record"]){
    const f=setup();let n=0;f.env.AIRTABLE_HTTP.fetch=async()=>{n++;return Response.json(reason==="airtable_metric_page_invalid"?{}:reason==="airtable_metric_offset_repeated"?{records:[],offset:"same"}:{records:[{id:"rec00000000000001",fields:{}}],offset:n===1?"next":null});};
    const result=await readCustomerActivity30d(f.env,Date.now());assert.equal(result.available,false);assert.equal(result.reason,reason);
  }
});
test("full original field-ID snapshots recover 401 raw rows byte-exact; no Airtable writes or false ID restoration",async()=>{
  const f=setup();const fields=[{id:"fld00000000000001",name:"Text",type:"singleLineText"},{id:"fld00000000000002",name:"Links",type:"multipleRecordLinks",options:{linkedTableId:"tblVv58TCbwh5j1fS"}},{id:"fld00000000000003",name:"Attachment",type:"multipleAttachments"},{id:"fld00000000000004",name:"Flag",type:"checkbox"},{id:"fld00000000000005",name:"Points",type:"number"}];
  const records=Array.from({length:401},(_,i)=>({id:"rec"+String(10000+i).padStart(14,"0"),createdTime:"2026-09-22T10:00:00.000Z",cellValuesByFieldId:{fld00000000000001:"ต้นฉบับ "+i,fld00000000000002:[CLIENT],fld00000000000003:i===0?[{id:"att00000000000001",filename:"synthetic.txt",url:"https://example.invalid/fixture"}]:[],fld00000000000004:false,fld00000000000005:0}}));
  const restored=[];let attachment=false;
  for(let i=0;i<records.length;i+=200){const receipt=await backupKenjiOriginalsQa(f.env,AI,fields,records.slice(i,i+200));
    const result=await recoverKenjiOriginalsQa(f.env,receipt);
    assert.deepEqual(result.snapshot.fields,fields);assert.equal(result.airtable_write_permitted,false);assert.equal(result.recreate_requires_new_record_ids,true);assert.equal(result.restore_references_requires_verified_remap,true);
    attachment ||= result.attachment_binary_backup_required;restored.push(...result.snapshot.records);
  }
  assert.deepEqual(restored,records);assert.equal(attachment,true);assert.equal(f.requests.length,0);
  const receipt=await backupKenjiOriginalsQa(f.env,AI,fields,records.slice(0,1));
  f.objects.set("qa/"+BASE+"/"+receipt.key,f.objects.get("qa/"+BASE+"/"+receipt.key).replace("ต้นฉบับ","เสียหาย"));
  await assert.rejects(recoverKenjiOriginalsQa(f.env,receipt),/archive_object_missing_or_changed/);
  f.env.AIRTABLE_BASE_ID=f.env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID="appsV1ILPRfIjkaYg";
  await assert.rejects(backupKenjiOriginalsQa(f.env,AI,fields,records.slice(0,1)),/archive_qa_isolation_required/);
});

test("30-day merged activity includes R2-only accounts, dedupes per owner, fails closed on lost archive",async()=>{
  const f=setup(), at="2026-12-27T00:00:00Z", now=Date.parse(at);
  f.env.KENJI_REPORT_ARCHIVE_USERS=[USER,OTHER];
  await f.seed({...archive(),inbox:[],ai:[ai(10,"same",at,"ok")]});
  await f.seed({...archive(OTHER),inbox:[],ai:[ai(11,"same",at,"ok",true,OTHER)]},OTHER);
  let records=[{id:"rec00000000000012",fields:{fldwQ7bkMtguRxqz7:at,fldll0EoyTHt0jHHP:USER,fldLKqJoqprDDM7t6:"kai_line_same"}}];
  f.env.AIRTABLE_HTTP.fetch=async()=>Response.json({records});
  const before=await readCustomerActivity30d(f.env,now);
  assert.equal(before.events_30d,2);assert.equal(before.unique_contacts_30d,2);
  records=[];assert.deepEqual(await readCustomerActivity30d(f.env,now),before);
  f.objects.clear();assert.equal((await readCustomerActivity30d(f.env,now)).available,false);
});

import {previewKenjiHistoryArchive} from "../airtable-archive-qa.mjs";
test("archive preview requires a matched final delivery, keeps source, Matrix and receipt gates",()=>{
  const nowMs=Date.parse("2026-12-29T00:00:00Z"),t="2026-10-01T00:00:00Z";
  function data(){
    const input=inbox(100,"abc",t,"question"),reply=ai(101,"abc",t,"answer");
    Object.assign(input.fields,{status:"new"});
    Object.assign(reply.fields,{linked_console_inbox_id:"line_abc",risk_level:"medium",
      payload_json:JSON.stringify({...JSON.parse(reply.fields.payload_json),guard_blocked:false})});
    delete reply.fields.line_user_id;
    const output={id:"rec00000000000102",fields:{inbox_id:"line_outbound_abc",created_at:t,line_id:"outbound_abc",
      line_user_id:USER,status:"done",source:"line_oa",admin_note:"answer",payload_json:{direction:"outbound",
      source_event_id:"abc",actual_sent:true,delivery_status:"sent",sent_at:t,sent_text:"answer"}}};
    return {nowMs,ai:[reply],inbox:[input,output],matrix:[{last_event_id:"other"}],
      inventory:{ai:["kai_line_abc"],inbox:["line_abc","line_outbound_abc"],complete:true}};
  }
  const wrapped=data();
  wrapped.ai[0].fields.generated_reply="two\nwords";
  wrapped.inbox[1].fields.admin_note=wrapped.inbox[1].fields.payload_json.sent_text="two words";
  assert.equal(previewKenjiHistoryArchive(wrapped).ai[0].reason,"backup_review");
  const report=previewKenjiHistoryArchive(data());
  assert.equal(report.delete_allowed,false);
  assert.deepEqual(report.ai.map(x=>x.reason),["backup_review"]);
  assert.equal(report.inbox[1].reason,"backup_review");
  assert.notEqual(report.inbox[0].reason,"backup_review");
  assert.ok([...report.ai,...report.inbox].every(x=>x.delete_allowed===false));
  assert.throws(()=>previewKenjiHistoryArchive({...data(),matrix:[]}),/inventory_incomplete/);
  for(const change of [
    x=>x.matrix[0].last_event_id="abc",x=>x.matrix[0].pending_reference="kai_line_abc",
    x=>x.inventory.ai.push("kai_line_abc"),x=>x.inventory.inbox.push("line_abc"),
    x=>x.inbox[0].fields.line_user_id=OTHER,x=>x.inbox[1].fields.line_user_id=OTHER,
    x=>x.ai[0].fields.generated_reply="draft",x=>x.ai[0].fields.handoff_required=true,
    x=>x.ai[0].fields.linked_payment_ref="held",x=>x.inbox[0].fields.linked_session=["ref"],
    x=>x.ai[0].fields.payload_json="{}",x=>x.ai[0].fields.risk_level="high",
    x=>x.inbox[1].fields.payload_json.actual_sent=false,x=>x.ai[0].fields.created_at="2026-11-29T00:00:00Z",
    x=>x.inbox[1].fields.admin_note="changed",x=>x.ai[0].fields.line_user_id=OTHER]){
    const input=data();change(input);const z=previewKenjiHistoryArchive(input);
    assert.ok([...z.ai,...z.inbox].every(x=>x.reason!=="backup_review"));
  }
});

test("ownerless replies require one confirmed outbound row across all shards", async () => {
  const t="2026-10-01T00:00:00Z";
  function sample() {
    const reply=ai(3,"abc",t,"two\nwords");
    delete reply.fields.line_user_id;
    reply.fields.linked_console_inbox_id="line_abc";
    reply.fields.payload_json={...JSON.parse(reply.fields.payload_json),guard_blocked:false};
    const out=inbox(2,"outbound_abc",t,"two words");
    Object.assign(out.fields,{source:"line_oa",status:"done",admin_note:"two words",
      payload_json:{direction:"outbound",source_event_id:"abc",actual_sent:true,delivery_status:"sent",sent_text:"two words"}});
    return {...archive(),inbox:[inbox(1,"abc",t,"question"),out],ai:[reply]};
  }
  for (const split of [false,true]) {
    const f=setup(), a=sample();
    if(split) await seedShards(f,a,1); else await f.seed(a);
    const result=await readKenjiHistoryArchive(f.env,USER);
    assert.equal(result.status,"ready");
    assert.equal(result.ai[0].fields.line_user_id,USER);
    assert.equal(result.ai[0].fields.generated_reply,"two\nwords");
    assert.equal(result.inbox[1].fields.admin_note,"two words");
    assert.equal(a.ai[0].fields.line_user_id,undefined);
  }
  for(const mutate of [
    a=>a.inbox.pop(),a=>a.inbox[1].fields.line_user_id=OTHER,
    a=>a.ai[0].fields.payload_json.source_user_id=OTHER,
    a=>a.ai[0].fields.linked_console_inbox_id="line_other",
    a=>a.ai[0].fields.generated_reply="twowords",
    a=>a.ai[0].fields.payload_json.line_delivery_status=500,
    a=>a.inbox[1].fields.payload_json.actual_sent=false,
    a=>a.inbox.push({...a.inbox[1],id:"rec00000000000004"}),
    a=>a.ai.push({...a.ai[0],id:"rec00000000000005"})
  ]){
    const f=setup(),a=sample();mutate(a);await seedShards(f,a,1);
    assert.deepEqual(await readKenjiHistoryArchive(f.env,USER),{status:"invalid",ai:[],inbox:[]});
  }
});

test("ownerless live event overlaps R2: Matrix and report require verified identity",async()=>{
  const t="2026-10-01T00:00:00Z",f=setup(),hash=await hashHex("line_ofc:"+USER);
  const reply=ai(3,"abc",t,"two\nwords");
  delete reply.fields.line_user_id;
  reply.fields.linked_console_inbox_id="line_abc";
  reply.fields.payload_json={...JSON.parse(reply.fields.payload_json),guard_blocked:false};
  const out=inbox(2,"outbound_abc",t,"two words");
  Object.assign(out.fields,{source:"line_oa",status:"done",admin_note:"two words",
    payload_json:{direction:"outbound",source_event_id:"abc",actual_sent:true,delivery_status:"sent",sent_text:"two words"}});
  await f.seed({...archive(),inbox:[out],ai:[reply]});
  f.env.KENJI_REPORT_ARCHIVE_USERS=[USER];
  const original=f.env.AIRTABLE_HTTP.fetch.bind(f.env.AIRTABLE_HTTP);
  let rows=[reply],outputs=[out];
  f.env.AIRTABLE_HTTP.fetch=async req=>{
    const url=new URL(req.url);
    if(url.pathname.endsWith("tblS6iRgPjYLBqZJh"))return Response.json({records:[{id:"rec00000000000091",fields:{Client:[CLIENT],conversation_id_hash:hash,last_event_id:"kai_line_abc"}}]});
    if(url.pathname.endsWith(AI))return Response.json({records:rows});
    if(url.pathname.endsWith(INBOX))return Response.json({records:outputs});
    return original(req);
  };
  const matrix=async()=>await (await handleKenjiControlRequest(new Request("https://qa.invalid/v1/admin/kenji/control/conversations?view=matrix&line_user_id="+USER),f.env)).json();
  assert.equal((await matrix()).last_event_source,"live");
  outputs=[];assert.equal((await matrix()).last_event_source,"live");
  outputs=[out,out];assert.equal((await matrix()).last_event_source,"identity_mismatch");
  outputs=[{...out,fields:{...out.fields,line_user_id:OTHER}}];assert.equal((await matrix()).last_event_source,"identity_mismatch");
  rows=[reply,reply];assert.equal((await matrix()).last_event_source,"identity_mismatch");
  const metric=()=>readCustomerActivity30d(f.env,Date.parse(t));
  rows=[];const baseline=await metric();assert.equal(baseline.events_30d,1);
  rows=[{id:reply.id,fields:{fldwQ7bkMtguRxqz7:t,fldLKqJoqprDDM7t6:"kai_line_abc"}}];
  assert.deepEqual(await metric(),baseline);
  rows[0].id="rec00000000000066";
  assert.equal((await metric()).reason,"archive_identity_conflict");
  rows[0].fields.fldvFSHjZQ5tLBLd4="line_abc";assert.deepEqual(await metric(),baseline);
  rows[0].fields.fldwQ7bkMtguRxqz7="2026-10-02T00:00:00Z";
  assert.equal((await metric()).reason,"archive_identity_conflict");
});
