import { airtableProtectedRoomChange, CONTROL_PATH, protectedRoomControl } from "./protected-room-control.js";
import worker from "./index.js";
import { sendTelegramMessage } from "../lib/telegram.js";

import { callProtectedRoomBot, isProtectedTelegramMember, protectedRoomId, queueProtectedRoomCheck } from "./protected-room-lifecycle.js";

export { HypeProtectedRoomState } from "./protected-room-lifecycle.js";

// Separate per-join storage; it does not share protected-room membership state.
// Telegram updates expire well before the seven-day deduplication window.
export class HypeMemberWelcomeState {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method !== "POST") return Response.json({ claimed: false }, { status: 404 });
    // A separate room-scoped object serializes only Premium guide repair; it
    // stores a short-lived opaque lease, no member name or Telegram user ID.
    if (path === "/acquire" || path === "/release") {
      const token = (await request.json().catch(() => null))?.token;
      if (typeof token !== "string" || !/^[a-f0-9-]{36}$/.test(token)) {
        return Response.json({ acquired: false }, { status: 400 });
      }
      const result = await this.storage.transaction(async (txn) => {
        const lease = await txn.get("lease");
        if (path === "/release") {
          if (lease?.token === token) await txn.delete("lease");
          return { released: lease?.token === token };
        }
        if (lease?.expiresAt > Date.now()) return { acquired: false };
        await txn.put("lease", { token, expiresAt: Date.now() + 120_000 });
        return { acquired: true };
      });
      return Response.json(result);
    }
    if (path !== "/claim") return Response.json({ claimed: false }, { status: 404 });
    const claimed = await this.storage.transaction(async (txn) => {
      if (await txn.get("claimed")) return false;
      await txn.put("claimed", true);
      return true;
    });
    if (claimed) await this.storage.setAlarm(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return Response.json({ claimed });
  }

  async alarm() {
    await this.storage.deleteAll();
  }
}


const PATH = "/telegram/internal/access/reconcile";
const KNOWN_ROOMS = ["black", "svip"];
const OWNER_DAILY = "-1003983259792";

async function privateLeadCallback(callback, env) {
  const match = /^pl\|([a-f0-9]{24})\|([a-f0-9]{32})$/.exec(callback.data);
  const ops = env.TELEGRAM_CHAT_ID || env.TELEGRAM_OPS_CHAT_ID || env.HYPE_CHAT_ID;
  const user = callback.from?.id;
  let ok = false;
  if (match && String(callback.message?.chat?.id) === OWNER_DAILY && ops &&
      Number.isSafeInteger(user) && env.AUTH_SERVICE_LINE_TO_TELEGRAM) {
    const owner = await callProtectedRoomBot(env, "getChatMember", {chat_id:ops,user_id:user});
    if (owner.ok && owner.result?.status === "creator") {
      try {
        const res = await env.KENJI_PER_CASE_WORKER.fetch(new Request(
          "https://member-dashboard-chat-worker.local/__internal/private-lead/ack", {
            method:"POST", headers:{"content-type":"application/json","x-mmd-service-binding":"telegram-worker",
              "x-mmd-internal-call":"true", authorization:"Bearer "+env.AUTH_SERVICE_LINE_TO_TELEGRAM},
            body:JSON.stringify({subject:match[1],token:match[2]}),signal:AbortSignal.timeout(4000)
          }));
        ok = res.ok && (await res.json()).ok === true;
      } catch { console.warn("private_lead_ack_failed"); }
    }
  }
  await callProtectedRoomBot(env, "answerCallbackQuery", {
    callback_query_id:callback.id,text:ok?"รับเรื่องแล้วครับ หยุดเตือนเคสนี้แล้ว":"ยังไม่ได้รับเรื่อง หรือเคสนี้ปิดแล้วครับ"
  });
  return json({ok:true,received:true,flow:"private_lead"});
}

