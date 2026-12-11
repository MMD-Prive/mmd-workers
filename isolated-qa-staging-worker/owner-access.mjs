import {resolveMemberEntitlements} from './member-entitlement-resolver.js';

const base='https://api.airtable.com/v0/appsV1ILPRfIjkaYg/';
async function rows(env, table, formula, fields, limit) {
  const q=new URLSearchParams({filterByFormula:formula,pageSize:String(limit)});
  for(const field of fields)q.append('fields[]',field);
  const res=await fetch(base+table+'?'+q,{headers:{Authorization:'Bearer '+env.AIRTABLE_API_KEY},redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!res.ok)throw Error('owner-read');
  const data=await res.json();
  if(!Array.isArray(data.records)||data.offset)throw Error('incomplete');
  return data.records;
}
export async function ownerAccess(env, subject) {
  if(env.QA_ENABLED!=='true'||!/^U[0-9a-f]{32}$/i.test(subject))return {status:403};
  const members=await rows(env,'tblgWc5VRon5o8Mhk','{line_id}='+JSON.stringify(subject),['line_id','MMD — Member Entitlements','Verification Status','Membership Status'],2);
  if(members.length===0){
    const clients=await rows(env,'tblVv58TCbwh5j1fS','{line_user_id}='+JSON.stringify(subject),['line_user_id'],2);
    const exact=clients.length===1 && clients[0].fields.line_user_id===subject;
    return {status:403,step:clients.length===0?'owner-absent':exact?'client-only':'client-ambiguous'};
  }
  if(members.length!==1 || members[0].fields.line_id!==subject)return {status:403,step:'no-unique-member'};
  const member=members[0],f=member.fields;
  if(f['Verification Status']!=='Verified'||/blocked|suspended|revoked|pending.review/i.test(f['Membership Status']||''))return {status:403,step:'member-denied'};
  const ids=f['MMD — Member Entitlements']||[];
  if(!Array.isArray(ids)||ids.some(id=>!/^rec[a-z0-9]{14,24}$/i.test(id))||new Set(ids).size!==ids.length||ids.length>500)return {status:503,step:'entitlements-missing'};
  const entitlements=[];
  for(let i=0;i<ids.length;i+=25){
    const batch=ids.slice(i,i+25);
    const found=await rows(env,'tblNImdF9PKAxhXGi','OR('+batch.map(id=>'RECORD_ID()="'+id+'"').join(',')+')',['member','capability','entitlement_level','package_code','member_lifecycle_status','member_status','access_status','start_at','expire_at','grace_until'],25);
    if(found.length!==batch.length||found.some(r=>!batch.includes(r.id)||r.fields.member?.length!==1||r.fields.member[0]!==member.id))return {status:503,step:'entitlements-missing'};
    entitlements.push(...found);
  }
  const s=resolveMemberEntitlements(entitlements);
  if(s.fail_closed!==true||s.member_blocked!==false||s.access.public_service_access!==true)return {status:403,step:'member-denied'};
  const privateMember=s.access.new_model_reveals_allowed===true && s.access.private_visibility_envelope!=='none';
  return {status:200,privateMember,label:privateMember?'สมาชิก Private':'สมาชิก Curated'};
}
