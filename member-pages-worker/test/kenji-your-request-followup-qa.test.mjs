import test from "node:test";
import assert from "node:assert/strict";
import { qaCaptureKenjiYourRequestAnswer, handleMemberCustomerRequest } from "../src/member-customer-requests.js";
import { CustomerRequestMutationCoordinator } from "../src/customer-request-mutation-live.js";
import { resolveCanonicalKenjiLineIdentity } from "../../member-dashboard-chat-worker/src/kenji-line-canonical-client-resolution.mjs";

const NOW = Date.parse("2026-12-15T07:00:00Z");
const LINE_A = "U" + "a".repeat(32), LINE_B = "U" + "b".repeat(32);
const CLIENT_A = "recQaClientAAAAAAA", CLIENT_B = "recQaClientBBBBBBB";
const REQUEST_A = "req_kenji_fixture_a001", REQUEST_B = "req_kenji_fixture_b001", REQUEST_A2 = "req_kenji_fixture_a002";
const PROMPT_A = "qa_followup_fixture_a001", PROMPT_B = "qa_followup_fixture_b001", PROMPT_A2 = "qa_followup_fixture_a002";
const LINK = "fld9gMhvFWegM345O";

function fixtureRecord(suffix, line, client, requestId, promptId) {
  const payload = { schema: "mmd_customer_request_v1", request_type: "your_request",
    line_user_id: line, canonical_client_id: client, request_id: requestId, status: "needs_more_info", visibility: "internal_only",
    customer: { preferences: "fixture only" }, model: { display_name: "Fixture Model", reason: "Original customer request", audience: "public" },
    evidence_ids: ["evidence_" + "f".repeat(32)], created_at: new Date(NOW - 60_000).toISOString(),
    kenji_followup: { mode: "fixture", state: "awaiting_answer", request_id: requestId, followup_id: promptId,
      line_user_id: line, canonical_client_id: client, created_at: new Date(NOW - 30_000).toISOString(), expires_at: new Date(NOW + 60_000).toISOString() } };
  return { id: "recQaRequest" + suffix.repeat(6), fields: { line_user_id: line, [LINK]: [client], payload_json: JSON.stringify(payload), admin_note: "Keep original note" } };
}

function state() {
  const values = new Map(); let tail = Promise.resolve();
  return { storage: { async get(k) { return structuredClone(values.get(k)); }, async put(k, v) { values.set(k, structuredClone(v)); }, async delete(k) { values.delete(k); } },
    blockConcurrencyWhile(fn) { const result = tail.then(fn); tail = result.catch(() => {}); return result; } };
}

function fixture() {
  const records = [fixtureRecord("A", LINE_A, CLIENT_A, REQUEST_A, PROMPT_A), fixtureRecord("B", LINE_B, CLIENT_B, REQUEST_B, PROMPT_B), fixtureRecord("C", LINE_A, CLIENT_A, REQUEST_A2, PROMPT_A2)];
  const clients = [{ id: CLIENT_A, fields: { line_user_id: LINE_A } }, { id: CLIENT_B, fields: { line_user_id: LINE_B } }];
  const rename = clients.map(c => ({ id: c.id + "R", fields: { "LINE User ID": c.fields.line_user_id, "Current LINE Rename": "Same fixture display name", "Canonical Client": [c.id] } }));
  const leases = new Map(), writes = [], settings = { failedRead: false, writeMode: "normal" };
  const env = { KENJI_YOUR_REQUEST_QA: "1", AIRTABLE_BASE_ID: "app-kenji-followup-fixture", AIRTABLE_API_KEY: "fixture-only",
    CUSTOMER_REQUEST_MUTATION: { idFromName: x => x, get(name) {
      if (!leases.has(name)) leases.set(name, new CustomerRequestMutationCoordinator(state()));
      return { fetch: (url, init) => leases.get(name).fetch(new Request(url, init)) };
    } },
    AIRTABLE_HTTP: { async fetch(input, init) {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      assert.equal(url.host, "api.airtable.com");
      const [, , base, table, recordId] = url.pathname.split("/").map(decodeURIComponent);
      assert.equal(base, env.AIRTABLE_BASE_ID);
      const formula = url.searchParams.get("filterByFormula") || "";
      if (table === "Clients" || table === "tblVv58TCbwh5j1fS") {
        if (settings.failedRead) return Response.json({}, { status: 503 });
        return Response.json({ records: clients.filter(c => formula.includes(c.fields.line_user_id)) });
      }
      if (table === "MMD — LINE OFC Client Import Staging") return Response.json({ records: rename.filter(c => formula.includes(c.fields["LINE User ID"])) });
      if (table === "MMD — Console Inbox" && req.method === "GET") return Response.json({ records });
      if (table === "MMD — Console Inbox" && req.method === "PATCH") {
        writes.push(recordId);
        const row = records.find(r => r.id === recordId);
        assert.ok(row);
        const fields = (await req.json()).fields;
        if (settings.writeMode === "no_persist") return Response.json({ id: row.id, fields });
        Object.assign(row.fields, fields);
        if (settings.writeMode === "lost_ack") return Response.json({}, { status: 503 });
        return Response.json(row);
      }
      throw new Error("Fixture attempted unapproved network/path");
    } }
  };
  const payload = i => JSON.parse(records[i].fields.payload_json);
  const change = (i, fn) => { const p = payload(i); fn(p); records[i].fields.payload_json = JSON.stringify(p); };
  const event = (line = LINE_A, text = PROMPT_A + " งบ 15,000 วันที่ 20 ธ.ค.", id = "10001") =>
    ({ type: "message", timestamp: NOW - 1, source: { type: "user", userId: line }, message: { type: "text", id, text } });
  const run = async ({ e = event(), requestId = REQUEST_A, followupId = PROMPT_A, environment = env, identity } = {}) => {
    const priorFetch = globalThis.fetch;
    globalThis.fetch = (url, init) => env.AIRTABLE_HTTP.fetch(url, init);
    try {
      const resolvedIdentity = identity ?? await resolveCanonicalKenjiLineIdentity({ env, event: e });
      return await qaCaptureKenjiYourRequestAnswer({ env: environment, event: e, resolvedIdentity, requestId, followupId, now: NOW });
    } finally { globalThis.fetch = priorFetch; }
  };
  return { env, records, clients, rename, settings, writes, payload, change, event, run };
}

