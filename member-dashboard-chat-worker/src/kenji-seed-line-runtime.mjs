import { deliveryReceiptQaRequested, handleKenjiDeliveryReceiptQaEvents } from "../../shared/kenji-delivery-receipt-qa.mjs";
import {canReviewJobs} from './owned-job-history.mjs';
import {oaMembershipMessage} from './kenji-oa-membership.mjs';
import { isKenjiPerVoiceEvent, kenjiPerVoiceCaseDecision } from "./kenji-line-per-voice-cases.mjs";
import { hasRecentDirectPaymentContext } from "./line-group-ingress-front-gate.js";
import { restrictedReplyCategories, categoryReplyTransportAllowed, withCategoryReplyGrant, CATEGORY_REPLY_GRANT } from './kenji-reply-category-gate.mjs';
import {replyEvidence} from "./kenji-public-session.mjs";
import { runApprovedCategoryTurn } from './kenji-category-turn.mjs';
import { isProtectedAlbumQuestion, publicAlbumDiscoveryReply } from './kenji-profile-link.mjs';
import { GWS_ALBUMS_URL } from './my-mmd-gws-albums.mjs';
import { EMS_ALBUMS_URL } from './my-mmd-ems-albums.mjs';
import { richMenuNavigation, resolveRichMenuNavigation } from "./rich-menu-navigation-reply.mjs";
import { isCheckptsShortcut, resolveCheckptsShortcut, richMenuConversationStart, resolveRichMenuConversation } from "./rich-menu-conversation.mjs";
import { CHECKPTS_INTAKE, isRetiredCheckptsCommand } from "./checkpts-command.mjs";
import { KENJI_LINE_INTAKE_RECEIPTS, confirmedKenjiInboxId, kenjiIntakeEventKey } from "./kenji-line-intake-receipt.mjs";
import { APPLY_PROFILE_IMAGES, isApplyProfileImage, markApplyProfileImage, lineIntakeCommand, lineIntakeTopic, readLineIntakeCatalog, resolveLineIntakeReply } from "./kenji-line-intake-commands.mjs";
import { resolveKenjiLiveMemberContext } from "./kenji-live-member-truth-adapter.mjs";
import { handleLineRightsCheck } from "./kenji-line-rights-check.mjs";
import { isRichMenuSupport, resolveRichMenuSupport } from "./rich-menu-membership-response.mjs";
import {
  inferLineIntent,
  claimKenjiModelEvent,
  requestKenjiRuntimeStatus,
  getLineOwnerTakeoverState,
  resolveKenjiLineReply,
  resolveLineCardCampaignTrigger,
  verifyLineSignature,
} from "./index.js";
import {
  resolveKenjiLineContinuity,
  writeKenjiLineMatrixTurn,
} from "./kenji-line-continuity-runtime.mjs";
import { applyKenjiNextAction } from "./kenji-line-next-action.mjs";
import {
  buildKenjiLiveTruthDecision,
  resolveKenjiLineLiveTruth,
  resolveKenjiLineSnapshotTruth,
  resolveKenjiCheckptsTruth,
} from "./kenji-line-live-truth.mjs";
import {
  buildKenjiAvailabilityDecision,
  resolveKenjiLineAvailability,
} from "./kenji-line-availability-live.mjs";
import { refineKenjiSalesIntent, salesCardKey } from "./kenji-sales-reply-v2-policy.mjs";
import { resolveKenjiSalesReply, inspectKenjiSalesPublication } from "./kenji-sales-reply-v2-runtime.mjs";
import { careBackOctoberFollowup } from './kenji-care-back-october.mjs';
import { recordDeliveredKenjiLineReply } from "./kenji-line-conversation-history.mjs";
import { decideKenjiFirstContactMembership } from "./kenji-line-first-contact-membership.mjs";
import { isKenjiExplicitTopicChange, kenjiPositiveClause, resolveKenjiContextFollowup } from "./kenji-context-followup.mjs";
import { entryTopicCommand, entryTopicReply } from "./kenji-entry-topics.mjs";
import { resolveMembershipStatusReply } from "./kenji-membership-status-reply.mjs";
import { beginKenjiPerTurn, kenjiPerMayReply, perCasesEnabled, queueKenjiPerCase, shouldDelayKenjiPerReply } from "./kenji-per-case.mjs";
import { ownerContextTestAllowed } from "./kenji-owner-context-test.mjs";

const LINE_REPLY_URL = "https://api.line.me/v2/bot/message/reply";
const KENJI_KNOWLEDGE_TABLE_FALLBACK = "tblsLd1uVOtG2kHoU";
const KENJI_AI_MESSAGE_EVENTS_TABLE_FALLBACK = "tbljCYfYqfm8gBTPq";
const LINE_CHANNEL = "LINE_OFC";
const SMOKE_QUERY = "kenji_seed_smoke";
const KNOWLEDGE_TIMEOUT_MS = 900;

// Only reviewed, navigation-safe Seed Pack cards may drive an autonomous LINE
// reply. Payment, live availability, access/entitlement truth, final pricing,
// and any card whose lifecycle requires handoff stay outside this allowlist.
export const SEED_AUTO_REPLY_BY_INTENT = Object.freeze({
  membership_signup: "kenji_seed_v1_membership_01",
  membership_renewal: "kenji_seed_v1_membership_02",
  membership: "kenji_seed_v1_membership_01",
  mmd_companion: "kenji_seed_v1_route_01",
  mms_wellness: "kenji_seed_v1_route_02",
  partner_venue: "kenji_seed_v1_route_03",
  privacy_request: "kenji_seed_v1_privacy_01",
});

// These cards may govern classification/handoff metadata, but their customer
// answer is never promoted to an autonomous reply by this runtime.
export const SEED_HANDOFF_BY_INTENT = Object.freeze({
  payment_slip: "kenji_seed_v1_payment_01",
  payment_status: "kenji_seed_v1_payment_02",
  availability_request: "kenji_seed_v1_booking_02",
  pricing_review: "kenji_seed_v1_booking_04",
  private_talent: "kenji_seed_v1_route_04",
});

const NEVER_AUTOREPLY_INTENTS = new Set([
  "payment_slip",
  "payment_status",
  "payment_dispute",
  "refund_request",
  "availability_request",
  "pricing_review",
  "internal_access",
  "membership_status",
  "points_status",
  "vip",
  "svip",
  "black_card",
  "model_access_verification",
]);

function text(value) {
  return value == null ? "" : String(value).trim();
}

function enabled(value) {
  return ["1", "true", "yes", "on"].includes(text(value).toLowerCase());
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-mmd-worker": "member-dashboard-chat-worker",
      "x-mmd-kenji-runtime": "seed-pack-v1",
      "x-mmd-kenji-reply-pack": "2026-09-14.2",
    },
  });
}

function pathOf(request) {
  return new URL(request.url).pathname.toLowerCase().replace(/\/{2,}/g, "/");
}

export function isKenjiSeedLineRequest(request) {
  const path = pathOf(request);
  return path === "/webhooks/line" || path === "/webhooks/line/";
}

