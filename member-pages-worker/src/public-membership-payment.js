import { membershipPrice, orderPriceKey } from "./membership-promotions-client.js";
import { getLiffGatewayStore } from "./liff-gateway-airtable.js";
import { withSignupPaymentLease } from "./liff-signup-payment-lease.js";
import { hasConsistentSignupPaymentState } from "./liff-payment-binding.js";
import { canStartSignupCheckout, readSignupCheckoutSession } from "./liff-identity-foundation.js";
import { verifyBookingMemberBinding } from "./booking-member-binding.js";
import { RED_CARD_INTENT_PATH } from "../../shared/red-card-purchase-contract.mjs";
import { getPublicMembershipPackage, PUBLIC_MEMBERSHIP_CATALOG } from "../../shared/payment-intelligence.mjs";
import { readMemberAppSession, rememberMemberPaymentSnapshot } from "./member-app-api.js";

const ROOT = "/member/api/liff/public-membership";
const CATALOG_PATH = ROOT + "/catalog";
const PURCHASE_PATH = ROOT + "/purchase";
const ALLOWED_ORIGINS = new Set(["https://mmdbkk.com", "https://www.mmdbkk.com", "https://mmdprive.webflow.io"]);

function clean(value, max = 300) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function normalizePath(value) {
  const path = clean(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-mmd-public-membership-payment": "v1",
    },
  });
}

function sameOrigin(request) {
  const origin = clean(request.headers.get("origin"), 240);
  if (!origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function purchaseSessionId(env, lineUserId, packageCode, memberRecordId = "", priceKey = orderPriceKey("signup", packageCode)) {
  const secret = clean(env.LIFF_SESSION_SECRET, 5000);
  if (secret.length < 32) throw new Error("public_membership_session_secret_unavailable");
  const digest = await hmacHex(secret, "public-membership:" + lineUserId + ":" + packageCode + priceKey + (memberRecordId ? ":account-v1:" + memberRecordId : ""));
  return "publicmem_" + packageCode + "_" + digest.slice(0, 24);
}

const atCurrentPrice = (item) => item && { ...item, amount_thb: membershipPrice("signup", item.package_code, item.amount_thb) };

function publicCatalog() {
  return Object.values(PUBLIC_MEMBERSHIP_CATALOG).map(atCurrentPrice).map((item) => ({
    package_code: item.package_code,
    label: item.label,
    amount_thb: item.amount_thb,
    duration_days: item.duration_days,
    entitlement_level: item.entitlement_level,
  }));
}

function canonicalPublicPaymentUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const keys = [...url.searchParams.keys()];
    if (url.origin !== "https://mmdbkk.com" || url.username || url.password || url.pathname !== "/pay/checkout" || url.hash) return "";
    if (keys.length !== 1 || keys[0] !== "t" || !url.searchParams.get("t")) return "";
    return url.toString();
  } catch {
    return "";
  }
}

async function createPaymentIntent(env, { signup, resumeRef, sessionId, packageItem, memberRecordId, previousSessionId }) {
  if (!env.PAYMENTS_WORKER?.fetch) throw new Error("payments_worker_not_configured");
  const red = packageItem.package_code === "red_card";
  if (red && clean(env.AUTH_SERVICE_MEMBER_TO_PAYMENTS, 5000).length < 32) throw new Error("red_card_payments_service_auth_unavailable");
  const request = new Request("https://payments.internal" + (red ? RED_CARD_INTENT_PATH : "/v1/pay/verify"), {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "x-mmd-source": "member-pages-worker",
      ...(red && { "x-internal-token": clean(env.AUTH_SERVICE_MEMBER_TO_PAYMENTS, 5000) }),
    },
    body: JSON.stringify({
      session_id: sessionId,
      payment_stage: "membership",
      amount: packageItem.amount_thb,
      package_code: packageItem.package_code,
      ...(red ? { member_record_id: memberRecordId, previous_session_id: previousSessionId } : { notes: "source=public_membership;official_verify_required=true" }),
    }),
  });
  const response = await env.PAYMENTS_WORKER.fetch(request);
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    const error = new Error(clean(payload?.error || "public_membership_payment_intent_failed"));
    error.status = response.status || 502;
    throw error;
  }
  if ((packageItem.package_code === "mmd_member" || signup)
    && (payload.session_id !== sessionId
      || (resumeRef ? payload.payment_ref !== resumeRef : payload.amount !== packageItem.amount_thb) || !clean(payload.payment_ref, 220)
      || !hasConsistentSignupPaymentState(payload, packageItem.package_code))) {
    const error = new Error("PUBLIC_MEMBERSHIP_PAYMENT_QUOTE_MISMATCH");
    error.status = 409;
    throw error;
  }
  const redirect = canonicalPublicPaymentUrl(payload.customer_payment_url);
  if (!redirect || payload.unified_payment_flow !== "v1") {
    const error = new Error("payments_worker_public_surface_contract_invalid");
    error.status = 502;
    throw error;
  }
  return {
    payment_ref: clean(payload.payment_ref, 220),
    session_id: clean(payload.session_id || sessionId, 220),
    redirect_to: redirect,
    customer_payment_url: redirect,
    payment_surface: "public",
  };
}

