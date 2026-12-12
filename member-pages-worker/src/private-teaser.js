import { modelVisibilityAllowsMember } from "./model-discovery-viewer.js";
import { PROFILE_DEPOSIT_LANE, bookingLanePin, currentProfileLane, profileDepositFields, profileDepositMatches, profileMediaConsent, profileClipAvailable, profileModelAllowsAutomaticPrivate, profileBookingMember, profileMediaBinding } from "./private-preview.js";
import { readMemberAppSession } from "./member-app-api.js";
import { readEntitlementSnapshot } from "../../auth-worker/src/my-mmd-runtime-index.js";
import { resolveModelSalesOffer } from "../../shared/model-sales-control-v1.mjs";
import { assertPrivateObject, privateBucket } from "../../shared/private-media.mjs";

const PROFILE_MEDIA = "/api/member/app/profile-media";
const PROFILE_MEDIA_ID = /^media_(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const PREFIX = "/api/member/app/private-teaser/";
const AIRTABLE_API = "https://api.airtable.com/v0";
const DEFAULT_CLIENTS = "tblVv58TCbwh5j1fS";
const DEFAULT_MEDIA = "MMD — Model Media Assets";
const DEFAULT_RULES = "MMD — Model Offer Rules";
const DEFAULT_GRANTS = "MMD — Private Flash Preview Grants";
const DEFAULT_MODELS_TABLE = "tblI4B0bI446vp9GX";
const MODELS_WORKING_NAME_FIELD = "fldShiT60bmCxFxRu";
const TEASER_GRANT_TTL_MS = 15 * 60 * 1000;
const MAX_TEASER_ASSETS_PER_KIND = 5;

export function isProfileMediaRequest(input) {
  return new URL(input instanceof Request ? input.url : String(input)).pathname === PROFILE_MEDIA;
}

export async function handleProfileMedia(request, env) {
  if (!["GET","HEAD"].includes(request.method)) return json({ok:false},405,{allow:"GET, HEAD"});
  const identity = await readMemberAppSession(request,env);
  if (!identity?.lineUserId || !identity.memberExists || !identity.memberId || identity.readGraceOnly) return json({ok:false,error:{code:"MEMBER_SESSION_REQUIRED"}},401);
  const url = new URL(request.url);
  const modelId = url.searchParams.get("model_id") || "";
  const mediaId = url.searchParams.get("media") || "";
  if (!profileBookingMember(identity)) return json({ok:false},403);
  if (url.searchParams.getAll("model_id").length!==1 || url.searchParams.getAll("media").length>1) return json({ok:false},400);
  if (!/^rec[a-z0-9]{14}$/i.test(modelId) || (mediaId && !PROFILE_MEDIA_ID.test(mediaId))) return json({ok:false},400);
  const audienceField = env.PROFILE_MEDIA_AUDIENCE_FIELD;
  if (!audienceField) return json({ok:false,error:{code:"PROFILE_MEDIA_POLICY_UNCONFIGURED"}},503);
  try {
    // The member and the model must pass the same server-side offer and
    // entitlement checks used by the member discovery viewer.
    if (!await modelVisibilityAllowsMember(env, identity, modelId)) return json({ok:false},404);
    const context = await resolveTeaserContext(env,identity.lineUserId,modelId,"companion");
    if (!context.ok) return json({ok:false},404);
    const table = env.AIRTABLE_TABLE_MODEL_MEDIA_ASSETS || env.AIRTABLE_TABLE_MODEL_MEDIA || DEFAULT_MEDIA;
    const filter = `FIND('${formula(modelId)}',ARRAYJOIN({Model}))`;
    const readRows = () => list(env,table,mediaId ? `AND(${filter},{media_id}='${formula(mediaId)}')` : filter,100,true);
    const visibleRows = records => records.filter(({fields:f}) => PROFILE_MEDIA_ID.test(f?.media_id)
      && records.filter(row => row.fields?.media_id===f.media_id).length===1
      && (!mediaId || f.media_id === mediaId) && f?.[audienceField] === "members_only"
      && f.public_safe === false && f.private_safe === true && f.review_status === "approved"
      && links(f.Model).length === 1 && links(f.Model)[0] === modelId
      && f.r2_bucket === "mmd-private-model-media" && ["private_gallery","flash_preview"].includes(f.media_type)
      && /^(?:image\/(?:jpeg|png|webp)|video\/mp4)$/.test(f.file_type));
    // The QA entrypoint supplies both checks. Preserve standalone member policy outside QA.
    const currentMember=async()=>{
      if (!env.PROFILE_CURRENT_WORK_LANE && !env.PROFILE_MODEL_ALLOWED) return true;
      return Boolean(await currentProfileLane(env));
    };
    const approved=visibleRows(await readRows());
    if (!mediaId) {
      const media = approved.map(({fields}) => ({
        media_id:fields.media_id, kind:fields.file_type === "video/mp4" ? "clip" : "photo",
      }));
      if (!await currentMember()) return json({ok:false},403);
      return json({ok:true,media});
    }
    if (approved.length !== 1) return json({ok:false},404);
    const asset = await assertPrivateObject(env,approved[0],true);
    const headers = noStore({"content-type":asset.contentType,"x-content-type-options":"nosniff",
      "content-disposition":"inline","accept-ranges":"bytes","content-length":String(asset.size)});
    if (request.method === "HEAD") return await currentMember() ? new Response(null,{headers}) : json({ok:false},403);
    const requested = request.headers.get("range");
    let range;
    if (requested) {
      const pieces = /^bytes=(\d*)-(\d*)$/.exec(requested);
      const start = pieces?.[1] ? Number(pieces[1]) : Math.max(0,asset.size - Number(pieces?.[2] || 0));
      const end = pieces?.[1] && pieces[2] ? Math.min(asset.size-1,Number(pieces[2])) : asset.size-1;
      if (!pieces || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= asset.size) {
        return new Response(null,{status:416,headers:noStore({"content-range":`bytes */${asset.size}`})});
      }
      range = {offset:start,length:end-start+1};
      headers["content-range"] = `bytes ${start}-${end}/${asset.size}`;
      headers["content-length"] = String(range.length);
    }
    const object = await privateBucket(env).get(asset.key,range ? {range} : undefined);
    // Re-read the consent and session after fetching the object, including range requests.
    const fresh=await readMemberAppSession(request,env);
    const latest=visibleRows(await readRows());
    if (!object?.body || object.customMetadata?.sha256!==asset.sha256 ||
        object.customMetadata?.model_record_id!==modelId || object.customMetadata?.media_id!==mediaId ||
        latest.length!==1 || latest[0].id!==approved[0].id ||
        latest[0].fields.private_original_key!==asset.key || latest[0].fields.file_size_bytes!==asset.size ||
        latest[0].fields.file_type!==asset.contentType ||
        !profileBookingMember(fresh)||fresh.memberId!==identity.memberId||fresh.lineUserId!==identity.lineUserId||
        !await modelVisibilityAllowsMember(env,fresh,modelId) ||
        (env.PROFILE_MODEL_ALLOWED && await env.PROFILE_MODEL_ALLOWED(modelId)!==true) ||
        !await currentMember()) {
      await object?.body?.cancel?.();
      return json({ok:false},404);
    }
    return new Response(object.body,{status:range ? 206 : 200,headers});
  } catch {
    return json({ok:false,error:{code:"PROFILE_MEDIA_UNAVAILABLE"}},503);
  }
}

export function isPrivateTeaserRequest(input) {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname.replace(/\/+$/, "");
  return path === `${PREFIX}availability` || path === `${PREFIX}grant`;
}

// This is deliberately a verified-member API, not a public catalogue API.
// It returns counts only; no asset ids, storage identifiers, or thumbnails.
export async function handlePrivateTeaser(request, env = {}) {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (!isPrivateTeaserRequest(request)) return json({ ok:false, error:{ code:"NOT_FOUND" } }, 404);
  const expected = path.endsWith("/availability") ? "GET" : "POST";
  if (request.method !== expected) return json({ ok:false, error:{ code:"METHOD_NOT_ALLOWED" } }, 405, { allow:expected });
  if (expected === "POST" && (!isFirstParty(request) || !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || ""))) {
    return json({ ok:false, error:{ code:"ORIGIN_OR_JSON_REQUIRED" } }, 403);
  }

  const identity = await readMemberAppSession(request, env);
  if (!identity?.lineUserId) return json({ ok:false, error:{ code:"MEMBER_SESSION_REQUIRED" } }, 401);

  const input = expected === "GET"
    ? Object.fromEntries(new URL(request.url).searchParams)
    : await request.json().catch(() => null);
  const suppliedModelId = recordId(input?.model_id || input?.model_record_id);
  const modelSlug = publicSlug(input?.model_slug || input?.model);
  const workLane = publicWorkLane(input?.work_lane || input?.service_lane || input?.service_type);
  if (!suppliedModelId && !modelSlug) return json({ ok:false, error:{ code:"MODEL_REQUIRED" } }, 400);

  try {
    // A customer-facing page has a safe display slug, never an Airtable record id.
    const modelId = suppliedModelId || await resolvePublicModelSlug(env, modelSlug);
    if (!modelId || !await modelVisibilityAllowsMember(env, identity, modelId)) {
      return json({ ok:true, availability:{ eligible:false, reason:"MODEL_UNAVAILABLE" } });
    }
    if (input?.purpose === PROFILE_DEPOSIT_LANE) {
      if (!profileBookingMember(identity)) return json({ok:false,error:{code:"ACTIVE_MEMBER_REQUIRED"}},403);
      if (env.PROFILE_BOOKING_MEDIA_ENABLED !== "true") return json({ok:false,error:{code:"PROFILE_MEDIA_DISABLED"}},423);
      return await profileDepositAction(env,identity.lineUserId,modelId,input,expected);
    }
    const context = await resolveTeaserContext(env, identity.lineUserId, modelId, workLane);
    if (!context.ok) return json({ ok:true, availability:{ eligible:false, reason:context.reason } });
    const kind = previewKind(input?.preview_kind || input?.kind);
    const assets = await eligibleAssets(env, modelId, kind);
    if (expected === "GET") {
      const counts = countByKind(assets);
      return json({
        ok:true,
        availability:{
          eligible: counts.private_pic + counts.private_clip > 0,
          pic_count: counts.private_pic,
          clip_count: counts.private_clip,
          // Presentation must never use this as entitlement or price evidence.
          sales_rule_version: context.offer.rule_version,
        },
      });
    }

    if (!kind) return json({ ok:false, error:{ code:"PREVIEW_KIND_REQUIRED" } }, 400);
    const selected = assets.find((asset) => asset.kind === kind);
    if (!selected) return json({ ok:true, grant:null, availability:{ eligible:false, reason:"NO_APPROVED_TEASER" } });
    const grant = await createTeaserGrant(env, {
      clientId:context.clientId,
      modelId,
      asset:selected,
      workLane,
    });
    return json({ ok:true, grant });
  } catch (error) {
    const status = Number(error?.status || 503);
    const code = clean(error?.code || "PRIVATE_TEASER_UNAVAILABLE", 80).toUpperCase();
    return json({ ok:false, error:{ code } }, Number.isInteger(status) && status >= 400 && status < 600 ? status : 503);
  }
}

