// Isolated Kenji Signup22 QA: exercise the exact #3943 production functions
// against the existing materialization contract's in-memory fixtures.
// Never pass the live Worker env, storage, or a user's payment to this module.
import { reconcileReviewedMembershipEntitlement } from '../../../payments-worker/reviewed-membership-write-through.js';
import { syncLiffSignupMaterialization } from '../../../payments-worker/liff-proof-projection.mjs';
import { resolveMemberEntitlements } from '../../../auth-worker/src/member-entitlement-resolver.js';

export const CANDIDATE_SHA = 'f8e030f0b678d7035221797232658002b1dfbc17';
const PACKAGES = Object.freeze({
  mmd_member: { amount:690, years:1, bonus:0, capability:'public_member', level:'public', label:'MMD Member' },
  elite: { amount:4990, years:2, bonus:0, capability:'public_member', level:'public', label:'Elite Membership' },
  standard: { amount:1199, years:1, bonus:180, capability:'private_standard', level:'standard_basic', label:'Standard' },
  premium: { amount:2999, years:2, bonus:180, capability:'private_premium', level:'premium', label:'Premium' },
});
const PAID = '2026-12-25T20:43:57.365Z';
const APPROVED = '2026-12-25T20:44:00.000Z';
const BASE = 'kenji_signup22_fixture_3943';
const TOKEN = 'fixture-only-not-a-credential';
const check = (condition, label) => { if (!condition) throw Error(label); };
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const copy = value => structuredClone(value);

