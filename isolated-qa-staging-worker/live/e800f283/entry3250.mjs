import {statusHeroQa} from './qa-my-status-hero.mjs';
import {menuQA} from './qa-menu-links.mjs';
import {qa3931} from './qa3931.mjs';
import {verify3919} from './kenji3919-qa.mjs';
import {compareLine} from './kenji-check.mjs';
import {syncVipNotices} from './home-grants.mjs';
import {qaCustomerLinks as vipLinks,subjectDigest as vipDigest} from './private-handoff/customer-identity.mjs';
import {himaQa} from './kenji-hima-qa.mjs';
import {withPaymentEvidence} from './payment-evidence.mjs';
import {handleYourRequestQa} from './your-request-qa.mjs';
import {reviewJobs,reviewUrl} from './qa-kenji-job-reader.mjs';
import {readCouponCheckout,kenjiSignupCheckoutQa} from './kenji-cta-qa.mjs';
import {handleKenjiSignupQa} from './kenji-membership-signup.mjs';
import {vfinalCoupons} from './vfinal-coupons.mjs';
import {syncPointsJournal} from './qa-points-journal.mjs';
import {autoRenewal} from './isolated-qa-staging-worker/renewal-auto.mjs';
import { isVFinalParityHome } from "./my-mmd-home-return.mjs";
export { VFinalCuratedQaAuthority } from "./vfinal-qa-authority.mjs";
import {checkStandardName,standardNamePage,nameCheckPath} from './standard-name-check.mjs';
import {authorizeEnrollmentOwner} from './enrollment-access.mjs';
import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {wantsUpdates,isHomeAccountSwitch,isMyMmdHomeLiffRequest} from './my-mmd-home-return.mjs';
import {renderLiffHomeReturnShell} from './liff-home-return-shell.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {handleSigilMemberEntry, QA_MEMBER_ORIGIN} from './isolated-qa-staging-worker/sigil-member-entry.mjs';
import {stageAccess} from './staging-access.mjs';
import {readSmallBody} from './gateway.mjs';
import {verifyLineToken} from './identity-verification.mjs';
import {withRenewalTracking} from './renewal-tracking-qa.mjs';

