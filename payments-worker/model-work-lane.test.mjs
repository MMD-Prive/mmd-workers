import assert from "node:assert/strict";
import { test } from "node:test";
import { handleCanonicalConfirmLink } from "./canonical-confirm-link.js";
import { run as createJob } from "../admin-worker/test/fixtures/create-job-form-runtime.mjs";

const laneField = "fldzYGziqLqTQaoaK";
const sessionsTable = "tblC98mKWbzmPuNzX";
const paymentsTable = "tblWGGJJOx5eBvBZJ";
const base = {
  session_id: "sess_synthetic_lane", payment_ref: "pay_synthetic_lane",
  client_name: "Synthetic Client", model_name: "Synthetic Model", job_type: "event",
  job_date: "2026-12-20", start_time: "19:00", end_time: "21:00",
  location_name: "Synthetic Venue", amount_thb: 10000, pay_model_thb: 7000,
  payment_type: "full",
};

async function issue(body, { existing, fieldName = laneField } = {}) {
  const calls = [], kv = new Map();
  const env = {
    AIRTABLE_BASE_ID: "synthetic-base", AIRTABLE_API_KEY: "synthetic-key",
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: "synthetic-service", PAYMENT_CONFIRMATION_SIGNING_SECRET: "synthetic-signing",
    AT_SESSIONS__MODEL_WORK_LANE: fieldName,
    PAY_SESSIONS_KV: { async put(k, v) { kv.set(k, v); }, async get(k) { return kv.get(k) ?? null; } },
    AIRTABLE_HTTP: { async fetch(request) {
      const url = new URL(request.url);
      assert.equal(url.hostname, "api.airtable.com");
      const table = url.pathname.split("/")[3];
      assert.ok([sessionsTable, paymentsTable].includes(table), "only canonical fixture tables may be read or written");
      const data = request.method === "GET" ? null : await request.json();
      calls.push({ table, method: request.method, data });
      if (request.method === "GET") return Response.json({ records: table === sessionsTable && existing
        ? [{ id: "recSYNTHETIC00001", fields: existing }] : [] });
      if (request.method === "PATCH") return Response.json({ id: "recSYNTHETIC00001", fields: { ...existing, ...data.fields } });
      assert.equal(request.method, "POST");
      return Response.json({ records: [{ id: "recSYNTHETIC00001", fields: data.records[0].fields }] });
    } },
  };
  const response = await handleCanonicalConfirmLink(new Request("https://mmdbkk.com/v1/confirm/link", {
    method: "POST", headers: { "content-type": "application/json", "x-internal-token": "synthetic-service" },
    body: JSON.stringify({ ...base, ...body }),
  }), env);
  return { status: response.status, body: await response.json(), calls, kv };
}

for (const lane of ["public_model", "private_model", "needs_review"]) {
  test(`canonical issuer persists explicitly assigned ${lane} without reading profile or membership`, async () => {
    const result = await issue({ model_work_lane: lane, job_visibility: lane === "public_model" ? "private" : "public" });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const created = result.calls.find(call => call.table === sessionsTable && call.method === "POST").data.records[0].fields;
    assert.equal(created[laneField], lane);
    assert.equal(created.fldlTO5aNfqUmlNWm, 7000);
    assert.equal(result.calls.some(call => ![sessionsTable, paymentsTable].includes(call.table)), false);
  });
}

test("legacy create without an explicit money lane stays needs_review despite Public or Private hints", async () => {
  for (const job_visibility of ["public", "private", undefined]) {
    const result = await issue({ job_visibility, work_type: "public", model: { booking_visibility: "public" } });
    assert.equal(result.status, 200);
    assert.equal(result.calls.find(call => call.table === sessionsTable && call.method === "POST").data.records[0].fields[laneField], "needs_review");
  }
});

test("malformed money policy fails before a Session, Payment or token write", async () => {
  for (const model_work_lane of ["public", "private", "PUBLIC_MODEL", " public_model", "other", [], {}, true, 1]) {
    const result = await issue({ model_work_lane });
    assert.equal(result.status, 400);
    assert.equal(result.body.error, "model_work_lane_invalid");
    assert.equal(result.calls.length, 0);
    assert.equal(result.kv.size, 0);
  }
});

test("reissue preserves an existing assigned lane when older callers omit the field", async () => {
  for (const lane of ["public_model", "private_model"]) {
    for (const key of [laneField, "model_work_lane"]) {
      const result = await issue({}, { existing: { [key]: lane } });
      assert.equal(result.status, 200);
      const patch = result.calls.find(call => call.table === sessionsTable && call.method === "PATCH").data.fields;
      assert.equal(Object.hasOwn(patch, laneField), false);
    }
  }
});

test("reissue accepts the same explicit lane but rejects a policy switch or downgrade before writing", async () => {
  for (const current of ["public_model", "private_model"]) {
    const same = await issue({ model_work_lane: current }, { existing: { [laneField]: current } });
    assert.equal(same.status, 200);
    for (const next of [current === "public_model" ? "private_model" : "public_model", "needs_review"]) {
      const result = await issue({ model_work_lane: next }, { existing: { [laneField]: current } });
      assert.equal(result.status, 409);
      assert.equal(result.body.error, "model_work_lane_conflict");
      assert.ok(result.calls.every(call => call.method === "GET"));
      assert.equal(result.kv.size, 0);
    }
  }
});

test("an explicit owner assignment may resolve an empty/review lane, but not an unknown stored value", async () => {
  for (const current of [undefined, "", "needs_review"]) {
    const result = await issue({ model_work_lane: "private_model" }, { existing: { [laneField]: current } });
    assert.equal(result.status, 200);
    assert.equal(result.calls.find(call => call.table === sessionsTable && call.method === "PATCH").data.fields[laneField], "private_model");
  }
  const ambiguous = await issue({ model_work_lane: "public_model" }, { existing: { [laneField]: ["private_model", "public_model"] } });
  assert.equal(ambiguous.status, 409);
  assert.ok(ambiguous.calls.every(call => call.method === "GET"));
});

test("configured canonical field names remain usable without changing the lane decision", async () => {
  const result = await issue({ model_work_lane: "private_model" }, { fieldName: "model_work_lane" });
  assert.equal(result.status, 200);
  const created = result.calls.find(call => call.table === sessionsTable && call.method === "POST").data.records[0].fields;
  assert.equal(created.model_work_lane, "private_model");
  assert.equal(Object.hasOwn(created, laneField), false);
});

test("authenticated Admin create rejects an invalid lane before calling the Payments issuer", async () => {
  const result = await createJob({
    client_id: "recCLIENT00000001", client_name: "Client", client_lineage: { client_id: "recCLIENT00000001" },
    model: { model_id: "recMODEL000000001", model_name: "Mira" }, model_source_choice: "direct",
    job_visibility: "public", job_type: "event", model_work_lane: "anything",
    job_date: "2026-12-20", start_time: "19:00", end_time: "21:00", location_name: "Synthetic Venue",
    amount_thb: 10000, payment_type: "full",
  });
  assert.equal(result.status, 400, JSON.stringify(result.data));
  assert.equal(result.data.error?.code, "model_work_lane_invalid");
  assert.equal(result.issuances.length, 0);
  assert.equal(result.records.size, 0);
});
