import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import {
  handleMoneyControlWorkerHome,
  isMoneyControlWorkerHomeRequest,
} from "../src/money-control-worker-home.js";

test("Money Control task entrance is limited to its existing GET/HEAD page", () => {
  assert.equal(isMoneyControlWorkerHomeRequest("/internal/admin/payments", "GET"), true);
  assert.equal(isMoneyControlWorkerHomeRequest("/internal/admin/payments/", "HEAD"), true);
  assert.equal(isMoneyControlWorkerHomeRequest("/internal/admin/payments", "POST"), false);
  assert.equal(isMoneyControlWorkerHomeRequest("/internal/admin/payments/historical-backfill", "GET"), false);
  assert.equal(isMoneyControlWorkerHomeRequest("/v1/admin/payments/review", "GET"), false);
});

test("Worker page keeps evidence private and loads only approved brand fonts", async () => {
  const response = handleMoneyControlWorkerHome(new Request("https://mmdbkk.com/internal/admin/payments?mmd_worker_view=home"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.headers.get("x-mmd-route-owner"), "admin-worker-money-control-home");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("content-security-policy"), /connect-src 'self'/);
  assert.match(response.headers.get("content-security-policy"), /img-src 'self' data: blob:/);
  const html = await response.text();
  assert.match(html, /เปิดหลักฐาน/);
  assert.match(html, /เทียบยอดและลูกค้า\/งาน/);
  assert.match(html, /การรับสลิปเข้าคิวเป็นเพียงการรับหลักฐาน/);
  assert.match(html, /searchParams\.set\('mmd_worker_view','existing'\)/);
  assert.match(html, /review-queue/);
  assert.match(html, /proof-detail/);
  assert.match(html, /v1\/admin\/payments\/evidence\?proof_id=/);
  assert.match(html, /image\/\*,application\/pdf/);
  assert.match(html, /mmd_worker_view','existing'/);
  assert.match(html, /บันทึกปัญหาข้อมูล/);
  assert.match(html, /ปฏิเสธหลักฐาน/);
  assert.match(html, /v1\/admin\/payments\/review/);
  assert.match(html, /payments-worker/);
  assert.match(html, /credentials:'include',cache:'no-store'/);
  assert.match(html, /เปิดตรวจ/);
  assert.match(html, /Proof ID ที่ระบุไม่อยู่ในคิว/);
  assert.doesNotMatch(html, /\.innerHTML\s*=/);
  const fontUrls = [...html.matchAll(/https?:\/\/[^"\s)]+/g)].map(match => match[0]);
  assert.deepEqual(fontUrls, [
    "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2",
    "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2",
    "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd5cdf166a1e9e45b98_LINESeedSansTH_W_XBd.woff2",
  ]);
  assert.match(response.headers.get("content-security-policy"), /font-src https:\/\/cdn\.prod\.website-files\.com;/);
  assert.doesNotMatch(html, /<iframe\b|<script[^>]+src=/i);
});

test("queue view safely renders backend values and deep-links into the existing review flow", async () => {
  class Element {
    constructor(tag = "div") { this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.value = ""; this.hidden = false; this.href = ""; this.className = ""; this._text = ""; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = [...children]; }
    addEventListener(name, callback) { this.listeners[name] = callback; }
    click() { return this.listeners.click?.(); }
  }
  const ids = ["member-context","member-context-email","member-context-package","member-context-preview","member-context-status","slip-type","type-member","type-job","type-help","suggestion-refresh","suggestion-status","suggestion-list","binding-jobs","binding-job","binding-stage","binding-preview","binding-status","binding-checked","binding-reason","binding-save","extract-slip", "extract-status","upload-panel", "upload-form", "upload-submit", "upload-status", "upload-file", "upload-source", "upload-stage", "upload-job", "queue-scope", "q-status", "q-list", "search", "status-filter", "stage-filter", "channel-filter", "refresh", "proof-detail", "detail-grid", "evidence-view", "detail-title", "detail-note", "continue-review", "decision-reason", "decision-confirm", "decision-prompt", "decision-status", "confirm-decision", "cancel-decision", "log-issue", "reject-proof"];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id === "q-list" ? "div" : "input")]));
  const calls = [];
  let extractionFails = false;
  const malicious = "<img src=x onerror=alert(1)>";
  const response = {
    ok: true,
    items: [{
      proof_id: "proof_fixture_1", client_display: malicious, status: "pending", payment_stage: "deposit",
      source_channel: "line_ofc", evidence_amount_thb: 2500, expected_amount_thb: 2500,
      session_id: "session_fixture_1", received_at: "2026-10-20T10:00:00Z", payment_ref: "ref_fixture_1",
    }],
  };
  const document = {
    getElementById(id) { return elements[id]; },
    createElement(tag) { return new Element(tag); },
  };
  class FakeOption extends Element { constructor(label, value) { super("option"); this.textContent = label; this.value = value; } }
  const html = await handleMoneyControlWorkerHome(new Request("https://mmdbkk.com/internal/admin/payments?proof_id=proof_fixture_1")).text();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  vm.runInNewContext(script, {
    document,
    location: { href: "https://mmdbkk.com/internal/admin/payments?proof_id=proof_fixture_1", origin: "https://mmdbkk.com" },
    URL,
    URLSearchParams,
    Date,
    Set,
    Option: FakeOption,
    fetch: async (...args) => { calls.push(args); if(String(args[0]).includes('view=recent_jobs'))return {ok:true,json:async()=>({ok:true,jobs:[{session_id:'suggested-job',client_record_id:'client',customer_name:malicious,model_name:'MODEL',job_date:'2026-10-25',payments:[{payment_ref:'request',payment_stage:'final',expected_amount_thb:12500,state:'waiting_proof',has_evidence:false}]}]})}; if(String(args[0]).includes('view=bind_session'))return {ok:true,json:async()=>({ok:true,session_id:'suggested-job',payment_stage:'final',remaining_amount_thb:12500,snapshot:'test'})}; if(args[1]?.body && JSON.parse(args[1].body).action === 'extract_evidence') return {ok: !extractionFails, json: async()=>extractionFails?{ok:false,error:'payment_evidence_sha_mismatch'}:{ok:true,result:{amount_thb:12500,paid_at:'2026-10-25T13:07:00Z'},money_truth_changed:false}}; return calls.length === 1 ? { ok: true, json: async () => response } : calls.length === 2 ? { ok: false } : { ok: true, json: async () => ({ ok: true, decision: "issue" }) }; },
    crypto: { randomUUID: () => "fixture-idempotency-key" },
    addEventListener() {},
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "/v1/admin/payments/review-queue?limit=100&include_context=1&proof_id=proof_fixture_1");
  assert.equal(calls[0][1].credentials, "include");
  assert.equal(calls[0][1].cache, "no-store");
  assert.equal(calls[1][0], "/v1/admin/payments/evidence?proof_id=proof_fixture_1");
  assert.equal(calls[1][1].credentials, "include");
  assert.equal(calls[1][1].cache, "no-store");
  const link = elements["q-list"].children[0];
  assert.equal(link.tagName, "a");
  assert.equal(link.href, "/internal/admin/payments?proof_id=proof_fixture_1&session_id=session_fixture_1");
  assert.ok(link.textContent.includes(malicious));
  assert.equal(link.children[0].children[0].textContent, malicious);
  assert.equal(elements["proof-detail"].hidden, false);
  assert.equal(elements["member-context"].hidden, true, "existing service job must not offer a direct membership receipt");
  assert.equal(elements["continue-review"].href, "/internal/admin/payments?proof_id=proof_fixture_1&session_id=session_fixture_1&mmd_worker_view=existing");
  assert.match(elements["detail-grid"].textContent, /2,500\.00 บาท/);
  assert.match(elements["q-status"].textContent, /แสดง 1 จาก 1/);
  elements["decision-reason"].value = "ยอดอ้างอิงไม่ตรง";
  elements["log-issue"].listeners.click();
  assert.equal(elements["decision-confirm"].hidden, false);
  await elements["confirm-decision"].listeners.click();
  assert.equal(calls[2][0], "/v1/admin/payments/review");
  assert.equal(calls[2][1].method, "POST");
  assert.equal(calls[2][1].headers["Idempotency-Key"], "fixture-idempotency-key");
  assert.deepEqual(JSON.parse(calls[2][1].body), { proof_id: "proof_fixture_1", decision: "issue", admin_reason: "เหตุผลผู้ดูแล: ยอดอ้างอิงไม่ตรง", idempotency_key: "fixture-idempotency-key" });
  assert.match(elements["decision-status"].textContent, /บันทึกปัญหาแล้ว/);
  await elements['extract-slip'].listeners.click();
  assert.deepEqual(JSON.parse(calls.findLast(c=>c[1]?.body&&JSON.parse(c[1].body).action==='extract_evidence')[1].body),{action:'extract_evidence',proof_id:'proof_fixture_1'});
  assert.match(elements['extract-status'].textContent,/12,500.00/);
  assert.match(elements['detail-grid'].textContent,/20 ต.ค. 2569 17:00:00 น. [(]เวลาไทย[)]/);
  for(const id of ['detail-grid','extract-status']){
    assert.match(elements[id].textContent,/25 ต.ค. 2569 20:07:00 น. [(]เวลาไทย[)]/);
    assert.doesNotMatch(elements[id].textContent,/T13:07:00Z/);
  }
  assert.match(elements['extract-status'].textContent,/ยังไม่ได้บันทึกหรือยืนยันเงินเข้า/);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(elements['suggestion-list'].children.length,1);
  const candidate=elements['suggestion-list'].children[0];
  assert.match(candidate.textContent,/ยอดตรง/);
  assert.ok(candidate.textContent.includes(malicious));
  candidate.click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(elements['binding-job'].value,'suggested-job');
  assert.equal(elements['binding-stage'].value,'final');
  assert.equal(elements['binding-checked'].checked,false);
  assert.ok(calls.some(c=>String(c[0]).includes('view=bind_session')));
  assert.equal(calls.filter(c=>c[1]?.body&&JSON.parse(c[1].body).action==='bind_session').length,0);
  extractionFails=true;
  await elements['extract-slip'].listeners.click();
  assert.match(elements['extract-status'].textContent,/อ่านสลิปไม่สำเร็จ/);
  assert.doesNotMatch(elements['extract-status'].textContent,/12,500/);
  assert.equal(elements['extract-slip'].disabled,false);

});

test("HEAD returns headers without a page body", async () => {
  const response = handleMoneyControlWorkerHome(new Request("https://mmdbkk.com/internal/admin/payments?mmd_worker_view=home", { method: "HEAD" }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

async function sessionUI(payload, code = 200, query = '?session_id=sess_old', scan) {
  const elements = new Map(), calls = [];
  class Element {
    constructor(){this.children=[];this.dataset={};this.listeners={};this.value='';this.hidden=false;this.textContent='';}
    append(...values){this.children.push(...values)}
    replaceChildren(...values){this.children=values}
    addEventListener(name,fn){this.listeners[name]=fn}
  }
  const document={getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement(){return new Element()}};
  const html=await handleMoneyControlWorkerHome(new Request("https://mmdbkk.com/internal/admin/payments?mmd_worker_view=home")).text();
  for(const match of html.matchAll(/id="([^"]+)"/g))document.getElementById(match[1]);
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],{document,URL,Date,Set,FormData,AbortController,setTimeout,clearTimeout,Option:class extends Element{constructor(label,value){super();this.value=value}},location:{href:'https://mmdbkk.com/internal/admin/payments'+query,origin:'https://mmdbkk.com'},fetch:async(url,options)=>{calls.push({url,options});if(scan&&options.method==="POST")return scan(JSON.parse(options.body));return {ok:code===200,status:code,json:async()=>String(url).includes('view=recent_jobs')?{ok:true,jobs:payload.jobs}:payload}},addEventListener(){}});
  await new Promise(resolve=>setTimeout(resolve,0));
  return {elements,calls};
}
test('session page sends exact job filter and offers an upload only after complete lookup',async()=>{
  const f=await sessionUI({ok:true,scope:'session',session_id:'sess_old',items:[]});
  assert.equal(new URL(f.calls[0].url,'https://mmdbkk.com').searchParams.get('session_id'),'sess_old');
  assert.equal(f.elements.get('upload-panel').hidden,false);
  assert.match(f.elements.get('upload-job').textContent,/sess_old/);
  assert.match(f.elements.get('q-status').textContent,/ยังไม่มีสลิปที่รอตรวจ.*100%/);
  assert.equal(f.calls.length,1);
});
test('errors, invalid response and old API without session support never show false empty state',async()=>{
  for(const [payload,code] of [[null,200],[{ok:true},200],[{ok:true,items:[]},200],[{ok:false},503],[{ok:false},401]]){
    const f=await sessionUI(payload,code);
    assert.equal(f.elements.get('upload-panel').hidden,true);
    assert.equal(f.elements.get('q-status').dataset.kind,'error');
    const message=f.elements.get('q-status').textContent;
    f.elements.get('search').listeners.input();
    assert.equal(f.elements.get('q-status').textContent,message);
    assert.doesNotMatch(message,/ยังไม่มีสลิป/);
  }
});
test('upload preserves job context and uses existing authenticated intake without approving money',async()=>{
  const f=await sessionUI({ok:true,scope:'session',session_id:'sess_old',items:[],proof_id:'proof_uploaded'});
  f.elements.get('upload-file').files=[new Blob(['test'],{type:'image/png'})];
  f.elements.get('upload-source').value='line_ofc';f.elements.get('upload-stage').value='deposit';
  await f.elements.get('upload-form').listeners.submit({preventDefault(){}});
  const post=f.calls.find(c=>c.options.method==='POST');
  assert.equal(post.url,'/studio/api/payments/slip-intake');
  assert.equal(post.options.credentials,'include');
  assert.equal(post.options.body.get('session_id'),'sess_old');
  assert.equal(post.options.body.get('payment_stage'),'deposit');
  assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
});

test('mixed inbox keeps equal amounts as suggestions and isolates customer conflicts',async()=>{
  const payment={state:'waiting_proof',has_evidence:false,payment_stage:'deposit',payment_ref:'p',expected_amount_thb:3000};
  const jobs=['A','B','C'].map(id=>({session_id:id,model_name:'Model '+id,client_record_id:id==='C'?'other':'client',payments:[payment]}));
  const slip={channel:'line_ofc',client_record_id:'client',evidence_amount_thb:3000,payment_stage:'deposit'};
  const {elements,calls}=await sessionUI({ok:true,jobs,items:[
    {...slip,proof_id:'line'},
    {...slip,proof_id:'conflict',customer_display_state:'conflict'},
    {...slip,proof_id:'web',channel:'web',customer_display_state:'matched',verified_customer_display:'Customer',session_id:'webjob',model_name:'Tinn F',job_date:'2026-12-13',customer_aliases:['Old Name']}
  ]},200,'');
  const read=e=>e.textContent+e.children.map(read).join('');
  const rows=elements.get('q-list').children;
  assert.match(read(rows[0]),/LINE OFC.*ยังไม่ผูกงาน.*Model A.*Model B/);
  assert.doesNotMatch(read(rows[0]),/Model C/);
  assert.doesNotMatch(rows[0].href,/session_id/);
  assert.doesNotMatch(read(rows[1]),/Model [ABC]/);
  assert.match(read(rows[2]),/Customer.*หน้าเว็บ.*Tinn F.*2026-12-13/);
  const filter=elements.get('match-filter'),search=elements.get('search');
  filter.value='check';filter.listeners.change();
  assert.equal(elements.get('q-list').children.length,2);
  filter.value='';search.value='oldname';search.listeners.input();
  assert.equal(elements.get('q-list').children.length,1);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>!c.options.body));
});

const pendingSlip = id => ({
  proof_id:id,reviewable:true,evidence_type:'image',evidence_preview_url:'/private',
  session_id:'sess_1',payment_ref:'ref_1',client_record_id:'client1',customer_display_state:'matched',
  context_loaded:true,can_approve:true,evidence_amount_thb:1500,expected_amount_thb:1500,
  paid_at:'2026-12-19T10:00:00Z',channel:'line_ofc',context_issues:[]
});
const scanResponse = (body,overrides={})=>({ok:true,status:200,json:async()=>({
  ...body,ok:true,precheck:{status:'clear',complete:true,duplicate_count:0,matches:[]},
  extraction:{amount_thb:1500,paid_at:pendingSlip().paid_at},amount_matches_record:true,
  money_truth_changed:false,evidence_changed:false,...overrides
})});
const contentOf = el=>el.textContent+el.children.map(contentOf).join('');
test('inbox checks five recent proofs, continues on request and never submits settlement',async()=>{
  const items=Array.from({length:7},(_,i)=>pendingSlip('p'+i));
  const {calls,elements}=await sessionUI({ok:true,items},200,'',body=>scanResponse(body));
  assert.equal(calls.length,6);
  assert.match(elements.get('scan-label').textContent,/5 \/ 7.*รอตรวจ 2/);
  await elements.get('scan-next').listeners.click();
  assert.equal(calls.length,8);
  assert.match(elements.get('scan-label').textContent,/ข้อมูลตรง 7/);
  for(const [i,c] of calls.slice(1).entries()){
    assert.equal(c.url,'/v1/admin/payments/review');
    assert.deepEqual(JSON.parse(c.options.body),{action:'precheck_evidence',proof_id:'p'+i});
  }
});
test('duplicates, discrepancies and incomplete scans stay visible without approving or binding',async()=>{
  const overrides=[{}, {precheck:{status:'duplicate',complete:true,duplicate_count:1,matches:[{channel:'web',proof_id:'existing'}]}},
    {amount_matches_record:false,extraction:{amount_thb:1550}}, {precheck:{complete:false}}, {proof_id:'other'}];
  const items=overrides.map((_,i)=>pendingSlip(String(i)));
  items.push({...pendingSlip('bad'),customer_display_state:'conflict'}, {...pendingSlip('recovery'),settlement_recovery:true});
  const {elements,calls}=await sessionUI({ok:true,items},200,'',b=>scanResponse(b,overrides[Number(b.proof_id)]));
  assert.equal(calls.length,6);
  elements.get('focus-issues').listeners.click();
  const list=elements.get('q-list');
  assert.equal(list.children.length,6);
  assert.match(contentOf(list),/หน้าเว็บ · existing/);
  assert.match(contentOf(list),/ไม่ตรงกับรายการ/);
  assert.doesNotMatch(contentOf(list),/รอยืนยันเงินเข้า/);
  elements.get('focus-issues').listeners.click();
  assert.equal(list.children.length,7);
});
test('rate limit stops the batch and scoped views do not run auto scans',async()=>{
  const items=[pendingSlip('one'),pendingSlip('two')];
  const {calls,elements}=await sessionUI({ok:true,items},200,'',()=>({ok:false,status:429}));
  assert.equal(calls.length,2);
  assert.match(elements.get('scan-label').textContent,/รอตรวจ 1/);
  const scoped=await sessionUI({ok:true,scope:'session',session_id:'sess_1',items},200,'?session_id=sess_1');
  assert.equal(scoped.calls.length,1);
});
test('missing amount uses OCR to find a job but never silently assigns the proof',async()=>{
  const item={...pendingSlip('line1'),session_id:'',payment_ref:'',evidence_amount_thb:null,payment_stage:'deposit'};
  const jobs=['client1','other'].map(id=>({client_record_id:id,session_id:'sess_'+id,model_name:'Model '+id,
    payments:[{payment_ref:'p'+id,state:'waiting_proof',has_evidence:false,payment_stage:'deposit',expected_amount_thb:1500}]}));
  const {elements,calls}=await sessionUI({ok:true,items:[item],jobs},200,'',body=>scanResponse(body,{amount_matches_record:null}));
  const [row]=elements.get('q-list').children;
  assert.match(contentOf(row),/อ่านได้.*Model client1/);
  assert.doesNotMatch(contentOf(row),/Model other/);
  assert.doesNotMatch(row.href,/session_id/);
  assert.equal(calls.filter(c=>c.options.body).length,1);
});
test('one missing proof does not stop the rest and a wrong transfer time is flagged',async()=>{
  const {calls,elements}=await sessionUI({ok:true,items:[pendingSlip('missing'),pendingSlip('late')]},200,'',
    b=>b.proof_id==='missing'?{ok:false,status:404}:scanResponse(b,{extraction:{amount_thb:1500,paid_at:'2026-12-19T19:00:00Z'}}));
  assert.equal(calls.length,3);
  assert.match(contentOf(elements.get('q-list')),/ตรวจใบนี้ไม่ได้.*ตรวจวันและเวลาโอน/);
  assert.match(elements.get('scan-label').textContent,/ข้อมูลตรง 0/);
});

test('receipt totals filter the original queue and exclude settled work',async()=>{
  const items=['signup','renewal','deposit','final','unresolved','deposit','signup'].map((slip_category,i)=>({
    ...pendingSlip('receipt'+i),slip_category,pending_cents:150000,settlement_recovery:i===6
  }));
  const {elements,calls}=await sessionUI({ok:true,items},200,'',body=>scanResponse(body));
  const box=elements.get('slip-totals');
  const tile=key=>box.children.find(el=>el.dataset.key===key);
  assert.match(contentOf(tile('signup')), /สมัครสมาชิก · 1 ใบ/);
  assert.match(contentOf(tile('deposit')), /3,000/);
  tile('renewal').listeners.click();
  assert.equal(elements.get('q-list').children.length,1);
  assert.match(elements.get('q-list').children[0].href,/receipt1/);
  tile('renewal').listeners.click();
  assert.equal(elements.get('q-list').children.length,7);
  assert.ok(calls.slice(1).every(c=>JSON.parse(c.options.body).action==='precheck_evidence'));
});

test("manual review alerts use the recorded category, protected link and durable deduplication", async () => {
  const { drainAdminSlipAlerts } = await import("../src/payment-review-runtime.js");
  const { queuePurpose } = await import("../../shared/payment-proof-ops-summary.mjs");
  const item = {customer_display_state:"matched", recorded_purpose:"signup"};
  assert.equal(queuePurpose(item),"signup");
  assert.equal(queuePurpose({...item,receipt_purpose:"renewal"}),"unresolved");
  assert.equal(queuePurpose({...item,customer_display_state:"missing"}),"unresolved");
  assert.equal(queuePurpose({...item,recorded_purpose:"final"}),"unresolved");
  const now = Date.now(), journal = new Map(), sent = [];
  const proof = {id:"rec12345678901234",createdTime:new Date(now).toISOString(),fields:{
    proof_id:"OWNER-LINE-20261220-ABCDEF123456",status:"pending",amount_thb:2999,
    "ประเภทหลักฐาน":"สมัครสมาชิก",Client:["rec12345678901235"],note:"private fixture"
  }};
  const env = {
    AIRTABLE_API_KEY:"fixture",AIRTABLE_BASE_ID:"fixture",AIRTABLE_TABLE_PAYMENT_PROOFS:"proofs",
    TELEGRAM_CHAT_ID:"fixture",AUTH_SERVICE_ADMIN_TO_TELEGRAM:"fixture",
    TELEGRAM_ROUTER:{async fetch(request){
      sent.push(await request.json());return Response.json({ok:true,telegram:{ok:true}});
    }},
    LINE_SLIP_EVIDENCE:{
      async list(){return {objects:[]}},
      async get(key){return journal.has(key)?{etag:"etag",text:async()=>journal.get(key)}:null},
      async put(key,data){journal.set(key,data);return {etag:"etag"}},
      async delete(key){journal.delete(key)}
    },
    AIRTABLE_HTTP:{async fetch(request){
      const path=new URL(request.url).pathname;
      assert.equal(request.method,"GET");
      return Response.json({records:path.endsWith("/proofs")?[proof]:path.endsWith("/tblVv58TCbwh5j1fS")?
        [{id:"rec12345678901235",fields:{"Client Name":"A & B"}}]:[]});
    }}
  };
  await drainAdminSlipAlerts(env,now);
  await drainAdminSlipAlerts(env,now+300000);
  assert.equal(sent.length,1);
  assert.match(sent[0].text,/proof_id=OWNER-LINE-/);
  assert.match(sent[0].text,/สมัครสมาชิก/);
  assert.match(sent[0].text,/A &amp; B/);
  assert.doesNotMatch(sent[0].text,/private fixture/);
  assert.equal(sent[0].message_thread_id,20);
  proof.fields.proof_id="OWNER-LINE-20261220-ABCDEF123457";
  proof.fields.status="verified";
  await drainAdminSlipAlerts(env,now);
  proof.fields.status="pending";
  await drainAdminSlipAlerts(env,now+3600000);
  assert.equal(sent.length,1);
});

test("bound pending proof shows the job and outstanding stage after reload without a second bind", async () => {
  const row = {...pendingSlip("bound"), status:"pending", payment_stage:"final", slip_category:"final",
    session_binding:{bound:true}, receipt_job_linked:true, model_name:"Test Model",
    has_private_image:false, can_approve:false, expected_amount_thb:null,
    context_issues:["canonical_payment_context_missing"]};
  const {elements,calls}=await sessionUI({ok:true,items:[row]},200,"?proof_id=bound");
  for(const line of [elements.get("detail-note").textContent,contentOf(elements.get("q-list"))]){
    assert.match(line,/ผูกงานแล้ว · ยอดคงเหลือ/);
    assert.match(line,/Test Model/);
    assert.match(line,/รอตรวจ/);
    assert.doesNotMatch(line,/🔴|ยังไม่ทราบประเภท|ตรวจชื่อลูกค้า/);
  }
  assert.equal(elements.get("job-suggest").hidden,true);
  assert.equal(elements.get("job-bind").hidden,true);
  assert.equal(calls.length,1);
});

test("separated payout images stay read-only outside receipt totals and scan requests",async()=>{
  const separated_proofs=[{proof_id:"line_a",direction:"outgoing",payout_group:1,amount_thb:9000,model_name:"Test A",has_image:true},
    {proof_id:"line_b",direction:"outgoing",payout_group:1,amount_thb:9000},{proof_id:"line_c",direction:"review"}];
  for(const query of ["","?proof_id=line_a"]){
    const {elements,calls}=await sessionUI({ok:true,items:[],separated_proofs},200,query);
    const box=elements.get("separated-proofs");
    assert.match(contentOf(box),/เงินออก 2 ใบ \(1 รายการ\) · รอตรวจทิศทาง 1 ใบ/);
    assert.equal(contentOf(box).match(/9,000/g)?.length,1);
    assert.equal(box.open,Boolean(query));
    assert.equal(elements.get("q-list").children.length,0);
    assert.equal(elements.get("proof-detail").hidden,true);
    assert.doesNotMatch(contentOf(elements.get("slip-totals")),/9,000/);
    assert.equal(calls.length,1);
  }
});

test("Money Control owner receipt needs one exact proof_id, a confirm step and a read-back receipt", async () => {
  const html = await handleMoneyControlWorkerHome(new Request("https://mmdbkk.com/internal/admin/payments?proof_id=p1")).text();
  assert.match(html, /params\.getAll\('proof_id'\)/);
  assert.match(html, /proofIds\.length===1&&/);
  assert.match(html, /id="owner-dialog"/);
  assert.match(html, /ตรวจสอบก่อนรับเงิน/);
  // owner_receive is sent only from the dialog confirm handler, never from the first button
  const first = html.indexOf("ownerButton?.addEventListener('click'");
  const confirm = html.indexOf("ownerConfirm?.addEventListener('click'");
  assert.ok(first > 0 && confirm > first);
  assert.doesNotMatch(html.slice(first, confirm), /bindingApi\('\/v1\/admin\/payments\/review'/);
  assert.match(html.slice(confirm), /bindingApi\('\/v1\/admin\/payments\/review',\{action:plan\.action/);
  assert.match(html, /membership_write_through|write\?\.status==='materialized'/);
  assert.match(html, /ลิงก์ Proof ID ไม่ชัดเจน/);
  assert.match(html, /wanted!==got/);
  assert.match(html, /ไม่ตรงกับที่ตรวจ/);
});

test('web scans compare Bangkok days and use image time only for absent dates',async()=>{
  const dates=['2026-12-20',null,'2026-12-19','2026-12-20T00:01:00+07:00','invalid'];
  const items=dates.map((paid_at,i)=>({...pendingSlip(String(i)),channel:'web_pay',paid_at,pending_cents:150000}));
  const {elements}=await sessionUI({ok:true,items},200,'',b=>scanResponse(b,{
    extraction:{amount_thb:1500,paid_at:'2026-12-19T17:00:00Z'}}));
  assert.match(elements.get('scan-label').textContent,/ข้อมูลตรง 2/);
  const queue=contentOf(elements.get('q-list'));
  assert.match(queue,/โอนตามรูป 20 ธ.ค. 2569 00:00:00/);
  assert.match(queue,/วันที่โอน 20 ธ.ค. 2569(?! [0-9])/);
  assert.match(queue,/โอน 20 ธ.ค. 2569 00:01:00/);
  assert.equal(items[1].paid_at,null);
  assert.match(contentOf(elements.get('slip-totals')),/3,000[.]00 บาท.*ไม่รวมยอด 3 ใบ/);
});
test('missing image timestamp and undated LINE slips remain under review',async()=>{
  const items=[{...pendingSlip('web'),channel:'web_pay',paid_at:null},{...pendingSlip('line'),paid_at:null}];
  const {elements}=await sessionUI({ok:true,items},200,'',b=>scanResponse(b,b.proof_id==='web'
    ?{extraction:{amount_thb:1500,paid_at:''}}:{}));
  assert.match(elements.get('scan-label').textContent,/ข้อมูลตรง 0/);
});
