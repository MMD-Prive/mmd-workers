import { shortlistReview } from "./shortlist-publication.js";
import { curatedSource, reviewedPhoto, jobBoardCategory } from "../../shared/curated-travel-publication.mjs";
import { applicationEligibility, projectApprovedPublicAudience } from "../../sigil-booking-worker/src/public-profiles-catalog.js";
import { issueModelActivation, resolvePublicCanonicalModel } from "./model-first-time-activation.js";

const PAGE_PATH = "/internal/admin/model-applications";
const API_PREFIX = "/v1/admin/model-applications";
const AIRTABLE_API = "https://api.airtable.com/v0";
const DEFAULT_BASE_ID = "appsV1ILPRfIjkaYg";
const APPLICATIONS_TABLE_ID = "tblwUa8ySWln8OfaJ";
const ASSETS_TABLE_ID = "tblEhg3dsFzPERpNQ";
const MODELS_TABLE_DEFAULT = "Models";
const APPLICATION_ID_RE = /^pma_[A-Za-z0-9_-]{8,120}$/;
const ASSET_ID_RE = /^pmua_[A-Za-z0-9_-]{8,120}$/;
const SAFE_ADMIN_ORIGINS = new Set(["https://mmdbkk.com", "https://www.mmdbkk.com"]);
const DELETED_INTAKE_STATUS = "owner_deleted";
const DELETION_METADATA_KEY = "owner_review_deletion";
const REVIEWABLE_ASSET_UPLOAD_STATES = new Set(["attached", "uploaded"]);

export const PUBLIC_MODEL_REVIEW_FIELDS = Object.freeze({
  applicationId: "fldE5jq01JlYtvSP7",
  applicationType: "fld3KMefCywUTNIoQ",
  nickname: "fldUIqNSM6Z9dK8Tj",
  gender: "fldGNS9k0SerUKpc7",
  age: "fldSRAY0jIsd7Plq9",
  height: "fldGbBKCkWXwdAtFV",
  location: "fldz32ZjP0ptkHfRZ",
  occupation: "fldn14ahMblpFMdjQ",
  phone: "fldKt4hogB4x1R51b",
  lineId: "fldYi4U0m5j9IZbPT",
  email: "fldIoxRG37yTYnSqR",
  socialUrl: "fld7hlA4nQUfcz8gX",
  category: "fldmyDPx9LMyg4yxt",
  privacyLevel: "fldj4qNE8ZfYqHsSN",
  payloadJson: "fldJ9ldETtMF2Qbqf",
  summaryJson: "fldSSEwULqezCAPzY",
  status: "fldj2yV7EPyRn2Nu9",
  reviewStatus: "fldInXMklAz53CiCq",
  intakeStatus: "fldHk2h9Rf6g5UlZw",
  handler: "fldEimjniWxflPnLz",
  notes: "fld0C1aLDZO43i7fw",
  submittedAt: "fldRs4JdlxOdtlqp9",
  createdAt: "flddbmI6akcZSAPye",
  photoCount: "fldoEssk98FpMqsxo",
  bodyPhotoCount: "fldCrBc6G3BVrvrds",
  documentCount: "fldHFmaRBsfMKjfMO",
  requestedRoles: "fldYsWJXXuXzt7I2N",
  approvedRoles: "fldz20JiFUK9ubk1c",
  bookingMode: "fldjo1NpDcB0JXk91",
  publicProfileApproved: "fldcnCF3KrdAd4cfa",
  credentialStatus: "fldFM8T50S1zObdVP",
  credentialNotes: "fldbYsysmDlLP5ycc",
  canonicalModel: "fldBPLNmVfbfjsNeN",
  handoffStatus: "fldGin601ANWXG5Ro",
});

export const PUBLIC_MODEL_ASSET_FIELDS = Object.freeze({
  assetId: "fldSKeoWClypsbPNF",
  applicationId: "fldPCr17XtTGH52BZ",
  kind: "fldGmoadvfKK2NHJn",
  role: "fldHQSKvqJ7Vk7QQA",
  fileName: "fldMmJU6py2iMGCBC",
  contentType: "fldE0qlrPfZXzTjnp",
  fileSize: "fldBpa9ZuQV2QXxPS",
  bucket: "fldOy0nJXvYH1zzrL",
  objectKey: "fldGTJmeQkiSD4NEP",
  uploadStatus: "fldDhx8xsUUFB8D8N",
  reviewStatus: "fldJIwNkFsNKuhgp1",
  uploadedAt: "fldTbBcPuxCuL3PBH",
});

const DECISIONS = Object.freeze({
  approve: { status: "Approved", reviewStatus: "accepted", intakeStatus: "approved", assetReviewStatus: "approved" },
  screening: { status: "In Review", reviewStatus: "screening", intakeStatus: "private_review_pending", assetReviewStatus: "pending_review" },
  reject: { status: "Rejected", reviewStatus: "rejected", intakeStatus: "rejected", assetReviewStatus: "rejected" },
});
const PUBLIC_ROLE_KEYS = new Set(["everyday_companion","driver_companion","culinary_companion","social_appearance","bangkok_companion","sport_activity","wellness_companion","business_companion","nightlife_companion","creative_companion","medical_professional"]);
const BOOKING_MODES = new Set(["curated","direct","brief_only"]);
const CREDENTIAL_STATUSES = new Set(["not_required","pending","verified","rejected"]);

export function isPublicModelApplicationReviewRequest(pathname = "") {
  const path = normalizePath(pathname);
  return path === PAGE_PATH || path === API_PREFIX || path.startsWith(`${API_PREFIX}/`);
}

export async function handlePublicModelApplicationReviewRequest(request, env = {}, actor = null) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  const method = request.method.toUpperCase();

  if (path === PAGE_PATH) {
    if (method !== "GET" && method !== "HEAD") return methodNotAllowed(["GET", "HEAD"]);
    if (url.searchParams.get("view") === "curated-travel" && !isPerOwner(actor)) return json({ok:false,error:"owner_required"},403);
    const response = html(renderReviewPage(actor));
    response.headers.set("x-mmd-admin-surface", "public-model-application-review");
    return method === "HEAD" ? new Response(null, { status: 200, headers: response.headers }) : response;
  }

  try {
    return await handlePublicModelApplicationApi(request, env, actor, url, path, method);
  } catch (error) {
    return airtableErrorResponse(error);
  }
}

function airtableErrorResponse(error) {
  const message = clean(error?.message);
  if (message === "public_model_review_airtable_not_configured") {
    return json({ ok: false, error: "public_model_review_airtable_not_configured" }, 503);
  }
  if (message.startsWith("public_model_review_airtable_failed:")) {
    return json({ ok: false, error: "public_model_review_airtable_failed", provider: message.slice(message.indexOf(":") + 1) }, 502);
  }
  console.error("Public model application review error:", message || error);
  return json({ ok: false, error: "public_model_review_failed" }, 500);
}

async function handlePublicModelApplicationApi(request, env, actor, url, path, method) {
  if (path === API_PREFIX && method === "GET") {
    const limit = clampInt(url.searchParams.get("limit"), 1, 50, 30);
    const deleted = url.searchParams.get("view") === "deleted";
    const records = await listPublicModelApplications(env, limit, deleted);
    return json({ ok: true, applications: records.map((record) => normalizeApplication(record, [])) });
  }

  if (path === API_PREFIX + "/shortlist-publication") {
    if (!isPerOwner(actor)) return json({ok:false,error:"owner_required"},403);
    if (!["GET","POST"].includes(method)) return methodNotAllowed(["GET","POST"]);
    if (method==="POST") {
      const denied=enforceSameOrigin(request);
      if (denied) return denied;
    }
    return shortlistReview(request,env,async id=>{
      const table=env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || 'Models';
      return airtableRequest(env,airtableUrl(env,encodeURIComponent(table)+'/'+id).toString(),{method:'GET'});
    });
  }
  if (path === API_PREFIX + "/curated-travel" && method === "GET") {
    if (!isPerOwner(actor)) return json({ok:false,error:"owner_required"},403);
    return travelQueue(env,url.searchParams.get("cursor"));
  }
  const detail = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})$/);
  if (detail && method === "GET") {
    const application = await findApplicationById(env, detail[1]);
    if (!application) return json({ ok: false, error: "application_not_found" }, 404);
    if (clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.applicationType]) !== "public_model") {
      return json({ ok: false, error: "not_public_model_application" }, 409);
    }
    const assets = await listAssetsForApplication(env, detail[1]);
    const projection = normalizeApplication(application, assets);
    if (isPerOwner(actor) && projection.has_prior_work === true) {
      const remark = await readPhaseAPerRemark(env, application);
      if (!remark.ok) return json({ ok: false, error: "per_remark_unavailable" }, 503);
      projection.per_only_remark = remark.remark;
    }
    return json({ ok: true, application: projection });
  }

  const lifecycle = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/(delete|restore|travel-publication)$/);
  if (lifecycle && method === "POST") {
    const originError = enforceSameOrigin(request);
    if (originError) return originError;
    if (!isPerOwner(actor)) return json({ ok: false, error: "owner_required" }, 403);
    return coordinateApplicationMutation(request, env, actor, lifecycle[1]);
  }

  const decision = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/decision$/);
  if (decision && method === "POST") {
    const originError = enforceSameOrigin(request);
    if (originError) return originError;
    return coordinateApplicationMutation(request, env, actor, decision[1]);
  }

  const onboarding = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/onboarding$/);
  if (onboarding && method === "POST") {
    const originError = enforceSameOrigin(request);
    if (originError) return originError;
    if (!isPerOwner(actor)) return json({ ok: false, error: "owner_required" }, 403);
    return coordinateApplicationMutation(request, env, actor, onboarding[1]);
  }

  const rolePolicy = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/role-policy$/);
  if (rolePolicy && method === "POST") {
    const originError = enforceSameOrigin(request);
    if (originError) return originError;
    return coordinateApplicationMutation(request, env, actor, rolePolicy[1]);
  }

  const asset = path.match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/assets\/(pmua_[A-Za-z0-9_-]{8,120})$/);
  if (asset && method === "GET") {
    return serveAsset(env, asset[1], asset[2]);
  }

  return json({ ok: false, error: "not_found" }, 404);
}

async function coordinateApplicationMutation(request, env, actor, applicationId) {
  const namespace = env.MODEL_ACTIVATION_COORDINATOR;
  if (typeof namespace?.idFromName !== "function" || typeof namespace?.get !== "function") {
    return json({ ok: false, error: "application_coordinator_not_ready" }, 503);
  }
  // Every review mutation shares this application-specific Durable Object, including
  // the read/check/write sequence and any downstream Model or asset effects.
  const stub = namespace.get(namespace.idFromName(`public-model-review:${applicationId}`));
  return stub.fetch("https://model-activation.internal/public-model-review", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: request.url, origin: request.headers.get("origin"), body: await request.text(), actor }),
  });
}

// Called only by the internal Durable Object binding, never by an HTTP route.
// The actor is supplied by the authenticated outer handler, not a client header/body.
export async function handlePublicModelReviewDurableMutation(env, input) {
  try {
    const request = new Request(input.url, {
      method: "POST", headers: { origin: input.origin || "", "content-type": "application/json" }, body: input.body,
    });
    const match = normalizePath(new URL(request.url).pathname).match(/^\/v1\/admin\/model-applications\/(pma_[A-Za-z0-9_-]{8,120})\/(delete|restore|decision|onboarding|role-policy|travel-publication)$/);
    if (!match) return json({ ok: false, error: "not_found" }, 404);
    const originError = enforceSameOrigin(request);
    if (originError) return originError;
    const [, applicationId, action] = match, actor = input.actor;
    if (["delete", "restore", "onboarding", "travel-publication"].includes(action) && !isPerOwner(actor)) return json({ ok: false, error: "owner_required" }, 403);
    if (action === "travel-publication") return await saveTravel(request,env,applicationId);
    if (action === "decision") return await applyDecision(request, env, actor, applicationId);
    if (action === "role-policy") return await applyRolePolicy(request, env, actor, applicationId);
    if (action === "onboarding") return await preparePublicModelOnboarding(request, env, actor, applicationId);
    return await changeApplicationDeletion(request, env, actor, applicationId, action);
  } catch (error) { return airtableErrorResponse(error); }
}

function isDeletedApplication(application) {
  return clean(application?.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]) === DELETED_INTAKE_STATUS;
}

