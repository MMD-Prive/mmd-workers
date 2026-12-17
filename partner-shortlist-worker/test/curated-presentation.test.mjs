import test from "node:test";
import assert from "node:assert/strict";
import {JSDOM, VirtualConsole} from "jsdom";
import {handleShortlist, hash} from "../src/index.js";
import worker from "../src/worker.js";
import {handlePublicJobBoardV2Request, createJobRecord} from "../../public-access-worker/src/public-job-board-v2.js";
import {handleByYourRequestAdmin, checkCuratedRequestActive} from "../../admin-worker/src/by-your-request-admin.js";
import {handleAdminBroadcastRead} from "../../admin-worker/src/job-board-owner-publish.js";

const ORIGIN = "https://mmdbkk.com";
const COOKIE = "mmd_admin_gate_v1=fixture.owner.credential";
const OWNER = "/v1/admin/model-selections/curated";
const PARTICIPANT = "/v1/partner/model-selections/curated";
const RECORD = "recAAAAAAAAAAAAAA";
const CLIENT = "recBBBBBBBBBBBBBB";
const OTHER = "recCCCCCCCCCCCCCC";
const REQUEST = "req_0123456789abcdef";
const SESSION = "sess_curated_qa_001";
const PREFIX = "partner-shortlists/v1/curated/records/";
const jpeg = new Uint8Array([255,216,255,224,0,1,2,3,255,217]);
const webp = new TextEncoder().encode("RIFF0000WEBPfixture-preview");

class Bucket {
  rows = new Map();
  serial = 0;
  conflicts = 0;
  readBarrier = null;
  writeBarrier = null;

  synchronizeNextReads(key, count = 2) {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    this.readBarrier = {key, remaining: count, promise, release};
  }

  prioritizeNextWrite(key, first) {
    let release;
    const promise = new Promise(resolve => { release = resolve; });
    this.writeBarrier = {key, first, promise, release};
  }

  async get(key) {
    // Snapshot before the barrier so concurrent requests observe the same ETag.
    const value = this.rows.get(key);
    const barrier = this.readBarrier;
    if (barrier && barrier.key === key) {
      barrier.remaining -= 1;
      if (barrier.remaining === 0) {
        this.readBarrier = null;
        barrier.release();
      }
      await barrier.promise;
    }
    if (!value) return null;
    return {
      ...value,
      size: value.bytes.length,
      body: new Response(value.bytes).body,
      json: async () => JSON.parse(new TextDecoder().decode(value.bytes)),
      text: async () => new TextDecoder().decode(value.bytes),
    };
  }

  async put(key, value, options = {}) {
    const barrier = this.writeBarrier;
    let release;
    if (barrier && barrier.key === key && options.onlyIf?.etagMatches) {
      if (barrier.first(JSON.parse(value))) {
        this.writeBarrier = null;
        release = barrier.release;
      } else {
        await barrier.promise;
      }
    }
    const previous = this.rows.get(key);
    if ((options.onlyIf?.etagDoesNotMatch === "*" && previous) ||
        (options.onlyIf?.etagMatches && options.onlyIf.etagMatches !== previous?.etag)) {
      this.conflicts += 1;
      release?.();
      return null;
    }
    const row = {
      key,
      bytes: typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value),
      etag: String(++this.serial),
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {},
    };
    this.rows.set(key, row);
    release?.();
    return {etag: row.etag};
  }

  async list({prefix = "", limit = 1000, cursor = "0"} = {}) {
    const rows = [...this.rows.values()].filter(row => row.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key));
    const start = Number(cursor);
    return {objects: rows.slice(start, start + limit), truncated: start + limit < rows.length, cursor: String(start + limit)};
  }
}

async function fixture() {
  const bucket = new Bucket();
  const source = new Bucket();
  const sourceHash = await hash(jpeg);
  const root = "public-job-board/v2/";
  const requestPayload = {
    schema: "mmd_customer_request_v1",
    request_type: "your_request",
    request_id: REQUEST,
    canonical_client_id: CLIENT,
    line_user_id: "U" + "a".repeat(32),
    status: "received",
    model: {
      display_name: "หาโมเดลใหม่ตามสเปก",
      audience: "public",
      reason: "คำขอหาโมเดลใหม่ สเปก พิธีกร งบรวม 12,000 บาท วันเวลา 2030-12-15 18:00 (Asia/Bangkok) ย่าน สาทร",
    },
  };
  const job = createJobRecord({id: "JOB-TEST-CURATED", world: "public", listing_kind: "recruitment", status: "published", brief: "งานทดสอบ"});
  await source.put(root + "jobs/" + job.id + ".json", JSON.stringify(job));
  const rows = ["APP-FIRST", "APP-SECOND"].map((application_ref, index) => ({
    schema: "mmd_public_job_board_v2.application",
    job_id: job.id,
    application_ref,
    submission_status: "submitted",
    workflow_status: "candidate_pending_owner",
    applicant: {
      nickname: "Original" + index,
      line_id: "do-not-expose-line",
      phone: "do-not-expose-phone",
      age: 27,
      height_cm: 180,
      share_profile_consent: true,
    },
    uploads: [{slot: 1, content_type: "image/jpeg", sha256: sourceHash}],
  }));
  const saveRow = async row => source.put(root + "applications/" + job.id + "/" + row.application_ref + ".json", JSON.stringify(row));
  for (const row of rows) await saveRow(row);
  const sourceEnv = {
    PUBLIC_ACCESS_EVIDENCE: source,
    PUBLIC_JOB_BOARD_SIGNING_SECRET: "local-fixture-signing-secret-at-least-32",
    INTERNAL_TOKEN: "fixture-owner",
  };
  const adminEnv = {
    AIRTABLE_API_KEY: "fixture",
    AIRTABLE_BASE_ID: "fixture",
    AIRTABLE_HTTP: {fetch: async () => Response.json({id: RECORD, fields: {payload_json: JSON.stringify(requestPayload)}})},
  };
  const paymentAuthority = {
    status: 200,
    requests: [],
    payment: {
      session_id: SESSION, currency: "THB", total_thb: 10000,
      deposit_thb: 2000, balance_thb: 8000, remaining_thb: 10000, verified_paid_thb: 0,
      proof_received: false, stage: "deposit", status: "awaiting_deposit", can_pay: true,
      checkout_url: ORIGIN + "/sigil/pay?t=fixturetoken",
      recovery_url: ORIGIN + "/sigil/recovery?t=fixturetoken",
      balance_due_when: "before_start",
    },
  };
  const finalizationAuthority = {status: 200, complete: true, requests: [], onDelivery: null};
  const env = {
    SHORTLIST_STORE: bucket,
    IMAGES: {input: () => ({transform: () => ({output: async () => ({response: () => new Response(webp, {headers: {"content-type": "image/webp"}})})})})},
    PUBLIC_JOB_BOARD_SOURCE: {fetch: async request => {
      if (new URL(request.url).pathname === "/__internal/job-board/curated-finalize") {
        assert.equal(new URL(request.url).hostname, "public-job-board.internal");
        assert.equal(request.headers.get("x-mmd-service-caller"), "partner-shortlist-worker");
        const body = await request.json();
        finalizationAuthority.requests.push(body);
        const custom = await finalizationAuthority.onDelivery?.(body);
        return custom || Response.json(finalizationAuthority.status < 400
          ? {ok: true, delivery_complete: finalizationAuthority.complete, pending_count: finalizationAuthority.complete ? 0 : 1, manual_followup_count: 0}
          : {ok: false, error: "fixture_delivery_unavailable"}, {status: finalizationAuthority.status});
      }
      return handlePublicJobBoardV2Request(request, sourceEnv);
    }},
    ADMIN: {fetch: async request => {
      const url = new URL(request.url);
      if (url.hostname === "curated-selection-admin.internal" && url.pathname === "/__internal/admin/curated-payment-check") {
        assert.equal(request.headers.get("x-mmd-service-caller"), "partner-shortlist-worker");
        const body = await request.json();
        paymentAuthority.requests.push(body);
        assert.equal(body.canonical_client_id, CLIENT);
        return Response.json(paymentAuthority.status === 200 ? {ok: true, payment: paymentAuthority.payment} : {ok: false, error: "fixture_payment_unavailable"}, {status: paymentAuthority.status});
      }
      if (url.hostname === "curated-selection-admin.internal") return checkCuratedRequestActive(request, adminEnv);
      assert.equal(request.headers.get("cookie"), COOKIE);
      if (url.pathname === "/v1/admin/compcards/config") return Response.json({ok: true, drive_roots: []});
      if (url.pathname === "/v1/admin/my-mmd/your-request") return handleByYourRequestAdmin(request, adminEnv, {id: "owner-fixture", role: "owner"});
      if (url.pathname.endsWith("/candidates")) return Response.json({ok: true, job, candidates: rows, next_cursor: null});
      if (/\/media\/[1-8]$/.test(url.pathname)) return new Response(jpeg, {headers: {"content-type": "image/jpeg"}});
      return Response.json({ok: false}, {status: 404});
    }},
  };
  const owner = (input = {}, method = "POST") => handleShortlist(new Request(
    ORIGIN + OWNER + (method === "GET" ? "?record_id=" + RECORD : ""),
    {
      method,
      headers: {cookie: COOKIE, ...(method === "POST" ? {origin: ORIGIN, "content-type": "application/json"} : {})},
      ...(method === "POST" ? {body: JSON.stringify(input)} : {}),
    },
  ), env);
  const participant = (id, token, action, extra) => handleShortlist(new Request(ORIGIN + PARTICIPANT + "/" + id + "/" + action, {
    method: extra === undefined ? "GET" : "POST",
    headers: {
      authorization: "Bearer " + token,
      ...(extra === undefined ? {} : {origin: ORIGIN, "content-type": "application/json"}),
    },
    ...(extra === undefined ? {} : {body: JSON.stringify(extra)}),
  }), env);
  const specs = rows.map((row, index) => ({
    job_id: job.id,
    application_ref: row.application_ref,
    slots: [1],
    display_name: "Model " + index,
    reviewed: true,
    guest_share: true,
    guest_consent_reference: "owner-group-consent-fixture",
  }));
  const participants = Array.from({length: 3}, (_, index) => ({
    label: "ผู้เลือก " + (index + 1),
    brief: "เงื่อนไขเฉพาะคน " + (index + 1),
  }));
  const brief = {title: "Selection กลุ่มทดสอบ", details: "เลือกคนที่สนใจตามลำดับ พร้อมระบุเงื่อนไขส่วนตัว", selection_limit: 2};
  const generate = (overrides = {}) => owner({action: "generate", record_id: RECORD, candidates: specs, brief, participants, ...overrides});
  const inspect = async () => jsonResponse(await owner({}, "GET"));
  return {bucket, source, env, sourceEnv, adminEnv, paymentAuthority, finalizationAuthority, requestPayload, job, rows, specs, participants, brief, saveRow, owner, participant, generate, inspect};
}

async function jsonResponse(response, expected = 200) {
  const text = await response.text();
  assert.equal(response.status, expected, text);
  return JSON.parse(text);
}

function invitationDetails(invitation) {
  const url = new URL(invitation.url);
  const fragment = new URLSearchParams(url.hash.slice(1));
  assert.equal(url.origin, ORIGIN);
  assert.equal(url.pathname, "/partner/models");
  assert.equal(url.searchParams.get("curated"), "selection");
  const id = fragment.get("p");
  const participantId = fragment.get("u");
  const token = fragment.get("t");
  assert.match(id, /^[a-f0-9]{32}$/);
  assert.match(participantId, /^[a-f0-9]{32}$/);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(participantId, invitation.participant_id);
  assert.equal(url.searchParams.has("t"), false);
  assert.equal(url.searchParams.has("token"), false);
  return {id, participantId, token};
}

async function create(fixtureValue, overrides) {
  const data = await jsonResponse(await fixtureValue.generate(overrides), 201);
  return {...data, links: data.invitations.map(invitationDetails)};
}

const viewFor = async (f, link) => jsonResponse(await f.participant(link.id, link.token, "view"));
const saveFor = (f, link, view, overrides = {}) => f.participant(link.id, link.token, "save", {
  operation_id: "fixture-operation-000001",
  revision: view.participant.revision,
  selection_version: view.selectionVersion || 1,
  model_ids: [view.models[0].id],
  note: "ข้อความของผู้เลือก",
  no_match: false,
  status: "submitted",
  ...overrides,
});
const storedFor = async (f, id) => (await f.bucket.get(PREFIX + id + ".json")).json();
const finalizeFor = (f, link, view, overrides = {}) => f.participant(link.id, link.token, "finalize", {
  operation_id: "fixture-final-operation-0001", revision: view.participant.revision, selection_version: view.selectionVersion || 1, confirmed: true, ...overrides,
});
const selectionAction = (f, link, view, action, overrides = {}) => f.participant(link.id, link.token, action, {
  operation_id: "fixture-" + action + "-operation-0001", revision: view.participant.revision, selection_version: view.selectionVersion,
  ...(action === "revision-request" ? {note: "ขอปรับโจทย์และดูตัวเลือกเพิ่มเติม"} : {model_ids: [view.models[0].id]}), ...overrides,
});
const shareRoster = async (f, link) => jsonResponse(await f.participant(link.id, link.token, "share-links"));
const shareFor = (f, link, view, target, overrides = {}) => f.participant(link.id, link.token, "share-link", {
  operation_id: "fixture-share-link-operation-0001", revision: view.participant?.revision ?? view.revision,
  selection_version: view.selectionVersion, participant_id: target.participant_id, invitation_version: target.invitation_version,
  ...overrides,
});
const ownerUpdate = (f, item, action, overrides = {}) => f.owner({
  action, record_id: RECORD, operation_id: "fixture-owner-" + action + "-0001", selection_version: item.selectionVersion,
  ...(action === "fulfill_revision" ? {revision_request_id: item.revisionRounds.pending?.id, candidates: [], brief: {...f.brief, details: "โจทย์หลังปรับรายละเอียด"}} : {}),
  ...overrides,
});
async function addCandidate(f, index, photoCount = 1) {
  const row = structuredClone(f.rows[0]); row.application_ref = "APP-ADDED-" + index;
  row.uploads = Array.from({length: photoCount}, (_, i) => ({...row.uploads[0], slot: i + 1}));
  f.rows.push(row); await f.saveRow(row);
  return {...f.specs[0], application_ref: row.application_ref, display_name: "Added " + index, slots: row.uploads.map(upload => upload.slot)};
}
function bindOwnerRequest(f) {
  Object.assign(f.requestPayload, {
    source: "owner_job_board", source_job_id: f.job.id, archival: false, quota_exempt: true, visibility: "internal_only",
    owner_assignment: {confirmed: true, actor_id: "owner-fixture", confirmed_at: f.job.updated_at, per_rename: "Client fixture",
      identity_index_record_id: "recDDDDDDDDDDDDDD", identity_source_record_id: "recEEEEEEEEEEEEEE",
      job_updated_at: f.job.updated_at, job_brief_revision: 1, operation_id: "00000000-0000-4000-8000-000000000001", request_fingerprint: "a".repeat(64)},
  });
}
async function otherJobCandidate(f) {
  const job = createJobRecord({id: "JOB-OTHER-CURATED", world: "public", listing_kind: "job", status: "published", brief: "งานอื่นที่มีผู้สมัครจริง"});
  const row = {...structuredClone(f.rows[0]), job_id: job.id, application_ref: "APP-OTHER-JOB"};
  await f.source.put("public-job-board/v2/jobs/" + job.id + ".json", JSON.stringify(job));
  await f.source.put("public-job-board/v2/applications/" + job.id + "/" + row.application_ref + ".json", JSON.stringify(row));
  const adminFetch = f.env.ADMIN.fetch;
  f.env.ADMIN.fetch = request => new URL(request.url).pathname === "/v1/admin/jobs/broadcast/" + job.id + "/candidates"
    ? Response.json({ok: true, job, candidates: [row], next_cursor: null}) : adminFetch(request);
  return {job, row, spec: {...f.specs[0], job_id: job.id, application_ref: row.application_ref}};
}
const finalProof = (f, id, finalId, overrides = {}) => handleShortlist(new Request(
  (overrides.origin || "https://curated-selection.internal") + "/__internal/curated-finalization/proof", {
    method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "public-access-worker", ...overrides.headers},
    body: JSON.stringify({presentation_id: id, finalization_id: finalId}),
  }), f.env);

test("generation requires reviewed group consent, a shared brief, and 1 to 5 individually labelled participants", async () => {
  const f = await fixture();
  for (const count of [0, 6]) {
    const participants = Array.from({length: count}, (_, index) => ({label: "ผู้เลือก " + index}));
    assert.equal((await f.generate({participants})).status, 400);
  }
  assert.equal((await f.generate({participants: [f.participants[0], f.participants[0], f.participants[2]]})).status, 400);
  assert.equal((await f.generate({participants: [{label: ""}, ...f.participants.slice(1)]})).status, 400);
  assert.equal((await f.generate({brief: {...f.brief, title: ""}})).status, 400);
  assert.equal((await f.generate({brief: {...f.brief, details: ""}})).status, 400);
  assert.equal((await f.generate({brief: {...f.brief, selection_limit: 6}})).status, 400);
  assert.equal((await f.generate({candidates: [{...f.specs[0], reviewed: false}]})).status, 400);
  assert.equal((await f.generate({candidates: [{...f.specs[0], guest_consent_reference: ""}]})).status, 400);
  const unshared = await f.generate({candidates: [{...f.specs[0], guest_share: false}]});
  assert.ok([400, 403].includes(unshared.status), await unshared.text());
  assert.equal([...f.bucket.rows.keys()].filter(key => key.startsWith(PREFIX)).length, 0);

  const five = await create(f, {participants: Array.from({length: 5}, (_, index) => ({label: "ผู้เลือก " + (index + 1)}))});
  assert.equal(five.invitations.length, 5);
  assert.equal(five.item.summary.total, 5);
  assert.equal(new Set(five.links.map(link => link.participantId)).size, 5);
  assert.equal(new Set(five.links.map(link => link.token)).size, 5);
});

test("owner-bound generation uses the authoritative job and rejects another job before reading candidate media", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const other = await otherJobCandidate(f), reads = [], checks = [], adminFetch = f.env.ADMIN.fetch;
  f.env.ADMIN.fetch = async request => {
    const path = new URL(request.url).pathname;
    if (path.includes("/candidates")) reads.push(path);
    if (path === "/__internal/admin/curated-request-check") checks.push(await request.clone().json());
    return adminFetch(request);
  };
  const rejected = await jsonResponse(await f.generate({candidates: [other.spec], source_job_id: other.job.id, sourceJobId: other.job.id}), 409);
  assert.equal(rejected.error, "candidate_job_mismatch");
  assert.deepEqual(reads, []);
  assert.equal(f.bucket.rows.size, 0);
  const created = await create(f, {source_job_id: other.job.id, sourceJobId: other.job.id});
  assert.equal(created.item.source_job_id, f.job.id);
  assert.equal((await storedFor(f, created.links[0].id)).sourceJobId, f.job.id);
  const view = await viewFor(f, created.links[0]);
  assert.equal(Object.hasOwn(view, "source_job_id"), false);
  assert.equal(Object.hasOwn(view, "sourceJobId"), false);
  assert.ok(checks.length >= 3);
  assert.ok(checks.every(check => JSON.stringify(check.source_job_ids) === JSON.stringify([f.job.id])));
});

test("owner-bound revisions reject another job without writing previews and retain same-job additions", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const other = await otherJobCandidate(f), created = await create(f), primary = created.links[0];
  const submitted = await jsonResponse(await saveFor(f, primary, await viewFor(f, primary)));
  await jsonResponse(await selectionAction(f, primary, submitted, "revision-request"));
  const item = (await f.inspect()).item, before = await storedFor(f, primary.id), keys = [...f.bucket.rows.keys()];
  const rejected = await jsonResponse(await ownerUpdate(f, item, "fulfill_revision", {candidates: [other.spec]}), 409);
  assert.equal(rejected.error, "candidate_job_mismatch");
  assert.deepEqual(await storedFor(f, primary.id), before);
  assert.deepEqual([...f.bucket.rows.keys()], keys);
  const extra = await addCandidate(f, "bound-job"), updated = await jsonResponse(await ownerUpdate(f, item, "fulfill_revision", {candidates: [extra]}));
  assert.equal(updated.item.source_job_id, f.job.id);
  assert.equal(updated.item.models.length, 3);
  assert.ok(updated.item.models.every(model => model.job_id === f.job.id));
});

