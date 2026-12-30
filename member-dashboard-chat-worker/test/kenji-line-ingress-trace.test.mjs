import assert from "node:assert/strict";
import test from "node:test";

import {
  buildKenjiLineIngressSnapshot,
  handleKenjiLineWithIngressTrace,
  archiveExpiredKenjiLineIngressTraces,
} from "../src/kenji-line-ingress-trace.mjs";

async function withFetch(mock, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("LINE ingress snapshot hashes identifiers and excludes raw customer payload", async () => {
  const rawDestination = "U-destination-raw-secret";
  const rawUserId = "Uraw-user-id-do-not-store";
  const rawReplyToken = "reply-token-do-not-store";
  const rawWebhookEventId = "01RAW-WEBHOOK-EVENT-ID";
  const rawMessage = "ขอเช็กสถานะสมาชิกหน่อยครับ secret-body";
  const rawSignature = "raw-line-signature-value";
  const raw = JSON.stringify({
    destination: rawDestination,
    events: [{
      type: "message",
      mode: "active",
      replyToken: rawReplyToken,
      webhookEventId: rawWebhookEventId,
      deliveryContext: { isRedelivery: false },
      source: { type: "user", userId: rawUserId },
      message: { id: "msg-privacy", type: "text", text: rawMessage },
    }],
  });
  const request = new Request("https://mmdbkk.com/webhooks/line", {
    method: "POST",
    headers: { "content-type": "application/json", "x-line-signature": rawSignature },
    body: raw,
  });

  const snapshot = await buildKenjiLineIngressSnapshot(request, raw, "2026-09-07T15:45:00.000Z");
  const serialized = JSON.stringify(snapshot);
  assert.equal(snapshot.event_count, 1);
  assert.equal(snapshot.event_type, "message");
  assert.equal(snapshot.event_mode, "active");
  assert.equal(snapshot.source_type, "user");
  assert.equal(snapshot.message_type, "text");
  assert.equal(snapshot.signature_present, true);
  assert.equal(snapshot.destination_hash.length, 24);
  assert.equal(snapshot.webhook_event_id_hash.length, 24);
  for (const forbidden of [rawDestination, rawUserId, rawReplyToken, rawWebhookEventId, rawMessage, rawSignature]) {
    assert.equal(serialized.includes(forbidden), false, `ingress snapshot leaked ${forbidden}`);
  }
});

test("LINE ingress trace persists before handler without mutating signed request", async () => {
  const env = {
    AIRTABLE_API_KEY: "airtable-token",
    AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg",
    AIRTABLE_TABLE_LINE_WEBHOOK_INGRESS_TRACE_ID: "tblPpkRvqCoTKVlzj",
    KENJI_LINE_INGRESS_TRACE_ENABLED: "true",
  };
  const rawDestination = "Udestination-private";
  const rawUserId = "Ucustomer-private";
  const rawReplyToken = "reply-private";
  const rawWebhookEventId = "webhook-private";
  const rawMessage = "ข้อความลูกค้าที่ห้ามเข้า trace";
  const rawSignature = "signed-header-must-remain-identical";
  const raw = JSON.stringify({
    destination: rawDestination,
    events: [{
      type: "message",
      mode: "standby",
      replyToken: rawReplyToken,
      webhookEventId: rawWebhookEventId,
      deliveryContext: { isRedelivery: false },
      source: { type: "user", userId: rawUserId },
      message: { id: "msg-ingress-test", type: "text", text: rawMessage },
    }],
  });
  const request = new Request("https://mmdbkk.com/webhooks/line", {
    method: "POST",
    headers: { "content-type": "application/json", "x-line-signature": rawSignature },
    body: raw,
  });
  const waitUntil = [];
  const writes = { create: null, complete: null };
  let handlerBody = "";
  let handlerSignature = "";

  const response = await withFetch(async (url, init = {}) => {
    const target = String(url);
    assert.match(target, /tblPpkRvqCoTKVlzj/);
    if (init.method === "POST") {
      writes.create = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "rec-ingress-trace" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (init.method === "PATCH") {
      writes.complete = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "rec-ingress-trace" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch ${target}`);
  }, async () => {
    const tracedResponse = await handleKenjiLineWithIngressTrace({
      request,
      env,
      ctx: { waitUntil: (promise) => waitUntil.push(promise) },
      handler: async (originalRequest) => {
        handlerSignature = originalRequest.headers.get("x-line-signature") || "";
        handlerBody = await originalRequest.text();
        return new Response("handler-ok", {
          status: 202,
          headers: {
            "x-mmd-worker": "member-dashboard-chat-worker",
            "x-mmd-kenji-runtime": "seed-pack-v1",
            "x-mmd-kenji-intent-refined": "membership_status",
          },
        });
      },
    });
    await Promise.allSettled(waitUntil);
    return tracedResponse;
  });

  assert.equal(response.status, 202);
  assert.equal(await response.text(), "handler-ok");
  assert.equal(handlerBody, raw);
  assert.equal(handlerSignature, rawSignature);
  assert.equal(writes.create?.fields?.event_mode, "standby");
  assert.equal(writes.create?.fields?.trace_status, "ingress_captured");
  assert.equal(writes.complete?.fields?.handler_status, 202);
  assert.equal(writes.complete?.fields?.handler_runtime, "seed-pack-v1");
  assert.equal(writes.complete?.fields?.intent_refined, "membership_status");
  assert.equal(writes.complete?.fields?.runtime_entered, true);
  assert.equal(writes.complete?.fields?.trace_status, "completed");

  const persisted = JSON.stringify([writes.create, writes.complete]);
  for (const forbidden of [rawDestination, rawUserId, rawReplyToken, rawWebhookEventId, rawMessage, rawSignature]) {
    assert.equal(persisted.includes(forbidden), false, `persisted ingress trace leaked ${forbidden}`);
  }
});

test("LINE ingress trace persistence failure never blocks canonical handler", async () => {
  const env = {
    AIRTABLE_API_KEY: "airtable-token",
    AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg",
    KENJI_LINE_INGRESS_TRACE_ENABLED: "true",
  };
  const request = new Request("https://mmdbkk.com/webhooks/line", {
    method: "POST",
    headers: { "content-type": "application/json", "x-line-signature": "present" },
    body: JSON.stringify({ events: [] }),
  });
  const pending = [];
  let handlerCalls = 0;

  const response = await withFetch(async () => {
    throw new Error("airtable unavailable");
  }, async () => {
    const tracedResponse = await handleKenjiLineWithIngressTrace({
      request,
      env,
      ctx: { waitUntil: (promise) => pending.push(promise) },
      handler: async () => {
        handlerCalls += 1;
        return new Response("still-ok", { status: 200 });
      },
    });
    await Promise.allSettled(pending);
    return tracedResponse;
  });

  assert.equal(handlerCalls, 1);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "still-ok");
});

function traceRetentionFixture({ corrupt = false, changed = false, ineligible = false, prod = false } = {}) {
  const objects = new Map(); let reads = 0, deletes = 0;
  const row = { id: "rec00000000000001", createdTime: "2026-12-01T00:00:00Z",
    fields: { trace_status: "completed", handler_status: ineligible ? 500 : 200,
      retention_expires_at: "2026-12-08T00:00:00Z", safe_error: "" } };
  const baseId = prod ? "appsV1ILPRfIjkaYg" : "app00000000000000";
  return { objects, counters: () => ({ reads, deletes }), env: { AIRTABLE_API_KEY: "synthetic-key",
    AIRTABLE_BASE_ID: baseId, MMD_AIRTABLE_ARCHIVE_MODE: "qa", MMD_AIRTABLE_ARCHIVE_QA_BASE_ID: baseId,
    MMD_AIRTABLE_ARCHIVE: { async put(k, v) { objects.set(k, v); }, async get(k) {
      return objects.has(k) ? { async text() { return corrupt ? "wrong" : objects.get(k); } } : null;
    } },
    AIRTABLE_HTTP: { async fetch(req) {
      if (req.method === "DELETE") {
        deletes++; assert.equal(objects.size, 1);
        return Response.json({ records: [{ id: row.id, deleted: true }] });
      }
      reads++;
      return Response.json({ records: [changed && reads === 2 ?
        { ...row, fields: { ...row.fields, safe_error: "incident" } } : row] });
    } }
  } };
}
const retentionNow = new Date("2026-12-28T00:00:00Z");
test("QA archive expired completed trace verifies backup and reread before delete", async () => {
  const f = traceRetentionFixture();
  const result = await archiveExpiredKenjiLineIngressTraces(f.env, retentionNow);
  assert.equal(result.deleted, 1); assert.deepEqual(f.counters(), { reads: 2, deletes: 1 });
  assert.equal(JSON.parse([...f.objects.values()][0]).records.length, 1);
});
test("QA trace archive refuses backup mismatch, changed and error rows", async () => {
  for (const opts of [{ corrupt: true }, { changed: true }, { ineligible: true }]) {
    const f = traceRetentionFixture(opts);
    await assert.rejects(() => archiveExpiredKenjiLineIngressTraces(f.env, retentionNow));
    assert.equal(f.counters().deletes, 0);
  }
});
test("QA trace archive blocks production regardless of flag", async () => {
  const f = traceRetentionFixture({ prod: true });
  assert.equal((await archiveExpiredKenjiLineIngressTraces(f.env, retentionNow)).skipped, true);
  assert.deepEqual(f.counters(), { reads: 0, deletes: 0 });
});
