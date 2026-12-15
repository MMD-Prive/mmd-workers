// Final selections release only this source job's queue. Existing applicant
// evidence is reused privately; no calendar, public profile or LINE binding is inferred.
const ROOT = "public-job-board/v2";
const ID = /^[a-f0-9]{32}$/;
const TRANSFER = /^jbc_[a-f0-9]{32}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const HASH = /^[a-f0-9]{64}$/;
const REVIEWED = new Set(["candidate_pending_owner", "owner_approved", "bound_after_owner_review", "new_candidate"]);
const PHOTO = new Set(["image/jpeg", "image/png", "image/webp"]);
const PREFILL_SCHEMA = "mmd_job_board_curated_prefill_v1";
const FINAL_SCHEMA = "mmd_job_board_curated_finalization_v1";
const FINAL_KEY = id => `${ROOT}/curated-finalizations/${id}.json`;
const PREFILL_KEY = id => `${ROOT}/curated-prefills/${id}.json`;
const ADMISSION_KEY = id => `${ROOT}/curated-admission-results/${id}.json`;
const COMPLETE_KEY = id => `${ROOT}/curated-completions/${id}.json`;
const COMPLETE_RESULT_KEY = id => `${ROOT}/curated-completion-results/${id}.json`;
const DELIVERY_KEY = (final, id) => `${ROOT}/curated-release-delivery/${final}/${id}.json`;
const QUEUE_KEY = (final, id) => `${ROOT}/curated-queue-releases/${final}/${id}.json`;
const fail = (code, status = 400) => { throw Object.assign(new Error(code), {status}); };
const object = value => value && typeof value === "object" && !Array.isArray(value);
const sameRef = (a, b) => a.job_id === b.job_id && a.application_ref === b.application_ref;
const refKey = value => value.job_id + ":" + value.application_ref;
function verifiedModelId(row) {
  const identity = row?.identity;
  return /^rec[A-Za-z0-9]{14,24}$/.test(identity?.verified_model_record_id || "") &&
    (["VERIFIED_LINE_MODEL", "APPROVED_LINKED_MODEL"].includes(identity.identity_class) ||
      identity.binding_source === "owner_decision" && row.owner_decision?.decision === "bind_to_existing_model")
    ? identity.verified_model_record_id : null;
}
const json = (data, status = 200) => Response.json(data, {status, headers: {
  "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex,nofollow,noarchive", "cross-origin-resource-policy": "same-origin",
}});
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
const canonicalText = value => JSON.stringify(canonical(value));
async function hash(value) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map(n => n.toString(16).padStart(2, "0")).join("");
}
async function read(env, key) {
  const stored = await env.PUBLIC_ACCESS_EVIDENCE.get(key);
  if (!stored) return null;
  try { return JSON.parse(await stored.text()); } catch { fail("curated_record_invalid", 503); }
}
async function createOnce(env, key, value) {
  await env.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify(value), {
    onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "application/json"},
  });
  const stored = await read(env, key);
  if (!stored) fail("curated_store_unavailable", 503);
  return stored;
}
function refs(input) {
  if (!Array.isArray(input) || input.length > 12) fail("invalid_final_scope");
  const rows = input.map(row => {
    if (!object(row) || !REF.test(row.job_id || "") || !REF.test(row.application_ref || "")) fail("invalid_final_scope");
    return {job_id: row.job_id, application_ref: row.application_ref};
  });
  if (new Set(rows.map(refKey)).size !== rows.length) fail("invalid_final_scope");
  return rows;
}
function finalInput(input) {
  if (!object(input) || !ID.test(input.presentation_id || "") || !ID.test(input.finalization_id || "") ||
      typeof input.finalized_at !== "string" || !Number.isFinite(Date.parse(input.finalized_at))) fail("invalid_final_scope");
  const selected = refs(input.selected), released = refs(input.released);
  const all = [...selected, ...released];
  if (!all.length || all.length > 12 || new Set(all.map(refKey)).size !== all.length) fail("invalid_final_scope");
  if (!Array.isArray(input.source_candidates) || input.source_candidates.length !== all.length) fail("invalid_final_scope");
  const sources = input.source_candidates.map(row => {
    const ref = refs([row])[0];
    if (!all.some(x => sameRef(x, ref)) || !Array.isArray(row.photos) || !row.photos.length || row.photos.length > 4 ||
        row.photos.some(p => !Number.isInteger(p?.slot) || p.slot < 1 || p.slot > 8 || !HASH.test(p.sha256 || "")) ||
        new Set(row.photos.map(p => p.slot)).size !== row.photos.length) fail("invalid_final_scope");
    return {...ref, photos: row.photos.map(p => ({slot: p.slot, sha256: p.sha256}))};
  });
  if (new Set(sources.map(refKey)).size !== sources.length || sources.reduce((n, x) => n + x.photos.length, 0) > 20) fail("invalid_final_scope");
  return {presentation_id: input.presentation_id, finalization_id: input.finalization_id,
    finalized_at: input.finalized_at, selected, released, source_candidates: sources,
    ...(input.notify_status === true ? {notify_status: true} : {})};
}
async function source(env, reference, h) {
  const job = h.normalizeJob(await read(env, `${ROOT}/jobs/${reference.job_id}.json`));
  const row = await read(env, `${ROOT}/applications/${reference.job_id}/${reference.application_ref}.json`);
  if (job?.schema !== "mmd_public_job_board_v2.job" || job.id !== reference.job_id || job.public?.world !== "public" ||
      !["job", "recruitment"].includes(job.public?.listing_kind) || !["published", "closed"].includes(job.status) ||
      row?.schema !== "mmd_public_job_board_v2.application" || !sameRef(row, reference) ||
      row.application_kind === "direct_contact" || row.submission_status !== "submitted" ||
      row.applicant?.share_profile_consent !== true || !REVIEWED.has(row.workflow_status)) fail("curated_source_review_required", 409);
  return {job, row};
}
async function authorizeProof(request, env, h) {
  if (new URL(request.url).hostname !== "public-job-board.internal" || request.method !== "POST" ||
      request.headers.get("x-mmd-service-caller") !== "partner-shortlist-worker") fail("service_auth_required", 403);
  const input = finalInput(await h.readJson(request));
  if (!env.PARTNER_SHORTLIST?.fetch) fail("curated_final_authority_unavailable", 503);
  const proofResponse = await env.PARTNER_SHORTLIST.fetch(new Request("https://curated-selection.internal/__internal/curated-finalization/proof", {
    method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "public-access-worker"},
    body: JSON.stringify({presentation_id: input.presentation_id, finalization_id: input.finalization_id}), signal: AbortSignal.timeout(15000),
  }));
  const proof = await proofResponse.json().catch(() => null);
  if (!proofResponse.ok || proof?.ok !== true) fail("curated_final_authority_unavailable", proofResponse.status === 404 ? 409 : 503);
  if (canonicalText(finalInput(proof.finalization)) !== canonicalText(input)) fail("curated_final_scope_mismatch", 409);
  const checked = await h.assertSources(input.source_candidates);
  if (!checked.ok) fail("curated_source_review_required", checked.status);
  const stored = await createOnce(env, FINAL_KEY(input.finalization_id), {schema: FINAL_SCHEMA, ...input});
  if (stored.schema !== FINAL_SCHEMA || canonicalText(finalInput(stored)) !== canonicalText(input)) fail("curated_final_scope_mismatch", 409);
  return input;
}
async function preparePrefill(env, proof, reference, h) {
  const {job, row} = await source(env, reference, h);
  const id = "jbc_" + (await hash(refKey(reference))).slice(0, 32);
  const createdAt = new Date().toISOString(), exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const token = await h.signToken(env, {typ: "curated_continue", transfer_id: id, job_id: row.job_id, application_ref: row.application_ref, exp});
  const candidate = {schema: PREFILL_SCHEMA, transfer_id: id, job_id: row.job_id, application_ref: row.application_ref,
    source: {presentation_id: proof.presentation_id, finalization_id: proof.finalization_id, finalized_at: proof.finalized_at},
    job_title: String(job.public.title || ""), job_date: String(job.public.date || ""), job_time: String(job.public.time || ""),
    profile: row.applicant, identity: row.identity, uploads: row.uploads,
    review: {status: "shortlisted", admission_round: "R2", repeat_review_required: false},
    continuation: {url: `https://sigil.mmdbkk.com/public/api/jobs/curated/${id}#t=${encodeURIComponent(token)}`, expires_at: new Date(exp * 1000).toISOString()},
    created_at: createdAt, updated_at: createdAt};
  const prefill = await createOnce(env, PREFILL_KEY(id), candidate);
  if (prefill.schema !== PREFILL_SCHEMA || prefill.transfer_id !== id || !sameRef(prefill, reference)) fail("curated_prefill_conflict", 409);
  const release = await createOnce(env, QUEUE_KEY(proof.finalization_id, id), {
    schema: "mmd_job_board_queue_release_v1", transfer_id: id, ...reference,
    presentation_id: proof.presentation_id, finalization_id: proof.finalization_id,
    state: "released", released_at: proof.finalized_at, scope: "source_job_only",
  });
  if (release.transfer_id !== id || release.finalization_id !== proof.finalization_id || !sameRef(release, reference)) fail("curated_release_conflict", 409);
  return prefill;
}
async function admission(env, input) {
  if (!env.MODEL_AUTH?.fetch) fail("curated_admission_unavailable", 503);
  const response = await env.MODEL_AUTH.fetch(new Request("https://model-auth.internal/__internal/job-board/curated-admission", {
    method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "public-access-worker"},
    body: JSON.stringify(input), signal: AbortSignal.timeout(25000),
  }));
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.ok !== true) fail(result?.error || "curated_admission_unavailable", response.status >= 400 && response.status < 500 ? response.status : 503);
  return result;
}
async function prepareAdmission(env, prefill) {
  const old = await read(env, ADMISSION_KEY(prefill.transfer_id));
  if (old?.ok === true) return old;
  const result = await admission(env, {action: "prepare", transfer_id: prefill.transfer_id, finalization_id: prefill.source.finalization_id});
  if (typeof result.application_id !== "string" || !/^pma_[a-z0-9_-]{8,120}$/.test(result.application_id) ||
      !/^rec[A-Za-z0-9]{14}$/.test(result.model_record_id || "") || result.admission_round !== "R2") fail("curated_admission_invalid", 503);
  const stored = await createOnce(env, ADMISSION_KEY(prefill.transfer_id), {schema: "mmd_job_board_curated_admission_result_v1", ...result, transfer_id: prefill.transfer_id});
  if (stored.application_id !== result.application_id || stored.model_record_id !== result.model_record_id) fail("curated_admission_conflict", 409);
  return stored;
}
async function deliverRelease(env, proof, prefill) {
  const key = DELIVERY_KEY(proof.finalization_id, prefill.transfer_id), old = await read(env, key);
  if (["sent", "contact_unverified", "manual_review", "selected_in_final"].includes(old?.delivery)) return old;
  const result = await admission(env, {action: "notify_release", transfer_id: prefill.transfer_id, finalization_id: proof.finalization_id});
  if (!["sent", "pending", "contact_unverified", "manual_review", "selected_in_final"].includes(result.delivery)) fail("curated_delivery_invalid", 503);
  if (result.delivery === "pending") return result;
  return createOnce(env, key, {schema: "mmd_job_board_curated_delivery_v1", ...result,
    transfer_id: prefill.transfer_id, finalization_id: proof.finalization_id, checked_at: new Date().toISOString()});
}

