// Staging only. Build once per approved QA read. No client-provided snapshot,
// member identifier, payment reference, expiry, grant state or network URL.
import {evidenceFor, iso, linkExactly, norm, one, ref} from '../shared/care-back-payment-evidence.mjs';
import {CAMPAIGN, FINAL_CALL_START_MS, PHASE2_CONFIRMED_BEFORE_MS} from '../scripts/care-back-phase2-premium-preview.mjs';

const key = v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v) &&
  !/^(?:fixture[-_]|CB_QA_|QA[-_]|MMD-STAGING-|mmd_rec_)/i.test(v);
const real = v => v && typeof v === 'object' && !Array.isArray(v) &&
  !v.synthetic && !v.simulated && !v.qaHistory && !v.fixtureOnly && !v.fixture &&
  !v.is_test && !v.test_only && !['isolated_qa','fixture','mock','synthetic','simulated'].includes(norm(v.environment));
const requireProof = test => { if (!test) throw Error('unverified_receipt'); };
const day = ms => new Date(ms+25200000).toISOString().slice(0,10);

// Read the two tables of the existing Premium authority in one statement.
// Do not construct the writer: its constructor initializes storage.
const readSQL = `SELECT t.member, t.entitlement, t.expiry, t.revision, g.before_expiry, g.after_expiry,
  g.term_revision, g.entitlement AS original_entitlement, g.campaign
  FROM premium90_terms t JOIN premium90_grants g ON g.member=t.member
  WHERE t.member=? AND g.campaign=? AND t.grant_history_complete=1
    AND t.eligibility='premium' LIMIT 2`;

async function issuedGrant(db, memberId) {
  // A read-only SQL binding. Missing tables or missing rows never mean "absent".
  const rows = await db.prepare(readSQL).bind(memberId,CAMPAIGN).all();
  requireProof(real(rows) && rows.success === true && Array.isArray(rows.results) && rows.results.length === 1);
  const g=rows.results[0];
  requireProof(real(g) && g.member===memberId && g.campaign===CAMPAIGN &&
    key(g.entitlement) && g.entitlement===g.original_entitlement &&
    Number.isSafeInteger(g.revision) && g.revision>=1 && g.term_revision===g.revision &&
    g.expiry===g.after_expiry && iso(g.after_expiry)-iso(g.before_expiry)===90*86400000);
  return {revision:String(g.revision), expiry:g.expiry, entitlementId:g.entitlement,
    before:g.before_expiry, after:g.after_expiry};
}