test("initial preparation grows the same EN presentation from one to three candidates without changing its four links or revision rounds", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  f.job.public.listing_kind = "job";
  await f.source.put("public-job-board/v2/jobs/" + f.job.id + ".json", JSON.stringify(f.job));
  const extra = await addCandidate(f, "third"), created = await create(f, {candidates: [f.specs[0]], participants: [{label: "ลูกค้าหลัก"}]}), primary = created.links[0];
  const invitations = [...created.invitations];
  for (let index = 1; index <= 3; index++) {
    const roster = await shareRoster(f, primary);
    const shared = await jsonResponse(await f.participant(primary.id, primary.token, "add-friend", {
      operation_id: "fixture-prepare-friend-" + index, revision: roster.revision, selection_version: roster.selectionVersion, label: "เพื่อน " + index,
    }));
    invitations.push(shared.invitation);
  }
  const item = (await f.inspect()).item, before = await storedFor(f, primary.id);
  for (const invitation of invitations) await viewFor(f, invitationDetails(invitation));
  assert.deepEqual(await storedFor(f, primary.id), before, "opening the customer and friend views does not start selection");
  assert.equal(item.can_prepare_candidates, true);
  const body = {candidates: [f.specs[1], extra]};
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const results = await Promise.all([1, 2].map(() => ownerUpdate(f, item, "prepare_candidates", body).then(response => jsonResponse(response))));
  assert.equal(results.filter(result => result.duplicate).length, 1);
  assert.equal(results[0].receipt_id, results[1].receipt_id);
  assert.ok(results.every(result => result.item.presentation_id === item.presentation_id && result.item.models.length === 3 && result.item.selectionVersion === 2));
  assert.ok(results.every(result => !Object.hasOwn(result, "invitations") && result.item.can_prepare_candidates));
  const after = await storedFor(f, primary.id);
  for (const field of ["id", "recordId", "clientId", "requestId", "sourceJobId", "createdAt", "expiresAt", "brief", "participants", "revisionRequests", "deadlines", "jobSchedule", "paymentLink", "finalization"])
    assert.deepEqual(after[field], before[field], field);
  assert.deepEqual(after.models.slice(0, 1), before.models);
  assert.equal(after.ownerReceipts.length, 1);
  assert.ok(after.models.every(model => model.jobId === f.job.id));
  for (const invitation of invitations) {
    const view = await viewFor(f, invitationDetails(invitation));
    assert.equal(view.models.length, 3); assert.equal(view.participant.status, "pending"); assert.equal(view.participant.response, null);
    assert.deepEqual(view.revisionRounds, {used: 0, limit: 2, pending: null});
    assert.equal(Object.hasOwn(view, "can_prepare_candidates"), false);
  }
  for (const target of (await shareRoster(f, primary)).links) {
    const shared = await jsonResponse(await shareFor(f, primary, await shareRoster(f, primary), target, {operation_id: "fixture-prepare-recover-" + target.participant_id}));
    assert.equal(shared.invitation.url, invitations.find(invitation => invitation.participant_id === target.participant_id).url);
  }
  // A committed retry remains idempotent after a friend starts choosing.
  const friend = invitationDetails(invitations[1]);
  await jsonResponse(await selectionAction(f, friend, await viewFor(f, friend), "stars"));
  const replay = await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", body));
  assert.equal(replay.duplicate, true); assert.equal(replay.item.can_prepare_candidates, false);
  assert.equal(replay.receipt_id, results[0].receipt_id); assert.equal(replay.item.models.length, 3);
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates: [extra]}), 409)).error, "idempotency_conflict");
  assert.equal(f.paymentAuthority.requests.length, 0); assert.equal(f.finalizationAuthority.requests.length, 0);
});

test("initial preparation closes after any participant activity, including cleared history, revisions, payment and Final", async t => {
  for (const activity of ["stars", "cleared stars", "cleared TBC", "draft", "submitted", "profile", "revision", "fulfilled revision", "payment", "Final", "missing history"]) await t.test(activity, async () => {
    const f = await fixture(); bindOwnerRequest(f);
    const created = await create(f, {candidates: [f.specs[0]]}), primary = created.links[0], friend = created.links[1];
    if (["stars", "cleared stars", "cleared TBC"].includes(activity)) {
      const link = activity === "cleared TBC" ? primary : friend, action = activity === "cleared TBC" ? "tbc" : "stars";
      const selected = await jsonResponse(await selectionAction(f, link, await viewFor(f, link), action));
      if (activity.startsWith("cleared")) await jsonResponse(await selectionAction(f, link, selected, action, {operation_id: "fixture-clear-before-preparation", model_ids: []}));
    } else if (["draft", "submitted", "profile", "Final"].includes(activity)) {
      const selected = await jsonResponse(await saveFor(f, primary, await viewFor(f, primary), {
        status: activity === "draft" || activity === "profile" ? "draft" : "submitted",
        ...(activity === "profile" ? {profile: {nickname: "ผู้เลือก", contact: "", contact_permission: false}} : {}),
      }));
      if (activity === "Final") await jsonResponse(await finalizeFor(f, primary, selected));
    } else if (activity.includes("revision")) {
      await jsonResponse(await selectionAction(f, primary, await viewFor(f, primary), "revision-request"));
      if (activity === "fulfilled revision") await jsonResponse(await ownerUpdate(f, (await f.inspect()).item, "fulfill_revision"));
    } else if (activity === "payment") await jsonResponse(await attachPayment(f, created.item.models.map(model => model.id)));
    else {
      const value = await storedFor(f, primary.id); value.participants[0].revision = 1;
      await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(value));
    }
    const item = (await f.inspect()).item, before = await storedFor(f, primary.id), keys = [...f.bucket.rows.keys()];
    assert.equal(item.can_prepare_candidates, false);
    assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates: [f.specs[1]]}), 409)).error, "preparation_closed");
    assert.deepEqual(await storedFor(f, primary.id), before);
    assert.deepEqual([...f.bucket.rows.keys()], keys, "closed preparation never reads or writes candidate previews");
  });
});

test("initial preparation retains owner, bound-job, review and consent checks and accepts no settings changes", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const created = await create(f, {candidates: [f.specs[0]]}), item = created.item, other = await otherJobCandidate(f);
  const before = await storedFor(f, created.links[0].id), keys = [...f.bucket.rows.keys()];
  const unauthorized = await handleShortlist(new Request(ORIGIN + OWNER, {
    method: "POST", headers: {origin: ORIGIN, "content-type": "application/json", authorization: "Bearer " + created.links[0].token},
    body: JSON.stringify({action: "prepare_candidates", record_id: RECORD, operation_id: "fixture-unprivileged-preparation", selection_version: 1, candidates: [f.specs[1]]}),
  }), f.env);
  assert.ok([401, 403].includes(unauthorized.status));
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates: [other.spec]}), 409)).error, "candidate_job_mismatch");
  for (const extra of [{brief: f.brief}, {deadlines: {}}, {job_schedule: null}, {revision_request_id: "a".repeat(32)}, {participants: f.participants}])
    assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates: [f.specs[1]], ...extra}), 400)).error, "invalid_selection_update");
  for (const [candidates, status, error] of [
    [[], 400, "invalid_candidates"], [[f.specs[0]], 400, "invalid_candidates"],
    [[{...f.specs[1], reviewed: false}], 400, "photo_review_required"],
    [[{...f.specs[1], guest_share: false}], 403, "group_consent_required"],
    [[{...f.specs[1], guest_consent_reference: ""}], 400, "guest_consent_reference_required"],
  ]) assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates}), status)).error, error);
  f.rows[1].applicant.share_profile_consent = false; await f.saveRow(f.rows[1]);
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "prepare_candidates", {candidates: [f.specs[1]]}), 409)).error, "candidate_not_eligible");
  assert.deepEqual(await storedFor(f, created.links[0].id), before); assert.deepEqual([...f.bucket.rows.keys()], keys);
  const legacy = await fixture(), unbound = await create(legacy, {candidates: [legacy.specs[0]]});
  assert.equal(unbound.item.can_prepare_candidates, false);
  assert.equal((await jsonResponse(await ownerUpdate(legacy, unbound.item, "prepare_candidates", {candidates: [legacy.specs[1]]}), 409)).error, "preparation_closed");
});

test("initial preparation and a participant starting selection honor the winning CAS without losing either state", async () => {
  for (const firstWriter of ["owner", "participant"]) {
    const f = await fixture(); bindOwnerRequest(f);
    const created = await create(f, {candidates: [f.specs[0]]}), friend = created.links[1], view = await viewFor(f, friend), key = PREFIX + friend.id + ".json";
    f.bucket.synchronizeNextReads(key);
    f.bucket.prioritizeNextWrite(key, value => firstWriter === "owner" ? value.selectionVersion === 2 : value.participants[1].revision === 1);
    const [addition, selection] = await Promise.all([
      ownerUpdate(f, created.item, "prepare_candidates", {candidates: [f.specs[1]]}),
      selectionAction(f, friend, view, "stars"),
    ]);
    if (firstWriter === "owner") {
      await jsonResponse(addition);
      assert.equal((await jsonResponse(selection, 409)).error, "selection_version_conflict");
    } else {
      assert.equal((await jsonResponse(addition, 409)).error, "preparation_closed");
      await jsonResponse(selection);
    }
    const latest = await viewFor(f, friend);
    assert.equal(latest.models.length, firstWriter === "owner" ? 2 : 1);
    assert.equal(latest.selectionVersion, firstWriter === "owner" ? 2 : 1);
    assert.deepEqual(latest.participant.starredModelIds, firstWriter === "owner" ? [] : [view.models[0].id]);
    assert.equal(latest.revisionRounds.used, 0); assert.ok(f.bucket.conflicts > 0);
    assert.equal(f.finalizationAuthority.requests.length, 0);
  }
});

test("initial preparation rechecks source consent, authoritative job binding and its deadline after preview work", async () => {
  const realNow = Date.now; let clock = realNow(); Date.now = () => clock;
  try {
    for (const change of ["consent", "binding", "deadline"]) {
      clock = realNow(); const f = await fixture(); bindOwnerRequest(f);
      const cutoff = clock + 120000, created = await create(f, {candidates: [f.specs[0]],
        deadlines: {friend_selection_at: new Date(clock + 60000).toISOString(), customer_return_at: new Date(cutoff).toISOString()}});
      const original = f.env.ADMIN.fetch;
      f.env.ADMIN.fetch = async request => {
        const response = await original(request);
        if (new URL(request.url).pathname.includes("/" + f.specs[1].application_ref + "/media/")) {
          if (change === "deadline") clock = cutoff;
          else if (change === "binding") f.requestPayload.source_job_id = "JOB-OTHER-CURATED";
          else { f.rows[1].applicant.share_profile_consent = false; await f.saveRow(f.rows[1]); }
        }
        return response;
      };
      const before = await storedFor(f, created.links[0].id);
      const response = await jsonResponse(await ownerUpdate(f, created.item, "prepare_candidates", {candidates: [f.specs[1]]}), change === "binding" ? 410 : 409);
      assert.equal(response.error, {consent: "source_review_required", binding: "link_closed", deadline: "preparation_closed"}[change]);
      assert.deepEqual(await storedFor(f, created.links[0].id), before);
    }
  } finally { Date.now = realNow; }
});

test("owner-bound views media and Final recheck actual model jobs and fail closed after binding changes", async t => {
  for (const change of ["foreign model", "missing stored binding", "request reassigned"]) await t.test(change, async () => {
    const f = await fixture(); bindOwnerRequest(f);
    const other = await otherJobCandidate(f), created = await create(f), primary = created.links[0];
    const view = await viewFor(f, primary), submitted = await jsonResponse(await saveFor(f, primary, view));
    const stored = await storedFor(f, primary.id), checks = [], adminFetch = f.env.ADMIN.fetch;
    if (change === "foreign model") Object.assign(stored.models[0], {jobId: other.job.id, applicationRef: other.row.application_ref});
    if (change === "missing stored binding") delete stored.sourceJobId;
    if (change === "request reassigned") f.requestPayload.source_job_id = other.job.id;
    await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(stored));
    f.env.ADMIN.fetch = async request => {
      if (new URL(request.url).pathname === "/__internal/admin/curated-request-check") checks.push(await request.clone().json());
      return adminFetch(request);
    };
    for (const action of ["view", "media/" + view.models[0].photos[0].id]) {
      assert.equal((await jsonResponse(await f.participant(primary.id, primary.token, action), 410)).error, "link_closed");
    }
    assert.equal((await jsonResponse(await finalizeFor(f, primary, submitted), 410)).error, "link_closed");
    const actualJobs = [...new Set(stored.models.map(model => model.jobId))];
    assert.equal(checks.length, 3);
    assert.ok(checks.every(check => JSON.stringify(check.source_job_ids) === JSON.stringify(actualJobs)));
    assert.equal((await storedFor(f, primary.id)).finalization, null);
    assert.equal(f.finalizationAuthority.requests.length, 0);
  });
});

test("legacy unbound customer requests still curate multiple jobs and Final keeps the original source snapshot", async () => {
  const f = await fixture(), other = await otherJobCandidate(f);
  const created = await create(f, {candidates: [f.specs[0], other.spec], source_job_id: other.job.id}), primary = created.links[0];
  assert.equal(created.item.source_job_id, null);
  const stored = await storedFor(f, primary.id); delete stored.sourceJobId;
  await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(stored));
  const view = await viewFor(f, primary), submitted = await jsonResponse(await saveFor(f, primary, view));
  await jsonResponse(await finalizeFor(f, primary, submitted));
  const snapshot = f.finalizationAuthority.requests[0];
  assert.deepEqual(snapshot.selected, [{job_id: f.job.id, application_ref: f.specs[0].application_ref}]);
  assert.deepEqual(snapshot.released, [{job_id: other.job.id, application_ref: other.row.application_ref}]);
  assert.deepEqual(Object.keys(snapshot).sort(), ["finalization_id", "finalized_at", "presentation_id", "released", "selected", "source_candidates"]);
});

test("an ordinary EN job upload and submission reaches owner review and approved Curated previews without reclassifying the job", async () => {
  const f = await fixture();
  f.job.public.listing_kind = "job";
  f.job.public.application_entry_mode = "direct";
  await f.source.put("public-job-board/v2/jobs/" + f.job.id + ".json", JSON.stringify(f.job));
  const origin = "https://sigil.mmdbkk.com", path = "/public/api/jobs/" + f.job.id;
  f.sourceEnv.ALLOWED_ORIGINS = origin;
  const landing = await handlePublicJobBoardV2Request(new Request(origin + path), f.sourceEnv);
  assert.equal(landing.status, 200);
  const cookie = landing.headers.get("set-cookie").split(";", 1)[0];
  const submit = (suffix, body) => handlePublicJobBoardV2Request(new Request(origin + path + suffix, {
    method: "POST", headers: {cookie, origin, "content-type": "application/json"}, body: JSON.stringify(body),
  }), f.sourceEnv);
  const interest = await jsonResponse(await submit("/interest", {form_version: "job-interest-short-v1"}), 201);
  const applicationPath = "/applications/" + interest.application_ref;
  const grant = await jsonResponse(await submit(applicationPath + "/upload-grant", {slot: 1, content_type: "image/jpeg", size: jpeg.byteLength}));
  const upload = await handlePublicJobBoardV2Request(new Request(origin + grant.upload.url, {
    method: "PUT", headers: {cookie, origin, "content-type": "image/jpeg"}, body: jpeg,
  }), f.sourceEnv);
  assert.equal(upload.status, 200, await upload.clone().text());
  const message = "พร้อมสำหรับงานนี้ครับ\n<img src=x onerror=alert(1)>";
  const submitted = await jsonResponse(await submit(applicationPath + "/submit", {
    form_version: "job-interest-short-v1", nickname: "EN fixture", line_id: "qa-no-contact", share_profile_consent: true,
    customer_message: message,
  }));
  assert.equal(submitted.auto_bound, false);
  assert.equal(submitted.auto_reply, false);

  const adminFetch = f.env.ADMIN.fetch;
  const ownerEnv = {PUBLIC_JOB_BOARD_WORKER: {fetch: request => handlePublicJobBoardV2Request(request, f.sourceEnv)}};
  f.env.ADMIN.fetch = request => new URL(request.url).pathname.startsWith("/v1/admin/jobs/broadcast/")
    ? handleAdminBroadcastRead(request, ownerEnv, {id: "owner-fixture", role: "owner"}) : adminFetch(request);
  const ownerRequest = new Request(ORIGIN + "/v1/admin/jobs/broadcast/" + f.job.id + "/candidates?page=1", {headers: {cookie: COOKIE}});
  const queue = await jsonResponse(await f.env.ADMIN.fetch(ownerRequest));
  const row = queue.candidates.find(candidate => candidate.application_ref === interest.application_ref);
  assert.equal(queue.job.public.listing_kind, "job");
  assert.equal(row.submission_status, "submitted");
  assert.equal(row.workflow_status, "candidate_pending_owner");
  assert.equal(row.applicant.customer_message, message);
  assert.equal(row.applicant.age, undefined, "ordinary EN keeps its light response form");
  assert.equal(row.uploads[0].sha256, await hash(jpeg));
  const spec = {...f.specs[0], application_ref: interest.application_ref};
  assert.equal((await f.generate({candidates: [{...spec, reviewed: false}]})).status, 400);
  assert.equal((await f.generate({candidates: [{...spec, guest_share: false}]})).status, 403);
  const created = await create(f, {candidates: [spec]});
  const view = await viewFor(f, created.links[0]);
  assert.equal(view.models.length, 1);
  assert.equal(view.models[0].customer_message, message);
  const mediaPath = "media/" + view.models[0].photos[0].id;
  const media = await f.participant(created.links[0].id, created.links[0].token, mediaPath);
  assert.equal(media.status, 200);
  assert.deepEqual(new Uint8Array(await media.arrayBuffer()), webp);
  assert.equal(f.finalizationAuthority.requests.length, 0, "preparing a presentation never finalizes or sends a release notice");

  for (const change of [
    candidate => { candidate.workflow_status = "owner_rejected"; },
    candidate => { candidate.applicant.share_profile_consent = false; },
    candidate => { candidate.uploads[0].sha256 = "f".repeat(64); },
  ]) {
    const changed = structuredClone(row); change(changed); await f.saveRow(changed);
    assert.equal((await f.participant(created.links[0].id, created.links[0].token, "view")).status, 409);
    assert.equal((await f.participant(created.links[0].id, created.links[0].token, mediaPath)).status, 409);
  }
  await f.saveRow(row);
  assert.equal((await viewFor(f, created.links[0])).models[0].customer_message, message);
});

test("candidate preparation and source rechecks reject unknown listing kinds, private jobs and ineligible ordinary job applications", async t => {
  for (const [name, alter] of [
    ["unknown listing kind", f => { f.job.public.listing_kind = "unknown"; }],
    ["missing listing kind", f => { delete f.job.public.listing_kind; }],
    ["private job", f => { f.job.public.world = "private"; }],
    ["unpublished job", f => { f.job.status = "draft"; }],
    ["direct-contact inquiry", f => { f.rows[0].application_kind = "direct_contact"; }],
    ["unsubmitted profile", f => { f.rows[0].submission_status = "draft"; }],
    ["rejected profile", f => { f.rows[0].workflow_status = "owner_rejected"; }],
    ["withdrawn profile consent", f => { f.rows[0].applicant.share_profile_consent = false; }],
  ]) await t.test(name, async () => {
    const f = await fixture(); f.job.public.listing_kind = "job"; alter(f);
    await f.source.put("public-job-board/v2/jobs/" + f.job.id + ".json", JSON.stringify(f.job));
    await f.saveRow(f.rows[0]);
    const prepared = await jsonResponse(await f.generate({candidates: [f.specs[0]]}), 409);
    assert.equal(prepared.error, "candidate_not_eligible");
    const checked = await jsonResponse(await f.env.PUBLIC_JOB_BOARD_SOURCE.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-source-check", {
      method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
      body: JSON.stringify({audience: "public", candidates: [{job_id: f.job.id, application_ref: f.rows[0].application_ref,
        photos: [{slot: 1, sha256: f.rows[0].uploads[0].sha256}]}]}),
    })), 409);
    assert.equal(checked.error, "curated_source_review_required");
    assert.equal([...f.bucket.rows.keys()].filter(key => key.startsWith(PREFIX)).length, 0);
  });
});

test("customer messages are bounded literal source snapshots; forged candidate text and absent legacy fields do not leak", async () => {
  const f = await fixture();
  const sourceMessage = "ฝากข้อความถึงลูกค้า\n<script>alert('literal')</script> & <b>ข้อความ</b>";
  f.rows[0].applicant.customer_message = sourceMessage;
  await f.saveRow(f.rows[0]);
  const created = await create(f, {candidates: f.specs.map(spec => ({...spec, customer_message: "forged owner input", customerMessage: "forged internal input"}))});
  assert.equal(created.item.models[0].customer_message, sourceMessage);
  assert.equal(Object.hasOwn(created.item.models[1], "customer_message"), false);
  const stored = await storedFor(f, created.links[0].id);
  assert.equal(stored.models[0].customerMessage, sourceMessage);
  assert.equal(Object.hasOwn(stored.models[1], "customerMessage"), false);
  f.rows[0].applicant.customer_message = "unreviewed later source edit"; await f.saveRow(f.rows[0]);
  for (const link of created.links) {
    const view = await viewFor(f, link);
    assert.equal(view.models[0].customer_message, sourceMessage);
    assert.equal(Object.hasOwn(view.models[1], "customer_message"), false);
    assert.doesNotMatch(JSON.stringify(view), /forged|unreviewed later|do-not-expose/);
  }
  const bounded = await fixture();
  bounded.rows[0].applicant.customer_message = "ข".repeat(501);
  bounded.rows[1].applicant.customer_message = " \n\t ";
  for (const row of bounded.rows) await bounded.saveRow(row);
  const result = await create(bounded), view = await viewFor(bounded, result.links[0]);
  assert.equal(view.models[0].customer_message, "ข".repeat(500));
  assert.equal(Object.hasOwn(view.models[1], "customer_message"), false);
});

test("three private links open without MY MMD and expose only approved previews and the holder's own response", async () => {
  const f = await fixture();
  const created = await create(f);
  assert.equal(created.invitations.length, 3);
  assert.equal(created.item.models.length, 2);
  assert.equal(created.item.summary.total, 3);
  assert.equal(created.item.summary.submitted, 0);
  assert.equal(created.item.summary.pending, 3);
  assert.equal(created.item.request_active, true);
  assert.equal((await f.generate()).status, 409);
  const views = await Promise.all(created.links.map(link => viewFor(f, link)));
  for (let index = 0; index < views.length; index += 1) {
    const view = views[index];
    assert.equal(view.participant.id, created.links[index].participantId);
    assert.equal(view.participant.label, f.participants[index].label);
    assert.equal(view.participant.brief, f.participants[index].brief);
    assert.equal(view.participant.status, "pending");
    assert.equal(view.participant.role, index === 0 ? "primary" : "participant");
    assert.equal(view.participant.response, null);
    assert.equal(view.models.length, 2);
    assert.deepEqual(view.brief, f.brief);
    assert.doesNotMatch(JSON.stringify(view), /do-not-expose|canonical_client_id|application_ref|sourceHash|consent-fixture|tokenHash|receipts/);
    assert.equal("participants" in view, false);
    assert.equal("summary" in view, false);
    assert.equal("invitations" in view, false);
    for (let other = 0; other < views.length; other += 1) {
      if (other !== index) assert.equal(JSON.stringify(view).includes(f.participants[other].brief), false);
    }
  }
  const media = await f.participant(created.links[0].id, created.links[0].token, "media/" + views[0].models[0].photos[0].id);
  assert.equal(media.status, 200);
  assert.equal(media.headers.get("content-type"), "image/webp");
  assert.match(media.headers.get("cache-control"), /no-store/);
  assert.deepEqual(new Uint8Array(await media.arrayBuffer()), webp);
  assert.equal((await f.participant(created.links[0].id, created.links[0].token, "media/" + "f".repeat(32))).status, 404);
  const stored = JSON.stringify(await storedFor(f, created.links[0].id));
  for (const link of created.links) assert.equal(stored.includes(link.token), false, "raw link token must not be stored");
  const inspected = JSON.stringify(await f.inspect());
  for (const link of created.links) assert.equal(inspected.includes(link.token), false, "readback must not reissue tokens");
});

