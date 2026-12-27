import test from "node:test";
import assert from "node:assert/strict";
import {handleKenjiLineMemberTruth} from "../src/kenji-line-member-truth.js";
import {prepareMyMmdLifetimePointsContext, applyMyMmdLifetimePointsResponse} from "../src/my-mmd-lifetime-points.js";
import {readClientBackedHistoryResult} from "../src/member-app-client-history.js";
import {handleMemberClientCredits} from "../src/member-app-client-credits.js";
import {resolveKenjiLineLiveTruth} from "../../member-dashboard-chat-worker/src/kenji-line-live-truth.mjs";
import {resolveMembershipStatusReply} from "../../member-dashboard-chat-worker/src/kenji-membership-status-reply.mjs";

const client = "rec"+"a".repeat(14), other = "rec"+"b".repeat(14);
const memberRecord = "rec"+"m".repeat(14);
const uid = "U"+"a".repeat(32), mid = "fixture-only-member";
const opts = {includeSummary:true, inChatOnly:true};
const req = path => new Request("https://qa.invalid/api/member/app/"+path, {headers:{cookie:"__Host-mmd_liff_session=fixture"}});
async function scenario(t, mode) {
  const premium = mode==="premium" || mode==="qaPremium";
  const level = premium ? "private_premium" : "private_standard";
  const snapshot = {
    evaluated_at:new Date().toISOString(),source_status:"verified",schema_version:"my_mmd_entitlement_resolver_v1",fail_closed:true,member_blocked:mode==="blocked",
    capability_state:{active:[level],recognized:[level],grace:[],inactive:[],expiring_soon:[]},
    access:{public_service_access:true,private_visibility_envelope:level},
    entitlements:[{capability:level,lifecycle:"active",expire_at:premium?"2029-03-31":"2028-05-23"}],
  };
  const ledger = (ref,points,status,days) => ({id:ref,fields:{member_id:mid,points,transaction_status:status,
    eligible_amount_thb:100*points,payment_ref:ref,session_id:"job-"+ref,idempotency_key:"key-"+ref,
    posted_at:new Date(Date.now()-days*86400000).toISOString()}});
  const rows=[ledger("paid",premium?26:133,"posted",2)];
  if(!premium)rows.push(ledger("pending",30,"pending",1),ledger("old",15,"posted",400));
  if (mode.startsWith("carry")) {
    const base = (ref, amount, prior, days) => {
      const row = ledger(ref, Math.floor((amount+prior)/100), "posted", days);
      Object.assign(row.fields, {eligible_amount_thb:amount, prior_remainder_thb:prior,
        pool_thb:amount+prior, remainder_after_thb:(amount+prior)%100, source:"system",
        points_bucket:"base_phase1",rate_policy:"phase1_100_thb_1_pt_remainder",idempotency_key:"base_phase1:"+ref});
      return row;
    };
    rows.push(base("second",mode==="carryZero"?40:44,mode==="carryBroken"?55:60,3),
      base("first",60,0,mode==="carryTie"?3:4));
    if(mode==="carryReversed") rows.at(-2).fields.reversed_at=new Date().toISOString();
  }
  if (mode==="qaPremium" || mode==="qaStandard") {
    const carry = premium ? 50 : 4;
    const amount = rows[0].fields.points * 100 + carry;
    Object.assign(rows[0].fields, {eligible_amount_thb:amount,prior_remainder_thb:0,
      pool_thb:amount,remainder_after_thb:carry,source:"system",points_bucket:"base_phase1",
      rate_policy:"phase1_100_thb_1_pt_remainder",idempotency_key:"base_phase1:paid"});
  }
  if(mode==="ledgerLine") rows[0].fields.line_user_id="U"+"b".repeat(32);
  if(mode==="ledgerMember") rows[0].fields.Member=[other];
  const payments=rows.map(({fields:f})=>({fields:{member_id:mid,Client:[client],
    "Payment Reference":f.payment_ref,"Payment Status":"paid","Verification Status":"verified",
    session_id:f.session_id,Amount:f.eligible_amount_thb}}));
  if(mode==="duplicate") rows.push(rows[1]);
  if(mode==="wrongProof") payments[1].fields.Client=[other];
  if(mode==="wrongAmount") payments[1].fields.Amount=999;
  if(mode==="reversed") rows[1].fields.reversed_at=new Date().toISOString();
  if(mode==="ledgerOwner") rows[0].fields.member_id="other";
  const credits=premium?[]:[{id:"credit-test",fields:{
    Client:[mode==="foreignCredit"?other:client],client_record_id:client,
    Member:[memberRecord],line_user_id:uid,member_id:mode==="wrongMember"?"other":mid,
    "Original Amount THB":80,"Available Amount THB":80,"Verified Amount THB":80,
    Status:"available","Verification Source":"payment_authority","Verification Status":mode==="unverified"?"pending":"verified"}}];
  if(mode==="duplicateCredit") credits.push(credits[0]);
  if(mode==="creditLine") credits[0].fields.line_user_id="U"+"b".repeat(32);
  if(mode==="creditMember") credits[0].fields.Member=[other];
  if(mode==="creditMulti") credits[0].fields.Member=[memberRecord,other];
  if(mode==="creditClient") credits[0].fields.client_record_id=other;
  if(mode==="missingCreditClient") delete credits[0].fields.client_record_id;
  if(mode==="paymentMember") payments[0].fields.Member=[other];
  if(mode==="paymentLine") payments[0].fields.line_user_id="U"+"b".repeat(32);
  const calls=[];
  const read=async(input,init)=>{
    const r=new Request(input,init);
    const u=new URL(r.url), table=u.pathname.split("/").at(-1);
    calls.push([r.method,table]);
    if(r.method!=="GET"||!u.pathname.startsWith("/v0/fixture-base/")) throw Error("non-fixture call");
    const list=records=>Response.json({records});
    const owner={id:client,fields:{line_user_id:uid,"Client Name":"Demo"}};
    switch(table) {
      case "tblgWc5VRon5o8Mhk":return list([{id:memberRecord,fields:{line_id:mode==="memberLine"?"U"+"b".repeat(32):uid,member_id:mid,Clients:[mode==="mismatch"?other:client]}}]);
      case "tblVv58TCbwh5j1fS":return list(mode==="ambiguous"?[owner,owner]:[owner]);
      case "Clients":return list([{...owner,id:mode==="changedClient"?other:client}]);
      case "tbl5dfnwjUFMLbnWL":return list(rows);
      case "tblWGGJJOx5eBvBZJ":return list(payments);
      case "tblKvhl2zZm9yYBmT":
        if(mode==="timeout")return new Promise(()=>{});
        if(mode==="down")return Response.json({},{status:503});
        if(!u.searchParams.get("filterByFormula").includes(client))throw Error("bad filter");
        return list(credits);
      case "Payments":case "MMD%20%E2%80%94%20Console%20Inbox":return list([]);
      case "Sessions":return list([
        {id:"ok",fields:{Client:[client],job_date:"2025-04-10","Session Status":"completed"}},
        {id:"ignore",fields:{Client:[other],job_date:"2025-05-11","Session Status":"completed"}},
        {id:"future",fields:{Client:[client],job_date:"2025-06-12","Session Status":"confirmed"}}]);
      default:throw Error("unexpected table");
    }
  };
  t.mock.method(globalThis,"fetch",read);
  const env={
    AIRTABLE_BASE_ID:"fixture-base",AIRTABLE_API_KEY:"fixture-only",AIRTABLE_HTTP:{fetch:read},
    LIFF_SESSION_SECRET:"s".repeat(40),
    LIFF_IDENTITY_KV:{get:async key=>key.startsWith("liff:session:")?
      {line_user_id:uid,member_id:mode==="missing"?"":mid,member_exists:mode!=="unlinked",read_grace_only:mode==="graceRead",expires_at:Date.now()+60000,member_profile:{tier:level}}:
      {state:mode==="recovery"?"review_required":mode==="blockedRecovery"?"blocked":"reconciled"}},
    MEMBER_STATUS_RESOLVER_SECRET:"x".repeat(40),
    MEMBER_STATUS_RESOLVER:{fetch:async()=>Response.json({ok:true,data:{member_exists:true,
      member_id:mode==="missing"?"":mid,profile:{display_name:"Demo"},entitlement_snapshot:snapshot}})},
    MEMBER_PAGES_WORKER:{fetch:r=>handleKenjiLineMemberTruth(r,env)}
  };
  const truth=await resolveKenjiLineLiveTruth({env,event:{source:{userId:uid,type:"user"}},intent:"my_status"});
  const reply=resolveMembershipStatusReply(truth,opts).text;
  assert.ok(calls.every(([m])=>m==="GET"));
  for (const id of [uid,client,mid,other,"credit-test"]) assert.ok(!JSON.stringify({truth,reply}).includes(id));
  return {env,truth,reply,calls};
}
for(const mode of ["standard","premium"]) test("MY MMD and Kenji read identical verified values / "+mode,async t=>{
  const {env,truth,reply}=await scenario(t,mode);
  const request=req("points");
  const context=await prepareMyMmdLifetimePointsContext(request,env);
  const {summary}=await (await applyMyMmdLifetimePointsResponse(request,Response.json({}),context)).json();
  const {balance}=await (await handleMemberClientCredits(req("credits"),env)).json();
  const expected=mode==="premium"?[26,0,0,0]:[133,30,15,80];
  assert.deepEqual([truth.points?.active_points,truth.points?.pending_points,truth.points?.expired_points,truth.wallet?.available_thb],expected);
  assert.deepEqual([summary.confirmedBalance,summary.pendingBalance,summary.expiredBalance,balance.available],expected);
  assert.deepEqual(truth.service_history.dates,["2025-04-10"]);
  const history=await readClientBackedHistoryResult(env,uid,new Date(),{requireLinkedClient:true});
  assert.deepEqual(history.items.map(item=>item.occurredAt),truth.service_history.dates);
  assert.match(reply,mode==="premium"?/Premium.*\n.*2572.*\n.*26.*รอยืนยัน 0.*หมดอายุ 0.*เศษสะสม รอตรวจสอบ\nWallet 0 บาท/:/Standard.*\n.*2571.*\n.*133.*รอยืนยัน 30.*หมดอายุ 15.*เศษสะสม รอตรวจสอบ\nWallet 80 บาท/);
});
for(const mode of ["ambiguous","mismatch","missing","blocked","memberLine"])test("No extra reads before owner confirmation / "+mode,async t=>{
  const {reply,calls}=await scenario(t,mode);
  assert.ok(!calls.some(([,x])=>["Sessions","tblKvhl2zZm9yYBmT","tbl5dfnwjUFMLbnWL"].includes(x)));
  assert.doesNotMatch(reply,/80 บาท|133 แต้ม|รายการที่ยืนยันล่าสุด/);
});
for (const mode of ["memberLine","mismatch","missing","ambiguous","recovery","blockedRecovery","unlinked","graceRead"]) {
  test("MY MMD requires a reconciled member and one matching owner / "+mode, async t => {
    const {env,calls}=await scenario(t,mode);
    calls.length=0;
    const response=await handleMemberClientCredits(req("credits"),env);
    const wallet=await response.json();
    assert.equal(wallet.state,"checking");
    assert.equal(wallet.balance,null);
    assert.deepEqual(wallet.items,[]);
    const points=await prepareMyMmdLifetimePointsContext(req("points"),env);
    assert.equal(points.confirmedBalance,undefined);
    assert.ok(!calls.some(([,table])=>["tblKvhl2zZm9yYBmT","tbl5dfnwjUFMLbnWL"].includes(table)));
  });
}

