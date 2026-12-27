import test from "node:test";
import assert from "node:assert/strict";

import { reconcileCanonicalWebRenewalProof } from "./canonical-web-renewal-settlement.js";
import { emptyPromotions } from "../shared/membership-promotions.mjs";

const LINE_ID = "U1234567890abcdef1234567890abcdef";
const MEMBER_ID = "MMD-001";

function harness() {
  let createCount = 1;
  const tables = {
    payments: [{
      id: "recPayment123456",
      fields: {
        payment_ref: "PAY-WEB-RENEW-1",
        session_id: "liff-session-1",
        payment_stage: "membership",
        amount_thb: 1000,
        paid_at: "2026-09-13T04:30:00.000Z",
        package_code: "standard",
        "Payment Status": "paid",
        "Verification Status": "verified",
      },
    }],
    proofs: [{
      id: "recProof12345678",
      fields: {
        proof_id: "webproof_123456",
        payment_ref: "PAY-WEB-RENEW-1",
        status: "verified",
        note: "schema=mmd_web_payment_proof_v1",
      },
    }],
    renewals: [{
      id: "recRenew12345678",
      fields: {
        renewal_session_id: "liff-session-1",
        liff_intent: "renew",
        line_user_id: LINE_ID,
        renewal_flow_status: "renewal_pending_payment",
        requested_package: "standard",
        renewal_amount_thb: 1000,
      },
    }],
    members: [{
      id: "recMember1234567",
      fields: {
        member_id: MEMBER_ID,
        line_id: LINE_ID,
      },
    }],
    packages: [{
      id: "recPackage123456",
      fields: { code: "standard", is_active: true, require_approval: false, duration_days: 365, renew_price: 1000 },
    }],
    entitlements: [{
      id: "recEntitle123456",
      fields: {
        entitlement_id: "existing-standard",
        member: ["recMember1234567"],
        member_id: MEMBER_ID,
        line_user_id: LINE_ID,
        member_status: "active",
        member_lifecycle_status: "active",
        access_status: "active",
        capability: "private_standard",
        entitlement_level: "standard_basic",
        package_code: "standard",
        start_at: "2026-01-01T00:00:00.000Z",
        expire_at: "2026-12-31T00:00:00.000Z",
        source_ref: "existing:standard",
      },
    }],
  };

  const env = {
    AIRTABLE_API_KEY: "test-key",
    AIRTABLE_BASE_ID: "app-test",
    AIRTABLE_TABLE_PAYMENTS: "payments",
    AIRTABLE_TABLE_PAYMENT_PROOFS: "proofs",
    AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS: "renewals",
    AIRTABLE_TABLE_MEMBERS: "members",
    AIRTABLE_TABLE_MEMBER_ENTITLEMENTS: "entitlements",
    AIRTABLE_TABLE_PACKAGES: "packages",
    AIRTABLE_HTTP: {
      async fetch(request) {
        const url = new URL(request.url);
        const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        const tableName = parts[2];
        const recordId = parts[3] || "";
        const rows = tables[tableName];
        if (!rows) return json({ error: "table_not_found" }, 404);

        if (request.method === "GET" && recordId) {
          const row = rows.find((item) => item.id === recordId);
          return row ? json(row, 200) : json({ error: "not_found" }, 404);
        }
        if (request.method === "GET") {
          const formula = url.searchParams.get("filterByFormula") || "";
          const match = /^\{([^}]+)}='((?:\\'|[^'])*)'$/.exec(formula);
          let found = rows;
          if (match) {
            const field = match[1];
            const value = match[2].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
            found = rows.filter((item) => String(item.fields?.[field] ?? "") === value);
          }
          return json({ records: found.slice(0, Number(url.searchParams.get("maxRecords") || 100)) }, 200);
        }
        if (request.method === "PATCH" && !recordId) {
          const body = await request.json();
          assert.deepEqual(body.performUpsert.fieldsToMergeOn, ['payment_ref']);
          const created = (body.records || []).map((item) => {
            const found=rows.find(row=>row.fields.payment_ref===item.fields.payment_ref);
            if(found){found.fields={...found.fields,...structuredClone(item.fields)};return found;}
            const row = { id: `recCreated${String(createCount++).padStart(8, "0")}`, fields: structuredClone(item.fields || {}) };
            rows.push(row);
            return row;
          });
          return json({ records: created }, 200);
        }
        if (request.method === "PATCH" && recordId) {
          const row = rows.find((item) => item.id === recordId);
          if (!row) return json({ error: "not_found" }, 404);
          const body = await request.json();
          row.fields = { ...row.fields, ...structuredClone(body.fields || {}) };
          return json(row, 200);
        }
        return json({ error: "method_not_allowed" }, 405);
      },
    },
  };
  return { env, tables };
}

