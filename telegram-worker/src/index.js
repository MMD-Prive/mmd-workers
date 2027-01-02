import { handleProtectedRoomJoin, queueProtectedRoomCheck } from "./protected-room-lifecycle.js";
import { json, safeJson, HttpError } from "../lib/http.js";
import { requireInternalToken } from "../lib/guard.js";
import { sendTelegramMessage, telegramNotify, telegramTopics } from "../lib/telegram.js";
import { escapeHtml } from "../lib/util.js";
import { buildKenjiMemberReply, classifyKenjiMemberIntent, INTENTS } from "../../shared/kenji-member-concierge-core.mjs";
import {
  HYPE_CONVERSATIONAL_UNDERSTANDING_VERSION,
  routeHypeConversationalUnderstandingV2,
} from "./hype-conversational-understanding-v2.js";
import { CONCIERGE_CAPABILITY_PACK_VERSION, detectSharedConciergeCapability } from "../../shared/concierge-capability-pack-v1.mjs";
import {
  RECOVERY_OUTCOME_TAXONOMY_VERSION,
  recoveryOutcomeCodesForDomain,
  recoveryOutcomeLabel,
} from "../../shared/recovery-outcome-taxonomy-v1.mjs";
import { detectHypeTransactionStart, extractHypeTransactionFields, transactionMissingQuestion, transactionModeLabel } from "./hype-transaction-assistant.js";
import { buildTelegramRouterHealth, HYPE_TELEGRAM_ROUTER_HEALTH_SCHEMA } from "./hype-telegram-router-health.js";
import { COMPCARD_PHOTO_PATH, COMPCARD_TEXT_PATH, COMPCARD_DESTINATIONS_PATH, handleCompcardPhoto, handleCompcardText, handleCompcardDestinations } from "./compcard-photo.js";
import { FIRST_CONTACT_LINE_URL, FIRST_CONTACT_PREVIEW_ISSUER, PREVIEW_GENDERS } from "../../shared/first-contact.mjs";
import { handleJobBoardTelegramStart } from "./job-board-telegram-contact.js";

const LOCK = "telegram-preview-hype-v20260621a-v1-alias";
const PREVIEW_START = "preview";
const PREVIEW_LEAD_ROUTING_START = "route";
const MEMBERSHIP_CHAT_INTENTS = new Set([
  INTENTS.MEMBERSHIP_PACKAGE,
  INTENTS.MEMBERSHIP_SIGNUP,
  INTENTS.MEMBERSHIP_DETAILS,
  INTENTS.PUBLIC_PACKAGE_UNAVAILABLE,
]);
const DEFAULT_BOT_USERNAME = "mmdprivebot";
const DEFAULT_PUBLIC_BASE_URL = "https://www.mmdbkk.com";
const DEFAULT_PREVIEW_CHANNEL_URL = "https://t.me/MMDPriveTH";
const TOPIC_SMOKE_CONFIRMATION = "SEND_REDACTED_TOPIC_SMOKE";
const HYPE_PREVIEW_INTRO_CONFIRMATION = "INTRODUCE_HYPE_PREVIEW_V1";
import { isPrivateCareBackAnnouncementVisible } from "../../shared/membership-promotion-policy.mjs";
import { MEMBER_PRESENCE_PATHS, handleMemberPresence } from "./member-presence.js";
import { observeStandardJoinRequest, observePremiumJoinRequest } from "./standard-join-observer.js";
const HYPE_PREMIUM_ROOM_SYNC_CONFIRMATION = "SYNC_HYPE_PREMIUM_ROOM_V1";
const TELEGRAM_CANONICAL_WEBHOOK_URL = "https://mmdbkk.com/telegram/webhook";
const TELEGRAM_WEBHOOK_LOCK_CONFIRMATION = "ENSURE_CANONICAL_TELEGRAM_WEBHOOK_V1";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = normalizePath(url.pathname);

    try {
      if (req.method === "GET" && (path === "/" || path === "/health" || path === "/ping")) {
        return json({
          ok: true,
          lock: LOCK,
          worker: "telegram",
          job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: Boolean(String(env.TELEGRAM_WEBHOOK_SECRET_TOKEN || "").trim()) && typeof env.TELEGRAM_BIND_AUTHORITY?.fetch === "function" },
          preview_channel_configured: Boolean(clean(env.TELEGRAM_PREVIEW_CHANNEL_ID)),
          preview_bot_username: botUsername(env),
          capability_pack: CONCIERGE_CAPABILITY_PACK_VERSION,
          conversational_understanding: HYPE_CONVERSATIONAL_UNDERSTANDING_VERSION,
          recovery_outcome_taxonomy: RECOVERY_OUTCOME_TAXONOMY_VERSION,
          telegram_router_health: HYPE_TELEGRAM_ROUTER_HEALTH_SCHEMA,
          routes: {
            webhook: ["/telegram/webhook", "/v1/webhook"],
            internal_send: ["/telegram/internal/send", "/v1/internal/send", "/v1/send"],
            payments_proof_document: ["/telegram/internal/payments/proof-document"],
            compcard_photo: [COMPCARD_PHOTO_PATH],
            compcard_text: [COMPCARD_TEXT_PATH],
            compcard_destinations: [COMPCARD_DESTINATIONS_PATH],
            complaint_notify: ["/telegram/internal/complaint", "/v1/internal/complaint"],
            preview_post: ["/telegram/preview/post", "/v1/preview/post"],
            topic_smoke: ["/telegram/internal/topics/smoke", "/v1/internal/topics/smoke"],
            webhook_lock: ["/telegram/internal/webhook/ensure-canonical"],
            webhook_status: ["/telegram/webhook/status"],
            router_health: ["/telegram/internal/router/health", "/v1/internal/router/health"],
            premium_room_sync: ["/telegram/internal/premium-room/sync", "/v1/internal/premium-room/sync"],
          },
          telegram_topics: telegramTopics(env).map(({ key, label, thread_id }) => ({ key, label, thread_id })),
        }, 200);
      }

      if (isTelegramWebhookPath(path) && req.method === "POST") {
        requireTelegramSecret(req, env);
        const update = await safeJson(req);
        if (!update) return json({ ok: false, error: "invalid_json" }, 400);
        const result = await handleTelegramWebhook(update, env);
        return json({ ok: true, received: true, ...result }, 200);
      }

      if (path === "/telegram/webhook/status" && req.method === "GET") {
        const result = await readCanonicalTelegramWebhookStatus(env);
        return json(result, result.ok ? 200 : 503);
      }

      if (isRouterHealthPath(path) && req.method === "GET") {
        requireInternalToken(req, env, {
          allowServiceSecrets: [
            "AUTH_SERVICE_BOOKING_TO_TELEGRAM",
            "AUTH_SERVICE_EVENTS_TO_TELEGRAM",
            "AUTH_SERVICE_STUDIO_TO_TELEGRAM",
            "AUTH_SERVICE_AUTH_TO_TELEGRAM",
            "AUTH_SERVICE_LINE_TO_TELEGRAM",
            "AUTH_SERVICE_PAYMENTS_TO_TELEGRAM",
            "AUTH_SERVICE_MMS_TO_TELEGRAM",
            "AUTH_SERVICE_SIGIL_TO_TELEGRAM",
            "AUTH_SERVICE_HIMAI_TO_TELEGRAM",
            "AUTH_SERVICE_PARTNERS_TO_TELEGRAM",
          ],
        });
        const result = await buildTelegramRouterHealth(env, { probe: url.searchParams.get("probe") === "1" });
        return json(result, result.status === "degraded" ? 503 : 200);
      }

      if (isWebhookLockPath(path) && req.method === "POST") {
        await requireWebhookLockToken(req, env);
        const body = (await safeJson(req)) || {};
        if (clean(body.confirm) !== TELEGRAM_WEBHOOK_LOCK_CONFIRMATION) {
          return json({
            ok: false,
            error: "telegram_webhook_lock_confirmation_required",
            required_confirmation: TELEGRAM_WEBHOOK_LOCK_CONFIRMATION,
          }, 400);
        }
        const result = await ensureCanonicalTelegramWebhook(env);
        return json(result, result.ok ? 200 : 503);
      }

      if (isInternalSendPath(path) && req.method === "POST") {
        requireInternalToken(req, env, {
          allowServiceSecrets: path === "/telegram/internal/send"
            ? [
                "AUTH_SERVICE_ADMIN_TO_TELEGRAM",
                "AUTH_SERVICE_BOOKING_TO_TELEGRAM",
                "AUTH_SERVICE_EVENTS_TO_TELEGRAM",
                "AUTH_SERVICE_STUDIO_TO_TELEGRAM",
                "AUTH_SERVICE_AUTH_TO_TELEGRAM",
                "AUTH_SERVICE_LINE_TO_TELEGRAM",
                "AUTH_SERVICE_PAYMENTS_TO_TELEGRAM",
                "AUTH_SERVICE_MMS_TO_TELEGRAM",
                "AUTH_SERVICE_SIGIL_TO_TELEGRAM",
                "AUTH_SERVICE_HIMAI_TO_TELEGRAM",
                "AUTH_SERVICE_PARTNERS_TO_TELEGRAM",
              ]
            : [],
        });
        const body = await safeJson(req);
        if (!body) return json({ ok: false, error: "invalid_json" }, 400);
        if (body.kenji_per_case === true &&
            (!env.KENJI_PER_CASE_WORKER?.fetch || !isKenjiPerAlertDestination(body.chat_id, body.message_thread_id, env))) {
          return json({ ok: false, error: "kenji_per_case_unavailable" }, 503);
        }
        const tg = await telegramNotify(body, env);
        return json({ ok: true, telegram: tg }, 200);
      }

      if (path === COMPCARD_PHOTO_PATH && req.method === "POST") {
        return await handleCompcardPhoto(req, env);
      }

      if (path === COMPCARD_TEXT_PATH && req.method === "POST") {
        return await handleCompcardText(req, env);
      }

      if (path === COMPCARD_DESTINATIONS_PATH && req.method === "GET") {
        return await handleCompcardDestinations(req, env);
      }

      if (isPaymentsProofDocumentPath(path) && req.method === "PATCH") {
        requireInternalToken(req, env, {
          allowServiceSecrets: ["AUTH_SERVICE_PAYMENTS_TO_TELEGRAM"],
        });
        const result = await editPaymentsProofCaption(req, env);
        return json(result, result.ok ? 200 : 502);
      }

      if (isPaymentsProofDocumentPath(path) && req.method === "POST") {
        requireInternalToken(req, env, {
          allowServiceSecrets: ["AUTH_SERVICE_PAYMENTS_TO_TELEGRAM"],
        });
        const result = await sendPaymentsProofDocument(req, env);
        return json(result, result.ok ? 200 : 502);
      }

      if (isTopicSmokePath(path) && req.method === "POST") {
        requireInternalToken(req, env);
        const body = (await safeJson(req)) || {};
        if (body.confirm !== TOPIC_SMOKE_CONFIRMATION) {
          return json({
            ok: false,
            error: "topic_smoke_confirmation_required",
            required_confirmation: TOPIC_SMOKE_CONFIRMATION,
          }, 400);
        }
        const result = await smokeTelegramTopics(body, env);
        return json(result, result.ok ? 200 : 502);
      }

      if (isHypePreviewIntroPath(path) && req.method === "POST") {
        requireHypePreviewIntroToken(req, env);
        const body = (await safeJson(req)) || {};
        if (clean(body.confirm) !== HYPE_PREVIEW_INTRO_CONFIRMATION) {
          return json({
            ok: false,
            error: "hype_preview_intro_confirmation_required",
            required_confirmation: HYPE_PREVIEW_INTRO_CONFIRMATION,
          }, 400);
        }
        const result = await introduceHypePreview(env);
        return json(result, result.ok ? 200 : 502);
      }

      if (isHypePremiumRoomSyncPath(path) && req.method === "POST") {
        requireInternalToken(req, env);
        const body = (await safeJson(req)) || {};
        if (clean(body.confirm) !== HYPE_PREMIUM_ROOM_SYNC_CONFIRMATION) {
          return json({
            ok: false,
            error: "hype_premium_room_sync_confirmation_required",
            required_confirmation: HYPE_PREMIUM_ROOM_SYNC_CONFIRMATION,
          }, 400);
        }
        const result = await syncHypePremiumRoom(env, { force: body.force === true });
        return json(result, result.ok ? 200 : 502);
      }

      if (MEMBER_PRESENCE_PATHS.includes(path) && req.method === "POST") {
        requireInternalToken(req, env, { allowServiceSecrets: ["AUTH_SERVICE_STUDIO_TO_TELEGRAM"] });
        const body = await safeJson(req);
        if (!body) return json({ ok: false, error: "invalid_json" }, 400);
        return handleMemberPresence(body, env);
      }

      if (isComplaintInternalPath(path) && req.method === "POST") {
        // The care-intake credential works on this route only, so it cannot choose a chat.
        requireInternalToken(req, env, { allowServiceSecrets: ["AUTH_SERVICE_CARE_TO_TELEGRAM"] });
        const body = await safeJson(req);
        if (!body) return json({ ok: false, error: "invalid_json" }, 400);
        // Legacy messages include free text and go to the general recovery topic.
        if (body.alert !== "private_care_case_v1") requireInternalToken(req, env);
        const result = await postComplaintNotification(body, env);
        const status = result?.telegram?.ok === false ? 502 : 200;
        return json(result, status);
      }

      if (isPreviewPostPath(path) && req.method === "POST") {
        requireInternalToken(req, env);
        const body = (await safeJson(req)) || {};
        const result = await postPreviewChannelCta(body, env);
        const status = result?.telegram?.ok === false ? 502 : 200;
        return json(result, status);
      }

      return json({ ok: false, error: "not_found", path }, 404);
    } catch (err) {
      if (err instanceof HttpError) return json(err.body, err.status);
      return json({ ok: false, error: "server_error", detail: String(err?.message || err) }, 500);
    }
  },
};

async function requireWebhookLockToken(req, env) {
  const deployToken = clean(env.TELEGRAM_DEPLOY_CONTROL_TOKEN, 5000);
  const direct = req.headers.get("X-Deploy-Control-Token") || "";
  if (deployToken && direct && direct === deployToken) return;

  let internalError = null;
  try {
    requireInternalToken(req, env);
    return;
  } catch (error) {
    internalError = error;
  }

  const auth = clean(req.headers.get("Authorization"), 6000);
  const cloudflareToken = /^Bearer\s+(.+)$/i.exec(auth)?.[1] || "";
  if (cloudflareToken && await verifyTelegramWorkerDeployToken(cloudflareToken)) return;

  throw internalError;
}

async function verifyTelegramWorkerDeployToken(token) {
  const candidate = clean(token, 5000);
  if (!candidate) return false;
  const response = await fetch(
    "https://api.cloudflare.com/client/v4/accounts/b176eda1172b741fd2e58904cc9d77c5/workers/scripts/telegram-worker/settings",
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${candidate}`,
        Accept: "application/json",
      },
    },
  ).catch(() => null);
  return Boolean(response?.ok);
}

async function readCanonicalTelegramWebhookStatus(env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  const secretConfigured = Boolean(clean(env.TELEGRAM_WEBHOOK_SECRET_TOKEN));
  if (!botToken) {
    return {
      ok: false,
      error: "telegram_runtime_bot_token_missing",
      canonical_url: TELEGRAM_CANONICAL_WEBHOOK_URL,
      canonical: false,
      webhook_secret_configured: secretConfigured,
    };
  }
  const response = await fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok !== true) {
    return {
      ok: false,
      error: "telegram_get_webhook_info_failed",
      status: response.status,
      canonical_url: TELEGRAM_CANONICAL_WEBHOOK_URL,
      canonical: false,
      webhook_secret_configured: secretConfigured,
    };
  }
  const observedUrl = clean(payload.result?.url);
  return {
    ok: observedUrl === TELEGRAM_CANONICAL_WEBHOOK_URL && secretConfigured,
    canonical_url: TELEGRAM_CANONICAL_WEBHOOK_URL,
    observed_url: observedUrl || null,
    canonical: observedUrl === TELEGRAM_CANONICAL_WEBHOOK_URL,
    webhook_secret_configured: secretConfigured,
  };
}

async function ensureCanonicalTelegramWebhook(env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  const secret = clean(env.TELEGRAM_WEBHOOK_SECRET_TOKEN);
  if (!botToken || !secret) {
    return {
      ok: false,
      error: "telegram_runtime_webhook_credentials_missing",
      bot_token_configured: Boolean(botToken),
      webhook_secret_configured: Boolean(secret),
    };
  }

  const call = async (method, body) => {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "content-type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok !== true) {
      return { ok: false, status: response.status };
    }
    return { ok: true, status: response.status, result: payload.result };
  };

  const setResult = await call("setWebhook", {
    url: TELEGRAM_CANONICAL_WEBHOOK_URL,
    secret_token: secret,
    drop_pending_updates: false,
    allowed_updates: ["message", "edited_message", "callback_query", "chat_join_request"],
  });
  if (!setResult.ok) {
    return {
      ok: false,
      error: "telegram_set_webhook_failed",
      status: setResult.status || null,
    };
  }

  const infoResult = await call("getWebhookInfo");
  if (!infoResult.ok) {
    return {
      ok: false,
      error: "telegram_get_webhook_info_failed",
      status: infoResult.status || null,
    };
  }

  const observedUrl = clean(infoResult.result?.url);
  if (observedUrl !== TELEGRAM_CANONICAL_WEBHOOK_URL) {
    return {
      ok: false,
      error: "canonical_webhook_mismatch",
      canonical_url: TELEGRAM_CANONICAL_WEBHOOK_URL,
      observed_url: observedUrl || null,
    };
  }

  return {
    ok: true,
    canonical_url: TELEGRAM_CANONICAL_WEBHOOK_URL,
    observed_url: observedUrl,
    pending_update_count: Math.max(0, Number(infoResult.result?.pending_update_count) || 0),
    secret_token_enforced: true,
  };
}

async function editPaymentsProofCaption(req, env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  const body = await safeJson(req);
  const chatId = clean(body?.chat_id);
  const threadId = Number(body?.message_thread_id);
  const messageId = Number(body?.message_id);
  const caption = clean(body?.caption);
  const membershipThread = Number(env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP || 20);
  if (!botToken) return { ok: false, error: "telegram_bot_not_configured" };
  if (!chatId || chatId !== clean(env.TELEGRAM_CHAT_ID) || threadId !== membershipThread) {
    return { ok: false, error: "telegram_payment_destination_not_allowed" };
  }
  if (!Number.isSafeInteger(messageId) || messageId <= 0 || caption.length > 880 ||
      !caption.endsWith("เงินเข้าแล้ว ✅")) {
    return { ok: false, error: "invalid_payment_caption_edit" };
  }
  const response = await fetch(`https://api.telegram.org/bot${botToken}/editMessageCaption`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, caption }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await response.json().catch(() => null);
  const alreadyEdited = response.status === 400 && /message is not modified/i.test(clean(data?.description));
  return response.ok && data?.ok === true || alreadyEdited
    ? { ok: true }
    : { ok: false, error: "telegram_payment_caption_edit_failed" };
}

async function sendPaymentsProofDocument(req, env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  if (!botToken) return { ok: false, error: "telegram_bot_not_configured" };

  const form = await req.formData().catch(() => null);
  if (!form) return { ok: false, error: "invalid_multipart" };

  const chatId = clean(form.get("chat_id") || env.TELEGRAM_CHAT_ID);
  const threadId = Number(form.get("message_thread_id") || form.get("thread_id") || 0);
  const allowedThreads = new Set([
    Number(env.TG_THREAD_PAYMENTS_MEMBERSHIP || env.TG_THREAD_MEMBERSHIP || 20),
    Number(env.TG_THREAD_PAYMENTS_CONFIRM || env.TG_THREAD_PAYMENT || env.TG_THREAD_CONFIRM || 22),
    Number(env.TG_THREAD_MMD_SHOP_PAYMENTS || 161),
    Number(env.TG_THREAD_HIMAI_PAYMENTS || 158),
  ]);
  const file = form.get("document") || form.get("file");
  if (!chatId || chatId !== clean(env.TELEGRAM_CHAT_ID)) return { ok: false, error: "telegram_chat_not_allowed" };
  if (!Number.isInteger(threadId) || !allowedThreads.has(threadId)) return { ok: false, error: "telegram_payment_thread_not_allowed" };
  if (!file || typeof file.arrayBuffer !== "function") return { ok: false, error: "telegram_document_required" };

  const payload = new FormData();
  payload.append("chat_id", chatId);
  payload.append("message_thread_id", String(threadId));
  payload.append("parse_mode", clean(form.get("parse_mode")) || "HTML");
  payload.append("caption", clean(form.get("caption")).slice(0, 900));
  if (/^(?:1|true|yes)$/i.test(clean(form.get("disable_notification")))) payload.append("disable_notification", "true");
  payload.append("document", file, clean(file.name) || "payment-proof");

  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
    method: "POST",
    body: payload,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error_code: Number(data?.error_code || 0) || null,
      error: clean(data?.description || "telegram_send_document_failed").slice(0, 180),
    };
  }
  return {
    ok: true,
    status: response.status,
    message_id: Number(data?.result?.message_id || 0) || null,
    message_thread_id: Number(data?.result?.message_thread_id || threadId) || threadId,
  };
}

async function smokeTelegramTopics(body, env) {
  const chatId = clean(body.chat_id || env.TELEGRAM_CHAT_ID);
  if (!chatId) return { ok: false, error: "missing_telegram_chat_id", results: [] };

  const configured = telegramTopics(env);
  const requested = Array.isArray(body.topics)
    ? new Set(body.topics.map((value) => clean(value).toLowerCase()).filter(Boolean))
    : null;
  const selected = requested ? configured.filter((topic) => requested.has(topic.key)) : configured;
  if (!selected.length) return { ok: false, error: "no_matching_topics", results: [] };

  const runId = `tg-smoke-${Date.now().toString(36)}`;
  const results = [];
  for (const topic of selected) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      message_thread_id: topic.thread_id,
      text: [
        "🧪 <b>MMD TELEGRAM TOPIC CHECK</b>",
        `<b>Topic:</b> ${escapeHtml(topic.label)}`,
        `<b>Route:</b> <code>${escapeHtml(topic.key)}</code> → <code>${topic.thread_id}</code>`,
        `<b>Run:</b> <code>${runId}</code>`,
        "Synthetic / no customer data",
      ].join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      disable_notification: body.disable_notification !== false,
    }, env);
    results.push({
      key: topic.key,
      label: topic.label,
      thread_id: topic.thread_id,
      ok: telegram?.ok === true,
      status: telegram?.status || null,
      error: telegram?.error?.description || telegram?.reason || null,
      message_id: telegram?.result?.message_id || null,
    });
  }

  return {
    ok: results.every((item) => item.ok),
    run_id: runId,
    tested: results.length,
    passed: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    results,
  };
}

async function introduceHypePreview(env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  const configuredChatId = clean(env.TELEGRAM_PREVIEW_CHANNEL_ID || env.TELEGRAM_PREVIEW_GROUP_ID);
  const publicHandle = previewChannelHandle(env);
  const expectedUsername = botUsername(env).replace(/^@/, "").toLowerCase();
  if (!botToken) return { ok: false, error: "missing_telegram_bot_token" };
  if (!configuredChatId && !publicHandle) return { ok: false, error: "missing_telegram_preview_chat_id" };

  const me = await callTelegramApiForPreviewIntro("getMe", null, env);
  const actualUsername = clean(me?.result?.username).replace(/^@/, "").toLowerCase();
  const botId = Number(me?.result?.id);
  if (me?.ok !== true || !Number.isInteger(botId) || actualUsername !== expectedUsername) {
    return {
      ok: false,
      error: "hype_bot_identity_mismatch",
      expected_username: expectedUsername,
      actual_username: actualUsername || null,
    };
  }

  const candidates = [...new Set([configuredChatId, publicHandle].filter(Boolean))];
  let chat = null;
  let resolvedBy = "";
  const attempts = [];

  for (const candidate of candidates) {
    const result = await callTelegramApiForPreviewIntro("getChat", { chat_id: candidate }, env);
    const resultType = clean(result?.result?.type).toLowerCase();
    const resultId = clean(result?.result?.id);
    attempts.push({
      candidate,
      ok: result?.ok === true,
      chat_id: resultId || null,
      chat_type: resultType || null,
      description: sanitizePreviewIntroFailure(result).description,
    });
    if (result?.ok === true && resultId && ["group", "supergroup", "channel"].includes(resultType)) {
      chat = result;
      resolvedBy = candidate === publicHandle ? "public_handle" : "configured_id";
      break;
    }
  }

  const actualChatId = clean(chat?.result?.id);
  const chatType = clean(chat?.result?.type).toLowerCase();
  if (chat?.ok !== true || !actualChatId || !["group", "supergroup", "channel"].includes(chatType)) {
    return {
      ok: false,
      error: "hype_preview_intro_preflight_failed",
      stage: "getChat",
      configured_chat_id: configuredChatId || null,
      public_handle: publicHandle || null,
      attempts,
    };
  }

  const member = await callTelegramApiForPreviewIntro("getChatMember", { chat_id: actualChatId, user_id: botId }, env);
  const membership = clean(member?.result?.status).toLowerCase();
  const allowedMembership = chatType === "channel"
    ? ["creator", "administrator"]
    : ["creator", "administrator", "member"];
  if (member?.ok !== true || !allowedMembership.includes(membership)) {
    return {
      ok: false,
      error: "hype_preview_intro_preflight_failed",
      stage: "getChatMember",
      chat_id: actualChatId,
      chat_type: chatType,
      membership: membership || null,
      telegram: sanitizePreviewIntroFailure(member),
    };
  }

  const linkedGroupId = clean(chat?.result?.linked_chat_id);
  let linkedGroup = {
    id: linkedGroupId || null,
    ready: false,
    type: null,
    membership: null,
  };

  if (chatType === "channel" && linkedGroupId) {
    const linkedChat = await callTelegramApiForPreviewIntro("getChat", { chat_id: linkedGroupId }, env);
    const linkedType = clean(linkedChat?.result?.type).toLowerCase();
    linkedGroup.type = linkedType || null;

    if (linkedChat?.ok === true && clean(linkedChat?.result?.id) === linkedGroupId && ["group", "supergroup"].includes(linkedType)) {
      const linkedMember = await callTelegramApiForPreviewIntro("getChatMember", { chat_id: linkedGroupId, user_id: botId }, env);
      const linkedMembership = clean(linkedMember?.result?.status).toLowerCase();
      linkedGroup.membership = linkedMembership || null;
      linkedGroup.ready = linkedMember?.ok === true && ["creator", "administrator", "member"].includes(linkedMembership);
    }
  }

  const telegram = await sendTelegramMessage({
    chat_id: actualChatId,
    text: hypePreviewIntroText(),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypePreviewWelcomeButtons(env),
  }, env);

  if (telegram?.ok !== true || !telegram?.result?.message_id) {
    return {
      ok: false,
      error: "hype_preview_intro_send_failed",
      chat_id: actualChatId,
      chat_type: chatType,
      resolved_by: resolvedBy,
      linked_group: linkedGroup,
      telegram: sanitizePreviewIntroFailure(telegram),
    };
  }

  return {
    ok: true,
    mode: "hype_preview_intro_v1",
    bot_username: actualUsername,
    configured_chat_id: configuredChatId || null,
    public_handle: publicHandle || null,
    resolved_by: resolvedBy,
    chat_id: actualChatId,
    chat_type: chatType,
    linked_group_id: linkedGroup.id,
    linked_group_ready: linkedGroup.ready,
    linked_group_type: linkedGroup.type,
    linked_group_membership: linkedGroup.membership,
    message_id: Number(telegram.result.message_id),
  };
}

function previewChannelHandle(env) {
  const raw = clean(env.TELEGRAM_PREVIEW_CHANNEL_USERNAME);
  if (raw) return raw.startsWith("@") ? raw : `@${raw}`;
  try {
    const url = new URL(previewChannelUrl(env));
    const segment = clean(url.pathname).replace(/^\/+|\/+$/g, "");
    return segment ? `@${segment}` : "@MMDPriveTH";
  } catch {
    return "@MMDPriveTH";
  }
}

