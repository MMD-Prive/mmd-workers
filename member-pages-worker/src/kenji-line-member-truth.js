import { readKenjiOwnerMembershipContext } from "./kenji-owner-membership-context.js";
import { readVerifiedWalletBalance } from "./member-app-client-credits.js";
import { readMyMmdVerifiedPointsContext } from "./my-mmd-lifetime-points.js";
import { projectKenjiRenewalPromotion, readKenjiCareBackCoupon } from "./kenji-member-benefits.js";
import { readKenjiPrivateSignupCatalog } from "./kenji-private-interest.js";
import { readCurrentPromotions } from "./membership-promotions-client.js";
import { offeredPromotion } from "./care-back-one-plus-one-offer.js";
import { resolveCanonicalRenewalOffer, renewalPriceForSpend } from "./renewal-offer.js";
import { resolveMemberEntitlements } from "../../auth-worker/src/member-entitlement-resolver.js";
import { readVerifiedLineServiceDates, resolveCanonicalClientForLine } from "./member-app-client-history.js";

const PATH = "/__internal/kenji/member-truth";
const SERVICE_HOST = "member-pages-worker.internal";
const ALLOWED_CALLER = "member-dashboard-chat-worker";
const MEMBER_PROFILE_PATH = "/__internal/member-profile/read";
const MEMBER_PROFILE_PURPOSE = "liff_member_profile_read";
const MEMBER_RESOLVER_SECRET_HEADER = "x-mmd-member-resolver-secret";
const RESOLVER_SCHEMA = "my_mmd_entitlement_resolver_v1";
const TIMEOUT_MS = 2500;
const ENTITLEMENT_TIMEOUT_MS = 900;
const ENTITLEMENT_TABLE_FALLBACK = "MMD — Member Entitlements";
const ENTITLEMENT_LINE_FIELD_FALLBACK = "line_user_id";
const EXPLICIT_INTENTS = new Set(["my_status", "membership_status", "membership_renewal", "points_status", "rights_check", "private_interest"]);

const CAPABILITY_PRIORITY = Object.freeze([
  "black_card",
  "svip",
  "vip",
  "private_premium",
  "private_standard",
  "red_card",
  "public_member",
  "guest_pass",
]);

const LABELS = Object.freeze({
  black_card: "Black Card",
  svip: "SVIP",
  vip: "VIP",
  private_premium: "Premium",
  private_standard: "Standard",
  red_card: "Red Card",
  public_member: "Public Member",
  guest_pass: "Guest Pass",
});

const LIFECYCLE_PRIORITY = Object.freeze([
  "active",
  "expiring_soon",
  "grace",
  "expired",
  "inactive",
  "pending",
  "revoked",
  "blocked",
]);

function text(value) {
  return value == null ? "" : String(value).trim();
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function canonicalLineId(value) {
  const id = text(value);
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}

function safeDisplayName(value) {
  return text(value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

function safeTokens(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => text(item).toLowerCase()).filter(Boolean).slice(0, 40);
}

function escapeFormulaValue(value) {
  return text(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-mmd-truth-authority": RESOLVER_SCHEMA,
    },
  });
}

function authorized(request) {
  if (!(request instanceof Request)) return false;
  let url;
  try { url = new URL(request.url); } catch { return false; }
  return (
    request.method === "POST" &&
    url.pathname === PATH &&
    url.hostname === SERVICE_HOST &&
    text(request.headers.get("x-mmd-internal-call")).toLowerCase() === "true" &&
    text(request.headers.get("x-mmd-service-binding")) === ALLOWED_CALLER
  );
}

export function isKenjiLineMemberTruthRequest(request) {
  if (!(request instanceof Request)) return false;
  try {
    return request.method === "POST" && new URL(request.url).pathname === PATH;
  } catch {
    return false;
  }
}

