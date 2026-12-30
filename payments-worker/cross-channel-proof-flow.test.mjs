import test from "node:test";
import assert from "node:assert/strict";
import { handleUnifiedSlipEvidence, stablePaymentRef, drainWebProofNotifications } from "./unified-payment-proof.js";
import { handleConfirmationDetails } from "./confirmation-details.js";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { LINE_GROUP_INGRESS_INTERNALS } from "../member-dashboard-chat-worker/src/line-group-ingress-front-gate.js";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";
import { handlePaymentReviewRequest } from "../admin-worker/src/payment-review-runtime.js";
import { handleReviewedProof } from "./reviewed-proof.js";
import phase1Worker from "./index.phase1.js";
import { BALANCE_FIELDS as F } from "./verified-session-balance.js";

async function fixture({ renewal = false } = {}) {
  const sessionId = renewal ? "liff-renewal-fixture" : "sess-shared";
  const stage = renewal ? "membership" : "deposit";
  const paymentRef = await stablePaymentRef(sessionId, stage);
  const bucket = memoryR2();
  const kv = new Map();
  const records = {
    Proofs: [],
    Payments: [{ id: "recPayment", fields: {
      payment_ref: paymentRef, "Payment Reference": paymentRef, session_id: "sess-shared", payment_stage: "deposit", amount_thb: 7500, Client: ["recClient"],
      fldOO6SY49iDw8VBZ: paymentRef, fld2wdhBvc8xrV6y5: "sess-shared", fldrr9g8ZZjqAbdKQ: "deposit", fldvCSwrUW8OMAooS: 7500, fldEJ1hmm7KwWuI6q: "pending",
    } }],
    Sessions: [{ id: "recSession", fields: {
      session_id: "sess-shared", Client: ["recClient"], client_name: "Test Customer", model_name: "Test Model",
      fldLTq2kZbyRv22IA: "sess-shared", fldojgjSQLaO0uQLX: paymentRef, fldhwC79ndbnEXSZz: 15000, fldvJowquu8RrsOMc: 7500, fldTY5lE6m0kQf72n: "pending",
    } }],
  };
  const calls = { downstream: 0, proofCreates: 0, telegramDocuments: 0, telegramMessages: 0, telegramPayloads: [] };
  if (renewal) {
    const lineId = "U" + "a".repeat(32);
    records.Payments[0].fields = {
      payment_ref: paymentRef, "Payment Reference": paymentRef, session_id: sessionId, payment_stage: stage,
      Amount: 2500, "Package Code": "premium", "Payment Status": "Pending", "Verification Status": "pending_review",
    };
    records.Sessions = [];
    records.Renewals = [{ id: "recRenewal", fields: {
      renewal_session_id: sessionId, payment_intent_session_id: sessionId, line_user_id: lineId,
      requested_package: "premium", renewal_amount_thb: 2500, renewal_flow_status: "identity_linked",
    } }];
    records.Members = [{ id: "recMember", fields: { line_id: lineId, member_id: "fixture-member", "Contact Email": "fixture@example.test" } }];
    records.Audit = [];
  }
  let telegramHealthy = true;
  const airtable = async (request) => {
    const url = new URL(request.url);
    assert.equal(url.hostname, "api.airtable.com");
    const [, , table, recordId] = decodeURIComponent(url.pathname).split("/").filter(Boolean);
    if (table === "Payout Evidence" && request.method === "GET") return Response.json({ records: [] });
    const rows = records[table];
    assert.ok(rows, `unexpected table ${table}`);
    if (request.method === "GET") {
      if (recordId) return Response.json(rows.find((r) => r.id === recordId) || {}, { status: rows.some((r) => r.id === recordId) ? 200 : 404 });
      const formula = url.searchParams.get("filterByFormula") || "";
      if (formula.startsWith("OR(FIND(")) {
        const values = [...formula.matchAll(/FIND\('([^']+)'/g)].map(match => match[1]);
        const refs = [...formula.matchAll(/\{payment_ref\}='([^']+)'/g)].map(match => match[1]);
        return Response.json({ records: rows.filter(row => values.some(value => String(row.fields.note || "").includes(value)) || refs.includes(row.fields.payment_ref)) });
      }
      const clauses = [...formula.matchAll(/\{([^}]+)\}='([^']*)'/g)];
      assert.ok(clauses.length, "expected exact filter");
      const match = (r, [, field, value]) => (r.fields[field] ?? "") === value;
      // Like Airtable: one answer uses field names or field ids, never both.
      const byId = url.searchParams.get("returnFieldsByFieldId") === "true";
      const answer = r => ({ ...r, fields: Object.fromEntries(Object.entries(r.fields).filter(([name]) => /^fld[A-Za-z0-9]{14}$/.test(name) === byId)) });
      return Response.json({ records: rows.filter(r => formula.startsWith("OR(")
        ? clauses.some(clause => match(r, clause))
        : clauses.every(clause => match(r, clause))).map(answer) });
    }
    const body = await request.json();
    if (request.method === "POST") {
      if (renewal && table === "Audit") {
        const row = { id: "recAudit", fields: body.records[0].fields };
        rows.push(row);
        return Response.json({ records: [row] });
      }
      assert.equal(table, "Proofs", "intake never writes money truth");
      const row = { id: `recProof${++calls.proofCreates}`, fields: body.fields || body.records[0].fields };
      rows.push(row);
      return Response.json(body.records ? { records: [row] } : row);
    }
    assert.equal(request.method, "PATCH");
    assert.ok(table === "Proofs" || renewal && table === "Renewals", "only evidence and LIFF projection may be patched");
    const row = rows.find((r) => r.id === recordId);
    Object.assign(row.fields, body.fields);
    if (renewal && table === "Proofs" && body.fields["MMD — LIFF Renewal Sessions"]) {
      // Airtable populates the reciprocal link on the related record.
      for (const target of records.Renewals.filter(r => body.fields["MMD — LIFF Renewal Sessions"].includes(r.id))) {
        target.fields["Payment Proof"] = [...new Set([...(target.fields["Payment Proof"] || []), row.id])];
      }
    }
    return Response.json(row);
  };
  const env = {
    AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test",
    AIRTABLE_TABLE_PAYMENTS: "Payments", AIRTABLE_TABLE_PAYMENT_PROOFS: "Proofs", AIRTABLE_TABLE_SESSIONS: "Sessions",
    AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS: "Renewals", AIRTABLE_TABLE_MEMBERS: "Members", AIRTABLE_TABLE_ACCESS_LOG: "Audit",
    AIRTABLE_HTTP: { fetch: airtable },
    LINE_SLIP_EVIDENCE: bucket, PAYMENT_SLIP_EVIDENCE: bucket,
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-only", ALLOWED_ORIGINS: "https://www.mmdbkk.com",
    PAY_SESSIONS_KV: { async put(key, value) { kv.set(key, value); }, async get(key) { return kv.get(key); } },
    AUTH_SERVICE_PAYMENTS_TO_TELEGRAM: "test", AUTH_SERVICE_LINE_TO_TELEGRAM: "test", TELEGRAM_OPS_CHAT_ID: "-1003546439681",
    TELEGRAM_WORKER: { async fetch(request) {
      if (request.url.endsWith("/proof-document")) {
        calls.telegramDocuments++;
        const form = await request.formData();
        assert.equal(form.get("message_thread_id"), renewal ? "20" : "22");
        assert.match(String(form.get("caption") || ""), renewal ? /💳 Premium/ : /สถานะ:/);
        assert.match(String(form.get("caption") || ""), /ยังไม่ยืนยันเงินเข้า|ได้รับสลิปแล้ว · รอเช็กยอด/);
        if (!renewal) assert.match(String(form.get("caption") || ""), /บัดเจ็ตรวม:/);
        assert.ok((await form.get("document").arrayBuffer()).byteLength);
      } else {
        calls.telegramMessages++;
        calls.telegramPayloads.push(await request.clone().json().catch(() => ({})));
      }
      return Response.json({ ok: telegramHealthy, message_id: telegramHealthy ? 42 : null }, { status: telegramHealthy ? 200 : 503 });
    } },
  };
  const iat = Math.floor(Date.now() / 1000);
  const claims = { role: "customer", kind: "customer_confirm", session_id: sessionId, payment_ref: paymentRef, payment_type: stage, iat, exp: iat + 3600 };
  const token = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, token, claims);
  return {
    env, records, calls, bucket, paymentRef, token, airtable,
    telegramHealthy(value) { telegramHealthy = value; },
    async web(content = "synthetic proof, no customer data", extra = {}) {
      const form = new FormData();
      for (const [name, value] of Object.entries({ payment_ref: paymentRef, session_id: sessionId, payment_stage: stage, source_page: renewal ? "public_pay" : "sigil_pay_v22", t: token, ...extra })) form.append(name, value);
      form.append("file", new File([content], "proof.png", { type: "image/png" }));
      const response = await handleUnifiedSlipEvidence(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", { method: "POST", headers: { origin: "https://www.mmdbkk.com" }, body: form }), env, async () => {
        calls.downstream++;
        return Response.json({ ok: true, evidence_only: true });
      });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      assert.equal(response.headers.get("access-control-allow-origin"), "https://www.mmdbkk.com");
      return body;
    },
    async line(content = "synthetic proof, no customer data") {
      const bytes = new TextEncoder().encode(content);
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte => byte.toString(16).padStart(2,"0")).join("");
      const image = { body: bytes.buffer, mimeType: "image/png", extension: "png", byteSize: bytes.length, sha256: hash };
      return LINE_GROUP_INGRESS_INTERNALS.persistAcceptedEvidence(env, {
        proofId: "line_test", contextText: "deposit sess-shared", image, sourceType: "user", lineUserId: "U11111111111111111111111111111111",
        analysis: {
          accepted: true, customer: { status: "matched", display_name: "Test Customer", source: "clients.line_user_id" },
          links: { client: "recClient", session: "recSession" },
          extraction: { payment_ref: "BANK-TRANSACTION-123", amount_thb: 7500 },
          payment_intelligence: { inferred_stage: "deposit", inferred_label: "Deposit" },
          job_correlation: { status: "exact", selected: { session_record_id: "recSession", session_id: "sess-shared" } },
          ops_route: { topic: "payment", reason: "service_payment" },
        },
      });
    },
    async details() {
      const response = await handleConfirmationDetails(new Request("https://sigil.mmdbkk.com/v1/confirm/details", {
        method: "POST", headers: { "content-type": "application/json", origin: "https://www.mmdbkk.com" }, body: JSON.stringify({ t: token, expected_role: "customer" }),
      }), env);
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

async function finalCheckoutFixture() {
  const h = await fixture();
  const finalRef = await stablePaymentRef("sess-shared", "final");
  Object.assign(h.records.Payments[0].fields, {
    amount_thb: 6000, [F.amount]: 6000, [F.status]: "Paid", [F.verification]: "verified", [F.intent]: "Confirmed",
  });
  Object.assign(h.records.Sessions[0].fields, {
    [F.total]: 20000, [F.customerDue]: 20000,
    fldwl9Gs5tYlXG5ls: '[SIGIL Pricing v1] {"net_price_thb":20000,"deposit_due_thb":6000,"deposit_received_thb":0,"balance_thb":20000}',
  });
  const final = { id: "recFinal", fields: {
    payment_ref: finalRef, "Payment Reference": finalRef, session_id: "sess-shared", payment_stage: "final", amount_thb: 14000, Client: ["recClient"],
    [F.ref]: finalRef, [F.paymentSession]: "sess-shared", [F.stage]: "final", [F.amount]: 14000,
    [F.status]: "Pending", [F.verification]: "pending_review", [F.intent]: "Pending Confirmation",
  } };
  h.records.Payments.push(final);
  h.calls.moneyWrites = 0;
  const transport = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init), url = new URL(request.url);
    if (url.pathname.includes("/Payments") && request.method !== "GET") {
      h.calls.moneyWrites++;
      return Response.json({ error: "fixture_forbids_financial_writes" }, { status: 500 });
    }
    if (h.failLedger && url.pathname.endsWith("/Payments") && url.searchParams.has("pageSize")) return new Response("", { status: 503 });
    if (h.failProof && url.pathname.endsWith("/Proofs") && request.method === "GET") return new Response("", { status: 503 });
    return h.airtable(request);
  };
  h.env.AIRTABLE_HTTP.fetch = transport;
  h.env.PAY_SESSIONS_KV.put = async () => assert.fail("continuing checkout must not issue new authorization");
  async function upload(content = "synthetic final proof", extra = {}) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ payment_ref: finalRef, session_id: "sess-shared", payment_stage: "final", source_page: "sigil_pay_v22", t: h.token, ...extra })) form.append(key, value);
    form.append("file", new File([content], "final.png", { type: "image/png" }));
    return handleUnifiedSlipEvidence(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", {
      method: "POST", headers: { origin: "https://www.mmdbkk.com" }, body: form,
    }), h.env, request => {
      h.calls.downstream++;
      return phase1Worker.fetch(request, h.env, {});
    });
  }
  return Object.assign(h, { finalRef, final, transport, upload });
}

