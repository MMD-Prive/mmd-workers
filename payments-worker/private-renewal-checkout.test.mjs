import test from "node:test";
import assert from "node:assert/strict";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { handleConfirmationDetails } from "./confirmation-details.js";
import { handlePaymentInstructions } from "./payment-instructions-v1.js";
import { emptyPromotions } from "../shared/membership-promotions.mjs";
import { enrichUnifiedConfirmVerify, stablePaymentRef } from "./unified-payment-proof.js";

const note = rule => `source=line_liff;intent=renew;requested_stage=renewal;renewal_price_rule=${rule};official_verify_required=true`;

// The row as the LINE renewal card saves it: no booking session, and no payment states yet.
async function checkout({ tier = "standard", amount = 1000, rule = `active_advance_${tier}`, extra = {}, prices = null, proof = null } = {}) {
  const sessionId = `liffrenew_${tier}_${"a".repeat(24)}`, ref = await stablePaymentRef(sessionId, "membership"), tokens = new Map();
  const fields = { fldOO6SY49iDw8VBZ: ref, fld2wdhBvc8xrV6y5: sessionId, fldrr9g8ZZjqAbdKQ: "membership",
    fldfyHYVrzbGPvMJR: tier, fldvCSwrUW8OMAooS: amount, fldjsZIKoJPawlb2u: note(rule), ...extra };
  const bank = { Status: "active", "Instruction ID": "mmd_payment_primary_v1", Methods: ["promptpay", "bank_transfer"],
    "PromptPay Ref": "0000000000", "QR Strategy": "dynamic_amount", "Account Number": "000-TEST" };
  const env = { AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture", PAYMENT_CONFIRMATION_SIGNING_SECRET: "fixture-renewal-secret",
    ALLOWED_ORIGINS: "https://mmdbkk.com", AIRTABLE_TABLE_PAYMENT_PROOFS: "proofs",
    ...(prices ? { PAYMENT_SLIP_EVIDENCE: { async get() { return { etag: "1", text: async () => JSON.stringify({ ...emptyPromotions(), prices }) }; } } } : {}),
    PAY_SESSIONS_KV: { async put(k, v) { tokens.set(k, v); }, async get(k) { return tokens.get(k); } },
    AIRTABLE_HTTP: { async fetch(input) {
      const url = new URL(input.url || input), formula = url.searchParams.get("filterByFormula") || "";
      if (url.pathname.endsWith("/tblWGGJJOx5eBvBZJ")) return Response.json({ records: [{ id: "recFixture", fields }] });
      if (url.pathname.endsWith("/proofs")) return Response.json({ records: proof ? [{ id: "recProof", fields: { payment_ref: ref, ...proof } }] : [] });
      return Response.json({ records: formula.includes(bank["Instruction ID"]) ? [{ id: "recBank", fields: bank }] : [] });
    } } };
  const iat = Math.floor(Date.now() / 1000);
  const claims = { kind: "customer_confirm", role: "customer", session_id: sessionId, payment_ref: ref, payment_type: "membership", iat, exp: iat + 3600 };
  const t = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, t, claims);
  const response = await handlePaymentInstructions(new Request("https://sigil.mmdbkk.com/v1/confirm/payment-instructions", { method: "POST",
    headers: { origin: "https://mmdbkk.com", "content-type": "application/json" }, body: JSON.stringify({ t }) }), env,
    request => handleConfirmationDetails(request, env));
  const named = { payment_ref: ref, session_id: sessionId, payment_stage: "membership", "Package Code": tier, Amount: amount, "Payment Status": extra.fldEJ1hmm7KwWuI6q || "" };
  const http = env.AIRTABLE_HTTP.fetch;
  env.AIRTABLE_HTTP.fetch = async input => new URL(input.url || input).pathname.endsWith("/tblWGGJJOx5eBvBZJ") ? Response.json({ records: [{ id: "recFixture", fields: named }] }) : http(input);
  const opened = await enrichUnifiedConfirmVerify(new Request("https://sigil.mmdbkk.com/v1/confirm/verify", { method: "POST" }), { ...env, AIRTABLE_TABLE_PAYMENTS: "tblWGGJJOx5eBvBZJ" },
    async () => Response.json({ ok: true, claims }));
  return { status: response.status, body: await response.json(), opened: { status: opened.status, body: await opened.json() } };
}

for (const [tier, amount, rule] of [["standard", 1000], ["premium", 2500], ["standard", 1000, "expired_within_90_days_standard"],
  ["standard", 1199, "signup_terms_standard"], ["premium", 2999, "signup_terms_premium"]]) {
  test(`${tier} renewal at ${amount} (${rule || "advance"}) shows the QR and the bank account`, async () => {
    const { status, body } = await checkout({ tier, amount, rule });
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual([body.available, body.amount_due_thb, body.instructions.bank_transfer.account_number], [true, amount, "000-TEST"]);
    assert.match(body.instructions.promptpay.qr_url, new RegExp(`/${amount}\\.00\\.png$`));
  });
}

test("a renewal that has a slip, is paid or was rejected no longer asks for money", async () => {
  for (const extra of [{ fld04fr3bRJTohO6y: "Evidence Received" }, { fldEJ1hmm7KwWuI6q: "Paid", fldJ7a0Ube9F0bmRy: "verified" }, { fldEJ1hmm7KwWuI6q: "Rejected" }]) {
    const { body } = await checkout({ extra });
    assert.equal(body.available, false, JSON.stringify(extra));
    assert.equal(body.instructions, undefined);
  }
});

test("a wrong price, level, note or stage shows no bank details", async () => {
  for (const [input, status] of [[{ amount: 1 }, 409], [{ amount: 1199 }, 409], [{ amount: 1000, rule: "signup_terms_standard" }, 409],
    [{ amount: 2999, rule: "signup_terms_premium" }, 409], [{ extra: { fldfyHYVrzbGPvMJR: "premium" } }, 404],
    [{ extra: { fldjsZIKoJPawlb2u: "" } }, 404], [{ extra: { fldrr9g8ZZjqAbdKQ: "deposit" } }, 404]]) {
    const { status: got, body } = await checkout(input);
    assert.equal(got, status, JSON.stringify([input, body]));
    assert.equal(body.instructions, undefined);
  }
});

test("a bill saved at a promotion price stops selling once the normal price is back", async () => {
  const promo = { audience: "renewal", package_code: "standard", amount_thb: 890, set_at: "2026-12-20T00:00:00.000Z" };
  const during = await checkout({ amount: 890, prices: [promo] });
  assert.deepEqual([during.body.available, during.opened.status], [true, 200]);
  const prices = [promo, { ...promo, amount_thb: 1000, set_at: "2026-12-24T00:00:00.000Z" }];
  const after = await checkout({ amount: 890, prices });
  assert.deepEqual([after.status, after.body.available, after.body.reason, after.body.price_ended, after.body.instructions], [200, false, "payment_not_accepting", true, undefined]);
  assert.deepEqual([after.opened.status, after.opened.body.error], [409, "membership_price_ended"]); assert.match(after.opened.body.message, /เปิดบิลใหม่/);
  assert.equal((await checkout({ amount: 1000, prices })).body.available, true);
  const sent = await checkout({ amount: 890, prices, proof: { status: "pending", proof_id: "p" } });
  assert.deepEqual([sent.opened.status, sent.body.price_ended], [200, undefined], "a customer who already sent a slip still sees their bill");
  assert.equal((await checkout({ amount: 890, prices, extra: { fldEJ1hmm7KwWuI6q: "Paid", fldJ7a0Ube9F0bmRy: "verified" } })).opened.status, 200);
});
