import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { handleKenjiSeedLineRequestWithRedeliveryRecovery } from "../src/kenji-line-redelivery-recovery.mjs";
import { updateKenjiPerCase } from "../src/kenji-per-case.mjs";

const userId = "U" + "1".repeat(32);
const secret = "fixture-secret";
const replyUrl = "https://api.line.me/v2/bot/message/reply";

function fixture(t, { paymentContext = false, applicationContext = false, categoryOnly = false, telegramOk = true, lifecycle = "active" } = {}) {
  const line = [];
  const telegram = [];
  const cases = new Map();
  let memberReads = 0;
  const env = {
    ...(categoryOnly ? { KENJI_LINE_REPLY_CATEGORY_MODE: "approved_qa_promo" } : {}),
    LINE_CHANNEL_SECRET: secret,
    LINE_CHANNEL_ACCESS_TOKEN: "fixture-line",
    LINE_KENJI_AI_ENABLED: "true",
    LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: "true",
    KENJI_LINE_CONTINUITY_ENABLED: "true",
    KENJI_LINE_PER_HANDOFF_ENABLED: "true",
    INTERNAL_TOKEN: "fixture-internal",
    AIRTABLE_BASE_ID: "fixture-base",
    AIRTABLE_API_KEY: "fixture-airtable",
    TELEGRAM_OPS_CHAT_ID: "-100001",
    TELEGRAM_ALERTS_THREAD_ID: "2",
    AUTH_SERVICE_LINE_TO_TELEGRAM: "fixture-telegram",
    ADMIN_WORKER: { fetch: async () => Response.json({ ok: true, controls: {} }) },
    MEMBER_PAGES_WORKER: { fetch: async () => {
      memberReads++;
      return Response.json({
        ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
        ...(lifecycle === "prospect" ? { customer_status: "prospect" } : {
          membership: { level: "private_standard", lifecycle, expire_at: "2026-09-01" },
          points: { status: "verified", active_points: 50, authority: "canonical_paid_points_source_guard_v1" },
        }),
        service_history: { status: "verified", dates: lifecycle === "prospect" ? [] : ["2025-08-12"] },
      });
    } },
    KENJI_MODEL_DEDUPE: {
      idFromName: name => name,
      get(name) {
        if (!cases.has(name)) cases.set(name, { values: new Map(), alarm: null });
        const state = cases.get(name);
        const storage = {
          transaction: callback => callback(storage),
          get: async key => state.values.get(key),
          put: async (key, value) => state.values.set(key, value),
          setAlarm: async value => { state.alarm = value; },
        };
        return { fetch: async (_url, init) => Response.json(await updateKenjiPerCase(storage, JSON.parse(init.body))) };
      },
    },
    TELEGRAM_WORKER: { fetch: async request => {
      telegram.push(await request.json());
      return telegramOk ? Response.json({ ok: true, telegram: { ok: true } }) : new Response(null, { status: 502 });
    } },
  };
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === replyUrl) {
      line.push(JSON.parse(init.body));
      return Response.json({});
    }
    assert.equal(url.hostname, "api.airtable.com", "Only local fixtures can handle outbound requests");
    if (applicationContext && url.searchParams.get("filterByFormula")?.includes("{conversation_id_hash}")) {
      const now = Date.now();
      return Response.json({ records: [{ id: "recMockMatrix01", fields: {
        matrix_id: "fixture-matrix", channel: "LINE_OFC", matrix_status: "active",
        state_updated_at: new Date(now).toISOString(), state_expires_at: new Date(now + 120000).toISOString(),
        payload_json: JSON.stringify({ rich_menu_v1: {
          entry: "line_intake_command_v1", topic: "apply", expires_at: new Date(now + 120000).toISOString(),
        } }),
      } }] });
    }
    const isPaymentContext = url.searchParams.get("maxRecords") === "12";
    return Response.json({ records: paymentContext && isPaymentContext
      ? [{ fields: { intent: "payment_slip", admin_note: "ลูกค้าจะส่งสลิป" } }]
      : [] });
  });
  const legacy = { fetch: async request => Response.json({ saved: (await request.json()).events.map(() => ({ ok: true })) }) };
  const send = async (message, { id = "event-001", patch = {}, invalidSignature = false } = {}) => {
    const event = { type: "message", timestamp: Date.now(), mode: "active", replyToken: "reply-" + id,
      source: { type: "user", userId }, message: { id, ...message }, ...patch };
    const body = JSON.stringify({ events: [event] });
    const signature = invalidSignature ? "bad" : createHmac("sha256", secret).update(body).digest("base64");
    const req = new Request("https://fixture.test/webhooks/line", {
      method: "POST", body, headers: { "x-line-signature": signature },
    });
    const response = await handleKenjiSeedLineRequestWithRedeliveryRecovery(req, env, null, legacy);
    return { status: response.status, body: await response.json() };
  };
  return { send, line, telegram, cases, memberReads: () => memberReads };
}

