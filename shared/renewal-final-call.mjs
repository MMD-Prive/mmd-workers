import { PHASE2_CONFIRMED_BEFORE_MS, FINAL_CALL_START_MS, previewPremium90 } from '../scripts/care-back-phase2-premium-preview.mjs';

function onePlusOne(row, now) {
  if (row?.grantState === 'applied') return 'applied';
  if (now >= PHASE2_CONFIRMED_BEFORE_MS) return 'closed';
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
  if (snapshot?.memberId !== memberId) return result;
  if (snapshot.grantState === 'applied') return {...result,premium90:'applied'};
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
