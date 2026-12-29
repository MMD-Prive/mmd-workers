import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { fixture, post } from "./web-membership.test-fixture.mjs";

registerHooks({ resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return { url: "data:text/javascript,export class DurableObject {}", shortCircuit: true };
  return next(specifier, context);
} });
// WEB_MEMBERSHIP_MODULE runs the same checks against a composed live module.
const { default: worker } = await import(process.env.WEB_MEMBERSHIP_MODULE || "./index.review-wrapper.js");
const OPEN = Date.now() < Date.parse("2027-01-01T00:00:00+07:00");
const sid = (audience, tier, c = "a") => `webmem_${audience}_${tier}_${c.repeat(24)}`;
const order = (audience, tier, amount, extra = {}) => ({ session_id: sid(audience, tier), payment_stage: "membership", package_code: tier, amount,
  customer: { line_name: "Test ; Name=1", email: "Member@Example.com", phone: "081-000-0000", status: audience === "signup" ? "new" : "active" }, ...extra });
const slip = (data, token, bytes = "slip") => { const form = new FormData();
  for (const [k, v] of Object.entries({ payment_ref: data.payment_ref, session_id: data.session_id, payment_type: "membership", payment_stage: "membership", proof_type: "payment_slip", source_page: "pay_membership", payment_method: "promptpay", payer_name: "Test Name", t: token })) form.append(k, v);
  form.append("file", new File([bytes], "slip.jpg", { type: "image/jpeg" })); return form; };

for (const [audience, tier, amount, title] of [["signup", "standard", 1199, "สมัครสมาชิก"], ["signup", "premium", 2999, "สมัครสมาชิก"], ["renewal", "standard", 1000, "ต่ออายุสมาชิก"], ["renewal", "premium", 2500, "ต่ออายุสมาชิก"]]) {
  test(`${audience} ${tier}: bill, QR, slip and reviewer notice`, { skip: !OPEN }, async () => {
    const f = fixture();
    const opened = await post(worker, f, "/v1/pay/verify", order(audience, tier, amount, { payment_ref: "pay_chosen_by_browser", notes: "source=line_liff;intent=signup;requested_stage=membership", payment_method: "cash" }));
    const bill = await opened.json();
    assert.equal(opened.status, 200, JSON.stringify(bill));
    assert.equal(opened.headers.get("access-control-allow-origin"), "https://www.mmdbkk.com");
    const row = f.table("payments")[0].fields;
    assert.deepEqual([f.table("payments").length, row.Amount, row["Package Code"], row["Payment Status"], row.payment_stage], [1, amount, tier, "Pending", "membership"]);
    assert.notEqual(row["Payment Reference"], "pay_chosen_by_browser");
    assert.match(row.Notes, new RegExp(`^source=web_care_back;intent=${audience};requested_stage=membership;official_verify_required=true;membership_status=\\w+;customer_line=Test Name 1;customer_email=member@example.com;customer_phone=081-000-0000$`));

    const read = async () => (await post(worker, f, "/v1/confirm/payment-instructions", { t: bill.customer_t })).json();
    const pay = await read();
    assert.deepEqual([pay.available, pay.amount_due_thb, pay.instruction_profile], [true, amount, "mmd_membership_v1"], JSON.stringify(pay));
    assert.match(pay.instructions.promptpay.qr_url, new RegExp(`/${amount}\\.00\\.png$`));
    assert.equal(pay.instructions.bank_transfer.account_number, "000-0-00000-0");

    const again = await (await post(worker, f, "/v1/pay/verify", order(audience, tier, amount))).json();
    assert.deepEqual([again.ok, again.payment_ref, f.table("payments").length], [true, bill.payment_ref, 1]);

    const sent = await post(worker, f, "/v1/pay/slip/evidence", slip(bill, bill.customer_t)), receipt = await sent.json();
    assert.deepEqual([sent.status, receipt.evidence_submitted, receipt.payment_status], [200, true, "pending"], JSON.stringify(receipt));
    assert.deepEqual([f.table("proofs").length, f.table("payments")[0].fields["Payment Status"]], [1, "Pending"]);
    const notice = f.sent.find(text => /ได้รับสลิปแล้ว/.test(text)) || "";
    assert.match(notice, new RegExp(title)); assert.match(notice, /Test Name 1 \(ลูกค้ากรอกเอง\)/);
    const waiting = await read();
    assert.deepEqual([waiting.available, waiting.instructions], [false, undefined]);
    const details = await (await post(worker, f, "/v1/confirm/details", { t: bill.customer_t, expected_role: "customer" })).json();
    assert.deepEqual([details.payment.proof_received, details.payment.verified, details.amount_thb], [true, false, amount]);
    const twice = await (await post(worker, f, "/v1/pay/slip/evidence", slip(bill, bill.customer_t))).json();
    assert.deepEqual([twice.duplicate, f.table("proofs").length], [true, 1]);
  });
}

