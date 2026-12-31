// Kenji QA Reader v48 and Gateway v462. Transform in memory only.
import {createHash} from 'node:crypto';

function once(s, from, to) {
  if (s.split(from).length !== 2) throw Error('QA source changed: '+from.slice(0,50));
  return s.replace(from,()=>to);
}

// Only called after the isolated active Premium registry check. No cached
// identity, ledger mutation, purchase intent or bonus application.
async function premiumInquiry(env,line,key,term) {
  const pending = {state:'pending_verification'};
  if (!Object.hasOwn(KENJI_QA_EVIDENCE_CLIENTS,key) || !env.QA_ISOLATED_STATUS ||
      !env.QA_DISPLAY_ONLY || !env.AIRTABLE_HTTP || term.tier!=='Premium' || term.state!=='active') return pending;
  try {
    const now = new Date();
    const data = await readMemberHistoryPreload({
      AIRTABLE_API_KEY:env.AIRTABLE_API_KEY, AIRTABLE_BASE_ID:env.QA_CARE_BACK_EVIDENCE_BASE_ID,
      AIRTABLE_HTTP:env.AIRTABLE_HTTP, AIRTABLE_TABLE_CLIENTS:'tblVv58TCbwh5j1fS',
      AIRTABLE_CLIENT_LIFECYCLE_RECONCILIATION_TABLE:'tblNV1b5sMC2fQPxt'
    }, line, {now});
    if (!data?.available) return {state:data?.reason==='projection_stale'?'pending_refresh':'pending_verification'};
    const p = data.projection;
    if (data.clientId!==KENJI_QA_EVIDENCE_CLIENTS[key] || p?.client_id!==data.clientId ||
        p.member_id!==key || !Number.isFinite(Date.parse(p.computed_at)) || Date.parse(p.computed_at)>now.getTime()) return pending;
    const today = new Date(now.getTime()+7*3600000).toISOString().slice(0,10);
    if (p.as_of_date!==today) return {state:'pending_refresh'};
    const spend = evaluateRenewalSpend('premium',data,{memberId:key});
    if (!['eligible','below_threshold'].includes(spend.eligibility)) return pending;
    if (spend.eligibility==='below_threshold') return {state:'below_threshold'};
    // Use the existing policy, including its verified spend and expiry checks.
    const result = await resolveCanonicalRenewalOffer({LIFF_IDENTITY_KV:{async get(_,format){return format==='json'?data:null;}},
      AIRTABLE_BASE_ID:env.QA_CARE_BACK_EVIDENCE_BASE_ID,AIRTABLE_API_KEY:env.AIRTABLE_API_KEY,AIRTABLE_HTTP:env.AIRTABLE_HTTP},
      {liff_intent:'renew',member_exists:true,line_user_id:line,member_id:key,
       member_profile:{tier:term.tier,membership_status:term.state,membership_expires_at:term.expiresAt}},now);
    if (result.status!=='ready'||result.discount_verified!==true||result.package_code!=='premium'||
        result.service_spend_365_thb!==spend.service_spend_365_thb) return pending;
    return {state:'eligible',amount_thb:result.amount_thb,membership_years:result.membership_years,
      renewal_starts_at:result.membership_start_at};
  } catch {return pending;}
}

function readerPatch(s) {
  s=once(s,'import {resolveCanonicalRenewalOffer}', 'import {resolveCanonicalRenewalOffer,evaluateRenewalSpend}');
  s=once(s,"const display=!svip && mode==='premium-display';",
    "const inquiry=!svip && mode==='premium-inquiry';\n const display=inquiry || (!svip && mode==='premium-display');");
  const line='return {tier:status.tier,state:status.state,expiresAt:status.expiresAt,care,payment_enabled:false};';
  s=once(s,line,`if (inquiry) return {tier:status.tier,state:status.state,expiresAt:status.expiresAt,payment_enabled:false,
    assessment:await premiumInquiry(scoped,line,link.memberId,status)};
 `+line);
  return s+'\n'+premiumInquiry.toString()+'\n';
}

function inquiryResponse(q) {
  const pending = {assessment:'pending_verification',offer:null};
  if (q?.state==='below_threshold'||q?.state==='pending_refresh') return {assessment:q.state,offer:null};
  if (q?.state!=='eligible'||q.amount_thb!==2500||q.membership_years!==1||
      typeof q.renewal_starts_at!=='string'||!Number.isFinite(Date.parse(q.renewal_starts_at))||
      new Date(q.renewal_starts_at).toISOString()!==q.renewal_starts_at) return pending;
  return {assessment:'eligible',offer:{amount_thb:q.amount_thb,membership_years:q.membership_years,renewal_starts_at:q.renewal_starts_at}};
}