async function profileDepositAction(env, lineUserId, modelId, input, method) {
  const booking = clean(input.booking,160);
  if (!/^[a-z0-9][a-z0-9_.:-]{0,159}$/i.test(booking) || !/^rec[a-z0-9]{14}$/i.test(modelId)) {
    return json({ok:false,error:{code:"EXACT_BOOKING_REQUIRED"}},400);
  }
  const deny = () => json({ok:true,availability:{eligible:false}});
  const clientId = await resolveClient(env,lineUserId);
  if (!clientId) return deny();
  const workLane = await currentProfileLane(env);
  if (!workLane) return deny();
  const fields = profileDepositFields(env);
  const readReceipt = async () => {
    const sessions = await list(env,env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX",
      `{${fields.sessionId || "session_id"}}='${formula(booking)}'`,2,true);
    if (sessions.length !== 1) return null;
    const session = sessions[0];
    const payments = await list(env,env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ",
      `{${fields.paymentSession || "session_id"}}='${formula(booking)}'`,100,true);
    const receipts = payments.map(payment => ({
      modelId,workLane,bookingRef:booking,sessionRecordId:session.id,paymentRecordId:payment.id,
      verificationRef:clean(payment.fields?.[fields.paymentOfficialRef || "official_verification_ref"],220),
      payment,
    })).filter(candidate => /^rec[a-z0-9]{14}$/i.test(candidate.sessionRecordId)
      && /^rec[a-z0-9]{14}$/i.test(candidate.paymentRecordId)
      && profileDepositMatches(candidate,clientId,session,candidate.payment,fields));
    return receipts.length === 1 ? receipts[0] : null;
  };
  const receipt=await readReceipt();
  if (!receipt || !await profileModelAllowsAutomaticPrivate(env,modelId)) return deny();
  const kind = previewKind(input.kind);
  if (method === "POST" && !kind) return json({ok:false,error:{code:"PREVIEW_KIND_REQUIRED"}},400);
  let assets = await eligibleAssets(env,modelId,kind,true);
  if (assets.some(asset => asset.kind === "private_clip") && !await profileClipAvailable(env,receipt.sessionRecordId,clientId,modelId)) {
    assets = assets.filter(asset => asset.kind !== "private_clip");
  }
  if (method === "GET") {
    if (await currentProfileLane(env) !== workLane) return deny();
    const counts = countByKind(assets);
    return json({ok:true,availability:{eligible:assets.length > 0,pic_count:counts.private_pic,clip_count:counts.private_clip}});
  }
  if (!assets.length) return deny();
  // The reservation may have changed during the asset reads.
  const latest=await readReceipt();
  if (!latest || ["sessionRecordId","paymentRecordId","verificationRef"].some(k=>latest[k]!==receipt[k]) ||
      (env.PROFILE_MODEL_ALLOWED && await env.PROFILE_MODEL_ALLOWED(modelId)!==true) ||
      await currentProfileLane(env)!==workLane) return deny();
  return json({ok:true,grant:await createTeaserGrant(env,{clientId,modelId,workLane,asset:assets[0],receipt})});
}