function fixture(pkg) {
  const terms=PACKAGES[pkg], pub=terms.level==='public';
  const ref='qa_signup22_'+pkg, line='U'+({'mmd_member':'a',elite:'b',standard:'c',premium:'d'}[pkg]).repeat(32);
  const session=pub?'publicmem_'+pkg+'_'+'b'.repeat(24):'liff1';
  const end=new Date(PAID); end.setUTCFullYear(end.getUTCFullYear()+terms.years); end.setUTCDate(end.getUTCDate()+terms.bonus);
  const expiry=end.toISOString(), term=terms.years+(terms.years===1?'_year':'_years')+(terms.bonus?'_plus_'+terms.bonus+'_days':'');
  const payment={id:'recPayment',fields:{'Payment Reference':ref,'Payment Status':'Paid','Verification Status':'verified','Payment Intent Status':'Confirmed','Package Code':pkg,Amount:terms.amount,payment_stage:'membership',session_id:session,Member:['recMember']}};
  const renewal={id:'recRenewal',fields:{renewal_session_id:'liff1',payment_intent_session_id:session,liff_intent:'signup',requested_package:pub?'standard':pkg,renewal_amount_thb:terms.amount,line_user_id:line,renewal_flow_status:'renewal_pending_payment',verified_at:PAID,'Payment Proof':['recProof','recPendingOther']}};
  const proof={id:'recProof',fields:{payment_ref:ref,status:'verified',amount_thb:terms.amount,verified_at:PAID,payment:['recPayment'],'MMD — LIFF Renewal Sessions':['recRenewal']}};
  const entitlement={id:'recEntitlement',createdTime:APPROVED,fields:{
    payment_ref:ref,source_ref:'payment:'+ref,entitlement_id:'pay_'+ref+'_'+pkg,member:['recMember'],member_id:'qa_member',line_user_id:line,
    capability:terms.capability,entitlement_level:terms.level,...(pub?{}:{package_code:pkg}),target_package_label:terms.label,
    start_at:PAID,expire_at:expiry,membership_term:term,member_status:'active',member_lifecycle_status:'active',access_status:'active'
  }};
  const member={id:'recMember',fields:{member_id:'qa_member',line_id:line,'Contact Email':'signup22@example.invalid','Membership Status':'Active','MMD — Member Entitlements':['recEntitlement']}};
  const db={payments:[payment],renewals:[renewal],proofs:[proof],entitlements:[entitlement],members:[member]};
  const writes=[], calls=[];
  // An allowlisted, closure-local transport. Unknown paths, forms or writes fail
  // closed. No call can reach fetch(), a real Airtable base, R2, LINE or a bank.
  const allowed={
    payments:[`{Payment Reference}='${ref}'`],
    renewals:[`OR({renewal_session_id}='${session}',{payment_intent_session_id}='${session}')`],
    entitlements:[`{payment_ref}='${ref}'`, "{member_id}='qa_member'"],
    members:[`{line_id}='${line}'`, "{member_id}='qa_member'", "LOWER({Contact Email})='signup22@example.invalid'"],
    proofs:[],
  };
  const desired={renewal_flow_status:'materialized','Member Entitlement':['recEntitlement'],materialized_at:APPROVED};
  const http=Object.freeze({async fetch(req) {
    const url=new URL(req.url), [,v,base,table,id,...rest]=url.pathname.split('/');
    check(url.origin==='https://api.airtable.com'&&v==='v0'&&base===BASE&&Object.hasOwn(db,table)&&rest.length===0,'fixture_transport_rejected');
    check(req.headers.get('authorization')==='Bearer '+TOKEN,'fixture_credential_rejected');
    calls.push({method:req.method,table});
    if(req.method==='GET'){
      if(id){check((table==='proofs'&&id==='recProof')||(table==='renewals'&&id==='recRenewal'),'fixture_record_rejected');return Response.json(db[table][0]);}
      check(allowed[table].includes(url.searchParams.get('filterByFormula')),'fixture_formula_rejected');
      return Response.json({records:db[table]});
    }
    check(req.method==='PATCH'&&table==='renewals'&&id==='recRenewal','fixture_write_rejected');
    const payload=await req.json();
    check(Object.keys(payload).length===1&&same(payload.fields,desired),'fixture_patch_rejected');
    writes.push(copy(payload.fields)); Object.assign(renewal.fields,payload.fields);
    return Response.json(renewal);
  }});
  const env=Object.freeze({AIRTABLE_BASE_ID:BASE,AIRTABLE_API_KEY:TOKEN,AIRTABLE_TABLE_PAYMENTS:'payments',AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS:'renewals',AIRTABLE_TABLE_PAYMENT_PROOFS:'proofs',AIRTABLE_TABLE_MEMBER_ENTITLEMENTS:'entitlements',AIRTABLE_TABLE_MEMBERS:'members',AIRTABLE_HTTP:http});
  const input={payment_ref:ref,proof_record_id:'recProof',entitlement_record_id:'recEntitlement',renewal_record_id:'recRenewal'};
  const request=()=>new Request('https://payments.fixture.invalid/v1/internal/payments/reviewed-proof',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({payment_stage:'membership',payment_ref:ref,amount_thb:terms.amount,package_code:pkg,member_email:'signup22@example.invalid'})});
  const response=()=>Response.json({ok:true,authority:'payments-worker',payment_review_console:true,paid_at:PAID,evidence_record_id:'recProof',proof_verification:{verified:true},liff_proof_sync:{status:'linked',renewal_record_id:'recRenewal'},line_member_binding:{member_record_id:'recMember',member_id:'qa_member',line_user_id:line}});
  return {env,input,request,response,db,writes,calls,payment,renewal,proof,entitlement,member,terms,expiry,term,desired};
}
async function reconcile(h){
  return (await reconcileReviewedMembershipEntitlement(h.request(),h.response(),h.env)).json();
}
function immutable(h){return copy([h.payment,h.proof,h.entitlement,h.member]);}

