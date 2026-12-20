import { spendProjection, withSpend } from "./fixtures/renewal-spend.mjs";
import test from "node:test";
import assert from "node:assert/strict";

import {
  canonicalRenewalPackageFromTier,
  publicRenewalPriceForSpend,
  renewalPriceForSpend,
  resolveCanonicalRenewalOffer,
} from "../src/renewal-offer.js";
import { evaluateRenewalEligibility } from "../src/liff-renewal-eligibility.js";

test("canonical resolver agrees with the outer guard for blocked and review memberships", async () => {
  const now = new Date("2026-11-04T09:00:00Z");
  for (const tier of ["standard", "premium"]) for (const membership_status of ["blocked", "suspended", "revoked", "pending_review", "under_review"]) {
    for (const membership_expires_at of ["2027-01-01T00:00:00Z", "2026-11-01T00:00:00Z"]) {
      const profile = { tier, membership_status, membership_expires_at };
      const guard = evaluateRenewalEligibility({ memberExists: true, memberProfile: profile }, null, tier, now);
      const offer = await resolveCanonicalRenewalOffer({}, { liff_intent: "renew", member_exists: true,
        line_user_id: "U" + "a".repeat(32), member_profile: profile }, now);
      assert.equal(guard.state, "review");
      assert.equal(offer.status, "review_required");
      assert.equal(offer.reason, guard.reason);
      assert.equal(offer.amount_thb, undefined);
    }
  }
});

test("Standard compatibility quote never revives retired spend-band prices", () => {
  for (const spend of [0, 9999.99, 10000, 49999.99, 50000, 1000000]) {
    const quote = renewalPriceForSpend("standard", spend);
    assert.equal(quote.amount_thb, 1000);
    assert.equal(quote.price_rule, "private_standard_renewal");
    assert.equal(quote.membership_years, 1);
  }
});

test("Premium compatibility quote never revives retired spend-band prices", () => {
  for (const spend of [0, 19999.99, 20000, 99999.99, 100000, 1000000]) {
    const quote = renewalPriceForSpend("premium", spend);
    assert.equal(quote.amount_thb, 2500);
    assert.equal(quote.price_rule, "private_premium_renewal");
    assert.equal(quote.membership_years, 1);
  }
});

test("compatibility quote does not imply verified eligibility for a zero or unknown history", () => {
  for (const spend of [undefined, null, NaN, Infinity, -1, 0]) {
    const quote = renewalPriceForSpend("standard", spend);
    assert.equal(quote.amount_thb, 1000);
    assert.equal(quote.service_spend_365_thb, 0);
    assert.equal(Object.hasOwn(quote, "discount_verified"), false);
    assert.equal(Object.hasOwn(quote, "history_status"), false);
  }
  assert.equal(renewalPriceForSpend("unknown", 100000), null);
});

test("renewal package is fixed by the verified current private tier", () => {
  assert.equal(canonicalRenewalPackageFromTier("Standard"), "standard");
  assert.equal(canonicalRenewalPackageFromTier("Premium"), "premium");
  assert.equal(canonicalRenewalPackageFromTier("VIP"), "");
});

test("unknown expiry cannot use an injected price resolver to create a quote", async () => {
  const session = {
    liff_intent: "renew",
    member_exists: true,
    line_user_id: "U1234567890abcdef1234567890abcdef",
    member_profile: { tier: "Premium" },
  };
  const env = {
    RENEWAL_OFFER_RESOLVER: {
      async resolve(input) {
        assert.equal(input.package_code, "premium");
        return {
          status: "ready",
          package_code: "premium",
          amount_thb: 1999,
          service_spend_365_thb: 25000,
          price_rule: "private_premium_spend_20000",
          membership_years: 2,
          history_status: "verified",
          discount_verified: true,
        };
      },
    },
  };
  const offer = await resolveCanonicalRenewalOffer(env, session, new Date("2026-09-15T00:00:00.000Z"));
  assert.equal(offer.status, "review_required");
  assert.equal(offer.reason, "canonical_expiry_required");
});

