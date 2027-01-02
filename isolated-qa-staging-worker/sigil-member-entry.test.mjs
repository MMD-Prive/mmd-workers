import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { createStagingEntry, origin } from "./staging-entry-test-harness.mjs";
import { handleStart } from "../member-pages-worker/src/liff-identity-foundation.js";

const entry = "/member/liff?intent=status&world=private";
const exchange = "/qa/sigil-member/session";
const membership = "/qa/sigil-member/membership";
const renewal = "/qa/sigil-member/renewal-offer";
const page = "/liff-payment/index.html";
const dir = new URL("./payment-ui/liff-payment/", import.meta.url);
const active = { state: "active", tier: "Premium", expiresAt: "2031-03-05" };
const offer = { ok: true, schema: "mmd_liff_renewal_offer_v1", status: "ready", payment_available: true,
  package_code: "premium", amount_thb: 1234, new_expires_at: "2032-03-05" };

function harness({ world = active, quote = offer, admitted = true, displayOnly = false, upstreamStatus = 200, simulated = false } = {}) {
  const subject = "U" + randomBytes(16).toString("hex");
  const proof = randomUUID();
  let current;
  const calls = [];
  const rotated = data => {
    current = randomUUID();
    const response = Response.json(data);
    response.headers.append("Set-Cookie", "__Host-other=" + randomUUID() + "; Path=/; HttpOnly; Secure");
    response.headers.append("Set-Cookie", "__Host-mmd_liff_session=" + current + "; Path=/; HttpOnly; Secure; SameSite=Strict");
    return response;
  };
  const env = { MY_MMD_QA_MEMBER_SESSION: "true", QA_ENABLED: "true", QA_LIFF_ID: "2012247942-w3oDpgpB",
    QA_LINE_CHANNEL_ID: "2012247942", QA_LINE_SUBJECT: subject, QA_SIGIL_APPROVED_MEMBER_SUBJECT: subject, QA_AUTH_RESOLVER_SECRET: randomBytes(32).toString("hex"),
    QA_AUTH: {}, QA_STORAGE: {}, QA_MEMBER_PAGES: { async fetch(request) {
      const url = new URL(request.url);
      assert.equal(url.origin, origin);
      assert.equal(url.search, "");
      assert.equal(request.headers.get("authorization"), null);
      calls.push([request.method, url.pathname]);
      if (url.pathname === "/member/api/liff/start") {
        assert.deepEqual(await request.json(), { id_token: proof, liff_intent: "status" });
        assert.equal(request.headers.get("cookie"), null);
        return rotated({ ok: true, data: { identity_state: admitted ? "existing_member" : "pending_identity", member_resolved: admitted } });
      }
      if (request.headers.get("cookie") !== "__Host-mmd_liff_session=" + current) return new Response(null, { status: 401 });
      if (upstreamStatus !== 200) return new Response(null, { status: upstreamStatus });
      if (url.pathname === "/api/member/app/membership") return rotated({ worlds: { schema: "member_worlds_v1", sigil: world }, displayOnly, ...(simulated ? { simulated: true } : {}) });
      assert.equal(url.pathname, "/member/api/liff/renewal/offer");
      return rotated(quote);
    } }, QA_LIFF_PAYMENT_UI: { async fetch(request) {
      assert.equal([...request.headers].length, 0);
      assert.equal(new URL(request.url).search, "");
      const filename = new URL(request.url).pathname.split("/").pop();
      return new Response(await readFile(new URL(filename, dir)), { headers: { "Content-Type": "text/html" } });
    } } };
  const app = createStagingEntry(async (value, channel) => value === proof && channel === env.QA_LINE_CHANNEL_ID ? subject : null);
  const send = (path, init, override = {}, host = origin) => app.fetch(new Request(host + path, init), { ...env, ...override });
  const login = (value = proof) => send(exchange, { method: "POST", headers: { Origin: origin }, body: JSON.stringify({ id_token: value }) });
  const cookie = res => res.headers.getSetCookie()[0].split(";")[0];
  return { send, login, cookie, calls };
}

test("private status, including LINE callback state, opens only on the enabled QA host", async () => {
  const { send } = harness();
  for (const path of [entry, "/member/liff?liff.state=%3Fintent%3Dstatus%26world%3Dprivate"]) {
    assert.match(await (await send(path)).text(), /\/qa\/sigil-member\/liff.js/);
  }
  assert.doesNotMatch(await (await send("/member/liff?intent=status&world=public")).text(), /sigil-member/);
  for (const path of [entry, page, "/liff-payment/member.js", membership, renewal]) {
    assert.equal((await send(path, {}, {}, "https://mmdbkk.com")).status, 421);
    assert.equal((await send(path, {}, { MY_MMD_QA_MEMBER_SESSION: undefined })).status, 503);
  }
  for (const flags of [{ QA_ENABLED: "" }, { QA_MEMBER_PAGES: null }, { QA_LIFF_PAYMENT_UI: null }, { QA_LIFF_ID: "other" }]) {
    assert.equal((await send(entry, {}, flags)).status, 503);
  }
});

