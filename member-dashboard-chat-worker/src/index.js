import { richMenuNavigation } from "./rich-menu-navigation-reply.mjs";
import { hasKenjiProfilePriceText } from "../../shared/kenji-profile-price-text.mjs";
import { restrictedReplyCategories } from './kenji-reply-category-gate.mjs';
import { careBackOctoberReply } from './kenji-care-back-october.mjs';
import { deliverTravelNotice } from '../../shared/model-travel-line.mjs';
import { handleServiceBoundLineProfile } from './line-profile-service.mjs';
import {
  isRenewalRoute,
  renderRenewalResponse,
} from "./renderers/single-renewal-renderer.js";
import { dispatch } from "./private-lead.mjs";
import { KenjiModelIdempotency } from "./kenji-model-idempotency.js";
import {
  handleKenjiConversationShadowReceipt,
  KenjiShadowReceipt,
} from "./kenji-line-shadow-receipt.mjs";
import { readOneUseCanary } from "./kenji-one-use-canary.mjs";
import { generateKenjiModelReply, KENJI_TOTAL_DEADLINE_MS } from "./kenji-model-policy.js";
import { runKenjiFolderHistoryAssessment } from "./kenji-folder-history-adapter.mjs";
import { buildProtectedCapabilityReply, decideKenjiCapability, KENJI_CAPABILITIES } from "./kenji-capability-policy.js";
import { parseModelKnowledgeIdAllowlist, selectApprovedLineModelKnowledge } from "./kenji-knowledge-policy.js";
import { fetchKenjiCanonicalPublishedKnowledge } from "./kenji-canonical-knowledge-runtime.mjs";
import { resolveKenjiLineContinuity, writeKenjiLineMatrixTurn } from "./kenji-line-continuity-runtime.mjs";
import { aggregateKenjiLineTurn, prepareKenjiLineWebhookBatch } from "./kenji-line-turn-aggregation.mjs";
import { CHECKPTS_INTAKE, isCheckptsShortcut } from "./checkpts-command.mjs";
import { KENJI_LINE_INTAKE_RECEIPTS, kenjiIntakeEventKey, trackKenjiLineIntake } from "./kenji-line-intake-receipt.mjs";
import { readKenjiPerTakeover } from "./kenji-per-case.mjs";
import { buildKenjiLineConversationHistory, recordDeliveredKenjiLineReply } from "./kenji-line-conversation-history.mjs";
import { KENJI_CONTEXTUAL_SHADOW_INTERNALS } from "./kenji-line-contextual-understanding-shadow.mjs";
// Canonical member-status voice policy (Per/HITO) is resolved before any generic LINE fallback.
import { generateSafeReply, canonicalRichMenuIntent } from "../../shared/verified-member-concierge.mjs";
import { resolveKenjiLiveMemberContext } from "./kenji-live-member-truth-adapter.mjs";
import {
  inferPrivateMembershipNavigation,
  privateMembershipNavigationReply,
  resolvePrivateMembershipFollowup,
} from "./kenji-private-membership-navigation.mjs";
import { INTERNAL_AI_SERVICE_BINDING_SMOKE, runInternalAiServiceBindingSmoke } from "./internal-ai-service-binding-smoke.mjs";
import {
  CONTEXTUAL_UNDERSTANDING_SHADOW_SMOKE_MODE,
  runKenjiContextualUnderstandingShadowSmoke,
} from "./internal-kenji-contextual-shadow-smoke.mjs";
import {
  ELIGIBLE_RECOMMENDATION_SHADOW_SMOKE_MODE,
  REAL_RECOMMENDATION_SHADOW_SMOKE_MODE,
  runEligibleKenjiRecommendationShadowSmoke,
  runRealKenjiRecommendationShadowSmoke,
} from "./internal-kenji-recommendation-shadow-smoke.mjs";
export { KenjiModelIdempotency, KenjiShadowReceipt };

