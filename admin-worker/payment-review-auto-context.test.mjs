import test from "node:test";
import assert from "node:assert/strict";
import { inferPaymentContextFromConversation } from "./src/payment-review-auto-context.js";

test("infers Premium renewal from LINE context", () => {
  const x = inferPaymentContextFromConversation({
    texts: ["โอนแล้วครับ", "ขอต่อ Premium ครับ"],
    matrix: { last_customer_intent: "membership_renewal" },
    amount_thb: 1999,
  });
  assert.equal(x.payment_stage, "membership");
  assert.equal(x.package_code, "premium");
  assert.equal(x.renewal_like, true);
});

test("infers service deposit from recent LINE wording", () => {
  const x = inferPaymentContextFromConversation({
    texts: ["โอนมัดจำแล้วครับ", "จอง EMs22 วันที่ 17"],
    matrix: { last_customer_intent: "payment_slip" },
    amount_thb: 8250,
  });
  assert.equal(x.payment_stage, "deposit");
  assert.equal(x.package_code, "");
});

test("newest final-payment wording beats older booking context", () => {
  const x = inferPaymentContextFromConversation({
    texts: ["โอนส่วนที่เหลือแล้ว", "ก่อนหน้านี้จองงานไว้ครับ"],
    matrix: { last_customer_intent: "payment_slip" },
    amount_thb: 19250,
  });
  assert.equal(x.payment_stage, "final");
});

test("an amount finds its package, including prices the owner set", () => {
  const prices = [{ audience: "signup", package_code: "elite", amount_thb: 5290, set_at: "2026-12-24T00:00:00.000Z" }];
  const guess = (amount_thb, list) => inferPaymentContextFromConversation({ texts: ["ค่าสมาชิกครับ"], amount_thb, prices: list }).package_code;
  assert.deepEqual([690, 4990, 11499, 1199, 799, 1999, 4490, 5290].map(amount => guess(amount, prices)), ["mmd_member", "elite", "red_card", "standard", "standard", "premium", "elite", "elite"]);
  assert.equal(guess(5290), "");
});
