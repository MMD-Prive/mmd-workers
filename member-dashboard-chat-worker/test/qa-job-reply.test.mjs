import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewJobs,reviewUrl} from '../../isolated-qa-staging-worker/qa-kenji-job-reader.mjs';
import {subjectDigest} from '../../isolated-qa-staging-worker/private-handoff/customer-identity.mjs';
import {privateBookingQa} from '../../isolated-qa-staging-worker/private-handoff/worker.mjs';
import {handleQa} from '../src/qa-job-reply.mjs';
const subject='U'+'a'.repeat(32);
async function setup(n=2) {
  const rows=new Map(),store={get:async k=>rows.has(k)?Response.json(rows.get(k)):null,
    list:async({prefix})=>({objects:[...rows.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key}))}),
    put:async(k,v)=>{rows.set(k,JSON.parse(v));return {ok:true}}};
  for(let i=0;i<n+1;i++){
    const ref='privateqa_'+String(i).padStart(64,'0'),clientId=i===n?'other':'customer';
    rows.set('private-qa/v1/booking/'+ref,{ref,clientId,lane:'private',model:'Test',modelId:'test'});
    const create=privateBookingQa({store,authorize:()=>({role:'owner',id:'owner'})});
    const r=await create(new Request('https://qa.internal/qa/private-booking/create-job',{method:'POST',
      headers:{origin:'https://qa.internal'},body:JSON.stringify({booking_ref:ref,client_id:clientId})}));
    assert.equal(r.status,201);
  }
  store.put=()=>assert.fail('unexpected write');
  const env={QA_AUTH_RESOLVER_SECRET:'test',QA_LINE_SUBJECT:subject,QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',
    QA_MODELING_SUBJECT_SHA256:await subjectDigest(subject),QA_LIFF_ID:'2012247942-w3oDpgpB',
    PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'customer',QA_STORAGE:store,QA_AUTH:{fetch:async()=>Response.json({current:'allow'})}};
  const resolve=async()=>Response.json({ok:true,scenario:'active'});
  const read=(body={line_user_id:subject},url=reviewUrl)=>reviewJobs(new Request(url,{method:'POST',body:JSON.stringify(body)}),env,resolve);
  return {read,env,resolve};
}
for(const n of [0,1,2])test('Create Job filters owner and hides records '+n,async()=>{
  const {read}=await setup(n);assert.deepEqual(await (await read()).json(),{ok:true,count:n});
});
test('deny wrong identity, client injection and public origin',async()=>{
  const {read}=await setup();assert.equal((await read({line_user_id:'U'+'b'.repeat(32)})).status,403);
  assert.equal((await read({line_user_id:subject,clientId:'other'})).status,403);
  assert.equal((await read(undefined,'https://example.org/create-job-review')).status,403);
});
test('deny policy failure, storage outage and incorrect Modeling hash',async()=>{
  const {read,env}=await setup();const prior=env.QA_AUTH;env.QA_AUTH={fetch:async()=>Response.json({current:'deny'})};
  assert.equal((await read()).status,403);env.QA_AUTH=prior;env.QA_STORAGE={};assert.equal((await read()).status,503);
  env.QA_MODELING_SUBJECT_SHA256='';assert.equal((await read()).status,403);
});
test('four messages with real reader, duplicate, takeover, STOP and wrong profile',async t=>{
  const {env,resolve}=await setup(),deadline=Date.now()+600000;
  const gate={MY_STATUS_QA:{fetch:(url,opt)=>reviewJobs(new Request(url,opt),env,resolve)},
    MMD_FIXTURE_ONLY:'true',LINE_FIXTURE_CHANNEL_ID:'2011839389',LINE_FIXTURE_PROVIDER_ID:'2004492377',
    LINE_FIXTURE_EMERGENCY_STOP:'false',LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',LINE_QA_MENU_UNTIL:String(deadline)};
  const sent=[],seen=new Set();let name='MMD Privé ♠️ Modeling',mode='idle';
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('/profile/'+subject))return Response.json({userId:subject,displayName:name});
    assert.ok(url.endsWith('message/reply'));sent.push(JSON.parse(init.body).messages[0].text);return Response.json({});
  });
  const run=(text,key)=>handleQa({type:'message',source:{type:'user',userId:subject},mode:'active',replyToken:'test',
    webhookEventId:key,timestamp:Date.now(),message:{type:'text',text}},gate,{deadline,
    windowStatus:()=>({active:true,mode,handoff_required:false,expires_at:deadline}),
    claim:id=>!seen.has(id)&&seen.add(id),rpc:()=>({reserved:true})});
  let i=0;for(const m of ['ราคาเท่าไหร่ครับ','มัดจำงาน','ชำระเงินเรียบร้อยครับ','ชำระส่วนที่เหลือ']){
    await run('[QA] '+m,++i);await run('[QA] '+m,i);
  }
  assert.equal(sent.length,4);assert.match(sent[0],/ราคา/);assert.match(sent[1],/มัดจำ.*วันไหน/);
  assert.match(sent[2],/ไม่ต้องโอนซ้ำ/);assert.match(sent[3],/ยอดคงเหลือ.*วันไหน/);
  assert.doesNotMatch(sent.join(''),/https|บาท|รับยอดแล้ว/);
  await run('มัดจำงาน',5);mode='takeover';await run('[QA] มัดจำงาน',6);
  mode='idle';name='other';await run('[QA] มัดจำงาน',7);
  name='MMD Privé ♠️ Modeling';gate.LINE_FIXTURE_EMERGENCY_STOP='true';await run('[QA] มัดจำงาน',8);
  assert.equal(sent.length,4);
});

import {reserveJobReply} from '../src/qa-job-reserve.mjs';
test('per window reservation includes earlier successes and permits only unsent balance once', async()=>{
 const deadline=Date.now()+150000,until=String(deadline);
 const env={LINE_QA_MENU_UNTIL:until,LINE_FIXTURE_EMERGENCY_STOP:'false',MMD_FIXTURE_ONLY:'true',LINE_FIXTURE_CHANNEL_ID:'2011839389'};
 const control={rich_menu_qa:true,owner_takeover:false,all_kenji_mutations:false,line_oa_auto_reply:false,expires_at:deadline};
 const values=new Map([['rich-menu-qa-attempts',24],['fixture-control',control],['rm18-audit',{until,list:[
 ...['price','reported','deposit'].map(kind=>({button:'job-'+kind,outcome:'accepted_multiple'})),{button:'job-balance',outcome:'stopped'}]}]]);
 const store={transaction:fn=>fn({get:k=>values.get(k),put:(k,v)=>values.set(k,v)})};
 const reserve=async kind=>(await reserveJobReply(store,env,{kind,deadline})).reserved;
 for(const kind of ['other','price','reported','deposit'])assert.equal(await reserve(kind),false);
 control.owner_takeover=true;assert.equal(await reserve('balance'),false);control.owner_takeover=false;
 assert.equal(await reserve('balance'),true);assert.equal(await reserve('balance'),false);
 assert.equal(values.get('rich-menu-qa-attempts'),24);
});
