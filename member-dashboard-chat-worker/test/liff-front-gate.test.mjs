import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import worker from "../src/index.js";

test("LIFF front gate transparently forwards the request through the service binding", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push({
          url: request.url,
          method: request.method,
          contentType: request.headers.get("content-type"),
          cookie: request.headers.get("cookie"),
          body: await request.json(),
        });
        return new Response(JSON.stringify({ ok: true }), {
          status: 201,
          statusText: "Created",
          headers: {
            "content-type": "application/json; charset=utf-8",
            "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/; SameSite=Lax",
            "x-mmd-worker": "member-pages-worker",
          },
        });
      },
    },
  };

  const response = await worker.fetch(new Request("https://www.mmdbkk.com/member/api/liff/start?t=continuity", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "__Host-mmd_liff_session=current",
    },
    body: JSON.stringify({ id_token: "test" }),
  }), env);

  assert.deepEqual(calls, [{
    url: "https://www.mmdbkk.com/member/api/liff/start?t=continuity",
    method: "POST",
    contentType: "application/json",
    cookie: "__Host-mmd_liff_session=current",
    body: { id_token: "test" },
  }]);
  assert.equal(response.status, 201);
  assert.equal(response.statusText, "Created");
  assert.deepEqual(await response.json(), { ok: true });
  assert.match(response.headers.get("set-cookie"), /__Host-mmd_liff_session=rotated/);
  assert.equal(response.headers.get("x-mmd-worker"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-route-owner"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-upstream-service"), "member-pages-worker");
});

test("member dashboard API front gate forwards only to member-pages-worker", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push({
          url: request.url,
          method: request.method,
          cookie: request.headers.get("cookie"),
        });
        return Response.json({ ok: true, data: { dashboard_state: "checking" } }, {
          headers: { "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/; SameSite=Strict" },
        });
      },
    },
  };

  const response = await worker.fetch(new Request("https://www.mmdbkk.com/api/member/dashboard?t=abc&unsafe=x", {
    headers: { cookie: "__Host-mmd_liff_session=current" },
  }), env);

  assert.deepEqual(calls, [{
    url: "https://www.mmdbkk.com/api/member/dashboard?t=abc&unsafe=x",
    method: "GET",
    cookie: "__Host-mmd_liff_session=current",
  }]);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.dashboard_state, "checking");
  assert.equal(response.headers.get("x-mmd-worker"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-route-owner"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-upstream-service"), "member-pages-worker");
});

test("member payments BFF front gate is same-origin and delegates only to member-pages-worker", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push({
          url: request.url,
          method: request.method,
          cookie: request.headers.get("cookie"),
        });
        return Response.json({
          ok: true,
          authority: "member-pages-worker",
          money_authority: "payments-worker",
          records: [],
        }, {
          headers: {
            "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/; SameSite=Strict",
            "x-mmd-member-payments-bff": "v1",
          },
        });
      },
    },
  };

  const response = await worker.fetch(new Request("https://mmdbkk.com/v1/member/payments", {
    headers: { cookie: "__Host-mmd_liff_session=current" },
  }), env);
  const payload = await response.json();

  assert.deepEqual(calls, [{
    url: "https://mmdbkk.com/v1/member/payments",
    method: "GET",
    cookie: "__Host-mmd_liff_session=current",
  }]);
  assert.equal(response.status, 200);
  assert.equal(payload.money_authority, "payments-worker");
  assert.equal(response.headers.get("x-mmd-worker"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-route-owner"), "member-dashboard-chat-worker");
  assert.equal(response.headers.get("x-mmd-upstream-service"), "member-pages-worker");
  assert.equal(response.headers.get("x-mmd-member-payments-bff"), "v1");
  assert.match(response.headers.get("set-cookie") || "", /rotated/);
});

test("MMS member API uses the same trusted member-pages front gate", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push({ url: request.url, method: request.method, cookie: request.headers.get("cookie") });
        return Response.json({ ok: true, data: { matches: [] } }, {
          headers: { "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/" },
        });
      },
    },
  };
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/mms/match", {
    method: "POST",
    headers: { cookie: "__Host-mmd_liff_session=current", "content-type": "application/json" },
    body: JSON.stringify({ recipient_gender: "male", zone: "sukhumvit", skills: ["thai_massage"] }),
  }), env);

  assert.equal(response.status, 200);
  assert.equal(calls[0].url, "https://mmdbkk.com/member/api/liff/mms/match");
  assert.equal(calls[0].cookie, "__Host-mmd_liff_session=current");
  assert.equal(response.headers.get("x-mmd-upstream-service"), "member-pages-worker");
  assert.match(response.headers.get("set-cookie") || "", /rotated/);
});

test("LIFF front gate fails closed when the service binding is missing", async () => {
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/status"), {});

  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "LIFF_UPSTREAM_NOT_CONFIGURED");
});

test("same-site LIFF shell is owned by the front gate on apex and www", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push(request.url);
        return new Response("<!doctype html><title>MMD</title>", { status: 200, headers: { "content-type": "text/html" } });
      },
    },
  };
  const shellUrls = [
    "https://mmdbkk.com/member/liff?intent=status&view=points",
    "https://www.mmdbkk.com/member/liff?intent=promo&campaign=care_back&view=care_back",
  ];

  const shells = await Promise.all(shellUrls.map((url) => worker.fetch(new Request(url), env)));
  const nearby = await worker.fetch(new Request("https://mmdbkk.com/member/liff-admin"), env);

  for (const shell of shells) {
    assert.equal(shell.status, 200);
    assert.match(shell.headers.get("content-type") || "", /^text\/html/);
    assert.equal(shell.headers.get("x-mmd-route-owner"), "member-dashboard-chat-worker");
  }
  assert.deepEqual(calls, shellUrls);
  assert.equal(nearby.status, 404);
});

