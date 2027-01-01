import test from "node:test";
import assert from "node:assert/strict";
import { enrichPaymentReviewContext } from "../src/payment-review-display-context.js";
import { enrichPaymentCustomerDisplay, paymentCustomerEvidence } from "../src/payment-review-customer-display.js";
import { queuePurpose } from "../../shared/payment-proof-ops-summary.mjs";
import { webMembershipEmail } from "../../shared/web-membership-order.mjs";

const session = "webmem_renewal_premium_" + "a".repeat(24);
const notes = "source=web_care_back;intent=renewal;requested_stage=membership;official_verify_required=true;membership_status=active;customer_line=Test Customer;customer_email=person@example.com";

async function run({ members = [], clients = [], note = notes, sid = session } = {}) {
  const proof = { id: "recProof", fields: {} };
  const item = { proof_record_id: "recProof", channel: "web_pay", payment_ref: "pay_x", evidence_amount_thb: 2500 };
  const rows = { payments: [{ id: "recPay", fields: { "Payment Reference": "pay_x", payment_stage: "membership", session_id: sid,
    "Payment Status": "Pending", amount_thb: 2500, package_code: "premium", Notes: note } }], sessions: [], members, clients, index: [] };
  const list = async (table, { filterByFormula: f }) => rows[table].filter(row => f.includes("'" + row.id + "'") ||
    Object.values(row.fields).some(v => typeof v === "string" && f.includes("'" + v + "'")));
  const evidence = new Map();
  const items = await enrichPaymentReviewContext([item], [proof], { list, paymentsTable: "payments", sessionsTable: "sessions",
    collectCustomerEvidence: (r, f, p) => evidence.set(r.proof_record_id, paymentCustomerEvidence(r, f, p)) });
  const [row] = await enrichPaymentCustomerDisplay(items, evidence, { list, clientsTable: "clients", membersTable: "members", indexTable: "index" });
  return { ...row, slip_category: queuePurpose(row) };
}
const member = (id, client) => ({ id, fields: { "Contact Email": "person@example.com", Clients: client ? [client] : [] } });
const client = { id: "recC", fields: { "Client Name": "Known" } };

test("the bill number alone makes the slip a membership slip, and an unknown customer stays unlinked", async () => {
  const row = await run();
  assert.equal(row.slip_category, "renewal");
  assert.equal(row.customer_display_state, "missing");
  assert.match(row.claimed_customer, /^Test Customer/);
  assert.equal(row.matched_by_email, undefined);
});

test("one member with the typed email is shown as the customer", async () => {
  const row = await run({ members: [member("recM", "recC")], clients: [client] });
  assert.equal(row.customer_display_state, "matched");
  assert.equal(row.verified_customer_display, "Known");
  assert.equal(row.client_record_id, "recC");
  assert.equal(row.matched_by_email, true);
});

test("two members with one email, or a member without one client, are never chosen", async () => {
  assert.equal((await run({ members: [member("recM", "recC"), member("recN", "recC")], clients: [client] })).customer_display_state, "missing");
  assert.equal((await run({ members: [member("recM")], clients: [client] })).customer_display_state, "missing");
});

test("a bill this gate did not write gets no automatic type or customer", async () => {
  const row = await run({ note: "customer_email=person@example.com", members: [member("recM", "recC")], clients: [client] });
  assert.equal(row.membership_bill, undefined);
  assert.equal(row.slip_category, "unresolved");
  assert.equal(webMembershipEmail(session, "customer_email=person@example.com"), "");
  assert.equal(webMembershipEmail("sess_1", notes), "");
});

test("a MY MMD bill also fixes the type, without claiming a name or a customer", async () => {
  const sid = "0f7ec23c-dce9-4777-8f8a-000000000000", liff = intent => `source=line_liff;intent=${intent};requested_stage=membership`;
  const row = await run({ sid, note: liff("signup") });
  assert.equal(row.slip_category, "signup"); assert.equal(row.customer_display_state, "missing");
  assert.equal(row.claimed_customer, undefined); assert.equal(row.membership_bill, undefined); assert.equal(row.client_record_id, null);
  assert.equal((await run({ sid, note: liff("renew") })).slip_category, "renewal");
  assert.equal((await run({ sid, note: "x " + liff("signup") })).slip_category, "unresolved");
  const linked = { ...row, match_flags: { linked_renewal_present: true } };
  assert.equal(queuePurpose(linked), "signup", "the linked MY MMD session is not proof of a renewal");
  assert.equal(queuePurpose({ ...linked, app_membership_bill: undefined, membership_bill: "signup" }), "unresolved");
});
