// Offline: node --experimental-global-webcrypto --test scripts/kenji-3532-qa/owner-replay.test.mjs
// These are exact delta modules, not a second Worker entry. The other imports
// of staging-bridge.mjs are inherited from the pinned staging version only.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {randomBytes,createHash} from "node:crypto";
import {ownerQaPanel, PANEL} from "./owner-qa-3532.mjs";
import {reviewPerQa} from "./qa-reader-3532.mjs";
import {recordManualNotice,readNoticeLedger,prepareNotice,reserveNotice,deliverNoticeOnce}
  from "../../shared/payment-notification-outbox.mjs";

const hash=v=>createHash("sha256").update(v).digest("hex");
const uid="U"+randomBytes(16).toString("hex");
const url="https://owner-qa.invalid", path="/v1/admin/kenji/control/messages/membership/review";
const role={role:"owner",id:"owner-fixture",authenticated:true};
const id = c=>"rec"+c.repeat(14);
test.beforeEach(t=>{
  const net=t.mock.method(globalThis,"fetch",()=>{throw Error("network forbidden")});
  t.after(()=>assert.equal(net.mock.callCount(),0));
});
test("staging-only delta: unchanged module hashes and no delivery API",()=>{
  const read=name=>readFileSync(new URL(name,import.meta.url));
  const pins=JSON.parse(read("delta.json"));
  assert.deepEqual([pins.worker,pins.version,pins.scope,pins.lock,pins.release_ready,pins.model_enabled],
    ["mmd-isolated-qa-staging","3da3435f-81b4-4188-a8c7-2f2f932fd2ad","local-only","SEND_LOCKED",false,false]);
  assert.equal(pins.reversed,pins.baseline);
  assert.equal(pins.baseline,"f4688ef00590c9a3d8a5571e4cf1ea993bdfa9278463ac626cb9e9bb0cdbf652");
  for(const name of ["owner-qa-3532.mjs","qa-reader-3532.mjs","staging-bridge.mjs"]){
    const bytes=read(name);
    assert.equal(hash(bytes),pins.sha256[name]);
    assert.doesNotMatch(bytes.toString(),/api\.line\.me|api\.openai\.com|\.put(?:\?\.)?\(|\.delete\(|membership\/send|record_manual|deliverNoticeOnce|prepareNotice|approveNotice/);
  }
});

// Fake Owner boundary, QA-only storage and OA history. No real user IDs,
// credentials, account exports or a production fallback.
function setup(t,{uid,ref}){
  const item = {oa:"@mmdprive",line_user_id:uid,member:id("m"),client:id("c")};
  const client = "qa-private-line-second-fixture";
  const accountKey = hash("kenji-cta/checkout/v2:"+hash(uid));
  const key = "qa/membership-oa-review/v1/"+accountKey+"/"+ref+".json";
  const link = hash(JSON.stringify(["kenji-oa-qa/v1",uid,client]));
  const raw = JSON.stringify({
    schema:"mmd.kenji.qa.membership-oa-review.v1",environment:"isolated-qa",synthetic:true,scope:"membership_review_only",
    accountKey,qa_link_sha256:link,payment_ref:ref,model_enabled:false,send_enabled:false,
    apply_entitlement:false,settle_payment:false,manual_history_verified:false,tags_verified:false,
    payment:{fields:{payment_ref:ref,"Payment Reference":ref,"Payment Status":"Paid","Verification Status":"Verified",
      "Package Code":"premium",Client:[item.client],Member:[item.member]}},
    entitlement:{fields:{entitlement_id:"qa-only-"+ref,payment_ref:ref,source_ref:"payment:"+ref,package_code:"premium",
      capability:"private_premium",access_status:"active",member_status:"active",member_lifecycle_status:"active",
      client:[item.client],member:[item.member],start_at:"2025-01-01T00:00:00.000Z",updated_at:"2025-01-01T00:00:00.000Z",
      expire_at:"2099-01-01T00:00:00.000Z"}},
  });
  const state = {writes:0,sends:0,models:0,reads:0,tags:[],observed:["#Test"],attempts:[]};
  const thread="room-fixture", incoming="990000000000000001";
  const scopes = new Map();
  const feed = {
    async readOwnerObservation(scope) {
      scopes.set(scope.read_id,scope);
      return {...scope,source:"owner_oa_manager",owner_verified:true,sender_oa:item.oa,provider:"qa",sender_provider:"qa",
        checked_at:Date.now(),observation:{oa:item.oa,chat_type:"direct",chat_key:thread,
        observed_at:Date.now(),incoming_ids:[incoming],tags:{chat_key:thread,values:state.observed,
          total:state.observed.length,complete:true,next_cursor:null}}};
    },
    async readMessageIndex(query) {
      const row = {oa:item.oa,provider:"qa",line_user_id:uid,source:"line",line_id:incoming,inbox_id:"line_"+incoming,
        metadata:{source_channel:"line",source_message_id:incoming,source_user_id:uid}};
      const rows = state.duplicate ? [row,row] : [row];
      return {...scopes.get(query.read_id),...query,source:"console_inbox",scope:"oa_message_ids",complete:true,
        next_cursor:null,checked_at:Date.now(),queried_ids:[incoming],rows,total:rows.length};
    },
    async readContact(scope) {
      return {...scope,source:"line_oa_live",checked_at:Date.now(),sender_oa:item.oa,sender_provider:"qa",
        identity_verified:true,owner_hold:false,contacts_complete:true,next_cursor:null,contacts:[
          {...scope,identity_source:"messaging_api_user_id",checked_at:Date.now(),next_cursor:null,spam:false,
            tags:state.tags,tag_count:state.tags.length,tags_complete:true,...state.contact}]};
    },
    async readManualHistory(scope) {
      return {...scope,source:"line_oa_live",checked_at:Date.now(),scope:"membership_result_all_attempts",
        includes_manual:true,complete:true,next_cursor:null,unresolved_count:0,
        attempts:state.attempts,total:state.attempts.length,...state.history};
    },
    async readDoNotContact() {
      return {schema:"mmd.line.dnc.v1",oa:item.oa,revision:1,coverage:"complete",
        reviewed_at:new Date().toISOString(),entries:[],room_holds:[],...state.dnc};
    },
  };
  const staging = {QA_ENABLED:"true",PRIVATE_HANDOFF_QA:"true",LINE_KENJI_MODEL_ENABLED:"false",
    PRIVATE_QA_CLIENT_BY_SUBJECT:{[uid]:client}, QA_MEMBERSHIP_OA_EVIDENCE:feed,
    QA_STORAGE:{get:async k=>{state.reads++;return k===key ? {key,size:Buffer.byteLength(raw),text:async()=>raw} : null;},
      put(){state.writes++;throw Error("no writes");}}};
  const env = {QA_ENABLED:"true",LINE_KENJI_MODEL_ENABLED:"false",
    QA_OWNER_SESSION:{authenticate:async()=>role},QA_MEMBERSHIP_REVIEW:{inspectQa:q=>reviewPerQa(staging,q)},
    MEMBER_DASHBOARD_CHAT_WORKER:{fetch(){state.sends++;throw Error("no sends");}},
    KENJI_AI_WORKER:{fetch(){state.models++;throw Error("no model");}}};
  const run=async(opts={})=>{
    const init=opts.post?{method:"POST",headers:{"idempotency-key":crypto.randomUUID(),
      "content-type":"application/json",origin:url},body:JSON.stringify({
        action:"inspect_qa",payment_ref:opts.ref??ref,...opts.patch})}:{};
    return ownerQaPanel(new Request(url+(opts.post?path:PANEL),init),env);
  };
  t.after(()=>assert.deepEqual([state.sends,state.writes,state.models],[0,0,0]));
  return {run,state,live:staging,env};
}

test("inspection cannot accept simulator values, a sender action or a non-owner",async t=>{
  const {run,state,env}=setup(t,{uid,ref:newRef()});
  for(const patch of [{outcome:"sent"},{action:"send"},{action:"record_manual"},{payment_ref:"pay_live"}]){
    assert.equal((await run({post:true,patch})).status,400);
  }
  env.QA_OWNER_SESSION={authenticate:async()=>({...role,role:"staff"})};
  assert.equal((await run()).status,403);
  assert.equal((await run({post:true})).status,403);
  assert.equal(state.reads,0);
});

const newRef=()=>"pay_qaonly_"+randomBytes(8).toString("hex");
const owner=hash("mock-owner");
const member="rec"+"m".repeat(14), client="rec"+"c".repeat(14);
const recipient=hash(JSON.stringify(["@mmdprive",uid,member,client]));
const noticeId=ref=>hash("membership-result:@mmdprive:"+ref);
const results={MANUAL_SENT:"sent",MANUAL_FAILED:"failed",MANUAL_UNKNOWN:"unknown"};

// One shared journal for the three references, not a new database per result.
// Implement conditional R2 writes only in memory. Never import a live binding.
function mockJournal(){
  const data=new Map(),writes=new Map();
  return {
    async get(key){
      const item=data.get(key);
      return item ? {key,etag:item.etag,size:Buffer.byteLength(item.raw),text:async()=>item.raw} : null;
    },
    async put(key,raw,{onlyIf}){
      assert.match(key,/^payment-notifications\/v1\/owner-membership-line\/(receipts\/[0-9a-f]{64}\.json|previews\/[0-9a-f]{64})$/);
      const old=data.get(key);
      if(onlyIf.etagDoesNotMatch==="*"){ if(old)return null; }
      else {assert.ok(onlyIf.etagMatches);if(old?.etag!==onlyIf.etagMatches)return null;}
      const etag=crypto.randomUUID();
      data.set(key,{raw,etag}); writes.set(key,1+(writes.get(key)||0));
      return {etag};
    },
    receiptWrites:id=>writes.get("payment-notifications/v1/owner-membership-line/receipts/"+id+".json")||0,
  };
}

// Execute the UI's actual script. Each review still goes through the QA
// inspector and the QA reader, not a hardcoded mock response.
const labels={sent:"ส่งสำเร็จตามที่เจ้าหน้าที่บันทึก · ไม่ยืนยันว่าลูกค้าได้รับ · ห้ามส่งซ้ำ",
  failed:"ส่งไม่สำเร็จ · ห้ามส่งซ้ำ",unknown:"ไม่ทราบผล ห้ามส่งซ้ำ"};
async function view(run,ref,history,outcome){
  const page=await run();
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/SEND_LOCKED · Model OFF/);
  assert.doesNotMatch(html,/membership\/send|record_manual|approveNotice/);
  const output={},button={disabled:true};
  const form={dataset:{review:html.match(/data-review="([^"]+)"/)[1]},
    elements:{ref:{value:ref}},querySelector:()=>button};
  const requests=[];
  const fetch=async(route,options)=>{
    assert.equal(route,"/v1/admin/kenji/control/messages/membership/review");
    assert.equal(options.method,"POST");
    assert.deepEqual(JSON.parse(options.body),{action:"inspect_qa",payment_ref:ref});
    const response=await run({post:true,ref});
    requests.push(await response.clone().json());
    return response;
  };
  vm.runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1],
    {document:{querySelector:n=>({form,output,button})[n]},crypto,fetch});
  const submit=()=>form.onsubmit({preventDefault(){}});
  await Promise.all([submit(),submit()]);
  assert.equal(requests.length,1);
  await submit();
  assert.equal(requests.length,2);
  for(const data of requests){
    assert.deepEqual([data.qa_fixture,data.identity,data.manual_ledger?.history,data.manual_ledger?.hold,
      data.lock,data.send_enabled,data.review,data.until],["matched","verified",history,true,"SEND_LOCKED",false,undefined,undefined]);
    assert.equal(data.manual_ledger.outcome,outcome);
    for(const key of [uid,ref,member,client])assert.ok(!JSON.stringify(data).includes(key));
  }
  const line=output.textContent.split("\n").at(-1);
  assert.equal(line,"ประวัติส่งมือ: "+(outcome===null?"หลักฐานไม่ครบ · ปิดการส่ง":labels[outcome]));
}

