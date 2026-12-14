import test from 'node:test';
import assert from 'node:assert/strict';
import { handleByYourRequestAdmin, checkCuratedRequestActive } from '../src/by-your-request-admin.js';
import { handleMemberCustomerRequest } from '../../member-pages-worker/src/member-customer-requests.js';
import { CustomerRequestMutationCoordinator } from '../../member-pages-worker/src/customer-request-mutation-durable-object.js';

const ORIGIN = 'https://www.mmdbkk.com', API = '/v1/admin/my-mmd/your-request';
const JOB = 'JOB-OWNER-FIXTURE', CLIENT = 'recAAAAAAAAAAAAAA', OTHER = 'recBBBBBBBBBBBBBB';
const LINE = 'U' + 'a'.repeat(32), OTHER_LINE = 'U' + 'b'.repeat(32);
const NAME = 'ลูกค้าทดสอบ 1 มค 69', OTHER_NAME = 'ลูกค้าคนที่สอง 2 มค 69';
const ACTOR = { id: 'owner-fixture', role: 'owner' };
const UPDATED = '2026-12-14T12:00:00.000Z';
const input = extra => ({ action: 'create_owner_job_request', job_id: JOB, expected_job_updated_at: UPDATED,
  canonical_client_id: CLIENT, per_rename: NAME, line_user_id: LINE, confirmed: true,
  brief: { spec: 'พิธีกรตามบรีฟ', budget_thb: 15000, starts_at: '2030-12-15T18:00+07:00', area: 'สาทร' }, ...extra });