test("original deposit checkout uploads the current final balance through the real downstream without changing money", async () => {
  const h = await finalCheckoutFixture(), original = globalThis.fetch;
  globalThis.fetch = h.transport;
  try {
    const details = await h.details();
    assert.equal(details.payment_ref, h.finalRef); assert.equal(details.payment.stage, "final"); assert.equal(details.payment.amount_due_thb, 14000);
    const before = JSON.stringify([h.records.Payments, h.records.Sessions]);
    async function send(content) {
      const response = await h.upload(content, { payment_ref: details.payment_ref, payment_stage: details.payment.stage, session_id: details.session_id });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      return body;
    }
    const first = await send("final image one");
    assert.equal(first.duplicate, false); assert.equal(first.airtable_write.skipped, true);
    assert.equal((await send("final image one")).duplicate, true);
    assert.equal((await send("final image two")).duplicate, false);
    assert.equal((await send("final image two")).duplicate, true);
    assert.equal(h.calls.downstream, 2); assert.equal(h.calls.proofCreates, 2); assert.equal(h.calls.moneyWrites, 0);
    assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), before);
    assert.ok(h.records.Proofs.every(row => row.fields.payment_ref === h.finalRef && row.fields.status === "pending"));
    assert.ok(h.records.Proofs.every(row => JSON.stringify(row.fields.payment) === JSON.stringify([h.final.id])));

    // Official verification is an independent fixture event. Supplemental evidence
    // must not downgrade its receipt or create another Payment.
    Object.assign(h.final.fields, { [F.status]: "Paid", [F.verification]: "verified", [F.intent]: "Confirmed" });
    const verified = JSON.stringify([h.records.Payments, h.records.Sessions]);
    assert.equal((await send("late supplemental image")).duplicate, false);
    assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), verified);
    assert.equal(h.calls.moneyWrites, 0); assert.equal(h.records.Payments.length, 2);
  } finally { globalThis.fetch = original; }
});

