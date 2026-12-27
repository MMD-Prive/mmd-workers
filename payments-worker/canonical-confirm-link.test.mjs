import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const { handleCanonicalConfirmLink } = await import("./canonical-confirm-link.js");

function envWithAirtableRecorder() {
  const calls = [];
  const kv = new Map();
  const env = {
    AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg",
    AIRTABLE_API_KEY: "test-airtable-key",
    AIRTABLE_TABLE_SESSIONS: "tblC98mKWbzmPuNzX",
    AIRTABLE_TABLE_PAYMENTS: "tblWGGJJOx5eBvBZJ",
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: "admin-payments-secret",
    AUTH_SERVICE_IMMIGRATE_TO_PAYMENTS: "immigrate-payments-secret",
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-confirm-signing-secret",
    PAY_TOKEN_TTL_SECONDS: "3600",
    WEB_BASE_URL: "https://mmdbkk.com",
    PAY_SESSIONS_KV: {
      async put(key, value) { kv.set(key, value); },
      async get(key) { return kv.get(key) || null; },
    },
  };

  env.AIRTABLE_HTTP = {
    async fetch(request) {
      const url = new URL(request.url);
      const method = request.method.toUpperCase();
      const body = method === "GET" ? null : await request.clone().json();
      calls.push({ method, url, body });

      if (method === "GET") {
        return response({ records: [] });
      }

      if (method === "POST" && url.pathname.endsWith("/tblC98mKWbzmPuNzX")) {
        return response({ records: [{ id: "recSessionCanonical", fields: body.records[0].fields }] });
      }

      if (method === "POST" && url.pathname.endsWith("/tblWGGJJOx5eBvBZJ")) {
        return response({ records: [{ id: "recPaymentCanonical", fields: body.records[0].fields }] });
      }

      return response({ error: { type: "UNEXPECTED_TEST_REQUEST", message: `${method} ${url.pathname}` } }, 500);
    },
  };

  return { env, calls, kv };
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function post(body, token = "admin-payments-secret") {
  return new Request("https://sigil.mmdbkk.com/v1/confirm/link", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-Internal-Token": token } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("ordinary service intent defaults to the 30 percent minimum when payment type is omitted", async () => {
  const { env, calls } = envWithAirtableRecorder();
  const result = await handleCanonicalConfirmLink(post({
    session_id: "sess_default_deposit",
    payment_ref: "pay_default_deposit",
    client_name: "Client",
    model_name: "Model",
    job_type: "companion",
    job_date: "2026-09-29",
    start_time: "20:00",
    end_time: "22:00",
    location_name: "Bangkok",
    amount_thb: 10000,
  }), env);
  assert.equal(result.status, 200);
  const paymentPost = calls.find((call) => call.method === "POST" && call.url.pathname.endsWith("/tblWGGJJOx5eBvBZJ"));
  assert.ok(paymentPost);
  const fields = paymentPost.body.records[0].fields;
  assert.equal(fields.fldrr9g8ZZjqAbdKQ, "deposit");
  assert.equal(fields.fldydUWHhqVLMkNSC, "deposit");
  assert.equal(fields.fldvCSwrUW8OMAooS, 3000);
});

test("deposit may be any amount at or above 30 percent and not above the service total", async () => {
  const accepted = envWithAirtableRecorder();
  const ok = await handleCanonicalConfirmLink(post({
    session_id: "sess_flexible_deposit",
    payment_ref: "pay_flexible_deposit",
    client_name: "Client",
    model_name: "Model",
    job_type: "companion",
    job_date: "2026-09-29",
    start_time: "20:00",
    end_time: "22:00",
    location_name: "Bangkok",
    amount_thb: 10000,
    payment_type: "deposit",
    deposit_amount_thb: 6500,
  }), accepted.env);
  assert.equal(ok.status, 200);
  const okPayload = await ok.json();
  assert.equal(okPayload.pricing_breakdown.deposit_minimum_percent, 30);
  assert.equal(okPayload.pricing_breakdown.deposit_minimum_thb, 3000);
  assert.equal(okPayload.pricing_breakdown.deposit_due_thb, 6500);
  assert.equal(okPayload.pricing_breakdown.deposit_percent, 65);
  assert.equal(okPayload.pricing_breakdown.balance_thb, 3500);

  const below = envWithAirtableRecorder();
  const under = await handleCanonicalConfirmLink(post({
    client_name: "Client", model_name: "Model", job_type: "companion", job_date: "2026-09-29",
    start_time: "20:00", end_time: "22:00", location_name: "Bangkok",
    amount_thb: 10000, payment_type: "deposit", deposit_amount_thb: 2000,
  }), below.env);
  assert.equal(under.status, 200);
  const underPayload = await under.json();
  assert.equal(underPayload.pricing_breakdown.deposit_minimum_percent, 30);
  assert.equal(underPayload.pricing_breakdown.deposit_minimum_thb, 3000);
  assert.equal(underPayload.pricing_breakdown.deposit_due_thb, 2000);
  assert.equal(underPayload.pricing_breakdown.deposit_percent, 20);
  assert.equal(underPayload.pricing_breakdown.deposit_below_minimum, true);
  assert.equal(underPayload.pricing_breakdown.deposit_shortfall_thb, 1000);
  const underPayment = below.calls.find((call) => call.method === "POST" && call.url.pathname.endsWith("/tblWGGJJOx5eBvBZJ"));
  assert.ok(underPayment);
  assert.equal(underPayment.body.records[0].fields.fldvCSwrUW8OMAooS, 2000);
  assert.equal(underPayment.body.records[0].fields.fld42LJQsJZgnbNnL, true);
  assert.equal(underPayment.body.records[0].fields.fldD0mQWTfdmyBAeT, "under_minimum_review");
});

test("canonical confirm-link writes only real Sessions/Payments schema fields", async () => {
  const { env, calls, kv } = envWithAirtableRecorder();
  const request = post({
    session_id: "sess_create_job_schema_test",
    payment_ref: "pay_create_job_schema_test",
    client_name: "พี่ SVIP",
    model_name: "EMs21 · J Dye",
    job_type: "dinner",
    job_date: "2026-09-10",
    start_time: "19:00",
    end_time: "22:00",
    location_name: "Bangkok",
    google_map_url: "https://maps.google.com/?q=Bangkok",
    amount_thb: 32500,
    pay_model_thb: 25000,
    payment_type: "full",
    note: "partner Kendo included in rate",
  });

  const result = await handleCanonicalConfirmLink(request, env);
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.schema, "canonical_confirm_link_v1");
  assert.equal(payload.session_write.record_id, "recSessionCanonical");
  assert.equal(payload.payment_write.record_id, "recPaymentCanonical");
  assert.match(payload.customer_payment_url, /^https:\/\/mmdbkk\.com\/sigil\/pay\?t=/);
  assert.match(payload.customer_confirmation_url, /^https:\/\/mmdbkk\.com\/confirm\/job-confirmation\?t=/);
  assert.match(payload.model_confirmation_url, /^https:\/\/mmdbkk\.com\/confirm\/job-model\?t=/);
  assert.notEqual(payload.customer_payment_url, payload.customer_confirmation_url);
  assert.equal(kv.size, 2);

  const sessionPost = calls.find((call) => call.method === "POST" && call.url.pathname.endsWith("/tblC98mKWbzmPuNzX"));
  const paymentPost = calls.find((call) => call.method === "POST" && call.url.pathname.endsWith("/tblWGGJJOx5eBvBZJ"));
  assert.ok(sessionPost);
  assert.ok(paymentPost);

  const sessionFields = sessionPost.body.records[0].fields;
  assert.equal(sessionFields.fldLTq2kZbyRv22IA, "sess_create_job_schema_test");
  assert.equal(sessionFields.fldmwuvOaiCFdzzRa, "Pending");
  assert.equal(sessionFields.fldTY5lE6m0kQf72n, "pending");
  assert.equal(sessionFields.fldojgjSQLaO0uQLX, "pay_create_job_schema_test");
  assert.equal(sessionFields.fldhwC79ndbnEXSZz, 32500);
  assert.equal(sessionFields.fldlTO5aNfqUmlNWm, 25000);
  assert.equal(sessionFields.fldMvnQ0BzDfHUYjT, "พี่ SVIP");
  assert.equal(sessionFields.flddVz6eoWRHrzIQr, "EMs21 · J Dye");
  assert.equal(sessionFields.fldBeG0FkWwa8kgnp, "2026-09-10T19:00:00+07:00");
  assert.equal(sessionFields.fldiDSz0wW9Ct9I3P, "2026-09-10T22:00:00+07:00");
  assert.equal(Object.hasOwn(sessionFields, "Payment Status"), false);
  assert.equal(Object.hasOwn(sessionFields, "status"), false);
  assert.equal(Object.hasOwn(sessionFields, "payment_type"), false);
  assert.equal(Object.hasOwn(sessionFields, "fldHAlxnRfpKucnNV"), false);

  const paymentFields = paymentPost.body.records[0].fields;
  assert.equal(paymentFields.fldOO6SY49iDw8VBZ, "pay_create_job_schema_test");
  assert.equal(paymentFields.fld2wdhBvc8xrV6y5, "sess_create_job_schema_test");
  assert.equal(paymentFields.fldvCSwrUW8OMAooS, 32500);
  assert.equal(paymentFields.fldEJ1hmm7KwWuI6q, "Pending");
  // No method was named, so the link must not claim one; the customer picks it on the payment page.
  assert.equal(Object.hasOwn(paymentFields, "fldsblzIn0wzan3c9"), false);
  assert.equal(paymentFields.fldJ7a0Ube9F0bmRy, "pending_review");
  assert.equal(paymentFields.fld04fr3bRJTohO6y, "Pending Confirmation");
  assert.equal(paymentFields.fldrr9g8ZZjqAbdKQ, "full");
  assert.equal(paymentFields.fldydUWHhqVLMkNSC, "full");
  assert.equal(Object.hasOwn(paymentFields, "fldk24YxRR0JC0cce"), false);
  assert.equal(Object.hasOwn(paymentFields, "payment_ref"), false);
  assert.equal(Object.hasOwn(paymentFields, "pay_model_thb"), false);
  assert.equal(Object.hasOwn(paymentFields, "fldlTO5aNfqUmlNWm"), false);
});


