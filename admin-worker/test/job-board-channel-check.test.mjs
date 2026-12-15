import test from "node:test";
import assert from "node:assert/strict";
import {runChannelCheck} from "../src/job-board-channel-check.js";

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
  return {send,fields,calls};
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
