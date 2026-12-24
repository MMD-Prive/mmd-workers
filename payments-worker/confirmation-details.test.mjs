import assert from "node:assert/strict";
import test from "node:test";

import {
  createConfirmTokenRecord,
  signConfirmToken,
} from "./index.js";
import { handleConfirmationDetails } from "./confirmation-details.js";
import { stablePaymentRef } from "./unified-payment-proof.js";
import { handlePaymentInstructions } from "./payment-instructions-v1.js";

const F = Object.freeze({
  sessionId: "fldLTq2kZbyRv22IA",
  sessionStatus: "fldmwuvOaiCFdzzRa",
  createdAt: "flduULqxy2FIuJuaf",
  amountThb: "fldhwC79ndbnEXSZz",
  customerAmountDueThb: "fldvJowquu8RrsOMc",
  paymentRef: "fldojgjSQLaO0uQLX",
  paymentStatus: "fldTY5lE6m0kQf72n",
  clientName: "fldMvnQ0BzDfHUYjT",
  modelName: "flddVz6eoWRHrzIQr",
  jobType: "fldjK3U9bghnj7xUe",
  jobDate: "fldpnqoIsUMfN7y3c",
  startTime: "fldBeG0FkWwa8kgnp",
  endTime: "fldiDSz0wW9Ct9I3P",
  locationName: "fldIiRpaxoafjTkFt",
  googleMapUrl: "fldoUDQ8sH93idPx0",
  note: "fldEcDkF7CH9VixWM",
  payModelThb: "fldlTO5aNfqUmlNWm",
});

const P = Object.freeze({
  paymentRef: "fldOO6SY49iDw8VBZ",
  amountThb: "fldvCSwrUW8OMAooS",
  paymentStatus: "fldEJ1hmm7KwWuI6q",
  paymentMethod: "fldsblzIn0wzan3c9",
  paymentType: "fld1YPQ8j1CLxYeZ7",
  intentStatus: "fld04fr3bRJTohO6y",
  verificationStatus: "fldJ7a0Ube9F0bmRy",
  promptPayUrl: "fld8DEjbUmrzMWcNg",
  sessionId: "fld2wdhBvc8xrV6y5",
  paymentStage: "fldrr9g8ZZjqAbdKQ",
});

function kvStore() {
  const map = new Map();
  return {
    async put(key, value) { map.set(key, value); },
    async get(key) { return map.get(key) ?? null; },
  };
}

test('Black Card membership instructions use canonical 35,000 when amount-due snapshot is empty', async () => {
  const session = sessionRecord({[F.amountThb]:35000,[F.customerAmountDueThb]:null,[F.note]:'MMD Black Card membership'});
  const payment = paymentRecord({[P.amountThb]:35000,[P.paymentStage]:'membership',[P.paymentType]:'',[P.intentStatus]:'Pending Confirmation'});
  const {env,customerToken} = await envAndTokens({session,payment,paymentType:'membership'});
  const original = env.AIRTABLE_HTTP.fetch;
  env.AIRTABLE_HTTP.fetch = async (request, init) => {
    const url = new URL(typeof request === 'string' ? request : request.url);
    if (url.pathname.includes('tblTPC2yV1P3CwbgU')) return Response.json({records:[{id:'recInstructions',fields:{'Instruction ID':'mmd_membership_v1',Status:'active',Methods:['bank_transfer'],'Account Number':'test-account','Bank Name TH':'ธนาคารทดสอบ','Account Name TH':'บัญชีทดสอบ','Effective From':'2026-01-01'}}]});
    return original(request,init);
  };
  const req = new Request('https://sigil.mmdbkk.com/v1/confirm/payment-instructions',{method:'POST',headers:{origin:'https://mmdbkk.com','content-type':'application/json'},body:JSON.stringify({t:customerToken,expected_role:'customer'})});
  const response = await handlePaymentInstructions(req,env,next=>handleConfirmationDetails(next,env));
  const data = await response.json();
  assert.equal(response.status,200,JSON.stringify(data));
  assert.equal(data.available,true);assert.equal(data.amount_due_thb,35000);assert.equal(data.stage,'membership');assert.equal(data.instructions.bank_transfer.account_number,'test-account');
});