function fixture(t) {
  const state = { rows: [], creates: 0, hidden: false, loseResponse: false, blockCreate: null, jobReads: 0, calls: [], scopeNames: [],
    job: { schema: 'mmd_public_job_board_v2.job', id: JOB, status: 'published', updated_at: UPDATED,
      public: { world: 'public', listing_kind: 'job', title: 'Fixture job', brief_revision: 3,
        compensation: '3500', date: 'ข้อความวันที่เดิม', area: 'สาทร', required_appearance_profile: 'พิธีกรตามบรีฟ' } } };
  const clients = new Map([[CLIENT, { id: CLIENT, fields: { 'Client Name': 'Canonical fixture', line_user_id: LINE } }],
    [OTHER, { id: OTHER, fields: { 'Client Name': 'Other fixture', line_user_id: OTHER_LINE } }]]);
  const index = [[CLIENT, LINE, NAME], [OTHER, OTHER_LINE, OTHER_NAME]].map(([client, line, name], i) => ({
    id: 'rec' + String(10 + i).padStart(14, '0'), fields: { identity_key: 'line_ofc_per_rename:' + line,
      source_type: 'line_ofc_staging', source_record_id: 'rec' + String(20 + i).padStart(14, '0'),
      preferred_name: name, line_user_id: line, linked_client: [client], resolution_status: 'linked', session_lookup_status: 'canonical_ready' },
  }));
  const airtable = async (value, init = {}) => {
    const request = value instanceof Request ? value : new Request(value, init), url = new URL(request.url);
    assert.equal(url.hostname, 'api.airtable.com', 'all network is confined to the synthetic Airtable adapter');
    const parts = url.pathname.split('/').map(decodeURIComponent), table = parts[3], id = parts[4];
    state.calls.push({ method: request.method, table, id });
    if (table === 'tblwn6I9VWie5d7Ui') { assert.equal(request.method, 'GET'); return Response.json({ records: index }); }
    if (table === 'tblVv58TCbwh5j1fS') {
      assert.equal(request.method, 'GET');
      return id ? Response.json(clients.get(id) || {}, { status: clients.has(id) ? 200 : 404 }) : Response.json({ records: [...clients.values()] });
    }
    assert.equal(table, 'MMD — Console Inbox');
    if (request.method === 'POST') {
      state.creates++;
      if (state.blockCreate) await state.blockCreate;
      const data = await request.json(); assert.equal(data.typecast, false);
      const row = { id: 'rec' + String(state.rows.length + 1).padStart(14, '0'), fields: data.fields }; state.rows.push(row);
      if (state.loseResponse) { state.loseResponse = false; throw Error('lost response'); }
      return Response.json(row, { status: 201 });
    }
    assert.equal(request.method, 'GET', 'the creator must not update unrelated records');
    if (id) return Response.json(state.rows.find(row => row.id === id) || {}, { status: state.rows.some(row => row.id === id) ? 200 : 404 });
    const slot = (url.searchParams.get('filterByFormula') || '').match(/\{inbox_id\}='([^']+)'/)?.[1];
    return Response.json({ records: state.hidden ? [] : state.rows.filter(row => !slot || row.fields.inbox_id === slot) });
  };
  const originalFetch = globalThis.fetch; globalThis.fetch = airtable; t.after(() => { globalThis.fetch = originalFetch; });
  const coordinators = new Map();
  const mutation = { idFromName(name) { state.scopeNames.push(name); return name; }, get(name) {
    if (!coordinators.has(name)) {
      let tail = Promise.resolve(); const store = new Map();
      const coordinator = new CustomerRequestMutationCoordinator({ storage: {
        async get(key) { return structuredClone(store.get(key)); }, async put(key, value) { store.set(key, structuredClone(value)); }, async delete(key) { store.delete(key); },
      }, blockConcurrencyWhile(fn) { const next = tail.then(fn); tail = next.catch(() => {}); return next; } });
      coordinators.set(name, { fetch: (url, init) => coordinator.fetch(new Request(url, init)), store });
    }
    return coordinators.get(name);
  } };
  const env = { AIRTABLE_API_KEY: 'synthetic-fixture', AIRTABLE_BASE_ID: 'fixture', AIRTABLE_HTTP: { fetch: airtable },
    MEMBER_PAGES_REQUESTS: { fetch: request => handleMemberCustomerRequest(request, { CUSTOMER_REQUEST_MUTATION: mutation }) },
    PUBLIC_JOB_BOARD_WORKER: { async fetch(request) {
      assert.equal(request.method, 'GET'); assert.equal(new URL(request.url).hostname, 'public-job-board.internal');
      assert.match(request.headers.get('x-mmd-owner-scope'), /^[a-f0-9]{64}$/);
      const path = new URL(request.url).pathname; state.jobReads++;
      if (state.onJobRead) state.onJobRead(state.jobReads);
      assert.ok(path === '/__internal/job-board/jobs/' + JOB || path === '/__internal/job-board/jobs/' + JOB + '/candidates');
      return Response.json({ ok: true, job: state.job, candidates: [], next_cursor: null });
    } },
  };
  const call = (body, { method = 'POST', query = '', actor = ACTOR, origin = ORIGIN } = {}) => handleByYourRequestAdmin(new Request(ORIGIN + API + query, {
    method, headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  }), env, actor);
  const check = body => checkCuratedRequestActive(new Request('https://curated-selection-admin.internal/__internal/admin/curated-request-check', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-service-caller': 'partner-shortlist-worker' }, body: JSON.stringify(body),
  }), env);
  return { state, env, clients, index, call, check, coordinators };
}
async function data(response, status = 200) { const body = await response.json(); assert.equal(response.status, status, JSON.stringify(body)); return body; }

test('owner context does not invent terms; creation records the actual actor, canonical identity and existing job once', async t => {
  const f = fixture(t);
  const context = await data(await f.call(null, { method: 'GET', query: '?owner_job=' + JOB }));
  assert.equal(context.job.eligible, true); assert.equal(context.binding, null);
  assert.deepEqual(context.defaults, { spec: 'พิธีกรตามบรีฟ', area: 'สาทร', starts_at: null, budget_thb: null });
  const body = input({ actor_id: 'forged-actor', source: 'line', request_id: 'req_forged_input' });
  const created = await data(await f.call(body), 201);
  assert.equal(created.idempotent, false); assert.equal(f.state.creates, 1);
  const row = f.state.rows[0], p = JSON.parse(row.fields.payload_json);
  assert.equal(row.fields.source, 'admin_console'); assert.equal(row.fields.intent, 'note_only');
  assert.deepEqual(row.fields['Canonical Client'], [CLIENT]); assert.equal(row.fields.line_user_id, LINE);
  assert.equal(p.source, 'owner_job_board'); assert.equal(p.source_job_id, JOB); assert.equal(p.archival, false); assert.equal(p.quota_exempt, true);
  assert.equal(p.owner_assignment.actor_id, ACTOR.id); assert.equal(p.owner_assignment.confirmed, true);
  assert.equal(p.owner_assignment.job_updated_at, UPDATED); assert.equal(p.owner_assignment.job_brief_revision, 3);
  assert.equal(p.owner_assignment.identity_index_record_id, f.index[0].id);
  assert.equal(p.owner_assignment.identity_source_record_id, f.index[0].fields.source_record_id);
  assert.equal(p.owner_assignment.per_rename, NAME); assert.match(p.owner_assignment.request_fingerprint, /^[a-f0-9]{64}$/);
  assert.match(p.model.reason, /งบรวม 15000 บาท/); assert.doesNotMatch(p.model.reason, /3500/);
  assert.equal(created.binding.url, '/internal/admin/my-mmd/your-request?q=' + p.request_id);
  assert.ok(f.state.scopeNames.every(name => name === 'owner_job_request:' + JOB), 'creation never invents an Airtable record ID for locking');
  assert.equal(f.coordinators.get('owner_job_request:' + JOB).store.has('lease'), false);
  const retry = await data(await f.call(body));
  assert.equal(retry.idempotent, true); assert.deepEqual(retry.binding, created.binding); assert.equal(f.state.creates, 1);
  assert.equal((await data(await f.call(null, { method: 'GET', query: '?owner_job=' + JOB }))).binding.record_id, row.id);
  assert.equal(f.state.calls.filter(call => call.method !== 'GET').length, 1, 'only the explicit Console Inbox creation mutates data');
});

