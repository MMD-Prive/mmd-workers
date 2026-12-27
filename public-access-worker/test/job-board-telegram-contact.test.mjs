import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  handleJobBoardTelegramContact, handleJobBoardTelegramConsume,
  syncJobBoardTelegramContact, withJobBoardTelegramContact,
} from "../src/job-board-telegram-contact.js";

const ROOT = "public-job-board/v2";
const sha = value => createHash("sha256").update(value).digest("hex");
class R2 {
  rows = new Map(); revision = 0;
  async get(key) { const row = this.rows.get(key); return row ? { etag: row.etag, text: async () => row.body } : null; }
  async put(key, body, options = {}) {
    const old = this.rows.get(key);
    if (options.onlyIf?.etagDoesNotMatch === "*" && old || options.onlyIf?.etagMatches && old?.etag !== options.onlyIf.etagMatches) return null;
    const etag = `etag-${++this.revision}`;
    this.rows.set(key, { body: String(body), etag });
    return { etag };
  }
  data(key) { return this.rows.has(key) ? JSON.parse(this.rows.get(key).body) : null; }
}
async function fixture({ job = "JOB-TELEGRAM-FIXTURE", application = "APP-TELEGRAM-FIXTURE", anon = "anonymous-fixture-session", verified = false, draft = false } = {}) {
  const bucket = new R2();
  const env = { PUBLIC_ACCESS_EVIDENCE: bucket, PUBLIC_JOB_BOARD_SIGNING_SECRET: "local-fixture-telegram-signing-secret-at-least-32",
    MODEL_AUTH: { async fetch(request) {
      assert.deepEqual(await request.json(), { operation: "job_board_telegram_ready" });
      return Response.json({ ok: true, ready: true, schema: "mmd_job_board_telegram_contact_v1" });
    } } };
  const context = { jobId: job, applicationRef: application, anonymousId: anon, ...(verified ? { modelRecordId: "recAAAAAAAAAAAAAA" } : {}) };
  const row = { schema: "mmd_public_job_board_v2.application", job_id: job, application_ref: application,
    submission_status: draft ? "draft" : "submitted", form_version: "job-interest-short-v1", workflow_status: "candidate_pending_owner",
    identity: { identity_class: verified ? "VERIFIED_LINE_MODEL" : "UNVERIFIED_CANDIDATE", verified_model_record_id: verified ? context.modelRecordId : null },
    applicant: { nickname: "Fixture applicant", line_id: "unverified_handle" }, uploads: [{ slot: 1, key: "private-media-retained" }], controls: { auto_bind: false } };
  await bucket.put(`${ROOT}/applications/${job}/${application}.json`, JSON.stringify(row));
  await bucket.put(`${ROOT}/dedupe/${job}/${sha(`${job}:${anon}`)}.json`, JSON.stringify({ application_ref: application }));
  return { env, bucket, context, row };
}
function api(env, context, action = "start") {
  return handleJobBoardTelegramContact(new Request(`https://sigil.mmdbkk.com/public/api/jobs/${context.jobId}/telegram/${action}`, {
    method: action === "start" ? "POST" : "GET",
  }), env, context).then(r => r.json());
}
function consume(env, token, id = "123456789", extras = {}, headers = {}) {
  return handleJobBoardTelegramConsume(new Request("https://public-job-board.internal/__internal/job-board/telegram/consume", {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "admin-worker", ...headers },
    body: JSON.stringify({ start_arg: token, telegram_user_id: id, telegram_chat_id: id, telegram_username: "fixture_user", chat_type: "private", is_bot: false, ...extras }),
  }), env).then(r => r.json());
}
function tokenOf(result) { return new URL(result.connect_url).searchParams.get("start"); }
const rejects = (fn, code, status) => assert.rejects(fn, error => error.message === code && error.status === status);

