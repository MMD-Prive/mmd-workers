import { canRecoverLegacyDriveModel } from "./legacy-drive-model-recovery.js";
import { bindVerifiedModelLineClaim } from "./model-line-link-review.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const MODELS_TABLE_DEFAULT = "Models";
const REMOTE_DRIVE_DIRECTORY = "https://member-pages-worker.malemodel-bkk.workers.dev";
const DRIVE_SEARCH_PATH = "/__internal/model-drive/search";
const DRIVE_RESOLVE_PATH = "/__internal/model-drive/resolve";

export const MODEL_LINE_LINK_MATERIALIZE_MODE = "materialize_drive_verified_claim";

export async function listUnifiedModelLineCandidates(env, url) {
  const q = clean(url?.searchParams?.get("q"), 120);
  const lane = normalizeLane(url?.searchParams?.get("lane"));
  if (!q) return { ok: true, count: 0, items: [], lane, sources: { airtable: true, drive: true } };

  const [airtableResult, driveResult] = await Promise.allSettled([
    searchCanonicalModels(env, q, lane),
    searchDriveDirectory(env, q, lane),
  ]);
  const airtable = airtableResult.status === "fulfilled"
    ? airtableResult.value
    : { ok: false, status: 503, items: [] };
  const drive = driveResult.status === "fulfilled"
    ? driveResult.value
    : { ok: false, status: 503, items: [] };

  if (!airtable.ok && !drive.ok) {
    return { ok: false, error: "model_candidate_lookup_unavailable", status: Math.max(airtable.status || 503, drive.status || 503) };
  }

  const approvedById = new Map((drive.ok ? drive.items : []).map(item => [item.drive_folder_id, item]));
  const airtableItems = (airtable.ok ? airtable.items : []).map(item => {
    const folder = approvedById.get(item.drive_folder_id);
    return item.drive_recovery_eligible && folder && ['public', 'private', 'exclusive'].includes(normalizeLane(folder.lane))
      ? { ...item, can_recover_from_drive: true } : item;
  });
  const canonicalDriveIds = new Set(airtableItems.map((item) => item.drive_folder_id).filter(Boolean));
  const driveItems = drive.ok
    ? drive.items.filter((item) => item.drive_folder_id && !canonicalDriveIds.has(item.drive_folder_id))
    : [];
  // Keep canonical rows for the folders selected by the directory's main-first
  // policy. Do not reintroduce mirrored or Review folders through Airtable.
  const visibleCanonical = drive.ok && drive.items.length
    ? airtableItems.filter(item => approvedById.has(item.drive_folder_id))
    : airtableItems;
  const items = [...visibleCanonical, ...driveItems]
    .filter(item => !/^(?:review|media|archive|reference|approval|approved|pending|draft|assets?)\b/i.test(clean(item.working_name)))
    .map(item => ({ ...item, ...searchPresentation(q, item, approvedById.get(item.drive_folder_id)) }))
    .sort((a, b) => Number(a.match_kind !== 'exact') - Number(b.match_kind !== 'exact')
      || Number(a.working_name !== q) - Number(b.working_name !== q))
    .slice(0, 30);

  return {
    ok: true,
    count: items.length,
    items,
    lane,
    sources: {
      airtable: airtable.ok,
      drive: drive.ok,
    },
    warning: !drive.ok ? "drive_directory_unavailable" : (!airtable.ok ? "airtable_models_unavailable" : ""),
  };
}

function searchPresentation(query, item, directoryItem) {
  return {
    match_kind: clean(item.working_name).toLocaleLowerCase() === clean(query).toLocaleLowerCase() ? 'exact' : 'similar',
    drive_priority: directoryItem?.drive_priority || item.drive_priority || '',
  };
}