function renewalRequest({ paymentRef = "PAY-WEB-RENEW-1" } = {}) {
  const form = new FormData();
  form.append("payment_ref", paymentRef);
  form.append("source_page", "sigil_pay");
  form.append("file", new Blob(["fake-slip"], { type: "image/png" }), "slip.png");
  return new Request("https://mmdbkk.com/v1/pay/slip/evidence", { method: "POST", body: form });
}

function slipResponse() {
  return new Response(JSON.stringify({
    ok: true,
    evidence_submitted: true,
    payment_status: "pending",
    verification_status: "pending_verification",
    payment_ref: "PAY-WEB-RENEW-1",
    proof_id: "webproof_123456",
    proof_record_id: "recProof12345678",
  }), { status: 200, headers: { "content-type": "application/json" } });
}

function json(value, status) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

test("already verified Standard renewal materializes one entitlement", async () => {
  const h = harness();
  const response = await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env);
  const body = await response.json();

  assert.equal(body.payment_status, "paid");
  assert.equal(body.verification_status, "verified");
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.manual_membership_review_required, false);
  assert.equal(body.renewal_settlement.owner_policy, "membership_verified_before_entitlement_v2");
  assert.equal(body.renewal_settlement.package_code, "standard");

  assert.equal(h.tables.payments[0].fields["Payment Status"], "paid");
  assert.equal(h.tables.payments[0].fields["Verification Status"], "verified");
  assert.equal(h.tables.proofs[0].fields.status, "verified");
  assert.equal(h.tables.renewals[0].fields.renewal_flow_status, "materialized");

  const created = h.tables.entitlements.filter((row) => String(row.fields?.source_ref || "").startsWith("payment:"));
  assert.equal(created.length, 1);
  assert.equal(created[0].fields.package_code, "standard");
  assert.equal(created[0].fields.member_id, MEMBER_ID);
  assert.equal(created[0].fields.expire_at, "2028-06-28T00:00:00.000Z");
});

test("amount/package conflict stays pending and never materializes", async () => {
  const h = harness();
  h.tables.payments[0].fields.amount_thb = 2999;
  const response = await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env);
  const body = await response.json();

  assert.equal(body.entitlement_materialized, false);
  assert.equal(body.manual_membership_review_required, true);
  assert.equal(body.renewal_settlement.reason, "renewal_payment_context_not_safe");
  assert.equal(h.tables.payments[0].fields["Payment Status"], "paid");
  assert.equal(h.tables.entitlements.filter((row) => String(row.fields?.source_ref || "").startsWith("payment:")).length, 0);
});

test("same accepted payment is idempotent", async () => {
  const h = harness();
  const first = await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env);
  assert.equal((await first.json()).entitlement_materialized, true);
  const second = await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env);
  const body = await second.json();
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.renewal_settlement.duplicate, true);
  assert.equal(h.tables.entitlements.filter((row) => String(row.fields?.source_ref || "").startsWith("payment:")).length, 1);
});

test('concurrent verified web renewals keep one payment entitlement and one extension',async()=>{
  const h=harness();
  const responses=await Promise.all(Array.from({length:6},()=>reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)));
  const bodies=await Promise.all(responses.map(r=>r.json()));
  assert.ok(bodies.every(b=>b.entitlement_materialized===true));
  const created=h.tables.entitlements.filter(row=>row.fields.payment_ref==='PAY-WEB-RENEW-1');
  assert.equal(created.length,1); assert.equal(new Set(bodies.map(b=>b.membership_expire_at)).size,1);
});
test('retry repairs the renewal receipt after entitlement creation succeeded but session write failed',async()=>{
  const h=harness(); const transport=h.env.AIRTABLE_HTTP.fetch;
  let fail=true;
  h.env.AIRTABLE_HTTP.fetch=async request=>{
    if (fail && request.method==='PATCH' && new URL(request.url).pathname.endsWith('/renewals/recRenew12345678')) {
      fail=false; return Response.json({error:'fixture unavailable'},{status:503});
    }
    return transport(request);
  };
  const first=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(first.entitlement_materialized,false);
  assert.equal(h.tables.entitlements.length,2);
  const expiry=h.tables.entitlements[1].fields.expire_at;
  const second=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(second.entitlement_materialized,true);
  assert.equal(second.renewal_settlement.duplicate,true);
  assert.equal(second.membership_expire_at,expiry);
  assert.equal(h.tables.entitlements.length,2);
  assert.equal(h.tables.renewals[0].fields.renewal_flow_status,'materialized');
});
test('verified proof belonging to another payment cannot grant rights',async()=>{
  const h=harness();h.tables.proofs[0].fields.payment_ref='OTHER';
  const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(body.entitlement_materialized,false);assert.equal(h.tables.entitlements.length,1);
});

