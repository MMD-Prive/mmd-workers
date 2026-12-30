import { prepareWebMembershipIntent } from "./web-membership-intent.js";
import { CARD_PATH, handleCard, cardWidget } from "./paypal-card.js";
import { CURRENT_PROMOTIONS_PATH, handleCurrentPromotions } from "./membership-promotions-read.js";
import {ownedJobHistory,jobReaderUrl} from './owned-job-history.js';
import { handleRedCardCheckout, isRedCardCheckoutPath } from "./red-card-checkout.js";
import { publicRenewalPackage } from "../shared/public-renewal.mjs";
import { publicRenewalIntentProblem } from "./public-renewal-intent.js";
import { runBlackCardPreferenceMaintenance, handleBlackCardRetentionAdmin, BLACKCARD_RETENTION_ADMIN_PATH } from "./blackcard-preference-lifecycle.js";
import { handleKbankSandbox } from "./kbank-sandbox.mjs";
export { KbankSandboxCoordinator } from "./kbank-sandbox.mjs";
import phase1Worker from "./index.phase1.js";
import { handlePublicSessionExtensionPayment, isPublicSessionExtensionPaymentPath } from "./public-session-extension-payment.js";
import workerWithSlipEvidence from "./index.with-slip-evidence.js";
import { PointsPhase1Coordinator } from "./index.phase1.js";
import { authorityRuntimeHealth, queueAuthorityEvent } from "../shared/posthog-authority-events.mjs";
import { awardBasePointsPhase1 } from "./points-phase1.js";
import { drainVerifiedMembershipTelegramProofs, editVerifiedMembershipTelegramProof, handleReviewedProof, isReviewedProofRequest } from "./reviewed-proof.js";
import {
  commitEmailLessLineRenewalMoneyTruth,
  isEmailLessLineRenewalMoneyTruth,
} from "./reviewed-proof-canonical-money-truth.js";
import {
  handleCanonicalConfirmLink,
  isCanonicalConfirmLinkRequest,
} from "./canonical-confirm-link.js";
import {
  handleConfirmationReissue,
  handleModelConfirmationReissue,
  isConfirmationReissueRequest,
  isModelConfirmationReissueRequest,
} from "./confirmation-link-reissue.js";
import { handlePartnerModelLink, isPartnerModelLinkRequest } from "./partner-model-link.js";
import { canonicalizeConfirmLinkRequest } from "./confirm-route-canonicalizer.js";
import {
  enforceSigilSessionServiceAmount,
  reconcileSigilConfirmLinkMoneyTruth,
  resolveSigilCombinedPaymentComponents,
} from "./sigil-membership-payment-components.js";
import {
  handleCustomerSessionDetails,
  isCustomerSessionDetailsRequest,
} from "./customer-session-v2.js";
import {
  handlePaymentInstructions,
  isPaymentInstructionsRequest,
} from "./payment-instructions-v1.js";
import { handleBlackCardMemberPayment } from './blackcard-member-payment.js';
import { BLACKCARD_INTERNAL_PATH } from '../shared/blackcard-policy.mjs';
import {
  enrichUnifiedConfirmVerify,
  handleUnifiedPaymentIntent,
  handleUnifiedSlipEvidence,
  drainWebProofNotifications,
  isUnifiedConfirmVerifyRequest,
  isUnifiedPaymentIntentRequest,
  isUnifiedSlipEvidenceRequest,
} from "./unified-payment-proof.js";
import { reconcileCanonicalWebRenewalProof } from "./canonical-web-renewal-settlement.js";
import { preserveCanonicalWebRenewalPaymentSuccess } from "./canonical-web-renewal-response.js";
import { reconcilePremiumReviewedMembershipTerm } from "./premium-membership-term.js";
import { reconcileReviewedMembershipEntitlement } from "./reviewed-membership-write-through.js";
import {
  handleDoubleMomentRequest,
  isDoubleMomentRequest,
  reconcileDoubleMomentReviewedProof,
} from "./double-moment-v2.js";
export { DoubleMomentCoordinator } from "./double-moment-v2.js";
import {
  handleFinalPaymentFlow,
  isFinalPaymentFlowRequest,
  reconcileReviewedFinalPayment,
} from "./final-payment-flow.js";
import {
  handleShopIntent,
  handleShopIntentExpiry,
  handleShopRefundConfirm,
  enrichShopConfirmVerify,
  isShopIntentRequest,
  maybeHandleShopConfirmationDetails,
  preflightReviewedShopPayment,
  reconcileReviewedShopPayment,
} from "./shop-payment-v1.js";

