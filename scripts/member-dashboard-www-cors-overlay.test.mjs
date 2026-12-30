import assert from "node:assert/strict";
import test from "node:test";
import { applyOverlay } from "./member-dashboard-www-cors-overlay.mjs";

// Function text as read from Production on 2026-12-26 (version add99c15).
const LIVE = `var WORKER_NAME2 = "member-dashboard-chat-worker";
var MEMBER_DASHBOARD_API_PATHS = /* @__PURE__ */ new Set(["/api/member/dashboard", "/api/member/dashboard/"]);
async function handleMemberLiffFrontGate(request, env) {
  if (!env.MEMBER_PAGES_WORKER?.fetch) {
    return json4({ ok: false }, 503);
  }
  const upstreamRequest = new Request(request.url, request);
  const upstreamResponse = await env.MEMBER_PAGES_WORKER.fetch(upstreamRequest);
  const headers = new Headers(upstreamResponse.headers);
  headers.set("x-mmd-worker", WORKER_NAME2);
  headers.set("x-mmd-route-owner", WORKER_NAME2);
  headers.set("x-mmd-upstream-service", "member-pages-worker");
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers
  });
}
`;
const env = { MEMBER_PAGES_WORKER: { fetch: async () => Response.json({ ok: true }, { headers: { vary: "Cookie" } }) } };
const load = (code) => new Function(`${code}; return handleMemberLiffFrontGate;`)();
const get = (fn, path, origin) => fn(new Request(`https://mmdbkk.com${path}`, { headers: { origin } }), env);

test("the live front gate gains exactly the www dashboard read", async () => {
  const before = load(LIVE), after = load(applyOverlay(LIVE));
  assert.equal((await get(before, "/api/member/dashboard", "https://www.mmdbkk.com")).headers.get("access-control-allow-credentials"), null);
  const ok = await get(after, "/api/member/dashboard", "https://www.mmdbkk.com");
  assert.equal(ok.headers.get("access-control-allow-credentials"), "true");
  assert.equal(ok.headers.get("vary"), "Cookie, Origin");
  for (const [path, origin] of [["/api/member/dashboard", "https://evil.test"], ["/member/api/liff/profile", "https://www.mmdbkk.com"]]) {
    assert.deepEqual([...(await get(after, path, origin)).headers], [...(await get(before, path, origin)).headers]);
  }
});

test("drift or a second run stops before writing", () => {
  const once = applyOverlay(LIVE);
  assert.throws(() => applyOverlay(once), /already applied/);
  assert.throws(() => applyOverlay(LIVE.replace("statusText: upstreamResponse", "x: upstreamResponse").replace("(upstreamResponse.body, {", "(null, {")), /anchor drift/);
  assert.throws(() => applyOverlay(LIVE + LIVE), /front gate drift/);
});
