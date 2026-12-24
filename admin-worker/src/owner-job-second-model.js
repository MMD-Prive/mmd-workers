// Add, change or remove the second model of a job. The customer's price stays on
// the first row and is edited with the normal form; this file only handles who
// the second model is and what that model is paid.
import { at, S, J, name, marker, reply, revision, validSession } from './owner-job-edit.js';
import { buildReconfirmSchedule } from './model-reconfirm-runtime.js';
import { pairedFirstId, pairedSecond, secondSessionId, withPairMarker } from '../../shared/paired-job.mjs';

const fail = (code, status = 409) => { throw Object.assign(Error(code), { status }); };
const recordId = id => /^rec[A-Za-z0-9]{14}$/.test(id || '');
const cents = value => Math.round(value * 100) / 100;
const money = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const MODEL = { name: 'fldShiT60bmCxFxRu', nickname: 'fld0maFkh4NHpsPxA', status: 'fldRcAE3bL8dKmURH' };
const X = { workLane: 'fldzYGziqLqTQaoaK', jobType: 'fldjK3U9bghnj7xUe', packageCode: 'fldp6xNSvxDh5pjR9', createdAt: 'flduULqxy2FIuJuaf' };
const RECONFIRM = { requiredAt: 'fldu1v7jHIllouI7g', reminderAt: 'fldPvRothitseULiN', overdueAt: 'fldVElAODigVt7AcR', notifiedAt: 'fldpKEJeqlocCkEqB',
  reminderNotifiedAt: 'fldXh5Nfz8ccc5bA3', opsAlertedAt: 'fldY1KdKxwLgBLOUV', followup: 'fldT59CDe9AMy3ciT', risk: 'fldamZExPJqSdVqZO', backup: 'fldHqmEiNo7LJbd9g' };
const JOB_WHEN = 'fldunoEkUHCE5CcaQ';
// Details of the appointment that both models share.
export const SHARED_FIELDS = Object.freeze([S.date, S.start, S.end, S.location, S.map, S.client, X.workLane, X.jobType, X.packageCode]);
const BEFORE_WORK = new Set(['', 'offered', 'confirmed', 'offer_declined', 'offer_expired']);
const ENDED = /cancel|void|refund|reject|complet|closed/i;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b === '' ? null : b ?? null);
const matches = (record, patch) => Object.entries(patch).every(([k, v]) => same(record?.fields?.[k] ?? (v === false ? false : null), v));

// Only the fields used here, so an unrelated calculated column never looks like a change.
const READ = { sessions: [...new Set([...Object.values(S), ...Object.values(X), ...Object.values(RECONFIRM)])], jobs: [...Object.values(J), JOB_WHEN] };
const one = async (env, table, field, id) => {
  const rows = (await at(env, table, { formula: `{${field}}="${id}"`, fields: READ[table] })).records || [];
  if (rows.length > 1) fail('job_not_unique');
  return rows[0] || null;
};

export async function loadPair(env, id) {
  if (!validSession(id)) fail('invalid_session', 400);
  const session = await one(env, 'sessions', S.id, id);
  if (!session) fail('job_not_unique', 404);
  if (pairedFirstId(session.fields)) fail('second_model_job');
  const secondId = secondSessionId(id);
  if (!validSession(secondId)) fail('invalid_session', 400);
  const [job, row, secondJob] = await Promise.all([
    one(env, 'jobs', J.id, id), one(env, 'sessions', S.id, secondId), one(env, 'jobs', J.id, secondId),
  ]);
  if (!job) fail('job_not_unique', 404);
  if (row && pairedFirstId(row.fields) !== id) fail('second_model_review_required');
  const attached = pairedSecond(session.fields);
  if (attached && !row) fail('second_model_review_required');
  return { session, job, second: { attached: Boolean(attached), session: row, job: secondJob } };
}

function refuseStarted(fields) {
  if (ENDED.test(name(fields[S.status])) || !BEFORE_WORK.has(name(fields[S.state]))) fail('job_already_started');
}
function assertPairable({ session: { fields: f }, second }) {
  refuseStarted(f);
  let source = {};
  try { source = f[S.source] ? JSON.parse(f[S.source]) : {}; } catch { fail('pricing_review_required'); }
  if (f[S.partner] || f[S.locked] || source.partner_record_id || source.source_kind === 'partner' ||
      marker(f[S.note] || f[S.notes], 'SIGIL Partner Snapshot v1')) fail('partner_settlement_review_required');
  if (!(f[S.payout] > 0) || !recordId(f[S.model]?.[0])) fail('pricing_review_required');
  if (second.attached) refuseStarted(second.session.fields);
}

export function projectPair(data) {
  const f = data.session.fields, attached = data.second.attached ? data.second.session.fields : null;
  let blocked = null;
  try { assertPairable(data); } catch (e) { blocked = e.message; }
  const models = [f, attached].filter(Boolean).map(x => ({ name: name(x[S.name]), confirmed: Boolean(x[S.ack]), state: name(x[S.state]) || null }));
  const waiting = models.filter(m => !m.confirmed || m.state === 'offer_declined' || m.state === 'offer_expired').map(m => m.name);
  return {
    blocked, models, confirmed: models.length - waiting.length, waiting_for: waiting,
    second: attached ? { session_id: attached[S.id], model_id: attached[S.model]?.[0] || '', model_name: name(attached[S.name]), payout: attached[S.payout] } : null,
  };
}

