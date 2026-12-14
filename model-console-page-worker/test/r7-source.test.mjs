import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { foldAssets } from "../../r5/worker/fold-job-pages.mjs";
import { R5_ASSET_MANIFEST } from "../src/r5-assets-manifest.js";

const repo = new URL("../../", import.meta.url);
const receipt = JSON.parse(await readFile(new URL("release/my-model-r7-skin/source-receipt.json", repo)));

test("R7 presentation remains byte-identical to the uploaded source archive", async () => {
  assert.equal(receipt.source_archive.sha256, "1e416a53457932b68162f7315261f380017aa679876530cb40dfe721cbfe3f85");
  assert.equal(receipt.restored_files.length, 38);
  for (const file of receipt.restored_files) {
    const bytes = await readFile(new URL(file.repository_path, repo));
    assert.equal(bytes.length, file.bytes, file.repository_path);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256, file.repository_path);
  }
});

test("the immutable asset manifest includes every resource requested by the authentic R7 renderer", () => {
  assert.ok(foldAssets.includes("r5-language.css"));
  for (const name of new Set(foldAssets)) {
    const file = receipt.restored_files.find(file => file.repository_path === "r5/worker/assets/" + name);
    assert.ok(file, name + " must originate in the uploaded R7 archive");
    assert.equal(R5_ASSET_MANIFEST[name]?.sha256, file.sha256, name);
  }
});
