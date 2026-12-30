import assert from "node:assert/strict";
import test from "node:test";

import { handleReviewedProof } from "./reviewed-proof.js";
import { emptyPromotions } from "../shared/membership-promotions.mjs";

const LINE_ID = "U9231a8783d5d7535343b790bb735642c";
const PROOF_ID = "line_recovery_2500";
const PAYMENT_REF = "RECOVERY-2500-001";
const MEMBER_RECORD = "recAAAAAAAAAAAAAA";
const CLIENT_RECORD = "recBBBBBBBBBBBBBB";
const RENEWAL_RECORD = "recCCCCCCCCCCCCCC";
const PROOF_RECORD = "recDDDDDDDDDDDDDD";

function harness() {
  const tables = {
    "tblfJfM4Sqag9zrLi": [{ id: PROOF_RECORD, fields: {
      proof_id: PROOF_ID,
      payment_ref: PAYMENT_REF,
      amount_thb: 2500,
      status: "pending",
      channel: "line_ofc",
      member: [MEMBER_RECORD],
      paid_at: "2026-09-07T15:16:21.000Z",
    } }],
    "tblgWc5VRon5o8Mhk": [{ id: MEMBER_RECORD, fields: {
      member_id: "inn",
      line_id: LINE_ID,
      "Membership Tier": null,
      "Membership Status": null,
    } }],
    "tblVv58TCbwh5j1fS": [{ id: CLIENT_RECORD, fields: {
      line_user_id: LINE_ID,
      nickname: "inn",
    } }],
    "tblXjQFwo0A2cHseh": [{ id: RENEWAL_RECORD, fields: {
      renewal_session_id: "renew-inn-001",
      renewal_flow_status: "renewal_pending_review",
      line_user_id: LINE_ID,
      requested_package: "premium",
      renewal_amount_thb: 2500,
      Client: [CLIENT_RECORD],
    } }],
    "tblNImdF9PKAxhXGi": [{id:"recPriorPremium",fields:{member_id:"inn",line_user_id:LINE_ID,package_code:"premium",expire_at:"2026-09-01T00:00:00Z",payment_ref:"PAID-PRIOR"}}],
    "tblg2z8dENx75yHka": [{id:"recPremiumPackage",fields:{code:"premium",duration_days:730,renew_price:2500,is_active:true}}],
  };
  const writes = [];

  const airtableFetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const table = parts[2];
    const recordId = parts[3] || "";
    const rows = tables[table];
    if (!rows) return Response.json({ error: "table_not_found" }, { status: 404 });

    if (request.method === "GET" && recordId) {
      const row = rows.find((candidate) => candidate.id === recordId);
      return row ? Response.json(row) : Response.json({ error: "not_found" }, { status: 404 });
    }
    if (request.method === "GET") {
      const formula = url.searchParams.get("filterByFormula") || "";
      let found = rows;
      const proof = /\{proof_id\}='([^']+)'/.exec(formula)?.[1];
      const paymentRef = /\{payment_ref\}='([^']+)'/.exec(formula)?.[1];
      if (proof) found = found.filter((row) => row.fields.proof_id === proof);
      if (paymentRef) found = found.filter((row) => row.fields.payment_ref === paymentRef);
      return Response.json({ records: found });
    }
    if (request.method === "PATCH" && !recordId) {
      const body = await request.json();
      assert.deepEqual(body.performUpsert.fieldsToMergeOn,['payment_ref']);
      const created = (body.records || []).map((entry, index) => {
        const found=rows.find(row=>row.fields.payment_ref===entry.fields.payment_ref);
        if(found){Object.assign(found.fields,structuredClone(entry.fields));return found;}
        const row={id:`recNEWENTITLEM${String(index+1).padStart(3,'0')}`,fields:structuredClone(entry.fields||{})};rows.push(row);return row;
      });
      writes.push({ method: "PATCH", table, upsert:true, created: structuredClone(created) });
      return Response.json({ records: created }, { status: 201 });
    }
    if (request.method === "PATCH" && recordId) {
      const body = await request.json();
      const row = rows.find((candidate) => candidate.id === recordId);
      if (!row) return Response.json({ error: "not_found" }, { status: 404 });
      Object.assign(row.fields, structuredClone(body.fields || {}));
      writes.push({ method: "PATCH", table, recordId, fields: structuredClone(body.fields || {}) });
      return Response.json(row);
    }
    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  };

  return {
    env: {
      AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg",
      AIRTABLE_API_KEY: "pat-test",
      AIRTABLE_HTTP: { fetch: airtableFetch },
      AUTH_SERVICE_ADMIN_TO_PAYMENTS: "service-test",
      INTERNAL_TOKEN: "internal-test",
    },
    tables,
    writes,
  };
}

