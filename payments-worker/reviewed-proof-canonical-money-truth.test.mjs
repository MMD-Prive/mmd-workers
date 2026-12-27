import assert from "node:assert/strict";
import test from "node:test";

import { memoryR2 } from "../shared/test/payment-memory-r2.mjs";
import { drainVerifiedMembershipTelegramProofs, editVerifiedMembershipTelegramProof, verifiedMembershipTelegramEdit } from "./reviewed-proof.js";

import {
  commitEmailLessLineRenewalMoneyTruth,
  isEmailLessLineRenewalMoneyTruth,
} from "./reviewed-proof-canonical-money-truth.js";

const PAYMENT_REF = "016250213558COR01485";
const PAYMENTS_TABLE = "tblWGGJJOx5eBvBZJ";
const PAYMENT_REF_FIELD = "fldOO6SY49iDw8VBZ";
const FORMULA_PAYMENT_REF_FIELD = "fldk24YxRR0JC0cce";

function recoveryBody() {
  return {
    payment_ref: PAYMENT_REF,
    payment_stage: "membership",
    amount_thb: 2500,
    package_code: "premium",
    payment_method: "promptpay",
    paid_at: "2026-09-07",
    notes: "payment_review_console proof_id=line_recovery_20260907_winnie_2500; reviewed_by=per; recovered_member_id=inn; line_identity=U9231a8783d5d7535343b790bb735642c",
  };
}

function harness({ existing = null } = {}) {
  const writes = [];
  const airtableFetch = async (request) => {
    const req = request instanceof Request ? request : new Request(request);
    const url = new URL(req.url);

    if (req.method === "GET") {
      assert.equal(decodeURIComponent(url.pathname.split("/").at(-1)), PAYMENTS_TABLE);
      assert.match(url.searchParams.get("filterByFormula") || "", /Payment Reference/);
      return Response.json({ records: existing ? [existing] : [] });
    }

    const body = await req.json();
    if (req.method === "POST") {
      const fields = body.records?.[0]?.fields || {};
      writes.push({ method: "POST", fields });
      return Response.json({ records: [{ id: "recPAYMENTCANON01", fields }] }, { status: 201 });
    }

    if (req.method === "PATCH") {
      writes.push({ method: "PATCH", fields: body.fields || {} });
      return Response.json({ id: existing?.id || "recPAYMENTCANON01", fields: body.fields || {} });
    }

    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  };

  return {
    env: {
      AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg",
      AIRTABLE_API_KEY: "pat-test",
      AIRTABLE_TABLE_PAYMENTS: PAYMENTS_TABLE,
      AIRTABLE_HTTP: { fetch: airtableFetch },
      AT_PAYMENTS__PAYMENT_REF: PAYMENT_REF_FIELD,
      AT_PAYMENTS__PAYMENT_DATE: "fld3yAwxIu2dkw7fO",
      AT_PAYMENTS__AMOUNT: "fldvCSwrUW8OMAooS",
      AT_PAYMENTS__PAYMENT_STATUS: "fldEJ1hmm7KwWuI6q",
      AT_PAYMENTS__PAYMENT_METHOD: "fldsblzIn0wzan3c9",
      AT_PAYMENTS__NOTES: "fldjsZIKoJPawlb2u",
      AT_PAYMENTS__VERIFICATION_STATUS: "fldJ7a0Ube9F0bmRy",
      AT_PAYMENTS__PAYMENT_INTENT_STATUS: "fld04fr3bRJTohO6y",
      AT_PAYMENTS__PACKAGE_CODE: "fldfyHYVrzbGPvMJR",
      AT_PAYMENTS__CREATED_AT: "flduxcPpowBxEZSLu",
    },
    writes,
  };
}

test("recovered email-less renewal is recognized narrowly", () => {
  assert.equal(isEmailLessLineRenewalMoneyTruth(recoveryBody()), true);
  assert.equal(isEmailLessLineRenewalMoneyTruth({ ...recoveryBody(), member_email: "member@example.com" }), false);
  assert.equal(isEmailLessLineRenewalMoneyTruth({ ...recoveryBody(), payment_stage: "deposit" }), false);
});

test("reviewed recovery writes canonical Payment Reference and never formula payment_ref", async () => {
  const h = harness();
  const response = await commitEmailLessLineRenewalMoneyTruth(h.env, recoveryBody());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.authority, "payments-worker");
  assert.equal(result.payment_ref, PAYMENT_REF);
  assert.equal(result.payment_write.mode, "create");
  assert.equal(h.writes.length, 1);

  const fields = h.writes[0].fields;
  assert.equal(fields[PAYMENT_REF_FIELD], PAYMENT_REF);
  assert.equal(fields.fldvCSwrUW8OMAooS, 2500);
  assert.equal(fields.fldEJ1hmm7KwWuI6q, "Paid");
  assert.equal(fields.fldJ7a0Ube9F0bmRy, "verified");
  assert.equal(fields.fld04fr3bRJTohO6y, "Confirmed");
  assert.equal(fields.fldfyHYVrzbGPvMJR, "premium");
  assert.equal(Object.hasOwn(fields, "payment_ref"), false);
  assert.equal(Object.hasOwn(fields, FORMULA_PAYMENT_REF_FIELD), false);
});

