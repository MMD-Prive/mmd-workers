// Fixed synthetic data only. No request input, customer data, tokens or external fetches.
import { createPremium90Authority } from '../payments-worker/care-back-premium90-authority.mjs';
import { readRenewalGrant, verifiedRenewalService } from '../payments-worker/care-back-verified-renewal.mjs';
import { dispatchCareBackRenewal } from '../admin-worker/src/care-back-renewal-dispatch.mjs';
import { previewCanonicalPremium90 } from './care-back-phase2-premium-evidence.mjs';
import { evidenceFor } from '../shared/care-back-payment-evidence.mjs';
import { resolveMemberEntitlements } from '../auth-worker/src/member-entitlement-resolver.js';
import { readCareBackRenewalStatus, renewalPaymentRef } from '../member-pages-worker/src/care-back-renewal-status.js';
import evidenceWorker from '../my-status-care-back-evidence-worker/index.mjs';
import { addBangkokCalendarYears, applyMembershipPromotion, currentPrivateMembershipPromotion } from '../shared/membership-promotion-policy.mjs';

const row = (id, fields) => ({ id, fields });
export const asOf = '2027-01-01T04:10:00Z';
export const memberId = 'member_1';
const paidAt = '2026-12-12T10:00:00+07:00';
const checkedAt = '2026-12-12T12:00:00+07:00';
const originalExpiry = '2027-06-30T20:00:00+07:00';
const activatedAt = '2026-12-12T00:00:00+07:00';
const sessionId = 'liffrenew_premium_' + 'a'.repeat(24);

export async function renewalFixture() {
  const paymentRef = await renewalPaymentRef(sessionId);
  const promotion = currentPrivateMembershipPromotion({
    package_code: 'premium', paid_at: paidAt, action: 'renewal',
    existing_member: true, prior_expire_at: originalExpiry,
  });
  const baseEnd = new Date(originalExpiry);
  addBangkokCalendarYears(baseEnd, 1);
  const combinedEnd = applyMembershipPromotion(baseEnd, promotion).toISOString();
  const snapshot = { complete:true,
    members:[row('recM1',{member_id:memberId, line_id:'U_test', 'Membership Tier':'Premium'})],
    payments:[row('recP1',{ payment_ref:paymentRef, session_id:sessionId, payment_stage:'membership',
      'Package Code':'Premium', 'Payment Status':'Paid', 'Verification Status':'Verified',
      'Payment Date':'2026-12-12', Member:['recM1'], Amount:2500 })],
    renewals:[row('recR1',{renewal_session_id:sessionId, line_user_id:'U_test', liff_intent:'renew',
      requested_package:'premium', renewal_flow_status:'materialized', 'Member Entitlement':['recE1']})],
    proofs:[row('recS1',{payment_ref:paymentRef, status:'verified', payment:['recP1'], paid_at:'2026-12-12',
      amount_thb:2500, member:['recM1'], 'MMD — LIFF Renewal Sessions':['recR1']})],
    entitlements:[row('recE1',{ entitlement_id:'paid_term_1', payment_ref:paymentRef, member_id:memberId,
      member:['recM1'], package_code:'premium', access_status:'active' })],
    audits:[row('recA1',{Action:'payment_review_decision', Target:'payment_proof', Result:'success', Reason:'approve',
      'Event ID':'mmdpr_1', 'Source Ref':'payment-review:fixture', 'Created At (ISO)':checkedAt,
      'Before JSON':JSON.stringify({ proof_record_id:'recS1', payment_ref:paymentRef,
        payment_stage:'membership', renewal_session_id:sessionId })})],
  };
  const term = snapshot.entitlements[0].fields;
  const write = { status:'materialized', action:'renewal', package_code:'premium', capability:'private_premium',
    membership_term:'1_year_plus_1_year', membership_expiry_rule:'1_year_from_current_expiry_plus_'+promotion.code,
    start_at:originalExpiry, expire_at:combinedEnd, current_expire_at:originalExpiry,
    duplicate:false, manual_reconciliation_required:false };
  Object.assign(term,{ start_at:originalExpiry, expire_at:combinedEnd, membership_term:write.membership_term,
    membership_expiry_rule:write.membership_expiry_rule });
  snapshot.entitlements.unshift(row('recPrior',{ entitlement_id:'previous_term', member_id:memberId, member:['recM1'],
    package_code:'premium', access_status:'active', start_at:'2026-06-30T20:00:00+07:00', expire_at:originalExpiry }));
  const audit = snapshot.audits[0].fields;
  audit['After JSON'] = JSON.stringify({ authority:'payments-worker', session_id:sessionId, payment_ref:paymentRef,
    payment_stage:'membership', money_truth_changed:true, manual_membership_review_required:false,
    membership_write_through:write });
  const session = { memberId, lineUserId:'U_test', memberExists:true,
    paymentSnapshot:{ sessionId, paymentRef, paymentStage:'membership', packageCode:'premium' } };
  return { snapshot, term, session, paymentRef, write, combinedEnd, eventId:audit['Event ID'] };
}

