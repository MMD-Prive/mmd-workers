import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import worker from "../src/mms-line-front-gate.js";
import { NEXT_LV_ORIGIN_RELEASE, routeProductionNextLv } from "../src/my-mmd-production-next-lv.js";
import { handleLiffMemberShell } from "../../member-pages-worker/src/liff-member-shell.js";

const page = "<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>";
const pinned = (outgoing = [], release = NEXT_LV_ORIGIN_RELEASE, init = {}) => ({
  fetch: async (request) => {
    outgoing.push(request);
    return new Response(page, { status: 200, ...init, headers: { "content-type": "text/html", "set-cookie": "upstream=value", "x-mmd-next-lv-release": release, ...(init.headers || {}) } });
  },
});
const flag = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "true", MY_MMD_NEXT_LV_ORIGIN: pinned() };
const oldLiff = { LINE_LIFF_ID: "2010862595-yT4DCEMc" };
const origin = "https://mmdbkk.com";
const cookie = "__Host-mmd_liff_session=local";
const withCookie = (path) => new Request(origin + path, { headers: { cookie } });

test("Next LV staging gates are absent and signed-out entry verifies on the same host", async () => {
  const proxyPage = (request) => new Response(new URL(request.url).pathname + new URL(request.url).search);
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/"), {}, proxyPage), null);
  assert.equal(routeProductionNextLv(new Request("https://other.example/my-mmd/"), flag, proxyPage), null);
  const signedOut = routeProductionNextLv(new Request(origin + "/my-mmd/home?view=membership"), flag, proxyPage);
  assert.equal(signedOut.headers.get("location"), "/member/liff?intent=status&view=membership");
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/entry?view=membership"), flag, proxyPage).headers.get("location"), "/my-mmd/membership");
  assert.equal(await routeProductionNextLv(withCookie("/my-mmd/membership?token=client-input"), flag, proxyPage).text(), "/my-mmd/membership");
  assert.equal(await routeProductionNextLv(new Request(origin + "/my-mmd/my-mmd-next-lv/sigil-membership/assets/premium.webp"), flag, proxyPage).text(), "/my-mmd/my-mmd-next-lv/sigil-membership/assets/premium.webp");
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/payments"), flag, proxyPage), null);
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/?session_id=existing-flow"), flag, proxyPage), null);
});

test("Production gateway serves Next LV from the pinned origin without forwarding the member cookie", async () => {
  const previous = globalThis.fetch;
  const internet = [];
  globalThis.fetch = async request => { internet.push(request); return new Response("lovable", { status: 200 }); };
  try {
    const outgoing = [];
    const env = { ...flag, MY_MMD_NEXT_LV_ORIGIN: pinned(outgoing) };
    for (const path of ["/my-mmd/membership?token=client-input", "/my-mmd/"]) {
      const response = await worker.fetch(withCookie(path), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("x-mmd-next-lv-release"), NEXT_LV_ORIGIN_RELEASE);
    }
    assert.deepEqual(outgoing.map(r => new URL(r.url).pathname), ["/membership", "/"]);
    for (const request of outgoing) {
      assert.equal(request.headers.get("cookie"), null);
      assert.equal(request.headers.get("authorization"), null);
      assert.equal(new URL(request.url).search, "");
    }
    // Bundled assets come from the same pinned origin.
    const asset = await worker.fetch(new Request(origin + "/my-mmd-assets/app-shell.js"), env);
    assert.equal(asset.status, 200);
    assert.equal(new URL(outgoing.at(-1).url).pathname, "/assets/app-shell.js");
    assert.equal(internet.length, 0, "nothing goes to the Lovable host");
  } finally {
    globalThis.fetch = previous;
  }
});

test("Next LV stays off without the pinned origin, and fails closed on another release or a redirect", async () => {
  const proxyPage = () => new Response("next");
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/"), { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "true" }, proxyPage), null);
  assert.equal(routeProductionNextLv(withCookie("/my-mmd/"), { MY_MMD_NEXT_LV_ORIGIN: pinned() }, proxyPage), null);
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("the Lovable host must not be used"); };
  try {
    for (const origin of [pinned([], "another-release"), pinned([], NEXT_LV_ORIGIN_RELEASE, { status: 302, headers: { location: "/elsewhere" } })]) {
      const page = await worker.fetch(withCookie("/my-mmd/membership"), { ...flag, MY_MMD_NEXT_LV_ORIGIN: origin });
      assert.equal(page.status, 502);
      assert.match(await page.text(), /My MMD ยังเปิดไม่สำเร็จครับ/);
      const asset = await worker.fetch(new Request("https://mmdbkk.com/my-mmd-assets/app-shell.js"), { ...flag, MY_MMD_NEXT_LV_ORIGIN: origin });
      assert.equal(asset.status, 502);
    }
  } finally {
    globalThis.fetch = previous;
  }
});

