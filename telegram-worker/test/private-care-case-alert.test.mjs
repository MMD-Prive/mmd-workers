import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/access-runtime.js";

const env = {
  AUTH_SERVICE_CARE_TO_TELEGRAM: "fixture-care",
  INTERNAL_API_TOKEN: "fixture-api",
  TELEGRAM_BOT_TOKEN: "fixture-bot",
  TELEGRAM_CHAT_ID: "-100123",
  TG_THREAD_ALERTS: "9",
};
const CASE_URL = "https://airtable.com/appFixture/tblFixture/recFixture";

function post(path, body, token = env.AUTH_SERVICE_CARE_TO_TELEGRAM) {
  return worker.fetch(new Request(`https://telegram.example${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }), env);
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

test("case alert goes to the Alerts topic with a case link", async (t) => {
  const sent = mockTelegram(t);
  const response = await post("/telegram/internal/complaint", alert());
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, "-100123");
  assert.equal(sent[0].message_thread_id, 9);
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
