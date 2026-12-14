import test from 'node:test';
import assert from 'node:assert/strict';
import { handleByYourRequestAdmin } from './src/by-your-request-admin.js';
import { matchApplication, sourcingBrief } from './src/applicant-matching.js';
import { handleBroadcastOwnerBridge } from '../public-access-worker/src/broadcast-owner-store.js';

const origin = 'https://admin.example';
const path = '/v1/admin/my-mmd/your-request';
const record = 'rec0123456789abcd';
const id = 'JOB-TEST';
const reason = 'คำขอหาโมเดลใหม่\nสเปก พิธีกร\nงบรวม 12,000 บาท\nวันเวลา 2026-12-15 18:00 (Asia/Bangkok)\nย่าน สาทร';
const payload = { schema: 'mmd_customer_request_v1', request_type: 'your_request', status: 'received',
  model: { display_name: 'หาโมเดลใหม่ตามสเปก', audience: 'public', reason } };
const brief = sourcingBrief(payload);
const application = { schema: 'mmd_public_job_board_v2.application', job_id: id, application_ref: 'APP-ONE',
  submission_status: 'submitted', workflow_status: 'candidate_pending_owner', applicant: {
    nickname: 'ตัวอย่าง', available_at: '2026-12-15T18:00+07:00', area: 'สาทร', share_profile_consent: true,
    phone: 'secret-phone', line_id: 'secret-line', referral: 'secret-referral', work_scope: 'พิธีกร',
    age: 27, height_cm: 180, weight_kg: 72,
  }, uploads: [{ slot: 1, key: 'secret-object-key' }] };

function fixture({ data = payload, job = {}, row = application } = {}) {
  const listing = { schema: 'mmd_public_job_board_v2.job', id, status: 'published',
    public: { listing_kind: 'recruitment', world: 'public' }, ...job };
  const cursors = [];
  const store = { PUBLIC_ACCESS_EVIDENCE: { async list({ prefix, cursor, limit }) {
    assert.equal(limit, 32);
    cursors.push(cursor);
    return { objects: [{ key: prefix + 'APP-ONE.json' }], truncated: !cursor, cursor: 'page/2+=' };
  } } };
  const api = { jobKey: () => 'job', ownerJobView: x => x, applyOwnerConfirmedJobCorrections: x => x,
    getJson: async (_env, key) => key === 'job' ? listing : row };
  let reads = 0;
  const env = { AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'fixture',
    AIRTABLE_HTTP: { fetch: async () => { reads++; return Response.json({ id: record, fields: { payload_json: JSON.stringify(data) } }); } },
    PUBLIC_JOB_BOARD_WORKER: { fetch: async req => {
      try { return await handleBroadcastOwnerBridge(req, store, api); }
      catch (error) { return Response.json({ ok: false, error: error.message }, { status: error.status || 500 }); }
    } } };
  const get = (cursor = '', actor = { id: 'owner', role: 'owner' }, includeClosed = false) => {
    const params = new URLSearchParams({ match_record: record, job: id, cursor });
    if (includeClosed) params.set('include_closed', '1');
    return handleByYourRequestAdmin(new Request(origin + path + '?' + params), env, actor);
  };
  return { get, cursors, reads: () => reads };
}

test('reads #3298 stored briefs and leaves named, closed and invalid-date requests out', () => {
  assert.equal(brief.budget, 12000);
  assert.deepEqual(sourcingBrief({ ...payload, model: { ...payload.model, reason: reason.replaceAll('\n', ' ') } }), brief);
  assert.equal(sourcingBrief({ ...payload, status: 'closed' }), null);
  assert.equal(sourcingBrief({ ...payload, model: { ...payload.model, display_name: 'ระบุชื่อ' } }), null);
  assert.equal(sourcingBrief({ ...payload, model: { ...payload.model, reason: reason.replace('12-15', '02-31') } }), null);
});

test('time and area order with deterministic readiness groups and an inclusive Bangkok start', () => {
  const score = change => matchApplication({ ...application, applicant: { ...application.applicant, ...change } }, id, brief);
  assert.equal(score({}).rank, 3);
  assert.equal(score({ area: 'อีกย่าน' }).rank, 2);
  assert.equal(score({ available_at: '' }).rank, 1);
  assert.equal(score({ available_at: 'bad', area: '' }).rank, 0);
  assert.equal(score({ available_at: '2026-12-15T18:30+07:00' }), null);
  assert.equal(score({ share_profile_consent: false }), null);
  assert.equal(score({ share_profile_consent: undefined }), null);
  assert.equal(matchApplication(application, id, { ...brief, area: 'สาทร หมายเหตุจากลูกค้า' }).area_matches, false);
  for (const change of [{ submission_status: 'draft' }, { job_id: 'JOB-OTHER' }, { workflow_status: 'owner_rejected' }]) {
    assert.equal(matchApplication({ ...application, ...change }, id, brief), null);
  }
});

