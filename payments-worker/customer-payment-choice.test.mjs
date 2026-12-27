import assert from "node:assert/strict";
import test from "node:test";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { handleConfirmationDetails, handleCustomerPaymentChoice } from "./confirmation-details.js";
import { handlePaymentInstructions } from "./payment-instructions-v1.js";
import { handleConfirmApplyPromo } from "./confirmation-promo.js";
import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";

const SESSION = "sess_customer_choice";
const REF = "pay_customer_choice";
const TOTAL = 4000;
const DEPOSIT = 1500;
const F = Object.freeze({
  sessionId: "fldLTq2kZbyRv22IA",
  sessionStatus: "fldmwuvOaiCFdzzRa",
  amount: "fldhwC79ndbnEXSZz",
  paymentRef: "fldojgjSQLaO0uQLX",
  paymentStatus: "fldTY5lE6m0kQf72n",
  lane: "fldzYGziqLqTQaoaK",
  note: "fldEcDkF7CH9VixWM",
});
const P = Object.freeze({
  ref: "fldOO6SY49iDw8VBZ",
  sessionId: "fld2wdhBvc8xrV6y5",
  amount: "fldvCSwrUW8OMAooS",
  status: "fldEJ1hmm7KwWuI6q",
  verification: "fldJ7a0Ube9F0bmRy",
  intent: "fld04fr3bRJTohO6y",
  stage: "fldrr9g8ZZjqAbdKQ",
  type: "fldydUWHhqVLMkNSC",
  promptPayUrl: "fld8DEjbUmrzMWcNg",
  notes: "fldjsZIKoJPawlb2u",
});

async function harness() {
  const pricing = {
    deposit_policy: "curated_agreed_v1",
    net_price_thb: TOTAL,
    deposit_due_thb: DEPOSIT,
    balance_due_when: "before_start",
    balance_thb: TOTAL - DEPOSIT,
  };
  const session = { id: "recSessionChoice", fields: {
    [F.sessionId]: SESSION,
    [F.sessionStatus]: "Pending",
    [F.amount]: TOTAL,
    [F.paymentRef]: REF,
    [F.paymentStatus]: "pending",
    [F.lane]: "public_model",
    [F.note]: `[MMD PUBLIC JOB v2] {"schema_version":"mmd_public_job_v2"}\n[SIGIL Pricing v1] ${JSON.stringify(pricing)}`,
  } };
  const payment = { id: "recPaymentChoice", fields: {
    [P.ref]: REF,
    [P.sessionId]: SESSION,
    [P.amount]: DEPOSIT,
    [P.status]: "Pending",
    [P.verification]: "pending_review",
    [P.intent]: "Pending Confirmation",
    [P.stage]: "deposit",
    [P.type]: "deposit",
    [P.notes]: "synthetic payment choice test",
  } };
  const proofs = [];
  const patches = [];
  const kv = new Map();
  const env = {
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "customer-payment-choice-test-only",
    PAY_SESSIONS_KV: { async put(key, value) { kv.set(key, value); }, async get(key) { return kv.get(key) ?? null; } },
    PAY_TOKEN_TTL_SECONDS: "3600",
    ALLOWED_ORIGINS: "https://www.mmdbkk.com",
    AIRTABLE_BASE_ID: "app_test",
    AIRTABLE_API_KEY: "pat_test",
    AIRTABLE_TABLE_SESSIONS: "sessions",
    AIRTABLE_TABLE_PAYMENTS: "payments",
    AIRTABLE_TABLE_PAYMENT_PROOFS: "proofs",
    AIRTABLE_TABLE_PAYMENT_INSTRUCTIONS: "instructions",
    PAYMENT_SLIP_EVIDENCE: memoryR2(),
    AIRTABLE_HTTP: { async fetch(input, init) {
      const request = input instanceof Request ? input : new Request(input,init);
      const url = new URL(request.url);
      const parts = decodeURIComponent(url.pathname).split("/").filter(Boolean);
      const table = parts[2];
      if (request.method === "GET") {
        if (table === "sessions") return Response.json({ records: [session] });
        if (table === "payments") return Response.json({ records: [payment] });
        if (table === "proofs") return Response.json({ records: proofs });
        if (table === "instructions") return Response.json({records:[{fields:{
          Status:"active", "Instruction ID":"mmd_job_v1", Methods:["promptpay"],
          "PromptPay Ref":"0899999999", "QR Strategy":"dynamic_amount",
        }}]});
      }
      if (request.method === "PATCH" && table === "payments") {
        const body = await request.json();
        patches.push(body.fields);
        Object.assign(payment.fields, body.fields);
        return Response.json(payment);
      }
      return Response.json({ error: "unexpected_request" }, { status: 500 });
    } },
  };
  const iat = Math.floor(Date.now() / 1000);
  const claims = { kind: "customer_confirm", role: "customer", session_id: SESSION,
    payment_ref: REF, payment_type: "deposit", iat, exp: iat + 3600 };
  const token = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, token, claims);
  return { env, session, payment, proofs, patches, token };
}

