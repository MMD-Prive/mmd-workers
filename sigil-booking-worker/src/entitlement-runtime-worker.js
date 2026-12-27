import { resolveDiscoveryViewer, visibilityRequirements } from "./customer-discovery-policy.js";
import { preparePublicRequest, verifyPublicOwner, protectPublicOwnerFromPrivateWrite } from "./public-booking-owner.js";
import { authorizePublicBooking, paidPublicMembership } from "./public-booking-membership.js";
import { resolveBookingViewer } from "./customer-discovery-policy.js";
import bookingWorker, { sanitizeModelForBooking, withBrowserCors } from "./index.js";
import { resolveMemberEntitlements } from "../../auth-worker/src/member-entitlement-resolver.js";
import { allowedCustomerModelFolders, protectedCustomerModelAccess, safeSearchIntent } from "./customer-search-policy.js";
import { currentPrivateAccess } from "./current-private-access.js";

const AIRTABLE_API = "https://api.airtable.com/v0";
const CLIENT_RESOLVE_PATH = "/sigil/api/client/resolve";
const BOOKING_INTAKE_PATH = "/sigil/api/booking/intake";
const BOOKING_CONFIRM_PATH = "/__internal/booking/confirm";
const MODEL_SEARCH_PATH = "/sigil/api/models/search";

export default {
  async fetch(request, env, ctx, memberContext = null) {
    const url = new URL(request.url);
    const path = normalizePath(url.pathname);
    const method = request.method.toUpperCase();

    if (method === "POST" && [CLIENT_RESOLVE_PATH,BOOKING_INTAKE_PATH].includes(path)) {
      const blocked=await protectPublicOwnerFromPrivateWrite(request,env);
      if(blocked)return withBrowserCors(blocked,request,env);
    }

    if (method === "POST" && path === BOOKING_CONFIRM_PATH) {
      return handleTrustedBookingConfirm(request, env);
    }

    if ((method === "GET" || method === "POST") && path === MODEL_SEARCH_PATH) {
      return bookingWorker.fetch(request, env, ctx, memberContext);
    }

    if (method === "POST" && path === CLIENT_RESOLVE_PATH) {
      const body = await request.clone().json().catch(() => ({}));
      const privateResolve = clean(body.lane || body.model_scope).toLowerCase() === "private";
      const publicAuthorization = privateResolve ? null : await authorizePublicBooking(request,env);
      if (publicAuthorization && !publicAuthorization.ok) return withBrowserCors(json({ok:false,error:publicAuthorization.error},publicAuthorization.status),request,env);
      let effectiveRequest=request, effectiveContext=memberContext;
      if (publicAuthorization) {
        try {
          const prepared=await preparePublicRequest(env,body,publicAuthorization);
          effectiveRequest=new Request(request,{body:JSON.stringify(prepared.body)});
          effectiveContext={...memberContext,publicBookingOwner:prepared.owner,publicAccess:accessFromSnapshot(publicAuthorization.snapshot)};
        } catch(error) { return withBrowserCors(json({ok:false,error:error.status?error.message:"membership_status_unavailable"},error.status||503),request,env); }
      }
      const response = await bookingWorker.fetch(effectiveRequest, env, ctx, effectiveContext);
      if (!response.ok) return response;
      const payload = await response.clone().json().catch(() => null);
      if (!payload?.ok) return response;
      const canonical = publicAuthorization ? {snapshot:publicAuthorization.snapshot,response:accessFromSnapshot(publicAuthorization.snapshot)} : await resolveCanonicalAccess(env, body).catch(() => failClosedAccess());
      await persistCanonicalAccess(env, payload, canonical).catch(() => null);
      const headers = new Headers(response.headers);
      headers.set("content-type", "application/json; charset=utf-8");
      headers.set("cache-control", "no-store");
      return new Response(JSON.stringify({ ...payload, ...canonical.response, entitlement_snapshot: canonical.snapshot }), { status: response.status, headers });
    }

    if (method === "POST" && path === BOOKING_INTAKE_PATH) {
      return handleCanonicalBookingIntake(request, env, ctx, memberContext);
    }

    return bookingWorker.fetch(request, env, ctx, memberContext);
  },
};

