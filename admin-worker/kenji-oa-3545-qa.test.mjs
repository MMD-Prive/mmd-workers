import test from "node:test";
import assert from "node:assert/strict";
import {membershipQaSuite,previewMembershipSource,handleMembershipQa,attachMembershipQa} from "./src/kenji-oa-3545-qa.mjs";

const owner={id:"owner-fixture",role:"owner"};
const base="https://mmdbkk.com/v1/admin/kenji/qa/line-oa";
test("all 13 guide cases preserve source checks and separate live evidence",()=>{
 const suite=membershipQaSuite();
 assert.deepEqual(suite.map(c=>c.id),["A1","A2","A3","A4","A5","A6","B1","B2","B3","C1","C2","C3","C4"]);
 const checks=suite.flatMap(c=>c.checks);
 assert.equal(checks.length,17);
 assert.ok(checks.every(c=>c.passed),JSON.stringify(checks.filter(c=>!c.passed)));
 assert.ok(suite.filter(c=>["B1","B2","B3","C2","C3","C4"].includes(c.id)).every(c=>c.checks.length===0));
});
test("source preview does not accept caller-supplied payment amount or link",()=>{
 assert.equal(previewMembershipSource("ต่ออายุสมาชิก?amount=1").message,null);
 assert.equal(previewMembershipSource("ซื้อแพ็กเกจ https://example.org").message,null);
 const r=previewMembershipSource("ซื้อแพ็กเกจบริการ");
 assert.deepEqual(r.message,{type:"text",text:"แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ"});
});
test("owner-only endpoint, fixed fixture and same-origin JSON",async()=>{
 const get=new Request(base);
 assert.equal((await handleMembershipQa(get,null)).status,401);
 assert.equal((await handleMembershipQa(get,{id:"staff",role:"admin"})).status,403);
 const response=await handleMembershipQa(get,owner);
 const data=await response.json();
 assert.equal(data.send_enabled,false);assert.equal(data.production_write,false);
 assert.equal(data.mode,"source_preview");
 assert.equal(response.headers.get("cache-control"),"private, no-store");
 const post=(origin,body)=>new Request(base,{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(body)});
 assert.equal((await handleMembershipQa(post("https://other.example",{text:"สมัครสมาชิก"}),owner)).status,403);
 assert.equal((await handleMembershipQa(post("https://mmdbkk.com",{text:"สมัครสมาชิก",url:"https://example.org"}),owner)).status,400);
 const preview=await (await handleMembershipQa(post("https://mmdbkk.com",{text:"สมัครสมาชิก"}),owner)).json();
 assert.equal(preview.result.choice,"signup");assert.equal(preview.result.message.contents.footer.contents.length,2);
});
test("QA enhances the existing shell, preserves route identity and skips non-HTML",async()=>{
 const headers={"content-type":"text/html","x-mmd-route-owner":"admin-worker","content-length":"12"};
 const enhanced=await attachMembershipQa(new Response("<html><body><main id='original'>existing</main></body></html>",{headers}));
 const body=await enhanced.text();
 assert.match(body,/id='original'/);assert.match(body,/kenjiOa3545Qa/);
 assert.equal(enhanced.headers.get("x-mmd-route-owner"),"admin-worker");
 assert.equal(enhanced.headers.get("content-length"),null);
 const original=new Response("{}",{headers:{"content-type":"application/json"}});
 assert.equal(await attachMembershipQa(original),original);
});
