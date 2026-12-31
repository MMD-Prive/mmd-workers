import { approvedMediaLanes, mediaVisible, perDevicePreview } from "./model-media-access.mjs";
import { readCanonicalCurrentSession } from "./model-current-session.js";
import dashboardWorker from "./dashboard-worker.js";
import { planPrivateUpload, uploadPrivateMedia } from "../../shared/private-media.mjs";
import { claimModelMediaSlot, commitModelMediaSlot, releaseModelMediaSlot, removeModelMediaSlot } from "../../shared/model-media-slot-coordinator.mjs";
import {
  availabilityStateFromModelProfile,
} from "../../shared/sigil-availability-snapshot-v1.mjs";
import { issueModelTelegramBind, telegramConnectedFromFields } from "./telegram-identity-bind-authority.js";
import { maybeSendModelTelegramBindLink } from "./model-telegram-bind-link-push.js";
import { writeSigilAvailabilitySnapshot } from "./sigil-availability-snapshot.js";
import { enqueuePrimaryCard, readModelCardStatus } from "./model-card-automation.js";
import { handleModelTravelApi, isModelTravelPath } from "./model-travel-api.js";
import { handleModelHelpApi, isModelHelpPath } from "./model-help-api.js";
import { handleModelTap, isModelTapPath } from "./model-tap-api.js";
import { readTravelSession, ETA_AUTHORITY_HEADER, declaredEtaAuthority } from "../../shared/model-travel-store.mjs";
import { notifyTravelEvent } from "./model-travel-notification.js";

const EXCHANGE_PATH = "/v1/model/liff/exchange";
const CURRENT_PATH = "/v1/model/session/current";
const ACTION_PATH = "/v1/model/session/action";
const PROFILE_PATH = "/v1/model/profile";
const TELEGRAM_BIND_PATH = "/v1/model/telegram/bind";
const MEDIA_PATH = "/v1/model/media";
const MEDIA_UPLOAD_PATH = "/v1/model/media/upload";
const MEDIA_UPLOAD_URL_PATH = "/v1/model/media/upload-url";
const MY_CARD_REQUEST_PATH = "/v1/model/compcard/request";
const MY_CARD_INTAKE_TABLE_DEFAULT = "Studio_Intake";
const MY_CARD_SOURCE = "mmd_model_my_card";
const MY_CARD_INTENT = "model_compcard_request";
const MY_CARD_PENDING_STATUS = "model_request_pending";
const MY_CARD_SELECTABLE_MEDIA_TYPES = new Set(["profile_photo", "public_gallery"]);
const MY_CARD_TEMPLATE_LABELS = Object.freeze({
  "sigil-ems-aureate": "Aureate Vault",
  "sigil-gws-nightwave": "Nightwave Dossier",
  "sigil-straight-bronze": "Bronze Study",
  "sigil-gay-plum": "Plum Study",
  "sigil-foreigner-emerald": "Emerald Study",
  "mmd-prive-travel": "MMD Privé Travel",
  "mmd-prive-extreme": "MMD Privé Extreme",
});
const MY_CARD_TEMPLATE_ALIASES = Object.freeze({
  "sigil-travel-prive": "mmd-prive-travel",
  "sigil-extreme-prive": "mmd-prive-extreme",
});
const MY_CARD_TEMPLATE_IDS = new Set(Object.keys(MY_CARD_TEMPLATE_LABELS));
const COOKIE_NAME = "mmd_model_session_v1";
const LINE_VERIFY_URL = "https://api.line.me/oauth2/v2.1/verify";
const MODELS_TABLE_DEFAULT = "Models";
const MEDIA_TABLE_DEFAULT = "tblrpQXhHnbTU9RhW";
const MAX_IMAGE_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_MEDIA_BYTES = 25 * 1024 * 1024;
const MAX_MODEL_PHOTOS = 8;
const MAX_MODEL_CLIPS = 1;
const MODEL_MEDIA_UPLOAD_TTL_SECONDS = 10 * 60;
const MODEL_LANGUAGE_ALLOWLIST = new Set(["thai", "english"]);
const MODEL_AVAILABILITY_ALLOWLIST = new Set(["available", "busy", "vacation"]);
const MODEL_MEDIA_UPLOAD_TYPES = new Set(["profile_photo", "public_gallery", "intro_video"]);
const MODEL_MEDIA_PUBLIC_SELF_MANAGED_TYPES = new Set(["profile_photo", "public_gallery", "intro_video"]);
const MODEL_MEDIA_PER_APPROVAL_TYPES = new Set(["private_gallery", "flash_preview"]);
const MODEL_IMAGE_MIME_ALLOWLIST = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);
const MODEL_VIDEO_MIME_ALLOWLIST = new Set(["video/mp4", "video/quicktime", "video/webm"]);

