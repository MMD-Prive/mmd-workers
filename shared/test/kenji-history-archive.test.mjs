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
