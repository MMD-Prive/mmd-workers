// Standalone group selection extends the existing Partner Shortlist storage
// and preview machinery. Each invitation grants access to one participant only.
import {constantTimeEqual} from "../../payments-worker/lib/payment-primitives.js";
const REQ = /^req_[A-Za-z0-9_-]{12,80}$/;
const REC = /^rec[A-Za-z0-9]{14}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const ID = /^[a-f0-9]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const PREFIX = "partner-shortlists/v1/curated/";
const OWNER = "/v1/admin/model-selections/curated";
const PARTICIPANT = "/v1/partner/model-selections/curated";
const FINAL_INTERNAL = "/__internal/curated-finalization/";
const DELIVERY_CURSOR = PREFIX + "finalization-delivery-cursor.json";
const PUBLIC_PAGE = "/partner/models";
// Same upper bound as short-form Job Board photo uploads. Process one image at a time.
const MAX_SOURCE_PHOTO_BYTES = 25 * 1024 * 1024;
const PER_VOLUME = 12;
const MAX_MODELS = PER_VOLUME * 2;
const hasSecondVolume = value => value.models.some(m => m.volume === 2);
function canAppendVolume(value) {
  return active(value) && REF.test(value.sourceJobId || "") && !hasSecondVolume(value) &&
    value.models.every(m => m.jobId === value.sourceJobId) &&
    !value.paymentLink && !value.finalization && !pendingRevision(value) &&
    Date.now() < Date.parse(deadlines(value).customerReturnAt) &&
    !value.participants.some(p => participantProjection(p, value, true).queueRequest);
}
const MAX_PHOTOS = 20;
const MAX_RECEIPTS = 100;
const MAX_ATTEMPTS = 8;
const MAX_REVISION_ROUNDS = 2;
const MAX_PARTICIPANTS = 5;
const DAY = 86400000;
const REVIEWABLE = new Set(["candidate_pending_owner", "owner_approved", "bound_after_owner_review", "new_candidate"]);
const MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const HEIF_MIME = new Set(["image/heic", "image/heif"]);
const HEADERS = {
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex,nofollow,noarchive",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
};
const key = id => PREFIX + "records/" + id + ".json";
const photoKey = (id, photo) => PREFIX + "previews/" + id + "/" + photo;
const now = () => new Date().toISOString();
const json = (data, status = 200) => Response.json(data, {status, headers: HEADERS});
const fail = (code, status = 400) => { throw Object.assign(new Error(code), {code, status}); };
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const number = (value, min, max) => Number.isInteger(value) && value >= min && value <= max ? value : null;
const active = value => value.state === "active" && Date.parse(value.expiresAt) > Date.now();

function text(value, max, code, required = false) {
  if (value == null && !required) return "";
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(code);
  const result = value.trim().normalize("NFC");
  if (required && !result) fail(code);
  return result;
}

function brief(input) {
  if (!object(input)) fail("invalid_brief");
  const selectionLimit = input.selection_limit === undefined ? 3 : input.selection_limit;
  if (!Number.isInteger(selectionLimit) || selectionLimit < 1 || selectionLimit > 5) fail("invalid_selection_limit");
  return {
    title: text(input.title, 120, "invalid_brief_title", true),
    details: text(input.details, 2000, "invalid_brief_details", true),
    selection_limit: selectionLimit,
  };
}

const selectionVersion = value => value.selectionVersion ?? 1;
const invitationVersion = participant => participant.invitationVersion ?? 1;
const pendingRevision = value => (value.revisionRequests || []).find(item => !item.fulfilledAt) || null;
const responseVersion = participant => participant.response?.selectionVersion ?? 1;
const needsReview = (value, participant) => !!participant.response &&
  (responseVersion(participant) !== selectionVersion(value) || !!pendingRevision(value));

function calendarDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T00:00:00Z")) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
}

function timestamp(value, code) {
  if (typeof value !== "string" || !calendarDate(value.slice(0, 10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !Number.isFinite(Date.parse(value))) fail(code);
  return new Date(value).toISOString();
}

function deadlineInput(input, expiresAt, future = true) {
  if (!object(input) || Object.keys(input).some(key => !["friend_selection_at", "customer_return_at"].includes(key))) fail("invalid_deadlines");
  const friendSelectionAt = timestamp(input.friend_selection_at, "invalid_deadlines");
  const customerReturnAt = timestamp(input.customer_return_at, "invalid_deadlines");
  if (Date.parse(friendSelectionAt) >= Date.parse(customerReturnAt) || Date.parse(customerReturnAt) > Date.parse(expiresAt) ||
      future && Date.parse(friendSelectionAt) <= Date.now()) fail("invalid_deadlines");
  return {friendSelectionAt, customerReturnAt};
}

function deadlines(value) {
  return value.deadlines || {friendSelectionAt: value.expiresAt, customerReturnAt: value.expiresAt};
}

function assertDeadline(value, participant) {
  const primary = participant.role === "primary";
  if (Date.now() >= Date.parse(deadlines(value)[primary ? "customerReturnAt" : "friendSelectionAt"])) {
    fail(primary ? "customer_return_closed" : "friend_selection_closed", 409);
  }
}

function scheduleInput(input, source = "owner") {
  if (input === null) return null;
  if (!object(input) || Object.keys(input).some(key => !["date", "time", "end_time"].includes(key)) ||
      !calendarDate(input.date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time || "") ||
      input.end_time !== undefined && input.end_time !== "" &&
      (typeof input.end_time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.end_time))) fail("invalid_job_schedule");
  return {date: input.date, time: input.time, endTime: input.end_time || "", timeZone: "Asia/Bangkok", source};
}

function sourceSchedule(job) {
  try { return scheduleInput({date: job.public?.date, time: job.public?.time}, "job"); } catch { return null; }
}

function inferredSchedule(models) {
  const schedule = models[0]?.sourceSchedule;
  return schedule && models.every(model => JSON.stringify(model.sourceSchedule) === JSON.stringify(schedule)) ? {...schedule} : null;
}

function assertVersion(value, version) {
  if (version !== selectionVersion(value)) fail("selection_version_conflict", 409);
}

function operationInput(input) {
  if (!object(input) || !Number.isSafeInteger(input.revision) || input.revision < 0) fail("invalid_revision");
  const version = input.selection_version ?? 1;
  if (!Number.isSafeInteger(version) || version < 1) fail("invalid_selection_version");
  const operation = text(input.operation_id, 100, "invalid_operation_id", true);
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(operation)) fail("invalid_operation_id");
  return {revision: input.revision, version, operation};
}

function profileInput(input) {
  if (!object(input) || !Object.keys(input).length ||
      Object.keys(input).some(key => !["nickname", "contact", "contact_permission"].includes(key))) fail("invalid_profile");
  const result = {};
  if (Object.prototype.hasOwnProperty.call(input, "nickname")) {
    if (typeof input.nickname !== "string" || /[\r\n\t]/.test(input.nickname)) fail("invalid_profile_nickname");
    result.nickname = text(input.nickname, 60, "invalid_profile_nickname");
    if (result.nickname.length > 60) fail("invalid_profile_nickname");
  }
  if (Object.prototype.hasOwnProperty.call(input, "contact")) {
    if (typeof input.contact !== "string" || /[\r\n\t]/.test(input.contact)) fail("invalid_profile_contact");
    result.contact = text(input.contact, 160, "invalid_profile_contact");
    if (result.contact.length > 160) fail("invalid_profile_contact");
    if (input.contact_permission !== !!result.contact) fail("contact_permission_required");
    result.contactPermission = input.contact_permission;
  } else if (Object.prototype.hasOwnProperty.call(input, "contact_permission")) fail("invalid_profile_contact");
  return result;
}

function profileProjection(profile, owner) {
  if (!profile) return null;
  return {
    nickname: profile.nickname,
    // Shared invitations are bearer capabilities. Even the holder never gets
    // saved contact back; only the authenticated owner can read it.
    ...(owner ? {contact: profile.contact} : {contactProvided: !!profile.contact}),
    contactPermission: profile.contactPermission, purpose: "this_request", source: "self_reported", updatedAt: profile.updatedAt,
  };
}

function validateSelectionSettings(value) {
  if (!Number.isSafeInteger(selectionVersion(value)) || selectionVersion(value) < 1 ||
      !Array.isArray(value.revisionRequests || []) || (value.revisionRequests || []).length > MAX_REVISION_ROUNDS ||
      !Array.isArray(value.ownerReceipts || []) || (value.ownerReceipts || []).length > MAX_RECEIPTS) fail("record_unavailable", 503);
  try {
    if (value.deadlines) deadlineInput({friend_selection_at: value.deadlines.friendSelectionAt, customer_return_at: value.deadlines.customerReturnAt}, value.expiresAt, false);
    if (value.jobSchedule) {
      scheduleInput({date: value.jobSchedule.date, time: value.jobSchedule.time, end_time: value.jobSchedule.endTime});
      if (!["owner", "job"].includes(value.jobSchedule.source) || value.jobSchedule.timeZone !== "Asia/Bangkok") fail("invalid_job_schedule");
    }
  } catch { fail("record_unavailable", 503); }
  const requests = value.revisionRequests || [];
  if (requests.some((item, index) => !ID.test(item.id || "") || item.round !== index + 1 ||
      typeof item.note !== "string" || !item.note || item.note.length > 2000 || !Number.isFinite(Date.parse(item.requestedAt)) ||
      item.fulfilledAt != null && !Number.isFinite(Date.parse(item.fulfilledAt))) ||
      requests.filter(item => !item.fulfilledAt).length > 1 || requests.some((item, index) => !item.fulfilledAt && index !== requests.length - 1)) fail("record_unavailable", 503);
  for (const participant of value.participants) {
    const stars = participant.starredModelIds || [], queue = participant.queueRequest;
    const delegation = participant.delegation, profile = participant.profile;
    if (!Number.isSafeInteger(invitationVersion(participant)) || invitationVersion(participant) < 1 ||
        delegation != null && (participant.role !== "participant" || !object(delegation) ||
          !ID.test(delegation.nonce || "") || !DIGEST.test(delegation.issuerHash || ""))) fail("record_unavailable", 503);
    if (profile != null) {
      try {
        const normalized = profileInput({nickname: profile.nickname, contact: profile.contact, contact_permission: profile.contactPermission});
        if (normalized.nickname !== profile.nickname || normalized.contact !== profile.contact ||
            profile.source !== "self_reported" || profile.purpose !== "this_request" || !Number.isFinite(Date.parse(profile.updatedAt))) fail("invalid_profile");
      } catch { fail("record_unavailable", 503); }
    }
    if (participant.receipts.some(receipt => receipt.shareLink != null && (participant.role !== "primary" ||
        !object(receipt.shareLink) || !value.participants.some(p => p.id === receipt.shareLink.participantId && p.role === "participant") ||
        !Number.isSafeInteger(receipt.shareLink.invitationVersion) || receipt.shareLink.invitationVersion < 1 ||
        !DIGEST.test(receipt.shareLink.tokenHash || "") || !DIGEST.test(receipt.shareLink.issuerHash || "")))) fail("record_unavailable", 503);
    if (!Array.isArray(stars) || stars.length > MAX_MODELS || new Set(stars).size !== stars.length || stars.some(id => !value.models.some(m => m.id === id)) ||
        participant.response && (!Number.isSafeInteger(responseVersion(participant)) || responseVersion(participant) < 1 || responseVersion(participant) > selectionVersion(value))) fail("record_unavailable", 503);
    if (queue != null && (participant.role !== "primary" || queue.state !== "TBC" || queue.confirmed !== false || queue.calendarChanged !== false ||
        !Number.isSafeInteger(queue.selectionVersion) || queue.selectionVersion < 1 || queue.selectionVersion > selectionVersion(value) ||
        !Array.isArray(queue.modelIds) || !queue.modelIds.length || queue.modelIds.length > value.brief.selection_limit ||
        new Set(queue.modelIds).size !== queue.modelIds.length || queue.modelIds.some(id => !value.models.some(m => m.id === id)) ||
        !Number.isFinite(Date.parse(queue.requestedAt)) || !Number.isFinite(Date.parse(queue.expiresAt)))) fail("record_unavailable", 503);
  }
}