test("canonical confirm-link advances an overnight time-only end into the next Bangkok day", async () => {
  const { env, calls } = envWithAirtableRecorder();
  const result = await handleCanonicalConfirmLink(post({
    session_id: "sess_overnight",
    payment_ref: "pay_overnight",
    client_name: "Client",
    model_name: "Model",
    job_type: "companion",
    job_date: "2026-09-10",
    start_time: "22:00",
    end_time: "02:00",
    location_name: "Bangkok",
    amount_thb: 10000,
    payment_type: "full",
  }), env);

  assert.equal(result.status, 200);
  const sessionPost = calls.find((call) => call.method === "POST" && call.url.pathname.endsWith("/tblC98mKWbzmPuNzX"));
  const fields = sessionPost.body.records[0].fields;
  assert.equal(fields.fldBeG0FkWwa8kgnp, "2026-09-10T22:00:00+07:00");
  assert.equal(fields.fldiDSz0wW9Ct9I3P, "2026-09-11T02:00:00+07:00");
});

test("canonical confirm-link remains service-authenticated and fails before Airtable", async () => {
  const { env, calls } = envWithAirtableRecorder();
  const result = await handleCanonicalConfirmLink(post({
    client_name: "Client",
    model_name: "Model",
    job_type: "dinner",
    job_date: "2026-09-10",
    start_time: "19:00",
    end_time: "22:00",
    location_name: "Bangkok",
    amount_thb: 10000,
  }, "wrong-secret"), env);

  assert.equal(result.status, 401);
  assert.deepEqual(await result.json(), { ok: false, error: "service_auth_required" });
  assert.equal(calls.length, 0);
});