test("session requires same-origin, configured QA identity, resolved member and a single session cookie", async () => {
  const { send, login, calls } = harness();
  assert.equal((await send(exchange, { method: "POST" })).status, 403);
  assert.equal((await login(randomUUID())).status, 403);
  assert.equal((await send(page)).status, 401);
  assert.equal((await send(membership)).status, 401);
  assert.equal(calls.length, 0);
  const pending = await harness({ admitted: false }).login();
  assert.equal(pending.status, 403);
  assert.match(pending.headers.get("set-cookie"), /Max-Age=0/);
  const success = await login();
  assert.equal(success.status, 204);
  assert.equal(success.headers.getSetCookie().length, 1);
  assert.match(success.headers.get("set-cookie"), /^__Host-sigil_qa_liff=.*HttpOnly; Secure/);
});

test("real routes read the same QA session through rotation, drop ambient headers/query and project just member/quote fields", async () => {
  const { login, send, cookie, calls } = harness();
  const first = cookie(await login());
  const skinHtml = await (await send(page + "?world=other", { headers: { Cookie: first } })).text();
  assert.match(skinHtml, /<img src="\.\/sigil\.svg" alt="SĪGIL">/);
  assert.doesNotMatch(skinHtml, /MMD|mmd-2027/);
  const member = await send(membership + "?world=private", { headers: { Cookie: first + "; extra=" + randomUUID() } });
  assert.deepEqual(await member.json(), active);
  const q = await send(renewal, { headers: { Cookie: cookie(member) } });
  assert.equal(q.headers.get("cache-control"), "no-store");
  assert.deepEqual(await q.json(), { available: true, package: "Premium", amount: 1234, expiresAt: "2032-03-05" });
  assert.deepEqual(calls, [["POST", "/member/api/liff/start"], ["GET", "/api/member/app/membership"],
    ["GET", "/api/member/app/membership"], ["GET", "/member/api/liff/renewal/offer"]]);
  assert.equal((await send(renewal, { headers: { Cookie: first } })).status, 401);
});

