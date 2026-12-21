// Isolated QA reader adapter for 1da6ec28. Existing methods still return null when unresolved.
export const installRenewalRead = m=>{
 const key='qa-approved-3513.mjs';
 const src=m[key].replace('premiumSubject,diagnostic=false','premiumSubject').replace('return diagnostic ? reason : member;', 'return member;');
 if(!src.includes("function readQaStatus(env,subject,premiumSubject) {")||!src.includes("    return member;\n  };"))throw Error("Unexpected reader");
 m[key]=src.replace("function readQaStatus(env,subject,premiumSubject) {","function readQaStatus(env,subject,premiumSubject,forRenewal=false) {").replace("    return member;\n  };","    if (forRenewal && reason === 'no_line_match') return {state:'not_linked'};\n    return member;\n  };");
 const base=m['index.mjs'].replace(/  async renewalReadStatus\(subject,premiumSubject\)\{[^}]+\}\n/,'');
 if(!base.includes('  async readMembership(subject,premiumSubject){'))throw Error('Reader entry changed');
 m['index.mjs']=base.replace('  async readMembership(subject,premiumSubject){','  async readRenewalView(subject,premiumSubject){\n    return readQaStatus(this.env,subject,premiumSubject,true);\n  }\n  async readMembership(subject,premiumSubject){');
};

import {resolveCanonicalRenewalOffer} from '../member-pages-worker/src/renewal-offer.js';

// Called only after the reader has resolved one valid member and one eligible term.
// Use the registry LINE identity, never the browser identity for a mapped QA owner.
export async function renewalPreview(env,line,key,member) {
  if(!key || !line || !member?.expiresAt || member.simulated || member.reviewRequired) return null;
  try {
    // Inspect exactly the validated projection the resolver used. This request-local
    // callback has no persistent store, no cache read and no second ledger query.
    let complete=false;
    const LIFF_IDENTITY_KV={async put(_key,json){
      const p=JSON.parse(json)?.projection;
      complete=p?.member_id===key && p.history_backfill_status==='reconciled' &&
        Number.isSafeInteger(p.completed_service_count) && p.completed_service_count>0 &&
        ['unresolved_history_reviews','unqueued_legacy_history_count','private_history_candidate_count',
         'amount_anomaly_count','missing_or_unverified_amount_count'].every(k=>p[k]===0);
    }};
    const {AIRTABLE_API_KEY,AIRTABLE_BASE_ID,AIRTABLE_HTTP,AIRTABLE_TABLE_CLIENTS,
      AIRTABLE_CLIENT_LIFECYCLE_RECONCILIATION_TABLE,MY_MMD_PRELOAD_MAX_AGE_MS}=env;
    const result=await resolveCanonicalRenewalOffer({LIFF_IDENTITY_KV,AIRTABLE_API_KEY,AIRTABLE_BASE_ID,AIRTABLE_HTTP,
      AIRTABLE_TABLE_CLIENTS,AIRTABLE_CLIENT_LIFECYCLE_RECONCILIATION_TABLE,MY_MMD_PRELOAD_MAX_AGE_MS},
      {liff_intent:'renew',member_exists:true,line_user_id:line,member_id:key,
       member_profile:{tier:member.tier,membership_status:member.state,membership_expires_at:member.expiresAt}});
    if(!complete || result.status!=='ready' || result.eligibility!=='eligible' || result.package_code!==member.tier.toLowerCase())return null;
    const {status,package_code,amount_thb,membership_years,membership_start_at}=result;
    return {status,package_code,amount_thb,membership_years,membership_start_at};
  } catch {return null;}
}

// Overlay the deployed QA modules only. Keep RC22, the expiry review and existing bindings.
export async function composeRenewalSpend(reader,gateway) {
  const {createHash}=await import('node:crypto');
  const {readFileSync}=await import('node:fs');
  const api='isolated-qa-staging-worker/renewal-auto.mjs', name='qa-approved-3513.mjs';
  const hash=s=>createHash('sha256').update(s).digest('hex');
  if(hash(reader[name]||'')!=='ee54e83f789f3bc16af7586cf9d47b546a3f271d76f827bc8d57f56c854a22d9' ||
     hash(gateway[api]||'')!=='806c4ec8329f7d876459e031c6dcde928c34841e5d1f5adb2fcca1e2c25bcb7e')
    throw Error('QA renewal baseline changed');
  const modules={};
  const manifest=JSON.parse(readFileSync(new URL('artifact.json',import.meta.url),'utf8'));
  for(const path of ['member-pages-worker/src/renewal-offer.js','member-pages-worker/src/member-history-preload.js','shared/membership-promotion-policy.mjs']){
    const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
    if(reader[path]!=null || hash(source)!==manifest.modules.find(m=>m.name===path)?.sha256)throw Error('QA policy mismatch '+path);
    modules[path]=source;
  }
  const once=(src,anchor,next)=>{
    if(src.split(anchor).length!==2)throw Error('QA renewal anchor changed');
    return src.replace(anchor,()=>next);
  };
  const start="    return finish(excluded?'verified_qa_excluded':'verified',{tier,";
  const end='expiresAt:bangkokDay(chosen.expire_at)});';
  const source=once(once(reader[name],start,'    const view={tier,'),end,
    `expiresAt:bangkokDay(chosen.expire_at)};
    if(forRenewal===true)view.renewalPreview=await renewalPreview(env,line,key,view);
    return finish(excluded?'verified_qa_excluded':'verified',view);`);
  modules[name]="import {resolveCanonicalRenewalOffer} from './member-pages-worker/src/renewal-offer.js';\n"+source+'\n'+renewalPreview.toString()+'\n';
  const local=readFileSync(new URL('renewal-auto.mjs',import.meta.url),'utf8');
  const guard=local.slice(local.indexOf('    const quote=member.renewalPreview;'),local.indexOf('    return Response.json({ok:true,tier:member.tier'));
  if(!guard.includes('const sample='))throw Error('QA preview check missing');
  let patched=once(once(gateway[api],"import {resolveCanonicalRenewalOffer} from '../member-pages-worker/src/renewal-offer.js';\n",''),`    const sample=await resolveCanonicalRenewalOffer({}, {liff_intent:'renew',member_exists:true,line_user_id:subject,
      member_profile:{tier:member.tier,membership_status:member.state,membership_expires_at:member.expiresAt}});
`,guard);
  for(const [i,copy] of ["พบสมาชิกแล้ว กรุณาตรวจสอบสิทธิ์ก่อนต่ออายุ","ยังไม่พบสมาชิกที่เชื่อมกับ LINE นี้ในระบบทดสอบ","ยังยืนยันแพ็กเกจของบัญชีนี้ไม่ได้"].entries())
    patched=once(patched,copy,i?'รอตรวจสอบยอด · '+copy:'รอตรวจสอบยอด');
  return {reader:modules,gateway:{[api]:patched}};
}
