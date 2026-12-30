import { test } from "node:test";
import assert from "node:assert/strict";
import { matchBankCredit } from "../src/bank-credit-receipt.js";
import { bindProofSession, openJobBill, previewProofSessionBinding } from "../src/payment-proof-session-binding.js";
import { splitTransfer } from "../src/payment-transfer-split.js";
import { handlePaymentReviewRequest } from "../src/payment-review-runtime.js";
import { lineReceiptPurpose, queuePurpose } from "../../shared/payment-proof-ops-summary.mjs";
import { paymentProofIdentity } from "../../shared/payment-proof-precheck.mjs";
import { fixture, linked } from "./owner-receive-fixture.mjs";

const owner = { id: "synthetic-owner", role: "owner" };
const lineNote = extra => JSON.stringify({ schema: "line_payment_evidence_v4", evidence_only: true, evidence_sha256: "a".repeat(64), canonical_payment: { status: "unresolved" },
  extraction: { bank_transaction_ref: "BANK0001", amount_thb: 6000, paid_at: "2026-12-23T04:00:00Z" }, ...extra });

function binding({ billFor = "deposit", unused = true } = {}) {
  const proof = { id: "recProof", fields: { proof_id: "line_synthetic", channel: "line_ofc", status: "pending", amount_thb: 6000, payment_ref: "BANK0001", note: lineNote() } };
  const jobs = Object.fromEntries(["one", "two"].map(n => [n, { id: "recJob" + n, fields: { session_id: n, Client: ["recClient"], amount_thb: 20000, client_name: "Synthetic" } }]));
  const bill = n => ({ id: "recBill" + n, fields: { session_id: n, "Payment Reference": "pay_" + n, Amount: 6000, payment_stage: billFor, "Payment Status": "Pending" } });
  const audits = [], deps = { env: {}, loadProof: async () => structuredClone(proof), loadSession: async id => jobs[id], loadPayments: async id => [bill(id)], loadLinkedProofs: async () => [],
    referenceUnused: async () => unused, receiptStarted: async () => false, audit: async x => audits.push(x), patch: async (_, fields) => Object.assign(proof.fields, fields) };
  const bind = async (session_id, key, extra = {}) => {
    const target = { proof_id: "line_synthetic", session_id, payment_stage: "deposit", ...extra };
    const { snapshot } = await previewProofSessionBinding(target, owner, deps);
    return bindProofSession({ ...target, expected_snapshot: snapshot, evidence_checked: true, admin_reason: "Synthetic check of the slip", idempotency_key: key }, owner, deps);
  };
  return { proof, audits, deps, bind };
}

