import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "./src/admin-login-hero-worker.js";
import { createCredentialBoundAdminSession } from "./src/credential-bound-admin-session.js";
import { OA_QA_PATH } from "./src/kenji-oa-3545-qa.mjs";

const hosts = ["mmdbkk.com", "www.mmdbkk.com"];
const env = { ADMIN_LOGIN_CREDENTIAL: "qa-route-fixture-only" };
const wrangler = await readFile(new URL("./wrangler.toml", import.meta.url), "utf8");
const deploy = await readFile(new URL("../.github/workflows/deploy-admin-worker.yml", import.meta.url), "utf8");

async function session(host, role = "owner") {
  const request = new Request(`https://${host}/internal/admin/kenji?view=qa`);
  const token = await createCredentialBoundAdminSession(request, { id: "qa-route-owner", role }, env);
  return `mmd_admin_gate_v1=${token}`;
}

test("Kenji QA page and API are included in deploy ingress for both hosts", () => {
  for (const host of hosts) {
    assert.ok(wrangler.includes(`pattern = "${host}/internal/admin/kenji*"`));
    assert.ok(wrangler.includes(`pattern = "${host}${OA_QA_PATH}"`));
  }
  assert.ok(deploy.includes('"/internal/admin/kenji*"'));
  assert.ok(deploy.includes(`"${OA_QA_PATH}"`));
  assert.doesNotMatch(wrangler, /pattern = "(?:www\.)?mmdbkk\.com\/v1\/admin\/kenji\/\*"/);
});

test("active entrypoint rejects signed-out QA and preserves the QA login return", async () => {
  for (const host of hosts) {
    const page = await worker.fetch(new Request(`https://${host}/internal/admin/kenji?view=qa`), env, {});
    assert.equal(page.status, 303);
    const login = new URL(page.headers.get("location"));
    assert.equal(login.pathname, "/internal/admin/login");
    assert.equal(login.searchParams.get("next"), "/internal/admin/kenji?view=qa");
    const api = await worker.fetch(new Request(`https://${host}${OA_QA_PATH}`), env, {});
    assert.equal(api.status, 401);
    assert.equal((await api.json()).error, "unauthorized");
  }
});

test("active entrypoint reaches source QA with an owner session without external calls", async (t) => {
  let externalCalls = 0;
  t.mock.method(globalThis, "fetch", async () => { externalCalls += 1; throw new Error("unexpected external request"); });
  for (const host of hosts) {
    const Cookie = await session(host);
    const result = await worker.fetch(new Request(`https://${host}${OA_QA_PATH}`, { headers: { Cookie } }), env, {});
    assert.equal(result.status, 200);
    const data = await result.json();
    assert.equal(data.mode, "source_preview");
    assert.equal(data.send_enabled, false);
    assert.equal(data.production_write, false);
    assert.equal(data.cases.length, 13);
    assert.equal(data.cases.flatMap(item => item.checks).length, 21);
    assert.equal(result.headers.get("cache-control"), "private, no-store");

    const preview = await worker.fetch(new Request(`https://${host}${OA_QA_PATH}`, {
      method: "POST",
      headers: { Cookie, Origin: `https://${host}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "สมัครสมาชิก" }),
    }), env, {});
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).result.choice, "signup");
  }
  assert.equal(externalCalls, 0);
});

test("active entrypoint rejects other roles and cross-origin preview requests", async () => {
  const url = `https://mmdbkk.com${OA_QA_PATH}`;
  const staff = await worker.fetch(new Request(url, { headers: { Cookie: await session("mmdbkk.com", "admin") } }), env, {});
  assert.equal(staff.status, 403);
  assert.equal((await staff.json()).error, "owner_required");

  const foreign = await worker.fetch(new Request(url, {
    method: "POST",
    headers: { Cookie: await session("mmdbkk.com"), Origin: "https://example.org", "Content-Type": "application/json" },
    body: JSON.stringify({ text: "สมัครสมาชิก" }),
  }), env, {});
  assert.equal(foreign.status, 403);
  assert.equal((await foreign.json()).error, "same_origin_json_required");
});

test("active entrypoint enhances the existing QA shell after owner authentication", async () => {
  const request = new Request("https://mmdbkk.com/internal/admin/kenji?view=qa", {
    headers: { Cookie: await session("mmdbkk.com") },
  });
  const response = await worker.fetch(request, env, {});
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /mmdKenjiAdminV1/);
  assert.match(html, /kenjiOa3545Qa/);
  assert.match(response.headers.get("cache-control"), /(?:^|,\s*)no-store(?:,|$)/);
});
