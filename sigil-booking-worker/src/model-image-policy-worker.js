import { normalizeCustomerLane } from "./customer-search-policy.js";
import { derivePrivateServiceLevel, privateWorkCapabilities } from "../../shared/private-model-work-capabilities.mjs";
import { customerDiscoveryAllowed, resolveDiscoveryViewer, visibilityRequirements } from "./customer-discovery-policy.js";
import { loadApprovedEligibility, projectApprovedPublicAudience, allowsWomenTravelPublication, PUBLIC_AUDIENCE_POLICY } from "./public-profiles-catalog.js";
import bookingWorker, { sanitizeModelForBooking } from "./index.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const MODEL_SEARCH_PATH = "/sigil/api/models/search";
const TRAVEL_CATALOG_PATH = "/sigil/api/models/search/wmd-travel";
const TRAVEL_BUCKET = "mmd-wmd-travel-models";
const MODEL_MEDIA_PREFIX = "/sigil/api/models/media/";
const MEDIA_SOURCE = "mmd_model_media_assets";
const MEDIA_ID = /^media_(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const PUBLIC_MEDIA_TYPES = new Set(["profile_photo", "public_gallery", "intro_video"]);
const SEARCH_FIELDS = [
  "model_id", "model_record_id", "model_key", "unique_key", "display_name", "working_name", "nickname",
  "height_cm", "weight_kg", "body_type", "skin_tone", "preview_approved", "scope", "access_folder",
  "duration_options", "private_service_level", "private_work_capabilities", "work_lane", "booking_discovery",
  "sales_control", "offer",
  "accepted_customer_genders", "approved_roles", "booking_mode", "audience_visibility",
];

export default {
  async fetch(request, env, ctx, memberContext = null) {
    const path = normalizePath(new URL(request.url).pathname);
    const method = request.method.toUpperCase();
    if (path === TRAVEL_CATALOG_PATH || path.startsWith(MODEL_MEDIA_PREFIX)) {
      const origin = request.headers.get("origin");
      if (origin && !allowedOrigin(origin, env)) return mediaCors(json({ ok: false, error: "forbidden_origin" }, 403), request, env);
      if (method === "OPTIONS") return mediaCors(new Response(null, { status: 204 }), request, env);
      if (!["GET", "HEAD"].includes(method)) return mediaCors(json({ ok: false, error: "method_not_allowed" }, 405), request, env);
      let response;
      try {
        response = path === TRAVEL_CATALOG_PATH
          ? await serveTravelCatalog(request, env)
          : await servePublicModelMedia(request, env, decodeURIComponent(path.slice(MODEL_MEDIA_PREFIX.length)));
      } catch {
        response = path === TRAVEL_CATALOG_PATH
          ? json({ ok: false, error: "travel_catalog_unavailable", items: [] }, 503)
          : json({ ok: false, error: "media_not_found" }, 404);
      }
      return mediaCors(response, request, env);
    }

    const response = await bookingWorker.fetch(request, env, ctx, memberContext);
    if (!["GET", "POST"].includes(method) || path !== MODEL_SEARCH_PATH || !response.ok) return response;
    const original = await response.json().catch(() => null);
    if (!original || original.ok !== true) return jsonWithHeaders(original, response);
    const profile = new URL(request.url).searchParams.get("profile") === "1";
    const hydrated = await hydrateModelAssetPolicy(env, original, request, {profile})
      .catch(() => profile ? {ok:false,items:[]} : projectModelsWithoutMedia(original));
    return jsonWithHeaders(hydrated, response);
  },
};

function jsonWithHeaders(payload, response) {
  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(payload), { status: response.status, headers });
}

