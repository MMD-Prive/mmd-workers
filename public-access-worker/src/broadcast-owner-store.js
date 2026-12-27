import { resolveJobBoardEntryMode } from "../../shared/job-board-entry-mode.mjs";
import { validateBriefAmendment } from "./job-board-brief-edit.js";
import { withJobBoardTelegramContact } from "./job-board-telegram-contact.js";

const ROOT = "public-job-board/v2";
const KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;
const HASH_RE = /^[a-f0-9]{64}$/;
const CONTACT_PREVIEW_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/quicktime", "video/webm",
  "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/ogg", "audio/webm",
]);

const REVIEW_TYPES = new Set(["unknown", "real", "qa"]);
const REVIEW_STATES = new Set(["unknown", "in_progress", "completed", "cancelled"]);
const reviewKey = id => `${ROOT}/owner-review/${id}.json`;
export async function readOwnerReview(env, id) {
  const object = await env.PUBLIC_ACCESS_EVIDENCE.get(reviewKey(id));
  if (!object) return { state: null, etag: null };
  const state = JSON.parse(await object.text());
  if (state?.schema !== "mmd_job_board_owner_review_v1" || state.job_id !== id ||
      !REVIEW_TYPES.has(state.kind) || !REVIEW_STATES.has(state.completion) ||
      typeof state.revision !== "string") fail("owner_review_invalid", 503);
  return { state, etag: object.etag };
}
// Dashboard-only metadata must not introduce new storage reads or fields
// into existing matching, shortlist, or other owner ingress consumers.
async function jobWithReview(env, api, job, includeReview) {
  const view = api.ownerJobView(api.applyOwnerConfirmedJobCorrections(job));
  if (!includeReview) return view;
  try {
    const { state } = await readOwnerReview(env, job.id);
    return { ...view, owner_review: state };
  } catch {
    // Keep the authoritative job/applicants available. Never imply that a
    // failed read is a confirmed empty state or permit writes from it.
    return { ...view, owner_review_unavailable: true };
  }
}
// Screening is owner-only, per application and reversible. Keep it outside the
// source record so retries, Model uploads and Curated handoffs cannot erase it.
const screeningKey = (jobId, ref) => `${ROOT}/owner-screening/${jobId}/${ref}.json`;
const screenable = row => row?.submission_status === "submitted" && row.application_kind !== "direct_contact" && typeof row.application_ref === "string" && !row.application_ref.startsWith("APP-CONTACT-");
async function readScreening(env, jobId, ref) {
  const stored = await env.PUBLIC_ACCESS_EVIDENCE.get(screeningKey(jobId, ref));
  if (!stored) return { state: null, etag: null };
  const state = JSON.parse(await stored.text());
  if (state?.schema !== "mmd_job_board_owner_screening_v1" || state.job_id !== jobId ||
      state.application_ref !== ref || typeof state.excluded !== "boolean" || !/^[a-f0-9-]{36}$/.test(state.revision || "")) fail("owner_screening_invalid", 503);
  return { state, etag: stored.etag };
}
async function withScreening(env, row) {
  if (!screenable(row)) return row;
  const { state } = await readScreening(env, row.job_id, row.application_ref);
  return state ? { ...row, owner_screening: state } : row;
}
function countCandidatePage(jobId, rows) {
  const counts = { applications: 0, contacts: 0, drafts: 0, qa: 0 };
  for (const row of rows) {
    if (jobId === "JOB-20261214-4B0C9E512589" && row.application_ref === "APP-20261214-B45593E69F93") { counts.qa++; continue; }
    if (row.submission_status === "draft") { counts.drafts++; continue; }
    if (row.submission_status !== "submitted") continue;
    if (row.application_kind === "direct_contact" || row.application_ref.startsWith("APP-CONTACT-")) counts.contacts++;
    else counts.applications++;
  }
  return counts;
}

