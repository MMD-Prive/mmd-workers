import assert from "node:assert/strict";
import test from "node:test";

import {
  reconcileReviewedMembershipEntitlement,
  resolveWriteThroughPlan,
} from "./reviewed-membership-write-through.js";

const EMAIL = "member@example.com";
const MEMBER_ID = "MMD-001";
const MEMBER_RECORD_ID = "recMember12345678";
const NOW = "2026-09-13T04:30:00.000Z";

function member(overrides = {}) {
  return {
    id: MEMBER_RECORD_ID,
    fields: {
      member_id: MEMBER_ID,
      "Contact Email": EMAIL,
      line_id: "U1234567890abcdef1234567890abcdef",
      ...overrides,
    },
  };
}

function entitlement({ packageCode = "standard", capability = "private_standard", startAt = "2026-01-01T00:00:00.000Z", expireAt = "2026-12-31T00:00:00.000Z", status = "active", id = "ent_existing" } = {}) {
  return {
    id: `rec${id.padEnd(14, "0").slice(0, 14)}`,
    fields: {
      entitlement_id: id,
      member: [MEMBER_RECORD_ID],
      member_id: MEMBER_ID,
      member_email: EMAIL,
      line_user_id: "U1234567890abcdef1234567890abcdef",
      member_status: status,
      member_lifecycle_status: status,
      access_status: status,
      capability,
      entitlement_level: capability,
      package_code: packageCode,
      start_at: startAt,
      expire_at: expireAt,
      source_ref: `existing:${id}`,
    },
  };
}

function packageRecord(code, overrides = {}) {
  const premium = code === "premium";
  return {
    id: premium ? "recPackagePremium0" : "recPackageStandard",
    fields: {
      code,
      is_active: true,
      require_approval: false,
      duration_days: premium ? 730 : 365,
      price: premium ? 2999 : 1199,
      renew_price: premium ? 2500 : 1000,
      ...overrides,
    },
  };
}

function harness({ members = [member()], entitlements = [], packages = [packageRecord("standard"), packageRecord("premium")], failCreate = false } = {}) {
  let counter = 1;
  const writes = [];
  const tables = { members: structuredClone(members), entitlements: structuredClone(entitlements), packages: structuredClone(packages) };
  const env = {
    AIRTABLE_API_KEY: "test-key",
    AIRTABLE_BASE_ID: "app-test",
    AIRTABLE_TABLE_MEMBERS: "members",
    AIRTABLE_TABLE_MEMBER_ENTITLEMENTS: "entitlements",
    AIRTABLE_TABLE_PACKAGES: "packages",
    AIRTABLE_HTTP: {
      async fetch(request) {
        const url = new URL(request.url);
        const table = decodeURIComponent(url.pathname.split("/").pop());
        const rows = tables[table];
        if (!rows) return json({ error: "table_not_found" }, 404);

        if (request.method === "GET") {
          const formula = url.searchParams.get("filterByFormula") || "";
          let found = rows;
          const exact = extractExact(formula);
          if (exact) {
            const [field, value] = exact;
            found = found.filter((row) => String(row.fields?.[field] ?? "") === value);
          }
          const lower = extractLower(formula);
          if (lower) {
            const [field, value] = lower;
            found = found.filter((row) => String(row.fields?.[field] ?? "").toLowerCase() === value.toLowerCase());
          }
          return json({ records: found.slice(0, Number(url.searchParams.get("maxRecords") || 100)) }, 200);
        }

        if (request.method === "POST" || (request.method === "PATCH" && request.headers.get('content-type'))) {
          const probe=await request.clone().json();
          if(request.method==='PATCH' && !probe.performUpsert) {
            // Continue into ordinary update handling below.
          } else {
          if (failCreate && table === "entitlements") return json({ error: "synthetic_write_failure" }, 503);
          const body = await request.json();
          writes.push({ table, method: "POST", body: structuredClone(body) });
          const created = (body.records || []).map((item) => {
            const found=body.performUpsert && rows.find(row=>row.fields.payment_ref===item.fields.payment_ref);
            if(found){found.fields={...found.fields,...structuredClone(item.fields)};return found;}
            const row = { id: `recCreated${String(counter++).padStart(8, "0")}`, fields: structuredClone(item.fields || {}) };
            rows.push(row);
            return row;
          });
          return json({ records: created }, 200);
          }
        }

        if (request.method === "PATCH") {
          const body = await request.json();
          writes.push({ table, method: "PATCH", body: structuredClone(body) });
          const updated = [];
          for (const item of body.records || []) {
            const row = rows.find((candidate) => candidate.id === item.id);
            if (!row) continue;
            row.fields = { ...row.fields, ...structuredClone(item.fields || {}) };
            updated.push(row);
          }
          return json({ records: updated }, updated.length ? 200 : 404);
        }

        return json({ error: "method_not_allowed" }, 405);
      },
    },
  };
  return { env, tables, writes };
}