function participantSpecs(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_PARTICIPANTS) fail("invalid_participant_count");
  const specs = input.map((p, index) => {
    if (!object(p)) fail("invalid_participant");
    const role = p.role === undefined ? (index === 0 ? "primary" : "participant") : p.role;
    if (!["primary", "participant"].includes(role)) fail("invalid_participant_role");
    return {
      label: text(p.label, 60, "invalid_participant_label", true),
      brief: text(p.brief, 500, "invalid_participant_brief"),
      role,
    };
  });
  if (new Set(specs.map(p => p.label.toLowerCase())).size !== specs.length) fail("duplicate_participant_label");
  if (specs.filter(p => p.role === "primary").length !== 1) fail("one_primary_participant_required");
  return specs;
}

export function isCuratedPath(path) {
  return path === OWNER || path.startsWith(OWNER + "/") || path.startsWith(PARTICIPANT + "/") || path.startsWith(FINAL_INTERNAL);
}

export async function handleCurated(request, env, h) {
  try {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, "");
    if (path.startsWith(FINAL_INTERNAL)) return await internalFinalization(request, env, h, url, path);
    h.checkOrigin(request);
    if (["t", "token", "g"].some(name => url.searchParams.has(name))) fail("token_header_required");
    if (path === OWNER || path.startsWith(OWNER + "/")) return await ownerAction(request, env, h);
    if (path.startsWith(PARTICIPANT + "/")) {
      return await participantAction(request, env, h, path.slice(PARTICIPANT.length + 1).split("/"));
    }
    fail("not_found", 404);
  } catch (error) {
    return json({ok: false, error: error.code || "curated_unavailable"}, error.status || 503);
  }
}

async function idFor(h, clientId, requestId) {
  if (!REC.test(clientId || "") || !REQ.test(requestId || "")) fail("invalid_request_scope");
  return (await h.hash("curated-selection:" + clientId + ":" + requestId)).slice(0, 32);
}

async function read(env, h, id, required = true) {
  if (!ID.test(id || "")) fail("not_found", 404);
  const obj = await h.store(env).get(key(id));
  if (!obj) {
    if (required) fail("not_found", 404);
    return null;
  }
  if (typeof obj.etag !== "string" || !obj.etag) fail("record_unavailable", 503);
  const value = await obj.json();
  if (value?.schema !== "mmd_curated_presentation_v2" || value.id !== id ||
      value.audience !== "public" || !REC.test(value.recordId || "") ||
      !REC.test(value.clientId || "") || !REQ.test(value.requestId || "") ||
      (value.sourceJobId != null && (typeof value.sourceJobId !== "string" || !REF.test(value.sourceJobId))) ||
      !["active", "revoked"].includes(value.state) ||
      !Number.isFinite(Date.parse(value.expiresAt)) ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      !object(value.brief) || !Array.isArray(value.models) || !value.models.length ||
      value.models.length > MAX_MODELS || !Array.isArray(value.participants) ||
      value.participants.length < 1 || value.participants.length > MAX_PARTICIPANTS ||
      value.participants.filter(p => p.role === "primary").length !== 1) fail("record_unavailable", 503);
  try {
    brief(value.brief);
    participantSpecs(value.participants);
  } catch { fail("record_unavailable", 503); }
  if (new Set(value.models.map(m => m?.id)).size !== value.models.length ||
      new Set(value.participants.map(p => p?.id)).size !== value.participants.length ||
      new Set(value.participants.map(p => p?.tokenHash)).size !== value.participants.length ||
      value.models.some(m => !object(m) || !ID.test(m.id || "") || m.guestShare !== true ||
        (m.customerMessage !== undefined && (typeof m.customerMessage !== "string" || m.customerMessage.length > 500)) ||
        !m.guestConsentReference || !Array.isArray(m.photos) || !m.photos.length) ||
      value.participants.some(p => !ID.test(p.id || "") || !DIGEST.test(p.tokenHash || "") ||
        !Number.isSafeInteger(p.revision) || p.revision < 0 ||
        !["pending", "draft", "submitted"].includes(p.status) ||
        !Array.isArray(p.receipts) || p.receipts.length > MAX_RECEIPTS ||
        (p.status === "pending" ? p.response !== null : !object(p.response)))) fail("record_unavailable", 503);
  validateSelectionSettings(value);
  if (value.finalization != null) validateFinalization(value);
  return {value, etag: obj.etag};
}

// A lost CAS returns null. Callers re-read the whole object and change ONLY their
// participant; another person's response never becomes a stale write casualty.
async function save(env, h, entry, next) {
  next = {...next, revision: entry.value.revision + 1, updatedAt: now()};
  const written = await h.store(env).put(key(next.id), JSON.stringify(next), {
    onlyIf: {etagMatches: entry.etag}, httpMetadata: {contentType: "application/json"},
  });
  return written ? next : null;
}

async function assertSources(env, value) {
  if (!env.PUBLIC_JOB_BOARD_SOURCE?.fetch) fail("source_authority_unavailable", 503);
  const response = await env.PUBLIC_JOB_BOARD_SOURCE.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-source-check", {
    method: "POST",
    headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
    body: JSON.stringify({
      audience: value.audience,
      ...(value.sourceJobId ? {source_job_id: value.sourceJobId} : {}),
      candidates: value.models.map(m => ({
        job_id: m.jobId, application_ref: m.applicationRef,
        photos: m.photos.map(p => ({slot: p.slot, sha256: p.sourceHash})),
      })),
    }),
    signal: AbortSignal.timeout(15000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    if (response.status === 410 && data?.error === "curated_job_completed") fail("session_expired", 410);
    fail(response.status === 409 ? "source_review_required" : "source_authority_unavailable", response.status === 409 ? 409 : 503);
  }
}

