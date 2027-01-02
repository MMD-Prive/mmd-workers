import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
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
  const p=await f.call();assert.equal(p.ok,true,p.error);
  assert.equal(p.summary.package_code,"standard");
  assert.equal((await f.call("owner_receive",p.summary.snapshot)).money_truth_changed,true);
  assert.equal(f.payments[0].payment_stage,"membership");
});


function memberSlip() {
  const f = fixture();
  const line = "Ufixture_member_identity_00000000";
  Object.assign(f.proof.fields,{amount_thb:2999,member:["recMember"],
    note:JSON.stringify({schema:"line_payment_evidence_v4",source_type:"user",source_context:"direct_user_image_without_context",
      source_user_hash:createHash("sha256").update(line).digest("hex")})});
  Object.assign(f.client.fields,{"Contact Email":"fixture@example.invalid",line_user_id:line});
  f.members.push({id:"recMember",fields:{member_id:"fixture_member","Full Name":"Synthetic member",
    "Contact Email":"fixture@example.invalid",Clients:["recClient"],line_id:line}});
  const selection={payment_stage:"membership",member_email:"fixture@example.invalid",package_code:"premium"};
  const preview=()=>f.call("owner_preview",null,"owner",selection);
  const receive=snapshot=>f.call("owner_receive",snapshot,"owner",selection);
  return {...f,selection,preview,receive};
}
test("direct LINE membership review is preview-only, exact identity, package and one settlement",async()=>{
  const f=memberSlip(),p=await f.preview();
  assert.equal(p.ok,true,p.error);
  assert.equal(p.summary.stage,"membership");
  assert.equal(p.summary.package_code,"premium");
  assert.equal(p.summary.member_email,"fixture@example.invalid");
  assert.equal(p.summary.customer,"Synthetic member");
  assert.equal(p.summary.amount,2999);
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.payments,[]);
  const paid=await f.receive(p.summary.snapshot);
  assert.equal(paid.money_truth_changed,true,JSON.stringify(paid));
  assert.equal(f.payments[0].payment_stage,"membership");
  assert.equal(f.payments[0].member_email,"fixture@example.invalid");
  assert.equal(f.payments[0].package_code,"premium");
  assert.equal(f.payments[0].amount_thb,2999);
  assert.ok(!f.payments[0].session_id);
  const again=await f.receive(p.summary.snapshot);
  assert.equal(again.money_truth_already_changed,true,JSON.stringify(again));
  assert.equal(f.payments.length,1);
});
test("membership selection refuses wrong identity, unlinked proof, conflicting job and protected members",async()=>{
  for(const mutate of [
    f=>{f.selection.member_email="other@example.invalid"},
    f=>{f.members[0].fields.Clients=["recDifferent"]},
    f=>{f.client.fields.line_user_id="Uwrong_member_identity_000000000"},
    f=>{const note=JSON.parse(f.proof.fields.note);note.source_user_hash="a".repeat(64);f.proof.fields.note=JSON.stringify(note)},
    f=>{const note=JSON.parse(f.proof.fields.note);delete note.source_user_hash;f.proof.fields.note=JSON.stringify(note)},
    f=>{const note=JSON.parse(f.proof.fields.note);note.source_group_hash="a".repeat(64);f.proof.fields.note=JSON.stringify(note)},
    f=>{delete f.proof.fields.member},
    f=>{f.proof.fields.session=["recSession"]},
    f=>{f.proof.fields.payment_ref="pay_other"},
    f=>{f.members[0].fields["Membership Tier"]="Black Card"},
    f=>{f.proof.fields.channel="web_pay"},
    f=>{f.proof.fields["ประเภทหลักฐาน"]="จอง"},
  ]){
    const f=memberSlip();mutate(f);
    assert.equal((await f.preview()).ok,false);
    assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.payments,[]);
  }
});
test("membership selection changed after preview cannot settle",async()=>{
  const f=memberSlip(),p=await f.preview();
  assert.equal(p.ok,true,p.error);
  f.selection.package_code="standard";
  assert.equal((await f.receive(p.summary.snapshot)).error,"owner_snapshot_changed");
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.payments,[]);
});