test("wrangler claims query-capable LIFF shell routes on apex and www", async () => {
  const wrangler = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  const routes = [
    "mmdbkk.com/member/liff*",
    "www.mmdbkk.com/member/liff*",
    "mmdbkk.com/api/member/dashboard*",
    "www.mmdbkk.com/api/member/dashboard*",
    "mmdbkk.com/v1/member/payments*",
    "www.mmdbkk.com/v1/member/payments*",
  ];

  for (const route of routes) {
    assert.ok(wrangler.includes(`pattern = "${route}"`), `missing Worker route: ${route}`);
  }
});

test("guarded CARE BACK state and wish APIs remain service-bound through the LIFF front gate", async () => {
  const calls = [];
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch(request) {
        calls.push({
          path: new URL(request.url).pathname,
          method: request.method,
          cookie: request.headers.get("cookie"),
          body: request.method === "POST" ? await request.json() : null,
        });
        return Response.json({ ok: true }, {
          headers: { "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/; SameSite=Strict" },
        });
      },
    },
  };
  const cookie = "__Host-mmd_liff_session=current";
  const state = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/care-back/state", {
    method: "GET",
    headers: { cookie },
  }), env);
  const wish = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/care-back/wish", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ wish_text: "สุขสันต์ปีที่หกครับ", request_id: "req_1234567890abcdef" }),
  }), env);

  assert.deepEqual(calls, [
    { path: "/member/api/liff/care-back/state", method: "GET", cookie, body: null },
    { path: "/member/api/liff/care-back/wish", method: "POST", cookie, body: { wish_text: "สุขสันต์ปีที่หกครับ", request_id: "req_1234567890abcdef" } },
  ]);
  assert.equal(state.status, 200);
  assert.equal(wish.status, 200);
  assert.match(wish.headers.get("set-cookie") || "", /SameSite=Strict/);
  assert.equal(wish.headers.get("x-mmd-route-owner"), "member-dashboard-chat-worker");
});

test("legacy Care Back stays outside the LIFF front gate", async () => {
  let calls = 0;
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch() {
        calls += 1;
        return new Response(JSON.stringify({ ok: true }));
      },
    },
  };

  const response = await worker.fetch(new Request("https://www.mmdbkk.com/api/care-back-wish", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wish: "สุขสันต์ปีที่หกครับ", campaign: "6-years-care-back" }),
  }), env);

  assert.equal(response.status, 404);
  assert.equal(calls, 0);
  assert.deepEqual(await response.json(), { ok: false, error: "not_found" });
});

test("nearby non-LIFF paths do not enter the LIFF front gate", async () => {
  let calls = 0;
  const env = {
    MEMBER_PAGES_WORKER: {
      async fetch() {
        calls += 1;
        return new Response(null, { status: 204 });
      },
    },
  };

  const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff-status"), env);

  assert.equal(response.status, 404);
  assert.equal(calls, 0);
});

test("CARE BACK renewal GET reaches the existing authenticated member payments handler", async () => {
  const url = "https://mmdbkk.com/v1/member/payments/care-back-renewal";
  let calls=0;
  const response = await worker.fetch(new Request(url,{headers:{cookie:"__Host-mmd_liff_session=fixture"}}), {
    MEMBER_PAGES_WORKER:{async fetch(request) {
      calls++;
      assert.equal(request.url,url);
      assert.equal(request.method,"GET");
      assert.equal(request.headers.get("cookie"),"__Host-mmd_liff_session=fixture");
      return Response.json({ok:false},{status:401,headers:{"cache-control":"no-store"}});
    }},
  });
  assert.equal(calls,1);
  assert.equal(response.status,401);
  assert.equal(response.headers.get("cache-control"),"no-store");
});

test("only the www dashboard page may read the member dashboard with cookies", async () => {
  const env = { MEMBER_PAGES_WORKER: { fetch: async () => Response.json({ ok: false }, { status: 401, headers: { "set-cookie": "a=b" } }) } };
  const read = (path, origin, method = "GET") => worker.fetch(new Request(`https://mmdbkk.com${path}`, { method, headers: origin ? { origin } : {} }), env);
  const allowed = await read("/api/member/dashboard", "https://www.mmdbkk.com");
  assert.equal(allowed.status, 401);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://www.mmdbkk.com");
  assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");
  assert.match(allowed.headers.get("vary"), /Origin/);
  assert.equal(allowed.headers.get("set-cookie"), "a=b");
  for (const [path, origin, method] of [
    ["/api/member/dashboard", "https://mmdprive.webflow.io"],
    ["/api/member/dashboard", "https://www.mmdbkk.com.evil.test"],
    ["/api/member/dashboard", "null"],
    ["/api/member/dashboard", ""],
    ["/api/member/dashboard", "https://www.mmdbkk.com", "POST"],
    ["/member/api/liff/profile", "https://www.mmdbkk.com"],
    ["/v1/member/payments", "https://www.mmdbkk.com"],
  ]) assert.equal((await read(path, origin, method)).headers.get("access-control-allow-credentials"), null, `${method || "GET"} ${path} ${origin}`);
});