async function resolveTeaserContext(env, lineUserId, modelId, workLane) {
  const clientId = await resolveClient(env, lineUserId);
  if (!clientId) return { ok:false, reason:"CLIENT_IDENTITY_UNRESOLVED" };
  const entitlement = await readEntitlementSnapshot(env, { line_user_id:lineUserId });
  if (entitlement?.source_status !== "verified" || entitlement?.fail_closed !== true || entitlement?.member_blocked === true) {
    return { ok:false, reason:"ENTITLEMENT_UNAVAILABLE" };
  }
  const ruleFilter = `FIND('${formula(modelId)}',ARRAYJOIN({Model}))`;
  const rules = await list(env, env.AIRTABLE_TABLE_MODEL_OFFER_RULES_ID || env.AIRTABLE_TABLE_MODEL_OFFER_RULES || DEFAULT_RULES, ruleFilter, 100);
  const relevant = rules.filter((record) => links(record?.fields?.Model || record?.fields?.model).includes(modelId));
  // No Model Offer Rule means no automated Teaser. Legacy visibility is not a grant.
  if (!relevant.length) return { ok:false, reason:"MODEL_OFFER_NOT_CONFIGURED" };
  const offer = resolveModelSalesOffer({
    model_id:modelId,
    client_id:clientId,
    requested_at:new Date().toISOString(),
    work_lane:workLane,
    entitlement_snapshot:entitlement,
    rules:relevant,
  });
  if (offer?.sellable !== true || offer?.visibility === "off" || offer?.requires_per_approval === true) {
    return { ok:false, reason:"MODEL_OFFER_NOT_ELIGIBLE" };
  }
  return { ok:true, clientId, offer };
}