async function handleCanonicalBookingIntake(request, env, ctx, memberContext = null) {
  let body = await request.clone().json().catch(() => ({}));
  let bookingRef = clean(body.booking_ref || body.request_id);
  const sessionId = clean(body.session_id);
  const isPrivate = clean(body.lane || body.model_scope).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") === "private";
  // Authenticate BEFORE reading/upserting a draft or sending a notification.
  const publicAuthorization = isPrivate ? null : await authorizePublicBooking(request, env);
  if (publicAuthorization && !publicAuthorization.ok) return withBrowserCors(json({ok:false,error:publicAuthorization.error},publicAuthorization.status),request,env);
  let publicOwner=null;
  if (publicAuthorization) {
    try { const prepared=await preparePublicRequest(env,body,publicAuthorization); body=prepared.body;bookingRef=body.booking_ref;publicOwner=prepared.owner; }
    catch(error) { return withBrowserCors(json({ok:false,error:error.status?error.message:"membership_status_unavailable"},error.status||503),request,env); }
  }
  const identity = publicAuthorization?.viewer || (isPrivate ? await resolveBookingViewer(request,env) : null);
  const trustedContext = { ...memberContext, bookingIdentity: identity?.ok ? identity.perRename : null, publicBookingOwner:publicOwner };
  const stored = await readBookingRequest(env, { bookingRef, sessionId }).catch(() => null);
  let parsed = parseJson(stored?.fields?.resolver_payload_json);
  if (memberContext?.memberRecordId) parsed = { ...parsed, access: { ...parsed?.access, member_record_id: memberContext.memberRecordId } };
  let snapshot = publicAuthorization?.snapshot || parsed?.entitlement_snapshot;
  if (publicAuthorization) parsed = {kind:"booking_intake", entitlement_snapshot:snapshot, saved_at:new Date().toISOString()};
  const privateIntake = clean(body.lane || body.model_scope).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") === "private";
  if (privateIntake) {
    const canonical = await currentPrivateAccess(request, env, clean(parsed?.access?.member_record_id));
    const allowedFolders = canonical.allowedFolders;
    const reject = (error, status) => withBrowserCors(json({ ok: false, error }, status), request, env);
    if (!allowedFolders.length) return reject("private_requires_current_entitlement", 403);
    const requestedFolder = clean(body.selected_access_folder || body.access_folder).toLowerCase();
    if (requestedFolder && !allowedFolders.includes(requestedFolder)) return reject("selected_model_unavailable", 422);
    const selectedModelId = clean(body.selected_model_id || body.resolved_model_key);
    if (selectedModelId) {
      const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || "Models";
      const rows = await airtableList(env, table, `RECORD_ID()=${formulaText(selectedModelId)}`, 2).catch(() => []);
      const requirements = visibilityRequirements(rows);
      const viewer = canonical.viewerRef && Object.values(requirements).some(Boolean)
        ? await resolveDiscoveryViewer(request, env, requirements) || canonical.viewerRef : canonical.viewerRef;
      const intent = safeSearchIntent({ ...(body.resolver_payload_json?.filters || {}), ...body });
      const model = rows.length === 1 && clean(rows[0].id) === selectedModelId && !intent.errors.length
        ? sanitizeModelForBooking(rows[0], {
          scope: "private", privateAllowed: true,
          allowedFolders: requestedFolder ? [requestedFolder] : allowedFolders,
          customerLane: intent.customer_lane, workLane: intent.work_lane, profileFilters: intent.profile_filters,
          viewerRef: viewer, env,
        }) : null;
      if (!model) return reject("selected_model_unavailable", 422);
    }
    snapshot = canonical.snapshot;
    parsed = { ...parsed, entitlement_snapshot: snapshot, saved_at: new Date().toISOString() };
  }

  const safeBody = { ...body };
  if (privateIntake) {
    safeBody.client_contact = clean(stored?.fields?.client_contact || stored?.fields?.["Contact Value"]);
    safeBody.line_or_member_id = clean(memberContext?.memberId || stored?.fields?.line_or_member_id);
  }
  if (snapshot?.schema_version === "my_mmd_entitlement_resolver_v1") {
    const access = accessFromSnapshot(snapshot);
    safeBody.resolver_payload_json = parsed;
    safeBody.member_status = access.member_status;
    safeBody.access_scope = access.access_scope;
    safeBody.private_allowed = access.can_search_private_models;
  } else {
    safeBody.resolver_payload_json = { kind: "booking_intake", entitlement_snapshot: resolveMemberEntitlements([]), fail_closed: true, saved_at: new Date().toISOString() };
    safeBody.member_status = "unknown";
    safeBody.access_scope = "public_only";
    safeBody.private_allowed = false;
  }

  // Only the authenticated service entry may attach a signed request owner.
  if (memberContext?.ownerMetadata) {
    safeBody.resolver_payload_json = { ...safeBody.resolver_payload_json, my_mmd_owner: memberContext.ownerMetadata };
  }
  const safeRequest = new Request(request, {
    body: JSON.stringify(safeBody),
    headers: withJsonContentType(request.headers),
  });
  return bookingWorker.fetch(safeRequest, env, ctx, trustedContext);
}

