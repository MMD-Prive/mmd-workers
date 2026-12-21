import {createHash} from 'node:crypto';

// Isolated gateway v325 only. Keep #3789's primary QA route and #3790's undated review.
const page='liff2027-rc22-qa.mjs', proof='payment-evidence.mjs';
const hashes={
  [page]:'2d17f9223b45006c1ba501e448c6dfff4ac25ecee27422203846050e64c44e1a',
  [proof]:'2a95a6863cbafba93541b86c1b6a54d862a0c87c0f1dc54ab4f5e7c61cab331b',
  'isolated-qa-staging-worker/renewal-auto.mjs':'806c4ec8329f7d876459e031c6dcde928c34841e5d1f5adb2fcca1e2c25bcb7e'
};
function once(s,needle,replacement){
  if(s.split(needle).length!==2)throw Error('Unexpected QA source: '+needle);
  return s.replace(needle,()=>replacement);
}

// The server has already compared the verified LINE subject with stageAccess.
// Standard routing only selects an account-bound simulation. Never infer a member from it.
export function renewalKind(m){
  if(m?.ok!==true)return 'invalid';
  if(m.state==='not_linked' && Object.keys(m).length===2)return 'unlinked';
  if(m.simulation!==true || m.payment_available!==undefined && m.payment_available!==false)return 'invalid';
  if('route' in m)return m.route==='standard-qa' && Object.keys(m).length===3?'route':'invalid';
  if(!['Standard','Premium'].includes(m.tier))return 'invalid';
  if(m.reviewRequired===true)
    return m.tier==='Premium' && m.state==='expired' && m.expiresAt===null &&
      m.payment_available===false && m.offer===null && !m.simulated && m.amount_thb==null?'review':'invalid';
  const date=m.expiresAt;
  if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
     new Date(date).toISOString().slice(0,10)!==date)return 'invalid';
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  if('example' in m && !('offer' in m) && !('state' in m))
    return m.example===null?'none':positive(m.example)?'legacy':'invalid';
  if(m.tier!=='Premium'||!['active','expired','grace'].includes(m.state)||'example' in m)return 'invalid';
  const o=m.offer;
  if(o===null)return 'none';
  const start=o?.renewal_starts_at;
  return positive(o?.amount_thb)&&positive(o.membership_years)&&typeof start==='string'&&
    Number.isFinite(Date.parse(start))&&new Date(start).toISOString()===start?'ready':'invalid';
}

export function renewalEvidence(e,m){
  const kind=renewalKind(m);
  if(kind==='invalid')return {...e,outcome:'fail',reason:'invalid_contract'};
  const expected=kind==='route'||m.tier==='Standard'?'primary':'secondary';
  if(kind==='unlinked' ? !['primary','secondary'].includes(e.account) : e.account!==expected)return {...e,outcome:'blocked',reason:'authorization'};
  const verified={...e,login:'verified'};
  if(kind==='route')return {...verified,outcome:'observed',reason:'qa_route'};
  if(kind==='unlinked')return {...verified,outcome:'blocked',reason:'not_linked'};
  if(kind==='ready'||kind==='legacy')return {...verified,outcome:'pass',reason:'renewal_ready'};
  return {...verified,outcome:'blocked',reason:'no_offer'};
}

export function composeGateway(modules){
  for(const [name,hash] of Object.entries(hashes))
    if(createHash('sha256').update(modules[name]??'').digest('hex')!==hash)throw Error('QA baseline changed: '+name);
  let s=once(modules[proof],'"invalid_contract","not_linked"','"invalid_contract","qa_route","not_linked"');
  const old=s.slice(s.indexOf(' if(check==="renewal-read"){'),s.indexOf(' if(check==="membership-read"'));
  s=once(s,old,' if(check==="renewal-read")return renewalEvidence(e,data);\n');
  // Renew22 also requests the single public QA plan after the private quote.
  s=once(s,'  const valid=common&&Array.isArray(plans)', `  if(common&&['primary','secondary'].includes(account)&&check==="signup-quote"&&Array.isArray(plans)&&plans.length===1){
    const p=plans[0];
    if(p?.package_code==="mmd_member"&&p.amount_thb===690&&p.total_years===1&&p.bonus_days===0&&p.review_required===false)
      return {...e,outcome:"pass",reason:"quote_ready",refs:[p.ref]};
  }
  const valid=common&&Array.isArray(plans)`);
  s=s.slice(0,s.lastIndexOf('function isReview(m) {'))+renewalKind.toString()+'\n'+renewalEvidence.toString()+'\n';
  const prefix='const ADAPTER = ';
  const line=modules[page].split('\n').find(l=>l.startsWith(prefix));
  let a=JSON.parse(line.slice(prefix.length,-1));
  const guard=a.slice(a.indexOf('  if (m?.ok!==true'),a.indexOf("  if (mode==='status') return {ok:true,data:{level:'premium'"));
  a=once(a,guard,`  const kind=renewalKind(m);
  registryReview=kind==='review';
  if(registryReview)return reviewView(mode);
  if(kind==='unlinked')return mode==='status'?{ok:true,data:{levelVerified:false}}:
    {ok:true,status:'review_required',payment_available:false};
  if(kind==='route')return null;
  if(kind!=='ready'&&kind!=='none')return {error:503};
`);
  a=once(a,a.slice(a.indexOf('  function isReview(m)'),a.indexOf('  function reviewView(mode)')),renewalKind.toString()+'\n');
  a=once(a,'    if (!Object.hasOwn(publicRates, tier))',`    if (plan.review_required===true || plan.sample?.review_required===true || grant.count!==1) return null;
    if (!Object.hasOwn(publicRates, tier))`);
  if(a.toLowerCase().includes('</script'))throw Error('Unexpected script terminator');
  return {[page]:once(modules[page],line,prefix+JSON.stringify(a)+';'),[proof]:s};
}