async function eligibleAssets(env, modelId, requestedKind = "", profile = false) {
  const filterByFormula = `FIND('${formula(modelId)}',ARRAYJOIN({Model}))`;
  const records = await list(env, env.AIRTABLE_TABLE_MODEL_MEDIA_ASSETS || env.AIRTABLE_TABLE_MODEL_MEDIA || DEFAULT_MEDIA, filterByFormula, 100);
  const output = [];
  for (const record of records) {
    const f = record?.fields || {};
    if (f.review_status !== "approved" || (profile ? !profileMediaConsent(f,env) || links(f.Model).length !== 1 || links(f.Model)[0] !== modelId : f.teaser_safe !== true || ["members_only","deposit_only"].includes(f[env.PROFILE_MEDIA_AUDIENCE_FIELD])) || !["flash_preview", "private_gallery"].includes(f.media_type)) continue;
    const kind = f.file_type === "video/mp4" ? "private_clip" : /^image\/(?:jpeg|png|webp)$/.test(String(f.file_type || "")) ? "private_pic" : "";
    if (!kind || (requestedKind && requestedKind !== kind)) continue;
    if (output.filter((entry) => entry.kind === kind).length >= MAX_TEASER_ASSETS_PER_KIND) continue;
    try {
      const verified = await assertPrivateObject(env, record, profile, kind);
      const binding = profile ? await profileMediaBinding(record.id,verified.key) : "";
      output.push({ recordId:record.id, kind, sha256:verified.sha256, binding });
    } catch {
      // A stale/modified object never becomes an availability signal.
    }
  }
  return output;
}