function sessionRecord(overrides = {}) {
  return {
    id: "rec_session_test",
    fields: {
      [F.sessionId]: "sess_confirm_details_test",
      [F.sessionStatus]: "Pending",
      [F.createdAt]: "2026-09-09T12:00:00.000Z",
      [F.amountThb]: 40500,
      [F.customerAmountDueThb]: 13500,
      [F.paymentRef]: "pay_confirm_details_test",
      [F.paymentStatus]: "pending",
      [F.clientName]: "พี่ SVIP",
      [F.modelName]: "EMs21 · J Dye",
      [F.jobType]: "private:exclusive:straight:vip",
      [F.jobDate]: "2026-09-09",
      [F.startTime]: "2026-09-09T19:00:00+07:00",
      [F.endTime]: "2026-09-09T20:30:00+07:00",
      [F.locationName]: "The Chamber Resort",
      [F.googleMapUrl]: "https://maps.google.com/example",
      [F.payModelThb]: 5500,
      [F.note]: [
        "Handling: test only",
        "[Partner Attribution] internal only",
        "[SIGIL Pricing v1] {\"full_price_thb\":45000,\"discount_mode\":\"percent\",\"discount_percent\":5,\"discount_thb\":2250,\"net_price_thb\":42750,\"deposit_basis_thb\":45000,\"deposit_percent\":20,\"deposit_due_thb\":9000,\"deposit_received_thb\":9000,\"balance_thb\":33750}",
        "[SIGIL Pricing v1] {\"full_price_thb\":45000,\"discount_mode\":\"percent\",\"discount_percent\":10,\"discount_thb\":4500,\"net_price_thb\":40500,\"deposit_basis_thb\":45000,\"deposit_percent\":30,\"deposit_due_thb\":13500,\"deposit_received_thb\":13500,\"balance_thb\":27000}",
        "[SIGIL VIP Detail v1] {\"vip_detail\":\"vtop\"}",
        `[MMD SERVICE PRICING v1] {"version":1,"currency":"THB","model_base_payout_thb":5000,"addons":[{"option":"mk","client_amount_thb":1000,"model_payout_thb":500}],"model_total_payout_thb":5500}`,
        "[MMD Model Remark v1] {\"text\":\"เข้าทางประตูด้านซ้าย\",\"meeting_point\":\"รอที่ล็อบบี้ · เลขห้อง/บ้านเลขที่: 401\"}",
      ].join(" "),
      ...overrides,
    },
  };
}

function paymentRecord(overrides = {}) {
  return {
    id: "rec_payment_test",
    fields: {
      [P.paymentRef]: "pay_confirm_details_test",
      [P.sessionId]: "sess_confirm_details_test",
      [P.amountThb]: 40500,
      [P.paymentStatus]: "pending",
      [P.paymentMethod]: "PromptPay",
      [P.paymentType]: "Deposit",
      [P.paymentStage]: "deposit",
      [P.intentStatus]: "pending",
      [P.verificationStatus]: "pending",
      [P.promptPayUrl]: "https://payments.example.com/qr/test.png",
      ...overrides,
    },
  };
}