for (const [offset,allowed] of [[90*86400000,true],[90*86400000+1,false]]) test(`settlement at expired 90-day boundary +${offset-90*86400000}ms`,async()=>{
  const h=harness();const paid=h.tables.payments[0].fields.paid_at;
  h.tables.entitlements[0].fields.expire_at=new Date(Date.parse(paid)-offset).toISOString();
  const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(body.entitlement_materialized,allowed);
  if(!allowed)assert.equal(body.renewal_settlement.reason,'renewal_expired_over_90_days_review_required');
});

 test("legacy signed Standard 799 cannot grant a new entitlement", async()=>{
  const h=harness();h.tables.payments[0].fields.amount_thb=799;h.tables.renewals[0].fields.renewal_amount_thb=799;
  const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(body.entitlement_materialized,false);
  assert.equal(h.tables.entitlements.length,1);
 });

for (const [label, mutate, reason] of [
 ["missing paid date",h=>delete h.tables.payments[0].fields.paid_at,"canonical_payment_date_required"],
 ["unknown prior expiry",h=>delete h.tables.entitlements[0].fields.expire_at,"canonical_expiry_required"],
 ["exactly one year expired",h=>h.tables.entitlements[0].fields.expire_at="2025-09-13T04:30:00.000Z","renewal_expired_over_90_days_review_required"],
 ["older than one year",h=>h.tables.entitlements[0].fields.expire_at="2024-09-13T04:30:00.000Z","renewal_expired_over_90_days_review_required"],
 ["contradictory base term",h=>h.tables.packages[0].fields.duration_days=999,"membership_package_term_review_required"],
 ["missing catalog",h=>h.tables.packages.length=0,"membership_package_unavailable"],
 ["protected tier",h=>h.tables.members[0].fields["Membership Tier"]="Blackcard","protected_membership_manual_review_required"],
]) test(`signed web ${label} cannot grant rights`,async()=>{
 const h=harness();mutate(h);const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
 assert.equal(body.entitlement_materialized,false);assert.equal(body.renewal_settlement.reason,reason);assert.equal(h.tables.entitlements.length,1);
});
for (const [paidAt,promoted] of [["2026-10-31T16:59:59.999Z",true],["2026-12-31T17:00:00.000Z",false]]) test(`signed Premium renewal Bangkok cutoff ${paidAt}`,async()=>{
 const h=harness();Object.assign(h.tables.payments[0].fields,{amount_thb:2500,package_code:"premium",paid_at:paidAt});
 Object.assign(h.tables.renewals[0].fields,{requested_package:"premium",renewal_amount_thb:2500});
 Object.assign(h.tables.packages[0].fields,{code:"premium",duration_days:730,renew_price:2500});
 Object.assign(h.tables.entitlements[0].fields,{package_code:"premium",capability:"private_premium",entitlement_level:"premium",expire_at:new Date(Date.parse(paidAt)-30*86400000).toISOString()});
 const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();assert.equal(body.entitlement_materialized,true);
 // Owner 2026-10-12: Premium renewal buys 1 year; the promo adds 1 more year (2 total).
 assert.equal(body.membership_expire_at,paidAt.replace("2026-",promoted?"2028-":"2027-"));
 assert.equal(body.membership_term,promoted?"1_year_plus_1_year":"1_year");
});
test("signed replay preserves historical 799 rights with missing catalog and paid date",async()=>{
 const h=harness();const recorded={id:"recPaidHistorical",fields:{entitlement_id:"pay_pay_web_renew_1_standard",member_id:MEMBER_ID,line_user_id:LINE_ID,payment_ref:"PAY-WEB-RENEW-1",package_code:"standard",capability:"private_standard",access_status:"active",expire_at:"2028-12-31T00:00:00Z",membership_expiry_rule:"old_paid_rule"}};
 h.tables.entitlements.push(structuredClone(recorded));h.tables.packages.length=0;delete h.tables.payments[0].fields.paid_at;h.tables.payments[0].fields.amount_thb=799;h.tables.renewals[0].fields.renewal_amount_thb=799;
 const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();assert.equal(body.entitlement_materialized,true);assert.equal(body.renewal_settlement.duplicate,true);assert.deepEqual(h.tables.entitlements[1],recorded);assert.equal(h.tables.entitlements.length,2);
});