function request({ source = "payment_review_console", token = "service-test", caller = "" } = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (caller) headers["X-MMD-Service-Caller"] = caller;
  return new Request("https://payments.example.test/v1/internal/payments/reviewed-proof", {
    method: "POST",
    headers,
    body: JSON.stringify({
      source,
      decision: "approved",
      proof_id: PROOF_ID,
      evidence_record_id: PROOF_RECORD,
      payment_ref: PAYMENT_REF,
      amount_thb: 2500,
      payment_stage: "membership",
      member_id: "inn",
      member_record_id: MEMBER_RECORD,
      client_record_id: CLIENT_RECORD,
      line_user_id: LINE_ID,
      package_code: "premium",
      context_source: "liff_renewal_recovery",
      renewal_session_id: "renew-inn-001",
      renewal_record_id: RENEWAL_RECORD,
      payment_method: "promptpay",
      review_reason: "Owner verified recovered LINE renewal evidence",
      review_actor: "per",
    }),
  });
}

function serviceRequest() {
  return new Request("https://payments.example.test/v1/internal/payments/reviewed-proof", {
    method: "POST",
    headers: {
      Authorization: "Bearer service-test",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      source: "payment_review_console",
      decision: "approved",
      proof_id: PROOF_ID,
      evidence_record_id: PROOF_RECORD,
      payment_ref: PAYMENT_REF,
      amount_thb: 2500,
      payment_stage: "full",
      session_id: "sess-service-001",
      payment_method: "promptpay",
      review_reason: "Owner verified service payment evidence",
      review_actor: "per",
    }),
  });
}

test("service proof is reconciled to verified only after money truth succeeds", async () => {
  const h = harness();
  const response = await handleReviewedProof(serviceRequest(), h.env, {}, async () =>
    Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "full" })
  );
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.proof_reconciled, true);
  assert.equal(result.proof_reconcile_failed, false);
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.status, "verified");
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.verified_by, "payments-worker");
});

test("service proof stays pending when money truth fails", async () => {
  const h = harness();
  const response = await handleReviewedProof(serviceRequest(), h.env, {}, async () =>
    Response.json({ ok: false, error: "money_truth_failed" }, { status: 409 })
  );
  assert.equal(response.status, 409);
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.status, "pending");
});

test("email-less canonical LINE recovery materializes entitlement only after trusted notify succeeds", async () => {
  const h = harness();
  let notifyCalls = 0;
  const response = await handleReviewedProof(request(), h.env, {}, async (body) => {
    notifyCalls += 1;
    assert.equal(body.payment_ref, PAYMENT_REF);
    assert.equal(body.amount_thb, 2500);
    assert.equal(body.package_code, "premium");
    assert.equal(body.member_email, undefined);
    return Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership", duplicate: false });
  });
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.authority, "payments-worker");
  assert.equal(result.context_source, "liff_renewal_recovery");
  assert.equal(result.recovery_context, true);
  assert.equal(result.entitlement_materialized, true);
  assert.equal(result.membership_expire_at, "2028-09-07T15:16:21.000Z");
  assert.equal(result.membership_term, "1_year_plus_1_year");
  assert.equal(result.membership_promotion.code, "october_prepaid_premium_2026");
  assert.equal(notifyCalls, 1);

  assert.equal(h.tables.tblNImdF9PKAxhXGi.length, 2);
  const entitlement = h.tables.tblNImdF9PKAxhXGi.find(row=>row.fields.payment_ref===PAYMENT_REF).fields;
  assert.equal(entitlement.package_code, "premium");
  assert.equal(entitlement.access_status, "active");
  assert.equal(entitlement.telegram_access_status, "pending_invite");
  assert.deepEqual(entitlement.member, [MEMBER_RECORD]);
  assert.deepEqual(entitlement.client, [CLIENT_RECORD]);

  assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Tier"], "Premium");
  assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"], "Active");
  assert.equal(h.tables.tblXjQFwo0A2cHseh[0].fields.renewal_flow_status, "materialized");
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.status, "verified");
});