test("existing LIFF keeps its ID and reaches Next LV only from a successful member read", async () => {
  const query = "?liff.state=" + encodeURIComponent("/?intent=status&view=membership");
  const req = new Request(origin + "/member/liff" + query);
  const env = { ...flag, MEMBER_PAGES_WORKER: { fetch: request => handleLiffMemberShell(request, oldLiff) } };
  const output = await worker.fetch(req, env);
  const html = await output.text();
  assert.equal(output.headers.get("x-mmd-liff-return-target"), "/my-mmd/membership");
  assert.match(html, /"liffId":"2010862595-yT4DCEMc"/);
  assert.match(html, /existingProfile\) \{[\s\S]{0,300}window\.location\.replace\("\/my-mmd\/membership"\)/);
  const start = html.indexOf("async function readProfile(");
  const end = html.indexOf("function requestId()", start);
  assert.ok(start >= 0 && end > start);
  for (const [status, entered, expected] of [[200, true, 1], [200, false, 0], [401, true, 0], [503, true, 0]]) {
    const navigated = [];
    await runInNewContext(html.slice(start, end) + "\nreadProfile({ hydrate: false })", {
      profileGeneration: 0, appEntered: entered, CONFIG: { profileEndpoint: "/member/api/liff/profile" },
      hideMemberProfile() {}, clearMemberProfile() {}, setProfileRetry() {},
      memberApiFetch: async (_url, options) => {
        assert.equal(options.credentials, "same-origin");
        return Response.json({ ok: status === 200, data: {} }, { status });
      },
      renderProfile() {}, renderCustomerContact() {}, personalMainUI: { load() {} },
      readQuickMembershipStatus() {}, readOwnHistoryPreview() {},
      window: { location: { replace: (url) => navigated.push(url) } },
    });
    assert.deepEqual(navigated, expected ? ["/my-mmd/membership"] : []);
  }
  for (const suffix of ["?intent=status&campaign=care_back", "?intent=status&return_to=https://example.com", "?intent=renew"]) {
    const unrelated = await worker.fetch(new Request(origin + "/member/liff" + suffix), env);
    assert.doesNotMatch(await unrelated.text(), /mmd-production-next-lv-return/);
  }
});

test("Gateway recovers a final compatible renewal shell and preserves CSP and existing session", async () => {
  const request = new Request(origin + "/member/liff?intent=renew&world=private");
  const source = handleLiffMemberShell(request, oldLiff);
  const csp = source.headers.get("content-security-policy");
  const headers = new Headers(source.headers);
  headers.set("x-mmd-renewal-ui", "shell-contract-mismatch");
  headers.set("set-cookie", cookie + "; Secure; Path=/; HttpOnly");
  const base = await source.text();
  const result = await worker.fetch(request, {
    MEMBER_PAGES_WORKER: { fetch: () => new Response(base, { headers }) },
  });
  const html = await result.text();
  assert.equal(result.headers.get("x-mmd-renewal-ui"), "my-mmd-renewal-atelier-v2");
  assert.equal(result.headers.get("content-security-policy"), csp);
  assert.equal(result.headers.get("set-cookie"), cookie + "; Secure; Path=/; HttpOnly");
  assert.match(html, /"liffId":"2010862595-yT4DCEMc"/);
  assert.equal((html.match(/id="renewal-card"/g) || []).length, 1);
  assert.match(html, /fetcher: memberApiFetch/);
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) if (match[1].trim()) new Function(match[1]);

  const incompatible = await worker.fetch(request, {
    MEMBER_PAGES_WORKER: { fetch: () => new Response(base.replace("function loadRenewalCard()", "function drifted()"), { headers }) },
  });
  assert.equal(incompatible.headers.get("x-mmd-renewal-ui"), "shell-contract-mismatch");
  assert.doesNotMatch(await incompatible.text(), /data-renewal-version/);
});
