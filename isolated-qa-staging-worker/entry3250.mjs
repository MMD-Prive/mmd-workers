import {reviewJobs,reviewUrl} from "./qa-kenji-job-reader.mjs";
import {vfinalCoupons} from './vfinal-coupons.mjs';
import {autoRenewal} from './isolated-qa-staging-worker/renewal-auto.mjs';
import {isHomeAccountSwitch,isMyMmdHomeLiffRequest} from './my-mmd-home-return.mjs';
import {renderLiffHomeReturnShell} from './liff-home-return-shell.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {handleSigilMemberEntry, QA_MEMBER_ORIGIN} from './isolated-qa-staging-worker/sigil-member-entry.mjs';
import {stageAccess} from './staging-access.mjs';
import {readSmallBody} from './gateway.mjs';
import {verifyLineToken} from './identity-verification.mjs';
import {withRenewalTracking} from './renewal-tracking-qa.mjs';

import {curatedPaymentHistory} from './curated-payment-history.mjs';
import {recentQa} from './recent-qa.mjs';import {skin} from './hardlock-home.mjs';import base from './account.mjs';import {bookingFixture} from './fixture3250.mjs';export default {async fetch(r,e,c){const uRecent=new URL(r.url);
if(r.url===reviewUrl)return reviewJobs(r,e,req=>base.fetch(req,e,c));
if (uRecent.origin === QA_MEMBER_ORIGIN) {
  if (uRecent.pathname === '/api/member/app/coupons') return vfinalCoupons(r,e,stageAccess);
  const auto = await autoRenewal(r,e,{verifyLineToken,stageAccess,readSmallBody,skin});
  if (auto) return auto;
  if (e.QA_PROFILE_PREVIEW === 'true' && r.method === 'GET'
      && (isMyMmdHomeLiffRequest(r) || uRecent.pathname === '/my-mmd/entry')) {
    const headers = {'Cache-Control':'private, no-store'};
    const homeLiff = isMyMmdHomeLiffRequest(r);
    const switching = homeLiff && isHomeAccountSwitch(r);
    if (e.QA_ENABLED === 'true' && homeLiff && (switching || uRecent.searchParams.has('state'))) {
      return renderLiffHomeReturnShell(r,{LINE_LIFF_ID:e.QA_LIFF_ID},null,switching);
    }
    const access = await stageAccess(r,e);
    if (access.status === 401) {
      return renderLiffHomeReturnShell(r,{LINE_LIFF_ID:e.QA_LIFF_ID});
    }
    if (access.status !== 200) return new Response('ยังยืนยันสิทธิ์เข้า Home ไม่ได้',{status:access.status,headers});
    try {
      const account = await verifiedHomeAccount(r,e);
      const audience = account?.subject && await e.QA_LINE_PROFILE.readHomeAudience(account.subject);
      if (!audience) return new Response('กำลังตรวจสอบสถานะสมาชิก',{status:503,headers});
      if (audience !== (access.privateMember ? 'sigil' : 'public')) {
        return new Response('ยังยืนยันสิทธิ์เข้า Home ไม่ได้',{status:403,headers});
      }
    } catch {
      return new Response('กำลังตรวจสอบสถานะสมาชิก',{status:503,headers});
    }
    return new Response(null,{status:303,headers:{...headers,Location:'/my-mmd/home'}});
  }
  if (e.QA_PROFILE_PREVIEW === 'true' && uRecent.pathname === '/member/api/liff/profile') {
    const reply = (status, body) => Response.json(body, {status,headers:{'Cache-Control':'private, no-store'}});
    if (r.method !== 'GET') return reply(405,{ok:false});
    if (e.QA_ENABLED !== 'true' || !e.QA_LINE_PROFILE) return reply(503,{ok:false});
    try {
      const account = await verifiedHomeAccount(r,e);
      if (!account?.subject) return reply(401,{ok:false});
      const data = await e.QA_LINE_PROFILE.readPremiumGrace(account.subject);
      return data ? reply(200,{ok:true,data}) : reply(503,{ok:false,state:'checking'});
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
