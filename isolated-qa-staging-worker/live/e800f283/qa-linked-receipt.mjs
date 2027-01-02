// Only used by the two authenticated LINE QA identities on the isolated host.
// The allocation is fixed, while ownership, evidence and term dates are read afresh.
import {subjectDigest} from './private-handoff/customer-identity.mjs';
import {isTemporaryQa} from './auth-worker/src/paid-term-scope.mjs';
import {resolveMemberEntitlements} from './member-entitlement-resolver.js';

const grants = {
  Standard: {ref:'QA-CB-STD-20261125-CC07', member:'688b712069f8b5406c4ba5a207d62c6bf8532eb1e81033c438276d388414f336',
    term:'1_year_plus_180_days',rule:'1_year_from_verified_payment_plus_phase2_first_standard_2026'},
  // Only this isolated test case was checked for absence of a previous QA ledger.
  Premium: {standalonePoints:true,ref:'QA-CB-PRE-20261015-CC07', member:'69eaccfa5fb90f284ef0f4321814435de4dc271b31ed18a14b5cd0eed2b28804',
    term:'1_year_plus_1_year',rule:'1_year_from_current_expiry_plus_october_prepaid_premium_2026'}
};
const instant = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ||
    !Number.isFinite(Date.parse(value)) || new Date(value.slice(0,10)).toISOString().slice(0,10)!==value.slice(0,10))
    throw Error('invalid date');
  return Date.parse(value);
};
const tainted = row => {
  if(!row) return true;
  const f=row.fields||row;
  return isTemporaryQa(row)||[row.id,f.member_id,f.entitlement_id,f.payment_ref,f.source_ref].some(x=>/QA-P08/i.test(x||''))||
    (Date.parse(f.start_at)===Date.parse('2026-12-01T23:00:50.567Z') && Date.parse(f.expire_at)===Date.parse('2026-12-02T01:00:50.567Z'))||
    [f.status,f.member_status,f.member_lifecycle_status,f.access_status,f['Membership Status']]
      .some(x=>/^(blocked|suspended|void|reversed|revoked|refunded|cancelled|canceled|pending_review|unpaid|rejected)$/i.test(String(x||'').trim()));
};

// Fetch opaque JSON text only. Never parse, resolve, or log a decision here.
export async function loadQaReceiptBytes(env, standard, accountKey) {
  if (env.QA_ENABLED !== 'true' || env.PRIVATE_HANDOFF_QA !== 'true' ||
      typeof standard !== 'boolean' || !/^[a-f0-9]{64}$/.test(accountKey || '')) return null;
  const {ref} = grants[standard ? 'Standard' : 'Premium'];
  try {
    const raw = await Promise.all(['receipt-owner','verified-payment','entitlement'].map(async name => {
      const item = await env.QA_STORAGE.get('care-back-qa/v1/grant-audit/20261127-cc07/'+ref+'/'+name+'.json');
      return item ? item.text() : null;
    }));
    return {ref, accountKey, raw};
  } catch {
    // Settle failures even when the directory denies access before storage finishes.
    return null;
  }
}

