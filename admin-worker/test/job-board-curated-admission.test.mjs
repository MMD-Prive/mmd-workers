import test from 'node:test';
import { sendJobBoardLineTest } from '../src/job-board-owner-publish.js';
import { handleJobBoardModelLine, JOB_BOARD_MODEL_LINE_PATH } from '../../events-worker/src/job-board-model-line.js';
import assert from 'node:assert/strict';
import { handleJobBoardCuratedAdmission as handle, drainCuratedReleaseNotices } from '../src/job-board-curated-admission.js';
import { ModelActivationCoordinator } from '../src/model-first-time-activation.js';
import { handlePublicModelApplicationReviewRequest as review, PUBLIC_MODEL_REVIEW_FIELDS as F, PUBLIC_MODEL_ASSET_FIELDS as A } from '../src/public-model-application-review.js';
import { notificationDigest } from '../../shared/payment-notification-outbox.mjs';
import { handlePublicJobBoardV2Request, createJobRecord } from '../../public-access-worker/src/public-job-board-v2.js';

const JOB = 'JOB-CURATED-TEST';
const APP = 'APP-CURATED-TEST';
const FINAL = 'a'.repeat(32);
const PRESENTATION = 'b'.repeat(32);
const EXISTING_MODEL = 'rec00000000000009';
const LINE = `U${'a'.repeat(32)}`;
const TABLE = 'tblwUa8ySWln8OfaJ';
const ASSETS = 'tblEhg3dsFzPERpNQ';
// PublicModelAssets.kind single-select choices observed in Airtable on 2026-12-15.
const ASSET_KIND_CHOICES = new Set(['photo', 'document', 'video']);
const clone = value => JSON.parse(JSON.stringify(value));
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });

function bucket() {
  const items = new Map(); let revision = 0, writes = 0;
  const bytes = value => typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value);
  return { items, get writes() { return writes; },
    async get(key) {
      const item = items.get(key); if (!item) return null;
      const data = item.bytes.slice();
      return { key, size: data.byteLength, etag: item.etag, httpMetadata: item.httpMetadata, customMetadata: item.customMetadata,
        text: async () => new TextDecoder().decode(data), arrayBuffer: async () => data.buffer, body: data };
    },
    async put(key, value, options = {}) {
      const old = items.get(key);
      if (options.onlyIf?.etagDoesNotMatch === '*' && old || options.onlyIf?.etagMatches && old?.etag !== options.onlyIf.etagMatches) return null;
      const item = { bytes: bytes(value), etag: `etag-${++revision}`, httpMetadata: options.httpMetadata || {}, customMetadata: options.customMetadata || {} };
      items.set(key, item); writes++; return { etag: item.etag };
    },
    async delete(key) { items.delete(key); },
    async list({ prefix = '', limit = 100 } = {}) { return { objects: [...items.keys()].filter(key => key.startsWith(prefix)).slice(0, limit).map(key => ({ key })), truncated: false }; },
  };
}

async function fixture({ verified = false, clip = false, compcard = false } = {}) {
  const sourceBucket = bucket(), targetBucket = bucket();
  const transfer = `jbc_${(await notificationDigest(`${JOB}:${APP}`)).slice(0, 32)}`;
  const id = `pma_jb_${transfer.slice(4)}`;
  const original = { schema: 'mmd_public_job_board_v2.application', job_id: JOB, application_ref: APP, submission_status: 'submitted', workflow_status: 'candidate_pending_owner',
    created_at: new Date(Date.now() - 60000).toISOString(), applicant: { nickname: 'Niran', phone: '0812345678', line_id: 'unverified-alias', share_profile_consent: true, age: 25, height_cm: 180, weight_kg: 75, area: 'สาทร', work_scope: 'งานอีเวนต์' },
    identity: { identity_class: verified ? 'VERIFIED_LINE_MODEL' : 'UNVERIFIED_CANDIDATE', verified_model_record_id: verified ? EXISTING_MODEL : null }, uploads: [] };
  for (const [slot, contentType, ext, data] of [[1, 'image/jpeg', 'jpg', new Uint8Array([255, 216, 255, 32, 42])],
    ...(clip ? [[9, 'video/mp4', 'mp4', new Uint8Array([0, 0, 0, 20, 102, 116, 121, 112])]] : []),
    ...(compcard ? [[10, 'image/jpeg', 'jpg', new Uint8Array([255, 216, 255, 51, 61])]] : [])]) {
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(x => x.toString(16).padStart(2, '0')).join('');
    const key = `public-job-board/v2/private-media/${JOB}/${APP}/${slot}.${ext}`;
    await sourceBucket.put(key, data, { httpMetadata: { contentType } });
    original.uploads.push({ slot, key, kind: slot === 9 ? 'clip' : slot === 10 ? 'document' : 'photo', bytes: data.length, content_type: contentType, sha256: hash });
  }
  const proof = { schema: 'mmd_job_board_curated_finalization_v1', presentation_id: PRESENTATION, finalization_id: FINAL, finalized_at: new Date().toISOString(), selected: [],
    released: [{ job_id: JOB, application_ref: APP }], source_candidates: [{ job_id: JOB, application_ref: APP, photos: [{ slot: 1, sha256: original.uploads[0].sha256 }] }] };
  const prefill = { schema: 'mmd_job_board_curated_prefill_v1', transfer_id: transfer, job_id: JOB, application_ref: APP,
    job_title: 'งานอีเวนต์ทดสอบ', job_date: '2026-12-18', job_time: '18:00–20:00',
    source: { presentation_id: PRESENTATION, finalization_id: FINAL, finalized_at: proof.finalized_at }, profile: clone(original.applicant), identity: clone(original.identity), uploads: clone(original.uploads),
    review: { status: 'shortlisted', repeat_review_required: false }, continuation: { url: `https://sigil.mmdbkk.com/public/api/jobs/curated/${transfer}?token=private-invite`, expires_at: new Date(Date.now() + 86400000).toISOString() } };
  const seed = async () => {
    await sourceBucket.put(`public-job-board/v2/applications/${JOB}/${APP}.json`, JSON.stringify(original));
    await sourceBucket.put(`public-job-board/v2/curated-finalizations/${FINAL}.json`, JSON.stringify(proof));
    await sourceBucket.put(`public-job-board/v2/curated-prefills/${transfer}.json`, JSON.stringify(prefill));
  };
  await seed();
  const tables = new Map([[TABLE, new Map()], [ASSETS, new Map()], ['Models', new Map()]]);
  if (verified) tables.get('Models').set(EXISTING_MODEL, { id: EXISTING_MODEL, fields: { working_name: 'Existing Niran', model_record_id: 'mdl_existing_verified', line_user_id: LINE } });
  let record = 20, modelCreates = 0, patches = 0;
  const push = [];
  const responseQueue = [];
  const airtableFetch = async (value, init = {}) => {
    const url = new URL(String(value)), method = init.method || 'GET';
    assert.equal(url.hostname, 'api.airtable.com');
    const parts = url.pathname.split('/').filter(Boolean), table = tables.get(decodeURIComponent(parts[2])), recordId = parts[3];
    assert.ok(table, `Unexpected table ${parts[2]}`);
    if (method === 'POST') {
      const input = JSON.parse(init.body); assert.equal(input.typecast, false);
      const fields = clone(input.records[0].fields);
      if (parts[2] === ASSETS && !ASSET_KIND_CHOICES.has(fields[A.kind])) return json({ error: { type: 'INVALID_MULTIPLE_CHOICE_OPTIONS' } }, 422);
      if (parts[2] === 'Models') { modelCreates++; fields.model_record_id = fields.fldVWbT0gsSe0hn7Q; fields.working_name = fields.fldShiT60bmCxFxRu; }
      const row = { id: `rec${String(record++).padStart(14, '0')}`, fields }; table.set(row.id, row);
      return json({ records: [clone(row)] }, 201);
    }
    if (method === 'PATCH') { patches++; const row = table.get(recordId); assert.ok(row); Object.assign(row.fields, clone(JSON.parse(init.body).fields)); return json(clone(row)); }
    if (recordId) return table.has(recordId) ? json(clone(table.get(recordId))) : json({ error: 'not_found' }, 404);
    const formula = url.searchParams.get('filterByFormula'), match = formula?.match(/^\{([^}]+)\}='([^']+)'$/);
    const field = match?.[1] === 'application_id' ? (parts[2] === ASSETS ? A.applicationId : F.applicationId) : match?.[1] === 'asset_id' ? A.assetId : match?.[1];
    return json({ records: [...table.values()].filter(row => !match || row.fields[field] === match[2]).map(clone) });
  };
  const env = { AIRTABLE_API_KEY: 'test-only', AIRTABLE_BASE_ID: 'appsV1ILPRfIjkaYg', AIRTABLE_FETCH: airtableFetch,
    JOB_BOARD_COMPCARDS: sourceBucket, PUBLIC_MODEL_UPLOADS_R2: targetBucket, MODEL_LINE_CHANNEL_ACCESS_TOKEN: 'test-model-channel' };
  const coordinators = new Map();
  env.MODEL_ACTIVATION_COORDINATOR = { idFromName: name => name, get(name) {
    if (!coordinators.has(name)) {
      const data = new Map(); let tail = Promise.resolve();
      const state = { storage: { get: async key => data.has(key) ? clone(data.get(key)) : undefined, put: async (key, value) => { data.set(key, clone(value)); } },
        blockConcurrencyWhile(fn) { const promise = tail.then(fn); tail = promise.catch(() => {}); return promise; } };
      coordinators.set(name, new ModelActivationCoordinator(state, env));
    }
    return { fetch: (url, init) => coordinators.get(name).fetch(new Request(url, init)) };
  } };
  const fetcher = async (value, init = {}) => {
    if (String(value).startsWith('https://api.airtable.com/')) return airtableFetch(value, init);
    assert.equal(String(value), 'https://api.line.me/v2/bot/message/push');
    push.push({ ...clone(JSON.parse(init.body)), retryKey: new Headers(init.headers).get('x-line-retry-key') });
    return responseQueue.shift() || json({ ok: true });
  };
  return { env, sourceBucket, targetBucket, original, proof, prefill, tables, transfer, id, seed, push, responseQueue, fetcher,
    get modelCreates() { return modelCreates; }, get patches() { return patches; }, get application() { return [...tables.get(TABLE).values()][0]; } };
}

