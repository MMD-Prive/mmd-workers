import { evidenceFor, linkExactly, norm, iso } from '../../shared/care-back-payment-evidence.mjs';
import { FINAL_CALL_START_MS } from '../../scripts/care-back-phase2-premium-preview.mjs';

const base = 'appsV1ILPRfIjkaYg';
const campaign = '6-years-care-back';
const key = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const only = rows => rows.length === 1 ? rows[0] : null;
const eq = (name,value) => {
  if (!key(value)) throw Error('invalid lookup');
  return '{'+name+'}="'+value+'"';
};

// Airtable listRecords accepts POST for read-only queries. Keep identifiers
// out of request URLs. Never infer absence from errors, offsets or empty rows.
function reader(env, transport) {
  const signal = AbortSignal.timeout(9000);
  return async (table,fields,filterByFormula) => {
    const result = await transport('https://api.airtable.com/v0/'+base+'/'+table+'/listRecords',{
      method:'POST',redirect:'error',cache:'no-store',signal,
      headers:{authorization:'Bearer '+env.AIRTABLE_API_KEY,'content-type':'application/json'},
      body:JSON.stringify({fields,filterByFormula,pageSize:25})
    });
    if (!result.ok) throw Error('read unavailable');
    const {records,offset}=await result.json();
    if (offset || !Array.isArray(records) || records.some(r=>!r?.id||!r.fields)) throw Error('incomplete read');
    return records;
  };
}

async function extension(read,member,terms) {
  const id=member.fields.member_id;
  const claims=await read('tblTH1LGJikBI0rly',['campaign_id','matched_member_id','claim_id','claim_status','approved_months','applied_at'],
    'AND('+eq('campaign_id',campaign)+','+eq('matched_member_id',id)+')');
  const claim=only(claims.filter(({fields:f})=>f.claim_status==='benefit_applied'));
  const c=claim?.fields;
  if (!c || c.campaign_id!==campaign || c.matched_member_id!==id || !c.applied_at || c.approved_months!==12 || !key(c.claim_id)) return false;
  const term=only(terms.filter(({fields:t})=>linkExactly(t['Campaign Claim'],claim.id)));
  const t=term?.fields;
  if (!t || !linkExactly(t.member,member.id) || t.member_id!==id || t.campaign_code!==campaign ||
      t.extension_months!==12 || !t.benefit_applied_at || t.benefit_reversed_at) return false;
  const applications=await read('tblc2iGQJs2b9XpgA',['campaign_id','claim_id','benefit_type','status','applied_at','reversed_at','Campaign Claim','MMD — Member Entitlements'],eq('claim_id',c.claim_id));
  const a=only(applications.filter(r=>r.fields.benefit_type==='membership_extension'))?.fields;
  return !!(a && a.campaign_id===campaign && a.claim_id===c.claim_id && a.status==='applied' && a.applied_at &&
    !a.reversed_at && linkExactly(a['Campaign Claim'],claim.id) && linkExactly(a['MMD — Member Entitlements'],term.id));
}