function reviewedRequest({ amount = 1199, packageCode = "standard", stage = "membership", email = EMAIL, paymentRef = "PAY-001", extra = {} } = {}) {
  return new Request("https://payments.local/v1/internal/payments/reviewed-proof", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      payment_stage: stage,
      payment_ref: paymentRef,
      amount_thb: amount,
      member_email: email,
      package_code: packageCode,
      ...extra,
    }),
  });
}

function reviewedResponse(extra = {}) {
  return new Response(JSON.stringify({ ok: true, authority: "payments-worker", payment_review_console: true, paid_at: NOW, ...extra }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function createdEntitlements(h) {
  return h.tables.entitlements.filter((row) => String(row.fields?.source_ref || "").startsWith("payment:"));
}

function json(value, status) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

function extractExact(formula) {
  const match = /^\{([^}]+)}='((?:\\'|[^'])*)'$/.exec(formula);
  return match ? [match[1], match[2].replace(/\\'/g, "'").replace(/\\\\/g, "\\")] : null;
}

function extractLower(formula) {
  const match = /^LOWER\(\{([^}]+)}\)='((?:\\'|[^'])*)'$/.exec(formula);
  return match ? [match[1], match[2].replace(/\\'/g, "'").replace(/\\\\/g, "\\")] : null;
}

test("new Standard 1,199 payment materializes one active canonical entitlement", async () => {
  const h = harness();
  const response = await reconcileReviewedMembershipEntitlement(reviewedRequest(), reviewedResponse(), h.env);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.membership_write_through.status, "materialized");
  assert.equal(body.membership_write_through.action, "signup");
  assert.equal(body.membership_write_through.package_code, "standard");
  assert.equal(body.membership_write_through.capability, "private_standard");
  assert.equal(body.membership_write_through.membership_term, "1_year");
  assert.equal(body.membership_write_through.promotion, null);
  const rows = createdEntitlements(h);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fields.member_id, MEMBER_ID);
  assert.equal(rows[0].fields.member_email, EMAIL);
  assert.equal(rows[0].fields.member_lifecycle_status, "active");
  assert.equal(rows[0].fields.payment_ref, "PAY-001");
});

test("active Standard renewal extends from current expiry rather than approval time", async () => {
  const h = harness({ entitlements: [entitlement({ expireAt: "2026-12-31T00:00:00.000Z" })] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_stage: "membership",
    payment_ref: "PAY-RENEW-1",
    amount_thb: 1000,
    member_email: EMAIL,
    package_code: "standard",
  }, { paid_at: NOW });
  assert.equal(plan.status, "ready");
  assert.equal(plan.action, "renewal");
  assert.equal(plan.start_at, "2026-12-31T00:00:00.000Z");
  assert.equal(plan.proposed_expire_at, "2028-06-28T00:00:00.000Z");
  assert.equal(plan.membership_expiry_rule, "1_year_from_current_expiry_plus_october_prepaid_standard_2026");
});

test("legacy discounted Standard renewal requires a current price policy", async () => {
  const withHistory = harness({ entitlements: [entitlement()] });
  const ready = await resolveWriteThroughPlan(withHistory.env, {
    payment_stage: "membership", payment_ref: "PAY-DISC-1", amount_thb: 799, member_email: EMAIL, package_code: "standard",
  }, { paid_at: NOW });
  assert.equal(ready.status, "review_required");
  assert.equal(ready.reason, "renewal_price_policy_review_required");

  const withoutHistory = harness();
  const review = await resolveWriteThroughPlan(withoutHistory.env, {
    payment_stage: "membership", payment_ref: "PAY-DISC-2", amount_thb: 799, member_email: EMAIL, package_code: "standard",
  }, { paid_at: NOW });
  assert.equal(review.status, "review_required");
  assert.equal(review.reason, "renewal_history_not_found");
});

test("Premium paid renewal buys one year plus the October bonus year (two years total)", async () => {
  const h = harness({ entitlements: [entitlement({ packageCode: "premium", capability: "private_premium", expireAt: "2027-02-28T08:15:00.000Z" })] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_stage: "membership", payment_ref: "PAY-PREM-1", amount_thb: 2500, member_email: EMAIL, package_code: "premium",
  }, { paid_at: NOW });
  assert.equal(plan.status, "ready");
  assert.equal(plan.action, "renewal");
  assert.equal(plan.proposed_expire_at, "2029-02-28T08:15:00.000Z");
  assert.equal(plan.membership_term, "1_year_plus_1_year");
  assert.equal(plan.promotion.code, "october_prepaid_premium_2026");
});

test("expired membership starts from canonical payment date with tier-specific bonus", async () => {
  const h = harness({ entitlements: [entitlement({ expireAt: "2026-09-01T00:00:00.000Z" })] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_stage: "membership", payment_ref: "PAY-EXPIRED", amount_thb: 1000, member_email: EMAIL, package_code: "standard",
  }, { paid_at: NOW });
  assert.equal(plan.status, "ready");
  assert.equal(plan.start_at, NOW);
  assert.equal(plan.proposed_expire_at, "2028-03-11T04:30:00.000Z");
  assert.equal(plan.membership_expiry_rule, "1_year_from_verified_payment_plus_october_prepaid_standard_2026");
});

test("Public 690 payment maps to public_member without requiring Private package catalog", async () => {
  const h = harness({ packages: [] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_stage: "membership", payment_ref: "PAY-PUBLIC", amount_thb: 690, member_email: EMAIL, package_code: "mmd_member",
  }, { paid_at: NOW });
  assert.equal(plan.status, "ready");
  assert.equal(plan.capability, "public_member");
  assert.equal(plan.membership_term, "1_year");
});

test("Public Member canonical write uses choices the entitlements table already has", async () => {
  const h = harness({ packages: [] });
  const response = await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 690, packageCode: "mmd_member", paymentRef: "PAY-PUBLIC-WRITE" }),
    reviewedResponse(),
    h.env,
  );
  const body = await response.json();
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.membership_write_through.package_code, "mmd_member");
  assert.equal(body.membership_write_through.capability, "public_member");
  const write = h.writes.find((item) => item.table === "entitlements" && item.method === "POST");
  assert.ok(write);
  assert.equal(write.body.typecast, true);
  assert.equal(write.body.records[0].fields.member_status, "active");
  assert.equal(write.body.records[0].fields.member_lifecycle_status, "active");
  assert.equal(write.body.records[0].fields.access_status, "active");
  assert.equal(write.body.records[0].fields.capability, "public_member");
  assert.equal(write.body.records[0].fields.entitlement_level, "public");
  assert.equal(write.body.records[0].fields.package_code, undefined);
  assert.equal(write.body.records[0].fields.target_package_label, "MMD Member");
});

test("Elite and Red Card plans preserve canonical package identity and term", async () => {
  for (const [packageCode, amount, capability, years] of [
    ["elite", 4990, "public_member", "2_years"],
    ["red_card", 11499, "red_card", "2_years"],
  ]) {
    const h = harness({ packages: [] });
    const plan = await resolveWriteThroughPlan(h.env, {
      payment_stage: "membership",
      payment_ref: `PAY-${packageCode.toUpperCase()}`,
      amount_thb: amount,
      member_email: EMAIL,
      package_code: packageCode,
    }, { paid_at: NOW });
    assert.equal(plan.status, "ready");
    assert.equal(plan.package_code, packageCode);
    assert.equal(plan.capability, capability);
    assert.equal(plan.membership_term, years);
  }
});

test("amount and package mismatch never materialize entitlement", async () => {
  const h = harness();
  const response = await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 2999, packageCode: "standard", paymentRef: "PAY-MISMATCH" }),
    reviewedResponse(),
    h.env,
  );
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.entitlement_materialized, false);
  assert.equal(body.manual_membership_review_required, true);
  assert.equal(body.membership_write_through.reason, "membership_amount_package_mismatch");
  assert.equal(createdEntitlements(h).length, 0);
});