const standardQuote = '[SIGIL Pricing v1] {"deposit_policy":"public_model_v1","net_price_thb":5000,"full_price_thb":5000,"discount_thb":0,"deposit_due_thb":1000,"deposit_basis_thb":5000,"deposit_percent":20,"deposit_minimum_percent":20,"deposit_minimum_thb":1000,"deposit_received_thb":0,"balance_thb":4000}';
test("standard choice excludes Private, inconsistent pricing and recorded receipts", async () => {
  for (const change of [
    h => { h.session.fields[F.lane] = "private_model"; },
    h => { h.session.fields[F.note] = standardQuote.replace('"deposit_basis_thb":5000', '"deposit_basis_thb":4000'); },
    h => { h.session.fields[F.note] = standardQuote.replace('"deposit_received_thb":0', '"deposit_received_thb":1000'); },
  ]) {
    const h = await harness();
    h.session.fields[F.amount] = 5000;
    h.session.fields[F.note] = standardQuote;
    h.payment.fields[P.amount] = 1000;
    change(h);
    assert.equal((await handleCustomerPaymentChoice(choiceRequest(h.token, "options"), h.env)).status, 409);
    assert.equal(h.patches.length, 0);
  }
});

for (const [policy, quote] of [
  ["standard Public 20%", standardQuote],
  ["agreed after work", '[SIGIL Pricing v1] {"deposit_policy":"curated_agreed_v1","net_price_thb":5000,"full_price_thb":5000,"discount_thb":0,"deposit_due_thb":1000,"balance_due_when":"after_work","balance_thb":4000}'],
]) test(policy + " offers 1,000 / 5,000 read-only and issues full QR before proof", async () => {
  const h = await harness();
  h.session.fields[F.amount] = 5000;
  h.session.fields[F.note] = quote;
  h.payment.fields[P.amount] = 1000;
  const choose = async choice => (await handleCustomerPaymentChoice(choiceRequest(h.token, choice), h.env)).json();
  const options = await choose("options");
  assert.deepEqual([options.deposit_thb, options.full_thb], [1000, 5000]);
  assert.equal(h.patches.length, 0);
  const selected = await choose("full");
  assert.equal(selected.amount_due_thb, 5000);
  const instructions = await handlePaymentInstructions(detailsRequest(h.token),h.env,
    request => handleConfirmationDetails(request,h.env));
  const qr = await instructions.json();
  assert.equal(qr.available, true);
  assert.equal(qr.payment_ref, REF);
  assert.equal(qr.amount_due_thb, 5000);
  assert.match(qr.instructions.promptpay.qr_url,/\/5000\.00\.png$/);
  const promo = await handleConfirmApplyPromo(new Request("https://sigil.mmdbkk.com/v1/confirm/apply-promo", {
    method:"POST",headers:{origin:"https://www.mmdbkk.com","content-type":"application/json"},
    body:JSON.stringify({t:h.token,code:"TEST01"}),
  }),h.env);
  assert.equal((await promo.json()).error,"payment_quote_locked");
  h.proofs.push({id:"received",fields:{payment_ref:REF,status:"submitted"}});
  const locked = await choose("options");
  assert.equal(locked.error,"payment_choice_locked");
  assert.equal(h.patches.length,1);
});

function choiceRequest(token, choice = "full", extra = {}) {
  return new Request("https://sigil.mmdbkk.com/v1/confirm/payment-choice", {
    method: "POST",
    headers: { origin: "https://www.mmdbkk.com", "content-type": "application/json" },
    body: JSON.stringify({ t: token, expected_role: "customer", choice, ...extra }),
  });
}

function detailsRequest(token) {
  return new Request("https://sigil.mmdbkk.com/v1/confirm/details", {
    method: "POST",
    headers: { origin: "https://www.mmdbkk.com", "content-type": "application/json" },
    body: JSON.stringify({ t: token, expected_role: "customer" }),
  });
}