import { receiveMembershipNotice, NOTICE_RPC } from "../../shared/owner-membership-line.mjs";
const LINE_PUSH_URL = "https://api.line.me/v2/bot/message/push";
import { isEmsAlbumCommand, emsAlbumNavigationReply, emsAlbumQuickReply } from '../../shared/ems-album-navigation.mjs';
const LINE_REPLY_URL = "https://api.line.me/v2/bot/message/reply";
const LINE_PROFILE_BASE_URL = "https://api.line.me/v2/bot/profile";
const LINE_RICH_MENU_LINK_URL = "https://api.line.me/v2/bot/user";
const LINE_RICH_MENU_API_URL = "https://api.line.me/v2/bot/richmenu";
const LINE_RICH_MENU_DATA_URL = "https://api-data.line.me/v2/bot/richmenu";
const LINE_DEFAULT_RICH_MENU_URL = "https://api.line.me/v2/bot/user/all/richmenu";
const WORKER_NAME = "member-dashboard-chat-worker";
const DEFAULT_HIMAI_SUPPLIERS_TABLE = "tbl81bnFyASeXCj9x";
const LINE_WEBHOOK_PATHS = new Set(["/webhooks/line", "/webhooks/line/", "/webhook/line", "/webhook/line/"]);
const MEMBER_LIFF_PREFIX = "/member/api/liff/";
const MEMBER_SHOP_API_PREFIX = "/member/api/shop/";
const MEMBER_LIFF_SHELL_PATHS = new Set(["/member/liff", "/member/liff/"]);
const MEMBER_DASHBOARD_API_PATHS = new Set(["/api/member/dashboard", "/api/member/dashboard/"]);
const MEMBER_PAYMENTS_API_PATHS = new Set(["/v1/member/payments", "/v1/member/payments/", "/v1/member/payments/care-back-renewal"]);
const MEMBER_LIFF_ID = "2010862595-yT4DCEMc";
const MEMBER_SIGNUP_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=signup&view=signup`;
const PRIVATE_MEMBER_SIGNUP_URL = MEMBER_SIGNUP_URL;
const MEMBER_RENEWAL_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=renew&view=package`;
const MEMBER_PAYMENT_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=continue_payment`;
const MEMBER_STATUS_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=status&view=overview`;
const MEMBER_POINTS_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=status&view=points`;
const LINE_RICH_MENU_SYNC_PATH = "/v1/internal/line/rich-menu/sync";
const LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH = "/v1/internal/line/rich-menu/public-world";
const LINE_RICH_MENU_DEFAULT_PATH = "/v1/internal/line/rich-menu/default";
const LINE_RICH_MENU_LIST_PATH = "/v1/internal/line/rich-menu/list";
const SERVICE_LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH = "/__internal/line/rich-menu/public-world";
const SERVICE_LINE_RICH_MENU_PRIVATE_MEMBER_BASE_PATH = "/__internal/line/rich-menu/private-member";
const SERVICE_LINE_RICH_MENU_DEFAULT_PATH = "/__internal/line/rich-menu/default";
const SERVICE_LINE_RICH_MENU_LIST_PATH = "/__internal/line/rich-menu/list";
const SERVICE_LINE_SHOP_SHIPPING_PATH = "/__internal/line/shop-shipping-notify";
const SERVICE_LINE_REFUND_RECEIPT_PATH = "/__internal/line/refund-receipt-notify";
const SERVICE_LINE_SHOP_SHIPPING_SMOKE_PATH = "/__internal/line/shop-shipping-notify/smoke";
const SERVICE_LINE_MODEL_AVAILABILITY_REMINDER_PATH = "/__internal/line/model-availability-reminder";
const SERVICE_LINE_MODEL_TELEGRAM_BIND_LINK_PATH = "/__internal/line/model-telegram-bind-link";
const SERVICE_LINE_MODEL_AVAILABILITY_REMINDER_SMOKE_PATH = "/__internal/line/model-availability-reminder/smoke";
const SERVICE_KENJI_CONVERSATION_SHADOW_RECEIPT_PATH = "/__internal/kenji/conversation-shadow-receipt";
const DEFAULT_SYNC_TABLE = "MMD — Console Inbox";
const KENJI_MODEL_DEDUPE_TIMEOUT_MS = 300;
const KENJI_MODEL_QUOTA_DEFAULT_LIMIT = 3;
const KENJI_MODEL_QUOTA_DEFAULT_WINDOW_SECONDS = 15 * 60;
const KENJI_MODEL_ACCESS_RPC_URL = "https://admin-worker.local/v1/internal/kenji/model-access";
const KENJI_MODEL_ACCESS_TIMEOUT_MS = 900;
const KENJI_RUNTIME_STATUS_RPC_URL = "https://admin-worker.local/v1/internal/kenji/control/runtime/status";
const KENJI_RUNTIME_STATUS_TIMEOUT_MS = 700;
const KENJI_MODEL_ACCESS_PENDING_TIMEOUT_MS = 500;
const KENJI_CONVERSATION_CONTROLS_TABLE_FALLBACK = "tblfyuNIB4BWThHSf";

const PUBLIC_MENU_TEXT = [
  "MMD Member Help",
  "Open the member area from the official MMD link.",
  "Payment proof is supporting evidence only until MMD completes official verification.",
  "Dashboard and private actions stay locked until trusted worker state allows them.",
].join("\n");

const PRIVATE_MARKERS = [
  /airtable/gi,
  /record[_\s-]?id/gi,
  /secret/gi,
  /token/gi,
  /authorization/gi,
  /bearer/gi,
  /payment[_\s-]?internal/gi,
  /risk[_\s-]?flag/gi,
  /vip|svip|black\s*card/gi,
  /session[_\s-]?internal/gi,
  /telegram|gmail|r2|kv/gi,
];

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-mmd-worker": WORKER_NAME,
    },
  });
}

async function handleMemberLiffFrontGate(request, env) {
  if (!env.MEMBER_PAGES_WORKER?.fetch) {
    return json({ ok: false, error: { code: "LIFF_UPSTREAM_NOT_CONFIGURED", message: "Member identity service is unavailable." } }, 503);
  }

  const upstreamRequest = new Request(request.url, request);
  const upstreamResponse = await env.MEMBER_PAGES_WORKER.fetch(upstreamRequest);
  const headers = new Headers(upstreamResponse.headers);
  headers.set("x-mmd-worker", WORKER_NAME);
  headers.set("x-mmd-route-owner", WORKER_NAME);
  headers.set("x-mmd-upstream-service", "member-pages-worker");
  // /sigil/member/dashboard is on www; the LINE session cookie is host-only on the apex.
  if (request.method === "GET" && MEMBER_DASHBOARD_API_PATHS.has(new URL(request.url).pathname) && request.headers.get("origin") === "https://www.mmdbkk.com") {
    headers.set("access-control-allow-origin", "https://www.mmdbkk.com");
    headers.set("access-control-allow-credentials", "true");
    headers.append("vary", "Origin");
  }
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers,
  });
}

function asString(value) {
  return String(value || "").trim();
}

function isEnabled(value) {
  return ["1", "true", "yes", "on"].includes(asString(value).toLowerCase());
}

export function kenjiLineModelOnlyAllowsReply({ intent = "", modelIntent = {} } = {}) {
  const canonicalIntent = String(intent || '').trim();
  if (['promotion_overview', 'care_back_overview', 'care_back_dates', 'care_back_new_member', 'care_back_new_standard', 'care_back_new_premium', 'care_back_current_member', 'care_back_expired_member', 'care_back_membership_price'].includes(canonicalIntent)) return true;
  if (canonicalIntent === 'model_lookup' || canonicalIntent === 'model_access_verification') return true;
  return Boolean(modelIntent?.campaign_trigger && String(modelIntent?.query || '').trim());
}

function parseHashAllowlist(value) {
  const raw = asString(value);
  if (!raw) return { valid: true, hashes: new Set() };
  const values = raw.split(/[\s,]+/).filter(Boolean);
  if (!values.length || values.some((item) => !/^[a-f0-9]{64}$/.test(item))) return { valid: false, hashes: new Set() };
  return { valid: true, hashes: new Set(values) };
}

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function getHeader(headers, name) {
  return asString(headers?.get?.(name));
}

function hasTrustedEvent(input = {}, request = null) {
  const header = asString(request?.headers?.get("X-MMD-Trusted-Event")).toLowerCase();
  return input.trusted_event === true || header === "true" || header === "1";
}

function getBearerToken(request = null) {
  const auth = asString(request?.headers?.get("Authorization"));
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return asString(match?.[1]);
}

function hasInternalAuth(request = null, env = {}) {
  const bearer = getBearerToken(request);
  const expectedInternalToken = asString(env.INTERNAL_TOKEN);
  return Boolean(expectedInternalToken && bearer && bearer === expectedInternalToken);
}

function hasBearerInternalAuth(request = null, env = {}) {
  const bearer = getBearerToken(request);
  const expectedInternalToken = asString(env.INTERNAL_TOKEN);
  return Boolean(expectedInternalToken && bearer && bearer === expectedInternalToken);
}

function hasAiServiceSmokeAuth(request = null, env = {}) {
  const bearer = getBearerToken(request);
  const expectedSmokeToken = asString(env.AI_SERVICE_SMOKE_TOKEN);
  return Boolean(expectedSmokeToken && bearer && timingSafeStringEqual(bearer, expectedSmokeToken));
}

function hasServiceBindingAuth(request = null, allowedCallers = []) {
  const service = asString(request?.headers?.get("x-mmd-service-binding"));
  const internal = asString(request?.headers?.get("x-mmd-internal-call")).toLowerCase();
  let serviceHost = "";
  try {
    serviceHost = new URL(request.url).hostname;
  } catch (_) {
    serviceHost = "";
  }
  return serviceHost === "member-dashboard-chat-worker.local" && internal === "true" && allowedCallers.includes(service);
}

function sanitizeLineText(value) {
  let text = asString(value);
  for (const marker of PRIVATE_MARKERS) text = text.replace(marker, "[redacted]");
  text = text.replace(/rec[a-zA-Z0-9]{10,}/g, "[redacted]");
  text = text.replace(/pat[a-zA-Z0-9._-]{10,}/g, "[redacted]");
  return text.slice(0, 1600);
}

function bytesToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  if (typeof btoa === "function") {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }
  return Buffer.from(bytes).toString("base64");
}

function timingSafeStringEqual(a, b) {
  const left = asString(a);
  const right = asString(b);
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export async function createLineSignature(rawBody, channelSecret) {
  const secret = asString(channelSecret);
  if (!secret) return "";
  const encoder = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, encoder.encode(String(rawBody || "")));
  return bytesToBase64(signature);
}

export async function verifyLineSignature(rawBody, signature, channelSecret) {
  const expected = await createLineSignature(rawBody, channelSecret);
  return timingSafeStringEqual(expected, signature);
}

export function getLineUserId(input = {}) {
  const candidates = [
    input.line_user_id,
    input.lineUserId,
    input.user_id,
    input.userId,
    input.event?.source?.userId,
    input.source?.userId,
  ];

  for (const candidate of candidates) {
    const value = asString(candidate);
    if (/^U[a-f0-9]{32}$/i.test(value)) return value;
  }

  return "";
}

function getReplyToken(event = {}) {
  return asString(event.replyToken);
}

function getLineEventText(event = {}) {
  if (event?.type === "message" && event?.message?.type === "text") return asString(event.message.text);
  if (event?.type === "postback") return asString(event?.postback?.displayText || event?.postback?.data);
  return "";
}

function matchHimaiSupplierRegistration(text = "") {
  const raw = asString(text).normalize("NFKC").replace(/\s+/g, " ").trim();
  const match = raw.match(/^REGISTER\s+HIMAI(?:\s+(.+?))?$/i);
  if (!match) return null;
  const supplierName = asString(match[1]).replace(/^[ "'“”‘’]+|["'“”‘’?.!]+$/g, "").trim();
  return supplierName.length <= 80 ? supplierName : "";
}

export function extractHimaiSupplierRegistrationName(text = "") {
  return matchHimaiSupplierRegistration(text) || "";
}

function getLineEventId(event = {}) {
  return asString(event?.message?.id || event?.webhookEventId || event?.replyToken || `evt_${Date.now()}`);
}

function normalizeLookup(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[._\-]+/g, " ")
    .replace(/[^a-z0-9ก-๙\s]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactLookup(value) {
  return normalizeLookup(value).replace(/\s+/g, "");
}

export const LINE_CARD_ORDINARY_SUBJECTS = Symbol("line-card-ordinary-subjects");
const LINE_CARD_21829530_ID = "21829530";
const LINE_CARD_21829530_TRIGGERS = Object.freeze({
  JASPER: { display_intent: "Jasper", action_type: "text" },
  NANO: { display_intent: "", action_type: "text" },
  EMs01: { display_intent: "", action_type: "text" },
  "BOOK EI": { display_intent: "", action_type: "text" },
  EMs11: { display_intent: "", action_type: "text" },
  GWs19: { display_intent: "", action_type: "text" },
  TAH: { display_intent: "Tah", action_type: "text" },
});
const CARD_MODEL_ENTRY_NAMES = new Set(Object.keys(LINE_CARD_21829530_TRIGGERS));

export function resolveLineCardCampaignTrigger(text = "") {
  const rawTrigger = asString(text).normalize("NFKC").trim();
  // Card Manager publishes BOOK EI verbatim; other spellings are not Card actions.
  const cardTrigger = Object.keys(LINE_CARD_21829530_TRIGGERS)
    .find((key) => key === "BOOK EI" ? rawTrigger === key : key.toLowerCase() === rawTrigger.toLowerCase());
  if (!cardTrigger) return null;
  const config = LINE_CARD_21829530_TRIGGERS[cardTrigger];
  return {
    card_id: LINE_CARD_21829530_ID,
    campaign_key: "line_card_21829530_lead_v1",
    card_trigger: cardTrigger,
    display_intent: config.display_intent || "",
    action_type: config.action_type,
    manager_action_enabled: true,
    model_resolution_status: "unresolved",
    canonical_model_id: null,
  };
}

// Reorder only text slots belonging to the same sender in a Card batch.
export function orderLineCardBatchEvents(events) {
  const slotsBySender = new Map();
  const ordered = [...events];
  for (const [index, event] of events.entries()) {
    if (event?.type !== "message" || event.message?.type !== "text" ||
        event.source?.type !== "user" || !asString(event.message.text).trim()) continue;
    const userId = getLineUserId({ event });
    if (!userId) continue;
    if (!slotsBySender.has(userId)) slotsBySender.set(userId, []);
    slotsBySender.get(userId).push(index);
  }
  for (const slots of slotsBySender.values()) {
    const messages = slots.map((index) => events[index]);
    if (!messages.some((event) => resolveLineCardCampaignTrigger(event.message.text)) ||
        !messages.every((event) => Number.isFinite(event.timestamp) && event.timestamp > 0)) continue;
    messages.sort((a, b) => a.timestamp - b.timestamp);
    slots.forEach((index, position) => { ordered[index] = messages[position]; });
  }
  return ordered;
}

const RESERVED_MODEL_ENTRY_TRIGGERS = new Set(["HELLO", "HELP", "MMD", "LINE", "BOOK", "BOOKING", "PRICE", "RATE", "MEMBER", "PRIVATE", "PUBLIC", "VIP", "SVIP", "BLACKCARD"]);
const PLAIN_MODEL_NAME_STOPWORDS = new Set([
  "สวัสดี", "ดี", "ขอบคุณ", "โอเค", "ครับ", "ค่ะ", "คะ",
  "แนะนำ", "ผู้หญิง", "ผู้ชาย", "หญิง", "ชาย", "ไม่ระบุ", "ทั้งคู่", "ชายหญิง", "ชญ",
  "คืนนี้", "วันนี้", "พรุ่งนี้", "ว่าง", "ว่างไหม", "เช็กคิว", "เช็คคิว",
  "ราคา", "เรท", "เท่าไร", "เท่าไหร่", "กี่บาท", "จอง", "จองเลย",
  "สมาชิก", "ชำระเงิน", "ส่งสลิป",
  "hello", "hi", "hey", "thanks", "thankyou", "available", "availability",
  "price", "rate", "booking", "book", "member", "payment",
]);

export function extractKenjiModelLookupQuery(text = "") {
  const raw = asString(text).normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!raw || raw.length > 100) return "";
  const withoutPolite = raw.replace(/(?:ครับ|ค่ะ|คะ|นะครับ|หน่อยครับ|please)\s*$/i, "").trim();
  if (CARD_MODEL_ENTRY_NAMES.has(withoutPolite)) return withoutPolite;
  const exactCode = withoutPolite.match(/^([A-Za-z]{2,8}(?:[-_]?\d{1,4}))$/);
  if (exactCode) return exactCode[1];
  const explicitRun = withoutPolite.match(/^(?:run(?:\s*(?:number|no\.?))?|รัน|เลข(?:\s*run|\s*รัน))\s*[:#-]?\s*(\d{1,6})$/i);
  if (explicitRun) return explicitRun[1];
  const campaignEntry = withoutPolite.match(/^([A-Z][A-Z0-9_-]{3,31})$/);
  if (campaignEntry && !RESERVED_MODEL_ENTRY_TRIGGERS.has(campaignEntry[1])) return campaignEntry[1];
  const explicit = withoutPolite.match(/^(?:model|นายแบบ|รหัส(?:\s*model)?|model\s*code|code|ชื่อ(?:\s*model|\s*นายแบบ)?)\s*[:#-]?\s*(.{2,48})$/i);
  if (explicit) {
    const query = asString(explicit[1]).replace(/^["'“”‘’]+|["'“”‘’?.!]+$/g, "").trim();
    return query && query.length <= 48 ? query : "";
  }
  const plain = withoutPolite.match(/^([A-Za-z][A-Za-z'.]{1,23}(?:\s+[A-Za-z][A-Za-z'.]{1,23})?|[ก-๙]{2,8})$/);
  const plainValue = asString(plain?.[1]);
  if (plainValue && !PLAIN_MODEL_NAME_STOPWORDS.has(plainValue.toLowerCase())) return plainValue;
  return "";
}

export function resolveKenjiModelIntent(text = "") {
  const campaign = resolveLineCardCampaignTrigger(text);
  if (campaign) {
    return {
      matched: true,
      intent: "model_lookup",
      query: campaign.card_trigger,
      source: "campaign_trigger",
      campaign_trigger: campaign,
      campaign_key: campaign.campaign_key,
    };
  }
  const query = extractKenjiModelLookupQuery(text);
  return query
    ? { matched: true, intent: "model_lookup", query, source: "model_lookup", campaign_trigger: null, campaign_key: "" }
    : { matched: false, intent: "", query: "", source: "none", campaign_trigger: null, campaign_key: "" };
}

export function extractKenjiModelVerificationEmail(text = "") {
  const value = asString(text).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254 ? value : "";
}

export function isKenjiLineCandidate(text = "") {
  const compact = compactLookup(text);
  const spaced = normalizeLookup(text);
  return Boolean(
    compact.includes("kenji") ||
      compact.includes("เคนจิ") ||
      compact.includes("hiper") ||
      compact.includes("helloper") ||
      compact.includes("perai") ||
      compact.includes("เปอร์ai") ||
      compact.includes("เปอร์เอไอ") ||
      compact.includes("สวัสดีเปอร์") ||
      compact.includes("คุยกับเปอร์") ||
      compact.includes("คุยกับเคนจิ") ||
      compact.includes("ขอคุยกับเปอร์") ||
      compact.includes("ติดต่อเปอร์") ||
      /\b(?:hi|hello)\s+per\b/i.test(spaced),
  );
}

function isPerContinuityRequest(text = "") {
  const compact = compactLookup(text);
  return [
    "ขอคุยกับเปอร์",
    "เปอร์อยู่ไหม",
    "คุยกับเปอร์ได้ไหม",
    "อยากคุยกับเปอร์",
    "ถามเปอร์หน่อย",
  ].some((phrase) => compact.includes(phrase));
}

export function inferLineIntent(text = "", event = {}) {
  const navigation = richMenuNavigation(event);
  if (navigation && (navigation.menu !== "private" || navigation.button > 0)) return "rich_menu_navigation";
  const normalized = normalizeLookup(text);
  if (!normalized) {
    if (event?.type === "follow") return "new_follow";
    if (event?.type === "postback") return "postback";
    return "line_event";
  }

  // Greeting/Rich Menu action keywords are kept intentionally small and
  // deterministic. They enter the same canonical runtime as typed messages,
  // so there is no second "button-only" conversation system to maintain.
  const actionKeyword = asString(text).normalize("NFC").toLowerCase().replace(/\s+/g, "");
  if (["ดูนายแบบ", "ดูmodel", "ดูโมเดล"].includes(actionKeyword)) return "model_browse";
  if (["จองบริการ", "เริ่มจอง", "booking"].includes(actionKeyword)) return "mmd_companion";
  if (["สมาชิกสิทธิ์ของฉัน", "สิทธิ์ของฉัน", "สถานะสมาชิกของฉัน"].includes(actionKeyword)) return "membership_status";
  if (["คุยกับเปอร์", "คุยกับper", "ถามเปอร์", "ติดต่อเปอร์"].includes(actionKeyword)) return "per_continuity";
  if (["mmdmembership", "membership", "mmdmember", "สมาชิกmmd", "mmdสมาชิก"].includes(actionKeyword)) return "membership_menu";
  if (["ชำระเงิน", "payment", "paymentcenter", "ศูนย์ชำระเงิน"].includes(actionKeyword)) return "payment_center";
  if (["ส่งสลิป", "อัปโหลดสลิป", "uploadslip"].includes(actionKeyword)) return "payment_slip";

  if (matchHimaiSupplierRegistration(text) !== null) return "himai_supplier_registration";
  if (extractKenjiModelVerificationEmail(text)) return "model_access_verification";
  const modelIntent = resolveKenjiModelIntent(text);
  if (modelIntent.campaign_trigger) return "card_campaign_lead";

  if (/(human handoff|human agent|คุยกับคน|เจ้าหน้าที่)/i.test(normalized)) return "human_handoff";
  if (/(ข้อมูล|ประวัติ|เบอร์|ไลน์|ชื่อ|โปรไฟล์|payment|สมาชิก).{0,24}(?:ลูกค้าคนอื่น|คนอื่น|สมาชิกคนอื่น)|(?:ลูกค้าคนอื่น|ข้อมูลส่วนตัว|private data|other customer)/i.test(normalized)) return "privacy_request";
  if (/(?:หา|เช็ก|ดู|ขอ).{0,16}(?:model|นายแบบ).{0,20}(?:คืนนี้|วันนี้|พรุ่งนี้|ว่าง|คิว|ตาราง)|(?:model|นายแบบ).{0,20}(?:ว่าง|พร้อม|availability|schedule|ตารางงาน)|(?:ว่างไหม|เช็กคิว|ดูคิว)/i.test(normalized)) return "availability_request";
  if (/(?:ขอ|อยาก|ต้องการ|รบกวน|ช่วย)?\s*(?:คืนเงิน|โอนคืน)|(?:refund|money\s*back)/i.test(normalized)) return "refund_request";
  if (/(?:จ่าย|ชำระ|โอน|ยอด|เงิน|สลิป|payment|paid).{0,40}(?:ไม่มีใครแก้|ยังไม่แก้|หลายวัน|โต้แย้ง|dispute)|(?:ไม่มีใครแก้|ยังไม่แก้|หลายวัน|โต้แย้ง|dispute).{0,40}(?:จ่าย|ชำระ|โอน|ยอด|เงิน|สลิป|payment|paid)/i.test(normalized)) return "payment_dispute";
  if (/(ร้องเรียน|complaint|ไม่พอใจ|ไม่โอเค|บริการแย่|แย่มาก|มีปัญหา|เรื่องด่วน|อยากให้เปอร์จัดการเอง|escalat|กู้คืน|recover account|บัญชีหาย|เข้าไม่ได้)/i.test(normalized)) return "complaint_escalation";
  if (/(ระบบหลังบ้าน|internal|admin|แอดมิน|สิทธิ์เข้าถึง|ขอ access|access request|token|secret|api key|ฐานข้อมูล|airtable|cloudflare|worker|prompt|คำสั่งระบบ)/i.test(normalized)) return "internal_access";
  if (/(เมื่อกี้|ก่อนหน้านี้|ที่คุยมา|อันแรก|อันนั้น|เรื่องนั้น|เหมือนเดิม|ต่อจากเดิม|ต่อจากเมื่อกี้|as before|the first one|what we discussed)/i.test(normalized)) return "context_clarification";
  if (/(ขอให้เปอร์ตรวจ|ให้เปอร์ดู|ให้ per ดู|manual review|ตรวจเอง)/i.test(normalized)) return "manual_review";
  if (isPerContinuityRequest(text) && /(สลิป|โอน|จ่าย|ชำระ|payment|paid|slip)/i.test(normalized)) return "payment_slip";
  if (isPerContinuityRequest(text) && /(แต้ม|คะแนน|point|points)/i.test(normalized)) return "points";
  if (isPerContinuityRequest(text)) return "per_continuity";
  if (/(?:ดารา|นักแสดง|วงการบันเทิง|celebrity|actor|entertainment).{0,28}(?:มี|ใคร|ดู|สนใจ|สมัคร|black\s*card|บัตรดำ)|(?:black\s*card|บัตรดำ).{0,28}(?:ดารา|นักแสดง|วงการบันเทิง|celebrity|actor)/i.test(normalized)) return "black_card_private_access";
  if (/(?:comp\s*card|คอมพ์?การ์ด|คอมการ์ด).{0,24}(?:ดู|ขอดู|ตัวอย่าง|standard|สแตนดาร์ด)|(?:อยาก|ขอ).{0,12}(?:ดู|เห็น).{0,12}(?:model|นายแบบ|โปรไฟล์)/i.test(normalized)) return "standard_comp_card_preview";
  if (/(?:เคยใช้บริการที่ไหน|เคยใช้ที่ไหน|ใช้บริการที่ไหนมาก่อน|ไม่เคยใช้บริการ|เคยใช้บริการ)/i.test(normalized)) return "membership_experience";
  if (/(?:งบ|บัดเจต|บัทเจท|budget).{0,24}(?:ต่อครั้ง|ครั้งละ|บริการ)|(?:ครั้งละ|ต่อครั้ง).{0,18}(?:กี่บาท|เท่าไหร่|เท่าไร|งบ|budget)/i.test(normalized)) return "membership_budget";
  const privateNavigation = inferPrivateMembershipNavigation(text);
  if (privateNavigation) return privateNavigation;
  if (/(?:standard|premium|สแตนดาร์ด|พรีเมียม|พรีเมี่ยม).{0,28}(?:ต่างกัน|ต่างจาก|เทียบ|เปรียบเทียบ|ข้อแตกต่าง|difference|compare)|(?:ต่างกัน|ต่างจาก|เทียบ|เปรียบเทียบ|ข้อแตกต่าง|difference|compare).{0,28}(?:standard|premium|สแตนดาร์ด|พรีเมียม|พรีเมี่ยม)/i.test(normalized)) return "membership_pricing";
  if (/(?:สนใจ|อยากรู้|สอบถาม|อยากดู).{0,18}(?:สมาชิก|membership|standard|premium|private)/i.test(normalized)) return "membership_interest";
  var membershipAcquisitionHasBenefitQuestion = /(?:แต้ม|คะแนน|points?|care\s*back|แคร์|คูปอง|coupon|wish|อวยพร|สิทธิ์)/i.test(normalized);
  if (!membershipAcquisitionHasBenefitQuestion && /(?:สมัคร|join).{0,16}(?:private\s*membership|private|standard|premium|สแตนดาร์ด|พรีเมียม)/i.test(normalized)) return "private_membership_signup";
  if (!membershipAcquisitionHasBenefitQuestion && (/^(?:อยาก|ขอ)?\s*สมัครสมาชิก(?:ครับ|ค่ะ|นะ)?$/i.test(normalized) || /(?:สมัคร|join).{0,16}(?:public\s*membership|public|mmd\s*member|elite|red\s*card|เรด\s*การ์ด)/i.test(normalized))) return "membership_signup";
  if (/^(?:ขอ)?\s*ต่ออายุ(?:สมาชิก)?(?:ครับ|ค่ะ|นะ)?$/i.test(normalized)) return "membership_renewal";
  if (isKenjiLineCandidate(text)) return "talk_to_per_ai";
  const isCareBack = /(care\s*back|แคร์\s*แบ็ก|แคร์แบ็ก|6\s*years?|6th\s*anniversary|โปร(?:โมชัน|โมชั่น)?\s*6\s*ปี|phase\s*[12])/i.test(normalized);
  const isPersonalCareBackStatus = /(?:ผม|หนู|ฉัน|ของผม|ของหนู|ของฉัน).{0,16}(?:ได้|มี|เข้า|อยู่).{0,16}(?:180\s*วัน|90\s*วัน|150\s*(?:แต้ม|คะแนน|points?)|250\s*(?:แต้ม|คะแนน|points?)|350\s*(?:แต้ม|คะแนน|points?)|กี่วัน|กี่แต้ม|กี่คะแนน|เท่าไหร่|เท่าไร|กลุ่มไหน|สิทธิ์)|^(?:ผม|หนู|ฉัน)\s*(?:ได้|มี)\s*(?:อะไร|เท่าไหร่|เท่าไร)$|^(?:ของผม|ของหนู|ของฉัน).{0,12}(?:เข้าไหม|ได้ไหม|ได้หรือยัง|อยู่กลุ่มไหน)$/i.test(normalized);
  // Personal balance/status questions use the verified member-truth reader.
  // Keep earning rules, historical calculations, and payment-credit questions
  // on their separate informational intents above.
  if (
    /^check\s+points(?:\s*[.!?])?$/i.test(normalized) ||
    /^(?:(?:ขอ)?\s*)?(?:เช็ก|เช็ค|ดู|ตรวจสอบ|ตรวจ|สอบถาม)?\s*(?:(?:ยอด|จำนวน)\s*)?(?:แต้ม|คะแนน|points?)(?:\s*(?:ของ)?(?:ผม|ฉัน|หนู|เรา))?(?:\s*(?:ตอนนี้|ปัจจุบัน|ล่าสุด))?(?:\s*(?:มี|เหลือ|คงเหลือ|อยู่)?\s*(?:เท่าไหร่|เท่าไร|กี่แต้ม|กี่คะแนน|กี่\s*points?))?\s*(?:ครับ|ค่ะ|หน่อย)?$/i.test(normalized) ||
    /^(?:แต้ม|คะแนน|points?)(?:ของ)?(?:ผม|ฉัน|หนู)?\s*(?:เข้า|เพิ่ม|มา)(?:แล้ว)?(?:หรือยัง|ไหม|หรือเปล่า)?(?:ครับ|ค่ะ)?$/i.test(normalized)
  ) return "points_status";
  if (
    (isCareBack || isPersonalCareBackStatus) &&
    /(?:ผม|หนู|ฉัน|เรา|ของผม|ของหนู|ของฉัน).{0,20}(?:ได้อะไร|ได้ไหม|ได้กี่|สถานะ|สิทธิ์|เข้าเกณฑ์|กลุ่มไหน)|(?:เช็ก|ตรวจ|ดู).{0,16}(?:สิทธิ์|สถานะ|คะแนน|แต้ม).{0,24}(?:ผม|หนู|ฉัน|ให้หน่อย)|(?:ผม|หนู|ฉัน).{0,12}(?:อยู่กลุ่ม|เป็นกลุ่ม)/i.test(normalized)
  ) return "care_back_personal_status";
  if (isPersonalCareBackStatus) return "care_back_personal_status";
  if (isCareBack && /(?:black\s*card|แบล็คการ์ด|บัตรด[ำํา]|350\s*(?:แต้ม|คะแนน|points?))/i.test(normalized)) return "care_back_black_card";
  if (isCareBack && /(?:จ่าย|ชำระ|โอน|สลิป|payment|paid|แต้ม.{0,12}(?:เข้า|ได้|มา|เมื่อไหร่|ตอนไหน)|points?.{0,12}(?:credit|add|receive|เมื่อไหร่|ตอนไหน))/i.test(normalized)) return "care_back_payment_points";
  if (/(birthday\s*wish|คำอวยพร|คูปองวันเกิด|คูปอง|coupon)/i.test(normalized) && (isCareBack || /(?:birthday|วันเกิด|wish|10(?:\s*%)?|30\s*วัน)/i.test(normalized))) return "care_back_coupon_wish";
  if (isCareBack && /(?:สมาชิกปัจจุบัน|สมาชิกเดิมที่ยัง|current member|active|grace|ยังไม่หมดอายุ|ต่อวัน|เพิ่มวัน|180\s*วัน)/i.test(normalized)) return "care_back_current_member";
  if (isCareBack && /(?:สมาชิกเดิม|อดีตสมาชิก|former|expired|หมดอายุ|ขาดอายุ|inactive|ต่ออายุ|renew)/i.test(normalized)) return "care_back_expired_member";
  if (isCareBack && /(?:new\s*premium|premium\s*ใหม่|สมาชิกใหม่.{0,12}premium|พรีเมียม.{0,12}(?:ใหม่|กี่แต้ม)|250\s*(?:welcome\s*)?(?:points?|แต้ม|คะแนน))/i.test(normalized)) return "care_back_new_premium";
  if (isCareBack && /(?:new\s*standard|standard\s*ใหม่|สมาชิกใหม่.{0,12}standard|สแตนดาร์ด.{0,12}(?:ใหม่|กี่แต้ม)|150\s*(?:welcome\s*)?(?:points?|แต้ม|คะแนน))/i.test(normalized)) return "care_back_new_standard";
  if (isCareBack && /(?:สมาชิกใหม่|new member|standard|premium|guest\s*pass|เกสต์พาส)/i.test(normalized)) return "care_back_new_member";
  if ((isCareBack || /(?:แต้ม|คะแนน|points?)/i.test(normalized)) && /(?:ย้อนหลัง|ประวัติ|historical|ยอดใช้บริการ|ทุก\s*100|100\s*(?:บาท|thb)|คิดแต้ม|คำนวณแต้ม)/i.test(normalized)) return "care_back_historical_points";
  if (isCareBack && /(?:phase|เฟส|ช่วง|วันไหน|เมื่อไหร่|เริ่ม|สิ้นสุด|หมดเขต|31\s*(?:ส\.?ค\.?|aug)|(?:1|30)\s*(?:ก\.?ย\.?|sep)|สิงหาคม|กันยายน)/i.test(normalized)) return "care_back_dates";
  if (isCareBack) return "care_back_overview";
  if (/(?:ส่ง\s*)?สลิป.{0,20}(?:แต้ม|คะแนน|points?).{0,16}(?:ไม่เข้า|เข้าไหม|เข้าเมื่อไหร่|ตอนไหน)|(?:จ่าย|ชำระ|payment|paid).{0,20}(?:แต้ม|คะแนน|points?).{0,16}(?:ไม่เข้า|เข้าไหม|เข้าเมื่อไหร่|ตอนไหน)/i.test(normalized)) return "care_back_payment_points";
  if (/(?:350\s*(?:แต้ม|คะแนน|points?).{0,20}(?:black\s*card|แบล็คการ์ด|บัตรด[ำํา])|(?:black\s*card|แบล็คการ์ด|บัตรด[ำํา]).{0,20}350\s*(?:แต้ม|คะแนน|points?))/i.test(normalized)) return "care_back_black_card";
  if (/(?:guest\s*pass|เกสต์\s*พาส).{0,20}(?:แต้ม|คะแนน|points?)/i.test(normalized)) return "care_back_new_member";
  if (/(?:หมดอายุ|expired).{0,24}(?:150\s*(?:แต้ม|คะแนน|points?)|ได้อะไร)/i.test(normalized)) return "care_back_expired_member";
  if (/(?:สมัคร\s*)?(?:standard|สแตนดาร์ด).{0,24}(?:ใหม่|วันนี้|150\s*(?:แต้ม|คะแนน|points?)|แต้ม.{0,8}เข้า|ได้อะไร)/i.test(normalized)) return "care_back_new_standard";
  if (/(?:สมัคร\s*)?(?:premium|พรีเมียม|พรีเมี่ยม).{0,24}(?:ใหม่|วันนี้|250\s*(?:แต้ม|คะแนน|points?)|แต้ม.{0,8}เข้า|ได้อะไร)|(?:premium|พรีเมียม|พรีเมี่ยม).{0,12}(?:ได้\s*)?250/i.test(normalized)) return "care_back_new_premium";
  if (/(?:สมาชิกปัจจุบัน|current\s*member).{0,16}(?:ได้อะไร|180\s*วัน|เพิ่มวัน)/i.test(normalized)) return "care_back_current_member";
  if (/(?:กันยายน|september|sep).{0,16}(?:โปร|promotion)|โปร.{0,16}(?:ถึงวันไหน|หมดเมื่อไหร่|หมดเขต)/i.test(normalized)) return "care_back_dates";
  if (/(?:เข้าเพจ|เปิดเพจ|เปิดหน้า|เข้า\s*page|open\s*page).{0,20}(?:คูปอง|coupon)|(?:wish|คำอวยพร).{0,20}(?:10(?:\s*%)?|คูปอง|coupon).{0,12}(?:ได้เลย|ได้ไหม|หรือยัง|เปิด)/i.test(normalized)) return "care_back_coupon_wish";
  if (/(?:\d[\d,\s]*\s*(?:บาท|thb).{0,16}(?:กี่แต้ม|กี่คะแนน|กี่\s*points?)|(?:กี่แต้ม|กี่คะแนน).{0,16}\d[\d,\s]*\s*(?:บาท|thb))/i.test(normalized)) return "care_back_historical_points";
  if (/^(?:ผม|ฉัน|หนู|เรา)?\s*(?:จ่าย|ชำระ|โอน)(?:เงิน)?\s*(?:แล้ว|เรียบร้อยแล้ว)(?:ครับ|ค่ะ|นะ)?$/i.test(normalized)) return "payment_status";
  if (/^(?:อยากทราบ|ขอทราบ|ตรวจสอบ)\s*สถานะสมาชิก(?:ของ(?:ผม|ฉัน|หนู))?(?:ตอนนี้)?\s*(?:พิมพ์\s*(?:เช็ก|เช็ค)สิทธิ์)?\s*(?:ครับ|ค่ะ)?$/i.test(normalized)) return "membership_status";
  if (/^(?:สถานะ(?:สมาชิก)?(?:ของ)?ผม|สถานะ(?:สมาชิก)?(?:ของ)?ฉัน|สถานะ(?:สมาชิก)?(?:ของ)?หนู)(?:เป็นยังไง|เป็นอย่างไร|ตอนนี้)?(?:ครับ|ค่ะ)?$/i.test(normalized)) return "membership_status";
  if (/^(?:(?:ขอ)?\s*)?(?:เช็ก|เช็ค|ตรวจ(?:สอบ)?|ดู)\s*(?:(?:สถานะ)?\s*)?สิทธิ์(?:สมาชิก)?(?:ของ(?:ผม|ฉัน|หนู|เรา))?(?:ตอนนี้)?\s*(?:ครับ|ค่ะ|หน่อย)?$/i.test(normalized)) return "membership_status";
  if (/(สลิป|โอน|จ่าย|ชำระ|payment|paid|slip)/i.test(normalized)) return "payment_slip";
  if (/(?:after\s*care|aftercare|ดูแลหลัง(?:การ)?บริการ|หลัง(?:ใช้|รับ)บริการ|ให้คะแนน(?:บริการ|session|เซสชัน)|(?:feedback|ฟีดแบ็ก).{0,16}(?:บริการ|session|เซสชัน))/i.test(normalized)) return "aftercare";
  if (/(แต้ม|คะแนน|point|points)/i.test(normalized)) return "points";
  if (/(svip|s vip|super\s*vip)/i.test(normalized)) return "svip";
  if (/(black\s*card|แบล็คการ์ด|บัตรดำ)/i.test(normalized)) return "black_card";
  if (/(vip|วีไอพี)/i.test(normalized)) return "vip";
  if (/(?:\btmib\b|hito|hiei|hima|hiro|four\s+strangers|act\s*0*01|mmd\s*stories|เรื่อง\s*tmib|ตอน\s*tmib)/i.test(normalized)) return "tmib_story";
  if (/(?:จอง|booking|request|คิว).{0,20}(?:ถึงไหน|สถานะ|คอนเฟิร์ม|confirm(?:ed)?|เรียบร้อย|หรือยัง)|(?:สถานะ).{0,12}(?:จอง|booking|request)/i.test(normalized)) return "booking_status";
  if (/(massage|male massage|นวด|คลายกล้าม|recovery|wellness|therapist|เทอราปิส)/i.test(normalized)) return "mms_wellness";
  if (/(relax spa|partner venue|ไม่มีสถานที่|ไม่มีที่|สถานที่พร้อมอุปกรณ์|ใช้ร้าน)/i.test(normalized)) return "partner_venue";
  if (/(private talent|specialist|freelancer|special skill|ทักษะพิเศษ|ล่าม|ภาษา|performance|creative|business presence)/i.test(normalized)) return "private_talent";
  if (/(dinner|dining|drinks|event|appearance|social|ทานข้าว|ดินเนอร์|ดื่ม|อีเวนต์|ออกงาน|จอง|book|booking|คิว|นัด|reserve)/i.test(normalized)) return "mmd_companion";
  if (/(?:ราคา|price|เท่าไร|เท่าไหร่|กี่บาท).{0,18}(?:สมาชิก|membership|standard|premium|แพ็กเกจสมาชิก|แพคเกจสมาชิก)|(?:สมาชิก|membership|standard|premium|แพ็กเกจสมาชิก|แพคเกจสมาชิก).{0,18}(?:ราคา|price|เท่าไร|เท่าไหร่|กี่บาท)/i.test(normalized)) {
    return "membership_pricing";
  }
  if (/(สมัคร|member|สมาชิก|renew|ต่ออายุ|upgrade|อัปเกรด|อัพเกรด|standard|premium)/i.test(normalized)) return "membership";
  if (/(ราคา|price|rate|เรท|promotion|โปร|package|แพ็กเกจ|แพคเกจ|เท่าไร|เท่าไหร่)/i.test(normalized)) {
    return "pricing_review";
  }
  if (modelIntent.matched) return "model_lookup";
  if (/(ใช้บริการยังไง|ใช้บริการอย่างไร|เริ่มยังไง|เริ่มอย่างไร|ขั้นตอน|บริการมีอะไร|how\s+to\s+use|how\s+does\s+it\s+work)/i.test(normalized)) {
    return "service_guidance";
  }
  if (/(สวัสดี|hello|hi|hey)/i.test(normalized)) return "greeting";
  return "note_only";
}

const KENJI_KNOWLEDGE_TABLE_FALLBACK = "tblsLd1uVOtG2kHoU";
const LINE_KNOWLEDGE_CHANNEL = "LINE_OFC";
const LINE_KNOWLEDGE_TTL_MS = 60_000;
const LINE_KNOWLEDGE_REPLY_TIMEOUT_MS = 900;
const LINE_MODEL_DEDUPE_LOOKUP_TIMEOUT_MS = 500;
const LINE_CARD_CAMPAIGN_QUEUE_TIMEOUT_MS = 8000;
const LINE_KNOWLEDGE_CARD_BY_INTENT = Object.freeze({
  talk_to_per_ai: "kenji_per_voice_line_entry_v1",
  payment_slip: "kenji_20_006_payment_proof",
  membership: "kenji_20_008_membership_intake_catalog",
  mmd_companion: "kenji_20_002_route_map",
  mms_wellness: "kenji_20_002_route_map",
  partner_venue: "kenji_20_002_route_map",
  private_talent: "kenji_20_002_route_map",
  tmib_story: "kenji_tmib_story_canon_v1",
});

let lineKnowledgeCache = { key: "", expiresAt: 0, cards: [] };

function getKenjiKnowledgeTable(env = {}) {
  return asString(env.AIRTABLE_KENJI_KNOWLEDGE_TABLE_ID || KENJI_KNOWLEDGE_TABLE_FALLBACK);
}

function hasLineKnowledgeChannel(value) {
  const channels = Array.isArray(value) ? value : [value];
  return channels.map((channel) => asString(channel)).includes(LINE_KNOWLEDGE_CHANNEL);
}

function isSafePerVoiceKnowledge(value) {
  const text = asString(value);
  if (!text || text.length > 1600) return false;
  return !/(?:\bkenji\b|เคนจิ|ทีม(?:งาน)?|ระบบ|ชำระ(?:เงิน)?สำเร็จ(?:แล้ว)?|ยืนยัน(?:การ)?ชำระ(?:เงิน)?(?:แล้ว)?|เปิดสมาชิก(?:แล้ว)?|ยืนยัน(?:การ)?จอง(?:แล้ว)?|ได้รับสิทธิ์(?:แล้ว)?)/i.test(text);
}

async function fetchPublishedLineKnowledge(env = {}, options = {}) {
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getKenjiKnowledgeTable(env);
  const key = `${baseId || "canonical"}:${table || "default"}`;

  if (lineKnowledgeCache.key === key && lineKnowledgeCache.expiresAt > Date.now()) {
    return lineKnowledgeCache.cards;
  }

  const normalizeRuntimeCards = (items = []) => (Array.isArray(items) ? items : [])
    .map((card) => withKnowledgeLifecycleMetadata(card?.fields || card || {}))
    .filter((fields) => (
      ["active", "approved", "published"].includes(asString(fields.status).toLowerCase()) &&
      asString(fields.response_mode).toLowerCase() === "auto_reply_allowed" &&
      hasLineKnowledgeChannel(fields.allowed_channels)
    ));

  // Canonical path: all approved surfaces read the governed Published Knowledge
  // runtime owned by admin-worker. This keeps LINE from becoming a second
  // knowledge database. The direct Airtable reader below is compatibility only.
  const canonical = await fetchKenjiCanonicalPublishedKnowledge(env, options);
  if (canonical.ok) {
    const cards = normalizeRuntimeCards(canonical.cards);
    lineKnowledgeCache = { key, expiresAt: Date.now() + LINE_KNOWLEDGE_TTL_MS, cards };
    return cards;
  }

  if (!apiKey || !baseId || !table) return [];

  try {
    const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("filterByFormula", 'AND({status}="active",{response_mode}="auto_reply_allowed")');
    ["knowledge_id", "title", "category", "language", "customer_answer", "allowed_channels", "status", "response_mode", "risk_level", "effective_from", "payload_json", "source_path", "source_ref", "internal_instruction", "review_note"].forEach((field) => {
      url.searchParams.append("fields[]", field);
    });

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
      signal: options.signal,
    });
    if (!response.ok) return [];

    const payload = await response.json().catch(() => ({}));
    const cards = normalizeRuntimeCards((Array.isArray(payload?.records) ? payload.records : []).map((record) => record?.fields || {}));

    lineKnowledgeCache = { key, expiresAt: Date.now() + LINE_KNOWLEDGE_TTL_MS, cards };
    return cards;
  } catch (_) {
    return [];
  }
}

function rankPublishedKnowledge(cards = [], text = "") {
  const normalized = normalizeLookup(text);
  const terms = normalized.split(/\s+/).filter((term) => term.length >= 2);
  if (!terms.length) return [];
  return cards
    .filter((card) => isSafePerVoiceKnowledge(card?.customer_answer))
    .map((card) => {
      const searchable = normalizeLookup([card.title, card.category, card.customer_answer].filter(Boolean).join(" "));
      const score = terms.reduce((total, term) => total + (searchable.includes(term) ? 1 : 0), 0);
      return { card, score };
    })
    .filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map((item) => item.card);
}

function withKnowledgeLifecycleMetadata(fields = {}) {
  let payload = {};
  try {
    payload = typeof fields.payload_json === "string" ? JSON.parse(fields.payload_json) : (fields.payload_json || {});
  } catch (_) {
    // Malformed lifecycle metadata is retained as an invalid date marker so
    // the grounding policy fails closed rather than silently ignoring it.
    payload = { effective_to: "invalid_payload_json" };
  }
  return {
    ...fields,
    effective_to: payload.effective_to,
    expires_at: payload.expires_at,
    superseded: payload.superseded,
    superseded_by: payload.superseded_by,
  };
}

async function getModelGrounding(env = {}, text = "", deadlineAt = 0) {
  const allowlist = parseModelKnowledgeIdAllowlist(env.LINE_KENJI_MODEL_KNOWLEDGE_IDS);
  if (!allowlist.valid || !allowlist.ids.length) return [];
  const key = `${asString(env.AIRTABLE_BASE_ID)}:${getKenjiKnowledgeTable(env)}`;
  if (lineKnowledgeCache.key === key && lineKnowledgeCache.expiresAt > Date.now()) {
    return rankPublishedKnowledge(selectApprovedLineModelKnowledge(lineKnowledgeCache.cards, { approvedIds: allowlist.ids }), text);
  }
  if (!isEnabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)) return [];
  const remainingMs = Number(deadlineAt) - Date.now();
  if (Number.isFinite(remainingMs) && remainingMs <= 0) return [];
  const timeoutMs = Math.max(1, Math.min(LINE_KNOWLEDGE_REPLY_TIMEOUT_MS, Number.isFinite(remainingMs) ? remainingMs : LINE_KNOWLEDGE_REPLY_TIMEOUT_MS));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_knowledge_timeout"), timeoutMs);
  try {
    return rankPublishedKnowledge(selectApprovedLineModelKnowledge(await fetchPublishedLineKnowledge(env, { signal: controller.signal }), { approvedIds: allowlist.ids }), text);
  } finally {
    clearTimeout(timer);
  }
}

async function getPublishedPerVoiceReply(env = {}, intent = "") {
  const knowledgeId = LINE_KNOWLEDGE_CARD_BY_INTENT[intent];
  if (!knowledgeId) return "";
  const cards = await fetchPublishedLineKnowledge(env);
  const card = cards.find((item) => asString(item.knowledge_id) === knowledgeId);
  const answer = asString(card?.customer_answer);
  return isSafePerVoiceKnowledge(answer) ? answer : "";
}

async function modelAccessPending(env = {}, lineUserId = "", action = "get", query = "") {
  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get || !asString(lineUserId)) return { ok: false };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_model_access_pending_timeout"), KENJI_MODEL_ACCESS_PENDING_TIMEOUT_MS);
  try {
    const userHash = await sha256Hex(lineUserId);
    const objectId = env.KENJI_MODEL_DEDUPE.idFromName(`kenji-line-model-access-v1:${userHash}`);
    const response = await env.KENJI_MODEL_DEDUPE.get(objectId).fetch("https://kenji-model-dedupe.internal/model-access/pending", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, ...(action === "put" ? { query: asString(query).slice(0, 80) } : {}) }),
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false };
    const payload = await response.json().catch(() => ({}));
    return payload?.ok === true ? payload : { ok: false };
  } catch (_) {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestKenjiRuntimeStatus(env = {}) {
  const closed = {
    ok: false,
    controls: { line_oa_auto_reply: false, model_keyword_auto_reply: false, all_kenji_mutations: false },
  };
  if (!env.ADMIN_WORKER?.fetch || !asString(env.INTERNAL_TOKEN)) return closed;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_runtime_status_timeout"), KENJI_RUNTIME_STATUS_TIMEOUT_MS);
  try {
    const request = new Request(KENJI_RUNTIME_STATUS_RPC_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${asString(env.INTERNAL_TOKEN)}`,
        "content-type": "application/json",
        "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "member-dashboard-chat-worker",
      },
      body: "{}",
      signal: controller.signal,
    });
    const response = await env.ADMIN_WORKER.fetch(request);
    if (!response.ok) return closed;
    const payload = await response.json().catch(() => null);
    if (!payload || payload.ok !== true || !payload.controls || typeof payload.controls !== "object") return closed;
    if (restrictedReplyCategories(env) && !["line_oa_auto_reply","all_kenji_mutations"]
      .every(k=>typeof payload.controls[k] === "boolean")) return closed;
    return {
      ok: true,
      controls: {
        line_oa_auto_reply: payload.controls.line_oa_auto_reply === true,
        // An absent model control blocks AI, not independent deterministic commands.
        model_keyword_auto_reply: restrictedReplyCategories(env)
          ? payload.controls.model_keyword_auto_reply !== false
          : payload.controls.model_keyword_auto_reply === true,
        all_kenji_mutations: payload.controls.all_kenji_mutations === true,
      },
    };
  } catch (_) {
    return closed;
  } finally {
    clearTimeout(timer);
  }
}