async function changeApplicationDeletion(request, env, actor, applicationId, action) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  // Bind confirmation to the exact application, never a list or a client-supplied record ID.
  if (body?.confirm_application_id !== applicationId) return json({ ok: false, error: "application_confirmation_required" }, 400);
  const application = await findApplicationById(env, applicationId);
  if (!application) return json({ ok: false, error: "application_not_found" }, 404);
  const fields = application.fields || {};
  if (clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.applicationType]) !== "public_model") return json({ ok: false, error: "not_public_model_application" }, 409);
  const deleted = action === "delete";
  if (isDeletedApplication(application) === deleted) {
    return json({ ok: true, application_id: applicationId, deleted, unchanged: true });
  }
  // Reuse existing text fields: no schema changes, record deletion, asset writes or Model writes.
  // Preserve summary fields exactly, and fail closed instead of discarding malformed metadata.
  let summary;
  try {
    summary = fields[PUBLIC_MODEL_REVIEW_FIELDS.summaryJson] ? JSON.parse(fields[PUBLIC_MODEL_REVIEW_FIELDS.summaryJson]) : {};
    if (!summary || typeof summary !== "object" || Array.isArray(summary)) throw new Error("invalid_summary");
  } catch { return json({ ok: false, error: "application_summary_invalid" }, 409); }
  const previous = summary[DELETION_METADATA_KEY];
  let intakeStatus;
  if (deleted) {
    intakeStatus = DELETED_INTAKE_STATUS;
    summary[DELETION_METADATA_KEY] = {
      version: 1,
      previous_intake_status: clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]),
      deleted_at: new Date().toISOString(),
      deleted_by: actor.id,
    };
  } else {
    if (previous?.version !== 1 || typeof previous.previous_intake_status !== "string" || previous.previous_intake_status === DELETED_INTAKE_STATUS) {
      return json({ ok: false, error: "application_restore_state_missing" }, 409);
    }
    intakeStatus = previous.previous_intake_status;
    summary[DELETION_METADATA_KEY] = { ...previous, restored_at: new Date().toISOString(), restored_by: actor.id };
  }
  const updated = await patchApplication(env, application.id, {
    [PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]: intakeStatus,
    [PUBLIC_MODEL_REVIEW_FIELDS.summaryJson]: JSON.stringify(summary),
  });
  if (updated?.id !== application.id || clean(updated.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]) !== intakeStatus) {
    return json({ ok: false, error: "application_change_unverified" }, 502);
  }
  return json({ ok: true, application_id: applicationId, deleted, recoverable: true });
}

async function applyDecision(request, env, actor, applicationId) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  const decision = clean(body?.decision).toLowerCase();
  const policy = DECISIONS[decision];
  if (!policy) return json({ ok: false, error: "invalid_decision" }, 400);
  const note = clean(body?.note).slice(0, 1500);

  const application = await findApplicationById(env, applicationId);
  if (!application) return json({ ok: false, error: "application_not_found" }, 404);
  if (isDeletedApplication(application)) return json({ ok: false, error: "application_deleted_restore_required" }, 409);
  if (clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.applicationType]) !== "public_model") {
    return json({ ok: false, error: "not_public_model_application" }, 409);
  }

  const projection = normalizeApplication(application, await listAssetsForApplication(env, applicationId));
  const explicitLinkedModelId = /^rec[A-Za-z0-9]{14,24}$/.test(clean(body?.linked_model_id)) ? clean(body.linked_model_id) : "";

  if (decision === "approve") {
    const reviewedPhotoCount = Math.max(
      Number(projection.counts?.photos || 0),
      (projection.assets || []).filter((asset) => asset.kind === "photo").length,
    );
    if (reviewedPhotoCount < 1) {
      return json({
        ok: false,
        error: "application_media_required_for_approval",
        state: "needs_media",
        message: "รับข้อมูลไว้ได้ แต่ต้องมีรูปปัจจุบันอย่างน้อย 1 รูปก่อนอนุมัติ",
      }, 409);
    }

    const preferredName = clean(projection.nickname);
    if (/^(?:gws|ems)\s*-?\s*\d{1,6}$/i.test(preferredName)) {
      return json({ ok: false, error: "reserved_working_name", state: "name_review_required" }, 409);
    }
    const conflicts = preferredName ? await findModelNameConflicts(env, preferredName) : [];
    const acknowledgedSelf = conflicts.length === 1 && explicitLinkedModelId === conflicts[0].id;
    if (explicitLinkedModelId && !acknowledgedSelf) return json({ ok: false, error: "unconfirmed_existing_model" }, 409);
    if (conflicts.length && !acknowledgedSelf) {
      return json({
        ok: false,
        error: "working_name_conflict",
        state: "name_review_required",
        requested_name: preferredName,
        conflicts: conflicts.map((item) => ({ model_record_id: item.id, working_name: item.working_name })),
        message: "ชื่อนี้มีอยู่ใน Model แล้ว ถ้าเป็นคนเดิมให้พี่เปอร์ยืนยัน Model record เดิมก่อนอนุมัติ",
      }, 409);
    }
  }

  const currentIntake = clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]);
  const actorId = clean(actor?.id || request.headers.get("x-mmd-admin-actor") || "per").slice(0, 80) || "per";
  const fields = {
    [PUBLIC_MODEL_REVIEW_FIELDS.status]: policy.status,
    [PUBLIC_MODEL_REVIEW_FIELDS.reviewStatus]: policy.reviewStatus,
    [PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]: policy.intakeStatus,
    [PUBLIC_MODEL_REVIEW_FIELDS.handler]: actorId,
  };

  if (currentIntake !== policy.intakeStatus || note) {
    const previous = clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.notes]);
    const linkNote = decision === "approve" && explicitLinkedModelId ? ` · existing_model=${explicitLinkedModelId}` : "";
    const line = `[${new Date().toISOString()}] Public Model review: ${decision} by ${actorId}${linkNote}${note ? ` — ${note}` : ""}`;
    fields[PUBLIC_MODEL_REVIEW_FIELDS.notes] = [previous, line].filter(Boolean).join("\n").slice(-9000);
  }

  if (decision === "approve" && explicitLinkedModelId) {
    const existingLinks = application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel] || [];
    if (existingLinks.length && (existingLinks.length !== 1 || existingLinks[0] !== explicitLinkedModelId)) {
      return json({ ok: false, error: "canonical_model_conflict" }, 409);
    }
    fields[PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel] = [explicitLinkedModelId];
  }
  await patchApplication(env, application.id, fields);
  const assets = projection.assets?.length ? await listAssetsForApplication(env, applicationId) : [];
  if (assets.length) await patchAssetReviewStatuses(env, assets, policy.assetReviewStatus);

  const refreshed = await findApplicationById(env, applicationId);
  const refreshedAssets = await listAssetsForApplication(env, applicationId);
  return json({
    ok: true,
    decision,
    application: normalizeApplication(refreshed || application, refreshedAssets),
    publishes_model: false,
    next_step: decision === "approve" ? "onboarding_ready" : null,
    linked_model_id: decision === "approve" ? (explicitLinkedModelId || null) : null,
  });
}


async function preparePublicModelOnboarding(request, env, actor, applicationId) {
  const application = await findApplicationById(env, applicationId);
  if (!application) return json({ ok: false, error: "application_not_found" }, 404);
  if (isDeletedApplication(application)) return json({ ok: false, error: "application_deleted_restore_required" }, 409);
  const fields = application.fields || {};
  if (clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.applicationType]) !== "public_model") return json({ ok: false, error: "not_public_model_application" }, 409);
  if (selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.reviewStatus]) !== "accepted" || clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus]) !== "approved") {
    return json({ ok: false, error: "application_approval_required" }, 409);
  }
  const assets = await listAssetsForApplication(env, applicationId);
  const projection = normalizeApplication(application, assets);
  if (!(projection.assets || []).some(asset => asset.kind === "photo" && REVIEWABLE_ASSET_UPLOAD_STATES.has(asset.upload_status))) {
    return json({ ok: false, error: "application_media_required_for_onboarding" }, 409);
  }
  const links = fields[PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel] || [];
  if (!Array.isArray(links) || links.length > 1) return json({ ok: false, error: "canonical_model_ambiguous" }, 409);
  let model, created = false;
  if (links.length === 1) {
    if (!/^rec[A-Za-z0-9]{14,24}$/.test(links[0])) return json({ ok: false, error: "canonical_model_invalid" }, 409);
    const table = clean(env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || env.AT_MODELS_TABLE_ID || "Models");
    const url = airtableUrl(env, table + "/" + encodeURIComponent(links[0]));
    url.searchParams.set("returnFieldsByFieldId", "true");
    model = await airtableRequest(env, url.toString(), { method: "GET" });
    if (!model?.id) return json({ ok: false, error: "canonical_model_not_found" }, 409);
  } else {
    const name = clean(projection.nickname);
    if (!name || /^(?:gws|ems)\s*-?\s*\d{1,6}$/i.test(name)) return json({ ok: false, error: "working_name_review_required" }, 409);
    const modelKey = "mdl_pub_app_" + applicationId.replace(/^pma_/, "").toLowerCase();
    const conflicts = (await findModelNameConflicts(env, name)).filter(item => item.model_key !== modelKey);
    if (conflicts.length) return json({ ok: false, error: "working_name_conflict", conflicts, next_step: "confirm_existing_model" }, 409);
    // One application-owned key serializes retries and concurrent requests in the coordinator.
    const resolved = await resolvePublicCanonicalModel(env, {
      model_key: modelKey,
      working_name: name,
    });
    if (!resolved.ok) return json({ ok: false, error: resolved.error || "canonical_model_unavailable" }, resolved.status || 503);
    model = resolved.model;
    created = resolved.created === true;
  }
  if (!model?.id || !/^rec[A-Za-z0-9]{14,24}$/.test(model.id)) return json({ ok: false, error: "canonical_model_invalid" }, 502);
  const linked = Boolean(clean(model.fields?.[env.AT_MODELS__LINE_USER_ID || "line_user_id"] || model.fields?.["fld2ywTFI6MZhX6PV"]));
  await patchApplication(env, application.id, {
    [PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel]: [model.id],
    [PUBLIC_MODEL_REVIEW_FIELDS.handoffStatus]: linked ? "linked" : "ready",
  });
  if (linked) return json({ ok: true, handoff_status: "linked", next_step: "model_ready", publishes_model: false });
  const activationResponse = await issueModelActivation(new Request(new URL("/v1/admin/model/activation/issue", request.url), {
    method: "POST", headers: { "content-type": "application/json", Origin: new URL(request.url).origin },
    body: JSON.stringify({ model_record_id: model.id, environment: "published", ttl_hours: 24 }),
  }), env);
  const activation = await activationResponse.json().catch(() => ({}));
  if (!activationResponse.ok) return json({ ok: false, error: "activation_issue_failed", reason: activation.error, handoff_status: "ready", next_step: "retry_activation_issue" }, activationResponse.status);
  return json({ ok: true, handoff_status: "ready", next_step: "send_activation_link", activation_url: activation.activation_url, expires_at: activation.expires_at, model_created: created, publishes_model: false });
}

function travelRow(record) {
  const F = PUBLIC_MODEL_REVIEW_FIELDS, f = record?.fields || {};
  const p = parseObject(f[F.payloadJson]), id = f[F.applicationId], links = f[F.canonicalModel];
  if (!curatedSource(p,id) || selectName(f[F.applicationType]) !== "public_model" ||
      selectName(f[F.reviewStatus]) !== "accepted" || selectName(f[F.intakeStatus]) !== "approved" ||
      !Array.isArray(links) || links.length !== 1 || !/^rec[A-Za-z0-9]{14}$/.test(links[0])) return null;
  const category = jobBoardCategory(p,f[F.category]);
  if (category === "other") return null;
  const previous = p.curated_travel_publication || {};
  const web = applicationEligibility(f);
  const webReady = !!projectApprovedPublicAudience({...web,public_profile_approved:true});
  return {id, model:links[0], name:clean(f[F.nickname]), per_rename:previous.model === links[0] && previous.by === "per" ? clean(previous.per_rename) : "",
    hasConsent:p.consent === true, job:clean(p.job_id), date:p.shortlist_review.finalized_at,
    category, travel:category === "travel" || (previous.travel === true && previous.model === links[0]),
    channel:previous.channel || (web.public_profile_approved ? "web" : "r2"), version:previous.at || "",
    memberReady:p.share_profile_consent === true && p.consent !== false,
    permission:p.consent === true || (previous.model === links[0] && !!previous.member_permission_ref),
    asset:p.mmd_member_profile?.asset_id || "", webReady, photos:[]};
}

