import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {composeCarePreview} from './compose-care-preview.mjs';
import assert from 'node:assert/strict';
const ui='liff2027-rc22-qa.mjs',api='isolated-qa-staging-worker/renewal-auto.mjs';
// Run from the directory of the exact e0218cbb isolated QA module export.
const mod=composeCarePreview({'payment-evidence.mjs':readFileSync('payment-evidence.mjs','utf8'),[ui]:readFileSync(ui,'utf8'),[api]:readFileSync(api,'utf8')});
const imp=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
const {withPaymentEvidence}=await imp(mod['payment-evidence.mjs']);
const {handleRc22Qa}=await imp(mod[ui]);
const {autoRenewal}=await imp(mod[api].replace('env.QA_LINE_SUBJECT,Date.now()', 'env.QA_LINE_SUBJECT,Date.parse("2026-12-28T00:00:00Z")').replace(/^import .*$/gm,''));
const env={QA_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',MY_MMD_QA_MEMBER_SESSION:'true',QA_LINE_SUBJECT:'a',QA_STANDARD_READER:{readRenewalView:async s=>s==='a'?{state:'not_linked'}:{tier:'Premium',state:'expired',expiresAt:null,reviewRequired:true}}};
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
for(const direct of [true,false]){
const html=await handleRc22Qa(new Request(origin+'/member/liff?intent=renew&view=renew22'+(direct?'&qa_care=1':'')),env).text();
const scripts=[...html.matchAll(/<script nonce="[^"]+">([^]*?)<\/script>/g)].map(m=>m[1]);
class E{
  children=[];dataset={};classList={toggle(){}};
  append(c){this.children.push(c)}
  replaceChildren(){this.children=[]}
  all(){return [this,...this.children.flatMap(c=>c.all())]}
}
for(const owner of ['a','b'])for(const mismatch of [false,true]){
  let logs=[],tasks=[],token=owner, calls=[],events=[],els={};
  const location=new URL(origin+'/member/liff?intent=renew&view=renew22');
  const document={querySelector:q=>els[q]??=new E(),createElement:()=>new E(),addEventListener:(t,f)=>events.push(f)};
  const ctx={location,document,URL,Response,AbortController,setTimeout,clearTimeout,console,MutationObserver:class{observe(){}},
    liff:{init:async()=>{},login(){},getIDToken:()=>token,isLoggedIn:()=>true,isInClient:()=>true},
    fetch:async(url,opts)=>{
      calls.push(url);
      if(url==='/member/api/liff/start')return Response.json({ok:true});
      assert.equal(url,'/qa/renewal/current');
      const request=new Request(origin+url,{...opts,headers:{...opts.headers,origin}});
      const wrapped=withPaymentEvidence({fetch:r=>autoRenewal(r,env,{
        readSmallBody:r=>r.text(),verifyLineToken:async subject=>({subject}),
        stageAccess:async()=>({subject:owner,premiumSubject:'b',standard:owner==='a'?true:undefined,privateMember:true,status:200,accountKey:'key',qaDirectoryRecord:'row'})
      })},async()=>({subject:owner,accountKey:'key'}));
      return wrapped.fetch(request,{...env,QA_PAYMENT_EVIDENCE_ENABLED:'true',
        QA_STORAGE:{put:async(k,v)=>{logs.push(JSON.parse(v));return true}}},
        {waitUntil:p=>tasks.push(p)});
    }};
  ctx.window=ctx;vm.createContext(ctx);
  for(const s of scripts)vm.runInContext(s,ctx);
  for(const f of events)f();
  const flush=()=>new Promise(ok=>setTimeout(ok,45));
  await flush();
  const all=()=>els['#signup-plans'].all();
  const click=async label=>{const b=all().find(x=>x.textContent?.startsWith(label));assert.ok(b,JSON.stringify(all().map(x=>x.textContent)));b.onclick();await flush()};
  if(!direct)await click('จำลอง CARE BACK');
  if(mismatch)token=owner==='a'?'b':'a';
  await click('ไปหน้าชำระเงินจำลอง');
  const lines=all().map(x=>x.textContent).join(' ');
  assert.equal(els.main.dataset.step,mismatch?21:10);
  assert.equal(calls.length,direct?3:4);
  await Promise.all(tasks);
  const care=logs.filter(e=>e.check.startsWith('care-'));
  assert.equal(care.length,2);
  assert.equal(care[0].reason,'care_mock_quote');
  assert.equal(care[0].outcome,'observed');
  assert.equal(care[1].check,owner==='a'?'care-standard':'care-premium');
  if(mismatch)assert.notEqual(care[1].outcome,'pass');
  if(!mismatch){
    assert.equal(care[1].outcome,'pass');
    assert.equal(care[1].reason,'care_mock_checkout');
    assert.match(lines,owner==='a'?/Standard.*180 วัน.*฿1,000/:/Premium.*1 ปี \+ 90 วัน.*฿2,500/);
    assert.equal(all().filter(x=>x.onclick).length,1);
  }else assert.doesNotMatch(lines,/฿/);
  console.log('pass', direct?'direct':'button',owner,mismatch?'mismatch':'checkout');
}
}

const sample={ok:true,simulation:true,payment_available:false,production_write:false,
  scenario:'eligible_unused',tier:'Standard',amount:1000,threshold:10000,extraYears:0,days:180};
for(const [change,subject,step] of [
  [{amount:1199},'a'],[{threshold:0},'a'],[{days:90},'a'],[{extraYears:1},'a'],
  [{payment_available:true},'a'],[{production_write:true},'a'],[{simulation:false},'a'],
  [{ref:'unexpected'},'a'],[{},'b'],[{},null],[{},'a','other'],[{},'a','ordinary']
]){
  let event,task;
  const mock=withPaymentEvidence({fetch:async()=>Response.json({...sample,...change})},
    async()=>({subject,accountKey:'key'}));
  const req=new Request(origin+'/qa/renewal/current',{method:'POST',headers:{
    'X-Kenji-View':step==='ordinary'?'rc22-renew':'rc22-care-preview','X-Kenji-Step':step||'checkout'}});
  await mock.fetch(req,{...env,QA_PAYMENT_EVIDENCE_ENABLED:'true',
    QA_STORAGE:{put:async(k,v)=>{event=JSON.parse(v);return true}}},{waitUntil:p=>task=p});
  await task;
  assert.ok(['blocked','fail'].includes(event.outcome));
  if(step==='ordinary')assert.equal(event.check,'renewal-read');
}
console.log('12 malformed, mismatched or unsafe cases rejected');