test("a balance slip sent before the model arrives opens the bill at the ledger amount, once", async () => {
  const h = await finalCheckoutFixture(), original = globalThis.fetch, opened = [];
  h.records.Payments.pop();
  const transport = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init), url = new URL(request.url);
    if (request.method === "POST" && url.pathname.endsWith("/Payments")) {
      const fields = (await request.json()).records?.[0]?.fields;
      opened.push(fields);
      const row = { id: "recOpened", fields: { ...fields, payment_ref: fields[F.ref], "Payment Reference": fields[F.ref], session_id: fields[F.paymentSession],
        payment_stage: "final", amount_thb: fields[F.amount], Client: ["recClient"] } };
      h.records.Payments.push(row);
      return Response.json({ records: [row] });
    }
    // The issuer also refreshes the two displayed totals on the session.
    if (request.method === "PATCH" && url.pathname.includes("/Sessions/")) {
      const { fields } = await request.json();
      assert.deepEqual(Object.keys(fields).sort(), [F.paidSum, F.customerDue].sort());
      return Response.json({ id: h.records.Sessions[0].id, fields });
    }
    return h.transport(request);
  };
  h.env.AIRTABLE_HTTP.fetch = transport;
  globalThis.fetch = transport;
  try {
    const first = await h.upload("balance paid early"), body = await first.json();
    assert.equal(first.status, 200, JSON.stringify(body));
    assert.equal(opened.length, 1);
    assert.equal(opened[0][F.amount], 14000);
    assert.equal(opened[0][F.status], "Pending", "opening a bill never confirms money");
    assert.equal((await h.upload("second picture")).status, 200);
    assert.equal(opened.length, 1);
  } finally { globalThis.fetch = original; }
});