async function project(memberId, deps) {
  requireProof(typeof deps.readApprovedHistory==='function' && typeof deps.readPaymentSnapshot==='function' &&
    typeof deps.ledger?.prepare==='function');
  const [history, current, s] = await Promise.all([
    deps.readApprovedHistory(memberId), issuedGrant(deps.ledger,memberId),
    deps.readPaymentSnapshot(memberId)
  ]);
  requireProof(real(history) && !history.offset && history.complete===true && history.memberId===memberId &&
    real(history.member) && real(history.member.fields) && real(history.world) &&
    history.world.tier==='Premium' && ['active','grace','expired'].includes(history.world.state) &&
    history.world.state===deps.profileState &&
    history.world.expiresAt===day(iso(current.expiry)));
  const m=history.member.fields;
  requireProof(typeof m['Date Joined']==='string' && /^\d{4}-\d{2}-\d{2}$/.test(m['Date Joined']) &&
    new Date(m['Date Joined']+'T00:00:00Z').toISOString().slice(0,10)===m['Date Joined'] &&
    m['Date Joined']<=day(Date.now()));
  const line=m.line_id || m.line_user_id;
  requireProof(m.member_id===memberId && typeof line==='string' && /^U[a-f0-9]{32}$/.test(line) &&
    (!m.line_user_id || m.line_user_id===line) && norm(m['Membership Tier'])==='premium' &&
    ({active:['active','expiring_soon'],grace:['grace','grace_period'],expired:['expired']})
      [history.world.state].includes(norm(m['Membership Status'])));
  requireProof(real(s) && s.complete===true && !s.offset &&
    ['members','payments','proofs','renewals','entitlements','audits'].every(k =>
      Array.isArray(s[k]) && s[k].length>0 && s[k].every(r=>real(r)&&real(r.fields))));
  requireProof(!s.audits.some(a=>/^payment-review:(?:fixture|mock|synthetic|qa)(?:$|[-_:])/i.test(a.fields['Source Ref'])));
  const member=s.members[0];
  requireProof(s.members.length===1 && member.id && member.id===history.member.id &&
    (!member.fields['Date Joined'] || member.fields['Date Joined']===m['Date Joined']) &&
    member.fields.member_id===memberId && (member.fields.line_id||member.fields.line_user_id)===line &&
    (!member.fields.line_user_id || member.fields.line_user_id===line) &&
    norm(member.fields['Membership Tier'])==='premium' &&
    norm(member.fields['Membership Status'])===norm(m['Membership Status']));
  const row=one(s.entitlements,t=>t.entitlement_id===current.entitlementId);
  const t=row?.fields;
  requireProof(row?.id && t.member_id===memberId && linkExactly(t.member,member.id) &&
    (!t.line_user_id || t.line_user_id===line) && key(t.payment_ref) &&
    !t.benefit_reversed_at && norm(t.package_code)==='premium' &&
    ![t.access_status,t.member_status,t.member_lifecycle_status].some(v=>
      ['blocked','revoked','suspended','pending_review'].includes(norm(v))) &&
    one(s.entitlements,f=>ref(f)===t.payment_ref)===row);
  const payment=one(s.payments,p=>ref(p)===t.payment_ref);
  const p=payment?.fields;
  const proof=one(s.proofs,f=>ref(f)===t.payment_ref && norm(f.status)==='verified');
  requireProof(payment?.id && p.payment_stage==='membership' && p.Amount>0 &&
    norm(p['Package Code'])==='premium' && norm(p['Payment Status'])==='paid' &&
    norm(p['Verification Status'])==='verified' && linkExactly(p.Member,member.id) &&
    linkExactly(proof?.fields.payment,payment.id));
  const proven=evidenceFor(payment,s,member,Date.now());
  requireProof(proven.status==='verified_term' && proven.qualifies &&
    proven.evidence.action==='renewal' && linkExactly(proven.paidTermLinks,row.id) &&
    iso(proven.evidence.provenPaidLowerBoundAt)>=FINAL_CALL_START_MS &&
    iso(proven.evidence.earliestProvenConfirmedAt)<PHASE2_CONFIRMED_BEFORE_MS &&
    iso(t.start_at)<iso(t.expire_at) &&
    proven.canonicalTermReceipts.length===1 &&
    proven.canonicalTermReceipts[0]===JSON.stringify([iso(t.start_at),iso(t.expire_at)]));
  // Only the original paid term can anchor the issued receipt. This projection
  // mirrors readRenewalGrant without importing the settlement writer into QA.
  requireProof(iso(current.before)===iso(t.expire_at));
  const receipt={memberId, campaign:CAMPAIGN, paymentRef:t.payment_ref, entitlementId:current.entitlementId,
    before:current.before, after:current.after, revision:current.revision};
  // Independent member record supplies the identity, never the requesting alias.
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([memberId,line])));
  const binding=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  const pair=history.onePlusOne;
  if (pair!=null) requireProof(real(pair) && pair.memberId===memberId &&
    pair.complete===true && ['applied','absent'].includes(pair.state));
  const base={complete:true,memberId};
  return {
    history:{...base,binding,memberState:'premium',expiry:history.world.expiresAt,signupDate:m['Date Joined']},
    grants:{...base,premium90:{...base,state:'applied',receipt},...(pair?{onePlusOne:{...base,state:pair.state}}:{})},
    premium:{...base,evidence:[proven.evidence],entitlement:{id:t.entitlement_id,memberId,
      tier:'premium',paymentRef:t.payment_ref,uniqueCurrentTerm:true,
      revision:current.revision,expireAt:current.expiry}}
  };
}

// Request-scoped: only an already-issued renewal receipt can pass. Never infer
// eligibility for other cohorts from an empty or incomplete ledger.
export function verifiedReceiptReaders(approvedMemberId,deps) {
  let pending;
  const deny=status=>Response.json({},{status,headers:{'Cache-Control':'no-store'}});
  const source=(path,field)=>({async fetch(request) {
    const u=new URL(request.url);
    if(request.method!=='GET')return deny(405);
    if(!key(approvedMemberId) || u.origin!=='https://member-evidence.internal' ||
      u.pathname!==path || u.hash || u.searchParams.size!==1 ||
      u.searchParams.get('memberId')!==approvedMemberId)return deny(403);
    try {
      pending ??= project(approvedMemberId,deps);
      return Response.json((await pending)[field],{headers:{'Cache-Control':'private, no-store'}});
    } catch {return deny(503)}
  }});
  return {
    QA_VERIFIED_MEMBER_HISTORY:source('/v1/member/history','history'),
    QA_VERIFIED_CAMPAIGN_GRANTS:source('/v1/member/care-back-grants','grants'),
    QA_VERIFIED_PREMIUM_EVIDENCE:source('/v1/member/verified-premium','premium')
  };
}