export async function handleCuratedFinalization(request, env, h) {
  const proof = await authorizeProof(request, env, h), prefills = [];
  const selectedRows = await Promise.all(proof.selected.map(async ref => (await source(env, ref, h)).row));
  const selectedIdentities = new Set(selectedRows.map(verifiedModelId).filter(Boolean));
  const selectedTelegram = new Set((await Promise.all(selectedRows.map(row=>verifiedJobTelegram(env,row)))).map(x=>x?.id).filter(Boolean));
  // Persist each queue release before any external notification or media copy.
  for (const reference of proof.released) {
    const releaseRow = (await source(env, reference, h)).row;
    const identity = verifiedModelId(releaseRow), telegram = await verifiedJobTelegram(env,releaseRow);
    if (identity && selectedIdentities.has(identity) || telegram && selectedTelegram.has(telegram.id)) continue;
    prefills.push(await preparePrefill(env, proof, reference, h));
  }
  // Start every notice before copying any applicant's media. A slow profile
  // transfer must not hold the remaining finalists' queue-release notices.
  const notices = await Promise.allSettled(prefills.map(prefill => deliverRelease(env, proof, prefill)));
  // New Finals use the combined receipt after Telegram fallback, once per applicant.
  let pending = 0, manual = proof.notify_status === true ? 0 : notices.filter(x => x.status === "fulfilled" && ["contact_unverified", "manual_review"].includes(x.value.delivery)).length;
  for (let offset = 0; offset < prefills.length; offset += 3) {
    await Promise.all(prefills.slice(offset, offset + 3).map(async (prefill, index) => {
      const notice = notices[offset + index];
      if (notice.status !== "fulfilled") { pending++; return; }
      if (notice.value.delivery === "selected_in_final") return;
      const [prepared] = await Promise.allSettled([prepareAdmission(env, prefill)]);
      if (notice.value.delivery === "pending" || prepared.status !== "fulfilled") pending++;
    }));
  }
  if (proof.notify_status === true) {
    const chosen = [], chosenRecipients = new Set();
    for (const ref of proof.selected) {
      const {row} = await source(env, ref, h);
      const model = verifiedModelId(row), telegram = await verifiedJobTelegram(env, row);
      if (model && chosenRecipients.has("model:" + model) || telegram && chosenRecipients.has("telegram:" + telegram.id)) continue;
      if (model) chosenRecipients.add("model:" + model);
      if (telegram) chosenRecipients.add("telegram:" + telegram.id);
      chosen.push(ref);
    }
    const selectedNotices = await Promise.allSettled([...chosen.map(ref => [ref, "selected"]),
      ...proof.released.filter(ref => prefills.some((p,i) => sameRef(p, ref) && notices[i]?.value?.delivery !== "selected_in_final")).map(ref => [ref, "released"])].map(([ref, kind]) =>
      dispatchStatus(env, h, {presentation_id: proof.presentation_id, event_id: proof.finalization_id, kind,
        reference: ref, delivery: kind === "released" ? notices[prefills.findIndex(p => sameRef(p, ref))]?.value?.delivery || "pending" : null})));
    for (const result of selectedNotices) {
      if (result.status !== "fulfilled" || result.value.delivery === "pending") pending++;
      else if (result.value.manual_followup_required) manual++;
    }
  }
  const released = notices.filter(x => x.status === "fulfilled" && x.value.delivery !== "selected_in_final").length;
  return json({ok: true, finalization_id: proof.finalization_id, released_count: released,
    delivery_complete: pending === 0, pending_count: pending, manual_followup_count: manual}, pending ? 202 : 200);
}