export { PointsPhase1Coordinator };

const NOTIFY_PATH = "/v1/payments/notify";

function canonicalTelegramEnv(env = {}) {
  const membership = String(env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP || "20").trim() || "20";
  const confirm = String(env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || "22").trim() || "22";
  return {
    ...env,
    TG_THREAD_PAYMENTS_MEMBERSHIP: membership,
    TG_THREAD_MEMBERSHIP: membership,
    TG_THREAD_PAYMENTS_CONFIRM: confirm,
    TG_THREAD_PAYMENT: confirm,
    TG_THREAD_CONFIRM: confirm,
  };
}

export default {
  async scheduled(event, env, ctx) {
    const telegramEnv = canonicalTelegramEnv(env);
    const [proofs, lifecycle, captions] = await Promise.allSettled([
      drainWebProofNotifications(telegramEnv),
      runBlackCardPreferenceMaintenance(env),
      drainVerifiedMembershipTelegramProofs(telegramEnv),
    ]);
    if (lifecycle.status === 'rejected' || !lifecycle.value?.ok) console.warn(JSON.stringify({ event:'blackcard_lifecycle_retry_required', failed:lifecycle.value?.failed || 0 }));
    if (captions.status === 'rejected' || captions.value?.manual_review) console.warn(JSON.stringify({ event:'verified_membership_telegram_caption_review', manual_review: captions.value?.manual_review || 0 }));
    if (proofs.status === 'rejected') throw proofs.reason;
    if (typeof phase1Worker.scheduled === "function") await phase1Worker.scheduled(event, env, ctx);
  },
  async fetch(request, env, ctx) {
    if(request.url===jobReaderUrl)return ownedJobHistory(request,env);
    const kbankResponse = await handleKbankSandbox(request, env);
    if (kbankResponse) return kbankResponse;
    env = canonicalTelegramEnv(env);
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const method = request.method.toUpperCase();

    if (method === "GET" && path === CURRENT_PROMOTIONS_PATH) return handleCurrentPromotions(env);

    if (isPublicSessionExtensionPaymentPath(url)) {
      return handlePublicSessionExtensionPayment(request, env);
    }

    if (method === "GET" && (path === "/health" || path === "/ping")) {
      const response = await phase1Worker.fetch(request, env, ctx);
      if (!response?.ok) return response;
      const payload = await response.clone().json().catch(() => null);
      if (!payload || typeof payload !== "object") return response;
      const headers = new Headers(response.headers);
      headers.set("content-type", "application/json; charset=utf-8");
      headers.set("cache-control", "no-store");
      return new Response(JSON.stringify({
        ...payload,
        analytics: authorityRuntimeHealth(env, "payments-worker", ctx),
      }), { status: response.status, headers });
    }

    if (method === "GET" && path === "/v1/pay/slip/evidence/health") {
      const airtableReady = Boolean(String(env.AIRTABLE_BASE_ID || "").trim() && String(env.AIRTABLE_API_KEY || "").trim() && String(env.AIRTABLE_TABLE_PAYMENT_PROOFS || "").trim());
      const r2Ready = Boolean(env.PAYMENT_SLIP_EVIDENCE && typeof env.PAYMENT_SLIP_EVIDENCE.put === "function");
      const telegramReady = Boolean(env.TELEGRAM_WORKER && typeof env.TELEGRAM_WORKER.fetch === "function" && String(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM || "").trim());
      const tokenReady = Boolean(String(env.PAYMENT_CONFIRMATION_SIGNING_SECRET || env.CONFIRM_KEY || "").trim() && env.PAY_SESSIONS_KV);
      const telegramThreadId = Number(env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || 22) || 22;
      return json({
        ok: true,
        authority: "payments-worker",
        schema: "mmd_web_payment_proof_v1",
        version: "sigil_pay_proof_intake_v3",
        signed_token_required: true,
        canonical_proof_status: "pending",
        telegram_thread_id: telegramThreadId,
        bindings: {
          airtable: airtableReady,
          r2: r2Ready,
          telegram: telegramReady,
          confirmation_token: tokenReady,
        },
        analytics: authorityRuntimeHealth(env, "payments-worker", ctx),
        ready: airtableReady && r2Ready && telegramReady && tokenReady && telegramThreadId === 22,
      }, 200);
    }

    const shopExpiryResponse = await handleShopIntentExpiry(request.clone(), env);
    if (shopExpiryResponse) return shopExpiryResponse;

    const shopRefundResponse = await handleShopRefundConfirm(request.clone(), env);
    if (shopRefundResponse) return shopRefundResponse;

    if (isShopIntentRequest(path, method)) {
      return handleShopIntent(request, env);
    }

    if (isFinalPaymentFlowRequest(path, method)) {
      return handleFinalPaymentFlow(request, env);
    }

    if (path === BLACKCARD_RETENTION_ADMIN_PATH) return handleBlackCardRetentionAdmin(request, env);

    if (path === BLACKCARD_INTERNAL_PATH) {
      return handleBlackCardMemberPayment(request, env, {
        intent: next => handleUnifiedPaymentIntent(next, env, payment => phase1Worker.fetch(payment, env, ctx)),
        instructions: next => handlePaymentInstructions(next, env, details =>
          handleCustomerSessionDetails(details, env, payment => phase1Worker.fetch(payment, env, ctx))),
        evidence: next => handleUnifiedSlipEvidence(next, env, payment => phase1Worker.fetch(payment, env, ctx)),
      });
    }

    if (isDoubleMomentRequest(path, method)) {
      return handleDoubleMomentRequest(request, env, (nextRequest) =>
        handleUnifiedPaymentIntent(nextRequest, env, (paymentRequest) => phase1Worker.fetch(paymentRequest, env, ctx))
      );
    }

    if (path === CARD_PATH + "/widget") return cardWidget(request, env);
    if (path === CARD_PATH) {
      return handleCard(request, env, t => {
        const next = new Request(new URL("/v1/confirm/payment-instructions", request.url), {
          method: "POST", headers: { origin: request.headers.get("origin"), "content-type": "application/json" },
          body: JSON.stringify({ t }),
        });
        return handlePaymentInstructions(next, env, details =>
          handleCustomerSessionDetails(details, env, payment => phase1Worker.fetch(payment, env, ctx)));
      });
    }

    if (isPaymentInstructionsRequest(path, method)) {
      return handlePaymentInstructions(request, env, async (detailsRequest) => {
        const shopDetails = await maybeHandleShopConfirmationDetails(detailsRequest, env);
        if (shopDetails) return shopDetails;
        return handleCustomerSessionDetails(detailsRequest, env, (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx));
      });
    }

    if (isCustomerSessionDetailsRequest(path, method)) {
      const shopDetails = await maybeHandleShopConfirmationDetails(request.clone(), env);
      if (shopDetails) return shopDetails;
      return handleCustomerSessionDetails(request, env, (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx));
    }

    if (isCanonicalConfirmLinkRequest(path, method)) {
      const canonicalRequest = await canonicalizeConfirmLinkRequest(request);
      const response = await handleCanonicalConfirmLink(canonicalRequest, env, ctx);
      return reconcileSigilConfirmLinkMoneyTruth(canonicalRequest, response, env);
    }

    if (isConfirmationReissueRequest(path, method)) {
      return handleConfirmationReissue(request, env);
    }

    if (isModelConfirmationReissueRequest(path, method)) {
      return handleModelConfirmationReissue(request, env);
    }

    if (isPartnerModelLinkRequest(path, method)) {
      return handlePartnerModelLink(request, env);
    }

    if (isRedCardCheckoutPath(path, method)) return handleRedCardCheckout(request, env);

    if (isUnifiedPaymentIntentRequest(path, method)) {
      const intent = await request.clone().json().catch(() => null);
      if (String(intent?.session_id || "").trim().startsWith("webmem_")) {
        const web = await prepareWebMembershipIntent(request, env, intent);
        return web.response || handleUnifiedPaymentIntent(web.request, env, (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx));
      }
      if (publicRenewalPackage(intent?.session_id)) {
        const error = await publicRenewalIntentProblem(env, intent);
        if (error) return Response.json({ ok: false, error }, { status: error.endsWith("_unavailable") ? 503 : 409 });
      } else if (String(intent?.session_id || "").trim().startsWith("publicmem_red_card_") ||
        String(intent?.package_code || intent?.package || "").trim().toLowerCase() === "red_card") {
        return Response.json({ ok: false, error: "red_card_verified_account_required" }, { status: 409 });
      }
      return handleUnifiedPaymentIntent(request, env, (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx));
    }

    if (isUnifiedSlipEvidenceRequest(path, method)) {
      const settlementRequest = request.clone();
      const slipResponse = await handleUnifiedSlipEvidence(request, env, (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx));
      const settlementResponse = await reconcileCanonicalWebRenewalProof(settlementRequest, slipResponse, env);
      return preserveCanonicalWebRenewalPaymentSuccess(settlementResponse);
    }

    if (isUnifiedConfirmVerifyRequest(path, method)) {
      const shopVerifyRequest = request.clone();
      const verifiedResponse = await enrichUnifiedConfirmVerify(
        request,
        env,
        (nextRequest) => phase1Worker.fetch(nextRequest, env, ctx),
      );
      return enrichShopConfirmVerify(shopVerifyRequest, verifiedResponse, env);
    }

    if (isReviewedProofRequest(path, method)) {
      // Looking at a membership term writes nothing, so nothing after an approval may run either.
      if ((await request.clone().json().catch(() => null))?.membership_preview === true) {
        return handleReviewedProof(request, env, ctx, async () => json({ ok: false, error: "membership_preview_read_only" }, 409));
      }
      const analyticsRequest = request.clone();
      const reconcileRequest = request.clone();
      const shopRequest = request.clone();
      const doubleMomentRequest = request.clone();
      const finalPaymentRequest = request.clone();
      const shopPreflight = await preflightReviewedShopPayment(shopRequest.clone(), env);
      if (shopPreflight) return shopPreflight;

      const reviewResponse = await handleReviewedProof(request, env, ctx, async (body) => {
        if (!String(env.INTERNAL_TOKEN || "").trim()) {
          return json({ ok: false, error: "payments_internal_token_not_ready", authority: "payments-worker" }, 503);
        }

        if (isEmailLessLineRenewalMoneyTruth(body)) {
          return commitEmailLessLineRenewalMoneyTruth(env, body);
        }

        let components = null;
        try {
          components = await resolveSigilCombinedPaymentComponents(
            env,
            body.payment_ref || body.transaction_ref,
            body.amount_thb ?? body.amount,
          );
        } catch (error) {
          return json({
            ok: false,
            authority: "payments-worker",
            error: String(error?.message || error || "sigil_payment_component_resolution_failed"),
          }, Number(error?.status || 409));
        }
        if (components) {
          return runSigilCombinedReviewedNotify(request, env, ctx, body, components);
        }

        const headers = internalNotifyHeaders(env);
        return phase1Worker.fetch(new Request(new URL(NOTIFY_PATH, request.url), {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        }), env, ctx);
      });
      const shopResponse = await reconcileReviewedShopPayment(shopRequest.clone(), reviewResponse, env);
      const termResponse = await reconcilePremiumReviewedMembershipTerm(reconcileRequest.clone(), shopResponse, env);
      const entitlementResponse = await reconcileReviewedMembershipEntitlement(reconcileRequest, termResponse, env);
      const doubleMomentResponse = await reconcileDoubleMomentReviewedProof(doubleMomentRequest, entitlementResponse, env);
      const finalResponse = await reconcileReviewedFinalPayment(finalPaymentRequest, doubleMomentResponse, env);
      queueReviewedPaymentAuthorityEvents(ctx, env, analyticsRequest, finalResponse);
      if (typeof ctx?.waitUntil === "function") {
        const noticeResponse = finalResponse.clone();
        const noticeTask = analyticsRequest.clone().json()
          .then(input => editVerifiedMembershipTelegramProof(env, noticeResponse, input))
          .catch(() => console.warn("verified_membership_telegram_edit_failed"));
        ctx.waitUntil(noticeTask);
      }
      return finalResponse;
    }

    return phase1Worker.fetch(request, env, ctx);
  },
};

