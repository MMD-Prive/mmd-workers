import { withSpend } from "./fixtures/renewal-spend.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {directRenewal} from '../src/direct-renewal.js';
import {handleStart} from '../src/liff-identity-foundation.js';
import {resolveMemberEntitlements} from '../../auth-worker/src/member-entitlement-resolver.js';
import {runInNewContext} from 'node:vm';

class MemoryKv {
  constructor() { this.map = new Map(); }
  async get(key, type) { const v = this.map.get(key); return v == null ? null : type === "json" ? JSON.parse(v) : v; }
  async delete(key) { this.map.delete(key); }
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
    member_profile: { tier, membership_status:"active", membership_expires_at: expires },
  }));
  const calls = [];
  const profile = {member_id:'mem_1',tier,membership_status:'active',membership_expires_at:expires};
  const capability = 'private_'+tier.toLowerCase();
  const truth = {member_exists:memberExists,member_id:'mem_1',profile,
    entitlement_snapshot:{schema_version:'my_mmd_entitlement_resolver_v1',source_status:'verified',
      fail_closed:true,member_blocked:false,fast_trust:null,
      entitlements:[{capability,lifecycle:'active',expire_at:expires,package_code:tier.toLowerCase()}]}};
  const reads = [];
  const env = {
    MEMBER_STATUS_RESOLVER_SECRET:secret,
    MEMBER_STATUS_RESOLVER:{async fetch(request){
      reads.push([request.method,request.url,await request.json()]);
      return Response.json({ok:true,data:truth});
    }},
    LIFF_GATEWAY_STORE: { async upsertSession() {}, async recordDecision() {}, async loadScreen() {}, async resolvePackage() {}, async hasHallAudienceInventory() {}, async ensureRenewalPaymentSession() { return { record_id: "recRenewalMock0001" }; } },
    LIFF_DIRECT_RENEWAL_ENABLED:"true",LINE_LIFF_ID:"2010862595-yT4DCEMc",LIFF_RENEWAL_CARD_ENABLED: flag, LIFF_SESSION_SECRET: secret, LIFF_IDENTITY_KV: kv,
    PAYMENTS_WORKER: { async fetch(request) { if (request.method === "GET") return new Response("", { status: 404 }); // no scheduled promotions

      const body = await request.json(); calls.push(body);
      return Response.json({ ok: true, payment_ref: await stablePaymentRef(body.session_id,"membership"), session_id: body.session_id, customer_payment_url: paymentUrl, unified_payment_flow: "v1" });
    } },
  };
  const headers = { "X-MMD-Renewal-View":"direct-v1",origin: "https://mmdbkk.com", cookie: "__Host-mmd_liff_session=" + token, "content-type": "application/json" };
  return { env: withSpend(env, { member_id: "mem_1" }), calls, kv, key, headers, truth, reads };
}
const future = () => new Date(Date.now() + 120 * 86400000).toISOString();
const post = (fx, body) => directRenewal(new Request(BUY, { method: "POST", headers: fx.headers, body: JSON.stringify(body) }), fx.env);
import {handleUnifiedSlipEvidence,stablePaymentRef,handleUnifiedPaymentIntent} from '../../payments-worker/unified-payment-proof.js';
import {handleConfirmationDetails} from '../../payments-worker/confirmation-details.js';
import {memoryR2} from '../../shared/test/payment-memory-r2.mjs';
async function fixture(tier) {
  const amount=tier==='standard'?1000:2500;
  const fx=await lineFixture({tier,expires:future()});
  const offer=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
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
  const page=await directRenewal(new Request(ENTRY),fx.env);
  const html=await page.text();
  assert.doesNotMatch(html,/QA_STANDARD_READER|ส่งสลิปตัวอย่าง|SIMULATION|2012247942/);
  const script=html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1];
  const nodes={}, nav=[], writes=[];
  let handoff;
  const context={
    window:{addEventListener(){}}, document:{getElementById:id=>nodes[id]??={}},
    location:{assign:url=>nav.push(url)},URL,AbortSignal,
    liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'fixture'},
    fetch:async(path,opts)=>{
      const url=new URL(path,ENTRY);
      if(url.pathname==='/member/api/liff/start'){
        assert.deepEqual(JSON.parse(opts.body),{id_token:'fixture',liff_intent:'renew'});
        return Response.json({ok:true,data:{member_resolved:true,identity_state:'existing_member'}});
      }
      const r=new Request(url,{...opts,headers:{origin:'https://mmdbkk.com',cookie:fx.headers.cookie,...opts.headers}});
      const response=await directRenewal(r,fx.env);
      if(path.endsWith('/purchase')){
        writes.push(JSON.parse(opts.body));
        handoff=await response.clone().json();
      }
      return response;
    }
  };
  await runInNewContext(script,context);
  assert.equal(nodes.pay.hidden,false);
  assert.equal(nodes.price.textContent,amount.toLocaleString('th-TH')+' บาท');
  assert.equal(writes.length,0);
  await Promise.all([nodes.pay.onclick(),nodes.pay.onclick()]);
  assert.deepEqual(writes,[{package_code:tier}]);
  assert.deepEqual(nav,[handoff.customer_payment_url]);
  fx.headers['X-MMD-Renewal-Quote']=offer.quote_key;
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

