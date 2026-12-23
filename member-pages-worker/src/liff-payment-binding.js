import { withSignupPaymentLease } from "./liff-signup-payment-lease.js";
import liffFoundation, { canStartSignupCheckout, isSelectedPackageCurrent } from "./liff-identity-foundation.js";
import { getLiffGatewayStore } from "./liff-gateway-airtable.js";
import { resolveCanonicalRenewalOffer } from "./renewal-offer.js";

const PAYMENT_INTENT_PATHS = new Set([
  "/member/api/liff/payment-intent",
  "/member/api/liff/payment-intent/",
]);
const SESSION_COOKIE = "__Host-mmd_liff_session";
const PAYMENT_TIMEOUT_MS = 8000;
const LIFF_SESSION_TTL_SECONDS = 15 * 60;
const PAYMENTS_INTENT_URL = "https://payments.internal/v1/pay/verify";
const CANONICAL_STATUS_ROUTE = "/member/payments";
const CONTRACT_UNAVAILABLE = "PAYMENT_TOKEN_CONTRACT_UNAVAILABLE";

export default {
  async fetch(request, env = {}, ctx) {
    if (!isLiffPaymentIntentRequest(request)) return liffFoundation.fetch(request, env, ctx);

    // Keep the foundation as the authorization and package-policy gate. Only a
    // request that passed its same-origin, LIFF-session, member, package and
    // stale-selection checks can reach the explicit contract-unavailable state.
    const replay = request.clone();
    const guardedResponse = await liffFoundation.fetch(request, env, ctx);
    return completeValidatedLiffPaymentIntent(replay, guardedResponse, env);
  },
};

export function isLiffPaymentIntentRequest(request) {
  if (!(request instanceof Request) || request.method !== "POST") return false;
  let path;
  try { path = new URL(request.url).pathname.toLowerCase().replace(/\/{2,}/g, "/"); } catch { return false; }
  return PAYMENT_INTENT_PATHS.has(path);
}