function queueReviewedPaymentAuthorityEvents(ctx, env, request, response) {
  if (!response?.ok) return;
  const task = Promise.all([
    request.clone().json().catch(() => null),
    response.clone().json().catch(() => null),
  ]).then(([body, payload]) => {
    if (!body || !payload?.ok) return;
    const decision = String(body.decision || "").trim().toLowerCase();
    if (decision !== "approved") return;

    const paymentRef = String(body.payment_ref || body.transaction_ref || "").trim();
    if (!paymentRef) return;

    const paymentStage = String(body.payment_stage || body.stage || body.payment_type || "").trim().toLowerCase();
    const paymentFlow = paymentStage === "membership"
      ? "membership_payment"
      : paymentStage === "shop"
        ? "shop_payment"
        : paymentStage === "mms"
          ? "mms_payment"
          : "booking_payment";
    const paymentWorld = paymentStage === "shop"
      ? "shop"
      : paymentStage === "mms"
        ? "mms"
        : paymentStage === "membership"
          ? "member"
          : "private";
    const amount = Number(body.amount_thb ?? body.amount);
    queueAuthorityEvent(ctx, env, {
      event: "payment_verified",
      authority: "payments-worker",
      scope: "payment",
      distinctValue: paymentRef,
      insertValue: `${paymentRef}:${paymentStage || "unknown"}`,
      properties: {
        surface: "payment",
        flow: paymentFlow,
        world: paymentWorld,
        payment_stage: paymentStage || "unknown",
        amount_thb: Number.isFinite(amount) ? amount : undefined,
        currency: "THB",
        verification: "official",
        decision: "approved",
        status: "verified",
        duplicate: payload.duplicate === true,
      },
    });

    const materialized = payload.entitlement_materialized === true
      || payload.membership_write_through?.status === "materialized";
    if (paymentStage === "membership" && materialized) {
      const memberCorrelation = String(body.member_id || body.member_record_id || paymentRef).trim();
      queueAuthorityEvent(ctx, env, {
        event: "membership_activated",
        authority: "payments-worker",
        scope: "membership",
        distinctValue: memberCorrelation,
        insertValue: `${paymentRef}:membership_activated`,
        properties: {
          surface: "membership",
          flow: "membership_activation",
          world: "member",
          payment_stage: "membership",
          package_code: String(body.package_code || body.package || payload.membership_write_through?.package_code || "").trim(),
          status: "active",
          materialized: true,
          duplicate: payload.duplicate === true,
        },
      });
    }
  }).catch(() => null);

  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(task);
  else void task;
}