test("blocked canonical member fails closed", async () => {
  const h = harness({ entitlements: [entitlement({ status: "blocked" })] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_stage: "membership", payment_ref: "PAY-BLOCKED", amount_thb: 1000, member_email: EMAIL, package_code: "standard",
  }, { paid_at: NOW });
  assert.equal(plan.status, "review_required");
  assert.equal(plan.reason, "canonical_member_blocked");
});

test("same reviewed payment is idempotent and never creates a second entitlement", async () => {
  const h = harness();
  const request1 = reviewedRequest({ paymentRef: "PAY-IDEM" });
  const first = await reconcileReviewedMembershipEntitlement(request1, reviewedResponse(), h.env);
  assert.equal((await first.json()).membership_write_through.duplicate, false);
  const request2 = reviewedRequest({ paymentRef: "PAY-IDEM" });
  const second = await reconcileReviewedMembershipEntitlement(request2, reviewedResponse(), h.env);
  const body = await second.json();
  assert.equal(body.membership_write_through.status, "materialized");
  assert.equal(body.membership_write_through.duplicate, true);
  assert.equal(createdEntitlements(h).length, 1);
});

test("entitlement storage failure keeps money truth but surfaces manual reconciliation", async () => {
  const h = harness({ failCreate: true });
  const response = await reconcileReviewedMembershipEntitlement(reviewedRequest({ paymentRef: "PAY-FAIL" }), reviewedResponse(), h.env);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.entitlement_materialized, false);
  assert.equal(body.membership_write_through.status, "failed");
  assert.equal(body.manual_membership_review_required, true);
});

