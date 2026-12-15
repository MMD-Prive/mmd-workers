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

async function fixture(t, { legacy = true, view = "", qaError = false, evidenceSnapshot = null } = {}) {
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
      return handleMembershipQa(request, {id:"owner-ui-fixture",role:"owner"});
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
    : win.document.getElementById("mqa-source-count").textContent === "17 / 17");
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
  assert.equal(doc.getElementById("mqa-source-count").textContent,"17 / 17");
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
    ["A1",["?intent=signup&view=signup","?intent=renew&view=package"]],
    ["A2",["?intent=signup&view=signup&world=private","?intent=renew&view=package"]],
  ]) {
    select.value=id;select.dispatchEvent(new win.Event("change"));
    assert.deepEqual([...doc.querySelectorAll("#mqa-preview code")].map(node => node.textContent),
      queries.map(query => "https://miniapp.line.me/2010862595-yT4DCEMc/" + query));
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
  assert.equal(doc.getElementById("mqa-source-count").textContent,"17 / 17");
  clickText(doc,"กลับ Kenji Admin");
  assert.equal(doc.getElementById("kenjiQaDialog").open,false);
  assert.equal(doc.getElementById("existing-draft"),originalEditor);
  assert.equal(originalEditor.value,"existing owner draft");
  assert.equal(calls.filter(call => call.method !== "GET").length,0);
  assert.match(doc.getElementById("mqa-entry-result").textContent,/ชุดคำสั่งผ่าน 17\/17/);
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