test("a LINE slip whose bank number was read settles the bill the job already sent", async () => {
  const f = binding();
  await f.bind("one", "synthetic-key-1");
  assert.deepEqual([f.proof.fields.payment, f.proof.fields.payment_ref, f.proof.fields.session], [["recBillone"], "pay_one", ["recJobone"]]);
  assert.equal(JSON.parse(f.proof.fields.note).session_binding.bank_reference, "BANK0001");
  assert.equal(f.proof.fields.status, "pending");
});
test("a number that already names a payment, or a proof that is not LINE evidence, stays locked", async () => {
  await assert.rejects(binding({ unused: false }).bind("one", "synthetic-key-1"), /proof_binding_payment_context_locked/);
  const web = binding(); web.proof.fields.channel = "web_pay";
  await assert.rejects(web.bind("one", "synthetic-key-1"), /proof_binding_payment_context_locked/);
});
test("a wrong job can be changed before approval, on request only, and the first choice is kept", async () => {
  const f = binding();
  await f.bind("one", "synthetic-key-1");
  await assert.rejects(f.bind("two", "synthetic-key-2"), /proof_binding_session_conflict/);
  await f.bind("two", "synthetic-key-3", { replace_binding: true });
  const note = JSON.parse(f.proof.fields.note);
  assert.deepEqual([f.proof.fields.payment_ref, f.proof.fields.session, note.session_binding.session_id, note.session_binding_history.map(x => x.session_id)], ["pay_two", ["recJobtwo"], "two", ["one"]]);
  assert.equal(f.audits.length, 2);
  f.deps.receiptStarted = async () => true;
  await assert.rejects(f.bind("one", "synthetic-key-4", { replace_binding: true }), /owner_receipt_reconcile/);
});
test("the open bill is never guessed", () => {
  const row = (id, stage, amount, extra = {}) => ({ id, stage, amount, status: "pending", verified: false, reversed: false, record: { fields: {} }, ...extra });
  const pick = (records, stage, amount, paid = 0) => openJobBill({ records, verified_paid_thb: paid }, stage, amount, "recClient")?.id || null;
  assert.equal(pick([row("d", "deposit", 6000)], "deposit", 6000), "d");
  assert.equal(pick([row("d", "deposit", 6000)], "full", 20000), "d");
  assert.equal(pick([row("d", "deposit", 6000), row("e", "deposit", 6000)], "deposit", 6000), null);
  assert.equal(pick([row("f", "final", 14000)], "final", 13000, 6000), null);
  assert.equal(pick([row("d", "deposit", 6000, { status: "cancelled" })], "deposit", 6000), null);
  assert.equal(pick([row("d", "deposit", 6000, { record: { fields: { Client: ["recOther"] } } })], "deposit", 6000), null);
});

test("an unknown purpose does not stop the owner from naming the job", async () => {
  const f = fixture();
  f.proof.fields.note = JSON.stringify({ payment_intelligence: { inferred_stage: "unknown" } });
  assert.equal((await f.call()).ok, true);
  f.proof.fields.note = JSON.stringify({ payment_intelligence: { inferred_stage: "membership" } });
  assert.equal((await f.call()).error, "owner_selection_conflict");
});
test("a cancelled bill or job cannot be received by either button", async () => {
  for (const change of [f => { f.orders[0].fields["Payment Status"] = "Cancelled"; }, f => { f.job.fields["Session Status"] = "Cancelled"; }]) {
    const f = linked(); change(f);
    assert.equal((await f.call()).ok, false);
    const r = await handlePaymentReviewRequest(new Request("https://example.invalid/v1/admin/payments/review", { method: "POST",
      body: JSON.stringify({ decision: "approve", proof_id: f.proof.fields.proof_id, admin_reason: "Synthetic approval", idempotency_key: "synthetic-approve" }) }), f.env, owner);
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /payment_not_pending|session_cancelled/);
    assert.equal(f.payments.length, 0);
  }
});
test("when payments asks for one more check before writing, the owner can press again", async () => {
  for (const [error, open] of [["line_binding_known_customer_review_required", true], ["payment_write_failed", false]]) {
    const f = linked(), p = await f.call();
    f.env.PAYMENTS_WORKER.fetch = async () => Response.json({ ok: false, error }, { status: 409 });
    assert.equal((await f.call("owner_receive", p.summary.snapshot)).error, error);
    assert.equal((await f.call()).ok, open, error);
  }
});

test("a sign-up from LINE login is a sign-up, not an unknown slip", () => {
  const item = { customer_display_state: "new_signup", receipt_purpose: "signup", match_flags: { linked_renewal_present: true }, context_issues: [] };
  assert.equal(queuePurpose(item), "signup");
  assert.equal(queuePurpose({ ...item, receipt_purpose: "renewal" }), "unresolved");
  assert.equal(queuePurpose({ ...item, customer_display_state: "missing" }), "unresolved");
  const analysis = { links: { renewal: "recLogin" }, payment_intelligence: { tracking_kind: "membership_signup" } };
  assert.equal(lineReceiptPurpose(analysis, "สมัครสมาชิกค่ะ"), "signup");
  assert.equal(lineReceiptPurpose(analysis, "ต่ออายุค่ะ"), "");
});
test("our own bill number saved with a slip's time is not a bank number", () => {
  const note = JSON.stringify({ schema: "mmd_web_payment_proof_v1", manual_evidence_review: { bank_reference: "pay_web", paid_at: "2026-12-23T04:00:00Z" } });
  assert.equal(paymentProofIdentity({ fields: { note, payment_ref: "pay_web", payment: ["recBill"] } }).bankRef, "");
  assert.equal(paymentProofIdentity({ fields: { note, payment_ref: "pay_web" } }).bankRef, "pay_web");
});