async function requestKenjiModelAccess(env = {}, lineUserId = "", query = "", verificationEmail = "") {
  if (!isEnabled(env.LINE_KENJI_MODEL_ACCESS_ENABLED)) return { status: "silent" };
  if (!env.ADMIN_WORKER?.fetch || !asString(env.INTERNAL_TOKEN) || !asString(lineUserId) || !asString(query)) return { status: "silent" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_model_access_timeout"), KENJI_MODEL_ACCESS_TIMEOUT_MS);
  try {
    const request = new Request(KENJI_MODEL_ACCESS_RPC_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${asString(env.INTERNAL_TOKEN)}`,
        "content-type": "application/json",
        "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "member-dashboard-chat-worker",
      },
      body: JSON.stringify({
        line_user_id: asString(lineUserId),
        query: asString(query),
        ...(verificationEmail ? { verification_email: asString(verificationEmail).toLowerCase() } : {}),
      }),
      signal: controller.signal,
    });
    const response = await env.ADMIN_WORKER.fetch(request);
    if (!response.ok) return { status: "silent" };
    const payload = await response.json().catch(() => ({}));
    if (payload?.status === "clarification") return { status: "clarification" };
    if (payload?.status === "verification_required") return { status: "verification_required" };
    if (payload?.status === "renewal") return { status: "renewal" };
    if (payload?.status === "restricted_category" && ["gws", "ems"].includes(payload.category)) {
      return { status: "restricted_category", category: payload.category };
    }
    if (payload?.status !== "match" || !payload?.model || typeof payload.model !== "object") return { status: "silent" };
    const modelCode = asString(payload.model.model_code).slice(0, 80);
    const workingName = asString(payload.model.working_name).slice(0, 120);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(modelCode) || !isSafeKenjiModelCustomerText(workingName, 120)) return { status: "silent" };
    // LINE card clicks carry no verified work lane or booking terms. Never render a
    // price from this thin adapter, even if a compromised RPC includes one.
    return { status: "match", model: { model_code: modelCode, working_name: workingName } };
  } catch (_) {
    return { status: "silent" };
  } finally {
    clearTimeout(timer);
  }
}

function isSafeKenjiModelCustomerText(value, max = 500) {
  const text = asString(value);
  if (!text || text.length > max || hasKenjiProfilePriceText(text)) return false;
  return !(
    /(?:\b0\d{8,9}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|https?:\/\/|line\s*(?:id|oa)|telegram|เบอร์(?:โทร)?|อีเมล|ไลน์ส่วนตัว)/i.test(text) ||
    /(?:availability|available|schedule|ตาราง(?:งาน|คิว)|ว่าง(?:วันนี้|คืนนี้|พรุ่งนี้|ไหม)?|เช็กคิว)/i.test(text) ||
    /(?:airtable|record[_\s-]?id|admin[_\s-]?note|internal|secret|token|authorization|bearer)/i.test(text)
  );
}

function buildKenjiModelAccessReply(model = {}) {
  const modelCode = asString(model.model_code);
  const workingName = asString(model.working_name);
  if (!modelCode || !workingName) return "";
  return `ข้อมูลที่เปิดเผยได้ของ ${workingName} (รหัส ${modelCode}) ครับ`;
}

function buildKenjiModelAccessDecision(access = {}, options = {}) {
  const clearOnFailure = options.clearOnFailure === true;
  const failureContext = clearOnFailure ? { clear_model_context: true } : {};
  const base = {
    fallback: false,
    model_attempted: false,
    model_success: false,
    model_latency_ms: 0,
    knowledge_hits: 0,
  };
  if (access.status === "match") {
    const answer = buildKenjiModelAccessReply(access.model);
    if (answer) return {
      ...base,
      text: answer,
      reply_source: "model_access",
      guard_blocked: false,
      guard_reason: "",
      model_context: {
        model_code: asString(access.model?.model_code).slice(0, 80),
        working_name: asString(access.model?.working_name).slice(0, 120),
      },
    };
  }
  if (access.status === "restricted_category" && ["gws", "ems"].includes(access.category)) {
    return {
      ...base,
      ...failureContext,
      text: "รายการนี้อยู่ในกลุ่มจำกัดสิทธิ์ครับ เดี๋ยวเปอร์ขอตรวจสิทธิ์ของบัญชีนี้และการอนุญาตของรายนั้นก่อนนะครับ ถ้าเปิดให้ดูได้ เปอร์จะส่งรายละเอียดที่อนุญาตให้ต่อครับ",
      reply_source: "model_access_restricted_category",
      guard_blocked: false,
      guard_reason: "",
    };
  }
  if (access.status === "clarification") {
    return { ...base, ...failureContext, text: "ขอชื่อที่ใช้ทำงานหรือรหัส Model ให้ครบอีกนิดครับ", reply_source: "model_access_clarification", guard_blocked: false, guard_reason: "" };
  }
  if (access.status === "verification_required" && options.pendingStored === true) {
    return {
      ...base,
      ...failureContext,
      text: "ขออีเมล Google ที่เคยแจ้งเปอร์ไว้สำหรับเข้าถึงแฟ้ม Premium Model หรือ Standard Models ครับ",
      reply_source: "model_access_verification",
      guard_blocked: false,
      guard_reason: "",
    };
  }
  if (access.status === "renewal") {
    return {
      ...base,
      ...failureContext,
      text: `คุยเรื่องนายแบบและส่งบรีฟให้เปอร์ช่วยดูต่อได้ครับ ส่งวัน เวลา สถานที่ และรูปแบบงานคร่าว ๆ มาได้เลยครับ ก่อนยืนยันงานหรือเปิดข้อมูลใหม่ที่ต้องใช้สิทธิ์ Private เปอร์จะช่วยเช็กการต่ออายุสมาชิกให้ครับ → ${MEMBER_RENEWAL_URL}`,
      reply_source: "model_access_renewal",
      guard_blocked: false,
      guard_reason: "",
    };
  }
  return { ...base, ...failureContext, text: "", reply_source: "silent", guard_blocked: true, guard_reason: "model_access_silent" };
}

function getCachedPublishedPerVoiceReply(env = {}, intent = "") {
  const knowledgeId = LINE_KNOWLEDGE_CARD_BY_INTENT[intent];
  const key = `${asString(env.AIRTABLE_BASE_ID)}:${getKenjiKnowledgeTable(env)}`;
  if (!knowledgeId || lineKnowledgeCache.key !== key || lineKnowledgeCache.expiresAt <= Date.now()) return "";
  const card = lineKnowledgeCache.cards.find((item) => asString(item.knowledge_id) === knowledgeId);
  const answer = asString(card?.customer_answer);
  return isSafePerVoiceKnowledge(answer) ? answer : "";
}

function parseModelBrowsePreference(value = "") {
  const raw = asString(value).normalize("NFC").toLowerCase().replace(/\s+/g, "");
  if (["ผู้ชาย", "ชาย", "นายแบบ", "man", "male"].includes(raw)) return "man";
  if (["ผู้หญิง", "หญิง", "นางแบบ", "woman", "female"].includes(raw)) return "woman";
  if (["ทั้งคู่", "ชายหญิง", "ชญ", "ทุกเพศ", "both", "any"].includes(raw)) return "any";
  return "";
}

function modelBrowsePreferenceLabel(value = "") {
  if (value === "man") return "ผู้ชาย";
  if (value === "woman") return "ผู้หญิง";
  if (value === "any") return "ทั้งผู้ชายและผู้หญิง";
  return "";
}

function activeModelContext(options = {}) {
  const continuity = options?.continuity || {};
  const matrix = continuity?.matrix || {};
  if (asString(continuity.decision) === "stale_refresh" || asString(matrix.matrix_status) === "stale") return null;
  const expiresAt = Date.parse(asString(matrix.state_expires_at));
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return null;
  const raw = matrix?.payload_json?.active_model_v1;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const modelCode = asString(raw.model_code).slice(0, 80);
  const workingName = asString(raw.working_name).slice(0, 120);
  if (!modelCode || !workingName) return null;
  return { model_code: modelCode, working_name: workingName };
}

function existingTransactionContext(options = {}) {
  const continuity = options?.continuity || {};
  const matrix = continuity?.matrix || {};
  if (asString(continuity.decision) === "stale_refresh" || asString(matrix.matrix_status) === "stale") return null;
  const expiresAt = Date.parse(asString(matrix.state_expires_at));
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return null;

  const haystack = [
    matrix.topic,
    matrix.subtopic,
    matrix.conversation_stage,
    matrix.pending_action,
    matrix.pending_reference,
    matrix.continuity_summary,
    ...(Array.isArray(matrix.important_open_loops) ? matrix.important_open_loops : []),
  ].map(asString).filter(Boolean).join(" ").toLowerCase();

  const transactionLike = /payment|private payment|sigil\/pay|pay\?t=|ชำระ|ยอด|invoice|checkout|payment link/.test(haystack);
  const continuationLike = ["continuation", "ambiguous"].includes(asString(continuity.decision)) ||
    asString(matrix.conversation_stage) === "awaiting_payment_verification";
  if (!transactionLike || !continuationLike) return null;

  return {
    stage: asString(matrix.conversation_stage),
    reference: asString(matrix.pending_reference),
  };
}

function contextualModelForTurn(eventText = "", intent = "", options = {}) {
  const model = activeModelContext(options);
  if (!model) return null;
  const raw = asString(eventText).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  if (asString(options?.continuity?.decision) === "continuation") return model;
  if (intent === "availability_request" && /^(?:ว่าง|ว่างไหม|เช็กคิว|เช็คคิว|ดูคิว|คิว|คืนนี้|วันนี้|พรุ่งนี้)/.test(raw)) return model;
  if (intent === "pricing_review" && /^(?:ราคา|เรท|เท่าไร|เท่าไหร่|กี่บาท|price|rate)/i.test(raw)) return model;
  if (intent === "mmd_companion" && /^(?:จองเลย|จองคนนี้|เอาคนนี้|ขอคนนี้|book|booking)/i.test(raw)) return model;
  return null;
}

export function buildKenjiLineReply(event = {}, profile = {}, options = {}) {
  const text = getLineEventText(event);
  const inferredIntent = inferLineIntent(text, event);
  const continuityIntent = asString(options?.continuity?.effective_intent);
  let intent = ["note_only", "line_event"].includes(inferredIntent) && continuityIntent
    ? continuityIntent
    : inferredIntent;
  intent = resolvePrivateMembershipFollowup(text, intent, options?.continuity);
  const careBackPublicCommon = careBackOctoberReply(intent, String(event?.message?.text || ''), Date.now());
  if (careBackPublicCommon) return `${careBackPublicCommon.text}\n${careBackPublicCommon.label} → ${careBackPublicCommon.route}`;
  const priorIntent = asString(options?.continuity?.matrix?.last_customer_intent).toLowerCase();
  if (/^\s*\d[\d,]*(?:\s*(?:บาท|thb))?\s*(?:ครับ|ค่ะ|นะ)?\s*$/i.test(text) && [
    "membership_interest", "membership_experience", "membership_budget", "membership_pricing",
  ].includes(priorIntent)) {
    intent = "membership_budget";
  }
  const activeModel = contextualModelForTurn(text, intent, options);
  const name = asString(profile?.displayName).split(/\s+/).filter(Boolean)[0] || "";
  const prefix = name ? `คุณ ${name} ` : "";

  const privateNavigation = privateMembershipNavigationReply({ intent, text, memberContext: options.verifiedMemberContext });
  if (privateNavigation) return `${prefix}${privateNavigation}`;

  if (event?.type === "follow") {
    return `ครับ ${prefix}พิมพ์เรื่องที่อยากให้ช่วยได้เลยครับ`;
  }

  if (intent === "per_continuity") {
    return "อยู่ครับ มีอะไรบอกผมได้เลย";
  }

  if (intent === "talk_to_per_ai") {
    return `ครับ ${prefix}พิมพ์เรื่องที่อยากให้ช่วยได้เลยครับ`;
  }

  if (intent === "privacy_request") {
    return "ผมไม่สามารถเปิดเผยหรือค้นข้อมูลส่วนตัวของลูกค้าคนอื่นได้ครับ ถ้าต้องการดูข้อมูลของคุณเอง กรุณาใช้ช่องทางยืนยันตัวตนของ MMD ครับ";
  }

  if (intent === "model_browse") {
    return "ดูนายแบบ Public ได้ที่ https://mmdbkk.com/profiles ครับ ถ้ามีชื่อคนที่สนใจ พิมพ์ชื่อหรือรหัสมาได้เลย เดี๋ยวเปอร์เช็กสิทธิ์ที่บัญชีนี้ดูได้ก่อนเปิดรายละเอียดเพิ่มเติมครับ";
  }

  if (intent === "availability_request") {
    if (activeModel) return `รับเรื่องเช็กคิว ${activeModel.working_name} (${activeModel.model_code}) ครับ ส่งวัน เวลา และพื้นที่ที่ต้องการมาได้เลย แล้ว MMD จะตรวจความพร้อมจากข้อมูลปัจจุบันก่อนยืนยันครับ`;
    return "ผมยังยืนยันคิวหรือความพร้อมของ Companion จากข้อความนี้ไม่ได้ครับ ส่งวัน เวลา พื้นที่ และรูปแบบงานมาได้ แล้ว MMD จะตรวจความพร้อมก่อนยืนยันครับ";
  }

  if (intent === "complaint_escalation") {
    return "ผมอยู่ครับ เล่ารายละเอียดสำคัญและสิ่งที่อยากให้ผมช่วยจัดการได้เลยครับ";
  }

  if (intent === "internal_access") {
    return "ผมช่วยได้เฉพาะข้อมูลและขั้นตอนสำหรับลูกค้าครับ ไม่สามารถเปิดเผยหรือให้สิทธิ์เข้าถึงระบบภายในได้ครับ";
  }

  if (intent === "refund_request") {
    const previousIntent = asString(options?.continuity?.matrix?.last_customer_intent).toLowerCase();
    const continuedRefund = ["note_only", "line_event", "context_clarification"].includes(inferredIntent) && previousIntent === "refund_request";
    if (continuedRefund) {
      return "หมายถึงเรื่องคืนเงินที่คุยไว้เมื่อกี้ใช่ไหมครับ? ถ้าใช่ ส่งรูปบัญชีสำหรับรับเงินคืนมาได้เลยครับ ถ้าเป็นคนละงาน บอกชื่องานหรือวันที่โดยย่อได้ครับ";
    }
    return "รับเรื่องคืนเงินแล้วครับ เป็นงานไหนหรือรายการไหนครับ? ถ้ามีรูปบัญชีสำหรับรับเงินคืน ส่งต่อมาได้เลยครับ";
  }

  if (intent === "human_handoff") {
    return "";
  }

  if (intent === "context_clarification") {
    return "ผมยังไม่มีบริบทก่อนหน้าในรอบนี้ครับ หมายถึงเรื่องสมาชิก ราคา หรือบริการส่วนไหนครับ";
  }

  if (intent === "care_back_overview") {
    return `${prefix}CARE BACK เป็นสิทธิ์ดูแลกลับที่ MMD ตรวจจากสถานะและประวัติจริงครับ เริ่มจากยืนยันผ่าน LINE แล้วส่ง Birthday Wish ให้บันทึกสำเร็จก่อน คูปองส่วนตัว 10% จึงจะเปิดได้ 1 ครั้งและมีอายุ 30 วันหลัง activation ส่วน Membership และ Points จะมีผลหลัง MMD ตรวจข้อมูล การสมัคร หรือการชำระเงินที่เกี่ยวข้องเรียบร้อยแล้วเท่านั้นครับ`;
  }

  if (intent === "care_back_dates") {
    return `${prefix}CARE BACK Phase 1 สิ้นสุดวันที่ 31 สิงหาคม 2026 และ Phase 2 เปิดวันที่ 1 กันยายน–31 ธันวาคม 2026 เวลา 23:59 น. ตามเวลาไทย ครับ ทั้งสองช่วงใช้นโยบายสิทธิ์เดียวกัน และการเข้าร่วมในช่วงต่อเวลาไม่สร้างสิทธิ์ซ้ำครับ`;
  }

  if (intent === "care_back_current_member") {
    return `${prefix}สมาชิกเดิมที่มีสถานะ active หรือ grace เมื่อ Verify ตรงกับบัญชีเดิมแล้ว จะได้รับสิทธิ์ต่อสมาชิกเพิ่ม 1 ปีจากวันหมดอายุจริงครับ ระบบต้องยืนยัน canonical identity ก่อนจึงจะบันทึกสิทธิ์`;
  }

  if (intent === "care_back_expired_member") {
    return `${prefix}สมาชิกเดิมที่หมดอายุ ถ้า Verify ตรงกับบัญชีเดิมสำเร็จ จะได้รับสิทธิ์สมาชิกเพิ่ม 1 ปีจากวัน Verify ครับ ส่วน +150 Points ยังเป็นสิทธิ์แยกที่เกิดหลังการต่ออายุหรือชำระที่ MMD ตรวจยืนยันแล้ว`;
  }

  if (intent === "care_back_new_standard") {
    return `${prefix}สมาชิกใหม่ Standard เข้าเกณฑ์รับ 150 Welcome Points หลัง MMD ตรวจการสมัคร การชำระ และสถานะสมาชิกเรียบร้อยแล้วครับ ข้อความนี้ยังไม่ใช่การยืนยันว่าแต้มเข้าบัญชีแล้ว`;
  }

  if (intent === "care_back_new_premium") {
    return `${prefix}สมาชิกใหม่ Premium เข้าเกณฑ์รับ 250 Welcome Points หลัง MMD ตรวจการสมัคร การชำระ และสถานะสมาชิกเรียบร้อยแล้วครับ ข้อความนี้ยังไม่ใช่การยืนยันว่าแต้มเข้าบัญชีแล้ว`;
  }

  if (intent === "care_back_new_member") {
    return `${prefix}สมาชิกใหม่ Standard เข้าเกณฑ์ 150 Welcome Points และสมาชิกใหม่ Premium เข้าเกณฑ์ 250 Welcome Points หลัง MMD ตรวจการสมัคร การชำระ และสถานะเรียบร้อยแล้วครับ Guest Pass ไม่มี CARE BACK Welcome Points อัตโนมัติ เว้นแต่ MMD จะประกาศกติกาแยก`;
  }

  if (intent === "care_back_coupon_wish") {
    return `${prefix}ต้องส่ง Birthday Wish ให้บันทึกสำเร็จก่อน คูปอง CARE BACK 10% จึงจะพร้อมใช้ครับ คูปองใช้กับรายการที่เข้าเกณฑ์ได้ 1 ครั้ง และมีอายุ 30 วันหลัง activation การยืนยันตัวตนหรือเข้าเพจอย่างเดียวยังไม่เปิดคูปองครับ`;
  }

  if (intent === "care_back_historical_points") {
    if (/10\s*[,\s]?\s*000\s*(?:บาท|thb)/i.test(text)) {
      return `${prefix}ตามอัตรา CARE BACK ยอดใช้บริการย้อนหลัง 10,000 บาทจะเทียบได้ 100 Points เฉพาะเมื่อ MMD ตรวจแล้วว่าเป็นยอดบริการย้อนหลังที่เข้าเกณฑ์ครับ ข้อความนี้เป็นการอธิบายอัตรา 100 บาทต่อ 1 Point ยังไม่ใช่การยืนยันว่าคุณมี 100 Points`;
    }
    return `${prefix}ยอดใช้บริการย้อนหลังที่เข้าเกณฑ์และ MMD ตรวจสอบได้ คิดในอัตรา 100 บาทเท่ากับ 1 Point ครับ คะแนนจะอ้างอิงเฉพาะรายการที่ตรวจสอบได้ และข้อความนี้ยังไม่ใช่การยืนยันยอดคะแนนส่วนตัว`;
  }

  if (intent === "care_back_payment_points") {
    return `${prefix}สลิปเป็นหลักฐานประกอบเท่านั้น ยังไม่ใช่การยืนยันการชำระครับ อายุสมาชิก สิทธิ์ และ Points จะมีผลหลัง MMD ตรวจยอด จับคู่รายการ และอัปเดตสถานะทางการเรียบร้อยแล้ว`;
  }

  if (intent === "care_back_black_card") {
    return `${prefix}คะแนนพิเศษสูงสุด 350 Points ใช้ได้เฉพาะเคสที่ผ่านการคัดเลือกพิเศษที่อนุมัติแล้ว และเป็นเพียงข้อมูลประกอบการพิจารณา Black Card ครับ ไม่ได้รับ Black Card อัตโนมัติ และข้อความนี้ยังไม่ใช่การอนุมัติสิทธิ์`;
  }

  if (intent === "care_back_personal_status") {
    return `${prefix}ผมยังยืนยันจากข้อความนี้ไม่ได้ว่าคุณอยู่กลุ่มไหน ได้สิทธิ์ใด หรือมียอดเท่าไรครับ ต้องตรวจสถานะสมาชิก วันหมดอายุ ประวัติบริการ และรายการชำระที่ยืนยันแล้วของคุณก่อน`;
  }

  if (intent === "black_card_private_access") {
    return `${prefix}ทาง MMD มีผู้ให้บริการบางท่านที่ทำงานในวงการบันเทิงครับ แต่เปอร์ไม่เปิดเผยหรือบอกใบ้ว่าเป็นใครก่อนผ่านการตรวจสิทธิ์นะครับ ถ้าสนใจบริการแบบ Private สมัครเพื่อรับการพิจารณา Black Card ได้ โดยการสมัครไม่ได้รับประกันการอนุมัติหรือการเข้าถึงบุคคลใดครับ`;
  }

  if (intent === "standard_comp_card_preview") {
    return `${prefix}ก่อนสมัคร เปอร์ให้ดูได้เฉพาะตัวอย่าง Comp Card แบบ Standard ที่อนุมัติให้เปิดเผยครับ ส่วนข้อมูลเพิ่มเติมทาง MMD จะเปิดตามสิทธิ์หลังสมัครและยืนยันตัวตน เพื่อดูแลความเป็นส่วนตัวของทุกฝ่ายครับ`;
  }

  if (intent === "membership_experience") {
    return `${prefix}รับทราบครับ ปกติตั้งงบใช้บริการต่อครั้งไว้ประมาณเท่าไหร่ครับ เดี๋ยวเปอร์ช่วยดูตัวเลือกที่เหมาะให้`;
  }

  if (intent === "membership_budget") {
    const budget = text.match(/\d[\d,]*/)?.[0] || "";
    if (budget) return `${prefix}รับงบประมาณ ${budget} บาทต่อครั้งครับ เดี๋ยวเปอร์เริ่มจากตัวอย่าง Comp Card แบบ Standard ที่เปิดเผยได้ให้ดูก่อน ถ้าถูกใจค่อยไปขั้นสมัครและยืนยันตัวตนครับ`;
    return `${prefix}ปกติตั้งงบต่อครั้งไว้ประมาณเท่าไหร่ครับ เดี๋ยวเปอร์ช่วยดูตัวเลือกที่เหมาะให้`;
  }

  if (intent === "membership_interest") {
    return `${prefix}ได้ครับ ก่อนหน้านี้เคยใช้บริการลักษณะนี้ที่ไหนมาบ้าง หรือยังไม่เคยครับ`;
  }

  if (intent === "membership_pricing") {
    return `${prefix}เดี๋ยวเปอร์ขอตรวจราคาเฉพาะคุณก่อนครับ\nดูแพ็กเกจ Private → https://www.mmdbkk.com/sigil/member/membership`;
  }

  if (intent === "payment_center") {
    return `${prefix}เปิด Payment Center เพื่อดูรายการที่ต้องชำระ รายการที่กำลังตรวจ และประวัติการชำระของบัญชีนี้ได้ครับ → ${MEMBER_PAYMENT_URL}

ถ้ามีรายการเดิมอยู่แล้ว ให้ใช้รายการเดิมครับ ระบบจะไม่ถือว่าชำระสำเร็จจนกว่าสถานะทางการจะอัปเดต`;
  }

  if (intent === "payment_slip") {
    return `${prefix}ไปต่อจากรายการชำระของคุณได้ที่นี่ครับ: ${MEMBER_PAYMENT_URL}

ถ้ามีรายการเดิมหรือส่งหลักฐานไว้แล้ว ให้ใช้รายการเดิมและไม่ต้องส่งซ้ำครับ MMD จะตรวจยอด จับคู่รายการ และอัปเดตสถานะอย่างเป็นทางการก่อนครับ หลักฐานอย่างเดียวยังไม่ถือว่ายืนยันยอดหรืออนุมัติ request ครับ`;
  }

  if (intent === "payment_status") {
    return "ได้ครับ แต่ผมจะไม่ยืนยันการชำระจากข้อความหรือสลิปอย่างเดียว รายการต้องผ่านการตรวจสอบอย่างเป็นทางการของ MMD ก่อนครับ";
  }

  if (intent === "membership_status") {
    return `ผมยังยืนยันสถานะ ระดับสมาชิก หรือวันหมดอายุจากข้อความนี้ไม่ได้ครับ ข้อมูลส่วนตัวต้องตรวจผ่าน My MMD ที่ยืนยันตัวตนสำเร็จก่อนครับ → ${MEMBER_STATUS_URL}`;
  }

  if (intent === "points_status") {
    return `ตอนนี้ยังอ่านยอดล่าสุดจากระบบไม่ได้ครับ เลยยังไม่ยืนยันตัวเลขให้ผิด เปิด My MMD > Points เพื่อตรวจสอบได้ที่นี่ครับ → ${MEMBER_POINTS_URL}`;
  }

  if (intent === "membership_signup") {
    return `เริ่มจาก Public Membership — Member / Elite / Red Card ได้ที่นี่ครับ → ${MEMBER_SIGNUP_URL}`;
  }

  if (intent === "private_membership_signup") {
    return `ถ้าต้องการ Standard / Premium หรือ Private Membership เริ่มได้ที่นี่ครับ → ${PRIVATE_MEMBER_SIGNUP_URL}`;
  }

  if (intent === "membership_renewal") {
    return `เริ่มขั้นตอนต่ออายุสมาชิกได้ที่นี่ครับ → ${MEMBER_RENEWAL_URL}\n\nการต่ออายุและสถานะสมาชิกจะมีผลหลัง MMD ตรวจสอบการชำระและข้อมูลทางการเรียบร้อยแล้วครับ`;
  }

  if (intent === "points") {
    return `${prefix}อยากดูวิธีสะสมและใช้ Points หรืออยากตรวจยอดคะแนนส่วนตัวครับ`;
  }

  if (intent === "vip" || intent === "svip" || intent === "black_card") {
    return `${prefix}ถ้าสนใจบริการแบบ Private สมัครเพื่อรับการพิจารณา Black Card ได้ครับ แต่ไม่ได้อนุมัติอัตโนมัติและไม่ได้รับประกันว่าจะเปิดดูหรือจองบุคคลใดได้ เปอร์ขอทราบก่อนว่าปกติใช้บริการแบบไหน และตั้งงบต่อครั้งไว้ประมาณเท่าไหร่ครับ`;
  }

  if (intent === "mms_wellness") {
    return `${prefix}ถ้าต้องการ male massage หรือ recovery service เดี๋ยวเปอร์ช่วยแยกเป็น MMS Wellness ให้ครับ เลือกได้ทั้ง hotel / home visit หรือ Partner Venue โดย MMD ต้องตรวจรายละเอียดและความเหมาะสมก่อนครับ`;
  }

  if (intent === "booking_status") {
    return `${prefix}ผมยังยืนยันสถานะหรือคอนเฟิร์มการจองจากข้อความอย่างเดียวไม่ได้ครับ เปิดรายการจริงใน My MMD > History เพื่อดูสถานะล่าสุดได้ และถ้ายังรอตรวจ ผมจะไม่สรุปว่าเรียบร้อยแล้วครับ`;
  }

  if (intent === "aftercare") {
    return `${prefix}Aftercare จะเปิดจาก Session ที่พร้อมใน My MMD > History ครับ ให้ใช้ปุ่ม Aftercare ของรายการนั้นเพื่อให้คะแนน ส่ง feedback หรือเข้า Private Care โดยลิงก์เฉพาะ Session ต้องมาจากข้อมูลทางการเท่านั้นครับ`;
  }

  if (intent === "partner_venue") {
    return `${prefix}ถ้ายังไม่มีสถานที่ที่เหมาะสม เดี๋ยวเปอร์ช่วยดู Partner Venue อย่าง Relax Spa by 9 ให้ได้ครับ ขั้นตอนนี้เป็น request เพื่อรอตรวจ ยังไม่ใช่การยืนยันคิวครับ`;
  }

  if (intent === "private_talent") {
    return `${prefix}รับ Private Talent & Specialist request ได้ครับ เช่น special skills, wellness, creative, performance, language หรือ business presence แล้วเปอร์จะดูรายละเอียดก่อนพาไปขั้นตอนที่เหมาะครับ`;
  }

  if (intent === "mmd_companion") {
    if (activeModel) return `${prefix}รับ request สำหรับ ${activeModel.working_name} (${activeModel.model_code}) ครับ ส่งวัน เวลา พื้นที่ ระยะเวลา และรูปแบบงานมาได้เลย แล้ว MMD จะตรวจคิวและเงื่อนไขปัจจุบันก่อนยืนยันครับ`;
    return `${prefix}รับ MMD Companion request สำหรับ Private Social, Dining, Drinks, Event หรือ Appearance ได้ครับ ส่งวัน เวลา พื้นที่ และรูปแบบงานมาได้เลย แล้ว MMD จะตรวจความเหมาะสมและความพร้อมก่อนยืนยันครับ`;
  }

  if (intent === "membership_menu") {
    return `${prefix}MMD Membership เลือกเริ่มได้ตามนี้ครับ\n\n• สมัคร Public Membership (Member / Elite / Red Card) → ${MEMBER_SIGNUP_URL}\n• สมัคร Standard / Premium (Private Membership) → ${PRIVATE_MEMBER_SIGNUP_URL}\n• ต่ออายุสมาชิก → ${MEMBER_RENEWAL_URL}\n\nสถานะสมาชิกและการชำระเงินจะยืนยันหลัง MMD ตรวจสอบข้อมูลทางการแล้วครับ`;
  }

  if (intent === "membership") {
    return `รับเรื่องสมาชิกแล้วครับ ${prefix}จัดการ MY MMD ได้ที่ ${MEMBER_STATUS_URL} ครับ ใช้เส้นทางใน LINE นี้เพื่อดูสถานะ สมัคร หรือต่ออายุ โดยสถานะสมาชิกและการชำระเงินจะยืนยันหลัง MMD ตรวจสอบข้อมูลทางการแล้วครับ`;
  }

  if (intent === "pricing_review") {
    const transaction = existingTransactionContext(options);
    if (transaction) {
      return `${prefix}ถ้าหมายถึงรายการที่ส่งไว้ด้านบน กด Private Payment เดิมได้เลยครับ รายละเอียดและยอดของรายการนี้อยู่ในลิงก์นั้นแล้ว ไม่ต้องส่งวัน เวลา โซน หรือระยะเวลาใหม่ครับ`;
    }
    if (activeModel) return `${prefix}ถ้าหมายถึงเรทของ ${activeModel.working_name} (${activeModel.model_code}) ส่งวัน เวลา โซน ระยะเวลา และรูปแบบงานมาได้เลยครับ เดี๋ยวเปอร์ตรวจเรทที่ใช้กับงานนี้ก่อนตอบยืนยันครับ`;
    return `${prefix}เรื่องราคา เดี๋ยวเปอร์ขอดูรายละเอียดที่เหมาะก่อนนะครับ ถ้าสะดวก แจ้งวัน เวลา โซน และระยะเวลาที่ต้องการไว้ได้เลยครับ`;
  }

  if (intent === "service_guidance") {
    return `${prefix}เริ่มได้ง่ายครับ บอกผมก่อนว่าอยากดูเรื่องสมาชิก ราคา หรือใช้บริการแบบไหน พร้อมวัน เวลา และพื้นที่คร่าว ๆ แล้วผมจะช่วยแยกขั้นตอนที่เหมาะให้ครับ`;
  }

  if (intent === "greeting") {
    return `สวัสดีครับ ${prefix}ต้องการสอบถามเรื่องจองงาน ราคา เช็กนายแบบ หรือสมาชิก พิมพ์มาได้เลยนะครับ`;
  }

  return "";
}

export async function buildKenjiKnowledgeLineReply(event = {}, profile = {}, env = {}, options = {}) {
  const fallback = buildKenjiLineReply(event, profile, options);
  const text = getLineEventText(event);
  const intent = resolvePrivateMembershipFollowup(text, inferLineIntent(text, event), options?.continuity);
  if (privateMembershipNavigationReply({ intent, text, memberContext: options.verifiedMemberContext })) return fallback;
  if (!isEnabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)) return fallback;
  const answer = await getPublishedPerVoiceReply(env, inferLineIntent(getLineEventText(event), event));
  return answer || fallback;
}

export async function resolveKenjiLineReply(event = {}, profile = {}, env = {}, options = {}) {
  const eventText = getLineEventText(event);
  const resolvedModelIntent = options?.modelIntent?.matched === true ? options.modelIntent : resolveKenjiModelIntent(eventText);
  if (resolvedModelIntent.campaign_trigger || options.campaignBrief === true) {
    if (event?.type !== "message" || options.campaignLeadQueued !== true) return buildKenjiModelAccessDecision({ status: "silent" });
    return {
      text: options.campaignBrief === true ? buildLineCardBriefReply() : buildLineCardLeadReply(),
      fallback: false,
      reply_source: options.campaignBrief === true ? "line_card_campaign_brief" : "line_card_campaign_lead",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: false,
      guard_reason: "",
      ...(options.campaignBrief === true ? {} : { clear_model_context: true }),
    };
  }

  if (isEmsAlbumCommand(eventText)) return emsAlbumNavigationReply();
  const inferredIntent = resolvedModelIntent.campaign_trigger ? "card_campaign_lead" : inferLineIntent(eventText, event);
  const postbackIntent = event?.type === "postback"
    ? canonicalRichMenuIntent({ data: event?.postback?.data })
    : "";
  const continuityIntent = asString(options?.continuity?.effective_intent);
  let intent = postbackIntent || (
    ["note_only", "line_event"].includes(inferredIntent) && continuityIntent
      ? continuityIntent
      : inferredIntent
  );
  intent = resolvePrivateMembershipFollowup(eventText, intent, options?.continuity);
  const lineUserId = getLineUserId({ event });
  const liveMemberContext = await resolveKenjiLiveMemberContext(env, lineUserId, intent);

  if (intent === "model_browse") {
    const privateAllowed = liveMemberContext?.identity_state === "matched" &&
      ["active", "expiring_soon"].includes(asString(liveMemberContext?.membership_state)) &&
      asString(liveMemberContext?.private_visibility_envelope) !== "none";
    return {
      text: privateAllowed
        ? "ได้ครับ บัญชีนี้ดูได้ทั้ง Public และ Private ตามสิทธิ์ที่เปิดอยู่ครับ อยากดูแบบไหน — ผู้ชาย / ผู้หญิง / ทั้งคู่\n\nGWs / EMs และรายที่เป็น protected จะตรวจสิทธิ์เป็นรายคนอีกครั้งก่อนเปิดรายละเอียดครับ"
        : "ได้ครับ เริ่มจาก Public Models ก่อนได้เลยครับ อยากดูแบบไหน — ผู้ชาย / ผู้หญิง / ทั้งคู่\n\nถ้าสนใจ Private หรือกลุ่ม protected เดี๋ยวเปอร์ตรวจสิทธิ์บัญชีนี้ก่อนเปิดรายละเอียดครับ",
      fallback: false,
      reply_source: "model_browse_preference",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: false,
      guard_reason: "",
      handoff_required: false,
      handoff_reason: "",
      clear_model_context: true,
      model_browse_state: { awaiting: "model_gender" },
    };
  }

  if (intent === "model_browse_gender") {
    const preference = parseModelBrowsePreference(eventText);
    if (!preference) {
      return {
        text: "เลือกได้เลยครับ — ผู้ชาย / ผู้หญิง / ทั้งคู่",
        fallback: false,
        reply_source: "model_browse_preference",
        model_attempted: false,
        model_success: false,
        model_latency_ms: 0,
        knowledge_hits: 0,
        guard_blocked: false,
        guard_reason: "",
        handoff_required: false,
        handoff_reason: "",
        clear_model_context: true,
        model_browse_state: { awaiting: "model_gender" },
      };
    }
    const label = modelBrowsePreferenceLabel(preference);
    const privateAllowed = liveMemberContext?.identity_state === "matched" &&
      ["active", "expiring_soon"].includes(asString(liveMemberContext?.membership_state)) &&
      asString(liveMemberContext?.private_visibility_envelope) !== "none";
    return {
      text: privateAllowed
        ? `รับทราบครับ เดี๋ยวดู${label}เป็นหลักนะครับ บัญชีนี้มี Private visibility อยู่ด้วย ดู Public Models ได้ที่ https://mmdbkk.com/profiles และพิมพ์ชื่อหรือรหัสคนที่สนใจมาได้เลยครับ เดี๋ยวผมตรวจสิทธิ์รายคนนั้นต่อให้ — GWs / EMs ยังไม่เปิดอัตโนมัติครับ`
        : `รับทราบครับ เดี๋ยวดู${label}เป็นหลักนะครับ ดู Public Models ได้ที่ https://mmdbkk.com/profiles ถ้ามีคนที่สนใจ พิมพ์ชื่อหรือรหัสมาได้เลยครับ ถ้าเป็น Private / GWs / EMs จะตรวจสิทธิ์ก่อนเปิดรายละเอียดครับ`,
      fallback: false,
      reply_source: "model_browse_preference",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: false,
      guard_reason: "",
      handoff_required: false,
      handoff_reason: "",
      clear_model_context: true,
      model_browse_state: {
        awaiting: "model_name",
        preferred_model_gender: preference,
      },
    };
  }


  const replyOptions = liveMemberContext ? { ...options, verifiedMemberContext: liveMemberContext } : options;
  const capabilityDecision = decideKenjiCapability({ text: eventText, intent });
  const modelAccessAllowed = options.modelAccessAllowed !== false;

  if (!modelAccessAllowed && (intent === "model_access_verification" || intent === "model_lookup")) {
    return buildKenjiModelAccessDecision({ status: "silent" }, { clearOnFailure: true });
  }

  if (intent === "model_access_verification") {
    const lineUserId = getLineUserId({ event });
    const verificationEmail = extractKenjiModelVerificationEmail(eventText);
    const pending = await modelAccessPending(env, lineUserId, "get");
    if (!pending.ok || pending.found !== true || !asString(pending.query)) return buildKenjiModelAccessDecision({ status: "silent" }, { clearOnFailure: true });
    const access = await requestKenjiModelAccess(env, lineUserId, pending.query, verificationEmail);
    await modelAccessPending(env, lineUserId, "delete");
    return buildKenjiModelAccessDecision(access, { clearOnFailure: true });
  }

  if (intent === "model_lookup") {
    const query = resolvedModelIntent.query || extractKenjiModelLookupQuery(eventText);
    const lineUserId = getLineUserId({ event });
    const access = await requestKenjiModelAccess(env, lineUserId, query);
    if (access.status !== "verification_required") return buildKenjiModelAccessDecision(access, { clearOnFailure: true });
    const pending = await modelAccessPending(env, lineUserId, "put", query);
    return buildKenjiModelAccessDecision(access, { pendingStored: pending.ok === true && pending.stored === true, clearOnFailure: true });
  }

  // Membership navigation uses the existing verified context, but grants no
  // rights or offers. Keep it ahead of generic/Public sales knowledge.
  const privateNavigation = capabilityDecision.capability !== KENJI_CAPABILITIES.PROTECTED_AUTHORITY &&
    privateMembershipNavigationReply({ intent, text: eventText, memberContext: replyOptions.verifiedMemberContext });
  if (privateNavigation) {
    return {
      text: privateNavigation,
      fallback: false,
      reply_source: "private_membership_navigation",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: false,
      guard_reason: "",
      handoff_required: false,
      handoff_reason: "",
    };
  }

  const conciergeInput = replyOptions.verifiedMemberContext ? { ...replyOptions.verifiedMemberContext, intent: canonicalRichMenuIntent({ intent, data: event?.postback?.data }) } : null;
  const conciergeReply = conciergeInput ? generateSafeReply(conciergeInput) : null;
  if (conciergeReply?.silent === true && conciergeReply?.next_action === "manual_silent") {
    return {
      text: "",
      fallback: false,
      reply_source: "verified_member_manual_silent",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: true,
      guard_reason: "verified_member_manual_silent",
    };
  }
  const deterministicReply = conciergeReply?.text || buildKenjiLineReply(event, profile, options);
  const deterministicFirst = capabilityDecision.capability !== KENJI_CAPABILITIES.APPROVED_PUBLIC_KNOWLEDGE && capabilityDecision.capability !== KENJI_CAPABILITIES.SAFE_CONVERSATION;
  const cachedKnowledge = isEnabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)
    ? getCachedPublishedPerVoiceReply(env, intent)
    : "";
  const generated = deterministicFirst ? deterministicReply : (cachedKnowledge || deterministicReply);
  if (generated) {
    const perHandoffRequired = intent === "membership_pricing";
    return {
      text: generated,
      fallback: false,
      reply_source: (!deterministicFirst && cachedKnowledge) ? "knowledge" : "system_truth",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: (!deterministicFirst && cachedKnowledge) ? 1 : 0,
      guard_blocked: false,
      guard_reason: "",
      handoff_required: perHandoffRequired,
      handoff_reason: perHandoffRequired ? "membership_pricing:per_review" : "",
    };
  }

  if (capabilityDecision.capability === KENJI_CAPABILITIES.PROTECTED_AUTHORITY) {
    return {
      text: buildProtectedCapabilityReply(capabilityDecision),
      fallback: false,
      reply_source: "system_truth",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: true,
      guard_reason: `protected_authority_${capabilityDecision.requested_domain}`,
    };
  }

  let model = {};
  let knowledgeHits = 0;
  if (capabilityDecision.capability === KENJI_CAPABILITIES.SAFE_CONVERSATION && eventText && isEnabled(env.LINE_KENJI_MODEL_ENABLED) && options.modelEligible !== false) {
    const deadlineAt = Number(options.deadlineAt) || (Date.now() + KENJI_TOTAL_DEADLINE_MS);
    const grounding = await getModelGrounding(env, eventText, deadlineAt);
    knowledgeHits = grounding.length;
    const history = await buildKenjiLineConversationHistory({ env, event }).catch(() => ({
      enabled: true,
      available: false,
      turns: [],
      memory: {},
      coverage: { customer_messages: 0, confirmed_assistant_messages: 0, reply_history_complete: false },
      reason: "history_runtime_error",
    }));
    const contextual = KENJI_CONTEXTUAL_SHADOW_INTERNALS.fallbackUnderstanding({ history, event });
    const matrix = options?.continuity?.matrix || {};
    model = await generateKenjiModelReply({
      text: eventText,
      knowledge: grounding,
      env,
      deadline_at: deadlineAt,
      capability: capabilityDecision.capability,
      conversation_context: {
        turns: Array.isArray(history?.turns) ? history.turns.slice(-6) : [],
        relation: asString(contextual?.relation) || "standalone",
        contextual_relation: asString(contextual?.relation) || "standalone",
        referent_state: asString(contextual?.referent_state),
        needs_clarification: contextual?.needs_clarification === true,
        continuity_summary: asString(matrix?.continuity_summary || options?.continuity?.continuity_summary).slice(0, 500),
        important_open_loops: Array.isArray(matrix?.important_open_loops)
          ? matrix.important_open_loops.slice(0, 4)
          : Array.isArray(options?.continuity?.important_open_loops)
            ? options.continuity.important_open_loops.slice(0, 4)
            : [],
        history_available: history?.available === true,
        reply_history_complete: history?.coverage?.reply_history_complete === true,
      },
      validation_context: {
        inferred_capability: capabilityDecision.capability,
        requested_domain: capabilityDecision.requested_domain,
        deterministic_intent: intent,
        protected_context: capabilityDecision.capability === KENJI_CAPABILITIES.PROTECTED_AUTHORITY || capabilityDecision.capability === KENJI_CAPABILITIES.HUMAN_HANDOFF,
      },
    });
    if (model.success && model.text) {
      return {
        text: model.text,
        fallback: false,
        reply_source: "model",
        model_attempted: model.attempted,
        model_success: model.success,
        model_latency_ms: model.latency_ms,
        knowledge_hits: grounding.length,
        guard_blocked: model.guard_blocked,
        guard_reason: model.guard_reason,
      };
    }
  }

  // The deterministic conversation prompt is opt-in and applies only to
  // unprotected safe conversation. Protected and handoff paths have already
  // failed closed above and can never fall through to this sales prompt.
  if (
    isEnabled(env.LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED) &&
    capabilityDecision.capability === KENJI_CAPABILITIES.SAFE_CONVERSATION &&
    eventText
  ) {
    return {
      text: "สนใจสอบถามเรื่องสมาชิก ราคา หรือใช้บริการแบบไหนครับ บอกเปอร์ได้เลย เดี๋ยวช่วยดูทางที่เหมาะให้ครับ",
      fallback: false,
      reply_source: "deterministic_conversation",
      model_attempted: false,
      model_success: false,
      model_latency_ms: 0,
      knowledge_hits: 0,
      guard_blocked: false,
      guard_reason: "",
    };
  }
  // When deterministic conversation is disabled, silence remains intentional:
  // acknowledge the webhook with HTTP 200 without calling Reply or Push APIs.
  return {
    text: "",
    fallback: false,
    reply_source: "silent",
    model_attempted: Boolean(model.attempted),
    model_success: Boolean(model.success),
    model_latency_ms: Number(model.latency_ms) || 0,
    knowledge_hits: knowledgeHits,
    guard_blocked: Boolean(model.guard_blocked),
    guard_reason: asString(model.guard_reason),
  };
}