async function assertRequestActive(env, value) {
  if (!env.ADMIN?.fetch) fail("request_authority_unavailable", 503);
  const response = await env.ADMIN.fetch(new Request("https://curated-selection-admin.internal/__internal/admin/curated-request-check", {
    method: "POST",
    headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
    body: JSON.stringify({record_id: value.recordId, request_id: value.requestId, canonical_client_id: value.clientId,
      source_job_ids: [...new Set(value.models.map(model => model.jobId))]}),
    signal: AbortSignal.timeout(10000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    const closed = response.status === 409 || response.status === 404;
    fail(closed ? "link_closed" : "request_authority_unavailable", closed ? 410 : 503);
  }
  const sourceJobId = data.source_job_id ?? null;
  if (sourceJobId !== null && (typeof sourceJobId !== "string" || !REF.test(sourceJobId))) fail("request_authority_unavailable", 503);
  if (sourceJobId !== (value.sourceJobId ?? null) ||
      sourceJobId && value.models.some(model => model.jobId !== sourceJobId)) fail("link_closed", 410);
}

async function assertAccessible(env, value) {
  if (!active(value)) fail("link_closed", 410);
  await assertRequestActive(env, value);
  await assertSources(env, value);
  if (!active(value)) fail("link_closed", 410);
}

async function ownerScope(request, env, h, cookie, recordId) {
  if (!REC.test(recordId || "")) fail("invalid_request_scope");
  const response = await h.adminFetch(request, env, "/v1/admin/my-mmd/your-request?presentation_record=" + encodeURIComponent(recordId), cookie);
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true || data.request?.record_id !== recordId) {
    fail("request_scope_unavailable", response.status === 403 ? 403 : response.status === 503 ? 503 : 409);
  }
  const scope = data.request;
  if (scope.audience !== "public") fail("private_presentation_policy_required", 403);
  if (!REC.test(scope.canonical_client_id || "") || !REQ.test(scope.request_id || "") ||
      scope.source_job_id != null && (typeof scope.source_job_id !== "string" || !REF.test(scope.source_job_id))) fail("invalid_request_scope", 409);
  return {...scope, source_job_id: scope.source_job_id ?? null};
}

function assertCandidateJobScope(sourceJobId, candidates) {
  if (sourceJobId && candidates.some(spec => spec?.job_id !== sourceJobId)) fail("candidate_job_mismatch", 409);
}

async function candidate(request, env, h, cookie, spec) {
  if (!object(spec) || !REF.test(spec.job_id || "") || !REF.test(spec.application_ref || "") ||
      spec.reviewed !== true || !Array.isArray(spec.slots) || !spec.slots.length ||
      spec.slots.length > 4 || spec.slots.some(x => !Number.isInteger(x) || x < 1 || x > 8) ||
      new Set(spec.slots).size !== spec.slots.length) fail("photo_review_required");
  // All recipients are independently invited clients. The owner must attest
  // group sharing for every displayed profile; ordinary profile consent alone
  // never silently widens this presentation to the whole group.
  if (spec.guest_share !== true) fail("group_consent_required", 403);
  const guestConsent = text(spec.guest_consent_reference, 160, "guest_consent_reference_required", true);
  const label = text(spec.display_name, 80, "reviewed_display_name_required", true);
  let cursor = "", row = null, job;
  const seen = new Set();
  for (let page = 0; page < 100; page++) {
    const query = new URLSearchParams({page: "1", ...(cursor ? {cursor} : {})});
    const response = await h.adminFetch(request, env, "/v1/admin/jobs/broadcast/" + encodeURIComponent(spec.job_id) + "/candidates?" + query, cookie);
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true || data.job?.id !== spec.job_id || !Array.isArray(data.candidates)) fail("candidate_source_unavailable", 503);
    job = data.job;
    row = data.candidates.find(a => a.application_ref === spec.application_ref);
    if (row) break;
    if (data.next_cursor === null) break;
    cursor = data.next_cursor;
    if (!cursor || seen.has(cursor)) fail("candidate_source_unavailable", 503);
    seen.add(cursor);
  }
  if (!row || job.public?.world !== "public" || !["job", "recruitment"].includes(job.public?.listing_kind) ||
      !["published", "closed"].includes(job.status) || row.job_id !== job.id ||
      row.owner_screening?.excluded === true || row.application_kind === "direct_contact" || row.submission_status !== "submitted" ||
      !REVIEWABLE.has(row.workflow_status) || row.applicant?.share_profile_consent !== true) fail("candidate_not_eligible", 409);
  const selected = spec.slots.map(slot => {
    const upload = row.uploads?.find(x => x.slot === slot);
    if (!upload || !MIME.has(upload.content_type) || !DIGEST.test(upload.sha256 || "")) fail("photo_not_approved", 409);
    return {slot, sourceHash: upload.sha256, sourceType: upload.content_type};
  });
  const customerMessage = typeof row.applicant.customer_message === "string" ? row.applicant.customer_message.trim().slice(0, 500) : "";
  return {
    id: h.randomId(), jobId: job.id, applicationRef: row.application_ref, name: label,
    ...(customerMessage ? {customerMessage} : {}),
    age: number(row.applicant.age, 18, 100), height: number(row.applicant.height_cm, 120, 230),
    weight: number(row.applicant.weight_kg, 35, 250), reviewedAt: now(),
    guestShare: true, guestConsentReference: guestConsent, photos: selected, sourceSchedule: sourceSchedule(job),
  };
}

async function preparePreviews(request, env, h, cookie, id, models) {
  for (const model of models) {
    for (const photo of model.photos) {
      const path = "/v1/admin/jobs/broadcast/" + encodeURIComponent(model.jobId) + "/candidates/" + encodeURIComponent(model.applicationRef) + "/media/" + photo.slot;
      const response = await h.adminFetch(request, env, path, cookie);
      if (!response.ok || (response.headers.get("content-type") || "").split(";")[0] !== photo.sourceType) fail("photo_source_unavailable", 503);
      const data = await h.bytes(response.body, MAX_SOURCE_PHOTO_BYTES);
      if (await h.hash(data) !== photo.sourceHash) fail("photo_source_changed", 409);
      h.checkImage(data, photo.sourceType);
      const preview = await h.makePreview(env, data);
      photo.id = h.randomId(); photo.preview = preview.metadata;
      if (!await h.store(env).put(photoKey(id, photo.id), preview.data, {
        onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "image/webp"},
        customMetadata: {sha256: photo.preview.sha256, presentation_id: id},
      })) fail("preview_store_conflict", 409);
    }
  }
}

function assertCandidateBounds(models) {
  if (!models.length || [1, 2].some(volume => {
    const group = models.filter(m => (m.volume ?? 1) === volume);
    return group.length > PER_VOLUME || group.reduce((n, m) => n + m.photos.length, 0) > MAX_PHOTOS;
  }) ||
      new Set(models.map(model => model.jobId + ":" + model.applicationRef)).size !== models.length) fail("invalid_candidates");
}

const canonicalInput = value => Array.isArray(value) ? value.map(canonicalInput) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalInput(value[key])])) : value;

function canPrepareCandidates(value) {
  return !hasSecondVolume(value) && active(value) && REF.test(value.sourceJobId || "") &&
    value.models.every(model => model.jobId === value.sourceJobId) &&
    !value.paymentLink && !value.finalization && !(value.revisionRequests || []).length &&
    Date.now() < Date.parse(deadlines(value).customerReturnAt) &&
    value.participants.every(participant => participant.status === "pending" && participant.response === null &&
      !(participant.starredModelIds || []).length && participant.queueRequest == null && participant.profile == null &&
      // Clearing a choice must not reopen preparation. Only validated sharing
      // receipts may precede it; unknown or missing activity history fails closed.
      participant.revision === participant.receipts.length &&
      participant.receipts.every(receipt => participant.role === "primary" && object(receipt.shareLink)));
}

// Vol. 2 model-list edit: owner may add or remove models on the existing link
// as long as nobody has sent an answer back to MMD. It never uses a customer
// revision round, and removed models also leave every participant's stars.
function canEditModels(value, requireSecondVolume = true) {
  return (!requireSecondVolume || hasSecondVolume(value)) && active(value) && REF.test(value.sourceJobId || "") &&
    value.models.every(model => model.jobId === value.sourceJobId) &&
    !value.paymentLink && !value.finalization && !pendingRevision(value) &&
    Date.now() < Date.parse(deadlines(value).customerReturnAt) &&
    value.participants.every(participant => participant.status === "pending" && participant.response === null &&
      participant.queueRequest == null && participant.profile == null);
}