export async function materializeApprovedDriveModel(env, driveFolderId, actor = null) {
  const safeFolderId = clean(driveFolderId, 180);
  if (!/^[A-Za-z0-9_-]{10,180}$/.test(safeFolderId)) {
    return { ok: false, status: 400, error: "drive_folder_id_invalid", record: null, materialized: false };
  }

  // Always re-resolve against the approved Drive roots. A browser-provided path,
  // folder name, or lane is never accepted as authority.
  const drive = await resolveDriveDirectory(env, safeFolderId);
  if (!drive.ok || !drive.item) {
    return {
      ok: false,
      status: drive.status || 409,
      error: drive.error || "drive_folder_not_approved",
      record: null,
      materialized: false,
    };
  }
  const folder = drive.item;
  if (clean(folder.drive_folder_id, 180) !== safeFolderId) return { ok: false, status: 409, error: "drive_folder_identity_mismatch", record: null, materialized: false };
  const lane = normalizeLane(folder.lane);
  if (lane === "all") {
    return { ok: false, status: 409, error: "drive_folder_lane_unresolved", record: null, materialized: false };
  }

  const existing = await findCanonicalByDriveFolder(env, folder.drive_folder_id, folder.folder_scope_key);
  if (!existing.ok) {
    return { ok: false, status: existing.status || 503, error: "canonical_model_lookup_unavailable", record: null, materialized: false };
  }
  if (existing.records.length > 1) {
    return { ok: false, status: 409, error: "canonical_model_drive_conflict", record: null, materialized: false };
  }
  if (existing.records.length === 1) {
    return { ok: true, status: 200, record: existing.records[0], materialized: false, source: "drive", lane, folder };
  }

  const created = await createCanonicalModelFromDrive(env, folder, actor || { id: "owner_drive_materializer" });
  if (!created.ok || !created.record?.id) {
    return {
      ok: false,
      status: created.status || 503,
      error: created.error || "canonical_model_create_failed",
      record: null,
      materialized: false,
    };
  }

  return { ok: true, status: 200, record: created.record, materialized: true, source: "drive", lane, folder };
}

export async function materializeDriveAndBindVerifiedModelLineClaim(request, env, actor) {
  const body = await request.json().catch(() => null);
  if (!body || body.mode !== MODEL_LINE_LINK_MATERIALIZE_MODE) return json({ ok: false, error: "unsupported_mode" }, 400);
  if (body.confirm !== true) return json({ ok: false, error: "explicit_confirmation_required" }, 400);
  const allowedKeys = new Set(["mode", "claim_id", "drive_folder_id", "selected_session_id", "confirm"]);
  for (const key of Object.keys(body)) {
    if (!allowedKeys.has(key)) return json({ ok: false, error: "unsupported_fields" }, 400);
  }

  const claimId = clean(body.claim_id, 120);
  const driveFolderId = clean(body.drive_folder_id, 180);
  const selectedSessionId = clean(body.selected_session_id, 220);
  if (!/^model_line_[a-f0-9]{24}$/i.test(claimId)) return json({ ok: false, error: "claim_id_invalid" }, 400);
  if (!/^[A-Za-z0-9_-]{10,180}$/.test(driveFolderId)) return json({ ok: false, error: "drive_folder_id_invalid" }, 400);

  // Re-resolve exact folder server-side. Browser path/lane/name are never trusted.
  const drive = await resolveDriveDirectory(env, driveFolderId);
  if (!drive.ok || !drive.item) {
    return json({ ok: false, error: drive.error || "drive_folder_not_approved" }, drive.status || 409);
  }
  const folder = drive.item;
  if (clean(folder.drive_folder_id, 180) !== driveFolderId) return json({ ok: false, error: "drive_folder_identity_mismatch" }, 409);
  const lane = normalizeLane(folder.lane);
  if (lane === "all") return json({ ok: false, error: "drive_folder_lane_unresolved" }, 409);

  const existing = await findCanonicalByDriveFolder(env, folder.drive_folder_id, folder.folder_scope_key);
  if (!existing.ok) return json({ ok: false, error: "canonical_model_lookup_unavailable" }, existing.status || 503);
  if (existing.records.length > 1) return json({ ok: false, error: "canonical_model_drive_conflict" }, 409);

  let modelRecordId = existing.records[0]?.id || "";
  let materialized = false;
  if (!modelRecordId) {
    const created = await createCanonicalModelFromDrive(env, folder, actor);
    if (!created.ok || !created.record?.id) {
      return json({ ok: false, error: created.error || "canonical_model_create_failed" }, created.status || 503);
    }
    modelRecordId = created.record.id;
    materialized = true;
  }

  const bindRequest = new Request(request.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      mode: "bind_verified_claim",
      claim_id: claimId,
      model_record_id: modelRecordId,
      ...(selectedSessionId ? { selected_session_id: selectedSessionId } : {}),
      confirm: true,
    }),
  });
  const response = await bindVerifiedModelLineClaim(bindRequest, env, actor, { approvedDriveFolder: folder });
  if (!response.ok) return response;

  const payload = await response.clone().json().catch(() => ({}));
  return json({
    ...payload,
    ok: true,
    materialized,
    source: "drive",
    lane,
    folder_path: clean(folder.folder_path, 1200),
  }, response.status);
}