test("A Wallet read never loads the Points or payment ledger", async t => {
  const {env,calls}=await scenario(t,"standard");
  calls.length=0;
  const wallet=await (await handleMemberClientCredits(req("credits"),env)).json();
  assert.equal(wallet.balance.available,80);
  assert.deepEqual(calls.map(([,table])=>table).sort(),["tblgWc5VRon5o8Mhk","tblVv58TCbwh5j1fS","tblKvhl2zZm9yYBmT"].sort());
});

for(const mode of ["creditLine","creditMember","creditMulti","creditClient","missingCreditClient","foreignCredit","wrongMember","down","timeout","unverified","duplicateCredit"])test("Wallet fails closed independently / "+mode,async t=>{
  const {truth,reply,env}=await scenario(t,mode);
  assert.equal(truth.points.active_points,133);
  assert.match(reply,/Wallet รอตรวจสอบ/);
  const response=await handleMemberClientCredits(req("credits"),env);
  assert.equal(response.status,503);
  const wallet=await response.json();
  assert.equal(wallet.balance,null);
  assert.deepEqual(wallet.items,[]);
  assert.equal((await prepareMyMmdLifetimePointsContext(req("points"),env)).confirmedBalance,133);
});
for(const mode of ["wrongProof","duplicate","wrongAmount","reversed"])test("Pending is isolated from spend / "+mode,async t=>{
  const {truth}=await scenario(t,mode);
  assert.equal(truth.points.active_points,133);
  assert.equal(truth.points.pending_points,mode==="reversed"?0:null);
});
test("Pending recovery preserves independently linked history only",async t=>{
  const {truth,calls}=await scenario(t,"recovery");
  assert.deepEqual(truth.service_history.dates,["2025-04-10"]);
  assert.equal(truth.points.status,"unavailable");
  assert.equal(truth.wallet.status,"unavailable");
  assert.ok(!calls.some(([,table])=>["tblKvhl2zZm9yYBmT","tbl5dfnwjUFMLbnWL"].includes(table)));
});
test("Owner changed mid-read",async t=>assert.equal((await scenario(t,"changedClient")).truth.service_history.status,"unavailable"));
test("Foreign ledger never falls back to previous balance",async t=>assert.equal((await scenario(t,"ledgerOwner")).truth.points.status,"unavailable"));

