// Overlay only the two current isolated QA modules. No production client changes.
import {createHash} from 'node:crypto';
const rc = 'liff2027-rc22-qa.mjs';
const reader = 'isolated-qa-staging-worker/renewal-auto.mjs';
const hashes = {
  [rc]: '6f955a4b5962547cf53c3b96618e8bb211316efadbf8382c5971c8c28366ba4f',
  [reader]: '4f4b41bdc429e6bd5fbd02244373a8e0c599abe30ff1a1201ccee0c17737833d'
};

// A fresh LINE token and the existing account-bound QA session must agree.
// Never persist account data in the webview or switch identities on mismatch.
export async function readLinkedMembership(realFetch, token, mode) {
  if (!token) return {error:401};
  const response = await realFetch('/qa/renewal/current', {
    method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
    headers:{'content-type':'application/json','X-Kenji-View':'rc22'},
    body:JSON.stringify({id_token:token})
  });
  if (!response.ok) return {error:response.status===401 ? 401 : 503};
  const m = await response.json();
  if (m?.ok!==true || m.simulation!==true) return {error:503};
  if (m.route==='standard-qa') return null;
  if (m.tier!=='Premium' || !['active','expired','grace'].includes(m.state) ||
      !/^\d{4}-\d\d-\d\d$/.test(m.expiresAt) || !Number.isFinite(Date.parse(m.expiresAt)) ||
      new Date(m.expiresAt).toISOString().slice(0,10)!==m.expiresAt) return {error:503};
  if (mode==='status') return {ok:true,data:{level:'premium',levelVerified:true,status:m.state,expiresAt:m.expiresAt}};
  const offer = m.offer;
  if (!offer || !Number.isSafeInteger(offer.amount_thb) || offer.amount_thb<=0 ||
      !Number.isSafeInteger(offer.membership_years) || offer.membership_years<=0)
    return {ok:true,status:'review_required',package_code:'premium',payment_available:false};
  return {ok:true,status:'ready',package_code:'premium',payment_available:false,
    amount_thb:offer.amount_thb,membership_years:offer.membership_years,
    renewal_starts_at:offer.renewal_starts_at,current_expires_at:m.expiresAt};
}

export function composeLinkedRenewal(modules) {
  for (const [name,hash] of Object.entries(hashes)) {
    if (createHash('sha256').update(modules[name] || '').digest('hex')!==hash)
      throw Error('Unexpected QA module: '+name);
  }
  const once=(s,key,value)=>{
    if(s.split(key).length!==2) throw Error('Unexpected QA source');
    return s.replace(key,()=>value);
  };
  let server = once(modules[reader], '    const member=await env.QA_STANDARD_READER',`
    const rc22=r.headers.get('X-Kenji-View')==='rc22';
    if(rc22 && access.standard && subject!==access.premiumSubject)
      return Response.json({ok:true,simulation:true,route:'standard-qa'},{headers});
    if(rc22 && (access.standard || subject!==access.premiumSubject))return fail(403,'identity');
    const member=await env.QA_STANDARD_READER`);
  const marker='    return Response.json({ok:true,tier:member.tier';
  server=once(server,marker,`    if(rc22){
      const offer=sample.status==='ready' && sample.package_code==='premium' ?
        {amount_thb:sample.amount_thb,membership_years:sample.membership_years,renewal_starts_at:sample.membership_start_at}:null;
      return Response.json({ok:true,simulation:true,tier:member.tier,state:member.state,expiresAt:member.expiresAt,offer},{headers});
    }
`+marker);
  const line=modules[rc].split('\n').find(l=>l.startsWith('const ADAPTER = '));
  const adapter=JSON.parse(line.slice('const ADAPTER = '.length,-1));
  const target="      if (method !== 'GET') return realFetch(input, init);";
  const updated=once(adapter,target,target+`
      if ((C.mode==='status' && u.pathname===C.membershipEndpoint) ||
          (C.mode==='renew' && u.pathname===C.renewalOfferEndpoint)) {
        const result=await (${readLinkedMembership.toString()})(realFetch,window.liff.getIDToken(),C.mode);
        if(result) return result.error ? reply({ok:false},result.error) : reply(result);
      }`);
  if (updated.toLowerCase().includes('</script')) throw Error('Unexpected script terminator');
  return {[reader]:server,[rc]:once(modules[rc],line,'const ADAPTER = '+JSON.stringify(updated)+';')};
}

