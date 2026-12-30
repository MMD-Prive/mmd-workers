import test from 'node:test';
import {composeCareBackHandoff} from '../releases/line-oa-membership/compose.mjs';
import assert from 'node:assert/strict';
import {runApprovedCategoryTurn} from '../src/kenji-category-turn.mjs';
import {CATEGORY_REPLY_GRANT,categoryReplyTransportAllowed,isExplicitCategoryCommand} from '../src/kenji-reply-category-gate.mjs';
import {oaMembershipChoice,oaMembershipMessage} from '../src/kenji-oa-membership.mjs';

const env={KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true',
  LINE_AUTO_REPLY_ENABLED:'true',LINE_KENJI_AI_ENABLED:'true',KENJI_LINE_APPROVED_PROMO_ENABLED:'true'};
const now=Date.parse('2026-12-13T14:00:00+07:00');
const runtime={ok:true,controls:{model_keyword_auto_reply:true}};
const event=(text,time=now)=>({source:{type:'user',userId:'U'+'a'.repeat(32)},type:'message',
  timestamp:time,message:{type:'text',text},replyToken:'mock',mode:'active'});
const context=state=>({available:true,matrix:{payload_json:{rich_menu_v1:state}}});
async function chat(text,{state,time=now,config={},io={},patch={}}={}) {
  const sent=[];
  const result=await runApprovedCategoryTurn({...env,...config},{...event(text,time),...patch},runtime,{
    now:time,continuity:async()=>context(state),runtime:async()=>runtime,owner:async()=>({ok:true,active:false}),
    send:async(scoped,token,answer,button)=>{
      if (!categoryReplyTransportAllowed(scoped,token,answer,button)) throw Error('grant');
      sent.push(oaMembershipMessage(scoped,scoped[CATEGORY_REPLY_GRANT],answer)||{answer,button});
      return {ok:true,status:200};
    },...io});
  return {...result,sent,state:result.delivered?result.decision.rich_menu_state:null};
}

const readJob=async(subject,kind)=>({ownerVerified:true,subject,jobs:[
 {id:'QA-01',active:true,source:'create_job',depositVerified:true,
  payment:{kind,jobId:'QA-01',ownerVerified:true,status:'due',dueSatang:123456}}]});
for (const [input,kind] of [
  ['ชำระเงิน','payments'],['ชําระเงินครับ','payments'],['Payment','payments'],['Payment Center','payments'],
  ['ศูนย์ชำระเงิน','payments'],['ดูรายการชำระเงิน','payments'],
  ['มัดจำงาน','deposit'],['ชำระมัดจำงาน','deposit'],['จ่ายมัดจำงานค่ะ','deposit'],
  ['ชำระส่วนที่เหลือ','balance'],['จ่ายส่วนที่เหลือ','balance'],['ชำระยอดคงเหลือ','balance']
]) test('review only '+input,async()=>{
  assert.equal(isExplicitCategoryCommand(event(input),env),true);
  const r=await chat(input,{io:{readJob}});
  assert.equal(r.decision.membership_choice,kind);
  assert.equal(r.delivered,true);assert.equal(r.sent.length,1);
  assert.deepEqual(r.sent[0].contents.footer.contents.map(b=>b.action.uri),
    ['https://miniapp.line.me/2010862595-yT4DCEMc/?intent=continue_payment']);
  assert.doesNotMatch(JSON.stringify(r.sent),/checkout|amount=|job_id|ชำระสำเร็จ|ยืนยันยอดแล้ว/);
});
for(const [a,b,expected] of [['ซื้อแพคเกจ','Premium','plans'],['ซื้อแพ็กเกจ','Standard','plans'],
  ['สมัครสมาชิก','เคยครับ','renew'],['ดูแพ็กเกจสมาชิก','ไม่เคยค่ะ','signup'],
  ['สมัครสมาชิก','ชำระเงิน','payments'],['ซื้อแพ็กเกจ','ต่ออายุสมาชิก','renew']])
  test(a+' → '+b,async()=>{
    const first=await chat(a);
    assert.ok(first.delivered);
    const second=await chat(b,{state:first.state,time:now+1000});
    assert.equal(second.decision.membership_choice,expected);
    assert.equal(second.sent.length,1);
  });