test("Owner simulator: three separate refs; one result per ref; no review, network or writes",async t=>{
  const ref=newRef(),{run,state}=setup(t,{uid,ref});
  const page=await run();
  assert.equal(page.status,200);
  const html=await page.text();
  assert.match(html,/<\/form>[\s\S]*<section id="simulator"/);
  assert.match(html,/จำลองผลส่งมือ · ไม่ใช่ประวัติจริง/);
  const choices=Array.from(html.matchAll(/<button type="button" data-case="(\w+)"/g),
    match=>({dataset:{case:match[1]}}));
  assert.deepEqual(choices.map(x=>x.dataset.case),Object.keys(labels));
  const code={},mock={},fresh={},button={},output={textContent:"evidence unchanged"};
  const form={elements:{ref:{value:ref}},querySelector:()=>button};
  const simulator={querySelector:n=>({output:mock,code,"#new-case":fresh})[n],
    querySelectorAll:n=>{assert.equal(n,"[data-case]");return choices;}};
  const document={querySelector:n=>({form,output,button,"#simulator":simulator})[n]};
  let calls=0;
  vm.runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1],
    {document,crypto,fetch:()=>{calls++;throw Error("No network");}});
  const ids=new Set();
  for(const choice of choices){
    if(ids.size)fresh.onclick();
    assert.ok(choices.every(c=>c.disabled===false));
    assert.match(code.textContent,/^sim_[0-9a-f]{8}$/);
    assert.ok(!ids.has(code.textContent));ids.add(code.textContent);
    choice.onclick();
    assert.ok(choices.every(c=>c.disabled));
    for(const other of choices)other.onclick(); // bypass DOM disabled to test guard
    assert.equal(mock.textContent,"ผลจำลองเท่านั้น · "+labels[choice.dataset.case]);
    assert.equal(output.textContent,"evidence unchanged");
    assert.equal(form.elements.ref.value,ref);
  }
  assert.deepEqual([calls,state.reads,state.writes,state.sends,state.models],[0,0,0,0,0]);
  assert.equal((await run({post:true,ref:code.textContent})).status,400);
  assert.equal(state.reads,0);
});
for (const [name,mutate,history,outcome] of [
  ["incomplete page",s=>s.history={next_cursor:"more"},"incomplete",null],
  ["wrong payment_ref",s=>s.attempts[0].payment_ref=newRef(),"incomplete",null],
  ["other recipient",s=>s.attempts[0].line_user_id="U"+"z".repeat(32),"incomplete",null],
  ["Kenji is not staff",s=>s.attempts[0].channel="kenji","incomplete",null],
  ["missing row scope",s=>delete s.attempts[0].payment_ref,"prior_attempt","unknown"],
  ["missing recipient",s=>delete s.attempts[0].line_user_id,"prior_attempt","unknown"],
  ["conflicting results",s=>s.attempts.push({...s.attempts[0],result:"failed"}),"prior_attempt","unknown"],
  ["unexpected result",s=>s.attempts[0].result="pending","unknown","unknown"],
  ["explicit rejection",s=>s.attempts[0].result="rejected","prior_attempt","failed"],
]) test("manual outcome / "+name,async t=>{
  const ref=newRef(),{run,state}=setup(t,{uid,ref});
  state.attempts=[{channel:"manual",result:"sent",line_user_id:uid,payment_ref:ref}];
  mutate(state);
  await view(run,ref,history,outcome);
});