function addTravelPhotos(row, record, assets) {
  const A = PUBLIC_MODEL_ASSET_FIELDS, p = parseObject(record.fields[PUBLIC_MODEL_REVIEW_FIELDS.payloadJson]);
  for (const {fields:f} of assets) {
    if (f?.[A.applicationId] !== row.id || !/^pmua_jb_[a-f0-9]{32}$/.test(f[A.assetId]) ||
        f[A.bucket] !== "mmd-private-public-model-uploads" || selectName(f[A.kind]) !== "photo" ||
        selectName(f[A.uploadStatus]) !== "attached" || selectName(f[A.reviewStatus]) !== "approved" ||
        !reviewedPhoto(p, f[A.objectKey], f[A.contentType])) continue;
    row.photos.push(f[A.assetId]);
  }
  return row;
}

async function travelQueue(env, cursor) {
  const url = airtableUrl(env, APPLICATIONS_TABLE_ID);
  url.searchParams.set("returnFieldsByFieldId","true");
  url.searchParams.set("pageSize","8");
  url.searchParams.set("filterByFormula","AND(LEFT({application_id},7)='pma_jb_', {public_model_intake_status}='approved')");
  url.searchParams.set("sort[0][field]","submitted_at");
  url.searchParams.set("sort[0][direction]","desc");
  if (cursor) url.searchParams.set("offset", cursor);
  const data = await airtableRequest(env,url.toString());
  const rows = (data.records || []).map(record => ({record,row:travelRow(record)})).filter(item => item.row);
  const assets = [];
  if (rows.length) {
    const query = airtableUrl(env,ASSETS_TABLE_ID);
    query.searchParams.set("returnFieldsByFieldId","true");
    query.searchParams.set("filterByFormula","OR("+rows.map(({row})=>"{application_id}='"+row.id+"'").join(",")+")");
    const result = await airtableRequest(env,query.toString());
    assets.push(...(result.records || []));
  }
  return json({ok:true,items:rows.map(({row,record})=>addTravelPhotos(row,record,assets)),next:data.offset || ""});
}

async function saveTravel(request, env, id) {
  const body = await request.json().catch(()=>null);
  if (body?.id !== id || !["member","web","both","r2"].includes(body.channel)) return json({ok:false,error:"invalid_selection"},400);
  const record = await findApplicationById(env,id), row = travelRow(record);
  if (!row || row.id !== id || body.model !== row.model || body.version !== row.version ||
      (body.category !== undefined && body.category !== row.category)) return json({ok:false,error:"reload_required"},409);
  const F = PUBLIC_MODEL_REVIEW_FIELDS, f = record.fields, p = parseObject(f[F.payloadJson]);
  // The owner alias belongs to this admission only. Never overwrite the Model or customer-facing name.
  const rawName = body.per_rename === undefined ? row.per_rename : body.per_rename;
  if (typeof rawName !== "string" || rawName.length > 80 || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(rawName)) {
    return json({ok:false,error:"invalid_per_rename"},400);
  }
  const perRename = rawName.trim().normalize("NFC");
  const member = ["member","both"].includes(body.channel), web = ["web","both"].includes(body.channel);
  const at = new Date().toISOString();
  // Keep the rendered category as the stale-form guard. A new choice is separate.
  const choice = body.selected_category;
  if (choice !== undefined) {
    if (!member || row.category !== "unknown" || body.category !== "unknown" || row.travel ||
        !["travel","extreme"].includes(choice) || (choice === "travel") !== (body.confirm_travel === true) ||
        (choice === "extreme" && body.channel !== "member")) {
      return json({ok:false,error:"invalid_category_choice"},409);
    }
    // Only this admission JSON changes. Never edit the linked Models record.
    p.mmd_public_model_category = choice;
  }
  const category = choice ?? row.category;
  const extreme = category === "extreme";
  // Never reinterpret an older Travel approval or change the public site for Extreme.
  if (extreme && (web || (choice ?? body.category) !== "extreme" || body.confirm_travel === true))
    return json({ok:false,error:"extreme_member_only"},409);
  if (!extreme && !row.travel && body.confirm_travel !== true && (body.channel !== "r2" || row.channel === "r2")) return json({ok:false,error:"travel_required"},409);
  if (web && !row.webReady) return json({ok:false,error:"web_policy_required"},409);
  const ref = clean(body.permission).slice(0,160) || (p.curated_travel_publication?.model === row.model ? p.curated_travel_publication.member_permission_ref : "");
  if (member) {
    if (!row.memberReady || (!row.permission && !ref)) return json({ok:false,error:"member_permission_required"},409);
    addTravelPhotos(row,record,await listAssetsForApplication(env,id));
    if (!row.photos.includes(body.asset)) return json({ok:false,error:"approved_photo_required"},409);
    p.mmd_member_profile = {approved:true,approved_by:"per",approved_at:at,audience:"mmd_members",canonical_model_id:row.model,asset_id:body.asset};
  } else delete p.mmd_member_profile;
  p.curated_travel_publication = {model:row.model, per_rename:perRename, by:"per", at, channel:body.channel, category:extreme?"extreme":"travel", travel:!extreme && (row.travel || body.confirm_travel === true),
    member_permission_ref:member ? ref : ""};
  const notes = [clean(f[F.notes]),"["+at+"] per · Curated "+(extreme?"Extreme":"Travel")+" · "+row.channel+" → "+body.channel].filter(Boolean).join("\n");
  await patchApplication(env,record.id,{[F.payloadJson]:JSON.stringify(p),...(extreme?{}:{[F.publicProfileApproved]:web}),[F.notes]:notes});
  // A transport-level success is not proof of a persisted, matching grant.
  // Read inside the per-application queue; never retry an ambiguous write.
  const stored = await findApplicationById(env,id).catch(()=>null);
  const current = stored && travelRow(stored);
  const payload = parseObject(stored?.fields?.[F.payloadJson]);
  const matches = (actual,expected) => Object.entries(expected).every(([key,value])=>actual?.[key]===value);
  if (!current || stored.id !== record.id || current.id !== id || current.model !== row.model ||
      current.category !== category || (member && !current.memberReady) ||
      !matches(payload.curated_travel_publication,p.curated_travel_publication) ||
      (member ? !matches(payload.mmd_member_profile,p.mmd_member_profile) : payload.mmd_member_profile != null) ||
      (!extreme && (stored.fields[F.publicProfileApproved] === true) !== web)) {
    return json({ok:false,error:"save_unverified"},409);
  }
  return json({ok:true,verified:true,id,model:current.model,category:current.category,asset:current.asset,
    channel:current.channel,version:current.version,per_rename:current.per_rename});
}

async function applyRolePolicy(request, env, actor, applicationId) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const application = await findApplicationById(env, applicationId);
  if (!application) return json({ ok: false, error: "application_not_found" }, 404);
  if (isDeletedApplication(application)) return json({ ok: false, error: "application_deleted_restore_required" }, 409);
  if (clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.applicationType]) !== "public_model") return json({ ok: false, error: "not_public_model_application" }, 409);

  const approvedRoles = [...new Set(Array.isArray(body?.approved_roles) ? body.approved_roles.map((v) => clean(v).toLowerCase()) : [])];
  if (approvedRoles.some((role) => !PUBLIC_ROLE_KEYS.has(role))) return json({ ok: false, error: "invalid_approved_roles" }, 400);
  const bookingMode = clean(body?.booking_mode || "curated").toLowerCase();
  const credentialStatus = clean(body?.credential_status || "not_required").toLowerCase();
  const publicProfileApproved = body?.public_profile_approved === true;
  const curatedRow = travelRow(application);
  if (curatedRow && curatedRow.category !== "extreme" && publicProfileApproved !== (application.fields[PUBLIC_MODEL_REVIEW_FIELDS.publicProfileApproved] === true)) {
    return json({ok:false,error:"use_curated_travel_review"},409);
  }
  const credentialNotes = clean(body?.credential_notes).slice(0, 2000);
  if (!BOOKING_MODES.has(bookingMode)) return json({ ok: false, error: "invalid_booking_mode" }, 400);
  if (!CREDENTIAL_STATUSES.has(credentialStatus)) return json({ ok: false, error: "invalid_credential_status" }, 400);
  if (publicProfileApproved && approvedRoles.length === 0) return json({ ok: false, error: "approved_role_required_for_public_profile" }, 409);
  // A medical-professional label is never a generally bookable offer.  The
  // operational request must stay in the MMD-reviewed brief lane even when
  // the person's credential has passed verification.
  if (approvedRoles.includes("medical_professional") && bookingMode !== "brief_only") {
    return json({ ok: false, error: "medical_brief_only_required" }, 409);
  }
  if (publicProfileApproved && approvedRoles.includes("medical_professional") && credentialStatus !== "verified") {
    return json({ ok: false, error: "medical_credential_verification_required" }, 409);
  }

  const actorId = clean(actor?.id || request.headers.get("x-mmd-admin-actor") || "per").slice(0, 80) || "per";
  const previous = clean(application.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.notes]);
  const line = `[${new Date().toISOString()}] Public role policy by ${actorId}: roles=${approvedRoles.join(",") || "none"}; booking=${bookingMode}; public=${publicProfileApproved}; credential=${credentialStatus}`;
  const fields = {
    [PUBLIC_MODEL_REVIEW_FIELDS.approvedRoles]: approvedRoles,
    [PUBLIC_MODEL_REVIEW_FIELDS.bookingMode]: bookingMode,
    [PUBLIC_MODEL_REVIEW_FIELDS.publicProfileApproved]: publicProfileApproved,
    [PUBLIC_MODEL_REVIEW_FIELDS.credentialStatus]: credentialStatus,
    [PUBLIC_MODEL_REVIEW_FIELDS.credentialNotes]: credentialNotes,
    [PUBLIC_MODEL_REVIEW_FIELDS.handler]: actorId,
    [PUBLIC_MODEL_REVIEW_FIELDS.notes]: [previous, line].filter(Boolean).join("\n").slice(-9000),
  };
  await patchApplication(env, application.id, fields);
  const refreshed = await findApplicationById(env, applicationId);
  const assets = await listAssetsForApplication(env, applicationId);
  return json({ ok: true, application: normalizeApplication(refreshed || application, assets), publication_authority_updated: true });
}

