import { receiptPurpose } from "../shared/payment-proof-ops-summary.mjs";
import { LIFF_RENEWAL_SESSION } from "../shared/public-renewal.mjs";
import { hasLegacyLiffSignupRenewalAmount, isPrivateLiffSignupPayment } from "../shared/private-liff-signup-payment.mjs";
import {doubleMomentTestDeadline} from './double-moment-test-access.js';
import { resolvePersistedShopBrand, SHOP_BRANDS, shopPaymentThreads } from "../shared/shop-brand-context.mjs";
import { classifyPaymentOpsRoute, membershipInferenceLabel, paymentPresentationLane } from "../shared/payment-intelligence.mjs";
import { verifyConfirmToken } from "./index.js";
import { withPaymentEvidenceLock } from "../shared/canonical-payment-evidence.mjs";
import { inspectPaymentProof, paymentProofIdentity, paymentProofReviewUrl, unavailableProofPrecheck } from "../shared/payment-proof-precheck.mjs";
import { dispatchPaymentNotification, drainPaymentNotifications } from "../shared/payment-notification-outbox.mjs";
import { formulaValue } from "./lib/payment-primitives.js";
import { webProofTelegramCaption, proofDocumentDisplayName, paymentProductOpsDetails } from "./proof-notification-caption.mjs";
import { syncLiffProofProjection } from "./liff-proof-projection.mjs";
import { webMembershipClaimedName } from "../shared/web-membership-order.mjs";
import { priceHasEnded } from "../shared/membership-promotions.mjs";
import { ownerRenewalApprovalId } from "../shared/owner-renewal-approval.mjs";
import { paymentPrices } from "./membership-promotions-read.js";
import { readOriginalCheckoutFinalPayment, readOriginalCheckoutFullPayment } from "./confirmation-details.js";
import { ensureFinalPaymentIntent } from "./final-payment-flow.js";
import { withCanonicalProofRequest } from "./index.with-slip-evidence.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const PAY_INTENT_PATH = "/v1/pay/verify";
const SLIP_EVIDENCE_PATH = "/v1/pay/slip/evidence";
const CONFIRM_VERIFY_PATH = "/v1/confirm/verify";
// Webflow still serves the v21 form. Keep it behind the same signed-customer,
// canonical-payment and file-required guards as the current web payment forms.
const CANONICAL_WEB_SOURCES = new Set(["sigil_pay", "sigil_pay_v21", "sigil_pay_v22", "public_pay", "job_confirmation", "pay_membership", "member_payments"]);
const PAID_STATES = new Set(["paid", "verified", "success", "completed"]);
const PROOF_STATES = new Set(["submitted", "pending", "pending_review", "review", "review_required", "needs_review", "under_review", "matched", "verified", "approved"]);
const MAX_FILE_BYTES = 15 * 1024 * 1024;

function clean(value, max = 4000) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

function code(value) {
  return clean(value, 180).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// The customer's own pick on the payment page. This is evidence for reviewers only:
// it never replaces the canonical Payment Method, amount or verification state.
const CUSTOMER_SELECTABLE_METHODS = new Set(["promptpay", "bank_transfer", "paypal_card"]);

function customerSelectedMethod(form) {
  const value = code(form.get("payment_method") || form.get("selected_method"));
  return CUSTOMER_SELECTABLE_METHODS.has(value) ? value : "";
}

function normalizePath(value) {
  const path = clean(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function positive(value) {
  const n = Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function compact(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ""));
}

function bytesToHex(buffer) {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || ""))));
}

function base64UrlEncode(value) {
  const bytes = new TextEncoder().encode(String(value || ""));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function hmacSha256Hex(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, encoder.encode(String(message || ""))));
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
      ...headers,
    },
  });
}