test('legacy nickname prompt → Thai nickname → previous member',async()=>{
  const first=await chat('ขอต่ออายุสมาชิก',{config:{KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'false'}});
  assert.equal(first.state.awaiting_nickname,true);
  const signup=await chat('regis',{config:{KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'false'}});
  const named=await chat('ทดสอบ',{state:signup.state});
  assert.match(named.decision.text,/เคยเป็นสมาชิก/);
  const third=await chat('เคย',{state:named.state});
  assert.equal(third.decision.membership_choice,'renew');
  assert.doesNotMatch(JSON.stringify(third.sent),/ทดสอบ/);
});
test('short answers require a current delivered prompt and matching re-read',async()=>{
  const {state}=await chat('สมัครสมาชิก');
  for (const previous of [undefined,{...state,closed:true},{...state,topic:'service'},{...state,expires_at:new Date(now).toISOString()}])
    assert.equal((await chat('เคย',{state:previous})).sent.length,0);
  let reads=0;
  assert.equal((await chat('เคย',{state,io:{continuity:async()=>context(reads++?null:state)}})).sent.length,0);
  assert.equal((await chat('Premium')).sent.length,0);
});
test('do not convert evidence, status, external links or amounts into payment CTAs',async()=>{
  for(const value of ['โอนมัดจำงาน','ส่งสลิป','ชำระเงิน 100','payment?amount=1','ชำระส่วนที่เหลือ https://example.org','คืนเงิน','MY STATUS','Checkpts','CARE BACK'])
    assert.equal(oaMembershipChoice(event(value),env),'');
  assert.equal(oaMembershipChoice(event('มัดจำงาน'),{...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'false'}),'');
});
test('CARE BACK alias reuses deadline, CTA and promotion switch',async()=>{
  const end=Date.parse('2027-01-01T00:00:00+07:00');
  assert.equal(isExplicitCategoryCommand(event('ต่อโปร CARE BACK'),env),true);
  const direct=await chat('CARE BACK',{time:end-1});
  assert.equal(direct.sent[0].button.uri,'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22');
  assert.match(direct.sent[0].answer,/180 วัน/);
  const r=await chat('ต่อโปร CARE BACK',{time:end-1});
  assert.ok(r.delivered);assert.equal(r.sent[0].button.uri,'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22');
  assert.match((await chat('1+1',{time:end-1})).sent[0].button.uri,/intent=status/);
  assert.match((await chat('+90 วัน',{time:Date.parse('2026-12-14T00:00:00+07:00')})).sent[0].answer,/31 ธ.ค. 2569/);
  assert.match(r.sent[0].answer,/31 ธ.ค. 2569/);
  assert.equal((await chat('ต่อโปร CARE BACK',{time:end})).sent.length,0);
  assert.equal((await chat('ต่อโปร CARE BACK',{config:{KENJI_LINE_APPROVED_PROMO_ENABLED:'false'}})).sent.length,0);
});
test('takeover, missing identity evidence, replay, expired event and kill switches',async()=>{
  for (const input of ['ต่ออายุ','CARE BACK','มัดจำงาน','ต่อโปร CARE BACK','ชำระส่วนที่เหลือ','โอนแล้ว','ส่งสลิปแล้ว']) {
    for(const io of [{owner:async()=>({ok:true,active:true})},{continuity:async()=>({available:false})},
      {continuity:async()=>({available:true,matrix:{handoff_required:true}})},
      {runtime:async()=>({ok:true,controls:{line_oa_auto_reply:true}})},
      {runtime:async()=>({ok:true,controls:{all_kenji_mutations:true}})}])
      assert.equal((await chat(input,{io})).sent.length,0);
    for(const patch of [{mode:'standby'},{timestamp:now-300001},{deliveryContext:{isRedelivery:true}},{source:{type:'group'}}])
      assert.equal((await chat(input,{patch})).sent.length,0);
  }
});

