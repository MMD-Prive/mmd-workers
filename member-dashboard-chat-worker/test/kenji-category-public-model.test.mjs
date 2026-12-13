import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runApprovedCategoryTurn} from '../src/kenji-category-turn.mjs';
import {categoryReplyTransportAllowed} from '../src/kenji-reply-category-gate.mjs';
import {QA_PUBLIC_ENTER,replyEvidence,revokeOtherMenu} from '../src/kenji-public-session.mjs';
import {claimKenjiModelEvent,KenjiModelIdempotency,requestKenjiRuntimeStatus} from '../src/index.js';

const prompt='ชวนคุยเรื่องงานอดิเรกหน่อย';
const answer='ช่วงนี้คุณชอบทำงานอดิเรกอะไรครับ?';
const clear={ok:true,controls:{all_kenji_mutations:false,line_oa_auto_reply:false,model_keyword_auto_reply:false}};
const kill={ok:true,controls:{...clear.controls,model_keyword_auto_reply:true}};
const deniedFetch=()=>assert.fail('Unexpected real network');
globalThis.fetch=deniedFetch;

async function run({text=prompt,on=true,initial=clear,fresh=[clear,clear],owner=[],dedupe=false,
  redelivery=false,overrideAnswer=answer,postback,mode='approved_qa_promo',membership=false,event,evidence,afterModel,failedSend,profile}={}){
  const calls={model:0,send:0,claim:0,runtime:0,owner:0};
  const env={LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:mode,
    LINE_KENJI_MODEL_ENABLED:String(on),OPENAI_API_KEY:'fixture-key',
    ...(profile?{LINE_KENJI_MODEL_ACCESS_ENABLED:'true',INTERNAL_TOKEN:'fixture',ADMIN_WORKER:{
      fetch:async req=>{
        assert.equal((await req.json()).purpose,'profile_link');
        calls.profile=(calls.profile||0)+1;
        return Response.json(profile);
      }
    }}:{}),
    ...(membership?{MEMBER_PAGES_WORKER:{fetch:async()=>Response.json(membership)}}:{})};
  const e=event??{type:'message',mode:'active',timestamp:Date.now(),replyToken:'fixture-token',
    source:{type:'user',userId:'U'+'a'.repeat(32)},message:{id:'fixture-event',type:'text',text},
    deliveryContext:{isRedelivery:redelivery},postback};
  const decision=await runApprovedCategoryTurn(env,e,initial,{
    evidence:evidence??{reserve:async()=>true,verify:async()=>true,reserveStatus:async()=>true},
    continuity:async()=>({available:true,storage_status:'ready',decision:'new_topic',matrix:{payload_json:{secret:'fixture-private-context'}}}),
    runtime:async()=>fresh[calls.runtime++] ?? clear,
    owner:async()=>owner[calls.owner++] ?? {ok:true,active:false},
    claimPublicModel:async()=>{calls.claim++;return {eligible:!dedupe}},
    modelFetch:async(url,req)=>{
      calls.model++;
      afterModel?.();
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
      return failedSend?{ok:false,status:503}:{ok:true,status:200};
    },
  });
  return {calls,...decision};
}

test('missing model control leaves independent commands enabled but cannot permit AI',async()=>{
  const runtime=await requestKenjiRuntimeStatus({KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',
    INTERNAL_TOKEN:'fixture',ADMIN_WORKER:{fetch:async()=>Response.json({ok:true,
      controls:{line_oa_auto_reply:false,all_kenji_mutations:false}})}});
  assert.equal(runtime.ok,true);
  assert.equal(runtime.controls.model_keyword_auto_reply,true);
  const denied=await run({initial:runtime});
  assert.deepEqual([denied.calls.model,denied.calls.send],[0,0]);
  const status=await run({text:'MY STATUS',initial:runtime,fresh:[runtime,runtime],membership:true});
  assert.deepEqual([status.calls.model,status.calls.send],[0,1]);
});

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

