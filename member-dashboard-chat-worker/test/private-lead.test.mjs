import test from 'node:test';
import assert from 'node:assert/strict';
import {change,ring,intent,observe,nextOpen} from '../src/private-lead.mjs';
const m=60000, noon=Date.parse('2027-01-01T12:00:00+07:00'), subject='a'.repeat(24);
function mock(){
  const sent=[];
  const storage={
    transaction(fn){return fn(this)},get(){return this.value},put(k,v){this.value=v},
    delete(){this.value=null},setAlarm(t){this.due=t}
  };
  const env={AUTH_SERVICE_LINE_TO_TELEGRAM:'mock',TELEGRAM_WORKER:{async fetch(req){
    sent.push(await req.json()); return Response.json({ok:true,telegram:{ok:true}});
  }}};
  const action=(action,at,token)=>change(storage,{action,at,subject,token},at);
  const start=async t=>{await action('key',t-1000);await action('signup',t)};
  return {storage,action,start,sent,alarm:t=>ring(storage,env,t)};
}
const event=(text,userId='A',timestamp=noon)=>({type:'message',source:{type:'user',userId},message:{type:'text',text},timestamp});
test('exact opt in only',()=>{
  assert.equal(intent(event('🔑')),'key');
  for(const s of ['สนใจสมัคร Private ครับ','สมัคร','ขอสมัครสมาชิก Private','อยากสมัครไพรเวท']) assert.equal(intent(event(s)),'signup');
  for(const s of ['ไม่สมัคร Private','สมัคร Public','Apply','สมัครนายแบบ','สนใจ','Private','🔑 สมัคร','ไม่สนใจสมัคร Private']) assert.notEqual(intent(event(s)),'signup');
  assert.equal(intent({...event('🔑'),source:{type:'group',userId:'A'}}),undefined);
});
test('signed event observer isolates people and ignores repeats',async()=>{
  const stores=new Map();
  const ns={idFromName:s=>s,get(id){
    if(!stores.has(id))stores.set(id,mock());
    return {fetch:async(url,init)=>Response.json(await change(stores.get(id).storage,JSON.parse(init.body),noon+1000))};
  }};
  await observe({KENJI_MODEL_DEDUPE:ns},[event('🔑'),event('สมัคร','B',noon+1),event('สมัคร','A',noon+2),event('สมัคร','A',noon+2)],async s=>s.endsWith('A')?subject:'b'.repeat(24));
  const [a,b]=stores.values();await a.alarm(noon+1000);await b.alarm(noon+1000);
  assert.equal(a.sent.length,1);assert.equal(b.sent.length,0);
});
test('five alerts then 30 quiet minutes; no duplicates; new chat only',async()=>{
  const x=mock();await x.start(noon);
  const offsets=[];
  for(let i=0;i<71;i++) {
    const n=x.sent.length;
    await x.alarm(noon+i*m);await x.alarm(noon+i*m);
    if(x.sent.length>n)offsets.push(i);
  }
  assert.deepEqual(offsets,[0,1,2,3,4,35,36,37,38,39,70]);
  assert.equal(x.sent.length,11);
  for(const p of x.sent){
    assert.equal(p.chat_id,'-1003983259792');
    assert.ok(p.reply_markup.inline_keyboard[0][0].callback_data.length<=64);
  }
});
test('wrong case ignored; receipt stops reminders even during break',async()=>{
  const x=mock();await x.start(noon);
  for(let i=0;i<5;i++)await x.alarm(noon+i*m);
  const token=x.storage.value.token;
  assert.equal((await x.action('ack',noon+6*m,'wrong')).ok,false);
  assert.equal((await x.action('ack',noon+7*m,token)).ok,true);
  await x.alarm(noon+35*m);assert.equal(x.sent.length,5);
});
test('Bangkok quiet hours and noon resume',async()=>{
  const x=mock(),night=noon+660*m;
  await x.start(night-m);await x.alarm(night-m);
  await x.alarm(night);await x.alarm(noon+1439*m);
  assert.equal(x.sent.length,1);assert.equal(nextOpen(night),noon+1440*m);
  await x.alarm(noon+1440*m);assert.equal(x.sent.length,2);
});
test('key alone, stale context, cancellation and no key are silent',async()=>{
  for(const actions of [[['key',0]],[['signup',1]],[['key',0],['signup',31]],[['key',0],['clear',1],['signup',2]]]){
    const x=mock();for(const [a,i] of actions)await x.action(a,noon+i*m);
    await x.alarm(noon+32*m);assert.equal(x.sent.length,0);
  }
});
import { registerHooks } from 'node:module';
import tg from '../../telegram-worker/src/access-runtime.js';
import { createLineSignature } from '../src/index.js';