// Only the isolated RC22 renewal read uses this overlay. Status retains its existing route.
export function composeRenewal365(modules) {
  const api='isolated-qa-staging-worker/renewal-auto.mjs', ui='liff2027-rc22-qa.mjs';
  const replace=(s,a,b,n=1)=>{
    if(s.split(a).length!==n+1)throw Error('Renewal QA baseline changed: '+a);
    return s.replaceAll(a,()=>b);
  };
  let u=replace(modules[api],"const rc22=r.headers.get('X-Kenji-View')==='rc22';",
    "const renewal22=r.headers.get('X-Kenji-View')==='rc22-renew';\n    const rc22=renewal22||r.headers.get('X-Kenji-View')==='rc22';");
  u=replace(u,'if(rc22 && access.standard &&','if(rc22 && !renewal22 && access.standard &&');
  u=replace(u,'if(rc22 && (access.standard || subject!==access.premiumSubject))',
    "if(rc22 && !(access.standard===true ? renewal22 && subject!==access.premiumSubject : subject===access.premiumSubject))");
  u=replace(u,"if(rc22 && isReview(member))","if(rc22 && !access.standard && isReview(member))");
  u=replace(u,"sample.status==='ready' && sample.package_code==='premium' ?",
    "sample.status==='ready' && sample.membership_years===1 && (sample.package_code==='premium' ? sample.amount_thb===2500 : renewal22 && sample.package_code==='standard' && sample.amount_thb===1000) ?");
  let f=replace(modules[ui],"'X-Kenji-View':'rc22'","'X-Kenji-View':mode==='renew'?'rc22-renew':'rc22'",2);
  f=replace(f,"if(m.tier!=='Premium'||!['active','expired','grace'].includes(m.state)","if((m.tier!=='Premium'&&C.mode!=='renew')||!['active','expired','grace'].includes(m.state)",2);
  f=replace(f,"if(kind==='route')return null;","if(kind==='route')return mode==='renew'?{error:503}:null;",2);
  f=replace(f,"return {ok:true,status:'review_required',package_code:'premium',payment_available:false};\\n  return {ok:true,status:'ready',package_code:'premium',payment_available:false,",
    "return {ok:true,status:'review_required',package_code:m.tier.toLowerCase(),payment_available:false};\\n  return {ok:true,status:'ready',package_code:m.tier.toLowerCase(),payment_available:false, promotion_label:offer.promotion_label,",2);
  u=replace(u,'{amount_thb:sample.amount_thb,membership_years:sample.membership_years,renewal_starts_at:sample.membership_start_at}',
    "{amount_thb:sample.amount_thb,membership_years:sample.membership_years,renewal_starts_at:sample.membership_start_at,...(renewal22 && Date.now()<Date.parse('2027-01-01T00:00:00+07:00') ? {promotion_label:sample.package_code==='standard'?'ยอดใช้บริการ 10,000 บาทขึ้นไปใน 365 วัน · รับเพิ่ม 180 วันตามเงื่อนไข · ถึง 31 ธ.ค. 2569 เวลา 23:59 น.':'ยอดใช้บริการ 20,000 บาทขึ้นไปใน 365 วัน · เพิ่ม 90 วันหากยังไม่เคยรับโบนัสนี้ และเพิ่ม 1 ปีหากยังไม่เคยรับ CARE BACK · รอตรวจประวัติสิทธิ์ · ถึง 31 ธ.ค. 2569 เวลา 23:59 น.'}:{})}");
  return {[api]:u,[ui]:f};
}