test("service deposit response is unchanged and never touches membership tables", async () => {
  const h = harness();
  const response = await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ stage: "deposit", amount: 5000, packageCode: "", paymentRef: "JOB-001" }),
    reviewedResponse({ marker: "unchanged" }),
    h.env,
  );
  const body = await response.json();
  assert.equal(body.marker, "unchanged");
  assert.equal("membership_write_through" in body, false);
  assert.equal(createdEntitlements(h).length, 0);
});

test("existing recovery materialization remains authoritative and is not duplicated", async () => {
  const h = harness();
  const response = await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 1000, packageCode: "standard", paymentRef: "PAY-RECOVERY" }),
    reviewedResponse({ entitlement_materialized: true, entitlement_record_id: "recRecovery123456", membership_expire_at: "2027-09-13T00:00:00.000Z", recovery_context: true }),
    h.env,
  );
  const body = await response.json();
  assert.equal(body.membership_write_through.status, "materialized");
  assert.equal(body.membership_write_through.source, "liff_renewal_recovery");
  assert.equal(createdEntitlements(h).length, 0);
});

test('expired over one year requires signup classification and rejects a discounted renewal',async()=>{
  const h=harness({entitlements:[entitlement({expireAt:'2025-01-01T00:00:00Z'})]});
  const plan=await resolveWriteThroughPlan(h.env,{payment_stage:'membership',payment_ref:'PAY-OLD',amount_thb:799,member_email:EMAIL,package_code:'standard'},{paid_at:NOW});
  assert.equal(plan.status,'review_required');assert.equal(plan.reason,'renewal_expired_over_90_days_review_required');assert.equal(plan.action,'review_required');assert.equal(h.writes.length,0);
});
test('protected VIP SVIP and Blackcard never get a lower tier or promo write-through',async()=>{
  for(const tier of ['VIP','SVIP','Black Card']) {
    const h=harness({members:[member({'Membership Tier':tier})]});
    const plan=await resolveWriteThroughPlan(h.env,{payment_stage:'membership',payment_ref:'PAY-PROTECTED',amount_thb:1000,member_email:EMAIL,package_code:'standard'},{paid_at:NOW});
    assert.equal(plan.status,'review_required');assert.equal(plan.reason,'protected_membership_manual_review_required');assert.equal(h.writes.length,0);
  }
});

