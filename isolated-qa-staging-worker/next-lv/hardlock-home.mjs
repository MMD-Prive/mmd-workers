import {homeView} from './home-grants.mjs';
import {discoveryNextVer} from './discovery-next-ver.mjs';
import {personalMainAccess} from './personal-main-access-qa.mjs';
import {curatedFestiveNow,sigilFestiveNow,digests,localFiles,reviewHeroAssets,memberCardAssets} from './next-lv-assets.mjs';
import {bookingImages} from './kenji-booking-art.mjs';
import {localizedHome, localizeAd} from './locale-home-qa.mjs';
import {verifiedPrivateHome} from "./private-verified-home.mjs";
import {discoveryHome,curatedPublishedHome} from './discovery-home.mjs';
import {bookingReturn} from './booking-flow.mjs';
import {stageAccess} from './staging-access.mjs';import {connectLatestQaLinks} from "./latest-qa-links.mjs";
import {pr23Page} from "./pr23-pages.mjs";
import {readPointsSummary} from "./points.mjs";
import {fixture} from './cases.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {curatedHome} from "./curated-03e3931b.mjs";
import {privateHome,ad} from './hardlock-art.mjs';

const root='/qa/my-mmd-home';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','Content-Type':'text/html; charset=utf-8'};
const page=(body,status=200)=>new Response(body,{status,headers});
const esc=value=>String(value).replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');

const skinOrigin='https://my-mmd-skin-qa-20261117.malemodel-bkk.workers.dev';
function assetFailure(reason, upstreamStatus) {
 const diagnosticHeaders={'Cache-Control':'private, no-store','X-MMD-QA-Asset-Error':reason};
 if (upstreamStatus !== undefined) diagnosticHeaders['X-MMD-QA-Asset-Upstream-Status']=String(upstreamStatus);
 return new Response(null,{status:502,headers:diagnosticHeaders});
}