test("original checkout cannot change the final job or bypass current ledger and collection holds", async () => {
  const cases = [
    ["other session", h => ({ session_id: "sess-other" }), 409],
    ["other payment", h => ({ payment_ref: "pay_some_other_final" }), 409],
    ["wrong stage", h => ({ payment_stage: "deposit" }), 409],
    ["invalid signature", h => ({ t: h.token + "x" }), 401],
    ["unverified deposit", h => { Object.assign(h.records.Payments[0].fields, { [F.status]: "Pending", [F.verification]: "pending_review" }); }, 409],
    ["missing final, deposit not verified", h => { h.records.Payments.pop(); Object.assign(h.records.Payments[0].fields, { [F.status]: "Pending", [F.verification]: "pending_review" }); }, 409],
    ["missing final, balance due after work", h => { h.records.Payments.pop(); h.records.Sessions[0].fields.fldwl9Gs5tYlXG5ls = '[SIGIL Pricing v1] {"deposit_policy":"curated_agreed_v1","net_price_thb":20000,"deposit_due_thb":6000,"balance_due_when":"after_work"}'; }, 409],
    ["final belongs to another session", h => { h.final.fields[F.paymentSession] = "sess-other"; }, 409],
    ["changed final amount", h => { h.final.fields[F.amount] = 13999; }, 409],
    ["ledger outage", h => { h.failLedger = true; }, 503],
    ["proof outage", h => { h.failProof = true; }, 503],
    ["before finished work", h => { h.records.Sessions[0].fields.fldwl9Gs5tYlXG5ls = '[SIGIL Pricing v1] {"deposit_policy":"curated_agreed_v1","net_price_thb":20000,"deposit_due_thb":6000,"balance_due_when":"after_work"}'; }, 409],
  ];
  for (const [name, change, status] of cases) {
    const h = await finalCheckoutFixture(), extra = change(h) || {}, original = globalThis.fetch;
    globalThis.fetch = h.transport;
    try {
      const before = JSON.stringify([h.records.Payments, h.records.Sessions]);
      const response = await h.upload("denied image", extra), body = await response.json();
      assert.equal(response.status, status, `${name}: ${JSON.stringify(body)}`);
      assert.equal(h.calls.downstream, 0, name); assert.equal(h.calls.proofCreates, 0, name); assert.equal(h.calls.moneyWrites, 0, name);
      assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), before, name);
      assert.ok([...h.bucket.objects.keys()].every(key => !key.startsWith("web-payment-proofs/") && !key.startsWith("mmd-shop-payment-proofs/")), name);
    } finally { globalThis.fetch = original; }
  }
});

