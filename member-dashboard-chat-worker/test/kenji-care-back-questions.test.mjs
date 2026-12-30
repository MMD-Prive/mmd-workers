import test from 'node:test';
import assert from 'node:assert/strict';
import {runApprovedCategoryTurn} from '../src/kenji-category-turn.mjs';
import {categoryReplyTransportAllowed,isExplicitCategoryCommand} from '../src/kenji-reply-category-gate.mjs';
const env={KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true',LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',KENJI_LINE_APPROVED_PROMO_ENABLED:'true'};
const now=Date.parse('2026-12-30T09:00:00+07:00'),end=Date.parse('2027-01-01T00:00:00+07:00');
const status='https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
const runtime={ok:true,controls:{}};
const event=(text,time=now)=>({source:{type:'user',userId:'U'+'a'.repeat(32)},type:'message',timestamp:time,message:{type:'text',text},replyToken:'mock',mode:'active'});
async function chat(text,{time=now,io={},config={},matrix={}}={}){
  const sent=[];
  const r=await runApprovedCategoryTurn({...env,...config},event(text,time),runtime,{now:time,continuity:async()=>({available:true,matrix}),runtime:async()=>runtime,owner:async()=>({ok:true,active:false}),
    send:async(g,t,a,b)=>{assert.equal(categoryReplyTransportAllowed(g,t,a,b),true);sent.push({a,b});return {ok:true,status:200};},...io});
  return {...r,sent};
}
const asks=['care back','CARE BACK ครับ','แคร์แบค','แคร์แบ็คค่ะ','Care Back ต่อยังไงครับ','สนใจ care back','care back คืออะไร','care-back ถึงวันไหนคะ','โปรแคร์แบคมีอะไรบ้าง','ขอรายละเอียด Care Back หน่อย','ผมอยากต่อ care back ครับ','care back ได้สิทธิ์อะไรบ้าง','ต่ออายุ care back ยังไง','what is care back?','สมัครใหม่ได้ care back ไหม','เช็กสิทธิ์ care back ยังไงครับ','care back ต้องโอนเงินยังไงครับ'];
for(const text of asks)test('answers: '+text,async()=>{
  assert.equal(isExplicitCategoryCommand(event(text),env),true);
  const {sent}=await chat(text);
  assert.equal(sent.length,1);
  assert.deepEqual(sent[0].b,{label:'เช็กสิทธิ์และต่ออายุ',uri:status});
  assert.equal(sent[0].a.split('\n').at(-1),status);
  for(const re of [/180 วัน/,/90 วัน ครั้งเดียวต่อบัญชี/,/31 ธ\.ค\. 2569/,/สมัครก่อน 30 ก\.ย\. 2569/,/สมัครสมาชิก/])assert.match(sent[0].a,re);
  assert.ok(sent[0].a.length<=1600);
  assert.doesNotMatch(sent[0].a,/ได้รับสิทธิ์แล้ว|ยืนยันแล้ว/);
});
for(const text of ['care back ผมได้สิทธิ์ไหม','care back ของผมหมดเมื่อไหร่','โอนเงิน care back แล้วครับ','โอนไปแล้วนะครับ care back','ส่งสลิป care back','โอนเงินสำหรับต่ออายุ care back แล้ว ต้องทำอะไรต่อครับ','จ่ายค่าต่ออายุสมาชิก care back เรียบร้อยแล้ว ต้องรออะไร','ชำระเงินแล้ว care back ได้กี่วัน','จ่ายไปแล้ว care back ต้องทำอะไรต่อ','ขอคืนเงิน care back','คูปอง care back ใช้ยังไง','จองน้องใช้ care back ได้ไหม','ไม่สนใจ care back','ขอบคุณสำหรับ care back','VIP ได้ care back ไหม','สิทธิ์ care back เข้าหรือยัง','หนูต่อ care back ได้ไหม','https://mmdbkk.com/promotion/6-years-care-back/ คืออะไร','care background check คืออะไร','care back '+'ยังไง'.repeat(60)])test('left for the owner: '+text.slice(0,40),async()=>{
  assert.equal(isExplicitCategoryCommand(event(text),env),false);
  assert.equal((await chat(text)).sent.length,0);
});
test('owner chat, handoff, kill switch, flag, deadline and payment report',async()=>{
  const q='Care Back ต่อยังไงครับ';
  assert.equal((await chat(q,{io:{owner:async()=>({ok:true,active:true})}})).sent.length,0);
  assert.equal((await chat(q,{io:{owner:async()=>({ok:false})}})).sent.length,0);
  assert.equal((await chat(q,{matrix:{handoff_required:true}})).sent.length,0);
  assert.equal((await chat(q,{io:{runtime:async()=>({ok:true,controls:{line_oa_auto_reply:true}})}})).sent.length,0);
  assert.equal((await chat(q,{config:{KENJI_LINE_APPROVED_PROMO_ENABLED:'false'}})).sent.length,0);
  assert.equal((await chat(q,{time:end-1})).sent.length,1);
  assert.equal((await chat(q,{time:end})).sent.length,0);
  const paid=await chat(q,{matrix:{conversation_stage:'awaiting_payment_verification'}});
  assert.equal(paid.decision.membership_choice,'reported');
});
test('exact renewal phrase keeps the renewal offer',async()=>{
  const {sent}=await chat('ต่อโปร CARE BACK ครับ');
  assert.equal(sent[0].b.label,'ดูข้อเสนอต่ออายุ');
});
