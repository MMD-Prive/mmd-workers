import { CONTACT_KINDS, CUSTOMER_TIERS } from "../../shared/model-visibility.mjs";

// Server-only discovery policy. Never project this field or a deny reason to clients.
export const DISCOVERY_POLICY_FIELD = "customer_discovery_policy_json";
const MEMBER_REF = /^[a-f0-9]{64}$/;
const SESSION_COOKIE = "__Host-mmd_liff_session";
const DISCOVERY_COOKIE = "__Secure-mmd_discovery_session";

export function visibilityRequirements(records) {
  const result = { tiers:false, points:false, contacts:false };
  for (const record of records) {
    try {
      const policy = JSON.parse(record?.fields?.[DISCOVERY_POLICY_FIELD] || "{}");
      result.tiers ||= Boolean(policy.customer_tiers?.length);
      result.points ||= policy.minimum_earned_points != null;
      result.contacts ||= Boolean(policy.blocked_contacts?.length);
    } catch { /* Malformed policies are denied at evaluation. */ }
  }
  return result;
}

export function customerDiscoveryAllowed(fields = {}, viewer = "") {
  const viewerRef = typeof viewer === "string" ? viewer : viewer?.memberRef;
  const raw = fields[DISCOVERY_POLICY_FIELD];
  if (raw === undefined || raw === null || raw === "") return true;
  let policy;
  try { policy = typeof raw === "string" && raw.length <= 64000 ? JSON.parse(raw) : null; } catch { return false; }
  if (!policy || policy.schema_version !== "model_customer_discovery_v1"
    || typeof policy.require_verified_customer !== "boolean"
    || !Array.isArray(policy.blocked_member_refs) || policy.blocked_member_refs.length > 500
    || policy.blocked_member_refs.some(ref => typeof ref !== "string" || !MEMBER_REF.test(ref))) return false;
  // A restricted Model cannot be rediscovered simply by signing out.
  if ((policy.require_verified_customer || policy.blocked_member_refs.length) && !MEMBER_REF.test(viewerRef)) return false;
  if (policy.blocked_member_refs.includes(viewerRef)) return false;
  const { customer_tiers:tiers = [], minimum_earned_points:minimum = null, blocked_contacts:contacts = [] } = policy;
  if (!Array.isArray(tiers) || !tiers.every(tier => CUSTOMER_TIERS.includes(tier))
    || minimum !== null && (!Number.isSafeInteger(minimum) || minimum < 0)
    || !Array.isArray(contacts) || contacts.length > 100
    || !contacts.every(item => CONTACT_KINDS.includes(item?.kind) && MEMBER_REF.test(item.ref))) return false;
  if (contacts.some(item => !Array.isArray(viewer?.contactRefs?.[item.kind]) || viewer.contactRefs[item.kind].includes(item.ref))) return false;
  if (tiers.length && !tiers.some(tier => viewer?.tiers?.includes(tier))) return false;
  return minimum === null || Number.isSafeInteger(viewer?.earnedPoints) && viewer.earnedPoints >= minimum;
}

export async function resolveDiscoveryViewer(request, env = {}, requirements = null) {
  // Browser-provided member IDs, headers, booking refs, emails and query strings
  // are never identity proof. The existing member service validates the session.
  const cookies = String(request.headers.get("cookie") || "").split(";")
    .map(part => part.trim()).filter(part => part.startsWith(SESSION_COOKIE + "=") || part.startsWith(DISCOVERY_COOKIE + "="));
  const secret = String(env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES || "");
  if (cookies.length < 1 || cookies.length > 2 || cookies[0].length > 4096 || !env.MEMBER_PAGES_WORKER?.fetch || secret.length < 32) return "";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requirements?.points ? 12000 : 5000);
  try {
    const url = new URL("https://member-pages.internal/__internal/booking/discovery-viewer?context=identity");
    const expanded = requirements && Object.values(requirements).some(Boolean);
    if (expanded) for (const key of ["tiers","points","contacts"]) if (requirements[key]) url.searchParams.set(key,"1");
    const response = await env.MEMBER_PAGES_WORKER.fetch(new Request(url, {
      headers: { cookie: cookies.join("; "), accept: "application/json", "x-mmd-booking-service-secret": secret }, signal: controller.signal,
    }));
    if (!response.ok) return "";
    const payload = await response.json();
    if (payload.ok !== true || payload.identity_binding_verified !== true) return "";
    if (!MEMBER_REF.test(payload.memberRef || "")) return "";
    return expanded ? { memberRef:payload.memberRef,
      tiers:Array.isArray(payload.tiers) ? payload.tiers.filter(tier => CUSTOMER_TIERS.includes(tier)) : [],
      earnedPoints:payload.earnedPoints, contactRefs:payload.contactRefs } : payload.memberRef;
  } catch { return ""; }
  finally { clearTimeout(timeout); }
}

// Unlike search's anonymous fallback, booking needs a precise login/outage result.
export async function resolveBookingViewer(request, env = {}) {
  const cookies = String(request.headers.get("cookie") || "").split(";").map(v => v.trim())
    .filter(v => v.startsWith(SESSION_COOKIE + "=") || v.startsWith(DISCOVERY_COOKIE + "="));
  if (!cookies.length) return { ok: false, error: "login_required", status: 401 };
  const unavailable = { ok: false, error: "membership_status_unavailable", status: 503 };
  if (cookies.length > 2 || cookies.some(v => v.length > 4096) || new Set(cookies.map(v => v.split("=")[0])).size !== cookies.length) return { ok: false, error: "login_required", status: 401 };
  const secret = String(env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES || "");
  if (!env.MEMBER_PAGES_WORKER?.fetch || secret.length < 32) return unavailable;
  const controller = new AbortController(); let timer;
  try {
    return await Promise.race([(async () => {
      const response = await env.MEMBER_PAGES_WORKER.fetch(new Request("https://member-pages.internal/__internal/booking/discovery-viewer?context=booking", {
        headers: {cookie:cookies.join("; "), "x-mmd-booking-service-secret":secret}, signal:controller.signal,
      }));
      if (response.status === 401) return { ok:false, error:"login_required", status:401 };
      if (response.status === 403) {
        const denied = await response.json().catch(() => null);
        return {ok:false,error:denied?.error === "public_identity_review_required" ? "public_identity_review_required" : "public_membership_required",status:403};
      }
      if (!response.ok) return unavailable;
      const data = await response.json();
      if (data.ok !== true || data.identity_binding_verified !== true || !MEMBER_REF.test(data.memberRef || "") || typeof data.memberId !== "string" || !data.memberId.trim() || data.memberId.length > 160) return unavailable;
      const name = data.perRename?.source === "linked_per_rename_index_v1" && typeof data.perRename.per_rename === "string" ? data.perRename.per_rename.trim().slice(0,160) : "";
      return {ok:true, memberRef:data.memberRef, memberId:data.memberId, perRename:name && !/U[0-9a-f]{32}/i.test(name) ? {per_rename:name, source:"linked_per_rename_index_v1"} : null};
    })(), new Promise(resolve => { timer=setTimeout(() => { controller.abort(); resolve(unavailable); },5000); })]);
  } catch { return unavailable; }
  finally { clearTimeout(timer); controller.abort(); }
}