async function envAndTokens({ session = sessionRecord(), payment = paymentRecord(), paymentType = "full" } = {}) {
  const kv = kvStore();
  const env = {
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "confirmation-details-test-secret",
    PAY_SESSIONS_KV: kv,
    PAY_TOKEN_TTL_SECONDS: "3600",
    ALLOWED_ORIGINS: "\"https://mmdbkk.com,https://www.mmdbkk.com\"",
    AIRTABLE_BASE_ID: "app_test",
    AIRTABLE_API_KEY: "pat_test",
    AIRTABLE_TABLE_SESSIONS: "tblC98mKWbzmPuNzX",
    AIRTABLE_TABLE_PAYMENTS: "tblWGGJJOx5eBvBZJ",
    AIRTABLE_HTTP: {
      async fetch(request) {
        const url = new URL(request.url);
        const records = url.pathname.includes("tblWGGJJOx5eBvBZJ")
          ? (payment ? [payment] : [])
          : url.pathname.includes("tblfJfM4Sqag9zrLi")
            ? []
            : [session];
        return new Response(JSON.stringify({ records }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  };
  const iat = Math.floor(Date.now() / 1000);
  const base = {
    session_id: "sess_confirm_details_test",
    payment_ref: "pay_confirm_details_test",
    payment_type: paymentType,
    iat,
    exp: iat + 3600,
  };
  const customerClaims = { ...base, kind: "customer_confirm", role: "customer" };
  const modelClaims = { ...base, kind: "model_confirm", role: "model" };
  const customerToken = await signConfirmToken(customerClaims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  const modelToken = await signConfirmToken(modelClaims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, customerToken, customerClaims);
  await createConfirmTokenRecord(env, modelToken, modelClaims);
  return { env, customerToken, modelToken };
}

function post(token, role, origin = "https://www.mmdbkk.com") {
  return new Request("https://sigil.mmdbkk.com/v1/confirm/details", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
    },
    body: JSON.stringify({ t: token, expected_role: role }),
  });
}

test("customer confirmation details reconcile deposit snapshots against verified Payments", async () => {
  const { env, customerToken } = await envAndTokens();
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.role, "customer");
  assert.equal(data.session_id, "sess_confirm_details_test");
  assert.equal(data.model_name, "EMs21 · J Dye");
  assert.equal(data.client_name, "พี่ SVIP");
  assert.equal(data.amount_thb, 40500);
  assert.equal(data.pricing.full_price_thb, 45000);
  assert.equal(data.pricing.discount_percent, 10);
  assert.equal(data.pricing.discount_thb, 4500);
  assert.equal(data.pricing.deposit_basis_thb, 45000);
  assert.equal(data.pricing.deposit_due_thb, 13500);
  assert.equal(data.pricing.deposit_received_thb, 0);
  assert.equal(data.pricing.balance_thb, 40500);
  assert.equal(data.payment.stage, "deposit");
  assert.equal(data.payment.amount_due_thb, 13500);
  assert.equal(data.payment.verified, false);
  assert.equal(data.vip_detail, "vtop");
  assert.equal("model_payout_thb" in data, false);
  assert.equal("model_remark" in data, false);
  assert.equal("model_meeting_point" in data, false);
  assert.equal("note" in data, false);
  assert.equal("notes" in data, false);
  assert.equal(JSON.stringify(data).includes("Partner Attribution"), false);
});

test("customer payment display suppresses a QR tied to stale Payment.Amount", async () => {
  const stalePayment = paymentRecord({
    [P.amountThb]: 42750,
    [P.paymentStage]: "deposit",
    [P.promptPayUrl]: "https://payments.example.com/qr/deposit.png",
  });
  const { env, customerToken } = await envAndTokens({ payment: stalePayment });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.schema, "customer_payment_display_v1");
  assert.equal(data.payment.stage, "deposit");
  assert.equal(data.payment.method, "promptpay");
  assert.equal(data.payment.amount_due_thb, 13500);
  assert.equal(data.payment.qr_url, null);
  assert.equal(data.payment.proof_status_available, true);
  assert.equal(data.payment.verified, false);
  assert.equal(JSON.stringify(data.payment).includes("42750"), false);
});

test("customer payment display prefers canonical Session customer amount due when no exact Payment record exists", async () => {
  const { env, customerToken } = await envAndTokens({ payment: null, paymentType: "full" });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.stage, null);
  assert.equal(data.payment.amount_due_thb, 13500);
  assert.equal(data.payment.qr_url, null);
  assert.equal(data.payment.proof_status_available, true);
});

test("customer payment display rejects non-https QR values", async () => {
  const unsafePayment = paymentRecord({ [P.promptPayUrl]: "javascript:alert(1)" });
  const { env, customerToken } = await envAndTokens({ payment: unsafePayment });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.qr_url, null);
});