async function runPackage(pkg,preview=false){
  const h=fixture(pkg), before=immutable(h), initial=copy(h.renewal);
  const dry=await syncLiffSignupMaterialization(h.env,h.input);
  check(dry.status==='ready'&&dry.dry_run===true&&same(dry.fields,h.desired)&&h.writes.length===0&&same(h.renewal,initial),'dry_run');
  const first=await reconcile(h);
  const receipt=first.membership_write_through, projection=first.liff_signup_materialization;
  check(receipt?.status==='materialized'&&receipt.action==='existing_paid'&&receipt.duplicate===true&&receipt.package_code===pkg&&receipt.capability===h.terms.capability,'reviewed_receipt');
  check(receipt.expire_at===h.expiry&&receipt.membership_term===h.term&&first.membership_expire_at===h.expiry,'original_term');
  check(projection?.status==='materialized'&&projection.duplicate===false&&h.writes.length===1&&same(h.writes[0],h.desired),'first_materialization');
  check(h.renewal.fields.renewal_flow_status==='materialized'&&h.renewal.fields.materialized_at===APPROVED&&h.renewal.fields.verified_at===PAID,'session_state');
  check(same(immutable(h),before)&&same(h.renewal.fields['Payment Proof'],initial.fields['Payment Proof']),'immutable_evidence');
  const replay=await reconcile(h);
  check(replay.liff_signup_materialization?.status==='materialized'&&replay.liff_signup_materialization.duplicate===true&&replay.membership_write_through?.duplicate===true&&h.writes.length===1&&same(immutable(h),before),'idempotence');
  const status=resolveMemberEntitlements(h.db.entitlements,{now:PAID});
  check(status.schema_version==='my_mmd_entitlement_resolver_v1'&&status.capability_state.active.includes(h.terms.capability)&&!status.member_blocked,'canonical_status');
  const negative=[];
  for(const [label,mutate] of [
    ['unverified_proof',f=>f.proof.fields.status='pending'],
    ['amount_mismatch',f=>f.renewal.fields.renewal_amount_thb=1],
    ['wrong_line',f=>f.entitlement.fields.line_user_id='U'+'f'.repeat(32)],
    ['blocked_session',f=>f.renewal.fields.renewal_flow_status='cancelled'],
  ]){
    const f=fixture(pkg);mutate(f);const snapshot=copy(f.db);
    const result=await syncLiffSignupMaterialization(f.env,{...f.input,dry_run:false});
    check(result.status==='review_required'&&f.writes.length===0&&same(f.db,snapshot),'guard_'+label);
    negative.push(label);
  }
  return {package_code:pkg,amount_thb:h.terms.amount,years:h.terms.years,bonus_days:h.terms.bonus,
    passed:true,proof:'verified_fixture',receipt:'existing_paid',liff_status:'materialized',canonical_capability:h.terms.capability,
    ...(preview?{fixture_expire_at:h.expiry,fixture_paid_at:PAID}:{}),original_expiry_preserved:true,original_time_preserved:true,dry_run_no_write:true,simulated_session_patches:h.writes.length,
    replay_no_write:true,immutable_payment_proof_member_entitlement:true,guards:negative};
}
export async function runSignup22PostPaymentCheck(){
  const results=[];
  for(const pkg of Object.keys(PACKAGES)){
    try{results.push(await runPackage(pkg));}
    catch(err){results.push({package_code:pkg,passed:false,reason:String(err?.message||'fixture_check_failed').slice(0,100)});}
  }
  return {ok:results.every(r=>r.passed),candidate_sha:CANDIDATE_SHA,environment:'isolated-qa',simulation:true,
    evidence_basis:'existing #3943 materialization fixtures; no real payment',production_write:false,real_payment:false,
    persistent_write:false,approved_packages:results.filter(r=>r.passed).length,total_packages:results.length,results};
}

 // QA diagnostic presentation only. This is not a receipt, grant, or account status.
 // Reuse the verified Elite fixture and the existing Next LV card asset/classes.
export async function runEliteCardPreview(){
  const headers={
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer',
    'X-Robots-Tag':'noindex, nofollow',
    'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  };
  try{
    const r=await runPackage('elite',true);
    check(r.passed===true&&r.package_code==='elite'&&r.amount_thb===4990&&r.years===2&&r.bonus_days===0&&
      r.original_expiry_preserved===true&&r.immutable_payment_proof_member_entitlement===true&&
      r.replay_no_write===true,'elite_preview_fixture_invalid');
    const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(r.fixture_expire_at));
    // No caller identity, stored proof, session, real entitlement or navigation action.
    return new Response(`<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Elite · Kenji QA preview</title><link rel="stylesheet" href="/my-mmd-next-lv/skin.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-lv.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-runtime.css"></head><body><div id="app"><main data-qa-preview="3980" data-fixture="3943"><p class="eyebrow">KENJI QA · ทดสอบการแสดงบัตรเท่านั้น</p><h1>บัตรสมาชิก Elite</h1><p class="quiet-meta">ข้อมูลจำลอง · ไม่ใช่สิทธิ์สมาชิกจริง</p><figure class="member-card-art"><img src="/my-mmd-next-lv/member-card/elite.webp" alt="ภาพบัตรสมาชิก Elite สำหรับทดสอบ"><span class="member-card-flag">แพ็กเกจทดสอบ</span><figcaption><strong>Elite</strong><span>Fixture #3943</span></figcaption></figure><div class="quiet-meta"><span>ใช้ได้ถึง (จำลอง)</span><strong>${date}</strong></div><div class="quiet-meta"><span>แพ็กเกจ</span><strong>฿4,990 · 2 ปี</strong></div><p>ไม่มีการชำระเงินจริงหรือบันทึกสิทธิ์ถาวร</p></main></div></body></html>`,{headers});
  }catch{return new Response('Elite QA fixture unavailable',{status:503,headers});}
}