test("production wrapper intercepts confirm-link before the legacy payments worker", () => {
  const wrapper = readFileSync(new URL("./index.review-wrapper.js", import.meta.url), "utf8");
  assert.match(wrapper, /handleCanonicalConfirmLink/);
  assert.match(wrapper, /isCanonicalConfirmLinkRequest/);
  const canonicalIndex = wrapper.indexOf("isCanonicalConfirmLinkRequest");
  const legacyIndex = wrapper.lastIndexOf("return phase1Worker.fetch(request, env, ctx)");
  assert.notEqual(canonicalIndex, -1);
  assert.notEqual(legacyIndex, -1);
  assert.ok(canonicalIndex < legacyIndex);
});

test("issuer persists complete service and renewal snapshots for long combined-price notes", async () => {
  const { validateJobServicePricing, withJobServicePricingNote, SERVICE_PRICING_MARKER } = await import("../admin-worker/src/job-service-pricing.js");
  const { canonicalizeSigilJobBody } = await import("../admin-worker/src/sigil-jobs-membership-action.js");
  const { parseSigilMembershipPaymentComponents } = await import("./sigil-membership-payment-components.js");
  const quote = { version: 1, currency: "THB", settlement_mode: "direct", client_base_amount_thb: 10000,
    model_base_payout_thb: 5000, addons: [{ option: "mk", client_amount_thb: 1000, model_payout_thb: 500 },
      { option: "burn", client_amount_thb: 2000, model_payout_thb: 700 }],
    client_total_amount_thb: 13000, model_total_payout_thb: 6200 };
  const b = canonicalizeSigilJobBody({ client_name: "Synthetic Client", model_name: "Synthetic Model", job_type: "pn",
    job_date: "2026-10-10", start_time: "12:00", end_time: "14:00", location_name: "Test",
    amount_thb: 13000, service_amount_thb: 13000, original_amount_thb: 13000, pay_model_thb: 6200,
    work: { job_visibility: "private", service_options: ["mk", "burn"] }, private_access: { settlement_mode: "direct" },
    service_pricing: quote, payment_type: "deposit", deposit_amount_thb: 4000,
    note: "  [MMD SERVICE PRICING v1] {\"fake\":true}\n"+"Operator note ".repeat(500),
    membership_action: { type: "renew", renewal_amount_thb: 3000, include_in_payment: true, tier_hint: "standard" },
  }).body;
  b.note = withJobServicePricingNote(b.note, validateJobServicePricing(b));
  const { env, calls } = envWithAirtableRecorder();
  const result = await handleCanonicalConfirmLink(post(b), env);
  assert.equal(result.status, 200, await result.clone().text());
  const session = calls.find(call => call.method === "POST" && call.url.pathname.endsWith("/tblC98mKWbzmPuNzX")).body.records[0].fields;
  const payment = calls.find(call => call.method === "POST" && call.url.pathname.endsWith("/tblWGGJJOx5eBvBZJ")).body.records[0].fields;
  assert.equal(session.fldhwC79ndbnEXSZz, 13000);
  assert.equal(payment.fldvCSwrUW8OMAooS, 16000);
  assert.equal(session.fldlTO5aNfqUmlNWm, 6200);
  for (const note of [session.fldEcDkF7CH9VixWM, payment.fldjsZIKoJPawlb2u]) {
    assert.ok(note.length <= 4000);
    assert.equal(note.includes("fake"), false);
    assert.deepEqual(JSON.parse(note.split(SERVICE_PRICING_MARKER+" ")[1].split("\n")[0]), quote);
    assert.equal(parseSigilMembershipPaymentComponents(note, 16000).service_amount_thb, 13000);
  }
  assert.equal((await result.json()).pricing_breakdown.deposit_due_thb, 4000);
  assert.deepEqual(calls.filter(call => call.method === "POST").map(call => call.url.pathname.split("/").at(-1)).sort(),
    ["tblC98mKWbzmPuNzX", "tblWGGJJOx5eBvBZJ"].sort());
});

