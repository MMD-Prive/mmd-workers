import test from 'node:test';
import assert from 'node:assert/strict';
import {handleKenjiSignupQa,makeKenjiSignupCheckout} from './signup-handoff.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
const records=new Map(),storage={async put(key,value,opts){
 assert.equal(opts.onlyIf.etagDoesNotMatch,'*');
 if(records.has(key))return null;
 records.set(key,JSON.parse(value));return true;
}};
const owner=async req=>({accountKey:req.headers.get('x-test-owner'),subject:req.headers.get('x-test-owner'),storage});
const deps={verifiedHomeAccount:owner,verifyLineToken:async id=>({subject:id}),readSmallBody:req=>req.text(),
 checkout:makeKenjiSignupCheckout({receiptStoreForAccount:owner,temporaryCheckout:()=>false,
 readReceipt:async(a,t)=>{const key='kenji-cta/checkout/v2/'+a.accountKey+'/'+t+'.json';return {key,record:records.get(key)}}})};
const run=(path,opt)=>handleKenjiSignupQa(new Request(origin+path,opt),env,deps);
const start=(id,extra={})=>run('/qa/kenji-membership/signup/start',{method:'POST',headers:{origin,'x-test-owner':id,'Content-Type':'application/json'},body:JSON.stringify({id_token:id,world:'public',package_code:'mmd_member',...extra})});
test('public CTA and nested LIFF carry the same world',async()=>{
 const r=await run('/qa/kenji-cta/public-new');assert.match(r.headers.get('location'),/world=public/);
 const u='/member/liff?liff.state='+encodeURIComponent('/?intent=signup&world=public');
 assert.match(await (await run(u)).text(),/data-world="public"/);
 assert.equal((await run(u+'&world=private')).status,400);
 new Function(await (await run('/qa/kenji-membership/signup/client.js?v=22')).text());
});
test('no caller price, cross-world plan or mismatched identity',async()=>{
 assert.equal((await start('a',{amount:5000})).status,400);
 assert.equal((await start('a',{package_code:'standard'})).status,400);
 assert.equal((await start('a',{id_token:'b'})).status,403);
});
test('concurrent public checkouts and repeat visits reuse only the owner ref',async()=>{
 const [a,b,c]=await Promise.all(['a','a','b'].map(async id=>(await (await start(id)).json()).receipt));
 assert.equal(a.amount_thb,690);assert.equal(a.ref,b.ref);assert.notEqual(a.ref,c.ref);
 assert.equal((await (await start('a')).json()).receipt.ref,a.ref);assert.equal(records.size,2);
});
test('old public fixture is never displayed or replaced',async()=>{
 const key='kenji-cta/checkout/v2/c/mmd_member.json';
 records.set(key,{packageCode:'mmd_member',ref:'QA-'+crypto.randomUUID(),offer:{amountThb:5000,totalYears:1,bonusDays:0}});
 const r=await start('c');assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/5000/);assert.equal(records.get(key).offer.amountThb,5000);
});
import vm from 'node:vm';
test('2027 mobile flow verifies before checkout and reopens public without a second POST',async()=>{
 class El{
  children=[];dataset={world:'public'};
  append(n){this.children.push(n)}
  replaceChildren(){this.children=[]}
  setAttribute(){}
  querySelectorAll(){return this.children}
 }
 const els={},get=k=>els[k]??=new El(),cache=new Map(),calls=[];
 const js=await (await run('/qa/kenji-membership/signup/client.js?v=22')).text();
 const sessionStorage={setItem:(k,v)=>cache.set(k,v),getItem:k=>cache.get(k),removeItem:k=>cache.delete(k)};
 const fetch=(path,opt)=>{
   calls.push(path);
   if(path==='/member/api/liff/start')return Response.json({ok:true});
   return run(path,{...opt,headers:{...opt.headers,origin,'x-test-owner':'mobile'}});
 };
 const click=async label=>{get('#signup-plans').children.find(n=>n.textContent===label).onclick();await new Promise(r=>setImmediate(r))};
 for(const repeat of [false,true]){
   vm.runInNewContext(js,{URL,sessionStorage,fetch,location:{origin,href:origin},document:{querySelector:get,createElement:()=>new El()},liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'mobile'}});
   assert.equal(get('main').dataset.step,2);
   await click('ยืนยัน LINE ก่อนสมัคร');
   assert.equal(get('main').dataset.step,5);
   await click('ตรวจสอบรายการ');
   await click(repeat?'เปิดรายการ QA เดิม':'สร้างรายการ Checkout QA');
   assert.equal(get('main').dataset.step,11);
 }
 assert.equal(calls.filter(p=>p.endsWith('/signup/start')).length,1);
});
