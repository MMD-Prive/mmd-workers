import test from "node:test";
import assert from "node:assert/strict";
import { handleKenjiLineMemberTruth } from "../src/kenji-line-member-truth.js";
import { runApprovedCategoryTurn } from "../../member-dashboard-chat-worker/src/kenji-category-turn.mjs";
const uid = `U${"3".repeat(32)}`;
function request(intent = "rights_check") { return new Request("https://member-pages-worker.internal/__internal/kenji/member-truth", { method:"POST", headers:{"content-type":"application/json","x-mmd-internal-call":"true","x-mmd-service-binding":"member-dashboard-chat-worker"}, body:JSON.stringify({line_user_id:uid,intent}) }); }
function fixture({level="private_premium", lifecycle="active", expire="2028-10-01", corrupt=false, category="service", otherMember=false, duplicatePayment=false, recovery="reconciled"}={}) {
  const now = new Date().toISOString(); const amount = corrupt ? 6132082 : 10000; const points = corrupt ? 61320 : 100;
  const snapshot = { schema_version:"my_mmd_entitlement_resolver_v1",source_status:"verified",fail_closed:true,evaluated_at:now,member_blocked:false,
    capability_state:{active:lifecycle==="active"?[level]:[],inactive:lifecycle==="expired"?[level]:[],recognized:[level]},access:{private_visibility_envelope:"premium",public_service_access:true},
    entitlements:[{capability:level,lifecycle,expire_at:expire}] };
  const rows = [{id:"fixture-ledger",fields:{member_id:otherMember?"another-member":"fixture-member",points,eligible_amount_thb:amount,payment_ref:"fixture-paid",session_id:"fixture-service",transaction_status:"posted",posted_at:now}}];
  const paid = {id:"fixture-payment",fields:{Client:["recFixtureClient"],member_id:"fixture-member","Payment Reference":"fixture-paid","Payment Status":"paid","Verification Status":"verified",Amount:corrupt?10000:amount,session_id:"fixture-service",payment_kind:category}};
  const reads=[];
  const env={AIRTABLE_API_KEY:"fixture",AIRTABLE_BASE_ID:"fixture-base",MEMBER_STATUS_RESOLVER_SECRET:"f".repeat(40), LIFF_IDENTITY_KV:{get:async()=>({state:recovery})},
    MEMBER_STATUS_RESOLVER:{fetch:async req=>{assert.equal((await req.json()).line_user_id,uid);return Response.json({ok:true,data:{member_exists:true,member_id:"fixture-member",profile:{customer_360:{points:{status:"verified",active_points:61320}}},entitlement_snapshot:snapshot}});}},
    AIRTABLE_HTTP:{fetch:async req=>{ assert.equal(req.method,"GET"); const url=new URL(req.url);const table=url.pathname.split("/").pop();reads.push(url);if(table==="tblVv58TCbwh5j1fS")return Response.json({records:[{id:"recFixtureClient",fields:{line_user_id:uid}}]});if(table==="tblgWc5VRon5o8Mhk")return Response.json({records:[{id:"fixture-member-row",fields:{Clients:["recFixtureClient"],member_id:"fixture-member","Contact Email":"owner-fixture@example.invalid"}}]});if(table==="tbl5dfnwjUFMLbnWL")return Response.json({records:rows});if(table==="tblWGGJJOx5eBvBZJ")return Response.json({records:duplicatePayment?[paid,{...paid,id:"other-payment"}]:[paid]});throw new Error(`unexpected table ${table}`);}}};
  return {env,reads};
}
test("rights truth uses own canonical paid balance and reviews active renewal price during the campaign", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-15T12:00:00+07:00") });
  const f = fixture();
  const r = await handleKenjiLineMemberTruth(request(), f.env);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.points.active_points, 100);
  assert.equal(data.points.authority, "canonical_paid_points_source_guard_v1");
  assert.equal(data.renewal.status, "review_required");
  assert.equal(data.renewal.reason, "payment_term_policy_alignment_required");
  const ledger = f.reads.find(x => x.pathname.endsWith("tbl5dfnwjUFMLbnWL"));
  assert.match(ledger.searchParams.get("filterByFormula"), /member_id/);
  assert.doesNotMatch(ledger.searchParams.get("filterByFormula"), /email/);
});