function request(f, action = 'prepare', extra = {}, { host = 'model-auth.internal', caller = 'public-access-worker' } = {}) {
  return new Request(`https://${host}/__internal/job-board/curated-admission`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-service-caller': caller },
    body: JSON.stringify({ action, transfer_id: f.transfer, finalization_id: FINAL, ...extra }) });
}
async function withFetch(f, fn) { const original = globalThis.fetch; globalThis.fetch = f.fetcher; try { await fn(); } finally { globalThis.fetch = original; } }

test('only the exact service action and server-owned references can start admission', async () => {
  const f = await fixture();
  for (const options of [{ host: 'mmdbkk.com' }, { caller: 'browser' }]) assert.equal((await handle(request(f, 'prepare', {}, options), f.env)).status, 403);
  assert.equal((await handle(request(f, 'prepare', { profile: { nickname: 'spoof' } }), f.env)).status, 400);
  assert.equal((await handle(request(f, 'notify_release', { to: LINE }), f.env)).status, 400);
  assert.equal(f.tables.get(TABLE).size, 0);
});

test('concurrent retries reuse one accepted application and stable model, with verified private R2 assets available in existing review', async () => {
  const f = await fixture({ clip: true });
  await withFetch(f, async () => {
    const responses = await Promise.all([handle(request(f), f.env), handle(request(f), f.env)]);
    const data = await Promise.all(responses.map(response => response.json()));
    assert.ok(data.every(row => row.ok), JSON.stringify(data));
    assert.equal(data[0].application_id, f.id); assert.equal(data[0].model_record_id, data[1].model_record_id);
    assert.ok(data.every(row => row.admission_round === 'R2'));
    assert.equal(data[0].model_id, `mdl_pub_app_jb_${f.transfer.slice(4)}`);
    assert.equal(f.modelCreates, 1); assert.equal(f.tables.get(TABLE).size, 1); assert.equal(f.tables.get(ASSETS).size, 2);
    assert.equal(f.targetBucket.writes, 2);
    assert.equal(f.application.fields[F.reviewStatus], 'accepted'); assert.equal(f.application.fields[F.intakeStatus], 'approved');
    assert.equal(f.application.fields[F.publicProfileApproved], undefined); assert.equal(f.application.fields[F.approvedRoles], undefined);
    assert.equal(f.application.fields.fldUMJEUVK3GNmomA, false);
    assert.equal(f.application.fields[F.lineId], 'unverified-alias');
    const model = [...f.tables.get('Models').values()][0]; assert.equal(model.fields.line_user_id, undefined);
    const payload = JSON.parse(f.application.fields[F.payloadJson]); assert.equal(payload.admission_round, 'R2'); assert.equal(payload.shortlist_review.repeat_review_required, false); assert.equal(payload.phone, undefined);
    const assets = [...f.tables.get(ASSETS).values()];
    assert.equal(assets.find(a => a.fields[A.kind] === 'photo').fields[A.reviewStatus], 'approved');
    assert.equal(assets.find(a => a.fields[A.kind] === 'video').fields[A.reviewStatus], 'pending_review');
    const asset = assets[0];
    const rendered = await review(new Request(`https://mmdbkk.com/v1/admin/model-applications/${f.id}/assets/${asset.fields[A.assetId]}`), f.env, { id: 'per', role: 'owner' });
    assert.equal(rendered.status, 200); assert.match(rendered.headers.get('cache-control'), /private/);
    assert.deepEqual(new Uint8Array(await rendered.arrayBuffer()), new Uint8Array([255, 216, 255, 32, 42]));
    assert.equal(f.push.length, 0);
  });
});