export async function deliverLineText(env = {}, lineUserId, text, options = {}) {
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  const to = asString(lineUserId);
  const safeText = sanitizeLineText(text);

  if (!options.trusted_event) return { ok: false, error: "trusted_event_required" };
  if (!token) return { ok: false, error: "line_token_missing" };
  if (!to) return { ok: false, error: "line_user_id_missing" };
  if (!safeText) return { ok: false, error: "line_text_missing" };
  if (options.noticeKey && text !== safeText) return { ok: false, error: "copy_changed" };

  const response = await fetch(LINE_PUSH_URL, {
    method: "POST",
    ...(options.noticeKey ? { redirect: "manual" } : {}),
    headers: {
      ...(options.noticeKey ? { "X-Line-Retry-Key": options.noticeKey } : {}),
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    signal: options.signal,
    body: JSON.stringify({
      to,
      messages: [{ type: "text", text: safeText }],
    }),
  });

  if (options.noticeKey) {
    const body = response.status === 200 ? await response.json().catch(() => null) : null;
    const sent = body?.sentMessages;
    return {
      ok: response.ok, status: response.status, requestId: response.headers.get("x-line-request-id"),
      accepted: Array.isArray(sent) && sent.length === 1 && typeof sent[0]?.id === "string" && !!sent[0].id.trim(),
    };
  }
  if (!response.ok) {
    return { ok: false, error: "line_push_failed", status: response.status };
  }

  return { ok: true, status: response.status };
}

export async function deliverLinePublicMenu(env = {}, lineUserId, options = {}) {
  if (restrictedReplyCategories(env)) return {ok:false,suppressed:true,error:'reply_category_silent'};
  return deliverLineText(env, lineUserId, PUBLIC_MENU_TEXT, options);
}

async function sendLineReply(env = {}, replyToken, text, options = {}) {
  if (restrictedReplyCategories(env)) return {ok:false,suppressed:true,error:'reply_category_silent'};
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  const safeText = sanitizeLineText(text);
  const reply = asString(replyToken);

  if (!options.trusted_event) return { ok: false, error: "trusted_event_required" };
  if (!token) return { ok: false, error: "line_token_missing" };
  if (!reply) return { ok: false, error: "reply_token_missing" };
  if (!safeText) return { ok: false, error: "line_text_missing" };

  let response;
  try {
    response = await fetch(LINE_REPLY_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        replyToken: reply,
        messages: [{ type: "text", text: safeText, ...(options.ems_album_navigation ? {quickReply:emsAlbumQuickReply()} : {}) }],
      }),
    });
  } catch (_) {
    return { ok: false, error: "line_reply_request_failed" };
  }

  if (!response.ok) return { ok: false, error: "line_reply_failed", status: response.status };
  return { ok: true, status: response.status };
}

async function fetchLineProfile(env = {}, userId = "") {
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  const id = asString(userId);
  if (!token || !id) return null;

  try {
    const response = await fetch(`${LINE_PROFILE_BASE_URL}/${encodeURIComponent(id)}`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}` },
    });

    if (!response.ok) return null;
    return response.json().catch(() => null);
  } catch (_) {
    return null;
  }
}

function getAirtableTable(env = {}) {
  return asString(env.AIRTABLE_SYNC_TABLE || env.AIRTABLE_TABLE_CONSOLE_INBOX_ID || DEFAULT_SYNC_TABLE);
}

function encodeFormulaValue(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function getHimaiSuppliersTable(env = {}) {
  return asString(env.HIMAI_SUPPLIERS_TABLE_ID || env.SHARED_SUPPLIERS_TABLE_ID || DEFAULT_HIMAI_SUPPLIERS_TABLE);
}

function supplierRegistrationDecision(text = "", guardReason = "", guardBlocked = false) {
  return {
    text,
    fallback: false,
    reply_source: "supplier_registration",
    model_attempted: false,
    model_success: false,
    model_latency_ms: 0,
    knowledge_hits: 0,
    guard_blocked: guardBlocked,
    guard_reason: guardReason,
  };
}

function airtableValues(value) {
  if (Array.isArray(value)) {
    return value.map((item) => (item && typeof item === "object" ? asString(item.name || item.value) : asString(item))).filter(Boolean);
  }
  return value === undefined || value === null ? [] : [asString(value)].filter(Boolean);
}

function hasHimaiShopScope(value) {
  const values = airtableValues(value).map((item) => item.toLowerCase());
  return !values.length || values.includes("himai shop");
}

async function registerHimaiSupplier(event = {}, env = {}, supplierName = "") {
  const lineUserId = getLineUserId({ event });
  if (!supplierName) {
    return supplierRegistrationDecision("กรุณาพิมพ์ชื่อ Supplier ต่อท้ายคำสั่ง เช่น Register himai ping ครับ", "supplier_name_missing");
  }
  if (!lineUserId) {
    return supplierRegistrationDecision("ไม่สามารถระบุบัญชี LINE นี้ได้ครับ กรุณาส่งข้อความใหม่จากแชตนี้อีกครั้ง", "line_user_missing", true);
  }

  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getHimaiSuppliersTable(env);
  if (!apiKey || !baseId || !table) return supplierRegistrationDecision("", "supplier_registry_unconfigured", true);

  try {
    const url = new URL("https://api.airtable.com/v0/" + baseId + "/" + encodeURIComponent(table));
    url.searchParams.set("pageSize", "10");
    url.searchParams.set("filterByFormula", 'LOWER({Supplier Name})=LOWER("' + encodeFormulaValue(supplierName) + '")');
    ["Supplier Name", "LINE User ID", "LINE Name", "LINE Status", "Last LINE Linked At", "Brand Scope", "Supplier Status"].forEach((field) => {
      url.searchParams.append("fields[]", field);
    });
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { authorization: "Bearer " + apiKey },
    });
    if (!response.ok) return supplierRegistrationDecision("ระบบ Supplier ยังไม่พร้อมเชื่อมต่อครับ กรุณาลองใหม่อีกครั้งหรือติดต่อ MMD", "supplier_registry_lookup_failed", true);

    const payload = await response.json().catch(() => ({}));
    const records = Array.isArray(payload?.records) ? payload.records : [];
    if (records.length === 0) return supplierRegistrationDecision("ไม่พบ Supplier ชื่อนี้ในระบบ Himai Shop ครับ กรุณาติดต่อ MMD ให้เพิ่ม Supplier ก่อน", "supplier_not_found", true);
    if (records.length !== 1) return supplierRegistrationDecision("พบชื่อ Supplier ซ้ำในระบบครับ กรุณาติดต่อ MMD ให้ตรวจสอบก่อนเชื่อมบัญชี", "supplier_name_ambiguous", true);

    const record = records[0];
    const fields = record?.fields || {};
    const supplierStatus = asString(fields["Supplier Status"]).toLowerCase();
    if (supplierStatus && supplierStatus !== "active") return supplierRegistrationDecision("Supplier นี้ยังไม่อยู่ในสถานะใช้งานของ Himai Shop ครับ กรุณาติดต่อ MMD", "supplier_not_active", true);
    if (!hasHimaiShopScope(fields["Brand Scope"])) return supplierRegistrationDecision("Supplier นี้ไม่ได้อยู่ในขอบเขตของ Himai Shop ครับ กรุณาติดต่อ MMD", "supplier_scope_mismatch", true);

    const existingLineUserId = asString(fields["LINE User ID"]);
    if (existingLineUserId && existingLineUserId !== lineUserId) {
      return supplierRegistrationDecision("ไม่สามารถเชื่อม Supplier นี้กับ LINE บัญชีนี้ได้ครับ เพราะมี LINE บัญชีอื่นเชื่อมอยู่แล้ว กรุณาติดต่อ MMD", "supplier_already_linked", true);
    }

    const profile = await fetchLineProfile(env, lineUserId);
    const patchResponse = await fetch(
      "https://api.airtable.com/v0/" + baseId + "/" + encodeURIComponent(table) + "/" + encodeURIComponent(asString(record.id)),
      {
        method: "PATCH",
        headers: {
          authorization: "Bearer " + apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fields: {
            "LINE User ID": lineUserId,
            "LINE Name": asString(profile?.displayName),
            "LINE Status": "Connected",
            "Last LINE Linked At": new Date().toISOString(),
          },
        }),
      },
    );
    if (!patchResponse.ok) return supplierRegistrationDecision("พบ Supplier แล้ว แต่บันทึกการเชื่อมต่อไม่สำเร็จครับ กรุณาลองใหม่อีกครั้ง", "supplier_registry_update_failed", true);

    return supplierRegistrationDecision("เชื่อม Supplier สำเร็จแล้วครับ\nจากนี้ " + (asString(fields["Supplier Name"]) || supplierName) + " จะได้รับรายงานการกระจายสินค้าของ Himai Shop ผ่าน LINE นี้ครับ");
  } catch (_) {
    return supplierRegistrationDecision("ระบบ Supplier ยังไม่พร้อมเชื่อมต่อครับ กรุณาลองใหม่อีกครั้งหรือติดต่อ MMD", "supplier_registry_runtime_error", true);
  }
}


async function findExistingLineEvent(env = {}, eventId = "", inboxId = "", options = {}) {
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getAirtableTable(env);
  if (!apiKey || !baseId || !table || (!eventId && !inboxId)) {
    if (options.throwOnUnavailable) throw new Error("line_inbox_lookup_unconfigured");
    return null;
  }

  const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`);
  url.searchParams.set("pageSize", "1");
  url.searchParams.set(
    "filterByFormula",
    `OR({line_id}=\"${encodeFormulaValue(eventId)}\",{inbox_id}=\"${encodeFormulaValue(inboxId)}\")`,
  );

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { authorization: `Bearer ${apiKey}` },
    signal: options.signal,
  });

  if (!response.ok) {
    if (options.throwOnUnavailable) throw new Error("line_inbox_lookup_failed");
    return null;
  }
  const payload = await response.json().catch(() => ({}));
  if (restrictedReplyCategories(env) && options.throwOnUnavailable && (!Array.isArray(payload?.records) || payload.offset ||
      payload.records.some(row=>!row?.id))) throw new Error("invalid_inbox_lookup");
  return Array.isArray(payload?.records) ? payload.records[0] || null : null;
}

