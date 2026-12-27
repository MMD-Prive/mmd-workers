// Only server bindings, never parameters from a request.
const good=k=>typeof k==='string' && k.length>=32 && k.trim()===k;
export function keys(env){
  const service=env.QA_BOOKING_SERVICE_SECRET, signing=env.QA_BOOKING_SIGNING_SECRET;
  const old=env.QA_BOOKING_LEGACY_VERIFY_SECRET;
  if(!good(service)||!good(signing)||service===signing||
    [old,env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES].some(k=>k===service||k===signing))return null;
  return {service,signing};
}
export async function evidenceDigest(kind,ref,row){
  // Airtable fields may arrive in any order. Preserve array order, types,
  // signed JSON strings and the existing R2 fixture encoding.
  const sorted=(_,v)=>v!==null&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v;
  const b=new TextEncoder().encode(JSON.stringify([kind,ref,row],kind==='public-job'?sorted:null));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
// Local migration ceiling, exclusive: 24 Dec 2026 00:00 Asia/Bangkok.
export const legacyEnd=Date.parse('2026-12-23T17:00:00Z');
// Read only. No fallback on service authentication, signing, or job creation.
export async function readable(env,kind,ref,row,verify){
  const pair=keys(env);
  if(!pair||!['fixture3250','public-job'].includes(kind))return false;
  const m=JSON.parse(row.resolver_payload_json).my_mmd_owner;
  if(!m||row.booking_ref!==ref||row.lane!=='public'||m.scope!=='public'||m.state!=='submitted'||
    (kind==='fixture3250'?Object.hasOwn(m,'model_id'):!m.model_id))return false;
  if(await verify(pair.signing,ref,m))return true;
  const old=env.QA_BOOKING_LEGACY_VERIFY_SECRET;
  const policy=env.QA_BOOKING_LEGACY_POLICY;
  if(!good(old)||!Array.isArray(policy?.digests)||!Number.isSafeInteger(policy.untilMs)||
    policy.untilMs>legacyEnd||Date.now()>=policy.untilMs||
    !policy.digests.includes(await evidenceDigest(kind,ref,row)))return false;
  return await verify(old,ref,m) && Date.now()<policy.untilMs;
}
