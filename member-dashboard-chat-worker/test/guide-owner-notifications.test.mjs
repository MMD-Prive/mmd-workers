import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {guideTelegramPayload,sendGuideOwnerTelegram} from '../src/guide-telegram-notify.mjs';
const id='a'.repeat(32),event={channel:'telegram',kind:'opened',request_id:id,name:'Mick <test>',created_at:Date.parse('2026-10-20T14:15:59Z')};
const env={TELEGRAM_OPS_CHAT_ID:'-1001234567890',TELEGRAM_ALERTS_THREAD_ID:'9',AUTH_SERVICE_LINE_TO_TELEGRAM:'fixture'};
test('active deploy entrypoint permanently exports guide RPC',async()=>{const config=await readFile(new URL('../wrangler.toml',import.meta.url),'utf8');const main=/^main\s*=\s*"([^"]+)"/m.exec(config)[1];const source=await readFile(new URL('../'+main,import.meta.url),'utf8');assert(source.includes('export { GuideOwnerNotifications } from "./guide-owner-notifications.mjs"'));assert(source.includes("import app from './my-mms-customer-front-gate-entry.js'"));assert(source.includes("import { withVFinalEntry } from './vfinal-front.mjs'"));
 assert(source.includes("import { withAccountEpoch } from './my-mmd-session-epoch.mjs'"));
 assert.match(source, /^export default withAccountEpoch\(withVFinalEntry\(app\)\);$/m);
});
test('V Final preserves the original guide handler and request context', async () => {
 const {withVFinalEntry}=await import('../src/vfinal-front.mjs');
 const {withAccountEpoch}=await import('../src/my-mmd-session-epoch.mjs');
 const req=new Request('https://mmdbkk.com/docs/manage');
 const ctx={}, result=new Response('guide');
 const app={fetch(...args){
   assert.equal(this,app);
   assert.equal(args[0],req);
   assert.equal(args[1],env);
   assert.equal(args[2],ctx);
   return result;
 }};
 assert.equal(await withAccountEpoch(withVFinalEntry(app)).fetch(req,env,ctx),result);
});
test('read alert uses recipient timestamp and fixed Alert destination',()=>{const p=guideTelegramPayload(env,{...event,chat_id:'untrusted'});assert.equal(p.chat_id,env.TELEGRAM_OPS_CHAT_ID);assert.equal(p.message_thread_id,9);assert(p.text.includes('Mick <test>'));assert(p.text.includes('21:15:59'));assert(p.text.includes('ประเทศไทย'));assert(!JSON.stringify(p).includes('grant='));});
test('bridge acceptance requires real message at expected destination',async()=>{const r=await sendGuideOwnerTelegram(env,event,async request=>{const body=await request.json();assert(body.text.includes('Mick &lt;test&gt;'));return Response.json({ok:true,telegram:{ok:true,result:{message_id:23,chat:{id:Number(env.TELEGRAM_OPS_CHAT_ID)},message_thread_id:9,reply_markup:body.reply_markup}}});});assert(r.ok);assert.equal(r.provider_request_id,'23');});
test('unknown transport result never invites a duplicate send',async()=>{assert.equal((await sendGuideOwnerTelegram(env,event,async()=>{throw Error('timeout');})).can_retry,false);});

const completed = {...event,kind:'completed'};

test('requested event keeps the approval link and accepts legacy events without a kind',()=>{
 const request={...event,kind:'requested'};
 const payload=guideTelegramPayload(env,request);
 assert.match(payload.text,/มีคำขออ่านคู่มือใหม่/);
 assert.equal(payload.reply_markup.inline_keyboard[0][0].url,'https://www.mmdbkk.com/docs/manage?request='+id);
 assert.deepEqual(guideTelegramPayload(env,{...request,kind:undefined}),payload);
});

test('completion dispatches once with its own message and verifies the Telegram receipt',async()=>{
 let bridgeCalls=0;
 const result=await sendGuideOwnerTelegram(env,completed,async request=>{
  bridgeCalls++;
  const payload=await request.json();
  assert.match(payload.text,/ผู้รับกดจบการอ่านคู่มือ/);
  assert.match(payload.text,/Mick &lt;test&gt;/);
  assert.match(payload.text,/21:15:59/);
  assert.equal(payload.chat_id,env.TELEGRAM_OPS_CHAT_ID);
  assert.equal(payload.message_thread_id,9);
  assert.equal(payload.reply_markup.inline_keyboard[0][0].url,'https://www.mmdbkk.com/docs/manage');
  return Response.json({ok:true,telegram:{ok:true,result:{message_id:24,chat:{id:Number(env.TELEGRAM_OPS_CHAT_ID)},message_thread_id:9,reply_markup:payload.reply_markup}}});
 });
 assert.equal(bridgeCalls,1);
 assert.equal(result.accepted,true);
 assert.equal(result.provider_request_id,'24');
 assert.equal(result.button_verified,true);
});

test('bad events and missing Alert configuration are distinct pre-send failures',async()=>{
 const bridge=()=>assert.fail('invalid input must never reach the bridge');
 for(const input of [{...completed,kind:'unknown'},{...completed,name:' '},{...completed,request_id:'bad'},{...completed,created_at:Infinity},{...completed,created_at:1e16}]){
  assert.deepEqual(await sendGuideOwnerTelegram(env,input,bridge),{ok:false,error:'invalid_guide_notification',can_retry:false});
 }
 for(const broken of [{...env,TELEGRAM_OPS_CHAT_ID:''},{...env,TELEGRAM_ALERTS_THREAD_ID:''}]){
  assert.deepEqual(await sendGuideOwnerTelegram(broken,completed,bridge),{ok:false,error:'telegram_alert_not_configured',can_retry:false});
 }
});

test('completion rejects a receipt from the wrong chat or thread and does not invite a retry',async()=>{
 for(const [chat,thread] of [[Number(env.TELEGRAM_OPS_CHAT_ID),10],[-1009999999999,9]]){
  const result=await sendGuideOwnerTelegram(env,completed,async()=>Response.json({ok:true,telegram:{ok:true,result:{message_id:24,chat:{id:chat},message_thread_id:thread}}}));
  assert.deepEqual(result,{ok:false,error:'telegram_bridge_send_unconfirmed',http_status:200,can_retry:false});
 }
 assert.deepEqual(await sendGuideOwnerTelegram(env,completed,async()=>{throw Error('timeout');}),{ok:false,error:'telegram_send_unconfirmed',can_retry:false});
});
