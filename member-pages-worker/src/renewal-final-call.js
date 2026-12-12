import {isPremiumRenewalSnapshot} from './care-back-renewal-status.js';
import { PHASE2_CONFIRMED_BEFORE_MS, FINAL_CALL_START_MS, previewPremium90 } from '../../scripts/care-back-phase2-premium-preview.mjs';
import { readMemberAppSession } from './member-app-api.js';
import { resolveCanonicalRenewalOffer } from './renewal-offer.js';

// A pilot link selects the UI only. The owner pair is a server-side secret,
// provisioned from independently verified membership and LINE records.
export function pilotConfigured(env) {
  return env.LIFF_RENEWAL_OWNER_PREVIEW === 'true' &&
    /^[A-Za-z0-9_-]{1,128}:U[0-9a-f]{32}$/i.test(env.LIFF_RENEWAL_OWNER_PAIR || '');
}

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

export async function ownerReview(request,env) {
  const json = (data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
  const deny = ()=>json({ok:false},403);
  if (!pilotConfigured(env) || request.method !== 'GET' || new URL(request.url).search ||
      request.headers.get('sec-fetch-site') === 'cross-site') return deny();
  try {
    const s = await readMemberAppSession(request,env);
    if (!s?.memberExists || s.readGraceOnly || !s.memberId || !s.lineUserId ||
        s.memberId+':'+s.lineUserId !== env.LIFF_RENEWAL_OWNER_PAIR) return deny();
    const now = new Date();
    const offer = await resolveCanonicalRenewalOffer(env,{member_exists:true,liff_intent:'renew',
      member_profile:s.memberProfile,line_user_id:s.lineUserId},now);
    if (offer.status !== 'ready') return json({ok:true,status:'review',payment_available:false});
    const url = new URL('https://care-back-evidence.internal/v1/member/evidence');
    url.searchParams.set('memberId',s.memberId);
    let evidence;
    try {
      const res = await env.MY_STATUS_CARE_BACK_EVIDENCE?.fetch(new Request(url,{redirect:'manual',cache:'no-store'}));
      if (res?.ok) evidence = await res.json();
    } catch { /* Missing evidence stays under review. */ }
    const paymentRef = await isPremiumRenewalSnapshot(s.paymentSnapshot) ? s.paymentSnapshot.paymentRef : null;
    return json({ok:true,status:'preview',payment_available:false,package_label:offer.package_label,
      current_expires_at:s.memberProfile.membership_expires_at,amount_thb:offer.amount_thb,
      membership_years:offer.membership_years,care:finalCallStatus(evidence,s.memberId,+now,paymentRef)});
  } catch { return deny(); }
}
