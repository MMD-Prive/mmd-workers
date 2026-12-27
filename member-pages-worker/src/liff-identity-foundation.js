import { resumeStatusRecovery } from "./member-email-recovery.js";
import { signupPaymentLeaseIsClear } from "./liff-signup-payment-lease.js";
import { hasNoPriorSignupIdentity } from "./member-app-api-runtime.js";
import { serializeMemberWorlds } from "../../shared/member-worlds.mjs";
import { getLiffGatewayStore, LiffGatewayStorageError } from "./liff-gateway-airtable.js";
import { CareBackStoreError, getCareBackStore } from "./care-back-claim-store.js";
import { assertBirthdayWishOwnership, BirthdayWishStorageError, getBirthdayWishStore } from "./care-back-birthday-wish-store.js";
import { PUBLIC_JSON_BODY_MAX_BYTES, readBoundedJsonObject } from "./bounded-json.js";
import { createOrLoadBirthdayWishThroughCoordinator, getBirthdayWishCoordinatorState } from "./care-back-birthday-wish-coordinator.js";
import { serializeCustomer360Profile } from "./customer-360-serializer.js";
import legacyWorker from "./legacy-member-pages.js";
import { MEMBERSHIP_WELCOME_COPY, classifyMembershipWelcomeIntent } from "../../shared/membership-welcome-copy.mjs";
import { readMmsCustomerHistory } from "./mms-customer-history.js";
import { fulfillmentStateFromOrder, publicMmdShopFulfillment, readMmdShopFulfillment } from "../../shared/mmd-shop-fulfillment.mjs";
import { publicMmdShopReservation, readMmdShopReservation } from "../../shared/mmd-shop-stock-reservation.mjs";
import { verifyLineIdToken } from "./line-id-token-verification.js";
import { createStartDiagnostics } from "./liff-start-diagnostics.js";
import { withRequestReference } from "./liff-request-reference.js";

const WORKER = "member-pages-worker";
const VERSION = "20260828-care-back-benefits-wallet";
const SESSION_TTL_SECONDS = 30 * 60;
const HALL_TOKEN_TTL_SECONDS = 5 * 60;
const MEMBER_RESOLVER_TIMEOUT_MS = 12000;
const SESSION_COOKIE = "__Host-mmd_liff_session";
const REMEMBERED_LOGIN_COOKIE = "__Host-mmd_liff_remember";
const REMEMBERED_LOGIN_TTL_SECONDS = 30 * 24 * 60 * 60;
const MEMBER_RESOLVER_PATH = "/__internal/member-status/resolve";
const MEMBER_PROFILE_RESOLVER_PATH = "/__internal/member-profile/read";
const MEMBER_RESOLVER_PURPOSE = "liff_identity_resolution";
const MEMBER_PROFILE_RESOLVER_PURPOSE = "liff_member_profile_read";
const MEMBER_RESOLVER_SECRET_HEADER = "x-mmd-member-resolver-secret";
const PAYMENT_BINDING_STATUS = "contract_unavailable";
const CANONICAL_MEMBER_ROUTE = "/sigil/member/membership";
const MEMBER_LIFF_ID = "2010862595-yT4DCEMc";
const MEMBERSHIP_SIGNUP_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=signup&view=signup`;
const MEMBERSHIP_RENEW_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=renew&view=package`;
const MEMBER_DASHBOARD_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=status&view=overview`;
const MMD_SHOP_MEMBER_CONTEXT_PATH = "/__internal/mmd-shop/member-context";
const MMD_SHOP_ORDERS_PATHS = new Set(["/member/api/shop/orders", "/member/api/shop/orders/"]);
const SHOP_AIRTABLE_API = "https://api.airtable.com/v0";
const SHOP_TABLES = Object.freeze({
  customers: "tbllkfCySeL9fSfZw",
  orders: "tblr8lbi2wMuRM1N4",
  orderItems: "tbl37Iprxz4OLL65P",
});
const SHOP_CUSTOMER_FIELDS = Object.freeze({
  memberId: "fldCjBe9gqIq6y7rR",
  lineUserId: "fldhL0PHPwrkT8X3p",
});
const SHOP_ORDER_FIELDS = Object.freeze({
  orderId: "flde515MCoEq08YzU",
  customer: "fldAY7M0IjvQiWdhH",
  orderDate: "fld7NNIA2kYNQNekl",
  orderStatus: "fldnCO3H5CpJoYmWD",
  paymentStatus: "fldUpDeLdO6D9OUcd",
  total: "fldYIwMzRJdKdznkY",
  notes: "fldWG0u77XQ5W0wpT",
});
const SHOP_ITEM_FIELDS = Object.freeze({
  name: "fldLR9aIu2m6DTr2e",
  order: "fldSVk92UcASTOuOK",
  quantity: "fldJkKWMZiVQ3g1a6",
  price: "fldm746RgAwIbXYL7",
  lineTotal: "fldr7KTPoSbnblo5I",
  status: "flddJVVBAjVoyqcpY",
});

const LEGACY_IDENTIFY_PATHS = new Set(["/member/api/liff/identify", "/member/api/liff/identify/"]);
const START_PATHS = new Set(["/member/api/liff/start", "/member/api/liff/start/"]);
const LOGOUT_PATHS = new Set(["/member/api/liff/logout", "/member/api/liff/logout/"]);
const INTENT_PATHS = new Set(["/member/api/liff/intent", "/member/api/liff/intent/"]);
const AUDIENCE_PATHS = new Set(["/member/api/liff/audience", "/member/api/liff/audience/"]);
const PACKAGE_PATHS = new Set(["/member/api/liff/package", "/member/api/liff/package/"]);
const PAYMENT_INTENT_PATHS = new Set(["/member/api/liff/payment-intent", "/member/api/liff/payment-intent/"]);
const STATUS_PATHS = new Set(["/member/api/liff/status", "/member/api/liff/status/"]);
const PROFILE_PATHS = new Set(["/member/api/liff/profile", "/member/api/liff/profile/"]);
const MEMBERSHIP_ROUTE_PATHS = new Set(["/member/api/liff/membership-route", "/member/api/liff/membership-route/"]);
const DASHBOARD_PATHS = new Set(["/api/member/dashboard", "/api/member/dashboard/"]);
const MMS_CATALOG_PATHS = new Set(["/member/api/mms/catalog", "/member/api/mms/catalog/", "/member/api/liff/mms/catalog", "/member/api/liff/mms/catalog/"]);
const MMS_MATCH_PATHS = new Set(["/member/api/mms/match", "/member/api/mms/match/", "/member/api/liff/mms/match", "/member/api/liff/mms/match/"]);
const MMS_PREBOOKING_PATHS = new Set(["/member/api/mms/prebookings", "/member/api/mms/prebookings/", "/member/api/liff/mms/prebookings", "/member/api/liff/mms/prebookings/"]);
const MMS_HISTORY_PATHS = new Set(["/member/api/liff/mms/history", "/member/api/liff/mms/history/"]);
const CARE_BACK_CLAIM_PATHS = new Set(["/member/api/liff/care-back/claim", "/member/api/liff/care-back/claim/"]);
const CARE_BACK_STATE_PATHS = new Set(["/member/api/liff/care-back/state", "/member/api/liff/care-back/state/"]);
const CARE_BACK_WALLET_PATHS = new Set(["/member/api/liff/care-back/wallet", "/member/api/liff/care-back/wallet/"]);
const CARE_BACK_WISH_PATHS = new Set(["/member/api/liff/care-back/wish", "/member/api/liff/care-back/wish/"]);
const CLOSED_LEGACY_CARE_BACK_WISH_PATHS = new Set(["/api/care-back-wish", "/api/care-back-wish/"]);
const HALL_TOKEN_PATHS = new Set(["/member/api/liff/hall-token", "/member/api/liff/hall-token/"]);
const APPROVED_ORIGINS = new Set([
  "https://mmdbkk.com",
  "https://www.mmdbkk.com",
  "https://mmdprive.webflow.io",
  "https://mmdprive.com",
]);
const LIFF_INTENTS = new Set(["signup", "renew", "status", "promo", "hall", "continue_payment", "mms_booking", "unknown"]);
const HALL_AUDIENCES = new Set(["female_view", "lgbt_view", "manual_review", "unknown"]);
const START_BODY_KEYS = new Set(["id_token", "line_id_token", "intent", "liff_intent", "promo_code", "campaign"]);
const INTENT_BODY_KEYS = new Set(["intent", "liff_intent"]);
const AUDIENCE_BODY_KEYS = new Set(["hall_audience_context"]);
const PACKAGE_BODY_KEYS = new Set(["requested_package_code", "promo_code"]);
const PAYMENT_INTENT_BODY_KEYS = new Set(["package_code", "payment_stage"]);
const HALL_BODY_KEYS = new Set();
const CARE_BACK_BODY_KEYS = new Set();
const CARE_BACK_WISH_BODY_KEYS = new Set(["wish_text", "wish_option", "request_id"]);
const CARE_BACK_CAMPAIGN = "care_back";
const BROWSER_IDENTITY_FIELDS = [
  "line_user_id",
  "lineUserId",
  "line_id",
  "line_display_name",
  "lineDisplayName",
  "line_picture_url",
  "linePictureUrl",
  "sub",
  "profile",
  "line_profile",
  "user",
  "member_id",
  "member_ref",
  "mmd_member_id",
  "tier",
  "points",
  "status",
  "membership_status",
  "payment_status",
  "private_access",
  "entitlements",
  "source_channel",
  "entry_token_hash",
  "liff_session_id",
  "amount",
  "amount_thb",
];

export default {
  async fetch(request, env = {}, ctx) {
    const path = normalizePath(new URL(request.url).pathname);

    if (path === MMD_SHOP_MEMBER_CONTEXT_PATH) {
      return handleMmdShopMemberContext(request, env);
    }

    if (MMD_SHOP_ORDERS_PATHS.has(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request, env)
          ? new Response(null, { status: 204, headers: apiHeaders("GET,OPTIONS") })
          : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else {
        response = await handleMmdShopOrders(request, env);
      }
      return withLiffCors(request, response, env);
    }

    if (isMmsMemberPrefix(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request, env)
          ? new Response(null, { status: 204, headers: apiHeaders("POST,GET,OPTIONS") })
          : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else if (MMS_CATALOG_PATHS.has(path)) {
        response = await handleMmsCatalog(request, env);
      } else if (MMS_MATCH_PATHS.has(path)) {
        response = await handleMmsMatch(request, env);
      } else if (MMS_PREBOOKING_PATHS.has(path)) {
        response = await handleMmsPrebooking(request, env);
      } else if (MMS_HISTORY_PATHS.has(path)) {
        response = await handleMmsCustomerHistory(request, env);
      } else {
        response = json({ ok: false, error: { code: "MMS_ROUTE_NOT_FOUND", message: "Unknown MMS member route." } }, 404);
      }
      return withLiffCors(request, response, env);
    }
    if (isLiffPrefix(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request)
          ? new Response(null, { status: 204, headers: apiHeaders("POST,GET,OPTIONS") })
          : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else if (LEGACY_IDENTIFY_PATHS.has(path)) {
        response = json({ ok: false, error: { code: "LEGACY_LIFF_IDENTITY_DISABLED", message: "Use the server-verified LIFF identity flow." } }, 410);
      } else if (LOGOUT_PATHS.has(path)) {
        response = await handleLogout(request, env);
      } else if (START_PATHS.has(path)) {
        response = await withRequestReference(request, env, ctx, 'start', ref => handleStart(request, env, ctx, ref));
      } else if (INTENT_PATHS.has(path)) {
        response = await handleIntent(request, env);
      } else if (AUDIENCE_PATHS.has(path)) {
        response = await handleAudience(request, env);
      } else if (PACKAGE_PATHS.has(path)) {
        response = await handlePackage(request, env);
      } else if (PAYMENT_INTENT_PATHS.has(path)) {
        response = await handlePaymentIntent(request, env);
      } else if (STATUS_PATHS.has(path)) {
        response = await handleStatus(request, env);
      } else if (PROFILE_PATHS.has(path)) {
        response = await withRequestReference(request, env, ctx, 'profile', () => handleMemberProfile(request, env));
      } else if (MEMBERSHIP_ROUTE_PATHS.has(path)) {
        response = await handleMembershipRoute(request, env);
      } else if (CARE_BACK_CLAIM_PATHS.has(path)) {
        response = await handleCareBackClaim(request, env);
      } else if (CARE_BACK_STATE_PATHS.has(path)) {
        response = await handleCareBackState(request, env);
      } else if (CARE_BACK_WALLET_PATHS.has(path)) {
        response = await handleCareBackWallet(request, env);
      } else if (CARE_BACK_WISH_PATHS.has(path)) {
        response = await handleCareBackWish(request, env);
      } else if (HALL_TOKEN_PATHS.has(path)) {
        response = await handleHallToken(request, env);
      } else {
        response = json({ ok: false, error: { code: "LIFF_ROUTE_NOT_FOUND", message: "Unknown LIFF identity route." } }, 404);
      }
      return withLiffCors(request, response, env);
    }
    if (DASHBOARD_PATHS.has(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request)
          ? new Response(null, { status: 204, headers: apiHeaders("GET,OPTIONS") })
          : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else {
        response = await handleMemberDashboard(request, env);
      }
      return withLiffCors(request, response, env);
    }
    if (CLOSED_LEGACY_CARE_BACK_WISH_PATHS.has(path)) {
      return json({ ok: false, error: { code: "NOT_FOUND", message: "Not found." } }, 404);
    }
    return legacyWorker.fetch(request, env, ctx);
  },
};


export async function handleMmdShopMemberContext(request, env = {}) {
  let url;
  try { url = new URL(request.url); } catch { return json({ ok: false, error: { code: "NOT_FOUND" } }, 404); }
  if (url.hostname !== "member-pages.internal" || normalizePath(url.pathname) !== MMD_SHOP_MEMBER_CONTEXT_PATH) {
    return json({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  }
  if (request.method !== "GET") return methodNotAllowed("GET");
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");

  const auth = await authenticateSession(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return json({ ok: false, error: { code: "MEMBER_REQUIRED" } }, 403);
  }
  const membershipStatus = String(auth.session.member_profile?.membership_status || "").trim().toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(membershipStatus)) {
    return json({ ok: false, error: { code: "MEMBER_REVIEW_REQUIRED" } }, 403);
  }

  return json({
    ok: true,
    authority: "member-pages-worker",
    schema: "mmd_shop_member_context_v1",
    member_id: String(auth.session.member_id).trim().slice(0, 180),
    line_user_id: String(auth.session.line_user_id || "").trim().slice(0, 220) || null,
  }, 200);
}

export async function handleMmdShopOrders(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (new URL(request.url).search) return browserIdentityRejected();
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return shopCommitJson(env, auth, { ok: false, error: { code: "MEMBER_REQUIRED" } }, 403);
  }
  const membershipStatus = String(auth.session.member_profile?.membership_status || "").trim().toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(membershipStatus)) {
    return shopCommitJson(env, auth, { ok: false, error: { code: "MEMBER_REVIEW_REQUIRED" } }, 403);
  }

  try {
    const memberId = String(auth.session.member_id).trim();
    const lineUserId = String(auth.session.line_user_id || "").trim();
    const customers = await shopAirtableList(env, SHOP_TABLES.customers, Object.values(SHOP_CUSTOMER_FIELDS));
    const customerIds = new Set(
      customers
        .filter((record) => {
          const fields = record?.fields || {};
          const byMember = String(fields[SHOP_CUSTOMER_FIELDS.memberId] || "").trim() === memberId;
          const byLine = lineUserId && String(fields[SHOP_CUSTOMER_FIELDS.lineUserId] || "").trim() === lineUserId;
          return byMember || byLine;
        })
        .map((record) => record.id)
        .filter(Boolean),
    );

    if (!customerIds.size) {
      return shopCommitJson(env, auth, {
        ok: true,
        authority: "member-pages-worker",
        schema: "my_mmd_shop_orders_v1",
        orders: [],
        ownership: "server_member_or_line_identity",
      }, 200);
    }

    const orders = (await shopAirtableList(env, SHOP_TABLES.orders, Object.values(SHOP_ORDER_FIELDS)))
      .filter((record) => {
        const linked = Array.isArray(record?.fields?.[SHOP_ORDER_FIELDS.customer]) ? record.fields[SHOP_ORDER_FIELDS.customer] : [];
        return linked.some((id) => customerIds.has(id));
      })
      .sort((a, b) => String(b?.fields?.[SHOP_ORDER_FIELDS.orderDate] || "").localeCompare(String(a?.fields?.[SHOP_ORDER_FIELDS.orderDate] || "")))
      .slice(0, 50);

    const orderRecordIds = new Set(orders.map((record) => record.id));
    const items = (await shopAirtableList(env, SHOP_TABLES.orderItems, Object.values(SHOP_ITEM_FIELDS)))
      .filter((record) => {
        const linked = Array.isArray(record?.fields?.[SHOP_ITEM_FIELDS.order]) ? record.fields[SHOP_ITEM_FIELDS.order] : [];
        return linked.some((id) => orderRecordIds.has(id));
      });

    const itemsByOrder = new Map();
    for (const item of items) {
      const linked = Array.isArray(item?.fields?.[SHOP_ITEM_FIELDS.order]) ? item.fields[SHOP_ITEM_FIELDS.order] : [];
      for (const orderRecordId of linked) {
        if (!orderRecordIds.has(orderRecordId)) continue;
        const list = itemsByOrder.get(orderRecordId) || [];
        list.push(safeMemberShopItem(item));
        itemsByOrder.set(orderRecordId, list);
      }
    }

    const output = [];
    for (const order of orders) {
      const fields = order.fields || {};
      const orderId = String(fields[SHOP_ORDER_FIELDS.orderId] || "").trim().slice(0, 180);
      const total = shopNumberOrNull(fields[SHOP_ORDER_FIELDS.total]);
      const token = orderId && total > 0 ? await mintMemberShopToken(env, orderId, total) : "";
      const orderStatus = shopCode(fields[SHOP_ORDER_FIELDS.orderStatus]) || "draft";
      const paymentStatus = shopCode(fields[SHOP_ORDER_FIELDS.paymentStatus]) || "pending";
      const fulfillment = readMmdShopFulfillment(fields[SHOP_ORDER_FIELDS.notes]);
      const reservation = readMmdShopReservation(fields[SHOP_ORDER_FIELDS.notes]);
      const fulfillmentState = fulfillmentStateFromOrder(orderStatus, paymentStatus, fulfillment?.state);
      output.push({
        order_id: orderId,
        order_date: String(fields[SHOP_ORDER_FIELDS.orderDate] || "").trim().slice(0, 40) || null,
        order_status: orderStatus,
        payment_status: paymentStatus,
        total_thb: total,
        items: itemsByOrder.get(order.id) || [],
        fulfillment: fulfillment
          ? publicMmdShopFulfillment({ ...fulfillment, state: fulfillmentState })
          : { schema: "mmd_shop_fulfillment_v1", state: fulfillmentState },
        reservation: reservation ? publicMmdShopReservation(reservation) : null,
        status_url: token ? `/mmd-shop/order?t=${encodeURIComponent(token)}` : null,
        payment_url: token ? `/pay/checkout?t=${encodeURIComponent(token)}` : null,
      });
    }

    return shopCommitJson(env, auth, {
      ok: true,
      authority: "member-pages-worker",
      schema: "my_mmd_shop_orders_v1",
      ownership: "server_member_or_line_identity",
      orders: output,
    }, 200);
  } catch (error) {
    console.warn({ event: "my_mmd_shop_orders_failed", reason: String(error?.message || "unavailable").slice(0, 100) });
    return shopCommitJson(env, auth, { ok: false, error: { code: "SHOP_ORDERS_UNAVAILABLE" } }, 503);
  }
}

async function shopCommitJson(env, auth, payload, status) {
  try {
    await commitRotatedSession(env, auth);
  } catch {
    return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  }
  return json(payload, status, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}

async function shopAirtableList(env, tableId, fieldIds) {
  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  if (!apiKey || !baseId) throw new Error("shop_airtable_not_configured");

  const records = [];
  let offset = "";
  let pages = 0;
  do {
    const url = new URL(`${SHOP_AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(tableId)}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    for (const fieldId of fieldIds) url.searchParams.append("fields[]", fieldId);
    if (offset) url.searchParams.set("offset", offset);
    const response = await fetch(url.toString(), {
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`shop_airtable_${response.status}`);
    records.push(...(Array.isArray(payload.records) ? payload.records : []));
    offset = String(payload.offset || "");
    pages += 1;
  } while (offset && pages < 20);
  return records;
}

