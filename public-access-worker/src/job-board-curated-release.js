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
    finalized_at: input.finalized_at, selected, released, source_candidates: sources};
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
  await h.assertSources(input.source_candidates);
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
  const selectedIdentities = new Set((await Promise.all(proof.selected.map(async ref => verifiedModelId((await source(env, ref, h)).row)))).filter(Boolean));
  // Persist each queue release before any external notification or media copy.
  for (const reference of proof.released) {
    const identity = verifiedModelId((await source(env, reference, h)).row);
    if (identity && selectedIdentities.has(identity)) continue;
    prefills.push(await preparePrefill(env, proof, reference, h));
  }
  // Start every notice before copying any applicant's media. A slow profile
  // transfer must not hold the remaining finalists' queue-release notices.
  const notices = await Promise.allSettled(prefills.map(prefill => deliverRelease(env, proof, prefill)));
  let pending = 0, manual = notices.filter(x => x.status === "fulfilled" && ["contact_unverified", "manual_review"].includes(x.value.delivery)).length;
  for (let offset = 0; offset < prefills.length; offset += 3) {
    await Promise.all(prefills.slice(offset, offset + 3).map(async (prefill, index) => {
      const notice = notices[offset + index];
      if (notice.status !== "fulfilled") { pending++; return; }
      if (notice.value.delivery === "selected_in_final") return;
      const [prepared] = await Promise.allSettled([prepareAdmission(env, prefill)]);
      if (notice.value.delivery === "pending" || prepared.status !== "fulfilled") pending++;
    }));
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
