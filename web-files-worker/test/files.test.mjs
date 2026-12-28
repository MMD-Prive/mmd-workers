import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { posix } from "node:path";

const root = new URL("../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", root)));
const read = (url) => readFileSync(new URL(`public${url}`, root));
const text = manifest.files.filter((f) => /\.(m?js|css)$/.test(f.url));

test("every file matches its recorded hash and integrity value", () => {
  for (const f of manifest.files) {
    const body = read(f.url);
    assert.equal(createHash("sha256").update(body).digest("hex"), f.sha256, f.url);
    assert.equal(`sha384-${createHash("sha384").update(body).digest("base64")}`, f.integrity, f.url);
  }
});

test("nothing is published that the manifest does not list", () => {
  const found = readdirSync(new URL("public/", root), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => e.name).filter((n) => n !== "_headers");
  assert.equal(found.length, manifest.files.length);
});

test("no file still loads from the repository", () => {
  for (const f of text) assert.doesNotMatch(read(f.url).toString(), /(jsdelivr\.net\/gh|usercontent\.com|githack\.com)\/[\w-]+\/mmd-workers/i, f.url);
});

test("relative files and files on this host exist", () => {
  let checked = 0;
  for (const f of text) {
    const body = read(f.url).toString();
    const wanted = [...body.matchAll(/https:\/\/webfiles\.mmdbkk\.com(\/[^"'`\s)]+)/g)].map((m) => m[1]);
    if (/\.(mjs|css)$/.test(f.url)) {
      for (const m of body.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)|url\(\s*['"]?(?!data:|https?:|#)([^'")]+)/g)) wanted.push(posix.join(posix.dirname(f.url), m[1] || m[2]));
    }
    if (body.includes("currentScript")) {
      for (const m of body.matchAll(/new URL\("(?:\.\/)?(assets\/[^"]+)"/g)) wanted.push(posix.join(posix.dirname(f.url), m[1]));
    }
    for (const url of wanted) { checked += 1; assert.ok(existsSync(new URL(`public${url}`, root)), `${f.url} -> ${url}`); }
  }
  assert.ok(checked >= 15, `only ${checked} links checked`);
});