async function authorizedPrefill(request, env, h, id) {
  if (!TRANSFER.test(id || "")) fail("curated_link_invalid", 401);
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || auth.length > 4096) fail("curated_link_invalid", 401);
  let claim;
  try { claim = await h.verifyToken(env, auth.slice(7), "curated_continue"); } catch { fail("curated_link_expired", 401); }
  const prefill = await read(env, PREFILL_KEY(id));
  if (claim.transfer_id !== id || prefill?.schema !== PREFILL_SCHEMA || prefill.transfer_id !== id ||
      claim.job_id !== prefill.job_id || claim.application_ref !== prefill.application_ref) fail("curated_link_invalid", 401);
  if (Date.parse(prefill.continuation?.expires_at) <= Date.now()) fail("curated_link_expired", 410);
  await source(env, prefill, h);
  const proof = await read(env, FINAL_KEY(prefill.source.finalization_id));
  if (proof?.schema !== FINAL_SCHEMA || !proof.released?.some(x => sameRef(x, prefill))) fail("curated_link_invalid", 401);
  const delivered = await read(env, DELIVERY_KEY(prefill.source.finalization_id, id));
  if (delivered?.delivery === "selected_in_final") fail("curated_selected_elsewhere", 409);
  if (!["sent", "contact_unverified", "manual_review"].includes(delivered?.delivery)) fail("curated_release_pending", 503);
  return prefill;
}
function completionInput(input) {
  if (!object(input) || typeof input.future_matching_consent !== "boolean" ||
      !/^[A-Za-z0-9_-]{16,100}$/.test(input.operation_id || "") || !object(input.extras)) fail("curated_completion_invalid");
  const limits = {occupation: 160, work_scope: 1500, available_at: 120, note: 1000}, extras = {};
  if (Object.keys(input).some(k => !["operation_id", "future_matching_consent", "extras"].includes(k)) ||
      Object.keys(input.extras).some(k => !(k in limits))) fail("curated_completion_invalid");
  // Consent-only acknowledgement keeps existing profile details untouched. Legacy forms continue to normalize all four fields.
  if (Object.keys(input.extras).length === 0) return {operation_id: input.operation_id, future_matching_consent: input.future_matching_consent, extras};
  for (const [name, max] of Object.entries(limits)) {
    const value = input.extras[name] ?? "";
    if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail("curated_completion_invalid");
    extras[name] = value.trim();
  }
  return {operation_id: input.operation_id, future_matching_consent: input.future_matching_consent, extras};
}