function hypePreviewIntroText() {
  return [
    "👋 <b>สวัสดีครับ ผม HYPE</b>",
    "ผู้ช่วย Telegram ของ <b>MMD Privé</b> ประจำห้อง Preview ครับ",
    "",
    "ผมช่วยพาไปสิ่งที่ตรงกับคุณได้ แต่ <b>ผมจะไม่ดึง Model ทุกคนมารวมกัน</b>",
    "การแนะนำ Model ใช้มุมมองที่คุณเลือกไว้ใน MMD เท่านั้น — สำหรับผู้หญิง หรือ LGBT+",
    "ถ้ายังไม่เลือก ระบบจะ hold ไว้ก่อนและให้คุณเลือกเองครับ",
    "",
    "ผมไม่เดาเพศหรือความสนใจจากชื่อ รูป LINE หรือ Telegram",
    "พิมพ์ <b>/commands</b> เพื่อดูสิ่งที่ผมช่วยได้ หรือเลือกมุมมองใน Hall ก่อนครับ",
    "",
    "<b>ใน Preview</b>",
    "<b>/careback</b> — ดู 6 YEARS CARE BACK · Phase 2",
    "<b>/points</b> — ไป MY MMD · Points",
    "<b>/coupons</b> — เปิด Coupon Wallet",
    "",
    "<b>เรื่องของบัญชีส่วนตัว</b>",
    "<b>/status</b> — สถานะสมาชิก / งาน / การชำระ",
    "<b>/next</b> — ตอนนี้ต้องทำอะไรต่อ",
    "<b>/booking</b> — progress งานและการจอง",
    "<b>/payment</b> — สถานะการชำระ / ยอดคงเหลือ / รอตรวจสลิป",
    "",
    "ข้อมูลส่วนตัวผมจะพาไปคุยใน private chat เท่านั้น และจะอ่านจากข้อมูล MMD ที่ยืนยันได้ ไม่เดาเองครับ 🔒",
  ].join("\n");
}

async function callTelegramApiForPreviewIntro(method, payload, env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, payload
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    : { method: "GET" });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    return { ok: false, status: response.status, error: data || null };
  }
  return { ok: true, result: data.result };
}

function sanitizePreviewIntroFailure(value) {
  return {
    ok: value?.ok === true,
    status: Number(value?.status) || null,
    description: clean(value?.error?.description || value?.reason || value?.error || "").slice(0, 180) || null,
  };
}

function requireHypePreviewIntroToken(req, env) {
  const expected = clean(env.HYPE_PREVIEW_INTRO_TOKEN);
  if (!expected) throw new HttpError(503, { ok: false, error: "hype_preview_intro_disabled" });
  const header = clean(req.headers.get("Authorization"));
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1] || clean(req.headers.get("X-HYPE-Preview-Intro-Token"));
  if (!token || !timingSafeEqual(token, expected)) {
    throw new HttpError(401, { ok: false, error: "unauthorized" });
  }
}

function isKenjiPerAlertDestination(chatId, threadId, env) {
  const chat = clean(env.TELEGRAM_CHAT_ID || env.TELEGRAM_OPS_CHAT_ID || env.HYPE_CHAT_ID);
  const thread = clean(env.TG_THREAD_ALERTS || env.TELEGRAM_ALERTS_THREAD_ID);
  return /^-\d+$/.test(chat) && /^\d+$/.test(thread) && clean(chatId) === chat && clean(threadId) === thread;
}

async function handleKenjiPerCaseCallback(callback, env) {
  const match = /^kpc\|([ad])\|([0-9a-f]{24})\|([0-9a-f]{32})$/.exec(clean(callback.data));
  let reply = "ใช้ปุ่มนี้จากห้องแจ้งเตือนของเปอร์เท่านั้นครับ";
  if (match && isKenjiPerAlertDestination(callback.message?.chat?.id, callback.message?.message_thread_id, env)) {
    const owner = await verifyHypeOwnerTelegram(callback.from?.id, env);
    if (owner.ok && env.KENJI_PER_CASE_WORKER?.fetch) {
      reply = "เคสนี้หมดอายุหรือยังบันทึกไม่ได้ครับ";
      try {
        const [, action, subject, token] = match;
        const response = await env.KENJI_PER_CASE_WORKER.fetch(new Request(
          "https://member-dashboard-chat-worker.local/__internal/kenji/per-case",
          { method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
            body: JSON.stringify({ action, subject, token }), signal: AbortSignal.timeout(4000) },
        ));
        const result = await response.json();
        if (response.ok && result?.ok === true) reply = result.state === "done" ? "ปิดเคสแล้วครับ" : "เปอร์รับเรื่องแล้วครับ";
      } catch {}
    }
  }
  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id: clean(callback.id), text: reply, show_alert: true,
  }, env).catch(() => null);
  return { handled: true, flow: "kenji_per_case" };
}

async function handleTelegramWebhook(update, env) {
  const callback = update.callback_query || null;
  if (callback && /^fcg\|/.test(clean(callback.data))) return handlePreviewGenderCallback(callback, env);
  if (callback && /^kpc\|/.test(clean(callback.data))) return handleKenjiPerCaseCallback(callback, env);
  if (callback && /^pjc\|/i.test(clean(callback.data))) {
    return handlePartnerJobConfirmCallback(callback, env);
  }
  if (callback && /^hrop\|/i.test(clean(callback.data))) {
    return handleHypeRecoveryOrderCallback(callback, env);
  }
  if (callback && /^(?:hrbp|hrmp)\|/i.test(clean(callback.data))) {
    return handleHypeRecoveryCandidateCallback(callback, env);
  }

  const joinRequest = update.chat_join_request || null;
  if (joinRequest) {
    const protectedJoin = await handleProtectedRoomJoin(joinRequest, env);
    if (protectedJoin) return protectedJoin;
    // Standard is an owner-review intake only. Do not approve, decline or message anyone.
    const standardId = clean(env.TELEGRAM_STANDARD_GROUP_ID);
    if (standardId && clean(joinRequest.chat?.id) === standardId) {
      return observeStandardJoinRequest(joinRequest, env);
    }
    // Premium already has a separate entitlement-gated join handler. Preserve its
    // existing approvals and owner alerts; only mirror its outcome to private review staging.
    const premiumResult = await handleHypePremiumJoinRequest(joinRequest, env);
    const premiumId = clean(env.TELEGRAM_PREMIUM_GROUP_ID || "-1001668261779");
    if (premiumId && clean(joinRequest.chat?.id) === premiumId) {
      const outcome = premiumResult.join_request_state === "approved"
        ? "approved_by_existing_handler"
        : premiumResult.code_status === "telegram_approve_failed"
          ? "approval_failed"
          : "pending_owner_review";
      let intake = null;
      try {
        intake = await observePremiumJoinRequest(joinRequest, env, { join_outcome: outcome });
      } catch {
        // Capture cannot override Telegram's existing Premium join decision.
      }
      return {
        ...premiumResult,
        owner_intake: {
          captured: intake?.captured === true,
          state: intake?.code_status || "capture_unavailable",
        },
      };
    }
    return premiumResult;
  }

  const message = update.message || update.edited_message || null;
  if (!message) return { handled: false, reason: "unsupported_update" };

  const chatId = clean(message.chat?.id);
  if (!chatId) return { handled: false, reason: "missing_chat_id" };

  const text = clean(message.text || message.caption || "");
  const chatType = clean(message.chat?.type).toLowerCase();
  if ((chatType === "group" || chatType === "supergroup") && isConfiguredPreviewDiscussion(message, env)) {
    return handlePreviewDiscussionFaq(update, message, chatId, env);
  }
  if (
    update.message
    && (chatType === "group" || chatType === "supergroup")
    && extractPreviewDiscussionQuestion(message, text, env)
  ) {
    return { handled: false, flow: "preview_discussion_ignored", reason: "discussion_group_not_configured" };
  }

  const joinCleanup = await cleanupConfiguredGroupJoinMessage(message, env);
  if (joinCleanup) return joinCleanup;

  const startArg = parseStartArg(text);
  if (update.message && chatType === "private" && message.from?.is_bot !== true
    && startArg.toLowerCase() === PREVIEW_LEAD_ROUTING_START) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: hypePreviewLeadRoutingText(true),
      disable_web_page_preview: true,
      reply_markup: hypePreviewGenderButtons(env),
    }, env);
    return { handled: true, flow: "hype_preview_lead_routing", telegram };
  }
  if (update.message && chatType === "private" && message.from?.is_bot !== true
    && /^\/start(?:@\w+)?$/i.test(text)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: hypePreviewLeadRoutingText(),
      disable_web_page_preview: true,
      reply_markup: hypePreviewLeadRoutingButtons(env),
    }, env);
    return { handled: true, flow: "hype_preview_lead_routing", telegram };
  }
  if (startArg.toLowerCase() === PREVIEW_START) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: previewVerificationRequiredText(),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: previewButtonMarkup(env),
    }, env);
    return {
      handled: true,
      flow: "preview_start",
      telegram,
      code_status: "verification_required",
    };
  }

  if (/^jbt_[A-Za-z0-9_-]{43}$/.test(startArg)) {
    return handleJobBoardTelegramStart({ update, message, chatId, startArg }, env, sendTelegramMessage);
  }
  if (/^bind_[A-Za-z0-9_-]{20,60}$/.test(startArg)) {
    return handleTelegramIdentityBindStart({ message, chatId, startArg }, env);
  }

  const handoffTransition = parseHypeOwnerHandoffTransition(text);
  if (handoffTransition) {
    return handleHypeOwnerHandoffTransition({
      message,
      chatId,
      telegramUserId: clean(message.from?.id),
      ...handoffTransition,
    }, env);
  }

  const hypeCommand = parseHypeOperatingCommand(text);
  if (hypeCommand) {
    return handleHypeOperatingCommand({
      message,
      chatId,
      command: hypeCommand,
      routing: { source: "explicit", confidence: 1, domain: hypeCommand },
    }, env);
  }

  const transactionStart = detectHypeTransactionStart(message);
  if (transactionStart) {
    return handleHypeTransactionIntake({
      message,
      chatId,
      mode: transactionStart.mode,
      fields: extractHypeTransactionFields(transactionStart.mode, message),
      source: transactionStart.source,
    }, env);
  }

  // Only the new public-information replies opt out of semantic domain routing.
  // Explicit commands, owner transitions and transaction starts above stay first.
  const membershipIntent = update.message && message.text
    && message.chat?.type === "private" && message.from?.is_bot === false
    && !text.startsWith("/")
    ? classifyKenjiMemberIntent(text).intent : null;
  const conversationalRoute = routeHypeConversationalUnderstandingV2(text);
  const membershipChatReply = MEMBERSHIP_CHAT_INTENTS.has(membershipIntent)
    && (!conversationalRoute.routed || conversationalRoute.command === "membership"
      || (membershipIntent === INTENTS.PUBLIC_PACKAGE_UNAVAILABLE && conversationalRoute.command === "payment"));
  if (conversationalRoute.ambiguous === true) {
    return handleHypeIntentClarification({ chatId, route: conversationalRoute }, env);
  }
  if (
    conversationalRoute.clarification_required === true
    && conversationalRoute.context_required !== true
  ) {
    return handleHypeIntentClarification({ chatId, route: conversationalRoute }, env);
  }
  if (conversationalRoute.routed === true && conversationalRoute.command && !membershipChatReply) {
    return handleHypeOperatingCommand({
      message,
      chatId,
      command: conversationalRoute.command,
      routing: {
        source: conversationalRoute.reason === "deterministic_domain_match"
          ? "natural_language"
          : "conversational_v2_semantic",
        confidence: conversationalRoute.confidence,
        domain: conversationalRoute.domain,
      },
    }, env);
  }

  const sharedCapability = detectSharedConciergeCapability(text);
  const sharedCommand = sharedCapabilityToHypeCommand(sharedCapability, text);
  if (sharedCommand && (!membershipChatReply || sharedCommand !== "membership")) {
    return handleHypeOperatingCommand({
      message,
      chatId,
      command: sharedCommand,
      routing: {
        source: "shared_capability_pack",
        confidence: 0.96,
        domain: sharedCapability,
      },
    }, env);
  }

  // Only look for an unfinished transaction draft after explicit/P4 routing
  // declines the message. This preserves minimal reads for normal status,
  // Points/Coupon routing and ambiguous protected-domain questions.
  const activeDraft = clean(message.chat?.type).toLowerCase() === "private"
    ? await readHypeActiveTransactionDraft(message, env)
    : null;
  if (activeDraft?.active === true && activeDraft.complete !== true) {
    const resumeFields = extractHypeTransactionFields(activeDraft.mode, message);
    if (Object.keys(resumeFields).length > 0) {
      return handleHypeTransactionIntake({
        message,
        chatId,
        mode: activeDraft.mode,
        fields: resumeFields,
        source: "resume",
      }, env);
    }
  }

  if (activeDraft?.active === true && activeDraft.complete !== true && text) {
    return renderHypeActiveDraftPrompt({ chatId, draft: activeDraft }, env);
  }

  if (conversationalRoute.context_required === true) {
    if (clean(message.chat?.type).toLowerCase() !== "private") {
      return handleHypeConversationalPrivateRequired({ chatId }, env);
    }

    const contextResult = await readHypeConversationContext(message, env);
    const contextualRoute = routeHypeConversationalUnderstandingV2(text, {
      context: contextResult.context,
    });
    if (contextualRoute.routed === true && contextualRoute.command) {
      return handleHypeOperatingCommand({
        message,
        chatId,
        command: contextualRoute.command,
        routing: {
          source: "conversational_v2_context",
          confidence: contextualRoute.confidence,
          domain: contextualRoute.domain,
        },
      }, env);
    }
    return handleHypeConversationContextClarification({
      chatId,
      contextResult,
      route: contextualRoute,
    }, env);
  }

  // Pending transaction drafts and contextual follow-ups above retain ownership.
  if (membershipChatReply) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: escapeHtml(buildKenjiMemberReply(text)),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "membership_chat", intent: membershipIntent, telegram };
  }

  if (
    conversationalRoute.social_intent
    && clean(message.chat?.type).toLowerCase() === "private"
  ) {
    return handleHypeSafeConversation({
      message,
      chatId,
      intent: conversationalRoute.social_intent,
    }, env);
  }

  if (text === "/start" || text.toLowerCase().startsWith("/start@")) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: previewWelcomeText(),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: previewButtonMarkup(env),
    }, env);
    return { handled: true, flow: "generic_start", telegram };
  }

  if (text && !text.startsWith("/") && clean(message.chat?.type).toLowerCase() === "private") {
    return handleHypeUnclassifiedConversation({ chatId }, env);
  }

  return { handled: false, reason: "no_matching_command" };
}

function isConfiguredPreviewDiscussion(message, env) {
  const configured = clean(env.TELEGRAM_PREVIEW_DISCUSSION_CHAT_ID || env.TELEGRAM_MMD_CHAT_GROUP_ID);
  const channelId = clean(env.TELEGRAM_PREVIEW_CHANNEL_ID);
  return clean(message?.chat?.type).toLowerCase() === "supergroup"
    && /^-100\d{6,15}$/.test(configured)
    && configured !== channelId
    && clean(message?.chat?.id) === configured;
}

async function handlePreviewDiscussionFaq(update, message, chatId, env) {
  if (
    !update.message
    || message.from?.is_bot !== false
    || message.sender_chat
    || message.is_automatic_forward === true
    || message.forward_origin
    || message.forward_from
    || message.forward_from_chat
  ) {
    return { handled: false, flow: "preview_discussion_ignored", reason: "not_a_new_human_message" };
  }

  const text = clean(message.text || "");
  const question = extractPreviewDiscussionQuestion(message, text, env);
  if (!question || isProtectedPreviewFaqQuestion(question)) {
    return { handled: false, flow: "preview_discussion_ignored", reason: "not_an_approved_faq" };
  }

  const faq = await sendMembershipFaqReply({ message, chatId, text: question, replyToMessage: true }, env);
  return faq || { handled: false, flow: "preview_discussion_ignored", reason: "not_an_approved_faq" };
}

function extractPreviewDiscussionQuestion(message, text, env) {
  const username = botUsername(env).replace(/^@/, "").toLowerCase();
  if (!username || !text) return "";
  const entities = Array.isArray(message.entities) ? message.entities : [];

  const addressedCommand = entities.find((entity) => {
    if (entity.type !== "bot_command" || entity.offset !== 0) return false;
    const command = text.slice(entity.offset, entity.offset + entity.length);
    return new RegExp(`^/(?:ask|faq|kenji)@${escapeRegex(username)}$`, "i").test(command);
  });
  if (addressedCommand) return text.slice(addressedCommand.length).trim();

  const mention = entities.find((entity) => {
    if (entity.type === "mention") {
      const value = text.slice(entity.offset, entity.offset + entity.length);
      return value.toLowerCase() === `@${username}`;
    }
    return entity.type === "text_mention"
      && entity.user?.is_bot === true
      && clean(entity.user?.username).toLowerCase() === username;
  });
  if (mention) {
    return `${text.slice(0, mention.offset)} ${text.slice(mention.offset + mention.length)}`.trim();
  }

  const repliedToBot = message.reply_to_message?.from?.is_bot === true
    && clean(message.reply_to_message.from.username).toLowerCase() === username;
  return repliedToBot ? text : "";
}

function isProtectedPreviewFaqQuestion(text) {
  return /(?:สถานะ|status|active|inactive|ต่ออายุ|renew(?:al)?|หมดอายุ|payment|paid|slip|สลิป|ชำระ|โอน|จอง|booking|\bbook\b|คิว|นัด|available|availability|อนุมัติ|approve|approved|ยืนยัน|confirm|verified|verification|eligible|eligibility|grant|granted|access|entitlement|สิทธิ์เข้า|ได้รับสิทธิ|ผ่านไหม|ผ่านหรือยัง|แต้ม|points|คะแนน|vip|svip|black\s*card)/i.test(text);
}

async function sendMembershipFaqReply({ message, chatId, text, replyToMessage = false }, env) {
  const { intent } = classifyKenjiMemberIntent(text);
  if (!MEMBERSHIP_CHAT_INTENTS.has(intent)) return null;

  const payload = {
    chat_id: chatId,
    text: escapeHtml(buildKenjiMemberReply(text)),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (replyToMessage && Number.isInteger(message.message_id)) {
    payload.reply_to_message_id = message.message_id;
  }
  const telegram = await sendTelegramMessage(payload, env);
  return { handled: true, flow: "membership_chat", intent, telegram };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function handlePartnerJobConfirmCallback(callback, env) {
  const data = clean(callback?.data);
  const match = /^pjc\|(rec[A-Za-z0-9]{14,24})\|(c|x|d)$/i.exec(data);
  const callbackId = clean(callback?.id);
  const chatId = clean(callback?.message?.chat?.id);
  const chatType = clean(callback?.message?.chat?.type).toLowerCase();
  const telegramUserId = clean(callback?.from?.id);
  if (!match || !callbackId || !chatId || chatType !== "private" || !/^\d{5,20}$/.test(telegramUserId)) {
    if (callbackId) {
      await callTelegramApiForPreviewIntro("answerCallbackQuery", {
        callback_query_id: callbackId,
        text: "ลิงก์ยืนยันงานนี้ใช้ไม่ได้ครับ",
        show_alert: true,
      }, env).catch(() => null);
    }
    return { handled:true, flow:"partner_job_confirm", ok:false, code_status:"invalid_partner_callback" };
  }

  const partnerWorker = env.PARTNERS_WORKER;
  if (!partnerWorker?.fetch) {
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: "ระบบยืนยันงานกำลังอัปเดต กรุณาลองอีกครั้งครับ",
      show_alert: true,
    }, env).catch(() => null);
    return { handled:true, flow:"partner_job_confirm", ok:false, code_status:"partner_worker_unavailable" };
  }

  const action = match[2].toLowerCase() === "c" ? "confirm" : match[2].toLowerCase() === "x" ? "changes" : "decline";
  let response;
  let payload = null;
  try {
    response = await partnerWorker.fetch(new Request("https://partners-worker.internal/__internal/partner-job-confirm", {
      method:"POST",
      headers:{
        "content-type":"application/json",
        "x-mmd-service-binding":"telegram-worker",
      },
      body:JSON.stringify({
        session_record_id:match[1],
        telegram_user_id:telegramUserId,
        telegram_username:clean(callback?.from?.username),
        action,
      }),
    }));
    payload = await response.json().catch(() => null);
  } catch {
    response = null;
  }

  if (!response?.ok || payload?.ok !== true) {
    const alreadyFinal = clean(payload?.error) === "partner_confirmation_already_final";
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: alreadyFinal ? "งานนี้มีคำตอบล่าสุดแล้วครับ" : "ยืนยันรายการนี้ไม่ได้ กรุณาติดต่อ MMD ครับ",
      show_alert: true,
    }, env).catch(() => null);
    return {
      handled:true,
      flow:"partner_job_confirm",
      ok:false,
      code_status:clean(payload?.error || "partner_confirm_failed"),
    };
  }

  const label = action === "confirm" ? "ยืนยันงานเรียบร้อยครับ" : action === "changes" ? "ส่งคำขอแก้ไขให้ MMD แล้วครับ" : "แจ้ง MMD ว่ารับงานไม่ได้แล้วครับ";
  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id:callbackId,
    text:label,
    show_alert:false,
  }, env).catch(() => null);

  const messageId = Number(callback?.message?.message_id);
  if (Number.isInteger(messageId)) {
    await callTelegramApiForPreviewIntro("editMessageReplyMarkup", {
      chat_id:chatId,
      message_id:messageId,
      reply_markup:{ inline_keyboard:[] },
    }, env).catch(() => null);
  }

  return {
    handled:true,
    flow:"partner_job_confirm",
    ok:true,
    code_status:clean(payload.partner_confirmation_status || "recorded"),
    session_id:clean(payload.session_id),
    revision:Number(payload.partner_confirmation_revision) || null,
  };
}

async function handleHypeRecoveryPickerRefreshResult({
  callback,
  callbackId,
  chatId,
  domain,
  handoffId,
  result,
  env,
}) {
  const state = clean(result?.state).toLowerCase();
  const replayed = result?.replayed === true;
  const correlation = result?.recovery_correlation || {};
  const deliveryRequired = result?.picker_delivery_required === true
    || clean(correlation.picker_delivery_status).toLowerCase() === "pending_customer_delivery";
  const caseRef = clean(result?.handoff_id || handoffId);
  const messageId = Number(callback?.message?.message_id);
  const domainLabel = domain === "mmd_shop" ? "Order" : domain === "booking" ? "Booking" : "MMS Pre-booking";
  const answerText = state === "picker_reissued"
    ? replayed
      ? "รายการล่าสุดของเคสนี้ถูกออกไว้แล้วครับ"
      : "รายการนี้มีการอัปเดตแล้วครับ ผมดึงรายการล่าสุดให้ใหม่"
    : state === "no_current_candidates"
      ? "รายการเดิมเปลี่ยนแล้ว และตอนนี้ยังไม่มีรายการปัจจุบันให้เลือกครับ"
      : "รายการเดิมเปลี่ยนแล้ว แต่ตอนนี้ผมยังดึงรายการล่าสุดอย่างปลอดภัยไม่ได้ครับ";

  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id: callbackId,
    text: answerText,
    show_alert: state !== "picker_reissued",
  }, env).catch(() => null);

  if (Number.isInteger(messageId)) {
    await callTelegramApiForPreviewIntro("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    }, env).catch(() => null);
  }

  if (replayed && !deliveryRequired) {
    return {
      handled: true,
      flow: recoveryPickerFlow(domain),
      ok: true,
      code_status: state || "picker_reissue_replayed",
      handoff_id: caseRef,
      picker_revision: Number(correlation.picker_revision) || null,
      replayed: true,
    };
  }

  const lines = [
    "<b>HYPE · " + escapeHtml(domainLabel.toUpperCase()) + " UPDATED</b>",
    "<b>Reference:</b> <code>" + escapeHtml(caseRef) + "</code>",
    "",
  ];
  let replyMarkup;

  if (state === "picker_reissued") {
    const count = Number(correlation.candidate_count || 0);
    lines.push(
      escapeHtml(domainLabel) + " ของเคสนี้มีการเปลี่ยนแปลงครับ",
      "ผมดึงรายการปัจจุบันจาก canonical authority ให้ใหม่แล้ว" + (count ? " · " + count + " รายการ" : ""),
      "",
      count === 1
        ? "ตอนนี้เหลือ 1 รายการ กรุณากดยืนยันรายการใหม่นี้อีกครั้ง — ผมจะไม่ตีความการกดรายการเก่าว่าหมายถึงรายการใหม่"
        : "เลือกจากรายการล่าสุดด้านล่างได้เลยครับ",
      "",
      "Case เดิมยังอยู่ คุณไม่ต้องเล่าเรื่องใหม่",
    );
    replyMarkup = hypeHandoffButtons(env, result?.target === "kenji" ? "kenji" : "per", {
      handoff_id: caseRef,
      recovery_correlation: correlation,
    });
  } else if (state === "no_current_candidates") {
    lines.push(
      "รายการที่คุณกดไม่ใช่ candidate ปัจจุบันแล้วครับ",
      "ตอนนี้ระบบยังไม่พบรายการที่เป็นของคุณและเลือกได้สำหรับเคสนี้",
      "",
      "Case เดิมยังเปิดอยู่ ทีมยังติดตามต่อได้ และคุณไม่ต้องเปิดเคสใหม่หรือเล่าเรื่องซ้ำ",
      "HYPE จะไม่เดารายการอื่นแทนคุณ",
    );
  } else {
    lines.push(
      "รายการที่คุณกดต้อง refresh จากระบบต้นทางก่อนครับ",
      "ตอนนี้ canonical authority ยังตอบกลับไม่พร้อม ผมจึงไม่ใช้ snapshot เก่าเป็นข้อมูลปัจจุบัน",
      "",
      "Case เดิมยังอยู่และไม่ถูกปิด คุณไม่ต้องเล่าเรื่องใหม่",
    );
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: lines.join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  }, env);

  let deliveryAck = null;
  if (
    telegram?.ok === true
    && state === "picker_reissued"
    && clean(correlation.picker_delivery_status).toLowerCase() === "pending_customer_delivery"
    && Number.isInteger(Number(correlation.picker_revision))
  ) {
    deliveryAck = await acknowledgeHypeRecoveryPickerDelivery({
      env,
      telegramUserId: clean(callback?.from?.id),
      handoffId: caseRef,
      pickerRevision: Number(correlation.picker_revision),
    });
  }

  return {
    handled: true,
    flow: recoveryPickerFlow(domain),
    ok: telegram?.ok === true,
    code_status: state || "picker_refresh_recorded",
    handoff_id: caseRef,
    picker_revision: Number(correlation.picker_revision) || null,
    replayed,
    delivery_acknowledged: deliveryAck?.ok === true,
    telegram,
  };
}

async function acknowledgeHypeRecoveryPickerDelivery({ env, telegramUserId, handoffId, pickerRevision }) {
  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch || !/^\d{5,20}$/.test(clean(telegramUserId))) return { ok: false, state: "binding_unavailable" };
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "ack_recovery_picker_delivery",
        telegram_user_id: telegramUserId,
        handoff_id: handoffId,
        picker_revision: pickerRevision,
      }),
    }));
    const body = await response.json().catch(() => null);
    return {
      ok: response.ok && body?.ok === true,
      state: clean(body?.state || (response.ok ? "ok" : "failed")),
    };
  } catch {
    return { ok: false, state: "ack_unavailable" };
  }
}

