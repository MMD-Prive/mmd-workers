import { handleModelProfileDiscovery } from "./model-discovery-viewer.js";
import { isMemberBookingPath, handleMemberBooking } from './member-booking-flow.js';
export { MemberBookingCoordinator } from './member-booking-coordinator.js';
import { DISCOVERY_VIEWER_PATH, handleDiscoveryViewer, attachDiscoverySession } from "./booking-discovery-viewer.js";
import { isEmsAlbumRequest, handleEmsAlbums } from './member-ems-albums.js';
import {isPersonalMainRequest, handlePersonalMain} from "./member-personal-main.js";
import { isMemberAttentionRequest, handleMemberAttention } from "./member-attention.js";
import { isMemberUpdatesRequest, handleMemberUpdates } from "./member-updates.js";
import { handleMemberProfiles, isMemberProfilesRequest } from "./member-profiles.js";
import { isMemberFlushDiscoveryRequest } from "./member-flush-discovery-route.js";
import { readMemberAppSession } from "./member-app-api.js";
import { readEntitlementSnapshot } from "../../auth-worker/src/my-mmd-runtime-index.js";
import baseWorker from "./index.js";
import { MemberResolverDiagnosticEntrypoint } from "./resolver-diagnostic-entrypoint.js";
import { authorityRuntimeHealth } from "../../shared/posthog-authority-events.mjs";
import { rewritePendingStatusStartResponse } from "./liff-status-resolution-guard.js";
import { isDriveBootstrapCandidate, tryDriveMemberBootstrap } from "./drive-member-bootstrap-runtime.js";
import { isDriveReconcileRequest, handleDriveReconcile } from "./drive-access-reconcile.js";
import { withDriveBootstrapDiagnostic } from "./drive-bootstrap-debug.js";
import { withDashboardLiffChannelCompatibility } from "./liff-dashboard-channel-compat.js";
import { withStatusFirstMemberResolver } from "./liff-status-first-member-resolver.js";
import { applyMyMmdFastTrustResponse } from "./my-mmd-fast-trust-response.js";
import { augmentMemberModelWishNotes } from "./member-model-wish-notes.js";
import { recoverVerifiedLiffStartAsPendingIdentity } from "./liff-start-pending-identity-fallback.js";
import { attachTraceId, createLiffResolutionTrace, createLiffShellBoundaryTrace } from "./liff-resolution-trace.js";
import { applyMyMmdRenewalPageResponse } from "./liff-renewal-page-response.js";
import { withLiffRenewalEligibility } from "./liff-renewal-eligibility.js";
import { RENEWAL_VERIFIED_SESSION } from "./renewal-session-context.js";
import { readMyMmdVerifiedPointsContext } from "./my-mmd-lifetime-points.js";
import {
  handleMemberClientCredits,
  isMemberClientCreditsRequest,
} from "./member-app-client-credits.js";
import {
  handleTrustedCareBackBookingApproval,
  isTrustedCareBackBookingApproval,
} from "./care-back-trusted-booking-approval.js";
import {
  handleTrustedCareBackCodeRoute,
  isTrustedCareBackCodeRedemption,
} from "./care-back-code-redemption.js";
import {
  handleKenjiLineMemberTruth,
  isKenjiLineMemberTruthRequest,
} from "./kenji-line-member-truth.js";
import {
  handleKenjiMemberSessionTruth,
  isKenjiMemberSessionTruthRequest,
} from "./kenji-member-session-truth.js";
import {
  handleHypeMemberWallet,
  isHypeMemberWalletRequest,
} from "./hype-member-wallet-projection.js";
import {
  handleHypeShopOrders,
  isHypeShopOrdersRequest,
} from "./hype-shop-orders-projection.js";
import {
  handleOwnerMyMmdRecoveryDiagnosticRpc,
  isOwnerMyMmdRecoveryDiagnosticRpc,
} from "./owner-my-mmd-recovery-diagnostic.js";
import {
  handleKenjiLineMemberTruthHealth,
  isKenjiLineMemberTruthHealthRequest,
} from "./kenji-line-member-truth-health.js";
import {
  handleModelDriveDirectoryRequest,
  isModelDriveDirectoryRequest,
} from "./model-drive-directory.js";
import {
  handlePrivatePreview,
  isPrivatePreviewRequest,
  PrivatePreviewGate,
} from "./private-preview.js";
import { handlePrivateTeaser, isPrivateTeaserRequest, handleProfileMedia, isProfileMediaRequest } from "./private-teaser.js";
import { handleMemberCustomerRequest, isMemberCustomerRequestPath } from "./member-customer-requests.js";
import { handleMemberReplySnapshot, isMemberReplySnapshotPath, scheduleMemberReplySnapshots } from "./member-reply-snapshot.js";

export * from "./legacy-member-pages.js";
export { CareBackBirthdayWishCoordinator } from "./care-back-birthday-wish-durable-object.js";
export { CustomerRequestQuotaCoordinator } from "./customer-request-quota-durable-object.js";
export { CustomerRequestMutationCoordinator } from "./customer-request-mutation-durable-object.js";
export { RememberedLoginDevice } from "./liff-remembered-login-device.js";
export { PrivatePreviewGate };
export { MemberResolverDiagnosticEntrypoint };

