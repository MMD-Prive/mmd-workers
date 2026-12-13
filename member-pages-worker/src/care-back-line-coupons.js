// Production LIFF. Read the signed-in account only. There are no QA fallbacks.
import { readMemberAppSession } from './member-app-api-runtime.js';
import { MEMBER_APP_WISH_READBACK_INTERNALS as wish } from './member-app-api.js';
import { getCareBackStore } from './care-back-claim-store.js';
import { readCareBackPhase1Recovery } from './care-back-phase1-recovery.js';
import { isPremiumRenewalSnapshot } from './care-back-renewal-status.js';
import { confirmedRenewalOnly } from '../../shared/care-back-renewal-source.mjs';
import { finalCallStatus } from '../../shared/renewal-final-call.mjs';
import { PHASE2_CONFIRMED_BEFORE_MS as cutoff } from '../../scripts/care-back-phase2-premium-preview.mjs';

const hosts = new Set(['https://mmdbkk.com','https://www.mmdbkk.com']);
const premium = {id:'care-back-premium90',title:'โบนัสต่ออายุ Premium',valueLabel:'+90 วัน'};
const review = {...premium,state:'review_required'};
const checkingPair = {id:'care-back-history',title:'CARE BACK 1+1 ปี',state:'review_required',
  scopeLabel:'กำลังตรวจสอบประวัติการรับสิทธิ์'};
const reply = (coupons=[],status=200) => Response.json(status===200 ?
  {ok:true,data:{resolution:'resolved',coupons}} : {ok:false}, {
  status, headers:{'cache-control':'private, no-store',vary:'Cookie','x-content-type-options':'nosniff'}
});

async function readEvidence(env, member) {
  if (!env.MY_STATUS_CARE_BACK_EVIDENCE?.fetch) return null;
  const u = new URL('https://care-back-evidence.internal/v1/member/evidence');
  u.searchParams.set('memberId',member);
  const res = await env.MY_STATUS_CARE_BACK_EVIDENCE.fetch(new Request(u,{
    method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(3000)
  }));
  if (res.status!==200) return null;
  const record = await res.json();
  if (record?.memberId!==member || record.qaHistory || record.simulated || record.accountChecked !== undefined ||
      record.onePlusOne?.simulated || record.premium90?.simulated ||
      (record.onePlusOne?.memberId !== undefined && record.onePlusOne.memberId !== member) ||
      (record.premium90 && record.premium90.memberId!==member)) return null;
  return record;
}

// Compare the opaque value only after selecting the receipt through the session.
async function issued(secret,session,item,p,expiry) {
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['sign']);
  const proof = JSON.stringify(['care-back-status-v1',session.memberId,session.lineUserId,
    item.paymentRef,p.receipt.entitlementId,p.receipt.revision,item.earliestProvenConfirmedAt,expiry]);
  const bytes = await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(proof));
  const reference = 'cb90-'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  return {...premium,state:'issued',reference,issuedAt:new Date(item.earliestProvenConfirmedAt).toISOString(),
    expiresAt:new Date(Date.parse(expiry)+7*3600000).toISOString().slice(0,10)};
}

async function campaign(env,s,now) {
  const member = s.memberId;
  const record = await readEvidence(env,member).catch(()=>null);
  const p = record?.premium90;
  const paid = await isPremiumRenewalSnapshot(s.paymentSnapshot);
  const ref = paid ? s.paymentSnapshot.paymentRef : p?.receipt?.paymentRef;
  const state = finalCallStatus(record,member,now,ref);
  const result = [];
  const matches = Array.isArray(p?.evidence) && ref ? p.evidence.filter(x=>x?.paymentRef===ref) : [];
  const item = matches.length===1 ? matches[0] : null;
  const verified = item?.memberId===member && !item.simulated && item.tier==='premium' && item.action==='renewal' &&
    item.disposition==='confirmed' && item.authoritative===true &&
    Date.parse(item.earliestProvenConfirmedAt)<=now && Date.parse(item.earliestProvenConfirmedAt)<cutoff;
  if (verified && state.premium90==='applied' && state.membershipExpiresAt && p.receipt &&
      !p.receipt.simulated && !p.entitlement?.simulated &&
      p.entitlement?.memberId===member && p.entitlement.expireAt===state.membershipExpiresAt) {
    result.push(await issued(env.LIFF_SESSION_SECRET,s,item,p,state.membershipExpiresAt));
  } else if (verified && state.premium90==='eligible' && now<cutoff && !p.receipt &&
      p.entitlement?.paymentRef===ref && !p.entitlement.simulated) {
    result.push({...premium,state:'eligible'});
  } else if (paid || p?.memberState==='premium' || /^premium$/i.test(s.memberProfile?.tier || '')) {
    // #3533 can confirm settlement but cannot attest to a grant by itself.
    const journal = paid && !env.MY_STATUS_CARE_BACK_EVIDENCE
      ? await confirmedRenewalOnly(env,s,now).catch(()=>null) : null;
    result.push(review);
    if (journal?.paymentStatus==='confirmed') {
      result.push({id:'care-back-renewal-confirmed',title:'ยืนยันยอดต่ออายุ Premium แล้ว',
        state:'review_required',scopeLabel:'กำลังตรวจสอบสิทธิ์โบนัส +90 วัน'});
    }
  }
  // An existing grant remains in the membership ledger. Never offer it a second time.
  if (state.onePlusOne==='check' && now<cutoff) {
    result.push({id:'care-back-1plus1',title:'CARE BACK 1+1 ปี',state:'eligible',
      expiresAt:new Date(cutoff-1).toISOString()});

  } else if (now<cutoff && state.onePlusOne==='review') {
    result.push(checkingPair);
  }
  return result;
}

