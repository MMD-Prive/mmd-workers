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
const PUBLIC_PAGE = "/partner/models";
const MAX_MODELS = 12;
const MAX_PHOTOS = 20;
const MAX_RECEIPTS = 100;
const MAX_ATTEMPTS = 8;
const DAY = 86400000;
const REVIEWABLE = new Set(["candidate_pending_owner", "owner_approved", "bound_after_owner_review", "new_candidate"]);
const MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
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

function participantSpecs(input) {
  if (!Array.isArray(input) || input.length < 3 || input.length > 5) fail("invalid_participant_count");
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
  return path === OWNER || path.startsWith(OWNER + "/") || path.startsWith(PARTICIPANT + "/");
}

export async function handleCurated(request, env, h) {
  try {
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, "");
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
      !["active", "revoked"].includes(value.state) ||
      !Number.isFinite(Date.parse(value.expiresAt)) ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 ||
      !object(value.brief) || !Array.isArray(value.models) || !value.models.length ||
      value.models.length > MAX_MODELS || !Array.isArray(value.participants) ||
      value.participants.length < 3 || value.participants.length > 5 ||
      value.participants.filter(p => p.role === "primary").length !== 1) fail("record_unavailable", 503);
  try {
    brief(value.brief);
    participantSpecs(value.participants);
  } catch { fail("record_unavailable", 503); }
  if (new Set(value.models.map(m => m?.id)).size !== value.models.length ||
      new Set(value.participants.map(p => p?.id)).size !== value.participants.length ||
      new Set(value.participants.map(p => p?.tokenHash)).size !== value.participants.length ||
      value.models.some(m => !object(m) || !ID.test(m.id || "") || m.guestShare !== true ||
        !m.guestConsentReference || !Array.isArray(m.photos) || !m.photos.length) ||
      value.participants.some(p => !ID.test(p.id || "") || !DIGEST.test(p.tokenHash || "") ||
        !Number.isSafeInteger(p.revision) || p.revision < 0 ||
        !["pending", "draft", "submitted"].includes(p.status) ||
        !Array.isArray(p.receipts) || p.receipts.length > MAX_RECEIPTS ||
        (p.status === "pending" ? p.response !== null : !object(p.response)))) fail("record_unavailable", 503);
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
      candidates: value.models.map(m => ({
        job_id: m.jobId, application_ref: m.applicationRef,
        photos: m.photos.map(p => ({slot: p.slot, sha256: p.sourceHash})),
      })),
    }),
    signal: AbortSignal.timeout(15000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    fail(response.status === 409 ? "source_review_required" : "source_authority_unavailable", response.status === 409 ? 409 : 503);
  }
}

async function assertRequestActive(env, value) {
  if (!env.ADMIN?.fetch) fail("request_authority_unavailable", 503);
  const response = await env.ADMIN.fetch(new Request("https://curated-selection-admin.internal/__internal/admin/curated-request-check", {
    method: "POST",
    headers: {"content-type": "application/json", "x-mmd-service-caller": "partner-shortlist-worker"},
    body: JSON.stringify({record_id: value.recordId, request_id: value.requestId, canonical_client_id: value.clientId}),
    signal: AbortSignal.timeout(10000),
  }));
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) {
    const closed = response.status === 409 || response.status === 404;
    fail(closed ? "link_closed" : "request_authority_unavailable", closed ? 410 : 503);
  }
}

async function assertAccessible(env, value) {
  if (!active(value)) fail("link_closed", 410);
  await Promise.all([assertRequestActive(env, value), assertSources(env, value)]);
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
  if (!REC.test(scope.canonical_client_id || "") || !REQ.test(scope.request_id || "")) fail("invalid_request_scope", 409);
  return scope;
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
  if (!row || job.public?.world !== "public" || job.public?.listing_kind !== "recruitment" ||
      !["published", "closed"].includes(job.status) || row.job_id !== job.id ||
      row.application_kind === "direct_contact" || row.submission_status !== "submitted" ||
      !REVIEWABLE.has(row.workflow_status) || row.applicant?.share_profile_consent !== true) fail("candidate_not_eligible", 409);
  const selected = spec.slots.map(slot => {
    const upload = row.uploads?.find(x => x.slot === slot);
    if (!upload || !MIME.has(upload.content_type) || !DIGEST.test(upload.sha256 || "")) fail("photo_not_approved", 409);
    return {slot, sourceHash: upload.sha256, sourceType: upload.content_type};
  });
  return {
    id: h.randomId(), jobId: job.id, applicationRef: row.application_ref, name: label,
    age: number(row.applicant.age, 18, 100), height: number(row.applicant.height_cm, 120, 230),
    weight: number(row.applicant.weight_kg, 35, 250), reviewedAt: now(),
    guestShare: true, guestConsentReference: guestConsent, photos: selected,
  };
}

function responseProjection(response) {
  return response ? {
    modelIds: [...response.modelIds], note: response.note, noMatch: response.noMatch,
    submittedAt: response.submittedAt, updatedAt: response.updatedAt,
  } : null;
}