function recoveryPickerFlow(domain) {
  if (domain === "mmd_shop") return "hype_recovery_order_picker";
  if (domain === "booking") return "hype_recovery_booking_picker";
  return "hype_recovery_mms_picker";
}
async function handleHypeRecoveryCandidateCallback(callback, env) {
  const data = clean(callback?.data);
  const match = /^(hrbp|hrmp)\|(HYPE-(?:PER|KENJI)-\d{14}-[a-f0-9]{8})\|(?:(\d{1,6})\|)?([0-4])$/i.exec(data);
  const callbackId = clean(callback?.id);
  const chatId = clean(callback?.message?.chat?.id);
  const chatType = clean(callback?.message?.chat?.type).toLowerCase();
  const telegramUserId = clean(callback?.from?.id);

  if (!match || !callbackId || !chatId || chatType !== "private" || !/^\d{5,20}$/.test(telegramUserId)) {
    if (callbackId) {
      await callTelegramApiForPreviewIntro("answerCallbackQuery", {
        callback_query_id: callbackId,
        text: "เปิดตัวเลือกนี้ใน private chat ของ HYPE ครับ",
        show_alert: true,
      }, env).catch(() => null);
    }
    return { handled: true, flow: "hype_recovery_candidate_picker", ok: false, code_status: "picker_context_invalid" };
  }

  const domain = match[1].toLowerCase() === "hrbp" ? "booking" : "mms";
  const handoffId = match[2];
  const pickerRevision = match[3] ? Number(match[3]) : null;
  const selectionIndex = Number(match[4]);
  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: "ระบบเลือก Recovery candidate ยังไม่พร้อมครับ",
      show_alert: true,
    }, env).catch(() => null);
    return { handled: true, flow: "hype_recovery_candidate_picker", ok: false, code_status: "context_writer_unavailable" };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: domain === "booking" ? "select_recovery_booking" : "select_recovery_mms",
        telegram_user_id: telegramUserId,
        handoff_id: handoffId,
        selection_index: selectionIndex,
        ...(pickerRevision ? { picker_revision: pickerRevision } : {}),
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (["picker_reissued", "no_current_candidates", "authority_unavailable"].includes(clean(result?.state).toLowerCase())) {
    return handleHypeRecoveryPickerRefreshResult({
      callback,
      callbackId,
      chatId,
      domain,
      handoffId,
      result,
      env,
    });
  }
  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const error = clean(result?.error);
    const text = error === "recovery_candidate_already_bound"
      ? "Case นี้ผูกรายการไปแล้วครับ"
      : error === "recovery_candidate_option_stale"
        || error === "selected_booking_not_owned_or_stale"
        || error === "selected_mms_prebooking_not_owned_or_stale"
        ? "ตัวเลือกนี้ไม่ใช่รายการปัจจุบันแล้วครับ พิมพ์ /case เพื่อตรวจใหม่"
        : "ยังผูกรายการไม่สำเร็จครับ ระบบคง Case เดิมไว้";
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text,
      show_alert: true,
    }, env).catch(() => null);
    return {
      handled: true,
      flow: domain === "booking" ? "hype_recovery_booking_picker" : "hype_recovery_mms_picker",
      ok: false,
      code_status: error || "recovery_candidate_selection_failed",
    };
  }

  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id: callbackId,
    text: domain === "booking"
      ? "ผูก Booking กับ Case เดิมแล้วครับ"
      : "ผูก MMS Pre-booking กับ Case เดิมแล้วครับ",
    show_alert: false,
  }, env).catch(() => null);

  const messageId = Number(callback?.message?.message_id);
  if (Number.isInteger(messageId)) {
    await callTelegramApiForPreviewIntro("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    }, env).catch(() => null);
  }

  const correlation = result.recovery_correlation || {};
  const customerLines = domain === "booking"
    ? [
        "<b>HYPE · BOOKING LINKED</b>",
        "<b>Reference:</b> <code>" + escapeHtml(clean(result.handoff_id || handoffId)) + "</code>",
        "<b>Booking Ref:</b> <code>" + escapeHtml(clean(correlation.booking_ref) || "-") + "</code>",
        ...(clean(correlation.session_id) ? ["<b>Session:</b> <code>" + escapeHtml(clean(correlation.session_id)) + "</code>"] : []),
        ...(clean(correlation.job_id) ? ["<b>Job:</b> <code>" + escapeHtml(clean(correlation.job_id)) + "</code>"] : []),
        "<b>State:</b> " + escapeHtml(clean(correlation.job_state) || clean(correlation.session_state) || clean(correlation.state) || "unknown"),
        "",
        "ผูกเข้ากับ Case เดิมแล้วครับ คุณไม่ต้องเล่า Booking / Job context ซ้ำ",
        "HYPE เปลี่ยนเฉพาะ recovery context และไม่ได้ confirm Job, Model, Payment หรือ Calendar",
      ]
    : [
        "<b>HYPE · MMS PRE-BOOKING LINKED</b>",
        "<b>Reference:</b> <code>" + escapeHtml(clean(result.handoff_id || handoffId)) + "</code>",
        "<b>Pre-booking:</b> <code>" + escapeHtml(clean(correlation.prebooking_id) || "-") + "</code>",
        "<b>MMS state:</b> " + escapeHtml(clean(correlation.prebooking_status) || clean(correlation.state) || "unknown"),
        ...(clean(correlation.service_date) ? ["<b>Schedule:</b> " + escapeHtml(clean(correlation.service_date)) + (clean(correlation.service_time) ? " · " + escapeHtml(clean(correlation.service_time)) : "")] : []),
        ...(clean(correlation.zone) ? ["<b>Zone:</b> " + escapeHtml(clean(correlation.zone))] : []),
        "",
        "ผูกเข้ากับ Case เดิมแล้วครับ คุณไม่ต้องเล่า MMS context ซ้ำ",
        "HYPE เปลี่ยนเฉพาะ recovery context และไม่ได้ confirm Therapist, Booking หรือ Payment",
      ];

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: customerLines.join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);

  try {
    const opsLines = domain === "booking"
      ? [
          "🔗 <b>HYPE · BOOKING RECOVERY CORRELATION UPDATED</b>",
          "<b>Case:</b> <code>" + escapeHtml(clean(result.handoff_id || handoffId)) + "</code>",
          "<b>Booking Ref:</b> <code>" + escapeHtml(clean(correlation.booking_ref) || "-") + "</code>",
          "<b>Job:</b> <code>" + escapeHtml(clean(correlation.job_id) || "pending") + "</code>",
          "Customer selected this owned Booking Request; handoff lifecycle state was preserved.",
        ]
      : [
          "🔗 <b>HYPE · MMS RECOVERY CORRELATION UPDATED</b>",
          "<b>Case:</b> <code>" + escapeHtml(clean(result.handoff_id || handoffId)) + "</code>",
          "<b>Pre-booking:</b> <code>" + escapeHtml(clean(correlation.prebooking_id) || "-") + "</code>",
          "<b>MMS state:</b> " + escapeHtml(clean(correlation.prebooking_status) || clean(correlation.state) || "unknown"),
          "Customer selected this owned MMS Pre-booking; handoff lifecycle state was preserved.",
        ];
    await telegramNotify({
      flow: "human_handoff",
      text: opsLines.join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }, env);
  } catch {
    // Case binding remains canonical in Conversation Matrix even if the follow-up alert fails.
  }

  return {
    handled: true,
    flow: domain === "booking" ? "hype_recovery_booking_picker" : "hype_recovery_mms_picker",
    ok: telegram?.ok === true,
    code_status: result.replayed === true
      ? "recovery_candidate_selection_replayed"
      : domain === "booking" ? "booking_linked_to_existing_case" : "mms_linked_to_existing_case",
    handoff_id: clean(result.handoff_id || handoffId),
    canonical_ref: domain === "booking" ? clean(correlation.booking_ref) : clean(correlation.prebooking_id),
    telegram,
  };
}

async function handleHypeRecoveryOrderCallback(callback, env) {
  const data = clean(callback?.data);
  const match = /^hrop\|(HYPE-(?:PER|KENJI)-\d{14}-[a-f0-9]{8})\|(?:(\d{1,6})\|)?([0-4])$/i.exec(data);
  const callbackId = clean(callback?.id);
  const chatId = clean(callback?.message?.chat?.id);
  const chatType = clean(callback?.message?.chat?.type).toLowerCase();
  const telegramUserId = clean(callback?.from?.id);

  if (!match || !callbackId || !chatId || chatType !== "private" || !/^\d{5,20}$/.test(telegramUserId)) {
    if (callbackId) {
      await callTelegramApiForPreviewIntro("answerCallbackQuery", {
        callback_query_id: callbackId,
        text: "เปิดตัวเลือกนี้ใน private chat ของ HYPE ครับ",
        show_alert: true,
      }, env).catch(() => null);
    }
    return { handled: true, flow: "hype_recovery_order_picker", ok: false, code_status: "picker_context_invalid" };
  }

  const handoffId = match[1];
  const pickerRevision = match[2] ? Number(match[2]) : null;
  const selectionIndex = Number(match[3]);
  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text: "ระบบเลือก Order ยังไม่พร้อมครับ",
      show_alert: true,
    }, env).catch(() => null);
    return { handled: true, flow: "hype_recovery_order_picker", ok: false, code_status: "context_writer_unavailable" };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "select_recovery_order",
        telegram_user_id: telegramUserId,
        handoff_id: handoffId,
        selection_index: selectionIndex,
        ...(pickerRevision ? { picker_revision: pickerRevision } : {}),
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (["picker_reissued", "no_current_candidates", "authority_unavailable"].includes(clean(result?.state).toLowerCase())) {
    return handleHypeRecoveryPickerRefreshResult({
      callback,
      callbackId,
      chatId,
      domain: "mmd_shop",
      handoffId,
      result,
      env,
    });
  }
  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const text = result?.error === "recovery_order_already_bound"
      ? "Case นี้ผูก Order ไปแล้วครับ"
      : result?.error === "recovery_order_option_stale"
        ? "ตัวเลือกนี้หมดอายุแล้วครับ พิมพ์ /case เพื่อตรวจสถานะล่าสุด"
        : "ยังผูก Order ไม่สำเร็จครับ ระบบคง Case เดิมไว้";
    await callTelegramApiForPreviewIntro("answerCallbackQuery", {
      callback_query_id: callbackId,
      text,
      show_alert: true,
    }, env).catch(() => null);
    return {
      handled: true,
      flow: "hype_recovery_order_picker",
      ok: false,
      code_status: clean(result?.error || "recovery_order_selection_failed"),
    };
  }

  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id: callbackId,
    text: "ผูก Order กับ Case เดิมแล้วครับ",
    show_alert: false,
  }, env).catch(() => null);

  const messageId = Number(callback?.message?.message_id);
  if (Number.isInteger(messageId)) {
    await callTelegramApiForPreviewIntro("editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    }, env).catch(() => null);
  }

  const correlation = result.recovery_correlation || {};
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      "<b>HYPE · ORDER LINKED</b>",
      `<b>Reference:</b> <code>${escapeHtml(clean(result.handoff_id || handoffId))}</code>`,
      `<b>Order:</b> <code>${escapeHtml(clean(correlation.order_id) || "-")}</code>`,
      `<b>Payment:</b> ${escapeHtml(clean(correlation.payment_status) || "unknown")}`,
      `<b>Fulfillment:</b> ${escapeHtml(clean(correlation.fulfillment_state) || "unknown")}`,
      "",
      "ผูกเข้ากับ Case เดิมแล้วครับ คุณไม่ต้องเล่า Order / Payment / Fulfillment ซ้ำ",
      "HYPE เปลี่ยนเฉพาะ recovery context และไม่ได้เปลี่ยนสถานะ Order, Payment หรือ Fulfillment",
    ].join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);

  try {
    await telegramNotify({
      flow: "human_handoff",
      text: [
        "🔗 <b>HYPE · RECOVERY CORRELATION UPDATED</b>",
        `<b>Case:</b> <code>${escapeHtml(clean(result.handoff_id || handoffId))}</code>`,
        `<b>Order:</b> <code>${escapeHtml(clean(correlation.order_id) || "-")}</code>`,
        `<b>Payment:</b> ${escapeHtml(clean(correlation.payment_status) || "unknown")}`,
        `<b>Fulfillment:</b> ${escapeHtml(clean(correlation.fulfillment_state) || "unknown")}`,
        "Customer selected this owned Order; handoff lifecycle state was preserved.",
      ].join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }, env);
  } catch {
    // Case binding is canonical in Conversation Matrix even if the follow-up alert fails.
  }

  return {
    handled: true,
    flow: "hype_recovery_order_picker",
    ok: telegram?.ok === true,
    code_status: result.replayed === true ? "order_selection_replayed" : "order_linked_to_existing_case",
    handoff_id: clean(result.handoff_id || handoffId),
    order_id: clean(correlation.order_id),
    telegram,
  };
}

async function handleHypeTransactionIntake({ message, chatId, mode, fields = {}, source = "natural_language" }, env) {
  if (clean(message.chat?.type).toLowerCase() !== "private") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "Transaction Intake มีข้อมูลส่วนตัวครับ กรุณาเปิดแชตส่วนตัวกับ HYPE แล้วส่งรายละเอียดต่อที่นั่น",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [[{
          text: "เปิด HYPE แบบส่วนตัว",
          url: `https://t.me/${encodeURIComponent(botUsername(env))}`,
        }]],
      },
    }, env);
    return { handled: true, flow: "hype_transaction_private_required", mode, telegram };
  }

  const telegramUserId = clean(message.from?.id);
  if (!/^\d{5,20}$/.test(telegramUserId)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ยังเปิด Transaction Draft ไม่ได้ครับ กรุณาเชื่อม Telegram ผ่าน MY MMD ก่อน",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_transaction_intake", ok: false, code_status: "telegram_identity_invalid", telegram };
  }

  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ระบบ Transaction Draft ยังไม่พร้อมชั่วคราวครับ ผมจะไม่สร้างรายการแทนด้วยข้อมูลที่ไม่ครบ",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "hype_transaction_intake", ok: false, code_status: "transaction_runtime_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/transaction-intake", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "update",
        telegram_user_id: telegramUserId,
        mode,
        customer_message: clean(message.text || message.caption || "").slice(0, 1000),
        fields,
        source,
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const connectRequired = result?.state === "connect_required" || result?.error === "canonical_client_unresolved";
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: connectRequired
        ? "ผมต้องเชื่อม Telegram กับ MY MMD ก่อน จึงจะเก็บ intake ต่อเนื่องข้ามข้อความให้ได้ครับ"
        : "Transaction Draft บันทึกไม่สำเร็จครับ ผมจะไม่สร้างรายการจริงจาก draft ที่ไม่ยืนยัน",
      disable_web_page_preview: true,
      reply_markup: connectRequired ? hypeConnectButtons(env) : undefined,
    }, env);
    return {
      handled: true,
      flow: "hype_transaction_intake",
      ok: false,
      code_status: clean(result?.error || "transaction_intake_failed"),
      telegram,
    };
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: renderHypeTransactionDraft(result),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypeTransactionButtons(env, result),
  }, env);

  return {
    handled: true,
    flow: `hype_transaction_${mode}`,
    ok: telegram?.ok === true,
    code_status: clean(result.state || "draft"),
    mode,
    draft_id: clean(result.draft_id),
    complete: result.complete === true,
    persisted: result.persisted === true,
    telegram,
  };
}

async function readHypeActiveTransactionDraft(message, env) {
  const telegramUserId = clean(message.from?.id);
  if (!/^\d{5,20}$/.test(telegramUserId)) return null;
  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) return null;

  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/transaction-intake", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "read",
        telegram_user_id: telegramUserId,
      }),
    }));
    const result = await response.json().catch(() => null);
    return response.ok && result?.ok === true ? result : null;
  } catch {
    return null;
  }
}

async function renderHypeActiveDraftPrompt({ chatId, draft }, env) {
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      `<b>HYPE · ${escapeHtml(transactionModeLabel(draft.mode))}</b>`,
      "",
      "ผมยังเก็บ draft เดิมไว้อยู่ครับ ไม่ต้องเริ่มใหม่",
      escapeHtml(transactionMissingQuestion(draft.mode, draft.missing_fields || [])),
      "",
      "นี่เป็น draft เท่านั้น ยังไม่ได้ confirm งาน / payment / membership / MMS booking ครับ",
    ].join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);
  return {
    handled: true,
    flow: "hype_transaction_resume_prompt",
    ok: telegram?.ok === true,
    mode: draft.mode,
    draft_id: draft.draft_id || null,
    telegram,
  };
}

function renderHypeTransactionDraft(result = {}) {
  const mode = clean(result.mode);
  const lines = [
    `<b>HYPE · ${escapeHtml(transactionModeLabel(mode))}</b>`,
  ];
  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");

  if (result.state === "already_paid") {
    lines.push("รายการนี้ระบบยืนยันการชำระแล้วครับ ไม่ต้องส่งหลักฐานซ้ำ");
  } else if (result.state === "payment_review_pending") {
    lines.push("หลักฐานของรายการนี้อยู่ระหว่าง MMD ตรวจสอบแล้วครับ ผมจะไม่ให้ส่งซ้ำหรือถือว่า paid ก่อน Payment Authority ยืนยัน");
  } else {
    const fields = result.fields || {};
    const captured = transactionCapturedLines(mode, fields);
    if (captured.length) {
      lines.push("<b>เก็บไว้แล้ว</b>");
      lines.push(...captured.map((line) => `• ${escapeHtml(line)}`));
      lines.push("");
    }

    if (Array.isArray(result.missing_fields) && result.missing_fields.length) {
      lines.push("<b>ยังขาด</b>");
      lines.push(escapeHtml(transactionMissingQuestion(mode, result.missing_fields)));
    } else if (result.state === "payment_intent_required") {
      lines.push("ข้อมูลหลักฐานครบแล้ว แต่ยังไม่มี signed payment intent ที่ HYPE ใช้ส่งหลักฐานให้ได้อย่างปลอดภัยครับ");
      lines.push("เปิด Payment Status เพื่อกลับเข้ารายการจริงก่อน — ผมจะไม่สร้าง payment ref ใหม่ให้เอง");
    } else if (result.canonical_submit?.ready === true) {
      lines.push("<b>Draft พร้อมแล้ว ✅</b>");
      lines.push("ขั้นต่อไปให้คุณเปิดหน้าของระบบจริงเพื่อตรวจและกดส่งเองครับ");
    } else {
      lines.push("Draft เก็บครบแล้ว แต่ canonical authority ยังต้องตรวจสถานะก่อนส่งจริงครับ");
    }
  }

  if (mode === "payment_proof" && result.fields?.evidence_present === true) {
    lines.push("");
    lines.push("ไฟล์ใน Telegram ยังไม่ถือเป็น Payment Evidence ของระบบนะครับ HYPE เก็บเพียงว่า “มีหลักฐาน” และจะไม่เก็บ file_id/raw media ลง Conversation Matrix");
  }

  if (result.persisted !== true) {
    lines.push("");
    lines.push("Draft รอบนี้ยังไม่ผูก LINE continuity จึงอาจไม่ตามต่อข้ามช่องทางได้ครับ");
  }

  lines.push("");
  lines.push("HYPE = prepare only · final submit/verify/confirm เป็นของ canonical backend / MMD");
  return lines.join("\n").slice(0, 3900);
}

function transactionCapturedLines(mode, fields = {}) {
  const out = [];
  if (mode === "booking") {
    if (fields.service_intent) out.push(`Service: ${fields.service_intent}`);
    if (fields.preferred_date) out.push(`Date: ${fields.preferred_date}`);
    if (fields.preferred_time) out.push(`Time: ${fields.preferred_time}`);
    if (fields.area) out.push(`Area: ${fields.area}`);
    if (fields.duration) out.push(`Duration: ${fields.duration}`);
    if (fields.model_preference) out.push(`Model preference: ${fields.model_preference}`);
  } else if (mode === "payment_proof") {
    if (fields.evidence_present) out.push(`Evidence: attached (${fields.evidence_type || "file"})`);
  } else if (mode === "renewal") {
    out.push("Intent: ต่ออายุสถานะปัจจุบัน");
  } else if (mode === "mms") {
    if (fields.recipient_gender) out.push(`Recipient: ${fields.recipient_gender}`);
    if (fields.zone) out.push(`Zone: ${fields.zone}`);
    if (fields.service_date) out.push(`Date: ${fields.service_date}`);
    if (fields.service_time) out.push(`Time: ${fields.service_time}`);
    if (fields.duration_minutes) out.push(`Duration: ${fields.duration_minutes} นาที`);
    if (Array.isArray(fields.skills) && fields.skills.length) out.push(`Service: ${fields.skills.join(", ")}`);
    if (fields.therapist_preference) out.push(`Therapist preference: ${fields.therapist_preference}`);
  }
  return out;
}

function hypeTransactionButtons(env, result = {}) {
  const rows = [];
  const href = clean(result.canonical_submit?.href);
  if (href && result.state !== "collecting") {
    const label = result.mode === "payment_proof"
      ? result.canonical_submit?.route_kind === "signed_payment_proof" ? "เปิดหน้าส่งหลักฐานของรายการนี้" : "เปิด Payment Status"
      : result.mode === "renewal"
        ? "เปิดหน้าต่ออายุ"
        : result.mode === "mms"
          ? "เปิด MMS Pre-booking"
          : "เปิด Booking";
    rows.push([{ text: label, url: publicUrl(env, href) }]);
  }
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

async function readHypeConversationContext(message, env) {
  const telegramUserId = clean(message?.from?.id);
  if (!/^\d{5,20}$/.test(telegramUserId)) {
    return {
      ok: false,
      state: "telegram_identity_invalid",
      context: { available: false, stale: false, state: "unavailable" },
    };
  }

  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    return {
      ok: false,
      state: "context_reader_unavailable",
      context: { available: false, stale: false, state: "unavailable" },
    };
  }

  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/conversation-context", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({ telegram_user_id: telegramUserId }),
    }));
    const body = await response.json().catch(() => null);
    if (response.status === 404 && body?.state === "connect_required") {
      return {
        ok: false,
        state: "connect_required",
        context: { available: false, stale: false, state: "unavailable" },
      };
    }
    if (!response.ok || body?.ok !== true) {
      return {
        ok: false,
        state: clean(body?.state || body?.error || "context_read_failed"),
        context: { available: false, stale: false, state: "unavailable" },
      };
    }
    const context = body.context && typeof body.context === "object"
      ? { ...body.context, state: clean(body.state) }
      : { available: false, stale: false, state: clean(body.state || "none") };
    return { ok: true, state: clean(body.state || "none"), context };
  } catch {
    return {
      ok: false,
      state: "context_read_failed",
      context: { available: false, stale: false, state: "unavailable" },
    };
  }
}

async function handleHypeConversationalPrivateRequired({ chatId }, env) {
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      "ผมตาม ‘เรื่องเดิม’ ให้ได้ครับ แต่จะอ่านบริบทและสถานะส่วนตัวเฉพาะใน private chat เท่านั้น 🔒",
      "",
      "เปิดแชตส่วนตัวแล้วพิมพ์ประโยคเดิมอีกครั้งได้เลยครับ",
    ].join("\n"),
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [[{
        text: "เปิดแชตส่วนตัวกับ HYPE",
        url: `https://t.me/${encodeURIComponent(botUsername(env))}`,
      }]],
    },
  }, env);
  return {
    handled: true,
    flow: "hype_conversational_v2_private_required",
    ok: true,
    code_status: "private_context_required",
    telegram,
  };
}

async function handleHypeConversationContextClarification({ chatId, contextResult, route }, env) {
  const state = clean(contextResult?.state || route?.reason || "context_unavailable");
  const connectRequired = state === "connect_required" || state === "telegram_identity_invalid";
  const stale = state === "stale" || route?.reason === "continuity_context_stale";
  const intro = connectRequired
    ? "ผมยังผูกคำว่า ‘เรื่องเดิม’ กับบัญชี MMD นี้ไม่ได้ครับ เพราะ Telegram ยังไม่ได้เชื่อมกับตัวตนที่ยืนยันแล้ว"
    : stale
      ? "บริบทเรื่องเดิมหมดอายุแล้วครับ ผมจะไม่เดาจากข้อมูลเก่า"
      : state === "none"
        ? "ยังไม่มีหัวข้อก่อนหน้าที่ปลอดภัยพอให้ผมอ้างย้อนครับ"
        : "ตอนนี้ผมอ่านบริบทเรื่องเดิมจากระบบกลางไม่ได้ครับ จึงยังไม่เดาว่าหมายถึงเรื่องไหน";

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      intro,
      "",
      "ระบุเรื่องสั้น ๆ ได้เลย เช่น ‘การจอง’, ‘การชำระ’, ‘สมาชิก’, ‘แต้ม’, ‘คูปอง’ หรือ ‘สถานะเคส’ แล้วผมจะอ่านจาก authority ที่ตรงเรื่องครับ",
    ].join("\n"),
    disable_web_page_preview: true,
    reply_markup: connectRequired ? hypeConnectButtons(env) : hypeHelpButtons(env),
  }, env);
  return {
    handled: true,
    flow: "hype_conversational_v2_context_clarification",
    ok: true,
    code_status: connectRequired ? "connect_required" : stale ? "context_stale" : "context_clarification_required",
    telegram,
  };
}

async function handleHypeSafeConversation({ message, chatId, intent }, env) {
  if (clean(message?.chat?.type).toLowerCase() !== "private") {
    return { handled: false, reason: "safe_conversation_private_only" };
  }
  if (intent === "help") {
    return handleHypeOperatingCommand({
      message,
      chatId,
      command: "help",
      routing: { source: "conversational_v2_safe", confidence: 0.99, domain: "help" },
    }, env);
  }

  const copy = {
    greeting: [
      "สวัสดีครับ ผม HYPE อยู่ตรงนี้ครับ",
      "พิมพ์เป็นภาษาคนได้เลย เช่น ‘สมาชิกหมดเมื่อไหร่’, ‘สลิปถึงยัง’ หรือ ‘เรื่องเดิมถึงไหนแล้ว’ ครับ",
    ],
    thanks: [
      "ยินดีครับ",
      "ถ้าจะตามเรื่องต่อ พิมพ์ ‘เรื่องเดิมถึงไหนแล้ว’ ได้เลย ผมจะใช้เฉพาะบริบทที่ยังสดและเช็กสถานะจริงใหม่ครับ",
    ],
    acknowledgement: [
      "รับทราบครับ",
      "ถ้ามีรายการค้างอยู่ ผมต่อจากบริบทเดิมให้ได้โดยไม่ใช้ memory แทนสถานะจริงครับ",
    ],
    identity: [
      "ผม HYPE — Telegram Operating Concierge ของ MMD ครับ",
      "ผมช่วยเข้าใจคำขอ เชื่อมบริบท และพาไปอ่านระบบเจ้าของข้อมูล แต่ไม่อนุมัติเงิน สมาชิก งาน หรือคูปองแทน authority ครับ",
    ],
    wellbeing: [
      "พร้อมทำงานครับ",
      "บอกเป็นภาษาปกติได้เลยว่าต้องการเช็กเรื่องไหน หรือพิมพ์ ‘เรื่องเดิมถึงไหนแล้ว’ เพื่อคุยต่อครับ",
    ],
  };
  const lines = copy[intent] || ["รับทราบครับ", "บอกเรื่องที่ต้องการให้ HYPE ช่วยได้เลยครับ"];
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: lines.join("\n\n"),
    disable_web_page_preview: true,
    reply_markup: hypeHelpButtons(env),
  }, env);
  return {
    handled: true,
    flow: "hype_conversational_v2_safe_conversation",
    ok: true,
    code_status: intent,
    telegram,
  };
}

async function handleHypeUnclassifiedConversation({ chatId }, env) {
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      "ผมยังไม่แน่ใจว่าข้อความนี้ต้องอ่านระบบเรื่องไหนครับ และไม่อยากเดาแล้วตอบผิดเรื่อง",
      "",
      "พิมพ์ต่อแบบสั้น ๆ ได้เลย เช่น ‘เช็กสมาชิก’, ‘ตามสลิป’, ‘ดูการจอง’, ‘ดูแต้ม’, ‘ดูคูปอง’ หรือ ‘ตามเคส’ ครับ",
    ].join("\n"),
    disable_web_page_preview: true,
    reply_markup: hypeHelpButtons(env),
  }, env);
  return {
    handled: true,
    flow: "hype_conversational_v2_unclassified",
    ok: true,
    code_status: "clarification_required",
    telegram,
  };
}

async function handleHypeIntentClarification({ chatId, route }, env) {
  const labels = {
    payment: "/payment — การชำระ / สลิป / ยอดคงเหลือ",
    booking: "/booking — งาน / การจอง / คิว",
    membership: "/membership — สมาชิก / ต่ออายุ / วันหมดอายุ",
    points: "/points — แต้ม",
    coupons: "/coupons — คูปอง",
    careback: "/careback — CARE BACK",
    next: "/next — ขั้นตอนต่อไป",
    status: "/status — ภาพรวมสถานะ",
  };
  const candidates = (Array.isArray(route?.candidates) ? route.candidates : [])
    .slice(0, 3)
    .map((item) => labels[item.command])
    .filter(Boolean);
  const intro = route?.reason === "negated_domain_without_replacement"
    ? "รับทราบครับว่าไม่ได้หมายถึงเรื่องที่กล่าวมา แต่ยังไม่มีหัวข้อใหม่ที่ชัดพอให้ผมเลือก authority"
    : "ผมเห็นว่าข้อความนี้เกี่ยวได้มากกว่าหนึ่งเรื่องครับ เลยไม่อยากเดาแล้วไปอ่านระบบผิดชุด";

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      intro,
      "",
      ...(candidates.length ? candidates : ["/status — ภาพรวมสถานะ", "/booking — งาน/การจอง", "/payment — การชำระ"]),
      "",
      "เลือกเรื่องที่ต้องการได้เลยครับ แล้วผมจะอ่านจาก authority ของเรื่องนั้นโดยตรง",
    ].join("\n"),
    disable_web_page_preview: true,
  }, env);

  return {
    handled: true,
    flow: "hype_intent_clarification",
    ok: true,
    code_status: route?.reason === "negated_domain_without_replacement"
      ? "domain_replacement_required"
      : "ambiguous_intent",
    candidates: (route?.candidates || []).slice(0, 3).map((item) => item.command),
    telegram,
  };
}

