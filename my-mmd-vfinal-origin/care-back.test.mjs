import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {readCouponOwner} from '../member-pages-worker/src/member-app-api-runtime.js';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {buildCareBackCandidate} from './build.mjs';
import {rollbackSnapshot} from './rollback.mjs';
import {routeProductionNextLv} from '../member-dashboard-chat-worker/src/my-mmd-production-next-lv.js';
import {readCareBackCoupons} from '../member-pages-worker/src/vfinal-care-back.js';
import evidence from '../my-status-care-back-evidence-worker/index.mjs';
import {CAMPAIGN, PHASE2_CONFIRMED_BEFORE_MS as cutoff} from '../scripts/care-back-phase2-premium-preview.mjs';

const {release,files,skin} = buildCareBackCandidate();
// The production Gateway pin is sealed separately from buildOrigin's artifact fixture.
const gatewayRelease = JSON.parse(readFileSync(new URL('../scripts/member-connection-release-20261215/retry/candidate-release.json', import.meta.url), 'utf8')).release;
const base = 'https://mmdbkk.com';
const sent = [];
const gateway = {
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',
  MY_MMD_VFINAL_PREVIEW_RELEASE:gatewayRelease,
  MY_MMD_VFINAL_PREVIEW_ORIGIN:{fetch:async req=>{
    sent.push(req);
    return new Response('<main></main>',{headers:{'content-type':'text/html','x-mmd-next-lv-release':gatewayRelease}});
  }}
};
const route=(path,env=gateway,host=base)=>routeProductionNextLv(new Request(new URL(path,host),{
  headers:{cookie:'__Host-mmd_liff_session=offline'}
}),env);
const id = 'cb90-'+'a'.repeat(64);
const page = '/my-mmd/home?view=coupon&ref='+id;
test('Gateway keeps exactly one reference on both hosts and sends no identifiers to the skin', async()=>{
  for(const host of [base,'https://www.mmdbkk.com']){
    const response=await route(page,gateway,host);
    assert.equal(response.status,303);
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    const target=response.headers.get('location');
    assert.equal(target,'/my-mmd/_vfinal/'+gatewayRelease+'/_home?view=coupon&ref='+id);
    assert.equal((await route(target,gateway,host)).status,200);
    const upstream=sent.at(-1);
    assert.equal(new URL(upstream.url).search,'');
    assert.equal(upstream.headers.has('cookie'),false);
    assert.equal(upstream.headers.has('referer'),false);
  }
  assert.equal((await route(page,{...gateway,MY_MMD_VFINAL_PREVIEW_RELEASE:'0'.repeat(64)})).status,503);
  assert.equal(routeProductionNextLv(new Request(base+page),gateway).headers.get('location'),'/member/liff?intent=status');
  assert.equal(await route('/my-mmd/?session_id=other'),null);
  for(const invalid of [page+'&ref='+id,page+'&view=home',page+'&owner=other',page.slice(0,-1),page.replace('coupon','home')])
    assert.equal((await route(invalid)).status,400);
});