export async function completeValidatedLiffPaymentIntent(request, guardedResponse, env = {}) {
  if (!isLiffPaymentIntentRequest(request) || !(guardedResponse instanceof Response)) return guardedResponse;

  const guardedPayload = await guardedResponse.clone().json().catch(() => null);
  if (guardedResponse.status !== 503 || guardedPayload?.error?.code !== CONTRACT_UNAVAILABLE) return guardedResponse;
  if (!isNoGrantEnvelope(guardedPayload?.data?.grants)) return failClosed(guardedResponse, "LIFF_PAYMENT_GUARD_INVALID", "Payment setup could not be verified safely.", 503);
  if (!env.PAYMENTS_WORKER?.fetch) return failClosed(guardedResponse, "PAYMENTS_WORKER_BINDING_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  if (!env.LIFF_IDENTITY_KV || !String(env.LIFF_SESSION_SECRET || "").trim()) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  }

  const browserBody = await request.clone().json().catch(() => null);
  const requestedPackage = normalizePackageCode(browserBody?.package_code);
  const requestedStage = normalizeRequestedStage(browserBody?.payment_stage);
  if (!requestedPackage || !requestedStage) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_REQUEST_INVALID", "Payment setup could not be verified safely.", 400);
  }

  const rotatedToken = responseCookieValue(guardedResponse, SESSION_COOKIE);
  if (!rotatedToken) return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);

  const sessionKey = `liff:session:${await keyedDigest(env.LIFF_SESSION_SECRET, `session:${rotatedToken}`)}`;
  const session = await env.LIFF_IDENTITY_KV.get(sessionKey, "json").catch(() => null);
  if (!validRotatedSession(session)) return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);

  const selected = session.selected_package;
  let amountThb = Number(selected?.amount_thb);
  if (!selected
    || normalizePackageCode(selected.package_code) !== requestedPackage
    || selected.requires_manual_review === true
    || !Number.isFinite(amountThb)
    || amountThb <= 0
    || !String(session.session_id || "").trim()) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_SELECTION_INVALID", "Select an eligible package first.", 409);
  }

  let renewalOffer = null;
  if (String(session.liff_intent || "").trim().toLowerCase() === "renew") {
    try {
      renewalOffer = await resolveCanonicalRenewalOffer(env, session);
    } catch {
      renewalOffer = { status: "review_required", reason: "renewal_offer_resolution_failed" };
    }
    if (renewalOffer?.status !== "ready") {
      return failClosed(guardedResponse, "LIFF_RENEWAL_OFFER_UNAVAILABLE", "Renewal pricing could not be verified safely.", 503);
    }
    if (normalizePackageCode(renewalOffer.package_code) !== requestedPackage) {
      return failClosed(guardedResponse, "LIFF_RENEWAL_PACKAGE_CHANGE_REQUIRES_MEMBERSHIP_FLOW", "Package changes must use the membership flow.", 409);
    }
    amountThb = Number(renewalOffer.amount_thb);
    if (!Number.isFinite(amountThb) || amountThb <= 0) {
      return failClosed(guardedResponse, "LIFF_RENEWAL_OFFER_INVALID", "Renewal pricing could not be verified safely.", 503);
    }
  }

  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore || !String(session.gateway_record_id || "").trim()) {
    return failClosed(guardedResponse, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "Payment setup is temporarily unavailable.", 503);
  }
  const signup = session.liff_intent === "signup" && ["standard", "premium"].includes(requestedPackage);
  const signupSessionStillCurrent = async () => {
    const current = await env.LIFF_IDENTITY_KV.get(sessionKey, "json");
    return validRotatedSession(current) && current.session_id === session.session_id
      && current.line_user_id === session.line_user_id && current.rotation === session.rotation
      && current.liff_intent === "signup" && !current.read_grace_only && !current.superseded_at
      && !current.identity_recovery_state && !current.payment_ref && !current.payment_intent_session_id;
  };
  const writePayment = async lease => {
    if (lease) {
      if (requestedStage !== "membership" || typeof gatewayStore.recordSignupPaymentBridge !== "function"
        || !await signupSessionStillCurrent() || !await canStartSignupCheckout(env, session, { underLease: true })) {
        return failClosed(guardedResponse, "SIGNUP_ACCOUNT_CHECK_REQUIRED", "Check your account status before making a signup payment.", 409);
      }
      const currentPackage = await gatewayStore.resolvePackage(requestedPackage, "signup");
      if (!currentPackage || currentPackage.requires_manual_review || !isSelectedPackageCurrent(selected, currentPackage, session)
        || !await signupSessionStillCurrent()) {
        return failClosed(guardedResponse, "PAYMENT_INTENT_STALE_PACKAGE", "Select an eligible package first.", 409);
      }
    }
    const canonicalStage = "membership";
    const resume = lease ? await gatewayStore.prepareSignupPayment?.({
      lineUserId: session.line_user_id, packageCode: requestedPackage, amountThb,
    }) : null;
    const paymentSessionId = resume?.paymentSessionId || String(session.session_id).trim();
    // Reopening an existing payment creates nothing, so a failure may be retried.
    if (lease && !resume) await lease.writeStarted();
    const upstream = await callPaymentsWorker(env, {
      session_id: paymentSessionId,
      payment_stage: canonicalStage,
      amount: amountThb,
      package_code: requestedPackage,
      notes: paymentIntentNote(session, requestedStage, renewalOffer),
    });
    if (!upstream.ok) {
      return failClosed(guardedResponse, upstream.code, "Payment setup is temporarily unavailable.", upstream.status);
    }

    const payment = validateCanonicalPayment(upstream.payload, paymentSessionId);
    if (signup && !hasConsistentSignupPaymentState(upstream.payload, requestedPackage)) {
      return failClosed(guardedResponse, "LIFF_SIGNUP_PAYMENT_STATE_MISMATCH", "Payment setup could not be verified safely.", 409);
    }
    if (session.liff_intent === "signup" && upstream.payload?.amount !== amountThb) {
      return failClosed(guardedResponse, "LIFF_SIGNUP_PAYMENT_AMOUNT_MISMATCH", "Payment setup could not be verified safely.", 409);
    }
    if (!payment.ok || (resume && payment.payment_ref !== resume.paymentRef)) {
      return failClosed(guardedResponse, "PAYMENTS_WORKER_CONTRACT_INVALID", "Payment setup is temporarily unavailable.", 502);
    }

    try {
      // Airtable stores the canonical payments-worker session bridge only. The
      // signed /sigil/pay URL is kept only in the short-lived signed LIFF session
      // so /member/payments can resume the exact backend-issued handoff. It is not
      // persisted in the gateway table and never becomes a second money authority.
      if (lease) {
        if (!resume) await gatewayStore.recordSignupPaymentBridge({
          recordId: session.gateway_record_id, liffSessionId: session.session_id, lineUserId: session.line_user_id,
          paymentSessionId: payment.session_id, packageCode: requestedPackage, amountThb,
        });
        if (!await signupSessionStillCurrent()) throw Error("SIGNUP_PAYMENT_SESSION_CHANGED");
      } else {
        await gatewayStore.upsertSession({
          session_id: session.session_id,
          payment_intent_session_id: payment.session_id,
          requested_package: requestedPackage,
          renewal_amount_thb: amountThb,
        }, session.gateway_record_id);
      }

      session.payment_intent_session_id = payment.session_id;
      session.payment_binding_status = "canonical_pending";
      session.payment_ref = payment.payment_ref;
      session.payment_stage = canonicalStage;
      session.payment_package_code = requestedPackage;
      session.payment_amount_thb = amountThb;
      session.customer_payment_url = payment.customer_payment_url;
      session.payment_intent_created_at = new Date().toISOString();
      session.route_after_liff = CANONICAL_STATUS_ROUTE;
      session.next_screen_key = "payment_start";
      if (renewalOffer?.status === "ready") {
        session.renewal_offer = {
          package_code: renewalOffer.package_code,
          amount_thb: amountThb,
          price_rule: safeCode(renewalOffer.price_rule),
          history_status: String(renewalOffer.history_status || "").slice(0, 40),
        };
      }

      const remainingSeconds = Math.ceil((Number(session.expires_at || 0) - Date.now()) / 1000);
      const ttl = Math.min(LIFF_SESSION_TTL_SECONDS, Math.max(60, remainingSeconds));
      await env.LIFF_IDENTITY_KV.put(sessionKey, JSON.stringify(session), { expirationTtl: ttl });
    } catch {
      // Signup retains the shared hold when the payment or its bridge could
      // have been written. The canonical renewal retry contract is unchanged.
      return failClosed(guardedResponse, "LIFF_PAYMENT_STATE_PERSIST_FAILED", "Payment setup is temporarily unavailable.", 503);
    }

    if (lease) await lease.commit();
    return successFromGuard(guardedResponse, guardedPayload, {
      payment_ref: payment.payment_ref,
      session_id: payment.session_id,
      payment_stage: canonicalStage,
      package_code: requestedPackage,
      amount_thb: amountThb,
      payment_status: "pending",
      verification_status: "pending",
      customer_payment_url: payment.customer_payment_url,
      redirect_to: payment.customer_payment_url,
      renewal_price_rule: renewalOffer?.status === "ready" ? safeCode(renewalOffer.price_rule) : "",
      renewal_history_status: renewalOffer?.status === "ready" ? String(renewalOffer.history_status || "").slice(0, 40) : "",
      unified_payment_flow: "v1",
    });
  };

  if (!signup) return writePayment();
  try {
    return await withSignupPaymentLease(env, session.line_user_id, writePayment);
  } catch {
    return failClosed(guardedResponse, "SIGNUP_ACCOUNT_CHECK_REQUIRED", "Check your account status before making a signup payment.", 409);
  }
}

