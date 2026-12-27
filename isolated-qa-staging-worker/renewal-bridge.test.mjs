import {withSpend} from '../member-pages-worker/test/fixtures/renewal-spend.mjs';
import test from "node:test";
import assert from "node:assert/strict";
import { handleLiffRenewalCard, isLiffRenewalCardPath, LIFF_RENEWAL_CARD_INTERNALS } from "../member-pages-worker/src/liff-renewal-card.js";

class MemoryKv {
  constructor() { this.map = new Map(); }
  async get(key, type) { const v = this.map.get(key); return v == null ? null : type === "json" ? JSON.parse(v) : v; }
  async put(key, value) { this.map.set(key, String(value)); }
}
async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const UID = "U1234567890abcdef1234567890abcdef";
const OFFER = "https://mmdbkk.com/member/api/liff/renewal/offer";
const BUY = "https://mmdbkk.com/member/api/liff/renewal/purchase";

async function lineFixture({ tier = "Standard", expires, paymentUrl = "https://mmdbkk.com/pay/checkout?t=signed_renew", flag = "true", memberExists = true } = {}) {
  const secret = "test-liff-renewal-card-secret-1234567890";
  const token = "renewal-card-cookie";
  const kv = new MemoryKv();
  const key = "liff:session:" + await hmacHex(secret, "session:" + token);
  kv.map.set(key, JSON.stringify({
    line_user_id: UID, expires_at: Date.now() + 600000, member_exists: memberExists, member_id: "mem_1",
    member_profile: { tier, membership_expires_at: expires },
  }));
  const calls = [];
  const env = {
    LIFF_GATEWAY_STORE: { async upsertSession() {}, async recordDecision() {}, async loadScreen() {}, async resolvePackage() {}, async hasHallAudienceInventory() {}, async ensureRenewalPaymentSession() { return { record_id: "recRenewalMock0001" }; } },
    LIFF_RENEWAL_CARD_ENABLED: flag, LIFF_SESSION_SECRET: secret, LIFF_IDENTITY_KV: kv,
    PAYMENTS_WORKER: { async fetch(request) { if (request.method === "GET") return new Response("", { status: 404 });
      const body = await request.json(); calls.push(body);
      return Response.json({ ok: true, payment_ref: "pay_renew_1", session_id: body.session_id, customer_payment_url: paymentUrl, unified_payment_flow: "v1" });
    } },
  };
  const headers = { origin: "https://mmdbkk.com", cookie: "__Host-mmd_liff_session=" + token, "content-type": "application/json" };
  return { env, calls, kv, key, headers };
}
const future = () => new Date(Date.now() + 120 * 86400000).toISOString();
const post = (fx, body) => handleLiffRenewalCard(new Request(BUY, { method: "POST", headers: fx.headers, body: JSON.stringify(body) }), fx.env);
import {handleUnifiedSlipEvidence,stablePaymentRef,handleUnifiedPaymentIntent} from '../payments-worker/unified-payment-proof.js';
import {handleConfirmationDetails} from '../payments-worker/confirmation-details.js';
import {memoryR2} from '../shared/test/payment-memory-r2.mjs';
async function fixture(tier) {
  const amount=tier==='standard'?1000:2500;
  const fx=await lineFixture({tier,expires:future()});
  withSpend(fx.env,{member_id:'mem_1',eligible_service_spend_365d_thb:tier==='standard'?10000:20000});
  const offer=await (await handleLiffRenewalCard(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
  assert.equal(offer.amount_thb,amount);
  assert.equal(offer.entitlement_granted,false);
  let sessionId, paymentRef;
  fx.env.PAYMENTS_WORKER.fetch=async req=>{if(req.method==="GET")return new Response("",{status:404});
    const input=await req.clone().json();
    assert.equal(input.amount,amount);
    assert.equal(input.package_code,tier);
    sessionId=input.session_id;
    paymentRef=await stablePaymentRef(sessionId,"membership");
    return handleUnifiedPaymentIntent(req,paymentEnv,async request=>{
      const body=await request.json();
      assert.equal(body.payment_ref,paymentRef);
      return Response.json({ok:true,payment_ref:paymentRef,session_id:sessionId});
    });
  };
  const paymentEnv={PAYMENT_CONFIRMATION_SIGNING_SECRET:'test-only',PAY_SESSIONS_KV:{async put(key,value){kv.set(key,value)},async get(key){return kv.get(key)}}};
  const kv=new Map();
  const handoff=await (await post(fx,{package_code:tier})).json();
  assert.equal(handoff.ok,true);
  assert.equal(handoff.entitlement_granted,false);
  const again=await (await post(fx,{package_code:tier})).json();
  assert.equal(again.payment_ref,handoff.payment_ref);
  assert.equal(again.session_id,handoff.session_id);

  const bucket = memoryR2();

  const records = {
    Proofs: [],
    Payments: [{ id: "recPayment", fields: {
      payment_ref: paymentRef, "Payment Reference": paymentRef, session_id: sessionId, payment_stage: "membership", package_code:tier, "Package Code":tier, amount_thb: amount, Client: ["recClient"],
      fldOO6SY49iDw8VBZ: paymentRef, fld2wdhBvc8xrV6y5: sessionId, fldrr9g8ZZjqAbdKQ: "membership", fldvCSwrUW8OMAooS: amount, fldEJ1hmm7KwWuI6q: "pending",
    } }],
    Sessions: [{ id: "recSession", fields: {
      session_id: sessionId, Client: ["recClient"], client_name: "Test Customer", model_name: "Test Model",
      fldLTq2kZbyRv22IA: sessionId, fldojgjSQLaO0uQLX: paymentRef, fldhwC79ndbnEXSZz: amount, fldvJowquu8RrsOMc: amount, fldTY5lE6m0kQf72n: "pending",
    } }],
  };
  const calls = { downstream: 0, proofCreates: 0, telegramDocuments: 0, telegramMessages: 0, telegramPayloads: [] };
  let telegramHealthy = true;
  const airtable = async (request) => {
    const url = new URL(request.url);
    assert.equal(url.hostname, "api.airtable.com");
    const [, , table, recordId] = decodeURIComponent(url.pathname).split("/").filter(Boolean);
    const rows = records[table];
    assert.ok(rows, `unexpected table ${table}`);
    if (request.method === "GET") {
      if (recordId) return Response.json(rows.find((r) => r.id === recordId) || {}, { status: rows.some((r) => r.id === recordId) ? 200 : 404 });
      const formula = url.searchParams.get("filterByFormula") || "";
      if (formula.startsWith("OR(FIND(")) {
        const values = [...formula.matchAll(/FIND\('([^']+)'/g)].map(match => match[1]);
        const refs = [...formula.matchAll(/\{payment_ref\}='([^']+)'/g)].map(match => match[1]);
        return Response.json({ records: rows.filter(row => values.some(value => String(row.fields.note || "").includes(value)) || refs.includes(row.fields.payment_ref)) });
      }
      const clauses = [...formula.matchAll(/\{([^}]+)\}='([^']*)'/g)];
      assert.ok(clauses.length, "expected exact filter");
      return Response.json({ records: rows.filter((r) => clauses.every(([, field, value]) => r.fields[field] === value)) });
    }
    const body = await request.json();
    if (request.method === "POST") {
      assert.equal(table, "Proofs", "intake never writes money truth");
      const row = { id: `recProof${++calls.proofCreates}`, fields: body.fields || body.records[0].fields };
      rows.push(row);
      return Response.json(body.records ? { records: [row] } : row);
    }
    assert.equal(request.method, "PATCH");
    assert.equal(table, "Proofs");
    const row = rows.find((r) => r.id === recordId);
    Object.assign(row.fields, body.fields);
    return Response.json(row);
  };
  const env = {
    AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test",
    AIRTABLE_TABLE_PAYMENTS: "Payments", AIRTABLE_TABLE_PAYMENT_PROOFS: "Proofs", AIRTABLE_TABLE_SESSIONS: "Sessions",
    AIRTABLE_HTTP: { fetch: airtable },
    LINE_SLIP_EVIDENCE: bucket, PAYMENT_SLIP_EVIDENCE: bucket,
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-only", ALLOWED_ORIGINS: "https://www.mmdbkk.com",
    PAY_SESSIONS_KV: { async put(key, value) { kv.set(key, value); }, async get(key) { return kv.get(key); } },
    AUTH_SERVICE_PAYMENTS_TO_TELEGRAM: "test", AUTH_SERVICE_LINE_TO_TELEGRAM: "test", TELEGRAM_OPS_CHAT_ID: "fixture-chat", TG_THREAD_PAYMENTS_MEMBERSHIP:"22", TG_THREAD_MEMBERSHIP:"22",
    TELEGRAM_WORKER: { async fetch(request) {
      if (request.url.endsWith("/proof-document")) {
        calls.telegramDocuments++;
        const form = await request.formData();
        assert.equal(form.get("message_thread_id"), "22");
        assert.match(String(form.get("caption") || ""), /สถานะ:/);
        assert.match(String(form.get("caption") || ""), /ยังไม่ยืนยันเงินเข้า/);
        assert.match(String(form.get("caption") || ""), /บัดเจ็ตรวม:/);
        assert.ok((await form.get("document").arrayBuffer()).byteLength);
      } else {
        calls.telegramMessages++;
        calls.telegramPayloads.push(await request.clone().json().catch(() => ({})));
      }
      return Response.json({ ok: telegramHealthy, message_id: telegramHealthy ? 42 : null }, { status: telegramHealthy ? 200 : 503 });
    } },
  };
  const checkout=new URL(handoff.customer_payment_url);assert.equal(checkout.pathname,'/pay/checkout');
  assert.deepEqual([...checkout.searchParams.keys()],['t']);const token=checkout.searchParams.get('t');assert.ok(token);
  return {
    env, records, calls, bucket, paymentRef, token, airtable,
    telegramHealthy(value) { telegramHealthy = value; },
    async web(content = "synthetic proof, no customer data") {
      const form = new FormData();
      for (const [name, value] of Object.entries({ payment_ref: paymentRef, session_id: sessionId, payment_stage: "membership", source_page: "public_pay", t: token })) form.append(name, value);
      form.append("file", new File([content], "proof.png", { type: "image/png" }));
      const response = await handleUnifiedSlipEvidence(new Request("https://sigil.mmdbkk.com/v1/pay/slip/evidence", { method: "POST", headers: { origin: "https://www.mmdbkk.com" }, body: form }), env, async () => {
        calls.downstream++;
        return Response.json({ ok: true, evidence_only: true });
      });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      assert.equal(response.headers.get("access-control-allow-origin"), "https://www.mmdbkk.com");
      return body;
    },
    async details() {
      const response = await handleConfirmationDetails(new Request("https://sigil.mmdbkk.com/v1/confirm/details", {
        method: "POST", headers: { "content-type": "application/json", origin: "https://www.mmdbkk.com" }, body: JSON.stringify({ t: token, expected_role: "customer" }),
      }), env);
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

for(const tier of ['standard','premium'])test(`LINE offer to checkout ${tier}: signed checkout proof enters pending and is readable again without changing money/member truth`,async()=>{
 const h=await fixture(tier);const original=globalThis.fetch;
 globalThis.fetch=async(input,init)=>h.airtable(input instanceof Request?input:new Request(input,init));
 const moneyBefore=structuredClone(h.records.Payments),sessionsBefore=structuredClone(h.records.Sessions);
 const image=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/yQAAAAASUVORK5CYII=','base64'));
 try{
  const result=await h.web(image);
  assert.equal(result.evidence_submitted,true);assert.equal(result.payment_status,'pending');
  assert.equal(result.verification_status,'pending_verification');
  assert.equal(h.records.Proofs.length,1);const proof=h.records.Proofs[0];
  assert.equal(proof.fields.status,'pending');assert.equal(proof.fields.amount_thb,tier==='standard'?1000:2500);
  assert.equal(proof.fields.payment_ref,h.paymentRef);assert.deepEqual(proof.fields.payment,['recPayment']);
  const imageKeys=[...h.bucket.objects.keys()].filter(k=>k.startsWith('web-payment-proofs/')&&k.endsWith('.png'));
  assert.equal(imageKeys.length,1);const stored=await h.bucket.get(imageKeys[0]);
  assert.deepEqual(new Uint8Array(await stored.arrayBuffer()),image);
  const reopened=await h.details();assert.equal(reopened.payment.proof_received,true);assert.equal(reopened.payment.verified,false);
  const retry=await h.web(image);assert.equal(retry.duplicate,true);assert.equal(h.calls.proofCreates,1);
  assert.deepEqual(h.records.Payments,moneyBefore);assert.deepEqual(h.records.Sessions,sessionsBefore);
 }finally{globalThis.fetch=original;}
});
