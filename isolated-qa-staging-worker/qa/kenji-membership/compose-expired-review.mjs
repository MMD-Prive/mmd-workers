import {createHash} from 'node:crypto';

// Overlay the approved reader v16 and isolated QA v322. Refuse changed inputs.
const hashes = {
  'qa-approved-3513.mjs':'a35f3ec036504fb804f0f210625327e85619146bf1300e54732cbb78760c56a6',
  'isolated-qa-staging-worker/renewal-auto.mjs':'783bcb70de9200230233eca722dc59556ced78c4494094b6be535bd699b4f85f',
  'liff2027-rc22-qa.mjs':'ee12896289d92b6b1b7626d6d8a7b700abd92d2cfd62a422c5dd368f4ccb2241',
  'payment-evidence.mjs':'402e1d74a6c4497c32af21cefbe7503ce0d67e247882342b2418b217a4ac3234'
};
function pinned(modules,name) {
  const s=modules[name];
  if(!s || createHash('sha256').update(s).digest('hex')!==hashes[name]) throw Error('QA baseline changed: '+name);
  return s;
}
function once(s,needle,replacement) {
  if(s.split(needle).length!==2) throw Error('Unexpected QA source: '+needle);
  return s.replace(needle,()=>replacement);
}

// Called only after unique member ID, LINE, verification, ownership and restriction checks.
// The registry supports a display label only. No expiry, permissions or price.
export function registryOnly(fields,tier,forRenewal) {
  const is=(v,s)=>typeof v==='string' && v.trim().toLowerCase()===s;
  if(forRenewal!==true || tier!=='Premium' || !is(fields['Verification Status'],'verified') ||
     !is(fields['Membership Status'],'expired') || !is(fields['Membership Tier'],'premium')) return null;
  return {tier:'Premium',state:'expired',expiresAt:null,reviewRequired:true};
}

export function composeReader(modules) {
  const name='qa-approved-3513.mjs';
  let s=pinned(modules,name);
  s=once(s,"if(!ids||Array.isArray(ids)&&!ids.length)return finish('no_linked_terms');",
    `const undated=()=>registryOnly(f,tier,forRenewal);
    if(ids==null || (Array.isArray(ids)&&!ids.length))return finish('no_linked_terms',undated());`);
  s=once(s,"if(!terms.length)return finish(excluded?'temporary_only':'no_private_terms');",
    `if(!terms.length)return finish(excluded?'temporary_only':'no_private_terms',excluded===ids.length?undated():null);`);
  return {[name]:s+'\n'+registryOnly.toString()+'\n'};
}

export function isReview(m) {
  return m?.tier==='Premium' && m.state==='expired' && m.reviewRequired===true &&
    m.expiresAt===null && !m.simulated && m.offer==null && m.amount_thb==null;
}
export function reviewView(mode) {
  if(mode==='status')return {ok:true,data:{level:'premium',levelVerified:true,status:'expired',expiresAt:null}};
  return {ok:true,status:'review_required',package_code:'premium',payment_available:false};
}
export function composeGateway(modules) {
  const api='isolated-qa-staging-worker/renewal-auto.mjs',rc='liff2027-rc22-qa.mjs',proof='payment-evidence.mjs';
  const guard='    if(member.simulated ||';
  const server=once(pinned(modules,api),guard,`    if(rc22 && isReview(member))return Response.json({
      ok:true,simulation:true,tier:'Premium',state:'expired',expiresAt:null,
      reviewRequired:true,offer:null,payment_available:false
    },{headers});
`+guard)+'\n'+isReview.toString()+'\n';
  const page=pinned(modules,rc);
  const line=page.split('\n').find(l=>l.startsWith('const ADAPTER = '));
  let a=JSON.parse(line.slice('const ADAPTER = '.length,-1));
  a=once(a,'let catalogLoginRequired = false;',`let catalogLoginRequired = false, registryReview = false;
  ${isReview.toString()}
  ${reviewView.toString()}`);
  a=once(a,"  if (m.route==='standard-qa')",`  registryReview=isReview(m) && m.payment_available===false;
  if(registryReview)return reviewView(mode);
  if (m.route==='standard-qa')`);
  const button="    const button = plans.querySelector('button.cta');";
  a=once(a,button,`    if(registryReview && C.mode==='renew' && step==='7')
      document.querySelector('#signup-status').textContent='Premium — หมดอายุ · รอตรวจสอบยอดต่ออายุ';
`+button);
  if(a.toLowerCase().includes('</script'))throw Error('Unexpected script terminator');
  const marker=' if(check==="renewal-read"){';
  const evidence=once(pinned(modules,proof),marker,marker+`
  if(data?.ok===true && data.simulation===true && data.payment_available===false && isReview(data))
    return {...e,login:"verified",outcome:"blocked",reason:"no_offer"};`)+'\n'+isReview.toString()+'\n';
  return {[api]:server,[rc]:once(page,line,'const ADAPTER = '+JSON.stringify(a)+';'),[proof]:evidence};
}
