import test from "node:test";
import assert from "node:assert/strict";
import { withSpend } from "./fixtures/renewal-spend.mjs";
import { handleLiffRenewalCard } from "../src/liff-renewal-card.js";
import { withLiffRenewalEligibility } from "../src/liff-renewal-eligibility.js";
import { readMemberAppSession } from "../src/member-app-api.js";
import { resolveCanonicalRenewalOffer } from "../src/renewal-offer.js";
import { payableRenewalOffer } from "../src/renewal-signup-terms.js";

const UID = "U1234567890abcdef1234567890abcdef";
const secret = "test-liff-renewal-card-secret-1234567890";
const BELOW = { eligible_service_spend_365d_thb: 500 };
const NONE = { eligible_service_spend_365d_thb: 0, completed_service_count: 0 };
const hmac = async value => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))).toString("hex");
};
async function card({ mode, spend, tier = "Standard" }) {
  const map = new Map([["liff:session:" + await hmac("session:cookie"), JSON.stringify({ line_user_id: UID, expires_at: Date.now() + 600000,
    member_exists: true, member_id: "mem_1", member_profile: { tier, membership_status: "active", membership_expires_at: new Date(Date.now() + 20 * 86400000).toISOString() } })]]);
  const calls = [], saved = [];
  const env = withSpend({ LIFF_RENEWAL_CARD_ENABLED: "true", LIFF_SESSION_SECRET: secret, LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT: mode,
    LIFF_IDENTITY_KV: { async get(k, t) { const v = map.get(k); return v == null ? null : t === "json" ? JSON.parse(v) : v; }, async put(k, v) { map.set(k, v); } },
    LIFF_GATEWAY_STORE: { async upsertSession() {}, async recordDecision() {}, async loadScreen() {}, async resolvePackage() {}, async hasHallAudienceInventory() {},
      async ensureRenewalPaymentSession(x) { saved.push(x); return { record_id: "rec1" }; } },
    PAYMENTS_WORKER: { async fetch(r) { if (r.method === "GET") return new Response("", { status: 404 }); // no scheduled promotions
      const b = await r.json(); calls.push(b);
      return Response.json({ ok: true, payment_ref: "p1", session_id: b.session_id, customer_payment_url: "https://mmdbkk.com/pay/checkout?t=x", unified_payment_flow: "v1" }); } },
  }, { member_id: "mem_1", ...spend });
  // Through the same outer guard as the live entry point (runtime-index.js).
  const go = (path, body) => {
    const request = new Request("https://mmdbkk.com/member/api/liff/renewal/" + path, { method: body ? "POST" : "GET",
      headers: { origin: "https://mmdbkk.com", cookie: "__Host-mmd_liff_session=cookie", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return withLiffRenewalEligibility(request, env, () => handleLiffRenewalCard(request, env), { readSession: readMemberAppSession });
  };
  return { offer: await (await go("offer")).json(), buy: code => go("purchase", { package_code: code }), calls, saved };
}

const BOTH = "below_threshold_and_no_history";
for (const [mode, spend, amount] of [["", BELOW, 0], ["", NONE, 0], ["below_threshold", BELOW, 1199], ["below_threshold", NONE, 0],
  [BOTH, BELOW, 1199], [BOTH, NONE, 1000], ["all", BELOW, 0], ["all", NONE, 0]]) {
  test(`mode "${mode}" with ${spend === BELOW ? "proven low spend" : "checked, empty history"}: ${amount || "cannot pay"}`, async () => {
    const x = await card({ mode, spend });
    assert.equal(x.offer.payment_available, amount > 0);
    const bought = await x.buy("standard");
    assert.equal(bought.status, amount ? 200 : 409);
    assert.equal(x.calls.length, amount ? 1 : 0);
    if (!amount) return;
    assert.equal(x.offer.amount_thb, amount);
    assert.equal(x.offer.renewal_eligibility, spend === BELOW ? "below_threshold" : "no_history");
    assert.equal(x.offer.discount_verified, false);
    assert.equal(x.calls[0].amount, amount);
    assert.match(x.calls[0].notes, spend === BELOW ? /renewal_price_rule=signup_terms_standard/ : /renewal_price_rule=no_history_standard/);
    assert.equal(x.saved[0].amountThb, amount);
    assert.equal(x.offer.entitlement_granted, false);
  });
}

test("Premium with a checked, empty history renews at 2,500 for one year, on the renewal bonus", async () => {
  const x = await card({ mode: BOTH, spend: NONE, tier: "Premium" });
  const verified = await card({ mode: "", spend: {}, tier: "Premium" });
  assert.deepEqual([x.offer.amount_thb, x.offer.membership_years], [2500, 1]);
  for (const key of ["bonus_days", "bonus_months", "bonus_years", "promotion_label"]) assert.equal(x.offer[key], verified.offer[key]);
  assert.equal(verified.offer.discount_verified, true);
});

test("the outer guard still refuses a price the policy does not know", async () => {
  for (const [amount_thb, price_rule] of [[1199, "expired_within_90_days_standard"], [999, "signup_terms_standard"], [2999, "signup_terms_standard"], [1000, "signup_terms_standard"]]) {
    const session = { lineUserId: UID, memberExists: true, memberId: "mem_1", memberProfile: { tier: "Standard", membership_status: "active", membership_expires_at: new Date(Date.now() + 86400000).toISOString() } };
    const response = await withLiffRenewalEligibility(new Request("https://mmdbkk.com/member/api/liff/renewal/offer"), { LIFF_RENEWAL_CARD_ENABLED: "true" },
      () => Response.json({ ok: true, status: "ready", payment_available: true, package_code: "standard", amount_thb, price_rule }), { readSession: async () => session });
    assert.equal((await response.json()).payment_available, false, `${amount_thb} ${price_rule}`);
  }
});

test("Premium below the threshold pays 2,999 for the two-year term", async () => {
  const x = await card({ mode: "below_threshold", spend: BELOW, tier: "Premium" });
  assert.deepEqual([x.offer.amount_thb, x.offer.membership_years], [2999, 2]);
});

test("reaching the threshold later uses a different payment session, still at the renewal price", async () => {
  const low = await card({ mode: BOTH, spend: BELOW }); await low.buy("standard");
  const high = await card({ mode: BOTH, spend: {} }); await high.buy("standard");
  assert.equal(high.calls[0].amount, 1000);
  assert.notEqual(low.calls[0].session_id, high.calls[0].session_id);
});

for (const [name, spend] of [["history still under review", { history_backfill_status: "review_required", unresolved_history_reviews: 1 }],
  ["history not checked yet", { history_backfill_status: "pending" }], ["an old note nobody has read", { unqueued_legacy_history_count: 1 }],
  ["a private history candidate", { private_history_candidate_count: 1 }], ["a service with an unknown amount", { missing_or_unverified_amount_count: 1 }],
  ["an odd amount", { amount_anomaly_count: 1 }], ["a missing counter", { unresolved_history_reviews: undefined }], ["old services only", { completed_service_count: 2, unresolved_history_reviews: 1 }],
  ["a stale check", { computed_at: "2020-01-01T00:00:00.000Z" }], ["another member's history", { member_id: "mem_other" }], ["blocked history", { history_backfill_status: "blocked" }],
  ["two members on one link", { identity: { state: "ready", member_linked: true, member_match_count: 2 } }], ["ambiguous member link", { identity: { state: "review_required", member_linked: true, member_match_count: 2 } }]]) {
  test(`never sells on ${name}`, async () => {
    const x = await card({ mode: BOTH, spend: { ...NONE, ...spend } });
    assert.equal(x.offer.payment_available, false);
    assert.equal((await x.buy("standard")).status, 409);
  });
}

test("expired over 90 days, unknown expiry and protected tiers stay with the owner", async () => {
  const env = withSpend({ LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT: BOTH }, { member_id: "m", ...NONE });
  const now = new Date("2026-12-23T00:00:00Z");
  for (const profile of [{ tier: "Standard", membership_expires_at: "2026-09-01T00:00:00Z" }, { tier: "Standard" }, { tier: "VIP", membership_expires_at: "2027-02-01T00:00:00Z" }]) {
    const session = { liff_intent: "renew", member_exists: true, line_user_id: UID, member_id: "m", member_profile: profile };
    const offer = await payableRenewalOffer(env, session, await resolveCanonicalRenewalOffer(env, session, now), now);
    assert.equal(offer.status, "review_required");
  }
});

test("the signup price quoted to an existing member carries no bonus", async () => {
  const offer = { status: "signup_terms", package_code: "premium", applicable_price_thb: 2999, membership_years: 2,
    promotion: { code: "november_returning_premium_2026", bonus_months: 6 } };
  const quoted = await payableRenewalOffer({ LIFF_RENEWAL_SIGNUP_TERMS_CHECKOUT: "below_threshold" }, {}, offer);
  assert.deepEqual([quoted.status, quoted.amount_thb, quoted.promotion], ["ready", 2999, null]);
  assert.equal(await payableRenewalOffer({}, {}, offer), offer, "switch off: the offer is untouched");
});
