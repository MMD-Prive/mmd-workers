import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cardWidget, CARD_PATH } from "../../../payments-worker/paypal-card.js";
const {JSDOM}=createRequire(import.meta.url)("jsdom");
const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
const origin="https://mmdprive.webflow.io";
const api="https://payments-example-qa.malemodel-bkk.workers.dev";
const token="synthetic."+"a".repeat(64);
const details={ok:true,authority:"payments-worker",schema:"confirmation_details_v1",role:"customer",
 model_work_lane:"public_model",payment_ref:"pay_test",pricing:{net_price_thb:5000},
 payment:{stage:"full",amount_due_thb:5000,verified:false,proof_received:false}};
const quote={ok:true,authority:"payments-worker",schema:"mmd_payment_instructions_v1",available:true,
 payment_ref:"pay_test",stage:"full",amount_due_thb:5000,instructions:{
 paypal_card:{enabled:true,mode:"paypal_sandbox",fee_thb:0,fee_percent:0,amount_due_thb:5000,service_amount_thb:5000}}};
async function until(fn){
 for(let i=0;i<60;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.fail("UI did not reach expected state");
}
test("Payment Confirmation hands off to its own checkout with only the original token",async t=>{
 const dom=new JSDOM('<section id="mmd-payment-confirmation"><main class="mpc-card"></main></section>',
   {url:origin+"/sigil/confirm/payment-confirmation?t="+token,runScripts:"outside-only"});
 const w=dom.window,d=w.document;
 t.after(()=>w.close());
 d.querySelector("#mmd-payment-confirmation").dataset.apiBase=api;
 w.fetch=async url=>{
   assert.equal(new URL(url).origin,api);
   return url.endsWith("payment-choice")?Response.json({},{status:409}):Response.json(quote);
 };
 w.eval(read("../confirm/customer-payment-access.js"));
 await until(()=>d.querySelector("summary"));
 const toggled=new Promise(resolve=>d.querySelector("details").addEventListener("toggle",resolve,{once:true}));
 d.querySelector("summary").click();
 await toggled;
 await until(()=>!d.querySelector("button").disabled&&d.querySelector("details").open);
 d.querySelector("button").click();
 await until(()=>d.querySelector("[data-mmd-pay-card]").href);
 assert.equal(d.querySelector("[data-mmd-pay-card]").href,origin+"/sigil/pay?t="+token+"#paypal-card");
});
test("Checkout isolates the SDK, checks frame source, forwards only the order result and hides duplicate actions",async t=>{
 const dom=new JSDOM(read("./sigil-pay-v21.html"),{url:origin+"/sigil/pay?t="+token+"#paypal-card",runScripts:"outside-only"});
 const w=dom.window,d=w.document;
 t.after(()=>w.close());
 d.querySelector("#sigil-pay-v21").dataset.apiBase=api;
 const calls=[];
 w.fetch=async(url,opts)=>{
  if(url.endsWith("/details"))return Response.json(details);
  if(url.endsWith("/payment-instructions"))return Response.json(quote);
  assert.equal(url,api+CARD_PATH);
  const b=JSON.parse(opts.body);
  calls.push(b);
  return Response.json(b.action==="create"?{ok:true,orderID:"ORDER123456789",amount_due_thb:5000}:{ok:true,status:"COMPLETED"});
 };
 w.eval(read("./sigil-pay-v21.js"));
 const selector='[data-sp21-panel="paypal_card"] iframe';
 await until(()=>d.querySelector(selector));
 const f=d.querySelector(selector);
 assert.equal(f.src,api+CARD_PATH+"/widget");
 assert.equal(f.referrerPolicy,"no-referrer");
 assert.equal(d.querySelector("[data-sp21-card-total]").textContent,"฿5,000");
 const replies=[];
 f.contentWindow.postMessage=(data,origin)=>replies.push([data,origin]);
 const send=(action,from=api,source=f.contentWindow)=>w.dispatchEvent(new w.MessageEvent("message",{
   origin:from,source,data:{type:"paypal_card",action,id:action,orderID:"ORDER123456789"}
 }));
 send("create","https://other.example");send("create",api,w);
 assert.equal(calls.length,0);
 send("create");await until(()=>replies.length===1);
 send("capture");await until(()=>replies.length===2);
 assert.deepEqual(calls,[{t:token,action:"create"},{t:token,action:"capture",orderID:"ORDER123456789"}]);
 assert.equal(replies[1][0].status,"COMPLETED");
 assert.equal(replies[0][1],api);
 assert.ok(!JSON.stringify(replies).includes(token));
 assert.equal(d.querySelector("[data-sp21-tabs]").hidden,true);
});
test("ineligible card never renders the PayPal form",async t=>{
 const response=cardWidget(new Request(api+CARD_PATH+"/widget"),{PAYPAL_MODE:"sandbox",PAYPAL_SANDBOX_ORIGIN:origin,
 ALLOWED_ORIGINS:origin,PAYPAL_SANDBOX_CLIENT_ID:"mock_client_id",PAYPAL_SANDBOX_CLIENT_SECRET:"mock_only",
 PAYPAL_SANDBOX_MERCHANT_ID:"MERCHANT123456",PAYMENT_SLIP_EVIDENCE:{get(){},put(){}}});
 const dom=new JSDOM(await response.text(),{url:api+CARD_PATH+"/widget",runScripts:"outside-only"});
 const w=dom.window;
 t.after(()=>w.close());
 w.paypal={FUNDING:{CARD:"card"},Buttons:()=>({isEligible:()=>false,render:()=>assert.fail()})};
 w.eval(w.document.querySelector("script").textContent+";ready()");
 assert.match(w.document.querySelector("p").textContent,/กรุณาเลือกช่องทางอื่น/);
});