async function nextAsset(path, method, skinService) {
 const key=path.slice('/my-mmd-next-lv/'.length);
 const reviewHero = key.startsWith('hero-review/') ? key.slice(12) : '';
 if (Object.hasOwn(reviewHeroAssets, reviewHero)) {
   const bytes = method === 'HEAD' ? null : Uint8Array.from(atob(reviewHeroAssets[reviewHero]), byte => byte.charCodeAt(0));
   return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
 }

 const memberCard = key.startsWith('member-card/') ? key.slice(12) : '';
 if (Object.hasOwn(memberCardAssets, memberCard)) {
   const bytes = method === 'HEAD' ? null : Uint8Array.from(atob(memberCardAssets[memberCard]), byte => byte.charCodeAt(0));
   return new Response(bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
 }

 if (Object.hasOwn(bookingImages,key)) {
   const bytes=Uint8Array.from(atob(bookingImages[key]),c=>c.charCodeAt(0));
   return new Response(method==='HEAD'?null:bytes,{headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
 }
 if (Object.hasOwn(localFiles,key)) {
   const type=key.endsWith('.js')?'text/javascript':key.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8';
   return new Response(method==='HEAD'?null:localFiles[key],{headers:{'Content-Type':type,'Cache-Control':'no-cache'}});
 }
 if (!Object.hasOwn(digests,key)) return new Response(null,{status:404});
 if (!skinService) return assetFailure('missing-skin-binding');
 let asset;
 try {
   asset=await skinService.fetch(new Request(skinOrigin+path,{redirect:'manual',signal:AbortSignal.timeout(10000)}));
 } catch {
   return assetFailure('fetch-error');
 }
 if (!asset.ok) return assetFailure('upstream-status', asset.status);
 let bytes;
 try {
   bytes=await asset.arrayBuffer();
 } catch {
   return assetFailure('body-read-error');
 }
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if (hash!==digests[key]) return assetFailure('hash-mismatch');
 return new Response(method==='HEAD'?null:bytes,{headers:{'Content-Type':asset.headers.get('Content-Type')||'application/octet-stream','Cache-Control':'private, max-age=0, must-revalidate'}});
}

async function nextLvPoints(request,env,ctx,base) {
 if (request.method !== 'GET') return Response.json({error:'method_not_allowed'},{status:405,headers:{'Cache-Control':'private, no-store','Allow':'GET'}});
 const options={headers:{'Cache-Control':'private, no-store'}};
 try {
   // Use the existing session-scoped QA wallet reader and its verified balance.
   const wallet=new Request(origin+'/qa/kenji-cta/active/api/api/member/app/dashboard',{
     headers:{cookie:request.headers.get('cookie')||''},
   });
   const response=await base.fetch(wallet,env,ctx);
   if (response.status===401 || response.status===403) {
     return Response.json({error:'qa_identity_required'},{...options,status:response.status});
   }
   if (response.ok) {
     const {points}=await response.json();
     if (points?.state==='empty' && points.confirmedBalance===null) {
       return Response.json({resolution:'resolved',summary:{confirmedBalance:null}},options);
     }
     if (points?.state==='recorded' && Number.isSafeInteger(points.confirmedBalance)) {
       return Response.json({resolution:'resolved',summary:{confirmedBalance:points.confirmedBalance}},options);
     }
   }
 } catch {}
 return Response.json({error:'qa_points_unavailable'},{...options,status:503});
}

export async function skin(request,env,ctx,base){
 const url=new URL(request.url);
 if (url.origin === origin && url.pathname.startsWith('/my-mmd/_vfinal/')) {
   const release = env.MY_MMD_VFINAL_STAGING_RELEASE;
   if (env.QA_ENABLED !== 'true' || !/^[a-f0-9]{64}$/.test(release || '') || !env.MY_MMD_VFINAL_STAGING_ORIGIN?.fetch)
     return page('V Final staging release unavailable',404);
   const mount = '/my-mmd/_vfinal/' + release + '/';
   if (!['GET','HEAD'].includes(request.method) || !url.pathname.startsWith(mount) || url.search)
     return page('V Final staging release unavailable',404);
   const key = url.pathname.slice(mount.length);
   if (!/^(?!.*\.\.)(?!\/)[A-Za-z0-9_./-]*$/.test(key)) return page('V Final staging file unavailable',404);
   try {
     if (key === 'curated-now.webp' || key === 'sigil-now.webp') {
       const festiveNow = key === 'curated-now.webp' ? curatedFestiveNow : sigilFestiveNow;
       return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(festiveNow), c => c.charCodeAt(0)),
         {headers:{'Content-Type':'image/webp','Cache-Control':'private, no-store'}});
     }
     let asset = await env.MY_MMD_VFINAL_STAGING_ORIGIN.fetch(new Request('https://my-mmd-vfinal-origin.internal/' + key, {
       method: request.method, redirect:'manual', signal:AbortSignal.timeout(10000),
     }));
     if (!asset.ok || asset.headers.get('x-mmd-next-lv-release') !== release)
       return page('V Final staging release mismatch',503);
     if (['next-lv.js','sigil-lv15-hero.js'].includes(key) && request.method === 'GET') {
       const source = (await asset.text())
         .replaceAll('สี่หนุ่ม · MMD NOW','สามหนุ่มกับของขวัญคริสต์มาส · MMD NOW')
         .replaceAll('Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL','Kenji ในเสื้อคลุมสีแดง · SĪGIL NOW');
       const h = new Headers(asset.headers);
       for (const k of ['content-length','content-encoding','etag']) h.delete(k);
       asset = new Response(key==='next-lv.js' ? source + '\n' + restoreHome : source,{headers:h});
     }
     if (key === 'vfinal-production.css' && request.method === 'GET') {
       const css = await asset.text();
       const h = new Headers(asset.headers);
       for (const k of ['content-length','content-encoding','etag']) h.delete(k);
       asset = new Response(css + compactHomeCss, {headers:h});
     }
     if(key==='next-runtime.js' && request.method==='GET' && env.MY_MMD_QA_MEMBER_SESSION==='true'){
       const source=curatedRuntime(await asset.text());
       const h=new Headers(asset.headers);
       for(const k of ['content-length','content-encoding','etag'])h.delete(k);
       let view=source;
       try{view=homeView(source)}catch{console.warn('QA_HOME_GRANTS_INCOMPATIBLE')}
       asset=new Response(view,{headers:h});
     }
     const headers = new Headers(asset.headers);
     headers.set('cache-control','private, no-store');
     headers.delete('set-cookie');
     return new Response(asset.body,{status:asset.status,headers});
   } catch { return page('V Final staging origin unavailable',503); }
 }
 if (url.origin === origin && url.pathname === '/qa/next-lv/membership') {
   const fail = status => Response.json({error:'membership_unavailable'}, {status, headers:{'Cache-Control':'private, no-store'}});
   if (env.QA_ENABLED !== 'true') return fail(404);
   if (request.method !== 'GET') return fail(405);
   if (url.search) return fail(400);
   try {
     const access = await stageAccess(request, env);
     if (access.status !== 200) return fail(access.status);
     if (!access.privateMember) return fail(403);
     const account = await verifiedHomeAccount(request, env);
     if (!account?.subject) return fail(401);
     const secret = env.QA_HOME_MEMBERSHIP_SECRET;
     if (!env.QA_MEMBER_PAGES?.fetch || typeof secret !== 'string' || secret.length < 32) return fail(503);
     const result = await env.QA_MEMBER_PAGES.fetch(new Request('https://member-pages-line-qa.internal/home/membership', {
       method:'POST', redirect:'manual', signal:AbortSignal.timeout(7000),
       headers:{'Content-Type':'application/json','x-mmd-qa-home-membership-secret':secret},
       body:JSON.stringify({lineSubject:account.subject}),
     }));
     if (!result.ok) return fail(result.status === 403 ? 403 : 503);
     return Response.json(await result.json(), {headers:{'Cache-Control':'private, no-store','Vary':'Cookie'}});
   } catch { return fail(503); }
 }
 if (url.pathname === '/qa/personal-main/access') return personalMainAccess(request, env, verifiedHomeAccount);
 const verifiedEntry=['/my-mmd/','/my-mmd/entry','/my-mmd/home'].includes(url.pathname);const prefix=root+'/pr23/';
 const preview=url.pathname.startsWith(prefix)?url.pathname.slice(prefix.length):'';
 if (url.origin === origin && env.QA_ENABLED === 'true' && url.pathname.startsWith('/my-mmd-next-lv/')) {
   if (request.method !== 'GET' && request.method !== 'HEAD') return page('Method not allowed',405);
   return nextAsset(url.pathname, request.method, env.NEXT_LV_SKIN_QA);
 }
 if (url.origin === origin && env.QA_ENABLED === 'true' && url.pathname === '/api/member/app/points') {
   return nextLvPoints(request,env,ctx,base);
 }
 if (url.origin === origin && env.QA_ENABLED === 'true' && url.pathname === '/qa/next-lv/home-access') {
   if (request.method !== 'GET') return page('Method not allowed',405);
   const access = await stageAccess(request, env);
   return Response.json(access.status === 200 ? {audience: access.privateMember ? 'sigil' : 'public'} : {error:'home_access_unavailable'},
     {status:access.status, headers:{'Cache-Control':'private, no-store'}});
 }
 if(url.origin!==origin || (!verifiedEntry && !preview && ![root,root+'/home'].includes(url.pathname)))return null;
 if(env.QA_ENABLED!=='true')return page('QA disabled',404);
 if(request.method!=='GET')return page('Method not allowed',405);
 const read=path=>base.fetch(new Request(origin+path,{headers:{cookie:request.headers.get('cookie')||''}}),env,ctx);
 try {
  let privateMember,label;
  if(verifiedEntry) {
   const access=await stageAccess(request,env);
   if(access.status===401){
    const target=bookingReturn(url.pathname+url.search)||'/my-mmd/';
    return Response.redirect(origin+'/member/liff?next='+encodeURIComponent(target),303);
   }
   if(url.pathname==='/my-mmd/entry' && access.status!==200){
    return page('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main><h1>กำลังตรวจสอบสมาชิก</h1><p>ยืนยัน LINE แล้ว แต่ยังยืนยันสิทธิ์สมาชิกสำหรับเปิด MY MMD ไม่ได้</p><a href="/my-mmd/entry">ตรวจสอบอีกครั้ง</a></main></html>',access.status);
   }
   if(access.status!==200)return page(({session:'ยังอ่านเซสชันไม่ได้','account-link':'ยังยืนยันการผูกบัญชีไม่ได้','member-denied':'พบสมาชิก แต่ยังไม่มีสิทธิ์ที่ใช้งานได้','member-read':'บริการอ่านระเบียนสมาชิกยังไม่พร้อม','member-response':'ยังอ่านผลการค้นหาสมาชิกไม่ได้','owner-absent':'ยืนยัน LINE แล้ว ไม่พบรหัสบัญชีนี้ใน Members และ Clients ของ Owner','client-only':'พบ LINE ใน Clients ของ Owner แต่ยังไม่พบใน Members','client-ambiguous':'ไม่พบใน Members และยังจับคู่ Clients ไม่ได้อย่างเจาะจง','no-unique-member':'ผูก LINE แล้ว แต่ยังไม่พบระเบียนสมาชิกที่ตรงเพียงหนึ่งรายการ','entitlements-missing':'พบระเบียนสมาชิกแล้ว แต่ยังไม่มีผลยืนยันสิทธิ์ Curated หรือ Private'})[access.step]||'ยังยืนยันสิทธิ์สมาชิกไม่ได้',access.status);
   privateMember=access.privateMember;label=access.label;
   if(url.pathname==='/my-mmd/entry')return page(localizeAd(ad.replace("location.replace('/qa/my-mmd-home/home')","location.replace('/my-mmd/home')"),privateMember));
   if(url.pathname==='/my-mmd/' && !privateMember)return page(localizeAd(ad.replace("location.replace('/qa/my-mmd-home/home')","location.replace('/my-mmd/home')"),false));
   if(url.pathname==='/my-mmd/')return page(ad.replace("location.replace('/qa/my-mmd-home/home')",(url.searchParams.get("sample")==="undated"?"location.replace('/my-mmd/home?sample=undated')":"location.replace('/my-mmd/home')")));
  } else {
  const member=await read('/qa/member');
  if(member.status===401)return Response.redirect(origin+'/member/liff?next='+encodeURIComponent(root),303);
  if(!member.ok)return page('อ่านสถานะสมาชิกไม่ได้',503);
  const proof=await member.json();
  if(proof.fixture!==true||proof.member!=='MMD-STAGING-CURRENT-01')return page('ยืนยันสมาชิกไม่ได้',403);
  const account=await verifiedHomeAccount(request,env);
  if(!account?.subject)return page('ยังไม่ได้ผูกบัญชี LINE QA',403);
  if(url.pathname===root)return page(ad);
  // The QA membership resolver accepts only its configured test identity.
  const resolution=await base.fetch(new Request('https://line-status-qa.internal/resolve',{method:'POST',body:JSON.stringify({line_user_id:account.subject})}),env,ctx);
  if(!resolution.ok)return page('ยังอ่านสิทธิ์ของบัญชีนี้ไม่ได้',resolution.status===403?403:503);
  const record=fixture((await resolution.json()).scenario);
  if(!record)return page('อ่านสถานะสมาชิกไม่ได้',503);
  privateMember=record.membership?.level==='private_standard' && record.membership.lifecycle==='active';
  label=privateMember?'Standard · สมาชิกปัจจุบัน':record.membership?.lifecycle==='expired'?'Standard · หมดอายุ':record.customer_status==='prospect'?'ผู้สนใจสมัครสมาชิก':null;
  }
  if(preview){
   if ((preview==='about-sigil'||preview==='sigil-lift') && !privateMember)return page('ต้องใช้สิทธิ์ Private QA',403);
   const story=pr23Page(preview);
   return story?page(story):page('ไม่พบหน้า QA',404);
  }
  if(!label)return page('ยังระบุสถานะสมาชิกไม่ได้',503);

  const discovery = verifiedEntry && (url.searchParams.get('view')==='discovery' ||
    url.searchParams.get('action')==='kenji' || url.searchParams.has('model') || url.searchParams.get('sample')==='undated');
  if (verifiedEntry && !discovery) {
   const asset = await nextAsset('/my-mmd-next-lv/index.live.html','GET');
   if (asset.status !== 200 || !asset.headers.get('content-type')?.includes('text/html')) return page('Next LV staging assets unavailable',503);
   return page(await asset.text());
  }
  const summary=await readPointsSummary(read);
  if(discovery){
   let scope;
   if (!privateMember && url.searchParams.get('view')==='discovery') {
     const owner=await verifiedHomeAccount(request,env).catch(()=>null);
     if (owner?.subject) {
       const bytes=new TextEncoder().encode('curated-saved-v1:'+owner.subject);
       scope=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
     }
   }
   const discoveryPage=body=>{
    const linked=body
     .replaceAll('href="/my-mmd/home#','href="/my-mmd/home?view=discovery#')
     .replace(/(<details\b[^>]*\bdata-fold="work"[^>]*>)([\s\S]*?)(<\/div>\s*<\/details>)/,
       (section,heading,content,close)=>content.includes('/qa/kenji-cta/resume/member/payments')?section:
         heading+content+'<a class="row" href="'+url.origin+'/qa/kenji-cta/resume/member/payments">Payment Center</a>'+close);
    const content=url.searchParams.get('view')==='discovery' ? discoveryNextVer(linked,url,privateMember,env.MY_MMD_VFINAL_STAGING_RELEASE) : linked;
    return page(!privateMember && url.searchParams.get("view")==="discovery" ? enhanceDiscovery(content,scope) : content);
   };
   const render=(body,status)=>status?page(body,status):discoveryPage(body);
   const renderPrivate=(body,status)=>render(
     url.searchParams.get('view')==='discovery'
       ? body.replace('<title>MY MMD · Private Preview</title>','<title>SĪGIL PRIVATE</title>')
       : body,
     status);
   return privateMember ? discoveryHome(url,true,esc(summary),renderPrivate) :
     curatedPublishedHome(url,env.QA_STORAGE,esc(summary),render);
  }
  const language=!verifiedEntry && url.searchParams.get('lang')==='en'?'en':'th';
  const home=privateMember
    ? (verifiedEntry ? verifiedPrivateHome : privateHome).replace('<li>เรื่องราว</li>', '<li><a href="'+prefix+'about-sigil" style="display:block;color:inherit;text-decoration:inherit">About SĪGIL</a></li>')
    : curatedHome(language).replace(
        /<button([^>]*\bdata-go="about"[^>]*)>([\s\S]*?)<\/button>/g,
        '<a href="'+prefix+'about-curated" style="text-decoration:none;color:inherit"$1>$2</a>');
  const paymentCenter = '/qa/kenji-cta/resume/member/payments';
  const withNavigation = !verifiedEntry ? home : privateMember
    ? home.replace('<li>ค้นหาและจอง</li>','<li><a href="/my-mmd/home?view=discovery" style="display:block;color:inherit;text-decoration:inherit">ค้นหาและจอง</a></li>')
      .replace('<li>Points & Wallet</li>', '<li>Points & Wallet</li><li><a style="color:inherit" href="'+paymentCenter+'">Payment Center</a></li>')
    : home.replace('</html>', `<script>for(const button of document.querySelectorAll('button[data-go="booking"]'))button.addEventListener("click",()=>location.assign("/my-mmd/home?view=discovery"));</script></html>`)
      .replace(/(<details[^>]*data-fold="work"[^>]*>[\s\S]*?)(<\/div><\/details>)/,
        '$1<a class="row" style="color:inherit;text-decoration:none" href="'+paymentCenter+'">Payment Center</a>$2');
  const lockedPage=async()=>{
    const result=connectLatestQaLinks(withNavigation,{origin:url.origin,audience:privateMember?'private':'public',language});
    const body=verifiedEntry?await localizedHome(result,privateMember,env.QA_STORAGE):result;
    return page(body.replace('%%MEMBER%%',esc(label)).replace('%%POINTS%%',esc(summary)));
  };
  if(verifiedEntry && !privateMember && url.searchParams.get('after')==='ad')
   return curatedPublishedHome(url,env.QA_STORAGE,esc(summary),page,lockedPage);
  return lockedPage();
 } catch {return page('อ่านข้อมูล QA ไม่สำเร็จ',503);}
}

// The Home reader already validated the Curated owner, receipt, tier and dates.
// Only reuse that projection. Other sessions keep their original provider.
export function curatedRuntime(source) {
  const anchor = "load('profile', () => B.provider.getProfile());";
  if (source.split(anchor).length !== 2) return source;
  return source.replace(anchor, () => `
    if (rt.session === 'ok' && rt.brand === 'curated' && !rt.qaReadError && rt.qaHome?.length === 1) {
      const member = rt.qaHome[0];
      if (member?.qaSummary && member.label && member.date) {
        return head('YOUR ACCOUNT','โปรไฟล์ของคุณ','ข้อมูลที่ระบบยืนยันแล้ว')
          + '<div class="profile-head"><div class="avatar">'+icon('user')+'</div><div><h1>สมาชิก Curated</h1><p>ยืนยันผ่าน LINE แล้ว</p></div></div>'
          + '<div class="quiet-meta"><span>สมาชิก</span><strong>'+esc(member.label)+'</strong></div>'
          + '<div class="quiet-meta"><span>วันหมดอายุ</span><strong>'+esc(member.date)+'</strong></div>'
          + btn('กลับเมนู','menu',true);
      }
    }
    ` + anchor);
}

// Publication previews are independent of the viewer-filtered Flush registry.
export function flushOnly(html) {
  return html.replace(/<div class="models">(?:<a class="model-card"[\s\S]*?<\/a>)+<\/div>/g,'')
    .replace(/<section class="subview" data-page="profile-[^"]+">[\s\S]*?<\/section>/g,'');
}

function swipeGallery() {
  const dialog = document.querySelector('[data-curated-flush-dialog]');
  if (!dialog) return;
  const img = dialog.querySelector('img'), msg = dialog.querySelector('[role=status]');
  const close = dialog.querySelector('button');
  let current, slides, index, start, blobUrl, opener;
  function clear() {
    current?.abort();
    current = start = null;
    img.onload = img.onerror = null;
    img.removeAttribute('src');
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
  }
  function dismiss() {
    clear();
    dialog.close();
    opener?.focus({preventScroll:true});
    window.removeEventListener('popstate',dismiss);
  }
  function back() {
    if (!dialog.open || close.disabled) return;
    close.disabled = true;
    clear();
    history.back();
  }
  async function show(next) {
    if (!slides[next] || close.disabled) return;
    clear();
    index = next;
    const id = slides[index].dataset.curatedFlushPhoto;
    const controller = current = new AbortController();
    msg.textContent = msg.dataset.loading;
    try {
      const url = new URL('/my-mmd/home?view=discovery',location.origin);
      url.searchParams.set('new_model_photo',id);
      const r = await fetch(url,{signal:controller.signal,credentials:'same-origin',cache:'no-store',redirect:'error'});
      if (!r.ok || !['image/jpeg','image/webp','image/png'].includes(r.headers.get('content-type'))) throw Error();
      const blob = await r.blob();
      if (current !== controller || !dialog.open) return;
      img.src = blobUrl = URL.createObjectURL(blob);
      await img.decode();
      if (current !== controller || !dialog.open) return;
      msg.textContent = '';
      for (const tile of document.querySelectorAll('[data-curated-flush-photo]')) {
        if (tile.dataset.curatedFlushPhoto === id) tile.classList.add('is-viewed');
      }
    } catch {
      if (current === controller) { clear(); msg.textContent = msg.dataset.unavailable; }
    }
  }
  close.onclick = back;
  dialog.oncancel = e=>{e.preventDefault();back()};
  dialog.style.touchAction = 'none';
  img.draggable = false;
  dialog.onpointerdown = e=>{
    if (!e.isPrimary || e.target===close) return;
    start = e;
    dialog.setPointerCapture(e.pointerId);
  };
  dialog.onpointercancel = ()=>{start=null};
  dialog.onpointerup = e=>{
    if (!start || start.pointerId!==e.pointerId) return;
    const dx=e.clientX-start.clientX, dy=e.clientY-start.clientY;
    start=null;
    if (Math.abs(dx)>36 && Math.abs(dx)>Math.abs(dy)) show(index+(dx<0?1:-1));
  };
  dialog.onkeydown = e=>{
    if (e.key==='ArrowLeft' || e.key==='ArrowRight') show(index+(e.key==='ArrowRight'?1:-1));
  };
  window.addEventListener('pagehide',()=>{if(dialog.open)dismiss()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && dialog.open)back()});
  for (const button of document.querySelectorAll('[data-curated-flush-photo]')) {
    button.onclick = ()=>{
      if (dialog.open) return;
      opener = button;
      slides = [...button.closest(".curated-flush-grid").querySelectorAll('[data-curated-flush-photo]')];
      history.pushState({curatedFlushPhoto:true},'');
      window.addEventListener('popstate',dismiss,{once:true});
      close.disabled=false;
      dialog.showModal();
      show(slides.indexOf(button));
    };
  }
}

