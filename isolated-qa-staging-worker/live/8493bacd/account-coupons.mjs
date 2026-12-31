// Only the session owner may supply evidence. In particular, never pick a row
// from readScenarios(), which is a switcher containing three unrelated people.
import {subjectDigest} from './private-handoff/customer-identity.mjs';
import {assessCare} from './care-qa-scenarios.mjs';
import {FINAL_CALL_START_MS, PHASE2_CONFIRMED_BEFORE_MS as cutoff} from './scripts/care-back-phase2-premium-preview.mjs';
import {finalCallStatus} from './shared/renewal-final-call.mjs';

const deadline = new Date(cutoff - 1).toISOString();
const deadlineText = new Intl.DateTimeFormat('th-TH', {
  timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'
}).format(cutoff - 1) + ' เวลา 23:59 น. ตามเวลาไทย';
const premium = {id:'care-back-premium90', title:'โบนัสต่ออายุ Premium', valueLabel:'+90 วัน'};
const reviewing = {...premium,state:'review_required'};

// Synthetic 1+1 histories for the two isolated receipt owners, independent
// of both the switcher and the Premium checkout. No member or LINE IDs.
// Each key pins (member, verified account, receipt allocation) together.
const qaHistories = new Map([
  ['7acad4dd822f755640b2f951a60832f0fc3839f44086dba7f76fbc0ddb7a4c66',
    {signupDate:'2026-09-29',grantState:'absent'}],
  ['3539691a2e82081a06bb86495c00810df20c66f548a241b1aacb3e7c0a783655',
    {signupDate:'2026-09-29',grantState:'applied'}],
]);

async function isolatedHistory(env,access,memberId,ref) {
  if (env.QA_ENABLED !== 'true' || env.PRIVATE_HANDOFF_QA !== 'true' ||
      !access.subject || access.status !== 200 || access.privateMember !== true) return null;
  const key = await subjectDigest('kenji-cta/checkout/v2:' + await subjectDigest(access.subject));
  if (key !== access.accountKey) return null;
  const owner = await subjectDigest(JSON.stringify(['qa-1plus1-v1',memberId,key,ref]));
  const row = qaHistories.get(owner);
  return row ? {memberId,qaHistory:true,onePlusOne:{memberId,...row}} : null;
}

async function evidenceForOwner(env, access) {
  if (!env.MY_STATUS_CARE_BACK_EVIDENCE?.fetch) return null;
  // Same two isolated receipt owners as qa-linked-receipt. The directory
  // decides the allocation, but never substitutes another account's key.
  const ref = access.standard ? 'QA-CB-STD-20261125-CC07' : 'QA-CB-PRE-20261015-CC07';
  const row = await env.QA_STORAGE.get('care-back-qa/v1/grant-audit/20261127-cc07/'+ref+'/receipt-owner.json');
  const owner = await row?.json();
  const member = owner?.memberId;
  if (owner?.accountKey !== access.accountKey || !/^[A-Za-z0-9_-]{1,128}$/.test(member || '') ||
      member.startsWith('CB_QA_')) return null;
  const binding = await subjectDigest(JSON.stringify([member,access.subject]));
  const url = new URL('https://care-back-evidence.internal/v1/member/evidence');
  url.searchParams.set('memberId',member);
  const response = await env.MY_STATUS_CARE_BACK_EVIDENCE.fetch(new Request(url,{
    method:'GET',cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(2000),
    headers:{'x-mmd-account-binding':binding}
  }));
  if (response.status === 404 && (await response.json()).code === 'qa_owner_sources_absent')
    return isolatedHistory(env,access,member,ref);
  if (response.status !== 200) return null;
  const data = await response.json();
  if (data?.accountChecked !== true || data.memberId !== member ||
      data.premium90?.memberId !== member || data.premium90.evidenceSourcesReady !== true ||
      (data.onePlusOne?.memberId !== undefined && data.onePlusOne.memberId !== member)) return null;
  return data;
}

function canRenew(record, now) {
  const p = record?.premium90, term = p?.entitlement;
  return now >= FINAL_CALL_START_MS && now < cutoff && p?.memberState === 'premium' &&
    p.grantState === 'absent' && !p.receipt && p.historyComplete === true &&
    Array.isArray(p.evidence) && !p.evidence.length && term?.memberId === record.memberId &&
    term.tier === 'premium' && term.uniqueCurrentTerm === true && term.id && term.revision &&
    Date.parse(term.expireAt) > now &&
    new Date(Date.parse(term.expireAt)+7*3600000).toISOString().slice(0,10) === record.accountExpiry;
}

