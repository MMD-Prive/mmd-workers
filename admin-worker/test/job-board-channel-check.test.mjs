import test from "node:test";
import assert from "node:assert/strict";
import {handleJobBoardTelegramBridge} from "../src/job-board-telegram-bridge.js";
import {handleAdminBroadcastRead,isAdminBroadcastReadRequest,runChannelCheck} from "../src/job-board-owner-publish.js";

function fixture() {
  const id="recABCDEFGHIJKLMN",fields={working_name:"Fixture",status:"Active",line_user_id:"U"+"a".repeat(32),
    telegram_user_id:"12345678",telegram_verified_at:"2026-12-15T00:00:00Z",telegram_verification_status:"verified"};
  const calls=[],seen=new Set(), operation_id=crypto.randomUUID();
  const env={AIRTABLE_API_KEY:"mock",AIRTABLE_FETCH:async()=>Response.json({id,fields}),
    JOB_BOARD_COMPCARDS:{put:async(k,v,opt)=>{if(opt&&seen.has(k))return null;seen.add(k);return {};}},
    AUTH_SERVICE_ADMIN_TO_TELEGRAM:"mock",CONFIRM_KEY:"mock",
    EVENTS_WORKER:{fetch:async r=>{calls.push(await r.json());return Response.json({ok:true,status:"sent"});}},
    TELEGRAM_ROUTER:{fetch:async r=>{calls.push(await r.json());return Response.json({ok:true,telegram:{ok:true}});}}};
  const send=async(channel,extra={},role="owner")=>(await runChannelCheck(new Request("https://example.org/check",{
    method:"POST",headers:{origin:"https://example.org","content-type":"application/json"},
    body:JSON.stringify({channel,name:"Fixture",operation_id,model_record_id:id,...extra})}),env,{role,id:"owner"})).json();
  return {send,fields,calls,env,id};
}
test("owner checks are scoped to one active verified contact and fixed text",async()=>{
  const {send,fields,calls}=fixture();
  assert.equal((await send("line",{},"staff")).state,"owner_required");
  assert.equal((await send("line",{name:"Wrong"})).state,"mismatch");
  assert.equal((await send("telegram",{text:"custom"})).state,"invalid");
  fields.telegram_verification_status="pending";
  assert.equal((await send("telegram")).state,"contact_unverified");
  fields.line_user_id="@handle";
  assert.equal((await send("line")).state,"contact_unverified");
  assert.equal(calls.length,0);
});
test("independent provider acknowledgments and no repeated operation",async()=>{
  const {send,calls}=fixture();
  for(const channel of ["line","telegram"]){
    assert.equal((await send(channel)).state,"accepted");
    assert.equal((await send(channel)).state,"already_attempted");
  }
  assert.equal(calls.length,2);
  assert.equal(calls[0].kind,"qa");
  assert.match(calls[1].text,/ทดสอบ/);
  assert.equal(calls[1].chat_id,"12345678");
});

