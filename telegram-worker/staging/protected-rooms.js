import { HypeProtectedRoomState as RoomState, handleProtectedRoomJoin, queueProtectedRoomCheck, controlledUsers } from "../src/protected-room-lifecycle.js";
import { handleTelegramBindAuthorityRpc, consumeTelegramBind } from "../../admin-worker/src/telegram-identity-bind-authority.js";

const productionBase = "appsV1ILPRfIjkaYg";
const productionChats = new Set(["-1003348473234", "-1003578473671"]);
function isolated(env) {
  return env.AIRTABLE_BASE_ID && env.AIRTABLE_BASE_ID !== productionBase && env.AIRTABLE_API_KEY
    && env.AIRTABLE_TABLE_CLIENTS && env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS && env.AIRTABLE_TABLE_TELEGRAM_IDENTITY_BINDS;
}
function stageEnv(env) {
  return { ...env, HYPE_ROOM_RELEASE_MODE: "staging", TELEGRAM_BIND_AUTHORITY: {
    fetch: request => isolated(env) ? handleTelegramBindAuthorityRpc(request, env) : Response.json({ ok: false }, { status: 503 }),
  } };
}
export class HypeProtectedRoomState extends RoomState {
  constructor(ctx, env) { super(ctx, stageEnv(env)); }
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/health" && request.method === "GET") {
      const namespace = env.HYPE_PROTECTED_ROOM_STATE;
      const stub = namespace.get(namespace.idFromName("staging-health-readback"));
      const response = await stub.fetch("https://protected-telegram.internal/", {
        method: "POST", body: JSON.stringify({ userId: "10000", operation: "audit" }),
      });
      const data = await response.json();
      const storageReady = response.ok && Array.isArray(data.history);
      const rooms = [env.TELEGRAM_BLACK_ROOM_ID, env.TELEGRAM_SVIP_ROOM_ID];
      const roomsReady = rooms.every(id => /^-100\d+$/.test(id || "") && !productionChats.has(id)) && rooms[0] !== rooms[1];
      return Response.json({ environment: "staging", storage_ready: storageReady, isolated_authority_ready: Boolean(isolated(env)),
        test_rooms_configured: roomsReady, test_bot_configured: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET_TOKEN),
        test_account_configured: controlledUsers(stageEnv(env)).length > 0 }, { status: storageReady ? 200 : 503, headers: { "cache-control": "no-store" } });
    }
    if (path !== "/telegram/webhook" || request.method !== "POST") return new Response(null, { status: 404 });
    if (!env.TELEGRAM_WEBHOOK_SECRET_TOKEN || request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_WEBHOOK_SECRET_TOKEN) return new Response(null, { status: 403 });
    if (!isolated(env)) return new Response(null, { status: 503 });
    const update = await request.json().catch(() => null);
    const message = update?.message;
    const uid = String(message?.from?.id || update?.chat_join_request?.from?.id || "");
    const runtime = stageEnv(env);
    if (!controlledUsers(runtime).includes(uid)) return Response.json({ ok: true });
    if (update?.chat_join_request) {
      await handleProtectedRoomJoin(update.chat_join_request, runtime);
    } else if (message?.chat?.type === "private" && String(message.chat.id) === uid && /^\/start bind_[A-Za-z0-9_-]{20,60}$/.test(message.text || "")) {
      const result = await consumeTelegramBind(runtime, { telegram_user_id: uid, telegram_username: message.from.username, start_arg: message.text.slice(7) });
      if (result.ok && result.role === "client") await queueProtectedRoomCheck(runtime, uid);
    }
    return Response.json({ ok: true });
  },
};