test("the browser cannot set the price, swap plans, or skip its details", { skip: !OPEN }, async () => {
  const good = order("renewal", "premium", 2500);
  for (const [body, error] of [[{ ...good, amount: 1 }, "web_membership_price_changed"], [{ ...good, amount: 2999 }, "web_membership_price_changed"],
    [{ ...good, package_code: "standard" }, "web_membership_price_changed"], [{ ...good, session_id: "webmem_renewal_red_card_" + "a".repeat(24) }, "web_membership_session_invalid"],
    [{ ...good, customer: { ...good.customer, email: "x" } }, "web_membership_email_required"], [{ ...good, customer: { ...good.customer, line_name: " " } }, "web_membership_line_name_required"],
    [{ ...good, customer: { ...good.customer, phone: "call me" } }, "web_membership_phone_invalid"], [{ ...good, customer: { ...good.customer, status: "expired_over_90" } }, "web_membership_status_invalid"]]) {
    const f = fixture(), response = await post(worker, f, "/v1/pay/verify", body), data = await response.json();
    assert.deepEqual([data.ok, data.error, f.table("payments").length, f.sent.length], [false, error, 0, 0]);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://www.mmdbkk.com");
  }
});

test("the price set in the back office is the only price accepted", { skip: !OPEN }, async () => {
  const at = { audience: "renewal", package_code: "standard" };
  const prices = [{ ...at, amount_thb: 890, set_at: "2026-12-20T00:00:00.000Z" }];
  assert.equal((await (await post(worker, fixture({ prices }), "/v1/pay/verify", order("renewal", "standard", 890))).json()).ok, true);
  assert.equal((await (await post(worker, fixture({ prices }), "/v1/pay/verify", order("renewal", "standard", 1000))).json()).error, "web_membership_price_changed");
  prices.push({ ...at, amount_thb: 1000, set_at: "2026-12-24T00:00:00.000Z" });
  assert.equal((await (await post(worker, fixture({ prices }), "/v1/pay/verify", order("renewal", "standard", 1000))).json()).ok, true);
});

test("a row that was not written by this gate shows no way to pay", { skip: !OPEN }, async () => {
  for (const change of [{ Notes: "source=public_membership" }, { "Package Code": "standard" }, { Amount: 5 }]) {
    const f = fixture(), bill = await (await post(worker, f, "/v1/pay/verify", order("renewal", "premium", 2500))).json();
    Object.assign(f.table("payments")[0].fields, change);
    assert.equal((await (await post(worker, f, "/v1/confirm/payment-instructions", { t: bill.customer_t })).json()).instructions, undefined);
  }
});

test("after 31 Dec 2026 Bangkok time no new bill opens and an old one shows no QR", async t => {
  const f = fixture(); let bill;
  if (OPEN) bill = await (await post(worker, f, "/v1/pay/verify", order("signup", "standard", 1199))).json();
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:00+07:00") });
  assert.equal((await (await post(worker, fixture(), "/v1/pay/verify", order("signup", "standard", 1199))).json()).error, "web_membership_closed");
  if (bill) assert.equal((await (await post(worker, f, "/v1/confirm/payment-instructions", { t: bill.customer_t })).json()).available, false);
});