function participantProjection(participant) {
  return {
    id: participant.id, label: participant.label, brief: participant.brief, role: participant.role,
    revision: participant.revision, status: participant.status,
    response: responseProjection(participant.response),
  };
}

function projection(value, participant) {
  return {
    id: value.id, expiresAt: value.expiresAt, brief: {...value.brief},
    models: value.models.map(m => ({
      id: m.id, name: m.name, age: m.age, height: m.height, weight: m.weight,
      photos: m.photos.map(p => ({id: p.id})),
    })),
    participant: participantProjection(participant),
  };
}

function ownerProjection(value, requestActive = true) {
  const submitted = value.participants.filter(p => p.status === "submitted");
  const ranking = value.models.map(m => ({
    model_id: m.id, name: m.name,
    votes: submitted.filter(p => p.response.modelIds.includes(m.id)).length,
    first_choices: submitted.filter(p => p.response.modelIds[0] === m.id).length,
  })).sort((a, b) => b.votes - a.votes || b.first_choices - a.first_choices || a.name.localeCompare(b.name, "th"));
  return {
    request_id: value.requestId, presentation_id: value.id, state: value.state,
    expires_at: value.expiresAt, request_active: requestActive, revision: value.revision, brief: {...value.brief},
    models: value.models.map(m => ({
      id: m.id, name: m.name, job_id: m.jobId, application_ref: m.applicationRef,
      slots: m.photos.map(p => p.slot), guest_share: m.guestShare,
    })),
    participants: value.participants.map(participantProjection),
    payment: value.paymentLink ? {session_id: value.paymentLink.sessionId, model_ids: [...value.paymentLink.modelIds], reviewed_at: value.paymentLink.reviewedAt} : null,
    summary: {
      total: value.participants.length, submitted: submitted.length,
      pending: value.participants.length - submitted.length, ranking,
    },
  };
}

function invitation(value, participant, token) {
  return {
    participant_id: participant.id, label: participant.label, expires_at: value.expiresAt,
    url: "https://mmdbkk.com" + PUBLIC_PAGE + "?curated=selection#p=" + value.id + "&u=" + participant.id + "&t=" + token,
  };
}

async function ownerAction(request, env, h) {
  const cookie = await h.requireOwner(request, env);
  const url = new URL(request.url);
  if (url.pathname.replace(/\/+$/, "") !== OWNER) fail("not_found", 404);
  if (!["GET", "POST"].includes(request.method)) fail("method_not_allowed", 405);
  const input = request.method === "GET" ? {action: "inspect", record_id: url.searchParams.get("record_id")} : await h.body(request);
  if (!["inspect", "generate", "revoke", "rotate_link", "attach_payment"].includes(input.action)) fail("invalid_action");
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
  if (input.action === "attach_payment") {
    if (input.reviewed !== true || !/^[-\w]{1,180}$/.test(input.session_id || "") ||
        !Array.isArray(input.payable_model_ids) || !input.payable_model_ids.length ||
        input.payable_model_ids.length > MAX_MODELS || new Set(input.payable_model_ids).size !== input.payable_model_ids.length) fail("payment_quote_review_required");
    const approvedIds = [...input.payable_model_ids].sort();
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (!existing) fail("not_found", 404);
      await assertAccessible(env, existing.value);
      if (approvedIds.some(id => !existing.value.models.some(m => m.id === id))) fail("invalid_selection");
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
        participants: existing.value.participants.map(p => p.id === participant.id ? {...p, tokenHash} : p),
      });
      if (next) return json({ok: true, item: ownerProjection(next), invitations: [invitation(next, participant, token)]});
      existing = await read(env, h, id);
    }
    fail("revision_conflict", 409);
  }
  if (existing) fail("presentation_already_exists", 409);
  const sharedBrief = brief(input.brief), specs = participantSpecs(input.participants);
  if (!Array.isArray(input.candidates) || !input.candidates.length || input.candidates.length > MAX_MODELS) fail("invalid_candidates");
  const total = input.candidates.reduce((n, x) => n + (Array.isArray(x?.slots) ? x.slots.length : 0), 0);
  if (total > MAX_PHOTOS || new Set(input.candidates.map(x => x?.job_id + ":" + x?.application_ref)).size !== input.candidates.length) fail("invalid_candidates");
  const models = [];
  for (const spec of input.candidates) models.push(await candidate(request, env, h, cookie, spec));
  const createdAt = now(), tokens = [], participants = [];
  for (const spec of specs) {
    const token = h.randomToken();
    tokens.push(token);
    participants.push({
      id: h.randomId(), ...spec, tokenHash: await h.hash(token), revision: 0,
      status: "pending", response: null, receipts: [], createdAt,
    });
  }
  const value = {
    schema: "mmd_curated_presentation_v2", id, recordId: scope.record_id, clientId: scope.canonical_client_id,
    requestId: scope.request_id, audience: "public", state: "active", revision: 1,
    createdAt, updatedAt: createdAt, expiresAt: new Date(Date.now() + 3 * DAY).toISOString(),
    brief: sharedBrief, models, participants,
    paymentLink: null,
  };
  await assertAccessible(env, value);
  for (const model of models) {
    for (const photo of model.photos) {
      const path = "/v1/admin/jobs/broadcast/" + encodeURIComponent(model.jobId) + "/candidates/" + encodeURIComponent(model.applicationRef) + "/media/" + photo.slot;
      const response = await h.adminFetch(request, env, path, cookie);
      if (!response.ok || (response.headers.get("content-type") || "").split(";")[0] !== photo.sourceType) fail("photo_source_unavailable", 503);
      const data = await h.bytes(response.body, 10 * 1024 * 1024);
      if (await h.hash(data) !== photo.sourceHash) fail("photo_source_changed", 409);
      h.checkImage(data, photo.sourceType);
      const preview = await h.makePreview(env, data);
      photo.id = h.randomId();
      photo.preview = preview.metadata;
      if (!await h.store(env).put(photoKey(id, photo.id), preview.data, {
        onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "image/webp"},
        customMetadata: {sha256: photo.preview.sha256, presentation_id: id},
      })) fail("preview_store_conflict", 409);
    }
  }
  await assertAccessible(env, value);
  if (!await h.store(env).put(key(id), JSON.stringify(value), {
    onlyIf: {etagDoesNotMatch: "*"}, httpMetadata: {contentType: "application/json"},
  })) fail("presentation_already_exists", 409);
  return json({
    ok: true, item: ownerProjection(value),
    invitations: participants.map((p, i) => invitation(value, p, tokens[i])),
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
  const operation = text(input.operation_id, 100, "invalid_operation_id", true);
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(operation)) fail("invalid_operation_id");
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) fail("invalid_revision");
  return {ids: [...ids], note, noMatch, status: input.status, operation, revision: input.revision};
}