async function status(response, expected, code) {
  assert.equal(response.status, expected);
  const body = await response.json();
  if (code) assert.equal(body.error?.code, code);
  return body;
}

test("QA A/B: canonical recipient and existing request readback; no overwrite of original request/photo/other account", async () => {
  const f = fixture();
  const original = f.payload(0), other = structuredClone(f.records[1]), sameAccountOther = structuredClone(f.records[2]);
  const a = await status(await f.run(), 200);
  assert.equal(a.send_locked, true);
  assert.equal(a.idempotent, false);
  const after = f.payload(0);
  assert.equal(after.kenji_followup.state, "answered");
  assert.match(after.kenji_followup.answer.text, /15,000/);
  assert.deepEqual(after.model, original.model);
  assert.deepEqual(after.evidence_ids, original.evidence_ids);
  assert.deepEqual(after.customer, original.customer);
  assert.equal(after.status, original.status);
  assert.equal(f.records[0].fields.admin_note, "Keep original note");
  assert.deepEqual(f.records[1], other);
  assert.deepEqual(f.records[2], sameAccountOther);
  const b = await status(await f.run({ e: f.event(LINE_B, PROMPT_B + " งบ 8,000", "10002"), requestId: REQUEST_B, followupId: PROMPT_B }), 200);
  assert.equal(b.send_locked, true);
  assert.match(f.payload(1).kenji_followup.answer.text, /8,000/);
  assert.match(f.payload(0).kenji_followup.answer.text, /15,000/);
  assert.equal(f.writes.length, 2);
});

test("QA redelivery: duplicate accepted once; conflicting or second reply never overwrites", async () => {
  const f = fixture();
  await status(await f.run(), 200);
  assert.equal((await status(await f.run(), 200)).idempotent, true);
  await status(await f.run({ e: f.event(LINE_A, PROMPT_A + " งบเปลี่ยน", "10001") }), 409, "FOLLOWUP_ALREADY_ANSWERED");
  await status(await f.run({ e: f.event(LINE_A, PROMPT_A + " ข้อความใหม่", "10003") }), 409, "FOLLOWUP_ALREADY_ANSWERED");
  assert.equal(f.writes.length, 1);
});

test("QA recipient isolation: same name; wrong LINE, wrong original request, wrong prompt, forged identity", async () => {
  const f = fixture(), before = structuredClone(f.records);
  await status(await f.run({ e: f.event(LINE_B) }), 404, "REQUEST_NOT_FOUND");
  await status(await f.run({ requestId: REQUEST_A2 }), 409, "FOLLOWUP_NOT_BOUND");
  await status(await f.run({ e: f.event(LINE_A, "MY STATUS") }), 409, "FOLLOWUP_REFERENCE_REQUIRED");
  await status(await f.run({ identity: { resolved: true, client_record_id: CLIENT_B } }), 403, "RECIPIENT_UNVERIFIED");
  assert.deepEqual(f.records, before);
  assert.equal(f.writes.length, 0);
});