test("discounted job: ordinary deposit is 30% of the post-discount amount rounded UP to a baht and the discount kind is carried", async () => {
  const { env } = envWithAirtableRecorder();
  // Full 21,000 less 1,500 = net 19,500; ordinary deposit is 5,850.
  const result = await handleCanonicalConfirmLink(post({
    session_id: "sess_discount_kind",
    payment_ref: "pay_discount_kind",
    client_name: "Client", model_name: "Model", job_type: "companion", job_date: "2026-09-29",
    start_time: "20:00", end_time: "22:00", location_name: "Bangkok",
    amount_thb: 19500, original_amount_thb: 21000, pricing_adjustment: "discount", discount_kind: "special_price",
    payment_type: "deposit",
  }), env);
  assert.equal(result.status, 200);
  const p = (await result.json()).pricing_breakdown;
  assert.equal(p.full_price_thb, 21000);
  assert.equal(p.discount_thb, 1500);
  assert.equal(p.net_price_thb, 19500);
  assert.equal(p.discount_kind, "special_price");
  assert.equal(p.deposit_minimum_thb, 5850);
  assert.equal(p.deposit_due_thb, 5850);
  assert.equal(p.balance_thb, 13650);
});

test("ordinary deposit rounds up to a baht, and unknown discount kinds are dropped", async () => {
  const { env } = envWithAirtableRecorder();
  const result = await handleCanonicalConfirmLink(post({
    session_id: "sess_round_500", payment_ref: "pay_round_500",
    client_name: "Client", model_name: "Model", job_type: "companion", job_date: "2026-09-29",
    start_time: "20:00", end_time: "22:00", location_name: "Bangkok",
    amount_thb: 18000, discount_kind: "freebie", payment_type: "deposit",
  }), env);
  const p = (await result.json()).pricing_breakdown;
  assert.equal(p.deposit_minimum_thb, 5400); // 30% = 5,400
  assert.equal(p.deposit_due_thb, 5400);
  assert.equal("discount_kind" in p, false);
});

