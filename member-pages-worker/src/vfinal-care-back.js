import {finalCallStatus} from '../../shared/renewal-final-call.mjs';
import {FINAL_CALL_START_MS, PHASE2_CONFIRMED_BEFORE_MS as cutoff} from '../../scripts/care-back-phase2-premium-preview.mjs';

const premium = {id:'care-back-premium90', title:'โบนัสต่ออายุ Premium'};
const review = {...premium, state:'review_required'};
const headers = {'cache-control':'private, no-store', vary:'Cookie', 'referrer-policy':'no-referrer'};
const fail = status => Response.json({ok:false, error:{code:'COUPONS_UNAVAILABLE'}}, {headers,status});
const resolved = coupons => Response.json({ok:true, data:{resolution:'resolved',coupons}}, {headers});

async function digest(parts) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
}

async function readEvidence(service, owner) {
  const {memberId,lineUserId} = owner;
  const binding = await digest([memberId,lineUserId]);
  const url = new URL('https://care-back-evidence.internal/v1/member/evidence');
  url.searchParams.set('memberId', memberId);
  const response = await service.fetch(new Request(url, {
    headers:{'x-mmd-receipt-owner':binding}, redirect:'error', cache:'no-store',
    signal:AbortSignal.timeout(6500)
  }));
  if (response.status !== 200) throw Error('evidence unavailable');
  const data = await response.json();
  if (data?.memberId !== memberId || data.accountBinding !== binding || data.qaHistory ||
      data.simulated || data.premium90?.memberId !== memberId ||
      (data.onePlusOne?.memberId != null && data.onePlusOne.memberId !== memberId))
    throw Error('unverified evidence');
  return data;
}

// Only the independently confirmed member, paid term and original grant can
// produce a receipt. Never use a client reference as a key into the ledger.
async function premiumCoupon(data, owner, now) {
  const p = data.premium90;
  if (p.memberState !== 'premium') return null;
  if (p.grantState === 'applied' && !p.receipt) return {...review, scopeLabel:'รอตรวจใบรับ'};
  const term = p.entitlement;
  const day = Date.parse(term?.expireAt) + 7 * 3600000;
  if (term?.memberId !== owner.memberId || term.tier !== 'premium' || term.uniqueCurrentTerm !== true ||
      !term.id || !term.revision || !Number.isFinite(day) ||
      new Date(day).toISOString().slice(0,10) !== data.accountExpiry ||
      !Array.isArray(p.evidence) || p.historyComplete !== true ||
      p.evidence.some(row => row?.memberId !== owner.memberId || !row.paymentRef ||
        row.authoritative !== true || row.disposition !== 'confirmed' ||
        !(Date.parse(row.earliestProvenConfirmedAt) <= now)) ||
      new Set(p.evidence.map(row => row.paymentRef)).size !== p.evidence.length) return review;
  if (p.grantState === 'absent' && !p.receipt && !p.evidence.length) {
    if (now < FINAL_CALL_START_MS || now >= cutoff || Date.parse(term.expireAt) <= now) return null;
    return {...premium,state:'available',scopeLabel:'31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย',
      cta:{label:'ไปยืนยันยอด',url:'/member/liff?intent=renew&view=package'}};
  }
  const payment = p.evidence.find(row => row.paymentRef === term.paymentRef);
  if (!payment || payment.tier !== 'premium' || payment.action !== 'renewal') return review;
  const result = finalCallStatus(data, owner.memberId, now, term.paymentRef);
  if (result.premium90 === 'eligible' && !p.receipt) return {...premium,state:'eligible'};
  if (result.premium90 !== 'applied' || !result.membershipExpiresAt ||
      result.membershipExpiresAt !== term.expireAt) return review;

  const issuedAt = new Date(payment.earliestProvenConfirmedAt).toISOString();
  const fingerprint = await digest([premium.id,owner.identityHash,owner.memberId,term.paymentRef,
    term.id,term.revision,p.receipt.before,p.receipt.after,issuedAt]);
  return {...premium, state:'issued', reference:'cb90-'+fingerprint, issuedAt, expiresAt:data.accountExpiry};
}

export async function readCareBackCoupons(request, env, readOwner, readWallet, now = Date.now()) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return fail(405);
  const ref = url.searchParams.get('status');
  if (!/^\/api\/member\/app\/coupons\/?$/.test(url.pathname)) return fail(404);
  if (url.search && (url.searchParams.size !== 1 || !/^cb90-[a-f0-9]{64}$/.test(ref))) return fail(400);
  if ((request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd_liff_session\s*=/g) || []).length > 1)
    return fail(403);
  try {
    const owner = await readOwner(request, env);
    if (!owner) return fail(401);
    const data = await readEvidence(env.MY_STATUS_CARE_BACK_EVIDENCE, owner);
    const card = await premiumCoupon(data, owner, now);
    if (ref) return resolved(card?.state === 'issued' && card.reference === ref ? [card] : []);

    const coupons = card ? [card] : [];
    const state = finalCallStatus(data, owner.memberId, now, null);
    if (['standard','premium'].includes(data.premium90.memberState) && state.onePlusOne === 'check')
      coupons.push({id:'care-back-1plus1',title:'CARE BACK 1+1',state:'eligible',
        expiresAt:new Date(cutoff-1).toISOString()});
    const wallet = await readWallet(owner);
    return resolved([...coupons,...wallet]);
  } catch {
    return fail(503);
  }
}