function contactFilename(value, slot) {
  const name = String(value || `attachment-${slot}`).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069/\\]/g, "_").slice(0, 160).trim();
  // A stored filename must remain a header value even if malformed Unicode is present.
  return encodeURIComponent((name || `attachment-${slot}`).replace(/[\ud800-\udfff]/g, "_")).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function response(data, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store, private" } });
}
function fail(code, status = 400) { throw Object.assign(new Error(code), { status }); }
async function hash(value) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map(x => x.toString(16).padStart(2, "0")).join("");
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
async function reservationKey(owner, key) {
  if (!HASH_RE.test(owner || "")) fail("owner_scope_required", 401);
  if (!KEY_RE.test(key || "")) fail("idempotency_key_required");
  return `${ROOT}/publish/${owner}/${await hash(key)}.json`;
}

// One immutable atomic reservation captures the winning payload and generated
// job. All writers can safely finish it using conditional create, even after
// a crash. No leases, deletion, expiry or speculative second job are needed.
export async function handleBroadcastOwnerBridge(request, env, api) {
  const url = new URL(request.url);
  const action = url.pathname.slice("/__internal/job-board/".length);
  const owner = request.headers.get("x-mmd-owner-scope");
  if (!HASH_RE.test(owner || "")) fail("owner_scope_required", 401);
  if (request.method === "POST" && action === "publish") {
    const input = await request.json();
    const key = await reservationKey(owner, request.headers.get("idempotency-key"));
    const fingerprint = await hash(JSON.stringify(canonical(input)));
    // Client job ids must never overwrite existing records or change scope.
    delete input.id;
    const operation = await hash(key);
    const candidate = { schema: "mmd_broadcast_publish_v1", fingerprint, job: { ...api.createJobRecord(input), broadcast_operation: operation } };
    try { await api.putJson(env, key, candidate, { onlyIfMissing: true }); }
    catch (e) { if (e.message !== "record_already_exists") throw e; }
    const reservation = await api.getJson(env, key);
    if (reservation?.schema !== candidate.schema || !reservation.job?.id) fail("publish_reservation_invalid", 503);
    if (reservation.fingerprint !== fingerprint) return response({ ok: false, error: "idempotency_payload_mismatch", outcome: "rejected" }, 409);
    const job = reservation.job;
    const alias = await api.reserveShortCode(env, job.id);
    job.short_code = alias.code;
    try { await api.putJson(env, api.jobKey(job.id), job, { onlyIfMissing: true }); }
    catch (e) { if (e.message !== "record_already_exists") throw e; }
    const stored = await api.getJson(env, api.jobKey(job.id));
    if (!stored || stored.broadcast_operation !== operation || stored.short_code !== alias.code) fail("publish_job_integrity_failed", 503);
    return response({ ok: true, state: "published", job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(stored)) });
  }
  const entryMode = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/entry-mode$/.exec(action);
  if (request.method === "POST" && entryMode) {
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("invalid_json");
    if (!["my_model", "direct"].includes(input.application_entry_mode)) fail("job_entry_mode_invalid");
    if (typeof input.expected_updated_at !== "string" || input.expected_updated_at.length > 40 || !Number.isFinite(Date.parse(input.expected_updated_at))) fail("job_updated_at_required");
    const key = api.jobKey(entryMode[1]);
    const object = await env.PUBLIC_ACCESS_EVIDENCE.get(key);
    if (!object) return response({ ok: false, error: "job_not_found" }, 404);
    let job;
    try { job = JSON.parse(await object.text()); } catch { fail("stored_record_invalid", 503); }
    if (job?.schema !== "mmd_public_job_board_v2.job" || job.id !== entryMode[1] || !job.public || typeof job.public !== "object" || Array.isArray(job.public)) fail("stored_record_invalid", 503);
    const effective = api.applyOwnerConfirmedJobCorrections(job);
    const mode = resolveJobBoardEntryMode({ ...effective.public, application_entry_mode: input.application_entry_mode });
    // A retry after a lost response is a read, even when another field has since
    // changed. It must never overwrite that newer record to replay this setting.
    if (resolveJobBoardEntryMode(effective.public) === mode) {
      return response({ ok: true, unchanged: true, job: api.ownerJobView(effective) });
    }
    if (input.expected_updated_at !== job.updated_at) return response({ ok: false, error: "job_entry_mode_conflict", outcome: "rejected" }, 409);
    if (typeof object.etag !== "string" || !object.etag) fail("job_update_unavailable", 503);
    const updated = {
      ...job,
      public: { ...job.public, application_entry_mode: mode },
      updated_at: new Date(Math.max(Date.now(), Date.parse(job.updated_at) + 1)).toISOString(),
    };
    const written = await env.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify(updated), {
      onlyIf: { etagMatches: object.etag },
      httpMetadata: { ...object.httpMetadata, contentType: "application/json" },
      customMetadata: { ...object.customMetadata, schema: job.schema },
    });
    if (written === null) return response({ ok: false, error: "job_entry_mode_conflict", outcome: "rejected" }, 409);
    if (!written) fail("job_update_unavailable", 503);
    return response({ ok: true, job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(updated)) });
  }
  // Repeated brief changes are scoped to one published job and its existing
  // broadcast alias; never mutate existing candidates, access, Model or money.
  const briefEdit = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/brief$/.exec(action);
  if (request.method === "POST" && briefEdit) {
    const input = await request.json().catch(() => null);
    if (typeof input?.expected_updated_at !== "string" || input.expected_updated_at.length > 40 ||
        !Number.isFinite(Date.parse(input.expected_updated_at))) fail("job_updated_at_required");
    const key = api.jobKey(briefEdit[1]);
    const object = await env.PUBLIC_ACCESS_EVIDENCE.get(key);
    if (!object) return response({ok: false, error: "job_not_found"}, 404);
    let job;
    try { job = JSON.parse(await object.text()); } catch { fail("stored_record_invalid", 503); }
    if (job?.schema !== "mmd_public_job_board_v2.job" || job.id !== briefEdit[1] ||
        !["published", "paused", "closed"].includes(job.status) || !job.public || !job.protected) fail("stored_record_invalid", 503);
    const amendment = validateBriefAmendment(job, input, api.sanitizePublicText, owner);
    if (!amendment.changed) return response({ok: true, unchanged: true,
      job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(job))});
    if (input.expected_updated_at !== job.updated_at) {
      return response({ok: false, error: "job_brief_conflict", outcome: "rejected"}, 409);
    }
    if (typeof object.etag !== "string" || !object.etag) fail("job_update_unavailable", 503);
    const updated = await env.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify(amendment.job), {
      onlyIf: {etagMatches: object.etag},
      httpMetadata: {...object.httpMetadata, contentType: "application/json"},
      customMetadata: {...object.customMetadata, schema: job.schema},
    });
    if (updated === null) return response({ok: false, error: "job_brief_conflict", outcome: "rejected"}, 409);
    if (!updated) fail("job_update_unavailable", 503);
    return response({ok: true, edited_fields: amendment.fields,
      job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(amendment.job))});
  }
  const jobBoardCloseMatch = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/close$/.exec(action);
  if (request.method === "POST" && jobBoardCloseMatch) {
    const jobBoardCloseInput = await request.json().catch(() => null);
    if (!jobBoardCloseInput || typeof jobBoardCloseInput !== "object" || Array.isArray(jobBoardCloseInput) ||
        Object.keys(jobBoardCloseInput).some(key => key !== "expected_updated_at")) fail("job_close_payload_invalid");
    if (typeof jobBoardCloseInput.expected_updated_at !== "string" || jobBoardCloseInput.expected_updated_at.length > 40 ||
        !Number.isFinite(Date.parse(jobBoardCloseInput.expected_updated_at))) fail("job_updated_at_required");
    const jobBoardCloseKey = api.jobKey(jobBoardCloseMatch[1]);
    const jobBoardCloseObject = await env.PUBLIC_ACCESS_EVIDENCE.get(jobBoardCloseKey);
    if (!jobBoardCloseObject) return response({ ok: false, error: "job_not_found" }, 404);
    let jobBoardCloseJob;
    try { jobBoardCloseJob = JSON.parse(await jobBoardCloseObject.text()); } catch { fail("stored_record_invalid", 503); }
    if (jobBoardCloseJob?.schema !== "mmd_public_job_board_v2.job" || jobBoardCloseJob.id !== jobBoardCloseMatch[1] ||
        !jobBoardCloseJob.public || typeof jobBoardCloseJob.public !== "object" || Array.isArray(jobBoardCloseJob.public)) fail("stored_record_invalid", 503);
    // A lost close response is safely retried as a read. Never rewrite later
    // brief edits or touch application/media records and their Curated lineage.
    if (jobBoardCloseJob.status === "closed") return response({ ok: true, unchanged: true,
      job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(jobBoardCloseJob)) });
    if (!["published", "paused"].includes(jobBoardCloseJob.status)) {
      return response({ ok: false, error: "job_close_not_allowed", outcome: "rejected" }, 409);
    }
    if (jobBoardCloseInput.expected_updated_at !== jobBoardCloseJob.updated_at) {
      return response({ ok: false, error: "job_close_conflict", outcome: "rejected" }, 409);
    }
    if (typeof jobBoardCloseObject.etag !== "string" || !jobBoardCloseObject.etag) fail("job_update_unavailable", 503);
    const jobBoardClosedJob = { ...jobBoardCloseJob, status: "closed",
      updated_at: new Date(Math.max(Date.now(), Date.parse(jobBoardCloseJob.updated_at) + 1)).toISOString() };
    const jobBoardCloseWritten = await env.PUBLIC_ACCESS_EVIDENCE.put(jobBoardCloseKey, JSON.stringify(jobBoardClosedJob), {
      onlyIf: { etagMatches: jobBoardCloseObject.etag },
      httpMetadata: { ...jobBoardCloseObject.httpMetadata, contentType: "application/json" },
      customMetadata: { ...jobBoardCloseObject.customMetadata, schema: jobBoardCloseJob.schema },
    });
    if (jobBoardCloseWritten === null) return response({ ok: false, error: "job_close_conflict", outcome: "rejected" }, 409);
    if (!jobBoardCloseWritten) fail("job_update_unavailable", 503);
    return response({ ok: true, job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(jobBoardClosedJob)) });
  }
  const screening = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/candidates\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/screening$/.exec(action);
  if (request.method === "POST" && screening) {
    const [,jobId,ref] = screening;
    const input = await request.json().catch(()=>null);
    if (!input || typeof input.excluded !== "boolean" ||
        !(input.expected_revision === null || typeof input.expected_revision === "string" && /^[a-f0-9-]{36}$/.test(input.expected_revision)) ||
        Object.keys(input).some(k=>!["excluded","expected_revision"].includes(k))) fail("owner_screening_invalid");
    const job = await api.getJson(env, api.jobKey(jobId));
    if (job?.schema !== "mmd_public_job_board_v2.job" || job.id !== jobId) fail("job_not_found",404);
    const row = await api.getJson(env, `${ROOT}/applications/${jobId}/${ref}.json`);
    if (row?.schema !== "mmd_public_job_board_v2.application" || row.job_id !== jobId ||
        row.application_ref !== ref || !screenable(row)) fail("application_not_found",404);
    const {state, etag} = await readScreening(env,jobId,ref);
    if ((state?.revision ?? null) !== input.expected_revision) fail("owner_screening_conflict",409);
    if (state && !etag) fail("owner_screening_version_unavailable",503);
    // Do not hide selections, TBC requests, or released applicants that need
    // operational follow-up. Restore is always available.
    if (input.excluded && api.withCuratedApplication) {
      const view = await api.withCuratedApplication(env,row);
      if (view.curated_application || view.curated_job_status) fail("owner_screening_locked",409);
    }
    const next = {schema:"mmd_job_board_owner_screening_v1", job_id:jobId, application_ref:ref,
      excluded:input.excluded,revision:crypto.randomUUID(),updated_at:new Date().toISOString()};
    const saved = await env.PUBLIC_ACCESS_EVIDENCE.put(screeningKey(jobId,ref),JSON.stringify(next),{
      onlyIf:state ? {etagMatches:etag} : {etagDoesNotMatch:"*"},httpMetadata:{contentType:"application/json"}});
    if (!saved) fail("owner_screening_conflict",409);
    return response({ok:true,job_id:jobId,application_ref:ref,owner_screening:next});
  }
  const reviewUpdate = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/owner-review$/.exec(action);
  if (request.method === "POST" && reviewUpdate) {
    const id = reviewUpdate[1], job = await api.getJson(env, api.jobKey(id));
    if (job?.schema !== "mmd_public_job_board_v2.job") return response({ ok: false, error: "job_not_found" }, 404);
    const input = await request.json().catch(() => null);
    if (!input || !REVIEW_TYPES.has(input.kind) || !REVIEW_STATES.has(input.completion) ||
        !(input.expected_revision === null || typeof input.expected_revision === "string" && /^[a-f0-9-]{36}$/.test(input.expected_revision)) ||
        Object.keys(input).some(key => !["kind","completion","expected_revision"].includes(key))) fail("owner_review_invalid");
    const { state, etag } = await readOwnerReview(env, id);
    if ((state?.revision ?? null) !== input.expected_revision) return response({ ok: false, error: "owner_review_conflict" }, 409);
    if (state && !etag) fail("owner_review_version_unavailable", 503);
    const next = { schema: "mmd_job_board_owner_review_v1", job_id: id, kind: input.kind, completion: input.completion, revision: crypto.randomUUID(), updated_at: new Date().toISOString() };
    const saved = await env.PUBLIC_ACCESS_EVIDENCE.put(reviewKey(id), JSON.stringify(next), { onlyIf: state ? { etagMatches: etag } : { etagDoesNotMatch: "*" }, httpMetadata: { contentType: "application/json" } });
    if (!saved) return response({ ok: false, error: "owner_review_conflict" }, 409);
    return response({ ok: true, job_id: id, owner_review: next });
  }
  if (request.method !== "GET") return response({ ok: false, error: "method_not_allowed" }, 405);
  if (action === "status") {
    const key = await reservationKey(owner, url.searchParams.get("idempotency_key"));
    const reservation = await api.getJson(env, key);
    if (!reservation) return response({ ok: true, state: "not_found", retry_safe: true });
    if (reservation.schema !== "mmd_broadcast_publish_v1" || !reservation.job?.id) fail("publish_reservation_invalid", 503);
    const job = await api.getJson(env, api.jobKey(reservation.job.id));
    if (!job) return response({ ok: true, state: "pending", retry_safe: true, job_id: reservation.job.id });
    if (job.schema !== "mmd_public_job_board_v2.job" || job.broadcast_operation !== await hash(key)) fail("publish_job_integrity_failed", 503);
    const alias = await api.getJson(env, api.shortJobKey(job.short_code));
    if (alias?.job_id !== job.id) fail("publish_short_link_integrity_failed", 503);
    return response({ ok: true, state: "published", retry_safe: false, job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(job)), job_id: job.id, broadcast_url: api.ownerJobView(job).broadcast_url });
  }
  if (action === "jobs") {
    const limit = Number(url.searchParams.get("limit") || 20);
    const cursor = url.searchParams.get("cursor") || undefined;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50 || (cursor && cursor.length > 2048)) fail("pagination_invalid");
    const page = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix: `${ROOT}/jobs/`, limit, ...(cursor ? { cursor } : {}) });
    const jobs = await Promise.all(page.objects.map(async object => {
      const row = await api.getJson(env, object.key);
      if (row?.schema !== "mmd_public_job_board_v2.job") fail("stored_record_invalid", 503);
      return jobWithReview(env, api, row, url.searchParams.get("owner_review") === "1");
    }));
    return response({ ok: true, jobs, next_cursor: page.truncated ? page.cursor : null });
  }
  const review = /^jobs\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/candidates(?:\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/media\/([1-9]|10))?$/.exec(action);
  if (review) {
    const [, jobId, applicationRef, slot] = review;
    const job = await api.getJson(env, api.jobKey(jobId));
    if (job?.schema !== "mmd_public_job_board_v2.job") return response({ ok: false, error: "job_not_found" }, 404);
    if (!applicationRef && url.searchParams.has("page")) {
      const cursor = url.searchParams.get("cursor") || undefined;
      if (cursor && cursor.length > 2048) fail("pagination_invalid");
      const prefix = `${ROOT}/applications/${jobId}/`;
      const page = await env.PUBLIC_ACCESS_EVIDENCE.list({ prefix, limit: 32, cursor });
      const summary = url.searchParams.get("summary") === "1";
      const candidates = await Promise.all(page.objects.map(async ({ key }) => {
        const row = await api.getJson(env, key);
        if (row?.schema !== "mmd_public_job_board_v2.application" || row.job_id !== jobId ||
            key !== prefix + row.application_ref + ".json") fail("stored_record_invalid", 503);
        if (summary) return row;
        const view = api.withCuratedApplication ? await api.withCuratedApplication(env, row) : row;
        return withJobBoardTelegramContact(env, await withScreening(env, view));
      }));
      if (page.truncated && !page.cursor) fail("pagination_incomplete", 503);
      return response({ ok: true, job: summary ? { id: jobId } : await jobWithReview(env, api, job, url.searchParams.get("owner_review") === "1"),
        ...(summary ? { counts: countCandidatePage(jobId, candidates) } : { candidates }), next_cursor: page.truncated ? page.cursor : null });
    }
    if (!applicationRef) return response({ ok: true, job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(job)), candidates: await Promise.all((await api.listApplications(env, jobId)).map(row => withScreening(env, row))) });
    const application = await api.getJson(env, `${ROOT}/applications/${jobId}/${applicationRef}.json`);
    if (application?.schema !== "mmd_public_job_board_v2.application" || application?.job_id !== jobId || application?.application_ref !== applicationRef || application.submission_status !== "submitted") return response({ ok: false, error: "application_not_found" }, 404);
    const upload = application.uploads?.find(item => Number(item.slot) === Number(slot));
    const types = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "video/mp4", "video/quicktime", "video/webm"]);
    const prefix = `${ROOT}/private-media/${jobId}/${applicationRef}/`;
    const contact = application.application_kind === "direct_contact";
    const contactKey = upload && /^APP-CONTACT-[a-f0-9]{64}$/.test(applicationRef) && Number(slot) <= 5 &&
      upload.kind === "attachment" && /^DCA-[a-f0-9]{32}$/.test(upload.attachment_ref || "") &&
      upload.key === `${prefix}${slot}-${upload.attachment_ref}.bin`;
    const ordinaryKey = upload && types.has(upload.content_type) && upload.key?.startsWith(prefix) &&
      new RegExp(`^${slot}\\.[a-z0-9]+$`).test(upload.key.slice(prefix.length));
    if (!(contact ? contactKey : ordinaryKey)) return response({ ok: false, error: "media_not_found" }, 404);
    // Callback attachments never become a general-purpose same-origin document host.
    // Only decoder-safe media can render inline; documents, SVG and other files download.
    const inline = !contact || CONTACT_PREVIEW_TYPES.has(upload.content_type);
    const headers = new Headers({ "content-type": inline ? upload.content_type : "application/octet-stream", "cache-control": "no-store, private", "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin", "accept-ranges": "bytes" });
    if (contact) {
      headers.set("content-disposition", `${inline ? "inline" : "attachment"}; filename="attachment-${slot}"; filename*=UTF-8''${contactFilename(upload.name, slot)}`);
      headers.set("content-security-policy", "default-src 'none'; sandbox");
    }
    const rangeHeader = request.headers.get("range");
    let range;
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      const metadata = await env.PUBLIC_ACCESS_EVIDENCE.head(upload.key);
      if (!metadata) return response({ ok: false, error: "media_not_found" }, 404);
      const size = metadata.size;
      const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2]));
      const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
      if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start || (!match[1] && Number(match[2]) <= 0)) return response({ ok: false, error: "media_range_invalid" }, 416);
      range = { offset: start, length: end - start + 1 };
      headers.set("content-range", `bytes ${start}-${end}/${size}`);
      headers.set("content-length", String(range.length));
    }
    const object = await env.PUBLIC_ACCESS_EVIDENCE.get(upload.key, range ? { range } : undefined);
    if (!object) return response({ ok: false, error: "media_not_found" }, 404);
    if (!range && Number.isSafeInteger(object.size)) headers.set("content-length", String(object.size));
    return new Response(object.body, { status: range ? 206 : 200, headers });
  }
  if (action.startsWith("jobs/")) {
    const id = decodeURIComponent(action.slice(5));
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(id)) fail("job_id_invalid");
    const job = await api.getJson(env, api.jobKey(id));
    if (!job) return response({ ok: false, error: "job_not_found" }, 404);
    if (job.schema !== "mmd_public_job_board_v2.job") fail("stored_record_invalid", 503);
    return response({ ok: true, job: api.ownerJobView(api.applyOwnerConfirmedJobCorrections(job)) });
  }
  return response({ ok: false, error: "not_found" }, 404);
}