test("canonical deposit proof bypasses the actual legacy money writer only after authentication", async () => {
  const h = await finalCheckoutFixture(), original = globalThis.fetch;
  globalThis.fetch = h.transport;
  try {
    const before = JSON.stringify([h.records.Payments, h.records.Sessions]);
    const response = await h.upload("deposit supplement", { payment_ref: h.paymentRef, payment_stage: "deposit" });
    const body = await response.json();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(h.calls.moneyWrites, 0, "legacy downstream must not write or recreate a canonical Payment");
    assert.equal(body.airtable_write.skipped, true); assert.equal(h.calls.proofCreates, 1);
    assert.equal(JSON.stringify([h.records.Payments, h.records.Sessions]), before);
  } finally { globalThis.fetch = original; }
});

test("a client supplied unified marker cannot skip the legacy Payment writer", async () => {
  const h = await fixture(), original = globalThis.fetch;
  let paymentWrites = 0;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === "PATCH" && new URL(request.url).pathname.endsWith("/Payments/recPayment")) {
      paymentWrites++;
      return Response.json(h.records.Payments[0]);
    }
    return h.airtable(request);
  };
  try {
    const form = new FormData();
    form.set("payment_ref", h.paymentRef); form.set("session_id", "sess-shared"); form.set("payment_stage", "deposit");
    const response = await phase1Worker.fetch(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", {
      method: "POST", headers: { "x-mmd-unified-slip-evidence": "1" }, body: form,
    }), h.env, {});
    const body = await response.json();
    assert.equal(response.status, 200); assert.equal(paymentWrites, 1);
    assert.equal(body.airtable_write.mode, "update"); assert.notEqual(body.airtable_write.skipped, true);
  } finally { globalThis.fetch = original; }
});

