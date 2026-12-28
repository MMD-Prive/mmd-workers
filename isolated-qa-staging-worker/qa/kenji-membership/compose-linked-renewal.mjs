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
