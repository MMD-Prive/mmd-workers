import { memberFlushReturnTarget } from './member-flush-profiles.js';
// Navigation only. A cookie is a hint for rendering the shell, never proof of membership.
export const RELEASE = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const ROOT = 'https://mmdbkk.com';
const MOUNT = '/my-mmd/_vfinal/';
const ENTRY = '/my-mmd/entry';
const aliases = new Map([
  ['/member/dashboard','home'], ['/member/my-mmd','home'], ['/my-mmd','home'],
  ['/my-mmd/entry','home'], ['/my-mmd/home','home'], ['/my-mmd/hype-l15','home'],
  ['/my-mmd/private-preview','home'], ['/my-mmd/vfinal-preview','home'],
  ['/my-mmd/membership','membership'], ['/my-mmd/points','points'],
  ['/member/payments','payments'], ['/my-mmd/albums','albums']
]);
const views = new Map(['home','profile','membership','payments','booking','points','wallet','history','coupon','albums']
  .map(name => [name,name]));
for (const [key,value] of [['overview','home'],['my_mmd','home'],['coupons','coupon'],['package','membership']]) views.set(key,value);
const target = view => ENTRY + (view === 'home' ? '' : '?view=' + view);
const refuse = status => new Response(null,{status,headers:{'cache-control':'no-store'}});
const go = path => new Response(null,{status:303,headers:{location:ROOT+path,'cache-control':'private, no-store','referrer-policy':'no-referrer'}});
const qr = ['liff.source','liff.via'];

function selector(params) {
  if (qr.some(k => params.has(k) && (params.get(k)!=='lp_qr' || params.getAll(k).length!==1))) return false;
  for (const k of qr) params.delete(k);
  const view = views.get(params.get('view') || 'home');
  if (!view || params.getAll('view').length>1 || params.getAll('return_to').length>1) return false;
  const back = params.get('return_to');
  const backView = memberFlushReturnTarget(back) || [...views.values()].find(v => target(v)===back);
  if (back && !backView) return false;
  if (backView && params.has('view') && backView!==view) return false;
  if (backView) params.set('return_to',ENTRY);
  if (params.has('view')) params.set('view','home');
  return backView || (params.has('view') ? view : '');
}

function normalize(url) {
  const p=url.searchParams;
  const view=selector(p);
  if (view===false) return false;
  let nested='';
  for (const k of ['liff.state','liff_state']) {
    if (!p.has(k)) continue;
    if (p.getAll(k).length!==1) return false;
    const raw=p.get(k);
    if (!raw || raw==='/') continue;
    const i=raw.indexOf('?');
    if (i<0 || !['','/','/member/liff','/member/liff/'].includes(raw.slice(0,i)) || raw.includes('#')) return false;
    const inner=new URLSearchParams(raw.slice(i+1));
    nested=selector(inner);
    if (nested===false || (view && nested && view!==nested)) return false;
    p.set(k,inner.size?'/?'+inner:'/');
  }
  return view || nested || 'home';
}

