// Private, read-only source for an approved payment or an authenticated session.
// No caller-supplied rows, dates or grant state. Never infer an absent +90 grant.
import { evidenceFor, fields, iso, linkExactly, norm, one, ref } from './care-back-payment-evidence.mjs';
import { FINAL_CALL_START_MS } from '../scripts/care-back-phase2-premium-preview.mjs';

const base = 'appsV1ILPRfIjkaYg';
const schema = {
  payments: ['tblWGGJJOx5eBvBZJ',['payment_ref','Payment Date','Payment Status','Verification Status','Package Code','session_id','payment_stage','Member','Amount']],
  members: ['tblgWc5VRon5o8Mhk',['member_id','line_id','Membership Status','Membership Tier','Payments','MMD — Member Entitlements']],
  entitlements: ['tblNImdF9PKAxhXGi',['entitlement_id','member','member_id','line_user_id','payment_ref','start_at','expire_at','grace_until','membership_term','membership_expiry_rule','member_status','member_lifecycle_status','access_status','package_code','entitlement_level','capability','relationship_tier','target_package_label','source_ref','benefit_reversed_at']],
  proofs: ['tblfJfM4Sqag9zrLi',['payment_ref','status','payment','member','MMD — LIFF Renewal Sessions','amount_thb','paid_at']],
  renewals: ['tblXjQFwo0A2cHseh',['renewal_session_id','payment_intent_session_id','liff_intent','line_user_id','requested_package','renewal_flow_status','renewal_amount_thb','Member Entitlement']],
  audits: ['tblBKz15qVNQPhbAf',['Action','Target','Result','Reason','Event ID','Source Ref','Created At (ISO)','Before JSON','After JSON']],
};
const key = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const record = s => typeof s === 'string' && /^rec[a-zA-Z0-9]{14}$/.test(s);
const line = s => typeof s === 'string' && /^U[a-f0-9]{32}$/i.test(s);
const requireMatch = ok => { if (!ok) throw Error('incomplete_renewal_evidence'); };
function eq(field,value) {
  requireMatch(key(value));
  return '{'+field+'}="'+value+'"';
}
function any(conditions) {
  requireMatch(conditions.length > 0);
  return 'OR('+conditions.join(',')+')';
}
function linked(ids) {
  requireMatch(Array.isArray(ids) && ids.length > 0 && ids.length <= 50 && ids.every(record) &&
    new Set(ids).size === ids.length);
  return ids.map(id=>'RECORD_ID()="'+id+'"');
}
function sameRows(rows,ids) {
  return rows.length === ids.length && rows.every(r=>ids.includes(r.id));
}

function reader(env, transport) {
  requireMatch(env?.AIRTABLE_BASE_ID === base && !!env.AIRTABLE_API_KEY);
  const signal = AbortSignal.timeout(8500);
  return async (name,filterByFormula) => {
    const [id,projection] = schema[name];
    // Airtable listRecords uses POST for reads with long filters. No identifiers in URLs.
    const req = new Request('https://api.airtable.com/v0/'+base+'/'+id+'/listRecords',{
      // workerd supports manual redirects. Never follow one, and accept only 200 below.
      method:'POST', redirect:'manual', cache:'no-store', signal,
      headers:{ 'content-type':'application/json', authorization:'Bearer '+env.AIRTABLE_API_KEY },
      body:JSON.stringify({ fields:projection, filterByFormula, pageSize:100 }),
    });
    const response = await transport(req);
    requireMatch(response.status === 200 && !response.redirected);
    const {records,offset} = await response.json();
    requireMatch(!offset && Array.isArray(records) && records.length <= 100 &&
      records.every(r=>record(r?.id) && r.fields && typeof r.fields === 'object') &&
      new Set(records.map(r=>r.id)).size === records.length);
    return records;
  };
}