test("member dashboard service may settle only a canonical LINE OFC membership proof", async () => {
  const h = harness();
  const response = await handleReviewedProof(request({
    source: "line_ofc_payment_ingress",
    token: "internal-test",
    caller: "member-dashboard-chat-worker",
  }), h.env, {}, async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.entitlement_materialized, true);
  assert.equal(result.membership_promotion.code, "october_prepaid_premium_2026");
});

test("LINE OFC settlement source rejects callers without the service identity", async () => {
  const h = harness();
  const response = await handleReviewedProof(request({ source: "line_ofc_payment_ingress" }), h.env, {}, async () => Response.json({ ok: true }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, "line_ofc_membership_settlement_only");
  assert.equal(h.tables.tblNImdF9PKAxhXGi.length, 1);
});

test("email-less recovery does not materialize entitlement if trusted notify fails", async () => {
  const h = harness();
  const response = await handleReviewedProof(request(), h.env, {}, async () => Response.json({ ok: false, error: "money_truth_failed" }, { status: 409 }));
  const result = await response.json();
  assert.equal(response.status, 409);
  assert.equal(result.ok, false);
  assert.equal(h.tables.tblNImdF9PKAxhXGi.length, 1);
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.status, "pending");
});

test('active recovered renewal adds catalog term and tier-specific October bonus',async()=>{
  const h=harness();h.tables['tblNImdF9PKAxhXGi'].push({id:'recExisting',fields:{member_id:'inn',line_user_id:LINE_ID,package_code:'premium',expire_at:'2027-03-15T10:00:00Z',payment_ref:'OLDER'}});
  const response=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true}));const data=await response.json();assert.equal(response.status,200);assert.equal(data.membership_expire_at,'2029-03-15T10:00:00.000Z');
});
test('protected recovered member never gets a Standard or Premium entitlement',async()=>{
  for(const tier of ['VIP','SVIP','Black Card']){const h=harness();h.tables['tblgWc5VRon5o8Mhk'][0].fields['Membership Tier']=tier;const response=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true}));assert.equal(response.status,409);assert.equal(h.tables['tblNImdF9PKAxhXGi'].length,1);assert.equal(h.writes.length,0);}
});

test('recovery refuses missing payment date, unknown expiry, exact anniversary and contradictory package term',async()=>{
 for(const mutate of [h=>delete h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at,h=>h.tables.tblNImdF9PKAxhXGi=[],h=>h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at='2025-09-07T15:16:21Z',h=>h.tables.tblg2z8dENx75yHka[0].fields.duration_days=365]){
 const h=harness();mutate(h);const count=h.tables.tblNImdF9PKAxhXGi.length;const response=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true}));assert.equal(response.status,409);assert.equal(h.tables.tblNImdF9PKAxhXGi.length,count);
 }
});
test('recovery uses October payment cutoff and replay preserves historical expiry',async()=>{
 const h=harness();h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at='2026-12-31T17:00:00Z';h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at='2026-12-01T00:00:00Z';
 const first=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true}));const a=await first.json();assert.equal(first.status,200);assert.equal(a.membership_promotion,undefined);assert.equal(a.membership_expire_at,'2027-12-31T17:00:00.000Z');
 const row=h.tables.tblNImdF9PKAxhXGi.find(r=>r.fields.payment_ref===PAYMENT_REF);row.fields.expire_at='2028-06-01T00:00:00Z';
 const second=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true}));const b=await second.json();assert.equal(b.membership_expire_at,'2028-06-01T00:00:00Z');assert.equal(h.tables.tblNImdF9PKAxhXGi.length,2);
});

 for (const failedRecord of [MEMBER_RECORD, RENEWAL_RECORD, PROOF_RECORD]) test(`retry reconciles after entitlement created and ${failedRecord} patch failed`,async()=>{
  const h=harness();const original=h.env.AIRTABLE_HTTP.fetch;let fail=true;
  h.env.AIRTABLE_HTTP.fetch=async(req)=>{
   if(fail&&req.method==="PATCH"&&new URL(req.url).pathname.endsWith(failedRecord)){fail=false;return Response.json({error:"fixture_failure"},{status:503});}
   return original(req);
  };
  const notify=async()=>Response.json({ok:true,payment_ref:PAYMENT_REF,payment_stage:"membership"});
  const first=await handleReviewedProof(request(),h.env,{},notify);assert.notEqual(first.status,200);
  const recorded=structuredClone(h.tables.tblNImdF9PKAxhXGi.find(r=>r.fields.payment_ref===PAYMENT_REF));
  assert.ok(recorded);
  const retry=await handleReviewedProof(request(),h.env,{},notify);assert.equal(retry.status,200);
  assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Tier"],"Premium");
  assert.equal(h.tables.tblXjQFwo0A2cHseh[0].fields.renewal_flow_status,"materialized");
  assert.equal(h.tables.tblfJfM4Sqag9zrLi[0].fields.status,"verified");
  assert.deepEqual(h.tables.tblNImdF9PKAxhXGi.find(r=>r.fields.payment_ref===PAYMENT_REF),recorded);
  assert.equal(h.writes.filter(w=>w.upsert).length,1);
 });

 test("historical expired replay never reactivates Member status",async()=>{
  const h=harness();h.tables.tblNImdF9PKAxhXGi.push({id:"recHistorical",fields:{member_id:"inn",line_user_id:LINE_ID,payment_ref:PAYMENT_REF,package_code:"premium",expire_at:"2025-01-01T00:00:00Z",access_status:"active"}});
  const notify=async()=>Response.json({ok:true,payment_ref:PAYMENT_REF});
  const r=await handleReviewedProof(request(),h.env,{},notify);assert.equal(r.status,200);assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"],null);assert.equal(h.writes.filter(w=>w.method==="POST").length,0);
 });
 test("paid replay cannot overwrite a protected entitlement tier",async()=>{
  const h=harness();h.tables.tblNImdF9PKAxhXGi.push({id:"recHistorical",fields:{member_id:"inn",line_user_id:LINE_ID,payment_ref:PAYMENT_REF,package_code:"premium",expire_at:"2028-01-01T00:00:00Z",access_status:"active"}},{id:"recProtected",fields:{member_id:"inn",entitlement_level:"vip"}});
  const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,409);assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Tier"],null);assert.equal(h.writes.length,0);
 });