const modelLiffWorker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const method = request.method.toUpperCase();

    if (isModelTapPath(path)) return handleModelTap(request, env, Date.now(), modelLiffWorker, ctx);
    if (isModelHelpPath(path)) return handleModelHelpApi(request, env, ctx, requireModelSession, isAllowedOrigin);
    if (isModelTravelPath(path)) return handleModelTravelApi(request, env, requireModelSession, isAllowedOrigin);

    if (["/v1/model/media/private-upload-plan", "/v1/model/media/private-upload"].includes(path)) {
      const origin = request.headers.get("origin");
      if (!["https://mmdbkk.com", "https://www.mmdbkk.com", "https://mmdmodel.lovable.app"].includes(origin) || !isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
      if (method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
      const auth = await requireModelSession(request, env);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
      const access = await mediaAccess(env, auth, request, "private_model");
      if (access.denial) return access.denial;
      if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
      try {
        const result = path.endsWith("-plan")
          ? await planPrivateUpload(env, auth.payload.model_record_id, await request.json())
          : await uploadPrivateMedia(request, env, auth.payload.model_record_id, url.searchParams.get("asset_id"));
        return json(result, 200, request, env);
      } catch (error) {
        return json({ ok: false, error: error.code || "private_media_unavailable" }, error.status || 503, request, env);
      }
    }

    if (method === "OPTIONS" && isModelLiffPath(path)) {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (path === EXCHANGE_PATH) {
      if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
      return handleExchange(request, env, ctx);
    }

    if (path === PROFILE_PATH) {
      if (method === "GET") return handleProfileRead(request, env);
      if (method === "PATCH") return handleProfileUpdate(request, env);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    if (path === TELEGRAM_BIND_PATH) {
      if (method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
      return handleTelegramBind(request, env);
    }

    if (path === MEDIA_PATH) {
      if (method === "GET") return handleMediaList(request, env);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    if (path === "/v1/model/media/card-status") {
      const auth = await requireModelSession(request, env);
      if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
      const access = await mediaAccess(env, auth, request, "public_model");
      if (access.denial) return access.denial;
      if (method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
      try {
        return json({ ok: true, ...await readModelCardStatus(env, auth.payload.model_record_id) }, 200, request, env);
      } catch { return json({ ok: false, error: "card_status_unavailable" }, 503, request, env); }
    }

    if (path === MEDIA_UPLOAD_PATH) {
      if (method === "POST") return handleMediaUpload(request, env);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    if (path === MEDIA_UPLOAD_URL_PATH) {
      if (method === "POST") return handleMediaUploadUrl(request, env);
      if (method === "PUT") return handleAuthorizedMediaUpload(request, env);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    if (path === MY_CARD_REQUEST_PATH) {
      if (method === "GET") return handleMyCardRequestList(request, env);
      if (method === "POST") return handleMyCardRequestCreate(request, env);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    const mediaRoute = parseMediaRoute(path);
    if (mediaRoute) {
      if (mediaRoute.action === "file" && method === "GET") return handleMediaFile(request, env, mediaRoute.mediaId);
      if (mediaRoute.action === "set-main" && method === "POST") return handleMediaSetMain(request, env, mediaRoute.mediaId);
      if (mediaRoute.action === "delete" && method === "DELETE") return handleMediaDelete(request, env, mediaRoute.mediaId);
      return json({ ok: false, error: "method_not_allowed" }, 405, request, env);
    }

    if (path === ACTION_PATH && method === "POST") {
      const body = await request.clone().json().catch(() => ({}));
      if (normalizeWord(body?.action) === "send_eta") return handleSendEta(request, env, ctx, body);
    }

    if (path === CURRENT_PATH || path === ACTION_PATH) {
      const token = readCookie(request.headers.get("cookie"), COOKIE_NAME);
      if (token && !url.searchParams.get("t")) {
        url.searchParams.set("t", token);
        request = new Request(url.toString(), request);
      }
    }

    return dashboardWorker.fetch(request, env, ctx);
  },
};
export default modelLiffWorker;

export function resolveLineChannelId(env = {}, environment = "") {
  const value = String(environment || "").trim().toLowerCase();
  if (value === "developing" || value === "development" || value === "dev") {
    return String(env.LINE_MINIAPP_DEV_CHANNEL_ID || "2010864852").trim();
  }
  if (value === "review") {
    return String(env.LINE_MINIAPP_REVIEW_CHANNEL_ID || "2010864853").trim();
  }
  return String(env.LINE_MINIAPP_PUBLISHED_CHANNEL_ID || "2010864854").trim();
}

export function normalizeLineEnvironment(value = "") {
  const normalized = String(value || "").trim().toLowerCase();
  if (["developing", "development", "dev"].includes(normalized)) return "developing";
  if (normalized === "review") return "review";
  return "published";
}

export function parseCookieHeader(header = "") {
  const result = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function normalizeModelProfilePatch(input = {}) {
  const patch = {};
  const errors = [];

  if (Object.prototype.hasOwnProperty.call(input, "height_cm")) {
    const value = Number(input.height_cm);
    if (!Number.isFinite(value) || value < 130 || value > 230) errors.push("height_cm_invalid");
    else patch.height_cm = Math.round(value);
  }

  if (Object.prototype.hasOwnProperty.call(input, "weight_kg")) {
    const value = Number(input.weight_kg);
    if (!Number.isFinite(value) || value < 35 || value > 200) errors.push("weight_kg_invalid");
    else patch.weight_kg = Math.round(value);
  }

  if (Object.prototype.hasOwnProperty.call(input, "languages")) {
    if (!Array.isArray(input.languages)) errors.push("languages_invalid");
    else {
      const languages = unique(input.languages.map((value) => clean(value).toLowerCase()).filter(Boolean));
      if (languages.some((value) => !MODEL_LANGUAGE_ALLOWLIST.has(value))) errors.push("languages_invalid");
      else patch.languages = languages;
    }
  }

  if (Object.prototype.hasOwnProperty.call(input, "skills_summary")) {
    const value = clean(input.skills_summary);
    if (value.length > 1200) errors.push("skills_summary_too_long");
    else patch.skills_summary = value;
  }

  if (Object.prototype.hasOwnProperty.call(input, "experience_summary")) {
    const value = clean(input.experience_summary);
    if (value.length > 1600) errors.push("experience_summary_too_long");
    else patch.experience_summary = value;
  }

  if (Object.prototype.hasOwnProperty.call(input, "available_now")) {
    if (typeof input.available_now !== "boolean") errors.push("available_now_invalid");
    else patch.available_now = input.available_now;
  }

  if (Object.prototype.hasOwnProperty.call(input, "availability_status")) {
    const value = clean(input.availability_status).toLowerCase();
    if (!MODEL_AVAILABILITY_ALLOWLIST.has(value)) errors.push("availability_status_invalid");
    else patch.availability_status = value;
  }

  if (patch.availability_status && patch.availability_status !== "available") patch.available_now = false;
  return { ok: errors.length === 0, patch, errors };
}

export function hasMismatchedDeclaredContentLength(value, expectedSize) {
  // Workers and intermediaries may omit Content-Length for a streamed PUT.
  // Treat only an explicit, well-formed declaration as an early check; the
  // request body byte count below remains the authoritative size validation.
  if (value == null || String(value).trim() === "") return false;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return true;
  const declaredLength = Number(text);
  return !Number.isSafeInteger(declaredLength) || declaredLength !== expectedSize;
}

export function normalizeModelMediaType(value = "") {
  const normalized = clean(value).toLowerCase();
  return MODEL_MEDIA_UPLOAD_TYPES.has(normalized) ? normalized : "";
}

export function normalizeModelMediaUploadSpec(mediaTypeValue = "", mimeValue = "", sizeValue = 0) {
  const mediaType = normalizeModelMediaType(mediaTypeValue);
  if (!mediaType) return { ok: false, error: "media_type_invalid" };

  const mime = clean(mimeValue).toLowerCase();
  const size = Number(sizeValue || 0);
  const isVideo = MODEL_VIDEO_MIME_ALLOWLIST.has(mime);
  const isImage = MODEL_IMAGE_MIME_ALLOWLIST.has(mime);

  if (mediaType === "intro_video") {
    if (!isVideo) return { ok: false, error: "file_type_not_allowed" };
    if (!Number.isFinite(size) || size <= 0 || size > MAX_VIDEO_MEDIA_BYTES) {
      return { ok: false, error: "file_size_invalid", max_bytes: MAX_VIDEO_MEDIA_BYTES };
    }
    return {
      ok: true,
      kind: "video",
      mediaType,
      mime,
      size,
      maxBytes: MAX_VIDEO_MEDIA_BYTES,
      ext: mediaExtension(mime),
      assetRole: "intro_video_candidate",
    };
  }

  if (!isImage) return { ok: false, error: "file_type_not_allowed" };
  if (!Number.isFinite(size) || size <= 0 || size > MAX_IMAGE_MEDIA_BYTES) {
    return { ok: false, error: "file_size_invalid", max_bytes: MAX_IMAGE_MEDIA_BYTES };
  }
  return {
    ok: true,
    kind: "image",
    mediaType,
    mime,
    size,
    maxBytes: MAX_IMAGE_MEDIA_BYTES,
    ext: mediaExtension(mime),
    assetRole: mediaType === "profile_photo" ? "profile_candidate" : "gallery_candidate",
  };
}

export function modelMediaPolicy(fields = {}) {
  const mediaType = normalizeWord(fields.media_type);
  const role = normalizeWord(fields.asset_role);
  const visibility = normalizeWord(fields.media_visibility);

  if (MODEL_MEDIA_PER_APPROVAL_TYPES.has(mediaType)) {
    return { self_managed: false, requires_per_approval: true, policy: "per_approved_private" };
  }

  if (/private|flash|sensitive/.test(role)) {
    return { self_managed: false, requires_per_approval: true, policy: "per_approved_private" };
  }

  if (
    MODEL_MEDIA_PUBLIC_SELF_MANAGED_TYPES.has(mediaType) &&
    ["private", "private_candidate", "private_active", "flash", "flash_preview"].includes(visibility)
  ) {
    return { self_managed: false, requires_per_approval: true, policy: "per_approved_private" };
  }

  if (MODEL_MEDIA_PUBLIC_SELF_MANAGED_TYPES.has(mediaType)) {
    // #597 stored ordinary public candidates as private_pending_review. The new
    // owner policy supersedes that legacy staging marker for these public types.
    return { self_managed: true, requires_per_approval: false, policy: "model_self_managed_public" };
  }

  return { self_managed: false, requires_per_approval: true, policy: "per_approved_private" };
}

export function isApprovedPublicModelMedia(fields = {}) {
  return fields.public_safe === true && ["approved", "active", "published"].includes(normalizeWord(fields.review_status));
}

export function isApprovedCoverMedia(fields = {}) {
  return fields.public_safe === true && ["approved", "published"].includes(normalizeWord(fields.review_status));
}

export function normalizeEtaMinutes(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 240 ? number : 0;
}

function isModelLiffPath(path) {
  return path === EXCHANGE_PATH || path === CURRENT_PATH || path === ACTION_PATH || path === PROFILE_PATH || path === TELEGRAM_BIND_PATH || path === MEDIA_PATH || path === MEDIA_UPLOAD_PATH || path === MEDIA_UPLOAD_URL_PATH || path === MY_CARD_REQUEST_PATH || path.startsWith(`${MEDIA_PATH}/`);
}

async function handleExchange(request, env, ctx) {
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const body = await request.json().catch(() => ({}));
  const idToken = String(body?.idToken || body?.id_token || "").trim();
  const environment = normalizeLineEnvironment(body?.environment);
  const intent = clean(body?.intent || body?.entry_intent).toLowerCase();
  const jobId = clean(body?.job_id || body?.jobId);
  if (!idToken) return json({ ok: false, error: "id_token_required" }, 400, request, env);

  const channelId = resolveLineChannelId(env, environment);
  const lineIdentity = await verifyLineIdToken(idToken, channelId);
  if (!lineIdentity.ok) return json({ ok: false, error: lineIdentity.error }, lineIdentity.status, request, env);

  const model = await findModelByLineUserId(env, lineIdentity.profile.sub);
  if (!model.ok) {
    if (model.error === "model_not_linked" && intent === "job_board") {
      return json({
        ok: false,
        state: "identity_review_required",
        error: "model_not_linked",
        intent: "job_board",
        ...(jobId ? { job_id: jobId } : {}),
      }, 202, request, env);
    }
    return json({ ok: false, error: model.error }, model.status, request, env);
  }

  const sessionResult = await findActiveSessionForModel(env, model.record);
  if (!sessionResult.ok && sessionResult.status !== 404) {
    return json({ ok: false, error: sessionResult.error }, sessionResult.status, request, env);
  }
  const session = sessionResult.ok ? sessionResult : null;

  const ttlSeconds = clampInt(env.MODEL_LIFF_SESSION_TTL_SECONDS, 300, 28800, 3600);
  const expiresAtSeconds = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = {
    kind: "model_session",
    role: "model",
    session_id: session?.sessionId || undefined,
    payment_ref: session?.paymentRef || undefined,
    model_record_id: model.record.id,
    model_name: model.displayName,
    line_user_id: lineIdentity.profile.sub,
    line_environment: environment,
    exp: expiresAtSeconds,
  };
  const token = await signPayload(payload, env);
  if (!token) return json({ ok: false, error: "signing_not_ready" }, 503, request, env);

  const response = json({
    ok: true,
    environment,
    expires_at: new Date(expiresAtSeconds * 1000).toISOString(),
    model: {
      id: model.record.id,
      code: model.code,
      display_name: model.displayName,
    },
    session: session ? {
      session_id: session.sessionId,
      state: session.state,
    } : null,
  }, 200, request, env);
  response.headers.append("set-cookie", serializeSessionCookie(token, ttlSeconds, request, env));
  if (intent !== "job_board") {
    const push = maybeSendModelTelegramBindLink(env, {
      model_record_id: model.record.id,
      line_user_id: lineIdentity.profile.sub,
      display_name: model.displayName,
      fields: model.record.fields || {},
    });
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(push);
  }
  return response;
}

async function handleProfileRead(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);

  const model = await airtableGetRecord(env, modelsTable(env), auth.payload.model_record_id);
  if (!model.ok) return json({ ok: false, error: model.status === 404 ? "model_not_found" : "model_lookup_unavailable" }, model.status, request, env);
  if (!isActiveModel(model.record.fields || {}, env)) return json({ ok: false, error: "model_not_active" }, 403, request, env);

  const profile = safeModelProfile(model.record);
  await attachDashboardMedia(env, profile);
  return json({ ok: true, model: profile }, 200, request, env);
}

async function handleTelegramBind(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
  const result = await issueModelTelegramBind(env, { model_record_id: auth.payload.model_record_id });
  return json(result, result.ok ? 200 : result.status || 400, request, env);
}

async function handleProfileUpdate(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ ok: false, error: "invalid_json" }, 400, request, env);
  const normalized = normalizeModelProfilePatch(body);
  if (!normalized.ok) return json({ ok: false, error: "validation_failed", fields: normalized.errors }, 400, request, env);
  if (!Object.keys(normalized.patch).length) return json({ ok: false, error: "no_supported_fields" }, 400, request, env);

  const beforeResult = await airtableGetRecord(env, modelsTable(env), auth.payload.model_record_id);
  if (!beforeResult.ok) {
    return json({ ok: false, error: beforeResult.status === 404 ? "model_not_found" : "model_lookup_unavailable" }, beforeResult.status || 503, request, env);
  }
  const beforeProfile = safeModelProfile(beforeResult.record);
  const changedFields = Object.entries(normalized.patch)
    .filter(([field, value]) => !reviewValuesEqual(beforeProfile[field], value))
    .map(([field, value]) => ({ field, before: reviewSafeValue(beforeProfile[field]), after: reviewSafeValue(value) }));

  if (!changedFields.length) {
    await attachDashboardMedia(env, beforeProfile);
    return json({ ok: true, model: beforeProfile, unchanged: true, review_required: false }, 200, request, env);
  }

  const review = await createModelSelfServiceReview(env, auth.payload.model_record_id, beforeProfile, normalized.patch, changedFields);
  if (!review.ok) {
    return json({ ok: false, error: "profile_review_queue_unavailable" }, review.status || 503, request, env);
  }

  const updated = await airtableUpdateRecord(env, modelsTable(env), auth.payload.model_record_id, normalized.patch, true);
  if (!updated.ok) {
    if (review.record?.id) {
      await airtableUpdateRecord(env, modelReviewTable(env), review.record.id, {
        request_status: "write_failed",
        decision_note: "Model profile update failed after review intake.",
      }, false).catch(() => null);
    }
    return json({ ok: false, error: "profile_update_failed" }, updated.status, request, env);
  }
  const profile = safeModelProfile(updated.record);
  await attachDashboardMedia(env, profile);

  let availabilitySnapshot = null;
  const availabilityChanged = changedFields.some((item) =>
    item.field === "available_now" || item.field === "availability_status"
  );
  if (availabilityChanged) {
    const modelKey = firstText(updated.record?.fields || {}, ["unique_key", "model_lookup_key", "model_code"]);
    if (modelKey) {
      const snapshotResult = await writeSigilAvailabilitySnapshot(env, {
        model_key: modelKey,
        availability_state: availabilityStateFromModelProfile(profile),
      }, {
        model_key: modelKey,
        source: "model_app",
        confidence: "model_confirmed",
      });
      availabilitySnapshot = snapshotResult.ok
        ? { ok: true, ...snapshotResult.receipt }
        : { ok: false, error: snapshotResult.error || "availability_snapshot_unavailable" };
    } else {
      availabilitySnapshot = { ok: false, error: "canonical_model_key_missing" };
    }
  }

  return json({
    ok: true,
    model: profile,
    review_required: true,
    review_request: {
      request_id: review.requestId,
      request_status: "pending_review",
      requested_at: review.requestedAt,
    },
    ...(availabilitySnapshot ? { availability_snapshot: availabilitySnapshot } : {}),
  }, 200, request, env);
}

async function createModelSelfServiceReview(env, modelRecordId, beforeProfile, patch, changedFields) {
  const requestedAt = new Date().toISOString();
  const requestId = `model_update_${crypto.randomUUID().replace(/-/g, "")}`;
  const nextAvailability = {
    available_now: Object.prototype.hasOwnProperty.call(patch, "available_now") ? Boolean(patch.available_now) : Boolean(beforeProfile.available_now),
    availability_status: Object.prototype.hasOwnProperty.call(patch, "availability_status")
      ? clean(patch.availability_status)
      : clean(beforeProfile.availability_status) || "busy",
  };
  const payload = {
    version: 1,
    source: "mmd_model_dashboard",
    changed_fields: changedFields,
    availability: nextAvailability,
  };
  const created = await airtableCreateRecord(env, modelReviewTable(env), {
    request_id: requestId,
    Model: [modelRecordId],
    request_type: "model_self_service_update",
    request_status: "pending_review",
    requested_by: "model_self_service",
    requested_at: requestedAt,
    payload_json: JSON.stringify(payload),
  }, false);
  return { ...created, requestId, requestedAt };
}

function modelReviewTable(env) {
  return clean(env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || "MMD — Model Review Requests");
}

function reviewSafeValue(value) {
  if (Array.isArray(value)) return value.map((item) => clean(item)).filter(Boolean);
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return clean(value);
}

function reviewValuesEqual(left, right) {
  return JSON.stringify(reviewSafeValue(left)) === JSON.stringify(reviewSafeValue(right));
}

async function handleMyCardRequestList(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;

  const result = await listMyCardRequests(env, auth.payload.model_record_id);
  if (!result.ok) {
    return json({ ok: false, error: "my_card_request_lookup_unavailable" }, result.status || 503, request, env);
  }

  const requests = result.records
    .slice()
    .sort((left, right) => Date.parse(clean(right?.fields?.created_at)) - Date.parse(clean(left?.fields?.created_at)))
    .map((record) => safeMyCardRequest(record))
    .filter((record) => Boolean(record.request_id));

  return json({ ok: true, requests }, 200, request, env);
}

async function handleMyCardRequestCreate(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const body = await request.json().catch(() => null);
  const input = normalizeMyCardRequestInput(body);
  if (!input.ok) return json({ ok: false, error: input.error }, 400, request, env);

  const model = await airtableGetRecord(env, modelsTable(env), auth.payload.model_record_id);
  if (!model.ok) {
    return json({ ok: false, error: model.status === 404 ? "model_not_found" : "model_lookup_unavailable" }, model.status || 503, request, env);
  }
  if (!isActiveModel(model.record.fields || {}, env)) {
    return json({ ok: false, error: "model_not_active" }, 403, request, env);
  }

  const profile = safeModelProfile(model.record);
  const missing = myCardMissingProfileFields(profile);
  if (missing.length) {
    return json({ ok: false, error: "profile_incomplete", fields: missing }, 422, request, env);
  }

  const existing = await findMyCardRequestByKey(env, auth.payload.model_record_id, input.idempotency_key);
  if (!existing.ok) {
    return json({ ok: false, error: "my_card_request_lookup_unavailable" }, existing.status || 503, request, env);
  }
  if (existing.record) {
    return json({ ok: true, request: safeMyCardRequest(existing.record), idempotent: true }, 200, request, env);
  }

  const media = await findOwnedMedia(env, auth.payload.model_record_id, input.media_id);
  if (!media.ok) {
    return json({ ok: false, error: media.error || "media_not_found" }, media.status || 404, request, env);
  }
  if (!isMyCardSelectableMedia(media.record.fields || {})) {
    return json({ ok: false, error: "media_not_eligible" }, 403, request, env);
  }

  const now = new Date().toISOString();
  const mediaFields = media.record.fields || {};
  const payload = {
    version: "my_card_request_v2",
    model_record_id: auth.payload.model_record_id,
    model: {
      working_name: profile.working_name,
      height_cm: profile.height_cm,
      weight_kg: profile.weight_kg,
    },
    selected_media: {
      media_id: input.media_id,
      media_type: normalizeWord(mediaFields.media_type),
      asset_role: clean(mediaFields.asset_role),
      object_key: firstText(mediaFields, ["private_original_key"]),
    },
    model_template: input.template_id ? {
      id: input.template_id,
      label: myCardTemplateLabel(input.template_id),
      source: "model_selected",
      selected_at: now,
    } : null,
    requested_at: now,
  };
  const created = await airtableCreateRecord(env, myCardIntakeTable(env), {
    studio_intake_id: `my_card_${crypto.randomUUID()}`,
    source: MY_CARD_SOURCE,
    intent: MY_CARD_INTENT,
    model_name: profile.working_name,
    internal_code: "",
    source_owner: `model:${auth.payload.model_record_id}`,
    category_path: "MMD MODEL / My Card",
    field: "",
    run_number: "",
    layer: "",
    template_hint: input.template_id || "",
    direction: "",
    checklist_json: JSON.stringify({
      model_submitted: true,
      profile_verified_at_request: true,
      public_media_only: true,
      model_template_selected: Boolean(input.template_id),
    }),
    payload_json: JSON.stringify(payload),
    status: MY_CARD_PENDING_STATUS,
    created_by: "model_liff",
    created_at: now,
    idempotency_key: input.idempotency_key,
  }, true);

  if (!created.ok || !created.record) {
    return json({ ok: false, error: "my_card_request_create_failed" }, created.status || 503, request, env);
  }

  return json({ ok: true, request: safeMyCardRequest(created.record) }, 201, request, env);
}

function myCardTemplateLabel(templateId) {
  return MY_CARD_TEMPLATE_LABELS[normalizeMyCardTemplateId(templateId)] || "";
}

function normalizeMyCardTemplateId(templateId) {
  const normalized = clean(templateId);
  return MY_CARD_TEMPLATE_ALIASES[normalized] || normalized;
}

export function normalizeMyCardRequestInput(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "invalid_json" };
  }
  const mediaId = clean(input.media_id || input.mediaId);
  const idempotencyKey = clean(input.idempotency_key || input.idempotencyKey);
  const templateId = normalizeMyCardTemplateId(
    input.template_id || input.templateId || input.template_preference || input.templatePreference,
  );
  if (!/^media_[A-Za-z0-9-]{8,160}$/.test(mediaId)) {
    return { ok: false, error: "media_id_invalid" };
  }
  if (!/^[A-Za-z0-9._:-]{12,200}$/.test(idempotencyKey)) {
    return { ok: false, error: "idempotency_key_invalid" };
  }
  if (templateId && !MY_CARD_TEMPLATE_IDS.has(templateId)) {
    return { ok: false, error: "template_id_invalid" };
  }
  return { ok: true, media_id: mediaId, idempotency_key: idempotencyKey, template_id: templateId };
}

export function isMyCardSelectableMedia(fields = {}) {
  const policy = modelMediaPolicy(fields);
  const mediaType = normalizeWord(fields.media_type);
  const status = normalizeWord(fields.review_status || "active");
  const hasSource = Boolean(firstText(fields, ["private_original_key"]));
  return (
    policy.self_managed === true &&
    policy.requires_per_approval === false &&
    MY_CARD_SELECTABLE_MEDIA_TYPES.has(mediaType) &&
    ["approved", "published"].includes(status) &&
    isApprovedCoverMedia(fields) &&
    hasSource
  );
}

function myCardMissingProfileFields(profile) {
  const missing = [];
  if (!clean(profile?.working_name)) missing.push("working_name");
  if (!(Number(profile?.height_cm) > 0)) missing.push("height_cm");
  if (!(Number(profile?.weight_kg) > 0)) missing.push("weight_kg");
  return missing;
}

function myCardIntakeTable(env) {
  return clean(env.AIRTABLE_TABLE_STUDIO_INTAKE || env.AIRTABLE_TABLE_STUDIO_INTAKE_ID || MY_CARD_INTAKE_TABLE_DEFAULT);
}

async function listMyCardRequests(env, modelRecordId) {
  const owner = `model:${clean(modelRecordId)}`;
  const formula = `AND({source}="${MY_CARD_SOURCE}",{source_owner}="${escapeFormula(owner)}")`;
  return airtableList(env, myCardIntakeTable(env), formula, 50);
}

async function findMyCardRequestByKey(env, modelRecordId, idempotencyKey) {
  const owner = `model:${clean(modelRecordId)}`;
  const formula = `AND({source}="${MY_CARD_SOURCE}",{source_owner}="${escapeFormula(owner)}",{idempotency_key}="${escapeFormula(idempotencyKey)}")`;
  const result = await airtableList(env, myCardIntakeTable(env), formula, 2);
  if (!result.ok) return result;
  return { ok: true, status: 200, record: result.records.length ? result.records[0] : null };
}

function safeMyCardRequest(record) {
  const fields = record?.fields || {};
  const payload = parseMyCardPayload(fields.payload_json);
  const model = payload.model || {};
  const media = payload.selected_media || {};
  const template = payload.model_template || {};
  const templateId = normalizeMyCardTemplateId(template.id || fields.template_hint);
  return {
    request_id: clean(record?.id),
    status: clean(fields.status) || MY_CARD_PENDING_STATUS,
    submitted_at: clean(fields.created_at) || clean(payload.requested_at),
    model_name: clean(model.working_name) || clean(fields.model_name),
    height_cm: finiteOrNull(model.height_cm),
    weight_kg: finiteOrNull(model.weight_kg),
    media_id: clean(media.media_id),
    media_type: clean(media.media_type),
    template_id: templateId,
    template_label: clean(template.label) || myCardTemplateLabel(templateId),
  };
}

function parseMyCardPayload(value) {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function mediaAccess(env, auth, request, lane) {
  const id = auth.payload.model_record_id;
  try {
    const model = await airtableGetRecord(env, modelsTable(env), id);
    if (!model.ok) throw new Error("model_lookup_failed");
    const active = isActiveModel(model.record.fields || {}, env);
    const lanes = active ? await approvedMediaLanes(env, id) : [];
    if (active && !lane && !lanes.length && await perDevicePreview(auth.payload)) {
      return { lanes: [], devicePreview: true };
    }
    if (lane && !lanes.includes(lane)) return { denial: json({ ok: false, error: "media_unavailable" }, 403, request, env) };
    return { lanes };
  } catch {
    return { denial: json({ ok: false, error: "media_lookup_unavailable" }, 503, request, env) };
  }
}

async function handleMediaList(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request);
  if (access.denial) return access.denial;
  if (!access.lanes.length) return json({
    ok: true, media: [], lanes: [], ...(access.devicePreview ? { device_preview: true } : {}),
  }, 200, request, env);

  const result = await listOwnedMedia(env, auth.payload.model_record_id);
  if (!result.ok) return json({ ok: false, error: "media_lookup_unavailable" }, 503, request, env);
  const media = result.records
    .filter(({ fields }) => mediaVisible(fields, access.lanes, modelMediaPolicy(fields)))
    .sort((a, b) => Date.parse(clean(b?.fields?.uploaded_at)) - Date.parse(clean(a?.fields?.uploaded_at)))
    .map((record) => safeMediaRecord(record));
  return json({ ok: true, media, lanes: access.lanes }, 200, request, env);
}

export async function modelMediaCapacity(env, modelRecordId, kind) {
  const result = await listOwnedMedia(env, modelRecordId);
  if (!result.ok) return { ok: false, error: "media_lookup_unavailable", status: 503 };
  const retained = result.records.filter((record) => {
    const status = normalizeWord(record?.fields?.review_status);
    return modelMediaPolicy(record?.fields || {}).self_managed
      && !["rejected", "deleted", "archived"].includes(status);
  });
  const photos = retained.filter((record) => normalizeWord(record?.fields?.media_type) !== "intro_video").length;
  const clips = retained.filter((record) => normalizeWord(record?.fields?.media_type) === "intro_video").length;
  const refs = retained
    .filter((record) => kind === "video" ? normalizeWord(record?.fields?.media_type) === "intro_video" : normalizeWord(record?.fields?.media_type) !== "intro_video")
    .map((record) => clean(record?.fields?.media_id))
    .filter(Boolean);
  if (kind === "image" && photos >= MAX_MODEL_PHOTOS) return { ok: false, error: "photo_limit_reached", status: 409, max_files: MAX_MODEL_PHOTOS, refs };
  if (kind === "video" && clips >= MAX_MODEL_CLIPS) return { ok: false, error: "clip_limit_reached", status: 409, max_files: MAX_MODEL_CLIPS, refs };
  return { ok: true, photos, clips, refs };
}

function safeModelMediaFileName(value, fallback) {
  const name = clean(value, 180).replace(/[\u0000-\u001f\u007f/\\]/g, "_");
  return name && name !== "." && name !== ".." ? name : fallback;
}

function validModelMediaBytes(bytes, mime) {
  const ascii = (start, end) => String.fromCharCode(...bytes.slice(start, end));
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return bytes.length >= 8 && [...bytes.slice(0, 8)].join(",") === "137,80,78,71,13,10,26,10";
  if (mime === "image/webp") return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (["image/heic", "image/heif", "video/mp4", "video/quicktime"].includes(mime)) return bytes.length >= 16 && ascii(4, 8) === "ftyp";
  if (mime === "video/webm") return bytes.length >= 4 && [...bytes.slice(0, 4)].join(",") === "26,69,223,163";
  return false;
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

export async function registerPendingPublicMedia(env, input) {
  // Model-selected public gallery photos are visible after a verified upload.
  // Profile/cover photos and clips retain the Studio review flow.
  const gallery = input.mediaType === "public_gallery";
  const mediaFields = {
    media_id: input.mediaId,
    Model: [input.modelRecordId],
    media_type: input.mediaType,
    media_visibility: "public_candidate",
    asset_role: input.assetRole,
    review_status: gallery ? "active" : "pending_review",
    public_safe: gallery,
    private_safe: false,
    flash_safe: false,
    teaser_safe: false,
    file_name: input.fileName,
    file_type: input.mime,
    file_size_bytes: input.size,
    r2_bucket: "mmd-models",
    private_original_key: input.objectKey,
    uploaded_at: input.uploadedAt,
  };
  const created = await airtableCreateRecord(env, mediaTable(env), mediaFields, true);
  if (!created.ok) return { ok: false, status: created.status, error: "media_registry_write_failed" };
  if (gallery) return { ok: true, record: created.record };
  const review = await airtableCreateRecord(env, clean(env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || "MMD — Model Review Requests"), {
    request_id: `model_upload_${input.mediaId}`,
    Model: [input.modelRecordId],
    request_type: "media",
    request_status: "pending_review",
    requested_by: `model:${input.modelRecordId}`,
    requested_at: input.uploadedAt,
    linked_media_assets: [created.record.id],
    payload_json: JSON.stringify({ media_id: input.mediaId, media_type: input.mediaType, source: "mmd_app_mobile_upload", public_candidate: true }),
  }, true);
  if (!review.ok) {
    await airtableDeleteRecord(env, mediaTable(env), created.record.id).catch(() => {});
    return { ok: false, status: review.status, error: "media_review_queue_write_failed" };
  }
  return { ok: true, record: created.record };
}

async function handleMediaUploadUrl(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
  if (!env.MMD_MODEL_ASSETS?.put) return json({ ok: false, error: "media_storage_unavailable" }, 503, request, env);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_json" }, 400, request, env);
  const spec = normalizeModelMediaUploadSpec(body.media_type, body.content_type, body.file_size_bytes);
  if (!spec.ok) {
    const status = spec.error === "file_type_not_allowed" ? 415 : spec.error === "file_size_invalid" ? 413 : 400;
    return json({ ok: false, error: spec.error, ...(spec.max_bytes ? { max_bytes: spec.max_bytes } : {}) }, status, request, env);
  }
  const mediaId = `media_${crypto.randomUUID().replace(/-/g, "")}`;
  const capacity = await modelMediaCapacity(env, auth.payload.model_record_id, spec.kind);
  if (!capacity.ok) return json({ ok: false, error: capacity.error, max_files: capacity.max_files }, capacity.status, request, env);
  const slotInput = { model_record_id: auth.payload.model_record_id, lane: "public", kind: spec.kind === "video" ? "clip" : "photo", upload_ref: mediaId, authoritative_refs: capacity.refs };
  const claimed = await claimModelMediaSlot(env, slotInput);
  if (!claimed.ok) return json({ ok: false, error: claimed.error, max_files: claimed.max_files }, claimed.status || 503, request, env);
  const fileName = safeModelMediaFileName(body.file_name, `${mediaId}.${spec.ext}`);
  const expires = Math.floor(Date.now() / 1000) + MODEL_MEDIA_UPLOAD_TTL_SECONDS;
  const authorization = await signPayload({
    purpose: "model_media_upload_v1",
    model_record_id: auth.payload.model_record_id,
    media_id: mediaId,
    media_type: spec.mediaType,
    kind: spec.kind,
    mime: spec.mime,
    size: spec.size,
    ext: spec.ext,
    asset_role: spec.assetRole,
    file_name: fileName,
    expires,
  }, env);
  if (!authorization) {
    await releaseModelMediaSlot(env, slotInput).catch(() => {});
    return json({ ok: false, error: "upload_authorization_unavailable" }, 503, request, env);
  }
  const uploadUrl = new URL(MEDIA_UPLOAD_URL_PATH, request.url);
  uploadUrl.searchParams.set("authorization", authorization);
  return json({
    ok: true,
    media_id: mediaId,
    upload_url: uploadUrl.toString(),
    upload_method: "PUT",
    required_headers: { "content-type": spec.mime },
    expires_at: new Date(expires * 1000).toISOString(),
    review_required: spec.mediaType !== "public_gallery",
  }, 200, request, env);
}

async function verifyMediaUploadAuthorization(token, env) {
  const [encoded, suppliedSignature, extra] = clean(token, 12000).split(".");
  const secret = clean(env.MODEL_SESSION_SIGNING_SECRET || env.CONFIRM_KEY || env.INTERNAL_TOKEN);
  if (!encoded || !suppliedSignature || extra || !secret) return null;
  const expected = await hmacHex(encoded, secret);
  if (!constantTimeEqual(expected, suppliedSignature)) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(encoded));
    if (payload?.purpose !== "model_media_upload_v1" || !Number.isInteger(payload.expires) || payload.expires < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

async function handleAuthorizedMediaUpload(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
  if (!env.MMD_MODEL_ASSETS?.put || !env.MMD_MODEL_ASSETS?.head) return json({ ok: false, error: "media_storage_unavailable" }, 503, request, env);
  const payload = await verifyMediaUploadAuthorization(new URL(request.url).searchParams.get("authorization"), env);
  if (!payload || payload.model_record_id !== auth.payload.model_record_id) return json({ ok: false, error: "invalid_upload_authorization" }, 403, request, env);
  const spec = normalizeModelMediaUploadSpec(payload.media_type, payload.mime, payload.size);
  if (!spec.ok || spec.kind !== payload.kind || spec.ext !== payload.ext || spec.assetRole !== payload.asset_role || !/^media_[a-f0-9]{32}$/.test(payload.media_id)) {
    return json({ ok: false, error: "invalid_upload_authorization" }, 403, request, env);
  }
  if (clean(request.headers.get("content-type")).toLowerCase() !== spec.mime) return json({ ok: false, error: "upload_metadata_mismatch" }, 400, request, env);
  const declaredLength = request.headers.get("content-length");
  if (hasMismatchedDeclaredContentLength(declaredLength, spec.size)) return json({ ok: false, error: "upload_size_mismatch" }, 400, request, env);
  const capacity = await modelMediaCapacity(env, auth.payload.model_record_id, spec.kind);
  if (capacity.error === "media_lookup_unavailable") return json({ ok: false, error: capacity.error }, capacity.status, request, env);
  const slotInput = { model_record_id: auth.payload.model_record_id, lane: "public", kind: spec.kind === "video" ? "clip" : "photo", upload_ref: payload.media_id, authoritative_refs: capacity.refs };
  const claimed = await claimModelMediaSlot(env, slotInput);
  if (!claimed.ok) return json({ ok: false, error: claimed.error, max_files: claimed.max_files }, claimed.status || 503, request, env);
  const existing = await findOwnedMedia(env, auth.payload.model_record_id, payload.media_id);
  if (existing.ok) {
    const committed = await commitModelMediaSlot(env, slotInput);
    if (!committed.ok) return json({ ok: false, error: committed.error }, committed.status || 503, request, env);
    return json({ ok: true, media: safeMediaRecord(existing.record), duplicate: true, review_required: spec.mediaType !== "public_gallery" }, 200, request, env);
  }
  if (existing.status !== 404) return json({ ok: false, error: existing.error }, existing.status, request, env);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== spec.size) return json({ ok: false, error: "upload_size_mismatch" }, 400, request, env);
  if (!validModelMediaBytes(bytes, spec.mime)) return json({ ok: false, error: "media_content_type_mismatch" }, 415, request, env);
  const sha256 = await sha256Hex(bytes);
  const objectKey = `models/${auth.payload.model_record_id}/${spec.mediaType}/${payload.media_id}.${spec.ext}`;
  const present = await env.MMD_MODEL_ASSETS.head(objectKey).catch(() => null);
  if (present) {
    if (present.size !== spec.size || present.httpMetadata?.contentType !== spec.mime || present.customMetadata?.media_id !== payload.media_id || present.customMetadata?.model_record_id !== auth.payload.model_record_id || present.customMetadata?.sha256 !== sha256) {
      return json({ ok: false, error: "media_storage_conflict" }, 409, request, env);
    }
  } else {
    const stored = await env.MMD_MODEL_ASSETS.put(objectKey, bytes, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: spec.mime, cacheControl: "private, no-store" },
      customMetadata: { media_id: payload.media_id, model_record_id: auth.payload.model_record_id, media_type: spec.mediaType, policy: spec.mediaType === "public_gallery" ? "model_public_gallery" : "pending_public_review", sha256 },
    }).catch(() => null);
    if (!stored) return json({ ok: false, error: "media_storage_write_failed" }, 503, request, env);
  }
  const registered = await registerPendingPublicMedia(env, {
    mediaId: payload.media_id,
    modelRecordId: auth.payload.model_record_id,
    mediaType: spec.mediaType,
    assetRole: spec.assetRole,
    fileName: safeModelMediaFileName(payload.file_name, `${payload.media_id}.${spec.ext}`),
    mime: spec.mime,
    size: spec.size,
    objectKey,
    uploadedAt: new Date().toISOString(),
  });
  if (!registered.ok) {
    await env.MMD_MODEL_ASSETS.delete(objectKey).catch(() => {});
    await releaseModelMediaSlot(env, slotInput).catch(() => {});
    return json({ ok: false, error: registered.error }, registered.status || 503, request, env);
  }
  const committed = await commitModelMediaSlot(env, slotInput);
  if (!committed.ok) return json({ ok: false, error: committed.error }, committed.status || 503, request, env);
  return json({ ok: true, media: safeMediaRecord(registered.record), review_required: spec.mediaType !== "public_gallery" }, 201, request, env);
}

async function handleMediaUpload(request, env) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);
  if (!env.MMD_MODEL_ASSETS || typeof env.MMD_MODEL_ASSETS.put !== "function") {
    return json({ ok: false, error: "media_storage_unavailable" }, 503, request, env);
  }

  const contentType = clean(request.headers.get("content-type"));
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return json({ ok: false, error: "multipart_required" }, 415, request, env);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: "invalid_multipart" }, 400, request, env);
  }
  const file = form.get("file");
  const rawMediaType = normalizeWord(form.get("media_type"));
  if (MODEL_MEDIA_PER_APPROVAL_TYPES.has(rawMediaType)) {
    return json({ ok: false, error: "per_approval_required", policy: "per_approved_private" }, 403, request, env);
  }
  if (!file || typeof file !== "object" || typeof file.arrayBuffer !== "function") {
    return json({ ok: false, error: "file_required" }, 400, request, env);
  }

  const spec = normalizeModelMediaUploadSpec(rawMediaType, file.type, file.size);
  if (!spec.ok) {
    const status = spec.error === "file_type_not_allowed" ? 415 : spec.error === "file_size_invalid" ? 413 : 400;
    return json({ ok: false, error: spec.error, ...(spec.max_bytes ? { max_bytes: spec.max_bytes } : {}) }, status, request, env);
  }
  const { mediaType, mime, size, ext, assetRole } = spec;

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== size) return json({ ok: false, error: "upload_size_mismatch" }, 400, request, env);
  if (!validModelMediaBytes(bytes, mime)) return json({ ok: false, error: "media_content_type_mismatch" }, 415, request, env);
  const sha256 = await sha256Hex(bytes);

  const mediaId = `media_${crypto.randomUUID().replace(/-/g, "")}`;
  const capacity = await modelMediaCapacity(env, auth.payload.model_record_id, spec.kind);
  if (!capacity.ok) return json({ ok: false, error: capacity.error, max_files: capacity.max_files }, capacity.status, request, env);
  const slotInput = { model_record_id: auth.payload.model_record_id, lane: "public", kind: spec.kind === "video" ? "clip" : "photo", upload_ref: mediaId, authoritative_refs: capacity.refs };
  const claimed = await claimModelMediaSlot(env, slotInput);
  if (!claimed.ok) return json({ ok: false, error: claimed.error, max_files: claimed.max_files }, claimed.status || 503, request, env);

  const objectKey = `models/${auth.payload.model_record_id}/${mediaType}/${mediaId}.${ext}`;
  const uploadedAt = new Date().toISOString();

  try {
    await env.MMD_MODEL_ASSETS.put(objectKey, bytes, {
      httpMetadata: { contentType: mime, cacheControl: "private, no-store" },
      customMetadata: {
        media_id: mediaId,
        model_record_id: auth.payload.model_record_id,
        media_type: mediaType,
        policy: mediaType === "public_gallery" ? "model_public_gallery" : "pending_public_review",
        sha256,
      },
    });
  } catch {
    await releaseModelMediaSlot(env, slotInput).catch(() => {});
    return json({ ok: false, error: "media_storage_write_failed" }, 503, request, env);
  }

  const registered = await registerPendingPublicMedia(env, {
    mediaId,
    modelRecordId: auth.payload.model_record_id,
    mediaType,
    assetRole,
    fileName: safeModelMediaFileName(file.name, `${mediaId}.${ext}`),
    mime,
    size,
    objectKey,
    uploadedAt,
  });
  if (!registered.ok) {
    await env.MMD_MODEL_ASSETS.delete(objectKey).catch(() => {});
    await releaseModelMediaSlot(env, slotInput).catch(() => {});
    return json({ ok: false, error: registered.error }, registered.status || 503, request, env);
  }
  const committed = await commitModelMediaSlot(env, slotInput);
  if (!committed.ok) return json({ ok: false, error: committed.error }, committed.status || 503, request, env);

  return json({
    ok: true,
    media: safeMediaRecord(registered.record),
    policy: mediaType === "public_gallery" ? "model_public_gallery" : "pending_public_review",
    review_required: mediaType !== "public_gallery",
  }, 201, request, env);
}