test('signed LINE -> alarm -> Telegram -> verified owner -> stop',async t=>{
  const hook=registerHooks({resolve(s,c,next){
    return s==='cloudflare:workers'?{shortCircuit:true,url:'data:text/javascript,export class WorkerEntrypoint{}'}:next(s,c);
  }});
  t.after(()=>hook.deregister());
  const {default:line,KenjiModelIdempotency}=await import('../src/guide-notification-entry.mjs');
  const work=[],out=[],ctx={waitUntil(p){work.push(p)}};
  let now=noon;
  t.mock.method(Date,'now',()=>now);
  const tgEnv={TELEGRAM_WEBHOOK_SECRET_TOKEN:'test',TELEGRAM_BOT_TOKEN:'test',TELEGRAM_CHAT_ID:'-12345',
    AUTH_SERVICE_LINE_TO_TELEGRAM:'mock',KENJI_PER_CASE_WORKER:{fetch:r=>line.fetch(r,env,ctx)}};
  const actors=new Map();
  const env={AUTH_SERVICE_LINE_TO_TELEGRAM:'mock',LINE_CHANNEL_SECRET:'mock',PRIVATE_LEAD_ENABLED:'true',
    TELEGRAM_WORKER:{fetch:r=>tg.fetch(r,tgEnv,ctx)},
    KENJI_MODEL_DEDUPE:{idFromName:s=>s,get(id){
      if(!actors.has(id))actors.set(id,new KenjiModelIdempotency({storage:mock().storage},env));
      return {fetch:(url,init)=>actors.get(id).fetch(new Request(url,init))};
    }}};
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(String(url).endsWith('/sendMessage'))out.push(JSON.parse(init.body));
    const status=String(url).endsWith('/getChatMember')&&JSON.parse(init.body).user_id===123456?'creator':'member';
    return Response.json({ok:true,result:{status,message_id:7}});
  });
  const body=JSON.stringify({events:['🔑','สนใจสมัคร Private'].map((s,i)=>({
    ...event(s,'U'+'a'.repeat(32),noon-100+i),webhookEventId:'event'+i,message:{id:String(i+1),type:'text',text:s}
  }))});
  for(const valid of [false,true]){
    const req=new Request('https://mmdbkk.com/webhooks/line',{method:'POST',body,headers:{
      'content-type':'application/json','x-line-signature':valid?await createLineSignature(body,'mock'):'invalid'}});
    await line.fetch(req,env,ctx);
    while(work.length)await work.shift();
    assert.equal([...actors.keys()].some(k=>k.startsWith('private-lead:')),valid);
  }
  const actor=[...actors].find(([id])=>id.startsWith('private-lead:'))[1];
  await actor.alarm();
  assert.equal(out.length,1);
  assert.equal(out[0].chat_id,'-1003983259792');
  const data=out[0].reply_markup.inline_keyboard[0][0].callback_data;
  for(const [id,chat,done] of [[123456,-5539007488,false],[987654,-1003983259792,false],[123456,-1003983259792,true]]){
    const req=new Request('https://mmdbkk.com/telegram/webhook',{method:'POST',
      headers:{'content-type':'application/json','X-Telegram-Bot-Api-Secret-Token':'test'},
      body:JSON.stringify({callback_query:{data,id:'cb',from:{id},message:{chat:{id:chat}}}})});
    await tg.fetch(req,tgEnv,ctx);
    assert.equal(!actor.state.storage.value.token,done);
  }
  now+=m;await actor.alarm();assert.equal(out.length,1);
});