async function mintMemberShopToken(env, orderId, total) {
  if (!env.PAYMENTS_WORKER?.fetch) return "";
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request("https://payments.internal/v1/pay/shop-intent", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ order_id: orderId, session_id: orderId, payment_stage: "shop", amount: total }),
    }));
    const payload = await response.json().catch(() => ({}));
    return response.ok && payload?.ok === true ? String(payload.customer_t || "").trim().slice(0, 12000) : "";
  } catch {
    return "";
  }
}

function safeMemberShopItem(record) {
  const fields = record?.fields || {};
  return {
    item_name: String(fields[SHOP_ITEM_FIELDS.name] || "MMD Shop Item").trim().slice(0, 240),
    quantity: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.quantity]) || 0,
    unit_price_thb: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.price]),
    line_total_thb: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.lineTotal]),
    status: shopCode(fields[SHOP_ITEM_FIELDS.status]) || "draft",
  };
}

function shopNumberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function shopCode(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

async function handleMmsCatalog(request, env) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  return forwardMmsResponse(await callMmsService(env, "/mms/api/catalog", { method: "GET" }));
}

async function handleMmsMatch(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const allowed = new Set(["recipient_gender", "zone", "skills"]);
  if (hasUnexpectedKeys(parsed.body, allowed) || hasBrowserIdentityClaims(parsed.body)) return browserIdentityRejected();
  const auth = await authenticateMmsMember(request, env);
  if (!auth.ok) return auth.response;
  const upstream = await callMmsService(env, "/mms/api/therapists/match", {
    method: "POST",
    body: parsed.body,
  });
  return commitMmsResponse(env, auth, upstream);
}

async function handleMmsPrebooking(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const allowed = new Set([
    "idempotency_key",
    "recipient_gender",
    "zone",
    "service_date",
    "service_time",
    "duration_minutes",
    "skills",
    "requested_therapist_ids",
    "note",
    "language",
  ]);
  if (hasUnexpectedKeys(parsed.body, allowed) || hasBrowserIdentityClaims(parsed.body)) return browserIdentityRejected();
  const auth = await authenticateMmsMember(request, env);
  if (!auth.ok) return auth.response;
  const upstream = await callMmsService(env, "/mms/api/prebookings", {
    method: "POST",
    body: { ...parsed.body, member_ref: auth.session.member_id },
  });
  return commitMmsResponse(env, auth, upstream);
}

async function authenticateMmsMember(request, env) {
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) {
    return { ok: false, response: unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED") };
  }
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return {
      ok: false,
      response: await saveRotatedError(env, auth, "MMS_MEMBER_REQUIRED", "Verified MMD membership is required.", 403),
    };
  }
  return auth;
}

async function callMmsService(env, path, options = {}) {
  if (!env.MMS_WORKER?.fetch) {
    return { ok: false, status: 503, payload: { ok: false, error: { code: "MMS_UPSTREAM_NOT_CONFIGURED", message: "MMS service is temporarily unavailable." } } };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const headers = new Headers({ accept: "application/json" });
    const init = { method: options.method || "GET", headers, signal: controller.signal };
    if (options.body) {
      headers.set("content-type", "application/json");
      init.body = JSON.stringify(options.body);
    }
    const response = await env.MMS_WORKER.fetch(new Request(`https://mms.internal${path}`, init));
    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, status: 502, payload: { ok: false, error: { code: "MMS_UPSTREAM_INVALID", message: "MMS service returned an invalid response." } } };
    }
    return { ok: response.ok && payload.ok === true, status: response.status, payload };
  } catch (error) {
    return {
      ok: false,
      status: error?.name === "AbortError" ? 504 : 502,
      payload: { ok: false, error: { code: error?.name === "AbortError" ? "MMS_UPSTREAM_TIMEOUT" : "MMS_UPSTREAM_UNAVAILABLE", message: "MMS service is temporarily unavailable." } },
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function commitMmsResponse(env, auth, upstream) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return forwardMmsResponse(upstream, [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]);
}

function forwardMmsResponse(upstream, cookies = []) {
  const status = Number.isInteger(upstream?.status) && upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 502;
  const payload = upstream?.payload && typeof upstream.payload === "object"
    ? upstream.payload
    : { ok: false, error: { code: "MMS_UPSTREAM_INVALID", message: "MMS service returned an invalid response." } };
  return json(payload, status, { cookies });
}

export async function handleStart(request, env = {}, ctx, requestRef) {
  const diagnostic = createStartDiagnostics({kv: env.LIFF_IDENTITY_KV, ctx, requestRef});
  const aborted = () => diagnostic.disconnected();
  request.signal.addEventListener('abort', aborted, {once:true});
  if (request.signal.aborted) aborted();
  try {
    const response = await handleStartTimed(request, env, diagnostic);
    diagnostic.complete(response.status);
    return response;
  } catch (error) { diagnostic.failed(); throw error; }
  finally { request.signal.removeEventListener('abort', aborted); }
}

async function handleStartTimed(request, env, diagnostic) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, START_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();

  const idToken = singleIdToken(body);
  if (!idToken) return json({ ok: false, error: { code: "ID_TOKEN_REQUIRED", message: "id_token is required" } }, 400);

  const verified = await diagnostic.step('verify_token', () => verifyLineIdToken(idToken, env));
  if (!verified.ok) return json({ ok: false, error: { code: verified.code, message: verified.message } }, verified.status);

  const identityKey = await keyedDigest(env, `identity:${verified.sub}`);
  const memberState = await diagnostic.step('resolve_member', () => resolveMemberIdentity(env, verified.sub));
  if (!memberState.ok) {
    return json({ ok: false, error: { code: "MEMBER_RESOLUTION_FAILED", message: "Member identity could not be resolved safely." } }, 503);
  }

  const pending = memberState.exists ? null : await diagnostic.step('pending_identity', () => getOrCreatePendingIdentity(env, identityKey));
  const intent = normalizeIntent(body.intent);
  const liffIntent = normalizeLiffIntent(body.liff_intent ?? body.intent);
  const continuity = cleanContinuity(new URL(request.url).searchParams.get("t"));
  const session = await diagnostic.step('issue_session', () => issueSession(env, {
    line_user_id: verified.sub,
    verified_at: new Date().toISOString(),
    renewal_flow_status: "identity_linked",
    identity_key: identityKey,
    member_exists: memberState.exists,
    ...(!memberState.exists && (memberState.review || (liffIntent === "signup" && memberState.signupBlocked)) ? { identity_recovery_state: "review_required" } : {}),
    member_id: memberState.member_id || null,
    member_profile: memberState.profile || null,
    pending_identity_id: pending?.pending_identity_id || null,
    intent,
    liff_intent: liffIntent,
    source_channel: "line_liff",
    language: "th",
    hype_decision_status: liffIntent === "unknown" ? "asking_intent" : "not_started",
    hall_audience_context: "unknown",
    model_visibility_mode: "hold_until_selected",
    pricing_lane: "unknown",
    promo_code: normalizePromoCode(body.promo_code),
    promotion_campaign: normalizeCampaign(body.campaign),
    route_after_liff: null,
    next_screen_key: liffIntent === "unknown" ? "start_intent" : nextScreenForIntent(liffIntent, memberState.exists),
    continuity,
    recovery_binding: intent === "signup" || liffIntent === "signup" || (liffIntent === "status" && !memberState.exists)
      ? randomToken(24) : null,
  }));
  let remembered;
  try {
    await diagnostic.step('persist_gateway', () => persistGatewayStart(env, gatewayStore, session.session));
    await diagnostic.step('save_session', () => saveSession(env, session.hash, session.session, SESSION_TTL_SECONDS));
    remembered = await diagnostic.step('remembered_login', () => issueOrReuseRememberedLogin(request, env, session.session));
  } catch (error) {
    await env.LIFF_IDENTITY_KV.delete(`liff:session:${session.hash}`);
    return error instanceof RememberedLoginStorageError
      ? unavailable("REMEMBERED_LOGIN_STORAGE_UNAVAILABLE")
      : gatewayStorageFailure(error);
  }

  const cookies = [sessionCookie(session.token, SESSION_TTL_SECONDS)];
  if (remembered) cookies.push(rememberedLoginCookie(remembered.token, remembered.expires_at));
  const view = await diagnostic.step('safe_view', () => safeSessionView(gatewayStore, session.session));
  const data = await resumeStatusRecovery(request, env, session.session, view);
  if (liffIntent === "signup") {
    data.signup_checkout_allowed = await canStartSignupCheckout(env, session.session, { resolvedMember: memberState });
  }
  if (liffIntent === "status" && request.headers.get("x-mmd-home-check") === "start") {
    // One LINE attempt, stable through short-session rotation. This is never a credential.
    data.home_check = await keyedDigest(env, "home-check:" + session.session.session_id);
    if (memberState.review && !memberState.exists) data.review_required = true;
  }
  return json({ ok: true, data }, 200, { cookies });
}

