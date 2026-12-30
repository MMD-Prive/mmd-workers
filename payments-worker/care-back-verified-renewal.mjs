import { approvalSnapshotReader } from '../shared/care-back-renewal-source.mjs';
import { previewCanonicalPremium90 } from '../shared/care-back-premium-plan.mjs';
import { evidenceFor, fields, iso, linkExactly, norm, one, ref, review } from '../shared/care-back-payment-evidence.mjs';
import { addBangkokCalendarYears, currentPrivateMembershipPromotion } from '../shared/membership-promotion-policy.mjs';
import { FINAL_CALL_START_MS } from '../scripts/care-back-phase2-premium-preview.mjs';
import { PREMIUM90_CAMPAIGN } from './care-back-premium90-authority.mjs';

const key = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const invalid = () => review('verified_renewal_required');

// The caller supplies a private reader and an account-wide authority. The RPC
// accepts only an audit key and reference. No baseline imports, client plans,
// inferred grant history or writes to paid rows are possible here.
export function verifiedRenewalService({ authority, env, loadSnapshot = approvalSnapshotReader(env), activatedAt, now = Date.now }) {
  return {
    async settleRenewal({ eventId, paymentRef } = {}) {
      if (!authority?.read || !authority?.apply || !key(eventId) || !eventId.startsWith('mmdpr_') || !key(paymentRef) ||
          !Number.isFinite(iso(activatedAt))) return invalid();
      const snapshot = await loadSnapshot({ eventId, paymentRef });
      if (snapshot?.complete !== true ||
          !['members','payments','proofs','renewals','entitlements','audits'].every(k => Array.isArray(snapshot[k])))
        return invalid();
      const audit = one(snapshot.audits, f => f['Event ID'] === eventId);
      const paid = one(snapshot.payments, f => ref(f) === paymentRef);
      const term = fields(one(snapshot.entitlements, f => ref(f) === paymentRef));
      const memberId = term.member_id;
      const member = one(snapshot.members, f => f.member_id === memberId);
      const p = fields(paid);
      if (!key(memberId) || !member?.id || !paid?.id || !audit?.id ||
          norm(p['Payment Status']) !== 'paid' || norm(p['Verification Status']) !== 'verified' ||
          norm(p.payment_stage) !== 'membership' || norm(p['Package Code'] || p.package_code) !== 'premium' ||
          !linkExactly(p.Member, member.id) || !(p.Amount > 0) ||
          norm(fields(member)['Membership Tier']) !== 'premium' ||
          ['pending_review','under_review'].includes(norm(fields(member)['Membership Status'])) ||
          norm(term.package_code) !== 'premium' || term.membership_term !== '1_year_plus_1_year') return invalid();

      // Revalidate the triggering event alone. An unrelated successful payment
      // or an earlier approval cannot establish this renewal.
      const clock = now();
      if (!Number.isFinite(clock) || iso(fields(audit)['Created At (ISO)']) < iso(activatedAt)) return invalid();
      const proof = one(snapshot.proofs, f => ref(f) === paymentRef && norm(f.status) === 'verified');
      if (!linkExactly(fields(proof).payment, paid.id)) return invalid();
      const proven = evidenceFor(paid, { ...snapshot, audits: [audit] }, member, clock);
      if (!proven.qualifies || proven.evidence.action !== 'renewal' ||
          iso(proven.evidence.provenPaidLowerBoundAt) < FINAL_CALL_START_MS) return invalid();
      const after = JSON.parse(fields(audit)['After JSON']);
      const receipt = after.membership_write_through;
      if (after.manual_membership_review_required !== false || receipt?.duplicate !== false ||
          receipt.manual_reconciliation_required !== false || receipt.membership_term !== term.membership_term ||
          receipt.membership_expiry_rule !== term.membership_expiry_rule ||
          !proven.canonicalTermReceipts.includes(JSON.stringify([iso(term.start_at), iso(term.expire_at)]))) return invalid();

      const policy = currentPrivateMembershipPromotion({
        package_code: 'premium', action: 'renewal', existing_member: true,
        prior_expire_at: receipt.current_expire_at, paid_at: proven.evidence.provenPaidLowerBoundAt,
      });
      const start = iso(term.start_at);
      if (policy?.bonus_years !== 1 || !Number.isFinite(start) || !Number.isFinite(iso(receipt.current_expire_at)) ||
          !['current_expiry','verified_payment'].some(base =>
            term.membership_expiry_rule === '1_year_from_' + base + '_plus_' + policy.code)) return invalid();
      if (term.membership_expiry_rule.includes('from_current_expiry') ?
          start !== iso(receipt.current_expire_at) :
          start < Math.max(iso(receipt.current_expire_at), iso(proven.evidence.provenPaidLowerBoundAt)) ||
          start > iso(proven.evidence.earliestProvenConfirmedAt)) return invalid();
      const end = new Date(start);
      addBangkokCalendarYears(end, 1);
      addBangkokCalendarYears(end, 1);
      if (+end !== iso(term.expire_at)) return invalid();

      const current = authority.read(memberId);
      if (current.status === 'review') return current;
      // Rebuild the original paid-term fingerprint even for a lost response.
      // Only the authority owns the grant decision and durable revision.
      const plan = await previewCanonicalPremium90(snapshot, {
        memberId, asOf: new Date(clock).toISOString(), grantState: 'absent',
      });
      if (plan.status !== 'preview' || plan.entitlementId !== term.entitlement_id ||
          current.entitlementId !== term.entitlement_id || current.fingerprint !== plan.expectedRevision)
        return review('canonical_renewal_not_proven');
      if (current.status === 'applied') {
        const r = current.receipt;
        return r.entitlementId === plan.entitlementId && r.before === plan.before && r.after === plan.after &&
          current.expiry === plan.after ? { status: 'already_applied' } : review('different_grant_receipt');
      }
      if (current.status !== 'absent') return invalid();
      const result = authority.apply({ member: memberId, plan, expectedRevision: current.revision });
      return { status: result.status };
    },
  };
}

// Read the effective expiry separately from immutable payment evidence.
// Only the term owning this receipt can expose a bonus-adjusted date.
export function readRenewalGrant(authority, memberId, paidTerm) {
  const unknown = { complete: false, state: 'unknown' };
  if (!key(memberId) || paidTerm?.member_id !== memberId || !key(ref(paidTerm)) ||
      norm(paidTerm.package_code) !== 'premium') return unknown;
  const current = authority.read(memberId);
  if (current.entitlementId !== paidTerm.entitlement_id) return unknown;
  if (current.status === 'absent' && iso(current.expiry) === iso(paidTerm.expire_at))
    return { complete: true, state: 'absent' };
  const r = current.receipt;
  if (current.status !== 'applied' || !r || r.entitlementId !== paidTerm.entitlement_id ||
      r.after !== current.expiry || iso(r.before) !== iso(paidTerm.expire_at) ||
      r.grantRevision !== current.revision) return unknown;
  return { complete: true, state: 'applied', receipt: {
    memberId, campaign: PREMIUM90_CAMPAIGN, paymentRef: ref(paidTerm), entitlementId: r.entitlementId,
    before: r.before, after: r.after, revision: String(current.revision),
  }};
}