async function ownerSelectionUpdate(request, env, h, cookie, firstEntry, input) {
  if (!firstEntry) fail("not_found", 404);
  const appending = input.action === "append_volume";
  const editing = input.action === "edit_models";
  const preparing = input.action === "prepare_candidates" || editing;
  const allowed = ["action", "record_id", "operation_id", "selection_version", ...(appending ? ["candidates"] : preparing ? ["candidates", "remove_model_ids"] : ["deadlines", "job_schedule"])];
  if (input.action === "fulfill_revision") allowed.push("revision_request_id", "candidates", "brief");
  if (Object.keys(input).some(key => !allowed.includes(key)) || input.selection_version === undefined) fail("invalid_selection_update");
  const {operation, version} = operationInput({...input, revision: 0});
  const fingerprint = await h.hash(JSON.stringify(canonicalInput(Object.fromEntries(Object.entries(input).filter(([key]) => key !== "operation_id")))));
  const revisedBrief = input.brief === undefined ? undefined : brief(input.brief);
  const schedule = input.job_schedule === undefined ? undefined : scheduleInput(input.job_schedule);
  let newModels, entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value;
    await assertAccessible(env, value);
    const prior = (value.ownerReceipts || []).find(item => item.operation === operation);
    if (prior) {
      if (prior.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      return json({ok: true, item: ownerProjection(value), receipt_id: prior.id, duplicate: true});
    }
    if (appending && !canAppendVolume(value)) fail("volume_closed", 409);
    if (editing && !canEditModels(value)) fail("edit_closed", 409);
    if (preparing && !editing && !canPrepareCandidates(value)) fail("preparation_closed", 409);
    if (value.finalization) fail("selection_finalized", 409);
    assertVersion(value, version);
    if ((value.ownerReceipts || []).length >= MAX_RECEIPTS) fail("submission_limit", 429);
    const nextDeadlines = input.deadlines === undefined ? value.deadlines || null : deadlineInput(input.deadlines, value.expiresAt);
    let revisionRequests = value.revisionRequests || [], retainedModels = value.models;
    if (appending || preparing || input.action === "fulfill_revision") {
      const pending = pendingRevision(value);
      if (!appending && !preparing && (!pending || pending.id !== input.revision_request_id)) fail("revision_request_conflict", 409);
      if (preparing) {
        const removals = input.remove_model_ids === undefined ? [] : input.remove_model_ids;
        if (!Array.isArray(removals) || removals.length > MAX_MODELS ||
            removals.some(id => !ID.test(id || "") || !value.models.some(model => model.id === id)) ||
            new Set(removals).size !== removals.length || !Array.isArray(input.candidates) ||
            (!input.candidates.length && !removals.length)) fail("invalid_candidates");
        retainedModels = value.models.filter(model => !removals.includes(model.id));
        if (retainedModels.length + input.candidates.length === 0) fail("invalid_candidates");
      }
      if (!preparing && (input.candidates !== undefined && !Array.isArray(input.candidates) ||
          !(input.candidates || []).length && !revisedBrief)) fail("revision_changes_required");
      const second = appending || hasSecondVolume(value);
      if ((input.candidates || []).length + retainedModels.filter(m => (m.volume === 2) === second).length > PER_VOLUME) fail("invalid_candidates");
      assertCandidateJobScope(value.sourceJobId, input.candidates || []);
      if (!newModels) {
        newModels = [];
        for (const spec of input.candidates || []) newModels.push(await candidate(request, env, h, cookie, spec));
        if (second) for (const model of newModels) model.volume = 2;
        assertCandidateBounds([...retainedModels, ...newModels]);
        await assertSources(env, {...value, models: [...retainedModels, ...newModels]});
        await preparePreviews(request, env, h, cookie, value.id, newModels);
      }
      assertCandidateBounds([...retainedModels, ...newModels]);
      if (!preparing && !appending) revisionRequests = revisionRequests.map(item => item.id === pending.id ? {...item, fulfilledAt: now()} : item);
    } else if (input.deadlines === undefined && input.job_schedule === undefined) fail("selection_settings_required");
    const selectionChanged = preparing || input.action === "fulfill_revision" || schedule !== undefined && JSON.stringify(schedule) !== JSON.stringify(value.jobSchedule || null);
    const changed = appending || selectionChanged || JSON.stringify(nextDeadlines) !== JSON.stringify(value.deadlines || null);
    if (selectionChanged) await assertPaymentEditable(env, value, value.participants.find(p => p.role === "primary"));
    const nextVersion = selectionVersion(value) + (changed ? 1 : 0);
    const next = {
      ...value, ...(preparing ? {} : {deadlines: nextDeadlines, jobSchedule: schedule === undefined ? value.jobSchedule || null : schedule, brief: revisedBrief || value.brief}),
      models: [...retainedModels, ...(newModels || [])], revisionRequests,
      selectionVersion: nextVersion,
      participants: editing ? value.participants.map(p => ({...p,
        starredModelIds: (p.starredModelIds || []).filter(id => !(input.remove_model_ids || []).includes(id))})) :
        !preparing && changed ? value.participants.map(p => ({...p, queueRequest: null,
        // A deadline edit changes the concurrency token, not the saved choice.
        // Never promote a response already stale from an earlier model/brief edit.
        response: !selectionChanged && p.response && responseVersion(p) === selectionVersion(value)
          ? {...p.response, selectionVersion: nextVersion} : p.response,
      })) : value.participants,
    };
    if (input.action === "fulfill_revision") assertDeadline(next, value.participants.find(p => p.role === "primary"));
    // A slow media read cannot use a stale source consent or bypass link closure.
    await assertAccessible(env, next);
    if (appending && !canAppendVolume(value)) fail("volume_closed", 409);
    if (editing && !canEditModels(next, false)) fail("edit_closed", 409);
    if (preparing && !editing && !canPrepareCandidates(next)) fail("preparation_closed", 409);
    if (input.deadlines !== undefined) deadlineInput(input.deadlines, value.expiresAt);
    if (input.action === "fulfill_revision") assertDeadline(next, value.participants.find(p => p.role === "primary"));
    validateSelectionSettings(next);
    const receipt = {id: h.randomId(), operation, fingerprint, createdAt: now()};
    const saved = await save(env, h, entry, {...next, ownerReceipts: [...(value.ownerReceipts || []), receipt]});
    if (saved) return json({ok: true, item: ownerProjection(saved), receipt_id: receipt.id});
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

function responseProjection(response) {
  return response ? {
    modelIds: [...response.modelIds], note: response.note, noMatch: response.noMatch,
    submittedAt: response.submittedAt, updatedAt: response.updatedAt, selectionVersion: response.selectionVersion ?? 1,
  } : null;
}

function participantProjection(participant, value, owner = false) {
  const queue = participant.queueRequest;
  const activeQueue = queue && !value.finalization && !pendingRevision(value) && queue.selectionVersion === selectionVersion(value) && Date.parse(queue.expiresAt) > Date.now();
  return {
    id: participant.id, label: participant.label, brief: participant.brief, role: participant.role,
    revision: participant.revision, status: participant.status,
    response: responseProjection(participant.response),
    starredModelIds: [...(participant.starredModelIds || [])],
    queueRequest: activeQueue ? {state: queue.state, modelIds: [...queue.modelIds], requestedAt: queue.requestedAt,
      expiresAt: queue.expiresAt, selectionVersion: queue.selectionVersion, confirmed: false, calendarChanged: false} : null,
    needsReview: needsReview(value, participant),
    profile: profileProjection(participant.profile, owner),
  };
}

function selectionProjection(value, includeRevisionNote) {
  const pending = pendingRevision(value);
  return {
    selectionVersion: selectionVersion(value), jobSchedule: value.jobSchedule ? {...value.jobSchedule} : null,
    deadlines: {...deadlines(value)}, revisionRounds: {
      used: (value.revisionRequests || []).length, limit: MAX_REVISION_ROUNDS,
      pending: pending ? {id: pending.id, round: pending.round, requestedAt: pending.requestedAt, note: includeRevisionNote ? pending.note : ""} : null,
    },
  };
}

function finalizationProjection(value) {
  const final = value.finalization;
  return final ? {id: final.id, finalizedAt: final.finalizedAt, deliveryStatus: final.delivery.status} : null;
}

// Measurements reviewed from a compcard are separate from participants' answers.
async function measuredProjection(env, h, value, participant) {
  const job = value.sourceJobId;
  if (!job || !REF.test(job)) return projection(value, participant);
  try {
    const file = await h.store(env).get(PREFIX + "measurements/" + job + ".json");
    const data = await file?.json();
    if (data?.schema !== "compcard_measurements_v1" || data.job_id !== job || !Array.isArray(data.rows)) return projection(value, participant);
    const models = value.models.map(model => {
      if (model.jobId !== job || !REF.test(model.applicationRef || "")) return model;
      const matches = data.rows.filter(r => r?.application_ref === model.applicationRef);
      if (matches.length !== 1 || matches[0].reviewed !== true) return model;
      const {height_cm, weight_kg} = matches[0];
      return {...model,
        height: model.height ?? (Number.isInteger(height_cm) && height_cm >= 120 && height_cm <= 230 ? height_cm : null),
        weight: model.weight ?? (Number.isInteger(weight_kg) && weight_kg >= 35 && weight_kg <= 250 ? weight_kg : null)};
    });
    return projection({...value, models}, participant);
  } catch { return projection(value, participant); }
}

function projection(value, participant) {
  return {
    id: value.id, expiresAt: value.expiresAt, brief: {...value.brief},
    models: value.models.map(m => ({
      ...(m.volume === 2 ? {volume: 2} : {}), id: m.id, name: m.name, age: m.age, height: m.height, weight: m.weight,
      ...(m.customerMessage ? {customer_message: m.customerMessage} : {}),
      photos: m.photos.map(p => ({id: p.id})),
    })),
    participant: participantProjection(participant, value),
    finalization: finalizationProjection(value),
    ...selectionProjection(value, participant.role === "primary"),
  };
}

// Only a first issue immediately followed by revocation can be replaced.
function canReissue(value) {
  const [p] = value.participants;
  return value.state === "revoked" && value.revision === 2 && value.selectionVersion === 1 &&
    value.ownerReceipts?.length === 0 && value.revisionRequests?.length === 0 &&
    value.participants.length === 1 && p.revision === 0 && p.invitationVersion === 1 &&
    p.delegation === null && Date.now() < Date.parse(deadlines(value).friendSelectionAt) &&
    canPrepareCandidates({...value, state: "active"});
}

async function archiveRevoked(env, h, prior) {
  const archive = PREFIX + "history/" + prior.id + "/" + prior.revision + ".json";
  const snapshot = JSON.stringify(prior);
  const bucket = h.store(env);
  const written = await bucket.put(archive, snapshot, {
    onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "application/json"},
  });
  if (!written && JSON.stringify(await (await bucket.get(archive))?.json()) !== snapshot) fail("revision_conflict", 409);
}

function ownerProjection(value, requestActive = true) {
  const submitted = value.participants.filter(p => p.status === "submitted" && !needsReview(value, p));
  const ranking = value.models.map(m => ({
    model_id: m.id, name: m.name,
    votes: submitted.filter(p => p.response.modelIds.includes(m.id)).length,
    first_choices: submitted.filter(p => p.response.modelIds[0] === m.id).length,
    interest_stars: value.participants.filter(p => (p.starredModelIds || []).includes(m.id)).length,
  })).sort((a, b) => b.votes - a.votes || b.first_choices - a.first_choices || a.name.localeCompare(b.name, "th"));
  return {
    request_id: value.requestId, presentation_id: value.id, state: value.state,
    source_job_id: value.sourceJobId ?? null,
    ...(requestActive && canReissue(value) ? {can_reissue: true} : {}),
    can_append_volume: requestActive && canAppendVolume(value),
    can_prepare_candidates: requestActive && canPrepareCandidates(value),
    can_edit_models: requestActive && canEditModels(value),
    expires_at: value.expiresAt, request_active: requestActive, revision: value.revision, brief: {...value.brief},
    models: value.models.map(m => ({
      ...(m.volume === 2 ? {volume: 2} : {}), id: m.id, name: m.name, job_id: m.jobId, application_ref: m.applicationRef,
      ...(m.customerMessage ? {customer_message: m.customerMessage} : {}),
      slots: m.photos.map(p => p.slot), guest_share: m.guestShare,
    })),
    participants: value.participants.map(p => participantProjection(p, value, true)),
    ...selectionProjection(value, true),
    payment: value.paymentLink ? {session_id: value.paymentLink.sessionId, model_ids: [...value.paymentLink.modelIds], reviewed_at: value.paymentLink.reviewedAt} : null,
    finalization: value.finalization ? {
      ...finalizationProjection(value), model_ids: [...value.finalization.modelIds], no_match: value.finalization.noMatch,
      selected: value.finalization.snapshot.selected, released: value.finalization.snapshot.released,
      delivery: {status: value.finalization.delivery.status, attempts: value.finalization.delivery.attempts,
        next_attempt_at: value.finalization.delivery.nextAttemptAt, last_error: value.finalization.delivery.lastError || null},
    } : null,
    summary: {
      total: value.participants.length, submitted: submitted.length,
      pending: value.participants.length - submitted.length, ranking,
    },
  };
}

function invitation(value, participant, token) {
  return {
    participant_id: participant.id, label: participant.label, expires_at: value.expiresAt,
    invitation_version: invitationVersion(participant),
    url: "https://mmdbkk.com" + PUBLIC_PAGE + "?curated=selection#p=" + value.id + "&u=" + participant.id + "&t=" + token,
  };
}

// The primary's raw capability is used only in memory. Storage retains the
// random nonce and hashes, never a recoverable primary or friend bearer.
async function friendToken(primaryToken, presentationId, participantId, nonce) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(primaryToken), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key,
    encoder.encode("mmd-curated-friend-invitation-v1\n" + presentationId + "\n" + participantId + "\n" + nonce)));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function recoverFriendToken(h, value, primary, participant, primaryToken) {
  if (!participant.delegation || !await constantTimeEqual(participant.delegation.issuerHash, primary.tokenHash)) return null;
  const token = await friendToken(primaryToken, value.id, participant.id, participant.delegation.nonce);
  return await constantTimeEqual(await h.hash(token), participant.tokenHash) ? token : null;
}

function assertFriendSharing(value, participant) {
  if (participant.role !== "primary") fail("primary_participant_required", 403);
  if (value.finalization) fail("selection_finalized", 409);
  if (Date.now() >= Date.parse(deadlines(value).friendSelectionAt)) fail("friend_selection_closed", 409);
}

async function shareLinks(env, h, value, participant, primaryToken) {
  assertFriendSharing(value, participant);
  await assertAccessible(env, value);
  const links = await Promise.all(value.participants.filter(p => p.role === "participant").map(async p => ({
    participant_id: p.id, label: p.label, status: p.status, invitation_version: invitationVersion(p),
    link_state: await recoverFriendToken(h, value, participant, p, primaryToken) ? "ready" : "replacement_required",
  })));
  assertFriendSharing(value, participant);
  return json({ok: true, revision: participant.revision, selectionVersion: selectionVersion(value), friendSelectionAt: deadlines(value).friendSelectionAt, links});
}