test("drafts, ranked submissions and explicit no-match remain distinct and aggregate by person", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const first = await viewFor(f, links[0]);
  const ranked = [first.models[1].id, first.models[0].id];
  const draft = await jsonResponse(await saveFor(f, links[0], first, {model_ids: ranked, status: "draft", note: "ตัวเลือกสำรอง"}));
  assert.equal(draft.participant.status, "draft");
  assert.deepEqual(draft.participant.response.modelIds, ranked);
  assert.equal((await f.inspect()).item.summary.submitted, 0);
  const restored = await viewFor(f, links[0]);
  assert.deepEqual(restored.participant.response.modelIds, ranked);
  const submitted = await jsonResponse(await saveFor(f, links[0], restored, {operation_id: "fixture-operation-submit-01", model_ids: ranked, note: "อันดับหนึ่งและสำรอง"}));
  assert.equal(submitted.participant.status, "submitted");
  assert.ok(submitted.participant.response.submittedAt);
  const second = await viewFor(f, links[1]);
  await jsonResponse(await saveFor(f, links[1], second, {model_ids: [first.models[1].id], note: "คนที่สองเลือกตรงกัน"}));
  const third = await viewFor(f, links[2]);
  assert.equal((await saveFor(f, links[2], third, {model_ids: [], no_match: false})).status, 400);
  assert.equal((await saveFor(f, links[2], third, {model_ids: [], no_match: true, note: ""})).status, 400);
  assert.equal((await saveFor(f, links[2], third, {no_match: true})).status, 400);
  await jsonResponse(await saveFor(f, links[2], third, {model_ids: [], no_match: true, note: "ยังไม่มีคนที่ตรงโจทย์ ขอคนที่สื่อสารภาษาอังกฤษได้"}));
  const {item} = await f.inspect();
  assert.equal(item.summary.submitted, 3);
  assert.equal(item.summary.pending, 0);
  assert.equal(item.participants[2].response.noMatch, true);
  assert.deepEqual(item.participants[2].response.modelIds, []);
  const top = item.summary.ranking.find(row => row.model_id === first.models[1].id);
  assert.equal(top.votes, 2);
  assert.equal(top.first_choices, 2);
  const reserve = item.summary.ranking.find(row => row.model_id === first.models[0].id);
  assert.equal(reserve.votes, 1);
  assert.equal(reserve.first_choices, 0);
  const own = await viewFor(f, links[0]);
  assert.equal(JSON.stringify(own).includes("คนที่สองเลือกตรงกัน"), false);
  assert.equal(JSON.stringify(own).includes("ขอคนที่สื่อสารภาษาอังกฤษได้"), false);
});

test("a participant can save an empty draft and revise before expiry; the brief's selection limit is enforced", async () => {
  const f = await fixture();
  const {links} = await create(f, {brief: {...f.brief, selection_limit: 1}});
  const view = await viewFor(f, links[0]);
  const empty = await jsonResponse(await saveFor(f, links[0], view, {model_ids: [], note: "กำลังพิจารณา", status: "draft"}));
  assert.deepEqual(empty.participant.response.modelIds, []);
  assert.equal(empty.participant.status, "draft");
  const refreshed = await viewFor(f, links[0]);
  assert.equal((await saveFor(f, links[0], refreshed, {operation_id: "fixture-operation-too-many", model_ids: view.models.map(model => model.id)})).status, 400);
  const sent = await jsonResponse(await saveFor(f, links[0], refreshed, {operation_id: "fixture-operation-first-send"}));
  assert.equal(sent.participant.status, "submitted");
  const submittedView = await viewFor(f, links[0]);
  await jsonResponse(await saveFor(f, links[0], submittedView, {operation_id: "fixture-operation-revise-01", model_ids: [view.models[1].id], note: "เปลี่ยนตัวเลือก"}));
  const {item} = await f.inspect();
  assert.equal(item.summary.submitted, 1);
  assert.equal(item.summary.pending, 2);
  assert.deepEqual(item.participants[0].response.modelIds, [view.models[1].id]);
  assert.equal(item.summary.ranking.find(row => row.model_id === view.models[1].id).votes, 1);
  assert.equal(item.summary.ranking.find(row => row.model_id === view.models[0].id)?.votes || 0, 0);
});

test("idempotency is per participant, stale edits cannot overwrite, and replay does not roll back a later response", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const original = await viewFor(f, links[0]);
  const first = await jsonResponse(await saveFor(f, links[0], original));
  const duplicate = await jsonResponse(await saveFor(f, links[0], original));
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.receipt_id, first.receipt_id);
  assert.equal((await saveFor(f, links[0], original, {note: "เปลี่ยนเนื้อหาของ operation เดิม"})).status, 409);
  const stale = await jsonResponse(await saveFor(f, links[0], original, {operation_id: "fixture-operation-stale-001"}), 409);
  assert.equal(stale.error, "revision_conflict");
  const anotherPerson = await viewFor(f, links[1]);
  await jsonResponse(await saveFor(f, links[1], anotherPerson));
  const current = await viewFor(f, links[0]);
  const revised = await jsonResponse(await saveFor(f, links[0], current, {operation_id: "fixture-operation-new-00001", model_ids: [original.models[1].id], note: "คำตอบล่าสุด"}));
  const replay = await jsonResponse(await saveFor(f, links[0], original));
  assert.equal(replay.duplicate, true);
  assert.equal(replay.receipt_id, first.receipt_id);
  assert.equal(replay.participant.revision, revised.participant.revision);
  assert.equal(replay.participant.response.note, "คำตอบล่าสุด");
  assert.deepEqual((await viewFor(f, links[0])).participant.response.modelIds, [original.models[1].id]);
  assert.equal((await f.inspect()).item.summary.submitted, 2);
});

test("simultaneous submissions by different participants merge without losing a person's answer", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const first = await viewFor(f, links[0]);
  const second = await viewFor(f, links[1]);
  f.bucket.synchronizeNextReads(PREFIX + links[0].id + ".json");
  const responses = await Promise.all([
    saveFor(f, links[0], first, {note: "คำตอบพร้อมกันคนหนึ่ง"}),
    saveFor(f, links[1], second, {model_ids: [second.models[1].id], note: "คำตอบพร้อมกันคนสอง"}),
  ]);
  for (const response of responses) await jsonResponse(response);
  assert.ok(f.bucket.conflicts >= 1, "the test must exercise a real conditional-write collision");
  const {item} = await f.inspect();
  assert.equal(item.summary.submitted, 2);
  assert.equal(item.participants[0].response.note, "คำตอบพร้อมกันคนหนึ่ง");
  assert.equal(item.participants[1].response.note, "คำตอบพร้อมกันคนสอง");
  assert.deepEqual(item.participants[0].response.modelIds, [first.models[0].id]);
  assert.deepEqual(item.participants[1].response.modelIds, [second.models[1].id]);
});

test("two tabs for one participant cannot overwrite each other, while identical concurrent retries return one receipt", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const original = await viewFor(f, links[0]);
  f.bucket.synchronizeNextReads(PREFIX + links[0].id + ".json");
  const competing = await Promise.all([
    saveFor(f, links[0], original, {operation_id: "fixture-tab-one-operation", note: "แท็บแรก"}),
    saveFor(f, links[0], original, {operation_id: "fixture-tab-two-operation", note: "แท็บสอง"}),
  ]);
  assert.deepEqual(competing.map(response => response.status).sort(), [200, 409]);
  const latest = await viewFor(f, links[1]);
  f.bucket.synchronizeNextReads(PREFIX + links[0].id + ".json");
  const duplicates = await Promise.all([
    saveFor(f, links[1], latest),
    saveFor(f, links[1], latest),
  ]);
  const payloads = await Promise.all(duplicates.map(response => jsonResponse(response)));
  assert.equal(payloads[0].receipt_id, payloads[1].receipt_id);
  assert.equal(payloads.filter(payload => payload.duplicate).length, 1);
  assert.equal((await f.inspect()).item.summary.submitted, 2);
});

test("bearers cannot select another participant, use owner invitation administration or use the removed member RPC", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const original = await viewFor(f, links[0]);
  for (const extra of [
    {participant_id: links[1].participantId},
    {client_id: OTHER},
    {request_id: "req_not_the_same_request"},
  ]) {
    assert.equal((await saveFor(f, links[0], original, extra)).status, 400);
  }
  assert.equal((await viewFor(f, links[1])).participant.status, "pending");
  assert.equal((await f.participant(links[0].id, links[0].token, "share", {})).status, 404);
  assert.equal((await f.participant(links[0].id, links[0].token, "rotate_link", {})).status, 404);
  const withoutBearer = await handleShortlist(new Request(ORIGIN + PARTICIPANT + "/" + links[0].id + "/view"), f.env);
  assert.equal(withoutBearer.status, 401);
  const queryToken = await handleShortlist(new Request(ORIGIN + PARTICIPANT + "/" + links[0].id + "/view?t=" + links[0].token, {
    headers: {authorization: "Bearer " + links[0].token},
  }), f.env);
  assert.equal(queryToken.status, 400);
  const unauthorizedOwner = await handleShortlist(new Request(ORIGIN + OWNER + "?record_id=" + RECORD, {
    headers: {authorization: "Bearer " + links[0].token},
  }), f.env);
  assert.ok([401, 403].includes(unauthorizedOwner.status));
  const oldRpc = new Request("https://curated-selection.internal/__internal/curated-selection", {
    method: "POST",
    headers: {"content-type": "application/json", "x-mmd-service-caller": "member-pages-worker"},
    body: JSON.stringify({action: "view", client_id: CLIENT, request_id: REQUEST}),
  });
  assert.ok([403, 404].includes((await handleShortlist(oldRpc, f.env)).status));
});

test("owner revoke and link rotation win safely against stale writes or preserve a submission that wins first", async () => {
  for (const action of ["revoke", "rotate_link"]) {
    for (const firstWriter of ["owner", "participant"]) {
      const f = await fixture();
      const {links} = await create(f);
      const view = await viewFor(f, links[0]);
      const key = PREFIX + links[0].id + ".json";
      const original = await storedFor(f, links[0].id);
      f.bucket.synchronizeNextReads(key);
      f.bucket.prioritizeNextWrite(key, value => firstWriter === "participant"
        ? value.participants[0].status === "submitted"
        : action === "revoke"
          ? value.state === "revoked"
          : value.participants[0].tokenHash !== original.participants[0].tokenHash);
      const [participantResponse, ownerResponse] = await Promise.all([
        saveFor(f, links[0], view, {note: "คำตอบขณะจัดการลิงก์"}),
        f.owner({action, record_id: RECORD, participant_id: links[0].participantId}),
      ]);
      const ownerData = await jsonResponse(ownerResponse);
      assert.equal(participantResponse.status, firstWriter === "participant" ? 200 : 410,
        action + " / " + firstWriter + " / " + await participantResponse.text());
      assert.ok(f.bucket.conflicts >= 1, "the stale conditional write must collide");
      const after = (await f.inspect()).item;
      assert.equal(after.summary.submitted, firstWriter === "participant" ? 1 : 0);
      if (firstWriter === "participant") assert.equal(after.participants[0].response.note, "คำตอบขณะจัดการลิงก์");
      assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 410);
      if (action === "revoke") {
        assert.equal(after.state, "revoked");
      } else {
        const replacement = invitationDetails(ownerData.invitations[0]);
        assert.equal((await viewFor(f, replacement)).participant.status, firstWriter === "participant" ? "submitted" : "pending");
      }
    }
  }
});

test("owner rotates only one link and retains its response; revoke closes all links without deleting replies", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const initial = await viewFor(f, links[0]);
  await jsonResponse(await saveFor(f, links[0], initial, {note: "คำตอบที่ต้องเก็บ"}));
  const rotated = await jsonResponse(await f.owner({action: "rotate_link", record_id: RECORD, participant_id: links[0].participantId}));
  assert.equal(rotated.invitations.length, 1);
  const replacement = invitationDetails(rotated.invitations[0]);
  assert.equal(replacement.participantId, links[0].participantId);
  assert.notEqual(replacement.token, links[0].token);
  assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 410);
  const current = await viewFor(f, replacement);
  assert.equal(current.participant.response.note, "คำตอบที่ต้องเก็บ");
  assert.equal((await viewFor(f, links[1])).participant.status, "pending");
  const revoked = await jsonResponse(await f.owner({action: "revoke", record_id: RECORD}));
  assert.equal(revoked.item.state, "revoked");
  assert.equal(revoked.item.participants[0].response.note, "คำตอบที่ต้องเก็บ");
  assert.equal(revoked.item.summary.submitted, 1);
  for (const link of [replacement, links[1], links[2]]) {
    assert.equal((await f.participant(link.id, link.token, "view")).status, 410);
    assert.equal((await f.participant(link.id, link.token, "media/" + initial.models[0].photos[0].id)).status, 410);
    assert.equal((await saveFor(f, link, current)).status, 410);
  }
  const readback = await f.inspect();
  assert.equal(readback.item.participants.length, 3);
  assert.equal(readback.item.participants[0].response.note, "คำตอบที่ต้องเก็บ");
});

test("source withdrawal, request closure and reassignment stop participant access but closed requests retain owner readback", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const view = await viewFor(f, links[0]);
  await jsonResponse(await saveFor(f, links[0], view, {note: "อ่านย้อนหลังได้"}));
  f.rows[0].applicant.share_profile_consent = false;
  await f.saveRow(f.rows[0]);
  assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 409);
  assert.equal((await f.participant(links[0].id, links[0].token, "media/" + view.models[0].photos[0].id)).status, 409);
  assert.equal((await saveFor(f, links[1], view)).status, 409);
  f.rows[0].applicant.share_profile_consent = true;
  await f.saveRow(f.rows[0]);
  f.requestPayload.canonical_client_id = OTHER;
  assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 410);
  f.requestPayload.canonical_client_id = CLIENT;
  f.requestPayload.status = "closed";
  assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 410);
  const closed = await f.inspect();
  assert.equal(closed.item.request_active, false);
  assert.equal(closed.item.participants[0].response.note, "อ่านย้อนหลังได้");
  const rotateClosed = await f.owner({action: "rotate_link", record_id: RECORD, participant_id: links[0].participantId});
  assert.ok([409, 410].includes(rotateClosed.status), await rotateClosed.text());
  assert.equal((await f.owner({action: "revoke", record_id: RECORD})).status, 200);

  const privateFixture = await fixture();
  privateFixture.requestPayload.model.audience = "private";
  assert.equal((await privateFixture.generate()).status, 403);
  const callback = await fixture();
  callback.rows[0].application_kind = "direct_contact";
  await callback.saveRow(callback.rows[0]);
  assert.equal((await callback.generate({candidates: [callback.specs[0]]})).status, 409);
});

test("expired presentations deny photos and submissions without clearing owner results", async () => {
  const f = await fixture();
  const {links} = await create(f);
  const view = await viewFor(f, links[0]);
  await jsonResponse(await saveFor(f, links[0], view));
  const stored = await storedFor(f, links[0].id);
  stored.expiresAt = "2000-01-01T00:00:00.000Z";
  await f.bucket.put(PREFIX + links[0].id + ".json", JSON.stringify(stored), {httpMetadata: {contentType: "application/json"}});
  assert.equal((await f.participant(links[0].id, links[0].token, "view")).status, 410);
  assert.equal((await f.participant(links[0].id, links[0].token, "media/" + view.models[0].photos[0].id)).status, 410);
  assert.equal((await saveFor(f, links[0], view)).status, 410);
  assert.equal((await f.inspect()).item.summary.submitted, 1);
});

test("standalone shell has no member routes or sample profiles and preserves the owner gate", async () => {
  const f = await fixture();
  const page = await worker.fetch(new Request(ORIGIN + "/partner/models?curated=selection"), f.env);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /CURATED SELECTION/);
  assert.match(html, /nonce=/);
  assert.match(page.headers.get("content-security-policy"), /script-src 'nonce-/);
  assert.doesNotMatch(html, /Original0|do-not-expose|\/member\/api|\/my-mmd|curated=member|curated=guest|localStorage/);
  const scripts = [...html.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1);
  for (const script of scripts) assert.doesNotThrow(() => new Function(script[1]));
  const ownerForbidden = await handleByYourRequestAdmin(
    new Request(ORIGIN + "/v1/admin/my-mmd/your-request?presentation_record=" + RECORD),
    f.adminEnv,
    {id: "admin", role: "admin"},
  );
  assert.equal(ownerForbidden.status, 403);
});

async function until(check, message = "UI did not settle") {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.ok(check(), message);
}

async function clientPage(t, f, invitation, options = {}) {
  const url = options.url || invitation.url;
  const response = await worker.fetch(new Request(url), f.env);
  const html = await response.text();
  const calls = [], assets = [], errors = [], pendingFetches = new Set(), console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error));
  let objectSequence = 0;
  const dom = new JSDOM(html, {
    url, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: console,
    beforeParse(window) {
      Object.defineProperty(window, "crypto", {value: globalThis.crypto});
      window.AbortController = AbortController;
      window.URL.createObjectURL = () => "blob:" + ORIGIN + "/fixture-" + (++objectSequence);
      window.URL.revokeObjectURL = () => {};
      window.matchMedia = () => ({matches: true});
      window.HTMLElement.prototype.scrollIntoView = () => {};
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      window.HTMLDialogElement.prototype.close = function () { this.open = false; };
      const src = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, "src");
      Object.defineProperty(window.HTMLImageElement.prototype, "src", {
        ...src,
        set(value) { assets.push({src: value, location: window.location.href}); src.set.call(this, value); },
      });
      for (const [key, value] of Object.entries(options.storage || {})) window.sessionStorage.setItem(key, value);
      window.fetch = (path, init = {}) => {
        const target = new URL(path, window.location.href);
        const headers = new Headers(init.headers);
        if (init.method === "POST") headers.set("origin", ORIGIN);
        const request = new Request(target, {...init, headers});
        const call = {path: target.pathname, method: request.method, payload: init.body ? JSON.parse(init.body) : null, authorization: headers.get("authorization")};
        calls.push(call);
        const invoke = () => handleShortlist(request, f.env);
        const pending = Promise.resolve().then(() => options.fetch ? options.fetch({call, invoke, window}) : invoke());
        pendingFetches.add(pending);
        pending.then(() => pendingFetches.delete(pending), () => pendingFetches.delete(pending));
        return pending;
      };
    },
  });
  t.after(async () => {
    // A real page lifecycle suspends the UI before the document disappears.
    // Drain response/body continuations so jsdom's removed document is never
    // mistaken for an application error from a still-pending payment refresh.
    dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide", {persisted: false}));
    for (let turn = 0; turn < 3; turn += 1) {
      await Promise.allSettled([...pendingFetches]);
      await new Promise(resolve => setImmediate(resolve));
    }
    dom.window.close();
  });
  return {dom, window: dom.window, q: id => dom.window.document.getElementById(id), calls, assets, errors};
}

function typeNote(ui, value) {
  ui.q("note").value = value;
  ui.q("note").dispatchEvent(new ui.window.Event("input", {bubbles: true}));
}

function choose(ui, id) {
  const button = ui.window.document.querySelector('[data-choose="' + id + '"]');
  assert.ok(button);
  assert.equal(button.disabled, false);
  button.click();
}

test("client clears invitation credentials before assets and keeps each participant's session separate", async t => {
  const f = await fixture();
  const created = await create(f);
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("workspace").hidden);
  assert.equal(ui.window.location.hash, "");
  assert.equal(ui.window.location.href.includes(created.links[0].token), false);
  assert.ok(ui.assets.length >= 1);
  assert.ok(ui.assets.every(asset => !asset.location.includes(created.links[0].token)));
  const storageKey = "mmd-curated-selection:" + created.links[0].id + ":" + created.links[0].participantId;
  assert.equal(ui.window.sessionStorage.getItem(storageKey), created.links[0].token);
  assert.ok(ui.calls.every(call => call.authorization === "Bearer " + created.links[0].token));
  const secondAddress = new URL(created.invitations[1].url);
  secondAddress.hash = "";
  secondAddress.searchParams.set("p", created.links[1].id);
  secondAddress.searchParams.set("u", created.links[1].participantId);
  const second = await clientPage(t, f, created.invitations[1], {url: secondAddress.href, storage: {[storageKey]: created.links[0].token}});
  assert.equal(second.q("workspace").hidden, true);
  assert.match(second.q("gate-title").textContent, /กรุณาเปิดลิงก์สำหรับคุณ/);
  assert.equal(second.calls.length, 0, "one person's token must not be reused for another link");
  assert.equal(ui.errors.length, 0);
});

test("client submits the visible ranking, restores a draft, and sends an explicit no-match answer", async t => {
  const f = await fixture();
  const created = await create(f);
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("workspace").hidden);
  const view = await viewFor(f, created.links[0]);
  choose(ui, view.models[0].id);
  choose(ui, view.models[1].id);
  ui.window.document.querySelector('[aria-label="เลื่อน ' + view.models[1].name + ' ขึ้น"]').click();
  typeNote(ui, "เรียงคนที่สนใจไว้ก่อน");
  ui.q("draft").click();
  await until(() => ui.q("status").dataset.kind === "success");
  const draft = (await viewFor(f, created.links[0])).participant;
  assert.equal(draft.status, "draft");
  assert.deepEqual(draft.response.modelIds, [view.models[1].id, view.models[0].id]);
  const restored = await clientPage(t, f, created.invitations[0]);
  await until(() => !restored.q("workspace").hidden);
  assert.equal(restored.q("note").value, "เรียงคนที่สนใจไว้ก่อน");
  assert.deepEqual([...restored.q("ranked").querySelectorAll(".rank-name")].map(element => element.textContent), [view.models[1].name, view.models[0].name]);
  restored.q("no-match").checked = true;
  restored.q("no-match").dispatchEvent(new restored.window.Event("change", {bubbles: true}));
  typeNote(restored, "ยังอยากได้ตัวเลือกที่พูดภาษาอังกฤษได้");
  restored.q("submit").click();
  await until(() => restored.q("status").dataset.kind === "success");
  const submitted = (await viewFor(f, created.links[0])).participant;
  assert.equal(submitted.status, "submitted");
  assert.equal(submitted.response.noMatch, true);
  assert.deepEqual(submitted.response.modelIds, []);
  assert.equal(restored.q("edit").hidden, false);
  assert.equal(restored.q("note").disabled, true);
});