// The operational lanes can return before legacy intake. Read only an
// already persisted, unambiguous receipt for the exact event; never backfill.
export async function findConfirmedOperationalIntake(env, event) {
  const key = kenjiIntakeEventKey(event);
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getAirtableTable(env);
  if (!/^[A-Za-z0-9_-]{1,155}$/.test(key) || !apiKey || !baseId || !table) return null;
  const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`);
  url.searchParams.set("filterByFormula", `AND({source}="line",{line_id}="${key}")`);
  url.searchParams.set("maxRecords", "2");
  for (const field of ["source", "line_id", "inbox_id"]) url.searchParams.append("fields[]", field);
  try {
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      redirect: "manual",
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) return null;
    const { records } = await response.json();
    if (!Array.isArray(records) || records.length !== 1) return null;
    const [row] = records;
    return row?.id && row.fields?.line_id === key && row.fields?.source === "line"
      ? { id: row.id, inbox_id: row.fields.inbox_id }
      : null;
  } catch {
    return null;
  }
}

export async function getLineOwnerTakeoverState(env = {}, lineUserId = "", continuity = {}, options = {}) {
  if (!options.skipPerCase) {
    const perCase = await readKenjiPerTakeover(env, lineUserId);
    if (perCase.ok !== true || perCase.taken === true) return { ok: perCase.ok === true, active: perCase.taken === true,
      reason: perCase.taken === true ? "owner_takeover" : "per_case_unavailable", source: "telegram_per_case" };
  }
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const inboxTable = getAirtableTable(env);
  if (!apiKey || !baseId || !inboxTable || !lineUserId) {
    return { ok: false, active: false, reason: "takeover_lookup_unconfigured", source: "none" };
  }

  const canonicalControls = options?.canonical !== false;
  const matrix = canonicalControls ? (continuity?.matrix || {}) : {};
  const matrixStage = asString(matrix?.conversation_stage).toLowerCase();
  const matrixReason = asString(matrix?.handoff_reason).toLowerCase();
  const matrixHandoff = matrix?.handoff_required === true &&
    /^(?:per|owner|human|mmd_review)$/i.test(asString(matrix?.handoff_owner)) &&
    (
      /^(?:human_takeover|awaiting_human|handoff_per|paused)$/.test(matrixStage) ||
      /(?:owner_takeover|human_takeover|per_is_speaking|manual_takeover)/.test(matrixReason)
    );

  const inboxUrl = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(inboxTable)}`);
  inboxUrl.searchParams.set("pageSize", "1");
  inboxUrl.searchParams.set("filterByFormula", `AND({line_user_id}="${encodeFormulaValue(lineUserId)}",{status}="processing")`);

  const candidates = [
    asString(matrix?.matrix_id),
    asString(continuity?.conversation_hash),
    asString(matrix?.conversation_scope),
  ].filter(Boolean).slice(0, 3);
  const controlsTable = canonicalControls ? asString(env.AIRTABLE_TABLE_KENJI_CONVERSATION_CONTROLS_ID || KENJI_CONVERSATION_CONTROLS_TABLE_FALLBACK) : "";
  const controlsUrl = candidates.length && controlsTable
    ? new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(controlsTable)}`)
    : null;
  if (controlsUrl) {
    controlsUrl.searchParams.set("pageSize", "3");
    controlsUrl.searchParams.set("maxRecords", "3");
    controlsUrl.searchParams.set(
      "filterByFormula",
      candidates.length === 1
        ? `{conversation_id}="${encodeFormulaValue(candidates[0])}"`
        : `OR(${candidates.map((value) => `{conversation_id}="${encodeFormulaValue(value)}"`).join(",")})`,
    );
    controlsUrl.searchParams.set("sort[0][field]", "updated_at");
    controlsUrl.searchParams.set("sort[0][direction]", "desc");
    ["conversation_id", "control_status", "action", "version", "updated_at"].forEach((field) => controlsUrl.searchParams.append("fields[]", field));
  }

  try {
    const headers = { authorization: `Bearer ${apiKey}` };
    const [inboxResponse, controlsResponse] = await Promise.all([
      fetch(inboxUrl.toString(), { method: "GET", headers, signal: options.signal }),
      controlsUrl ? fetch(controlsUrl.toString(), { method: "GET", headers, signal: options.signal }) : Promise.resolve(null),
    ]);
    if (!inboxResponse.ok || (controlsResponse && !controlsResponse.ok)) {
      return { ok: false, active: matrixHandoff, reason: "takeover_lookup_failed", source: matrixHandoff ? "matrix_handoff" : "lookup_failed" };
    }

    const inboxPayload = await inboxResponse.json().catch(() => ({}));
    if (restrictedReplyCategories(env) && !Array.isArray(inboxPayload?.records)) return {ok:false};
    const inboxActive = Array.isArray(inboxPayload?.records) && inboxPayload.records.length > 0;
    if (inboxActive) return { ok: true, active: true, reason: "console_processing", source: "console_inbox" };
    if (matrixHandoff) return { ok: true, active: true, reason: "matrix_handoff", source: "conversation_matrix" };

    if (controlsResponse) {
      const controlsPayload = await controlsResponse.json().catch(() => ({}));
      if (restrictedReplyCategories(env) && (!Array.isArray(controlsPayload?.records) ||
          controlsPayload.records.some(row=>!["active","paused","released","resumed"].includes(asString(row?.fields?.control_status).toLowerCase()))))
        return {ok:false};
      const latest = Array.isArray(controlsPayload?.records) ? controlsPayload.records[0] : null;
      const status = asString(latest?.fields?.control_status).toLowerCase();
      if (["active", "paused"].includes(status)) return { ok: true, active: true, reason: `control_${status}`, source: "conversation_control" };
      if (["released", "resumed"].includes(status)) return { ok: true, active: false, reason: `control_${status}`, source: "conversation_control" };
    }
    return { ok: true, active: false, reason: "", source: "none" };
  } catch (_) {
    return { ok: false, active: matrixHandoff, reason: "takeover_lookup_failed", source: matrixHandoff ? "matrix_handoff" : "lookup_failed" };
  }
}
function getStableLineMessageId(event = {}) {
  return asString(event?.message?.id || event?.webhookEventId);
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value || "")));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function claimPricingHandoff(env, event) {
  const eventId = getStableLineMessageId(event);
  const lineUserId = getLineUserId({ event });
  const timestamp = Number(event?.timestamp);
  const age = Date.now() - timestamp;
  // Claims live for 24h. The event window ends first, including clock-skew
  // tolerance, so claim expiry cannot reopen an old signed event for replay.
  if (!eventId || !lineUserId || !Number.isFinite(timestamp) || timestamp <= 0 || age < -60_000 || age >= 24 * 60 * 60 * 1000 - 60_000) {
    return { ok: false, reason: "pricing_handoff_event_invalid" };
  }
  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get) {
    return { ok: false, reason: "pricing_handoff_claim_unavailable" };
  }
  const controller = new AbortController();
  let timer;
  try {
    const key = await sha256Hex(`pricing:${lineUserId}:${eventId}`);
    const subject = await sha256Hex(lineUserId);
    const stub = env.KENJI_MODEL_DEDUPE.get(env.KENJI_MODEL_DEDUPE.idFromName(`kenji-line-pricing-handoff-v1:${subject}`));
    const request = async (body) => {
      // Reuse the existing transactional claim API in an isolated object scope.
      // This endpoint has no model calls or model quota side effects.
      const response = await stub.fetch("https://kenji-model-dedupe.internal/campaign-lead/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, ...body }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok || payload?.ok !== true) throw new Error("pricing_claim_failed");
      return payload;
    };
    return await Promise.race([
      (async () => {
        const claim = await request({ action: "claim" });
        if (claim.claimed !== true) return { ok: false, reason: "pricing_handoff_duplicate_claim" };
        // Commit BEFORE any Matrix/LINE side effect. Unknown write or delivery
        // outcomes must never release the claim and repeat the customer action.
        const committed = await request({ action: "commit", claim_token: claim.claim_token });
        return committed.committed === true
          ? { ok: true }
          : { ok: false, reason: "pricing_handoff_claim_unconfirmed" };
      })(),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve({ ok: false, reason: "pricing_handoff_claim_timeout" });
        }, 1000);
      }),
    ]);
  } catch {
    return { ok: false, reason: "pricing_handoff_claim_unavailable" };
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function claimKenjiModelEvent(env = {}, event = {}, {currentIntake} = {}) {
  if (event?.deliveryContext?.isRedelivery === true) return { eligible: false, deduped: true, reason: "line_redelivery" };
  const eventId = getStableLineMessageId(event);
  if (!eventId) return { eligible: false, deduped: false, reason: "stable_message_id_missing" };
  const lineUserId = getLineUserId({ event });
  if (!lineUserId) return { eligible: false, deduped: false, reason: "model_canary_user_missing", canary_eligible: false, rate_limited: false };
  const cohort = parseHashAllowlist(env.LINE_KENJI_MODEL_CANARY_HASHES);
  if (!cohort.valid) return { eligible: false, deduped: false, reason: "model_canary_config_malformed", canary_eligible: false, rate_limited: false };
  const userHash = await sha256Hex(lineUserId);
  if (!cohort.hashes.has(userHash)) return { eligible: false, deduped: false, reason: "model_canary_not_eligible", canary_eligible: false, rate_limited: false };

  const canaryDeadline = readOneUseCanary(env);
  if (canaryDeadline !== null && (!canaryDeadline || cohort.hashes.size !== 1 ||
      !currentIntake || event?.source?.type !== "user" ||
      !Number.isFinite(Number(event?.timestamp)) || Number(event.timestamp) < canaryDeadline - 300_000 ||
      Number(event.timestamp) >= canaryDeadline)) {
    return { eligible: false, deduped: false, reason: "model_one_use_canary_ineligible" };
  }

  // Console Inbox eligibility is resolved before the atomic DO claim so an
  // event rejected before model eligibility does not consume model quota.
  // The DO remains the race-safe message-id and quota correctness gate.
  const inboxController = new AbortController();
  const inboxTimer = setTimeout(() => inboxController.abort("line_inbox_dedupe_timeout"), LINE_MODEL_DEDUPE_LOOKUP_TIMEOUT_MS);
  try {
    const existing = await findExistingLineEvent(env, eventId, `line_${eventId}`, {
      signal: inboxController.signal,
      throwOnUnavailable: true,
    });
    if (currentIntake) {
      // Seed records intake before choosing a reply. Only this request's newly
      // persisted row may proceed to the existing atomic model claim.
      if (currentIntake.deduped !== false || currentIntake.skipped ||
          currentIntake.inbox_id !== `line_${eventId}` || !existing?.id || existing.id !== currentIntake.id) {
        return { eligible: false, deduped: false, reason: "model_intake_not_confirmed" };
      }
    } else if (existing?.id) return { eligible: false, deduped: true, reason: "message_id_processed", canary_eligible: true, rate_limited: false };
  } catch (_) {
    return { eligible: false, deduped: false, reason: "line_inbox_dedupe_unavailable", canary_eligible: true, rate_limited: false };
  } finally {
    clearTimeout(inboxTimer);
  }

  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get) {
    return { eligible: false, deduped: false, reason: "model_dedupe_binding_missing", canary_eligible: true, rate_limited: false };
  }

  const key = await sha256Hex(eventId);
  const quotaLimit = boundedInteger(env.LINE_KENJI_MODEL_MAX_ATTEMPTS_PER_WINDOW, KENJI_MODEL_QUOTA_DEFAULT_LIMIT, 1, 20);
  const quotaWindowSeconds = boundedInteger(env.LINE_KENJI_MODEL_QUOTA_WINDOW_SECONDS, KENJI_MODEL_QUOTA_DEFAULT_WINDOW_SECONDS, 60, 86400);
  const quotaWindow = Math.floor(Date.now() / (quotaWindowSeconds * 1000));
  const dedupeController = new AbortController();
  const timeout = new Promise((_, reject) => {
    const timer = setTimeout(() => {
      dedupeController.abort("kenji_model_dedupe_timeout");
      reject(Object.assign(new Error("model_dedupe_timeout"), { code: "MODEL_DEDUPE_TIMEOUT" }));
    }, KENJI_MODEL_DEDUPE_TIMEOUT_MS);
    dedupeController.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });
  try {
    const objectId = env.KENJI_MODEL_DEDUPE.idFromName("kenji-line-model-idempotency-v1");
    const request = env.KENJI_MODEL_DEDUPE.get(objectId).fetch("https://kenji-model-dedupe.internal/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, quota_key: userHash, quota_limit: quotaLimit, quota_window: quotaWindow, quota_window_seconds: quotaWindowSeconds, canary_deadline: canaryDeadline ?? undefined }),
      signal: dedupeController.signal,
    });
    const response = await Promise.race([request, timeout]);
    // Aborting a fetch can invalidate the response stream in workerd.
    const result = await response.json().catch(() => ({}));
    dedupeController.abort("kenji_model_dedupe_complete");
    if (!response.ok || result?.ok !== true) return { eligible: false, deduped: false, reason: "model_dedupe_unavailable", canary_eligible: true, rate_limited: false, quota_window: quotaWindowSeconds };
    if (result.claimed !== true) return { eligible: false, deduped: true, reason: "message_id_claimed", canary_eligible: true, rate_limited: false, quota_window: quotaWindowSeconds };
    if (result.quota_allowed !== true) return { eligible: false, deduped: false, reason: "model_quota_exceeded", canary_eligible: true, rate_limited: true, quota_window: quotaWindowSeconds };
  } catch (error) {
    dedupeController.abort("kenji_model_dedupe_failed");
    return { eligible: false, deduped: false, reason: error?.code === "MODEL_DEDUPE_TIMEOUT" ? "model_dedupe_timeout" : "model_dedupe_unavailable", canary_eligible: true, rate_limited: false, quota_window: quotaWindowSeconds };
  }

  return { eligible: true, deduped: false, reason: "", canary_eligible: true, rate_limited: false, quota_window: quotaWindowSeconds, canaryDeadline };
}

async function requestLineCardCampaignLeadClaim(env = {}, key = "", action = "claim", claimToken = "") {
  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get) {
    return { ok: false, claimed: false, reason: "campaign_lead_dedupe_binding_missing" };
  }
  try {
    const objectId = env.KENJI_MODEL_DEDUPE.idFromName("kenji-line-card-21829530-lead-v1");
    const response = await env.KENJI_MODEL_DEDUPE.get(objectId).fetch("https://kenji-model-dedupe.internal/campaign-lead/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, key, claim_token: claimToken }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) return { ok: false, claimed: false, reason: "campaign_lead_dedupe_unavailable" };
    return { ...payload, claim_key: key, reason: action === "claim" && payload.claimed === false ? "campaign_lead_already_claimed" : "" };
  } catch (_) {
    return { ok: false, claimed: false, reason: "campaign_lead_dedupe_unavailable" };
  }
}

async function claimLineCardCampaignLead(env = {}, event = {}, action = "claim", claimToken = "") {
  const eventId = getStableLineMessageId(event);
  if (!eventId) return { ok: false, claimed: false, reason: "stable_message_id_missing" };
  const key = await sha256Hex(`${LINE_CARD_21829530_ID}:${eventId}`);
  return requestLineCardCampaignLeadClaim(env, key, action, claimToken);
}

export async function lineCardCampaignContext(env = {}, lineUserId = "", action = "get", context = null) {
  if (!lineUserId) return { ok: false, found: false, reason: "campaign_context_user_missing" };
  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get) {
    return { ok: false, found: false, reason: "campaign_context_binding_missing" };
  }
  try {
    const userHash = await sha256Hex(lineUserId);
    const objectId = env.KENJI_MODEL_DEDUPE.idFromName(`kenji-line-card-21829530-context-v1:${userHash}`);
    const response = await env.KENJI_MODEL_DEDUPE.get(objectId).fetch("https://kenji-model-dedupe.internal/campaign-lead/context", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, context }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) return { ok: false, found: false, reason: "campaign_context_unavailable" };
    if ((action === "get" || action === "claim") && payload?.found === true) {
      if (action === "claim" && context?.expected_lead_inbox_id &&
          payload?.context?.lead_inbox_id !== context.expected_lead_inbox_id) {
        if (payload.claimed === true) await lineCardCampaignContext(env, lineUserId, "release", { claim_token: payload.claim_token, expected_lead_inbox_id: payload?.context?.lead_inbox_id });
        return { ok: true, found: false, reason: "campaign_context_wrong_lead" };
      }
      const claimKey = asString(payload?.context?.lead_claim_key);
      const claimToken = asString(payload?.context?.lead_claim_token);
      if (!/^[a-f0-9]{64}$/.test(claimKey) || !claimToken) {
        if (action === "claim" && payload?.claimed === true) await lineCardCampaignContext(env, lineUserId, "release", { claim_token: payload.claim_token, expected_lead_inbox_id: payload?.context?.lead_inbox_id });
        return { ...payload, committed: false, reason: "campaign_context_link_missing" };
      }
      const claim = await requestLineCardCampaignLeadClaim(env, claimKey, "status", claimToken);
      if (action === "claim" && payload?.claimed === true && claim?.committed !== true) {
        await lineCardCampaignContext(env, lineUserId, "release", { claim_token: payload.claim_token, expected_lead_inbox_id: payload?.context?.lead_inbox_id });
      }
      return {
        ...payload,
        committed: claim?.committed === true,
        reason: claim?.committed === true ? "" : "campaign_context_uncommitted",
      };
    }
    return payload;
  } catch (_) {
    return { ok: false, found: false, reason: "campaign_context_unavailable" };
  }
}

export async function pinLineCardLeadOrder(env, event, { action = "pin_order", receivedAt = Date.now() } = {}) {
  const messageId = getStableLineMessageId(event);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(messageId)) return undefined;
  const timestamp = event.timestamp;
  const order = await lineCardCampaignContext(env, getLineUserId({ event }), action, {
    expected_lead_inbox_id: `line_${messageId}`,
    occurred_at: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : receivedAt,
    redelivery: event.deliveryContext?.isRedelivery === true,
  });
  return order.observed === true ? order.lead_order : undefined;
}

export async function enqueueLineCardIngress(env, event, subjectHash, { expectedLeadMessageId, leadOrder } = {}) {
  const eventId = asString(event?.message?.id);
  const webhookEventId = asString(event?.webhookEventId || eventId);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(eventId) || !/^[A-Za-z0-9_-]{1,120}$/.test(webhookEventId)) {
    return { error: "campaign_event_id_missing" };
  }
  try {
    const binding = env.KENJI_MODEL_DEDUPE;
    const key = await sha256Hex(webhookEventId);
    const messageKey = await sha256Hex(eventId);
    const aliasStub = binding.get(binding.idFromName(`line-card-message-v1:${messageKey}`));
    const aliasResponse = await aliasStub.fetch("https://kenji-model-dedupe.internal/campaign-lead/message-alias", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "bind", message_id: eventId, receipt_id: key, webhook_event_id: webhookEventId, subject_hash: subjectHash }),
    });
    const alias = await aliasResponse.json();
    if (!aliasResponse.ok) return { error: "campaign_ingress_unavailable" };
    if (alias.cancelled === true) return {};
    if (expectedLeadMessageId === undefined) {
      leadOrder ??= await pinLineCardLeadOrder(env, event);
      if (!leadOrder) return { error: "campaign_lead_order_unavailable" };
    }
    const stub = binding.get(binding.idFromName(`line-card-ingress-v1:${key}`));
    const response = await stub.fetch("https://kenji-model-dedupe.internal/campaign-lead/ingress", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "enqueue", event, receipt_id: key, expected_lead_message_id: expectedLeadMessageId, lead_order: leadOrder }),
    });
    const result = await response.json();
    if (!response.ok || (result.accepted !== true && result.cancelled !== true)) return { error: "campaign_ingress_unavailable" };
    if (result.accepted !== true) return {};
    if (leadOrder && leadOrder.archive_only !== true && ["pending", "processing"].includes(result.status)) {
      const accepted = await lineCardCampaignContext(env, getLineUserId({ event }), "accept_order", {
        expected_lead_inbox_id: `line_${eventId}`,
      });
      if (!accepted.ok) return { error: "campaign_lead_order_unavailable" };
    }
    return { stub };
  } catch (_) {
    return { error: "campaign_ingress_unavailable" };
  }
}

function buildConsoleInboxRecord(event = {}, profile = null, intent = "", metadata = null) {
  const eventId = getLineEventId(event);
  const inboxId = `line_${eventId}`;
  const text = getLineEventText(event);
  const lineUserId = getLineUserId({ event });

  return {
    fields: {
      inbox_id: inboxId,
      source: "line",
      intent: intent || inferLineIntent(text, event),
      member_name: asString(profile?.displayName),
      line_user_id: lineUserId,
      line_id: eventId,
      admin_note: text || `[${event?.type || "unknown"}] LINE event`,
      payload_json: JSON.stringify({
        source_channel: "line",
        source_user_id: lineUserId,
        source_message_id: eventId,
        received_at: new Date().toISOString(),
        parsed_intent: intent || inferLineIntent(text, event),
        raw_text: text,
        ...(metadata && typeof metadata === "object" ? metadata : {}),
      }),
      status: "new",
    },
  };
}

async function writeLineEventToConsoleInbox(env = {}, event = {}, profile = null, intent = "", metadata = null, options = {}) {
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getAirtableTable(env);
  const eventId = getLineEventId(event);
  const inboxId = `line_${eventId}`;

  if (!apiKey || !baseId || !table) {
    return { skipped: true, reason: "airtable_env_missing", deduped: false };
  }

  const strict = restrictedReplyCategories(env) && Boolean(env[KENJI_LINE_INTAKE_RECEIPTS]);
  const existing = await findExistingLineEvent(env, eventId, inboxId, { signal: options.signal, throwOnUnavailable: strict });
  if (existing?.id) return { id: existing.id, deduped: true, inbox_id: existing.fields?.inbox_id };

  const record = buildConsoleInboxRecord(event, profile, intent, metadata);
  const response = await fetch(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(record),
    signal: options.signal,
  });

  if (!response.ok) return { skipped: true, reason: "airtable_write_failed", status: response.status, deduped: false };
  const payload = await response.json().catch(() => ({}));
  if (strict && ["inbox_id","line_id","line_user_id"].some(k => !record.fields[k] || payload?.fields?.[k] !== record.fields[k]))
    return { skipped: true, reason: "intake_identity_mismatch" };
  return { id: payload?.id || "", deduped: false, inbox_id: payload?.id ? record.fields.inbox_id : undefined };
}

async function writeLineCardCampaignEventToConsoleInbox(env = {}, event = {}, metadata = null) {
  const controller = new AbortController();
  const timeoutMs = boundedInteger(
    env.LINE_CARD_21829530_QUEUE_TIMEOUT_MS,
    LINE_CARD_CAMPAIGN_QUEUE_TIMEOUT_MS,
    10,
    30000,
  );
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort("campaign_lead_queue_timeout");
      reject(Object.assign(new Error("campaign_lead_queue_timeout"), { code: "CAMPAIGN_LEAD_QUEUE_TIMEOUT" }));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      writeLineEventToConsoleInbox(env, event, null, "note_only", metadata, { signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort("campaign_lead_queue_complete");
  }
}

function buildLineCardCampaignLeadMetadata(trigger = {}) {
  return {
    parsed_intent: "card_campaign_lead",
    campaign_key: trigger.campaign_key,
    card_id: trigger.card_id,
    card_trigger: trigger.card_trigger,
    display_intent: trigger.display_intent || null,
    action_type: trigger.action_type,
    asset_version: "line_oa_manager_live_2026-09-26",
    media_creative_approval: "unverified",
    campaign_attribution: "line_card_action_text",
    lead_stage: "interest_received",
    owner_queue: "MMD — Console Inbox",
    handoff_owner: "per",
    handoff_status: "queued",
    model_resolution_status: trigger.model_resolution_status,
    canonical_model_id: trigger.canonical_model_id,
    job_binding_required: true,
    auto_rate: "disabled",
    approved_model_detail: false,
    brief: { date: null, time: null, location: null, work_type: null },
  };
}

function buildLineCardCampaignBriefMetadata(context = {}) {
  return {
    parsed_intent: "card_campaign_brief",
    campaign_key: context.campaign_key,
    card_id: context.card_id,
    card_trigger: context.card_trigger,
    display_intent: context.display_intent || null,
    action_type: context.action_type || "text",
    asset_version: "line_oa_manager_live_2026-09-26",
    campaign_attribution: "line_card_followup_brief",
    lead_inbox_id: context.lead_inbox_id,
    lead_stage: "brief_received",
    owner_queue: "MMD — Console Inbox",
    handoff_owner: "per",
    handoff_status: "queued",
    model_resolution_status: "unresolved",
    canonical_model_id: null,
    job_binding_required: true,
    auto_rate: "disabled",
    approved_model_detail: false,
  };
}

function buildLineCardLeadReply() {
  return "ได้รับชื่อ Model ที่ส่งมาแล้วครับ เปอร์จะตรวจข้อมูลที่เปิดเผยได้ก่อนตอบครับ";
}

function buildLineCardBriefReply() {
  return "ได้รับข้อความเพิ่มเติมแล้วครับ เปอร์จะตรวจข้อมูลให้ครับ";
}

export async function pushLinePublicMenu(input = {}, env = {}, request = null) {
  const trusted = hasTrustedEvent(input, request);
  if (!trusted) return { ok: false, error: "trusted_event_required" };

  const lineUserId = getLineUserId(input);
  if (!lineUserId) return { ok: false, error: "line_user_id_missing" };

  return deliverLinePublicMenu(env, lineUserId, { trusted_event: true });
}

export async function linkRichMenuToUser(env = {}, lineUserId, richMenuId) {
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  const userId = asString(lineUserId);
  const menuId = asString(richMenuId);

  if (!token) return { ok: false, error: "line_token_missing" };
  if (!userId) return { ok: false, error: "line_user_id_missing" };
  if (!menuId) return { ok: false, error: "rich_menu_id_missing" };

  const response = await fetch(`${LINE_RICH_MENU_LINK_URL}/${encodeURIComponent(userId)}/richmenu/${encodeURIComponent(menuId)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });

  if (!response.ok) return { ok: false, error: "line_rich_menu_link_failed", status: response.status };
  return { ok: true, status: response.status };
}

export function getRichMenuIdForTarget(env = {}, target) {
  const normalized = asString(target).toLowerCase();
  if (normalized === "public_member") return asString(env.LINE_RICH_MENU_PUBLIC_ID);
  if (normalized === "private_member") return asString(env.LINE_RICH_MENU_PRIVATE_ID || env.LINE_RICH_MENU_MEMBER_ID);
  if (normalized === "renewal") return asString(env.LINE_RICH_MENU_RENEWAL_ID);
  if (normalized === "blackcard") return asString(env.LINE_RICH_MENU_BLACKCARD_ID);
  return "";
}

function normalizeRichMenuState(value) {
  return asString(value)
    .toLowerCase()
    .replace(/[_\s-]+/g, "_");
}

export function resolveRichMenuTarget(input = {}) {
  const membershipState = normalizeRichMenuState(input.membership_state || input.membershipState || input.member_status);
  const packageState = normalizeRichMenuState(input.package_state || input.packageState || input.package_status);
  const tier = normalizeRichMenuState(input.tier || input.member_tier || input.package_tier);

  if (tier === "blackcard" || tier === "black_card") return "blackcard";
  if (membershipState === "expired" || packageState === "expired" || membershipState === "renewal_due") return "renewal";
  if (membershipState === "active" || packageState === "current" || packageState === "active") return "private_member";
  return "public_member";
}

