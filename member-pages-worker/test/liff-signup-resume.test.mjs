import assert from "node:assert/strict";
import { test } from "node:test";
import { getLiffGatewayStore } from "../src/liff-gateway-airtable.js";
import { createCustomerProgress } from "../src/liff-customer-progress.js";

const line = "U" + "1".repeat(32);
const SESSIONS = "tblXjQFwo0A2cHseh", PAYMENTS = "tblWGGJJOx5eBvBZJ", PROOFS = "tblfJfM4Sqag9zrLi";
const row = (id, session, amount, fields = {}) => ({ id, fields: { line_user_id: line, liff_intent: "signup", renewal_flow_status: "renewal_pending_payment",
  payment_intent_session_id: session, renewal_amount_thb: amount, ...fields } });
const payment = (session, code, amount, fields = {}) => ({ id: "recPay" + session, fields: { "Payment Reference": "pay_" + session, session_id: session, payment_stage: "membership",
  "Payment Status": "Pending", "Verification Status": "pending_review", "Payment Intent Status": "Pending Confirmation", "Package Code": code, Amount: amount, ...fields } });

function fixture(t, tables, onPatch = () => {}) {
  const writes = [], filters = [];
  t.mock.method(globalThis, "fetch", async (input, { method = "GET", body } = {}) => {
    const url = new URL(input), [table, id] = url.pathname.split("/").slice(3);
    if (method === "PATCH") {
      const found = tables[table].find(item => item.id === id), { fields } = JSON.parse(body);
      writes.push([id, fields.renewal_flow_status]);
      Object.assign(found.fields, fields);
      onPatch(tables, writes.length);
      return Response.json(found);
    }
    assert.equal(method, "GET");
    const filter = url.searchParams.get("filterByFormula");
    filters.push([table, filter]);
    const value = filter.match(/='([^']+)'/)[1];
    const key = { [SESSIONS]: "line_user_id", [PAYMENTS]: "session_id", [PROOFS]: "payment_ref" }[table];
    return Response.json({ records: (tables[table] || []).filter(item => item.fields[key] === value) });
  });
  return { store: getLiffGatewayStore({ AIRTABLE_BASE_ID: "fixture", AIRTABLE_API_KEY: "fixture" }), writes, filters };
}
const member = (rowFields, paymentFields) => ({ [SESSIONS]: [row("recA", "publicmem_a", 690, rowFields)], [PAYMENTS]: [payment("publicmem_a", "mmd_member", 690, paymentFields)], [PROOFS]: [] });
const ask = (packageCode, amountThb, paymentSessionId) => ({ lineUserId: line, packageCode, amountThb, paymentSessionId });

test("an unpaid signup with no slip no longer closes signup", async t => {
  const { store, filters } = fixture(t, member());
  assert.equal((await store.resolveMembershipReview(line, { forSignup: true })).membership_review.exists, false);
  assert.deepEqual(filters.map(([table]) => table), [SESSIONS, PAYMENTS, PROOFS]);
});

test("the same package reopens the earlier payment and writes nothing", async t => {
  const { store, writes } = fixture(t, member());
  const resumed = await store.prepareSignupPayment(ask("mmd_member", 690, "publicmem_a"));
  assert.equal(resumed.paymentSessionId, "publicmem_a");
  assert.equal(resumed.paymentRef, "pay_publicmem_a");
  assert.deepEqual(writes, []);
});

test("another package cancels the earlier one; choosing it again brings it back", async t => {
  const tables = member();
  const { store, writes } = fixture(t, tables);
  assert.equal(await store.prepareSignupPayment(ask("standard", 1199)), null);
  assert.deepEqual(writes, [["recA", "cancelled"]]);
  tables[SESSIONS].push(row("recB", "liff_b", 1199, { requested_package: "standard" }));
  tables[PAYMENTS].push(payment("liff_b", "standard", 1199));
  assert.equal((await store.prepareSignupPayment(ask("mmd_member", 690, "publicmem_a"))).paymentRef, "pay_publicmem_a");
  assert.deepEqual(writes.slice(1).sort(), [["recA", "renewal_pending_payment"], ["recB", "cancelled"]]);
});