test("client retries a lost save response with the same operation id and reports only confirmed success", async t => {
  const f = await fixture();
  const created = await create(f);
  let loseResponse = true;
  const ui = await clientPage(t, f, created.invitations[0], {
    fetch: async ({call, invoke}) => {
      const response = await invoke();
      if (call.path.endsWith("/save") && loseResponse) { loseResponse = false; throw Error("simulated lost response"); }
      return response;
    },
  });
  await until(() => !ui.q("workspace").hidden);
  const view = await viewFor(f, created.links[0]);
  choose(ui, view.models[0].id);
  typeNote(ui, "คำตอบที่เครือข่ายส่งกลับไม่ถึง");
  ui.q("submit").click();
  await until(() => ui.q("status").dataset.kind === "error" && !ui.q("submit").disabled);
  assert.match(ui.q("status").textContent, /ยังยืนยันการบันทึกไม่ได้/);
  assert.equal(ui.q("note").value, "คำตอบที่เครือข่ายส่งกลับไม่ถึง");
  ui.q("submit").click();
  await until(() => ui.q("status").dataset.kind === "success");
  const saved = ui.calls.filter(call => call.path.endsWith("/save"));
  assert.equal(saved.length, 2);
  assert.equal(saved[0].payload.operation_id, saved[1].payload.operation_id);
  assert.deepEqual(saved[0].payload, saved[1].payload);
  assert.equal((await f.inspect()).item.summary.submitted, 1);
});

test("client preserves local edits on conflict and requires a deliberate choice before replacing the newer response", async t => {
  const f = await fixture();
  const created = await create(f);
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("workspace").hidden);
  const initial = await viewFor(f, created.links[0]);
  choose(ui, initial.models[0].id);
  typeNote(ui, "ตัวเลือกในหน้านี้");
  await jsonResponse(await saveFor(f, created.links[0], initial, {operation_id: "fixture-other-tab-response", model_ids: [initial.models[1].id], note: "คำตอบจากอีกแท็บ"}));
  ui.q("submit").click();
  await until(() => !ui.q("conflict").hidden);
  assert.equal(ui.q("note").value, "ตัวเลือกในหน้านี้");
  assert.equal(ui.q("submit").disabled, true);
  ui.q("compare").click();
  await until(() => !ui.q("comparison").hidden);
  assert.match(ui.q("latest-answer").textContent, /คำตอบจากอีกแท็บ/);
  ui.q("keep-local").click();
  assert.equal(ui.q("note").value, "ตัวเลือกในหน้านี้");
  ui.q("submit").click();
  await until(() => ui.q("status").dataset.kind === "success");
  assert.equal((await viewFor(f, created.links[0])).participant.response.note, "ตัวเลือกในหน้านี้");

  // Save success is shown before the payment refresh unlocks editing.
  await until(() => !ui.q("edit").hidden && !ui.q("edit").disabled, "Edit did not become available after payment refresh");
  ui.q("edit").click();
  assert.equal(ui.q("note").disabled, false);
  typeNote(ui, "การแก้ไขที่ยอมทิ้ง");
  const beforeNewer = await viewFor(f, created.links[0]);
  await jsonResponse(await saveFor(f, created.links[0], beforeNewer, {operation_id: "fixture-other-tab-response-two", note: "เลือกใช้คำตอบใหม่จากอีกแท็บ"}));
  ui.q("submit").click();
  await until(() => !ui.q("conflict").hidden);
  ui.q("compare").click();
  await until(() => !ui.q("comparison").hidden);
  ui.q("use-latest").click();
  assert.equal(ui.q("note").value, "เลือกใช้คำตอบใหม่จากอีกแท็บ");
  assert.equal(ui.q("note").disabled, true);
  assert.equal(ui.q("conflict").hidden, true);
});

test("client returns from bfcache with unsaved choices intact and refuses a mismatched participant response", async t => {
  const f = await fixture();
  const created = await create(f);
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("workspace").hidden);
  const initial = await viewFor(f, created.links[0]);
  choose(ui, initial.models[0].id);
  typeNote(ui, "ยังไม่ได้ส่งเมื่อออกจากหน้า");
  ui.window.dispatchEvent(new ui.window.PageTransitionEvent("pagehide", {persisted: true}));
  assert.equal(ui.q("workspace").hidden, true);
  assert.equal(ui.q("models").children.length, 0);
  ui.window.dispatchEvent(new ui.window.PageTransitionEvent("pageshow", {persisted: true}));
  await until(() => !ui.q("workspace").hidden);
  assert.equal(ui.q("note").value, "ยังไม่ได้ส่งเมื่อออกจากหน้า");
  assert.equal(ui.window.document.querySelector('[data-choose="' + initial.models[0].id + '"]').getAttribute("aria-pressed"), "true");
  assert.ok(ui.calls.filter(call => call.path.endsWith("/view")).length >= 2);

  const mismatched = await clientPage(t, f, created.invitations[1], {
    fetch: async ({call, invoke}) => {
      const response = await invoke();
      if (!call.path.endsWith("/view")) return response;
      const data = await response.json();
      return Response.json({...data, participant: {...data.participant, id: created.links[0].participantId}});
    },
  });
  await until(() => !mismatched.q("retry").hidden);
  assert.equal(mismatched.q("workspace").hidden, true);
  assert.equal(mismatched.q("models").children.length, 0);
  assert.equal(mismatched.calls.filter(call => call.path.includes("/media/")).length, 0);
});

const paymentFor = (f, link) => f.participant(link.id, link.token, "payment");
const attachPayment = (f, ids, extra = {}) => f.owner({
  action: "attach_payment", record_id: RECORD, session_id: SESSION, payable_model_ids: ids, reviewed: true, ...extra,
});

async function readyQuote(f, created) {
  const view = await viewFor(f, created.links[0]);
  const ids = view.models.map(model => model.id);
  await jsonResponse(await attachPayment(f, ids));
  await jsonResponse(await saveFor(f, created.links[0], view, {model_ids: ids}));
  return viewFor(f, created.links[0]);
}

test("exactly one owner-designated primary participant can access payment", async () => {
  const f = await fixture();
  const invalidRole = f.participants.map((participant, index) => ({...participant, role: index === 0 ? "owner" : "participant"}));
  assert.equal((await f.generate({participants: invalidRole})).status, 400);
  assert.equal((await f.generate({participants: f.participants.map(participant => ({...participant, role: "primary"}))})).status, 400);
  assert.equal((await f.generate({participants: f.participants.map(participant => ({...participant, role: "participant"}))})).status, 400);
  const created = await create(f, {participants: f.participants.map((participant, index) => ({...participant, role: index === 1 ? "primary" : "participant"}))});
  assert.equal((await viewFor(f, created.links[1])).participant.role, "primary");
  assert.equal((await paymentFor(f, created.links[0])).status, 403);
  assert.equal((await paymentFor(f, created.links[2])).status, 403);
  const primary = await jsonResponse(await paymentFor(f, created.links[1]));
  assert.deepEqual(primary.payment, {status: "awaiting_selection", can_pay: false});
  const secondary = await viewFor(f, created.links[0]);
  await jsonResponse(await saveFor(f, created.links[0], secondary, {role: "primary"}));
  assert.equal((await viewFor(f, created.links[0])).participant.role, "participant");
  assert.equal((await paymentFor(f, created.links[0])).status, 403, "a submitted body cannot promote its bearer to payer");
  assert.equal(f.paymentAuthority.requests.length, 0);
});

test("primary payment waits for submission and the exact reviewed model set without fabricating a quote", async () => {
  const f = await fixture();
  const created = await create(f);
  const initial = await viewFor(f, created.links[0]);
  assert.deepEqual((await jsonResponse(await paymentFor(f, created.links[0]))).payment, {status: "awaiting_selection", can_pay: false});
  await jsonResponse(await saveFor(f, created.links[0], initial, {model_ids: [], no_match: true, note: "ขอตัวเลือกเพิ่มเติม"}));
  assert.equal((await jsonResponse(await paymentFor(f, created.links[0]))).payment.status, "awaiting_selection");
  const noMatch = await viewFor(f, created.links[0]);
  await jsonResponse(await saveFor(f, created.links[0], noMatch, {operation_id: "fixture-choose-after-no-match"}));
  assert.deepEqual((await jsonResponse(await paymentFor(f, created.links[0]))).payment, {status: "awaiting_quote", can_pay: false});
  assert.equal(f.paymentAuthority.requests.length, 0);
  await jsonResponse(await attachPayment(f, [initial.models[1].id]));
  const mismatch = (await jsonResponse(await paymentFor(f, created.links[0]))).payment;
  assert.deepEqual(mismatch, {status: "selection_review_required", can_pay: false});
  const beforeMatch = await viewFor(f, created.links[0]);
  await jsonResponse(await saveFor(f, created.links[0], beforeMatch, {operation_id: "fixture-select-reviewed-model", model_ids: [initial.models[1].id]}));
  const ready = (await jsonResponse(await paymentFor(f, created.links[0]))).payment;
  assert.equal(ready.can_pay, true);
  assert.equal(ready.session_id, SESSION);
  assert.equal(ready.checkout_url, f.paymentAuthority.payment.checkout_url);
  assert.equal(ready.recovery_url, f.paymentAuthority.payment.recovery_url);
});

test("owner binds only a reviewed canonical quote, attachment is immutable, and link tokens or prices are not persisted", async () => {
  const f = await fixture();
  const created = await create(f);
  const view = await viewFor(f, created.links[0]);
  const ids = view.models.map(model => model.id);
  assert.equal((await attachPayment(f, ids, {reviewed: false})).status, 400);
  assert.equal((await attachPayment(f, [])).status, 400);
  assert.equal((await attachPayment(f, ["f".repeat(32)])).status, 400);
  f.paymentAuthority.status = 403;
  assert.equal((await attachPayment(f, ids)).status, 403);
  assert.equal((await f.inspect()).item.payment, null);
  f.paymentAuthority.status = 503;
  assert.equal((await attachPayment(f, ids)).status, 503);
  assert.equal((await f.inspect()).item.payment, null);
  f.paymentAuthority.status = 200;
  const attached = await jsonResponse(await attachPayment(f, ids, {total_thb: 1, checkout_url: "https://invalid.example"}));
  assert.equal(attached.item.payment.session_id, SESSION);
  assert.deepEqual(attached.item.payment.model_ids, [...ids].sort());
  const repeated = await jsonResponse(await attachPayment(f, [...ids].reverse()));
  assert.deepEqual(repeated.item.payment, attached.item.payment);
  assert.equal((await attachPayment(f, ids, {session_id: "sess_another_quote_002"})).status, 409);
  assert.equal((await attachPayment(f, ids.slice(0, 1))).status, 409);
  const stored = await storedFor(f, created.links[0].id);
  assert.deepEqual(Object.keys(stored.paymentLink).sort(), ["modelIds", "reviewedAt", "sessionId"]);
  assert.equal(JSON.stringify(stored).includes("fixturetoken"), false);
  assert.equal(JSON.stringify(stored).includes("invalid.example"), false);
  assert.ok(f.paymentAuthority.requests.every(request => request.canonical_client_id === CLIENT && request.session_id === SESSION));
});

test("only the primary receives live deposit, balance and recovery state; invalid authority responses fail closed", async () => {
  const f = await fixture();
  const created = await create(f);
  await readyQuote(f, created);
  const deposit = (await jsonResponse(await paymentFor(f, created.links[0]))).payment;
  assert.equal(deposit.total_thb, 10000);
  assert.equal(deposit.deposit_thb, 2000);
  assert.equal(deposit.balance_thb, 8000);
  assert.equal(deposit.status, "awaiting_deposit");
  assert.equal(deposit.stage, "deposit");
  assert.equal(deposit.can_pay, true);
  assert.equal((await paymentFor(f, created.links[1])).status, 403);
  assert.equal("payment" in await viewFor(f, created.links[1]), false);
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: true, status: "pending_review", can_pay: false, checkout_url: null};
  const proof = (await jsonResponse(await paymentFor(f, created.links[0]))).payment;
  assert.equal(proof.checkout_url, null);
  assert.equal(proof.can_pay, false);
  assert.ok(proof.recovery_url);
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: false, verified_paid_thb: 2000, remaining_thb: 8000, status: "awaiting_balance", stage: "balance", can_pay: true, checkout_url: ORIGIN + "/sigil/pay?t=fixturebalance"};
  const balance = (await jsonResponse(await paymentFor(f, created.links[0]))).payment;
  assert.equal(balance.stage, "balance");
  assert.equal(balance.remaining_thb, 8000);
  assert.equal(balance.verified_paid_thb, 2000);
  assert.equal(balance.checkout_url, f.paymentAuthority.payment.checkout_url);
  f.paymentAuthority.payment.currency = "USD";
  assert.equal((await paymentFor(f, created.links[0])).status, 503);
  f.paymentAuthority.payment.currency = "THB";
  f.paymentAuthority.payment.session_id = "sess_wrong_response";
  assert.equal((await paymentFor(f, created.links[0])).status, 503);
  f.paymentAuthority.payment.session_id = SESSION;
  f.paymentAuthority.status = 503;
  assert.equal((await paymentFor(f, created.links[0])).status, 503);
});

test("proof or verified payment locks the primary selection, keeps retries idempotent and leaves friends independent", async () => {
  for (const lock of ["proof", "paid", "unavailable"]) {
    const f = await fixture();
    const created = await create(f);
    const before = await viewFor(f, created.links[0]);
    await readyQuote(f, created);
    const originalPayload = {model_ids: before.models.map(model => model.id)};
    const primary = await viewFor(f, created.links[0]);
    if (lock === "proof") f.paymentAuthority.payment.proof_received = true;
    if (lock === "paid") f.paymentAuthority.payment.verified_paid_thb = 2000;
    if (lock === "unavailable") f.paymentAuthority.status = 503;
    const blocked = await jsonResponse(await saveFor(f, created.links[0], primary, {operation_id: "fixture-edit-after-payment", model_ids: [primary.models[0].id]}), lock === "unavailable" ? 503 : 409);
    if (lock !== "unavailable") assert.equal(blocked.error, "selection_payment_locked");
    assert.deepEqual((await viewFor(f, created.links[0])).participant.response.modelIds, originalPayload.model_ids);
    const duplicate = await jsonResponse(await saveFor(f, created.links[0], before, originalPayload));
    assert.equal(duplicate.duplicate, true, "retrying a confirmed receipt is not a new edit");
    const friend = await viewFor(f, created.links[1]);
    await jsonResponse(await saveFor(f, created.links[1], friend, {note: "เพื่อนยังให้ความเห็นได้"}));
    assert.equal((await f.inspect()).item.summary.submitted, 2);
  }
});

test("rotating the primary invitation recovers the existing payment instead of creating a new quote", async () => {
  const f = await fixture();
  const created = await create(f);
  await readyQuote(f, created);
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: true, status: "pending_review", can_pay: false, checkout_url: null};
  const rotated = await jsonResponse(await f.owner({action: "rotate_link", record_id: RECORD, participant_id: created.links[0].participantId}));
  const replacement = invitationDetails(rotated.invitations[0]);
  assert.equal((await paymentFor(f, created.links[0])).status, 410);
  const restored = (await jsonResponse(await paymentFor(f, replacement))).payment;
  assert.equal(restored.session_id, SESSION);
  assert.equal(restored.status, "pending_review");
  assert.equal(restored.can_pay, false);
  assert.equal(restored.recovery_url, ORIGIN + "/sigil/recovery?t=fixturetoken");
  assert.equal((await f.inspect()).item.payment.session_id, SESSION);
  assert.ok(f.paymentAuthority.requests.every(request => request.session_id === SESSION));
  f.requestPayload.status = "closed";
  assert.equal((await paymentFor(f, replacement)).status, 410);
});

test("client exposes payment only to the submitted primary, renders actual 20/80 amounts, and hides it during edits", async t => {
  const f = await fixture();
  const created = await create(f);
  const friend = await clientPage(t, f, created.invitations[1]);
  await until(() => !friend.q("workspace").hidden);
  const friendView = await viewFor(f, created.links[1]);
  choose(friend, friendView.models[0].id);
  friend.q("respondent-nickname").value = "เพื่อนทดสอบ";
  friend.q("respondent-nickname").dispatchEvent(new friend.window.Event("input", {bubbles: true}));
  friend.q("submit").click();
  await until(() => friend.q("status").dataset.kind === "success");
  assert.equal(friend.calls.filter(call => call.path.endsWith("/payment")).length, 0);
  assert.equal(friend.q("payment-next-step").hidden, true);

  await readyQuote(f, created);
  const primary = await clientPage(t, f, created.invitations[0]);
  await until(() => !primary.q("payment-continue").hidden && !primary.q("payment-continue").disabled);
  assert.match(primary.q("payment-total").textContent, /10,000/);
  assert.match(primary.q("payment-deposit").textContent, /2,000/);
  assert.match(primary.q("payment-balance").textContent, /8,000/);
  assert.match(primary.q("payment-next-step").textContent, /20%/);
  assert.match(primary.q("payment-next-step").textContent, /80%/);
  assert.equal(primary.q("payment-recovery").getAttribute("href"), ORIGIN + "/sigil/recovery?t=fixturetoken");
  assert.equal(primary.q("edit").disabled, false);
  primary.q("edit").click();
  assert.equal(primary.q("payment-next-step").hidden, true);
  typeNote(primary, "อยู่ระหว่างแก้ไข ยังไม่เปิดชำระ");
  assert.equal(primary.q("payment-next-step").hidden, true);

  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: true, status: "pending_review", can_pay: false, checkout_url: null};
  const resumed = await clientPage(t, f, created.invitations[0]);
  await until(() => !resumed.q("payment-recovery").hidden);
  assert.equal(resumed.q("edit").disabled, true);
  assert.ok(resumed.q("payment-continue").hidden || resumed.q("payment-continue").disabled);
  assert.equal(resumed.q("payment-recovery").getAttribute("href"), ORIGIN + "/sigil/recovery?t=fixturetoken");
});

test("client respects live balance authority and refreshes proof status before attempting checkout navigation", async t => {
  const f = await fixture();
  const created = await create(f);
  await readyQuote(f, created);
  f.paymentAuthority.payment = {
    ...f.paymentAuthority.payment,
    verified_paid_thb: 2000, remaining_thb: 8000, proof_received: true,
    stage: "balance", status: "awaiting_balance", can_pay: true,
    checkout_url: ORIGIN + "/sigil/pay?t=fixturebalance",
  };
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("payment-continue").hidden && !ui.q("payment-continue").disabled);
  assert.equal(ui.q("edit").disabled, true);
  assert.match(ui.q("payment-remaining").textContent, /8,000/);
  const currentAddress = ui.window.location.href;
  const priorChecks = ui.calls.filter(call => call.path.endsWith("/payment")).length;
  // A proof arrives after rendering, before the user's checkout click.
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, status: "pending_review", can_pay: false, checkout_url: null};
  ui.q("payment-continue").click();
  await until(() => ui.calls.filter(call => call.path.endsWith("/payment")).length > priorChecks && (ui.q("payment-continue").hidden || ui.q("payment-continue").disabled));
  await until(() => !ui.q("payment-recovery").hidden);
  assert.equal(ui.window.location.href, currentAddress);
  assert.equal(ui.errors.length, 0, "no checkout navigation is attempted for a newly locked payment");
});

test("client preserves unsaved edits on payment lock and recovers the confirmed answer instead of overwriting it", async t => {
  const f = await fixture();
  const created = await create(f);
  const confirmed = await readyQuote(f, created);
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("payment-continue").hidden && !ui.q("payment-continue").disabled);
  ui.q("edit").click();
  choose(ui, confirmed.models[0].id);
  typeNote(ui, "ตัวเลือกที่ยังไม่บันทึกหลังได้รับหลักฐาน");
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: true, status: "pending_review", can_pay: false, checkout_url: null};
  ui.q("submit").click();
  await until(() => !ui.q("selection-locked").hidden);
  assert.equal(ui.q("note").value, "ตัวเลือกที่ยังไม่บันทึกหลังได้รับหลักฐาน");
  assert.equal(ui.q("conflict").hidden, true, "payment locks must not offer the stale-tab overwrite action");
  await until(() => !ui.q("locked-recovery").hidden);
  assert.equal(ui.q("locked-recovery").getAttribute("href"), ORIGIN + "/sigil/recovery?t=fixturetoken");
  assert.deepEqual((await viewFor(f, created.links[0])).participant.response.modelIds, confirmed.participant.response.modelIds);
  ui.q("reload-locked-answer").click();
  await until(() => ui.q("note").value === confirmed.participant.response.note && ui.q("edit").disabled);
  assert.deepEqual([...ui.q("ranked").querySelectorAll(".rank-name")].map(element => element.textContent), confirmed.participant.response.modelIds.map(id => confirmed.models.find(model => model.id === id).name));
});