function combined() {
  const proof = { id: "recProof", fields: { proof_id: "line_combined", channel: "line_ofc", status: "pending", amount_thb: 4199, payment_ref: "BANK0001", paid_at: "2026-12-23", Client: ["recClient"], note: lineNote() } };
  const proofs = [proof], deps = { loadProof: async () => proof, reviewable: () => true, receiptStarted: async () => false, audit: async () => {}, clientsTable: "Clients", paymentsTable: "Payments", liffTable: "Logins", proofsTable: "Proofs",
    list: async table => ({ Clients: [{ id: "recClient", fields: { line_user_id: "U1" } }], Payments: [{ id: "recBill", fields: { session_id: "s1", "Payment Status": "Pending" } }], Logins: [{ id: "recLogin", fields: { line_user_id: "U1" } }], Proofs: proofs.filter(p => p.fields.proof_id.endsWith("_part2")) })[table],
    create: async fields => proofs.push({ id: "recPart", fields }), patch: async (_, fields) => Object.assign(proof.fields, fields) };
  const split = (extra = {}) => splitTransfer({ proof_id: "line_combined", transfer_total_thb: 4199, membership_thb: 1199, job_thb: 3000, evidence_checked: true, admin_reason: "Synthetic combined transfer", idempotency_key: "synthetic-split", ...extra }, owner, deps);
  return { proof, proofs, split, deps };
}
test("one transfer for two bills becomes two parts that add up to it, once", async () => {
  const f = combined();
  await assert.rejects(f.split({ job_thb: 3500 }), /transfer_split_total_mismatch/);
  await assert.rejects(f.split({ transfer_total_thb: 5000, job_thb: 3801 }), /transfer_split_evidence_amount_mismatch/);
  await f.split();
  assert.equal((await f.split()).idempotent, true);
  assert.deepEqual(f.proofs.map(p => [p.fields.proof_id, p.fields.amount_thb, p.fields["MMD — LIFF Renewal Sessions"]]), [["line_combined", 1199, ["recLogin"]], ["line_combined_part2", 3000, undefined]]);
  await assert.rejects(f.split({ idempotency_key: "synthetic-other" }), /transfer_already_split/);
});
test("a combined transfer waits when the membership bill is missing or belongs to someone else", async () => {
  const f = combined(), list = f.deps.list;
  f.deps.list = async t => t === "Logins" ? [{ id: "recLogin", fields: { line_user_id: "U2" } }] : list(t);
  await assert.rejects(f.split(), /transfer_split_membership_bill_not_found/);
  assert.equal(f.proofs.length, 1);
});