test("unsupported private tier never silently selects a renewal package", async () => {
  const offer = await resolveCanonicalRenewalOffer({}, {
    liff_intent: "renew",
    member_exists: true,
    line_user_id: "U1234567890abcdef1234567890abcdef",
    member_profile: { tier: "VIP" },
  });
  assert.equal(offer.status, "review_required");
  assert.equal(offer.reason, "renewal_current_package_not_supported");
});

test('active (advance) renewal uses the approved fixed price, ignores injected price estimates and starts from the future expiry',async()=>{
 for(const [tier,price,rule] of [['Standard',1000,'active_advance_standard'],['Premium',2500,'active_advance_premium']]) {
  const session={liff_intent:'renew',member_exists:true,line_user_id:'U'+'a'.repeat(32),member_profile:{tier,membership_expires_at:'2027-03-01T00:00:00Z'}};
  const env=withSpend({RENEWAL_OFFER_RESOLVER:{resolve:async()=>({status:'ready',package_code:tier.toLowerCase(),amount_thb:799,service_spend_365_thb:10000})}});
  const offer=await resolveCanonicalRenewalOffer(env,session,new Date('2026-10-12T03:00:00Z'));
  assert.equal(offer.status,'ready');assert.equal(offer.amount_thb,price);assert.equal(offer.price_rule,rule);
  assert.equal(offer.membership_start_at,'2027-03-01T00:00:00.000Z');assert.equal(offer.promotion_requires_verified_payment,true);
  assert.ok(offer.promotion,'promo applies to advance renewal paid inside the promo window');
  assert.equal((await resolveCanonicalRenewalOffer(env,session,new Date('2027-01-05T00:00:00Z'))).promotion,null,'no promo after the honored window');
 }
});
test('exact expiry anniversary and older require separate policy review',async()=>{
  const session={liff_intent:'renew',member_exists:true,line_user_id:'U'+'a'.repeat(32),member_profile:{tier:'Standard',membership_expires_at:'2025-10-02T00:00:00Z'}};
  const env={RENEWAL_OFFER_RESOLVER:{resolve:async()=>({status:'ready',package_code:'standard',amount_thb:1000})}};
  assert.equal((await resolveCanonicalRenewalOffer(env,session,new Date('2026-10-02T00:00:00Z'))).status,'review_required');
  const past=await resolveCanonicalRenewalOffer(env,session,new Date('2026-10-02T00:00:00.001Z'));assert.equal(past.reason,'renewal_expired_over_90_days_review_required');assert.equal(past.status,'review_required');
});

test('expired within 90 days uses approved fixed price and keeps base term separate',async()=>{
 for(const [tier,price,years,bonus] of [['Standard',1000,1,180],['Premium',2500,1,1]]) {
 const session={liff_intent:'renew',member_exists:true,line_user_id:'U'+'a'.repeat(32),member_profile:{tier,membership_expires_at:'2026-10-01T00:00:00Z'}};
 const offer=await resolveCanonicalRenewalOffer(withSpend(),session,new Date('2026-10-31T16:59:59Z'));
 assert.equal(offer.status,'ready');assert.equal(offer.amount_thb,price);assert.equal(offer.membership_years,years);assert.equal(offer.promotion[tier==='Standard'?'bonus_days':'bonus_years'],bonus);assert.equal(offer.promotion_requires_verified_payment,true);
 assert.equal((await resolveCanonicalRenewalOffer(withSpend(),session,new Date('2026-12-31T17:00:00Z'))).status,'review_required');
 }
});

test('Premium renewal is one purchased year plus the promo year (two years total), never three', async()=>{
  const session={liff_intent:'renew',member_exists:true,line_user_id:'U'+'a'.repeat(32),member_profile:{tier:'Premium',membership_expires_at:'2027-03-01T00:00:00Z'}};
  const offer=await resolveCanonicalRenewalOffer(withSpend(),session,new Date('2026-10-12T03:00:00Z'));
  assert.equal(offer.membership_years,1);assert.equal(offer.promotion.bonus_years,1);
});

const boundaryNow = new Date('2026-12-18T03:00:00Z');
const member = (tier, expires = '2027-03-01T00:00:00Z') => ({ liff_intent: 'renew', member_exists: true,
  line_user_id: 'U' + 'b'.repeat(32), member_profile: { tier, membership_status: 'active', membership_expires_at: expires } });
