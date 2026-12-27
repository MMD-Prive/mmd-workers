import { CONTACT_KINDS, CUSTOMER_TIERS, normalizeVisibilityContact, visibilityContactRef, visibilityMemberRef } from "../../shared/model-visibility.mjs";
import { normalizeModelWishTier } from "./model-direct-wish.js";
import { readBoundedJsonObject } from "../../member-pages-worker/src/bounded-json.js";
import { requireModelSession } from "./model-year6-wish.js";

export const MODEL_DISCOVERY_PATH = "/v1/model/settings/customer-visibility";
const BASE = "appsV1ILPRfIjkaYg";
const SESSIONS = "tblC98mKWbzmPuNzX";
const MODELS = "tblI4B0bI446vp9GX";
const MEMBERS = "tblgWc5VRon5o8Mhk";
const POLICY = "customer_discovery_policy_json";
const MODEL_LINK = "fldrXQAyOMPCvbOaY";
const SESSION_ID = "fldLTq2kZbyRv22IA";
const SESSION_MEMBER = "fldHsczyzr8axfwUC";
const SESSION_CLIENT = "fld6P6if0vDZCeV0C";
const MEMBER_CLIENTS = "fldlhDy68MDQgUihs";
const MEMBER_ID = "fld3hISS6bp1fjOQT";

export const memberDiscoveryRef = visibilityMemberRef;
const json = (value, status = 200) => Response.json(value, { status, headers: { "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
const quote = value => '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';

export async function handleModelDiscoverySettings(request, env) {
  if (!["GET", "POST"].includes(request.method)) return json({ ok: false, error: "method_not_allowed" }, 405);
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin)
    || request.method === "POST" && origin !== url.origin) return json({ ok: false, error: "origin_not_allowed" }, 403);
  const auth = await requireModelSession(request, env);
  if (!auth.ok) return json({ ok: false, error: auth.error }, auth.status);
  const modelId = String(auth.payload?.model_record_id || "");
  if (!/^rec[a-zA-Z0-9]{10,}$/.test(modelId)) return json({ ok: false, error: "model_identity_required" }, 403);
  let body = {};
  if (request.method === "POST") {
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ ok: false, error: "json_required" }, 415);
    const parsed = await readBoundedJsonObject(request, 2048);
    if (!parsed.ok) return json({ ok: false, error: "invalid_request" }, 400);
    body = parsed.value;
    if (!validMutation(body)) return json({ ok:false, error:"invalid_request" }, 400);
  }
  const namespace = env.MODEL_DISCOVERY_COORDINATOR;
  if (!namespace?.idFromName || !namespace?.get) return json({ ok: false, error: "privacy_controls_unavailable" }, 503);
  return namespace.get(namespace.idFromName(modelId)).fetch(new Request("https://model-discovery.internal/control", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model_id: modelId, read_only: request.method === "GET", ...body }),
  }));
}

function validMutation(body) {
  if (!body || Array.isArray(body) || typeof body.revision !== "string") return false;
  const allowed = fields => Object.keys(body).every(key => ["action","revision",...fields].includes(key));
  if (body.action === "save_audience") return allowed(["customer_tiers","minimum_earned_points"])
    && Array.isArray(body.customer_tiers) && body.customer_tiers.length <= CUSTOMER_TIERS.length
    && body.customer_tiers.every(tier => CUSTOMER_TIERS.includes(tier))
    && (body.minimum_earned_points === null || Number.isSafeInteger(body.minimum_earned_points) && body.minimum_earned_points >= 0);
  if (["block_contact","unblock_contact"].includes(body.action)) return allowed(["kind","contact"])
    && CONTACT_KINDS.includes(body.kind) && Boolean(normalizeVisibilityContact(body.kind,body.contact));
  return ["block","unblock"].includes(body.action) && allowed(["session_id"])
    && typeof body.session_id === "string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(body.session_id);
}

