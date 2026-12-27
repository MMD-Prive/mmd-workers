import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import worker, { QaMemberSession } from "./index.mjs";
import { SESSION_SECONDS } from "./session.mjs";
import auth from "../auth-worker/src/index.js";
import records from "../auth-staging-airtable-fixtures-worker/src/index.mjs";
import { withSpend } from "../member-pages-worker/test/fixtures/renewal-spend.mjs";
import { createStagingEntry } from "../isolated-qa-staging-worker/staging-entry-test-harness.mjs";

const origin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const start = "/member/api/liff/start";
const membership = "/api/member/app/membership";
const renewal = "/member/api/liff/renewal/offer";
const channel = "2012247942";
const lineSubject = () => "U" + randomBytes(16).toString("hex");

function sessionNamespace() {
  const objects = new Map();
  return {
    newUniqueId: () => randomBytes(32).toString("hex"),
    idFromString: value => value,
    get(id) {
      if (!objects.has(id)) {
        const rows = new Map();
        const storage = {
          get: key => rows.get(key), delete: key => rows.delete(key),
          transaction: cb => cb({ put: (key, value) => rows.set(key, value), setAlarm: () => {} }),
        };
        objects.set(id, new QaMemberSession({ storage }));
      }
      return { fetch: (url, init) => objects.get(id).fetch(new Request(url, init)) };
    },
  };
}

function harness(t) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-05T05:00:00Z") });
  const proof = randomUUID();
  const current = { lineSubject: lineSubject(), recordSubject: "U" + "1".padStart(32, "0"), memberId: "MMD-STAGING-CURRENT-01" };
  const returning = { lineSubject: lineSubject(), recordSubject: "U" + "2".padStart(32, "0"), memberId: "MMD-STAGING-RETURNING-01" };
  const line = { sub: current.lineSubject, aud: channel, exp: Date.now() / 1000 + 3600 };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.line.me/oauth2/v2.1/verify");
    assert.equal(init.method, "POST");
    assert.equal(init.body.get("client_id"), channel);
    assert.equal(init.body.get("id_token"), proof);
    return Response.json(line);
  });
  const secret = randomBytes(32).toString("hex");
  const tables = [];
  const authEnv = { MEMBER_STATUS_RESOLVER_SECRET: secret, AIRTABLE_API_KEY: randomUUID(), AIRTABLE_BASE_ID: "app_auth_staging_fixture",
    AIRTABLE_MEMBERS_LINE_USER_ID_FIELD: "line_id", AIRTABLE_TABLE_MEMBERS: "Members", AIRTABLE_TABLE_MEMBER_PACKAGES: "member_packages",
    AIRTABLE_HTTP: { fetch(req) {
      assert.equal(req.method, "GET");
      tables.push(new URL(req.url).pathname);
      return records.fetch(req);
    } } };
  const env = { LINE_LOGIN_CHANNEL_ID: channel, QA_AUTH_RESOLVER_SECRET: secret, QA_MEMBER_SESSIONS: sessionNamespace(),
    QA_APPROVED_MEMBER_LINKS: JSON.stringify([current, returning]),
    QA_AUTH: { fetch(req) {
      assert.equal(req.url, "https://qa-auth.invalid/__internal/member-profile/read");
      return auth.fetch(req, authEnv);
    } } };
  withSpend(env, {}, { [current.lineSubject]: current.memberId, [returning.lineSubject]: returning.memberId });
  const send = (path, options = {}, host = origin) => worker.fetch(new Request(host + path, options), env);
  const post = (extra = {}) => ({ method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: proof, liff_intent: "status", ...extra }) });
  const login = () => send(start, post());
  const headers = response => ({ Cookie: response.headers.get("set-cookie").split(";")[0] });
  return { current, returning, line, env, tables, send, post, login, headers, proof };
}

