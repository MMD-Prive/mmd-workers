import {kenjiLockedPage} from './kenji3919-page.mjs';
import {myMmdProfileReturnTarget} from './kenji3919-selector.mjs';
export function verify3919(request,env,render) {
 const u = new URL(request.url);
 if (u.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' || request.method !== 'GET' || env.QA_ENABLED!=='true' || env.QA_LIFF_ID!=='2012247942-w3oDpgpB') return;
 if(u.pathname==='/member/kenji' && (u.search==='?verify=3919' || (!u.search && !/(?:^|;\s*)__Host-mmd-qa=[^;\s]+/.test(request.headers.get('cookie')||'')))) {
   return new Response(kenjiLockedPage('verify'),{status:401,headers:{
   'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex','Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"default-src 'none'; img-src https://cdn.prod.website-files.com; font-src https://cdn.prod.website-files.com; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
   'X-Kenji-QA':'3919'}});
 }
 if((u.pathname==='/member/liff'||u.pathname==='/member/liff/') && myMmdProfileReturnTarget(request,true)==='/member/kenji') {
   return render(request,{LINE_LIFF_ID:env.QA_LIFF_ID},'/member/kenji');
 }
}