async function handleMediaFile(request, env, mediaId) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!env.MMD_MODEL_ASSETS || typeof env.MMD_MODEL_ASSETS.get !== "function") return json({ ok: false, error: "media_storage_unavailable" }, 503, request, env);

  const media = await findOwnedMedia(env, auth.payload.model_record_id, mediaId);
  if (!media.ok) return json({ ok: false, error: media.error }, media.status, request, env);
  if (!modelMediaPolicy(media.record.fields || {}).self_managed) return json({ ok: false, error: "private_media_review_required" }, 403, request, env);
  const key = clean(media.record.fields?.private_original_key);
  if (!key) return json({ ok: false, error: "media_object_missing" }, 404, request, env);

  const object = await env.MMD_MODEL_ASSETS.get(key).catch(() => null);
  if (!object) return json({ ok: false, error: "media_object_missing" }, 404, request, env);
  const headers = corsHeaders(request, env);
  headers.set("content-type", clean(media.record.fields?.file_type) || object.httpMetadata?.contentType || "application/octet-stream");
  headers.set("cache-control", "private, no-store");
  headers.set("content-disposition", "inline");
  return new Response(object.body, { status: 200, headers });
}

async function handleMediaSetMain(request, env, mediaId) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const media = await findOwnedMedia(env, auth.payload.model_record_id, mediaId);
  if (!media.ok) return json({ ok: false, error: media.error }, media.status, request, env);
  const policy = modelMediaPolicy(media.record.fields || {});
  if (!policy.self_managed) return json({ ok: false, error: "per_approval_required", policy: policy.policy }, 403, request, env);
  if (!isApprovedCoverMedia(media.record.fields || {})) {
    return json({ ok: false, error: "media_review_required", review_status: clean(media.record.fields?.review_status) || "pending_review" }, 409, request, env);
  }
  if (normalizeWord(media.record.fields?.media_type) === "intro_video") {
    return json({ ok: false, error: "main_media_requires_image" }, 400, request, env);
  }

  const all = await listOwnedMedia(env, auth.payload.model_record_id);
  if (!all.ok) return json({ ok: false, error: "media_lookup_unavailable" }, 503, request, env);
  for (const record of all.records) {
    if (record.id === media.record.id) continue;
    if (normalizeWord(record.fields?.asset_role) !== "profile_main") continue;
    const otherPolicy = modelMediaPolicy(record.fields || {});
    if (!otherPolicy.self_managed) continue;
    await airtableUpdateRecord(env, mediaTable(env), record.id, {
      asset_role: normalizeWord(record.fields?.media_type) === "profile_photo" ? "profile_candidate" : "gallery_candidate",
    }, true);
  }

  const updated = await airtableUpdateRecord(env, mediaTable(env), media.record.id, {
    asset_role: "profile_main",
    media_visibility: "public_candidate",
  }, true);
  if (!updated.ok) return json({ ok: false, error: "media_registry_write_failed" }, updated.status, request, env);

  const cardGeneration = await enqueuePrimaryCard(env, auth.payload.model_record_id, media.record.id);

  return json({
    ok: true,
    status: clean(updated.record?.fields?.review_status) || "approved",
    media: safeMediaRecord(updated.record),
    policy: "model_self_managed_public",
    review_required: false,
    card_generation: cardGeneration,
  }, 200, request, env);
}