async function handleTelegramIdentityBindStart({ message, chatId, startArg }, env) {
  const telegramUserId = clean(message.from?.id);
  const telegramUsername = clean(message.from?.username || "");
  if (!/^\d{5,20}$/.test(telegramUserId)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "เชื่อม Telegram ไม่สำเร็จครับ กรุณากลับไปที่ MMD แล้วกด Connect Telegram ใหม่อีกครั้ง",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "telegram_identity_bind", ok: false, code_status: "telegram_identity_invalid", telegram };
  }
  const binding = env.TELEGRAM_BIND_AUTHORITY;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ระบบเชื่อม Telegram ยังไม่พร้อมชั่วคราวครับ กรุณาลองใหม่อีกครั้งภายหลัง",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "telegram_identity_bind", ok: false, code_status: "bind_authority_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind", {
      method: "POST",
      headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
      body: JSON.stringify({
        operation: "consume",
        start_arg: startArg,
        telegram_user_id: telegramUserId,
        telegram_username: telegramUsername,
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  const connected = status >= 200 && status < 300 && result?.ok === true && result?.telegram_connected === true;
  if (connected && result.role === "client" && message.chat?.type === "private" && String(chatId) === telegramUserId) {
    await queueProtectedRoomCheck(env, telegramUserId);
  }
  const role = result?.role === "model" ? "Model" : "Member";
  const text = connected
    ? `เชื่อม Telegram กับ MMD เรียบร้อยแล้วครับ\n\nสถานะ: ${role} · Telegram Connected ✅\nLINE ยังคงเป็นตัวตนหลักของบัญชีนี้`
    : result?.error === "telegram_bind_expired"
      ? "ลิงก์ Connect Telegram หมดอายุแล้วครับ กรุณากลับไปที่ MMD แล้วขอลิงก์ใหม่"
      : result?.error === "telegram_identity_already_bound" || result?.error === "telegram_bind_registry_conflict"
        ? "พบ Telegram binding ที่ต้องให้ MMD ตรวจสอบครับ ระบบจะไม่เปลี่ยนบัญชีเดิมอัตโนมัติ"
        : "เชื่อม Telegram ไม่สำเร็จครับ กรุณากลับไปที่ MMD แล้วกด Connect Telegram ใหม่อีกครั้ง";

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  }, env);
  return {
    handled: true,
    flow: "telegram_identity_bind",
    ok: connected,
    code_status: connected ? "connected" : clean(result?.error || "bind_failed"),
    telegram,
  };
}

async function handleHypeOperatingCommand({ message, chatId, command, routing = {} }, env) {
  if (command === "owner_summary") {
    return handleHypeOwnerSummary({ message, chatId }, env);
  }

  if (command === "help") {
    const group = configuredMemberGroup(chatId, env);
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: group ? hypeMemberGroupCommandText(group) : hypeHelpText(),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: group ? hypeMemberGroupCommandButtons(env, group) : hypeHelpButtons(env),
    }, env);
    return {
      handled: true,
      flow: group ? "hype_member_group_commands" : "hype_operating_help",
      group: group || null,
      telegram,
    };
  }

  const privateChat = clean(message.chat?.type).toLowerCase() === "private";
  if (
    command === "careback"
    || command === "hall"
    || (!privateChat && (command === "points" || command === "coupons"))
  ) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: hypeCanonicalRouteText(command),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: hypeCanonicalRouteButtons(env, command),
    }, env);
    return { handled: true, flow: `hype_operating_${command}_route`, telegram };
  }

  if (!privateChat) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ข้อมูลบัญชี การส่งต่อ และข้อมูลส่วนตัวจะแสดงเฉพาะใน private chat ครับ กรุณาเปิดแชตส่วนตัวกับ HYPE แล้วพิมพ์ /status, /membership, /points, /coupons, /orders, /next, /booking, /payment, /mms-options, /support, /case, /submit, /progress, /kenji หรือ /human\n\nในกลุ่มนี้พิมพ์ /commands เพื่อดูคู่มือคำสั่งได้ครับ",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [[{
          text: "เปิดแชตส่วนตัวกับ HYPE",
          url: `https://t.me/${encodeURIComponent(botUsername(env))}`,
        }]],
      },
    }, env);
    return { handled: true, flow: "hype_operating_private_required", telegram };
  }

  const telegramUserId = clean(message.from?.id);
  if (!/^\d{5,20}$/.test(telegramUserId)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ยังตรวจสถานะไม่ได้ครับ กรุณาเปิด MY MMD แล้วเชื่อม Telegram ใหม่อีกครั้ง",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_operating_status", ok: false, code_status: "telegram_identity_invalid", telegram };
  }

  if (command === "points" || command === "coupons") {
    return handleHypeMemberWalletCommand({
      chatId,
      telegramUserId,
      command,
    }, env);
  }

  if (command === "orders") {
    return handleHypeShopOrdersCommand({
      chatId,
      telegramUserId,
      message,
    }, env);
  }

  if (command === "mms_options") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: [
        "<b>HYPE · MMS THERAPIST OPTIONS</b>",
        "",
        "เรื่อง Therapist Options ให้ HENNA / MMS เป็น specialist owner ครับ",
        "HYPE ช่วยเชื่อม context ข้ามระบบได้ แต่ตัวเลือก/คิวจริงต้องมาจาก MMS authority และยังไม่ถือว่า Confirm Therapist จนกว่าจะยืนยัน",
      ].join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: {
        inline_keyboard: [
          [{ text: "MMS Pre-booking", url: publicUrl(env, "/male-massage/member/mms-booking") }],
          [{ text: "MMS Therapist / Services", url: publicUrl(env, "/male-massage/therapists/mms") }],
        ],
      },
    }, env);
    return { handled: true, flow: "hype_operating_mms_options_bridge", telegram };
  }

  if (command === "handoff_status") {
    const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
    if (!binding?.fetch) {
      const telegram = await sendTelegramMessage({
        chat_id: chatId,
        text: "ตอนนี้ HYPE ยังอ่านสถานะ handoff จากระบบกลางไม่ได้ครับ ผมจะไม่เดาว่าทีมรับเรื่องหรือเคสจบแล้ว",
        disable_web_page_preview: true,
        reply_markup: hypeHandoffButtons(env, "per"),
      }, env);
      return { handled: true, flow: "hype_operating_handoff_status", ok: false, code_status: "handoff_status_unavailable", telegram };
    }

    let result = null;
    let status = 503;
    try {
      const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-mmd-service-binding": "telegram-worker",
        },
        body: JSON.stringify({
          operation: "read",
          telegram_user_id: telegramUserId,
        }),
      }));
      status = response.status;
      result = await response.json().catch(() => null);
    } catch {
      result = null;
    }

    if (status === 404 && result?.state === "connect_required") {
      const telegram = await sendTelegramMessage({
        chat_id: chatId,
        text: "ยังตรวจสถานะเคสไม่ได้ครับ เพราะ Telegram นี้ยังไม่เชื่อมกับ Canonical Client ใน MY MMD",
        disable_web_page_preview: true,
        reply_markup: hypeConnectButtons(env),
      }, env);
      return { handled: true, flow: "hype_operating_handoff_status", ok: false, code_status: "connect_required", telegram };
    }

    if (!(status >= 200 && status < 300 && result?.ok === true)) {
      const telegram = await sendTelegramMessage({
        chat_id: chatId,
        text: "ตอนนี้ HYPE อ่านสถานะ handoff ไม่สำเร็จครับ ผมจะไม่สรุปแทนด้วยข้อมูลที่ไม่ยืนยัน",
        disable_web_page_preview: true,
        reply_markup: hypeHandoffButtons(env, "per"),
      }, env);
      return { handled: true, flow: "hype_operating_handoff_status", ok: false, code_status: "handoff_status_unavailable", telegram };
    }

    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: renderHypeHandoffStatus(result),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: hypeHandoffButtons(env, result.target === "kenji" ? "kenji" : "per", result),
    }, env);
    return {
      handled: true,
      flow: "hype_operating_handoff_status",
      ok: true,
      code_status: clean(result.state || "none"),
      handoff_id: clean(result.handoff_id),
      telegram,
    };
  }

  if (command === "handoff_kenji" || command === "handoff_per" || command === "recovery") {
    const contextWriter = env.HYPE_CONTEXT_WRITER;
    if (!contextWriter?.fetch) {
      const telegram = await sendTelegramMessage({
        chat_id: chatId,
        text: "ระบบส่งต่อพร้อม context ยังไม่พร้อมชั่วคราวครับ กรุณาติดต่อ MMD ทาง LINE Official ก่อนครับ",
        disable_web_page_preview: true,
        reply_markup: hypeHandoffButtons(env, command === "handoff_kenji" ? "kenji" : "per"),
      }, env);
      return { handled: true, flow: "hype_supervised_handoff", ok: false, code_status: "context_writer_unavailable", telegram };
    }
    return handleHypeCustomerHandoff({
      message,
      chatId,
      telegramUserId,
      target: command === "handoff_kenji" ? "kenji" : "per",
      command,
    }, env, contextWriter);
  }

  if (command === "transaction_submit" || command === "transaction_progress") {
    const contextWriter = env.HYPE_CONTEXT_WRITER;
    if (!contextWriter?.fetch) {
      const telegram = await sendTelegramMessage({
        chat_id: chatId,
        text: "ระบบ Supervised Execution ยังไม่พร้อมชั่วคราวครับ ผมจะไม่สร้างรายการจริงจาก draft ที่ยังส่งต่อไม่ได้",
        disable_web_page_preview: true,
      }, env);
      return { handled: true, flow: "hype_supervised_execution", ok: false, code_status: "context_writer_unavailable", telegram };
    }
    return handleHypeSupervisedExecution({
      chatId,
      telegramUserId,
      operation: command === "transaction_progress" ? "status" : "execute",
    }, env, contextWriter);
  }

  const binding = env.HYPE_OPERATIONS || env.TELEGRAM_BIND_AUTHORITY;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "HYPE ยังอ่านสถานะระบบกลางไม่ได้ชั่วคราวครับ กรุณาเปิด MY MMD เพื่อตรวจสถานะล่าสุด",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_operating_status", ok: false, code_status: "operations_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/operational-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        intent: {
          type: command === "booking"
            ? "booking"
            : command === "payment"
              ? "payment_status"
              : command === "membership"
                ? "membership_status"
                : "general",
          trigger: command === "next"
            ? "telegram_next"
            : command === "booking"
              ? "telegram_booking"
              : command === "payment"
                ? "telegram_payment"
                : command === "membership"
                  ? "telegram_membership"
                  : "telegram_status",
          raw: clean(message.text || "").slice(0, 500),
          routing_source: clean(routing.source || "explicit").slice(0, 40),
          routing_confidence: Number(routing.confidence || 0),
        },
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (status === 404 && result?.state === "connect_required") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: [
        "ยังไม่พบ Telegram นี้ในบัญชี MMD ที่ยืนยันแล้วครับ",
        "",
        "เปิด MY MMD → Connect Telegram ก่อน แล้วกลับมาพิมพ์ /status ได้เลยครับ",
      ].join("\n"),
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_operating_status", ok: false, code_status: "connect_required", telegram };
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ตอนนี้ HYPE อ่านสถานะจากระบบกลางไม่สำเร็จครับ กรุณาเช็กใน MY MMD ก่อน โดย HYPE จะไม่เดาสถานะให้",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_operating_status", ok: false, code_status: "live_context_unavailable", telegram };
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: command === "booking"
      ? renderHypeBookingStatus(result)
      : command === "payment"
        ? renderHypePaymentStatus(result)
        : command === "membership"
          ? renderHypeMembershipStatus(result)
          : renderHypeOperatingStatus(result, { nextOnly: command === "next" }),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: command === "booking"
      ? hypeBookingButtons(env, result)
      : command === "payment"
        ? hypePaymentButtons(env, result)
        : command === "membership"
          ? hypeMembershipButtons(env, result)
          : hypeStatusButtons(env, result),
  }, env);

  const continuity = await recordHypeContinuity({
    binding: env.HYPE_CONTEXT_WRITER,
    telegramUserId,
    command,
    customerMessage: clean(message.text || ""),
    projection: result,
  });

  return {
    handled: true,
    flow: command === "next"
      ? "hype_operating_next"
      : command === "booking"
        ? "hype_operating_booking"
        : command === "payment"
          ? "hype_operating_payment"
          : command === "membership"
            ? "hype_operating_membership"
            : "hype_operating_status",
    ok: true,
    readiness: clean(result.readiness || result.state),
    continuity_recorded: continuity.ok === true,
    continuity_state: continuity.state,
    telegram,
  };
}

function parseHypeOwnerHandoffTransition(value) {
  const text = clean(value);
  const match = /^\/(case-ack|case-review|case-resolve|case-notified)(?:@\w+)?\s+(HYPE-(?:PER|KENJI)-\d{14}-[a-f0-9]{8})(?:\s+([a-z0-9_]{3,80}))?$/i.exec(text);
  if (!match) return null;
  const stateByCommand = {
    "case-ack": "acknowledged",
    "case-review": "reviewing",
    "case-resolve": "resolved",
    "case-notified": "customer_notified",
  };
  return {
    command: match[1].toLowerCase(),
    state: stateByCommand[match[1].toLowerCase()],
    handoffId: match[2],
    outcomeCode: clean(match[3]).toLowerCase(),
  };
}

async function handleHypeOwnerHandoffTransition({ chatId, telegramUserId, state, handoffId, outcomeCode = "" }, env) {
  const owner = await verifyHypeOwnerTelegram(telegramUserId, env);
  if (!owner.ok) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: owner.reason === "owner_verification_unavailable"
        ? "ยังตรวจสิทธิ์ Owner ไม่ได้ครับ จึงไม่เปลี่ยนสถานะเคส"
        : "คำสั่งเปลี่ยนสถานะเคสใช้ได้เฉพาะ Per · Owner Mode ครับ",
      disable_web_page_preview: true,
    }, env);
    return {
      handled: true,
      flow: "hype_owner_handoff_transition",
      ok: false,
      code_status: owner.reason || "owner_required",
      telegram,
    };
  }

  const binding = env.HYPE_CONTEXT_WRITER || env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ระบบ handoff state ยังไม่พร้อมครับ จึงยังไม่เขียนสถานะแทน",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "hype_owner_handoff_transition", ok: false, code_status: "handoff_status_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "transition",
        handoff_id: handoffId,
        state,
        actor_role: "owner",
        ...(outcomeCode ? { recovery_outcome_code: outcomeCode } : {}),
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: status === 409
        ? result?.error === "recovery_terminal_outcome_required"
          ? [
              "เคส Recovery ต้องระบุ outcome ก่อนปิดครับ",
              Array.isArray(result?.allowed_outcomes) && result.allowed_outcomes.length
                ? `ใช้ /case-resolve ${handoffId} <outcome> · ตัวเลือก: ${result.allowed_outcomes.join(", ")}`
                : "กรุณาเลือก outcome ที่ตรงกับผลตรวจจริง",
            ].join("\n")
          : `เปลี่ยนสถานะเคสไม่ได้ครับ · current: ${clean(result?.current_state) || "unknown"} → requested: ${clean(result?.requested_state) || state}`
        : "เขียนสถานะเคสไม่สำเร็จครับ ระบบจะคง state เดิมไว้",
      disable_web_page_preview: true,
    }, env);
    return {
      handled: true,
      flow: "hype_owner_handoff_transition",
      ok: false,
      code_status: clean(result?.error || "handoff_transition_failed"),
      telegram,
    };
  }

  const labels = {
    acknowledged: "รับทราบเคสแล้ว",
    reviewing: "กำลังตรวจสอบ",
    resolved: "แก้ไขแล้ว · ยังไม่ถือว่าแจ้งลูกค้า",
    customer_notified: "แก้ไขแล้วและแจ้งลูกค้าแล้ว",
  };
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: [
      "<b>HYPE · CASE UPDATED</b>",
      `<b>Reference:</b> <code>${escapeHtml(handoffId)}</code>`,
      `<b>Status:</b> ${escapeHtml(labels[state] || state)}`,
      ...(result.recovery_case
        ? [
            `<b>Recovery:</b> ${escapeHtml(clean(result.recovery_case.domain) || "unclassified")}`,
            `<b>Outcome:</b> ${escapeHtml(clean(result.recovery_case.outcome_label) || clean(result.recovery_case.outcome_code) || "-")}`,
          ]
        : []),
      "",
      "อัปเดตเฉพาะ handoff/recovery case state · ไม่เปลี่ยน Payment / Job / Membership truth และไม่เปลี่ยน Order truth",
    ].join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);

  return {
    handled: true,
    flow: "hype_owner_handoff_transition",
    ok: true,
    code_status: state,
    handoff_id: handoffId,
    telegram,
  };
}

function parseHypeOperatingCommand(value) {
  const text = clean(value);
  const normalized = text.toLowerCase();
  if (
    /^\/kenji(?:@\w+)?$/i.test(text)
    || ["คุยกับเคนจิ", "ขอคุยกับเคนจิ", "ส่งต่อให้เคนจิ", "ส่งให้เคนจิ", "คุยต่อกับเคนจิ"].includes(normalized)
  ) return "handoff_kenji";
  if (
    /^\/(?:human|handoff)(?:@\w+)?$/i.test(text)
    || ["คุยกับเปอร์", "ขอคุยกับเปอร์", "ส่งต่อให้เปอร์", "ส่งให้เปอร์", "ขอคุยกับคน", "คุยกับทีม", "ส่งต่อให้ทีม"].includes(normalized)
  ) return "handoff_per";
  if (
    /^\/(?:owner|today|per)(?:@\w+)?$/i.test(text)
    || [
      "วันนี้มีอะไรต้องดูบ้าง",
      "วันนี้มีอะไรให้ดูบ้าง",
      "มีอะไรต้องดูบ้าง",
      "สรุปงานวันนี้",
      "สรุปวันนี้",
      "owner summary",
      "owner mode",
    ].includes(normalized)
  ) return "owner_summary";
  if (
    /^\/(?:submit|execute)(?:@\w+)?$/i.test(text)
    || ["ส่ง draft", "ส่งดราฟต์", "ส่งรายการนี้", "ดำเนินการ draft", "ดำเนินการดราฟต์", "ส่งต่อรายการนี้"].includes(normalized)
  ) return "transaction_submit";
  if (
    /^\/(?:progress|draftstatus)(?:@\w+)?$/i.test(text)
    || ["สถานะ draft", "สถานะดราฟต์", "เช็ก draft", "เช็กดราฟต์", "รายการนี้ถึงไหนแล้ว"].includes(normalized)
  ) return "transaction_progress";
  if (/^\/orders?(?:@\w+)?(?:\s+.+)?$/i.test(text) || ["ออเดอร์ของฉัน", "ออร์เดอร์ของฉัน", "คำสั่งซื้อของฉัน", "mmd shop orders"].includes(normalized)) return "orders";
  if (/^\/hall(?:@\w+)?$/i.test(text) || ["เปิด hall", "เลือกมุมมอง", "ดู hall"].includes(normalized)) return "hall";
  if (/^\/(?:mms-options|therapists)(?:@\w+)?$/i.test(text) || ["mms options", "ตัวเลือก therapist", "หา therapist"].includes(normalized)) return "mms_options";
  if (/^\/(?:support|recovery)(?:@\w+)?(?:\s+.+)?$/i.test(text) || ["แจ้งปัญหา", "ร้องเรียน", "งานมีปัญหา", "บริการมีปัญหา"].includes(normalized)) return "recovery";
  if (/^\/(?:case|handoff-status)(?:@\w+)?$/i.test(text) || ["ตามเคส", "สถานะเคส", "ทีมรับเรื่องแล้วไหม"].includes(normalized)) return "handoff_status";
  if (/^\/status(?:@\w+)?$/i.test(text) || ["สถานะ", "เช็กสถานะ", "ดูสถานะ"].includes(normalized)) return "status";
  if (/^\/membership(?:@\w+)?$/i.test(text) || ["สมาชิก", "สถานะสมาชิก", "เช็กสมาชิก", "เช็คสมาชิก"].includes(normalized)) return "membership";
  if (/^\/next(?:@\w+)?$/i.test(text) || ["ต้องทำอะไรต่อ", "ทำอะไรต่อ", "ขั้นตอนต่อไป"].includes(normalized)) return "next";
  if (/^\/booking(?:@\w+)?$/i.test(text) || ["การจอง", "เช็กการจอง", "เช็กงาน", "งานของฉัน"].includes(normalized)) return "booking";
  if (
    /^\/(?:payment|pay)(?:@\w+)?$/i.test(text)
    || [
      "การชำระเงิน",
      "เช็กการชำระเงิน",
      "เช็กยอด",
      "ยอดคงเหลือ",
      "จ่ายแล้วไหม",
      "ชำระแล้วไหม",
      "สลิปถึงยัง",
      "สลิปถึงไหม",
      "เหลือจ่ายเท่าไหร่",
      "เหลือเท่าไหร่",
    ].includes(normalized)
  ) return "payment";
  if (/^\/points?(?:@\w+)?$/i.test(text) || ["แต้ม", "คะแนน", "ดูคะแนน", "ดูแต้ม"].includes(normalized)) return "points";
  if (/^\/coupons?(?:@\w+)?$/i.test(text) || ["คูปอง", "ดูคูปอง", "คูปองของฉัน"].includes(normalized)) return "coupons";
  if (/^\/careback(?:@\w+)?$/i.test(text) || ["care back", "careback", "โปร 6 ปี", "โปรโมชัน 6 ปี"].includes(normalized)) return "careback";
  if (/^\/(?:help|commands)(?:@\w+)?$/i.test(text) || ["ช่วยอะไรได้บ้าง", "hype ช่วยอะไรได้บ้าง", "คำสั่ง", "ดูคำสั่ง", "commands"].includes(normalized)) return "help";
  return "";
}

function sharedCapabilityToHypeCommand(capability, text = "") {
  if (capability === "shop_orders") return "orders";
  if (capability === "mms_therapist_options") return "mms_options";
  if (capability === "service_recovery") return "recovery";
  if (capability === "closed_loop_handoff") return "handoff_status";
  if (capability === "hall_model_discovery") return "hall";
  if (capability === "care_back_coupon") return "careback";
  if (capability === "points_coupon_balance") {
    return /(?:coupon|คูปอง|voucher)/i.test(String(text || "")) ? "coupons" : "points";
  }
  return "";
}

async function handleHypeSupervisedExecution({ chatId, telegramUserId, operation }, env, binding) {
  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/transaction-execute", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation,
        telegram_user_id: telegramUserId,
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const missing = Array.isArray(result?.missing_fields) ? result.missing_fields : [];
    const text = result?.state === "draft_incomplete"
      ? [
          "Transaction Draft ยังไม่ครบครับ",
          missing.length ? `ยังขาด: ${missing.join(", ")}` : "กรุณาส่งข้อมูลที่ขาดให้ HYPE ก่อน",
          "",
          "ผมจะไม่ execute รายการที่ข้อมูลยังไม่ครบครับ",
        ].join("\n")
      : result?.state === "connect_required" || result?.state === "line_identity_required"
        ? "ต้องเชื่อม MY MMD / LINE identity ให้ครบก่อน ผมจึงจะทำ supervised execution ได้ครับ"
        : "Supervised Execution ยังทำต่อไม่ได้ครับ ผมเก็บ draft เดิมไว้และจะไม่สร้าง business truth แทนระบบ";
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
      reply_markup: result?.state === "connect_required" || result?.state === "line_identity_required"
        ? hypeConnectButtons(env)
        : undefined,
    }, env);
    return {
      handled: true,
      flow: "hype_supervised_execution",
      ok: false,
      code_status: clean(result?.state || result?.error || "execution_unavailable"),
      telegram,
    };
  }

  let alert = null;
  if (operation === "execute" && result.replayed !== true && result.ops_alert) {
    try {
      alert = await telegramNotify({
        flow: clean(result.ops_alert.flow || "alerts"),
        text: renderHypeExecutionOperatorAlert(result),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }, env);
    } catch {
      alert = { ok: false, error: "execution_alert_failed" };
    }
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: renderHypeExecutionCustomer(result, operation),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypeExecutionButtons(env, result),
  }, env);

  return {
    handled: true,
    flow: operation === "status" ? "hype_supervised_execution_status" : "hype_supervised_execution",
    ok: telegram?.ok === true,
    code_status: clean(result.state || result.execution?.status || "execution_recorded"),
    execution_id: clean(result.execution?.execution_id),
    mode: clean(result.mode || result.execution?.mode),
    replayed: result.replayed === true,
    operator_notified: alert?.ok === true,
    telegram,
  };
}

function renderHypeExecutionCustomer(result = {}, operation = "execute") {
  const receipt = result.execution || {};
  const status = clean(receipt.status || result.state);
  const mode = clean(receipt.mode || result.mode);
  const label = ({
    booking: "Booking",
    payment_proof: "Payment Proof",
    renewal: "Membership Renewal",
    mms: "MMS Pre-booking",
  })[mode] || "Transaction";
  const lines = [`<b>HYPE · P6 ${escapeHtml(label)}</b>`];

  if (operation === "status") {
    if (!receipt.execution_id) {
      lines.push("", "Draft ยังไม่มี supervised execution receipt ครับ");
    } else {
      lines.push("", `<b>Status:</b> ${escapeHtml(status || "unknown")}`);
      lines.push(`<b>Execution:</b> <code>${escapeHtml(clean(receipt.execution_id))}</code>`);
      if (clean(receipt.canonical_ref)) lines.push(`<b>Canonical ref:</b> <code>${escapeHtml(clean(receipt.canonical_ref))}</code>`);

      const observed = result.authority_observation || {};
      if (clean(observed.source)) {
        lines.push("");
        lines.push("<b>Canonical observation</b>");
        lines.push(`• Source: ${escapeHtml(clean(observed.source))}`);
        if (clean(observed.state)) lines.push(`• State: ${escapeHtml(clean(observed.state))}`);
        if (observed.paid === true) lines.push("• Payment: paid ✅");
        else if (observed.review_required === true) lines.push("• Payment: review required");
        if (clean(observed.membership_level)) lines.push(`• Membership: ${escapeHtml(clean(observed.membership_level))}`);
        if (clean(observed.lifecycle)) lines.push(`• Lifecycle: ${escapeHtml(clean(observed.lifecycle))}`);
        if (clean(observed.active_through)) lines.push(`• Active through: ${escapeHtml(clean(observed.active_through))}`);
        if (observed.exact_correlation === true) {
          lines.push("• Correlation: Booking Request → Job ตรงกันแบบ exact");
          if (clean(observed.session_id)) lines.push(`• Session: <code>${escapeHtml(clean(observed.session_id))}</code>`);
          if (clean(observed.job_id)) lines.push(`• Job: <code>${escapeHtml(clean(observed.job_id))}</code>`);
          if (clean(observed.job_state)) lines.push(`• Job state: ${escapeHtml(clean(observed.job_state))}`);
        } else if (clean(observed.correlation_scope)) {
          lines.push(`• Correlation: ${escapeHtml(clean(observed.correlation_scope))}`);
        }
        if (observed.final_confirmation_observed === true) {
          lines.push("• Final confirmation: พบ explicit canonical Job state แล้ว");
        } else {
          lines.push("• Final confirmation: ยังไม่ถือว่ายืนยันจาก observation นี้");
        }
      }
    }
  } else {
    lines.push("");
    lines.push(escapeHtml(clean(result.customer_message) || executionStatusMessage(status)));
    if (result.replayed === true) lines.push("คำสั่งนี้ถูกทำไว้แล้วครับ ระบบคืน receipt เดิมและไม่สร้างรายการซ้ำ");
    if (clean(receipt.execution_id)) lines.push(`<b>Execution:</b> <code>${escapeHtml(clean(receipt.execution_id))}</code>`);
    if (clean(receipt.canonical_ref)) lines.push(`<b>Canonical ref:</b> <code>${escapeHtml(clean(receipt.canonical_ref))}</code>`);
  }

  lines.push("");
  lines.push("HYPE ทำได้เฉพาะ supervised low-risk step — final confirmation/payment/membership/assignment ยังเป็นของ canonical authority ครับ");
  return lines.join("\n").slice(0, 3900);
}

function executionStatusMessage(status) {
  return ({
    materialized: "สร้าง canonical request/pre-booking ระดับ draft แล้วครับ",
    queued: "ส่ง supervised intent เข้า queue แล้วครับ",
    customer_action_required: "เตรียม canonical handoff แล้วครับ ขั้นต่อไปต้องให้คุณเปิดหน้ารายการจริง",
    review_required: "รายการนี้ต้องให้ MMD/canonical authority ตรวจต่อครับ",
    execution_recorded: "มี execution receipt ของรายการนี้แล้วครับ",
    draft_ready: "Draft พร้อม แต่ยังไม่ได้ execute ครับ",
  })[status] || "อัปเดต supervised execution แล้วครับ";
}

