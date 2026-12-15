import { resolvePublicCanonicalModel } from './model-first-time-activation.js';
import { PUBLIC_MODEL_REVIEW_FIELDS as F, PUBLIC_MODEL_ASSET_FIELDS as A } from './public-model-application-review.js';
import { dispatchPaymentNotification, drainPaymentNotifications, readPaymentNotification, notificationDigest } from '../../shared/payment-notification-outbox.mjs';

export const JOB_BOARD_CURATED_ADMISSION_PATH = '/__internal/job-board/curated-admission';
const ROOT = 'public-job-board/v2';
const APPLICATIONS = 'tblwUa8ySWln8OfaJ';
const ASSETS = 'tblEhg3dsFzPERpNQ';
const LANE = 'job-board-curated-release';
const REC = /^rec[A-Za-z0-9]{14,24}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const TRANSFER = /^jbc_[a-f0-9]{32}$/;
const FINAL = /^[a-f0-9]{32}$/;
const HASH = /^[a-f0-9]{64}$/;
const MAX_BYTES = 25 * 1024 * 1024;
const PHOTO_TYPES = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/heic', 'heic'], ['image/heif', 'heif']]);
const CLIP_TYPES = new Map([['video/mp4', 'mp4'], ['video/quicktime', 'mov'], ['video/webm', 'webm']]);
const clean = (value, max = 1000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const ensure = (condition, code, status = 409) => { if (!condition) throw Object.assign(new Error(code), { status, code }); };
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff' } });
const failure = error => json({ ok: false, error: error?.code || 'curated_admission_unavailable' }, error?.status || 503);
const sameSource = (item, source) => item?.job_id === source.job_id && item?.application_ref === source.application_ref;
const applicationId = transfer => `pma_jb_${transfer.slice(4)}`;
const modelKey = transfer => `mdl_pub_app_jb_${transfer.slice(4)}`;
const parse = value => { try { const result = typeof value === 'string' ? JSON.parse(value) : value; return object(result) ? result : {}; } catch { return {}; } };

function validateReference(input) {
  ensure(object(input) && TRANSFER.test(input.transfer_id || '') && FINAL.test(input.finalization_id || ''), 'invalid_curated_reference', 400);
  ensure(['prepare', 'notify_release', 'notify_status', 'notify_availability', 'complete'].includes(input.action), 'invalid_curated_action', 400);
  const allowed = input.action === 'complete'
    ? ['action', 'transfer_id', 'finalization_id', 'operation_id', 'extras', 'future_matching_consent']
    : ['action', 'transfer_id', 'finalization_id'];
  ensure(Object.keys(input).every(key => allowed.includes(key)), 'unsupported_curated_field', 400);
  if (input.action === 'complete') {
    ensure(/^[A-Za-z0-9_-]{16,128}$/.test(input.operation_id || '') && typeof input.future_matching_consent === 'boolean', 'invalid_curated_completion', 400);
    ensure(object(input.extras) && Object.keys(input.extras).every(key => ['occupation', 'work_scope', 'available_at', 'note'].includes(key)), 'invalid_curated_extras', 400);
    for (const [key, max] of [['occupation', 160], ['work_scope', 1500], ['available_at', 120], ['note', 1000]]) {
      ensure(input.extras[key] === undefined || typeof input.extras[key] === 'string' && input.extras[key].length <= max, 'invalid_curated_extras', 400);
    }
  }
  return input;
}

export async function handleJobBoardCuratedAdmission(request, env) {
  if (request.method !== 'POST' || new URL(request.url).hostname !== 'model-auth.internal' || request.headers.get('x-mmd-service-caller') !== 'public-access-worker') {
    return json({ ok: false, error: 'service_auth_required' }, 403);
  }
  try {
    const input = validateReference(await request.json().catch(() => null));
    if (input.action === 'notify_status' || input.action === 'notify_availability') return json(await notifyStatus(env, input));
    const namespace = env.MODEL_ACTIVATION_COORDINATOR;
    ensure(namespace?.idFromName && namespace?.get, 'activation_coordinator_not_ready', 503);
    // Notification delivery has its own lane: copying media never holds a queue-release notice.
    const name = input.action === 'notify_release' ? `job-board-curated-notice:${input.transfer_id}:${input.finalization_id}` : `job-board-curated:${input.transfer_id}`;
    return await namespace.get(namespace.idFromName(name)).fetch('https://model-activation.internal/job-board-curated', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    });
  } catch (error) { return failure(error); }
}

export async function handleJobBoardCuratedDurableMutation(state, env, input) {
  try {
    validateReference(input);
    const source = await readTrustedSource(env, input);
    if (input.action === 'notify_release') return json(await notifyRelease(env, input, source));
    if (input.action === 'complete') return json(await completeAdmission(state, env, input, source));
    return json(await prepareAdmission(env, input, source));
  } catch (error) { return failure(error); }
}

async function readJson(bucket, key) {
  ensure(bucket?.get, 'curated_source_store_unavailable', 503);
  const value = await bucket.get(key);
  if (!value) return null;
  try { return JSON.parse(await value.text()); } catch { throw Object.assign(new Error('curated_source_invalid'), { code: 'curated_source_invalid', status: 409 }); }
}