const journal=mockJournal(), seen=new Set();
for(const [outcome,status] of Object.entries(results)){
  test("new QA reference / "+outcome+": double click, concurrent claims, re-open, conflict and Kenji retry",async t=>{
    const ref=newRef(),id=noticeId(ref),proof=hash("preview:"+ref),fingerprint=hash("content:"+ref);
    assert.ok(!seen.has(ref));seen.add(ref);
    const {state,live,run}=setup(t,{uid,ref});
    const countNet=globalThis.fetch;
    const prior=await readNoticeLedger(journal,id,recipient);
    assert.equal(prior.state,"empty");
    const until=Date.now()+60000;
    assert.equal(await prepareNotice(journal,id,proof,until),true);
    const record=(value=outcome)=>recordManualNotice(journal,id,recipient,owner,value);
    const claims=await Promise.all([record(),record(),record()]);
    assert.equal(claims.filter(Boolean).length,1);
    const original=await readNoticeLedger(journal,id,recipient);
    assert.deepEqual([original.state,original.result],["owner_report",outcome]);
    assert.equal(await record(),false);
    for(const other of Object.keys(results).filter(v=>v!==outcome))assert.equal(await record(other),false);
    assert.equal(await prepareNotice(journal,id,hash(proof),until),false);
    assert.equal(await reserveNotice(journal,id,proof,fingerprint,owner),false);
    let sender=0;
    const send=async()=>{sender++;throw Error("sender forbidden")};
    assert.equal(await deliverNoticeOnce(journal,id,fingerprint,send),null);
    assert.equal(sender,0);
    assert.equal(journal.receiptWrites(id),1);
    assert.deepEqual(await readNoticeLedger(journal,id,recipient),original);

    const expected=status==="unknown"?"unknown":"prior_attempt";
    // Project only the mock journal result into the isolated history reader.
    const feed=live.QA_MEMBERSHIP_OA_EVIDENCE;
    const read=feed.readManualHistory.bind(feed);
    feed.readManualHistory=async scope=>{
      assert.equal(scope.payment_ref,ref);assert.ok(scope.line_user_id===uid);
      const claim=await readNoticeLedger(journal,noticeId(scope.payment_ref),recipient);
      state.attempts=[{channel:"manual",result:results[claim.result],line_user_id:uid,payment_ref:ref}];
      return read(scope);
    };
    await view(run,ref,expected,status);
    const replay=await Promise.all([run({post:true}),run({post:true})]);
    for(const res of replay){
      const review=await res.json();
      assert.deepEqual([review.manual_ledger.history,review.manual_ledger.hold,review.lock,
        review.send_enabled,review.reason],[expected,true,"SEND_LOCKED",false,"prior_delivery_unresolved"]);
    }
    const mismatch=await run({post:true,ref:newRef()});
    assert.equal(mismatch.status,409);
    assert.equal((await mismatch.json()).lock,"SEND_LOCKED");
    assert.deepEqual([journal.receiptWrites(id),state.writes,state.sends,state.models,countNet.mock.callCount()],
      [1,0,0,0,0]);
  });
}

