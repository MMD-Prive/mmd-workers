import test from "node:test";
import assert from "node:assert/strict";
import { Script } from "node:vm";
import { wireMmsSimpleUi } from "./src/mms-admin-simple-ui.js";
import { handleMmsAdminRequest } from "./src/mms-admin-runtime.js";

const env = { ADMIN_BEARER: "fixture", MMS_WORKER: { fetch: async (r) => Response.json({ ok: true, seen: new URL(r.url).pathname, method: r.method }) } };
const go = (path, init = {}, auth = true) => handleMmsAdminRequest(new Request("https://www.mmdbkk.com" + path, { ...init, headers: { ...(auth ? { authorization: "Bearer fixture" } : {}), ...init.headers } }), env);
test("the everyday view is served with the detailed panels still present and every script parses", async () => {
  const page = await (await go("/internal/admin/mms")).text();
  assert.equal(page.match(/id="mmsSimple"/g).length, 1); assert.equal(wireMmsSimpleUi(page), page);
  for (const id of ["applications", "therapists", "prebookings", "intake", "overview"]) assert.match(page, new RegExp(`id="${id}"`));
  for (const m of page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Script(m[1]));
  assert.match(page, /var __name=function/);
});
test("sending a booking needs admin login and the same origin", async () => {
  const path = "/v1/admin/mms/prebookings/mmspre_" + "a".repeat(24) + "/offer", post = (origin) => ({ method: "POST", body: "{}", headers: { "content-type": "application/json", origin } });
  assert.equal((await go(path, {}, false)).status, 401); assert.equal((await go(path, post("https://evil.example"))).status, 403); assert.equal((await go(path, { method: "DELETE" })).status, 405);
  const ok = await (await go(path, post("https://www.mmdbkk.com"))).json(); assert.equal(ok.seen, path.replace("/v1/admin/mms", "/internal/mms/admin")); assert.equal(ok.method, "POST");
});
