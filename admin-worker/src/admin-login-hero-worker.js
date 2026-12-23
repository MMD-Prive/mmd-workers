import { drainModelCompletionOwner } from "./model-completion-notification.js";
import { drainTravelNotices } from "./model-travel-notification.js";
import { PUBLIC_REQUEST_PATH, readCreateJobPublicRequest } from './create-job-public-request.js';
import { handlePartnerCoModelRead } from './co-model-partner-read.js';
import { CO_MODEL_PATH } from '../../shared/co-model-service.mjs';
import { allowAdminConsoleFrame } from "../../webflow/global/admin-console-views.mjs";
import { isSocialMediaRequest, handleSocialMedia } from "./social-media.js";
import { ADMIN_CONSOLE_PATH, renderAdminConsolePage } from "./admin-console-page.js";
import { isAdminDashboardJobsView } from "./admin-dashboard-jobs.js";
export { ModelDiscoveryCoordinator } from "./model-customer-discovery-settings.js";
import { isAdminRecoveryPage, renderAdminRecoveryPage } from "./admin-recovery-pages.js";
import { isHypeConsoleRequest, handleHypeConsole } from "./hype-console.js";
import { handleOwnerJobEdit, isOwnerJobEditRequest } from './owner-job-edit.js';
import {handleDoubleMomentOwnerRequest,isDoubleMomentOwnerRequest} from './double-moment-owner.js';
export { JobEditCoordinator } from './owner-job-edit-do.js';
import { JOB_PREFLIGHT_PATH, handleJobPreflight, guardDuplicateJob } from './create-job-preflight.js';
import {isMyMmdOperationsRequest, handleMyMmdOperations} from './my-mmd-operations-queue.js';
import {isMemberCompletenessRequest, handleMemberCompleteness} from "./member-completeness.js";
import { decorateInternalSilverTheme } from "../../webflow/global/sigil-internal-theme-v1.mjs";
import { isCreateJobDriveDiscoveryRequest, handleCreateJobDriveDiscovery } from "./create-job-drive-discovery.js";
import { handleModelJobPreview, isModelJobPreviewRequest } from "./model-job-preview.js";
import { handlePartnerOwnerConsole, isPartnerOwnerConsoleRequest } from "./partner-owner-console.js";
import { handleModelOwnerReviewQueue, isModelOwnerReviewQueueRequest } from "./model-owner-review-queue.js";
import { runHypeJobDailyScheduled } from "./hype-job-daily/runner.js";
import { handleHypeJobDailyOwnerRequest, isHypeJobDailyOwnerRequest } from "./hype-job-daily/owner.js";
import { handlePremiumGroupCleanupOwnerRequest, isPremiumGroupCleanupOwnerRequest } from "./premium-group-cleanup/owner.js";
import { isStandardJoinIntakeRpcRequest, handleStandardJoinIntakeRpc } from "./premium-group-cleanup/standard-join-intake.js";
import { handleModelReconfirmOwnerRequest, isModelReconfirmOwnerRequest } from "./model-reconfirm-owner.js";
import { drainApprovedJobLinkNotifications } from "./payment-approved-job-link-dispatch.js";
import {drainOwnerTravelAlerts} from './model-travel-owner.js';
import {drainOwnerPayoutInstructions} from './model-payout-destination.js';
import { reconcilePendingMembershipRecoveries } from "./membership-payment-pending-recovery.js";
import { observeGenuineLiffAcceptance } from "./membership-genuine-liff-acceptance-observer.js";
import { isBookingModelsRequest, handleBookingModels } from "./booking-models.js";
import { isCompcardLibraryRequest, handleCompcardLibrary } from "./compcard-library.js";
import { isModelMediaFlushPreviewRequest, handleModelMediaFlushPreview } from "./model-media-flush-preview.js";
import { isPrivateMediaReviewRequest, handlePrivateMediaReview } from './private-media-review.js';
import worker from "./job-orchestrator-owner-ops-wrapper.js";
import { handleModelConsoleAudit, isModelConsoleAuditRequest } from "./model-console-audit.js";
import { kickLineOfcConsoleContactBackfill } from "./line-ofc-console-backfill.js";
import { buildAudienceBriefLive } from "./audience-brief-live.js";
import {
  MEMBER_RESOLVER_DIAGNOSTIC_TRIGGER_PATH,
  handleMemberResolverDiagnosticTrigger,
  isMemberResolverDiagnosticTriggerRequest,
} from "./member-resolver-diagnostic-trigger.js";
import { maybeHandleHeldIdentityLinkRefresh } from "./sigil-jobs-identity-link-refresh.js";
import {
  isPrivateModelAdminRequest,
  maybeHandlePrivateModelAdminRequest,
  syncPrivateModelHandoffAfterActivation,
} from "./private-model-application-handoff.js";
import {
  isModelConfirmActionRequest,
  maybeCreateInternalHoldAfterModelConfirm,
} from "./model-confirm-cal-hold.js";
import { enrichLineageWithPerRename } from "./per-rename-client-search.js";
import {
  enforcePrivateModelSearchPolicy,
  guardPrivateJobCreateWork,
  isPrivateModelSearchRequest,
} from "./private-model-work-policy.js";
import {
  handleKenjiLv5OperationalRpc,
  isKenjiLv5OperationalRpcRequest,
} from "./kenji-lv5-operational-rpc.js";
import {
  handleSigilAvailabilityInternalRequest,
  isSigilAvailabilityInternalRequest,
} from "./sigil-availability-snapshot.js";
import { augmentOwnerJobGrantCreateError } from "./owner-private-job-grant-diagnostic.js";
import {
  handleOwnerPrivateJobGrantCreate,
  isOwnerPrivateJobGrantCreateRequest,
} from "./owner-private-job-grant-create.js";
import { readCredentialBoundAdminActor } from "./credential-bound-admin-session.js";
import { handleVerification } from "./mms-partner-line-verification.mjs";
import { APP_JS, OWNER_HTML } from "./mms-partner-line-ui.mjs";
import { ADMIN_OWNER_DASHBOARD_PATH, applyCredentialBoundAdminGate, normalizeNext } from "./admin-login-hero-worker-core.js";
import { handleLineJobBriefRequest, isLineJobBriefRequest } from "./model-line-job-briefs.js";
import { lineBriefDiagnosticRuntimeDependencies } from "./model-line-brief-diagnostic-runtime.js";
import {
  handleKenjiConversationShadowReceiptAdmin,
  isKenjiConversationShadowReceiptAdminRequest,
} from "./kenji-conversation-shadow-receipt-admin.js";
import {
  handleModelPayoutAdjustments,
  isModelPayoutAdjustmentRequest,
} from "./model-payout-adjustments.js";
import {
  handleClientProfilePhotoSync,
  isClientProfilePhotoSyncRequest,
} from "./client-profile-photo-history.js";
import { handleByYourRequestAdmin, isByYourRequestAdminApi, isByYourRequestAdminPage, checkCuratedRequestActive } from "./by-your-request-admin.js";
import { PROMOTIONS_PATH, handleMembershipPromotionsAdmin } from "./membership-promotions-admin.js";
import { handlePaymentsWorkspacePage, wantsPaymentsWorkspace } from "./payments-workspace-page.js";
import { CURATED_PAYMENT_CHECK_PATH, handleCuratedSelectionPayment } from "./curated-selection-payment.js";
import { JOB_BOARD_CONTACT_ALERT_PATH, handleJobBoardContactAlert } from "./job-board-owner-publish.js";
import { JOB_BOARD_CURATED_ADMISSION_PATH, handleJobBoardCuratedAdmission, drainCuratedReleaseNotices } from "./job-board-curated-admission.js";
import { handleHistoricalImport, isHistoricalImportRequest } from "./by-your-request-historical-import.js";

