import {picker} from './private-picker-qa.mjs';
import {assets as brandAssets} from './pr23-art.mjs';
import {curatedHeaderCss, reviewHeroAssets, sigilPaletteCss} from './next-lv-assets.mjs';
import {kenjiCtaQa} from './kenji-cta-qa.mjs';
import {bookingImages} from './kenji-booking-art.mjs';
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
// Booking pages ask for these relative to /booking-test/; the skin service has no copy, so
// the SĪGIL mark and the checking-access photo came back broken.
const bookingBrandKeys = ['brand/mmd-2027.webp', 'brand/sigil-2027.webp', 'booking-art/checking-access.webp'];
export function bookingBrandAsset(pathname) {
  const key = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
  return bookingBrandKeys.includes(key) && Object.hasOwn(brandAssets, key) ? key : null;
}
const bookingArt = new Map([
  [prefix+'kenji-booking/curated-hero.webp', '01-Curated-Concierge.webp'],
  [prefix+'kenji-booking/curated-review-bright.webp', 'Curated-Booking-Review-Bright.webp'],
  // The deployed Booking QA skin uses these legacy URLs for schedule and review.
  [prefix+'kenji-booking/private-concierge.webp', '04-Booking-schedule.webp'],
  [prefix+'booking-art/request-received.webp', '05-Booking-review.webp'],
  [prefix+'kenji-booking/schedule-vfinal.webp', '04-Booking-schedule.webp'],
  [prefix+'kenji-booking/review-vfinal.webp', '05-Booking-review.webp'],
]);
// The booking skin comes from a separate QA service. Decorate only the
// Curated schedule/review headings after that service has rendered them.
const curatedBookingHero = `(() => {
  const app = document.getElementById('app');
  if (!app) return;
  if (app.hasAttribute('data-booking-auth-pending')) {
    // The connected QA runtime sets inline visibility after rendering its
    // authorization result. Until then, prevent click and keyboard input
    // even if the preview styles make descendants visible.
    const readiness = new MutationObserver(release);
    function release() {
      if (app.style.visibility !== 'visible') return;
      app.style.removeProperty('display');
      app.removeAttribute('hidden');
      app.removeAttribute('inert');
      app.removeAttribute('data-booking-auth-pending');
      document.getElementById('booking-auth-loading')?.remove();
      readiness.disconnect();
    }
    readiness.observe(app, {attributes: true, attributeFilter: ['style']});
    release();
  }
let chosenDate;
function syncBangkokDate(){
 if(new URLSearchParams(location.search).get('demo')!=='1'||typeof world==='undefined'||world!=='curated')return;
 const input=document.querySelector('#schedule-form input[name="date"]');
 if(!input||input.dataset.bangkokDate)return;
 input.dataset.bangkokDate='1';
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
 input.min=today;
 state.booking.date=input.value=chosenDate??today;
 const remember=()=>{state.booking.date=chosenDate=input.value};
 input.addEventListener('input',remember);
 input.addEventListener('change',remember);
}
  function decorate() {
    syncBangkokDate();
    if (document.body.dataset.world !== 'curated' ||
        !['schedule', 'review'].includes(app.dataset.view)) return;
    const head = app.querySelector('main .page-head');
    if (!head?.querySelector('h1') || head.classList.contains('curated-booking-hero')) return;
    const image = new Image();
    image.alt = '';
    const review = app.dataset.view === 'review';
    image.src = review ? '/booking-test/kenji-booking/curated-review-bright.webp' : '/booking-test/kenji-booking/curated-hero.webp';
    image.addEventListener('load', () => {
      if (!head.isConnected || head.classList.contains('curated-booking-hero')) return;
      head.classList.add('curated-booking-hero');
      head.classList.toggle('curated-booking-hero--review', review);
      image.className = 'curated-booking-hero-art';
      head.prepend(image);
    }, {once:true});
  }
  // The booking skin's SĪGIL cover still points at the access-check portrait.
  // Swap only that cover to the Kenji-with-folio image; access screens keep theirs.
  function privateCover() {
    if (document.body.dataset.world !== 'sigil') return;
    for (const cover of app.querySelectorAll('.kenji-booking-cover.is-private .kenji-booking-photo img')) {
      if (cover.dataset.cover === 'private-booking') continue;
      cover.dataset.cover = 'private-booking';
      cover.src = '/booking-test/kenji-booking/private-booking-cover.webp';
      cover.alt = 'Kenji หันแฟ้มเข้าหาลูกค้า';
    }
  }
  // Keep failures visible. Hide only routine QA diagnostics in customer views.
  function updateTrace() {
    for (const el of document.querySelectorAll('.qa-runtime-status[data-qa-runtime]')) {
      const text = el.textContent;
      el.classList.toggle('quiet-booking-trace', text.startsWith('QA-TRACE') &&
        (text.includes('พร้อมส่งไป Worker QA') && text.endsWith('HTTP 200') ||
         text.includes('ตรวจเซสชัน LINE QA') && (!text.includes('HTTP') || text.endsWith('HTTP 200'))));
    }
  }
  updateTrace();
  new MutationObserver(updateTrace).observe(document.body, {childList:true, subtree:true, characterData:true});
  function decorateAll() { decorate(); privateCover(); }
  decorateAll();
  new MutationObserver(decorateAll).observe(app, {childList:true, subtree:true, attributes:true, attributeFilter:['data-view']});
  // V Final Home resolves Curated or Private from the same LINE QA session.
  document.addEventListener('click', event => {
    const world = document.body.dataset.world;
    if (!['curated', 'sigil'].includes(world)) return;
    const homeView = world === 'sigil' ? 'sigil-home' : 'home';
    const home = event.target instanceof Element && event.target.closest(\`[data-go="\${homeView}"]\`);
    if (!home || !app.contains(home)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    location.assign('/my-mmd/home');
  }, true);
})();`;
export const curatedBookingCss = `${curatedHeaderCss}
${sigilPaletteCss}
/* The design-preview rail is a review tool, not part of the customer page. */
body > .review-rail, body > .mobile-review { display: none !important; }
.qa-runtime-status.quiet-booking-trace { display:none !important; }
@media (max-width: 480px) {
  #app.next-lv main .page-head.curated-booking-hero,
  #app.next-lv main figure.sigil-booking-heading-hero {
    box-sizing:border-box; width:100vw; max-width:none; margin-inline:calc(50% - 50vw);
  }
  #app.next-lv .booking-actions {
    gap:8px; padding-block:10px max(10px, env(safe-area-inset-bottom));
    background:#f1ebdf;
  }
  body[data-world="sigil"] #app.next-lv .booking-actions { background:#0e0c0a; }
  #app.next-lv .booking-actions button { min-height:46px; padding-block:10px; }
}
html body #app[data-booking-auth-pending][hidden] { display: none !important; }
main .page-head.curated-booking-hero {
  position: relative; isolation: isolate; display: grid; align-content: end;
  min-height: 340px; padding: 20px; overflow: hidden; color: #fffaf1;
  background: #251c18;
}
.curated-booking-hero-art, .curated-booking-hero::before {
  position: absolute; inset: 0; width: 100%; height: 100%;
}
.curated-booking-hero-art { z-index: -2; object-fit: cover; object-position: center top; }
.curated-booking-hero::before {
  content: ''; z-index: -1;
  background: linear-gradient(0deg,#160f0cf5,#160f0cb0 32%,transparent 72%);
}
main .page-head.curated-booking-hero--review {
  aspect-ratio: 4 / 5; min-height: 0; box-sizing: border-box;
  width: min(100%, 480px); margin-inline: auto;
}
.curated-booking-hero--review > .curated-booking-hero-art { object-position: center top; }
.curated-booking-hero--review::before {
  background: linear-gradient(0deg,#160f0cf7 0%,#160f0c99 22%,transparent 45%);
}
/* Booking loads its #app.next-lv typography after this stylesheet. */
#app.next-lv .sigil-booking-heading-hero .page-head > :is(h1, p, .eyebrow),
#app.next-lv .page-head.curated-booking-hero > :is(h1, p, .eyebrow) {
  text-shadow:0 1px 5px #000; line-height:1.4; overflow-wrap:anywhere;
  opacity: 1;
  color: #fffaf1;
  -webkit-text-fill-color: currentColor;
}
main .curated-booking-hero :is(h1, p, .eyebrow) {
  color: #fffaf1; -webkit-text-fill-color: currentColor;
}
`;
const json=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
export async function identity(request,env){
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
   if(['private-picker.js','private-picker.css','api/private-profiles'].some(key=>url.pathname===prefix+key))return await picker(request,env,identity);
   const privatePage=await bookingPrivate(request,env,identity);if(privatePage)return privatePage;
   const booking=await bookingScreen(request,env,identity);if(booking)return booking;
   if(url.pathname===prefix+'api/session'){
    const account=await identity(request,env);const status=account?200:401;await flowEvent(request,env,account?'session_ok':'session_required',status);return account?json(200,{fixture:true,privateAllowed:account.privateAllowed,auditVersion:'qa-attempt-v2'}):json(401,{error:'qa_session_required'});
   }
   if(url.pathname===prefix+'api/requests'||url.pathname===prefix+'api/audit'){const r=await createBookingTestApi({authorize:r=>identity(r,env),store:storage(env.QA_STORAGE)})(request);if(request.method==='GET')await flowEvent(request,env,'jobs_read',r.status);return r;}
   if(!['GET','HEAD'].includes(request.method))return json(405,{error:'method_not_allowed'});
   const presentation = {
    [prefix+'curated-booking-hero.js']: [curatedBookingHero, 'text/javascript; charset=utf-8'],
    [prefix+'curated-booking-hero.css']: [curatedBookingCss, 'text/css; charset=utf-8'],
   }[url.pathname];
   if (presentation) return new Response(request.method === 'HEAD' ? null : presentation[0], {
    headers:{'Content-Type':presentation[1], 'Cache-Control':'private, no-store'},
   });
   const brandKey = bookingBrandAsset(url.pathname);
   if (brandKey) {
    const logo = brandAssets[brandKey];
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(logo.split(',')[1]), ch => ch.charCodeAt(0));
    return new Response(bytes, {headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
   }
   if (url.pathname === prefix+'kenji-booking/private-booking-cover.webp') {
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(bookingImages['kenji-booking/private-booking-cover.webp']), ch => ch.charCodeAt(0));
    return new Response(bytes, {headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
   }
   const art = bookingArt.get(url.pathname);
   if (art && Object.hasOwn(reviewHeroAssets, art)) {
    const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(reviewHeroAssets[art]), ch => ch.charCodeAt(0));
    return new Response(bytes, {headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
   }
   if(!env.BOOKING_SKIN)return json(503,{error:'qa_skin_unavailable'});
   const target=new URL(request.url);target.hostname='my-mmd-next-lv-staging.malemodel-bkk.workers.dev';target.pathname=target.pathname.slice(prefix.length-1)||'/server-index.html';
   const r=await env.BOOKING_SKIN.fetch(new Request(target,request));
   if (request.method === 'GET' && url.pathname === prefix+'qa-booking.js' && r.ok) {
    const source = await r.text();
    const initialCheck = " try{const s=await api('session');if(s.auditVersion";
    const recheckStart = "if(checking||sending)return;checking=true;";
    const recheckEnd = "finally{checking=false;render();}";
    const initialRender = " render();\n})();";
    if (![initialCheck,recheckStart,recheckEnd,initialRender].every(marker => source.split(marker).length === 2)) {
     return new Response(source, r);
    }
    // Serialize startup with visibility rechecks. A successful recheck
    // must not replace an active form while its next button is being pressed.
    const script = source
     .replace(initialCheck, " checking=true;\n" + initialCheck)
     .replace(initialRender, " checking=false;\n" + initialRender)
     .replace(recheckStart, recheckStart + "const priorAccess=[verified,privateAllowed,accessBlocked];")
     .replace(recheckEnd, `finally{
       checking=false;
       if(world==='sigil' && sigilBookingViews.includes(current) &&
          verified && privateAllowed && !accessBlocked &&
          priorAccess[0]===verified && priorAccess[1]===privateAllowed &&
          priorAccess[2]===accessBlocked) statusPanel();
       else render();
     }`);
    return new Response(script,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'private, no-store'}});
   }
   if(request.method!=='GET'||url.pathname!==prefix+'server-index.html')return r;
   await flowEvent(request,env,'page_open',r.status);
   if(!r.ok || !r.headers.get('Content-Type')?.includes('text/html'))return r;
   const connectedSigil = url.searchParams.get('server') === '1' && url.searchParams.get('world') === 'sigil';
   const rewriter = new HTMLRewriter().on('head',{
    element(head){head.append('<link rel="stylesheet" href="/booking-test/curated-booking-hero.css"><script defer src="/booking-test/curated-booking-hero.js"></script>',{html:true});},
   });
   if (connectedSigil) {
    rewriter.on('head',{element(head){head.append('<link rel="stylesheet" href="/booking-test/private-picker.css"><script defer src="/booking-test/private-picker.js"></script>',{html:true});}});
    // The demo renders before LINE QA resolves. The QA runtime reveals #app
    // after it renders the verified form or the access screen.
    rewriter.on('#app', {element(app){
     app.setAttribute('style', 'display: none !important; visibility: hidden');
     app.setAttribute('hidden', '');
     app.setAttribute('inert', '');
     app.before('<p id="booking-auth-loading" role="status">กำลังตรวจสิทธิ์การจอง…</p>', {html:true});
     app.setAttribute('data-booking-auth-pending', '');
    }});
   }
   return rewriter.transform(r);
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