test("only explicit Final of the primary's current submitted answer can release a queue; votes, drafts and payment never do", async () => {
  const f = await fixture();
  const created = await create(f), [primary, friend] = created.links;
  let primaryView = await viewFor(f, primary);
  assert.equal((await jsonResponse(await finalizeFor(f, primary, primaryView), 409)).error, "submitted_selection_required");
  assert.equal((await jsonResponse(await finalizeFor(f, primary, primaryView, {confirmed: false}), 400)).error, "final_confirmation_required");
  await jsonResponse(await saveFor(f, primary, primaryView, {status: "draft"}));
  primaryView = await viewFor(f, primary);
  assert.equal((await finalizeFor(f, primary, primaryView)).status, 409);
  const friendView = await viewFor(f, friend);
  await jsonResponse(await saveFor(f, friend, friendView));
  assert.equal((await jsonResponse(await finalizeFor(f, friend, await viewFor(f, friend)), 403)).error, "primary_participant_required");
  await jsonResponse(await saveFor(f, primary, primaryView, {operation_id: "fixture-submit-after-draft"}));
  primaryView = await viewFor(f, primary);
  await jsonResponse(await f.owner({action: "attach_payment", record_id: RECORD, session_id: SESSION, reviewed: true, payable_model_ids: primaryView.participant.response.modelIds}));
  f.paymentAuthority.payment = {...f.paymentAuthority.payment, proof_received: true, status: "pending_review"};
  await jsonResponse(await f.participant(primary.id, primary.token, "payment"));
  assert.equal(f.finalizationAuthority.requests.length, 0);
  assert.equal((await storedFor(f, primary.id)).finalization, null);
  assert.equal((await jsonResponse(await finalizeFor(f, primary, primaryView, {revision: 0}), 409)).error, "revision_conflict");
  assert.equal((await finalizeFor(f, primary, primaryView, {model_ids: [primaryView.models[1].id]})).status, 400);
  assert.equal(f.finalizationAuthority.requests.length, 0);
  const final = await jsonResponse(await finalizeFor(f, primary, primaryView));
  assert.match(final.finalization.id, /^[a-f0-9]{32}$/);
  assert.equal(final.finalization.deliveryStatus, "delivered");
  assert.equal(f.finalizationAuthority.requests.length, 1);
});

test("Final atomically stores the exact selected and released source snapshot before delivery and locks later edits", async () => {
  const f = await fixture();
  const {links} = await create(f), primary = links[0];
  const initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial, {model_ids: [initial.models[1].id]}));
  const submitted = await viewFor(f, primary);
  f.finalizationAuthority.onDelivery = async payload => {
    const stored = await storedFor(f, primary.id);
    assert.deepEqual(stored.finalization.snapshot, payload);
    assert.equal(stored.finalization.delivery.status, "delivering");
    assert.equal(stored.finalization.participantRevision, submitted.participant.revision);
  };
  const result = await jsonResponse(await finalizeFor(f, primary, submitted));
  const snapshot = f.finalizationAuthority.requests[0];
  assert.deepEqual(snapshot.selected, [{job_id: f.job.id, application_ref: "APP-SECOND"}]);
  assert.deepEqual(snapshot.released, [{job_id: f.job.id, application_ref: "APP-FIRST"}]);
  assert.deepEqual(snapshot.source_candidates, f.rows.map(row => ({job_id: f.job.id, application_ref: row.application_ref, photos: [{slot: 1, sha256: row.uploads[0].sha256}]})));
  assert.doesNotMatch(JSON.stringify(snapshot), /do-not-expose|tokenHash|note|consent-fixture/);
  const nextSave = await jsonResponse(await saveFor(f, primary, submitted, {operation_id: "fixture-edit-after-final", model_ids: [initial.models[0].id]}), 409);
  assert.equal(nextSave.error, "selection_finalized");
  const friendView = await viewFor(f, links[1]);
  assert.equal(friendView.finalization.id, result.finalization.id);
  assert.equal("modelIds" in friendView.finalization, false, "friends must not receive the primary's private answer");
  assert.equal((await jsonResponse(await saveFor(f, links[1], friendView), 409)).error, "selection_finalized");
  const duplicate = await jsonResponse(await finalizeFor(f, primary, submitted));
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.finalization.id, result.finalization.id);
  assert.equal(f.finalizationAuthority.requests.length, 1);
  assert.equal((await finalizeFor(f, primary, submitted, {operation_id: "fixture-different-final-operation"})).status, 409);
  assert.equal((await jsonResponse(await finalizeFor(f, primary, submitted, {revision: 0}), 409)).error, "idempotency_conflict");
  assert.equal((await jsonResponse(await f.owner({action: "attach_payment", record_id: RECORD, session_id: SESSION, reviewed: true, payable_model_ids: [initial.models[0].id]}), 409)).error, "selection_finalized");
  assert.deepEqual((await storedFor(f, primary.id)).finalization.snapshot, snapshot);
});

test("a submitted no-match Final releases every reviewed candidate while selecting all releases nobody", async () => {
  for (const noMatch of [true, false]) {
    const f = await fixture();
    const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
    await jsonResponse(await saveFor(f, primary, initial, {model_ids: noMatch ? [] : initial.models.map(model => model.id), no_match: noMatch, note: "ยังไม่ตรงโจทย์ครั้งนี้"}));
    await jsonResponse(await finalizeFor(f, primary, await viewFor(f, primary)));
    const snapshot = f.finalizationAuthority.requests[0];
    assert.equal(snapshot.selected.length, noMatch ? 0 : 2);
    assert.equal(snapshot.released.length, noMatch ? 2 : 0);
    assert.equal(snapshot.source_candidates.length, 2);
  }
});

test("concurrent Final and selection edits honor the winning CAS, and identical Final retries commit and deliver once", async () => {
  for (const firstWriter of ["final", "edit"]) {
    const f = await fixture();
    const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
    await jsonResponse(await saveFor(f, primary, initial));
    const submitted = await viewFor(f, primary), key = PREFIX + primary.id + ".json";
    f.bucket.synchronizeNextReads(key);
    f.bucket.prioritizeNextWrite(key, value => firstWriter === "final" ? !!value.finalization : value.participants[0].revision > submitted.participant.revision);
    const [final, edit] = await Promise.all([
      finalizeFor(f, primary, submitted),
      saveFor(f, primary, submitted, {operation_id: "fixture-racing-edit-final", model_ids: [initial.models[1].id]}),
    ]);
    assert.equal(final.status, firstWriter === "final" ? 200 : 409);
    assert.equal(edit.status, firstWriter === "edit" ? 200 : 409);
    assert.ok(f.bucket.conflicts > 0);
    const stored = await storedFor(f, primary.id);
    assert.equal(!!stored.finalization, firstWriter === "final");
    assert.equal(f.finalizationAuthority.requests.length, firstWriter === "final" ? 1 : 0);
    if (stored.finalization) assert.deepEqual(stored.finalization.modelIds, [initial.models[0].id]);
  }
  const f = await fixture();
  const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  const submitted = await viewFor(f, primary);
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const results = await Promise.all([finalizeFor(f, primary, submitted), finalizeFor(f, primary, submitted)]);
  const bodies = await Promise.all(results.map(response => jsonResponse(response)));
  assert.equal(bodies[0].finalization.id, bodies[1].finalization.id);
  assert.equal(bodies.filter(body => body.duplicate).length, 1);
  assert.equal(f.finalizationAuthority.requests.length, 1);
});

test("link revocation that wins a race prevents Final; a committed Final survives later revocation", async () => {
  for (const firstWriter of ["owner", "final"]) {
    const f = await fixture();
    const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
    await jsonResponse(await saveFor(f, primary, initial));
    const submitted = await viewFor(f, primary), key = PREFIX + primary.id + ".json";
    f.bucket.synchronizeNextReads(key);
    f.bucket.prioritizeNextWrite(key, value => firstWriter === "owner" ? value.state === "revoked" : !!value.finalization);
    const [final, revoke] = await Promise.all([finalizeFor(f, primary, submitted), f.owner({action: "revoke", record_id: RECORD})]);
    await jsonResponse(revoke);
    assert.equal(final.status, firstWriter === "final" ? 200 : 410);
    assert.equal(f.finalizationAuthority.requests.length, firstWriter === "final" ? 1 : 0);
    const stored = await storedFor(f, primary.id);
    assert.equal(stored.state, "revoked");
    assert.equal(!!stored.finalization, firstWriter === "final");
  }
});

test("new Final fails closed when source consent, selected media or request authority changes", async () => {
  for (const change of ["consent", "media", "request"]) {
    const f = await fixture();
    const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
    await jsonResponse(await saveFor(f, primary, initial));
    const submitted = await viewFor(f, primary);
    if (change === "consent") { f.rows[1].applicant.share_profile_consent = false; await f.saveRow(f.rows[1]); }
    if (change === "media") { f.rows[1].uploads[0].sha256 = "f".repeat(64); await f.saveRow(f.rows[1]); }
    if (change === "request") f.requestPayload.status = "closed";
    const rejected = await jsonResponse(await finalizeFor(f, primary, submitted), change === "request" ? 410 : 409);
    assert.equal(rejected.error, change === "request" ? "link_closed" : "source_review_required");
    assert.equal((await storedFor(f, primary.id)).finalization, null);
    assert.equal(f.finalizationAuthority.requests.length, 0);
  }
});

test("delivery failures and pending acceptance never roll back Final and retry the same immutable receipt", async () => {
  const f = await fixture();
  const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  const submitted = await viewFor(f, primary);
  f.finalizationAuthority.status = 503;
  const first = await jsonResponse(await finalizeFor(f, primary, submitted));
  assert.equal(first.finalization.deliveryStatus, "error");
  const snapshot = (await storedFor(f, primary.id)).finalization.snapshot;
  f.finalizationAuthority.status = 202; f.finalizationAuthority.complete = false;
  const pending = await jsonResponse(await finalizeFor(f, primary, submitted));
  assert.equal(pending.finalization.id, first.finalization.id);
  assert.equal(pending.finalization.deliveryStatus, "pending");
  assert.equal(pending.duplicate, true);
  const stored = await storedFor(f, primary.id);
  stored.state = "revoked"; stored.expiresAt = new Date(Date.now() - 1000).toISOString();
  stored.finalization.delivery.nextAttemptAt = new Date(Date.now() - 1000).toISOString();
  await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(stored));
  f.finalizationAuthority.status = 200; f.finalizationAuthority.complete = true;
  await worker.scheduled({}, f.env);
  const completed = await storedFor(f, primary.id);
  assert.equal(completed.finalization.delivery.status, "delivered");
  assert.equal(completed.finalization.delivery.attempts, 3);
  assert.deepEqual(completed.finalization.snapshot, snapshot);
  assert.deepEqual(f.finalizationAuthority.requests, [snapshot, snapshot, snapshot]);
  await worker.scheduled({}, f.env);
  assert.equal(f.finalizationAuthority.requests.length, 3);
});

test("service proof survives expiry and revocation but rejects public callers, forged IDs and origin headers", async () => {
  const f = await fixture();
  const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  const submitted = await viewFor(f, primary);
  const final = await jsonResponse(await finalizeFor(f, primary, submitted));
  const id = final.finalization.id;
  assert.equal((await finalProof(f, primary.id, id, {origin: ORIGIN})).status, 403);
  assert.equal((await finalProof(f, primary.id, id, {headers: {"x-mmd-service-caller": "member-pages-worker"}})).status, 403);
  assert.equal((await finalProof(f, primary.id, id, {headers: {origin: ORIGIN}})).status, 403);
  assert.equal((await finalProof(f, primary.id, "0".repeat(32))).status, 404);
  const stored = await storedFor(f, primary.id);
  stored.state = "revoked"; stored.expiresAt = new Date(Date.now() - 1000).toISOString();
  await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(stored));
  const proof = await jsonResponse(await finalProof(f, primary.id, id));
  assert.deepEqual(proof.finalization, stored.finalization.snapshot);
  assert.equal((await finalizeFor(f, primary, submitted)).status, 410);
  assert.doesNotMatch(JSON.stringify(proof), /tokenHash|participantId|clientId|do-not-expose/);
});

test("scheduled recovery advances across records and recovers an interrupted delivery lease", async () => {
  const f = await fixture();
  const {links} = await create(f), primary = links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  f.finalizationAuthority.status = 503;
  await jsonResponse(await finalizeFor(f, primary, await viewFor(f, primary)));
  const final = await storedFor(f, primary.id);
  f.bucket.rows.delete(PREFIX + primary.id + ".json");
  for (let index = 0; index < 100; index++) {
    const id = index.toString(16).padStart(32, "0");
    await f.bucket.put(PREFIX + id + ".json", JSON.stringify({...final, id, finalization: null}));
  }
  final.id = "f".repeat(32); final.finalization.snapshot.presentation_id = final.id;
  final.finalization.delivery = {...final.finalization.delivery, status: "delivering", leaseId: "a".repeat(32), leaseUntil: new Date(Date.now() - 1000).toISOString(), nextAttemptAt: null};
  await f.bucket.put(PREFIX + final.id + ".json", JSON.stringify(final));
  f.finalizationAuthority.status = 200;
  await worker.scheduled({}, f.env);
  assert.equal(f.finalizationAuthority.requests.length, 1, "the first page contains only non-final records");
  await worker.scheduled({}, f.env);
  assert.equal(f.finalizationAuthority.requests.length, 2);
  assert.equal((await storedFor(f, final.id)).finalization.delivery.status, "delivered");
});

test("client separates saving, opening Final confirmation, cancelling and committing the immutable choice", async t => {
  const f = await fixture();
  const created = await create(f), primary = created.links[0];
  const ui = await clientPage(t, f, created.invitations[0]);
  await until(() => !ui.q("workspace").hidden);
  assert.equal(ui.q("final-actions").hidden, true);
  const view = await viewFor(f, primary);
  choose(ui, view.models[0].id); ui.q("submit").click();
  await until(() => !ui.q("final-actions").hidden && !ui.q("finalize-open").disabled);
  assert.equal(f.finalizationAuthority.requests.length, 0);
  ui.q("finalize-open").click();
  assert.equal(ui.q("final-confirm").open, true);
  assert.match(ui.q("final-confirm-choices").textContent, /Model 0/);
  assert.equal(ui.calls.filter(call => call.path.endsWith("/finalize")).length, 0);
  ui.q("final-cancel").click();
  assert.equal(ui.q("final-confirm").open, false);
  assert.equal(f.finalizationAuthority.requests.length, 0);
  ui.q("finalize-open").click(); ui.q("final-confirm-submit").click();
  await until(() => ui.q("finalize-open").hidden && /ยืนยันตัวเลือกสุดท้ายแล้ว/.test(ui.q("final-state").textContent));
  assert.equal(ui.q("final-confirm").open, false);
  assert.equal(ui.q("save-actions").hidden, true);
  assert.equal(ui.q("edit").hidden, true);
  assert.equal(ui.q("note").disabled, true);
  assert.equal(f.finalizationAuthority.requests.length, 1);
  const friend = await clientPage(t, f, created.invitations[1]);
  await until(() => !friend.q("workspace").hidden);
  assert.equal(friend.q("finalize-open").hidden, true);
  assert.match(friend.q("final-state").textContent, /ผู้เลือกหลักยืนยันตัวเลือกสุดท้ายแล้ว/);
  assert.deepEqual(ui.errors, []); assert.deepEqual(friend.errors, []);
});

test("client retries a lost Final response with the same operation and does not duplicate release delivery", async t => {
  const f = await fixture();
  const created = await create(f), primary = created.links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  let lost = false;
  const ui = await clientPage(t, f, created.invitations[0], {fetch: async ({call, invoke}) => {
    const response = await invoke();
    if (call.path.endsWith("/finalize") && !lost) { lost = true; throw Error("fixture-lost-response"); }
    return response;
  }});
  await until(() => !ui.q("final-actions").hidden && !ui.q("finalize-open").disabled);
  ui.q("finalize-open").click(); ui.q("final-confirm-submit").click();
  await until(() => /ยังยืนยันผลไม่ได้/.test(ui.q("status").textContent));
  assert.equal(ui.q("finalize-open").hidden, false);
  ui.q("finalize-open").click(); ui.q("final-confirm-submit").click();
  await until(() => ui.q("finalize-open").hidden);
  const operations = ui.calls.filter(call => call.path.endsWith("/finalize")).map(call => call.payload.operation_id);
  assert.equal(operations.length, 2);
  assert.equal(operations[0], operations[1]);
  assert.equal(f.finalizationAuthority.requests.length, 1);
  assert.deepEqual(ui.errors, []);
});

test("a stale editing tab recovers the committed Final even when its first refresh fails", async t => {
  const f = await fixture();
  const created = await create(f), primary = created.links[0], initial = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, initial));
  const submitted = await viewFor(f, primary);
  let failNextView = false;
  const ui = await clientPage(t, f, created.invitations[0], {fetch: ({call, invoke}) => {
    if (call.path.endsWith("/view") && failNextView) {
      failNextView = false;
      return Response.json({ok: false, error: "fixture_refresh_unavailable"}, {status: 503});
    }
    return invoke();
  }});
  await until(() => !ui.q("edit").hidden && !ui.q("edit").disabled);
  ui.q("edit").click(); choose(ui, initial.models[0].id); choose(ui, initial.models[1].id);
  typeNote(ui, "การแก้ไขจากอีกแท็บยังไม่ได้บันทึก");
  await jsonResponse(await finalizeFor(f, primary, submitted));
  failNextView = true; ui.q("submit").click();
  await until(() => /การแก้ไขนี้ยังไม่ได้บันทึก/.test(ui.q("status").textContent));
  assert.equal(ui.q("conflict").hidden, false);
  assert.equal(ui.q("submit").disabled, true);
  ui.q("compare").click();
  await until(() => !ui.q("comparison").hidden);
  ui.q("use-latest").click();
  await until(() => ui.q("finalize-open").hidden && !ui.q("final-actions").hidden);
  assert.deepEqual([...ui.q("ranked").querySelectorAll(".rank-name")].map(element => element.textContent), ["Model 0"]);
  assert.equal(ui.q("save-actions").hidden, true);
  assert.equal(f.finalizationAuthority.requests.length, 1);
  assert.deepEqual(ui.errors, []);
});

test("selection deadlines enforce distinct friend and customer cutoffs exactly while preserving read access and committed retries", async () => {
  const realNow = Date.now, base = realNow(); let clock = base;
  Date.now = () => clock;
  try {
    const f = await fixture(), friendAt = base + 60000, returnAt = base + 120000;
    const {links} = await create(f, {deadlines: {friend_selection_at: new Date(friendAt).toISOString(), customer_return_at: new Date(returnAt).toISOString()}});
    const primary = await viewFor(f, links[0]), friend = await viewFor(f, links[1]);
    clock = friendAt - 1;
    const savedFriend = await jsonResponse(await saveFor(f, links[1], friend));
    clock = friendAt;
    assert.equal((await jsonResponse(await saveFor(f, links[1], savedFriend, {operation_id: "fixture-friend-at-cutoff"}), 409)).error, "friend_selection_closed");
    assert.equal((await jsonResponse(await selectionAction(f, links[1], savedFriend, "stars"), 409)).error, "friend_selection_closed");
    assert.equal((await jsonResponse(await saveFor(f, links[1], friend))).duplicate, true);
    const savedPrimary = await jsonResponse(await saveFor(f, links[0], primary));
    clock = returnAt;
    assert.equal((await jsonResponse(await finalizeFor(f, links[0], savedPrimary), 409)).error, "customer_return_closed");
    assert.equal((await jsonResponse(await selectionAction(f, links[0], savedPrimary, "tbc"), 409)).error, "customer_return_closed");
    assert.equal((await viewFor(f, links[1])).participant.status, "submitted");
    assert.equal((await viewFor(f, links[0])).finalization, null);
    assert.equal(f.finalizationAuthority.requests.length, 0);
    clock = returnAt - 1;
    const finalized = await jsonResponse(await finalizeFor(f, links[0], savedPrimary));
    clock = returnAt;
    const retry = await jsonResponse(await finalizeFor(f, links[0], savedPrimary));
    assert.equal(retry.finalization.id, finalized.finalization.id);
    assert.equal(retry.duplicate, true); assert.equal(f.finalizationAuthority.requests.length, 1);
  } finally { Date.now = realNow; }
});

test("selection settings reject invented dates or unordered deadlines and show only actual source or explicit owner schedules", async () => {
  const f = await fixture(), base = Date.now();
  const iso = offset => new Date(base + offset).toISOString();
  for (const deadlines of [
    {friend_selection_at: iso(120000), customer_return_at: iso(60000)},
    {friend_selection_at: iso(60000), customer_return_at: iso(60000)},
    {friend_selection_at: iso(-1), customer_return_at: iso(60000)},
    {friend_selection_at: iso(60000), customer_return_at: iso(4 * 86400000)},
    {friend_selection_at: "2030-12-15T18:00", customer_return_at: iso(120000)},
  ]) assert.equal((await f.generate({deadlines})).status, 400);
  for (const job_schedule of [{date: "2030-02-30", time: "18:00"}, {date: "2030-12-15", time: "24:00"}, {date: "2030-12-15", time: "18:00", end_time: 0}]) {
    assert.equal((await f.generate({job_schedule})).status, 400);
  }
  const unknown = await create(f);
  assert.equal(unknown.item.jobSchedule, null);
  assert.equal((await viewFor(f, unknown.links[0])).jobSchedule, null);
  const legacy = await storedFor(f, unknown.links[0].id);
  for (const field of ["selectionVersion", "revisionRequests", "ownerReceipts", "jobSchedule", "deadlines"]) delete legacy[field];
  await f.bucket.put(PREFIX + legacy.id + ".json", JSON.stringify(legacy));
  const legacyView = await viewFor(f, unknown.links[0]);
  assert.equal(legacyView.selectionVersion, 1);
  assert.deepEqual(legacyView.deadlines, {friendSelectionAt: legacy.expiresAt, customerReturnAt: legacy.expiresAt});

  const known = await fixture(); known.job.public.date = "2030-12-15"; known.job.public.time = "18:00";
  await known.source.put("public-job-board/v2/jobs/" + known.job.id + ".json", JSON.stringify(known.job));
  const sourced = await create(known);
  assert.deepEqual(sourced.item.jobSchedule, {date: "2030-12-15", time: "18:00", endTime: "", timeZone: "Asia/Bangkok", source: "job"});
  const configured = await jsonResponse(await ownerUpdate(known, sourced.item, "configure", {job_schedule: {date: "2031-01-03", time: "20:00", end_time: "02:00"}}));
  assert.equal(configured.item.selectionVersion, 2);
  assert.deepEqual(configured.item.jobSchedule, {date: "2031-01-03", time: "20:00", endTime: "02:00", timeZone: "Asia/Bangkok", source: "owner"});
  assert.equal(configured.item.revisionRounds.used, 0);
});

