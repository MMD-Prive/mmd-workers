import { withAccountEpoch } from '../../member-dashboard-chat-worker/src/my-mmd-session-epoch.mjs';
import { handleMemberProfiles, MEMBER_PROFILES_PANEL_PATH } from './member-profiles.js';
import { withMembershipOffers } from './membership-promotions-client.js';
import { handleMemberEmailRecovery } from './member-email-recovery.js';
import {memberJobHistory} from './owned-job-history.js';
import {readCouponOwner} from './member-app-api-runtime.js';
import { directRenewal } from './direct-renewal.js';
import {canonicalMemberLiffRedirect} from './liff-canonical-entry.js';
import live from '../live-baseline/member-pages-worker.js';
import {withReferenceWorker} from './liff-request-reference.js';
import liffSignupCheckout from './liff-stable-session-binding.js';
import {isLiffSignupSession} from './liff-identity-foundation.js';
import {PUBLIC_JSON_BODY_MAX_BYTES,readBoundedJsonObject} from './bounded-json.js';
import {handleDoubleMomentCheckout,isDoubleMomentCheckoutRequest} from './double-moment-checkout.js';
import {handleMemberClientCredits,isMemberClientCreditsRequest} from './member-app-client-credits.js';
import {handleMemberAppSessionApi} from './member-app-session.js';
import {readMemberAppSession, handleVFinalCoupons} from './member-app-api.js';
import {handleLiffPromotionPurchase,isLiffPromotionPurchasePath} from './liff-promotion-purchase.js';
import {applyConsolePresentation} from './model-console-live-presentation.js';
import {applyLiffPublicBrandLogo} from './liff-public-brand-logo.js';
import {handlePublicMembershipPayment,isPublicMembershipPaymentPath} from './public-membership-payment.js';
import {isMemberAttentionRequest,handleMemberAttention} from './member-attention.js';
import {handleFirstContact,isFirstContactPath} from './first-contact.js';
import {isPreviewHandoffIssuer,issuePreviewHandoff} from './first-contact-preview-handoff.js';
import {isMemberFlushDiscoveryRequest} from './member-flush-discovery-route.js';
import {isDriveReconcileRequest,handleDriveReconcile} from './drive-access-reconcile.js';
import {isTmibReaderPath,handleTmibReader} from './tmib-reader.mjs';
import {readCanonicalMemberProfile} from './my-mmd-canonical-entitlement-bridge.js';

export * from '../live-baseline/member-pages-worker.js';
export {CustomerRequestMutationCoordinator} from './customer-request-mutation-live.js';
export {CustomerRequestQuotaCoordinator} from './customer-request-quota-durable-object.js';