const slip = { id: "recProof", fields: { payment_ref: "pay_publicmem_a", status: "pending" } };
const closed = {
  "slip sent": { ...member(), [PROOFS]: [slip] },
  "slip sent on a cancelled payment": { ...member({ renewal_flow_status: "cancelled" }), [PROOFS]: [slip] },
  "slip recorded on the row": member({ proof_uploaded_at: "2026-12-23T00:00:00Z" }),
  "receipt on the payment": member({}, { "Receipt Photo": [{ id: "att" }] }),
  "paid": member({}, { "Payment Status": "Paid" }),
  "verified": member({}, { "Verification Status": "verified" }),
  "confirmed": member({}, { "Payment Intent Status": "Confirmed" }),
  "row verified": member({ verified_at: "2026-12-23T00:00:00Z" }),
  "row under review": member({ renewal_flow_status: "renewal_pending_review" }),
  "row blocked": member({ renewal_flow_status: "blocked" }),
  "manual review": member({ hype_decision_status: "manual_review" }),
  "a renewal": member({ liff_intent: "renew" }),
  "cancelled without a payment": member({ renewal_flow_status: "cancelled", payment_intent_session_id: "" }),
  "amounts differ": member({}, { Amount: 1199 }),
  "payment missing": { ...member(), [PAYMENTS]: [] },
  "payment duplicated": { ...member(), [PAYMENTS]: [payment("publicmem_a", "mmd_member", 690), payment("publicmem_a", "mmd_member", 690)] },
  "two rows on one payment": { ...member(), [SESSIONS]: [row("recA", "publicmem_a", 690), row("recB", "publicmem_a", 690)] },
};
for (const [name, tables] of Object.entries(closed)) test("signup stays closed: " + name, async t => {
  const { store, writes } = fixture(t, tables);
  assert.equal((await store.resolveMembershipReview(line, { forSignup: true })).membership_review.exists, true);
  for (const want of [ask("mmd_member", 690, "publicmem_a"), ask("standard", 1199)]) {
    await assert.rejects(store.prepareSignupPayment(want), /SIGNUP_ACCOUNT_CHECK_REQUIRED/);
  }
  assert.deepEqual(writes, []);
});

test("a slip that arrives while switching puts the earlier payment back", async t => {
  const { store, writes } = fixture(t, member(), (tables, count) => { if (count === 1) tables[PROOFS].push(slip); });
  await assert.rejects(store.prepareSignupPayment(ask("premium", 2999)), /SIGNUP_ACCOUNT_CHECK_REQUIRED/);
  assert.deepEqual(writes, [["recA", "cancelled"], ["recA", "renewal_pending_payment"]]);
});

test("an MMD Member payment at an older price is never reused or replaced", async t => {
  const { store, writes } = fixture(t, member());
  await assert.rejects(store.prepareSignupPayment(ask("mmd_member", 790, "publicmem_a")), /SIGNUP_ACCOUNT_CHECK_REQUIRED/);
  assert.deepEqual(writes, []);
});

test("a refused signup is not shown as a failed load; other failures still are", async () => {
  const state = async (status, code) => {
    let last;
    const progress = createCustomerProgress({ render: (_panel, value) => { last = value; }, request: async () => Response.json({ ok: false, error: { code } }, { status }) });
    await progress.fetch("/member/api/liff/package", { method: "POST" });
    return last.error;
  };
  assert.equal(await state(409, "SIGNUP_ACCOUNT_CHECK_REQUIRED"), false);
  assert.equal(await state(409, "PACKAGE_NOT_READY"), true);
  assert.equal(await state(503, "SIGNUP_ACCOUNT_CHECK_REQUIRED"), true);
});
