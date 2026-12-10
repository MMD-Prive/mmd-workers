import { notificationDigest } from './payment-notification-outbox.mjs';
import { readCustomerCompletion } from './session-completion.mjs';

const ROOT = 'sigil-aftercare/v1/';
const AFTER_SEPARATION = new Set(['separated', 'under_review', 'payout_pending', 'closed']);
const ROLES = ['customer', 'model'];
const ACTIONS = ['approve_completion', 'submit_review', 'submit_complaint'];
const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const problem = (status, code) => Object.assign(new Error(code), { status, code });

export function sigilAftercareSessionId(url) {
  const values = url.searchParams.getAll('session_id');
  if (values.length !== 1 || !ID.test(values[0])) throw problem(400, 'session_id_invalid');
  return values[0];
}

export function sigilCompletion(fields = {}) {
  const state = fields.model_session_state;
  const proof = readCustomerCompletion(fields);
  if (state === 'work_finished') return { status: 'awaiting_separation', approved: false };
  if (!AFTER_SEPARATION.has(state)) return null;
  return {
    status: proof.approved ? 'confirmed' : state === 'separated' ? 'awaiting_customer' : 'checking',
    approved: proof.approved,
  };
}

function storage(env) {
  const bucket = env.SESSION_COMPLETION_STATE || env.PRIVATE_MODEL_MEDIA;
  if (!bucket?.get || !bucket?.put) throw problem(503, 'aftercare_storage_unavailable');
  return bucket;
}

async function keyOf(kind, sessionId, role) {
  const id = await notificationDigest(JSON.stringify([kind, sessionId, role]));
  return { id, key: ROOT + kind + '/' + id + '.json' };
}

async function read(bucket, key) {
  const object = await bucket.get(key);
  return object ? { value: JSON.parse(await object.text()), etag: object.etag } : null;
}

function assertContext(record, sessionId, role, subject) {
  if (!role || !ROLES.includes(role) || !subject || record?.fields?.session_id !== sessionId) {
    throw problem(404, 'session_not_found');
  }
  if (!AFTER_SEPARATION.has(record.fields.model_session_state)) throw problem(409, 'aftercare_not_available');
}

export async function readSigilParticipantAftercare(env, { record, sessionId, role, subject, readOnly }) {
  assertContext(record, sessionId, role, subject);
  const bucket = storage(env);
  const completion = sigilCompletion(record.fields);
  const subjectDigest = await notificationDigest(JSON.stringify([role, record.id, subject]));
  const receipt = async kind => {
    const { key } = await keyOf(kind, sessionId, role);
    const saved = (await read(bucket, key))?.value;
    return saved?.subject_digest === subjectDigest && saved.record_id === record.id ? saved : null;
  };
  const [modelReview, complaint] = await Promise.all([
    role === 'model' ? receipt('review') : null,
    receipt('complaint'),
  ]);
  const reviewed = role === 'customer' ? Boolean(readCustomerCompletion(record.fields).review?.ts) : Boolean(modelReview);
  return {
    role, completion, reviewed,
    complaint: complaint ? { reference: complaint.reference, status: complaint.status } : null,
    canApprove: !readOnly && role === 'customer' && completion.status === 'awaiting_customer',
    canReview: !readOnly && !reviewed && (role === 'model' || completion.approved),
    canComplain: !readOnly && !complaint,
  };
}

