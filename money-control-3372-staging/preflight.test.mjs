import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import adapter from "./.build/adapter.mjs";
import fixtures from "./.build/fixtures.mjs";
import { cases, FIXTURE_BASE } from "./fixtures.mjs";
import { ORIGIN } from "./origin.mjs";

const sha = "a2d8ddef36c21f1520d5c64d6f082edc244450a3";
const page = "/internal/admin/payments";
const queue = "/v1/admin/payments/review-queue";
const env = {
  ADMIN_LOGIN_CREDENTIAL: "local-fixture-owner-code",
  ADMIN_SESSION_SECRET: "local-fixture-only-session-secret-3372",
  AIRTABLE_HTTP: { fetch: request => fixtures.fetch(request) },
};
let cookie;
let unexpectedNetworkCalls = 0;
after(() => assert.equal(unexpectedNetworkCalls, 0));
function send(path, options = {}, bindings = env) {
  const headers = new Headers(options.headers);
  if (cookie && !headers.has("Cookie")) headers.set("Cookie", cookie);
  return adapter.fetch(new Request(ORIGIN + path, {...options, headers}), bindings);
}
before(async () => {
  globalThis.fetch = async () => {
    unexpectedNetworkCalls++;
    throw Error("unexpected network access");
  };
  const response = await send("/internal/admin/login/session", {
    method:"POST", headers:{Origin:ORIGIN},
    body:new URLSearchParams({action:"owner_login", next:page, credential:env.ADMIN_LOGIN_CREDENTIAL}),
  });
  assert.equal(response.status, 303);
  assert.equal(new URL(response.headers.get("Location"), ORIGIN).pathname, page);
  cookie = response.headers.get("Set-Cookie")?.split(";")[0];
  assert.match(cookie || "", /^mmd_admin_gate_v1=/);
});

for (const row of cases) {
  test(row.channel + " · " + row.state, async () => {
    const focus = "?proof_id=" + row.id;
    const html = await send(page + focus);
    assert.equal(html.status, 200);
    assert.equal(html.headers.get("X-MMD-Staging-Source"), sha);
    const source=await html.text();
    assert.match(source, /Money Control · Staging fixture/);
    assert.match(source, /data-sigil-internal-theme="night-2027"/);
    assert.match(source, /#qa-panel #qa-start/);
    const response = await send(queue + focus + "&include_context=1");
    assert.equal(response.status, 200);
    const { items } = await response.json();
    assert.equal(items.length, 1);
    const [item] = items;
    assert.equal(item.proof_id, row.id);
    assert.equal(item.customer_display_state, row.state);
    assert.equal(item.verified_customer_display, row.name);
    assert.equal(item.verified_membership_status, row.status);
    assert.equal(item.status, "pending");
    assert.equal(JSON.stringify(item).includes("U" + "1".repeat(32)), false);
    assert.equal(JSON.stringify(item).includes("U" + "2".repeat(32)), false);
    const image = await send("/v1/admin/payments/evidence" + focus);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("Content-Type"), "image/png");
  });
}

