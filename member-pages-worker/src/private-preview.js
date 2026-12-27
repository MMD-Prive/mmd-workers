import { modelVisibilityAllowsMember } from "./model-discovery-viewer.js";
import {
  isSvipPhotoRevealGrantPayload,
  svipPhotoRevealCanServe,
  SVIP_PHOTO_REVEAL_MODE_HEADER,
} from "../../shared/svip-photo-reveal-rollout.mjs";
import { readMemberAppSession } from "./member-app-api.js";
import { assertPrivateObject, privateBucket } from "../../shared/private-media.mjs";
import { privatePreviewPage } from "./private-preview-page.js";

const PREFIX = "/api/member/app/private-preview/";
const AIRTABLE_API = "https://api.airtable.com/v0";
const DEFAULT_CLIENTS = "tblVv58TCbwh5j1fS";
const DEFAULT_GRANTS = "MMD — Private Flash Preview Grants";
const DEFAULT_MEDIA = "MMD — Model Media Assets";
export const PROFILE_DEPOSIT_LANE = "profile_booking_deposit";
const RECORD_ID = /^rec[A-Za-z0-9]{14}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const PROFILE_MEDIA_MAX_BYTES = 25 * 1024 ** 2;

export function profileMediaBinding(recordId, key) {
  return sha256(JSON.stringify([recordId,key]));
}

// Issued by the request-scoped server adapter, never a header or a client field.
export async function currentProfileLane(env) {
  if (typeof env.PROFILE_CURRENT_WORK_LANE !== "function") return null;
  const lane = await env.PROFILE_CURRENT_WORK_LANE();
  return lane === "public_model" || lane === "private_model" ? lane : null;
}

export function bookingLanePin(booking, workLane) {
  return sha256(JSON.stringify([booking, workLane]));
}

export function profileDepositMatches(grant, clientId, session, payment, fields = {}) {
  const s = session?.fields || {};
  const p = payment?.fields || {};
  const clientMatches = value => Array.isArray(value) && value.length === 1 && value[0] === clientId;
  const modelMatches = value => Array.isArray(value) && value.length === 1 && value[0] === grant.modelId;
  const sessionId = clean(s[fields.sessionId || "session_id"],160);
  const amount = Number(p[fields.paymentAmount || "Amount"]);
  return Boolean(sessionId && grant.verificationRef && session?.id === grant.sessionRecordId && payment?.id === grant.paymentRecordId
    && (grant.workLane === "public_model" || grant.workLane === "private_model")
    && s[fields.sessionWorkLane || "model_work_lane"] === grant.workLane
    && (grant.bookingRef === undefined || sessionId === grant.bookingRef)
    && clientMatches(s[fields.sessionClient || "Client"]) && modelMatches(s[fields.sessionModel || "Canonical Model"])
    && clientMatches(p[fields.paymentClient || "Client"])
    && word(s[fields.sessionConfirmation || "confirmation_status"]) === "confirmed"
    && ["deposit_paid","paid","settled"].includes(word(s[fields.sessionPaymentStatus || "payment_status"]))
    && ![s[fields.sessionStatus || "status"],s[fields.sessionLifecycle || "lifecycle_status"]]
      .some(value => /^(cancel|void|refund|reject)/.test(word(value)))
    && clean(p[fields.paymentSession || "session_id"],160) === sessionId
    && word(p[fields.paymentStage || "payment_stage"]) === "deposit"
    && word(p[fields.paymentStatus || "Payment Status"]) === "paid"
    && word(p[fields.paymentVerification || "Verification Status"]) === "verified"
    && Number.isFinite(amount) && amount > 0
    && clean(p[fields.paymentOfficialRef || "official_verification_ref"],220) === grant.verificationRef);
}