test('expired term uses the reviewed proof payment date, not delayed review or August anchor',async()=>{
  const h=harness({entitlements:[entitlement({expireAt:'2026-08-01T00:00:00Z'})]});
  const response=await reconcileReviewedMembershipEntitlement(reviewedRequest({amount:1000,paymentRef:'PAY-DATE',extra:{verified_at:'2026-10-02T00:00:00Z'}}),reviewedResponse({paid_at:'2026-08-21T09:10:00Z'}),h.env);
  const result=await response.json();assert.equal(result.membership_write_through.expire_at,'2028-02-17T09:10:00.000Z');
});
test('pre-August existing renewal keeps its historical one-year rule',async()=>{
  const h=harness({entitlements:[entitlement({expireAt:'2026-07-01T00:00:00Z'})]});
  const plan=await resolveWriteThroughPlan(h.env,{payment_stage:'membership',payment_ref:'PAY-PRE-AUG',amount_thb:1000,member_email:EMAIL,package_code:'standard'},{paid_at:'2026-07-21T09:10:00Z'});
  assert.equal(plan.proposed_expire_at,'2027-07-21T09:10:00.000Z');assert.equal(plan.promotion,null);
});
test('duplicate reviewed payment preserves the already-recorded expiry instead of backfilling a new promotion',async()=>{
  const existing=entitlement({expireAt:'2028-06-28T00:00:00Z',id:'paid_old'});Object.assign(existing.fields,{entitlement_id:'pay_pay_repeat_standard',payment_ref:'PAY-REPEAT',membership_expiry_rule:'1_year_from_current_expiry_plus_care_back_private_standard_2026'});
  const h=harness({entitlements:[entitlement({expireAt:'2026-12-31T00:00:00Z'}),existing]});
  const response=await reconcileReviewedMembershipEntitlement(reviewedRequest({amount:1000,paymentRef:'PAY-REPEAT',extra:{paid_at:NOW}}),reviewedResponse(),h.env);const result=await response.json();
  assert.equal(result.membership_write_through.duplicate,true);assert.equal(result.membership_write_through.expire_at,'2028-06-28T00:00:00.000Z');assert.equal(h.writes.length,0);
});
test('long-expired signup needs separate policy review, not automatic renewal benefit',async()=>{
 const h=harness({entitlements:[entitlement({expireAt:'2025-01-01T00:00:00Z'})]});
 const plan=await resolveWriteThroughPlan(h.env,{payment_stage:'membership',payment_ref:'PAY-OLD-SIGNUP',amount_thb:1199,member_email:EMAIL,package_code:'standard'},{paid_at:NOW});assert.equal(plan.status,'review_required');assert.equal(h.writes.length,0);
});

test('new Premium uses purchased two-year term, never inferred Verify extension',async()=>{
 const h=harness();const plan=await resolveWriteThroughPlan(h.env,{payment_ref:'PAY-NEW-PREMIUM',amount_thb:2999,member_email:EMAIL,package_code:'premium'},{paid_at:NOW});assert.equal(plan.status,'ready');assert.equal(plan.proposed_expire_at,'2028-09-13T04:30:00.000Z');assert.equal(plan.promotion.bonus_years,0);
});
test('write-through uses canonical paid date not reviewed_at and October cutoff',async()=>{
 for(const [paid,promoted] of [['2026-10-31T16:59:59.999Z',true],['2026-12-31T17:00:00Z',false]]){
 const h=harness({entitlements:[entitlement({expireAt:new Date(Date.parse(paid)-30*86400000).toISOString()})]});const response=await reconcileReviewedMembershipEntitlement(reviewedRequest({amount:1000,extra:{verified_at:'2026-12-01'}}),reviewedResponse({paid_at:paid}),h.env);const d=await response.json();assert.equal(d.entitlement_materialized,true);assert.equal(!!d.membership_write_through.promotion,promoted);
 }
});
test('missing date, exact expiry anniversary, missing expiry and conflicting package terms cannot grant rights',async()=>{
 for(const [h,options] of [[harness(),{verified_at:NOW}],[harness({entitlements:[entitlement({expireAt:'2025-09-13T04:30:00Z'})]}),{paid_at:NOW}],[harness({entitlements:[entitlement({expireAt:''})]}),{paid_at:NOW}],[harness({packages:[packageRecord('standard',{duration_days:730})]}),{paid_at:NOW}]]){
 const plan=await resolveWriteThroughPlan(h.env,{payment_ref:'PAY-FAIL',amount_thb:1000,member_email:EMAIL,package_code:'standard'},options);assert.equal(plan.status,'review_required');assert.equal(h.writes.length,0);
 }
});

 test("recorded paid replay survives changed catalog duration",async()=>{
  const existing=entitlement({expireAt:"2028-06-28T00:00:00Z",id:"paid_old"});
  Object.assign(existing.fields,{entitlement_id:"pay_pay_repeat_standard",payment_ref:"PAY-REPEAT"});
  const h=harness({entitlements:[existing],packages:[packageRecord("standard",{duration_days:999})]});
  const plan=await resolveWriteThroughPlan(h.env,{payment_ref:"PAY-REPEAT",amount_thb:1000,member_email:EMAIL,package_code:"standard"},{paid_at:NOW});
  assert.equal(plan.status,"ready");assert.equal(plan.proposed_expire_at,"2028-06-28T00:00:00.000Z");assert.equal(h.writes.length,0);
 });

