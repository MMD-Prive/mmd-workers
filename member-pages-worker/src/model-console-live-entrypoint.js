import {canonicalMemberLiffRedirect} from './liff-canonical-entry.js';
import live from '../live-baseline/member-pages-worker.js';
import {withReferenceWorker} from './liff-request-reference.js';
import {handleDoubleMomentCheckout,isDoubleMomentCheckoutRequest} from './double-moment-checkout.js';
import {handleMemberClientCredits,isMemberClientCreditsRequest} from './member-app-client-credits.js';
import {handleMemberAppSessionApi} from './member-app-session.js';
import {readMemberAppSession} from './member-app-api.js';
import {handleLiffPromotionPurchase,isLiffPromotionPurchasePath} from './liff-promotion-purchase.js';
import {applyConsolePresentation} from './model-console-live-presentation.js';
import {applyLiffPublicBrandLogo} from './liff-public-brand-logo.js';
import {handlePublicMembershipPayment,isPublicMembershipPaymentPath} from './public-membership-payment.js';
import {isMemberAttentionRequest,handleMemberAttention} from './member-attention.js';
import {handleFirstContact,isFirstContactPath} from './first-contact.js';
import {isPreviewHandoffIssuer,issuePreviewHandoff} from './first-contact-preview-handoff.js';

export * from '../live-baseline/member-pages-worker.js';
export {CustomerRequestMutationCoordinator} from './customer-request-mutation-live.js';
export {CustomerRequestQuotaCoordinator} from './customer-request-quota-durable-object.js';

// Retain the exact deployed identity/recovery handlers and durable classes.
// Only the existing Console/credit routes use their newer local handlers.
export default {
  ...live,
  async fetch(request,env={},ctx) {
    const url=new URL(request.url);
    if(isPreviewHandoffIssuer(url))return issuePreviewHandoff(request,env);
    const canonicalEntry=canonicalMemberLiffRedirect(request);
    if(canonicalEntry)return canonicalEntry;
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
      const handler = request.method === 'GET' && path === '/member/api/liff/profile'
        ? (await import('./runtime-index.js')).default
        : live;
      const response = await applyConsolePresentation(request,await handler.fetch(request,scopedEnv,ctx));
      return applyLiffPublicBrandLogo(request,response);
    });
  },
};

// Private RPC for the staging gateway. Only a display summary crosses the binding.
import {WorkerEntrypoint} from 'cloudflare:workers';
import {readQaHomeAudience,readQaPremiumGraceSummary} from './my-mmd-canonical-entitlement-bridge.js';
export class QaLineProfile extends WorkerEntrypoint {
  async readHomeAudience(subject) {
    if (this.env.QA_LINE_PROFILE_ENABLED !== 'true') return null;
    return readQaHomeAudience(this.env, subject);
  }
  async readPremiumGrace(subject) {
    if (this.env.QA_LINE_PROFILE_ENABLED !== 'true') return null;
    return readQaPremiumGraceSummary(this.env, subject);
  }
}
