import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { KENJI_OA_QA_SCRIPT } from "./src/kenji-oa-3545-qa-ui.mjs";
import { handleMembershipQa } from "./src/kenji-oa-3545-qa.mjs";

const assets = await Promise.all([
  "kenji-admin-v1.js", "kenji-admin-friendly-v3.js",
  "kenji-admin-model-line-link-entry-v1.js", "kenji-admin-board-view-v1.js",
  "kenji-admin-knowledge-view-v1.js", "kenji-admin-ai20-view-v1.js", "kenji-admin-ux-overlay.js",
].map(name => readFile(new URL("../webflow/internal/admin/kenji/" + name, import.meta.url), "utf8")));
const settle = () => new Promise(resolve => setTimeout(resolve, 70));
async function until(check) {
  const deadline = Date.now() + 2500;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("UI did not reach its expected ready state");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function fixture(t, { legacy = true, view = "", qaError = false, evidenceSnapshot = null, env = {} } = {}) {
  const calls = [], errors = [];
  const console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error));
  const dom = new JSDOM(legacy ? '<div id="mmdKenjiAdminV1"></div>' : '<main id="root"><textarea id="existing-draft">existing owner draft</textarea></main>', {
    url: "https://mmdbkk.com/internal/admin/kenji" + (view ? "?view=" + view : ""),
    runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: console,
  });
  t.after(() => dom.window.close());
  const win = dom.window;
  win.HTMLElement.prototype.scrollIntoView = function () {};
  win.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  win.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open");this.dispatchEvent(new win.Event("close")); };
  win.fetch = async (url, options = {}) => {
    const request = new Request(new URL(url, win.location.origin), options);
    calls.push({path:new URL(request.url).pathname,method:request.method,body:options.body});
    if (String(url).includes("/qa/line-oa")) {
      if (qaError) return Response.json({ok:false,error:"unauthorized"},{status:401});
      if (request.method === "POST") request.headers.set("origin", win.location.origin);
      if(request.method==="GET"&&!new URL(request.url).search&&request.headers.get("X-Kenji-QA-View")==="payment-evidence"&&evidenceSnapshot)return Response.json(evidenceSnapshot);
      return handleMembershipQa(request, {id:"owner-ui-fixture",role:"owner"},env);
    }
    if (String(url).endsWith("/knowledge/draft")) {
      return Response.json({ok:true,card:{...JSON.parse(options.body),knowledge_id:"draft-fixture",stage:"draft",version:1}});
    }
    return Response.json({ok:true,cards:[],models:[],items:[],storage:{persisted:true},actor:{id:"owner-ui-fixture",role:"owner"}});
  };
  if (legacy) assets.forEach(source => win.eval(source));
  win.eval(KENJI_OA_QA_SCRIPT);
  await settle();
  await until(() => win.document.getElementById("kenjiOa3545Qa"));
  if (view === "qa") await until(() => qaError
    ? win.document.getElementById("mqa-status").dataset.error === "true"
    : win.document.getElementById("mqa-source-count").textContent === "21 / 21");
  assert.deepEqual(errors, []);
  return {win,doc:win.document,calls,errors};
}

function clickText(doc, text) {
  const button = [...doc.querySelectorAll("button")].find(node => node.textContent === text);
  assert.ok(button, text);button.click();
}

