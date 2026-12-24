import test from 'node:test';
import assert from 'node:assert/strict';
import { overlayLineUrgent } from './member-pages-line-urgent-overlay.mjs';
import { BASE_VERSION, buildCandidate, main } from './member-pages-line-urgent-release.mjs';

// The live module is not in this public repository; these lines have the same shape as the places it edits.
// The release itself also pins the digests of the live module and of the reviewed result.
const card = n => `
async function renewalSessionId${n}(env, lineUserId, packageCode, expiry) {
  return \`liff-renewal:\${lineUserId}:\${packageCode}:\${expiry}\${scheduledPromotions.orderPriceKey("renewal", packageCode)}\`;
}
const id${n} = renewalSessionId${n}(env, session.lineUserId, offer.package_code, clean${n}(session.memberProfile?.membership_expires_at, 40));
  const base = addBangkokCalendarYears${n}(new Date(start), Number(offer.membership_years));
    offer = await resolveCanonicalRenewalOffer${n}(env, sessionForOffer${n}(session)${n ? ', quoteAt' : ''});
  const profileExpiry = clean${n}(session.memberProfile?.membership_expires_at, 40);
    package_label: PACKAGE_LABELS${n}[offer.package_code] || offer.package_code,
    price_rule: offer.price_rule,
    entitlement_granted: false,
    renewalOffer = await resolveCanonicalRenewalOffer${n}(env, session);
`;
const store = n => `
    if (!sessionId || !lineSubject${n}(lineUserId) || !CORE_PACKAGE_CODES${n}.has(packageCode) || !(amountThb > 0)) throw new Error("x");
    if (existing[0].fields?.requested_package !== packageCode || Number(existing[0].fields?.renewal_amount_thb) !== amountThb) throw new Error("x");
        source_channel: "line_liff",
        requested_package: packageCode,
        renewal_amount_thb: amountThb,
`;
const LIVE = `async function readMemberHistoryPreload() {}
async function readEntitlementSnapshot() {}
function privateRenewalPriceEligible() {}
function privateRenewalTiming() {}
// scheduled promotions: begin (old)
var scheduledPromotions = {};
// scheduled promotions: end
${'{ label: "Elite", amount_thb: 4990 }\n{ label: "Red Card", amount_thb: 11499 }\n'.repeat(3)}
signupPremium: "from 2,999 baht", signupStandard: "from 1,199 baht",
${card('')}${card('2')}
  if (payload.package_code !== context.package_code || payload.amount_thb !== context.amount_thb) {
  const { state, ...safe } = context;
  return new Response(JSON.stringify({ ...payload, ...safe }), {});
  const quote = other ? null : await resolveCanonicalRenewalOffer(env, {
      liff_intent: "renew",
      member_exists: true
    });
    projection.renewal = await resolveCanonicalRenewalOffer({ ...env, RENEWAL_OFFER_RESOLVER: null }, {
      liff_intent: "renew"
      });
    package_code: text2(fields.package_code),
    relationship_tier: text2(fields.relationship_tier)
${store('')}${store('2')}${store('3')}
async function purchaseSessionId2(env, lineUserId, packageCode, memberRecordId = "") {
  return scheduledPromotions.orderPriceKey("signup", packageCode) + (memberRecordId ? 1 : 0);
  const previousSessionId = memberRecordId ? await purchaseSessionId2(env, session.lineUserId, packageItem.package_code) : "";
`;

test('every place is changed once, in both copies of the renewal card', () => {
  const out = overlayLineUrgent(LIVE);
  const count = text => out.split(text).length - 1;
  assert.equal(count('var publicRenewal = '), 1);
  assert.equal(count('await publicRenewal.resolvePublicRenewalOffer(env, input'), 2);
  assert.equal(count('|| await applyRenewalSpendTerms(env, input, await resolveCanonicalRenewalOffer'), 2);
  assert.equal(count('resolveCanonicalRenewalOffer2(env, input, quoteAt), quoteAt);'), 1, 'the quote time is kept');
  assert.equal(count('reason: "renewal_card_required"'), 2);
  assert.equal(count('...requestedPackage ? { requested_package: requestedPackage }'), 3);
  assert.doesNotMatch(out, /scheduled promotions: begin \(old\)/);
});

test('stops on a second run, a missing place, one place too many or a missing function', () => {
  assert.throws(() => overlayLineUrgent(overlayLineUrgent(LIVE)), /already present/);
  assert.throws(() => overlayLineUrgent(LIVE.replace('label: "Elite"', 'label: "Other"')), /Elite price/);
  assert.throws(() => overlayLineUrgent(LIVE + store('4')), /store: package/);
  assert.throws(() => overlayLineUrgent(LIVE.replace('function privateRenewalTiming(', 'function other(')), /missing function/);
});

test('the release accepts only the reviewed live module and version', async () => {
  assert.throws(() => buildCandidate(Buffer.from(LIVE)), /active module changed/);
  await assert.rejects(main([]));
  await assert.rejects(main(['--execute-approved'], { EXPECTED_VERSION: BASE_VERSION }));
});