test('authenticated request to actual owner bridge returns scoped, paged, stripped results', async () => {
  const f = fixture();
  const first = await f.get();
  assert.match(first.headers.get('cache-control'), /no-store/);
  const data = await first.json();
  assert.equal(data.ok, true);
  assert.equal(data.matches[0].rank, 3);
  assert.deepEqual([data.matches[0].age, data.matches[0].height_cm, data.matches[0].weight_kg], [27, 180, 72]);
  assert.equal(data.matches[0].historical, false);
  assert.deepEqual(data.matches[0].media_slots, [1]);
  assert.doesNotMatch(JSON.stringify(data), /secret-|line_id|phone|referral|payload_json/);
  assert.equal((await (await f.get(data.next_cursor)).json()).next_cursor, null);
  assert.deepEqual(f.cursors, [undefined, 'page/2+=']);
});

test('rejects non-owner access, closed/archival requests, mismatched listings and malformed records', async () => {
  const f = fixture();
  assert.equal((await f.get('', null)).status, 401);
  assert.equal((await f.get('', { id: 'member', role: 'model' })).status, 403);
  assert.equal(f.reads(), 0);
  for (const data of [{ ...payload, archival: true }, { ...payload, status: 'closed' }]) {
    const scoped = fixture({ data });
    assert.equal((await scoped.get()).status, 409);
    assert.deepEqual(scoped.cursors, []);
  }
  for (const job of [{ public: { world: 'private', listing_kind: 'recruitment' } },
    { public: { world: 'public', listing_kind: 'job' } }, { status: 'paused' }]) {
    assert.equal((await fixture({ job }).get()).status, 409);
  }
  assert.equal((await fixture({ row: { ...application, job_id: 'other' } }).get()).status, 503);
});


test('closed recruitment reuse honors existing consent without requiring prior owner approval', async () => {
  const actor = { id: 'owner', role: 'owner' };
  const job = { status: 'closed' };
  const reviewed = { ...application, workflow_status: 'owner_approved' };
  assert.equal((await fixture({ job, row: reviewed }).get()).status, 409);
  const f = fixture({ job, row: reviewed });
  const result = await f.get('', actor, true);
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.matches.length, 1);
  assert.equal(data.matches[0].historical, true);
  assert.equal(data.matches[0].rank, 0);
  assert.equal((await (await f.get(data.next_cursor, actor, true)).json()).next_cursor, null);
  assert.doesNotMatch(JSON.stringify(data), /secret-|line_id|phone|referral|payload_json/);
  for (const workflow_status of ['candidate_pending_owner', 'new_candidate', 'owner_approved', 'bound_after_owner_review']) {
    const response = await fixture({ job, row: { ...application, workflow_status } }).get('', actor, true);
    assert.equal(response.status, 200);
    const matches = (await response.json()).matches;
    assert.equal(matches.length, 1);
    assert.equal(matches[0].historical, true);
    assert.equal(matches[0].rank, 0);
  }
  for (const row of [{ ...reviewed, workflow_status: 'owner_rejected' }, { ...reviewed, workflow_status: 'identity_review_required' },
    { ...reviewed, submission_status: 'draft' },
    { ...reviewed, applicant: { ...reviewed.applicant, share_profile_consent: false } },
    { ...reviewed, applicant: { ...reviewed.applicant, share_profile_consent: undefined } }]) {
    const response = await fixture({ job, row }).get('', actor, true);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).matches, []);
  }
  for (const invalid of [{ status: 'paused' }, { status: 'expired' },
    { status: 'closed', public: { world: 'private', listing_kind: 'recruitment' } },
    { status: 'closed', public: { world: 'public', listing_kind: 'job' } }]) {
    assert.equal((await fixture({ job: invalid, row: reviewed }).get('', actor, true)).status, 409);
  }
  assert.equal((await f.get('', { id: 'member', role: 'model' }, true)).status, 403);
});

test('profile facts remain nullable and are not used to infer rate, appearance or suitability', () => {
  const row = { ...application, applicant: { ...application.applicant, age: '27', height_cm: 999, weight_kg: null } };
  const match = matchApplication(row, id, brief);
  assert.deepEqual([match.age, match.height_cm, match.weight_kg], [null, null, null]);
  assert.equal(match.rank, 3);
  assert.equal('rate' in match, false);
});
