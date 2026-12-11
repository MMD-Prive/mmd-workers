import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runApprovedCategoryTurn} from '../src/kenji-category-turn.mjs';
import {categoryReplyTransportAllowed} from '../src/kenji-reply-category-gate.mjs';
import {claimKenjiModelEvent} from '../src/index.js';

const prompt='ชวนคุยเรื่องงานอดิเรกหน่อย';
const answer='ช่วงนี้คุณชอบทำงานอดิเรกอะไรครับ?';
const clear={ok:true,controls:{all_kenji_mutations:false,line_oa_auto_reply:false,model_keyword_auto_reply:false}};
const kill={ok:true,controls:{...clear.controls,model_keyword_auto_reply:true}};
const deniedFetch=()=>assert.fail('Unexpected real network');
globalThis.fetch=deniedFetch;

async function run({text=prompt,on=true,initial=clear,fresh=[clear,clear],owner=[],dedupe=false,
  redelivery=false,overrideAnswer=answer,postback,mode='approved_qa_promo',membership=false}={}){
  const calls={model:0,send:0,claim:0,runtime:0,owner:0};
  const env={LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:mode,
    LINE_KENJI_MODEL_ENABLED:String(on),OPENAI_API_KEY:'fixture-key',
    ...(membership?{MEMBER_PAGES_WORKER:{fetch:async()=>Response.json(membership)}}:{})};
  const e={type:'message',mode:'active',timestamp:Date.now(),replyToken:'fixture-token',
    source:{type:'user',userId:'U'+'a'.repeat(32)},message:{id:'fixture-event',type:'text',text},
    deliveryContext:{isRedelivery:redelivery},postback};
  const decision=await runApprovedCategoryTurn(env,e,initial,{
    continuity:async()=>({available:true,matrix:{payload_json:{secret:'fixture-private-context'}}}),
    runtime:async()=>fresh[calls.runtime++] ?? clear,
    owner:async()=>owner[calls.owner++] ?? {ok:true,active:false},
    claimPublicModel:async()=>{calls.claim++;return {eligible:!dedupe}},
    modelFetch:async(url,req)=>{
      calls.model++;
      assert.equal(url,'https://api.openai.com/v1/responses');
      assert.match(req.body,/ชวนคุยเรื่องงานอดิเรกแบบสุภาพหนึ่งคำถาม/);
      assert.doesNotMatch(req.body,/fixture-private-context|fixture-token|fixture-event|U[a]{32}|ชวนคุยเรื่องงานอดิเรกหน่อย/);
      return Response.json({output_text:JSON.stringify({response_kind:'conversation',capability:'safe_conversation',
        requested_domain:'none',authority_domains:[],requires_truth:false,answer:overrideAnswer})});
    },
    send:async (grant,token,text,button)=>{
      calls.send++;
      calls.payload={text,button};
      assert.equal(categoryReplyTransportAllowed(grant,token,text,button,[]),true);
      assert.equal(categoryReplyTransportAllowed(grant,token,text+'!',button,[]),false);
      return {ok:true,status:200};
    },
  });
  return {calls,...decision};
}

