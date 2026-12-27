import { resolvePerRenameAlias } from './per-rename-client-search.js';
import { handleAdminBroadcastRead } from './job-board-owner-publish.js';
import { sourcingBrief } from './applicant-matching.js';

const REC = /^rec[A-Za-z0-9]{14}$/;
const JOB = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const HASH = /^[a-f0-9]{64}$/;
const SOURCE = 'owner_job_board';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const iso = value => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));
const lineId = value => /^U[0-9a-f]{32}$/i.test(value || '') ? 'U' + value.slice(1).toLowerCase() : '';
const json = (value, status = 200) => Response.json(value, { status, headers: { 'cache-control': 'no-store, private' } });
const fail = (code, status = 409) => { throw Object.assign(new Error(code), { code, status }); };
const hash = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(x => x.toString(16).padStart(2, '0')).join('');

function text(value, max, code, required = true) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(code, 400);
  const result = value.trim().normalize('NFC').replace(/\s+/g, ' ');
  if (required && !result) fail(code, 400);
  return result;
}

// A malformed owner envelope must not fall back to a general customer request.
// null denotes the existing unbound customer-origin contract; false is invalid.
export function ownerJobRequestScope(payload) {
  if (payload?.source !== SOURCE) return null;
  const audit = payload.owner_assignment;
  if (!JOB.test(payload.source_job_id || '') || !REC.test(payload.canonical_client_id || '') ||
      !lineId(payload.line_user_id) || !/^req_[A-Za-z0-9_-]{12,80}$/.test(payload.request_id || '') ||
      payload.archival !== false || payload.quota_exempt !== true || payload.visibility !== 'internal_only' ||
      !object(audit) || audit.confirmed !== true || typeof audit.actor_id !== 'string' || !audit.actor_id.trim() ||
      !iso(audit.confirmed_at) || typeof audit.per_rename !== 'string' || !audit.per_rename.trim() ||
      !REC.test(audit.identity_index_record_id || '') || !REC.test(audit.identity_source_record_id || '') ||
      !iso(audit.job_updated_at) || !Number.isSafeInteger(audit.job_brief_revision) || audit.job_brief_revision < 1 ||
      !/^[A-Za-z0-9_-]{16,100}$/.test(audit.operation_id || '') || !HASH.test(audit.request_fingerprint || '')) return false;
  return { job_id: payload.source_job_id };
}

function inputBody(body) {
  if (!object(body) || body.confirmed !== true || !JOB.test(body.job_id || '') ||
      !REC.test(body.canonical_client_id || '') || !lineId(body.line_user_id) || !iso(body.expected_job_updated_at) || !object(body.brief)) fail('OWNER_JOB_REQUEST_INVALID', 400);
  const brief = {
    spec: text(body.brief.spec, 600, 'OWNER_JOB_SPEC_REQUIRED'),
    budget_thb: body.brief.budget_thb,
    starts_at: body.brief.starts_at,
    area: text(body.brief.area, 120, 'OWNER_JOB_AREA_REQUIRED'),
  };
  if (!Number.isSafeInteger(brief.budget_thb) || brief.budget_thb < 1 || brief.budget_thb > 10000000) fail('OWNER_JOB_BUDGET_REQUIRED', 400);
  if (typeof brief.starts_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d\+07:00$/.test(brief.starts_at) ||
      !Number.isFinite(Date.parse(brief.starts_at)) || new Date(Date.parse(brief.starts_at) + 7 * 3600000).toISOString().slice(0, 16) !== brief.starts_at.slice(0, 16)) fail('OWNER_JOB_TIME_INVALID', 400);
  return { job_id: body.job_id, expected_job_updated_at: body.expected_job_updated_at,
    canonical_client_id: body.canonical_client_id, per_rename: text(body.per_rename, 160, 'OWNER_JOB_CLIENT_REQUIRED'),
    line_user_id: lineId(body.line_user_id), brief };
}
const fingerprint = input => hash(JSON.stringify(input));
const eligible = job => job.public?.world === 'public' && ['job', 'recruitment'].includes(job.public?.listing_kind) && ['published', 'closed'].includes(job.status);
const revision = job => Number.isSafeInteger(job.public?.brief_revision) && job.public.brief_revision > 0 ? job.public.brief_revision : 1;