test("slow payment or source authority cannot let a selection mutation cross its customer deadline", async () => {
  const realNow = Date.now; let clock = realNow(); Date.now = () => clock;
  try {
    for (const action of ["save", "tbc", "revision-request", "finalize"]) {
      clock = realNow(); const base = clock, cutoff = base + 120000, f = await fixture();
      const created = await create(f, {deadlines: {friend_selection_at: new Date(base + 60000).toISOString(), customer_return_at: new Date(cutoff).toISOString()}});
      const link = created.links[0], initial = await viewFor(f, link);
      await jsonResponse(await saveFor(f, link, initial));
      const submitted = await viewFor(f, link);
      await jsonResponse(await f.owner({action: "attach_payment", record_id: RECORD, session_id: SESSION, reviewed: true, payable_model_ids: submitted.participant.response.modelIds}));
      const binding = action === "finalize" ? "PUBLIC_JOB_BOARD_SOURCE" : "ADMIN", original = f.env[binding].fetch;
      f.env[binding].fetch = async request => {
        const response = await original(request);
        if (new URL(request.url).pathname.endsWith(action === "finalize" ? "/curated-source-check" : "/curated-payment-check")) clock = cutoff;
        return response;
      };
      clock = cutoff - 1;
      const response = action === "save" ? await saveFor(f, link, submitted, {operation_id: "fixture-slow-authority-save"})
        : action === "finalize" ? await finalizeFor(f, link, submitted) : await selectionAction(f, link, submitted, action);
      assert.equal((await jsonResponse(response, 409)).error, "customer_return_closed", action);
      const stored = await storedFor(f, link.id);
      assert.equal(stored.participants[0].revision, submitted.participant.revision);
      assert.equal(stored.revisionRequests.length, 0); assert.equal(stored.participants[0].queueRequest, null);
      assert.equal(stored.finalization, null); assert.equal(f.finalizationAuthority.requests.length, 0);
    }
  } finally { Date.now = realNow; }
});

test("interest stars are private binary preferences and TBC is a primary-only expiring request with no booking or release effects", async () => {
  const realNow = Date.now, base = realNow(); let clock = base; Date.now = () => clock;
  try {
    const f = await fixture(), cutoff = base + 7200000;
    const created = await create(f, {deadlines: {friend_selection_at: new Date(base + 3600000).toISOString(), customer_return_at: new Date(cutoff).toISOString()}});
    f.env.MODEL_AUTH = {fetch() { assert.fail("TBC must not mutate MY MODEL or a global calendar"); }};
    const originalRows = await Promise.all(f.rows.map(row => f.source.get("public-job-board/v2/applications/" + f.job.id + "/" + row.application_ref + ".json").then(obj => obj.json())));
    const friendView = await viewFor(f, created.links[1]);
    const starred = await jsonResponse(await selectionAction(f, created.links[1], friendView, "stars", {model_ids: friendView.models.map(model => model.id)}));
    assert.deepEqual(new Set(starred.participant.starredModelIds), new Set(friendView.models.map(model => model.id)));
    assert.equal(starred.participant.response, null); assert.equal(starred.revisionRounds.used, 0);
    assert.equal((await jsonResponse(await selectionAction(f, created.links[1], friendView, "stars", {model_ids: friendView.models.map(model => model.id)}))).duplicate, true);
    assert.equal((await jsonResponse(await selectionAction(f, created.links[1], starred, "tbc"), 403)).error, "primary_participant_required");
    const primary = await viewFor(f, created.links[0]);
    assert.deepEqual(primary.participant.starredModelIds, []);
    const tbc = await jsonResponse(await selectionAction(f, created.links[0], primary, "tbc"));
    assert.deepEqual(tbc.participant.queueRequest, {state: "TBC", modelIds: [primary.models[0].id], requestedAt: tbc.participant.queueRequest.requestedAt,
      expiresAt: new Date(cutoff).toISOString(), selectionVersion: 1, confirmed: false, calendarChanged: false});
    assert.equal(tbc.participant.response, null); assert.equal(tbc.revisionRounds.used, 0);
    assert.equal((await viewFor(f, created.links[1])).participant.queueRequest, null);
    const owner = await f.inspect();
    assert.equal(owner.item.participants[0].queueRequest.state, "TBC");
    assert.ok(owner.item.summary.ranking.every(row => row.interest_stars === 1));
    assert.equal((await selectionAction(f, created.links[0], tbc, "tbc", {operation_id: "fixture-spoofed-booking", confirmed: true})).status, 400);
    assert.equal(f.finalizationAuthority.requests.length, 0);
    assert.deepEqual(await Promise.all(f.rows.map(row => f.source.get("public-job-board/v2/applications/" + f.job.id + "/" + row.application_ref + ".json").then(obj => obj.json()))), originalRows);
    clock = cutoff;
    assert.equal((await viewFor(f, created.links[0])).participant.queueRequest, null);
    assert.equal((await storedFor(f, created.links[0].id)).participants[0].queueRequest.state, "TBC", "private history survives expiry without a live hold");
    assert.equal(f.finalizationAuthority.requests.length, 0);
  } finally { Date.now = realNow; }
});

test("only primary revision requests consume the two-round quota and concurrent retries consume one round", async () => {
  const f = await fixture(), created = await create(f), primary = created.links[0];
  const friend = await viewFor(f, created.links[1]);
  assert.equal((await selectionAction(f, created.links[1], friend, "revision-request")).status, 403);
  let view = await viewFor(f, primary);
  view = await jsonResponse(await saveFor(f, primary, view, {status: "draft"}));
  view = await jsonResponse(await selectionAction(f, primary, view, "stars"));
  assert.equal(view.revisionRounds.used, 0);
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const requests = await Promise.all([selectionAction(f, primary, view, "revision-request"), selectionAction(f, primary, view, "revision-request")]);
  const first = await Promise.all(requests.map(response => jsonResponse(response)));
  assert.equal(first.filter(result => result.duplicate).length, 1);
  assert.ok(first.every(result => result.revisionRounds.used === 1));
  assert.equal(first[0].revisionRounds.pending.id, first[1].revisionRounds.pending.id);
  assert.equal((await viewFor(f, created.links[1])).revisionRounds.pending.note, "");
  assert.equal((await jsonResponse(await selectionAction(f, primary, first[0], "revision-request", {operation_id: "fixture-second-request-while-pending"}), 409)).error, "revision_pending");
  let item = (await f.inspect()).item;
  const fulfilled = await jsonResponse(await ownerUpdate(f, item, "fulfill_revision"));
  assert.equal(fulfilled.item.revisionRounds.used, 1); assert.equal(fulfilled.item.revisionRounds.pending, null);
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "fulfill_revision"))).duplicate, true);
  view = await viewFor(f, primary);
  const second = await jsonResponse(await selectionAction(f, primary, view, "revision-request", {operation_id: "fixture-second-revision-request"}));
  assert.equal(second.revisionRounds.used, 2);
  item = (await f.inspect()).item;
  await jsonResponse(await ownerUpdate(f, item, "fulfill_revision", {operation_id: "fixture-owner-second-fulfillment"}));
  view = await viewFor(f, primary);
  assert.equal((await jsonResponse(await selectionAction(f, primary, view, "revision-request", {operation_id: "fixture-third-revision-request"}), 409)).error, "revision_limit_reached");
  const stars = await jsonResponse(await selectionAction(f, primary, view, "stars", {operation_id: "fixture-stars-after-two-rounds", model_ids: []}));
  assert.equal(stars.revisionRounds.used, 2); assert.equal(stars.participant.starredModelIds.length, 0);
  assert.equal(f.finalizationAuthority.requests.length, 0);
});

test("owner additions require a pending request and bounded reviewed sources, then force re-review before immutable Final", async () => {
  const f = await fixture(), created = await create(f), primary = created.links[0];
  assert.equal((await jsonResponse(await ownerUpdate(f, created.item, "fulfill_revision"), 409)).error, "revision_request_conflict");
  const submitted = await jsonResponse(await saveFor(f, primary, await viewFor(f, primary)));
  await jsonResponse(await selectionAction(f, primary, submitted, "revision-request"));
  const pendingView = await viewFor(f, primary), item = (await f.inspect()).item;
  assert.equal((await jsonResponse(await finalizeFor(f, primary, pendingView), 409)).error, "revision_pending");
  const extra = await addCandidate(f, "valid");
  for (const [candidates, expected] of [[[{...extra, reviewed: false}], 400], [[{...extra, guest_share: false}], 403], [[f.specs[0]], 400], [Array(11).fill(extra), 400]]) {
    assert.equal((await ownerUpdate(f, item, "fulfill_revision", {candidates})).status, expected);
  }
  const manyPhotos = [];
  for (let index = 0; index < 5; index++) manyPhotos.push(await addCandidate(f, "photo-limit-" + index, 4));
  assert.equal((await ownerUpdate(f, item, "fulfill_revision", {candidates: manyPhotos})).status, 400);
  assert.equal((await storedFor(f, primary.id)).models.length, 2);
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const additions = await Promise.all([ownerUpdate(f, item, "fulfill_revision", {candidates: [extra]}), ownerUpdate(f, item, "fulfill_revision", {candidates: [extra]})]);
  const results = await Promise.all(additions.map(response => jsonResponse(response)));
  assert.equal(results.filter(result => result.duplicate).length, 1);
  assert.ok(results.every(result => result.item.models.length === 3 && result.item.selectionVersion === 2));
  const changed = await viewFor(f, primary);
  assert.equal(changed.participant.needsReview, true);
  assert.equal(changed.participant.response.selectionVersion, 1);
  assert.equal((await jsonResponse(await finalizeFor(f, primary, pendingView), 409)).error, "selection_version_conflict");
  assert.equal((await jsonResponse(await finalizeFor(f, primary, changed), 409)).error, "selection_review_required");
  assert.doesNotMatch(JSON.stringify(changed), /APP-ADDED|application_ref|guestConsent|sourceHash|do-not-expose/);
  const reviewed = await jsonResponse(await saveFor(f, primary, changed, {operation_id: "fixture-reviewed-added-model", model_ids: [changed.models[2].id]}));
  assert.equal(reviewed.participant.needsReview, false);
  const final = await jsonResponse(await finalizeFor(f, primary, reviewed));
  const snapshot = f.finalizationAuthority.requests[0];
  assert.equal(snapshot.source_candidates.length, 3);
  assert.deepEqual(snapshot.selected, [{job_id: f.job.id, application_ref: extra.application_ref}]);
  assert.equal(snapshot.released.length, 2);
  const after = (await f.inspect()).item;
  assert.equal((await jsonResponse(await ownerUpdate(f, after, "configure", {job_schedule: {date: "2030-12-15", time: "18:00"}}), 409)).error, "selection_finalized");
  assert.equal((await selectionAction(f, primary, reviewed, "stars", {operation_id: "fixture-stars-after-final"})).status, 409);
  assert.equal((await storedFor(f, primary.id)).finalization.id, final.finalization.id);
});

test("candidate additions merge a winning old selection without losing it and reject stale writes when the new set wins", async () => {
  for (const firstWriter of ["owner", "participant"]) {
    const f = await fixture(), created = await create(f), primary = created.links[0];
    const submitted = await jsonResponse(await saveFor(f, primary, await viewFor(f, primary)));
    await jsonResponse(await selectionAction(f, primary, submitted, "revision-request"));
    const view = await viewFor(f, primary), item = (await f.inspect()).item, extra = await addCandidate(f, firstWriter);
    const key = PREFIX + primary.id + ".json";
    f.bucket.synchronizeNextReads(key);
    f.bucket.prioritizeNextWrite(key, value => firstWriter === "owner" ? value.selectionVersion === 2 : value.participants[0].revision > view.participant.revision);
    const [addition, save] = await Promise.all([
      ownerUpdate(f, item, "fulfill_revision", {candidates: [extra]}),
      saveFor(f, primary, view, {operation_id: "fixture-selection-during-addition", note: "คำตอบจากแท็บเดิม"}),
    ]);
    await jsonResponse(addition);
    assert.equal(save.status, firstWriter === "participant" ? 200 : 409);
    const latest = await viewFor(f, primary);
    assert.equal(latest.models.length, 3); assert.equal(latest.selectionVersion, 2);
    assert.equal(latest.participant.needsReview, true);
    assert.equal(latest.participant.response.note, firstWriter === "participant" ? "คำตอบจากแท็บเดิม" : submitted.participant.response.note);
    assert.ok(f.bucket.conflicts > 0); assert.equal(f.finalizationAuthority.requests.length, 0);
  }
});

test("owner fulfillment rechecks newly reviewed consent after preview work and a late fulfillment cannot cross the return deadline", async () => {
  const realNow = Date.now; let clock = realNow(); Date.now = () => clock;
  try {
    for (const change of ["consent", "deadline"]) {
      clock = realNow(); const base = clock, cutoff = base + 120000, f = await fixture();
      const created = await create(f, {deadlines: {friend_selection_at: new Date(base + 60000).toISOString(), customer_return_at: new Date(cutoff).toISOString()}});
      await jsonResponse(await selectionAction(f, created.links[0], await viewFor(f, created.links[0]), "revision-request"));
      const item = (await f.inspect()).item, extra = await addCandidate(f, change), original = f.env.ADMIN.fetch;
      f.env.ADMIN.fetch = async request => {
        const response = await original(request);
        if (new URL(request.url).pathname.includes("/" + extra.application_ref + "/media/")) {
          if (change === "deadline") clock = cutoff;
          else { const row = f.rows.find(row => row.application_ref === extra.application_ref); row.applicant.share_profile_consent = false; await f.saveRow(row); }
        }
        return response;
      };
      clock = cutoff - 1;
      const response = await jsonResponse(await ownerUpdate(f, item, "fulfill_revision", {candidates: [extra]}), 409);
      assert.equal(response.error, change === "deadline" ? "customer_return_closed" : "source_review_required");
      const stored = await storedFor(f, created.links[0].id);
      assert.equal(stored.models.length, 2); assert.equal(stored.selectionVersion, 1);
      assert.equal(stored.revisionRequests[0].fulfilledAt, null);
      assert.equal(f.finalizationAuthority.requests.length, 0);
    }
  } finally { Date.now = realNow; }
});

test("deadline extensions are idempotent without spending a revision round, while schedule changes invalidate prior review", async () => {
  const f = await fixture(), created = await create(f), primary = created.links[0];
  let view = await jsonResponse(await saveFor(f, primary, await viewFor(f, primary)));
  view = await jsonResponse(await selectionAction(f, primary, view, "tbc"));
  const item = (await f.inspect()).item, base = Date.now();
  const settings = {deadlines: {friend_selection_at: new Date(base + 3600000).toISOString(), customer_return_at: new Date(base + 7200000).toISOString()}};
  const update = await jsonResponse(await ownerUpdate(f, item, "configure", settings));
  assert.equal(update.item.selectionVersion, 2); assert.equal(update.item.revisionRounds.used, 0);
  assert.equal(update.item.participants[0].response.selectionVersion, 2);
  assert.equal(update.item.participants[0].needsReview, false); assert.equal(update.item.participants[0].queueRequest, null);
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "configure", settings))).duplicate, true);
  const scheduled = await jsonResponse(await ownerUpdate(f, update.item, "configure", {operation_id: "fixture-owner-add-job-time", job_schedule: {date: "2030-12-15", time: "18:00"}}));
  assert.equal(scheduled.item.selectionVersion, 3); assert.equal(scheduled.item.participants[0].needsReview, true);
  assert.equal((await jsonResponse(await ownerUpdate(f, item, "configure", {operation_id: "fixture-stale-owner-configuration", job_schedule: {date: "2031-12-15", time: "18:00"}}), 409)).error, "selection_version_conflict");
  const extended = await jsonResponse(await ownerUpdate(f, scheduled.item, "configure", {operation_id: "fixture-deadline-preserves-stale-review",
    deadlines: {friend_selection_at: new Date(base + 3700000).toISOString(), customer_return_at: new Date(base + 7300000).toISOString()}}));
  assert.equal(extended.item.selectionVersion, 4);
  assert.equal(extended.item.participants[0].response.selectionVersion, 2);
  assert.equal(extended.item.participants[0].needsReview, true, "deadline edits cannot approve unseen added models or a changed brief");
});

test("concurrent owner deadline edits cannot overwrite a newer schedule version", async () => {
  const f = await fixture(), created = await create(f), base = Date.now();
  f.bucket.synchronizeNextReads(PREFIX + created.links[0].id + ".json");
  const responses = await Promise.all([1, 2].map(index => ownerUpdate(f, created.item, "configure", {
    operation_id: "fixture-owner-deadline-race-" + index,
    deadlines: {friend_selection_at: new Date(base + index * 3600000).toISOString(), customer_return_at: new Date(base + (index + 1) * 3600000).toISOString()},
  })));
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
  assert.ok(f.bucket.conflicts > 0);
  const item = (await f.inspect()).item;
  assert.equal(item.selectionVersion, 2); assert.equal(item.revisionRounds.used, 0);
  assert.equal((await storedFor(f, created.links[0].id)).ownerReceipts.length, 1);
});


test("a solo primary adds named or unnamed friends without expanding approved capacity or spending revisions", async () => {
  const f = await fixture(), created = await create(f, {participants: [{label: "ลูกค้าหลัก", role: "primary"}]});
  const primary = created.links[0], add = (view, label, operation) => f.participant(primary.id, primary.token, "add-friend", {
    operation_id: operation, revision: view.revision, selection_version: view.selectionVersion, label,
  });
  const before = await shareRoster(f, primary);
  assert.deepEqual(before.links, []);
  const first = await jsonResponse(await add(before, "", "fixture-add-friend-0001"));
  assert.equal(first.invitation.label, "เพื่อน 1");
  assert.equal(first.revisionRounds.used, 0); assert.equal(first.selectionVersion, 1);
  const friend = invitationDetails(first.invitation);
  assert.notEqual(friend.token, primary.token);
  assert.equal((await viewFor(f, friend)).participant.role, "participant");
  const same = await jsonResponse(await add(before, "", "fixture-add-friend-0001"));
  assert.equal(same.duplicate, true); assert.equal(same.invitation.url, first.invitation.url);
  assert.equal((await jsonResponse(await add(before, "Other", "fixture-add-friend-0001"), 409)).error, "idempotency_conflict");
  const next = await shareRoster(f, primary);
  assert.equal(next.links.length, 1);
  assert.equal((await jsonResponse(await f.participant(friend.id, friend.token, "add-friend", {
    operation_id: "fixture-friend-cannot-add", revision: 0, selection_version: 1, label: "Other",
  }), 403)).error, "primary_participant_required");
  assert.equal((await jsonResponse(await add(next, "เพื่อน 1", "fixture-add-friend-duplicate"), 409)).error, "duplicate_participant_label");
  const friendSaved = await jsonResponse(await saveFor(f, friend, await viewFor(f, friend), {profile: {nickname: "Guest", contact: "private-contact", contact_permission: true}}));
  for (const i of [2, 3, 4]) await jsonResponse(await add(await shareRoster(f, primary), "เพื่อน " + i, "fixture-add-friend-000" + i));
  const full = await shareRoster(f, primary);
  assert.equal(full.links.length, 4);
  assert.equal((await jsonResponse(await add(full, "", "fixture-add-friend-overlimit"), 409)).error, "friend_limit_reached");
  assert.equal((await f.inspect()).item.summary.total, 5);
  assert.deepEqual((await viewFor(f, friend)).participant, friendSaved.participant);
  assert.equal((await f.inspect()).item.revisionRounds.used, 0);
  const stored = JSON.stringify(await storedFor(f, primary.id));
  assert.equal(stored.includes(friend.token), false); assert.equal(stored.includes(primary.token), false);
  assert.equal(JSON.stringify(full).includes("private-contact"), false);
});

test("concurrent friend creation retries create one friend and deadline or Final closes invitations", async () => {
  const f = await fixture(), created = await create(f, {participants: [{label: "Primary"}]});
  const primary = created.links[0], roster = await shareRoster(f, primary), body = {
    operation_id: "fixture-add-friend-race", revision: roster.revision, selection_version: roster.selectionVersion, label: "",
  };
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const outcomes = await Promise.all([1, 2].map(() => f.participant(primary.id, primary.token, "add-friend", body).then(r => jsonResponse(r))));
  assert.equal(outcomes[0].invitation.url, outcomes[1].invitation.url);
  assert.equal((await shareRoster(f, primary)).links.length, 1);
  const value = await storedFor(f, primary.id);
  value.deadlines = {friendSelectionAt: new Date(Date.now() - 1000).toISOString(), customerReturnAt: new Date(Date.now() + 60000).toISOString()};
  await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(value));
  assert.equal((await jsonResponse(await f.participant(primary.id, primary.token, "add-friend", {...body, operation_id: "fixture-add-after-deadline", revision: 1}), 409)).error, "friend_selection_closed");
});