async function readTrustedSource(env, input) {
  const bucket = env.JOB_BOARD_COMPCARDS;
  const prefill = await readJson(bucket, `${ROOT}/curated-prefills/${input.transfer_id}.json`);
  ensure(prefill?.schema === 'mmd_job_board_curated_prefill_v1' && prefill.transfer_id === input.transfer_id &&
    REF.test(prefill.job_id || '') && REF.test(prefill.application_ref || '') && !prefill.application_ref.startsWith('APP-CONTACT-'), 'curated_prefill_unavailable');
  ensure(input.transfer_id === `jbc_${(await notificationDigest(`${prefill.job_id}:${prefill.application_ref}`)).slice(0, 32)}`, 'curated_source_mismatch');
  const proof = await readJson(bucket, `${ROOT}/curated-finalizations/${input.finalization_id}.json`);
  const firstFinalId = prefill.source?.finalization_id;
  ensure(FINAL.test(firstFinalId || '') && (input.action === 'notify_release' || firstFinalId === input.finalization_id), 'curated_source_mismatch');
  const firstProof = firstFinalId === input.finalization_id ? proof : await readJson(bucket, `${ROOT}/curated-finalizations/${firstFinalId}.json`);
  const firstCandidate = assertReleasedProof(firstProof, firstFinalId, prefill);
  const candidate = assertReleasedProof(proof, input.finalization_id, prefill);
  ensure(prefill.source?.presentation_id === firstProof.presentation_id && prefill.source?.finalized_at === firstProof.finalized_at &&
    prefill.review?.status === 'shortlisted' && prefill.review.repeat_review_required === false, 'curated_source_mismatch');
  const row = await readJson(bucket, `${ROOT}/applications/${prefill.job_id}/${prefill.application_ref}.json`);
  ensure(row?.schema === 'mmd_public_job_board_v2.application' && sameSource(row, prefill) && row.application_kind !== 'direct_contact' &&
    row.submission_status === 'submitted' && row.applicant?.share_profile_consent === true && prefill.profile?.share_profile_consent === true &&
    !['owner_rejected', 'identity_review_required'].includes(row.workflow_status), 'curated_source_consent_required');
  ensure(['nickname', 'line_id', 'phone'].every(field => row.applicant[field] === prefill.profile[field]), 'curated_contact_changed');
  ensure(Array.isArray(row.uploads) && Array.isArray(prefill.uploads) && row.uploads.length <= 10 && prefill.uploads.length === row.uploads.length, 'curated_media_invalid');
  const used = new Set();
  const uploads = prefill.uploads.map(upload => {
    const original = row.uploads.find(item => item.slot === upload?.slot);
    const slot = upload?.slot, mime = upload?.content_type;
    const kind = slot === 9 ? 'clip' : slot === 10 ? 'document' : 'photo';
    const ext = (kind === 'clip' ? CLIP_TYPES : PHOTO_TYPES).get(mime);
    ensure(Number.isInteger(slot) && slot >= 1 && slot <= 10 && !used.has(slot) && ext && HASH.test(upload.sha256 || '') &&
      Number.isInteger(upload.bytes) && upload.bytes > 0 && upload.bytes <= MAX_BYTES &&
      upload.key === `${ROOT}/private-media/${prefill.job_id}/${prefill.application_ref}/${slot}.${ext}` && original &&
      ['key', 'sha256', 'content_type', 'bytes'].every(field => original[field] === upload[field]), 'curated_media_invalid');
    used.add(slot);
    return { ...upload, kind, ext, role: kind === 'clip' ? 'other_clip' : kind === 'document' ? 'other_document' : 'other_photo' };
  });
  const approvedPhotos = candidate.photos;
  for (const photos of [approvedPhotos, firstCandidate.photos]) {
    ensure(Array.isArray(photos) && photos.length > 0 && photos.length <= 4 && new Set(photos.map(item => item.slot)).size === photos.length &&
      photos.every(photo => Number.isInteger(photo.slot) && photo.slot >= 1 && photo.slot <= 8 && HASH.test(photo.sha256 || '') && uploads.some(upload => upload.slot === photo.slot && upload.sha256 === photo.sha256)), 'curated_photo_proof_required');
  }
  ensure(clean(prefill.profile.nickname, 80) && (clean(prefill.profile.line_id, 120) || clean(prefill.profile.phone, 40)), 'curated_profile_invalid');
  return { prefill, proof, row, uploads, approvedPhotos };
}

function assertReleasedProof(proof, finalId, prefill) {
  ensure(proof?.schema === 'mmd_job_board_curated_finalization_v1' && proof.finalization_id === finalId && FINAL.test(proof.presentation_id || '') &&
    Number.isFinite(Date.parse(proof.finalized_at)) && Array.isArray(proof.selected) && Array.isArray(proof.released) && Array.isArray(proof.source_candidates), 'curated_finalization_required');
  const candidates = proof.source_candidates.filter(item => sameSource(item, prefill));
  ensure(candidates.length === 1 && proof.released.filter(item => sameSource(item, prefill)).length === 1 && !proof.selected.some(item => sameSource(item, prefill)), 'curated_release_required');
  return candidates[0];
}