for (const field of ["access_status", "member_status", "member_lifecycle_status"]) test(`replay does not reactivate recorded revoked ${field}`,async()=>{
 const h=harness();h.tables.tblNImdF9PKAxhXGi.push({id:"recRevoked",fields:{member_id:"inn",line_user_id:LINE_ID,payment_ref:PAYMENT_REF,package_code:"premium",expire_at:"2028-01-01T00:00:00Z",[field]:"revoked"}});
 const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,200);assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"],null);assert.equal(h.writes.filter(w=>w.method==="POST").length,0);
});

function recordedReplay(h) {
 const row={id:"recRecordedReplay",fields:{member_id:"inn",line_user_id:LINE_ID,payment_ref:PAYMENT_REF,package_code:"premium",expire_at:"2028-01-01T00:00:00Z",access_status:"active"}};
 h.tables.tblNImdF9PKAxhXGi.push(row);
 return structuredClone(row);
}
for (const status of ["Blocked", "Suspended", "Revoked"]) test(`replay preserves canonical Member ${status}`,async()=>{
 const h=harness();const recorded=recordedReplay(h);h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"]=status;
 const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,200);
 assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"],status);
 assert.equal(h.writes.filter(w=>w.recordId===MEMBER_RECORD).length,0);
 assert.deepEqual(h.tables.tblNImdF9PKAxhXGi.find(r=>r.id===recorded.id),recorded);
 assert.equal(h.tables.tblXjQFwo0A2cHseh[0].fields.renewal_flow_status,"materialized");
});
for (const field of ["access_status", "member_status", "member_lifecycle_status"]) test(`replay respects another entitlement hard block in ${field}`,async()=>{
 const h=harness();recordedReplay(h);h.tables.tblNImdF9PKAxhXGi.push({id:"recOtherBlocked",fields:{member_id:"inn",line_user_id:LINE_ID,[field]:"suspended",package_code:"standard"}});
 const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,200);
 assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"],null);assert.equal(h.writes.filter(w=>w.recordId===MEMBER_RECORD).length,0);
});
test("replay rechecks suspension applied after identity read",async()=>{
 const h=harness();recordedReplay(h);
 const r=await handleReviewedProof(request(),h.env,{},async()=>{h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"]="Suspended";return Response.json({ok:true,payment_ref:PAYMENT_REF});});
 assert.equal(r.status,200);assert.equal(h.tables.tblgWc5VRon5o8Mhk[0].fields["Membership Status"],"Suspended");assert.equal(h.writes.filter(w=>w.recordId===MEMBER_RECORD).length,0);
});

test("replay cannot activate when current Member recheck fails",async()=>{
 const h=harness();recordedReplay(h);const original=h.env.AIRTABLE_HTTP.fetch;let memberReads=0;
 h.env.AIRTABLE_HTTP.fetch=async req=>{if(req.method==="GET"&&new URL(req.url).pathname.endsWith(MEMBER_RECORD)&&++memberReads>1)return Response.json({error:"fixture_unavailable"},{status:503});return original(req);};
 const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,503);assert.equal(h.writes.length,0);
});
test("replay cannot activate when member-wide history recheck is incomplete",async()=>{
 const h=harness();recordedReplay(h);const original=h.env.AIRTABLE_HTTP.fetch;
 h.env.AIRTABLE_HTTP.fetch=async req=>{const url=new URL(req.url);if(req.method==="GET"&&url.pathname.endsWith("tblNImdF9PKAxhXGi")&&(url.searchParams.get("filterByFormula")||"").startsWith("OR("))return Response.json({records:h.tables.tblNImdF9PKAxhXGi,offset:"more"});return original(req);};
 const r=await handleReviewedProof(request(),h.env,{},async()=>Response.json({ok:true,payment_ref:PAYMENT_REF}));assert.equal(r.status,409);assert.equal(h.writes.length,0);
});

test("November reviewed LINE recovery grants six calendar months with a matching term label", async () => {
  const h = harness();
  h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at = "2026-11-01T03:00:00.000Z";
  h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at = "2027-08-30T17:15:00.000Z";
  const response = await handleReviewedProof(request(), h.env, {}, async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }));
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.entitlement_materialized, true);
  assert.equal(result.membership_expire_at, "2029-02-27T17:15:00.000Z");
  assert.equal(result.membership_term, "1_year_plus_6_months");
  assert.equal(result.membership_promotion.bonus_months, 6);
  const row = h.tables.tblNImdF9PKAxhXGi.find(row => row.fields.payment_ref === PAYMENT_REF);
  assert.equal(row.fields.start_at, "2027-08-30T17:15:00.000Z");
  assert.equal(row.fields.expire_at, result.membership_expire_at);
});