// Exercise the internal DO fetch path using a serialized in-memory transaction.
// No credentials, live menu, customer event, provider or sender.
function mockDedupe() {
  const objects=new Map();
  return {idFromName:key=>key,get(key){
    if (!objects.has(key)) {
      const data=new Map();
      let next=Promise.resolve(),alarm;
      const storage={
        get:async k=>Array.isArray(k)?new Map(k.filter(x=>data.has(x)).map(x=>[x,data.get(x)])):data.get(k),
        put:async(k,v)=>typeof k==='string'?data.set(k,v):Object.entries(k).forEach(([x,y])=>data.set(x,y)),
        transaction:fn=>next=next.then(()=>fn(storage)),
        getAlarm:async()=>alarm,setAlarm:async value=>{alarm=value}
      };
      objects.set(key,new KenjiModelIdempotency({storage}));
    }
    return {fetch:(url,init)=>objects.get(key).fetch(new Request(url,init))};
  }};
}
async function scenario(fn) {
  const userId='U'+'a'.repeat(32), menu='richmenu-'+'b'.repeat(32);
  const env={LINE_KENJI_MODEL_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',
    LINE_KENJI_MODEL_CANARY_HASHES:createHash('sha256').update(userId).digest('hex'),
    KENJI_MODEL_DEDUPE:mockDedupe(),KENJI_QA_PUBLIC_RICH_MENU_ID:menu,
    AIRTABLE_BASE_ID:'test-base',AIRTABLE_API_KEY:'fixture',LINE_CHANNEL_ACCESS_TOKEN:'fixture'};
  const state={menu};
  const stamp=Date.now()-500;
  let i=0;
  function make(changes={}) {
    const key='hook-'+(++i);
    return {type:'message',source:{type:'user',userId},timestamp:stamp+i,mode:'active',
      deliveryContext:{isRedelivery:false},replyToken:'fixture-token',webhookEventId:key,
      message:{type:'text',text:prompt,id:'msg-'+i},...changes};
  }
  function evidence(e,overrides={}) {
    const k=e.message?.id||e.webhookEventId;
    return replyEvidence(env,e,{single:true,table:'events',eventId:'kai_line_'+k,perReady:async()=>true,
      intakeReceipts:new Map([[k,{id:'rec-'+k,inbox_id:'line_'+k,deduped:false}]]),...overrides});
  }
  globalThis.fetch=async(url,init)=>{
    assert.equal(init.method,'GET');
    assert.equal(init.redirect,'manual');
    if(String(url)==='https://api.line.me/v2/bot/user/'+userId+'/richmenu'){
      if(state.redirect)return new Response('',{status:302});
      return Response.json({richMenuId:state.menu});
    }
    assert.equal(new URL(url).host,'api.airtable.com');
    return Response.json({records:state.previous?[{id:'prior'}]:[]},{status:state.offline?503:200});
  };
  const entry=make({type:'postback',message:undefined,postback:{data:QA_PUBLIC_ENTER}});
  try {await fn({env,state,make,entry,evidence})} finally {globalThis.fetch=deniedFetch}
}

test('Public selection binds to one account, intake and event; recheck on send',()=>scenario(async({make,entry,evidence,state})=>{
  const enter=await run({event:entry,evidence:evidence(entry)});
  assert.equal(enter.decision.guard_reason,'qa_public_open');
  assert.deepEqual([enter.calls.model,enter.calls.send],[0,0]);
  const msg=make();
  const pair=await Promise.all([msg,msg].map(event=>run({event,evidence:evidence(event),profile:{ok:true,status:"silent"}})));
  assert.ok(pair.every(r=>r.calls.profile===1));
  assert.deepEqual(pair.map(r=>[r.calls.model,r.calls.send]).sort(),[[0,0],[1,1]]);
  for(const event of [make({webhookEventId:msg.webhookEventId}),make({message:msg.message}),
      make({timestamp:entry.timestamp}),make({source:{type:'user',userId:'U'+'d'.repeat(32)}})]){
    const r=await run({event,evidence:evidence(event)});
    assert.deepEqual([r.calls.model,r.calls.send],[0,0]);
  }
  const event=make();
  const late=await run({event,evidence:evidence(event),afterModel:()=>{state.menu='private'}});
  assert.deepEqual([late.calls.model,late.calls.send],[1,0]);
  assert.equal(late.decision.guard_reason,'qa_selection_changed');
}));

for(const key of ['no entry','support','expired','wrong hash','empty cohort','private menu','private postback',
  'redirect','mixed batch','wrong intake','prior receipt','offline','Owner takeover','kill switch']){
  test('No model or sender: '+key,()=>scenario(async({make,entry,env,evidence,state})=>{
    if(key==='expired')entry.timestamp-=121000;
    if(key==='support')entry.postback.data='mmd_action=support&audience=public';
    if(key!=='no entry')assert.equal(await evidence(entry).open(),!['expired','support'].includes(key));
    if(key==='wrong hash')env.LINE_KENJI_MODEL_CANARY_HASHES='d'.repeat(64);
    if(key==='empty cohort')env.LINE_KENJI_MODEL_CANARY_HASHES='';
    if(key==='private menu')state.menu='richmenu-'+'c'.repeat(32);
    if(key==='private postback')await revokeOtherMenu(env,[make({type:'postback',message:undefined,
      postback:{data:'mmd_action=kenji_ai&entry=support&audience=private&source=private_rich_menu'}})]);
    if(key==='redirect')state.redirect=true;
    if(key==='prior receipt')state.previous=true;
    if(key==='offline')state.offline=true;
    const event=make();
    const options=key==='mixed batch'?{single:false}:key==='wrong intake'?{eventId:'kai_line_other'}:{};
    const r=await run({event,evidence:evidence(event,options),
      owner:key==='Owner takeover'?[{ok:true,active:true}]:[], initial:key==='kill switch'?kill:clear});
    assert.deepEqual([r.calls.model,r.calls.send],[0,0]);
  }));
}

test('MY STATUS is deterministic, never retries an uncertain send or receipt',()=>scenario(async({env,state,make,evidence})=>{
  env.LINE_KENJI_MODEL_ENABLED='false';
  const event=make({message:{id:'status-id',text:'MY STATUS',type:'text'}});
  const go=()=>run({event,on:false,membership:true,evidence:evidence(event),failedSend:true});
  const results=await Promise.all([go(),go()]);
  assert.deepEqual(results.map(r=>[r.calls.model,r.calls.send]).sort(),[[0,0],[0,1]]);
  assert.ok(results.every(r=>!r.delivered));
  assert.equal((await go()).calls.send,0);
  state.offline=true;
  const fresh=make({message:{...event.message,id:'status-new'}});
  const r=await run({event:fresh,on:false,membership:true,evidence:evidence(fresh)});
  assert.deepEqual([r.calls.model,r.calls.send],[0,0]);
}));