test("customer payment display recognizes canonical Payment Proof evidence without marking payment verified", async () => {
  const kv = kvStore();
  const session = sessionRecord();
  const payment = paymentRecord({
    [P.intentStatus]: "Pending Confirmation",
    [P.verificationStatus]: "pending_review",
    [P.paymentStatus]: "Pending",
  });
  const proof = { id: "rec_proof_test", fields: { status: "submitted", payment_ref: "pay_confirm_details_test" } };
  const env = {
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "confirmation-details-test-secret",
    PAY_SESSIONS_KV: kv,
    PAY_TOKEN_TTL_SECONDS: "3600",
    ALLOWED_ORIGINS: "\"https://mmdbkk.com,https://www.mmdbkk.com\"",
    AIRTABLE_BASE_ID: "app_test",
    AIRTABLE_API_KEY: "pat_test",
    AIRTABLE_TABLE_SESSIONS: "tblC98mKWbzmPuNzX",
    AIRTABLE_TABLE_PAYMENTS: "tblWGGJJOx5eBvBZJ",
    AIRTABLE_TABLE_PAYMENT_PROOFS: "tblfJfM4Sqag9zrLi",
    AIRTABLE_HTTP: {
      async fetch(request) {
        const url = new URL(request.url);
        const records = url.pathname.includes("tblWGGJJOx5eBvBZJ")
          ? [payment]
          : url.pathname.includes("tblfJfM4Sqag9zrLi")
            ? [proof]
            : [session];
        return new Response(JSON.stringify({ records }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    },
  };
  const iat = Math.floor(Date.now() / 1000);
  const claims = {
    kind: "customer_confirm",
    role: "customer",
    session_id: "sess_confirm_details_test",
    payment_ref: "pay_confirm_details_test",
    payment_type: "deposit",
    iat,
    exp: iat + 3600,
  };
  const customerToken = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
  await createConfirmTokenRecord(env, customerToken, claims);

  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.proof_received, true);
  assert.equal(data.payment.verified, false);
});

test("customer payment display recognizes evidence metadata without treating it as verified payment", async () => {
  const pendingProof = paymentRecord({
    [P.intentStatus]: "manual_slip_evidence_received",
    [P.verificationStatus]: "pending",
    [P.paymentStatus]: "pending",
  });
  const { env, customerToken } = await envAndTokens({ payment: pendingProof });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.proof_received, true);
  assert.equal(data.payment.verified, false);
});

test("new unpaid intent does not report proof received just because verification is pending_review", async () => {
  const unpaidIntent = paymentRecord({
    [P.intentStatus]: "Pending Confirmation",
    [P.verificationStatus]: "pending_review",
    [P.paymentStatus]: "Pending",
  });
  const { env, customerToken } = await envAndTokens({ payment: unpaidIntent });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment.proof_received, false);
  assert.equal(data.payment.verified, false);
});

test("original signed customer link resolves the separate final intent after arrival", async () => {
  const finalRef = await stablePaymentRef("sess_confirm_details_test", "final");
  const finalPayment = paymentRecord({
    [P.paymentRef]: finalRef,
    [P.amountThb]: 27000,
    [P.paymentType]: "Final",
    [P.paymentStage]: "final",
    [P.intentStatus]: "Pending Confirmation",
    [P.verificationStatus]: "pending",
    [P.paymentStatus]: "Pending",
    [P.promptPayUrl]: "https://payments.example.com/qr/final.png",
  });
  const { env, customerToken } = await envAndTokens({ payment: finalPayment, paymentType: "deposit" });
  const priorFetch = env.AIRTABLE_HTTP.fetch;
  const verifiedDeposit = paymentRecord({
    [P.amountThb]: 13500,
    [P.verificationStatus]: "verified",
    [P.paymentStatus]: "Paid",
    [P.intentStatus]: "Confirmed",
  });
  verifiedDeposit.id = "rec_verified_deposit";
  env.AIRTABLE_HTTP.fetch = async request => {
    const url = new URL(request.url);
    if (url.pathname.includes("tblWGGJJOx5eBvBZJ") && url.searchParams.has("pageSize")) {
      return Response.json({ records: [verifiedDeposit, finalPayment] });
    }
    return priorFetch(request);
  };
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment_ref, finalRef);
  assert.notEqual(data.payment_ref, "pay_confirm_details_test");
  assert.equal(data.payment.stage, "final");
  assert.equal(data.payment.amount_due_thb, 27000);
  assert.equal(data.payment.proof_received, false);
  assert.equal(data.payment.verified, false);
  assert.equal(data.balance_summary.verified_paid_thb, 13500);
  assert.equal(data.payment.qr_url, null, "fresh Payment Instructions owns the amount-specific QR");
});

