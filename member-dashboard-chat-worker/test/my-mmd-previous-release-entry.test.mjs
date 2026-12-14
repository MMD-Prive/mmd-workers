import assert from "node:assert/strict";
import test from "node:test";
import { routeProductionNextLv } from "../src/my-mmd-production-next-lv.js";

const previous = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";
const release = "d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45";
const oldMount = "/my-mmd/_vfinal/" + previous + "/";
const newMount = "/my-mmd/_vfinal/" + release + "/";
const cookie = "__Host-mmd_liff_session=synthetic-navigation-only";

function request(path, options = {}) {
  const headers = new Headers();
  if (options.cookie !== "") headers.set("cookie", options.cookie ?? cookie);
  return new Request("https://" + (options.host ?? "mmdbkk.com") + path, {
    method: options.method ?? "GET", headers,
  });
}

function fixture(overrides = {}) {
  const calls = [];
  const env = {
    MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "true",
    MY_MMD_VFINAL_PREVIEW_RELEASE: release,
    MY_MMD_VFINAL_PREVIEW_ORIGIN: { async fetch(upstream) {
      calls.push(upstream);
      const page = ["/", "/membership"].includes(new URL(upstream.url).pathname);
      return new Response(upstream.method === "HEAD" ? null : page ? "<main>existing shell</main>" : "static-bytes", {
        headers: {
          "content-type": page ? "text/html; charset=utf-8" : "text/javascript",
          "x-mmd-next-lv-release": release,
        },
      });
    } },
    ...overrides,
  };
  return { env, calls };
}

test("previous HTML entries preserve deep links and the existing coupon validator still decides the new request", async () => {
  for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
    for (const [file, query] of [
      ["_home", "?view=network-error"],
      ["_home", "?view=history&world=my_mmd"],
      ["_membership", "?view=membership&lang=th"],
      ["_home", "?view=booking&ref=unit%2Freceipt%26value"],
    ]) {
      const { env, calls } = fixture();
      const response = await routeProductionNextLv(request(oldMount + file + query, { host }), env);
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("location"), newMount + file + query);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(calls.length, 0);
    }
  }
  for (const [query, expectedStatus] of [
    ["?view=coupon&ref=cb90-" + "a".repeat(64), 200],
    ["?view=coupon&ref=cb90-invalid", 400],
    ["?view=coupon&ref=cb90-" + "a".repeat(64) + "&unexpected=1", 400],
  ]) {
    const { env, calls } = fixture();
    const response = await routeProductionNextLv(request(oldMount + "_home" + query), env);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), newMount + "_home" + query);
    assert.equal(calls.length, 0);
    const followed = await routeProductionNextLv(request(response.headers.get("location")), env);
    assert.equal(followed.status, expectedStatus);
    assert.equal(calls.length, expectedStatus === 200 ? 1 : 0);
  }
});

test("previous entries require the same navigation cookie and retain the existing LINE entrance", async () => {
  for (const [file, target] of [
    ["_home", "/member/liff?intent=status"],
    ["_membership", "/member/liff?intent=status&view=membership"],
  ]) {
    for (const noSession of ["", "mmd_care_back_wish_link=stale"]) {
      const { env, calls } = fixture();
      const response = await routeProductionNextLv(request(oldMount + file + "?view=network-error", { cookie: noSession }), env);
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("location"), target);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(calls.length, 0);
    }
  }
});

test("previous aliases retain the production host, method, feature and paired origin guards", async () => {
  const { env, calls } = fixture();
  assert.equal(await routeProductionNextLv(request(oldMount + "_home", { host: "unit.invalid" }), env), null);
  const post = await routeProductionNextLv(request(oldMount + "_home", { method: "POST" }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  const head = await routeProductionNextLv(request(oldMount + "_membership", { method: "HEAD" }), env);
  assert.equal(head.status, 303);
  assert.equal(head.headers.get("location"), newMount + "_membership");
  assert.equal(calls.length, 0);
  for (const overrides of [
    { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: "false" },
    { MY_MMD_VFINAL_PREVIEW_RELEASE: previous },
    { MY_MMD_VFINAL_PREVIEW_RELEASE: undefined },
    { MY_MMD_VFINAL_PREVIEW_ORIGIN: undefined },
  ]) {
    const guarded = fixture(overrides);
    const response = await routeProductionNextLv(request(oldMount + "_home"), guarded.env);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("location"), null);
    assert.equal(guarded.calls.length, 0);
  }
});

test("only the two exact previous HTML entries alias; old static and unknown release URLs are not rewritten", async () => {
  const { env, calls } = fixture();
  for (const path of [
    oldMount + "_home/", oldMount + "_membership/", oldMount + "nested/_home",
    oldMount + "index.html", oldMount + "next-runtime.js", oldMount + "_home.js",
    oldMount + "%5Fhome", "/my-mmd/_vfinal/" + "b".repeat(64) + "/_home",
  ]) {
    const response = await routeProductionNextLv(request(path), env);
    assert.equal(response.status, 404, path);
    assert.equal(response.headers.get("location"), null);
  }
  assert.equal(calls.length, 0);
});

test("new entry pages and assets use the same release-checked presentation proxy without forwarding identity", async () => {
  const { env, calls } = fixture();
  for (const [file, method] of [["_home", "GET"], ["_membership", "GET"], ["next-runtime.js", "GET"], ["next-runtime.js", "HEAD"]]) {
    const response = await routeProductionNextLv(request(newMount + file, { method }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mmd-next-lv-release"), release);
    assert.equal(response.headers.get("cache-control"), file.startsWith("_") ? "private, no-store" : "public, max-age=31536000, immutable");
    if (method === "HEAD") assert.equal(await response.text(), "");
  }
  assert.deepEqual(calls.map(value => new URL(value.url).pathname), ["/", "/membership", "/next-runtime.js", "/next-runtime.js"]);
  assert.ok(calls.every(value => !value.headers.has("cookie") && !value.headers.has("authorization")));
  const mismatched = fixture({ MY_MMD_VFINAL_PREVIEW_ORIGIN: { async fetch() {
    return new Response("old shell", { headers: { "content-type": "text/html", "x-mmd-next-lv-release": previous } });
  } } });
  assert.equal((await routeProductionNextLv(request(newMount + "_home"), mismatched.env)).status, 503);
});