async function handleMediaDelete(request, env, mediaId) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  const access = await mediaAccess(env, auth, request, "public_model");
  if (access.denial) return access.denial;
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const media = await findOwnedMedia(env, auth.payload.model_record_id, mediaId);
  if (!media.ok) return json({ ok: false, error: media.error }, media.status, request, env);
  const policy = modelMediaPolicy(media.record.fields || {});
  if (!policy.self_managed) return json({ ok: false, error: "per_approval_required", policy: policy.policy }, 403, request, env);

  const key = clean(media.record.fields?.private_original_key);
  const deleted = await airtableDeleteRecord(env, mediaTable(env), media.record.id);
  if (!deleted.ok) return json({ ok: false, error: "media_registry_delete_failed" }, deleted.status, request, env);
  if (key && env.MMD_MODEL_ASSETS && typeof env.MMD_MODEL_ASSETS.delete === "function") {
    await env.MMD_MODEL_ASSETS.delete(key).catch(() => {});
  }
  const removed = await removeModelMediaSlot(env, {
    model_record_id: auth.payload.model_record_id,
    lane: "public",
    kind: normalizeWord(media.record.fields?.media_type) === "intro_video" ? "clip" : "photo",
    upload_ref: mediaId,
    authoritative_refs: [],
  });
  return json({ ok: true, media_id: mediaId, policy: "model_self_managed_public", slot_sync: removed.ok ? "complete" : "deferred" }, 200, request, env);
}

