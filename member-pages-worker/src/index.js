import liffFoundation from "./liff-stable-session-binding.js";
import { handleLiffMemberShell, isLiffMemberShellPath } from "./liff-member-shell.js";
import { decorateMemberLiffJobClaim } from "./job-identity-member-claim.js";
import { handlePublicCareBackWishRoute, isPublicCareBackWishPath } from "./public-care-back-wish.js";
import {
  handleCanonicalCareBackLinkWish,
  handleCareBackLiffOrchestrator,
  isCanonicalCareBackLinkWishRequest,
  isCareBackLiffOrchestratorRequest,
} from "./care-back-liff-orchestrator.js";
import {
  handleCareBackPhase1RecoveryLiff,
  isCareBackPhase1RecoveryLiffCandidate,
} from "./care-back-phase1-recovery.js";
import { handleFindMemberApi, isFindMemberApiPath } from "./find-member-api.js";
import { handleMemberEmailRecovery, isMemberEmailRecoveryPath } from "./member-email-recovery.js";
import { handleMmsMemberPrebookingRead, isMmsMemberPrebookingReadPath } from "./mms-member-prebooking-read.js";
import { handleMmsServiceZoneCatalog, isMmsServiceZoneCatalogPath } from "./mms-service-zone-catalog.js";
import { handleMemberAppApi, isMemberAppApiPath } from "./member-app-api.js";
import { handleTmibStoryAccess, isTmibStoryAccessPath } from "./tmib-story-access.js";
import { handlePublicMembershipPayment, isPublicMembershipPaymentPath } from "./public-membership-payment.js";
import { handleLiffPromotionPurchase, isLiffPromotionPurchasePath } from "./liff-promotion-purchase.js";
import { handleLiffRenewalCard, isLiffRenewalCardPath } from "./liff-renewal-card.js";
import { handleMemberPaymentsBff, isMemberPaymentsBffPath } from "./member-payments-bff.js";
import { handleBlackCardPayment, isBlackCardPaymentPath } from './blackcard-payment.js';
import { handleTmibAct001Content, isTmibAct001ContentPath } from "./tmib-act001-content.js";
import { handleTmibAct001Media, isTmibAct001MediaPath } from "./tmib-media-lazy-seed.js";
import {
  ensureMemberHistoryRecoveryOnAccess,
  isMemberHistoryOnAccessPath,
} from "./member-history-on-access.js";
import {
  handleMemberHistoryRecoveryRequest,
  isLiffHistoryRecoveryStartPath,
  isMemberHistoryRecoveryPath,
  scheduleMemberHistoryRecoveryFromLiffResponse,
} from "./member-history-recovery.js";
import {
  applyMyMmdCanonicalEntitlementResponse,
  handleMyMmdWelcomeContext,
  isMyMmdWelcomeContextPath,
  prepareMyMmdCanonicalEntitlementContext,
} from "./my-mmd-canonical-entitlement-bridge.js";
import {
  applyMyMmdLifetimePointsResponse,
  prepareMyMmdLifetimePointsContext,
} from "./my-mmd-lifetime-points.js";
import {
  decorateLiffShellWithClientDiagnostic,
  handleLiffClientDiagnostic,
  isLiffClientDiagnosticPath,
} from "./liff-client-runtime-diagnostic.js";
import { handleMmsCustomerHistoryPage } from "./mms-customer-history-page.js";
import { isMmsCustomerHistoryPage } from "../../shared/mms-customer-history-route.mjs";
import { handleMemberTelegramBind, isMemberTelegramBindPath } from "./member-telegram-bind.js";
import { handleMedicalVerifiedRequest, isMedicalVerifiedRequestPath } from "./medical-verified-request.js";
import { queueAuthorityEvent } from "../../shared/posthog-authority-events.mjs";
import { HISTORY_PREVIEW_PATH, handleMemberHistoryPreview } from "./member-history-preview.js";
import { handleFirstContact, isFirstContactPath } from "./first-contact.js";
import { isPreviewHandoffIssuer, issuePreviewHandoff } from "./first-contact-preview-handoff.js";

function queueVerifiedLiffSessionEvent(request, response, env, ctx) {
  if (request.method !== "POST" || !response?.ok) return;
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/member/api/liff/start") return;

  const setCookie = response.headers.get("set-cookie") || "";
  const match = setCookie.match(/(?:^|[,;]\s*)__Host-mmd_liff_session=([^;,s]+)/i);
  const sessionToken = String(match?.[1] || "").trim();
  if (!sessionToken) return;

  queueAuthorityEvent(ctx, env, {
    event: "my_mmd_session_started",
    authority: "member-pages-worker",
    scope: "my_mmd",
    distinctValue: sessionToken,
    insertValue: sessionToken,
    properties: {
      surface: "my_mmd",
      flow: "my_mmd_login",
      world: "member",
      status: "verified",
      route: "/member/api/liff/start",
    },
  });
}

