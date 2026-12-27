import assert from 'node:assert/strict';
import test from 'node:test';
import {prepareQaReceipt} from './prepare-qa-receipt.mjs';
import {QA} from './shared.mjs';
import {qaCustomerLinks,subjectDigest} from '../../isolated-qa-staging-worker/private-handoff/customer-identity.mjs';
import {readSigilReceipt} from './qa-sigil-receipt.mjs';
import {scopeReceipt,resolveQaSigil,readQaPage,bookingMembership,acceptsQaBooking} from './qa-receipt-pages.mjs';

const curated='U'+'a'.repeat(32), sigil='U'+'b'.repeat(32);
const cookies={cookie:'__Host-mmd_liff_session=unit'};
const get=path=>new Request(QA+path,{headers:cookies});
const member='/api/member/app/membership', dashboard='/api/member/app/dashboard';
const profile='/member/api/liff/profile', history='/api/member/app/history';
const expiresAt='2099-03-31';

function fixture() {
  const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_LINE_SUBJECT:curated,
    PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-private-line-fixture',
    PRIVATE_QA_CLIENT_BY_SUBJECT:{[sigil]:'qa-private-line-second-fixture'}};
  const counts={directory:0, loads:0};
  const readers={qaCustomerLinks,subjectDigest,
    async readQaDirectory(_,account,view){
      counts.directory++;
      assert.equal(view,true);
      assert.equal(account.accountKey,await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(sigil)));
      return {status:200,privateMember:true,...account,premiumSubject:sigil};
    },
    async loadQaReceiptBytes(_,standard,accountKey){
      counts.loads++;
      assert.equal(standard,false);
      return {accountKey};
    },
    async verifyLinkedQaReceipt(_,access,loaded,cb){
      cb({accountKey:loaded.accountKey,memberId:'fixture-only',stage:'membership',amount:123,
        ref:'private-reference',evidenceIds:['one','two'],verifiedAt:'2026-01-01T13:00:00Z'});
      return {tier:'Premium',state:'active',expiresAt};
    }};
  const pages={VFINAL_QA_FIXTURE_SET:'vfinal-6366-qa-only', VFINAL_QA_AUTHORITY:{
    isApprovedLineSubject:async id=>[curated,sigil].includes(id),
    allowsCuratedSubject:async id=>id===curated,readSigilReceipt:id=>readSigilReceipt(env,id,readers)
  }};
  return {env,readers,counts,pages};
}

async function auth() {
  const f=fixture(), scoped=scopeReceipt(f.pages);
  const response=await resolveQaSigil(scoped,sigil,'liff_member_profile_read');
  const {data}=await response.json();
  const session={memberExists:true,lineUserId:sigil,memberId:data.member_id,memberProfile:data.profile};
  return {...f,session};
}
const native=()=>Response.json({identity_recovery:{state:'linked'},access:'checking'});
const view=(f,path,next=native)=>readQaPage(get(path),scopeReceipt(f.pages),async()=>f.session,next);

test('Primary, unknown, disabled, ambiguous mapping never read Premium',async()=>{
  const {env,readers,counts}=fixture();
  for (const subject of [curated,'U'+'c'.repeat(32),null,'']) assert.equal(await readSigilReceipt(env,subject,readers),null);
  for (const bad of [{QA_ENABLED:'false'},{PRIVATE_HANDOFF_QA:'false'},{QA_LINE_SUBJECT:sigil},
    {PRIVATE_QA_CLIENT_BY_SUBJECT:{[sigil]:'other'}}]) {
    assert.equal(await readSigilReceipt({...env,...bad},sigil,readers),null);
  }
  assert.deepEqual(counts,{directory:0,loads:0});
});

test('Disabled directory and wrong subjects cannot reach receipt storage',async()=>{
  const {env,readers,counts}=fixture();
  for (const bad of [{status:403},{subject:curated},{standard:true},{privateMember:false},{accountKey:'wrong'}]) {
    const deps={...readers,readQaDirectory:async(...args)=>({...await readers.readQaDirectory(...args),...bad})};
    assert.equal(await readSigilReceipt(env,sigil,deps),null);
  }
  assert.equal(counts.loads,0);
});

test('One request shares the lookup. A later missing or disputed receipt denies every surface',async()=>{
  const f=await auth(), scoped=scopeReceipt(f.pages);
  await Promise.all([1,2,3].map(()=>scoped.VFINAL_QA_AUTHORITY.readSigilReceipt(sigil)));
  assert.equal(f.counts.loads,2);
  for (const verify of [async()=>null,async()=>{throw Error('unavailable')},
    async()=>({tier:'Premium',state:'active',expiresAt})]){
    f.readers.verifyLinkedQaReceipt=verify;
    for(const path of [dashboard,member,profile,history]) assert.equal((await view(f,path,assert.fail)).status,403);
    assert.equal((await bookingMembership(get(member),scopeReceipt(f.pages),async()=>f.session)).status,403);
  }
});