async function callPaymentsWorker(env, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PAYMENT_TIMEOUT_MS);
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request(PAYMENTS_INTENT_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-mmd-source": "member-pages-worker",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    }));
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true) {
      return {
        ok: false,
        status: response.status >= 500 ? 503 : 502,
        code: response.status >= 500 ? "PAYMENTS_WORKER_UNAVAILABLE" : "PAYMENTS_WORKER_INTENT_REJECTED",
      };
    }
    return { ok: true, payload };
  } catch (error) {
    return {
      ok: false,
      status: 503,
      code: error?.name === "AbortError" ? "PAYMENTS_WORKER_TIMEOUT" : "PAYMENTS_WORKER_UNAVAILABLE",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function hasConsistentSignupPaymentState(payload, packageCode) {
  const expected = {
    package_code: packageCode,
    payment_stage: "membership",
    status: "pending",
    payment_status: "pending",
    verification_status: "pending",
    entitlement_granted: false,
  };
  return Object.entries(expected).every(([field, value]) => !Object.hasOwn(payload, field) || payload[field] === value)
    && (!Object.hasOwn(payload, "grants") || (isNoGrantEnvelope(payload.grants) && Object.values(payload.grants).every(value => value === false)));
}

function validateCanonicalPayment(payload, expectedSessionId) {
  const paymentRef = safeToken(payload?.payment_ref, 220);
  const sessionId = String(payload?.session_id || "").trim();
  const customerPaymentUrl = canonicalSigilPayUrl(payload?.customer_payment_url);
  if (payload?.unified_payment_flow !== "v1"
    || !paymentRef
    || !sessionId
    || sessionId !== String(expectedSessionId || "").trim()
    || !customerPaymentUrl) {
    return { ok: false };
  }
  return {
    ok: true,
    payment_ref: paymentRef,
    session_id: sessionId,
    customer_payment_url: customerPaymentUrl,
  };
}

function canonicalSigilPayUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:"
      || url.hostname !== "mmdbkk.com"
      || url.port
      || url.username
      || url.password
      || url.pathname !== "/sigil/pay"
      || url.hash
      || url.searchParams.size !== 1
      || !safeToken(url.searchParams.get("t"), 8192)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function paymentIntentNote(session, requestedStage, renewalOffer = null) {
  const intent = String(session?.liff_intent || "unknown").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 40) || "unknown";
  const parts = [`source=line_liff`, `intent=${intent}`, `requested_stage=${requestedStage}`];
  if (renewalOffer?.status === "ready") {
    const priceRule = safeCode(renewalOffer.price_rule);
    const spend = Number(renewalOffer.service_spend_365_thb);
    if (priceRule) parts.push(`renewal_price_rule=${priceRule}`);
    if (typeof renewalOffer.service_spend_365_thb === "number" && Number.isFinite(spend) && spend >= 0) parts.push(`service_spend_365_thb=${Math.round((spend + Number.EPSILON) * 100) / 100}`);
  }
  return parts.join(";");
}

function normalizeRequestedStage(value) {
  const stage = String(value || "").trim().toLowerCase();
  return stage === "membership" || stage === "renewal" ? stage : "";
}

function normalizePackageCode(value) {
  const code = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code) ? code : "";
}

