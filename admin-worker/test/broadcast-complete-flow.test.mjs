import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { handleAdminJobBoardPublish, handleAdminBroadcastRead, handleAdminJobBoardEntryMode, handleAdminJobBoardClose } from "../src/job-board-owner-publish.js";
import { handlePublicJobBoardV2Request, PUBLIC_JOB_BOARD_V2_INTERNALS } from "../../public-access-worker/src/public-job-board-v2.js";
import adminWorker from "../src/admin-login-hero-worker.js";
import { createCredentialBoundAdminSession } from "../src/credential-bound-admin-session.js";

class R2Fixture {
  rows = new Map();
  failRead = false;
  crashAt = "";
  beforeConditionalWrite = null;
  etag(value) { return createHash("sha256").update(value).digest("hex"); }
  async put(key, body, options = {}) {
    if (options.onlyIf?.etagMatches && this.beforeConditionalWrite) {
      const hook = this.beforeConditionalWrite;
      this.beforeConditionalWrite = null;
      await hook(key);
    }
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.rows.has(key)) return null;
    if (options.onlyIf?.etagMatches && (!this.rows.has(key) || this.etag(this.rows.get(key)) !== options.onlyIf.etagMatches)) return null;
    this.rows.set(key, body);
    if (this.crashAt && key.includes(this.crashAt)) { this.crashAt = ""; throw Error("simulated lost write response"); }
    return { key, etag: this.etag(body) };
  }
  async get(key) {
    if (this.failRead) throw Error("simulated read failure");
    const body = this.rows.get(key);
    return body === undefined ? null : { etag: this.etag(body), text: async () => body };
  }
  async list({ prefix, limit, cursor }) {
    if (this.failRead) throw Error("simulated list failure");
    const all = [...this.rows.keys()].filter(k => k.startsWith(prefix)).sort();
    const offset = Number(cursor || 0);
    return { objects: all.slice(offset, offset + limit).map(key => ({ key })), truncated: offset + limit < all.length, cursor: String(offset + limit) };
  }
}
const owner = { id: "per", role: "owner" };
const body = { world: "private", board_text: "Fixture brief", title: "Fixture title", compensation: "8000", owner_note: "OWNER SECRET", budget_disclosure_approved: false };
function setup() {
  const bucket = new R2Fixture();
  const publicEnv = { PUBLIC_ACCESS_EVIDENCE: bucket };
  const env = { PUBLIC_JOB_BOARD_WORKER: { fetch: r => handlePublicJobBoardV2Request(r, publicEnv) } };
  return { bucket, env, publicEnv };
}
function publish(env, payload = body, key = "fixture-key-00000001", actor = owner) {
  return handleAdminJobBoardPublish(new Request("https://www.mmdbkk.com/v1/admin/job-board/publish", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify(payload) }), env, actor);
}
function read(env, suffix = "/status?idempotency_key=fixture-key-00000001", actor = owner) {
  return handleAdminBroadcastRead(new Request(`https://www.mmdbkk.com/v1/admin/jobs/broadcast${suffix}`), env, actor);
}
function setEntryMode(env, job, mode, actor = owner, headers = {}, extra = {}) {
  return handleAdminJobBoardEntryMode(new Request(`https://www.mmdbkk.com/v1/admin/jobs/broadcast/${job.id}/entry-mode`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ application_entry_mode: mode, expected_updated_at: job.updated_at, ...extra }),
  }), env, actor);
}
function closeJob(env, job, actor = owner, headers = {}, extra = {}) {
  return handleAdminJobBoardClose(new Request(`https://www.mmdbkk.com/v1/admin/jobs/broadcast/${job.id}/close`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ expected_updated_at: job.updated_at, ...extra }),
  }), env, actor);
}
function count(bucket, part) { return [...bucket.rows.keys()].filter(k => k.includes(part)).length; }