async function saveParticipant(request, env, h, firstEntry, tokenHash) {
  const input = responseInput(await h.body(request), firstEntry.value);
  const fingerprint = await h.hash(JSON.stringify({ids: input.ids, note: input.note, noMatch: input.noMatch, status: input.status}));
  let entry = firstEntry;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const value = entry.value, participant = await linkedParticipant(value, tokenHash);
    // Recheck authority on retries too: source consent, request ownership,
    // closure or link rotation can change while another participant saves.
    await assertAccessible(env, value);
    const old = participant.receipts.find(r => r.operation === input.operation);
    if (old) {
      if (old.fingerprint !== fingerprint) fail("idempotency_conflict", 409);
      return json({ok: true, participant: participantProjection(participant), receipt_id: old.id, duplicate: true});
    }
    if (input.revision !== participant.revision) fail("revision_conflict", 409);
    if (participant.role === "primary" && value.paymentLink && participant.status === "submitted" &&
        sameModels(participant.response.modelIds, value.paymentLink.modelIds)) {
      const payment = await paymentAuthority(env, value);
      if (payment.verified_paid_thb > 0 || payment.proof_received === true || payment.status === "paid" ||
          payment.remaining_thb < payment.total_thb) fail("selection_payment_locked", 409);
    }
    if (participant.receipts.length >= MAX_RECEIPTS) fail("submission_limit", 429);
    const updatedAt = now(), receipt = {id: h.randomId(), operation: input.operation, fingerprint, createdAt: updatedAt};
    const changed = {
      ...participant, revision: participant.revision + 1, status: input.status,
      response: {
        modelIds: input.ids, note: input.note, noMatch: input.noMatch,
        submittedAt: input.status === "submitted" ? updatedAt : null, updatedAt,
      },
      receipts: [...participant.receipts, receipt],
    };
    const next = await save(env, h, entry, {
      ...value, participants: value.participants.map(p => p.id === participant.id ? changed : p),
    });
    if (next) return json({ok: true, participant: participantProjection(changed), receipt_id: receipt.id});
    entry = await read(env, h, value.id);
  }
  fail("revision_conflict", 409);
}

async function participantAction(request, env, h, parts) {
  const [id, action, photoId] = parts;
  const validRoute = action === "view" && parts.length === 2 && request.method === "GET" ||
    action === "payment" && parts.length === 2 && request.method === "GET" ||
    action === "media" && parts.length === 3 && request.method === "GET" ||
    action === "save" && parts.length === 2 && request.method === "POST";
  if (!validRoute) fail("not_found", 404);
  const auth = request.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !TOKEN.test(auth.slice(7))) fail("invalid_link", 401);
  const tokenHash = await h.hash(auth.slice(7)), entry = await read(env, h, id), value = entry.value;
  const participant = await linkedParticipant(value, tokenHash);
  if (action === "save") return saveParticipant(request, env, h, entry, tokenHash);
  await assertAccessible(env, value);
  if (action === "view") return json({ok: true, ...projection(value, participant)});
  if (action === "payment") return participantPayment(env, value, participant);
  return media(env, h, value, photoId);
}
