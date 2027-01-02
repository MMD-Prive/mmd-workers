const PATH = "/__internal/member-drive/reconcile";
const ACTIVE_ROLES = new Set(["owner", "organizer", "fileOrganizer", "writer", "commenter", "reader"]);

export function isDriveReconcileRequest(request) {
  try { return request.method === "POST" && new URL(request.url).pathname === PATH; } catch { return false; }
}

export async function handleDriveReconcile(request, env = {}) {
  if (!authorized(request, env)) return json({ ok: false, error: "unauthorized" }, 401);
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.member_email);
  if (!email) return json({ ok: false, error: "member_email_required" }, 400);

  const actions = body?.actions && typeof body.actions === "object" ? body.actions : {};
  // Defense in depth: stale/legacy callers cannot delete a permission, even
  // if the upstream Worker has not yet been updated. Reject the whole write
  // rather than partially applying a mixed request.
  if (body?.mode !== "inspect" && Array.isArray(actions.revoke) && actions.revoke.length &&
      body?.lifecycle_guard !== true) {
    return json({ ok: false, review_required: true, error: "drive_revoke_requires_guarded_lifecycle_review" }, 409);
  }
  const source = primarySource(env);
  if (!source) return json({ ok: false, error: "drive_reconciler_not_configured" }, 503);
  const token = await accessToken(source).catch(() => "");
  if (!token) return json({ ok: false, error: "drive_oauth_failed" }, 503);

  if (body?.mode === "inspect") {
    const driveLayers = [];
    const permissionSafety = {};
    for (const layer of ["standard", "premium"]) {
      const folderId = layer === "standard" ? source.standard_folder_id : source.premium_folder_id;
      if (!folderId) { permissionSafety[layer] = "not_configured"; continue; }
      const permissions = await listPermissions(token, folderId).catch(() => null);
      if (!permissions) return json({ ok: false, error: "drive_permissions_read_failed" }, 503);
      const matches = matchingPermissions(permissions, email);
      const active = matches.some(p => ACTIVE_ROLES.has(String(p.role || "")));
      permissionSafety[layer] = permissionSafetyFor(matches);
      if (active) driveLayers.push(layer);
    }
    return json({ ok: true, authority: "downstream_observation_only", drive_layers: driveLayers, permission_safety: permissionSafety });
  }

  const results = [];
  for (const layer of ["standard", "premium"]) {
    const folderId = layer === "standard" ? source.standard_folder_id : source.premium_folder_id;
    const desired = actionForLayer(actions, layer);
    if (!folderId) {
      results.push({ layer, ok: false, action: body?.lifecycle_guard === true ? desired : "none", reason: "folder_not_configured" });
      continue;
    }
    try {
      results.push({ layer, ...(await reconcileFolder(token, folderId, email, desired, body?.lifecycle_guard === true)) });
    } catch {
      results.push({ layer, ok: false, action: desired, reason: "drive_request_failed" });
    }
  }
  const ok = results.every((item) => item.ok || item.action === "none");
  const failure = results.find((item) => !item.ok && item.action !== "none");
  const error = failure ? `drive_${failure.layer}_${failure.action}_${failure.reason || "permission_missing"}` : undefined;
  return json({ ok, error, authority: "my_mmd_entitlement_resolver_v1", results }, ok ? 200 : 409);
}

function actionForLayer(actions, layer) {
  if (Array.isArray(actions.grant) && actions.grant.includes(layer)) return "grant";
  if (Array.isArray(actions.retain) && actions.retain.includes(layer)) return "retain";
  if (Array.isArray(actions.revoke) && actions.revoke.includes(layer)) return "revoke";
  return "none";
}