test("existing teaching draft, confirmation and QA evidence survive same-page navigation", async t => {
  const {win,doc,calls,errors} = await fixture(t);
  doc.getElementById("ksoQuestion").value = "คำถามตัวอย่าง";
  doc.getElementById("ksoTeachText").value = "คำตอบฉบับร่างสำหรับตรวจ";
  doc.querySelector("[data-kso-save]").click();await settle();
  const originalSummary = doc.getElementById("ksoKnowledgeSummary");
  assert.equal(originalSummary.hidden,false);
  assert.ok(doc.querySelector("[data-kso-publish-knowledge]"));
  doc.querySelector('.kso-nav [data-tab="qa"]').click();await settle();
  assert.equal(doc.querySelector('[data-panel="qa"]').hidden,false);
  assert.equal(doc.getElementById("mqa-source-count").textContent,"21 / 21");
  assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
  const note = doc.getElementById("mqa-note");note.value = "A1-01: ตรวจ 2 ปุ่มใน LINE แล้ว";note.dispatchEvent(new win.Event("input"));
  const result = doc.getElementById("mqa-evidence-status");result.value = "pass";result.dispatchEvent(new win.Event("change"));
  clickText(doc,"กลับตรวจสรุปก่อน Use Live");await settle();
  assert.equal(doc.querySelector('[data-panel="overview"]').hidden,false);
  assert.equal(doc.getElementById("ksoKnowledgeSummary"),originalSummary);
  assert.equal(doc.getElementById("ksoTeachText").value,"คำตอบฉบับร่างสำหรับตรวจ");
  assert.match(doc.getElementById("mqa-receipt-text").textContent,/LINE จริงผ่าน 1\/13/);
  assert.equal(doc.getElementById("ksoOwnerConfirm").checked,false);
  clickText(doc,"กลับดูผล QA");await settle();
  assert.equal(doc.getElementById("mqa-evidence-status").value,"pass");
  assert.equal(doc.getElementById("mqa-note").value,"A1-01: ตรวจ 2 ปุ่มใน LINE แล้ว");
  assert.equal(calls.filter(call => /\/(publish|review)$/.test(call.path)).length,0);
  assert.deepEqual(errors,[]);
});

test("guide checks, evidence requirements, CTA payload and QA destination stay distinct", async t => {
  const {win,doc} = await fixture(t,{view:"qa"});
  assert.deepEqual([...doc.querySelectorAll("#kenjiOa3545Qa .mqa__step>span")].map(node => node.textContent),["1","2","3","4"]);
  const select = doc.getElementById("mqa-case");
  for (const [id,queries] of [
    ["A1",["?intent=signup&view=signup22","?intent=renew&view=renew22"]],
    ["A2",["?intent=signup&view=signup22","?intent=renew&view=renew22"]],
  ]) {
    select.value=id;select.dispatchEvent(new win.Event("change"));
    assert.deepEqual([...doc.querySelectorAll("#mqa-preview code")].map(node => node.textContent),
      queries.map(query => "https://liff.line.me/2010862595-yT4DCEMc/" + query));
    assert.deepEqual([...doc.querySelectorAll("#mqa-preview a")].map(link => link.href),
      queries.map(query => "https://liff.line.me/2012247942-w3oDpgpB/" + query));
  }
  select.value="A1";select.dispatchEvent(new win.Event("change"));
  const result = doc.getElementById("mqa-evidence-status");result.value="pass";result.dispatchEvent(new win.Event("change"));
  assert.equal(result.value,"blocked");assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
  const note = doc.getElementById("mqa-note");note.value="A1-02";note.dispatchEvent(new win.Event("input"));
  result.value="pass";result.dispatchEvent(new win.Event("change"));
  note.value="";note.dispatchEvent(new win.Event("input"));
  assert.equal(result.value,"blocked");
  select.value="A5";select.dispatchEvent(new win.Event("change"));
  assert.equal(doc.querySelectorAll("#mqa-preview a").length,0);
  assert.match(doc.getElementById("mqa-preview").textContent,/แพ็กเกจบริการยังไม่เปิดซื้อ/);
  select.value="B1";select.dispatchEvent(new win.Event("change"));
  assert.match(doc.getElementById("mqa-preview").textContent,/ตรวจจาก LINE และหน้าปลายทางจริง/);
});

test("custom preview stays read-only and never turns payload text into HTML", async t => {
  const {doc,calls} = await fixture(t,{view:"qa"});
  doc.getElementById("mqa-input").value = '<img src=x onerror="alert(1)">';
  clickText(doc,"ดูคำตอบ");await settle();
  assert.equal(doc.querySelector("#mqa-preview img"),null);
  assert.match(doc.getElementById("mqa-preview").textContent,/<img src=x/);
  assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
  const posts = calls.filter(call => call.method === "POST");
  assert.equal(posts.length,1);assert.equal(posts[0].path,"/v1/admin/kenji/qa/line-oa");
});

