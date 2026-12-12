import { readEntitlementSnapshot } from "../../auth-worker/src/my-mmd-runtime-index.js";
import { canonicalAudiencesFromSnapshot } from "../../shared/model-sales-control-v1.mjs";
import { CONTACT_KINDS, normalizeVisibilityContact, visibilityContactRef, visibilityMemberRef } from "../../shared/model-visibility.mjs";
import { customerDiscoveryAllowed, visibilityRequirements } from "../../sigil-booking-worker/src/customer-discovery-policy.js";
import { verifyBookingMemberBinding } from "./booking-member-binding.js";
import { readMyMmdVerifiedPointsContext } from "./my-mmd-lifetime-points.js";

export function verifiedLifetimePoints(points) {
  return points?.sourceVerified === true && Number.isFinite(points.earnedTotal) && points.earnedTotal >= 0
    ? points.earnedTotal : null;
}

export async function buildVisibilityViewer(env, session, binding, requirements) {
  const [memberRef, entitlement, points, contactRefs] = await Promise.all([
    visibilityMemberRef(binding.memberId),
    requirements.tiers ? readEntitlementSnapshot(env, { line_user_id:session.lineUserId }) : null,
    requirements.points ? readMyMmdVerifiedPointsContext(env, { ...session, memberId:binding.memberId, strictIdentity:true }) : null,
    requirements.contacts ? verifiedContactRefs(binding.contactFields, env) : null,
  ]);
  const verified = entitlement?.source_status === "verified" && entitlement?.fail_closed === true && entitlement.member_blocked !== true;
  return {
    memberRef,
    tiers:verified ? [...canonicalAudiencesFromSnapshot(entitlement)] : [],
    earnedPoints:verifiedLifetimePoints(points),
    contactRefs,
  };
}

export async function verifiedContactRefs(fields = {}, env = {}) {
  const refs = {};
  for (const kind of CONTACT_KINDS) {
    const verifiedField = env["AIRTABLE_MEMBERS_" + kind.toUpperCase() + "_VERIFIED_FIELD"] || kind + "_verified";
    const valueField = env["AIRTABLE_MEMBERS_" + kind.toUpperCase() + "_FIELD"] || (kind === "email" ? "Contact Email" : "Phone Number");
    if (fields[verifiedField] === false) refs[kind] = [];
    if (fields[verifiedField] !== true) continue;
    const contact = normalizeVisibilityContact(kind, fields[valueField]);
    if (contact) refs[kind] = [await visibilityContactRef(kind, contact)];
  }
  return refs;
}

export async function memberVisibilityContext(env, identity, requirements) {
  const binding = await verifyBookingMemberBinding(env, identity.lineUserId, identity.memberId,
    { includeContactFields:requirements.contacts });
  return binding.ok ? buildVisibilityViewer(env, identity, binding, requirements) : "";
}

export async function modelVisibilityAllowsMember(env, identity, modelId) {
  if (!/^rec[A-Za-z0-9]{1,24}$/.test(modelId)) return false;
  const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || "tblI4B0bI446vp9GX";
  const url = "https://api.airtable.com/v0/" + encodeURIComponent(env.AIRTABLE_BASE_ID)
    + "/" + encodeURIComponent(table) + "/" + modelId;
  const request = new Request(url, { headers:{ authorization:"Bearer " + env.AIRTABLE_API_KEY },
    redirect:"error", signal:AbortSignal.timeout(5000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request));
  if (!response.ok) return false;
  const record = await response.json();
  if (record.id !== modelId || !record.fields || typeof record.fields !== "object") return false;
  if (customerDiscoveryAllowed(record.fields)) return true;
  const requirements = visibilityRequirements([record]);
  return customerDiscoveryAllowed(record.fields, await memberVisibilityContext(env, identity, requirements));
}

export async function handleModelProfileDiscovery(request, env) {
  const headers = { "cache-control":"private, no-store", vary:"Cookie" };
  const reply = (body, status) => Response.json(body, { status, headers });
  if (request.method !== "GET") return reply({ok:false},405);
  const key = (new URL(request.url).searchParams.get("model") || "").toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(key)) return reply({ok:false},400);
  if (!env.SIGIL_BOOKING_WORKER?.fetch) return reply({ok:false},503);
  const url = new URL("https://sigil-booking.internal/sigil/api/models/search");
  url.search = new URLSearchParams({scope:"public",profile:"1",q:key.replace(/[-_][a-z0-9]{2}$/i,"")});
  const cookie = (request.headers.get("cookie") || "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith("__Host-mmd_liff_session=")).join("; ");
  try {
    const response = await env.SIGIL_BOOKING_WORKER.fetch(new Request(url, {
      headers:{cookie}, redirect:"error", signal:AbortSignal.timeout(12000),
    }));
    if (!response.ok) return reply({ok:false},503);
    const payload = await response.json();
    if (payload?.ok !== true || payload.asset_policy !== "approved_media_registry_v1" || !Array.isArray(payload.items)) {
      return reply({ok:false},503);
    }
    const items = payload.items.filter(model => model?.scope === "public" && typeof model.model_key === "string" && model.model_key.toLowerCase() === key);
    if (items.length !== 1) return reply({ok:false},404);
    return reply({ok:true,asset_policy:payload.asset_policy,items},200);
  } catch {
    return reply({ok:false},503);
  }
}