export async function handleIntent(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, INTENT_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  auth.session.intent = normalizeIntent(body.intent);
  const nextLiffIntent = normalizeLiffIntent(body.liff_intent ?? body.intent);
  if (nextLiffIntent !== auth.session.liff_intent) {
    invalidatePackageSelection(auth.session);
    applyGatewayIntent(auth.session, nextLiffIntent);
  }
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}

export async function handleAudience(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, AUDIENCE_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const audience = normalizeAudience(body.hall_audience_context);
  if (!audience) return json({ ok: false, error: { code: "INVALID_AUDIENCE_CONTEXT", message: "A valid audience selection is required." } }, 400);

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  try {
    const previousContext = packageContextForSession(auth.session);
    if (audience === "female_view" || audience === "lgbt_view") {
      if (await gatewayStore.hasHallAudienceInventory(audience)) applyAudience(auth.session, audience);
      else applyManualReview(auth.session);
    } else if (audience === "manual_review") {
      applyManualReview(auth.session);
    } else {
      applyUnknownAudience(auth.session);
    }
    if (!samePackageContext(previousContext, packageContextForSession(auth.session))) {
      invalidatePackageSelection(auth.session);
    }
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}

export async function handlePackage(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, PACKAGE_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const requestedPackage = normalizePackageCode(body.requested_package_code);
  if (!requestedPackage) return json({ ok: false, error: { code: "PACKAGE_REQUIRED", message: "A package selection is required." } }, 400);

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  const privateSignup = isPrivateSignupPackage(auth.session, requestedPackage);
  if (privateSignup && !await canStartSignupCheckout(env, auth.session)) {
    return saveRotatedError(env, auth, "SIGNUP_ACCOUNT_CHECK_REQUIRED", "Check your account status before making a signup payment.", 409);
  }

  if (Object.prototype.hasOwnProperty.call(body, "promo_code")) {
    const promoCode = normalizePromoCode(body.promo_code);
    if (promoCode !== auth.session.promo_code) {
      auth.session.promo_code = promoCode;
      invalidatePackageSelection(auth.session);
    }
  }
  // Private Standard/Premium signups do not require a Hall audience choice.
  // Preserve the audience gate for all other signup packages and Hall routes.
  if (auth.session.hype_decision_status === "manual_review" || (requiresAudience(auth.session.liff_intent) && auth.session.hall_audience_context === "unknown" && !isPrivateSignupPackage(auth.session, requestedPackage))) {
    return saveRotatedError(env, auth, "PACKAGE_NOT_READY", "Choose the appropriate route first.", 409);
  }
  let packageRule;
  try {
    packageRule = await gatewayStore.resolvePackage(requestedPackage, isPrivateSignupPackage(auth.session, requestedPackage) ? "signup" : "renew");
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  if (!packageRule || !isPackageAllowedForSession(packageRule, auth.session)) {
    return saveRotatedError(env, auth, "PACKAGE_NOT_AVAILABLE", "This package is not available for the current route.", 409);
  }
  if (packageRule.requires_manual_review) {
    invalidatePackageSelection(auth.session);
    applyManualReview(auth.session);
  } else {
    auth.session.pricing_lane = packageRule.pricing_lane;
    auth.session.hype_decision_status = "decided";
    auth.session.selected_package = selectedPackageForSession(packageRule, auth.session);
    if (!privateSignup) {
      auth.session.payment_intent_session_id = null;
      auth.session.payment_binding_status = null;
    }
    auth.session.route_after_liff = "/member/payments";
    auth.session.next_screen_key = "payment_start";
  }
  try {
    if (!privateSignup) {
      await persistGatewaySession(env, gatewayStore, auth.session);
      await recordGatewayDecision(gatewayStore, auth.session);
    }
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const data = await safeSessionView(gatewayStore, auth.session);
  if (!packageRule.requires_manual_review) data.payment_summary = safePaymentSummary(packageRule);
  return json({ ok: true, data }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}

export async function handlePaymentIntent(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, PAYMENT_INTENT_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const packageCode = normalizePackageCode(body.package_code);
  if (!packageCode || !normalizePaymentStage(body.payment_stage)) return json({ ok: false, error: { code: "PAYMENT_INTENT_INVALID", message: "A selected package and payment stage are required." } }, 400);

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  const selected = auth.session.selected_package;
  if (!selected || selected.package_code !== packageCode || auth.session.hype_decision_status === "manual_review") {
    return saveRotatedError(env, auth, "PAYMENT_INTENT_NOT_READY", "Select an eligible package first.", 409);
  }
  try {
    const currentPackage = await gatewayStore.resolvePackage(selected.package_code, isPrivateSignupPackage(auth.session, selected.package_code) ? "signup" : "renew");
    if (!currentPackage || !isPackageAllowedForSession(currentPackage, auth.session) || !isSelectedPackageCurrent(selected, currentPackage, auth.session)) {
      return saveRotatedError(env, auth, "PAYMENT_INTENT_STALE_PACKAGE", "Select an eligible package first.", 409);
    }
  } catch (error) {
    return gatewayStorageFailure(error);
  }

  if (isPrivateSignupPackage(auth.session, packageCode)) {
    // Keep signup preflight read-only in the gateway. A stale rotation must
    // never erase a pending payment written by another request.
    try {
      await commitRotatedSession(env, auth);
    } catch (error) {
      return gatewayStorageFailure(error);
    }
    const data = await safeSessionView(gatewayStore, {
      ...auth.session, payment_binding_status: PAYMENT_BINDING_STATUS,
      route_after_liff: null, next_screen_key: "payment_unavailable",
    });
    return json({
      ok: false, data,
      error: { code: "PAYMENT_TOKEN_CONTRACT_UNAVAILABLE", message: "Payment setup is not available yet." },
    }, 503, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
  }

  // TODO(live enablement): bind an explicitly approved, non-granting
  // PAYMENTS_WORKER token contract before this foundation makes any payment call.
  auth.session.payment_intent_session_id = null;
  auth.session.payment_binding_status = PAYMENT_BINDING_STATUS;
  auth.session.route_after_liff = null;
  auth.session.next_screen_key = "payment_unavailable";
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "PAYMENT_TOKEN_CONTRACT_UNAVAILABLE",
    "Payment setup is not available yet.",
    503,
  );
}

export async function handleStatus(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  await refreshStaleMemberSession(env, auth.session);
  auth.session.next_screen_key = "status_result";
  auth.session.route_after_liff = null;
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}

export async function handleMemberProfile(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const homeCheck = request.headers.get("x-mmd-home-check");
  if (homeCheck !== null && (!auth.session.session_id || auth.session.liff_intent !== "status"
    || homeCheck !== await keyedDigest(env, "home-check:" + auth.session.session_id))) {
    // Another tab may have signed in. Do not clear or replace its valid cookies.
    return json({ ok: false, error: { code: "HOME_SESSION_CHANGED" } }, 401);
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile?.membership_worlds && !auth.session.member_profile?.customer_360?.membership_worlds) {
    const refresh = await refreshStaleMemberSession(env, auth.session, true);
    if (homeCheck && ["member_identity_changed", "line_identity_missing", "member_not_found"].includes(refresh.reason) && auth.session.member_exists) {
      return saveRotatedError(env, auth, "MEMBER_PROFILE_CHANGED", "Member verification changed.", 409);
    }
    if ((!auth.session.member_exists || homeCheck) && refresh.reason === "member_resolver_unavailable") {
      return saveRotatedError(env, auth, "MEMBER_PROFILE_RESOLVER_UNAVAILABLE", "Member verification is temporarily unavailable.", 503);
    }
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile) {
    return saveRotatedError(env, auth, "MEMBER_PROFILE_NOT_FOUND", "No verified member profile is available for this LINE account.", 404);
  }
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const memberBinding = await keyedDigest(env, `member-binding:${auth.session.member_id}`);
  return json({ ok: true, data: { ...safeMemberProfile(auth.session.member_profile), member_binding: memberBinding, ...(homeCheck ? { home_checked: true } : {}) } }, 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
  });
}

export async function handleMmsCustomerHistory(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  // There is no browser-selectable identity, Client, email or member reference.
  if (new URL(request.url).search) return browserIdentityRejected();
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const status = String(auth.session.member_profile?.membership_status || "").toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "review_required"].includes(status)) {
    return saveRotatedError(env, auth, "MMS_HISTORY_REVIEW_REQUIRED", "Identity review is required.", 403);
  }
  try {
    const data = await readMmsCustomerHistory(env, auth.session.line_user_id);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
  } catch {
    return saveRotatedError(env, auth, "MMS_HISTORY_UNAVAILABLE", "History is temporarily unavailable.", 503);
  }
}

export async function handleMembershipRoute(request, env = {}) {
  if (request.method !== "GET") return membershipRouteResponse("fail_closed", null, "method_not_allowed", 405);
  if (rejectUnapprovedOrigin(request, env)) return membershipRouteResponse("fail_closed", null, "origin_not_allowed", 403);
  if (new URL(request.url).search) return membershipRouteResponse("fail_closed", null, "browser_authority_rejected", 400);
  if (!hasFoundationBindings(env)) return membershipRouteResponse("fail_closed", null, "resolver_unavailable", 503);
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore || typeof gatewayStore.resolveMembershipReview !== "function") {
    return membershipRouteResponse("fail_closed", null, "review_unavailable", 503);
  }

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return membershipRouteResponse("fail_closed", null, "session_invalid", 401, [clearCookie(SESSION_COOKIE)]);
  const lineUserId = String(auth.session.line_user_id || "").trim();
  if (!lineUserId) return commitMembershipRoute(env, auth, "fail_closed", null, "identity_unavailable", 503);

  const member = await resolveExistingMember(env, lineUserId);
  if (!member.ok) return commitMembershipRoute(env, auth, "fail_closed", null, "resolver_unavailable", 503);
  if (member.exists) {
    const profile = await resolveMemberProfile(env, lineUserId);
    if (!profile?.ok) return commitMembershipRoute(env, auth, "fail_closed", null, "member_state_unavailable", 503);
    const status = String(profile.profile?.membership_status || "").trim().toLowerCase();
    if (status === "active" || status === "grace") {
      return commitMembershipRoute(env, auth, "dashboard", MEMBER_DASHBOARD_URL, `${status}_member`, 200);
    }
    if (status === "expired") return commitMembershipRoute(env, auth, "renew", MEMBERSHIP_RENEW_URL, "expired_member", 200);
    return commitMembershipRoute(env, auth, "fail_closed", null, "member_state_unavailable", 200);
  }

  let review;
  try {
    review = await gatewayStore.resolveMembershipReview(lineUserId);
  } catch {
    return commitMembershipRoute(env, auth, "fail_closed", null, "review_unavailable", 503);
  }
  if (review?.membership_review?.authoritative !== true) {
    return commitMembershipRoute(env, auth, "fail_closed", null, "review_unavailable", 503);
  }
  const state = String(review.membership_review.state || "");
  if (["pending_application", "pending_payment_review", "approved_awaiting_member_creation"].includes(state)) {
    return commitMembershipRoute(env, auth, "pending_review", null, "authoritative_review_pending", 200);
  }
  if (state === "none") return commitMembershipRoute(env, auth, "signup", MEMBERSHIP_SIGNUP_URL, "no_member_or_pending_review", 200);
  return commitMembershipRoute(env, auth, "fail_closed", null, "review_state_unavailable", 200);
}

