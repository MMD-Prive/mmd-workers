import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import { R5_ASSET_MANIFEST } from "../src/r5-assets-manifest.js";
import { serveR5Asset, isR5FoldPath, renderR5Shell, r5ShellResponse, R5_ASSET_PREFIX } from "../src/r5-routes.js";

test("every pinned original asset matches the approved r5 file byte for byte", async () => {
  for (const [name, asset] of Object.entries(R5_ASSET_MANIFEST)) {
    if (["r5-fold-runtime.js", "r5-original-app.js", "r5-original-runtime.js"].includes(name)) continue;
    const bytes = await readFile(new URL("../../r5/worker/assets/" + name, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), asset.sha256, name);
    assert.equal(bytes.length, asset.bytes);
  }
});

test("Fold shell has no identity data or API authority and only known paths match", () => {
  assert.equal(isR5FoldPath("/sigil/model/console/fold"), true);
  assert.equal(isR5FoldPath("/sigil/model/console/fold/job/"), true);
  for (const path of ["/sigil/model/console/folder", "/sigil/model/console/fold/profile", "/v1/model/profile"]) assert.equal(isR5FoldPath(path), false);
  const html = renderR5Shell();
  assert.match(html, /data-r5-fold-shell/);
  assert.match(html, /type="module"/);
  assert.doesNotMatch(html, /<script(?![^>]*src)[^>]*>|Set-Cookie|session_id|id_token/);
  assert.match(r5ShellResponse("GET").headers.get("content-security-policy"), /connect-src 'self'/);
  assert.equal(r5ShellResponse("GET").headers.get("cache-control"), "private, no-store");
});

test("asset service allows only pinned assets and verifies bytes before serving", async () => {
  const name = "r5-opening.js", record = R5_ASSET_MANIFEST[name];
  const bytes = await readFile(new URL("../../r5/worker/assets/" + name, import.meta.url));
  const env = { MODEL_R5_ASSETS: { get: async (key, options) => { assert.equal(key, record.key); assert.deepEqual(options, { type: "arrayBuffer" }); return bytes; } } };
  const request = new Request("https://mmdbkk.com" + R5_ASSET_PREFIX + name);
  const response = await serveR5Asset(request, env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-mmd-r5-source-sha256"), record.sha256);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal((await serveR5Asset(new Request(request.url, { method: "HEAD" }), env)).body, null);
  assert.equal((await serveR5Asset(new Request(request.url, { headers: { "if-none-match": response.headers.get("etag") } }), env)).status, 304);
  assert.equal((await serveR5Asset(request, {})).status, 503);
  assert.equal((await serveR5Asset(request, { MODEL_R5_ASSETS: { get: async () => new Uint8Array([1, 2]) } })).status, 503);
  assert.equal((await serveR5Asset(new Request(request.url + "/other"), env)).status, 404);
  assert.equal(await serveR5Asset(new Request("https://mmdbkk.com/v1/model/profile"), env), null);
  assert.equal((await serveR5Asset(new Request(request.url, { method: "POST" }), env)).status, 405);
});

test("stage CSS uses the same original file but resolves resources within the stage route", async () => {
  const name = "r5-home.css", bytes = await readFile(new URL("../../r5/worker/assets/" + name, import.meta.url));
  const assetPrefix = "/sigil/model/dashboard/r5-qa/assets/";
  const response = await serveR5Asset(new Request("https://mmdbkk.com" + assetPrefix + name), { MODEL_R5_ASSETS: { get: async () => bytes } }, { assetPrefix });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.doesNotMatch(html, /\/sigil\/model\/dashboard-assets\//);
  assert.match(html, /\/sigil\/model\/dashboard\/r5-qa\/assets\/inter-/);
  assert.equal(response.headers.get("x-mmd-r5-source-sha256"), R5_ASSET_MANIFEST[name].sha256);
});

test("original React stylesheet retains every visual rule while its fonts and wall resolve inside Stage", async () => {
  const name = "r5-original.css";
  const bytes = await readFile(new URL("../../r5/worker/assets/" + name, import.meta.url));
  const assetPrefix = "/sigil/model/dashboard/r5-qa/assets/";
  const response = await serveR5Asset(new Request("https://mmdbkk.com" + assetPrefix + name), { MODEL_R5_ASSETS: { get: async () => bytes } }, { assetPrefix });
  const css = await response.text();
  assert.equal(css, bytes.toString().replaceAll("/assets/", assetPrefix));
  assert.match(css, /url\(\/sigil\/model\/dashboard\/r5-qa\/assets\/noto-thai-thai-/);
  assert.doesNotMatch(css, /r5-qa\/sigil\/model|url\(\/assets\//);
  assert.equal(response.headers.get("x-mmd-r5-source-sha256"), R5_ASSET_MANIFEST[name].sha256);
});
