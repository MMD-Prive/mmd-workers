import assert from "node:assert/strict";
import test from "node:test";
import { sendTelegramMessage } from "../lib/telegram.js";

test("sendMessage logs only safe diagnostics without changing return values or retrying", async (t) => {
  const logs = t.mock.method(console, "warn", () => {});
  const chat = "-123456789";
  const token = "fixture-bot-token";
  const report = "private report fixture";
  const body = {
    ok: false,
    error_code: 400,
    description: `Bad Request: can't parse entities: ${chat} ${token} ${report}`,
  };
  const responses = [
    Response.json(body, { status: 400, headers: { "cf-ray": "0123456789abcdef-ATL" } }),
    new Response(`${chat} ${token} ${report}`, { status: 502 }),
    Response.json({ ok: true, result: { message_id: 1 } }),
    Response.json({ ok: false, error_code: 400, description: report }, { status: 400 }),
  ];
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    assert.ok(responses.length, "unexpected send or retry");
    return responses.shift();
  });
  const send = () => sendTelegramMessage({ chat_id: chat, text: report }, { TELEGRAM_BOT_TOKEN: token });

  assert.deepEqual(await send(), { ok: false, status: 400, error: body });
  assert.deepEqual(await send(), { ok: false, status: 502, error: null });
  assert.deepEqual(await send(), { ok: true, result: { message_id: 1 } });
  await send();
  assert.equal(fetchMock.mock.callCount(), 4);
  assert.deepEqual(logs.mock.calls.map(({ arguments: args }) => args), [
    ["telegram_send_message_failed", {
      upstream_ray: "0123456789abcdef-ATL", http_status: 400, error_code: 400,
      description: "Bad Request: can't parse entities", json_parsed: true,
    }],
    ["telegram_send_message_failed", {
      upstream_ray: null, http_status: 502, error_code: null,
      description: null, json_parsed: false,
    }],
    ["telegram_send_message_failed", {
      upstream_ray: null, http_status: 400, error_code: 400,
      description: "[redacted]", json_parsed: true,
    }],
  ]);
});
