import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto,createHash} from "node:crypto";
import {handleKenjiSignupQa,makeKenjiSignupCheckout} from "./signup-handoff.mjs";
if(!globalThis.crypto)globalThis.crypto=webcrypto;

// One-pixel synthetic images, no customer or payment information.
const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4v5QBAARLAaUB86kaAAAAAElFTkSuQmCC";
const jpeg="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCtASg0f//Z";
const origin="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const env={QA_ENABLED:"true",MY_MMD_QA_MEMBER_SESSION:"true",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_CHANNEL_ID:"2012247942"};
const amounts={mmd_member:690,standard:1199,premium:2999};
function harness(fault=""){
  const proofs=new Map(),records=new Map(),writes=[];
  const storage={
    async head(k){return proofs.get(k)?.head??null},
    async put(k,bytes,options){
      writes.push(k);
      assert.equal(options.onlyIf.etagDoesNotMatch,"*");
      assert.deepEqual(Buffer.from(options.sha256),createHash("sha256").update(bytes).digest());
      if(fault==="unavailable")throw Error("write failed");
      if(proofs.has(k))return null;
      const head={size:bytes.length,customMetadata:options.customMetadata,httpMetadata:options.httpMetadata};
      proofs.set(k,{bytes,head});
      if(fault==="lost_response")throw Error("response lost");
      return head;
    }
  };
  const account=request=>{
    const id=request.headers.get("X-Test-Account");
    return ["a","b"].includes(id)?{subject:id,accountKey:"owner-"+id,storage}:null;
  };
  const key=(owner,tier)=>"kenji-cta/checkout/v2/owner-"+owner+"/"+tier+".json";
  const record=(owner,tier)=>records.get(key(owner,tier));
  for(const owner of ["a","b"])for(const [tier,amount] of Object.entries(amounts)){
    records.set(key(owner,tier),{ref:"QA-"+crypto.randomUUID(),packageCode:tier,
      offer:{amountThb:amount,totalYears:tier==="premium"?2:1,bonusDays:tier==="standard"?180:0}});
  }
  const deps={
    verifyLineToken:async id=>id==="expired"?{reason:"token_expired"}:{subject:id},
    verifiedHomeAccount:account,
    readSmallBody:async(req,max)=>{const text=await req.text();return text.length<=max?text:null},
    checkout:makeKenjiSignupCheckout({
      receiptStoreForAccount:account,
      readReceipt:async (a,t)=>({key:key(a.subject,t),record:record(a.subject,t)}),
      currentSignupOffer:t=>({fixture:true,package_code:t,amount_thb:amounts[t],total_years:t==="premium"?2:1,bonus_days:t==="standard"?180:0}),
      temporaryCheckout:r=>r?.temporary===true,
      privateCheckoutResponse(){throw Error("proof must not create a private checkout")}
    })
  };
  const post=(route,tier,owner="a",extra={},headers={},settings=env)=>{
    const data={id_token:owner,...(tier==="mmd_member"?{world:"public"}:{}),
      ...(route==="quote"?{}:{package_code:tier}),
      ...(route==="proof"?{ref:record(owner,tier)?.ref,image_base64:png}:{}),...extra};
    return handleKenjiSignupQa(new Request(origin+"/qa/kenji-membership/signup/"+route,{
      method:"POST",headers:{Origin:origin,"X-Test-Account":owner,"Content-Type":"application/json",...headers},
      body:JSON.stringify(data)
    }),settings,deps);
  };
  return {proofs,records,writes,key,record,post};
}

