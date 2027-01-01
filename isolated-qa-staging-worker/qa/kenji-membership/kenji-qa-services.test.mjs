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

import {runHirightQA} from "./kenji-qa-services.mjs";
import {runConciergeCheck} from "./check-post-payment-4035.mjs";
test("closed on mismatched display name, otherwise only Hiright receives the QA pair",async t=>{
  let name="other",sent=0;
  const configs={...env,QA_KENJI_LINE_ACCESS_TOKEN:"fixture",QA_KENJI_DRIVE_READ_TOKEN:"fixture",QA_KENJI_TELEGRAM_TOKEN:"123:fixture"};
  t.mock.method(globalThis,"fetch",async(url,opt)=>{
    const u=new URL(url),room=Number(u.searchParams.get("chat_id"));
    if(opt.method==="POST"){
      assert.equal(url,"https://api.line.me/v2/bot/message/push");
      const body=JSON.parse(opt.body);
      assert.equal(body.to,id);assert.equal(body.messages.length,2);sent++;
      return Response.json({sentMessages:[{},{}]});
    }
    if(url.endsWith("/info"))return Response.json({basicId:"@009aubub",displayName:"KenjiQA"});
    if(url.endsWith(id))return Response.json({userId:id,displayName:name});
    if(u.hostname==="www.googleapis.com"){
      const key=u.pathname.split("/").pop();
      return Response.json({id:key,name:key.startsWith("1U")?"Standard":"Premium",parents:["1kUIClLTvn07t9U3mg7nbSSRbzSnfg033"],shared:false,trashed:false,mimeType:"application/vnd.google-apps.folder",permissions:[{type:"user",role:"owner"}]});
    }
    return Response.json({result:{getMe:{username:"mmd_kenji_staging_bot",id:9093618323},getChat:{id:room,title:"KenjiQA · "+(room===-5512288859?"Standard":"Premium"),type:"group"},getChatAdministrators:[{status:"creator",user:{username:"mmdprive"}}],getChatMemberCount:2}[u.pathname.split("/").pop()]});
  });
  assert.equal((await runHirightQA(configs,links,runConciergeCheck)).ok,false);
  assert.equal(sent,0);name="Hiright";
  assert.equal((await runHirightQA(configs,links,runConciergeCheck)).accepted,true);
  assert.equal(sent,1);
});