function hypeExecutionButtons(env, result = {}) {
  const rows = [];
  const href = clean(result.execution?.canonical_href);
  if (href) rows.push([{ text: "เปิดรายการในระบบจริง", url: publicUrl(env, href) }]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

function renderHypeExecutionOperatorAlert(result = {}) {
  const receipt = result.execution || {};
  const alert = result.ops_alert || {};
  return [
    `⚙️ <b>${escapeHtml(clean(alert.title) || "HYPE P6 · SUPERVISED EXECUTION")}</b>`,
    `<b>Mode:</b> ${escapeHtml(clean(receipt.mode || result.mode) || "-")}`,
    `<b>Status:</b> ${escapeHtml(clean(receipt.status || result.state) || "-")}`,
    clean(receipt.execution_id) ? `<b>Execution:</b> <code>${escapeHtml(clean(receipt.execution_id))}</code>` : "",
    clean(receipt.canonical_ref) ? `<b>Ref:</b> <code>${escapeHtml(clean(receipt.canonical_ref))}</code>` : "",
    Array.isArray(alert.blockers) && alert.blockers.length ? `<b>Blockers:</b> ${escapeHtml(alert.blockers.join(", "))}` : "",
    "",
    "Protected final action remains pending canonical authority.",
  ].filter(Boolean).join("\n").slice(0, 3500);
}

async function handleHypeCustomerHandoff({ message, chatId, telegramUserId, target, command }, env, binding) {
  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        target,
        command: command === "recovery" ? "recovery" : target === "kenji" ? "kenji" : "human",
        reason: command === "recovery"
          ? "customer_service_recovery"
          : target === "kenji"
            ? "customer_requested_kenji"
            : "customer_requested_per",
        customer_message: clean(message.text || "").slice(0, 500),
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (status === 404 && result?.state === "connect_required") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: [
        "ผมยังส่งต่อพร้อมประวัติไม่ได้ครับ เพราะ Telegram นี้ยังไม่ผูกกับ Canonical Client",
        "",
        "เปิด MY MMD → Connect Telegram ก่อน แล้วกลับมาพิมพ์คำสั่งส่งต่ออีกครั้งครับ",
      ].join("\n"),
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_supervised_handoff", ok: false, code_status: "connect_required", telegram };
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ตอนนี้ HYPE เตรียม context สำหรับส่งต่อไม่สำเร็จครับ ผมจะไม่ส่งเคสแบบข้อมูลขาด กรุณาเปิด LINE Official เพื่อติดต่อ MMD โดยตรงครับ",
      disable_web_page_preview: true,
      reply_markup: hypeHandoffButtons(env, target),
    }, env);
    return { handled: true, flow: "hype_supervised_handoff", ok: false, code_status: "handoff_context_unavailable", telegram };
  }

  let alert = null;
  try {
    alert = await telegramNotify({
      flow: "human_handoff",
      text: renderHypeHandoffOperatorAlert(result),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }, env);
    if (alert?.ok === true) {
      await markHypeHandoffSent(binding, result.handoff_id);
    }
  } catch {
    alert = { ok: false, error: "handoff_notify_failed" };
  }

  const lineReady = result.line_continuity_ready === true;
  const destination = target === "kenji" ? "Kenji" : "Per";
  const lines = [
    `ส่งต่อให้ ${destination} แล้วครับ`,
    "",
    lineReady
      ? "ผมบันทึก context จาก HYPE เข้า Conversation Matrix เดียวกับที่ Kenji ใช้แล้ว คุณไม่ต้องเริ่มเล่าเรื่องใหม่ครับ"
      : "ผมเก็บ canonical context ของเคสไว้แล้ว แต่ LINE identity ยังไม่พร้อมสำหรับ cross-channel resume อัตโนมัติครับ",
    target === "kenji"
      ? "เปิด LINE Official แล้วพิมพ์ต่อจากเรื่องเดิมได้เลย Kenji จะ refresh สถานะจริงก่อนตอบหรือทำขั้นตอนถัดไปครับ"
      : alert?.ok === true
        ? "HYPE Ops แจ้ง Per พร้อม context ล่าสุดแล้วครับ ถ้าต้องส่งข้อความเพิ่ม ใช้ LINE Official ได้โดยไม่ต้องเริ่มอธิบายสถานะระบบใหม่ครับ"
        : "Context ถูกเตรียมไว้แล้ว แต่ HYPE ยังยืนยันการส่ง Alert ถึง Per ไม่ได้ กรุณาเปิด LINE Official เพื่อให้ทีมรับช่วงต่อครับ",
    "",
    ...recoveryHandoffCustomerPlainLines(result.recovery_correlation),
    `Reference: ${clean(result.handoff_id)}`,
  ];

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: lines.join("\n"),
    disable_web_page_preview: true,
    reply_markup: hypeHandoffButtons(env, target, result),
  }, env);

  return {
    handled: true,
    flow: "hype_supervised_handoff",
    ok: target === "kenji" ? lineReady : alert?.ok === true,
    code_status: target === "kenji"
      ? (lineReady ? "kenji_context_ready" : "kenji_context_without_line_link")
      : (alert?.ok === true ? "per_notified_with_context" : "per_context_ready_notify_unconfirmed"),
    target,
    handoff_id: clean(result.handoff_id),
    line_continuity_ready: lineReady,
    operator_notified: alert?.ok === true,
    telegram,
  };
}

function recoveryHandoffCustomerPlainLines(correlation = {}) {
  if (!correlation || typeof correlation !== "object") return [];
  const domain = clean(correlation.domain).toLowerCase();

  if (domain === "mmd_shop") {
    if (correlation.correlated === true) {
      return [
        "Order: " + clean(correlation.order_id),
        "Payment: " + (clean(correlation.payment_status) || "unknown") + " · Fulfillment: " + (clean(correlation.fulfillment_state) || "unknown"),
        "Order / Payment / Fulfillment ถูกผูกไว้กับ Case Reference นี้แล้วครับ ไม่ต้องเล่าข้อมูลเดิมซ้ำ",
      ];
    }
    if (correlation.state === "ambiguous") {
      return [
        "พบมากกว่า 1 Order ที่เป็นไปได้ครับ เคสถูกเปิดไว้แล้ว แต่ HYPE จะไม่เดาว่าเป็น Order ไหน",
        "เลือก Order ของเคสนี้จากปุ่มด้านล่างได้เลยครับ ระบบจะ re-check ownership ก่อนผูกเข้ากับ Case เดิม",
      ];
    }
  }

  if (domain === "booking") {
    if (correlation.correlated === true) {
      return [
        "Booking Ref: " + (clean(correlation.booking_ref) || "-"),
        ...((clean(correlation.session_id) || clean(correlation.job_id))
          ? ["Session: " + (clean(correlation.session_id) || "pending") + " · Job: " + (clean(correlation.job_id) || "pending")]
          : []),
        "Booking state: " + (clean(correlation.job_state) || clean(correlation.session_state) || clean(correlation.state) || "unknown"),
        "Booking / Job context ถูกผูกไว้กับ Case Reference นี้แล้วครับ ไม่ต้องเล่าข้อมูลเดิมซ้ำ",
      ];
    }
    if (correlation.state === "ambiguous") {
      return [
        "พบ Booking Request ที่เป็นของคุณ " + Number(correlation.candidate_count || 0) + " รายการครับ เคสถูกเปิดไว้แล้ว แต่ HYPE จะไม่เดาว่าเป็น Booking / Job ไหน",
        "เลือก Booking ของเคสนี้จากปุ่มด้านล่างได้เลยครับ ระบบจะ re-check canonical ownership ก่อนผูกเข้ากับ Case เดิม",
      ];
    }
  }

  if (domain === "mms") {
    if (correlation.correlated === true) {
      return [
        "MMS Pre-booking: " + (clean(correlation.prebooking_id) || "-"),
        "MMS state: " + (clean(correlation.prebooking_status) || clean(correlation.state) || "unknown"),
        ...((clean(correlation.service_date) || clean(correlation.service_time))
          ? ["Schedule: " + (clean(correlation.service_date) || "-") + (clean(correlation.service_time) ? " · " + clean(correlation.service_time) : "")]
          : []),
        ...(clean(correlation.zone) ? ["Zone: " + clean(correlation.zone)] : []),
        "MMS context ถูกผูกไว้กับ Case Reference นี้แล้วครับ ไม่ต้องเล่าข้อมูลเดิมซ้ำ",
      ];
    }
    if (correlation.state === "ambiguous") {
      return [
        "พบ MMS Pre-booking ที่เป็นของคุณ " + Number(correlation.candidate_count || 0) + " รายการครับ เคสถูกเปิดไว้แล้ว แต่ HYPE จะไม่เดาว่าเป็นรายการไหน",
        "เลือก Pre-booking ของเคสนี้จากปุ่มด้านล่างได้เลยครับ ระบบจะ re-check canonical ownership ก่อนผูกเข้ากับ Case เดิม",
      ];
    }
  }

  return [];
}

async function recordHypeContinuity({ binding, telegramUserId, command, customerMessage, projection }) {
  if (!binding?.fetch) return { ok: false, state: "context_writer_unavailable" };
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/continuity", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        command,
        customer_message: clean(customerMessage).slice(0, 500),
        projection,
      }),
    }));
    const body = await response.json().catch(() => null);
    return { ok: response.ok && body?.ok === true, state: clean(body?.state) };
  } catch {
    return { ok: false, state: "continuity_unavailable" };
  }
}

function renderHypeHandoffOperatorAlert(result = {}) {
  const target = result.target === "kenji" ? "KENJI" : "PER";
  const summary = clean(result.operator_summary).slice(0, 2200);
  const recoveryCase = result.recovery_case || {};
  const recoveryDomain = clean(recoveryCase.domain);
  const terminalOutcomes = recoveryDomain
    ? recoveryOutcomeCodesForDomain(recoveryDomain, { terminal: true })
    : [];
  return [
    `🤝 <b>HYPE → ${target} HANDOFF</b>`,
    `<b>Reference:</b> <code>${escapeHtml(clean(result.handoff_id) || "-")}</code>`,
    `<b>Client:</b> ${escapeHtml(clean(result.display_name) || "Canonical Client")}`,
    `<b>Cross-channel continuity:</b> ${result.line_continuity_ready === true ? "READY" : "LINE LINK MISSING"}`,
    ...(recoveryDomain
      ? [
          `<b>Recovery domain:</b> ${escapeHtml(recoveryDomain)}`,
          `<b>Outcome:</b> ${escapeHtml(clean(recoveryCase.outcome_label) || clean(recoveryCase.outcome_code) || "รับเคสแล้ว")}`,
        ]
      : []),
    "",
    escapeHtml(summary),
    ...renderRecoveryCorrelationOpsLines(result.recovery_correlation, result.handoff_id),
    "",
    "<b>Owner controls:</b>",
    `<code>/case-ack ${escapeHtml(clean(result.handoff_id) || "-")}</code>`,
    `<code>/case-review ${escapeHtml(clean(result.handoff_id) || "-")}</code>`,
    ...(recoveryDomain && terminalOutcomes.length
      ? [
          `<code>/case-resolve ${escapeHtml(clean(result.handoff_id) || "-")} &lt;outcome&gt;</code>`,
          `Terminal outcomes: ${escapeHtml(terminalOutcomes.join(", "))}`,
        ]
      : [`<code>/case-resolve ${escapeHtml(clean(result.handoff_id) || "-")}</code>`]),
    `<code>/case-notified ${escapeHtml(clean(result.handoff_id) || "-")}</code>`,
    "",
    "<b>Rule:</b> Case state/outcome is recovery workflow metadata only · refresh canonical truth before protected action",
  ].join("\n").slice(0, 3900);
}


function renderRecoveryCorrelationOpsLines(correlation = {}, handoffId = "") {
  if (!correlation || typeof correlation !== "object") return [];
  const domain = clean(correlation.domain).toLowerCase();
  const caseRef = clean(correlation.case_ref || handoffId) || "-";

  if (domain === "mmd_shop") {
    if (correlation.correlated === true) {
      return [
        "",
        "<b>Shop recovery correlation</b>",
        `Order: <code>${escapeHtml(clean(correlation.order_id))}</code>`,
        `Payment: ${escapeHtml(clean(correlation.payment_status) || "unknown")}`,
        `Fulfillment: ${escapeHtml(clean(correlation.fulfillment_state) || "unknown")}`,
        `Case: <code>${escapeHtml(caseRef)}</code>`,
      ];
    }
    if (correlation.state === "ambiguous") {
      return [
        "",
        `<b>Shop recovery:</b> รอลูกค้าเลือก 1 จาก ${Number(correlation.candidate_count || 0)} Order ที่เป็นของลูกค้า`,
        "HYPE ไม่เลือก Order แทนลูกค้า",
      ];
    }
  }

  if (domain === "booking" && correlation.correlated === true) {
    return [
      "",
      "<b>Booking recovery correlation</b>",
      `Booking Ref: <code>${escapeHtml(clean(correlation.booking_ref) || "-")}</code>`,
      `Session: <code>${escapeHtml(clean(correlation.session_id) || "pending")}</code>`,
      `Job: <code>${escapeHtml(clean(correlation.job_id) || "pending")}</code>`,
      `Job state: ${escapeHtml(clean(correlation.job_state) || clean(correlation.session_state) || clean(correlation.state) || "unknown")}`,
      `Case: <code>${escapeHtml(caseRef)}</code>`,
    ];
  }

  if (domain === "booking" && correlation.state === "ambiguous") {
    return [
      "",
      `<b>Booking recovery:</b> รอลูกค้าเลือก 1 จาก ${Number(correlation.candidate_count || 0)} Booking Request ที่เป็นของลูกค้า`,
      "HYPE ไม่เลือก Booking/Job แทนลูกค้า และ server จะ re-check canonical ownership ก่อน bind",
    ];
  }

  if (domain === "mms" && correlation.correlated === true) {
    return [
      "",
      "<b>MMS recovery correlation</b>",
      `Pre-booking: <code>${escapeHtml(clean(correlation.prebooking_id) || "-")}</code>`,
      `MMS state: ${escapeHtml(clean(correlation.prebooking_status) || clean(correlation.state) || "unknown")}`,
      ...(clean(correlation.service_date) ? [`Schedule: ${escapeHtml(clean(correlation.service_date))}${clean(correlation.service_time) ? ` · ${escapeHtml(clean(correlation.service_time))}` : ""}`] : []),
      ...(clean(correlation.zone) ? [`Zone: ${escapeHtml(clean(correlation.zone))}`] : []),
      `Case: <code>${escapeHtml(caseRef)}</code>`,
    ];
  }

  if (domain === "mms" && correlation.state === "ambiguous") {
    return [
      "",
      `<b>MMS recovery:</b> รอลูกค้าเลือก 1 จาก ${Number(correlation.candidate_count || 0)} Pre-booking ที่เป็นของลูกค้า`,
      "HYPE ไม่เลือก MMS Pre-booking แทนลูกค้า และ server จะ re-check canonical ownership ก่อน bind",
    ];
  }

  return [];
}

function renderRecoveryCorrelationCustomerLines(correlation = {}) {
  if (!correlation || typeof correlation !== "object") return [];
  const domain = clean(correlation.domain).toLowerCase();

  if (domain === "mmd_shop") {
    if (correlation.correlated === true) {
      const lines = [`<b>Order:</b> <code>${escapeHtml(clean(correlation.order_id))}</code>`];
      if (clean(correlation.live_refresh_status) === "fresh") {
        lines.push(`<b>Shop state:</b> payment ${escapeHtml(clean(correlation.payment_status) || "unknown")} · fulfillment ${escapeHtml(clean(correlation.fulfillment_state) || "unknown")}`);
        if (clean(correlation.refreshed_at)) lines.push(`<b>Shop refreshed:</b> ${escapeHtml(formatBangkokDateTime(correlation.refreshed_at))}`);
      } else {
        lines.push("<b>Shop state:</b> ตอนนี้ refresh จาก canonical Shop authority ไม่สำเร็จ จึงไม่ใช้ snapshot เดิมเป็นสถานะปัจจุบัน");
      }
      return lines;
    }
    if (correlation.state === "ambiguous") {
      return [
        `<b>Order:</b> ยังไม่ได้เลือก · มี ${Number(correlation.candidate_count || 0)} รายการที่เป็นไปได้`,
        "เลือกจากปุ่มด้านล่างได้ครับ HYPE จะ re-check ownership ก่อนผูกเข้ากับ Case เดิม",
      ];
    }
  }

  if (domain === "booking" && correlation.correlated === true) {
    const lines = [
      `<b>Booking Ref:</b> <code>${escapeHtml(clean(correlation.booking_ref) || "-")}</code>`,
    ];
    if (clean(correlation.session_id)) lines.push(`<b>Session:</b> <code>${escapeHtml(clean(correlation.session_id))}</code>`);
    if (clean(correlation.job_id)) lines.push(`<b>Job:</b> <code>${escapeHtml(clean(correlation.job_id))}</code>`);
    lines.push(`<b>Booking state:</b> ${escapeHtml(clean(correlation.job_state) || clean(correlation.session_state) || clean(correlation.state) || "unknown")}`);
    if (clean(correlation.live_refresh_status) !== "fresh") {
      lines.push("<b>Booking state:</b> refresh จาก canonical Booking authority ไม่สำเร็จ จึงไม่ใช้ snapshot เดิมเป็นสถานะปัจจุบัน");
    }
    return lines;
  }

  if (domain === "booking" && correlation.state === "ambiguous") {
    return [
      `<b>Booking:</b> ยังไม่ได้เลือก · มี ${Number(correlation.candidate_count || 0)} รายการที่เป็นไปได้`,
      "เลือกจากปุ่มด้านล่างได้ครับ HYPE จะ re-check ว่า Booking Request ยังเป็นของคุณก่อนผูกเข้ากับ Case เดิม",
    ];
  }

  if (domain === "mms" && correlation.correlated === true) {
    const lines = [
      `<b>MMS Pre-booking:</b> <code>${escapeHtml(clean(correlation.prebooking_id) || "-")}</code>`,
      `<b>MMS state:</b> ${escapeHtml(clean(correlation.prebooking_status) || clean(correlation.state) || "unknown")}`,
    ];
    if (clean(correlation.service_date)) {
      lines.push(`<b>Schedule:</b> ${escapeHtml(clean(correlation.service_date))}${clean(correlation.service_time) ? ` · ${escapeHtml(clean(correlation.service_time))}` : ""}`);
    }
    if (clean(correlation.zone)) lines.push(`<b>Zone:</b> ${escapeHtml(clean(correlation.zone))}`);
    if (clean(correlation.live_refresh_status) !== "fresh") {
      lines.push("<b>MMS state:</b> refresh จาก canonical MMS authority ไม่สำเร็จ จึงไม่ใช้ snapshot เดิมเป็นสถานะปัจจุบัน");
    }
    return lines;
  }

  if (domain === "mms" && correlation.state === "ambiguous") {
    return [
      `<b>MMS Pre-booking:</b> ยังไม่ได้เลือก · มี ${Number(correlation.candidate_count || 0)} รายการที่เป็นไปได้`,
      "เลือกจากปุ่มด้านล่างได้ครับ HYPE จะ re-check ว่า Pre-booking ยังเป็นของคุณก่อนผูกเข้ากับ Case เดิม",
    ];
  }

  return [];
}

function renderHypeHandoffStatus(result = {}) {
  const state = clean(result.state || "none").toLowerCase();
  const labels = {
    prepared: "เตรียม context แล้ว",
    sent: "ส่งต่อไปยังทีมแล้ว",
    acknowledged: "ทีมรับทราบเคสแล้ว",
    reviewing: "ทีมกำลังตรวจสอบ",
    resolved: "ทีมบันทึกผล Recovery แล้ว · ยังไม่ยืนยันว่าลูกค้าได้รับแจ้ง",
    customer_notified: "บันทึกผล Recovery และยืนยันว่าแจ้งลูกค้าแล้ว",
    none: "ยังไม่มี handoff ที่กำลังติดตาม",
  };
  const lines = ["<b>HYPE · CASE STATUS</b>", ""];
  if (clean(result.handoff_id)) lines.push(`<b>Reference:</b> <code>${escapeHtml(clean(result.handoff_id))}</code>`);
  if (clean(result.target)) lines.push(`<b>Owner:</b> ${escapeHtml(result.target === "kenji" ? "Kenji" : "Per / MMD Ops")}`);
  lines.push(`<b>Status:</b> ${escapeHtml(labels[state] || state || "unknown")}`);

  if (result.recovery_case) {
    lines.push(`<b>Recovery:</b> ${escapeHtml(clean(result.recovery_case.domain) || "unclassified")}`);
    lines.push(`<b>Outcome:</b> ${escapeHtml(clean(result.recovery_case.outcome_label) || clean(result.recovery_case.outcome_code) || "รับเคสแล้ว")}`);
  }

  lines.push(...renderRecoveryCorrelationCustomerLines(result.recovery_correlation));

  if (clean(result.updated_at)) lines.push(`<b>Updated:</b> ${escapeHtml(formatBangkokDateTime(result.updated_at))}`);
  lines.push("");
  lines.push("Case state/outcome เป็น workflow metadata เท่านั้น; HYPE จะไม่ใช้ outcome นี้แทน Payment / Order / Job / MMS truth ครับ");
  return lines.join("\n");
}

async function markHypeHandoffSent(binding, handoffId) {
  const ref = clean(handoffId);
  if (!binding?.fetch || !ref) return { ok: false };
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/handoff-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        operation: "transition",
        handoff_id: ref,
        state: "sent",
        actor_role: "hype",
      }),
    }));
    const body = await response.json().catch(() => null);
    return { ok: response.ok && body?.ok === true, state: clean(body?.state) };
  } catch {
    return { ok: false };
  }
}

function hypeHandoffButtons(env, target, result = {}) {
  const rows = [];
  const correlation = result?.recovery_correlation || {};
  const domain = clean(correlation.domain).toLowerCase();
  const caseRef = clean(result?.handoff_id || correlation.case_ref);
  const pickerReady = correlation.state === "ambiguous"
    && Array.isArray(correlation.options)
    && /^HYPE-(?:PER|KENJI)-\d{14}-[a-f0-9]{8}$/i.test(caseRef);
  const pickerRevision = Number.isInteger(Number(correlation.picker_revision))
    && Number(correlation.picker_revision) >= 1
    ? Number(correlation.picker_revision)
    : 1;

  if (pickerReady && domain === "mmd_shop") {
    for (const [index, option] of correlation.options.slice(0, 5).entries()) {
      const summary = clean(option.item_summary || "MMD Shop Order").slice(0, 26);
      const rawAmount = option.total_thb;
      const amount = rawAmount === null || rawAmount === undefined || rawAmount === ""
        ? null
        : Number(rawAmount);
      const amountText = Number.isFinite(amount) ? " · ฿" + amount.toLocaleString("en-US") : "";
      const dateText = clean(option.order_date)
        ? formatBangkokDateTime(option.order_date).split(" ").slice(0, 1).join("") + " · "
        : "";
      rows.push([{
        text: (index + 1 + ". " + dateText + summary + amountText).slice(0, 64),
        callback_data: "hrop|" + caseRef + "|" + pickerRevision + "|" + index,
      }]);
    }
  }

  if (pickerReady && domain === "booking") {
    for (const [index, option] of correlation.options.slice(0, 5).entries()) {
      const when = [clean(option.preferred_date), clean(option.preferred_time)].filter(Boolean).join(" ");
      const summary = clean(option.summary || option.selected_model_name || "Booking Request").slice(0, 30);
      const state = clean(option.request_status);
      rows.push([{
        text: (index + 1 + ". " + (when ? when + " · " : "") + summary + (state ? " · " + state : "")).slice(0, 64),
        callback_data: "hrbp|" + caseRef + "|" + pickerRevision + "|" + index,
      }]);
    }
  }

  if (pickerReady && domain === "mms") {
    for (const [index, option] of correlation.options.slice(0, 5).entries()) {
      const when = [clean(option.service_date), clean(option.service_time)].filter(Boolean).join(" ");
      const zone = clean(option.zone);
      const skills = Array.isArray(option.skills) ? option.skills.map((item) => clean(item)).filter(Boolean).slice(0, 2).join(", ") : "";
      const summary = [zone, skills].filter(Boolean).join(" · ") || "MMS Pre-booking";
      rows.push([{
        text: (index + 1 + ". " + (when ? when + " · " : "") + summary).slice(0, 64),
        callback_data: "hrmp|" + caseRef + "|" + pickerRevision + "|" + index,
      }]);
    }
  }

  rows.push([{ text: target === "kenji" ? "คุยต่อกับ Kenji ใน LINE" : "ติดต่อ MMD ทาง LINE", url: "https://lin.ee/xRqsALs" }]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

async function handleHypeOwnerSummary({ message, chatId }, env) {
  const telegramUserId = clean(message.from?.id);
  const owner = await verifyHypeOwnerTelegram(telegramUserId, env);

  if (!owner.ok) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: owner.reason === "owner_verification_unavailable"
        ? "Owner Summary ยังตรวจสิทธิ์ผู้สั่งไม่ได้ครับ จึงไม่เปิดข้อมูล Ops ให้"
        : "คำสั่งนี้ใช้ได้เฉพาะ Per · Owner Mode ครับ",
      disable_web_page_preview: true,
    }, env);
    return {
      handled: true,
      flow: "hype_owner_summary",
      ok: false,
      code_status: owner.reason || "owner_required",
      telegram,
    };
  }

  const binding = env.HYPE_OPERATIONS || env.TELEGRAM_BIND_AUTHORITY;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "Owner Summary ยังอ่านระบบกลางไม่ได้ครับ ผมจะไม่สร้างสรุปจากข้อมูลค้างหรือเดาเอง",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "hype_owner_summary", ok: false, code_status: "operations_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/owner-summary", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: "{}",
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "Owner Summary อ่าน canonical dashboard ไม่สำเร็จครับ ผมจะไม่สรุปแทนด้วยข้อมูลที่ไม่ยืนยัน",
      disable_web_page_preview: true,
    }, env);
    return { handled: true, flow: "hype_owner_summary", ok: false, code_status: "owner_summary_unavailable", telegram };
  }

  const privateTarget = telegramUserId;
  const privateMessage = await sendTelegramMessage({
    chat_id: privateTarget,
    text: renderHypeOwnerSummary(result),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypeOwnerSummaryButtons(env, result),
  }, env);

  if (privateMessage?.ok !== true) {
    const telegram = clean(message.chat?.type).toLowerCase() === "private"
      ? privateMessage
      : await sendTelegramMessage({
          chat_id: chatId,
          text: "ผมตรวจว่าเป็น Per แล้วครับ แต่ยังส่ง Owner Summary เข้า private chat ไม่ได้ กรุณาเปิดแชต @mmdprivebot แล้วกด Start ก่อนครับ",
          disable_web_page_preview: true,
        }, env);
    return {
      handled: true,
      flow: "hype_owner_summary",
      ok: false,
      code_status: "owner_private_delivery_failed",
      telegram,
    };
  }

  if (clean(message.chat?.type).toLowerCase() !== "private") {
    await sendTelegramMessage({
      chat_id: chatId,
      text: "ส่ง Owner Summary ล่าสุดให้ Per ใน private chat แล้วครับ 🔒",
      disable_web_page_preview: true,
    }, env);
  }

  return {
    handled: true,
    flow: "hype_owner_summary",
    ok: true,
    code_status: "owner_summary_delivered_private",
    private_message_id: privateMessage?.result?.message_id || null,
  };
}

async function verifyHypeOwnerTelegram(telegramUserId, env) {
  if (!/^\d{5,20}$/.test(clean(telegramUserId))) {
    return { ok: false, reason: "owner_identity_invalid" };
  }

  const opsChatId = clean(env.TELEGRAM_CHAT_ID || env.TELEGRAM_OPS_CHAT_ID || env.HYPE_CHAT_ID);
  if (!opsChatId) return { ok: false, reason: "owner_verification_unavailable" };

  let member;
  try {
    member = await callTelegramApiForPreviewIntro("getChatMember", {
      chat_id: opsChatId,
      user_id: Number(telegramUserId),
    }, env);
  } catch {
    return { ok: false, reason: "owner_verification_unavailable" };
  }

  const status = clean(member?.result?.status).toLowerCase();
  return status === "creator"
    ? { ok: true, reason: "", status }
    : { ok: false, reason: member?.ok === true ? "owner_required" : "owner_verification_unavailable", status };
}