export async function handleCuratedContinuation(request, env, h, parts) {
  const [, id, action] = parts;
  if (!TRANSFER.test(id || "") || ![2, 3].includes(parts.length)) return json({ok: false, error: "not_found"}, 404);
  if (parts.length === 2 && ["GET", "HEAD"].includes(request.method)) {
    const response = h.render(id);
    return request.method === "HEAD" ? new Response(null, {status: 200, headers: response.headers}) : response;
  }
  if (!((action === "data" && request.method === "GET") || (action === "complete" && request.method === "POST"))) return json({ok: false, error: "not_found"}, 404);
  h.requireWriteOrigin(request, env);
  const prefill = await authorizedPrefill(request, env, h, id);
  if (action === "data") {
    const prepared = await read(env, ADMISSION_KEY(id)), completed = await read(env, COMPLETE_RESULT_KEY(id));
    const profile = Object.fromEntries(["nickname", "line_id", "phone", "age", "height_cm", "weight_kg", "area", "work_scope", "available_at"].map(name => [name, prefill.profile?.[name] ?? ""]));
    return json({ok: true, transfer_id: id, profile, source: {job_title: prefill.job_title}, model_id: prepared?.model_id || null,
      admission_round: prepared?.admission_round || null,
      completion: completed?.completion || {state: "pending", extras: {}, future_matching_consent: null}});
  }
  const input = completionInput(await h.readJson(request)), fingerprint = await hash(canonicalText(input));
  const reserved = await createOnce(env, COMPLETE_KEY(id), {schema: "mmd_job_board_curated_completion_v1", transfer_id: id,
    fingerprint, ...input, created_at: new Date().toISOString()});
  if (reserved.fingerprint !== fingerprint) fail("curated_completion_conflict", 409);
  const old = await read(env, COMPLETE_RESULT_KEY(id));
  if (old?.ok === true) return json({...old, duplicate: true});
  await prepareAdmission(env, prefill);
  await admission(env, {action: "complete", transfer_id: id, finalization_id: prefill.source.finalization_id, ...input});
  const saved = await createOnce(env, COMPLETE_RESULT_KEY(id), {ok: true, transfer_id: id,
    completion: {state: input.future_matching_consent ? "completed" : "declined", extras: input.extras,
      future_matching_consent: input.future_matching_consent, completed_at: new Date().toISOString()}});
  return json(saved);
}