export async function handleMemberDashboard(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return dashboardError("checking", 503);

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return dashboardError("checking", 401);
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile?.membership_worlds && !auth.session.member_profile?.customer_360?.membership_worlds) {
    await refreshStaleMemberSession(env, auth.session, true);
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile) {
    try {
      await commitRotatedSession(env, auth);
    } catch {
      return dashboardError("checking", 503);
    }
    const pending = buildCheckingDashboard(request, "member_checking");
    if (auth.session.identity_recovery_state === "review_required") {
      pending.data.identity_recovery = { state: "review_required" };
    }
    return json(pending, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
    });
  }

  try {
    await commitRotatedSession(env, auth);
  } catch {
    return dashboardError("checking", 503);
  }

  const dashboard = buildMemberDashboardData(auth.session.member_profile, request);
  dashboard.identity_recovery = { state: "linked" };
  return json({ ok: true, data: dashboard }, 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
  });
}

function dashboardError(state, status) {
  return json({
    ok: false,
    state,
    message: "กำลังตรวจสอบข้อมูล",
    error: "checking",
  }, status);
}

function buildCheckingDashboard(request, code = "checking") {
  return {
    ok: true,
    data: {
      dashboard_state: "checking",
      data_status: "checking",
      member: {
        display_name: "สมาชิก MMD",
        tier: checkingField("member_profile"),
        membership_status: checkingField("member_profile"),
      },
      points: {
        value: null,
        status: "checking",
        source: "points_ledger",
        records_count: null,
      },
      history: {
        status: "checking",
        range_days: 365,
        events: [],
        payment_history_status: "checking",
      },
      payment_history: {
        status: "checking",
        records: [],
        note: "Payment records are historical only and do not represent current payment status.",
      },
      actions: dashboardActions(request),
      messages: [{ code, text: "กำลังตรวจสอบข้อมูล" }],
    },
  };
}

function buildMemberDashboardData(profile = {}, request) {
  const tier = dashboardTier(profile);
  const membershipStatus = dashboardMembershipStatus(profile);
  const points = dashboardPoints(profile);
  const history = dashboardHistory(profile);
  const paymentHistory = dashboardPaymentHistory(profile);
  const fieldStatuses = [
    tier.status,
    membershipStatus.status,
    points.status,
    history.status,
    paymentHistory.status === "verified_history" || paymentHistory.status === "empty" ? "verified" : "checking",
  ];
  const dataStatus = fieldStatuses.every((status) => status === "verified" || status === "empty") ? "complete" : "partial";

  return {
    dashboard_state: dataStatus === "complete" ? "ready" : "partial",
    data_status: dataStatus,
    member: {
      display_name: dashboardDisplayName(profile.display_name),
      tier,
      membership_status: membershipStatus,
      membership_expires_at: profile.membership_expires_at || null,
      worlds: profileWorlds(profile),
    },
    points,
    history,
    payment_history: paymentHistory,
    actions: dashboardActions(request),
    messages: dataStatus === "complete" ? [] : [{ code: "partial_data", text: "กำลังตรวจสอบข้อมูล" }],
  };
}

function checkingField(source) {
  return { value: null, status: "checking", source };
}

function verifiedField(value, source) {
  return { value, status: "verified", source };
}

function dashboardDisplayName(value) {
  return normalizeCustomerText(value, 120) || "สมาชิก MMD";
}

function profileWorlds(profile = {}) {
  const worlds = serializeMemberWorlds(profile.membership_worlds || profile.customer_360?.membership_worlds);
  if (["blocked", "suspended", "revoked"].includes(profile.membership_status)) {
    for (const key of ["public", "sigil"]) if (worlds[key].tier) worlds[key].state = "restricted";
  }
  return worlds;
}

function dashboardTier(profile = {}) {
  const value = String(profile.tier || "").trim();
  if (!value || /^svip$/i.test(value)) return checkingField("member_profile");
  if (!["Member", "MMD Member", "Elite", "Red Card", "Standard", "Premium", "VIP", "Black Card"].includes(value)) return checkingField("member_profile");
  return verifiedField(value, "member_profile_resolver");
}

function dashboardMembershipStatus(profile = {}) {
  const status = String(profile.membership_status || "").trim().toLowerCase();
  if (["active", "grace", "blocked", "suspended", "revoked", "pending_review"].includes(status)) return verifiedField(status, "member_profile_resolver");
  if (status === "expired") return verifiedField("expired", "member_profile_resolver");
  if (status === "under_review") return verifiedField("pending", "member_profile_resolver");
  return checkingField("member_profile_resolver");
}

function dashboardPoints(profile = {}) {
  const value = profile.points === null || profile.points === undefined || String(profile.points).trim() === "" ? NaN : Number(profile.points);
  const recordsCount = profile.points_records_count === null || profile.points_records_count === undefined
    ? NaN
    : Number(profile.points_records_count);
  const hasVerifiedCount = Number.isInteger(recordsCount) && recordsCount >= 0;
  if (!Number.isFinite(value) || value < 0 || !hasVerifiedCount) {
    return { value: null, status: "checking", source: "points_ledger", records_count: null };
  }
  return {
    value: Math.trunc(value),
    status: "verified",
    source: "points_ledger",
    records_count: recordsCount,
    ...(profile.customer_360?.points?.status === "verified" ? { history: profile.customer_360.points.history } : {}),
  };
}

function dashboardHistory(profile = {}) {
  const events = Array.isArray(profile.history)
    ? profile.history.map(dashboardHistoryEvent).filter(Boolean).slice(0, 50)
    : [];
  const sourceStatus = profile.customer_360?.history?.status;
  const status = sourceStatus && sourceStatus !== "verified" ? "checking" : (Array.isArray(profile.history) ? (events.length ? "verified" : "empty") : "checking");
  const paymentHistoryStatus = dashboardPaymentHistory(profile).status;
  return {
    status,
    range_days: 365,
    events,
    payment_history_status: paymentHistoryStatus,
  };
}

function dashboardHistoryEvent(item = {}) {
  const type = String(item.type || "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) ? String(item.date) : "";
  if (!["service", "membership", "points"].includes(type) || !date) return null;
  const title = normalizeCustomerText(item.title, 80) || "MMD activity";
  const event = {
    type,
    occurred_at: `${date}T00:00:00.000Z`,
    title,
    summary: "รายการนี้ยืนยันแล้ว",
    status: String(item.status || "checking"),
  };
  if (type === "points" && Number.isFinite(Number(item.points_delta))) {
    event.points_delta = Math.trunc(Number(item.points_delta));
  }
  return event;
}

function dashboardPaymentHistory(profile = {}) {
  const records = Array.isArray(profile.payment_history)
    ? profile.payment_history.map(dashboardPaymentRecord).filter(Boolean).slice(0, 20)
    : [];
  return {
    status: records.length ? "verified_history" : "empty",
    records,
    note: "Payment records are historical only and do not represent current payment status.",
  };
}

function dashboardPaymentRecord(item = {}) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) ? String(item.date) : "";
  const status = String(item.status || "").trim().toLowerCase();
  if (!date || !["verified", "settled", "completed"].includes(status)) return null;
  return {
    occurred_at: `${date}T00:00:00.000Z`,
    title: normalizeCustomerText(item.title, 80) || "Payment history",
    summary: "รายการชำระเงินที่ยืนยันแล้ว",
  };
}

function dashboardActions(request) {
  const query = safeDashboardQuery(new URL(request.url).searchParams);
  return {
    dashboard_url: appendDashboardQuery("/member/dashboard", query),
    requests_url: appendDashboardQuery("/sigil/booking", query),
    membership_url: appendDashboardQuery(CANONICAL_MEMBER_ROUTE, query),
    payments_url: appendDashboardQuery("/member/payments", query),
  };
}

function safeDashboardQuery(searchParams) {
  const safe = new URLSearchParams();
  for (const key of ["t", "code", "promo", "source", "invite"]) {
    const value = String(searchParams.get(key) || "").trim();
    if (value && value.length <= 2048 && /^[A-Za-z0-9._~-]+$/.test(value)) safe.set(key, value);
  }
  return safe;
}

function appendDashboardQuery(path, query) {
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function handleCareBackClaim(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, CARE_BACK_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.identity_key) {
    return saveRotatedError(env, auth, "CARE_BACK_MEMBER_REQUIRED", "CARE BACK is available only after a verified member match.", 409);
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return saveRotatedError(env, auth, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  const store = getCareBackStore(env);
  if (!store) return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  try {
    const result = await store.openOrResume({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id,
      memberProfile: auth.session.member_profile,
    });
    applyCareBackClaimToSession(auth.session, result);
    await persistGatewaySession(env, gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data: safeCareBackClaim(result) }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
    });
  } catch (error) {
    const code = error instanceof CareBackStoreError ? error.code : "CARE_BACK_STORAGE_UNAVAILABLE";
    const campaignClosed = code === "CARE_BACK_CAMPAIGN_CLOSED";
    const status = code.endsWith("_CONFLICT") || campaignClosed ? 409 : 503;
    const message = campaignClosed
      ? "The CARE BACK campaign period is closed."
      : "CARE BACK is temporarily unavailable.";
    return saveRotatedError(env, auth, code, message, status);
  }
}

export async function handleCareBackState(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;

  const eligibility = careBackWishEligibility(auth.session);
  if (eligibility !== "wish_available") {
    return saveCareBackState(env, auth, eligibility, null);
  }

  const store = getBirthdayWishStore(env);
  if (!store) return saveRotatedError(env, auth, "BIRTHDAY_WISH_STORAGE_NOT_CONFIGURED", "Birthday Wish is temporarily unavailable.", 503);
  try {
    const expectedOwnership = {
      claimRecordId: auth.session.campaign_claim_record_id,
      verifiedCustomerRefHash: await keyedDigest(env, `wish-customer:${auth.session.identity_key}`),
    };
    let wish = await store.getBirthdayWishByClaim({ claimId: auth.session.campaign_claim_id });
    if (wish) assertBirthdayWishOwnership(wish, expectedOwnership);
    if (wish?.wish_status === "submitted") {
      const expectedRecordId = wish.record_id;
      wish = await store.completeBirthdayWish({
        recordId: expectedRecordId,
        publicDisplayText: birthdayWishDisplay(auth.session.language),
        completedAt: new Date().toISOString(),
      });
      if (wish?.record_id !== expectedRecordId) {
        throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
      }
      assertBirthdayWishOwnership(wish, expectedOwnership);
    }
    if (!wish) {
      const coordinator = await getBirthdayWishCoordinatorState(env, auth.session.campaign_claim_id);
      if (coordinator.state === "pending_recovery") {
        return saveCareBackState(env, auth, "write_pending", null);
      }
      if (coordinator.state === "reconciliation_required") {
        return saveCareBackState(env, auth, "reconciliation_required", null);
      }
    }
    const state = birthdayWishState(wish);
    let claim = null;
    if (state === "completed") {
      const careBackStore = getCareBackStore(env);
      const gatewayStore = getLiffGatewayStore(env);
      if (!careBackStore || !gatewayStore) {
        return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
      }
      claim = await careBackStore.openOrResume({
        identityHash: auth.session.identity_key,
        memberId: auth.session.member_id,
        memberProfile: auth.session.member_profile,
        wishSubmitted: true,
      });
      applyCareBackClaimToSession(auth.session, claim);
      await persistGatewaySession(env, gatewayStore, auth.session);
    }
    return saveCareBackState(env, auth, state, wish, claim);
  } catch (error) {
    if (error instanceof CareBackStoreError) {
      const status = error.code.endsWith("_CONFLICT") ? 409 : 503;
      return saveRotatedError(env, auth, error.code, "CARE BACK is temporarily unavailable.", status);
    }
    return saveBirthdayWishError(env, auth, error);
  }
}

export async function handleCareBackWallet(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.identity_key) {
    return saveRotatedError(env, auth, "CARE_BACK_MEMBER_REQUIRED", "Coupon Wallet requires a verified member match.", 409);
  }
  const store = getCareBackStore(env);
  if (!store || typeof store.readCouponWallet !== "function") {
    return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "Coupon Wallet is temporarily unavailable.", 503);
  }
  try {
    const wallet = await store.readCouponWallet({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id,
    });
    await commitRotatedSession(env, auth);
    return json({ ok: true, wallet: safeCouponWallet(wallet) }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
    });
  } catch (error) {
    const code = error instanceof CareBackStoreError ? error.code : "CARE_BACK_STORAGE_UNAVAILABLE";
    return saveRotatedError(env, auth, code, "Coupon Wallet is temporarily unavailable.", code.endsWith("_CONFLICT") ? 409 : 503);
  }
}