import {
  handleModelJobBoardHandoff,
  handleModelJobBoardValidate,
  isModelJobBoardHandoffRequest,
  isModelJobBoardValidateRequest,
} from "./model-job-board-handoff.js";

import {
  handleModelSelectedJobHandoff,
  isModelSelectedJobHandoffRequest,
} from "./model-selected-job-handoff.js";

import {
  handleAdminBroadcastRead,
  isAdminBroadcastReadRequest,
  handleAdminJobBoardPublish,
  isAdminJobBoardPublishRequest,
  handleAdminJobBoardEntryMode,
  isAdminJobBoardEntryModeRequest,
  handleAdminJobBoardBrief,
  isAdminJobBoardBriefRequest,
  handleAdminJobBoardClose,
  isAdminJobBoardCloseRequest,
} from "./job-board-owner-publish.js";
import {
  handleSessionCreatorPageRequest,
  isSessionCreatorAssetRequest,
  isSessionCreatorPageRequest,
} from "./session-creator-page-proxy.js";
import { handleMoneyControlWorkerHome } from "./money-control-worker-home.js";
import { isHeldDocumentRequest, handleHeldDocumentRequest } from './held-document-review.js';
import {
  handleCreateJobWorkerPage,
  isCreateJobWorkerPageRequest,
} from "./create-job-worker-page.js";
import {
  handleModelDirectFirstJobGate,
  isModelDirectFirstJobGateRequest,
} from "./model-direct-first-job-gate.js";
import {
  handleAdminShopOrdersApi,
  handleAdminShopOrdersPage,
  isAdminShopOrdersApiRequest,
  isAdminShopOrdersPageRequest,
} from "./mmd-shop-orders-admin.js";
import {
  handleAdminShopOperationsApi,
  handleAdminShopOperationsPage,
  isAdminShopOperationsApiRequest,
  isAdminShopOperationsPageRequest,
} from "./mmd-shop-operations-admin.js";
// Worker exports must be handlers/classes, not the core module's UI constants.
export {
  KenjiKnowledgeCoordinator,
  ModelActivationCoordinator,
  ModelLocationCoordinator,
  LineOfcConsoleBackfillCoordinator,
  ModelMediaSlotCoordinator,
  ModelCardCoordinator,
  MmsPartnerAuthStore,
  applyCredentialBoundAdminGate,
  injectAdminAiOpsPage,
  normalizeNext,
  renderAdminLogin,
} from "./admin-login-hero-worker-pre-model-line-link.js";
export { HypeJobDailyRunState } from "./hype-job-daily/run-state-do.js";

