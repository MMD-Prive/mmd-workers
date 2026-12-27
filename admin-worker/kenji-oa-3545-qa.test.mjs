import test from "node:test";
import assert from "node:assert/strict";
import {membershipQaSuite,previewMembershipSource,handleMembershipQa,attachMembershipQa} from "./src/kenji-oa-3545-qa.mjs";

const owner={id:"owner-fixture",role:"owner"};
const base="https://mmdbkk.com/v1/admin/kenji/qa/line-oa";
test("all 13 guide cases preserve source checks and separate live evidence",()=>{
 const suite=membershipQaSuite();
 assert.deepEqual(suite.map(c=>c.id),["A1","A2","A3","A4","A5","A6","B1","B2","B3","C1","C2","C3","C4"]);
 const checks=suite.flatMap(c=>c.checks);
 assert.equal(checks.length, 21);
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

import { KENJI_OA_QA_SCRIPT } from "./src/kenji-oa-3545-qa-ui.mjs";
const slots="signup-entry line-login sigil-login signup-quote signup-start renewal-entry renewal-read renewal-sample status-entry status-page membership-read renewal-offer payment-entry payment-center job-deposit job-final blackcard-status blackcard-choice coupons renewal-tracking".split(" ");
function trialEnv(change={}) {
 const rows=slots.map(id=>({id,label:id,result:id.startsWith("job-")?{
  schema:"kenji-payment-qa-evidence-v1",environment:"isolated_qa",at:new Date().toISOString(),
  workerVersion:"a20377bb-003e-4c20-ade9-17d295018f44",account:id==="job-final"?"secondary":"primary",login:"session_verified",outcome:"observed",reason:"qa_job_due",
  refs:[id==="job-final"?"QA#933528cbffed49dd":"QA#f81da2fd78d3c46b"],httpStatus:200,...change
 }:null}));
 const env={KENJI_PAYMENT_QA_EVIDENCE:{read:async()=>({ok:true,environment:"isolated_qa",source:"server_observation",
 paymentAuthority:false,targetPages:22,inventoryVerified:false,rows,checkpointCount:rows.length})}};
 return env;
}
function trial(change={}) {
 const env=trialEnv(change);
 return async (body,actor=owner)=>handleMembershipQa(new Request(base,{method:"POST",
 headers:{origin:"https://mmdbkk.com","content-type":"application/json"},body:JSON.stringify(body)}),actor,env);
}
test("Owner GET uses the exact existing path; invalid selectors never reach RPC",async()=>{
 const env=trialEnv(), read=env.KENJI_PAYMENT_QA_EVIDENCE.read;
 let reads=0;
 env.KENJI_PAYMENT_QA_EVIDENCE.read=()=>{reads++;return read()};
 const headers={"X-Kenji-QA-View":"payment-evidence"};
 const run=(actor,opts={},suffix="")=>handleMembershipQa(new Request(base+suffix,{headers,...opts}),actor,env);
 assert.equal((await run(null)).status,401);
 assert.equal((await run({id:"x",role:"staff"})).status,403);
 assert.equal((await run(owner,{method:"POST"})).status,405);
 assert.equal((await run(owner,{headers:{...headers,origin:"https://other.example"}})).status,400);
 assert.equal((await run(owner,{headers:{"X-Kenji-QA-View":"other"}})).status,400);
 assert.equal((await run(owner,{},"?view=payment-evidence")).status,400);
 assert.equal(reads,0);
 assert.equal((await handleMembershipQa(new Request(base,{headers}),owner,{})).status,503);
 const stmt=KENJI_OA_QA_SCRIPT.split("\n").find(l=>l.includes("X-Kenji-QA-View"));
 const res=await new Function("fetch","api","return "+stmt.split("await ")[1])((url,init)=>{
   assert.equal(url,base);assert.equal(init.method,"GET");assert.equal(init.cache,"no-store");
   return run(owner,init);
 },base);
 assert.equal(res.headers.get("cache-control"),"private, no-store");
 const data=await res.json();
 assert.equal(data.paymentAuthority,false);
 assert.deepEqual(data.rows.filter(x=>x.result).map(x=>x.id),["job-deposit","job-final"]);
 assert.equal(reads,1);
});
for(const [qaJob,text] of [["A","ชำระส่วนที่เหลือ"],["C","มัดจำงาน"]]){
 test(qaJob+" selection, report, repeat and pending evidence",async()=>{
  const call=trial(),input={qaJob,text,reportedAt:null};
  const first=await (await call(input)).json();
  assert.equal(first.action,"ดูยอดงานจอง");
  assert.equal(previewMembershipSource(text).choice,"wait_job");
  assert.match(previewMembershipSource(text,{canReviewJobs:true}).message.contents.footer.contents[0].action.uri,/view=job_history$/);
  for(const phrase of ["ส่งสลิปแล้ว","โอนแล้ว"]){
   const receipt=await (await call({...input,text:phrase})).json();
   const next=await (await call({...input,reportedAt:receipt.reportedAt})).json();
   for(const item of [receipt,next]){
    assert.equal(item.action,null);
    assert.match(item.answer,/ไม่ต้องโอนซ้ำ/);
    assert.deepEqual([item.mode,item.send_enabled,item.production_write],["job_simulation",false,false]);
    assert.doesNotMatch(JSON.stringify(item),/https?:|QA#|payment_ref/);
   }
  }
  const pending=trial({reason:"qa_job_review"});
  assert.equal((await (await pending({...input,reportedAt:Date.now()-1900000})).json()).action,null);
  assert.equal((await (await trial({reason:"qa_job_confirmed",outcome:"pass"})(input)).json()).action,qaJob==="C"?"ดูยอดงานจอง":null);
 });
}
test("refuse wrong actor, mismatched jobs, incomplete evidence and extraneous input",async()=>{
 const input={qaJob:"A",text:"ชำระส่วนที่เหลือ",reportedAt:null};
 assert.equal((await trial({account:"secondary"})({qaJob:"C",text:"มัดจำงาน",reportedAt:null})).status,409);
 assert.equal((await trial()(input,{id:"staff",role:"staff"})).status,403);
 for(const bad of [{qaJob:"C"},{qaJob:"Z"},{amount:10},{reportedAt:1e16},{text:"ยังไม่โอน"}])
  assert.equal((await trial()({...input,...bad})).status,400);
 for(const bad of [{workerVersion:null},{workerVersion:"11111111-1111-1111-1111-111111111111"},{account:"primary"},{refs:[]},{refs:["QA#f81da2fd78d3c46b"]},{login:"unknown"},{outcome:"blocked"},{httpStatus:403}])
  assert.equal((await trial(bad)(input)).status,409);
});

for(const [qaJob,text] of [["A","ชำระส่วนที่เหลือ"],["C","มัดจำงาน"]]){
 test(qaJob+" server evidence TTL: [0, 30min), independent of reportedAt",async t=>{
   const now=Date.now();
   t.mock.method(Date,"now",()=>now);
   const input={qaJob,text,reportedAt:null};
   for(const age of [0,1799999,-1,1800000,1800001]){
     const call=trial({at:new Date(now-age).toISOString()});
     const res=await call(input),data=await res.json();
     if(age>=0&&age<1800000){
       assert.equal(res.status,200);assert.equal(data.action,"ดูยอดงานจอง");
       assert.equal(data.remainingMs,1800000-age);
     }else{
       assert.equal(res.status,409);assert.deepEqual(data,{ok:false,error:"qa_job_not_proven"});
       assert.equal((await call({...input,text:"ส่งสลิปแล้ว",reportedAt:now})).status,409);
     }
   }
   for(const at of [null,"invalid",undefined])assert.equal((await trial({at})(input)).status,503);
 });
}
test("isolated buttons: A report holds A, not C; reset never records LINE evidence",async t=>{
 const now=Date.now();t.mock.method(Date,"now",()=>now);
 let expiry;
 t.mock.method(globalThis,"setTimeout",(fn,delay)=>{expiry={fn,delay};return expiry});
 t.mock.method(globalThis,"clearTimeout",()=>{expiry=null});
 const root={children:[]};
 function add(parent,tag,text){
  const node={tag,text,children:[],setAttribute(){},replaceChildren(){this.children=[]}};
  parent.children.push(node);return node;
 }
 const button=(parent,text,click)=>Object.assign(add(parent,"button",text),{click});
 const post=trial({at:new Date(now-1799999).toISOString()});
 const links=()=>nodes().filter(n=>n.tag==="a").map(n=>n.href);
 const call=async options=>(await post(JSON.parse(options.body))).json();
 // Execute only the static, local trial UI with a minimal DOM and no network.
 new Function(KENJI_OA_QA_SCRIPT);
 const script=KENJI_OA_QA_SCRIPT.slice(KENJI_OA_QA_SCRIPT.indexOf("const trial ="),KENJI_OA_QA_SCRIPT.indexOf("const caseLabel ="));
 new Function("choose","add","button","dialog","call",script)(root,add,button,null,call);
 const nodes=()=>root.children.flatMap(function walk(n){return [n,...n.children.flatMap(walk)]});
 const click=async label=>nodes().find(n=>n.text===label).click();
 const seen=label=>nodes().some(n=>n.text===label);
 await click("A · ยอดคงเหลือ");
 assert.equal(expiry.delay,1);
 const oldTimer=expiry;
 await click("C · มัดจำ");
 oldTimer.fn();
 assert.ok(seen("ส่งสลิปแล้ว"));
 expiry.fn();
 assert.ok(!seen("ส่งสลิปแล้ว")&&!seen("ดูยอดงานจองใน MY MMD"));
 await click("A · ยอดคงเหลือ");
 await click("ส่งสลิปแล้ว");
 await click("ถามยอดงานนี้อีกครั้ง");
 assert.ok(seen("ไม่มีปุ่มชำระเงิน"));
 await click("C · มัดจำ");
 assert.ok(seen("ดูยอดงานจองใน MY MMD"));
 assert.deepEqual(links(),["https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/QA-C"]);
 await click("A · ยอดคงเหลือ");
 assert.ok(seen("ไม่มีปุ่มชำระเงิน"));
 assert.deepEqual(links(),[]);
 await click("เริ่มจำลองใหม่");
 assert.deepEqual(links(),[]);
 await click("A · ยอดคงเหลือ");
 assert.ok(seen("ส่งสลิปแล้ว"));
 assert.deepEqual(nodes().filter(n=>n.tag==="a").map(n=>n.href),["https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/QA-A"]);
});

for(const [qaJob,text,confirmed] of [["A","ชำระส่วนที่เหลือ","settled"],["C","มัดจำงาน","deposit"]]){
 const input={qaJob,text,reportedAt:null};
 for(const [reason,outcome,state] of [["qa_job_due","observed","reported"],["qa_job_review","observed","received"],["qa_job_confirmed","pass",confirmed]]){
  test(qaJob+" slip status "+state+" stays locked on repeat",async()=>{
   const call=trial({reason,outcome});
   for(const phrase of ["ส่งสลิปแล้ว","โอนแล้ว"]){
    const first=await (await call({...input,text:phrase})).json();
    const repeat=await (await call({...input,reportedAt:first.reportedAt})).json();
    for(const item of [first,repeat]){
     assert.deepEqual([item.state,item.action,item.mode,item.send_enabled,item.production_write],[state,state==="deposit"?"ดูยอดงานจอง":null,"job_simulation",false,false]);
     assert.equal(item.balanceSatang,state==="settled"?0:state==="deposit"?1400000:qaJob==="A"?830000:2000000);
     assert.ok(item.answer.includes("งาน "+qaJob+" "));
     assert.doesNotMatch(item.answer,/Kenji|เคนจิ|https?:|QA#/);
     if(state==="reported"){
      assert.match(item.answer,/ไม่ต้องโอนซ้ำ/);
      assert.doesNotMatch(item.answer,/ได้รับ|เรียบร้อย|ครบ/);
     }else if(state==="received"){
      assert.match(item.answer,/ได้รับสลิปงาน.*ตรวจยอด/);
      assert.doesNotMatch(item.answer,/ชำระครบ|เรียบร้อย/);
     }else if(state==="deposit"){
      assert.match(item.answer,/มัดจำเรียบร้อย.*ยอดคงเหลือ.*MY MMD/);
      assert.doesNotMatch(item.answer,/ชำระครบ/);
     }else{
      assert.match(item.answer,/งานนี้ชำระครบแล้ว/);
      assert.doesNotMatch(item.answer,/รอผล|มัดจำ/);
     }
    }
    assert.equal(repeat.answer,first.answer);
   }
  });
 }
 test(qaJob+" never confirms based on a user report, stale evidence or a mismatched owner",async()=>{
  const pause=await (await trial()({...input,reportedAt:Date.now()-31*60000})).json();
  assert.equal(pause.action,null);assert.equal(pause.state,"reported");
  for(const change of [{account:qaJob==="A"?"primary":"secondary"},{outcome:"observed"},{at:new Date(Date.now()-1800001).toISOString()},{refs:[]}]){
   const res=await trial({reason:"qa_job_confirmed",outcome:"pass",...change})(input);
   assert.equal(res.status,409);
   assert.equal((await res.json()).answer,undefined);
  }
  for(const change of [{state:"settled"},{reason:"qa_job_confirmed"},{qaJob:null},{reportedAt:Date.now()+60000}]){
   assert.equal((await trial()({...input,...change})).status,400);
  }
 });
}
test("no selected job prompts for a choice without reading an account",async()=>{
 let reads=0;
 const env={KENJI_PAYMENT_QA_EVIDENCE:{read:()=>{reads++;throw Error()}}};
 for(const text of ["ส่งสลิปแล้ว","โอนแล้วครับ","ชำระเงินเรียบร้อยครับ"]){
  const res=await handleMembershipQa(new Request(base,{method:"POST",headers:{origin:new URL(base).origin,"content-type":"application/json"},body:JSON.stringify({text})}),owner,env);
  const d=await res.json();
  assert.deepEqual([d.result.scope,d.send_enabled,d.production_write],["unassigned_job_preview",false,false]);
  assert.match(d.result.message.text,/เลือกงาน/);assert.equal(d.result.message.type,"text");
 }
 assert.equal(reads,0);
});

for(const [job,initial,deposit,slip] of [["A",830000,830000,"8,300"],["C",2000000,1400000,"6,000"]]){
 for(const [state,expected] of Object.entries({reported:initial,received:initial,deposit,settled:0,unassigned:null})){
  test(job+" independent example "+state,async()=>{
   const data=await (await handleMembershipQa(new Request(base),owner)).json();
   assert.equal(data.send_enabled,false);assert.equal(data.production_write,false);
   const row=data.slipExamples[job][state];
   assert.equal(row.balanceSatang,expected);
   assert.equal(row.action,state==="deposit"?"ดูยอดงานจอง":null);
   if(expected===null)assert.doesNotMatch(row.answer,/บาท|งาน [AC]|MY MMD/);
   else{
    assert.ok(row.answer.includes("งาน "+job+" "));
    assert.ok(row.answer.includes((expected/100).toLocaleString("th-TH")+" บาท"));
    if(state==="received")assert.ok(row.answer.includes("จำนวน "+slip+" บาท"));
   }
  });
 }
}

test("A/C deposit previews keep only the selected job link and hide it on review",async()=>{
 const root={children:[]};
 const add=(p,tag,text)=>{const n={children:[],tag,text,replaceChildren(){this.children=[]},setAttribute(){}};p.children.push(n);return n;};
 const button=(p,text,click)=>Object.assign(add(p,"button",text),{click});
 const controls=()=>root.children.flatMap(function walk(n){return [n,...n.children.flatMap(walk)]});
 const click=text=>controls().find(n=>n.text===text).click();
 const links=()=>controls().filter(n=>n.tag==="a").map(n=>[n.href,n.rel]);
 const ui=KENJI_OA_QA_SCRIPT.slice(KENJI_OA_QA_SCRIPT.indexOf("const trial ="),KENJI_OA_QA_SCRIPT.indexOf("const caseLabel ="));
 const examples=(await (await handleMembershipQa(new Request(base),owner)).json()).slipExamples;
 const post=trial({reason:"qa_job_review"});
 new Function("choose","add","button","dialog","call","examplesData",ui+"\nloadExamples(examplesData);")(root,add,button,null,async opts=>(await post(JSON.parse(opts.body))).json(),examples);
 for(const job of ["A","C","A"]){
   await click(job==="A"?"A · ยอดคงเหลือ":"C · มัดจำ");
   assert.deepEqual(links(),[]);
   await click("ยืนยันมัดจำ");
   assert.deepEqual(links(),[["https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/QA-"+job,"noopener noreferrer"]]);
   for(const state of ["พบสลิป","แจ้งโอน","ชำระครบ","ไม่ระบุงาน"]){await click(state);assert.deepEqual(links(),[]);}
 }
 await click("เริ่มจำลองใหม่");
 assert.deepEqual(links(),[]);
});

test('C requires both references in order, a verified session and fresh confirmation',async()=>{
 const input={qaJob:'C',text:'มัดจำงาน',reportedAt:null};
 const refs=['QA#f81da2fd78d3c46b','QA#d9fa13ad696915b2'];
 const pass={reason:'qa_job_confirmed',outcome:'pass',refs};
 const res=await trial(pass)(input);assert.equal(res.status,200);
 const b=await res.json();assert.equal(b.balanceSatang,0);assert.equal(b.action,null);assert.equal(b.state,'settled');
 for(const change of [{refs:refs.slice(1)},{refs:[...refs].reverse()},{refs:[refs[0],refs[0]]},{account:'secondary'},{login:'unknown'},{reason:'qa_job_review',outcome:'observed'},{at:new Date(Date.now()-1800001).toISOString()}]){
  assert.equal((await trial({...pass,...change})(input)).status,409);
 }
});