for (const packages of [[],[packageRecord("standard",{is_active:false,require_approval:true,duration_days:999})]]) test("historical paid replay does not depend on current catalog availability",async()=>{
 const existing=entitlement({expireAt:"2028-06-28T00:00:00Z",id:"paid_old"});Object.assign(existing.fields,{entitlement_id:"pay_pay_repeat_standard",payment_ref:"PAY-REPEAT"});
 const h=harness({entitlements:[existing],packages});const p=await resolveWriteThroughPlan(h.env,{payment_ref:"PAY-REPEAT",amount_thb:1000,member_email:EMAIL,package_code:"standard"});assert.equal(p.status,"ready");assert.equal(h.writes.length,0);
});

for (const [packageCode, amount, capability] of [
  ["standard", 1000, "private_standard"],
  ["premium", 2500, "private_premium"],
]) for (const active of [true, false]) test("Reconfirmed reviewed " + packageCode + (active ? " active" : " expired") + " renewal grants its tier bonus and reports the exact term", async () => {
  const paidAt = "2026-11-29T17:15:00.000Z";
  const priorExpiry = active ? "2027-08-30T17:15:00.000Z" : "2026-09-01T17:15:00.000Z";
  const h = harness({ entitlements: [entitlement({ packageCode, capability, expireAt: priorExpiry })] });
  const body = await (await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount, packageCode }), reviewedResponse({ paid_at: paidAt }), h.env,
  )).json();
  const receipt = body.membership_write_through;
  assert.equal(body.entitlement_materialized, true);
  assert.equal(receipt.action, "renewal");
  assert.equal(receipt.start_at, active ? priorExpiry : paidAt);
  const expected = packageCode === "premium"
    ? (active ? "2029-11-28T17:15:00.000Z" : "2029-02-27T17:15:00.000Z")
    : (active ? "2029-02-26T17:15:00.000Z" : "2028-05-27T17:15:00.000Z");
  assert.equal(receipt.expire_at, expected);
  assert.equal(receipt.membership_term, packageCode === "premium" ? "1_year_plus_1_year" : "1_year_plus_180_days");
  assert.equal(receipt.promotion[packageCode === "premium" ? "bonus_years" : "bonus_days"], packageCode === "premium" ? 1 : 180);
  assert.equal(createdEntitlements(h)[0].fields.expire_at, receipt.expire_at);
});

for (const [packageCode, amount, capability] of [
  ["standard", 1199, "private_standard"],
  ["premium", 2999, "private_premium"],
]) for (const expireAt of ["2026-07-01T00:00:00.000Z", "2024-01-01T00:00:00.000Z"]) test("November normal-price returning " + packageCode + " with expiry " + expireAt + " still requires explicit reviewed signup integration", async () => {
  const h = harness({ entitlements: [entitlement({ packageCode, capability, expireAt })] });
  const body = await (await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount, packageCode }), reviewedResponse({ paid_at: "2026-11-01T03:00:00.000Z" }), h.env,
  )).json();
  assert.equal(body.entitlement_materialized, false);
  assert.equal(body.manual_membership_review_required, true);
  assert.equal(body.membership_write_through.reason, "renewal_expired_over_90_days_review_required");
  assert.equal(h.writes.length, 0);
});

for (const [packageCode, amount, capability] of [
  ["standard", 799, "private_standard"],
  ["premium", 1999, "private_premium"],
]) test("November bonus does not authorize the retired " + packageCode + " renewal price", async () => {
  const h = harness({ entitlements: [entitlement({ packageCode, capability })] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_ref: "NOV-WRONG-PRICE", amount_thb: amount, member_email: EMAIL, package_code: packageCode,
  }, { paid_at: "2026-11-01T03:00:00.000Z" });
  assert.equal(plan.status, "review_required");
  assert.equal(plan.reason, "renewal_price_policy_review_required");
  assert.equal(h.writes.length, 0);
});

test("November unknown expiry, protected account and missing payment time never gain the bonus", async () => {
  const paid = "2026-11-01T03:00:00.000Z";
  for (const [h, paidAt, reason] of [
    [harness({ entitlements: [entitlement({ expireAt: "" })] }), paid, "canonical_expiry_required"],
    [harness({ members: [member({ "Membership Tier": "SVIP" })] }), paid, "protected_membership_manual_review_required"],
    [harness({ entitlements: [entitlement()] }), "", "canonical_payment_date_required"],
  ]) {
    const plan = await resolveWriteThroughPlan(h.env, {
      payment_ref: "NOV-UNKNOWN", amount_thb: 1000, member_email: EMAIL, package_code: "standard",
    }, { paid_at: paidAt, verified_at: paid });
    assert.equal(plan.status, "review_required");
    assert.equal(plan.reason, reason);
    assert.equal(h.writes.length, 0);
  }
});