test("delayed November LINE review preserves the October canonical proof policy", async () => {
  const h = harness();
  const req = request();
  const body = await req.json();
  body.paid_at = "2026-11-01T03:00:00.000Z";
  body.verified_at = "2026-12-01T03:00:00.000Z";
  h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at = "2026-10-31T16:59:59.999Z";
  h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at = "2026-10-01T03:00:00.000Z";
  const result = await (await handleReviewedProof(new Request(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(body) }), h.env, {}, async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }))).json();
  assert.equal(result.entitlement_materialized, true);
  assert.equal(result.membership_term, "1_year_plus_1_year");
  assert.equal(result.membership_promotion.code, "october_prepaid_premium_2026");
  assert.equal(result.membership_expire_at, "2028-10-31T16:59:59.999Z");
});

test("November LINE recovery cannot apply a renewal price beyond 90 days", async () => {
  const h = harness();
  h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at = "2026-11-01T03:00:00.000Z";
  h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at = "2026-01-01T03:00:00.000Z";
  const response = await handleReviewedProof(request(), h.env, {}, async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "renewal_expired_over_90_days_review_required");
  assert.equal(h.tables.tblNImdF9PKAxhXGi.length, 1);
});

test("November LINE recovery replay preserves the existing six-month outcome", async () => {
  const h = harness();
  h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at = "2026-11-01T03:00:00.000Z";
  const notify = async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" });
  const first = await (await handleReviewedProof(request(), h.env, {}, notify)).json();
  const saved = structuredClone(h.tables.tblNImdF9PKAxhXGi);
  h.tables.tblfJfM4Sqag9zrLi[0].fields.paid_at = "2026-12-31T16:59:59.999Z";
  const second = await (await handleReviewedProof(request(), h.env, {}, notify)).json();
  assert.equal(second.entitlement_materialized, true);
  assert.equal(second.membership_expire_at, first.membership_expire_at);
  assert.equal(second.membership_term, "1_year_plus_6_months");
  assert.equal(second.membership_expiry_rule, first.membership_expiry_rule);
  assert.deepEqual(h.tables.tblNImdF9PKAxhXGi, saved);
});

