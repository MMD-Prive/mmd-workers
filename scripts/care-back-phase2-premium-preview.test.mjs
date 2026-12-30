import { currentPrivateMembershipPromotion, applyMembershipPromotion } from '../shared/membership-promotion-policy.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewPremium90 } from './care-back-phase2-premium-preview.mjs';
const id = 'member_fixture';
const row = { memberId:id, action:'renewal', tier:'premium', paymentRef:'payment_fixture', disposition:'confirmed', authoritative:true, provenPaidLowerBoundAt:'2026-10-29T10:00:00+07:00', earliestProvenConfirmedAt:'2026-10-29T12:00:00+07:00' };
const entitlement = { id:'term_fixture', memberId:id, tier:'premium', uniqueCurrentTerm:true, revision:'r1', expireAt:'2029-06-30T20:00:00+07:00' };
const input = { memberId:id, memberState:'premium', grantState:'absent', evidence:[row], entitlement };
function preview(changes) { return previewPremium90({ ...input, ...changes }); }
test('December signups retain exactly 180 days; only Premium renewal stacks the single grant after +1 year', () => {
  const paid_at = '2026-12-25T12:00:00+07:00';
  const prior_expire_at = '2027-01-05T16:59:59.000Z';
  for (const tier of ['standard', 'premium']) {
    const offer = currentPrivateMembershipPromotion({package_code:tier, paid_at, action:'signup', existing_member:false});
    const base = tier === 'premium' ? '2028-12-25T05:00:00Z' : '2027-12-25T05:00:00Z';
    const end = applyMembershipPromotion(base, offer);
    assert.equal(+end - Date.parse(base), 180 * 86400000);
    const signup = {...row, action:'signup', tier, provenPaidLowerBoundAt:paid_at, earliestProvenConfirmedAt:paid_at};
    assert.equal(preview({evidence:[signup], entitlement:{...entitlement,expireAt:end.toISOString()}}).status,'skip');
  }
  const policy = currentPrivateMembershipPromotion({package_code:'premium',paid_at,action:'renewal',existing_member:true,prior_expire_at});
  const paidExpiry = applyMembershipPromotion('2028-01-05T16:59:59.000Z',policy).toISOString();
  assert.equal(paidExpiry,'2029-01-05T16:59:59.000Z');
  const request = {evidence:[{...row,provenPaidLowerBoundAt:paid_at,earliestProvenConfirmedAt:paid_at}],
    entitlement:{...entitlement,expireAt:paidExpiry}};
  assert.equal(preview(request).after,'2029-04-05T16:59:59.000Z');
  assert.equal(preview({...request,grantState:'applied'}).reason,'already_applied');
});
test('historical and fresh qualifying renewals have the same account key and exact expiry delta', () => {
  const old = preview();
  const fresh = preview({ evidence:[{ ...row, paymentRef:'next_fixture', earliestProvenConfirmedAt:'2026-11-28T12:00:00+07:00' }] });
  assert.equal(old.status,'preview');
  assert.equal(old.before, '2029-06-30T13:00:00.000Z');
  assert.equal(old.after, '2029-09-28T13:00:00.000Z');
  assert.deepEqual(fresh, old);
});
test('two qualifying payments never result in two increments; already recorded is a no-op', () => {
  const p = preview({ evidence:[row,{ ...row, paymentRef:'another_fixture' },row] });
  assert.equal(p.qualifiedPayments,2);
  assert.equal(p.days,90);
  assert.equal(preview({ grantState:'applied' }).reason,'already_applied');
  assert.equal(preview({ grantState:'unknown' }).status,'review');
});
test('Final Call signup and renewal obey precise Bangkok timestamp bounds', () => {
  for (const action of ['signup','renewal']) {
    const start='2026-11-26T17:00:00.000Z';
    const last='2026-12-31T16:59:59.999Z';
    const end='2026-12-31T17:00:00.000Z';
    for (const [paid,confirmed,status] of [[start,start,'preview'],['2026-12-14T00:00:00+07:00','2026-12-15T12:00:00+07:00','preview'],[last,last,'preview'],[start,last,'preview'],[start,end,'review'],[end,end,'skip'],[last,start,'review']]) {
      const p=preview({ evidence:[{ ...row, action, provenPaidLowerBoundAt:paid, earliestProvenConfirmedAt:confirmed }] });
      assert.equal(p.status,action === 'signup' ? 'skip' : status);
      if (p.status==='preview') assert.equal(p.days,90);
    }
  }
});
test('old renewal coverage is preserved, but old signups never qualify', () => {
  for (const [action,at,status] of [['renewal','2026-09-30T16:59:59.999Z','skip'],['renewal','2026-09-30T17:00:00.000Z','preview'],['signup','2026-11-26T16:59:59.999Z','skip']]) {
    assert.equal(preview({ evidence:[{ ...row, action, provenPaidLowerBoundAt:at, earliestProvenConfirmedAt:at }] }).status,status);
  }
});
test('insufficient or conflicting payment evidence remains in review', () => {
  for (const change of [{ provenPaidLowerBoundAt:undefined },{ authoritative:false },{ earliestProvenConfirmedAt:'2026-11-30' },{ earliestProvenConfirmedAt:'2026-11-31T00:00:00Z' },{ memberId:'other_fixture' },{ disposition:'unverified' }]) {
    assert.equal(preview({ evidence:[{ ...row, ...change }] }).status,'review');
  }
  assert.equal(preview({ evidence:[row,{ ...row, disposition:'reversed' }] }).status,'review');
});
test('historical signup, Standard and reversed payments do not get the bonus', () => {
  for (const change of [{ action:'signup' },{ tier:'standard' },{ disposition:'reversed' }]) assert.equal(preview({ evidence:[{ ...row, ...change }] }).status,'skip');
});
test('does not mutate input, guess a term, or bypass blocked and protected membership', () => {
  const frozen = Object.freeze({ ...input, evidence:Object.freeze([Object.freeze({ ...row })]), entitlement:Object.freeze({ ...entitlement }) });
  previewPremium90(frozen);
  assert.equal(frozen.entitlement.expireAt,entitlement.expireAt);
  assert.equal(preview({ entitlement:{ ...entitlement, uniqueCurrentTerm:false } }).status,'review');
  assert.equal(preview({ entitlement:{ ...entitlement, revision:'' } }).status,'review');
  assert.equal(preview({ memberState:'blocked' }).status,'skip');
  assert.equal(preview({ memberState:'protected' }).status,'skip');
});