async function handlePurchase(request, env) {
  if (request.method !== "POST") return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  if (!sameOrigin(request)) return json({ ok: false, error: { code: "SAME_ORIGIN_REQUIRED" } }, 403);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ ok: false, error: { code: "INVALID_JSON" } }, 400);
  }
  const signupQuote = body.package_code === "mmd_member" && Object.hasOwn(body, "expected_amount_thb");
  if (Object.keys(body).some((key) => key !== "package_code" && !(signupQuote && key === "expected_amount_thb"))) {
    return json({ ok: false, error: { code: "BROWSER_PAYMENT_AUTHORITY_REJECTED" } }, 400);
  }

  const packageItem = atCurrentPrice(getPublicMembershipPackage(body.package_code));
  if (!packageItem) return json({ ok: false, error: { code: "PUBLIC_PACKAGE_NOT_FOUND" } }, 404);
  if (signupQuote && body.expected_amount_thb !== packageItem.amount_thb) {
    return json({ ok: false, error: { code: "PUBLIC_MEMBERSHIP_PAYMENT_QUOTE_MISMATCH" } }, 409);
  }

  const session = await readMemberAppSession(request, env);
  if (!session?.lineUserId) {
    return json({
      ok: false,
      error: { code: "LINE_SESSION_REQUIRED" },
      auth_required: true,
    }, 401);
  }

  const purchase = async lease => {
    let signupSession, gatewayStore, resume;
    if (lease) {
      gatewayStore = getLiffGatewayStore(env);
      signupSession = await readSignupCheckoutSession(request, env);
      if (typeof gatewayStore?.recordSignupPaymentBridge !== "function"
        || !signupSession?.gateway_record_id || signupSession.line_user_id !== session.lineUserId
        || !env.PAYMENTS_WORKER?.fetch
        || !await canStartSignupCheckout(env, signupSession, { underLease: true })) {
        return json({ ok: false, error: { code: "SIGNUP_ACCOUNT_CHECK_REQUIRED" } }, 409);
      }
    }
    let memberRecordId;
    if (packageItem.package_code === "red_card") {
      const binding = session.memberExists && !session.readGraceOnly ? await verifyBookingMemberBinding(
        env, session.lineUserId, session.memberId, { requirePaymentMember: true },
      ) : null;
      if (binding?.status === 503) return json({ ok: false, error: { code: "RED_CARD_IDENTITY_UNAVAILABLE" } }, 503);
      if (!binding?.memberRecordId) return json({
        ok: false,
        error: { code: "RED_CARD_ACCOUNT_VERIFICATION_REQUIRED" },
        account_verification_required: true,
      }, 409);
      memberRecordId = binding.memberRecordId;
    }
    const sessionId = await purchaseSessionId(env, session.lineUserId, packageItem.package_code, memberRecordId);
    const previousSessionId = memberRecordId
      // Orders from before member binding never carried a price, so look for them without one.
      ? await purchaseSessionId(env, session.lineUserId, packageItem.package_code, "", "")
      : undefined;
    if (lease) {
      const current = await readSignupCheckoutSession(request, env);
      if (current?.session_id !== signupSession.session_id || current.line_user_id !== signupSession.line_user_id
        || current.rotation !== signupSession.rotation || current.read_grace_only || current.superseded_at
        || current.member_exists !== false || current.identity_recovery_state || current.payment_ref || current.payment_intent_session_id) {
        return json({ ok: false, error: { code: "SIGNUP_ACCOUNT_CHECK_REQUIRED" } }, 409);
      }
      resume = await gatewayStore.prepareSignupPayment?.({
        lineUserId: session.lineUserId, packageCode: packageItem.package_code, amountThb: packageItem.amount_thb, paymentSessionId: sessionId,
      });
      // Reopening an existing payment creates nothing, so a failure may be retried.
      if (!resume) await lease.writeStarted();
    }
    const payment = await createPaymentIntent(env, { signup: Boolean(lease), sessionId, packageItem, memberRecordId, previousSessionId, resumeRef: resume?.paymentRef });
    if (lease && !resume) {
      await gatewayStore.recordSignupPaymentBridge({
        recordId: signupSession.gateway_record_id, liffSessionId: signupSession.session_id, lineUserId: signupSession.line_user_id,
        paymentSessionId: payment.session_id, packageCode: packageItem.package_code, amountThb: packageItem.amount_thb,
      });
    }
    const remembered = await rememberMemberPaymentSnapshot(request, env, {
      payment_ref: payment.payment_ref,
      session_id: payment.session_id,
      payment_stage: "membership",
      package_code: packageItem.package_code,
      amount_thb: packageItem.amount_thb,
      customer_payment_url: payment.customer_payment_url,
    }, memberRecordId ? session : null, signupSession);
    if (!remembered) {
      const error = new Error("PUBLIC_MEMBERSHIP_PAYMENT_STATE_PERSIST_FAILED");
      error.status = 503;
      throw error;
    }
    if (lease) await lease.commit();
    return json({
      ok: true,
      schema: "mmd_public_membership_purchase_v1",
      package: {
        package_code: packageItem.package_code,
        label: packageItem.label,
        amount_thb: packageItem.amount_thb,
        duration_days: packageItem.duration_days,
      },
      ...payment,
      evidence_only_until_verified: true,
      official_verification_required: true,
      entitlement_granted: false,
    });
  };

  try {
    // A new customer is approved from the signup record, so Elite needs one as well.
    return packageItem.package_code === "mmd_member" || packageItem.package_code === "elite" && !session.memberExists
      ? await withSignupPaymentLease(env, session.lineUserId, purchase)
      : await purchase();
  } catch (error) {
    return json({
      ok: false,
      error: { code: clean(error?.message || "PUBLIC_MEMBERSHIP_PAYMENT_UNAVAILABLE", 220) },
    }, Number(error?.status || 503));
  }
}

