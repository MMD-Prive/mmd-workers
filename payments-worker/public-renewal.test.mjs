import test from "node:test";
import assert from "node:assert/strict";
import { LIFF_RENEWAL_SESSION, PUBLIC_RENEWALS, isPublicRenewalPrice, publicRenewalPackage } from "../shared/public-renewal.mjs";
import { publicRenewalIntentProblem } from "./public-renewal-intent.js";
import { validateExistingPublicMembershipOrder } from "./reviewed-proof.js";
import { classifyPaymentOpsRoute, inferMembershipPayment } from "../shared/payment-intelligence.mjs";
import { liffPaidPackage } from "../shared/liff-signup-package.mjs";
import { changePrice, emptyPromotions } from "../shared/membership-promotions.mjs";

const sid = code => `liffrenew_${code}_${"a".repeat(24)}`;
const prices = Object.entries(PUBLIC_RENEWALS).flatMap(([code, rule]) => [[code, rule.regular_thb], [code, rule.special_thb]]);

test("each amount means one Public renewal, for that level only", () => {
  assert.deepEqual(prices.map(([, amount]) => amount), [590, 490, 4490, 3990, 10499, 9499]);
  for (const [code, amount] of prices) {
    for (const other of Object.keys(PUBLIC_RENEWALS)) assert.equal(isPublicRenewalPrice(other, amount), other === code);
    const meaning = inferMembershipPayment({ amount_thb: amount, linked_member: true, package_code: code });
    assert.deepEqual([meaning.inferred_package_code, meaning.inferred_intent], [code, "renewal"]);
    assert.equal(classifyPaymentOpsRoute({ amount_thb: amount }).topic, "payment", "an amount alone never proves a membership");
    assert.throws(() => changePrice(emptyPromotions(), { audience: "signup", package_code: "standard", amount_thb: amount }, { actor: "t" }), /price_means_another_package/);
  }
  assert.equal(isPublicRenewalPrice("constructor", 590), false);
});

test("the level is read from the server-made session id", () => {
  for (const code of Object.keys(PUBLIC_RENEWALS)) {
    assert.equal(publicRenewalPackage(sid(code)), code);
    assert.equal(liffPaidPackage({ payment_intent_session_id: sid(code), requested_package: "premium" }), code);
  }
  assert.equal(publicRenewalPackage(sid("standard")), "");
  assert.equal(LIFF_RENEWAL_SESSION.test(sid("standard")), true);
  assert.equal(LIFF_RENEWAL_SESSION.test(sid("blackcard")), false);
});

const intent = (code, amount, extra = {}) => ({ session_id: sid(code), package_code: code, amount, payment_stage: "membership", ...extra });
const saved = (code, amount, extra = {}) => ({ renewal_session_id: sid(code), payment_intent_session_id: sid(code), liff_intent: "renew",
  line_user_id: "U" + "1".repeat(32), renewal_amount_thb: amount, ...extra });
const envWith = (rows, status = 200) => ({ AIRTABLE_API_KEY: "k", AIRTABLE_BASE_ID: "b", calls: 0,
  AIRTABLE_HTTP: { async fetch() { return Response.json({ records: rows.map((fields, i) => ({ id: "rec" + i, fields })) }, { status }); } } });

test("a payment opens only for the saved record of a verified LINE account", async () => {
  for (const [code, amount] of prices) assert.equal(await publicRenewalIntentProblem(envWith([saved(code, amount)]), intent(code, amount)), "");
  const refused = "public_renewal_verified_account_required";
  for (const rows of [[], [saved("elite", 3990)], [saved("elite", 4490), saved("elite", 4490)], [saved("elite", 4490, { liff_intent: "signup" })], [saved("elite", 4490, { line_user_id: "" })]]) {
    assert.equal(await publicRenewalIntentProblem(envWith(rows), intent("elite", 4490)), refused);
  }
  for (const bad of [intent("elite", 4990), intent("elite", 590), intent("elite", 4490, { package_code: "red_card" }), intent("elite", 4490, { payment_stage: "deposit" })]) {
    assert.equal(await publicRenewalIntentProblem(envWith([saved("elite", 4490)]), bad), "public_renewal_order_invalid");
  }
  assert.equal(await publicRenewalIntentProblem(envWith([], 500), intent("elite", 4490)), "public_renewal_check_unavailable");
});

test("approval accepts a renewal order at its own two prices, and a signup order at neither", () => {
  const order = (session_id, code, amount) => ({ fields: { "Payment Reference": "P1", session_id, "Package Code": code, payment_stage: "membership", Amount: amount } });
  const check = (session, code, amount) => validateExistingPublicMembershipOrder({}, order(session, code, amount),
    { paymentRef: "P1", paymentStage: "membership", sessionId: session, packageCode: code, amountThb: amount });
  for (const [code, amount] of prices) {
    assert.deepEqual(check(sid(code), code, amount), { sessionId: sid(code) });
    assert.throws(() => check(`publicmem_${code}_${"a".repeat(24)}`, code, amount), /amount_mismatch/);
  }
  assert.throws(() => check(sid("elite"), "elite", 4990), /amount_mismatch/);
  assert.throws(() => check(sid("elite"), "red_card", 9499), /context_mismatch/);
});

test("a renewal price the owner set can be sold and approved; the earlier one stays approvable", async () => {
  const doc = changePrice(emptyPromotions(), { audience: "renewal", package_code: "elite", amount_thb: 4690 }, { actor: "t" });
  const env = { ...envWith([saved("elite", 4690)]), PAYMENT_SLIP_EVIDENCE: { get: async () => ({ etag: "1", text: async () => JSON.stringify(doc) }) } };
  assert.equal(await publicRenewalIntentProblem(env, intent("elite", 4690)), "");
  assert.equal(await publicRenewalIntentProblem(envWith([saved("elite", 4690)]), intent("elite", 4690)), "public_renewal_order_invalid");
  assert.equal(await publicRenewalIntentProblem({ ...env, PAYMENT_SLIP_EVIDENCE: { get: async () => { throw new Error("down"); } } }, intent("elite", 4690)), "public_renewal_check_unavailable");
  assert.deepEqual([4690, 4490, 3990, 4990].map(amount => isPublicRenewalPrice("elite", amount, doc.prices)), [true, true, true, false]);
  assert.equal(isPublicRenewalPrice("red_card", 4690, doc.prices), false);
});
