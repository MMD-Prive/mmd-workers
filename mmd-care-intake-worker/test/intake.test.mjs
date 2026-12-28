import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";

function testEnv() {
  const store = new Map();
  const kv = {
    async get(key) {
      return store.get(key) || null;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
  return {
    WORKER_NAME: "mmd-care-intake-worker-test",
    ALLOWED_ORIGINS: "https://mmdbkk.com,https://www.mmdbkk.com,https://sigil.mmdbkk.com,https://mmdprive.webflow.io",
    SIGIL_BOARD_KV: kv,
  };
}

test("ping returns worker status", async () => {
  const res = await worker.fetch(new Request("https://example.test/ping"), testEnv());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.worker, "mmd-care-intake-worker-test");
});

test("complaint intake accepts multipart metadata and file", async () => {
  const form = new FormData();
  form.set("lane", "client");
  form.set("session_id", "sid-test-001");
  form.set("client_name", "คุณเจต");
  form.set("model_name", "Kenji");
  form.set("statement", "Smoke test from fresh mmd care intake worker");
  form.append("client_evidence[]", new File(["fake png"], "test.png", { type: "image/png" }));

  const res = await worker.fetch(
    new Request("https://example.test/member/api/recovery/complaint-evidence", {
      method: "POST",
      body: form,
    }),
    testEnv(),
  );

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.complaint.lane, "client");
  assert.equal(body.complaint.evidence.total_files, 1);
  assert.equal(body.storage.case_record.persisted, true);
  assert.equal(body.storage.board_card.persisted, true);
});

test("complaint intake rejects non multipart requests", async () => {
  const res = await worker.fetch(
    new Request("https://example.test/member/api/recovery/complaint-evidence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ok: true }),
    }),
    testEnv(),
  );
  assert.equal(res.status, 415);
  const body = await res.json();
  assert.equal(body.error, "invalid_content_type");
});

const CONTACT = "081-234-5678 / jet@example.test / https://t.me/jet";

function alertEnv(overrides = {}) {
  const alerts = [];
  const env = {
    ...testEnv(),
    AUTH_SERVICE_CARE_TO_TELEGRAM: "fixture-care",
    AIRTABLE_API_TOKEN: "fixture-airtable",
    AIRTABLE_BASE_ID: "appFixture",
    AIRTABLE_PRIVATE_CARE_CASES_TABLE: "tblFixture",
    TELEGRAM_WORKER: {
      async fetch(request) {
        alerts.push({ url: request.url, auth: request.headers.get("authorization"), body: await request.json() });
        return Response.json({ ok: true });
      },
    },
    ...overrides,
  };
  return { env, alerts };
}

function mockAirtable(t) {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    assert.match(String(url), /^https:\/\/api\.airtable\.com\//);
    if (init.method !== "POST") return Response.json({ records: [] });
    writes.push(JSON.parse(init.body).fields);
    return Response.json({ id: "recFixture" });
  });
  return writes;
}

async function submit(env) {
  const form = new FormData();
  form.set("lane", "model");
  form.set("client_name", "ชื่อทดสอบ");
  form.set("contact", CONTACT);
  form.set("recovery_category", "privacy");
  form.set("urgency", "sensitive");
  form.set("lane_statement", "ข้อความทดสอบ โทร 081-234-5678");
  form.set("statement", `ติดต่อกลับ: ${CONTACT}`);
  const res = await worker.fetch(
    new Request("https://example.test/member/api/recovery/complaint-evidence", { method: "POST", body: form }),
    env,
  );
  return { status: res.status, text: await res.text() };
}

test("a new case alerts Telegram with a summary only", async (t) => {
  mockAirtable(t);
  const { env, alerts } = alertEnv();
  const { status, text } = await submit(env);
  assert.equal(status, 200);
  assert.equal(JSON.parse(text).storage.telegram.forwarded, true);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].url, "https://telegram-worker.internal/telegram/internal/complaint");
  assert.equal(alerts[0].auth, "Bearer fixture-care");
  assert.equal(alerts[0].body.case_url, "https://airtable.com/appFixture/tblFixture/recFixture");
  assert.equal(alerts[0].body.complaint.category, "privacy");
  assert.equal(alerts[0].body.complaint.urgency, "sensitive");
  assert.doesNotMatch(JSON.stringify(alerts), /ชื่อทดสอบ|ข้อความทดสอบ|081-234|example\.test|t\.me/);
});