test("canonical presentation opens QA in place and preserves the original editor", async t => {
  const {win,doc,calls} = await fixture(t,{legacy:false});
  const originalEditor = doc.getElementById("existing-draft");
  clickText(doc,"ทดสอบ LINE OA");await settle();
  assert.equal(doc.getElementById("kenjiQaDialog").open,true);
  assert.equal(doc.getElementById("mqa-source-count").textContent,"21 / 21");
  clickText(doc,"กลับ Kenji Admin");
  assert.equal(doc.getElementById("kenjiQaDialog").open,false);
  assert.equal(doc.getElementById("existing-draft"),originalEditor);
  assert.equal(originalEditor.value,"existing owner draft");
  assert.equal(calls.filter(call => call.method !== "GET").length,0);
  assert.match(doc.getElementById("mqa-entry-result").textContent,/ชุดคำสั่งผ่าน 21\/21/);
  win.history.pushState({},"","/internal/admin/jobs");
  doc.getElementById("root").append(doc.createElement("p"));await settle();
  assert.equal(doc.getElementById("kenjiQaEntry").hidden,true);
  assert.equal(doc.documentElement.hasAttribute("data-kenji-admin"),false);
  win.history.pushState({},"","/internal/admin/kenji");
  win.dispatchEvent(new win.PopStateEvent("popstate"));
  assert.equal(doc.getElementById("kenjiQaEntry").hidden,false);
});

test("expired session shows a useful error without claiming checks passed", async t => {
  const {doc} = await fixture(t,{view:"qa",qaError:true});
  assert.match(doc.getElementById("mqa-status").textContent,/เซสชันหมดอายุ/);
  assert.equal(doc.getElementById("mqa-source-count").textContent,"ยังไม่ตรวจ");
  assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
  assert.equal(doc.getElementById("mqa-case").disabled,true);
});


