import { airtableProtectedRoomChange, CONTROL_PATH, protectedRoomControl } from "./protected-room-control.js";
import worker from "./index.js";

import { callProtectedRoomBot, isProtectedTelegramMember, protectedRoomId, queueProtectedRoomCheck } from "./protected-room-lifecycle.js";

export { HypeProtectedRoomState } from "./protected-room-lifecycle.js";

const PATH = "/telegram/internal/access/reconcile";
const KNOWN_ROOMS = ["black", "svip"];

export default {
  async fetch(request, env, ctx) {
    let url;
    try { url = new URL(request.url); } catch { return worker.fetch(request, env, ctx); }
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
