import test from "node:test";
import assert from "node:assert/strict";
import { buildReconciliationAuditPreview, writeReconciliationAudit } from "../src/member-reconciliation-audit.js";

const SNAPSHOT = {
  schema_version: "my_mmd_entitlement_resolver_v1",
  source_status: "verified",
  evaluated_at: "2026-09-03T00:00:00.000Z",
  member_blocked: false,
  capability_state: {
    active: ["private_premium"],
    expiring_soon: [],
    grace: [],
    inactive: [],
  },
  access: {
    private_visibility_envelope: "premium",
    new_drive_grants_allowed: true,
    new_telegram_grants_allowed: true,
    new_protected_grants_allowed: true,
    secret_should_not_escape: "nope",
  },
  raw_airtable_rows: [{ token: "do-not-log" }],
};

const PLAN = {
  reason: "resolver_authoritative",
  desired: { drive_layers: ["standard", "premium"], telegram_rooms: [] },
  drive: { grant: ["premium"], retain: ["standard"], revoke: [] },
  telegram: { grant: [], retain: [], revoke: ["vip"] },
};

const OBSERVATIONS = {
  drive: { ok: true, payload: { drive_layers: ["standard"], raw_provider_token: "nope" } },
  telegram: { ok: true, payload: { telegram_rooms: ["vip"], invite_link: "nope" } },
};

test("audit preview contains canonical before/after trace without raw provider payloads", () => {
  const preview = buildReconciliationAuditPreview({
    member_email: "Member@Example.com",
    snapshot: SNAPSHOT,
    plan: PLAN,
    observations: OBSERVATIONS,
    applied: {
      drive: { ok: true, http_status: 200, payload: { ok: true, permission_id: "secret-ish" } },
      telegram: { ok: true, http_status: 200, payload: { ok: true, invite_link: "secret-ish" } },
    },
  });

  assert.equal(preview.identity_ref, "email:member@example.com");
  assert.deepEqual(preview.before, { drive_layers: ["standard"], telegram_rooms: ["vip"] });
  assert.deepEqual(preview.after.actions.drive, { grant: ["premium"], retain: ["standard"], revoke: [] });
  assert.deepEqual(preview.after.actions.telegram, { grant: [], retain: [], revoke: ["vip"] });
  assert.equal(preview.after.applied.drive.ok, true);
  assert.equal(preview.after.applied.telegram.ok, true);
  assert.equal("payload" in preview.after.applied.drive, false);
  assert.equal(preview.snapshot.schema_version, "my_mmd_entitlement_resolver_v1");
  assert.equal("raw_airtable_rows" in preview.snapshot, false);
  assert.equal("secret_should_not_escape" in preview.snapshot.access, false);
});

test("audit writer appends a bounded System — Access Log record", async () => {
  let written;
  const env = {
    AIRTABLE_API_KEY: "synthetic-test-key",
    AIRTABLE_BASE_ID: "app00000000000000",
    AIRTABLE_TABLE_ACCESS_LOG: "System — Access Log",
    AIRTABLE_HTTP: {
      async fetch(request) {
        assert.equal(request.method, "POST");
        written = await request.json();
        return new Response(JSON.stringify({ records: [{ id: "rec00000000000000" }] }), { status: 200, headers: { "content-type": "application/json" } });
      },
    },
  };

  const result = await writeReconciliationAudit(env, {
    member_email: "Member@Example.com",
    snapshot: SNAPSHOT,
    plan: PLAN,
    observations: OBSERVATIONS,
    applied: {
      drive: { ok: true, http_status: 200, payload: { ok: true, access_token: "never-log" } },
      telegram: { ok: false, http_status: 409, error: "telegram_revoke_failed", payload: { bot_token: "never-log" } },
    },
    ok: false,
    actor: "lifecycle_cron",
    source_ref: "lifecycle:2026-09-03T00:07:00.000Z",
    error_code: "telegram_revoke_failed",
  });

  assert.equal(result.ok, true);
  const fields = written.records[0].fields;
  assert.equal(fields["Member Email"], "member@example.com");
  assert.equal(fields["Identity Ref"], "email:member@example.com");
  assert.equal(fields.Action, "member_access_reconcile");
  assert.equal(fields.Target, "drive,telegram");
  assert.equal(fields.Result, "fail");
  assert.equal(fields.Actor, "lifecycle_cron");
  assert.equal(fields["Source Ref"], "lifecycle:2026-09-03T00:07:00.000Z");
  assert.equal(fields.Reason, "resolver_authoritative");
  assert.equal(fields["Error Code"], "telegram_revoke_failed");
  assert.match(fields["Event ID"], /^mmdar_/);
  assert.doesNotMatch(fields["After JSON"], /never-log/);
  assert.doesNotMatch(fields["Snapshot JSON"], /do-not-log|nope/);
  assert.deepEqual(JSON.parse(fields["Before JSON"]), { drive_layers: ["standard"], telegram_rooms: ["vip"] });
});

test("audit writer fails visibly when access log write fails", async () => {
  const env = {
    AIRTABLE_API_KEY: "synthetic-test-key",
    AIRTABLE_BASE_ID: "app00000000000000",
    AIRTABLE_HTTP: { async fetch() { return new Response("{}", { status: 503 }); } },
  };
  await assert.rejects(() => writeReconciliationAudit(env, { member_email: "member@example.com", ok: true }), /reconciliation_audit_airtable_503/);
});