test("approved LINE QA member reads existing Premium expiry and canonical quote through the #3353 gateway", async t => {
  const h = harness(t);
  const gateway = createStagingEntry(async token => token === h.proof ? h.current.lineSubject : null);
  const gatewayEnv = { QA_ENABLED: "true", QA_LIFF_ID: "2012247942-w3oDpgpB", QA_LINE_CHANNEL_ID: channel,
    MY_MMD_QA_MEMBER_SESSION: "true", QA_LINE_SUBJECT: h.current.lineSubject, QA_SIGIL_APPROVED_MEMBER_SUBJECT: h.current.lineSubject,
    QA_AUTH_RESOLVER_SECRET: randomUUID(),
    QA_STORAGE: {}, QA_AUTH: h.env.QA_AUTH, QA_LIFF_PAYMENT_UI: { fetch() { throw new Error("unexpected asset fetch"); } },
    QA_MEMBER_PAGES: { fetch: req => worker.fetch(req, h.env) } };
  const send = (path, opts) => gateway.fetch(new Request(origin + path, opts), gatewayEnv);
  const res = await send("/qa/sigil-member/session", h.post());
  assert.equal(res.status, 204);
  const headers = h.headers(res);
  const status = await send("/qa/sigil-member/membership", { headers });
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { state: "active", tier: "Premium", expiresAt: "2027-01-31" });
  const quote = await send("/qa/sigil-member/renewal-offer", { headers });
  assert.equal(quote.status, 200);
  const data = await quote.json();
  assert.equal(data.available, true);
  assert.equal(data.package, "Premium");
  assert.equal(data.amount, 2500);
  assert.ok(Date.parse(data.expiresAt) > Date.parse("2027-01-31"));
  assert.ok(h.tables.some(path => path.endsWith("/member_packages")));
});

test("returning QA record reads its own Standard expiry and receives no actionable offer", async t => {
  const h = harness(t);
  h.line.sub = h.returning.lineSubject;
  const login = await h.login();
  assert.equal(login.status, 200);
  const headers = h.headers(login);
  const member = await (await h.send(membership, { headers })).json();
  assert.deepEqual(member.worlds.sigil, { state: "expired", tier: "Standard", expiresAt: "2026-01-31" });
  const quote = await (await h.send(renewal, { headers })).json();
  assert.equal(quote.payment_available, false);
  assert.equal(quote.amount_thb, undefined);
});

test("wrong channel, expired LINE proof, and unapproved subject cannot mint a session", async t => {
  const h = harness(t);
  for (const [changes, status] of [[{ aud: "other" }, 401], [{ aud: channel, exp: 1 }, 401],
    [{ exp: Date.now() / 1000 + 60, sub: lineSubject() }, 403]]) {
    Object.assign(h.line, changes);
    const res = await h.login();
    assert.equal(res.status, status);
    assert.equal(res.headers.get("set-cookie"), null);
  }
  assert.equal(h.tables.length, 0);
});

test("missing, ambiguous, or mismatched Owner links fail closed", async t => {
  const h = harness(t);
  for (const [links, status] of [[null, 503], [[h.current, h.current], 503], [[{ ...h.current, memberId: h.returning.memberId }], 403],
    [[{ ...h.current, recordSubject: lineSubject() }], 403]]) {
    h.env.QA_APPROVED_MEMBER_LINKS = JSON.stringify(links);
    const res = await h.login();
    assert.equal(res.status, status);
    assert.equal(res.headers.get("set-cookie"), null);
  }
});

test("rechecks the link, resolver identity, and private membership on every read", async t => {
  const h = harness(t);
  const headers = h.headers(await h.login());
  const links = h.env.QA_APPROVED_MEMBER_LINKS;
  h.env.QA_APPROVED_MEMBER_LINKS = JSON.stringify([h.returning]);
  assert.equal((await h.send(renewal, { headers })).status, 403);
  h.env.QA_APPROVED_MEMBER_LINKS = links;
  const read = h.env.QA_AUTH.fetch;
  for (const mutate of [
    d => { d.member_id = h.returning.memberId; },
    d => { d.profile.member_id = h.returning.memberId; },
    d => { d.profile.membership_status = "blocked"; },
    d => { d.profile.customer_360.membership_worlds.sigil = { state: "none", tier: null, expiresAt: null }; },
  ]) {
    h.env.QA_AUTH.fetch = async req => { const data = await (await read(req)).json(); mutate(data.data); return Response.json(data); };
    assert.equal((await h.send(renewal, { headers })).status, 403);
  }
  h.env.QA_AUTH.fetch = async () => new Response(null, { status: 503 });
  assert.equal((await h.send(renewal, { headers })).status, 503);
});

test("only live sessions and exact QA routes are accepted; purchase and slip endpoints stay closed", async t => {
  const h = harness(t);
  assert.equal((await h.send(start, h.post(), "https://mmdbkk.com")).status, 404);
  assert.equal((await h.send(start, { ...h.post(), headers: { Origin: "https://mmdbkk.com" } })).status, 403);
  assert.equal((await h.send(start, h.post({ member_id: h.current.memberId }))).status, 400);
  assert.equal((await h.send(start + "?world=private", h.post())).status, 400);
  assert.equal((await h.send(membership)).status, 401);
  assert.equal((await h.send(renewal, h.post())).status, 405);
  for (const path of ["/member/api/liff/renewal/purchase", "/qa/payment", "/slip"]) assert.equal((await h.send(path, h.post())).status, 404);
  const headers = h.headers(await h.login());
  assert.equal((await h.send(membership, { headers: { Cookie: headers.Cookie + "; " + headers.Cookie } })).status, 401);
  t.mock.timers.tick(SESSION_SECONDS * 1000);
  assert.equal((await h.send(membership, { headers })).status, 401);
});