// Airtable holds times as a full timestamp or as HH:MM on the job date.
function range(fields) {
  const day = String(fields[S.date] || '').slice(0, 10);
  const parse = value => /^\d{1,2}:\d{2}$/.test(value || '') ? Date.parse(`${day}T${value.padStart(5, '0')}:00+07:00`) : Date.parse(value || '');
  const start = parse(fields[S.start]);
  let end = parse(fields[S.end]);
  if (end <= start) end += 86400000;
  return start < end ? { day, start, end } : { day, start: null };
}
export function timesOverlap(a, b) {
  const x = range(a), y = range(b);
  // Without both times the same day cannot be proven free.
  if (x.start === null || y.start === null) return x.day === y.day;
  return x.start < y.end && y.start < x.end;
}
export async function assertModelIsFree(env, modelId, job, ownIds) {
  const day = String(job[S.date] || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail('job_date_required');
  const near = n => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
  const { records } = await at(env, 'sessions', { complete: true, formula: `AND({${S.date}}>='${near(-1)}',{${S.date}}<='${near(1)}')`,
    fields: [S.id, S.model, S.date, S.start, S.end, S.status, S.state] });
  for (const { fields: f } of records) {
    if (ownIds.includes(f[S.id]) || !f[S.model]?.includes(modelId) || ENDED.test(name(f[S.status])) ||
        ['offer_declined', 'offer_expired'].includes(name(f[S.state]))) continue;
    if (timesOverlap(job, f)) fail('model_schedule_conflict');
  }
}

function checkBody(body) {
  const keys = ['session_id', 'revision', 'request_id', 'reason', 'action', 'model_id', 'payout'];
  if (!body || Object.keys(body).some(k => !keys.includes(k)) || !['set', 'remove'].includes(body.action) ||
      !/^[-\w]{16,80}$/.test(body.request_id || '') || typeof body.reason !== 'string' || body.reason.trim().length < 3 || body.reason.length > 300) fail('invalid_edit', 400);
  if (body.action === 'set' && !recordId(body.model_id)) fail('invalid_edit', 400);
  if (body.action === 'set' && !money(body.payout)) fail('invalid_amount', 400);
}

export function planSecondModel(data, body, model, actor, now) {
  checkBody(body);
  assertPairable(data);
  const f = data.session.fields, id = f[S.id], secondId = secondSessionId(id);
  const old = data.second.attached ? data.second.session.fields : null, row = data.second.session?.fields || {};
  if (body.action === 'remove' && !old) fail('second_model_missing');
  const target = model && name(model.fields[MODEL.name] || model.fields[MODEL.nickname]);
  if (body.action === 'set') {
    if (model?.id !== body.model_id || !target || /review|archive|media|deleted/i.test(target) || /inactive|reject|block|deleted/i.test(name(model.fields[MODEL.status]))) fail('model_unavailable', 400);
    if (f[S.model].includes(model.id)) fail('same_model_twice', 400);
    if (cents(f[S.payout] + body.payout) > f[S.amount]) fail('settlement_review_required');
  }
  const changed = body.action === 'remove' || old?.[S.model]?.[0] !== body.model_id || ['offer_declined', 'offer_expired'].includes(name(old[S.state]));
  const audit = '[MMD JOB EDIT v1] ' + JSON.stringify({ request_id: body.request_id, at: now, by: actor.id, reason: body.reason.trim(),
    second_model_name: body.action === 'set' ? target : null, second_model_before: old ? name(old[S.name]) : null, second_payout_thb: body.action === 'set' ? body.payout : null });
  const firstNote = (source, field) => [withPairMarker(source, body.action === 'set' ? { second: { session_id: secondId, model_id: body.model_id, model_name: target } } : null), field ? audit : ''].filter(Boolean).join('\n');
  const firstPatch = { [S.note]: firstNote(f[S.note], true), [S.notes]: firstNote(f[S.notes], !f[S.note]) };
  // The customer reads who is coming, so a different person needs a new confirmation.
  if (changed) Object.assign(firstPatch, { [S.customerAck]: null, [S.customerAckIp]: '', [S.ready]: false });
  const secondAudit = '[MMD JOB EDIT v1] ' + JSON.stringify({ request_id: body.request_id, at: now, by: actor.id, reason: body.reason.trim(), model_changed: changed });
  const secondNote = [withPairMarker(row[S.note], { first: { session_id: id } }), secondAudit].join('\n');
  let secondPatch, jobPatch;
  if (body.action === 'remove') {
    // A finished state frees the model's calendar; the row stays as the record of what happened.
    secondPatch = { [S.status]: 'Cancelled', [S.state]: 'offer_declined', [S.stateAt]: now, [S.note]: secondNote };
    jobPatch = {};
  } else {
    const schedule = buildReconfirmSchedule(f[S.date]);
    if (!schedule) fail('job_date_required');
    secondPatch = {
      [S.id]: secondId, ...Object.fromEntries(SHARED_FIELDS.map(k => [k, f[k] ?? null])),
      [S.model]: [body.model_id], [S.name]: target, [S.assigned]: target, [S.payout]: body.payout, [S.amount]: 0,
      [S.status]: 'Pending', [S.note]: secondNote,
      ...(changed ? { [S.state]: null, [S.stateAt]: null, [S.ack]: null, [S.ackIp]: '', [S.reconfirmAck]: null, [S.modelLink]: '',
        [S.reconfirm]: schedule.status, [RECONFIRM.requiredAt]: new Date(schedule.required_at).toISOString(),
        [RECONFIRM.reminderAt]: new Date(schedule.reminder_at).toISOString(), [RECONFIRM.overdueAt]: new Date(schedule.overdue_at).toISOString(),
        [RECONFIRM.notifiedAt]: null, [RECONFIRM.reminderNotifiedAt]: null, [RECONFIRM.opsAlertedAt]: null,
        [RECONFIRM.followup]: 'none', [RECONFIRM.risk]: 'normal', [RECONFIRM.backup]: false } : {}),
      ...(data.second.session ? {} : { [X.createdAt]: now }),
    };
    jobPatch = { [J.id]: secondId, [J.model]: [body.model_id], [J.name]: target, [J.location]: data.job.fields[J.location] ?? null, [JOB_WHEN]: data.job.fields[JOB_WHEN] ?? null };
  }
  if (Object.values({ ...firstPatch, ...secondPatch }).some(v => typeof v === 'string' && v.length > 7000)) fail('audit_capacity_reached');
  const names = second => [name(f[S.name]), second].filter(Boolean).join(' + ');
  const summary = (second, payout) => ({ model_name: names(second), amount: f[S.amount], payout: cents(f[S.payout] + (payout || 0)) });
  return { firstPatch, secondPatch, jobPatch, changed,
    before: summary(old && name(old[S.name]), old?.[S.payout]), after: body.action === 'set' ? summary(target, body.payout) : summary('', 0),
    result: { ok: true, session_id: id, second_session_id: secondId, second_model_name: body.action === 'set' ? target : null,
      second_payout: body.action === 'set' ? body.payout : 0, second_model_changed: changed, removed: body.action === 'remove', notification_sent: false } };
}

const upsert = async (env, table, field, id, patch) => {
  if (!Object.keys(patch).length) return;
  const row = await one(env, table, field, id);
  if (matches(row, patch)) return;
  // Airtable leaves an empty value out of a new row.
  if (row) await at(env, table, { id: row.id, patch });
  else await at(env, table, { create: Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== '')) });
  if (!matches(await one(env, table, field, id), patch)) fail('edit_recovery_required', 503);
};