function bank({ proofs, bills = [{ fields: { session_id: "one", payment_stage: "deposit" } }], on = "true" }) {
  const store = new Map(), received = [];
  const env = { BANK_CREDIT_AUTO_RECEIPT_ENABLED: on, LINE_SLIP_EVIDENCE: { put: async (k, v) => store.has(k) ? null : (store.set(k, v), { etag: "1" }), get: async k => ({ json: async () => JSON.parse(store.get(k)) }) } };
  const event = { transaction_ref: "BANK0001", amount_thb: 6000, paid_at: "2026-12-23T04:00:00Z", source: "simbank", verified: true, recipient_verified: true };
  const send = (extra = {}) => matchBankCredit({ ...event, ...extra }, env, { digest: async x => x, proofs: async f => f.startsWith("FIND") ? proofs : [], read: async () => null, openBills: async () => bills,
    receive: async body => { received.push(body); return { payment_ref: "pay_one", money_truth_changed: true }; } });
  return { send, received };
}
const slip = (extra = {}) => ({ id: "recProof", fields: { proof_id: "line_synthetic", status: "pending", Client: ["recClient"], note: lineNote(), ...extra } });
test("bank credit receives only an exact slip and an exact bill, and is off by default", async () => {
  let f = bank({ proofs: [slip()], on: "" });
  assert.equal((await f.send()).status, "disabled");
  f = bank({ proofs: [slip()] });
  await assert.rejects(f.send({ verified: false }), /bank_credit_unverified/);
  await assert.rejects(f.send({ recipient_verified: false }), /bank_credit_unverified/);
  assert.equal((await f.send()).status, "received");
  assert.deepEqual(f.received, [{ proof_id: "line_synthetic", selection: { session_id: "one", payment_stage: "deposit" } }]);
  assert.equal((await f.send({ amount_thb: 5900 })).reason, "bank_records_disagree");
  for (const [setup, event, status, reason] of [
    [{ proofs: [] }, {}, "waiting_for_slip"],
    [{ proofs: [slip()] }, { amount_thb: 5900 }, "needs_review", "slip_and_bank_differ"],
    [{ proofs: [slip()], bills: [1, 2].map(n => ({ fields: { session_id: "s" + n, payment_stage: "deposit" } })) }, {}, "needs_review", "more_than_one_bill"],
    [{ proofs: [slip({ status: "verified" })] }, { amount_thb: 5900 }, "already_received"],
  ]) {
    f = bank(setup); const r = await f.send(event);
    assert.deepEqual([r.status, r.reason, f.received.length], [status, reason, 0]);
    if (status === "already_received") assert.equal(r.differences[0].field, "amount_thb");
  }
});

function webSplit() {
  const f = combined();
  Object.assign(f.proof.fields, {
    channel: "web", amount_thb: 3000, payment: ["recJob"], payment_ref: "pay_job",
    note: "schema=mmd_web_payment_proof_v1;r2_key=payment-proofs/test.png;evidence_sha256=" + "b".repeat(64) + ";free_text=ignored"
  });
  const original = f.deps.list;
  const bills = [{ id: "recMembership", fields: { payment_stage: "membership", session_id: "login_session",
    "Payment Status": "Pending", Amount: 1199, "Payment Reference": "pay_member" } }];
  f.deps.list = async (table, args) => table === "Payments" ? bills : table === "Logins" ?
    [{ id: "recLogin", fields: { line_user_id: "U1", payment_intent_session_id: "login_session" } }] : original(table, args);
  return { ...f, bills };
}
test("web split keeps one private image on both parts and links the membership bill only to its child", async () => {
  const f = webSplit();
  await f.split();
  assert.equal((await f.split()).idempotent, true);
  assert.equal(f.proofs.length, 2);
  for (const { fields } of f.proofs) {
    const note = JSON.parse(fields.note);
    assert.equal(note.r2_key, "payment-proofs/test.png");
    assert.equal(note.evidence_sha256, "b".repeat(64));
    assert.equal(note.free_text, undefined);
  }
  assert.deepEqual(f.proofs.map(({ fields: p }) => [p.payment, p.payment_ref, p["MMD — LIFF Renewal Sessions"]]),
    [[["recJob"], "pay_job", undefined], [["recMembership"], "pay_member", ["recLogin"]]]);
});
test("ambiguous, mismatched and missing membership bills cannot split a web proof", async () => {
  for (const change of [f => f.bills.push({ ...f.bills[0], id: "recOther" }),
    f => f.bills[0].fields.Amount = 1198, f => f.bills[0].fields.session_id = "other",
    f => f.bills[0].fields["Payment Reference"] = ""]) {
    const f = webSplit();
    change(f);
    const before = structuredClone(f.proofs);
    await assert.rejects(f.split(), /transfer_split_membership_/);
    assert.deepEqual(f.proofs, before);
  }
});
