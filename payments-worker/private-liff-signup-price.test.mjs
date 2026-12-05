import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { stablePaymentRef } from "./unified-payment-proof.js";

const workerHooks = registerHooks({ resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true };
  return next(specifier, context);
} });
const { default: worker } = await import("./index.session-paid-projection-wrapper.js");
workerHooks.deregister();

const notes = "source=line_liff;intent=signup;requested_stage=membership";
const sid = "fbc660d1-77a9-42ca-bff3-f2461ca8ed92";
const post = (pathname, body) => new Request("https://sigil.mmdbkk.com" + pathname, {
  method: "POST",
  headers: { origin: "https://mmdbkk.com", "content-type": "application/json" },
  body: JSON.stringify(body),
});

for (const [tier, signup, renewal] of [["standard", 1199, 1000], ["premium", 2999, 2500]]) {
  test(tier + ": serving Payments creates the signup quote, resumes the same ref, and blocks mismatched retries", async () => {
    const money = [];
    const tokens = new Map();
    let writes = 0;
    const ref = await stablePaymentRef(sid, "membership");
    const env = {
      AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture",
      PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-signup-payment-secret",
      PAY_SESSIONS_KV: { async put(k, v) { tokens.set(k,v); }, async get(k) { return tokens.get(k); } },
      ALLOWED_ORIGINS: "https://mmdbkk.com",
    };
    const oldFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === "string" ? input : input.url);
      const method = init.method || input.method || "GET";
      assert.equal(url.hostname, "api.airtable.com");
      if (method === "GET") {
        const filter = url.searchParams.get("filterByFormula") || "";
        return Response.json({ records: filter.startsWith("{payment_ref}") ? money : [] });
      }
      assert.equal(method, "POST");
      const b = init.body ? JSON.parse(init.body) : await input.json();
      const row = { id: "recSyntheticPayment", fields: b.records?.[0]?.fields ?? b.fields };
      money.push(row); writes++;
      return Response.json({ ...row, records: [row] });
    };
    const req = amount => worker.fetch(post("/v1/pay/verify", {
      session_id: sid, package_code: tier, payment_stage: "membership", amount, notes,
    }), env, {});
    try {
      const oldInput = await req(renewal);
      assert.equal(oldInput.status, 409);
      assert.equal((await oldInput.json()).customer_payment_url, undefined);
      assert.equal(writes, 0);
      const fresh = await req(signup);
      const first = await fresh.json();
      assert.equal(fresh.status, 200, JSON.stringify(first));
      assert.equal(first.amount, signup);
      assert.equal(first.payment_ref, ref);
      assert.equal(new URL(first.customer_payment_url).pathname, "/sigil/pay");
      assert.equal(writes, 1);
      assert.equal(money[0].fields["Amount"], signup);
      const matching = await req(signup);
      const again = await matching.json();
      assert.equal(matching.status, 200);
      assert.equal(again.idempotent, true);
      assert.equal(again.payment_ref, ref);
      assert.equal(again.amount, signup);
      assert.equal(writes, 1);

      // Seed a pre-release underpriced row instead of issuing a real purchase.
      money[0].fields["Amount"] = renewal;
      const before = structuredClone(money);
      const tokenCount = tokens.size;
      const stale = await req(signup);
      const blocked = await stale.json();
      assert.equal(stale.status, 409);
      assert.equal(blocked.error, "liff_signup_payment_identity_conflict");
      assert.equal(blocked.customer_payment_url, undefined);
      assert.equal(tokens.size, tokenCount);
      assert.deepEqual(money, before);
      assert.equal(writes, 1);
    } finally { globalThis.fetch = oldFetch; }
  });

  test(tier + ": old signed signup checkout returns no bank or QR instructions", async () => {
    const ref = await stablePaymentRef(sid, "membership");
    const tokens = new Map();
    let lookups = 0;
    const env = {
      AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture",
      PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-signup-payment-secret",
      PAY_SESSIONS_KV: { async put(k, v) { tokens.set(k,v); }, async get(k) { return tokens.get(k); } },
      ALLOWED_ORIGINS: "https://mmdbkk.com",
      AIRTABLE_HTTP: {
        async fetch(request) {
          assert.match(new URL(request.url).pathname, /tblWGGJJOx5eBvBZJ$/);
          lookups++;
          return Response.json({ records: [{ id: "recSyntheticPayment", fields: {
            fldOO6SY49iDw8VBZ: ref, fld2wdhBvc8xrV6y5: sid, fldrr9g8ZZjqAbdKQ: "membership",
            fldfyHYVrzbGPvMJR: tier, fldvCSwrUW8OMAooS: renewal, fldEJ1hmm7KwWuI6q: "Pending",
            fldjsZIKoJPawlb2u: notes,
          } }] });
        },
      },
    };
    const iat = Math.floor(Date.now()/1000);
    const claims = { kind: "customer_confirm", role: "customer", session_id: sid, payment_ref: ref,
      payment_type: "membership", iat, exp: iat + 3600 };
    const token = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
    await createConfirmTokenRecord(env, token, claims);
    for (const path of ["/v1/confirm/details","/v1/confirm/payment-instructions"]) {
      const r = await worker.fetch(post(path, { t: token, expected_role: "customer" }), env, {});
      const body = await r.json();
      assert.equal(r.status, 409, JSON.stringify(body));
      assert.equal(body.error, "liff_signup_legacy_amount_requires_review");
      assert.equal(body.instructions, undefined);
      assert.equal(body.amount_due_thb, undefined);
    }
    assert.equal(lookups, 2);
  });
}