function qaBucket({ corrupt = false } = {}) {
  const objects = new Map();
  return { objects, async put(key, body) { objects.set(key, body); }, async get(key) {
    if (!objects.has(key)) return null;
    return { async text() { return corrupt ? "wrong" : objects.get(key); } };
  } };
}
function qaAuditEnv(bucket, onAirtable, baseId = "app00000000000000") {
  return { AIRTABLE_API_KEY: "test-only", AIRTABLE_BASE_ID: baseId,
    MMD_AIRTABLE_ARCHIVE_MODE: "qa", MMD_AIRTABLE_ARCHIVE_QA_BASE_ID: baseId,
    MMD_AIRTABLE_ARCHIVE: bucket, AIRTABLE_HTTP: { async fetch(req) {
      onAirtable(req); return Response.json({ records: [{ id: "rec00000000000000" }] });
    } } };
}
const noopPlan = { reason: "resolver_authoritative", drive: { grant: [], revoke: [] },
  telegram: { grant: [], revoke: [] } };
const noopAudit = { member_email: "member@example.invalid", ok: true, actor: "lifecycle_cron",
  reason: "resolver_authoritative", plan: noopPlan, snapshot: SNAPSHOT };

test("QA scheduled no-op archives verified bounded evidence without Airtable POST", async () => {
  const bucket = qaBucket(); let calls = 0;
  const result = await writeReconciliationAudit(qaAuditEnv(bucket, () => calls++), noopAudit);
  assert.equal(calls, 0); assert.equal(result.archived, true); assert.equal(result.record_id, null);
  assert.match(result.archive_key, /^qa\/app00000000000000\/access-noop\//);
  assert.equal(JSON.parse(bucket.objects.get(result.archive_key)).fields.Result, "success");
});
test("archive failure falls back to the existing Airtable audit", async () => {
  let calls = 0;
  const result = await writeReconciliationAudit(qaAuditEnv(qaBucket({ corrupt: true }), () => calls++), noopAudit);
  assert.equal(calls, 1); assert.equal(result.record_id, "rec00000000000000");
});
test("QA never archives actual grants, revokes, failures, or manual actions", async () => {
  const bucket = qaBucket(); let calls = 0; const env = qaAuditEnv(bucket, () => calls++);
  for (const change of [{ plan: PLAN }, { ok: false }, { actor: "trusted_internal_request" },
    { applied: { drive: { ok: false, error: "failed" } } }]) {
    await writeReconciliationAudit(env, { ...noopAudit, ...change });
  }
  assert.equal(calls, 4); assert.equal(bucket.objects.size, 0);
});
test("misconfigured QA mode cannot archive production base", async () => {
  const bucket = qaBucket(); let calls = 0;
  const env = qaAuditEnv(bucket, () => calls++, "appsV1ILPRfIjkaYg");
  await assert.rejects(() => writeReconciliationAudit(env, noopAudit), /archive_qa_isolation_required/);
  assert.equal(calls, 0); assert.equal(bucket.objects.size, 0);
});

test("deployed Auth fixture ID is accepted only with the fixture service", async () => {
  const bucket = qaBucket(); let calls = 0;
  const env = qaAuditEnv(bucket, () => calls++, "app_auth_staging_fixture");
  const result = await writeReconciliationAudit(env, noopAudit);
  assert.equal(result.archived, true); assert.equal(calls, 0);
  assert.match(result.archive_key, /^qa\/app_auth_staging_fixture\//);
  await assert.rejects(() => writeReconciliationAudit({ ...env, AIRTABLE_HTTP: undefined }, noopAudit), /archive_qa_isolation_required/);
});

test("guarded cron retains full verified no-op evidence and keeps exceptions on the ledger", async () => {
  const bucket = qaBucket(); let calls = 0;
  const env = qaAuditEnv(bucket, () => calls++);
  const input = { ...noopAudit, reason: "reconciled", source_ref: "lifecycle:2026-12-28T01:07:00.000Z",
    observations: { drive: { ok: true, payload: { drive_layers: ["standard"] } } }, applied: {},
    plan: { ...noopPlan, drive: { ...noopPlan.drive, retain: ["standard"] } } };
  const audit = await writeReconciliationAudit(env, input);
  assert.equal(audit.archived, true);
  assert.equal(calls, 0);
  const fields = JSON.parse(bucket.objects.get(audit.archive_key)).fields;
  assert.equal(fields.Reason, "reconciled");
  assert.equal(fields["Source Ref"], input.source_ref);
  const exceptions = [{ reason: "resolver_authoritative", review_required: true }, { source_ref: "manual" }, { observations: {} }, { review_required: true },
    { snapshot: {} }, { plan: PLAN }, { applied: { telegram: { ok: true } } },
    { applied: { drive: { ok: false, http_status: 409 } }, ok: false },
    { reason: "drive_partial_failure_retry_review", ok: false },
    { observations: { drive: { ok: false } } }, { applied: null }];
  for (const change of exceptions) {
    const result = await writeReconciliationAudit(env, { ...input, ...change });
    assert.ok(result.record_id);
  }
  assert.equal(calls, exceptions.length);
  assert.equal(bucket.objects.size, 1);
});