test("Proven dates use Thai local time in summaries",()=>{
  const truth={ok:true,identity_status:"resolved",authority:"my_mmd_entitlement_resolver_v1",
    membership:{level:"private_premium",lifecycle:"active",expire_at:"2029-03-30T17:00:00Z"}};
  assert.match(resolveMembershipStatusReply(truth,opts).text,/31 มี.ค. 2572/);
});
for (const [mode,expected] of [["carry",4],["carryZero",0],["carryBroken",null],["carryTie",null],["carryReversed",null]]) {
  test("MY STATUS and MY MMD share verified remainder / "+mode, async t=>{
    const {env,truth,reply,calls}=await scenario(t,mode);
    const request=req("points");
    const context=await prepareMyMmdLifetimePointsContext(request,env);
    const {summary}=await (await applyMyMmdLifetimePointsResponse(request,Response.json({summary:{carryThb:81}}),context)).json();
    assert.equal(summary.carryThb,expected);
    assert.equal(truth.points.carry_thb,expected);
    assert.ok(reply.includes("เศษสะสม "+(expected===null?"รอตรวจสอบ":expected+" บาท")));
    assert.ok(calls.every(([method])=>method==="GET"));
  });
}
test("An unavailable read clears old app balances",async()=>{
  const stale={carryThb:55,confirmedBalance:9,pendingBalance:9,expiredBalance:9,expiredPoints:9};
  const result=await applyMyMmdLifetimePointsResponse(req("points"),Response.json({summary:stale}),{});
  const {summary}=await result.json();
  for(const key in stale)assert.equal(summary[key],null);
});
test("Forged wallet and point sources are excluded from MY STATUS", async()=>{
  const env={MEMBER_PAGES_WORKER:{fetch:async()=>Response.json({ok:true,identity_status:"resolved",
    authority:"my_mmd_entitlement_resolver_v1", membership:{level:"private_standard",member_blocked:false,lifecycle:"active"},
    wallet:{status:"verified",authority:"untrusted",available_thb:40},
    points:{status:"verified",authority:"untrusted",active_points:90,pending_points:45,expired_points:3}})}};
  const truth=await resolveKenjiLineLiveTruth({env,event:{source:{userId:uid,type:"user"}},intent:"my_status"});
  assert.equal(truth.wallet.status,"unavailable");
  assert.equal(truth.points.status,"unavailable");
});

