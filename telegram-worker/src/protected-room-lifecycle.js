// Protected rooms share the bot, while each Telegram identity has its own
// Durable Object for invitation delivery, duplicate joins and retry state.
const AUTHORITY = "https://admin-worker.internal/__internal/telegram-identity-bind";
const DAY = 86_400_000;
const HOUR = 3_600_000;
const PRODUCTION_ROOMS = { black: "-1003348473234", svip: "-1003578473671" };
const ROOM_CONFIG = {
  black: ["TELEGRAM_BLACK_ROOM_ID", "TELEGRAM_PRESENCE_BLACK_ROOM_ID", "HYPE_BLACK_ROOM_ENABLED"],
  svip: ["TELEGRAM_SVIP_ROOM_ID", "TELEGRAM_PRESENCE_INNER_ROOM_ID", "HYPE_INNER_ROOM_ENABLED"],
};

export function protectedRoomId(env, room) {
  const config = ROOM_CONFIG[room];
  const id = String(config && (env[config[0]] || env[config[1]]) || "").trim();
  return /^-100\d+$/.test(id) ? id : "";
}

export function controlledUsers(env) {
  const users = env.HYPE_ROOM_RELEASE_MODE === "production_canary"
    ? env.HYPE_PROTECTED_ROOM_CANARY_USERS : env.HYPE_PROTECTED_ROOM_TEST_USERS;
  return [...new Set(String(users || "").split(",").map(value => value.trim()).filter(value => /^\d{5,20}$/.test(value)))];
}

function enabled(env, room, userId) {
  const config = ROOM_CONFIG[room];
  if (!config || env[config[2]] !== "true" || !env[config[0]] || !controlledUsers(env).includes(userId)) return false;
  const chatId = protectedRoomId(env, room);
  if (!chatId || protectedRoomId(env, "black") === protectedRoomId(env, "svip")) return false;
  if (env.HYPE_ROOM_RELEASE_MODE === "production_canary") {
    return chatId === PRODUCTION_ROOMS[room] && env[config[1]] === chatId;
  }
  return !Object.values(PRODUCTION_ROOMS).includes(chatId);
}

export function isProtectedTelegramMember(member) {
  return ["creator", "administrator", "member"].includes(member?.status)
    || (member?.status === "restricted" && member.is_member === true);
}

export async function callProtectedRoomBot(env, method, payload) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false };
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5_000),
    });
    const result = await response.json();
    return response.ok ? result : { ok: false };
  } catch {
    return { ok: false };
  }
}

export async function queueProtectedRoomCheck(env, userId) {
  if (!/^\d{5,20}$/.test(userId) || !env.HYPE_PROTECTED_ROOM_STATE
    || !Object.keys(ROOM_CONFIG).some(room => enabled(env, room, userId))) return { state: "disabled" };
  return callState(env, userId, { operation: "enqueue" });
}

export async function handleProtectedRoomJoin(join, env) {
  const chatId = String(join.chat?.id || "");
  const rooms = Object.keys(ROOM_CONFIG).filter(room => chatId && [env[ROOM_CONFIG[room][1]], protectedRoomId(env, room)].map(String).includes(chatId));
  if (!rooms.length) return null;
  const room = rooms[0];
  const userId = String(join.from?.id || "");
  const inviteLink = join.invite_link?.invite_link;
  const outcome = rooms.length === 1 && chatId === protectedRoomId(env, room) && /^\d{5,20}$/.test(userId)
    && typeof inviteLink === "string" && inviteLink.length <= 256 && enabled(env, room, userId) && env.HYPE_PROTECTED_ROOM_STATE
    ? await callState(env, userId, { operation: "join", room, inviteLink })
    : { state: "pending_owner_review" };
  return { handled: true, flow: "hype_protected_room_join_request", room, join_request_state: outcome.state };
}

export async function callState(env, userId, body) {
  try {
    const namespace = env.HYPE_PROTECTED_ROOM_STATE;
    const stub = namespace.get(namespace.idFromName(userId));
    const response = await stub.fetch("https://protected-telegram.internal/", {
      method: "POST", body: JSON.stringify({ userId, ...body }),
    });
    return response.ok ? await response.json() : { state: "pending_owner_review" };
  } catch {
    return { state: "pending_owner_review" };
  }
}

