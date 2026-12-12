import {hostedBindings,fixtureSet} from './hosted-bindings.mjs';
import {searchQA} from './catalog.mjs';
import {QA, RELEASE, STATIC, r5Contract, searchPath, isR5Path, validate, fail, laneFor} from './shared.mjs';
import content from './static.mjs';
import {readMemberAppSession} from './policy/member-app-api.js';
import {handleProfileMedia,handlePrivateTeaser} from './policy/private-teaser.js';
import {handlePrivatePreview} from './policy/private-preview.js';

const BOOK='/my-mmd/booking', PRIVATE='/my-mmd/sigil/booking';
const SAFE=/^[a-z0-9][a-z0-9_-]{0,79}$/;
const safeText=value=>typeof value==='string' && value.length<=80 && !/[<>"'&\x00-\x1f]/.test(value)?value:'';
const number=value=>Number.isFinite(value)&&value>0&&value<300?value:null;
function page(body, type='text/html'){
  return new Response(body,{headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'" }});
}
function renderBooking(lane,catalog,hosted,lang='th'){
  const rows=catalog.map(({display_name:name,model_key:key,height_cm:height,weight_kg:weight,body_type:body,skin_tone:skin})=>({name,key,height,weight,body,skin}));
  const data=encodeURIComponent(JSON.stringify(rows));
  return page(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
    <base href="/my-mmd/_vfinal/${RELEASE}/"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <title>MY MMD · Booking QA</title><link rel="stylesheet" href="skin.css"><link rel="stylesheet" href="skin-refresh.css">
    <link rel="stylesheet" href="skin-v1.css"><link rel="stylesheet" href="${STATIC}booking.css">
    <script defer src="thai-districts.js"></script><script defer src="asset-map.js"></script>
    <script defer src="app.js"></script><script defer src="${STATIC}booking.js"></script></head>
    <body data-lane="${lane}" data-qa="${hosted?'fixture':''}" data-catalog="${data}"><div id="app" hidden inert></div><div id="toast" role="status" hidden></div>
    <noscript>เปิด JavaScript เพื่อดูหน้าจองทดสอบ</noscript></body></html>`);
}

// This is an explicit QA catalog binding. No fallback to the live booking or payment services.
// The service has to verify the same host-only session and return its server-filtered results.
async function lookup(env,lane,cookie,key,who,session){
  const scope=lane==='sigil'?'private':'public';
  const list=await searchQA(env,mediaEnvironment(env,session),who,scope,cookie,key);
  if(!list)return null;
  if(key&&list.length!==1)return [];
  return list.filter(m=>typeof m.model_key==='string'&&SAFE.test(m.model_key)&&safeText(m.display_name)&&
    m.public_profile && /^rec[a-zA-Z0-9]{14}$/.test(m.model_id) &&
    list.filter(y=>y.model_key===m.model_key).length===1 && list.filter(y=>y.display_name===m.display_name).length===1
  ).slice(0,30).map(m=>{
    const p=m.public_profile;
    return {scope,has_private_media:m.has_private_media===true,model_key:m.model_key,model_id:m.model_id,display_name:m.display_name,access_folder:safeText(m.access_folder),
      height_cm:number(m.height_cm),weight_kg:number(m.weight_kg),body_type:safeText(m.body_type),skin_tone:safeText(m.skin_tone),
      public_profile:{folder_display_name:safeText(p.folder_display_name)||m.display_name,province:safeText(p.province),
        nationality:safeText(p.nationality),customer_lane:safeText(p.customer_lane),
        work_capabilities:['pn','vip'].filter(x=>Array.isArray(p.work_capabilities)&&p.work_capabilities.includes(x))}};
  });
}
function mediaEnvironment(env,session) {
  // Only dedicated synthetic bindings. No credentials, record data or production store inherited.
  if(!env.VFINAL_QA_CONSOLE?.fetch || !env.VFINAL_QA_MEDIA?.head || !env.VFINAL_QA_MEDIA?.get) return null;
  return {...session,
    R5_MATCH_MAIN:env.R5_PROFILE_MODE===r5Contract ? env.R5_PROFILE_QA?.matchesMain : null,
    AIRTABLE_BASE_ID:'qa_local_only',AIRTABLE_API_KEY:'fixture-only',
    AIRTABLE_HTTP:{fetch:async request=>{
      const u=new URL(request.url);
      if(u.origin!=='https://api.airtable.com'||!u.pathname.startsWith('/v0/qa_local_only/'))return fail(403);
      if(request.method!=='GET'&&!(request.method==='POST'&&u.pathname==='/v0/qa_local_only/tblcjjCW0pXvlhNQQ')&&(!['POST','PATCH'].includes(request.method)||
         !/^\/v0\/qa_local_only\/MMD — Private Flash Preview Grants(?:\/rec[a-z0-9]+)?$/i.test(decodeURIComponent(u.pathname))))return fail(403);
      const target=new URL(u.pathname+u.search,'https://model-console-qa.internal');
      return env.VFINAL_QA_CONSOLE.fetch(new Request(target,{method:request.method,headers:{'content-type':'application/json'},
        body:request.body,redirect:'error',duplex:'half'}));
    }},
    PROFILE_MEDIA_AUDIENCE_FIELD:env.R5_PROFILE_MODE===r5Contract ? env.PROFILE_MEDIA_AUDIENCE_FIELD : env.VFINAL_QA_AUDIENCE_FIELD,
    PROFILE_BOOKING_MEDIA_ENABLED:env.VFINAL_QA_DEPOSIT_MEDIA==='true'?'true':'false',
    MODEL_MEDIA_SLOT_COORDINATOR:env.VFINAL_QA_SLOT_COORDINATOR,PRIVATE_MODEL_MEDIA:env.VFINAL_QA_MEDIA, PRIVATE_PREVIEW_GATE:env.VFINAL_QA_PREVIEW_GATE
  };
}
export async function servePreview(request,env,readMembership){
  const invalid=validate(request,env);if(invalid)return invalid;
  const u=new URL(request.url),p=u.pathname;
  const cookies=(request.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith('__Host-mmd_liff_session='));
  if(cookies.length!==1)return fail(401);
  const session={LIFF_IDENTITY_KV:env.VFINAL_QA_SESSIONS,LIFF_SESSION_SECRET:env.VFINAL_QA_LINE_SESSION_SECRET};
  try{
    const who=await readMemberAppSession(request,session);
    if(!who?.memberExists||!who.memberId)return fail(401);
    const authority=env.VFINAL_QA_AUTHORITY;
    const lane=await laneFor(authority,who.lineUserId);
    if(!lane)return fail(403);
    const expectedWorkLane=lane==='sigil'?'private_model':'public_model';
    // Pin the verified session principal and world. Never accept a lane supplied by the browser.
    const subject=who.lineUserId, memberId=who.memberId;
    const checkActor=async actor=>{
      if(!actor?.memberExists || actor.memberId!==memberId || actor.lineUserId!==subject ||
        [actor.memberProfile?.membership_status,actor.memberProfile?.status,actor.memberProfile?.customer_360?.member?.membership_status]
        .some(value=>['blocked','revoked','pending_review','suspended','under_review'].includes(String(value||'').trim().toLowerCase().replace(/[ -]+/g,'_'))))return 403;
      if(lane==='curated')return 200;
      if(actor.readGraceOnly||typeof readMembership!=='function')return 403;
      const snapshot=await readMembership(new Request(QA+'/api/member/app/membership',{headers:{cookie:cookies[0]},redirect:'error'}));
      if(!snapshot.ok)return snapshot.status===401?401:503;
      const data=await snapshot.json();
      return data.ok===true && data.data?.authority==='canonical_member_account_v1' &&
        data.data.brand_audience==='sigil' && data.data.access==='granted' &&
        data.data.displayOnly!==true && ['active','grace'].includes(data.data.status) ? 200 : 403;
    };
    const initial=await checkActor(who);
    if(initial!==200)return fail(initial);
    // Read the current membership in the same session again after storage I/O.
    // A stale snapshot or an unavailable authority cannot authorize a response.
    const currentWorkLane=async()=>{
      try{
        const current=await readMemberAppSession(request,session);
        if(current?.readGraceOnly || current?.memberProfile?.membership_status!=='active' ||
          await laneFor(authority,current?.lineUserId)!==lane || await checkActor(current)!==200)return null;
        return expectedWorkLane;
      }catch{return null}
    };
    const revalidate=async()=>await currentWorkLane()===expectedWorkLane;
    const hosted=env.VFINAL_QA_FIXTURE_SET===fixtureSet;
    if(env.R5_PROFILE_MODE!=null || env.R5_PROFILE_QA!=null || env.PROFILE_MEDIA_AUDIENCE_FIELD!=null){
      const reader=env.R5_PROFILE_QA;
      // A partial or mixed configuration must never fall through to the sample catalog.
      if(env.R5_PROFILE_MODE!==r5Contract || reader?.contract!==r5Contract ||
         typeof reader.resolve!=='function'||typeof reader.matchesMain!=='function'||
         env.VFINAL_QA_FIXTURE_SET!=null || env.VFINAL_QA_AUDIENCE_FIELD!=null ||
         env.PROFILE_MEDIA_AUDIENCE_FIELD!=='profile_media_audience')return fail(503);
      if(who.readGraceOnly || who.memberProfile?.membership_status!=='active')return fail(403);
      // The preview never delegates a denied media read to legacy preview endpoints.
      if(p.startsWith('/api/')&&!p.endsWith('/model-profile'))return fail(404);
      const html=p===STATIC+'model-profile.html';
      if(isR5Path(p,env)||html||p===BOOK||p===PRIVATE||p.endsWith('/model-profile')){
        if((p===BOOK&&lane!=='curated')||(p===PRIVATE&&lane!=='sigil'))return fail(403);
        const items=await lookup(env,lane,cookies[0],html||p.endsWith('/model-profile')?u.searchParams.get('model'):null,who,session);
        if(items===null)return fail(503);
        // Only this request can commit its prepared clip, after the last async check.
        let pendingClip;
        const deferClip=(response,consume)=>{pendingClip={response,consume};};
        const result=await reader.resolve(request,lane,who,items,revalidate,deferClip);
        if(result instanceof Response && !result.ok){
          await pendingClip?.response.body?.cancel();
          return result;
        }
        if(!await revalidate()){
          if(result instanceof Response)await result.body?.cancel();
          return fail(403);
        }
        if(pendingClip && (pendingClip.response!==result || !pendingClip.consume())){
          await pendingClip.response.body?.cancel();
          return fail(404);
        }
        if(result instanceof Response)return result;
        if(!Array.isArray(result)||result.length!==1)return fail(404);
        if(p===searchPath){
          const q=(u.searchParams.get('q')||'').trim().toLowerCase();
          return Response.json({ok:true,items:result.filter(m=>m.display_name.toLowerCase().includes(q))},
            {headers:{'cache-control':'private, no-store',vary:'Cookie'}});
        }
        if(p===BOOK||p===PRIVATE)return renderBooking(lane,result,false,u.searchParams.get('lang')||'th');
        return Response.json({ok:true,items:result,asset_policy:'approved_media_registry_v1'},
          {headers:{'cache-control':'private, no-store',vary:'Cookie'}});
      }
    }
    if(hosted)env=await hostedBindings(env,who,lane);
    if(p===BOOK||p===PRIVATE||p.endsWith('/model-profile')){
      if((p===BOOK&&lane!=='curated')||(p===PRIVATE&&lane!=='sigil'))return fail(403);
      if(who.readGraceOnly)return fail(403);
      const items=await lookup(env,lane,cookies[0],u.searchParams.get('model'),who,session);
      if(items===null)return fail(503);
      if(items.length===0)return fail(404);
      if(p===BOOK||p===PRIVATE) return renderBooking(lane,items,hosted);
      return Response.json({ok:true,asset_policy:'approved_media_registry_v1',items},{headers:{'cache-control':'private, no-store',vary:'Cookie'}});
    }
    if(p.startsWith(STATIC)){
      const file=p.slice(STATIC.length);
      if(!Object.hasOwn(content,file))return fail(404);
      if(file.endsWith('.html')){
        const text=new TextEncoder();
        const k=await crypto.subtle.importKey('raw',text.encode(session.LIFF_SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
        const digest=await crypto.subtle.sign('HMAC',k,text.encode('qa-prefs:'+cookies[0]));
        const partition=Array.from(new Uint8Array(digest).slice(0,16),n=>n.toString(16).padStart(2,'0')).join('');
        const html=hosted?content[file].replace('<main class="shell">','<main class="shell"><p role="note">QA · ข้อมูลและมัดจำจำลอง</p>'):content[file];
        return page(html.replace('<html ','<html data-partition="'+partition+'" '));
      }
      return page(content[file],file.endsWith('.html')?'text/html':file.endsWith('.js')?'text/javascript':'text/css');
    }
    if(who.readGraceOnly) return fail(403);
    const media=mediaEnvironment(env,session);
    if(!media)return fail(503);
    const allowedModel=async id=>{
      if(!/^rec[a-zA-Z0-9]{14}$/.test(id||''))return fail(400);
      const found=await searchQA(env,media,who,lane==='sigil'?'private':'public',cookies[0],null,id);
      return !found?fail(503):found.length===1?null:fail(404);
    };
    media.PROFILE_CURRENT_WORK_LANE=currentWorkLane;
    media.PROFILE_MODEL_ALLOWED=async id=>(await allowedModel(id))===null;
    if(p.endsWith('/profile-media')||p.endsWith('/availability')&&u.searchParams.has('model_id')){
      const deny=await allowedModel(u.searchParams.get('model_id'));
      if(deny)return deny;
    }
    if(p.endsWith('/profile-media'))return await handleProfileMedia(request,media);
    if(p.includes('/private-teaser/')){
      if(request.method==='POST'){
        if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return fail(415);
        const data=await request.clone().json().catch(()=>null);
        if(data?.purpose!=='profile_booking_deposit'||!data.booking||!data.model_id)return fail(403);
        const deny=await allowedModel(data.model_id);if(deny)return deny;
      }
      return await handlePrivateTeaser(request,media);
    }
    return await handlePrivatePreview(request,media);
  }catch{return fail(503)}
}
