import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";
import { handleFixtureRequest, LineRightsFixtureState } from "../src/line-rights-fixture-entry.mjs";
import { ownerStatus, statusPath } from "../src/line-rights-fixture-owner-read.mjs";

globalThis.crypto ||= webcrypto;

const url = "https://fixture-staging.mmdbkk.com" + statusPath;
const keyAlgorithm = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
  publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const key = await crypto.subtle.generateKey(keyAlgorithm, true, ["sign", "verify"]);
const jwk = { ...await crypto.subtle.exportKey("jwk", key.publicKey), kid: "mock" };
const now = Math.floor(Date.now() / 1000);
const fixtureEnvironment = { MMD_FIXTURE_ONLY: "true", LINE_FIXTURE_CHANNEL_ID: "2011839389",
  LINE_FIXTURE_PROVIDER_ID: "2004492377", LINE_FIXTURE_EMERGENCY_STOP: "true" };
const claims = {
  iss: "https://malemodel-bkk.cloudflareaccess.com",
  aud: ["8e7517f0dc17c0c77d6624328d8db709ee953210db7930d7a5c6f2a0c7164f4f"],
  email: "malemodel.bkk@gmail.com", sub: "synthetic-owner", iat: now - 1, exp: now + 120,
};
async function token(overrides = {}, header = {}) {
  const encode = x => Buffer.from(JSON.stringify(x)).toString("base64url");
  const data = encode({ alg: "RS256", kid: "mock", ...header }) + "." + encode({ ...claims, ...overrides });
  const signature = await crypto.subtle.sign(keyAlgorithm, key.privateKey, Buffer.from(data));
  return data + "." + Buffer.from(signature).toString("base64url");
}
const request = (jwt, target = url, method = "GET") => new Request(target, {
  method, headers: jwt ? { "cf-access-jwt-assertion": jwt } : {},
});
async function readKeys(endpoint, options) {
  assert.equal(endpoint, claims.iss + "/cdn-cgi/access/certs");
  assert.equal(options.redirect, "error");
  return Response.json({ keys: [jwk] });
}

test("fixture owner read returns only the stored boolean through the dedicated internal read", async () => {
  for (const value of [true, false, null, "false"]) {
    let reads = 0;
    const state = new LineRightsFixtureState({ storage: {
      async get(key) {
        assert.equal(key, "fixture-control");
        reads++;
        return value === null ? undefined : { line_oa_auto_reply: value, scenario: "synthetic" };
      },
      put: () => assert.fail("state must not be written"),
      transaction: () => assert.fail("state must not be written"),
    } }, {});
    const env = { ...fixtureEnvironment, KENJI_MODEL_DEDUPE: {
      idFromName(name) {
        assert.equal(name, "fixture-owner-state-v1");
        return name;
      },
      get: () => ({ fetch: async req => {
        assert.equal(new URL(req.url).pathname, "/fixture/read-auto-reply-status");
        assert.equal(req.method, "GET");
        return state.fetch(req);
      } }),
    } };
    const reply = await handleFixtureRequest(request(await token()), env, {
      accessKeys: readKeys, line: () => assert.fail("LINE sender must not run"),
    });
    assert.equal(reply.status, typeof value === "boolean" ? 200 : 503);
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.deepEqual(await reply.json(), typeof value === "boolean" ? { line_oa_auto_reply: value } : { ok: false });
    assert.equal(reads, 1);
  }
});

test("rejects invalid identity, signature, host and method before touching storage", async () => {
  const valid = await token();
  const [head, body, sig] = valid.split(".");
  const badSig = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  const cases = [
    [request(), 403], [request(await token({ exp: now - 1 })), 403],
    [request(await token({ aud: ["wrong"] })), 403], [request(await token({ iss: "https://wrong.example" })), 403],
    [request(await token({ email: "other@example.com" })), 403],
    [request(await token({}, { alg: "none" })), 403], [request([head, body, badSig].join(".")), 403],
    [request(valid, "https://fixture.workers.dev" + statusPath), 404], [request(valid, url, "POST"), 404],
  ];
  for (const [req, expected] of cases) {
    let attempted = 0;
    const response = await handleFixtureRequest(req, {
      ...fixtureEnvironment,
      get KENJI_MODEL_DEDUPE() { attempted++; throw new Error("unexpected state access"); },
    }, { accessKeys: readKeys, line: () => assert.fail("LINE sender must not run") });
    assert.equal(response.status, expected);
    assert.equal(attempted, 0);
  }
  assert.equal((await ownerStatus(request(valid), () => assert.fail("storage must not run"),
    async () => Response.error())).status, 403);
  assert.equal((await ownerStatus(request(valid), () => { throw new Error("storage unavailable"); }, readKeys)).status, 503);
});