async function serveAsset(env, applicationId, assetId) {
  if (!APPLICATION_ID_RE.test(applicationId) || !ASSET_ID_RE.test(assetId)) return json({ ok: false, error: "invalid_asset" }, 400);
  if (!env.PUBLIC_MODEL_UPLOADS_R2 || typeof env.PUBLIC_MODEL_UPLOADS_R2.get !== "function") {
    return json({ ok: false, error: "public_model_asset_store_unavailable" }, 503);
  }
  const assets = await listAssetsForApplication(env, applicationId);
  const asset = assets.find((item) => clean(item.fields?.[PUBLIC_MODEL_ASSET_FIELDS.assetId]) === assetId);
  if (!asset) return json({ ok: false, error: "asset_not_found" }, 404);
  const uploadState = selectName(asset.fields?.[PUBLIC_MODEL_ASSET_FIELDS.uploadStatus]).toLowerCase();
  if (!REVIEWABLE_ASSET_UPLOAD_STATES.has(uploadState)) {
    return json({ ok: false, error: "asset_not_reviewable" }, 409);
  }
  const key = clean(asset.fields?.[PUBLIC_MODEL_ASSET_FIELDS.objectKey]);
  if (!key) return json({ ok: false, error: "asset_key_missing" }, 404);
  const object = await env.PUBLIC_MODEL_UPLOADS_R2.get(key);
  if (!object) return json({ ok: false, error: "asset_object_not_found" }, 404);
  const contentType = clean(asset.fields?.[PUBLIC_MODEL_ASSET_FIELDS.contentType]) || object.httpMetadata?.contentType || "application/octet-stream";
  const headers = new Headers({
    "content-type": contentType,
    "cache-control": "private, no-store, max-age=0",
    "x-content-type-options": "nosniff",
    "content-disposition": `inline; filename="${safeFileName(asset.fields?.[PUBLIC_MODEL_ASSET_FIELDS.fileName] || assetId)}"`,
  });
  if (object.size) headers.set("content-length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}

async function findModelNameConflicts(env, requestedName) {
  const normalized = normalizeWorkingName(requestedName);
  if (!normalized) return [];
  const table = clean(env.AIRTABLE_TABLE_MODELS || MODELS_TABLE_DEFAULT);
  const records = [];
  let offset = "";
  do {
    const url = airtableUrl(env, table);
    url.searchParams.set("pageSize", "100");
    if (offset) url.searchParams.set("offset", offset);
    const data = await airtableRequest(env, url.toString(), { method: "GET" });
    if (Array.isArray(data.records)) records.push(...data.records);
    offset = clean(data.offset);
  } while (offset && records.length < 1000);

  return records.flatMap((record) => {
    const fields = record?.fields || {};
    const tokens = [
      fields.working_name,
      fields["Working Name"],
      fields.nickname,
      fields.Nickname,
      fields.folder_name,
      fields.display_name,
      fields.alias,
      fields.aliases,
      fields.search_aliases,
    ].flatMap(nameValues).map(normalizeWorkingName).filter(Boolean);
    if (!tokens.includes(normalized)) return [];
    return [{
      id: clean(record.id),
      model_key: clean(fields.model_record_id || fields["fldVWbT0gsSe0hn7Q"]),
      working_name: clean(fields.working_name || fields["Working Name"] || fields.display_name || fields.nickname || fields.folder_name),
    }];
  }).filter((item) => item.id);
}

function nameValues(value) {
  if (Array.isArray(value)) return value.flatMap(nameValues);
  if (value && typeof value === "object") return nameValues(value.name || value.value || "");
  return String(value ?? "").split(/[\n,|]+/).map((item) => item.trim()).filter(Boolean);
}

function normalizeWorkingName(value) {
  return clean(value).normalize("NFKC").replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

async function listPublicModelApplications(env, limit, deleted = false) {
  const url = airtableUrl(env, APPLICATIONS_TABLE_ID);
  url.searchParams.set("maxRecords", String(limit));
  url.searchParams.set("pageSize", String(limit));
  url.searchParams.set("returnFieldsByFieldId", "true");
  url.searchParams.set("filterByFormula", `AND({application_type}='public_model', {public_model_intake_status}${deleted ? "=" : "!="}'${DELETED_INTAKE_STATUS}')`);
  url.searchParams.set("sort[0][field]", "submitted_at");
  url.searchParams.set("sort[0][direction]", "desc");
  const data = await airtableRequest(env, url.toString(), { method: "GET" });
  return Array.isArray(data.records) ? data.records : [];
}

async function findApplicationById(env, applicationId) {
  if (!APPLICATION_ID_RE.test(applicationId)) return null;
  const url = airtableUrl(env, APPLICATIONS_TABLE_ID);
  url.searchParams.set("maxRecords", "1");
  url.searchParams.set("pageSize", "1");
  url.searchParams.set("returnFieldsByFieldId", "true");
  url.searchParams.set("filterByFormula", `{application_id}='${applicationId}'`);
  const data = await airtableRequest(env, url.toString(), { method: "GET" });
  return Array.isArray(data.records) ? data.records[0] || null : null;
}

async function listAssetsForApplication(env, applicationId) {
  const url = airtableUrl(env, ASSETS_TABLE_ID);
  url.searchParams.set("maxRecords", "50");
  url.searchParams.set("pageSize", "50");
  url.searchParams.set("returnFieldsByFieldId", "true");
  url.searchParams.set("filterByFormula", `{application_id}='${applicationId}'`);
  url.searchParams.set("sort[0][field]", "uploaded_at");
  url.searchParams.set("sort[0][direction]", "asc");
  const data = await airtableRequest(env, url.toString(), { method: "GET" });
  return Array.isArray(data.records) ? data.records : [];
}

async function patchApplication(env, recordId, fields) {
  const url = airtableUrl(env, `${APPLICATIONS_TABLE_ID}/${encodeURIComponent(recordId)}`);
  url.searchParams.set("returnFieldsByFieldId", "true");
  return airtableRequest(env, url.toString(), {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }),
  });
}

async function patchAssetReviewStatuses(env, assets, reviewStatus) {
  for (let index = 0; index < assets.length; index += 10) {
    const records = assets.slice(index, index + 10).map((asset) => ({
      id: asset.id,
      fields: { [PUBLIC_MODEL_ASSET_FIELDS.reviewStatus]: reviewStatus },
    }));
    const url = airtableUrl(env, ASSETS_TABLE_ID);
    url.searchParams.set("returnFieldsByFieldId", "true");
    await airtableRequest(env, url.toString(), {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ records, typecast: false }),
    });
  }
}

export function isPerOwner(actor) {
  return actor?.id === "per" && actor?.role === "owner" && actor?.auth_method === "credential";
}

async function readPhaseAPerRemark(env, record) {
  const payload = parseObject(record?.fields?.[PUBLIC_MODEL_REVIEW_FIELDS.payloadJson]);
  const hash = clean(payload.line_subject_sha256, 80);
  if (payload.form_version !== "mmd-app-phase-a-no-media-v1" || !/^[0-9a-f]{64}$/.test(hash)) return { ok: false };
  const namespace = env.MODEL_ACTIVATION_COORDINATOR;
  if (!namespace?.idFromName || !namespace?.get) return { ok: false };
  try {
    const stub = namespace.get(namespace.idFromName(`phase-a:${hash}`));
    const response = await stub.fetch("https://model-activation.internal/phase-a", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "per_remark", hash }),
    });
    const data = await response.json().catch(() => null);
    return response.ok && data?.ok === true ? { ok: true, remark: clean(data.remark, 1500) } : { ok: false };
  } catch { return { ok: false }; }
}

function normalizeApplication(record, assets) {
  const fields = record?.fields || {};
  const payload = parseObject(fields[PUBLIC_MODEL_REVIEW_FIELDS.payloadJson]);
  const summary = parseObject(fields[PUBLIC_MODEL_REVIEW_FIELDS.summaryJson]);
  const applicationId = clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.applicationId]);
  const get = (field, fallback = "") => clean(fields[field]) || clean(fallback);
  const customerScope = arrayStrings(payload.mmd_public_customer_scope || payload.customer_groups || summary.customer_groups);
  const previousBackground = arrayStrings(payload.mmd_previous_work_background || summary.previous_work_background);
  const mmdYears = numberValue(payload.mmd_experience_years);
  const mmdMonths = numberValue(payload.mmd_experience_months);
  return {
    id: record?.id || "",
    application_id: applicationId,
    application_type: get(PUBLIC_MODEL_REVIEW_FIELDS.applicationType),
    deleted: isDeletedApplication(record),
    deleted_at: isDeletedApplication(record) ? clean(summary[DELETION_METADATA_KEY]?.deleted_at) : "",
    nickname: get(PUBLIC_MODEL_REVIEW_FIELDS.nickname, payload.nickname),
    gender: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.gender]) || clean(payload.gender || summary.gender),
    age: numberValue(fields[PUBLIC_MODEL_REVIEW_FIELDS.age] ?? payload.age ?? summary.age),
    height_cm: numberValue(fields[PUBLIC_MODEL_REVIEW_FIELDS.height] ?? payload.height_cm ?? payload.height ?? summary.height_cm),
    weight_kg: numberValue(payload.weight_kg ?? summary.weight_kg),
    location: get(PUBLIC_MODEL_REVIEW_FIELDS.location, payload.location || summary.location),
    occupation: get(PUBLIC_MODEL_REVIEW_FIELDS.occupation, payload.occupation_detail || payload.occupation || summary.occupation),
    intro: clean(payload.intro || payload.story || payload.why_consider || summary.why_consider),
    experience: clean(payload.experience || payload.occupation_detail || summary.experience),
    skills: clean(payload.skills || summary.skills),
    boundaries: clean(payload.boundaries || summary.boundaries),
    work_interests: arrayStrings(payload.work_types || payload.interested_work_types || summary.work_interests),
    requested_roles: arrayStrings(fields[PUBLIC_MODEL_REVIEW_FIELDS.requestedRoles]).length
      ? arrayStrings(fields[PUBLIC_MODEL_REVIEW_FIELDS.requestedRoles])
      : arrayStrings(payload.mmd_requested_public_roles || payload.requested_roles),
    approved_roles: arrayStrings(fields[PUBLIC_MODEL_REVIEW_FIELDS.approvedRoles]),
    booking_mode: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.bookingMode]) || "curated",
    public_profile_approved: fields[PUBLIC_MODEL_REVIEW_FIELDS.publicProfileApproved] === true,
    credential_status: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.credentialStatus]) || "not_required",
    credential_notes: clean(fields[PUBLIC_MODEL_REVIEW_FIELDS.credentialNotes]),
    customer_scope: customerScope,
    previous_work_background: previousBackground,
    previous_agency_or_venue: clean(payload.mmd_previous_agency_or_venue || summary.previous_agency_or_venue),
    worked_independently_before: Boolean(payload.mmd_worked_independently_before),
    mmd_experience_years: mmdYears,
    mmd_experience_months: mmdMonths,
    lgbt_professional: clean(payload.lgbt_professional),
    portfolio_links: clean(payload.portfolio_links || payload.portfolio_url || summary.portfolio_links),
    public_model_category: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.category]) || clean(payload.mmd_public_model_category || payload.mmd_public_model_category_label || payload.category || payload.category_label),
    privacy_level: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.privacyLevel]) || clean(payload.privacy_level || payload.public_level),
    ...(payload.form_version === "mmd-app-phase-a-no-media-v1" ? {
      display_name: clean(payload.display_name),
      self_description: clean(payload.self_description, 1200),
      public_client_gender: clean(payload.public_client_gender, 20),
      private_opt_in: payload.private_opt_in === true,
      private_client_gender: payload.private_opt_in === true ? clean(payload.private_client_gender, 20) : "",
      has_prior_work: payload.has_prior_work === true,
      languages: arrayStrings(payload.languages),
      video_call_preference: clean(payload.video_call_preference, 20),
      preferred_at_bangkok: clean(payload.preferred_at_bangkok, 24),
    } : {}),
    source: {
      job_id: clean(payload.job_id),
      application_source: clean(payload.application_source || payload.source),
    },
    ...(payload.application_source === "job_board" && /^jbc_[a-f0-9]{32}$/.test(payload.job_board_transfer_id || "") &&
        applicationId === `pma_jb_${payload.job_board_transfer_id.slice(4)}` ? {
      ...(payload.admission_round === "R2" ? { admission_round: "R2" } : {}),
      curated_continuation: curatedContinuationProjection(payload.curated_continuation),
    } : {}),
    contact: {
      phone: get(PUBLIC_MODEL_REVIEW_FIELDS.phone, payload.phone),
      line_id: get(PUBLIC_MODEL_REVIEW_FIELDS.lineId, payload.line_id),
      email: get(PUBLIC_MODEL_REVIEW_FIELDS.email, payload.email),
      social_url: get(PUBLIC_MODEL_REVIEW_FIELDS.socialUrl, payload.social_url),
    },
    counts: {
      photos: numberValue(fields[PUBLIC_MODEL_REVIEW_FIELDS.photoCount] ?? summary.photos_count),
      body_photos: numberValue(fields[PUBLIC_MODEL_REVIEW_FIELDS.bodyPhotoCount] ?? summary.body_photos_count),
      documents: numberValue(fields[PUBLIC_MODEL_REVIEW_FIELDS.documentCount] ?? summary.documents_count),
    },
    status: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.status]),
    review_status: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.reviewStatus]),
    intake_status: get(PUBLIC_MODEL_REVIEW_FIELDS.intakeStatus),
    handoff_status: selectName(fields[PUBLIC_MODEL_REVIEW_FIELDS.handoffStatus]) || "not_started",
    canonical_model_linked: Array.isArray(fields[PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel]) && fields[PUBLIC_MODEL_REVIEW_FIELDS.canonicalModel].length === 1,
    handler: get(PUBLIC_MODEL_REVIEW_FIELDS.handler),
    notes: get(PUBLIC_MODEL_REVIEW_FIELDS.notes),
    submitted_at: get(PUBLIC_MODEL_REVIEW_FIELDS.submittedAt, fields[PUBLIC_MODEL_REVIEW_FIELDS.createdAt]),
    assets: (Array.isArray(assets) ? assets : []).map((asset) => normalizeAsset(applicationId, asset)),
  };
}

