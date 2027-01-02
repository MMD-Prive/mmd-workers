import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";

const WEBHOOK_URL = "https://telegram-worker.mmd.test/telegram/webhook";

function makeEnv(overrides = {}) {
  return {
    TELEGRAM_WEBHOOK_SECRET_TOKEN: "expected-secret",
    TELEGRAM_BOT_TOKEN: "telegram-token",
    TELEGRAM_STANDARD_GROUP_ID: "-100555",
    TELEGRAM_PREMIUM_GROUP_ID: "-100666",
    TELEGRAM_MMD_CHAT_GROUP_ID: "-100777",
    TELEGRAM_PREVIEW_GROUP_ID: "-100888",
    ...overrides,
  };
}

function joinRequest(chatId = -100777) {
  return new Request(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": "expected-secret",
    },
    body: JSON.stringify({
      update_id: 100,
      message: {
        message_id: 55,
        chat: { id: chatId, type: "supergroup" },
        from: { id: 111 },
        new_chat_members: [{ id: 222, first_name: "Customer" }],
      },
    }),
  });
}

async function expectDeletedJoin(chatId, expectedSurface, { expectWelcome = false } = {}) {
  const originalFetch = globalThis.fetch;
  const telegramCalls = [];

  globalThis.fetch = async (url, init = {}) => {
    const call = {
      url: String(url),
      body: JSON.parse(String(init.body || "{}")),
    };
    telegramCalls.push(call);
    if (/sendMessage$/.test(call.url)) {
      return Response.json({ ok: true, result: { message_id: 99, chat: { id: chatId }, text: call.body.text } });
    }
    return Response.json({ ok: true, result: true });
  };

  try {
    const response = await worker.fetch(joinRequest(chatId), makeEnv());
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.handled, true);
    assert.equal(body.flow, "telegram_group_join_cleanup");
    assert.equal(body.surface, expectedSurface);
    assert.equal(body.deleted, true);

    const deleteCall = telegramCalls.find((call) => /deleteMessage$/.test(call.url));
    assert.ok(deleteCall);
    assert.deepEqual(deleteCall.body, { chat_id: String(chatId), message_id: 55 });

    const welcomeCall = telegramCalls.find((call) => /sendMessage$/.test(call.url));
    if (expectWelcome) {
      assert.ok(welcomeCall);
      assert.equal(body.welcome_sent, true);
      assert.match(welcomeCall.body.text, /ยินดีต้อนรับสู่ MMD Privé Preview/);
      assert.match(welcomeCall.body.text, /เริ่มกับ HYPE/);
      assert.doesNotMatch(welcomeCall.body.text, /ผู้หญิง|เพศ|BELIEVE|LGBT/i);
      assert.doesNotMatch(welcomeCall.body.text, /payment_ref|canonical_client_id/i);
      const urls = welcomeCall.body.reply_markup.inline_keyboard.flat().map((button) => button.url);
      assert.deepEqual(urls, ["https://t.me/mmdprivebot?start=route"]);
      assert.equal(urls.some((url) => new URL(url).pathname === "/profiles"), false);
    } else {
      assert.equal(welcomeCall, undefined);
      assert.equal(body.welcome_sent, false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("HYPE deletes join service messages in MMD Chat", { concurrency: false }, async () => {
  await expectDeletedJoin(-100777, "mmd_chat");
});

test("HYPE replaces Telegram Preview join service messages with a safe HYPE welcome", { concurrency: false }, async () => {
  await expectDeletedJoin(-100888, "telegram_preview", { expectWelcome: true });
});

test("legacy Standard Group binding remains supported", { concurrency: false }, async () => {
  await expectDeletedJoin(-100555, "standard_group");
});

test("HYPE keeps Premium join service messages clean and ensures one canonical welcome", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  const telegramCalls = [];

  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), body: JSON.parse(String(init.body || "{}")) };
    telegramCalls.push(call);

    if (/getChat$/.test(call.url)) {
      return Response.json({
        ok: true,
        result: { id: -100666, type: "supergroup", title: "MMD PRIVÉ : PREMIUM" },
      });
    }
    if (/sendMessage$/.test(call.url)) {
      return Response.json({ ok: true, result: { message_id: 199, chat: { id: -100666 }, text: call.body.text } });
    }
    return Response.json({ ok: true, result: true });
  };

  try {
    const response = await worker.fetch(joinRequest(-100666), makeEnv());
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.handled, true);
    assert.equal(body.surface, "premium_group");
    assert.equal(body.deleted, true);
    assert.equal(body.welcome_sent, true);
    assert.equal(body.welcome_ready, true);

    const welcomeCall = telegramCalls.find((call) => /sendMessage$/.test(call.url));
    assert.ok(welcomeCall);
    assert.match(welcomeCall.body.text, /MMD PRIVÉ : PREMIUM/);
    assert.match(welcomeCall.body.text, /Copy Link/);
    assert.match(welcomeCall.body.text, /LINE Official/);

    const pinCall = telegramCalls.find((call) => /pinChatMessage$/.test(call.url));
    assert.ok(pinCall);
    assert.equal(pinCall.body.chat_id, "-100666");
    assert.equal(pinCall.body.message_id, 199);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("HYPE leaves join service messages in other groups untouched", async () => {
  const response = await worker.fetch(joinRequest(-100999), makeEnv());
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.handled, false);
  assert.equal(body.reason, "join_message_outside_cleanup_groups");
});

