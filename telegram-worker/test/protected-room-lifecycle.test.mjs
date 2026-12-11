import { airtableProtectedRoomChange, protectedRoomControl } from "../src/protected-room-control.js";
import assert from "node:assert/strict";
import test from "node:test";
import { HypeProtectedRoomState, handleProtectedRoomJoin, queueProtectedRoomCheck } from "../src/protected-room-lifecycle.js";

const userId = "81000001";
const otherId = "81000002";
const chatId = "-1008000000001";
const inviteLink = "https://t.me/+test-link";
const room = "black";
const join = (id = userId, chat = chatId) => ({ chat: { id: chat }, from: { id }, invite_link: { invite_link: inviteLink } });

function sandbox(t) {
  const botCalls = [];
  const objects = new Map();
  let authority = { rooms: { black: { state: "invite" } } };
  let memberStatus = "left";
  const env = {
    TELEGRAM_BLACK_ROOM_ID: chatId,
    TELEGRAM_PRESENCE_BLACK_ROOM_ID: "-1003348473234",
    TELEGRAM_PRESENCE_INNER_ROOM_ID: "-1003578473671",
    HYPE_BLACK_ROOM_ENABLED: "true",
    HYPE_PROTECTED_ROOM_TEST_USERS: `${userId},${otherId}`,
    TELEGRAM_BOT_TOKEN: "test-token",
    TELEGRAM_BIND_AUTHORITY: { fetch: async () => Response.json(authority) },
    HYPE_PROTECTED_ROOM_STATE: {
      idFromName: name => name,
      get(name) {
        if (!objects.has(name)) {
          const data = new Map();
          const storage = { get: async key => data.get(key), put: async (key, value) => { if (typeof key === "string") data.set(key, value); else for (const [k, v] of Object.entries(key)) data.set(k, v); }, delete: async key => data.delete(key), setAlarm: async at => data.set("alarm", at) };
          objects.set(name, new HypeProtectedRoomState({ storage }, env));
        }
        const object = objects.get(name);
        return { fetch: (url, init) => object.fetch(new Request(url, init)) };
      },
    },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const method = new URL(url).pathname.split("/").at(-1);
    const payload = JSON.parse(init.body);
    botCalls.push({ method, payload });
    if (method === "getChatMember") return Response.json({ ok: true, result: { status: memberStatus } });
    if (method === "createChatInviteLink") return Response.json({ ok: true, result: { invite_link: inviteLink } });
    return Response.json({ ok: true, result: true });
  });
  return {
    env, botCalls, objects,
    deny: () => { authority = { ok: false, state: "verified_identity_required" }; },
    unavailable: () => { env.TELEGRAM_BIND_AUTHORITY.fetch = async () => { throw new Error("offline"); }; },
    privilege: status => { memberStatus = status; },
  };
}

test("A controlled verified account is invited once and approved once, even after replay", async t => {
  const { env, botCalls, objects } = sandbox(t);
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "queued");
  await Promise.all([objects.get(userId).alarm(), objects.get(userId).alarm()]);
  const creations = botCalls.filter(call => call.method === "createChatInviteLink");
  assert.equal(creations.length, 1);
  assert.equal(creations[0].payload.creates_join_request, true);
  assert.equal(botCalls.filter(call => call.method === "sendMessage").length, 1);

  assert.equal((await handleProtectedRoomJoin(join(otherId), env)).join_request_state, "pending_owner_review");
  assert.equal((await handleProtectedRoomJoin(join(), env)).join_request_state, "approved");
  assert.equal((await handleProtectedRoomJoin(join(), env)).join_request_state, "approved");
  assert.deepEqual(botCalls.filter(call => call.method === "approveChatJoinRequest"), [{
    method: "approveChatJoinRequest", payload: { chat_id: chatId, user_id: userId },
  }]);
});

test("Unverified identities and provider failures do not mutate Telegram", async t => {
  const state = sandbox(t);
  await queueProtectedRoomCheck(state.env, userId);
  state.deny();
  await state.objects.get(userId).alarm();
  assert.deepEqual(state.botCalls, []);
  state.unavailable();
  await state.objects.get(userId).alarm();
  assert.deepEqual(state.botCalls, []);
});

test("Eligibility must still be verified when the customer submits a join request", async t => {
  const state = sandbox(t);
  await queueProtectedRoomCheck(state.env, userId);
  await state.objects.get(userId).alarm();
  state.deny();
  assert.equal((await handleProtectedRoomJoin(join(), state.env)).join_request_state, "pending_owner_review");
  assert.equal(state.botCalls.some(call => /approve|ban|decline/i.test(call.method)), false);
});

test("Administrators, room creators, and Telegram-blocked users receive no action", async t => {
  const state = sandbox(t);
  await queueProtectedRoomCheck(state.env, userId);
  for (const status of ["administrator", "creator", "kicked"]) {
    state.privilege(status);
    await state.objects.get(userId).alarm();
  }
  assert.ok(state.botCalls.every(call => call.method === "getChatMember"));
});