function verifiedDay(paid) {
  const {term,grant,audit} = paid;
  const expiry = Date.parse(term?.effectiveExpiry);
  if (!grant?.id || grant.days !== 90 || !audit?.id || !audit.paymentRef ||
      audit.entitlementId !== term?.id || audit.paymentRef !== term?.id ||
      !Number.isSafeInteger(audit.confirmedAt) || audit.confirmedAt < FINAL_CALL_START_MS ||
      audit.confirmedAt >= cutoff || expiry - Date.parse(term.baseExpiry) !== 90*86400000) return null;
  return new Date(expiry+7*3600000).toISOString().slice(0,10);
}

// A receipt fingerprint is only a comparison value. Re-read the signed-in
// account on every visit, never query a ledger by a browser-supplied ID.
async function issued(access,day,ids,confirmedAt) {
  const reference = await subjectDigest(JSON.stringify([premium.id,access.accountKey,...ids,day,confirmedAt]));
  return {...premium,state:'issued',expiresAt:day,reference:'cb90-'+reference,
    issuedAt:new Date(confirmedAt).toISOString()};
}

export async function accountCoupons(request,env,access,readCheckout) {
  if (!/^[a-f0-9]{64}$/.test(access.accountKey || '') || !env.QA_STORAGE ||
      env.QA_LINE_CHANNEL_ID !== '2012247942' || env.QA_LIFF_ID !== '2012247942-w3oDpgpB') return [];
  const [history,checkout] = await Promise.allSettled([
    evidenceForOwner(env,access),
    readCheckout?.(request,env,access.accountKey)
  ]);
  const record = history.value;
  const now = Date.now();
  const member = record?.memberId;
  const state = assessCare(record,member,now);
  const result = [];
  // MY STATUS reads the original checkout. The after-cutoff test checkout
  // is separate and cannot be selected by a coupon URL or a browser switch.
  const paid = checkout.value;
  if (paid?.grant) {
    const day = verifiedDay(paid);
    if (!day || (state.premium90 === 'applied' && state.expiresAt !== day)) result.push(reviewing);
    else result.push(await issued(access,day,['checkout',paid.audit.paymentRef,paid.audit.id,
      paid.grant.id,paid.term.effectiveExpiry],paid.audit.confirmedAt));
  } else if (checkout.status === 'rejected' || (paid && state.premium90 === 'applied')) {
    result.push(reviewing);
  } else if (state.premium90 === 'applied') {
    const {receipt,evidence} = record.premium90;
    const payment = evidence.find(row=>row.paymentRef===receipt.paymentRef);
    result.push(await issued(access,state.expiresAt,['history',member,receipt.paymentRef,
      receipt.entitlementId,receipt.revision,receipt.after],payment.earliestProvenConfirmedAt));
  } else if (state.premium90 === 'eligible') {
    // The verification already happened. Never ask the member to pay again.
    result.push({...premium,state:'eligible'});
  } else if (state.premium90 === 'recorded') {
    result.push({...reviewing,scopeLabel:'รอตรวจใบรับ'});
  } else if (paid === null && canRenew(record,now)) {
    result.push({...premium,state:'available',expiresAt:deadline,scopeLabel:deadlineText,
      cta:{label:'ไปยืนยันยอด',url:'/member/liff?intent=renew&view=package'}});
  } else if (record?.premium90?.memberState === 'premium' || paid || history.status === 'rejected') {
    result.push(reviewing);
  }
  // The signup cutoff is independent of Premium tier. Only an authoritative
  // absent grant and complete history qualify, never the discount wallet.
  if (record && (record.qaHistory || ['standard','premium'].includes(record.premium90?.memberState)) &&
      finalCallStatus({memberId:member,onePlusOne:record.onePlusOne},member,now,null).onePlusOne === 'check') {
    result.push({id:'care-back-1plus1',title:'CARE BACK 1+1',state:'eligible',expiresAt:deadline,
      ...(record.qaHistory ? {scopeLabel:'บัญชีทดสอบ'} : {})});
  }
  return result;
}