function escapeFormulaValue(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function allowedOnLine(value) {
  const channels = Array.isArray(value) ? value : [value];
  return channels.map((item) => text(item)).includes(LINE_CHANNEL);
}

function safePerVoice(value) {
  const answer = text(value);
  if (!answer || answer.length > 1600) return false;
  return !/(?:\bkenji\b|เคนจิ|ทีม(?:งาน)?|ระบบ|airtable|record[_\s-]?id|secret|token|authorization|bearer|ชำระ(?:เงิน)?สำเร็จ(?:แล้ว)?|ยืนยัน(?:การ)?ชำระ(?:เงิน)?(?:แล้ว)?|เปิดสมาชิก(?:แล้ว)?|ยืนยัน(?:การ)?จอง(?:แล้ว)?|ได้รับสิทธิ์(?:แล้ว)?)/i.test(answer);
}

function knowledgeTable(env = {}) {
  return text(env.AIRTABLE_KENJI_KNOWLEDGE_TABLE_ID || KENJI_KNOWLEDGE_TABLE_FALLBACK);
}

function aiEventsTable(env = {}) {
  return text(env.AIRTABLE_TABLE_AI_MESSAGE_EVENTS_ID || KENJI_AI_MESSAGE_EVENTS_TABLE_FALLBACK);
}

async function fetchSeedCard(env = {}, knowledgeId = "") {
  const apiKey = text(env.AIRTABLE_API_KEY);
  const baseId = text(env.AIRTABLE_BASE_ID);
  const table = knowledgeTable(env);
  const id = text(knowledgeId);
  if (!apiKey || !baseId || !table || !id) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("seed_knowledge_timeout"), KNOWLEDGE_TIMEOUT_MS);
  try {
    const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "1");
    url.searchParams.set(
      "filterByFormula",
      `AND({status}=\"active\",{knowledge_id}=\"${escapeFormulaValue(id)}\")`,
    );
    [
      "knowledge_id",
      "customer_answer",
      "allowed_channels",
      "status",
      "response_mode",
      "risk_level",
      "source_path",
    ].forEach((field) => url.searchParams.append("fields[]", field));

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => ({}));
    const fields = Array.isArray(payload?.records) ? payload.records[0]?.fields : null;
    if (!fields || text(fields.status).toLowerCase() !== "active" || !allowedOnLine(fields.allowed_channels)) return null;
    return fields;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function withDecisionMetadata(base = {}, overrides = {}) {
  return {
    text: text(base.text),
    fallback: base.fallback === true,
    reply_source: text(base.reply_source) || "deterministic",
    model_attempted: base.model_attempted === true,
    model_success: base.model_success === true,
    model_latency_ms: Number(base.model_latency_ms) || 0,
    knowledge_hits: Number(base.knowledge_hits) || 0,
    guard_blocked: base.guard_blocked === true,
    guard_reason: text(base.guard_reason),
    selected_knowledge_ids: Array.isArray(base.selected_knowledge_ids) ? base.selected_knowledge_ids.filter(Boolean) : [],
    knowledge_response_mode: text(base.knowledge_response_mode),
    knowledge_risk_level: text(base.knowledge_risk_level),
    knowledge_source_path: text(base.knowledge_source_path),
    handoff_required: base.handoff_required === true,
    handoff_reason: text(base.handoff_reason),
    inferred_intent: text(base.inferred_intent),
    continuity_decision: text(base.continuity_decision),
    continuity_topic: text(base.continuity_topic),
    continuity_stage: text(base.continuity_stage),
    truth_authority: text(base.truth_authority),
    truth_status: text(base.truth_status),
    live_truth_used: base.live_truth_used === true,
    live_truth_verified: base.live_truth_verified === true,
    clear_model_context: base.clear_model_context === true,
    model_context: base.model_context && typeof base.model_context === "object"
      ? {
          model_code: text(base.model_context.model_code).slice(0, 80),
          working_name: text(base.model_context.working_name).slice(0, 120),
        }
      : null,
    model_browse_state: base.model_browse_state && typeof base.model_browse_state === "object"
      ? {
          awaiting: text(base.model_browse_state.awaiting).slice(0, 40),
          preferred_model_gender: text(base.model_browse_state.preferred_model_gender).slice(0, 20),
        }
      : null,
    ...overrides,
  };
}

async function deterministicFallback(event, env, options = {}) {
  // A Seed-mapped miss must not silently fall back to a legacy Knowledge ID.
  // Disable Knowledge for this one resolution and retain all deterministic
  // truth/model-access guards from the canonical resolver.
  const decision = await resolveKenjiLineReply(event, {}, {
    ...env,
    LINE_KENJI_KNOWLEDGE_ENABLED: "false",
  }, options);
  return withDecisionMetadata(decision);
}

function cardMetadata(card = {}) {
  return {
    selected_knowledge_ids: [text(card.knowledge_id)].filter(Boolean),
    knowledge_response_mode: text(card.response_mode),
    knowledge_risk_level: text(card.risk_level),
    knowledge_source_path: text(card.source_path),
  };
}

function continuityMetadata(options = {}, inferredIntent = "") {
  const continuity = options?.continuity || {};
  return {
    inferred_intent: text(inferredIntent),
    continuity_decision: text(continuity.decision),
    continuity_topic: text(continuity.topic),
    continuity_stage: text(continuity.conversation_stage),
  };
}

export async function resolveKenjiSeedDecision(event = {}, env = {}, options = {}) {
  if (isProtectedAlbumQuestion(event)) {
    return withDecisionMetadata({}, { ...publicAlbumDiscoveryReply(), handoff_required:false });
  }
  const raw = event?.type === "message" && event?.message?.type === "text"
    ? text(event.message.text)
    : event?.type === "postback"
      ? text(event?.postback?.displayText || event?.postback?.data)
      : "";
  const inferredIntent = refineKenjiSalesIntent(raw, text(options.currentIntent || inferLineIntent(raw, event)));
  // Carry context only for an unclassified turn, never overwrite a new command.
  const intent = careBackOctoberFollowup(raw, options.continuity, options.now) ||
    (["note_only", "line_event"].includes(inferredIntent)
      ? text(options?.continuity?.effective_intent || inferredIntent) : inferredIntent);
  const continuityMeta = continuityMetadata(options, inferredIntent);
  const photoAccuracy = /(?:ตรง\s*ปก|ตัวจริง.{0,16}(?:เหมือน|ตรง).{0,8}(?:รูป|ภาพ)|(?:รูป|ภาพ).{0,16}(?:ตัวจริง|ถ่าย(?:ใหม่|ล่าสุด)))/i.test(raw);
  const adTerms = /(?:โฆษณา|เห็น\s*แอด|ใน\s*แอด)/i.test(raw) && /(?:\d|เงื่อนไข|สิทธิ์|ส่วนลด|ได้อะไร|กี่ครั้ง|ใช้ยังไง)/i.test(raw);
  if (["note_only", "line_event", "pricing_review"].includes(inferredIntent) && (photoAccuracy || adTerms)) {
    return withDecisionMetadata({}, {
      ...continuityMeta,
      intent: "human_handoff",
      text: adTerms
        ? "เข้าใจว่าถามเรื่องยอดใช้จ่าย สิทธิ์หรือส่วนลด และจำนวนครั้งตามโฆษณาครับ ขอภาพหรือลิงก์โฆษณาที่เห็น เพื่อให้เปอร์ตรวจว่าข้อเสนอไหน เงื่อนไขและช่วงเวลาใด รวมถึงใช้กับบัญชีนี้ได้หรือไม่ ก่อนยืนยันครับ ยังไม่ถือว่ายอดหรือจำนวนครั้งที่พิมพ์มาเป็นสิทธิ์ที่ใช้ได้ และยังไม่ต้องชำระจากข้อความนี้ครับ"
        : "เข้าใจว่าถามว่าตัวจริงตรงกับรูปที่เห็นไหมครับ ขอชื่อหรือรหัสกับรูปที่หมายถึง เพื่อให้เปอร์ตรวจแหล่งที่มาและความเป็นปัจจุบันของรูปก่อนครับ ตอนนี้ยังไม่ยืนยันว่าตรงปกหรือรับประกันรูปลักษณ์แทนเจ้าตัวครับ",
      reply_source: "bounded_inquiry_review",
      handoff_required: true,
      handoff_reason: adTerms ? "advertisement_terms:per_review" : "photo_accuracy:per_review",
    });
  }
  const followup = /^(?:ผม\s*)?(?:ขอ)?ถามเพิ่ม(?:ก่อน)?(?:ได้ไหม|ได้มั้ย)/i.test(raw.replace(/\s+/g, ""));
  const privateDetail = /(?:เป็น\s*(?:gay|เกย์)|รสนิยมทางเพศ)/i.test(raw);
  const profileCue = /^(?:profile\s+|โปรไฟล์\s*)/i.test(raw);
  if (["note_only", "line_event"].includes(inferredIntent) && (followup || privateDetail || profileCue)) {
    return withDecisionMetadata({}, {
      ...continuityMeta,
      intent: privateDetail || profileCue ? "human_handoff" : "note_only",
      text: privateDetail
        ? "เรื่องรสนิยมทางเพศเป็นข้อมูลส่วนตัวครับ ผมไม่เดาหรือยืนยันแทนเจ้าตัว ถ้าต้องการทราบลักษณะการรับงาน ให้เปอร์ตรวจเฉพาะข้อมูลที่เจ้าตัวยินยอมเปิดเผยครับ ยังไม่ยืนยันบริการหรือคิวครับ"
        : profileCue
          ? "ได้รับชื่อโปรไฟล์ที่ส่งมาแล้วครับ ต้องการสอบถามโปรไฟล์นี้ด้านไหนครับ ชื่อที่พิมพ์มาไม่ใช้ยืนยันบัญชีหรือสิทธิ์สมาชิก หากต้องการตรวจสิทธิ์ ให้พิมพ์ เช็กสิทธิ์ เพื่ออ่านจากบัญชี LINE ที่ผูกไว้ครับ"
          : "ถามเพิ่มได้เลยครับ อยากทราบเรื่องไหนเกี่ยวกับคนที่คุยกันอยู่ หากเป็นข้อมูลส่วนตัวหรือเงื่อนไขรับงาน ต้องให้เปอร์ตรวจข้อมูลที่เปิดเผยได้ก่อนครับ",
      reply_source: "bounded_followup",
      handoff_required: privateDetail || profileCue,
      handoff_reason: privateDetail || profileCue ? "model_detail:per_review" : "",
    });
  }
  const contextFollowup = enabled(env.LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED)
    ? resolveKenjiContextFollowup(raw, inferredIntent, options.continuity) : null;
  if (contextFollowup) return withDecisionMetadata({}, { ...continuityMeta, ...contextFollowup });
  // Campaign copy must never reach the retired deterministic CARE BACK answers.
  // Noncampaign topics retain the existing seed, live-truth and handoff paths.
  const salesReply = await resolveKenjiSalesReply(event, env, { ...options, intent });
  if (salesReply) return withDecisionMetadata({}, { ...salesReply, ...continuityMeta, intent });
  const autoKnowledgeId = SEED_AUTO_REPLY_BY_INTENT[intent];
  const handoffKnowledgeId = SEED_HANDOFF_BY_INTENT[intent];
  const liveTruthDecision = buildKenjiLiveTruthDecision(intent, options.liveTruth || {}, options.continuity || {});
  const availabilityDecision = buildKenjiAvailabilityDecision(intent, options.liveAvailability || {});

  if (liveTruthDecision) {
    return withDecisionMetadata({}, {
      ...liveTruthDecision,
      ...continuityMeta,
      intent,
    });
  }

  if (availabilityDecision) {
    return withDecisionMetadata({}, {
      ...availabilityDecision,
      ...continuityMeta,
      intent,
    });
  }

  if (autoKnowledgeId && !NEVER_AUTOREPLY_INTENTS.has(intent) && enabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)) {
    const card = await fetchSeedCard(env, autoKnowledgeId);
    const answer = text(card?.customer_answer);
    if (
      card &&
      text(card.response_mode).toLowerCase() === "auto_reply_allowed" &&
      safePerVoice(answer)
    ) {
      return withDecisionMetadata({}, {
        text: answer,
        reply_source: "seed_knowledge",
        knowledge_hits: 1,
        ...cardMetadata(card),
        ...continuityMeta,
        handoff_required: false,
        handoff_reason: "",
        intent,
      });
    }

    const fallback = await deterministicFallback(event, env, options);
    return withDecisionMetadata(fallback, {
      ...continuityMeta,
      intent,
      reply_source: fallback.reply_source || "deterministic",
    });
  }

  if (handoffKnowledgeId && enabled(env.LINE_KENJI_KNOWLEDGE_ENABLED)) {
    const card = await fetchSeedCard(env, handoffKnowledgeId);
    const fallback = await deterministicFallback(event, env, options);
    const mode = text(card?.response_mode).toLowerCase();
    if (card && ["handoff_required", "owner_approval_required"].includes(mode)) {
      return withDecisionMetadata(fallback, {
        ...cardMetadata(card),
        ...continuityMeta,
        intent,
        reply_source: "seed_handoff",
        knowledge_hits: 1,
        handoff_required: true,
        handoff_reason: `${intent}:${mode}`,
      });
    }
    return withDecisionMetadata(fallback, {
      ...continuityMeta,
      intent,
      handoff_required: true,
      handoff_reason: `${intent}:protected_truth`,
    });
  }

  const decision = await resolveKenjiLineReply(event, {}, env, options);
  const protectedIntent = NEVER_AUTOREPLY_INTENTS.has(intent);
  return withDecisionMetadata(decision, {
    ...continuityMeta,
    intent,
    handoff_required: protectedIntent || decision.handoff_required === true,
    handoff_reason: protectedIntent
      ? `${intent}:protected_truth`
      : text(decision.handoff_reason),
  });
}