for(const mode of ["Kenji reserves first","simultaneous staff and Kenji"]) {
  test(mode+": only one first claim; no automatic dispatch",async()=>{
    const id=noticeId(newRef()), proof=hash("proof:"+id), fp=hash("content:"+id);
    assert.equal(await prepareNotice(journal,id,proof,Date.now()+60000),true);
    const reserve=()=>reserveNotice(journal,id,proof,fp,owner);
    const report=()=>recordManualNotice(journal,id,recipient,owner,"MANUAL_UNKNOWN");
    const [bot,staff]=mode==="Kenji reserves first" ? [await reserve(),await report()]
      : await Promise.all([reserve(),report()]);
    if(mode==="Kenji reserves first")assert.equal(bot,true);
    assert.equal(Number(bot)+Number(staff),1);
    const first=await readNoticeLedger(journal,id,recipient);
    assert.deepEqual([first.state,first.result],
      bot?["outbox","RESERVED"]:["owner_report","MANUAL_UNKNOWN"]);
    assert.equal(await reserve(),false);
    for(const result of Object.keys(results))
      assert.equal(await recordManualNotice(journal,id,recipient,owner,result),false);
    assert.equal(journal.receiptWrites(id),1);
    assert.deepEqual(await readNoticeLedger(journal,id,recipient),first);
    assert.equal(globalThis.fetch.mock.callCount(),0);
  });
}