async function renderStatusCards(runPackage,homeGrants,confirmedStatusText){
  const names={mmd_member:['MMD Member','member'],elite:['Elite','elite'],standard:['Standard','standard'],premium:['Premium','premium']};
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
  const requireMatch=ok=>{if(!ok)throw Error('QA status mismatch')};
  const cards=[];
  try{
    for(const [pkg,[label,art]] of Object.entries(names)){
      const r=await runPackage(pkg,true);
      requireMatch(r.passed&&r.package_code===pkg&&r.replay_no_write&&r.immutable_payment_proof_member_entitlement);
      const world=r.canonical_capability==='public_member'?'public':'private';
      const ref='QA-00000000-0000-4000-8000-'+String(cards.length+1).padStart(12,'0');
      const plan={ref,package_code:pkg,amount_thb:r.amount_thb,total_years:r.years,bonus_days:r.bonus_days,
        proof_pending:true,review_required:false,grant:{count:1,start:r.fixture_paid_at,end:r.fixture_expire_at,capability:r.canonical_capability}};
      const read=async scope=>{
        const request=new Request(origin+'/qa/kenji-membership/signup/home/'+scope,{method:'POST',
          headers:{Origin:origin,'X-Kenji-View':'home','Content-Type':'application/json'},body:'{}'});
        const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
        const response=await homeGrants(request,env,{
          verifiedHomeAccount:async()=>({subject:'fixture-'+pkg,accountKey:'fixture-'+pkg}),
          checkout:async()=>Response.json({ok:true,simulation:true,production_write:false,plans:[plan]})
        },scope);
        const data=await response.json();
        requireMatch(response.ok&&data.ok&&data.world===scope&&Array.isArray(data.rows));
        return data;
      };
      const data=await read(world);
      requireMatch(data.rows.length===1&&data.rows[0].label===label&&data.rows[0].ref===ref.slice(-5)&&data.rows[0].end===r.fixture_expire_at);
      requireMatch((await read(world==='public'?'private':'public')).rows.length===0);
      const status=confirmedStatusText(data,world);
      requireMatch(status.startsWith(label+' · ')&&!/[<>&]/.test(status));
      const term=r.years+' ปี'+(r.bonus_days?' + '+r.bonus_days+' วัน':'');
      cards.push(`<section data-world="${world}"><h2>${label}</h2><figure class="member-card-art"><img src="/my-mmd-next-lv/member-card/${art}.webp" alt="บัตรทดสอบ ${label}"><span class="member-card-flag">แพ็กเกจทดสอบ</span></figure><p>${status}</p><div class="quiet-meta"><span>แพ็กเกจ</span><strong>฿${r.amount_thb.toLocaleString('en-US')} · ${term}</strong></div></section>`);
    }
    return new Response(`<!doctype html><html lang="th" data-mmd-app="2027"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MY STATUS · Kenji QA</title><link rel="stylesheet" href="/my-mmd-next-lv/skin.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-lv.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-runtime.css"></head><body><div id="app"><main data-fixture="3943"><p class="eyebrow">KENJI QA · ทดสอบการแสดงผล</p><h1>MY STATUS</h1><p>ข้อมูลจำลอง 4 บัญชีแยกกัน ไม่มีการรับเงินหรือบันทึกสิทธิ์จริง</p>${cards.join('')}</main></div></body></html>`,{headers});
  }catch{return new Response('QA status unavailable',{status:503,headers})}
}
export function runStatusCards(home,text){return renderStatusCards(runPackage,home,text)}
