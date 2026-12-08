import {reviewHeroAssets} from './next-lv-assets.mjs';
import {kenjiCtaQa} from './kenji-cta-qa.mjs';
import {privateEntry} from './private-entry-qa.mjs';
import {bookingScreen} from './screens.mjs';
import {bookingPrivate,privateEnabled} from './private-handoff/served-adapter.mjs';
import {agentRaceResponse} from './agent-race-harness.mjs';
import {serverHomeAudit} from './server-home-audit.mjs';
import {homeResponse} from './callback-home.mjs';
import {auditHomeRead,auditHomeOpen} from './home-session-audit.mjs';
import original from './gateway.mjs';
import {bookingReturn,flowEvent,handoffClient,lineEntryEvent} from './booking-flow.mjs';
import {createBookingTestApi} from './booking-test-api.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const prefix='/booking-test/';
const bookingArt = new Map([
  // The deployed Booking QA skin uses these legacy URLs for schedule and review.
  [prefix+'kenji-booking/private-concierge.webp', '04-Booking-schedule.webp'],
  [prefix+'booking-art/request-received.webp', '05-Booking-review.webp'],
  [prefix+'kenji-booking/schedule-vfinal.webp', '04-Booking-schedule.webp'],
  [prefix+'kenji-booking/review-vfinal.webp', '05-Booking-review.webp'],
]);
const json=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
async function identity(request,env){
 const authRequest=new Request(origin+'/qa/member',{headers:{Cookie:request.headers.get('Cookie')||''}});
 const response=await original.fetch(authRequest,env);
 if(!response.ok)return null;
 const member=await response.json();
 if(member.fixture!==true||member.member!=='MMD-STAGING-CURRENT-01')return null;
 let privateAllowed=false;
 try{
  const r=await env.QA_AUTH.fetch('https://qa-auth.invalid/__internal/qa/private-booking',{headers:{'x-mmd-member-resolver-secret':env.QA_AUTH_RESOLVER_SECRET},redirect:'manual'});
  if(r.ok)privateAllowed=(await r.json()).current==='allow';
 }catch{}
 return {id:member.member,privateAllowed};
}
function storage(bucket){return {
 async putIfAbsent(key,item){return Boolean(await bucket.put(key,JSON.stringify(item),{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}}));},
 async get(key){const obj=await bucket.get(key);return obj?await obj.json():null;},
 async list(prefix){let cursor;const items=[];do{const page=await bucket.list({prefix,cursor,limit:1000});for(const obj of page.objects){const stored=await bucket.get(obj.key);if(stored)items.push(await stored.json());}cursor=page.truncated?page.cursor:undefined;}while(cursor);return items;}
};}
export default {async fetch(request,env,ctx){
 if (new URL(request.url).pathname.startsWith('/booking-test/private-entry/')) return env.QA_ENABLED==='true'?privateEntry(request):new Response(null,{status:503});
 const url=new URL(request.url);
 if(url.origin!==origin)return json(421,{error:'qa_host_required'});
 const cta=await kenjiCtaQa(request,env,ctx,original);if(cta)return cta;
 const raceResponse=agentRaceResponse(request,env);if(raceResponse)return raceResponse;
 const serverHome=await serverHomeAudit(request,env,(r,e)=>original.fetch(r,e,ctx));if(serverHome)return serverHome;
 if(['/qa/private-home','/qa/private-home-v2','/qa/private-home.js','/qa/private-home.css'].includes(url.pathname)){
  if(env.QA_ENABLED!=='true')return json(503,{error:'qa_disabled'});
  return homeResponse(request,await auditHomeOpen(request,env.QA_STORAGE),privateEnabled(env));
 }
 if(url.pathname.startsWith(prefix)){
  if(env.QA_ENABLED!=='true'||!env.QA_STORAGE)return json(503,{error:'qa_disabled'});
  try{
   const privatePage=await bookingPrivate(request,env,identity);if(privatePage)return privatePage;
   const booking=await bookingScreen(request,env,identity);if(booking)return booking;
   if(url.pathname===prefix+'api/session'){
    const account=await identity(request,env);const status=account?200:401;await flowEvent(request,env,account?'session_ok':'session_required',status);return account?json(200,{fixture:true,privateAllowed:account.privateAllowed,auditVersion:'qa-attempt-v2'}):json(401,{error:'qa_session_required'});
   }
   if(url.pathname===prefix+'api/requests'||url.pathname===prefix+'api/audit'){const r=await createBookingTestApi({authorize:r=>identity(r,env),store:storage(env.QA_STORAGE)})(request);if(request.method==='GET')await flowEvent(request,env,'jobs_read',r.status);return r;}
   if(!['GET','HEAD'].includes(request.method))return json(405,{error:'method_not_allowed'});
   const art = bookingArt.get(url.pathname);
   if (art && Object.hasOwn(reviewHeroAssets, art)) {
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(reviewHeroAssets[art]), ch => ch.charCodeAt(0));
    return new Response(bytes, {headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
   }
   if(!env.BOOKING_SKIN)return json(503,{error:'qa_skin_unavailable'});
   const target=new URL(request.url);target.hostname='my-mmd-next-lv-staging.malemodel-bkk.workers.dev';target.pathname=target.pathname.slice(prefix.length-1)||'/server-index.html';
   const r=await env.BOOKING_SKIN.fetch(new Request(target,request));if(request.method==='GET'&&url.pathname===prefix+'server-index.html')await flowEvent(request,env,'page_open',r.status);return r;
  }catch{await flowEvent(request,env,'qa_error',503);return json(503,{error:'booking_qa_unavailable'});}
 }
 const response=await original.fetch(request,env,ctx);
 if(request.method==='GET'&&url.pathname==='/qa/member')return auditHomeRead(request,response,env.QA_STORAGE);
 if(request.method==='GET'&&url.pathname==='/qa.js'&&response.ok)return new Response((await response.text())+handoffClient,{status:response.status,headers:response.headers});
 if(request.method==='GET'&&url.pathname==='/member/liff'&&response.ok&&!response.headers.has('x-mmd-liff-ui-mode')){
  await lineEntryEvent(request,env);
  const next=bookingReturn(url.searchParams.get('next'));if(next){const target=new URL(next,origin);await flowEvent(new Request(target,request),env,'line_login_open',response.status);}
  const html=(await response.text()).replace('</section>','<p><a href="/booking-test/server-index.html?server=1&demo=1&view=booking&world=curated">Curated Booking QA</a> · <a href="/booking-test/server-index.html?server=1&demo=1&view=booking&world=sigil">SĪGIL Booking QA</a>'+ (privateEnabled(env) ? ' · <a href="/booking-test/private-handoff">Private Booking QA</a> · <a href="/booking-test/private-handoff/jobs">งานของฉัน (Private QA)</a>' : '') + '</p></section>');
  return new Response(html,{status:response.status,headers:response.headers});
 }
 return response;
}};
