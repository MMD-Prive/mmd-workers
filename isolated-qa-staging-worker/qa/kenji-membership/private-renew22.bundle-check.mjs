import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {posix} from 'node:path';
import {compose} from './compose-private-renew22.mjs';

// node --experimental-vm-modules private-renew22.bundle-check.mjs <local QA module export>
const base = JSON.parse(readFileSync(process.argv[2]));
const files = compose(base);
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const target='/member/liff?intent=renew&view=renew22';
const A='U'+'a'.repeat(32), C='U'+'c'.repeat(32);
const clients={[A]:'qa-private-line-second-fixture',[C]:'qa-private-line-fixture'};
const review={tier:'Premium',state:'expired',expiresAt:null,reviewRequired:true};
const cookie='__Host-mmd-qa='+crypto.randomUUID();
const unexpected=[];
const ctx=vm.createContext({URL,URLSearchParams,Request,Response,Headers,TextEncoder,TextDecoder,
  crypto,AbortSignal,AbortController,atob,btoa,setTimeout,clearTimeout,structuredClone,
  fetch:async(input,init)=>{
    const u=new URL(input.url??input);
    if(u.origin!=='https://api.airtable.com'||!u.pathname.endsWith('/tblRxTSGFu6QZsZge')||
        (init?.method??input.method??'GET')!=='GET') {
      unexpected.push(u.pathname); throw Error('blocked');
    }
    const rows=u.searchParams.get('filterByFormula').includes(clients[A])?
      [[clients[A],'Private']]:[[clients[C],'Curated'],['qa-private-flush-standard-fixture','Private']];
    return Response.json({records:rows.map(([id,Home])=>({fields:{'QA Client':id,Home,Active:true}}))});
  }});