// Informational welcome only. The existing Webhook worker remains the
// authority for processing the join service message and Premium pinned guide.
async function maybeMemberWelcome(request, message, env, ctx) {
  if (String(env.HYPE_MEMBER_JOIN_WELCOME_ENABLED || "").trim().toLowerCase() !== "true") return null;
  const secret = env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
  if (!secret || !timingSafeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", secret)) return null;
  if (!["group", "supergroup"].includes(message?.chat?.type)) return null;
  const chatId = String(message.chat.id || "");
  const standard = String(env.TELEGRAM_STANDARD_GROUP_ID || "");
  const premium = String(env.TELEGRAM_PREMIUM_GROUP_ID || "");
  if (!standard || !premium || standard === premium || ![standard, premium].includes(chatId)) return null;
  if ([env.TELEGRAM_MMD_CHAT_GROUP_ID, env.TELEGRAM_PREVIEW_GROUP_ID, env.TELEGRAM_PREVIEW_CHANNEL_ID]
      .some(id => String(id || "") === chatId)) return null;
  if (!Array.isArray(message.new_chat_members) || !message.new_chat_members.some(m => m && m.is_bot !== true)) return null;
  const messageId = Number(message.message_id);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) return null;
  const namespace = env.HYPE_MEMBER_WELCOME_STATE;
  // Preserve established join cleanup if the new feature is unavailable.
  if (!namespace?.idFromName || !namespace?.get) return null;
  // Different Premium join messages must not concurrently repair the same
  // pinned guide. Retry a busy room before making a per-message reservation.
  let lock = null;
  let token = null;
  if (chatId === premium) {
    try {
      lock = namespace.get(namespace.idFromName(`welcome-room:${chatId}`));
      token = crypto.randomUUID();
      const response = await lock.fetch("https://member-welcome.internal/acquire", {
        method: "POST", body: JSON.stringify({ token }),
      });
      if (!response.ok) return null;
      if ((await response.json()).acquired !== true) {
        return json({ ok: false, reason: "premium_welcome_room_busy" }, 503);
      }
    } catch { return null; }
  }
  try {
    return await deliverReservedWelcome(request, env, ctx, namespace, chatId, premium, messageId);
  } finally {
    if (lock && token) {
      await lock.fetch("https://member-welcome.internal/release", {
        method: "POST", body: JSON.stringify({ token }),
      }).catch(() => null);
    }
  }
}

async function deliverReservedWelcome(request, env, ctx, namespace, chatId, premium, messageId) {
  let claim;
  try {
    const stub = namespace.get(namespace.idFromName(`welcome:${chatId}:${messageId}`));
    const reserved = await stub.fetch("https://member-welcome.internal/claim", { method: "POST" });
    if (reserved.ok) claim = (await reserved.json()).claimed;
  } catch {}
  if (claim === false) return json({ ok: true, welcome_sent: false, reason: "duplicate_join" });
  if (claim !== true) return null; // delegate existing join cleanup without a new welcome
  const original = await worker.fetch(request, env, ctx);
  const body = await original.clone().json().catch(() => null);
  const expected = chatId === premium ? "premium_group" : "standard_group";
  if (!original.ok || body?.flow !== "telegram_group_join_cleanup" || body.surface !== expected) return original;
  // The full pinned guide doubles as the first welcome if a Premium group
  // needed repair. An uncertain send is never retried as a short welcome.
  if (expected === "premium_group" && body.welcome?.state !== "already_ready") return original;
  const room = expected === "premium_group" ? "PREMIUM" : "STANDARD";
  const publicBase = String(env.MMD_PUBLIC_BASE_URL || env.PUBLIC_BASE_URL || "https://www.mmdbkk.com").replace(/\/+$/, "");
  const botName = encodeURIComponent(String(env.TELEGRAM_BOT_USERNAME || "mmdprivebot").trim());
  let sent;
  try {
    sent = await sendTelegramMessage({
      chat_id: chatId,
      text: [
        `👋 <b>ยินดีต้อนรับสู่ MMD PRIVÉ : ${room}</b>`,
        "ผม HYPE ผู้ช่วยของ MMD ครับ ✨",
        "ติดตามอัปเดตในกลุ่มได้เลยครับ สนใจโพสต์ไหน กด Copy Link แล้วส่งมาสอบถามทาง LINE Official",
        "ตรวจสอบบัญชีได้ใน MY MMD หรือติดต่อ HYPE เป็นการส่วนตัวได้ครับ 🔒",
      ].join("\n"),
      reply_markup: {
        inline_keyboard: [
          [{ text: "MY MMD", url: publicBase + "/my-mmd/" }],
          [{ text: "คุยกับ HYPE ส่วนตัว", url: `https://t.me/${botName}` }],
          [{ text: "LINE Official", url: "https://lin.ee/xRqsALs" }],
        ],
      },
      parse_mode: "HTML",
      disable_web_page_preview: true,
      disable_notification: true,
    }, env);
  } catch {}
  const delivered = sent?.ok === true && Number.isSafeInteger(Number(sent?.result?.message_id)) && Number(sent.result.message_id) > 0;
  return json({ ...body, welcome_sent: delivered, welcome_ready: delivered || body.welcome_ready === true });
}