test("LIFF renewal checkout shares one proof from web upload and Telegram retry through Admin verification", async () => {
  const h = await fixture({ renewal: true });
  const { env, records, calls, paymentRef } = h;
  const payment = records.Payments[0];
  const renewal = records.Renewals[0];
  let settlements = 0;
  let reviewedPayment;
  env.INTERNAL_TOKEN = "fixture-internal";
  env.AUTH_SERVICE_ADMIN_TO_PAYMENTS = "fixture-admin-to-payments";
  env.PAYMENTS_WORKER = { async fetch(incoming) {
    // The term check reads tables this fixture does not have; membership-line-binding.test.mjs covers it.
    const { membership_no_rights_checked: confirmed, ...input } = await incoming.json();
    assert.equal(confirmed, true);
    const request = new Request(incoming.url, { method: "POST", headers: incoming.headers, body: JSON.stringify(input) });
    return handleReviewedProof(request, env, null, async (approval) => {
      // Isolate the bank confirmation and canonical money writer from this integration.
      settlements++;
      assert.equal(approval.payment_ref, paymentRef);
      assert.equal(approval.amount_thb, 2500);
      assert.equal(approval.package_code, "premium");
      assert.equal(approval.member_email, "fixture@example.test");
      payment.fields["Payment Status"] = "Paid";
      payment.fields["Verification Status"] = "verified";
      return Response.json({ ok: true, payment_ref: paymentRef, payment_stage: "membership" });
    }).then(async response => {
      reviewedPayment = await response.clone().json();
      return response;
    });
  } };
  function review(proofId) {
    return handlePaymentReviewRequest(new Request("https://www.mmdbkk.com/v1/admin/payments/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "approve", membership_no_rights_checked: true, proof_id: proofId, idempotency_key: "fixture-renewal-review", admin_reason: "Fixture reviewed by owner" }),
    }), env, { id: "fixture-owner", role: "owner" });
  }

  h.telegramHealthy(false);
  const receipt = await h.web();
  const proof = records.Proofs[0];
  assert.equal(receipt.liff_proof_sync.status, "linked");
  assert.equal(receipt.telegram_retry_queued, true);
  assert.equal(proof.fields.status, "pending");
  assert.equal(payment.fields["Payment Status"], "Pending");
  assert.equal(settlements, 0);
  assert.deepEqual(proof.fields.payment, [payment.id]);
  assert.deepEqual(renewal.fields["Payment Proof"], [proof.id]);
  assert.ok(renewal.fields.proof_uploaded_at);
  assert.equal(renewal.fields.verified_at, undefined);

  h.telegramHealthy(true);
  assert.equal((await drainWebProofNotifications(env, { now: Date.now() + 120000 })).delivered, 1);
  assert.equal(calls.telegramDocuments, 2);
  assert.match(proof.fields.note, /telegram_delivered=true/);
  assert.equal(payment.fields["Payment Status"], "Pending");

  const approval = await review(receipt.proof_id);
  assert.equal(approval.status, 200, JSON.stringify(await approval.clone().json()));
  const result = await approval.json();
  assert.equal(result.payment_ref, paymentRef);
  assert.equal(result.audit_write_failed, false);
  assert.equal(reviewedPayment.liff_proof_sync.status, "linked");
  assert.equal(reviewedPayment.liff_proof_sync.verified, true);
  assert.equal(proof.fields.status, "verified");
  assert.equal(payment.fields["Verification Status"], "verified");
  assert.ok(renewal.fields.verified_at);
  assert.equal(JSON.parse(records.Audit[0].fields["After JSON"]).payment_ref, paymentRef);
  const replay = await (await review(receipt.proof_id)).json();
  assert.equal(replay.money_truth_changed, false);
  assert.equal(settlements, 1);
  assert.equal(calls.proofCreates, 1);
});

test("LINE first: bank ref is preserved, payment page sees evidence, web upload is duplicate", async () => {
  const h = await fixture();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => h.airtable(input instanceof Request ? input : new Request(input, init));
  try {
    await h.line();
    const proof = h.records.Proofs[0];
    assert.equal(proof.fields.payment_ref, h.paymentRef);
    assert.deepEqual(proof.fields.payment, ["recPayment"]);
    assert.equal(JSON.parse(proof.fields.note).extraction.bank_transaction_ref, "BANK-TRANSACTION-123");
    assert.equal(proof.fields.status, "pending");
    const details = await h.details();
    assert.equal(details.payment.proof_received, true);
    assert.equal(details.payment.verified, false);
    assert.equal((await h.web()).duplicate, true);
    assert.equal(h.calls.proofCreates, 1);
    assert.equal(h.calls.downstream, 0);
    assert.equal(h.calls.telegramDocuments, 0);
  } finally { globalThis.fetch = original; }
});