test('owner-created request appears honestly in the existing list and binds matching plus Curated authority to the exact source job', async t => {
  const f = fixture(t), created = await data(await f.call(input()), 201), b = created.binding;
  const listed = await data(await f.call(null, { method: 'GET' }));
  assert.equal(listed.items.length, 1); assert.equal(listed.items[0].source, 'owner_job_board');
  assert.equal(listed.items[0].source_job_id, JOB); assert.equal(listed.items[0].display_identity.name, NAME);
  const scope = await data(await f.call(null, { method: 'GET', query: '?presentation_record=' + b.record_id }));
  assert.equal(scope.request.source_job_id, JOB); assert.equal(scope.request.active, true);
  assert.equal((await f.call(null, { method: 'GET', query: '?match_record=' + b.record_id + '&job=JOB-OTHER' })).status, 409);
  assert.equal((await f.call(null, { method: 'GET', query: '?match_record=' + b.record_id + '&job=' + JOB })).status, 200);
  const ref = { record_id: b.record_id, request_id: b.request_id, canonical_client_id: CLIENT };
  for (const jobs of [undefined, [], ['JOB-OTHER'], [JOB, 'JOB-OTHER']]) assert.equal((await f.check({ ...ref, source_job_ids: jobs })).status, 409);
  assert.deepEqual(await data(await f.check({ ...ref, source_job_ids: [JOB] })), { ok: true, source_job_id: JOB });
  const p = JSON.parse(f.state.rows[0].fields.payload_json); p.status = 'closed'; f.state.rows[0].fields.payload_json = JSON.stringify(p);
  assert.equal((await f.check({ ...ref, source_job_ids: [JOB] })).status, 409);
  assert.equal((await data(await f.call(null, { method: 'GET', query: '?presentation_record=' + b.record_id }))).request.active, false);
  p.status = 'received'; p.owner_assignment.confirmed = false; f.state.rows[0].fields.payload_json = JSON.stringify(p);
  assert.equal((await f.check({ ...ref, source_job_ids: [JOB] })).status, 409);
});