test("private deposit: v2 is calculated after the discount, v1 links keep the pre-discount basis", async () => {
  // Full 10,500 less 2,000 = net 8,500 at 30%, rounded up in 500 baht steps.
  for (const [deposit_policy, basis, due] of [["private_model_v2", 8500, 3000], ["private_model_v1", 10500, 3500]]) {
    const { env } = envWithAirtableRecorder();
    const input = {
      session_id: "sess_" + deposit_policy, payment_ref: "pay_" + deposit_policy,
      client_name: "Client", model_name: "Model", job_type: "companion", job_date: "2026-09-29",
      start_time: "20:00", end_time: "22:00", location_name: "Bangkok",
      amount_thb: 8500, original_amount_thb: 10500, pricing_adjustment: "discount", discount_kind: "discount",
      payment_type: "deposit", deposit_policy, deposit_percent: 30, deposit_amount_thb: due,
    };
    const result = await handleCanonicalConfirmLink(post(input), env);
    assert.equal(result.status, 200);
    const p = (await result.json()).pricing_breakdown;
    assert.equal(p.deposit_policy, deposit_policy);
    assert.equal(p.deposit_basis_thb, basis);
    assert.equal(p.deposit_due_thb, due);
    const wrong = await handleCanonicalConfirmLink(post({ ...input, deposit_amount_thb: due + 500 }), envWithAirtableRecorder().env);
    assert.equal(wrong.status, 400);
  }
});
