import test from "node:test";
import assert from "node:assert/strict";
import { handlePaymentReviewRequest } from "./src/payment-review-runtime.js";
import { drainApprovedJobLinkNotifications } from "./src/payment-approved-job-link-dispatch.js";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";

function fixture() {
  const tables = {
    Proofs: [{ id: "recProof", fields: { proof_id: "proof-1", payment_ref: "pay-1", amount_thb: 7500, payment: ["recPayment"], status: "pending" } }],
    Payments: [{ id: "recPayment", fields: { payment_ref: "pay-1", session_id: "sess-1", amount_thb: 7500, payment_stage: "deposit" } }],
    Sessions: [{ id: "recSession", fields: { session_id: "sess-1", amount_thb: 25000, fldi9ZdoiUXzSv1rI: "https://www.mmdbkk.com/sigil/confirm/job-confirmation?t=customer", fld0mFma9J9yfEaKb: "https://www.mmdbkk.com/sigil/confirm/job-model?t=model" } }],
    Audit: [],
  };
  let settlements = 0;
  let lastSettlementBody = null;
  let paymentAccepted = true;
  const env = {
    AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test",
    AIRTABLE_TABLE_PAYMENT_PROOFS: "Proofs", AIRTABLE_TABLE_PAYMENTS: "Payments", AIRTABLE_TABLE_SESSIONS: "Sessions", AIRTABLE_TABLE_ACCESS_LOG: "Audit",
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: "test", TELEGRAM_INTERNAL_SEND_URL: "https://telegram.example/internal/send", INTERNAL_TOKEN: "test",
    AUTH_SERVICE_ADMIN_TO_TELEGRAM: "admin-telegram-test",
    LINE_SLIP_EVIDENCE: memoryR2(),
    PAYMENTS_WORKER: { async fetch(request) {
      settlements++;
      lastSettlementBody = await request.clone().json();
      if (!paymentAccepted) return Response.json({ ok: false, error: "review_failed" }, { status: 409 });
      tables.Proofs[0].fields.status = "verified";
      return Response.json({ ok: true, payment_ref: "pay-1", payment_stage: "deposit" });
    } },
    AIRTABLE_HTTP: { async fetch(request) {
      const url = new URL(request.url);
      const [, , table, id] = decodeURIComponent(url.pathname).split("/").filter(Boolean);
      if (table === "Payout Evidence" && request.method === "GET") return Response.json({ records: [] });
      const rows = tables[table];
      assert.ok(rows, table);
      if (request.method === "POST") {
        assert.equal(table, "Audit");
        const body = await request.json();
        const row = { id: `recAudit${rows.length + 1}`, fields: body.records[0].fields };
        rows.push(row);
        return Response.json({ records: [row] });
      }
      if (id) return Response.json(rows.find((row) => row.id === id));
      const clauses = [...(url.searchParams.get("filterByFormula") || "").matchAll(/\{([^}]+)\}='([^']*)'/g)];
      return Response.json({ records: rows.filter((row) => clauses.every(([, field, value]) => row.fields[field] === value)) });
    } },
  };
  return {
    env, tables, settlements: () => settlements, lastSettlementBody: () => lastSettlementBody, rejectPayment() { paymentAccepted = false; },
    async review(overrides = {}) {
      return handlePaymentReviewRequest(new Request("https://www.mmdbkk.com/v1/admin/payments/review", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "approve", proof_id: "proof-1", idempotency_key: "review-1", admin_reason: "checked bank transfer", ...overrides }),
      }), env, { id: "owner-test", role: "owner" });
    },
  };
}

test("same review key recovers failed notifications after approval without another settlement", async () => {
  const h = fixture();
  const original = globalThis.fetch;
  let sends = 0;
  let healthy = false;
  globalThis.fetch = async () => { sends++; return Response.json({ ok: healthy }, { status: healthy ? 200 : 503 }); };
  try {
    const response = await h.review();
    assert.equal(response.status, 200);
    assert.equal((await response.json()).job_link_dispatch.retry_queued, true);
    const audit = JSON.parse(h.tables.Audit[0].fields["After JSON"]);
    assert.equal(audit.session_id, "sess-1");
    assert.equal(audit.payment_ref, "pay-1");
    const replay = await (await h.review()).json();
    assert.equal(replay.duplicate, true);
    assert.equal(replay.money_truth_changed, false);
    assert.equal(replay.job_link_dispatch.retry_queued, true);
    assert.equal(h.settlements(), 1);
    assert.equal(sends, 1);
    healthy = true;
    await drainApprovedJobLinkNotifications(h.env, { now: Date.now() + 120000 });
    const recovered = await (await h.review()).json();
    assert.equal(recovered.job_link_dispatch.delivery_status, "delivered");
    assert.equal(h.settlements(), 1);
    assert.equal(sends, 2);
    assert.equal((await h.review({ proof_id: "different-proof" })).status, 409);
    assert.equal(sends, 2);
  } finally { globalThis.fetch = original; }
});