test("November genuinely new Standard and Premium purchases retain their original package terms", async () => {
  for (const [packageCode, amount, expiry, term] of [
    ["standard", 1199, "2027-11-01T03:00:00.000Z", "1_year"],
    ["premium", 2999, "2028-11-01T03:00:00.000Z", "2_years"],
  ]) {
    const h = harness();
    const plan = await resolveWriteThroughPlan(h.env, {
      payment_ref: "NOV-NEW-" + packageCode, amount_thb: amount, member_email: EMAIL, package_code: packageCode,
    }, { paid_at: "2026-11-01T03:00:00.000Z" });
    assert.equal(plan.status, "ready");
    assert.equal(plan.proposed_expire_at, expiry);
    assert.equal(plan.membership_term, term);
    assert.equal(plan.promotion?.bonus_months, undefined);
  }
});

test("reviewed canonical October payment overrides November request timestamps and retains October terms", async () => {
  const h = harness({ entitlements: [entitlement({ expireAt: "2026-10-01T03:00:00.000Z" })] });
  const body = await (await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 1000, extra: { paid_at: "2026-11-01T03:00:00.000Z", verified_at: "2026-12-01T03:00:00.000Z" } }),
    reviewedResponse({ paid_at: "2026-10-31T16:59:59.999Z" }), h.env,
  )).json();
  assert.equal(body.entitlement_materialized, true);
  assert.equal(body.membership_term, "1_year_plus_180_days");
  assert.equal(body.membership_write_through.promotion.code, "october_prepaid_standard_2026");
  assert.equal(body.membership_write_through.start_at, "2026-10-31T16:59:59.999Z");
});

test("replaying a November six-month renewal preserves the original outcome with no additional entitlement write", async () => {
  const h = harness({ entitlements: [entitlement()] });
  const paid = { paid_at: "2026-11-01T03:00:00.000Z" };
  const first = await (await reconcileReviewedMembershipEntitlement(reviewedRequest({ amount: 1000 }), reviewedResponse(paid), h.env)).json();
  const recorded = structuredClone(createdEntitlements(h));
  const writeCount = h.writes.length;
  const second = await (await reconcileReviewedMembershipEntitlement(reviewedRequest({ amount: 1000 }), reviewedResponse({ paid_at: "2026-12-31T16:59:59.999Z" }), h.env)).json();
  assert.equal(second.membership_write_through.duplicate, true);
  assert.equal(second.membership_expire_at, first.membership_expire_at);
  assert.equal(second.membership_term, "1_year_plus_6_months");
  assert.equal(second.membership_expiry_rule, first.membership_expiry_rule);
  assert.deepEqual(createdEntitlements(h), recorded);
  assert.equal(h.writes.length, writeCount);
});



test("Red Card signup uses 365 days across a leap day", async () => {
  const h = harness({ packages: [] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_ref: "PAY-RED-LEAP", amount_thb: 11499, member_email: EMAIL, package_code: "red_card",
  }, { paid_at: "2028-02-29T04:30:00.000Z" });
  assert.equal(plan.status, "ready");
  assert.equal(plan.action, "signup");
  assert.equal(plan.proposed_expire_at, "2029-02-28T04:30:00.000Z");
  assert.equal(plan.membership_term, "1_year");
});

test("Red Card renewal extends active same-package expiry by two calendar years", async () => {
  const h = harness({ entitlements: [entitlement({
    packageCode: "red_card", capability: "red_card", expireAt: "2028-02-28T04:30:00.000Z",
  })], packages: [] });
  const plan = await resolveWriteThroughPlan(h.env, {
    payment_ref: "PAY-RED-RENEW", amount_thb: 11499, member_email: EMAIL, package_code: "red_card",
  }, { paid_at: NOW });
  assert.equal(plan.status, "ready");
  assert.equal(plan.action, "renewal");
  assert.equal(plan.start_at, "2028-02-28T04:30:00.000Z");
  assert.equal(plan.proposed_expire_at, "2030-02-28T04:30:00.000Z");
  assert.equal(plan.membership_term, "2_years");
});