test("Payment QA Evidence shows only unresolved checks by default and reads without writes", async t => {
 const at="2026-12-14T12:30:00Z";
 const pass={at,workerVersion:null,outcome:"pass",reason:"receipt_ready",httpStatus:200,login:"verified",account:"primary",refs:["QA#0000000000000001"]};
 const blocked={...pass,outcome:"blocked",reason:"stale_receipt",refs:[]};
 const evidenceSnapshot={ok:true,environment:"isolated_qa",targetPages:22,inventoryVerified:false,checkpointCount:3,paymentAuthority:false,rows:[{id:"signup-start",label:"ผ่านแล้ว",result:pass},{id:"signup-quote",label:"ต้องตรวจ",result:blocked},{id:"renewal-read",label:"ยังไม่มีหลักฐาน",result:null}],recentSignup:[pass,pass]};
 const {win,doc,calls}=await fixture(t,{view:"qa",evidenceSnapshot});
 const panel=doc.getElementById("mqa-payment-evidence");panel.open=true;
 await until(()=>panel.textContent.includes("ต้องตรวจ"));
 assert.match(panel.textContent,/ยังรอเทียบ manifest 22 หน้า/);
 assert.ok(!panel.textContent.includes("ผ่านแล้ว"));
 const select=doc.getElementById("mqa-auto-filter");select.value="all";select.dispatchEvent(new win.Event("change"));
 assert.match(panel.textContent,/ผ่านแล้ว/);assert.match(panel.textContent,/QA#0000000000000001/);
 assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
 assert.ok(calls.every(c=>c.method==="GET"));
 panel.open=false;
});

function jobEvidence(states){
 const slots="signup-entry line-login sigil-login signup-quote signup-start renewal-entry renewal-read renewal-sample status-entry status-page membership-read renewal-offer payment-entry payment-center job-deposit job-final blackcard-status blackcard-choice coupons renewal-tracking".split(" ");
 return {KENJI_PAYMENT_QA_EVIDENCE:{async read(){
   const rows=slots.map(id=>{
     const job=id==="job-final"?"A":id==="job-deposit"?"C":null;
     const reason=states[job];
     return {id,label:id,result:job?{schema:"kenji-payment-qa-evidence-v1",environment:"isolated_qa",
       at:new Date().toISOString(),workerVersion:"a20377bb-003e-4c20-ade9-17d295018f44",login:"session_verified",httpStatus:200,
       account:job==="A"?"secondary":"primary",refs:job==="A"?["QA#933528cbffed49dd"]:states.final?["QA#f81da2fd78d3c46b","QA#d9fa13ad696915b2"]:["QA#f81da2fd78d3c46b"],
       reason,outcome:reason==="qa_job_confirmed"?"pass":"observed"}:null};
   });
   return {ok:true,environment:"isolated_qa",source:"server_observation",paymentAuthority:false,
     targetPages:22,inventoryVerified:false,rows,checkpointCount:rows.length};
 }}};
}

for(const legacy of [true,false]){
 test((legacy?"panel":"dialog")+" displays both selectable jobs and isolates reports, reviews and confirmations",async t=>{
  const states={A:"qa_job_due",C:"qa_job_due"};
  const {doc,calls,errors}=await fixture(t,{legacy,view:legacy?"qa":"",env:jobEvidence(states)});
  if(!legacy){clickText(doc,"ทดสอบ LINE OA");await until(()=>doc.getElementById("mqa-source-count").textContent==="21 / 21")}
  const panel=doc.getElementById("mqa-job-trial");
  assert.equal(panel.open,true);
  const turn=async(label,job,reply,action=false)=>{
   clickText(panel,label);
   await until(()=>panel.querySelector(".mqa__bubble"));
   assert.equal(panel.querySelector('[aria-pressed="true"]').value,job);
   assert.match(panel.querySelector(".mqa__bubble").textContent,reply);
   const links = [...panel.querySelectorAll("a")];
   assert.equal(links.length,action ? 1 : 0);
   if(action){
     assert.equal(links[0].href,"https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/kenji-cta/resume/member/payments/job-trial/QA-"+job);
     assert.equal(links[0].rel,"noopener noreferrer");
   }else assert.match(panel.textContent,/ไม่มีปุ่มชำระเงิน/);
  };
  await turn("A · ยอดคงเหลือ","A",/เลือกงาน/,true);
  await turn("ส่งสลิปแล้ว","A",/ขอเช็กยอด/);
  await turn("C · มัดจำ","C",/เลือกงาน/,true);
  await turn("โอนแล้ว","C",/ขอเช็กยอด/);
  await turn("A · ยอดคงเหลือ","A",/ไม่ต้องโอนซ้ำ/);
  for(const [job,label,confirmed] of [["A","A · ยอดคงเหลือ",/ชำระครบ/],["C","C · มัดจำ",/มัดจำเรียบร้อย/]]){
    states[job]="qa_job_review";
    await turn(label,job,/ได้รับสลิป/);
    states[job]="qa_job_confirmed";
    await turn("ถามยอดงานนี้อีกครั้ง",job,confirmed,job==="C");
    doc.getElementById("mqa-input").value="ส่งสลิปแล้ว";
    clickText(doc,"ดูคำตอบ");await until(()=>doc.getElementById("mqa-preview").textContent.includes("รบกวนเลือกงาน"));
    assert.match(panel.querySelector(".mqa__bubble").textContent,confirmed);
  }
  assert.match(panel.querySelector(".mqa__bubble").textContent,/14,000 บาท/);
  states.final=true;
  await turn("ถามยอดงานนี้อีกครั้ง","C",/20,000 บาท.*ใช้เครดิต 0 บาท.*ชำระครบแล้ว คงเหลือ 0 บาท/);
  clickText(panel,"เริ่มจำลองใหม่");
  assert.equal(panel.querySelector('[aria-pressed="true"]'),null);
  assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
  assert.ok(calls.filter(c=>c.method==="POST").every(c=>c.path==="/v1/admin/kenji/qa/line-oa"));
  assert.deepEqual(errors,[]);
 });
}
test("binding outage never substitutes an example for observed evidence",async t=>{
 const {doc,calls}=await fixture(t,{view:"qa"});
 const trial=doc.getElementById("mqa-job-trial");
 for(const label of ["A · ยอดคงเหลือ","C · มัดจำ"]){
  clickText(trial,label);
  await until(()=>trial.textContent.includes("ยังไม่ได้เชื่อมแหล่งหลักฐาน QA"));
  assert.equal(trial.querySelector(".mqa__bubble"),null);
  assert.equal(trial.querySelector("a"),null);
 }
 const examples=trial.querySelector("details");
 assert.equal(examples.hidden,false);
 examples.open=true;
 const count=calls.length;
 for(const [label,copy] of [["แจ้งโอน",/ไม่ต้องโอนซ้ำ/],["พบสลิป",/ได้รับสลิป/],["ยืนยันมัดจำ",/มัดจำเรียบร้อย/],["ชำระครบ",/ชำระครบ/],["ไม่ระบุงาน",/รบกวนเลือกงาน/]]){
   clickText(examples,label);
   assert.match(examples.querySelector(".mqa__bubble").textContent,copy);
 }
 assert.equal(calls.length,count);
 assert.equal(doc.getElementById("mqa-live-count").textContent,"0 / 13");
});

test('Kenji fallback catalog distinguishes Public renewal policy from customer quotes', async () => {
  const {handleKenjiKnowledgeRequest, KENJI_KNOWLEDGE_LIST_PATH} = await import('./src/kenji-knowledge-runtime.js');
  const res = await handleKenjiKnowledgeRequest(new Request('https://mmdbkk.com' + KENJI_KNOWLEDGE_LIST_PATH), {}, {isAuthed: () => true});
  const card = (await res.json()).cards.find(c => c.id === 'kenji_20_008_membership_intake_catalog');
  assert.match(card.customer_answer, /ค่าสมัครใหม่.*Public.*690.*Elite.*Red Card.*Private.*Standard.*Premium/s);
  assert.match(card.customer_answer, /365 วัน.*ประวัติไม่ครบ.*รอตรวจสอบ.*view=renew22.*mmdbkk.com\/blackcard\/black-card/s);
  for (const rule of ['mmd_member 590 / 490 at >=5000', 'elite 4490 / 3990 at >=20000', 'red_card 10499 / 9499 at >=50000']) {
    assert.ok(card.internal_instruction.includes(rule));
    assert.ok(!card.customer_answer.includes(rule));
  }
});

test("QA-B renders credit twice without an action and cannot display A/C examples",async t=>{
 const env=jobEvidence({}),original=env.KENJI_PAYMENT_QA_EVIDENCE.read;
 env.KENJI_PAYMENT_QA_EVIDENCE.read=async()=>({...await original(),creditJob:{account:"primary",login:"session_verified",job:"QA-B",workerVersion:"a20377bb-003e-4c20-ade9-17d295018f44",at:new Date().toISOString(),amounts:{deposit:500000,final:650000,total:2500000,paid:1150000,creditPaid:1000000,creditBonus:350000,credit:1350000,left:0}}});
 const {doc,errors}=await fixture(t,{view:"qa",env});
 const panel=doc.getElementById("mqa-job-trial");
 for (const label of ["B · เครดิต","ถามยอดงานนี้อีกครั้ง"]) {
  clickText(panel,label);await until(()=>panel.querySelector(".mqa__bubble"));
  assert.match(panel.textContent,/13,500 บาท.*คงเหลือ 0 บาท/);
  assert.equal(panel.querySelector("a"),null);
  assert.equal(panel.querySelector("details").hidden,true);
 }
 assert.deepEqual(errors,[]);
});