export async function hydrateModelAssetPolicy(env, payload, viewerRef = "", {profile = false} = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return projectModelsWithoutMedia(payload);
  const models = collectModels(payload);
  if (!models.length) return payload.customer_gender_enforced === true && payload.public_audience_policy === PUBLIC_AUDIENCE_POLICY
    ? projectModelsWithoutMedia(payload) : payload;

  // The search result is already audience-filtered. Re-read canonical Model
  // state before attaching public media; never grant public access from a name.
  const records = new Map();
  for (const model of models) {
    const id = clean(model.model_id || model.model_record_id);
    if (id && !records.has(id)) records.set(id, await fetchModelRecord(env, id).catch(() => null));
  }
  const viewer = viewerRef instanceof Request
    ? await resolveDiscoveryViewer(viewerRef, env, visibilityRequirements(records.values())) : viewerRef;
  const eligible = new Map();
  const denied = new Set();
  for (const [id, record] of records) {
    if (record && !customerDiscoveryAllowed(record.fields, viewer)) denied.add(id);
    else if (isPublicModelRecord(record, viewer)) eligible.set(id, record.fields);
  }
  const allowed = model => {
    const id = clean(model.model_id || model.model_record_id);
    return profile ? eligible.has(id) : !denied.has(id);
  };
  const publicModels = models.filter((model) => model.scope !== "private" && eligible.get(clean(model.model_id || model.model_record_id)));
  const mediaByModel = await fetchPublicModelMedia(env, publicModels).catch(() => new Map());
  const project = (model) => {
    const id = clean(model.model_id || model.model_record_id);
    const fields = model.scope === "public" ? eligible.get(id) : null;
    const projected = projectModelMedia(model, fields ? mediaByModel.get(id) : undefined);
    if (fields && profile) projected.public_profile = publicProfileFields(fields);
    return projected;
  };
  const next = { ...payload, asset_policy: "approved_media_registry_v1" };
  if (payload.model) next.model = allowed(payload.model) ? project(payload.model) : null;
  if (Array.isArray(payload.items)) next.items = payload.items.filter(allowed).map(project);
  if (denied.size && !next.model && !next.items?.length) next.matched = false;
  return next;
}

function projectModelsWithoutMedia(payload) {
  const next = { ...payload, asset_policy: "approved_media_registry_v1" };
  if (payload.model) next.model = projectModelMedia(payload.model);
  if (Array.isArray(payload.items)) next.items = payload.items.map((model) => projectModelMedia(model));
  return next;
}