const ref={job_id:"JOB-20261215-A1A2A3A4A5A6",application_ref:"APP-PERSON"};
const path="/v1/admin/jobs/broadcast/candidate-notice";
const sendNotice=async(env,body,role="owner")=>(await handleAdminBroadcastRead(new Request("https://example.org"+path,{
  method:"POST",headers:{origin:"https://example.org","content-type":"application/json"},body:JSON.stringify(body)
}),env,{role,id:"fixture"})).json();
test("individual invite uses bound Model LINE only and cannot accept arbitrary chat or URL",async()=>{
  const {env,id,calls}=fixture();
  env.PUBLIC_JOB_BOARD_WORKER={fetch:async()=>Response.json({ok:true,kind:"invite_telegram",reference:ref,model_record_id:id})};
  const body={...ref,action:"invite_telegram",operation_id:crypto.randomUUID()};
  assert.equal(isAdminBroadcastReadRequest(path,"POST"),true);
  assert.equal((await sendNotice(env,body,"staff")).state,"owner_required");
  assert.equal((await sendNotice(env,{...body,url:"custom"})).state,"invalid");
  assert.equal((await sendNotice(env,body)).state,"accepted");
  assert.equal((await sendNotice(env,body)).state,"already_attempted");
  assert.equal(calls.length,1);
  assert.equal(calls[0].model_record_id,id);
  assert.equal(calls[0].kind,"invite_telegram");
  assert.equal(calls[0].job_id,ref.job_id);
});
test("one owner action only resends a matching Final to the verified Telegram",async()=>{
  const {env,calls}=fixture();
  const body={...ref,action:"resend_final",kind:"selected",event_id:"a".repeat(32),operation_id:crypto.randomUUID()};
  const result={ok:true,event_id:body.event_id,kind:body.kind,reference:ref,telegram:{id:"12345678",verification:"telegram_bot_private_start"}};
  env.PUBLIC_JOB_BOARD_WORKER={fetch:async()=>Response.json(result)};
  assert.equal((await sendNotice(env,{...body,kind:"released"})).state,"refresh_required");
  assert.equal((await sendNotice(env,{...body,chat_id:"111111"})).state,"invalid");
  assert.equal((await sendNotice(env,body)).state,"accepted");
  assert.equal((await sendNotice(env,body)).state,"already_attempted");
  assert.equal(calls.length,1);
  assert.equal(calls[0].chat_id,result.telegram.id);
  assert.match(calls[0].text,/ยังไม่ใช่การยืนยันงาน/);
});
test("new private Start alerts Per with a scoped link only once and no personal identifiers",async()=>{
  const {env,calls}=fixture();
  env.PRICING_REVIEW_TELEGRAM_PER_ID="12345678";
  let first=true;
  env.PUBLIC_JOB_BOARD_WORKER={fetch:async()=>Response.json({ok:true,telegram_verified:true,newly_verified:first,state:first?"verified":"already_verified",...ref})};
  const req=new Request("https://admin-worker.internal/__internal/telegram-identity-bind",{method:"POST",headers:{"x-mmd-service-binding":"telegram-worker"}});
  const proof={operation:"consume_job_board_contact",start_arg:"jbt_"+"a".repeat(43),telegram_user_id:"8888888",telegram_chat_id:"8888888",chat_type:"private",is_bot:false};
  await handleJobBoardTelegramBridge(req,env,proof);
  first=false;await handleJobBoardTelegramBridge(req,env,proof);
  assert.equal(calls.length,1);
  assert.equal(calls[0].chat_id,env.PRICING_REVIEW_TELEGRAM_PER_ID);
  assert.match(calls[0].text,/application_ref=APP-PERSON/);
  assert.doesNotMatch(calls[0].text,/8888888|jbt_/);
});

test("LINE invitation uses only the rechecked recipient and the original job URL",async t=>{
  const {handleJobBoardModelLine}=await import("../../events-worker/src/job-board-model-line.js");
  const {createHash}=await import("node:crypto");
  const id="recABCDEFGHIJKLMN",line="U"+"a".repeat(32),out=[];
  const env={MODEL_LINE_CHANNEL_ACCESS_TOKEN:"fixture",AIRTABLE_BASE_ID:"fixture",AIRTABLE_TABLE_MODELS:"Models",AIRTABLE_API_KEY:"fixture"};
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if(url.startsWith("https://api.airtable.com/"))return Response.json({id,fields:{line_user_id:line}});
    out.push(JSON.parse(opts.body));return Response.json({});
  });
  const send=extra=>handleJobBoardModelLine(new Request("https://events-worker.internal/__internal/model/job-board/line",{
    method:"POST",headers:{"x-mmd-service-caller":"admin-worker"},body:JSON.stringify({kind:"invite_telegram",model_record_id:id,
      recipient_hash:createHash("sha256").update(line).digest("hex"),operation_id:crypto.randomUUID(),
      job_id:"JOB-20261214-4B0C9E512589",application_ref:"APP-TEST-1",...extra})}),env,()=>({ok:true}));
  assert.equal((await send({to:line})).status,400);
  assert.equal((await send({recipient_hash:"b".repeat(64)})).status,409);
  assert.equal((await send({})).status,200);
  assert.equal(out.length,1);assert.equal(out[0].to,line);
  assert.ok(out[0].messages[0].text.endsWith("https://mmdbkk.com/j/4B0C9E512589"));
});