// Runs inside the job's own journal, one request at a time.
export async function applySecondModel(env, storage, { body, actor }) {
  checkBody(body);
  const hash = await revision({ body, actor });
  const done = await storage.get('done:' + body.request_id);
  if (done) return done.hash === hash ? reply({ ...done.result, idempotent: true }) : reply({ ok: false, error: 'request_id_reused' }, 409);
  let journal = await storage.get('second:pending');
  if (journal && journal.hash !== hash) return reply({ ok: false, error: 'edit_recovery_required', request_id: journal.body.request_id }, 409);
  if (!journal) {
    const data = await loadPair(env, body.session_id);
    if (await revision(data) !== body.revision) return reply({ ok: false, error: 'job_changed_reload' }, 409);
    const model = body.action === 'set' ? await at(env, 'models', { id: body.model_id, fields: Object.values(MODEL) }) : null;
    const now = new Date().toISOString();
    const plan = planSecondModel(data, body, model, actor, now);
    if (body.action === 'set') await assertModelIsFree(env, body.model_id, data.session.fields, [body.session_id, secondSessionId(body.session_id)]);
    journal = { hash, body, actor, at: now, plan, firstRevision: await revision(data.session) };
    await storage.put('second:pending', journal);
  }
  const { plan } = journal, secondId = secondSessionId(body.session_id);
  const first = async () => {
    const row = await one(env, 'sessions', S.id, body.session_id);
    if (matches(row, plan.firstPatch)) return;
    if (await revision(row) !== journal.firstRevision) fail('edit_conflict_requires_review');
    await at(env, 'sessions', { id: row.id, patch: plan.firstPatch });
    if (!matches(await one(env, 'sessions', S.id, body.session_id), plan.firstPatch)) fail('edit_recovery_required', 503);
  };
  const second = async () => {
    await upsert(env, 'sessions', S.id, secondId, plan.secondPatch);
    await upsert(env, 'jobs', J.id, secondId, plan.jobPatch);
  };
  // The first row names the second model only while that model's row is complete.
  if (body.action === 'set') { await second(); await first(); } else { await first(); await second(); }
  await storage.put({
    ['audit:' + journal.at + ':' + body.request_id]: { at: journal.at, actor, body, before: plan.before, after: plan.after },
    ['done:' + body.request_id]: { hash, result: plan.result },
  });
  await storage.delete('second:pending');
  return reply(plan.result);
}
