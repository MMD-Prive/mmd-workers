import {test} from "node:test";
import assert from "node:assert/strict";
import {memoryR2} from "../shared/test/payment-memory-r2.mjs";
import {handlePaymentInstructions} from "./payment-instructions-v1.js";
import {handleCard,cardWidget,CARD_PATH} from "./paypal-card.js";

const origin="https://mmdprive.webflow.io";
const endpoint="https://payments-example-qa.malemodel-bkk.workers.dev"+CARD_PATH;
const t="synthetic-customer-only";
const orderID="ABC123456789XYZ";
const create={action:"create",t}, capture={action:"capture",t,orderID};

function setup(){
  const details={ok:true,role:"customer",model_work_lane:"public_model",payment_ref:"pay_test",
    session_id:"sess_test",session_status:"Pending",payment:{stage:"full",amount_due_thb:5000,verified:false,proof_received:false}};
  const calls=[];
  const api={};
  const env={
    ALLOWED_ORIGINS:origin,PAYPAL_MODE:"sandbox",PAYPAL_SANDBOX_ORIGIN:origin,
    PAYPAL_SANDBOX_CLIENT_ID:"sandbox_client_id",PAYPAL_SANDBOX_CLIENT_SECRET:"mock-only",
    PAYPAL_SANDBOX_MERCHANT_ID:"SANDBOX123456",PAYMENT_SLIP_EVIDENCE:memoryR2(),
    AIRTABLE_BASE_ID:"synthetic",AIRTABLE_API_KEY:"synthetic",
    AIRTABLE_HTTP:{async fetch(){return Response.json({records:[{fields:{
      Status:"active","Instruction ID":"mmd_job_v1",Methods:["paypal_card","bank_transfer"],
      "Card Fee Percent":4,"Account Number":"1234567890",
    }}]})}},
    PAYPAL_HTTP:{async fetch(url,opts){
      const path=new URL(url).pathname;
      calls.push({url,path,opts});
      if(path==="/v1/oauth2/token")return Response.json({access_token:"test-only",token_type:"Bearer"});
      if(path==="/v2/checkout/orders"){
        api.order={...JSON.parse(opts.body),id:orderID,status:"APPROVED"};
        return Response.json({...api.order,status:api.createStatus || "CREATED"});
      }
      if(path.endsWith("/capture")){
        api.order.status="COMPLETED";
        const unit=api.order.purchase_units[0];
        unit.payments={captures:[{id:"CAPTURE123456",status:"COMPLETED",amount:api.badAmount||unit.amount}]};
        if(api.timeout)throw new Error("provider timeout");
      }
      return Response.json(api.order);
    }}
  };
  function req(body){return new Request(endpoint,{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify(body)})}
  const instructions=token=>handlePaymentInstructions(req({t:token}),env,async r=>
    (await r.json()).t===t?Response.json(details):Response.json({error:"invalid"}, {status:403}));
  const run=body=>handleCard(req(body),env,instructions);
  return {env,details,run,calls,api,instructions};
}

