import test from "node:test";
import assert from "node:assert/strict";
import { offeredPromotion } from "../src/care-back-one-plus-one-offer.js";

const line = "U" + "a".repeat(32), session = { line_user_id: line, member_id: "mem_1" };
const promotion = { code: "reconfirmed_care_back_private_premium_2026", bonus_years: 1 };
const now = new Date("2026-12-24T05:00:00Z");
function environment(rows, { status = 200, joined = "" } = {}) {
  const reads = [];
  return { reads, AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "appTest", AIRTABLE_HTTP: { fetch: async request => {
    assert.equal(request.method, "GET");
    const url = new URL(request.url); reads.push(url);
    if (status !== 200) return new Response("", { status });
    return Response.json({ records: url.pathname.endsWith("tblgWc5VRon5o8Mhk")
      ? [{ id: "recMember", fields: { member_id: "mem_1", "Date Joined": joined } }] : rows.map(fields => ({ id: "recTerm", fields })) });
  } } };
}

test("the quote shows 1+1 to a member who may have it and hides it after an earlier 1+1", async () => {
  assert.equal(await offeredPromotion(environment([{ start_at: "2025-01-01" }]), session, promotion, now), promotion);
  assert.equal(await offeredPromotion(environment([{ start_at: "2025-01-01", membership_term: "1_year_plus_1_year" }]), session, promotion, now), null);
  assert.equal(await offeredPromotion(environment([{ start_at: "2026-10-05" }], { joined: "2026-10-05" }), session, promotion, now), null);
});

test("unreadable records show no bonus instead of promising one", async () => {
  assert.equal(await offeredPromotion(environment([], { status: 500 }), session, promotion, now), null);
  assert.equal(await offeredPromotion({}, session, promotion, now), null);
  assert.equal(await offeredPromotion(environment([]), { line_user_id: "bad\"id" }, promotion, now), null);
});

test("other promotions and earlier quotes need no record read", async () => {
  const env = environment([]), other = { code: "reconfirmed_care_back_private_standard_2026", bonus_days: 180 };
  assert.equal(await offeredPromotion(env, session, other, now), other);
  assert.equal(await offeredPromotion(env, session, promotion, new Date("2026-12-02T16:00:00Z")), promotion);
  assert.equal(await offeredPromotion(env, session, null, now), null);
  assert.equal(env.reads.length, 0);
});