test("signed image sends one Per Voice question and does not send Telegram", async t => {
  const f = fixture(t);
  const result = await f.send({ type: "image" });
  assert.equal(result.body.saved[0].reply_source, "per_voice_image_clarification");
  assert.deepEqual(f.line[0].messages.map(message => message.text),
    ["รูปนี้อยากให้เปอร์ช่วยดูว่าเป็นน้องคนไหน หรือช่วยติดต่อให้ครับ?"]);
  assert.equal(f.telegram.length, 0);
});

test("payment context keeps an image out of the Per Voice lane", async t => {
  const f = fixture(t, { paymentContext: true });
  await f.send({ type: "image" });
  assert.equal(f.line.length, 0);
  assert.equal(f.telegram.length, 0);
});

test("18+ reaches the existing Telegram binding immediately, without raw text or a 10-minute alarm", async t => {
  const f = fixture(t);
  const message = { type: "text", text: "มีงาน 18+ ไหมครับ ข้อมูลเฉพาะที่ไม่ควรส่งต่อ" };
  const result = await f.send(message);
  await f.send(message);
  assert.equal(result.body.saved[0].reply_source, "per_voice_adult_review");
  assert.equal(f.memberReads(), 0);
  assert.equal(f.telegram.length, 1);
  assert.match(f.telegram[0].text, /18\+.*เปอร์.*ทันที/);
  assert.doesNotMatch(JSON.stringify(f.telegram[0]), /ข้อมูลเฉพาะ|11111111/);
  assert.equal(f.line.length, 1);
  assert.equal(f.line[0].messages[0].text, "เดี๋ยวเปอร์ขอดูเรื่องนี้ให้ก่อนนะครับ");
  const [state] = [...f.cases.values()];
  const [saved] = [...state.values.values()];
  assert.equal(saved.sent, true);
  assert.equal(saved.due, undefined);
  assert.equal(state.alarm, saved.expires);
});

test("unconfirmed Telegram delivery stays unconfirmed and does not resend a duplicate event", async t => {
  const f = fixture(t, { telegramOk: false });
  const message = { type: "text", text: "ถามเรื่อง 18+" };
  await f.send(message);
  await f.send(message);
  assert.equal(f.telegram.length, 1);
  const [state] = [...f.cases.values()];
  assert.equal([...state.values.values()][0].sent, false);
});

test("invalid signature and retired Checkpts never send LINE or Telegram", async t => {
  const f = fixture(t);
  assert.equal((await f.send({ type: "text", text: "18+" }, { invalidSignature: true })).status, 401);
  const actual = await f.send({ type: "text", text: " Checkpts " });
  assert.equal(actual.body.saved[0].reply_source, "retired_command");
  assert.deepEqual([f.line.length, f.telegram.length], [0, 0]);
});

for (const lifecycle of ["active", "expired", "prospect"]) {
  test("signed MY STATUS preserves the canonical " + lifecycle + " reply", async t => {
    const f = fixture(t, { lifecycle });
    await f.send({ type: "text", text: "MY STATUS" });
    assert.equal(f.line.length, 1);
    const body = f.line[0].messages[0].text;
    if (lifecycle === "prospect") assert.match(body, /ลูกค้าที่สนใจ/);
    else assert.match(body, /2026-09-01[\s\S]*50[\s\S]*2025-08-12/);
  });
}

test("the restricted reply category allows only the exact photo clarification", async t => {
  const f = fixture(t, { categoryOnly: true });
  const actual = await f.send({ type: "image" });
  assert.equal(actual.body.saved[0].replied, true);
  assert.deepEqual(f.line[0].messages.map(message => message.text),
    ["รูปนี้อยากให้เปอร์ช่วยดูว่าเป็นน้องคนไหน หรือช่วยติดต่อให้ครับ?"]);
});

test("an existing application photo does not get the general image question", async t => {
  const f = fixture(t, { applicationContext: true });
  const actual = await f.send({ type: "image" });
  assert.notEqual(actual.body.saved[0].reply_source, "per_voice_image_clarification");
  assert.ok(f.line.every(reply => reply.messages.every(message => !message.text?.includes("รูปนี้อยากให้เปอร์"))));
});