test("Kill switches, test-account allowlists and production room IDs gate every mutation", async t => {
  const { env, botCalls } = sandbox(t);
  env.HYPE_BLACK_ROOM_ENABLED = "false";
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "disabled");
  env.HYPE_BLACK_ROOM_ENABLED = "true";
  assert.equal((await queueProtectedRoomCheck(env, "81000009")).state, "disabled");
  env.TELEGRAM_BLACK_ROOM_ID = "-1003348473234";
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "disabled");
  assert.equal((await handleProtectedRoomJoin(join(userId, env.TELEGRAM_BLACK_ROOM_ID), env)).join_request_state, "pending_owner_review");
  assert.deepEqual(botCalls, []);
});

test("Owner history includes pending cases and rejects a stale review", async t => {
  const { env, objects } = sandbox(t);
  env.HYPE_ROOM_OWNER_SECRET = "owner-fixture";
  const control = (body, token) => protectedRoomControl(new Request("https://telegram-worker.internal/__internal/hype/protected-rooms", {
    method: "POST", headers: { "x-hype-room-secret": token }, body: JSON.stringify(body),
  }), env);
  assert.equal((await control({ operation: "audit" }, "incorrect")).status, 403);
  await queueProtectedRoomCheck(env, userId);
  await objects.get(userId).alarm();
  await handleProtectedRoomJoin(join(otherId), env);
  const data = await (await control({ operation: "audit" }, "owner-fixture")).json();
  const account = data.items.find(item => item.cases.length);
  assert.ok(account);
  assert.equal(account.history[0].outcome, "pending_owner_review");
  const decision = { operation: "review", ref: account.ref, room: "black", eventId: account.cases[0].id, decision: "acknowledge" };
  assert.equal((await control(decision, "owner-fixture")).status, 200);
  assert.equal((await control(decision, "owner-fixture")).status, 409);
  assert.equal(JSON.stringify(data).includes(inviteLink), false);
});

test("Entitlement notification only resolves the canonical record on the configured staging host", async t => {
  const { env, botCalls } = sandbox(t);
  env.HYPE_AIRTABLE_CHANGE_HOST = "test.example";
  env.HYPE_AIRTABLE_CHANGE_SECRET = "stage-fixture";
  let requested;
  env.TELEGRAM_BIND_AUTHORITY.fetch = async req => {
    requested = await req.json();
    return Response.json({ telegram_user_id: userId });
  };
  const request = host => new Request("https://" + host + "/hype/entitlement-changed", {
    method: "POST", headers: { authorization: "Bearer stage-fixture" },
    body: JSON.stringify({ recordId: "rec0123456789abcd", telegram_user_id: otherId, capability: "svip" }),
  });
  assert.equal((await airtableProtectedRoomChange(request("wrong.example"), env)).status, 403);
  assert.equal((await (await airtableProtectedRoomChange(request("test.example"), env)).json()).state, "queued");
  assert.deepEqual(requested, { operation: "protected_room_subject", record_id: "rec0123456789abcd" });
  assert.deepEqual(botCalls, []);
});

test("Wrong caller credentials cannot enqueue a payment or approve a room", async t => {
  const { env, objects } = sandbox(t);
  env.AUTH_SERVICE_PAYMENTS_TO_TELEGRAM = "payment-fixture";
  const lineId = "U" + "0".repeat(32);
  const request = token => new Request("https://telegram-worker.internal/__internal/hype/protected-rooms", {
    method: "POST", headers: { "x-hype-room-secret": token },
    body: JSON.stringify({ operation: "entitlement_changed", caller: "payments", lineId }),
  });
  env.TELEGRAM_BIND_AUTHORITY.fetch = async () => Response.json({ telegram_user_id: userId });
  assert.equal((await protectedRoomControl(request("wrong"), env)).status, 403);
  assert.equal((await (await protectedRoomControl(request("payment-fixture"), env)).json()).state, "queued");
  assert.ok(objects.has(userId));
});

test("Production canary requires the exact room, independent account list and room switch", async t => {
  const { env, botCalls } = sandbox(t);
  env.HYPE_ROOM_RELEASE_MODE = "production_canary";
  env.TELEGRAM_BLACK_ROOM_ID = "-1003348473234";
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "disabled");
  env.HYPE_PROTECTED_ROOM_CANARY_USERS = userId;
  env.TELEGRAM_BLACK_ROOM_ID = "-1003578473671";
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "disabled");
  env.TELEGRAM_BLACK_ROOM_ID = "-1003348473234";
  env.HYPE_BLACK_ROOM_ENABLED = "false";
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "disabled");
  env.HYPE_BLACK_ROOM_ENABLED = "true";
  assert.equal((await queueProtectedRoomCheck(env, otherId)).state, "disabled");
  assert.equal((await queueProtectedRoomCheck(env, userId)).state, "queued");
  assert.deepEqual(botCalls, []);
});
