import {handleSigilMemberEntry,QA_MEMBER_ORIGIN} from '../../isolated-qa-staging-worker/sigil-member-entry.mjs';
import {oaMembershipChoice,oaMembershipDecision,oaMembershipMessage} from '../src/kenji-oa-membership.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const fail=async()=>{throw Error('no upstream writes or network')};
const env={KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true',
 QA_ENABLED:'true', MY_MMD_QA_MEMBER_SESSION:'true', QA_LIFF_ID:'2012247942-w3oDpgpB', QA_LINE_CHANNEL_ID:'2012247942',
 QA_MEMBER_PAGES:{fetch:fail},QA_LIFF_PAYMENT_UI:{fetch:fail}};
for (const text of ['Payment Center','มัดจำงาน','ชำระส่วนที่เหลือ']) {
  for (const nested of [true,false]) test(text+' → LIFF '+(nested?'liff.state':'query')+' → resume',async()=>{
    const choice=oaMembershipChoice({type:'message',source:{type:'user'},message:{type:'text',text}},env);
    const d=oaMembershipDecision(choice);
    const flex=oaMembershipMessage(env,{text:d.text,membershipChoice:choice},d.text);
    const query=new URL(flex.contents.footer.contents[0].action.uri).search;
    const url=new URL('/member/liff',QA_MEMBER_ORIGIN);
    if(nested)url.searchParams.set('liff.state','/'+query); else url.search=query;
    const r=await handleSigilMemberEntry(new Request(url),env,{});
    assert.equal(r.status,303);
    assert.equal(r.headers.get('location'),QA_MEMBER_ORIGIN+'/qa/kenji-cta/resume/member/payments');
  });
}