test("expired Standard uses fixed1000 plus180days on purchased base year",async()=>{
 const h=harness();h.tables.entitlements[0].fields.expire_at="2026-09-01T00:00:00Z";h.tables.packages[0].fields.renew_price=799;
 const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();assert.equal(body.entitlement_materialized,true);assert.equal(body.membership_expire_at,"2028-03-11T04:30:00.000Z");assert.equal(body.membership_term,"1_year_plus_180_days");
});

for (const paymentState of ["pending", "rejected"]) {
 test(`unverified ${paymentState} slip cannot change money, expiry or entitlement`, async () => {
  const h=harness();h.tables.payments[0].fields["Payment Status"]=paymentState;h.tables.payments[0].fields["Verification Status"]="pending";h.tables.proofs[0].fields.status="submitted";
  const before=JSON.stringify(h.tables);
  const body=await(await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
  assert.equal(body.entitlement_materialized,false);assert.equal(body.payment_status,paymentState==="rejected"?"rejected":"pending_review");assert.equal(body.renewal_settlement.reason,"canonical_payment_verification_required");assert.equal(JSON.stringify(h.tables),before);
 });
}

for (const [packageCode, amount, capability, duration] of [
  ["standard", 1000, "private_standard", 365],
  ["premium", 2500, "private_premium", 730],
]) test("November signed web " + packageCode + " uses six calendar months and persists its term label", async () => {
  const h = harness();
  Object.assign(h.tables.payments[0].fields, { amount_thb: amount, package_code: packageCode, paid_at: "2026-11-01T03:00:00.000Z" });
  Object.assign(h.tables.renewals[0].fields, { requested_package: packageCode, renewal_amount_thb: amount });
  Object.assign(h.tables.packages[0].fields, { code: packageCode, duration_days: duration, renew_price: amount });
  Object.assign(h.tables.entitlements[0].fields, { package_code: packageCode, capability, entitlement_level: packageCode, expire_at: "2027-08-30T17:15:00.000Z" });
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.membership_expire_at, "2029-02-27T17:15:00.000Z");
  assert.equal(body.membership_term, "1_year_plus_6_months");
  const row = h.tables.entitlements.find(row => row.fields.payment_ref === "PAY-WEB-RENEW-1");
  assert.equal(row.fields.start_at, "2027-08-30T17:15:00.000Z");
  assert.equal(row.fields.membership_term, "1_year_plus_6_months");
});

for (const [paidAt, expiry] of [
  ["2026-10-31T17:00:00.000Z", "2028-04-30T17:00:00.000Z"],
  ["2026-12-31T16:59:59.999Z", "2028-06-28T16:59:59.999Z"],
]) test("signed web paid-time November policy boundary " + paidAt + " grants the canonical bonus", async () => {
  const h = harness();
  h.tables.payments[0].fields.paid_at = paidAt;
  h.tables.entitlements[0].fields.expire_at = new Date(Date.parse(paidAt) - 30 * 86400000).toISOString();
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.membership_expire_at, expiry);
  assert.equal(body.membership_term, paidAt.startsWith("2026-12") ? "1_year_plus_180_days" : "1_year_plus_6_months");
});

test("November signed renewal still rejects a payment one millisecond beyond the renewal-price window", async () => {
  const h = harness();
  const paidAt = "2026-11-01T03:00:00.000Z";
  h.tables.payments[0].fields.paid_at = paidAt;
  h.tables.entitlements[0].fields.expire_at = new Date(Date.parse(paidAt) - 90 * 86400000 - 1).toISOString();
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.equal(body.entitlement_materialized, false);
  assert.equal(body.renewal_settlement.reason, "renewal_expired_over_90_days_review_required");
  assert.equal(h.tables.entitlements.length, 1);
});

test("November pending proof never grants the advertised six-month benefit", async () => {
  const h = harness();
  h.tables.payments[0].fields.paid_at = "2026-11-01T03:00:00.000Z";
  h.tables.proofs[0].fields.status = "pending";
  const before = structuredClone(h.tables.entitlements);
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.equal(body.entitlement_materialized, false);
  assert.deepEqual(h.tables.entitlements, before);
});