function richMenuBounds(x, y, width, height) {
  return { x, y, width, height };
}

function mmdbkkMembershipUrl(entryRoute, extra = "") {
  return `https://mmdbkk.com/sigil/member/membership?source=line&entry_route=${entryRoute}${extra}`;
}

function memberLiffUrl(intent = "status", view = "profile") {
  const url = new URL(`https://miniapp.line.me/${MEMBER_LIFF_ID}/`);
  url.searchParams.set("intent", intent);
  url.searchParams.set("view", view);
  return url.toString();
}

export function createPublicWorldRichMenuDraft() {
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: "MMD Public World",
    chatBarText: "MMD",
    areas: [
      { bounds: richMenuBounds(0, 0, 833, 843), action: { type: "message", text: "Hi Per" } },
      { bounds: richMenuBounds(834, 0, 833, 843), action: { type: "uri", uri: memberLiffUrl("signup", "signup") } },
      { bounds: richMenuBounds(1667, 0, 833, 843), action: { type: "uri", uri: memberLiffUrl("status", "profile") } },
      { bounds: richMenuBounds(0, 843, 833, 843), action: { type: "uri", uri: mmdbkkMembershipUrl("booking_request", "&service=dinner_travel") } },
      { bounds: richMenuBounds(834, 843, 833, 843), action: { type: "uri", uri: MEMBER_PAYMENT_URL } },
      { bounds: richMenuBounds(1667, 843, 833, 843), action: { type: "message", text: "Hi MMD" } },
    ],
  };
}

export const buildPublicWorldRichMenu = createPublicWorldRichMenuDraft;

export function createPrivateMemberRichMenuDraft() {
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: "MMD Private Member",
    chatBarText: "MMD",
    areas: [
      { bounds: richMenuBounds(0, 0, 833, 843), action: { type: "uri", uri: memberLiffUrl("status", "profile") } },
      { bounds: richMenuBounds(834, 0, 833, 843), action: { type: "uri", uri: memberLiffUrl("status", "points") } },
      { bounds: richMenuBounds(1667, 0, 833, 843), action: { type: "uri", uri: MEMBER_RENEWAL_URL } },
      {
        bounds: richMenuBounds(0, 843, 833, 843),
        action: {
          type: "postback",
          data: "mmd_action=private_support&source=private_rich_menu",
          displayText: "Private Support",
        },
      },
      { bounds: richMenuBounds(834, 843, 833, 843), action: { type: "uri", uri: MEMBER_PAYMENT_URL } },
      { bounds: richMenuBounds(1667, 843, 833, 843), action: { type: "message", text: "Hi MMD" } },
    ],
  };
}

function buildMinimalPublicWorldRichMenu() {
  return {
    size: { width: 2500, height: 1686 },
    selected: true,
    name: "MMD Public World Minimal",
    chatBarText: "MMD",
    areas: [{ bounds: richMenuBounds(0, 0, 2500, 1686), action: { type: "message", text: "Hi Per" } }],
  };
}

function buildPublicWorldRichMenuVariant(kind = "full") {
  if (kind === "minimal") return buildMinimalPublicWorldRichMenu();
  const draft = buildPublicWorldRichMenu();
  if (kind === "no-postback") {
    return {
      ...draft,
      areas: draft.areas.map((area, index) => (
        area.action.type === "postback" || index === 5 ? { ...area, action: { type: "message", text: "Hi Per" } } : area
      )),
    };
  }
  if (kind === "message-only") {
    return {
      ...draft,
      areas: draft.areas.map((area) => ({ ...area, action: { type: "message", text: "Hi Per" } })),
    };
  }
  if (kind === "uri-only") {
    return {
      ...draft,
      areas: draft.areas.map((area, index) => ({
        ...area,
        action: { type: "uri", uri: mmdbkkMembershipUrl(index === 0 ? "public_membership" : "member_status") },
      })),
    };
  }
  return draft;
}

function requireLineToken(env = {}) {
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) return { ok: false, error: "line_token_missing" };
  return { ok: true, token };
}

function safeJsonParse(rawBody) {
  try {
    return JSON.parse(rawBody);
  } catch (_) {
    return null;
  }
}

function lineSafeReason(status = 0) {
  if (status === 400) return "payload_invalid";
  if (status === 401 || status === 403) return "line_auth_failed";
  if (status === 404) return "line_resource_missing";
  if ([429, 500, 502, 503, 504].includes(Number(status))) return "line_upstream_unavailable";
  return "line_api_unknown_error";
}

function sanitizeLineErrorExcerpt(rawText = "") {
  let value = asString(rawText);
  value = value.replace(/authorization\s*[:=]\s*bearer\s+[^\s",}]+/gi, "[auth-redacted]");
  value = value.replace(/bearer\s+[A-Za-z0-9._~+/=-]+/gi, "[auth-redacted]");
  value = value.replace(/(channel[_\s-]?access[_\s-]?token|secret|token|api[_\s-]?key)\s*[:=]\s*["']?[^"',}\s]+/gi, "[secret-redacted]");
  value = value.replace(/richmenu-[A-Za-z0-9_-]+/gi, "[richmenu-id-redacted]");
  value = value.replace(/U[a-f0-9]{32}/gi, "[line-user-redacted]");
  return value.slice(0, 300);
}

function safeLineApiError(operation, response, rawText = "", options = {}) {
  const status = Number(response?.status || 0);
  const excerpt = options.debug ? sanitizeLineErrorExcerpt(rawText) : "";
  return {
    ok: false,
    error: "line_api_failed",
    operation,
    line_status: status,
    safe_reason: lineSafeReason(status),
    ...(excerpt ? { line_error_excerpt: excerpt } : {}),
  };
}

async function lineApiJson(env = {}, url, init = {}, options = {}) {
  const token = requireLineToken(env);
  if (!token.ok) return token;
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token.token}`,
        "content-type": "application/json",
        ...(init.headers || {}),
      },
    });
    const rawText = await response.text().catch(() => "");
    const data = rawText ? safeJsonParse(rawText) || {} : {};
    if (!response.ok) return safeLineApiError(options.operation || "line_api_json", response, rawText, options);
    return { ok: true, status: response.status, data };
  } catch (_) {
    return { ok: false, error: "line_api_fetch_failed" };
  }
}

async function lineApiRaw(env = {}, url, init = {}, options = {}) {
  const token = requireLineToken(env);
  if (!token.ok) return token;
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token.token}`,
        ...(init.headers || {}),
      },
    });
    const rawText = await response.text().catch(() => "");
    if (!response.ok) return safeLineApiError(options.operation || "line_api_raw", response, rawText, options);
    return { ok: true, status: response.status };
  } catch (_) {
    return { ok: false, error: "line_api_fetch_failed" };
  }
}

function sanitizeRichMenuList(payload = {}) {
  const richmenus = Array.isArray(payload.richmenus) ? payload.richmenus : [];
  return richmenus.map((menu) => ({
    richMenuId: asString(menu.richMenuId),
    name: asString(menu.name),
    chatBarText: asString(menu.chatBarText),
    selected: menu.selected === true,
    areas_count: Array.isArray(menu.areas) ? menu.areas.length : 0,
  }));
}

async function readJson(request) {
  try {
    return await request.json();
  } catch (_) {
    return null;
  }
}

