import {test} from "node:test";
import assert from "node:assert/strict";
import {handlePaymentReviewRequest} from "../src/payment-review-runtime.js";

import {fixture,linked} from "./owner-receive-fixture.mjs";
test("owner preview never writes, staff cannot submit, changed amount stops before binding",async()=>{
  const f=fixture();
  assert.equal((await f.call("owner_preview",null,"admin")).error,"owner_required");
  const p=await f.call();assert.equal(p.ok,true,p.error);
  assert.equal(p.summary.amount,4000);
  assert.equal((await f.call("owner_receive",p.summary.snapshot,"admin")).error,"owner_required");
  f.proof.fields.amount_thb=4100;
  assert.equal((await f.call("owner_receive",p.summary.snapshot)).error,"owner_snapshot_changed");
  assert.deepEqual(f.writes,[]);assert.deepEqual(f.payments,[]);
});
test("different client or excess amount cannot settle",async()=>{
  const f=fixture();f.job.fields.Client=["recDifferent"];
  assert.equal((await f.call()).error,"proof_binding_client_mismatch");
  f.job.fields.Client=["recClient"];f.proof.fields.amount_thb=14000;
  assert.equal((await f.call()).ok,false);
  assert.deepEqual(f.writes,[]);assert.deepEqual(f.payments,[]);
});
test("one owner action binds and settles, replay after lost response only reads existing audit",async()=>{
  const f=fixture(),p=await f.call();assert.equal(p.ok,true,p.error);
  const result=await f.call("owner_receive",p.summary.snapshot);
  assert.equal(result.money_truth_changed,true,JSON.stringify(result));
  assert.equal(f.payments[0].session_id,"sess_synthetic");
  assert.equal(f.payments[0].amount_thb,4000);
  assert.deepEqual(f.proof.fields.session,["recSession"]);
  const again=await f.call("owner_receive",p.summary.snapshot);
  assert.equal(again.money_truth_already_changed,true,JSON.stringify(again));
  assert.equal(f.payments.length,1);
});
test('linked web proof uses the existing order without binding again',async()=>{
  const f=linked(),p=await f.call();
  assert.equal(p.ok,true,p.error);
  const result=await f.call('owner_receive',p.summary.snapshot);
  assert.equal(result.money_truth_changed,true,result.error);
  assert.equal(f.payments.length,1);
  assert.ok(!f.writes.includes('Proofs'));
});
test('already paid and mismatched orders stay out of quick approval',async()=>{
  for(const patch of [{'Payment Status':'paid'},{Amount:5000}]){
    const f=linked();Object.assign(f.orders[0].fields,patch);
    assert.equal((await f.call()).ok,false);
    assert.equal(f.payments.length,0);
  }
});
test('simultaneous owner requests in one worker send one settlement',async()=>{
  const f=linked(),p=await f.call();
  const results=await Promise.all([1,2].map(()=>f.call('owner_receive',p.summary.snapshot)));
  assert.equal(results.filter(r=>r.money_truth_changed).length,1);
  assert.equal(f.payments.length,1);
});
test('uncertain payments response does not trigger a second automatic request',async()=>{
  const f=fixture(),p=await f.call();let attempts=0;
  f.env.PAYMENTS_WORKER.fetch=async()=>{attempts++;throw new Error('network_lost')};
  assert.equal((await f.call('owner_receive',p.summary.snapshot)).ok,false);
  assert.equal(attempts,1);
  assert.deepEqual(f.proof.fields.session,['recSession']);
});

test('membership order shows package and settles without a service job',async()=>{
  const f=linked();
  delete f.proof.fields.session;
  Object.assign(f.orders[0].fields,{session_id:"",payment_stage:"membership",package_code:"standard",
    member_email:"fixture@example.invalid", Notes:"source=line_liff;intent=signup;requested_stage=membership;"});
  const membership={ready:true,stops:false,package_code:"standard",last_day:"2028-01-01"};
  f.env.PAYMENTS_WORKER.fetch=async req=>{const body=await req.json();if(body.membership_preview)return Response.json({ok:true,membership});f.payments.push(body);return Response.json({ok:true})};
  const p=await f.call();assert.equal(p.ok,true,p.error);
  assert.equal(p.summary.package_code,"standard");assert.deepEqual(p.summary.membership,membership);
  assert.equal((await f.call("owner_receive",p.summary.snapshot)).error,"membership_last_day_confirmation_required");assert.equal(f.payments.length,0);
  assert.equal((await f.call("owner_receive",p.summary.snapshot,"owner",{membership_last_day:"2028-02-02"})).money_truth_changed,true);
  assert.equal(f.payments[0].membership_last_day,"2028-02-02");
  assert.equal(f.payments[0].payment_stage,"membership");
});