test("web first: verified original receives a separate pending LINE duplicate without another money row", async () => {
  const h = await fixture();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => h.airtable(input instanceof Request ? input : new Request(input, init));
  try {
    assert.equal((await h.web()).telegram_file_received, true);
    h.records.Proofs[0].fields.status = "verified";
    Object.assign(h.records.Payments[0].fields, { fldJ7a0Ube9F0bmRy: "verified", "Verification Status": "verified", fldEJ1hmm7KwWuI6q: "paid", "Payment Status": "paid", Amount: 7500 });
    assert.equal((await h.line()).deduped, false);
    assert.equal(h.calls.proofCreates, 2);
    assert.equal(h.records.Payments.length, 1);
    assert.equal(h.records.Proofs[1].fields.status, "pending");
    assert.equal(JSON.parse(h.records.Proofs[1].fields.note).session_binding.duplicate_of.proof_id, h.records.Proofs[0].fields.proof_id);
    assert.equal(h.calls.telegramDocuments, 1);
    assert.equal(h.calls.telegramMessages, 1);
    assert.match(h.calls.telegramPayloads[0].text, /หลักฐานซ้ำ/);
    assert.equal(h.records.Proofs[0].fields.status, "verified");
  } finally { globalThis.fetch = original; }
});

test("the same Payment Ref never discards a different web or LINE image as a duplicate transfer", async () => {
  for (const channel of ["web", "line"]) {
    const h=await fixture(), original=globalThis.fetch;
    globalThis.fetch=async(input,init)=>h.airtable(input instanceof Request?input:new Request(input,init));
    try {
      await h.web();
      const second=await h[channel]("another image that still needs review");
      assert.equal(second.duplicate ?? second.deduped,false);
      assert.equal(h.calls.proofCreates,2); assert.notEqual(h.records.Proofs[0].fields.proof_id,h.records.Proofs[1].fields.proof_id);
      assert.ok(h.records.Proofs.every(row=>row.fields.status==="pending"));
      assert.equal(h.records.Payments.length,1); assert.equal(h.records.Sessions.length,1);
      if(channel==="web") { assert.equal((await h.web("another image that still needs review")).duplicate,true); assert.equal(h.calls.proofCreates,2); }
    } finally { globalThis.fetch=original; }
  }
});

test("web pending then LINE unreadable evidence remains pending for manual review without marking received", async () => {
  const h=await fixture(), original=globalThis.fetch;
  globalThis.fetch=async(input,init)=>h.airtable(input instanceof Request?input:new Request(input,init));
  try {
    await h.web();
    const proof=h.records.Proofs[0], hash=/evidence_sha256=([a-f0-9]{64})/.exec(proof.fields.note)[1];
    const result=await LINE_GROUP_INGRESS_INTERNALS.persistAcceptedEvidence(h.env,{
      proofId:"line_same_picture",sourceType:"user",lineUserId:"U11111111111111111111111111111111",
      image:{body:new TextEncoder().encode("synthetic proof, no customer data").buffer,mimeType:"image/png",extension:"png",byteSize:33,sha256:hash},
      analysis:{accepted:true,customer:{status:"matched",display_name:"Synthetic"},links:{client:"recClient"},extraction:{amount_thb:null,extraction_method:"none"},payment_intelligence:{inferred_stage:"unknown"},job_correlation:{status:"unresolved"},ops_route:{topic:"payment",reason:"synthetic",should_alert:false}},
    });
    assert.equal(result.deduped,false); assert.equal(h.calls.proofCreates,2); assert.equal(h.calls.downstream,1);
    assert.equal(h.calls.telegramMessages,1); assert.match(h.calls.telegramPayloads[0].text,/หลักฐานซ้ำ/);
    assert.ok(h.calls.telegramPayloads[0].text.includes("proof_id=line_same_picture&amp;focus=verify"));
    assert.equal(h.records.Proofs[1].fields.status, "pending");
    assert.equal(h.records.Proofs[1].fields.session, undefined);
    assert.equal(h.records.Proofs[1].fields.payment, undefined);
    assert.equal(result.manualReviewRequired, true);
    assert.equal(h.records.Proofs[0].fields.status,"pending"); assert.equal(h.records.Payments[0].fields.fldEJ1hmm7KwWuI6q,"pending");
    assert.equal(result.paymentStage,"deposit");
  } finally { globalThis.fetch=original; }
});