async function searchCanonicalModels(env, q, lane) {
  const escaped = escapeFormula(q);
  const formula = `OR(FIND(LOWER("${escaped}"),LOWER({working_name})),FIND(LOWER("${escaped}"),LOWER({nickname})),FIND(LOWER("${escaped}"),LOWER({folder_name})),FIND(LOWER("${escaped}"),LOWER({unique_key})))`;
  const result = await airtableList(env, modelsTable(env), formula, 40);
  if (!result.ok) return { ok: false, status: result.status || 503, items: [] };

  const items = result.records
    .map((record) => safeCanonicalModel(record))
    .filter((item) => item.working_name && laneAllows(item.lanes, lane))
    .slice(0, 24);
  return { ok: true, items };
}

function candidatePreviewPhotos(fields) {
  const attachments = Array.isArray(fields.profile_photo) ? fields.profile_photo : [];
  const urls = attachments.map(photo => safeHttpsUrl(photo?.thumbnails?.large?.url || photo?.url));
  urls.push(safeHttpsUrl(fields["Public Image URL"]));
  return [...new Set(urls.filter(Boolean))].slice(0, 5);
}

function safeCanonicalModel(record) {
  const fields = record?.fields || {};
  const lanes = inferModelLanes(fields);
  const status = firstText(fields, ["status", "Status", "model_status", "Model Status"]);
  return {
    source: "airtable",
    materialized: true,
    preview_photos: candidatePreviewPhotos(fields),
    model_record_id: clean(record?.id, 40),
    working_name: firstText(fields, ["working_name", "display_name", "Display Name", "nickname", "Nickname", "name", "Name"]),
    model_lookup_key: firstText(fields, ["model_lookup_key", "model_code", "Model Code", "unique_key"]),
    status,
    active: /^active$/i.test(status),
    ...(canRecoverLegacyDriveModel(record) ? { drive_recovery_eligible: true } : {}),
    lane: primaryModelLane(fields, lanes),
    lanes,
    folder_name: firstText(fields, ["folder_name"]),
    drive_folder_id: firstText(fields, ["drive_folder_id"]),
    drive_folder_url: firstText(fields, ["drive_folder_url"]),
    folder_path: firstText(fields, ["source_folder"]),
    folder_scope_key: firstText(fields, ["folder_scope_key"]),
  };
}

