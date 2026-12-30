import assert from "node:assert/strict";
import test from "node:test";
import { changePromotions, emptyPromotions } from "../shared/membership-promotions.mjs";
import { CURRENT_PROMOTIONS_PATH, paymentPromotions } from "./membership-promotions-read.js";
import worker from "./index.review-wrapper.js";
import { handleReviewedProof } from "./reviewed-proof.js";

const NOW = Date.now(), day = offset => new Date(NOW + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const doc = changePromotions(emptyPromotions(), { action: "create", name: "x", audience: "signup", package_code: "standard", bonus: { unit: "days", amount: 30 }, first_day: day(-1), last_day: day(5) },
  { now: NOW - 3 * 86400000, actor: "per", id: "pr_000000000001" });
const stored = text => ({ PAYMENT_SLIP_EVIDENCE: { get: async () => text && { etag: "1", text: async () => text } } });
const read = async env => { const r = await worker.fetch(new Request("https://payments-worker.internal" + CURRENT_PROMOTIONS_PATH), env, { waitUntil() {} }); return [r.status, await r.json()]; };

test("running promotions are readable by service binding, and a damaged schedule is an error", async () => {
  const [status, body] = await read(stored(JSON.stringify(doc)));
  assert.deepEqual([status, body.items.map(item => item.id)], [200, ["pr_000000000001"]]);
  assert.doesNotMatch(JSON.stringify(body), /per"|actor/);
  assert.deepEqual(await read(stored(null)), [200, { ok: true, items: [], prices: [], spend_rules: [] }]);
  assert.deepEqual(await read(stored("{")), [503, { ok: false, error: "promotions_unreadable" }]);
  await assert.rejects(paymentPromotions(stored("{")), { status: 503 });
});

test("approval stops before any money is recorded when the schedule cannot be read", async () => {
  const realFetch = globalThis.fetch, writes = [];
  const fields = { proof_id: "proof_1", payment_ref: "pay_1", amount_thb: 1199, paid_at: day(0), status: "pending" };
  globalThis.fetch = async (input, init = {}) => {
    if ((init.method || input.method || "GET") !== "GET") writes.push(String(input));
    return Response.json({ records: String(input.url || input).includes("tblfJfM4Sqag9zrLi") ? [{ id: "rec00000000000001", fields }] : [] });
  };
  try {
    const env = { ...stored("{"), AUTH_SERVICE_ADMIN_TO_PAYMENTS: "a", INTERNAL_TOKEN: "i", AIRTABLE_API_KEY: "k", AIRTABLE_BASE_ID: "b" };
    const request = new Request("https://payments-worker.internal/v1/internal/payments/reviewed-proof", { method: "POST", headers: { authorization: "Bearer a", "x-internal-token": "a", "content-type": "application/json" },
      body: JSON.stringify({ proof_id: "proof_1", payment_ref: "pay_1", amount_thb: 1199, payment_stage: "membership", package_code: "standard", member_email: "a@example.test", decision: "approved", source: "payment_review_console", review_actor: "per", review_reason: "checked against bank" }) });
    const response = await handleReviewedProof(request, env, null, async () => assert.fail("money must not be recorded"));
    assert.deepEqual([response.status, (await response.json()).error], [503, "promotions_unreadable"]);
    assert.deepEqual(writes, []);
  } finally { globalThis.fetch = realFetch; }
});