async function createTeaserGrant(env, input) {
  const token = base64Url(`${crypto.randomUUID()}:${Date.now()}`);
  const tokenHash = await sha256(token);
  const grantId = `teaser_grant_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + TEASER_GRANT_TTL_MS).toISOString();
  const fields = grantFields(env);
  const receipt = input.receipt;
  const lane = receipt ? PROFILE_DEPOSIT_LANE : "private_teaser";
  const record = await create(env, env.AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS || DEFAULT_GRANTS, {
    [fields.grantId]:grantId,
    [fields.client]:[input.clientId],
    [fields.model]:[input.modelId],
    [fields.session]:receipt ? [receipt.sessionRecordId] : [],
    [fields.payment]:receipt ? [receipt.paymentRecordId] : [],
    [fields.mediaAsset]:[input.asset.recordId],
    [fields.grantStatus]:"active",
    [fields.requiredGate]:receipt ? lane : "verified_prebooking_eligibility",
    [fields.depositVerified]:Boolean(receipt),
    [fields.officialVerificationRef]:receipt?.verificationRef || "",
    [fields.durationSec]:input.asset.kind === "private_pic" ? 3 : 0,
    [fields.viewLimit]:1,
    [fields.viewCount]:0,
    [fields.previewTokenHash]:tokenHash,
    [fields.signedUrlStatus]:"not_issued",
    [fields.expiresAt]:expiresAt,
    [fields.watermarkCode]:grantId.slice(-8),
    [fields.authorizedBy]:"member-pages-worker:private-teaser-v1",
    [fields.authorizedAt]:new Date().toISOString(),
    [fields.grantNote]:receipt ? "verified booking deposit" : "verified pre-booking teaser",
    [fields.payloadJson]:JSON.stringify({
      access_lane:lane,
      authorization_basis:receipt ? lane : "verified_prebooking_eligibility",
      preview_kind:input.asset.kind,
      consume_on:input.asset.kind === "private_pic" ? "open" : "play_start",
      work_lane:input.workLane,
      token_storage:"sha256_hash_only",
      media_sha256:input.asset.sha256,
      ...(receipt ? {media_binding_sha256:input.asset.binding,
        booking_sha256:await bookingLanePin(receipt.bookingRef,receipt.workLane)} : {}),
    }),
  });
  if (!record?.id) throw failure("TEASER_GRANT_WRITE_FAILED", 503);
  return {
    status:"active",
    expires_at:expiresAt,
    preview_kind:input.asset.kind,
    duration_sec:input.asset.kind === "private_pic" ? 3 : null,
    view_limit:1,
    consume_on:input.asset.kind === "private_pic" ? "open" : "play_start",
    viewer_url:`${receipt ? "/api/member/app/private-preview" : "/my-mmd/private-preview"}/view#t=${encodeURIComponent(token)}`,
  };
}

function grantFields(env) {
  return {
    grantId:env.AT_FLASH_GRANTS__GRANT_ID || "grant_id", client:env.AT_FLASH_GRANTS__CLIENT || "Client", model:env.AT_FLASH_GRANTS__MODEL || "Model",
    session:env.AT_FLASH_GRANTS__SESSION || "Session", payment:env.AT_FLASH_GRANTS__PAYMENT || "Payment", mediaAsset:env.AT_FLASH_GRANTS__MEDIA_ASSET || "Media Asset",
    grantStatus:env.AT_FLASH_GRANTS__GRANT_STATUS || "grant_status", requiredGate:env.AT_FLASH_GRANTS__REQUIRED_GATE || "required_gate",
    depositVerified:env.AT_FLASH_GRANTS__DEPOSIT_VERIFIED || "deposit_verified", officialVerificationRef:env.AT_FLASH_GRANTS__OFFICIAL_VERIFICATION_REF || "official_verification_ref",
    durationSec:env.AT_FLASH_GRANTS__DURATION_SEC || "duration_sec", viewLimit:env.AT_FLASH_GRANTS__VIEW_LIMIT || "view_limit", viewCount:env.AT_FLASH_GRANTS__VIEW_COUNT || "view_count",
    previewTokenHash:env.AT_FLASH_GRANTS__PREVIEW_TOKEN_HASH || "preview_token_hash", signedUrlStatus:env.AT_FLASH_GRANTS__SIGNED_URL_STATUS || "signed_url_status",
    expiresAt:env.AT_FLASH_GRANTS__EXPIRES_AT || "expires_at", watermarkCode:env.AT_FLASH_GRANTS__WATERMARK_CODE || "watermark_code",
    authorizedBy:env.AT_FLASH_GRANTS__AUTHORIZED_BY || "authorized_by", authorizedAt:env.AT_FLASH_GRANTS__AUTHORIZED_AT || "authorized_at",
    grantNote:env.AT_FLASH_GRANTS__GRANT_NOTE || "grant_note", payloadJson:env.AT_FLASH_GRANTS__PAYLOAD_JSON || "payload_json",
  };
}