test("two concurrent account sessions keep separate records and disclose only the private membership view", async t => {
  const h = harness(t);
  const first = h.headers(await h.login());
  h.line.sub = h.returning.lineSubject;
  const second = h.headers(await h.login());
  assert.notEqual(first.Cookie, second.Cookie);
  const [a, b] = await Promise.all([first, second].map(async headers => (await h.send(membership, { headers })).json()));
  assert.deepEqual(a, { worlds: { schema: "member_worlds_v1", sigil: { state: "active", tier: "Premium", expiresAt: "2027-01-31" } },
    status: "active", displayOnly: false });
  assert.equal(b.worlds.sigil.tier, "Standard");
  assert.equal(b.worlds.sigil.state, "expired");
});

test("V Final Home reads only its approved private record and its computed offer via the QA binding", async t => {
  const h = harness(t);
  const url = "https://member-pages-line-qa.internal/home/membership";
  const gatewaySecret = randomBytes(32).toString("hex");
  h.env.QA_HOME_MEMBERSHIP_SECRET = gatewaySecret;
  const read = (lineSubject, secret = gatewaySecret) => worker.fetch(new Request(url, {
    method: "POST", headers: {"content-type":"application/json", "x-mmd-qa-home-membership-secret":secret},
    body: JSON.stringify({lineSubject}),
  }), h.env);
  assert.equal((await read(h.current.lineSubject, "")).status, 403);
  assert.equal((await read(h.current.lineSubject, randomBytes(32).toString("hex"))).status, 403);
  assert.equal((await read(lineSubject())).status, 403);
  assert.equal(h.tables.length, 0);
  const result = await (await read(h.current.lineSubject)).json();
  assert.deepEqual(result.member, {state:"active", tier:"Premium", expiresAt:"2027-01-31"});
  assert.equal(result.offer.amount, 2500);
  assert.ok(Date.parse(result.offer.expiresAt) > Date.parse(result.member.expiresAt));
  const expired = await (await read(h.returning.lineSubject)).json();
  assert.equal(expired.member.tier, "Standard");
  assert.equal(expired.offer, null);
  assert.equal((await h.send("/home/membership", h.post())).status, 404);
});

test("Pay uses the scoped QA reader and rejects an ambiguous fresh read", async t => {
  const h = harness(t);
  const reader = (await import("../auth-worker/src/qa-real-member-reader.mjs")).default;
  const secret = randomUUID();
  const memberId = "synthetic-only";
  let duplicate = false;
  const readerEnv = {
    QA_REAL_MEMBER_LINK: JSON.stringify({qaSubject:h.current.lineSubject,recordSubject:h.current.recordSubject,memberId}),
    QA_REAL_MEMBER_READER_SECRET:secret, QA_SIGIL_PACKAGE_READ_ENABLED:"true",
    AIRTABLE_MEMBER_PACKAGES_MEMBER_ID_FIELD:"member_id", AIRTABLE_TABLE_MEMBER_PACKAGES:"member_packages",
    AIRTABLE_BASE_ID:"app_test", AIRTABLE_API_KEY:"test-only", AIRTABLE_TABLE_MEMBERS:"Members",
    AIRTABLE_HTTP:{fetch(req) {
      assert.equal(req.method,"GET");
      const url = new URL(req.url);
      if (url.pathname.endsWith("/Members")) {
        const row = {fields:{member_id:memberId}};
        return Response.json({records:duplicate ? [row,row] : [row]});
      }
      assert.ok(url.pathname.endsWith("/member_packages"));
      assert.ok(url.searchParams.get("filterByFormula").includes(memberId));
      return Response.json({records:[{fields:{package_code:"premium",status:"active",end_date:"2027-01-31"}}]});
    }}
  };
  Object.assign(h.env,{QA_PAY_REAL_PROFILE:"true", QA_REAL_MEMBER_READER_SECRET:secret,
    QA_REAL_MEMBER_READER:{fetch:req=>reader.fetch(req,readerEnv)}});
  const readerBinding = h.env.QA_REAL_MEMBER_READER;
  delete h.env.QA_REAL_MEMBER_READER;
  assert.equal((await h.login()).status,503);
  h.env.QA_REAL_MEMBER_READER = readerBinding;
  delete h.env.QA_AUTH;
  delete h.env.QA_APPROVED_MEMBER_LINKS;
  delete h.env.QA_AUTH_RESOLVER_SECRET;
  const res = await h.login();
  assert.equal(res.status,200);
  const headers = h.headers(res);
  const profile = await h.send(membership,{headers});
  assert.deepEqual((await profile.json()).worlds.sigil,{state:"active",tier:"Premium",expiresAt:"2027-01-31"});
  const offer = await h.send(renewal,{headers});
  assert.equal(offer.status,200);
  assert.equal((await offer.json()).package_code,"premium");
  duplicate = true;
  assert.equal((await h.send(membership,{headers})).status,403);
  assert.equal((await h.send(renewal,{headers})).status,403);
});