test("Owner queue returns six fixtures", async () => {
  const response = await send(queue + "?include_context=1&limit=100");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).items.length, cases.length);
});
test("missing binding returns 503 before any outbound request", async () => {
  const response = await send(queue + "?include_context=1", {}, {...env, AIRTABLE_HTTP: undefined});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "fixture_binding_missing");
});
test("a failing fixture read reports unavailable and preserves pending", async () => {
  const response = await send(queue + "?include_context=1&proof_id=qa_web_pay_matched", {}, {
    ...env, AIRTABLE_HTTP: { fetch: request => new URL(request.url).pathname.endsWith("/members")
      ? new Response(null, {status:503}) : fixtures.fetch(request) },
  });
  assert.equal(response.status, 200);
  const [item] = (await response.json()).items;
  assert.equal(item.customer_display_state, "unavailable");
  assert.equal(item.verified_customer_display, null);
  assert.equal(item.verified_membership_status, null);
  assert.equal(item.status, "pending");
});
test("anonymous and wrong-host requests are blocked", async () => {
  assert.equal((await send(queue, {headers:{Cookie:""}})).status, 403);
  assert.equal((await send(page, {headers:{Cookie:""}})).status, 303);
  assert.equal((await adapter.fetch(new Request("https://example.test"+page),env)).status, 421);
});
test("payment actions and unsupported reads are blocked without touching fixtures", async () => {
  const guard = {...env, AIRTABLE_HTTP: {fetch() { assert.fail("blocked call reached fixtures"); }}};
  for (const method of ["POST","PUT","PATCH","DELETE"]) {
    assert.equal((await send("/v1/admin/payments/review", {method},guard)).status, 405);
    assert.equal((await send(queue,{method},guard)).status, 405);
  }
  assert.equal((await send(queue+"?view=confirmation",{},guard)).status, 404);
  assert.equal((await send(queue+"?proof_id=unknown",{},guard)).status, 404);
  assert.equal((await send(page+"?view=held-images",{},guard)).status, 404);
});
test("fixture binding cannot reach live base or accept a write", async () => {
  const url = "https://api.airtable.com/v0/" + FIXTURE_BASE + "/proofs";
  const before = await (await fixtures.fetch(new Request(url))).text();
  assert.equal((await fixtures.fetch(new Request(url,{method:"POST"}))).status, 405);
  assert.equal((await fixtures.fetch(new Request("https://api.airtable.com/v0/unconfigured/proofs"))).status, 404);
  const after = await (await fixtures.fetch(new Request(url))).text();
  assert.equal(before, after);
});

test('Owner-only isolated simulation records fixed cases and reloads snapshots without contacting a live service',async()=>{
  const path='/internal/admin/payments/qa-runs';
  const data=new Map();
  const store={async put(k,v,o){assert.equal(o.expirationTtl,604800);data.set(k,v)},async get(k,t){return t==='json'?JSON.parse(data.get(k)||'null'):data.get(k)}};
  const isolated={...env,QA_RUNS:store,AIRTABLE_HTTP:{fetch(){throw Error('unexpected external fixture')}}};
  const options={method:'POST',headers:{Origin:ORIGIN,'X-MMD-QA':'run'}};
  assert.equal((await adapter.fetch(new Request(ORIGIN+path,options),isolated)).status,403);
  assert.equal((await send(path,{...options,body:'arbitrary input'},isolated)).status,403);
  assert.equal((await send(path,{...options,headers:{Origin:'https://example.invalid'}},isolated)).status,403);
  assert.equal(data.size,0);
  const first=await (await send(path,{...options,body:""},isolated)).json();
  assert.equal(first.endToEnd,false);
  assert.equal(first.results.length,12);
  assert.deepEqual(first.results.filter(x=>!x.ok),[]);
  assert.equal(first.ledger.length,9);
  assert.equal(first.dashboard.total,23398);
  assert.equal(first.dashboard.inbox.every(x=>x.destination==='mock-inbox'),true);
  assert.deepEqual(first.dashboard.balances,[8000,5000,0]);
  await adapter.scheduled({},isolated);
  assert.notEqual((await (await send(path,{},isolated)).json()).id,first.id);
  assert.deepEqual(await (await send(path+'?id='+first.id,{},isolated)).json(),first);
});
test('only fixture proof IDs survive the Preview login redirect',async()=>{
  for(const id of [cases[0].id,'unknown']){
    const redirect=await adapter.fetch(new Request(ORIGIN+page+'?proof_id='+id),env);
    const target=new URL(redirect.headers.get('location'));
    assert.equal(target.origin,ORIGIN);
    assert.equal(target.searchParams.get('proof_id'),id==='unknown'?null:id);
    if(id!=='unknown'){
      const login=await adapter.fetch(new Request(target),env);
      assert.match(await login.text(),/qa3372focus/);
    }
  }
});
