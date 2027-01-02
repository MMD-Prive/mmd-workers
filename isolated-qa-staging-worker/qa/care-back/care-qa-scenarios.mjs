// The QA switcher reads fixed examples only. The signed-in member's personal
// receipt comes from premiumD1Qa.status(), never from these three examples.
import { CAMPAIGN, FINAL_CALL_START_MS, PHASE2_CONFIRMED_BEFORE_MS, previewPremium90 } from './scripts/care-back-phase2-premium-preview.mjs';
import { finalCallStatus } from './shared/renewal-final-call.mjs';
import { subjectDigest } from './private-handoff/customer-identity.mjs';

const review = () => ({onePlusOne:'review', premium90:'review'});
const sameDay = (instant, date) => Number.isFinite(Date.parse(instant)) &&
  new Date(Date.parse(instant) + 7 * 3600000).toISOString().slice(0,10) === date;

// Read only: historical signup receipts cannot authorize a new grant.
function recordedSignupMatches(row, term, receipt) {
  const key = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  const instant = value => {
    if (typeof value !== 'string' ||
        !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(value)) return NaN;
    const day = new Date(value.slice(0,10) + 'T00:00:00Z');
    return Number.isFinite(+day) && day.toISOString().slice(0,10) === value.slice(0,10) ? Date.parse(value) : NaN;
  };
  const paid = instant(row.provenPaidLowerBoundAt);
  const confirmed = instant(row.earliestProvenConfirmedAt);
  const after = instant(receipt.after);
  return key(row.memberId) && key(row.paymentRef) && key(term.id) &&
    term.uniqueCurrentTerm === true && term.tier === 'premium' && row.tier === 'premium' &&
    typeof term.revision === 'string' && term.revision.trim().length > 0 &&
    paid >= FINAL_CALL_START_MS && confirmed >= paid && confirmed < PHASE2_CONFIRMED_BEFORE_MS &&
    after - instant(receipt.before) === 90 * 86400000 && new Date(after).toISOString() === receipt.after;
}

export function assessCare(record, memberId, now) {
  const p = record?.premium90;
  if (!memberId || record?.accountChecked !== true || record.memberId !== memberId ||
      p?.memberId !== memberId || p.evidenceSourcesReady !== true || p.memberState !== 'premium' ||
      !Number.isFinite(now)) return review();

  // Reuse #3525 for 1+1, including retention of grants after the window closes.
  if (record.onePlusOne?.memberId !== undefined && record.onePlusOne.memberId !== memberId) return review();
  const {onePlusOne} = finalCallStatus({memberId,onePlusOne:record.onePlusOne}, memberId, now, null);
  const result = {onePlusOne,premium90:'review'};
  const applied = p.grantState === 'applied';
  if (applied && !p.receipt) {
    if ((p.entitlement && p.entitlement.memberId !== memberId) ||
        (p.evidence && (!Array.isArray(p.evidence) || p.evidence.some(row=>row?.memberId !== memberId)))) return result;
    return {...result,premium90:'recorded'};
  }
  if ((!applied && p.grantState !== 'absent') || (!applied && p.receipt) ||
      p.historyComplete !== true || !Array.isArray(p.evidence) || !p.evidence.length ||
      p.entitlement?.memberId !== memberId || !sameDay(p.entitlement.expireAt,record.accountExpiry)) return result;
  const refs = new Set();
  for (const row of p.evidence) {
    if (row?.memberId !== memberId || !row.paymentRef || refs.has(row.paymentRef) ||
        row.authoritative !== true || row.disposition !== 'confirmed' ||
        !(Date.parse(row.earliestProvenConfirmedAt) <= now)) return result;
    refs.add(row.paymentRef);
  }
  const recent = p.evidence.filter(row => Date.parse(row.provenPaidLowerBoundAt) >= FINAL_CALL_START_MS);
  if (!applied) {
    // The original single-payment QA fixture predates term.paymentRef.
    // Never guess between multiple payments, or accept a conflicting link.
    const linked = p.entitlement.paymentRef === undefined
      ? (refs.size === 1 ? recent : [])
      : recent.filter(row => row.paymentRef === p.entitlement.paymentRef);
    if (previewPremium90(p).status === 'preview' &&
        previewPremium90({...p,evidence:linked}).status === 'preview') result.premium90 = 'eligible';
    return result;
  }

  const r = p.receipt, term = p.entitlement;
  if (r.memberId !== memberId || r.campaign !== CAMPAIGN || r.entitlementId !== term.id ||
      r.revision !== term.revision || r.paymentRef !== term.paymentRef || r.after !== term.expireAt) return result;
  const linked = recent.filter(row => row.paymentRef === r.paymentRef);
  if (linked.length !== 1) return result;
  if (linked[0].action === 'signup') {
    return recordedSignupMatches(linked[0],term,r)
      ? {...result,premium90:'applied',expiresAt:record.accountExpiry} : result;
  }
  const original = previewPremium90({...p,grantState:'absent',
    evidence:linked,
    entitlement:{...term,expireAt:r.before}});
  if (original.status !== 'preview' || original.after !== r.after) return result;
  return {...result,premium90:'applied',expiresAt:record.accountExpiry};
}

export async function readScenarios(env, id, linkedCustomerId) {
  if (env.QA_ENABLED !== 'true' || env.QA_LINE_CHANNEL_ID !== '2012247942' ||
      env.QA_LIFF_ID !== '2012247942-w3oDpgpB' || !/^[a-f0-9]{64}$/.test(env.QA_MODELING_SUBJECT_SHA256) ||
      !env.MY_STATUS_CARE_BACK_EVIDENCE?.fetch || !/^[a-f0-9-]{36}$/.test(id)) return null;
  const [s,l] = await Promise.all([env.QA_STORAGE.get('session/'+id),
    env.QA_STORAGE.get('private-qa/v1/customer-session/'+id)]);
  const link = await l?.json(), expiry = Number(await s?.text());
  if (!link || !Number.isSafeInteger(expiry) || expiry <= Date.now() || link.expiresAt !== expiry ||
      link.subjectDigest !== env.QA_MODELING_SUBJECT_SHA256 || !await linkedCustomerId(env,link)) return null;

  const now = Date.now();
  const cases = await Promise.all(['eligible','applied','review'].map(async key => {
    const memberId = 'CB_QA_' + key;
    // Existing Modeling-only fixture binding. Never use a request-supplied member or LINE ID.
    const binding = await subjectDigest(JSON.stringify([memberId,'line_X']));
    const url = new URL('https://care-back-evidence.internal/v1/member/evidence');
    url.searchParams.set('memberId', memberId);
    const res = await env.MY_STATUS_CARE_BACK_EVIDENCE.fetch(new Request(url, {
      method:'GET',signal:AbortSignal.timeout(2000),redirect:'manual',cache:'no-store',
      headers:{'x-mmd-account-binding':binding}
    }));
    if (!res.ok) return null;
    const record = await res.json();
    if (record?.accountExpiry !== '2028-12-01' || record.memberId !== memberId ||
        record.accountChecked !== true || record.premium90?.memberId !== memberId ||
        record.premium90?.memberState !== 'premium' || record.premium90.evidenceSourcesReady !== true) return null;
    return assessCare(record,memberId,now);
  }));
  return expiry > Date.now() && cases.every(Boolean) ? cases : null;
}