test("Public customer chooses 100% and the same signed checkout reads the full canonical amount", async () => {
  const h = await harness();
  const response = await handleCustomerPaymentChoice(choiceRequest(h.token), h.env);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.schema, "customer_payment_choice_v1");
  assert.equal(body.choice, "full");
  assert.equal(body.amount_due_thb, TOTAL);
  assert.equal(h.payment.fields[P.amount], TOTAL);
  assert.equal(h.payment.fields[P.stage], "full");
  assert.equal(h.payment.fields[P.type], "full");
  assert.equal(h.payment.fields[P.promptPayUrl], null);
  assert.match(h.payment.fields[P.notes], /MMD Customer Payment Choice v1.*"choice":"full"/);
  assert.equal(h.patches.length, 1);
  assert.match(h.session.fields[F.note], /"deposit_due_thb":1500/, "the agreed price snapshot stays immutable");

  const details = await (await handleConfirmationDetails(detailsRequest(h.token), h.env)).json();
  assert.equal(details.payment.stage, "full");
  assert.equal(details.payment.amount_due_thb, TOTAL);
  assert.equal(details.pricing.balance_thb, TOTAL - DEPOSIT, "the original agreement remains visible as a snapshot");
});

test("customer can change the choice before proof and an identical retry does not write twice", async () => {
  const h = await harness();
  await handleCustomerPaymentChoice(choiceRequest(h.token), h.env);
  const replay = await (await handleCustomerPaymentChoice(choiceRequest(h.token), h.env)).json();
  assert.equal(replay.idempotent, true);
  assert.equal(h.patches.length, 1);

  const back = await (await handleCustomerPaymentChoice(choiceRequest(h.token, "deposit"), h.env)).json();
  assert.equal(back.ok, true);
  assert.equal(back.payment_stage, "deposit");
  assert.equal(back.amount_due_thb, DEPOSIT);
  assert.equal(h.payment.fields[P.amount], DEPOSIT);
  assert.equal(h.payment.fields[P.stage], "deposit");
  assert.equal(h.patches.length, 2);
  const details = await (await handleConfirmationDetails(detailsRequest(h.token), h.env)).json();
  assert.equal(details.payment.stage, "deposit");
  assert.equal(details.payment.amount_due_thb, DEPOSIT);
});

const DEPOSIT_CHOICES = [
  ["standard Public 20%", 5000, 1000, standardQuote, "public_model"],
  ["Private v2", 5000, 1500,
    '[SIGIL Pricing v1] {"deposit_policy":"private_model_v2","net_price_thb":5000,"full_price_thb":5000,"discount_thb":0,"deposit_due_thb":1500,"deposit_received_thb":0}',
    "private_model"],
];
for (const [name, total, deposit, quote, lane] of DEPOSIT_CHOICES) test(name + " lets the customer pick 30% / 50% / 100% and reads the exact amount back", async () => {
  const h = await harness();
  h.session.fields[F.amount] = total;
  h.session.fields[F.note] = quote;
  h.session.fields[F.lane] = lane;
  h.payment.fields[P.amount] = deposit;
  const choose = async choice => (await handleCustomerPaymentChoice(choiceRequest(h.token, choice), h.env)).json();
  const options = await choose("options");
  const expected = [["deposit", deposit]];
  for (const [choice, percent] of [["deposit_30", 30], ["deposit_50", 50]]) {
    const amount = Math.ceil(total * percent / 100);
    if (amount > deposit) expected.push([choice, amount]);
  }
  expected.push(["full", total]);
  assert.deepEqual(options.options.map(o => [o.choice, o.amount_thb]), expected);
  assert.equal(options.selected_choice, "deposit");
  assert.equal(h.patches.length, 0);

  const picked = await choose("deposit_50");
  assert.equal(picked.ok, true, JSON.stringify(picked));
  assert.equal(picked.payment_stage, "deposit");
  assert.equal(picked.amount_due_thb, 2500);
  assert.equal(h.payment.fields[P.amount], 2500);
  assert.equal(h.payment.fields[P.stage], "deposit");
  assert.match(h.payment.fields[P.notes], /"choice":"deposit_50"/);
  assert.match(h.session.fields[F.note], new RegExp('"deposit_due_thb":' + deposit), "the agreed price snapshot stays immutable");

  const details = await (await handleConfirmationDetails(detailsRequest(h.token), h.env)).json();
  assert.equal(details.payment.stage, "deposit");
  assert.equal(details.payment.amount_due_thb, 2500);
  assert.equal(details.pricing.deposit_due_thb, 2500);
  assert.equal(details.pricing.balance_thb, total - 2500);
  const qr = await (await handlePaymentInstructions(detailsRequest(h.token), h.env,
    request => handleConfirmationDetails(request, h.env))).json();
  assert.equal(qr.amount_due_thb, 2500);
  assert.match(qr.instructions.promptpay.qr_url, /\/2500\.00\.png$/);

  assert.equal((await choose("deposit_50")).idempotent, true);
  assert.equal((await choose("deposit")).amount_due_thb, deposit);
  assert.equal(h.payment.fields[P.amount], deposit);
  assert.equal((await choose("full")).amount_due_thb, total);
  assert.equal(h.payment.fields[P.stage], "full");

  h.proofs.push({ id: "proof", fields: { payment_ref: REF, status: "submitted" } });
  assert.equal((await choose("options")).error, "payment_choice_locked");
  assert.equal((await choose("deposit_30")).error, "payment_choice_locked");
});