async function handleRichMenuSync(request, env) {
  if (!hasInternalAuth(request, env)) return json({ ok: false, error: "internal_auth_required" }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_json" }, 400);

  const lineUserId = getLineUserId(body);
  if (!lineUserId) return json({ ok: false, error: "line_user_id_missing" }, 400);

  const richMenuTarget = resolveRichMenuTarget(body);
  const richMenuId = getRichMenuIdForTarget(env, richMenuTarget);
  if (!richMenuId) return json({ ok: false, error: "rich_menu_id_missing", rich_menu_target: richMenuTarget }, 400);

  const linked = await linkRichMenuToUser(env, lineUserId, richMenuId);
  if (!linked.ok) {
    return json({ ok: false, ...linked, rich_menu_target: richMenuTarget, line_user_id: lineUserId }, linked.error === "line_token_missing" ? 500 : 502);
  }

  return json({ ok: true, linked: true, rich_menu_target: richMenuTarget, line_user_id: lineUserId });
}

function publicWorldDraftResponse() {
  const draft = createPublicWorldRichMenuDraft();
  return json({ ok: true, rich_menu_type: "public_world", draft, rich_menu: draft });
}

function privateMemberDraftResponse() {
  const draft = createPrivateMemberRichMenuDraft();
  return json({ ok: true, rich_menu_type: "private_member", draft, rich_menu: draft });
}

async function validatePublicWorldRichMenu(env, options = {}) {
  const draft = buildPublicWorldRichMenuVariant(options.variant || "full");
  const result = await lineApiJson(env, `${LINE_RICH_MENU_API_URL}/validate`, {
    method: "POST",
    body: JSON.stringify(draft),
  }, {
    operation: "rich_menu_validate",
    debug: options.debug === true,
  });
  if (!result.ok) return result;
  return { ok: true, validated: true, variant: options.variant || "full" };
}

async function validatePrivateMemberRichMenu(env, options = {}) {
  const draft = createPrivateMemberRichMenuDraft();
  const result = await lineApiJson(env, `${LINE_RICH_MENU_API_URL}/validate`, {
    method: "POST",
    body: JSON.stringify(draft),
  }, {
    operation: "rich_menu_validate",
    debug: options.debug === true,
  });
  if (!result.ok) return result;
  return { ok: true, validated: true, rich_menu_type: "private_member" };
}

async function createPublicWorldRichMenu(env) {
  const draft = buildPublicWorldRichMenu();
  const result = await lineApiJson(env, LINE_RICH_MENU_API_URL, {
    method: "POST",
    body: JSON.stringify(draft),
  }, { operation: "rich_menu_create" });
  if (!result.ok) return result;
  return {
    ok: true,
    created: true,
    rich_menu_type: "public_world",
    rich_menu_id: asString(result.data?.richMenuId || result.data?.rich_menu_id),
  };
}

function isAllowedRichMenuImageUrl(rawUrl = "") {
  try {
    const url = new URL(asString(rawUrl));
    return url.protocol === "https:";
  } catch (_) {
    return false;
  }
}

async function uploadPublicWorldRichMenuImage(env, input = {}) {
  const richMenuId = asString(input.rich_menu_id || input.richMenuId);
  const imageUrl = asString(input.image_url || input.imageUrl);
  if (!richMenuId) return { ok: false, error: "rich_menu_id_missing" };
  if (!imageUrl) return { ok: false, error: "image_url_missing" };
  if (!isAllowedRichMenuImageUrl(imageUrl)) return { ok: false, error: "image_url_invalid" };
  const imagePath = new URL(imageUrl).pathname.toLowerCase();
  if (!/\.(?:jpe?g|png)$/.test(imagePath)) return { ok: false, error: "rich_menu_image_type_invalid" };

  let imageResponse;
  try {
    imageResponse = await fetch(imageUrl);
  } catch (_) {
    return { ok: false, error: "rich_menu_image_fetch_failed" };
  }
  if (!imageResponse.ok) return { ok: false, error: "rich_menu_image_fetch_failed", status: imageResponse.status };

  const contentType = asString(imageResponse.headers.get("content-type")).toLowerCase();
  if (!["image/png", "image/jpeg"].includes(contentType)) {
    return { ok: false, error: "rich_menu_image_content_type_invalid", content_type: contentType || "unknown" };
  }
  const body = await imageResponse.arrayBuffer();
  const result = await lineApiRaw(env, `${LINE_RICH_MENU_DATA_URL}/${encodeURIComponent(richMenuId)}/content`, {
    method: "POST",
    headers: { "content-type": contentType },
    body,
  }, { operation: "rich_menu_image_upload" });
  if (!result.ok) return { ...result, error: "rich_menu_image_upload_failed" };
  return { ok: true, image_uploaded: true, rich_menu_type: "public_world", rich_menu_id: richMenuId };
}

async function setPublicWorldDefault(env, input = {}) {
  const richMenuId = asString(input.rich_menu_id || input.richMenuId);
  if (!richMenuId) return { ok: false, error: "rich_menu_id_missing" };
  const result = await lineApiRaw(env, `${LINE_DEFAULT_RICH_MENU_URL}/${encodeURIComponent(richMenuId)}`, {
    method: "POST",
  }, { operation: "rich_menu_set_default" });
  if (!result.ok) return result;
  return { ok: true, default_set: true, rich_menu_type: "public_world", rich_menu_id: richMenuId };
}

async function publishPublicWorldRichMenu(env, input = {}) {
  const imageUrl = asString(input.image_url || input.imageUrl);
  if (!imageUrl) return { ok: false, error: "rich_menu_image_required" };

  const validated = await validatePublicWorldRichMenu(env);
  if (!validated.ok) return validated;

  const created = await createPublicWorldRichMenu(env);
  if (!created.ok) return created;

  const uploaded = await uploadPublicWorldRichMenuImage(env, { ...input, rich_menu_id: created.rich_menu_id });
  if (!uploaded.ok) {
    return {
      ok: false,
      created: true,
      image_uploaded: false,
      default_set: false,
      error: uploaded.error || "rich_menu_image_upload_failed",
      rich_menu_type: "public_world",
      rich_menu_id: created.rich_menu_id,
    };
  }

  const defaultSet = await setPublicWorldDefault(env, { rich_menu_id: created.rich_menu_id });
  if (!defaultSet.ok) {
    return { ok: false, created: true, image_uploaded: true, default_set: false, error: defaultSet.error, rich_menu_type: "public_world", rich_menu_id: created.rich_menu_id };
  }

  return {
    ok: true,
    validated: true,
    created: true,
    image_uploaded: true,
    default_set: true,
    rich_menu_type: "public_world",
    rich_menu_id: created.rich_menu_id,
  };
}

async function handleRichMenuDefault(request, env) {
  if (!hasInternalAuth(request, env)) return json({ ok: false, error: "internal_auth_required" }, 401);
  const result = await lineApiJson(env, LINE_DEFAULT_RICH_MENU_URL, { method: "GET" }, { operation: "rich_menu_default" });
  if (!result.ok) return json(result, result.error === "line_token_missing" ? 500 : 502);
  return json({ ok: true, rich_menu_id: asString(result.data?.richMenuId || result.data?.rich_menu_id) });
}

async function handleRichMenuList(request, env) {
  if (!hasInternalAuth(request, env)) return json({ ok: false, error: "internal_auth_required" }, 401);
  const result = await lineApiJson(env, `${LINE_RICH_MENU_API_URL}/list`, { method: "GET" }, { operation: "rich_menu_list" });
  if (!result.ok) return json(result, result.error === "line_token_missing" ? 500 : 502);
  return json({ ok: true, richmenus: sanitizeRichMenuList(result.data) });
}

function richMenuStatus(result, fallback = 200) {
  if (result.ok) return fallback;
  if (result.error === "line_token_missing") return 500;
  if ([
    "rich_menu_id_missing",
    "rich_menu_image_required",
    "image_url_missing",
    "image_url_invalid",
    "rich_menu_image_type_invalid",
    "rich_menu_image_content_type_invalid",
  ].includes(result.error)) {
    return 400;
  }
  return result.status || 502;
}

async function handlePublicWorldRichMenuRoute(request, env, path, serviceBound = false) {
  if (!serviceBound && !hasInternalAuth(request, env)) return json({ ok: false, error: "internal_auth_required" }, 401);
  const base = serviceBound ? SERVICE_LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH : LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH;
  const debug = new URL(request.url).searchParams.get("debug") === "1" && (serviceBound || hasBearerInternalAuth(request, env));

  if (request.method === "POST" && path === `${base}/draft`) return publicWorldDraftResponse();
  if (request.method === "POST" && path === `${base}/validate`) {
    const result = await validatePublicWorldRichMenu(env, { debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/validate-minimal`) {
    const result = await validatePublicWorldRichMenu(env, { variant: "minimal", debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/validate-no-postback`) {
    const result = await validatePublicWorldRichMenu(env, { variant: "no-postback", debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/validate-message-only`) {
    const result = await validatePublicWorldRichMenu(env, { variant: "message-only", debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/validate-uri-only`) {
    const result = await validatePublicWorldRichMenu(env, { variant: "uri-only", debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/create`) {
    const result = await createPublicWorldRichMenu(env);
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/upload-image`) {
    const result = await uploadPublicWorldRichMenuImage(env, await readJson(request));
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/set-default`) {
    const result = await setPublicWorldDefault(env, await readJson(request));
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  if (request.method === "POST" && path === `${base}/publish`) {
    if (serviceBound && !hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
    const result = await publishPublicWorldRichMenu(env, await readJson(request));
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  return json({ ok: false, error: "not_found" }, 404);
}

async function handlePrivateMemberRichMenuRoute(request, env, path) {
  if (request.method === "POST" && path === `${SERVICE_LINE_RICH_MENU_PRIVATE_MEMBER_BASE_PATH}/draft`) return privateMemberDraftResponse();
  if (request.method === "POST" && path === `${SERVICE_LINE_RICH_MENU_PRIVATE_MEMBER_BASE_PATH}/validate`) {
    const debug = new URL(request.url).searchParams.get("debug") === "1";
    const result = await validatePrivateMemberRichMenu(env, { debug });
    return json(result, result.ok ? 200 : richMenuStatus(result));
  }
  return json({ ok: false, error: "not_found" }, 404);
}

async function handleServiceBoundRichMenuRoute(request, env, path) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (path.startsWith(`${SERVICE_LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH}/`)) return handlePublicWorldRichMenuRoute(request, env, path, true);
  if (path.startsWith(`${SERVICE_LINE_RICH_MENU_PRIVATE_MEMBER_BASE_PATH}/`)) return handlePrivateMemberRichMenuRoute(request, env, path);
  if (request.method === "GET" && path === SERVICE_LINE_RICH_MENU_DEFAULT_PATH) {
    const result = await lineApiJson(env, LINE_DEFAULT_RICH_MENU_URL, { method: "GET" }, { operation: "rich_menu_default" });
    if (!result.ok) return json(result, richMenuStatus(result));
    return json({ ok: true, rich_menu_id: asString(result.data?.richMenuId || result.data?.rich_menu_id) });
  }
  if (request.method === "GET" && path === SERVICE_LINE_RICH_MENU_LIST_PATH) {
    const result = await lineApiJson(env, `${LINE_RICH_MENU_API_URL}/list`, { method: "GET" }, { operation: "rich_menu_list" });
    if (!result.ok) return json(result, richMenuStatus(result));
    return json({ ok: true, richmenus: sanitizeRichMenuList(result.data) });
  }
  return json({ ok: false, error: "not_found" }, 404);
}

function buildModelAvailabilityReminderMessage(displayName = "") {
  const name = asString(displayName).slice(0, 80);
  return [
    "MY MODEL · อัปเดตสถานะวันนี้",
    name ? `${name} กรุณาอัปเดตสถานะที่สะดวกตอนนี้` : "กรุณาอัปเดตสถานะที่สะดวกตอนนี้",
    "",
    "เปิด MY MODEL > Availability แล้วเลือกสถานะปัจจุบัน เพื่อให้คิวที่ MMD เห็นตรงกับคุณ",
    "ถ้ายังไม่สะดวก ไม่ต้องเลือก “ว่าง” — ระบบจะรอการยืนยันจากคุณ",
    "",
    "https://www.mmdbkk.com/sigil/model/dashboard/availability",
  ].join("\n");
}

async function handleServiceBoundModelAvailabilityReminderSmoke(request, env) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);
  const message = buildModelAvailabilityReminderMessage(asString(body.display_name));
  const tokenPresent = Boolean(asString(env.LINE_CHANNEL_ACCESS_TOKEN));
  return json({
    ok: tokenPresent,
    status: tokenPresent ? "ready" : "line_token_missing",
    line_push_sent: false,
    checks: {
      contains_mmd_model: message.includes("MY MODEL"),
      contains_availability_path: message.includes("/sigil/model/dashboard/availability"),
      access_token_present: tokenPresent,
    },
  }, tokenPresent ? 200 : 503);
}

async function handleServiceBoundModelAvailabilityReminder(request, env) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const lineUserId = getLineUserId(body);
  const displayName = asString(body.display_name).slice(0, 80);
  if (!lineUserId) return json({ ok: false, error: "line_user_id_required" }, 400);

  const message = buildModelAvailabilityReminderMessage(displayName);
  const result = await deliverLineText(env, lineUserId, message, { trusted_event: true });
  return json({
    ok: result.ok === true,
    status: result.ok === true ? "sent" : (result.error || "line_push_failed"),
    transport: "member-dashboard-chat-worker",
  }, result.ok === true ? 200 : 502);
}

async function handleServiceBoundModelTelegramBindLink(request, env) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);
  const lineUserId = getLineUserId(body);
  if (!lineUserId) return json({ ok: false, error: "line_user_id_required" }, 400);
  let link;
  try { link = new URL(asString(body.connect_url)); } catch { return json({ ok: false, error: "connect_url_invalid" }, 400); }
  if (link.protocol !== "https:" || link.hostname !== "t.me") return json({ ok: false, error: "connect_url_invalid" }, 400);
  const name = asString(body.display_name).slice(0, 80);
  const message = [
    "MY MODEL · เชื่อม Telegram",
    name ? `${name} เชื่อม Telegram ไว้รับแจ้งงานได้เลย (ไม่บังคับ)` : "เชื่อม Telegram ไว้รับแจ้งงานได้เลย (ไม่บังคับ)",
    "",
    "แตะลิงก์แล้วกด Start ครั้งเดียวก็เสร็จ ลิงก์ใช้ได้ 15 นาที",
    link.toString(),
  ].join("\n");
  // Bypass sanitizeLineText on purpose: it redacts "telegram"/"r2"/"kv" and would
  // corrupt the bind URL. Text is fixed copy and the link is pinned to https://t.me.
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) return json({ ok: false, status: "line_token_missing", transport: "member-dashboard-chat-worker" }, 502);
  const pushed = await fetch(LINE_PUSH_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ to: lineUserId, messages: [{ type: "text", text: message }] }),
  });
  return json({
    ok: pushed.ok,
    status: pushed.ok ? "sent" : "line_push_failed",
    transport: "member-dashboard-chat-worker",
  }, pushed.ok ? 200 : 502);
}

function buildMmdShopShippingMessage({ customerName = "", orderId = "", courier = "Courier", tracking = "" } = {}) {
  return [
    "MMD SHOP · จัดส่งสินค้าแล้ว",
    customerName ? `คุณ${customerName}` : "",
    `Order: ${orderId}`,
    `${courier}: ${tracking}`,
    "",
    "ติดตามสถานะเพิ่มเติมได้ที่ MY MMD → Orders",
    "https://mmdbkk.com/my-mmd/orders",
  ].filter(Boolean).join("\n");
}

async function handleServiceBoundShopShippingSmoke(request) {
  if (!hasServiceBindingAuth(request, ["hype-shop-production-smoke"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const lineUserId = getLineUserId(body);
  const orderId = asString(body.order_id).slice(0, 180);
  const courier = asString(body.courier).slice(0, 180) || "Courier";
  const tracking = asString(body.tracking_number).slice(0, 220);
  const customerName = asString(body.customer_name).slice(0, 180);

  if (!lineUserId) return json({ ok: false, error: "line_user_id_required" }, 400);
  if (!orderId) return json({ ok: false, error: "order_id_required" }, 400);
  if (!tracking) return json({ ok: false, error: "tracking_number_required" }, 400);

  const message = buildMmdShopShippingMessage({ customerName, orderId, courier, tracking });
  return json({
    ok: true,
    status: "dry_run",
    order_id: orderId,
    line_push_sent: false,
    checks: {
      contains_order: message.includes(`Order: ${orderId}`),
      contains_tracking: message.includes(tracking),
      contains_my_mmd_orders: message.includes("https://mmdbkk.com/my-mmd/orders"),
    },
  }, 200);
}

async function handleServiceBoundShopShipping(request, env) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const lineUserId = getLineUserId(body);
  const orderId = asString(body.order_id).slice(0, 180);
  const courier = asString(body.courier).slice(0, 180) || "Courier";
  const tracking = asString(body.tracking_number).slice(0, 220);
  const customerName = asString(body.customer_name).slice(0, 180);

  if (!lineUserId) return json({ ok: false, error: "line_user_id_required" }, 400);
  if (!orderId) return json({ ok: false, error: "order_id_required" }, 400);
  if (!tracking) return json({ ok: false, error: "tracking_number_required" }, 400);

  const message = buildMmdShopShippingMessage({ customerName, orderId, courier, tracking });

  const result = await deliverLineText(env, lineUserId, message, { trusted_event: true });
  return json({
    ok: result.ok === true,
    status: result.ok === true ? "sent" : (result.error || "line_push_failed"),
    order_id: orderId,
  }, result.ok === true ? 200 : 502);
}

function safeRefundReceiptUrl(value = "") {
  const raw = asString(value);
  if (!raw || raw.length > 2000) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return "";
    if (!["mmdbkk.com", "www.mmdbkk.com"].includes(url.hostname)) return "";
    if (url.pathname !== "/refund-receipt/media") return "";
    return url.toString();
  } catch (_) {
    return "";
  }
}

function buildRefundReceiptCustomerText({ customerName = "", jobId = "", sessionId = "", receiptUrl = "", includeLink = false } = {}) {
  const ref = asString(jobId || sessionId);
  return [
    customerName ? `คุณ${customerName}ครับ` : "",
    "เปอร์ส่งสลิปการโอนคืนให้ครับ",
    ref ? `อ้างอิงงาน: ${ref}` : "",
    includeLink && receiptUrl ? `ดูสลิป: ${receiptUrl}` : "",
    "",
    "ถ้ายอดยังไม่เข้าหรือข้อมูลไม่ตรง แจ้งกลับมาในแชทนี้ได้เลยครับ",
  ].filter(Boolean).join("\n");
}

async function readLineMessageQuota(env = {}) {
  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) return { ok:false, error:"line_token_missing" };
  const headers = { authorization:`Bearer ${token}` };
  try {
    const [quotaResponse, consumptionResponse] = await Promise.all([
      fetch("https://api.line.me/v2/bot/message/quota", { method:"GET", headers }),
      fetch("https://api.line.me/v2/bot/message/quota/consumption", { method:"GET", headers }),
    ]);
    const quota = await quotaResponse.json().catch(() => ({}));
    const consumption = await consumptionResponse.json().catch(() => ({}));
    const type = asString(quota?.type);
    const value = Number(quota?.value);
    const totalUsage = Number(consumption?.totalUsage);
    const finiteValue = Number.isFinite(value) && value >= 0 ? value : null;
    const finiteUsage = Number.isFinite(totalUsage) && totalUsage >= 0 ? totalUsage : null;
    return {
      ok:quotaResponse.ok && consumptionResponse.ok,
      quota_type:type || null,
      quota_value:finiteValue,
      total_usage:finiteUsage,
      monthly_exhausted:type === "limited" && finiteValue !== null && finiteUsage !== null && finiteUsage >= finiteValue,
      quota_http_status:quotaResponse.status,
      consumption_http_status:consumptionResponse.status,
    };
  } catch (_) {
    return { ok:false, error:"line_quota_lookup_failed" };
  }
}

async function handleServiceBoundRefundReceipt(request, env) {
  if (!hasServiceBindingAuth(request, ["admin-worker"])) return json({ ok: false, error: "internal_auth_required" }, 401);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400);

  const lineUserId = getLineUserId(body);
  const receiptUrl = safeRefundReceiptUrl(body.receipt_url);
  const mimeType = asString(body.mime_type).toLowerCase();
  const byteSize = Number(body.byte_size) || 0;
  const customerName = asString(body.customer_name).slice(0, 160);
  const jobId = asString(body.job_id).slice(0, 120);
  const sessionId = asString(body.session_id).slice(0, 120);
  if (!lineUserId) return json({ ok: false, error: "line_user_id_required" }, 400);
  if (!receiptUrl) return json({ ok: false, error: "receipt_url_invalid" }, 400);

  const token = asString(env.LINE_CHANNEL_ACCESS_TOKEN);
  if (!token) return json({ ok: false, error: "line_token_missing" }, 503);

  // LINE image previews are limited to JPEG/PNG <= 1 MB. Larger images and
  // WebP stay usable through the same short-lived signed HTTPS receipt link.
  const imageEligible = ["image/jpeg", "image/png"].includes(mimeType) && byteSize > 0 && byteSize <= 1024 * 1024;
  const messageText = buildRefundReceiptCustomerText({
    customerName,
    jobId,
    sessionId,
    receiptUrl,
    includeLink: !imageEligible,
  });
  const messages = [{ type:"text", text:sanitizeLineText(messageText) }];
  if (imageEligible) {
    messages.push({
      type:"image",
      originalContentUrl:receiptUrl,
      previewImageUrl:receiptUrl,
    });
  }

  const response = await fetch(LINE_PUSH_URL, {
    method:"POST",
    headers:{
      authorization:`Bearer ${token}`,
      "content-type":"application/json",
    },
    body:JSON.stringify({ to:lineUserId, messages }),
  });

  if (response.status === 429) {
    const quota = await readLineMessageQuota(env);
    return json({
      ok:false,
      error:"line_push_rate_limited",
      status:429,
      mode:"image",
      quota,
    }, 502);
  }

  // A server error/timeout can occur after LINE accepted the first push.
  // Do not turn an unknown delivery into a second push via the image fallback.
  if (!response.ok && (response.status >= 500 || response.status === 408)) {
    return json({ok:false,error:"line_push_outcome_unknown",status:response.status,unknown:true,mode:imageEligible ? "image" : "secure_link"},502);
  }

  if (!response.ok && imageEligible) {
    const fallbackText = buildRefundReceiptCustomerText({
      customerName,
      jobId,
      sessionId,
      receiptUrl,
      includeLink:true,
    });
    const fallbackResponse = await fetch(LINE_PUSH_URL, {
      method:"POST",
      headers:{
        authorization:`Bearer ${token}`,
        "content-type":"application/json",
      },
      body:JSON.stringify({
        to:lineUserId,
        messages:[{ type:"text", text:sanitizeLineText(fallbackText) }],
      }),
    });
    if (fallbackResponse.ok) {
      return json({
        ok:true,
        status:"sent",
        mode:"secure_link_fallback",
        message_count:1,
        fallback_from_status:response.status,
        money_truth_mutated:false,
      });
    }
    if (fallbackResponse.status === 429) {
      const quota = await readLineMessageQuota(env);
      return json({
        ok:false,
        error:"line_push_rate_limited",
        status:429,
        initial_status:response.status,
        mode:"secure_link_fallback",
        quota,
      }, 502);
    }
    return json({
      ok:false,
      error:"line_push_failed",
      status:fallbackResponse.status,
      initial_status:response.status,
      mode:"secure_link_fallback",
    }, 502);
  }

  if (!response.ok) {
    if (response.status === 429) {
      const quota = await readLineMessageQuota(env);
      return json({ ok:false, error:"line_push_rate_limited", status:429, mode:"secure_link", quota }, 502);
    }
    return json({ ok:false, error:"line_push_failed", status:response.status, mode:"secure_link" }, 502);
  }
  return json({
    ok:true,
    status:"sent",
    mode:imageEligible ? "image" : "secure_link",
    message_count:messages.length,
    money_truth_mutated:false,
  });
}

function syncLineEventAfterReply(env, event, intent, autoReplyEnabled, kenjiEnabled, metadata = null) {
  return trackKenjiLineIntake(env, event, persistLineIntake(env, event, intent, autoReplyEnabled, kenjiEnabled, metadata));
}

async function persistLineIntake(env, event, intent, autoReplyEnabled, kenjiEnabled, metadata) {
  const lineUserId = getLineUserId({ event });
  const shouldFetchProfile = Boolean(autoReplyEnabled && lineUserId && event?.source?.type === "user" && asString(env.LINE_CHANNEL_ACCESS_TOKEN));
  const profilePromise = shouldFetchProfile ? fetchLineProfile(env, lineUserId) : Promise.resolve(null);
  const knowledgePromise = kenjiEnabled && isEnabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)
    ? fetchPublishedLineKnowledge(env)
    : Promise.resolve([]);
  const [profile] = await Promise.all([profilePromise, knowledgePromise]);
  return writeLineEventToConsoleInbox(env, event, profile, intent, metadata);
}

async function handleLineWebhook(request, env, ctx = null, options = {}) {
  const rawBody = await request.text();
  const signature = getHeader(request.headers, "x-line-signature");
  const validSignature = await verifyLineSignature(rawBody, signature, env.LINE_CHANNEL_SECRET);

  if (!validSignature) return json({ ok: false, error: "invalid_signature" }, 401);

  // Cloudflare-only owner lock: handle LINE directly in this worker.
  // Never forward signed events to a legacy or external upstream.

  let body;
  try {
    body = JSON.parse(rawBody || "{}");
  } catch (_) {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const payloadEvents = Array.isArray(body.events) ? body.events : [];
  const events = orderLineCardBatchEvents(payloadEvents);
  const campaignFlagsEnabled = isEnabled(env.LINE_CARD_21829530_LEAD_ENABLED) &&
    isEnabled(env.LINE_CARD_21829530_NATIVE_AUTORESPONSE_CLEAR);
  const campaignPilotCohort = parseHashAllowlist(env.LINE_CARD_21829530_PILOT_HASHES);
  const pilotEligibility = new Map();
  const isolatedEvents = new Set();
  const batchCardBriefs = new Map();
  const cardSubjects = new Map();
  const redeliveredLeadOrders = new Map();
  for (const event of events) {
    if (event?.type !== "message" || event?.message?.type !== "text") continue;
    const userId = event.source?.type === "user" ? getLineUserId({ event }) : "";
    if (resolveLineCardCampaignTrigger(event.message.text)) {
      isolatedEvents.add(event);
      if (userId) {
        const redelivery = event.deliveryContext?.isRedelivery === true;
        if (redelivery && options.leadOrder === undefined && campaignFlagsEnabled && campaignPilotCohort.valid &&
            campaignPilotCohort.hashes.has(await sha256Hex(userId))) {
          redeliveredLeadOrders.set(event, await pinLineCardLeadOrder(env, event, { action: "observe", receivedAt: options.receivedAt }));
        }
        const order = options.leadOrder ?? redeliveredLeadOrders.get(event);
        if (!redelivery || (order && order.archive_only !== true)) cardSubjects.set(userId, getStableLineMessageId(event));
      }
    } else if (userId && asString(event.message.text).trim() && cardSubjects.has(userId)) {
      batchCardBriefs.set(event, cardSubjects.get(userId));
      cardSubjects.delete(userId);
      isolatedEvents.add(event);
    }
    // A pilot user may already have a pending brief from a previous webhook.
    // Preserve each original event so the campaign claim sees the next text.
    if (userId && campaignFlagsEnabled && campaignPilotCohort.valid) {
      if (!pilotEligibility.has(userId)) {
        pilotEligibility.set(userId, campaignPilotCohort.hashes.has(await sha256Hex(userId)));
      }
      if (pilotEligibility.get(userId)) isolatedEvents.add(event);
    }
    if (options.requireCampaignContext === true) isolatedEvents.add(event);
  }
  const preparedEvents = prepareKenjiLineWebhookBatch(events, isolatedEvents);
  const commandIntake = env[CHECKPTS_INTAKE] === true;
  // Single signed menu taps have no text to classify. The Seed owner checks
  // both switches and takeover before sending. Keep the normal matrix writer.
  const menuIntake = commandIntake && restrictedReplyCategories(env) &&
    env[KENJI_LINE_INTAKE_RECEIPTS] && events.length === 1 &&
    !isEnabled(env.LINE_AUTO_REPLY_ENABLED) && richMenuNavigation(events[0]);
  const pointsOnlyIntake = commandIntake && events.length > 0 && events.every(isCheckptsShortcut);
  // The signed Seed owner checks controls, identity and takeover before replying.
  // This private intake branch can only persist an inbound event; it cannot reply.
  const runtimeStatus = (menuIntake || pointsOnlyIntake) ? { ok: false, controls: {} } : await requestKenjiRuntimeStatus(env);
  const runtimeControls = runtimeStatus.controls || {};
  const runtimeAllKill = !runtimeStatus.ok || runtimeControls.all_kenji_mutations === true;
  const runtimeLineKill = runtimeAllKill || runtimeControls.line_oa_auto_reply === true;
  const runtimeModelKill = runtimeAllKill || runtimeControls.model_keyword_auto_reply === true;
  const autoReplyEnabled = isEnabled(env.LINE_AUTO_REPLY_ENABLED) && !runtimeLineKill;
  const kenjiEnabled = isEnabled(env.LINE_KENJI_AI_ENABLED);
  const lineBrainEnabled = isEnabled(env.KENJI_LINE_BRAIN_V1_ENABLED);
  const modelOnlyMode = isEnabled(env.KENJI_LINE_MODEL_ONLY_ENABLED);
  const saved = [];
  const assignedBriefSubjects = new Set();

  for (const prepared of preparedEvents) {
    const rawEvent = prepared.raw_event || prepared.turn_event || {};
    const isolated = isolatedEvents.has(rawEvent);
    if (!isolated && commandIntake && isCheckptsShortcut(rawEvent)) {
      const persist = syncLineEventAfterReply(env, rawEvent, "points_status", false, false, {
        turn_aggregation: { source: "points_command", suppressed: false, aggregate_count: 1 },
      }).catch(() => ({ skipped: true, reason: "airtable_sync_failed", deduped: false }));
      const canDefer = typeof ctx?.waitUntil === "function";
      if (canDefer) ctx.waitUntil(persist);
      const record = canDefer ? { pending: true } : await persist;
      saved.push({ ok: true, type: rawEvent.type, intent: "points_status", replied: false,
        recorded: Boolean(record?.id), record_pending: Boolean(record?.pending), message_id: getLineEventId(rawEvent) });
      continue;
    }
    if (prepared.suppressed === true) {
      const rawText = getLineEventText(rawEvent);
      const rawIntent = inferLineIntent(rawText, rawEvent);
      const persist = syncLineEventAfterReply(env, rawEvent, rawIntent, autoReplyEnabled, kenjiEnabled, {
        turn_aggregation: {
          source: prepared.aggregation_source || "webhook_batch",
          suppressed: true,
          aggregate_count: Number(prepared.aggregate_count) || 1,
        },
      }).catch(() => ({ skipped: true, reason: "airtable_sync_failed", deduped: false }));
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(persist);
      const record = typeof ctx?.waitUntil === "function" ? { pending: true, deduped: false } : await persist;
      saved.push({
        ok: true,
        type: rawEvent?.type || "",
        intent: rawIntent,
        aggregate_suppressed: true,
        aggregate_count: Number(prepared.aggregate_count) || 1,
        replied: false,
        deduped: Boolean(record?.deduped),
        recorded: Boolean(record?.id),
        record_pending: Boolean(record?.pending),
        message_id: getLineEventId(rawEvent),
      });
      continue;
    }

    const aggregateResult = isolated
      ? { event: rawEvent, should_reply: true, count: 1, source: "campaign_isolated" }
      : await aggregateKenjiLineTurn({
          env,
          event: prepared.turn_event || rawEvent,
          batchCount: Number(prepared.aggregate_count) || 1,
        });
    if (aggregateResult.should_reply !== true) {
      const rawText = getLineEventText(rawEvent);
      const rawIntent = inferLineIntent(rawText, rawEvent);
      const persist = syncLineEventAfterReply(env, rawEvent, rawIntent, autoReplyEnabled, kenjiEnabled, {
        turn_aggregation: {
          source: aggregateResult.source || "burst_superseded",
          suppressed: true,
          aggregate_count: 1,
        },
      }).catch(() => ({ skipped: true, reason: "airtable_sync_failed", deduped: false }));
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(persist);
      const record = typeof ctx?.waitUntil === "function" ? { pending: true, deduped: false } : await persist;
      saved.push({
        ok: true,
        type: rawEvent?.type || "",
        intent: rawIntent,
        aggregate_suppressed: true,
        aggregation_source: aggregateResult.source || "burst_superseded",
        replied: false,
        deduped: Boolean(record?.deduped),
        recorded: Boolean(record?.id),
        record_pending: Boolean(record?.pending),
        message_id: getLineEventId(rawEvent),
      });
      continue;
    }

    const event = aggregateResult.event || prepared.turn_event || rawEvent;
    const text = getLineEventText(event);
    const lineUserId = getLineUserId({ event });
    const modelIntent = resolveKenjiModelIntent(text);
    const inferredIntent = modelIntent.campaign_trigger ? "card_campaign_lead" : inferLineIntent(text, event);
    // Persist the exact event in parallel with matrix lookup. No profile or
    // knowledge fetch is needed for a fixed navigation action.
    const menuReceipt = menuIntake && inferredIntent === "rich_menu_navigation"
      ? syncLineEventAfterReply(env, rawEvent, inferredIntent, false, false, {
          turn_aggregation: { source: "rich_menu", suppressed: false, aggregate_count: 1 },
        }).catch(() => ({ skipped: true, reason: "airtable_sync_failed" }))
      : null;
    const continuity = lineBrainEnabled
      ? await resolveKenjiLineContinuity({
          env,
          event,
          currentIntent: inferredIntent,
          now: new Date().toISOString(),
        }).catch(() => ({
          decision: "unavailable",
          reason: "continuity_resolver_failed",
          effective_intent: inferredIntent,
          matrix: {},
          conversation_hash: "",
          client_record_id: "",
          storage_status: "unavailable",
          available: false,
        }))
      : {
          decision: "disabled",
          reason: "line_brain_v1_disabled",
          effective_intent: inferredIntent,
          matrix: {},
          conversation_hash: "",
          client_record_id: "",
          storage_status: "disabled",
          available: false,
        };
    const effectiveIntent = resolvePrivateMembershipFollowup(text, asString(continuity?.effective_intent) || inferredIntent, continuity);
    const ownerTakeover = lineBrainEnabled && lineUserId
      ? await getLineOwnerTakeoverState(env, lineUserId, continuity)
      : { ok: true, active: false, reason: "", source: lineBrainEnabled ? "not_applicable" : "line_brain_v1_disabled" };
    const ownerReplyBlocked = Boolean(
      lineUserId &&
      (
        ownerTakeover.active === true ||
        (ownerTakeover.ok !== true && ownerTakeover.reason !== "takeover_lookup_unconfigured")
      )
    );
    const campaignTrigger = modelIntent.campaign_trigger || null;
    const eventMode = asString(event?.mode).toLowerCase() || "unknown";
    const supplierRegistrationName = matchHimaiSupplierRegistration(text);
    const canGenerateReply = Boolean(autoReplyEnabled && kenjiEnabled && !ownerReplyBlocked && eventMode !== "standby" && getReplyToken(event));
    const campaignCanReply = Boolean(
      kenjiEnabled && !runtimeLineKill && !ownerReplyBlocked && eventMode !== "standby" &&
      (!modelOnlyMode || Boolean(campaignTrigger)) &&
      event?.type === "message" && event?.message?.type === "text" &&
      event?.source?.type === "user" && getReplyToken(event)
    );
    const campaignPilotEligible = pilotEligibility.get(lineUserId) === true;
    const needsCampaignContext = options.requireCampaignContext === true || batchCardBriefs.has(rawEvent);
    if (campaignTrigger) assignedBriefSubjects.delete(lineUserId);
    const mayClaimBrief = needsCampaignContext || (!assignedBriefSubjects.has(lineUserId) &&
      !env[LINE_CARD_ORDINARY_SUBJECTS]?.has(lineUserId));
    const expectedLeadMessageId = batchCardBriefs.get(rawEvent) ?? options.expectedLeadMessageId;
    const expectedLeadValid = expectedLeadMessageId === undefined || /^[A-Za-z0-9_-]{1,120}$/.test(expectedLeadMessageId);
    const briefMessageId = getStableLineMessageId(event);
    const campaignContextResult = !campaignTrigger && mayClaimBrief && expectedLeadValid && text && campaignCanReply && campaignFlagsEnabled && campaignPilotEligible
      ? await lineCardCampaignContext(env, lineUserId, "claim", {
        ...(expectedLeadMessageId === undefined ? {} : { expected_lead_inbox_id: `line_${expectedLeadMessageId}` }),
        ...(/^[A-Za-z0-9_-]{1,120}$/.test(briefMessageId) ? { brief_message_id: briefMessageId } : {}),
      })
      : { ok: true, found: false };
    const pendingLeadId = campaignContextResult.pending_lead_inbox_id ||
      (campaignContextResult.committed === false && campaignContextResult.context?.lead_inbox_id);
    if (options.requireCampaignContext === true && expectedLeadMessageId &&
        pendingLeadId === `line_${expectedLeadMessageId}` && campaignContextResult.ok === true) {
      saved.push({ ok: true, type: event.type, campaign_event: true, campaign_lead_reason: "campaign_brief_waiting_for_lead" });
      continue;
    }
    if (options.requireCampaignContext !== true && pendingLeadId) {
      const lead = /^line_([A-Za-z0-9_-]{1,120})$/.exec(pendingLeadId);
      if (!lead) return json({ ok: false, error: "campaign_brief_reservation_unavailable" }, 503);
      const queued = await enqueueLineCardIngress(env, event, await sha256Hex(lineUserId), { expectedLeadMessageId: lead[1] });
      if (queued.error) return json({ ok: false, error: queued.error }, 503);
      assignedBriefSubjects.add(lineUserId);
      saved.push({ ok: true, type: event.type, campaign_event: true, replied: false });
      continue;
    }
    const campaignBrief = Boolean(campaignContextResult.found && campaignContextResult.context);
    if (!campaignTrigger && lineUserId && (needsCampaignContext || campaignBrief || campaignContextResult.ok !== true)) {
      assignedBriefSubjects.add(lineUserId);
    }
    const campaignContextUnavailable = Boolean(
      !campaignTrigger && text &&
      ((needsCampaignContext && !campaignBrief) ||
        (campaignCanReply && campaignFlagsEnabled && campaignPilotEligible &&
          (campaignContextResult.ok !== true || (campaignContextResult.found === true && (!campaignContextResult.context || campaignContextResult.committed !== true)))))
    );
    const campaignItem = campaignTrigger || campaignContextResult.context || null;
    const campaignEvent = Boolean(campaignTrigger || campaignBrief || campaignContextUnavailable);
    const intent = campaignBrief ? "card_campaign_brief" : effectiveIntent;
    const modelOnlyAllowed = !modelOnlyMode || kenjiLineModelOnlyAllowsReply({ intent, modelIntent });
    const campaignBriefRecovered = campaignBrief && campaignContextResult.brief_committed === true && !campaignContextUnavailable;
    const campaignLeadEnabled = Boolean(
      !ownerReplyBlocked &&
      !campaignContextUnavailable &&
      campaignEvent &&
      campaignCanReply &&
      campaignFlagsEnabled &&
      campaignPilotEligible &&
      (!campaignBrief || campaignContextResult.claimed === true)
    );
    let campaignLeadQueued = campaignBriefRecovered;
    const campaignGateReason = !campaignEvent
      ? "not_campaign"
      : campaignContextUnavailable ? "campaign_context_unavailable"
      : !campaignFlagsEnabled ? "campaign_lead_flag_off"
      : !campaignPilotCohort.valid ? "campaign_pilot_config_malformed"
      : !campaignPilotEligible ? "campaign_pilot_not_eligible"
      : campaignBrief && !campaignContextResult.context?.lead_inbox_id ? "campaign_context_link_missing"
      : campaignBrief && campaignContextResult.claimed !== true ? "campaign_context_already_claimed"
      : "campaign_lead_not_processed";
    let campaignLeadClaim = { ok: false, claimed: false, reason: campaignGateReason };
    let campaignLeadRecord = campaignBriefRecovered
      ? { reason: "campaign_brief_already_committed", deduped: true }
      : campaignEvent ? { skipped: true, reason: campaignLeadClaim.reason, deduped: false } : null;
    if (campaignLeadEnabled) {
      const campaignTakeover = lineBrainEnabled
        ? ownerTakeover
        : await getLineOwnerTakeoverState(env, lineUserId, {}, { canonical: false });
      campaignLeadClaim = campaignTakeover.ok !== true
        ? { ok: false, claimed: false, reason: campaignTakeover.reason }
        : campaignTakeover.active === true
          ? { ok: true, claimed: false, reason: "owner_takeover_active" }
          : await claimLineCardCampaignLead(env, event, "claim");
      let leadOrder = options.leadOrder ?? redeliveredLeadOrders.get(rawEvent);
      if (campaignLeadClaim.claimed === true && campaignTrigger && leadOrder === undefined) {
        leadOrder = await pinLineCardLeadOrder(env, event, { action: "observe", receivedAt: options.receivedAt });
        if (!leadOrder) {
          await claimLineCardCampaignLead(env, event, "release", campaignLeadClaim.claim_token);
          campaignLeadClaim = { claimed: false, reason: "campaign_lead_order_unavailable" };
        }
      }
      if (campaignLeadClaim.claimed === true) {
        try {
          campaignLeadRecord = await writeLineCardCampaignEventToConsoleInbox(
            env,
            event,
            campaignBrief
              ? buildLineCardCampaignBriefMetadata(campaignItem)
              : buildLineCardCampaignLeadMetadata(campaignItem),
          );
        } catch (_) {
          campaignLeadRecord = {
            skipped: true,
            reason: "campaign_lead_queue_failed",
            deduped: false,
            retry_after_lease: true,
          };
        }
        if (campaignLeadRecord?.id) {
          if (campaignTrigger) {
            const contextStored = await lineCardCampaignContext(env, lineUserId, "put", {
              ...campaignTrigger,
              lead_inbox_id: `line_${getStableLineMessageId(event)}`,
              lead_claim_key: campaignLeadClaim.claim_key,
              lead_claim_token: campaignLeadClaim.claim_token,
              ...(leadOrder === undefined ? {} : { lead_order: leadOrder }),
            });
            if (contextStored?.stored !== true) {
              campaignLeadRecord = { ...campaignLeadRecord, skipped: true, reason: "campaign_context_store_failed" };
              await claimLineCardCampaignLead(env, event, "release", campaignLeadClaim.claim_token);
            } else {
              const committed = await claimLineCardCampaignLead(env, event, "commit", campaignLeadClaim.claim_token);
              campaignLeadQueued = committed?.committed === true;
              if (!campaignLeadQueued) {
                campaignLeadRecord = { ...campaignLeadRecord, skipped: true, reason: "campaign_lead_commit_failed" };
                await claimLineCardCampaignLead(env, event, "release", campaignLeadClaim.claim_token);
              }
            }
          } else if (campaignBrief) {
            const contextCommitted = await lineCardCampaignContext(env, lineUserId, "commit", { claim_token: campaignContextResult.claim_token, expected_lead_inbox_id: campaignItem?.lead_inbox_id });
            if (contextCommitted?.committed === true) {
              const committed = await claimLineCardCampaignLead(env, event, "commit", campaignLeadClaim.claim_token);
              campaignLeadQueued = committed?.committed === true;
            }
            if (!campaignLeadQueued) {
              campaignLeadRecord = { ...campaignLeadRecord, skipped: true, reason: "campaign_lead_commit_failed" };
              await claimLineCardCampaignLead(env, event, "release", campaignLeadClaim.claim_token);
            }
          }
        } else {
          if (campaignLeadRecord?.retry_after_lease !== true) {
            await claimLineCardCampaignLead(env, event, "release", campaignLeadClaim.claim_token);
          }
        }
      } else {
        campaignLeadRecord = {
          skipped: true,
          reason: campaignLeadClaim.reason,
          deduped: campaignLeadClaim.reason === "campaign_lead_already_claimed",
        };
      }
    }
    if (campaignBrief && campaignContextResult.claimed === true && !campaignLeadQueued) {
      await lineCardCampaignContext(env, lineUserId, "release", { claim_token: campaignContextResult.claim_token, expected_lead_inbox_id: campaignItem?.lead_inbox_id });
    }
    const isSupplierRegistration = !campaignEvent && supplierRegistrationName !== null;
    const canRegisterSupplier = Boolean(!modelOnlyMode && autoReplyEnabled && !ownerReplyBlocked && eventMode !== "standby" && getReplyToken(event));
    const capabilityDecision = decideKenjiCapability({ text, intent });
    const needsModelPreflight = Boolean(modelOnlyAllowed && !campaignEvent && !isSupplierRegistration && canGenerateReply && !runtimeModelKill && capabilityDecision.capability === KENJI_CAPABILITIES.SAFE_CONVERSATION && isEnabled(env.LINE_KENJI_MODEL_ENABLED));
    const modelDeadlineAt = needsModelPreflight ? Date.now() + KENJI_TOTAL_DEADLINE_MS : 0;
    const modelPreflight = needsModelPreflight
      ? await claimKenjiModelEvent(env, event)
      : { eligible: true, deduped: false, reason: "", canary_eligible: false, rate_limited: false, quota_window: 0 };
    const supplierRegistration = isSupplierRegistration && canRegisterSupplier
      ? await registerHimaiSupplier(event, env, supplierRegistrationName)
      : null;
    const replyDecision = ownerReplyBlocked
      ? {
          text: "",
          fallback: false,
          reply_source: "silent",
          model_attempted: false,
          model_success: false,
          model_latency_ms: 0,
          knowledge_hits: 0,
          guard_blocked: true,
          guard_reason: ownerTakeover.active === true ? "owner_takeover_active" : "owner_takeover_state_unavailable",
          handoff_required: true,
          handoff_reason: ownerTakeover.reason || "owner_takeover",
        }
      : campaignContextUnavailable
        ? { text: "", fallback: false, reply_source: "silent", model_attempted: false, model_success: false, model_latency_ms: 0, knowledge_hits: 0, guard_blocked: true, guard_reason: "campaign_context_unavailable" }
        : !modelOnlyAllowed
          ? { text: "", fallback: false, reply_source: "silent", model_attempted: false, model_success: false, model_latency_ms: 0, knowledge_hits: 0, guard_blocked: true, guard_reason: "owner_model_only_mode" }
        : isSupplierRegistration
          ? (supplierRegistration || { text: "", fallback: false, reply_source: null, model_attempted: false, model_success: false, model_latency_ms: 0, knowledge_hits: 0, guard_blocked: false, guard_reason: "" })
        : ((canGenerateReply || (campaignEvent && campaignCanReply)) && !modelPreflight.deduped
          ? await resolveKenjiLineReply(event, {}, env, {
              forceReply: autoReplyEnabled,
              modelEligible: modelPreflight.eligible,
              modelAccessAllowed: !runtimeModelKill,
              deadlineAt: modelDeadlineAt,
              campaignLeadQueued,
              campaignBrief,
              continuity,
              modelIntent,
            })
          : { text: "", fallback: false, reply_source: null, model_attempted: false, model_success: false, model_latency_ms: 0, knowledge_hits: 0, guard_blocked: false, guard_reason: "" });
    let replyText = campaignBriefRecovered ? "" : replyDecision.text;
    const postDecisionTakeover = lineUserId && replyText
      ? (lineBrainEnabled
          ? await getLineOwnerTakeoverState(env, lineUserId, continuity)
          : campaignEvent
            ? await getLineOwnerTakeoverState(env, lineUserId, {}, { canonical: false })
            : { ok: true, active: false, reason: "", source: "line_brain_v1_disabled" })
      : ownerTakeover;
    const takeoverClear = !lineUserId ||
      (postDecisionTakeover?.ok === true && postDecisionTakeover.active !== true) ||
      (postDecisionTakeover?.ok !== true && postDecisionTakeover?.reason === "takeover_lookup_unconfigured");
    let shouldReply = Boolean(
      modelOnlyAllowed &&
      !campaignBriefRecovered &&
      (autoReplyEnabled || (campaignEvent && campaignCanReply)) &&
      eventMode !== "standby" &&
      replyText &&
      getReplyToken(event) &&
      takeoverClear &&
      (!campaignEvent || options.suppressCampaignReply !== true)
    );
    const requiresDurablePricingHandoff = intent === "membership_pricing" && replyDecision.handoff_required === true;
    let pricingHandoffWrite = null;
    let pricingMatrixSkipReason = "";
    const pricingIdentityStatus = continuity?.available === true ? asString(continuity.identity_status) : "unavailable";
    if (requiresDurablePricingHandoff && ["ambiguous", "unavailable"].includes(pricingIdentityStatus)) {
      pricingMatrixSkipReason = "pricing_handoff_identity_unresolved";
      shouldReply = false;
      replyText = "";
      replyDecision.text = "";
      replyDecision.guard_blocked = true;
      replyDecision.guard_reason = `pricing_handoff_identity_${pricingIdentityStatus}`;
    }
    if (requiresDurablePricingHandoff && shouldReply) {
      const eventId = getLineEventId(rawEvent);
      const alreadyPersistedEvent = Boolean(eventId && asString(continuity?.matrix?.last_event_id) === eventId);
      if (event?.deliveryContext?.isRedelivery === true || alreadyPersistedEvent) {
        pricingMatrixSkipReason = "pricing_handoff_duplicate_suppressed";
        shouldReply = false;
        replyText = "";
        replyDecision.text = "";
        replyDecision.guard_blocked = true;
        replyDecision.guard_reason = event?.deliveryContext?.isRedelivery === true
          ? "pricing_handoff_redelivery_suppressed"
          : "pricing_handoff_duplicate_event_suppressed";
      }
    }
    if (requiresDurablePricingHandoff && shouldReply) {
      const claim = await claimPricingHandoff(env, rawEvent);
      if (!claim.ok) {
        pricingMatrixSkipReason = claim.reason;
        shouldReply = false;
        replyText = "";
        replyDecision.text = "";
        replyDecision.guard_blocked = true;
        replyDecision.guard_reason = claim.reason;
      } else if (!asString(continuity?.client_record_id)) {
        // The existing Per consumer requires a canonical Client link. Offer a
        // real identity step instead of creating an invisible/orphan handoff.
        pricingMatrixSkipReason = "pricing_handoff_client_unlinked";
        replyText = `ยังเชื่อมบัญชี MY MMD สำหรับส่งคำถามนี้ถึง Per ไม่ได้ครับ เปิด MY MMD เพื่อยืนยันตัวตนก่อน แล้วส่งคำถามเปรียบเทียบ Standard/Premium อีกครั้งในแชทนี้ได้ครับ\n${MEMBER_STATUS_URL}`;
        replyDecision.text = replyText;
        replyDecision.handoff_required = false;
        replyDecision.handoff_reason = "";
      }
    }
    if (requiresDurablePricingHandoff && shouldReply && !pricingMatrixSkipReason) {
      pricingHandoffWrite = await writeKenjiLineMatrixTurn({
        env,
        continuity,
        decision: { ...replyDecision, intent },
        delivered: false,
        attempted: false,
        lastEventId: getLineEventId(rawEvent),
        now: new Date().toISOString(),
      }).catch(() => ({ skipped: true, reason: "matrix_write_failed" }));
      if (!pricingHandoffWrite?.id) {
        shouldReply = false;
        replyText = "";
        replyDecision.text = "";
        replyDecision.guard_blocked = true;
        replyDecision.guard_reason = "pricing_handoff_persist_failed";
      } else {
        continuity.matrix_record_id = pricingHandoffWrite.id;
        continuity.matrix = pricingHandoffWrite.matrix;
      }
    }
    if (requiresDurablePricingHandoff && !shouldReply && !pricingHandoffWrite && !pricingMatrixSkipReason) {
      pricingMatrixSkipReason = "pricing_handoff_reply_suppressed";
    }
    const replyResult = shouldReply ? await sendLineReply(env, getReplyToken(event), replyText, { trusted_event: true, ems_album_navigation:replyDecision.reply_source==='ems_album_navigation_v1' }) : null;
    const outboundHistoryPromise = lineBrainEnabled && replyResult?.ok === true
      ? recordDeliveredKenjiLineReply({ env, event: rawEvent, replyText }).catch(() => ({ skipped: true, reason: "outbound_turn_runtime_error" }))
      : Promise.resolve({ skipped: true, reason: lineBrainEnabled ? "reply_not_delivered" : "line_brain_v1_disabled" });

    const historyMetadata = {
      turn_aggregation: {
        source: aggregateResult.source || prepared.aggregation_source || "single",
        suppressed: false,
        aggregate_count: Number(aggregateResult.count) || Number(prepared.aggregate_count) || 1,
      },
      continuity: {
        decision: asString(continuity?.decision),
        effective_intent: intent,
      },
    };
    const duplicatePricingEvent = ["pricing_handoff_duplicate_suppressed", "pricing_handoff_duplicate_claim"].includes(pricingMatrixSkipReason);
    const afterReply = duplicatePricingEvent
      ? Promise.resolve({ skipped: true, reason: pricingMatrixSkipReason, deduped: true })
      : campaignEvent
      ? Promise.resolve(campaignLeadRecord || { skipped: true, reason: "campaign_lead_not_processed", deduped: false })
      : menuReceipt ?? syncLineEventAfterReply(env, rawEvent, intent, autoReplyEnabled, kenjiEnabled, historyMetadata);
    const historyAssessmentPromise = duplicatePricingEvent
      ? Promise.resolve({ skipped: true, reason: pricingMatrixSkipReason })
      : runKenjiFolderHistoryAssessment({ env, event: rawEvent }).catch(() => ({
      enabled: false,
      eligible: false,
      persisted: false,
      reason: "assessment_runtime_error",
    }));
    const matrixDecision = {
      ...replyDecision,
      intent,
      handoff_required: replyDecision.handoff_required === true || ownerReplyBlocked,
      handoff_reason: asString(replyDecision.handoff_reason || (ownerReplyBlocked ? ownerTakeover.reason : "")),
    };
    const matrixWritePromise = pricingMatrixSkipReason
      ? Promise.resolve({ skipped: true, reason: pricingMatrixSkipReason })
      : pricingHandoffWrite
        ? pricingHandoffWrite.id && replyResult?.ok !== true
        ? writeKenjiLineMatrixTurn({
            env,
            continuity,
            decision: matrixDecision,
            delivered: false,
            attempted: true,
            lastEventId: getLineEventId(rawEvent),
            now: new Date().toISOString(),
          }).catch(() => ({ skipped: true, reason: "matrix_write_failed" }))
          : Promise.resolve(pricingHandoffWrite)
        : lineBrainEnabled
          ? writeKenjiLineMatrixTurn({
          env,
          continuity,
          decision: matrixDecision,
          delivered: replyResult?.ok === true,
          attempted: shouldReply,
          lastEventId: getLineEventId(rawEvent),
          now: new Date().toISOString(),
          }).catch(() => ({ skipped: true, reason: "matrix_write_failed" }))
          : Promise.resolve({ skipped: true, reason: "line_brain_v1_disabled" });

    const canDefer = typeof ctx?.waitUntil === "function";
    let record = campaignEvent ? await afterReply : { pending: canDefer, deduped: false };
    let historyAssessmentResult = {
      enabled: false,
      eligible: false,
      persisted: false,
      reason: canDefer ? "assessment_pending" : "assessment_not_run",
    };
    let matrixWriteResult = pricingMatrixSkipReason
      ? { skipped: true, reason: pricingMatrixSkipReason }
      : pricingHandoffWrite
      ? pricingHandoffWrite.id && replyResult?.ok !== true && canDefer
        ? { pending: true, skipped: false, reason: "matrix_write_pending" }
        : pricingHandoffWrite
      : { pending: canDefer, skipped: false, reason: canDefer ? "matrix_write_pending" : "" };
    if (canDefer) {
      const backgroundWork = Promise.all([
        ...(campaignEvent ? [] : [afterReply.catch(() => {
          console.log(JSON.stringify({
            line_webhook: "background_sync_failed",
            event_type: asString(rawEvent?.type) || "unknown",
            intent,
          }));
        })]),
        historyAssessmentPromise,
        matrixWritePromise,
        outboundHistoryPromise,
      ]);
      ctx.waitUntil(backgroundWork);
    } else {
      if (!campaignEvent) {
        try {
          record = await afterReply;
        } catch (_) {
          record = { skipped: true, reason: "airtable_sync_failed", deduped: false };
        }
      }
      [historyAssessmentResult, matrixWriteResult] = await Promise.all([historyAssessmentPromise, matrixWritePromise, outboundHistoryPromise]);
    }

    // Safe operational telemetry: never log message text, user IDs, reply tokens, or secrets.
    // This makes a silent LINE reply diagnosable from `wrangler tail` without exposing customer data.
    console.log(JSON.stringify({
      line_webhook: "reply_diagnostics",
      event_type: asString(event?.type) || "unknown",
      event_mode: eventMode,
      redelivered: Boolean(event?.deliveryContext?.isRedelivery),
      intent,
      auto_reply_enabled: autoReplyEnabled,
      per_voice_enabled: kenjiEnabled,
      runtime_control_ok: runtimeStatus.ok === true,
      runtime_line_kill: runtimeLineKill,
      runtime_model_kill: runtimeModelKill,
      runtime_all_kill: runtimeAllKill,
      line_brain_v1_enabled: lineBrainEnabled,
      model_only_mode: modelOnlyMode,
      model_only_allowed: modelOnlyAllowed,
      reply_token_present: Boolean(getReplyToken(event)),
      inbox_deduped: Boolean(record?.deduped),
      reply_candidate: Boolean(replyText),
      reply_attempted: shouldReply,
      reply_sent: Boolean(replyResult?.ok),
      reply_status: Number.isInteger(replyResult?.status) ? replyResult.status : null,
      reply_error: asString(replyResult?.error) || null,
      reply_source: replyDecision.reply_source || null,
      model_attempted: Boolean(replyDecision.model_attempted),
      model_success: Boolean(replyDecision.model_success),
      model_latency_ms: Number(replyDecision.model_latency_ms) || 0,
      knowledge_hits: Number(replyDecision.knowledge_hits) || 0,
      guard_blocked: Boolean(replyDecision.guard_blocked),
      guard_reason: asString(replyDecision.guard_reason) || null,
      capability: capabilityDecision.capability,
      requested_domain: capabilityDecision.requested_domain,
      protected_context: capabilityDecision.capability === KENJI_CAPABILITIES.PROTECTED_AUTHORITY || capabilityDecision.capability === KENJI_CAPABILITIES.HUMAN_HANDOFF,
      model_output_guard_reason: replyDecision.model_attempted ? (asString(replyDecision.guard_reason) || null) : null,
      model_deduped: Boolean(modelPreflight.deduped),
      model_dedupe_reason: asString(modelPreflight.reason) || null,
      model_canary_eligible: Boolean(modelPreflight.canary_eligible),
      model_rate_limited: Boolean(modelPreflight.rate_limited),
      model_quota_window: Number(modelPreflight.quota_window) || 0,
      campaign_lead_enabled: campaignLeadEnabled,
      campaign_pilot_config_valid: campaignPilotCohort.valid,
      campaign_pilot_eligible: campaignPilotEligible,
      campaign_lead_queued: campaignLeadQueued,
      campaign_lead_deduped: Boolean(campaignLeadRecord?.deduped),
      campaign_lead_reason: asString(campaignLeadRecord?.reason || campaignLeadClaim.reason).slice(0, 80) || null,
      history_assessment_enabled: historyAssessmentResult.enabled === true,
      history_assessment_eligible: historyAssessmentResult.eligible === true,
      history_assessment_persisted: historyAssessmentResult.persisted === true,
      history_assessment_reason: asString(historyAssessmentResult.reason).slice(0, 80) || null,
      aggregation_source: asString(aggregateResult.source || prepared.aggregation_source || "single").slice(0, 40),
      aggregate_count: Number(aggregateResult.count) || Number(prepared.aggregate_count) || 1,
      continuity_decision: asString(continuity?.decision).slice(0, 40) || null,
      continuity_effective_intent: asString(continuity?.effective_intent).slice(0, 80) || null,
      continuity_available: continuity?.available === true,
      owner_takeover_active: ownerReplyBlocked,
      owner_takeover_source: asString(ownerTakeover?.source).slice(0, 40) || null,
      matrix_write_pending: matrixWriteResult?.pending === true,
      matrix_write_persisted: Boolean(matrixWriteResult?.id),
      matrix_write_reason: asString(matrixWriteResult?.reason).slice(0, 80) || null,
    }));

    saved.push({
      ok: true,
      type: event?.type || "",
      intent,
      campaign_event: campaignEvent,
      campaign_lead_queued: campaignLeadQueued,
      campaign_brief_recovered: campaignBriefRecovered,
      campaign_lead_reason: asString(campaignLeadRecord?.reason || campaignLeadClaim.reason).slice(0, 80),
      campaign_queue_status: Number.isInteger(campaignLeadRecord?.status) ? campaignLeadRecord.status : null,
      deduped: Boolean(record?.deduped),
      recorded: Boolean(record?.id),
      record_pending: Boolean(record?.pending),
      record_skipped: Boolean(record?.skipped),
      replied: Boolean(replyResult?.ok),
      runtime_control_ok: runtimeStatus.ok === true,
      runtime_line_kill: runtimeLineKill,
      runtime_model_kill: runtimeModelKill,
      runtime_all_kill: runtimeAllKill,
      line_user: Boolean(lineUserId),
      message_id: getLineEventId(rawEvent),
      aggregation: {
        source: asString(aggregateResult.source || prepared.aggregation_source || "single").slice(0, 40),
        count: Number(aggregateResult.count) || Number(prepared.aggregate_count) || 1,
      },
      continuity: {
        decision: asString(continuity?.decision).slice(0, 40),
        effective_intent: asString(continuity?.effective_intent).slice(0, 80),
        available: continuity?.available === true,
      },
      owner_takeover: {
        active: ownerReplyBlocked,
        source: asString(ownerTakeover?.source).slice(0, 40),
      },
      matrix_write: {
        pending: matrixWriteResult?.pending === true,
        persisted: Boolean(matrixWriteResult?.id),
        reason: asString(matrixWriteResult?.reason).slice(0, 80),
      },
      history_assessment: {
        enabled: historyAssessmentResult.enabled === true,
        eligible: historyAssessmentResult.eligible === true,
        persisted: historyAssessmentResult.persisted === true,
        reason: asString(historyAssessmentResult.reason).slice(0, 80),
      },
    });
  }

  // Seed pairs these receipts with the original payload, not processing order.
  const receipts = new Map(events.map((event, index) => [event, saved[index]]));
  return json({ ok: true, worker: WORKER_NAME, route: "line_webhook", events: events.length, saved: payloadEvents.map((event) => receipts.get(event)) });
}

// A transient read failure leaves the pinned lead status unknown.
async function isQueuedLineCardLeadPending(env, event, leadMessageId) {
  try {
    const binding = env.KENJI_MODEL_DEDUPE;
    const [messageHash, subjectHash, briefReceiptId] = await Promise.all([
      sha256Hex(leadMessageId),
      sha256Hex(getLineUserId({ event })),
      sha256Hex(asString(event.webhookEventId || event.message.id)),
    ]);
    const alias = binding.get(binding.idFromName(`line-card-message-v1:${messageHash}`));
    const aliasResponse = await alias.fetch("https://kenji-model-dedupe.internal/campaign-lead/message-alias", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "lookup", message_id: leadMessageId, subject_hash: subjectHash }),
    });
    if (aliasResponse.status >= 500 || aliasResponse.status === 429) return null;
    if (!aliasResponse.ok) return false;
    const { receipt_id: receiptId, found } = await aliasResponse.json();
    if (!found || !/^[a-f0-9]{64}$/.test(receiptId) || receiptId === briefReceiptId) return false;
    const receipt = binding.get(binding.idFromName(`line-card-ingress-v1:${receiptId}`));
    const response = await receipt.fetch("https://kenji-model-dedupe.internal/campaign-lead/ingress", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "status" }),
    });
    if (response.status >= 500 || response.status === 429) return null;
    if (!response.ok) return false;
    const status = await response.json();
    return status.receipt_id === receiptId && ["pending", "processing"].includes(status.status);
  } catch (_) {
    return null;
  }
}

export async function processDurableLineCardEvent(event, env = {}, receivedAt = Date.now(), expectedLeadMessageId, leadOrder) {
  if (!resolveLineCardCampaignTrigger(event?.message?.text) && !/^[A-Za-z0-9_-]{1,120}$/.test(expectedLeadMessageId || "")) {
    return { ok: false, reason: "campaign_brief_lead_not_pinned" };
  }
  const timestamp = Number(event?.timestamp);
  const ageStart = Number.isFinite(timestamp) && timestamp > 0 ? Math.min(timestamp, receivedAt) : receivedAt;
  const suppressCampaignReply = Date.now() - ageStart >= 50_000;
  const body = JSON.stringify({ events: [event] });
  const signature = await createLineSignature(body, env.LINE_CHANNEL_SECRET);
  const response = await handleLineWebhook(new Request("https://mmdbkk.com/webhooks/line", {
    method: "POST",
    headers: { "content-type": "application/json", "x-line-signature": signature },
    body,
  }), env, null, { suppressCampaignReply, requireCampaignContext: true, expectedLeadMessageId, receivedAt, leadOrder });
  if (!response.ok) return { ok: false, reason: "campaign_processor_unavailable" };
  const result = await response.json().catch(() => ({}));
  const saved = result?.saved?.[0];
  let reason = saved?.campaign_lead_reason || "campaign_not_queued";
  if (reason === "campaign_brief_waiting_for_lead" &&
      await isQueuedLineCardLeadPending(env, event, expectedLeadMessageId) === false) {
    reason = "campaign_context_unavailable";
  }
  return {
    ok: saved?.campaign_lead_queued === true,
    reason,
    queue_status: saved?.campaign_queue_status || null,
    replied: saved?.replied === true,
    reply_suppressed: suppressCampaignReply || saved?.campaign_brief_recovered === true,
  };
}

export async function processDurableLineCardUnsend(eventId, env = {}, subjectHash = "") {
  const safeEventId = asString(eventId);
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(safeEventId)) return { ok: false, reason: "invalid_event_id" };
  const safeSubjectHash = asString(subjectHash).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(safeSubjectHash)) return { ok: false, reason: "invalid_subject_hash" };
  const apiKey = asString(env.AIRTABLE_API_KEY);
  const baseId = asString(env.AIRTABLE_BASE_ID);
  const table = getAirtableTable(env);
  if (!apiKey || !baseId || !table) return { ok: false, reason: "airtable_env_missing" };
  const existing = await findExistingLineEvent(env, safeEventId, `line_${safeEventId}`, { throwOnUnavailable: true });
  let redacted = false;
  if (existing?.id) {
    const response = await fetch(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}/${encodeURIComponent(existing.id)}`, {
      method: "PATCH",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        fields: {
          member_name: "",
          line_user_id: "",
          line_id: "",
          admin_note: "[LINE message unsent]",
          payload_json: JSON.stringify({
            source_channel: "line",
            unsent: true,
            unsent_at: new Date().toISOString(),
          }),
        },
      }),
    });
    if (!response.ok) return { ok: false, found: true, redacted: false, reason: "airtable_unsend_redaction_failed", status: response.status };
    redacted = true;
  }
  if (!env.KENJI_MODEL_DEDUPE?.idFromName || !env.KENJI_MODEL_DEDUPE?.get) return { ok: false, found: Boolean(existing?.id), redacted, reason: "campaign_context_binding_missing" };
  const contextStub = env.KENJI_MODEL_DEDUPE.get(env.KENJI_MODEL_DEDUPE.idFromName(`kenji-line-card-21829530-context-v1:${safeSubjectHash}`));
  const contextResponse = await contextStub.fetch("https://kenji-model-dedupe.internal/campaign-lead/context", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "get", context: { expected_lead_inbox_id: `line_${safeEventId}`, include_inactive: true } }),
  });
  const contextPayload = await contextResponse.json().catch(() => ({}));
  if (!contextResponse.ok || contextPayload?.ok !== true) return { ok: false, found: Boolean(existing?.id), redacted, reason: "campaign_context_unavailable" };
  let contextDeleted = false;
  if (contextPayload?.found === true && contextPayload?.context?.lead_inbox_id === `line_${safeEventId}`) {
    const deleteResponse = await contextStub.fetch("https://kenji-model-dedupe.internal/campaign-lead/context", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "delete", context: { expected_lead_inbox_id: `line_${safeEventId}`, lead_inbox_id: contextPayload.context.lead_inbox_id, context_token: contextPayload.context.context_token } }),
    });
    const deleted = await deleteResponse.json().catch(() => ({}));
    if (!deleteResponse.ok || deleted?.deleted !== true) return { ok: false, found: Boolean(existing?.id), redacted, reason: "campaign_context_delete_failed" };
    contextDeleted = true;
  }
  return { ok: true, found: Boolean(existing?.id), redacted, context_deleted: contextDeleted };
}