test("contact details reach the private case and nowhere public", async (t) => {
  const writes = mockAirtable(t);
  const { env } = alertEnv();
  const { text } = await submit(env);
  assert.ok(writes[0].internal_note.endsWith(`ติดต่อกลับ: ${CONTACT}`));
  assert.equal(JSON.parse(writes[0].payload_json).contact, CONTACT);
  assert.doesNotMatch(writes[0].public_status_note_th, /081-234/);
  assert.doesNotMatch(text, /081-234|jet@|t\.me/);
  const id = JSON.parse(text).complaint.complaint_id;
  assert.equal(JSON.parse(await env.SIGIL_BOARD_KV.get(`mmd:private-care:complaint:v1:id:${id}`)).contact, CONTACT);
  assert.doesNotMatch(await env.SIGIL_BOARD_KV.get("sigil:board:v1:cards"), /081-234|jet@|t\.me/);
  const lookup = await worker.fetch(new Request(`https://example.test/member/api/recovery/complaint-status?id=${id}`), env);
  assert.equal(lookup.status, 200);
  assert.doesNotMatch(await lookup.text(), /081-234|jet@|t\.me/);
});

for (const [label, overrides, reason] of [
  ["missing secret", { AUTH_SERVICE_CARE_TO_TELEGRAM: undefined }, "telegram_not_configured"],
  ["rejected send", { TELEGRAM_WORKER: { fetch: async () => Response.json({ ok: false }, { status: 502 }) } }, "telegram_rejected"],
  ["unreachable worker", { TELEGRAM_WORKER: { fetch: async () => { throw new Error("offline"); } } }, "telegram_unreachable"],
]) {
  test(`the case is still accepted when the alert fails: ${label}`, async (t) => {
    mockAirtable(t);
    const log = t.mock.method(console, "error", () => {});
    const { status, text } = await submit(alertEnv(overrides).env);
    assert.equal(status, 200);
    assert.equal(JSON.parse(text).storage.case_record.persisted, true);
    assert.deepEqual(JSON.parse(text).storage.telegram, { forwarded: false, reason });
    assert.equal(log.mock.callCount(), 1);
  });
}

for (const field of ["statement", "lane_statement"]) {
  test(`LINE contact repeated in ${field} stays in private storage`, async (t) => {
    const writes = mockAirtable(t);
    const { env, alerts } = alertEnv({ COMPLAINT_EVIDENCE_R2: { async put() {} } });
    const form = new FormData();
    const contact = "@qa_line_only";
    form.set("contact", contact);
    form.set(field, "ติดต่อกลับ: " + contact);
    form.set("client_name", "Private Reporter");
    form.set("client_statement", "LINE qa_line_only");
    form.append("client_evidence[]", new File(["qa"], "qa_line_only.png", { type: "image/png" }));
    const res = await worker.fetch(new Request("https://example.test/member/api/recovery/complaint-evidence", {
      method: "POST", body: form,
    }), env);
    assert.equal(res.status, 200);
    const result = await res.json();
    assert.equal(result.complaint.evidence.total_files, 1);
    assert.equal(result.storage.r2.stored_files, 1);
    assert.equal(JSON.parse(writes[0].payload_json).contact, contact);
    assert.ok(writes[0].internal_note.includes(contact));
    const { cards } = JSON.parse(await env.SIGIL_BOARD_KV.get("sigil:board:v1:cards"));
    assert.equal(cards.length, 1);
    assert.equal(alerts.length, 1);
    for (const output of [cards, result, alerts[0].body]) {
      assert.doesNotMatch(JSON.stringify(output), /qa_line_only|Private Reporter/i);
    }
  });
}

test("storage errors cannot reflect contact details into the receipt", async (t) => {
  const fail = async () => { throw new Error(CONTACT); };
  t.mock.method(globalThis, "fetch", fail);
  const { env } = alertEnv({
    SIGIL_BOARD_KV: { get: async () => null, put: fail },
    COMPLAINT_GOOGLE_DRIVE_WEBHOOK_URL: "https://example.test/drive",
  });
  const { text } = await submit(env);
  assert.doesNotMatch(text, /081-234|jet@|t\.me/);
  const { storage } = JSON.parse(text);
  for (const name of ["case_record", "board_card", "airtable"]) assert.equal(storage[name].persisted, false);
  assert.equal(storage.google_drive.forwarded, false);
});
