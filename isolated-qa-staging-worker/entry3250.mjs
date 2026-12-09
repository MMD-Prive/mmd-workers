import {handleSigilMemberEntry, QA_MEMBER_ORIGIN} from './isolated-qa-staging-worker/sigil-member-entry.mjs';
import {stageAccess} from './staging-access.mjs';
import {readSmallBody} from './gateway.mjs';
import {verifyLineToken} from './identity-verification.mjs';
import {withRenewalTracking} from './renewal-tracking-qa.mjs';

import {curatedPaymentHistory} from './curated-payment-history.mjs';
import {recentQa} from './recent-qa.mjs';import {skin} from './hardlock-home.mjs';import base from './account.mjs';import {bookingFixture} from './fixture3250.mjs';export default {async fetch(r,e,c){const uRecent=new URL(r.url);if (uRecent.origin === QA_MEMBER_ORIGIN) {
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