function renderHypeOwnerSummary(result = {}) {
  const counts = result.counts || {};
  const review = result.review_required || {};
  const calendar = result.calendar || {};
  const jobs = result.jobs || {};
  const alerts = Array.isArray(result.alerts) ? result.alerts : [];
  const clients = result.clients || {};
  const recovery = result.recovery_queue || {};
  const watchNow = Array.isArray(result.what_to_watch_now) ? result.what_to_watch_now : [];
  const actions = Array.isArray(result.next_actions) ? result.next_actions : [];
  const observer = result.observer_health && typeof result.observer_health === "object" ? result.observer_health : {};
  const router = result.telegram_router_health && typeof result.telegram_router_health === "object" ? result.telegram_router_health : {};
  const digest = result.incident_digest && typeof result.incident_digest === "object" ? result.incident_digest : {};
  const stuck = result.stuck_sla_watch && typeof result.stuck_sla_watch === "object" ? result.stuck_sla_watch : {};
  const lines = [
    "<b>HYPE · PER OWNER SUMMARY</b>",
    escapeHtml(clean(result.bangkok_date) || "วันนี้"),
    "",
    `<b>Focus:</b> ${escapeHtml(clean(result.focus?.title) || "ยังไม่มีเรื่องด่วน")}`,
  ];

  if (clean(result.focus?.text)) lines.push(escapeHtml(result.focus.text));
  lines.push("");
  lines.push("<b>REVIEW REQUIRED</b>");
  lines.push(`• Payment Review: ${Number(counts.payment_review || 0)}`);
  lines.push(`• Historical Recovery: ${Number(counts.historical_recovery || 0)}`);
  lines.push(`• Membership: ${Number(counts.membership_review || 0)}`);
  lines.push(`• Jobs / Confirm: ${Number(counts.jobs_need_confirm || 0)}`);
  lines.push(`• Recovery attention: ${Number(counts.recovery_attention || 0)} · overdue: ${Number(counts.recovery_overdue || 0)}`);

  lines.push("");
  lines.push("<b>PAYMENT OBSERVER HEALTH</b>");
  if (observer.available === true) {
    const statusLabel = clean(observer.status).toUpperCase() || "UNKNOWN";
    lines.push(`• Status: ${escapeHtml(statusLabel)}`);
    if (observer.silence_hours !== null && observer.silence_hours !== undefined) lines.push(`• Silence: ${Number(observer.silence_hours || 0).toFixed(1)}h · accepted 24h: ${Number(observer.accepted_last_24h || 0)}`);
    if (observer.held_open !== null && observer.held_open !== undefined) lines.push(`• Held: open ${Number(observer.held_open || 0)} · new 1h ${Number(observer.held_new_1h || 0)}`);
    if (observer.extractor_failures_1h !== null && observer.extractor_failures_1h !== undefined) lines.push(`• Extractor: fail 1h ${Number(observer.extractor_failures_1h || 0)} · consecutive ${Number(observer.extractor_consecutive_failures || 0)}`);
    if (observer.outbox_failed_terminal !== null && observer.outbox_failed_terminal !== undefined) lines.push(`• Outbox: retryable ${Number(observer.outbox_retryable || 0)} · failed_terminal ${Number(observer.outbox_failed_terminal || 0)}`);
    lines.push(`• Membership v4 heartbeat: ${observer.membership_v4_seen_after_deploy === true ? "READY" : "ABSENT"} · real v4 event: ${observer.membership_v4_last_seen_at ? "SEEN" : "WAITING REAL EVENT"}`);
    if (clean(observer.summary)) lines.push("• " + escapeHtml(observer.summary));
  } else {
    lines.push("• Health source unavailable · HYPE จะไม่เดาสถานะ");
  }

  lines.push("");
  lines.push("<b>TELEGRAM ROUTER HEALTH</b>");
  if (router.available === true) {
    lines.push(`• Status: ${escapeHtml((clean(router.status) || "unknown").toUpperCase())} · owner: telegram-worker`);
    lines.push(`• Lanes: configured ${Number(router.counts?.configured || 0)} · partial ${Number(router.counts?.partial || 0)} · unavailable ${Number(router.counts?.unavailable || 0)}`);
    lines.push(`• Legacy direct senders: ${Number(router.counts?.legacy_direct_senders || 0)}`);
    if (Array.isArray(router.causes) && router.causes.length) lines.push("• " + escapeHtml(router.causes.slice(0, 4).join(" · ")));
    if (clean(router.summary)) lines.push("• " + escapeHtml(router.summary));
  } else {
    lines.push("• Router health unavailable · HYPE จะไม่ถือว่า Telegram พร้อม");
  }

  lines.push("");
  lines.push("<b>INCIDENT ROOT-CAUSE DIGEST</b>");
  if (digest.primary && typeof digest.primary === "object") {
    lines.push(`• Status: ${escapeHtml((clean(digest.status) || "unknown").toUpperCase())} · incidents ${Number(digest.incident_count || 0)}`);
    lines.push(`• Likely layer: ${escapeHtml(clean(digest.primary.likely_layer) || "unknown")} · confidence ${escapeHtml(clean(digest.primary.confidence) || "unknown")}`);
    lines.push("• " + escapeHtml(clean(digest.primary.title) || "No active cross-system incident"));
    if (clean(digest.primary.explanation)) lines.push("• " + escapeHtml(digest.primary.explanation));
    if (Array.isArray(digest.primary.evidence) && digest.primary.evidence.length) {
      for (const evidence of digest.primary.evidence.slice(0, 3)) lines.push("  ↳ " + escapeHtml(clean(evidence)));
    }
    if (clean(digest.primary.owner_action?.title)) lines.push("• Owner action: " + escapeHtml(digest.primary.owner_action.title));
  } else {
    lines.push("• Incident digest unavailable · ไม่มีการเดา root cause");
  }

  lines.push("");
  lines.push("<b>STUCK / NEEDS ATTENTION</b>");
  if (stuck.available === true) {
    lines.push(`• Status: ${escapeHtml((clean(stuck.status) || "unknown").toUpperCase())} · overdue ${Number(stuck.counts?.overdue || 0)} · watch ${Number(stuck.counts?.watch || 0)}`);
    if (Number(stuck.counts?.unavailable_sources || 0) > 0) {
      lines.push(`• Sources unavailable: ${Number(stuck.counts.unavailable_sources || 0)} · HYPE จะไม่ถือว่าส่วนที่อ่านไม่ได้เป็นปกติ`);
    }
    const stuckItems = Array.isArray(stuck.items) ? stuck.items.slice(0, 4) : [];
    if (stuckItems.length) {
      for (const item of stuckItems) {
        lines.push(`• ${escapeHtml(compactOwnerText([
          ownerStuckKindLabel(item.kind),
          item.label,
          item.sla_status,
          ownerAgeText(item.age_minutes),
          item.detail,
        ]))}`);
      }
    } else {
      lines.push("• ไม่มีรายการค้างใน SLA window ที่อ่านได้ตอนนี้");
    }
    lines.push("Read-only operational watch · ไม่ยืนยันเงิน สิทธิ์ งาน คูปอง หรือ identity แทน authority ต้นทาง");
  } else {
    lines.push("• Watch source unavailable · HYPE จะไม่เดาว่าไม่มีงานค้าง");
  }

  if (recovery.available === true) {
    lines.push("");
    lines.push("<b>RECOVERY QUEUE · ต้องดูอะไรตอนนี้</b>");
    lines.push(`• Open: ${Number(recovery.open_count || 0)} · Attention: ${Number(recovery.attention_count || 0)} · Unassigned: ${Number(recovery.unassigned_count || 0)} · Overdue: ${Number(recovery.overdue_count || 0)}`);
    lines.push(`• Picker: reselection ${Number(recovery.picker_waiting_reselection_count || 0)} · authority unavailable ${Number(recovery.picker_authority_unavailable_count || 0)} · no candidates ${Number(recovery.picker_no_candidates_count || 0)}`);
    if (watchNow.length) {
      for (const item of watchNow.slice(0, 5)) {
        lines.push(`• ${escapeHtml(compactOwnerText([
          item.client_name,
          item.domain,
          item.state,
          item.sla_status,
          item.assignment_status === "assigned" ? ("รับโดย " + (item.assigned_to || "Operator")) : "ยังไม่มีคนรับ",
          ownerRecoveryPickerLabel(item),
          ownerAgeText(item.since_update_minutes),
          ownerRecoveryAttentionLabel(item.picker_next_attention || item.next_attention),
        ]))}`);
      }
    } else {
      lines.push("• ยังไม่มี Recovery Case ที่เข้า attention window");
    }
    lines.push("Assignment / Picker / SLA เป็น operational metadata เท่านั้น · ไม่เพิ่ม authority และไม่ใช่ Payment / Job / Fulfillment / MMS truth");
  }

  lines.push("");
  lines.push("<b>CALENDAR / JOB</b>");
  lines.push(`• วันนี้: ${Array.isArray(calendar.today_jobs) ? calendar.today_jobs.length : 0} งาน`);
  lines.push(`• พรุ่งนี้: ${Array.isArray(calendar.tomorrow_jobs) ? calendar.tomorrow_jobs.length : 0} งาน`);
  lines.push(`• Reconfirm pending: ${Number(calendar.tomorrow_reconfirm?.pending || 0)} · overdue: ${Number(calendar.tomorrow_reconfirm?.overdue || 0)}`);

  const topJobs = Array.isArray(jobs.items) ? jobs.items.slice(0, 3) : [];
  if (topJobs.length) {
    lines.push("");
    lines.push("<b>งานที่ควรเห็นตอนนี้</b>");
    for (const job of topJobs) {
      lines.push(`• ${escapeHtml(compactOwnerText([
        job.job_id,
        job.model_name,
        job.client_name,
        job.status,
        job.time,
      ]))}`);
    }
  }

  const payments = Array.isArray(review.payment) ? review.payment.slice(0, 3) : [];
  if (payments.length) {
    lines.push("");
    lines.push("<b>Payments รอตรวจ</b>");
    for (const item of payments) {
      lines.push(`• ${escapeHtml(compactOwnerText([
        item.client_name,
        Number(item.amount_thb || 0) > 0 ? formatThb(item.amount_thb) : "",
        item.text,
      ]))}`);
    }
  }

  if (alerts.length) {
    lines.push("");
    lines.push("<b>Alerts / Needs Per</b>");
    for (const item of alerts.slice(0, 3)) {
      lines.push(`• ${escapeHtml(compactOwnerText([item.title, item.text]))}`);
    }
  }

  if (Array.isArray(clients.display_names) && clients.display_names.length) {
    lines.push("");
    lines.push(`<b>Client context:</b> ${escapeHtml(clients.display_names.slice(0, 6).join(", "))}`);
  }

  if (actions.length) {
    lines.push("");
    lines.push("<b>ทำต่อ</b>");
    for (const item of actions.slice(0, 4)) {
      lines.push(`${Number(item.priority || 0) || "•"}. ${escapeHtml(clean(item.label) || "เปิดตรวจ")}`);
    }
  }

  lines.push("");
  lines.push("Read-only summary · เปอร์เป็นผู้ยืนยัน action ที่เปลี่ยน business truth");
  return lines.join("\n").slice(0, 3900);
}

function hypeOwnerSummaryButtons(env, result = {}) {
  const rows = [];
  for (const item of (Array.isArray(result.next_actions) ? result.next_actions : []).slice(0, 4)) {
    const href = clean(item.href);
    if (!/^\/internal\//.test(href)) continue;
    rows.push([{ text: clean(item.label) || "เปิดตรวจ", url: publicUrl(env, href) }]);
  }
  if (!rows.length) rows.push([{ text: "Owner Control Room", url: publicUrl(env, "/internal/admin/control-room") }]);
  return { inline_keyboard: rows };
}

function compactOwnerText(parts) {
  return parts.map((part) => clean(part)).filter(Boolean).join(" · ").slice(0, 360);
}

function ownerAgeText(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  if (minutes < 60) return minutes + "m since update";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m since update";
  return Math.floor(minutes / 1440) + "d " + Math.floor((minutes % 1440) / 60) + "h since update";
}

function ownerStuckKindLabel(value) {
  const key = clean(value).toLowerCase();
  if (key === "payment_proof_pending") return "Payment Proof";
  if (key === "entitlement_notification_incomplete") return "Entitlement notification";
  if (key === "job_confirmation_pending") return "Job confirmation";
  if (key === "recovery_unassigned") return "Recovery unassigned";
  if (key === "coupon_manual_review") return "Coupon manual review";
  if (key === "telegram_bind_unconsumed") return "Telegram bind";
  return "Cross-system watch";
}

function ownerRecoveryPickerLabel(item = {}) {
  const state = clean(item.picker_state).toLowerCase();
  const revision = Number(item.picker_revision);
  const prefix = Number.isInteger(revision) && revision > 0 ? ("Picker r" + revision + " ") : "";
  if (state === "waiting_reselection") return prefix + "รอลูกค้าเลือกใหม่";
  if (state === "authority_unavailable") return prefix + "refresh authority ไม่ได้";
  if (state === "no_candidates") return prefix + "ไม่มี Candidate ปัจจุบัน";
  if (state === "selected") return prefix + "เลือกแล้ว";
  return "";
}

function ownerRecoveryAttentionLabel(value) {
  const key = clean(value).toLowerCase();
  if (key === "acknowledge_case") return "Acknowledge";
  if (key === "start_review") return "Start review";
  if (key === "review_and_update_outcome") return "Review / update outcome";
  if (key === "notify_customer") return "Notify customer";
  if (key === "owner_refresh_picker") return "Owner refresh choices";
  if (key === "inspect_no_current_candidates") return "Inspect no candidates";
  if (key === "wait_customer_reselection") return "Wait customer reselection";
  return "";
}

async function handleHypeShopOrdersCommand({ chatId, telegramUserId, message }, env) {
  const binding = env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ตอนนี้ HYPE ยังอ่าน MMD Shop Orders จากระบบกลางไม่ได้ครับ กรุณาเปิด MY MMD · Orders เพื่อตรวจข้อมูลล่าสุด",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[{ text: "MY MMD · Orders", url: publicUrl(env, "/my-mmd/orders") }]] },
    }, env);
    return { handled: true, flow: "hype_operating_orders_inline", ok: false, code_status: "orders_unavailable", telegram };
  }

  const requestedOrderId = extractHypeShopOrderId(clean(message?.text || message?.caption || ""));
  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/shop-orders", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        ...(requestedOrderId ? { order_id: requestedOrderId } : {}),
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (status === 404 && result?.state === "connect_required") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ยังอ่าน Order ส่วนตัวไม่ได้ครับ กรุณาเชื่อม Telegram กับ MY MMD ก่อน",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: "hype_operating_orders_inline", ok: false, code_status: "connect_required", telegram };
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: result?.state === "review_required"
        ? "Order record มีความกำกวมที่ต้องให้ MMD ตรวจครับ HYPE จะไม่เลือก Order แทน"
        : "ตอนนี้ HYPE อ่าน Order จาก canonical Shop authority ไม่สำเร็จครับ กรุณาเปิด MY MMD · Orders",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[{ text: "MY MMD · Orders", url: publicUrl(env, "/my-mmd/orders") }]] },
    }, env);
    return { handled: true, flow: "hype_operating_orders_inline", ok: false, code_status: clean(result?.state || "orders_unavailable"), telegram };
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: renderHypeShopOrdersInline(result),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: "MY MMD · Orders", url: publicUrl(env, "/my-mmd/orders") }]] },
  }, env);

  return {
    handled: true,
    flow: "hype_operating_orders_inline",
    ok: telegram?.ok === true,
    code_status: result.orders?.length ? "orders_ready" : "no_orders",
    orders_count: Array.isArray(result.orders) ? result.orders.length : 0,
    telegram,
  };
}

function renderHypeShopOrdersInline(result = {}) {
  const orders = Array.isArray(result.orders) ? result.orders.slice(0, 3) : [];
  const lines = ["<b>HYPE · MMD SHOP ORDERS</b>"];
  if (clean(result.display_name)) lines.push(escapeHtml(clean(result.display_name)));
  lines.push("");

  if (!orders.length) {
    lines.push("ยังไม่พบ Order ที่ผูกกับบัญชี MMD นี้ครับ");
  } else {
    for (const order of orders) {
      lines.push(`<b>Order:</b> <code>${escapeHtml(clean(order.order_id) || "-")}</code>`);
      if (clean(order.order_date)) lines.push(`<b>Date:</b> ${escapeHtml(formatDateOnly(order.order_date))}`);
      lines.push(`<b>Order status:</b> ${escapeHtml(clean(order.order_status) || "unknown")}`);
      lines.push(`<b>Payment:</b> ${escapeHtml(clean(order.payment_status) || "unknown")}`);
      lines.push(`<b>Fulfillment:</b> ${escapeHtml(clean(order.fulfillment?.state) || "unknown")}`);
      if (clean(order.fulfillment?.courier)) lines.push(`<b>Courier:</b> ${escapeHtml(clean(order.fulfillment.courier))}`);
      if (clean(order.fulfillment?.tracking_number)) lines.push(`<b>Tracking:</b> <code>${escapeHtml(clean(order.fulfillment.tracking_number))}</code>`);
      if (Number.isFinite(Number(order.total_thb))) lines.push(`<b>Total:</b> ${escapeHtml(formatThb(order.total_thb))}`);
      const itemNames = (Array.isArray(order.items) ? order.items : []).slice(0, 4)
        .map((item) => clean(item.item_name))
        .filter(Boolean);
      if (itemNames.length) lines.push(`<b>Items:</b> ${escapeHtml(itemNames.join(", "))}`);
      lines.push("");
    }
  }

  lines.push("ข้อมูลนี้เป็น bounded read จาก member-owned Shop record เท่านั้น");
  lines.push("HYPE ไม่ mark paid / shipped / delivered / refunded และไม่แก้ fulfillment เองครับ");
  return lines.join("\n").slice(0, 3900);
}

function extractHypeShopOrderId(value) {
  const text = clean(value, 500);
  const patterns = [
    /^\/(?:orders?|support|recovery)(?:@\w+)?\s+([A-Za-z0-9][A-Za-z0-9_-]{3,79})\b/i,
    /(?:order|ออเดอร์|ออร์เดอร์|คำสั่งซื้อ)\s*(?:id|ref|#|เลข)?\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9_-]{3,79})/i,
    /\b(MMD[-_][A-Za-z0-9_-]{3,76})\b/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]) return clean(match[1], 180);
  }
  return "";
}

async function handleHypeMemberWalletCommand({ chatId, telegramUserId, command }, env) {
  const binding = env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ตอนนี้ HYPE ยังอ่าน Member Wallet จากระบบกลางไม่ได้ครับ กรุณาเปิด MY MMD เพื่อตรวจข้อมูลล่าสุด",
      disable_web_page_preview: true,
      reply_markup: hypeCanonicalRouteButtons(env, command),
    }, env);
    return { handled: true, flow: `hype_operating_${command}_inline`, ok: false, code_status: "wallet_unavailable", telegram };
  }

  let result = null;
  let status = 503;
  try {
    const response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/member-wallet", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        scope: command,
      }),
    }));
    status = response.status;
    result = await response.json().catch(() => null);
  } catch {
    result = null;
  }

  if (status === 404 && result?.state === "connect_required") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "ยังอ่านข้อมูลส่วนตัวไม่ได้ครับ กรุณาเชื่อม Telegram กับ MY MMD ก่อน",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: `hype_operating_${command}_inline`, ok: false, code_status: "connect_required", telegram };
  }

  if (status === 409 && result?.state === "line_identity_required") {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: "บัญชี Telegram นี้เชื่อมกับ Client แล้ว แต่ยังไม่มี LINE identity ที่ใช้ยืนยัน Member Wallet ครับ กรุณาเปิด MY MMD ผ่าน LINE ก่อน",
      disable_web_page_preview: true,
      reply_markup: hypeConnectButtons(env),
    }, env);
    return { handled: true, flow: `hype_operating_${command}_inline`, ok: false, code_status: "line_identity_required", telegram };
  }

  if (!(status >= 200 && status < 300 && result?.ok === true)) {
    const telegram = await sendTelegramMessage({
      chat_id: chatId,
      text: result?.state === "review_required"
        ? "Member Wallet มีข้อมูลที่ต้องให้ MMD ตรวจสอบก่อนครับ HYPE จะไม่เดายอดหรือสถานะคูปองให้"
        : "ตอนนี้ HYPE อ่าน Member Wallet จาก canonical authority ไม่สำเร็จครับ กรุณาเปิด MY MMD เพื่อตรวจข้อมูลล่าสุด",
      disable_web_page_preview: true,
      reply_markup: hypeCanonicalRouteButtons(env, command),
    }, env);
    return {
      handled: true,
      flow: `hype_operating_${command}_inline`,
      ok: false,
      code_status: clean(result?.state || "wallet_unavailable"),
      telegram,
    };
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: command === "points"
      ? renderHypePointsInline(result)
      : renderHypeCouponInline(result),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypeCanonicalRouteButtons(env, command),
  }, env);

  return {
    handled: true,
    flow: `hype_operating_${command}_inline`,
    ok: telegram?.ok === true,
    code_status: command === "points"
      ? clean(result.points?.status || "unavailable")
      : clean(result.coupon?.status || "unavailable"),
    telegram,
  };
}

function renderHypePointsInline(result = {}) {
  const points = result.points || {};
  const lines = ["<b>HYPE · POINTS</b>"];
  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");

  if (clean(points.status) === "verified" && Number.isInteger(Number(points.active_points)) && Number(points.active_points) >= 0) {
    lines.push(`<b>Active Points:</b> ${Number(points.active_points).toLocaleString("en-US")} Points`);
    lines.push("<b>Rate:</b> 100 THB = 1 Point");
    lines.push("");
    lines.push("ยอดนี้เป็น bounded read จาก Member Points authority ณ ตอนที่ตรวจครับ");
  } else {
    lines.push("ตอนนี้ยังไม่มียอด Points ที่ canonical source ยืนยันได้ครับ");
    lines.push("HYPE จะไม่ตีความยอดที่ไม่ verified เป็น 0");
  }

  lines.push("");
  lines.push("HYPE อ่านอย่างเดียว · ไม่เพิ่ม ลด ย้อนรายการ หรือแก้ Points Ledger ครับ");
  return lines.join("\n");
}

function renderHypeCouponInline(result = {}) {
  const coupon = result.coupon || {};
  const state = clean(coupon.status).toLowerCase();
  const labels = {
    ready: "พร้อมใช้",
    wish_required: "รอ Birthday Wish",
    verification_required: "รอตรวจสิทธิ์",
    used: "ใช้แล้ว",
    expired: "หมดอายุ",
    revoked: "ถูกระงับ",
    invalid: "ต้องให้ MMD ตรวจสอบ",
    review_required: "ต้องให้ MMD ตรวจสอบ",
    unavailable: "ยังตรวจสอบไม่ได้",
  };
  const lines = ["<b>HYPE · COUPON WALLET</b>"];
  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");
  lines.push(`<b>Status:</b> ${escapeHtml(labels[state] || "ยังตรวจสอบไม่ได้")}`);

  if (state === "ready" && /^[A-HJ-NP-Z2-9]{6}$/.test(clean(coupon.code))) {
    lines.push(`<b>Code:</b> <code>${escapeHtml(clean(coupon.code))}</code>`);
    if (Number.isInteger(Number(coupon.approved_discount_percent)) && Number(coupon.approved_discount_percent) > 0) {
      lines.push(`<b>Approved discount:</b> ${Number(coupon.approved_discount_percent)}%`);
    } else {
      lines.push("<b>Discount:</b> ยืนยันตาม Model / รูปแบบงานเมื่อใช้สิทธิ์");
    }
    if (clean(coupon.expires_at)) lines.push(`<b>Expires:</b> ${escapeHtml(formatDateOnly(coupon.expires_at))}`);
    if (coupon.single_use === true) lines.push("<b>Use:</b> 1 ครั้ง");
  } else if (state === "wish_required") {
    lines.push("ส่ง Birthday Wish ใน CARE BACK ก่อน ระบบจึงจะตรวจขั้นคูปองต่อได้ครับ");
  } else if (state === "verification_required") {
    lines.push("สิทธิ์คูปองยังรอ canonical verification ครับ");
  }

  lines.push("");
  lines.push("HYPE อ่าน Coupon Wallet อย่างเดียว และไม่ activate / reissue / เปลี่ยนส่วนลดเองครับ");
  return lines.join("\n");
}

function renderHypeOperatingStatus(result = {}, { nextOnly = false } = {}) {
  const member = result.membership || {};
  const job = result.job || {};
  const payment = result.payment || {};
  const next = result.next_action || null;
  const lines = ["<b>HYPE · MMD STATUS</b>"];

  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");

  if (!nextOnly) {
    lines.push(`<b>สมาชิก:</b> ${escapeHtml(membershipLabel(member.level))} · ${escapeHtml(lifecycleLabel(member.lifecycle || member.status))}`);
    if (clean(member.expire_at)) lines.push(`<b>Active through:</b> ${escapeHtml(formatDateOnly(member.expire_at))}`);

    if (Number(job.active_count || 0) > 0) {
      lines.push(`<b>งาน:</b> ${Number(job.active_count)} งานกำลังดำเนินการ`);
      if (job.next?.model_name) lines.push(`<b>Model:</b> ${escapeHtml(job.next.model_name)}`);
      if (job.next?.start_at) lines.push(`<b>เวลา:</b> ${escapeHtml(formatBangkokDateTime(job.next.start_at))}`);
    } else {
      lines.push("<b>งาน:</b> ยังไม่มีงานที่กำลังดำเนินการ");
    }

    lines.push(`<b>การชำระ:</b> ${escapeHtml(paymentLabel(payment))}`);
    if (Number(payment.outstanding_amount_thb || 0) > 0) {
      lines.push(`<b>ยอดคงเหลือ:</b> ${escapeHtml(formatThb(payment.outstanding_amount_thb))}`);
    }
    if (Number(payment.credit_balance_thb || 0) > 0) {
      lines.push(`<b>เครดิตที่ยืนยันแล้ว:</b> ${escapeHtml(formatThb(payment.credit_balance_thb))}`);
    }
  }

  lines.push("");
  lines.push(`<b>ขั้นตอนต่อไป:</b> ${escapeHtml(clean(next?.label) || "ยังไม่มี action ที่ต้องทำตอนนี้")}`);
  if (result.state === "partial") {
    lines.push("");
    lines.push("ข้อมูลบางส่วนกำลังรอระบบต้นทาง HYPE จึงแสดงเฉพาะส่วนที่ยืนยันได้ครับ");
  }
  lines.push("");
  lines.push("HYPE อ่านสถานะจากระบบจริงเท่านั้น และจะไม่ mark paid / grant membership / confirm job เองครับ");
  return lines.join("\n");
}

function renderHypeMembershipStatus(result = {}) {
  const member = result.membership || {};
  const next = result.next_action || null;
  const lines = ["<b>HYPE · MEMBERSHIP STATUS</b>"];

  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");
  lines.push(`<b>สถานะ:</b> ${escapeHtml(membershipLabel(member.level))} · ${escapeHtml(lifecycleLabel(member.lifecycle || member.status))}`);

  if (clean(member.expire_at)) {
    lines.push(`<b>Active through:</b> ${escapeHtml(formatDateOnly(member.expire_at))}`);
  }

  if (member.blocked === true) {
    lines.push("<b>Access:</b> ต้องให้ MMD ตรวจสิทธิ์ก่อน · HYPE จะไม่เปิดสิทธิ์แทนระบบ");
  }

  lines.push("");
  lines.push(`<b>ขั้นตอนต่อไป:</b> ${escapeHtml(clean(next?.label) || "ยังไม่มี action เรื่องสมาชิกที่ต้องทำตอนนี้")}`);

  if (result.state === "partial") {
    lines.push("");
    lines.push("ข้อมูลบางส่วนยังรอระบบต้นทาง HYPE จะแสดงเฉพาะสถานะสมาชิกที่ยืนยันได้ครับ");
  }

  lines.push("");
  lines.push("HYPE อ่านจาก Entitlement Resolver เท่านั้น และจะไม่ grant / renew / upgrade สมาชิกเองครับ");
  return lines.join("\n");
}