test("concurrent same-key requests create exactly one reservation, job and short alias", async () => {
  const { env, bucket } = setup();
  const results = await Promise.all(Array.from({ length: 16 }, () => publish(env).then(r => r.json())));
  assert.equal(new Set(results.map(r => r.job_id)).size, 1);
  assert.ok(results.every(r => r.ok && r.broadcast_url === results[0].broadcast_url));
  assert.equal(count(bucket, "/jobs/"), 1);
  assert.equal(count(bucket, "/short/"), 1);
  assert.equal(count(bucket, "/publish/"), 1);
});
test("same key with different normalized payload rejects; owner scope is stable across sessions and distinct between actors", async () => {
  const { env, bucket } = setup();
  const first = await (await publish(env)).json();
  assert.equal((await publish(env, { ...body, title: "Different" })).status, 409);
  const replay = await (await publish(env, body, "fixture-key-00000001", { ...owner, nonce: "another-session" })).json();
  assert.equal(replay.job_id, first.job_id);
  assert.equal((await read(env, undefined, { id: "different", role: "admin" })).status, 200);
  assert.equal((await (await read(env, undefined, { id: "different", role: "admin" })).json()).state, "not_found");
  assert.equal(count(bucket, "/jobs/"), 1);
});
for (const crashAt of ["/publish/", "/short/", "/jobs/"]) {
  test(`crash after committed ${crashAt} is recovered without deletion or new job`, async () => {
    const { env, bucket } = setup();
    bucket.crashAt = crashAt;
    assert.equal((await publish(env)).status, 500);
    const status = await (await read(env)).json();
    assert.ok(["pending", "published"].includes(status.state));
    const result = await (await publish(env)).json();
    assert.equal(result.ok, true);
    const recovered = await (await read(env)).json();
    assert.equal(recovered.job_id, result.job_id);
    assert.equal(recovered.broadcast_url, result.broadcast_url);
    assert.equal(count(bucket, "/jobs/"), 1);
    assert.equal(count(bucket, "/short/"), 1);
  });
}
test("lost client response can read original receipt; unavailable/corrupt storage never becomes not_found", async () => {
  const { env, bucket } = setup();
  const receipt = await (await publish(env)).json();
  const recovered = await (await read(env)).json();
  assert.equal(recovered.job_id, receipt.job_id);
  bucket.failRead = true;
  assert.ok((await read(env)).status >= 500);
  assert.ok((await read(env, "?limit=20")).status >= 500);
  bucket.failRead = false;
  const key = [...bucket.rows.keys()].find(k => k.includes("/publish/"));
  bucket.rows.set(key, "invalid json");
  assert.ok((await read(env)).status >= 500);
});
test("owner list/detail paginates authoritative records and rejects unauthorized reads", async () => {
  const { env } = setup();
  const one = await (await publish(env)).json();
  await publish(env, { ...body, world: "public" }, "fixture-key-00000002");
  const page = await (await read(env, "?limit=1")).json();
  assert.equal(page.jobs.length, 1);
  assert.ok(page.next_cursor);
  const next = await (await read(env, `?limit=1&cursor=${page.next_cursor}`)).json();
  assert.equal(next.jobs.length, 1);
  assert.notEqual(next.jobs[0].id, page.jobs[0].id);
  assert.equal(next.next_cursor, null);
  const detail = await (await read(env, `/${one.job_id}`)).json();
  assert.equal(detail.job.protected.owner_note, body.owner_note);
  assert.equal((await read(env, "/JOB-missing")).status, 404);
  assert.equal((await read(env, "?limit=51")).status, 400);
  assert.equal((await read(env, "", null)).status, 401);
  assert.equal((await publish(env, body, "fixture-key-00000001", { id: "model", role: "model" })).status, 401);
});
test("canonical short alias collision has deterministic fallback across concurrent retries", async () => {
  const { env, bucket } = setup();
  bucket.crashAt = "/publish/";
  await publish(env);
  const reservation = JSON.parse([...bucket.rows.entries()].find(([k]) => k.includes("/publish/"))[1]);
  const code = reservation.job.id.split("-").at(-1);
  bucket.rows.set(`public-job-board/v2/short/${code}.json`, JSON.stringify({ schema: "mmd_public_job_board_v2.short", job_id: "OTHER" }));
  const results = await Promise.all(Array.from({ length: 8 }, () => publish(env).then(r => r.json())));
  assert.ok(results.every(r => r.ok && r.broadcast_url === results[0].broadcast_url));
  assert.equal(count(bucket, "/jobs/"), 1);
  assert.equal(count(bucket, "/short/"), 2);
});
test("private projection hides owner note, teaser and hidden budget including structured brief lines", async () => {
  const { env, bucket } = setup();
  const result = await (await publish(env, { ...body, board_text: "Fixture brief\n💰 8000 บาท" })).json();
  const job = JSON.parse(bucket.rows.get(`public-job-board/v2/jobs/${result.job_id}.json`));
  const teaser = PUBLIC_JOB_BOARD_V2_INTERNALS.publicJobView(job);
  assert.equal(teaser.title, "PRIVATE JOB");
  assert.equal(teaser.compensation, "");
  const detail = PUBLIC_JOB_BOARD_V2_INTERNALS.publicJobView(job, { detail: true });
  assert.ok(!JSON.stringify(detail).includes("8000"));
  assert.ok(!JSON.stringify(detail).includes("OWNER SECRET"));
  job.public.budget_disclosure_approved = true;
  assert.equal(PUBLIC_JOB_BOARD_V2_INTERNALS.publicJobView(job, { detail: true }).compensation, "8000");
});