export function isPublicMembershipPaymentPath(input) {
  const url = input instanceof URL ? input : new URL(String(input));
  const path = normalizePath(url.pathname);
  return path === CATALOG_PATH || path === PURCHASE_PATH;
}

export async function handlePublicMembershipPayment(request, env = {}) {
  const path = normalizePath(new URL(request.url).pathname);
  if (path === CATALOG_PATH) {
    if (request.method !== "GET") return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405);
    const response = json({
      ok: true,
      schema: "mmd_public_membership_catalog_v1",
      packages: publicCatalog(),
      payment_surface: "/pay/checkout",
      official_verification_required: true,
    });
    response.headers.set("Vary", "Origin");
    if (request.headers.get("Origin") === "https://mmdprive.webflow.io") {
      response.headers.set("Access-Control-Allow-Origin", "https://mmdprive.webflow.io");
    }
    return response;
  }
  if (path === PURCHASE_PATH) return handlePurchase(request, env);
  return json({ ok: false, error: { code: "PUBLIC_MEMBERSHIP_ROUTE_NOT_FOUND" } }, 404);
}

export const PUBLIC_MEMBERSHIP_PAYMENT_INTERNALS = Object.freeze({
  publicCatalog,
  canonicalPublicPaymentUrl,
  purchaseSessionId,
});