function rebuildJson(response, data) {
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, private");
  return new Response(JSON.stringify(data), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function requestWithJson(request, body) {
  const headers = new Headers(request.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify(body),
  });
}

export function isUnifiedPaymentIntentRequest(path, method = "POST") {
  return normalizePath(path) === PAY_INTENT_PATH && String(method).toUpperCase() === "POST";
}

export function isUnifiedSlipEvidenceRequest(path, method = "POST") {
  return normalizePath(path) === SLIP_EVIDENCE_PATH && String(method).toUpperCase() === "POST";
}

export function isUnifiedConfirmVerifyRequest(path, method = "POST") {
  return normalizePath(path) === CONFIRM_VERIFY_PATH && String(method).toUpperCase() === "POST";
}

export async function stablePaymentRef(sessionId, paymentStage) {
  const session = clean(sessionId, 220);
  const stage = code(paymentStage || "deposit") || "deposit";
  if (!session) throw new Error("session_id_required");
  return `pay_${(await sha256Hex(`${session}:${stage}`)).slice(0, 24)}`;
}

function signingSecret(env) {
  return clean(env.PAYMENT_CONFIRMATION_SIGNING_SECRET || env.CONFIRM_KEY, 5000);
}

function tokenTtl(env) {
  const seconds = Math.floor(Number(env.PAY_TOKEN_TTL_SECONDS || 2592000));
  return Math.min(Math.max(Number.isFinite(seconds) ? seconds : 2592000, 60), 2592000);
}

export async function mintCustomerToken(env, { session_id, payment_ref, payment_type }) {
  const secret = signingSecret(env);
  if (!secret) throw new Error("missing_payment_confirmation_signing_secret");
  if (!env.PAY_SESSIONS_KV) throw new Error("missing_pay_sessions_kv");

  const iat = Math.floor(Date.now() / 1000);
  const testDeadline = await doubleMomentTestDeadline(env,session_id);
  const exp = Math.min(iat + tokenTtl(env),testDeadline ?? Infinity);
  const claims = {
    kind: "customer_confirm",
    role: "customer",
    session_id: clean(session_id, 220),
    payment_ref: clean(payment_ref, 220),
    payment_type: code(payment_type || "deposit") || "deposit",
    iat,
    exp,
  };
  const encoded = base64UrlEncode(JSON.stringify(claims));
  const token = `${encoded}.${await hmacSha256Hex(encoded, secret)}`;
  const tokenHash = await sha256Hex(token);
  await env.PAY_SESSIONS_KV.put(`sig:${tokenHash.slice(0, 24)}`, JSON.stringify(claims), {
    expirationTtl: tokenTtl(env),
  });
  return token;
}

export function paymentPageUrl(token, context = {}) {
  const lane = paymentPresentationLane(context);
  const pathname = lane === "public" ? "/pay/checkout" : "/sigil/pay";
  return `https://mmdbkk.com${pathname}?t=${encodeURIComponent(token)}`;
}

export async function handleUnifiedPaymentIntent(request, env, downstream) {
  const body = await request.clone().json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return downstream(request);

  const sessionId = clean(body.session_id, 220);
  const stage = code(body.payment_stage || body.payment_type || "deposit") || "deposit";
  if (!sessionId) return downstream(request);

  const paymentRef = clean(body.payment_ref || body.transaction_ref, 220) || await stablePaymentRef(sessionId, stage);
  const nextBody = { ...body, payment_ref: paymentRef };
  const response = await downstream(requestWithJson(request, nextBody));
  if (!response.ok) return response;
  const data = await response.clone().json().catch(() => null);
  if (!data || data.ok !== true) return response;

  try {
    const canonicalRef = clean(data.payment_ref || paymentRef, 220);
    const canonicalSession = clean(data.session_id || sessionId, 220);
    const canonicalStage = code(data.payment_stage || stage) || stage;
    const canonicalPackage = code(data.package_code || nextBody.package_code);
    const paymentSurface = paymentPresentationLane({
      package_code: canonicalPackage,
      payment_stage: canonicalStage,
    });
    const customerToken = await mintCustomerToken(env, {
      session_id: canonicalSession,
      payment_ref: canonicalRef,
      payment_type: canonicalStage,
    });
    const liffRenewal = canonicalStage === "membership" && LIFF_RENEWAL_SESSION.test(canonicalSession);
    return rebuildJson(response, {
      ...data,
      payment_ref: canonicalRef,
      session_id: canonicalSession,
      customer_t: customerToken,
      customer_payment_url: liffRenewal ? `https://mmdbkk.com/pay/checkout?t=${encodeURIComponent(customerToken)}` : paymentPageUrl(customerToken, {
        package_code: canonicalPackage,
        payment_stage: canonicalStage,
      }),
      payment_surface: liffRenewal ? "public" : paymentSurface,
      unified_payment_flow: "v1",
    });
  } catch (error) {
    return json({
      ok: false,
      error: clean(error?.message || error || "customer_payment_link_failed", 300),
      authority: "payments-worker",
    }, 503);
  }
}

function airtableTable(env, kind) {
  if (kind === "proofs") return clean(env.AIRTABLE_TABLE_PAYMENT_PROOFS || env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID || "tblfJfM4Sqag9zrLi");
  if (kind === "sessions") return clean(env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX");
  return clean(env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ");
}

function airtableReady(env) {
  return Boolean(clean(env.AIRTABLE_BASE_ID) && clean(env.AIRTABLE_API_KEY));
}

async function airtableFetch(env, url, init = {}) {
  const request = new Request(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || (init.redirect === "manual" && response.redirected)) {
    const error = new Error(`airtable_${response.status}`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function findFirstByFields(env, tableName, fieldNames, value) {
  if (!airtableReady(env) || !clean(value)) return null;
  for (const fieldName of fieldNames) {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName)}`);
    url.searchParams.set("maxRecords", "1");
    url.searchParams.set("filterByFormula", `{${fieldName}}='${formulaValue(value)}'`);
    try {
      const data = await airtableFetch(env, url.toString(), { method: "GET" });
      if (Array.isArray(data.records) && data.records[0]) return data.records[0];
    } catch (error) {
      if (Number(error?.status) !== 422) throw error;
    }
  }
  return null;
}

async function findPayment(env, paymentRef) {
  return findFirstByFields(env, airtableTable(env, "payments"), ["payment_ref", "Payment Reference"], paymentRef);
}

// The pay page shows the balance once the deposit is verified, but the bill used to
// exist only after the model arrived, so a customer who paid earlier could not send
// the slip. The same issuer now opens the bill when a real file arrives; it sets the
// amount from the verified ledger and refuses balances that are not collectable yet.
async function readOrOpenFinalPayment(env, claims, paymentRef, file) {
  try {
    return await readOriginalCheckoutFinalPayment(env, claims, paymentRef);
  } catch (error) {
    if (error?.message !== "canonical_payment_not_found" || !file || file.size > MAX_FILE_BYTES) throw error;
  }
  await ensureFinalPaymentIntent(env, clean(claims.session_id, 220));
  return readOriginalCheckoutFinalPayment(env, claims, paymentRef);
}

async function readNamedPayment(env, verified, paymentRef) {
  const payment = await findPayment(env, paymentRef);
  if (!payment?.id || payment.id !== verified?.id) {
    throw Object.assign(new Error("canonical_payment_not_found"), { status: 409 });
  }
  return payment;
}

export async function findProofsForUpload(env, paymentRef) {
  if (!airtableReady(env)) throw Object.assign(new Error("payment_proof_lookup_unavailable"), { status: 503 });
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(airtableTable(env, "proofs"))}`);
  url.searchParams.set("filterByFormula", `{payment_ref}='${formulaValue(paymentRef)}'`);
  url.searchParams.set("pageSize", "20");
  const data = await airtableFetch(env, url.toString(), { method: "GET", redirect: "manual" });
  if (data.offset || !Array.isArray(data.records)) throw Object.assign(new Error("payment_proof_candidates_incomplete"), { status: 503 });
  return data.records;
}

// Used by enrichUnifiedConfirmVerify; without it that step failed silently and the page got no amount or status.
async function findProof(env, paymentRef) {
  return findFirstByFields(env, airtableTable(env, "proofs"), ["payment_ref"], paymentRef);
}

async function findSession(env, sessionId) {
  if (!clean(sessionId)) return null;
  return findFirstByFields(env, airtableTable(env, "sessions"), ["session_id", "Session ID"], sessionId);
}

function linkedRecordIds(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean(typeof item === "string" ? item : item?.id, 80)).filter(Boolean);
}

export function canonicalProofLinks(payment, session) {
  const paymentFields = payment?.fields || {};
  const sessionFields = session?.fields || {};
  const clients = [
    ...linkedRecordIds(paymentFields.Client || paymentFields.client),
    ...linkedRecordIds(sessionFields.Client || sessionFields.client),
  ];
  return {
    payment: payment?.id ? [payment.id] : [],
    session: session?.id ? [session.id] : [],
    client: [...new Set(clients)],
  };
}

async function createProof(env, fields) {
  if (!airtableReady(env)) throw new Error("airtable_not_ready");
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(airtableTable(env, "proofs"))}`;
  const data = await airtableFetch(env, url, {
    method: "POST",
    body: JSON.stringify({ records: [{ fields }], typecast: true }),
  });
  return data?.records?.[0] || null;
}

function paymentFields(record) {
  return record?.fields || {};
}

function firstValue(fields, keys) {
  for (const key of keys) {
    if (fields[key] !== undefined && fields[key] !== null && fields[key] !== "") return fields[key];
  }
  return null;
}

export function paymentSnapshot(record, form = null) {
  const fields = paymentFields(record);
  const persistedNotes = firstValue(fields, ["Notes", "notes", "fldjsZIKoJPawlb2u"]) || "";
  const persistedSession = firstValue(fields, ["session_id", "Session ID", "fld2wdhBvc8xrV6y5"]);
  const noteStage = String(persistedNotes).match(/(?:^|[;\n])\s*payment_stage=([a-z_]+)/i)?.[1];
  const rawStage = firstValue(fields, ["payment_stage", "payment_type", "stage"]) || noteStage || form?.get("payment_stage") || form?.get("payment_type") || "";
  const canonicalShop = code(rawStage) === "shop"
    ? resolvePersistedShopBrand({ session_id: persistedSession || "", Notes: persistedNotes })
    : null;
  return {
    amount_thb: positive(firstValue(fields, ["amount_thb", "amount", "Amount", "Amount THB"])) || positive(form?.get("amount_thb")),
    session_id: clean(persistedSession || form?.get("session_id"), 220),
    canonical_shop_brand: canonicalShop?.key || null,
    persisted_package_code: code(firstValue(fields, ["package_code", "package", "Package Code"])),
    receipt_purpose: receiptPurpose(code(firstValue(fields, ["payment_stage", "payment_type", "stage"]) || noteStage), persistedSession, persistedNotes),
    persisted_payment_stage: code(firstValue(fields, ["payment_stage", "payment_type", "stage"]) || noteStage),
    persisted_tip_recipient: code(firstValue(fields, ["tip_recipient", "Tip Recipient"]) ||
      String(persistedNotes).match(/(?:^|[;\n])\s*tip_recipient=(models|mmd_per)(?=\s*(?:[;\n]|$))/i)?.[1]),
    persisted_amount_thb: positive(firstValue(fields, ["amount_thb", "amount", "Amount", "Amount THB"])),
    customer_name: clean(firstValue(fields, ["client_name", "Client Name", "customer_name", "Customer Name"]), 180),
    line_display_name: clean(firstValue(fields, ["line_display_name", "LINE Display Name"]), 180) || webMembershipClaimedName(persistedSession, persistedNotes),
    member_email: clean(firstValue(fields, ["member_email", "email", "Contact Email"]) || form?.get("member_email"), 320).toLowerCase(),
    package_code: code(firstValue(fields, ["package_code", "package", "Package Code"]) || form?.get("package_code")),
    payment_stage: code(rawStage) || "deposit",
    payment_stage_explicit: Boolean(clean(rawStage)),
    payment_status: code(firstValue(fields, ["Payment Status", "payment_status", "status"])),
    verification_status: code(firstValue(fields, ["Verification Status", "verification_status"])),
    payer_name: clean(form?.get("payer_name") || form?.get("client_name"), 180),
  };
}

function proofSnapshot(record) {
  const fields = record?.fields || {};
  return {
    proof_id: clean(fields.proof_id, 160),
    status: code(fields.status || fields.verification_status || fields.payment_status || "submitted") || "submitted",
  };
}

function fileFromForm(form) {
  const value = form.get("file") || form.get("slip") || form.get("proof") || form.get("receipt") || form.get("receipt_photo") || null;
  return value && typeof value === "object" && typeof value.arrayBuffer === "function" ? value : null;
}

function extensionFor(file) {
  const name = clean(file?.name, 180);
  const match = name.match(/\.([a-z0-9]{1,10})$/i);
  if (match) return match[1].toLowerCase();
  const type = clean(file?.type, 120).toLowerCase();
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "application/pdf") return "pdf";
  return "bin";
}

function paymentProofLane(snapshot = {}) {
  return code(snapshot.payment_stage) === "shop" ? "mmd_shop" : "mmd";
}

export function paymentProofStoragePrefix(snapshot = {}) {
  return paymentProofLane(snapshot) === "mmd_shop" ? "mmd-shop-payment-proofs" : "web-payment-proofs";
}

async function storeEvidence(env, file, proofId, paymentRef, snapshot = {}) {
  if (!file) return { stored: false, reason: "file_missing" };
  if (Number(file.size || 0) > MAX_FILE_BYTES) {
    const error = new Error("slip_file_too_large");
    error.status = 413;
    throw error;
  }
  const bytes = await file.arrayBuffer();
  const sha256 = bytesToHex(await crypto.subtle.digest("SHA-256", bytes));
  const date = new Date();
  const lane = paymentProofLane(snapshot);
  const prefix = paymentProofStoragePrefix(snapshot);
  const key = `${prefix}/${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${proofId}/original.${extensionFor(file)}`;
  const bucket = env.PAYMENT_SLIP_EVIDENCE;
  if (!bucket || typeof bucket.put !== "function") return { stored: false, reason: "r2_not_bound", key, sha256 };
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: clean(file.type, 120) || "application/octet-stream" },
    customMetadata: { proof_id: proofId, payment_ref: paymentRef, payment_lane: lane, sha256 },
  });
  return { stored: true, provider: "cloudflare_r2", key, sha256 };
}

function threadId(value, fallback) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : fallback;
}

async function notifyTelegramSlipFailure(env, { paymentRef = "", sessionId = "", sourcePage = "", reason = "", status = 0 } = {}) {
  const service = env.TELEGRAM_WORKER;
  const token = clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM, 5000);
  const chatId = clean(env.TELEGRAM_CHAT_ID || "-1003546439681", 120);
  if (!service || typeof service.fetch !== "function" || !token) return { ok: false, skipped: true };
  const response = await service.fetch(new Request("https://telegram-worker/telegram/internal/send", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      flow: "alert",
      chat_id: chatId,
      message_thread_id: threadId(env.TG_THREAD_ALERTS, 9),
      text: [
        "🚨 <b>ลูกค้าส่งสลิปผ่านหน้าชำระเงินไม่สำเร็จ</b>",
        "สถานะ: ต้องตรวจว่ามีหลักฐานค้างในหลังบ้านหรือไม่",
        "ขั้นต่อไป: ค้นหารหัสการชำระในคิวชำระเงินก่อนขอให้ลูกค้าส่งซ้ำ",
        paymentRef ? `รหัสการชำระ: <code>${tgHtml(paymentRef)}</code>` : "",
        sessionId ? `รหัสเซสชัน: <code>${tgHtml(sessionId)}</code>` : "",
        sourcePage ? `หน้าที่ส่งสลิป: <code>${tgHtml(sourcePage)}</code>` : "",
        status ? `HTTP: <b>${Number(status)}</b>` : "",
        reason ? `สาเหตุ: <code>${tgHtml(reason)}</code>` : "",
      ].filter(Boolean).join("\n"),
    }),
    signal: AbortSignal.timeout(10000),
  })).catch(() => null);
  return { ok: response?.ok === true };
}

export function paymentProofTelegramRoute(env = {}, snapshot = {}, sourcePage = "") {
  if (paymentProofLane(snapshot) === "mmd_shop") {
    const brand = SHOP_BRANDS[snapshot.canonical_shop_brand] || SHOP_BRANDS["mmd-shop"];
    return {
      topic: "mmd_shop",
      reason: brand.key === "shop" ? "himai_shop_payment" : "mmd_shop_payment",
      shop: brand.key,
      shop_name: brand.publicName,
      shop_title: brand.title,
      should_alert: false,
      inference: null,
      ...shopPaymentThreads(env, brand),
    };
  }
  const route = classifyPaymentOpsRoute({
    payment_stage: snapshot.payment_stage_explicit === false ? "" : snapshot.payment_stage,
    amount_thb: snapshot.amount_thb,
    package_code: snapshot.package_code,
    source_page: sourcePage,
  });
  return {
    ...route,
    thread_id: route.topic === "membership"
      ? threadId(env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP, 20)
      : threadId(env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM, 22),
    alerts_thread_id: threadId(env.TG_THREAD_ALERTS, 9),
  };
}

async function notifyTelegramFile(env, file, { proofId, paymentRef, snapshot, sourcePage, jobContext = {}, precheck = {} }) {
  const service = env.TELEGRAM_WORKER;
  const token = clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM, 5000);
  const chatId = clean(env.TELEGRAM_CHAT_ID || "-1003546439681", 120);
  if (!service || typeof service.fetch !== "function") return { ok: false, skipped: true, error_description: "telegram_service_binding_missing" };
  if (!token || !file) return { ok: false, skipped: true, error_description: !token ? "telegram_service_auth_missing" : "telegram_file_missing" };

  const route = paymentProofTelegramRoute(env, snapshot, sourcePage);
  const inferenceLabel = membershipInferenceLabel(route.inference);
  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("message_thread_id", String(route.thread_id));
  form.append("parse_mode", "HTML");
  form.append("caption", webProofTelegramCaption({ proofId, snapshot, jobContext, precheck, route, inferenceLabel }));
  form.append("document", file, proofDocumentDisplayName(proofId, file.name));

  const response = await service.fetch(new Request("https://telegram-worker/telegram/internal/payments/proof-document", {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: form,
    signal: AbortSignal.timeout(15000),
  }));
  const responseData = await response.clone().json().catch(() => ({}));

  let alertSent = false;
  if (route.should_alert === true) {
    const alert = await service.fetch(new Request("https://telegram-worker/telegram/internal/send", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        flow: "alert",
        chat_id: chatId,
        message_thread_id: route.alerts_thread_id,
        text: [
          "🚨 ข้อมูลประเภทการชำระเงินขัดกัน",
          "สถานะ: ยังไม่ยืนยันเงินเข้า",
          "ขั้นต่อไป: เปิดคิวชำระเงินแล้วตรวจว่าเป็นค่างานหรือค่าสมาชิก งดเปิดสิทธิ์สมาชิกจนกว่าจะยืนยัน",
          `รหัสหลักฐาน: ${tgHtml(proofId)}`,
          `รหัสการชำระ: ${tgHtml(paymentRef)}`,
          `สาเหตุ: ${tgHtml(route.reason)}`,
        ].join("\n"),
      }),
    })).catch(() => null);
    alertSent = alert?.ok === true;
  }

  return {
    ok: response.ok && responseData?.ok === true,
    status: response.status,
    topic: route.topic,
    chat_id: response.ok && responseData?.ok === true ? chatId : null,
    thread_id: route.thread_id,
    message_id: Number(responseData?.message_id || 0) || null,
    error_code: Number(responseData?.error_code || 0) || null,
    error_description: clean(responseData?.error || responseData?.description, 300) || null,
    alert_sent: alertSent,
  };
}

export function telegramDeliveryAuditNote(telegram = {}) {
  return [
    `telegram_delivered=${telegram?.ok === true ? "true" : "false"}`,
    telegram?.chat_id ? `telegram_chat_id=${telegram.chat_id}` : "",
    telegram?.thread_id ? `telegram_thread_id=${telegram.thread_id}` : "",
    telegram?.message_id ? `telegram_message_id=${telegram.message_id}` : "",
    telegram?.status ? `telegram_http_status=${telegram.status}` : "",
    telegram?.error_code ? `telegram_error_code=${telegram.error_code}` : "",
    telegram?.error_description ? `telegram_error=${clean(telegram.error_description, 180)}` : "",
  ].filter(Boolean).join("; ");
}

async function deliverWebProofNotification(env, record, checkpoint) {
  const payload = record.payload;
  let telegram = record.state?.telegram;
  if (!telegram?.ok) {
    const object = await env.PAYMENT_SLIP_EVIDENCE?.get(payload.storageKey);
    if (!object) return { ok: false, error: "payment_evidence_file_unavailable" };
    const file = new File([await object.arrayBuffer()], payload.filename, {
      type: object.httpMetadata?.contentType || "application/octet-stream",
    });
    telegram = await notifyTelegramFile(env, file, payload);
    if (telegram.ok) {
      await checkpoint({ telegram });
      record.state = { telegram };
    }
  }
  const audit = await patchProofAuditNote(env, payload.proofRecordId, payload.note, telegram);
  return { ok: telegram.ok === true && audit.ok === true, result: { ...telegram, audit_persisted: audit.ok === true }, error: telegram.error_description || audit.error };
}

// The duplicate/identity precheck reads Airtable. It must never hold back the slip
// notice: if the customer's request is cancelled while it runs, the notice would be
// neither delivered nor queued. Past the deadline the notice goes out with an
// "unavailable" precheck (money truth is unchanged; Official Verify is still required).
export const PROOF_PRECHECK_DEADLINE_MS = 2500;
export async function withinDeadline(work, ms, fallback) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve(work).catch(() => fallback()),
      new Promise((resolve) => { timer = setTimeout(() => resolve(fallback()), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchWebProofNotification(env, proof, { snapshot, sourcePage, jobContext, precheck } = {}) {
  const note = clean(proof.fields?.note, 6000);
  const storageKey = /(?:^|;\s*)r2_key=([^;]+)/.exec(note)?.[1] || "";
  if (!storageKey) return { delivered: false, queued: false, status: "manual_review", result: null };
  const proofId = clean(proof.fields?.proof_id, 160);
  const ext = storageKey.split(".").pop();
  return dispatchPaymentNotification({
    bucket: env.PAYMENT_SLIP_EVIDENCE,
    lane: "web-proof",
    eventKey: proofId,
    payload: {
      proofId, proofRecordId: proof.id, paymentRef: proof.fields.payment_ref,
      storageKey, filename: `${proofId}.${ext}`, note, snapshot, sourcePage, jobContext, precheck,
    },
    deliver: (record, checkpoint) => deliverWebProofNotification(env, record, checkpoint),
  });
}

export async function drainWebProofNotifications(env, options = {}) {
  const original = await drainPaymentNotifications({
    ...options, bucket: env.PAYMENT_SLIP_EVIDENCE, lane: "web-proof",
    deliver: (record, checkpoint) => deliverWebProofNotification(env, record, checkpoint),
  });
  const duplicates = await drainPaymentNotifications({
    ...options, bucket: env.PAYMENT_SLIP_EVIDENCE, lane: "web-proof-duplicate",
    deliver: record => deliverWebDuplicateNotice(env, record.payload),
  });
  return { ...original, duplicate_notifications: duplicates };
}

async function deliverWebDuplicateNotice(env, payload) {
  const token = clean(env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM, 5000);
  if (!token || !env.TELEGRAM_WORKER?.fetch) return { ok: false, error: "telegram_service_unavailable" };
  const response = await env.TELEGRAM_WORKER.fetch(new Request("https://telegram-worker/telegram/internal/send", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
  }));
  const data = await response.json().catch(() => null);
  return { ok: response.ok && data?.ok === true, error: response.ok && data?.ok === true ? "" : "duplicate_notification_failed" };
}

async function dispatchWebDuplicateNotice(env, proof, file) {
  if (!file || file.size > MAX_FILE_BYTES) return null;
  const hash = bytesToHex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  const probe = { fields: { ...proof.fields, proof_id: `incoming_${hash.slice(0, 24)}`, note: `schema=mmd_web_payment_proof_v1; evidence_sha256=${hash}` } };
  const precheck = await inspectPaymentProof(env, probe);
  const route = paymentProofTelegramRoute(env, {}, "");
  const reviewUrl = paymentProofReviewUrl(proof.fields.proof_id);
  const text = [precheck.status === "duplicate" ? "⚠️ รับหลักฐานซ้ำจากหน้า Payment · อย่านับยอดรับซ้ำ" : "⚠️ Payment นี้มีหลักฐานเดิมอยู่แล้ว · ยังไม่ยืนยันว่าภาพใหม่เป็นธุรกรรมซ้ำ",
    `เปิดตรวจและยืนยันเงินเข้า: ${reviewUrl}`, "ตรวจภาพ/เลขธุรกรรมและเงินเข้าจริงก่อนยืนยัน · ยังไม่มีการยืนยันเงินอัตโนมัติ"].join("\n");
  return dispatchPaymentNotification({ bucket: env.PAYMENT_SLIP_EVIDENCE, lane: "web-proof-duplicate",
    eventKey: `${proof.fields.proof_id}:${hash}`, payload: { flow: "payment_proof", chat_id: clean(env.TELEGRAM_CHAT_ID || "-1003546439681", 120), message_thread_id: route.thread_id, text },
    deliver: record => deliverWebDuplicateNotice(env, record.payload),
  });
}

async function patchProofAuditNote(env, recordId, currentNote, telegram) {
  if (!recordId || !airtableReady(env)) return { ok: false, skipped: true };
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(airtableTable(env, "proofs"))}/${encodeURIComponent(recordId)}`;
  const audit = telegramDeliveryAuditNote(telegram);
  const note = [clean(currentNote, 5000), audit].filter(Boolean).join("; ");
  try {
    await airtableFetch(env, url, {
      method: "PATCH",
      body: JSON.stringify({ fields: { note } }),
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: clean(error?.message || error, 180) };
  }
}

function tgHtml(value, max = 180) {
  return clean(value, max).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function canonicalWebJobContext(session = null, snapshot = {}) {
  const fields = paymentFields(session);
  const context = {
    session_id: clean(firstValue(fields, ["session_id", "Session ID", "fldLTq2kZbyRv22IA"]) || snapshot.session_id, 180) || null,
    job_id: clean(firstValue(fields, ["job_id", "Job ID"]), 180) || null,
    client_name: clean(firstValue(fields, ["client_name", "Client Name", "fldMvnQ0BzDfHUYjT"]), 180) || clean(snapshot.payer_name, 180) || null,
    verified_customer_name: clean(firstValue(fields, ["client_name", "Client Name", "fldMvnQ0BzDfHUYjT"]), 180) || null,
    line_display_name: clean(firstValue(fields, ["line_display_name", "LINE Display Name"]), 180) || null,
    model_name: clean(firstValue(fields, ["model_name", "Assigned Model", "Model", "flddVz6eoWRHrzIQr"]), 180) || null,
    job_type: clean(firstValue(fields, ["job_type", "Session Type"]), 180) || null,
    job_date: clean(firstValue(fields, ["job_date", "Session Date", "fldpnqoIsUMfN7y3c"]), 180) || null,
    start_time: clean(firstValue(fields, ["start_time", "Start Time", "fldBeG0FkWwa8kgnp"]), 180) || null,
    end_time: clean(firstValue(fields, ["end_time", "End Time", "fldiDSz0wW9Ct9I3P"]), 180) || null,
    location_name: clean(firstValue(fields, ["location_name", "Location", "Location (สถานที่)", "fldIiRpaxoafjTkFt"]), 180) || null,
    total_amount_thb: positive(firstValue(fields, ["amount_thb", "Total Amount", "total_amount_thb", "final_price_thb", "fldhwC79ndbnEXSZz"])),
    deposit_due_thb: positive(firstValue(fields, ["deposit_due_thb"])) || (snapshot.payment_stage === "deposit" ? positive(snapshot.amount_thb) : null),
  };
  const exact = Boolean(context.job_id || context.session_id);
  return {
    status: exact ? "exact" : "unresolved",
    reason: exact ? "signed_payment_session" : "canonical_session_context_missing",
    ...context,
  };
}

export function canonicalProofRecordFields({ proofId, note, snapshot = {}, paymentRef, links = {} } = {}) {
  return compact({
    proof_id: proofId,
    channel: "web_pay",
    note,
    status: "pending",
    payer_name: snapshot.payer_name,
    amount_thb: snapshot.amount_thb,
    payment_ref: paymentRef,
    payment: links.payment,
    session: links.session,
    Client: links.client,
  });
}

async function webPaymentOpsIdentity(env, snapshot, session, links) {
  const context = canonicalWebJobContext(session, snapshot);
  const details = paymentProductOpsDetails(snapshot, context);
  if (!details || links.client.length !== 1 || !airtableReady(env)) return context;
  if (details.customer_name && details.line_display_name) return context;

  const table = clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || "tblVv58TCbwh5j1fS");
  const url = `${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table)}/${encodeURIComponent(links.client[0])}`;
  const client = await airtableFetch(env, url, { signal: AbortSignal.timeout(3000) }).catch(() => null);
  if (client?.id !== links.client[0]) return context;
  const fields = paymentFields(client);
  return {
    ...context,
    verified_customer_name: details.customer_name || clean(firstValue(fields, ["Client Name", "client_name"]), 180) || null,
    line_display_name: details.line_display_name || clean(firstValue(fields, ["line_display_name", "LINE Display Name"]), 180) || null,
  };
}

async function buildProofFields(env, form, payment, paymentRef, file, session = null, imageIdentity = "") {
  const snapshot = paymentSnapshot(payment, form);
  const links = canonicalProofLinks(payment, session);
  if (!snapshot.amount_thb) {
    const error = new Error("canonical_payment_amount_missing");
    error.status = 409;
    throw error;
  }
  const proofId = `webproof_${(await sha256Hex(imageIdentity ? `${paymentRef}:${imageIdentity}` : paymentRef)).slice(0, 24)}`;
  const lane = paymentProofLane(snapshot);
  const storage = await storeEvidence(env, file, proofId, paymentRef, snapshot);
  const jobContext = await webPaymentOpsIdentity(env, snapshot, session, links);
  const productDetails = paymentProductOpsDetails(snapshot, jobContext);
  const note = [
    lane === "mmd_shop" ? "schema=mmd_shop_payment_proof_v1" : "schema=mmd_web_payment_proof_v1",
    `payment_lane=${lane}`,
    "evidence_only=true",
    "official_verification_required=true",
    productDetails ? `payment_product_details=${encodeURIComponent(JSON.stringify(productDetails))}` : "",
    customerSelectedMethod(form) ? `customer_selected_method=${customerSelectedMethod(form)}` : "",
    storage.key ? `r2_key=${storage.key}` : "",
    storage.sha256 ? `evidence_sha256=${storage.sha256}` : "",
  ].filter(Boolean).join("; ");
  return {
    proofId,
    storage,
    snapshot,
    jobContext,
    fields: canonicalProofRecordFields({
      proofId,
      note,
      snapshot,
      paymentRef,
      links,
    }),
  };
}

export async function handleUnifiedSlipEvidence(request, env, downstream) {
  const response = await handleSlipEvidenceIntake(request, env, downstream);
  // Duplicate/lock/error responses originate here, so they need the same
  // origin policy as the downstream upload response for www -> sigil requests.
  const origin = request.headers.get("origin");
  const allowed = String(env.ALLOWED_ORIGINS || "").replace(/^["']|["']$/g, "").split(",").map((value) => value.trim());
  const headers = new Headers(response.headers);
  if (origin && allowed.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.append("vary", "Origin");
  }
  return new Response(response.body, { status: response.status, headers });
}

async function handleSlipEvidenceIntake(request, env, downstream) {
  let form;
  try {
    form = await request.clone().formData();
  } catch {
    return downstream(request);
  }
  const paymentRef = clean(form.get("payment_ref") || form.get("transaction_ref"), 220);
  if (!paymentRef) return downstream(request);
  const source = code(form.get("source_page") || "");
  let authenticatedWeb = false;
  let authenticatedSession = "";
  let finalCheckoutClaims = null;
  let fullCheckoutClaims = null;
  let originalDepositCheckout = false;
  const failAfterAuth = async (error, status) => {
    if (authenticatedWeb) {
      await notifyTelegramSlipFailure(env, {
        paymentRef,
        sessionId: authenticatedSession || clean(form.get("session_id"), 220),
        sourcePage: source,
        reason: clean(error, 300),
        status,
      }).catch(() => null);
    }
    return json({ ok: false, error, authority: "payments-worker", ...(paymentRef ? { payment_ref: paymentRef } : {}) }, status);
  };

  try {
    if (CANONICAL_WEB_SOURCES.has(source)) {
      const token = clean(form.get("t") || form.get("token"), 12000);
      if (!token) return json({ ok: false, error: "confirmation_token_required", authority: "payments-worker" }, 401);
      let claims;
      try {
        claims = await verifyConfirmToken(env, token, { expectedRole: "customer" });
      } catch (error) {
        return json({
          ok: false,
          error: clean(error?.message || "invalid_confirmation_token", 180),
          authority: "payments-worker",
        }, 401);
      }
      authenticatedWeb = true;
      const claimRef = clean(claims?.payment_ref, 220);
      const claimSession = clean(claims?.session_id, 220);
      authenticatedSession = claimSession;
      const claimStage = code(claims?.payment_type);
      const formSession = clean(form.get("session_id"), 220);
      const formStage = code(form.get("payment_stage") || form.get("payment_type"));
      const finalCheckout = claimRef !== paymentRef && claimStage === "deposit" && formStage === "final"
        && formSession === claimSession && Boolean(claimSession)
        && paymentRef === await stablePaymentRef(claimSession, "final");
      const fullCheckout = claimRef === paymentRef && claimStage === "deposit" && formStage === "full"
        && formSession === claimSession && Boolean(claimSession);
      if (claimRef !== paymentRef && !finalCheckout) {
        return await failAfterAuth("confirmation_payment_ref_mismatch", 409);
      }
      if (formSession && claimSession && formSession !== claimSession) {
        return await failAfterAuth("confirmation_session_mismatch", 409);
      }
      if (formStage && claimStage && formStage !== claimStage && !finalCheckout && !fullCheckout) {
        return await failAfterAuth("confirmation_payment_stage_mismatch", 409);
      }
      if (finalCheckout) finalCheckoutClaims = claims;
      if (fullCheckout) fullCheckoutClaims = claims;
      originalDepositCheckout = claimStage === "deposit" && claimRef === paymentRef && !fullCheckout;
    }

    return await withPaymentEvidenceLock(env.PAYMENT_SLIP_EVIDENCE, paymentRef, async () => {
      // The two authority reads below return Airtable field ids. The proof needs the row's
      // named fields (amount, stage, Client), so the same row is read again by name.
      const currentFinalPayment = finalCheckoutClaims
        ? await readNamedPayment(env, await readOrOpenFinalPayment(env, finalCheckoutClaims, paymentRef, fileFromForm(form)), paymentRef) : null;
      let currentFullPayment = null;
      if (fullCheckoutClaims) {
        let full;
        try {
          full = await readOriginalCheckoutFullPayment(env, fullCheckoutClaims, paymentRef);
        } catch {
          return await failAfterAuth("confirmation_payment_stage_mismatch", 409);
        }
        currentFullPayment = await readNamedPayment(env, full, paymentRef);
      }
      const initialPayment = originalDepositCheckout ? await findPayment(env, paymentRef) : null;
      if (paymentSnapshot(initialPayment).persisted_payment_stage === "full") {
        return await failAfterAuth("confirmation_payment_stage_mismatch", 409);
      }
      const currentCheckoutPayment = currentFinalPayment || currentFullPayment || initialPayment;
      const file = fileFromForm(form);
      if (file && file.size > MAX_FILE_BYTES) return failAfterAuth("slip_file_too_large", 413);
      const imageHash = file ? bytesToHex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())) : "";
      const priorProofs = airtableReady(env) ? await findProofsForUpload(env, paymentRef) : [];
      const existing = imageHash ? priorProofs.find(proof => paymentProofIdentity(proof).hash === imageHash) : priorProofs[0];
      if (existing) {
        const proof = proofSnapshot(existing);
        const liffProofSync = await syncLiffProofProjection(env, existing);
        await dispatchWebDuplicateNotice(env, existing, fileFromForm(form)).catch(() => null);
        let notification = null;
        if (existing.fields?.channel === "web_pay" && !/telegram_delivered=true/.test(existing.fields?.note || "")) {
          const payment = currentCheckoutPayment || await findPayment(env, paymentRef);
          if (payment) {
            const snapshot = paymentSnapshot(payment);
            const session = await findSession(env, snapshot.session_id);
            notification = await dispatchWebProofNotification(env, existing, {
              snapshot, sourcePage: source, jobContext: await webPaymentOpsIdentity(env, snapshot, session, canonicalProofLinks(payment, session)),
            }).catch(() => ({ status: "manual_review", queued: false }));
          }
        }
        return json({
          ok: true,
          evidence_only: true,
          official_verification_required: true,
          duplicate: true,
          idempotent: true,
          already_submitted: true,
          evidence_submitted: true,
          payment_ref: paymentRef,
          proof_id: proof.proof_id || null,
          liff_proof_sync: liffProofSync,
          verification_status: proof.status === "verified" ? "verified" : "pending_verification",
          payment_status: proof.status === "verified" ? "paid" : "pending",
          telegram_retry_queued: notification?.queued === true,
          telegram_delivery_status: notification?.status || null,
          message: "Payment proof already received. Do not submit it again.",
        });
      }

      const payment = currentCheckoutPayment || await findPayment(env, paymentRef);
      if (!payment && CANONICAL_WEB_SOURCES.has(source)) {
        return await failAfterAuth("canonical_payment_not_found", 409);
      }

      if (CANONICAL_WEB_SOURCES.has(source) && !file) {
        return await failAfterAuth("payment_proof_file_required", 400);
      }

      let proofBundle = null;
      if (payment) {
        const snapshot = paymentSnapshot(payment, form);
        const session = await findSession(env, snapshot.session_id);
        proofBundle = await buildProofFields(env, form, payment, paymentRef, file, session, priorProofs.length ? imageHash : "");
      }

      const downstreamHeaders = new Headers(request.headers);
      downstreamHeaders.set("x-mmd-unified-slip-evidence", "1");
      const downstreamRequest = new Request(request, { headers: downstreamHeaders });
      const downstreamResponse = authenticatedWeb
        ? await withCanonicalProofRequest(downstreamRequest, downstream)
        : await downstream(downstreamRequest);
      if (!downstreamResponse.ok) {
        await notifyTelegramSlipFailure(env, {
          paymentRef, sessionId: authenticatedSession || proofBundle?.snapshot?.session_id || "",
          sourcePage: source, reason: "downstream_proof_upload_failed", status: downstreamResponse.status,
        }).catch(() => null);
        return downstreamResponse;
      }
      const downstreamData = await downstreamResponse.clone().json().catch(() => null);
      if (!downstreamData || downstreamData.ok !== true) {
        await notifyTelegramSlipFailure(env, {
          paymentRef, sessionId: authenticatedSession || proofBundle?.snapshot?.session_id || "",
          sourcePage: source, reason: "downstream_proof_response_invalid", status: downstreamResponse.status,
        }).catch(() => null);
        return downstreamResponse;
      }

      if (!proofBundle) return downstreamResponse;
      const created = await createProof(env, proofBundle.fields);
      const liffProofSync = proofBundle.snapshot.payment_stage === "membership"
        ? await syncLiffProofProjection(env, { ...created, fields: proofBundle.fields })
        : { status: "not_applicable" };
      const precheck = await withinDeadline(
        inspectPaymentProof(env, { ...created, fields: proofBundle.fields }),
        PROOF_PRECHECK_DEADLINE_MS,
        () => unavailableProofPrecheck(proofBundle.proofId),
      );
      const delivery = await dispatchWebProofNotification(env, { ...created, fields: proofBundle.fields }, {
        snapshot: proofBundle.snapshot,
        sourcePage: source,
        jobContext: proofBundle.jobContext,
        precheck,
      }).catch(() => ({ delivered: false, queued: false, status: "manual_review" }));
      const telegram = delivery.result || {};
      if (authenticatedWeb && delivery.delivered !== true) {
        await notifyTelegramSlipFailure(env, {
          paymentRef,
          sessionId: authenticatedSession || proofBundle?.snapshot?.session_id || "",
          sourcePage: source,
          reason: delivery.queued === true ? "telegram_proof_delivery_failed_retry_queued" : "telegram_proof_delivery_failed_manual_review",
          status: Number(telegram.status || 0),
        }).catch(() => null);
      }

      return rebuildJson(downstreamResponse, {
        ...downstreamData,
        proof_id: proofBundle.proofId,
        proof_record_id: created?.id || null,
        liff_proof_sync: liffProofSync,
        evidence_submitted: true,
        already_submitted: false,
        duplicate: false,
        verification_status: "pending_verification",
        payment_status: "pending",
        storage: proofBundle.storage.stored ? proofBundle.storage.provider : downstreamData.storage,
        telegram_file_received: telegram.ok === true,
        telegram_topic: telegram.topic || null,
        telegram_thread_id: telegram.thread_id || null,
        telegram_message_id: telegram.message_id || null,
        telegram_alert_sent: telegram.alert_sent === true,
        telegram_audit_persisted: telegram.audit_persisted === true,
        telegram_retry_queued: delivery.queued === true,
        telegram_delivery_status: delivery.status,
        unified_payment_flow: "v1",
        message: "Payment proof received. MMD is reviewing it; no need to submit again.",
      });
    });
  } catch (error) {
    const status = Number(error?.status || 500);
    const reason = clean(error?.message || error || "payment_proof_intake_failed", 300);
    if (authenticatedWeb) {
      await notifyTelegramSlipFailure(env, {
        paymentRef, sessionId: authenticatedSession || clean(form.get("session_id"), 220),
        sourcePage: source, reason, status,
      }).catch(() => null);
    }
    return json({ ok: false, error: reason, authority: "payments-worker" }, status);
  }
}

function unifiedStatus(payment, proof) {
  const paymentState = code(firstValue(paymentFields(payment), ["Payment Status", "payment_status", "status"]));
  const verificationState = code(firstValue(paymentFields(payment), ["Verification Status", "verification_status"]));
  if (PAID_STATES.has(paymentState) || PAID_STATES.has(verificationState)) return "paid";
  if (proof) {
    const proofState = proofSnapshot(proof).status;
    if (proofState === "verified" || proofState === "approved") return "paid";
    if (PROOF_STATES.has(proofState)) return "pending_verification";
  }
  return "awaiting_payment";
}

export async function enrichUnifiedConfirmVerify(request, env, downstream) {
  let response;
  try {
    response = await downstream(request);
  } catch (error) {
    const reason = code(error?.message || error);
    if (["invalid_confirmation_token", "invalid_confirmation_token_signature", "confirmation_token_not_active"].includes(reason)) {
      return json({ ok: false, error: reason }, 401);
    }
    throw error;
  }
  if (!response.ok) return response;
  const data = await response.clone().json().catch(() => null);
  const claims = data?.claims;
  const paymentRef = clean(claims?.payment_ref, 220);
  if (!data?.ok || !paymentRef || !airtableReady(env)) return response;

  try {
    const [payment, proof] = await Promise.all([findPayment(env, paymentRef), findProof(env, paymentRef)]);
    if (!payment) return response;
    const snapshot = paymentSnapshot(payment);
    const status = unifiedStatus(payment, proof);
    const prices = snapshot.payment_stage === "membership" ? await paymentPrices(env) : [];
    const notes = firstValue(paymentFields(payment), ["Notes", "notes", "fldjsZIKoJPawlb2u"]);
    if (status !== "paid"
      && snapshot.session_id === clean(claims.session_id, 220)
      && isPrivateLiffSignupPayment({
        sessionId: snapshot.session_id, stage: snapshot.payment_stage, packageCode: snapshot.package_code, notes,
      })
      && hasLegacyLiffSignupRenewalAmount(snapshot.package_code, snapshot.amount_thb)) {
      // Keep the immutable reference and any proof available to reconciliation;
      // do not display transfer instructions for the superseded amount.
      const headers = new Headers(response.headers);
      headers.delete("content-length");
      return json({ ok: false, error: "liff_signup_legacy_amount_requires_review", authority: "payments-worker" }, 409, Object.fromEntries(headers));
    }
    // The public checkout page shows this message and nothing to pay. A bill that already has a slip stays open.
    if (!proof && status !== "paid" && snapshot.payment_stage === "membership" && !ownerRenewalApprovalId(snapshot.session_id) && snapshot.session_id === clean(claims.session_id, 220)
      && ["signup", "renewal"].some(audience => priceHasEnded(prices, audience, snapshot.package_code, snapshot.amount_thb))) {
      const headers = new Headers(response.headers);
      headers.delete("content-length");
      return json({ ok: false, error: "membership_price_ended", message: "ราคาของบิลนี้หมดเขตแล้ว กรุณากลับไปเปิดบิลใหม่เพื่อรับราคาปัจจุบันครับ หากโอนแล้วไม่ต้องโอนซ้ำ ให้ส่งสลิปทาง LINE ครับ",
        authority: "payments-worker" }, 409, Object.fromEntries(headers));
    }
    const verificationStatus = status === "paid" ? "verified" : status;
    return rebuildJson(response, {
      ...data,
      status,
      payment_status: status === "paid" ? "paid" : "pending",
      verification_status: verificationStatus,
      evidence_submitted: Boolean(proof),
      claims: {
        ...claims,
        status,
        payment_status: status === "paid" ? "paid" : "pending",
        verification_status: verificationStatus,
        amount_thb: snapshot.amount_thb || undefined,
        total_amount: snapshot.amount_thb || undefined,
        package_code: snapshot.package_code || undefined,
      },
      unified_payment_flow: "v1",
    });
  } catch {
    return response;
  }
}