async function handleSendEta(request, env, ctx, body) {
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status, request, env);
  if (!isAllowedOrigin(request, env)) return json({ ok: false, error: "origin_not_allowed" }, 403, request, env);

  const etaMinutes = normalizeEtaMinutes(body?.eta_minutes);
  if (!etaMinutes) return json({ ok: false, error: "eta_minutes_invalid", min: 1, max: 240 }, 400, request, env);

  const token = readCookie(request.headers.get("cookie"), COOKIE_NAME);
  const currentUrl = new URL(CURRENT_PATH, request.url);
  currentUrl.searchParams.set("t", token);
  const currentRequest = new Request(currentUrl.toString(), { method: "GET", headers: request.headers });
  const currentResponse = await dashboardWorker.fetch(currentRequest, env, ctx);
  const current = await currentResponse.clone().json().catch(() => ({}));
  if (!currentResponse.ok) return json(current || { ok: false, error: "session_lookup_failed" }, currentResponse.status, request, env);

  const session = current?.session || {};
  const allowed = Array.isArray(session.allowed_actions) ? session.allowed_actions.map(normalizeWord) : [];
  if (!allowed.includes("send_eta")) return json({ ok: false, error: "invalid_transition" }, 409, request, env);
  const sessionId = clean(session.session_id || auth.payload.session_id);
  if (!sessionId) return json({ ok: false, error: "active_session_not_found" }, 404, request, env);
  if (body?.session_id && body.session_id !== sessionId) return json({ ok: false, error: "session_changed" }, 409, request, env);

  if (!env.EVENTS_WORKER || typeof env.EVENTS_WORKER.fetch !== "function") {
    return json({ ok: false, error: "eta_service_not_ready" }, 503, request, env);
  }
  const serviceToken = clean(env.AUTH_SERVICE_ADMIN_TO_EVENTS || env.CONFIRM_KEY);
  if (!serviceToken) return json({ ok: false, error: "eta_service_auth_not_ready" }, 503, request, env);

  const upstream = await env.EVENTS_WORKER.fetch(new Request("https://events-worker.internal/__internal/model/session/eta", {
    method: "POST",
    headers: { "content-type": "application/json", "X-Internal-Token": serviceToken, [ETA_AUTHORITY_HEADER]: declaredEtaAuthority(env) },
    body: JSON.stringify({
      session_id: sessionId,
      eta_minutes: etaMinutes,
      intent_key:body.intent_key,
      expected_eta_updated_at:body.expected_eta_updated_at??null,
      model_record_id: auth.payload.model_record_id,
      source: "model_liff",
    }),
  }));
  const eta = await upstream.json().catch(() => ({}));
  if (!upstream.ok) return json({ ok: false, error: eta.error || "eta_update_failed", detail: eta }, upstream.status, request, env);

  let delivery = { delivered: false, status: "unavailable" };
  try { delivery = await notifyTravelEvent(env, await readTravelSession(env, sessionId), `eta:${eta.eta_updated_at}`, "eta"); } catch {}

  return json({
    ok: true,
    session,
    eta: { owner: "events-worker", eta_minutes: etaMinutes, updated_at: eta.eta_updated_at || null, arrival_at: eta.eta_arrival_at || null, server_now: eta.server_now || null },
    delivery,
  }, 200, request, env);
}