import {curatedPaymentHistory} from './curated-payment-history.mjs';
import {recentQa} from './recent-qa.mjs';import {skin,verifiedEntryAd} from './hardlock-home.mjs';import base from './account.mjs';import {bookingFixture} from './fixture3250.mjs';
// A verified, unlinked LINE login may see only the reason for denial.
async function qaUnlinkedView(r,e,url){
  if(e.QA_ENABLED!=='true'||e.QA_PROFILE_PREVIEW!=='true'||url.origin!==QA_MEMBER_ORIGIN||
     r.method!=='GET'||url.search)return null;
  const views=new Map([['/my-mmd/entry','Dashboard'],['/qa/next-lv/membership','Membership'],['/my-mmd/qa/profile','Profile']]);
  const title=views.get(url.pathname);
  if(!title&&!['/member/api/liff/profile','/api/member/app/dashboard','/api/member/app/membership','/api/member/app/profile'].includes(url.pathname))return null;
  const cookies=r.headers.get('cookie')||'';
  if(/(?:^|;\s*)__Host-mmd-qa=/.test(cookies))return null;
  const ids=[...cookies.matchAll(/(?:^|;\s*)__Host-mmd-qa-denial=([a-f0-9-]{36})(?=;|$)/g)];
  if(ids.length!==1)return null;
  const id=ids[0][1];
  let event;
  try{event=await (await e.QA_STORAGE.get('booking-identity/v1/unlabelled/'+id))?.json()}catch{return null}
  const age=Date.now()-Date.parse(event?.at);
  if(!Number.isFinite(age)||age<0||age>=600000||event?.attemptId!==id||event.version!==2||
     event.reason!=='identity_mismatch'||event.tokenVerified!==true||event.subjectMatched!==false)return null;
  const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Accept','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
  if(!title||!r.headers.get('accept')?.includes('text/html'))
    return Response.json({ok:false,qaOnly:true,error:'qa_member_not_linked',actual_access:'restricted'},{status:403,headers});
  const nav=Array.from(views,([path,label])=>'<a '+(label===title?'aria-current="page" ':'')+'href="'+path+'">'+label+'</a>').join(' ');
  const body='<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' · MY MMD QA</title><style>body{background:#101010;color:#faf5e8;font:17px/1.6 system-ui;margin:8vh auto;padding:24px;max-width:510px}small,a{color:#dec89d}nav{display:flex;flex-wrap:wrap;gap:15px;font-size:15px}a[aria-current]{color:white;font-weight:600}section{border-block:1px solid #544d40;padding:20px 0;margin:24px 0}</style><main><small>MY MMD · LINE QA</small><h1>'+title+'</h1><nav>'+nav+'</nav><section><strong>ยืนยัน LINE แล้ว</strong><p>บัญชีนี้ยังไม่ได้ผูกกับสมาชิก MY MMD ในระบบทดสอบ จึงเปิดข้อมูลสมาชิกไม่ได้</p><small>สิทธิ์เข้าใช้บริการ · restricted</small></section><a href="/member/liff?return_to=%2Fmy-mmd%2Fentry">เปลี่ยนบัญชี LINE</a></main></html>';
  return new Response(body,{status:403,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
}
const evidenceBase = {
  async scheduled(controller,env) {
    await syncPointsJournal(env);
    if(env.QA_ENABLED==='true' && env.PRIVATE_HANDOFF_QA==='true') {
      const links=vipLinks(env);
      if(links.length===2 && links[0][1]==='qa-private-line-fixture' && links[1][1]==='qa-private-line-second-fixture') {
        const keys=await Promise.all(links.map(async ([s])=>vipDigest('kenji-cta/checkout/v2:'+await vipDigest(s))));
        await syncVipNotices(env,keys,Date.now());
      }
    }
  },
  async fetch(r,e,c,registryOnly=false){const uRecent=new URL(r.url);  const rcBase='/my-mmd/_vfinal/8eafd635e6e2b7c7a5fca644c6dea6775b26e570daad2c374cd5d5567bd7ed64/';  if(e.QA_ENABLED==='true' && e.QA_PROFILE_PREVIEW==='true' && uRecent.origin==='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' &&
    r.method==='GET' && !uRecent.search && ['/api/member/app/membership','/api/member/app/dashboard'].includes(uRecent.pathname) &&
    (r.headers.get('referer')||'').split('?')[0]===uRecent.origin+rcBase+'_home'){
    const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private,no-store',Vary:'Cookie, Referer'}});
    const access=await stageAccess(r,e);
    if(access.status!==200)return reply({ok:false},access.status);
    const raw=await evidenceBase.fetch(new Request(uRecent.origin+'/member/api/liff/profile',{headers:{cookie:r.headers.get('cookie')||''}}),e,c,true);
    if(!raw.ok)return reply({ok:false},raw.status);
    const verified=await raw.json();if(verified?.ok!==true)return reply({ok:false},503);const d=verified.data;
    if(!raw.headers.get("content-type")?.includes("application/json") || d?.qaOnly!==true || typeof access.privateMember!=="boolean" || d.brand_audience!==(access.privateMember?'sigil':'public')||
       d.source!==(access.privateMember?'verified_qa_membership':'isolated_qa_receipt')||
       d.tier!==(access.privateMember?'Premium':'Standard')||!['active','grace','expired'].includes(d.membership_status))return reply({ok:false},503);
    const membership={authority:'canonical_member_account_v1',brand_audience:d.brand_audience,level:d.tier.toLowerCase(),status:d.membership_status,expiresAt:d.expiresAt,access:d.actual_access,displayOnly:true};
    return reply({ok:true,qaOnly:true,data:uRecent.pathname.endsWith('/dashboard')?{membership}:membership});
  }

  if(uRecent.pathname.startsWith(rcBase)){
    const fail=status=>new Response(null,{status,headers:{'cache-control':'private,no-store'}});
    if(e.QA_ENABLED!=='true'||uRecent.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||!['GET','HEAD'].includes(r.method))return fail(404);
    const key=uRecent.pathname.slice(rcBase.length);
    if(!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(key)||key.includes('..')||key.includes('//')||key==='index.html')return fail(404);
    const page=key==='_home'||key==='_membership';
    if(page&&(await stageAccess(r,e)).status!==200)return fail(401);
    const path=page?(key==='_home'?'':'membership'):key;
    const upstream=await e.FESTIVE_RC_ORIGIN.fetch(new Request('https://my-mmd-vfinal-preview.internal/'+path,{method:r.method,redirect:'manual'}));
    if(!upstream.ok||upstream.headers.get('x-mmd-next-lv-release')!==rcBase.split('/')[3]||page!==/text\/html/i.test(upstream.headers.get('content-type')||''))return fail(503);
    const h=new Headers(upstream.headers);h.set('Cache-Control','private, no-store');h.delete('set-cookie');
    return new Response(upstream.body,{headers:h});
  }

    const deniedView=await qaUnlinkedView(r,e,uRecent);if(deniedView)return deniedView;
if(uRecent.pathname==="/qa/tmib/hima-after-05"||uRecent.pathname==="/member/api/liff/tmib/galleries/hima-after-05")return himaQa(r,e);

const requestQa=await handleYourRequestQa(r,e,verifiedHomeAccount);if(requestQa)return requestQa;
if (r.url===reviewUrl) return reviewJobs(r,e,req=>base.fetch(req,e,c));

if (uRecent.pathname==="/qa/kenji/membership" || uRecent.pathname==="/v1/admin/kenji/control/messages/membership/review") {
  const {handleOwnerEvidence}=await import("./staging-bridge.mjs");
  return handleOwnerEvidence(r,e);
}
if (uRecent.origin===QA_MEMBER_ORIGIN && e.QA_ENABLED==='true') {
  if (['/qa/menu/cards','/qa/menu/booking'].includes(uRecent.pathname)) {
    const headers={'Cache-Control':'private,no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex'};
    const deny=status=>new Response(null,{status,headers});
    if(r.method!=='GET'||uRecent.search||!e.QA_LINE_SUBJECT||
      (r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return deny(403);
    const a=await stageAccess(r,e,true);
    if(a.status!==200||!a.standard||!a.privateMember||a.subject!==e.QA_LINE_SUBJECT)return deny(403);
    const booking=new Request(QA_MEMBER_ORIGIN+'/booking-test/private-handoff',{headers:r.headers});
    const checked=await menuBooking(booking,e,menuIdentity);
    if(!checked?.ok)return deny(checked?.status||403);
    if(uRecent.pathname.endsWith('/booking'))return new Response(null,{status:303,headers:{...headers,Location:'/booking-test/private-handoff'}});
    return menuDiscovery(uRecent,true,'', (html,status=200)=>{
      const cards=html.split('data-page="newest">')[1]?.split('</section>')[0]?.split('<div class="models">')[1];
      if(status!==200||!cards||!cards.includes('model-card'))return deny(503);
      return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MODEL CARDS · QA</title><style>body{background:#171411;color:#f6ecd8;font:16px system-ui;padding:5vw}img{width:100%;border-radius:12px}.models{display:grid;grid-template-columns:1fr 1fr;gap:12px}strong,small,.date{display:block;margin-top:8px}.round-arrow{display:none}</style><small>SĪGIL PRIVATE · QA · ข้อมูลจำลอง</small><h1>MODEL CARDS</h1><div class="models">'+cards.replace(/<a [^>]*>/g,'<article>').replaceAll('</a>','</article>'),{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"}});
    });
  }
  const namePage=uRecent.pathname==='/member/liff' && uRecent.searchParams.get('enroll')==='private-standard';
  if (namePage || uRecent.pathname===nameCheckPath) {
    const authorized=await authorizeEnrollmentOwner(r,e,fetch,reason=>{
      const ray=r.headers.get('CF-Ray');
      console.warn('private_qa_name_check_access_denied',{
        reason,ray:/^[a-f0-9]{16}(?:-[A-Z]{3})?$/.test(ray||'')?ray:null,
      });
    });
    if (!authorized) return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
    if (!e.QA_PRIVATE_STANDARD_LIFF_ID?.startsWith(e.QA_LINE_CHANNEL_ID+'-'))
      return new Response(null,{status:503,headers:{'cache-control':'no-store'}});
    if (namePage) return r.method==='GET'?standardNamePage(e.QA_PRIVATE_STANDARD_LIFF_ID):new Response(null,{status:405});
    return checkStandardName(r,e,{verify:verifyLineToken,links:qaCustomerLinks(e),readSmallBody});
  }
}
if (uRecent.origin === QA_MEMBER_ORIGIN) {
  if (uRecent.pathname === '/api/member/app/coupons') return vfinalCoupons(r,e,stageAccess,readCouponCheckout);
  const signup = await handleKenjiSignupQa(r,e,{verifyLineToken,verifiedHomeAccount,readSmallBody,checkout:kenjiSignupCheckoutQa});
    if (signup) return signup;
    const auto = await autoRenewal(r,e,{verifyLineToken,stageAccess,readSmallBody,skin});
  if (auto) return auto;
  if (e.QA_ENABLED === 'true' && r.method === 'GET' && isVFinalParityHome(r)) return renderLiffHomeReturnShell(r,{LINE_LIFF_ID:e.QA_LIFF_ID}, null, false, true);
  if (e.QA_PROFILE_PREVIEW === 'true' && r.method === 'GET'
      && (isMyMmdHomeLiffRequest(r) || uRecent.pathname === '/my-mmd/entry')) {
    const headers = {'Cache-Control':'private, no-store'};
    const homeLiff = isMyMmdHomeLiffRequest(r);
    const switching = homeLiff && isHomeAccountSwitch(r);
    if (e.QA_ENABLED === 'true' && homeLiff && (switching || uRecent.searchParams.has('state'))) {
      return renderLiffHomeReturnShell(r,{LINE_LIFF_ID:e.QA_LIFF_ID},null,switching);
    }
    const access = await stageAccess(r,e,false,null,null,false,{entry:true});
    if (access.status === 401) {
      return renderLiffHomeReturnShell(r,{LINE_LIFF_ID:e.QA_LIFF_ID});
    }
    if (access.status !== 200) return new Response('ยังยืนยันสิทธิ์เข้า Home ไม่ได้',{status:access.status,headers});
    try {
      let audience;
      if (access.privateMember) {
        const check=await skin(new Request(QA_MEMBER_ORIGIN+'/qa/next-lv/membership',{
          headers:{cookie:r.headers.get('cookie')||''},redirect:'manual'
        }),e);
        if(!check.ok || (await check.json()).member?.tier!=='Premium') {
          const pending='<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MY MMD · QA</title>'+
            '<style>body{background:#0c0b09;color:#f4ecdc;font:17px/1.65 system-ui;margin:0;padding:clamp(26px,7vw,56px)}main{max-width:480px;margin:6vh auto}small,a{color:#ddc799}h1{font-size:26px;font-weight:500}p{padding:18px 0;border-block:1px solid #463d31;margin-bottom:32px}a{display:block;padding:12px 18px;text-align:center;border-radius:6px;border:1px solid;text-decoration:none}</style>'+
            '<main><small>MY MMD · QA</small><h1>สมาชิกของคุณ</h1><p>ข้อมูลสมาชิกกำลังรอตรวจสอบครับ</p><a href="/my-mmd/entry">ตรวจสอบอีกครั้ง</a></main></html>';
          return new Response(pending,{status:503,headers:{...headers,'Content-Type':'text/html; charset=utf-8',
            'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
            'X-Content-Type-Options':'nosniff'}});
        }
        audience='sigil';
      } else {
        audience = access.curatedVerified === true ? 'public' : null;
      }
      if (!audience) return new Response('กำลังตรวจสอบสถานะสมาชิก',{status:503,headers});
      if (audience !== (access.privateMember ? 'sigil' : 'public')) {
        return new Response('ยังยืนยันสิทธิ์เข้า Home ไม่ได้',{status:403,headers});
      }
    } catch {
      return new Response('กำลังตรวจสอบสถานะสมาชิก',{status:503,headers});
    }
    return verifiedEntryAd(access.privateMember,false,wantsUpdates(r));
  }
  if (e.QA_PROFILE_PREVIEW === 'true' && ['/member/api/liff/profile','/my-mmd/qa/profile'].includes(uRecent.pathname)) {
    const reply = (status, body) => Response.json(body, {status,headers:{'Cache-Control':'private, no-store'}});
    if (r.method !== 'GET') return reply(405,{ok:false});
    if (e.QA_ENABLED !== 'true') return reply(503,{ok:false});
    try {
      const profilePage=uRecent.pathname==='/my-mmd/qa/profile';
      if (uRecent.search || (r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length>1)
        return reply(400,{ok:false});
      if(!registryOnly){
        const {status,data}=await receiptProfile(r,e,skin);
        if(status!==200)return reply(status,{ok:false,state:'checking'});
        if(!profilePage)return reply(200,{ok:true,data});
        if(data.tier!=='Premium')return reply(403,{ok:false});
        const label='Active';
        const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(data.expiresAt));
        const nonce=crypto.randomUUID().replaceAll('-','');
        const marker=r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmdHomeEpoch=([a-f0-9]{64})(?:;|$)/)?.[1];
        if(!marker)return reply(401,{ok:false});
          return new Response('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile · MY MMD QA</title><style>body{background:#101010;color:#faf5e8;font:17px/1.6 system-ui;margin:10vh auto;padding:24px;max-width:450px}small,a{color:#dec89d}h1{font-size:32px}section{border-block:1px solid #544d40;padding:24px 0;margin-bottom:26px}</style><main hidden><small>MY MMD · LINE QA</small><h1>Profile</h1><section><strong>Premium '+label+'</strong><br>วันหมดอายุ '+date+'<br>สิทธิ์บริการอยู่ระหว่างตรวจสอบ<br><small>ตรวจจากใบรับ LINE QA</small></section><a href="/my-mmd/entry">กลับ MY MMD</a></main><script nonce="'+nonce+'">(function guardDetail(marker) {   const main=document.querySelector("main");   let frame;   function live() {     if (!document.cookie.split(/;\\s*/).includes("__Host-mmdHomeEpoch="+marker)) {       document.body.textContent="กรุณาตรวจสอบบัญชีอีกครั้ง";       return;     }     main.hidden=false;     frame=requestAnimationFrame(live);   }   addEventListener("pagehide",()=>{cancelAnimationFrame(frame);main.hidden=true});   addEventListener("pageshow",e=>{if(e.persisted)live()});   live(); })("'+marker+'")</script></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'}});
      }
      const a=await stageAccess(r,e,true);
      if(a.status!==200)return reply(a.status,{ok:false});
      if(!a.privateMember || !a.subject || !a.premiumSubject)return reply(403,{ok:false});
      if(!a.standard){
        if(a.subject!==a.premiumSubject)return reply(403,{ok:false});
        const current=await e.QA_STANDARD_READER.readMembership(a.subject,a.premiumSubject,true);
        const end=current?.expiresAt;
        if(current?.tier!=='Premium'||current.simulated||current.reviewRequired||
          !['active','expired','grace'].includes(current.state)||typeof end!=='string'||
          !/^\d{4}-\d{2}-\d{2}$/.test(end)||new Date(end).toISOString().slice(0,10)!==end||
          (current.state==='active'&&end<new Date(Date.now()+25200000).toISOString().slice(0,10)))
          return reply(503,{ok:false,state:'checking'});
        const accessResult=current.actual_access==='restricted'?'restricted':
          current.actual_access==='granted'&&current.state==='active'?'granted':'checking';
        if(profilePage){
          const label={active:'Active',expired:'Expired',grace:'Grace'}[current.state];
          const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(end));
          return new Response('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile · MY MMD QA</title><style>body{background:#101010;color:#faf5e8;font:17px/1.6 system-ui;margin:10vh auto;padding:24px;max-width:450px}small,a{color:#dec89d}h1{font-size:32px}section{border-block:1px solid #544d40;padding:24px 0;margin-bottom:26px}</style><main><small>MY MMD · LINE QA</small><h1>Profile</h1><section><strong>Premium '+label+'</strong><br>วันหมดอายุ '+date+'<br>สิทธิ์เข้าใช้บริการ · '+accessResult+'<br><small>อ่านจากทะเบียนสมาชิกผ่าน LINE</small></section><a href="/my-mmd/entry">กลับ MY MMD</a></main></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",'Referrer-Policy':'no-referrer'}});
        }
        return reply(200,{ok:true,data:{qaOnly:true,source:'verified_qa_membership',tier:current.tier,membership_status:current.state,expiresAt:end,brand_audience:'sigil',actual_access:accessResult}});
      }
      if(profilePage)return reply(403,{ok:false});
      const response=await skin(new Request(QA_MEMBER_ORIGIN+'/qa/next-lv/membership',{
        headers:{cookie:r.headers.get('cookie')||''},redirect:'manual'
      }),e);
      if(!response.ok)return reply(response.status,{ok:false,state:'checking'});
      const {member}=await response.json();
      return reply(200,{ok:true,data:{qaOnly:true,source:'isolated_qa_receipt',tier:member.tier,membership_status:member.state,
        expiresAt:member.expiresAt,brand_audience:'public',actual_access:'checking'}});
    } catch { return reply(503,{ok:false,state:'checking'}); }
  }
  if (r.method === 'GET' && ['/booking', '/sigil/booking'].includes(uRecent.pathname)) {
    const access = await stageAccess(r, e);
    const headers = {'Cache-Control': 'private, no-store'};
    if (access.status !== 200) return new Response(null, {status: access.status, headers});
    if (access.privateMember !== (uRecent.pathname === '/sigil/booking')) {
      return new Response(null, {status: 403, headers});
    }
    const world = access.privateMember ? 'sigil' : 'curated';
    headers.Location = '/booking-test/server-index.html?server=1&demo=1&view=booking&world=' + world;
    return new Response(null, {status: 303, headers});
  }
  const memberResponse = await handleSigilMemberEntry(r, e, {verify: verifyLineToken, readSmallBody});
  if (memberResponse) return memberResponse;
}
if(r.method==="GET" && uRecent.origin==="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" && ["/qa/kenji-chat/public","/qa/kenji-chat/private"].includes(uRecent.pathname) && uRecent.searchParams.get("recent")==="1")return recentQa(r,e,c,base,uRecent.pathname.split("/").pop(),uRecent.searchParams.get("sample")==="undated");const curatedHistory=await curatedPaymentHistory(r,e,()=>base.fetch(r,e,c));if(curatedHistory)return curatedHistory;const result=await skin(r,e,c,base);if(result)return result;const u = new URL(r.url);
 if (r.method === "GET" && u.origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev") {
   if (!u.search && u.pathname === "/member/liff") {
     return Response.redirect(u.origin + "/member/liff?next=%2Fmy-mmd%2F", 307);
   }
   if (u.pathname === "/my-mmd" ||
       (u.pathname === "/qa/kenji-cta/active" && u.search !== "?fixture=1")) {
     return Response.redirect(u.origin + "/my-mmd/", 303);
   }
 }
 return new URL(r.url).pathname==='/qa/3250/fixture'?bookingFixture(r,e):base.fetch(r,e,c)}}
export {BookingQa, CreateJobQa, ModelJobQa} from './entrypoints.mjs';
export {PrivateBookingOwnerQa, PrivateBookingModelQa} from './private-handoff/private-binding.mjs';
export {withRenewalTracking};

export {KenjiPaymentQaEvidence} from './payment-evidence-reader.mjs';
import {kenji as handleKenjiLV15,kenjiSwitch} from './kenji-lv15.mjs';
const baseLV15=withPaymentEvidence(evidenceBase,verifiedHomeAccount);
import {draft as perDraft, draftLogin} from './per-draft-v21.mjs';
import {trialOwner as draftOwner} from './qa-job-ledger.mjs';
const homeBase3953 = {
 ...baseLV15,
 fetch(r,e,c){
  if(new URL(r.url).pathname.startsWith('/qa/my-status-hero/'))return statusHeroQa(r,e);
  if(new URL(r.url).pathname.startsWith('/qa/line-menu'))return menuQA(r,e,verifiedHomeAccount);
  const resolved3931=qa3931(r,e,isMyMmdHomeLiffRequest);
  if(resolved3931 instanceof Response)return resolved3931;
  if(resolved3931) r=resolved3931;
  const url=new URL(r.url);
  if(url.origin==='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'&&((url.pathname==='/member/liff'&&url.searchParams.get('kenji_switch')==='modeling')||(url.pathname==='/member/kenji'&&url.search==='?modeling-login=1')))return kenjiSwitch(r,e,req=>baseLV15.fetch(req,e,c));
  const verifyPage=verify3919(r,e,renderLiffHomeReturnShell);
  if(verifyPage)return verifyPage;
  if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25'||url.pathname==='/member/kenji/draft-v26'||url.pathname==='/member/kenji/draft-v27'||url.pathname==='/member/kenji/draft-v28'||url.pathname==='/member/kenji/draft-v29'||url.pathname==='/member/kenji/draft-v30'||url.pathname==='/member/kenji/draft-v31'||url.pathname==='/member/kenji/draft-v32'||url.pathname==='/member/kenji/draft-v33'||url.pathname==='/member/kenji/draft-v34')return perDraft(r,e,verifiedHomeAccount,draftOwner);
  if(url.pathname==='/member/liff'||url.pathname==='/member/liff/'){
    const login=draftLogin(r,e,renderLiffHomeReturnShell);
    if(login)return login;
  }
  if(url.hostname==='mmd-isolated-qa-staging.malemodel-bkk.workers.dev'&&['/member/kenji','/member/kenji/profile','/member/kenji/chat'].includes(url.pathname))return handleKenjiLV15(r,e);
  if(url.origin==='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'&&(url.pathname==='/qa/kenji/compare-line'||(url.pathname==='/member/liff'&&['curated','status'].includes(url.searchParams.get('kenji_check')))))return compareLine(r,e);
  return baseLV15.fetch(r,e,c);
 }
};

import {discoveryHome as menuDiscovery} from './discovery-home.mjs';
import {bookingPrivate as menuBooking} from './private-handoff/served-adapter.mjs';
import {identity as menuIdentity} from './booking-qa-gateway.mjs';

const stagedHome=(()=>{
const epoch='__Host-mmdHomeEpoch', primary='__Host-mmd_liff_session';
const qaNames=['__Host-mmd-qa','__Host-sigil_qa_liff'];
function lines(h){
 if(h.getSetCookie)return h.getSetCookie();
 if(h.getAll)return h.getAll('Set-Cookie');
 return (h.get('set-cookie')||'').split(/,(?=\s*[^=;,\s]+=)/);
}
const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const fresh=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const keyOf=line=>line.split('=',1)[0].trim();
async function finish(response,{qa=false,forward=false,rotateOnClear=false,sessionEpoch}={}){
 const cookies=lines(response.headers);
 const names=qa?[primary,...qaNames]:[primary];
 const edits=cookies.filter(c=>names.includes(keyOf(c)));
 const markers=cookies.filter(c=>keyOf(c)===epoch);
 if(!edits.length&&!markers.length)return response;
 const keep=cookies.filter(c=>keyOf(c)!==epoch);
 const headers=new Headers(response.headers);
 headers.delete('set-cookie');
 for(const c of keep)headers.append('set-cookie',c);
 if(edits.length){
   const last=edits.at(-1);
   const token=last.split(';')[0].slice(last.indexOf('=')+1).trim();
   const clear=!token||/;\s*max-age\s*=\s*0(?:;|$)/i.test(last);
   let id=clear && qa && rotateOnClear ? fresh() : '';
   if(!clear){
     if(forward&&edits.length===1&&markers.length===1)id=markers[0].split(';')[0].split('=')[1];
     else if(!qa&&sessionEpoch&&edits.length===1)id=await sessionEpoch(token).catch(()=>null);
     if(!/^[a-f0-9]{64}$/.test(id))id=fresh();
   }
   const age=last.match(/;\s*max-age=(\d+)(?:;|$)/i)?.[1];
   headers.append('set-cookie',epoch+'='+id+'; Secure; Path=/; SameSite=Strict'+(clear?(id?'':'; Max-Age=0'):age?'; Max-Age='+age:''));
   headers.set('cache-control','private, no-store');
 }
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
function wrap(worker,options){
 return {...worker,async fetch(request,env,ctx){
   return finish(await worker.fetch(request,env,ctx),options);
 }};
}

return {...homeBase3953,fetch(r,e,c){return (async function dispatch(request,env,ctx,base,finish,origin,id,adapt,watch,clear) {
  const url=new URL(request.url);
  if (url.origin!==origin || env.QA_ENABLED!=='true') return base.fetch(request,env,ctx);
  const confirm=url.pathname==='/qa/next-lv/home-proof';
  let response;
  if(confirm) {
    let ok=false;
    try {
      ok=request.method==='GET' && env.MY_MMD_QA_MEMBER_SESSION==='true' &&
        !!(await verifiedHomeAccount(request,env))?.accountKey;
    } catch {}
    response=new Response(null,{status:ok?204:403,headers:{'cache-control':'private, no-store'}});
  } else response=await base.fetch(request,env,ctx);
  // Legacy tabs with no marker must also see logout change the epoch.
  const out=await finish(response,{qa:true,rotateOnClear:true});
  const path=url.pathname;
  const mount='/my-mmd/_vfinal/'+id+'/';
  const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
  const h=new Headers(out.headers);
  if (request.method==='GET' && out.ok && env.MY_MMD_QA_MEMBER_SESSION==='true' &&
      [mount+'next-runtime.js',mount+'_qa-points-next-runtime.js'].includes(path)) {
    const source=await out.text();
    const expected=path.endsWith('_qa-points-next-runtime.js')
      ? 'a31d54ce9d6d387323886e5277b66dd8ba269543019d4ea9eef8779fc26f7a1c'
      : '4a9d3c85aea1721ea39b6d4529222834e9a644142db1daf8eb48923884ecb5ed';
    if (await sha(source)!==expected) return new Response(null,{status:503});
    for(const name of ['content-length','content-encoding','etag']) h.delete(name);
    h.set('cache-control','private, no-store');
    return new Response(adapt(source,watch,clear)+"\n;(()=>{\nconst pageStyle=new CSSStyleSheet();pageStyle.replaceSync(\"body[data-world=curated] #app#app[data-view=home]{\\n\\n& main{font-size:17px;line-height:1.6}\\n& .next-home-hero{display:block!important;min-height:0!important;height:auto!important;padding:0!important;background:#171f2b;overflow:hidden}\\n& .next-home-hero>img{display:block!important;position:relative!important;height:auto;aspect-ratio:2/3!important;width:100%!important;object-fit:cover;object-position:center 35%!important;transform:none!important}\\n& .next-home-hero:after,& .next-home-hero:before,& .next-hero-top,& .next-ticker{display:none!important}\\n& .next-hero-copy{position:static!important;padding:16px 22px!important;max-width:none!important;width:100%!important}\\n& .next-hero-copy h1{font-size:clamp(22px,6vw,30px)!important;line-height:1.45!important;margin:0!important}\\n& .next-hero-copy h1 br{display:none}\\n& .next-hero-copy em{margin-left:.25em}\\n& .next-hero-copy p{font-size:17px!important;line-height:1.6!important}\\n& .next-hero-copy .hero-summary,& .next-hero-copy .eyebrow{display:none!important}\\n& .next-hero-link{min-height:46px!important;margin-top:4px!important;font-size:17px!important}\\n& .next-heading{margin:24px 0 14px!important}\\n& .next-heading h2{font-size:24px!important}\\n& .next-heading p:not(.eyebrow),& .row small,& .next-actions small{font-size:16px!important;line-height:1.5!important}\\n& .next-fold summary,& .row{min-height:60px!important;font-size:18px!important}\\n& .next-actions button{padding:14px!important;height:auto!important;min-height:108px!important}\\n& .next-actions strong{font-size:19px!important}\\n& .next-actions{margin-bottom:20px!important}\\n& .next-member-strip strong,& .next-member-strip button{font-size:16px!important;line-height:1.5!important;white-space:normal!important}\\n& .next-member-strip button{min-height:48px}\\n& .bottom-nav button{font-size:15px!important}\\n& .next-heading .eyebrow{font-size:12px!important;letter-spacing:1.4px!important}\\n& #cinema{width:min(100vw,520px);margin-inline:auto;position:relative;left:50%;transform:translateX(-50%)}\\n& :focus-visible{outline:3px solid #ac7525;outline-offset:2px}\\n}\\nbody[data-world=curated] #app#app[data-view=home]{\\n& .next-reveal{opacity:1!important;animation:none!important;transform:none!important}\\n& .next-home-hero{max-height:none!important;contain:none!important;aspect-ratio:auto!important;display:flex!important;flex-direction:column!important}\\n& .next-home-hero>img{flex:none!important;object-position:center 47%!important}\\n& .next-hero-copy{height:auto!important;transform:none!important;flex:none!important;color:#fff!important;background:#171f2b!important;margin:0!important}\\n& .next-hero-copy h1{color:#fff!important}\\n& .next-hero-copy p{margin:4px 0!important}\\n& .next-heading .eyebrow{color:#765527!important}\\n& .next-actions button{padding-inline:10px!important}\\n& .next-member-strip strong{max-width:none!important;display:block!important}\\n& .next-member-strip{padding:12px 16px!important}\\n& .next-member-strip small{font-size:15px!important}\\n& .next-member-strip button{min-width:105px!important}\\n& .next-fold summary{color:#26231f!important}\\n& .next-story-copy span,& .next-ending span:last-child{font-size:16px!important}\\n}\\nbody[data-world=curated] #app#app[data-view=home]{\\n& .next-home-hero>img{object-position:center top!important}\\n& .next-member-strip{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:6px!important;padding:25px 0 12px!important}\\n& .next-member-strip strong{text-wrap:balance}\\n& .next-member-strip button{background:#752237!important;border-radius:10px!important;color:white!important;padding:0 12px!important}\\n& .next-actions button{min-height:105px!important;gap:5px!important}\\n& .next-hero-copy p{font-weight:400!important}\\n& .next-hero-copy h1,& .next-heading h2{font-weight:700!important}\\n& .mmd-more{margin-top:0!important;border-bottom:1px solid #c6bda9}\\n& .mmd-more summary{display:flex;align-items:center;justify-content:space-between;cursor:pointer;list-style:none}\\n& .mmd-more .mark{width:10px;height:10px;border:solid #742734;border-width:0 2px 2px 0;transform:rotate(45deg);margin-right:8px}\\n& .mmd-more[open] .mark{transform:rotate(225deg)}\\n& .mmd-more summary::-webkit-details-marker{display:none}\\n& .next-signature{margin:18px 0!important;padding:15px 0!important;font-size:17px!important;color:#564532!important}\\n}\");document.adoptedStyleSheets=[...document.adoptedStyleSheets,pageStyle];\nconst assets={\"renew.png\":\"/my-mmd/_vfinal/d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45/_cinema/b679c950a107.png\",\"signup.jpg\":\"/my-mmd/_vfinal/d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45/_cinema/4d6a5ccce534.jpeg\"};\n\nconst data=[\n['Instagram','signup.jpg','สมัครสมาชิกครั้งแรก','https://www.instagram.com/p/Dhmwk7KusPv/','<g fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"><rect x=\"2\" y=\"2\" width=\"20\" height=\"20\" rx=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/></g><circle cx=\"18\" cy=\"6\" r=\"1.4\"/>'],\n['Facebook','renew.png','ต่ออายุสมาชิกล่วงหน้า','https://facebook.com/mmdprive.bkk/posts/pfbid02esnRJhNdr9onr97mtBRBa3m3hurJye53Ghs6fcTjXjT8f42ggLwAd37rSA43eZPGl','<path d=\"M14 23V13h3.5l.6-4H14V6.6C14 5 14.5 4 16 4h2V1h-3C11 1 10 3 10 6v3H7v4h3v10Z\"/>'],\n['X','signup.jpg','แพ็กเกจสำหรับสมาชิกใหม่','https://x.com/mmdprive/status/2138559733082845233','<path d=\"M2 2h6l14 20h-6zM2 22L10 13M14 10L21 2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\"/>'],\n['Telegram','renew.png','เงื่อนไขโบนัสต่ออายุ','https://t.me/MMDPriveTH/155','<path d=\"M2 11L21 3Q23 2 22 6L19 20Q18 22 16 20L10 16L18 7L7 14L2 13Q0 12 2 11\"/>']]\n\nconst heading=(img,title,sub)=>'<summary><img alt=\"\" src=\"'+img+'\"><span><strong>'+title+'</strong><small>'+sub+'</small></span><i aria-hidden=\"true\"></i></summary>'\nconst host=document.createElement('section');host.id='cinema';host.setAttribute('aria-label','THE OTHER SIDE OF MMD')\nconst pane=host.attachShadow({mode:'open'})\nconst sheet=new CSSStyleSheet();sheet.replaceSync(\"\\n:host{display:block;background:#151f2e;color:#fffaf2;font:17px/1.55 \\\"LINE Seed Sans TH\\\",sans-serif;scroll-margin-top:78px}\\n*{box-sizing:border-box}section{padding:23px 18px 8px;max-width:600px;margin:auto}h2{font:normal clamp(20px,6.1vw,30px)/1.25 Georgia,serif;letter-spacing:-.6px;margin:0 0 17px}h2 em{color:#ebcd96}details{border-top:1px solid #49505a}summary{-webkit-tap-highlight-color:transparent;list-style:none;cursor:pointer;display:flex;align-items:center;gap:13px;padding:16px 0}summary::-webkit-details-marker{display:none}summary img{width:23%;aspect-ratio:1.35;object-fit:cover;border-radius:9px}#social summary img{object-position:center 72%}summary strong,summary small{display:block}strong{font-size:20px}small{font-size:16px;color:#d9e1eb}summary i{margin-left:auto;width:36px;height:36px;border:1px solid #988766;border-radius:50%;display:grid;place-items:center;flex:none}summary i:after{content:\\\"\\\";width:9px;height:9px;border:solid #f4d5a1;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)}[open] summary i:after{transform:translateY(2px) rotate(225deg)}[open] summary img{display:none}[open] summary strong{color:#ffdfaa}summary:focus-visible,a:focus-visible,button:focus-visible{outline:3px solid #f6ce86;outline-offset:3px}\\n.film{aspect-ratio:16/9;position:relative;border-radius:12px;overflow:hidden;background:black}video,#watch{position:absolute;inset:0;width:100%;height:100%}button{font:inherit;cursor:pointer;color:inherit;border:0}#watch{background:linear-gradient(transparent 30%,#000c);display:flex;align-items:end;justify-content:space-between;padding:16px}#watch[hidden]{display:none}#watch i{font:18px Arial;background:white;color:#151f2e;padding:11px 12px;border-radius:50%;margin-right:6px}#watch em{font-style:normal}p{margin:14px 0 20px;text-wrap:pretty}\\n.tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:16px}.tabs button{display:flex;align-items:center;gap:9px;min-height:50px;justify-content:center;border-radius:10px;background:#253144;border:1px solid #576376;font:600 16px Arial}.tabs button[aria-pressed=true]{background:#f6dca9;color:#172131;border-color:#f6dca9}svg{width:21px;height:21px;fill:currentColor}.card{display:block;text-decoration:none;color:inherit;background:#243144;border-radius:12px;overflow:hidden;margin-bottom:18px}.art{width:100%;aspect-ratio:2;object-fit:cover;object-position:center 80%;display:block}.art.signup{object-position:center 65%}.foot{display:flex;align-items:center;padding:14px}.foot strong,.foot span{display:block}.foot span,.arrow{color:#ffdfa4}.arrow{margin-left:auto;font:26px Arial}.foot small{font-size:15px}@media(max-width:360px){summary{gap:9px}summary img{width:19%}summary i{width:28px;height:28px}.tabs button{gap:5px;font-size:15px}section{padding-inline:14px}}\\n\");pane.adoptedStyleSheets=[sheet];pane.innerHTML=`<section><h2>THE OTHER SIDE <em>OF</em> MMD</h2><details id=\"movie\">${heading('/my-mmd/_vfinal/d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45/_cinema/d52efede908a.jpeg','เจอกันปี 1','ดูทีเซอร์ · 30 วินาที')}<div class=\"film\"><video playsinline preload=\"metadata\" poster=\"/my-mmd/_vfinal/d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45/_cinema/d52efede908a.jpeg\" src=\"/my-mmd/_vfinal/d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45/_cinema/e46df22721a4.mp4\" aria-label=\"เจอกันปี 1 MMD Academy\"></video><button id=\"watch\"><b><i>▶</i> ดูทีเซอร์</b><em>00:30</em></button></div><p>จำได้ไหมครับ วันแรกที่เราเจอกัน<br>ใครเป็นคนยื่นมือมาก่อน</p></details><details id=\"social\">${heading(assets['signup.jpg'],'ติดตาม MMD Privé','เลือกดูโพสต์จาก 4 ช่องทาง')}<div class=\"tabs\" role=\"group\" aria-label=\"เลือกช่องทาง\"></div><a class=card target=_blank rel=\"noopener noreferrer\"><img class=art alt=\"\"><div class=foot aria-live=polite><div><small></small><strong></strong><span></span></div><div class=arrow>↗</div></div></a></details></section>`\nconst $=s=>pane.querySelector(s)\nconst film=$('video'),watch=$('#watch')\n$('#movie').ontoggle=()=>{if(!$('#movie').open)film.pause()}\nwatch.onclick=async()=>{film.controls=true;try{await film.play();watch.hidden=true;if(!$('#movie').open)film.pause()}catch{film.controls=false;watch.hidden=false}}\nfilm.onended=()=>{film.controls=false;film.load();watch.hidden=false}\n\nlet current=0;data.forEach(([name,img,title,url,icon],i)=>{const b=document.createElement('button');b.innerHTML='<svg viewBox=\"0 0 24 24\">'+icon+'</svg>'+(i===2?'':name);b.setAttribute('aria-label',name);b.onclick=()=>show(i);$('.tabs').append(b);})\nfunction show(i){current=(i+4)%4;const [name,img,title,url]=data[current];$('.art').classList.toggle('signup',img.startsWith('signup'));$('.art').src=assets[img];$('.card').href=url;$('.foot small').textContent='31 ธ.ค. 2569　 /　'+name.toUpperCase();$('.foot strong').textContent=title;$('.foot span').textContent='เปิดโพสต์บน '+name;pane.querySelectorAll('.tabs button').forEach((b,j)=>{b.setAttribute('aria-pressed',j===current);})}\nlet x,y,sw=false;const card=$('.card');card.ontouchstart=e=>{sw=false;x=e.touches[0].clientX;y=e.touches[0].clientY};card.ontouchend=e=>{let dx=x-e.changedTouches[0].clientX;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(y-e.changedTouches[0].clientY)){sw=true;show(current+Math.sign(dx))}};card.onclick=e=>{if(sw){e.preventDefault();sw=false}};show(0);\n\n\nfunction foldMore(app){\nconst first=app.querySelector('main > .next-story'),last=app.querySelector('main > .next-ending')\nif(!first||!last||!(first.compareDocumentPosition(last)&4))return\nconst more=document.createElement('details');more.className='next-fold mmd-more'\nmore.innerHTML='<summary><span>รู้จัก MMD Privé</span><span aria-hidden=\"true\" class=\"mark\"></span></summary>'\nfirst.before(more)\nfor(const node of [first,app.querySelector('main > .next-world-door'),last])if(node)more.append(node)\n}\nconst app=document.querySelector('#app')\nfunction mount(){\nconst anchor=location.pathname.endsWith('/_home')&&document.querySelector('body[data-world=\"curated\"] #app[data-view=\"home\"] .next-actions')\nif(!anchor){film.pause();host.remove();return}\nfoldMore(anchor.closest('#app'))\nif(anchor.nextElementSibling!==host){anchor.after(host)}\n}\nmount();new MutationObserver(mount).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['data-view','data-world']})\n})()"+"\n;(// Public editorial only. Never derive links from customer fields or query strings.\nfunction socialClub() {\n  'use strict';\n  if (location.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||\n      !/^\\/my-mmd\\/_vfinal\\/[a-f0-9]{64}\\/_(home|membership)$/.test(location.pathname) ||\n      typeof RT === 'undefined' || typeof render !== 'function' || render.socialInstalled ||\n      RT.isIsolatedQa !== true) return;\n  const covers = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';\n  const stories = [\n    ['HIMA','ชื่อบนแผ่นที่สอง','A name on the second sheet','第二张纸上的名字','hima','6b306ef3a08744133a581987_hima-y4-student-door'],\n    ['HIRO','วันนั้น ฮิโระเป็นคนชวน','The day Hiro asked','那天，是他先开口','hiro','6b27a1b1611af0a040a1ad4a_tmib-hiro-lv11-opening'],\n    ['TMIB','อ่านตอนที่ 5','Read episode 5','阅读第 5 集','act-001#ep05-public-reader','6b2c9d4c8a6ddb6ab92ce860_hp-festive-tmib-desktop']\n  ];\n  function sync() {\n    const root = document.getElementById('app');\n    if (!root) return;\n    root.querySelectorAll('[data-social-club]').forEach(node => node.remove());\n    const html = document.documentElement, state = RT.rt;\n    if (state?.session !== 'ok' || state.brand !== 'curated' || html.dataset.mmdWorld !== 'public' ||\n        html.dataset.mmdApp !== '2027' || !root.classList.contains('next-lv')) return;\n    const view = root.dataset.view;\n    const home = view === 'home', status = view === 'membership';\n    const welcome = view === 'signup-success' && state.membership?.data?.access === 'granted';\n    if (!home && !status && !welcome) return;\n    const anchor = root.querySelector(home ? 'main > .next-member-strip' : status ? 'main .member-card' : 'main [data-signup-success]');\n    if (!anchor) return;\n    const lang = html.lang.startsWith('zh') ? 3 : html.lang.startsWith('en') ? 2 : 1;\n    const tr = (...a) => a[lang-1];\n    const host = document.createElement('section');\n    host.dataset.socialClub = view;\n    host.setAttribute('aria-label','MMD Social Club');\n    const box = host.attachShadow({mode:'open'});\n    const el = (tag, parent, text) => {\n      const n = document.createElement(tag);\n      if (text) n.textContent = text;\n      parent.append(n);\n      return n;\n    };\n    el('style',box,`\n      :host{display:block;margin:18px 0;min-width:0;max-width:100%;font:inherit}\n      article{background:#0b1028;color:#f7f4ef;border-radius:22px;padding:20px;overflow:hidden}\n      small{display:block;letter-spacing:.14em;color:#d7b477;font-size:11px}\n      h2{font:400 27px/1.15 Georgia,serif;margin:10px 0}\n      p{margin:8px 0 14px;font-size:14px}\n      a{color:inherit;text-decoration:none;display:flex;align-items:center;gap:12px;min-height:44px;font-size:14px}\n      a:focus-visible{outline:2px solid #d7b477;outline-offset:-2px}\n      .story{background:#191d32;border-radius:15px;margin:10px 0;overflow:hidden;padding-right:10px}\n      img{width:29%;aspect-ratio:1;object-fit:cover;object-position:50% 30%;flex:none}\n      .story:first-child{display:block;padding:0 0 14px}\n      .story:first-child img{width:100%;aspect-ratio:5/4;margin-bottom:10px}\n      .story:first-child span{display:block;padding:0 15px}\n      nav{display:flex;gap:16px;flex-wrap:wrap;color:#d7b477}\n      @media(prefers-reduced-motion:no-preference){\n        img{transition:transform .65s cubic-bezier(.22,.8,.28,1)}\n        a:is(:hover,:focus-visible) img{transform:scale(1.035)}\n        @supports(animation-timeline:view()){\n          .story{animation:arrive linear both;animation-timeline:view();animation-range:entry 0% entry 40%}\n          @keyframes arrive{from{opacity:.4;transform:translateY(14px)}to{opacity:1;transform:none}}\n        }\n      }`);\n    const panel = el('article',box);\n    function link(parent,url,key) {\n      const a = el('a',parent);\n      a.href = url;\n      a.referrerPolicy = 'no-referrer';\n      a.rel = 'noopener noreferrer';\n      a.addEventListener('click', () => host.dispatchEvent(new CustomEvent('mmd:social-click',\n        {bubbles:true,detail:{placement:view,content:key}})));\n      return a;\n    }\n    el('small',panel,'MMD SOCIAL CLUB');\n    if (home) {\n      el('h2',panel,'The Other Side of MMD');\n      el('p',panel,tr('เพราะบางมุม ต้องค่อย ๆ รู้จัก','Some things unfold slowly.','有些故事，值得慢慢了解。'));\n      const list = el('div',panel);\n      for (const row of stories) {\n        const a = link(list,'https://www.mmdbkk.com/tmib/'+row[4],row[0]);\n        a.className = 'story';\n        const img = el('img',a);\n        img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';\n        img.onerror = () => img.remove();\n        img.src = covers + row[5] + '.webp';\n        const span = el('span',a);\n        el('small',span,row[0]);\n        span.append(row[lang]+' ↗');\n      }\n    } else if (welcome) {\n      el('p',panel,tr('ยินดีต้อนรับครับ 🤍','Welcome 🤍','欢迎加入 🤍'));\n      link(panel,'https://www.mmdbkk.com/tmib/act-001#ep05-public-reader','preview').textContent =\n        tr('เปิด MMD Preview','Open MMD Preview','查看 MMD 预览')+' ↗';\n    } else {\n      el('p',panel,tr('ระหว่างที่รอใครบางคน…','While you wait…','在等待的时光里…'));\n    }\n    const nav = el('nav',panel);\n    link(nav,'https://www.facebook.com/mmdprive.bkk','facebook').textContent = 'Facebook ↗';\n    link(nav,'https://t.me/per_mmd','telegram').textContent = tr('คุยทาง Telegram','Contact on Telegram','通过 Telegram 联系')+' ↗';\n    anchor.after(host);\n  }\n  const original = render;\n  function enhanced(...args) {\n    const result = original.apply(this,args);\n    try { sync(); } catch { /* Presentation must never block membership actions. */ }\n    return result;\n  }\n  Object.assign(enhanced,original);\n  Object.defineProperty(enhanced,'socialInstalled',{value:true});\n  if (original.memberFlushHomeLinkInstalled) Object.defineProperty(enhanced,'memberFlushHomeLinkInstalled',{value:true});\n  render = enhanced;\n  sync();\n})();\n" ,{headers:h});
  }
  if (!confirm && !['/qa/next-lv/home-access','/qa/next-lv/membership','/member/kenji/profile',
        '/member/api/liff/profile','/qa/kenji-membership/signup/home/public',
        '/qa/kenji-membership/signup/home/private'].includes(path)) return out;
  // Never expose the session itself. Bind only already authorized responses.
  const sid=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!sid || (confirm && out.status!==204)) return out;
  h.set('x-mmd-qa-home-proof',await sha('qa-home-v1:'+sid));
  h.set('cache-control','private, no-store');
  return new Response(out.body,{status:out.status,statusText:out.statusText,headers:h});
})(r,e,c,homeBase3953,finish,"https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev","d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45",function adapt(source,watch,clear) {
  (function neutralRuntime(once) {
  once("const worldPending = () => rt.session === 'checking' && !worldInUrl && !OPENING.includes(current);",
       "const worldPending = () => rt.session !== 'ok';");
  once('app.innerHTML = `<main>${RT.pendingWorld()}</main>`;', [
    "document.documentElement.dataset.mmdApp = '2027';",
    "if (R.session !== 'checking') {",
    "  app.innerHTML = '<main role=\"status\"><a href=\"/my-mmd/entry\">ยังยืนยันบัญชีไม่ได้ · ลองอีกครั้ง</a></main>';",
    "  document.title = 'ยังยืนยันบัญชีไม่ได้';",
    "  delete document.documentElement.dataset.mmdWorld;",
    "  return;",
    "}",
    'app.innerHTML = `<main>${RT.pendingWorld()}</main>`;'
  ].join('\n    '));
})(once);
  function once(anchor,replacement) {
    if (source.split(anchor).length!==2) throw Error('QA runtime drift');
    source=source.replace(anchor,()=>replacement);
  }
  (function preferPublicReceipts(source,once){
  const start=source.indexOf("    if(world==='public'){\n      const profile=await fetch('/member/kenji/profile'");
  const end=source.indexOf("    if(world==='private'){",start);
  const valid="    if(!data.ok||data.world!==world||!Array.isArray(data.rows))throw Error();";
  if(start<0||end<=start||source.indexOf(valid)<end)throw Error('QA receipt reader drift');
  // Preserve the existing Curated demo only for a successful empty lookup.
  // A failed lookup must never show the demo in place of a confirmed receipt.
  const demo=source.slice(start,end);
  once(demo,'');
  once(valid,[
    valid,
    "    if(world==='public'&&data.rows.length){",
    "      const tiers=new Set(['MMD Member','Elite']);",
    "      for(const row of data.rows){",
    "        if(!tiers.delete(row.label)||typeof row.ref!=='string'||!/^[a-f0-9]{5}$/.test(row.ref)||",
    "           typeof row.end!=='string'||!(Date.parse(row.end)>Date.now()))throw Error();",
    "      }",
    "      if(badge)badge.textContent='QA · MY STATUS · ถาม Kenji ↗';",
    "    }",
    demo.replace("if(world==='public'){","if(world==='public'&&!data.rows.length){")
  ].join('\n'));
})(source,once);
  once('async function readHome(rt,m){',
    'const guard = ('+watch+')('+clear+');\n  async function readHome(rt,m,badge){\n    const fetch=guard.checked;');
  once("const badge=globalThis.document?.getElementById('qa-receipt-badge');",'');
  once('try{history.replaceState({...history.state,kenjiWorld:world}', 'if(guard.live())try{history.replaceState({...history.state,kenjiWorld:world}');
  once("await load('membership', async () => {","await load('membership', async () => {\n        const fetch=guard.checked;");
  once("if (response.status === 401) {","if (!guard.live()) return;\n        if (response.status === 401) {");
  once("const m = rt.membership?.data;\n    if (rt.session === 'required')", "if(!guard.live())return;\n    const m = rt.membership?.data;\n    if (rt.session === 'required')");
  once('await readHome(rt,m);',[
    'const snapshot={brand:rt.brand}, badge={};',
    '// readHome narrows the requested world synchronously, before its first await.',
    'const pending=readHome(snapshot,m,badge);',
    'rt.brand=snapshot.brand;',
    "if(rt.brand==='curated')m.access='checking';",
    'pending.then(async()=>{',
    '  if(!guard.live() || !await guard.confirm() || !guard.live())return;',
    "  if(!guard.live()||rt.session!=='ok'||rt.membership?.data!==m)return;",
    '  Object.assign(rt,snapshot);',
    "  const node=document.getElementById('qa-receipt-badge');",
    '  if(node)Object.assign(node,badge);',
    "  if(['home','sigil-home','membership'].includes(current))render();",
    '});'
  ].join('\n      '));
  once('const B = window.MMDBridge;', 'const B = window.MMDBridge;\n  homeStillLive=()=>guard.live();');
  once('const RT = (() => {','let homeStillLive;\nconst RT = (() => {');
  once('render = function () {\n  const R = RT.rt;', 'render = function () {\n  if(!homeStillLive())return;\n  const R = RT.rt;');
  once("if(data.source!==\'isolated_qa_receipt\')throw Error();","if((function displayTier(d) {\n  if (d?.source!=='isolated_qa_receipt' || d.qaOnly!==true || d.displayOnly!==true ||\n      d.membership_status!=='active' || d.actual_access!=='checking' ||\n      !/^\\d{4}-\\d{2}-\\d{2}$/.test(d.expiresAt) ||\n      !Number.isFinite(Date.parse(d.expiresAt)) ||\n      new Date(d.expiresAt).toISOString().slice(0,10)!==d.expiresAt ||\n      d.expiresAt<new Date(Date.now()+25200000).toISOString().slice(0,10)) return null;\n  if (d.tier==='Premium' && d.brand_audience==='sigil') return 'Premium';\n  if (d.tier==='Standard' && d.brand_audience==='public') return 'Curated';\n  return null;\n})(data)!=='Premium'||m.packageLabel!==data.tier||\n   m.status!==data.membership_status||m.expiresAt!==data.expiresAt||!m.levelVerified||m.simulated)throw Error();\nconst day=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(data.expiresAt));\nrt.qaHome=[{label:'Premium · สมาชิกปัจจุบัน',date:day,verified:true,access:data.actual_access,receiptOnly:true}];\nrt.qaReadError=null;\nif(badge)badge.textContent='QA · Premium · ถาม Kenji ↗';\nreturn;");
  once("(r.verified?\' · สิทธิ์เข้าใช้บริการ ", "(r.verified&&!r.receiptOnly?\' · สิทธิ์เข้าใช้บริการ ");
  return source;
},"function watchHome(clear) {\n  function marker() {\n    return document.cookie.split(/;\\s*/).find(c=>c.startsWith('__Host-mmdHomeEpoch=')) || '';\n  }\n  const initial = marker();\n  let stopped = false, proof;\n  function stop() {\n    if (!stopped) {\n      stopped = true;\n      clear();\n    }\n    return false;\n  }\n  function live() {\n    return !stopped && (initial === marker() || stop());\n  }\n  function frame() { if (live()) requestAnimationFrame(frame); }\n  frame();\n  window.cookieStore?.addEventListener('change',live);\n  for (const event of ['focus','pageshow','visibilitychange']) addEventListener(event,live,true);\n  addEventListener('pagehide',e=>{ if (e.persisted) stop(); });\n  async function checked(url,init) {\n    if (!live()) throw Error('Session changed');\n    const result = await window.fetch(url,init);\n    const current = result.headers.get('x-mmd-qa-home-proof');\n    if (result.status===401 && url==='/qa/next-lv/home-access' && live()) return result;\n    if (!live() || result.status===401 || !/^[a-f0-9]{64}$/.test(current||'') ||\n        (proof ? proof!==current : url!=='/qa/next-lv/home-access')) {\n      stop();\n      throw Error('Session unavailable');\n    }\n    proof = current;\n    return result;\n  }\n  async function confirm() {\n    try {\n      const r=await checked('/qa/next-lv/home-proof',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(5000)});\n      return (r.status===204 && live()) || stop();\n    } catch { return stop(); }\n  }\n  return {live,checked,confirm};\n}","function clearHome() {\n  state.access = 'unchecked';\n  for (const k of Object.keys(rt)) rt[k] = null;\n  rt.session = 'required';\n  rt.loading = {};\n  delete document.documentElement.dataset.mmdWorld;\n  document.body.removeAttribute('data-world');\n  document.title = 'กรุณาตรวจสอบบัญชีอีกครั้ง';\n  const link = document.createElement('a');\n  link.href = '/my-mmd/';\n  link.textContent = document.title;\n  const main=document.createElement('main');\n  main.setAttribute('role','status');\n  main.style.cssText='display:grid;place-items:center;padding:28px;margin:20vh auto;width:fit-content';\n  link.style.cssText='display:block;padding:14px 20px;background:#241e17;color:#fff4dd;border-radius:8px';\n  main.append(link);\n  document.body.replaceChildren(main);\n}");}};
})();

async function receiptProfile(request, env, read) {
  const url = new URL(request.url);
  const fail = status => ({status});
  if (env.QA_ENABLED !== 'true' || env.QA_PROFILE_PREVIEW !== 'true' ||
      env.MY_MMD_QA_MEMBER_SESSION !== 'true' ||
      url.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      !['/member/api/liff/profile','/my-mmd/qa/profile'].includes(url.pathname) ||
      url.search || request.method !== 'GET') return fail(403);
  const cookie = request.headers.get('cookie') || '';
  if ((cookie.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length !== 1) return fail(401);
  try {
    const response = await read(new Request(url.origin+'/qa/next-lv/membership',
      {headers:{cookie}, redirect:'manual'}),env);
    if (response.status!==200) return fail([401,403].includes(response.status)?response.status:503);
    const result = await response.json();
    const m = result.member;
    if (result.qaOnly!==true || result.source!=='isolated_qa_receipt' ||
        result.error || result.ok===false || result.simulated || result.reviewRequired ||
        !m || !['Premium','Standard'].includes(m.tier) || m.state!=='active' ||
        m.simulated || m.reviewRequired || m.actual_access==='restricted' ||
        typeof m.expiresAt!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.expiresAt) ||
        new Date(m.expiresAt).toISOString().slice(0,10)!==m.expiresAt ||
        m.expiresAt<new Date(Date.now()+7*3600000).toISOString().slice(0,10)) return fail(503);
    return {status:200,data:{qaOnly:true,source:result.source,displayOnly:true,
      tier:m.tier,membership_status:m.state,expiresAt:m.expiresAt,
      brand_audience:m.tier==='Premium'?'sigil':'public',actual_access:'checking'}};
  } catch { return fail(503); }
}

import {wrapSource} from './qa-story-source.mjs';
import {wrapPayments} from './qa3941.mjs';
export default wrapPayments(wrapSource(stagedHome));
