// node verify-snapshot.mjs <offline Gateway module directory> <locked Origin directory>
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { compose, hashes, version } from "./compose.mjs";
import { composePages, pagesVersion, prepareFunctions } from "./compose-pages.mjs";

const [, , snapshot, originDir] = process.argv;
const release = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";
const original = Object.fromEntries(Object.keys(hashes).map(k => [k, readFileSync(join(snapshot, k), "utf8")]));
const candidate = compose(version, original);
const origin = (await import(pathToFileURL(join(originDir, "worker.mjs")))).default;
const index = readFileSync(join(originDir, "assets/index.html"));
assert.equal(createHash("sha256").update(index).digest("hex"), "9d02df1a9452cefb3b4e58660431823df2c39abb46eb4f6fcf8cb09801ab4985");
const env = {
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "true",
  MY_MMD_NEXT_LV_RELEASE: "cfc4d4d3160f9ae804ef8c0d2b78dc1394e4901b0011a08d0bf3dc45a91d37b1",
  MY_MMD_NEXT_LV_ORIGIN: { fetch: assert.fail },
  MY_MMD_VFINAL_PREVIEW_RELEASE: release,
  MY_MMD_VFINAL_PREVIEW_ORIGIN: { fetch: req => origin.fetch(req, { ASSETS: {
    fetch(req) {
      assert.equal(new URL(req.url).pathname, "/index.html");
      return new Response(index);
    },
  } }) },
};
const wish = "mmd_care_back_wish_link=local-only";
const signed = wish + "; __Host-mmd_liff_session=fixture";
function request(path, cookie = wish, host = "mmdbkk.com") {
  return new Request("https://" + host + path, { headers: { cookie } });
}

const dataUrl = src => "data:text/javascript;base64," + Buffer.from(src).toString("base64");
async function load(modules) {
  const routes = await import(dataUrl(modules["my-mmd-production-next-lv.js"]));
  const selector = dataUrl(modules["my-mmd-home-return.mjs"]);
  const shell = dataUrl(modules["liff-home-return-shell.mjs"]
    .replace(/^import .*member-locale.mjs';/m, 'const localeCss = "", localeScript = () => "";')
    .replace("./my-mmd-home-return.mjs", selector));
  // None of the unrelated story, payment or media helpers may run on the Home route.
  const outer = await import(dataUrl(modules["member-home.mjs"]
    .replace(/^import .*$/gm, line => /home-return/.test(line) ? line : "")
    .replace("./my-mmd-home-return.mjs", selector).replace("./liff-home-return-shell.mjs", shell)));
  return outer.withMemberHome({ fetch: (req, environment) =>
    routes.routeProductionNextLv(req, environment) || new Response("original handler", {status: 299}) }, assert.fail, assert.fail);
}
const old = await load(original);
const next = await load(candidate);

test("reproduce old delegation, redirect plain Home to LINE or the locked origin on both hosts", async () => {
  for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
    for (const path of ["/my-mmd", "/my-mmd/", "/my-mmd/entry", "/my-mmd/home"]) {
      const req = request(path, wish, host);
      assert.equal((await old.fetch(req, env)).status, 299);
      assert.equal((await next.fetch(req, env)).headers.get("location"), "/member/liff?intent=status");
      let res = await next.fetch(request(path, signed, host), env);
      for (let i = 0; i < 2 && res.status === 303; i++) {
        res = await next.fetch(request(res.headers.get("location"), signed, host), env);
      }
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("x-mmd-next-lv-release"), release);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), index);
    }
  }
});

test("only explicit status is reclaimed from a pending campaign, callbacks and link intents stay isolated", async () => {
  for (const path of ["/member/liff?intent=status", "/member/liff?liff.state=%2F%3Fintent%3Dstatus",
    "/member/liff?intent=status&code=fake&state=fake"]) {
    assert.equal((await old.fetch(request(path), env)).status, 299);
    assert.equal((await next.fetch(request(path), env)).headers.get("x-mmd-liff-ui-mode"), "home-return-v1");
    assert.equal((await next.fetch(request(path), { ...env, MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "false" })).status, 299);
    assert.equal((await next.fetch(request(path, wish, "www.mmdbkk.com"), env)).headers.get("location"), "https://mmdbkk.com" + path);
  }
  for (const path of ["/member/liff?code=test&state=test", "/member/liff?intent=promo", "/member/liff?intent=renew",
    "/member/liff?intent=status&view=account", "/member/liff?intent=status&return_to=https://example.com/",
    "/member/liff?intent=status&liff.state=%2F%3Fintent%3Dsignup", "/member/liff?intent=status&campaign=care",
    "/my-mmd/?session_id=test", "/my-mmd/?wish_link_token=example", "/my-mmd/?campaign=care"]) {
    assert.equal((await next.fetch(request(path), env)).status, 299, path);
  }
  assert.equal((await next.fetch(request("/my-mmd/", signed), { ...env, MY_MMD_VFINAL_PREVIEW_RELEASE: "wrong" })).status, 503);
});

