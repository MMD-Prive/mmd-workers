import test from "node:test";
import assert from "node:assert/strict";
import { enrichLineageWithPreSessionIndex } from "./src/pre-session-client-index.js";

const env = { AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture" };
test("an authoritative Per Rename collision never falls through to historical matching", async () => {
  const input = Response.json({ ok: true, manual_fallback: true, per_rename_alias_ambiguous: true, records: [], results: [], items: [] });
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("must not read another source"); };
  try { assert.equal(await enrichLineageWithPreSessionIndex(request(), input, env), input); }
  finally { globalThis.fetch = original; }
});
function fallback() {
  const old = [{ client_name: "ตั๋ว", client_id: "", confidence: 1, manual_public_only: true }];
  return new Response(JSON.stringify({ ok: true, records: old, results: old, items: old,
    no_canonical_match: true, manual_fallback: true,
    degraded_sources: ["manual_public_only_pending_reconcile"],
    lineage_warnings: ["manual_public_only_pending_reconcile"] }));
}
function request(strict = false) {
  return new Request("https://mmdbkk.com/v1/admin/clients/lineage-lookup", {
    method: "POST", body: JSON.stringify({ query: "ตั๋ว", canonical_only: strict }),
  });
}
test("unconfirmed LINE renames are not a search source", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async input => {
    assert.ok(!String(input).includes("tblkJST2MefkSZ43i"), "the rename inventory is not read");
    return Response.json({ records: [] });
  };
  try {
    const body = await (await enrichLineageWithPreSessionIndex(request(), fallback(), env)).json();
    assert.deepEqual(body.results, []);
  } finally { globalThis.fetch = original; }
});
test("empty source response clears all stale result aliases without an outage warning", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ records: [] });
  try {
    const body = await (await enrichLineageWithPreSessionIndex(request(), fallback(), env)).json();
    assert.deepEqual(body.results, []);
    assert.deepEqual(body.records, []);
    assert.deepEqual(body.items, []);
    assert.deepEqual(body.degraded_sources, []);
    assert.equal(body.count, 0);
  } finally { globalThis.fetch = original; }
});
