// Offsets refer only to the exact SHA-256 inputs checked by compose.mjs.
// Apply bottom-up, preserving all other lines including the locked skin.
export function edit(text, edits) {
  const lines = text.split('\n');
  for (const [offset, count, replacement] of [...edits].reverse())
    lines.splice(offset, count, ...replacement.split('\n'));
  return lines.join('\n');
}

export const runtime = [
  [22, 0, `  const stamp=()=>document.cookie.split(/;\\s*/).find(v=>v.startsWith('__Secure-mmdAccountChange=')) || '';
  const initialStamp=stamp();
  const valid=v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
  let owner=null,invalid=false,frame;
  const epoch=()=>document.cookie.split(/;\\s*/).find(v=>v.startsWith('__Host-mmdHomeEpoch='))?.split('=')[1];
  const firstEpoch=epoch();
  function watch(){
    if(accountStillCurrent()) frame=requestAnimationFrame(watch);
  }
  try {
    const channel=new BroadcastChannel('mmd-home-account-v2');
    channel.onmessage=e=>{if(e.data==='changed')discard()};
  } catch {}
  window.addEventListener('storage',e=>{if(e.key==='mmd-home-account-v2')discard()});
  window.addEventListener('blur',()=>{document.documentElement.style.visibility='hidden'});
  window.addEventListener('focus',async()=>{
    if(owner && !await verify(owner))discard();
    if(!document.hidden)document.documentElement.style.visibility='';
  });
  function discard(){
    if(invalid)return false;
    invalid=true;cancelAnimationFrame(frame);owner=null;
    for(const k of ['dash','profile','membership','points','credits','coupons','history','care']) rt[k]=null;
    rt.loading={};rt.brand=world='curated';rt.session='error';rt.failure='owner-unverified';
    state.access='unchecked';current='network-error';
    if(typeof ui!=='undefined')ui.accessReturn=null;
    if(typeof app!=='undefined')app.replaceChildren();
    render();
    return false;
  }
  function accountStillCurrent(){return !invalid && (valid(firstEpoch) && epoch()===firstEpoch && stamp()===initialStamp || discard());}
  async function verify(tag){
    if(!valid(tag)||!accountStillCurrent())return false;
    const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),2500);
    try{
      const r=await fetch('/api/member/app/session-proof',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:abort.signal});
      return r.status===204 && r.headers.get('X-MMD-Session-Proof')===tag && accountStillCurrent();
    }catch{return false}finally{clearTimeout(timeout)}
  }
  window.cookieStore?.addEventListener('change',accountStillCurrent);

  window.addEventListener('pagehide',discard);
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){document.documentElement.style.visibility='hidden';discard()}
    else if(invalid)location.reload();
  });`],
  [70, 0, `    if (invalid || (key !== 'membership' && !owner)) return;`],
  [73, 1, `      try {
        const value = await fn();
        const tag = B.proofOf(value);
        if (!accountStillCurrent() || !valid(tag) || (key !== 'membership' && tag !== owner)) return discard();
        if (!await verify(tag) || !accountStillCurrent()) return discard();
        if (key === 'membership') owner = tag;
        rt[key] = {data:value};
      }`],
  [75, 0, `        if (!accountStillCurrent()) return;
        if (owner && (e.status===401 || e.status===403 || !await verify(owner) || !accountStillCurrent())) return discard();`],
  [78, 1, `      if (key !== 'membership') render();`],
  [88, 39, `    await load('membership', () => B.provider.getMembership());
    if (!accountStillCurrent()) return;`],
  [130, 1, `    } else if (rt.membership?.error || !B.isMembershipResolved(m) || m?.resolution !== 'resolved' || m.displayOnly || ['blocked','revoked','suspended'].includes(m.status) || (m.brandAudience==='sigil' && !(m.levelVerified && ['active','grace'].includes(m.status) && m.access==='granted')) || !['public', 'sigil'].includes(m?.brandAudience)) {`],
  [139, 1, `      state.access = world === 'sigil' && m?.access === 'granted' ? 'active' : 'unchecked';`],
  [142, 1, `    if (explicit && world === 'sigil' && rt.session === 'ok' && m?.access === 'granted' && current === 'access' && typeof ui !== 'undefined' && ui.accessReturn && ui.accessReturn !== 'access') {`],
  [155, 0, `    if (rt.session === 'ok') {
      watch();
      void load('dash', () => B.provider.getDashboard());
    }`],
  [707, 0, `  if (R.failure === 'owner-unverified') {
    document.body.dataset.world='pending';
    delete document.documentElement.dataset.mmdWorld;
    document.title='ตรวจสอบบัญชีอีกครั้ง';
    app.className='world-pending';
    app.dataset.view='loading';
    app.innerHTML='<main><div class="loading-preview is-neutral"><h1>ตรวจสอบบัญชีอีกครั้ง</h1><p>เพื่อดูข้อมูลของบัญชีที่กำลังใช้งาน</p><button class="primary" type="button">ตรวจสอบบัญชี</button></div></main>';
    app.querySelector('button').onclick=()=>location.replace(location.pathname);
    return;
  }`],
  [723, 1, `  if (R.session === 'checking') state.access = 'unchecked';`],
];

export const reader = [
  [5708, 0, `const DASHBOARD_SCOPE = Symbol('dashboard-request-client');`],
  [5709, 0, `  const cache = env[DASHBOARD_SCOPE];
  if (!cache || !/^U[a-f0-9]{32}$/i.test(lineUserId)) return resolveCanonicalClientForLineUncached(env, lineUserId);
  if (!cache.has(lineUserId)) {
    const pending = resolveCanonicalClientForLineUncached(env, lineUserId);
    cache.set(lineUserId, pending);
    pending.catch(() => { if (cache.get(lineUserId) === pending) cache.delete(lineUserId); });
  }
  return cache.get(lineUserId);
}
async function resolveCanonicalClientForLineUncached(env = {}, lineUserId = "") {`],
  [24385, 0, `    homeAudience: projectVerifiedMemberBrand(resolved2,true),`],
  [24440, 1, `function projectVerifiedMemberBrand(resolved2 = {}, home=false) {`],
  [24451, 0, `  if(home && ['mmdmember','publicmember','elite','redcard'].includes(tier))return 'public';`],
  [24689, 0, `  const audience=context.homeAudience;
  const tierOK = audience==='sigil' ? ['standard','premium','vip','svip','black_card'].includes(membership.level)
    : audience==='public' && ['public_member','elite','red_card'].includes(membership.level);
  const verified = standalone && context.profileRefreshed===true && context.memberId && tierOK &&
    membership.levelVerified===true && !membership.displayOnly && ['active','grace'].includes(membership.status) &&
    (!membership.brand_audience || membership.brand_audience===audience);`],
  [24691, 0, `    ...(standalone ? verified ? {authority:'canonical_member_account_v1',brand_audience:audience,state:'resolved'} : {authority:null,brand_audience:'unresolved',state:'checking'} : {}),`],
  [34891, 2, `    const path = new URL(request.url).pathname;
    const appGet = request.method === 'GET' && /^\\/api\\/member\\/app\\/(membership|dashboard|profile|coupons|history|credits|points|care|session-proof)$/.test(path);
    const requestEnv = appGet && path.endsWith('/dashboard') ? { ...env, [DASHBOARD_SCOPE]: new Map() } : env;
    return attachDiscoverySession(request,requestEnv,await worker.fetch(request,requestEnv,ctx));`],
];