// Retain the exact deployed identity/recovery handlers and durable classes.
// Only the existing Console/credit routes use their newer local handlers.
const pages = {
  ...live,
  async fetch(request,env={},ctx) {
    const url=new URL(request.url);
    // Only the apex shell is new. Keep the deployed list and photo authorization paths.
    if (url.pathname.replace(/\/+$/, '') === MEMBER_PROFILES_PANEL_PATH)
      return handleMemberProfiles(request,env,{readSession:readMemberAppSession});
    // Dispatch the reviewed guard before the frozen live baseline.
    if(isDriveReconcileRequest(request))return handleDriveReconcile(request,env);
    if(isTmibReaderPath(url.pathname))return handleTmibReader(request,env,readMemberAppSession,readCanonicalMemberProfile);
    if (url.pathname === '/member/api/liff/recovery' && request.headers.get('x-mmd-recovery') === 'email-otp')
      return handleMemberEmailRecovery(request, env);
    if(isMemberFlushDiscoveryRequest(request)) {
      const {handleMemberFlushDiscovery}=await import('./member-flush-discovery.js');
      return handleMemberFlushDiscovery(request,env);
    }
    if(url.hostname==='member-pages-worker.internal'&&url.pathname.startsWith('/__internal/kenji/owned-jobs'))
      return memberJobHistory(request,env,readCouponOwner);
    // Handle the complete route before the frozen baseline or any write-on-read hooks.
    if (url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') === '/api/member/app/coupons')
      return handleVFinalCoupons(request, env);
    if(isPreviewHandoffIssuer(url))return issuePreviewHandoff(request,env);
    const canonicalEntry=canonicalMemberLiffRedirect(request);
    if(canonicalEntry)return canonicalEntry;
    const renewal=await directRenewal(request,env);
    if(renewal)return renewal;
    if(isFirstContactPath(url))return handleFirstContact(request,env);
    // Keep catalog and purchase on the same maintained policy, not the frozen baseline.
    if(isPublicMembershipPaymentPath(request.url))return handlePublicMembershipPayment(request,env);
    if(isMemberAttentionRequest(request))return handleMemberAttention(request,env);
    if(isDoubleMomentCheckoutRequest(request))return handleDoubleMomentCheckout(request,env);
    if(isMemberClientCreditsRequest(request))return handleMemberClientCredits(request,env);
    if(isLiffPromotionPurchasePath(request.url))return handleLiffPromotionPurchase(request,env);
    const path=url.pathname.replace(/\/+$/,'');
    const sigilAftercare = path === '/api/member/app/session/current' &&
      (url.searchParams.get('view') === 'sigil-aftercare' || url.searchParams.get('include') === 'sigil-aftercare');
    if(sigilAftercare||path==='/api/member/app/session/travel'||path==='/api/member/app/session/travel/photo') {
      return handleMemberAppSessionApi(request,env,readMemberAppSession);
    }
    return withReferenceWorker(request,env,ctx,async scopedEnv => {
      const liffPath = path.toLowerCase().replace(/\/{2,}/g, '/');
      if (request.method === 'POST' && liffPath === '/member/api/liff/start'
        && request.headers.get('x-mmd-signup-view') === 'signup22') {
        const parsed = await readBoundedJsonObject(request.clone(), PUBLIC_JSON_BODY_MAX_BYTES);
        const intent = parsed.ok && String(parsed.value.liff_intent ?? parsed.value.intent ?? '').trim().toLowerCase();
        if (intent === 'signup') return liffSignupCheckout.fetch(request, scopedEnv, ctx);
      }
      if (request.method === 'POST' && ['/member/api/liff/package', '/member/api/liff/payment-intent'].includes(liffPath)) {
        let signup;
        try {
          signup = await isLiffSignupSession(request, scopedEnv);
        } catch {
          return Response.json({ok:false,error:{code:'LIFF_SESSION_UNAVAILABLE'}}, {status:503});
        }
        if (signup) return liffSignupCheckout.fetch(request, scopedEnv, ctx);
      }
      const handler = request.method === 'GET' && ['/member/api/liff/profile', '/api/member/app/profile', '/api/member/app/dashboard', '/api/member/app/membership'].includes(path)
        ? (await import('./runtime-index.js')).default
        : live;
      const response = await applyConsolePresentation(request,await handler.fetch(request,scopedEnv,ctx));
      // The frozen LIFF handler returns only the receipt. Read eligibility with its new session.
      if (path === '/member/api/liff/start' && request.headers.get('x-mmd-status-view') === 'status22' &&
          response.ok && env.RECOVERY_EMAIL?.send && response.headers.get('content-type')?.includes('application/json')) {
        try {
          const body = await response.clone().json();
          const receipt = body.data?.identity_recovery;
          if (body.data?.member_resolved === false && receipt?.state === 'review_required' &&
              /^IMR-[A-F0-9]{20}$/.test(receipt.merge_request_id)) {
            const cookies = response.headers.getSetCookie().filter(c => c.startsWith('__Host-mmd_liff_session='));
            if (cookies.length !== 1) return response;
            const probe = new Request(new URL('/member/api/liff/recovery',request.url), {
              method:'POST', headers:{origin:request.headers.get('origin') || '', 'content-type':'application/json',
                'x-mmd-recovery':'email-otp',cookie:cookies[0].split(';')[0]},
              body:JSON.stringify({op:'inspect',merge_request_id:receipt.merge_request_id})});
            const check = await handleMemberEmailRecovery(probe, scopedEnv);
            if (check.ok) {
              const state = (await check.json()).data?.state;
              if (state === 'email_otp') receipt.email_otp = true;
              if (state === 'owner_review') receipt.email_verified = true;
              const headers = new Headers(response.headers);
              headers.delete('content-length');
              headers.set('cache-control','private, no-store');
              return Response.json(body,{headers,status:response.status});
            }
          }
        } catch { /* Keep the original manual review receipt on unavailable evidence. */ }
      }
      return applyLiffPublicBrandLogo(request,response);
    });
  },
};

// Signal actual session changes, including login and logout served by the live baseline.
export default withAccountEpoch({
  ...pages,
  fetch: (request,env={},ctx) => withMembershipOffers(request,env,() => pages.fetch(request,env,ctx)),
});

// Private RPC for the staging gateway. Only a display summary crosses the binding.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {readQaHomeAudience} from './my-mmd-canonical-entitlement-bridge.js';
function qaPremiumStatus(state) {
  if (state === 'premium-active') return 'active';
  if (state === 'premium-grace') return 'grace';
  return null;
}
export class QaLineProfile extends WorkerEntrypoint {
  async readHomeAudience(subject) {
    if (this.env.QA_LINE_PROFILE_ENABLED !== 'true') return null;
    const state = await this.env.QA_APPROVED_PROFILE.readPremiumGrace(subject);
    if (state === 'outside-approved-link') {
      // Retain ordinary Curated entry. Only the approved Reader can confirm Private here.
      return await readQaHomeAudience(this.env, subject) === 'public' ? 'public' : null;
    }
    return qaPremiumStatus(state) ? 'sigil' : null;
  }
  // Keep the existing RPC signature for the staging Gateway.
  async readPremiumGrace(subject) {
    if (this.env.QA_LINE_PROFILE_ENABLED !== 'true') return null;
    const status = qaPremiumStatus(await this.env.QA_APPROVED_PROFILE.readPremiumGrace(subject));
    return status
      ? {tier:'Premium',membership_status:status,brand_audience:'sigil',actual_access:'checking'}
      : null;
  }
}