import vm from "node:vm";
import {handleMoneyControlWorkerHome} from "../src/money-control-worker-home.js";
test('proof detail shows amount and destination before one tap, no automatic approval',async()=>{
  const els=new Map(),actions=[];
  class Element {
    constructor(){this.listeners={};this.dataset={};this.value='';this.children=[]}
    addEventListener(k,fn){this.listeners[k]=fn}
    replaceChildren(...c){this.children=c}
    append(...c){this.children.push(...c)}
  }
  const el=k=>{if(!els.has(k))els.set(k,new Element());return els.get(k)};
  const href='https://example.invalid/internal/admin/payments?proof_id=web_test';
  const html=await handleMoneyControlWorkerHome(new Request(href)).text();
  const fetch=async(path,options)=>{
    if(path.includes('/evidence?'))return new Response('fixture',{headers:{'Content-Type':'image/png'}});
    if(path.includes('review-queue'))return Response.json({ok:true,items:[{proof_id:'web_test',status:'pending',
      session_id:'job_test',payment_stage:'deposit',evidence_amount_thb:4000,channel:'web_pay'}]});
    const body=JSON.parse(options.body);actions.push(body.action);
    if(body.action==='owner_preview')return Response.json({ok:true,summary:{customer:'Synthetic',session_id:'job_test',
      amount:4000,stage:'deposit',remaining:13000,snapshot:'a'.repeat(64)}});
    return Response.json({ok:true,proof_id:'web_test',decision:'approve',authority:'payments-worker',money_truth_changed:true});
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    document:{getElementById:el,createElement:()=>new Element()},location:{href,origin:new URL(href).origin},
    URL,URLSearchParams,Date,Set,Option:Element,fetch,addEventListener(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(actions,['owner_preview']);
  assert.match(el('owner-note').textContent,/Synthetic.*job_test/);
  const btn=el('owner-approve');
  assert.match(btn.textContent,/4,000/);
  await Promise.all([btn.listeners.click(),btn.listeners.click()]);
  assert.deepEqual(actions,['owner_preview','owner_receive']);
  assert.match(el('owner-note').textContent,/รับเงินแล้ว/);
});

test('one tap for a membership shows its last day and sends the corrected one',async()=>{
  const els=new Map(),sent=[];
  class Element {
    constructor(){this.listeners={};this.dataset={};this.value='';this.children=[]}
    addEventListener(k,fn){this.listeners[k]=fn}
    replaceChildren(...c){this.children=c}
    append(...c){this.children.push(...c)}
  }
  const el=k=>{if(!els.has(k))els.set(k,new Element());return els.get(k)};
  const href='https://example.invalid/internal/admin/payments?proof_id=web_test';
  const html=await handleMoneyControlWorkerHome(new Request(href)).text();
  const fetch=async(path,options)=>{
    if(path.includes('/evidence?'))return new Response('fixture',{headers:{'Content-Type':'image/png'}});
    if(path.includes('review-queue'))return Response.json({ok:true,items:[{proof_id:'web_test',status:'pending',payment_ref:'pay_m',
      payment_stage:'membership',evidence_amount_thb:1199,channel:'web_pay'}]});
    const body=JSON.parse(options.body);sent.push(body);
    if(body.action==='owner_preview')return Response.json({ok:true,summary:{customer:'Synthetic',payment_ref:'pay_m',amount:1199,stage:'membership',
      remaining:null,snapshot:'a'.repeat(64),membership:{ready:true,stops:false,package_code:'standard',last_day:'2028-06-19'}}});
    return Response.json({ok:true,proof_id:'web_test',decision:'approve',authority:'payments-worker',money_truth_changed:true});
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    document:{getElementById:el,createElement:()=>new Element()},location:{href,origin:new URL(href).origin},
    URL,URLSearchParams,Date,Set,Intl,Option:Element,fetch,addEventListener(){}});
  await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(el('continue-review').href,'/internal/admin/payments?payment_ref=pay_m');
  assert.equal(el('owner-term').hidden,false);assert.equal(el('owner-last-day').value,'2028-06-19');
  el('owner-last-day').value='';el('owner-last-day').listeners.input();assert.equal(el('owner-approve').disabled,true);
  el('owner-last-day').value='2028-12-31';el('owner-last-day').listeners.input();assert.match(el('owner-term-note').textContent,/แก้จาก/);
  await el('owner-approve').listeners.click();
  assert.deepEqual([sent[1].action,sent[1].membership_last_day,sent[1].membership_package_code],['owner_receive','2028-12-31','standard']);
});

test('two independent Worker instances share one receipt for web and LINE',async()=>{
  const other=(await import('../src/payment-review-runtime.js?secondWorker')).handlePaymentReviewRequest;
  for(const make of [linked,fixture]){
    const f=make(),p=await f.call();
    const request=new Request('https://example.invalid/v1/admin/payments/review',{method:'POST',
      body:JSON.stringify({action:'owner_receive',snapshot:p.summary.snapshot,proof_id:f.proof.fields.proof_id,
        selection:make===linked?null:{session_id:f.job.fields.session_id,payment_stage:'deposit'}})});
    const results=await Promise.all([f.call('owner_receive',p.summary.snapshot),
      other(request,f.env,{role:'owner',id:'fixture'}).then(r=>r.json())]);
    assert.equal(results.filter(r=>r.money_truth_changed).length,1);
    assert.equal(f.payments.length,1);
    assert.equal((await f.call()).error,'owner_receipt_reconcile');
  }
});
test('a lost response before audit stays blocked even on a new instance',async()=>{
  const f=linked(),p=await f.call();let attempts=0;
  f.env.PAYMENTS_WORKER.fetch=async()=>{attempts++;throw Error('timeout')};
  await f.call('owner_receive',p.summary.snapshot);
  assert.equal((await f.call('owner_receive',p.summary.snapshot)).error,'owner_receipt_reconcile');
  assert.equal(attempts,1);
});
test('missing shared store cannot fall back to local approval',async()=>{
  const f=linked(),p=await f.call();
  delete f.env.LINE_SLIP_EVIDENCE;
  assert.equal((await f.call('owner_receive',p.summary.snapshot)).error,'owner_receipt_store_unavailable');
  assert.equal(f.payments.length,0);
});

function directionFixture(notes, extra = {}) {
  const f = fixture(), original = f.env.AIRTABLE_HTTP.fetch;
  const get = async (suffix="") => (await handlePaymentReviewRequest(
    new Request("https://example.test/v1/admin/payments/review-queue"+suffix),
    f.env, {id:"owner",role:"owner"})).json();
  f.env.AIRTABLE_HTTP.fetch = async req => {
    if (!decodeURIComponent(new URL(req.url).pathname).endsWith("/Payout Evidence")) return original(req);
    assert.equal(req.method,"GET");
    if (notes === null) return new Response("unavailable",{status:503});
    return Response.json({records:notes.map((note,i)=>({id:"recOut"+i,fields:{
      notes:note, amount:4000, payout_status:"payout_under_review", model_name:"Test model", ...extra,
    }}))});
  };
  return {...f,get};
}

test("payout original, second upload and exact file hash stay out of receipts and cannot be approved",async()=>{
  for(const note of ["Original proof_id: line_synthetic","(second proof line_synthetic);",
    "Evidence SHA256 "+"a".repeat(64)]){
    const f=directionFixture([note]);
    f.proof.fields.note=JSON.stringify({source_type:"group",evidence_sha256:"a".repeat(64)});
    const before=JSON.stringify(f.proof);
    const data=await f.get("?proof_id=line_synthetic&include_context=1");
    assert.equal(data.items.length,0);
    assert.equal(data.separated_proofs[0].direction,"outgoing");
    assert.equal(data.separated_proofs[0].model_name,"Test model");
    assert.ok(!JSON.stringify(data).includes(note));
    assert.equal((await f.call()).error,"outgoing_payout_evidence");
    assert.equal((await f.call("owner_receive","a".repeat(64))).error,"outgoing_payout_evidence");
    const response=await handlePaymentReviewRequest(new Request("https://example.test/v1/admin/payments/review",{
      method:"POST", body:JSON.stringify({decision:"approve",proof_id:"line_synthetic",admin_reason:"manual test",idempotency_key:"fixture-key"}),
    }),f.env,{id:"owner",role:"owner"});
    assert.equal(response.status,409);
    assert.equal((await response.json()).error,"outgoing_payout_evidence");
    const preview=await handlePaymentReviewRequest(new Request("https://example.test/v1/admin/payments/review-queue?view=bind_session&proof_id=line_synthetic&session_id=sess_synthetic&payment_stage=deposit"),f.env,{id:"owner",role:"owner"});
    assert.equal(preview.status,409);
    assert.equal(JSON.stringify(f.proof),before);
    assert.deepEqual([...f.writes,...f.payments],[]);
  }
});

test("same amount and similar identifiers do not classify a customer receipt as payout",async()=>{
  const f=directionFixture(["Original proof_id: line_synthetic_extra"]);
  const result=await f.get();
  assert.equal(result.items.length,1);
  assert.deepEqual(result.separated_proofs,[]);
  assert.equal((await f.call()).ok,true);
});

test("conflicting links, group evidence without direction and unavailable lookups are held, never paid",async()=>{
  const key="Original proof_id: line_synthetic";
  for(const [notes,extra] of [[[],{}],[[key,key],{}],[[key],{amount:3000}],[[key],{payout_status:"cancelled"}],[null,{}]]){
    const f=directionFixture(notes,extra);
    f.proof.fields.note=JSON.stringify({source_type:"group"});
    const result=await f.get();
    assert.equal(result.items.length,0);
    assert.equal(result.separated_proofs[0].direction,notes===null?"unavailable":"review");
    assert.match((await f.call()).error,/payment_direction/);
    assert.deepEqual([...f.writes,...f.payments],[]);
  }
});
