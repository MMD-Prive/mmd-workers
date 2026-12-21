import {test} from "node:test";
import assert from "node:assert/strict";
import {handlePaymentReviewRequest} from "../src/payment-review-runtime.js";

function fixture() {
  const proof={id:"recPending",fields:{proof_id:"line_synthetic",status:"pending",Client:["recClient"],
    amount_thb:4000,channel:"line_ofc",paid_at:"2026-12-01T00:00:00Z",receipt_url:"https://example.invalid/slip.jpg",note:"{}"}};
  const job={id:"recSession",fields:{session_id:"sess_synthetic",Client:["recClient"],amount_thb:13000,client_name:"Synthetic customer"}};
  const writes=[],payments=[],audit=[],orders=[];
  const env={AIRTABLE_BASE_ID:"fixture",AIRTABLE_API_KEY:"fixture",AUTH_SERVICE_ADMIN_TO_PAYMENTS:"fixture",
    AIRTABLE_TABLE_CLIENTS:'Clients',AIRTABLE_TABLE_SESSIONS:"Sessions",AIRTABLE_TABLE_PAYMENT_PROOFS:"Proofs",AIRTABLE_TABLE_PAYMENTS:"Payments",AIRTABLE_TABLE_ACCESS_LOG:"Audit",
    AIRTABLE_HTTP:{async fetch(req){
      const u=new URL(req.url),table=decodeURIComponent(u.pathname.split("/")[3]);
      if(req.method==="PATCH"){writes.push(table);Object.assign(proof.fields,(await req.json()).fields);return Response.json(proof)}
      if(req.method==="POST"){
        const body=await req.json();writes.push(table);
        const row={id:"recLog",fields:body.fields||body.records[0].fields};
        if(row.fields.Action==="payment_review"||String(row.fields["Source Ref"]).startsWith("payment-review:"))audit.push(row);
        return Response.json({...row,records:[row]});
      }
      const records=({Proofs:[proof],Sessions:[job],Payments:orders,Clients:[{id:'recClient',fields:{mmd_client_name:'Synthetic customer'}}],Audit:audit})[table]||[];
      return Response.json({records});
    }},PAYMENTS_WORKER:{async fetch(req){payments.push(await req.json());return Response.json({ok:true})}}};
  const call=async(action="owner_preview",snapshot,role="owner")=>{
    const body={action,proof_id:proof.fields.proof_id,selection:proof.fields.payment_ref?null:{payment_stage:"deposit",session_id:job.fields.session_id},snapshot};
    const res=await handlePaymentReviewRequest(new Request("https://example.invalid/v1/admin/payments/review",
      {method:"POST",body:JSON.stringify(body)}),env,{role,id:"fixture"});
    return res.json();
  };
  return {call,proof,job,writes,payments,env,orders};
}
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
function linked(){
  const f=fixture();
  Object.assign(f.proof.fields,{channel:'web_pay',payment_ref:'pay_web',payment:['recOrder'],session:[f.job.id]});
  f.orders.push({id:'recOrder',fields:{'Payment Reference':'pay_web',Amount:4000,session_id:f.job.fields.session_id,
    Client:['recClient'],payment_stage:'deposit','Payment Status':'pending'}});
  return f;
}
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