test("Telegram failure retries the saved proof without recreating proof or payment", async () => {
  const h = await fixture();
  h.telegramHealthy(false);
  const first = await h.web();
  assert.equal(first.evidence_submitted, true);
  assert.equal(first.telegram_retry_queued, true);
  assert.equal(first.telegram_file_received, false);
  assert.equal((await h.web()).duplicate, true);
  assert.equal(h.calls.telegramDocuments, 1, "respect retry backoff");
  h.telegramHealthy(true);
  const sweep = await drainWebProofNotifications(h.env, { now: Date.now() + 120000 });
  assert.equal(sweep.delivered, 1, "keep the original proof-delivery counters separate from duplicate warnings");
  assert.equal(sweep.duplicate_notifications.delivered, 1);
  assert.equal(h.calls.telegramDocuments, 2);
  assert.equal(h.calls.proofCreates, 1);
  assert.equal(h.calls.downstream, 1);
  assert.match(h.records.Proofs[0].fields.note, /telegram_delivered=true/);
  assert.equal(h.records.Proofs[0].fields.status, "pending");
  await h.web();
  await drainWebProofNotifications(h.env, { now: Date.now() + 300000 });
  assert.equal(h.calls.telegramDocuments, 2);
});

test("signed web slip failure alerts Ops instead of failing silently", async () => {
  const h = await fixture();
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => h.airtable(input instanceof Request ? input : new Request(input, init));
  try {
    const form = new FormData();
    for (const [name, value] of Object.entries({ payment_ref: h.paymentRef, session_id: "sess-shared", payment_stage: "deposit", source_page: "sigil_pay_v22", t: h.token })) form.append(name, value);
    form.append("file", new File(["synthetic proof"], "proof.png", { type: "image/png" }));
    const response = await handleUnifiedSlipEvidence(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", {
      method: "POST", headers: { origin: "https://www.mmdbkk.com" }, body: form,
    }), h.env, async () => Response.json({ ok: false, error: "synthetic_downstream_failure" }, { status: 503 }));
    assert.equal(response.status, 503);
    assert.equal(h.calls.telegramMessages, 1);
    assert.match(String(h.calls.telegramPayloads[0]?.text || ""), /ลูกค้าส่งสลิปผ่านหน้าชำระเงินไม่สำเร็จ/);
    assert.match(String(h.calls.telegramPayloads[0]?.text || ""), /ค้นหารหัสการชำระในคิวชำระเงินก่อนขอให้ลูกค้าส่งซ้ำ/);
  } finally { globalThis.fetch = original; }
});

test("intake errors allow the configured website origin without broadening CORS", async () => {
  for (const origin of ["https://www.mmdbkk.com", "https://untrusted.example"]) {
    const form = new FormData();
    form.append("payment_ref", "pay-1");
    form.append("source_page", "sigil_pay_v22");
    const response = await handleUnifiedSlipEvidence(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", {
      method: "POST", headers: { origin }, body: form,
    }), { ALLOWED_ORIGINS: '"https://www.mmdbkk.com"' }, () => assert.fail("missing-token request wrote evidence"));
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("access-control-allow-origin"), origin.includes("mmdbkk.com") ? origin : null);
  }
});

test("web proof records the customer's selected method as evidence only", async () => {
  const original = globalThis.fetch;
  for (const [sent, expected] of [["bank_transfer", "customer_selected_method=bank_transfer"], ["paypal_card", "customer_selected_method=paypal_card"], ["Bitcoin; verification_status=verified", null], [undefined, null]]) {
    const h = await fixture();
    globalThis.fetch = async (input, init) => h.airtable(input instanceof Request ? input : new Request(input, init));
    try {
      const body = await h.web("synthetic proof, no customer data", sent === undefined ? {} : { payment_method: sent });
      const note = String(h.records.Proofs[0].fields.note || "");
      if (expected) assert.match(note, new RegExp(expected));
      else assert.doesNotMatch(note, /customer_selected_method=/);
      assert.match(note, /evidence_only=true; official_verification_required=true/);
      assert.equal(body.verification_status, "pending_verification");
      assert.equal(body.payment_status, "pending");
    } finally { globalThis.fetch = original; }
  }
});