export async function verifyLinkedQaReceipt(env,access,loaded,onVerifiedPayment) {
  if(env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||access?.status!==200||
     access.privateMember!==true||!access.subject||!/^[a-f0-9]{64}$/.test(access.accountKey||''))return null;
  const tier=access.standard?'Standard':'Premium', code=tier.toLowerCase();
  if (access.subject!==(access.standard?env.QA_LINE_SUBJECT:access.premiumSubject)||
      access.premiumSubject===env.QA_LINE_SUBJECT) return null;
  const {ref,member,rule,term}=grants[tier];
  const done=(why,value=null)=>{console.info('QA_RECEIPT_STATUS_V1 '+tier+' '+why);return value};
  if (!loaded || loaded.ref!==ref || loaded.accountKey!==access.accountKey ||
      !Array.isArray(loaded.raw) || loaded.raw.length!==3 ||
      !loaded.raw.every(value=>typeof value==='string')) return done('unavailable');
  try{
    const [b,i,e]=loaded.raw.map(value=>JSON.parse(value));
    if(!b||b.accountKey!==access.accountKey||!b.memberId||await subjectDigest(b.memberId)!==member)
      return done('owner_mismatch');
    if(i?.synthetic!==true||i.environment!=='isolated-qa'||!i.account?.id||!e?.id||
      i.account.fields?.member_id!==b.memberId||[i.account,i.payment,i.proof,e].some(tainted))return done('excluded');
    const p=i.payment.fields,q=i.proof.fields,t=e.fields;
    const linked=f=>f.member?.length===1&&f.member[0]===i.account.id;
    if(![p,q,t].every(f=>linked(f)&&f.payment_ref===ref)||[p,t].some(f=>f.member_id!==b.memberId||f.package_code!==code)||
      p.payment_stage!=='membership'||p['Payment Status']!=='paid'||p['Verification Status']!=='verified'||
      q.status!=='verified'||!Number.isSafeInteger(p.amount_thb)||p.amount_thb<=0||p.amount_thb!==q.amount_thb||
      t.source_ref!=='payment:'+ref||t.membership_expiry_rule!==rule||t.membership_term!==term)
      return done('unverified');
    const now=Date.now(),paid=instant(p['Payment Date']),verified=instant(q.verified_at);
    if(verified<paid||verified>now||paid>instant(t.start_at))return done('approval_time');
    const valid=f=>linked(f)&&f.member_id===b.memberId&&f.entitlement_id&&f.package_code===code&&
      f.capability==='private_'+code&&[f.member_status,f.member_lifecycle_status,f.access_status].every(s=>s==='active')&&
      instant(f.start_at)<instant(f.expire_at);
    const marks=String(t.notes||'').split('\n').filter(x=>x==='[CARE_BACK_PREMIUM_90_2026]').length;
    if(!valid(t)||marks!==(access.standard?0:1))return done('terms');
    // A confirmed, consecutive renewal extends the end date without granting early access.
    const periods=[e];
    if(!access.standard){
      const prev=i.prior?.fields;
      if(!i.prior?.id||tainted(i.prior)||!valid(prev)||i.prior.id===e.id||prev.entitlement_id===t.entitlement_id||
        !prev.source_ref?.startsWith('qa-prior-membership')||instant(prev.expire_at)!==instant(t.start_at))
        return done('prior_mismatch');
      if(now<instant(t.start_at))periods.unshift(i.prior);
    }else if(i.prior)return done('unexpected_prior');
    const resolved=resolveMemberEntitlements(periods,{now});
    const live=resolved.entitlements.filter(v=>['active','expiring_soon'].includes(v.lifecycle));
    if(resolved.member_blocked||resolved.entitlements.length!==periods.length||live.length!==1||
      live[0].capability!==t.capability||instant(t.expire_at)<=now)return done('no_active_term');
    const expiresAt=new Date(instant(t.expire_at)+7*3600000).toISOString().slice(0,10);
    // Only a fully verified, owner-linked synthetic receipt can enter the QA points view.
    // Keep the payment reference and internal identifiers out of the public member response.
    const evidenceIds=await Promise.all([i.payment.id && subjectDigest('payment:'+i.payment.id),
      i.proof.id && subjectDigest('proof:'+i.proof.id)].filter(Boolean));
    onVerifiedPayment?.({ref,accountKey:access.accountKey,memberId:b.memberId,evidenceIds,
      standalone:grants[tier].standalonePoints===true,stage:p.payment_stage,amount:p.amount_thb,verifiedAt:q.verified_at});
    return done('verified',{tier,state:'active',expiresAt});
  }catch{return done('unavailable')}
}

// Background indexing only. Never grants a user session or membership.
export async function qaReceiptOwner(store,standard,accountKey) {
  const {ref,member}=grants[standard?'Standard':'Premium'];
  const row=await store.get('care-back-qa/v1/grant-audit/20261127-cc07/'+ref+'/receipt-owner.json');
  const owner=await row?.json();
  if(!owner?.memberId || owner.accountKey!==accountKey || await subjectDigest(owner.memberId)!==member)
    throw Error('QA receipt owner mismatch');
  return {ref,accountKey,memberId:owner.memberId};
}