async function shareLink(request, env, h, firstEntry, tokenHash, primaryToken) {
  const raw = await h.body(request), input = operationInput(raw);
  if (Object.keys(raw).some(key => !["operation_id", "revision", "selection_version", "participant_id", "invitation_version", "replace"].includes(key)) ||
      !ID.test(raw.participant_id || "") || !Number.isSafeInteger(raw.invitation_version) || raw.invitation_version < 1 ||
      raw.replace !== undefined && typeof raw.replace !== "boolean") fail("invalid_share_link");
  const replace = raw.replace === true;
  const fingerprint = await h.hash(JSON.stringify({action: "share-link", version: input.version,
    participantId: raw.participant_id, invitationVersion: raw.invitation_version, replace, issuerHash: tokenHash}));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, primary = await linkedParticipant(value, tokenHash);
    assertFriendSharing(value, primary);
    const participant = value.participants.find(p => p.id === raw.participant_id && p.role === "participant");
    if (!participant) fail("friend_participant_required", 400);
    await assertAccessible(env, value);
    const prior = primary.receipts.find(receipt => receipt.operation === input.operation);
    if (prior) {
      if (prior.shareLink && prior.shareLink.issuerHash !== tokenHash) fail("share_link_superseded", 409);
      if (prior.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      if (!prior.shareLink || prior.shareLink.participantId !== participant.id ||
          prior.shareLink.invitationVersion !== invitationVersion(participant) || prior.shareLink.tokenHash !== participant.tokenHash) fail("share_link_superseded", 409);
      const token = await recoverFriendToken(h, value, primary, participant, primaryToken);
      if (!token) fail("share_link_superseded", 409);
      assertFriendSharing(value, primary);
      return json({ok: true, ...await measuredProjection(env, h, value, primary), invitation: invitation(value, participant, token), receipt_id: prior.id, duplicate: true});
    }
    assertVersion(value, input.version);
    if (invitationVersion(participant) !== raw.invitation_version) fail("invitation_version_conflict", 409);
    if (primary.revision !== input.revision) fail("revision_conflict", 409);
    if (primary.receipts.length >= MAX_RECEIPTS) fail("submission_limit", 429);
    let token = await recoverFriendToken(h, value, primary, participant, primaryToken), target = participant;
    if (replace) {
      const nonce = h.randomId();
      token = await friendToken(primaryToken, value.id, participant.id, nonce);
      target = {...participant, tokenHash: await h.hash(token), invitationVersion: invitationVersion(participant) + 1,
        delegation: {nonce, issuerHash: tokenHash}};
    } else if (!token) fail("friend_link_replacement_required", 409);
    const receipt = {id: h.randomId(), operation: input.operation, fingerprint, createdAt: now(),
      shareLink: {participantId: target.id, invitationVersion: invitationVersion(target), tokenHash: target.tokenHash, issuerHash: tokenHash}};
    const changed = {...primary, revision: primary.revision + 1, receipts: [...primary.receipts, receipt]};
    assertFriendSharing(value, primary);
    const saved = await save(env, h, entry, {...value,
      participants: value.participants.map(p => p.id === primary.id ? changed : p.id === target.id ? target : p)});
    if (saved) return json({ok: true, ...await measuredProjection(env, h, saved, changed), invitation: invitation(saved, target, token), receipt_id: receipt.id});
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

// The primary may add a friend within the already approved group capacity.
async function addFriend(request, env, h, firstEntry, tokenHash, primaryToken) {
  const raw = await h.body(request), input = operationInput(raw);
  if (Object.keys(raw).some(key => !["operation_id", "revision", "selection_version", "label"].includes(key))) fail("invalid_share_link");
  const label = text(raw.label, 60, "invalid_participant_label");
  if (/[\r\n\t]/.test(label) || label.length > 60) fail("invalid_participant_label");
  const fingerprint = await h.hash(JSON.stringify({action: "add-friend", version: input.version, label, issuerHash: tokenHash}));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, primary = await linkedParticipant(value, tokenHash);
    assertFriendSharing(value, primary);
    await assertAccessible(env, value);
    const prior = primary.receipts.find(receipt => receipt.operation === input.operation);
    if (prior) {
      if (prior.shareLink && prior.shareLink.issuerHash !== tokenHash) fail("share_link_superseded", 409);
      if (prior.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      const target = value.participants.find(p => p.id === prior.shareLink?.participantId && p.role === "participant");
      if (!target || prior.shareLink.invitationVersion !== invitationVersion(target) || prior.shareLink.tokenHash !== target.tokenHash) fail("share_link_superseded", 409);
      const token = await recoverFriendToken(h, value, primary, target, primaryToken);
      if (!token) fail("share_link_superseded", 409);
      assertFriendSharing(value, primary);
      return json({ok: true, ...await measuredProjection(env, h, value, primary), invitation: invitation(value, target, token), receipt_id: prior.id, duplicate: true});
    }
    assertVersion(value, input.version);
    if (primary.revision !== input.revision) fail("revision_conflict", 409);
    if (value.participants.length >= MAX_PARTICIPANTS) fail("friend_limit_reached", 409);
    if (primary.receipts.length >= MAX_RECEIPTS) fail("submission_limit", 429);
    const used = new Set(value.participants.map(p => p.label.toLowerCase()));
    let chosenLabel = label;
    if (!chosenLabel) {
      let n = 1;
      do { chosenLabel = "เพื่อน " + n++; } while (used.has(chosenLabel.toLowerCase()));
    }
    if (used.has(chosenLabel.toLowerCase())) fail("duplicate_participant_label", 409);
    const id = h.randomId(), nonce = h.randomId(), token = await friendToken(primaryToken, value.id, id, nonce);
    const createdAt = now(), target = {
      id, label: chosenLabel, brief: "", role: "participant", tokenHash: await h.hash(token),
      revision: 0, invitationVersion: 1, delegation: {nonce, issuerHash: tokenHash},
      status: "pending", response: null, receipts: [], createdAt, starredModelIds: [], queueRequest: null,
    };
    const receipt = {id: h.randomId(), operation: input.operation, fingerprint, createdAt,
      shareLink: {participantId: target.id, invitationVersion: 1, tokenHash: target.tokenHash, issuerHash: tokenHash}};
    const changed = {...primary, revision: primary.revision + 1, receipts: [...primary.receipts, receipt]};
    const next = {...value, participants: [...value.participants.map(p => p.id === primary.id ? changed : p), target]};
    assertFriendSharing(value, primary);
    validateSelectionSettings(next);
    const saved = await save(env, h, entry, next);
    if (saved) return json({ok: true, ...await measuredProjection(env, h, saved, changed), invitation: invitation(saved, target, token), receipt_id: receipt.id});
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

// Read-only browser-admin preview. Raw media remains behind its existing
// job/candidate-bound authorization; no source copy, share token or cache.
async function ownerJobBoardPreview(request, env, h, cookie, url) {
  if (request.method !== "GET") fail("method_not_allowed", 405);
  if (url.search) fail("invalid_preview_request", 400);
  const match = /^\/job-board-preview\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/([A-Za-z0-9][A-Za-z0-9_-]{2,99})\/([1-8]|10)$/.exec(url.pathname.slice(OWNER.length));
  if (!match || match[2].startsWith("APP-CONTACT-")) fail("not_found", 404);
  const [, job, application, slot] = match;
  const source = await h.adminFetch(request, env, "/v1/admin/jobs/broadcast/" + job + "/candidates/" + application + "/media/" + slot, cookie);
  if (!source.ok) {
    await source.body?.cancel();
    fail("photo_source_unavailable", [401,403,404].includes(source.status) ? source.status : 503);
  }
  const mime = (source.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!HEIF_MIME.has(mime)) { await source.body?.cancel(); fail("unsupported_photo", 415); }
  const data = await h.bytes(source.body, MAX_SOURCE_PHOTO_BYTES);
  h.checkImage(data, mime);
  const preview = await h.makePreview(env, data);
  return new Response(preview.data, {headers: {...HEADERS, "content-type": "image/webp", "content-disposition": "inline"}});
}

async function ownerAction(request, env, h) {
  const cookie = await h.requireOwner(request, env);
  const url = new URL(request.url);
  if (url.pathname.startsWith(OWNER + "/job-board-preview/")) return ownerJobBoardPreview(request, env, h, cookie, url);
  if (url.pathname.replace(/\/+$/, "") !== OWNER) fail("not_found", 404);
  if (!["GET", "POST"].includes(request.method)) fail("method_not_allowed", 405);
  const input = request.method === "GET" ? {action: "inspect", record_id: url.searchParams.get("record_id")} : await h.body(request);
  if (!["inspect", "generate", "reissue", "revoke", "rotate_link", "attach_payment", "configure", "fulfill_revision", "prepare_candidates", "edit_models", "append_volume"].includes(input.action)) fail("invalid_action");
  const scope = await ownerScope(request, env, h, cookie, input.record_id);
  const id = await idFor(h, scope.canonical_client_id, scope.request_id);
  let existing = await read(env, h, id, false);
  if (existing && existing.value.recordId !== scope.record_id) fail("request_scope_conflict", 409);
  if (input.action === "inspect") return json({ok: true, item: existing ? ownerProjection(existing.value, scope.active !== false) : null});
  if (request.method !== "POST") fail("method_not_allowed", 405);
  if (input.action === "revoke") {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (!existing) fail("not_found", 404);
      if (existing.value.state === "revoked") return json({ok: true, item: ownerProjection(existing.value, scope.active !== false)});
      // Keep participants and responses for the owner after access is revoked.
      const next = await save(env, h, existing, {...existing.value, state: "revoked"});
      if (next) return json({ok: true, item: ownerProjection(next, scope.active !== false)});
      existing = await read(env, h, id);
    }
    fail("revision_conflict", 409);
  }
  if (scope.active === false) fail("link_closed", 410);
  if (["configure", "fulfill_revision", "prepare_candidates", "edit_models", "append_volume"].includes(input.action)) return ownerSelectionUpdate(request, env, h, cookie, existing, input);
  if (input.action === "attach_payment") {
    if (input.reviewed !== true || !/^[-\w]{1,180}$/.test(input.session_id || "") ||
        !Array.isArray(input.payable_model_ids) || !input.payable_model_ids.length ||
        input.payable_model_ids.length > MAX_MODELS || new Set(input.payable_model_ids).size !== input.payable_model_ids.length) fail("payment_quote_review_required");
    const approvedIds = [...input.payable_model_ids].sort();
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (!existing) fail("not_found", 404);
      await assertAccessible(env, existing.value);
      if (approvedIds.some(id => !existing.value.models.some(m => m.id === id))) fail("invalid_selection");
      if (existing.value.finalization && !sameModels(approvedIds, existing.value.finalization.modelIds)) fail("selection_finalized", 409);
      if (existing.value.paymentLink && (existing.value.paymentLink.sessionId !== input.session_id ||
          !sameModels(existing.value.paymentLink.modelIds, approvedIds))) fail("payment_already_attached", 409);
      await paymentAuthority(env, existing.value, input.session_id);
      if (existing.value.paymentLink) return json({ok: true, item: ownerProjection(existing.value)});
      const next = await save(env, h, existing, {...existing.value,
        paymentLink: {sessionId: input.session_id, modelIds: approvedIds, reviewedAt: now()},
      });
      if (next) return json({ok: true, item: ownerProjection(next)});
      existing = await read(env, h, id);
    }
    fail("revision_conflict", 409);
  }
  if (input.action === "rotate_link") {
    if (!ID.test(input.participant_id || "")) fail("invalid_participant");
    const token = h.randomToken(), tokenHash = await h.hash(token);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (!existing) fail("not_found", 404);
      await assertAccessible(env, existing.value);
      const participant = existing.value.participants.find(p => p.id === input.participant_id);
      if (!participant) fail("participant_not_found", 404);
      const next = await save(env, h, existing, {
        ...existing.value,
        participants: existing.value.participants.map(p => p.id === participant.id
          ? {...p, tokenHash, invitationVersion: invitationVersion(p) + 1, delegation: null} : p),
      });
      if (next) return json({ok: true, item: ownerProjection(next), invitations: [invitation(next, next.participants.find(p => p.id === participant.id), token)]});
      existing = await read(env, h, id);
    }
    fail("revision_conflict", 409);
  }
  const prior = input.action === "reissue" ? existing?.value : null;
  if (input.action === "reissue") {
    if (!prior || prior.revision !== input.expected_revision || !canReissue(prior) ||
        prior.clientId !== scope.canonical_client_id || prior.requestId !== scope.request_id ||
        prior.sourceJobId !== scope.source_job_id) fail("revision_conflict", 409);
  } else if (existing) fail("presentation_already_exists", 409);
  const sharedBrief = brief(prior ? prior.brief : input.brief);
  const specs = participantSpecs(prior ? prior.participants : input.participants);
  if (!Array.isArray(input.candidates) || !input.candidates.length || input.candidates.length > PER_VOLUME) fail("invalid_candidates");
  const total = input.candidates.reduce((n, x) => n + (Array.isArray(x?.slots) ? x.slots.length : 0), 0);
  if (total > MAX_PHOTOS || new Set(input.candidates.map(x => x?.job_id + ":" + x?.application_ref)).size !== input.candidates.length) fail("invalid_candidates");
  assertCandidateJobScope(scope.source_job_id, input.candidates);
  const models = [];
  for (const spec of input.candidates) models.push(await candidate(request, env, h, cookie, spec));
  const createdAt = now(), tokens = [], participants = [];
  const primaryToken = h.randomToken(), primaryHash = await h.hash(primaryToken);
  for (const spec of specs) {
    const participantId = h.randomId(), nonce = spec.role === "participant" ? h.randomId() : null;
    const token = nonce ? await friendToken(primaryToken, id, participantId, nonce) : primaryToken;
    tokens.push(token);
    participants.push({
      id: participantId, ...spec, tokenHash: await h.hash(token), revision: 0, invitationVersion: 1,
      delegation: nonce ? {nonce, issuerHash: primaryHash} : null,
      status: "pending", response: null, receipts: [], createdAt, starredModelIds: [], queueRequest: null,
    });
  }
  const value = {
    schema: "mmd_curated_presentation_v2", id, recordId: scope.record_id, clientId: scope.canonical_client_id,
    requestId: scope.request_id, sourceJobId: scope.source_job_id, audience: "public", state: "active", revision: 1,
    createdAt, updatedAt: createdAt, expiresAt: new Date(Date.now() + 3 * DAY).toISOString(),
    brief: sharedBrief, models, participants,
    paymentLink: null,
    finalization: null,
    selectionVersion: 1, revisionRequests: [], ownerReceipts: [],
    jobSchedule: prior ? prior.jobSchedule : input.job_schedule === undefined ? inferredSchedule(models) : scheduleInput(input.job_schedule),
  };
  if (prior) {
    value.expiresAt = prior.expiresAt;
    value.deadlines = prior.deadlines;
    value.selectionVersion = selectionVersion(prior) + 1;
  } else value.deadlines = input.deadlines === undefined ? null : deadlineInput(input.deadlines, value.expiresAt);
  await assertAccessible(env, value);
  await preparePreviews(request, env, h, cookie, id, models);
  await assertAccessible(env, value);
  let issued = value;
  if (prior) {
    await archiveRevoked(env, h, prior);
    if (!canReissue(prior)) fail("link_closed", 410);
    issued = await save(env, h, existing, value);
    if (!issued) fail("revision_conflict", 409);
  } else if (!await h.store(env).put(key(id), JSON.stringify(value), {
    onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "application/json"},
  })) fail("presentation_already_exists", 409);
  return json({
    ok: true, item: ownerProjection(issued),
    invitations: participants.map((p, i) => invitation(issued, p, tokens[i])),
  }, 201);
}

