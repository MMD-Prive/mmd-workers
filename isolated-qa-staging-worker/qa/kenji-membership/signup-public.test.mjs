import test from 'node:test';
import assert from 'node:assert/strict';
import {handleKenjiSignupQa,makeKenjiSignupCheckout} from './signup-handoff.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
const records=new Map(),storage={async head(){return null},async put(key,value,opts){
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

async function privateMobile({stale=false,wrongOwner=false,expired=false}={}){
 const ref='QA-'+crypto.randomUUID();
 const url='/qa/kenji-cta/private-new/checkout/premium?ref='+ref+'&view=receipt';
 const plan={package_code:'premium',amount_thb:2999,total_years:2,bonus_days:0,review_required:stale,ref:expired?null:ref,
 existing_receipt:expired?null:{ref,amount_thb:2499,total:'เดิม 1 ปี',bonus:'สิทธิ์เดิม',view_url:url}};
 const calls=[],cache=new Map();
 class Element{
  children=[]; dataset={world:'private'};
  append(n){this.children.push(n)}
  replaceChildren(){this.children=[]}
  setAttribute(){}
  querySelectorAll(k){return this.children.filter(el=>k==='.planrow'?el.className==='planrow':el.tag===k)}
  text(){return [this.textContent,...this.children.map(el=>el.text())].join(' ')}
 }
 const js=await (await run('/qa/kenji-membership/signup/client.js?v=22')).text();
 const els={},get=k=>els[k]??=new Element();
 const fetch=async(path,opt)=>{
  calls.push([path,opt.method]);
  if(path===url)return wrongOwner?new Response('',{status:404}):new Response('<code>'+ref+'</code>');
  if(path==='/member/api/liff/start')return Response.json({ok:true});
  if(path.endsWith('/quote'))return Response.json({ok:true,simulation:true,production_write:false,plans:[plan]});
  if(path.endsWith('/signup/start')&&expired)return Response.json({stage:'QA_TOKEN_EXPIRED'},{status:403});
  throw Error('unexpected call');
 };
 const turn=()=>new Promise(r=>setImmediate(r));
 const boot=async()=>{
  vm.runInNewContext(js,{URL,fetch,sessionStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},
   location:{origin,href:origin},document:{querySelector:get,createElement:tag=>Object.assign(new Element(),{tag})},
   liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'qa'}});
  await turn();
 };
 const text=()=>get('#signup-plans').text();
 const click=async label=>{get('#signup-plans').children.find(el=>el.text().includes(label)).onclick();await turn()};
 await boot();await click('Premium');await click('ยืนยัน LINE ก่อนสมัคร');
 return {text,click,ref,url,calls,boot,step:()=>get('main').dataset.step};
}
for(const wrongOwner of [false,true])test('private historical quote shows saved terms and checks read-only receipt, wrongOwner='+wrongOwner,async()=>{
 const p=await privateMobile({stale:true,wrongOwner});
 assert.match(p.text(),/เดิม 1 ปี/);assert.match(p.text(),/2,499/);assert.doesNotMatch(p.text(),/2,999/);
 await p.click('ตรวจสอบรายการ');assert.doesNotMatch(p.text(),/สร้างรายการ Checkout QA/);
 await p.click('เปิดรายการ QA เดิม');
 assert.deepEqual(p.calls.at(-1),[p.url,'GET']);assert.equal(p.step(),wrongOwner?22:10);
 assert.equal(p.text().includes(p.ref),!wrongOwner);assert.doesNotMatch(p.text(),/สร้างรายการ Checkout QA|ดูวิธีชำระ/);
 assert.equal(p.calls.filter(([path])=>path.endsWith('/signup/start')).length,0);
});
test('private expired checkout keeps Premium selection and only requotes after return',async()=>{
 const p=await privateMobile({expired:true});
 await p.click('ตรวจสอบรายการ');await p.click('สร้างรายการ Checkout QA');assert.equal(p.step(),19);
 await p.boot();assert.equal(p.step(),5);assert.match(p.text(),/Premium/);
 assert.equal(p.calls.filter(([path])=>path.endsWith('/signup/start')).length,1);
});