export function publicProfileFields(fields) {
  const folderName = clean(fields.folder_name);
  const name = /^[A-Za-z][A-Za-z .'-]{0,50} [A-Za-z0-9]{2}$/.test(folderName) ? folderName : "";
  const work = privateWorkCapabilities(derivePrivateServiceLevel(fields).level);
  const lane = normalizeCustomerLane(fields.customer_lane || fields.orientation_label);
  return {
    ...(name ? {folder_display_name:name} : {}),
    ...(lane ? {customer_lane:lane} : {}),
    ...(clean(fields.public_province) ? {province:clean(fields.public_province).slice(0,80)} : {}),
    ...(clean(fields.public_nationality) ? {nationality:clean(fields.public_nationality).slice(0,80)} : {}),
    ...(work.length ? {work_capabilities:work} : {}),
  };
}

function projectModelMedia(model, media) {
  if (!model || typeof model !== "object") return model;
  const customerSafe = Object.fromEntries(SEARCH_FIELDS.filter((key) => Object.hasOwn(model, key)).map((key) => [key, model[key]]));
  const assets = [media?.primary, ...(media?.clips || [])].filter(Boolean);
  const approved = [...new Map(assets.map((asset) => [asset.media_id, {
    media_id: asset.media_id,
    media_source: MEDIA_SOURCE,
    kind: asset.media_type === "intro_video" ? "clip" : "photo",
  }])).values()];
  const gallery = [...new Map((media?.photos || []).map((asset) => [asset.media_id, {
    media_id: asset.media_id,
    media_source: MEDIA_SOURCE,
    kind: "photo",
  }])).values()];
  return {
    ...customerSafe,
    source: approved.length || gallery.length ? MEDIA_SOURCE : "",
    asset_source: approved.length || gallery.length ? MEDIA_SOURCE : "",
    media_source: MEDIA_SOURCE,
    primary_media_id: approved.find((asset) => asset.kind === "photo")?.media_id || "",
    approved_media: approved,
    gallery_media: gallery,
  };
}

export async function fetchPublicModelMedia(env, models) {
  const ids = [...new Set(models.filter((model) => model.scope !== "private").map((model) => clean(model.model_id || model.model_record_id)).filter(Boolean))];
  const result = new Map(ids.map((id) => [id, { primary: null, photos: [], clips: [] }]));
  if (!ids.length) return result;
  // Linked-field formulas contain display names, not record IDs. Scan only the
  // approved registry subset, then join actual Model links by canonical ID.
  const rows = await airtableList(env, mediaTable(env), 'AND({public_safe}=TRUE(),OR({review_status}="approved",{review_status}="published",AND({media_type}="public_gallery",{review_status}="active")))', 5000);
  for (const row of rows) {
    const fields = row.fields || {};
    if (!isPublicMedia(fields) || fields.r2_bucket !== "mmd-models") continue;
    const group = result.get(linkedModelId(fields));
    if (!group) continue;
    const media = { media_id: clean(fields.media_id), media_type: clean(fields.media_type).toLowerCase(), asset_role: clean(fields.asset_role).toLowerCase() };
    if (media.asset_role === "profile_main" && media.media_type !== "intro_video" && isApprovedCover(fields) && !group.primary) group.primary = media;
    else if (media.media_type === "intro_video") group.clips.push(media);
    else if (media.media_type === "public_gallery") group.photos.push(media);
  }
  for (const group of result.values()) {
    group.photos = group.photos.slice(0, 12);
    group.clips = group.clips.slice(0, 5);
  }
  return result;
}

export function isPublicMedia(fields) {
  const type = clean(fields.media_type).toLowerCase();
  const modelId = linkedModelId(fields);
  const key = clean(fields.private_original_key);
  return MEDIA_ID.test(clean(fields.media_id))
    && PUBLIC_MEDIA_TYPES.has(type)
    && /^rec[a-zA-Z0-9]+$/.test(modelId)
    && fields.public_safe === true
    && fields.private_safe !== true && fields.flash_safe !== true
    && (isApprovedCover(fields) || (type === "public_gallery" && clean(fields.review_status).toLowerCase() === "active" && clean(fields.asset_role).toLowerCase() !== "profile_main") || (type === "intro_video" && ["approved", "published"].includes(clean(fields.review_status).toLowerCase())))
    && ["public", "public_candidate"].includes(clean(fields.media_visibility).toLowerCase())
    && !/private|flash|sensitive/.test(clean(fields.asset_role).toLowerCase())
    && (fields.r2_bucket === "mmd-models" || isTravelPhoto(fields))
    && key.startsWith(`models/${modelId}/`) && !key.includes("..")
    && (type === "intro_video" ? /^video\/(mp4|webm|quicktime)$/.test(clean(fields.file_type)) : /^image\/(jpeg|png|webp|avif)$/.test(clean(fields.file_type)));
}

function isApprovedCover(fields) {
  return ["approved", "published"].includes(clean(fields.review_status).toLowerCase());
}

function linkedModelId(fields) {
  const links = fields.Model;
  return Array.isArray(links) && links.length === 1 ? clean(typeof links[0] === "string" ? links[0] : links[0]?.id) : "";
}

function isPublicModelRecord(record, viewerRef = "") {
  return Boolean(record?.id && sanitizeModelForBooking(record, { scope: "public", privateAllowed: false, viewerRef, env: {} }));
}

function isTravelPhoto(fields) {
  return fields.r2_bucket === TRAVEL_BUCKET
    && ["profile_photo", "public_gallery"].includes(clean(fields.media_type).toLowerCase())
    && isApprovedCover(fields);
}

async function serveTravelCatalog(request, env) {
  if (!env.MMD_WMD_TRAVEL_MODELS?.head || !env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) {
    return json({ ok: false, error: "travel_catalog_unavailable", items: [] }, 503);
  }
  const rows = await airtableList(env, mediaTable(env),
    `AND({r2_bucket}=${formulaText(TRAVEL_BUCKET)},{public_safe}=TRUE(),{asset_role}="profile_main",OR({review_status}="approved",{review_status}="published"))`, 500);
  const items = [];
  if (!rows.length) return json({ ok: true, items });
  const eligibility = await loadApprovedEligibility(env, { byModelId: true });
  const seenModels = new Set();
  const viewers = new Map();
  for (const row of rows) {
    const fields = row.fields || {};
    if (!isTravelPhoto(fields) || !isPublicMedia(fields) || clean(fields.asset_role) !== "profile_main") continue;
    const modelId = linkedModelId(fields);
    if (seenModels.has(modelId) || !allowsWomenTravelPublication(eligibility.get(modelId), fields.private_original_key)) continue;
    const record = await fetchModelRecord(env, modelId);
    const requirements = visibilityRequirements([record]);
    const key = JSON.stringify(requirements);
    if (!viewers.has(key)) viewers.set(key, await resolveDiscoveryViewer(request, env, requirements));
    const viewer = viewers.get(key);
    const model = publicTravelModel(record, viewer);
    if (!model) continue;
    const object = await env.MMD_WMD_TRAVEL_MODELS.head(clean(fields.private_original_key));
    if (!matchesRegisteredObject(object, fields, modelId)) continue;
    seenModels.add(modelId);
    items.push({ display_name: model.display_name, media_id: clean(fields.media_id) });
  }
  items.sort((a, b) => a.display_name.localeCompare(b.display_name) || a.media_id.localeCompare(b.media_id));
  return json({ ok: true, items });
}

function publicTravelModel(record, viewerRef) {
  if (!record?.id) return null;
  return sanitizeModelForBooking(record, { scope: "public", privateAllowed: false, viewerRef, env: {} });
}

function matchesRegisteredObject(object, fields, modelId) {
  const size = Number(fields.file_size_bytes);
  return Number.isSafeInteger(size) && size > 0
    && object?.size === size && object.httpMetadata?.contentType === fields.file_type
    && object.customMetadata?.media_id === clean(fields.media_id)
    && object.customMetadata?.model_record_id === modelId
    && /^[a-f0-9]{64}$/i.test(object.customMetadata?.sha256 || "");
}

async function servePublicModelMedia(request, env, mediaId) {
  if (!MEDIA_ID.test(mediaId) || !env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return json({ ok: false, error: "media_not_found" }, 404);
  const rows = await airtableList(env, mediaTable(env), `{media_id}=${formulaText(mediaId)}`, 2).catch(() => []);
  const fields = rows[0]?.fields || {};
  if (rows.length !== 1 || clean(fields.media_id) !== mediaId || !isPublicMedia(fields)) return json({ ok: false, error: "media_not_found" }, 404);
  const record = await fetchModelRecord(env, linkedModelId(fields)).catch(() => null);
  // The service's current entitlement-derived tier is membership evidence;
  // a verified identity or browser-supplied claim alone is not.
  const viewerRef = await resolveDiscoveryViewer(request, env, { ...visibilityRequirements([record]), tiers: true });
  if (!isPublicModelRecord(record, viewerRef)) return json({ ok: false, error: "media_not_found" }, 404);

  const travel = isTravelPhoto(fields);
  const memberAllowed = viewerRef?.tiers?.includes("public_member") === true;
  // A previously emitted public URL must stop serving bytes after withdrawal.
  // Travel keeps its narrower publication policy even for verified members.
  if (travel || !memberAllowed) {
    const eligibility = await loadApprovedEligibility(env, { byModelId: true, strict: true, signal: AbortSignal.timeout(6000) });
    const approved = eligibility.get(record.id);
    if (travel ? !allowsWomenTravelPublication(approved, fields.private_original_key) : !projectApprovedPublicAudience(approved)) {
      return json({ ok: false, error: "media_not_found" }, 404);
    }
  }
  const bucket = travel ? env.MMD_WMD_TRAVEL_MODELS : env.MMD_MODEL_ASSETS;
  const readMethod = request.method === "HEAD" ? "head" : "get";
  if (typeof bucket?.[readMethod] !== "function") return json({ ok: false, error: "media_storage_unavailable" }, 503);
  const size = Number(fields.file_size_bytes);
  if (!Number.isSafeInteger(size) || size <= 0) return json({ ok: false, error: "media_not_found" }, 404);
  let range;
  const rangeHeader = request.headers.get("range");
  if (rangeHeader && request.method !== "HEAD") {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    const start = match?.[1] ? Number(match[1]) : Math.max(0, size - Number(match?.[2] || 0));
    const end = match?.[1] && match?.[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    }
    range = { offset: start, length: end - start + 1 };
  }
  const object = await bucket[readMethod](clean(fields.private_original_key), ...(readMethod === "get" && range ? [{ range }] : []));
  if (!matchesRegisteredObject(object, fields, record.id)) {
    if (typeof object?.body?.cancel === "function") await object.body.cancel();
    return json({ ok: false, error: "media_not_found" }, 404);
  }
  const headers = new Headers({
    "content-type": fields.file_type,
    "x-content-type-options": "nosniff",
    "content-disposition": "inline",
    "accept-ranges": "bytes",
    "content-length": String(range?.length || size),
  });
  if (range) headers.set("content-range", `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`);
  return new Response(request.method === "HEAD" ? null : object.body, { status: range ? 206 : 200, headers });
}

async function airtableList(env, table, formula, limit) {
  const records = [];
  let offset = "";
  do {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", String(Math.min(100, limit - records.length)));
    url.searchParams.set("filterByFormula", formula);
    if (offset) url.searchParams.set("offset", offset);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` } });
    if (!response.ok) throw new Error("media_registry_unavailable");
    const payload = await response.json();
    records.push(...(Array.isArray(payload.records) ? payload.records : []));
    offset = payload.offset || "";
  } while (offset && records.length < limit);
  if (offset) throw new Error("media_registry_scan_limit");
  return records.slice(0, limit);
}

async function fetchModelRecord(env, recordId) {
  if (!/^rec[a-zA-Z0-9]+$/.test(recordId)) return null;
  const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || "Models";
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` },
  });
  if (!response.ok) return null;
  const record = await response.json();
  return record?.id === recordId ? record : null;
}