test("rights truth after the campaign keeps points but requires verified service spend for renewal", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:00+07:00") });
  const response = await handleKenjiLineMemberTruth(request(), fixture().env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.points.active_points, 100);
  assert.equal(data.promotion.status, "not_applicable");
  assert.equal(data.renewal.status, "pending_verification");
  assert.equal(data.renewal.reason, "renewal_service_spend_unverified");
  assert.equal(data.renewal.amount_thb, undefined);
});
for(const options of [{corrupt:true},{otherMember:true},{duplicatePayment:true},{recovery:"review_required"}]) test(`uncertain source stays pending ${JSON.stringify(options)}`,async()=>{const f=fixture(options);const data=await(await handleKenjiLineMemberTruth(request(),f.env)).json();assert.equal(data.points.active_points,null);assert.equal(data.renewal.status,"review_required");assert.equal(data.membership.level,"private_premium");});
test("missing service classification never derives discount from notes",async()=>{const f=fixture({category:""});const data=await(await handleKenjiLineMemberTruth(request(),f.env)).json();assert.equal(data.points.active_points,100);assert.equal(data.renewal.status,"review_required");});
for(const level of ["vip","svip","black_card"]) test(`canonical ${level} never downgraded`,async()=>{const f=fixture({level});const data=await(await handleKenjiLineMemberTruth(request(),f.env)).json();assert.equal(data.membership.level,level);assert.equal(data.renewal.reason,"protected_tier_owner_review");});
test("long expired member stays in owner review without assuming a new signup",async()=>{const f=fixture({lifecycle:"expired",expire:"2024-09-01"});const data=await(await handleKenjiLineMemberTruth(request(),f.env)).json();assert.equal(data.renewal.status,"review_required");assert.equal(data.renewal.reason,"renewal_expired_over_90_days_review_required");assert.equal(data.membership.lifecycle,"expired");});
test("ordinary HTTP host cannot use internal rights truth",async()=>{const f=fixture();const req=request();const invalid=new Request("https://mmdbkk.com/__internal/kenji/member-truth",req);assert.equal((await handleKenjiLineMemberTruth(invalid,f.env)).status,404);assert.equal(f.reads.length,0);});

test("expired within 90 days shows November bonus while checkout remains reviewed",async()=>{
 const RealDate=globalThis.Date;const fixed=RealDate.parse("2026-11-01T12:00:00+07:00");
 globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}};
 try{const f=fixture({lifecycle:"expired",expire:new Date(Date.now()-30*86400000).toISOString()});const data=await(await handleKenjiLineMemberTruth(request(),f.env)).json();assert.equal(data.points.active_points,100);assert.equal(data.renewal.status,"review_required");assert.equal(data.renewal.reason,"payment_term_policy_alignment_required");assert.equal(data.promotion.total_years,1);assert.equal(data.promotion.promotion_months,6);assert.equal(data.promotion.promotion_years,0);}finally{globalThis.Date=RealDate;}
});

const fixtureClient = "recFixtureClient";
const linkedSessions = [
  {id:"verified",fields:{Client:[fixtureClient],job_date:"2025-08-12","Session Status":"completed"}},
  {id:"cross-account",fields:{Client:["recOther"],job_date:"2025-08-13","Session Status":"completed"}},
  {id:"ambiguous-owner",fields:{Client:[fixtureClient,"recOther"],job_date:"2025-08-19","Session Status":"completed"}},
  {id:"cancelled",fields:{Client:[fixtureClient],job_date:"2025-08-14","Session Status":"cancelled"}},
  {id:"pending-import",fields:{Client:[fixtureClient],job_date:"2025-08-15","Session Status":"completed",import_review_status:"review_required"}},
  {id:"missing-service-date",fields:{Client:[fixtureClient],created_at:"2025-08-16","Session Status":"completed"}},
];
function statusFixture(state, {prospectConfirmed = true, recovery = "reconciled"} = {}) {
  const f = fixture({lifecycle:state, expire:state === "expired" ? "2025-05-03" : "2028-10-01", recovery});
  const upstream = f.env.AIRTABLE_HTTP;
  f.env.AIRTABLE_HTTP = {fetch(req) {
    const table = decodeURIComponent(new URL(req.url).pathname.split("/").pop());
    if (table === "tblVv58TCbwh5j1fS") return Response.json({records:[{
      id:fixtureClient, fields:{line_user_id:uid, "Contact Email":"owner-fixture@example.invalid",
        "Membership Status":state === "prospect" && prospectConfirmed ? "interested" : "" },
    }]});
    if (table === "Sessions") return Response.json({records:linkedSessions});
    if (table === "MMD — Member Entitlements") return Response.json({records:[]});
    return upstream.fetch(req);
  }};
  f.env.AIRTABLE_TABLE_CLIENTS = "tblVv58TCbwh5j1fS";
  if (state === "prospect") f.env.MEMBER_STATUS_RESOLVER = {fetch:async () =>
    Response.json({ok:true,data:{member_exists:false}})};
  return f.env;
}

