import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import worker from "../src/index.js";

const BACKUP_ID = "2011691294-GCxAQ2yW";
const PRIMARY_ID = "2010862595-yT4DCEMc";

const shellHtml = `<!doctype html><html lang="th"><head><style>.card{display:block}</style></head><body><main>
<div id="message"></div><div id="actions" class="actions" aria-label="ตัวเลือก"></div>
<script>const CONFIG={"liffId":"${PRIMARY_ID}","startEndpoint":"/member/api/liff/start","profileEndpoint":"/member/api/liff/profile"};
const endpoint="/member/api/liff/intent"; const target="/my-mmd/";</script>
</main></body></html>`;

function runtime(handler, overrides = {}) {
  return {
    LINE_LIFF_BACKUP_ID: BACKUP_ID,
    MEMBER_PAGES_WORKER: { fetch: handler },
    ...overrides,
  };
}

test("backup shell uses a second LIFF id, backup APIs, and all membership lanes", async () => {
  const calls = [];
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/liff-backup?intent=status&lang=th"), runtime(async (request) => {
    calls.push(request.url);
    return new Response(shellHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
  }));
  const html = await response.text();

  assert.deepEqual(calls, ["https://mmdbkk.com/member/liff?intent=status&lang=th"]);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-mmd-route-owner"), "my-mmd-standby-worker");
  assert.equal(response.headers.get("x-mmd-upstream-service"), "member-pages-worker");
  assert.equal(response.headers.get("x-mmd-standby-authority"), "canonical-shared");
  assert.match(html, new RegExp(BACKUP_ID));
  assert.doesNotMatch(html, new RegExp(PRIMARY_ID));
  assert.match(html, /\/member\/api\/liff-backup\/start/);
  assert.match(html, /\/member\/api\/liff-backup\/profile/);
  assert.match(html, /\/pay\/membership\?source=line&amp;entry=standby/);
  assert.match(html, /\/sigil\/member\/membership\?source=line&amp;intent=signup&amp;entry=standby/);
  assert.match(html, /\/sigil\/member\/membership\?source=line&amp;intent=renew&amp;entry=standby/);
  assert.match(html, /data-mmd-standby="warm-v1"/);
});

test("LIFF API mapping preserves method, body, cookie, Set-Cookie and rewrites server actions", async () => {
  const calls = [];
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff-backup/intent?source=test", {
    method: "POST",
    headers: {
      cookie: "__Host-mmd_liff_session=current",
      "content-type": "application/json",
      origin: "https://mmdbkk.com",
    },
    body: JSON.stringify({ liff_intent: "renew" }),
  }), runtime(async (request) => {
    calls.push({
      url: request.url,
      method: request.method,
      cookie: request.headers.get("cookie"),
      body: await request.text(),
    });
    return Response.json({
      ok: true,
      data: { screen: { actions: [{ id: "renew", endpoint: "/member/api/liff/intent" }] } },
    }, {
      headers: { "set-cookie": "__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/; SameSite=Strict" },
    });
  }));
  const payload = await response.json();

  assert.deepEqual(calls, [{
    url: "https://mmdbkk.com/member/api/liff/intent?source=test",
    method: "POST",
    cookie: "__Host-mmd_liff_session=current",
    body: JSON.stringify({ liff_intent: "renew" }),
  }]);
  assert.equal(payload.data.screen.actions[0].endpoint, "/member/api/liff-backup/intent");
  assert.match(response.headers.get("set-cookie") || "", /rotated/);
});

test("member app and payment status reads map to canonical service routes", async () => {
  const calls = [];
  const env = runtime(async (request) => {
    calls.push(request.url);
    return Response.json({ ok: false, error: { code: "LIFF_SESSION_REQUIRED" } }, { status: 401 });
  });

  const app = await worker.fetch(new Request("https://www.mmdbkk.com/api/member-backup/app/points"), env);
  const payments = await worker.fetch(new Request("https://www.mmdbkk.com/v1/member-backup/payments"), env);

  assert.equal(app.status, 401);
  assert.equal(payments.status, 401);
  assert.deepEqual(calls, [
    "https://www.mmdbkk.com/api/member/app/points",
    "https://www.mmdbkk.com/v1/member/payments",
  ]);
});

test("backup browser routes lead to the backup LIFF endpoint and bounded view", async () => {
  const response = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup/history?lang=zh&unsafe=drop"), {});
  const location = new URL(response.headers.get("location"));
  assert.equal(response.status, 302);
  assert.equal(location.pathname, "/member/liff-backup");
  assert.equal(location.searchParams.get("intent"), "status");
  assert.equal(location.searchParams.get("view"), "history");
  assert.equal(location.searchParams.get("lang"), "zh");
  assert.equal(location.searchParams.has("unsafe"), false);
});