function hypeMembershipButtons(env, result = {}) {
  const rows = [];
  const next = result.next_action || {};
  if (clean(next.href)) rows.push([{ text: clean(next.label) || "ดำเนินการต่อ", url: publicUrl(env, next.href) }]);
  rows.push([{ text: "Membership", url: publicUrl(env, "/member/membership") }]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

function renderHypePaymentStatus(result = {}) {
  const payment = result.payment || {};
  const job = result.job || {};
  const next = result.next_action || null;
  const lines = ["<b>HYPE · PAYMENT STATUS</b>"];

  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");

  if (payment.paid === true) {
    lines.push("<b>สถานะ:</b> ยืนยันการชำระแล้ว ✅");
  } else if (payment.review_required === true || clean(payment.status).toLowerCase() === "pending_review") {
    lines.push("<b>สถานะ:</b> ได้รับข้อมูลแล้ว · รอตรวจสอบหลักฐาน");
    lines.push("HYPE ยังไม่ถือว่ายอดนี้ชำระสำเร็จจนกว่าระบบ Payment Authority จะยืนยันครับ");
  } else {
    lines.push(`<b>สถานะ:</b> ${escapeHtml(paymentLabel(payment))}`);
  }

  if (Number(payment.outstanding_amount_thb || 0) > 0) {
    lines.push(`<b>ยอดคงเหลือที่ระบบยืนยัน:</b> ${escapeHtml(formatThb(payment.outstanding_amount_thb))}`);
  }
  if (Number(payment.credit_balance_thb || 0) > 0) {
    lines.push(`<b>เครดิตที่ยืนยันแล้ว:</b> ${escapeHtml(formatThb(payment.credit_balance_thb))}`);
  }

  if (Number(job.active_count || 0) > 0 && job.next?.payment_state) {
    lines.push(`<b>สถานะในงานล่าสุด:</b> ${escapeHtml(paymentLabel({ ...payment, status: job.next.payment_state }))}`);
  }

  lines.push("");
  lines.push(`<b>ขั้นตอนต่อไป:</b> ${escapeHtml(clean(next?.label) || paymentNextActionLabel(payment))}`);

  if (result.state === "partial") {
    lines.push("");
    lines.push("ข้อมูลบางส่วนยังรอระบบต้นทาง HYPE จะแสดงเฉพาะสิ่งที่ยืนยันได้ครับ");
  }

  lines.push("");
  lines.push("HYPE อ่านจาก Payment Authority เท่านั้น และจะไม่ mark paid, เดายอด หรือรับรองสลิปเองครับ");
  return lines.join("\n");
}

function paymentNextActionLabel(payment = {}) {
  if (payment.paid === true) return "ยังไม่มี action เรื่องการชำระที่ต้องทำตอนนี้";
  if (payment.review_required === true || clean(payment.status).toLowerCase() === "pending_review") {
    return "รอ MMD ตรวจสอบหลักฐานการชำระเงิน";
  }
  if (Number(payment.outstanding_amount_thb || 0) > 0) return "ดำเนินการชำระยอดคงเหลือ";
  return "เปิด MY MMD เพื่อตรวจสถานะการชำระล่าสุด";
}

function hypePaymentButtons(env, result = {}) {
  const rows = [];
  const next = result.next_action || {};
  if (clean(next.href)) rows.push([{ text: clean(next.label) || "ดำเนินการต่อ", url: publicUrl(env, next.href) }]);
  rows.push([{ text: "MY MMD · Payments", url: publicUrl(env, "/member/payments") }]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

function renderHypeBookingStatus(result = {}) {
  const job = result.job || {};
  const payment = result.payment || {};
  const next = result.next_action || null;
  const lines = ["<b>HYPE · BOOKING STATUS</b>"];
  if (clean(result.display_name)) lines.push(escapeHtml(result.display_name));
  lines.push("");

  if (Number(job.active_count || 0) > 0) {
    lines.push(`<b>งานที่กำลังดำเนินการ:</b> ${Number(job.active_count)} งาน`);
    if (job.next?.status) lines.push(`<b>สถานะงาน:</b> ${escapeHtml(bookingJobLabel(job.next.status))}`);
    if (job.next?.model_name) lines.push(`<b>Model:</b> ${escapeHtml(job.next.model_name)}`);
    if (job.next?.start_at) lines.push(`<b>วันเวลา:</b> ${escapeHtml(formatBangkokDateTime(job.next.start_at))}`);
    if (job.next?.payment_state || payment.status) {
      lines.push(`<b>การชำระ:</b> ${escapeHtml(paymentLabel({ ...payment, status: payment.status || job.next?.payment_state }))}`);
    }
  } else {
    lines.push("ยังไม่มีงานที่กำลังดำเนินการใน snapshot ที่ HYPE ยืนยันได้ครับ");
  }

  lines.push("");
  lines.push(`<b>ขั้นตอนต่อไป:</b> ${escapeHtml(clean(next?.label) || (Number(job.active_count || 0) > 0 ? "รอระบบอัปเดตขั้นตอนถัดไป" : "เริ่ม Booking ใหม่ได้จากปุ่มด้านล่าง"))}`);
  lines.push("");
  lines.push("HYPE แสดงเฉพาะสถานะที่ระบบยืนยันแล้ว และไม่ confirm คิวหรือ assign Model เองครับ");
  return lines.join("\n");
}

function bookingJobLabel(value) {
  const key = clean(value).toLowerCase();
  return ({
    draft: "Draft",
    pending: "กำลังรอตรวจ",
    awaiting_payment: "รอชำระเงิน",
    awaiting_deposit: "รอมัดจำ",
    pending_review: "รอตรวจสอบ",
    confirmed: "ยืนยันแล้ว",
    scheduled: "นัดหมายแล้ว",
    in_progress: "กำลังดำเนินการ",
    completed: "เสร็จสิ้น",
    cancelled: "ยกเลิก",
  })[key] || clean(value) || "กำลังตรวจสอบ";
}

function hypeCanonicalRouteText(command) {
  if (command === "hall") {
    return [
      "<b>HYPE · MODEL / HALL DISCOVERY</b>",
      "",
      "ก่อนดู Model ให้เลือกมุมมองใน Hall ด้วยตัวเองครับ",
      "HYPE จะไม่เดาเพศ/ความสนใจจากชื่อ รูป LINE/Telegram หรือประวัติ และจะไม่ดึง Model ทั้งหมดมาให้",
      "",
      "Hall audience ที่คุณเลือกเองเป็นตัวกำหนดสิ่งที่ระบบอนุญาตให้เห็น",
    ].join("\n");
  }
  if (command === "points") {
    return [
      "<b>HYPE · POINTS</b>",
      "",
      "ยอด Points ที่เป็นทางการอ่านจาก MMD — Points Ledger ผ่าน Member Wallet authority ครับ",
      "ในห้องกลุ่ม HYPE จะไม่แสดง Points balance ส่วนตัว",
      "",
      "เปิดแชตส่วนตัวกับ HYPE เพื่ออ่านยอด verified แบบ bounded หรือกด <b>MY MMD · Points</b> เพื่อดูรายละเอียดครับ",
    ].join("\n");
  }
  if (command === "coupons") {
    return [
      "<b>HYPE · COUPONS</b>",
      "",
      "คูปองที่พร้อมใช้ / ใช้แล้ว / หมดอายุ ให้ยึด Coupon Wallet ใน MY MMD เป็นตัวจริงครับ",
      "ในห้องกลุ่ม HYPE จะไม่แสดง Coupon code หรือสถานะบัญชีส่วนตัว",
      "",
      "เปิดแชตส่วนตัวกับ HYPE เพื่ออ่าน bounded wallet หรือกด <b>MY MMD · Coupons</b> เพื่อดูรายละเอียดครับ",
    ].join("\n");
  }
  return [
    "<b>6 YEARS CARE BACK · PHASE 2</b>",
    "CARE BACK CONTINUES · 1 กันยายน–31 ตุลาคม 2026",
    "",
    "ใช้ policy เดียวกับ Phase 1 และไม่สร้าง claim / coupon / Points bonus ซ้ำครับ",
    "ยืนยันผ่าน LINE/LIFF → MMD ตรวจสถานะและประวัติ → Birthday Wish saved → จึงเปิดคูปองส่วนตัว “ส่วนลดสูงสุด 10%” ตามสิทธิ์ที่ตรวจสอบได้",
  ].join("\n");
}

function hypeCanonicalRouteButtons(env, command) {
  if (command === "hall") {
    return { inline_keyboard: [[{ text: "เลือกมุมมองใน Hall", url: publicUrl(env, "/hall") }]] };
  }
  if (command === "points") {
    return { inline_keyboard: [[{ text: "MY MMD · Points", url: publicUrl(env, "/my-mmd/points") }]] };
  }
  if (command === "coupons") {
    return {
      inline_keyboard: [
        [{ text: "MY MMD · Coupons", url: publicUrl(env, "/my-mmd/coupons") }],
        [{ text: "CARE BACK Phase 2", url: publicUrl(env, "/promotion/6-years-care-back") }],
      ],
    };
  }
  return {
    inline_keyboard: [
      [{ text: "CARE BACK Phase 2 · เช็กสิทธิ์", url: publicUrl(env, "/promotion/6-years-care-back") }],
      [{ text: "MY MMD · Coupons", url: publicUrl(env, "/my-mmd/coupons") }],
    ],
  };
}

function sigilCustomerRequestUrl(env, mode = "search") {
  const base = clean(env.SIGIL_BASE_URL || "https://sigil.mmdbkk.com").replace(/\/+$/, "");
  const url = new URL(base + "/sigil/booking");
  url.searchParams.set("mode", mode === "booking" ? "booking" : "search");
  url.searchParams.set("scope", "private");
  return url.toString();
}

function hypeBookingButtons(env, result = {}) {
  const rows = [];
  const next = result.next_action || {};
  if (clean(next.href)) rows.push([{ text: clean(next.label) || "ดำเนินการต่อ", url: publicUrl(env, next.href) }]);
  rows.push([
    { text: "SIGIL Search", url: sigilCustomerRequestUrl(env, "search") },
    { text: "SIGIL Booking", url: sigilCustomerRequestUrl(env, "booking") },
  ]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  return { inline_keyboard: rows };
}

function configuredMemberGroup(chatId, env) {
  const id = clean(chatId);
  if (!id) return "";
  if (id === clean(env.TELEGRAM_PREVIEW_GROUP_ID || env.TELEGRAM_PREVIEW_CHANNEL_ID)) return "preview";
  if (id === clean(env.TELEGRAM_PREMIUM_GROUP_ID || "-1001668261779")) return "premium";
  if (id === clean(env.TELEGRAM_STANDARD_GROUP_ID || "-1002073919780")) return "standard";
  return "";
}

function hypeMemberGroupCommandText(group) {
  if (group === "preview") {
    return [
      "<b>HYPE · PREVIEW COMMANDS</b>",
      "",
      "ใน Preview ผมจะไม่ดึง Model ทุกคนรวมกันครับ",
      "ผมใช้มุมมองที่ลูกค้าเลือกไว้ใน MMD เท่านั้น: สำหรับผู้หญิง หรือ LGBT+",
      "ถ้ายังไม่เลือก = hold ก่อน ไม่เดาเพศ/ความสนใจ และไม่โชว์ทั้งหมด",
      "",
      "<b>/commands</b> หรือ <b>/help</b> — ดูคู่มือ",
      "<b>/careback</b> — CARE BACK Phase 2",
      "<b>/points</b> — MY MMD · Points",
      "<b>/coupons</b> — MY MMD · Coupon Wallet",
      "",
      "<b>ข้อมูลส่วนตัว</b> เช่น /status, /next, /booking ผมจะพาไปคุยใน private chat เท่านั้นครับ 🔒",
    ].join("\n");
  }

  const label = group === "premium" ? "PREMIUM" : "STANDARD";
  return [
    `<b>HYPE · ${label} GROUP COMMANDS</b>`,
    "",
    "HYPE ใช้งานในกลุ่มนี้ได้ครับ โดยแยกคำสั่งสาธารณะกับข้อมูลส่วนตัวให้ชัดเจน",
    "",
    "<b>ใช้ในกลุ่มได้</b>",
    "<b>/commands</b> หรือ <b>/help</b> — ดูคู่มือคำสั่ง",
    "<b>/points</b> — ไปที่ MY MMD · Points",
    "<b>/coupons</b> — ไปที่ MY MMD · Coupon Wallet",
    "<b>/careback</b> — ดู CARE BACK Phase 2",
    "",
    "<b>ข้อมูลส่วนตัว — HYPE จะพาไปแชตส่วนตัว</b>",
    "<b>/status</b> — สถานะสมาชิก / งาน / การชำระ",
    "<b>/next</b> — ขั้นตอนที่ต้องทำต่อ",
    "<b>/booking</b> — progress งานและการจอง",
    "",
    "<b>SIGIL Search</b> — ให้ MMD ช่วยหา Model โดยต้องมี Budget",
    "<b>SIGIL Booking</b> — มี Model ที่เล็งไว้แล้ว",
    "",
    "HYPE จะไม่แสดงชื่อ Model ของงาน, ยอดชำระ, Points balance, Coupon code หรือสถานะบัญชีส่วนตัวในกลุ่มครับ",
  ].join("\n");
}

function hypeMemberGroupCommandButtons(env, group = "") {
  const rows = [];
  if (group === "preview") {
    rows.push([{ text: "เลือกมุมมองใน Hall", url: publicUrl(env, "/hall") }]);
  }
  rows.push([{ text: "คุยกับ HYPE แบบส่วนตัว", url: `https://t.me/${encodeURIComponent(botUsername(env))}` }]);
  if (group === "standard" || group === "premium") {
    rows.push([
      { text: "🔎 SIGIL Search", url: sigilCustomerRequestUrl(env, "search") },
      { text: "📅 SIGIL Booking", url: sigilCustomerRequestUrl(env, "booking") },
    ]);
  }
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  rows.push([
    { text: "Points", url: publicUrl(env, "/my-mmd/points") },
    { text: "Coupons", url: publicUrl(env, "/my-mmd/coupons") },
  ]);
  return { inline_keyboard: rows };
}

function hypeHelpText() {
  return [
    "<b>HYPE · Telegram Operating Concierge</b>",
    "",
    "<b>/status</b> — ดูสถานะสมาชิก งาน และการชำระ",
    "<b>/membership</b> — ดูระดับสมาชิก สถานะ และวันหมดอายุ",
    "<b>/book</b> — เริ่ม Booking Intake draft",
    "<b>/proof</b> — เตรียม Payment Proof handoff",
    "<b>/renew</b> — เตรียม Membership Renewal",
    "<b>/mms</b> — เริ่ม MMS Pre-booking draft",
    "<b>/submit</b> — ให้ HYPE ทำ supervised low-risk step จาก draft ปัจจุบัน",
    "<b>/progress</b> — ดู execution receipt / สถานะของ draft ล่าสุด",
    "<b>/next</b> — ดูว่าตอนนี้ต้องทำอะไรต่อ",
    "<b>/booking</b> — ดู progress งาน/การจองที่ระบบยืนยันได้",
    "<b>/payment</b> — ดูสถานะการชำระ ยอดคงเหลือ และสถานะตรวจสลิป",
    "<b>/points</b> — ดูยอด Points ที่ canonical source ยืนยันแล้ว",
    "<b>/coupons</b> — ดูสถานะ Coupon Wallet แบบ bounded read",
    "<b>/careback</b> — ดู CARE BACK Phase 2",
    "<b>/orders</b> — ดู Order / Payment / Fulfillment ที่ยืนยันได้จาก MMD Shop",
    "<b>/hall</b> — เลือกมุมมอง Model discovery โดยไม่เดาเพศ/ความสนใจ",
    "<b>/mms-options</b> — ส่งต่อ Therapist discovery ให้ HENNA / MMS",
    "<b>/support</b> — เปิด Service Recovery พร้อม context และ auto-link Shop Order เมื่อ match ได้แบบปลอดภัย",
    "<b>/case</b> — ติดตาม closed-loop case และ refresh Shop truth เมื่อมี Order ที่ผูกไว้",
    "<b>/kenji</b> — ส่งต่อให้ Kenji พร้อม context เดิม",
    "<b>/human</b> — ส่งต่อให้ Per / ทีม พร้อม context เดิม",
    "<b>/help</b> — ดูเมนูนี้",
    "",
    "พิมพ์เป็นภาษาคนได้ด้วย เช่น “งานวันศุกร์โอเคยัง”, “เมมหมดตอนไหน”, “สลิปถึงยัง” หรือ “คูปองใช้ได้ไหม”",
    "คุยต่อจากบริบทเดิมได้ด้วย เช่น “เรื่องเดิมถึงไหนแล้ว” โดย HYPE จะใช้เฉพาะ context ที่ยังสดและอ่านสถานะจริงใหม่ทุกครั้งครับ",
    "ถ้าจะเริ่มรายการใหม่ พิมพ์เช่น “อยากจอง”, “ขอต่ออายุ”, “ส่งสลิป” หรือ “อยากจองนวด” แล้วผมจะเก็บ draft ให้ทีละส่วนครับ",
    "HYPE จะ route ไป authority ที่ตรงเรื่อง และถ้าข้อความกำกวม/บริบทเก่าจะถามก่อนแทนการเดาครับ",
    "HYPE ช่วยเชื่อม Telegram Identity, ดูสถานะจากระบบ MMD, พาไป MY MMD / Promotion และจัด route ให้ถูกขั้นตอนได้ครับ",
    "ข้อมูลส่วนตัวจะแสดงเฉพาะในแชตส่วนตัว และ HYPE ไม่ถือ final authority แทน MMD/Per",
  ].join("\n");
}

function hypeHelpButtons(env) {
  return {
    inline_keyboard: [
      [{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }],
      [
        { text: "Points", url: publicUrl(env, "/my-mmd/points") },
        { text: "Coupons", url: publicUrl(env, "/my-mmd/coupons") },
      ],
      [{ text: "CARE BACK Phase 2", url: publicUrl(env, "/promotion/6-years-care-back") }],
      [
        { text: "Orders", url: publicUrl(env, "/my-mmd/orders") },
        { text: "Hall", url: publicUrl(env, "/hall") },
      ],
      [{ text: "Booking", url: publicUrl(env, "/booking") }],
    ],
  };
}

function hypeConnectButtons(env) {
  return {
    inline_keyboard: [
      [{ text: "เปิด MY MMD", url: publicUrl(env, "/my-mmd/") }],
      [{ text: "CARE BACK Phase 2", url: publicUrl(env, "/promotion/6-years-care-back") }],
    ],
  };
}

function hypeStatusButtons(env, result = {}) {
  const rows = [];
  const next = result.next_action || {};
  if (clean(next.href)) rows.push([{ text: clean(next.label) || "ดำเนินการต่อ", url: publicUrl(env, next.href) }]);
  rows.push([{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }]);
  rows.push([{ text: "CARE BACK Phase 2", url: publicUrl(env, "/promotion/6-years-care-back") }]);
  return { inline_keyboard: rows };
}

function membershipLabel(value) {
  const key = clean(value).toLowerCase();
  return ({
    public_member: "Member",
    red_card: "Red Card",
    private_standard: "Standard",
    private_premium: "Premium",
    vip: "VIP",
    svip: "SVIP",
    black_card: "Black Card",
    guest_pass: "Guest Pass",
    none: "ยังไม่มีสถานะสมาชิก",
  })[key] || clean(value) || "ยังไม่มีสถานะสมาชิก";
}

function lifecycleLabel(value) {
  const key = clean(value).toLowerCase();
  return ({
    active: "Active",
    grace: "Grace",
    inactive: "Inactive",
    expired: "Expired",
    blocked: "Blocked",
    suspended: "Suspended",
    revoked: "Revoked",
    recognized: "Recognized",
    unavailable: "กำลังตรวจสอบ",
    unknown: "กำลังตรวจสอบ",
  })[key] || clean(value) || "กำลังตรวจสอบ";
}

function paymentLabel(payment = {}) {
  if (payment.paid === true) return "ยืนยันแล้ว";
  if (payment.review_required === true) return "รอตรวจสอบหลักฐาน";
  const key = clean(payment.status).toLowerCase();
  return ({
    pending: "กำลังรอ",
    pending_review: "รอตรวจสอบ",
    awaiting_payment: "รอชำระเงิน",
    awaiting_deposit: "รอมัดจำ",
    unpaid: "ยังไม่ชำระ",
    unknown: "ยังไม่มีสถานะที่ยืนยัน",
    unavailable: "กำลังตรวจสอบ",
  })[key] || clean(payment.status) || "ยังไม่มีสถานะที่ยืนยัน";
}

function formatThb(value) {
  const n = Number(value);
  return `${Number.isFinite(n) ? n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : "0"} บาท`;
}

function formatDateOnly(value) {
  const raw = clean(value);
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return raw;
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(parsed));
}

function formatBangkokDateTime(value) {
  const raw = clean(value);
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return raw;
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(parsed));
}

function hypePreviewJoinWelcomeText() {
  return [
    "👋 <b>ยินดีต้อนรับสู่ MMD Privé Preview</b>",
    "",
    "ผม <b>HYPE</b> ผู้ช่วยของ MMD ครับ",
    "สนใจดูหนุ่ม ๆ หรืออยากรู้จัก MMD มากขึ้น ผมช่วยแนะนำได้ครับ",
    "",
    ...hypeMembershipPromotionLines(),
    "กด <b>เริ่มกับ HYPE</b> เพื่อดูโปรสมัคร / ต่ออายุ และคุยกันส่วนตัวครับ 🔒",
  ].join("\n");
}

function hypePreviewWelcomeButtons(env) {
  return hypePreviewEntryButtons(env);
}

function hypePremiumRoomDescription() {
  return [
    "💎 MMD PRIVÉ : PREMIUM",
    "Premium Models • Availability • Private Updates",
    "สนใจโพสต์ไหน กด Copy Link แล้วส่งมาสอบถามทาง LINE Official",
  ].join("\n");
}

function hypeMemberGroupTitles(env) {
  return [
    {
      surface: "premium_group",
      chat_id: clean(env.TELEGRAM_PREMIUM_GROUP_ID || "-1001668261779"),
      title: "MMD PRIVÉ : PREMIUM",
    },
    {
      surface: "standard_group",
      chat_id: clean(env.TELEGRAM_STANDARD_GROUP_ID || "-1002073919780"),
      title: "MMD PRIVÉ : STANDARD",
    },
  ].filter((item) => item.chat_id);
}

async function syncHypeMemberGroupTitles(env, { premiumChat = null } = {}) {
  const results = [];
  for (const target of hypeMemberGroupTitles(env)) {
    const chat = target.surface === "premium_group" && premiumChat
      ? premiumChat
      : await callTelegramApiForPreviewIntro("getChat", { chat_id: target.chat_id }, env);
    const type = clean(chat?.result?.type).toLowerCase();
    if (chat?.ok !== true || clean(chat?.result?.id) !== target.chat_id || !["group", "supergroup"].includes(type)) {
      results.push({
        ok: false,
        surface: target.surface,
        chat_id: target.chat_id,
        desired_title: target.title,
        state: "preflight_failed",
        telegram: sanitizePreviewIntroFailure(chat),
      });
      continue;
    }

    const currentTitle = clean(chat?.result?.title);
    if (currentTitle === target.title) {
      results.push({
        ok: true,
        surface: target.surface,
        chat_id: target.chat_id,
        desired_title: target.title,
        state: "already_current",
      });
      continue;
    }

    const update = await callTelegramApiForPreviewIntro("setChatTitle", {
      chat_id: target.chat_id,
      title: target.title,
    }, env);
    results.push(update?.ok === true
      ? {
          ok: true,
          surface: target.surface,
          chat_id: target.chat_id,
          desired_title: target.title,
          state: "updated",
        }
      : {
          ok: false,
          surface: target.surface,
          chat_id: target.chat_id,
          desired_title: target.title,
          state: "update_failed",
          telegram: sanitizePreviewIntroFailure(update),
        });
  }

  return {
    ok: results.length > 0 && results.every((item) => item.ok === true),
    results,
  };
}

function hypePremiumRoomWelcomeText() {
  return [
    "<b>💎 MMD PRIVÉ : PREMIUM</b>",
    "ยินดีต้อนรับเข้าสู่พื้นที่สำหรับสมาชิก <b>Premium</b> ครับ ✨",
    "",
    "กลุ่มนี้ใช้สำหรับอัปเดต <b>Premium Models / Availability / Private Updates / สิทธิ์ Premium</b> และข้อมูลที่เปิดให้สมาชิก Premium โดยเฉพาะ",
    "",
    "เจอ <b>Post หรือ Model ที่สนใจ</b> กด <b>Copy Link</b> ที่โพสต์นั้น แล้วส่งลิงก์มาสอบถามทาง LINE Official ได้เลยครับ 🔗💬",
    "MMD จะเช็กสถานะล่าสุด ราคา คิว รายละเอียด และสิทธิ์ที่ใช้ได้ให้เป็นรายเคส",
    "",
    "กด <b>SIGIL Search</b> ถ้าต้องการให้ MMD ช่วยหา หรือ <b>SIGIL Booking</b> ถ้ามี Model ที่เล็งไว้แล้ว",
    "",
    "🔒 กรุณาไม่นำภาพ ราคา ข้อมูล Model หรือข้อความภายในกลุ่มออกไปเผยแพร่ต่อภายนอก",
    "",
    "<b>Premium Member ≠ การการันตีคิวของ Model</b>",
    "คิว ราคา สิทธิ์ และเงื่อนไขยึดข้อมูลล่าสุดในวันที่ทำคำขอครับ",
  ].join("\n");
}

function hypePremiumRoomWelcomeButtons(env) {
  return {
    inline_keyboard: [
      [
        { text: "🔎 SIGIL Search", url: sigilCustomerRequestUrl(env, "search") },
        { text: "📅 SIGIL Booking", url: sigilCustomerRequestUrl(env, "booking") },
      ],
      [{ text: "สอบถามผ่าน LINE Official", url: "https://lin.ee/xRqsALs" }],
      [{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }],
    ],
  };
}

function isCanonicalPremiumWelcome(message) {
  const text = clean(message?.text || message?.caption || "");
  return text.includes("MMD PRIVÉ : PREMIUM") && /Copy Link/i.test(text) && /SIGIL Search/i.test(text);
}

async function ensureHypePremiumPinnedWelcome(chatId, env, { force = false, chat = null } = {}) {
  const id = clean(chatId);
  if (!id) return { ok: false, error: "premium_group_not_configured" };

  let chatResult = chat;
  if (!chatResult) {
    chatResult = await callTelegramApiForPreviewIntro("getChat", { chat_id: id }, env);
  }
  const type = clean(chatResult?.result?.type).toLowerCase();
  if (chatResult?.ok !== true || clean(chatResult?.result?.id) !== id || !["group", "supergroup"].includes(type)) {
    return {
      ok: false,
      error: "premium_group_preflight_failed",
      stage: "getChat",
      telegram: sanitizePreviewIntroFailure(chatResult),
    };
  }

  const pinned = chatResult?.result?.pinned_message || null;
  if (isCanonicalPremiumWelcome(pinned) && force !== true) {
    return {
      ok: true,
      state: "already_ready",
      sent: false,
      pinned: true,
      message_id: Number(pinned?.message_id) || null,
    };
  }

  if (isCanonicalPremiumWelcome(pinned) && Number.isInteger(Number(pinned?.message_id))) {
    await callTelegramApiForPreviewIntro("unpinChatMessage", {
      chat_id: id,
      message_id: Number(pinned.message_id),
    }, env).catch(() => null);
  }

  const welcome = await sendTelegramMessage({
    chat_id: id,
    text: hypePremiumRoomWelcomeText(),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypePremiumRoomWelcomeButtons(env),
  }, env);
  const messageId = Number(welcome?.result?.message_id);
  if (welcome?.ok !== true || !Number.isInteger(messageId)) {
    return {
      ok: false,
      error: "premium_welcome_send_failed",
      stage: "sendMessage",
      telegram: sanitizePreviewIntroFailure(welcome),
    };
  }

  const pin = await callTelegramApiForPreviewIntro("pinChatMessage", {
    chat_id: id,
    message_id: messageId,
    disable_notification: true,
  }, env);

  if (pin?.ok !== true) {
    return {
      ok: false,
      error: "premium_welcome_pin_failed",
      stage: "pinChatMessage",
      sent: true,
      message_id: messageId,
      telegram: sanitizePreviewIntroFailure(pin),
    };
  }

  return {
    ok: true,
    state: "welcome_pinned",
    sent: true,
    pinned: true,
    message_id: messageId,
  };
}

async function syncHypePremiumRoom(env, { force = false } = {}) {
  const chatId = clean(env.TELEGRAM_PREMIUM_GROUP_ID || "-1001668261779");
  if (!chatId) return { ok: false, error: "premium_group_not_configured" };

  const chat = await callTelegramApiForPreviewIntro("getChat", { chat_id: chatId }, env);
  const type = clean(chat?.result?.type).toLowerCase();
  if (chat?.ok !== true || clean(chat?.result?.id) !== chatId || !["group", "supergroup"].includes(type)) {
    return {
      ok: false,
      error: "premium_group_preflight_failed",
      stage: "getChat",
      telegram: sanitizePreviewIntroFailure(chat),
    };
  }

  const titles = await syncHypeMemberGroupTitles(env, { premiumChat: chat });

  const desiredDescription = hypePremiumRoomDescription();
  let description = { ok: true, state: "already_current" };
  if (clean(chat?.result?.description) !== desiredDescription) {
    const update = await callTelegramApiForPreviewIntro("setChatDescription", {
      chat_id: chatId,
      description: desiredDescription,
    }, env);
    description = update?.ok === true
      ? { ok: true, state: "updated" }
      : { ok: false, state: "update_failed", telegram: sanitizePreviewIntroFailure(update) };
  }

  const welcome = await ensureHypePremiumPinnedWelcome(chatId, env, { force, chat });
  return {
    ok: titles.ok === true && description.ok === true && welcome.ok === true,
    mode: "hype_premium_room_manager_v1",
    chat_id: chatId,
    chat_type: type,
    titles,
    description,
    welcome,
  };
}

async function readHypePremiumJoinTruth(telegramUserId, env) {
  const binding = env.HYPE_OPERATIONS;
  if (!binding?.fetch) {
    return { ok: false, state: "authority_unavailable", auto_approve: false };
  }

  let response;
  let result;
  try {
    response = await binding.fetch(new Request("https://admin-worker.internal/__internal/hype/operational-status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mmd-service-binding": "telegram-worker",
      },
      body: JSON.stringify({
        telegram_user_id: telegramUserId,
        intent: { type: "membership", trigger: "telegram_premium_join_request" },
      }),
    }));
    result = await response.json().catch(() => null);
  } catch {
    return { ok: false, state: "authority_unavailable", auto_approve: false };
  }

  if (!(response.ok && result?.ok === true)) {
    return {
      ok: false,
      state: clean(result?.state || "authority_unavailable"),
      code: clean(result?.code),
      auto_approve: false,
    };
  }

  const level = clean(result?.membership?.level).toLowerCase();
  const lifecycle = clean(result?.membership?.lifecycle || result?.membership?.status).toLowerCase();
  const blocked = result?.membership?.blocked === true;
  const exactPremium = ["premium", "private_premium"].includes(level);
  const autoApprove = exactPremium && lifecycle === "active" && blocked !== true;

  return {
    ok: true,
    state: clean(result?.state || "ready"),
    level,
    lifecycle,
    blocked,
    exact_premium: exactPremium,
    auto_approve: autoApprove,
  };
}

function premiumJoinReviewReason(truth = {}) {
  if (truth.state === "connect_required" || truth.code === "telegram_identity_not_linked") return "telegram_identity_not_linked";
  if (truth.state === "authority_unavailable") return "entitlement_authority_unavailable";
  if (truth.blocked === true) return "membership_blocked";
  if (truth.lifecycle && truth.lifecycle !== "active") return "membership_not_active";
  if (truth.level && truth.exact_premium !== true) return "premium_entitlement_required";
  return "review_required";
}

async function notifyHypePremiumJoinReview(joinRequest, truth, reason, env) {
  const opsChatId = clean(env.TELEGRAM_CHAT_ID || env.TELEGRAM_OPS_CHAT_ID || env.HYPE_CHAT_ID);
  if (!opsChatId) return { ok: false, skipped: true, reason: "ops_chat_not_configured" };

  const user = joinRequest?.from || {};
  const username = clean(user.username);
  const displayName = [clean(user.first_name), clean(user.last_name)].filter(Boolean).join(" ");
  const lines = [
    "💎 <b>HYPE · PREMIUM JOIN REVIEW</b>",
    "",
    `<b>Telegram:</b> ${username ? "@" + escapeHtml(username) : "-"}`,
    `<b>User ID:</b> <code>${escapeHtml(clean(user.id) || "-")}</code>`,
    `<b>Name:</b> ${escapeHtml(displayName || "-")}`,
    `<b>Canonical level:</b> ${escapeHtml(clean(truth?.level) || "unresolved")}`,
    `<b>Lifecycle:</b> ${escapeHtml(clean(truth?.lifecycle) || "unresolved")}`,
    `<b>Reason:</b> <code>${escapeHtml(reason)}</code>`,
    "",
    "Join Request ยังถูกค้างไว้ให้ Per ตรวจครับ",
    "HYPE จะไม่ approve / decline โดยเดาสิทธิ์",
  ];

  return sendTelegramMessage({
    chat_id: opsChatId,
    text: lines.join("\n"),
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);
}

async function handleHypePremiumJoinRequest(joinRequest, env) {
  const chatId = clean(joinRequest?.chat?.id);
  const premiumChatId = clean(env.TELEGRAM_PREMIUM_GROUP_ID || "-1001668261779");
  if (!premiumChatId || chatId !== premiumChatId) {
    return { handled: false, reason: "join_request_outside_premium_group" };
  }

  const telegramUserId = clean(joinRequest?.from?.id);
  if (!/^\d{5,20}$/.test(telegramUserId)) {
    const truth = { ok: false, state: "identity_invalid", auto_approve: false };
    const review = await notifyHypePremiumJoinReview(joinRequest, truth, "telegram_identity_invalid", env);
    return {
      handled: true,
      flow: "hype_premium_join_request",
      ok: false,
      code_status: "review_required",
      join_request_state: "pending_owner_review",
      review,
    };
  }

  const truth = await readHypePremiumJoinTruth(telegramUserId, env);
  if (truth.auto_approve === true) {
    const approval = await callTelegramApiForPreviewIntro("approveChatJoinRequest", {
      chat_id: premiumChatId,
      user_id: Number(telegramUserId),
    }, env);
    if (approval?.ok === true) {
      return {
        handled: true,
        flow: "hype_premium_join_request",
        ok: true,
        code_status: "premium_join_approved",
        join_request_state: "approved",
        membership_level: truth.level,
        membership_lifecycle: truth.lifecycle,
      };
    }

    const review = await notifyHypePremiumJoinReview(joinRequest, truth, "telegram_approve_failed", env);
    return {
      handled: true,
      flow: "hype_premium_join_request",
      ok: false,
      code_status: "telegram_approve_failed",
      join_request_state: "pending_owner_review",
      review,
    };
  }

  const reason = premiumJoinReviewReason(truth);
  const review = await notifyHypePremiumJoinReview(joinRequest, truth, reason, env);
  return {
    handled: true,
    flow: "hype_premium_join_request",
    ok: false,
    code_status: reason,
    join_request_state: "pending_owner_review",
    review,
  };
}

// Join welcome is informational only; it never resolves account or entitlement data.
function memberJoinWelcomeEnabled(env) {
  return clean(env.HYPE_MEMBER_JOIN_WELCOME_ENABLED).toLowerCase() === "true";
}

async function claimMemberJoinWelcome(chatId, messageId, env) {
  const namespace = env.HYPE_MEMBER_WELCOME_STATE;
  if (!namespace?.idFromName || !namespace?.get) return false;
  try {
    const stub = namespace.get(namespace.idFromName(`welcome:${chatId}:${messageId}`));
    const response = await stub.fetch("https://member-welcome.internal/claim", { method: "POST" });
    return response.ok && (await response.json()).claimed === true;
  } catch {
    return false; // fail closed: never duplicate an ambiguous send
  }
}

function hypeMemberJoinWelcome(surface, env) {
  const room = surface === "premium_group" ? "PREMIUM" : "STANDARD";
  return {
    text: [
      `👋 <b>ยินดีต้อนรับสู่ MMD PRIVÉ : ${room}</b>`,
      "ผม HYPE ผู้ช่วยของ MMD ครับ ✨",
      "ติดตามอัปเดตในกลุ่มได้เลยครับ สนใจโพสต์ไหน กด Copy Link แล้วส่งมาสอบถามทาง LINE Official",
      "ตรวจสอบบัญชีได้ใน MY MMD หรือติดต่อ HYPE เป็นการส่วนตัวได้ครับ 🔒",
    ].join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: "MY MMD", url: publicUrl(env, "/my-mmd/") }],
        [{ text: "คุยกับ HYPE ส่วนตัว", url: `https://t.me/${encodeURIComponent(botUsername(env))}` }],
        [{ text: "LINE Official", url: "https://lin.ee/xRqsALs" }],
      ],
    },
  };
}