async function verifyProfileDeposit(env, grant, clientId) {
  const [session,payment] = await Promise.all([
    get(env,env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX",grant.sessionRecordId),
    get(env,env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ",grant.paymentRecordId),
  ]);
  const fields = profileDepositFields(env);
  return profileDepositMatches(grant,clientId,session,payment,fields)
    && await bookingLanePin(clean(session.fields[fields.sessionId || "session_id"],160),grant.workLane) === grant.bookingSha256
    && await currentProfileLane(env) === grant.workLane;
}

export function profileDepositFields(env) {
  return {
    sessionId:env.AT_SESSIONS__SESSION_ID,
    sessionWorkLane:env.AT_SESSIONS__MODEL_WORK_LANE,
    sessionClient:env.AT_SESSIONS__CLIENT,
    sessionModel:env.AT_SESSIONS__MODEL,
    sessionConfirmation:env.AT_SESSIONS__CONFIRMATION_STATUS,
    sessionPaymentStatus:env.AT_SESSIONS__PAYMENT_STATUS,
    sessionStatus:env.AT_SESSIONS__STATUS,
    sessionLifecycle:env.AT_SESSIONS__LIFECYCLE_STATUS,
    paymentClient:env.AT_PAYMENTS__CLIENT,
    paymentSession:env.AT_PAYMENTS__SESSION_ID,
    paymentStage:env.AT_PAYMENTS__PAYMENT_STAGE,
    paymentStatus:env.AT_PAYMENTS__PAYMENT_STATUS,
    paymentVerification:env.AT_PAYMENTS__VERIFICATION_STATUS,
    paymentAmount:env.AT_PAYMENTS__AMOUNT,
    paymentOfficialRef:env.AT_PAYMENTS__OFFICIAL_VERIFICATION_REF,
  };
}


function profileClipKey(bookingRecordId, clientId, modelId) {
  return [PROFILE_DEPOSIT_LANE,bookingRecordId,clientId,modelId].join(":");
}

export async function profileClipAvailable(env, bookingRecordId, clientId, modelId) {
  const gate = gateStub(env,profileClipKey(bookingRecordId,clientId,modelId));
  const response = await gate.fetch("https://private-preview.internal/status");
  if (response.status === 410) return false;
  if (response.status !== 204) throw new Error("profile_clip_gate_unavailable");
  return true;
}

export function profileBookingMember(identity) {
  return identity?.memberExists === true && Boolean(identity.memberId) && !identity.readGraceOnly
    && word(identity.memberProfile?.membership_status) === "active";
}

export async function profileModelAllowsAutomaticPrivate(env,modelId) {
  const table = env.AIRTABLE_TABLE_MODEL_KEYWORD_PROFILES || "tblk0NqOj3NM5tEjs";
  const rows = await list(env,table,`FIND('${formula(modelId)}',ARRAYJOIN({Model}))`,100);
  const active = rows.filter(row => links(row.fields?.Model).length === 1
    && row.fields.Model[0] === modelId && word(row.fields.status) === "active");
  if (rows.length >= 100 || active.length !== 1) return false;
  const fields = active[0].fields;
  // Policies that require Per approval cannot be issued automatically.
  // A separate, booking-bound approval source is needed for those models.
  return word(fields.deposit_preview_gate) === "none"
    && word(fields.photo_visibility_policy) === "active_eligible_only";
}

export function profileMediaConsent(fields, env) {
  const field = env.PROFILE_MEDIA_AUDIENCE_FIELD;
  return Boolean(field && fields?.[field] === "deposit_only" && fields.public_safe === false);
}

export function isPrivatePreviewRequest(input) {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname.replace(/\/+$/, "");
  return path === `${PREFIX}status` || path === `${PREFIX}consume` || path === `${PREFIX}view` || path === `${PREFIX}resume`;
}

export async function handlePrivatePreview(request, env = {}) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (!isPrivatePreviewRequest(request)) return json({ ok:false, error:{ code:"NOT_FOUND" } }, 404);
  if (path === `${PREFIX}view`) return request.method === "GET" ? privatePreviewPage() : json({ok:false,error:{code:"METHOD_NOT_ALLOWED"}},405);
  const expected = path === `${PREFIX}status` || path === `${PREFIX}resume` ? "GET" : "POST";
  if (request.method !== expected) return json({ ok:false, error:{ code:"METHOD_NOT_ALLOWED" } }, 405, { allow:expected });
  if (expected === "POST" && (request.headers.get("origin") !== new URL(request.url).origin || !["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(new URL(request.url).origin))) return json({ ok:false, error:{code:"ORIGIN_NOT_ALLOWED"}},403);
  if (expected === "POST" && !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "")) return json({ok:false,error:{code:"JSON_REQUIRED"}},415);

  const identity = await readMemberAppSession(request, env);
  if (!identity?.lineUserId) return json({ ok:false, error:{ code:"MEMBER_SESSION_REQUIRED" } }, 401);

  try {
    const clientId = await resolveClient(env, identity.lineUserId);
    if (!clientId) return json({ ok:false, error:{ code:"CLIENT_IDENTITY_UNRESOLVED" } }, 403);

    if (path.endsWith("/resume")) {
      const grantId = clean(new URL(request.url).searchParams.get("g"), 160);
      if (!/^svip_photo_[0-9a-f-]{36}$/i.test(grantId)) return json({ ok:false, error:{ code:"PREVIEW_RESUME_INVALID" } }, 400);
      const grant = await resolveGrantById(env, grantId, clientId);
      if (!grant.ok) return json({ ok:false, error:{ code:grant.code } }, grant.status);
      if (!await modelVisibilityAllowsMember(env, identity, grant.modelId)) {
        return json({ok:false,error:{code:"MODEL_UNAVAILABLE"}},404);
      }
      if (grant.accessLane === PROFILE_DEPOSIT_LANE) return json({ok:false,error:{code:"PREVIEW_RESUME_INVALID"}},400);
      if (grant.svipPhotoReveal && !svipPhotoRevealCanServe(request.headers.get(SVIP_PHOTO_REVEAL_MODE_HEADER))) {
        return json({ ok:false, error:{ code:"PREVIEW_DISABLED" } }, 423);
      }
      // The gate owns the entire resume rotation: mint -> Airtable hash write
      // -> active-token commit. Concurrent callers await the same in-flight
      // promise, so no caller can receive a bearer that another caller kills.
      const gate = gateStub(env, grant.recordId);
      const ttlMs = resumeTtlMs(env.PRIVATE_PREVIEW_RESUME_TTL_MS);
      const rotation = await gate.fetch("https://private-preview.internal/resume", {
        method:"POST",
        headers:{ "content-type":"application/json" },
        body:JSON.stringify({ grantRecordId:grant.recordId, ttlMs }),
      });
      if (rotation.status === 410) return json({ ok:false, error:{ code:"PREVIEW_CONSUMED" } }, 410);
      if (!rotation.ok) return json({ ok:false, error:{ code:"PREVIEW_LOCK_FAILED" } }, 503);
      const claim = await rotation.json().catch(() => ({}));
      const rawToken = clean(claim.token, 200);
      if (!rawToken || (claim.mode !== "reuse" && claim.mode !== "rotate")) {
        return json({ ok:false, error:{ code:"PREVIEW_LOCK_FAILED" } }, 503);
      }
      const target = new URL(`${PREFIX}view`, request.url);
      target.searchParams.set("g", grant.grantId);
      target.hash = `t=${encodeURIComponent(rawToken)}`;
      return new Response(null, {
        status: 303,
        headers: noStoreHeaders({
          location: target.toString(),
          "x-mmd-private-preview-resume": "one-tap-line-verify-v1",
        }),
      });
    }

    const token = path.endsWith("/status")
      ? clean(new URL(request.url).searchParams.get("t"), 4096)
      : clean((await request.json().catch(() => null))?.t, 4096);
    if (!token) return json({ ok:false, error:{ code:"PREVIEW_TOKEN_REQUIRED" } }, 400);

    const grant = await resolveGrant(env, token, clientId);
    if (!grant.ok) return json({ ok:false, error:{ code:grant.code } }, grant.status);
    if (!await modelVisibilityAllowsMember(env, identity, grant.modelId)) {
      return json({ok:false,error:{code:"MODEL_UNAVAILABLE"}},404);
    }
    if (grant.svipPhotoReveal && !svipPhotoRevealCanServe(request.headers.get(SVIP_PHOTO_REVEAL_MODE_HEADER))) {
      return json({ ok:false, error:{ code:"PREVIEW_DISABLED" } }, 423);
    }
    if (grant.accessLane === PROFILE_DEPOSIT_LANE && (!profileBookingMember(identity) || env.PROFILE_BOOKING_MEDIA_ENABLED !== "true" || !await verifyProfileDeposit(env,grant,clientId)
      || !await profileModelAllowsAutomaticPrivate(env,grant.modelId))) {
      return json({ok:false,error:{code:"BOOKING_DEPOSIT_NOT_VERIFIED"}},403);
    }
    if (grant.accessLane === PROFILE_DEPOSIT_LANE && env.PROFILE_MODEL_ALLOWED
      && await env.PROFILE_MODEL_ALLOWED(grant.modelId) !== true) {
      return json({ok:false,error:{code:"MODEL_UNAVAILABLE"}},404);
    }
    // A replacement Profile grant must not reset a clip already opened for this booking.
    const gateKey = grant.accessLane === PROFILE_DEPOSIT_LANE && grant.kind === "private_clip"
      ? profileClipKey(grant.sessionRecordId,clientId,grant.modelId)
      : grant.recordId;
    const gate = gateStub(env,gateKey);
    const asset = await readAsset(env, grant.mediaRecordId, grant.kind, grant.modelId, grant.accessLane);
    const profileDeposit = grant.accessLane === PROFILE_DEPOSIT_LANE;
    if (profileDeposit && (asset.sha256 !== grant.mediaSha256
      || await profileMediaBinding(grant.mediaRecordId,asset.key) !== grant.mediaBinding
      || !Number.isSafeInteger(asset.size) || asset.size < 1 || asset.size > PROFILE_MEDIA_MAX_BYTES)) {
      return json({ok:false,error:{code:"MEDIA_VERSION_CHANGED"}},409);
    }

    if (path.endsWith("/status")) {
      const gateState = await gate.fetch("https://private-preview.internal/status");
      if (gateState.status === 410) return json({ ok:false, error:{ code:"PREVIEW_CONSUMED" } }, 410);
      if (gateState.status !== 204) return json({ok:false,error:{code:"PREVIEW_LOCK_FAILED"}},503);
      return json({ ok:true, preview:{
        kind:grant.kind,
        durationSec:grant.kind === "private_pic" ? 3 : null,
        viewLimit:1,
        consumeOn:grant.kind === "private_pic" ? "open" : "play_start",
        watermark:grant.watermark,
        expiresAt:grant.expiresAt,
        accessLane:grant.accessLane,
      }});
    }

    let body;
    if (profileDeposit) {
      const object = await privateBucket(env).get(asset.key);
      if (!object?.body) return json({ok:false,error:{code:"PRIVATE_MEDIA_UNAVAILABLE"}},404);
      if (object.size !== asset.size || object.httpMetadata?.contentType !== asset.contentType
        || object.customMetadata?.sha256 !== grant.mediaSha256
        || object.customMetadata?.model_record_id !== grant.modelId
        || object.customMetadata?.media_id !== asset.mediaId) {
        await object.body.cancel?.();
        return json({ok:false,error:{code:"MEDIA_VERSION_CHANGED"}},409);
      }
      // Verify the exact bytes handed to the viewer before using the one-use grant.
      body = await new Response(object.body).arrayBuffer();
      if (body.byteLength !== asset.size || await sha256(body) !== grant.mediaSha256) {
        return json({ok:false,error:{code:"MEDIA_VERSION_CHANGED"}},409);
      }
      // A slow object read may cross a cancellation, hide, consent change, or logout.
      // Refuse before taking the single-use lock. Never trust an earlier authorization.
      const fresh = await readMemberAppSession(request,env);
      if (!profileBookingMember(fresh) || fresh.memberId!==identity.memberId
        || fresh.lineUserId!==identity.lineUserId || await resolveClient(env,fresh.lineUserId)!==clientId)
        return json({ok:false,error:{code:"MEMBER_SESSION_REQUIRED"}},403);
      const current = await resolveGrant(env,token,clientId);
      if (!current.ok || current.accessLane!==PROFILE_DEPOSIT_LANE ||
        ["recordId","grantId","modelId","sessionRecordId","paymentRecordId","mediaRecordId","kind",
         "mediaSha256","mediaBinding","bookingSha256","workLane","verificationRef","expiresAt"].some(k=>current[k]!==grant[k]))
        return json({ok:false,error:{code:"PREVIEW_POLICY_CHANGED"}},409);
      if (!await modelVisibilityAllowsMember(env,fresh,grant.modelId) ||
          (env.PROFILE_MODEL_ALLOWED && await env.PROFILE_MODEL_ALLOWED(grant.modelId)!==true))
        return json({ok:false,error:{code:"MODEL_UNAVAILABLE"}},404);
      if (!await verifyProfileDeposit(env,current,clientId) || !await profileModelAllowsAutomaticPrivate(env,current.modelId))
        return json({ok:false,error:{code:"BOOKING_DEPOSIT_NOT_VERIFIED"}},403);
      const latest = await readAsset(env,current.mediaRecordId,current.kind,current.modelId,current.accessLane);
      if (["key","mediaId","sha256","size","contentType"].some(k=>asset[k]!==latest[k]))
        return json({ok:false,error:{code:"MEDIA_VERSION_CHANGED"}},409);
    }

    // Do not spend a grant when the account lost access while the object or policy was loading.
    if (profileDeposit && await currentProfileLane(env) !== grant.workLane)
      return json({ok:false,error:{code:"MODEL_UNAVAILABLE"}},403);
    const locked = await gate.fetch("https://private-preview.internal/consume", {
      method:"POST",
      headers:{ "content-type":"application/json" },
      body:JSON.stringify({ expiresAt:grant.expiresAt, grantRecordId:grant.recordId, clientId, mediaRecordId:grant.mediaRecordId, kind:grant.kind, mediaSha256:asset.sha256 }),
    });
    if (locked.status !== 204) return json({ ok:false, error:{ code:locked.status === 410 ? "PREVIEW_CONSUMED" : "PREVIEW_LOCK_FAILED" } }, locked.status === 410 ? 410 : 503);

    if (!profileDeposit) {
      const object = await privateBucket(env).get(asset.key);
      if (!object?.body) return json({ ok:false, error:{ code:"PRIVATE_MEDIA_UNAVAILABLE" } }, 404);
      if (object.customMetadata?.sha256 !== asset.sha256) return json({ok:false,error:{code:"MEDIA_VERSION_CHANGED"}},409);
      body = object.body;
    }

    // The durable consumption event is already committed atomically. The
    // canonical grant mirror must also succeed before any bytes leave here.
    await logConsumption(env, grant, clientId, asset.sha256);
    await markConsumed(env, grant.recordId);
    const headers = noStoreHeaders({
      "content-type":asset.contentType || (grant.kind === "private_clip" ? "video/mp4" : "image/jpeg"),
      "content-disposition":"inline",
      "x-content-type-options":"nosniff",
      "x-mmd-preview-kind":grant.kind,
      "x-mmd-preview-consumed":"true",
      "x-frame-options":"DENY",
    });
    return new Response(body, { status:200, headers });
  } catch {
    return json({ ok:false, error:{ code:"PRIVATE_PREVIEW_UNAVAILABLE" } }, 503);
  }
}

// Resume bearer rotation is serialized by the gate so that two concurrent
// /resume requests cannot mint competing tokens and invalidate each other.
//
// Bearer rotation protects link freshness only. One-use media access remains
// enforced exclusively by the atomic /consume transaction below.
const RESUME_TTL_DEFAULT_MS = 10_000;
const RESUME_TTL_MIN_MS = 2_000;
const RESUME_TTL_MAX_MS = 120_000;

export function resumeTtlMs(value) {
  const ttl = Number(value);
  if (!Number.isFinite(ttl) || ttl <= 0) return RESUME_TTL_DEFAULT_MS;
  return Math.min(RESUME_TTL_MAX_MS, Math.max(RESUME_TTL_MIN_MS, Math.floor(ttl)));
}

function mintResumeToken() {
  return `${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "")}`;
}

function resumeFailure(code, status = 503) {
  const error = new Error(code);
  error.resumeCode = code;
  error.resumeStatus = status;
  return error;
}

export class PrivatePreviewGate {
  constructor(state, env = {}) {
    this.state = state;
    this.env = env;
    this.rotation = null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/status" && request.method === "GET") {
      const consumed = await this.state.storage.get("consumed");
      return new Response(null, { status:consumed ? 410 : 204, headers:noStoreHeaders() });
    }
    if (url.pathname === "/resume" && request.method === "POST") return this.resume(request);
    if (url.pathname !== "/consume" || request.method !== "POST") return new Response(null, { status:405 });

    // Consume semantics are intentionally unchanged. This transaction remains
    // the sole one-use authority for private media.
    const body = await request.json().catch(() => ({}));
    return this.state.storage.transaction(async txn => {
      if (await txn.get("consumed")) return new Response(null, { status:410, headers:noStoreHeaders() });
      const expiresAt = Date.parse(clean(body.expiresAt, 80));
      if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return new Response(null, { status:410, headers:noStoreHeaders() });
      await txn.put("consumed", {
        at:new Date().toISOString(), outcome:"consumed_before_delivery", grant_record_id:clean(body.grantRecordId,80),
        client_id:clean(body.clientId,80), media_record_id:clean(body.mediaRecordId,80), kind:clean(body.kind,40), media_sha256:clean(body.mediaSha256,64),
      });
      return new Response(null, { status:204, headers:noStoreHeaders() });
    });
  }

  async resume(request) {
    const body = await request.json().catch(() => ({}));
    const grantRecordId = clean(body.grantRecordId, 80);
    if (!/^rec[A-Za-z0-9]+$/.test(grantRecordId)) {
      return Response.json({ ok:false, error:"grant_record_required" }, { status:400, headers:noStoreHeaders() });
    }

    // No await is allowed between this check and assigning this.rotation.
    // That makes the in-flight promise the single owner for this DO instance.
    if (this.rotation) {
      if (this.rotation.grantRecordId !== grantRecordId) {
        return Response.json({ ok:false, error:"rotation_grant_mismatch" }, { status:409, headers:noStoreHeaders() });
      }
      return this.awaitRotation(this.rotation);
    }

    const rotation = {
      grantRecordId,
      ttlMs:resumeTtlMs(body.ttlMs),
      promise:null,
    };
    this.rotation = rotation;
    rotation.promise = this.performResumeRotation(rotation);

    try {
      const result = await rotation.promise;
      return Response.json(result, { headers:noStoreHeaders() });
    } catch (error) {
      return Response.json(
        { ok:false, error:clean(error?.resumeCode || "preview_resume_failed", 120) },
        { status:Number(error?.resumeStatus) || 503, headers:noStoreHeaders() },
      );
    } finally {
      if (this.rotation === rotation) this.rotation = null;
    }
  }

  async awaitRotation(rotation) {
    try {
      const result = await rotation.promise;
      return Response.json(result, { headers:noStoreHeaders() });
    } catch (error) {
      return Response.json(
        { ok:false, error:clean(error?.resumeCode || "preview_resume_failed", 120) },
        { status:Number(error?.resumeStatus) || 503, headers:noStoreHeaders() },
      );
    }
  }

  async performResumeRotation(rotation) {
    if (await this.state.storage.get("consumed")) throw resumeFailure("preview_consumed", 410);

    const active = await this.state.storage.get("active_resume");
    if (active && typeof active.token === "string" && active.token && Number(active.expiresAt) > Date.now()) {
      return { mode:"reuse", token:active.token, expires_at:Number(active.expiresAt) };
    }
    if (active) await this.state.storage.delete("active_resume");

    const rawToken = mintResumeToken();

    // Important ordering invariant:
    // 1) mint only in this DO;
    // 2) persist only the hash to Airtable;
    // 3) commit raw token as active in DO only after Airtable confirms the hash.
    // If the PATCH fails, the promise rejects, no active token is stored, every
    // waiter fails closed, and the next /resume starts a fresh self-healing run.
    try {
      await rotatePreviewToken(this.env, rotation.grantRecordId, rawToken);
    } catch {
      throw resumeFailure("preview_resume_write_failed", 503);
    }

    const expiresAt = Date.now() + rotation.ttlMs;
    try {
      await this.state.storage.transaction(async txn => {
        if (await txn.get("consumed")) throw resumeFailure("preview_consumed", 410);
        await txn.put("active_resume", { token:rawToken, expiresAt });
      });
    } catch (error) {
      if (error?.resumeCode) throw error;
      throw resumeFailure("preview_resume_commit_failed", 503);
    }

    if (typeof this.state.storage.setAlarm === "function") {
      await this.state.storage.setAlarm(expiresAt).catch(() => {});
    }
    return { mode:"rotate", token:rawToken, expires_at:expiresAt };
  }

  async alarm() {
    const active = await this.state.storage.get("active_resume");
    if (!active) return;
    const expiresAt = Number(active.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      await this.state.storage.delete("active_resume");
      return;
    }
    if (typeof this.state.storage.setAlarm === "function") {
      await this.state.storage.setAlarm(expiresAt);
    }
  }
}

function gateStub(env, grantId) {
  if (!env.PRIVATE_PREVIEW_GATE?.idFromName) throw new Error("gate_not_configured");
  return env.PRIVATE_PREVIEW_GATE.get(env.PRIVATE_PREVIEW_GATE.idFromName(grantId));
}
async function sha256(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2,"0")).join("");
}
async function resolveClient(env, lineUserId) {
  const records = await list(env, env.AIRTABLE_TABLE_CLIENTS || DEFAULT_CLIENTS, `{line_user_id}='${formula(lineUserId)}'`, 2);
  const f = records[0]?.fields || {};
  if ([f.status,f.client_status,f.member_status].some(value => /^(blocked|suspended|revoked)$/i.test(String(value || ""))) || f.blocked === true) return "";
  return records.length === 1 ? records[0].id : "";
}
function validateGrantRecord(record, clientId) {
  const f = record?.fields || {};
  const clients = links(f.Client || f.client);
  if (clients.length !== 1 || clients[0] !== clientId) return { ok:false, status:403, code:"PREVIEW_CLIENT_MISMATCH" };
  if (word(f.grant_status) !== "active") return { ok:false, status:410, code:"PREVIEW_CONSUMED" };
  const expiresAt = clean(f.expires_at,80);
  if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now()) return { ok:false, status:410, code:"PREVIEW_EXPIRED" };
  if (f.view_limit !== 1 || !Number.isInteger(f.view_count) || f.view_count !== 0) return { ok:false, status:410, code:"PREVIEW_CONSUMED" };
  const payload = parse(f.payload_json);
  const accessLane = payload.access_lane === "private_teaser" ? "private_teaser" : "private_preview";
  const bookingProfile = payload.access_lane === PROFILE_DEPOSIT_LANE || f.required_gate === PROFILE_DEPOSIT_LANE;
  const sessions = links(f.Session || f.session), payments = links(f.Payment || f.payment);
  const verificationRef = clean(f.official_verification_ref,220);
  if (bookingProfile && (payload.access_lane !== PROFILE_DEPOSIT_LANE || f.required_gate !== PROFILE_DEPOSIT_LANE
    || f.deposit_verified !== true || !verificationRef || sessions.length !== 1 || !RECORD_ID.test(sessions[0])
    || payments.length !== 1 || !RECORD_ID.test(payments[0]))) {
    return {ok:false,status:403,code:"BOOKING_DEPOSIT_NOT_VERIFIED"};
  }
  const kind = ["private_pic","private_clip"].includes(payload.preview_kind) ? payload.preview_kind : "";
  if (!kind) return { ok:false, status:409, code:"PREVIEW_POLICY_MISSING" };
  const mediaSha256 = payload.media_sha256, mediaBinding = payload.media_binding_sha256;
  const bookingSha256 = payload.booking_sha256;
  const workLane = payload.work_lane;
  if (bookingProfile && workLane !== "public_model" && workLane !== "private_model") {
    return {ok:false,status:403,code:"BOOKING_DEPOSIT_NOT_VERIFIED"};
  }
  if (bookingProfile && (typeof bookingSha256 !== "string" || !SHA256.test(bookingSha256)
    || typeof mediaSha256 !== "string" || !SHA256.test(mediaSha256)
    || typeof mediaBinding !== "string" || !SHA256.test(mediaBinding))) {
    return {ok:false,status:409,code:"PREVIEW_POLICY_MISSING"};
  }
  const mediaIds = links(f["Media Asset"] || f.media_asset), models = links(f.Model);
  const grantId = clean(f.grant_id,160);
  if (mediaIds.length !== 1 || models.length !== 1 || !grantId) return { ok:false, status:409, code:"PREVIEW_POLICY_MISSING" };
  return {
    ok:true,
    recordId:record.id,
    grantId,
    kind,
    expiresAt,
    watermark:clean(f.watermark_code,120),
    mediaRecordId:mediaIds[0],
    modelId:models[0],
    accessLane:bookingProfile ? PROFILE_DEPOSIT_LANE : accessLane,
    ...(bookingProfile ? {workLane,sessionRecordId:sessions[0],paymentRecordId:payments[0],verificationRef,mediaSha256,mediaBinding,bookingSha256} : {}),
    svipPhotoReveal:isSvipPhotoRevealGrantPayload(payload),
  };
}
async function resolveGrant(env, token, clientId) {
  const hash = await sha256(token);
  const records = await list(env, env.AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS || DEFAULT_GRANTS, `{preview_token_hash}='${formula(hash)}'`, 2);
  if (records.length !== 1) return { ok:false, status:404, code:"PREVIEW_NOT_FOUND" };
  return validateGrantRecord(records[0], clientId);
}
async function resolveGrantById(env, grantId, clientId) {
  const records = await list(env, env.AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS || DEFAULT_GRANTS, `{grant_id}='${formula(grantId)}'`, 2);
  if (records.length !== 1) return { ok:false, status:404, code:"PREVIEW_NOT_FOUND" };
  return validateGrantRecord(records[0], clientId);
}
async function rotatePreviewToken(env, recordId, rawToken) {
  const hash = await sha256(rawToken);
  const timeoutMs = Math.min(15_000, Math.max(1_000, Number(env.AIRTABLE_REQUEST_TIMEOUT_MS) || 10_000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await airtable(env, env.AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS || DEFAULT_GRANTS, recordId, {
      method:"PATCH",
      headers:{ "content-type":"application/json" },
      body:JSON.stringify({ fields:{ preview_token_hash:hash, signed_url_status:"not_issued" }, typecast:false }),
      signal:controller.signal,
    });
    if (!response.ok) throw new Error("preview_resume_write_failed");
    const result = await response.json();
    if (result.id !== recordId || result.fields?.preview_token_hash !== hash) throw new Error("preview_resume_write_unconfirmed");
  } finally {
    clearTimeout(timer);
  }
}
async function readAsset(env, id, kind, modelId, accessLane = "private_preview") {
  const record = await get(env, env.AIRTABLE_TABLE_MODEL_MEDIA_ASSETS || env.AIRTABLE_TABLE_MODEL_MEDIA || DEFAULT_MEDIA, id);
  const f = record?.fields || {};
  if (links(f.Model).length !== 1 || f.Model[0] !== modelId) throw new Error("media_model_mismatch");
  const profileAudience = env.PROFILE_MEDIA_AUDIENCE_FIELD && f[env.PROFILE_MEDIA_AUDIENCE_FIELD];
  if (accessLane !== PROFILE_DEPOSIT_LANE && ["members_only","deposit_only"].includes(profileAudience)) {
    throw new Error("profile_media_route_required");
  }
  if (accessLane === "private_teaser") {
    if (f.review_status !== "approved" || f.teaser_safe !== true) throw new Error("teaser_media_not_approved");
    return assertPrivateObject(env, record, false, kind);
  }
  if (accessLane === PROFILE_DEPOSIT_LANE) {
    if (record.id !== id || !profileMediaConsent(f,env)) throw new Error("profile_media_consent_required");
    return {...await assertPrivateObject(env, record, true, kind), mediaId:f.media_id};
  }
  return assertPrivateObject(env, record, true, kind);
}
async function markConsumed(env, id) {
  const response = await airtable(env, env.AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS || DEFAULT_GRANTS, id, {
    method:"PATCH", headers:{ "content-type":"application/json" },
    body:JSON.stringify({ fields:{ grant_status:"consumed", view_count:1, signed_url_status:"consumed" }, typecast:false }),
  });
  if (!response.ok) throw new Error("consumption_log_failed");
  const result = await response.json();
  if (result.id !== id || result.fields?.grant_status !== "consumed" || result.fields?.view_count !== 1) throw new Error("consumption_log_unconfirmed");
}
async function logConsumption(env, grant, clientId, mediaSha256) {
  const id = `consumption_${crypto.randomUUID()}`;
  const response = await airtable(env, env.AIRTABLE_TABLE_PRIVATE_MEDIA_CONSUMPTION_LOG || "tblcjjCW0pXvlhNQQ", "", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({fields:{consumption_id:id,Grant:[grant.recordId],"Media Asset":[grant.mediaRecordId],Client:[clientId],Model:[grant.modelId],media_kind:grant.kind,outcome:"consumed",consumed_at:new Date().toISOString(),duration_sec:grant.kind === "private_pic" ? 3 : 0,reason:"consumed_before_delivery",payload_json:JSON.stringify({media_sha256:mediaSha256,gate:"durable_one_use_v1",access_lane:grant.accessLane})},typecast:false}),
  });
  if (!response.ok) throw new Error("consumption_audit_failed");
  const result = await response.json();
  if (!result.id || result.fields?.consumption_id !== id || result.fields?.outcome !== "consumed") throw new Error("consumption_audit_unconfirmed");
}
async function list(env, table, filterByFormula, maxRecords) {
  const u=new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  u.searchParams.set("filterByFormula",filterByFormula);u.searchParams.set("maxRecords",String(maxRecords));
  const r=await airtable(env,table,"",{url:u});const p=await r.json();if(!r.ok||!Array.isArray(p.records))throw new Error("registry_unavailable");return p.records;
}
async function get(env, table, id) {
  const r=await airtable(env,table,id);if(!r.ok)throw new Error("registry_unavailable");return r.json();
}
async function airtable(env, table, id="", init={}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("airtable_not_configured");
  const url=init.url||`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}${id?"/"+encodeURIComponent(id):""}`;
  const headers=new Headers(init.headers||{});headers.set("authorization",`Bearer ${env.AIRTABLE_API_KEY}`);headers.set("accept","application/json");
  return (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP)||fetch)(new Request(url,{...init,headers}));
}
function parse(v){try{return typeof v==="object"&&v?v:JSON.parse(clean(v,20000)||"{}")}catch{return {}}}
function links(v){return Array.isArray(v)?v.map(String):v?[String(v)]:[]}
function formula(v){return String(v||"").replace(/\\/g,"\\\\").replace(/'/g,"\\'")}
function word(v){return clean(v,80).toLowerCase().replace(/[\s-]+/g,"_")}
function clean(v,max=500){return String(v??"").trim().slice(0,max)}
function noStoreHeaders(extra={}){return { "cache-control":"no-store, private, max-age=0", pragma:"no-cache", "referrer-policy":"no-referrer", ...extra }}
function json(body,status=200,extra={}){return Response.json(body,{status,headers:noStoreHeaders(extra)})}