test("payment enrichment never exposes a payment record bound to another session", async () => {
  const wrongSessionPayment = paymentRecord({ [P.sessionId]: "sess_other" });
  const { env, customerToken } = await envAndTokens({ payment: wrongSessionPayment, paymentType: "full" });
  const response = await handleConfirmationDetails(post(customerToken, "customer"), env);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "balance_payment_session_mismatch");
});

test("model confirmation details expose the client display name and the model's own payout, never payment data, customer amounts, pricing or payment QR", async () => {
  const { env, modelToken } = await envAndTokens();
  const response = await handleConfirmationDetails(post(modelToken, "model"), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.role, "model");
  assert.equal(data.amount_scope, "model_payout");
  assert.equal(data.model_payout_thb, 5500);
  assert.equal(data.job_type, "private:exclusive:straight:vip:mk");
  assert.deepEqual(data.model_payout_breakdown, [{ label: "VIP", amount_thb: 5000 }, { label: "MK", amount_thb: 500 }]);
  assert.equal(data.model_remark, "เข้าทางประตูด้านซ้าย");
  assert.equal(data.model_meeting_point, "รอที่ล็อบบี้ · เลขห้อง/บ้านเลขที่: 401");
  assert.equal("note" in data, false);
  assert.equal("amount_thb" in data, false, "no generic/customer amount on the model view");
  assert.equal(data.client_name, "พี่ SVIP", "model sees the client display name");
  assert.equal("pricing" in data, false);
  assert.equal("payment" in data, false);
  for (const key of ['billing', 'travel_fee_thb', 'discount_thb', 'client_total_amount_thb', 'cost', 'profit', 'margin', 'payment_ref', 'payment_type', 'payment_status']) {
    assert.equal(key in data, false, `${key} is owner/customer-only`);
  }
  assert.equal(JSON.stringify(data).includes("payments.example.com"), false);
  assert.equal(JSON.stringify(data).includes("45000"), false);
  assert.equal(JSON.stringify(data).includes("Partner Attribution"), false);
});


test("model payout breakdown is omitted when its pieces do not reconcile with the payout", async () => {
  const fixture = sessionRecord({ [F.payModelThb]: 11500 });
  fixture.fields[F.jobType] = "PN";
  fixture.fields[F.note] = "[MMD SERVICE PRICING v1] {\"version\":1,\"currency\":\"THB\",\"model_base_payout_thb\":10000,\"addons\":[{\"option\":\"mk\",\"model_payout_thb\":1200}],\"model_total_payout_thb\":11200}";
  const { env, modelToken } = await envAndTokens({ session: fixture });
  const response = await handleConfirmationDetails(post(modelToken, "model"), env);
  const data = await response.json();
  assert.equal(data.model_payout_thb, 11500);
  assert.equal(data.model_payout_breakdown, null);
  assert.equal(data.job_type, "PN:mk");
});

test("PN plus MK model payout is returned as a reconciled, model-only breakdown", async () => {
  const fixture = sessionRecord({ [F.jobType]: "PN", [F.payModelThb]: 11500,
    [F.note]: "[MMD SERVICE PRICING v1] {\"version\":1,\"currency\":\"THB\",\"model_base_payout_thb\":10000,\"addons\":[{\"option\":\"mk\",\"client_amount_thb\":1800,\"model_payout_thb\":1500}],\"model_total_payout_thb\":11500}" });
  const { env, modelToken } = await envAndTokens({ session: fixture });
  const response = await handleConfirmationDetails(post(modelToken, "model"), env);
  const data = await response.json();
  assert.equal(data.job_type, "PN:mk");
  assert.equal(data.model_payout_thb, 11500);
  assert.deepEqual(data.model_payout_breakdown, [{ label: "PN", amount_thb: 10000 }, { label: "MK", amount_thb: 1500 }]);
  for (const hidden of ["client_amount_thb", "1800", "payment_ref", "payment_status"]) assert.equal(JSON.stringify(data).includes(hidden), false);
});