async function login(req,check,render) {
  // Validate a copy. The SDK must still receive its original URL and OAuth state.
  const u=new URL(req.url), p=u.searchParams;
  const isQr=qr.some(k=>p.has(k));
  const dedicated = ['session_id','campaign','promo_code','ref','model','model_profile','new_model_photo'].some(k=>p.has(k)) ||
    ['intent','liff_intent'].some(k=>p.has(k) && !['status','unknown',''].includes(p.get(k)));
  if (dedicated) return null;
  if (isQr && qr.some(k=>p.has(k)&&(p.getAll(k).length!==1 || p.get(k)!=='lp_qr'))) return refuse(400);
  const view=normalize(u);
  const reject=()=>isQr && !p.has('code') && !p.has('error') && !p.has('intent') ? refuse(400) : null;
  if (!view) return reject();
  if (p.has('liffRedirectUri')) {
    let callback;
    try { callback=new URL(p.get('liffRedirectUri')); } catch { return refuse(400); }
    if (p.getAll('liffRedirectUri').length!==1 || callback.hash || callback.username || callback.password ||
        normalize(callback)!==view) return refuse(400);
    p.set('liffRedirectUri',callback.href);
  }
  if (isQr && !p.has('intent') && !p.has('code') && !p.has('error') && !p.has('liff_intent') &&
      !p.has('liff.state') && !p.has('liff_state')) p.set('intent','status');
  const sanitized=new Request(u,{method:req.method,headers:req.headers});
  if (!check(sanitized,true)) return reject();
  if (u.hostname==='www.mmdbkk.com') return go('/member/liff'+new URL(req.url).search);
  const response=render(sanitized,true);
  const destination=view.startsWith('/') ? view : target(view);
  const headers=new Headers(response.headers);
  headers.set('x-mmd-liff-return-target',destination);
  if (req.method==='HEAD') return new Response(null,{headers});
  const html=await response.text();
  const marker='"entryPath":"/my-mmd/entry"';
  if (html.split(marker).length!==2) return refuse(503);
  return new Response(html.replace(marker,'"entryPath":'+JSON.stringify(destination)),{headers});
}

export async function lockedEntry(req,env,check,render) {
  if (!['GET','HEAD'].includes(req.method)) return null;
  const u=new URL(req.url), p=u.searchParams, path=u.pathname.replace(/\/$/,'');
  if (!['mmdbkk.com','www.mmdbkk.com','sigil.mmdbkk.com'].includes(u.hostname) || u.port) return null;
  if (u.hostname==='sigil.mmdbkk.com' && !['/member/dashboard','/my-mmd'].includes(path)) return null;
  const liff=path==='/member/liff';
  const asset=path.startsWith(MOUNT);
  if (!liff && !asset && !aliases.has(path) && !path.startsWith('/my-mmd/profiles')) return null;
  if (env.MY_MMD_PRODUCTION_NEXT_LV_ENABLED!=='true' || env.MY_MMD_VFINAL_PREVIEW_RELEASE!==RELEASE ||
      typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch!=='function') return refuse(503);
  if (u.protocol==='http:') return go(u.pathname+u.search);
  if (liff) return login(req,check,render);
  if (asset && !/(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/.test(req.headers.get('cookie')||'') &&
      path===MOUNT+RELEASE+'/_home' && views.has(p.get('view')) && p.size===1)
    return go('/member/liff?intent=status&view='+views.get(p.get('view')));
  if (asset || !aliases.has(path)) return null; // existing origin header check and per-model ACLs
  // Dedicated transaction, campaign, receipt and Flush handlers keep the original request.
  if (['session_id','ref','campaign','promo_code','model','model_profile','new_model_photo'].some(k=>p.has(k)) ||
      p.get('view')==='discovery') return null;
  for (const key of [...p.keys()]) if (/^utm_(source|medium|campaign|term|content)$/.test(key)) p.delete(key);
  if (p.getAll('view').length>1 || p.getAll('lang').length>1) return refuse(400);
  const view=p.has('view') ? views.get(p.get('view')) : aliases.get(path);
  if (!view || [...p.keys()].some(k=>!['view','lang','release'].includes(k))) return null;
  if (u.origin!==ROOT) return go(u.pathname+u.search);
  const lang=p.get('lang');
  if (lang && !['th','en','zh'].includes(lang)) return refuse(400);
  if (!/(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/.test(req.headers.get('cookie')||'')) {
    return go('/member/liff?intent=status'+(view==='home'?'':'&view='+view));
  }
  if (view==='payments') return go('/my-mmd/payments');
  if (view==='albums') return go('/my-mmd/ems');
  const params=new URLSearchParams();
  if (view!=='home') params.set('view',view);
  if (lang && view!=='coupon') params.set('lang',lang);
  return go(MOUNT+RELEASE+(view==='membership'?'/_membership':'/_home')+(params.size?'?'+params:''));
}