async function cleanupConfiguredGroupJoinMessage(message, env) {
  if (!Array.isArray(message.new_chat_members) || message.new_chat_members.length === 0) return null;

  const cleanupChats = configuredJoinCleanupChats(env);
  if (cleanupChats.size === 0) {
    return { handled: false, reason: "join_cleanup_not_configured" };
  }

  const chatId = clean(message.chat?.id);
  const surface = cleanupChats.get(chatId);
  if (!surface) {
    return { handled: false, reason: "join_message_outside_cleanup_groups" };
  }

  const messageId = Number(message.message_id);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return { handled: false, reason: "missing_join_message_id" };
  }

  const deletion = await deleteTelegramMessage({ chat_id: chatId, message_id: messageId }, env);

  let welcome = null;
  let welcomeSent = false;
  const humanMembers = message.new_chat_members.filter((member) => member && member.is_bot !== true);
  if (surface === "telegram_preview" && humanMembers.length > 0) {
    welcome = await sendTelegramMessage({
      chat_id: chatId,
      text: hypePreviewJoinWelcomeText(),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: hypePreviewWelcomeButtons(env),
    }, env);
    welcomeSent = welcome?.ok === true;
  } else if (humanMembers.length > 0 && ["standard_group", "premium_group"].includes(surface) && memberJoinWelcomeEnabled(env)) {
    // The durable claim precedes any new welcome send, including the legacy
    // Premium pinned-guide repair, so duplicate webhook updates cannot resend.
    if (await claimMemberJoinWelcome(chatId, messageId, env)) {
      if (surface === "premium_group") {
        welcome = await ensureHypePremiumPinnedWelcome(chatId, env);
        welcomeSent = welcome?.sent === true;
      }
      // If the Premium guide had to be sent (or its send outcome is uncertain),
      // do not send a second message. Keep existing pin management intact.
      if (surface === "standard_group" || welcome?.state === "already_ready") {
        welcome = await sendTelegramMessage({
          chat_id: chatId,
          ...hypeMemberJoinWelcome(surface, env),
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }, env);
        welcomeSent = welcome?.ok === true;
      }
    }
  } else if (surface === "premium_group" && humanMembers.length > 0) {
    welcome = await ensureHypePremiumPinnedWelcome(chatId, env);
    welcomeSent = welcome?.sent === true;
  }

  return {
    handled: true,
    flow: "telegram_group_join_cleanup",
    surface,
    deleted: deletion.ok === true,
    telegram: deletion,
    welcome_sent: welcomeSent,
    welcome_ready: welcome?.ok === true,
    welcome,
  };
}

function configuredJoinCleanupChats(env) {
  const chats = new Map();
  const add = (value, surface) => {
    const chatId = clean(value);
    if (chatId) chats.set(chatId, surface);
  };

  add(env.TELEGRAM_STANDARD_GROUP_ID, "standard_group");
  add(env.TELEGRAM_PREMIUM_GROUP_ID, "premium_group");
  add(env.TELEGRAM_MMD_CHAT_GROUP_ID, "mmd_chat");
  add(env.TELEGRAM_PREVIEW_GROUP_ID || env.TELEGRAM_PREVIEW_CHANNEL_ID, "telegram_preview");
  return chats;
}

async function deleteTelegramMessage(payload, env) {
  const botToken = clean(env.TELEGRAM_BOT_TOKEN);
  if (!botToken) return { ok: false, skipped: true, reason: "missing_telegram_bot_token" };

  const res = await fetch(`https://api.telegram.org/bot${botToken}/deleteMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: clean(payload.chat_id),
      message_id: Number(payload.message_id),
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || data?.ok === false) {
    return { ok: false, status: res.status, error: data || null };
  }

  return { ok: true, result: data?.result ?? true };
}

const PRIVATE_CARE_LANES = { client: "ลูกค้า", internal: "ผู้ดูแล", model: "โมเดล" };
const PRIVATE_CARE_CATEGORIES = {
  experience: "ประสบการณ์ไม่ตรงที่คาด",
  privacy: "ความเป็นส่วนตัว",
  model_or_session: "โมเดล / งานบริการ",
  payment: "การชำระเงิน",
  apology_coupon: "การดูแลชดเชย",
  other: "อื่น ๆ",
};
const PRIVATE_CARE_URGENCIES = { normal: "ทั่วไป", important: "ต้องการให้เร่งตรวจสอบ", sensitive: "เรื่องอ่อนไหว" };

function labelFor(labels, key) {
  return Object.hasOwn(labels, key) ? labels[key] : "ไม่ได้ระบุ";
}

// Summary only: names, the statement and contact details stay in the case record.
// Goes to the owner chat only. There is no fallback to the Crew group.
async function postPrivateCareCaseAlert(body, env) {
  const chatId = clean(env.HYPE_JOB_DAILY_CHAT_ID);
  if (!/^-?\d+$/.test(chatId)) throw new HttpError(503, { ok: false, error: "owner_chat_not_configured" });
  const item = body.complaint || {};
  const caseId = clean(item.complaint_id);
  if (!/^(cmp|complaint)_[a-z0-9_-]{1,115}$/i.test(caseId)) {
    throw new HttpError(400, { ok: false, error: "invalid_complaint_id" });
  }
  const received = new Date(item.received_at || Date.now());
  const receivedText = Number.isNaN(received.getTime())
    ? "-"
    : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }).format(received);
  const files = Math.max(0, Math.trunc(Number(item.evidence_count) || 0));
  const caseUrl = /^https:\/\/airtable\.com\/app\w+\/tbl\w+\/rec\w+$/.test(body.case_url || "") ? body.case_url : "";

  const telegram = await telegramNotify({
    chat_id: chatId,
    text: [
      "🚨 <b>มีเรื่องแจ้งใหม่ · Recovery</b>",
      "",
      `<b>รหัส:</b> <code>${escapeHtml(caseId)}</code>`,
      `<b>ผู้แจ้ง:</b> ${labelFor(PRIVATE_CARE_LANES, item.lane)}`,
      `<b>เรื่อง:</b> ${labelFor(PRIVATE_CARE_CATEGORIES, item.category)}`,
      `<b>ความเร่งด่วน:</b> ${labelFor(PRIVATE_CARE_URGENCIES, item.urgency)}`,
      `<b>หลักฐาน:</b> ${files} ไฟล์`,
      `<b>เวลา:</b> ${escapeHtml(receivedText)}`,
      ...(caseUrl ? [] : ["", "⚠️ เคสนี้ยังไม่ขึ้นใน Airtable กรุณาตรวจระบบรับเรื่อง"]),
    ].join("\n"),
    ...(caseUrl ? { reply_markup: { inline_keyboard: [[{ text: "เปิดเคสใน Airtable", url: caseUrl }]] } } : {}),
  }, env);

  return { ok: telegram?.ok === true, mode: "private_care_case_alert", complaint_id: caseId, telegram };
}

async function postComplaintNotification(body, env) {
  if (body.alert === "private_care_case_v1") return postPrivateCareCaseAlert(body, env);
  const complaint = body.complaint || body;
  const evidence = complaint.evidence || body.evidence || {};
  const evidenceCount = evidence.total_files ?? body.evidence_count ?? 0;
  const storage = evidence.binary_storage || body.evidence_storage || "unknown";
  const statement = complaint.statement || complaint.lane_statement || body.statement || "No statement provided.";

  const text = [
    "🚨 <b>SIGIL Recovery Report</b>",
    "",
    `<b>Case:</b> <code>${escapeHtml(complaint.complaint_id || "-")}</code>`,
    `<b>Lane:</b> ${escapeHtml(complaint.lane || "-")}`,
    `<b>Client:</b> ${escapeHtml(complaint.client_name || "-")}`,
    `<b>Model:</b> ${escapeHtml(complaint.model_name || "-")}`,
    `<b>Session:</b> <code>${escapeHtml(complaint.session_id || "-")}</code>`,
    `<b>Evidence:</b> ${escapeHtml(String(evidenceCount))} file(s)`,
    `<b>Storage:</b> ${escapeHtml(storage)}`,
    `<b>Received:</b> ${escapeHtml(complaint.received_at || body.received_at || new Date().toISOString())}`,
    "",
    `<b>Statement:</b> ${escapeHtml(statement).slice(0, 900)}`,
  ].join("\n");

  const telegram = await telegramNotify({
    flow: "recovery",
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  }, env);

  return {
    ok: telegram?.ok === true,
    mode: "complaint_internal_notification",
    complaint_id: complaint.complaint_id || null,
    telegram,
  };
}

async function postPreviewChannelCta(body, env) {
  const chatId = clean(body.chat_id || env.TELEGRAM_PREVIEW_CHANNEL_ID);
  if (!chatId) return { ok: false, error: "missing_telegram_preview_channel_id" };

  const text = clean(body.text) || [
    "MMD Privé · 6 YEARS CARE BACK — CARE BACK CONTINUES",
    ...hypeMembershipPromotionLines(),
    "Phase 2 เปิดถึง 31 ตุลาคม 2026 ครับ",
    "",
    "Phase 2 ใช้สิทธิ์ชุดเดียวกับช่วง Birthday เดิม ไม่ใช่สิทธิ์รอบสอง และไม่สร้าง claim / coupon / points bonus ซ้ำครับ",
    "กดเริ่มกับ HYPE ด้านล่างเพื่อเลือกช่องทางที่สนใจ ก่อนตรวจสิทธิ์ผ่าน LINE/LIFF และส่ง Birthday Wish ให้บันทึกสำเร็จ",
    "หลัง Wish saved จึงเปิดคูปองส่วนตัว “ส่วนลดสูงสุด 10%” ได้ 1 ครั้ง โดยอัตราจริงขึ้นกับระดับนายแบบ × รูปแบบงาน และสิทธิ์ที่ตรวจสอบได้ครับ",
    "คูปองต้องใช้ยืนยันการจองภายใน 2 เดือนหลัง activation และวันรับบริการอยู่ได้ไม่เกิน 90 วันนับจากวันที่จองเดิมครับ",
  ].join("\n");

  if (body.dry_run === true) {
    return {
      ok: true,
      dry_run: true,
      chat_id: chatId,
      text,
      reply_markup: hypePreviewEntryButtons(env),
    };
  }

  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: hypePreviewEntryButtons(env),
  }, env);

  return {
    ok: telegram.ok === true,
    mode: "preview_channel_cta_post",
    chat_id: chatId,
    telegram,
  };
}

function previewVerificationRequiredText() {
  return [
    "6 YEARS CARE BACK · PHASE 2 — CARE BACK CONTINUES",
    "เปิด 1 กันยายน–31 ตุลาคม 2026 ครับ",
    "",
    "HYPE จะพาคุณยืนยันผ่าน LINE/LIFF และให้ MMD ตรวจสถานะสมาชิก ประวัติที่เชื่อมได้ และ Points ที่ตรวจสอบได้ก่อนครับ",
    "Phase 2 ใช้สิทธิ์ชุดเดียวกับ Phase 1 ไม่ได้สร้างสิทธิ์ซ้ำ",
    "การยืนยันตัวตนอย่างเดียวยังไม่เปิดคูปอง — ต้องส่ง Birthday Wish และบันทึกสำเร็จก่อนครับ",
    "หลัง Wish saved จึงเปิดคูปองส่วนตัว “ส่วนลดสูงสุด 10%” ได้ 1 ครั้ง โดยอัตราจริงขึ้นกับระดับนายแบบ × รูปแบบงาน และสิทธิ์ที่ตรวจสอบได้ครับ",
  ].join("\n");
}

function previewWelcomeText() {
  return [
    "ยินดีต้อนรับสู่ MMD Privé Preview ครับ",
    "",
    "6 YEARS CARE BACK ตอนนี้อยู่ใน Phase 2 · CARE BACK CONTINUES ถึง 30 กันยายน 2026",
    "สำหรับคนที่มาเห็นแคมเปญหรือรอบลงทะเบียนช้า โดยใช้ policy เดียวกับ Phase 1 และไม่ออกสิทธิ์ซ้ำครับ",
    "",
    "กดเช็กสิทธิ์ด้านล่างเพื่อยืนยันผ่าน LINE/LIFF จากนั้น MMD จะตรวจสถานะและประวัติที่เชื่อมได้",
    "ต้องส่ง Birthday Wish ให้บันทึกสำเร็จก่อน จึงเปิดคูปองส่วนตัว “ส่วนลดสูงสุด 10%” ได้ 1 ครั้งครับ",
  ].join("\n");
}

function previewButtonMarkup(env) {
  return {
    inline_keyboard: [
      [{
        text: "🎁 เช็กสิทธิ์ 6 YEARS CARE BACK",
        url: publicUrl(env, "/promotion/6-years-care-back"),
      }],
      [{
        text: "My Code / Status",
        url: publicUrl(env, "/member/dashboard"),
      }],
      [{
        text: "Preview Models",
        url: publicUrl(env, "/profiles"),
      }],
      [{
        text: "Apply / Renew Membership",
        url: publicUrl(env, "/pay/membership"),
      }],
      [{
        text: "Help / How It Works",
        url: publicUrl(env, "/promotion/6-years-care-back#how-it-works"),
      }],
      [{
        text: "Back to Preview Channel",
        url: previewChannelUrl(env),
      }],
    ],
  };
}

function hypePreviewEntryButtons(env) {
  const name = encodeURIComponent(botUsername(env));
  return {
    inline_keyboard: [
      [{ text: "เริ่มกับ HYPE · เลือกช่องทางที่สนใจ", url: `https://t.me/${name}?start=route` }],
    ],
  };
}

function hypeMembershipPromotionLines() {
  if (!isPrivateCareBackAnnouncementVisible()) return [];
  return [
    "🎁 MMD CARE BACK · สมัคร / ต่ออายุสมาชิก",
    "สมัคร Premium ใหม่ รับสมาชิก รวม 2 ปี",
    "ต่ออายุ Premium 1 ปี รับเพิ่มฟรีอีก 1 ปี",
    "ต่ออายุ Standard 1 ปี รับเพิ่มฟรีอีก 180 วัน",
    "วันนี้ถึง 31 ต.ค. 2569 · ตามเงื่อนไขแพ็กเกจและสิทธิ์ของสมาชิก",
    "",
  ];
}

function hypePreviewLeadRoutingText(fromPreview = false) {
  return [
    "สวัสดีครับ ผม HYPE จาก MMD Privé 👋",
    "",
    ...hypeMembershipPromotionLines(),
    "เลือกสมัครใหม่หรือต่ออายุด้านล่างได้เลยครับ",
    fromPreview
      ? "ถ้าต้องการดูนายแบบหรือสอบถามบริการ เลือกเพศของคุณเพื่อไปต่อทาง LINE ได้เลยครับ หรือเลือกไม่ระบุ"
      : "สนใจดูหนุ่ม ๆ หรือสอบถามบริการ คุยต่อทาง LINE Official ของ MMD ได้ครับ",
  ].join("\n");
}

function hypePreviewLeadRoutingButtons(env) {
  const lineUrl = clean(env.MMD_LINE_OFC_URL) || "https://lin.ee/xRqsALs";
  return {
    inline_keyboard: [
      [{ text: "สมัครสมาชิกใหม่", url: publicUrl(env, "/pay/membership") }],
      [{ text: "ต่ออายุสมาชิก", url: publicUrl(env, "/member/liff?intent=renew") }],
      [{ text: "ดูหนุ่ม ๆ · คุยต่อทาง LINE", url: lineUrl }],
      [{ text: "กลับไป Telegram Preview", url: previewChannelUrl(env) }],
    ],
  };
}

function hypePreviewGenderButtons(env) {
  const labels = ["ผู้หญิง", "ผู้ชาย", "นอนไบนารี", "อื่น ๆ", "ไม่ระบุ"];
  const choices = PREVIEW_GENDERS.map((gender, index) => ({ text: labels[index], callback_data: `fcg|${gender}` }));
  const menu = hypePreviewLeadRoutingButtons(env).inline_keyboard;
  return { inline_keyboard: [choices.slice(0, 2), choices.slice(2), ...menu.filter((_, index) => index !== 2)] };
}

async function handlePreviewGenderCallback(callback, env) {
  const gender = clean(callback.data).slice(4);
  const chatId = clean(callback.message?.chat?.id);
  const senderId = clean(callback.from?.id);
  if (!clean(env.TELEGRAM_WEBHOOK_SECRET_TOKEN) || !PREVIEW_GENDERS.includes(gender)
    || callback.message?.chat?.type !== "private" || callback.from?.is_bot === true
    || !/^\d+$/.test(chatId) || chatId !== senderId || !clean(callback.id)) {
    return { handled: false, flow: "hype_preview_gender_ignored" };
  }
  let handoff;
  try {
    const response = await env.MEMBER_FIRST_CONTACT?.fetch(new Request(FIRST_CONTACT_PREVIEW_ISSUER, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
      body: JSON.stringify({ gender }),
      signal: AbortSignal.timeout(3000),
    }));
    const result = await response?.json();
    if (response?.ok && result?.ok && /^[a-f0-9]{56,260}$/.test(result.handoff || "")) handoff = result.handoff;
  } catch {}
  await callTelegramApiForPreviewIntro("answerCallbackQuery", {
    callback_query_id: clean(callback.id),
    ...(handoff ? {} : { text: "เปิดลิงก์ต่อไม่สำเร็จ ลองเลือกอีกครั้งครับ", show_alert: true }),
  }, env).catch(() => null);
  if (!handoff) return { handled: true, flow: "hype_preview_handoff_unavailable" };

  const url = new URL(FIRST_CONTACT_LINE_URL);
  url.searchParams.set("handoff", handoff);
  const telegram = await sendTelegramMessage({
    chat_id: chatId,
    text: "ฝากข้อมูลติดต่อกับ MMD เพื่อดูนายแบบหรือสอบถามบริการต่อได้เลยครับ",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: [[{ text: "เริ่มต้นกับ MMD", url: url.href }]] },
  }, env);
  return { handled: true, flow: "hype_preview_first_contact", delivered: telegram?.ok === true };
}

function publicUrl(env, path) {
  const base = clean(env.MMD_PUBLIC_BASE_URL || env.PUBLIC_BASE_URL || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, "");
  const normalizedPath = `/${clean(path).replace(/^\/+/, "")}`;
  return `${base}${normalizedPath}`;
}

function previewChannelUrl(env) {
  return clean(env.TELEGRAM_PREVIEW_CHANNEL_URL || env.PREVIEW_CHANNEL_URL) || DEFAULT_PREVIEW_CHANNEL_URL;
}

function parseStartArg(text) {
  const match = clean(text).match(/^\/start(?:@\w+)?(?:\s+(.+))?$/i);
  return clean(match?.[1]);
}

function requireTelegramSecret(req, env) {
  const expected = clean(env.TELEGRAM_WEBHOOK_SECRET_TOKEN);
  if (!expected) return;
  const actual = clean(req.headers.get("X-Telegram-Bot-Api-Secret-Token"));
  if (!actual || !timingSafeEqual(actual, expected)) {
    throw new HttpError(401, { ok: false, error: "unauthorized" });
  }
}

function timingSafeEqual(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let index = 0; index < max; index++) {
    diff |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return diff === 0;
}

function isTelegramWebhookPath(path) {
  return path === "/telegram/webhook" || path === "/v1/webhook";
}

function isWebhookLockPath(path) {
  return path === "/telegram/internal/webhook/ensure-canonical";
}

function isInternalSendPath(path) {
  return path === "/telegram/internal/send" || path === "/v1/internal/send" || path === "/v1/send";
}

function isRouterHealthPath(path) {
  return path === "/telegram/internal/router/health" || path === "/v1/internal/router/health";
}

function isPaymentsProofDocumentPath(path) {
  return path === "/telegram/internal/payments/proof-document";
}

function isTopicSmokePath(path) {
  return path === "/telegram/internal/topics/smoke" || path === "/v1/internal/topics/smoke";
}

function isHypePreviewIntroPath(path) {
  return path === "/telegram/internal/preview/introduce-hype"
    || path === "/v1/internal/preview/introduce-hype";
}

function isHypePremiumRoomSyncPath(path) {
  return path === "/telegram/internal/premium-room/sync"
    || path === "/v1/internal/premium-room/sync";
}

function isComplaintInternalPath(path) {
  return path === "/telegram/internal/complaint" || path === "/v1/internal/complaint";
}

function isPreviewPostPath(path) {
  return path === "/telegram/preview/post" || path === "/v1/preview/post";
}

function normalizePath(path = "") {
  const p = String(path || "/").replace(/\/{2,}/g, "/");
  return p.length > 1 ? p.replace(/\/$/, "") : p;
}

function botUsername(env) {
  return clean(env.TELEGRAM_BOT_USERNAME) || DEFAULT_BOT_USERNAME;
}

function clean(value) {
  return String(value ?? "").trim();
}