async function readAuthority(env, userId) {
  try {
    const response = await env.TELEGRAM_BIND_AUTHORITY.fetch(new Request(AUTHORITY, {
      method: "POST",
      headers: { "content-type": "application/json", "x-mmd-service-binding": "telegram-worker" },
      body: JSON.stringify({ operation: "protected_room_access", telegram_user_id: userId }),
      signal: AbortSignal.timeout(10_000),
    }));
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export class HypeProtectedRoomState {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.env = env;
    this.tail = Promise.resolve();
  }

  serialize(fn) {
    const task = this.tail.then(fn);
    this.tail = task.catch(() => {});
    return task;
  }

  async fetch(request) {
    const body = await request.json().catch(() => null);
    if (!/^\d{5,20}$/.test(body?.userId || "") || request.method !== "POST") {
      return Response.json({ state: "invalid_request" }, { status: 400 });
    }
    return this.serialize(async () => {
      if (body.operation === "audit") {
        return Response.json({ history: await this.storage.get("history") || [], cases: await this.storage.get("cases") || {} });
      }
      if (body.operation === "review") return this.review(body);
      if (body.operation === "enqueue") {
        await this.storage.put("user", body.userId);
        await this.storage.setAlarm(Date.now() + 1_000);
        return Response.json({ state: "queued" });
      }
      if (body.operation !== "join" || !Object.hasOwn(ROOM_CONFIG, body.room)) {
        return Response.json({ state: "invalid_request" }, { status: 400 });
      }
      const state = await this.join(body);
      await this.record(body.room, state);
      return Response.json({ state });
    });
  }

  alarm() {
    return this.serialize(async () => {
      const userId = await this.storage.get("user");
      if (!userId || !Object.keys(ROOM_CONFIG).some(room => enabled(this.env, room, userId))) return;
      await this.storage.setAlarm(Date.now() + DAY);
      const authority = await readAuthority(this.env, userId);
      for (const room of Object.keys(ROOM_CONFIG)) {
        if (!enabled(this.env, room, userId)) continue;
        const state = authority?.rooms?.[room];
        const outcome = state?.state === "invite"
          ? await this.invite(room, userId)
          : state?.reason || authority?.state || "authority_unavailable";
        await this.record(room, outcome);
      }
    });
  }

  async record(room, outcome) {
    const history = await this.storage.get("history") || [];
    const cases = await this.storage.get("cases") || {};
    const last = history.find(event => event.room === room);
    if (last?.outcome === outcome) return;
    const event = { id: String(Number(history[0]?.id || 0) + 1), room, outcome, at: new Date().toISOString() };
    const normal = ["approved", "already_present", "invitation_sent", "invitation_in_flight", "no_entitlement", "existing_entitlement"];
    if (!normal.includes(outcome)) cases[room] = event;
    else delete cases[room];
    await this.storage.put({ history: [event, ...history].slice(0, 100), cases, [`audit:${room}`]: event });
  }

  async review({ room, userId, eventId, decision }) {
    const cases = await this.storage.get("cases") || {};
    if (!Object.hasOwn(ROOM_CONFIG, room) || cases[room]?.id !== eventId
      || !["acknowledge", "recheck"].includes(decision)) return Response.json({ state: "case_changed" }, { status: 409 });
    if (decision === "recheck") {
      if (!enabled(this.env, room, userId)) return Response.json({ state: "disabled" }, { status: 409 });
      const key = `invite:${room}`;
      const prior = await this.storage.get(key);
      // Recover only expired offers. The alarm re-reads binding and entitlement before issuing a link.
      if (prior && prior.expiresAt <= Date.now()) await this.storage.delete(key);
      await this.storage.put("user", userId);
      await this.storage.setAlarm(Date.now() + 1000);
    }
    delete cases[room];
    const history = await this.storage.get("history") || [];
    const event = { id: String(Number(history[0]?.id || 0) + 1), room, outcome: "owner_" + decision, at: new Date().toISOString() };
    await this.storage.put({ history: [event, ...history].slice(0, 100), cases });
    return Response.json({ state: event.outcome });
  }

  async invite(room, userId) {
    const chatId = protectedRoomId(this.env, room);
    const member = await callProtectedRoomBot(this.env, "getChatMember", { chat_id: chatId, user_id: userId });
    if (!member.ok || !member.result?.status) return "presence_unavailable";
    if (isProtectedTelegramMember(member.result)) return "already_present";
    if (member.result.status !== "left") return "pending_owner_review";

    const key = `invite:${room}`;
    const prior = await this.storage.get(key);
    if (prior?.expiresAt > Date.now()) return "invitation_in_flight";
    // No repeat messages after delivery or an ambiguous transport outcome.
    // A fresh invitation after expiry requires an owner-reviewed recovery.
    if (prior) return "invitation_recovery_required";

    const expiresAt = Date.now() + HOUR;
    await this.storage.put(key, { expiresAt, state: "reserved", chatId });
    const result = await callProtectedRoomBot(this.env, "createChatInviteLink", {
      chat_id: chatId, creates_join_request: true, expire_date: Math.floor(expiresAt / 1000), name: "MMD HYPE protected access",
    });
    const link = result.ok && result.result?.invite_link;
    if (typeof link !== "string" || !/^https:\/\/t\.me\/\+[A-Za-z0-9_-]+$/.test(link)) return "invitation_creation_unconfirmed";
    await this.storage.put(key, { expiresAt, state: "created", chatId, inviteLink: link });
    const delivery = await callProtectedRoomBot(this.env, "sendMessage", {
      chat_id: userId,
      text: `MMD Privé · ${room === "black" ? "The Black Room" : "Inner Chamber"}\nขอเข้าห้องผ่านลิงก์นี้ภายใน 1 ชั่วโมง\n${link}`,
      link_preview_options: { is_disabled: true },
    });
    return delivery.ok ? "invitation_sent" : "invitation_delivery_unconfirmed";
  }

  async join({ room, userId, inviteLink }) {
    const key = `invite:${room}`;
    const prior = await this.storage.get(key);
    const chatId = protectedRoomId(this.env, room);
    if (!enabled(this.env, room, userId) || !prior || prior.inviteLink !== inviteLink || prior.chatId !== chatId) return "pending_owner_review";
    if (prior.state === "approved") return "approved";
    if (prior.expiresAt <= Date.now()) return "pending_owner_review";

    const authority = await readAuthority(this.env, userId);
    if (authority?.rooms?.[room]?.state !== "invite") return "pending_owner_review";
    const member = await callProtectedRoomBot(this.env, "getChatMember", { chat_id: chatId, user_id: userId });
    if (!member.ok || !member.result?.status) return "pending_owner_review";
    if (!isProtectedTelegramMember(member.result)) {
      if (member.result.status !== "left") return "pending_owner_review";
      const approved = await callProtectedRoomBot(this.env, "approveChatJoinRequest", { chat_id: chatId, user_id: userId });
      if (!approved.ok) return "pending_owner_review";
    }
    await this.storage.put(key, { ...prior, state: "approved" });
    return "approved";
  }
}