export function setup(storage, data, initialize = true) {
  const { snapshot, paymentRef, eventId, write } = data;
  const authority = createPremium90Authority(storage);
  if (initialize) {
    const plan = previewCanonicalPremium90(snapshot, { memberId, asOf, grantState:'absent' });
    if (plan.status !== 'preview') throw Error('invalid_fixture');
    const initial = authority.initializeReconciledPremium({ member:memberId, entitlementId:plan.entitlementId,
      expiry:plan.before, sourceFingerprint:plan.expectedRevision, grantHistory:{state:'absent'} });
    if (initial.status !== 'initialized') throw Error('fixture_previously_used');
  }
  const service = verifiedRenewalService({ authority, activatedAt, now:() => Date.parse(asOf),
    loadSnapshot: async keys => keys.eventId === eventId && keys.paymentRef === paymentRef ? snapshot : null });
  const dispatch = (overrides = {}) => dispatchCareBackRenewal(service,
    { payment_ref:paymentRef, payment_stage:'membership' },
    { ok:true, payment_ref:paymentRef, membership_write_through:write, ...overrides },
    { ok:true, event_id:eventId });
  return { authority, dispatch, service };
}

export function statusSource(authority, data, amend = () => {}) {
  const { snapshot, term, paymentRef } = data;
  const source = read => ({ fetch: async () => Response.json({memberId, complete:true, ...read()}) });
  return { fetch: request => evidenceWorker.fetch(request,{
    MEMBER_HISTORY:source(() => ({memberState:'premium'})),
    CAMPAIGN_GRANTS:source(() => {
      const grant = readRenewalGrant(authority,memberId,term);
      amend(grant);
      return { premium90:grant };
    }),
    VERIFIED_PREMIUM_EVIDENCE:source(() => {
      const current = authority.read(memberId);
      const proven = evidenceFor(snapshot.payments[0],snapshot,snapshot.members[0],Date.parse(asOf));
      return { evidence:[proven.evidence], entitlement:{ id:current.entitlementId, memberId, tier:'premium',
        paymentRef, uniqueCurrentTerm:true, revision:String(current.revision), expireAt:current.expiry } };
    }),
  }) };
}

export async function exerciseRenewal(storage) {
  const data = await renewalFixture();
  const { authority, dispatch } = setup(storage,data);
  const applied = await dispatch();
  const repeated = await dispatch();
  const status = await readCareBackRenewalStatus(statusSource(authority,data),data.session);
  const expiry = status.membershipExpiresAt;
  if (applied.care_back_premium90 !== 'applied' || repeated.care_back_premium90 !== 'already_applied' ||
      status.premium90 !== 'applied' || expiry !== '2029-09-28T13:00:00.000Z') throw Error('readback_failed');
  const effective = data.snapshot.entitlements.map(row => row.fields === data.term ?
    { ...row, fields:{ ...row.fields, expire_at:expiry } } : row);
  for (const offset of [1000,14*86400000,14*86400000+1000]) {
    const access = resolveMemberEntitlements(effective,{now:Date.parse(data.combinedEnd)+offset}).access;
    if (!access.new_drive_grants_allowed || !access.new_telegram_grants_allowed) throw Error('access_failed');
  }
  if (data.term.expire_at !== data.combinedEnd) throw Error('paid_term_changed');
  return { ok:true, fixtureOnly:true, originalExpiry, afterTwoYears:data.combinedEnd, afterBonus:expiry,
    paymentStatus:status.paymentStatus, premium90:status.premium90, replay:repeated.care_back_premium90,
    paidTermUnchanged:true, accessChecks:3 };
}
