export const QA = 'https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev';
export const RELEASE = '6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb';
export const STATIC = '/my-mmd/qa-preview/';
export const routes = new Map([
  ['/my-mmd/booking','GET'], ['/my-mmd/sigil/booking','GET'],
  [STATIC+'booking.js','GET'], [STATIC+'booking.css','GET'],
  [STATIC+'model-profile.html','GET'], [STATIC+'model-profile.js','GET'], [STATIC+'model-profile.css','GET'],
  ['/api/member/app/model-profile','GET'], ['/api/member/app/profile-media','GET HEAD'],
  ['/api/member/app/private-teaser/availability','GET'], ['/api/member/app/private-teaser/grant','POST'],
  ['/api/member/app/private-preview/view','GET'], ['/api/member/app/private-preview/status','GET'],
  ['/api/member/app/private-preview/consume','POST']
]);
export const fail = status => Response.json({ok:false},{status,headers:{'cache-control':'private, no-store'}});
// Explicit server capability, never a query toggle. The default QA environment has no r5 routes.
export const r5Contract='r5-qa-registry-v1';
export const searchPath='/member/api/liff/booking/search';
const profileRoutes=new Map([
  [searchPath,'GET'],
  ['/my-mmd/','GET'],['/my-mmd/home','GET'],['/my-mmd/gallery.js','GET'],
  ...['model-profile.css','layout.css','model-profile.js','assets/manrope-latin.woff2','assets/noto-thai-thai.woff2','media']
   .map(file=>['/my-mmd/profiles/'+file,'GET']),
  ['/my-mmd/profiles/action','POST']
]);
export const isR5Path = (p,env)=>env?.R5_PROFILE_MODE===r5Contract && profileRoutes.has(p);
export function validate(request,env) {
  const url = new URL(request.url);
  const local=isR5Path(url.pathname,env);
  const methods = (local?profileRoutes:routes).get(url.pathname);
  if(url.origin !== QA || !methods) return fail(404);
  if(!methods.split(' ').includes(request.method)) return fail(405);
  const origin=request.headers.get('origin');
  if((request.method==='POST' || origin!==null) && origin!==QA) return fail(403);
  if(request.headers.get('sec-fetch-site')==='cross-site') return fail(403);
  const keys=[...url.searchParams.keys()];
  if(new Set(keys).size!==keys.length) return fail(400);
  if(local){
    const keysByPath={
      [searchPath]:['q'],
      '/my-mmd/':['model_profile','lang'], '/my-mmd/home':['view','model','new_model_photo','variant','lang'],
      '/my-mmd/profiles/media':['id','item','mode'], '/my-mmd/profiles/action':['id','op']
    };
    if(url.pathname===searchPath&&(url.searchParams.get('q')||'').length>80)return fail(400);
    if(keys.some(k=>!keysByPath[url.pathname]?.includes(k)) ||
       (url.searchParams.has('lang')&&!['th','en','zh'].includes(url.searchParams.get('lang'))))return fail(400);
    return null;
  }
  const r5Language=env?.R5_PROFILE_MODE===r5Contract && ['th','en','zh'].includes(url.searchParams.get('lang'));
  if (r5Language && ['/my-mmd/booking','/my-mmd/sigil/booking'].includes(url.pathname))
    return keys.length===1?null:fail(400);
  if (url.pathname.endsWith('/model-profile') || url.pathname.endsWith('/model-profile.html')) {
    if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(url.searchParams.get('model')||'') ||
      keys.some(k=>k!=='model' && !(k==='lang'&&r5Language&&url.pathname.endsWith('.html')) && !(k==='booking' && url.pathname.endsWith('.html') &&
      /^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(url.searchParams.get('booking'))))) return fail(400);
  } else if (url.search && (url.pathname.startsWith('/my-mmd/') || request.method==='POST')) return fail(400);
  if(keys.some(k=>['world','audience','scope','tier','subject'].includes(k)))return fail(400);
  return null;
}
export function forwardQA(request,env) {
  const u=new URL(request.url);
  if(u.origin!==QA || (!routes.has(u.pathname)&&!isR5Path(u.pathname,env))) return null;
  const invalid=validate(request,env);
  if(invalid) return invalid;
  if(env.MY_MMD_PRODUCTION_NEXT_LV_ENABLED!=='true'||env.MY_MMD_VFINAL_PREVIEW_RELEASE!==RELEASE||
     !env.VFINAL_QA_NATIVE?.fetch) return fail(503);
  return env.VFINAL_QA_NATIVE.fetch(request);
}
export async function laneFor(authority,subject){
  if(!/^U[a-f0-9]{32}$/i.test(subject||'')) return null;
  const [curated,sigil]=await Promise.all([
    authority.allowsCuratedSubject(subject),authority.allowsSigilSubject(subject)
  ]);
  if(curated===true && sigil===false)return 'curated';
  if(sigil===true && curated===false)return 'sigil';
  return null;
}