test("actual admin ingress uses credential-bound cookie and ignores supplied owner-scope headers", async () => {
  const { env } = setup();
  const runtime = { ...env, ADMIN_LOGIN_CREDENTIAL: "local-fixture-admin-credential", ADMIN_SESSION_SECRET: "local-fixture-session-secret" };
  const url = "https://www.mmdbkk.com/v1/admin/jobs/broadcast/status?idempotency_key=fixture-key-00000001";
  const unauthorized = await adminWorker.fetch(new Request(url, { headers: { "x-mmd-owner-scope": "a".repeat(64) } }), runtime, { waitUntil() {} });
  assert.equal(unauthorized.status, 401);
  const cookie = await createCredentialBoundAdminSession(new Request(url), owner, runtime);
  const authorized = await adminWorker.fetch(new Request(url, { headers: { cookie: `mmd_admin_gate_v1=${cookie}` } }), runtime, { waitUntil() {} });
  assert.equal(authorized.status, 200);
  assert.equal((await authorized.json()).state, "not_found");
  assert.match(authorized.headers.get("cache-control"), /no-store/);
});

test("owner can change the entry option on the original broadcast link without changing the job or applications", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public", application_entry_mode: "my_model" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  const old = JSON.parse(bucket.rows.get(jobKey));
  const applicationKey = `public-job-board/v2/applications/${initial.job_id}/APP-FIXTURE-ENTRY.json`;
  bucket.rows.set(applicationKey, JSON.stringify({ schema: "mmd_public_job_board_v2.application", job_id: initial.job_id, application_ref: "APP-FIXTURE-ENTRY", uploads: [{ slot: 1, key: "private-media-fixture" }] }));
  const snapshot = new Map(bucket.rows);
  const response = await setEntryMode(env, initial.job, "direct", owner, {}, {
    world: "private", status: "closed", owner_note: "must not overwrite", job_id: "JOB-OTHER",
  });
  assert.equal(response.status, 200);
  const changed = await response.json();
  assert.equal(changed.job.id, initial.job_id);
  assert.equal(changed.job.broadcast_url, initial.broadcast_url);
  assert.equal(changed.job.public.application_entry_mode, "direct");
  const stored = JSON.parse(bucket.rows.get(jobKey));
  assert.ok(Date.parse(stored.updated_at) > Date.parse(old.updated_at));
  assert.deepEqual(stored, { ...old, public: { ...old.public, application_entry_mode: "direct" }, updated_at: stored.updated_at });
  assert.deepEqual([...bucket.rows.keys()], [...snapshot.keys()]);
  for (const [key, value] of snapshot) if (key !== jobKey) assert.equal(bucket.rows.get(key), value, key);
  const reread = await (await read(env, `/${initial.job_id}`)).json();
  assert.equal(reread.job.public.application_entry_mode, "direct");
  const restored = await (await setEntryMode(env, reread.job, "my_model")).json();
  assert.equal(restored.job.public.application_entry_mode, "my_model");
  assert.equal(restored.job.broadcast_url, initial.broadcast_url);
  assert.equal(count(bucket, "/jobs/"), 1);
  assert.equal(count(bucket, "/short/"), 1);
  assert.equal(count(bucket, "/publish/"), 1);
});