test('a partial photo/clip transfer resumes with the live asset kinds and no duplicate media, application or model', async () => {
  const f = await fixture({ clip: true, compcard: true });
  // Reproduce the interrupted transfer: both binaries exist, but only the photo has an asset row.
  for (const upload of f.original.uploads.filter(upload => upload.slot !== 10)) {
    const ext = upload.slot === 9 ? 'mp4' : 'jpg';
    const key = `public-model/v1/job-board/${f.transfer}/${upload.slot}-${upload.sha256}.${ext}`;
    const source = await f.sourceBucket.get(upload.key);
    await f.targetBucket.put(key, await source.arrayBuffer(), { httpMetadata: { contentType: upload.content_type } });
    if (upload.slot === 1) f.tables.get(ASSETS).set('rec00000000000019', { id: 'rec00000000000019', fields: {
      [A.assetId]: `pmua_jb_${(await notificationDigest(`${f.transfer}:1`)).slice(0, 32)}`, [A.applicationId]: f.id,
      [A.kind]: 'photo', [A.role]: 'other_photo', [A.objectKey]: key, [A.contentType]: upload.content_type,
      [A.fileSize]: upload.bytes, [A.bucket]: 'mmd-private-public-model-uploads', [A.uploadStatus]: 'attached', [A.reviewStatus]: 'approved',
    } });
  }
  assert.equal(f.targetBucket.writes, 2); assert.equal(f.tables.get(TABLE).size, 0);
  await withFetch(f, async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await handle(request(f), f.env), result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      assert.equal(result.application_id, f.id); assert.equal(result.admission_round, 'R2');
      assert.equal(f.tables.get(TABLE).size, 1); assert.equal(f.modelCreates, 1);
      assert.equal(f.tables.get(ASSETS).size, 3); assert.equal(f.targetBucket.writes, 3);
    }
    const assets = [...f.tables.get(ASSETS).values()];
    assert.deepEqual(assets.map(asset => asset.fields[A.kind]).sort(), ['document', 'photo', 'video']);
    const video = assets.find(asset => asset.fields[A.kind] === 'video');
    assert.equal(video.fields[A.role], 'other_clip'); assert.equal(video.fields[A.reviewStatus], 'pending_review');
    assert.equal(f.original.uploads.find(upload => upload.slot === 9).kind, 'clip');
    assert.equal(f.prefill.uploads.find(upload => upload.slot === 9).kind, 'clip');
    const rendered = await review(new Request(`https://mmdbkk.com/v1/admin/model-applications/${f.id}/assets/${video.fields[A.assetId]}`), f.env, { id: 'per', role: 'owner' });
    assert.equal(rendered.status, 200); assert.equal(rendered.headers.get('content-type'), 'video/mp4');
    assert.match(rendered.headers.get('cache-control'), /private/);
    const source = await f.sourceBucket.get(f.original.uploads.find(upload => upload.slot === 9).key);
    assert.deepEqual(new Uint8Array(await rendered.arrayBuffer()), new Uint8Array(await source.arrayBuffer()));
    assert.equal(f.push.length, 0);
  });
});

test('selected candidates, private contacts, missing consent and changed shortlist proof cannot obtain accepted intake', async () => {
  const variants = [
    f => { f.proof.selected = [{ job_id: JOB, application_ref: APP }]; },
    f => { f.original.application_kind = 'direct_contact'; },
    f => { f.original.applicant.share_profile_consent = false; },
    f => { f.original.submission_status = 'draft'; },
    f => { f.original.workflow_status = 'owner_rejected'; },
    f => { f.proof.source_candidates[0].photos[0].sha256 = '0'.repeat(64); },
    f => { f.prefill.profile.phone = '0899999999'; },
    f => { f.prefill.uploads[0].key = 'public-model/another-person.jpg'; },
  ];
  for (const alter of variants) {
    const f = await fixture(); alter(f); await f.seed();
    const response = await handle(request(f), f.env);
    assert.equal(response.status, 409); assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.modelCreates, 0);
  }
});

test('source byte changes fail before creating a model or accepted application', async () => {
  const f = await fixture();
  await f.sourceBucket.put(f.original.uploads[0].key, new Uint8Array([255, 216, 255, 33, 42]), { httpMetadata: { contentType: 'image/jpeg' } });
  const response = await handle(request(f), f.env);
  assert.equal((await response.json()).error, 'curated_media_changed');
  assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.modelCreates, 0); assert.equal(f.targetBucket.items.size, 0);
});

test('authoritatively linked source reuses its model, and subsequent owner rejection is never reset', async () => {
  const f = await fixture({ verified: true });
  await withFetch(f, async () => {
    const result = await (await handle(request(f), f.env)).json();
    assert.equal(result.model_record_id, EXISTING_MODEL); assert.equal(result.model_id, 'mdl_existing_verified'); assert.equal(f.modelCreates, 0);
    assert.deepEqual(f.application.fields[F.canonicalModel], [EXISTING_MODEL]); assert.equal(f.application.fields[F.handoffStatus], 'linked');
    f.application.fields[F.intakeStatus] = 'rejected'; f.application.fields[F.reviewStatus] = 'rejected';
    assert.equal((await handle(request(f), f.env)).status, 409);
    assert.equal(f.application.fields[F.intakeStatus], 'rejected');
  });
});

test('continuation persists extras and explicit future consent idempotently without resetting review, roles or public consent', async () => {
  const f = await fixture();
  await withFetch(f, async () => {
    assert.equal((await handle(request(f), f.env)).status, 200);
    f.application.fields[F.approvedRoles] = ['creative_companion']; f.application.fields[F.publicProfileApproved] = false;
    const input = { operation_id: 'continue-operation-001', extras: { occupation: 'นักศึกษา', work_scope: 'งานอีเวนต์ช่วงเย็น', note: '<private note>' }, future_matching_consent: true };
    const responses = await Promise.all([handle(request(f, 'complete', input), f.env), handle(request(f, 'complete', input), f.env)]);
    assert.ok(responses.every(row => row.status === 200));
    const payload = JSON.parse(f.application.fields[F.payloadJson]);
    assert.equal(payload.admission_round, 'R2');
    assert.equal(payload.curated_continuation.extras.note, '<private note>'); assert.equal(payload.curated_continuation.future_matching_consent, true);
    assert.equal(f.application.fields[F.occupation], 'นักศึกษา'); assert.equal(f.application.fields[F.reviewStatus], 'accepted');
    assert.deepEqual(f.application.fields[F.approvedRoles], ['creative_companion']); assert.equal(f.application.fields[F.publicProfileApproved], false);
    assert.equal(f.application.fields.fldsD2K6T1UGyggvp, 'not_granted');
    const patches = f.patches;
    const replay = await handle(request(f, 'complete', { ...input, future_matching_consent: false }), f.env);
    assert.equal((await replay.json()).error, 'curated_operation_conflict'); assert.equal(f.patches, patches);
    const updated = await handle(request(f, 'complete', { ...input, operation_id: 'continue-operation-002', future_matching_consent: false }), f.env);
    assert.equal(updated.status, 200); assert.equal(JSON.parse(f.application.fields[F.payloadJson]).curated_continuation.future_matching_consent, false);
  });
});

test('unverified aliases never trigger LINE; a verified model gets one immediate release and invitation without admission work', async () => {
  const unverified = await fixture();
  const unavailable = await (await handle(request(unverified, 'notify_release'), unverified.env)).json();
  assert.equal(unavailable.delivery, 'contact_unverified'); assert.equal(unverified.push.length, 0);
  const f = await fixture({ verified: true });
  await withFetch(f, async () => {
    const responses = await Promise.all([handle(request(f, 'notify_release'), f.env), handle(request(f, 'notify_release'), f.env)]);
    assert.ok((await Promise.all(responses.map(response => response.json()))).every(data => data.delivery === 'sent'));
    assert.equal(f.push.length, 1); assert.equal(f.push[0].to, LINE); assert.match(f.push[0].retryKey, /^[a-f0-9-]{36}$/);
    assert.match(f.push[0].messages[0].text, /ไม่ต้องกันคิว/); assert.ok(f.push[0].messages[0].text.includes(f.prefill.continuation.url));
    assert.ok(f.push[0].messages[0].text.includes(`งาน «${f.prefill.job_title}» · ${f.prefill.job_date} ${f.prefill.job_time}`));
    assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.targetBucket.items.size, 0); assert.equal(f.modelCreates, 0);
  });
});

