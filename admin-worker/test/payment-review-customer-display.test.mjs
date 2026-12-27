import assert from "node:assert/strict";
import test from "node:test";
import { enrichPaymentReviewContext } from "../src/payment-review-display-context.js";
import { enrichPaymentCustomerDisplay, paymentCustomerEvidence } from "../src/payment-review-customer-display.js";
import { handleMoneyControlWorkerHome } from "../src/money-control-worker-home.js";

const sender = "U" + "a".repeat(32);
const other = "U" + "b".repeat(32);
const client = { id: "recClient", fields: { line_user_id: sender, mmd_client_name: "ชื่อในทะเบียน" } };
const member = { id: "recMember", fields: { line_id: sender, "Membership Status": "Active" } };
const alias = { id: "recAlias", fields: { line_user_id: sender, linked_client: [client.id],
  identity_key: "line_ofc_per_rename:fixture", source_type: "line_ofc_staging",
  resolution_status: "linked", session_lookup_status: "canonical_ready", preferred_name: "ชื่อที่เปอร์ตั้ง" } };

async function fixture(channel, scenario) {
  const fromLine = channel === "line_ofc";
  const proof = { id: "recProof", fields: {} };
  if (fromLine && scenario !== "missing") proof.fields.note = JSON.stringify({
    schema: "line_ofc_payment_proof_v1", pending_identity: { line_user_id: sender },
  });
  if (scenario === "conflict" && !fromLine) proof.fields.Client = ["recOther"];
  const item = { proof_record_id: proof.id, channel, status: "pending", payment_ref: "pay_fixture",
    payment_stage: "membership", evidence_amount_thb: 2999, can_approve: false };
  const rows = {
    payments: [{ id: "recPay", fields: { "Payment Reference": item.payment_ref, payment_stage: "membership",
      "Payment Status": "pending", amount_thb: 2999,
      ...(fromLine || scenario === "missing" ? {} : { Client: [client.id] }) } }],
    sessions: [], clients: [client], members: [member], index: [alias],
  };
  if (fromLine && scenario === "conflict") rows.members.push({ ...member, id: "recDuplicate" });
  if (scenario === "different_line") rows.members = [{ ...member, fields: { ...member.fields, line_id: other } }];
  if (scenario === "different_line") proof.fields.Member = [member.id];
  const list = async (table, { filterByFormula }) => {
    if (scenario === "unavailable" && table === "members") throw Error("fixture failure");
    return rows[table].filter(row => filterByFormula.includes("'" + row.id + "'")
      || Object.values(row.fields).some(value => filterByFormula.includes("'" + value + "'")));
  };
  const evidence = new Map();
  const before = await enrichPaymentReviewContext([item], [proof], { list, paymentsTable: "payments",
    sessionsTable: "sessions", collectCustomerEvidence(reviewed, fields, payment) {
      evidence.set(reviewed.proof_record_id, paymentCustomerEvidence(reviewed, fields, payment));
    } });
  const [after] = await enrichPaymentCustomerDisplay(before, evidence, { list, clientsTable: "clients",
    membersTable: "members", indexTable: "index" });
  const { customer_display_state: state, verified_customer_display: name, verified_membership_status: status, ...rest } = after;
  assert.deepEqual(rest, before[0]);
  assert.equal(JSON.stringify(after).includes(sender), false);
  return { state, name, status };
}

for (const channel of ["line_ofc", "web_pay"]) {
  test(channel + " resolves Per Rename and canonical membership status", async () => {
    assert.deepEqual(await fixture(channel, "match"), { state: "matched", name: "ชื่อที่เปอร์ตั้ง", status: "Active" });
  });
  for (const state of ["missing", "conflict", "unavailable", "different_line"]) {
    test(channel + " does not publish identity data for " + state, async () => {
      assert.deepEqual(await fixture(channel, state), { state: state === "different_line" ? "conflict" : state, name: null, status: null });
    });
  }
}

test("Money Control serves the verified customer and membership display fields", async () => {
  const response = handleMoneyControlWorkerHome(new Request("https://example.test/internal/admin/payments?mmd_worker_view=home"));
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /verified_customer_display/);
  assert.match(html, /สถานะสมาชิก/);
  assert.match(html, /ข้อมูลลูกค้าขัดกัน/);
});