test("same canonical payment reference is updated idempotently instead of duplicated", async () => {
  const existing = {
    id: "recEXISTINGPAY001",
    fields: { "Payment Reference": PAYMENT_REF, Amount: 2500, "Payment Status": "Pending" },
  };
  const h = harness({ existing });
  const response = await commitEmailLessLineRenewalMoneyTruth(h.env, recoveryBody());
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.ok, true);
  assert.equal(result.duplicate, true);
  assert.equal(result.idempotent, true);
  assert.equal(result.payment_write.mode, "update");
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].method, "PATCH");
  assert.equal(h.writes[0].fields[PAYMENT_REF_FIELD], PAYMENT_REF);
});

test("reviewed money truth writes the confirmed method and never invents one", async () => {
  for (const [sent, expected] of [["bank_transfer", "Bank Transfer"], ["paypal_card", "Credit Card"], ["promptpay", "PromptPay"], [undefined, undefined]]) {
    const h = harness();
    const body = recoveryBody();
    if (sent === undefined) delete body.payment_method; else body.payment_method = sent;
    const response = await commitEmailLessLineRenewalMoneyTruth(h.env, body);
    assert.equal(response.status, 200);
    const fields = h.writes[0].fields;
    if (expected) assert.equal(fields.fldsblzIn0wzan3c9, expected);
    else assert.equal(Object.hasOwn(fields, "fldsblzIn0wzan3c9"), false);
    assert.equal(fields.fldJ7a0Ube9F0bmRy, "verified");
  }
});

test("verified Web/LIFF membership captions use the stored Telegram delivery and entitlement terms", () => {
  const fields = {
    channel: "web_pay", status: "verified", amount_thb: 1199,
    note: "telegram_delivered=true; telegram_chat_id=-123; telegram_thread_id=20; telegram_message_id=42; payment_product_details=" +
      encodeURIComponent(JSON.stringify({ line_display_name: "LINE A", customer_name: "Per Rename A" })),
  };
  const result = {
    proof_verification: { verified: true },
    membership_write_through: { status: "materialized", action: "signup", package_code: "standard", membership_term: "2_years", promotion: { code: "care_back_private_standard_2026" } },
  };
  const edit = verifiedMembershipTelegramEdit(fields, result);
  assert.equal(edit.message_id, 42);
  assert.match(edit.caption, /ชื่อ: LINE A\nแพ็กเกจ: Standard x 2Y\nโปร: 6 Years Care Back/);
  assert.match(edit.caption, /เงินเข้าแล้ว ✅$/);
  assert.equal(verifiedMembershipTelegramEdit({ ...fields, status: "pending" }, result), null);
  assert.equal(verifiedMembershipTelegramEdit({ ...fields, channel: "line_ofc" }, result), null);
  assert.equal(verifiedMembershipTelegramEdit({ ...fields, note: fields.note.replace("telegram_chat_id=-123; ", "") }, result), null);
});

test("verified membership edits the original slip when Telegram delivers after review", async () => {
  const proofId = "webproof_0123456789abcdef01234567";
  const fields = {
    channel: "web_pay",
    status: "verified",
    payment_ref: PAYMENT_REF,
    amount_thb: 1199,
    note: "schema=mmd_web_payment_proof_v1; payment_product_details=" +
      encodeURIComponent(JSON.stringify({ line_display_name: "LINE A" })),
  };
  const edits = [];
  const env = {
    AIRTABLE_BASE_ID: "appFixture",
    AIRTABLE_API_KEY: "fixture",
    AIRTABLE_HTTP: {
      async fetch(request) {
        assert.equal(request.method, "GET");
        assert.equal(new URL(request.url).searchParams.get("filterByFormula"), `{proof_id}='${proofId}'`);
        return Response.json({ records: [{ id: "recProof", fields }] });
      },
    },
    PAYMENT_SLIP_EVIDENCE: memoryR2(),
    AUTH_SERVICE_PAYMENTS_TO_TELEGRAM: "fixture",
    TELEGRAM_WORKER: {
      async fetch(request) {
        assert.equal(request.method, "PATCH");
        assert.equal(new URL(request.url).pathname, "/telegram/internal/payments/proof-document");
        edits.push(await request.json());
        return Response.json({ ok: true });
      },
    },
  };
  const result = {
    ok: true,
    authority: "payments-worker",
    proof_id: proofId,
    evidence_record_id: "recProof",
    proof_verification: { verified: true },
    membership_write_through: {
      status: "materialized",
      action: "signup",
      package_code: "standard",
      membership_term: "2_years",
      promotion: { code: "care_back_private_standard_2026" },
    },
  };
  const input = { decision: "approved", payment_stage: "membership", proof_id: proofId, payment_ref: PAYMENT_REF };
  const queued = await editVerifiedMembershipTelegramProof(env, Response.json(result), input);
  assert.equal(queued.queued, true);
  assert.equal(edits.length, 0);

  fields.note += "; telegram_delivered=true; telegram_chat_id=-123; telegram_thread_id=20; telegram_message_id=42";
  const drained = await drainVerifiedMembershipTelegramProofs(env, { now: Date.now() + 10 * 60 * 1000 });
  assert.equal(drained.delivered, 1);
  assert.equal(edits.length, 1);
  assert.equal(edits[0].chat_id, "-123");
  assert.equal(edits[0].message_thread_id, 20);
  assert.equal(edits[0].message_id, 42);
  assert.match(edits[0].caption, /ชื่อ: LINE A\nแพ็กเกจ: Standard x 2Y\nโปร: 6 Years Care Back/);
  assert.match(edits[0].caption, /เงินเข้าแล้ว ✅$/);

  const replay = await editVerifiedMembershipTelegramProof(env, Response.json(result), input);
  assert.equal(replay.delivered, true);
  assert.equal(replay.duplicate, true);
  assert.equal(edits.length, 1);
});