async function handleTrustedBookingConfirm(request, env) {
  requireAirtable(env);
  if (!validInternalToken(request, env)) return json({ ok: false, error: "unauthorized" }, 401);

  const body = await request.json().catch(() => ({}));
  const bookingRef = clean(body.booking_ref || body.request_id);
  const sessionId = clean(body.session_id);
  if (!bookingRef && !sessionId) return json({ ok: false, error: "booking_reference_required" }, 400);

  const row = await readBookingRequest(env, { bookingRef, sessionId });
  if (!row?.id) return json({ ok: false, error: "booking_not_found" }, 404);
  const fields = row.fields || {};

  const owner=parseJson(fields.resolver_payload_json)?.public_booking_owner;
  let canonical;
  if (owner) {
    if (!await verifyPublicOwner(env,clean(fields.booking_ref || fields["Request ID"]),owner)) return json({ok:false,error:"booking_owner_invalid"},409);
    const access=await currentPrivateAccess(request,env,owner.member_record_id,owner.member_ref,{throwOnUnavailable:true}).catch(()=>null);
    if (!access || access.viewerRef!==owner.member_ref) return json({ok:false,error:"membership_status_unavailable"},503);
    canonical={snapshot:access.snapshot,response:accessFromSnapshot(access.snapshot)};
  } else {
    // Legacy contact fields and member_booking_owner_v2 do not contain a
    // verified binding to one Members record. Never turn an email/LINE match
    // into confirmation authority, including for previously confirmed rows.
    // Keep the record unchanged for explicit ownership review/migration.
    return json({ok:false,error:"booking_owner_review_required"},409);
  }
  const bookingAccess = bookingAccessFromSnapshot(canonical.snapshot, clean(fields.lane || fields.model_scope || body.lane || "public"));
  const payment = await verifyBookingPayment(env, {
    paymentRef: clean(body.payment_ref || fields.payment_ref),
    sessionId: clean(sessionId || fields.session_id),
    bookingRef: clean(bookingRef || fields.booking_ref),
  }).catch(() => ({ verified: false, reason: "payment_lookup_failed" }));

  const entitlementValid = bookingAccess.allowed === true && (!owner || paidPublicMembership(canonical.snapshot));
  const paymentVerified = payment.verified === true;
  if (!entitlementValid || !paymentVerified) {
    return json({
      ok: false,
      error: !entitlementValid ? "entitlement_not_valid_for_booking" : "payment_not_verified",
      entitlement_valid: entitlementValid,
      payment_verified: paymentVerified,
      payment_reason: payment.reason || null,
    }, 409);
  }

  const confirmedAt = new Date().toISOString();
  const locked = {
    schema_version: "booking_entitlement_snapshot_v1",
    confirmed_at: confirmedAt,
    booking_ref: clean(bookingRef || fields.booking_ref),
    session_id: clean(sessionId || fields.session_id),
    booking_access: bookingAccess,
    payment_verification: { verified: true, payment_ref: payment.payment_ref || null, status: payment.status || null },
    entitlement_snapshot: canonical.snapshot,
  };

  await airtablePatch(env, env.AIRTABLE_TABLE_BOOKING_REQUESTS_ID || "SIGIL Booking Requests", row.id, {
    "Request Status": "Confirmed",
    confirmed_at: confirmedAt,
    entitlement_snapshot_at_confirm: JSON.stringify(locked),
    entitlement_valid_at_confirm: true,
    payment_verified_at_confirm: true,
    honor_after_expiry: true,
  });

  return json({
    ok: true,
    booking_ref: locked.booking_ref,
    session_id: locked.session_id,
    confirmed_at: confirmedAt,
    honor_after_expiry: true,
    booking_access: bookingAccess,
  });
}