async function runSigilCombinedReviewedNotify(request, env, ctx, body, components) {
  const notifyRequest = new Request(new URL(NOTIFY_PATH, request.url), {
    method: "POST",
    headers: internalNotifyHeaders(env),
    body: JSON.stringify(body),
  });

  const baseEnv = { ...env, POINTS_RATE: "9007199254740991" };
  const response = await workerWithSlipEvidence.fetch(notifyRequest, baseEnv, ctx);
  if (!response.ok) return response;

  const payload = await response.clone().json().catch(() => null);
  if (!payload?.ok) return response;

  try {
    await enforceSigilSessionServiceAmount(env, body.session_id, components);
  } catch (error) {
    return json({
      ok: false,
      authority: "payments-worker",
      error: String(error?.message || error || "sigil_session_service_amount_reconcile_failed"),
    }, Number(error?.status || 502));
  }

  const pointsLedger = await awardBasePointsPhase1(env, {
    payment_ref: body.payment_ref || body.transaction_ref,
    stage: body.stage || body.payment_stage || body.payment_type || "deposit",
    session_id: body.session_id,
    amount_thb: components.points_eligible_amount_thb,
    payment_amount_thb: body.amount_thb ?? body.amount,
    member_id: body.member_id,
    member_email: body.member_email || body.email,
  }).catch((error) => ({
    ok: false,
    awarded: false,
    error: String(error?.message || error || "points_phase1_failed"),
  }));

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-mmd-payment-components", "membership_action_v1");
  return new Response(JSON.stringify({
    ...payload,
    pricing_breakdown: components,
    points_ledger: pointsLedger,
  }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function internalNotifyHeaders(env) {
  const token = String(env.INTERNAL_TOKEN || "").trim();
  return new Headers({
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`,
    "X-Internal-Token": token,
  });
}

function normalizePath(pathname = "") {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "X-MMD-Payment-Authority": "payments-worker",
    },
  });
}