// Owner-only projection. Invitation tokens never enter customer presentations
// or anonymous board JSON; they are shown only in the authenticated review.
export async function withCuratedApplication(env, row) {
  if (row?.application_kind === "direct_contact" || !row?.job_id || !row?.application_ref) return row;
  const id = "jbc_" + (await hash(refKey(row))).slice(0, 32), prefill = await read(env, PREFILL_KEY(id));
  const index = await read(env, STATUS_INDEX(id));
  if (index?.event_id && ID.test(index.event_id)) {
    const [status, receipt, availability] = await Promise.all([read(env, STATUS_KEY(index.event_id, id)),
      read(env, STATUS_RECEIPT(index.event_id, id)), read(env, AVAILABILITY_KEY(index.event_id, id))]);
    if (status?.schema === "mmd_curated_status_event_v1" && sameRef(status.reference, row)) row = {...row, curated_job_status: {
      event_id: index.event_id, kind: status.kind, expires_at: status.expires_at || null, delivery: receipt?.delivery || "pending",
      line_status: receipt?.line_status || null, telegram_status: receipt?.telegram_status || null, model_telegram_status: receipt?.model_telegram_status || null,
      available: availability?.available ?? null, response_received_at: availability?.received_at || null,
    }};
  }
  if (!prefill || prefill.schema !== PREFILL_SCHEMA || !sameRef(prefill, row)) return row;
  const [prepared, delivered, completed] = await Promise.all([
    read(env, ADMISSION_KEY(id)), read(env, DELIVERY_KEY(prefill.source.finalization_id, id)), read(env, COMPLETE_RESULT_KEY(id)),
  ]);
  if (!["sent", "contact_unverified", "manual_review", "selected_in_final"].includes(delivered?.delivery)) return row;
  return {...row, curated_application: {
    transfer_id: id, queue_state: delivered?.delivery === "selected_in_final" ? "selected" : "released", released_at: prefill.source.finalized_at,
    application_id: prepared?.application_id || null, model_id: prepared?.model_id || null, admission_round: prepared?.admission_round || null,
    model_record_id: prepared?.model_record_id || null, continuation_url: prefill.continuation.url,
    delivery: delivered?.delivery || "pending", completion: completed?.completion?.state || "pending",
    future_matching_consent: completed?.completion?.future_matching_consent ?? null,
    extras: completed?.completion?.extras || null,
  }};
}

export const curatedReleaseTestInternals = {finalInput, completionInput, PREFILL_KEY, FINAL_KEY};

// Selection notices use a separate private receipt, not a booking or admission.
const STATUS_KEY = (event, transfer) => ROOT + "/curated-status-events/" + event + "/" + transfer + ".json";
const STATUS_INDEX = id => ROOT + "/curated-status-latest/" + id + ".json";
const STATUS_RECEIPT = (event, transfer) => ROOT + "/curated-status-receipts/" + event + "/" + transfer + ".json";
const AVAILABILITY_KEY = (event, transfer) => ROOT + "/curated-availability/" + event + "/" + transfer + ".json";
async function currentQueue(env, event, presentation) {
  if (!env.PARTNER_SHORTLIST?.fetch) fail("curated_queue_authority_unavailable", 503);
  const response = await env.PARTNER_SHORTLIST.fetch(new Request("https://curated-selection.internal/__internal/curated-finalization/queue-proof", {
    method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "public-access-worker"},
    body: JSON.stringify({presentation_id: presentation, event_id: event}), signal: AbortSignal.timeout(15000),
  }));
  const data = await response.json().catch(() => null);
  if (response.status === 410 || response.status === 404) fail("curated_queue_expired", 410);
  if (!response.ok || data?.ok !== true || data.queue?.event_id !== event || data.queue.presentation_id !== presentation ||
      !Array.isArray(data.queue.source_candidates) || Date.parse(data.queue.expires_at) <= Date.now()) fail("curated_queue_authority_unavailable", 503);
  return data.queue;
}

async function verifiedJobTelegram(env, row) {
  const c = await read(env, ROOT + "/telegram-contacts/" + row.job_id + "/" + row.application_ref + ".json");
  if (c?.schema !== "mmd_job_board_telegram_contact_v1" || c.verified !== true || c.notification_scope !== "job_result" ||
      !sameRef(c, row) || !HASH.test(c.actor_hash || "") || !/^[1-9][0-9]{4,19}$/.test(c.telegram_user_id || "") ||
      !Number.isFinite(Date.parse(c.verified_at)) || !["telegram_bot_private_start","canonical_model_binding"].includes(c.verification)) return null;
  const dedupe = await read(env, ROOT + "/dedupe/" + row.job_id + "/" + c.actor_hash + ".json");
  if (dedupe?.application_ref !== row.application_ref) return null;
  if (c.verification === "canonical_model_binding" && c.canonical_model_record_id !== verifiedModelId(row)) return null;
  return {id: c.telegram_user_id, verification: c.verification};
}