export async function handleCareBackWish(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, CARE_BACK_WISH_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const input = normalizeBirthdayWishInput(body);
  if (!input.ok) return json({ ok: false, error: { code: input.code, message: input.message } }, 400);

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const eligibility = careBackWishEligibility(auth.session);
  if (eligibility !== "wish_available") {
    const code = eligibility === "verification_required"
      ? "CARE_BACK_MEMBER_REQUIRED"
      : eligibility === "claim_required"
        ? "CARE_BACK_CLAIM_REQUIRED"
        : eligibility === "manual_review"
          ? "CARE_BACK_REVIEW_REQUIRED"
          : "CARE_BACK_WISH_NOT_AVAILABLE";
    return saveRotatedError(env, auth, code, "Birthday Wish is not available for this verified campaign state.", 409);
  }

  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return saveRotatedError(env, auth, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  const careBackStore = getCareBackStore(env);
  if (!careBackStore) return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);

  try {
    const wish = await createOrLoadBirthdayWishThroughCoordinator(
      env,
      auth.session.campaign_claim_id,
      {
        claimId: auth.session.campaign_claim_id,
        claimRecordId: auth.session.campaign_claim_record_id,
        idempotencyKey: input.requestId,
        verifiedCustomerRefHash: await keyedDigest(env, `wish-customer:${auth.session.identity_key}`),
        wishText: input.wishText,
        wishOption: input.wishOption,
        language: auth.session.language === "en" ? "en" : "th",
        publicDisplayText: birthdayWishDisplay(auth.session.language),
        now: new Date().toISOString(),
      },
    );
    if (wish?.wish_status === "revoked" || wish?.wish_status === "manual_review") {
      return saveRotatedError(env, auth, "CARE_BACK_REVIEW_REQUIRED", "Birthday Wish is under private review.", 409);
    }
    const claim = await careBackStore.openOrResume({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id,
      memberProfile: auth.session.member_profile,
      wishSubmitted: true,
    });
    applyCareBackClaimToSession(auth.session, claim);
    await persistGatewaySession(env, gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json(careBackWishResponse(birthdayWishState(wish), wish, claim), 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
    });
  } catch (error) {
    return saveBirthdayWishError(env, auth, error);
  }
}

export async function handleHallToken(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, HALL_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (auth.session.liff_intent !== "hall" || !isVisibleHallMode(auth.session.model_visibility_mode)) {
    return saveRotatedError(env, auth, "HALL_AUDIENCE_REQUIRED", "Choose the appropriate route first.", 409);
  }
  if (!hasAtomicSessionReplayGuard(env)) {
    auth.session.route_after_liff = null;
    auth.session.next_screen_key = "session_guard_required";
    return saveGatewayStateError(
      env,
      gatewayStore,
      auth,
      "LIFF_ATOMIC_SESSION_GUARD_REQUIRED",
      "This protected step is not available yet.",
      503,
    );
  }
  try {
    if (!await gatewayStore.hasHallAudienceInventory(auth.session.hall_audience_context)) {
      return saveRotatedError(env, auth, "HALL_REVIEW_REQUIRED", "This route needs private review first.", 409);
    }
    const { token, payload } = await createHallRouteToken(env);
    const tokenHash = await keyedDigest(env, `hall:${token}`);
    const jtiHash = await keyedDigest(env, `hall-jti:${payload.jti}`);
    auth.session.signed_route_token_hash = tokenHash;
    auth.session.route_after_liff = "/hall";
    auth.session.next_screen_key = "hall_route";
    await env.LIFF_IDENTITY_KV.put(`liff:hall:${jtiHash}`, JSON.stringify({
      session_id: auth.session.session_id,
      model_visibility_mode: auth.session.model_visibility_mode,
      token_hash: tokenHash,
      expires_at: payload.exp,
    }), { expirationTtl: HALL_TOKEN_TTL_SECONDS });
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data: { redirect_to: `/hall?t=${encodeURIComponent(token)}`, expires_in: HALL_TOKEN_TTL_SECONDS } }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
    });
  } catch (error) {
    return gatewayStorageFailure(error);
  }
}

export async function isLiffSignupSession(request, env) {
  const auth = await authenticateSession(request, env);
  return auth.ok && auth.session.liff_intent === "signup";
}

export async function readSignupCheckoutSession(request, env) {
  const auth = await authenticateSession(request, env);
  return auth.ok ? auth.session : null;
}

// All three signup payment entry points use the same server-owned decision.
export async function canStartSignupCheckout(env, session, { resolvedMember, underLease = false } = {}) {
  const subject = session?.line_user_id;
  if (!/^U[a-f0-9]{32}$/i.test(subject || "") || session.liff_intent !== "signup"
    || session.member_exists !== false || session.read_grace_only || session.superseded_at
    || session.identity_recovery_state || session.payment_ref || session.payment_intent_session_id
    || session.hype_decision_status === "manual_review" || session.hype_decision_status === "blocked") return false;

  const gatewayStore = getLiffGatewayStore(env);
  if (typeof gatewayStore?.resolveMembershipReview !== "function") return false;
  try {
    const [profile, member, review, noPriorIdentity, leaseIsClear] = await Promise.all([
      resolvedMember ?? resolveMemberIdentity(env, subject),
      resolveExistingMember(env, subject, { forSignup: true }),
      gatewayStore.resolveMembershipReview(subject, { forSignup: true }),
      hasNoPriorSignupIdentity(env, subject),
      underLease || signupPaymentLeaseIsClear(env, subject),
    ]);
    return Number(session.expires_at) > Date.now() && leaseIsClear
      && profile.ok === true && profile.exists === false && profile.signupBlocked === false
      && member.ok === true && member.exists === false
      && review?.membership_review?.authoritative === true
      && review.membership_review.exists === false && review.membership_review.state === "none"
      && review.source_state === "none" && noPriorIdentity;
  } catch {
    return false;
  }
}

function resolverSignupBlocked(response, data) {
  return Boolean(data.ambiguous || data.review_required || data.account_recovery || data.recovery_action
    || data.identity_recovery || data.member_id || data.profile || data.resolution === "pending_identity"
    || response.headers.has("x-mmd-line-identity-recovery")
    || response.headers.get("x-mmd-identity-authority") === "member-link-review"
    || response.headers.has("x-mmd-member-resolution-fallback"));
}

async function resolveMemberIdentity(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false, exists: false };
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_PROFILE_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret,
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_PROFILE_RESOLVER_PURPOSE }),
      signal: controller.signal,
    }));
    const payload = await response.json().catch(() => null);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    if (!response.ok || payload?.ok !== true || !data || typeof data.member_exists !== "boolean") {
      console.warn({
        event: "member_profile_resolver_failure",
        stage: "member_profile_read",
        failure_class: response.status >= 500 ? "upstream_5xx" : "invalid_response",
        status: response.status,
        duration_ms: Math.max(0, Date.now() - startedAt),
      });
      return { ok: false, exists: false };
    }
    if (data.member_exists !== true) {
      const reason = response.headers.get("x-mmd-line-identity-recovery");
      const review = response.headers.get("x-mmd-identity-authority") === "member-link-review"
        && /^(?:owner_review_required|[a-z_]+_(?:conflict|ambiguous))$/.test(reason || "");
      const signupBlocked = resolverSignupBlocked(response, data);
      return { ok: true, exists: false, member_id: null, profile: null, review, signupBlocked };
    }
    if (typeof data.member_id !== "string" || !data.member_id.trim() || data.member_id.trim().length > 160 ||
        !data.profile || typeof data.profile !== "object" || Array.isArray(data.profile)) {
      console.warn({
        event: "member_profile_resolver_failure",
        stage: "member_profile_read",
        failure_class: "malformed_member_profile",
        status: response.status,
        duration_ms: Math.max(0, Date.now() - startedAt),
      });
      return { ok: false, exists: false };
    }
    return {
      ok: true,
      exists: true,
      member_id: String(data.member_id).trim().slice(0, 160),
      profile: safeMemberProfile(data.profile),
    };
  } catch (error) {
    console.warn({
      event: "member_profile_resolver_failure",
      stage: "member_profile_read",
      failure_class: error?.name === "AbortError" ? "timeout" : "request_failure",
      status: null,
      duration_ms: Math.max(0, Date.now() - startedAt),
    });
    return { ok: false, exists: false };
  } finally {
    clearTimeout(timeout);
  }
}
async function refreshStaleMemberSession(env, session, includeWorlds = false) {
  if (!session || session.member_exists === true && session.member_id && session.member_profile && (!includeWorlds || session.member_profile?.membership_worlds?.schema === "member_worlds_v1" || session.member_profile?.customer_360?.membership_worlds?.schema === "member_worlds_v1")) {
    return { refreshed: false, reason: "session_already_resolved" };
  }
  const lineUserId = String(session?.line_user_id || "").trim();
  if (!lineUserId) return { refreshed: false, reason: "line_identity_missing" };

  const resolved = await resolveMemberIdentity(env, lineUserId);
  if (!resolved?.ok) return { refreshed: false, reason: "member_resolver_unavailable" };
  if (resolved.exists !== true || !resolved.member_id || !resolved.profile) {
    if (!session.member_exists && resolved.review) session.identity_recovery_state = "review_required";
    return { refreshed: false, reason: "member_not_found" };
  }

  if (session.member_exists === true && session.member_id && session.member_profile) {
    if (session.member_id !== resolved.member_id) return { refreshed: false, reason: "member_identity_changed" };
    // Schema migration only: never replace existing blocking, expiry or identity.
    const worlds = resolved.profile.membership_worlds || resolved.profile.customer_360?.membership_worlds;
    if (worlds?.schema !== "member_worlds_v1") return { refreshed: false, reason: "worlds_projection_unavailable" };
    session.member_profile.membership_worlds = profileWorlds({ ...session.member_profile, membership_worlds: worlds });
    return { refreshed: true, reason: "membership_worlds_projected" };
  }

  if (session.member_id && session.member_id !== resolved.member_id) {
    return { refreshed: false, reason: "member_identity_changed" };
  }
  session.member_exists = true;
  delete session.identity_recovery_state;
  session.member_id = resolved.member_id;
  session.member_profile = resolved.profile;
  session.pending_identity_id = null;
  session.renewal_flow_status = "identity_linked";
  console.info({
    event: "liff_stale_member_session_recovered",
    component: "member-pages-worker",
    source: "member_profile_resolver",
    access_mutated: false,
  });
  return { refreshed: true, reason: "member_recovered" };
}

async function resolveExistingMember(env, lineUserId, { forSignup = false } = {}) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false, exists: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret,
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_RESOLVER_PURPOSE }),
      signal: controller.signal,
    }));
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.ok === false) return { ok: false, exists: false };
    const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
    if (typeof data.member_exists !== "boolean") return { ok: false, exists: false };
    if (forSignup && (payload.ok !== true || data !== payload.data || Array.isArray(data)
      || resolverSignupBlocked(response, data))) return { ok: false, exists: false };
    return { ok: true, exists: data.member_exists };
  } catch {
    return { ok: false, exists: false };
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveMemberProfile(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_PROFILE_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret,
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_PROFILE_RESOLVER_PURPOSE }),
      signal: controller.signal,
    }));
    const payload = await response.json().catch(() => null);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    if (!response.ok || payload?.ok === false || data?.member_exists !== true || !data.member_id || !data.profile) return { ok: false };
    return { ok: true, member_id: String(data.member_id).trim().slice(0, 160), profile: safeMemberProfile(data.profile) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}

async function getOrCreatePendingIdentity(env, identityKey) {
  const key = `liff:pending:${identityKey}`;
  const existing = await env.LIFF_IDENTITY_KV.get(key, "json");
  if (existing?.pending_identity_id) return existing;
  const record = { pending_identity_id: `pid_${identityKey.slice(0, 18)}`, state: "pending_identity", created_at: new Date().toISOString() };
  await env.LIFF_IDENTITY_KV.put(key, JSON.stringify(record));
  return record;
}

async function issueSession(env, data) {
  const token = randomToken(32);
  const hash = await keyedDigest(env, `session:${token}`);
  const now = Date.now();
  const session = { ...data, session_id: crypto.randomUUID(), issued_at: now, expires_at: now + SESSION_TTL_SECONDS * 1000, rotation: 0 };
  return { token, hash, session };
}

async function authenticateAndRotate(request, env) {
  // Short sessions rotate only while active. A separate atomic device credential
  // can restore a fresh 30-minute session for up to 30 absolute days.
  let auth = await authenticateSession(request, env);
  if (!auth.ok) {
    if (!cookieValue(request, REMEMBERED_LOGIN_COOKIE)) return auth;
    const restored = await restoreRememberedLogin(request, env);
    if (!restored.ok) return restored;
    auth = { ok: true, session: restored.session, key: "" };
  }
  const newToken = randomToken(32);
  const newHash = await keyedDigest(env, `session:${newToken}`);
  auth.session.rotation = Number(auth.session.rotation || 0) + 1;
  auth.session.expires_at = Date.now() + SESSION_TTL_SECONDS * 1000;
  return { ok: true, session: auth.session, key: auth.key, newToken, newHash };
}

async function authenticateSession(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return authFailure("LIFF_SESSION_REQUIRED", "Authenticated LIFF session required.");
  const hash = await keyedDigest(env, `session:${token}`);
  const key = `liff:session:${hash}`;
  const session = await env.LIFF_IDENTITY_KV.get(key, "json");
  if (!session || Number(session.expires_at || 0) <= Date.now()) {
    if (session) await env.LIFF_IDENTITY_KV.delete(key);
    return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  }
  return { ok: true, session, key };
}

