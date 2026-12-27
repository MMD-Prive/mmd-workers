import test from "node:test";
import assert from "node:assert/strict";
import { withCareBackQuote } from "../src/care-back-renewal-quote.js";

const line = "U" + "a".repeat(32), now = Date.parse("2026-12-24T05:00:00Z"), CHAT = "https://member-pages-worker.internal/__internal/kenji/member-truth";
function environment(rows, { status = 200, joined = "", promotions = 200 } = {}) {
  const reads = [];
  return { reads, AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "appTest",
    PAYMENTS_WORKER: { fetch: async () => promotions === 200 ? Response.json({ ok: true, items: [], prices: [] }) : new Response("", { status: promotions }) },
    AIRTABLE_HTTP: { fetch: async request => {
      assert.equal(request.method, "GET");
      const url = new URL(request.url); reads.push(url);
      if (status !== 200) return new Response("", { status });
      return Response.json({ records: url.pathname.endsWith("tblgWc5VRon5o8Mhk")
        ? [{ id: "recMember", fields: { member_id: "mem_1", "Date Joined": joined } }] : rows.map(fields => ({ id: "recTerm", fields })) });
    } } };
}
const truth = (renewal = {}) => ({ ok: true, membership: { expire_at: "2027-01-15T00:00:00Z" },
  renewal: { status: "ready", package_code: "premium", price_rule: "active_advance_premium", promotion: { bonus_years: 1 }, ...renewal } });
async function chat(env, payload = truth(), at = now) {
  const request = new Request(CHAT, { method: "POST", body: JSON.stringify({ line_user_id: line, intent: "membership_renewal" }) });
  // Like the real handler, reads the request body itself.
  const response = await withCareBackQuote(request, env, async () => { await request.json(); return Response.json(payload); }, at);
  return (await response.json()).renewal.promotion;
}
const bonus = p => p && [p.bonus_years, p.bonus_days];

test("chat quotes 1+1 and the 90 days, each only to a member who may still have it", async () => {
  const old = { start_at: "2025-01-01" };
  assert.deepEqual(bonus(await chat(environment([old]))), [1, 90]);
  assert.deepEqual(bonus(await chat(environment([{ ...old, membership_term: "1_year_plus_1_year" }]))), [0, 90]);
  assert.deepEqual(bonus(await chat(environment([{ start_at: "2026-10-05" }], { joined: "2026-10-05" }))), [0, 90]);
  assert.deepEqual(bonus(await chat(environment([{ ...old, notes: "promotion=care_back_premium_90_2026" }]))), [1, 0]);
  assert.equal(await chat(environment([{ ...old, membership_term: "1_year_plus_1_year", notes: "+90 days" }])), null);
  assert.deepEqual(await chat(environment([old]), truth(), Date.parse("2027-01-01T00:00:00+07:00")), { bonus_years: 1 }, "after the campaign the quote is left as it is");
});

test("unreadable records or promotions show no bonus instead of promising one", async () => {
  assert.equal(await chat(environment([], { status: 500 })), null);
  assert.equal(await chat(environment([{ start_at: "2025-01-01" }], { promotions: 503 })), null);
});

test("other quotes pass through without a record read", async () => {
  const env = environment([]);
  for (const renewal of [{ package_code: "standard" }, { status: "review_required" }, { price_rule: "signup_terms_premium" }])
    assert.deepEqual(await chat(env, truth(renewal)), { bonus_years: 1 });
  const page = new Response("page");
  assert.equal(await withCareBackQuote(new Request("https://mmdbkk.com/member/api/liff/start"), env, () => page), page);
  assert.equal(env.reads.length, 0);
});

test("the page shows no bonus without a member session", async () => {
  const offer = { ok: true, status: "ready", package_code: "premium", membership_years: 1, amount_thb: 2500, renewal_starts_at: "2027-01-15T00:00:00.000Z",
    current_expires_at: "2027-01-15T00:00:00.000Z", new_expires_at: "2029-01-15T00:00:00.000Z", bonus_years: 1, promotion_label: "x" };
  const body = await (await withCareBackQuote(new Request("https://mmdbkk.com/member/api/liff/renewal/offer"), environment([]), async () => Response.json(offer), now)).json();
  assert.deepEqual([body.new_expires_at, body.bonus_years, body.bonus_days, body.promotion_label, body.amount_thb], ["2028-01-15T00:00:00.000Z", 0, 0, "", 2500]);
});

test("poster quote: no September cutoff, prior benefits checked across tiers", async () => {
  const at=Date.parse("2026-12-27T12:00:00+07:00");
  const read=rows=>chat(environment(rows,{joined:"2026-11-05"}),truth(),at);
  assert.deepEqual(bonus(await read([{start_at:"2026-11-05"}])),[1,90]);
  assert.deepEqual(bonus(await read([{membership_expiry_rule:"care_back_private_standard_2026"}])),[0,90]);
  assert.equal(await read([{notes:"promotion=care_back_premium_90_2026"}]),null);
  assert.equal(await read([{member_id:"other"}]),null);
  assert.equal(await read([]),null);
});