function safeCode(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120);
}

function validRotatedSession(session) {
  return Boolean(session
    && typeof session === "object"
    && Number(session.expires_at || 0) > Date.now()
    && String(session.session_id || "").trim());
}

function isNoGrantEnvelope(grants) {
  if (!grants || typeof grants !== "object") return false;
  return grants.membership === false
    && grants.points === false
    && grants.payment_status === false
    && grants.private_access === false;
}

function responseCookieValue(response, name) {
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie") || ""];
  for (const cookie of cookies) {
    const first = String(cookie || "").split(";", 1)[0];
    const index = first.indexOf("=");
    if (index <= 0 || first.slice(0, index) !== name) continue;
    return safeToken(first.slice(index + 1), 8192);
  }
  return "";
}

function safeToken(value, max) {
  const token = String(value || "").trim();
  return token && token.length <= max && /^[A-Za-z0-9._~-]+$/.test(token) ? token : "";
}

async function keyedDigest(secret, value) {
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

function successFromGuard(guardedResponse, guardedPayload, payment) {
  const headers = new Headers(guardedResponse.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  const baseData = guardedPayload?.data && typeof guardedPayload.data === "object" ? guardedPayload.data : {};
  const grants = isNoGrantEnvelope(baseData.grants)
    ? baseData.grants
    : { membership: false, points: false, payment_status: false, private_access: false };
  const data = {
    ...baseData,
    next_screen_key: "payment_start",
    route_after_liff: CANONICAL_STATUS_ROUTE,
    payment_binding_status: "canonical_pending",
    redirect_to: payment.redirect_to,
    customer_payment_url: payment.customer_payment_url,
    payment_ref: payment.payment_ref,
    payment_summary: {
      package_code: payment.package_code,
      amount_thb: payment.amount_thb,
      payment_stage: payment.payment_stage,
      payment_status: payment.payment_status,
      verification_status: payment.verification_status,
      ...(payment.renewal_price_rule ? { renewal_price_rule: payment.renewal_price_rule } : {}),
      ...(payment.renewal_history_status ? { renewal_history_status: payment.renewal_history_status } : {}),
    },
    unified_payment_flow: payment.unified_payment_flow,
    grants,
  };
  return new Response(JSON.stringify({ ok: true, data }), { status: 200, headers });
}

function failClosed(guardedResponse, code, message, status = 503) {
  const headers = new Headers(guardedResponse.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  return new Response(JSON.stringify({
    ok: false,
    error: { code, message },
    grants: { membership: false, points: false, payment_status: false, private_access: false },
  }), { status, headers });
}