export default {
  async fetch(request, env, ctx) {
    let url;
    try { url = new URL(request.url); } catch { return worker.fetch(request, env, ctx); }
    if (request.method === "POST" && ["/telegram/webhook","/v1/webhook"].includes(url.pathname)) {
      const update = await request.clone().json().catch(() => null);
      const callback = update?.callback_query;
      if (callback?.data?.startsWith?.("pl|")) {
        const secret = env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
        if (!secret || !timingSafeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", secret))
          return json({ok:false},401);
        return privateLeadCallback(callback, env);
      }
      const welcome = await maybeMemberWelcome(request, update?.message, env, ctx);
      if (welcome) return welcome;
    }
    if (request.method === "POST" && ["/telegram/internal/send","/v1/internal/send","/v1/send"].includes(url.pathname)) {
      const body = await request.clone().json().catch(() => null);
      if (body?.private_lead === true && (body.chat_id !== OWNER_DAILY ||
          !env.KENJI_PER_CASE_WORKER?.fetch || !env.AUTH_SERVICE_LINE_TO_TELEGRAM ||
          !timingSafeEqual(request.headers.get("authorization") || "", "Bearer " + env.AUTH_SERVICE_LINE_TO_TELEGRAM)))
        return json({ok:false},403);
    }
    if (url.pathname === "/hype/entitlement-changed") return airtableProtectedRoomChange(request, env);
    if (url.pathname === CONTROL_PATH) return protectedRoomControl(request, env);
    if (request.method !== "POST" || url.pathname !== PATH) return worker.fetch(request, env, ctx);
    return handleReconcile(request, env);
  },
};

async function handleReconcile(request, env) {
  if (!authorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const body = await request.json().catch(() => null);
  const userId = String(body?.telegram_user_id || "").trim();
  if (!/^\d{5,20}$/.test(userId)) return json({ ok: false, error: "stable_telegram_user_id_required" }, 400);
  if (!String(env.TELEGRAM_BOT_TOKEN || "").trim()) return json({ ok: false, error: "telegram_bot_not_configured" }, 503);

  if (body?.mode === "inspect") {
    const telegramRooms = [];
    const observations = [];
    for (const room of KNOWN_ROOMS) {
      const chatId = protectedRoomId(env, room);
      if (!chatId) {
        observations.push({ room, configured: false, active: false, reason: "room_not_configured" });
        continue;
      }
      const response = await callProtectedRoomBot(env, "getChatMember", { chat_id: chatId, user_id: userId });
      const status = response?.result?.status;
      const known = response.ok === true && ["member", "creator", "administrator", "restricted", "left", "kicked"].includes(status);
      if (!known) return json({ ok: false, error: "telegram_presence_unavailable", room }, 503);
      const active = isProtectedTelegramMember(response.result);
      if (active) telegramRooms.push(room);
      observations.push({ room, configured: true, active, status });
    }
    return json({ ok: true, authority: "downstream_observation_only", telegram_rooms: telegramRooms, observations });
  }

  // Auth may request a fresh check; the bot independently verifies the
  // exact bound subject and entitlement before any invitation. Removal is
  // documented as an owner review outcome and has no automated dispatcher.
  const actions = body?.actions || {};
  const knownGrant = Array.isArray(actions.grant) && actions.grant.some(room => KNOWN_ROOMS.includes(room));
  const result = body?.mode === "schedule" || knownGrant ? await queueProtectedRoomCheck(env, userId) : { state: "review_only" };
  return json({ ok: true, authority: "my_mmd_entitlement_resolver_v1", state: result.state });
}

function authorized(request, env) {
  const expected = String(env.AUTH_SERVICE_AUTH_TO_TELEGRAM || "").trim();
  const actual = String(request.headers.get("x-mmd-auth-reconcile-secret") || "").trim();
  return Boolean(expected && actual && timingSafeEqual(expected, actual));
}
function timingSafeEqual(a, b) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
function json(payload, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
