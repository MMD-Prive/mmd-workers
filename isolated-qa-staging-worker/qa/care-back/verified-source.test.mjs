import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,copyFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import memberPages from '../../../member-pages-line-qa/index.mjs';
import {CAMPAIGN} from '../../../scripts/care-back-phase2-premium-preview.mjs';

const work=mkdtempSync(join(tmpdir(),'verified-staging-'));
copyFileSync(new URL('./vfinal-coupons.mjs',import.meta.url),join(work,'vfinal-coupons.mjs'));
writeFileSync(join(work,'account-coupons.mjs'),'export let calls=0;export function accountCoupons(){calls++;throw Error("legacy path")}');
writeFileSync(join(work,'qa-home-wallet-readers.mjs'),'export let calls=0;export function readQaWallet(){calls++;throw Error("legacy wallet")}');
const {vfinalCoupons}=await import(join(work,'vfinal-coupons.mjs'));
const legacyWallet=await import(join(work,'qa-home-wallet-readers.mjs'));
const legacyCampaign=await import(join(work,'account-coupons.mjs'));
const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/api/member/app/coupons';
const clock=Date.parse('2026-12-13T13:00:00+07:00');
const when=new Date(clock-60000).toISOString();
const expiry='2027-03-31T00:00:00.000Z';
const line='U'+'1'.repeat(32);
function setup(memberId='member-a',subject=line) {
  const binding=createHash('sha256').update(JSON.stringify([memberId,subject])).digest('hex');
  const receipt={campaign:CAMPAIGN,memberId,paymentRef:'renewal-1',entitlementId:'term-1',revision:'9',
    before:new Date(Date.parse(expiry)-90*86400000).toISOString(),after:expiry};
  const settlement={memberId,complete:true,evidence:[{memberId,paymentRef:receipt.paymentRef,action:'renewal',
    tier:'premium',disposition:'confirmed',authoritative:true,provenPaidLowerBoundAt:when,earliestProvenConfirmedAt:when}],
    entitlement:{id:'term-1',memberId,paymentRef:receipt.paymentRef,revision:'9',tier:'premium',uniqueCurrentTerm:true,expireAt:expiry}};
  const history={memberId,binding,complete:true,memberState:'premium',expiry:'2027-03-31',signupDate:'2026-09-29'};
  const grants={memberId,complete:true,premium90:{memberId,complete:true,state:'applied',receipt},
    onePlusOne:{memberId,complete:true,state:'absent'}};
  const requests=[];
  const source=record=>({async fetch(r) {
    const q=new URL(r.url).searchParams;
    assert.equal(r.method,'GET');assert.equal(q.size,1);assert.equal(q.get('memberId'),memberId);
    requests.push(new URL(r.url).pathname);return Response.json(record);
  }});
  const profile={memberId,world:{state:'active',tier:'Premium',expiresAt:history.expiry}};
  const member={QA_PAY_REAL_PROFILE:'true',QA_HOME_MEMBERSHIP_SECRET:'x'.repeat(36),
    QA_REAL_MEMBER_READER_SECRET:'y'.repeat(36),QA_REAL_MEMBER_READER:{async fetch(r){
      assert.deepEqual(await r.json(),{lineSubject:subject});return Response.json(profile);
    }},
    QA_VERIFIED_MEMBER_HISTORY:source(history), QA_VERIFIED_CAMPAIGN_GRANTS:source(grants),
    QA_VERIFIED_PREMIUM_EVIDENCE:source(settlement)};
  const env={QA_ENABLED:'true',QA_CARE_BACK_SOURCE:'verified',PRIVATE_HANDOFF_QA:'true',
    QA_LINE_CHANNEL_ID:'2012247942',QA_LIFF_ID:'2012247942-w3oDpgpB',
    QA_HOME_MEMBERSHIP_SECRET:member.QA_HOME_MEMBERSHIP_SECRET,
    QA_MEMBER_PAGES:{fetch:r=>memberPages.fetch(r,member)}};
  let calls=0;
  async function read(query='',code=200) {
    const r=await vfinalCoupons(new Request(url+query),env,async()=>({status:200,subject,privateMember:true}),
      ()=>{calls++;throw Error('legacy D1')});
    assert.equal(calls,0); assert.equal(r.status,code);
    assert.match(r.headers.get('cache-control'),/no-store/);
    if (code!==200) return;
    assert.equal(r.headers.get('x-mmd-qa-source'),'verified-care-back');
    const json=await r.json();
    assert.doesNotMatch(JSON.stringify(json),/member-a|term-1|renewal-1|U1{32}/);
    return json.data.coupons;
  }
  return {read,env,member,grants,profile,history,settlement,receipt,requests};
}
test('staging verified path returns only the current LINE account receipt and never replays it for another',async t=>{
  t.mock.method(Date,'now',()=>clock);
  const x=setup(),[card,pair]=await x.read();
  assert.equal(card.state,'issued');assert.equal(card.expiresAt,'2027-03-31');
  assert.equal(pair.id,'care-back-1plus1');
  const q='?status='+card.reference;
  assert.deepEqual(await x.read(q),[card]);assert.deepEqual(await x.read(q),[card]);
  assert.deepEqual(await setup('member-b','U'+'2'.repeat(32)).read(q),[]);
  x.grants.onePlusOne.state='applied';
  assert.deepEqual(await x.read(),[card]);
  assert.equal(x.requests.length,12);
});
test('staging drops future attestations, including both timestamps observed on QA',async t=>{
  t.mock.method(Date,'now',()=>clock);
  for(const day of ['13','31']){
    const x=setup(),[card]=await x.read();
    x.settlement.evidence[0].earliestProvenConfirmedAt='2026-12-'+day+'T23:59:59.999+07:00';
    assert.deepEqual(await x.read('?status='+card.reference),[]);
  }
});
test('no fallback to the existing synthetic worker, history, wallet or D1',async()=>{
  for(const change of [x=>delete x.env.QA_CARE_BACK_SOURCE, x=>x.env.QA_CARE_BACK_SOURCE='',
    x=>x.grants.complete=false, x=>x.history.complete=false, x=>x.settlement.complete=false,
    x=>delete x.member.QA_VERIFIED_MEMBER_HISTORY,
    x=>delete x.member.QA_VERIFIED_CAMPAIGN_GRANTS, x=>delete x.member.QA_VERIFIED_PREMIUM_EVIDENCE,
    x=>x.grants.synthetic=true, x=>x.receipt.synthetic=true, x=>x.settlement.evidence[0].simulated=true,
    x=>x.history.expiry='2027-03-29',x=>x.history.binding='0'.repeat(64),
    x=>x.history.qaHistory=true,x=>x.grants.premium90.receipt.memberId='other',x=>x.env.QA_CARE_BACK_SOURCE='typo']){
    const x=setup();change(x);await x.read('',503);
    await x.read('?status=cb90-'+'a'.repeat(64),503);
    assert.equal(legacyWallet.calls,0);assert.equal(legacyCampaign.calls,0);
  }
});
test('owner cannot be selected from the browser and simulated profiles are refused',async()=>{
  const x=setup();
  await x.read('?memberId=other',400);
  await x.read('?source=fixture',400);
  await x.read('?status=cb90-'+'a'.repeat(64)+'&source=fixture',400);
  x.profile.simulated=true;await x.read('',403);
  x.profile.simulated=false;x.env.QA_HOME_MEMBERSHIP_SECRET='z'.repeat(36);await x.read('',403);
  assert.equal(x.requests.length,0);
});