test("entry-mode updates reject stale timestamps and conditional-write races without clobbering concurrent job edits", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  const old = JSON.parse(bucket.rows.get(jobKey));
  const newer = { ...old, updated_at: new Date(Date.parse(old.updated_at) + 1000).toISOString(), public: { ...old.public, title: "Newer title" } };
  bucket.rows.set(jobKey, JSON.stringify(newer));
  const stale = await setEntryMode(env, initial.job, "direct");
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, "job_entry_mode_conflict");
  assert.deepEqual(JSON.parse(bucket.rows.get(jobKey)), newer);
  const fresh = (await (await read(env, `/${initial.job_id}`)).json()).job;
  bucket.beforeConditionalWrite = async key => {
    assert.equal(key, jobKey);
    const winner = JSON.parse(bucket.rows.get(key));
    winner.status = "paused";
    bucket.rows.set(key, JSON.stringify(winner));
  };
  const raced = await setEntryMode(env, fresh, "direct");
  assert.equal(raced.status, 409);
  assert.equal((await raced.json()).error, "job_entry_mode_conflict");
  assert.deepEqual(JSON.parse(bucket.rows.get(jobKey)), { ...newer, status: "paused" });
});

test("a lost entry-mode write response recovers idempotently and cannot replay over a later mode change", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  bucket.crashAt = "/jobs/";
  const lost = await setEntryMode(env, initial.job, "direct");
  assert.ok(lost.status >= 500);
  const committed = bucket.rows.get(jobKey);
  const retry = await setEntryMode(env, initial.job, "direct");
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).unchanged, true);
  assert.equal(bucket.rows.get(jobKey), committed);
  const readback = (await (await read(env, `/${initial.job_id}`)).json()).job;
  assert.equal((await setEntryMode(env, readback, "my_model")).status, 200);
  const current = bucket.rows.get(jobKey);
  assert.equal((await setEntryMode(env, initial.job, "direct")).status, 409);
  assert.equal(bucket.rows.get(jobKey), current);
});

test("entry-mode updates retain private restrictions and enforce owner, origin and service boundaries", async () => {
  const { env, bucket, publicEnv } = setup();
  const initial = await (await publish(env)).json();
  const snapshot = new Map(bucket.rows);
  assert.equal((await setEntryMode(env, initial.job, "direct", null)).status, 401);
  assert.equal((await setEntryMode(env, initial.job, "direct", { id: "model", role: "model" })).status, 401);
  assert.equal((await setEntryMode(env, initial.job, "direct", owner, { origin: "https://untrusted.example" })).status, 403);
  const privateAttempt = await setEntryMode(env, initial.job, "direct", owner, {}, { world: "public" });
  assert.equal(privateAttempt.status, 400);
  assert.equal((await privateAttempt.json()).error, "job_entry_mode_private_requires_my_model");
  assert.equal((await setEntryMode(env, initial.job, "my_model", { id: "fixture-admin", role: "admin" })).status, 200);
  const internalPath = `/__internal/job-board/jobs/${initial.job_id}/entry-mode`;
  const forge = new Request(`https://public-job-board.internal${internalPath}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ application_entry_mode: "direct", expected_updated_at: initial.job.updated_at }),
  });
  assert.equal((await handlePublicJobBoardV2Request(forge, publicEnv)).status, 401);
  const publicAttempt = new Request(`https://sigil.mmdbkk.com${internalPath}`, {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-owner-scope": "a".repeat(64) },
    body: JSON.stringify({ application_entry_mode: "direct", expected_updated_at: initial.job.updated_at }),
  });
  assert.equal(await handlePublicJobBoardV2Request(publicAttempt, publicEnv), null);
  assert.deepEqual([...bucket.rows], [...snapshot]);
});