test("join cleanup is disabled until at least one cleanup group is configured", async () => {
  const response = await worker.fetch(joinRequest(), makeEnv({
    TELEGRAM_STANDARD_GROUP_ID: "",
    TELEGRAM_PREMIUM_GROUP_ID: "",
    TELEGRAM_MMD_CHAT_GROUP_ID: "",
    TELEGRAM_PREVIEW_GROUP_ID: "",
  }));
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.handled, false);
  assert.equal(body.reason, "join_cleanup_not_configured");
});


test("HYPE does not welcome a bot joining Telegram Preview", { concurrency: false }, async () => {
  const originalFetch = globalThis.fetch;
  const telegramCalls = [];

  globalThis.fetch = async (url, init = {}) => {
    telegramCalls.push({ url: String(url), body: JSON.parse(String(init.body || "{}")) });
    return Response.json({ ok: true, result: true });
  };

  try {
    const req = new Request(WEBHOOK_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Telegram-Bot-Api-Secret-Token": "expected-secret",
      },
      body: JSON.stringify({
        update_id: 101,
        message: {
          message_id: 56,
          chat: { id: -100888, type: "supergroup" },
          from: { id: 111 },
          new_chat_members: [{ id: 333, first_name: "Automation", is_bot: true }],
        },
      }),
    });

    const response = await worker.fetch(req, makeEnv());
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.deleted, true);
    assert.equal(body.welcome_sent, false);
    assert.equal(telegramCalls.filter((call) => /sendMessage$/.test(call.url)).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("member welcome is scoped, private-safe, and at most once per join event", { concurrency: false }, async () => {
  const { default: accessRuntime } = await import("../src/access-runtime.js");
  const originalFetch = globalThis.fetch;
  const calls = [];
  const claims = new Set();
  const locks = new Set();
  const namespace = {
    idFromName: (key) => key,
    get: (key) => ({
      fetch: async (url) => {
        if (url.endsWith("/acquire")) {
          if (locks.has(key)) return Response.json({ acquired: false });
          locks.add(key);
          return Response.json({ acquired: true });
        }
        if (url.endsWith("/release")) {
          locks.delete(key);
          return Response.json({ released: true });
        }
        if (claims.has(key)) return Response.json({ claimed: false });
        claims.add(key);
        return Response.json({ claimed: true });
      },
    }),
  };
  const env = makeEnv({
    HYPE_MEMBER_JOIN_WELCOME_ENABLED: "true",
    HYPE_MEMBER_WELCOME_STATE: namespace,
  });

  const req = (chatId, messageId, isBot = false) => new Request(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": "expected-secret",
    },
    body: JSON.stringify({
      update_id: 123,
      message: {
        message_id: messageId,
        chat: { id: chatId, type: "supergroup" },
        from: { id: 111, first_name: "private-source-name" },
        new_chat_members: [{ id: 222, first_name: "private-member-name", is_bot: isBot }],
      },
    }),
  });

  let premiumPinned = true;
  let gate = null;
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), body: JSON.parse(String(init.body || "{}")) };
    calls.push(call);
    if (/getChat$/.test(call.url)) {
      if (gate) await gate;
      return Response.json({
        ok: true,
        result: {
          id: -100666, type: "supergroup",
          ...(premiumPinned ? { pinned_message: { message_id: 90, text: "MMD PRIVÉ : PREMIUM Copy Link SIGIL Search" } } : {}),
        },
      });
    }
    if (/sendMessage$/.test(call.url)) {
      return Response.json({ ok: true, result: { message_id: 199 } });
    }
    if (/pinChatMessage$/.test(call.url)) premiumPinned = true;
    return Response.json({ ok: true, result: true });
  };
  try {
    for (const [chatId, label] of [[-100555, "STANDARD"], [-100666, "PREMIUM"]]) {
      const first = await (await accessRuntime.fetch(req(chatId, 55), env)).json();
      assert.equal(first.welcome_sent, true);
      const retry = await (await accessRuntime.fetch(req(chatId, 55), env)).json();
      assert.equal(retry.welcome_sent, false);
      const messages = calls.filter((c) => /sendMessage$/.test(c.url) && c.body.chat_id === String(chatId));
      assert.equal(messages.length, 1);
      assert.match(messages[0].body.text, new RegExp(label));
      assert.doesNotMatch(messages[0].body.text, /private-source-name|private-member-name|payment|coupon|แต้ม|ยอดชำระ/i);
      assert.equal(messages[0].body.reply_markup.inline_keyboard.flat().some(b => b.url.endsWith("/my-mmd/")), true);
      assert.equal(messages[0].body.reply_markup.inline_keyboard.flat().some(b => b.url === "https://t.me/mmdprivebot"), true);
      const bot = await (await accessRuntime.fetch(req(chatId, 56, true), env)).json();
      assert.equal(bot.welcome_sent, false);
      const rejoin = await (await accessRuntime.fetch(req(chatId, 57), env)).json();
      assert.equal(rejoin.welcome_sent, true);
    }
    assert.equal(calls.filter(c => /pinChatMessage$/.test(c.url)).length, 0);
    const before = calls.filter(c => /sendMessage$/.test(c.url)).length;
    const unauthorized = req(-100555, 98);
    unauthorized.headers.set("X-Telegram-Bot-Api-Secret-Token", "wrong");
    assert.equal((await accessRuntime.fetch(unauthorized, env)).status, 401);
    assert.equal(claims.has("welcome:-100555:98"), false);
    const chat = await (await accessRuntime.fetch(req(-100777, 55), env)).json();
    assert.equal(chat.welcome_sent, false);
    const out = await (await accessRuntime.fetch(req(-100999, 55), env)).json();
    assert.equal(out.handled, false);
    const failClosed = await (await accessRuntime.fetch(req(-100555, 68), { ...env, HYPE_MEMBER_WELCOME_STATE: null })).json();
    assert.equal(failClosed.welcome_sent, false);
    assert.equal(failClosed.deleted, true); // legacy cleanup remains available
    assert.equal(calls.filter(c => /sendMessage$/.test(c.url)).length, before);

    // Two distinct Premium joins with no valid pin must not race guide repair.
    premiumPinned = false;
    let finish;
    gate = new Promise(resolve => { finish = resolve; });
    const first = accessRuntime.fetch(req(-100666, 71), env);
    for (let i = 0; !locks.has("welcome-room:-100666") && i < 20; i++) {
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    assert.equal(locks.has("welcome-room:-100666"), true);
    const busy = await accessRuntime.fetch(req(-100666, 72), env);
    assert.equal(busy.status, 503);
    assert.equal(claims.has("welcome:-100666:72"), false);
    finish();
    gate = null;
    assert.equal((await (await first).json()).welcome_sent, true);
    assert.equal((await (await accessRuntime.fetch(req(-100666, 72), env)).json()).welcome_sent, true);
    assert.equal(calls.filter(c => /pinChatMessage$/.test(c.url)).length, 1);
    assert.equal(calls.filter(c => /sendMessage$/.test(c.url) && /SIGIL Search/.test(c.body.text)).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("durable membership welcome claim reserves once without customer identifiers", async () => {
  const { HypeMemberWelcomeState } = await import("../src/access-runtime.js");
  const values = new Map();
  let alarmAt = 0;
  let tail = Promise.resolve();
  const state = new HypeMemberWelcomeState({ storage: {
    transaction(fn) {
      const next = tail.then(() => fn({
        get: async (k) => values.get(k),
        put: async (k, v) => { values.set(k, v); },
      }));
      tail = next.catch(() => {});
      return next;
    },
    async setAlarm(at) { alarmAt = at; },
    async deleteAll() { values.clear(); },
  } });
  const request = () => new Request("https://member-welcome.internal/claim", { method: "POST" });
  const results = await Promise.all([state.fetch(request()), state.fetch(request()), state.fetch(request())]);
  const claims = await Promise.all(results.map(r => r.json()));
  assert.equal(claims.filter(c => c.claimed).length, 1);
  assert.deepEqual([...values.keys()], ["claimed"]);
  assert.ok(alarmAt > Date.now());
  await state.alarm();
  assert.equal(values.size, 0);
});