test('QA owner and session must still match and be active',async()=>{
  const f=await auth();
  for (const change of [{memberId:'wrong'},{memberExists:false},{readGraceOnly:true},{identityRecoveryState:'review_required'},
    {lineUserId:curated},{lineUserId:'U'+'f'.repeat(32)},{memberProfile:{membership_status:'blocked'}}]) {
    assert.equal((await view({...f,session:{...f.session,...change}},history,assert.fail)).status,403);
  }
  assert.equal((await view({...f,session:null},member,assert.fail)).status,401);
  assert.equal((await view({...f,pages:{...f.pages,VFINAL_QA_FIXTURE_SET:null}},member,assert.fail)).status,403);
});

test('No premium overlay on Curated, no leakage to other origins or selected owners',async()=>{
  const f=fixture();
  f.session={memberId:'primary',lineUserId:curated};
  assert.deepEqual(await (await view(f,member,()=>Response.json({level:'standard'}))).json(),{level:'standard'});
  assert.equal((await view(f,history,assert.fail)).status,403);
  for (const req of [new Request('https://mmdbkk.com'+member),get(history+'?subject=other'),
    new Request(QA+history,{method:'POST'}),new Request(QA+member,{headers:{cookie:cookies.cookie+'; '+cookies.cookie}})]) {
    assert((await readQaPage(req,f.pages,assert.fail,assert.fail)).status>=400);
  }
  assert.equal(f.counts.loads,0);
});

test('Fresh identity, dashboard, membership, booking and Payment agree without a real grant',async()=>{
  const f=await auth();
  const liff=await view(f,profile,()=>Response.json({ok:true,data:{member_binding:'bound',home_checked:true}},
    {headers:{'set-cookie':'local=rotated; Secure'}}));
  const result=(await liff.json()).data;
  assert.equal(liff.headers.getSetCookie().length,1);
  assert.equal(result.member_binding,'bound');
  assert.equal(result.brand_audience,'sigil');
  assert.equal(result.membership_expires_at,expiresAt);
  const m=await (await view(f,member)).json();
  assert.equal(m.access,'granted');
  assert.equal(m.actual_access,'checking');
  assert.equal(m.displayOnly,true);
  assert.equal(m.source,'isolated_qa_receipt');
  assert.deepEqual((await (await view(f,dashboard)).json()).membership,m);
  const payload=await (await bookingMembership(get(member),scopeReceipt(f.pages),async()=>f.session)).json();
  assert.deepEqual(payload,m);
  for (const path of ['/my-mmd/sigil/booking','/my-mmd/qa-preview/booking.js','/my-mmd/qa-preview/booking.css'])
    assert.equal(acceptsQaBooking(payload,f.pages,path),true);
  for (const path of ['/my-mmd/booking','/api/member/app/profile-media','/api/member/app/private-teaser/grant'])
    assert.equal(acceptsQaBooking(payload,f.pages,path),false);
  const payments=await (await view(f,history,assert.fail)).json();
  assert.equal(payments.history.length,1);
  assert.equal(payments.history[0].totalAmountThb,123);
  assert.equal(payments.history[0].kind,'payment');
  for (const v of [sigil,curated,'private-reference','fixture-only',f.session.memberId])
    assert(!JSON.stringify([m,result,payments]).includes(v));
});

test('No overlay on denial or missing home confirmation',async()=>{
  const f=await auth();
  assert.equal((await view(f,profile,()=>new Response(null,{status:401}))).status,401);
  assert.equal((await view(f,member,()=>Response.json({status:'blocked'}))).status,403);
  const req=new Request(QA+profile,{headers:{...cookies,'x-mmd-home-check':'fixture'}});
  assert.equal((await readQaPage(req,scopeReceipt(f.pages),async()=>f.session,
    ()=>Response.json({ok:true,data:{member_binding:'bound'}}))).status,403);
});

test('Assembler refuses non-staging workers and missing or drifted inputs',()=>{
  for(const name of ['member-pages-worker','member-dashboard-chat-worker','mmd-isolated-qa-staging-copy'])
    assert.throws(()=>prepareQaReceipt(name,{}),/Staging workers only/);
  for(const name of ['member-pages-worker-staging','member-dashboard-chat-worker-staging','mmd-isolated-qa-staging'])
    assert.throws(()=>prepareQaReceipt(name,{}),/Check staging source/);
});