test('one Public allowlisted conversation invokes existing model and sender once',async()=>{
  const r=await run();
  assert.deepEqual([r.calls.claim,r.calls.model,r.calls.send],[1,1,1],r.decision.guard_reason);
  assert.equal(r.decision.text,answer);
  assert.equal(r.decision.reply_source,'category_public_model');
  assert.equal(r.delivered,true);
});
test('flag OFF, Native OA greeting, unknown, sensitive, modified and postback input never invoke model',async()=>{
  for(const options of [{on:false},{text:'สวัสดีครับ'},{text:'ไม่อยู่ในรายการ'},{text:'ยอดเงินฉันเท่าไร'},
    {text:prompt+' ขอข้อมูล Private ด้วย'},{postback:{data:'fixture'}},{mode:'other'}]){
    const r=await run(options);
    assert.deepEqual([r.calls.claim,r.calls.model,r.calls.send],[0,0,0]);
  }
});
test('known commands keep precedence: MY STATUS, public profiles, Per review, and promo handoff',async()=>{
  for(const [text,source] of [['MY STATUS','category_my_status'],['Find Model','category_models'],
    ['คุยกับเปอร์','category_silent'],['Promotion','category_silent']]){
    const r=await run({text,membership:true});
    assert.equal(r.calls.claim,0);
    assert.equal(r.calls.model,0);
    assert.equal(r.decision.reply_source,source);
  }
});
test('MY STATUS distinguishes authoritative identity failure from invalid contract at the sender',async()=>{
  const malformed={ok:false,status:'identity_unresolved'};
  for(const [membership,payload] of [
    [{...malformed,authority:'my_mmd_entitlement_resolver_v1',failure_class:'identity_unresolved'},
      {text:'ยังยืนยันบัญชีไม่ได้ครับ กดปุ่มด้านล่างเพื่อยืนยันตัวตนครับ',button:{label:'ยืนยันตัวตนใน MY MMD',uri:'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&view=overview'}}],
    [malformed,{text:'ตอนนี้ยังตรวจสอบข้อมูลสมาชิกไม่ได้ครับ ฝากให้เปอร์ตรวจต่อในแชตนี้ได้เลยครับ',button:null}],
  ]){
    const r=await run({text:'MY STATUS',on:false,membership});
    assert.deepEqual([r.calls.send,r.calls.model,r.delivered],[1,0,true]);
    assert.deepEqual(r.calls.payload,payload);
    assert.equal(r.decision.handoff_required,!payload.button);
  }
});
test('kill, unavailable/partial controls, Owner takeover, redelivery and denied atomic claim fail closed',async()=>{
  for(const options of [{initial:kill},{initial:{ok:true,controls:{}}},{fresh:[kill]},{fresh:[{ok:false}]},
    {owner:[{ok:true,active:true}]},{owner:[{ok:false}]},{redelivery:true},{dedupe:true}]){
    const r=await run(options);
    assert.deepEqual([r.calls.model,r.calls.send],[0,0]);
  }
});
test('rechecks controls/Owner after model and rejects non-safe output',async()=>{
  for(const options of [{fresh:[clear,kill]},{fresh:[clear,{ok:false}]},
    {owner:[{ok:true,active:false},{ok:true,active:true}]},{overrideAnswer:'ดูได้ที่ https://example.test?'},
    {overrideAnswer:'คุณได้สิทธิ์แล้วครับ?'}]){
    const r=await run(options);
    assert.deepEqual([r.calls.model,r.calls.send],[1,0]);
  }
});

test('only the same fresh intake reaches the existing atomic claim, once',async()=>{
  let claims=0;
  const userId='U'+'a'.repeat(32);
  const e={source:{type:'user',userId},message:{id:'fixture-event'}};
  const fresh={id:'rec-fresh',inbox_id:'line_fixture-event',deduped:false};
  const env={AIRTABLE_API_KEY:'fixture-key',AIRTABLE_BASE_ID:'fixture-base',
    LINE_KENJI_MODEL_CANARY_HASHES:createHash('sha256').update(userId).digest('hex'),
    KENJI_MODEL_DEDUPE:{idFromName:()=>1,get:()=>({fetch:async(url,req)=>{
      assert.equal(url,'https://kenji-model-dedupe.internal/claim');
      assert.equal(req.method,'POST');
      return Response.json({ok:true,claimed:++claims===1,quota_allowed:true});
    }})}};
  globalThis.fetch=async(url,req)=>{
    assert.equal(new URL(url).origin,'https://api.airtable.com');
    assert.equal(req.method,'GET');
    return Response.json({records:[{id:fresh.id}]});
  };
  try {
    for(const currentIntake of [undefined,{...fresh,deduped:true},{...fresh,id:'rec-other'},{...fresh,inbox_id:'line_other'}])
      assert.equal((await claimKenjiModelEvent(env,e,{currentIntake})).eligible,false);
    assert.equal(claims,0);
    assert.equal((await claimKenjiModelEvent(env,e,{currentIntake:fresh})).eligible,true);
    assert.equal((await claimKenjiModelEvent(env,e,{currentIntake:fresh})).deduped,true);
    assert.equal(claims,2);
  } finally {globalThis.fetch=deniedFetch}
});
