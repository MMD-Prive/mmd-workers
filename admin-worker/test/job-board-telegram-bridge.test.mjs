import test from "node:test";
import assert from "node:assert/strict";
import { handleJobBoardTelegramBridge } from "../src/job-board-telegram-bridge.js";
import { handleTelegramBindAuthorityRpc } from "../src/telegram-identity-bind-authority.js";

const MODEL = "recAAAAAAAAAAAAAA";
const TOKEN = "jbt_" + "a".repeat(43);
const proof = { operation: "consume_job_board_contact", start_arg: TOKEN, telegram_user_id: "123456789", telegram_chat_id: "123456789", telegram_username: "fixture_user", chat_type: "private", is_bot: false };
function request(body, { caller = "telegram-worker", host = "admin-worker.internal" } = {}) {
  return new Request(`https://${host}/__internal/telegram-identity-bind`, {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-service-binding": caller }, body: JSON.stringify(body),
  });
}

test("Telegram authority relays only verified private-channel fields to the fixed Public callback", async () => {
  const calls = [];
  const input = { ...proof, model_record_id: MODEL, job_id: "JOB-UNTRUSTED", url: "https://untrusted.example" };
  const env = { PUBLIC_JOB_BOARD_WORKER: { async fetch(req) {
    assert.equal(req.url, "https://public-job-board.internal/__internal/job-board/telegram/consume");
    assert.equal(req.headers.get("x-mmd-service-caller"), "admin-worker");
    calls.push(await req.json());
    return Response.json({ ok: true, state: "verified", telegram_verified: true, newly_verified: true, private_extra: "must not leak" });
  } } };
  const response = await handleTelegramBindAuthorityRpc(request(input), env);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  const { operation, ...expected } = proof;
  assert.deepEqual(calls[0], expected);
  assert.deepEqual(await response.json(), { ok: true, state: "verified", telegram_verified: true, newly_verified: true });
});

test("public hosts and non-Telegram callers cannot consume applicant challenges", async () => {
  let calls = 0;
  const env = { PUBLIC_JOB_BOARD_WORKER: { fetch() { calls++; throw Error("must not call"); } } };
  for (const options of [{ host: "www.mmdbkk.com" }, { caller: "public-access-worker" }, { caller: "member-pages-worker" }, { caller: "partners-worker" }, { caller: "untrusted-worker" }]) {
    assert.equal((await handleTelegramBindAuthorityRpc(request(proof, options), env)).status, 403);
  }
  for (const fields of [{ chat_type: "supergroup" }, { is_bot: true }, { telegram_chat_id: "999999999" }, { telegram_user_id: "@unverified" }, { start_arg: "bind_" + "a".repeat(32) }]) {
    assert.equal((await handleTelegramBindAuthorityRpc(request({ ...proof, ...fields }), env)).status, 400);
  }
  assert.equal(calls, 0);
});

test("new Public caller permission does not grant canonical Model/Member binding operations", async () => {
  for (const operation of ["consume", "issue_client", "issue_partner", "protected_room_access", "protected_room_subject"]) {
    const result = await handleTelegramBindAuthorityRpc(request({ operation, start_arg: "bind_" + "a".repeat(32), telegram_user_id: "123456789" }, { caller: "public-access-worker" }), {});
    assert.equal(result.status, 403);
    assert.equal((await result.json()).error, "operation_not_allowed");
  }
});

test("existing canonical Model Telegram lookup is read-only and requires its verified stable ID", async () => {
  const input = { operation: "job_board_model_contact", model_record_id: MODEL };
  const fields = { status: "Active", telegram_verification_status: "verified", telegram_user_id: "123456789", telegram_username: "@existing_model", telegram_verified_at: "2026-12-01T12:00:00.000Z", line_user_id: "must not leave bridge" };
  const readModel = async id => { assert.equal(id, MODEL); return { ok: true, record: { id, fields } }; };
  const result = await handleJobBoardTelegramBridge(request(input, { caller: "public-access-worker" }), {}, input, { readModel });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, telegram_verified: true, telegram_user_id: "123456789", telegram_username: "existing_model", verified_at: fields.telegram_verified_at });
  for (const changes of [{ telegram_user_id: "@username" }, { telegram_verification_status: "not_connected" }, { telegram_verified_at: "" }]) {
    const read = async id => ({ ok: true, record: { id, fields: { ...fields, ...changes } } });
    const response = await handleJobBoardTelegramBridge(request(input, { caller: "public-access-worker" }), {}, input, { readModel: read });
    assert.deepEqual(await response.json(), { ok: true, telegram_verified: false });
  }
  const inactive = await handleJobBoardTelegramBridge(request(input, { caller: "public-access-worker" }), {}, input, {
    readModel: async id => ({ ok: true, record: { id, fields: { ...fields, status: "Inactive" } } }),
  });
  assert.equal(inactive.status, 403);
  const wrongCaller = await handleJobBoardTelegramBridge(request(input), {}, input, { readModel: () => { throw Error("must not read"); } });
  assert.equal(wrongCaller.status, 403);
});