for(const tier of ['standard','premium'])test(`Direct LIFF click to checkout ${tier}: signed checkout proof enters pending and is readable again without changing money/member truth`,async()=>{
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

const ENTRY='https://mmdbkk.com/member/liff?intent=renew&view=package';
test('Direct entry is opt-in, isolated from public, status, QA and demo',async()=>{
  const {env}=await lineFixture();
  assert.equal(await directRenewal(new Request(ENTRY),{...env,LIFF_DIRECT_RENEWAL_ENABLED:'false'}),null);
  for(const url of [ENTRY+'&world=public',ENTRY.replace('renew','status'),ENTRY.replace('mmdbkk.com','qa.invalid'),ENTRY+'&t=signed'])
    assert.equal(await directRenewal(new Request(url),env),null);
  const nested=new Request('https://mmdbkk.com/member/liff?liff.state='+encodeURIComponent('/?intent=renew&view=package&world=private'));
  assert.equal((await directRenewal(nested,env)).status,200);
});
test('Quote changes and missing or forged keys stop before gateway writes',async()=>{
  for(const change of ['member_id','line_user_id','expiry','tier','missing','tampered']){
    const fx=await lineFixture({expires:future()});
    let writes=0;
    fx.env.LIFF_GATEWAY_STORE.ensureRenewalPaymentSession=async()=>{writes++};
    const offer=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
    assert.ok(offer.quote_key);
    fx.headers['X-MMD-Renewal-Quote']=change==='missing'?'':offer.quote_key+(change==='tampered'?'x':'');
    const row=JSON.parse(fx.kv.map.get(fx.key));
    if(change==='expiry')row.member_profile.membership_expires_at='2033-05-01T00:00:00Z';
    if(change==='tier')row.member_profile.tier='Premium';
    if(change==='member_id')row.member_id='mem_2';
    if(change==='line_user_id')row.line_user_id='U'+'b'.repeat(32);
    fx.kv.map.set(fx.key,JSON.stringify(row));
    assert.equal((await post(fx,{package_code:'standard'})).status,409,change);
    assert.equal(writes,0);assert.equal(fx.calls.length,0);
  }
});

test('No quote or purchase for missing or read-only identity, unknown expiry or unsupported tier',async()=>{
  for(const patch of [{member_exists:false},{member_id:null},{read_grace_only:true},{member_profile:{tier:'Standard'}},{member_profile:{tier:'VIP'}},{member_profile:{tier:'Premium',membership_status:'blocked',membership_expires_at:future()}}]){
    const fx=await lineFixture({expires:future()});
    fx.kv.map.set(fx.key,JSON.stringify({...JSON.parse(fx.kv.map.get(fx.key)),...patch}));
    const q=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
    assert.equal(q.quote_key,undefined);
    assert.notEqual(q.payment_available,true);
    assert.equal((await post(fx,{package_code:'standard'})).ok,false);
    assert.equal(fx.calls.length,0);
  }
});
test('Blocked redirect and altered browser amount never result in navigation',async()=>{
  const fx=await lineFixture({expires:future(),paymentUrl:'https://example.invalid/pay/checkout?t=fixture'});
  const q=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
  fx.headers['X-MMD-Renewal-Quote']=q.quote_key;
  assert.equal((await post(fx,{package_code:'standard',amount:1})).ok,false);
  assert.equal(fx.calls.length,0);
  const res=await post(fx,{package_code:'standard'});
  assert.equal(res.ok,false);
  assert.equal((await res.json()).customer_payment_url,undefined);
});

import {finalCallStatus} from '../src/renewal-final-call.js';
import {readCareBackRenewalStatus} from '../src/care-back-renewal-status.js';
const cutoff=Date.parse('2027-01-01T00:00:00+07:00');
function finalCallEvidence(ref='fixture'){
  const memberId='mem_1';
  return {memberId,onePlusOne:{signupDate:'2026-09-29',grantState:'absent'},
    premium90:{memberId,memberState:'premium',historyComplete:true,grantState:'absent',
    evidence:[{memberId,paymentRef:ref,action:'renewal',tier:'premium',authoritative:true,disposition:'confirmed',
      provenPaidLowerBoundAt:'2026-11-27T00:00:00+07:00',earliestProvenConfirmedAt:'2026-12-31T23:59:59.999+07:00'}],
    entitlement:{id:'term',memberId,tier:'premium',uniqueCurrentTerm:true,revision:'b'.repeat(64),expireAt:'2028-12-01T12:00:00Z'}}};
}
test('Final Call separates 1+1 checks from payment, respects Bangkok cutoff and previous grants',()=>{
  const row=finalCallEvidence();
  const read=()=>finalCallStatus(row,'mem_1',cutoff-1,'fixture');
  assert.deepEqual(read(),{onePlusOne:'check',premium90:'eligible'});
  assert.equal(finalCallStatus(row,'mem_1',Date.parse('2026-12-14T00:00:00+07:00'),'fixture').onePlusOne,'check');
  assert.equal(finalCallStatus(row,'mem_1',cutoff,'fixture').onePlusOne,'closed');
  row.onePlusOne.signupDate='2026-09-30';assert.equal(read().onePlusOne,'outside');
  row.onePlusOne.signupDate='2026-02-30';assert.equal(read().onePlusOne,'review');
  row.onePlusOne.grantState='applied';row.premium90.grantState='applied';
  assert.deepEqual(read(),{onePlusOne:'applied',premium90:'applied'});
});
test('No cross-account, cross-reference, unconfirmed, duplicate, late or stale Premium proof',()=>{
  for(const patch of [{memberId:'other'},{paymentRef:'other'},{action:'signup'},{authoritative:false},{disposition:'unverified'},
    {earliestProvenConfirmedAt:'2027-01-01T00:00:00+07:00'},{provenPaidLowerBoundAt:'2026-11-26T23:59:59+07:00'}]){
    const row=finalCallEvidence();Object.assign(row.premium90.evidence[0],patch);
    assert.equal(finalCallStatus(row,'mem_1',cutoff+100,'fixture').premium90,'review');
  }
  const row=finalCallEvidence();row.premium90.evidence.push(row.premium90.evidence[0]);
  assert.equal(finalCallStatus(row,'mem_1',cutoff,'fixture').premium90,'review');
  assert.deepEqual(finalCallStatus(row,'other',cutoff,'fixture'),{onePlusOne:'review',premium90:'review'});
});
test('Real membership stage requires canonical Premium renewal session, matching stable ref and proof',async()=>{
  const sessionId='liffrenew_premium_'+'a'.repeat(24);
  const paymentRef=await stablePaymentRef(sessionId,'membership');
  const service={fetch:async()=>Response.json(finalCallEvidence(paymentRef))};
  const read=patch=>readCareBackRenewalStatus(service,{memberId:'mem_1',paymentSnapshot:{sessionId,paymentRef,paymentStage:'membership',packageCode:'premium',...patch}});
  assert.equal((await read({})).premium90,'eligible');
  for(const patch of [{paymentRef:'other'},{sessionId:'signup'},{packageCode:'standard'},{sessionId:'liffrenew_premium_'+'b'.repeat(24)}])
    assert.equal((await read(patch)).premium90,'review');
});
test('Owner review is opt-in, account-bound, read only and does not reroute ordinary members',async()=>{
  const fx=await lineFixture({tier:'Premium',expires:future()});
  const {env,headers}=fx;
  env.LIFF_DIRECT_RENEWAL_ENABLED='false';
  const entry=ENTRY+'&pilot=final-call',path=OFFER.replace('offer','owner-review');
  const review=()=>directRenewal(new Request(path,{headers}),env);
  assert.equal((await review()).status,403);
  env.LIFF_RENEWAL_OWNER_PREVIEW='true';
  for(const pair of ['mem_2:'+UID,'mem_1:U'+'b'.repeat(32),'']){
    env.LIFF_RENEWAL_OWNER_PAIR=pair;assert.equal((await review()).status,403);
  }
  env.LIFF_RENEWAL_OWNER_PAIR='mem_1:'+UID;
  assert.equal(await directRenewal(new Request(ENTRY),env),null);
  const page=await (await directRenewal(new Request(entry),env)).text();
  assert.match(page,/31 ธ.ค. 2569/);assert.match(page,/id="one"/);assert.match(page,/X'MAS 23–31 ธ.ค. 2569/);
  assert.equal((await directRenewal(new Request(path,{method:'POST',headers}),env)).status,403);
  const data=await (await review()).json();
  assert.equal(data.payment_available,false);assert.equal(data.care.premium90,'review');
  assert.equal(data.amount_thb,2500);assert.equal(data.quote_key,undefined);
  env.MY_STATUS_CARE_BACK_EVIDENCE={fetch:async()=>Response.json(finalCallEvidence())};
  const value=await (await review()).json();
  assert.equal(value.care.premium90,'review');
  assert.doesNotMatch(JSON.stringify(value),/mem_1|fixture|payment_ref|customer_payment_url/);
  assert.equal(fx.calls.length,0);
});
test('Owner UI inside LIFF opens only start and owner review, never purchase even when both flags set',async()=>{
  const {env,headers}=await lineFixture({tier:'Premium',expires:future()});
  env.LIFF_RENEWAL_OWNER_PREVIEW='true';
  env.LIFF_RENEWAL_OWNER_PAIR='mem_1:'+UID;
  assert.equal(await directRenewal(new Request(ENTRY),env),null);
  const req=new Request('https://mmdbkk.com/member/liff?liff.state='+encodeURIComponent('/?intent=renew&view=package&pilot=final-call'));
  const html=await (await directRenewal(req,env)).text();
  const nodes={},seen=[];
  await runInNewContext(html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1],{
    window:{addEventListener(){}},document:{getElementById:id=>nodes[id]??={hidden:true}},
    liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'fixture'},AbortSignal,
    fetch:async path=>{
      seen.push(path);
      if(path.endsWith('/start'))return Response.json({ok:true,data:{member_resolved:true,identity_state:'existing_member'}});
      return directRenewal(new Request(new URL(path,ENTRY),{headers}),env);
    }
  });
  assert.deepEqual(seen,['/member/api/liff/start','/member/api/liff/renewal/owner-review']);
  assert.equal(nodes.ninety.textContent,'รอตรวจ');assert.equal(nodes.quote.hidden,false);
  assert.equal(nodes.pay.hidden,true);assert.equal(nodes.pay.onclick,undefined);
});

test('A changed canonical expiry stops a purchase even if LINE session data has not changed',async()=>{
  const fx=await lineFixture({expires:future()});
  const quote=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
  assert.ok(quote.quote_key);
  fx.headers['X-MMD-Renewal-Quote']=quote.quote_key;
  const before=fx.kv.map.get(fx.key);
  fx.truth.profile.membership_expires_at='2034-03-01';
  fx.truth.entitlement_snapshot.entitlements[0].expire_at='2034-03-01T00:00:00Z';
  let writes=0;
  fx.env.LIFF_GATEWAY_STORE.ensureRenewalPaymentSession=async()=>{writes++};
  const response=await post(fx,{package_code:'standard'});
  assert.equal(response.status,409);
  assert.equal(writes,0);
  assert.equal(fx.calls.length,0);
  assert.equal(fx.kv.map.get(fx.key),before);
  assert.deepEqual(fx.reads,Array(2).fill(['POST','https://mmd-auth-worker.internal/__internal/member-profile/read',
    {line_user_id:UID,purpose:'liff_member_profile_read'}]));
});

test('Unresolved, protected or inconsistent live member data never produces a direct quote',async()=>{
  for(const change of ['blocked','wrong-id','nested-id','changed-tier','unavailable','fast-trust','vip',
    'missing-term','later-term','resolver-down','no-binding','duplicate-term','revoked','checking','package-mismatch']){
    const fx=await lineFixture({tier:'Premium',expires:future()});
    const {profile,entitlement_snapshot:snapshot}=fx.truth;
    if(change==='blocked')snapshot.member_blocked=true;
    if(change==='wrong-id')fx.truth.member_id='mem_2';
    if(change==='nested-id')profile.customer_360={member:{...profile,member_id:'mem_2'}};
    if(change==='changed-tier')profile.tier='Standard';
    if(change==='unavailable')snapshot.source_status='unavailable';
    if(change==='fast-trust')snapshot.fast_trust={active:true};
    if(change==='vip')snapshot.entitlements.push({capability:'vip',lifecycle:'active'});
    if(change==='missing-term')snapshot.entitlements=[];
    if(change==='later-term')snapshot.entitlements.push({...snapshot.entitlements[0],lifecycle:'pending',expire_at:'2035-01-01T00:00:00Z'});
    if(change==='resolver-down')fx.env.MEMBER_STATUS_RESOLVER.fetch=async()=>{throw Error('offline')};
    if(change==='no-binding')delete fx.env.MEMBER_STATUS_RESOLVER;
    if(change==='duplicate-term')snapshot.entitlements.push({...snapshot.entitlements[0]});
    if(change==='package-mismatch')snapshot.entitlements[0].package_code='standard';
    if(change==='revoked')snapshot.entitlements[0].lifecycle='revoked';
    if(change==='checking')profile.membership_status='checking';
    const result=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
    assert.equal(result.quote_key,undefined,change);
    assert.notEqual(result.payment_available,true,change);
    assert.equal(fx.calls.length,0);
    assert.doesNotMatch(JSON.stringify(result),/mem_1|mem_2|offline|customer_payment_url/);
  }
});

test('A direct checkout must not fall through to the old payment handler after rollback',async()=>{
  const fx=await lineFixture({expires:future()});
  fx.env.LIFF_DIRECT_RENEWAL_ENABLED='false';
  assert.equal((await post(fx,{package_code:'standard'}))?.status,409);
  assert.equal(fx.calls.length,0);
  delete fx.headers['X-MMD-Renewal-View'];
  assert.equal(await post(fx,{package_code:'standard'}),null);
});

test('A mismatched payment reference cannot be saved or used as a checkout link',async()=>{
  const fx=await lineFixture({expires:future()});
  const quote=await (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
  fx.headers['X-MMD-Renewal-Quote']=quote.quote_key;
  const before=fx.kv.map.get(fx.key);
  fx.env.PAYMENTS_WORKER.fetch=async request=>request.method==="GET"?new Response("",{status:404}):Response.json({ok:true,unified_payment_flow:'v1',
    session_id:(await request.json()).session_id,payment_ref:'pay_'+'9'.repeat(24),
    customer_payment_url:'https://mmdbkk.com/pay/checkout?t=fixture'});
  const response=await post(fx,{package_code:'standard'});
  assert.equal(response.status,502);
  assert.equal((await response.json()).customer_payment_url,undefined);
  assert.equal(fx.kv.map.get(fx.key),before);
});

for(const tier of ['Standard','Premium'])test(tier+' LINE start, fresh offer and purchase preserve Bangkok expiry and reject intra-day drift',async()=>{
  const fx=await lineFixture({tier,expires:'2031-01-15'});
  const code=tier.toLowerCase();
  fx.env.LINE_LOGIN_CHANNEL_ID='fixture-channel';
  fx.env.LINE_ID_TOKEN_VERIFIER={fetch:async()=>Response.json({sub:UID,aud:'fixture-channel',exp:Date.now()/1000+300})};
  fx.env.LIFF_GATEWAY_STORE.upsertSession=async()=>({record_id:'recGatewayFixture'});
  fx.truth.profile.customer_360={member:{...fx.truth.profile}};
  const exact='2031-01-14T18:15:00.000Z';
  const term=expire_at=>({...resolveMemberEntitlements([{fields:{
    capability:'private_'+code,package_code:code,access_status:'active',expire_at
  }}]),source_status:'verified'});
  fx.truth.entitlement_snapshot=term(exact);
  const start=await handleStart(new Request('https://mmdbkk.com/member/api/liff/start',{
    method:'POST',headers:{origin:'https://mmdbkk.com','content-type':'application/json'},
    body:JSON.stringify({id_token:'test-only',liff_intent:'renew'})
  }),fx.env);
  assert.equal(start.status,200);
  const data=(await start.json()).data;
  assert.equal(data.member_resolved,true);
  assert.equal(data.identity_state,'existing_member');
  fx.headers.cookie=start.headers.get('set-cookie').split(';')[0];
  const offer=async()=> (await directRenewal(new Request(OFFER,{headers:fx.headers}),fx.env)).json();
  const quote=await offer();
  assert.equal(quote.current_expires_at,exact);
  assert.equal(quote.renewal_starts_at,exact);
  assert.equal(quote.payment_available,true);
  fx.headers['X-MMD-Renewal-Quote']=quote.quote_key;
  fx.truth.entitlement_snapshot=term('2031-01-14T18:45:00.000Z');
  assert.equal((await post(fx,{package_code:code})).status,409);
  assert.equal(fx.calls.length,0);
  fx.headers['X-MMD-Renewal-Quote']=(await offer()).quote_key;
  const purchase=await (await post(fx,{package_code:code})).json();
  assert.equal(purchase.ok,true);
  assert.equal(purchase.entitlement_granted,false);
  assert.equal(purchase.official_verification_required,true);
  assert.equal(fx.calls.length,1);
  assert.equal(fx.calls[0].amount,code==='standard'?1000:2500);
  assert.equal(fx.reads.length,5);
});

test('signed renewal session shows the matched +90 expiry and an unrelated session cannot read it',async()=>{
  const fx=await lineFixture({tier:'Premium',expires:future()});
  const {env,headers,kv,key}=fx;
  env.LIFF_RENEWAL_OWNER_PREVIEW='true';
  env.LIFF_RENEWAL_OWNER_PAIR='mem_1:'+UID;
  const sessionId='liffrenew_premium_'+'b'.repeat(24);
  const paymentRef=await stablePaymentRef(sessionId,'membership');
  const session=await kv.get(key,'json');
  Object.assign(session,{payment_ref:paymentRef,payment_intent_session_id:sessionId,
    payment_stage:'membership',payment_package_code:'premium'});
  await kv.put(key,JSON.stringify(session));
  const before='2029-06-30T13:00:00.000Z',after='2029-09-28T13:00:00.000Z';
  const evidence=finalCallEvidence(paymentRef);
  evidence.onePlusOne.grantState='applied';
  evidence.premium90.evidence[0].earliestProvenConfirmedAt='2026-11-27T01:00:00+07:00';
  Object.assign(evidence.premium90.entitlement,{paymentRef,expireAt:after,revision:'2'});
  Object.assign(evidence.premium90,{grantState:'applied',receipt:{
    memberId:'mem_1',paymentRef,entitlementId:'term',before,after,revision:'2',
    campaign:'care_back_phase2_premium_90_2026',
  }});
  env.MY_STATUS_CARE_BACK_EVIDENCE={fetch:async()=>Response.json(evidence)};
  const {handleMemberPaymentsBff}=await import('../src/member-payments-bff.js');
  const status=(h=headers)=>handleMemberPaymentsBff(
    new Request('https://mmdbkk.com/v1/member/payments/care-back-renewal',{headers:h}),env);
  assert.equal((await status({...headers,cookie:''})).status,401);
  assert.deepEqual(await (await status()).json(),
    {ok:true,paymentStatus:'confirmed',premium90:'applied',membershipExpiresAt:after});
  const html=await (await directRenewal(new Request(ENTRY+'&pilot=final-call'),env)).text();
  const nodes={};
  await runInNewContext(html.match(/<script nonce="[^"]+">([\s\S]+?)<\/script>/)[1],{
    window:{addEventListener(){}}, document:{getElementById:id=>nodes[id]??={hidden:true}},
    liff:{init:async()=>{},isLoggedIn:()=>true,getIDToken:()=>'fixture'},AbortSignal,
    fetch:async path=>path.endsWith('/start')
      ? Response.json({ok:true,data:{member_resolved:true,identity_state:'existing_member'}})
      : directRenewal(new Request(new URL(path,ENTRY),{headers}),env)
  });
  assert.equal(nodes.one.textContent,'ได้รับแล้ว');
  const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(after));
  assert.equal(nodes.ninety.textContent,'ได้รับแล้ว · หมดอายุใหม่ '+date);
  assert.equal(nodes.pay.hidden,true);
  assert.equal(fx.calls.length,0);
  await kv.put(key,JSON.stringify({...session,member_id:'other'}));
  assert.deepEqual(await (await status()).json(),{ok:true,paymentStatus:'unavailable',premium90:'review'});
  assert.equal((await directRenewal(new Request(OFFER.replace('offer','owner-review'),{headers}),env)).status,403);
});