export async function readSigilAftercareInput(request) {
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw problem(403, 'origin_not_allowed');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw problem(415, 'unsupported_content_type');
  }
  const reader = request.body?.getReader();
  if (!reader) throw problem(400, 'aftercare_input_invalid');
  const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 12000) {
        await reader.cancel();
        throw problem(413, 'aftercare_input_too_large');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally { reader.releaseLock(); }
  let input;
  try { input = JSON.parse(text); } catch { throw problem(400, 'aftercare_input_invalid'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw problem(400, 'aftercare_input_invalid');
  return input;
}

export async function submitSigilAftercare(env, context, input, writeCustomerCompletion = null) {
  const { record, sessionId, role, subject, readOnly } = context;
  assertContext(record, sessionId, role, subject);
  if (readOnly) throw problem(401, 'session_refresh_required');
  const { action } = input;
  if (!ACTIONS.includes(action) ||
      Object.keys(input).some(key => !['action', 'message', 'rating', 'confirm_completed'].includes(key))) {
    throw problem(400, 'aftercare_input_invalid');
  }
  if (action === 'approve_completion') {
    if (role !== 'customer' || input.confirm_completed !== true || !writeCustomerCompletion) {
      throw problem(400, 'completion_confirmation_required');
    }
    return writeCustomerCompletion({ action });
  }

  const message = clean(input.message, 2000);
  const rating = input.rating == null || input.rating === '' ? null : input.rating;
  const review = action === 'submit_review';
  if (review && rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    throw problem(400, 'rating_invalid');
  }
  if (!message && (!review || rating === null)) throw problem(400, 'message_or_rating_required');

  if (review && role === 'customer') {
    if (!writeCustomerCompletion) throw problem(503, 'completion_unavailable');
    return writeCustomerCompletion({ action, message, rating });
  }
  const bucket = storage(env);
  const kind = review ? 'review' : 'complaint';
  const { key, id } = await keyOf(kind, sessionId, role);
  const subjectDigest = await notificationDigest(JSON.stringify([role, record.id, subject]));
  const receipt = {
    id, kind, session_id: sessionId, record_id: record.id, role, subject_digest: subjectDigest,
    message, rating: review ? rating : null, submitted_at: new Date().toISOString(),
    status: 'received', reference: kind === 'complaint' ? 'AC-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase() : null,
  };
  const stored = await bucket.put(key, JSON.stringify(receipt), { onlyIf: { etagDoesNotMatch: '*' } });
  const saved = stored ? receipt : (await read(bucket, key))?.value;
  if (saved?.subject_digest !== subjectDigest || saved.record_id !== record.id) {
    throw problem(409, 'aftercare_record_unavailable');
  }
  return { ok: true, ...(review ? { reviewed: true } : { complaint: { reference: saved.reference, status: saved.status } }) };
}

const ownerItem = ({ subject_digest, record_id, ...item }) => item;

export async function readSigilOwnerAftercare(env, { sessionId = '', cursor = '' } = {}) {
  const bucket = storage(env);
  if (sessionId) {
    if (!ID.test(sessionId)) throw problem(400, 'session_id_invalid');
    const keys = await Promise.all([
      keyOf('review', sessionId, 'model'),
      ...ROLES.map(role => keyOf('complaint', sessionId, role)),
    ]);
    const items = await Promise.all(keys.map(async ({ key }) => (await read(bucket, key))?.value || null));
    return { items: items.filter(Boolean).map(ownerItem), next_cursor: null };
  }
  if (cursor.length > 900 || !bucket.list) throw problem(400, 'aftercare_cursor_invalid');
  const page = await bucket.list({ prefix: ROOT + 'complaint/', limit: 20, ...(cursor ? { cursor } : {}) });
  const items = await Promise.all(page.objects.map(async ({ key }) => (await read(bucket, key))?.value || null));
  return { items: items.filter(Boolean).map(ownerItem), next_cursor: page.truncated ? page.cursor : null };
}

export async function resolveSigilOwnerComplaint(env, actor, { id, resolution }) {
  if (!/^[a-f0-9]{64}$/.test(id || '') || clean(resolution, 1000).length < 5) {
    throw problem(400, 'case_resolution_required');
  }
  const bucket = storage(env);
  const key = ROOT + 'complaint/' + id + '.json';
  const original = await read(bucket, key);
  if (!original?.value || original.value.id !== id) throw problem(404, 'case_not_found');
  if (original.value.status === 'resolved') return ownerItem(original.value);
  const value = {
    ...original.value, status: 'resolved', resolution: clean(resolution, 1000),
    resolved_at: new Date().toISOString(), resolved_by: actor.id,
  };
  if (!await bucket.put(key, JSON.stringify(value), { onlyIf: { etagMatches: original.etag } })) {
    throw problem(409, 'case_changed_retry');
  }
  return ownerItem(value);
}

export function sigilAftercareJson(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer' } });
}

export function sigilAftercareError(error) {
  return sigilAftercareJson({ ok: false, error: error.status ? (error.code || error.message) : 'aftercare_unavailable' }, error.status || 503);
}