async function media(env, h, value, photoId) {
  const photo = value.models.flatMap(m => m.photos).find(p => p.id === photoId);
  if (!photo) fail("not_found", 404);
  const obj = await h.store(env).get(photoKey(value.id, photo.id));
  if (!obj || obj.httpMetadata?.contentType !== "image/webp" || obj.size !== photo.preview.bytes ||
      obj.customMetadata?.sha256 !== photo.preview.sha256 || obj.customMetadata?.presentation_id !== value.id) fail("preview_unavailable", 503);
  const data = await h.bytes(obj.body, 2 * 1024 * 1024);
  if (await h.hash(data) !== photo.preview.sha256) fail("preview_unavailable", 503);
  return new Response(data, {headers: {...HEADERS, "content-type": "image/webp", "content-disposition": "inline"}});
}

async function linkedParticipant(value, tokenHash) {
  if (!active(value)) fail("link_closed", 410);
  const matches = await Promise.all(value.participants.map(async p =>
    await constantTimeEqual(p.tokenHash, tokenHash) ? p : null));
  const participant = matches.find(Boolean);
  if (!participant) fail("link_closed", 410);
  return participant;
}

function sameModels(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every(id => b.includes(id));
}

async function paymentAuthority(env, value, sessionId = value.paymentLink?.sessionId) {
  if (!/^[-\w]{1,180}$/.test(sessionId || "") || !env.ADMIN?.fetch) fail("payment_authority_unavailable", 503);
  const response = await env.ADMIN.fetch(new Request("https://curated-selection-admin.internal/__internal/admin/curated-payment-check", {
    method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
    body: JSON.stringify({session_id: sessionId, canonical_client_id: value.clientId}), signal: AbortSignal.timeout(25000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true || data.payment?.session_id !== sessionId || data.payment.currency !== "THB") {
    fail(response.status === 403 ? "payment_scope_mismatch" : response.status === 409 ? "payment_quote_review_required" : "payment_authority_unavailable", response.status === 403 ? 403 : response.status === 409 ? 409 : 503);
  }
  return data.payment;
}

async function participantPayment(env, value, participant) {
  if (participant.role !== "primary") fail("primary_participant_required", 403);
  if (participant.status !== "submitted" || participant.response?.noMatch || !participant.response?.modelIds?.length) {
    return json({ok: true, payment: {status: "awaiting_selection", can_pay: false}});
  }
  if (!value.paymentLink) return json({ok: true, payment: {status: "awaiting_quote", can_pay: false}});
  if (!sameModels(participant.response.modelIds, value.paymentLink.modelIds)) {
    return json({ok: true, payment: {status: "selection_review_required", can_pay: false}});
  }
  return json({ok: true, payment: await paymentAuthority(env, value)});
}

function finalizationSnapshot(value, final) {
  const sourceCandidates = value.models.map(model => ({
    job_id: model.jobId, application_ref: model.applicationRef,
    photos: model.photos.map(photo => ({slot: photo.slot, sha256: photo.sourceHash})),
  }));
  const ref = model => ({job_id: model.jobId, application_ref: model.applicationRef});
  return {
    presentation_id: value.id, finalization_id: final.id, finalized_at: final.finalizedAt,
    ...(final.notifyStatus === true ? {notify_status: true} : {}),
    selected: final.modelIds.map(id => ref(value.models.find(model => model.id === id))),
    released: value.models.filter(model => !final.modelIds.includes(model.id)).map(ref),
    source_candidates: sourceCandidates,
  };
}

function validateFinalization(value) {
  const final = value.finalization, participant = value.participants.find(p => p.id === final?.participantId);
  if (!object(final) || !ID.test(final.id || "") || !participant || participant.role !== "primary" ||
      participant.status !== "submitted" || final.participantRevision !== participant.revision ||
      (final.selectionVersion ?? 1) !== selectionVersion(value) || responseVersion(participant) !== selectionVersion(value) || pendingRevision(value) ||
      !/^[A-Za-z0-9_-]{16,100}$/.test(final.operation || "") ||
      !Number.isFinite(Date.parse(final.finalizedAt)) || !Array.isArray(final.modelIds) ||
      JSON.stringify(final.modelIds) !== JSON.stringify(participant.response.modelIds) ||
      final.noMatch !== participant.response.noMatch || typeof final.noMatch !== "boolean" ||
      final.modelIds.length > value.brief.selection_limit || new Set(final.modelIds).size !== final.modelIds.length ||
      final.modelIds.some(id => !value.models.some(model => model.id === id)) ||
      (final.noMatch ? final.modelIds.length > 0 || !participant.response.note : !final.modelIds.length) ||
      value.models.some(model => !REF.test(model.jobId || "") || !REF.test(model.applicationRef || "") ||
        !Number.isFinite(Date.parse(model.reviewedAt)) || model.photos.some(photo =>
          !Number.isInteger(photo.slot) || photo.slot < 1 || photo.slot > 8 || !DIGEST.test(photo.sourceHash || ""))) ||
      !object(final.delivery) || !["pending", "delivering", "delivered", "error"].includes(final.delivery.status) ||
      !Number.isSafeInteger(final.delivery.attempts) || final.delivery.attempts < 0 ||
      (final.delivery.status === "delivering" && (!ID.test(final.delivery.leaseId || "") || !Number.isFinite(Date.parse(final.delivery.leaseUntil)))) ||
      (final.delivery.nextAttemptAt != null && !Number.isFinite(Date.parse(final.delivery.nextAttemptAt)))) fail("record_unavailable", 503);
  if (JSON.stringify(final.snapshot) !== JSON.stringify(finalizationSnapshot(value, final))) fail("record_unavailable", 503);
}

function finalizationInput(input) {
  if (!object(input) || Object.keys(input).some(key => !["revision", "operation_id", "confirmed", "selection_version"].includes(key))) fail("invalid_finalization");
  if (input.confirmed !== true) fail("final_confirmation_required");
  return operationInput(input);
}

function deliveryDue(final) {
  const delivery = final?.delivery;
  return delivery && delivery.status !== "delivered" &&
    !(delivery.status === "delivering" && Date.parse(delivery.leaseUntil) > Date.now()) &&
    (!delivery.nextAttemptAt || Date.parse(delivery.nextAttemptAt) <= Date.now());
}

// The outbox lives in the same conditional write as Final. Delivery can retry
// after a lost response or worker shutdown without inventing a second Final.
async function deliverFinalization(env, h, id, finalId, force = false) {
  let claimed;
  const leaseId = h.randomId();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const entry = await read(env, h, id), final = entry.value.finalization;
    if (!final || final.id !== finalId) fail("finalization_not_found", 404);
    if (final.delivery.status === "delivered" ||
        (final.delivery.status === "delivering" && Date.parse(final.delivery.leaseUntil) > Date.now()) ||
        (!force && !deliveryDue(final))) return entry.value;
    const next = await save(env, h, entry, {...entry.value, finalization: {...final, delivery: {
      ...final.delivery, status: "delivering", attempts: final.delivery.attempts + 1,
      leaseId, leaseUntil: new Date(Date.now() + 60000).toISOString(),
      lastAttemptAt: now(), nextAttemptAt: null, lastError: null,
    }}});
    if (next) { claimed = next; break; }
  }
  if (!claimed) fail("revision_conflict", 409);
  let outcome;
  try {
    if (!env.PUBLIC_JOB_BOARD_SOURCE?.fetch) fail("source_authority_unavailable", 503);
    const response = await env.PUBLIC_JOB_BOARD_SOURCE.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-finalize", {
      method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
      body: JSON.stringify(claimed.finalization.snapshot), signal: AbortSignal.timeout(20000),
    }));
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true || typeof data.delivery_complete !== "boolean") {
      fail(typeof data?.error === "string" && /^[a-z0-9_]{1,100}$/.test(data.error) ? data.error : "finalization_delivery_unavailable", 503);
    }
    outcome = {
      status: data.delivery_complete ? "delivered" : "pending", lastError: null,
      nextAttemptAt: data.delivery_complete ? null : new Date(Date.now() + 60000).toISOString(),
      deliveredAt: data.delivery_complete ? now() : null,
      pendingCount: number(data.pending_count, 0, MAX_MODELS), manualFollowupCount: number(data.manual_followup_count, 0, MAX_MODELS),
    };
  } catch (error) {
    outcome = {status: "error", lastError: /^[a-z0-9_]{1,100}$/.test(error.code || "") ? error.code : "finalization_delivery_unavailable",
      nextAttemptAt: new Date(Date.now() + Math.min(3600000, 60000 * 2 ** Math.min(claimed.finalization.delivery.attempts - 1, 6))).toISOString()};
  }
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const entry = await read(env, h, id), final = entry.value.finalization;
    if (final?.id !== finalId || final.delivery.leaseId !== leaseId) return entry.value;
    const next = await save(env, h, entry, {...entry.value, finalization: {...final,
      delivery: {...final.delivery, ...outcome, leaseId: null, leaseUntil: null},
    }});
    if (next) return next;
  }
  return claimed; // A lost acknowledgement is recovered after the lease expires.
}