async function readJob(request, env, actor, jobId) {
  const response = await handleAdminBroadcastRead(new Request(new URL('/v1/admin/jobs/broadcast/' + encodeURIComponent(jobId), request.url)), env, actor);
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true || data.job?.id !== jobId || data.job.schema !== 'mmd_public_job_board_v2.job' || !iso(data.job.updated_at)) fail('OWNER_JOB_UNAVAILABLE', response.status === 404 ? 404 : 503);
  return data.job;
}

async function canonicalIdentity(env, input) {
  const result = await resolvePerRenameAlias(env, input.per_rename, { line_user_id: input.line_user_id }).catch(() => null);
  const record = result?.record;
  if (result?.state !== 'resolved' || record?.client_id !== input.canonical_client_id || record.per_rename_authoritative !== true ||
      record.per_rename?.trim().normalize('NFC').replace(/\s+/g, ' ') !== input.per_rename ||
      lineId(record.line_user_id) !== input.line_user_id || !REC.test(record.line_record_id || '') || !REC.test(record.per_rename_source_record_id || '')) fail('OWNER_JOB_CLIENT_UNVERIFIED');
  // The existing resolver tolerates an empty canonical LINE field for discovery.
  // Creation requires the canonical record itself to still hold this exact bind.
  const table = env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS || 'tblVv58TCbwh5j1fS';
  const fetcher = env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch.bind(env.AIRTABLE_HTTP) : fetch;
  const response = await fetcher('https://api.airtable.com/v0/' + encodeURIComponent(env.AIRTABLE_BASE_ID) + '/' + encodeURIComponent(table) + '/' + input.canonical_client_id,
    { headers: { authorization: 'Bearer ' + env.AIRTABLE_API_KEY, accept: 'application/json' } }).catch(() => null);
  const client = await response?.json().catch(() => null);
  if (!response?.ok || client?.id !== input.canonical_client_id || lineId(client.fields?.line_user_id || client.fields?.['LINE User ID']) !== input.line_user_id) fail('OWNER_JOB_CLIENT_UNVERIFIED');
  return record;
}

async function lease(env, jobId, action, operation = '', requestFingerprint = '', extra = {}) {
  if (!env.MEMBER_PAGES_REQUESTS?.fetch) fail('OWNER_JOB_REQUEST_COORDINATOR_UNAVAILABLE', 503);
  const response = await env.MEMBER_PAGES_REQUESTS.fetch(new Request('https://member-pages-worker.internal/__internal/admin/my-mmd/customer-request-mutation', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-mmd-internal-call': 'true', 'x-mmd-service-binding': 'admin-worker' },
    body: JSON.stringify({ action, scope: { type: 'owner_job_request', job_id: jobId }, operation_id: operation,
      mutation_fingerprint: requestFingerprint, ...extra }),
  })).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response || !data) fail('OWNER_JOB_REQUEST_COORDINATOR_UNAVAILABLE', 503);
  return { ...data, ok: response.ok && data.ok === true, statusCode: response.status };
}

async function findBinding(inbox, slot) {
  const query = new URLSearchParams({ filterByFormula: "{inbox_id}='" + slot + "'", pageSize: '2', maxRecords: '2' });
  const result = await inbox('', '?' + query);
  if (!Array.isArray(result.records) || result.offset) fail('OWNER_JOB_REQUEST_UNAVAILABLE', 503);
  if (result.records.length > 1) fail('OWNER_JOB_REQUEST_CONFLICT');
  return result.records[0] || null;
}

function recordPayload(record) {
  let payload;
  try { payload = JSON.parse(record?.fields?.payload_json); } catch { fail('OWNER_JOB_REQUEST_CONFLICT'); }
  const fields = record.fields;
  if (!REC.test(record.id || '') || fields.source !== 'admin_console' || fields.intent !== 'note_only' ||
      payload.schema !== 'mmd_customer_request_v1' || payload.request_type !== 'your_request' || !ownerJobRequestScope(payload) ||
      !Array.isArray(fields['Canonical Client']) || fields['Canonical Client'].length !== 1 || fields['Canonical Client'][0] !== payload.canonical_client_id ||
      lineId(fields.line_user_id) !== lineId(payload.line_user_id)) fail('OWNER_JOB_REQUEST_CONFLICT');
  return payload;
}

function binding(record, payload = recordPayload(record)) {
  const brief = sourcingBrief({ ...payload, status: 'received' });
  return { record_id: record.id, request_id: payload.request_id, canonical_client_id: payload.canonical_client_id,
    per_rename: payload.owner_assignment.per_rename, source_job_id: payload.source_job_id, status: payload.status,
    curated_source: brief ? { spec: brief.spec, budget: brief.budget, start: brief.start, area: brief.area } : null,
    url: '/internal/admin/my-mmd/your-request?q=' + encodeURIComponent(payload.request_id) };
}

