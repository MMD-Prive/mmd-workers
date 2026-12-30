import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {oaMembershipDecision,oaMembershipMessage} from '../src/kenji-oa-membership.mjs';
import {CATEGORY_REPLY_GRANT,phase2MyStatusReply,membershipUriButton,withCategoryReplyGrant,categoryReplyTransportAllowed,restrictedReplyCategories} from '../src/kenji-reply-category-gate.mjs';

const url='https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22', label='เช็กสิทธิ์และต่ออายุ';
const status22='https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
const ems='https://example.com/ems', gws='https://example.com/gws';
const source=readFileSync(new URL('../src/kenji-seed-line-runtime.mjs',import.meta.url),'utf8');
const start=source.indexOf('async function sendReply('), end=source.indexOf('\nasync function runLegacyShadow(',start);
assert.ok(start>=0 && end>start);
const env={KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',KENJI_LINE_APPROVED_PROMO_ENABLED:'true',LINE_CHANNEL_ACCESS_TOKEN:'fixture-only'};
const now=Date.parse('2026-12-31T23:59:59.999+07:00');
const cutoff=Date.parse('2027-01-01T00:00:00+07:00');
function fixture(){
  const posts=[];
  const send=runInNewContext('('+source.slice(start,end).trim()+')',{
    oaMembershipMessage,CATEGORY_REPLY_GRANT,categoryReplyTransportAllowed,restrictedReplyCategories,text:v=>String(v??'').trim(),
    LINE_REPLY_URL:'https://api.line.me/v2/bot/message/reply',EMS_ALBUMS_URL:ems,GWS_ALBUMS_URL:gws,
    fetch:async(u,req)=>{ assert.equal(u,'https://api.line.me/v2/bot/message/reply');assert.equal(req.method,'POST');posts.push(JSON.parse(req.body));return {ok:true,status:200};},
  });
  return {send,posts};
}
for(const text of ['CARE BACK','Promotion','โปรเดือนนี้','โปรสมาชิก'])test(text+' serializes a persistent LINE card with mobile and desktop actions',async()=>{
  const {send,posts}=fixture();
  const d=phase2MyStatusReply({type:'message',message:{type:'text',text},source:{type:'user'}},env,now);
  const r=await send(withCategoryReplyGrant(env,'fixture',d),'fixture',d.text,membershipUriButton(d));
  assert.equal(r.ok,true);
  assert.equal(posts.length,1);assert.equal(posts[0].messages.length,2);
  const m=posts[0].messages[0];
  assert.equal(m.text.split('\n').at(-1),url);
  if(text!=='โปรสมาชิก'){
    const [onePlusOne,signup,premium]=m.text.split('\n\n');
    assert.match(onePlusOne,/ตรวจสิทธิ์โปร 1\+1 ถึง 31 ธ\.ค\. 2569 เวลา 23:59 น\. ตามเวลาไทย/);
    assert.match(onePlusOne,/สมัครก่อน 30 ก\.ย\. 2569 และยังไม่เคยได้รับสิทธิ์ 1\+1/);
    // Bonus must match shared/membership-promotion-policy.mjs: new Standard and new Premium +180 days.
    assert.match(signup,/^สมัครใหม่ Standard หรือ Premium และชำระภายใน 31 ธ\.ค\. 2569 เวลา 23:59 น\. ตามเวลาไทย รับเพิ่ม 180 วันครับ$/);
    assert.doesNotMatch(signup,/90 วัน/);
    assert.doesNotMatch(premium,/สมัครใหม่|180 วัน/);
    assert.match(premium,/ต่ออายุ Premium ตั้งแต่ 27 พ\.ย\. 2569 และยืนยันยอดภายใน 31 ธ\.ค\. 2569 เวลา 23:59 น\. ตามเวลาไทย/);
    assert.match(premium,/90 วัน ครั้งเดียวต่อบัญชี/);
    assert.doesNotMatch(m.text,/10 ธ\.ค\./);
  }
  assert.equal(m.quickReply,undefined);
  const card=posts[0].messages[1];
  assert.equal(card.type,'flex');
  assert.equal(card.altText,'MY MMD · เช็กสิทธิ์และต่ออายุ');
  assert.equal(card.contents.type,'bubble');
  const button=card.contents.footer.contents[0];
  assert.equal(button.type,'button');
  assert.deepEqual(button.action,{type:'uri',label,uri:url,altUri:{desktop:url}});
  assert.ok(button.action.label.length<=40);
  assert.equal(card.contents.body.contents[1].wrap,true);
  assert.doesNotMatch(m.text,/\+90|\+180/);
});
test('forged button or altered text does not send',async()=>{
  const {send,posts}=fixture();
  const d=phase2MyStatusReply({type:'message',message:{type:'text',text:'CARE BACK'},source:{type:'user'}},env,now);
  const granted=withCategoryReplyGrant(env,'fixture',d);
  for(const [text,button] of [[d.text,{label,uri:'https://example.com'}],[d.text+'\nextra',membershipUriButton(d)],[d.text,{label:'ปลอม',uri:url}]]){
    const res=await send(granted,'fixture',text,button);
    assert.equal(res.suppressed,true);
  }
  assert.equal(posts.length,0);
});
test('My MMD uses Status22 and album buttons stay unchanged',async()=>{
  const {send,posts}=fixture();
  const d={text:'เปิด My MMD → '+status22,intent:'approved_command',reply_source:'category_checkpts',cta_route:status22};
  assert.equal((await send(withCategoryReplyGrant(env,'fixture',d),'fixture',d.text,membershipUriButton(d))).ok,true);
  assert.equal(posts[0].messages[0].quickReply.items[0].action.label,'เปิด My MMD');
  for(const [uri,label] of [[ems,'ดูอัลบั้ม EMs'],[gws,'ดูอัลบั้ม GWs']]){
    await send({LINE_CHANNEL_ACCESS_TOKEN:'fixture-only'},'fixture','Album',{uri,label});
    assert.deepEqual(posts.at(-1).messages[0].quickReply.items[0].action,{type:'uri',label,uri});
  }
  await send({LINE_CHANNEL_ACCESS_TOKEN:'fixture-only'},'fixture',url,{label,uri:url});
  assert.equal(posts.at(-1).messages[0].quickReply,undefined);
  assert.equal(posts.at(-1).messages.length,1);
});

test('campaign disabled, group and expired events cannot produce a card decision',()=>{
  const event={type:'message',message:{type:'text',text:'CARE BACK'},source:{type:'user'}};
  assert.equal(phase2MyStatusReply(event,{...env,KENJI_LINE_APPROVED_PROMO_ENABLED:'false'},now),null);
  assert.equal(phase2MyStatusReply({...event,source:{type:'group'}},env,now),null);
  for(const text of ['CARE BACK','Promotion','โปรเดือนนี้','โปรสมาชิก']){
    const command={...event,message:{type:'text',text}};
    assert.ok(phase2MyStatusReply(command,env,now));
    for(const time of [cutoff,cutoff+1_000]){
      const decision=phase2MyStatusReply(command,env,time);
      assert.equal(decision,null);
      assert.equal(membershipUriButton(decision),null);
    }
  }
});

test('opt-in membership card uses one reply, approved entry points only',async()=>{
  const {send,posts}=fixture();
  const d=oaMembershipDecision('buy');
  const scoped=withCategoryReplyGrant({...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true'},'fixture',d);
  assert.equal((await send(scoped,'fixture',d.text,null)).ok,true);
  assert.equal(posts.length,1);
  assert.equal(posts[0].messages.length,1);
  const [card]=posts[0].messages;
  assert.equal(card.type,'flex');
  assert.deepEqual(card.contents.footer.contents.map(button=>button.action.uri),[
    'https://liff.line.me/2010862595-yT4DCEMc/?intent=signup&view=signup22',
    'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22',
  ]);
  assert.equal((await send(scoped,'fixture',d.text+' changed',null)).ok,false);
  assert.equal(posts.length,1);
});

test('CARE BACK explains both offers and opens MY STATUS on mobile and desktop',async()=>{
  const {send,posts}=fixture();
  const config={...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true'};
  const event={type:'message',source:{type:'user'},message:{type:'text',text:'CARE BACK'}};
  const d=phase2MyStatusReply(event,config,now);
  const uri='https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
  assert.equal(d.text.split('\n').at(-1),uri);
  assert.match(d.text,/1\+1/);assert.match(d.text,/180 วัน/);assert.match(d.text,/90 วัน/);
  assert.doesNotMatch(d.text,/ยืนยันแล้ว/);
  const scoped=withCategoryReplyGrant(config,'fixture',d);
  assert.equal((await send(scoped,'fixture',d.text,membershipUriButton(d))).ok,true);
  assert.equal(posts.length,1);
  const [copy,card]=posts[0].messages;
  assert.equal(copy.text,d.text);
  assert.equal(card.type,'flex');
  assert.deepEqual(card.contents.footer.contents[0].action,{type:'uri',label:'เช็กสิทธิ์และต่ออายุ',uri,altUri:{desktop:uri}});
});

test('continuation opens the existing renewal offer, not a checkout or grant',async()=>{
  const {send,posts}=fixture();
  const config={...env,KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true'};
  const event={type:'message',source:{type:'user'},message:{type:'text',text:'ต่อโปร CARE BACK ครับ'}};
  const decision=phase2MyStatusReply(event,config,cutoff-1);
  const button=membershipUriButton(decision);
  assert.equal(button.label,'ดูข้อเสนอต่ออายุ');
  assert.equal(phase2MyStatusReply(event,config,cutoff),null);
  assert.equal((await send(withCategoryReplyGrant(config,'fixture',decision),'fixture',decision.text,button)).ok,true);
  const [copy,card]=posts[0].messages;
  assert.match(copy.text,/31 ธ\.ค\. 2569 เวลา 23:59/);
  assert.ok(!/รับสิทธิ์แล้ว|ยืนยันแล้ว|\/pay\?|checkout/.test(copy.text));
  assert.equal(card.contents.footer.contents[0].action.uri,'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22');
  assert.match(membershipUriButton(phase2MyStatusReply(event,env,now)).uri,/intent=status/);
});

test('MY STATUS uses Status22 on mobile and desktop, preserves unavailable and recovery gates',async()=>{
  for (const [type,label] of [['identity_verification','ยืนยันตัวตนใน MY MMD'],['membership_status','ดูสถานะสมาชิก']]) {
    const {send,posts}=fixture();
    const d={intent:'approved_command',reply_source:'category_my_status',cta_type:type,
      live_truth_verified:type==='membership_status',cta_route:status22,
      text:type==='membership_status'?'เปิด MY STATUS → '+status22:'กรุณายืนยันตัวตนครับ'};
    const button=membershipUriButton(d);
    assert.deepEqual(button,{label,uri:status22});
    const scoped=withCategoryReplyGrant(env,'fixture',d);
    assert.equal((await send(scoped,'fixture',d.text,button)).ok,true);
    assert.equal(posts.length,1);
    const [copy,card]=posts[0].messages;
    assert.equal(copy.text,d.text);
    assert.equal(card.type,'flex');
    assert.equal(card.altText,'MY STATUS · '+label);
    assert.deepEqual(card.contents.footer.contents[0].action,{type:'uri',label,uri:status22,altUri:{desktop:status22}});
    assert.equal(membershipUriButton({...d,cta_route:'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status&view=overview'}),null);
    assert.equal(membershipUriButton({...d,cta_route:'https://example.org'}),null);
  }
});