// Refuse partial pages. Read the complete linked payment and term sets for this
// account, including advance renewals. Check for duplicate canonical identities.
async function collect(env, paymentRef, session, eventId, transport) {
  requireMatch(key(paymentRef));
  const read = reader(env,transport);
  const rows = await read('payments',eq('payment_ref',paymentRef));
  const paid = fields(one(rows,p=>ref(p)===paymentRef));
  requireMatch(rows.length === 1 && norm(paid['Payment Status']) === 'paid' &&
    norm(paid['Verification Status']) === 'verified' && norm(paid['Package Code']) === 'premium' &&
    paid.payment_stage === 'membership' && paid.Amount > 0 && key(paid.session_id) &&
    Array.isArray(paid.Member) && paid.Member.length === 1 && record(paid.Member[0]));
  const recordId = paid.Member[0];
  const initial = session ? null : fields(one(await read('members',linked([recordId])[0]),()=>true));
  const memberId = session ? session.memberId : initial.member_id;
  const lineId = session ? session.lineUserId : initial.line_id;
  requireMatch(key(memberId) && line(lineId) && (!session || session.paymentSnapshot.sessionId === paid.session_id));
  const members = await read('members',any([eq('member_id',memberId),eq('line_id',lineId)]));
  const member = members[0], m = fields(member);
  requireMatch(members.length === 1 && member.id === recordId && m.member_id === memberId &&
    m.line_id === lineId && norm(m['Membership Tier']) === 'premium' &&
    ['active','grace','grace_period','expiring_soon'].includes(norm(m['Membership Status'])));
  const termIds = m['MMD — Member Entitlements'];
  const [entitlements,history] = await Promise.all([
    read('entitlements',any([...linked(termIds),eq('member_id',memberId),eq('payment_ref',paymentRef)])),
    read('payments',any(linked(m.Payments))),
  ]);
  requireMatch(sameRows(entitlements,termIds) && sameRows(history,m.Payments) &&
    entitlements.every(({fields:t})=>t.member_id===memberId && linkExactly(t.member,recordId) &&
      (!t.line_user_id || t.line_user_id===lineId)) &&
    history.every(({fields:p})=>linkExactly(p.Member,recordId)));
  const target = one(entitlements,f=>ref(f)===paymentRef);
  requireMatch(target && !target.fields.benefit_reversed_at && norm(target.fields.package_code)==='premium' &&
    ![target.fields.member_status,target.fields.member_lifecycle_status,target.fields.access_status]
      .some(v=>['blocked','suspended','revoked'].includes(norm(v))));
  const premium = history.filter(({fields:p})=>p.payment_stage==='membership' && norm(p['Package Code'])==='premium');
  const refs = premium.map(r=>ref(r.fields));
  requireMatch(refs.includes(paymentRef) && refs.every(key) && new Set(refs).size===refs.length);
  const sessions = [...new Set(premium.map(p=>p.fields.session_id))];
  const refsFilter = any(refs.map(value=>eq('payment_ref',value)));
  const [payments,proofs,renewals,audits] = await Promise.all([
    read('payments',refsFilter),
    read('proofs',refsFilter),
    read('renewals',any(sessions.flatMap(id=>[eq('renewal_session_id',id),eq('payment_intent_session_id',id)]))),
    read('audits','AND({Action}="payment_review_decision",'+any([
      ...refs.map(value=>'FIND("'+value+'",{Before JSON})'),
      ...(eventId ? [eq('Event ID',eventId)] : []),
    ])+')'),
  ]);
  requireMatch(sameRows(payments,premium.map(r=>r.id)) && payments.every(r=>{
    const prior = premium.find(p=>p.id===r.id);
    return schema.payments[1].every(field=>JSON.stringify(r.fields[field])===JSON.stringify(prior.fields[field]));
  }));
  const current = one(payments,p=>ref(p)===paymentRef);
  requireMatch(current?.id === rows[0].id && current.fields.session_id === paid.session_id &&
    (!eventId || one(audits,f=>f['Event ID']===eventId)));
  return {complete:true,members,entitlements,payments,proofs,renewals,audits};
}

const query = env => req=>env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(req) : fetch(req);
export function approvalSnapshotReader(env, transport=query(env)) {
  return async ({eventId,paymentRef}={})=>{
    if (!key(eventId) || !eventId.startsWith('mmdpr_')) return null;
    try { return await collect(env,paymentRef,null,eventId,transport); }
    catch { return null; }
  };
}

// A confirmed payment plus a matching paid term can be reported even when the
// bonus ledger is offline. No entitlement mutation or upgrade to "eligible".
export async function confirmedRenewalOnly(env,session,now=Date.now(),transport=query(env)) {
  const unavailable = { paymentStatus:'unavailable', premium90:'review' };
  const {paymentRef,sessionId,packageCode,paymentStage} = session?.paymentSnapshot || {};
  if (!session?.memberExists || session.readGraceOnly || !key(session.memberId) || !line(session.lineUserId) ||
      !key(sessionId) || !key(paymentRef) || packageCode!=='premium' || paymentStage!=='membership') return unavailable;
  try {
    const snapshot = await collect(env,paymentRef,session,null,transport);
    const payment = one(snapshot.payments,p=>ref(p)===paymentRef);
    const proof = one(snapshot.proofs,f=>ref(f)===paymentRef && norm(f.status)==='verified');
    const term = one(snapshot.entitlements,t=>ref(t)===paymentRef);
    const outcome = evidenceFor(payment,snapshot,snapshot.members[0],now);
    if (!Number.isFinite(now) || !linkExactly(fields(proof).payment,payment.id) ||
        outcome.status!=='verified_term' || !outcome.qualifies || outcome.evidence.action!=='renewal' ||
        iso(outcome.evidence.provenPaidLowerBoundAt)<FINAL_CALL_START_MS ||
        !linkExactly(outcome.paidTermLinks,term.id) ||
        !Number.isFinite(iso(term.fields.start_at)) || !(iso(term.fields.expire_at)>iso(term.fields.start_at))) return unavailable;
    return { paymentStatus:'confirmed', premium90:'review' };
  } catch { return unavailable; }
}
