// The deployed entry point answers the renewal routes from live-baseline/, not
// from src/. These tests go through that file and compare it with the shared
// policy that approval uses, so the two cannot drift apart again.
import { register } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import { withSpend } from "./fixtures/renewal-spend.mjs";
import { addBangkokCalendarYears, applyMembershipPromotion } from "../../shared/membership-promotion-policy.mjs";
import { careBackPromotion } from "../../shared/care-back-premium-90.mjs";

// Node 20 and 22 both support asynchronous ESM resolution hooks.
register("data:text/javascript," + encodeURIComponent(`export function resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return {
    url: "data:text/javascript,export class WorkerEntrypoint{};export class DurableObject{};export const env={};",
    shortCircuit: true
  };
  return next(specifier, context);
}`), import.meta.url);
const worker = (await import("../live-baseline/member-pages-worker.js")).default;

const RealDate = Date;
let clock = RealDate.UTC(2026, 11, 23, 5);
globalThis.Date = class extends RealDate {
  constructor(...args) { if (args.length) super(...args); else super(clock); }
  static now() { return clock; }
};
globalThis.fetch = async () => { throw new Error("network blocked"); };

const UID = "U1234567890abcdef1234567890abcdef";
const secret = "test-liff-renewal-card-secret-1234567890";
const BELOW = { eligible_service_spend_365d_thb: 500 };
const NONE = { eligible_service_spend_365d_thb: 0, completed_service_count: 0 };
const BOTH = "below_threshold_and_no_history";
const hmac = async value => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))).toString("hex");
};
const TERM = { start_at: "2025-01-10T00:00:00Z" }; // an old term, so 1+1 is still open
async function card({ mode, spend = {}, tier = "Standard", days = 20, terms = [TERM] } = {}) {
  const expiry = new Date(clock + days * 86400000).toISOString();
  const kv = new Map([["liff:session:" + await hmac("session:cookie"), JSON.stringify({ line_user_id: UID, expires_at: clock + 600000,
    member_exists: true, member_id: "mem_1", member_profile: { tier, membership_status: "active", membership_expires_at: expiry } })]]);
  const calls = [], saved = [];
  const env = withSpend({ AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "appTest", AIRTABLE_HTTP: { async fetch(r) { assert.equal(r.method, "GET");
    return Response.json({ records: r.url.includes("tblgWc5VRon5o8Mhk") ? [{ id: "recM", fields: { member_id: "mem_1" } }] : terms.map(fields => ({ id: "recT", fields })) }); } },
    LIFF_RENEWAL_CARD_ENABLED: "true", LIFF_SESSION_SECRET: secret, LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT: mode,
    LIFF_IDENTITY_KV: { async get(k, t) { const v = kv.get(k); return v == null ? null : t === "json" || t?.type === "json" ? JSON.parse(v) : v; },
      async put(k, v) { kv.set(k, v); }, async delete(k) { kv.delete(k); } },
    LIFF_GATEWAY_STORE: { async upsertSession() {}, async recordDecision() {}, async loadScreen() {}, async resolvePackage() {}, async hasHallAudienceInventory() {},
      async ensureRenewalPaymentSession(x) { saved.push(x); return { record_id: "rec1" }; } },
    PAYMENTS_WORKER: { async fetch(r) { if (r.method === "GET") return new Response("", { status: 404 }); // no scheduled promotions
      const b = await r.json(); calls.push(b);
      return Response.json({ ok: true, payment_ref: "p1", session_id: b.session_id, customer_payment_url: "https://mmdbkk.com/pay/checkout?t=x", unified_payment_flow: "v1" }); } },
  }, { member_id: "mem_1", ...spend });
  const go = async (path, body) => {
    const response = await worker.fetch(new Request("https://mmdbkk.com/member/api/liff/renewal/" + path, { method: body ? "POST" : "GET",
      headers: { origin: "https://mmdbkk.com", cookie: "__Host-mmd_liff_session=cookie", "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil(p) { p?.catch?.(() => {}); }, passThroughOnException() {} });
    return { status: response.status, body: await response.json() };
  };
  return { expiry, offer: (await go("offer")).body, buy: () => go("purchase", { package_code: tier.toLowerCase() }), calls, saved };
}
const at = (iso, run) => async () => { const before = clock; clock = RealDate.parse(iso); try { await run(); } finally { clock = before; } };

// 1 Nov rule, either side of the 4 Nov change, today, last bonus moment, no bonus.
for (const now of ["2026-11-02T12:00:00+07:00", "2026-11-04T15:59:59+07:00", "2026-11-04T16:00:00+07:00", "2026-12-23T12:00:00+07:00",
  "2026-12-31T23:59:59+07:00", "2027-01-01T00:00:00+07:00"]) {
  for (const tier of ["Standard", "Premium"]) for (const days of [20, -30]) {
    test(`${now} ${tier} ${days} days: the card shows the expiry approval grants`, at(now, async () => {
      const { offer, expiry } = await card({ tier, days });
      const start = days > 0 ? expiry : new Date().toISOString();
      const { promotion } = careBackPromotion({ package_code: tier.toLowerCase(), paid_at: new Date().toISOString(),
        action: "renewal", existing_member: true, prior_expire_at: expiry }, { rows: [{ fields: TERM }] });
      const base = addBangkokCalendarYears(new Date(start), 1);
      const granted = promotion ? applyMembershipPromotion(base, promotion, { start_at: start }) : base;
      assert.equal(offer.status, "ready");
      assert.equal(offer.new_expires_at, granted.toISOString());
      assert.deepEqual([offer.bonus_days, offer.bonus_months, offer.bonus_years],
        [promotion?.bonus_days || 0, promotion?.bonus_months || 0, promotion?.bonus_years || 0]);
    }));
  }
}
test("today: Standard +180 days, Premium +1 year and 90 days, no ended campaign date", async () => {
  const standard = (await card()).offer, premium = (await card({ tier: "Premium" })).offer;
  assert.equal(standard.promotion_label, "โปรต่ออายุ: เพิ่ม 180 วัน");
  assert.equal(premium.promotion_label, "โปรต่ออายุ: เพิ่ม 1 ปี + 90 วัน");
  const again = (await card({ tier: "Premium", terms: [{ ...TERM, membership_term: "1_year_plus_1_year", notes: "promotion=care_back_premium_90_2026" }] })).offer;
  assert.deepEqual([again.promotion_label, again.bonus_years, again.bonus_days], ["", 0, 0]);
  assert.equal(standard.promotion_ends_before, null);
  assert.equal(premium.promotion_ends_before, null);
});

for (const mode of [undefined, "all"]) for (const spend of [{}, BELOW, NONE]) for (const [tier, amount] of [["Standard", 1000], ["Premium", 2500]]) {
  test(`switch ${mode || "off"}: ${tier} pays ${amount} as before, whatever the spend ${JSON.stringify(spend)}`, async () => {
    const x = await card({ mode, spend, tier });
    assert.equal((await x.buy()).status, 200);
    assert.deepEqual([x.offer.amount_thb, x.calls[0].amount, x.saved[0].amountThb], [amount, amount, amount]);
  });
}
for (const [tier, mode, spend, amount, years, bonus] of [
  ["Standard", "below_threshold", { eligible_service_spend_365d_thb: 10000 }, 1000, 1, true], ["Standard", "below_threshold", { eligible_service_spend_365d_thb: 9999.99 }, 1199, 1, false],
  ["Premium", "below_threshold", { eligible_service_spend_365d_thb: 20000 }, 2500, 1, true], ["Premium", "below_threshold", { eligible_service_spend_365d_thb: 19999 }, 2999, 2, false],
  ["Standard", "below_threshold", NONE, 1199, 1, false], ["Premium", "below_threshold", NONE, 2999, 2, false],
  ["Standard", BOTH, NONE, 1199, 1, false], ["Premium", BOTH, NONE, 2999, 2, false]]) {
  test(`${mode} ${tier} ${JSON.stringify(spend)}: ${amount}`, async () => {
    const x = await card({ mode, spend, tier });
    assert.deepEqual([x.offer.payment_available, x.offer.amount_thb, x.offer.membership_years], [true, amount, years]);
    assert.equal(Boolean(x.offer.promotion_label), bonus);
    assert.equal((await x.buy()).status, 200);
    assert.deepEqual([x.calls[0].amount, x.saved[0].amountThb], [amount, amount]);
  });
}
for (const [name, spend, mode = BOTH] of [["history under review", { ...BELOW, history_backfill_status: "review_required" }],
  ["stale history", { computed_at: "2020-01-01T00:00:00.000Z" }], ["another member's history", { member_id: "mem_x" }]]) {
  test(`switch on, ${name}: not sold online`, async () => {
    const x = await card({ mode, spend });
    assert.equal(x.offer.payment_available, false);
    assert.equal((await x.buy()).status, 409);
    assert.equal(x.calls.length, 0);
  });
}