export function inferModelLanes(fields = {}) {
  const lanes = [];
  if (fields.can_work_public === true) lanes.push("public");
  if (fields.can_work_private === true) lanes.push("private");
  const salesLayer = firstText(fields, ["sales_layer"]).toLowerCase();
  const scope = firstText(fields, ["folder_scope_key"]).toLowerCase();
  const privateTier = firstText(fields, ["private_tier"]).toLowerCase();
  const exclusiveGroup = firstText(fields, ["exclusive_group"]).toLowerCase();
  if ((salesLayer.includes("public") || scope.startsWith("public:")) && !lanes.includes("public")) lanes.push("public");
  if ((salesLayer.includes("private") || salesLayer.includes("sigil") || scope.startsWith("private:")) && !lanes.includes("private")) lanes.push("private");
  if ((salesLayer.includes("exclusive") || scope.startsWith("exclusive:") || privateTier.includes("exclusive") || exclusiveGroup) && !lanes.includes("exclusive")) lanes.push("exclusive");
  if (scope.startsWith("exclusive:") && !lanes.includes("private")) lanes.push("private");
  if (salesLayer.includes("both")) {
    if (!lanes.includes("public")) lanes.push("public");
    if (!lanes.includes("private")) lanes.push("private");
  }
  return lanes;
}

function primaryModelLane(fields = {}, lanes = []) {
  const scope = firstText(fields, ["folder_scope_key"]).toLowerCase();
  if (scope.startsWith("exclusive:")) return "exclusive";
  if (scope.startsWith("public:")) return "public";
  if (scope.startsWith("private:")) return "private";
  if (lanes.includes("exclusive") && !lanes.includes("public")) return "exclusive";
  if (lanes.length === 1) return lanes[0];
  return lanes.length > 1 ? "both" : "";
}

export async function searchApprovedDriveModelCandidates(env, q, lane = 'all') {
  return searchDriveDirectory(env, clean(q,120), normalizeLane(lane));
}