function realReader(h, packages) {
  const memberId = "synthetic-only";
  const secret = randomUUID();
  const readerEnv = {
    QA_REAL_MEMBER_LINK: JSON.stringify({qaSubject:h.current.lineSubject,recordSubject:h.current.recordSubject,memberId}),
    QA_REAL_MEMBER_READER_SECRET:secret, QA_SIGIL_PACKAGE_READ_ENABLED:"true",
    AIRTABLE_MEMBER_PACKAGES_MEMBER_ID_FIELD:"member_id", AIRTABLE_TABLE_MEMBER_PACKAGES:"member_packages",
    AIRTABLE_BASE_ID:"app_test", AIRTABLE_API_KEY:"test-only", AIRTABLE_TABLE_MEMBERS:"Members",
    AIRTABLE_HTTP:{fetch(req) {
      const url = new URL(req.url);
      if (url.pathname.endsWith("/Members")) return Response.json({records:[{fields:{member_id:memberId}}]});
      return Response.json({records:packages()});
    }}
  };
  return {memberId, secret, readerEnv};
}

test("with the real reader on, Pay and Home agree when the member has no SĪGIL package", async t => {
  const h = harness(t);
  const reader = (await import("../auth-worker/src/qa-real-member-reader.mjs")).default;
  let packages = [];
  const {secret, readerEnv} = realReader(h, () => packages);
  const homeSecret = randomBytes(32).toString("hex");
  const oldResolverSecret = h.env.QA_AUTH_RESOLVER_SECRET;
  let readerCalls = 0;
  Object.assign(h.env, {QA_PAY_REAL_PROFILE:"true", QA_REAL_MEMBER_READER_SECRET:secret,
    QA_HOME_MEMBERSHIP_SECRET:homeSecret,
    QA_REAL_MEMBER_READER:{fetch(req) { readerCalls++; return reader.fetch(req,readerEnv); }}});
  withSpend(h.env, {}, { [h.current.lineSubject]: "synthetic-only" });
  delete h.env.QA_AUTH;
  delete h.env.QA_APPROVED_MEMBER_LINKS;
  const headers = h.headers(await h.login());
  const pay = await (await h.send(membership,{headers})).json();
  assert.deepEqual(pay.worlds.sigil, {state:"none",tier:null,expiresAt:null});
  assert.deepEqual(await (await h.send(renewal,{headers})).json(),
    {ok:true, schema:"mmd_liff_renewal_offer_v1", status:"unavailable", payment_available:false});
  const home = (subject, key = homeSecret) => worker.fetch(new Request("https://member-pages-line-qa.internal/home/membership", {
    method:"POST", headers:{"content-type":"application/json",...(key === null ? {} : {"x-mmd-qa-home-membership-secret":key})},
    body:JSON.stringify({lineSubject:subject}),
  }), h.env);
  const beforeDenied = readerCalls;
  assert.equal((await home(h.current.lineSubject, randomBytes(32).toString("hex"))).status, 403);
  assert.equal((await home(h.current.lineSubject, oldResolverSecret)).status, 403);
  assert.equal((await home(h.current.lineSubject, null)).status, 403);
  delete h.env.QA_HOME_MEMBERSHIP_SECRET;
  assert.equal((await home(h.current.lineSubject)).status, 403);
  assert.equal(readerCalls, beforeDenied);
  h.env.QA_HOME_MEMBERSHIP_SECRET = homeSecret;
  assert.equal((await home(lineSubject())).status, 403);
  const none = await home(h.current.lineSubject);
  assert.equal(none.status, 200);
  assert.equal(readerCalls, beforeDenied + 2);
  assert.deepEqual(await none.json(), {member:{state:"none",tier:null,expiresAt:null}, offer:null});
  const fixtureEnd = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  readerEnv.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = fixtureEnd;
  const [testHome, testPay, testQuote] = await Promise.all([
    home(h.current.lineSubject).then(response => response.json()),
    h.send(membership, { headers }).then(response => response.json()),
    h.send(renewal, { headers }).then(response => response.json()),
  ]);
  assert.deepEqual(testHome.member, {state:"active",tier:"Premium",expiresAt:fixtureEnd});
  assert.deepEqual(testHome.member, testPay.worlds.sigil);
  assert.equal(testHome.simulated, true);
  assert.equal(testPay.simulated, true);
  assert.equal(testQuote.payment_available, true);
  assert.equal(testHome.offer.amount, testQuote.amount_thb);
  assert.equal(testHome.offer.expiresAt, testQuote.new_expires_at);
  readerEnv.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = "2000-01-01";
  assert.deepEqual(await (await home(h.current.lineSubject)).json(), {
    member:{state:"none",tier:null,expiresAt:null}, offer:null,
  });
  const expiredFixturePay = await (await h.send(membership,{headers})).json();
  assert.deepEqual(expiredFixturePay.worlds.sigil, {state:"none",tier:null,expiresAt:null});
  assert.equal(Object.hasOwn(expiredFixturePay, "simulated"), false);
  assert.equal((await (await h.send(renewal,{headers})).json()).payment_available, false);
  readerEnv.QA_SIGIL_TEST_PACKAGE_EXPIRES_ON = fixtureEnd;
  packages = [{fields:{package_code:"premium",status:"active",end_date:"2027-01-31"}}];
  const active = await (await home(h.current.lineSubject)).json();
  assert.deepEqual(active.member, {state:"active",tier:"Premium",expiresAt:"2027-01-31"});
  assert.equal(active.offer.amount, 2500);
  assert.equal(Object.hasOwn(active, "simulated"), false);
});