async function lineMyStatus(env, phrase = "MY STATUS") {
  const sent = [];
  const event = {type:"message",mode:"active",timestamp:Date.now(),replyToken:"fixture-only",
    source:{type:"user",userId:uid},message:{type:"text",text:phrase}};
  const runtime = {ok:true,controls:{}};
  let replyButton;
  const result = await runApprovedCategoryTurn({
    LINE_AUTO_REPLY_ENABLED:"true", LINE_KENJI_AI_ENABLED:"true",
    MEMBER_PAGES_WORKER:{fetch:async req => {
      const body = await req.clone().json();
      assert.equal(body.intent,"my_status");
      assert.equal(body.line_user_id,uid);
      return handleKenjiLineMemberTruth(req,env);
    }},
  },event,runtime,{
    runtime:async()=>runtime,owner:async()=>({ok:true,active:false}),continuity:async()=>({available:true}),
    evidence:{reserveStatus:async()=>true},
    send:async (_env,token,text,button) => {
      replyButton = button;
      assert.equal(token,"fixture-only");
      sent.push(text);
      return {ok:true,status:200};
    },
  });
  return {result,sent,replyButton};
}

for (const [state, status, balance] of [
  ["active", /สมาชิกปัจจุบัน\nหมดอายุวันที่ 2028-10-01/, /Points: ใช้ได้ 100 แต้ม/],
  ["expired", /หมดอายุ\nหมดอายุตั้งแต่วันที่ 2025-05-03/, /Points: ใช้ได้ 100 แต้ม/],
  ["prospect", /สถานะลูกค้า: ลูกค้าที่สนใจ/, /Points: รอตรวจสอบ/],
]) test(`LINE MY STATUS delivers verified ${state} summary only for the sending account`,async()=>{
  const {result,sent,replyButton} = await lineMyStatus(statusFixture(state));
  assert.equal(result.delivered,true);
  assert.equal(sent.length,1);
  assert.match(sent[0],status);
  assert.match(sent[0],balance);
  assert.match(sent[0],/ประวัติการใช้บริการ: รายการที่ยืนยันล่าสุด 2025-08-12/);
  const uri = "https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22";
  assert.deepEqual(replyButton,{label:"ดูสถานะสมาชิก",uri});
  assert.ok(sent[0].endsWith("\nเปิด MY STATUS → " + uri));
  assert.doesNotMatch(sent[0].slice(0,-uri.length),/2025-08-1[3-69]|61,320|61320|https?:/);
});

test("LINE MY STATUS distinguishes unknown identity and retains verified history when Points are pending",async()=>{
  const unknown = await lineMyStatus(statusFixture("prospect",{prospectConfirmed:false}));
  assert.match(unknown.sent[0],/ฝากให้เปอร์ตรวจต่อ/);
  assert.doesNotMatch(unknown.sent[0],/ยืนยันตัวตน|https?:/);
  assert.doesNotMatch(unknown.sent[0],/ลูกค้าที่สนใจ|2025-08-12/);
  const pending = await lineMyStatus(statusFixture("active",{recovery:"review_required"}));
  assert.match(pending.sent[0],/Points: รอตรวจสอบ/);
  assert.match(pending.sent[0],/2025-08-12/);
});

test("retired Checkpts produces no LINE reply",async()=>{
  for (const phrase of ["Checkpts","  CHECKPTS  "]) {
    const {result,sent} = await lineMyStatus(statusFixture("active"),phrase);
    assert.equal(result.delivered,false);
    assert.deepEqual(sent,[]);
  }
});
