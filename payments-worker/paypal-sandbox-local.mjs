// Run locally with Node 22+. Only the PayPal API and SDK use the network.
// Credentials come from the process environment, never from a browser request.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";
import { handleCard, cardWidget, cardSandbox, CARD_PATH } from "./paypal-card.js";
import { handlePaymentInstructions, PAYMENT_INSTRUCTIONS_PATH } from "./payment-instructions-v1.js";
import { withCors } from "./confirmation-details.js";

const ui = "http://127.0.0.1:43751";
const api = "http://127.0.0.1:43752";
const fixture = "sandbox-5000";
const env = {
  PAYPAL_MODE: "sandbox", PAYPAL_SANDBOX_ORIGIN: ui, ALLOWED_ORIGINS: ui,
  PAYPAL_SANDBOX_CLIENT_ID: process.env.PAYPAL_SANDBOX_CLIENT_ID,
  PAYPAL_SANDBOX_CLIENT_SECRET: process.env.PAYPAL_SANDBOX_CLIENT_SECRET,
  PAYPAL_SANDBOX_MERCHANT_ID: process.env.PAYPAL_SANDBOX_MERCHANT_ID,
  PAYMENT_SLIP_EVIDENCE: memoryR2(),
  AIRTABLE_BASE_ID: "local", AIRTABLE_API_KEY: "local",
  AIRTABLE_HTTP: { async fetch() {
    return Response.json({ records:[{fields:{ Status:"active","Instruction ID":"mmd_job_v1",Methods:["paypal_card"] }}] });
  }},
};
const details = {
  ok:true, authority:"payments-worker", schema:"confirmation_details_v1", role:"customer",
  session_id:"sandbox-session", payment_ref:"sandbox-" + randomUUID(), model_work_lane:"public_model",
  session_status:"Pending", pricing:{ full_price_thb:5000, net_price_thb:5000, discount_thb:0 },
  payment:{ stage:"full", amount_due_thb:5000, accepting_payment:true, proof_received:false, verified:false },
};
const ready = cardSandbox(new Request(api+CARD_PATH, {headers:{origin:ui}}),env);
const read = suffix => readFileSync(new URL("../webflow/sigil/pay/sigil-pay-v21."+suffix,import.meta.url),"utf8");
const html = read("html").replace(/data-api-base="[^"]*"/,'data-api-base="'+api+'"')
  .replace(/\s(?:href|src)="https?:[^"]*"/g,"");
const page = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PayPal Sandbox · THB 5,000</title>
<link rel="stylesheet" href="/qa.css">
<style>body{margin:0;background:#171719;color:#fff;font:16px system-ui}header#qa{padding:20px;background:#fff1c2;color:#181818;text-align:center}#sp21-proof,.sp21__topbar,.sp21__after-card{display:none!important}</style>
<header id="qa"><strong>PayPal Sandbox · ฿5,000</strong><br>${ready?"ใช้บัตรทดสอบเท่านั้น ไม่มีการเรียกเก็บเงินจริง":"รอเชื่อมบัญชี PayPal Sandbox · ยังไม่พร้อมรับบัตร"}</header>
${ready?html+'<script src="/qa.js"></script>':""}</html>`;
const web = (body,type) => new Response(body,{headers:{"content-type":type+"; charset=utf-8",
  "content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src "+api+"; frame-src "+api+"; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
function uiResponse(path) {
  if(path==="/")return web(page,"text/html");
  if(path==="/qa.css")return web(read("css"),"text/css");
  if(path==="/qa.js")return web(read("js"),"text/javascript");
  return new Response(null,{status:404});
}
function instructions(t) {
  const request=new Request(api+PAYMENT_INSTRUCTIONS_PATH,{method:"POST",headers:{origin:ui},body:JSON.stringify({t})});
  return handlePaymentInstructions(request,env,async r=>withCors(r,env,(await r.json()).t===fixture
    ? Response.json(details) : Response.json({error:"fixture_only"},{status:403})));
}
async function apiResponse(request,path) {
  if(path==="/health")return Response.json({sandbox:true,configured:ready,amount_thb:5000,live:false});
  if(path===CARD_PATH+"/widget")return cardWidget(request,env);
  if(!ready || request.headers.get("origin")!==ui)return new Response(null,{status:403});
  if(request.method==="OPTIONS")return withCors(request,env,new Response(null,{status:204}));
  if(request.method!=="POST")return new Response(null,{status:405});
  if(path===CARD_PATH)return handleCard(request,env,instructions);
  if((await request.json()).t!==fixture)return new Response(null,{status:403});
  if(path==="/v1/confirm/details")return withCors(request,env,Response.json(details));
  if(path===PAYMENT_INSTRUCTIONS_PATH)return instructions(fixture);
  return new Response(null,{status:404});
}
for(const base of [ui,api]){
  const {host,port}=new URL(base);
  createServer(async (req,res)=>{
    try{
      if(req.headers.host!==host||!req.url.startsWith("/")||req.url.startsWith("//"))throw Error();
      const path=new URL(base+req.url).pathname;
      let body="";
      for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error();}
      const request=new Request(base+req.url,{method:req.method,headers:req.headers,body:body||undefined});
      const response=base===api?await apiResponse(request,path):uiResponse(path);
      res.writeHead(response.status,{...Object.fromEntries(response.headers),"cache-control":"no-store","referrer-policy":"no-referrer"});
      res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(400);res.end();}
  }).listen(Number(port),"127.0.0.1");
}
console.log("PayPal sandbox only",ui+"/?t="+fixture+"#paypal-card",ready?"configured":"awaiting sandbox credentials");