// Read the wallet without invoking claim repair, session rotation or redemption.
async function wallet(request,env,s,now) {
  const snapshot = await wish.readWishIdentitySnapshot(request,env);
  if (!snapshot || snapshot.memberId!==s.memberId) throw Error('identity_changed');
  const recovered = await readCareBackPhase1Recovery(env,s.lineUserId);
  const w = recovered ? {...recovered,status:recovered.customer_state} :
    await getCareBackStore(env).readCouponWallet({identityHash:snapshot.identityKey,memberId:s.memberId,now:new Date(now)});
  if (w?.status==='wish_required') return [];
  const exp = Date.parse(w?.expires_at);
  const pct = Number(w?.approved_discount_percent);
  const valid = w?.status==='ready' && exp>now && pct>0 && pct<=10;
  const state = valid ? 'available' : w?.status==='used' ? 'used' :
    w?.status==='expired'||exp<=now ? 'expired' : ['revoked','invalid'].includes(w?.status) ? 'voided' : 'review_required';
  return [{id:'care-back',title:'CARE BACK',state,...(valid ?
    {valueLabel:'ส่วนลด '+pct+'%',expiresAt:w.expires_at,approvedDiscountPercent:pct,scopeLabel:'ใช้ได้ครั้งเดียว'} : {})}];
}

export async function lineCoupons(request,env) {
  const u = new URL(request.url);
  if (u.pathname!=='/api/member/app/coupons' || !hosts.has(u.origin) ||
      env.QA_ENABLED==='true' || env.MY_MMD_CARE_BACK_LIFF_ENABLED!=='true') return reply([],404);
  if (request.method!=='GET') return reply([],405);
  if ((request.headers.has('origin') && request.headers.get('origin')!==u.origin) ||
      request.headers.get('sec-fetch-site')==='cross-site') return reply([],403);
  const status = u.searchParams.get('status');
  if (u.search && (u.searchParams.size!==1 || !/^cb90-[a-f0-9]{64}$/.test(status||''))) return reply([],400);
  const names = (request.headers.get('cookie')||'').split(';').map(v=>v.split('=',1)[0].trim());
  if (names.filter(n=>n==='__Host-mmd_liff_session').length!==1) return reply([],401);
  try {
    // Pin both existing readers to one KV snapshot. No write methods are exposed.
    let sessionRead;
    const kv=env.LIFF_IDENTITY_KV;
    const scoped={...env, LIFF_IDENTITY_KV:{async get(key,kind) {
      if (!/^liff:session:[a-f0-9]{64}$/.test(key) || kind!=='json') return null;
      if (!sessionRead) sessionRead={key,value:await kv.get(key,kind)};
      const row=sessionRead.value;
      return key===sessionRead.key && Number.isFinite(Number(row?.expires_at)) ? row : null;
    }}};
    const s = await readMemberAppSession(request,scoped,{throwOnUnavailable:true});
    if (!s?.memberExists || s.readGraceOnly || !/^[a-zA-Z0-9_-]{1,128}$/.test(s.memberId||'') ||
        /^CB_QA_/.test(s.memberId) || !s.lineUserId || String(env.LIFF_SESSION_SECRET||'').length<32) return reply([],401);
    const now = Date.now();
    if (status) {
      const rows = await campaign(env,s,now);
      return reply(rows.filter(r=>r.state==='issued' && r.reference===status));
    }
    const [cards,ordinary] = await Promise.all([
      campaign(env,s,now),wallet(request,scoped,s,now).catch(()=>[{id:'care-back',title:'CARE BACK',state:'review_required'}])
    ]);
    return reply([...cards,...ordinary]);
  } catch { return reply([],503); }
}