const expiry = '2027-03-31T00:00:00.000Z';
const when = new Date(cutoff-1).toISOString();
function setup(memberId='member-a') {
  const owner={memberId,lineUserId:'line-'+memberId,identityHash:'wallet-'+memberId};
  const binding=createHash('sha256').update(JSON.stringify([memberId,owner.lineUserId])).digest('hex');
  const receipt={campaign:CAMPAIGN,memberId,paymentRef:'renewal-1',entitlementId:'term-1',revision:'9',
    before:new Date(Date.parse(expiry)-90*86400000).toISOString(),after:expiry};
  const settlement={memberId,complete:true,evidence:[{memberId,paymentRef:receipt.paymentRef,action:'renewal',
    tier:'premium',disposition:'confirmed',authoritative:true,provenPaidLowerBoundAt:when,earliestProvenConfirmedAt:when}],
    entitlement:{id:'term-1',memberId,paymentRef:receipt.paymentRef,revision:'9',tier:'premium',uniqueCurrentTerm:true,expireAt:expiry}};
  const history={memberId,binding,complete:true,memberState:'premium',expiry:'2027-03-31',signupDate:'2026-09-29'};
  const grants={memberId,complete:true,premium90:{memberId,complete:true,state:'applied',receipt},
    onePlusOne:{memberId,complete:true,state:'absent'}};
  const requests=[];
  const source=data=>({async fetch(req){
    const url=new URL(req.url);
    requests.push([req.method,url.pathname,url.searchParams.toString()]);
    return Response.json(data);
  }});
  const services={MEMBER_HISTORY:source(history),CAMPAIGN_GRANTS:source(grants),VERIFIED_PREMIUM_EVIDENCE:source(settlement)};
  const env={MY_STATUS_CARE_BACK_EVIDENCE:{fetch:req=>evidence.fetch(req,services)}};
  let wallets=0;
  const wallet=async()=>{wallets++;return [{id:'ordinary-ticket',state:'issued'}]};
  const get=(query='',now=cutoff-1,options={},session=owner)=>readCareBackCoupons(
    new Request(base+'/api/member/app/coupons'+query,options),env,async()=>session,wallet,now);
  const items=async(...args)=>{
    const res=await get(...args);
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);
    return (await res.json()).data.coupons;
  };
  return {owner,env,services,get,items,requests,history,grants,settlement,receipt,wallets:()=>wallets};
}
test('signed LINE session and matching member history resolve the same receipt through read-only KV', async()=>{
  const x=setup();
  const secret='offline-test-only'.repeat(3);
  const mac=value=>createHmac('sha256',secret).update(value).digest('hex');
  const line='U'+'1'.repeat(32);
  const session={member_id:x.owner.memberId,member_exists:true,line_user_id:line,
    expires_at:Date.now()+60000,identity_key:mac('identity:'+line)};
  x.history.binding=createHash('sha256').update(JSON.stringify([session.member_id,line])).digest('hex');
  const env={...x.env,LIFF_SESSION_SECRET:secret,LIFF_IDENTITY_KV:{get:async(key,type)=>{
    assert.equal(type,'json');
    return key==='liff:session:'+mac('session:offline') ? session : null;
  }}};
  const read=async (query='',cookie='offline')=>readCareBackCoupons(new Request(base+'/api/member/app/coupons'+query,
    {headers:{cookie:'__Host-mmd_liff_session='+cookie}}),env,readCouponOwner,async()=>[],cutoff-1);
  const [card]=(await (await read()).json()).data.coupons;
  assert.equal(card.state,'issued');
  const query='?status='+card.reference;
  assert.deepEqual((await (await read(query)).json()).data.coupons,[card]);
  assert.equal((await read(query,'missing')).status,401);
  for(const patch of [{expires_at:0},{expires_at:'invalid'},{member_exists:false},{read_grace_only:true},
    {member_id:'CB_QA_fixture'},{identity_key:mac('identity:someone-else')}]){
    const original={...session};
    Object.assign(session,patch);
    assert.equal((await read(query)).status,401);
    Object.assign(session,original);
  }
  assert.equal(x.requests.length,6);
});

