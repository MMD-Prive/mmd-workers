import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("./sigil-pay-v21.js", import.meta.url), "utf8");

function element(dataset = {}) {
  const listeners = {};
  return {
    hidden: true,
    disabled: false,
    dataset,
    textContent: "",
    value: "",
    checked: false,
    classList: { toggle() {} },
    addEventListener(name, fn) { listeners[name] = fn; },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute() {},
    click() { listeners.click?.(); },
  };
}

async function checkout({ lane = "public_model", proofReceived = false } = {}) {
  const nodes = {
    "[data-sp21-payment-choice]": element(),
    "[data-sp21-payment-choice-status]": element(),
    "[data-sp21-choice-deposit-amount]": element(),
    "[data-sp21-choice-full-amount]": element(),
    "[data-sp21-amount]": element(),
    "[data-sp21-content]": element(),
    "[data-sp21-loading]": element(),
    "[data-sp21-error]": element(),
  };
  const deposit = element({ sp21PaymentChoiceOption: "deposit" });
  const full = element({ sp21PaymentChoiceOption: "full" });
  const root = {
    dataset: {},
    setAttribute() {},
    removeAttribute() {},
    querySelector(selector) { return nodes[selector] || null; },
    querySelectorAll(selector) {
      if (selector === "[data-sp21-payment-choice-option]") return [deposit, full];
      return [];
    },
  };
  let stage = "deposit";
  const choices = [];
  const details = () => Response.json({
    ok: true,
    authority: "payments-worker",
    schema: "confirmation_details_v1",
    role: "customer",
    session_id: "sess_ui_choice",
    payment_ref: "pay_ui_choice",
    model_work_lane: lane,
    curated_payment_terms: { deposit_amount_thb: 1500, balance_due_when: "before_start" },
    pricing: { net_price_thb: 4000, deposit_due_thb: 1500, balance_thb: 2500 },
    payment: { stage, amount_due_thb: stage === "full" ? 4000 : 1500,
      verified: false, proof_received: proofReceived, accepting_payment: true },
  });
  runInNewContext(source, {
    document: { getElementById: id => id === "sigil-pay-v21" ? root : null },
    window: { addEventListener() {} },
    location: { search: "?t=synthetic" },
    URL, URLSearchParams, AbortController, setTimeout, clearTimeout,
    fetch: async (url, options = {}) => {
      const path = new URL(url).pathname;
      if (path === "/v1/confirm/details") return details();
      if (path === "/v1/confirm/payment-instructions") {
        return Response.json({ ok: true, authority: "payments-worker", schema: "mmd_payment_instructions_v1", available: false, reason: "test" });
      }
      if (path === "/v1/confirm/payment-choice") {
        const input = JSON.parse(options.body);
        choices.push(input);
        stage = input.choice;
        return Response.json({ ok: true, authority: "payments-worker", schema: "customer_payment_choice_v1",
          choice: stage, payment_stage: stage, amount_due_thb: stage === "full" ? 4000 : 1500 });
      }
      throw new Error(`unexpected ${path}`);
    },
  });
  for (let i = 0; i < 6; i += 1) await new Promise(resolve => setImmediate(resolve));
  return { nodes, deposit, full, choices,
    async settle() { for (let i = 0; i < 10; i += 1) await new Promise(resolve => setImmediate(resolve)); } };
}

test("customer selects 100% and the UI refreshes the server amount without sending a browser amount", async () => {
  const h = await checkout();
  assert.equal(h.nodes["[data-sp21-payment-choice]"].hidden, false);
  assert.equal(h.nodes["[data-sp21-choice-deposit-amount]"].textContent, "฿1,500");
  assert.equal(h.nodes["[data-sp21-choice-full-amount]"].textContent, "฿4,000");

  h.full.click();
  await h.settle();
  assert.deepEqual(h.choices, [{ t: "synthetic", expected_role: "customer", choice: "full" }]);
  assert.equal(Object.hasOwn(h.choices[0], "amount_thb"), false);
  assert.equal(h.full["aria-selected"], "true");
  assert.equal(h.deposit["aria-selected"], "false");
  assert.equal(h.nodes["[data-sp21-amount]"].textContent, "4,000");
  assert.match(h.nodes["[data-sp21-payment-choice-status]"].textContent, /เลือกชำระ 100% แล้ว/);
  assert.match(h.nodes["[data-sp21-payment-choice-status]"].textContent, /ยังโหลดช่องทางชำระเงินไม่ได้/);

  h.deposit.click();
  await h.settle();
  assert.equal(h.choices[1].choice, "deposit");
  assert.equal(h.nodes["[data-sp21-amount]"].textContent, "1,500");
  assert.equal(h.deposit["aria-selected"], "true");
});

test("full-payment choice stays hidden for Private or proof-locked checkouts", async () => {
  const privateCheckout = await checkout({ lane: "private_model" });
  assert.equal(privateCheckout.nodes["[data-sp21-payment-choice]"].hidden, true);
  const locked = await checkout({ proofReceived: true });
  assert.equal(locked.nodes["[data-sp21-payment-choice]"].hidden, true);
});
