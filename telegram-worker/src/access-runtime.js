import { airtableProtectedRoomChange, CONTROL_PATH, protectedRoomControl } from "./protected-room-control.js";
import worker from "./index.js";

import { callProtectedRoomBot, isProtectedTelegramMember, protectedRoomId, queueProtectedRoomCheck } from "./protected-room-lifecycle.js";

export { HypeProtectedRoomState } from "./protected-room-lifecycle.js";

// Separate per-join storage; it does not share protected-room membership state.
// Telegram updates expire well before the seven-day deduplication window.
export class HypeMemberWelcomeState {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/claim") {
      return Response.json({ claimed: false }, { status: 404 });
    }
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

export default {
  async fetch(request, env, ctx) {
    let url;
    try { url = new URL(request.url); } catch { return worker.fetch(request, env, ctx); }
    if (request.method === "POST" && ["/telegram/webhook","/v1/webhook"].includes(url.pathname)) {
      const callback = (await request.clone().json().catch(() => null))?.callback_query;
      if (callback?.data?.startsWith?.("pl|")) {
        const secret = env.TELEGRAM_WEBHOOK_SECRET_TOKEN;
        if (!secret || !timingSafeEqual(request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "", secret))
          return json({ok:false},401);
        return privateLeadCallback(callback, env);
      }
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