const CARE_BACK_WEBVIEW_PATHS = new Set([
  "/member/api/care-back/public-wish",
  "/member/api/care-back/public-wish/",
  "/member/api/care-back/link-wish",
  "/member/api/care-back/link-wish/",
]);
const CARE_BACK_WEB_ORIGINS = new Set([
  "https://mmdbkk.com",
  "https://www.mmdbkk.com",
]);

export function normalizeCareBackWebViewOrigin(request) {
  if (!(request instanceof Request) || request.method !== "POST") return request;
  let url;
  try { url = new URL(request.url); } catch { return request; }
  if (!CARE_BACK_WEBVIEW_PATHS.has(url.pathname) || !CARE_BACK_WEB_ORIGINS.has(url.origin)) return request;
  if (String(request.headers.get("origin") || "").trim()) return request;

  const fetchSite = String(request.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  const referer = String(request.headers.get("referer") || "").trim();
  let trustedSameSite = fetchSite === "same-origin" || fetchSite === "same-site";
  if (!trustedSameSite && referer) {
    try { trustedSameSite = new URL(referer).origin === url.origin; } catch { trustedSameSite = false; }
  }
  if (!trustedSameSite) return request;

  const headers = new Headers(request.headers);
  headers.set("origin", url.origin);
  headers.set("x-mmd-webview-origin-normalized", "care-back-v1");
  return new Request(request, { headers });
}

async function fetchBaseWithRenewal(request, env, ctx) {
  const response = await withLiffRenewalEligibility(request, env,
    session => baseWorker.fetch(request, session ? { ...env, [RENEWAL_VERIFIED_SESSION]: session } : env, ctx),
    { readSession: readMemberAppSession, readSpend: readMyMmdVerifiedPointsContext });
  return applyMyMmdRenewalPageResponse(request, response);
}

const worker = {
  async fetch(request, env, ctx) {
    if (isEmsAlbumRequest(request)) return handleEmsAlbums(request, env, { readSession: readMemberAppSession, readEntitlement: readEntitlementSnapshot });
    if (new URL(request.url).pathname === DISCOVERY_VIEWER_PATH) return handleDiscoveryViewer(request, env);
    if (isPersonalMainRequest(request)) return handlePersonalMain(request, env, readMemberAppSession);
    if (isMemberAttentionRequest(request)) return handleMemberAttention(request, env);
    if (isMemberUpdatesRequest(request)) return handleMemberUpdates(request, env, readMemberAppSession, readEntitlementSnapshot);
    if (isMemberProfilesRequest(request)) return handleMemberProfiles(request, env, { readSession: readMemberAppSession, readEntitlement: readEntitlementSnapshot });
    if (isMemberFlushDiscoveryRequest(request)) {
      const { handleMemberFlushDiscovery } = await import("./member-flush-discovery.js");
      return handleMemberFlushDiscovery(request, env, { readSession: readMemberAppSession, readEntitlement: readEntitlementSnapshot });
    }
    request = normalizeCareBackWebViewOrigin(request);
    const runtimeUrl = new URL(request.url);
    const runtimePath = runtimeUrl.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "GET" && (runtimePath === "/health" || runtimePath === "/ping")) {
      return Response.json({
        ok: true,
        worker: "member-pages-worker",
        analytics: authorityRuntimeHealth(env, "member-pages-worker", ctx),
        time: new Date().toISOString(),
      }, { headers: { "cache-control": "no-store" } });
    }


    // Service-binding-only model inventory discovery. The synthetic hostname is
    // never routed publicly, so Drive credentials and inventory remain backend-only.
    if (isModelDriveDirectoryRequest(request)) {
      return handleModelDriveDirectoryRequest(request, env);
    }
    if (isMemberClientCreditsRequest(request)) {
      return handleMemberClientCredits(request, env);
    }
    if (isMemberBookingPath(request)) return handleMemberBooking(request, env);
    if (isMemberCustomerRequestPath(request)) {
      return handleMemberCustomerRequest(request, env);
    }
    if (isPrivatePreviewRequest(request)) {
      return handlePrivatePreview(request, env);
    }
    if (runtimePath === "/api/member/app/model-profile") return handleModelProfileDiscovery(request, env);
    if (isProfileMediaRequest(request)) return handleProfileMedia(request,env);
    if (isPrivateTeaserRequest(request)) {
      return handlePrivateTeaser(request, env);
    }
    if (isKenjiLineMemberTruthHealthRequest(request)) {
      return handleKenjiLineMemberTruthHealth(request, env);
    }
    if (isKenjiLineMemberTruthRequest(request)) {
      return handleKenjiLineMemberTruth(request, env);
    }
    if (isMemberReplySnapshotPath(request)) {
      return handleMemberReplySnapshot(request, env, ctx);
    }
    if (isKenjiMemberSessionTruthRequest(request)) {
      return handleKenjiMemberSessionTruth(request, env);
    }
    if (isHypeMemberWalletRequest(request)) {
      return handleHypeMemberWallet(request, env);
    }
    if (isHypeShopOrdersRequest(request)) {
      return handleHypeShopOrders(request, env);
    }
    if (isOwnerMyMmdRecoveryDiagnosticRpc(request)) {
      return handleOwnerMyMmdRecoveryDiagnosticRpc(request, env);
    }
    if (isTrustedCareBackBookingApproval(request)) {
      return handleTrustedCareBackBookingApproval(request, env);
    }
    if (isTrustedCareBackCodeRedemption(request)) {
      return handleTrustedCareBackCodeRoute(request, env);
    }
    if (isDriveReconcileRequest(request)) return handleDriveReconcile(request, env);

    const shellBoundary = createLiffShellBoundaryTrace(request, env, ctx);
    const trace = createLiffResolutionTrace(request, env, ctx);
    const channelCompatibleEnv = withDashboardLiffChannelCompatibility(request, env);
    const runtimeEnv = withStatusFirstMemberResolver(request, channelCompatibleEnv);
    const firstRequest = request.clone();
    const bootstrapRequest = request.clone();
    let firstResponse = await fetchBaseWithRenewal(firstRequest, runtimeEnv, ctx);
    firstResponse = await applyMyMmdFastTrustResponse(request, firstResponse, env);
    firstResponse = await augmentMemberModelWishNotes(request, firstResponse, env);
    let firstPayload = await jsonPayload(firstResponse);

    const recoveredResponse = await recoverVerifiedLiffStartAsPendingIdentity({
      request,
      response: firstResponse,
      payload: firstPayload,
      worker: baseWorker,
      env: runtimeEnv,
      ctx,
    });
    if (recoveredResponse !== firstResponse) {
      firstResponse = recoveredResponse;
      firstPayload = await jsonPayload(firstResponse);
      trace?.event("member_resolution", "pending_identity", "resolver_unavailable_session_preserved", {
        http_status: firstResponse.status,
        member_resolved: false,
        pending_identity: true,
      });
    }

    if (shellBoundary) {
      shellBoundary.finish(firstResponse);
      firstResponse = shellBoundary.attach(firstResponse);
    }

    if (trace) {
      trace.event("member_status", firstResponse.ok ? "complete" : "failed", firstPayload?.error?.code || "", {
        http_status: firstResponse.status,
        member_resolved: firstPayload?.data?.member_resolved === true,
        pending_identity: firstPayload?.data?.pending_identity === true,
      });
    }

    if (isDriveBootstrapCandidate(request, firstPayload)) {
      trace?.event("drive_bootstrap", "candidate", "", { candidate: true });
      const bootstrap = await tryDriveMemberBootstrap(bootstrapRequest, env);
      trace?.event("drive_bootstrap", bootstrap.mapped ? "mapped" : "unresolved", bootstrap.reason || "", {
        mapped: bootstrap.mapped === true,
        package_code: bootstrap.package_code || "",
      });
      if (bootstrap.mapped) {
        let retriedResponse = await fetchBaseWithRenewal(request, runtimeEnv, ctx);
        retriedResponse = await applyMyMmdFastTrustResponse(request, retriedResponse, env);
        retriedResponse = await augmentMemberModelWishNotes(request, retriedResponse, env);
        trace?.event("member_retry", retriedResponse.ok ? "complete" : "failed", "", { http_status: retriedResponse.status });
        trace?.finish(retriedResponse.ok ? "resolved" : "failed", retriedResponse.ok ? "drive_bootstrap_mapped" : "member_retry_failed");
        const rewritten = await rewritePendingStatusStartResponse(request, retriedResponse, trace?.traceId || "");
        return attachTraceId(rewritten, trace?.traceId || "");
      }
      const diagnosticResponse = withDriveBootstrapDiagnostic(request, firstResponse, firstPayload, bootstrap);
      trace?.finish("unresolved", bootstrap.reason || "drive_bootstrap_unresolved");
      const rewritten = await rewritePendingStatusStartResponse(request, diagnosticResponse, trace?.traceId || "");
      return attachTraceId(rewritten, trace?.traceId || "");
    }

    trace?.finish(firstResponse.ok ? "complete" : "failed", firstPayload?.error?.code || "not_drive_candidate");
    const rewritten = await rewritePendingStatusStartResponse(request, firstResponse, trace?.traceId || "");
    return attachTraceId(rewritten, trace?.traceId || "");
  },
};

export default {
  async fetch(request, env, ctx) {
    const response = await worker.fetch(request, env, ctx);
    return attachDiscoverySession(request, env, response);
  },
  async scheduled(event, env, ctx) {
    // scheduleMemberReplySnapshots performs the daily full enumeration only
    // inside the 04:02 Bangkok window; every other invocation is a bounded
    // due-queue drain. This makes the 5-minute retry timestamp executable
    // without changing the daily rebuild policy.
    ctx.waitUntil(scheduleMemberReplySnapshots(env, new Date(event.scheduledTime || Date.now())));
  },
};

async function jsonPayload(response) {
  if (!(response instanceof Response)) return null;
  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return null;
  return response.clone().json().catch(() => null);
}