test("deposit below 30 percent is accepted for owner review instead of rejected", async () => {
  const h = fixture();
  h.tables.Proofs[0].fields.amount_thb = 2000;
  h.tables.Payments[0].fields.amount_thb = 3000;
  h.tables.Sessions[0].fields.amount_thb = 10000;
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: true }, { status: 200 });
  try {
    const response = await h.review({ idempotency_key: "review-under-30" });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.money_truth_changed, true);
    assert.equal(payload.deposit_review.standard_minimum_percent, 30);
    assert.equal(payload.deposit_review.standard_minimum_thb, 3000);
    assert.equal(payload.deposit_review.received_thb, 2000);
    assert.equal(payload.deposit_review.received_percent, 20);
    assert.equal(payload.deposit_review.shortfall_thb, 1000);
    assert.equal(payload.deposit_review.under_standard, true);
    assert.equal(h.lastSettlementBody().amount_thb, 2000);
    assert.equal(h.lastSettlementBody().payment_stage, "deposit");
  } finally {
    globalThis.fetch = original;
  }
});

test("failed Official Verify never enqueues or dispatches confirmation links", async () => {
  const h = fixture();
  h.rejectPayment();
  const original = globalThis.fetch;
  globalThis.fetch = async () => assert.fail("confirmation released before verification");
  try {
    assert.equal((await h.review()).status, 409);
    assert.equal(h.env.LINE_SLIP_EVIDENCE.objects.size, 0);
    assert.equal(h.tables.Audit.length, 0);
  } finally { globalThis.fetch = original; }
});

function liffFixture() {
  const h = fixture();
  h.tables.Proofs[0].fields = { proof_id: "proof-1", payment_ref: "pay-1", amount_thb: 2500, payment: ["recPayment"], status: "pending", channel: "web_pay", "MMD — LIFF Renewal Sessions": ["recRenewal"] };
  h.tables.Payments[0].fields = { "Payment Reference": "pay-1", session_id: "liff-1", Amount: 2500, payment_stage: "membership", "Package Code": "premium" };
  h.tables.Renewals = [{ id: "recRenewal", fields: { renewal_session_id: "liff-1", requested_package: "premium", renewal_amount_thb: 2500, line_user_id: "U" + "a".repeat(32), renewal_flow_status: "identity_linked" } }];
  h.tables.Members = [{ id: "recMember", fields: { line_id: "U" + "a".repeat(32), member_id: "member-fixture", "Contact Email": "member@example.test", "Membership Tier": "Premium" } }];
  h.env.AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS = "Renewals";
  h.env.AIRTABLE_TABLE_MEMBERS = "Members";
  return h;
}

test("LIFF web proof approval reads real Airtable field names and exact canonical member identity", async () => {
  const h = liffFixture();
  const unconfirmed = await h.review();
  assert.deepEqual([unconfirmed.status, (await unconfirmed.json()).error, h.settlements()], [409, "membership_last_day_confirmation_required", 0]);
  const response = await h.review({ membership_last_day: "2028-01-01" });
  assert.equal(h.lastSettlementBody().membership_last_day, "2028-01-01");
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  assert.equal(h.lastSettlementBody().package_code, "premium");
  assert.equal(h.lastSettlementBody().member_email, "member@example.test");
  assert.equal(h.lastSettlementBody().session_id, "liff-1");
  assert.equal(h.lastSettlementBody().renewal_session_id, "liff-1");
  assert.equal(h.settlements(), 1);
});

for (const [name, change] of [
  ["another session", h => { h.tables.Renewals[0].fields.renewal_session_id = "other"; }],
  ["another amount", h => { h.tables.Renewals[0].fields.renewal_amount_thb = 1000; }],
  ["ambiguous identity", h => { h.tables.Members.push({ ...h.tables.Members[0], id: "recOther" }); }],
]) test(`LIFF approval refuses ${name} before contacting Payments`, async () => {
  const h = liffFixture(); change(h);
  assert.equal((await h.review()).status, 409);
  assert.equal(h.settlements(), 0);
});

test("a Public job paid at its 20% deposit is not reported as under standard", async () => {
  const h = fixture();
  h.tables.Proofs[0].fields.amount_thb = 2000;
  h.tables.Payments[0].fields.amount_thb = 2000;
  h.tables.Sessions[0].fields.amount_thb = 10000;
  h.tables.Sessions[0].fields.note = '[SIGIL Pricing v1] {"deposit_policy":"public_model_v1","deposit_minimum_percent":20,"deposit_minimum_thb":2000,"net_price_thb":10000}';
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ ok: true }, { status: 200 });
  try {
    const payload = await (await h.review({ idempotency_key: "review-public-20" })).json();
    assert.equal(payload.deposit_review.standard_minimum_percent, 20);
    assert.equal(payload.deposit_review.shortfall_thb, 0);
    assert.equal(payload.deposit_review.under_standard, false);
  } finally { globalThis.fetch = original; }
});