test("actual verification script handles review then a profile-only retry and one Home redirect", async () => {
  const html = await (await next.fetch(request("/member/liff?intent=status"), env)).text();
  const script = [...html.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)].at(-1)[1];
  const nodes = new Map();
  const document = { getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { addEventListener() {} });
    return nodes.get(id);
  } };
  const calls = [], redirects = [];
  const window = {
    location: { href: "https://mmdbkk.com/member/liff?intent=status", replace: url => redirects.push(url) },
    liff: { init: async () => {}, isLoggedIn: () => true, getIDToken: () => "local" },
    addEventListener() {},
  };
  const key = "c".repeat(64);
  const fetch = async (path, init) => {
    calls.push([init.method || "GET", path, init.headers["x-mmd-home-check"]]);
    if (calls.length === 1) return Response.json({ ok: true, data: { pending_identity: true, member_resolved: false, home_check: key } });
    if (calls.length === 2) return Response.json({ ok: false, error: { code: "MEMBER_PROFILE_NOT_FOUND", review_required: true } }, { status: 404 });
    return Response.json({ ok: true, data: { home_checked: true, member_binding: "d".repeat(64) } });
  };
  await runInNewContext(script + "\nverify()", { window, document, fetch, setTimeout, clearTimeout, AbortController, URL });
  assert.deepEqual(redirects, []);
  assert.equal(nodes.get("member-state").textContent, "รอตรวจสอบ");
  await nodes.get("mmd-home-line-retry").onclick();
  assert.deepEqual(redirects, ["/my-mmd/entry"]);
  assert.deepEqual(calls, [["POST", "/member/api/liff/start", "start"], ["GET", "/member/api/liff/profile", key],
    ["GET", "/member/api/liff/profile", key]]);
});

test("V621 start and the separate #3522 reader agree across the same session only", async () => {
  // Extracted server functions only. No live LINE, databases or credentials.
  const original = JSON.parse(readFileSync(join(snapshot, "member-blocks.json")));
  const parts = prepareFunctions(original);
  assert.throws(() => prepareFunctions({ ...original, profile: original.profile + " " }), /drift/);
  assert.throws(() => composePages(pagesVersion, {}), /module drift/);
  const digest = (_, v) => createHash("sha256").update("test:" + v).digest("hex");
  const noop = () => null;
  const json = (body, status) => Response.json(body, {status});
  const session = {};
  const script = Object.values(parts).join("\n") + "\n({handleStartTimed,handleMemberProfile})";
  const { handleStartTimed, handleMemberProfile } = runInNewContext(script, {
    requireSameOrigin3: noop, hasFoundationBindings2: () => true, getLiffGatewayStore2: () => ({}),
    readJson5: async req => ({ ok: true, body: await req.json() }),
    START_BODY_KEYS2: [], hasUnexpectedKeys6: noop, hasBrowserIdentityClaims5: noop, singleIdToken2: () => "local",
    verifyLineIdToken2: () => ({ok:true,sub:"test"}), keyedDigest9: digest,
    normalizeIntent3: noop, normalizeLiffIntent2: v => v, cleanContinuity2: noop, normalizePromoCode3: noop,
    normalizeCampaign3: noop, nextScreenForIntent2: noop, persistGatewayStart2: noop, saveSession2: noop,
    issueOrReuseRememberedLogin2: noop, SESSION_TTL_SECONDS5: 1800, sessionCookie4: noop, json37: json,
    issueSession2: (_, data) => ({session: Object.assign(session, data, {session_id:"local-one"})}),
    safeSessionView2: (_, data) => ({ member_resolved: data.member_exists, pending_identity: !data.member_exists }),
    URL, Request, AbortController, setTimeout, clearTimeout, MEMBER_RESOLVER_TIMEOUT_MS2: 500, safeMemberProfile2: v => v,
    MEMBER_PROFILE_RESOLVER_PATH2: "/profile", MEMBER_RESOLVER_SECRET_HEADER7: "fixture", MEMBER_PROFILE_RESOLVER_PURPOSE2: "fixture",
    rejectUnapprovedOrigin: noop, hasFoundationBindings: () => true, authenticateAndRotate: () => ({ok:true,session}),
    keyedDigest: digest, json2: json, commitRotatedSession: noop, safeMemberProfile: v => v,
    sessionCookie: noop, SESSION_TTL_SECONDS: 1800,
  });
  const req = request("/member/api/liff/start");
  const app = {
    MEMBER_STATUS_RESOLVER_SECRET: "x".repeat(32),
    MEMBER_STATUS_RESOLVER: { fetch: () => Response.json({ok:true,data:{member_exists:true,member_id:"fixture",
      profile:{membership_worlds:{schema:"member_worlds_v1"}}}}) },
  };
  const start = await handleStartTimed(new Request(req.url, {
    method:"POST", headers:{"x-mmd-home-check":"start"}, body:JSON.stringify({liff_intent:"status"}),
  }), app, {step: (_, f) => f()});
  const {data} = await start.json();
  assert.equal(data.member_resolved, true);
  const read = () => handleMemberProfile(new Request("https://mmdbkk.com/member/api/liff/profile",
    {headers:{"x-mmd-home-check":data.home_check}}), app);
  assert.equal((await (await read()).json()).data.home_checked, true);
  session.session_id = "local-two";
  assert.equal((await read()).status, 401);
});
