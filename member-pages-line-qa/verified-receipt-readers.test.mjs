import test from 'node:test';
import assert from 'node:assert/strict';
import { readRenewalGrant } from '../payments-worker/care-back-verified-renewal.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,copyFileSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import app from './index.mjs';
import { verifiedReceiptReaders } from './verified-receipt-readers.mjs';
import { CAMPAIGN } from '../scripts/care-back-phase2-premium-preview.mjs';
import { renewalFixture, asOf } from '../scripts/care-back-phase2-premium-rehearsal.mjs';
const dir=mkdtempSync(join(tmpdir(),'v274-receipt-'));
copyFileSync(new URL('../isolated-qa-staging-worker/qa/care-back/vfinal-coupons.mjs',import.meta.url),join(dir,'vfinal-coupons.mjs'));
writeFileSync(join(dir,'account-coupons.mjs'),'export function accountCoupons(){throw Error("legacy")}');
writeFileSync(join(dir,'qa-home-wallet-readers.mjs'),'export function readQaWallet(){throw Error("fixture")}');
const {vfinalCoupons}=await import(join(dir,'vfinal-coupons.mjs'));
test.after(()=>rmSync(dir,{recursive:true}));
const line='U'+'4'.repeat(32);
const other='U'+'5'.repeat(32);
async function setup(t) {
  t.mock.method(Date,'now',()=>Date.parse(asOf));
  const f=await renewalFixture(), s=f.snapshot, id=f.session.memberId;
  const term=f.term.entitlement_id, expiry=new Date(Date.parse(f.combinedEnd)+90*86400000).toISOString();
  s.audits[0].fields['Source Ref']='payment-review:approval-1';
  s.members[0].fields.line_id=line;
  s.members[0].fields['Date Joined']='2026-09-01';
  s.renewals[0].fields.line_user_id=line;
  s.members[0].fields['Membership Status']='active';
  const history={complete:true, memberId:id,member:structuredClone(s.members[0]),
    world:{tier:'Premium',state:'active',expiresAt:new Date(Date.parse(expiry)+25200000).toISOString().slice(0,10)}};
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE premium90_terms(member, entitlement, expiry, revision, grant_history_complete, eligibility); CREATE TABLE premium90_grants(member, campaign, entitlement, before_expiry, after_expiry, term_revision)');
  db.prepare('INSERT INTO premium90_terms VALUES (?,?,?,?,?,?)').run(id,term,expiry,2,1,'premium');
  db.prepare('INSERT INTO premium90_grants VALUES (?,?,?,?,?,?)').run(id,CAMPAIGN,term,f.combinedEnd,expiry,2);
  db.exec('PRAGMA query_only=ON');
  let reads=0;
  const deps={profileState:history.world.state,readApprovedHistory:async m=>{assert.equal(m,id);return history},
    readPaymentSnapshot:async m=>{assert.equal(m,id);return s},
    ledger:{prepare(sql){assert.match(sql,/^SELECT /);
      return {bind(...params){return {all(){reads++;return {success:true,results:db.prepare(sql).all(...params)}}}}}}}};
  const profile={memberId:id,world:structuredClone(history.world)};
  const options={mode:'issued-only'};
  async function read(status='',subject=line){
    const member={QA_VERIFIED_RECEIPT_MODE:options.mode, QA_PAY_REAL_PROFILE:'true',
      QA_VERIFIED_MEMBER_HISTORY:{readApprovedHistory:deps.readApprovedHistory},
      QA_VERIFIED_CAMPAIGN_GRANTS:deps.ledger,
      QA_VERIFIED_PREMIUM_EVIDENCE:{readPaymentSnapshot:deps.readPaymentSnapshot},
      QA_HOME_MEMBERSHIP_SECRET:'x'.repeat(36),QA_REAL_MEMBER_READER_SECRET:'y'.repeat(36),
      QA_REAL_MEMBER_READER:{async fetch(){return Response.json(profile)}}};
    const env={QA_CARE_BACK_SOURCE:'verified', QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',
      QA_LINE_CHANNEL_ID:'2012247942', QA_LIFF_ID:'2012247942-w3oDpgpB',
      QA_HOME_MEMBERSHIP_SECRET:member.QA_HOME_MEMBERSHIP_SECRET,
      QA_MEMBER_PAGES:{fetch:req=>app.fetch(req,member)}};
    const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/api/member/app/coupons';
    const res=await vfinalCoupons(new Request(url+(status?'?status='+status:'')),env,
      async()=>({status:200,privateMember:true,subject}),()=>{throw Error('no fallback')});
    const body=await res.text();
    for (const value of [id,line,other,f.paymentRef,term]) assert.equal(body.includes(value),false);
    return {status:res.status,cards:JSON.parse(body)?.data?.coupons};
  }
  return {f,s,id,history,read,profile,db,deps,options,reads:()=>reads};
}
test('V275 with V274 readers: original approval, current member, receipt and repeat status agree without writes',async t=>{
  const x=await setup(t);
  const a=await x.read();assert.equal(a.status,200);assert.equal(a.cards.length,1);
  const card=a.cards[0];assert.equal(card.state,'issued');assert.equal(card.expiresAt,x.history.world.expiresAt);
  assert.match(card.reference,/^cb90-[a-f0-9]{64}$/);
  for(let i=0;i<2;i++) assert.deepEqual(await x.read(card.reference),a);
  assert.deepEqual(await x.read('cb90-'+'b'.repeat(64)),{status:200,cards:[]});
  assert.equal(x.reads(),4);
  assert.equal(x.db.prepare('SELECT total_changes() AS changes').get().changes,2);
});
test('approval immediately before Bangkok midnight qualifies, midnight itself is excluded',async t=>{
  const x=await setup(t);
  const audit=x.s.audits[0].fields;
  audit['Created At (ISO)']='2026-12-31T23:59:59.999+07:00';
  const issued=await x.read();
  assert.equal(issued.cards[0].state,'issued');
  audit['Created At (ISO)']='2027-01-01T00:00:00+07:00';
  assert.equal((await x.read(issued.cards[0].reference)).status,503);
  assert.equal(x.db.prepare('SELECT total_changes() AS changes').get().changes,2);
});
test('another LINE account cannot resolve the receipt even if its profile returns the same member key',async t=>{
  const x=await setup(t);const a=await x.read();
  assert.equal((await x.read(a.cards[0].reference,other)).status,503);
});
test('internal readers deny other owners, extra query keys and writes before loading any evidence',async t=>{
 const x=await setup(t), source=verifiedReceiptReaders(x.id,x.deps).QA_VERIFIED_MEMBER_HISTORY;
 const url='https://member-evidence.internal/v1/member/history?memberId=';
 assert.equal((await source.fetch(new Request(url+'wrong'))).status,403);
 assert.equal((await source.fetch(new Request(url+x.id+'&status=x'))).status,403);
 assert.equal((await source.fetch(new Request(url+x.id,{method:'POST'}))).status,405);
 assert.equal(x.reads(),0);
});
test('explicit 1+1 status is scoped to its owner and not inferred from missing data',async t=>{
  const x=await setup(t);
  t.mock.method(Date,'now',()=>Date.parse('2026-12-20T00:00:00Z'));
  assert.equal((await x.read()).cards.length,1);
  x.history.onePlusOne={memberId:x.id,complete:true,state:'absent'};
  const pair=await x.read();assert.equal(pair.cards[1].id,'care-back-1plus1');
  x.history.onePlusOne.state='applied';
  assert.equal((await x.read()).cards.length,1);
});
test('SQL projection agrees with the canonical read-only renewal receipt',async t=>{
  const x=await setup(t);
  const source=verifiedReceiptReaders(x.id,x.deps).QA_VERIFIED_CAMPAIGN_GRANTS;
  const response=await source.fetch(new Request('https://member-evidence.internal/v1/member/care-back-grants?memberId='+x.id));
  const {premium90}=await response.json();
  const after=new Date(Date.parse(x.f.combinedEnd)+90*86400000).toISOString();
  const entitlementId=x.f.term.entitlement_id;
  const grant=readRenewalGrant({read:()=>({status:'applied',revision:2,entitlementId,expiry:after,
    receipt:{entitlementId,before:x.f.combinedEnd,after,grantRevision:2}})},x.id,x.f.term);
  assert.deepEqual(premium90,{...grant,memberId:x.id});
});
test('unknown mode or an incomplete binding set cannot select other data',async t=>{
  const x=await setup(t);
  x.options.mode='fixture';
  assert.equal((await x.read()).status,503);
  x.options.mode='issued-only';delete x.deps.readPaymentSnapshot;
  assert.equal((await x.read()).status,503);
  assert.equal(x.reads(),0);
});
function corruptLedger(x,change) {
  const read=x.deps.ledger.prepare;
  x.deps.ledger.prepare=sql=>({bind:(...args)=>({all:()=>{
    const result=read(sql).bind(...args).all();
    change(result.results);return result;
  }})});
}
for(const [label,breakProof] of Object.entries({
 'duplicate bonus receipt':x=>corruptLedger(x,rows=>rows.push(rows[0])),
 'receipt for another member':x=>corruptLedger(x,rows=>rows[0].member='other'),
 'superseded term revision':x=>corruptLedger(x,rows=>rows[0].term_revision=1),
 'grant for another term':x=>corruptLedger(x,rows=>rows[0].original_entitlement='other'),
 'unproven 90-day adjustment':x=>corruptLedger(x,rows=>rows[0].before_expiry='2027-03-01T00:00:00.000Z'),
 'ambiguous member records':x=>x.s.members.push(structuredClone(x.s.members[0])),
 'unverified date joined':x=>x.history.member.fields['Date Joined']='2026-02-30',
 'missing member source':x=>delete x.deps.readApprovedHistory,
 'missing grant store':x=>delete x.deps.ledger,
 'missing payment source':x=>delete x.deps.readPaymentSnapshot,
 'no receipt':x=>x.deps.ledger.prepare=()=>({bind:()=>({all:()=>({success:true,results:[]})})}),
 'different payment owner':x=>x.s.payments[0].fields.Member=['other'],
 'different proof owner':x=>x.s.proofs[0].fields.member=['other'],
 'fixture journal':x=>x.s.audits[0].fields['Source Ref']='payment-review:fixture',
 'disputed signup date':x=>x.history.member.fields['Date Joined']='2026-11-01',
 'contradictory member state':x=>{x.history.member.fields['Membership Status']=x.s.members[0].fields['Membership Status']='expired'},
 'future confirmation':x=>x.s.audits[0].fields['Created At (ISO)']='2027-02-01T00:00:00Z',
 'unverified approval':x=>x.s.audits[0].fields.Result='pending',
 'duplicate payment':x=>x.s.payments.push(structuredClone(x.s.payments[0])),
 'stale lifecycle':x=>x.history.world.state='expired',
 'truncated history':x=>x.history.offset='more',
 'conflicting LINE identity':x=>x.s.members[0].fields.line_user_id=other,
 'partial history':x=>x.history.complete=false,
 'missing paid term':x=>x.f.term.payment_ref='wrong',
 'wrong paid expiry':x=>x.f.term.expire_at='2028-05-01T00:00:00.000Z',
 'different effective expiry':x=>x.profile.world.expiresAt='2028-01-01',
 'synthetic proof':x=>x.s.proofs[0].fields.synthetic=true,
 'QA payload':x=>x.s.environment='isolated-qa',
 'simulated history':x=>x.history.member.simulated=true,
 '1+1 for another owner':x=>x.history.onePlusOne={memberId:'other',state:'absent',complete:true}
})) test('refuses '+label,async t=>{
 const x=await setup(t);breakProof(x);
 for(const q of ['','cb90-'+'a'.repeat(64)])assert.deepEqual(await x.read(q),{status:503,cards:undefined});
});