async function reconcileFolder(token, folderId, email, action, lifecycleGuard = false) {
  if (action === "none") return { ok: true, action };
  const permissions = await listPermissions(token, folderId);
  const matches = matchingPermissions(permissions, email);
  const permission = matches[0];
  const active = permission && ACTIVE_ROLES.has(String(permission.role || ""));
  if (action === "retain") return { ok: Boolean(active), action, permission_present: Boolean(active), folder_id: folderId };
  if (action === "grant") {
    if (active) return { ok: true, action: "retain", permission_present: true, folder_id: folderId };
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ type: "user", role: "reader", emailAddress: email }),
    });
    return permissionResult(response, action, folderId, token, email);
  }
  if (action === "revoke") {
    if (lifecycleGuard && matches.length && permissionSafetyFor(matches) !== "single_reader") return { ok: false, action, reason: "protected_or_ambiguous_permission", folder_id: folderId };
    if (!permission?.id) return { ok: true, action, already_absent: true, folder_id: folderId };
    const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(permission.id)}?supportsAllDrives=true`, {
      method: "DELETE", headers: { authorization: `Bearer ${token}` },
    });
    if (response.status === 404) return { ok: true, action, already_absent: true, folder_id: folderId };
    return permissionResult(response, action, folderId, token, email);
  }
  return { ok: false, action, reason: "unsupported_action", folder_id: folderId };
}

function matchingPermissions(permissions, email) {
  return permissions.filter(p => p.deleted !== true && normalizeEmail(p.emailAddress) === email && String(p.type || "").toLowerCase() === "user");
}

function permissionSafetyFor(matches) {
  if (!matches.length) return "absent";
  if (matches.length !== 1) return "ambiguous";
  const permission = matches[0];
  if (permission.role !== "reader" || !permission.id || permission.permissionDetails?.some(d => d.inherited === true)) return "protected_role_or_inherited";
  // My Drive can omit permissionDetails. Missing metadata is not proof that
  // the permission is direct rather than inherited from a package parent.
  if (!Array.isArray(permission.permissionDetails) || !permission.permissionDetails.length ||
      !permission.permissionDetails.every(d => d.inherited === false)) return "direct_permission_unverified";
  return "single_reader";
}

async function permissionResult(response, action, folderId, token, email) {
  const result = { ok: response.ok, action, folder_id: folderId, http_status: response.status };
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason;
    // A concurrent grant/removal may have won. Never replay a write on
    // conflict, never treat a policy denial as success, and never change roles.
    if (response.status === 409 && (!reason || ["conflict","alreadyExists","duplicate"].includes(reason))) {
      try {
        const current = matchingPermissions(await listPermissions(token, folderId), email);
        const confirmed = action === "grant"
          ? permissionSafetyFor(current) === "single_reader"
          : action === "revoke" && current.length === 0;
        if (confirmed) return { ...result, ok: true, conflict_verified: true };
      } catch { /* Unknown state remains a failure for review. */ }
    }
    result.reason = /^[a-zA-Z]{1,64}$/.test(reason || "") ? reason : `http_${response.status}`;
  }
  return result;
}

async function listPermissions(token, folderId) {
  const url = new URL(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions`);
  url.searchParams.set("fields", "nextPageToken,permissions(id,type,emailAddress,role,deleted,permissionDetails(inherited))");
  url.searchParams.set("pageSize", "100");
  url.searchParams.set("supportsAllDrives", "true");
  const permissions = [];
  const seenTokens = new Set();
  do {
    const response = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload?.permissions)) throw new Error("drive_permissions_failed");
    permissions.push(...payload.permissions);
    if (!payload.nextPageToken) return permissions;
    if (typeof payload.nextPageToken !== "string" || seenTokens.has(payload.nextPageToken)) throw new Error("drive_permissions_incomplete");
    seenTokens.add(payload.nextPageToken);
    url.searchParams.set("pageToken", payload.nextPageToken);
  } while (true);
}
function primarySource(env) {
  const source = { client_id: String(env.GOOGLE_DRIVE_CLIENT_ID || "").trim(), client_secret: String(env.GOOGLE_DRIVE_CLIENT_SECRET || "").trim(), refresh_token: String(env.GOOGLE_DRIVE_REFRESH_TOKEN || "").trim(), standard_folder_id: String(env.DRIVE_STANDARD_PACKAGE_FOLDER_ID || "").trim(), premium_folder_id: String(env.DRIVE_PREMIUM_PACKAGE_FOLDER_ID || "").trim() };
  return source.client_id && source.client_secret && source.refresh_token ? source : null;
}
async function accessToken(source) {
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: source.client_id, client_secret: source.client_secret, refresh_token: source.refresh_token, grant_type: "refresh_token" }) });
  const payload = await response.json().catch(() => ({}));
  return response.ok ? String(payload.access_token || "").trim() : "";
}
function authorized(request, env) {
  const expected = String(env.AUTH_SERVICE_AUTH_TO_MEMBER_PAGES || "").trim();
  const actual = String(request.headers.get("x-mmd-auth-reconcile-secret") || "").trim();
  return Boolean(expected && actual && timingSafeEqual(expected, actual));
}
function timingSafeEqual(a, b) { if (a.length !== b.length) return false; let diff = 0; for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i); return diff === 0; }
function normalizeEmail(value) { const email = String(value || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ""; }
function json(payload, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