async function resolveClient(env, lineUserId) {
  const records = await list(env, env.AIRTABLE_TABLE_CLIENTS || DEFAULT_CLIENTS, `{line_user_id}='${formula(lineUserId)}'`, 2);
  const f = records[0]?.fields || {};
  if (records.length !== 1 || f.blocked === true || [f.status,f.client_status,f.member_status].some((value) => /^(blocked|suspended|revoked)$/i.test(String(value || "")))) return "";
  return records[0].id;
}
async function resolvePublicModelSlug(env, slug) {
  if (!slug) return "";
  const table = env.AIRTABLE_TABLE_MODELS || DEFAULT_MODELS_TABLE;
  let offset = "", seen = 0, match = "";
  do {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "100"); url.searchParams.set("returnFieldsByFieldId", "true"); url.searchParams.append("fields[]", MODELS_WORKING_NAME_FIELD);
    if (offset) url.searchParams.set("offset", offset);
    const response = await airtable(env, table, "", { url });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload?.records)) throw failure("TEASER_REGISTRY_UNAVAILABLE", 503);
    seen += payload.records.length;
    for (const record of payload.records) {
      if (publicSlug(record?.fields?.[MODELS_WORKING_NAME_FIELD]) !== slug) continue;
      if (match && match !== record.id) return ""; // display name ambiguity fails closed
      match = record.id;
    }
    offset = clean(payload.offset, 160);
  } while (offset && seen < 500);
  return recordId(match);
}
async function list(env, table, filterByFormula, maxRecords, strict = false) {
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  if (filterByFormula) url.searchParams.set("filterByFormula", filterByFormula);
  url.searchParams.set("maxRecords", String(maxRecords));
  const response = await airtable(env, table, "", { url });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.records)) throw failure("TEASER_REGISTRY_UNAVAILABLE", 503);
  if (strict && (payload.offset || payload.records.length >= maxRecords)) throw failure("PROFILE_BOOKING_AMBIGUOUS",409);
  return payload.records;
}
async function create(env, table, fields) {
  const response = await airtable(env, table, "", { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ fields, typecast:false }) });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw failure("TEASER_GRANT_WRITE_FAILED", 503);
  return payload;
}
async function airtable(env, table, id = "", init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw failure("TEASER_REGISTRY_UNAVAILABLE", 503);
  const url = init.url || new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}${id ? `/${encodeURIComponent(id)}` : ""}`);
  const headers = new Headers(init.headers || {}); headers.set("authorization", `Bearer ${env.AIRTABLE_API_KEY}`); headers.set("accept", "application/json");
  return (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(new Request(url, { ...init, headers }));
}
function isFirstParty(request) { const origin = request.headers.get("origin"); return origin === new URL(request.url).origin && ["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(origin); }
function recordId(value) { const id = clean(value, 100); return /^rec[a-zA-Z0-9]+$/.test(id) ? id : ""; }
function publicSlug(value) { return clean(value, 120).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 100); }
function publicWorkLane(value) { return clean(value, 80).toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "companion"; }
function previewKind(value) { const token = clean(value, 40).toLowerCase().replace(/[\s-]+/g, "_"); return ["private_pic", "image"].includes(token) ? "private_pic" : ["private_clip", "video", "clip"].includes(token) ? "private_clip" : ""; }
function countByKind(items) { return { private_pic:items.filter((item) => item.kind === "private_pic").length, private_clip:items.filter((item) => item.kind === "private_clip").length }; }
function links(value) { return Array.isArray(value) ? value.map(String) : value ? [String(value)] : []; }
function formula(value) { return String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }
function clean(value, max = 500) { return String(value ?? "").trim().slice(0, max); }
function failure(code, status) { return Object.assign(new Error(code), { code, status }); }
function base64Url(value) { return btoa(String(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
async function sha256(value) { const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
function noStore(extra = {}) { return { "cache-control":"no-store, private, max-age=0", pragma:"no-cache", "referrer-policy":"no-referrer", ...extra }; }
function json(body, status = 200, extra = {}) { return Response.json(body, { status, headers:noStore(extra) }); }