test("actual admin entry-mode ingress verifies the credential-bound cookie and forwards only the setting", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const runtime = { ...env, ADMIN_LOGIN_CREDENTIAL: "local-fixture-admin-credential", ADMIN_SESSION_SECRET: "local-fixture-session-secret" };
  const url = `https://www.mmdbkk.com/v1/admin/jobs/broadcast/${initial.job_id}/entry-mode`;
  const payload = { application_entry_mode: "direct", expected_updated_at: initial.job.updated_at, status: "closed", world: "private" };
  const request = headers => new Request(url, {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-owner-scope": "a".repeat(64), ...headers },
    body: JSON.stringify(payload),
  });
  const unauthorized = await adminWorker.fetch(request(), runtime, { waitUntil() {} });
  assert.equal(unauthorized.status, 401);
  const cookie = await createCredentialBoundAdminSession(new Request(url), owner, runtime);
  const crossOrigin = await adminWorker.fetch(request({ cookie: `mmd_admin_gate_v1=${cookie}`, origin: "https://untrusted.example" }), runtime, { waitUntil() {} });
  assert.equal(crossOrigin.status, 403);
  const authorized = await adminWorker.fetch(request({ cookie: `mmd_admin_gate_v1=${cookie}`, origin: "https://www.mmdbkk.com" }), runtime, { waitUntil() {} });
  assert.equal(authorized.status, 200);
  assert.match(authorized.headers.get("cache-control"), /no-store/);
  const updated = await authorized.json();
  assert.equal(updated.job.public.application_entry_mode, "direct");
  assert.equal(updated.job.broadcast_url, initial.broadcast_url);
  assert.equal(updated.job.public.world, "public");
  assert.equal(updated.job.status, "published");
  assert.equal(count(bucket, "/jobs/"), 1);
});