test("primary recovers each existing friend URL across reloads and revisions without storing a bearer or changing their answers", async () => {
  const f = await fixture(), created = await create(f, {participants: Array.from({length: 5}, (_, i) => ({label: "Slot " + i, role: i === 2 ? "primary" : "participant"}))});
  const primary = created.links[2], friend = created.links[0];
  const friendSaved = await jsonResponse(await saveFor(f, friend, await viewFor(f, friend)));
  const before = await storedFor(f, primary.id), roster = await shareRoster(f, primary);
  assert.equal(roster.links.length, 4);
  assert.equal(roster.links.some(item => item.participant_id === primary.participantId), false);
  assert.deepEqual((await storedFor(f, primary.id)), before, "roster GET is read-only");
  assert.ok(roster.links.every(item => item.link_state === "ready" && item.invitation_version === 1));
  assert.deepEqual(Object.keys(roster.links[0]).sort(), ["invitation_version", "label", "link_state", "participant_id", "status"]);
  for (const target of roster.links) {
    const current = await shareRoster(f, primary), result = await jsonResponse(await shareFor(f, primary, current, target, {operation_id: "fixture-share-recover-" + target.participant_id}));
    assert.equal(result.invitation.url, created.invitations.find(item => item.participant_id === target.participant_id).url);
    assert.equal(invitationDetails(result.invitation).participantId, target.participant_id);
    assert.notEqual(invitationDetails(result.invitation).token, primary.token);
  }
  assert.deepEqual((await viewFor(f, friend)).participant, friendSaved.participant);
  const current = await viewFor(f, primary);
  await jsonResponse(await selectionAction(f, primary, current, "revision-request"));
  await jsonResponse(await ownerUpdate(f, (await f.inspect()).item, "fulfill_revision"));
  const afterRevision = await shareRoster(f, primary), target = afterRevision.links[0];
  assert.equal(afterRevision.selectionVersion, 2);
  const shared = await jsonResponse(await shareFor(f, primary, afterRevision, target, {operation_id: "fixture-share-after-revision"}));
  assert.equal(shared.invitation.url, created.invitations.find(item => item.participant_id === target.participant_id).url);
  assert.equal(shared.invitation.invitation_version, 1);
  const stored = await storedFor(f, primary.id), encoded = JSON.stringify(stored);
  for (const link of created.links) assert.equal(encoded.includes(link.token), false, "only hashes and nonces are stored");
  assert.doesNotMatch(encoded, /https:\/\/mmdbkk\.com\/partner\/models|"url"/);
  assert.equal(f.finalizationAuthority.requests.length, 0);
});

test("sharing is primary-only, target-bound and origin-guarded without gaining participant administration", async () => {
  const f = await fixture(), {links} = await create(f), primary = links[0], friend = links[1];
  const roster = await shareRoster(f, primary), target = roster.links[0], before = await storedFor(f, primary.id);
  assert.equal((await jsonResponse(await f.participant(friend.id, friend.token, "share-links"), 403)).error, "primary_participant_required");
  assert.equal((await jsonResponse(await shareFor(f, friend, await viewFor(f, friend), target), 403)).error, "primary_participant_required");
  for (const participant_id of [primary.participantId, "a".repeat(32)]) {
    assert.equal((await jsonResponse(await shareFor(f, primary, roster, {...target, participant_id}), 400)).error, "friend_participant_required");
  }
  for (const override of [{invitation_version: 0}, {replace: "yes"}, {label: "New guest"}, {role: "primary"}, {client_id: CLIENT}]) {
    assert.equal((await shareFor(f, primary, roster, target, override)).status, 400);
  }
  assert.equal((await jsonResponse(await shareFor(f, primary, roster, target, {selection_version: 2}), 409)).error, "selection_version_conflict");
  assert.equal((await jsonResponse(await shareFor(f, primary, roster, target, {invitation_version: 2}), 409)).error, "invitation_version_conflict");
  const withoutOrigin = await handleShortlist(new Request(ORIGIN + PARTICIPANT + "/" + primary.id + "/share-link", {
    method: "POST", headers: {authorization: "Bearer " + primary.token, "content-type": "application/json"}, body: JSON.stringify({}),
  }), f.env);
  assert.equal(withoutOrigin.status, 403);
  const other = await fixture(), otherCreated = await create(other);
  assert.equal((await other.participant(otherCreated.links[0].id, primary.token, "share-links")).status, 410);
  assert.equal((await shareFor(f, primary, roster, {...target, participant_id: otherCreated.links[1].participantId})).status, 400);
  assert.deepEqual(await storedFor(f, primary.id), before);
  assert.equal(f.finalizationAuthority.requests.length, 0);
});

test("owner friend rotation requires explicit replacement with the current invitation version and invalidates old retry receipts", async () => {
  const f = await fixture(), created = await create(f), [primary, friend, other] = created.links;
  const friendSaved = await jsonResponse(await saveFor(f, friend, await viewFor(f, friend), {profile: {nickname: "friend", contact: "private-line-id", contact_permission: true}}));
  const roster = await shareRoster(f, primary), target = roster.links[0];
  const first = await jsonResponse(await shareFor(f, primary, roster, target));
  const rotated = await jsonResponse(await f.owner({action: "rotate_link", record_id: RECORD, participant_id: friend.participantId}));
  const ownerLink = invitationDetails(rotated.invitations[0]);
  assert.equal(rotated.invitations[0].invitation_version, 2);
  assert.equal((await f.participant(friend.id, friend.token, "view")).status, 410);
  assert.deepEqual((await viewFor(f, ownerLink)).participant, friendSaved.participant);
  assert.equal((await jsonResponse(await shareFor(f, primary, roster, target), 409)).error, "share_link_superseded");
  const fresh = await shareRoster(f, primary), current = fresh.links.find(item => item.participant_id === friend.participantId);
  assert.equal(current.link_state, "replacement_required");
  assert.equal((await jsonResponse(await shareFor(f, primary, fresh, target, {operation_id: "fixture-stale-friend-replacement", replace: true}), 409)).error, "invitation_version_conflict");
  assert.equal((await jsonResponse(await shareFor(f, primary, fresh, current, {operation_id: "fixture-explicit-replacement"}), 409)).error, "friend_link_replacement_required");
  const replacement = await jsonResponse(await shareFor(f, primary, fresh, current, {operation_id: "fixture-explicit-replacement", replace: true}));
  assert.equal(replacement.invitation.invitation_version, 3);
  assert.notEqual(replacement.invitation.url, first.invitation.url);
  assert.notEqual(replacement.invitation.url, rotated.invitations[0].url);
  assert.equal((await f.participant(ownerLink.id, ownerLink.token, "view")).status, 410);
  assert.deepEqual((await viewFor(f, invitationDetails(replacement.invitation))).participant, friendSaved.participant);
  assert.equal((await viewFor(f, other)).participant.revision, 0);
  const retry = await jsonResponse(await shareFor(f, primary, fresh, current, {operation_id: "fixture-explicit-replacement", replace: true}));
  assert.equal(retry.duplicate, true);
  assert.equal(retry.receipt_id, replacement.receipt_id);
  assert.equal(retry.invitation.url, replacement.invitation.url);
});

test("primary rotation and legacy records keep friend links valid until a deliberate target-only replacement", async () => {
  for (const legacy of [false, true]) {
    const f = await fixture(), {links} = await create(f), [primary, friend, other] = links;
    const before = await storedFor(f, primary.id), roster = await shareRoster(f, primary), target = roster.links[0];
    const prepared = await jsonResponse(await shareFor(f, primary, roster, target));
    let recoveredPrimary = primary;
    if (legacy) {
      const value = await storedFor(f, primary.id);
      for (const participant of value.participants) { delete participant.invitationVersion; delete participant.delegation; }
      await f.bucket.put(PREFIX + primary.id + ".json", JSON.stringify(value));
    } else {
      const rotated = await jsonResponse(await f.owner({action: "rotate_link", record_id: RECORD, participant_id: primary.participantId}));
      recoveredPrimary = invitationDetails(rotated.invitations[0]);
      assert.equal((await f.participant(primary.id, primary.token, "share-links")).status, 410);
      assert.equal((await jsonResponse(await shareFor(f, recoveredPrimary, roster, target), 409)).error, "share_link_superseded");
    }
    for (const link of [friend, other]) assert.equal((await viewFor(f, link)).participant.status, "pending");
    const current = await shareRoster(f, recoveredPrimary);
    assert.ok(current.links.every(item => item.link_state === "replacement_required"));
    assert.equal((await jsonResponse(await shareFor(f, recoveredPrimary, current, current.links[0], {operation_id: "fixture-new-primary-retrieve"}), 409)).error, "friend_link_replacement_required");
    const replaced = await jsonResponse(await shareFor(f, recoveredPrimary, current, current.links[0], {operation_id: "fixture-new-primary-replace", replace: true}));
    assert.notEqual(replaced.invitation.url, prepared.invitation.url);
    assert.equal((await f.participant(friend.id, friend.token, "view")).status, 410);
    assert.equal((await viewFor(f, other)).participant.id, other.participantId);
    const after = await storedFor(f, primary.id);
    assert.equal(after.participants[2].tokenHash, before.participants[2].tokenHash);
    assert.equal((await shareRoster(f, recoveredPrimary)).links[1].link_state, "replacement_required");
  }
});

test("concurrent share retries mint one receipt and replacement merges a friend's winning answer instead of overwriting it", async () => {
  const f = await fixture(), {links} = await create(f), primary = links[0], roster = await shareRoster(f, primary), target = roster.links[0];
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const results = await Promise.all([shareFor(f, primary, roster, target, {replace: true}), shareFor(f, primary, roster, target, {replace: true})]);
  const bodies = await Promise.all(results.map(response => jsonResponse(response)));
  assert.equal(bodies[0].receipt_id, bodies[1].receipt_id);
  assert.equal(bodies[0].invitation.url, bodies[1].invitation.url);
  assert.equal(bodies.filter(body => body.duplicate).length, 1);
  assert.equal((await storedFor(f, primary.id)).participants[0].receipts.length, 1);
  assert.equal((await jsonResponse(await shareFor(f, primary, roster, target, {replace: false}), 409)).error, "idempotency_conflict");
  for (const firstWriter of ["share", "friend"]) {
    const fx = await fixture(), created = await create(fx), [host, friend] = created.links;
    const view = await viewFor(fx, friend), list = await shareRoster(fx, host), row = list.links[0], key = PREFIX + host.id + ".json";
    fx.bucket.synchronizeNextReads(key);
    fx.bucket.prioritizeNextWrite(key, value => firstWriter === "share" ? value.participants[1].invitationVersion === 2 : value.participants[1].status === "submitted");
    const [shareResponse, savedResponse] = await Promise.all([
      shareFor(fx, host, list, row, {replace: true}),
      saveFor(fx, friend, view, {profile: {nickname: "saved-friend", contact: "racing-contact", contact_permission: true}}),
    ]);
    const shared = await jsonResponse(shareResponse);
    assert.equal(savedResponse.status, firstWriter === "friend" ? 200 : 410);
    const finalView = await viewFor(fx, invitationDetails(shared.invitation));
    assert.equal(finalView.participant.status, firstWriter === "friend" ? "submitted" : "pending");
    assert.equal(finalView.participant.profile?.nickname || "", firstWriter === "friend" ? "saved-friend" : "");
    assert.equal(JSON.stringify(finalView).includes("racing-contact"), false);
    assert.ok(fx.bucket.conflicts > 0);
  }
});

test("owner rotation and Final defeat stale primary share writes without replacing a newer link or changing the Final snapshot", async () => {
  const f = await fixture(), {links} = await create(f), [primary, friend] = links;
  const roster = await shareRoster(f, primary), target = roster.links[0], key = PREFIX + primary.id + ".json";
  f.bucket.synchronizeNextReads(key);
  f.bucket.prioritizeNextWrite(key, value => value.participants[1].delegation === null);
  const [ownerResponse, stale] = await Promise.all([
    f.owner({action: "rotate_link", record_id: RECORD, participant_id: friend.participantId}),
    shareFor(f, primary, roster, target, {replace: true}),
  ]);
  const owner = await jsonResponse(ownerResponse);
  assert.equal((await jsonResponse(stale, 409)).error, "invitation_version_conflict");
  assert.equal((await viewFor(f, invitationDetails(owner.invitations[0]))).participant.id, friend.participantId);
  assert.equal((await storedFor(f, primary.id)).participants[0].receipts.length, 0);
  for (const firstWriter of ["share", "final"]) {
    const fx = await fixture(), created = await create(fx), host = created.links[0];
    const submitted = await jsonResponse(await saveFor(fx, host, await viewFor(fx, host))), list = await shareRoster(fx, host), recordKey = PREFIX + host.id + ".json";
    fx.bucket.synchronizeNextReads(recordKey);
    fx.bucket.prioritizeNextWrite(recordKey, value => firstWriter === "final" ? !!value.finalization : value.participants[0].revision > submitted.participant.revision);
    const [shared, finalized] = await Promise.all([shareFor(fx, host, list, list.links[0], {replace: true}), finalizeFor(fx, host, submitted)]);
    assert.equal(shared.status, firstWriter === "share" ? 200 : 409);
    assert.equal(finalized.status, firstWriter === "final" ? 200 : 409);
    if (firstWriter === "final") {
      const final = await finalized.json(), proof = await jsonResponse(await finalProof(fx, host.id, final.finalization.id));
      assert.equal((await jsonResponse(await fx.participant(host.id, host.token, "share-links"), 409)).error, "selection_finalized");
      assert.equal((await jsonResponse(await shareFor(fx, host, list, list.links[0]), 409)).error, "selection_finalized");
      assert.deepEqual(proof.finalization, (await storedFor(fx, host.id)).finalization.snapshot);
    }
    assert.equal(fx.finalizationAuthority.requests.length, firstWriter === "final" ? 1 : 0);
  }
});

test("sharing closes at the friend cutoff including after slow authority and remains closed after revocation or consent withdrawal", async () => {
  const realNow = Date.now, base = realNow(); let clock = base;
  Date.now = () => clock;
  try {
    const f = await fixture(), friendAt = base + 60000;
    const {links} = await create(f, {deadlines: {friend_selection_at: new Date(friendAt).toISOString(), customer_return_at: new Date(base + 120000).toISOString()}});
    const primary = links[0], roster = await shareRoster(f, primary), target = roster.links[0];
    clock = friendAt - 1;
    await jsonResponse(await shareFor(f, primary, roster, target));
    const before = await storedFor(f, primary.id);
    clock = friendAt;
    assert.equal((await jsonResponse(await f.participant(primary.id, primary.token, "share-links"), 409)).error, "friend_selection_closed");
    assert.equal((await jsonResponse(await shareFor(f, primary, roster, target), 409)).error, "friend_selection_closed");
    assert.equal((await viewFor(f, primary)).finalization, null, "the customer return deadline is still open");
    assert.deepEqual(await storedFor(f, primary.id), before);
    clock = friendAt - 1;
    const sourceFetch = f.env.PUBLIC_JOB_BOARD_SOURCE.fetch;
    f.env.PUBLIC_JOB_BOARD_SOURCE.fetch = async request => { const response = await sourceFetch(request); clock = friendAt; return response; };
    assert.equal((await jsonResponse(await shareFor(f, primary, {revision: before.participants[0].revision, selectionVersion: 1}, target,
      {operation_id: "fixture-slow-share-cutoff", replace: true}), 409)).error, "friend_selection_closed");
    assert.deepEqual(await storedFor(f, primary.id), before);
  } finally { Date.now = realNow; }
  for (const close of ["revoke", "consent"]) {
    const f = await fixture(), {links} = await create(f), primary = links[0], roster = await shareRoster(f, primary);
    if (close === "revoke") await jsonResponse(await f.owner({action: "revoke", record_id: RECORD}));
    else { f.rows[0].applicant.share_profile_consent = false; await f.saveRow(f.rows[0]); }
    assert.equal((await f.participant(primary.id, primary.token, "share-links")).status, close === "revoke" ? 410 : 409);
    assert.equal((await shareFor(f, primary, roster, roster.links[0])).status, close === "revoke" ? 410 : 409);
  }
});

test("self-reported profiles are own-only and saved contact is write-only even to a primary holding the friend's recovered link", async () => {
  const f = await fixture(), {links} = await create(f), [primary, friend, other] = links, secret = "friend-private-line-contact";
  const saved = await jsonResponse(await saveFor(f, friend, await viewFor(f, friend), {
    profile: {nickname: "Guest nickname", contact: secret, contact_permission: true},
  }));
  assert.equal(saved.participant.profile.nickname, "Guest nickname");
  assert.equal(saved.participant.profile.contactProvided, true);
  assert.equal(saved.participant.profile.contactPermission, true);
  assert.equal(saved.participant.profile.purpose, "this_request");
  assert.equal(saved.participant.profile.source, "self_reported");
  assert.equal("contact" in saved.participant.profile, false);
  assert.equal(saved.participant.label, f.participants[1].label);
  const roster = await shareRoster(f, primary), share = await jsonResponse(await shareFor(f, primary, roster, roster.links[0]));
  const recoveredFriend = invitationDetails(share.invitation);
  const star = await jsonResponse(await selectionAction(f, recoveredFriend, saved, "stars"));
  const participantData = [saved, roster, share, star, await viewFor(f, recoveredFriend), await viewFor(f, primary), await viewFor(f, other)];
  for (const data of participantData) assert.equal(JSON.stringify(data).includes(secret), false);
  assert.equal(JSON.stringify(roster).includes("Guest nickname"), false);
  assert.equal((await viewFor(f, primary)).participant.profile, null);
  assert.equal((await viewFor(f, other)).participant.profile, null);
  const owner = (await f.inspect()).item;
  assert.equal(owner.participants[1].profile.contact, secret);
  assert.equal("contactProvided" in owner.participants[1].profile, false);
  assert.equal(owner.participants[1].profile.source, "self_reported");
  const host = await viewFor(f, primary), submitted = await jsonResponse(await saveFor(f, primary, host));
  const final = await jsonResponse(await finalizeFor(f, primary, submitted));
  const proof = await jsonResponse(await finalProof(f, primary.id, final.finalization.id));
  assert.equal(JSON.stringify(proof).includes(secret), false);
  assert.equal(JSON.stringify(f.finalizationAuthority.requests).includes(secret), false);
});

test("profile validation requires explicit contact permission and preserves optional legacy saves without persisting invalid input", async () => {
  const f = await fixture(), {links} = await create(f), friend = links[1], view = await viewFor(f, friend), before = await storedFor(f, friend.id);
  for (const profile of [null, [], {}, {nickname: 7}, {nickname: "a".repeat(61)}, {nickname: "two\nlines"}, {nickname: "nul\u0000"},
    {nickname: "friend", contact: "x".repeat(161), contact_permission: true}, {contact: "two\ncontacts", contact_permission: true},
    {contact: "line-id"}, {contact: "line-id", contact_permission: false}, {contact: "", contact_permission: true},
    {nickname: "friend", contact_permission: true}, {nickname: "friend", participant_id: links[2].participantId}, {nickname: "friend", source: "verified"}]) {
    assert.equal((await saveFor(f, friend, view, {profile})).status, 400);
  }
  assert.deepEqual(await storedFor(f, friend.id), before);
  const saved = await jsonResponse(await saveFor(f, friend, view, {profile: {nickname: "n".repeat(60), contact: "x".repeat(160), contact_permission: true}}));
  assert.equal(saved.participant.profile.nickname.length, 60);
  assert.equal(saved.participant.profile.contactProvided, true);
  const legacy = await jsonResponse(await saveFor(f, links[2], await viewFor(f, links[2])));
  assert.equal(legacy.participant.profile, null);
});

test("profile omissions preserve contact, explicit removal clears it, and retries or concurrent guests never resurrect or overwrite private data", async () => {
  const f = await fixture(), {links} = await create(f), [primary, friend, other] = links, view = await viewFor(f, friend);
  const initial = {profile: {nickname: "First", contact: "stored-only-contact", contact_permission: true}};
  let saved = await jsonResponse(await saveFor(f, friend, view, initial));
  saved = await jsonResponse(await saveFor(f, friend, saved, {operation_id: "fixture-profile-rename-only", profile: {nickname: "Renamed"}}));
  assert.equal(saved.participant.profile.contactProvided, true);
  assert.equal((await f.inspect()).item.participants[1].profile.contact, "stored-only-contact");
  saved = await jsonResponse(await saveFor(f, friend, saved, {operation_id: "fixture-profile-omitted-save"}));
  assert.equal(saved.participant.profile.nickname, "Renamed");
  assert.equal(saved.participant.profile.contactProvided, true);
  saved = await jsonResponse(await saveFor(f, friend, saved, {operation_id: "fixture-profile-clear-contact", profile: {nickname: "Renamed", contact: "", contact_permission: false}}));
  assert.equal(saved.participant.profile.contactProvided, false);
  assert.equal((await f.inspect()).item.participants[1].profile.contact, "");
  const replay = await jsonResponse(await saveFor(f, friend, view, initial));
  assert.equal(replay.duplicate, true);
  assert.equal(replay.participant.profile.contactProvided, false);
  assert.equal(replay.participant.profile.nickname, "Renamed");
  assert.equal((await jsonResponse(await saveFor(f, friend, view, {profile: {nickname: "Altered"}}), 409)).error, "idempotency_conflict");
  assert.equal((await jsonResponse(await saveFor(f, friend, view, {operation_id: "fixture-stale-profile-change", profile: {nickname: "Stale"}}), 409)).error, "revision_conflict");
  const otherView = await viewFor(f, other);
  f.bucket.synchronizeNextReads(PREFIX + primary.id + ".json");
  const results = await Promise.all([
    saveFor(f, friend, saved, {operation_id: "fixture-parallel-profile-first", profile: {nickname: "One", contact: "one-private", contact_permission: true}}),
    saveFor(f, other, otherView, {operation_id: "fixture-parallel-profile-other", profile: {nickname: "Two", contact: "two-private", contact_permission: true}}),
  ]);
  const data = await Promise.all(results.map(response => jsonResponse(response)));
  assert.equal(JSON.stringify(data).includes("one-private"), false);
  assert.equal(JSON.stringify(data).includes("two-private"), false);
  const owner = (await f.inspect()).item;
  assert.equal(owner.participants[1].profile.contact, "one-private");
  assert.equal(owner.participants[2].profile.contact, "two-private");
  assert.equal(owner.participants[0].profile, null);
});

test("Job Board completion expires all four participants, independently of intake closure", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const {links} = await create(f, {participants: [...f.participants, {label: "เพื่อนคนที่ 3"}]});
  const review = completion => f.source.put("public-job-board/v2/owner-review/" + f.job.id + ".json", JSON.stringify({
    schema: "mmd_job_board_owner_review_v1", job_id: f.job.id, kind: "real", completion, revision: "fixture"
  }));
  f.job.status = "closed";
  await f.source.put("public-job-board/v2/jobs/" + f.job.id + ".json", JSON.stringify(f.job));
  await review("in_progress");
  assert.equal(links.length, 4);
  const views = await Promise.all(links.map(link => viewFor(f, link)));
  await review("completed");
  for (const [i, link] of links.entries()) {
    for (const action of ["view", "media/" + views[i].models[0].photos[0].id]) {
      const body = await jsonResponse(await f.participant(link.id, link.token, action), 410);
      assert.equal(body.error, "session_expired");
      assert.equal(body.models, undefined);
    }
    assert.equal((await saveFor(f, link, views[i])).status, 410);
  }
  assert.equal((await f.participant(links[0].id, links[0].token, "share-links")).status, 410);
});