async function latestStatus(env, event) {
  const key = STATUS_INDEX(event.transfer_id);
  for (let i = 0; i < 5; i++) {
    const previous = await env.PUBLIC_ACCESS_EVIDENCE.get(key), old = previous ? JSON.parse(await previous.text()) : null;
    if (old?.event_id === event.event_id || Date.parse(old?.created_at) > Date.parse(event.created_at)) return;
    if (old?.kind !== "tbc" && event.kind === "tbc" && old?.presentation_id === event.presentation_id) return;
    const written = await env.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify({event_id:event.event_id, presentation_id:event.presentation_id,kind:event.kind,created_at:event.created_at}),
      {onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:"*"}});
    if (written) return;
  }
  fail("curated_status_index_conflict",503);
}

async function statusAuthority(env, h, event, transfer, manualFinal = false) {
  if (!ID.test(event || "") || !TRANSFER.test(transfer || "")) fail("invalid_status_reference", 400);
  const saved = await read(env, STATUS_KEY(event, transfer));
  if (saved?.schema !== "mmd_curated_status_event_v1" || saved.event_id !== event || saved.transfer_id !== transfer ||
      !["selected", "released", "tbc"].includes(saved.kind)) fail("curated_status_not_found", 404);
  const ref = saved.reference;
  if (transfer !== "jbc_" + (await hash(refKey(ref))).slice(0, 32)) fail("curated_status_mismatch", 409);
  if (saved.kind === "tbc") {
    const queue = await currentQueue(env, event, saved.presentation_id);
    if (queue.expires_at !== saved.expires_at || !queue.source_candidates.some(x => sameRef(x, ref))) fail("curated_queue_expired", 410);
  } else {
    const proof = await read(env, FINAL_KEY(event));
    if (proof?.schema !== FINAL_SCHEMA || proof.presentation_id !== saved.presentation_id || proof.notify_status !== true ||
        !proof[saved.kind].some(x => sameRef(x, ref))) fail("curated_status_mismatch", 409);
  }
  const {job, row} = await source(env, ref, h);
  const telegram = await verifiedJobTelegram(env, row);
  if (!(manualFinal && saved.telegram_hash === null && telegram && saved.kind !== "tbc") && (telegram ? await hash(telegram.id) : null) !== (saved.telegram_hash || null)) fail("curated_identity_changed",409);
  const result = await read(env, STATUS_RECEIPT(event, transfer));
  const availability = saved.kind === "tbc" ? await read(env, AVAILABILITY_KEY(event, transfer)) : null;
  // No customer name, address, rates, credentials or photos go to notification transport.
  return {event: saved, row, receipt: result, availability, telegram,
    job: {title: String(job.public.title || ref.job_id), date: String(job.public.date || ""), time: String(job.public.time || ""),
      area: String(job.public.area || ""), duration: String(job.public.duration || ""), compensation: String(job.public.compensation || ""),
      brief: String(job.public.listing_description || "").slice(0, 1000)}};
}

async function dispatchStatus(env, h, {presentation_id, event_id, kind, reference, expires_at}) {
  const {row} = await source(env, reference, h);
  const transfer_id = "jbc_" + (await hash(refKey(reference))).slice(0, 32);
  const receiptKey = STATUS_RECEIPT(event_id, transfer_id);
  const old = await read(env, receiptKey);
  if (old) return old;
  const telegram = await verifiedJobTelegram(env, row);
  if (kind === "released" && telegram) {
    const proof = await read(env, FINAL_KEY(event_id));
    for (const ref of proof?.selected || []) {
      const {row: selectedRow} = await source(env,ref,h);
      if ((await verifiedJobTelegram(env,selectedRow))?.id === telegram.id) return {delivery:"expired",manual_followup_required:false};
    }
  }
  const event = {schema: "mmd_curated_status_event_v1", presentation_id, event_id, kind, reference, transfer_id,
    ...(kind === "tbc" ? {expires_at} : {}), model_record_id: verifiedModelId(row), telegram_hash: telegram ? await hash(telegram.id) : null, created_at: new Date().toISOString()};
  if (kind === "tbc" && (event.model_record_id || telegram)) {
    const exp = Math.floor(Date.parse(expires_at) / 1000);
    const token = await h.signToken(env, {typ: "curated_queue", event_id, transfer_id, exp});
    event.url = "https://sigil.mmdbkk.com/public/api/jobs/curated-queue/" + event_id + "/" + transfer_id + "#t=" + encodeURIComponent(token);
  }
  const saved = await createOnce(env, STATUS_KEY(event_id, transfer_id), event);
  if (saved.kind !== kind || saved.presentation_id !== presentation_id || !sameRef(saved.reference, reference)) fail("curated_status_mismatch", 409);
  await latestStatus(env, saved);
  const result = await admission(env, {action: "notify_status", transfer_id, finalization_id: event_id});
  if (!["sent", "pending", "manual_review", "contact_unverified", "expired"].includes(result.delivery)) fail("curated_delivery_invalid", 503);
  if (result.delivery === "pending") return result;
  return createOnce(env, receiptKey, {delivery: result.delivery, manual_followup_required: result.manual_followup_required === true,
    line_status: result.line_status || "not_attempted", telegram_status: result.telegram_status || "not_attempted", model_telegram_status: result.model_telegram_status || "not_attempted"});
}

