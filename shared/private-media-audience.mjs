import {readEntitlementSnapshot} from "../auth-worker/src/my-mmd-runtime-index.js";
import {mediaError, mediaRequest} from "./private-media-registry.mjs";

export const AUDIENCE_FIELD = "audience_policy_json";
export const audienceEnabled = env => env.PRIVATE_MEDIA_AUDIENCE_ENABLED === "true";
export const hasMediaAudience = record => record?.fields?.[AUDIENCE_FIELD] != null && record.fields[AUDIENCE_FIELD] !== "";

const protectedTiers = ["vip", "black_card"];
const privateTiers = ["private_standard", "private_premium", ...protectedTiers, "svip"];
const paidStatuses = ["Deposit", "Partial Payment", "Full Payment", "Paid"];

export async function loadPrivateModelTier(env, modelId) {
  if (!/^rec[A-Za-z0-9]+$/.test(modelId || "")) return "";
  const table = env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || "tblI4B0bI446vp9GX";
  const record = await mediaRequest(env, table, "/" + modelId);
  return record.id === modelId ? String(record.fields?.model_tier || "").trim().toLowerCase() : "";
}

export function normalizePrivateAudience(input, tier) {
  if (!input || typeof input !== "object") return null;
  const {mode} = input;
  if (mode === "vip_black" && ["premium", "premium models", "gws", "ems"].includes(tier)) {
    if (Object.keys(input).length !== 2 || !Array.isArray(input.tiers)) return null;
    const tiers = protectedTiers.filter(value => input.tiers.includes(value));
    return tiers.length && tiers.length === input.tiers.length ? {mode, tiers} : null;
  }
  if (!["gws", "ems"].includes(tier) || Object.keys(input).length !== 1) return null;
  return ["private_members", "deposit_or_purchase", "svip"].includes(mode) ? {mode} : null;
}

const exactLink = (links, id) => Array.isArray(links) && links.length === 1 && links[0] === id;
const airtableString = value => "'" + value.replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";

async function listVerifiedDeposits(env, clientId) {
  const table = env.AIRTABLE_TABLE_PAYMENTS_ID || env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ";
  const records = [];
  let offset;
  const seen = new Set();
  do {
    const query = new URLSearchParams({pageSize:"100",filterByFormula:"AND({payment_stage}='deposit',{Verification Status}='verified')"});
    for (const field of ["Client","session_id","payment_stage","Verification Status","Payment Status"]) query.append("fields[]",field);
    if (offset) query.set("offset",offset);
    const page = await mediaRequest(env,table,"?" + query);
    if (!Array.isArray(page.records)) throw mediaError("media_audience_unavailable",503);
    records.push(...page.records.filter(({fields:f = {}}) =>
      exactLink(f.Client, clientId) && f.payment_stage === "deposit" &&
      f["Verification Status"] === "verified" && paidStatuses.includes(f["Payment Status"]) &&
      typeof f.session_id === "string" && f.session_id.trim() === f.session_id && f.session_id.length > 0));
    offset = page.offset;
    if (offset && (seen.has(offset) || seen.size >= 19)) throw mediaError("media_audience_unavailable",503);
    seen.add(offset);
  } while (offset);
  return [...new Set(records.map(row => row.fields.session_id))];
}

export function privateAudienceAuthorizer(env, {clientId, lineUserId}) {
  let deposits, entitlement;
  const modelDecisions = new Map();
  async function depositedFor(modelId) {
    deposits ??= listVerifiedDeposits(env, clientId);
    const table = env.AIRTABLE_TABLE_SESSIONS_ID || env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX";
    for (const sessionId of await deposits) {
      const query = new URLSearchParams({filterByFormula:"{session_id}=" + airtableString(sessionId),maxRecords:"2"});
      const page = await mediaRequest(env, table, "?" + query);
      if (!Array.isArray(page.records)) throw mediaError("media_audience_unavailable",503);
      const f = page.records[0]?.fields;
      if (page.records.length === 1 && !page.offset && f?.session_id === sessionId &&
          exactLink(f.Client, clientId) && exactLink(f["Canonical Model"], modelId)) return true;
    }
    return false;
  }
  return async function canView(record, modelId) {
    if (!hasMediaAudience(record)) return true;
    if (!audienceEnabled(env) || !clientId || !lineUserId ||
        !exactLink(record.fields.Model, modelId) || record.fields.review_status !== "approved" ||
        record.fields.private_safe !== true) return false;
    let input;
    try { input = JSON.parse(record.fields[AUDIENCE_FIELD]); } catch { return false; }
    const policy = normalizePrivateAudience(input, await loadPrivateModelTier(env, modelId));
    if (!policy) return false;
    if (policy.mode === "deposit_or_purchase") {
      if (!modelDecisions.has(modelId)) modelDecisions.set(modelId, depositedFor(modelId));
      return modelDecisions.get(modelId);
    }
    entitlement ??= readEntitlementSnapshot(env,{line_user_id:lineUserId});
    const snapshot = await entitlement;
    if (snapshot.source_status !== "verified" || snapshot.fail_closed !== true || snapshot.member_blocked ||
        !snapshot.access?.new_model_reveals_allowed) return false;
    const allowed = policy.tiers || (policy.mode === "svip" ? ["svip"] : privateTiers);
    return snapshot.entitlements.some(row =>
      ["active","expiring_soon"].includes(row.lifecycle) && allowed.includes(row.capability) &&
      (!snapshot.fast_trust || row.source !== snapshot.fast_trust.tier_source));
  };
}