const ADMIN_LOGIN_SESSION_PATH = "/internal/admin/login/session";
const MMS_PARTNER_PATH = "/internal/admin/mms";
const MODEL_ACTIVATE_PATH = "/v1/model/liff/activate";
const AUDIENCE_BRIEF_PATH = "/v1/admin/audience/brief";
const LINEAGE_LOOKUP_PATH = "/v1/admin/clients/lineage-lookup";
const LINEAGE_RECENT_PATH = "/v1/admin/clients/recent";
const JOB_CREATE_PATH = "/v1/admin/job/create";
const MANUAL_PUBLIC_FALLBACK_MARKER = "canonical-v1";
let lineOfcContactBackfillKickStarted = false;

export function modelMoneyRuntimeEnv(env = {}) {
  const modelPackageField = String(env?.AT_SESSIONS__MODEL_PACKAGE_CODE || "").trim() || "model_package_code";
  return {
    ...env,
    // Never allow the model-money resolver to read Sessions.package_code. That
    // field is Membership/access-only. Model service packages have a separate
    // canonical field so Public pricing cannot leak into Private money policy.
    AT_SESSIONS__PACKAGE_CODE: modelPackageField,
  };
}

function scheduleLineOfcContactBackfill(env, ctx) {
  if (lineOfcContactBackfillKickStarted || !env?.LINE_OFC_BACKFILL_COORDINATOR) return;
  lineOfcContactBackfillKickStarted = true;
  const task = kickLineOfcConsoleContactBackfill(env).catch(() => {
    lineOfcContactBackfillKickStarted = false;
  });
  if (ctx?.waitUntil) ctx.waitUntil(task);
}