test('Coupons → MY STATUS uses the same paid term and cannot select another account',async()=>{
  const first=setup(),other=setup('member-b');
  const [card,pair,ordinary]=await first.items();
  assert.equal(card.state,'issued');assert.equal(pair.id,'care-back-1plus1');assert.equal(ordinary.id,'ordinary-ticket');
  assert.equal(card.expiresAt,'2027-03-31');
  assert.match(card.reference,/^cb90-[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(card),/member-a|wallet-|line-|renewal-1|term-1/);
  const query='?status='+card.reference;
  assert.deepEqual(await first.items(query,cutoff),[card]);
  assert.deepEqual(await first.items(query,cutoff+1),[card]);
  assert.deepEqual(await other.items(query),[]);
  assert.equal(first.wallets(),1);assert.equal(other.wallets(),0);
  assert.equal(first.requests.length,9);
  assert.ok(first.requests.every(([method,,args])=>method==='GET' && args==='memberId=member-a'));
  assert.ok(other.requests.every(([, ,args])=>args==='memberId=member-b'));
});
test('denies missing, conflicting, unbound and synthetic evidence',async()=>{
  for(const edit of [x=>x.history.binding='x', x=>x.history.qaHistory=true, x=>x.grants.complete=false,
    x=>x.receipt.synthetic=true,x=>x.settlement.evidence[0].environment='isolated-qa',x=>x.history.synthetic=true,
    x=>x.grants.onePlusOne.synthetic=true,x=>x.settlement.entitlement.synthetic=true,
    x=>x.receipt.simulated=true, x=>x.settlement.evidence[0].qaHistory=true,x=>delete x.grants.onePlusOne.memberId,
    x=>x.grants.onePlusOne.memberId='other', x=>x.settlement.memberId='other',x=>x.receipt.memberId='other',
    x=>x.settlement.evidence[0].memberId='other',x=>delete x.services.MEMBER_HISTORY,x=>delete x.env.MY_STATUS_CARE_BACK_EVIDENCE]){
    const x=setup();edit(x);
    assert.equal((await x.get()).status,503);
    assert.equal(x.wallets(),0);
  }
});
test('no expiry for missing, late, duplicate, mismatched or unverified receipts',async()=>{
  for(const edit of [x=>delete x.grants.premium90.receipt, x=>x.receipt.before=expiry,x=>x.history.expiry='2027-03-30',
    x=>x.receipt.revision='10',x=>x.receipt.paymentRef='other',x=>x.receipt.entitlementId='other',
    x=>x.settlement.evidence[0].earliestProvenConfirmedAt=new Date(cutoff).toISOString(),
    x=>x.settlement.evidence[0].authoritative=false, x=>x.settlement.evidence.push(x.settlement.evidence[0])]){
    const x=setup(), [card]=await x.items();edit(x);
    assert.deepEqual(await x.items('?status='+card.reference,cutoff+1),[]);
    const [pending]=await x.items('',cutoff+1);
    assert.equal(pending.state,'review_required');assert.equal(pending.expiresAt,undefined);
  }
});
test('1+1 requires explicit absence, signup before Sep 30 and a time before midnight in Bangkok',async()=>{
  const visible=async(x,now)=> (await x.items('',now)).some(row=>row.id==='care-back-1plus1');
  const x=setup();
  assert.equal(await visible(x,cutoff-1),true);
  for(const now of [cutoff,cutoff+1]) assert.equal(await visible(x,now),false);
  for(const edit of [x=>x.history.signupDate='2026-09-30',x=>x.history.signupDate='2026-02-31',
    x=>x.grants.onePlusOne.state='applied',x=>delete x.grants.onePlusOne,x=>x.grants.onePlusOne.complete=false]){
    const y=setup();edit(y);assert.equal(await visible(y,cutoff-1),false);
  }
});
test('no wallet, evidence lookup or writes for invalid requests',async()=>{
  const x=setup();
  for(const q of ['?memberId=other','?status=x','?status='+id+'&status='+id,'?status='+id+'&owner=x'])
    assert.equal((await x.get(q)).status,400);
  assert.equal((await x.get('',cutoff,{},null)).status,401);
  assert.equal((await x.get('',cutoff,{method:'POST'})).status,405);
  assert.equal((await x.get('',cutoff,{headers:{cookie:'__Host-mmd_liff_session=a; __Host-mmd_liff_session=b'}})).status,403);
  assert.equal(x.requests.length,0);assert.equal(x.wallets(),0);
});
test('customer bundle has no receipt fixtures, mock requests, demo bookings, test coupon or QA booking script',()=>{
  assert.equal(Object.hasOwn(skin,'qa-booking.js'),false);
  assert.equal(files.has('qa-booking.js'),false);
  for(const [name,bytes] of files) if(name.endsWith('.js')||name.endsWith('.html')){
    const text=bytes.toString();
    if(name.endsWith('.js')) new Script(text,{filename:name});
    const bad=text.match(/qaHistories|qa-1plus1-v1|QA-CB-|CB_QA_|QA_PREMIUM90_DB|QA_STORAGE|mmd-design-mock|mock-persistence|const fixture=|ATELIER 0[23]|DEMO-|พร้อมใช้ · ตัวอย่าง|บัญชีทดสอบ|\/booking-test\/api\//);
    assert.equal(bad?.[0],undefined,name+' includes '+bad?.[0]);
  }
  const entry=readFileSync(new URL('../member-pages-worker/src/model-console-live-entrypoint.js',import.meta.url),'utf8');
  assert.ok(entry.indexOf('return handleVFinalCoupons(')>0 && entry.indexOf('return handleVFinalCoupons(')<entry.indexOf('return withReferenceWorker('));
});

test('rollback uses the serving origin even alongside NEXT_LV, rejecting drift, partial bindings and traffic splits',async()=>{
  const version='10000000-0000-4000-9000-000000000001', other=version.replace(/1$/,'2');
  const origin='my-mmd-vfinal-preview-'+release.slice(0,16);
  const bindings=[{name:'MY_MMD_VFINAL_PREVIEW_ORIGIN',service:origin},
    {name:'MY_MMD_VFINAL_PREVIEW_RELEASE',text:release},
    {name:'MY_MMD_NEXT_LV_ORIGIN',service:'old-origin'},
    {name:'MEMBER_PAGES_WORKER',service:'member-pages-worker'},
    {name:'MY_MMD_PRODUCTION_NEXT_LV_ENABLED',text:'true'}];
  const get=async(worker,part)=>part==='deployments'
    ?{deployments:[{versions:[{version_id:worker===origin?other:version,percentage:100}]}]}
    :{resources:{bindings}};
  const snapshot=await rollbackSnapshot(version,get);
  assert.equal(snapshot.origin,origin);assert.equal(snapshot.originVersion,other);
  assert.equal(snapshot.memberPagesVersion,version);
  await assert.rejects(rollbackSnapshot(other,get));
  for(const key of ['MY_MMD_VFINAL_PREVIEW_ORIGIN','MY_MMD_VFINAL_PREVIEW_RELEASE']){
    await assert.rejects(rollbackSnapshot(version,async(w,p)=>p==='deployments'?get(w,p):
      {resources:{bindings:bindings.filter(x=>x.name!==key)}}));
  }
  await assert.rejects(rollbackSnapshot(version,async()=>({deployments:[{versions:[{},{}]}]})));
  let n=0;
  await assert.rejects(rollbackSnapshot(version,async(w,p)=>w===origin&&++n===2?
    {deployments:[{versions:[{version_id:version,percentage:100}]}]}:get(w,p)));
});