test('LINE retry uses the same idempotency key and a changed recipient stops queued delivery', async () => {
  const f = await fixture({ verified: true });
  f.responseQueue.push(json({ error: 'unavailable' }, 503), json({ error: 'already_accepted' }, 409, { 'x-line-accepted-request-id': 'existing-request' }));
  await withFetch(f, async () => {
    assert.equal((await (await handle(request(f, 'notify_release'), f.env)).json()).delivery, 'pending');
    const result = await drainCuratedReleaseNotices(f.env, Date.now() + 61000);
    assert.equal(result.delivered, 1); assert.equal(f.push.length, 2); assert.equal(f.push[0].retryKey, f.push[1].retryKey);
    assert.equal((await (await handle(request(f, 'notify_release'), f.env)).json()).delivery, 'sent'); assert.equal(f.push.length, 2);
  });
  const changed = await fixture({ verified: true }); changed.responseQueue.push(json({ error: 'unavailable' }, 503));
  await withFetch(changed, async () => {
    await handle(request(changed, 'notify_release'), changed.env);
    changed.tables.get('Models').get(EXISTING_MODEL).fields.line_user_id = `U${'b'.repeat(32)}`;
    const result = await drainCuratedReleaseNotices(changed.env, Date.now() + 61000);
    assert.equal(result.manual_review, 1); assert.equal(changed.push.length, 1);
    const terminal = await (await handle(request(changed, 'notify_release'), changed.env)).json();
    assert.equal(terminal.delivery, 'manual_review'); assert.equal(terminal.reason, 'curated_recipient_changed');
  });
  const expired = await fixture({ verified: true }); expired.responseQueue.push(json({ error: 'unavailable' }, 503));
  await withFetch(expired, async () => {
    await handle(request(expired, 'notify_release'), expired.env);
    assert.equal((await drainCuratedReleaseNotices(expired.env, Date.now() + 24 * 3600000)).manual_review, 1);
    const terminal = await (await handle(request(expired, 'notify_release'), expired.env)).json();
    assert.equal(terminal.delivery, 'manual_review'); assert.equal(terminal.manual_followup_required, true); assert.equal(expired.push.length, 1);
  });
});

test('a later Final may notify the same released source while admission stays bound to its first proof', async () => {
  const f = await fixture({ verified: true }), laterId = 'c'.repeat(32);
  const later = { ...clone(f.proof), finalization_id: laterId, presentation_id: 'd'.repeat(32) };
  await f.sourceBucket.put(`public-job-board/v2/curated-finalizations/${laterId}.json`, JSON.stringify(later));
  await withFetch(f, async () => {
    const response = await handle(request(f, 'notify_release', { finalization_id: laterId }), f.env);
    assert.equal((await response.json()).delivery, 'sent'); assert.equal(f.push.length, 1);
    assert.equal((await handle(request(f, 'prepare', { finalization_id: laterId }), f.env)).status, 409);
    f.proof.released = []; f.proof.selected = [{ job_id: JOB, application_ref: APP }]; await f.seed();
    assert.equal((await handle(request(f, 'notify_release', { finalization_id: laterId }), f.env)).status, 409);
    assert.equal(f.push.length, 1, 'first source provenance must still authorize reuse');
  });
});

test('reserved system working names cannot create a new canonical identity, while shared nicknames never merge identities', async () => {
  const f = await fixture(); f.original.applicant.nickname = 'GWs-123'; f.prefill.profile.nickname = 'GWs-123'; await f.seed();
  assert.equal((await (await handle(request(f), f.env)).json()).error, 'reserved_working_name');
  assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.modelCreates, 0);
  const other = await fixture(); other.tables.get('Models').set(EXISTING_MODEL, { id: EXISTING_MODEL, fields: { working_name: 'Niran', model_record_id: 'some-other-source', line_user_id: LINE } });
  await withFetch(other, async () => {
    const result = await (await handle(request(other), other.env)).json();
    assert.equal(result.ok, true); assert.notEqual(result.model_record_id, EXISTING_MODEL); assert.equal(other.modelCreates, 1);
    assert.equal([...other.tables.get('Models').values()].find(row => row.id === result.model_record_id).fields.line_user_id, undefined);
  });
});

test('real Final → admission → continuation keeps DTOs aligned, releases before media finishes, and accepts free-text availability', async () => {
  const f = await fixture({ verified: true });
  f.original.applicant.available_at = '2026-12-18T18:00+07:00';
  await f.sourceBucket.put(`public-job-board/v2/applications/${JOB}/${APP}.json`, JSON.stringify(f.original));
  await f.sourceBucket.delete(`public-job-board/v2/curated-prefills/${f.transfer}.json`);
  await f.sourceBucket.delete(`public-job-board/v2/curated-finalizations/${FINAL}.json`);
  const job = createJobRecord({ id: JOB, status: 'published', world: 'public', listing_kind: 'recruitment', title: 'งานอีเวนต์ทดสอบ', brief: 'งานอีเวนต์ทดสอบ', date: '2026-12-18', time: '18:00–20:00' });
  await f.sourceBucket.put(`public-job-board/v2/jobs/${JOB}.json`, JSON.stringify(job));
  const chosenRef = { job_id: JOB, application_ref: 'APP-SELECTED-OTHER' };
  const chosen = { ...clone(f.original), ...chosenRef };
  chosen.identity = { identity_class: 'UNVERIFIED_CANDIDATE', verified_model_record_id: null };
  chosen.uploads[0].key = `public-job-board/v2/private-media/${JOB}/${chosenRef.application_ref}/1.jpg`;
  await f.sourceBucket.put(`public-job-board/v2/applications/${JOB}/${chosenRef.application_ref}.json`, JSON.stringify(chosen));
  const { schema, ...proof } = clone(f.proof);
  proof.selected = [chosenRef];
  proof.source_candidates.push({ ...chosenRef, photos: [{ slot: 1, sha256: chosen.uploads[0].sha256 }] });
  const env = { PUBLIC_ACCESS_EVIDENCE: f.sourceBucket, PUBLIC_JOB_BOARD_SIGNING_SECRET: 'local-test-signing-secret-32-characters', ALLOWED_ORIGINS: 'https://sigil.mmdbkk.com',
    PARTNER_SHORTLIST: { fetch: async request => {
      assert.deepEqual(await request.json(), { presentation_id: PRESENTATION, finalization_id: FINAL });
      return json({ ok: true, finalization: proof });
    } }, MODEL_AUTH: { fetch: request => handle(request, f.env) } };
  let unlock, copied, sent, finished = false;
  const held = new Promise(resolve => { unlock = resolve; });
  const copying = new Promise(resolve => { copied = resolve; });
  const delivered = new Promise(resolve => { sent = resolve; });
  const originalPut = f.targetBucket.put.bind(f.targetBucket);
  f.targetBucket.put = async (...args) => { copied(); await held; return originalPut(...args); };
  const fetcher = f.fetcher;
  f.fetcher = async (url, init) => { const response = await fetcher(url, init); if (String(url).includes('api.line.me')) sent(); return response; };
  await withFetch(f, async () => {
    const finalizeRequest = () => new Request('https://public-job-board.internal/__internal/job-board/curated-finalize', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-service-caller': 'partner-shortlist-worker' }, body: JSON.stringify(proof),
    });
    const finalization = handlePublicJobBoardV2Request(finalizeRequest(), env).then(response => { finished = true; return response; });
    let timer;
    try {
      await Promise.race([Promise.all([copying, delivered]), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('release waited for media')), 2000); })]);
      assert.equal(finished, false); assert.equal(f.push.length, 1); assert.equal(f.tables.get(TABLE).size, 0);
    } finally { clearTimeout(timer); unlock(); }
    const response = await finalization;
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).released_count, 1);
    const stored = JSON.parse(await (await f.sourceBucket.get(`public-job-board/v2/curated-prefills/${f.transfer}.json`)).text());
    assert.ok(f.push[0].messages[0].text.includes(`งาน «${stored.job_title}» · 2026-12-18 18:00–20:00`));
    const invite = new URL(stored.continuation.url);
    const headers = { authorization: `Bearer ${new URLSearchParams(invite.hash.slice(1)).get('t')}`, origin: 'https://sigil.mmdbkk.com', 'content-type': 'application/json' };
    const call = (path, init = {}) => handlePublicJobBoardV2Request(new Request(`${invite.origin}${invite.pathname}${path}`, { headers, ...init }), env);
    const dataResponse = await call('/data'); assert.equal(dataResponse.status, 200);
    const data = await dataResponse.json(); assert.equal(data.profile.nickname, 'Niran'); assert.equal(data.model_id, 'mdl_existing_verified');
    const completion = { operation_id: 'cross-worker-complete-001', future_matching_consent: true, extras: {
      occupation: 'นักศึกษา', work_scope: 'งานอีเวนต์', available_at: 'วันศุกร์หลัง 18:00', note: 'คุยรายละเอียดเพิ่มเติมได้ครับ',
    } };
    const completed = await call('/complete', { method: 'POST', body: JSON.stringify(completion) });
    assert.equal(completed.status, 200, await completed.clone().text()); assert.equal((await completed.json()).completion.state, 'completed');
    assert.equal((await call('/complete', { method: 'POST', body: JSON.stringify(completion) })).status, 200);
    const payload = JSON.parse(f.application.fields[F.payloadJson]);
    assert.equal(payload.curated_continuation.extras.available_at, 'วันศุกร์หลัง 18:00');
    assert.equal(payload.available_at, '2026-12-18T18:00+07:00');
    assert.equal(f.application.fields[F.reviewStatus], 'accepted'); assert.equal(f.tables.get(TABLE).size, 1);
    assert.equal(f.application.fields[F.publicProfileApproved], undefined); assert.equal(f.application.fields[F.approvedRoles], undefined);
    const chosenTransfer = `jbc_${(await notificationDigest(`${JOB}:${chosenRef.application_ref}`)).slice(0, 32)}`;
    assert.equal(await f.sourceBucket.get(`public-job-board/v2/curated-prefills/${chosenTransfer}.json`), null);
    assert.equal((await handlePublicJobBoardV2Request(finalizeRequest(), env)).status, 200); assert.equal(f.push.length, 1);
  });
});

