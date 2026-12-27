import {readOwnerFacts} from './care-back-airtable-read.js';
import {isPremiumRenewalSnapshot} from './care-back-renewal-status.js';
import {finalCallStatus} from '../../shared/renewal-final-call.mjs';
export {finalCallStatus};
import { readMemberAppSession } from './member-app-api.js';
import { resolveCanonicalRenewalOffer } from './renewal-offer.js';

// A pilot link selects the UI only. The owner pair is a server-side secret,
// provisioned from independently verified membership and LINE records.
export function pilotConfigured(env) {
  return env.LIFF_RENEWAL_OWNER_PREVIEW === 'true' &&
    /^[A-Za-z0-9_-]{1,128}:U[0-9a-f]{32}$/i.test(env.LIFF_RENEWAL_OWNER_PAIR || '');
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
    const care=finalCallStatus(evidence,s.memberId,+now,paymentRef);
    // Supplemental facts are separate from the authoritative decision.
    const facts=care.onePlusOne==='review'||care.premium90==='review' ? await readOwnerFacts(env,s,+now) : null;
    return json({ok:true,status:'preview',facts,payment_available:false,package_label:offer.package_label,
      current_expires_at:s.memberProfile.membership_expires_at,amount_thb:offer.amount_thb,
      membership_years:offer.membership_years,care});
  } catch { return deny(); }
}