async function airtable(env, path, init = {}) {
  if (!env.AIRTABLE_API_KEY) throw new Error("storage_unavailable");
  const response = await fetch("https://api.airtable.com/v0/" + (env.AIRTABLE_BASE_ID || BASE) + path, {
    ...init, headers: { authorization: "Bearer " + env.AIRTABLE_API_KEY, "content-type": "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("storage_unavailable");
  return response.json();
}
const linked = (value, id) => Array.isArray(value) && value.includes(id);

export async function discoveryMediaGateReady() {
  const urls = [
    "https://models.mmdbkk.com/models/__mmd_privacy_gate_probe__",
    "https://models.mmdbkk.com/%6dodels/__mmd_privacy_gate_probe__",
    "https://models.mmdbkk.com/MMD%20Public%20Models/__mmd_privacy_gate_probe__",
    "https://sigil.mmdbkk.com/sigil/api/models/search/public-catalog",
  ];
  try {
    const responses = await Promise.all(urls.map(url => fetch(url, {
      method: "HEAD", headers: { "cache-control": "no-cache" }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(4000),
    })));
    return responses.every(response => response.status === 410 && response.headers.get("x-mmd-route-owner") === "sigil-booking-worker");
  } catch { return false; }
}

export async function applyModelDiscoverySettings(env, input) {
  try {
    const model = await airtable(env, "/" + MODELS + "/" + input.model_id);
    if (model.id !== input.model_id || /inactive|disabled|suspended|blocked|archived|retired/i.test(String(model.fields?.status || ""))) return json({ ok: false, error: "model_not_active" }, 403);
    const raw = model.fields?.[POLICY] || "";
    let policy = { schema_version: "model_customer_discovery_v1", require_verified_customer: false, blocked_member_refs: [], blocked_jobs: [] };
    if (raw) {
      try { policy = JSON.parse(raw); } catch { return json({ ok: false, error: "privacy_policy_requires_review" }, 409); }
      if (policy.schema_version !== "model_customer_discovery_v1" || typeof policy.require_verified_customer !== "boolean" || !Array.isArray(policy.blocked_member_refs)
        || policy.blocked_member_refs.some(ref => !/^[a-f0-9]{64}$/.test(ref))) return json({ ok: false, error: "privacy_policy_requires_review" }, 409);
    }
    const revision = await memberDiscoveryRef(raw);
    const mediaReady = await discoveryMediaGateReady();
    const fields = model.fields || {};
    const tier = String(fields.model_tier || fields["Model Tier"] || fields.model_class
      || fields["Model Class"] || fields.private_tier || fields["Private Tier"] || "").trim().toLowerCase();
    const canSetAudience = ["vip","gws","ems"].includes(tier) || ["premium","exclusive"].includes(normalizeModelWishTier(tier));
    const view = () => ({ ok: true, revision, ready: mediaReady, blocked_count: policy.blocked_member_refs.length,
      can_set_audience:canSetAudience, customer_tiers:policy.customer_tiers || [],
      minimum_earned_points:policy.minimum_earned_points ?? null, blocked_contact_count:policy.blocked_contacts?.length || 0,
      blocked_session_ids: (policy.blocked_jobs || []).map(job => job.session_id) });
    if (input.read_only) return json(view());
    if (input.revision !== revision) return json({ ok: false, error: "privacy_settings_changed" }, 409);
    // Readiness is proved by live gate probes, never a Model-supplied flag.
    if (!mediaReady) return json({ ok: false, error: "legacy_assets_require_review" }, 409);
    if (input.action === "save_audience" && !canSetAudience) return json({ok:false,error:"premium_model_required"},403);
    if (input.action === "save_audience" || ["block_contact","unblock_contact"].includes(input.action)) {
      const {model_id,read_only,...mutation} = input;
      if (!validMutation(mutation)) return json({ok:false,error:"invalid_request"},400);
      let changes;
      if (input.action === "save_audience") {
        changes = {customer_tiers:[...new Set(input.customer_tiers)], minimum_earned_points:input.minimum_earned_points};
      } else {
        const contact = normalizeVisibilityContact(input.kind,input.contact);
        const ref = await visibilityContactRef(input.kind,contact);
        const contacts = (policy.blocked_contacts || []).filter(item => item.kind !== input.kind || item.ref !== ref);
        if (input.action === "block_contact") contacts.push({kind:input.kind,ref});
        if (contacts.length > 100) return json({ok:false,error:"privacy_limit_reached"},409);
        changes = {blocked_contacts:contacts};
      }
      const next = JSON.stringify({...policy,...changes,updated_at:new Date().toISOString(),updated_by:input.model_id});
      await airtable(env, "/" + MODELS + "/" + input.model_id, {method:"PATCH",body:JSON.stringify({fields:{[POLICY]:next},typecast:false})});
      return json({ok:true,revision:await memberDiscoveryRef(next)});
    }
    const qs = new URLSearchParams({ filterByFormula: "{" + SESSION_ID + "}=" + quote(input.session_id), maxRecords: "2", returnFieldsByFieldId: "true" });
    const rows = await airtable(env, "/" + SESSIONS + "?" + qs);
    if (rows.records?.length !== 1) return json({ ok: false, error: "owned_session_required" }, 403);
    const f = rows.records[0].fields || {};
    if (!linked(f[MODEL_LINK], input.model_id) || !Array.isArray(f[SESSION_CLIENT]) || f[SESSION_CLIENT].length !== 1
      || typeof f[SESSION_MEMBER] !== "string" || !f[SESSION_MEMBER]) return json({ ok: false, error: "verified_customer_link_required" }, 409);
    const memberQuery = new URLSearchParams({ filterByFormula: "{" + MEMBER_ID + "}=" + quote(f[SESSION_MEMBER]), maxRecords: "2", returnFieldsByFieldId: "true" });
    const members = await airtable(env, "/" + MEMBERS + "?" + memberQuery);
    if (members.records?.length !== 1 || !linked(members.records[0].fields?.[MEMBER_CLIENTS], f[SESSION_CLIENT][0])) return json({ ok: false, error: "verified_customer_link_required" }, 409);
    const ref = await memberDiscoveryRef(f[SESSION_MEMBER]);
    const refs = new Set(policy.blocked_member_refs);
    if (input.action === "block") refs.add(ref); else refs.delete(ref);
    if (refs.size > 500) return json({ ok: false, error: "privacy_limit_reached" }, 409);
    const jobs = (Array.isArray(policy.blocked_jobs) ? policy.blocked_jobs : []).filter(job => job.member_ref !== ref);
    if (input.action === "block") jobs.push({ member_ref: ref, session_id: input.session_id });
    const next = JSON.stringify({ ...policy, require_verified_customer: true,
      blocked_member_refs: [...refs], blocked_jobs: jobs, updated_at: new Date().toISOString(), updated_by: input.model_id });
    await airtable(env, "/" + MODELS + "/" + input.model_id, { method: "PATCH", body: JSON.stringify({ fields: { [POLICY]: next }, typecast: false }) });
    return json({ ok: true, revision: await memberDiscoveryRef(next), blocked_count: refs.size, blocked_session_ids: jobs.map(job => job.session_id) });
  } catch { return json({ ok: false, error: "privacy_controls_unavailable" }, 503); }
}

// One instance per canonical Model serializes source revision checks + writes.
// Airtable stays canonical; this object stores no customer or policy snapshot.
export class ModelDiscoveryCoordinator {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.tail = Promise.resolve(); }
  fetch(request) {
    const operation = this.tail.then(async () => {
      const input = await request.json().catch(() => null);
      if (!input || !/^rec[a-zA-Z0-9]{10,}$/.test(input.model_id || "")) return json({ ok: false }, 400);
      return applyModelDiscoverySettings(this.env, input);
    });
    this.tail = operation.then(() => undefined, () => undefined);
    return operation;
  }
}
