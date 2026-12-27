import { Miniflare } from "miniflare";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { createJobRecord } from "../src/public-job-board-v2.js";
import { createHash } from "node:crypto";

test("workerd R2 preserves publish recovery, entry-mode conditional writes and private media", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const files = ["public-access-worker/src/public-job-board-v2.js", "public-access-worker/src/job-board-brief-edit.js", "public-access-worker/src/job-board-r5-theme.js", "public-access-worker/src/job-board-direct-contact-form.js", "public-access-worker/src/job-board-curated-release.js", "public-access-worker/src/job-board-curated-continuation.js", "public-access-worker/src/job-interest-short-form.js", "public-access-worker/src/job-board-telegram-contact.js", "public-access-worker/src/job-board-telegram-form.js", "public-access-worker/src/job-interest-reassurance.js", "public-access-worker/src/casting-recruitment.js", "public-access-worker/src/casting-location.js", "public-access-worker/src/thai-localities.js", "public-access-worker/src/broadcast-owner-store.js", "shared/model-job-board-links.mjs", "shared/job-board-entry-mode.mjs", "shared/mmd-2027-brand-assets.mjs"];
  files.push("public-access-worker/src/job-application-line.js");
  files.push("public-access-worker/src/model-r5-navigation.js", "shared/model-r5-job-board-navigation.mjs");
  const modules = await Promise.all(files.map(async path => ({ type: "ESModule", path, contents: await readFile(root + path, "utf8") })));
  const mf = new Miniflare({ modulesRoot: root, modules: [{ type: "ESModule", path: "public-access-worker/test-runtime/entry.js", contents: `import { handlePublicJobBoardV2Request } from '../src/public-job-board-v2.js'; export default { fetch: handlePublicJobBoardV2Request };` }, ...modules], compatibilityDate: "2026-07-18", r2Buckets: ["PUBLIC_ACCESS_EVIDENCE"] });
  try {
    const headers = { "content-type": "application/json", "idempotency-key": "runtime-fixture-key-0001", "x-mmd-owner-scope": "a".repeat(64) };
    const payload = { brief: "Local R2 runtime fixture", world: "private", status: "published" };
    const send = () => mf.dispatchFetch("https://public-job-board.internal/__internal/job-board/publish", { method: "POST", headers, body: JSON.stringify(payload) }).then(r => r.json());
    const results = await Promise.all(Array.from({ length: 12 }, send));
    assert.ok(results.every(r => r.ok), JSON.stringify(results));
    assert.equal(new Set(results.map(r => r.job.id)).size, 1);
    const bucket = await mf.getR2Bucket("PUBLIC_ACCESS_EVIDENCE");
    for (const part of ["jobs", "short", "publish"]) assert.equal((await bucket.list({ prefix: `public-job-board/v2/${part}/` })).objects.length, 1);
    const conflict = await mf.dispatchFetch("https://public-job-board.internal/__internal/job-board/publish", { method: "POST", headers, body: JSON.stringify({ ...payload, brief: "Different" }) });
    assert.equal(conflict.status, 409);
    const published = await mf.dispatchFetch("https://public-job-board.internal/__internal/job-board/status?idempotency_key=runtime-fixture-key-0001", { headers }).then(r => r.json());
    assert.equal(published.job_id, results[0].job.id);
    assert.equal(published.broadcast_url, results[0].job.broadcast_url);
    // Seed only the committed reservation to simulate a process crash before
    // alias/job writes, then let the real Worker resume it.
    const digest = value => createHash("sha256").update(value).digest("hex");
    const recoveryKey = "runtime-fixture-key-0002";
    const path = `public-job-board/v2/publish/${"a".repeat(64)}/${digest(recoveryKey)}.json`;
    const reservedJob = { ...createJobRecord(payload), broadcast_operation: digest(path) };
    const reservation = { schema: "mmd_broadcast_publish_v1", fingerprint: digest(JSON.stringify({ brief: payload.brief, status: payload.status, world: payload.world })), job: reservedJob };
    await bucket.put(path, JSON.stringify(reservation), { onlyIf: { etagDoesNotMatch: "*" } });
    const pending = await mf.dispatchFetch(`https://public-job-board.internal/__internal/job-board/status?idempotency_key=${recoveryKey}`, { headers }).then(r => r.json());
    assert.equal(pending.state, "pending");
    const replay = await mf.dispatchFetch("https://public-job-board.internal/__internal/job-board/publish", { method: "POST", headers: { ...headers, "idempotency-key": recoveryKey }, body: JSON.stringify(payload) }).then(r => r.json());
    assert.equal(replay.ok, true, JSON.stringify(replay));
    assert.equal(replay.job.id, reservedJob.id);
    assert.equal((await bucket.list({ prefix: "public-job-board/v2/jobs/" })).objects.length, 2);

    // The same service-only owner bridge streams private applicant media from
    // real R2 without creating or binding a Model.
    const jobId = results[0].job.id, applicationRef = "APP-REVIEW-TEST";
    const mediaKey = `public-job-board/v2/private-media/${jobId}/${applicationRef}/9.mp4`;
    const application = { schema: "mmd_public_job_board_v2.application", job_id: jobId, application_ref: applicationRef, submission_status: "submitted", identity: { verified_model_record_id: null }, controls: { auto_bind: false }, uploads: [{ slot: 9, kind: "clip", key: mediaKey, content_type: "video/mp4" }] };
    const applicationKey = `public-job-board/v2/applications/${jobId}/${applicationRef}.json`;
    await bucket.put(applicationKey, JSON.stringify(application));
    await bucket.put(mediaKey, new Uint8Array([1, 2, 3, 4]));
    const reviewUrl = `https://public-job-board.internal/__internal/job-board/jobs/${jobId}/candidates`;
    const review = await mf.dispatchFetch(reviewUrl, { headers }).then(r => r.json());
    assert.equal(review.candidates[0].identity.verified_model_record_id, null);
    const media = await mf.dispatchFetch(reviewUrl + `/${applicationRef}/media/9`, { headers });
    assert.equal(media.status, 200);
    assert.equal(media.headers.get("cache-control"), "no-store, private");
    assert.deepEqual([...new Uint8Array(await media.arrayBuffer())], [1, 2, 3, 4]);
    const partial = await mf.dispatchFetch(reviewUrl + `/${applicationRef}/media/9`, { headers: { ...headers, range: "bytes=1-2" } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), "bytes 1-2/4");
    assert.deepEqual([...new Uint8Array(await partial.arrayBuffer())], [2, 3]);
    const suffix = await mf.dispatchFetch(reviewUrl + `/${applicationRef}/media/9`, { headers: { ...headers, range: "bytes=-2" } });
    assert.equal(suffix.status, 206);
    assert.deepEqual([...new Uint8Array(await suffix.arrayBuffer())], [3, 4]);
    assert.equal((await mf.dispatchFetch(reviewUrl + `/${applicationRef}/media/9`, { headers: { ...headers, range: "bytes=99-100" } })).status, 416);
    assert.equal((await mf.dispatchFetch(reviewUrl + `/${applicationRef}/media/9`)).status, 401);
    assert.deepEqual(await (await bucket.get(applicationKey)).json(), application);

    // The new setting replaces only the selected job field under the R2 etag.
    // Concurrent requests and response recovery must leave its alias intact.
    const publicJob = await mf.dispatchFetch("https://public-job-board.internal/__internal/job-board/publish", {
      method: "POST", headers: { ...headers, "idempotency-key": "runtime-entry-mode-0001" },
      body: JSON.stringify({ brief: "Public entry fixture", world: "public", status: "published", application_entry_mode: "my_model" }),
    }).then(r => r.json());
    assert.equal(publicJob.ok, true);
    const entryUrl = `https://public-job-board.internal/__internal/job-board/jobs/${publicJob.job.id}/entry-mode`;
    const entryKey = `public-job-board/v2/jobs/${publicJob.job.id}.json`;
    const before = await (await bucket.get(entryKey)).json();
    const setMode = (mode, expected) => mf.dispatchFetch(entryUrl, {
      method: "POST", headers, body: JSON.stringify({ application_entry_mode: mode, expected_updated_at: expected }),
    });
    const updates = await Promise.all(Array.from({ length: 8 }, () => setMode("direct", before.updated_at)));
    assert.ok(updates.some(r => r.status === 200));
    assert.ok(updates.every(r => r.status === 200 || r.status === 409));
    const changed = await (await bucket.get(entryKey)).json();
    assert.ok(Date.parse(changed.updated_at) > Date.parse(before.updated_at));
    assert.deepEqual(changed, { ...before, public: { ...before.public, application_entry_mode: "direct" }, updated_at: changed.updated_at });
    const retry = await (await setMode("direct", before.updated_at)).json();
    assert.equal(retry.unchanged, true);
    assert.equal(retry.job.broadcast_url, publicJob.job.broadcast_url);
    assert.deepEqual(await (await bucket.get(entryKey)).json(), changed);
    assert.equal((await setMode("my_model", changed.updated_at)).status, 200);
    const current = await (await bucket.get(entryKey)).json();
    assert.equal((await setMode("direct", before.updated_at)).status, 409);
    assert.deepEqual(await (await bucket.get(entryKey)).json(), current);
    assert.equal((await mf.dispatchFetch(`https://public-job-board.internal/__internal/job-board/jobs/${jobId}/entry-mode`, {
      method: "POST", headers, body: JSON.stringify({ application_entry_mode: "direct", expected_updated_at: results[0].job.updated_at }),
    })).status, 400);
    // Exercise true workerd/R2 optimistic writes for repeated revisions.
    const briefUrl = `https://public-job-board.internal/__internal/job-board/jobs/${publicJob.job.id}/brief`;
    const beforeBrief = await (await bucket.get(entryKey)).json();
    const amend = (fields, expected) => mf.dispatchFetch(briefUrl, {
      method: "POST", headers, body: JSON.stringify({fields, reviewed_public_copy: true, expected_updated_at: expected}),
    });
    const winner = await Promise.all([
      amend({title:"งานปรับบรีฟต้นทาง"}, beforeBrief.updated_at),
      amend({title:"งานแก้จากอีกแท็บ"}, beforeBrief.updated_at),
    ]);
    assert.deepEqual(winner.map(r=>r.status).sort(),[200,409]);
    const afterBrief = await (await bucket.get(entryKey)).json();
    assert.equal(afterBrief.public.brief_revision,2);
    assert.equal(afterBrief.public.application_entry_mode,"my_model");
    assert.equal(afterBrief.short_code,beforeBrief.short_code);
    assert.equal(afterBrief.protected.source_brief,beforeBrief.protected.source_brief);
    const repeated = await amend({title:afterBrief.public.title}, beforeBrief.updated_at);
    assert.equal(repeated.status,200);
    assert.equal((await repeated.json()).unchanged,true);
    assert.deepEqual(await (await bucket.get(entryKey)).json(),afterBrief);
    const next = await amend({venue_name:"สถานที่ใหม่",media_count:6},afterBrief.updated_at);
    assert.equal(next.status,200);
    const afterNext = await (await bucket.get(entryKey)).json();
    assert.equal(afterNext.public.media_requirements.count,6);
    assert.equal(afterNext.public.brief_revision,3);
    assert.equal(afterNext.protected.brief_history.length,2);
    assert.equal((await mf.dispatchFetch("https://mmdbkk.com/j/"+afterNext.short_code)).status,200);
    assert.deepEqual(await (await bucket.get(applicationKey)).json(), application);

  } finally { await mf.dispose(); }
});