async function searchDriveDirectory(env, q, lane) {
  const url = new URL(DRIVE_SEARCH_PATH, "https://model-drive-directory.internal");
  url.searchParams.set("q", q);
  url.searchParams.set("lane", lane);
  const response = await driveDirectoryFetch(env, url, { method: "GET" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) return {
    ok: false,
    status: response.status,
    error: clean(data.error, 120),
    reason_code: clean(data.reason_code, 80),
    items: [],
  };
  const items = Array.isArray(data.items) ? data.items.map(safeDriveCandidate).filter(Boolean) : [];
  return { ok: true, items };
}

async function resolveDriveDirectory(env, driveFolderId) {
  const url = new URL(DRIVE_RESOLVE_PATH, "https://model-drive-directory.internal");
  const body = JSON.stringify({ drive_folder_id: driveFolderId });
  const response = await driveDirectoryFetch(env, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const data = await response.json().catch(() => ({}));
  return response.ok && data.ok !== false
    ? { ok: true, item: safeDriveCandidate(data.item) }
    : { ok: false, status: response.status, error: clean(data.error, 120) || "drive_folder_not_approved" };
}

// Revalidate an existing canonical model's exact folder against the approved
// server-owned directory. This does not materialize models or mutate approvals.
export async function resolveApprovedDrivePrivateWork(env, driveFolderId) {
  const id = clean(driveFolderId, 180);
  if (!/^[A-Za-z0-9_-]{10,180}$/.test(id)) return { ok: false, status: 409, error: "drive_folder_id_invalid" };
  let result;
  try { result = await resolveDriveDirectory(env, id); }
  catch { return { ok: false, status: 503, error: "drive_directory_unavailable" }; }
  if (!result.ok) return { ok: false, status: result.status >= 500 ? 503 : 409, error: result.error };
  if (!result.item || result.item.drive_folder_id !== id) return { ok: false, status: 409, error: "drive_folder_identity_mismatch" };
  return { ok: true, level: inferDrivePrivateServiceLevel(result.item), folder: result.item };
}

function safeDriveCandidate(item) {
  if (!item || !/^[A-Za-z0-9_-]{10,180}$/.test(clean(item.drive_folder_id, 180))) return null;
  const lane = normalizeLane(item.lane);
  if (lane === "all") return null;
  return {
    source: "drive",
    materialized: false,
    model_record_id: "",
    working_name: clean(item.folder_name, 240),
    model_lookup_key: clean(item.folder_scope_key, 300),
    status: "Drive only",
    active: false,
    lane,
    lanes: lane === "exclusive" ? ["exclusive", "private"] : [lane],
    folder_name: clean(item.folder_name, 240),
    drive_folder_id: clean(item.drive_folder_id, 180),
    drive_folder_url: safeHttpsUrl(item.drive_folder_url),
    folder_path: clean(item.folder_path, 1200),
    folder_scope_key: clean(item.folder_scope_key, 300),
    drive_priority: item.drive_priority === 'primary' ? 'primary' : item.drive_priority === 'fallback' ? 'fallback' : '',
    match_kind: item.match_kind === 'exact' ? 'exact' : 'similar',
  };
}

export async function readModelLinkDrivePreview(env, url) {
  const folderId = url.searchParams.get("folder") || "";
  const fileId = url.searchParams.get("file");
  const validId = /^[A-Za-z0-9_-]{10,160}$/;
  if (!validId.test(folderId) || (fileId !== null && !validId.test(fileId))) {
    return json({ ok: false, error: "invalid_drive_preview" }, 400);
  }
  const path = fileId ? "admin-media-file" : "admin-media-list";
  const upstream = await driveDirectoryFetch(env, new URL("/__internal/model-drive/" + path, "https://model-drive-directory.internal"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ drive_folder_id: folderId, ...(fileId ? { file_id: fileId } : {}) }),
  }).catch(() => null);
  if (!upstream?.ok) {
    return json({ ok: false, error: "drive_preview_unavailable" }, upstream?.status === 404 ? 404 : 503);
  }
  if (fileId) {
    const mime = upstream.headers.get("content-type")?.split(";")[0];
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(mime)) {
      await upstream.body?.cancel();
      return json({ ok: false, error: "drive_preview_image_unavailable" }, 415);
    }
    return new Response(upstream.body, { headers: {
      "content-type": mime, "cache-control": "private, no-store",
      "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "no-referrer",
    } });
  }
  const data = await upstream.json().catch(() => null);
  if (!data?.ok || !Array.isArray(data.items)) return json({ ok: false, error: "drive_preview_unavailable" }, 503);
  const ids = [...new Set(data.items.filter(item => item?.kind === "photo" && item.preview_available && validId.test(item.file_id)).map(item => item.file_id))];
  return json({ ok: true, photos: ids.slice(0, 5).map(id =>
    "/internal/admin/model-link/photos?" + new URLSearchParams({ folder: folderId, file: id })
  ) }, 200);
}

async function driveDirectoryFetch(env, internalUrl, init = {}) {
  if (env.MODEL_DRIVE_DIRECTORY && typeof env.MODEL_DRIVE_DIRECTORY.fetch === "function") {
    return env.MODEL_DRIVE_DIRECTORY.fetch(new Request(internalUrl.toString(), init));
  }

  const remoteUrl = new URL(`${internalUrl.pathname}${internalUrl.search}`, REMOTE_DRIVE_DIRECTORY);
  const method = String(init.method || "GET").toUpperCase();
  const body = typeof init.body === "string" ? init.body : "";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodyHash = await sha256Hex(body);
  const canonical = `${timestamp}\n${method}\n${remoteUrl.pathname}\n${remoteUrl.search}\n${bodyHash}`;
  const secret = clean(env.MODEL_DRIVE_DIRECTORY_SECRET || env.AIRTABLE_API_KEY, 6000);
  if (!secret) return json({ ok: false, error: "model_drive_directory_auth_unavailable" }, 503);
  const signature = await hmacHex(secret, canonical);
  const headers = new Headers(init.headers || {});
  headers.set("x-mmd-model-drive-ts", timestamp);
  headers.set("x-mmd-model-drive-signature", signature);
  headers.set("accept", "application/json");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(remoteUrl, { ...init, method, body: method === "GET" ? undefined : body, headers, signal: controller.signal });
  } catch {
    return json({ ok: false, error: "model_drive_directory_unavailable" }, 503);
  } finally {
    clearTimeout(timeout);
  }
}