function savedCurated(scope) {
  const lang = document.documentElement.lang.split('-')[0];
  const words = ({en:['Favorites','Cart','Remove','Empty'],zh:['收藏','购物车','移除','暂无']})[lang]
    || ['รายการโปรด','ตะกร้า','นำออก','ยังไม่มีรายการ'];
  const entries = new Map(), refresh = [];
  function control(parent,action) {
    const b=document.createElement('button');
    b.type='button'; b.onclick=action; parent.append(b);
    return b;
  }
  function load(key) {
    try {
      const ids=JSON.parse(sessionStorage.getItem(scope+key));
      return new Set(Array.isArray(ids)?ids.filter(id=>entries.has(id)):[]);
    } catch { return new Set(); }
  }
  const hosts=[];
  const profile=document.createElement('dialog');
  profile.className='cur-profile';
  document.body.append(profile);
  let pending;
  profile.onclose=()=>{pending?.abort();profile.replaceChildren()};
  profile.setAttribute('aria-label',({en:'Profile',zh:'资料'})[lang]||'โปรไฟล์');
  async function inspect(tile,id) {
    if(profile.open)return;
    const controller=pending=new AbortController();
    const message=document.createElement('p');
    message.setAttribute('role','status');
    message.textContent='…';
    control(profile,()=>profile.close()).textContent='×';
    profile.append(message);
    profile.showModal();
    try {
      const url=new URL('/my-mmd/home?view=discovery',location.origin);
      url.searchParams.set('new_model_photo',tile.dataset.curatedFlushPhoto);
      const response=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      if(!response.ok || !['image/jpeg','image/png','image/webp'].includes(response.headers.get('content-type')))throw Error();
      await response.body?.cancel();
      if(!profile.open || pending!==controller)return;
      const title=document.createElement('h2');
      title.textContent=entries.get(id).name;
      message.replaceWith(title);
      const open=control(profile,()=>{profile.close();tile.click()});
      open.textContent=({en:'Full screen',zh:'全屏查看'})[lang]||'ดูรูปเต็มจอ';
      const actions=document.createElement('div');
      actions.className='cur-actions';
      profile.append(actions);
      const originals=tile.parentElement.querySelectorAll('.cur-actions button');
      originals.forEach(original=>{
        const b=original.cloneNode(true);
        b.onclick=()=>{
          original.click();
          b.textContent=original.textContent;
          for(const attr of ['aria-pressed','aria-label']) b.setAttribute(attr,original.getAttribute(attr));
        };
        actions.append(b);
      });
    } catch {
      if(profile.open && pending===controller)message.textContent=({en:'Profile unavailable',zh:'无法打开资料'})[lang]||'เปิดโปรไฟล์ไม่ได้';
    }
  }
  window.addEventListener('pagehide',()=>profile.close());
  for (const tile of document.querySelectorAll('.curated-flush-grid > [data-curated-flush-photo]')) {
    const id='photo:'+tile.dataset.curatedFlushPhoto;
    const grid=tile.parentElement;
    const item={name:tile.textContent,open:()=>inspect(tile,id)};
    if (!entries.has(id)) entries.set(id,item);
    hosts.push({tile,id,grid,item});
  }
  for (const detail of document.querySelectorAll('section[data-page^="profile-"]')) {
    const slug=detail.dataset.page.slice(8);
    const card=[...document.querySelectorAll('a.model-card[href]')].find(a=>new URL(a.href).searchParams.get('model')===slug);
    const title=detail.querySelector('h1');
    if (!card || !title) continue;
    const id='model:'+slug;
    entries.set(id,{name:title.textContent,open:()=>card.click()});
    hosts.push({tile:detail,id});
  }
  const sets=[load('fav'),load('cart')];
  function toggle(k,id) {
    const set=sets[k];
    if (set.has(id)) set.delete(id); else set.add(id);
    try { sessionStorage.setItem(scope+(k?'cart':'fav'),JSON.stringify([...set])); } catch {}
    refresh.forEach(fn=>fn());
  }
  for (const {tile,id,grid} of hosts) {
    const actions=document.createElement('div');
    actions.className='cur-actions';
    if (grid) {
      const wrap=document.createElement('div');
      wrap.className='cur-tile';
      tile.before(wrap); wrap.append(tile);
      const info=control(wrap,()=>inspect(tile,id));
      info.className='cur-info';
      info.textContent=({en:'Profile',zh:'资料'})[lang]||'โปรไฟล์';
      wrap.append(actions);
    } else tile.append(actions);
    sets.forEach((set,k)=>{
      const b=control(actions,()=>toggle(k,id));
      refresh.push(()=>{
        const on=set.has(id);
        b.textContent=k?(on?'✓ '+words[1]:'Add to cart'):(on?'♥ Fav':'♡ Fav');
        b.setAttribute('aria-pressed',String(on));
        b.setAttribute('aria-label',b.textContent+' '+entries.get(id).name);
      });
    });
  }
  for (const page of document.querySelectorAll('.discovery,[data-page="newest"],[data-page^="profile-"]')) {
    const target=page.querySelector('.curated-flush-grid,.models,.cur-actions');
    if (!target) continue;
    const shelf=document.createElement('div');
    shelf.className='cur-shelf';
    const rows=document.createElement('div');
    let active=-1;
    const tabs=sets.map((set,k)=>control(shelf,()=>{active=active===k?-1:k;paint()}));
    function paint() {
      tabs.forEach((b,k)=>{
        b.textContent=words[k]+' · '+sets[k].size;
        b.setAttribute('aria-pressed',String(active===k));
      });
      rows.replaceChildren();
      if (active<0) return;
      if (!sets[active].size) rows.textContent=words[3];
      for (const id of sets[active]) {
        const item=entries.get(id), row=document.createElement('div');
        const local=hosts.find(h=>h.id===id && h.grid && page.contains(h.tile));
        control(row,local?.item.open||item.open).textContent=item.name+' ↗';
        control(row,()=>toggle(active,id)).textContent=words[2];
        rows.append(row);
      }
    }
    target.before(shelf,rows);
    refresh.push(paint);
  }
  refresh.forEach(fn=>fn());
}