function eventIdOf(event = {}) {
  return text(event?.message?.id || event?.webhookEventId || event?.replyToken || `evt_${Date.now()}`);
}

function replyTokenOf(event = {}) {
  return text(event?.replyToken);
}

function isDirectUserEvent(event = {}) {
  return text(event?.source?.type).toLowerCase() === "user";
}

export function kenjiTelemetryEventId(event = {}) {
  return `kai_line_${eventIdOf(event)}`.slice(0, 120);
}

function normalizeTelemetryIntent(intent = "") {
  const value = text(intent);
  if (value.startsWith("membership") || ["points", "points_status"].includes(value)) return "membership_question";
  if (value.startsWith("payment") || value === "care_back_payment_points") return "payment_question";
  if (["privacy_request", "internal_access"].includes(value)) return "privacy_question";
  if (["complaint_escalation", "human_handoff"].includes(value)) return "complaint";
  if (["vip", "svip", "black_card"].includes(value)) return "vip_blackcard";
  if (["model_lookup", "model_access_verification", "private_talent"].includes(value)) return "model_request";
  if (["mmd_companion", "mms_wellness", "partner_venue", "availability_request", "pricing_review"].includes(value)) return "booking_intake";
  if (["booking_status", "aftercare"].includes(value)) return value;
  return "unknown";
}

function normalizeRisk(intent = "", decision = {}) {
  const cardRisk = text(decision.knowledge_risk_level).toLowerCase();
  if (["low", "medium", "high", "critical"].includes(cardRisk)) return cardRisk;
  if (["payment_slip", "payment_status", "internal_access", "privacy_request"].includes(intent)) return "critical";
  if (decision.handoff_required || ["availability_request", "pricing_review", "membership_status", "points_status"].includes(intent)) return "high";
  if (["membership_signup", "membership_renewal"].includes(intent)) return "low";
  return "medium";
}

function telemetryResponseMode(decision = {}, delivered = false) {
  if (decision.guard_blocked && !decision.handoff_required) return "blocked";
  if (decision.handoff_required) return "handoff_required";
  if (delivered && decision.text) return "auto_reply_sent";
  return "blocked";
}

function telemetryFinalStatus(decision = {}, delivered = false, attempted = false) {
  if (attempted && !delivered) return "failed";
  if (decision.handoff_required) return "escalated";
  if (delivered) return "sent";
  return "processed";
}

async function findAiEvent(env = {}, telemetryEventId = "") {
  const apiKey = text(env.AIRTABLE_API_KEY);
  const baseId = text(env.AIRTABLE_BASE_ID);
  const table = aiEventsTable(env);
  if (!apiKey || !baseId || !table || !telemetryEventId) return null;
  try {
    const url = new URL(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "1");
    url.searchParams.set("filterByFormula", `{event_id}=\"${escapeFormulaValue(telemetryEventId)}\"`);
    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => ({}));
    return Array.isArray(payload?.records) ? payload.records[0] || null : null;
  } catch (_) {
    return null;
  }
}

const MY_STATUS_GUARD_REASONS = new Set([
  "per_case_guard", "category_no_approved_reply", "category_initial_runtime_unavailable",
  "category_initial_kill_switch", "category_initial_disabled", "category_event_ineligible",
  "category_continuity_unavailable", "category_fresh_runtime_unavailable", "category_fresh_kill_switch",
  "category_owner_takeover", "category_owner_unavailable", "category_resolution_exception",
  "qa_repeat_or_unverified",
  "category_gate_exception", "category_transport_exception", "category_transport_suppressed",
  "category_transport_unconfigured", "category_transport_request_failed", "category_transport_failed",
  "line_redelivery", "runtime_line_kill", "reply_not_eligible",
]);

async function logMyStatusDelivery({ event, decision, attempted = false, delivered = false, deliveryStatus = null }) {
  // Correlate the same LINE event across diagnostic records without logging a raw identifier.
  const eventId = text(event.webhookEventId || event.message?.id);
  const digest = eventId ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(eventId)) : null;
  const eventHash = digest
    ? Array.from(new Uint8Array(digest).subarray(0, 12), byte => byte.toString(16).padStart(2, "0")).join("")
    : null;
  const reason = text(decision.guard_reason);
  console.info(JSON.stringify({
    event: "kenji_line_command_delivery",
    command_kind: "my_status",
    event_hash: eventHash,
    guard_reason: MY_STATUS_GUARD_REASONS.has(reason) ? reason : reason ? "other" : null,
    truth_status: ["verified", "unavailable"].includes(decision.truth_status) ? decision.truth_status : null,
    reply_attempted: attempted === true,
    reply_sent: delivered === true,
    reply_http_status: Number.isInteger(deliveryStatus) && deliveryStatus >= 100 && deliveryStatus <= 599
      ? deliveryStatus : null,
  }));
}