test("owner close stops public intake while preserving the job, links and eligible Curated candidates", async () => {
  const { env, bucket, publicEnv } = setup();
  const initial = await (await publish(env, { ...body, world: "public", application_entry_mode: "direct" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  const before = JSON.parse(bucket.rows.get(jobKey));
  const application = {
    schema: "mmd_public_job_board_v2.application", job_id: initial.job_id, application_ref: "APP-FIXTURE-CLOSE",
    submission_status: "submitted", workflow_status: "candidate_pending_owner",
    applicant: { nickname: "Fixture", share_profile_consent: true },
    uploads: [{ slot: 1, content_type: "image/jpeg", sha256: "a".repeat(64), key: "private-media-fixture" }],
  };
  const applicationKey = `public-job-board/v2/applications/${initial.job_id}/${application.application_ref}.json`;
  bucket.rows.set(applicationKey, JSON.stringify(application));
  const snapshot = new Map(bucket.rows);
  const result = await closeJob(env, initial.job);
  assert.equal(result.status, 200);
  const closed = await result.json();
  assert.equal(closed.job.id, initial.job_id);
  assert.equal(closed.job.status, "closed");
  assert.equal(closed.job.broadcast_url, initial.broadcast_url);
  const stored = JSON.parse(bucket.rows.get(jobKey));
  assert.ok(Date.parse(stored.updated_at) > Date.parse(before.updated_at));
  assert.deepEqual(stored, { ...before, status: "closed", updated_at: stored.updated_at });
  assert.deepEqual([...bucket.rows.keys()], [...snapshot.keys()]);
  for (const [key, value] of snapshot) if (key !== jobKey) assert.equal(bucket.rows.get(key), value, key);

  const review = await (await read(env, `/${initial.job_id}/candidates`)).json();
  assert.equal(review.job.status, "closed");
  assert.equal(review.candidates[0].application_ref, application.application_ref);
  assert.deepEqual(review.candidates[0].uploads, application.uploads);
  const sources = await handlePublicJobBoardV2Request(new Request("https://public-job-board.internal/__internal/job-board/curated-source-check", {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker" },
    body: JSON.stringify({ audience: "public", candidates: [{ job_id: initial.job_id, application_ref: application.application_ref,
      photos: [{ slot: 1, sha256: "a".repeat(64) }] }] }),
  }), publicEnv);
  assert.equal(sources.status, 200);
  assert.equal((await sources.json()).ok, true);
  const feed = await handlePublicJobBoardV2Request(new Request("https://sigil.mmdbkk.com/public/api/jobs/data"), publicEnv);
  assert.equal(feed.status, 200);
  assert.equal((await feed.json()).jobs.some(job => job.id === initial.job_id), false);
  const direct = await handlePublicJobBoardV2Request(new Request(`https://sigil.mmdbkk.com/public/api/jobs/${initial.job_id}`), publicEnv);
  assert.equal(direct.status, 404);
  assert.equal((await direct.json()).error, "job_not_open");
  const intake = await handlePublicJobBoardV2Request(new Request(`https://sigil.mmdbkk.com/public/api/jobs/${initial.job_id}/interest`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  }), publicEnv);
  assert.equal(intake.status, 404);
  assert.equal((await intake.json()).error, "job_not_open");
  assert.equal((await handlePublicJobBoardV2Request(new Request(initial.broadcast_url), publicEnv)).status, 404);
  assert.equal(bucket.rows.get(applicationKey), snapshot.get(applicationKey));
});

test("owner close rejects stale timestamps and ETag conditional-write races without overwriting edits", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  const before = JSON.parse(bucket.rows.get(jobKey));
  const newer = { ...before, updated_at: new Date(Date.parse(before.updated_at) + 1000).toISOString(),
    public: { ...before.public, title: "Newer brief" } };
  bucket.rows.set(jobKey, JSON.stringify(newer));
  const stale = await closeJob(env, initial.job);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, "job_close_conflict");
  assert.deepEqual(JSON.parse(bucket.rows.get(jobKey)), newer);
  bucket.beforeConditionalWrite = async key => {
    assert.equal(key, jobKey);
    bucket.rows.set(key, JSON.stringify({ ...newer, status: "paused" }));
  };
  const raced = await closeJob(env, newer);
  assert.equal(raced.status, 409);
  assert.equal((await raced.json()).error, "job_close_conflict");
  assert.deepEqual(JSON.parse(bucket.rows.get(jobKey)), { ...newer, status: "paused" });
});

test("owner close retry recovers a lost response without rewriting a later edit or closing a reopened job", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const jobKey = `public-job-board/v2/jobs/${initial.job_id}.json`;
  bucket.crashAt = "/jobs/";
  assert.ok((await closeJob(env, initial.job)).status >= 500);
  const committed = JSON.parse(bucket.rows.get(jobKey));
  assert.equal(committed.status, "closed");
  const edited = { ...committed, updated_at: new Date(Date.parse(committed.updated_at) + 1000).toISOString(),
    public: { ...committed.public, title: "Later owner edit" } };
  bucket.rows.set(jobKey, JSON.stringify(edited));
  const retry = await closeJob(env, initial.job);
  assert.equal(retry.status, 200);
  const recovered = await retry.json();
  assert.equal(recovered.unchanged, true);
  assert.equal(recovered.job.public.title, "Later owner edit");
  assert.equal(bucket.rows.get(jobKey), JSON.stringify(edited));
  const reopened = { ...edited, status: "published" };
  bucket.rows.set(jobKey, JSON.stringify(reopened));
  assert.equal((await closeJob(env, initial.job)).status, 409);
  assert.equal(bucket.rows.get(jobKey), JSON.stringify(reopened));
});

