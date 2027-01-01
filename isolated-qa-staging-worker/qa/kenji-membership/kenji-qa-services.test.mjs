import {inspectQaServices} from "./kenji-qa-services.mjs";
import test from "node:test";
import assert from "node:assert/strict";
const id="U"+"a".repeat(32), links=[["first","qa-private-line-fixture"],[id,"qa-private-line-second-fixture"]];
const env={QA_ENABLED:"true",QA_LINE_CHANNEL_ID:"2012247942",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_SUBJECT:"first",
QA_STANDARD_READER:{async isolatedStatus(a,b,c){assert.deepEqual([a,b,c],[id,id,"premium-display"]);return {tier:"Premium",state:"active",payment_enabled:false}}}};
test("refuse other subjects or environments", async()=>{
  for(const patch of [{QA_ENABLED:"false"},{QA_LINE_SUBJECT:id},{QA_LINE_CHANNEL_ID:"other"}])
    assert.equal((await inspectQaServices({...env,...patch},links)).reason,"identity");
});
test("cannot use production secrets or contact a profile on the wrong OA",async t=>{
  const spy=t.mock.method(globalThis,"fetch",async()=>Response.json({basicId:"other"}));
  const result=await inspectQaServices({...env,QA_KENJI_LINE_ACCESS_TOKEN:"fixture",TELEGRAM_BOT_TOKEN:"production",GOOGLE_DRIVE_REFRESH_TOKEN:"production"},links);
  assert.equal(result.line,"mismatch");
  assert.equal(result.telegram,"not_configured");
  assert.equal(result.drive,"not_configured");
  assert.equal(spy.mock.calls.length,1);
  assert.equal(spy.mock.calls[0].arguments[1].method,"GET");
});

test("service errors retain only the stage and status, not URLs or responses",async t=>{
  t.mock.method(globalThis,"fetch",async()=>new Response("sensitive",{status:401}));
  const r=await inspectQaServices({...env,QA_KENJI_LINE_ACCESS_TOKEN:"fixture",QA_KENJI_DRIVE_READ_TOKEN:"fixture",QA_KENJI_TELEGRAM_TOKEN:"123:fixture"},links);
  assert.deepEqual(r,{ok:false,readOnly:true,line:"line_info_http_401",drive:"drive_root_http_401",telegram:"bot_info_http_401"});
});

test("network failure strips private details",async t=>{
  t.mock.method(globalThis,"fetch",async()=>{throw new TypeError("network unavailable sensitive");});
  const r=await inspectQaServices({...env,QA_KENJI_LINE_ACCESS_TOKEN:"fixture"},links);
  assert.equal(r.line,"line_info_network");
});