async function verifyExisting(record, input, expectedFingerprint) {
  const payload = recordPayload(record);
  if (payload.source_job_id !== input.job_id || payload.canonical_client_id !== input.canonical_client_id) fail('OWNER_JOB_CLIENT_CONFLICT');
  const brief = sourcingBrief({ ...payload, status: 'received' });
  if (!brief || payload.owner_assignment.request_fingerprint !== expectedFingerprint ||
      await fingerprint({ job_id: payload.source_job_id, expected_job_updated_at: payload.owner_assignment.job_updated_at,
        canonical_client_id: payload.canonical_client_id, per_rename: payload.owner_assignment.per_rename, line_user_id: lineId(payload.line_user_id),
        brief: { spec: brief.spec, budget_thb: brief.budget, starts_at: brief.start, area: brief.area } }) !== expectedFingerprint) fail('OWNER_JOB_REQUEST_CONFLICT');
  return payload;
}

async function reconcile(env, jobId, payload) {
  const state = await lease(env, jobId, 'inspect');
  if (!state.ok) fail('OWNER_JOB_REQUEST_COORDINATOR_UNAVAILABLE', 503);
  if (!state.lease) return;
  const audit = payload.owner_assignment, current = state.lease;
  if (current.stage !== 'write_started' || current.operation_id !== audit.operation_id || current.mutation_fingerprint !== audit.request_fingerprint) fail('OWNER_JOB_REQUEST_IN_FLIGHT');
  const result = await lease(env, jobId, 'reconcile', audit.operation_id, audit.request_fingerprint, { readback_verified: true });
  if (!result.ok) {
    const latest = await lease(env, jobId, 'inspect');
    if (!latest.ok || latest.lease) fail('OWNER_JOB_REQUEST_UNCERTAIN', 503);
  }
}