test("the real reader is called with redirect manual: 200 is read, a redirect is refused without following it", async t => {
  const h = harness(t);
  const secret = randomUUID();
  let reply;
  const seen = [];
  Object.assign(h.env, {QA_PAY_REAL_PROFILE:"true", QA_REAL_MEMBER_READER_SECRET:secret,
    QA_REAL_MEMBER_READER:{async fetch(req) { seen.push(req.redirect); return reply(); }}});
  h.env.QA_HOME_MEMBERSHIP_SECRET = randomBytes(32).toString("hex");
  const home = () => worker.fetch(new Request("https://member-pages-line-qa.internal/home/membership", {
    method:"POST", headers:{"content-type":"application/json","x-mmd-qa-home-membership-secret":h.env.QA_HOME_MEMBERSHIP_SECRET},
    body:JSON.stringify({lineSubject:h.current.lineSubject}),
  }), h.env);
  reply = () => Response.json({world:{state:"none",tier:null,expiresAt:null}, memberId:"synthetic-only"});
  assert.equal((await home()).status, 200);
  reply = () => new Response(null, {status:302, headers:{Location:"https://example.invalid/"}});
  assert.equal((await home()).status, 503);
  reply = () => { throw new TypeError("network"); };
  assert.equal((await home()).status, 503);
  reply = () => new Response("not json", {status:200});
  assert.equal((await home()).status, 503);
  assert.deepEqual([...new Set(seen)], ["manual"]);
});

test("real-member-match answers only confirmed/not confirmed and needs both secrets", async t => {
  const h = harness(t);
  const reader = (await import("../auth-worker/src/qa-real-member-reader.mjs")).default;
  const {secret, readerEnv} = realReader(h, () => []);
  Object.assign(h.env, {QA_REAL_MEMBER_READER_SECRET:secret, QA_REAL_MEMBER_READER:{fetch:req=>reader.fetch(req,readerEnv)}});
  const match = (subject, key = h.env.QA_AUTH_RESOLVER_SECRET) => worker.fetch(new Request(
    "https://member-pages-line-qa.internal/home/real-member-match", {method:"POST",
      headers:{"content-type":"application/json","x-mmd-member-resolver-secret":key}, body:JSON.stringify({lineSubject:subject})}), h.env);
  const ok = await match(h.current.lineSubject);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {confirmed:true});
  assert.equal((await match(lineSubject())).status, 403);
  assert.equal((await match(h.current.lineSubject, randomBytes(32).toString("hex"))).status, 403);
  assert.equal((await match("not-a-subject")).status, 403);
  delete h.env.QA_REAL_MEMBER_READER;
  assert.deepEqual(await (await match(h.current.lineSubject)).json(), {confirmed:false});
});