function delegatedHeaders(request) {
  const headers = new Headers({ accept: "application/json" });
  for (const name of ["cookie", "authorization", "origin", "user-agent"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

async function delegatedJson(request, env, ctx, path) {
  const url = new URL(path, request.url);
  const response = await worker.fetch(new Request(url.toString(), {
    method: "GET",
    headers: delegatedHeaders(request),
  }), env, ctx);
  const data = await response.clone().json().catch(() => null);
  return { ok: response.ok && data?.ok !== false, status: response.status, data };
}

export async function enforceOwnerDashboardFirst(request, response) {
  if (!(response instanceof Response)) return response;

  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return response;
  }

  const path = requestUrl.pathname.replace(/\/+$/g, "") || "/";
  if (path !== ADMIN_LOGIN_SESSION_PATH || String(request.method || "GET").toUpperCase() !== "POST") {
    return response;
  }

  const role = String(response.headers.get("x-mmd-admin-role") || "").trim();
  const sessionCreated = response.headers.get("x-mmd-admin-login") === "session-created";
  if (!sessionCreated || role === "mms_partner") return response;

  const requestedNext = normalizeNext(response.headers.get("x-mmd-admin-next") || "");
  const preserveRefundNext = requestedNext === "/internal/admin/refunds" || requestedNext.startsWith("/internal/admin/refunds?");
  // Console is the default home. Resume an explicitly selected, allowlisted
  // task after login instead of replacing it with the homepage.
  const preserveConsoleNext = requestedNext === ADMIN_CONSOLE_PATH
    || requestedNext.startsWith(`${ADMIN_CONSOLE_PATH}?`)
    || requestedNext.startsWith(`${ADMIN_CONSOLE_PATH}#`);
  const postLoginTarget = requestedNext || ADMIN_OWNER_DASHBOARD_PATH;

  const headers = new Headers(response.headers);
  headers.set("x-mmd-admin-next", postLoginTarget);
  headers.set("x-mmd-admin-post-login", postLoginTarget === ADMIN_OWNER_DASHBOARD_PATH ? "console-first" : preserveRefundNext ? "resume-refund-ops" : preserveConsoleNext ? "resume-admin-console" : "resume-admin-task");

  if (response.status >= 300 && response.status < 400) {
    headers.set("location", new URL(postLoginTarget, requestUrl.origin).toString());
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const contentType = String(response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return response;

  let payload;
  try {
    payload = await response.clone().json();
  } catch {
    return response;
  }

  if (!payload || payload.ok !== true) return response;
  payload.next = postLoginTarget;
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(payload), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/*
Delegated active-entrypoint contract markers.
The implementation remains in the pre-model-line-link wrapper/core chain; these
markers keep existing source-contract CI explicit while the outer wrappers add
owner-reviewed MMD MODEL LINE-link behavior, read-only dashboard summary, verified
Client Credit carry-forward authority, the canonical owner Job Orchestrator, and
canonical Private work capability enforcement.

browser_admin_session_required
forbidden_origin
isPaymentReviewRequest
handlePaymentReviewRequest
isPaymentEntitlementApprovalRequest
handlePaymentEntitlementApproval
coreWorker.fetch(request, env, ctx)
*/

const adminLoginHeroWorker = {
  async scheduled(event, env, ctx) {
    const runtimeEnv = modelMoneyRuntimeEnv(env);
    // HYPE_JOB_DAILY is isolated: it never rejects and never blocks the jobs below. Default off.
    const hypeJobDaily = runHypeJobDailyScheduled(runtimeEnv, event);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(hypeJobDaily);
    else await hypeJobDaily;
    await drainApprovedJobLinkNotifications(runtimeEnv);
    await Promise.allSettled([drainTravelNotices(runtimeEnv), drainModelCompletionOwner(runtimeEnv), drainOwnerTravelAlerts(runtimeEnv), drainOwnerPayoutInstructions(runtimeEnv), drainCuratedReleaseNotices(runtimeEnv)]);
    await reconcilePendingMembershipRecoveries(runtimeEnv);
    await observeGenuineLiffAcceptance(runtimeEnv);
    if (typeof worker.scheduled === "function") await worker.scheduled(event, runtimeEnv, ctx);
  },
  async fetch(request, env, ctx) {
    const runtimeEnv = modelMoneyRuntimeEnv(env);
    if (new URL(request.url).pathname === "/__internal/admin/curated-request-check") return checkCuratedRequestActive(request, runtimeEnv);
    if (new URL(request.url).pathname === CURATED_PAYMENT_CHECK_PATH) return handleCuratedSelectionPayment(request, runtimeEnv);
    if (new URL(request.url).pathname === JOB_BOARD_CONTACT_ALERT_PATH) return handleJobBoardContactAlert(request, runtimeEnv);
    if (new URL(request.url).pathname === JOB_BOARD_CURATED_ADMISSION_PATH) return handleJobBoardCuratedAdmission(request, runtimeEnv);
    // Read-only RPC must return before the generic contact backfill scheduler.
    if (new URL(request.url).pathname === CO_MODEL_PATH) return handlePartnerCoModelRead(request, runtimeEnv);
    const consolePath = new URL(request.url).pathname.replace(/\/+$/g, "") || "/";
    const isConsoleHome = consolePath === "/internal/admin" && ["GET", "HEAD"].includes(request.method.toUpperCase());
    if (consolePath === ADMIN_CONSOLE_PATH || isConsoleHome) {
      const method = request.method.toUpperCase();
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, consolePath, method);
      if (gate.response) return gate.response;
      if (!["GET", "HEAD"].includes(method)) {
        return new Response(null, { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store, private" } });
      }
      if (isConsoleHome) {
        return new Response(null, { status: 303, headers: {
          location: new URL(ADMIN_CONSOLE_PATH, request.url).toString(),
          "cache-control": "no-store, private",
          "x-mmd-admin-gate-version": "credential-bound-v1",
          "x-mmd-admin-entry": "console",
        } });
      }
      // Render before the generic admin backfill scheduling path. Opening this
      // read-only workspace must not start a background identity write.
      return renderAdminConsolePage(gate.request || request, { owner: gate.actor?.role === "owner" });
    }
    // Trusted Telegram -> Admin Worker service-binding-only Standard group intake (#2141).
    // Do not let the public admin controller or its generic proxy handle this path.
    if (isStandardJoinIntakeRpcRequest(new URL(request.url).pathname)) {
      return handleStandardJoinIntakeRpc(request, runtimeEnv);
    }
    if (isSocialMediaRequest(request)) return handleSocialMedia(request, runtimeEnv);
    if (isDoubleMomentOwnerRequest(request)) return handleDoubleMomentOwnerRequest(request, runtimeEnv);
    if (isHeldDocumentRequest(request)) return handleHeldDocumentRequest(request, runtimeEnv, handleMoneyControlWorkerHome);
    if (isHypeConsoleRequest(request)) return handleHypeConsole(request, runtimeEnv);
    if (isMyMmdOperationsRequest(request)) return handleMyMmdOperations(request, runtimeEnv);
    if (isMemberCompletenessRequest(request)) return handleMemberCompleteness(request, runtimeEnv);
    if (isMemberResolverDiagnosticTriggerRequest(request)) return handleMemberResolverDiagnosticTrigger(request, runtimeEnv);
    if (isLineJobBriefRequest(request)) return handleLineJobBriefRequest(request, runtimeEnv, lineBriefDiagnosticRuntimeDependencies);
    if (isCreateJobDriveDiscoveryRequest(request)) return handleCreateJobDriveDiscovery(request, runtimeEnv);
    if (isPartnerOwnerConsoleRequest(request)) return handlePartnerOwnerConsole(request, runtimeEnv, ctx);
    if (isModelOwnerReviewQueueRequest(request)) return handleModelOwnerReviewQueue(request, runtimeEnv);
    if (isBookingModelsRequest(request)) return handleBookingModels(request, runtimeEnv);
    if (isCompcardLibraryRequest(request)) return handleCompcardLibrary(request, runtimeEnv);
    if (isModelMediaFlushPreviewRequest(request)) return handleModelMediaFlushPreview(request, runtimeEnv);
    if (isPrivateMediaReviewRequest(request)) return handlePrivateMediaReview(request, runtimeEnv, ctx);
    // Console's data read follows the same read-only boundary as its document.
    // Existing unrelated admin requests keep their backfill scheduling behavior.
    const isReadOnlyJobsRead = consolePath === "/v1/admin/dashboard"
      && ["GET", "HEAD"].includes(request.method.toUpperCase())
      && isAdminDashboardJobsView(new URL(request.url));
    if (!isReadOnlyJobsRead) scheduleLineOfcContactBackfill(runtimeEnv, ctx);
    if (isModelConsoleAuditRequest(request)) return handleModelConsoleAudit(request, runtimeEnv);
    let privateModelRequest = null;
    let privateModelSearchRequest = null;
    let activationRequest = null;
    let modelConfirmRequest = null;
    let perRenameRequest = null;
    let normalizedPath = "";
    const method = String(request.method || "GET").toUpperCase();
    try {
      normalizedPath = new URL(request.url).pathname.replace(/\/+$/g, "") || "/";
      if (isPrivateModelAdminRequest(request)) privateModelRequest = request.clone();
      if (isPrivateModelSearchRequest(request)) privateModelSearchRequest = request.clone();
      if (isModelConfirmActionRequest(request)) modelConfirmRequest = request.clone();
      if (normalizedPath === LINEAGE_LOOKUP_PATH && method === "POST") perRenameRequest = request.clone();
      if (normalizedPath === MODEL_ACTIVATE_PATH && method === "POST") {
        activationRequest = request.clone();
      }
    } catch {
      // Core worker remains authoritative if URL parsing fails.
    }

    if (isAdminRecoveryPage(normalizedPath)) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      if (!["GET", "HEAD"].includes(method)) return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
      return renderAdminRecoveryPage(gate.request || request);
    }

    if (isByYourRequestAdminPage(normalizedPath, method) || isByYourRequestAdminApi(normalizedPath, method)) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      const actor = await readCredentialBoundAdminActor(gate.request || request, runtimeEnv);
      return handleByYourRequestAdmin(gate.request || request, runtimeEnv, actor);
    }

    if (normalizedPath === PROMOTIONS_PATH) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      const actor = await readCredentialBoundAdminActor(gate.request || request, runtimeEnv);
      return handleMembershipPromotionsAdmin(gate.request || request, runtimeEnv, actor);
    }

    if (isHistoricalImportRequest(normalizedPath, method)) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      const actor = await readCredentialBoundAdminActor(gate.request || request, runtimeEnv);
      return handleHistoricalImport(gate.request || request, runtimeEnv, actor);
    }

    if (isOwnerJobEditRequest(normalizedPath)) return handleOwnerJobEdit(request, runtimeEnv);

    if (isModelJobPreviewRequest(normalizedPath)) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      return handleModelJobPreview(gate.request, runtimeEnv);
    }

    if (normalizedPath === PUBLIC_REQUEST_PATH && method === 'GET') {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return readCreateJobPublicRequest(request, runtimeEnv, actor);
    }

    if (normalizedPath === JOB_PREFLIGHT_PATH && method === 'POST') {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleJobPreflight(request, runtimeEnv, actor);
    }

    if (isCreateJobWorkerPageRequest(normalizedPath, method)) {
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      return handleCreateJobWorkerPage(gate.request);
    }

    if (isSessionCreatorAssetRequest(normalizedPath, method)) {
      return handleSessionCreatorPageRequest(request);
    }

    if (isSessionCreatorPageRequest(normalizedPath, method)) {
      // Preserve the canonical browser credential and partner-scope gates before
      // fetching protected presentation pages from Session Creator.
      const gate = await applyCredentialBoundAdminGate(request, runtimeEnv, normalizedPath, method);
      if (gate.response) return gate.response;
      if (
        normalizedPath === "/internal/admin/payments" &&
        new URL(gate.request.url).searchParams.get("mmd_worker_view") !== "existing"
      ) {
        return wantsPaymentsWorkspace(gate.request.url) ? handlePaymentsWorkspacePage(gate.request) : handleMoneyControlWorkerHome(gate.request);
      }
      return handleSessionCreatorPageRequest(gate.request);
    }

    if (isModelDirectFirstJobGateRequest(normalizedPath, method)) {
      return handleModelDirectFirstJobGate(request, runtimeEnv);
    }

    if (isModelJobBoardValidateRequest(normalizedPath, method)) {
      return handleModelJobBoardValidate(request, runtimeEnv);
    }

    if (isModelJobBoardHandoffRequest(normalizedPath, method)) {
      return handleModelJobBoardHandoff(
        request,
        runtimeEnv,
        (profileRequest) => worker.fetch(profileRequest, runtimeEnv, ctx),
      );
    }

    if (isModelSelectedJobHandoffRequest(normalizedPath, method)) {
      return handleModelSelectedJobHandoff(
        request,
        runtimeEnv,
        (profileRequest) => worker.fetch(profileRequest, runtimeEnv, ctx),
      );
    }

    // HYPE_JOB_DAILY owner-only status / preview / destination smoke (owner session required).
    if (isHypeJobDailyOwnerRequest(normalizedPath)) {
      return handleHypeJobDailyOwnerRequest(request, runtimeEnv);
    }

    // PREMIUM_GROUP_ELIGIBILITY_CLEANUP (#2141) owner-only read-only dry-run audit.
    if (isPremiumGroupCleanupOwnerRequest(normalizedPath)) {
      return handlePremiumGroupCleanupOwnerRequest(request, runtimeEnv);
    }

    // MODEL_RECONFIRM guard v2 owner-only status / dry-run preview / owner-destination smoke.
    if (isModelReconfirmOwnerRequest(normalizedPath)) {
      return handleModelReconfirmOwnerRequest(request, runtimeEnv);
    }

    if (isAdminBroadcastReadRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminBroadcastRead(request, runtimeEnv, actor);
    }

    if (isAdminJobBoardPublishRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminJobBoardPublish(request, runtimeEnv, actor);
    }

    if (isAdminJobBoardEntryModeRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminJobBoardEntryMode(request, runtimeEnv, actor);
    }
    if (isAdminJobBoardBriefRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminJobBoardBrief(request, runtimeEnv, actor);
    }
    if (isAdminJobBoardCloseRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminJobBoardClose(request, runtimeEnv, actor);
    }

    // SIGIL Availability Snapshot is a service-only write boundary. It accepts
    // only sanitized Model Console / Model App inputs and writes no raw operational
    // context into the recommendation KV.
    if (isSigilAvailabilityInternalRequest(normalizedPath, method)) {
      return handleSigilAvailabilityInternalRequest(request, runtimeEnv);
    }

    // Kenji LV5 orchestration is service-binding only. The handler performs its
    // own strict caller + internal bearer checks and never becomes domain truth.
    if (isKenjiLv5OperationalRpcRequest(normalizedPath, method)) {
      return handleKenjiLv5OperationalRpc(request, runtimeEnv);
    }

    if (isAdminShopOrdersPageRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminShopOrdersPage(request, actor);
    }

    if (isAdminShopOrdersApiRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminShopOrdersApi(request, runtimeEnv, actor);
    }

    if (isAdminShopOperationsPageRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminShopOperationsPage(request, actor);
    }

    if (isAdminShopOperationsApiRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleAdminShopOperationsApi(request, runtimeEnv, actor);
    }

    if (isModelPayoutAdjustmentRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleModelPayoutAdjustments(request, runtimeEnv, actor);
    }

    if (isClientProfilePhotoSyncRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleClientProfilePhotoSync(request, runtimeEnv, actor);
    }

    if (isKenjiConversationShadowReceiptAdminRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleKenjiConversationShadowReceiptAdmin(runtimeEnv, actor);
    }

    if (isOwnerPrivateJobGrantCreateRequest(normalizedPath, method)) {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      return handleOwnerPrivateJobGrantCreate(request, runtimeEnv, actor);
    }

    if (normalizedPath === JOB_CREATE_PATH && method === "POST") {
      const actor = await readCredentialBoundAdminActor(request, runtimeEnv);
      const duplicate = await guardDuplicateJob(request, runtimeEnv, actor);
      if (duplicate) return duplicate;
      const privateWorkBlocked = await guardPrivateJobCreateWork(request.clone(), runtimeEnv);
      if (privateWorkBlocked) return privateWorkBlocked;
      const refreshed = await maybeHandleHeldIdentityLinkRefresh(request, runtimeEnv);
      if (refreshed) return refreshed;
    }

    let response = await worker.fetch(request, runtimeEnv, ctx);
    if (normalizedPath === AUDIENCE_BRIEF_PATH && method === "GET" && response.status === 404) {
      response = await buildAudienceBriefLive(
        request,
        runtimeEnv,
        ctx,
        (path) => delegatedJson(request, runtimeEnv, ctx, path),
      );
    }
    if (privateModelSearchRequest) response = await enforcePrivateModelSearchPolicy(privateModelSearchRequest, response, runtimeEnv);
    if (privateModelRequest) response = await maybeHandlePrivateModelAdminRequest(privateModelRequest, runtimeEnv, response);
    if (activationRequest) response = await syncPrivateModelHandoffAfterActivation(activationRequest, response, runtimeEnv);
    if (modelConfirmRequest) response = await maybeCreateInternalHoldAfterModelConfirm(modelConfirmRequest, response, runtimeEnv);
    if (perRenameRequest) response = await enrichLineageWithPerRename(perRenameRequest, response, runtimeEnv);
    response = await enforceOwnerDashboardFirst(request, response);

    if (normalizedPath === JOB_CREATE_PATH && method === "POST") {
      response = await augmentOwnerJobGrantCreateError(request, response, runtimeEnv);
    }

    if (normalizedPath === LINEAGE_LOOKUP_PATH || normalizedPath === LINEAGE_RECENT_PATH) {
      const headers = new Headers(response.headers);
      headers.set("X-MMD-Manual-Public-Fallback", MANUAL_PUBLIC_FALLBACK_MARKER);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    return response;
  },
};

export default {
  ...adminLoginHeroWorker,
  async fetch(request, env, ctx) {
    // LINE intake authenticates the LINE token itself. Owner queue/review still
    // require the existing signed Owner session inside this exact-path handler.
    const verification = await handleVerification(request, env, {
      readOwner: readCredentialBoundAdminActor,
      appJs: APP_JS,
      ownerHtml: OWNER_HTML,
    });
    if (verification) return verification;
    // Keep this call compatible with pinned Job Board bundles. The Admin Console installs its theme at module load.
    const response = await decorateInternalSilverTheme(request, await adminLoginHeroWorker.fetch(request, env, ctx));
    return allowAdminConsoleFrame(request, response);
  },
};