async function airtable(env, table, { recordId = '', formula = '', fields = null, method = fields ? 'POST' : 'GET', fieldIds = true } = {}) {
  const key = clean(env.AIRTABLE_API_KEY, 2000);
  const base = clean(env.AIRTABLE_BASE_ID, 120) || 'appsV1ILPRfIjkaYg';
  ensure(key, 'curated_airtable_unavailable', 503);
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(base)}/${encodeURIComponent(table)}${recordId ? `/${encodeURIComponent(recordId)}` : ''}`);
  if (fieldIds) url.searchParams.set('returnFieldsByFieldId', 'true');
  if (formula) { url.searchParams.set('filterByFormula', formula); url.searchParams.set('maxRecords', '2'); url.searchParams.set('pageSize', '2'); }
  const fetcher = typeof env.AIRTABLE_FETCH === 'function' ? env.AIRTABLE_FETCH : fetch;
  const response = await fetcher(url.toString(), { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    ...(fields ? { body: JSON.stringify({ ...(recordId ? { fields } : { records: [{ fields }] }), typecast: false }) } : {}), signal: AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => null);
  ensure(response.ok && object(data), 'curated_airtable_unavailable', 503);
  return data;
}

async function findRecord(env, table, field, value) {
  const data = await airtable(env, table, { formula: `{${field}}='${value}'` });
  ensure(Array.isArray(data.records) && data.records.length <= 1, 'curated_record_collision');
  return data.records[0] || null;
}

async function createRecord(env, table, fields) {
  const result = await airtable(env, table, { fields });
  ensure(result.records?.length === 1 && REC.test(result.records[0].id || ''), 'curated_airtable_unavailable', 503);
  return result.records[0];
}

function sourceModelId(row) {
  const id = clean(row.identity?.verified_model_record_id, 64);
  if (!id) return '';
  ensure(REC.test(id) && (['VERIFIED_LINE_MODEL', 'APPROVED_LINKED_MODEL'].includes(row.identity?.identity_class) ||
    row.identity?.binding_source === 'owner_decision' && row.owner_decision?.decision === 'bind_to_existing_model'), 'curated_identity_unverified');
  return id;
}

async function readModel(env, id) {
  const model = await airtable(env, clean(env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS, 120) || 'Models', { recordId: id, fieldIds: false });
  ensure(model.id === id && object(model.fields), 'curated_model_unavailable', 503);
  return model;
}

const stableModelId = model => clean(model.fields?.fldVWbT0gsSe0hn7Q || model.fields?.model_record_id, 120) || model.id;
const modelLineId = (env, model) => clean(model.fields?.[clean(env.AT_MODELS__LINE_USER_ID, 120) || 'line_user_id'], 80);

function assertApplicationSource(application, input, source) {
  const payload = parse(application.fields?.[F.payloadJson]);
  ensure(application.fields?.[F.applicationId] === applicationId(input.transfer_id) && application.fields?.[F.applicationType] === 'public_model' &&
    payload.job_board_transfer_id === input.transfer_id && payload.job_id === source.prefill.job_id && payload.source_application_ref === source.prefill.application_ref &&
    application.fields?.[F.reviewStatus] === 'accepted' && application.fields?.[F.intakeStatus] === 'approved', 'curated_application_state_changed');
  ensure(payload.admission_round === undefined || payload.admission_round === 'R2', 'curated_application_state_changed');
  return payload;
}

async function copyMedia(env, input, source, upload) {
  ensure(env.PUBLIC_MODEL_UPLOADS_R2?.get && env.PUBLIC_MODEL_UPLOADS_R2?.put, 'curated_media_store_unavailable', 503);
  const original = await env.JOB_BOARD_COMPCARDS.get(upload.key);
  ensure(original && original.size === upload.bytes && (!original.httpMetadata?.contentType || original.httpMetadata.contentType === upload.content_type), 'curated_media_changed');
  const bytes = await original.arrayBuffer();
  ensure(bytes.byteLength === upload.bytes && await byteDigest(bytes) === upload.sha256, 'curated_media_changed');
  const key = `public-model/v1/job-board/${input.transfer_id}/${upload.slot}-${upload.sha256}.${upload.ext}`;
  let copied = await env.PUBLIC_MODEL_UPLOADS_R2.get(key);
  if (!copied) {
    await env.PUBLIC_MODEL_UPLOADS_R2.put(key, bytes, { onlyIf: { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: upload.content_type }, customMetadata: { sha256: upload.sha256, transfer_id: input.transfer_id, source_job_id: source.prefill.job_id, source_application_ref: source.prefill.application_ref } });
    copied = await env.PUBLIC_MODEL_UPLOADS_R2.get(key);
  }
  ensure(copied?.size === upload.bytes && await byteDigest(await copied.arrayBuffer()) === upload.sha256, 'curated_media_copy_unverified', 503);
  const assetId = `pmua_jb_${(await notificationDigest(`${input.transfer_id}:${upload.slot}`)).slice(0, 32)}`;
  const existing = await findRecord(env, ASSETS, 'asset_id', assetId);
  if (existing) {
    ensure(existing.fields?.[A.applicationId] === applicationId(input.transfer_id) && existing.fields?.[A.objectKey] === key &&
      existing.fields?.[A.contentType] === upload.content_type && existing.fields?.[A.fileSize] === upload.bytes, 'curated_asset_collision');
    return;
  }
  await createRecord(env, ASSETS, {
    [A.assetId]: assetId, [A.applicationId]: applicationId(input.transfer_id), [A.kind]: upload.kind === 'clip' ? 'video' : upload.kind, [A.role]: upload.role,
    [A.fileName]: `job-board-${upload.slot}.${upload.ext}`, [A.contentType]: upload.content_type, [A.fileSize]: upload.bytes,
    [A.bucket]: 'mmd-private-public-model-uploads', [A.objectKey]: key, [A.uploadStatus]: 'attached',
    [A.reviewStatus]: source.approvedPhotos.some(photo => photo.slot === upload.slot && photo.sha256 === upload.sha256) ? 'approved' : 'pending_review',
    [A.uploadedAt]: source.proof.finalized_at,
  });
}

async function byteDigest(bytes) {
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(result)].map(value => value.toString(16).padStart(2, '0')).join('');
}

async function prepareAdmission(env, input, source) {
  const id = applicationId(input.transfer_id);
  let application = await findRecord(env, APPLICATIONS, 'application_id', id);
  const reused = Boolean(application);
  const priorPayload = application ? assertApplicationSource(application, input, source) : null;
  const linked = application?.fields?.[F.canonicalModel];
  ensure(linked === undefined || Array.isArray(linked) && linked.length <= 1 && linked.every(value => REC.test(value)), 'curated_model_ambiguous');
  const verified = sourceModelId(source.row);
  if (linked?.length && verified) ensure(linked[0] === verified, 'curated_identity_changed');
  const knownModel = linked?.[0] || verified;
  const checkedModel = knownModel ? await assertUnselectedModel(env, source, knownModel) : null;
  // Numeric GWs/EMs working names remain reserved; a known canonical identity is reused as-is.
  if (!linked?.length && !verified) ensure(!/^(?:gws|ems)\s*-?\s*\d{1,6}$/i.test(clean(source.prefill.profile.nickname, 80)), 'reserved_working_name');
  // Recheck bytes even on a retry; an accepted record is never proof of a successful copy.
  for (const upload of source.uploads) await copyMedia(env, input, source, upload);
  if (!application) {
    const p = source.prefill.profile;
    const payload = { form_version: 'job-board-curated-continuation-v1', application_type: 'public_model', application_source: 'job_board', admission_round: 'R2',
      job_id: source.prefill.job_id, source_application_ref: source.prefill.application_ref, job_board_transfer_id: input.transfer_id,
      nickname: clean(p.nickname, 80), age: p.age, height_cm: p.height_cm, weight_kg: p.weight_kg, location: clean(p.area, 120),
      work_scope: clean(p.work_scope, 1500), available_at: clean(p.available_at, 40), referral: clean(p.referral, 120),
      share_profile_consent: true, mmd_nonmember_profile_image_consent: false, mmd_public_promo_consent_status: 'not_granted',
      shortlist_review: { presentation_id: source.proof.presentation_id, finalization_id: source.proof.finalization_id, finalized_at: source.proof.finalized_at,
        photos: source.approvedPhotos, repeat_review_required: false },
    };
    const fields = { [F.applicationId]: id, [F.applicationType]: 'public_model', [F.nickname]: payload.nickname,
      [F.payloadJson]: JSON.stringify(payload), [F.status]: 'Approved', [F.reviewStatus]: 'accepted', [F.intakeStatus]: 'approved',
      [F.handler]: 'job_board_curated', [F.submittedAt]: source.row.created_at || source.proof.finalized_at, [F.createdAt]: new Date().toISOString(),
      [F.photoCount]: source.uploads.filter(item => item.kind === 'photo').length, [F.documentCount]: source.uploads.filter(item => item.kind === 'document').length,
      [F.notes]: `Accepted from reviewed shortlist ${source.proof.presentation_id}; Final ${input.finalization_id}. No repeat application review or public publication grant.`,
      fldglLr49Qn1V16vI: true, fldUMJEUVK3GNmomA: false, fldsD2K6T1UGyggvp: 'not_granted',
    };
    for (const [field, value] of [[F.phone, clean(p.phone, 40)], [F.lineId, clean(p.line_id, 120)], [F.location, payload.location]]) if (value) fields[field] = value;
    if (Number.isFinite(p.age)) fields[F.age] = p.age;
    if (Number.isFinite(p.height_cm)) fields[F.height] = p.height_cm;
    application = await createRecord(env, APPLICATIONS, fields);
  } else if (priorPayload.admission_round !== 'R2') {
    // Resume an already accepted source-scoped intake without repeating its review.
    await airtable(env, APPLICATIONS, { recordId: application.id, method: 'PATCH', fields: {
      [F.payloadJson]: JSON.stringify({ ...priorPayload, admission_round: 'R2' }),
    } });
  }
  let model, created = false;
  if (checkedModel) model = checkedModel;
  else {
    const resolved = await resolvePublicCanonicalModel(env, { model_key: modelKey(input.transfer_id), working_name: clean(source.prefill.profile.nickname, 80) });
    ensure(resolved.ok && REC.test(resolved.model_record_id || ''), resolved.error || 'curated_model_unavailable', resolved.status || 503);
    model = await readModel(env, resolved.model_record_id); created = resolved.created === true;
  }
  ensure(model && REC.test(model.id || ''), 'curated_model_unavailable', 503);
  if (!linked?.length) await airtable(env, APPLICATIONS, { recordId: application.id, method: 'PATCH', fields: {
    [F.canonicalModel]: [model.id], [F.handoffStatus]: /^U[0-9a-f]{32}$/i.test(modelLineId(env, model)) ? 'linked' : 'ready',
  } });
  return { ok: true, application_id: id, admission_round: 'R2', model_record_id: model.id, model_id: stableModelId(model), reused: reused || !created,
    repeat_review_required: false, publishes_model: false, line_binding_changed: false };
}

async function completeAdmission(state, env, input, source) {
  ensure(state?.storage?.get && state?.storage?.put, 'curated_completion_store_unavailable', 503);
  const application = await findRecord(env, APPLICATIONS, 'application_id', applicationId(input.transfer_id));
  ensure(application, 'curated_admission_not_ready');
  const payload = assertApplicationSource(application, input, source);
  ensure(Array.isArray(application.fields[F.canonicalModel]) && application.fields[F.canonicalModel].length === 1 && REC.test(application.fields[F.canonicalModel][0]), 'curated_admission_not_ready');
  const verified = sourceModelId(source.row), linked = application.fields[F.canonicalModel][0];
  if (verified) ensure(linked === verified, 'curated_identity_changed');
  await assertUnselectedModel(env, source, linked);
  const extras = Object.fromEntries(Object.keys(input.extras).sort().map(key => [key, input.extras[key].trim()]));
  const hash = await notificationDigest(JSON.stringify({ extras, future_matching_consent: input.future_matching_consent }));
  const receiptKey = `curated-completion:${input.operation_id}`;
  const prior = await state.storage.get(receiptKey);
  ensure(!prior || prior.hash === hash, 'curated_operation_conflict');
  if (prior?.complete) return { ...prior.result, reused: true };
  const now = prior?.created_at || new Date().toISOString();
  const latest = payload.curated_continuation;
  if (prior) ensure(!latest || latest.operation_id === input.operation_id || Date.parse(latest.updated_at) < Date.parse(now), 'curated_completion_superseded');
  await state.storage.put(receiptKey, { hash, created_at: now, complete: false });
  const continuation = { extras: { ...(object(latest?.extras) ? latest.extras : {}), ...extras }, future_matching_consent: input.future_matching_consent,
    consent_at: now, updated_at: now, operation_id: input.operation_id, operation_hash: hash };
  const fields = { [F.payloadJson]: JSON.stringify({ ...payload, admission_round: 'R2', curated_continuation: continuation }) };
  if (Object.hasOwn(extras, 'occupation')) fields[F.occupation] = extras.occupation;
  await airtable(env, APPLICATIONS, { recordId: application.id, method: 'PATCH', fields });
  const result = { ok: true, application_id: applicationId(input.transfer_id), admission_round: 'R2', model_record_id: application.fields[F.canonicalModel][0],
    future_matching_consent: input.future_matching_consent, repeat_review_required: false, reused: false };
  await state.storage.put(receiptKey, { hash, created_at: now, complete: true, result });
  return result;
}

function continuationUrl(source) {
  let url;
  try { url = new URL(source.prefill.continuation?.url); } catch { ensure(false, 'curated_invitation_unavailable', 503); }
  ensure(url.protocol === 'https:' && !url.username && !url.password && !url.port && ['mmdbkk.com', 'www.mmdbkk.com', 'sigil.mmdbkk.com'].includes(url.hostname) &&
    Date.parse(source.prefill.continuation?.expires_at) > Date.now(), 'curated_invitation_unavailable', 503);
  return url.toString();
}

// Only a dedicated Model channel is eligible. Never use the customer OA or
// retry an ambiguous Events send via a second channel token.
function modelLineTransport(env) {
  if (clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN,5000)) return 'local';
  if (env.EVENTS_WORKER?.fetch && clean(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY,5000)) return 'events';
  return null;
}

async function viaModelEvents(env, input, source, recipient) {
  const {title, date, time} = source.job || {};
  const body = {
    kind:source.kind, model_record_id:source.model_record_id, recipient_hash:recipient,
    event_id:input.finalization_id, transfer_id:input.transfer_id, job_id:source.reference.job_id,
    application_ref:source.reference.application_ref, title:clean(title,160), date:clean(date,80), time:clean(time,80),
    ...(source.kind === 'selected' ? {} : {url:source.url}),
  };
  try {
    const result = await env.EVENTS_WORKER.fetch(new Request('https://events-worker.internal/__internal/model/job-board/line', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(16000),
      headers:{'content-type':'application/json','x-mmd-service-caller':'admin-worker',
        'x-internal-token':clean(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY,5000)},
      body:JSON.stringify(body),
    }));
    const data = await result.json().catch(()=>null);
    if (result.ok && data?.ok === true && data.status === 'sent') return 'sent';
    if (data?.ok === false && /^(contact_unverified|line_http_[45][0-9]{2}|line_runtime_unavailable|invalid_notice)$/.test(data.status)) return data.status;
    return [401,403,404].includes(result.status) ? 'line_runtime_unavailable' : 'line_uncertain';
  } catch { return 'line_uncertain'; }
}

const retryLine = status => status === 'line_uncertain' || /^line_http_(429|5[0-9]{2})$/.test(status);

async function notifyRelease(env, input, source) {
  const id = sourceModelId(source.row);
  if (!id) return { ok: true, delivery: 'contact_unverified', manual_followup_required: true };
  const model = await readModel(env, id), lineId = modelLineId(env, model);
  if (await selectedRecipient(env, source.proof, id, lineId)) return { ok: true, delivery: 'selected_in_final', manual_followup_required: false };
  if (!/^U[0-9a-f]{32}$/i.test(lineId)) return { ok: true, delivery: 'contact_unverified', manual_followup_required: true };
  if (!modelLineTransport(env)) return {ok:true,delivery:'manual_review',manual_followup_required:true,reason:'model_line_transport_unavailable'};
  const url = continuationUrl(source);
  const payload = { transfer_id: input.transfer_id, finalization_id: input.finalization_id, model_record_id: id,
    recipient_hash: await notificationDigest(lineId), continuation_url_hash: await notificationDigest(url) };
  const eventKey = `${input.finalization_id}:${input.transfer_id}`;
  const result = await dispatchPaymentNotification({ bucket: env.JOB_BOARD_COMPCARDS, lane: LANE,
    eventKey, payload, deliver: journal => deliverRelease(env, journal) });
  const manual = result.status === 'manual_review';
  const receipt = manual ? await readPaymentNotification({ bucket: env.JOB_BOARD_COMPCARDS, lane: LANE, eventKey }) : null;
  const delivery = result.result?.delivery === 'selected_in_final' ? 'selected_in_final' : manual ? 'manual_review' : result.delivered ? 'sent' : 'pending';
  return { ok: true, delivery, status: result.status, manual_followup_required: manual,
    ...(manual ? { reason: receipt?.last_error || 'delivery_requires_followup' } : {}) };
}

async function selectedRecipient(env, proof, modelId, lineId) {
  for (const ref of proof.selected) {
    ensure(REF.test(ref?.job_id || '') && REF.test(ref?.application_ref || ''), 'curated_selected_source_unavailable', 503);
    const row = await readJson(env.JOB_BOARD_COMPCARDS, `${ROOT}/applications/${ref.job_id}/${ref.application_ref}.json`);
    ensure(row?.schema === 'mmd_public_job_board_v2.application' && sameSource(row, ref) && row.application_kind !== 'direct_contact' &&
      row.submission_status === 'submitted', 'curated_selected_source_unavailable', 503);
    const selectedModelId = sourceModelId(row);
    if (!selectedModelId) continue;
    if (selectedModelId === modelId) return true;
    if (/^U[0-9a-f]{32}$/i.test(lineId) && modelLineId(env, await readModel(env, selectedModelId)) === lineId) return true;
  }
  return false;
}

async function assertUnselectedModel(env, source, id) {
  const model = await readModel(env, id);
  ensure(!await selectedRecipient(env, source.proof, id, modelLineId(env, model)), 'curated_selected_elsewhere');
  return model;
}

async function deliverRelease(env, journal) {
  const input = { action: 'notify_release', transfer_id: journal.payload.transfer_id, finalization_id: journal.payload.finalization_id };
  const source = await readTrustedSource(env, input);
  const id = sourceModelId(source.row);
  if (!id || id !== journal.payload.model_record_id) return { ok: false, retryable: false, error: 'curated_recipient_changed' };
  const model = await readModel(env, id), lineId = modelLineId(env, model);
  if (await selectedRecipient(env, source.proof, id, lineId)) return { ok: true, result: { delivery: 'selected_in_final', suppressed: true } };
  if (!/^U[0-9a-f]{32}$/i.test(lineId) || await notificationDigest(lineId) !== journal.payload.recipient_hash) return { ok: false, retryable: false, error: 'curated_recipient_changed' };
  const transport = modelLineTransport(env);
  if (!transport) return { ok: false, error: 'model_line_transport_unavailable' };
  const url = continuationUrl(source);
  if (await notificationDigest(url) !== journal.payload.continuation_url_hash) return { ok: false, retryable: false, error: 'curated_invitation_changed' };
  if (transport === 'events') {
    const status = await viaModelEvents(env, input, {
      kind:'released', model_record_id:id, reference:source.prefill, url,
      job:{title:source.prefill.job_title, date:source.prefill.job_date, time:source.prefill.job_time},
    }, journal.payload.recipient_hash);
    return {ok:status === 'sent', retryable:retryLine(status), error:status === 'sent' ? null : status};
  }
  const token = clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN,5000);
  const hash = journal.id;
  const retryKey = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const title = clean(source.prefill.job_title, 160);
  const schedule = [clean(source.prefill.job_date, 80), clean(source.prefill.job_time, 80)].filter(Boolean).join(' ');
  const job = `งาน «${title || source.prefill.job_id}»${schedule ? ` · ${schedule}` : ''}${title && !schedule ? `\nอ้างอิง ${source.prefill.job_id}` : ''}`;
  const text = `${job}\nลูกค้าเลือกเรียบร้อยแล้ว รอบนี้ไม่ได้เลือกคุณครับ\nไม่ต้องกันคิวสำหรับงานนี้แล้ว ขอบคุณที่ส่งโปรไฟล์มาครับ\n\nหากอยากให้ MMD ช่วยดูงานอื่นต่อ เปิดลิงก์นี้เพื่อติ๊กความยินยอมและกดรับทราบได้ครับ รูปและข้อมูลเดิมอยู่ครบ ไม่ต้องส่งใหม่\n${url}`;
  const response = await fetch('https://api.line.me/v2/bot/message/push', { method: 'POST', headers: {
    authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-line-retry-key': retryKey,
  }, body: JSON.stringify({ to: lineId, messages: [{ type: 'text', text }] }), signal: AbortSignal.timeout(8000) });
  const accepted = response.ok || response.status === 409 && response.headers.has('x-line-accepted-request-id');
  return { ok: accepted, error: accepted ? null : `line_http_${response.status}` };
}

export async function drainCuratedReleaseNotices(env, now = Date.now()) {
  const release = await drainPaymentNotifications({ bucket: env.JOB_BOARD_COMPCARDS, lane: LANE, deliver: journal => deliverRelease(env, journal), now, limit: 5 });
  await drainPaymentNotifications({bucket: env.JOB_BOARD_COMPCARDS, lane: STATUS_LANE, deliver: (journal, checkpoint) => deliverStatus(env, journal, checkpoint), now, limit: 5});
  return release;
}

const STATUS_LANE = 'job-board-curated-status';
async function readStatusAuthority(env, input) {
  ensure(env.PUBLIC_JOB_BOARD_WORKER?.fetch, 'curated_status_authority_unavailable', 503);
  const res = await env.PUBLIC_JOB_BOARD_WORKER.fetch(new Request('https://public-job-board.internal/__internal/job-board/curated-status-authority', {
    method: 'POST', headers: {'content-type':'application/json','x-mmd-service-caller':'admin-worker'},
    body: JSON.stringify({event_id: input.finalization_id, transfer_id: input.transfer_id}), signal: AbortSignal.timeout(20000),
  }));
  const data = await res.json().catch(() => null);
  ensure(res.ok && data?.ok === true && data.event_id === input.finalization_id && ['selected','released','tbc'].includes(data.kind),
    res.status === 410 ? 'curated_queue_expired' : 'curated_status_authority_unavailable', res.status === 410 ? 410 : 503);
  return data;
}

async function notifyStatus(env, input) {
  const source = await readStatusAuthority(env, input);
  if (input.action === 'notify_availability') ensure(source.kind === 'tbc' && typeof source.available === 'boolean', 'curated_availability_required');
  const eventKey = input.finalization_id + ':' + input.transfer_id + ':' + input.action;
  const result = await dispatchPaymentNotification({bucket: env.JOB_BOARD_COMPCARDS, lane: STATUS_LANE, eventKey,
    payload: {transfer_id: input.transfer_id, finalization_id: input.finalization_id, action: input.action},
    deliver: (journal, checkpoint) => deliverStatus(env, journal, checkpoint)});
  if (result.result?.delivery) return {ok:true, ...result.result};
  return {ok:true, delivery: result.status === 'manual_review' ? 'manual_review' : 'pending', manual_followup_required: result.status === 'manual_review'};
}

function statusLineText(source) {
  const title = clean(source.job?.title, 160), schedule = [clean(source.job?.date, 80), clean(source.job?.time, 80)].filter(Boolean).join(' ');
  const job = 'งาน «' + (title || source.reference.job_id) + '»' + (schedule ? ' · ' + schedule : '');
  if (source.kind === 'selected') return job + '\nลูกค้าเลือกโปรไฟล์ของคุณแล้วครับ MMD กำลังตรวจสอบรายละเอียดและคิว กรุณารอการยืนยันงานอีกครั้ง ยังไม่ถือว่าล็อกคิวหรือยืนยันรับงาน';
  if (source.kind === 'released') return job + '\nลูกค้าเลือกเรียบร้อยแล้ว รอบนี้ไม่ได้เลือกคุณครับ ไม่ต้องกันคิวสำหรับงานนี้แล้ว\nหากอยากให้ MMD ช่วยดูงานอื่นต่อ ติ๊กความยินยอมและกดรับทราบได้ที่\n' + source.url;
  return job + '\nลูกค้าขอเช็กคิวของคุณครับ กรุณาแจ้งว่าสะดวกหรือไม่จากลิงก์นี้ ยังไม่ใช่การล็อกคิวหรือยืนยันงาน\n' + source.url;
}

const escapeStatusText = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
async function statusOps(env, source, lineStatus, action, modelTelegram) {
  const router = env.TELEGRAM_ROUTER;
  const token = clean(env.AUTH_SERVICE_ADMIN_TO_TELEGRAM, 5000);
  const chat = clean(env.TELEGRAM_CHAT_ID, 120);
  const thread = Number(env.TG_THREAD_CONFIRM || env.TG_THREAD_ALERTS_EXCEPTIONS);
  if (!router?.fetch || !token || !/^-?\d+$/.test(chat) || !Number.isSafeInteger(thread) || thread <= 0) return {ok:false, status:'telegram_not_configured'};
  const label = action === 'notify_availability' ? (source.available ? 'แจ้งว่าง' : 'แจ้งไม่สะดวก') :
    {selected:'ลูกค้าเลือกแล้ว · รอตรวจคิว', released:'คืนคิว · ไม่ได้รับเลือก', tbc:'TBC · ขอเช็กคิว'}[source.kind];
  const text = ['JOB BOARD · ' + label, 'งาน: ' + clean(source.job?.title || source.reference.job_id,160),
    'Model: ' + clean(source.nickname, 80), 'Ref: ' + source.reference.application_ref,
    'LINE: ' + lineStatus, 'Telegram Model: ' + (modelTelegram || 'not_attempted'), 'ยังไม่ใช่การยืนยันงานหรือเปลี่ยนปฏิทิน', 'ตรวจที่ Job Board (Owner)'].join('\n');
  // No personal link, customer data or HTML in the team channel.
  try {
    const result = await router.fetch(new Request('https://telegram-worker/telegram/internal/send', {method:'POST',
      headers:{'content-type':'application/json','x-internal-token':token},
      body:JSON.stringify({chat_id:chat, message_thread_id:thread, text:escapeStatusText(text), parse_mode:"HTML", disable_web_page_preview:true}),signal:AbortSignal.timeout(15000)}));
    const data = await result.json().catch(()=>null);
    return {ok: result.ok && data?.ok === true && data?.telegram?.ok === true, status:'telegram_http_' + result.status};
  } catch { return {ok:false,status:'telegram_uncertain',uncertain:true}; }
}

async function statusTelegramModel(env, source, transferId) {
  const id = clean(source.telegram?.id, 40);
  if (!/^[1-9][0-9]{4,19}$/.test(id) || !['telegram_bot_private_start','canonical_model_binding'].includes(source.telegram?.verification)) return 'contact_unverified';
  if (source.telegram.verification === 'canonical_model_binding') {
    if (!source.model_record_id) return 'contact_unverified';
    const model = await readModel(env,source.model_record_id), fields = model.fields;
    if (clean(fields.telegram_user_id,40) !== id || clean(fields.telegram_verification_status,40).toLowerCase() !== 'verified' ||
        !Number.isFinite(Date.parse(fields.telegram_verified_at))) return 'contact_unverified';
  }
  if (source.kind !== 'selected') {
    let url; try { url=new URL(source.url); } catch {return 'link_unavailable';}
    const target = source.kind === 'tbc' ? '/public/api/jobs/curated-queue/' + source.event_id + '/' : '/public/api/jobs/curated/';
    if (url.origin !== 'https://sigil.mmdbkk.com' || url.username || url.password || url.search || url.pathname !== target + transferId || !/^#t=[\w.-]+$/.test(url.hash)) return 'link_unavailable';
  }
  const router=env.TELEGRAM_ROUTER, token=clean(env.AUTH_SERVICE_ADMIN_TO_TELEGRAM,5000);
  if (!router?.fetch || !token) return 'telegram_not_configured';
  try {
    const response=await router.fetch(new Request('https://telegram-worker/telegram/internal/send',{method:'POST',
      headers:{'content-type':'application/json','x-internal-token':token},
      body:JSON.stringify({chat_id:id,text:escapeStatusText(statusLineText(source)),parse_mode:"HTML",disable_web_page_preview:true}),signal:AbortSignal.timeout(15000)}));
    const data=await response.json().catch(()=>null);
    return response.ok&&data?.ok===true&&data?.telegram?.ok===true?'sent':'telegram_http_'+response.status;
  } catch {return 'telegram_uncertain';}
}

async function deliverStatus(env, journal, checkpoint) {
  const input = journal.payload;
  let source;
  try { source = await readStatusAuthority(env, input); }
  catch (error) { if (error.status === 410) return {ok:true,result:{delivery:'expired',manual_followup_required:false}};
    return {ok:false,error:error.code || 'curated_status_authority_unavailable'}; }
  // Release identity and eligibility must be settled before notifying either channel.
  if (source.kind === 'released') {
    if (source.release_delivery === 'selected_in_final') return {ok:true,result:{delivery:'expired',manual_followup_required:false}};
    if (!source.release_delivery || source.release_delivery === 'pending') return {ok:false,error:'curated_release_pending'};
  }
  // Telegram is independent of LINE, including when LINE will need a retry.
  let modelTelegram=journal.state?.modelTelegram;
  if (!modelTelegram) {
    // Telegram has no retry key. Checkpoint before attempting; uncertain sends go to Owner review, not duplicate DMs.
    if (input.action !== 'notify_availability' && source.telegram) {
      await checkpoint({...journal.state,modelTelegram:'telegram_uncertain'});
      modelTelegram=await statusTelegramModel(env,source,input.transfer_id);
    } else modelTelegram='not_attempted';
    await checkpoint({...journal.state,modelTelegram});
    journal.state={...journal.state,modelTelegram};
  }
  let line = journal.state?.line || null;
  if (!line) {
    if (input.action === 'notify_availability') line = 'response_recorded';
    else if (source.kind === 'released') line = source.release_delivery;
    else if (!source.model_record_id) line = 'contact_unverified';
    else {
      const model = await readModel(env, source.model_record_id), to = modelLineId(env, model);
      const transport = modelLineTransport(env);
      if (!/^U[0-9a-f]{32}$/i.test(to)) line = 'contact_unverified';
      else if (!transport) line = 'line_runtime_unavailable';
      else {
        if (source.kind === 'tbc') {
          const url = new URL(source.url || 'https://invalid.invalid');
          if (url.origin !== 'https://sigil.mmdbkk.com' || url.pathname !== '/public/api/jobs/curated-queue/' + input.finalization_id + '/' + input.transfer_id ||
              !url.hash.startsWith('#t=')) return {ok:false,retryable:false,error:'curated_status_link_invalid'};
        }
        const recipient = await notificationDigest(to);
        if (journal.state?.recipient && journal.state.recipient !== recipient) return {ok:false,retryable:false,error:'curated_recipient_changed'};
        await checkpoint({...journal.state,recipient});
        journal.state = {...journal.state,recipient};
        if (transport === 'events') {
          line = await viaModelEvents(env, input, source, recipient);
          if (retryLine(line)) return {ok:false,error:line};
        } else {
          const token = clean(env.MODEL_LINE_CHANNEL_ACCESS_TOKEN,5000);
          const hash = journal.id, retryKey = hash.slice(0,8)+'-'+hash.slice(8,12)+'-4'+hash.slice(13,16)+'-8'+hash.slice(17,20)+'-'+hash.slice(20,32);
          const response = await fetch('https://api.line.me/v2/bot/message/push',{method:'POST',
            headers:{authorization:'Bearer '+token,'content-type':'application/json','x-line-retry-key':retryKey},
            body:JSON.stringify({to,messages:[{type:'text',text:statusLineText(source)}]}),signal:AbortSignal.timeout(8000)});
          if (response.ok || response.status === 409 && response.headers.has('x-line-accepted-request-id')) line = 'sent';
          else if (response.status >= 400 && response.status < 500 && response.status !== 429) line = 'line_http_'+response.status;
          else return {ok:false,error:'line_http_'+response.status};
        }
      }
    }
    await checkpoint({...journal.state,line});
    journal.state = {...journal.state,line};
  }
  if (!journal.state?.telegram) {
    const ops = await statusOps(env, source, line, input.action, modelTelegram);
    if (!ops.ok) return {ok:false,error:ops.status,retryable:!ops.uncertain};
    await checkpoint({...journal.state,telegram:'sent'});
  }
  const manual = !['sent','response_recorded'].includes(line) && modelTelegram!=='sent';
  return {ok:true,result:{delivery:manual?'manual_review':'sent',manual_followup_required:manual || !['sent','not_attempted'].includes(modelTelegram),line_status:line,telegram_status:'sent',model_telegram_status:modelTelegram}};
}