async function saveSession(env, hash, session, ttl) {
  await env.LIFF_IDENTITY_KV.put(`liff:session:${hash}`, JSON.stringify(session), { expirationTtl: ttl });
}

class RememberedLoginStorageError extends Error {}

async function rememberedLoginRecord(env, token, method, body) {
  const namespace = env.LIFF_REMEMBERED_LOGIN_DEVICE;
  if (!namespace?.idFromName || !namespace?.get) throw new RememberedLoginStorageError("remembered_login_binding_missing");
  const hash = await keyedDigest(env, `remember:${token}`);
  const stub = namespace.get(namespace.idFromName(hash));
  let response;
  try {
    response = await stub.fetch(new Request("https://remembered-login.internal/credential", {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }));
  } catch {
    throw new RememberedLoginStorageError("remembered_login_storage_failed");
  }
  if (response.status >= 500) throw new RememberedLoginStorageError("remembered_login_storage_failed");
  return response.json().catch(() => null);
}

async function issueOrReuseRememberedLogin(request, env, session) {
  const currentToken = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  if (session.member_exists !== true) {
    if (currentToken && env.LIFF_REMEMBERED_LOGIN_DEVICE?.idFromName) await rememberedLoginRecord(env, currentToken, "DELETE");
    else if (currentToken) throw new RememberedLoginStorageError("remembered_login_binding_missing");
    return null;
  }
  if (!env.LIFF_REMEMBERED_LOGIN_DEVICE?.idFromName || !env.LIFF_REMEMBERED_LOGIN_DEVICE?.get) {
    if (currentToken) throw new RememberedLoginStorageError("remembered_login_binding_missing");
    return null;
  }
  if (currentToken) {
    const current = await rememberedLoginRecord(env, currentToken, "GET");
    if (current?.ok && current.data?.line_user_id === session.line_user_id && Number(current.data.expires_at) > Date.now()) {
      return { token: currentToken, expires_at: current.data.expires_at };
    }
    if (current?.ok) await rememberedLoginRecord(env, currentToken, "DELETE");
  }
  const token = randomToken(32);
  const issued_at = Date.now();
  const expires_at = issued_at + REMEMBERED_LOGIN_TTL_SECONDS * 1000;
  const record = {
    version: 1,
    line_user_id: String(session.line_user_id || ""),
    identity_key: String(session.identity_key || ""),
    gateway_record_id: String(session.gateway_record_id || "").slice(0, 160),
    issued_at,
    expires_at,
  };
  const saved = await rememberedLoginRecord(env, token, "PUT", record);
  if (!saved?.ok) throw new RememberedLoginStorageError("remembered_login_storage_failed");
  return { token, expires_at };
}

async function restoreRememberedLogin(request, env) {
  const token = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  if (!token) return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  let saved;
  try {
    saved = await rememberedLoginRecord(env, token, "GET");
  } catch {
    return { ok: false, response: unavailable("REMEMBERED_LOGIN_STORAGE_UNAVAILABLE") };
  }
  const record = saved?.data;
  if (!saved?.ok || !record || record.version !== 1 || Number(record.expires_at) <= Date.now()) {
    return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  }
  const member = await resolveMemberIdentity(env, record.line_user_id);
  if (!member.ok) return { ok: false, response: unavailable("MEMBER_RESOLUTION_FAILED") };
  if (!member.exists || !member.member_id || !member.profile) {
    try { await rememberedLoginRecord(env, token, "DELETE"); } catch { /* Access still fails closed. */ }
    return { ok: false, response: json({ ok: false, error: { code: "LIFF_SESSION_INVALID", message: "LIFF session is invalid or expired." } }, 401, { cookies: clearLoginCookies() }) };
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return { ok: false, response: unavailable("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED") };
  const issued = await issueSession(env, {
    line_user_id: record.line_user_id,
    verified_at: new Date(Number(record.issued_at)).toISOString(),
    renewal_flow_status: "identity_linked",
    identity_key: record.identity_key,
    member_exists: true,
    member_id: member.member_id,
    member_profile: member.profile,
    pending_identity_id: null,
    intent: "member_status",
    liff_intent: "status",
    source_channel: "line_liff",
    language: "th",
    hype_decision_status: "not_started",
    hall_audience_context: "unknown",
    model_visibility_mode: "hold_until_selected",
    pricing_lane: "unknown",
    promo_code: "",
    promotion_campaign: "",
    route_after_liff: null,
    next_screen_key: "status_result",
    continuity: null,
    gateway_record_id: record.gateway_record_id || "",
  });
  try {
    await persistGatewayStart(env, gatewayStore, issued.session);
    await recordGatewayDecision(gatewayStore, issued.session);
  } catch (error) {
    return { ok: false, response: gatewayStorageFailure(error) };
  }
  return { ok: true, session: issued.session };
}

export async function handleLogout(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const sessionToken = cookieValue(request, SESSION_COOKIE);
  const rememberedToken = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  try {
    if (sessionToken && env.LIFF_IDENTITY_KV?.delete) {
      const sessionHash = await keyedDigest(env, `session:${sessionToken}`);
      await env.LIFF_IDENTITY_KV.delete(`liff:session:${sessionHash}`);
    }
    if (rememberedToken) await rememberedLoginRecord(env, rememberedToken, "DELETE");
  } catch {
    return unavailable("LIFF_LOGOUT_STORAGE_UNAVAILABLE");
  }
  return json({ ok: true }, 200, { cookies: clearLoginCookies() });
}

async function commitRotatedSession(env, auth) {
  await saveSession(env, auth.newHash, auth.session, SESSION_TTL_SECONDS);
  if (auth.key) await env.LIFF_IDENTITY_KV.delete(auth.key);
}

async function signHallRouteToken(env, payload) {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = await signHmacBase64Url(env, encoded);
  return `${encoded}.${signature}`;
}

export async function createHallRouteToken(env = {}) {
  const now = Date.now();
  const payload = {
    v: 1,
    aud: "hall",
    iat: now,
    exp: now + HALL_TOKEN_TTL_SECONDS * 1000,
    jti: crypto.randomUUID(),
  };
  return { token: await signHallRouteToken(env, payload), payload };
}

export async function verifyHallRouteToken(token, env = {}) {
  const parsed = parseHallRouteToken(token);
  if (!parsed) return { ok: false, code: "HALL_TOKEN_INVALID" };
  if (!await verifyHallRouteSignature(env, parsed.encoded, parsed.signature) || !isValidHallPayload(parsed.payload)) return { ok: false, code: "HALL_TOKEN_INVALID" };
  if (parsed.payload.exp <= Date.now()) return { ok: false, code: "HALL_TOKEN_EXPIRED" };
  const tokenHash = await keyedDigest(env, `hall:${token}`);
  const jtiHash = await keyedDigest(env, `hall-jti:${parsed.payload.jti}`);
  const stored = await env.LIFF_IDENTITY_KV?.get(`liff:hall:${jtiHash}`, "json");
  if (!stored || stored.token_hash !== tokenHash || Number(stored.expires_at || 0) <= Date.now()) return { ok: false, code: "HALL_TOKEN_INVALID" };
  return { ok: true, context: { session_id: stored.session_id, model_visibility_mode: stored.model_visibility_mode } };
}

function parseHallRouteToken(token) {
  const value = String(token || "").trim();
  const parts = value.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(parts[0]));
    return payload && typeof payload === "object" ? { encoded: parts[0], signature: parts[1], payload } : null;
  } catch {
    return null;
  }
}

function isValidHallPayload(payload) {
  return payload.v === 1
    && payload.aud === "hall"
    && Number.isFinite(payload.iat)
    && Number.isFinite(payload.exp)
    && payload.exp > payload.iat
    && payload.exp - payload.iat <= HALL_TOKEN_TTL_SECONDS * 1000 + 1000
    && typeof payload.jti === "string" && /^[0-9a-f-]{36}$/i.test(payload.jti);
}

async function signHmacBase64Url(env, value) {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(value));
  return base64UrlFromBytes(new Uint8Array(signature));
}

async function verifyHallRouteSignature(env, encoded, signature) {
  try {
    return crypto.subtle.verify("HMAC", await hmacKey(env), base64UrlBytes(signature), new TextEncoder().encode(encoded));
  } catch {
    return false;
  }
}

async function persistGatewayStart(env, gatewayStore, session) {
  await persistGatewaySession(env, gatewayStore, session);
}

async function persistGatewaySession(env, gatewayStore, session) {
  const sessionId = String(session.session_id || "").trim();
  if (!sessionId) throw new LiffGatewayStorageError("LIFF_GATEWAY_SESSION_INVALID");
  const mappingHash = await keyedDigest(env, `gateway-record:${sessionId}`);
  const mappingKey = `liff:gateway-record:${mappingHash}`;
  const existing = session.gateway_record_id ? null : await env.LIFF_IDENTITY_KV.get(mappingKey, "json");
  const record = await gatewayStore.upsertSession(gatewaySessionRecord(session), session.gateway_record_id || existing?.record_id || "");
  const recordId = String(record?.record_id || "").trim();
  if (!recordId) throw new LiffGatewayStorageError("LIFF_GATEWAY_STORAGE_MALFORMED");
  session.gateway_record_id = recordId;
  await env.LIFF_IDENTITY_KV.put(mappingKey, JSON.stringify({ record_id: recordId }), { expirationTtl: 60 * 60 * 24 * 30 });
}

async function recordGatewayDecision(gatewayStore, session) {
  await gatewayStore.recordDecision({
    liff_session_id: session.session_id,
    hype_decision_status: session.hype_decision_status,
    hall_audience_context: session.hall_audience_context,
    model_visibility_mode: session.model_visibility_mode,
    pricing_lane: session.pricing_lane,
    route_after_liff: session.route_after_liff,
  });
}

function gatewaySessionRecord(session) {
  return {
    session_id: session.session_id,
    line_user_id: session.line_user_id,
    verified_at: session.verified_at,
    renewal_flow_status: session.renewal_flow_status,
    liff_intent: session.liff_intent,
    source_channel: session.source_channel,
    hype_decision_status: session.hype_decision_status,
    hall_audience_context: session.hall_audience_context,
    model_visibility_mode: session.model_visibility_mode,
    pricing_lane: session.pricing_lane,
    payment_intent_session_id: session.payment_intent_session_id,
    route_after_liff: session.route_after_liff,
    signed_route_token_hash: session.signed_route_token_hash,
    campaign_code: session.campaign_code,
    campaign_claim_id: session.campaign_claim_id,
    promo_code: session.promo_code,
    promo_status: session.promo_status,
  };
}

function fallbackScreen(key) {
  if (key === "audience_select") {
    return {
      key,
      copy: "เพื่อแสดงข้อมูลที่เหมาะกับคุณ HYPE ขอเลือกประเภทการใช้งานก่อนนะครับ",
      actions: [{ id: "choose_audience", label: "เลือกประเภทการใช้งาน", endpoint: "/member/api/liff/audience", method: "POST" }],
    };
  }
  if (key === "signup_package") {
    return {
      key,
      copy: MEMBERSHIP_WELCOME_COPY.signup,
      actions: [{ id: "select_package", label: "เลือกแพ็กเกจ", endpoint: "/member/api/liff/package", method: "POST" }],
    };
  }
  if (key === "hall_route") {
    return {
      key,
      copy: "HYPE จะพาคุณเข้าสู่ Hall และแสดงเฉพาะข้อมูลที่เหมาะกับเส้นทางของคุณครับ",
      actions: [{ id: "open_hall", label: "เข้าสู่ Hall", endpoint: "/member/api/liff/hall-token", method: "POST" }],
    };
  }
  if (key === "manual_review") {
    return {
      key,
      copy: "ข้อมูลบางส่วนยังต้องให้ตรวจสอบก่อน เพื่อให้การดูแลเป็นส่วนตัวและเหมาะสมที่สุดครับ",
      actions: [],
    };
  }
  if (key === "renew_member_lookup") {
    return { key, copy: "ยังยืนยันข้อมูลสมาชิกจาก LINE นี้ไม่ได้ครับ กรุณาติดต่อเปอร์ให้ตรวจการผูกบัญชีก่อนชำระเงินหรือส่งสลิป", actions: [] };
  }
  if (key === "status_result") {
    return { key, copy: "HYPE กำลังดูแลเส้นทางตรวจสอบข้อมูลสมาชิกให้อย่างปลอดภัยครับ", actions: [] };
  }
  if (key === "payment_start") {
    return {
      key,
      copy: "HYPE จะเตรียมขั้นตอนชำระเงินให้หลังเลือกแพ็กเกจครับ",
      actions: [{ id: "start_payment", label: "ไปต่อที่การชำระเงิน", endpoint: "/member/api/liff/payment-intent", method: "POST" }],
    };
  }
  if (key === "payment_unavailable") {
    return {
      key,
      copy: "ขั้นตอนชำระเงินยังไม่พร้อมใช้งานในตอนนี้ครับ",
      actions: [],
    };
  }
  if (key === "session_guard_required") {
    return {
      key,
      copy: "ขั้นตอนนี้ยังไม่พร้อมให้ดำเนินการต่อในตอนนี้ครับ",
      actions: [],
    };
  }
  return {
    key: "start_intent",
    copy: MEMBERSHIP_WELCOME_COPY.welcome,
    actions: [
      { id: "signup", label: "สมัครสมาชิกใหม่", endpoint: "/member/api/liff/intent", method: "POST" },
      { id: "renew", label: "ต่ออายุสมาชิก", endpoint: "/member/api/liff/intent", method: "POST" },
      { id: "status", label: "ตรวจสอบสถานะสมาชิก", endpoint: "/member/api/liff/intent", method: "POST" },
    ],
  };
}