async function readCanonicalMemberProfile(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const secret = text(env.MEMBER_STATUS_RESOLVER_SECRET);
  if (!resolver?.fetch || secret.length < 32) return { status: "upstream_error" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_member_truth_timeout"), TIMEOUT_MS);
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_PROFILE_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: secret,
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_PROFILE_PURPOSE }),
      signal: controller.signal,
    }));
    if (!response.ok) return { status: "upstream_error" };
    const payload = await response.json().catch(() => null);
    const data = isPlainObject(payload?.data) ? payload.data : null;
    if (payload?.ok !== true || typeof data?.member_exists !== "boolean") return { status: "upstream_error" };
    if (data.member_exists !== true) return { status: "identity_unresolved" };
    const profile = isPlainObject(data.profile) ? data.profile : null;
    const snapshot = isPlainObject(data.entitlement_snapshot)
      ? data.entitlement_snapshot
      : (isPlainObject(profile?.entitlement_snapshot) ? profile.entitlement_snapshot : null);
    if (!profile || !snapshot || !projectResolverSnapshot(snapshot)) return { status: "projection_invalid" };
    return { status: "resolved", profile, snapshot, memberId: text(data.member_id) };
  } catch {
    return { status: "upstream_error" };
  } finally {
    clearTimeout(timer);
  }
}