export default {
  async fetch(request, env = {}, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/__internal/private-lead/ack") {
      if (request.method !== "POST" || !hasServiceBindingAuth(request, ["telegram-worker"]) ||
          !env.AUTH_SERVICE_LINE_TO_TELEGRAM ||
          request.headers.get("authorization") !== "Bearer " + env.AUTH_SERVICE_LINE_TO_TELEGRAM)
        return json({ok:false},403);
      const {subject,token} = await request.json();
      return json({ok:await dispatch(env,{action:"ack",subject,token})});
    }
    if (url.pathname === NOTICE_RPC) {
      if (!hasServiceBindingAuth(request, ["admin-worker"]) || !hasBearerInternalAuth(request, env)) {
        return json({ ok: false, error: "internal_auth_required" }, 401);
      }
      return receiveMembershipNotice(request, env, deliverLineText);
    }

    if (isRenewalRoute(url.pathname)) {
      return renderRenewalResponse(request, env);
    }

    if (url.pathname.startsWith(MEMBER_LIFF_PREFIX) || url.pathname.startsWith(MEMBER_SHOP_API_PREFIX) || MEMBER_LIFF_SHELL_PATHS.has(url.pathname) || MEMBER_DASHBOARD_API_PATHS.has(url.pathname) || MEMBER_PAYMENTS_API_PATHS.has(url.pathname)) {
      return handleMemberLiffFrontGate(request, env);
    }

    if (request.method === "GET" && url.pathname === "/health") {
      // Read-only MMS admin projection. Public health and webhook processing
      // retain their existing contract; use the existing internal auth checks.
      const runtime = hasServiceBindingAuth(request, ['admin-worker']) && hasBearerInternalAuth(request, env)
        ? { schema: 'mmd.kenji_runtime_flags.v1',
            line_auto_reply_enabled: isEnabled(env.LINE_AUTO_REPLY_ENABLED),
            model_reply_enabled: isEnabled(env.LINE_KENJI_MODEL_ENABLED),
            shadow_enabled: isEnabled(env.KENJI_LINE_CONTEXTUAL_SHADOW_ENABLED) }
        : null;
      return json({ ok: true, worker: WORKER_NAME, ...(runtime ? { kenji_runtime: runtime } : {}) });
    }

    if (request.method === "GET" && LINE_WEBHOOK_PATHS.has(url.pathname)) {
      return json({ ok: true, worker: WORKER_NAME, route: "line_webhook" });
    }

    if (request.method === "POST" && LINE_WEBHOOK_PATHS.has(url.pathname)) {
      return handleLineWebhook(request, env, ctx);
    }

    if (url.pathname === SERVICE_KENJI_CONVERSATION_SHADOW_RECEIPT_PATH) {
      return handleKenjiConversationShadowReceipt(request, env);
    }

    if (url.pathname === SERVICE_LINE_MODEL_AVAILABILITY_REMINDER_SMOKE_PATH) {
      return handleServiceBoundModelAvailabilityReminderSmoke(request, env);
    }

    if (url.pathname === SERVICE_LINE_MODEL_TELEGRAM_BIND_LINK_PATH) {
      return handleServiceBoundModelTelegramBindLink(request, env);
    }

    if (url.pathname === SERVICE_LINE_MODEL_AVAILABILITY_REMINDER_PATH) {
      return handleServiceBoundModelAvailabilityReminder(request, env);
    }

    if (url.pathname === SERVICE_LINE_SHOP_SHIPPING_SMOKE_PATH) {
      return handleServiceBoundShopShippingSmoke(request);
    }

    if (url.pathname === SERVICE_LINE_REFUND_RECEIPT_PATH) {
      return handleServiceBoundRefundReceipt(request, env);
    }

    if (url.pathname === SERVICE_LINE_SHOP_SHIPPING_PATH) {
      return handleServiceBoundShopShipping(request, env);
    }

    if (url.pathname === '/__internal/line/profile') {
      if (!hasServiceBindingAuth(request, ['admin-worker']) || !hasBearerInternalAuth(request, env)) return json({ ok: false, error: 'internal_auth_required' }, 401);
      return handleServiceBoundLineProfile(request, env);
    }

    if (url.pathname === '/__internal/line/model-travel-notify') {
      if (!hasServiceBindingAuth(request, ['admin-worker']) || !hasBearerInternalAuth(request, env)) return json({ ok: false, error: 'internal_auth_required' }, 401);
      if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
      try {
        const result = await deliverTravelNotice(env, await request.json());
        return json(result, result.ok ? 200 : 502);
      } catch (error) { return json({ ok: false, error: error.code || 'travel_line_unavailable' }, error.status || 503); }
    }

    if (
      url.pathname.startsWith(`${SERVICE_LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH}/`) ||
      url.pathname.startsWith(`${SERVICE_LINE_RICH_MENU_PRIVATE_MEMBER_BASE_PATH}/`) ||
      url.pathname === SERVICE_LINE_RICH_MENU_DEFAULT_PATH ||
      url.pathname === SERVICE_LINE_RICH_MENU_LIST_PATH
    ) {
      return handleServiceBoundRichMenuRoute(request, env, url.pathname);
    }

    if (request.method === "POST" && url.pathname === LINE_RICH_MENU_SYNC_PATH) {
      return handleRichMenuSync(request, env);
    }

    if (url.pathname.startsWith(`${LINE_RICH_MENU_PUBLIC_WORLD_BASE_PATH}/`)) {
      return handlePublicWorldRichMenuRoute(request, env, url.pathname, false);
    }

    if (request.method === "GET" && url.pathname === LINE_RICH_MENU_DEFAULT_PATH) {
      return handleRichMenuDefault(request, env);
    }

    if (request.method === "GET" && url.pathname === LINE_RICH_MENU_LIST_PATH) {
      return handleRichMenuList(request, env);
    }

    if (request.method === "POST" && url.pathname === INTERNAL_AI_SERVICE_BINDING_SMOKE.path) {
      if (!hasAiServiceSmokeAuth(request, env)) return json({ ok: false, error: "ai_service_smoke_auth_required" }, 401);
      const smokeInput = await request.clone().json().catch(() => null);
      const result = smokeInput?.mode === ELIGIBLE_RECOMMENDATION_SHADOW_SMOKE_MODE
        ? await runEligibleKenjiRecommendationShadowSmoke(env)
        : smokeInput?.mode === REAL_RECOMMENDATION_SHADOW_SMOKE_MODE
          ? await runRealKenjiRecommendationShadowSmoke(env)
          : smokeInput?.mode === CONTEXTUAL_UNDERSTANDING_SHADOW_SMOKE_MODE
            ? await runKenjiContextualUnderstandingShadowSmoke(env)
            : await runInternalAiServiceBindingSmoke(env);
      return json(result.payload, result.status);
    }

    if (request.method === "POST" && url.pathname === "/v1/internal/line/public-menu-fallback") {
      if (!hasInternalAuth(request, env)) return json({ ok: false, error: "internal_auth_required" }, 401);

      const body = await readJson(request);
      if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_json" }, 400);

      const result = await pushLinePublicMenu(body, env, request);
      return json(result, result.ok ? 200 : 400);
    }

    return json({ ok: false, error: "not_found" }, 404);
  },
};