async function attachDashboardMedia(env, profile) {
  const lanes = await approvedMediaLanes(env, profile.id).catch(() => []);
  profile.media_lanes = lanes;
  if (!lanes.includes("public_model")) profile.current_profile_image_url = "";
  else {
    const main = await findOwnedMainMedia(env, profile.id);
    if (main?.media_id) profile.current_profile_image_url = `${MEDIA_PATH}/${encodeURIComponent(main.media_id)}/file`;
  }
  // The legacy shared rate has no verified work type.
  profile.minimum_rate_90m = null;
}

function safeModelProfile(record) {
  const fields = record?.fields || {};
  const attachments = Array.isArray(fields.profile_photo) ? fields.profile_photo : [];
  return {
    id: record?.id || "",
    working_name: firstText(fields, ["working_name", "nickname", "display_name"]),
    height_cm: finiteOrNull(fields.height_cm),
    weight_kg: finiteOrNull(fields.weight_kg),
    languages: arrayText(fields.languages).map((value) => clean(value).toLowerCase()).filter((value) => MODEL_LANGUAGE_ALLOWLIST.has(value)),
    skills_summary: clean(fields.skills_summary),
    experience_summary: clean(fields.experience_summary),
    available_now: Boolean(fields.available_now),
    availability_status: clean(fields.availability_status) || "busy",
    minimum_rate_90m: finiteOrNull(fields.minimum_rate_90m),
    rate_editable: false,
    telegram_connected: telegramConnectedFromFields(fields),
    telegram_verification_status: clean(fields.telegram_verification_status) || "not_connected",
    telegram_username: telegramConnectedFromFields(fields) ? clean(fields.telegram_username).replace(/^@/, "") : "",
    readiness: {
      line_identity_verified: Boolean(clean(fields.line_user_id)),
      telegram_connected: telegramConnectedFromFields(fields),
    },
    current_profile_image_url: safeHttpUrl(fields["Public Image URL"]) || safeAttachmentUrl(attachments[0]),
  };
}

