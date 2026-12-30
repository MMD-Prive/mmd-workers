import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/access-runtime.js";

const env = {
  AUTH_SERVICE_CARE_TO_TELEGRAM: "fixture-care",
  INTERNAL_API_TOKEN: "fixture-api",
  TELEGRAM_BOT_TOKEN: "fixture-bot",
  TELEGRAM_CHAT_ID: "-100123",
  TG_THREAD_ALERTS: "9",
  HYPE_JOB_DAILY_CHAT_ID: "-100999",
};
const CASE_URL = "https://airtable.com/appFixture/tblFixture/recFixture";

function post(path, body, token = env.AUTH_SERVICE_CARE_TO_TELEGRAM, overrides = {}) {
  return worker.fetch(new Request(`https://telegram.example${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }), { ...env, ...overrides });
}

function mockTelegram(t) {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return Response.json({ ok: true, result: { message_id: 1 } });
  });
  return sent;
}

const alert = (complaint = {}, extra = {}) => ({
  alert: "private_care_case_v1",
  case_url: CASE_URL,
  complaint: {
    complaint_id: "cmp_abc_123", lane: "model", category: "privacy", urgency: "sensitive",
    evidence_count: 2, received_at: "2026-12-24T14:03:00.000Z", ...complaint,
  },
  ...extra,
});

test("case alert goes to the owner chat with a case link", async (t) => {
  const sent = mockTelegram(t);
  const response = await post("/telegram/internal/complaint", alert());
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, "-100999");
  assert.equal(sent[0].message_thread_id, undefined);
  assert.match(sent[0].text, /cmp_abc_123/);
  assert.match(sent[0].text, /โมเดล/);
  assert.match(sent[0].text, /ความเป็นส่วนตัว/);
  assert.match(sent[0].text, /เรื่องอ่อนไหว/);
  assert.match(sent[0].text, /2 ไฟล์/);
  assert.match(sent[0].text, /21:03/);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].url, CASE_URL);
});

test("private fields and unknown codes are never printed", async (t) => {
  const sent = mockTelegram(t);
  await post("/telegram/internal/complaint", alert(
    { client_name: "ชื่อทดสอบ", statement: "ข้อความทดสอบ", contact: "0812345678", category: "<b>x</b>", urgency: "constructor" },
    { case_url: "https://evil.example/x" },
  ));
  assert.doesNotMatch(JSON.stringify(sent[0]), /ชื่อทดสอบ|ข้อความทดสอบ|0812345678|<b>x|function|evil/);
  assert.match(sent[0].text, /ยังไม่ขึ้นใน Airtable/);
  assert.equal(sent[0].reply_markup, undefined);
});

test("invalid case ID is rejected before sending", async (t) => {
  const sent = mockTelegram(t);
  const response = await post("/telegram/internal/complaint", alert({ complaint_id: "<script>" }));
  assert.equal(response.status, 400);
  assert.equal(sent.length, 0);
});

test("care credential cannot use the general send route", async (t) => {
  const sent = mockTelegram(t);
  for (const path of ["/telegram/internal/send", "/v1/internal/send", "/telegram/preview/post"]) {
    assert.equal((await post(path, { chat_id: "1", text: "x" })).status, 403);
  }
  assert.equal(sent.length, 0);
});

test("missing owner chat never falls back to the Crew group", async (t) => {
  const sent = mockTelegram(t);
  const response = await post("/telegram/internal/complaint", alert(), undefined, { HYPE_JOB_DAILY_CHAT_ID: undefined });
  assert.equal(response.status, 503);
  assert.equal(sent.length, 0);
});

test("Care cannot send legacy complaints or unknown formats on either alias", async (t) => {
  const sent = mockTelegram(t);
  for (const path of ["/telegram/internal/complaint", "/v1/internal/complaint"]) {
    for (const tag of [undefined, "unknown"]) {
      const body = alert({ client_name: "QA name", statement: "private text" }, { alert: tag });
      assert.equal((await post(path, body)).status, 403);
    }
  }
  assert.equal(sent.length, 0);
});

test("the existing internal caller can still send a legacy complaint", async (t) => {
  const sent = mockTelegram(t);
  const response = await post("/telegram/internal/complaint", { complaint: alert().complaint }, env.INTERNAL_API_TOKEN);
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, env.TELEGRAM_CHAT_ID);
});