function normalizeAsset(applicationId, record) {
  const fields = record?.fields || {};
  const assetId = clean(fields[PUBLIC_MODEL_ASSET_FIELDS.assetId]);
  return {
    asset_id: assetId,
    kind: selectName(fields[PUBLIC_MODEL_ASSET_FIELDS.kind]) || clean(fields[PUBLIC_MODEL_ASSET_FIELDS.kind]),
    role: selectName(fields[PUBLIC_MODEL_ASSET_FIELDS.role]) || clean(fields[PUBLIC_MODEL_ASSET_FIELDS.role]),
    file_name: clean(fields[PUBLIC_MODEL_ASSET_FIELDS.fileName]),
    content_type: clean(fields[PUBLIC_MODEL_ASSET_FIELDS.contentType]),
    upload_status: selectName(fields[PUBLIC_MODEL_ASSET_FIELDS.uploadStatus]) || clean(fields[PUBLIC_MODEL_ASSET_FIELDS.uploadStatus]),
    review_status: selectName(fields[PUBLIC_MODEL_ASSET_FIELDS.reviewStatus]),
    url: applicationId && assetId ? `${API_PREFIX}/${encodeURIComponent(applicationId)}/assets/${encodeURIComponent(assetId)}` : "",
  };
}

function curatedContinuationProjection(value) {
  const continuation = parseObject(value), extras = parseObject(continuation.extras);
  return {
    future_matching_consent: typeof continuation.future_matching_consent === "boolean" ? continuation.future_matching_consent : null,
    updated_at: clean(continuation.updated_at).slice(0, 40),
    extras: Object.fromEntries(Object.entries({ occupation: 160, work_scope: 1500, available_at: 120, note: 1000 }).map(([name, max]) => [name, clean(extras[name]).slice(0, max)])),
  };
}

function airtableUrl(env, path) {
  return new URL(`${AIRTABLE_API}/${clean(env.AIRTABLE_BASE_ID || DEFAULT_BASE_ID)}/${path}`);
}

async function airtableRequest(env, url, init = {}) {
  const token = clean(env.AIRTABLE_API_KEY || env.AIRTABLE_API_TOKEN || env.AIRTABLE_PAT);
  if (!token) throw new Error("public_model_review_airtable_not_configured");
  const headers = new Headers(init.headers || {});
  headers.set("authorization", `Bearer ${token}`);
  const fetcher = typeof env.AIRTABLE_FETCH === "function" ? env.AIRTABLE_FETCH : fetch;
  const response = await fetcher(url, { ...init, headers });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const provider = clean(data?.error?.type || data?.error?.message || `HTTP_${response.status}`).slice(0, 160);
    throw new Error(`public_model_review_airtable_failed:${provider}`);
  }
  return data || {};
}

function enforceSameOrigin(request) {
  const url = new URL(request.url);
  const origin = clean(request.headers.get("origin"));
  if (!SAFE_ADMIN_ORIGINS.has(url.origin) || origin !== url.origin) {
    return json({ ok: false, error: "forbidden_origin" }, 403);
  }
  return null;
}