test("confirmation details reject cross-role tokens and untrusted origins", async () => {
  const { env, customerToken } = await envAndTokens();
  const crossRole = await handleConfirmationDetails(post(customerToken, "model"), env);
  assert.equal(crossRole.status, 401);
  assert.equal((await crossRole.json()).error, "invalid_confirmation_token_purpose");

  const wrongOrigin = await handleConfirmationDetails(post(customerToken, "customer", "https://example.com"), env);
  assert.equal(wrongOrigin.status, 403);
  assert.equal((await wrongOrigin.json()).error, "origin_not_allowed");
});

test('13,000 job with verified 4,000 deposit hands off to LIFF and instructions for final 9,000 without writes', async () => {
  const s=sessionRecord({[F.amountThb]:13000,[F.customerAmountDueThb]:4000,[F.jobType]:'private:standard:pn',
    fldzYGziqLqTQaoaK:'private_model',
    [F.note]:'[SIGIL Pricing v1] {"full_price_thb":13000,"discount_thb":0,"net_price_thb":13000,"deposit_due_thb":4000}\n[MMD MODEL PAYOUT BREAKDOWN v1] {"model_base_payout_thb":7000,"addons":[{"option":"mk","model_payout_thb":2000}],"model_total_payout_thb":9000}'});
  const dep=paymentRecord({[P.amountThb]:4000,[P.paymentStage]:'deposit',[P.verificationStatus]:'verified',[P.paymentStatus]:'Paid'});
  const {env,customerToken}=await envAndTokens({session:s,payment:dep,paymentType:'deposit'});
  const original=env.AIRTABLE_HTTP.fetch;
  env.AIRTABLE_TABLE_PAYMENT_INSTRUCTIONS='tbl_fixture_instructions';
  env.AIRTABLE_HTTP.fetch=async (input,init)=>{
    const req=new Request(input,init);
    assert.equal(req.method,'GET','read-only presentation may not write a record');
    const u=new URL(req.url);
    if(u.pathname.includes('tbl_fixture_instructions'))return Response.json({records:[{id:'recInstructions',fields:{'Instruction ID':'mmd_job_v1',Status:'active',Methods:['promptpay'],'PromptPay Ref':'0899999999','QR Strategy':'dynamic_amount'}}]});
    return original(req);
  };
  const r=await handleConfirmationDetails(post(customerToken,'customer'),env); assert.equal(r.status,200);
  const d=await r.json();assert.equal(d.payment.stage,'final');assert.equal(d.payment.amount_due_thb,9000);
  assert.equal(d.model_work_lane,'private_model');assert.equal(d.job_type,'private:standard:pn:mk');
  const launch=new URL(d.payment.liff_url);assert.equal(launch.origin+launch.pathname,'https://miniapp.line.me/2010830159-0n1O3ANK');
  assert.deepEqual([...launch.searchParams.keys()],['t']);assert.equal(launch.searchParams.get('t'),customerToken);
  const ir=await handlePaymentInstructions(new Request('https://sigil.mmdbkk.com/v1/confirm/payment-instructions',{
    method:'POST',headers:{origin:'https://www.mmdbkk.com','content-type':'application/json'},body:JSON.stringify({t:launch.searchParams.get('t')})}),env,req=>handleConfirmationDetails(req,env));
  assert.equal(ir.status,200);const instructions=await ir.json();assert.equal(instructions.available,true);
  assert.equal(instructions.stage,'final');assert.equal(instructions.amount_due_thb,9000);
  assert.equal(instructions.instructions.promptpay.qr_strategy,'dynamic_amount');
  assert.equal(d.pricing.deposit_received_thb,4000);assert.equal(d.pricing.balance_thb,9000);
});

