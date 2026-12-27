import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {composeGateway,renewalKind,renewalEvidence} from './compose-renewal-route.mjs';

const route={ok:true,simulation:true,route:'standard-qa'};
const unlinked={ok:true,state:'not_linked'};
const review={ok:true,simulation:true,tier:'Premium',state:'expired',expiresAt:null,
  reviewRequired:true,offer:null,payment_available:false};
const ready={ok:true,simulation:true,tier:'Premium',state:'active',expiresAt:'2027-01-01',
  offer:{amount_thb:2500,membership_years:2,renewal_starts_at:'2027-01-01T00:00:00.000Z'}};
const event=(m,account='secondary')=>renewalEvidence({account},m);
test('primary route is observation only',()=>assert.equal(event(route,'primary').outcome,'observed'));
test('wrong lane or missing account cannot pass',()=>{
  for(const [m,a] of [[route,'secondary'],[ready,'primary'],[ready,'unknown']])
    assert.equal(event(m,a).reason,'authorization');
});
test('no matching record',()=>assert.equal(event(unlinked).reason,'not_linked'));
test('undated expiry stays blocked',()=>assert.equal(event(review).reason,'no_offer'));
test('nested ready offer',()=>assert.equal(event(ready).reason,'renewal_ready'));
test('null offer',()=>assert.equal(event({...ready,offer:null}).reason,'no_offer'));
test('legacy example',()=>assert.equal(event({ok:true,simulation:true,tier:'Standard',
  expiresAt:ready.expiresAt,example:1000},'primary').outcome,'pass'));
test('reject malformed or mixed payloads',()=>{
  for(const m of [{...route,tier:'Premium'},{...ready,example:100},{...review,offer:ready.offer},
    {...ready,expiresAt:'2026-02-30'},{...ready,payment_available:true},{...ready,simulation:false},
    ...[{amount_thb:0},{membership_years:0},{renewal_starts_at:'bad'}].map(x=>({...ready,offer:{...ready.offer,...x}}))])
    assert.equal(renewalKind(m),'invalid');
});

const root=process.env.KENJI_QA_MODULES;
if(root){
  const page='liff2027-rc22-qa.mjs', proof='payment-evidence.mjs', api='isolated-qa-staging-worker/renewal-auto.mjs';
  const modules=Object.fromEntries([page,proof,api].map(n=>[n,readFileSync(join(root,n),'utf8')]));
  const patch=composeGateway(modules);
  const load=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
  const {resultFor}=await load(patch[proof]+'\nexport {resultFor};');
  const {autoRenewal}=await load(modules[api].replace(/^import .*$/m,'const resolveCanonicalRenewalOffer=()=>null;'));
  const adapter=JSON.parse(patch[page].split('\n').find(l=>l.startsWith('const ADAPTER = ')).slice(16,-1));
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  async function gateway(subject,session){
    const r=new Request(origin+'/qa/renewal/current',{method:'POST',headers:{origin,
      'content-type':'application/json','X-Kenji-View':'rc22'},body:JSON.stringify({id_token:'fixture'})});
    return autoRenewal(r,{QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',
      QA_LINE_CHANNEL_ID:'2012247942',QA_STANDARD_READER:{readRenewalView:async()=>review}},
      {readSmallBody:r=>r.text(),verifyLineToken:async()=>({subject}),stageAccess:async()=>({
        status:200,privateMember:true,subject:session,premiumSubject:'b',standard:session==='a'})});
  }
  async function view(m,mode='renew',plan){
    let calls=0;
    const window={__SIGNUP22__:{mode,renewalOfferEndpoint:'/renew',membershipEndpoint:'/status',qa:{quote:'/quote'}},
      liff:{getIDToken:()=>'fixture',init:async()=>{},isLoggedIn:()=>true},
      fetch:async path=>{
        if(path==='/qa/renewal/current')return Response.json(m);
        calls++;
        return Response.json({ok:true,simulation:true,production_write:false,plans:plan&&calls===1?[plan]:[]});
      }};
    runInNewContext(adapter,{window,document:{addEventListener(){},querySelector(){}},
      MutationObserver:class{observe(){}},URL,Response,location:{origin,href:origin+'/'}});
    const response=await window.fetch(origin+'/'+mode);
    assert.equal(calls,m===route?2:0);
    assert.equal(response.status,200);
    return response.json();
  }
  test('preserve v326 credit observation',()=>{
    const credit=s=>s.slice(s.indexOf('const creditKey='),s.indexOf('async function limitedJson'));
    assert.ok(credit(modules[proof]).includes('observeCreditB'));
    assert.equal(credit(patch[proof]),credit(modules[proof]));
  });
  test('pinned composer refuses drift',()=>assert.throws(()=>composeGateway({...modules,[page]:''})));
  test('LINE and session mismatch rejected both ways',async()=>{
    for(const args of [['a','b'],['b','a']])assert.equal((await gateway(...args)).status,403);
  });
  test('gateway to proof on both lanes',async()=>{
    for(const [id,a,reason] of [['a','primary','qa_route'],['b','secondary','no_offer']]){
      const r=await gateway(id,id);
      assert.equal(resultFor('renewal-read',r.status,await r.json(),a).reason,reason);
    }
  });
  test('public QA quote shape',()=>{
    const p={package_code:'mmd_member',amount_thb:690,total_years:1,bonus_days:0,review_required:false};
    const check=p=>resultFor('signup-quote',200,{ok:true,simulation:true,production_write:false,plans:[p]},'primary');
    assert.equal(check(p).reason,'quote_ready');
    assert.equal(check({...p,amount_thb:1}).reason,'invalid_contract');
  });
  test('unlinked never falls through to quotes',async()=>{
    assert.equal((await view(unlinked)).status,'review_required');
    assert.equal((await view(unlinked,'status')).data.levelVerified,false);
  });
  test('expired Premium has no invented amount or expiry',async()=>{
    assert.equal((await view(review)).amount_thb,undefined);
    assert.equal((await view(review,'status')).data.expiresAt,null);
  });
  test('dated offer remains payment off',async()=>{
    const x=await view(ready);
    assert.equal(x.amount_thb,2500);
    assert.equal(x.payment_available,false);
  });
  test('primary requires a current unambiguous grant and unchanged terms',async()=>{
    const grant={start:'2020-01-01',end:'2099-01-01',count:1};
    const plan={grant,package_code:'standard',amount_thb:1199,total_years:1,review_required:false};
    for(const p of [undefined,{...plan,review_required:true},{...plan,grant:{...grant,count:2}}])
      assert.equal((await view(route,'renew',p)).status,'review_required');
    assert.equal((await view(route,'renew',plan)).status,'ready');
  });
}