test('selected canonical identity or duplicate verified LINE suppresses release; retry rechecks selection without alias inference', async () => {
  const selectedRef = { job_id: JOB, application_ref: 'APP-SELECTED-IDENTITY' };
  const OTHER_MODEL = 'rec00000000000008';
  const select = async (f, modelId) => {
    const selected = { ...clone(f.original), ...selectedRef, identity: { identity_class: 'VERIFIED_LINE_MODEL', verified_model_record_id: modelId } };
    f.proof.selected = [selectedRef]; f.proof.source_candidates.push({ ...selectedRef, photos: [{ slot: 1, sha256: selected.uploads[0].sha256 }] });
    await f.seed(); await f.sourceBucket.put(`public-job-board/v2/applications/${JOB}/${selectedRef.application_ref}.json`, JSON.stringify(selected));
  };
  for (const modelId of [EXISTING_MODEL, OTHER_MODEL]) {
    const f = await fixture({ verified: true });
    if (modelId === OTHER_MODEL) f.tables.get('Models').set(OTHER_MODEL, { id: OTHER_MODEL, fields: { model_record_id: 'other-source', line_user_id: LINE } });
    await select(f, modelId);
    await withFetch(f, async () => {
      const result = await (await handle(request(f, 'notify_release'), f.env)).json();
      assert.equal(result.delivery, 'selected_in_final'); assert.equal(f.push.length, 0);
      assert.equal([...f.sourceBucket.items.keys()].some(key => key.startsWith('payment-notifications/v1/job-board-curated-release/')), false);
    });
  }
  const f = await fixture({ verified: true });
  f.tables.get('Models').set(OTHER_MODEL, { id: OTHER_MODEL, fields: { model_record_id: 'other-source', line_user_id: `U${'b'.repeat(32)}` } });
  await select(f, OTHER_MODEL); f.responseQueue.push(json({ error: 'unavailable' }, 503));
  await withFetch(f, async () => {
    assert.equal((await (await handle(request(f, 'notify_release'), f.env)).json()).delivery, 'pending');
    f.tables.get('Models').get(OTHER_MODEL).fields.line_user_id = LINE;
    const drained = await drainCuratedReleaseNotices(f.env, Date.now() + 61000);
    assert.equal(drained.delivered, 1); assert.equal(f.push.length, 1, 'terminal suppression performs no second network send');
    const terminal = JSON.parse(await (await f.sourceBucket.get([...f.sourceBucket.items.keys()].find(key => key.includes('/receipts/')))).text());
    assert.deepEqual(terminal.result, { delivery: 'selected_in_final', suppressed: true });
    assert.equal((await (await handle(request(f, 'notify_release'), f.env)).json()).delivery, 'selected_in_final');
  });
});

test('existing owner review shows supplemental answers and declined consent with escaped text only', async () => {
  const f = await fixture();
  await withFetch(f, async () => {
    assert.equal((await handle(request(f), f.env)).status, 200);
    const input = { operation_id: 'owner-visible-operation-001', future_matching_consent: false,
      extras: { occupation: 'นักศึกษา', work_scope: 'งานอีเวนต์', available_at: 'วันศุกร์หลัง 18:00', note: '<img src=x onerror=alert(1)>' } };
    assert.equal((await handle(request(f, 'complete', input), f.env)).status, 200);
    const response = await review(new Request(`https://mmdbkk.com/v1/admin/model-applications/${f.id}`), f.env, { id: 'per', role: 'owner' });
    const data = (await response.json()).application;
    assert.equal(data.admission_round, 'R2');
    assert.equal(data.curated_continuation.future_matching_consent, false);
    assert.deepEqual(data.curated_continuation.extras, input.extras);
    assert.equal(data.curated_continuation.operation_hash, undefined); assert.equal(data.curated_continuation.operation_id, undefined);
    const page = await (await review(new Request('https://mmdbkk.com/internal/admin/model-applications'))).text();
    const { Script, createContext } = await import('node:vm');
    const context = createContext({ document: { querySelector: () => ({}) }, location: { href: 'https://mmdbkk.com/internal/admin/model-applications' }, URL,
      fetch: async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: 'fixture' }) }), fixture: data });
    await new Script(page.split('<script>')[1].split('</script>')[0]).runInContext(context);
    const markup = new Script('curatedContinuation(fixture)').runInContext(context);
    assert.match(markup, /Curated · R2 · ผ่านคัดรอบแรกแล้ว/); assert.match(markup, /ไม่ต้องตรวจใบสมัครรอบแรกซ้ำ/);
    assert.match(markup, /ไม่ยินยอมให้ติดต่อเรื่องงานครั้งต่อไป/); assert.match(markup, /วันศุกร์หลัง 18:00/);
    assert.ok(markup.includes('&lt;img src=x onerror=alert(1)&gt;')); assert.ok(!markup.includes('<img src=x'));
    assert.equal(data.review_status, 'accepted'); assert.equal(data.public_profile_approved, false);
    const ordinaryId = 'pma_20261214_ordinaryapp';
    f.application.fields[F.applicationId] = ordinaryId;
    const ordinaryResponse = await review(new Request(`https://mmdbkk.com/v1/admin/model-applications/${ordinaryId}`), f.env, { id: 'per', role: 'owner' });
    const ordinary = (await ordinaryResponse.json()).application;
    assert.equal(ordinary.admission_round, undefined, 'a normal intake cannot claim R2 by copying source payload fields');
  });
});