async function resolveCanonicalAccess(env, body) {
  requireAirtable(env);
  const email = clean(body.client_contact || body.email).toLowerCase();
  const line = clean(body.line_or_member_id || body.line_id || body.member_id);
  const filters = [];
  if (email.includes("@")) filters.push(`LOWER({member_email})=${formulaText(email)}`);
  if (line) filters.push(`{line_user_id}=${formulaText(line)}`, `{memberstack_id}=${formulaText(line)}`);
  if (!filters.length) return failClosedAccess();
  const table = env.AIRTABLE_TABLE_ENTITLEMENTS_ID || env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || "MMD — Member Entitlements";
  const rows = await airtableList(env, table, filters.length === 1 ? filters[0] : `OR(${filters.join(",")})`, 100);
  const snapshot = resolveMemberEntitlements(rows.map((row) => ({ ...row, fields: { ...(row.fields || {}), member_status: row.fields?.member_lifecycle_status || row.fields?.member_status } })));
  return { snapshot, response: accessFromSnapshot(snapshot) };
}

function accessFromSnapshot(snapshot) {
  const access = snapshot?.access || {};
  const active = Array.isArray(snapshot?.capability_state?.active) ? snapshot.capability_state.active : [];
  const grace = Array.isArray(snapshot?.capability_state?.grace) ? snapshot.capability_state.grace : [];
  const allowedModelFolders = allowedCustomerModelFolders(snapshot);
  const privateAllowed = allowedModelFolders.length > 0;
  const protectedReviewRequired = protectedCustomerModelAccess(snapshot);
  const memberStatus = snapshot?.member_blocked ? "blocked" : active.length ? "active" : grace.length ? "grace" : "expired";
  return {
    member_status: memberStatus,
    membership_tier: String(access.private_visibility_envelope || ""),
    access_scope: privateAllowed ? "public_private" : "public_only",
    can_search_public_models: Boolean(access.public_service_access || access.guest_pass_access || privateAllowed || protectedReviewRequired),
    can_search_private_models: privateAllowed,
    allowed_model_folders: allowedModelFolders,
    visibility_enforced: true,
    model_visibility_policy_version: "sigil-customer-search-v1",
    protected_model_review_required: protectedReviewRequired,
    next_required_action: privateAllowed ? "continue_booking" : protectedReviewRequired ? "per_review_for_protected_models" : "signup_or_continue_public",
  };
}

function bookingAccessFromSnapshot(snapshot, laneRaw) {
  const lane = clean(laneRaw).toLowerCase().replace(/-/g, "_");
  const access = snapshot?.access || {};
  if (!snapshot || snapshot.schema_version !== "my_mmd_entitlement_resolver_v1" || snapshot.member_blocked) {
    return { lane, allowed: false, public_booking: false, private_booking: false, red_card_request: false, reason: "fail_closed" };
  }
  const privateBooking = String(access.private_visibility_envelope || "none") !== "none";
  const redCard = access.red_card_request_lane === true;
  const guest = access.guest_pass_access === true;
  const publicBooking = access.public_service_access === true || guest || privateBooking;
  if (["red_card", "redcard", "exclusive_request"].includes(lane)) {
    return { lane: "red_card", allowed: redCard, public_booking: publicBooking, private_booking: false, red_card_request: redCard, reason: redCard ? "red_card_or_black_card_active" : "red_card_required" };
  }
  if (lane === "private") {
    return { lane, allowed: privateBooking, public_booking: publicBooking, private_booking: privateBooking, red_card_request: redCard, reason: privateBooking ? "private_entitlement_active" : "private_entitlement_required" };
  }
  return { lane: "public", allowed: publicBooking, public_booking: publicBooking, private_booking: false, red_card_request: redCard, guest_pass_access: guest, reason: publicBooking ? "public_or_guest_or_private_active" : "public_access_required" };
}

function failClosedAccess() {
  const snapshot = resolveMemberEntitlements([]);
  return { snapshot, response: { member_status: "unknown", membership_tier: "", access_scope: "public_only", can_search_public_models: false, can_search_private_models: false, allowed_model_folders: [], visibility_enforced: true, model_visibility_policy_version: "sigil-customer-search-v1", protected_model_review_required: false, next_required_action: "signup_or_continue_public" } };
}