async function finalizedResponse(env, h, value, participantId, duplicate) {
  let latest = value;
  // Final has already committed. A delivery or acknowledgement failure must
  // never turn the confirmed selection into an apparent failed submission.
  try { latest = await deliverFinalization(env, h, value.id, value.finalization.id, true); } catch {}
  return json({ok: true, participant: participantProjection(latest.participants.find(p => p.id === participantId), latest),
    finalization: finalizationProjection(latest), ...(duplicate ? {duplicate: true} : {})});
}

async function finalizeParticipant(request, env, h, firstEntry, tokenHash) {
  const input = finalizationInput(await h.body(request));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, participant = await linkedParticipant(value, tokenHash);
    if (participant.role !== "primary") fail("primary_participant_required", 403);
    await assertAccessible(env, value);
    if (value.finalization) {
      const final = value.finalization;
      if (final.operation !== input.operation) fail("selection_finalized", 409);
      if (final.participantRevision !== input.revision || (final.selectionVersion ?? 1) !== input.version) fail("idempotency_conflict", 409);
      return finalizedResponse(env, h, value, participant.id, true);
    }
    assertDeadline(value, participant);
    assertVersion(value, input.version);
    if (input.revision !== participant.revision) fail("revision_conflict", 409);
    if (pendingRevision(value)) fail("revision_pending", 409);
    if (participant.status !== "submitted") fail("submitted_selection_required", 409);
    if (needsReview(value, participant)) fail("selection_review_required", 409);
    const final = {
      id: h.randomId(), participantId: participant.id, participantRevision: participant.revision,
      operation: input.operation, finalizedAt: now(), modelIds: [...participant.response.modelIds], noMatch: participant.response.noMatch,
      selectionVersion: selectionVersion(value), notifyStatus: Boolean(value.sourceJobId),
      delivery: {status: "pending", attempts: 0, nextAttemptAt: now(), lastError: null},
    };
    final.snapshot = finalizationSnapshot(value, final);
    const next = {...value, finalization: final};
    validateFinalization(next);
    assertDeadline(value, participant);
    const saved = await save(env, h, entry, next);
    if (saved) return finalizedResponse(env, h, saved, participant.id, false);
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

async function drainFinalizations(env, h) {
  const bucket = h.store(env);
  const position = await bucket.get(DELIVERY_CURSOR).then(row => row?.json()).catch(() => null);
  const cursor = typeof position?.cursor === "string" ? position.cursor : "";
  const page = await bucket.list({prefix: PREFIX + "records/", limit: 100, ...(cursor ? {cursor} : {})});
  const due = [], queueDue = [];
  for (const row of page.objects || []) {
    const id = row.key.slice((PREFIX + "records/").length).replace(/\.json$/, "");
    if (!ID.test(id)) continue;
    const entry = await read(env, h, id).catch(() => null);
    if (deliveryDue(entry?.value.finalization)) due.push({id, finalId: entry.value.finalization.id});
    const queue = entry && queueNoticeProof(entry.value);
    if (queue && !await bucket.get(PREFIX + "queue-notice-receipts/" + queue.event_id + ".json")) queueDue.push(entry.value);
  }
  const batch = due.slice(0, 5);
  const results = await Promise.allSettled(batch.map(item => deliverFinalization(env, h, item.id, item.finalId)));
  // When more work remains on this page, revisit it next minute. Otherwise
  // advance and eventually wrap, including Finals committed after a scan.
  await Promise.allSettled(queueDue.slice(0, 3).map(value => deliverQueueNotice(env, h, value)));
  const nextCursor = due.length > batch.length || queueDue.length > 3 ? cursor : page.truncated && typeof page.cursor === "string" ? page.cursor : "";
  await bucket.put(DELIVERY_CURSOR, JSON.stringify({cursor: nextCursor}), {httpMetadata: {contentType: "application/json"}});
  return {attempted: batch.length, completed: results.filter(result => result.status === "fulfilled" && result.value.finalization.delivery.status === "delivered").length};
}

function queueNoticeProof(value) {
  const queue = value.participants.find(p => p.role === "primary")?.queueRequest;
  if (!value.sourceJobId || value.state !== "active" || value.finalization || pendingRevision(value) ||
      !ID.test(queue?.noticeEvent || "") || queue.selectionVersion !== selectionVersion(value) ||
      Date.parse(queue.expiresAt) <= Date.now() || Date.parse(value.expiresAt) <= Date.now()) return null;
  return {presentation_id: value.id, event_id: queue.noticeEvent, expires_at: queue.expiresAt,
    source_candidates: queue.modelIds.map(id => {
      const model = value.models.find(m => m.id === id);
      return {job_id: model.jobId, application_ref: model.applicationRef,
        photos: model.photos.map(photo => ({slot: photo.slot, sha256: photo.sourceHash}))};
    })};
}

async function deliverQueueNotice(env, h, value) {
  const proof = queueNoticeProof(value);
  if (!proof || !env.PUBLIC_JOB_BOARD_SOURCE?.fetch) return false;
  try {
    const response = await env.PUBLIC_JOB_BOARD_SOURCE.fetch(new Request("https://public-job-board.internal/__internal/job-board/curated-queue-notice", {
      method: "POST", headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
      body: JSON.stringify(proof), signal: AbortSignal.timeout(20000),
    }));
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.delivery_complete !== true) return false;
    // A receipt only records notifications. It never confirms a model or changes the calendar.
    await h.store(env).put(PREFIX + "queue-notice-receipts/" + proof.event_id + ".json", JSON.stringify({done: true}),
      {httpMetadata: {contentType: "application/json"}});
    return true;
  } catch { return false; }
}