function mediaCors(response, request, env) {
  const headers = new Headers(response.headers);
  const origin = request.headers.get("origin");
  if (origin && allowedOrigin(origin, env)) headers.set("access-control-allow-origin", origin);
  if (origin && allowedOrigin(origin, env)) headers.set("access-control-allow-credentials", "true");
  headers.set("vary", "Origin");
  headers.set("access-control-allow-methods", "GET,HEAD,OPTIONS");
  headers.set("access-control-allow-headers", "Range");
  headers.set("access-control-expose-headers", "Content-Length,Content-Range,Accept-Ranges");
  // Revocation must reach the authorization gate on every request.
  headers.set("cache-control", "private, no-store");
  headers.set("cdn-cache-control", "no-store");
  headers.set("cloudflare-cdn-cache-control", "no-store");
  headers.set("x-mmd-route-owner", "sigil-booking-worker");
  return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers });
}

function allowedOrigin(origin, env) {
  return clean(env.ALLOWED_ORIGINS).split(",").map((item) => item.trim()).filter(Boolean).includes(origin);
}
function mediaTable(env) { return env.AIRTABLE_TABLE_MODEL_MEDIA_ID || "tblrpQXhHnbTU9RhW"; }
function formulaText(value) { return `"${clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`; }
function json(payload, status = 200) { return Response.json(payload, { status, headers: { "cache-control": "no-store" } }); }
function collectModels(payload) { return [payload.model, ...(Array.isArray(payload.items) ? payload.items : [])].filter((model) => model && typeof model === "object"); }
function normalizePath(pathname = "/") { return pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/"; }
function clean(value) { return String(value ?? "").trim(); }