test("authority Model contact operation reads existing Models without issuing a bind or writing data", { concurrency: false }, async () => {
  const oldFetch = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET" });
    assert.equal(init.method || "GET", "GET");
    assert.ok(String(url).endsWith(`/Models/${MODEL}`));
    return Response.json({ id: MODEL, fields: { status: "Active", telegram_verification_status: "verified", telegram_user_id: "123456789", telegram_verified_at: "2026-12-01T12:00:00.000Z" } });
  };
  try {
    const input = { operation: "job_board_model_contact", model_record_id: MODEL };
    const response = await handleTelegramBindAuthorityRpc(request(input, { caller: "public-access-worker" }), {
      AIRTABLE_API_KEY: "local-fixture-key", AIRTABLE_BASE_ID: "appAAAAAAAAAAAAAA", AIRTABLE_TABLE_MODELS: "Models",
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).telegram_verified, true);
    assert.equal(calls.length, 1);
  } finally { globalThis.fetch = oldFetch; }
});

test("missing or malformed downstream verification fails closed without raw payload leakage", async () => {
  assert.equal((await handleTelegramBindAuthorityRpc(request(proof), {})).status, 503);
  for (const reply of [() => Response.json({ ok: true, state: "verified", raw_private: "sensitive" }), () => Response.json({ ok: false, error: "raw private failure" }, { status: 500 }), () => { throw Error("private transport detail"); }]) {
    const response = await handleTelegramBindAuthorityRpc(request(proof), { PUBLIC_JOB_BOARD_WORKER: { fetch: reply } });
    assert.ok(response.status >= 500);
    assert.doesNotMatch(JSON.stringify(await response.json()), /sensitive|raw private|private transport/);
  }
});

test("Public readiness checks the actual bot handler marker through the existing service binding", async () => {
  const input = { operation: "job_board_telegram_ready" }, calls = [];
  const env = { TELEGRAM_ROUTER: { async fetch(req) {
    calls.push(req);
    return Response.json({ ok: true, worker: "telegram", job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: true }, private_extra: "must not leave bridge" });
  } } };
  const result = await handleTelegramBindAuthorityRpc(request(input, { caller: "public-access-worker" }), env);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, ready: true, schema: "mmd_job_board_telegram_contact_v1" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://telegram-worker/health");
  assert.equal(calls[0].method, "GET");
  for (const caller of ["telegram-worker", "member-pages-worker", "partners-worker"]) {
    assert.equal((await handleTelegramBindAuthorityRpc(request(input, { caller }), env)).status, 403);
  }
  assert.equal(calls.length, 1);
});

test("readiness fails closed for an old bot, missing authority/secret marker, or unavailable binding", async () => {
  const input = { operation: "job_board_telegram_ready" };
  const replies = [
    undefined,
    { fetch: async () => Response.json({ ok: true, worker: "telegram" }) },
    { fetch: async () => Response.json({ ok: true, worker: "other", job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: true } }) },
    { fetch: async () => Response.json({ ok: true, worker: "telegram", job_board_telegram_contact: { schema: "other_flow", ready: true } }) },
    { fetch: async () => Response.json({ ok: true, worker: "telegram", job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: false } }) },
    { fetch: async () => Response.json({ ok: true, worker: "telegram", job_board_telegram_contact: { schema: "mmd_job_board_telegram_contact_v1", ready: true } }, { status: 503 }) },
    { fetch: async () => { throw Error("private transport error"); } },
  ];
  for (const binding of replies) {
    const result = await handleTelegramBindAuthorityRpc(request(input, { caller: "public-access-worker" }), { TELEGRAM_ROUTER: binding });
    assert.equal(result.status, 503);
    assert.deepEqual(await result.json(), { ok: false, error: "telegram_verification_unavailable" });
  }
});