async function premium(read,member,terms,payment,now) {
  const {paymentRef:ref,sessionId:sid,packageCode:tier,paymentStage:stage}=payment||{};
  if (!key(ref)||!key(sid)||tier!=='premium'||!['membership','renewal'].includes(stage)) return 'review';
  const [payments,renewals,proofs]=await Promise.all([
    read('tblWGGJJOx5eBvBZJ',['payment_ref','session_id','Payment Date','Package Code','Payment Status','Verification Status','Amount','payment_stage','Member'],eq('payment_ref',ref)),
    read('tblXjQFwo0A2cHseh',['renewal_session_id','payment_intent_session_id','liff_intent','line_user_id','requested_package','renewal_flow_status','renewal_amount_thb','Member Entitlement'],
      'OR('+eq('renewal_session_id',sid)+','+eq('payment_intent_session_id',sid)+')'),
    read('tblfJfM4Sqag9zrLi',['payment_ref','status','payment','member','MMD — LIFF Renewal Sessions','amount_thb','paid_at'],eq('payment_ref',ref))
  ]);
  const row=only(payments), p=row?.fields, r=only(renewals), proof=only(proofs.filter(x=>norm(x.fields.status)==='verified'));
  if (!p || !Number.isFinite(now) || p.payment_ref!==ref || p.session_id!==sid || !linkExactly(p.Member,member.id) ||
      norm(p['Payment Status'])!=='paid' || norm(p['Verification Status'])!=='verified' ||
      norm(p['Package Code'])!=='premium' || p.payment_stage!=='membership' || !(p.Amount>0) ||
      !r || ![r.fields.renewal_session_id,r.fields.payment_intent_session_id].includes(sid) ||
      !['signup','renew'].includes(r.fields.liff_intent) || r.fields.line_user_id!==member.fields.line_id || !proof || proof.fields.payment_ref!==ref || !linkExactly(proof.fields.member,member.id) ||
      !linkExactly(proof.fields.payment,row.id)) return 'review';
  if (!linkExactly(proof.fields['MMD — LIFF Renewal Sessions'],r.id)) return 'session_review';
  const audits=await read('tblBKz15qVNQPhbAf',['Action','Target','Result','Reason','Event ID','Source Ref','Created At (ISO)','Before JSON','After JSON'],
    'AND({Action}="payment_review_decision",FIND("'+ref+'",{Before JSON}))');
  const result=evidenceFor(row,{payments,renewals,proofs,audits},member,now);
  const term=only(terms.filter(x=>x.fields.payment_ref===ref));
  if (!term || term.fields.member_id!==member.fields.member_id || !linkExactly(term.fields.member,member.id) ||
      !linkExactly(result.paidTermLinks,term.id) || norm(term.fields.package_code)!=='premium' ||
      result.status!=='verified_term' || !result.qualifies || iso(result.evidence.provenPaidLowerBoundAt)<FINAL_CALL_START_MS) return 'review';
  return 'verified_payment';
}

// Historical facts only. Neither a generic extension nor verified payment
// proves a campaign grant. No grant, expiry, payment or session write here.
export async function readOwnerFacts(env,s,now,transport=fetch) {
  if (env.LIFF_RENEWAL_OWNER_PREVIEW!=='true' || env.AIRTABLE_BASE_ID!==base || !env.AIRTABLE_API_KEY ||
      !s?.memberExists || s.readGraceOnly || !key(s.memberId) || !/^U[a-f0-9]{32}$/i.test(s.lineUserId) ||
      env.LIFF_RENEWAL_OWNER_PAIR!==s.memberId+':'+s.lineUserId) return null;
  const read=reader(env,transport);
  try {
    const member=only(await read('tblgWc5VRon5o8Mhk',['member_id','line_id','Date Joined','Membership Status','Membership Tier'],
      'OR('+eq('member_id',s.memberId)+','+eq('line_id',s.lineUserId)+')'));
    const m=member?.fields;
    if (!m || m.member_id!==s.memberId || m.line_id!==s.lineUserId ||
        !['standard','premium'].includes(norm(m['Membership Tier'])) || norm(m['Membership Tier'])!==norm(s.memberProfile?.tier) ||
        ['blocked','suspended','revoked','pending_review','under_review'].includes(norm(m['Membership Status']))) return null;
    const terms=await read('tblNImdF9PKAxhXGi',['member','member_id','payment_ref','package_code','campaign_code','Campaign Claim','benefit_applied_at','benefit_reversed_at','extension_months'],eq('member_id',s.memberId));
    const extended=await extension(read,member,terms).catch(()=>false);
    const payment=norm(m['Membership Tier'])==='premium' ? await premium(read,member,terms,s.paymentSnapshot,now).catch(()=>'review') : 'review';
    const date=m['Date Joined'];
    const joinedBefore=typeof date==='string' && Number.isFinite(iso(date+'T00:00:00Z')) ? date<'2026-09-30' : null;
    return {joinedBefore,extended,payment};
  } catch { return null; }
}