const offerFor = (tier, overrides, expires) => resolveCanonicalRenewalOffer(
  withSpend({}, overrides), member(tier, expires), boundaryNow);

for (const [tier, renewal, signup, years, spends] of [
  ['Standard', 1000, 1199, 1, [0, 9999, 10000, 10001]],
  ['Premium', 2500, 2999, 2, [0, 19999, 20000, 20001]],
]) for (const spend of spends) {
  const threshold = spends[2];
  for (const [state, expires] of [['active', '2027-03-01T00:00:00Z'], ['expired', '2026-12-01T00:00:00Z']]) {
    test(`${tier} ${state} with ${spend} THB verified spend`, async () => {
      const offer = await offerFor(tier, { eligible_service_spend_365d_thb: spend }, expires);
      assert.equal(offer.service_spend_365_thb, spend);
      if (spend >= threshold) {
        assert.equal(offer.status, 'ready'); assert.equal(offer.amount_thb, renewal);
      } else {
        assert.equal(offer.status, 'signup_terms'); assert.equal(offer.applicable_price_thb, signup);
        assert.equal(offer.membership_years, years); assert.equal(offer.amount_thb, undefined);
      }
    });
  }
}

test('unverifiable spend is pending, never zero and never priced', async () => {
  for (const overrides of [
    { history_backfill_status: 'review_required', eligible_service_spend_365d_thb: 0 },
    { history_backfill_status: 'blocked' },
    { completed_service_count: 0, eligible_service_spend_365d_thb: 0 },
    { missing_or_unverified_amount_count: 1, eligible_service_spend_365d_thb: 9999 },
    { eligible_service_spend_365d_thb: null },
    { identity: { state: 'ready', member_linked: true, member_match_count: 2 } },
    { computed_at: '2026-12-16T00:00:00Z' },
  ]) {
    const offer = await offerFor('Standard', overrides);
    assert.equal(offer.status, 'pending_verification', JSON.stringify(overrides));
    assert.equal(offer.service_spend_365_thb, null);
    assert.equal(offer.amount_thb, undefined);
    assert.equal(offer.applicable_price_thb, undefined);
  }
  const unreadable = await resolveCanonicalRenewalOffer({}, member('Premium'), boundaryNow);
  assert.equal(unreadable.status, 'pending_verification');
});

test('confirmed spend at the threshold is enough while older history is still under review', async () => {
  const offer = await offerFor('Premium', { history_backfill_status: 'review_required',
    unresolved_history_reviews: 2, eligible_service_spend_365d_thb: 20000 });
  assert.equal(offer.status, 'ready'); assert.equal(offer.amount_thb, 2500);
});

test('another member\'s projection is never used', async () => {
  const offer = await resolveCanonicalRenewalOffer(withSpend({}, { member_id: 'mem_other' }),
    { ...member('Standard'), member_id: 'mem_1' }, boundaryNow);
  assert.equal(offer.status, 'pending_verification');
});

for (const [tier, threshold, regular, special, years] of [
  ["mmd_member", 5000, 590, 490, 1], ["elite", 20000, 4490, 3990, 2], ["red_card", 50000, 10499, 9499, 1],
]) test("Public renewal prices and evidence for " + tier, () => {
  const quote = (value, overrides = {}) => publicRenewalPriceForSpend(tier,
    { available: true, projection: spendProjection({ member_id: "test-member", ...overrides }) }, "test-member", value);
  for (const [spend, amount] of [[0, regular], [threshold - 0.01, regular], [threshold, special], [threshold + 1, special]]) {
    assert.equal(quote(spend).amount_thb, amount);
    assert.equal(quote(spend).membership_years, years);
  }
  for (const spend of [null, undefined, "50000", NaN, -1, Infinity]) assert.equal(quote(spend), null);
  for (const bad of [{member_id: "other"}, {history_backfill_status: "blocked"}, {identity: {}},
    {unresolved_history_reviews: 1}, {amount_anomaly_count: 1}, {missing_or_unverified_amount_count: 1},
    {private_history_candidate_count: 1}, {completed_service_count: 0}]) assert.equal(quote(threshold, bad), null);
});