async function readCanonicalEntitlementSnapshot(env, lineUserId, identity = {}) {
  const apiKey = text(env.AIRTABLE_API_KEY);
  const baseId = text(env.AIRTABLE_BASE_ID);
  const table = text(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE_FALLBACK);
  const lineField = text(env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD || ENTITLEMENT_LINE_FIELD_FALLBACK);
  if (!apiKey || !baseId || !table || !lineField) return { status: "upstream_error" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("kenji_member_entitlement_timeout"), ENTITLEMENT_TIMEOUT_MS);
  try {
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("maxRecords", "100");
    const email = text(identity.email).toLowerCase();
    const clauses = [`{${lineField}}=\"${escapeFormulaValue(lineUserId)}\"`];
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) clauses.push(`LOWER({member_email})=\"${escapeFormulaValue(email)}\"`);
    url.searchParams.set("filterByFormula", clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`);
    const request = new Request(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    const response = env.AIRTABLE_HTTP?.fetch
      ? await env.AIRTABLE_HTTP.fetch(request)
      : await fetch(request);
    if (!response.ok) return { status: "upstream_error" };
    const payload = await response.json().catch(() => null);
    const records = Array.isArray(payload?.records) ? payload.records : [];
    if (!records.length) return { status: "no_entitlement" };
    return {
      status: "resolved",
      ...resolveMemberEntitlements(records),
      source_status: "verified",
    };
  } catch {
    return { status: "upstream_error" };
  } finally {
    clearTimeout(timer);
  }
}

async function readTruthContext(env, lineUserId, intent) {
  if (intent === "private_interest") {
    const snapshot = await readCanonicalEntitlementSnapshot(env, lineUserId);
    return { status: snapshot.status, snapshot };
  }
  if (["my_status", "membership_status", "membership_renewal"].includes(intent)) {
    const member = await readCanonicalMemberProfile(env, lineUserId);
    if (member.status === "resolved") return member;
    let client = null;
    try {
      client = await resolveCanonicalClientForLine(env, lineUserId);
    } catch {
      return { status: "upstream_error" };
    }
    if (client?.id) {
      const fields = client.fields || {};
      const snapshot = await readCanonicalEntitlementSnapshot(env, lineUserId, {
        email: fields["Contact Email"] || fields.contact_email || fields.email,
      });
      if (snapshot.status === "resolved") {
        return {
          status: "resolved",
          profile: { display_name: fields["Client Name"] || fields.client_name || "" },
          snapshot,
          memberId: "",
        };
      }
      if (intent === "my_status" && member.status === "identity_unresolved" &&
          snapshot.status === "no_entitlement" && ["prospect", "interested", "ลูกค้าที่สนใจ"].includes(
            text(fields["Membership Status"] || fields.member_status).toLowerCase())) {
        return { status: "prospect" };
      }
      return { status: snapshot.status };
    }
    return { status: member.status };
  }
  return readCanonicalMemberProfile(env, lineUserId);
}

function highest(values = []) {
  const set = new Set(values);
  return CAPABILITY_PRIORITY.find((capability) => set.has(capability)) || "";
}

function matchingEntitlements(snapshot, capability) {
  const rows = Array.isArray(snapshot?.entitlements) ? snapshot.entitlements : [];
  return rows.filter((item) => text(item?.capability).toLowerCase() === capability);
}

function lifecycleFor(snapshot, capability, bucket) {
  if (snapshot?.member_blocked === true) return "blocked";
  const rows = matchingEntitlements(snapshot, capability);
  for (const lifecycle of LIFECYCLE_PRIORITY) {
    if (rows.some((item) => text(item?.lifecycle).toLowerCase() === lifecycle)) return lifecycle;
  }
  if (bucket === "active") return "active";
  if (bucket === "grace") return "grace";
  return "inactive";
}

function uniqueExpiry(snapshot, capability, lifecycle) {
  const values = [...new Set(
    matchingEntitlements(snapshot, capability)
      .filter((item) => !lifecycle || text(item?.lifecycle).toLowerCase() === lifecycle)
      .map((item) => text(item?.expire_at))
      .filter(Boolean),
  )];
  return values.length === 1 ? values[0] : "";
}

function projectMembership(snapshot = {}) {
  if (!isPlainObject(snapshot)) return null;
  if (snapshot.schema_version !== RESOLVER_SCHEMA || snapshot.source_status !== "verified" || snapshot.fail_closed !== true) return null;

  const state = isPlainObject(snapshot.capability_state) ? snapshot.capability_state : {};
  const active = safeTokens(state.active);
  const grace = safeTokens(state.grace);
  const inactive = safeTokens(state.inactive);
  const recognized = safeTokens(state.recognized);

  let bucket = "active";
  let capability = highest(active);
  if (!capability) {
    bucket = "grace";
    capability = highest(grace);
  }
  if (!capability) {
    bucket = "inactive";
    capability = highest(inactive) || highest(recognized);
  }

  const access = isPlainObject(snapshot.access) ? snapshot.access : {};
  const lifecycle = capability ? lifecycleFor(snapshot, capability, bucket) : (snapshot.member_blocked === true ? "blocked" : "inactive");
  return {
    level: capability || "none",
    label: LABELS[capability] || "Member",
    lifecycle,
    expire_at: capability ? uniqueExpiry(snapshot, capability, lifecycle) : "",
    public_service_access: snapshot.member_blocked === true ? false : access.public_service_access === true,
    private_visibility_envelope: snapshot.member_blocked === true ? "none" : text(access.private_visibility_envelope || "none").toLowerCase(),
    member_blocked: snapshot.member_blocked === true,
  };
}

function projectFormerPrivateMembership(snapshot = {}) {
  if (snapshot?.member_blocked === true) return null;
  const priority = ["black_card", "svip", "vip", "private_premium", "private_standard"];
  const rows = Array.isArray(snapshot?.entitlements) ? snapshot.entitlements : [];
  const current = rows.filter((row) => ["active", "expiring_soon"].includes(text(row?.lifecycle).toLowerCase()));
  const former = rows.filter((row) => ["expired", "grace"].includes(text(row?.lifecycle).toLowerCase()));
  const capability = priority.find((name) => former.some((row) => text(row?.capability).toLowerCase() === name));
  if (!capability) return null;
  const currentPriority = priority.find((name) => current.some((row) => text(row?.capability).toLowerCase() === name));
  if (currentPriority && priority.indexOf(currentPriority) <= priority.indexOf(capability)) return null;
  const lifecycle = former.some((row) => text(row?.capability).toLowerCase() === capability && text(row?.lifecycle).toLowerCase() === "grace")
    ? "grace" : "expired";
  return {
    level: capability,
    label: LABELS[capability],
    lifecycle,
    expire_at: uniqueExpiry(snapshot, capability, lifecycle),
  };
}

function projectPoints(profile = {}) {
  const points = isPlainObject(profile?.customer_360?.points) ? profile.customer_360.points : null;
  if (points?.status !== "verified") return { status: "unavailable", active_points: null };
  // Only a proven numeric balance is truth; null/blank/boolean must not
  // become a verified zero through JavaScript coercion.
  const value = points.active_points;
  return Number.isSafeInteger(value) && value >= 0
    ? { status: "verified", active_points: value }
    : { status: "unavailable", active_points: null };
}

function projectResolverSnapshot(snapshot = {}) {
  if (!isPlainObject(snapshot) || snapshot.schema_version !== RESOLVER_SCHEMA || snapshot.source_status !== "verified" || snapshot.fail_closed !== true) {
    return null;
  }
  const state = isPlainObject(snapshot.capability_state) ? snapshot.capability_state : {};
  const access = isPlainObject(snapshot.access) ? snapshot.access : {};
  const evaluatedAt = text(snapshot.evaluated_at || snapshot.resolved_at);
  if (!Number.isFinite(Date.parse(evaluatedAt))) return null;
  return {
    schema_version: RESOLVER_SCHEMA,
    evaluated_at: new Date(evaluatedAt).toISOString(),
    fail_closed: true,
    member_blocked: snapshot.member_blocked === true,
    capability_state: {
      active: safeTokens(state.active),
      expiring_soon: safeTokens(state.expiring_soon),
      grace: safeTokens(state.grace),
      inactive: safeTokens(state.inactive),
      recognized: safeTokens(state.recognized),
    },
    access: {
      public_service_access: access.public_service_access === true,
      guest_pass_access: access.guest_pass_access === true,
      red_card_request_lane: access.red_card_request_lane === true,
      private_visibility_envelope: text(access.private_visibility_envelope || "none").toLowerCase(),
      protected_allowlist_required: access.protected_allowlist_required === true,
      protected_capabilities_active: safeTokens(access.protected_capabilities_active),
      new_model_reveals_allowed: access.new_model_reveals_allowed === true,
    },
  };
}

export function projectKenjiLineMemberTruth(resolved = {}) {
  const profile = isPlainObject(resolved.profile) ? resolved.profile : {};
  const snapshot = isPlainObject(resolved.snapshot) ? resolved.snapshot : null;
  const membership = projectMembership(snapshot);
  const resolverSnapshot = projectResolverSnapshot(snapshot);
  if (!membership || !resolverSnapshot) return null;
  return {
    ok: true,
    authority: RESOLVER_SCHEMA,
    identity_status: "resolved",
    display_name: safeDisplayName(profile.display_name),
    membership,
    former_private_membership: projectFormerPrivateMembership(snapshot),
    points: projectPoints(profile),
    resolver_snapshot: resolverSnapshot,
  };
}

export async function handleKenjiLineMemberTruth(request, env = {}) {
  if (!authorized(request)) return json({ ok: false, error: "not_found" }, 404);
  const body = await request.json().catch(() => null);
  if (!isPlainObject(body) || Object.keys(body).some((key) => !["line_user_id", "intent"].includes(key))) {
    return json({ ok: false, error: "invalid_request" }, 400);
  }
  const lineUserId = canonicalLineId(body.line_user_id);
  const intent = text(body.intent).toLowerCase();
  if (!lineUserId || (intent && !EXPLICIT_INTENTS.has(intent))) return json({ ok: false, error: "invalid_request" }, 400);

  const resolved = await readTruthContext(env, lineUserId, intent);
  if (intent === "my_status" && resolved.status === "prospect") {
    return json({ ok: true, authority: RESOLVER_SCHEMA, identity_status: "resolved", customer_status: "prospect",
      service_history: await readVerifiedLineServiceDates(env, lineUserId) });
  }
  const projection = projectKenjiLineMemberTruth(resolved?.status === "resolved" ? resolved : {});
  const readStatusHistory = intent === "my_status" && ["identity_unresolved", "no_entitlement"].includes(resolved?.status);
  const ownerContext = !projection && (readStatusHistory ||
    ["rights_check", "private_interest", "membership_status", "membership_renewal"].includes(intent))
    ? await readKenjiOwnerMembershipContext(env, lineUserId) : null;
  const ownerProjection = ownerContext ? { ok: true, authority: RESOLVER_SCHEMA, identity_status: "owner_oa_linked", owner_membership_context: ownerContext } : null;
  if (intent === "private_interest") {
    // Read-only entitlement/catalog lane: no identity-link recovery or claim.
    const catalog = await readKenjiPrivateSignupCatalog(env);
    const member = projection?.membership;
    // Keep OA history for internal callers without representing it as current entitlement.
    const interestTruth = member
      ? { ok: true, authority: RESOLVER_SCHEMA, identity_status: "resolved",
        membership: { level: member.level, member_blocked: member.member_blocked } }
      : ownerProjection || { ok: true, authority: RESOLVER_SCHEMA, identity_status: "unresolved" };
    return json({ ...interestTruth, private_signup_catalog: catalog });
  }
  if (!projection) {
    if (ownerProjection) return json(ownerProjection);
    const status = resolved?.status || "upstream_error";
    const body = { ok: false, status, failure_class: status, authority: RESOLVER_SCHEMA };
    return json(body, ["identity_unresolved", "no_entitlement"].includes(status) ? 200 : 503);
  }
  if (["points_status", "my_status"].includes(intent)) {
    // Use the same read-only, payment-source-guarded ledger as My MMD.
    // A profile snapshot is never a fallback for an unavailable current read.
    const showSummary = intent === "my_status" && projection.membership?.member_blocked === false
      && ["active", "expiring_soon", "grace", "expired"].includes(projection.membership.lifecycle);
    const canReadWallet = ["active", "expiring_soon"].includes(projection.membership.lifecycle);
    let details;
    const context = intent === "my_status" && !showSummary ? {} : await readMyMmdVerifiedPointsContext(
      env, { memberId: resolved.memberId, lineUserId, strictIdentity: true }, showSummary ? (clientId, pending, member) => {
        details = Promise.all([
          canReadWallet && !pending ? readVerifiedWalletBalance(env, clientId, member) : {status:"unavailable"},
          readVerifiedLineServiceDates(env, lineUserId, new Date(), clientId),
        ]);
      } : undefined);
    if (details) [projection.wallet, projection.service_history] = await details;
    projection.points = context.sourceVerified === true && context.state === "resolved" && Number.isSafeInteger(context.confirmedBalance) && context.confirmedBalance >= 0
      ? { status: "verified", active_points: context.confirmedBalance,
          ...(showSummary ? { pending_points: context.pendingBalance, expired_points: context.expiredPoints, carry_thb: context.carryThb ?? null } : {}),
          valid_until: context.nearestExpiry || null, authority: "canonical_paid_points_source_guard_v1" }
      : { status: "unavailable", active_points: null };
  }
  if (intent === "membership_renewal") {
    const membership = projection.membership;
    const tier = { private_standard: "standard", private_premium: "premium" }[membership.level];
    projection.renewal = membership.member_blocked || !tier
      ? { status: "review_required", reason: "renewal_membership_review_required" }
      : await resolveCanonicalRenewalOffer(env, { liff_intent: "renew", member_exists: true,
        line_user_id: lineUserId, member_profile: { tier, membership_expires_at: membership.expire_at } });
  }
  if (intent === "rights_check") {
    const promotionMembership = projection.former_private_membership
      ? { ...projection.former_private_membership, member_blocked: projection.membership.member_blocked }
      : projection.membership;
    projection.promotion = projectKenjiRenewalPromotion(promotionMembership, new Date(), await readCurrentPromotions(env));
    projection.coupon = await readKenjiCareBackCoupon(env, lineUserId, resolved.memberId);
    const context = await readMyMmdVerifiedPointsContext(env, { memberId: resolved.memberId, lineUserId, strictIdentity: true });
    projection.points = context.sourceVerified === true && context.state === "resolved" && Number.isSafeInteger(context.confirmedBalance)
      ? { status: "verified", active_points: context.confirmedBalance, authority: "canonical_paid_points_source_guard_v1" }
      : { status: "unavailable", active_points: null };
    projection.renewal = { status: "review_required", reason: "verified_service_spend_required" };
    const m = projection.former_private_membership || projection.membership;
    const packageCode = { private_standard: "standard", private_premium: "premium" }[m.level];
    if (packageCode && m.expire_at && !projection.membership.member_blocked && context.serviceSpendVerified === true) {
      projection.renewal = await resolveCanonicalRenewalOffer({ ...env, RENEWAL_OFFER_RESOLVER: { resolve: async () => ({
        status: "ready", ...renewalPriceForSpend(packageCode, context.serviceSpend365Thb), history_status: "verified", discount_verified: true,
      }) } }, { liff_intent: "renew", member_exists: true, line_user_id: lineUserId,
        member_profile: { tier: packageCode, membership_expires_at: m.expire_at } });
    }
    if (["vip", "svip", "black_card"].includes(m.level)) projection.renewal = { status: "review_required", reason: "protected_tier_owner_review" };
    if (projection.promotion.checkout_status === "review_required") projection.renewal = { status: "review_required", reason: "payment_term_policy_alignment_required" };
  }
  if (projection.renewal?.promotion) projection.renewal = { ...projection.renewal,
    promotion: await offeredPromotion(env, { line_user_id: lineUserId, member_id: resolved.memberId }, projection.renewal.promotion) };
  return json(projection);
}

export const KENJI_LINE_MEMBER_TRUTH_PATH = PATH;