export async function writeKenjiAiMessageEvent({ env = {}, event = {}, decision = {}, commandKind, delivered = false, attempted = false, deliveryStatus = null, intakeReceipts = new Map() } = {}) {
  if (commandKind === "my_status") {
    await logMyStatusDelivery({ event, decision, attempted, delivered, deliveryStatus }).catch(() => {});
  }
  const apiKey = text(env.AIRTABLE_API_KEY);
  const baseId = text(env.AIRTABLE_BASE_ID);
  const table = aiEventsTable(env);
  if (!apiKey || !baseId || !table) return { skipped: true, reason: "airtable_env_missing" };

  const linked = await confirmedKenjiInboxId(intakeReceipts, event);
  const inboxId = decision.guard_reason === "qa_repeat_or_unverified" &&
    linked !== "line_" + kenjiIntakeEventKey(event) ? "" : linked;
  const telemetryEventId = kenjiTelemetryEventId(event);
  const existing = await findAiEvent(env, telemetryEventId);
  if (existing?.id) return { id: existing.id, event_id: telemetryEventId, deduped: true };

  const intent = text(decision.intent) || inferLineIntent(
    event?.type === "message" ? text(event?.message?.text) : "",
    event,
  );
  const selected = Array.isArray(decision.selected_knowledge_ids)
    ? decision.selected_knowledge_ids.map(text).filter(Boolean)
    : [];
  const handoffReason = text(decision.handoff_reason || decision.guard_reason).slice(0, 500);
  const fields = {
    event_id: telemetryEventId,
    created_at: new Date().toISOString(),
    channel: LINE_CHANNEL,
    source_path: text(decision.knowledge_source_path) || "/webhooks/line",
    detected_intent: normalizeTelemetryIntent(intent),
    risk_level: normalizeRisk(intent, decision),
    response_mode: telemetryResponseMode(decision, delivered),
    selected_knowledge_ids: selected.join(", "),
    generated_reply: text(decision.text).slice(0, 1600),
    handoff_required: decision.handoff_required === true,
    handoff_reason: handoffReason,
    final_status: telemetryFinalStatus(decision, delivered, attempted),
    ...(inboxId ? { linked_console_inbox_id: inboxId } : {}),
    payload_json: JSON.stringify({
      telemetry_version: "kenji_seed_runtime_v1",
      ...(commandKind === "my_status" ? { command_kind: "my_status" } : {}),
      reply_pack_version: text(decision.reply_pack_version),
      exact_intent: intent,
      inferred_intent: text(decision.inferred_intent),
      continuity_decision: text(decision.continuity_decision),
      continuity_topic: text(decision.continuity_topic),
      reply_source: text(decision.reply_source),
      guard_blocked: decision.guard_blocked === true,
      guard_reason: text(decision.guard_reason).slice(0, 160),
      knowledge_hits: Number(decision.knowledge_hits) || 0,
      cta_type: text(decision.cta_type),
      cta_route: text(decision.cta_route),
      cta_appended: decision.cta_appended === true,
      canonical_level: text(decision.canonical_level),
      response_level: text(decision.response_level),
      membership_reason: text(decision.membership_reason),
      truth_authority: text(decision.truth_authority),
      truth_status: text(decision.truth_status),
      live_truth_used: decision.live_truth_used === true,
      line_delivery_attempted: attempted === true,
      line_delivery_succeeded: delivered === true,
      line_delivery_status: Number.isInteger(deliveryStatus) ? deliveryStatus : null,
      seed_pack: "v1",
    }),
  };

  // Deliberately omit line_user_id, contact_value, and user_message. Runtime
  // telemetry needs decision evidence, not duplicated customer PII.
  try {
    const response = await fetch(`https://api.airtable.com/v0/${baseId}/${encodeURIComponent(table)}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ fields }),
    });
    if (!response.ok) return { skipped: true, reason: "airtable_write_failed", status: response.status };
    const payload = await response.json().catch(() => ({}));
    return { id: text(payload?.id), event_id: telemetryEventId, deduped: false };
  } catch (_) {
    return { skipped: true, reason: "airtable_write_failed" };
  }
}

async function sendReply(env = {}, replyToken = "", replyText = "", replyButton = null) {
  if (!categoryReplyTransportAllowed(env, replyToken, replyText, replyButton)) return {ok:false,suppressed:true,error:'reply_category_silent'};
  const token = text(env.LINE_CHANNEL_ACCESS_TOKEN);
  const reply = text(replyToken);
  const answer = text(replyText).slice(0, 1600);
  if (!token || !reply || !answer) return { ok: false, error: "reply_not_configured" };
  const membershipMessage = oaMembershipMessage(env, env[CATEGORY_REPLY_GRANT], answer);
  const careBackStatusButton = restrictedReplyCategories(env) &&
    ((replyButton?.label === 'เช็กสิทธิ์และต่ออายุ' &&
      replyButton.uri === 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22') ||
      (replyButton?.label === 'ดูข้อเสนอต่ออายุ' && env.KENJI_LINE_LIFF_MEMBERSHIP_ENABLED === 'true' &&
       replyButton.uri === 'https://liff.line.me/2010862595-yT4DCEMc/?intent=renew&view=renew22')) &&
    answer.split('\n').at(-1) === replyButton.uri;
  const membershipButton = restrictedReplyCategories(env) && replyButton?.label === 'เปิด My MMD' && [
    'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22',
    'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=renew&view=package',
  ].includes(replyButton?.uri);
  const status22Button = restrictedReplyCategories(env) &&
    replyButton?.uri === 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22' &&
    ['ดูสถานะสมาชิก','ยืนยันตัวตนใน MY MMD'].includes(replyButton.label);
  const careBackStatusCard = (careBackStatusButton || status22Button) ? {
    type: 'flex',
    altText: (status22Button ? 'MY STATUS · ' : 'MY MMD · ') + replyButton.label,
    contents: {
      type: 'bubble',
      body: { type: 'box', layout: 'vertical', spacing: 'md', contents: [
        { type: 'text', text: status22Button ? 'MY STATUS' : 'MY MMD', weight: 'bold', size: 'xl', color: '#6B1C2B' },
        { type: 'text', text: status22Button ? 'เปิดใน LINE บัญชีเดิมเพื่อยืนยันตัวตนและตรวจสถานะสมาชิกครับ' : 'ตรวจสิทธิ์ของบัญชีคุณก่อนสมัครหรือต่ออายุครับ', wrap: true, size: 'md', color: '#333333' },
      ] },
      footer: { type: 'box', layout: 'vertical', contents: [
        { type: 'button', style: 'primary', color: '#6B1C2B',
          action: { type: 'uri', label: replyButton.label, uri: replyButton.uri, altUri: { desktop: replyButton.uri } } },
      ] },
    },
  } : null;
  try {
    const response = await fetch(LINE_REPLY_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ replyToken: reply, messages: membershipMessage ? [membershipMessage] : [{ type: "text", text: answer,
        ...(membershipButton ? {quickReply:{items:[{type:'action',action:{type:'uri',label:replyButton.label,uri:replyButton.uri}}]}} : {}),
        ...([EMS_ALBUMS_URL, GWS_ALBUMS_URL].includes(replyButton?.uri) ? { quickReply: { items: [{ type: "action", action: { type: "uri", label: replyButton.uri === GWS_ALBUMS_URL ? "ดูอัลบั้ม GWs" : "ดูอัลบั้ม EMs", uri: replyButton.uri } }] } } : {}) }, ...(careBackStatusCard ? [careBackStatusCard] : [])] }),
    });
    return response.ok
      ? { ok: true, status: response.status }
      : { ok: false, status: response.status, error: "line_reply_failed" };
  } catch (_) {
    return { ok: false, error: "line_reply_request_failed" };
  }
}

async function runLegacyShadow(request, env, ctx, legacyWorker, rawBody, events, intakeReceipts) {
  if (!legacyWorker?.fetch) return null;
  const shadowRequest = new Request(request.url, {
    method: "POST",
    headers: new Headers(request.headers),
    body: rawBody,
  });
  const shadowEnv = { ...env, LINE_AUTO_REPLY_ENABLED: "false", [CHECKPTS_INTAKE]: true, [KENJI_LINE_INTAKE_RECEIPTS]: intakeReceipts };
  const profileImages = new Set();
  for (const event of events) {
    if (event?.message?.type !== "image") continue;
    const continuity = await resolveKenjiLineContinuity({ env, event, currentIntent: "model_application" }).catch(() => ({}));
    if (isApplyProfileImage(event, continuity)) markApplyProfileImage(profileImages, event);
  }
  if (profileImages.size) shadowEnv[APPLY_PROFILE_IMAGES] = profileImages;
  // Finish the menu tap's intake state before the reply owner writes its
  // delivered context. A deferred legacy write could otherwise overwrite it.
  const profileHistory = restrictedReplyCategories(env) && enabled(env.LINE_KENJI_MODEL_ACCESS_ENABLED);
  const intakeCtx = profileHistory || profileImages.size || events.some(event => richMenuNavigation(event) || lineIntakeCommand(event)) ? null : ctx;
  const response = await legacyWorker.fetch(shadowRequest, shadowEnv, intakeCtx).catch(() => null);
  if (!response?.ok) return null;
  return response.json().catch(() => null);
}

async function handleSyntheticSmoke(request, env) {
  const url = new URL(request.url);
  const intent = text(url.searchParams.get("intent")) || "mms_wellness";
  const id = SEED_AUTO_REPLY_BY_INTENT[intent] || SEED_HANDOFF_BY_INTENT[intent];
  if (!id) return json({ ok: false, synthetic: true, error: "unsupported_intent" }, 400);
  const card = await fetchSeedCard(env, id);
  if (!card) return json({ ok: false, synthetic: true, error: "published_seed_card_not_found", intent, knowledge_id: id }, 503);
  const mode = text(card.response_mode).toLowerCase();
  const autoEligible = SEED_AUTO_REPLY_BY_INTENT[intent] === id && mode === "auto_reply_allowed" && safePerVoice(card.customer_answer);
  return json({
    ok: true,
    synthetic: true,
    seed_pack: "v1",
    intent,
    knowledge_id: id,
    response_mode: mode,
    risk_level: text(card.risk_level),
    source_path: text(card.source_path),
    auto_reply_eligible: autoEligible,
    line_delivery_attempted: false,
    telemetry_write_attempted: false,
  });
}

export async function handleKenjiSeedLineRequest(request, env = {}, ctx = null, legacyWorker = null, registeredPerTurn = undefined) {
  if (!isKenjiSeedLineRequest(request)) return legacyWorker?.fetch ? legacyWorker.fetch(request, env, ctx) : json({ ok: false, error: "not_found" }, 404);

  const url = new URL(request.url);
  if (request.method === "GET" && url.searchParams.get("kenji_sales_v2_smoke") === "1") {
    const inspection = await inspectKenjiSalesPublication(env);
    return json({ ...inspection, synthetic: true }, inspection.ok ? 200 : 503);
  }
  if (request.method === "GET" && url.searchParams.get(SMOKE_QUERY) === "1") {
    return handleSyntheticSmoke(request, env);
  }
  if (request.method !== "POST") {
    return legacyWorker?.fetch ? legacyWorker.fetch(request, env, ctx) : json({ ok: true, route: "line_webhook" });
  }

  const rawBody = await request.text();
  const signature = text(request.headers.get("x-line-signature"));
  if (!await verifyLineSignature(rawBody, signature, env.LINE_CHANNEL_SECRET)) {
    return json({ ok: false, error: "invalid_signature" }, 401);
  }

  let body;
  try {
    body = JSON.parse(rawBody || "{}");
  } catch (_) {
    return json({ ok: false, error: "invalid_json" }, 400);
  }

  const events = Array.isArray(body?.events) ? body.events : [];
  if (deliveryReceiptQaRequested(env)) return handleKenjiDeliveryReceiptQaEvents(env,events);
  const intakeReceipts = new Map();
  const menuTap = restrictedReplyCategories(env) && events.length === 1 && richMenuNavigation(events[0]);
  const [legacyOutcome, menuRuntime] = await Promise.all([
    runLegacyShadow(request, env, ctx, legacyWorker, rawBody, events, intakeReceipts),
    menuTap ? requestKenjiRuntimeStatus(env) : null,
  ]);
  if (!Array.isArray(legacyOutcome?.saved) || legacyOutcome.saved.length !== events.length) {
    return json({ ok: false, error: "line_intake_unavailable" }, 503);
  }

  const runtime = menuRuntime ?? await requestKenjiRuntimeStatus(env);
  const controls = runtime.controls || {};
  const runtimeAllKill = runtime.ok !== true || controls.all_kenji_mutations === true;
  const runtimeLineKill = runtimeAllKill || controls.line_oa_auto_reply === true;
  const autoReplyEnabled = enabled(env.LINE_AUTO_REPLY_ENABLED) && enabled(env.LINE_KENJI_AI_ENABLED) && !runtimeLineKill;
  const supportReplyEnabled = enabled(env.LINE_KENJI_AI_ENABLED) &&
    enabled(env.LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED) &&
    enabled(env.KENJI_LINE_CONTINUITY_ENABLED) && !runtimeLineKill;
  const firstContactEnabled = !autoReplyEnabled && enabled(env.LINE_FIRST_CONTACT_ENABLED) && enabled(env.LINE_KENJI_AI_ENABLED) && !runtimeLineKill;
  const continuityEnabled = enabled(env.KENJI_LINE_CONTINUITY_ENABLED);
  const saved = [];

  for (const [index, event] of events.entries()) {
    const entryTopic = entryTopicCommand(event ?? {});
    const commandKind = entryTopic === "my_status" ? entryTopic : undefined;
    const rawCardAction = event?.type === "message" && event?.message?.type === "text" &&
      resolveLineCardCampaignTrigger(event.message.text);
    const intakeReceipt = legacyOutcome.saved[index];
    if (menuTap && (intakeReceipt?.deduped || intakeReceipt?.record_skipped || intakeReceipt?.replied)) {
      saved.push({ok:true, type:event.type, replied:false, reply_source:"menu_intake_blocked"});
      continue;
    }
    if (rawCardAction || intakeReceipt?.campaign_event === true) {
      saved.push({ ok: true, type: text(event?.type), campaign_handled: true, replied: intakeReceipt?.replied === true });
      continue;
    }
    if (isRetiredCheckptsCommand(event)) {
      saved.push({ ok: true, type: event.type, replied: false, reply_source: "retired_command" });
      continue;
    }
    const perTurn = perCasesEnabled(env) && !runtimeLineKill
      ? (events.length === 1 && registeredPerTurn !== undefined ? registeredPerTurn : await beginKenjiPerTurn(env, event))
      : null;
    if (perTurn && (perTurn.ok !== true || perTurn.accepted !== true || perTurn.taken === true)) {
      if (commandKind === "my_status") {
        const evidence = logMyStatusDelivery({ event, decision: {
          guard_reason: perTurn.taken === true ? "category_owner_takeover" : "per_case_guard",
        } }).catch(() => {});
        if (typeof ctx?.waitUntil === "function") ctx.waitUntil(evidence);
        else await evidence;
      }
      saved.push({ ok: true, type: event.type, replied: false, reply_source: "per_case_guard" });
      continue;
    }
    const urgentCase = perTurn && kenjiPerVoiceCaseDecision(event);
    const imageContinuity = supportReplyEnabled && event.message?.type === "image" && isKenjiPerVoiceEvent(event)
      ? await resolveKenjiLineContinuity({ env, event, currentIntent: "model_application" }).catch(() => null) : null;
    const generalImage = imageContinuity?.available === true &&
      !isApplyProfileImage(event, imageContinuity) &&
      !await hasRecentDirectPaymentContext(env, event).catch(() => true);
    const perVoiceCase = urgentCase || (generalImage && kenjiPerVoiceCaseDecision(event, { generalImage }));
    if (perVoiceCase) {
      if (perVoiceCase.handoff_required) {
        const alert = queueKenjiPerCase(env, event, perTurn, perVoiceCase)
          .catch(() => console.warn("kenji_per_case_unavailable"));
        if (typeof ctx?.waitUntil === "function") ctx.waitUntil(alert);
        else await alert;
      }
      const continuity = imageContinuity || await resolveKenjiLineContinuity({
        env, event, currentIntent: "human_handoff",
      }).catch(() => ({}));
      const [owner, freshRuntime] = await Promise.all([
        getLineOwnerTakeoverState(env, event.source.userId, continuity, {
          signal: AbortSignal.timeout(1500),
        }).catch(() => ({ ok: false })),
        requestKenjiRuntimeStatus(env),
      ]);
      const replyToken = replyTokenOf(event);
      const mayReply = freshRuntime.ok === true && freshRuntime.controls?.all_kenji_mutations !== true &&
        freshRuntime.controls?.line_oa_auto_reply !== true && owner.ok === true && owner.active !== true &&
        await kenjiPerMayReply(env, perTurn, event);
      const result = mayReply
        ? await sendReply(withCategoryReplyGrant(env, replyToken, perVoiceCase), replyToken, perVoiceCase.text) : null;
      const delivered = result?.ok === true;
      const telemetry = writeKenjiAiMessageEvent({
        env, event, decision: perVoiceCase, delivered, attempted: mayReply, deliveryStatus: result?.status, intakeReceipts,
      }).catch(() => null);
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(telemetry);
      else await telemetry;
      if (delivered) await recordDeliveredKenjiLineReply({ env, event, replyText: perVoiceCase.text }).catch(() => null);
      saved.push({ ok: true, type: event.type, replied: delivered, reply_source: perVoiceCase.reply_source });
      continue;
    }
    if (restrictedReplyCategories(env)) {
      const evidence = replyEvidence(env,event,{
        table:aiEventsTable(env), eventId:kenjiTelemetryEventId(event), intakeReceipts,
        replied:intakeReceipt?.replied === true, single:events.length === 1,
        perReady:()=>kenjiPerMayReply(env,perTurn,event),
      });
      const turn = await runApprovedCategoryTurn(env,event,runtime,{
        canReviewJobs:subject=>canReviewJobs(env,subject),
        evidence,
        continuity:()=>resolveKenjiLineContinuity({env,event,currentIntent:'approved_qa'}),
        runtime:()=>requestKenjiRuntimeStatus(env),
        owner:continuity=>getLineOwnerTakeoverState(env,event.source.userId,continuity),
        claimPublicModel: async () => {
          const currentIntake = await intakeReceipts.get(kenjiIntakeEventKey(event));
          if (!currentIntake?.id || currentIntake.deduped !== false || intakeReceipt?.replied === true)
            return {eligible:false};
          return claimKenjiModelEvent(env,event,{currentIntake});
        },
        send:async (...args) => await kenjiPerMayReply(env, perTurn, event) ? sendReply(...args) : { ok: false, suppressed: true },
      });
      if (perTurn) {
        const alert = queueKenjiPerCase(env, event, perTurn, turn.decision)
          .catch(() => console.warn("kenji_per_case_unavailable"));
        if (typeof ctx?.waitUntil === "function") ctx.waitUntil(alert);
        else await alert;
      }
      const telemetry = writeKenjiAiMessageEvent({env,event,...turn,commandKind,intakeReceipts}).catch(()=>null);
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(telemetry);
      else await telemetry;
      if (turn.delivered) await recordDeliveredKenjiLineReply({env,event,replyText:turn.decision.text}).catch(()=>null);
      if (turn.delivered && turn.decision.rich_menu_state) {
        const continuity = await resolveKenjiLineContinuity({env,event,currentIntent:'approved_qa'});
        await writeKenjiLineMatrixTurn({env,continuity,decision:turn.decision,delivered:true,attempted:turn.attempted}).catch(() => console.warn('interest_state_write_failed'));
      }
      saved.push({ok:true,type:event?.type,replied:turn.delivered,reply_source:turn.decision.reply_source});
      continue;
    }
    const directUser = isDirectUserEvent(event);
    // Per-event scope: never turn on the shared env or the entire webhook batch.
    const ownerContextTest = await ownerContextTestAllowed(env, event, runtime);
    const eventAutoReplyEnabled = autoReplyEnabled || ownerContextTest;
    const eventMode = text(event?.mode).toLowerCase() || "unknown";
    const redelivered = event?.deliveryContext?.isRedelivery === true;
    const replyToken = replyTokenOf(event);
    const support = isRichMenuSupport(event);
    const navigation = richMenuNavigation(event);
    const supportButtonTap = navigation?.button === 5 && ["guest", "public"].includes(navigation.menu);
    const myStatus = entryTopic === "my_status";
    const checkptsShortcut = isCheckptsShortcut(event);
    const emsAlbumQuestion = isProtectedAlbumQuestion(event);
    // General replies stay paused. Rich Menu postbacks use fixed menu replies;
    // only Guest/Public SUPPORT taps may enter the bounded Per AI lane.
    let menuCommandEnabled = Boolean(navigation && (autoReplyEnabled || supportReplyEnabled) && directUser &&
      eventMode !== "standby" && !redelivered && replyToken);
    const rawText = event?.message?.text || event?.postback?.displayText || event?.postback?.data || "";
    // Keep the existing knowledge route when the interactive form is disabled.
    const intakeCommand = lineIntakeCommand(event, supportReplyEnabled);
    const positiveClause = kenjiPositiveClause(rawText);
    const routingText = positiveClause ?? rawText;
    const currentIntent = myStatus ? "membership_status" : emsAlbumQuestion ? "model_browse" : intakeCommand ? ({ package: "membership_package", regis: "private_membership_signup", apply: "model_application" }[intakeCommand])
      : checkptsShortcut ? "points_status" : navigation ? "rich_menu_navigation" : support ? "support" : refineKenjiSalesIntent(routingText, inferLineIntent(routingText, event));
    const continuity = continuityEnabled && directUser && ((!support && !navigation) || menuCommandEnabled)
      ? await resolveKenjiLineContinuity({ env, event, currentIntent })
      : {
          decision: "new_topic",
          effective_intent: currentIntent,
          current_intent: currentIntent,
          topic: "",
          conversation_stage: "new_topic",
          storage_status: "disabled",
          available: false,
        };
    const topicChange = isKenjiExplicitTopicChange(rawText);
    const replyContinuity = topicChange
      ? { ...continuity, decision: "new_topic", effective_intent: currentIntent, matrix: {} }
      : continuity;
    const effectiveIntent = text(replyContinuity.effective_intent || currentIntent);
    const supportConversation = supportReplyEnabled &&
      continuity.matrix?.payload_json?.rich_menu_v1?.entry === "per_support_button" &&
      continuity.matrix?.payload_json?.rich_menu_v1?.topic === "support";
    const intakeTopic = !myStatus && !emsAlbumQuestion && !checkptsShortcut && !navigation && !support
      ? lineIntakeTopic(event, replyContinuity, Date.now(), supportReplyEnabled) : "";
    const intakeRequested = Boolean(intakeTopic);
    const intakeAge = Date.now() - Number(event.timestamp);
    let intakeEnabled = Boolean(intakeRequested && supportReplyEnabled && continuity.available === true && directUser &&
      /^U[a-f0-9]{32}$/i.test(text(event.source?.userId)) && eventMode !== "standby" && !redelivered && replyToken &&
      Number.isFinite(intakeAge) && intakeAge >= -60000 && intakeAge <= 300000);
    const eligibleText = directUser && event.type === "message" && event.message?.type === "text" &&
      /^U[a-f0-9]{32}$/i.test(text(event.source?.userId)) && eventMode !== "standby" && !redelivered && replyToken &&
      Number.isFinite(intakeAge) && intakeAge >= -60000 && intakeAge <= 300000;
    const contextualDecision = eligibleText && supportReplyEnabled && (autoReplyEnabled || supportConversation) &&
      !emsAlbumQuestion && !intakeRequested && !myStatus && !checkptsShortcut && !navigation && !support && !entryTopic
      ? resolveKenjiContextFollowup(rawText, currentIntent, replyContinuity) : null;
    const menuConversation = !contextualDecision && !topicChange && !myStatus && !emsAlbumQuestion && !intakeRequested && !checkptsShortcut && !navigation && !support && (eventAutoReplyEnabled || supportConversation) &&
      enabled(env.LINE_KENJI_AI_ENABLED) && enabled(env.LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED) &&
      directUser && eventMode !== "standby" && !redelivered && replyToken
      ? resolveRichMenuConversation(event, continuity) : null;
    // An exact, one-shot MY MMD shortcut remains usable after the SUPPORT
    // conversation expires. It can report only a canonically verified balance.
    // Owner-approved exact commands are independent of general conversation
    // and rights-sentence switches. Shared stop, identity and takeover gates stay.
    let checkptsShortcutEnabled = Boolean(checkptsShortcut && enabled(env.LINE_KENJI_AI_ENABLED) &&
      continuityEnabled && !runtimeLineKill && directUser &&
      eventMode !== "standby" && !redelivered && replyToken);
    // Exact Points aliases always use the same shortcut, even during SUPPORT.
    // Other rights sentences retain their existing bounded command behavior.
    const rightsOutcome = myStatus || emsAlbumQuestion || checkptsShortcut || contextualDecision || (supportConversation && menuConversation)
      ? null : await handleLineRightsCheck({ env, event, runtime });
    if (rightsOutcome) {
      if (perTurn) {
        const alert = queueKenjiPerCase(env, event, perTurn, { handoff_required: rightsOutcome.review_required === true })
          .catch(() => console.warn("kenji_per_case_unavailable"));
        if (typeof ctx?.waitUntil === "function") ctx.waitUntil(alert);
        else await alert;
      }
      saved.push(rightsOutcome);
      continue;
    }
    // Check canonical takeover for menu taps, bounded follow-ups, and checkpts.
    let menuOwnerClear = false;
    if (menuCommandEnabled || menuConversation || checkptsShortcutEnabled || intakeEnabled) {
      const owner = await getLineOwnerTakeoverState(env, event.source.userId, continuity, { signal: AbortSignal.timeout(1500) })
        .catch(() => ({ ok: false }));
      menuOwnerClear = owner.ok === true && owner.active !== true;
      menuCommandEnabled = menuCommandEnabled && menuOwnerClear;
      checkptsShortcutEnabled = checkptsShortcutEnabled && menuOwnerClear;
      intakeEnabled = intakeEnabled && menuOwnerClear;
    }
    const intakeCatalog = intakeEnabled && intakeTopic !== "apply" ? await readLineIntakeCatalog(env, event) : null;
    const intakeDecision = intakeEnabled ? resolveLineIntakeReply(event, continuity, intakeCatalog) : null;
    if (intakeEnabled) {
      const fresh = await resolveKenjiLineContinuity({ env, event, currentIntent }).catch(() => ({ available: false }));
      const [currentRuntime, owner] = await Promise.all([
        requestKenjiRuntimeStatus(env),
        getLineOwnerTakeoverState(env, event.source.userId, fresh, { signal: AbortSignal.timeout(1500) }).catch(() => ({ ok: false })),
      ]);
      intakeEnabled = Boolean(intakeDecision && fresh.available === true && currentRuntime.ok === true &&
        currentRuntime.controls?.all_kenji_mutations !== true && currentRuntime.controls?.line_oa_auto_reply !== true &&
        owner.ok === true && owner.active !== true && (intakeCommand || lineIntakeTopic(event, fresh) === intakeTopic));
    }
    const menuConversationEnabled = Boolean(menuConversation && menuOwnerClear);
    const pointsConversationEnabled = Boolean(menuConversationEnabled && menuConversation.intent === "points_status");
    const pointsReplyEnabled = pointsConversationEnabled || checkptsShortcutEnabled;
    let pointsTruth = pointsReplyEnabled
      ? checkptsShortcut
        ? await resolveKenjiCheckptsTruth({ env, event,
            useSnapshot: enabled(env.LINE_MEMBER_REPLY_SNAPSHOT_ENABLED) })
        : enabled(env.LINE_MEMBER_REPLY_SNAPSHOT_ENABLED)
          ? await resolveKenjiLineSnapshotTruth({ env, event })
          : await resolveKenjiLineLiveTruth({ env, event, intent: "points_status" })
      : null;
    const needsMemberName = pointsTruth?.ok === true && !text(pointsTruth.display_name);
    if (pointsReplyEnabled && pointsTruth?.ok !== true) {
      const membershipTruth = await resolveKenjiLineLiveTruth({ env, event, intent: "membership_status" });
      if (membershipTruth.ok === true) pointsTruth = {
        ...membershipTruth,
        points: { status: "unavailable", active_points: null },
      };
    }
    // Snapshots do not carry a member name. Read it from the same signed
    // identity's canonical membership lane; never use a LINE profile or typed name.
    if (checkptsShortcutEnabled && needsMemberName && pointsTruth.identity_status === "resolved") {
      const nameTruth = await resolveKenjiLineLiveTruth({ env, event, intent: "membership_status" });
      if (nameTruth.ok === true && nameTruth.identity_status === "resolved") {
        pointsTruth = { ...pointsTruth, display_name: nameTruth.display_name };
      }
    }
    const pointsDecision = pointsReplyEnabled ? resolveCheckptsShortcut(pointsTruth, Date.now(), !checkptsShortcut && !pointsConversationEnabled) : null;
    if (checkptsShortcutEnabled) {
      // Recheck at the delivery boundary, not in the duplicate legacy intake.
      // Per may take over (including Matrix-only takeover) during a slow read.
      const fresh = await resolveKenjiLineContinuity({ env, event, currentIntent: "points_status" })
        .catch(() => ({ available: false }));
      const [currentRuntime, owner] = await Promise.all([
        requestKenjiRuntimeStatus(env),
        getLineOwnerTakeoverState(env, event.source.userId, fresh, { signal: AbortSignal.timeout(1500) })
          .catch(() => ({ ok: false })),
      ]);
      checkptsShortcutEnabled = fresh.available === true && currentRuntime.ok === true &&
        currentRuntime.controls?.all_kenji_mutations !== true && currentRuntime.controls?.line_oa_auto_reply !== true &&
        owner.ok === true && owner.active !== true;
    }
    const liveTruth = !myStatus && !contextualDecision && !emsAlbumQuestion && !intakeRequested && !support && !navigation && !menuConversation && !checkptsShortcut && directUser && eventAutoReplyEnabled && eventMode !== "standby" && !redelivered && replyToken
      ? await resolveKenjiLineLiveTruth({ env, event, intent: effectiveIntent })
      : { ok: false, status: "not_attempted", authority: "my_mmd_entitlement_resolver_v1" };
    const liveAvailability = !myStatus && !contextualDecision && !intakeRequested && !support && !navigation && !menuConversation && !checkptsShortcut && directUser && eventAutoReplyEnabled && eventMode !== "standby" && !redelivered && replyToken &&
      effectiveIntent === "availability_request"
      ? await resolveKenjiLineAvailability({ env, continuity })
      : { ok: false, status: "not_attempted", authority: "sigil_availability_snapshot_v1" };

    const menuState = menuCommandEnabled ? richMenuConversationStart(navigation) : null;
    const statusInChat = (eligibleText && supportReplyEnabled &&
        (myStatus || (autoReplyEnabled && !intakeRequested && !emsAlbumQuestion &&
          !contextualDecision && (!menuConversation || menuConversation.intent === "membership_status") &&
          effectiveIntent === "membership_status" &&
          !/(?:สลิป|ชำระ|โอนเงิน|จ่าย|คืนเงิน|มัดจำ|refund|payment|paid|deposit)/i.test(rawText)))) ||
      (menuConversationEnabled && menuConversation.intent === "membership_status");
    const publicDiscovery = eligibleText && autoReplyEnabled && supportReplyEnabled &&
      (entryTopic === "models" ||
        (continuity.identity_status === "unlinked" && continuity.available === true &&
          continuity.matrix?.relationship_context === "new_contact" &&
          /^(?:อยากดู(?:น้อง|นายแบบ)|ดูนายแบบ)[\s?!]*(?:ครับ|ค่ะ|คะ)?$/i.test(text(rawText))));
    const statusTruth = statusInChat ? await resolveKenjiLineLiveTruth({ env, event, intent: myStatus ? "my_status" : "membership_status" }) : null;
    const statusDecision = statusTruth ? resolveMembershipStatusReply(statusTruth, { inChatOnly: true, includeSummary: myStatus }) : null;
    const scopedDecision = statusDecision || contextualDecision || (publicDiscovery ? {
      ...entryTopicReply("models"), intent: "model_browse", reply_source: "public_model_discovery",
    } : null);
    const baseDecision = scopedDecision
      ? withDecisionMetadata({}, { ...scopedDecision, ...(menuConversation?.rich_menu_state ? { rich_menu_state: menuConversation.rich_menu_state } : {}) })
      : myStatus || (positiveClause !== null && !menuConversation)
      ? withDecisionMetadata({}, { text: "", reply_source: "silent", guard_blocked: true,
          handoff_required: positiveClause !== null, guard_reason: "command_not_eligible" })
      : intakeRequested
      ? withDecisionMetadata({}, intakeEnabled ? intakeDecision : { text: "", reply_source: "silent", guard_blocked: true, guard_reason: "intake_not_eligible" })
      : menuCommandEnabled
      ? withDecisionMetadata({}, { ...await resolveRichMenuNavigation(event, {
          getContext: () => resolveKenjiLiveMemberContext(env, event.source.userId, "support"),
        }), ...(continuity.matrix?.handoff_required !== true && enabled(env.LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED)
          ? { rich_menu_state: supportButtonTap && menuState ? { ...menuState, entry: "per_support_button" } : menuState } : {}) })
      : pointsConversationEnabled
        ? withDecisionMetadata({}, { ...menuConversation, ...pointsDecision, reply_source: "rich_menu_conversation_v1" })
      : menuConversation
        ? withDecisionMetadata({}, menuConversationEnabled ? menuConversation : { text: "", reply_source: "silent", guard_blocked: true, guard_reason: "owner_takeover" })
      : checkptsShortcutEnabled
        ? withDecisionMetadata({}, pointsDecision)
      : !checkptsShortcut && !navigation && eventAutoReplyEnabled && directUser && eventMode !== "standby" && !redelivered && replyToken
      ? support ? withDecisionMetadata({}, await resolveRichMenuSupport(event, env)) : await resolveKenjiSeedDecision(event, env, {
          modelAccessAllowed: !ownerContextTest && controls.model_keyword_auto_reply !== true,
          currentIntent,
          continuity: replyContinuity,
          liveTruth,
          liveAvailability,
        })
      : !checkptsShortcut && !navigation && firstContactEnabled && directUser && eventMode !== "standby" && !redelivered && replyToken
        ? withDecisionMetadata({}, await decideKenjiFirstContactMembership(event, currentIntent, continuity, env))
      : withDecisionMetadata({}, {
        ...continuityMetadata({ continuity }, currentIntent),
        intent: effectiveIntent,
        reply_source: "silent",
        guard_blocked: true,
        guard_reason: redelivered ? "line_redelivery" : runtimeLineKill ? "runtime_line_kill" : "reply_not_eligible",
      });

    // Broad Seed cards intentionally cover only reviewed intents. For a direct
    // customer message with no safe Seed answer, retain First Contact so its
    // advertised intake (for example “แนะนำหน่อย”) cannot disappear.
    const firstContactFallback = !scopedDecision && !myStatus && !intakeRequested && autoReplyEnabled && enabled(env.LINE_FIRST_CONTACT_ENABLED) && directUser && !support && !navigation && !menuConversation &&
      eventMode !== "standby" && !redelivered && replyToken && !text(baseDecision.text) &&
      baseDecision.handoff_required !== true && baseDecision.guard_blocked !== true
      ? withDecisionMetadata({}, await decideKenjiFirstContactMembership(event, currentIntent, continuity, env))
      : baseDecision;
    const decision = firstContactEnabled && !autoReplyEnabled
      ? firstContactFallback
      : scopedDecision || myStatus || emsAlbumQuestion || intakeRequested || navigation || support || menuConversation || checkptsShortcut || firstContactFallback.reply_pack_version ? firstContactFallback : applyKenjiNextAction(firstContactFallback, {
      intent: text(firstContactFallback.intent || effectiveIntent),
      continuity,
    });
    // OA Manager sends the add-friend greeting. A follow event must not get a
    // second Worker greeting, even if the broader reply flag is enabled later.
    let replyOwnerClear = true;
    if ((scopedDecision || emsAlbumQuestion) && directUser && decision.text) {
      const fresh = await resolveKenjiLineContinuity({ env, event, currentIntent }).catch(() => ({ available: false }));
      const [currentRuntime, owner] = await Promise.all([
        requestKenjiRuntimeStatus(env),
        getLineOwnerTakeoverState(env, event.source.userId, fresh, { signal: AbortSignal.timeout(1500) }).catch(() => ({ ok: false })),
      ]);
      replyOwnerClear = fresh.available === true && currentRuntime.ok === true &&
        currentRuntime.controls?.all_kenji_mutations !== true && currentRuntime.controls?.line_oa_auto_reply !== true &&
        owner.ok === true && owner.active !== true;
    }
    if (perTurn) {
      const unanswered = !decision.text &&
        /(?:[?？]|ได้ไหม|ได้มั้ย|หรือเปล่า|ยังไง|เท่าไหร่|เท่าไร|เมื่อไหร่|ที่ไหน)[\s?？!]*(?:ครับ|ค่ะ|คะ)?$/i.test(text(rawText));
      const alert = queueKenjiPerCase(env, event, perTurn, {
        ...decision, handoff_required: decision.handoff_required === true || unanswered,
      }, statusTruth || liveTruth).catch(() => console.warn("kenji_per_case_unavailable"));
      if (typeof ctx?.waitUntil === "function") ctx.waitUntil(alert);
      else await alert;
    }
    const delayReply = perTurn && shouldDelayKenjiPerReply(decision);
    const shouldReply = Boolean(!delayReply && replyOwnerClear && directUser &&
      (scopedDecision || intakeEnabled || eventAutoReplyEnabled || firstContactEnabled || menuCommandEnabled || menuConversationEnabled || checkptsShortcutEnabled) &&
      event.type !== "follow" && eventMode !== "standby" && !redelivered && replyToken && decision.text &&
      await kenjiPerMayReply(env, perTurn, event));
    const replyResult = shouldReply ? await sendReply(env, replyToken, decision.text, decision.reply_button) : null;
    const delivered = replyResult?.ok === true;

    const postTurnWork = (async () => {
      const telemetry = await writeKenjiAiMessageEvent({
        env,
        event,
        decision,
        delivered,
        attempted: shouldReply,
        deliveryStatus: replyResult?.status ?? null,
        commandKind,
        intakeReceipts,
      }).catch(() => ({ skipped: true, reason: "telemetry_runtime_error" }));
      // The transcript records a reply only after LINE confirms delivery. It
      // never treats generated/suggested copy as customer-visible history.
      const outboundTurn = delivered
        ? await recordDeliveredKenjiLineReply({ env, event, replyText: decision.text }).catch(() => ({ skipped: true, reason: "outbound_turn_runtime_error" }))
        : { skipped: true, reason: "reply_not_delivered" };
      const matrix = continuityEnabled && directUser &&
        ((!intakeRequested && !support && !navigation && !menuConversation && !checkptsShortcut) || (delivered && decision.rich_menu_state) ||
          (intakeEnabled && decision.profile_image_received)) && eventMode !== "standby" && !redelivered
        ? await writeKenjiLineMatrixTurn({
            env,
            continuity,
            decision,
            delivered,
            attempted: shouldReply,
            lastEventId: text(telemetry?.event_id),
          }).catch(() => ({ skipped: true, reason: "matrix_runtime_error" }))
        : { skipped: true, reason: continuityEnabled ? "event_not_eligible" : "continuity_disabled" };
      return { telemetry, outboundTurn, matrix };
    })();
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(postTurnWork);
    else await postTurnWork;

    console.log(JSON.stringify({
      line_webhook: "kenji_seed_runtime",
      event_type: text(event?.type) || "unknown",
      source_type: text(event?.source?.type) || "unknown",
      direct_user: directUser,
      inferred_intent: currentIntent,
      intent: text(decision.intent),
      continuity_decision: text(continuity.decision),
      continuity_topic: text(continuity.topic),
      reply_source: text(decision.reply_source),
      reply_pack_version: text(decision.reply_pack_version),
      selected_knowledge_ids: decision.selected_knowledge_ids,
      handoff_required: decision.handoff_required === true,
      cta_type: text(decision.cta_type),
      cta_appended: decision.cta_appended === true,
      canonical_level: text(decision.canonical_level),
      response_level: text(decision.response_level),
      membership_reason: text(decision.membership_reason),
      truth_authority: text(decision.truth_authority),
      truth_status: text(decision.truth_status),
      live_truth_used: decision.live_truth_used === true,
      reply_attempted: shouldReply,
      reply_sent: delivered,
      owner_context_test: ownerContextTest,
      runtime_control_ok: runtime.ok === true,
      runtime_line_kill: runtimeLineKill,
      first_contact_enabled: firstContactEnabled,
      continuity_enabled: continuityEnabled,
      continuity_storage_status: text(continuity.storage_status),
    }));

    saved.push({
      ok: true,
      type: text(event?.type),
      inferred_intent: currentIntent,
      intent: text(decision.intent),
      continuity_decision: text(continuity.decision),
      continuity_topic: text(continuity.topic),
      continuity_stage: text(continuity.conversation_stage),
      replied: delivered,
      reply_source: text(decision.reply_source),
      reply_pack_version: text(decision.reply_pack_version),
      selected_knowledge_ids: decision.selected_knowledge_ids,
      handoff_required: decision.handoff_required === true,
      cta_type: text(decision.cta_type),
      cta_route: text(decision.cta_route),
      cta_appended: decision.cta_appended === true,
      canonical_level: text(decision.canonical_level),
      response_level: text(decision.response_level),
      membership_reason: text(decision.membership_reason),
      truth_authority: text(decision.truth_authority),
      truth_status: text(decision.truth_status),
      live_truth_used: decision.live_truth_used === true,
      runtime_control_ok: runtime.ok === true,
      runtime_line_kill: runtimeLineKill,
      first_contact_enabled: firstContactEnabled,
      continuity_enabled: continuityEnabled,
      continuity_storage_status: text(continuity.storage_status),
      message_id: eventIdOf(event),
    });
  }

  return json({
    ok: true,
    worker: "member-dashboard-chat-worker",
    route: "line_webhook",
    runtime: "kenji_seed_pack_v1",
    continuity_runtime: continuityEnabled ? "kenji_line_continuity_v1" : "disabled",
    events: events.length,
    saved,
  });
}