async function selectedLineBridge({ sameLine = true } = {}) {
  const f = await fixture({ verified: true }), selectedModel = 'rec00000000000008';
  const selectedRef = { job_id: JOB, application_ref: 'APP-SELECTED-DUPLICATE' };
  f.tables.get('Models').set(selectedModel, { id: selectedModel, fields: {
    model_record_id: 'mdl_selected_other', line_user_id: sameLine ? LINE : `U${'b'.repeat(32)}`,
  } });
  const selected = { ...clone(f.original), ...selectedRef,
    identity: { identity_class: 'VERIFIED_LINE_MODEL', verified_model_record_id: selectedModel } };
  selected.uploads[0].key = `public-job-board/v2/private-media/${JOB}/${selectedRef.application_ref}/1.jpg`;
  f.proof.selected = [selectedRef];
  f.proof.source_candidates.push({ ...selectedRef, photos: [{ slot: 1, sha256: selected.uploads[0].sha256 }] });
  await f.seed();
  await f.sourceBucket.put(`public-job-board/v2/applications/${JOB}/${selectedRef.application_ref}.json`, JSON.stringify(selected));
  await f.sourceBucket.put(`public-job-board/v2/jobs/${JOB}.json`, JSON.stringify(createJobRecord({
    id: JOB, status: 'published', world: 'public', listing_kind: 'job', title: 'Synthetic identity check', brief: 'Synthetic identity check',
  })));
  await f.sourceBucket.delete(`public-job-board/v2/curated-prefills/${f.transfer}.json`);
  await f.sourceBucket.delete(`public-job-board/v2/curated-finalizations/${FINAL}.json`);
  const env = { PUBLIC_ACCESS_EVIDENCE: f.sourceBucket, PUBLIC_JOB_BOARD_SIGNING_SECRET: 'local-test-signing-secret-32-characters',
    INTERNAL_TOKEN: 'owner-test-token', ALLOWED_ORIGINS: 'https://sigil.mmdbkk.com',
    PARTNER_SHORTLIST: { fetch: async () => json({ ok: true, finalization: f.proof }) },
    MODEL_AUTH: { fetch: request => handle(request, f.env) } };
  const finalize = () => handlePublicJobBoardV2Request(new Request('https://public-job-board.internal/__internal/job-board/curated-finalize', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-service-caller': 'partner-shortlist-worker' }, body: JSON.stringify(f.proof),
  }), env);
  const owner = async () => {
    const response = await handlePublicJobBoardV2Request(new Request(`https://sigil.mmdbkk.com/public/api/jobs/internal/jobs/${JOB}/candidates`, {
      headers: { 'x-internal-token': 'owner-test-token' },
    }), env);
    assert.equal(response.status, 200);
    return (await response.json()).candidates.find(row => row.application_ref === APP);
  };
  const continuation = async (action = 'data', body) => {
    const prefill = JSON.parse(await (await f.sourceBucket.get(`public-job-board/v2/curated-prefills/${f.transfer}.json`)).text());
    const url = new URL(prefill.continuation.url);
    return handlePublicJobBoardV2Request(new Request(url.origin + url.pathname + '/' + action, {
      method: body ? 'POST' : 'GET', headers: { origin: 'https://sigil.mmdbkk.com', 'content-type': 'application/json',
        authorization: 'Bearer ' + new URLSearchParams(url.hash.slice(1)).get('t') }, ...(body ? { body: JSON.stringify(body) } : {}),
    }), env);
  };
  const fetcher = f.env.AIRTABLE_FETCH;
  const lookupUnavailable = value => { f.env.AIRTABLE_FETCH = value ? (url, init) =>
    new URL(url).pathname.endsWith('/Models/' + selectedModel) ? json({ error: 'fixture_selected_lookup_unavailable' }, 503) : fetcher(url, init) : fetcher; };
  return { f, env, selectedModel, finalize, owner, continuation, lookupUnavailable };
}

test('selected identity lookup failure keeps Final pending without R2 writes or a released applicant view; recovery suppresses the duplicate LINE', async () => {
  const b = await selectedLineBridge(), { f } = b;
  b.lookupUnavailable(true);
  await withFetch(f, async () => {
    const response = await b.finalize(), result = await response.json();
    assert.equal(response.status, 202); assert.equal(result.released_count, 0); assert.equal(result.pending_count, 1);
    assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.tables.get(ASSETS).size, 0);
    assert.equal(f.targetBucket.writes, 0); assert.equal(f.modelCreates, 0); assert.equal(f.push.length, 0);
    assert.equal((await b.owner()).curated_application, undefined);
    const data = await b.continuation(); assert.equal(data.status, 503);
    assert.deepEqual(await data.json(), { ok: false, error: 'curated_release_pending' });
    const completion = { operation_id: 'identity-pending-complete-001', future_matching_consent: true, extras: { occupation: 'Fixture' } };
    assert.equal((await b.continuation('complete', completion)).status, 503);
    const proofKey = `public-job-board/v2/curated-finalizations/${FINAL}.json`;
    const frozenProof = await (await f.sourceBucket.get(proofKey)).text();
    b.lookupUnavailable(false);
    const recovered = await b.finalize(); assert.equal(recovered.status, 200);
    assert.equal((await recovered.json()).released_count, 0);
    assert.equal((await b.owner()).curated_application.queue_state, 'selected');
    assert.equal((await b.continuation()).status, 409);
    assert.equal((await b.continuation('complete', completion)).status, 409);
    assert.equal(f.tables.get(TABLE).size, 0); assert.equal(f.tables.get(ASSETS).size, 0);
    assert.equal(f.targetBucket.writes, 0); assert.equal(f.push.length, 0);
    assert.equal(await (await f.sourceBucket.get(proofKey)).text(), frozenProof);
  });
});