test("QA identity ambiguity, missing LINE, group, conflicting rename, directory outage are all blocked", async () => {
  const f = fixture();
  const group = f.event(); group.source.type = "group";
  await status(await f.run({ e: group }), 400, "FOLLOWUP_EVENT_INVALID");
  f.clients.push({ id: "recDuplicateClientA", fields: { line_user_id: LINE_A } });
  await status(await f.run(), 403, "RECIPIENT_UNVERIFIED"); f.clients.pop();
  const removed = f.clients.shift();
  await status(await f.run(), 403, "RECIPIENT_UNVERIFIED"); f.clients.unshift(removed);
  f.rename[0].fields["Canonical Client"] = [CLIENT_B];
  await status(await f.run(), 403, "RECIPIENT_UNVERIFIED");
  f.rename[0].fields["Canonical Client"] = [CLIENT_A];
  f.settings.failedRead = true;
  await status(await f.run(), 403, "RECIPIENT_UNVERIFIED");
  assert.equal(f.writes.length, 0);
});

test("QA closed, archived, missing owner, expired and ambiguous request are blocked", async () => {
  const f = fixture();
  f.change(0, p => p.status = "closed");
  await status(await f.run(), 409, "FOLLOWUP_NOT_ACTIVE");
  f.change(0, p => { p.status = "needs_more_info"; p.archival = true; });
  await status(await f.run(), 404, "REQUEST_NOT_FOUND");
  f.change(0, p => { p.archival = false; p.canonical_client_id = CLIENT_B; });
  await status(await f.run(), 404, "REQUEST_NOT_FOUND");
  f.change(0, p => { p.canonical_client_id = CLIENT_A; p.kenji_followup.expires_at = new Date(NOW - 1).toISOString(); });
  await status(await f.run(), 409, "FOLLOWUP_NOT_ACTIVE");
  f.change(0, p => p.kenji_followup.expires_at = new Date(NOW + 1000).toISOString());
  f.records.push(structuredClone(f.records[0]));
  await status(await f.run(), 404, "REQUEST_NOT_FOUND");
  assert.equal(f.writes.length, 0);
});

test("QA unavailable mutation lock or unverified persistence: no success claim and no blind retry", async () => {
  const f = fixture();
  const noLock = { ...f.env, CUSTOMER_REQUEST_MUTATION: undefined };
  await status(await f.run({ environment: noLock }), 503, "REQUEST_MUTATION_UNAVAILABLE");
  assert.equal(f.writes.length, 0);
  f.settings.writeMode = "no_persist";
  await status(await f.run(), 503, "REQUEST_QUEUE_WRITE_UNCERTAIN");
  assert.equal(f.payload(0).kenji_followup.state, "awaiting_answer");
  f.settings.writeMode = "normal";
  await status(await f.run(), 409, "REQUEST_MUTATION_UNCERTAIN");
  assert.equal(f.writes.length, 1);
});

test("QA lost write acknowledgement quarantines the request even when persistence happened", async () => {
  const f = fixture();
  f.settings.writeMode = "lost_ack";
  await status(await f.run(), 503, "REQUEST_QUEUE_WRITE_UNCERTAIN");
  assert.equal(f.payload(0).kenji_followup.state, "answered");
  await status(await f.run(), 409, "REQUEST_MUTATION_UNCERTAIN");
  assert.equal(f.writes.length, 1);
});

test("QA-only scope: flag off, non-fixture base, and the existing public endpoint cannot execute candidate", async () => {
  const f = fixture();
  await status(await f.run({ environment: { ...f.env, KENJI_YOUR_REQUEST_QA: "0" } }), 403, "SEND_LOCKED");
  await status(await f.run({ environment: { ...f.env, AIRTABLE_BASE_ID: "app-not-fixture" } }), 403, "SEND_LOCKED");
  const response = await handleMemberCustomerRequest(new Request("https://mmdbkk.com/member/api/liff/customer-requests", {
    method: "POST", headers: { origin: "https://mmdbkk.com", "content-type": "application/json" },
    body: JSON.stringify({ action: "qaCaptureKenjiYourRequestAnswer", request_id: REQUEST_A })
  }), f.env);
  await status(response, 401, "VERIFIED_MEMBER_SESSION_REQUIRED");
  assert.equal(f.writes.length, 0);
});