function renderReviewPage(actor) {
  // Preserve browser-script escapes when emitting the HTML template.
  return String.raw`<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>MMD · Public Model Applications</title>
<style>
:root{color-scheme:dark;--bg:#090a0c;--panel:#111318;--panel2:#171a20;--line:#272b33;--text:#f5f6f7;--muted:#9ca3af;--ok:#69d59b;--warn:#f6c65b;--bad:#ff7070;--accent:#e4c36a}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 20% 0,#1a1b16 0,#090a0c 34rem);color:var(--text);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}.wrap{max-width:1120px;margin:auto;padding:22px 16px 110px}.top{display:flex;gap:12px;align-items:center;justify-content:space-between;margin-bottom:18px}.eyebrow{font-size:12px;letter-spacing:.14em;color:var(--accent);text-transform:uppercase}.title{font-size:clamp(25px,5vw,40px);font-weight:720;letter-spacing:-.035em;margin:2px 0}.muted{color:var(--muted)}.card{background:rgba(17,19,24,.92);border:1px solid var(--line);border-radius:22px;padding:18px;margin:12px 0;box-shadow:0 18px 60px #0005}.hero{display:grid;grid-template-columns:1.05fr .95fr;gap:14px}.name{font-size:30px;font-weight:720;letter-spacing:-.03em}.chips{display:flex;gap:7px;flex-wrap:wrap;margin:10px 0}.chip{padding:6px 10px;border:1px solid var(--line);border-radius:999px;background:#0c0e12;color:#cbd1d9;font-size:12px}.chip.ok{color:var(--ok);border-color:#29563d}.chip.bad{color:var(--bad);border-color:#5e2d2d}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.kv{padding:12px;border-radius:15px;background:var(--panel2);min-height:72px}.k{font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}.v{font-size:16px;margin-top:3px;word-break:break-word;white-space:pre-wrap}.lead{font-size:19px;line-height:1.55;letter-spacing:-.015em}.photos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.photo{position:relative;overflow:hidden;border-radius:17px;background:#0b0c0f;aspect-ratio:4/5;border:1px solid var(--line)}.photo img{width:100%;height:100%;object-fit:cover;display:block}.photo span{position:absolute;left:9px;bottom:9px;padding:5px 8px;border-radius:999px;background:#000a;font-size:11px}.docs{display:grid;gap:8px;margin-top:10px}.doc{display:flex;justify-content:space-between;gap:10px;padding:11px 12px;border-radius:13px;background:#0c0e12;border:1px solid var(--line);color:#e3e6ea;text-decoration:none}.section-title{font-size:18px;font-weight:670;margin:2px 0 12px}details summary{cursor:pointer;color:#d7dbe2}.note{width:100%;min-height:92px;resize:vertical;border-radius:15px;border:1px solid var(--line);background:#0b0d11;color:#fff;padding:12px;font:inherit}.actions{position:fixed;z-index:10;left:0;right:0;bottom:0;padding:10px max(12px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:#090a0ce8;backdrop-filter:blur(18px);border-top:1px solid #242830}.action-inner{max-width:1120px;margin:auto;display:flex;gap:8px}.btn{appearance:none;border:0;border-radius:14px;padding:13px 15px;font:650 14px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;background:#242832;color:#fff;flex:1}.btn.approve{background:#e7c76f;color:#16130b}.btn.reject{background:#3b1f23;color:#ffb1b1}.btn:disabled{opacity:.45;cursor:not-allowed}.banner{padding:12px 14px;border-radius:14px;margin:10px 0;background:#17231d;border:1px solid #29563d;color:#a6e7c2}.queue{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.q{display:block;text-decoration:none;color:inherit}.q:hover{border-color:#5b5747}.error{color:#ff9d9d}.loading{padding:36px;text-align:center;color:var(--muted)}@media(max-width:760px){.hero{grid-template-columns:1fr}.photos{grid-template-columns:repeat(2,minmax(0,1fr))}.queue{grid-template-columns:1fr}.wrap{padding-top:16px}.action-inner{flex-wrap:wrap}.btn{min-width:30%}}@media(max-width:420px){.grid{grid-template-columns:1fr}.photos{grid-template-columns:1fr 1fr}.btn{padding:12px 8px;font-size:13px}}
[hidden]{display:none!important}.queue-nav{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.queue-card .q{display:block;text-decoration:none;color:inherit}.queue-card .card{margin:0}.queue-controls{display:flex;gap:8px;margin-top:12px}.queue-controls .btn{flex:1}.deletion-banner{border-color:var(--bad)}
.travel-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,306px),1fr));gap:14px;margin:14px 0}.travel-card{display:grid;grid-template-columns:minmax(88px,36%) minmax(0,1fr);gap:10px 14px;align-content:start;max-width:460px;padding:14px;margin:0;overflow-wrap:anywhere}.travel-photo{position:relative;align-self:start;min-height:90px}.travel-photo img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;object-position:50% 25%;border-radius:10px}.travel-photo button{width:100%;margin-top:6px;cursor:pointer;justify-content:center}.travel-fields{display:grid;gap:6px;min-width:0}.travel-fields a{color:inherit;font-weight:600}.travel-card label{display:block;font-size:13px}.travel-card input:not([type=checkbox]),.travel-card select{display:block;box-sizing:border-box;width:100%;min-width:0;min-height:40px;padding:7px 9px;margin-top:3px;font:inherit;font-size:16px;color:inherit;background:transparent;border:1px solid #94846b;border-radius:9px}.travel-card option{color:#222;background:#fff}.travel-card option:disabled{color:#999}.travel-card input[type=checkbox]{width:auto;accent-color:#ddb978}.travel-card>label,.travel-card>small,.travel-save{grid-column:1/-1}.travel-save{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px}.travel-save button{width:auto;min-width:100px}.travel-card [hidden],#more[hidden]{display:none}.queue-preview{display:grid;grid-template-columns:100px minmax(0,1fr);gap:14px;align-items:center;margin-bottom:14px}
.queue-preview img{display:block;width:100%;aspect-ratio:4/5;object-fit:contain;border-radius:12px;background:#121214}
.queue-preview [hidden]{display:none!important}
.queue-preview .photo-count{font-size:13px;color:#ded5c3;overflow-wrap:anywhere}
.queue-preview .photo-nav{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.queue-preview button{min-width:44px;min-height:44px;font:inherit;font-size:14px;border:1px solid #8a7754;border-radius:12px;padding:6px 10px;cursor:pointer}
.queue-preview button:disabled{opacity:.55;cursor:default}
@media(max-width:410px){.queue-preview{grid-template-columns:90px minmax(0,1fr);gap:10px}.queue-preview button{padding:5px 8px}}
</style></head><body><main class="wrap"><div class="top"><div><div class="eyebrow">MMD PRIVÉ · INTERNAL</div><div class="title">Public Model Applications</div><div class="muted">เปิดจาก Telegram แล้วดูข้อมูลจริง รูปจริง และตัดสินใจได้ในหน้าเดียว</div></div><a href="/internal/admin/control-room" class="chip" style="text-decoration:none">Control Room</a></div><nav class="queue-nav" aria-label="รายการใบสมัคร"><a class="chip" href="/internal/admin/model-applications">ใบสมัครทั้งหมด</a><a class="chip" href="/internal/admin/model-applications?view=deleted">ถังขยะ / กู้คืน</a>${isPerOwner(actor)?'<a class="chip" href="?view=curated-travel">Curated Travel · R2</a>':""}</nav><div id="app" class="loading">กำลังโหลดใบสมัคร…</div></main><div class="actions" id="actions" hidden><div class="action-inner"><button class="btn" data-decision="screening">ขอดูต่อ / กำลังพิจารณา</button><button class="btn reject" data-decision="reject">ไม่รับ</button><button class="btn approve" data-decision="approve">อนุมัติใบสมัคร</button></div></div>
<script>
const $=s=>document.querySelector(s), app=$('#app'), actions=$('#actions');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const params=new URL(location.href).searchParams, id=params.get('application_id')||'', deletedView=params.get('view')==='deleted';
const canManageApplications=${isPerOwner(actor)};
let lifecycleBusy=false;
const val=v=>(v===0||v)?esc(v):'—';
const list=v=>Array.isArray(v)&&v.length?v.map(esc).join(' · '):'—';
const chip=(text,cls='')=>text?'<span class="chip '+cls+'">'+esc(text)+'</span>':'';
async function api(path,init){const r=await fetch(path,{credentials:'same-origin',...init});const d=await r.json().catch(()=>({}));if(!r.ok||d.ok===false){const e=new Error(d.error||('HTTP '+r.status));e.data=d;throw e}return d}
function statusClass(a){return a.intake_status==='approved'?'ok':a.intake_status==='rejected'?'bad':''}
function mmdExp(a){const y=Number(a.mmd_experience_years||0),m=Number(a.mmd_experience_months||0);return y||m?(y?y+' ปี ':'')+(m?m+' เดือน':''):'—'}
function curatedContinuation(a){
 const c=a.curated_continuation;if(!c)return '';
 const e=c.extras||{},consent=c.future_matching_consent===true?'ยินยอมให้ติดต่อเรื่องงานครั้งต่อไป':c.future_matching_consent===false?'ไม่ยินยอมให้ติดต่อเรื่องงานครั้งต่อไป':'ยังไม่ตอบคำเชิญ';
 const round2=a.admission_round==='R2';
 return '<section class="card"><div class="section-title">'+(round2?'Curated · R2 · ผ่านคัดรอบแรกแล้ว':'Curated Application · ข้อมูลเพิ่มเติม')+'</div>'+(round2?'<p class="muted">ไม่ต้องตรวจใบสมัครรอบแรกซ้ำ</p>':'')+'<div class="banner">'+esc(consent)+'</div><div class="grid">'+[['อาชีพ / ประสบการณ์เพิ่มเติม',e.occupation],['ขอบเขตงานเพิ่มเติม',e.work_scope],['เวลาที่สะดวกเพิ่มเติม',e.available_at],['หมายเหตุจากผู้สมัคร',e.note]].map(x=>'<div class="kv"><div class="k">'+esc(x[0])+'</div><div class="v">'+val(x[1])+'</div></div>').join('')+'</div></section>';
}
function render(a){
 const assets=a.assets||[], photos=assets.filter(x=>String(x.content_type||'').startsWith('image/')), docs=assets.filter(x=>!String(x.content_type||'').startsWith('image/'));
 const contact=a.contact||{};
 app.className='';
 app.innerHTML=(a.deleted?'<section class="card deletion-banner" role="status"><div class="section-title">ใบสมัครนี้อยู่ในถังขยะ</div><div>ข้อมูลและรูปยังอยู่ครบ กู้คืนก่อนดำเนินการต่อ</div></section>':'')+'<section class="card hero"><div><div class="eyebrow">'+esc(a.application_id)+'</div><div class="name">'+val(a.nickname)+'</div><div class="chips">'+chip(a.public_model_category)+chip(a.status,statusClass(a))+chip(a.review_status)+chip(a.intake_status,statusClass(a))+'</div><div class="muted">ส่งเมื่อ '+val(a.submitted_at)+'</div></div><div class="grid"><div class="kv"><div class="k">Age</div><div class="v">'+val(a.age)+'</div></div><div class="kv"><div class="k">Height / Weight</div><div class="v">'+(a.height_cm?esc(a.height_cm)+' cm':'—')+' / '+(a.weight_kg?esc(a.weight_kg)+' kg':'—')+'</div></div><div class="kv"><div class="k">Location</div><div class="v">'+val(a.location)+'</div></div><div class="kv"><div class="k">Occupation / Background</div><div class="v">'+val(a.occupation)+'</div></div></div></section>'+
 (a.intake_status==='approved'?'<section class="card"><div class="section-title">ขั้นต่อไป · MY MODEL</div><div class="muted">'+(a.handoff_status==='linked'?'ยืนยัน LINE แล้ว · พร้อมเข้า MY MODEL':'เตรียมประวัติ Model และลิงก์ให้เจ้าของใบสมัครยืนยัน LINE')+'</div><button id="prepareOnboarding" class="btn approve" style="margin-top:12px">เตรียมเข้า MY MODEL / ออกลิงก์ LINE</button><div id="onboardingResult"></div></section>':'')+
 curatedContinuation(a)+
 '<section class="card"><div class="section-title">แนะนำตัว / ภาพรวม</div><div class="lead">'+val(a.intro)+'</div></section>'+
 (a.display_name?'<section class="card"><div class="section-title">MY MODEL · ขอบเขตใบสมัคร</div><div class="grid"><div class="kv"><div class="k">ชื่อที่แสดง</div><div class="v">'+esc(a.display_name)+'</div></div><div class="kv"><div class="k">Public client gender</div><div class="v">'+val(a.public_client_gender)+'</div></div><div class="kv"><div class="k">Private opt in</div><div class="v">'+(a.private_opt_in?'เปิด · '+val(a.private_client_gender):'ปิด')+'</div></div><div class="kv"><div class="k">ภาษา</div><div class="v">'+list(a.languages)+'</div></div><div class="kv"><div class="k">วิดีโอคอล LINE</div><div class="v">'+val(a.video_call_preference)+'</div></div><div class="kv"><div class="k">เวลาที่สะดวก (กรุงเทพ)</div><div class="v">'+val(a.preferred_at_bangkok)+'</div></div></div></section>':'')+
 (a.per_only_remark?'<section class="card"><div class="section-title">หมายเหตุผลงานเดิม · พี่เปอร์เท่านั้น</div><div class="lead">'+esc(a.per_only_remark)+'</div></section>':'')+
 '<section class="card"><div class="section-title">รูปที่ส่งมา ('+photos.length+')</div><div class="photos">'+(photos.length?photos.map(x=>'<a class="photo" href="'+esc(x.url)+'" target="_blank" rel="noopener"><img loading="lazy" src="'+esc(x.url)+'" alt="'+esc(x.role||x.kind||'photo')+'"><span>'+esc(x.role||x.kind||'photo')+'</span></a>').join(''):'<div class="muted">ไม่มีรูปที่อ่านได้</div>')+'</div>'+(docs.length?'<div class="docs">'+docs.map(x=>'<a class="doc" href="'+esc(x.url)+'" target="_blank" rel="noopener"><span>'+esc(x.file_name||x.role||'เอกสาร')+'</span><span>เปิด ↗</span></a>').join('')+'</div>':'')+'</section>'+
 '<section class="card"><div class="section-title">Role / Publication Policy</div><div class="grid"><div class="kv" style="grid-column:1/-1"><div class="k">Applicant Requested Roles</div><div class="v">'+list(a.requested_roles)+'</div></div><div class="kv" style="grid-column:1/-1"><div class="k">MMD Approved Roles</div><div class="v">'+list(a.approved_roles)+'</div></div><div class="kv"><div class="k">Booking Mode</div><div class="v">'+val(a.booking_mode)+'</div></div><div class="kv"><div class="k">Public Profile</div><div class="v">'+(a.public_profile_approved?'APPROVED':'OFF')+'</div></div><div class="kv"><div class="k">Credential</div><div class="v">'+val(a.credential_status)+'</div></div><div class="kv"><div class="k">Credential Notes</div><div class="v">'+val(a.credential_notes)+'</div></div></div><div id="rolePolicy" style="margin-top:14px"></div></section>'+
 '<section class="card"><div class="section-title">ข้อมูลสำหรับตัดสินใจ</div><div class="grid"><div class="kv"><div class="k">ประสบการณ์</div><div class="v">'+val(a.experience)+'</div></div><div class="kv"><div class="k">Skills / ภาษา</div><div class="v">'+val(a.skills)+'</div></div><div class="kv"><div class="k">ประสบการณ์กับ MMD</div><div class="v">'+esc(mmdExp(a))+'</div></div><div class="kv"><div class="k">เคยทำกับ / สถานที่เดิม</div><div class="v">'+val(a.previous_agency_or_venue)+'</div></div><div class="kv" style="grid-column:1/-1"><div class="k">งาน / Background ที่เคยทำ</div><div class="v">'+list(a.previous_work_background)+'</div></div><div class="kv" style="grid-column:1/-1"><div class="k">กลุ่มลูกค้าที่รับ</div><div class="v">'+list(a.customer_scope)+'</div></div><div class="kv" style="grid-column:1/-1"><div class="k">ขอบเขตที่ไม่รับ</div><div class="v">'+val(a.boundaries)+'</div></div><div class="kv"><div class="k">LGBT Professional</div><div class="v">'+val(a.lgbt_professional)+'</div></div><div class="kv"><div class="k">เคยรับงานเอง</div><div class="v">'+(a.worked_independently_before?'เคย':'—')+'</div></div><div class="kv" style="grid-column:1/-1"><div class="k">Portfolio</div><div class="v">'+val(a.portfolio_links)+'</div></div></div></section>'+
 '<section class="card"><div class="section-title">ที่มาของใบสมัคร</div><div class="grid"><div class="kv"><div class="k">Source</div><div class="v">'+val(a.source&&a.source.application_source)+'</div></div><div class="kv"><div class="k">Job ID</div><div class="v">'+val(a.source&&a.source.job_id)+'</div></div></div></section>'+
 '<section class="card"><details><summary>ข้อมูลติดต่อ (Internal)</summary><div class="grid" style="margin-top:12px"><div class="kv"><div class="k">Phone</div><div class="v">'+val(contact.phone)+'</div></div><div class="kv"><div class="k">LINE</div><div class="v">'+val(contact.line_id)+'</div></div><div class="kv"><div class="k">Email</div><div class="v">'+val(contact.email)+'</div></div><div class="kv"><div class="k">Social</div><div class="v">'+val(contact.social_url)+'</div></div></div></details></section>'+
 '<section class="card"><div class="section-title">หมายเหตุการพิจารณา</div><textarea id="reviewNote" class="note" placeholder="เขียนเหตุผล / สิ่งที่ต้องติดตาม (ไม่บังคับ)"></textarea><div class="muted" style="margin-top:8px">อนุมัติใบสมัคร = รับเข้าสู่ขั้น onboarding เท่านั้น ระบบจะไม่เปิด Public visibility หรือ publish profile เอง</div></section>';
 const roleLabels={everyday_companion:'เพื่อนคู่ใจ',driver_companion:'คนขับรถหล่อ',culinary_companion:'เชฟหล่อ',social_appearance:'คู่หูออกงาน',bangkok_companion:'เพื่อนเที่ยวกรุงเทพ',sport_activity:'หนุ่มสายกีฬา',wellness_companion:'หนุ่มสายสุขภาพ',business_companion:'หนุ่มออฟฟิศ',nightlife_companion:'เพื่อนสายปาร์ตี้',creative_companion:'เพื่อนสายศิลป์',medical_professional:'บุรุษทางการแพทย์'};
 const approved=new Set(a.approved_roles||[]), rolePolicy=$('#rolePolicy');
 if(rolePolicy&&!a.deleted){rolePolicy.innerHTML='<div class="chips">'+Object.keys(roleLabels).map(k=>'<label class="chip"><input type="checkbox" data-role-policy="'+esc(k)+'" '+(approved.has(k)?'checked':'')+'> '+esc(roleLabels[k])+'</label>').join('')+'</div><div class="grid" style="margin-top:10px"><label class="kv"><div class="k">Booking Mode</div><select id="bookingMode" class="note" style="min-height:46px"><option value="curated">curated</option><option value="direct">direct</option><option value="brief_only">brief_only</option></select></label><label class="kv"><div class="k">Credential Status</div><select id="credentialStatus" class="note" style="min-height:46px"><option value="not_required">not_required</option><option value="pending">pending</option><option value="verified">verified</option><option value="rejected">rejected</option></select></label></div><label class="chip" style="margin-top:10px"><input id="publicProfileApproved" type="checkbox" '+(a.public_profile_approved?'checked':'')+'> เปิด Public Profile</label><textarea id="credentialNotes" class="note" style="margin-top:10px" placeholder="Credential notes (internal only)">'+esc(a.credential_notes||'')+'</textarea><button id="saveRolePolicy" class="btn approve" style="margin-top:10px">บันทึก Role / Publication Policy</button>';$('#bookingMode').value=a.booking_mode||'curated';$('#credentialStatus').value=a.credential_status||'not_required';$('#saveRolePolicy').onclick=()=>saveRolePolicy(a);}
 const onboardingButton=$('#prepareOnboarding'); if(onboardingButton)onboardingButton.onclick=()=>prepareOnboarding(a);
 actions.hidden=false;
 actions.querySelectorAll('button[data-decision]').forEach(b=>{b.hidden=!!a.deleted;b.onclick=()=>decide(b.dataset.decision,a)});
 let lifecycleButton=$('#applicationLifecycle');
 if(!lifecycleButton){lifecycleButton=document.createElement('button');lifecycleButton.id='applicationLifecycle';actions.querySelector('.action-inner').appendChild(lifecycleButton)}
 lifecycleButton.className='btn '+(a.deleted?'':'reject');
 lifecycleButton.hidden=!canManageApplications;
 lifecycleButton.textContent=a.deleted?'กู้คืนใบสมัคร':'Delete · ลบใบสมัคร';
 lifecycleButton.onclick=()=>changeDeletion(a);
 actions.hidden=!!a.deleted&&!canManageApplications;
 if(a.deleted&&$('#reviewNote'))$('#reviewNote').disabled=true;
}

async function changeDeletion(a){
 if(lifecycleBusy||!canManageApplications)return;
 const restoring=!!a.deleted;
 const question=(restoring?'กู้คืนใบสมัคร':'ลบใบสมัคร')+' "'+(a.nickname||a.application_id)+'" ('+a.application_id+')?\n\n'+(restoring?'ใบสมัครจะกลับเข้าสู่รายการด้วยสถานะเดิม':'ย้ายไปถังขยะ กู้คืนได้จากเมนูถังขยะ / กู้คืน ข้อมูล รูป และ Model ที่เชื่อมไว้จะไม่ถูกลบ');
 if(!confirm(question))return;
 lifecycleBusy=true;
 document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
   await api('/v1/admin/model-applications/'+encodeURIComponent(a.application_id)+(restoring?'/restore':'/delete'),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirm_application_id:a.application_id})});
   // Navigate only after the server confirms the change; failures leave the applicant visible.
   location.assign('/internal/admin/model-applications'+(restoring?'':'?view=deleted'));
 }catch(e){
   const messages={owner_required:'ใช้บัญชีพี่เปอร์เพื่อลบหรือกู้คืนใบสมัคร',application_restore_state_missing:'กู้คืนไม่ได้: ไม่พบสถานะเดิม กรุณาตรวจข้อมูลก่อน',application_summary_invalid:'ข้อมูลใบสมัครไม่สมบูรณ์ ยังไม่ได้เปลี่ยนแปลง',application_change_unverified:'ยังยืนยันผลไม่ได้ กรุณาโหลดรายการใหม่ก่อนลองอีกครั้ง'};
   alert(messages[e.message]||('ดำเนินการไม่สำเร็จ: '+e.message));
 }finally{lifecycleBusy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}
}

async function prepareOnboarding(a){
 const button=$('#prepareOnboarding'),result=$('#onboardingResult');button.disabled=true;result.textContent='กำลังเตรียม…';
 try{
  const d=await api('/v1/admin/model-applications/'+encodeURIComponent(a.application_id)+'/onboarding',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  if(d.handoff_status==='linked'){result.textContent='ยืนยัน LINE แล้ว · ให้ Model เข้า MY MODEL ด้วย LINE เดิมได้เลย';return}
  if(!d.activation_url)throw new Error('activation_link_missing');
  result.innerHTML='<div class="banner">ประวัติพร้อมแล้ว · ส่งลิงก์นี้ให้ '+esc(a.nickname)+' เปิดด้วย LINE ของตัวเอง</div><textarea id="activationLink" class="note" readonly></textarea><button id="copyActivation" class="btn" style="margin-top:8px">คัดลอกลิงก์ให้ Model</button><div class="muted">ลิงก์หมดอายุ '+esc(d.expires_at)+' · รูปและโปรไฟล์ Public ยังรอการตรวจเผยแพร่</div>';
  $('#activationLink').value=d.activation_url;
  $('#copyActivation').onclick=async()=>{try{await navigator.clipboard.writeText(d.activation_url);$('#copyActivation').textContent='คัดลอกแล้ว'}catch(e){$('#activationLink').select();$('#copyActivation').textContent='เลือกลิงก์แล้ว · กดคัดลอก'}};
 }catch(e){const messages={owner_required:'ใช้บัญชีพี่เปอร์เพื่อเตรียม MY MODEL',application_approval_required:'อนุมัติใบสมัครก่อน',working_name_conflict:'ชื่อมีใน Model แล้ว · ยืนยันว่าเป็นคนเดิมผ่านปุ่มอนุมัติใบสมัครก่อน',application_media_required_for_onboarding:'ต้องมีรูปปัจจุบันอย่างน้อย 1 รูป',activation_issue_failed:'สร้างประวัติแล้ว แต่ออกลิงก์ยังไม่สำเร็จ · กดเตรียมอีกครั้งได้'};result.textContent=messages[e.message]||('เตรียมไม่สำเร็จ: '+e.message)}
 finally{button.disabled=false}
}
async function saveRolePolicy(a){
 const approvedRoles=Array.from(document.querySelectorAll('[data-role-policy]:checked')).map(x=>x.dataset.rolePolicy);
 const body={approved_roles:approvedRoles,booking_mode:$('#bookingMode')?.value||'curated',public_profile_approved:!!$('#publicProfileApproved')?.checked,credential_status:$('#credentialStatus')?.value||'not_required',credential_notes:$('#credentialNotes')?.value||''};
 const button=$('#saveRolePolicy'); if(button)button.disabled=true;
 try{const d=await api('/v1/admin/model-applications/'+encodeURIComponent(a.application_id)+'/role-policy',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});render(d.application)}
 catch(e){alert('บันทึก Role Policy ไม่สำเร็จ: '+e.message)}
 finally{if(button)button.disabled=false}
}
async function decide(decision,a,linkedModelId=''){
 const labels={approve:'อนุมัติใบสมัครนี้เข้าสู่ onboarding',reject:'ปฏิเสธใบสมัครนี้',screening:'ย้ายใบสมัครนี้ไปสถานะกำลังพิจารณา'};
 if(!linkedModelId&&!confirm((labels[decision]||'บันทึกการตัดสินใจ')+'?'))return;
 const note=$('#reviewNote')?.value||''; actions.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
   const d=await api('/v1/admin/model-applications/'+encodeURIComponent(a.application_id)+'/decision',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({decision,note,linked_model_id:linkedModelId||undefined})});
   render(d.application);
 }catch(e){
   if(e.data&&e.data.error==='application_media_required_for_approval'){alert('รับข้อมูลไว้แล้ว แต่ยังอนุมัติไม่ได้จนกว่าจะมีรูปปัจจุบันอย่างน้อย 1 รูป');}
   else if(e.data&&e.data.error==='reserved_working_name'){alert('ชื่อนี้เป็นรหัสระบบ GWs/EMs กรุณาใช้ชื่ออื่น');}
   else if(e.data&&e.data.error==='working_name_conflict'){
     const conflicts=Array.isArray(e.data.conflicts)?e.data.conflicts:[];
     const summary=conflicts.map(x=>(x.working_name||'Model')+' · '+x.model_record_id).join('\n');
     const chosen=prompt('ชื่อนี้มีอยู่แล้ว\n'+summary+'\n\nถ้าเป็นคนเดิม ให้ใส่ Model record ID เพื่อยืนยันการเชื่อมต่อ\nถ้าเป็นคนละคน กด Cancel แล้วให้เลือกชื่อใหม่');
     if(chosen&&conflicts.some(x=>x.model_record_id===chosen.trim())) return decide(decision,a,chosen.trim());
   } else alert('บันทึกไม่สำเร็จ: '+e.message);
 }finally{actions.querySelectorAll('button').forEach(b=>b.disabled=false)}
}
function verifiedTravelSave(result,body){
 const member=['member','both'].includes(body.channel);
 return result?.ok===true && result.verified===true && result.id===body.id && result.model===body.model &&
   result.category===(body.selected_category??body.category) && result.channel===body.channel && result.asset===(member?body.asset:'') &&
   typeof result.version==='string' && Number.isFinite(Date.parse(result.version)) && result.version!==body.version;
}
async function shortlistCards(host,cursor=''){
 const endpoint='/v1/admin/model-applications/shortlist-publication';
 const data=await api(endpoint+'?cursor='+encodeURIComponent(cursor));
 if(!data.ok||!Array.isArray(data.items))throw Error('load');
 const grid=document.createElement('div');grid.className='travel-grid';host.append(grid);
 const labels={approved:'อนุมัติ MY MMD แล้ว',pending:'รอตรวจตัวตนหรือยืนยันใหม่ · ยังไม่เผยแพร่',withdrawn:'ถอนแล้ว',new:'ยังไม่ได้อนุมัติ'};
 for(const row of data.items){
   const card=document.createElement('form');card.className='card travel-card';
   card.innerHTML='<div class="travel-photo"><img loading="lazy" alt="รูป Shortlist"><button class="chip" type="button">เปลี่ยนรูป</button></div>'+
    '<div class="travel-fields"><strong></strong><small></small><label>หมวด<select required name="category"><option value="">เลือกประเภท</option><option value="travel">Travel</option><option value="extreme">Extreme</option></select></label>'+
    '<label>หลักฐานอนุญาตให้สมาชิกดูรูป<input required name="permission" maxlength="160" autocomplete="off"></label></div>'+
    '<div class="travel-save"><span role="status"></span><button type="button" class="chip">ถอน</button><button type="submit" class="btn approve">อนุมัติ MY MMD</button></div>';
   grid.append(card);
   const [next,withdraw,save]=card.querySelectorAll('button'),status=card.querySelector('[role=status]');
   const form=card.elements;
   card.querySelector('strong').textContent=row.name;
   card.querySelector('small').textContent=row.verified?'ตรวจทะเบียน Models แล้ว':row.linked?'ยังตรวจทะเบียน Models ไม่ผ่าน':'ยังไม่ผูก Models · ต้องยืนยันอีกครั้งหลังจับคู่';
   if(!row.verified)save.textContent='บันทึกรอตรวจตัวตน';
   form.category.value=row.category||'';
   let i=Math.max(0,row.photos.indexOf(row.photo));
   const image=card.querySelector('img');
   function show(){
     save.disabled=true;
     if(!row.photos.length){image.alt='ไม่มีรูปที่ผ่านการตรวจ';return}
     image.onload=()=>{save.disabled=false};
     image.onerror=()=>{save.disabled=true;status.textContent='ตรวจรูปไม่ได้'};
     image.src=endpoint+'?'+new URLSearchParams({presentation:row.presentation,candidate:row.candidate,photo:row.photos[i]});
   }
   next.hidden=row.photos.length<2;
   next.onclick=()=>{i=(i+1)%row.photos.length;show();status.textContent='ยังไม่ได้บันทึก'};
   card.oninput=()=>{status.textContent='ยังไม่ได้บันทึก'};
   function update(){withdraw.hidden=!row.version||row.state==='withdrawn';status.textContent=labels[row.state]}
   update();show();
   async function submit(action){
     if(card.dataset.busy)return;
     card.dataset.busy='1';
     const body={action,presentation:row.presentation,candidate:row.candidate,revision:row.revision,fingerprint:row.fingerprint,verified:row.verified,
       version:row.version,category:form.category.value,photo:row.photos[i],permission:form.permission.value};
     for(const field of form)field.disabled=true;
     try{
       const result=await api(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
       if(result.ok!==true||!result.version||!labels[result.state])throw Error('unverified');
       row.version=result.version;row.state=result.state;form.permission.value='';update();
     }catch{status.textContent='ยืนยันผลไม่ได้ กรุณาโหลดใหม่'}
     finally{delete card.dataset.busy;for(const field of form)field.disabled=false;save.disabled=!image.naturalWidth}
   }
   card.onsubmit=e=>{e.preventDefault();if(!save.disabled)submit('approve')};
   withdraw.onclick=()=>submit('withdraw');
 }
 if(data.next){
   const more=document.createElement('button');more.textContent='ดู Shortlist เพิ่ม';host.append(more);
   more.onclick=async()=>{more.disabled=true;try{await shortlistCards(host,data.next);more.remove()}catch{more.disabled=false}};
 }else if(!host.querySelector('form'))host.append('ยังไม่มีรายการ Shortlist ที่ตรวจสอบได้');
}
async function travelView(cursor=''){
 actions.hidden=true;

 const labels={r2:'เก็บใน R2',member:'MY MMD',web:'เว็บไซต์',both:'เว็บไซต์ + MY MMD'};
 if(!cursor){app.className='';app.innerHTML='<h2>Curated Travel Models &amp; Extreme Models</h2><div id="application-grid" class="travel-grid"></div><button class="btn" id="more">ดูเพิ่ม</button>'}
 const grid=$('#application-grid');
 if(!cursor){
   const section=document.createElement('section');
   section.innerHTML='<h3>Curated Shortlist · MY MMD</h3><p>เลือกทีละคน การอนุมัติไม่เปลี่ยนผลจ้างงาน</p>';
   grid.before(section);
   shortlistCards(section).catch(()=>section.append('โหลด Shortlist ไม่สำเร็จ'));
 }
 let data;
 try{data=await api('/v1/admin/model-applications/curated-travel?cursor='+encodeURIComponent(cursor));if(!Array.isArray(data.items))throw Error('load')}
 catch(err){if(cursor)throw err;grid.textContent='โหลดคิว R2 ไม่สำเร็จ';return}
 for(const row of data.items){
   const card=document.createElement('form');card.className='card travel-card';
   const choices=Object.entries(labels).map(([key,label])=>{
     const blocked=(['web','both'].includes(key)&&(!row.webReady||row.category==='extreme'))||(['member','both'].includes(key)&&(!row.memberReady||!row.photos.length));
     return '<option value="'+key+'" '+(row.channel===key?'selected ':'')+(blocked?'disabled':'')+'>'+label+'</option>';
   }).join('');
   card.innerHTML='<div class="travel-photo">'+(row.photos.length?'<img loading="lazy" alt="รูปผู้สมัคร">':'ไม่มีรูปที่ใช้ได้')+
     (row.photos.length>1?'<button type="button" class="chip" data-switch></button>':'')+'</div>'+
     '<div class="travel-fields"><a href="?application_id='+encodeURIComponent(row.id)+'">'+esc(row.name)+'</a>'+
     '<label>Per Rename<input name="per_rename" maxlength="80" autocomplete="off" placeholder="ชื่อใน Admin"></label>'+
     '<label>ช่องทาง<select name="channel">'+choices+'</select></label></div>'+
     '<label class="travel-confirm">ประเภทนายแบบ<select name="classification"><option value="">เลือกประเภทก่อนบันทึก</option><option value="travel">Travel</option><option value="extreme">Extreme · MY MMD เท่านั้น</option></select></label>'+
     '<label class="travel-ref">อ้างอิงการอนุญาตให้สมาชิกดูรูป<input name="permission" maxlength="160" placeholder="ช่องทางและวันที่ได้รับอนุญาต"></label>'+
     '<small class="muted" data-note></small><div class="travel-save"><span role="status"></span><button class="btn approve" type="submit">บันทึก</button></div>';
   const form=card.elements, msg=card.querySelector('[role=status]'), next=card.querySelector('[data-switch]');
   const save=card.querySelector('[type=submit]'), note=card.querySelector('[data-note]');
   form.per_rename.value=row.per_rename||'';
   function showCategory(){
     const selected=row.travel?'travel':row.category;
     card.querySelector('.travel-fields a').textContent=(selected==='extreme'?'Extreme · ':selected==='travel'?'Travel · ':'')+row.name;
   }
   showCategory();
   let index=Math.max(0,row.photos.indexOf(row.asset));
   function showPhoto(){
     if(!row.photos.length)return;
     card.querySelector('img').src='/v1/admin/model-applications/'+encodeURIComponent(row.id)+'/assets/'+encodeURIComponent(row.photos[index]);
     if(next)next.textContent='เปลี่ยนรูป '+(index+1)+'/'+row.photos.length;
   }
   function sync(){
     const member=['both','member'].includes(form.channel.value);
     const unclassified=row.category==='unknown'&&!row.travel;
     card.querySelector('.travel-confirm').hidden=!unclassified;
     const extreme=row.category==='extreme'||(unclassified&&form.classification.value==='extreme');
     for(const key of ['web','both'])form.channel.querySelector('[value="'+key+'"]').disabled=extreme||!row.webReady;
     card.querySelector('.travel-ref').hidden=!member||row.permission;
     const notes=[];
     if(member)notes.push('MY MMD ใช้รูปที่แสดง');
     if(!row.webReady)notes.push('เว็บยังไม่ผ่านเงื่อนไขเผยแพร่');
     else if(['web','both'].includes(form.channel.value))notes.push('เว็บใช้รูปสาธารณะที่อนุมัติแล้ว');
     if(!row.memberReady||!row.photos.length)notes.push('MY MMD ยังขาดสิทธิ์หรือรูป');
     note.textContent=notes.join(' · ');note.hidden=!notes.length;
   }
   if(next)next.onclick=()=>{index=(index+1)%row.photos.length;showPhoto();msg.textContent='ยังไม่ได้บันทึก'};
   card.oninput=card.onchange=()=>{msg.textContent='ยังไม่ได้บันทึก';sync()};
   showPhoto();sync();grid.append(card);
   card.onsubmit=async e=>{
     e.preventDefault();if(save.disabled)return;
     const d=new FormData(card),channel=d.get('channel');
     if(!channel){msg.textContent='เลือกช่องทางก่อนบันทึก';return}
     const needsCategory=row.category==='unknown'&&!row.travel&&(channel!=='r2'||row.channel==='r2');
     const choice=needsCategory?d.get('classification'):undefined;
     if(needsCategory&&!choice){msg.textContent='เลือก Travel หรือ Extreme ก่อนบันทึก';return}
     if(choice==='extreme'&&channel!=='member'){msg.textContent='Extreme กรุณาเลือกช่องทาง MY MMD เท่านั้น';return}
     const member=['member','both'].includes(channel);
     if(member&&!row.permission&&!d.get('permission').trim()){msg.textContent='กรอกหลักฐานการอนุญาตก่อนบันทึก';return}
     const body={id:row.id,model:row.model,version:row.version,category:row.category,selected_category:member?choice:undefined,confirm_travel:choice==='travel',channel,asset:row.photos[index],permission:member?d.get('permission'):'',per_rename:d.get('per_rename')};
     for(const field of form)field.disabled=true;
     msg.textContent='กำลังบันทึก…';
     try{
       const result=await api('/v1/admin/model-applications/'+row.id+'/travel-publication',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
       if(!verifiedTravelSave(result,body))throw new Error('save_unverified');
       row.category=result.category;showCategory();row.version=result.version;row.channel=result.channel;row.travel=row.travel||body.confirm_travel;row.asset=result.asset;row.permission=member||row.hasConsent;
       form.per_rename.value=result.per_rename;form.permission.value='';sync();msg.textContent='บันทึกแล้ว · '+labels[channel];
     }catch(err){
       const messages={invalid_category_choice:'ตรวจประเภทนายแบบและช่องทางอีกครั้ง',save_unverified:'ยังยืนยันผลบันทึกไม่ได้ กรุณาโหลดหน้าใหม่เพื่อตรวจรายการก่อนบันทึกซ้ำ',approved_photo_required:'กรุณาเลือกรูปที่ผ่านการตรวจแล้ว',invalid_per_rename:'ตรวจชื่อ Per Rename อีกครั้ง',reload_required:'ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่',member_permission_required:'กรอกหลักฐานการอนุญาตก่อนบันทึก'};
       msg.textContent=messages[err.message]||'บันทึกไม่ได้ กรุณาโหลดข้อมูลใหม่';
     }finally{for(const field of form)field.disabled=false}
   }
 }
 const more=$('#more');more.hidden=!data.next;more.onclick=async()=>{more.disabled=true;try{await travelView(data.next)}catch{more.textContent='ลองโหลดอีกครั้ง'}finally{more.disabled=false}};
 if(!grid.children.length&&!data.next)grid.textContent='ยังไม่มีผู้สมัครในคิวนี้';
}
function mountQueuePhotos(rows){
 const cards=app.querySelectorAll('.queue-card');
 const pending=[];
 let active=0;
 function pump(){
   while(active<2 && pending.length){
     const card=pending.shift();
     if(!card.isConnected) continue;
     active++;
     load(card).finally(()=>{active--;pump()});
   }
 }
 async function load(card){
   const box=card.querySelector('.queue-preview'), count=box.querySelector('.photo-count');
   const id=box.dataset.application;
   try{
     const d=await api('/v1/admin/model-applications/'+encodeURIComponent(id));
     // The detail endpoint returns assets in ascending uploaded_at order.
     const photos=d.application.assets.filter(x=>x.kind==='photo' && ['attached','uploaded'].includes(x.upload_status) && x.content_type.startsWith('image/') && x.url);
     if(!photos.length){count.textContent='ยังไม่มีรูป';return}
     const nav=box.querySelector('.photo-nav'), prev=nav.firstElementChild, next=nav.lastElementChild;
     let index=0;
     function show(i){
       index=i;
       const image=new Image();
       image.alt='รูปผู้สมัคร '+(i+1);
       image.onload=()=>{if(image.isConnected)count.textContent='รูปที่ '+(i+1)+' จาก '+photos.length};
       image.onerror=()=>{if(image.isConnected){image.hidden=true;count.textContent='เปิดรูปที่ '+(i+1)+' ไม่ได้'}};
       box.firstElementChild.replaceWith(image);
       count.textContent='กำลังโหลดรูป '+(i+1);
       image.src=photos[i].url;
       prev.disabled=i===0;next.disabled=i===photos.length-1;
     }
     prev.onclick=()=>show(index-1);
     next.onclick=()=>show(index+1);
     nav.hidden=photos.length<2;
     show(0);
   }catch{count.textContent='โหลดรูปไม่ได้'}
 }
 const observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);pending.push(entry.target)}
   pump();
 },{rootMargin:'120px'});
 cards.forEach((card,i)=>{
   const box=document.createElement('div');
   box.className='queue-preview';
   box.dataset.application=rows[i].application_id;
   box.innerHTML='<span></span><div><div class="photo-count" aria-live="polite">กำลังโหลดรูป…</div><div class="photo-nav" hidden><button type="button" aria-label="รูปก่อนหน้า">‹ ก่อนหน้า</button><button type="button" aria-label="รูปถัดไป">ถัดไป ›</button></div></div>';
   card.prepend(box);
   observer.observe(card);
 });
}
async function loadQueue(){
 actions.hidden=true;
 const d=await api('/v1/admin/model-applications?limit=30'+(deletedView?'&view=deleted':''));
 app.className='';const rows=d.applications||[];
 app.innerHTML='<h2 class="section-title">'+(deletedView?'ถังขยะ · กู้คืนใบสมัคร':'ใบสมัครทั้งหมด')+'</h2><div class="queue">'+(rows.length?rows.map(a=>'<article class="card queue-card"><a class="q" href="?application_id='+encodeURIComponent(a.application_id)+'"><div class="eyebrow">'+esc(a.application_id)+'</div><div class="section-title" style="margin-top:6px">'+val(a.nickname)+'</div><div class="chips">'+chip(a.public_model_category)+chip(a.status,statusClass(a))+chip(a.deleted?'อยู่ในถังขยะ':a.intake_status,statusClass(a))+'</div><div class="muted">'+val(a.age)+' ปี · '+val(a.height_cm)+' cm · '+val(a.location)+'</div></a>'+(canManageApplications?'<div class="queue-controls"><button class="btn '+(a.deleted?'':'reject')+'" data-lifecycle="'+esc(a.application_id)+'">'+(a.deleted?'กู้คืนใบสมัคร':'Delete · ลบใบสมัคร')+'</button></div>':'')+'</article>').join(''):'<div class="card muted">'+(deletedView?'ไม่มีใบสมัครในถังขยะ':'ยังไม่มีใบสมัคร Public Model')+'</div>')+'</div>';
 if(canManageApplications && !deletedView)mountQueuePhotos(rows);
 app.querySelectorAll('[data-lifecycle]').forEach(button=>{const a=rows.find(row=>row.application_id===button.dataset.lifecycle);button.onclick=()=>changeDeletion(a)});
}
(async()=>{try{if(params.get('view')==='curated-travel')await travelView();else if(id){if(!/^pma_[A-Za-z0-9_-]{8,120}$/.test(id))throw new Error('invalid application_id');const d=await api('/v1/admin/model-applications/'+encodeURIComponent(id));render(d.application)}else await loadQueue()}catch(e){app.className='card error';app.textContent='เปิดใบสมัครไม่ได้: '+e.message}})();
</script></body></html>`;
}

function normalizePath(pathname) {
  const value = clean(pathname || "/").replace(/\/+/g, "/");
  return value.length > 1 && value.endsWith("/") ? value.slice(0, -1) : value || "/";
}
function parseObject(value) { if (!value) return {}; if (typeof value === "object" && !Array.isArray(value)) return value; try { const parsed = JSON.parse(String(value)); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } }
function selectName(value) { if (value && typeof value === "object" && !Array.isArray(value)) return clean(value.name); return clean(value); }
function arrayStrings(value) { return Array.isArray(value) ? value.map((item) => selectName(item)).filter(Boolean).slice(0, 20) : []; }
function numberValue(value) { const number = Number(value); return Number.isFinite(number) && number >= 0 ? number : null; }
function clean(value) { return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim(); }
function clampInt(value, min, max, fallback) { const number = Number.parseInt(value, 10); return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback; }
function safeFileName(value) { return clean(value).replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "asset"; }
function json(payload, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-content-type-options": "nosniff" } }); }
function html(body) { return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, max-age=0", "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" } }); }
function methodNotAllowed(allowed) { return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers: { "content-type": "application/json; charset=utf-8", allow: allowed.join(", ") } }); }