test("choices never fall below the deposit Create Job agreed", async () => {
  const h = await harness();
  h.session.fields[F.amount] = 5000;
  h.session.fields[F.note] = '[SIGIL Pricing v1] {"deposit_policy":"curated_agreed_v1","net_price_thb":5000,"deposit_due_thb":3000,"balance_due_when":"before_start","balance_thb":2000}';
  h.payment.fields[P.amount] = 3000;
  const choose = async choice => (await handleCustomerPaymentChoice(choiceRequest(h.token, choice), h.env));
  const options = await (await choose("options")).json();
  assert.deepEqual(options.options.map(o => o.choice), ["deposit", "full"]);
  for (const choice of ["deposit_30", "deposit_50"]) {
    const response = await choose(choice);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "payment_choice_not_available");
  }
  assert.equal(h.patches.length, 0);
  assert.equal(h.payment.fields[P.amount], 3000);
});

test("browser cannot supply an amount or any other payment field", async () => {
  const h = await harness();
  for (const extra of [{ amount_thb: 1 }, { payment_stage: "full" }, { choice: "other" }]) {
    const response = await handleCustomerPaymentChoice(choiceRequest(h.token, extra.choice || "full", extra), h.env);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid_payment_choice");
  }
  assert.equal(h.patches.length, 0);
  assert.equal(h.payment.fields[P.amount], DEPOSIT);
});

test("choice is unavailable outside an agreed Public deposit", async () => {
  for (const mutate of [
    h => { h.session.fields[F.lane] = "private_model"; },
    h => { h.session.fields[F.note] = "no curated agreement"; },
    h => { h.session.fields[F.amount] = TOTAL + 500; },
  ]) {
    const h = await harness();
    mutate(h);
    const response = await handleCustomerPaymentChoice(choiceRequest(h.token), h.env);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "payment_choice_not_available");
    assert.equal(h.patches.length, 0);
  }
});

test("submitted proof or verified money locks the selected amount", async () => {
  for (const state of ["proof", "verified"]) {
    const h = await harness();
    if (state === "proof") {
      h.payment.fields[P.intent] = "evidence_received";
      h.proofs.push({ id: "recProofChoice", fields: { payment_ref: REF, status: "pending" } });
    } else {
      Object.assign(h.payment.fields, { [P.status]: "Paid", [P.verification]: "verified", [P.amount]: TOTAL, [P.stage]: "full" });
    }
    const response = await handleCustomerPaymentChoice(choiceRequest(h.token), h.env);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, "payment_choice_locked");
    assert.equal(h.patches.length, 0);
  }
});

for (const [minimum, allowed] of [[2000,[2000,2500,5000]],[2500,[2500,5000]],[2501,[2501,5000]]]) {
  test('Public agreed minimum '+minimum+' cannot be undercut or duplicated', async () => {
    const h = await harness();
    h.session.fields[F.amount] = 5000;
    h.session.fields[F.lane] = 'public_model';
    h.session.fields[F.note] = '[SIGIL Pricing v1] '+JSON.stringify({
      deposit_policy:'curated_agreed_v1', net_price_thb:5000, deposit_due_thb:minimum,
      balance_due_when:'before_start', balance_thb:5000-minimum
    });
    h.payment.fields[P.amount] = minimum;
    const choose = choice => handleCustomerPaymentChoice(choiceRequest(h.token,choice),h.env);
    const options = await (await choose('options')).json();
    assert.deepEqual(options.options.map(o=>o.amount_thb),allowed);
    assert.equal((await choose('deposit_30')).status,409);
    if(minimum>=2500) assert.equal((await choose('deposit_50')).status,409);
    assert.equal(h.patches.length,0);
    assert.equal((await (await choose(minimum<2500?'deposit_50':'full')).json()).amount_due_thb,allowed[1]);
    assert.equal((await (await choose('deposit')).json()).amount_due_thb,minimum);
  });
}