test("post-submit Telegram start is opaque, stable across retries, and writes no Model or application data", async () => {
  const { env, bucket, context, row } = await fixture();
  const initial = await api(env, context, "status");
  assert.equal(initial.state, "not_connected");
  const first = await api(env, context);
  assert.equal(first.telegram_verified, false);
  assert.match(first.connect_url, /^https:\/\/t\.me\/mmdprivebot\?start=jbt_[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(first.expires_at) > Date.now() + 14 * 60 * 1000);
  assert.ok(Date.parse(first.expires_at) <= Date.now() + 15 * 60 * 1000);
  assert.equal((await api(env, context)).connect_url, first.connect_url);
  assert.equal((await api(env, context, "status")).state, "pending");
  assert.doesNotMatch(first.connect_url, /JOB-|APP-|anonymous|recAAAA|123456789/);
  assert.ok(![...bucket.rows.values()].some(r => r.body.includes(tokenOf(first))));
  assert.ok(![...bucket.rows.values()].some(r => r.body.includes(env.PUBLIC_JOB_BOARD_SIGNING_SECRET)));
  assert.deepEqual(bucket.data(`${ROOT}/applications/${context.jobId}/${context.applicationRef}.json`), row);
});

test("verified private-chat proof attaches only to the submitted application and never upgrades its Model identity", async () => {
  const { env, bucket, context, row } = await fixture();
  const before = bucket.rows.get(`${ROOT}/applications/${context.jobId}/${context.applicationRef}.json`);
  const start = await api(env, context), token = tokenOf(start);
  const verified = await consume(env, token);
  assert.equal(verified.newly_verified, true);
  const checked = await api(env, context, "status");
  assert.equal(checked.telegram_verified, true);
  assert.equal(checked.state, "verified");
  assert.equal(checked.telegram_username, "fixture_user");
  assert.equal(Object.hasOwn(checked, "telegram_user_id"), false);
  const sidecar = bucket.data(`${ROOT}/telegram-contacts/${context.jobId}/${context.applicationRef}.json`);
  assert.equal(sidecar.schema, "mmd_job_board_telegram_contact_v1");
  assert.equal(sidecar.telegram_user_id, "123456789");
  assert.equal(sidecar.verification, "telegram_bot_private_start");
  assert.equal(sidecar.notification_scope, "job_result");
  assert.equal(sidecar.actor_hash, sha(`${context.jobId}:${context.anonymousId}`));
  assert.deepEqual(await syncJobBoardTelegramContact(env, context), { ok: true, telegram_verified: true, application_refs: [context.applicationRef] });
  assert.equal(bucket.rows.get(`${ROOT}/applications/${context.jobId}/${context.applicationRef}.json`), before);
  const ownerView = await withJobBoardTelegramContact(env, row);
  assert.equal(ownerView.notification_contact.telegram.verified, true);
  assert.equal(ownerView.identity.identity_class, "UNVERIFIED_CANDIDATE");
  assert.equal(ownerView.identity.verified_model_record_id, null);
  assert.deepEqual(ownerView.uploads, row.uploads);
  assert.equal(Object.hasOwn(row, "notification_contact"), false);
  assert.equal((await api(env, context)).connect_url, null);
});

test("one proof cannot be consumed for a second Telegram account, including concurrent callers", async () => {
  const { env, bucket, context } = await fixture();
  const token = tokenOf(await api(env, context));
  const results = await Promise.allSettled([consume(env, token, "111111111"), consume(env, token, "222222222")]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const loser = results.find(r => r.status === "rejected").reason;
  assert.equal(loser.message, "telegram_contact_already_verified");
  assert.equal(loser.status, 409);
  const saved = bucket.data(`${ROOT}/telegram-contacts/${context.jobId}/${context.applicationRef}.json`);
  const replay = await consume(env, token, saved.telegram_user_id);
  assert.equal(replay.state, "already_verified");
  assert.equal(replay.newly_verified, false);
  assert.equal([...bucket.rows.keys()].filter(key => key.includes("/telegram-contacts/")).length, 1);
});

test("expired and superseded challenges fail while an explicit retry issues a fresh link", async () => {
  const { env, bucket, context } = await fixture();
  const old = tokenOf(await api(env, context));
  for (const [key, value] of [...bucket.rows]) {
    if (key.includes("/telegram-contact-sessions/") || key.includes("/telegram-contact-challenges/")) {
      await bucket.put(key, JSON.stringify({ ...JSON.parse(value.body), expires_at: "2000-01-01T00:00:00.000Z" }));
    }
  }
  assert.equal((await api(env, context, "status")).state, "expired");
  await rejects(() => consume(env, old), "telegram_verification_expired", 410);
  const fresh = tokenOf(await api(env, context));
  assert.notEqual(fresh, old);
  // Even a stale global challenge whose TTL appears valid cannot bypass the
  // authoritative current challenge selected for this application/session.
  const oldKey = `${ROOT}/telegram-contact-challenges/${sha(old)}.json`;
  await bucket.put(oldKey, JSON.stringify({ ...bucket.data(oldKey), expires_at: new Date(Date.now() + 60000).toISOString() }));
  await rejects(() => consume(env, old), "telegram_verification_superseded", 409);
  assert.equal((await consume(env, fresh)).telegram_verified, true);
});

test("cross-session, cross-job, other application and pre-submission attempts cannot read or bind a contact", async () => {
  const { env, context, bucket } = await fixture();
  await rejects(() => api(env, { ...context, anonymousId: "another-session" }), "telegram_application_owner_mismatch", 403);
  await rejects(() => api(env, { ...context, jobId: "JOB-OTHER" }), "telegram_application_owner_mismatch", 403);
  await rejects(() => api(env, { ...context, applicationRef: "APP-OTHER" }), "telegram_application_owner_mismatch", 403);
  await rejects(() => api(env, { ...context, anonymousId: "" }), "anonymous_session_required", 401);
  const draft = await fixture({ draft: true });
  await rejects(() => api(draft.env, draft.context), "telegram_application_not_submitted", 409);
  assert.equal([...bucket.rows.keys()].some(key => key.includes("telegram-contact")), false);
  const issued = await api(env, context);
  const result = await consume(env, tokenOf(issued), "123456789", { job_id: "JOB-OTHER", application_ref: "APP-OTHER", model_record_id: "recAAAAAAAAAAAAAA" });
  assert.equal(result.telegram_verified, true);
  assert.equal(bucket.data(`${ROOT}/telegram-contacts/JOB-OTHER/APP-OTHER.json`), null);
  await rejects(() => api(env, { ...context, anonymousId: "another-session" }, "status"), "telegram_application_owner_mismatch", 403);
});

test("consume requires the internal service path and real private-chat proof", async () => {
  const { env, context, bucket } = await fixture();
  const token = tokenOf(await api(env, context));
  const publicResponse = await handleJobBoardTelegramConsume(new Request("https://sigil.mmdbkk.com/__internal/job-board/telegram/consume", {
    method: "POST", headers: { "x-mmd-service-caller": "admin-worker" },
  }), env);
  assert.equal(publicResponse.status, 403);
  assert.equal((await consume(env, token, "123456789", {}, { "x-mmd-service-caller": "public-access-worker" })).error, "service_auth_required");
  for (const extra of [{ chat_type: "group" }, { is_bot: true }, { telegram_chat_id: "222222222" }, { telegram_user_id: "@username" }]) {
    await rejects(() => consume(env, token, "123456789", extra), "telegram_contact_proof_invalid", 400);
  }
  assert.equal([...bucket.rows.keys()].some(key => key.includes("/telegram-contacts/")), false);
});

test("a revoked application ownership mapping cannot be recovered with an old bot challenge", async () => {
  const { env, bucket, context } = await fixture();
  const token = tokenOf(await api(env, context));
  await bucket.put(`${ROOT}/dedupe/${context.jobId}/${sha(`${context.jobId}:${context.anonymousId}`)}.json`, JSON.stringify({ application_ref: "APP-REPLACEMENT" }));
  await rejects(() => consume(env, token), "telegram_application_owner_mismatch", 403);
  assert.equal([...bucket.rows.keys()].some(key => key.includes("/telegram-contacts/")), false);
});

test("an existing canonical Model channel is read and reused without changing the Model binding", async () => {
  const { env, bucket, context, row } = await fixture({ verified: true });
  const calls = [];
  env.MODEL_AUTH = { async fetch(request) {
    const body = await request.json(); calls.push(body);
    assert.equal(request.url, "https://admin-worker.internal/__internal/telegram-identity-bind");
    assert.equal(request.headers.get("x-mmd-service-binding"), "public-access-worker");
    assert.deepEqual(body, { operation: "job_board_model_contact", model_record_id: context.modelRecordId });
    return Response.json({ ok: true, telegram_verified: true, telegram_user_id: "987654321", telegram_username: "existing_channel", verified_at: "2026-12-01T00:00:00.000Z" });
  } };
  const result = await api(env, context);
  assert.equal(result.telegram_verified, true);
  assert.equal(result.connect_url, null);
  assert.equal(calls.length, 1);
  assert.equal([...bucket.rows.keys()].some(key => key.includes("/telegram-contact-challenges/")), false);
  assert.equal(bucket.data(`${ROOT}/telegram-contacts/${context.jobId}/${context.applicationRef}.json`).verification, "canonical_model_binding");
  assert.deepEqual(bucket.data(`${ROOT}/applications/${context.jobId}/${context.applicationRef}.json`), row);
});

test("an unverified application cannot reuse a claimed Model ID and Model-dedupe fastlane is not silently accepted", async () => {
  const { env, bucket, context, row } = await fixture();
  env.MODEL_AUTH = { async fetch(request) {
    assert.deepEqual(await request.json(), { operation: "job_board_telegram_ready" }, "browser-claimed Model must never be read");
    return Response.json({ ok: true, ready: true, schema: "mmd_job_board_telegram_contact_v1" });
  } };
  const started = await api(env, { ...context, modelRecordId: "recAAAAAAAAAAAAAA" });
  assert.equal(started.telegram_verified, false);
  assert.ok(started.connect_url);
  const other = "APP-FASTLANE-FIXTURE";
  await bucket.put(`${ROOT}/applications/${context.jobId}/${other}.json`, JSON.stringify({ ...row, application_ref: other }));
  await bucket.put(`${ROOT}/dedupe/${context.jobId}/${sha(`${context.jobId}:recAAAAAAAAAAAAAA`)}.json`, JSON.stringify({ application_ref: other }));
  await rejects(() => api(env, { ...context, applicationRef: other, modelRecordId: "recAAAAAAAAAAAAAA" }), "telegram_application_owner_mismatch", 403);
});

test("an old or unavailable Admin/Telegram deployment cannot issue a link or write a pending challenge", async () => {
  const invalid = [
    undefined,
    { fetch: async () => Response.json({ ok: false, error: "operation_not_allowed" }, { status: 403 }) },
    { fetch: async () => Response.json({ ok: true, ready: true, schema: "other_flow" }) },
    { fetch: async () => Response.json({ ok: true, ready: false, schema: "mmd_job_board_telegram_contact_v1" }) },
    { fetch: async () => { throw Error("readiness transport failed"); } },
  ];
  for (const authority of invalid) {
    const { env, bucket, context, row } = await fixture();
    env.MODEL_AUTH = authority;
    await rejects(() => api(env, context), "telegram_verification_unavailable", 503);
    assert.equal([...bucket.rows.keys()].some(key => key.includes("/telegram-contact")), false);
    assert.deepEqual(bucket.data(`${ROOT}/applications/${context.jobId}/${context.applicationRef}.json`), row);
    assert.equal((await api(env, context, "status")).state, "not_connected");
  }
});

test("pending links recheck deployment readiness while verified contact reads survive a bot rollback", async () => {
  const { env, context, bucket } = await fixture();
  const first = await api(env, context), token = tokenOf(first);
  const count = bucket.rows.size;
  env.MODEL_AUTH = { fetch: async () => Response.json({ ok: false, error: "telegram_verification_unavailable" }, { status: 503 }) };
  await rejects(() => api(env, context), "telegram_verification_unavailable", 503);
  assert.equal(bucket.rows.size, count);
  assert.equal((await api(env, context, "status")).state, "pending");
  await consume(env, token);
  assert.equal((await api(env, context, "status")).telegram_verified, true);
  assert.equal((await api(env, context)).connect_url, null);
});

test("optional owner contact projection never blocks legacy applicant reads when sidecar storage is absent or unreadable", async () => {
  const { row } = await fixture();
  for (const store of [
    undefined,
    { list: async () => ({ objects: [] }) },
    { get: async () => null },
    { get: async () => { throw Error("optional sidecar unavailable"); } },
    { get: async () => ({ text: async () => "{malformed" }) },
    { get: async () => ({ text: async () => JSON.stringify({ verified: true, telegram_user_id: "123456789" }) }) },
  ]) {
    const projected = await withJobBoardTelegramContact({ PUBLIC_ACCESS_EVIDENCE: store }, row);
    assert.equal(projected, row);
    assert.equal(projected.notification_contact, undefined);
  }
});

test("a valid owner projection needs only a read binding and no signing secret or application rewrite", async () => {
  const { env, context, bucket, row } = await fixture();
  await consume(env, tokenOf(await api(env, context)));
  const readOnly = { PUBLIC_ACCESS_EVIDENCE: { get: key => bucket.get(key) } };
  const projected = await withJobBoardTelegramContact(readOnly, row);
  assert.equal(projected.notification_contact.telegram.verified, true);
  assert.equal(projected.notification_contact.telegram.telegram_user_id, "123456789");
  assert.equal(row.notification_contact, undefined);
  assert.equal(projected.identity, row.identity);
  assert.equal(projected.uploads, row.uploads);
});

test("ignoring invalid owner display proof never relaxes applicant status or bot consumption checks", async () => {
  const { env, context, bucket, row } = await fixture();
  const token = tokenOf(await api(env, context));
  await consume(env, token);
  const key = `${ROOT}/telegram-contacts/${context.jobId}/${context.applicationRef}.json`;
  await bucket.put(key, JSON.stringify({ ...bucket.data(key), job_id: "JOB-OTHER" }));
  assert.equal(await withJobBoardTelegramContact(env, row), row);
  await rejects(() => api(env, context, "status"), "telegram_contact_conflict", 409);
  await rejects(() => api(env, context), "telegram_contact_conflict", 409);
  await rejects(() => consume(env, token), "telegram_contact_conflict", 409);
});

test("owner sees a pending or expired attempt without exposing the challenge, then verified wins",async()=>{
  const {env,bucket,context,row}=await fixture();
  bucket.list=async({prefix})=>({objects:[...bucket.rows.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))});
  const start=await api(env,context);
  const get=async()=> (await withJobBoardTelegramContact(env,row)).notification_contact.telegram;
  const p=await get();
  assert.equal(p.state,"pending");assert.equal(p.verified,false);
  assert.deepEqual(Object.keys(p).sort(),["expires_at","started_at","state","verified"]);
  const key=[...bucket.rows.keys()].find(k=>k.includes('/telegram-contact-sessions/'));
  const old=bucket.data(key);
  await bucket.put(key,JSON.stringify({...old,expires_at:new Date(Date.now()-1000).toISOString()}));
  assert.equal((await get()).state,"expired");
  await bucket.put(key,JSON.stringify(old));
  const result=await consume(env,tokenOf(start));
  assert.equal(result.job_id,context.jobId);assert.equal(result.application_ref,context.applicationRef);
  assert.equal((await get()).verified,true);
  const replay=await consume(env,tokenOf(start));
  assert.equal(replay.application_ref,undefined);
});
