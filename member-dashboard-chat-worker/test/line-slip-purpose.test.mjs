import assert from "node:assert/strict";
import test from "node:test";
import { analyzeProductionPaymentProof, inferServicePaymentPurpose } from "../src/payment-proof-intelligence.mjs";

const LINE = "U" + "a".repeat(32);
// Jobs as Airtable returns them: final_price_thb is a formula that reads 0 when no base price is set.
const job = (over = {}) => ({ id: "recJob", fields: { session_id: "sess_sample", "Session Status": "Confirmed", final_price_thb: 0, amount_thb: 10000, balance_due_calc: 10000, ...over } });
const infer = (amount_thb, over, context_text = "") => inferServicePaymentPurpose({ amount_thb, sessions: [job(over)], context_text });

test("a deposit is compared with the real job price, not a zero", () => {
  assert.equal(infer(3000).inferred_stage, "deposit");
  assert.equal(infer(10000, { balance_due_calc: null }).inferred_stage, "full");
  assert.equal(infer(7000, { paid_received_sum: 3000, balance_due_calc: 7000 }).inferred_stage, "final");
  assert.equal(infer(3000, { amount_thb: 0, balance_due_calc: 0 }), null, "no price, no guess");
});

test("a smaller agreed deposit counts, a random smaller amount does not", () => {
  const terms = { amount_thb: 4000, balance_due_calc: 4000, notes: '[SIGIL Pricing v1] {"deposit_policy":"public_model_v1"}' };
  assert.equal(infer(800, terms).match_basis, "amount_matches_agreed_deposit");
  assert.equal(infer(700, terms), null);
  assert.equal(infer(2500, {}), null, "a membership price on a 10,000 job");
});

test("what the customer wrote must agree with the numbers", () => {
  assert.equal(infer(3000, {}, "จอง").inferred_stage, "deposit");
  assert.equal(infer(3000, {}, "โอนจบแล้ว"), null);
  assert.equal(infer(10000, { balance_due_calc: null }, "จบ").inferred_stage, "full");
  assert.equal(infer(10000, { paid_received_sum: 0 }, "โอนเต็มจำนวนแล้ว").session_id, "sess_sample", "nothing paid yet: the balance is the full price");
  assert.equal(infer(3000, {}, "เต็มจำนวน"), null);
});

async function analyze(contextText, { amount = 2500, sessions = [], member = true } = {}) {
  const original = globalThis.fetch;
  globalThis.fetch = async input => {
    const url = decodeURIComponent(String(input?.url || input));
    const records = url.includes("/Members?") && member ? [{ id: "recMember", fields: { line_id: LINE } }] : url.includes("/Clients?") ? [{ id: "recClient", fields: { "Client Name": "Sample" } }] : url.includes("/Sessions?") ? sessions : [];
    return Response.json({ records });
  };
  try {
    return await analyzeProductionPaymentProof({ contextText, lineUserId: LINE, automatedExtraction: true, image: { body: new ArrayBuffer(8), mimeType: "image/jpeg", byteSize: 8 }, env: { AIRTABLE_BASE_ID: "app", AIRTABLE_API_KEY: "k",
      SLIP_EXTRACTOR: { fetch: async request => request.url.endsWith("/qr") ? Response.json({}) : Response.json({ amount_thb: amount, paid_at: "2026-12-30T10:00:00Z", bank: "bank", confidence: 0.7 }) } } });
  } finally { globalThis.fetch = original; }
}

test("จอง on a member's slip is not turned into a renewal because the amount matches", async () => {
  const before = await analyze("โอนแล้วครับ"), after = await analyze("โอนจองแล้วครับ");
  assert.equal(before.payment_intelligence.tracking_kind, "membership_renewal");
  assert.equal(after.payment_intelligence.tracking_kind, "job_deposit");
  assert.equal(after.links.session, ""); assert.ok(after.review_summary.missing.includes("session"));
  assert.equal(after.payment_intelligence.may_mark_paid, false);
});

test("จ่ายโมเดล is flagged for direction and never linked to a job", async () => {
  const result = await analyze("จ่ายโมเดล", { amount: 10000, sessions: [job()] });
  assert.equal(result.payment_intelligence.inferred_stage, "unknown"); assert.match(result.payment_intelligence.inferred_label, /จ่ายโมเดล/);
  assert.equal(result.links.session, "");
});