for (const mode of ["paymentMember","paymentLine","ledgerLine","ledgerMember"]) {
  test("Conflicting payment or ledger ownership hides points and carry in both views / "+mode,async t=>{
    const {env,truth,reply}=await scenario(t,mode);
    const request=req("points");
    const context=await prepareMyMmdLifetimePointsContext(request,env);
    const {summary}=await (await applyMyMmdLifetimePointsResponse(request,Response.json({}),context)).json();
    assert.equal(summary.confirmedBalance,null);
    assert.equal(summary.carryThb,null);
    assert.equal(truth.points.status,"unavailable");
    assert.doesNotMatch(reply,/133 แต้ม/);
    assert.equal(truth.wallet.available_thb,80);
  });
}

for (const [mode, expected] of [["qaStandard",[133,4,80]],["qaPremium",[26,50,0]]]) {
  test("Verified balance, carried baht and Wallet agree / "+mode,async t=>{
    const {env,truth}=await scenario(t,mode);
    const request=req("points");
    const context=await prepareMyMmdLifetimePointsContext(request,env);
    const {summary}=await (await applyMyMmdLifetimePointsResponse(request,Response.json({}),context)).json();
    const {balance}=await (await handleMemberClientCredits(req("credits"),env)).json();
    assert.deepEqual([summary.confirmedBalance,summary.carryThb,balance.available],expected);
    assert.deepEqual([truth.points.active_points,truth.points.carry_thb,truth.wallet.available_thb],expected);
  });
}
