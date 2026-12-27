import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { handleJobBoardTelegramStart } from "../src/job-board-telegram-contact.js";

const TOKEN = "jbt_" + "a".repeat(43);
const SECRET = "local-test-webhook-secret";
function update(changes = {}, edited = false) {
  const message = { message_id: 1, text: `/start ${TOKEN}`, chat: { id: 123456789, type: "private" },
    from: { id: 123456789, is_bot: false, username: "fixture_user" }, ...changes };
  return { update_id: 1, [edited ? "edited_message" : "message"]: message };
}
function webhook(body = update(), secret = SECRET) {
  return new Request("https://telegram-worker.test/telegram/webhook", {
    method: "POST", headers: { "content-type": "application/json", ...(secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {}) }, body: JSON.stringify(body),
  });
}
function parameters(body) {
  const message = body.message || body.edited_message;
  return { update: body, message, chatId: String(message.chat?.id || ""), startArg: TOKEN };
}

test("a secret-authenticated private bot start consumes its proof and replies only to that channel", { concurrency: false }, async () => {
  const oldFetch = globalThis.fetch, messages = [], calls = [];
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/api\.telegram\.org\/botlocal-fixture-token\/sendMessage$/);
    messages.push(JSON.parse(init.body));
    return Response.json({ ok: true, result: { message_id: 2, chat: { id: 123456789 } } });
  };
  const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BOT_TOKEN: "local-fixture-token",
    TELEGRAM_BIND_AUTHORITY: { async fetch(req) {
      assert.equal(req.url, "https://admin-worker.internal/__internal/telegram-identity-bind");
      assert.equal(req.headers.get("x-mmd-service-binding"), "telegram-worker");
      calls.push(await req.json());
      return Response.json({ ok: true, state: "verified", telegram_verified: true, newly_verified: true });
    } } };
  try {
    const response = await worker.fetch(webhook(), env), result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.flow, "job_board_telegram_contact");
    assert.equal(result.code_status, "verified");
    assert.deepEqual(calls, [{ operation: "consume_job_board_contact", start_arg: TOKEN, telegram_user_id: "123456789",
      telegram_username: "fixture_user", telegram_chat_id: "123456789", chat_type: "private", is_bot: false }]);
    assert.equal(messages.length, 1);
    assert.equal(String(messages[0].chat_id), "123456789");
    assert.match(messages[0].text, /ยืนยันช่องทาง Telegram/);
    assert.match(messages[0].text, /กลับไปหน้าเว็บเดิมที่ส่งงาน/);
    assert.doesNotMatch(messages[0].text, /MY MODEL|LINE|jbt_|https?:|Model verified|local-test/);
    assert.equal(messages[0].reply_markup, undefined);
    assert.doesNotMatch(JSON.stringify(result), /123456789|fixture_user|jbt_|local-fixture/);
  } finally { globalThis.fetch = oldFetch; }
});

test("missing or incorrect webhook headers never reach the applicant proof authority", async () => {
  let calls = 0;
  const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BIND_AUTHORITY: { fetch() { calls++; throw Error("must not consume"); } } };
  for (const secret of ["", "incorrect-secret"]) {
    const response = await worker.fetch(webhook(update(), secret), env);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { ok: false, error: "unauthorized" });
  }
  assert.equal(calls, 0);
});

test("new applicant verification stays closed when the legacy webhook has no configured secret", async () => {
  let calls = 0;
  const env = { TELEGRAM_BIND_AUTHORITY: { fetch() { calls++; throw Error("must not consume"); } } };
  const response = await worker.fetch(webhook(update(), ""), env), result = await response.json();
  assert.equal(result.flow, "job_board_telegram_contact");
  assert.equal(result.ok, false);
  assert.equal(result.code_status, "webhook_verification_unavailable");
  assert.equal(calls, 0);
});

test("groups, bots, missing bot marker, mismatched chat and edited messages cannot claim a channel", async () => {
  let calls = 0, sends = 0;
  const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BIND_AUTHORITY: { fetch() { calls++; throw Error("must not consume"); } } };
  const variants = [
    update({ chat: { id: -100123456789, type: "supergroup" } }),
    update({ from: { id: 123456789, is_bot: true } }),
    update({ from: { id: 123456789 } }),
    update({ chat: { id: 987654321, type: "private" } }),
    update({}, true),
  ];
  for (const body of variants) {
    const result = await handleJobBoardTelegramStart(parameters(body), env, async () => { sends++; return { ok: true }; });
    assert.equal(result.ok, false);
    assert.equal(result.code_status, "telegram_private_user_required");
  }
  assert.equal(calls, 0);
  assert.equal(sends, 0);
});

test("same-user replay is acknowledged without a second bot message or Model rebinding", async () => {
  let sends = 0;
  const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BIND_AUTHORITY: { async fetch(req) {
    assert.equal((await req.json()).operation, "consume_job_board_contact");
    return Response.json({ ok: true, state: "already_verified", telegram_verified: true, newly_verified: false });
  } } };
  const result = await handleJobBoardTelegramStart(parameters(update()), env, async () => { sends++; return { ok: true }; });
  assert.equal(result.code_status, "already_verified");
  assert.equal(result.ok, true);
  assert.equal(sends, 0);
});

test("expired and failed proof replies contain fixed guidance without echoing tokens or server details", async () => {
  for (const error of ["telegram_verification_expired", "telegram_contact_already_verified", "private server details with token"]) {
    const messages = [];
    const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BIND_AUTHORITY: { fetch: async () => Response.json({ ok: false, error }, { status: 409 }) } };
    const result = await handleJobBoardTelegramStart(parameters(update()), env, async message => { messages.push(message); return { ok: true, result: { private_extra: "must not leak" } }; });
    assert.equal(result.ok, false);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].chat_id, "123456789");
    assert.doesNotMatch(JSON.stringify(messages), /jbt_|local-test|private server|https?:/);
    assert.doesNotMatch(JSON.stringify(result), /must not leak|private server/);
  }
});

test("the existing canonical bind start still reaches its original authority operation", { concurrency: false }, async () => {
  const oldFetch = globalThis.fetch, operations = [];
  globalThis.fetch = async () => Response.json({ ok: true, result: { message_id: 10 } });
  const env = { TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BOT_TOKEN: "local-fixture-token",
    TELEGRAM_BIND_AUTHORITY: { async fetch(req) {
      operations.push((await req.json()).operation);
      return Response.json({ ok: true, state: "connected", telegram_user_id: "123456789" });
    } } };
  try {
    const response = await worker.fetch(webhook(update({ text: "/start bind_" + "b".repeat(32) })), env);
    assert.equal((await response.json()).flow, "telegram_identity_bind");
    assert.deepEqual(operations, ["consume"]);
  } finally { globalThis.fetch = oldFetch; }
});

test("the readiness marker requires configured webhook proof and the existing authority binding", async () => {
  for (const [env, ready] of [
    [{}, false],
    [{ TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET }, false],
    [{ TELEGRAM_BIND_AUTHORITY: { fetch() {} } }, false],
    [{ TELEGRAM_WEBHOOK_SECRET_TOKEN: SECRET, TELEGRAM_BIND_AUTHORITY: { fetch() {} } }, true],
  ]) {
    const response = await worker.fetch(new Request("https://telegram-worker/health"), env), data = await response.json();
    assert.deepEqual(data.job_board_telegram_contact, { schema: "mmd_job_board_telegram_contact_v1", ready });
    assert.doesNotMatch(JSON.stringify(data), /local-test-webhook-secret/);
  }
});
