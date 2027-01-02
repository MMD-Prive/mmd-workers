export const RELEASE = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const ROOT = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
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


const memberFlushReturnTarget = () => '';
export function qa3931(r,e,check){
  const url=new URL(r.url), path=url.pathname.replace(/\/$/,'');
  if (url.origin!==ROOT || e.QA_ENABLED!=='true' || r.method!=='GET')return;
  const p=url.searchParams;
  if(path==='/member/liff'){
    if(!qr.some(k=>p.has(k))&&!['liff.state','liff_state'].some(k=>/liff\.(source|via)=/.test(p.get(k)||'')))return;
    if(['session_id','ref','campaign','promo_code','model','model_profile','new_model_photo','kenji_switch'].some(k=>p.has(k))||['intent','liff_intent'].some(k=>p.has(k)&&!['status','unknown',''].includes(p.get(k))))return;
    const view=normalize(url);
    if(!view)return refuse(400);
    if(p.has('liffRedirectUri')){
      let callback;try{callback=new URL(p.get('liffRedirectUri'))}catch{return refuse(400)}
      if(callback.origin!==ROOT || callback.username||callback.password||callback.hash||normalize(callback)!==view)return refuse(400);
      p.set('liffRedirectUri',callback.href);
    }
    const copy=new Request(url,r);
    if(!check(copy))return refuse(400);
    return copy;
  }
  if(!aliases.has(path)||p.has('ref')||p.has('model')||p.has('session_id')||p.has('campaign')||p.has('promo_code')||p.has('new_model_photo')||p.has('model_profile'))return;
  if(path==='/my-mmd/home'&&url.pathname===path||path===ENTRY&&url.pathname===path||url.pathname==='/my-mmd/')return;
  for(const k of [...p.keys()])if(/^utm_(source|medium|campaign|term|content)$/.test(k))p.delete(k);
  if([...p.keys()].some(k=>!['view','lang','release'].includes(k)))return;
  if(p.getAll('view').length>1||p.getAll('lang').length>1)return refuse(400);
  const view=p.has('view')?views.get(p.get('view')):aliases.get(path);
  if(!view)return;
  if(e.MY_MMD_VFINAL_STAGING_RELEASE!==RELEASE||!e.MY_MMD_VFINAL_STAGING_ORIGIN?.fetch)return refuse(503);
  if(view==='home')return go(path==='/my-mmd/home'?'/my-mmd/home':ENTRY);
  if(view==='payments')return go('/qa/kenji-cta/resume/member/payments');
  if(view==='albums')return go('/my-mmd/ems');
  const lang=p.get('lang');
  if(lang&&!['th','en','zh'].includes(lang))return refuse(400);
  return go('/my-mmd/home?view='+view+(lang?'&lang='+lang:''));
}