for(const [lane,stage,amount] of [["public_model","full",5000],["private_model","deposit",1500],["public_model","deposit",1000]]){
 test(lane+" "+stage+" "+amount+" THB, no surcharge, only one capture",async()=>{
  const {run,env,details,calls,api,instructions}=setup();
  details.model_work_lane=lane;
  Object.assign(details.payment,{stage,amount_due_thb:amount});
  const quote=await (await instructions(t)).json();
  assert.equal(quote.instructions.paypal_card.fee_thb,0);
  assert.equal(quote.instructions.bank_transfer.enabled,true);
  assert.equal(quote.instructions.paypal_card.url,undefined);
  assert.equal((await (await run(create)).json()).orderID,orderID);
  assert.equal((await run(create)).status,200);
  assert.deepEqual(api.order.purchase_units[0].amount,{currency_code:"THB",value:amount.toFixed(2)});
  for(let i=0;i<2;i++)assert.equal((await (await run(capture)).json()).status,"COMPLETED");
  assert.equal((await run(create)).status,409);
  const posts=calls.filter(c=>c.opts.headers["PayPal-Request-Id"]);
  assert.equal(posts.length,2);
  assert.notEqual(posts[0].opts.headers["PayPal-Request-Id"],posts[1].opts.headers["PayPal-Request-Id"]);
  assert.ok(calls.every(c=>new URL(c.url).origin==="https://api-m.sandbox.paypal.com"));
  for(const value of [JSON.stringify(calls),JSON.stringify([...env.PAYMENT_SLIP_EVIDENCE.objects])])assert.ok(!value.includes(t));
  assert.ok(!JSON.stringify(calls).includes(details.session_id));
 });
}
test("no orders for invalid customer, unapproved inputs, proof, or disabled sandbox",async()=>{
 const {run,details,env,calls}=setup();
 assert.equal((await run({...create,amount:1})).status,400);
 assert.equal((await run({...create,t:"wrong"})).status,403);
 details.payment.proof_received=true;
 assert.equal((await run(create)).status,409);
 details.payment.proof_received=false;
 const prod=new Request("https://sigil.mmdbkk.com"+CARD_PATH,{method:"POST",headers:{origin},body:JSON.stringify(create)});
 assert.equal((await handleCard(prod,env,()=>assert.fail())).status,403);
 env.PAYPAL_MODE="live";
 assert.equal((await run(create)).status,403);
 assert.equal(calls.length,0);
});
for(const [reason,change] of Object.entries({
  "changed amount":h=>h.details.payment.amount_due_thb=1000,
  "proof received":h=>h.details.payment.proof_received=true,
  "wrong merchant":h=>h.api.order.purchase_units[0].payee.merchant_id="OTHER",
  "wrong currency":h=>h.api.order.purchase_units[0].amount.currency_code="USD",
  "still waiting for buyer":h=>h.api.order.status="PAYER_ACTION_REQUIRED",
  "not approved":h=>h.api.order.status="CREATED",
  "wrong invoice":h=>h.api.order.purchase_units[0].invoice_id="other",
})){
 test("stop before capture on "+reason,async()=>{
  const h=setup();
  await h.run(create);
  assert.equal((await h.run({...capture,orderID:"OTHER12345678"})).status,409);
  change(h);
  assert.equal((await h.run(capture)).status,409);
  assert.ok(!h.calls.some(c=>c.path.endsWith("/capture")));
 });
}
test("resolve uncertain capture by reading PayPal before any retry",async()=>{
 const {run,api,calls}=setup();
 await run(create);
 api.timeout=true;
 assert.equal((await run(capture)).status,503);
 assert.equal((await run(create)).status,409);
 assert.equal((await (await run(capture)).json()).status,"COMPLETED");
 assert.equal(calls.filter(c=>c.path.endsWith("/capture")).length,1);
});
test("incorrect captured amount must never report success",async()=>{
 const {run,api}=setup();
 await run(create);
 api.badAmount={currency_code:"THB",value:"1.00"};
 assert.equal((await run(capture)).status,409);
});
test("loopback checkout accepts only its paired API and no real application origin",async()=>{
 const {env}=setup();
 const local="http://127.0.0.1:43751";
 env.ALLOWED_ORIGINS=local;
 env.PAYPAL_SANDBOX_ORIGIN=local;
 const {cardSandbox}=await import("./paypal-card.js");
 const check=(host,origin)=>cardSandbox(new Request(host+CARD_PATH,{headers:{origin}}),env);
 assert.ok(check("http://127.0.0.1:43752",local));
 assert.ok(!check("http://127.0.0.1:43752","https://www.mmdbkk.com"));
 assert.ok(!check("https://sigil.mmdbkk.com",local));
 assert.ok(!check("https://payments-example-qa.malemodel-bkk.workers.dev",local));
});
test("widget has no customer data or private key and restricts parent",async()=>{
 const {env}=setup();
 const response=cardWidget(new Request(endpoint+"/widget"),env);
 assert.ok(response.headers.get("content-security-policy").includes(origin));
 const page=await response.text();
 assert.ok(!page.includes(t)&&!page.includes(env.PAYPAL_SANDBOX_CLIENT_SECRET));
 assert.match(page,/FUNDING.CARD/);
 assert.match(page,/isEligible/);
});

test("service checkout needs no shipping and waits for PayPal approval",async()=>{
  const h=setup();
  h.api.createStatus="PAYER_ACTION_REQUIRED";
  assert.equal((await (await h.run(create)).json()).orderID,orderID);
  const payload=JSON.parse(h.calls.find(c=>c.path==="/v2/checkout/orders").opts.body);
  assert.deepEqual(payload.payment_source.paypal.experience_context,{
    shipping_preference:"NO_SHIPPING",user_action:"PAY_NOW",
  });
  assert.equal(payload.purchase_units[0].shipping,undefined);
  assert.equal((await (await h.run(capture)).json()).status,"COMPLETED");
});
test("unexpected create statuses cannot start a payment",async()=>{
  const h=setup();
  h.api.createStatus="VOIDED";
  assert.equal((await h.run(create)).status,502);
  assert.ok(!h.calls.some(c=>c.path.endsWith("/capture")));
});