export * from "./legacy-member-pages.js";
export { CareBackBirthdayWishCoordinator } from "./care-back-birthday-wish-coordinator.js";
export { RememberedLoginDevice } from "./liff-remembered-login-device.js";

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    if (isPreviewHandoffIssuer(url)) return issuePreviewHandoff(request, env);
    if (isFirstContactPath(url)) return handleFirstContact(request, env);
    if (url.pathname === HISTORY_PREVIEW_PATH) return handleMemberHistoryPreview(request, env);

    // TMIB Long Story routes resolve before generic response decorators. Media
    // keeps the canonical session/signature gate and may migrate a missing
    // source object into private R2 only after those checks have passed.
    if (isTmibAct001ContentPath(url)) return handleTmibAct001Content(request, env);
    if (isTmibAct001MediaPath(url)) return handleTmibAct001Media(request, env);
    if (isTmibStoryAccessPath(url)) return handleTmibStoryAccess(request, env);
    if (isPublicMembershipPaymentPath(url)) return handlePublicMembershipPayment(request, env);
    if (isLiffPromotionPurchasePath(url)) return handleLiffPromotionPurchase(request, env);
    if (isLiffRenewalCardPath(url)) return handleLiffRenewalCard(request, env);
    if (isBlackCardPaymentPath(url)) return handleBlackCardPayment(request, env);
    if (isMemberPaymentsBffPath(url)) return handleMemberPaymentsBff(request, env);
    if (isMemberTelegramBindPath(url)) return handleMemberTelegramBind(request, env);
    if (isMedicalVerifiedRequestPath(url)) {
      try {
        return await handleMedicalVerifiedRequest(request, env);
      } catch (error) {
        return Response.json({ ok: false, error: { code: String(error?.code || "MEDICAL_REQUEST_UNAVAILABLE") } }, { status: Number(error?.status) || 503, headers: { "cache-control": "no-store" } });
      }
    }

    // Boss Per-approved Phase 1 compensation is intentionally coupon-only and
    // bound to the server-verified LINE session. It must remain available even
    // when historical membership reconstruction is not yet complete, and it
    // never widens membership, Points, or private access.
    if (isCareBackPhase1RecoveryLiffCandidate(url)) {
      try {
        const recovered = await handleCareBackPhase1RecoveryLiff(request, env);
        if (recovered) return recovered;
      } catch (error) {
        console.warn({
          event: "care_back_phase1_recovery_liff_failed",
          failure_class: String(error?.code || error?.message || "unknown").slice(0, 80),
        });
      }
    }

    // This minimal preflight reads only the authenticated session and canonical
    // protected entitlement. It bypasses history recovery and profile projections.
    if (isMyMmdWelcomeContextPath(url)) return handleMyMmdWelcomeContext(request, env);

    const canonicalContext = await prepareMyMmdCanonicalEntitlementContext(request, env);
    if (canonicalContext?.unavailable) {
      return Response.json({
        ok: false,
        state: "checking",
        error: { code: "MEMBER_PROFILE_REFRESH_UNAVAILABLE" },
      }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    const lifetimePointsContext = await prepareMyMmdLifetimePointsContext(request, env);
    const finish = async (response) => {
      const canonical = await applyMyMmdCanonicalEntitlementResponse(request, response, canonicalContext);
      return applyMyMmdLifetimePointsResponse(request, canonical, lifetimePointsContext);
    };

    if (isMmsServiceZoneCatalogPath(url)) return finish(await handleMmsServiceZoneCatalog(request, env));
    if (request.method === "GET" && isMmsMemberPrebookingReadPath(url)) return finish(await handleMmsMemberPrebookingRead(request, env));
    if (isMemberHistoryRecoveryPath(url)) return finish(await handleMemberHistoryRecoveryRequest(request, env, ctx));
    if (isMemberAppApiPath(url)) {
      await ensureMemberHistoryRecoveryOnAccess(request, env, ctx);
      return finish(await handleMemberAppApi(request, env));
    }
    if (isMemberEmailRecoveryPath(url)) return finish(await handleMemberEmailRecovery(request, env));
    if (isFindMemberApiPath(url)) return finish(await handleFindMemberApi(request, env));
    if (isLiffClientDiagnosticPath(url)) return finish(await handleLiffClientDiagnostic(request, env));
    if (isCareBackLiffOrchestratorRequest(request)) {
      return finish(await handleCareBackLiffOrchestrator(request, env, ctx));
    }
    if (isCanonicalCareBackLinkWishRequest(request)) {
      return finish(await handleCanonicalCareBackLinkWish(request, env, ctx));
    }
    if (isPublicCareBackWishPath(url)) return finish(await handlePublicCareBackWishRoute(request, env));
    if (isMmsCustomerHistoryPage(request)) {
      return handleMmsCustomerHistoryPage(request, env);
    }
    if (isLiffMemberShellPath(url)) {
      const response = handleLiffMemberShell(request, env);
      const diagnostic = decorateLiffShellWithClientDiagnostic(response);
      return finish(await decorateMemberLiffJobClaim(diagnostic, request));
    }
    if (isLiffHistoryRecoveryStartPath(url)) {
      const response = await liffFoundation.fetch(request, env, ctx);
      scheduleMemberHistoryRecoveryFromLiffResponse(response, env, ctx);
      queueVerifiedLiffSessionEvent(request, response, env, ctx);
      return finish(response);
    }
    if (isMemberHistoryOnAccessPath(url)) {
      await ensureMemberHistoryRecoveryOnAccess(request, env, ctx);
    }
    return finish(await liffFoundation.fetch(request, env, ctx));
  },
};