async function findCanonicalByDriveFolder(env, driveFolderId, folderScopeKey) {
  const records = new Map();
  for (const formula of [
    `{drive_folder_id}="${escapeFormula(driveFolderId)}"`,
    folderScopeKey ? `{folder_scope_key}="${escapeFormula(folderScopeKey)}"` : "",
  ].filter(Boolean)) {
    const result = await airtableList(env, modelsTable(env), formula, 4);
    if (result.schemaError) continue;
    if (!result.ok) return { ok: false, status: result.status || 503, records: [] };
    for (const record of result.records) records.set(record.id, record);
  }
  return { ok: true, records: [...records.values()] };
}

export function inferDrivePrivateAccessFolder(folder = {}) {
  const lane = normalizeLane(folder?.lane);
  if (lane === "exclusive") return "exclusive";
  if (lane !== "private") return "";

  const path = clean(folder?.folder_path || folder?.source_folder || folder?.folder_name, 1400)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\\/]+/g, " ")
    .replace(/[^a-z0-9ก-๙]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!path) return "";
  // Access tier and work format are separate axes.
  // Package/group ancestors decide access. Nested VIP/PN folders decide work
  // capability in inferDrivePrivateServiceLevel().
  if (path.includes("exclusive") || path.includes("black card")) return "exclusive";
  if (path.includes("standard package") || path.includes("standard models") || path.includes("standard model") || path.includes("lite")) return "standard";
  if (path.includes("premium package") || path.includes("premium models") || path.includes("premium model")) return "premium";
  if (path.includes("vip package") || path.includes("vip models") || path.includes("vip model")) return "vip";
  if (path.includes("standard")) return "standard";
  if (path.includes("premium")) return "premium";
  if (/(^| )vip( |$)/.test(path)) return "vip";
  return "";
}

export function inferDrivePrivateServiceLevel(folder = {}) {
  const lane = normalizeLane(folder?.lane);
  if (lane !== "private" && lane !== "exclusive") return "";
  const path = clean(folder?.folder_path || folder?.source_folder || folder?.folder_name, 1400)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\\/]+/g, " ")
    .replace(/[^a-z0-9ก-๙]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!path) return "";
  if (path.includes("exclusive vip") || /(^| )vip( |$)/.test(path)) return "vip";
  if (path.includes("exclusive pn") || /(^| )pn( |$)/.test(path)) return "pn";
  return "";
}