test("backup shell fails closed until a real second LIFF id is configured", async () => {
  let calls = 0;
  const response = await worker.fetch(new Request("https://www.mmdbkk.com/member/liff-backup"), runtime(async () => {
    calls += 1;
    return new Response(shellHtml, { headers: { "content-type": "text/html" } });
  }, { LINE_LIFF_BACKUP_ID: "__SET_ME__" }));
  const payload = await response.json();

  assert.equal(response.status, 503);
  assert.equal(payload.error.code, "STANDBY_LIFF_NOT_CONFIGURED");
  assert.equal(calls, 0);
});

test("health requires the backup id, service binding and canonical anonymous-session boundary", async () => {
  const healthy = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup/health"), runtime(async (request) => {
    assert.equal(new URL(request.url).pathname, "/member/api/liff/status");
    return Response.json({ ok: false, error: { code: "LIFF_SESSION_REQUIRED" } }, { status: 401 });
  }));
  assert.equal(healthy.status, 200);
  assert.equal((await healthy.json()).checks.anonymous_session_boundary, "401");

  const missing = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup/health"), {});
  assert.equal(missing.status, 503);

  const wrongBoundary = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup/health"), runtime(async () => Response.json({ ok: true })));
  assert.equal(wrongBoundary.status, 503);
});

test("standby surface is bounded and keeps UI read-only methods", async () => {
  const postUi = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup", { method: "POST" }), {});
  assert.equal(postUi.status, 405);
  assert.equal(postUi.headers.get("allow"), "GET, HEAD");

  const unknown = await worker.fetch(new Request("https://www.mmdbkk.com/webhooks/line"), {});
  assert.equal(unknown.status, 404);
});

test("backup shell routes member app reads through the backup prefix", async () => {
  const html = `<!doctype html><html><body><main><div id="actions" class="actions" aria-label="ตัวเลือก"></div>
<script>const CONFIG={"liffId":"${PRIMARY_ID}","historyEndpoint":"/api/member/app/history"};
fetch("/api/member/app/membership"); fetch("/api/member/app/history/preview");</script></main></body></html>`;
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/liff-backup?intent=status"), runtime(async () =>
    new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } })));
  const body = await response.text();
  assert.doesNotMatch(body, /\/api\/member\/app\//);
  assert.match(body, /\/api\/member-backup\/app\/membership/);
  assert.match(body, /\/api\/member-backup\/app\/history\/preview/);
});

test("www backup login keeps the registered standby path and opaque callback before forwarding", async () => {
  let calls = 0;
  const env = runtime(async (request) => {
    calls++;
    assert.equal(new URL(request.url).hostname, "mmdbkk.com");
    return new Response(shellHtml, { headers: { "content-type": "text/html" } });
  });
  const query = "?intent=status&view=points&liff.state=%3Fworld%3Dpublic%26a%3Db&state=a%2Bb%2Fc";
  for (const method of ["GET", "HEAD"]) {
    for (const path of ["/member/liff-backup", "/member/liff-backup/"]) {
      const response = await worker.fetch(new Request("https://www.mmdbkk.com" + path + query, { method }), env);
      assert.equal(response.status, 302);
      assert.equal(response.headers.get("location"), "https://mmdbkk.com/member/liff-backup" + query);
      assert.equal(response.headers.get("cache-control"), "no-store");
    }
  }
  assert.equal(calls, 0);
  const points = await worker.fetch(new Request("https://www.mmdbkk.com/my-mmd-backup/points"), env);
  const redirect = await worker.fetch(new Request(points.headers.get("location")), env);
  const final = new URL(redirect.headers.get("location"));
  assert.equal(final.href, "https://mmdbkk.com/member/liff-backup?intent=status&view=points");
  const response = await worker.fetch(new Request(final), env);
  assert.equal(response.status, 200);
  assert.match(await response.text(), new RegExp(BACKUP_ID));
  assert.equal(calls, 1);
});

test("the initial points view and the points button render the local panel", async () => {
  const source = `function showView(view) {
    if (view === "points") {
      window.location.assign(CANONICAL_POINTS_PATH);
      return;
    }
    return document.getElementById(view);
  }`;
  const html = shellHtml.replace("</body>", '<section id="points"></section><script>' + source + '</script></body>');
  const env = runtime(async () => new Response(html, { headers: { "content-type": "text/html" } }));
  const response = await worker.fetch(new Request("https://mmdbkk.com/member/liff-backup?intent=status&view=points"), env);
  const body = await response.text();
  const script = body.match(/<script>(function showView[\s\S]*?)<\/script>/)[1];
  const pointPanel = {};
  const doc = { getElementById: id => id === "points" ? pointPanel : null };
  const context = vm.createContext({ document: doc });
  vm.runInContext(script, context);
  assert.equal(context.showView("points"), pointPanel);
  assert.match(body, /id="points"/);
});