test("private URL, public-only or display-only data cannot produce a private offer", async () => {
  // As served by 0a85b522: a member with no SĪGIL world gets an explicit "no offer" instead of a 403.
  {
    const { login, send, cookie, calls } = harness({ world: { state: "none", tier: null } });
    const response = await send(renewal + "?world=private", { headers: { Cookie: cookie(await login()) } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { available: false });
    assert.equal(calls.length, 2);
  }
  for (const options of [{ displayOnly: true }, { world: { ...active, state: "restricted" } }]) {
    const { login, send, cookie, calls } = harness(options);
    assert.equal((await send(renewal + "?world=private", { headers: { Cookie: cookie(await login()) } })).status, 403);
    assert.equal(calls.length, 2);
  }
});

test("SĪGIL Pay retains the simulated marker and serves the matching label script", async () => {
  const { login, send, cookie } = harness({ simulated: true });
  const response = await send(membership, { headers: { Cookie: cookie(await login()) } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...active, simulated: true });
  const ui = await (await send("/liff-payment/member.js")).text();
  assert.match(ui, /if \(data\.simulated === true\) row\(membership, "ข้อมูล QA", "แพ็กเกจทดสอบ"\)/);
  assert.match(ui, /data\.state === "none"[\s\S]*?ยังไม่มีแพ็กเกจ SĪGIL/);
  assert.equal(ui, await readFile(new URL("./payment-ui/liff-payment/member.js", import.meta.url), "utf8"));
});

test("unavailable quotes and upstream failures remain unavailable", async () => {
  for (const [options, status] of [[{ quote: { ...offer, payment_available: false } }, 200],
    [{ quote: { ...offer, amount_thb: 0 } }, 503], [{ quote: { ...offer, package_code: "standard" } }, 503],
    [{ upstreamStatus: 401 }, 401], [{ upstreamStatus: 502 }, 503]]) {
    const { login, send, cookie } = harness(options);
    const res = await send(renewal, { headers: { Cookie: cookie(await login()) } });
    assert.equal(res.status, status);
    if (res.ok) assert.deepEqual(await res.json(), { available: false });
  }
});

test("shared session start admits the exact QA origin only on its QA destination and channel", async () => {
  const flags = { MY_MMD_QA_MEMBER_SESSION: "true", LINE_LOGIN_CHANNEL_ID: "2012247942" };
  for (const [host, config, path, status] of [[origin, flags, "/member/api/liff/start", 503],
    ["https://mmdbkk.com", flags, "/member/api/liff/start", 403], [origin, {}, "/member/api/liff/start", 403],
    [origin, { ...flags, LINE_LOGIN_CHANNEL_ID: "other" }, "/member/api/liff/start", 403],
    [origin, flags, "/member/api/liff/status", 403]]) {
    // Missing storage intentionally stops after origin validation, before contacting LINE.
    const res = await handleStart(new Request(host + path, { method: "POST", headers: { Origin: origin } }), config);
    assert.equal(res.status, status);
    if (status === 503) assert.equal((await res.json()).error.code, "LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  }
});

test("SĪGIL Pay header uses the same SĪGIL mark as the Kenji pages, and no MMD logo is packaged", async () => {
  const logo = await readFile(new URL("sigil.svg", dir));
  const kenji = await readFile(new URL("../previews/my-mmd-vfinal/next-lv/assets/sigil-logo.svg", import.meta.url));
  assert.equal(createHash("sha256").update(logo).digest("hex"), createHash("sha256").update(kenji).digest("hex"));
  await assert.rejects(readFile(new URL("mmd-2027-official-gold.webp", dir)), { code: "ENOENT" });
  assert.match((await readFile(new URL("sigil-hero.webp", dir))).subarray(0, 12).toString("ascii"), /^RIFF....WEBP$/s);
});

test("QA preview choices simulate slip and tracking without network writes, and do not initialize on production", async () => {
  const js = await readFile(new URL("member.js", dir), "utf8");
  for (const host of [origin, "https://mmdbkk.com"]) {
    const nodes = new Map();
    const node = () => ({ hidden: true, handlers: {}, append() {}, replaceChildren() {},
      addEventListener(type, listener) { this.handlers[type] = listener; } });
    const document = { createElement: node, querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, node());
      return nodes.get(selector);
    } };
    const reads = [];
    runInNewContext(js, { document, location: { origin: host }, Intl, fetch: async (path, init) => {
      assert.equal(init.method ?? "GET", "GET");
      reads.push(path);
      return Response.json(path === membership ? active : { available: true, package: "Premium", amount: 1234, expiresAt: active.expiresAt });
    } });
    await new Promise(resolve => setImmediate(resolve));
    if (host !== origin) {
      assert.deepEqual(reads, []);
      assert.deepEqual(nodes.get("#slip").handlers, {});
      continue;
    }
    assert.equal(nodes.get("#payment-center").hidden, false);
    assert.equal(nodes.get("#payment-preview").hidden, false);
    const method = nodes.get("#method");
    method.value = "PromptPay";
    method.handlers.change();
    nodes.get("#slip").handlers.click();
    nodes.get("#track").handlers.click();
    assert.match(nodes.get("#preview-status").textContent, /รอตรวจสลิป/);
    assert.deepEqual(reads, [membership, renewal]);
  }
});

test("LIFF client restores the private status link and opens payment UI only after successful exchange", async () => {
  for (const [signedIn, accepted] of [[false, false], [true, false], [true, true]]) {
    const { send } = harness();
    const js = await (await send("/qa/sigil-member/liff.js")).text();
    const expectedProof = randomUUID();
    const actions = [];
    const message = {};
    runInNewContext(js, { document: { querySelector: () => message },
      location: { origin, replace: path => actions.push(path) },
      liff: { init: async ({ liffId }) => assert.equal(liffId, "2012247942-w3oDpgpB"),
        isLoggedIn: () => signedIn, getIDToken: () => expectedProof, login: ({ redirectUri }) => actions.push(redirectUri) },
      fetch: async (url, init) => {
        assert.equal(init.method, "POST");
        assert.deepEqual(JSON.parse(init.body), { id_token: expectedProof });
        actions.push(url);
        return new Response(null, { status: accepted ? 204 : 403 });
      } });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(actions, signedIn ? (accepted ? [exchange, page] : [exchange]) : [origin + entry]);
  }
});

test("payment CTA resumes only the fixed QA Payment Center from direct or nested LINE state", async () => {
  const { send } = harness();
  for (const query of ["intent=continue_payment&next=https://example.invalid",
    "liff.state=" + encodeURIComponent("/?intent=continue_payment&amount=1"),
    "liff_state=" + encodeURIComponent("/?intent=continue_payment")]) {
    const response = await send("/member/liff?" + query);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), origin + "/qa/kenji-cta/resume/member/payments");
  }
});

test("Feature source gateway keeps explicit Private, automatic Renewal and demo separate", async () => {
  const {send, login, cookie} = harness();
  const auto = "/member/liff?intent=renew&view=package";
  const explicit = await send(auto + "&world=private");
  assert.ok((await explicit.text()).includes("/qa/sigil-member/liff.js?renew=1"));
  const privateHtml = await (await send(page+"?renew=1",{headers:{Cookie:cookie(await login())}})).text();
  const autoHtml = await (await send(auto)).text();
  const demoHtml = await (await send("/qa/renewal/sample")).text();
  for (const html of [privateHtml, autoHtml, demoHtml]) {
    assert.ok(html.includes('data-mmd-app="2027"') && html.includes('alt="SĪGIL SYSTEM"'));
    assert.ok(!html.includes("/pay/checkout") && !html.includes("/renewal/purchase"));
  }
  assert.ok(autoHtml.includes("/qa/renewal/current"));
  assert.ok(!demoHtml.includes("fetch(") && !demoHtml.includes("id_token"));
  assert.equal((await send("/qa/renewal/sample",{}, {QA_ENABLED:"false"})).status,404);
});