test("completed Job Board session hides Final retries while the internal R2 delivery still recovers", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const {links} = await create(f), primary = links[0];
  const view = await viewFor(f, primary);
  await jsonResponse(await saveFor(f, primary, view));
  const submitted = await viewFor(f, primary);
  f.finalizationAuthority.status = 503;
  const final = await jsonResponse(await finalizeFor(f, primary, submitted));
  const stored = await storedFor(f, primary.id), snapshot = stored.finalization.snapshot;
  await f.source.put("public-job-board/v2/owner-review/" + f.job.id + ".json", JSON.stringify({
    schema:"mmd_job_board_owner_review_v1",job_id:f.job.id,kind:"real",completion:"completed",revision:"fixture"
  }));
  assert.equal((await jsonResponse(await finalizeFor(f, primary, submitted),410)).error,"session_expired");
  assert.deepEqual((await jsonResponse(await finalProof(f,primary.id,final.finalization.id))).finalization,snapshot);
  stored.finalization.delivery.nextAttemptAt = new Date(Date.now()-1000).toISOString();
  await f.bucket.put(PREFIX+primary.id+".json",JSON.stringify(stored));
  f.finalizationAuthority.status = 200;
  await worker.scheduled({}, f.env);
  assert.equal((await storedFor(f,primary.id)).finalization.delivery.status,"delivered");
});

test("Job Board TBC proof is primary-only and current; repeating the same TBC does not make a new notification event", async () => {
  const f=await fixture();bindOwnerRequest(f);
  const created=await create(f), primary=created.links[0];
  const calls=[], original=f.env.PUBLIC_JOB_BOARD_SOURCE.fetch;
  f.env.PUBLIC_JOB_BOARD_SOURCE.fetch=async request=>{
    if(!request.url.endsWith("/curated-queue-notice")) return original(request);
    const body=await request.json(); calls.push(body);
    const verified=await handleShortlist(new Request("https://curated-selection.internal/__internal/curated-finalization/queue-proof",{
      method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"public-access-worker"},
      body:JSON.stringify({presentation_id:body.presentation_id,event_id:body.event_id})
    }),f.env);
    assert.equal(verified.status,200,await verified.clone().text());assert.deepEqual((await verified.json()).queue,body);
    return Response.json({ok:true,delivery_complete:true});
  };
  const view=await viewFor(f,primary);
  const first=await jsonResponse(await selectionAction(f,primary,view,"tbc"));
  assert.equal(calls.length,1);assert.equal(first.participant.queueRequest.confirmed,false);assert.equal(first.participant.queueRequest.calendarChanged,false);
  const again=await jsonResponse(await selectionAction(f,primary,first,"tbc",{operation_id:"fixture-tbc-repeat-00002"}));
  assert.equal(calls[0].event_id,calls[1].event_id);
  await jsonResponse(await selectionAction(f,primary,again,"tbc",{operation_id:"fixture-tbc-clear-00003",model_ids:[]}));
  const proof=await handleShortlist(new Request("https://curated-selection.internal/__internal/curated-finalization/queue-proof",{
    method:"POST",headers:{"content-type":"application/json","x-mmd-service-caller":"public-access-worker"},body:JSON.stringify({presentation_id:primary.id,event_id:calls[0].event_id})
  }),f.env);
  assert.equal(proof.status,410);
});

test("owner swaps or removes models from the same unstarted presentation; links, R2 source and revision rounds remain intact", async()=>{
  const f=await fixture();bindOwnerRequest(f);
  const extra=await addCandidate(f,"replacement"),created=await create(f),item=created.item,link=created.links[0];
  const before=await storedFor(f,link.id),removed=item.models[0].id,oldPhoto=(await viewFor(f,link)).models[0].photos[0].id;
  assert.equal((await f.participant(link.id,link.token,"media/"+oldPhoto)).status,200);
  for(const remove_model_ids of [[],["f".repeat(32)],[removed,removed],item.models.map(m=>m.id)]){
    assert.equal((await jsonResponse(await ownerUpdate(f,item,"prepare_candidates",{candidates:[],remove_model_ids}),400)).error,"invalid_candidates");
  }
  f.rows[2].owner_screening={excluded:true};
  assert.equal((await jsonResponse(await ownerUpdate(f,item,"prepare_candidates",{candidates:[extra],remove_model_ids:[removed]}),409)).error,"candidate_not_eligible");
  assert.deepEqual(await storedFor(f,link.id),before);
  f.rows[2].owner_screening={excluded:false};
  const payload={candidates:[extra],remove_model_ids:[removed]};
  const result=await jsonResponse(await ownerUpdate(f,item,"prepare_candidates",payload));
  assert.equal(result.item.selectionVersion,item.selectionVersion+1);
  assert.equal(result.item.presentation_id,item.presentation_id);
  assert.deepEqual(result.item.models.map(m=>m.application_ref),[f.specs[1].application_ref,extra.application_ref]);
  assert.equal((await jsonResponse(await ownerUpdate(f,item,"prepare_candidates",payload))).duplicate,true);
  for(const token of created.links){const view=await viewFor(f,token);assert.equal(view.models.length,2);assert.ok(view.models.every(m=>m.id!==removed));assert.equal(view.revisionRounds.used,0);}
  assert.equal((await f.participant(link.id,link.token,"media/"+oldPhoto)).status,404);
  const after=await storedFor(f,link.id);for(const field of ["participants","brief","revisionRequests","deadlines","paymentLink","finalization"])assert.deepEqual(after[field],before[field]);
  assert.ok(await f.source.get("public-job-board/v2/applications/"+f.job.id+"/"+f.specs[0].application_ref+".json"));
  const updated=await jsonResponse(await ownerUpdate(f,result.item,"prepare_candidates",{operation_id:"fixture-remove-only",candidates:[],remove_model_ids:[result.item.models[1].id]}));
  assert.equal(updated.item.models.length,1);
  await jsonResponse(await selectionAction(f,link,await viewFor(f,link),"stars"));
  assert.equal((await jsonResponse(await ownerUpdate(f,updated.item,"prepare_candidates",{operation_id:"fixture-locked-removal",candidates:[extra],remove_model_ids:[updated.item.models[0].id]}),409)).error,"preparation_closed");
  assert.equal(f.finalizationAuthority.requests.length,0);assert.equal(f.paymentAuthority.requests.length,0);
});

test("revoked untouched job issue can be replaced once with twelve reviewed profiles and the original brief", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const old = await create(f, {participants: f.participants.slice(0,1), candidates: f.specs.slice(0,1),
    deadlines:{friend_selection_at:new Date(Date.now()+3600000).toISOString(), customer_return_at:new Date(Date.now()+7200000).toISOString()}});
  const reissue = (extra={}) => f.owner({action:"reissue", record_id:RECORD, expected_revision:2, candidates:f.specs, ...extra});
  assert.equal((await reissue()).status,409);
  const revoked = await jsonResponse(await f.owner({action:"revoke",record_id:RECORD}));
  assert.equal(revoked.item.can_reissue,true);
  const original = await storedFor(f,old.links[0].id);
  assert.equal((await f.generate()).status,409);
  assert.equal((await reissue({expected_revision:1})).status,409);
  assert.equal((await reissue({candidates:[{...f.specs[0],guest_share:false}]})).status,403);
  assert.equal((await reissue({candidates:[{...f.specs[0],job_id:"JOB-ELSE"}]})).status,409);
  const candidates=[];
  for(let i=0;i<12;i++) candidates.push(await addCandidate(f,i));
  const results=await Promise.all([reissue({candidates,brief:{},participants:[],deadlines:{}}),reissue({candidates})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
  const fresh=await jsonResponse(results.find(r=>r.status===201),201);
  assert.equal(fresh.item.models.length,12);
  assert.equal(fresh.item.revision,3);
  assert.equal(fresh.item.selectionVersion,2);
  assert.deepEqual(fresh.item.brief,old.item.brief);
  assert.deepEqual(fresh.item.deadlines,old.item.deadlines);
  assert.deepEqual(fresh.item.jobSchedule,old.item.jobSchedule);
  assert.equal(fresh.item.expires_at,old.item.expires_at);
  assert.equal(fresh.invitations.length,1);
  const link=invitationDetails(fresh.invitations[0]);
  assert.notEqual(link.token,old.links[0].token);
  assert.equal((await f.participant(link.id,old.links[0].token,"view")).status,410);
  await viewFor(f,link);
  assert.deepEqual(await (await f.bucket.get("partner-shortlists/v1/curated/history/"+link.id+"/2.json")).json(),original);
  assert.equal((await reissue()).status,409);
});

test("revoking after customer activity never offers reissue", async () => {
  const f=await fixture(); bindOwnerRequest(f);
  const old=await create(f,{participants:f.participants.slice(0,1)});
  await jsonResponse(await saveFor(f,old.links[0],await viewFor(f,old.links[0])));
  const revoked=await jsonResponse(await f.owner({action:"revoke",record_id:RECORD}));
  assert.equal(revoked.item.can_reissue,undefined);
  assert.equal((await f.owner({action:"reissue",record_id:RECORD,expected_revision:revoked.item.revision,candidates:f.specs})).status,409);
});

test("curated reissue accepts large short-form originals up to 25 MiB, checks digests and rejects larger streams", async () => {
  for (const [size, expected] of [[13*1024*1024,201],[25*1024*1024,201],[25*1024*1024+1,413],[11*1024*1024,409]]) {
    const f=await fixture(); bindOwnerRequest(f);
    const first=await create(f,{participants:f.participants.slice(0,1), candidates:f.specs.slice(0,1)});
    await jsonResponse(await f.owner({action:"revoke",record_id:RECORD}));
    const image=new Uint8Array(size); image.set(jpeg);
    const row=f.rows[1];
    if(expected!==409) row.uploads[0].sha256=await hash(image);
    await f.saveRow(row);
    const fetchAdmin=f.env.ADMIN.fetch;
    f.env.ADMIN.fetch=async request=>new URL(request.url).pathname.endsWith("/media/1")
      ? new Response(image,{headers:{"content-type":"image/jpeg"}}) : fetchAdmin(request);
    const result=await f.owner({action:"reissue",record_id:RECORD,expected_revision:2,candidates:f.specs.slice(1,2)});
    const body=await jsonResponse(result,expected);
    if(expected===201) {
      assert.equal(body.item.models[0].application_ref,row.application_ref);
      assert.deepEqual(body.item.models[0].slots,[1]);
      await viewFor(f,invitationDetails(body.invitations[0]));
    } else {
      assert.equal(body.error,expected===413?"body_too_large":"photo_source_changed");
      assert.equal((await storedFor(f,first.links[0].id)).state,"revoked");
    }
  }
});

test("reviewed compcard numbers are job-scoped, additive and never persist participant changes",async()=>{
  const f=await fixture();
  bindOwnerRequest(f);
  delete f.rows[0].applicant.height_cm;
  delete f.rows[0].applicant.weight_kg;
  const {links:[link]}=await create(f);
  const original=await storedFor(f,link.id);
  const card={application_ref:original.models[0].applicationRef,height_cm:177,weight_kg:71,reviewed:true};
  const put=(rows,job_id=f.job.id)=>f.bucket.put("partner-shortlists/v1/curated/measurements/"+f.job.id+".json",JSON.stringify({schema:"compcard_measurements_v1",job_id,rows}));
  const initial=await viewFor(f,link);
  assert.equal(initial.models[0].height,null);
  for (const rows of [[{...card,reviewed:false}],[card,card],[{...card,application_ref:"APP-OTHER"}],[{...card,height_cm:501}]]) {
    await put(rows);
    assert.equal((await viewFor(f,link)).models[0].height,null);
  }
  await put([card],"JOB-OTHER");
  assert.deepEqual((await viewFor(f,link)).models,initial.models);
  await put([card]);
  const result=await viewFor(f,link);
  assert.deepEqual(result.models,[{...initial.models[0],height:177,weight:71},...initial.models.slice(1)]);
  assert.deepEqual(await storedFor(f,link.id),original);
  assert.equal(JSON.stringify(result).includes(card.application_ref),false);
});

test("Vol. 2 preserves submitted answers, links and stars and finalizes all 24 together", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const specs = [...f.specs];
  for (let i = 2; i < 24; i++) specs.push(await addCandidate(f, i));
  const {links} = await create(f, {candidates: specs.slice(0,12)});
  const primary = links[0], friend = links[1];
  await jsonResponse(await selectionAction(f,friend,await viewFor(f,friend),"stars"));
  const before = await jsonResponse(await saveFor(f,primary,await viewFor(f,primary)));
  const item = (await f.inspect()).item;
  assert.equal(item.can_append_volume,true);
  const append = candidates => ownerUpdate(f,item,"append_volume",{candidates});
  assert.equal((await append([specs[0]])).status,400);
  assert.equal((await append([{...specs[12],guest_share:false}])).status,403);
  const added = (await jsonResponse(await append(specs.slice(12)))).item;
  assert.equal(added.can_prepare_candidates,false);
  assert.equal(added.can_append_volume,false);
  assert.deepEqual(added.revisionRounds,item.revisionRounds);
  assert.equal((await jsonResponse(await append(specs.slice(12)))).duplicate,true);
  assert.equal((await finalizeFor(f,primary,before)).status,409);
  const after = await viewFor(f,primary);
  assert.deepEqual(after.participant.response.modelIds,before.participant.response.modelIds);
  assert.equal(after.participant.needsReview,false);
  assert.equal(after.models.filter(m=>m.volume===2).length,12);
  assert.deepEqual((await viewFor(f,friend)).participant.starredModelIds,[after.models[0].id]);
  const chosen = await jsonResponse(await saveFor(f,primary,after,{operation_id:"fixture-mixed-selection",model_ids:[after.models[0].id,after.models[23].id]}));
  await jsonResponse(await finalizeFor(f,primary,chosen));
  const snapshot = f.finalizationAuthority.requests[0];
  assert.equal(snapshot.selected.length,2);
  assert.equal(snapshot.released.length,22);
});

test("Vol. 2 model list can be edited without using a revision round until someone answers", async () => {
  const f = await fixture(); bindOwnerRequest(f);
  const specs = [...f.specs];
  for (let i = 2; i < 10; i++) specs.push(await addCandidate(f, i));
  const {links} = await create(f, {candidates: specs.slice(0,4)});
  const primary = links[0], friend = links[1];
  await jsonResponse(await selectionAction(f,friend,await viewFor(f,friend),"stars"));
  let item = (await f.inspect()).item;
  assert.equal(item.can_edit_models,false,"edit by this action is only for a published Vol. 2");
  item = (await jsonResponse(await ownerUpdate(f,item,"append_volume",{candidates:specs.slice(4,6)}))).item;
  assert.equal(item.can_edit_models,true);
  const starred = (await viewFor(f,friend)).participant.starredModelIds[0];
  assert.ok(starred);
  const edit = body => ownerUpdate(f,item,"edit_models",body);
  assert.equal((await edit({})).status,400);
  assert.equal((await edit({remove_model_ids:["a".repeat(32)]})).status,400);
  const edited = (await jsonResponse(await edit({remove_model_ids:[starred],candidates:specs.slice(6,7)}))).item;
  assert.equal(edited.models.length,6);
  assert.ok(!edited.models.some(m=>m.id===starred));
  assert.equal(edited.models.filter(m=>m.volume===2).length,3);
  assert.deepEqual(edited.revisionRounds,item.revisionRounds);
  assert.deepEqual((await viewFor(f,friend)).participant.starredModelIds,[]);
  assert.equal((await jsonResponse(await edit({remove_model_ids:[starred],candidates:specs.slice(6,7)}))).duplicate,true);
  await jsonResponse(await saveFor(f,primary,await viewFor(f,primary)));
  const closed = (await f.inspect()).item;
  assert.equal(closed.can_edit_models,false);
  assert.equal((await jsonResponse(await ownerUpdate(f,closed,"edit_models",{operation_id:"fixture-edit-after-answer",remove_model_ids:[closed.models[0].id]}),409)).error,"edit_closed");
});

// Structural HEIF fixture, not a production photo or an actual decoder test.
// The existing IMAGES mock supplies the converted WebP result.
const heifHeader = (brand = "heic") => new Uint8Array([0,0,0,24,102,116,121,112,...new TextEncoder().encode(brand),0,0,0,0,109,105,102,49,...new TextEncoder().encode(brand)]);

test("owner HEIC/HEIF preview is authenticated, private, read-only and uses the existing WebP transform", async () => {
  const f = await fixture();
  const base = f.env.ADMIN.fetch;
  const path = OWNER + "/job-board-preview/" + f.job.id + "/APP-FIRST/1";
  const rawPath = "/v1/admin/jobs/broadcast/" + f.job.id + "/candidates/APP-FIRST/media/1";
  let reads = 0, transforms = 0, source = heifHeader(), mime = "image/heic", sourceStatus = 200;
  f.env.ADMIN.fetch = async request => {
    if (new URL(request.url).pathname !== rawPath) return base(request);
    assert.equal(request.headers.get("cookie"), COOKIE);
    reads++;
    return new Response(source,{status:sourceStatus,headers:{"content-type":mime}});
  };
  f.env.IMAGES.input = stream => ({transform: options => {
    assert.deepEqual(options,{width:720,height:960,fit:"scale-down"});
    return {output: async options => {
      assert.equal(options.format,"image/webp");
      assert.deepEqual(new Uint8Array(await new Response(stream).arrayBuffer()),source);
      transforms++;
      return {response:()=>new Response(webp,{headers:{"content-type":"image/webp"}})};
    }};
  }});
  const call = (suffix=path, headers={cookie:COOKIE}, method="GET") =>
    handleShortlist(new Request(ORIGIN+suffix,{headers,method}),f.env);
  const untouched = f.bucket.serial;
  assert.equal((await call(path,{})).status,401);
  assert.equal((await call(path,{cookie:COOKIE,"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await call(path+"?token=anything")).status,400);
  assert.equal((await call(path.replace("/1","/9"))).status,404);
  assert.equal((await call(path.replace("APP-FIRST","APP-CONTACT-FAKE"))).status,404);
  assert.equal((await call(path,{cookie:COOKIE,origin:ORIGIN},"POST")).status,405);
  assert.equal(reads,0);
  for (const [type,brand] of [["image/heic","heic"],["image/heif","mif1"]]) {
    mime=type; source=heifHeader(brand);
    const result=await call();
    assert.equal(result.status,200);
    assert.equal(result.headers.get("content-type"),"image/webp");
    assert.equal(result.headers.get("cache-control"),"private, no-store");
    assert.equal(result.headers.get("cross-origin-resource-policy"),"same-origin");
    assert.deepEqual(new Uint8Array(await result.arrayBuffer()),webp);
  }
  mime="image/heic"; source=heifHeader("avif");
  assert.equal((await call()).status,415);
  source=heifHeader("mp42");
  assert.equal((await call()).status,415);
  source=heifHeader(); source[3]=255;
  assert.equal((await call()).status,415);
  mime="image/jpeg"; source=jpeg;
  assert.equal((await call()).status,415);
  mime="image/heic"; source=heifHeader(); sourceStatus=404;
  assert.equal((await call()).status,404);
  sourceStatus=200; source=new Uint8Array(25*1024*1024+1);
  assert.equal((await call()).status,413);
  assert.equal(transforms,2);
  assert.equal(f.bucket.serial,untouched);
});

test("approved HEIC photo can enter the existing presentation, preserving original source digest and private WebP output",async()=>{
  const f=await fixture();
  const source=heifHeader(), row=f.rows[0];
  row.uploads[0].content_type="image/heic";
  row.uploads[0].sha256=await hash(source);
  await f.saveRow(row);
  const oldFetch=f.env.ADMIN.fetch;
  f.env.ADMIN.fetch=async request=>new URL(request.url).pathname.endsWith("/APP-FIRST/media/1")
    ? new Response(source,{headers:{"content-type":"image/heic"}}) : oldFetch(request);
  const approved=await create(f,{candidates:f.specs.slice(0,1),participants:f.participants.slice(0,1)});
  const view=await viewFor(f,approved.links[0]);
  assert.equal(view.models.length,1);
  const image=await f.participant(approved.links[0].id,approved.links[0].token,"media/"+view.models[0].photos[0].id);
  assert.equal(image.status,200);
  assert.equal(image.headers.get("content-type"),"image/webp");
  assert.deepEqual(new Uint8Array(await image.arrayBuffer()),webp);
  const original=f.rows[0].uploads[0];
  assert.equal(original.sha256,await hash(source));
  assert.equal(original.content_type,"image/heic");
});

test("HEIF presentation rechecks source digest, file type and consent on every read", async () => {
  const f=await fixture(); bindOwnerRequest(f);
  const source=heifHeader("mif1"), row=f.rows[0];
  Object.assign(row.uploads[0],{content_type:"image/heif",sha256:await hash(source)});
  await f.saveRow(row);
  const oldFetch=f.env.ADMIN.fetch;
  f.env.ADMIN.fetch=async request=>new URL(request.url).pathname.endsWith("/APP-FIRST/media/1")
    ? new Response(source,{headers:{"content-type":"image/heif"}}) : oldFetch(request);
  const approved=await create(f,{candidates:[f.specs[0]],participants:[f.participants[0]]});
  const link=approved.links[0],view=await viewFor(f,link);
  assert.equal(view.models.length,1);
  for(const change of [
    r=>{r.uploads[0].sha256="f".repeat(64)},
    r=>{r.uploads[0].content_type="video/mp4"},
    r=>{r.applicant.share_profile_consent=false},
  ]){
    const changed=structuredClone(row); change(changed); await f.saveRow(changed);
    const result=await jsonResponse(await f.participant(link.id,link.token,"view"),409);
    assert.equal(result.error,"source_review_required");
    assert.equal((await f.participant(link.id,link.token,"media/"+view.models[0].photos[0].id)).status,409);
  }
  assert.equal(f.finalizationAuthority.requests.length,0);
});