export function enhanceDiscovery(html,scope) {
  const viewer=/<script>\(function curatedFlushGalleryScript\(\)[\s\S]*?<\/script>/;
  html=html.replace(viewer,()=>'<script>('+swipeGallery.toString()+')();</script>');
  if (!/^[a-f0-9]{64}$/.test(scope || '')) return html;
  const css=`<style>
    body:has(.cur-tile){padding-bottom:calc(92px + env(safe-area-inset-bottom))}
    .cur-tile{min-width:0}.cur-tile>button{width:100%}
    .cur-profile{width:min(86vw,340px);background:#fffaf2;color:#652b35;border:1px solid #c8b799;border-radius:16px;padding:20px;text-align:center}
    .cur-profile::backdrop{background:#201612b8}
    .cur-profile h2{overflow-wrap:anywhere}
    .cur-profile>button,.cur-info{background:transparent;color:#652b35;border:0;min-width:44px;min-height:44px;font:inherit}
    .cur-profile>button:first-child{display:block;margin-left:auto;font-size:24px}
    .cur-actions,.cur-shelf,.cur-shelf+div>div{display:flex;gap:5px;margin:8px 0}
    .cur-tile .cur-actions{flex-direction:column}
    .cur-actions button,.cur-shelf button,.cur-shelf+div button{flex:1;min-height:44px;padding:4px;border:1px solid #c8b799;border-radius:10px;background:#fffaf2;color:#652b35;font-family:inherit;font-size:14px;line-height:1.3;overflow-wrap:anywhere}
    .cur-actions button[aria-pressed=true],.cur-shelf button[aria-pressed=true]{background:#672536;color:#fffaf2}
  </style>`;
  return html.replaceAll('.curated-flush-grid>button','.curated-flush-grid .cur-tile>button[data-curated-flush-photo]')
    .replace('</head>',css+'</head>')
    .replace('</body>',()=>'<script>('+savedCurated.toString()+')("curated:'+scope+':");</script></body>');
}

const restoreHome = `;(() => {
  function refresh() {
    const menu = document?.querySelector('#app.next-lv[data-view="menu"]');
    const wallet = menu?.querySelector('.next-fold-body [data-go="wallet"]');
    let payment = menu?.querySelector('[data-sigil-payment]');
    if (!wallet || !['curated','sigil'].includes(document.body.dataset.world) || menu.querySelector('[data-go="qa-payments"]')) {
      payment?.remove();
    } else {
      if (!payment) {
        payment = document.createElement('a');
        payment.href = '/qa/kenji-cta/resume/member/payments';
        payment.className = 'row';
        payment.dataset.sigilPayment = '';
        payment.innerHTML = '<span></span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5h20v14H2zM2 10h20M6 15h4"/></svg>';
        wallet.before(payment);
      }
      const locale = menu.querySelector('.rt-lang [aria-pressed="true"]')?.textContent.trim();
      const title = ({ EN:'Payment Center', ZH:'支付中心' })[locale] || 'ศูนย์การชำระเงิน';
      if (payment.firstChild.textContent !== title) payment.firstChild.textContent = title;
    }
    const app = document?.querySelector('#app.next-lv:is([data-view="home"],[data-view="sigil-home"])');
    const hero = app?.querySelector('main .next-home-hero');
    if (!hero) return;
    const card = hero.parentElement.querySelector(':scope > .next-member-strip');
    if (card && hero.previousElementSibling !== card) hero.before(card);
    let link = app.querySelector('[data-qa-new-models]');
    if (app.dataset.view !== 'home' || document.body.dataset.world !== 'curated') {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement('a');
      link.dataset.qaNewModels = '';
      link.href = '/my-mmd/home?view=discovery';
      hero.after(link);
    }
    const lang = app.querySelector('.rt-lang [aria-pressed="true"]')?.textContent.trim();
    const label = ({ EN:'New models', ZH:'新加入的模特' }[lang] || 'นายแบบใหม่') + '  →';
    if (link.textContent !== label) link.textContent = label;
  }
  new MutationObserver(refresh).observe(document.documentElement, {childList:true,subtree:true,attributes:true,attributeFilter:['data-view','data-world','aria-pressed']});
  refresh();
})();
`;
const compactHomeCss = `
#app.next-lv:is([data-view="home"],[data-view="sigil-home"]) .next-member-strip:has(+ .next-home-hero) {
  margin:0; padding:26px 0 10px; min-width:0;
}
#app.next-lv [data-qa-new-models] {
  display:flex; min-height:48px; align-items:center; justify-content:space-between;
  color:inherit; font-weight:600; border-bottom:1px solid #99836966; text-decoration:none;
}

@media (max-width:480px) {
  #app.next-lv .next-member-strip {
    display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
    gap:10px; padding-block:12px; min-height:0;
  }
  #app.next-lv .next-member-strip strong { font-size:14px; line-height:1.5; }
  #app.next-lv .next-member-strip button { white-space:nowrap; gap:5px; min-height:44px; }
  #app.next-lv .bottom-nav {
    box-sizing:border-box; height:auto; min-height:0; gap:0;
    padding-block:4px calc(4px + env(safe-area-inset-bottom));
  }
  #app.next-lv .bottom-nav button { min-height:48px; padding-block:5px; gap:3px; }
  #app.next-lv .next-hero-copy :is(.hero-subheadline,.hero-summary) {
    opacity:1; color:#fffaf1; text-shadow:0 1px 5px #000; line-height:1.5;
  }
}

/* Keep the existing language buttons and their listeners in the masthead row. */
#app.next-lv:has(> .next-mast + .rt-lang) { position:relative; }
/* Keep the staging shortcut below the mast and let it scroll away with Home. */
body:has(#app.next-lv > .next-mast + .rt-lang) #qa-receipt-badge {
  position:absolute; top:56px;
}
#app.next-lv > .next-mast:has(+ .rt-lang) {
  height:56px; padding:0 12px; gap:4px;
}
#app.next-lv > .next-mast:has(+ .rt-lang) .next-mast-right { gap:4px; }
#app.next-lv > .next-mast + .rt-lang {
  position:absolute; top:8px; left:50%; transform:translateX(-55%); z-index:11;
  margin:0; padding:2px; gap:0;
}
#app.next-lv > .next-mast + .rt-lang button { min-width:40px; min-height:36px; padding:0; font-size:12px; }
@media(max-width:374px) {
  #app.next-lv > .next-mast:has(+ .rt-lang) .next-mast-right > span { display:none; }
  #app.next-lv > .next-mast + .rt-lang { transform:translateX(-40%); }
}
/* Seasonal portraits are limited to the two Home heroes. */
body[data-world="curated"] #app.next-lv[data-view="home"] .next-home-hero > img {
  content:url("./curated-now.webp");
}
#app.next-lv[data-view="sigil-home"] .next-private-hero img {
  content:url("./sigil-now.webp");
}
#app.next-lv:is([data-view="home"],[data-view="sigil-home"]) .next-home-hero {
  height:auto; min-height:0; display:block; background:#100e0c;
}
#app.next-lv:is([data-view="home"],[data-view="sigil-home"]) .next-home-hero :is(picture,img) {
  display:block; position:static; width:100%; height:auto; aspect-ratio:auto;
  object-fit:contain; animation:none; transform:none;
}
#app.next-lv:is([data-view="home"],[data-view="sigil-home"]) .next-home-hero::after {
  inset:0; height:100%; width:100%; aspect-ratio:auto; pointer-events:none;
  background:linear-gradient(0deg,#100e0c 0%,#100e0cf2 18%,transparent 40%);
}
#app.next-lv:is([data-view="home"],[data-view="sigil-home"]) .next-home-hero .next-hero-copy {
  position:relative; inset:auto; margin-top:-88px; max-width:none; padding:0 24px 22px;
  z-index:2; text-shadow:0 1px 5px #100e0c;
}
#app.next-lv[data-view="sigil-home"] .next-private-hero .next-hero-copy { margin-top:-160px; }
#app.next-lv .next-home-hero .next-hero-top { display:none; }
`;
