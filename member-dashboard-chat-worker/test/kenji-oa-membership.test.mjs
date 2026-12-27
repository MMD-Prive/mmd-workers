import test from 'node:test';
import assert from 'node:assert/strict';
import {runApprovedCategoryTurn} from '../src/kenji-category-turn.mjs';
import {CATEGORY_REPLY_GRANT,categoryReplyTransportAllowed,isExplicitCategoryCommand,withCategoryReplyGrant}
  from '../src/kenji-reply-category-gate.mjs';
import {oaMembershipChoice,oaMembershipDecision,oaMembershipMessage} from '../src/kenji-oa-membership.mjs';
import {composeMembershipChat} from '../releases/line-oa-membership/compose.mjs';

const env = { KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',
  KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true', LINE_AUTO_REPLY_ENABLED:'true', LINE_KENJI_AI_ENABLED:'true' };
const now=Date.parse('2026-12-13T10:00:00+07:00');
const runtime={ok:true,controls:{model_keyword_auto_reply:true}};
const event=text=>({type:'message',mode:'active',timestamp:now,replyToken:'fixture',
  message:{type:'text',text},source:{type:'user',userId:'U'+'1'.repeat(32)}});
const base='https://miniapp.line.me/2010862595-yT4DCEMc/?intent=';
const signup='https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22';
const plans=signup;
const renew='https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22';
async function chat(input, overrides={}, config=env) {
  const sent=[];
  const io={now,continuity:async()=>({available:true}),runtime:async()=>runtime,
    owner:async()=>({ok:true,active:false}),send:async (scoped,token,text,button)=>{
      if (!categoryReplyTransportAllowed(scoped,token,text,button)) throw Error('grant mismatch');
      sent.push(oaMembershipMessage(scoped,scoped[CATEGORY_REPLY_GRANT],text));
      return {ok:true,status:200};
    },...overrides};
  const result=await runApprovedCategoryTurn(config,typeof input==='string'?event(input):input,runtime,io);
  return {...result,sent};
}

for (const [input,kind,links] of [
  ['ซื้อแพ็กเกจ','buy',[plans,renew]],['ซื้อแพคเกจ','buy',[plans,renew]],
  ['ขอซื้อแพ็คเกจนะครับ','buy',[plans,renew]],['ดูแพ็กเกจสมาชิก','plans',[plans,renew]],
  ['สมัครสมาชิก','signup',[signup,renew]],['สมัครสมาชิกค่ะ','signup',[signup,renew]],
  ['ต่ออายุ','renew',[renew]],['ต่ออายุสมาชิก','renew',[renew]],['ต่ออายุ สมาชิก ครับ','renew',[renew]],
]) test('chat only · '+input,async()=>{
  assert.equal(isExplicitCategoryCommand(event(input),env),true);
  const result=await chat(input);
  assert.equal(result.decision.membership_choice,kind);
  assert.equal(result.delivered,true);
  assert.equal(result.sent.length,1);
  const [message]=result.sent;
  assert.equal(message.type,'flex');
  assert.ok(message.altText.length<=400);
  const buttons=message.contents.footer.contents;
  assert.deepEqual(buttons.map(b=>b.action.uri),links);
  assert.ok(buttons.every(b=>b.action.type==='uri' && b.action.label.length<=20));
  assert.doesNotMatch(JSON.stringify(message),/double_moment|intent=promo|\/sigil\/pay|payment-intent|qa-staging|2012247942|fixture|U1{32}/);
  if (kind==='buy') assert.match(message.altText,/บริการยังไม่เปิดซื้อ/);
});

test('service purchase stays closed with no checkout or link',async()=>{
  const {sent}=await chat('ซื้อแพ็กเกจบริการ');
  assert.equal(sent.length,1);
  assert.deepEqual(Object.keys(sent[0]),['type','text']);
  assert.match(sent[0].text,/ยังไม่เปิดซื้อ/);
  assert.doesNotMatch(sent[0].text,/https?:|ชำระ|โอน/);
});

test('off, group, postback, protected and unrelated requests do not become commerce commands',()=>{
  for(const request of [
    ...['สมัครสมาชิกแล้ว','ซื้อแพ็กเกจแล้ว','สมัครสมาชิก ส่งสลิป','ต่ออายุสมาชิกชำระแล้ว','สมัครงาน',
      'สนใจสมัครสมาชิก','CARE BACK','My Status','ต่ออายุสมาชิก?amount=1','ซื้อแพ็กเกจ https://example.org'].map(event),
    {...event('ต่ออายุสมาชิก'),type:'postback'}, {...event('สมัครสมาชิก'),source:{type:'group'}},
    {...event('สมัครสมาชิก'),message:{type:'image'}},
  ]) assert.equal(oaMembershipChoice(request,env),'');
  for(const config of [{},{...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'false'},{...env,KENJI_LINE_REPLY_CATEGORY_MODE:''}])
    assert.equal(oaMembershipChoice(event('ซื้อแพ็กเกจ'),config),'');
});

test('delivery respects owner, pauses, freshness, standby and replay guards',async()=>{
  for (const overrides of [
    {owner:async()=>({ok:true,active:true})},{owner:async()=>({ok:false})},
    {continuity:async()=>({available:false})},{runtime:async()=>({ok:false})},
    {runtime:async()=>({ok:true,controls:{line_oa_auto_reply:true}})},
    {runtime:async()=>({ok:true,controls:{all_kenji_mutations:true}})},
  ]) assert.equal((await chat('สมัครสมาชิก',overrides)).sent.length,0);
  for(const patch of [{deliveryContext:{isRedelivery:true}},{mode:'standby'},{timestamp:now-300001}])
    assert.equal((await chat({...event('ต่ออายุสมาชิก'),...patch})).sent.length,0);
});

test('a chat grant authorizes only the original decision and exact reply',()=>{
  const decision=oaMembershipDecision('buy');
  const scoped=withCategoryReplyGrant(env,'fixture',decision);
  assert.equal(categoryReplyTransportAllowed(scoped,'fixture',decision.text),true);
  assert.equal(categoryReplyTransportAllowed(scoped,'fixture',decision.text,{uri:renew}),false);
  assert.equal(categoryReplyTransportAllowed(scoped,'other',decision.text),false);
  assert.equal(categoryReplyTransportAllowed(scoped,'fixture',decision.text+'!'),false);
  assert.equal(withCategoryReplyGrant(env,'fixture',{...decision,text:'other'})[CATEGORY_REPLY_GRANT],undefined);
  assert.equal(oaMembershipMessage(env,{},decision.text),null);
});

test('reject a different production bundle before composition',async()=>{
  await assert.rejects(composeMembershipChat('other'),/baseline changed/);
});

test('Public and Private catalog and renewal prompts remain separate from account quotes', async () => {
  for (const input of ['แพ็กเกจสมาชิก', 'ซื้อแพ็กเกจ']) {
    const [card] = (await chat(input)).sent;
    assert.match(card.altText, /Public.*Member.*Elite.*Red Card.*Private.*Standard.*Premium/s);
    assert.ok(card.altText.length <= 400);
  }
  for (const tier of ['Public', 'Member', 'Elite', 'Red Card']) {
    const [card] = (await chat('ต่ออายุ ' + tier)).sent;
    assert.deepEqual(card.contents.footer.contents.map(b => b.action.uri), [renew]);
    assert.match(card.altText, /บัญชีเดิม.*ข้อมูลไม่ครบ.*ตรวจสอบ.*โอนเงิน.*ไม่ต้องโอนซ้ำ.*หลังตรวจยอด/);
    assert.doesNotMatch(card.altText, /[0-9฿]/);
  }
  for (const text of ['ต่ออายุ Member 490', 'ต่ออายุ Public?amount=1', 'ต่ออายุ Black Card'])
    assert.equal(oaMembershipChoice(event(text), env), '');
});