function safeMediaRecord(record) {
  const fields = record?.fields || {};
  const mediaId = firstText(fields, ["media_id"]);
  const policy = modelMediaPolicy(fields);
  const reviewStatus = clean(fields.review_status) || (policy.self_managed ? "active" : "pending_review");
  return {
    media_id: mediaId,
    media_type: clean(fields.media_type),
    asset_role: clean(fields.asset_role),
    review_status: reviewStatus,
    file_name: clean(fields.file_name),
    file_type: clean(fields.file_type),
    file_size_bytes: finiteOrNull(fields.file_size_bytes),
    uploaded_at: clean(fields.uploaded_at),
    preview_url: mediaId && policy.self_managed ? `${MEDIA_PATH}/${encodeURIComponent(mediaId)}/file` : "",
    can_delete: policy.self_managed,
    can_request_main: policy.self_managed && isApprovedCoverMedia(fields) && Boolean(mediaId) && normalizeWord(fields.media_type) !== "intro_video",
    self_managed: policy.self_managed,
    requires_per_approval: policy.requires_per_approval,
    policy: policy.policy,
    main_action: policy.self_managed && isApprovedCoverMedia(fields)
      ? (normalizeWord(fields.media_type) === "intro_video" ? "none" : "set_main")
      : (policy.self_managed ? "await_review" : "request_per_approval"),
  };
}

async function findOwnedMainMedia(env, modelRecordId) {
  const result = await listOwnedMedia(env, modelRecordId);
  if (!result.ok) return null;
  const record = result.records.find(
    (item) =>
      normalizeWord(item?.fields?.asset_role) === "profile_main" &&
      modelMediaPolicy(item.fields || {}).self_managed,
  );
  if (!record) return null;
  return { media_id: firstText(record.fields || {}, ["media_id"]) };
}

export function recordOwnedByCanonicalModel(record, modelRecordId) {
  const expected = clean(modelRecordId);
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(expected)) return false;
  const raw = Array.isArray(record?.fields?.Model) ? record.fields.Model : [];
  const linked = raw
    .map((value) => clean(typeof value === "string" ? value : value?.id))
    .filter(Boolean);
  return linked.length === 1 && linked[0] === expected;
}

async function listOwnedMedia(env, modelRecordId) {
  const expected = clean(modelRecordId);
  if (!/^rec[A-Za-z0-9]{14,24}$/.test(expected)) {
    return { ok: false, status: 400, error: "model_record_id_invalid", records: [] };
  }

  // Airtable formulas stringify linked-record fields using the linked record's
  // primary/display value, not its rec... ID. Never authorize ownership by
  // ARRAYJOIN({Model}). Read the raw linked IDs from the REST payload instead.
  const result = await airtableListAll(env, mediaTable(env), { pageSize: 100, maxRecords: 2000 });
  if (!result.ok) return result;
  return {
    ok: true,
    status: 200,
    records: result.records.filter((record) => recordOwnedByCanonicalModel(record, expected)),
  };
}

async function findOwnedMedia(env, modelRecordId, mediaId) {
  const cleanId = clean(mediaId);
  if (!cleanId || !/^media_[a-zA-Z0-9-]+$/.test(cleanId)) {
    return { ok: false, status: 400, error: "media_id_invalid" };
  }

  // media_id is safe to query server-side because it is a plain text field.
  // Ownership is then checked against raw linked Model record IDs.
  const result = await airtableList(env, mediaTable(env), `{media_id}="${escapeFormula(cleanId)}"`, 2);
  if (!result.ok) return { ok: false, status: 503, error: "media_lookup_unavailable" };
  if (result.records.length !== 1) {
    return {
      ok: false,
      status: result.records.length > 1 ? 409 : 404,
      error: result.records.length > 1 ? "media_registry_conflict" : "media_not_found",
    };
  }
  const record = result.records[0];
  if (!recordOwnedByCanonicalModel(record, modelRecordId)) {
    return { ok: false, status: 404, error: "media_not_found" };
  }
  return { ok: true, status: 200, record };
}

export function parseMediaRoute(path) {
  const prefix = `${MEDIA_PATH}/`;
  if (!path.startsWith(prefix)) return null;
  const rest = path.slice(prefix.length).split("/").filter(Boolean);
  if (rest.length === 1) {
    // REST-compatible DELETE /v1/model/media/:mediaId. The dispatcher still
    // requires the HTTP method to be DELETE, so GET/POST cannot use this alias.
    return { mediaId: decodeURIComponent(rest[0]), action: "delete" };
  }
  if (rest.length !== 2) return null;
  const mediaId = decodeURIComponent(rest[0]);
  const action = rest[1];
  if (!["file", "set-main", "delete"].includes(action)) return null;
  return { mediaId, action };
}

async function requireModelSession(request, env) {
  const token = readCookie(request.headers.get("cookie"), COOKIE_NAME);
  if (!token) return { ok: false, status: 401, error: "model_session_required" };
  const verified = await verifySessionToken(token, env);
  if (!verified.ok) return verified;
  if (verified.payload.kind !== "model_session" || verified.payload.role !== "model" || !clean(verified.payload.model_record_id)) {
    return { ok: false, status: 403, error: "model_session_invalid" };
  }
  return verified;
}