test("December Premium web renewal gives 1+1 and the 90 days once each", async () => {
  for (const [had, expected, rule] of [
    [{}, "2029-03-31", /plus_reconfirmed_care_back_private_premium_2026_plus_care_back_premium_90_2026$/],
    [{ membership_term: "1_year_plus_1_year" }, "2028-03-30", /^1_year_from_current_expiry_plus_care_back_premium_90_2026$/],
    [{ membership_term: "1_year_plus_1_year", notes: "promotion=care_back_premium_90_2026" }, "2027-12-31", /^1_year_from_current_expiry_without_1plus1_already_received$/],
  ]) {
    const h = harness();
    Object.assign(h.tables.payments[0].fields, { amount_thb: 2500, package_code: "premium", paid_at: "2026-12-24T05:00:00.000Z" });
    Object.assign(h.tables.renewals[0].fields, { requested_package: "premium", renewal_amount_thb: 2500 });
    Object.assign(h.tables.packages[0].fields, { code: "premium", duration_days: 730, renew_price: 2500 });
    Object.assign(h.tables.entitlements[0].fields, { capability: "private_premium", entitlement_level: "premium", package_code: "premium",
      expire_at: "2026-12-31T00:00:00.000Z", ...had });
    const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
    assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
    const saved = h.tables.entitlements.at(-1).fields;
    assert.equal(saved.expire_at.slice(0, 10), expected);
    assert.match(saved.membership_expiry_rule, rule);
    assert.equal(/1\+1 withheld=already_received/.test(saved.notes), Boolean(had.membership_term));
  }
});

const OWNER_ID = "ra_" + "b".repeat(12), OWNER_SESSION = "ownerrenew_" + OWNER_ID;
function ownerHarness(amount, approved = true) {
  const h = harness(), approval = { id: OWNER_ID, member_id: MEMBER_ID, line_user_id: LINE_ID, package_code: "premium", amount_thb: amount,
    session_id: OWNER_SESSION, issued_at: "2026-12-24T05:00:00.000Z", ...(approved ? {} : { superseded_at: "2026-12-24T06:00:00.000Z" }) };
  Object.assign(h.tables.payments[0].fields, { session_id: OWNER_SESSION, amount_thb: amount, package_code: "premium", paid_at: "2026-12-24T05:30:00.000Z" });
  Object.assign(h.tables.renewals[0].fields, { renewal_session_id: OWNER_SESSION, requested_package: "premium", renewal_amount_thb: amount });
  Object.assign(h.tables.packages[0].fields, { code: "premium", duration_days: 730, renew_price: 2500 });
  Object.assign(h.tables.entitlements[0].fields, { package_code: "premium", capability: "private_premium", entitlement_level: "premium", start_at: "2024-07-01T00:00:00.000Z", expire_at: "2026-07-01T00:00:00.000Z" });
  const doc = JSON.stringify({ ...emptyPromotions(), renewal_approvals: [approval] });
  h.env.PAYMENT_SLIP_EVIDENCE = { get: async () => ({ etag: "e1", text: async () => doc }) };
  return h;
}
test("an owner link at the Premium signup price buys two years without a bonus", async () => {
  const h = ownerHarness(2999);
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.equal(body.entitlement_materialized, true, JSON.stringify(body.renewal_settlement));
  const row = h.tables.entitlements.at(-1).fields;
  assert.deepEqual([row.expire_at.slice(0, 10), row.membership_term], ["2028-12-24", "2_years"]);
});
test("a replaced owner link gives no rights", async () => {
  const h = ownerHarness(2999, false);
  const body = await (await reconcileCanonicalWebRenewalProof(renewalRequest(), slipResponse(), h.env)).json();
  assert.notEqual(body.entitlement_materialized, true);
  assert.equal(h.tables.entitlements.length, 1);
});

test("poster renewal: late signup, prior CARE BACK and retry use the verified paid term", async () => {
  for (const [rule,expiry] of [["","2029-03-31"],["care_back_private_standard_2026","2028-03-30"],["care_back_premium_90_2026","2027-12-31"]]) {
    const h=harness();
    Object.assign(h.tables.payments[0].fields,{amount_thb:2500, package_code:"premium", paid_at:"2026-12-27T05:00:00Z"});
    Object.assign(h.tables.renewals[0].fields,{requested_package:"premium",renewal_amount_thb:2500});
    Object.assign(h.tables.packages[0].fields,{code:"premium",duration_days:730,renew_price:2500});
    Object.assign(h.tables.entitlements[0].fields,{capability:"private_premium",entitlement_level:"premium",package_code:"premium",
      expire_at:"2026-12-31T00:00:00Z",start_at:"2026-10-10T00:00:00Z",notes:"action=signup",membership_expiry_rule:rule});
    for (let i=0;i<2;i++) {
      const body=await (await reconcileCanonicalWebRenewalProof(renewalRequest(),slipResponse(),h.env)).json();
      assert.equal(body.entitlement_materialized,true);
      assert.equal(h.tables.entitlements.at(-1).fields.expire_at.slice(0,10),expiry);
      assert.equal(h.tables.entitlements.length,2);
    }
  }
});