test('prepare and complete independently recheck selected identities before writes, including a cached earlier admission', async () => {
  const b = await selectedLineBridge({ sameLine: false }), { f } = b;
  await withFetch(f, async () => {
    b.lookupUnavailable(true);
    assert.equal((await b.finalize()).status, 202);
    b.lookupUnavailable(false);
    const prepared = await handle(request(f), f.env); assert.equal(prepared.status, 200);
    const cached = await prepared.json();
    await f.sourceBucket.put(`public-job-board/v2/curated-admission-results/${f.transfer}.json`, JSON.stringify({ ...cached, transfer_id: f.transfer }));
    f.tables.get('Models').get(b.selectedModel).fields.line_user_id = LINE;
    const before = clone(f.application), mediaWrites = f.targetBucket.writes, patches = f.patches;
    const completion = { operation_id: 'cached-identity-complete-001', future_matching_consent: true, extras: { occupation: 'Must not save' } };
    b.lookupUnavailable(true);
    for (const action of ['prepare', 'complete']) {
      assert.equal((await handle(request(f, action, action === 'complete' ? completion : {}), f.env)).status, 503);
    }
    assert.equal((await b.owner()).curated_application, undefined);
    assert.equal((await b.continuation()).status, 503);
    assert.equal((await b.continuation('complete', completion)).status, 503);
    b.lookupUnavailable(false);
    for (const action of ['prepare', 'complete']) {
      const response = await handle(request(f, action, action === 'complete' ? completion : {}), f.env);
      assert.equal(response.status, 409); assert.equal((await response.json()).error, 'curated_selected_elsewhere');
    }
    assert.deepEqual(f.application, before); assert.equal(f.patches, patches); assert.equal(f.targetBucket.writes, mediaWrites);
    assert.equal(f.tables.get(TABLE).size, 1); assert.equal(f.push.length, 0);
    assert.equal([...f.sourceBucket.items.keys()].some(key => key.startsWith('public-job-board/v2/curated-completions/')), false);
  });
});

test('LINE transport failure remains independent of valid R2 admission and recovers one notification', async () => {
  const b = await selectedLineBridge({ sameLine: false }), { f } = b;
  f.responseQueue.push(json({ error: 'fixture_line_unavailable' }, 503));
  await withFetch(f, async () => {
    const response = await b.finalize(), result = await response.json();
    assert.equal(response.status, 202); assert.equal(result.released_count, 1); assert.equal(result.pending_count, 1);
    assert.equal(f.tables.get(TABLE).size, 1); assert.equal(f.application.fields[F.reviewStatus], 'accepted');
    assert.equal(f.application.fields[F.intakeStatus], 'approved'); assert.equal(f.targetBucket.writes, 1);
    assert.equal(f.push.length, 1); assert.equal((await b.owner()).curated_application, undefined);
    assert.equal((await b.continuation()).status, 503);
    assert.equal((await drainCuratedReleaseNotices(f.env, Date.now() + 61000)).delivered, 1);
    const recovered = await b.finalize(); assert.equal(recovered.status, 200);
    assert.equal((await b.owner()).curated_application.queue_state, 'released');
    assert.equal((await b.continuation()).status, 200);
    assert.equal(f.tables.get(TABLE).size, 1); assert.equal(f.targetBucket.writes, 1);
    assert.equal(f.push.length, 2); assert.equal(f.push[0].retryKey, f.push[1].retryKey);
    assert.equal((await b.finalize()).status, 200); assert.equal(f.push.length, 2);
  });
});

test('selected / TBC notices reuse exact verified contacts and never create a job or bind a Model', async () => {
  const f = await fixture({verified:true});
  const team = [], status = {ok:true,event_id:FINAL,kind:'selected',reference:{job_id:JOB,application_ref:APP},
    model_record_id:EXISTING_MODEL,nickname:'Fixture',job:{title:'Fixture job',date:'2026-12-18',time:'18:00'},telegram:null};
  f.env.PUBLIC_JOB_BOARD_WORKER={fetch:async req=>{
    assert.equal(new URL(req.url).pathname,'/__internal/job-board/curated-status-authority');
    assert.deepEqual(await req.json(),{event_id:FINAL,transfer_id:f.transfer});
    return json(status);
  }};
  f.env.TELEGRAM_CHAT_ID='-1001234567890';
  f.env.TG_THREAD_CONFIRM='22';
  f.env.AUTH_SERVICE_ADMIN_TO_TELEGRAM='fixture';
  f.env.TELEGRAM_ROUTER={fetch:async req=>{const data=await req.json();team.push(data);return json({ok:true,telegram:{ok:true}})}};
  await withFetch(f,async()=>{
    const first=await (await handle(request(f,'notify_status'),f.env)).json();
    assert.equal(first.delivery,'sent'); assert.equal(f.push.length,1); assert.equal(team.length,1);
    assert.equal(f.push[0].to,LINE); assert.match(f.push[0].messages[0].text,/ลูกค้าเลือกโปรไฟล์/);
    assert.match(team[0].text,/ลูกค้าเลือกแล้ว/);
    assert.equal((await (await handle(request(f,'notify_status'),f.env)).json()).delivery,'sent');
    assert.equal(f.push.length,1); assert.equal(team.length,1);
    assert.equal(f.modelCreates,0); assert.equal(f.patches,0);
  });
  const fallback=await fixture(); const sends=[];
  delete fallback.env.MODEL_LINE_CHANNEL_ACCESS_TOKEN;
  fallback.env.TELEGRAM_CHAT_ID='-1001234567890';fallback.env.TG_THREAD_CONFIRM='22';fallback.env.AUTH_SERVICE_ADMIN_TO_TELEGRAM='fixture';
  const url=`https://sigil.mmdbkk.com/public/api/jobs/curated-queue/${FINAL}/${fallback.transfer}#t=private-fixture`;
  fallback.env.PUBLIC_JOB_BOARD_WORKER={fetch:async()=>json({...status,kind:'tbc',model_record_id:null,telegram:{id:'123456789',verification:'telegram_bot_private_start'},url})};
  fallback.env.TELEGRAM_ROUTER={fetch:async req=>{sends.push(await req.json());return json({ok:true,telegram:{ok:true}})}};
  await withFetch(fallback,async()=>{
    const first=await (await handle(request(fallback,'notify_status'),fallback.env)).json();
    assert.equal(first.delivery,'sent'); assert.equal(first.model_telegram_status,'sent');
    assert.equal(sends.length,2); assert.equal(sends[0].chat_id,'123456789');
    assert.match(sends[0].text,/ขอเช็กคิว/); assert.ok(sends[0].text.includes(url));
    assert.equal(sends[1].chat_id,'-1001234567890');assert.ok(!sends[1].text.includes(url));
    assert.equal(fallback.push.length,0);assert.equal(fallback.modelCreates,0);
    await handle(request(fallback,'notify_status'),fallback.env); assert.equal(sends.length,2);
  });
});

function modelEvents(f, kind='selected') {
  const notices=[], chats=[];
  const auth='fixture-service';
  const events={...f.env, AIRTABLE_TABLE_MODELS:'Models', AUTH_SERVICE_ADMIN_TO_EVENTS:auth};
  const receive = req => handleJobBoardModelLine(req, events, (r,env)=>({
    ok:r.headers.get('x-internal-token') === env.AUTH_SERVICE_ADMIN_TO_EVENTS, status:401,
  }));
  const status={ok:true,event_id:FINAL,kind,reference:{job_id:JOB,application_ref:APP},
    model_record_id:EXISTING_MODEL,nickname:'Fixture',job:{title:'Fixture job',date:'2026-12-18',time:'18:00'},
    telegram:{id:'123456789',verification:'telegram_bot_private_start'}};
  const suffix = '#t=fixture.' + 'a'.repeat(43);
  if(kind==='tbc') status.url='https://sigil.mmdbkk.com/public/api/jobs/curated-queue/'+FINAL+'/'+f.transfer+suffix;
  if(kind==='released') status.url='https://sigil.mmdbkk.com/public/api/jobs/curated/'+f.transfer+suffix;
  delete f.env.MODEL_LINE_CHANNEL_ACCESS_TOKEN;
  Object.assign(f.env, {
    AUTH_SERVICE_ADMIN_TO_EVENTS:auth, LINE_CHANNEL_ACCESS_TOKEN:'customer-only',
    EVENTS_WORKER:{fetch:async req=>{notices.push(await req.clone().json()); return receive(req)}},
    PUBLIC_JOB_BOARD_WORKER:{fetch:async()=>json(status)},
    TELEGRAM_CHAT_ID:'-1001234567890',TG_THREAD_CONFIRM:'22',AUTH_SERVICE_ADMIN_TO_TELEGRAM:'fixture',
    TELEGRAM_ROUTER:{fetch:async req=>{chats.push(await req.json());return json({ok:true,telegram:{ok:true}})}},
  });
  return {notices,chats,status,events,receive};
}

