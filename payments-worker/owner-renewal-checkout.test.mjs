import test from "node:test";
import assert from "node:assert/strict";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { handleConfirmationDetails } from "./confirmation-details.js";
import { handlePaymentInstructions } from "./payment-instructions-v1.js";
import { stablePaymentRef } from "./unified-payment-proof.js";
import { emptyPromotions } from "../shared/membership-promotions.mjs";

const ID = "ra_" + "a".repeat(12), SESSION = "ownerrenew_" + ID;
const approval = { id: ID, member_id: "mem_1", line_user_id: "U" + "a".repeat(32), package_code: "standard", amount_thb: 777,
  session_id: SESSION, issued_at: "2026-12-24T05:00:00.000Z" };

async function open({ approvals = [approval], extra = {} } = {}) {
  const ref = await stablePaymentRef(SESSION, "membership"), tokens = new Map();
  const fields = { fldOO6SY49iDw8VBZ: ref, fld2wdhBvc8xrV6y5: SESSION, fldrr9g8ZZjqAbdKQ: "membership", fldfyHYVrzbGPvMJR: "standard",
    fldvCSwrUW8OMAooS: 777, fldEJ1hmm7KwWuI6q: "Pending", fld04fr3bRJTohO6y: "Pending Confirmation", fldJ7a0Ube9F0bmRy: "pending_review",
    fldjsZIKoJPawlb2u: `source=owner_renewal_link;approval=${ID};official_verify_required=true`, ...extra };
  const bank = { Status: "active", "Instruction ID": "mmd_payment_primary_v1", Methods: ["promptpay", "bank_transfer"],
    "PromptPay Ref": "0000000000", "QR Strategy": "dynamic_amount", "Account Number": "000-TEST" };
  const doc = JSON.stringify({ ...emptyPromotions(), renewal_approvals: approvals });
  const env = { AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture", PAYMENT_CONFIRMATION_SIGNING_SECRET: "fixture-owner-secret",
    ALLOWED_ORIGINS: "https://mmdbkk.com", PAYMENT_SLIP_EVIDENCE: { get: async () => ({ etag: "e1", text: async () => doc }) },
    PAY_SESSIONS_KV: { async put(k, v) { tokens.set(k, v); }, async get(k) { return tokens.get(k); } },
    AIRTABLE_HTTP: { async fetch(input) {
      const url = new URL(input.url || input), formula = url.searchParams.get("filterByFormula") || "";
      if (url.pathname.endsWith("/tblWGGJJOx5eBvBZJ")) return Response.json({ records: [{ id: "recFixture", fields }] });
      return Response.json({ records: formula.includes(bank["Instruction ID"]) ? [{ id: "recBank", fields: bank }] : [] });
    } } };
  const iat = Math.floor(Date.now() / 1000);
  const claims = { kind: "customer_confirm", role: "customer", session_id: SESSION, payment_ref: ref, payment_type: "membership", iat, exp: iat + 3600 };
  const t = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, t, claims);
  const response = await handlePaymentInstructions(new Request("https://sigil.mmdbkk.com/v1/confirm/payment-instructions", { method: "POST",
    headers: { origin: "https://mmdbkk.com", "content-type": "application/json" }, body: JSON.stringify({ t }) }), env,
    request => handleConfirmationDetails(request, env));
  return { status: response.status, body: await response.json() };
}

test("the owner's renewal link shows the approved amount, QR and bank account", async () => {
  const { status, body } = await open();
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.available, body.amount_due_thb, body.instructions.bank_transfer.account_number], [true, 777, "000-TEST"]);
});

test("a replaced, missing or altered approval shows no way to pay", async () => {
  for (const input of [{ approvals: [] }, { approvals: [{ ...approval, superseded_at: "2026-12-24T06:00:00.000Z" }] },
    { extra: { fldvCSwrUW8OMAooS: 1 } }, { extra: { fldfyHYVrzbGPvMJR: "premium" } }, { extra: { fldfyHYVrzbGPvMJR: "" } }]) {
    const { status, body } = await open(input);
    assert.equal(status, 409, JSON.stringify([input, body]));
    assert.equal(body.instructions, undefined);
  }
});

test("a paid or waiting link no longer asks for money", async () => {
  for (const extra of [{ fldEJ1hmm7KwWuI6q: "Paid", fldJ7a0Ube9F0bmRy: "verified" }, { fld04fr3bRJTohO6y: "Evidence Received" }]) {
    const { body } = await open({ extra });
    assert.equal(body.available, false);
    assert.equal(body.instructions, undefined);
  }
});