for(const input of ['มัดจำ','มัดจำงาน','จ่ายมัดจำ','ชำระมัดจำ','ชำระส่วนที่เหลือ']){
  test('no Create Job reader or broken evidence → no CTA '+input,async()=>{
    for (const reader of [undefined,async()=>{throw Error('unavailable')},async()=>({}),async(subject)=>({subject,ownerVerified:true,jobs:[]})]){
      const r=await chat(input,{io:{readJob:reader}});
      assert.equal(r.decision.membership_choice,'wait_job');
      assert.equal(r.sent[0].type,'text');
      assert.doesNotMatch(r.sent[0].text,/http|[0-9]/);
    }
  });
}
for(const [label,modify,expected] of [
  ['other owner',r=>r.subject='other','wait_job'],
  ['unverified owner',r=>r.ownerVerified=false,'wait_job'],
  ['two jobs',r=>r.jobs.push({...r.jobs[0],id:'QA-02'}),'which_job'],
  ['negotiating',r=>r.jobs[0].source='chat','wait_job'],
  ['cancelled',r=>r.jobs[0].active=false,'wait_job'],
  ['unmatched job',r=>r.jobs[0].payment.jobId='QA-other','wait_job'],
  ['wrong payment kind',r=>r.jobs[0].payment.kind='membership','wait_job'],
  ['unconfirmed bill owner',r=>r.jobs[0].payment.ownerVerified=false,'wait_job'],
  ['no due amount',r=>r.jobs[0].payment.dueSatang=0,'wait_job'],
  ['pending',r=>r.jobs[0].payment.status='review','reported'],
  ['paid',r=>r.jobs[0].payment.status='paid','reported'],
  ['unverified deposit',r=>r.jobs[0].depositVerified=false,'wait_job']
])test(label+' does not open a payment link',async()=>{
  const r=await chat('ชำระส่วนที่เหลือ',{io:{readJob:async(...args)=>{const x=await readJob(...args);modify(x);return x}}});
  assert.equal(r.decision.membership_choice,expected);
  assert.equal(r.sent[0].type,'text');assert.doesNotMatch(r.sent[0].text,/http|QA-|123456/);
});
test('owner takeover prevents even job lookup',async()=>{
  let calls=0;
  const r=await chat('มัดจำ',{io:{owner:async()=>({ok:true,active:true}),readJob:async()=>{calls++}}});
  assert.equal(calls,0);assert.equal(r.sent.length,0);
});
test('Thai question → ask once → booking vs membership',async()=>{
  const r=await chat('ชำระแบบไหนคับ');
  assert.equal(r.decision.membership_choice,'method');assert.equal(r.sent[0].type,'text');
  assert.equal((await chat('ค่าจองงาน',{state:r.state})).decision.membership_choice,'which_job');
  assert.equal((await chat('ค่าสมาชิก',{state:r.state})).decision.membership_choice,'payments');
  assert.equal((await chat('ชำระเงินเรียบร้อยครับ',{state:r.state})).decision.membership_choice,'reported');
  assert.equal((await chat('ชำระเงินเรียบร้อยครับ')).sent[0].type,'text');
});
test('legacy status spellings do not grant status, membership or payment access',async()=>{
  for(const word of ['เช็กสิทธิ์','เช็คสิทธิ์','เช็คสิทธิ','เช็คสิทธ์','เช็ดสิทธิ์','เช็กสิทธิ๋','เช็คสถานะ','Checkpts','มัดจำ 500','มัดจำแล้ว','ราคาเท่าไหร่ครับ','จองแล้ว']){
    const r=await chat(word);assert.equal(r.sent.length,0,word);
  }
});
test('renewal colloquialisms and campaign aliases',async()=>{
  assert.equal((await chat('ต่ออายุหน่อยครับ')).decision.membership_choice,'renew');
  for(const text of ['ต่อ CARE BACK','+90 วัน','1 + 1 ปี','1+1']){
    const r=await chat(text);assert.equal(r.decision.reply_source,'care_back_canonical_public');
    assert.equal((await chat(text,{time:Date.parse('2027-01-01T00:00:00+07:00')})).sent.length,0);
  }
});

test('short reports are text-only and suppress payment prompts without a verified payment',async()=>{
  let reads=0, models=0;
  const io={canReviewJobs:async()=>{reads++;return true;},modelFetch:async()=>{models++;throw Error('unexpected model')}};
  const config={LINE_KENJI_MODEL_ENABLED:'false'};
  const expected={type:'text',text:'ถ้าโอนแล้วไม่ต้องโอนซ้ำนะครับ รอผลตรวจยอดของรายการเดิมได้เลยครับ'};
  for(const text of ['โอนแล้ว','ส่งสลิปแล้ว','ผมโอนเงินแล้วครับ','โอนให้แล้วนะครับ','จ่ายแล้วค่ะ',
    'ชำระเงินแล้ว','โอนเรียบร้อยแล้ว','ส่งสลิป ให้แล้วค่ะ!','แนบสลิปเรียบร้อย','ส่งหลักฐานการโอนแล้ว']){
    assert.equal(oaMembershipChoice(event(text),env),'reported',text);
    assert.equal(isExplicitCategoryCommand(event(text),env),true,text);
    const first=await chat(text,{io,config});
    assert.equal(first.state?.topic,'reported',text);
    assert.equal(first.decision.model_attempted,false);
    assert.deepEqual(first.sent,[expected],text);
    for(const next of ['มัดจำงาน','ชำระส่วนที่เหลือ','ชำระเงิน','ต่อโปร CARE BACK','ซื้อแพ็กเกจ']){
      const follow=await chat(next,{io,config,state:first.state,time:now+1000});
      assert.deepEqual(follow.sent,[expected],text+' → '+next);
    }
  }
  assert.equal(reads,0);
  assert.equal(models,0);
});