function nextScreenForIntent(intent, memberExists = false) {
  if (["signup", "promo", "hall"].includes(intent)) return "audience_select";
  if (intent === "renew") return "renew_member_lookup";
  if (intent === "continue_payment") return memberExists ? "payment_start" : "renew_member_lookup";
  return "status_result";
}

function applyGatewayIntent(session, intent) {
  session.liff_intent = intent;
  session.hall_audience_context = "unknown";
  session.model_visibility_mode = "hold_until_selected";
  session.pricing_lane = "unknown";
  if (intent === "unknown") {
    session.hype_decision_status = "asking_intent";
    session.route_after_liff = null;
    session.next_screen_key = "start_intent";
    return;
  }
  if (["signup", "promo", "hall"].includes(intent) && session.hall_audience_context === "unknown") {
    session.hype_decision_status = "asking_audience";
    session.route_after_liff = null;
    session.next_screen_key = "audience_select";
    return;
  }
  session.hype_decision_status = "decided";
  session.next_screen_key = nextScreenForIntent(intent, session.member_exists === true);
  session.route_after_liff = intent === "renew" && session.member_exists === true
    ? CANONICAL_MEMBER_ROUTE
    : intent === "continue_payment" && session.member_exists === true
      ? "/member/payments"
      : null;
}

function applyAudience(session, audience) {
  session.hall_audience_context = audience;
  session.model_visibility_mode = audience === "female_view" ? "show_female_profiles" : "show_lgbt_profiles";
  session.pricing_lane = audience === "female_view" ? "believe_member_2999" : "gay_extreme_900";
  session.hype_decision_status = "decided";
  if (session.liff_intent === "hall") {
    session.route_after_liff = "/hall";
    session.next_screen_key = "hall_route";
  } else if (session.liff_intent === "promo") {
    session.route_after_liff = "/member/promotion";
    session.next_screen_key = "signup_package";
  } else {
    session.route_after_liff = CANONICAL_MEMBER_ROUTE;
    session.next_screen_key = "signup_package";
  }
}

function applyManualReview(session) {
  session.hall_audience_context = "manual_review";
  session.model_visibility_mode = "manual_review_only";
  session.pricing_lane = "special_review";
  session.hype_decision_status = "manual_review";
  session.route_after_liff = "manual_review";
  session.next_screen_key = "manual_review";
}

function applyUnknownAudience(session) {
  session.hall_audience_context = "unknown";
  session.model_visibility_mode = "hold_until_selected";
  session.pricing_lane = "unknown";
  session.hype_decision_status = "asking_audience";
  session.route_after_liff = null;
  session.next_screen_key = "audience_select";
}

function invalidatePackageSelection(session) {
  session.selected_package = null;
  session.payment_intent_session_id = null;
  session.payment_binding_status = null;
}

function packageContextForSession(session) {
  return {
    liff_intent: session.liff_intent || "unknown",
    hall_audience_context: session.hall_audience_context || "unknown",
    model_visibility_mode: session.model_visibility_mode || "hold_until_selected",
    pricing_lane: session.pricing_lane || "unknown",
    promo_code: session.promo_code || null,
    hype_decision_status: session.hype_decision_status || "not_started",
  };
}

function selectedPackageForSession(packageRule, session) {
  return {
    ...packageRule,
    context: {
      ...packageContextForSession(session),
      package_code: packageRule.package_code,
      resolved_at: new Date().toISOString(),
    },
  };
}

function samePackageContext(a, b) {
  return a.liff_intent === b.liff_intent
    && a.hall_audience_context === b.hall_audience_context
    && a.model_visibility_mode === b.model_visibility_mode
    && a.pricing_lane === b.pricing_lane
    && a.promo_code === b.promo_code
    && a.hype_decision_status === b.hype_decision_status;
}

export function isSelectedPackageCurrent(selected, currentPackage, session) {
  const context = selected?.context;
  return Boolean(context)
    && context.package_code === selected.package_code
    && samePackageContext(context, packageContextForSession(session))
    && selected.package_code === currentPackage.package_code
    && selected.pricing_lane === currentPackage.pricing_lane
    && selected.amount_thb === currentPackage.amount_thb
    && selected.duration_days === currentPackage.duration_days
    && selected.points_after_verification === currentPackage.points_after_verification
    && selected.requires_manual_review === currentPackage.requires_manual_review;
}

function requiresMemberLookupForProtectedFlow(session) {
  // No approved payments-worker contract currently verifies recoverable payment
  // sessions or member status, so only the internal member resolver can
  // satisfy these protected flows.
  return ["renew", "continue_payment", "status"].includes(session.liff_intent)
    && session.member_exists !== true;
}

function isStatusOnlyFlow(session) {
  return session.liff_intent === "status";
}

function applyMemberLookupRequired(session) {
  invalidatePackageSelection(session);
  session.route_after_liff = null;
  session.next_screen_key = "renew_member_lookup";
}

async function saveMemberLookupRequired(env, gatewayStore, auth) {
  applyMemberLookupRequired(auth.session);
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "MEMBER_LOOKUP_REQUIRED",
    "Member verification is required before this step.",
    409,
  );
}

function applyStatusFlowOnly(session) {
  invalidatePackageSelection(session);
  session.route_after_liff = null;
  session.next_screen_key = "status_result";
}

async function saveStatusFlowOnly(env, gatewayStore, auth) {
  applyStatusFlowOnly(auth.session);
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "STATUS_FLOW_ONLY",
    "This session is limited to member status.",
    409,
  );
}

function isPackageAllowedForSession(packageRule, session) {
  if (!packageRule || typeof packageRule !== "object") return false;
  if (requiresMemberLookupForProtectedFlow(session) || isStatusOnlyFlow(session)) return false;
  if (packageRule.requires_manual_review) return true;
  if (isPrivateSignupPackage(session, packageRule.package_code)) {
    return (packageRule.package_code === "standard" && packageRule.pricing_lane === "standard_1199")
      || (packageRule.package_code === "premium" && packageRule.pricing_lane === "premium_2999");
  }
  if (session.hall_audience_context === "female_view") return packageRule.pricing_lane === "believe_member_2999";
  if (session.hall_audience_context === "lgbt_view") return packageRule.pricing_lane === "gay_extreme_900";
  return ["standard_1199", "premium_2999"].includes(packageRule.pricing_lane) && ["renew", "continue_payment"].includes(session.liff_intent);
}

function isPrivateSignupPackage(session, packageCode) {
  return session.liff_intent === "signup"
    && session.member_exists === false
    && session.hall_audience_context === "unknown"
    && ["standard", "premium"].includes(packageCode);
}

function safePaymentSummary(packageRule) {
  return {
    package_code: packageRule.package_code,
    amount_thb: packageRule.amount_thb,
    duration_days: packageRule.duration_days,
    points_after_verification: packageRule.points_after_verification,
    payment_status: "not_paid",
  };
}

async function safeSessionView(gatewayStore, session) {
  const screen = await resolveScreen(gatewayStore, session.next_screen_key || "start_intent");
  return {
    identity_state: session.member_exists ? "existing_member" : "pending_identity",
    member_resolved: Boolean(session.member_exists),
    pending_identity: !session.member_exists,
    intent: session.intent || "member_status",
    next_screen_key: screen.key,
    screen,
    route_after_liff: session.route_after_liff || null,
    ...(session.payment_binding_status ? { payment_binding_status: session.payment_binding_status } : {}),
    ...(session.recovery_binding ? { recovery_binding: session.recovery_binding } : {}),
    expires_in: SESSION_TTL_SECONDS,
    grants: noGrants(),
  };
}

async function resolveScreen(gatewayStore, screenKey) {
  // Keep the agreed welcome/signup copy and actions server-owned.
  if (screenKey === "start_intent" || screenKey === "signup_package") return fallbackScreen(screenKey);
  try {
    const configured = await gatewayStore.loadScreen(screenKey);
    if (configured) {
      const customerText = [configured.copy, ...(configured.actions || []).flatMap(action => [action.id, action.label, action.endpoint])].join(" ");
      if (classifyMembershipWelcomeIntent(customerText) === "public_package_unavailable") {
        return { key: screenKey, copy: MEMBERSHIP_WELCOME_COPY.publicUnavailable, actions: [] };
      }
      return configured;
    }
  } catch {
    // A missing copy record must never weaken routing or identity decisions.
  }
  return fallbackScreen(screenKey);
}

function requireSameOrigin(request, env) {
  if (!isApprovedOrigin(request, env)) return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
  return null;
}

function rejectUnapprovedOrigin(request, env) {
  const origin = request.headers.get("origin") || "";
  if (origin && !isApprovedOrigin(request, env)) {
    return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
  }
  return null;
}