export async function handleOwnerJobRequest(request, env, actor, { inbox }) {
  if (actor?.role !== 'owner' || !actor.id) return json({ ok: false, error: 'OWNER_REQUIRED' }, 403);
  try {
    if (request.method === 'GET') {
      const jobId = new URL(request.url).searchParams.get('owner_job');
      if (!JOB.test(jobId || '')) fail('OWNER_JOB_REQUEST_INVALID', 400);
      const job = await readJob(request, env, actor, jobId);
      const record = await findBinding(inbox, 'owner_job_' + await hash(jobId));
      if (record && recordPayload(record).source_job_id !== jobId) fail('OWNER_JOB_REQUEST_CONFLICT');
      return json({ ok: true, job: { id: job.id, updated_at: job.updated_at, brief_revision: revision(job), world: job.public?.world,
        status: job.status, title: job.public?.title || '', eligible: eligible(job) }, binding: record ? binding(record) : null,
        defaults: { spec: job.public?.required_appearance_profile || '', area: job.public?.area || '', starts_at: null, budget_thb: null } });
    }
    const input = inputBody(await request.json().catch(() => null));
    const expectedFingerprint = await fingerprint(input), slot = 'owner_job_' + await hash(input.job_id);
    const prior = await findBinding(inbox, slot);
    if (prior) {
      const payload = await verifyExisting(prior, input, expectedFingerprint);
      await canonicalIdentity(env, input);
      await reconcile(env, input.job_id, payload);
      return json({ ok: true, binding: binding(prior, payload), idempotent: true });
    }
    const pending = await lease(env, input.job_id, 'inspect');
    if (!pending.ok) fail('OWNER_JOB_REQUEST_COORDINATOR_UNAVAILABLE', 503);
    if (pending.lease) fail(pending.lease.stage === 'write_started' ? 'OWNER_JOB_REQUEST_UNCERTAIN' : 'OWNER_JOB_REQUEST_IN_FLIGHT', pending.lease.stage === 'write_started' ? 503 : 409);
    // A unique operation per attempt lets the existing coordinator fence even
    // simultaneous identical submissions. The durable slot is per job, so a
    // second Client cannot race a first Client's assignment.
    const operation = crypto.randomUUID();
    const begun = await lease(env, input.job_id, 'begin', operation, expectedFingerprint);
    if (!begun.ok) fail('OWNER_JOB_REQUEST_IN_FLIGHT');
    let writeStarted = false, reconciled = false;
    try {
      const raced = await findBinding(inbox, slot);
      if (raced) {
        const payload = await verifyExisting(raced, input, expectedFingerprint);
        await canonicalIdentity(env, input);
        return json({ ok: true, binding: binding(raced, payload), idempotent: true });
      }
      const job = await readJob(request, env, actor, input.job_id);
      if (!eligible(job)) fail('OWNER_JOB_NOT_ELIGIBLE');
      if (job.updated_at !== input.expected_job_updated_at) fail('OWNER_JOB_CHANGED');
      const identity = await canonicalIdentity(env, input);
      const createdAt = new Date().toISOString(), parts = input.brief.starts_at.slice(0, 16).split('T');
      const payload = { schema: 'mmd_customer_request_v1', request_id: 'req_owner_job_' + (await hash(input.job_id + ':' + input.canonical_client_id)).slice(0, 40),
        request_type: 'your_request', source: SOURCE, source_job_id: input.job_id, canonical_client_id: input.canonical_client_id,
        line_user_id: input.line_user_id, created_at: createdAt, status: 'received', archival: false, quota_exempt: true,
        model: { display_name: 'หาโมเดลใหม่ตามสเปก', social: '', audience: 'public',
          reason: 'คำขอหาโมเดลใหม่ สเปก ' + input.brief.spec + ' งบรวม ' + input.brief.budget_thb + ' บาท วันเวลา ' + parts[0] + ' ' + parts[1] + ' (Asia/Bangkok) ย่าน ' + input.brief.area },
        evidence_ids: [], visibility: 'internal_only', owner_assignment: { confirmed: true, actor_id: String(actor.id).slice(0, 120),
          confirmed_at: createdAt, per_rename: identity.per_rename.trim().normalize('NFC').replace(/\s+/g, ' '),
          identity_index_record_id: identity.line_record_id, identity_source_record_id: identity.per_rename_source_record_id,
          job_updated_at: job.updated_at, job_brief_revision: revision(job), operation_id: operation, request_fingerprint: expectedFingerprint } };
      if (!sourcingBrief(payload) || !ownerJobRequestScope(payload)) fail('OWNER_JOB_REQUEST_INVALID', 400);
      if (!(await lease(env, input.job_id, 'prepare', operation, expectedFingerprint)).ok) fail('OWNER_JOB_REQUEST_IN_FLIGHT');
      const currentJob = await readJob(request, env, actor, input.job_id);
      if (!eligible(currentJob) || currentJob.updated_at !== job.updated_at) fail('OWNER_JOB_CHANGED');
      if (!(await lease(env, input.job_id, 'write_started', operation, expectedFingerprint)).ok) fail('OWNER_JOB_REQUEST_COORDINATOR_UNAVAILABLE', 503);
      writeStarted = true;
      const fields = { inbox_id: slot, source: 'admin_console', intent: 'note_only', status: 'new', created_by: String(actor.id).slice(0, 120),
        line_user_id: input.line_user_id, line_id: payload.request_id, 'Canonical Client': [input.canonical_client_id],
        admin_note: 'Owner Job Board request · ' + input.job_id, payload_json: JSON.stringify(payload) };
      // A lost acknowledgement may still have written the row. Read the stable
      // slot before reporting success, and never issue a second create blindly.
      await inbox('', '', { method: 'POST', body: JSON.stringify({ fields, typecast: false }) }).catch(() => null);
      const readback = await findBinding(inbox, slot);
      if (!readback) fail('OWNER_JOB_REQUEST_UNCERTAIN', 503);
      const saved = await verifyExisting(readback, input, expectedFingerprint);
      if (saved.owner_assignment.operation_id !== operation) fail('OWNER_JOB_REQUEST_UNCERTAIN', 503);
      await reconcile(env, input.job_id, saved); reconciled = true;
      return json({ ok: true, binding: binding(readback, saved), idempotent: false }, 201);
    } finally {
      if (!reconciled) await lease(env, input.job_id, 'finish', operation, expectedFingerprint, { status: writeStarted ? 'uncertain' : 'aborted' }).catch(() => null);
    }
  } catch (error) {
    const code = /^[A-Z_]+$/.test(error?.code || '') ? error.code : 'OWNER_JOB_REQUEST_UNAVAILABLE';
    return json({ ok: false, error: code, ...(/UNCERTAIN|IN_FLIGHT|COORDINATOR_UNAVAILABLE/.test(code) ? { retryable: true } : {}) }, error?.status || 503);
  }
}