const modules=new Map();
function get(name){
  if (!modules.has(name)){
    assert.ok(Object.hasOwn(files,name),name);
    modules.set(name,new vm.SourceTextModule(files[name],{context:ctx,identifier:name}));
  }
  return modules.get(name);
}
async function load(name){
  const mod=get(name);
  if(mod.status==='unlinked')await mod.link((path,ref)=>get(posix.join(posix.dirname(ref.identifier),path)));
  await mod.evaluate();
  return mod.namespace;
}
const {kenjiCtaQa}=await load('kenji-cta-qa.mjs');
const {stageAccess}=await load('staging-access.mjs');
const {autoRenewal}=await load('isolated-qa-staging-worker/renewal-auto.mjs');
// Expose the pinned #3800 classifier in the mock only, not in the composed Worker.
const proof=new vm.SourceTextModule(files['payment-evidence.mjs']+'\nexport {resultFor as classify};',{context:ctx});
await proof.link(()=>assert.fail('unexpected proof dependency'));
await proof.evaluate();
const classify=(data,account)=>proof.namespace.classify('renewal-read',200,data,account);
function fixture(subject=A,member=review,owner=subject){
  const expiresAt=Date.now()+60000;
  const calls=[];
  const env={QA_ENABLED:'true',PRIVATE_HANDOFF_QA:'true',QA_LINE_SUBJECT:C,
    PRIVATE_QA_CLIENT_BY_SUBJECT:clients,MY_MMD_QA_MEMBER_SESSION:'true',
    QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',
    QA_STORAGE:{get:async key=>key.startsWith('session/')?{text:async()=>String(expiresAt)}:
      {json:async()=>({id:clients[owner],expiresAt,subjectDigest:createHash('sha256').update(subject).digest('hex')})}},
    QA_STANDARD_READER:{readRenewalView:async (...args)=>{calls.push(args);return member;}}};
  const open=(suffix='')=>kenjiCtaQa(new Request(origin+'/qa/kenji-cta/renewal'+suffix,{headers:{cookie}}),env,{},{
    fetch:async req=>{assert.equal(new URL(req.url).pathname,'/qa/member');
      return Response.json({fixture:true,member:'MMD-STAGING-CURRENT-01'});}
  });
  return {env,calls,open};
}
test('only Kenji changes; pin drift refused',()=>{
  assert.deepEqual(Object.keys(files).filter(k=>files[k]!==base[k]),['kenji-cta-qa.mjs']);
  assert.throws(()=>compose(files),/drift/);
  for(const name of ['payment-evidence.mjs','liff2027-rc22-qa.mjs'])
    assert.throws(()=>compose({...base,[name]:base[name]+' '}),/drift/);
  // v426 requires the exact whole bundle, not only its five dependencies.
  if (Object.hasOwn(base,'kenji3919-qa.mjs'))
    assert.throws(()=>compose({...base,'kenji3919-qa.mjs':base['kenji3919-qa.mjs']+' '}),/drift/);
});
test('Hiright QA-A: expired, review only; exercise RC22 reader, adapter and client',async()=>{
  const {env,calls,open}=fixture();
  const res=await open();
  assert.equal(res.status,303);
  assert.equal(res.headers.get('location'),target);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const rc=files['liff2027-rc22-qa.mjs'];
  const script=name=>JSON.parse(rc.split('\n').find(l=>l.startsWith('const '+name+' = ')).slice(name.length+9,-1));
  let notify, step, message;
  const actions=[], requests=[];
  const CONFIG={mode:'renew',renewalOfferEndpoint:'/member/api/liff/renewal/offer'};
  const window={__SIGNUP22__:CONFIG,liff:{getIDToken:()=> 'mock-A'},fetch:async(path,init)=>{
    requests.push(path);
    assert.equal(path,'/qa/renewal/current');
    const req=new Request(origin+path,{...init,headers:{...init.headers,origin,cookie}});
    const response=await autoRenewal(req,env,{stageAccess,verifyLineToken:async t=>({subject:t==='mock-A'?A:C}),readSmallBody:r=>r.text()});
    const data=await response.clone().json();
    assert.equal(data.payment_available,false);
    assert.equal(data.offer,null);
    assert.equal(data.reviewRequired,true);
    assert.equal(classify(data,'secondary').reason,'no_offer');
    assert.equal(classify(data,'primary').reason,'authorization');
    return response;
  }};
  const status={};
  const document={addEventListener(){},querySelector:s=>s==='main'?{dataset:{step}}:
    s==='#signup-status'?status:{querySelector:()=>null}};
  vm.runInNewContext(script('ADAPTER'),{document,window,URL,Response,location:new URL(origin+target),
    MutationObserver:class{constructor(cb){notify=cb}observe(){}}});
  const client=script('CLIENT');
  const renewal=client.slice(client.indexOf('async function renewal()'),client.indexOf('async function myStatus()'));
  await vm.runInNewContext(renewal+'\nrenewal()', {CONFIG,privateLevels:['premium','standard'],
    getJson:async path=>{const r=await window.fetch(path);return {ok:r.ok,status:r.status,body:await r.json()};},
    home:()=>assert.fail('unexpected navigation'),
    page:(n,msg)=>{step=String(n);message=msg;},action:label=>actions.push(label)});
  notify();
  assert.match(message,/ตรวจสอบก่อน/);
  assert.equal(status.textContent,'Premium — หมดอายุ · รอตรวจสอบยอดต่ออายุ');
  assert.deepEqual(actions,['ดู MY STATUS','กลับหน้าหลัก']);
  assert.deepEqual(requests,['/qa/renewal/current']);
  assert.deepEqual(calls,[[A,A],[A,A]]);
});
test('Standard QA-C retains original menu',async()=>{
  const {calls,open}=fixture(C);
  const r=await open();
  assert.equal(r.status,200);
  assert.match(await r.text(),/renew-active/);
  assert.equal(calls.length,0);
});
test('cross-account, query overrides, failed reader and missing proof stay closed',async()=>{
  assert.equal((await fixture(A,review,C).open()).status,403);
  assert.equal((await fixture().open('?tier=Premium')).status,403);
  const bad=fixture();bad.env.QA_STANDARD_READER=null;
  assert.equal((await bad.open()).status,503);
  for(const member of [null,{...review,tier:'Standard'},{...review,simulated:true},
    {...review,reviewRequired:false},{...review,payment_available:true},
    {...review,offer:{amount_thb:2500}}]){
    assert.equal((await fixture(A,member).open()).status,403);
  }
});
test('unlinked and mixed records never enter renew22',async()=>{
  for(const member of [{state:'not_linked'},{...review,route:'standard-qa'},
    {...review,example:1000},{...review,payment_available:'true'}]){
    assert.equal((await fixture(A,member).open()).status,403);
  }
});
test('renew22 rechecks LINE after redirect and rejects a switched account',async()=>{
  const {env,open,calls}=fixture();
  assert.equal((await open()).status,303);
  const req=new Request(origin+'/qa/renewal/current',{method:'POST',
    headers:{origin,cookie,'content-type':'application/json','X-Kenji-View':'rc22'},
    body:JSON.stringify({id_token:'mock-C'})});
  const response=await autoRenewal(req,env,{stageAccess,verifyLineToken:async()=>({subject:C}),readSmallBody:r=>r.text()});
  assert.equal(response.status,403);
  assert.deepEqual(calls,[[A,A]]);
});
test('verified dated Premium also enters renew22',async()=>{
  const r=await fixture(A,{tier:'Premium',state:'active',expiresAt:'2027-07-01'}).open();
  assert.equal(r.headers.get('location'),target);
});
test.after(()=>assert.deepEqual(unexpected,[]));
