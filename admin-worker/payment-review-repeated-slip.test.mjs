import test from "node:test";
import assert from "node:assert/strict";
import { handlePaymentReviewRequest } from "./src/payment-review-runtime.js";

const HASH = "a".repeat(64), CLIENT = ["recAAAAAAAAAAAAAA"];
const slip = (id, ref, { hash = HASH, status = "pending" } = {}) => ({ id: `rec_${id}`, fields: {
  proof_id: id, payment_ref: ref, amount_thb: 6000, status, channel: "web_pay", session: [`recSession_${ref}`], Client: CLIENT,
  note: JSON.stringify({ schema: "mmd_web_payment_proof_v1", r2_key: `web/${id}.png`, evidence_sha256: hash, extraction: { paid_at: "2026-12-24T10:00:00+07:00", amount_thb: 6000 } }),
} });

function world(proofs, { failLookup = false } = {}) {
  const settled = [], audits = [];
  const env = {
    AIRTABLE_BASE_ID: "appSynthetic", AIRTABLE_API_KEY: "synthetic", AUTH_SERVICE_ADMIN_TO_PAYMENTS: "service",
    AIRTABLE_TABLE_SESSIONS: "Sessions", AIRTABLE_TABLE_PAYMENTS: "Payments", AIRTABLE_TABLE_PAYMENT_PROOFS: "Proofs", AIRTABLE_TABLE_ADMIN_AUDIT_LOG: "Audit",
    AIRTABLE_HTTP: { fetch: async request => {
      const url = new URL(request.url), path = decodeURIComponent(url.pathname), formula = url.searchParams.get("filterByFormula") || "";
      if (request.method === "POST") { const { records } = await request.json(); audits.push(records[0].fields); return Response.json({ records: [{ id: "recAudit", fields: records[0].fields }] }); }
      if (path.endsWith("/Proofs")) {
        const repeatLookup = formula.startsWith("OR(");
        if (repeatLookup && failLookup) return new Response("", { status: 503 });
        return Response.json({ records: proofs.filter(row => repeatLookup
          ? [row.fields.payment_ref, JSON.parse(row.fields.note).evidence_sha256].some(value => formula.includes(`'${value}'`))
          : formula.includes(`'${row.fields.proof_id}'`)) });
      }
      if (path.endsWith("/Payments")) {
        const ref = formula.match(/pay_\w+/)?.[0];
        return Response.json({ records: ref ? [{ id: `recPayment_${ref}`, fields: { payment_ref: ref, "Payment Reference": ref, session_id: `sess_${ref}`, payment_stage: "deposit", Amount: 6000 } }] : [] });
      }
      if (path.endsWith("/Sessions")) {
        const id = formula.match(/sess_pay_\w+/)?.[0];
        return Response.json({ records: id ? [{ id: "recSession", fields: { session_id: id, Client: CLIENT, amount_thb: 20000 } }] : [] });
      }
      return Response.json({ records: [] });
    } },
    PAYMENTS_WORKER: { fetch: async request => { settled.push(await request.json()); return Response.json({ ok: true }); } },
  };
  const approve = async (proofId, extra = {}) => {
    const response = await handlePaymentReviewRequest(new Request("https://mmdbkk.com/v1/admin/payments/review", {
      method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": `key-${proofId}-${Object.keys(extra).length}` },
      body: JSON.stringify({ decision: "approve", proof_id: proofId, admin_reason: "Checked with the bank", ...extra }),
    }), env, { id: "synthetic-owner", role: "owner" });
    return { status: response.status, body: await response.json() };
  };
  return { settled, audits, approve };
}

test("the same picture on another bill stops before any money is recorded, until a person has checked", async () => {
  const w = world([slip("one", "pay_1"), slip("two", "pay_2")]);
  const stopped = await w.approve("two");
  assert.equal(stopped.status, 409, JSON.stringify(stopped.body));
  assert.equal(stopped.body.error, "slip_used_for_another_payment_review_required");
  assert.equal(w.settled.length, 0); assert.equal(w.audits.length, 0);
  const checked = await w.approve("two", { repeated_slip_checked: true });
  assert.equal(checked.status, 200, JSON.stringify(checked.body));
  assert.equal(w.settled.length, 1); assert.equal(w.settled[0].payment_ref, "pay_2");
  assert.match(JSON.stringify(w.audits), /repeated_slip_checked/);
});

for (const [name, proofs, options] of [
  ["a different picture", [slip("one", "pay_1", { hash: "b".repeat(64) }), slip("two", "pay_2")]],
  ["the same picture sent twice for the same bill", [slip("one", "pay_2"), slip("two", "pay_2")]],
  ["a rejected slip on another bill", [slip("one", "pay_1", { status: "rejected" }), slip("two", "pay_2")]],
  ["a failed repeat lookup", [slip("one", "pay_1"), slip("two", "pay_2")], { failLookup: true }],
]) test(`no extra stop: ${name}`, async () => {
  const w = world(proofs, options), result = await w.approve("two");
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(w.settled.length, 1);
});
