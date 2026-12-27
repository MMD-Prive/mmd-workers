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
  const store = { PUBLIC_ACCESS_EVIDENCE: { async get(){return null;}, async list({ prefix, cursor, limit }) {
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
  for (const change of [{ submission_status: 'draft' }, { job_id: 'JOB-OTHER' }, { workflow_status: 'owner_rejected' }, { owner_screening: {excluded:true} }]) {
    assert.equal(matchApplication({ ...application, ...change }, id, brief), null);
  }
  for (const change of [{ application_kind: 'direct_contact' }, { application_ref: 'APP-CONTACT-PRIVATE' }]) {
    assert.equal(matchApplication({ ...application, ...change }, id, brief), null, 'private inquiries never enter curation');
  }
});


test('known #3609 synthetic EN submission stays in owner intake but never matches a customer request', () => {
  const qaJob = 'JOB-20261214-4B0C9E512589';
  const qa = { ...application, job_id: qaJob, application_ref: 'APP-20261214-B45593E69F93',
    applicant: { ...application.applicant, nickname: 'QA sample' } };
  assert.equal(matchApplication(qa, qaJob, brief), null);
  assert.equal(matchApplication(qa, qaJob, brief, { historical: true }), null);
  assert.ok(matchApplication({ ...qa, application_ref: 'APP-REAL-OTHER' }, qaJob, brief));
  assert.ok(matchApplication({ ...qa, job_id: id }, id, brief));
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

test('automatic preparation receives only Curated-compatible photo slots while owner media access stays complete', async () => {
  const hash = 'a'.repeat(64);
  const row = { ...application, uploads: [
    { slot: 1, content_type: 'image/jpeg', sha256: hash },
    { slot: 2, content_type: 'image/heic', sha256: hash },
    { slot: 3, content_type: 'image/png' },
    { slot: 4, content_type: 'image/webp', sha256: hash },
    { slot: 5, content_type: 'video/mp4', sha256: hash },
    { slot: 6, content_type: 'image/png', sha256: 'invalid' },
    { slot: 7, content_type: 'image/jpeg' },
    { slot: 7, content_type: 'image/jpeg', sha256: hash },
    { slot: 9, content_type: 'video/mp4', sha256: hash },
    { slot: 10, content_type: 'image/jpeg', sha256: hash },
  ] };
  const response = await fixture({ row }).get(), data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.matches[0].presentation_photo_slots, [1, 2, 4]);
  assert.deepEqual(data.matches[0].presentation_heic_slots, [2], 'only the verified HEIC slot needs the private preview');
  for (const content_type of ['image/heic', 'image/heif']) {
    const source = { ...row, uploads: [{ slot: 2, content_type, sha256: hash }] };
    assert.deepEqual(matchApplication(source, id, brief).presentation_heic_slots, [2]);
    source.uploads[0].sha256 = 'invalid';
    const unverified = matchApplication(source, id, brief);
    assert.deepEqual(unverified.presentation_photo_slots, []);
    assert.equal(unverified.presentation_heic_slots, undefined);
  }
  assert.deepEqual(data.matches[0].media_slots, [1, 2, 3, 4, 5, 6, 7, 9, 10]);
  assert.doesNotMatch(JSON.stringify(data), /secret-|sha256|content_type/);
  assert.deepEqual(matchApplication(application, id, brief).presentation_photo_slots, [], 'legacy untyped media is never auto-approved');
});

test('ordinary Public job replies reach owner matching with their customer message and media for explicit review', async () => {
  const message = 'ยินดีที่ได้รู้จัก\n<img src=x onerror="alert(1)"> & ข้อความถึงลูกค้า';
  const row = { ...application, applicant: { nickname: 'EN Applicant', share_profile_consent: true,
    customer_message: message, phone: 'secret-phone', line_id: 'secret-line' },
    uploads: [{ slot: 1 }, { slot: 9 }, { slot: 10 }] };
  for (const status of ['published', 'closed']) {
    const f = fixture({ job: { status, public: { world: 'public', listing_kind: 'job' } }, row });
    if (status === 'closed') assert.equal((await f.get()).status, 409, 'closed jobs require the existing explicit search option');
    const response = await f.get('', { id: 'owner', role: 'owner' }, status === 'closed');
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.matches.length, 1);
    assert.equal(data.matches[0].customer_message, message);
    assert.deepEqual(data.matches[0].media_slots, [1, 9, 10]);
    assert.equal(data.matches[0].available_at, null, 'short replies still require owner confirmation of availability');
    assert.equal(data.matches[0].historical, status === 'closed');
    assert.doesNotMatch(JSON.stringify(data), /secret-|line_id|phone|referral|payload_json/);
  }
  for (const value of [undefined, '', ' \n ', { text: 'invalid' }]) {
    const match = matchApplication({ ...row, applicant: { ...row.applicant, customer_message: value } }, id, brief);
    assert.equal(Object.hasOwn(match, 'customer_message'), false);
  }
  const privateRequest = { ...payload, model: { ...payload.model, audience: 'private' } };
  assert.equal((await fixture({ data: privateRequest, job: { public: { world: 'private', listing_kind: 'job' } } }).get()).status, 409,
    'ordinary Private jobs do not gain matching eligibility');
  assert.equal((await fixture({ data: privateRequest, job: { public: { world: 'private', listing_kind: 'recruitment' } } }).get()).status, 200,
    'existing same-audience Private recruitment matching remains unchanged');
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
    { public: { world: 'private', listing_kind: 'job' } },
    { public: { world: 'public', listing_kind: 'unknown' } }, { status: 'paused' }]) {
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
    { status: 'closed', public: { world: 'private', listing_kind: 'job' } },
    { status: 'closed', public: { world: 'public', listing_kind: 'unknown' } }]) {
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

test('the actual request page routes Job Board-origin requests back to their job and preserves legacy multi-job search', async t => {
  const { JSDOM, VirtualConsole } = await import('jsdom');
  t.mock.method(globalThis, 'fetch', async () => Response.json({ records: [] }));
  const job = jobId => ({ schema: 'mmd_public_job_board_v2.job', id: jobId, status: 'published',
    public: { world: 'public', listing_kind: 'job', title: jobId } });
  const sourceJobs = [job('JOB-OTHER'), job(id)];
  const canonical = { ...payload, request_id: 'req_fixture_owner_123456', canonical_client_id: 'recAAAAAAAAAAAAAA',
    line_user_id: 'U' + 'a'.repeat(32), created_at: '2026-12-14T12:00:00.000Z' };
  const bound = { ...canonical, source: 'owner_job_board', source_job_id: id, archival: false, quota_exempt: true, visibility: 'internal_only',
    owner_assignment: { confirmed: true, actor_id: 'owner-fixture', confirmed_at: canonical.created_at, per_rename: 'Fixture client',
      identity_index_record_id: 'recBBBBBBBBBBBBBB', identity_source_record_id: 'recCCCCCCCCCCCCCC',
      job_updated_at: canonical.created_at, job_brief_revision: 1, operation_id: 'fixture-operation-123456', request_fingerprint: 'a'.repeat(64) } };
  const settle = async check => {
    // Owner-scope hashing awaits the worker pool; event-loop turns are not a
    // time budget when CI runs the neighboring suites concurrently.
    const deadline = performance.now() + 5000;
    while (!check() && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(check(), 'request page did not settle');
  };
  for (const scenario of [
    { name: 'bound request ignores other eligible jobs', data: bound, jobs: sourceJobs, expected: [id] },
    { name: 'missing bound job cannot fall back to another job', data: bound, jobs: [sourceJobs[0]], expected: [] },
    { name: 'legacy customer request still searches all eligible jobs', data: canonical, jobs: sourceJobs, expected: ['JOB-OTHER', id] },
  ]) await t.test(scenario.name, async () => {
    const row = { id: record, fields: { payload_json: JSON.stringify(scenario.data) } }, fetched = [], sourceReads = [], errors = [];
    const env = { AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'fixture', AIRTABLE_HTTP: { fetch: async url =>
      Response.json(new URL(url).pathname.endsWith('/' + record) ? row : { records: [row] }) },
      PUBLIC_JOB_BOARD_WORKER: { fetch: async request => {
        const jobId = new URL(request.url).pathname.match(/^\/__internal\/job-board\/jobs\/([^/]+)\/candidates$/)?.[1];
        assert.ok(jobId); sourceReads.push(jobId);
        return Response.json({ ok: true, job: job(jobId), next_cursor: null,
          candidates: [{ ...application, job_id: jobId, application_ref: jobId === id ? 'APP-BOUND' : 'APP-OTHER' }] });
      } },
    };
    const html = await (await handleByYourRequestAdmin(new Request(origin + '/internal/admin/my-mmd/your-request'), env, { id: 'owner', role: 'owner' })).text();
    const console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(html, { url: origin + '/internal/admin/my-mmd/your-request', runScripts: 'dangerously', virtualConsole: console,
      beforeParse(window) { window.fetch = async value => {
        const url = new URL(value, origin);
        if (url.pathname === '/v1/admin/jobs/broadcast') return Response.json({ ok: true, jobs: scenario.jobs, next_cursor: null });
        assert.equal(url.pathname, path);
        if (url.searchParams.has('match_record')) fetched.push(url.searchParams.get('job'));
        return handleByYourRequestAdmin(new Request(url), env, { id: 'owner', role: 'owner' });
      }; },
    });
    try {
      if(scenario.data.source_job_id){
        await settle(()=>dom.window.document.querySelector('a[href="/internal/admin/jobs/job-board?job_id='+id+'"]'));
        assert.equal(dom.window.document.querySelector('[data-matching]'),null);
        assert.equal(dom.window.document.querySelector('[data-curated-manage]'),null);
        assert.deepEqual(fetched,[]);assert.deepEqual(sourceReads,[]);assert.deepEqual(errors,[]);
        return;
      }
      await settle(() => dom.window.document.querySelector('[data-start]'));
      const section = dom.window.document.querySelector('[data-matching]'), button = section.querySelector('[data-start]');
      assert.equal(section.dataset.sourceJob, scenario.data.source_job_id || '');
      assert.equal(dom.window.document.querySelector('[data-curated-manage]').dataset.sourceJob, scenario.data.source_job_id || '');
      button.click(); await settle(() => !button.disabled);
      assert.deepEqual(fetched, scenario.expected); assert.deepEqual(sourceReads, scenario.expected);
      const panel = section.querySelector('[data-panel]');
      if (scenario.expected.length) {
        assert.equal(panel.querySelectorAll('[data-curated-candidate]').length, scenario.expected.length);
        assert.match(panel.textContent, /APP-BOUND/);
      } else {
        assert.match(panel.textContent, /ยังไม่พบงานที่ผูกกับคำขอนี้/);
        assert.equal(panel.querySelector('[data-curated-candidate]'), null);
        assert.equal(panel.querySelector('.curated-owner'), null);
      }
      assert.deepEqual(errors, []);
    } finally { dom.window.close(); }
  });
});