test('pending proof still suppresses payment after the short report expires',async()=>{
  const {state}=await chat('ส่งสลิปแล้วค่ะ');
  const expiry=Date.parse(state.expires_at);
  assert.equal(expiry-now,30*60*1000);
  const before=await chat('มัดจำงาน',{state,time:expiry-1});
  const after=await chat('มัดจำงาน',{state,time:expiry+1,io:{
    continuity:async()=>({available:true,matrix:{...context(state).matrix,conversation_stage:'awaiting_payment_verification'}})
  }});
  for(const r of [before,after]){
    assert.equal(r.decision.membership_choice,'reported');
    assert.equal(r.sent[0].type,'text');
    assert.doesNotMatch(JSON.stringify(r.sent),/https?:/);
  }
});

test('negation, future intent, questions and incomplete reports never mark payment reported',()=>{
  for(const text of ['ยังไม่โอน','ยังไม่ได้โอน','ยังไม่ได้ส่งสลิป','จะโอนแล้ว','กำลังโอน','เดี๋ยวส่งสลิป',
    'โอนแล้วหรือยัง','โอนแล้วไหมครับ','โอนแล้ว?','ส่งสลิปแล้วค่ะ？','ชำระเงินเรียบร้อย?',
    'ถ้าโอนแล้วทำไง','โอนแล้วแต่ไม่สำเร็จ','ส่งสลิปแล้วแต่ส่งไม่ผ่าน','ส่งสลิป','สลิป','เรียบร้อยแล้ว']){
    assert.notEqual(oaMembershipChoice(event(text),env),'reported',text);
  }
  assert.equal(oaMembershipChoice(event('โอนแล้ว'),{...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'false'}),'');
});

test('a sent payment report or new pending proof suppresses the next payment CTA',async()=>{
  const {state}=await chat('ชำระเงินเรียบร้อยครับ');
  for(const text of ['มัดจำ','Payment Center','ชำระส่วนที่เหลือ']){
    let n=0;
    const r=await chat(text,{state,io:{readJob:()=>{n++}}});
    assert.equal(r.decision.membership_choice,'reported');assert.equal(n,0);
    assert.equal(r.sent[0].type,'text');
    let counter=0;
    const changed=await chat(text,{io:{readJob,continuity:async()=>counter++?
      {available:true,matrix:{conversation_stage:'awaiting_payment_verification'}}:context()}});
    assert.equal(changed.sent.length,0);
  }
});

test('Per quotes price, owned history for deposit, status only after reporting a payment',async()=>{
  const config={MEMBER_PAGES_WORKER:{fetch:async()=>assert.fail()}};
  let reads=0;
  const io={canReviewJobs:async s=>{assert.equal(s,event('').source.userId);reads++;return true;}};
  const price=await chat('ราคาเท่าไหร่ครับ',{config,io});
  assert.match(price.decision.text,/วันและรายละเอียด/);
  assert.equal(reads,0);
  const deposit=await chat('มัดจำงาน',{config,io});
  const report=await chat('ชำระเงินเรียบร้อยครับ',{config,io});
  assert.match(report.decision.text,/ไม่ต้องโอนซ้ำ/);
  const last=await chat('ชำระส่วนที่เหลือ',{config,io,state:report.state});
  for(const turn of [deposit]){
    assert.equal(turn.sent.length,1);
    assert.equal(turn.decision.membership_choice,'job_history');
    assert.match(JSON.stringify(turn.sent),/intent=continue_payment&view=job_history/);
    assert.doesNotMatch(JSON.stringify(turn.sent),/checkout|amount=|session_id|บาท|ยืนยันยอดแล้ว/);
  }
  assert.equal(reads,1);
  assert.equal(last.decision.membership_choice,'reported');
  for(const word of ['ชำระเงิน','มัดจำงาน','ต่อโปร CARE BACK','ต่ออายุสมาชิก','ซื้อแพ็กเกจ','สมัครสมาชิก']){
    const result=await chat(word,{config,io,state:last.state});
    assert.equal(result.decision.membership_choice,'reported',word);
    assert.equal(result.sent[0].type,'text');
    assert.doesNotMatch(result.sent[0].text,/https/);
  }
  assert.equal((await chat('มัดจำงาน',{config,io:{canReviewJobs:async()=>false}})).decision.membership_choice,'wait_job');
  assert.equal((await chat('มัดจำงาน',{config,io:{...io,owner:async()=>({ok:true,active:true})}})).sent.length,0);
  assert.equal(reads,1);
});

test('CARE BACK handoff rejects drift and replies once to the iPhone keyword',async()=>{
  await assert.rejects(composeCareBackHandoff('other'), /baseline/);
  for (const text of ['Care back','CARE BACK',' care back ']) {
    const r=await chat(text);
    assert.equal(r.sent.length,1);
    assert.equal(r.sent[0].button.uri,'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22');
    assert.match(r.sent[0].answer,/180 วัน/);
    assert.doesNotMatch(r.sent[0].answer,/promotion\/6-years-care-back/);
  }
});
