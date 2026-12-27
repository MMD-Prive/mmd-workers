import { POSTER_FROM_MS } from "./care-back-one-plus-one.mjs";
import { CAMPAIGN, PHASE2_CONFIRMED_BEFORE_MS, FINAL_CALL_START_MS, previewPremium90 } from '../scripts/care-back-phase2-premium-preview.mjs';

// An account-level grant flag alone never establishes an expiry for a checkout.
// Match it against the independently read, effective Premium term and evidence.
export function appliedRenewalExpiry(snapshot, memberId, paymentRef) {
  const receipt = snapshot?.receipt;
  const term = snapshot?.entitlement;
  if (!memberId || !paymentRef || snapshot?.memberId !== memberId || snapshot.grantState !== 'applied' ||
      snapshot.historyComplete !== true || !Array.isArray(snapshot.evidence) || receipt?.campaign !== CAMPAIGN ||
      receipt.memberId !== memberId || receipt.paymentRef !== paymentRef || !receipt.entitlementId ||
      term?.id !== receipt.entitlementId || term.paymentRef !== paymentRef || term.revision !== receipt.revision ||
      term.expireAt !== receipt.after) return null;
  const matches = snapshot.evidence.filter(item => item?.paymentRef === paymentRef);
  if (matches.length !== 1 || matches[0].action !== 'renewal' ||
      Date.parse(matches[0].provenPaidLowerBoundAt) < FINAL_CALL_START_MS) return null;
  // Recompute the exact delta from the original paid expiry. Never project a
  // second adjustment onto the current term or return the private receipt.
  const check = previewPremium90({ ...snapshot, grantState: 'absent', evidence: matches,
    entitlement: { ...term, expireAt: receipt.before } });
  return check.status === 'preview' && check.after === receipt.after ? check.after : null;
}

function onePlusOne(row, now) {
  if (row?.grantState === 'applied') return 'applied';
  if (now >= PHASE2_CONFIRMED_BEFORE_MS) return 'closed';
  if (now >= POSTER_FROM_MS) return row?.grantState === 'absent' ? 'check' : 'review';
  const date = row?.signupDate;
  if (row?.grantState !== 'absent' || typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return 'review';
  return date < '2026-09-30' ? 'check' : 'outside';
}

export function finalCallStatus(record, memberId, now, paymentRef) {
  const unknown = {onePlusOne:'review',premium90:'review'};
  if (!memberId || record?.memberId !== memberId || !Number.isFinite(now)) return unknown;
  const result = {...unknown,onePlusOne:onePlusOne(record.onePlusOne,now)};
  const snapshot = record.premium90;
  if (now >= POSTER_FROM_MS && result.onePlusOne === 'check') {
    if (snapshot?.memberId !== memberId || snapshot.historyComplete !== true ||
        snapshot.grantState !== 'absent' || (record.onePlusOne?.memberId && record.onePlusOne.memberId !== memberId)) result.onePlusOne = 'review';
  }
  if (snapshot?.memberId !== memberId) return result;
  if (snapshot.grantState === 'applied') {
    if (!snapshot.receipt) return {...result,premium90:'applied'};
    const expiry = appliedRenewalExpiry(snapshot,memberId,paymentRef);
    return expiry ? {...result,premium90:'applied',membershipExpiresAt:expiry} : result;
  }
  if (snapshot.historyComplete !== true || !Array.isArray(snapshot.evidence)) return result;
  // Keep historical reconciliation separate. Never treat a submitted slip or
  // a later retry timestamp as proof of a Final Call payment.
  const matches = snapshot.evidence.filter(item => item?.paymentRef === paymentRef);
  if (!paymentRef || matches.length !== 1 || matches[0].action !== 'renewal') return result;
  const payments = matches.filter(item =>
    Date.parse(item?.provenPaidLowerBoundAt) >= FINAL_CALL_START_MS &&
    Date.parse(item?.earliestProvenConfirmedAt) <= now);
  if (previewPremium90(snapshot).status === 'preview' &&
      previewPremium90({...snapshot,evidence:payments}).status === 'preview')
    result.premium90 = 'eligible';
  return result;
}