for (const [jobType, baseLabel] of [["public:dining", "DINING"], ["private:pn", "PN"]]) {
  test(`GG and PK reach both confirmation roles for ${jobType}`, async () => {
    const service = {
      client_base_amount_thb: 10000, model_base_payout_thb: 5000, model_total_payout_thb: 5700,
      addons: [
        { option: "gg", client_amount_thb: 1000, model_payout_thb: 400 },
        { option: "pk", client_amount_thb: 800, model_payout_thb: 300 },
      ],
    };
    const fixture = sessionRecord({
      [F.jobType]: jobType, [F.amountThb]: 11800, [F.payModelThb]: 5700,
      [F.note]: '[SIGIL Pricing v1] {"full_price_thb":11800,"discount_thb":0}\n' +
        '[MMD SERVICE PRICING v1] ' + JSON.stringify(service),
    });
    const { env, customerToken, modelToken } = await envAndTokens({ session: fixture });
    const read = async (token, role) => {
      const response = await handleConfirmationDetails(post(token, role), env);
      assert.equal(response.status, 200);
      return response.json();
    };
    const customer = await read(customerToken, "customer");
    assert.equal(customer.job_type, jobType + ":gg:pk");
    assert.deepEqual(customer.billing.service_items.slice(1), [
      { label: "GG", amount_thb: 1000 }, { label: "PK", amount_thb: 800 },
    ]);
    const model = await read(modelToken, "model");
    assert.deepEqual(model.model_payout_breakdown, [
      { label: baseLabel, amount_thb: 5000 }, { label: "GG", amount_thb: 400 }, { label: "PK", amount_thb: 300 },
    ]);
  });
}

test('private custom service retains its name and role-specific rates', async () => {
  const quote = {client_base_amount_thb:1000, model_base_payout_thb:500, model_total_payout_thb:700,
    addons:[{option:'other', label:'บริการทดสอบ', client_amount_thb:500, model_payout_thb:200}]};
  const fixture = sessionRecord({[F.jobType]:'private:pn', [F.amountThb]:1500, [F.payModelThb]:700,
    [F.note]:'[SIGIL Pricing v1] {"full_price_thb":1500,"discount_thb":0}\n[MMD SERVICE PRICING v1] '+JSON.stringify(quote)});
  const {env, customerToken, modelToken} = await envAndTokens({session:fixture});
  const read = async (token, role) => (await handleConfirmationDetails(post(token,role),env)).json();
  assert.deepEqual((await read(customerToken,'customer')).billing.service_items.at(-1), {label:'บริการทดสอบ', amount_thb:500});
  assert.deepEqual((await read(modelToken,'model')).model_payout_breakdown.at(-1), {label:'บริการทดสอบ', amount_thb:200});
});

test("the balance is not requested while its slip would be refused, and is once the job is confirmed", async () => {
  for (const [status, coordinator, open] of [["Pending", true, false], ["Confirmed", true, true], ["Pending", false, true]]) {
    const session = sessionRecord({ [F.amountThb]: 13000, [F.customerAmountDueThb]: 4000, [F.sessionStatus]: status, [F.jobType]: "private:standard:pn", job_id: "job_test", Client: ["recClient000000Aa"], session_id: "sess_confirm_details_test",
      [F.note]: '[SIGIL Pricing v1] {"full_price_thb":13000,"discount_thb":0,"net_price_thb":13000,"deposit_due_thb":4000}' });
    const payment = paymentRecord({ [P.amountThb]: 4000, [P.paymentStage]: "deposit", [P.verificationStatus]: "verified", [P.paymentStatus]: "Paid" });
    const { env, customerToken } = await envAndTokens({ session, payment, paymentType: "deposit" });
    env.DOUBLE_MOMENT_CREDIT_READER = async () => ({ ok: true, session_id: "sess_confirm_details_test", client_record_id: "recClient000000Aa", job_id: "job_test", paid_credit_thb: 0, bonus_credit_thb: 0 });
    if (coordinator) env.DOUBLE_MOMENT_COORDINATOR = {};
    const data = await (await handleConfirmationDetails(post(customerToken, "customer"), env)).json();
    assert.equal(data.payment?.stage, "final", JSON.stringify(data).slice(0, 300));
    assert.equal(data.payment.accepting_payment !== false && Boolean(data.payment.liff_url), open, status);
  }
});