test("proof stores actual QA image bytes once, restores each pending owner and tier without changing checkout",async()=>{
  const {proofs,records,writes,record,post}=harness();
  const original=JSON.stringify([...records]);
  for(const owner of ["a","b"])for(const tier of Object.keys(amounts)){
    const ref=record(owner,tier).ref,src=tier==="premium"?jpeg:png;
    const before=await (await post("quote",tier,owner)).json();
    assert.ok(!before.plans.find(row=>row.package_code===tier).proof_pending);
    const result=await (await post("proof",tier,owner,{image_base64:src})).json();
    assert.deepEqual(result,{ok:true,simulation:true,production_write:false,proof_pending:true,ref});
    const stored=proofs.get("kenji-membership/proof/v1/owner-"+owner+"/"+tier+"/"+ref);
    assert.equal(stored.head.httpMetadata.contentType,src===png?"image/png":"image/jpeg");
    assert.equal(stored.head.customMetadata.state,"pending_review");
    assert.deepEqual(Buffer.from(stored.bytes),Buffer.from(src,"base64"));
    const quote=await (await post("quote",tier,owner)).json();
    assert.equal(quote.plans.find(row=>row.package_code===tier).proof_pending,true);
    const retry=await (await post("start",tier,owner)).json();
    assert.equal(retry.receipt.ref,ref);assert.equal(retry.receipt.proof_pending,true);
  }
  assert.equal(JSON.stringify([...records]),original);assert.equal(proofs.size,6);assert.equal(writes.length,6);
});
test("concurrent proof submission and subsequent replay cannot overwrite the first receipt",async()=>{
  const {post,proofs,writes}=harness();
  const attempts=await Promise.all([png,jpeg].map(image_base64=>post("proof","standard","a",{image_base64})));
  assert.deepEqual(attempts.map(r=>r.status),[200,200]);assert.equal(proofs.size,1);
  const saved=[...proofs.values()][0],n=writes.length;
  assert.equal((await post("proof","standard","a",{image_base64:jpeg})).status,200);
  assert.equal([...proofs.values()][0],saved);assert.equal(writes.length,n);
});
test("wrong account, ref, plan, caller amount, LINE, Origin and non-QA config fail before proof storage",async()=>{
  const {post,record,writes}=harness();
  const standard=(extra,headers,settings)=>post("proof","standard","a",extra,headers,settings);
  for(const extra of [{ref:record("b","standard").ref},{ref:record("a","premium").ref},{id_token:"b"},{id_token:"expired"},
    {world:"public"},{amount:1},{ref:"no-ref"},{package_code:"blackcard"}]){
    assert.ok((await standard(extra)).status>=400);
  }
  assert.equal((await standard({},{Origin:"https://example.invalid"})).status,403);
  assert.equal((await standard({},{"X-Test-Account":"none"})).status,403);
  assert.equal((await standard({},{},{...env,QA_ENABLED:"false"})).status,503);
  assert.equal(writes.length,0);
});
test("no proof for missing, stale, mixed or temporary checkouts",async()=>{
  const {post,record,writes,records,key}=harness();
  for(const tier of ["mmd_member","standard"]){
    const saved=record("a",tier);
    saved.temporary=true;assert.equal((await post("proof",tier)).status,503);
    saved.temporary=false;saved.offer.amountThb=5000;
    assert.ok((await post("proof",tier)).status>=400);
    saved.offer.amountThb=amounts[tier];saved.offer.totalYears=7;
    assert.ok((await post("proof",tier)).status>=400);
    records.delete(key("a",tier));
    assert.equal((await post("proof",tier,"a",{ref:saved.ref})).status,409);
  }
  assert.equal(writes.length,0);
});
test("malformed, truncated, noncanonical, oversized and unsupported images are refused",async()=>{
  const {post,writes}=harness();
  const badCrc=Buffer.from(png,"base64");badCrc[44]^=1;
  for(const image_base64 of [null,"",png+"\n","not base64",png.slice(0,-8),badCrc.toString("base64"),jpeg.slice(0,-8),
    "data:image/png;base64,"+png,Buffer.from("<svg>not a proof</svg>").toString("base64"),
    Buffer.alloc(1024*1024+1).toString("base64"),"x".repeat(1500000)]){
    assert.equal((await post("proof","mmd_member","a",{image_base64})).status,400);
  }
  assert.equal(writes.length,0);
});
test("ambiguous writes require readback, with no automatic retry or false success",async()=>{
  for(const fault of ["lost_response","unavailable"]){
    const {post,writes}=harness(fault);
    assert.equal((await post("proof","standard")).status,fault==="lost_response"?200:503);
    assert.equal(writes.length,1);
  }
});

import vm from 'node:vm';
test('served mobile client submits one synthetic image, returning via LINE restores pending without a retry action', async()=>{
 const {writes,post}=harness();
 const js=await (await handleKenjiSignupQa(new Request(origin+'/qa/kenji-membership/signup/client.js?v=22'),env,{})).text();
 class Element{
  dataset={world:'public'};children=[];
  append(n){this.children.push(n)}
  replaceChildren(){this.children=[]}
  setAttribute(){}
  querySelectorAll(q){return this.children.flatMap(n=>[...(q.split(',').includes(n.tag)?[n]:[]),...n.querySelectorAll(q)])}
 }
 const els={},select=k=>els[k]??=new Element(),plans=select('#signup-plans');
 const tick=()=>new Promise(r=>setImmediate(r));
 const click=async label=>{const b=plans.children.find(n=>n.textContent===label);assert.ok(b&&!b.disabled,label);b.onclick();await tick();for(let i=0;i<200&&select('main').dataset.step===4;i++)await new Promise(r=>setTimeout(r,5))};
 const boot=()=>vm.runInNewContext(js,{URL,location:{origin,href:origin},
   sessionStorage:{getItem(){},setItem(){},removeItem(){}},
   document:{querySelector:select,createElement:tag=>Object.assign(new Element(),{tag})},
   liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'a'},
   FileReader:class {readAsDataURL(){this.result='data:image/png;base64,'+png;this.onload()}},
   fetch:(path,opt)=>path==='/member/api/liff/start'?Response.json({ok:true}):
      post(path.split('/').at(-1),'mmd_member','a',JSON.parse(opt.body))});
 boot();await click('ยืนยัน LINE ก่อนสมัคร');await click('ตรวจสอบรายการ');await click('เปิดรายการ QA เดิม');
 await click('PromptPay QR');await click('แนบภาพทดสอบ QA');
 const img=plans.querySelectorAll('input')[0];img.files=[{type:'image/png',size:70}];img.onchange();
 await click('ส่งภาพเข้า QA');
 for(let i=0;i<200&&select('main').dataset.step===16;i++)await new Promise(r=>setTimeout(r,5));
 assert.equal(select('main').dataset.step,17);
 boot();await click('ยืนยัน LINE ก่อนสมัคร');
 assert.equal(select('main').dataset.step,17);assert.equal(writes.length,1);
 assert.equal(plans.querySelectorAll('input').length,0);
 assert.deepEqual(plans.querySelectorAll('button').map(b=>b.textContent),['กลับไปเลือกแพ็กเกจ']);
});

test('trial endpoints never create or attach to regular, unrelated historical or public receipts',async()=>{
 const {post,record,writes}=harness();
 for(const tier of ['standard','premium']){
  assert.equal((await post('trial/start',tier)).status,409);
  const r=record('a',tier);
  r.offer={amountThb:amounts[tier],total:'legacy'};
  assert.equal((await post('trial/start',tier)).status,409);
  assert.equal((await post('trial/proof',tier,'a',{ref:r.ref,image_base64:png})).status,409);
  assert.equal((await post('start',tier)).status,409);
 }
 assert.equal((await post('trial/start','mmd_member')).status,400);
 assert.equal(writes.length,0);
});