test('verified Telegram DM accompanies successful Model LINE and is never repeated by the outbox', async()=>{
  const f=await fixture({verified:true}), {notices,chats}=modelEvents(f);
  await withFetch(f,async()=>{
    for (let i=0;i<2;i++) {
      const result=await (await handle(request(f,'notify_status'),f.env)).json();
      assert.equal(result.line_status,'sent'); assert.equal(result.model_telegram_status,'sent');
    }
    assert.deepEqual(chats.map(x=>x.chat_id),['123456789',f.env.TELEGRAM_CHAT_ID]);
    assert.equal(notices.length,1); assert.equal(notices[0].kind,'selected');
    assert.equal(notices[0].recipient_hash,await notificationDigest(LINE));
    assert.ok(!JSON.stringify(notices).includes(LINE)); assert.ok(!('text' in notices[0]));
    assert.equal(f.push.length,1); assert.equal(f.push[0].to,LINE);
    assert.match(f.push[0].messages[0].text,/ลูกค้าเลือกโปรไฟล์/);
  });
});

test('TBC Telegram is checkpointed before a LINE retry, availability updates go only to the team',async()=>{
  const f=await fixture({verified:true}), {status,chats}=modelEvents(f,'tbc');
  f.responseQueue.push(json({},503),json({},409,{'x-line-accepted-request-id':'fixture'}));
  await withFetch(f,async()=>{
    const first=await (await handle(request(f,'notify_status'),f.env)).json();
    assert.equal(first.delivery,'pending'); assert.deepEqual(chats.map(x=>x.chat_id),['123456789']);
    assert.ok(chats[0].text.includes(status.url)); assert.ok(f.push[0].messages[0].text.includes(status.url));
    await drainCuratedReleaseNotices(f.env, Date.now()+61000);
    assert.equal(f.push.length,2); assert.equal(f.push[1].retryKey,f.push[0].retryKey);
    const result=await (await handle(request(f,'notify_status'),f.env)).json();
    assert.equal(result.line_status,'sent'); assert.equal(result.model_telegram_status,'sent');
    status.available=true;
    const response=await (await handle(request(f,'notify_availability'),f.env)).json();
    assert.equal(response.line_status,'response_recorded'); assert.equal(response.model_telegram_status,'not_attempted');
    assert.deepEqual(chats.map(x=>x.chat_id),['123456789',f.env.TELEGRAM_CHAT_ID,f.env.TELEGRAM_CHAT_ID]);
    assert.equal(f.push.length,2);
  });
});

test('release uses the scoped Model LINE service, Telegram only after release eligibility settles',async()=>{
  const f=await fixture({verified:true}), {status,chats,notices}=modelEvents(f,'released');
  f.prefill.continuation.url=status.url; await f.seed();
  await withFetch(f,async()=>{
    const release=await (await handle(request(f,'notify_release'),f.env)).json();
    assert.equal(release.delivery,'sent'); status.release_delivery=release.delivery;
    const result=await (await handle(request(f,'notify_status'),f.env)).json();
    assert.equal(result.model_telegram_status,'sent'); assert.ok(chats[0].text.includes(status.url));
    assert.equal(f.push.length,1); assert.equal(notices[0].kind,'released');
    assert.ok(f.push[0].messages[0].text.includes(status.url)); assert.match(f.push[0].messages[0].text,/ไม่ต้องกันคิว/);
    assert.ok(!chats[1].text.includes(status.url));
  });
  const g=await fixture({verified:true}), blocked=modelEvents(g,'released');
  blocked.status.release_delivery='selected_in_final';
  await withFetch(g,async()=>{
    assert.equal((await (await handle(request(g,'notify_status'),g.env)).json()).delivery,'expired');
    assert.equal(blocked.chats.length,0); assert.equal(g.push.length,0);
  });
});

test('owner LINE check accepts only a bound model and a stable operation, no job or arbitrary recipient',async()=>{
  const f=await fixture({verified:true}), {events,notices}=modelEvents(f);
  const input={model_record_id:EXISTING_MODEL,operation_id:'channel-check-attempt-001'};
  await withFetch(f,async()=>{
    for(let i=0;i<2;i++) assert.deepEqual(await sendJobBoardLineTest(f.env,input),{ok:true,status:'sent'});
    assert.equal(f.push[0].retryKey,f.push[1].retryKey); assert.equal(f.push[0].to,LINE);
    assert.match(f.push[0].messages[0].text,/ได้รับ LINE/);assert.ok(!f.push[0].messages[0].text.includes(JOB));
    assert.deepEqual(Object.keys(notices[0]).sort(),['kind','model_record_id','operation_id','recipient_hash']);
    assert.equal((await sendJobBoardLineTest(f.env,{...input,to:LINE})).ok,false);
    delete events.MODEL_LINE_CHANNEL_ACCESS_TOKEN;
    events.LINE_CHANNEL_ACCESS_TOKEN='customer-only';
    assert.equal((await sendJobBoardLineTest(f.env,input)).status,'line_runtime_unavailable');
    assert.equal(f.push.length,2);assert.equal(f.patches,0);assert.equal(f.modelCreates,0);
  });
});

test('Model LINE transport rejects untrusted callers, stale bindings, extra fields and mismatched links',async()=>{
  const f=await fixture({verified:true}), {status,receive}=modelEvents(f,'tbc');
  const body={kind:'tbc',model_record_id:EXISTING_MODEL,recipient_hash:await notificationDigest(LINE),
    event_id:FINAL,transfer_id:f.transfer,job_id:JOB,application_ref:APP,...status.job,url:status.url};
  const send=(change,auth='fixture-service',origin='https://events-worker.internal')=>receive(new Request(origin+JOB_BOARD_MODEL_LINE_PATH,
    {method:'POST',headers:{'x-internal-token':auth,'x-mmd-service-caller':'admin-worker'},body:JSON.stringify({...body,...change})}));
  await withFetch(f,async()=>{
    assert.equal((await send({},'untrusted')).status,401);
    assert.equal((await send({},'fixture-service','https://example.test')).status,403);
    for(const change of [{to:LINE},{text:'custom'},{kind:'other'},{title:'https://example.test'},
      {url:status.url.replace(f.transfer,'another-transfer')},{url:status.url.replace('sigil.mmdbkk.com','example.test')},
      {application_ref:'OTHER'},{kind:'qa',operation_id:'channel-check-attempt-001'}]) {
      assert.equal((await send(change)).status,400);
    }
    f.tables.get('Models').get(EXISTING_MODEL).fields.line_user_id='U'+'b'.repeat(32);
    assert.equal((await send({})).status,409);
    assert.equal(f.push.length,0);
  });
});