async function internalFinalization(request, env, h, url, path) {
  const caller = [FINAL_INTERNAL + "proof", FINAL_INTERNAL + "queue-proof"].includes(path) ? "public-access-worker" : "partner-shortlist-worker";
  if (url.hostname !== "curated-selection.internal" || request.method !== "POST" || request.headers.has("origin") ||
      request.headers.get("x-mmd-service-caller") !== caller) fail("service_auth_required", 403);
  if (path === FINAL_INTERNAL + "drain") return json({ok: true, ...await drainFinalizations(env, h)});
  if (path === FINAL_INTERNAL + "queue-proof") {
    const input = await h.body(request);
    if (!ID.test(input.presentation_id || "") || !ID.test(input.event_id || "") ||
        Object.keys(input).some(k => !["presentation_id", "event_id"].includes(k))) fail("invalid_queue_notice");
    const {value} = await read(env, h, input.presentation_id);
    const proof = queueNoticeProof(value);
    if (!proof || proof.event_id !== input.event_id) fail("queue_notice_expired", 410);
    await assertAccessible(env, value);
    return json({ok: true, queue: proof});
  }
  if (path !== FINAL_INTERNAL + "proof") fail("not_found", 404);
  const input = await h.body(request);
  if (!ID.test(input.presentation_id || "") || !ID.test(input.finalization_id || "") ||
      Object.keys(input).some(key => !["presentation_id", "finalization_id"].includes(key))) fail("invalid_finalization");
  const {value} = await read(env, h, input.presentation_id);
  if (value.finalization?.id !== input.finalization_id) fail("finalization_not_found", 404);
  // This is proof of an immutable past event, not access to an expired link.
  return json({ok: true, finalization: value.finalization.snapshot});
}

function responseInput(input, value) {
  if (["participant_id", "participantId", "client_id", "request_id"].some(name => Object.prototype.hasOwnProperty.call(input, name))) fail("participant_scope_from_link");
  const ids = input.model_ids;
  if (!Array.isArray(ids) || ids.length > value.brief.selection_limit ||
      ids.some(id => typeof id !== "string" || !ID.test(id) || !value.models.some(m => m.id === id)) ||
      new Set(ids).size !== ids.length) fail("invalid_selection");
  if (!["draft", "submitted"].includes(input.status)) fail("invalid_response_status");
  if (input.no_match !== undefined && typeof input.no_match !== "boolean") fail("invalid_no_match");
  const noMatch = input.no_match === true, note = text(input.note, 1000, "invalid_note");
  if (noMatch && ids.length) fail("invalid_no_match");
  if (input.status === "submitted" && !ids.length && !(noMatch && note)) fail("selection_or_reason_required");
  return {ids: [...ids], note, noMatch, status: input.status, ...operationInput(input),
    ...(Object.prototype.hasOwnProperty.call(input, "profile") ? {profile: profileInput(input.profile)} : {})};
}

async function assertPaymentEditable(env, value, participant) {
  if (participant.role === "primary" && value.paymentLink && participant.status === "submitted" &&
      sameModels(participant.response.modelIds, value.paymentLink.modelIds)) {
    const payment = await paymentAuthority(env, value);
    if (payment.verified_paid_thb > 0 || payment.proof_received === true || payment.status === "paid" ||
        payment.remaining_thb < payment.total_thb) fail("selection_payment_locked", 409);
  }
}

async function updateParticipantSelection(request, env, h, firstEntry, tokenHash, action) {
  const raw = await h.body(request), input = operationInput(raw);
  const allowed = ["operation_id", "revision", "selection_version", action === "revision-request" ? "note" : "model_ids"];
  if (Object.keys(raw).some(key => !allowed.includes(key))) fail("invalid_selection_update");
  let ids = [], note = "";
  if (action === "revision-request") note = text(raw.note, 2000, "revision_reason_required", true);
  else {
    const limit = action === "stars" ? MAX_MODELS : firstEntry.value.brief.selection_limit;
    if (!Array.isArray(raw.model_ids) || raw.model_ids.length > limit || new Set(raw.model_ids).size !== raw.model_ids.length ||
        raw.model_ids.some(id => !ID.test(id || "") || !firstEntry.value.models.some(model => model.id === id))) fail("invalid_selection");
    ids = action === "stars" ? [...raw.model_ids].sort() : [...raw.model_ids];
  }
  const fingerprint = await h.hash(JSON.stringify({action, version: input.version, ids, note}));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, participant = await linkedParticipant(value, tokenHash);
    if (action !== "stars" && participant.role !== "primary") fail("primary_participant_required", 403);
    await assertAccessible(env, value);
    const prior = participant.receipts.find(item => item.operation === input.operation);
    if (prior) {
      if (prior.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      return json({ok: true, ...await measuredProjection(env, h, value, participant), receipt_id: prior.id, duplicate: true});
    }
    if (value.finalization) fail("selection_finalized", 409);
    assertDeadline(value, participant);
    assertVersion(value, input.version);
    if (participant.revision !== input.revision) fail("revision_conflict", 409);
    if (participant.receipts.length >= MAX_RECEIPTS) fail("submission_limit", 429);
    let revisionRequests = value.revisionRequests || [], queueRequest = participant.queueRequest || null;
    if (action === "revision-request") {
      if (pendingRevision(value)) fail("revision_pending", 409);
      if (revisionRequests.length >= MAX_REVISION_ROUNDS) fail("revision_limit_reached", 409);
      await assertPaymentEditable(env, value, participant);
      revisionRequests = [...revisionRequests, {id: h.randomId(), round: revisionRequests.length + 1,
        note, requestedAt: now(), selectionVersion: selectionVersion(value), fulfilledAt: null}];
      queueRequest = null;
    }
    if (action === "tbc") {
      if (pendingRevision(value)) fail("revision_pending", 409);
      await assertPaymentEditable(env, value, participant);
      queueRequest = ids.length ? (queueRequest?.noticeEvent && queueRequest.selectionVersion === selectionVersion(value) && Date.parse(queueRequest.expiresAt) > Date.now() && JSON.stringify(queueRequest.modelIds) === JSON.stringify(ids) ? queueRequest : {state: "TBC", modelIds: ids, requestedAt: now(), expiresAt: deadlines(value).customerReturnAt,
        selectionVersion: selectionVersion(value), confirmed: false, calendarChanged: false,
        ...(value.sourceJobId ? {noticeEvent: h.randomId()} : {})}) : null;
    }
    const receipt = {id: h.randomId(), operation: input.operation, fingerprint, createdAt: now()};
    const changed = {...participant, revision: participant.revision + 1,
      starredModelIds: action === "stars" ? ids : participant.starredModelIds || [], queueRequest,
      receipts: [...participant.receipts, receipt]};
    assertDeadline(value, participant);
    const next = await save(env, h, entry, {...value, revisionRequests,
      participants: value.participants.map(p => p.id === participant.id ? changed : p)});
    if (next) {
      if (action === "tbc" && queueRequest?.noticeEvent) await deliverQueueNotice(env, h, next);
      return json({ok: true, ...await measuredProjection(env, h, next, changed), receipt_id: receipt.id});
    }
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

async function saveParticipant(request, env, h, firstEntry, tokenHash) {
  const input = responseInput(await h.body(request), firstEntry.value);
  const fingerprint = await h.hash(JSON.stringify({ids: input.ids, note: input.note, noMatch: input.noMatch, status: input.status,
    ...(input.version > 1 ? {selectionVersion: input.version} : {}), ...(input.profile ? {profile: input.profile} : {})}));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, participant = await linkedParticipant(value, tokenHash);
    // Recheck authority on retries too: source consent, request ownership,
    // closure or link rotation can change while another participant saves.
    await assertAccessible(env, value);
    const old = participant.receipts.find(r => r.operation === input.operation);
    if (old) {
      if (old.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      return json({ok: true, ...await measuredProjection(env, h, value, participant), receipt_id: old.id, duplicate: true});
    }
    if (value.finalization) fail("selection_finalized", 409);
    assertDeadline(value, participant);
    assertVersion(value, input.version);
    if (input.revision !== participant.revision) fail("revision_conflict", 409);
    await assertPaymentEditable(env, value, participant);
    if (participant.receipts.length >= MAX_RECEIPTS) fail("submission_limit", 429);
    const updatedAt = now(), receipt = {id: h.randomId(), operation: input.operation, fingerprint, createdAt: updatedAt};
    const changed = {
      ...participant, revision: participant.revision + 1, status: input.status,
      response: {
        modelIds: input.ids, note: input.note, noMatch: input.noMatch,
        submittedAt: input.status === "submitted" ? updatedAt : null, updatedAt, selectionVersion: selectionVersion(value),
      },
      receipts: [...participant.receipts, receipt],
      ...(input.profile ? {profile: {nickname: "", contact: "", contactPermission: false, ...participant.profile,
        ...input.profile, purpose: "this_request", source: "self_reported", updatedAt}} : {}),
    };
    assertDeadline(value, participant);
    const next = await save(env, h, entry, {
      ...value, participants: value.participants.map(p => p.id === participant.id ? changed : p),
    });
    if (next) return json({ok: true, ...await measuredProjection(env, h, next, changed), receipt_id: receipt.id});
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

async function participantAction(request, env, h, parts) {
  const [id, action, photoId] = parts;
  const validRoute = action === "view" && parts.length === 2 && request.method === "GET" ||
    action === "share-links" && parts.length === 2 && request.method === "GET" ||
    action === "payment" && parts.length === 2 && request.method === "GET" ||
    action === "media" && parts.length === 3 && request.method === "GET" ||
    ["save", "finalize", "stars", "tbc", "revision-request", "share-link", "add-friend"].includes(action) && parts.length === 2 && request.method === "POST";
  if (!validRoute) fail("not_found", 404);
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !TOKEN.test(auth.slice(7))) fail("invalid_link", 401);
  const tokenHash = await h.hash(auth.slice(7)), entry = await read(env, h, id), value = entry.value;
  const participant = await linkedParticipant(value, tokenHash);
  if (action === "share-links") return shareLinks(env, h, value, participant, auth.slice(7));
  if (action === "share-link") return shareLink(request, env, h, entry, tokenHash, auth.slice(7));
  if (action === "add-friend") return addFriend(request, env, h, entry, tokenHash, auth.slice(7));
  if (action === "save") return saveParticipant(request, env, h, entry, tokenHash);
  if (action === "finalize") return finalizeParticipant(request, env, h, entry, tokenHash);
  if (["stars", "tbc", "revision-request"].includes(action)) return updateParticipantSelection(request, env, h, entry, tokenHash, action);
  await assertAccessible(env, value);
  if (action === "view") return json({ok: true, ...await measuredProjection(env, h, value, participant)});
  if (action === "payment") return participantPayment(env, value, participant);
  return media(env, h, value, photoId);
}