function isApprovedOrigin(request, env) {
  const origin = request.headers.get("origin") || "";
  if (APPROVED_ORIGINS.has(origin)) return true;
  const url = new URL(request.url);
  if (env?.MY_MMD_QA_MEMBER_SESSION === "true" && env.LINE_LOGIN_CHANNEL_ID === "2012247942"
      && !env.LINE_ID_TOKEN_VERIFIER && env.CARE_BACK_STAGING_MODE !== "synthetic"
      && request.method === "POST" && url.pathname === "/member/api/liff/start"
      && origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" && url.origin === origin) return true;
  if (String(env?.CARE_BACK_STAGING_MODE || "") !== "synthetic") return false;
  return url.hostname.endsWith(".workers.dev") && origin === url.origin;
}

function withLiffCors(request, response, env) {
  const headers = new Headers(response.headers);
  const origin = request.headers.get("origin") || "";
  if (isApprovedOrigin(request, env)) headers.set("access-control-allow-origin", origin);
  else headers.delete("access-control-allow-origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function sessionCookie(value, maxAge) { return hostCookie(SESSION_COOKIE, value, maxAge); }
function rememberedLoginCookie(value, expiresAt) {
  const maxAge = Math.max(0, Math.ceil((Number(expiresAt) - Date.now()) / 1000));
  return hostCookie(REMEMBERED_LOGIN_COOKIE, value, maxAge);
}
function hostCookie(name, value, maxAge) { return `${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`; }
function clearCookie(name) { return `${name}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`; }
function clearLoginCookies() { return [clearCookie(SESSION_COOKIE), clearCookie(REMEMBERED_LOGIN_COOKIE)]; }
function cookieValue(request, name) {
  const cookie = request.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return exactToken(rest.join("="));
  }
  return "";
}

function hasFoundationBindings(env) { return Boolean(env.LIFF_IDENTITY_KV && env.MEMBER_STATUS_RESOLVER?.fetch && hasMemberResolverSecret(env) && env.LINE_LOGIN_CHANNEL_ID && env.LIFF_SESSION_SECRET); }
function hasMemberResolverSecret(env) { return String(env.MEMBER_STATUS_RESOLVER_SECRET || "").length >= 32; }
function hasAtomicSessionReplayGuard(_env) {
  // A Durable Object or equivalent atomic guard has not been approved for this
  // foundation. Do not enable sensitive Hall handoff by configuration alone.
  return false;
}
function isLiffPrefix(path) { return path === "/member/api/liff" || path.startsWith("/member/api/liff/"); }
function isMmsMemberPrefix(path) { return path === "/member/api/mms" || path.startsWith("/member/api/mms/") || path === "/member/api/liff/mms" || path.startsWith("/member/api/liff/mms/"); }
function hasBrowserIdentityClaims(body) { return BROWSER_IDENTITY_FIELDS.some((key) => Object.prototype.hasOwnProperty.call(body, key)); }
function hasUnexpectedKeys(body, allowed) { return Object.keys(body || {}).some((key) => !allowed.has(key)); }
function normalizeLiffIntent(value) { const intent = String(value || "unknown").trim().toLowerCase(); return LIFF_INTENTS.has(intent) ? intent : "unknown"; }
function normalizeCampaign(value) { return String(value || "").trim().toLowerCase() === CARE_BACK_CAMPAIGN ? CARE_BACK_CAMPAIGN : ""; }
function normalizeAudience(value) { const audience = String(value || "").trim().toLowerCase(); return HALL_AUDIENCES.has(audience) ? audience : ""; }
function normalizePackageCode(value) { const code = String(value || "").trim().toLowerCase(); return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code) ? code : ""; }
function normalizePromoCode(value) { const code = String(value || "").trim().toLowerCase(); return /^[a-z0-9][a-z0-9_-]{0,62}$/.test(code) ? code : ""; }
function normalizePaymentStage(value) { const stage = String(value || "").trim().toLowerCase(); return stage === "membership" || stage === "renewal" ? stage : ""; }
function singleIdToken(body) { if (body.id_token && body.line_id_token) return ""; return exactToken(body.id_token || body.line_id_token); }
function requiresAudience(intent) { return intent === "signup" || intent === "promo" || intent === "hall"; }
function isVisibleHallMode(mode) { return mode === "show_female_profiles" || mode === "show_lgbt_profiles"; }
function normalizeIntent(value) { const intent = String(value || "member_status").trim().toLowerCase(); return new Set(["member_status", "dashboard", "booking_request", "public_access", "hall", "signup"]).has(intent) ? intent : "member_status"; }
function cleanContinuity(value) { const token = String(value || "").trim(); return token && token.length <= 2048 && /^[A-Za-z0-9._~-]+$/.test(token) ? token : null; }
function exactToken(value) { const token = String(value || "").trim(); return token && token.length <= 8192 && /^[A-Za-z0-9._~-]+$/.test(token) ? token : ""; }
function noGrants() { return { membership: false, points: false, payment_status: false, private_access: false }; }

function careBackNoGrants() {
  return {
    payment: false,
    membership: false,
    points: false,
    hall: false,
    black_card: false,
    svip: false,
    booking: false,
    access: false,
  };
}

function validAirtableRecordId(value) {
  const recordId = String(value || "").trim();
  return /^rec[A-Za-z0-9]{14}$/.test(recordId) ? recordId : "";
}

function applyCareBackClaimToSession(session, result = {}) {
  session.campaign_code = "6-years-care-back";
  session.campaign_claim_id = String(result.claim_reference || "");
  session.campaign_claim_record_id = validAirtableRecordId(result.claim_record_id);
  session.campaign_claim_status = String(result.claim_status || "identity_verified");
  session.campaign_review_status = String(result.review_status || "pending");
  session.promo_code = String(result.personal_code || "");
  session.promo_status = String(result.code_status || "draft");
}

function careBackWishEligibility(session = {}) {
  if (!session.member_exists || !session.member_id || !session.identity_key) return "verification_required";
  if (session.liff_intent !== "promo" || session.promotion_campaign !== CARE_BACK_CAMPAIGN) return "not_eligible";
  if (!session.campaign_claim_id || !validAirtableRecordId(session.campaign_claim_record_id)) return "claim_required";
  if (["blocked", "rejected"].includes(session.campaign_claim_status)) return "not_eligible";
  if (["manual_review", "in_review", "blocked"].includes(session.campaign_review_status)) return "manual_review";
  return "wish_available";
}

function normalizeBirthdayWishInput(body) {
  const requestId = String(body.request_id || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{15,127}$/.test(requestId)) {
    return { ok: false, code: "BIRTHDAY_WISH_REQUEST_ID_INVALID", message: "A bounded request_id is required." };
  }
  const wishText = normalizeCustomerText(body.wish_text, 600);
  const wishOption = normalizeCustomerText(body.wish_option, 120);
  if (wishText === null || wishOption === null) {
    return { ok: false, code: "BIRTHDAY_WISH_CONTENT_INVALID", message: "Birthday Wish content is invalid." };
  }
  if (!wishText && !wishOption) {
    return { ok: false, code: "BIRTHDAY_WISH_CONTENT_REQUIRED", message: "Birthday Wish content is required." };
  }
  return { ok: true, requestId, wishText, wishOption };
}

function normalizeCustomerText(value, maxLength) {
  if (value === undefined || value === null || value === "") return "";
  const text = String(value).replace(/\r\n?/g, "\n").trim();
  if (!text || [...text].length > maxLength || /[<>]/.test(text) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return null;
  return text;
}

function birthdayWishDisplay(language) {
  return language === "en"
    ? "MMD has received your birthday wish. Your message is saved privately and will be here when you return."
    : "MMD ได้รับคำอวยพรของคุณแล้วครับ ข้อความนี้ถูกเก็บไว้อย่างเป็นส่วนตัว และจะยังอยู่เมื่อคุณกลับมาอีกครั้ง";
}

function birthdayWishState(wish) {
  if (!wish) return "wish_available";
  if (wish.wish_status === "completed") return "completed";
  if (wish.wish_status === "submitted") return "submitted";
  return "manual_review";
}

function careBackWishResponse(state, wish, claim) {
  const response = { ok: true, state, grants: careBackNoGrants() };
  if (wish) {
    response.wish = {
      text: String(wish.wish_text || ""),
      option: String(wish.wish_option || ""),
      submitted_at: String(wish.submitted_at || ""),
    };
  }
  if (state === "completed") {
    response.final_display = {
      message: String(wish?.public_display_text || birthdayWishDisplay(wish?.language)),
      next_action: "return_to_care_back",
    };
  }
  if (claim) response.claim = safeCareBackClaim(claim);
  return response;
}

function safeMemberProfile(input = {}) { return serializeCustomer360Profile(input); }

function strictMemberCalendarDate(value) {
  const text = String(value || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? text : "";
}

function safeCareBackClaim(input = {}) {
  const code = /^[A-HJ-NP-Z2-9]{6}$/.test(String(input.personal_code || "")) ? String(input.personal_code) : "";
  const codeStatus = ["draft", "active", "expired", "used", "revoked", "invalid"].includes(String(input.code_status))
    ? String(input.code_status)
    : "draft";
  const expiresAt = safeCustomerTimestamp(input.expires_at);
  const discountPercent = Number(input.discount_percent);
  const membershipBenefit = input.membership_benefit?.type === "membership_extension"
    && Number.isInteger(input.membership_benefit?.days)
    && input.membership_benefit.days > 0
    ? {
        type: "membership_extension",
        days: input.membership_benefit.days,
        state: ["pending_application", "renewal_required"].includes(String(input.membership_benefit.state))
          ? String(input.membership_benefit.state)
          : "pending_application",
      }
    : null;
  const pointsPolicy = Number.isInteger(input.points_policy?.rate_thb_per_point)
    && input.points_policy.rate_thb_per_point > 0
    && Number.isInteger(input.points_policy?.renewal_bonus_points)
    && input.points_policy.renewal_bonus_points >= 0
    ? {
        reconciliation_state: ["pending", "manual_review", "verified", "reconciliation_required"].includes(String(input.points_policy.reconciliation_state))
          ? String(input.points_policy.reconciliation_state)
          : "pending",
        rate_thb_per_point: input.points_policy.rate_thb_per_point,
        renewal_bonus_points: input.points_policy.renewal_bonus_points,
        renewal_bonus_state: ["not_offered", "renewal_required", "payment_required", "pending_application", "applied"].includes(String(input.points_policy.renewal_bonus_state))
          ? String(input.points_policy.renewal_bonus_state)
          : "not_offered",
      }
    : null;
  const personalizedBenefits = Array.isArray(input.personalized_benefits)
    ? input.personalized_benefits.map(safePersonalizedBenefit).filter(Boolean).slice(0, 4)
    : [];
  const couponWallet = safeCouponWallet(input.coupon_wallet);
  return {
    campaign_id: "6-years-care-back",
    claim_reference: String(input.claim_reference || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 64),
    claim_status: String(input.claim_status || "identity_verified").slice(0, 32),
    review_status: String(input.review_status || "pending").slice(0, 32),
    personal_code: code,
    code_status: codeStatus,
    expires_at: expiresAt || null,
    discount_percent: Number.isFinite(discountPercent) && discountPercent > 0 && discountPercent <= 100 ? discountPercent : 0,
    coupon_state: ["ready", "wish_required", "renewal_required", "verification_required", "expired", "used", "revoked", "invalid"].includes(String(input.coupon_state))
      ? String(input.coupon_state)
      : "verification_required",
    coupon_message: normalizeCustomerText(input.coupon_message, 220) || "คูปองส่วนตัวจะพร้อมใช้หลัง MMD ยืนยันสิทธิ์เรียบร้อยแล้วครับ",
    membership_benefit: membershipBenefit,
    points_policy: pointsPolicy,
    personalized_benefits: personalizedBenefits,
    coupon_wallet: couponWallet,
    wish_submitted: Boolean(input.wish_submitted),
    campaign_phase: ["birthday", "continuation", "legacy"].includes(String(input.campaign_phase))
      ? String(input.campaign_phase)
      : null,
    campaign_phase_ends_at: safeCustomerTimestamp(input.campaign_phase_ends_at) || null,
    resumed: Boolean(input.resumed),
    single_use: true,
    benefit_state: codeStatus === "active" ? "coupon_ready" : "benefit_pending",
    message: codeStatus === "active"
      ? "คูปองส่วนตัวพร้อมใช้กับบริการที่ร่วมรายการ 1 ครั้ง ภายในระยะเวลาที่ระบุครับ"
      : "MMD จะอัปเดตสิทธิ์ตามสถานะสมาชิกและการยืนยันที่เกี่ยวข้องครับ",
  };
}

function safePersonalizedBenefit(input = {}) {
  const type = String(input.type || "");
  const unit = String(input.unit || "");
  const value = Number(input.value);
  const allowed = {
    membership_extension: "days",
    points_bonus: "points",
    personal_coupon: "percent",
  };
  if (!allowed[type] || allowed[type] !== unit || !Number.isInteger(value) || value <= 0 || value > 10000) return null;
  return { type, value, unit, state: String(input.state || "pending").replace(/[^a-z_]/g, "").slice(0, 32) || "pending" };
}

function safeCouponWallet(input = {}) {
  const status = ["ready", "wish_required", "renewal_required", "verification_required", "expired", "used", "revoked", "invalid"]
    .includes(String(input.status)) ? String(input.status) : "verification_required";
  const code = /^[A-HJ-NP-Z2-9]{6}$/.test(String(input.code || "")) ? String(input.code) : "";
  const percent = Number(input.discount_percent);
  return {
    status,
    code,
    discount_percent: code && Number.isFinite(percent) && percent > 0 && percent <= 100 ? percent : 0,
    expires_at: code ? safeCustomerTimestamp(input.expires_at) || null : null,
    single_use: true,
  };
}

function safeCustomerTimestamp(value) {
  const raw = String(value || "").trim();
  const parsed = Date.parse(raw);
  return raw && Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}

async function keyedDigest(env, value) {
  const digest = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hmacKey(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(String(env.LIFF_SESSION_SECRET)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
function randomToken(bytes = 32) { const out = new Uint8Array(bytes); crypto.getRandomValues(out); return [...out].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
async function readJson(request) {
  const parsed = await readBoundedJsonObject(request, PUBLIC_JSON_BODY_MAX_BYTES);
  if (parsed.ok) return { ok: true, body: parsed.value };
  return {
    ok: false,
    response: json({ ok: false, error: { code: parsed.code, message: parsed.message } }, parsed.status),
  };
}
function normalizePath(pathname) { return pathname.toLowerCase().replace(/\/{2,}/g, "/"); }
function browserIdentityRejected() { return json({ ok: false, error: { code: "BROWSER_IDENTITY_REJECTED", message: "Browser-supplied identity fields are not accepted." } }, 400); }
function unavailable(code) { return json({ ok: false, error: { code, message: "LIFF identity foundation is not configured." } }, 503); }
function gatewayStorageFailure(error) {
  const code = error instanceof LiffGatewayStorageError ? error.code : "LIFF_GATEWAY_STORAGE_UNAVAILABLE";
  return json({ ok: false, error: { code, message: "LIFF session storage is temporarily unavailable." } }, 503);
}
function membershipRouteResponse(decision, destination, reasonCode, status = 200, cookies = []) {
  return json({ decision, destination, reason_code: reasonCode }, status, { cookies });
}
async function commitMembershipRoute(env, auth, decision, destination, reasonCode, status) {
  try {
    await commitRotatedSession(env, auth);
  } catch {
    return membershipRouteResponse("fail_closed", null, "session_commit_failed", 503);
  }
  return membershipRouteResponse(decision, destination, reasonCode, status, [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]);
}
async function saveRotatedError(env, auth, code, message, status) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const review = code === "MEMBER_PROFILE_NOT_FOUND" && auth.session.identity_recovery_state === "review_required";
  return json({ ok: false, error: { code, message, ...(review ? { review_required: true } : {}) } }, status, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function saveGatewayStateError(env, gatewayStore, auth, code, message, status) {
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({
    ok: false,
    data: await safeSessionView(gatewayStore, auth.session),
    error: { code, message },
  }, status, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function saveCareBackState(env, auth, state, wish, claim = null) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json(careBackWishResponse(state, wish, claim), 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)],
  });
}
async function saveBirthdayWishError(env, auth, error) {
  const code = error instanceof BirthdayWishStorageError
    ? error.code
    : "BIRTHDAY_WISH_STORAGE_UNAVAILABLE";
  const status = code.endsWith("_CONFLICT") ? 409 : code.endsWith("_INVALID") || code === "BIRTHDAY_WISH_CONTENT_REQUIRED" ? 400 : 503;
  return saveRotatedError(env, auth, code, "Birthday Wish is temporarily unavailable.", status);
}
function methodNotAllowed(methods) { return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: `${methods} required` } }, 405, { headers: { allow: methods } }); }
function authFailure(code, message) { return { ok: false, response: json({ ok: false, error: { code, message } }, 401, { cookies: clearLoginCookies() }) }; }
function apiHeaders(methods = "POST,GET,OPTIONS") {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "access-control-allow-methods": methods,
    "access-control-allow-headers": "content-type",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-mmd-worker": WORKER,
    "x-mmd-version": VERSION,
  };
}
function json(body, status = 200, options = {}) {
  const headers = new Headers({ ...apiHeaders(), ...(options.headers || {}) });
  for (const cookie of options.cookies || []) headers.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function base64UrlEncode(value) { return base64UrlFromBytes(new TextEncoder().encode(value)); }
function base64UrlFromBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(value) { return new TextDecoder().decode(base64UrlBytes(value)); }
function base64UrlBytes(value) {
  const input = String(value || "");
  if (!/^[A-Za-z0-9_-]+$/.test(input)) throw new Error("invalid_base64url");
  const padded = `${input.replace(/-/g, "+").replace(/_/g, "/")}${"=".repeat((4 - input.length % 4) % 4)}`;
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