test("owner close rejects unauthorized callers, foreign origins, extra fields and public bridge access", async () => {
  const { env, bucket, publicEnv } = setup();
  const initial = await (await publish(env)).json();
  const snapshot = new Map(bucket.rows);
  assert.equal((await closeJob(env, initial.job, null)).status, 401);
  assert.equal((await closeJob(env, initial.job, { id: "model", role: "model" })).status, 401);
  assert.equal((await closeJob(env, initial.job, owner, { origin: "https://untrusted.example" })).status, 403);
  const extra = await closeJob(env, initial.job, owner, {}, { status: "published", job_id: "JOB-OTHER" });
  assert.equal(extra.status, 400);
  assert.equal((await extra.json()).error, "job_close_payload_invalid");
  const missing = await closeJob(env, initial.job, owner, {}, { expected_updated_at: undefined });
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error, "job_updated_at_required");
  assert.equal((await closeJob(env, { ...initial.job, id: "JOB-NOT-FOUND" })).status, 404);
  const path = `/__internal/job-board/jobs/${initial.job_id}/close`;
  const request = (host, headers = {}, extra = {}) => new Request(`https://${host}${path}`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ expected_updated_at: initial.job.updated_at, ...extra }),
  });
  assert.equal((await handlePublicJobBoardV2Request(request("public-job-board.internal"), publicEnv)).status, 401);
  assert.equal(await handlePublicJobBoardV2Request(request("sigil.mmdbkk.com", { "x-mmd-owner-scope": "a".repeat(64) }), publicEnv), null);
  assert.equal((await handlePublicJobBoardV2Request(request("public-job-board.internal", { "x-mmd-owner-scope": "a".repeat(64) }, { status: "published" }), publicEnv)).status, 400);
  assert.deepEqual([...bucket.rows], [...snapshot]);
});

test("actual admin close ingress requires its existing credential-bound session and same origin", async () => {
  const { env, bucket } = setup();
  const initial = await (await publish(env, { ...body, world: "public" })).json();
  const runtime = { ...env, ADMIN_LOGIN_CREDENTIAL: "local-fixture-admin-credential", ADMIN_SESSION_SECRET: "local-fixture-session-secret" };
  const url = `https://www.mmdbkk.com/v1/admin/jobs/broadcast/${initial.job_id}/close`;
  const request = headers => new Request(url, {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-owner-scope": "a".repeat(64), ...headers },
    body: JSON.stringify({ expected_updated_at: initial.job.updated_at }),
  });
  assert.equal((await adminWorker.fetch(request(), runtime, { waitUntil() {} })).status, 401);
  const cookie = await createCredentialBoundAdminSession(new Request(url), { id: "fixture-admin", role: "admin" }, runtime);
  const auth = { cookie: `mmd_admin_gate_v1=${cookie}` };
  assert.equal((await adminWorker.fetch(request({ ...auth, origin: "https://untrusted.example" }), runtime, { waitUntil() {} })).status, 403);
  assert.equal(JSON.parse(bucket.rows.get(`public-job-board/v2/jobs/${initial.job_id}.json`)).status, "published");
  const authorized = await adminWorker.fetch(request({ ...auth, origin: "https://www.mmdbkk.com" }), runtime, { waitUntil() {} });
  assert.equal(authorized.status, 200);
  assert.match(authorized.headers.get("cache-control"), /no-store/);
  const closed = await authorized.json();
  assert.equal(closed.job.status, "closed");
  assert.equal(closed.job.id, initial.job_id);
  assert.equal(closed.job.broadcast_url, initial.broadcast_url);
  assert.equal(count(bucket, "/jobs/"), 1);
});
