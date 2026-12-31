export function newsEntry(url){
  const stateValue = url.searchParams.get("liff.state") || url.searchParams.get("liff_state") || "";
  const state = new URLSearchParams(stateValue.includes("?") ? stateValue.slice(stateValue.indexOf("?") + 1) : stateValue);
  // Validate both layers before merging LIFF redirect parameters.
  const layers = [url.searchParams, state];
  function matchesEntry(key, expected) {
    const values = layers.flatMap(params => params.getAll(key));
    return values.length > 0 && values.every(value => value === expected) &&
      layers.every(params => params.getAll(key).length <= 1);
  }
  const focusUpdates = matchesEntry("intent", "status") && matchesEntry("view", "home") &&
    matchesEntry("section", "updates") &&
    url.searchParams.getAll("liff.state").length + url.searchParams.getAll("liff_state").length <= 1 &&
    !layers.some(params => ["campaign", "next", "return_to", "ref", "promo_code", "booking_model", "booking_scope"].some(key => params.has(key)) ||
      params.getAll("liff_intent").some(value => value !== "status"));
  return focusUpdates;
}
export function returnAuditRun(target){
 try{const u=new URL(target,'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev');
 if(u.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev')return null;
 const match=u.pathname.match(/^\/qa\/home-audit\/([a-zA-Z0-9_-]{1,64})\/(before|after)$/);
 if(match)return !u.search&&!u.hash?match[1]:null;
 const run=u.searchParams.get('qa_run');return /^[a-zA-Z0-9_-]{1,64}$/.test(run||'')?run:null;
 }catch{return null;}
}
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
export function bookingReturn(value){
 try{
  if(!value||value.length>600||!value.startsWith('/')||value.startsWith('//'))return null;
  const u=new URL(value,origin);if(u.origin!==origin)return null;
  if(value==='/my-mmd/?section=updates')return value;
  if(value==='/qa/kenji-chat/private')return value;
  if(value==='/qa/menu/cards'||value==='/qa/menu/booking')return value;
  if(['/my-mmd','/qa/kenji-cta/active'].includes(u.pathname)&&!u.search&&!u.hash)return '/my-mmd/';
  if(u.pathname==='/my-mmd/home'&&!u.hash){
   if(!u.search)return '/my-mmd/';
   const model=u.searchParams.get('model');
   if(u.search==='?view=discovery'||u.search==='?action=kenji'||
      (model&&model.length<=64&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(model)&&u.search==='?model='+model))
    return u.pathname+u.search;
   return null;
  }
  if(['/my-mmd/','/qa/my-mmd-home'].includes(u.pathname)&&!u.search&&!u.hash)return u.pathname;
  const cta='/qa/kenji-cta';
  if (!u.hash && u.pathname === cta + '/private-new/checkout/premium' &&
      /^(?:[?]qa_case=after|[?]ref=QA-[a-f0-9-]{36}&qa_case=after)$/.test(u.search))
    return u.pathname + u.search;
  if (!u.hash && /^\/qa\/kenji-cta\/private-new\/checkout\/(standard|premium)$/.test(u.pathname)
      && /^\?ref=QA-[a-f0-9-]{36}&view=receipt$/.test(u.search)) return u.pathname + u.search;
  if (!u.hash && /^\/qa\/kenji-cta\/private-new\/checkout\/(standard|premium)$/.test(u.pathname)
      && /^\?ref=QA-[a-f0-9-]{36}$/.test(u.search)) return u.pathname + u.search;
  if(!u.hash&&u.pathname===cta+'/active'&&u.search==='?fixture=1')return u.pathname+u.search;
  if(!u.hash&&u.pathname===cta+'/payment-return/pay/membership'&&u.search==='?package=mmd_member')return u.pathname+u.search;
  if(u.pathname===cta||u.pathname.startsWith(cta+'/')){
   if(u.hash)return null;
   const view=u.pathname.slice(cta.length);
   const views=['','/public-new','/private-before-line','/packages','/renewal','/renew-active','/expired',
    '/renew-review','/resume','/resume/member/payments',
    '/resume/member/payments/care-back/QA-CB-STD-20261125-CC07',
    '/resume/member/payments/care-back/QA-CB-PRE-20261015-CC07','/blackcard','/standard-offer',
    '/payment-return','/payment-return/pay/membership','/payment-new','/payment-new/pay/membership',
    '/private-new','/private-new/standard','/private-new/premium',
    '/private-new/checkout/standard','/private-new/checkout/premium','/active/credits','/active/coupons'];
   return !u.search&&views.includes(view)?u.pathname:null;
  }
  if(/^\/qa\/home-audit\/[a-zA-Z0-9_-]{1,64}\/(before|after)$/.test(u.pathname)){return !u.search&&!u.hash?u.pathname:null;}
  if(['/qa/private-home','/qa/private-home-v2'].includes(u.pathname)){
   if(u.hash||[...u.searchParams.keys()].some(k=>!['qa_run','phase'].includes(k)))return null;
   const run=u.searchParams.get('qa_run'),phase=u.searchParams.get('phase');
   if(run!==null&&!/^[a-zA-Z0-9_-]{1,64}$/.test(run))return null;
   if(phase!==null&&!['before','after'].includes(phase))return null;
   if(u.searchParams.getAll('qa_run').length>1||u.searchParams.getAll('phase').length>1)return null;
   const target=new URL(u.pathname,origin);if(run)target.searchParams.set('qa_run',run);if(phase)target.searchParams.set('phase',phase);
   return target.pathname+target.search;
  }
  if (['/booking-test/private-handoff','/booking-test/private-handoff/jobs'].includes(u.pathname)) {
   const group = u.searchParams.get('group');
   if (u.hash || [...u.searchParams.keys()].some(k => k !== 'group') ||
       u.searchParams.getAll('group').length > 1 ||
       (group !== null && (u.pathname.endsWith('/jobs') || !['mek','uri'].includes(group)))) return null;
   return u.pathname + (group !== null ? '?' + new URLSearchParams({group}) : '');
  }
  if(u.pathname==='/booking-test/private-entry/index.html'&&!u.search&&!u.hash)return u.pathname;
  if(u.pathname!=='/booking-test/server-index.html')return null;
  const world=u.searchParams.get('world');if(!['curated','sigil'].includes(world))return null;
  const target=new URL(u.pathname,origin);
  for(const [k,v]of [['server','1'],['demo','1'],['world',world]])target.searchParams.set(k,v);
  const view=u.searchParams.get('view');target.searchParams.set('view',['receipt','history','booking','request'].includes(view)?view:'receipt');
  const ref=u.searchParams.get('ref');if(ref&&/^QA-[0-9a-f-]{36}$/.test(ref))target.searchParams.set('ref',ref);
  const run=u.searchParams.get('qa_run');if(run&&/^[a-zA-Z0-9_-]{1,64}$/.test(run))target.searchParams.set('qa_run',run);
  return target.pathname+target.search;
 }catch{return null;}
}
// LINE can carry the original query inside liff.state during its first redirect.
export function queryReturn(search) {
 const params = new URLSearchParams(search);
 const direct = bookingReturn(params.get('next'));
 if (direct) return direct;
 const state = params.get('liff.state') || params.get('liff_state') || '';
 const nested = new URLSearchParams(state.includes('?') ? state.slice(state.indexOf('?') + 1) : state);
 const target = bookingReturn(nested.get('next'));
 if (target) return target;
 const intent = params.get('intent') ?? nested.get('intent');
 const view = params.get('view') ?? nested.get('view');
 if(newsEntry(new URL('https://qa.invalid/?'+params.toString())))return '/my-mmd/?section=updates';
 return intent === 'status' && (view === null || view === 'overview' || view === 'home') && !params.has('return_to') && !nested.has('return_to') ? '/my-mmd/' : null;
}
export async function flowEvent(request,env,stage,status){
 const u=new URL(request.url),raw=request.headers.get('X-QA-Run')||u.searchParams.get('qa_run')||'';
 const world=request.headers.get('X-QA-World')||u.searchParams.get('world');
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(raw)||!['curated','sigil'].includes(world))return null;
 const event={version:1,attemptId:crypto.randomUUID(),at:new Date().toISOString(),run:raw,world,stage,status,build:'QA-TRACE-03',fixture:true};
 try{await env.QA_STORAGE.put('booking-flow/v1/'+raw+'/'+event.attemptId,JSON.stringify(event),{httpMetadata:{contentType:'application/json'}});return event.attemptId;}catch{return null;}
}
export const handoffClient='\n;('+function(validate){
 const key='mmd-qa-booking-return-v1';
 const fromQuery=queryReturn(location.search);
 try{if(fromQuery)sessionStorage.setItem(key,fromQuery);}catch{}
 const resume=()=>{
  const tools=document.getElementById('tools');if(!tools||tools.hidden)return;
  let target=fromQuery;try{target=target||validate(sessionStorage.getItem(key));}catch{}
  if(!target)return;
  try{sessionStorage.removeItem(key);}catch{}
  location.replace(target);
 };
 const tools=document.getElementById('tools');if(tools)new MutationObserver(resume).observe(tools,{attributes:true,attributeFilter:['hidden']});
 resume();
}.toString()+')('+bookingReturn.toString().replace("const u=new URL(value,origin)","const origin=location.origin;const u=new URL(value,origin)")+');';

export function loginRedirectUri(base,rawReturn,storedReturn){
 if(base!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev')throw Error('qa_host_required');
 const target=bookingReturn(rawReturn)||bookingReturn(storedReturn);
 const uri=new URL('/member/liff',base);if(target)uri.searchParams.set('next',target);
 return uri.href;
}
export async function lineEntryEvent(request,env){
 const u=new URL(request.url),raw=u.searchParams.get('next'),target=queryReturn(u.search);
 const q=target?new URL(target,u.origin).searchParams:null;
 const event={version:1,attemptId:crypto.randomUUID(),at:new Date().toISOString(),run:returnAuditRun(target)||'unscoped',world:q?.get('world')||'unknown',stage:'line_page_open',nextPresent:raw!==null,returnValid:Boolean(target),oauthReturn:u.searchParams.has('code')||u.searchParams.has('liffClientId'),liffStatePresent:u.searchParams.has('liff.state'),fixture:true};
 try{await env.QA_STORAGE.put('booking-line-entry/v1/'+event.run+'/'+event.attemptId,JSON.stringify(event),{httpMetadata:{contentType:'application/json'}});}catch{}
}