export async function handleCuratedQueueNotice(request, env, h) {
  if (new URL(request.url).hostname !== "public-job-board.internal" || request.method !== "POST" ||
      request.headers.get("x-mmd-service-caller") !== "partner-shortlist-worker") fail("service_auth_required", 403);
  const input = await h.readJson(request);
  if (!ID.test(input.presentation_id || "") || !ID.test(input.event_id || "")) fail("invalid_queue_notice");
  const proof = await currentQueue(env, input.event_id, input.presentation_id);
  if (canonicalText(proof) !== canonicalText(input)) fail("curated_scope_mismatch", 409);
  const checked = await h.assertSources(proof.source_candidates);
  if (!checked.ok) fail("curated_source_review_required", checked.status);
  const seen = new Set(), tasks = [];
  for (const ref of proof.source_candidates) {
    const {row} = await source(env, ref, h), id = verifiedModelId(row), telegram = await verifiedJobTelegram(env,row);
    if (id && seen.has("model:"+id) || telegram && seen.has("telegram:"+telegram.id)) continue;
    if (id) seen.add("model:"+id);
    if (telegram) seen.add("telegram:"+telegram.id);
    tasks.push(dispatchStatus(env, h, {presentation_id: proof.presentation_id, event_id: proof.event_id,
      kind: "tbc", reference: {job_id: ref.job_id, application_ref: ref.application_ref}, expires_at: proof.expires_at}));
  }
  const results = await Promise.allSettled(tasks);
  const pending = results.filter(x => x.status !== "fulfilled" || x.value.delivery === "pending").length;
  return json({ok: true, delivery_complete: pending === 0}, pending ? 202 : 200);
}

export async function handleCuratedStatusAuthority(request, env, h) {
  if (new URL(request.url).hostname !== "public-job-board.internal" || request.method !== "POST" ||
      request.headers.get("x-mmd-service-caller") !== "admin-worker") fail("service_auth_required", 403);
  const input = await h.readJson(request);
  const manual = input.action === "resend_final";
  if (manual || input.action === "invite_telegram") {
    const ref = {job_id:input.job_id, application_ref:input.application_ref};
    if (!REF.test(ref.job_id || "") || !REF.test(ref.application_ref || "")) fail("invalid_status_reference",400);
    const {row: candidate} = await source(env,ref,h);
    const model = verifiedModelId(candidate);
    if (input.action === "invite_telegram") {
      if (candidate.form_version !== "job-interest-short-v1" || !model || await verifiedJobTelegram(env,candidate)) fail("invite_unavailable",409);
      return json({ok:true,kind:"invite_telegram",reference:ref,model_record_id:model});
    }
    input.transfer_id = "jbc_" + (await hash(refKey(ref))).slice(0,32);
    const latest = await read(env, STATUS_INDEX(input.transfer_id));
    if (!latest || latest.event_id !== input.event_id) fail("selection_changed",409);
  }
  const {event, row, job, availability, telegram, receipt} = await statusAuthority(env, h, input.event_id, input.transfer_id, manual);
  if (manual) {
    if (!telegram || !receipt || event.kind === "tbc" || event.kind !== input.kind || !sameRef(event.reference,input)) fail("resend_unavailable",409);
    if (event.kind === "released") {
      const proof = await read(env, FINAL_KEY(event.event_id));
      for(const ref of proof.selected) {
        const {row: chosen} = await source(env,ref,h);
        if ((await verifiedJobTelegram(env,chosen))?.id === telegram.id ||
            (event.model_record_id && verifiedModelId(chosen) === event.model_record_id)) fail("recipient_conflict",409);
      }
    }
  }
  if (event.model_record_id !== verifiedModelId(row)) fail("curated_identity_changed", 409);
  const release = event.kind === "released" ? await read(env, DELIVERY_KEY(event.event_id, event.transfer_id)) : null;
  const prefill = release && release.delivery !== "selected_in_final" ? await read(env, PREFILL_KEY(event.transfer_id)) : null;
  const releaseUrl = prefill && Date.parse(prefill.continuation?.expires_at) > Date.now() && sameRef(prefill, event.reference) ? prefill.continuation.url : null;
  if (manual && event.kind === "released" && (!releaseUrl || prefill.source?.finalization_id !== event.event_id)) fail("release_link_expired",410);
  return json({ok: true, kind: event.kind, reference: event.reference, event_id: event.event_id, model_record_id: event.model_record_id,
    nickname: String(row.applicant?.nickname || "").slice(0, 80), job: {title:job.title,date:job.date,time:job.time}, telegram, url: event.url || releaseUrl || null, release_delivery: release?.delivery || null, available: availability?.available ?? null});
}