for (const [paid_at, expire, term] of [
  ["2026-12-16T16:59:59.000Z", "2028-12-16T16:59:59.000Z", "2_years"],
  ["2026-12-16T17:00:00.000Z", "2027-12-16T17:00:00.000Z", "1_year"],
  ["2028-02-29T04:30:00.000Z", "2029-02-28T04:30:00.000Z", "1_year"],
]) {
  test(`Red Card paid ${paid_at} is ${term}`, async () => {
    const h = harness({ packages: [] });
    const plan = await resolveWriteThroughPlan(h.env, {
      payment_ref: "PAY-RED-TERM", amount_thb: 11499, member_email: EMAIL, package_code: "red_card",
    }, { paid_at });
    assert.equal(plan.status, "ready");
    assert.equal(plan.proposed_expire_at, expire);
    assert.equal(plan.membership_term, term);
  });
}

test("Replaying a historical Red Card payment does not rewrite its entitlement", async () => {
  const existing = entitlement({
    packageCode: "red_card", capability: "red_card", expireAt: "2027-09-13T04:30:00.000Z", id: "paid_red",
  });
  Object.assign(existing.fields, {
    entitlement_id: "pay_pay_red_old_red_card",
    payment_ref: "PAY-RED-OLD", membership_term: "1_year", membership_expiry_rule: "1_year_from_verified_payment",
  });
  const h = harness({ entitlements: [existing], packages: [] });
  const response = await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 11499, packageCode: "red_card", paymentRef: "PAY-RED-OLD", extra: { paid_at: NOW } }),
    reviewedResponse(), h.env,
  );
  const result = await response.json();
  assert.equal(result.membership_write_through.duplicate, true);
  assert.equal(result.membership_write_through.expire_at, "2027-09-13T04:30:00.000Z");
  assert.equal(h.writes.length, 0);
});

test("December first Standard receipt matches stored term, including on retry", async () => {
  const h = harness();
  const paid = { paid_at: "2026-12-02T17:00:00.000Z" };
  const submit = async () => (await reconcileReviewedMembershipEntitlement(
    reviewedRequest({ amount: 1199, packageCode: "standard" }), reviewedResponse(paid), h.env,
  )).json();
  const first = await submit();
  assert.equal(first.entitlement_materialized, true);
  assert.equal(first.membership_term, "1_year_plus_180_days");
  assert.equal(first.membership_expire_at, "2028-05-30T17:00:00.000Z");
  const rows = structuredClone(createdEntitlements(h));
  assert.equal(rows[0].fields.expire_at, first.membership_expire_at);
  const second = await submit();
  assert.equal(second.membership_write_through.duplicate, true);
  assert.equal(second.membership_term, first.membership_term);
  assert.equal(second.membership_expire_at, first.membership_expire_at);
  assert.deepEqual(createdEntitlements(h), rows);
});

test("December first Standard bonus excludes prior Premium and pre-wave payment", async () => {
  for (const [h, paidAt] of [
    [harness({entitlements:[entitlement({packageCode:"premium", capability:"private_premium"})]}), "2026-12-03T03:00:00Z"],
    [harness(), "2026-12-02T16:59:59.999Z"],
  ]) {
    const plan = await resolveWriteThroughPlan(h.env, {
      payment_ref: "PAY-DEC-STANDARD", amount_thb: 1199, member_email: EMAIL, package_code: "standard",
    }, { paid_at: paidAt });
    assert.equal(plan.promotion, null);
  }
});

test("December Premium renewal gives 1+1 only to members who may still have it", async () => {
  const paid = { paid_at: "2026-12-24T05:00:00.000Z" };
  const premium = (fields = {}) => {
    const row = entitlement({ packageCode: "premium", capability: "private_premium" });
    Object.assign(row.fields, fields); return row;
  };
  for (const [fields, date, withheld] of [
    [{}, "2029-03-31", undefined],
    [{ membership_term: "1_year_plus_1_year" }, "2028-03-30", "already_received"],
    [{ membership_term: "1_year_plus_1_year", notes: "promotion=care_back_premium_90_2026" }, "2027-12-31", "already_received"],
    [{ start_at: "2026-10-05T00:00:00.000Z", notes: "action=signup" }, "2028-03-30", "joined_from_30_sep_2026"],
  ]) {
    const h = harness({ entitlements: [premium(fields)] });
    const request = reviewedRequest({ amount: 2500, packageCode: "premium", extra: paid });
    const body = await (await reconcileReviewedMembershipEntitlement(request, reviewedResponse(paid), h.env, { now: "2026-12-24T06:00:00.000Z" })).json();
    assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
    const saved = createdEntitlements(h)[0].fields;
    assert.equal(saved.expire_at.slice(0, 10), date);
    assert.equal(/1\+1 withheld=(\w+)/.exec(saved.notes)?.[1], withheld);
  }
});