function gatewayPatch(s) {
  s=once(s,"isolatedStatus(subject,access.premiumSubject,'premium-display')",
    "isolatedStatus(subject,access.premiumSubject,renewal22?'premium-inquiry':'premium-display')");
  s=once(s,'expiresAt:m.expiresAt,offer:null,payment_available:false},{headers});',
    "expiresAt:m.expiresAt,...(renewal22?inquiryResponse(m.assessment):{offer:null}),payment_available:false},{headers});");
  return s+'\n'+inquiryResponse.toString()+'\n';
}

function liffPatch(s) {
  for(const key of ['ADAPTER','CARE_CLIENT']){
    const prefix='const '+key+' = ';
    const line=s.split('\n').find(l=>l.startsWith(prefix));
    let c=JSON.parse(line.slice(prefix.length,-1));
    if(key==='ADAPTER'){
      const anchor='  const offer = m.offer;';
      const insert=`  if (mode==='renew' && m.tier==='Premium' && m.state==='active' && m.offer===null &&
      m.payment_available===false && ['pending_verification','pending_refresh','below_threshold'].includes(m.assessment))
    return {ok:true,status:m.assessment,package_code:'premium',payment_available:false};
`;
      once(c,anchor,insert+anchor);
      s=once(s,line,line+'\nconst RENEW_ADAPTER = ADAPTER.replace('+JSON.stringify(anchor)+','+JSON.stringify(insert+anchor)+');');
      s=once(s,'p.chosen ? QA3871_ADAPTER : ADAPTER', "p.chosen ? QA3871_ADAPTER : p.intent==='renew' ? RENEW_ADAPTER : ADAPTER");
      continue;
    } else {
      c=once(c,"  page(7, 'รายการต่ออายุนี้ต้องตรวจสอบก่อนครับ', world);",
        `  const assessed=r.ok && offer.ok===true && offer.package_code==='premium' && offer.payment_available===false;
  const waiting=assessed && ['pending_refresh','pending_verification'].includes(offer.status);
  const below=assessed && offer.status==='below_threshold';
  page(7, waiting ? 'กำลังรอยืนยันยอดบริการย้อนหลัง 365 วันครับ สิทธิ์สมาชิกเดิมยังคงอยู่' :
    below ? 'ยอดบริการที่ยืนยันใน 365 วันยังไม่ถึงเกณฑ์ต่ออายุ Premium ครับ' :
    'รายการต่ออายุนี้ต้องตรวจสอบก่อนครับ', world);
  if (waiting || below) document.querySelector('#heading').textContent=waiting?'รอตรวจยอดบริการ':'ยอดยังไม่ถึงเกณฑ์';`);
    }
    s=once(s,line,prefix+JSON.stringify(c)+';');
  }
  return s;
}

function evidencePatch(s) {
  s=once(s,'const reasons=new Set([','const reasons=new Set(["spend_pending","spend_stale","spend_below",');
  s=once(s,'return renewalEvidence(e,data);',"return renewalEvidence(e,data,view);");
  s=once(s,'function resultFor(check,status,data,account,hasSigilCookie,step){','function resultFor(check,status,data,account,hasSigilCookie,step,view){');
  s=once(s,"?request.headers.get('X-Kenji-Step'):undefined),clock);","?request.headers.get('X-Kenji-Step'):undefined,request.headers.get('X-Kenji-View')),clock);");
  s=once(s,'function renewalEvidence(e,m){','function renewalEvidence(e,m,view){');
  const a="  if(kind==='ready'||kind==='legacy')return {...verified,outcome:'pass',reason:'renewal_ready'};";
  return once(s,a,`  if(kind==='none' && m.tier==='Premium' && m.state==='active' && m.payment_available===false){
    if(view==='rc22')return {...verified,outcome:'pass',reason:'member_read'};
    if(view==='rc22-renew' && ['pending_refresh','pending_verification','below_threshold'].includes(m.assessment))
      return {...verified,outcome:'observed',reason:m.assessment==='below_threshold'?'spend_below':
        m.assessment==='pending_refresh'?'spend_stale':'spend_pending'};
  }
`+a);
}

export const targets = [
  ['qa-approved-3513.mjs','5a94ffd3661f980c6aeacc878435119b650f7769ec8bb267270aeb1cb77702e1',readerPatch],
  ['isolated-qa-staging-worker/renewal-auto.mjs','b57b3b49e1bbbc8c912c8e26af624ae46bd9ae5a70387aafe93c1a464c940140',gatewayPatch],
  ['liff2027-rc22-qa.mjs','1db1e1612256129905f28aab46c842ac3c1e32e5769c70807b92ebacdee30964',liffPatch],
  ['payment-evidence.mjs','6b8d593cbd88bd9ad5a4bb4c69e2b7ee03a85ebb051be80699cbb4c6769bf331',evidencePatch],
];
export function compose(name,source){
  const target=targets.find(t=>t[0]===name);
  if (!target || createHash('sha256').update(source).digest('hex')!==target[1])
    throw Error('Unexpected QA module or version');
  return target[2](source);
}