function queuePage(event, transfer) {
  // Token remains in the fragment and is consumed before loading anything else; no third-party assets.
  const path = "/public/api/jobs/curated-queue/" + event + "/" + transfer;
  const body = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>MMD · ขอเช็กคิว</title><style>*{box-sizing:border-box}body{margin:0;background:#151412;color:#faf3e6;font:16px system-ui,sans-serif}main{max-width:480px;margin:auto;padding:42px 24px}small{color:#dac28d;letter-spacing:.13em}h1{font-size:28px}p{line-height:1.65}button{width:100%;margin:10px 0;padding:15px;border:1px solid #dac28d;background:#dac28d;color:#171412;font:700 16px system-ui;border-radius:10px}button+button{background:transparent;color:#dac28d}button:disabled{opacity:.5}[hidden]{display:none}</style></head><body><main><small>MMD · TBC</small><h1>ขอเช็กคิว</h1><p id="status" role="status">กำลังตรวจลิงก์…</p><section id="details" hidden><p id="job"></p><p id="brief" style="white-space:pre-wrap" hidden></p><p>ยังไม่ใช่การยืนยันรับงานหรือการล็อกปฏิทินจริง MMD จะติดต่อกลับเมื่อรายละเอียดพร้อม</p><button id="yes">ว่างและสะดวกรับงาน</button><button id="no">ไม่สะดวก</button></section></main><script>
(()=>{const path=${JSON.stringify(path)},key="mmd.queue."+path,q=id=>document.getElementById(id);let token;
try{const hash=new URLSearchParams(location.hash.slice(1));token=hash.get("t")||sessionStorage.getItem(key);history.replaceState(null,"",location.pathname);if(!token)throw Error();sessionStorage.setItem(key,token)}catch{q("status").textContent="ลิงก์ไม่สมบูรณ์ กรุณาขอลิงก์ใหม่";return}
const api=async(body)=>{const r=await fetch(path+"/response",{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error();return r.json()};
const show=data=>{q("status").textContent=data.availability?(data.availability.available?"รับทราบว่าสะดวกแล้วครับ กรุณารอ MMD ยืนยันงานอีกครั้ง":"รับทราบว่าไม่สะดวกแล้วครับ ขอบคุณที่แจ้ง MMD"):"กรุณาตรวจวันและเวลางาน";q("job").textContent=[data.job.title,data.job.date,data.job.time,data.job.duration,data.job.area,data.job.compensation?"ค่าตอบแทนตามประกาศ "+data.job.compensation:""].filter(Boolean).join(" · ");q("brief").textContent=data.job.brief?"บรีฟจากประกาศงาน\\n"+data.job.brief:"";q("brief").hidden=!data.job.brief;q("details").hidden=!!data.availability;};
api().then(show).catch(()=>q("status").textContent="ลิงก์หมดอายุหรือเปิดไม่ได้ กรุณาติดต่อ MMD");
for(const [id,value] of [["yes",true],["no",false]])q(id).onclick=async()=>{q("yes").disabled=q("no").disabled=true;try{show(await api({available:value}))}catch{q("status").textContent="ยังบันทึกไม่ได้ กรุณาตรวจลิงก์อีกครั้ง";q("yes").disabled=q("no").disabled=false}};
})();</script></body></html>`;
  return new Response(body, {headers: {"content-type":"text/html; charset=utf-8","cache-control":"private, no-store","referrer-policy":"no-referrer","x-robots-tag":"noindex,nofollow","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}

export async function handleCuratedQueueResponse(request, env, h, parts) {
  const [, event, transfer, action] = parts;
  if (!ID.test(event || "") || !TRANSFER.test(transfer || "") || ![3,4].includes(parts.length)) fail("not_found", 404);
  if (parts.length === 3 && request.method === "GET") return queuePage(event, transfer);
  if (action !== "response" || !["GET", "POST"].includes(request.method)) fail("not_found", 404);
  h.requireWriteOrigin(request, env);
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || auth.length > 4096) fail("curated_link_invalid", 401);
  let token;
  try { token = await h.verifyToken(env, auth.slice(7), "curated_queue"); } catch { fail("curated_link_expired", 401); }
  if (token.event_id !== event || token.transfer_id !== transfer) fail("curated_link_invalid", 401);
  const status = await statusAuthority(env, h, event, transfer);
  if (status.event.kind !== "tbc" || !(status.event.model_record_id || status.telegram) || status.event.model_record_id !== verifiedModelId(status.row)) fail("curated_identity_changed", 409);
  let availability = status.availability;
  if (request.method === "POST") {
    const input = await h.readJson(request);
    if (typeof input.available !== "boolean" || Object.keys(input).length !== 1) fail("invalid_availability");
    availability = await createOnce(env, AVAILABILITY_KEY(event, transfer), {available: input.available, received_at: new Date().toISOString()});
    if (availability.available !== input.available) fail("availability_already_recorded", 409);
    // The acknowledgement is durable regardless of notification transport. Owner can read the receipt.
    try { await admission(env, {action: "notify_availability", transfer_id: transfer, finalization_id: event}); } catch {}

  }
  return json({ok: true, job: status.job, availability: availability ? {available: availability.available} : null});
}