async function persistCanonicalAccess(env, payload, canonical) {
  const bookingRef = clean(payload.booking_ref);
  if (!bookingRef) return;
  const table = env.AIRTABLE_TABLE_BOOKING_REQUESTS_ID || "SIGIL Booking Requests";
  const rows = await airtableList(env, table, `{booking_ref}=${formulaText(bookingRef)}`, 1);
  const row = rows[0];
  if (!row?.id) return;
  const response = canonical.response;
  const prior = parseJson(row?.fields?.resolver_payload_json);
  await airtablePatch(env, table, row.id, {
    member_status: response.member_status,
    access_scope: response.access_scope,
    "Private Allowed": response.can_search_private_models,
    resolver_payload_json: JSON.stringify({
      ...prior,
      kind: "client_resolve",
      schema_version: canonical.snapshot.schema_version,
      entitlement_snapshot: canonical.snapshot,
      saved_at: new Date().toISOString(),
    }),
  });
}

async function verifyBookingPayment(env, { paymentRef, sessionId, bookingRef }) {
  const table = env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || "Payments";
  const candidates = [];
  if (paymentRef) candidates.push(`{payment_ref}=${formulaText(paymentRef)}`, `{Payment Reference}=${formulaText(paymentRef)}`);
  if (sessionId) candidates.push(`{session_id}=${formulaText(sessionId)}`, `{Session ID}=${formulaText(sessionId)}`);
  if (bookingRef) candidates.push(`{booking_ref}=${formulaText(bookingRef)}`, `{Booking Reference}=${formulaText(bookingRef)}`);
  for (const formula of candidates) {
    try {
      const rows = await airtableList(env, table, formula, 10);
      for (const row of rows) {
        const f = row.fields || {};
        const status = clean(f.status || f.payment_status || f["Payment Status"] || f["Verification Status"]).toLowerCase();
        const amount = Number(f.amount_thb ?? f.amount ?? f["Amount THB"] ?? 0);
        if (["verified", "paid", "confirmed", "approved", "success", "completed"].includes(status) && amount >= 0) {
          return { verified: true, payment_ref: clean(f.payment_ref || f["Payment Reference"] || paymentRef), status };
        }
      }
    } catch {}
  }
  return { verified: false, reason: "verified_payment_not_found" };
}

async function readBookingRequest(env, { bookingRef, sessionId }) {
  if (!bookingRef && !sessionId) return null;
  const table = env.AIRTABLE_TABLE_BOOKING_REQUESTS_ID || "SIGIL Booking Requests";
  const checks = [];
  if (bookingRef) checks.push(`{booking_ref}=${formulaText(bookingRef)}`, `{Request ID}=${formulaText(bookingRef)}`);
  if (sessionId) checks.push(`{session_id}=${formulaText(sessionId)}`);
  for (const formula of checks) {
    try {
      const rows = await airtableList(env, table, formula, 1);
      if (rows[0]) return rows[0];
    } catch {}
  }
  return null;
}

async function airtableList(env, table, formula, maxRecords) {
  const qs = new URLSearchParams({ maxRecords: String(maxRecords), pageSize: String(Math.min(maxRecords, 100)) });
  if (formula) qs.set("filterByFormula", formula);
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}?${qs.toString()}`, { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` } });
  if (!response.ok) throw new Error(`airtable_${response.status}`);
  const data = await response.json();
  return Array.isArray(data.records) ? data.records : [];
}

async function airtablePatch(env, table, recordId, fields) {
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) throw new Error(`airtable_${response.status}`);
}

function validInternalToken(request, env) {
  const expected = clean(env.INTERNAL_TOKEN || env.CONFIRM_KEY);
  if (!expected) return false;
  const actual = clean(request.headers.get("x-mmd-internal-token") || request.headers.get("x-confirm-key") || request.headers.get("authorization")).replace(/^Bearer\s+/i, "");
  return actual === expected;
}
function withJsonContentType(headers) {
  const next = new Headers(headers);
  next.set("content-type", "application/json");
  return next;
}
function parseJson(value) {
  if (!value) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(String(value)); } catch { return null; }
}
function requireAirtable(env) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("airtable_config_missing");
}
function formulaText(value) {
  return `"${clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
function normalizePath(pathname = "") {
  const path = String(pathname || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}
function clean(value) { return String(value ?? "").trim(); }
function json(payload, status = 200) { return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }); }