async function createCanonicalModelFromDrive(env, folder, actor) {
  const lane = normalizeLane(folder.lane);
  const actorId = clean(actor?.id || actor?.email || "owner", 80) || "owner";
  const privateServiceLevel = inferDrivePrivateServiceLevel(folder);
  const privateAccessFolder = inferDrivePrivateAccessFolder(folder);
  const fields = {
    working_name: clean(folder.folder_name, 240),
    status: "Active",
    unique_key: `drive:${clean(folder.drive_folder_id, 180)}`,
    folder_name: clean(folder.folder_name, 240),
    drive_folder_id: clean(folder.drive_folder_id, 180),
    drive_folder_url: safeHttpsUrl(folder.drive_folder_url),
    source_folder: clean(folder.folder_path, 1200),
    raw_import_tag: "drive_lazy_materialized_v1",
    folder_scope_key: clean(folder.folder_scope_key, 300) || `${lane}:drive:${clean(folder.drive_folder_id, 180)}`,
    can_work_public: lane === "public",
    can_work_private: lane === "private" || lane === "exclusive",
    ...(lane === "private" || lane === "exclusive" ? {
      sales_layer: "private",
      visibility: "private",
      ...(privateAccessFolder ? {
        private_tier: privateAccessFolder === "exclusive"
          ? "Exclusive Models"
          : privateAccessFolder === "vip"
            ? "VIP Models"
            : privateAccessFolder === "premium"
              ? "Premium Models"
              : "Standard Models",
        model_tier: privateAccessFolder === "exclusive"
          ? "Exclusive Models"
          : privateAccessFolder === "vip"
            ? "VIP Models"
            : privateAccessFolder === "premium"
              ? "Premium Models"
              : "Standard Models",
      } : {}),
    } : {}),
    ...(privateServiceLevel ? {
      private_service_level: privateServiceLevel.toUpperCase(),
      private_work_format: privateServiceLevel === "vip" ? "VIP + PN" : "PN",
      approved_for_private_sales: true,
    } : {}),
  };

  const result = await airtableCreate(env, modelsTable(env), fields, true);
  if (!result.ok) return result;
  console.log(JSON.stringify({
    event: "model_drive_lazy_materialized",
    model_record_id: result.record?.id || "",
    drive_folder_id: fields.drive_folder_id,
    lane,
    actor: actorId,
  }));
  return result;
}

async function airtableList(env, table, formula, pageSize = 20) {
  const apiKey = clean(env.AIRTABLE_API_KEY, 6000);
  const baseId = clean(env.AIRTABLE_BASE_ID, 120);
  if (!apiKey || !baseId || !table) return { ok: false, status: 503, records: [] };
  const params = new URLSearchParams({ pageSize: String(pageSize), maxRecords: String(pageSize) });
  if (formula) params.set("filterByFormula", formula);
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}?${params}`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = JSON.stringify(data || {});
    return { ok: false, status: response.status, schemaError: response.status === 422 || /unknown field|invalid.*field/i.test(detail), records: [] };
  }
  return { ok: true, status: 200, records: Array.isArray(data.records) ? data.records : [] };
}

async function airtableCreate(env, table, fields, typecast = false) {
  const apiKey = clean(env.AIRTABLE_API_KEY, 6000);
  const baseId = clean(env.AIRTABLE_BASE_ID, 120);
  if (!apiKey || !baseId || !table) return { ok: false, status: 503 };
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ fields, typecast }),
  });
  const data = await response.json().catch(() => ({}));
  return response.ok
    ? { ok: true, status: 200, record: data }
    : { ok: false, status: response.status, error: clean(data?.error?.message || data?.error?.type || "canonical_model_create_failed", 240) };
}

function modelsTable(env) {
  return clean(env.AIRTABLE_TABLE_MODELS || MODELS_TABLE_DEFAULT, 120) || MODELS_TABLE_DEFAULT;
}

function laneAllows(lanes, lane) {
  const wanted = normalizeLane(lane);
  return wanted === "all" || (Array.isArray(lanes) && lanes.includes(wanted));
}

function normalizeLane(value) {
  const lane = clean(value, 20).toLowerCase();
  return lane === "public" || lane === "private" || lane === "exclusive" ? lane : "all";
}

function firstText(fields, names) {
  for (const name of names) {
    const value = fields?.[name];
    if (Array.isArray(value) && value.length) {
      const first = value[0];
      const text = first && typeof first === "object" ? clean(first.name || first.id || first.value) : clean(first);
      if (text) return text;
    } else if (value !== undefined && value !== null && clean(value)) return clean(value);
  }
  return "";
}

function safeHttpsUrl(value) {
  const raw = clean(value, 2048);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.href.slice(0, 2048) : "";
  } catch { return ""; }
}

function escapeFormula(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return bytesToHex(new Uint8Array(signature));
}

async function sha256Hex(data) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return bytesToHex(new Uint8Array(digest));
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function clean(value, max = 1000) {
  return String(value == null ? "" : value)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, private",
    },
  });
}