async function verifySessionToken(token, env) {
  const value = clean(token);
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return { ok: false, status: 401, error: "model_session_invalid" };
  const encoded = value.slice(0, dot);
  const suppliedSignature = value.slice(dot + 1);
  const secret = clean(env.MODEL_SESSION_SIGNING_SECRET || env.CONFIRM_KEY || env.INTERNAL_TOKEN);
  if (!secret) return { ok: false, status: 503, error: "signing_not_ready" };
  const expectedSignature = await hmacHex(encoded, secret);
  if (!constantTimeEqual(expectedSignature, suppliedSignature)) return { ok: false, status: 401, error: "model_session_invalid" };

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encoded));
  } catch {
    return { ok: false, status: 401, error: "model_session_invalid" };
  }
  const exp = Number(payload?.exp || 0);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return { ok: false, status: 401, error: "model_session_expired" };
  return { ok: true, status: 200, payload };
}

async function verifyLineIdToken(idToken, channelId) {
  const form = new URLSearchParams();
  form.set("id_token", idToken);
  form.set("client_id", channelId);
  let response;
  try {
    response = await fetch(LINE_VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  } catch {
    return { ok: false, status: 503, error: "line_verify_unavailable" };
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.sub || String(data?.aud || "") !== channelId) {
    return { ok: false, status: 401, error: "invalid_line_id_token" };
  }
  return { ok: true, profile: data };
}

async function findModelByLineUserId(env, lineUserId) {
  const table = modelsTable(env);
  const lineFields = unique([
    env.AT_MODELS__LINE_USER_ID,
    "LINE User ID",
    "line_user_id",
    "line_id",
    "LINE ID",
  ].map(clean).filter(Boolean));

  for (const field of lineFields) {
    const result = await airtableList(env, table, `{${field}}="${escapeFormula(lineUserId)}"`, 1);
    if (result.schemaError) continue;
    if (!result.ok) return { ok: false, status: 503, error: "model_lookup_unavailable" };
    const record = result.records[0];
    if (!record) continue;
    if (!isActiveModel(record.fields || {}, env)) return { ok: false, status: 403, error: "model_not_active" };
    return {
      ok: true,
      record,
      code: firstText(record.fields, [env.AT_MODELS__MODEL_CODE, "model_code", "Model Code", "unique_key"]),
      displayName: firstText(record.fields, [env.AT_MODELS__DISPLAY_NAME, "working_name", "display_name", "Display Name", "nickname", "Nickname", "name", "Name"]) || "Model",
    };
  }
  return { ok: false, status: 403, error: "model_not_linked" };
}

function isActiveModel(fields, env) {
  const status = firstText(fields, [env.AT_MODELS__STATUS, "status", "Status", "model_status", "Model Status"]);
  if (!status) return true;
  return !/inactive|disabled|suspended|blocked|archived|rejected|offboard/i.test(status);
}

async function findActiveSessionForModel(env, modelRecord) {
  const result = await readCanonicalCurrentSession(env, modelRecord.id);
  if (!result.ok) return result;
  const fields = result.record.fields || {};
  return {
    ok: true, status: 200, record: result.record,
    sessionId: clean(fields[env.AT_SESSIONS__SESSION_ID || "session_id"]),
    paymentRef: clean(fields[env.AT_SESSIONS__PAYMENT_REF || "payment_ref"]),
    state: clean(fields[env.AT_SESSIONS__CANONICAL_STATE || "model_session_state"]),
  };
}

async function airtableList(env, table, formula, pageSize) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table) return { ok: false, records: [] };
  const params = new URLSearchParams();
  params.set("pageSize", String(pageSize || 10));
  if (formula) params.set("filterByFormula", formula);
  const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?${params}`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = JSON.stringify(data || {});
    return { ok: false, status: response.status, schemaError: response.status === 422 || /unknown field|invalid.*field/i.test(message), records: [] };
  }
  return { ok: true, status: 200, records: Array.isArray(data.records) ? data.records : [] };
}

async function airtableListAll(env, table, { formula = "", pageSize = 100, maxRecords = 2000 } = {}) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table) return { ok: false, status: 503, records: [] };

  const records = [];
  let offset = "";
  for (;;) {
    const remaining = maxRecords - records.length;
    if (remaining <= 0) {
      return { ok: false, status: 503, error: "airtable_scan_limit_exceeded", records: [] };
    }

    const params = new URLSearchParams();
    params.set("pageSize", String(Math.min(100, Math.max(1, pageSize), remaining)));
    if (formula) params.set("filterByFormula", formula);
    if (offset) params.set("offset", offset);

    const response = await fetch(
      `https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?${params}`,
      { headers: { authorization: `Bearer ${apiKey}` } },
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = JSON.stringify(data || {});
      return {
        ok: false,
        status: response.status,
        schemaError: response.status === 422 || /unknown field|invalid.*field/i.test(message),
        records: [],
      };
    }

    if (Array.isArray(data.records)) records.push(...data.records);
    offset = clean(data.offset);
    if (!offset) return { ok: true, status: 200, records };
    if (records.length >= maxRecords) {
      return { ok: false, status: 503, error: "airtable_scan_limit_exceeded", records: [] };
    }
  }
}

async function airtableGetRecord(env, table, recordId) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table || !recordId) return { ok: false, status: 503 };
  const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status };
  return { ok: true, status: 200, record: data };
}

async function airtableCreateRecord(env, table, fields, typecast = false) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table) return { ok: false, status: 503 };
  const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ records: [{ fields }], typecast }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, error: data };
  return { ok: true, status: 201, record: data.records?.[0] || null };
}

async function airtableUpdateRecord(env, table, recordId, fields, typecast = false) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table || !recordId) return { ok: false, status: 503 };
  const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ records: [{ id: recordId, fields }], typecast }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) return { ok: false, status: response.status, error: data };
  return { ok: true, status: 200, record: data.records?.[0] || null };
}

async function airtableDeleteRecord(env, table, recordId) {
  const apiKey = clean(env.AIRTABLE_API_KEY);
  const baseId = clean(env.AIRTABLE_BASE_ID);
  if (!apiKey || !baseId || !table || !recordId) return { ok: false, status: 503 };
  const response = await fetch(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) return { ok: false, status: response.status };
  return { ok: true, status: 200 };
}

async function signPayload(payload, env) {
  const secret = clean(env.MODEL_SESSION_SIGNING_SECRET || env.CONFIRM_KEY || env.INTERNAL_TOKEN);
  if (!secret) return "";
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = await hmacHex(encoded, secret);
  return `${encoded}.${signature}`;
}

async function hmacHex(message, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64UrlEncode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function constantTimeEqual(a, b) {
  const left = clean(a);
  const right = clean(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return diff === 0;
}

function serializeSessionCookie(token, maxAge, request, env) {
  const crossSite = usesPartitionedDashboardCookie(request, env);
  const sameSite = crossSite ? "None; Partitioned" : "Lax";
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/v1/model; HttpOnly; Secure; SameSite=${sameSite}`;
}

function usesPartitionedDashboardCookie(request, env) {
  const origin = clean(request.headers.get("origin"));
  const dashboardOrigin = clean(env.MODEL_DASHBOARD_ORIGIN);
  if (!origin || !dashboardOrigin || origin !== dashboardOrigin || !isAllowedOrigin(request, env)) return false;
  return origin !== new URL(request.url).origin;
}

function readCookie(header, name) {
  return parseCookieHeader(header)[name] || "";
}

function normalizePath(pathname) {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}

function normalizeWord(value) {
  return clean(value).toLowerCase().replace(/[\s-]+/g, "_").replace(/^_+|_+$/g, "");
}

function firstText(fields, names) {
  for (const name of names) {
    if (!name) continue;
    const value = fields?.[name];
    if (Array.isArray(value) && value.length) return clean(value[0]);
    if (value !== undefined && value !== null && clean(value)) return clean(value);
  }
  return "";
}

function arrayText(value) {
  if (!Array.isArray(value)) return [];
  return value.map(clean).filter(Boolean);
}

function finiteOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safeHttpUrl(value) {
  const text = clean(value);
  if (!text) return "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function safeAttachmentUrl(value) {
  if (!value || typeof value !== "object") return "";
  return safeHttpUrl(value.url || value.thumbnails?.large?.url || value.thumbnails?.full?.url || "");
}

function mediaExtension(mime) {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime === "image/heic") return "heic";
  if (mime === "image/heif") return "heif";
  if (mime === "video/mp4") return "mp4";
  if (mime === "video/quicktime") return "mov";
  if (mime === "video/webm") return "webm";
  return "jpg";
}

function modelsTable(env) {
  return clean(env.AIRTABLE_TABLE_MODELS || MODELS_TABLE_DEFAULT);
}

function mediaTable(env) {
  return clean(env.AIRTABLE_TABLE_MODEL_MEDIA || MEDIA_TABLE_DEFAULT);
}

function clean(value) {
  return String(value ?? "").trim();
}

function unique(values) {
  return [...new Set(values)];
}

function escapeFormula(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function clampInt(value, min, max, fallback) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function isAllowedOrigin(request, env) {
  const origin = clean(request.headers.get("origin"));
  if (!origin) return true;
  const allowed = new Set(String(env.ALLOWED_ORIGINS || "").split(",").map(clean).filter(Boolean));
  return allowed.has(origin);
}

function corsHeaders(request, env) {
  const origin = clean(request.headers.get("origin"));
  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-allow-credentials": "true",
    vary: "Origin",
  });
  if (origin && isAllowedOrigin(request, env)) headers.set("access-control-allow-origin", origin);
  return headers;
}

function json(payload, status, request, env) {
  const headers = corsHeaders(request, env);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(payload), { status, headers });
}