test("a recovered renewal can be looked at without writes and takes the corrected last day", async () => {
  const h = harness();
  const ask = async extra => {
    const base = request(), body = { ...await base.json(), ...extra };
    let settled = 0;
    const response = await handleReviewedProof(new Request(base.url, { method: "POST", headers: base.headers, body: JSON.stringify(body) }), h.env, null,
      async () => { settled++; return Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }); });
    return { status: response.status, body: await response.json(), settled };
  };
  const seen = await ask({ membership_preview: true, decision: "preview" });
  assert.equal(seen.status, 200, JSON.stringify(seen.body));
  assert.equal(seen.body.membership.ready, true, JSON.stringify(seen.body));
  assert.deepEqual([seen.settled, h.writes.length], [0, 0]);
  const calculated = seen.body.membership.last_day;
  assert.equal((await ask({ membership_last_day: "2020-01-01" })).settled, 0);
  const day = `${Number(calculated.slice(0, 4)) + 1}-01-15`, done = await ask({ membership_last_day: day });
  assert.deepEqual([done.status, done.settled], [200, 1], JSON.stringify(done.body));
  const grant = h.tables["tblNImdF9PKAxhXGi"].find(row => row.fields.payment_ref === PAYMENT_REF);
  assert.equal(grant.fields.expire_at, day + "T16:59:59.999Z");
  assert.match(grant.fields.notes, new RegExp("last_day_set_by_reviewer; calculated=" + calculated));
});


test("recovery of an owner link at the Premium signup price buys two years without a bonus", async () => {
  const h = harness(), id = "ra_" + "c".repeat(12), session = "ownerrenew_" + id;
  const doc = JSON.stringify({ ...emptyPromotions(), renewal_approvals: [{ id, member_id: "inn", line_user_id: LINE_ID, package_code: "premium",
    amount_thb: 2999, session_id: session, issued_at: "2026-12-24T05:00:00.000Z" }] });
  h.env.PAYMENT_SLIP_EVIDENCE = { get: async () => ({ etag: "e1", text: async () => doc }) };
  Object.assign(h.tables.tblfJfM4Sqag9zrLi[0].fields, { amount_thb: 2999, paid_at: "2026-12-24T05:30:00.000Z" });
  Object.assign(h.tables.tblXjQFwo0A2cHseh[0].fields, { renewal_session_id: session, renewal_amount_thb: 2999 });
  h.tables.tblNImdF9PKAxhXGi[0].fields.expire_at = "2026-07-01T00:00:00Z";
  const original = request(), body = { ...await original.json(), amount_thb: 2999, renewal_session_id: session };
  const response = await handleReviewedProof(new Request(original.url, { method: "POST", headers: original.headers, body: JSON.stringify(body) }), h.env, {},
    async () => Response.json({ ok: true, payment_ref: PAYMENT_REF, payment_stage: "membership" }));
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.deepEqual([result.membership_expire_at.slice(0, 10), result.membership_term, result.membership_promotion ?? null], ["2028-12-24", "2_years", null]);
});
test("owner renewal preview checks the original approval before any write", async () => {
  const h = harness();
  const id = "ra_012345abcdef", session = "ownerrenew_" + id;
  const row = { id, session_id: session, member_id: "inn", line_user_id: LINE_ID,
    package_code: "premium", amount_thb: 2500, issued_at: "2026-01-01T00:00:00Z" };
  h.tables.tblXjQFwo0A2cHseh[0].fields.renewal_session_id = session;
  const doc = { ...emptyPromotions(), renewal_approvals: [row] };
  h.env.PAYMENT_SLIP_EVIDENCE = { get: async () => ({ text: async () => JSON.stringify(doc) }) };
  const ask = async () => {
    const base = request();
    const body = { ...await base.json(), renewal_session_id: session, membership_preview: true, decision: "preview" };
    return handleReviewedProof(new Request(base.url, { method: "POST", headers: base.headers, body: JSON.stringify(body) }),
      h.env, null, () => assert.fail("preview must not settle"));
  };
  const seen = await ask();
  assert.equal(seen.status, 200, await seen.clone().text());
  assert.equal((await seen.json()).membership.ready, true);
  for (const mismatch of [{ amount_thb: 2501 }, { member_id: "other" }, { superseded_at: "2026-12-01" }]) {
    doc.renewal_approvals = [{ ...row, ...mismatch }];
    const res = await ask();
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, "owner_renewal_approval_required");
  }
  assert.equal(h.writes.length, 0);
});