import vm from "node:vm";
import {handleMoneyControlWorkerHome} from "../src/money-control-worker-home.js";
test('proof detail needs a confirm dialog before receive, one settlement, then a read-back receipt',async()=>{
  const els=new Map(),actions=[];
  class Element {
    constructor(){this.listeners={};this.dataset={};this.value='';this.children=[];this.textContent='';this.open=false}
    addEventListener(k,fn){this.listeners[k]=fn}
    replaceChildren(...c){this.children=c}
    append(...c){this.children.push(...c)}
    showModal(){this.open=true}
    close(){this.open=false}
  }
  const text=e=>[e.textContent,...e.children.map(c=>typeof c==='string'?c:text(c))].join(' ');
  const el=k=>{if(!els.has(k))els.set(k,new Element());return els.get(k)};
  const href='https://example.invalid/internal/admin/payments?proof_id=web_test';
  const html=await handleMoneyControlWorkerHome(new Request(href)).text();
  const fetch=async(path,options)=>{
    if(path.includes('/evidence?'))return new Response('fixture',{headers:{'Content-Type':'image/png'}});
    if(path.includes('review-queue'))return Response.json({ok:true,items:[{proof_id:'web_test',status:'pending',
      session_id:'job_test',payment_stage:'deposit',evidence_amount_thb:4000,channel:'web_pay'}]});
    const body=JSON.parse(options.body);actions.push(body.action);
    if(body.action==='owner_preview')return Response.json({ok:true,summary:{customer:'Synthetic',session_id:'job_test',
      amount:4000,stage:'deposit',remaining:13000,snapshot:'a'.repeat(64),proof_id:'web_test'}});
    return Response.json({ok:true,proof_id:'web_test',decision:'approve',authority:'payments-worker',money_truth_changed:true,payment_ref:'PAY-T',audit_event_id:'AUD-T'});
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    document:{getElementById:el,createElement:()=>new Element(),createDocumentFragment:()=>new Element()},location:{href,origin:new URL(href).origin},
    URL,URLSearchParams,Date,Set,Intl,Option:Element,fetch,addEventListener(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(actions,['owner_preview']);
  const btn=el('owner-approve');
  assert.match(btn.textContent,/ตรวจสอบก่อนรับเงิน/);
  btn.listeners.click();
  assert.deepEqual(actions,['owner_preview'],'the first tap must not settle');
  assert.equal(el('owner-dialog').open,true);
  assert.match(text(el('owner-check')),/Synthetic/);
  assert.match(text(el('owner-check')),/4,000/);
  assert.match(text(el('owner-check')),/web_test/);
  const confirm=el('owner-confirm');
  await Promise.all([confirm.listeners.click(),confirm.listeners.click()]);
  assert.deepEqual(actions,['owner_preview','owner_receive']);
  assert.match(text(el('owner-receipt')),/รับเงินแล้ว/);
  assert.match(text(el('owner-receipt')),/AUD-T/);
});


test("direct LINE membership form uses explicit email/package, preview and confirm; changes cancel approval",async()=>{
  const els=new Map(),actions=[];
  class Element{
    constructor(){this.listeners={};this.dataset={};this.value='';this.children=[];this.textContent='';this.open=false;this.hidden=false;}
    addEventListener(k,fn){this.listeners[k]=fn}
    replaceChildren(...c){this.children=c}
    append(...c){this.children.push(...c)}
    showModal(){this.open=true}
    close(){this.open=false}
  }
  const el=k=>{if(!els.has(k))els.set(k,new Element());return els.get(k)};
  const href="https://example.invalid/internal/admin/payments?proof_id=line_test";
  const html=await handleMoneyControlWorkerHome(new Request(href)).text();
  const fetch=async(path,options)=>{
    if(path.includes('/evidence?'))return new Response('fixture',{headers:{'Content-Type':'image/png'}});
    if(path.includes('view=recent_jobs'))return Response.json({ok:true,jobs:[]});
    if(path.includes('review-queue'))return Response.json({ok:true,items:[{proof_id:'line_test',status:'pending',channel:'line_ofc',
      evidence_amount_thb:2999,client_record_id:'recClient',slip_category:'unresolved',match_flags:{linked_member_present:true}}]});
    const body=JSON.parse(options.body);actions.push(body);
    if(body.action==='owner_preview'){
      if(!body.selection)return Response.json({ok:false,error:'owner_context_incomplete'},{status:409});
      return Response.json({ok:true,summary:{customer:'Synthetic member',amount:2999,stage:'membership',session_id:null,
        member_email:body.selection.member_email,package_code:body.selection.package_code,snapshot:'a'.repeat(64)}});
    }
    return Response.json({ok:true,proof_id:'line_test',decision:'approve',authority:'payments-worker',money_truth_changed:true,
      payment_ref:'PAY-T',membership_write_through:{status:'materialized',package_code:'premium',expire_at:'2029-01-01'}});
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{
    document:{getElementById:el,createElement:()=>new Element(),createDocumentFragment:()=>new Element()},
    location:{href,origin:new URL(href).origin},URL,URLSearchParams,Date,Set,Intl,Option:Element,fetch,addEventListener(){}});
  await new Promise(resolve=>setImmediate(resolve));
  el('type-member').listeners.click();
  assert.equal(el('member-context').hidden,false);
  assert.equal(el('job-bind').hidden,true);
  assert.equal(el('member-context-package').value,'');
  await el('member-context-preview').listeners.click();
  assert.equal(actions.filter(a=>a.selection?.payment_stage==='membership').length,0);
  el('member-context-email').value='fixture@example.invalid';
  el('member-context-package').value='premium';
  await el('member-context-preview').listeners.click();
  assert.equal(actions.at(-1).action,'owner_preview');
  assert.equal(actions.at(-1).selection.package_code,'premium');
  el('owner-approve').listeners.click();
  assert.equal(el('owner-dialog').open,true);
  el('member-context-package').value='standard';
  el('member-context-package').listeners.input();
  assert.equal(el('owner-dialog').open,false);
  await el('owner-confirm').listeners.click();
  assert.equal(actions.filter(a=>a.action==='owner_receive').length,0);
  el('member-context-package').value='premium';
  await el('member-context-preview').listeners.click();
  el('owner-approve').listeners.click();
  await Promise.all([el('owner-confirm').listeners.click(),el('owner-confirm').listeners.click()]);
  assert.equal(actions.filter(a=>a.action==='owner_receive').length,1);
  assert.equal(actions.at(-1).selection.package_code,'premium');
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

test("a proof marked จ่าย waits for a direction check and cannot be received as income",async()=>{
  const f=directionFixture([]);
  f.proof.fields["ประเภทหลักฐาน"]="จ่าย";
  const data=await f.get();
  assert.equal(data.items.length,0);
  assert.equal(data.separated_proofs[0].direction,"review");
  assert.equal((await f.call()).error,"payment_direction_review_required");
  assert.deepEqual([...f.writes,...f.payments],[]);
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

test('web slip extraction verifies stored bytes before reading and never settles',async()=>{
  const f=fixture(), bytes=Buffer.from('synthetic-slip');
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  const key='web-payment-proofs/2026/12/webproof_'+'a'.repeat(24)+'/original.jpg';
  const envelope='schema=mmd_web_payment_proof_v1; r2_key='+key;
  let reads=0;
  f.proof.fields.channel='web_pay';
  f.env.LINE_SLIP_EVIDENCE.get=async()=>({body:bytes,httpMetadata:{contentType:'image/jpeg'}});
  f.env.SLIP_EXTRACTOR={fetch:async()=>{reads++;return Response.json({amount_thb:4000,paid_at:'2026-12-01T00:00:00Z'})}};
  for(const suffix of ['', '; evidence_sha256=bad','; evidence_sha256='+'0'.repeat(64),
    '; evidence_sha256='+hash+'; evidence_sha256='+hash]){
    f.proof.fields.note=envelope+suffix;
    assert.equal((await f.call('extract_evidence')).ok,false);
  }
  assert.equal(reads,0);
  f.proof.fields.note=envelope+'; evidence_sha256='+hash;
  const result=await f.call('extract_evidence');
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.result.amount_thb,4000);
  assert.equal(reads,1);
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.payments,[]);
});