test('creation requires the owner, same origin, explicit terms and an unchanged eligible public job', async t => {
  const f = fixture(t);
  assert.equal((await f.call(input(), { actor: null })).status, 401);
  assert.equal((await f.call(input(), { actor: { id: 'admin', role: 'admin' } })).status, 403);
  assert.equal((await f.call(null, { method: 'GET', query: '?owner_job=' + JOB, actor: { id: 'admin', role: 'admin' } })).status, 403);
  assert.equal((await f.call(input(), { origin: 'https://foreign.example' })).status, 403);
  assert.equal((await f.call(input({ confirmed: false }))).status, 400);
  for (const budget_thb of [undefined, 0, -1, 3500.5, '3500']) assert.equal((await f.call(input({ brief: { ...input().brief, budget_thb } }))).status, 400);
  for (const starts_at of ['2030-02-30T18:00+07:00', '2030-12-15T18:00Z', '2030-12-15T25:00+07:00']) assert.equal((await f.call(input({ brief: { ...input().brief, starts_at } }))).status, 400);
  for (const change of [{ world: 'private' }, { listing_kind: 'unknown' }]) {
    const original = structuredClone(f.state.job.public); Object.assign(f.state.job.public, change);
    assert.equal((await f.call(input())).status, 409); f.state.job.public = original;
  }
  f.state.job.status = 'paused'; assert.equal((await f.call(input())).status, 409); f.state.job.status = 'published';
  assert.equal((await f.call(input({ expected_job_updated_at: '2026-12-14T11:00:00.000Z' }))).status, 409);
  f.state.jobReads = 0; f.state.onJobRead = count => { if (count === 2) f.state.job.updated_at = '2026-12-14T12:01:00.000Z'; };
  assert.equal((await f.call(input())).status, 409); assert.equal(f.state.creates, 0);
});

test('canonical identity is reread; a wrong Client, changed LINE, missing bind or nonexact rename cannot create a request', async t => {
  const f = fixture(t);
  for (const extra of [{ canonical_client_id: OTHER }, { line_user_id: OTHER_LINE }, { per_rename: 'ลูกค้าทดสอบ' }]) {
    assert.equal((await f.call(input(extra))).status, 409);
  }
  for (const value of [undefined, OTHER_LINE]) {
    f.clients.get(CLIENT).fields.line_user_id = value;
    assert.equal((await f.call(input())).status, 409);
  }
  f.clients.get(CLIENT).fields.line_user_id = LINE; f.index[0].fields.resolution_status = 'pending';
  assert.equal((await f.call(input())).status, 409); assert.equal(f.state.creates, 0);
});

test('same-job concurrent creators are fenced; retries reuse the original and cannot silently change Client or terms', async t => {
  const f = fixture(t);
  const results = await Promise.all([f.call(input()), f.call(input())]);
  assert.equal(results.filter(r => r.status === 201).length, 1);
  assert.ok(results.every(r => [200, 201, 409].includes(r.status)));
  const retry = await data(await f.call(input())); assert.equal(retry.idempotent, true); assert.equal(f.state.creates, 1);
  const differentClient = await data(await f.call(input({ canonical_client_id: OTHER, line_user_id: OTHER_LINE, per_rename: OTHER_NAME })), 409);
  assert.equal(differentClient.error, 'OWNER_JOB_CLIENT_CONFLICT');
  const changed = await data(await f.call(input({ brief: { ...input().brief, budget_thb: 16000 } })), 409);
  assert.equal(changed.error, 'OWNER_JOB_REQUEST_CONFLICT'); assert.equal(f.state.creates, 1);
});

test('a lost Airtable acknowledgement reconciles only a verified readback and never creates a second request', async t => {
  const f = fixture(t); f.state.loseResponse = true; f.state.hidden = true;
  const uncertain = await data(await f.call(input()), 503);
  assert.equal(uncertain.error, 'OWNER_JOB_REQUEST_UNCERTAIN'); assert.equal(uncertain.retryable, true);
  assert.equal(f.state.creates, 1); assert.equal(f.coordinators.get('owner_job_request:' + JOB).store.get('lease').status, 'uncertain');
  assert.equal((await f.call(input())).status, 503); assert.equal(f.state.creates, 1);
  f.state.hidden = false;
  const recovered = await data(await f.call(input())); assert.equal(recovered.idempotent, true); assert.equal(f.state.creates, 1);
  assert.equal(f.coordinators.get('owner_job_request:' + JOB).store.has('lease'), false);
});

test('a forged readback fingerprint or duplicate durable slot fails closed instead of reopening creation', async t => {
  const f = fixture(t); await data(await f.call(input()), 201);
  const p = JSON.parse(f.state.rows[0].fields.payload_json); p.model.reason = p.model.reason.replace('15000', '20000');
  f.state.rows[0].fields.payload_json = JSON.stringify(p);
  assert.equal((await f.call(input())).status, 409); assert.equal(f.state.creates, 1);
  f.state.rows.push(structuredClone(f.state.rows[0]));
  assert.equal((await f.call(null, { method: 'GET', query: '?owner_job=' + JOB })).status, 409);
  assert.equal((await f.call(input())).status, 409); assert.equal(f.state.creates, 1);
});