for (const [tier, amount, sessionId] of [
  ["standard", 1199, sid], ["premium", 2999, sid],
  ["mmd_member", 690, "publicmem_mmd_member_" + "a".repeat(24)],
]) {
  test(tier + ": signed checkout reads its payment without a booking session", async () => {
    const ref = await stablePaymentRef(sessionId, "membership");
    const tokens = new Map();
    const fields = {
      fldOO6SY49iDw8VBZ: ref, fld2wdhBvc8xrV6y5: sessionId, fldrr9g8ZZjqAbdKQ: "membership",
      fldfyHYVrzbGPvMJR: tier, fldvCSwrUW8OMAooS: amount, fldEJ1hmm7KwWuI6q: "Pending",
      fld04fr3bRJTohO6y: "Pending Confirmation", fldJ7a0Ube9F0bmRy: "pending_review",
      fldjsZIKoJPawlb2u: tier === "mmd_member" ? "source=public_membership;official_verify_required=true" : notes,
    };
    const env = {
      AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture", PAYMENT_CONFIRMATION_SIGNING_SECRET: "fixture-test-signup-secret",
      ALLOWED_ORIGINS: "https://mmdbkk.com",
      PAY_SESSIONS_KV: {async put(k,v){tokens.set(k,v)},async get(k){return tokens.get(k)}},
      AIRTABLE_HTTP: {async fetch(request) {
        const orders = new URL(request.url).pathname.endsWith("/tblWGGJJOx5eBvBZJ");
        return Response.json({records: orders ? [{id: "recFixtureOrder", fields}] : []});
      }},
    };
    const iat = Math.floor(Date.now()/1000);
    const claims = {kind:"customer_confirm", role:"customer", session_id:sessionId, payment_ref:ref, payment_type:"membership", iat, exp:iat+3600};
    const token = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
    await createConfirmTokenRecord(env, token, claims);
    const details = async () => (await worker.fetch(post("/v1/confirm/details", {t:token,expected_role:"customer"}), env, {})).json();
    const open = await details();
    assert.equal(open.payment?.accepting_payment, true, JSON.stringify(open));
    assert.equal(open.payment.amount_due_thb, amount);
    fields.fld04fr3bRJTohO6y = "Evidence Received";
    assert.equal((await details()).payment.accepting_payment, false);
  });
}
