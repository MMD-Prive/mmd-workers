// shared/member-worlds.mjs
var TIERS = Object.freeze({
  mmd_member: ["public", "MMD Member"],
  public_member: ["public", "MMD Member"],
  public_membership: ["public", "MMD Member"],
  member_690: ["public", "MMD Member"],
  elite: ["public", "Elite"],
  public_elite: ["public", "Elite"],
  red_card: ["public", "Red Card"],
  redcard: ["public", "Red Card"],
  public_red_card: ["public", "Red Card"],
  standard: ["sigil", "Standard"],
  standard_package: ["sigil", "Standard"],
  private_standard: ["sigil", "Standard"],
  premium: ["sigil", "Premium"],
  premium_package: ["sigil", "Premium"],
  private_premium: ["sigil", "Premium"],
  guest_pass: ["sigil", "Guest Pass"],
  trial_guest_pass: ["sigil", "Guest Pass"],
  "7days": ["sigil", "Guest Pass"],
  vip: ["sigil", "VIP"],
  blackcard: ["sigil", "Black Card"],
  black_card: ["sigil", "Black Card"]
});
function checkingMemberWorlds() {
  return { schema: "member_worlds_v1", public: { state: "checking", tier: null, expiresAt: null }, sigil: { state: "checking", tier: null, expiresAt: null } };
}
function serializeMemberWorlds(input) {
  const result = checkingMemberWorlds();
  if (input?.schema !== result.schema) return result;
  for (const world of ["public", "sigil"]) {
    const row = input[world];
    const allowed = world === "public" ? ["MMD Member", "Elite", "Red Card"] : ["Guest Pass", "Standard", "Premium", "VIP", "Black Card"];
    if (!row || !["checking", "none", "active", "grace", "expired", "cancelled", "refunded", "restricted"].includes(row.state)) continue;
    if (row.tier !== null && !allowed.includes(row.tier)) continue;
    if (row.state !== "checking" && row.state !== "none" && !row.tier) continue;
    result[world] = { state: row.state, tier: row.tier, expiresAt: /^\d{4}-\d{2}-\d{2}$/.test(String(row.expiresAt || "")) ? row.expiresAt : null };
  }
  return result;
}

// auth-worker/src/customer-360-resolver.js
var CUSTOMER_360_VERSION = "customer_360_v2";
var HISTORY_DAYS = 365;
var POINTS_THB_PER_POINT = 100;
var CUSTOMER_360_INTERNALS = Object.freeze({
  CUSTOMER_360_VERSION,
  HISTORY_DAYS,
  POINTS_THB_PER_POINT
});

// auth-worker/src/member-entitlement-resolver.js
var CAPABILITIES = Object.freeze({
  PUBLIC_MEMBER: "public_member",
  ELITE: "elite",
  RED_CARD: "red_card",
  GUEST_PASS: "guest_pass",
  PRIVATE_STANDARD: "private_standard",
  PRIVATE_PREMIUM: "private_premium",
  VIP: "vip",
  SVIP: "svip",
  BLACK_CARD: "black_card"
});
var PROTECTED = /* @__PURE__ */ new Set([
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD
]);
var PRIVATE = /* @__PURE__ */ new Set([
  CAPABILITIES.PRIVATE_STANDARD,
  CAPABILITIES.PRIVATE_PREMIUM,
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD
]);
var HARD_BLOCK_STATUSES = /* @__PURE__ */ new Set(["blocked", "suspended"]);
var REVOKED_STATUSES = /* @__PURE__ */ new Set(["revoked"]);
var ACTIVE_STATUSES = /* @__PURE__ */ new Set(["active"]);
var EXPIRING_SOON_STATUSES = /* @__PURE__ */ new Set(["expiring_soon", "expiringsoon"]);
var GRACE_STATUSES = /* @__PURE__ */ new Set(["grace", "grace_period"]);
var DEFAULT_EXPIRING_SOON_DAYS = 7;
var GRACE_DAYS = 14;
var DAY_MS = 24 * 60 * 60 * 1e3;
function resolveMemberEntitlements(records = [], options = {}) {
  const now = parseNow(options.now);
  const expiringSoonDays = positiveDays(options.expiringSoonDays, DEFAULT_EXPIRING_SOON_DAYS);
  const normalized = Array.isArray(records) ? records.map((record, index) => normalizeEntitlement(record, index, now, { expiringSoonDays })).filter(Boolean) : [];
  const memberHardBlocked = normalized.some((item) => HARD_BLOCK_STATUSES.has(item.member_status));
  const active = normalized.filter((item) => item.lifecycle === "active");
  const expiringSoon = normalized.filter((item) => item.lifecycle === "expiring_soon");
  const grace = normalized.filter((item) => item.lifecycle === "grace");
  const inactive = normalized.filter((item) => !["active", "expiring_soon", "grace"].includes(item.lifecycle));
  const currentlyValid = [...active, ...expiringSoon];
  const effective = memberHardBlocked ? [] : unique(currentlyValid.map((item) => item.capability));
  const expiringSoonCapabilities = memberHardBlocked ? [] : unique(expiringSoon.map((item) => item.capability));
  const graceCapabilities = memberHardBlocked ? [] : unique(grace.map((item) => item.capability));
  const allRecognized = unique(normalized.map((item) => item.capability));
  const privateActive = effective.filter((capability) => PRIVATE.has(capability));
  const privateGrace = graceCapabilities.filter((capability) => PRIVATE.has(capability));
  const protectedActive = effective.filter((capability) => PROTECTED.has(capability));
  const protectedGrace = graceCapabilities.filter((capability) => PROTECTED.has(capability));
  const privateVisibilityEnvelope = memberHardBlocked ? "none" : highestPrivateEnvelope(privateActive);
  const gracePrivateHistoryEnvelope = memberHardBlocked ? "none" : highestPrivateEnvelope(privateGrace);
  const hasPublicMember = effective.includes(CAPABILITIES.PUBLIC_MEMBER) || effective.includes(CAPABILITIES.ELITE);
  const hasGuestPass = effective.includes(CAPABILITIES.GUEST_PASS);
  const hasPrivate = privateActive.length > 0;
  const hasBlackCard = effective.includes(CAPABILITIES.BLACK_CARD);
  const hasRedCard = effective.includes(CAPABILITIES.RED_CARD);
  const publicServiceAccess = !memberHardBlocked && (hasPublicMember || hasGuestPass || hasPrivate);
  const redCardRequestLane = !memberHardBlocked && (hasRedCard || hasBlackCard);
  return {
    schema_version: "my_mmd_entitlement_resolver_v1",
    evaluated_at: new Date(now).toISOString(),
    lifecycle_policy: {
      flow: ["active", "expiring_soon", "grace", "expired"],
      expiring_soon_days: expiringSoonDays,
      grace_days: GRACE_DAYS
    },
    fail_closed: true,
    member_blocked: memberHardBlocked,
    entitlements: normalized,
    capability_state: {
      active: effective,
      expiring_soon: expiringSoonCapabilities,
      grace: graceCapabilities,
      inactive: unique(inactive.map((item) => item.capability)),
      recognized: allRecognized
    },
    access: {
      public_service_access: publicServiceAccess,
      guest_pass_access: !memberHardBlocked && hasGuestPass,
      red_card_request_lane: redCardRequestLane,
      private_visibility_envelope: privateVisibilityEnvelope,
      grace_private_history_envelope: gracePrivateHistoryEnvelope,
      protected_allowlist_required: protectedActive.length > 0 || protectedGrace.length > 0,
      protected_capabilities_active: protectedActive,
      protected_capabilities_grace: protectedGrace,
      new_model_reveals_allowed: !memberHardBlocked && privateActive.length > 0,
      new_protected_grants_allowed: !memberHardBlocked && protectedActive.length > 0,
      new_drive_grants_allowed: !memberHardBlocked && currentlyValid.length > 0 && grace.length === 0,
      new_telegram_grants_allowed: !memberHardBlocked && currentlyValid.length > 0 && grace.length === 0,
      existing_grants_may_continue_in_grace: !memberHardBlocked && grace.length > 0
    },
    review: {
      unknown_records: normalized.filter((item) => item.capability === "unknown").map((item) => item.source_ref).filter(Boolean),
      revoked_records: normalized.filter((item) => item.lifecycle === "revoked").map((item) => item.source_ref).filter(Boolean),
      blocked_records: normalized.filter((item) => item.lifecycle === "blocked").map((item) => item.source_ref).filter(Boolean)
    }
  };
}
function normalizeEntitlement(record, index = 0, now = Date.now(), options = {}) {
  const fields = record?.fields || record || {};
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return null;
  const expiringSoonDays = positiveDays(options.expiringSoonDays, DEFAULT_EXPIRING_SOON_DAYS);
  const capability = capabilityFromFields(fields);
  const memberStatus = token(fields.member_lifecycle_status || fields.member_status || fields["Membership Status"]);
  const accessStatus = token(fields.access_status || fields.status);
  const startAt = timestamp(fields.start_at || fields.start_date);
  const expireAt = timestamp(fields.expire_at || fields.end_date || fields["Membership Expiry"]);
  const explicitGraceUntil = timestamp(fields.grace_until);
  const isGuestPass = capability === CAPABILITIES.GUEST_PASS;
  const derivedGraceUntil = !isGuestPass && expireAt ? expireAt + GRACE_DAYS * DAY_MS : null;
  const graceUntil = explicitGraceUntil || derivedGraceUntil;
  const expiringSoonAt = expireAt ? expireAt - expiringSoonDays * DAY_MS : null;
  let lifecycle = "inactive";
  if (HARD_BLOCK_STATUSES.has(memberStatus) || HARD_BLOCK_STATUSES.has(accessStatus)) {
    lifecycle = "blocked";
  } else if (REVOKED_STATUSES.has(memberStatus) || REVOKED_STATUSES.has(accessStatus)) {
    lifecycle = "revoked";
  } else if (startAt && startAt > now) {
    lifecycle = "pending";
  } else if (expireAt && now > expireAt) {
    if (!isGuestPass && graceUntil && now <= graceUntil) lifecycle = "grace";
    else lifecycle = "expired";
  } else if (!isGuestPass && (GRACE_STATUSES.has(accessStatus) || GRACE_STATUSES.has(memberStatus))) {
    lifecycle = graceUntil && now <= graceUntil ? "grace" : "expired";
  } else if (EXPIRING_SOON_STATUSES.has(memberStatus) || EXPIRING_SOON_STATUSES.has(accessStatus)) {
    lifecycle = expireAt && now <= expireAt ? "expiring_soon" : "expired";
  } else if (expireAt && expiringSoonAt && now >= expiringSoonAt && now <= expireAt) {
    lifecycle = "expiring_soon";
  } else if (ACTIVE_STATUSES.has(accessStatus) || ACTIVE_STATUSES.has(memberStatus)) {
    lifecycle = "active";
  } else if (!accessStatus && !memberStatus && expireAt && expireAt >= now) {
    lifecycle = "active";
  }
  return {
    entitlement_id: text(fields.entitlement_id) || `row_${index + 1}`,
    capability,
    lifecycle,
    access_status: accessStatus,
    member_status: memberStatus,
    start_at: isoOrBlank(startAt),
    expire_at: isoOrBlank(expireAt),
    expiring_soon_at: isoOrBlank(expiringSoonAt),
    grace_until: isGuestPass ? "" : isoOrBlank(graceUntil),
    source: text(fields.source),
    source_ref: text(fields.source_ref || fields.entitlement_id),
    package_code: text(fields.package_code),
    relationship_tier: text(fields.relationship_tier)
  };
}
function capabilityFromFields(fields = {}) {
  const candidates = [
    fields.capability,
    fields.entitlement_level,
    fields.package_code,
    fields.target_package_label,
    fields.relationship_tier,
    fields.tier,
    fields["Membership Tier"]
  ].map(token).filter(Boolean);
  for (const value of candidates) {
    if (matches(value, ["black_card", "blackcard"])) return CAPABILITIES.BLACK_CARD;
    if (matches(value, ["svip"])) return CAPABILITIES.SVIP;
    if (matches(value, ["vip"])) return CAPABILITIES.VIP;
    if (matches(value, ["elite", "public_elite"])) return CAPABILITIES.ELITE;
    if (matches(value, ["red_card", "redcard"])) return CAPABILITIES.RED_CARD;
    if (matches(value, ["guest_pass", "guestpass", "7_day", "7_days", "7days"])) return CAPABILITIES.GUEST_PASS;
    if (matches(value, ["premium_private", "private_premium", "premium"])) return CAPABILITIES.PRIVATE_PREMIUM;
    if (matches(value, ["standard_private", "private_standard", "standard"])) return CAPABILITIES.PRIVATE_STANDARD;
    if (matches(value, ["public_member", "public_membership", "member_690", "mmd_member"])) return CAPABILITIES.PUBLIC_MEMBER;
  }
  return "unknown";
}
function highestPrivateEnvelope(capabilities) {
  const set = new Set(capabilities);
  if (set.has(CAPABILITIES.BLACK_CARD)) return "black_card";
  if (set.has(CAPABILITIES.SVIP)) return "svip";
  if (set.has(CAPABILITIES.VIP)) return "vip";
  if (set.has(CAPABILITIES.PRIVATE_PREMIUM)) return "premium";
  if (set.has(CAPABILITIES.PRIVATE_STANDARD)) return "standard";
  return "none";
}
function matches(value, names) {
  return names.some((name) => value === name || value.includes(name));
}
function token(value) {
  return text(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function text(value) {
  if (value === void 0 || value === null) return "";
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(",");
  if (typeof value === "object") return String(value.name || value.value || value.id || "").trim();
  return String(value).trim();
}
function timestamp(value) {
  const raw = text(value);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}
function isoOrBlank(value) {
  return Number.isFinite(value) ? new Date(value).toISOString() : "";
}
function parseNow(value) {
  if (value === void 0 || value === null || value === "") return Date.now();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Date.parse(String(value));
  if (!Number.isFinite(parsed)) throw new TypeError("options.now must be a valid timestamp");
  return parsed;
}
function positiveDays(value, fallback) {
  const number2 = Number(value);
  if (!Number.isFinite(number2) || number2 <= 0) return fallback;
  return number2;
}
function unique(values2) {
  return [...new Set(values2.filter(Boolean))];
}

// sigil-booking-worker/src/customer-search-policy.js
function normalizeCustomerLane(value) {
  const token7 = cleanToken(value);
  if (["straight", "str8", "hetero"].includes(token7)) return "straight";
  if (["gay"].includes(token7)) return "gay";
  if (["both", "either", "any", "bi", "bisexual"].includes(token7)) return "both";
  return "";
}
function allowedCustomerModelFolders(snapshot = {}) {
  if (!snapshot || snapshot.schema_version !== "my_mmd_entitlement_resolver_v1") return [];
  if (snapshot.member_blocked === true || snapshot.access?.new_model_reveals_allowed !== true) return [];
  const envelope = cleanToken(snapshot.access?.private_visibility_envelope || "none");
  if (envelope === "standard") return ["standard"];
  if (envelope === "premium") return ["standard", "premium"];
  return [];
}
function inferCustomerModelFolder(fields = {}) {
  const explicit = normalizeFolder(first(fields, ["access_folder", "model_access_folder", "model_folder", "Access Folder"]));
  if (explicit) return explicit;
  const tier = cleanToken([
    first(fields, ["model_tier", "Model Tier"]),
    first(fields, ["approved_client_visibility"]),
    first(fields, ["private_tier", "Private Tier"])
  ].filter(Boolean).join(" "));
  if (tier.includes("exclusive") || tier.includes("black")) return "exclusive";
  if (tier.includes("vip")) return "vip";
  if (tier.includes("premium")) return "premium";
  if (tier.includes("standard") || tier.includes("lite")) return "standard";
  const path = cleanToken(first(fields, ["source_folder", "folder_path", "drive_path", "folder_scope_key"]));
  if (path.includes("exclusive")) return "exclusive";
  if (path.includes("premium")) return "premium";
  if (path.includes("standard") || path.includes("lite")) return "standard";
  if (path.includes("_vip_") || path.startsWith("vip_") || path.endsWith("_vip")) return "vip";
  return "";
}
function isProtectedCampaignModel(fields = {}) {
  const values2 = [
    first(fields, ["model_code", "model_lookup_key", "unique_key"]),
    first(fields, ["working_name", "Working Name", "display_name", "Display Name"]),
    first(fields, ["nickname", "username", "folder_name", "private_real_name"]),
    first(fields, ["recognition_class", "exclusive_group"])
  ].map((value) => String(value || "").trim());
  return values2.some((value) => /(?:^|[^a-z0-9])(gws|ems)[\s_-]*0*\d{1,3}(?=$|[^a-z0-9])/i.test(value)) || values2.some((value) => ["gws", "ems"].includes(cleanToken(value)));
}
function modelCustomerLane(fields = {}) {
  const token7 = cleanToken(first(fields, [
    "orientation_label",
    "Orientation Label",
    "orientation",
    "model_orientation",
    "customer_lane",
    "Customer Lane",
    "model_lane",
    "Model Lane"
  ]));
  if (token7.includes("straight")) return "straight";
  if (token7.includes("gay")) return "gay";
  if (["both", "bi", "bisexual", "either"].includes(token7) || token7.includes("both")) return "both";
  return "";
}
function customerLaneMatches(fields = {}, requested = "") {
  const wanted = normalizeCustomerLane(requested);
  if (!wanted) return true;
  const modelLane = modelCustomerLane(fields);
  if (!modelLane) return false;
  if (wanted === "both") return ["straight", "gay", "both"].includes(modelLane);
  return modelLane === "both" || modelLane === wanted;
}
function defaultDurationOptions(folder = "", fields = {}) {
  const explicit = parseDurations(first(fields, [
    "customer_duration_options",
    "Customer Duration Options",
    "duration_options",
    "Duration Options",
    "booking_duration_minutes",
    "Booking Duration Minutes"
  ]));
  if (explicit.length) return explicit;
  const normalized = normalizeFolder(folder);
  if (normalized === "premium") return [90];
  if (normalized === "standard") return [90, 120];
  return [];
}
function modelProfileMatches(fields = {}, filters = {}) {
  const height = finiteProfileNumber(first(fields, ["height_cm"]));
  const weight = finiteProfileNumber(first(fields, ["weight_kg"]));
  if (filters.min_height_cm !== void 0 && (height === null || height < filters.min_height_cm)) return false;
  if (filters.max_height_cm !== void 0 && (height === null || height > filters.max_height_cm)) return false;
  if (filters.min_weight_kg !== void 0 && (weight === null || weight < filters.min_weight_kg)) return false;
  if (filters.max_weight_kg !== void 0 && (weight === null || weight > filters.max_weight_kg)) return false;
  if (filters.body_type && cleanToken(first(fields, ["body_type"])) !== filters.body_type) return false;
  if (filters.skin_tone && cleanToken(first(fields, ["skin_tone"])) !== filters.skin_tone) return false;
  return true;
}
function finiteProfileNumber(value) {
  if (value === "" || value === null || value === void 0) return null;
  const number2 = Number(value);
  return Number.isFinite(number2) ? number2 : null;
}
function parseDurations(value) {
  const values2 = Array.isArray(value) ? value : String(value || "").split(/[,/\s]+/);
  return [...new Set(values2.map((item) => Number(String(item).replace(/[^0-9.]/g, ""))).filter((n) => Number.isFinite(n) && n >= 60 && n <= 1440).map((n) => Math.round(n)))].sort((a, b) => a - b).slice(0, 6);
}
function normalizeFolder(value) {
  const token7 = cleanToken(value);
  if (token7.includes("exclusive") || token7.includes("black")) return "exclusive";
  if (token7.includes("vip")) return "vip";
  if (token7.includes("premium")) return "premium";
  if (token7.includes("standard") || token7.includes("lite")) return "standard";
  return "";
}
function first(fields, names) {
  for (const name of names) {
    const value = fields?.[name];
    if (Array.isArray(value)) {
      const joined = value.map((item) => item?.name || item?.id || item).filter(Boolean).join(" ");
      if (joined) return joined;
    } else if (value !== void 0 && value !== null && String(value).trim()) {
      return value;
    }
  }
  return "";
}
function cleanToken(value) {
  return String(value == null ? "" : value).trim().toLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// shared/model-visibility.mjs
var CUSTOMER_TIERS = ["public_member", "elite", "red_card", "standard", "premium", "vip_black_card", "svip"];
var CONTACT_KINDS = ["email", "phone"];
function normalizeVisibilityContact(kind, value) {
  if (typeof value !== "string" || value.length > 254) return "";
  const contact = value.trim().toLowerCase();
  if (kind === "email") return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : "";
  if (kind !== "phone" || !/^\+?[\d ()-]+$/.test(contact)) return "";
  const digits = contact.replace(/\D/g, "");
  if (/^0[1-9]\d{7,8}$/.test(digits)) return "+66" + digits.slice(1);
  if (contact.startsWith("+") && /^[1-9]\d{7,14}$/.test(digits)) return "+" + digits;
  if (/^00[1-9]\d{7,14}$/.test(digits)) return "+" + digits.slice(2);
  return "";
}
async function visibilityRef(namespace, value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(namespace + ":" + value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
var visibilityContactRef = (kind, contact) => visibilityRef("mmd-discovery-contact-v1:" + kind, contact);
var visibilityMemberRef = (memberId) => visibilityRef("mmd-discovery-member-v1", memberId);

// sigil-booking-worker/src/customer-discovery-policy.js
var DISCOVERY_POLICY_FIELD = "customer_discovery_policy_json";
var MEMBER_REF = /^[a-f0-9]{64}$/;
function visibilityRequirements(records) {
  const result = { tiers: false, points: false, contacts: false };
  for (const record of records) {
    try {
      const policy = JSON.parse(record?.fields?.[DISCOVERY_POLICY_FIELD] || "{}");
      result.tiers ||= Boolean(policy.customer_tiers?.length);
      result.points ||= policy.minimum_earned_points != null;
      result.contacts ||= Boolean(policy.blocked_contacts?.length);
    } catch {
    }
  }
  return result;
}
function customerDiscoveryAllowed(fields = {}, viewer = "") {
  const viewerRef = typeof viewer === "string" ? viewer : viewer?.memberRef;
  const raw = fields[DISCOVERY_POLICY_FIELD];
  if (raw === void 0 || raw === null || raw === "") return true;
  let policy;
  try {
    policy = typeof raw === "string" && raw.length <= 64e3 ? JSON.parse(raw) : null;
  } catch {
    return false;
  }
  if (!policy || policy.schema_version !== "model_customer_discovery_v1" || typeof policy.require_verified_customer !== "boolean" || !Array.isArray(policy.blocked_member_refs) || policy.blocked_member_refs.length > 500 || policy.blocked_member_refs.some((ref) => typeof ref !== "string" || !MEMBER_REF.test(ref))) return false;
  if ((policy.require_verified_customer || policy.blocked_member_refs.length) && !MEMBER_REF.test(viewerRef)) return false;
  if (policy.blocked_member_refs.includes(viewerRef)) return false;
  const { customer_tiers: tiers = [], minimum_earned_points: minimum = null, blocked_contacts: contacts = [] } = policy;
  if (!Array.isArray(tiers) || !tiers.every((tier) => CUSTOMER_TIERS.includes(tier)) || minimum !== null && (!Number.isSafeInteger(minimum) || minimum < 0) || !Array.isArray(contacts) || contacts.length > 100 || !contacts.every((item) => CONTACT_KINDS.includes(item?.kind) && MEMBER_REF.test(item.ref))) return false;
  if (contacts.some((item) => !Array.isArray(viewer?.contactRefs?.[item.kind]) || viewer.contactRefs[item.kind].includes(item.ref))) return false;
  if (tiers.length && !tiers.some((tier) => viewer?.tiers?.includes(tier))) return false;
  return minimum === null || Number.isSafeInteger(viewer?.earnedPoints) && viewer.earnedPoints >= minimum;
}

// shared/my-mmd-fast-trust-source.mjs
var MY_MMD_FAST_TRUST_SCHEMA = Object.freeze({
  canonicalTable: "MMD \u2014 LINE OFC Client Import Staging",
  canonicalLineUserIdField: "LINE User ID",
  canonicalRenamedNameField: "Current LINE Rename",
  canonicalClientField: "Canonical Client",
  legacyTable: "LINE OFC Client Import Staging",
  legacyLineUserIdField: "line_user_id",
  legacyRenamedNameField: "line_renamed_name"
});
function resolveFastTrustAirtableSource(env = {}) {
  const table2 = clean(env.AIRTABLE_FAST_TRUST_LINE_OFC_STAGING_TABLE) || MY_MMD_FAST_TRUST_SCHEMA.canonicalTable;
  const legacy = table2 === MY_MMD_FAST_TRUST_SCHEMA.legacyTable;
  return {
    table: table2,
    lineUserIdField: safeFieldName(
      env.AIRTABLE_FAST_TRUST_LINE_USER_ID_FIELD,
      legacy ? MY_MMD_FAST_TRUST_SCHEMA.legacyLineUserIdField : MY_MMD_FAST_TRUST_SCHEMA.canonicalLineUserIdField
    ),
    renamedNameField: safeFieldName(
      env.AIRTABLE_FAST_TRUST_RENAMED_NAME_FIELD,
      legacy ? MY_MMD_FAST_TRUST_SCHEMA.legacyRenamedNameField : MY_MMD_FAST_TRUST_SCHEMA.canonicalRenamedNameField
    ),
    canonicalClientField: safeFieldName(
      env.AIRTABLE_FAST_TRUST_CANONICAL_CLIENT_FIELD,
      MY_MMD_FAST_TRUST_SCHEMA.canonicalClientField
    )
  };
}
function fastTrustLineFormula(lineUserId, source = resolveFastTrustAirtableSource()) {
  const lineId = String(lineUserId || "").trim();
  if (!/^U[0-9a-f]{32}$/i.test(lineId)) return "";
  const field = safeFieldName(source?.lineUserIdField, MY_MMD_FAST_TRUST_SCHEMA.canonicalLineUserIdField);
  return `{${field}}=${formulaString(lineId)}`;
}
function fastTrustRenamedName(record, source = resolveFastTrustAirtableSource()) {
  const fields = record?.fields && typeof record.fields === "object" ? record.fields : {};
  const names = [
    source?.renamedNameField,
    MY_MMD_FAST_TRUST_SCHEMA.canonicalRenamedNameField,
    MY_MMD_FAST_TRUST_SCHEMA.legacyRenamedNameField
  ].filter(Boolean);
  for (const name of names) {
    const value = clean(fields[name]);
    if (value) return value;
  }
  return "";
}
function safeFieldName(value, fallback) {
  const text4 = clean(value) || fallback;
  if (!text4 || text4.length > 120 || /[{}\r\n]/.test(text4)) return fallback;
  return text4;
}
function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function clean(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

// auth-worker/src/my-mmd-fast-trust-entitlement.js
var SOURCE = "line_oa_renamed_name_fast_trust";
var RANK = { vip: 1, svip: 2, black_card: 3 };
var HARD_STOP = /* @__PURE__ */ new Set(["blocked", "suspended", "revoked"]);
async function buildFastTrustEntitlement(env = {}, lineUserId = "", listRecords, canonicalRecords = []) {
  const lineId = canonicalLineId(lineUserId);
  if (!lineId || typeof listRecords !== "function") return null;
  if (hasExplicitHardStop(canonicalRecords)) return null;
  const source = resolveFastTrustAirtableSource(env);
  const filterByFormula = fastTrustLineFormula(lineId, source);
  if (!source.table || !filterByFormula) return null;
  const records = await listRecords(source.table, {
    filterByFormula,
    maxRecords: 20
  });
  const candidates = (Array.isArray(records) ? records : []).flatMap((record) => {
    const renamed = fastTrustRenamedName(record, source);
    const tier = trustedTierFromRenamedName(renamed);
    return tier ? [{ tier, renamed }] : [];
  });
  if (!candidates.length) return null;
  candidates.sort((a, b) => RANK[b.tier] - RANK[a.tier]);
  const winner = candidates[0];
  return {
    id: `fasttrust_${winner.tier}`,
    fields: {
      entitlement_id: `fasttrust_${winner.tier}`,
      capability: winner.tier,
      member_lifecycle_status: "active",
      member_status: "active",
      access_status: "active",
      relationship_tier: winner.tier,
      source: SOURCE,
      source_ref: `${SOURCE}:${winner.tier}`,
      line_renamed_name: winner.renamed,
      fast_trust: true
    }
  };
}
function trustedTierFromRenamedName(value) {
  const text4 = String(value || "").replace(/\s+/g, " ").trim().replace(/(?:\s*[-–—|/]\s*)+$/, "").trim();
  if (!text4) return null;
  if (/(?:^|[^A-Za-z0-9])black\s*card$/i.test(text4)) return "black_card";
  if (/(?:^|[^A-Za-z0-9])svip$/i.test(text4)) return "svip";
  if (/(?:^|[^A-Za-z0-9])vip$/i.test(text4)) return "vip";
  return null;
}
function hasExplicitHardStop(records = []) {
  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || record || {};
    for (const value of [fields.member_lifecycle_status, fields.member_status, fields.access_status, fields.status]) {
      if (HARD_STOP.has(token2(value))) return true;
    }
  }
  return false;
}
function canonicalLineId(value) {
  const id = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}
function token2(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// auth-worker/src/protected-telegram-room-policy.js
var PROTECTED_ROOMS = Object.freeze(["black", "svip"]);

// auth-worker/src/member-downstream-access-reconciler.js
var PRIVATE_DRIVE = /* @__PURE__ */ new Set([
  CAPABILITIES.PRIVATE_STANDARD,
  CAPABILITIES.PRIVATE_PREMIUM,
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD
]);
var PREMIUM_DRIVE = /* @__PURE__ */ new Set([
  CAPABILITIES.PRIVATE_PREMIUM,
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD
]);

// auth-worker/src/my-mmd-runtime-index.js
var ENTITLEMENT_TABLE = "MMD \u2014 Member Entitlements";
var FAST_TRUST_SOURCE = "line_oa_renamed_name_fast_trust";
async function readEntitlementSnapshot(env, identity = {}) {
  const empty = () => ({ ...resolveMemberEntitlements([]), source_status: "unavailable" });
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return empty();
  const clauses = [];
  const email = normalizeEmail(identity.email);
  const lineUserId = canonicalLineId2(identity.line_user_id);
  if (email) clauses.push(`LOWER({${env.AIRTABLE_ENTITLEMENT_MEMBER_EMAIL_FIELD || "member_email"}})=${formulaString2(email)}`);
  if (lineUserId) clauses.push(`{${env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD || "line_user_id"}}=${formulaString2(lineUserId)}`);
  if (!clauses.length) return empty();
  try {
    const records = await airtableList(env, env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS || ENTITLEMENT_TABLE, {
      filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`,
      maxRecords: 100
    });
    const adapted = records.map((record) => ({
      ...record,
      fields: {
        ...record?.fields || {},
        member_status: record?.fields?.member_lifecycle_status || record?.fields?.member_status || ""
      }
    }));
    let fastTrust = null;
    if (lineUserId) {
      try {
        fastTrust = await buildFastTrustEntitlement(
          env,
          lineUserId,
          (tableName3, params) => airtableList(env, tableName3, params),
          records
        );
        if (fastTrust) adapted.push(fastTrust);
      } catch (error) {
        console.warn({ event: "my_mmd_fast_trust_entitlement_unavailable", failure_class: safeFailure(error) });
      }
    }
    const snapshot = resolveMemberEntitlements(adapted);
    return {
      ...snapshot,
      source_status: "verified",
      fast_trust: fastTrust ? {
        active: true,
        tier: fastTrust.fields.capability,
        tier_source: FAST_TRUST_SOURCE,
        history_state: "recovery_pending"
      } : null
    };
  } catch (error) {
    console.warn({ event: "my_mmd_entitlement_snapshot_unavailable", failure_class: safeFailure(error) });
    return empty();
  }
}
async function airtableList(env, tableName3, params = {}) {
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableName3)}`);
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  const init = { headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}` } };
  const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init)) : await fetch(url.toString(), init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.records)) throw new Error(`airtable_${response.status || "malformed"}`);
  return data.records;
}
function canonicalLineId2(value) {
  const id = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}
function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}
function formulaString2(value) {
  return `'${String(value || "").replace(/'/g, "\\'")}'`;
}
function safeFailure(error) {
  return String(error?.message || error || "unknown").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80) || "unknown";
}

// sigil-booking-worker/src/public-profiles-catalog.js
var MODELS_FIELDS = Object.freeze({ workingName: "fldShiT60bmCxFxRu" });
var MODEL_MEDIA_FIELDS = Object.freeze({
  model: "fldknjo3y47i3lR33",
  mediaType: "fldJRlyE6RMaze62",
  reviewStatus: "fldQiEnIJj5LjGy52",
  teaserSafe: "fldAvK1Xv0lnoZIXv",
  fileType: "fldakN0VbkG9fuPnI"
});
var APPLICATION_FIELDS = Object.freeze({
  canonicalModel: "fldBPLNmVfbfjsNeN",
  workingName: "fldY8Jf7H70Tn1S93",
  nickname: "fldUIqNSM6Z9dK8Tj",
  customerScope: "fldEkwim5KmCjA4rg",
  applicationType: "fld3KMefCywUTNIoQ",
  reviewStatus: "fldInXMklAz53CiCq",
  intakeStatus: "fldHk2h9Rf6g5UlZw",
  submittedAt: "fldRs4JdlxOdtlqp9",
  payloadJson: "fldJ9ldETtMF2Qbqf",
  approvedRoles: "fldz20JiFUK9ubk1c",
  bookingMode: "fldjo1NpDcB0JXk91",
  publicProfileApproved: "fldcnCF3KrdAd4cfa",
  publicImageApproved: "fldFm1ouEn5TlyLUo",
  credentialStatus: "fldFM8T50S1zObdVP",
  nonMemberImageConsent: "fldUMJEUVK3GNmomA",
  nonMemberPromoRoles: "fldQgqdiVPTMRfawj",
  publicPromoConsentStatus: "fldsD2K6T1UGyggvp",
  publicPromoConsentAt: "fld8M8tXWQsDpsouB",
  publicPromoConsentVersion: "fldbI0gUNjwtIUXd2",
  publicPromoConsentRevokedAt: "fld1A7uvWaJIhwjOg",
  publicPromoConsentSource: "fldB5TqIGAOvF01uj"
});

// shared/model-sales-control-v1.mjs
function canonicalAudiencesFromSnapshot(snapshot = {}) {
  const output = /* @__PURE__ */ new Set();
  const active = new Set(
    values(snapshot?.capability_state?.active || snapshot?.active_capabilities || snapshot?.capabilities).map((value) => token3(value?.name || value)).filter(Boolean)
  );
  const access = snapshot?.access && typeof snapshot.access === "object" ? snapshot.access : {};
  if (active.size || access.member === true || access.public_member === true || access.member_access === true) {
    output.add("public_member");
  }
  if (active.has("elite") || access.elite === true) output.add("elite");
  if (active.has("red_card") || active.has("redcard") || access.red_card === true) output.add("red_card");
  if (active.has("private_standard") || active.has("standard") || access.standard === true) output.add("standard");
  if (active.has("private_premium") || active.has("premium") || access.premium === true) output.add("premium");
  if (active.has("vip") || active.has("black_card") || active.has("blackcard") || access.vip === true || access.black_card === true) {
    output.add("vip_black_card");
  }
  if (active.has("svip") || access.svip === true) output.add("svip");
  return output;
}
function selectName(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value.name || value.value || "";
  return value;
}
function values(value) {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  return [value];
}
function token3(value) {
  return clean2(selectName(value), 180).toLowerCase().normalize("NFKC").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function clean2(value, max = 500) {
  return String(value == null ? "" : value).trim().slice(0, max);
}

// shared/private-model-work-capabilities.mjs
function normalizePrivateWork(value) {
  const v = normalizeToken(value);
  if (v === "vip" || v.includes("vip")) return "vip";
  if (v === "pn" || v === "np" || /(^|\s)(?:pn|np)($|\s)/.test(v)) return "pn";
  return "";
}
function derivePrivateServiceLevel(fields = {}, { allowPathFallback = false } = {}) {
  const canonicalRaw = first2(fields, ["private_service_level", "Private Service Level"]);
  const canonical = normalizeToken(canonicalRaw);
  if (canonical) {
    if (canonical === "none") return { level: "none", source: "private_service_level" };
    if (canonical.includes("vip")) return { level: "vip", source: "private_service_level" };
    if (canonical === "pn" || canonical.startsWith("pn ")) return { level: "pn", source: "private_service_level" };
  }
  const formatRaw = first2(fields, ["private_work_format", "Private Work Format", "work_format", "Work Format"]);
  const format = normalizeToken(formatRaw);
  if (format) {
    if (format.includes("vip")) return { level: "vip", source: "private_work_format" };
    if (format === "pn" || format.startsWith("pn ")) return { level: "pn", source: "private_work_format" };
  }
  const pnAbility = normalizeToken(first2(fields, ["pn_ability", "PN Ability", "pn_compatible", "PN Compatible", "can_pn"]));
  if (["yes", "true", "1", "approved", "allowed"].includes(pnAbility)) {
    return { level: "pn", source: "pn_ability" };
  }
  if (allowPathFallback) {
    const path = normalizeToken(first2(fields, ["source_folder", "folder_path", "drive_path", "legacy_folder", "folder_scope_key"]));
    if (path) {
      if (path.includes("exclusive vip") || path.includes("vip models") || path.includes(" vip ") || path.startsWith("vip ")) {
        return { level: "vip", source: "source_folder_migration_fallback" };
      }
      if (path.includes("exclusive pn") || path.includes("pn models") || path.includes(" pn ") || path.startsWith("pn ")) {
        return { level: "pn", source: "source_folder_migration_fallback" };
      }
    }
  }
  return { level: "", source: "unclassified" };
}
function privateWorkCapabilities(level) {
  const v = normalizePrivateWork(level);
  if (v === "vip") return ["vip", "pn"];
  if (v === "pn") return ["pn"];
  return [];
}
function privateWorkAllowed(level, requestedWork) {
  const requested = normalizePrivateWork(requestedWork);
  const normalizedLevel = normalizePrivateWork(level);
  if (!requested) return true;
  if (requested === "vip") return normalizedLevel === "vip";
  if (requested === "pn") return normalizedLevel === "vip" || normalizedLevel === "pn";
  return false;
}
function first2(fields, keys) {
  for (const key of keys) {
    if (!fields || !Object.prototype.hasOwnProperty.call(fields, key)) continue;
    const value = scalar(fields[key]);
    if (value) return value;
  }
  return "";
}
function scalar(value) {
  if (Array.isArray(value)) return value.length ? scalar(value[0]) : "";
  if (value && typeof value === "object") return clean3(value.name ?? value.value ?? value.label ?? value.id ?? "");
  if (value === true) return "true";
  if (value === false) return "false";
  return clean3(value);
}
function normalizeToken(value) {
  return clean3(value).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[_/\\|:+-]+/g, " ").replace(/\s+/g, " ").trim();
}
function clean3(value) {
  return String(value ?? "").trim();
}

// sigil-booking-worker/src/index.js
var CUSTOMER_EXCLUDED_MODEL_IDS = /* @__PURE__ */ new Set(["rec13E9zF71wnDotX", "rec687cy5e8sx6yLI", "rec88tNFcOJwgrQVE"]);
function customerModelExcluded(recordId) {
  return CUSTOMER_EXCLUDED_MODEL_IDS.has(str(recordId));
}
var PUBLIC_SEARCH_ENTITLEMENT = Object.freeze({ access: { public_member: true } });
function sanitizeModelForBooking(record, { scope, privateAllowed, allowedFolders = [], customerLane = "", workLane = "", profileFilters = {}, viewerRef = "", env }) {
  const f = record.fields || {};
  if (customerModelExcluded(record.id)) return null;
  if (!customerDiscoveryAllowed(f, viewerRef)) return null;
  const status2 = token4(f.status || f.availability_status);
  if (["inactive", "blocked", "archived", "hidden", "retired"].includes(status2)) return null;
  const clientVisibilityStatus = token4(f.client_visibility_status);
  const approvedVisibility = token4(f.approved_client_visibility);
  const visibilityReviewStatus = token4(f.visibility_review_status);
  const visibilityConfigured = ["client_visibility_status", "approved_client_visibility", "visibility_review_status"].some((field) => Object.hasOwn(f, field));
  if (visibilityConfigured && (clientVisibilityStatus !== "approved" || visibilityReviewStatus && visibilityReviewStatus !== "approved" || !["standard", "featured", "vip", "black_card"].includes(approvedVisibility))) return null;
  if (isProtectedCampaignModel(f)) return null;
  if (!customerLaneMatches(f, customerLane)) return null;
  if (!modelProfileMatches(f, profileFilters)) return null;
  if (["vip", "black_card"].includes(approvedVisibility)) return null;
  const canPublic = bool(f.can_work_public) || bool(f["Public Search Enabled"]) || token4(f.sales_layer).includes("public") || token4(f.visibility) === "public";
  const canPrivate = bool(f.can_work_private) || token4(f.sales_layer).includes("private") || token4(f.private_tier) || token4(f.private_work_format);
  const folder = canPrivate ? inferCustomerModelFolder(f) : "";
  const folderAllowed = Boolean(folder && allowedFolders.includes(folder));
  if (scope === "private") {
    if (!privateAllowed || !canPrivate || !folderAllowed) return null;
  } else if (scope === "booking") {
    if (!canPublic && !(privateAllowed && canPrivate && folderAllowed)) return null;
  } else if (!canPublic) return null;
  const effectiveScope = canPublic && scope !== "private" ? "public" : "private";
  const privateLevel = effectiveScope === "private" ? derivePrivateServiceLevel(f).level : "";
  if (effectiveScope === "private" && !privateWorkAllowed(privateLevel, workLane)) return null;
  const durationOptions = effectiveScope === "private" ? defaultDurationOptions(folder, f) : [];
  return compact({
    model_id: record.id,
    model_record_id: str(f.model_record_id || record.id),
    model_key: str(f.unique_key || f.canonical_slug || f.model_key),
    unique_key: str(f.unique_key),
    display_name: str(f.working_name || f.nickname || f.display_name_compact || "Model"),
    working_name: str(f.working_name),
    nickname: str(f.nickname),
    height_cm: customerProfileNumber(f.height_cm, 100, 230),
    weight_kg: customerProfileNumber(f.weight_kg, 30, 200),
    body_type: customerProfileChoice(f.body_type, ["lean", "athletic", "muscular", "slim", "soft"]),
    skin_tone: customerProfileChoice(f.skin_tone, ["fair", "light", "medium", "tan", "deep"]),
    source: "approved_catalog",
    asset_source: "approved_catalog",
    preview_approved: bool(f["Preview Image Approved"]),
    scope: effectiveScope,
    access_folder: effectiveScope === "private" ? folder : void 0,
    duration_options: durationOptions,
    private_service_level: effectiveScope === "private" ? privateLevel : void 0,
    private_work_capabilities: effectiveScope === "private" ? privateWorkCapabilities(privateLevel) : void 0,
    work_lane: workLane || void 0,
    booking_discovery: scope === "booking" ? true : void 0
  });
}
function customerProfileNumber(value, min, max) {
  if (value === "" || value === null || value === void 0) return void 0;
  const number2 = Number(value);
  return Number.isFinite(number2) && number2 >= min && number2 <= max ? Math.round(number2) : void 0;
}
function customerProfileChoice(value, allowed) {
  const normalized = token4(value);
  return allowed.includes(normalized) ? normalized : void 0;
}
function str(v) {
  return v == null ? "" : String(v).trim();
}
function bool(v) {
  return v === true || ["1", "true", "yes", "y", "active", "approved"].includes(token4(v));
}
function token4(v) {
  return str(v).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function compact(obj) {
  return Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => v !== void 0 && v !== null && v !== ""));
}

// shared/model-media-slot-coordinator.mjs
var PUBLIC_LIMITS = Object.freeze({ photo: 8, clip: 1 });
var PRIVATE_LIMITS = Object.freeze({ photo: 2, clip: 1 });
var RESERVATION_TTL_MS = Object.freeze({ public: 10 * 60 * 1e3, private: 30 * 60 * 1e3 });
var COMMITTED_BRIDGE_TTL_MS = 5 * 60 * 1e3;
var modelMediaSlotInternals = Object.freeze({
  PUBLIC_LIMITS,
  PRIVATE_LIMITS,
  RESERVATION_TTL_MS,
  COMMITTED_BRIDGE_TTL_MS
});

// shared/private-media.mjs
var PRIVATE_MEDIA_BUCKET = "mmd-private-model-media";
var PRIVATE_UPLOAD_TTL_MS = 30 * 60 * 1e3;
var MIME = /* @__PURE__ */ new Map([["image/jpeg", ["jpg", 25 * 1024 ** 2]], ["image/png", ["png", 25 * 1024 ** 2]], ["image/webp", ["webp", 25 * 1024 ** 2]], ["video/mp4", ["mp4", 25 * 1024 ** 2]]]);
function mediaError(code4, status2 = 409) {
  return Object.assign(new Error(code4), { code: code4, status: status2 });
}
function mediaTable(env) {
  return env.AIRTABLE_TABLE_MODEL_MEDIA_ASSETS || env.AIRTABLE_TABLE_MODEL_MEDIA || "tblrpQXhHnbTU9RhW";
}
function privateBucket(env) {
  if (!env.PRIVATE_MODEL_MEDIA?.head || !env.PRIVATE_MODEL_MEDIA?.get) throw mediaError("private_media_storage_unavailable", 503);
  return env.PRIVATE_MODEL_MEDIA;
}
function mediaKind(mime) {
  return mime === "video/mp4" ? "private_clip" : MIME.has(mime) ? "private_pic" : "";
}
function privateKey(fields) {
  const model = fields.Model?.[0], id = fields.media_id, ext = MIME.get(fields.file_type)?.[0];
  if (!/^rec[a-zA-Z0-9]+$/.test(model || "") || !/^media_[a-zA-Z0-9-]+$/.test(id || "") || !ext) throw mediaError("private_media_metadata_invalid");
  const key = `private-model-media/${model}/${id}.${ext}`;
  if (fields.r2_bucket !== PRIVATE_MEDIA_BUCKET || fields.private_original_key !== key) throw mediaError("private_media_storage_mismatch");
  return key;
}
async function mediaRequest(env, table2, suffix = "", init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw mediaError("media_registry_unavailable", 503);
  const response = await (env.AIRTABLE_HTTP?.fetch?.bind(env.AIRTABLE_HTTP) || fetch)(new Request(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}${suffix}`, {
    ...init,
    headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" }
  }));
  if (!response.ok) throw mediaError("media_registry_unavailable", 503);
  return response.json();
}
async function readMediaByRecord(env, recordId) {
  if (!/^rec[a-zA-Z0-9]+$/.test(recordId || "")) throw mediaError("media_record_required", 400);
  return mediaRequest(env, mediaTable(env), `/${recordId}`);
}
async function assertPrivateObject(env, record, approved = false, expectedKind = "") {
  const f = record?.fields || {};
  if (!["private_gallery", "flash_preview"].includes(f.media_type)) throw mediaError("private_media_policy_invalid");
  if (approved && (f.review_status !== "approved" || f.private_safe !== true)) throw mediaError("private_media_not_approved", 403);
  const kind = mediaKind(f.file_type);
  if (!kind || expectedKind && kind !== expectedKind) throw mediaError("private_media_kind_mismatch");
  const key = privateKey(f);
  const object2 = await privateBucket(env).head(key);
  if (!object2 || object2.size !== f.file_size_bytes || object2.httpMetadata?.contentType !== f.file_type || object2.customMetadata?.media_id !== f.media_id || object2.customMetadata?.model_record_id !== f.Model[0] || !/^[a-f0-9]{64}$/.test(object2.customMetadata?.sha256 || "")) throw mediaError("private_media_object_unverified", 503);
  return { key, kind, contentType: f.file_type, size: object2.size, sha256: object2.customMetadata.sha256 };
}

// r5/flush/curated-hosted-staging-overlay/flush-main-photo-approved.mjs
var CURATED_FLUSH_CATEGORIES = Object.freeze(["travel", "extreme"]);
var FLUSH_MAIN_PHOTO_CATEGORIES = Object.freeze(["standard", "premium", ...CURATED_FLUSH_CATEGORIES]);
async function resolveApprovedFlushMainPhoto({
  model,
  run,
  receipt,
  approvedAssets,
  verifiedAccess,
  readApprovedObject
}) {
  const modelId = model?.id;
  const folderId = model?.fields?.drive_folder_id;
  const tier = model?.accessFolder;
  if (!/^rec[A-Za-z0-9]+$/.test(modelId || "") || !folderId || !FLUSH_MAIN_PHOTO_CATEGORIES.includes(tier)) return null;
  const customerScopeAllowed = verifiedAccess?.kind === "booking" && !CURATED_FLUSH_CATEGORIES.includes(tier) || verifiedAccess?.kind === "curated_discovery" && CURATED_FLUSH_CATEGORIES.includes(tier);
  const customerAllowed = customerScopeAllowed && verifiedAccess.visibilityEnforced === true && verifiedAccess.allowedFolders?.includes(tier) && verifiedAccess.eligibleModelIds?.includes(modelId);
  const modelAllowed = verifiedAccess?.kind === "my_model" && verifiedAccess.modelId === modelId;
  if (!customerAllowed && !modelAllowed) return null;
  if (!Array.isArray(run?.main_photos) || !Array.isArray(run.candidates) || !Array.isArray(approvedAssets) || typeof readApprovedObject !== "function") return null;
  const choices = run.main_photos.filter((choice) => choice.folder_id === folderId);
  if (choices.length !== 1) return null;
  const selected = choices[0];
  const candidates = run.candidates.filter((candidate2) => candidate2.category === tier && candidate2.ancestry?.[1] === folderId && candidate2.visibility === "review" && candidate2.file_id === selected.file_id && candidate2.version === selected.version && typeof selected.version === "string" && selected.version);
  if (candidates.length !== 1 || !/^rec[A-Za-z0-9]+$/.test(receipt?.review_record_id || "") || !/^[a-f0-9]{64}$/.test(receipt?.sha256 || "")) return null;
  const candidate = candidates[0];
  const input = JSON.stringify([candidate.root_id, candidate.file_id, candidate.version, candidate.visibility]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  const intakeId = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (receipt.id !== intakeId) return null;
  const matches2 = approvedAssets.filter((row) => {
    const f = row?.fields;
    return Array.isArray(f?.Model) && f.Model.length === 1 && f.Model[0] === modelId && Array.isArray(f["MMD \u2014 Model Review Requests"]) && f["MMD \u2014 Model Review Requests"].length === 1 && f["MMD \u2014 Model Review Requests"][0] === receipt.review_record_id && f.media_type === "private_gallery" && ["private", "private_candidate"].includes(f.media_visibility) && f.review_status === "approved" && f.private_safe === true && /^media_[A-Za-z0-9-]+$/.test(f.media_id || "") && ["image/jpeg", "image/png", "image/webp"].includes(f.file_type);
  });
  if (matches2.length !== 1) return null;
  const asset = matches2[0];
  const object2 = await Promise.resolve().then(() => readApprovedObject(asset)).catch(() => null);
  if (object2?.sha256 !== receipt.sha256 || object2.kind !== "private_pic") return null;
  return { mediaId: asset.fields.media_id };
}

// member-pages-worker/src/member-history-preload.js
var AIRTABLE_API = "https://api.airtable.com/v0";
var CLIENTS_TABLE = "tblVv58TCbwh5j1fS";
var RECONCILIATION_TABLE = "tblNV1b5sMC2fQPxt";
var SCHEMA = "my_mmd_batch_preload_v1";
var DEFAULT_MAX_AGE_MS = 18 * 60 * 60 * 1e3;
var CACHE_TTL_SECONDS = 15 * 60;
var TIMEOUT_MS = 8e3;
async function readMemberHistoryPreload(env = {}, lineUserId, { now = /* @__PURE__ */ new Date() } = {}) {
  if (!safeLineUserId(lineUserId)) return unavailable("identity_invalid");
  if (!clean4(env.AIRTABLE_API_KEY) || !clean4(env.AIRTABLE_BASE_ID)) return unavailable("airtable_not_configured");
  const cacheKey = await preloadCacheKey(lineUserId);
  const cached = await env.LIFF_IDENTITY_KV?.get?.(cacheKey, "json").catch(() => null);
  const invalidatedAt = Number(await env.LIFF_IDENTITY_KV?.get?.(`${cacheKey}:invalidated`).catch(() => 0)) || 0;
  const cachedResult = validateCachedResult(cached, now, env);
  if (cachedResult && Date.parse(cachedResult.projection?.computed_at || "") < invalidatedAt) return unavailable("source_changed");
  if (cachedResult) return { ...cachedResult, cache: "hit" };
  const clients = await airtableList2(env, env.AIRTABLE_TABLE_CLIENTS || CLIENTS_TABLE, {
    filterByFormula: `{line_user_id}=${formulaString3(lineUserId)}`,
    maxRecords: 3
  });
  if (clients.length !== 1) return unavailable(clients.length > 1 ? "client_ambiguous" : "client_missing");
  const clientId = clean4(clients[0]?.id);
  if (!safeRecordId(clientId)) return unavailable("client_invalid");
  const rows = await airtableList2(env, env.AIRTABLE_CLIENT_LIFECYCLE_RECONCILIATION_TABLE || RECONCILIATION_TABLE, {
    filterByFormula: `{reconciliation_id}=${formulaString3(`client:${clientId}`)}`,
    maxRecords: 2
  });
  if (rows.length !== 1) return unavailable(rows.length > 1 ? "projection_ambiguous" : "projection_missing", { clientId });
  const projection = parseObject(rows[0]?.fields?.projection_json);
  if (Date.parse(projection.computed_at || "") < invalidatedAt) return unavailable("source_changed", { clientId });
  const validated = validateProjection(projection, { clientId, now, env });
  if (!validated.available) return validated;
  const result = {
    ...validated,
    reconciliationRecordId: clean4(rows[0]?.id),
    cache: "miss"
  };
  await env.LIFF_IDENTITY_KV?.put?.(cacheKey, JSON.stringify(result), { expirationTtl: CACHE_TTL_SECONDS }).catch(() => {
  });
  return result;
}
function validateProjection(projection, { clientId = "", now = /* @__PURE__ */ new Date(), env = {} } = {}) {
  if (!projection || typeof projection !== "object" || Array.isArray(projection)) return unavailable("projection_invalid", { clientId });
  if (clean4(projection.schema) !== SCHEMA) return unavailable("projection_schema_mismatch", { clientId });
  if (clientId && clean4(projection.client_id) !== clean4(clientId)) return unavailable("projection_client_mismatch", { clientId });
  if (clean4(projection.points_policy?.mode) !== "expiring_lots" || projection.points_policy?.expires !== true) {
    return unavailable("projection_points_policy_mismatch", { clientId });
  }
  const computedMs = Date.parse(clean4(projection.computed_at));
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(computedMs) || !Number.isFinite(nowMs)) return unavailable("projection_timestamp_invalid", { clientId });
  const ageMs = Math.max(0, nowMs - computedMs);
  if (ageMs > preloadMaxAgeMs(env)) return unavailable("projection_stale", { clientId, ageMs });
  return {
    available: true,
    reason: "batch_preload_ready",
    clientId: clean4(projection.client_id),
    projection,
    ageMs,
    schema: SCHEMA
  };
}
function recoveryStatusFromPreload(preload, trigger = "preload", now = /* @__PURE__ */ new Date()) {
  if (preload?.available !== true) return null;
  const projection = preload.projection || {};
  const pending = nonNegativeInt(projection.unresolved_history_reviews) + nonNegativeInt(projection.unqueued_legacy_history_count) + nonNegativeInt(projection.private_history_candidate_count);
  const reconciled = clean4(projection.history_backfill_status) === "reconciled" && clean4(projection.identity?.state) !== "review_required";
  return {
    state: reconciled ? "reconciled" : "review_required",
    source_note_count: nonNegativeInt(projection.source_note_count),
    candidate_count: nonNegativeInt(projection.completed_service_count),
    pending_review_count: pending,
    materialized_count: nonNegativeInt(projection.completed_service_count),
    verified_service_spend_thb: money(projection.lifetime_service_spend_thb),
    lifetime_service_spend_thb: money(projection.lifetime_service_spend_thb),
    service_spend_365d_thb: money(projection.eligible_service_spend_365d_thb),
    completed_service_count: nonNegativeInt(projection.completed_service_count),
    historical_points_recovered: nonNegativeInt(projection.points_earned_lifetime_ledger),
    historical_points_added: 0,
    current_points_total: nonNegativeIntOrNull(projection.current_points_confirmed),
    points_expire: true,
    source_pending: false,
    preload_source: SCHEMA,
    projection_computed_at: isoDate(projection.computed_at),
    trigger: bounded(trigger, 32) || "preload",
    reason: reconciled ? "batch_preload_ready" : "batch_preload_review_required",
    updated_at: new Date(now).toISOString()
  };
}
function validateCachedResult(value, now, env) {
  if (!value || typeof value !== "object" || value.available !== true) return null;
  const validated = validateProjection(value.projection, { clientId: value.clientId, now, env });
  if (!validated.available) return null;
  return {
    ...validated,
    reconciliationRecordId: clean4(value.reconciliationRecordId)
  };
}
async function airtableList2(env, table2, { filterByFormula = "", maxRecords = 2 } = {}) {
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}`);
  if (filterByFormula) url.searchParams.set("filterByFormula", filterByFormula);
  url.searchParams.set("maxRecords", String(maxRecords));
  url.searchParams.set("pageSize", String(Math.min(100, maxRecords)));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const request = new Request(url.toString(), {
      headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" },
      signal: controller.signal
    });
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || !Array.isArray(payload.records)) throw new Error(`airtable_${response.status || "malformed"}`);
    return payload.records.slice(0, maxRecords);
  } finally {
    clearTimeout(timeout);
  }
}
function unavailable(reason, extra = {}) {
  return { available: false, reason, ...extra, schema: SCHEMA };
}
function preloadMaxAgeMs(env) {
  const configured3 = Number(env.MY_MMD_PRELOAD_MAX_AGE_MS);
  return Number.isFinite(configured3) && configured3 >= 60 * 60 * 1e3 ? configured3 : DEFAULT_MAX_AGE_MS;
}
async function preloadCacheKey(lineUserId) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean4(lineUserId)));
  const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 24);
  return `my-mmd-preload:v1:${hash}`;
}
function formulaString3(value) {
  return `'${clean4(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function parseObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(clean4(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function nonNegativeInt(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
}
function nonNegativeIntOrNull(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null;
}
function money(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}
function isoDate(value) {
  const parsed = Date.parse(clean4(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}
function safeLineUserId(value) {
  return /^U[a-f0-9]{32}$/i.test(clean4(value));
}
function safeRecordId(value) {
  return /^rec[A-Za-z0-9]{6,32}$/.test(clean4(value));
}
function bounded(value, length) {
  return clean4(value).slice(0, length);
}
function clean4(value) {
  return String(value == null ? "" : value).trim();
}
var __test = Object.freeze({
  CACHE_TTL_SECONDS,
  DEFAULT_MAX_AGE_MS,
  SCHEMA,
  preloadCacheKey,
  validateCachedResult
});

// member-pages-worker/src/liff-gateway-airtable.js
var AIRTABLE_API2 = "https://api.airtable.com/v0";
var DEFAULT_AIRTABLE_REQUEST_TIMEOUT_MS = 1e4;
var MIN_AIRTABLE_REQUEST_TIMEOUT_MS = 500;
var MAX_AIRTABLE_REQUEST_TIMEOUT_MS = 1e4;
var CANONICAL_MEMBER_ROUTE = "/sigil/member/membership";
var AIRTABLE_MEMBER_ROUTE = "/member/membership";
var CLEARABLE_SESSION_FIELDS = /* @__PURE__ */ new Set([
  "route_after_liff",
  "payment_intent_session_id",
  "signed_route_token_hash"
]);
var TABLE_DEFAULTS = Object.freeze({
  RENEWAL_SESSIONS: "tblXjQFwo0A2cHseh",
  FLOW_SCREENS: "tbl1g1uRkvLg5NdM1",
  HYPE_LANE_DECISIONS: "tblvUnooDYwVsHY91",
  MODEL_SERVICE_AUDIENCE: "tbluxhFpAAu6yY9mp",
  NON_GAY_PACKAGE_RULES: "tble4VuGT9gPsJ2Sh",
  PACKAGES: "tblg2z8dENx75yHka"
});
var LIFF_INTENTS = /* @__PURE__ */ new Set(["signup", "renew", "status", "promo", "hall", "continue_payment", "unknown"]);
var SOURCE_CHANNELS = /* @__PURE__ */ new Set(["telegram_preview", "line_oa", "line_liff", "web_promotion", "member_page", "admin_console", "unknown"]);
var HYPE_DECISION_STATUSES = /* @__PURE__ */ new Set(["not_started", "asking_intent", "asking_audience", "decided", "manual_review", "blocked", "completed"]);
var HALL_AUDIENCES = /* @__PURE__ */ new Set(["female_view", "lgbt_view", "manual_review", "unknown"]);
var MODEL_VISIBILITY_MODES = /* @__PURE__ */ new Set(["show_female_profiles", "show_lgbt_profiles", "manual_review_only", "hold_until_selected"]);
var RENEWAL_FLOW_STATUSES = /* @__PURE__ */ new Set([
  "started",
  "identity_linked",
  "legacy_match_found",
  "legacy_match_needs_review",
  "member_id_pending",
  "profile_preview_ready",
  "renewal_pending_payment",
  "payment_proof_uploaded",
  "renewal_pending_review",
  "renewal_verified",
  "materialized",
  "blocked",
  "cancelled",
  "error"
]);
var SCREEN_KEYS = /* @__PURE__ */ new Set([
  "start_intent",
  "audience_select",
  "signup_package",
  "renew_member_lookup",
  "payment_start",
  "hall_route",
  "manual_review",
  "status_result"
]);
var PRICING_LANES = /* @__PURE__ */ new Set([
  "standard_1199",
  "premium_2999",
  "blackcard_25000",
  "gay_extreme_900",
  "believe_member_2999",
  "special_review",
  "unknown"
]);
var HYPE_PACKAGE_CONTEXTS = /* @__PURE__ */ new Set([
  "believe_member_2999",
  "special_review",
  "unknown"
]);
var CORE_PACKAGE_CODES = /* @__PURE__ */ new Set(["standard", "premium"]);
var CORE_PACKAGE_PRICING_LANES = Object.freeze({
  standard: "standard_1199",
  premium: "premium_2999"
});
var HYPE_ROUTE_TARGETS = /* @__PURE__ */ new Set([
  "/hall",
  "/believe/inme",
  "manual_review"
]);
var ROUTES = /* @__PURE__ */ new Set([
  CANONICAL_MEMBER_ROUTE,
  "/member/payments",
  "/member/dashboard",
  "/hall",
  "/member/promotion",
  "manual_review"
]);
var LiffGatewayStorageError = class extends Error {
  constructor(code4 = "LIFF_GATEWAY_STORAGE_UNAVAILABLE") {
    super(code4);
    this.code = code4;
  }
};
function getLiffGatewayStore(env = {}) {
  if (isTestStore(env.LIFF_GATEWAY_STORE)) return env.LIFF_GATEWAY_STORE;
  if (!hasAirtableBindings(env)) return null;
  return new AirtableLiffGatewayStore(env);
}
var AirtableLiffGatewayStore = class {
  constructor(env) {
    this.env = env;
  }
  async upsertSession(session, recordId = "") {
    const renewalSessionId = String(session.session_id || "").trim();
    if (!renewalSessionId) throw new LiffGatewayStorageError("LIFF_GATEWAY_SESSION_INVALID");
    const fields = compactFields({
      renewal_session_id: renewalSessionId,
      ...recordId ? {} : {
        line_user_id: lineSubject(session.line_user_id),
        renewal_flow_status: selectValue(session.renewal_flow_status, RENEWAL_FLOW_STATUSES),
        // The member-facing LIFF gateway verifies LINE identity only. It must
        // never write the renewal/payment authority field `verified_at`.
        // Current in-flight LIFF KV sessions still call the identity timestamp
        // `verified_at`; map that legacy shape to `identity_linked_at` only.
        identity_linked_at: identityLinkedTimestamp(session)
      },
      liff_intent: selectValue(session.liff_intent, LIFF_INTENTS),
      source_channel: selectValue(session.source_channel, SOURCE_CHANNELS),
      hype_decision_status: selectValue(session.hype_decision_status, HYPE_DECISION_STATUSES),
      hall_audience_context: selectValue(session.hall_audience_context, HALL_AUDIENCES),
      model_visibility_mode: selectValue(session.model_visibility_mode, MODEL_VISIBILITY_MODES),
      pricing_lane: selectValue(session.pricing_lane, PRICING_LANES),
      payment_intent_session_id: session.payment_intent_session_id,
      requested_package: CORE_PACKAGE_CODES.has(session.requested_package) ? session.requested_package : void 0,
      renewal_amount_thb: Number(session.renewal_amount_thb) > 0 ? Number(session.renewal_amount_thb) : void 0,
      route_after_liff: airtableSessionRoute(session.route_after_liff),
      signed_route_token_hash: session.signed_route_token_hash,
      campaign_code: session.campaign_code,
      campaign_claim_id: session.campaign_claim_id,
      promo_code: session.promo_code,
      promo_status: session.promo_status
    }, { preserveNullKeys: recordId ? CLEARABLE_SESSION_FIELDS : void 0 });
    const table2 = tableName(this.env, "LIFF_RENEWAL_SESSIONS");
    const record = recordId ? await this.write("PATCH", table2, { recordId, body: { fields } }) : await this.write("POST", table2, { body: { fields } });
    const resolvedId = String(record?.id || "").trim();
    if (!resolvedId) throw new LiffGatewayStorageError("LIFF_GATEWAY_STORAGE_MALFORMED");
    return { record_id: resolvedId };
  }
  async ensureRenewalPaymentSession({ sessionId, lineUserId, packageCode, amountThb }) {
    if (!sessionId || !lineSubject(lineUserId) || !CORE_PACKAGE_CODES.has(packageCode) || !(amountThb > 0)) throw new LiffGatewayStorageError("LIFF_GATEWAY_SESSION_INVALID");
    const table2 = tableName(this.env, "LIFF_RENEWAL_SESSIONS");
    const existing = await this.list(table2, { filterByFormula: `{renewal_session_id}=${formulaString4(sessionId)}`, maxRecords: 2 });
    if (existing.length > 1 || existing.length === 1 && (existing[0].fields?.line_user_id !== lineUserId || existing[0].fields?.requested_package !== packageCode || Number(existing[0].fields?.renewal_amount_thb) !== amountThb)) throw new LiffGatewayStorageError("LIFF_RENEWAL_PAYMENT_IDENTITY_CONFLICT");
    if (existing.length === 1) return { record_id: existing[0].id };
    const result = await this.write("PATCH", table2, { body: {
      performUpsert: { fieldsToMergeOn: ["renewal_session_id"] },
      records: [{ fields: {
        renewal_session_id: sessionId,
        line_user_id: lineUserId,
        liff_intent: "renew",
        source_channel: "line_liff",
        requested_package: packageCode,
        renewal_amount_thb: amountThb,
        payment_intent_session_id: sessionId
      } }]
    } });
    if (result?.records?.length !== 1 || !result.records[0]?.id) throw new LiffGatewayStorageError("LIFF_GATEWAY_STORAGE_MALFORMED");
    return { record_id: result.records[0].id };
  }
  async resolveMembershipReview(lineUserId) {
    const subject = lineSubject(lineUserId);
    if (!subject) throw new LiffGatewayStorageError("LIFF_MEMBERSHIP_REVIEW_IDENTITY_INVALID");
    const records = await this.list(tableName(this.env, "LIFF_RENEWAL_SESSIONS"), {
      filterByFormula: `{line_user_id}=${formulaString4(subject)}`,
      maxRecords: 2,
      // Session recency is identity-link chronology. Payment/renewal
      // `verified_at` is a separate authority and must never order identity
      // sessions or make an identity-only row look officially verified.
      sort: [{ field: "identity_linked_at", direction: "desc" }]
    });
    if (!records.length) return membershipReview(false, "none", "none");
    const latest = records[0]?.fields;
    if (!latest || typeof latest !== "object") throw new LiffGatewayStorageError("LIFF_MEMBERSHIP_REVIEW_MALFORMED");
    const latestIdentityLinkedAt = verifiedTimestamp(latest.identity_linked_at);
    if (!latestIdentityLinkedAt || records.length > 1 && latestIdentityLinkedAt === verifiedTimestamp(records[1]?.fields?.identity_linked_at)) {
      throw new LiffGatewayStorageError("LIFF_MEMBERSHIP_REVIEW_AMBIGUOUS");
    }
    const sourceState = String(latest.renewal_flow_status || "").trim();
    return normalizeMembershipReview(sourceState);
  }
  async recordDecision(decision) {
    const renewalSessionId = String(decision.liff_session_id || "").trim();
    if (!renewalSessionId) throw new LiffGatewayStorageError("LIFF_GATEWAY_SESSION_INVALID");
    const hallAudienceContext = selectValue(decision.hall_audience_context, HALL_AUDIENCES);
    const modelVisibilityMode = selectValue(decision.model_visibility_mode, MODEL_VISIBILITY_MODES);
    const pricingLane = selectValue(decision.pricing_lane, PRICING_LANES);
    const routeAfterLiff = selectValue(decision.route_after_liff, ROUTES);
    const sessionRecords = await this.list(tableName(this.env, "LIFF_RENEWAL_SESSIONS"), {
      filterByFormula: `{renewal_session_id}=${formulaString4(renewalSessionId)}`,
      maxRecords: 2
    });
    if (sessionRecords.length !== 1 || !String(sessionRecords[0]?.id || "").trim()) {
      throw new LiffGatewayStorageError("LIFF_GATEWAY_STORAGE_MALFORMED");
    }
    const packageContext = HYPE_PACKAGE_CONTEXTS.has(pricingLane) ? pricingLane : void 0;
    const routeTarget = HYPE_ROUTE_TARGETS.has(routeAfterLiff) ? routeAfterLiff : void 0;
    const fields = compactFields({
      decision_id: `hype_lane_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
      "LINE Renewal Session": [String(sessionRecords[0].id).trim()],
      source_channel: "line_liff",
      source_path: CANONICAL_MEMBER_ROUTE,
      hall_audience_context: hallAudienceContext,
      model_visibility_mode: modelVisibilityMode,
      package_context: packageContext,
      route_target: routeTarget
    });
    await this.write("POST", tableName(this.env, "HYPE_LANE_DECISIONS"), { body: { fields } });
  }
  async loadScreen(screenKey) {
    if (!SCREEN_KEYS.has(screenKey)) return null;
    const records = await this.list(tableName(this.env, "FLOW_SCREENS"), {
      filterByFormula: `{screen_key}=${formulaString4(screenKey)}`,
      maxRecords: 1
    });
    return sanitizeScreenRecord(records[0]?.fields, screenKey);
  }
  async resolvePackage(packageCode, intent = "renew") {
    const normalized = normalizePackageCode(packageCode);
    if (!normalized) return null;
    if (CORE_PACKAGE_CODES.has(normalized)) {
      const records2 = await this.list(tableName(this.env, "PACKAGES"), {
        filterByFormula: `{code}=${formulaString4(normalized)}`,
        maxRecords: 2
      });
      if (records2.length !== 1) return null;
      return sanitizeCorePackageRecord(records2[0]?.fields, normalized, intent);
    }
    const records = await this.list(tableName(this.env, "NON_GAY_PACKAGE_RULES"), {
      filterByFormula: `{package_rule_code}=${formulaString4(normalized)}`,
      maxRecords: 2
    });
    if (records.length !== 1) return null;
    return sanitizeContextPackageRecord(records[0]?.fields, normalized);
  }
  async hasHallAudienceInventory(audienceContext) {
    const field = audienceContext === "female_view" ? "show_profile_to_female" : audienceContext === "lgbt_view" ? "show_profile_to_lgbt" : "";
    if (!field) return false;
    const records = await this.list(tableName(this.env, "MODEL_SERVICE_AUDIENCE"), {
      filterByFormula: `AND({hall_public_model_group}=${formulaString4("publux_model")}, {${field}}=TRUE())`,
      maxRecords: 1
    });
    return records.length === 1;
  }
  async list(table2, { filterByFormula, maxRecords, sort } = {}) {
    const record = await this.write("GET", table2, { query: { filterByFormula, maxRecords, sort } });
    return Array.isArray(record?.records) ? record.records : [];
  }
  async write(method, table2, { recordId = "", body, query } = {}) {
    const url = new URL(`${AIRTABLE_API2}/${encodeURIComponent(String(this.env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}${recordId ? `/${encodeURIComponent(recordId)}` : ""}`);
    if (query?.filterByFormula) url.searchParams.set("filterByFormula", query.filterByFormula);
    if (query?.maxRecords) url.searchParams.set("maxRecords", String(query.maxRecords));
    for (const [index, item] of (Array.isArray(query?.sort) ? query.sort : []).entries()) {
      url.searchParams.set(`sort[${index}][field]`, String(item?.field || ""));
      url.searchParams.set(`sort[${index}][direction]`, item?.direction === "asc" ? "asc" : "desc");
    }
    const controller = new AbortController();
    const startedAt = Date.now();
    const timeout = setTimeout(() => controller.abort(), liffGatewayAirtableTimeoutMs(this.env));
    try {
      const response = await fetch(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${this.env.AIRTABLE_API_KEY}`,
          ...body ? { "content-type": "application/json" } : {}
        },
        body: body ? JSON.stringify(body) : void 0,
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== "object") {
        throw new LiffGatewayStorageError(response.status === 401 || response.status === 403 ? "LIFF_GATEWAY_STORAGE_FORBIDDEN" : "LIFF_GATEWAY_STORAGE_UNAVAILABLE");
      }
      return payload;
    } catch (error) {
      const code4 = error instanceof LiffGatewayStorageError ? error.code : "LIFF_GATEWAY_STORAGE_UNAVAILABLE";
      console.warn({
        event: "liff_gateway_airtable_failure",
        operation: method,
        failure_class: error?.name === "AbortError" ? "timeout" : code4 === "LIFF_GATEWAY_STORAGE_FORBIDDEN" ? "forbidden" : "storage_unavailable",
        duration_ms: Math.max(0, Date.now() - startedAt)
      });
      if (error instanceof LiffGatewayStorageError) throw error;
      throw new LiffGatewayStorageError();
    } finally {
      clearTimeout(timeout);
    }
  }
};
function isTestStore(value) {
  return Boolean(value && typeof value.upsertSession === "function" && typeof value.recordDecision === "function" && typeof value.loadScreen === "function" && typeof value.resolvePackage === "function" && typeof value.hasHallAudienceInventory === "function");
}
function hasAirtableBindings(env) {
  return Boolean(String(env.AIRTABLE_API_KEY || "").trim() && String(env.AIRTABLE_BASE_ID || "").trim());
}
function tableName(env, key) {
  return String(env[`AIRTABLE_TABLE_${key}`] || TABLE_DEFAULTS[key] || TABLE_DEFAULTS[key.replace(/^LIFF_/, "")] || "").trim();
}
function compactFields(fields, { preserveNullKeys } = {}) {
  return Object.fromEntries(Object.entries(fields).filter(([key, value]) => {
    if (value === void 0 || value === "") return false;
    return value !== null || preserveNullKeys?.has(key);
  }));
}
function selectValue(value, allowed) {
  if (value === void 0 || value === null || value === "") return value;
  const normalized = String(value).trim();
  if (!allowed.has(normalized)) throw new LiffGatewayStorageError("LIFF_GATEWAY_SCHEMA_MISMATCH");
  return normalized;
}
function airtableSessionRoute(value) {
  const route = selectValue(value, ROUTES);
  return route === CANONICAL_MEMBER_ROUTE ? AIRTABLE_MEMBER_ROUTE : route;
}
function liffGatewayAirtableTimeoutMs(env = {}) {
  const configured3 = Number(env.AIRTABLE_REQUEST_TIMEOUT_MS);
  if (!Number.isInteger(configured3)) return DEFAULT_AIRTABLE_REQUEST_TIMEOUT_MS;
  return Math.min(MAX_AIRTABLE_REQUEST_TIMEOUT_MS, Math.max(MIN_AIRTABLE_REQUEST_TIMEOUT_MS, configured3));
}
function formulaString4(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function normalizePackageCode(value) {
  const code4 = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code4) ? code4 : "";
}
function lineSubject(value) {
  const subject = String(value || "").trim();
  return /^U[0-9A-Za-z_-]{8,159}$/.test(subject) ? subject : "";
}
function verifiedTimestamp(value) {
  const timestamp2 = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(timestamp2)) return "";
  return Number.isFinite(Date.parse(timestamp2)) ? timestamp2 : "";
}
function identityLinkedTimestamp(session = {}) {
  const explicit = verifiedTimestamp(session.identity_linked_at);
  if (explicit) return explicit;
  return String(session.renewal_flow_status || "").trim() === "identity_linked" ? verifiedTimestamp(session.verified_at) : "";
}
function membershipReview(exists, state, sourceState) {
  return {
    membership_review: { exists, state, authoritative: true },
    source_state: sourceState
  };
}
function normalizeMembershipReview(sourceState) {
  if (!RENEWAL_FLOW_STATUSES.has(sourceState)) return membershipReview(true, "incomplete", sourceState || "unknown");
  if (sourceState === "legacy_match_needs_review") return membershipReview(true, "pending_application", sourceState);
  if (sourceState === "member_id_pending") return membershipReview(true, "approved_awaiting_member_creation", sourceState);
  if (["renewal_pending_payment", "payment_proof_uploaded", "renewal_pending_review"].includes(sourceState)) {
    return membershipReview(true, "pending_payment_review", sourceState);
  }
  if (["blocked", "cancelled"].includes(sourceState)) return membershipReview(true, "rejected", sourceState);
  if (sourceState === "error") return membershipReview(true, "incomplete", sourceState);
  return membershipReview(true, "none", sourceState);
}
function sanitizeScreenRecord(fields, screenKey) {
  if (!fields || typeof fields !== "object") return null;
  if (String(fields.screen_key || "").trim() !== screenKey) return null;
  const status2 = String(fields.status || "").trim().toLowerCase();
  if (status2 && status2 !== "active") return null;
  return null;
}
function sanitizeCorePackageRecord(fields, requestedCode, intent) {
  if (!fields || typeof fields !== "object") return null;
  if (!CORE_PACKAGE_CODES.has(requestedCode) || normalizePackageCode(fields.code) !== requestedCode) return null;
  const pricingLane = CORE_PACKAGE_PRICING_LANES[requestedCode];
  const priceThb = numberField(fields.price);
  const renewPriceThb = numberField(fields.renew_price);
  const durationDays = numberField(fields.duration_days);
  const tier = String(fields.tier || "").trim().toLowerCase();
  const isActive = fields.is_active === true;
  const approvalValue = fields.require_approval;
  if (approvalValue !== void 0 && typeof approvalValue !== "boolean") return null;
  if (!isActive || tier !== requestedCode) return null;
  if (!Number.isInteger(priceThb) || priceThb < 0 || priceThb > 25e4) return null;
  if (!Number.isInteger(renewPriceThb) || renewPriceThb < 0 || renewPriceThb > 25e4) return null;
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3660) return null;
  return {
    package_code: requestedCode,
    pricing_lane: pricingLane,
    amount_thb: intent === "signup" ? priceThb : renewPriceThb,
    duration_days: durationDays,
    points_after_verification: 0,
    requires_manual_review: approvalValue === true
  };
}
function sanitizeContextPackageRecord(fields, requestedCode) {
  if (!fields || typeof fields !== "object") return null;
  if (normalizePackageCode(fields.package_rule_code) !== requestedCode) return null;
  const pricingLane = String(fields.pricing_lane || "").trim();
  const amountThb = numberField(fields.price_thb);
  const durationDays = numberField(fields.duration_days);
  const pointsAfterVerification = numberField(fields.points_granted);
  if (typeof fields.requires_manual_review !== "boolean") return null;
  const requiresManualReview = fields.requires_manual_review;
  if (!HYPE_PACKAGE_CONTEXTS.has(pricingLane) || !Number.isInteger(amountThb) || amountThb < 0 || amountThb > 25e4 || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 3660 || !Number.isInteger(pointsAfterVerification) || pointsAfterVerification < 0 || pointsAfterVerification > 1e5) return null;
  return {
    package_code: requestedCode,
    pricing_lane: pricingLane,
    amount_thb: amountThb,
    duration_days: durationDays,
    points_after_verification: pointsAfterVerification,
    requires_manual_review: requiresManualReview
  };
}
function numberField(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : NaN;
}

// member-pages-worker/src/care-back-claim-store.js
var AIRTABLE_API3 = "https://api.airtable.com/v0";
var CAMPAIGN_ID = "6-years-care-back";
var CAMPAIGN_NAME = "6 YEARS CARE BACK";
var LANDING_PATH = "/promotion/6-years-care-back";
var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var COUPON_VALIDITY_MONTHS = 2;
var COUPON_MAX_DISCOUNT_PERCENT = 10;
var EXISTING_MEMBER_VERIFY_EXTENSION_DAYS = 365;
var RENEWED_MEMBER_BONUS_POINTS = 150;
var NEW_MEMBER_WELCOME_POINTS = 66;
var POINTS_RATE_THB = 100;
var BIRTHDAY_PHASE_END_AT = "2026-08-31T16:59:59.999Z";
var CONTINUATION_PHASE_END_AT = "2026-10-31T16:59:59.999Z";
var TABLE_DEFAULTS2 = Object.freeze({
  CLAIMS: "MMD \u2014 Campaign Claims",
  PROMO_CODES: "MMD \u2014 Promo Codes",
  BENEFIT_APPLICATIONS: "MMD \u2014 Campaign Benefit Applications"
});
var CareBackStoreError = class extends Error {
  constructor(code4 = "CARE_BACK_STORAGE_UNAVAILABLE") {
    super(code4);
    this.code = code4;
  }
};
function getCareBackStore(env = {}) {
  if (env.CARE_BACK_STORE && typeof env.CARE_BACK_STORE.openOrResume === "function") return env.CARE_BACK_STORE;
  if (!String(env.AIRTABLE_API_KEY || "").trim() || !String(env.AIRTABLE_BASE_ID || "").trim()) return null;
  return new AirtableCareBackStore(env);
}
var AirtableCareBackStore = class {
  constructor(env) {
    this.env = env;
  }
  async readCouponWallet({ identityHash, memberId, now = /* @__PURE__ */ new Date() }) {
    const identity = requiredHash(identityHash);
    const member = requiredMemberId(memberId);
    const secret = String(this.env.CARE_BACK_CODE_SECRET || this.env.LIFF_SESSION_SECRET || "");
    if (secret.length < 32) throw new CareBackStoreError("CARE_BACK_CODE_SECRET_MISSING");
    const derived = await deriveClaimAndCode(identity, secret);
    const claims = await this.list(tableName2(this.env, "CLAIMS"), `AND({campaign_id}=${formulaString5(CAMPAIGN_ID)},{line_user_id_hash}=${formulaString5(identity)})`, 2);
    if (claims.length > 1) throw new CareBackStoreError("CARE_BACK_CLAIM_CONFLICT");
    if (!claims.length) return couponWallet({}, customerCoupon("draft", "", "", "wish_required", "\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23\u0E16\u0E36\u0E07 MMD \u0E01\u0E48\u0E2D\u0E19\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E04\u0E39\u0E1B\u0E2D\u0E07"));
    const claimFields = claims[0].fields || {};
    if (String(claimFields.matched_member_id || "") !== member) throw new CareBackStoreError("CARE_BACK_MEMBER_CONFLICT");
    const codes = await this.list(tableName2(this.env, "PROMO_CODES"), `{code}=${formulaString5(derived.code)}`, 2);
    if (codes.length > 1) throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    const promoFields = codes[0]?.fields || {};
    if (codes[0] && (String(promoFields.campaign_code || "") !== CAMPAIGN_ID || promoClaimId(promoFields.payload_json) !== derived.claimId)) {
      throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    }
    const clock = requiredClock(now);
    const status2 = safeCodeStatus(promoFields.status);
    const activatedAt = safeTimestamp(promoFields.activated_at);
    const expiresAt = safeTimestamp(promoFields.expires_at);
    const walletState = normalizedUseCount(promoFields.used_count) >= 1 || status2 === "used" ? "used" : ["revoked", "invalid"].includes(status2) ? status2 : status2 === "expired" || expiresAt && Date.parse(expiresAt) <= clock.getTime() ? "expired" : status2 === "active" ? "ready" : !promoWishSubmitted(promoFields.payload_json) ? "wish_required" : "verification_required";
    const coupon = customerCoupon(status2, activatedAt, expiresAt, walletState, "");
    return couponWallet(promoFields, coupon);
  }
  async openOrResume({ identityHash, memberId, memberProfile, wishSubmitted = false, now = /* @__PURE__ */ new Date() }) {
    const identity = requiredHash(identityHash);
    const member = requiredMemberId(memberId);
    const secret = String(this.env.CARE_BACK_CODE_SECRET || this.env.LIFF_SESSION_SECRET || "");
    if (secret.length < 32) throw new CareBackStoreError("CARE_BACK_CODE_SECRET_MISSING");
    const clock = requiredClock(now);
    const derived = await deriveClaimAndCode(identity, secret);
    const observed = observedMemberState(memberProfile);
    const claims = await this.list(tableName2(this.env, "CLAIMS"), `AND({campaign_id}=${formulaString5(CAMPAIGN_ID)},{line_user_id_hash}=${formulaString5(identity)})`, 2);
    if (claims.length > 1) throw new CareBackStoreError("CARE_BACK_CLAIM_CONFLICT");
    let claim = claims[0] || null;
    let resumed = Boolean(claim);
    let campaignPhase = null;
    if (claim) {
      const fields = claim.fields || {};
      if (String(fields.matched_member_id || "") !== member) throw new CareBackStoreError("CARE_BACK_MEMBER_CONFLICT");
      campaignPhase = storedCampaignPhase(fields.payload_json) || legacyCampaignPhase(fields.campaign_reference_date);
    } else {
      campaignPhase = currentCampaignPhase(clock);
      if (!campaignPhase) throw new CareBackStoreError("CARE_BACK_CAMPAIGN_CLOSED");
      const createdAt = clock.toISOString();
      const claimPolicy2 = initialClaimPolicy(observed);
      claim = await this.create(tableName2(this.env, "CLAIMS"), {
        claim_id: derived.claimId,
        campaign_id: CAMPAIGN_ID,
        line_user_id_hash: identity,
        campaign_reference_date: createdAt,
        matched_member_id: member,
        match_status: claimPolicy2.match_status,
        classification_group: claimPolicy2.classification_group,
        default_months: claimPolicy2.default_months,
        membership_tier_snapshot: observed.tier || void 0,
        payment_status: claimPolicy2.payment_status,
        payment_required: claimPolicy2.payment_required,
        review_status: claimPolicy2.review_status,
        claim_status: claimPolicy2.claim_status,
        created_at: createdAt,
        updated_at: createdAt,
        payload_json: JSON.stringify({
          schema_version: 3,
          source: "liff_verified",
          observed_membership_status: observed.status,
          coupon_policy: couponPolicySnapshot(),
          membership_benefit: claimPolicy2.membership_benefit,
          points_policy: pointsPolicySnapshot(claimPolicy2),
          campaign_phase: campaignPhase.id,
          campaign_phase_end_at: campaignPhase.ends_at
        })
      });
    }
    const claimFields = claim.fields || {};
    const claimPolicy = resolvedClaimPolicy(claimFields, observed);
    const normalizedClaim = await this.ensureClaimPolicy(claim, claimPolicy, observed);
    claim = normalizedClaim.record;
    const codes = await this.list(tableName2(this.env, "PROMO_CODES"), `{code}=${formulaString5(derived.code)}`, 2);
    if (codes.length > 1) throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    let promo = codes[0] || null;
    if (promo) {
      const fields = promo.fields || {};
      const linkedClaimId = promoClaimId(fields.payload_json);
      if (String(fields.campaign_code || "") !== CAMPAIGN_ID || linkedClaimId !== derived.claimId) {
        throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
      }
    } else if (couponIssuanceGatePassed(claimPolicy, observed, wishSubmitted)) {
      const coupon2 = couponStateFor(claimPolicy, observed, {}, clock, wishSubmitted);
      promo = await this.create(tableName2(this.env, "PROMO_CODES"), compactFields2({
        code: derived.code,
        campaign_code: CAMPAIGN_ID,
        campaign_name: CAMPAIGN_NAME,
        issued_channel: "line",
        landing_path: LANDING_PATH,
        status: coupon2.status,
        activated_at: coupon2.activated_at || void 0,
        expires_at: coupon2.expires_at || void 0,
        max_uses: 1,
        used_count: 0,
        package_scope: ["all"],
        benefit_type: "discount_percent",
        created_by: "member-pages-worker",
        created_at: clock.toISOString(),
        payload_json: JSON.stringify({
          schema_version: 3,
          claim_id: String(claim.fields?.claim_id || derived.claimId),
          policy_state: coupon2.policy_state,
          wish_submitted: Boolean(wishSubmitted),
          coupon_policy: couponPolicySnapshot()
        })
      }));
      resumed = false;
    }
    if (promo) {
      const normalizedPromo = await this.ensurePromoPolicy(promo, claimPolicy, observed, wishSubmitted, clock);
      promo = normalizedPromo.record;
    }
    const finalClaimFields = claim.fields || {};
    const promoFields = promo?.fields || {};
    const effectiveWishSubmitted = Boolean(wishSubmitted) || promoWishSubmitted(promoFields.payload_json);
    const coupon = couponStateFor(claimPolicy, observed, promoFields, clock, effectiveWishSubmitted);
    const approvedDiscountPercent = coupon.customer_state === "ready" ? validatedApprovedDiscount(promoFields) : null;
    if (claimPolicy.membership_benefit?.kind === "membership_extension" && claimPolicy.membership_benefit.state === "pending_application" && finalClaimFields.claim_status !== "benefit_applied") {
      await this.ensureBenefitApplication({
        claim,
        claimId: String(finalClaimFields.claim_id || derived.claimId),
        benefit: claimPolicy.membership_benefit
      });
    }
    return {
      campaign_id: CAMPAIGN_ID,
      claim_record_id: String(claim.id || ""),
      claim_reference: String(finalClaimFields.claim_id || derived.claimId),
      claim_status: safeClaimStatus(finalClaimFields.claim_status),
      review_status: safeReviewStatus(finalClaimFields.review_status),
      classification_group: safeClassificationGroup(finalClaimFields.classification_group),
      payment_status: safePaymentStatus(finalClaimFields.payment_status),
      payment_required: Boolean(finalClaimFields.payment_required),
      personal_code: promo ? String(promoFields.code || derived.code) : "",
      code_status: safeCodeStatus(promoFields.status),
      activated_at: safeTimestamp(promoFields.activated_at) || null,
      expires_at: safeTimestamp(promoFields.expires_at) || null,
      approved_discount_percent: approvedDiscountPercent,
      discount_percent: 0,
      coupon_state: coupon.customer_state,
      coupon_message: coupon.customer_message,
      membership_benefit: safeMembershipBenefit(claimPolicy.membership_benefit),
      points_policy: safePointsPolicy(claimPolicy.points_policy),
      personalized_benefits: personalizedBenefits(claimPolicy, coupon, approvedDiscountPercent),
      coupon_wallet: couponWallet(promoFields, coupon),
      campaign_phase: safeCampaignPhase(campaignPhase?.id),
      campaign_phase_ends_at: safeTimestamp(campaignPhase?.ends_at),
      wish_submitted: effectiveWishSubmitted,
      resumed
    };
  }
  async approveCouponDiscount({
    identityHash,
    memberId,
    memberProfile,
    modelLevel,
    jobFormat,
    publicModelPercent = null,
    redemptionKey = "",
    now = /* @__PURE__ */ new Date()
  }) {
    const identity = requiredHash(identityHash);
    const member = requiredMemberId(memberId);
    const clock = requiredClock(now);
    const bindingKey = String(redemptionKey || "").trim();
    if (bindingKey) requiredSessionId(bindingKey);
    const secret = String(this.env.CARE_BACK_CODE_SECRET || this.env.LIFF_SESSION_SECRET || "");
    if (secret.length < 32) throw new CareBackStoreError("CARE_BACK_CODE_SECRET_MISSING");
    const derived = await deriveClaimAndCode(identity, secret);
    const claims = await this.list(tableName2(this.env, "CLAIMS"), `AND({campaign_id}=${formulaString5(CAMPAIGN_ID)},{line_user_id_hash}=${formulaString5(identity)})`, 2);
    if (claims.length !== 1) throw new CareBackStoreError(claims.length > 1 ? "CARE_BACK_CLAIM_CONFLICT" : "CARE_BACK_CLAIM_REQUIRED");
    const claim = claims[0];
    const claimFields = claim.fields || {};
    if (String(claimFields.matched_member_id || "") !== member) throw new CareBackStoreError("CARE_BACK_MEMBER_CONFLICT");
    const observed = observedMemberState(memberProfile);
    const claimPolicy = resolvedClaimPolicy(claimFields, observed);
    const codes = await this.list(tableName2(this.env, "PROMO_CODES"), `{code}=${formulaString5(derived.code)}`, 2);
    if (codes.length !== 1) throw new CareBackStoreError(codes.length > 1 ? "CARE_BACK_CODE_CONFLICT" : "CARE_BACK_COUPON_REQUIRED");
    const promo = codes[0];
    const fields = promo.fields || {};
    if (String(fields.campaign_code || "") !== CAMPAIGN_ID || promoClaimId(fields.payload_json) !== derived.claimId) {
      throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    }
    if (!promoWishSubmitted(fields.payload_json)) throw new CareBackStoreError("CARE_BACK_WISH_REQUIRED");
    if (!couponIssuanceGatePassed(claimPolicy, observed, true)) throw new CareBackStoreError("CARE_BACK_ELIGIBILITY_UNRESOLVED");
    const priorRedemption = promoPayload(fields.payload_json).redemption;
    if (bindingKey && priorRedemption?.session_id === bindingKey && (normalizedUseCount(fields.used_count) >= 1 || safeCodeStatus(fields.status) === "used")) {
      const percent = validatedApprovedDiscount(fields);
      if (percent) {
        return { ...redemptionResult(fields, String(fields.code || derived.code), percent, true), status: "used" };
      }
    }
    const coupon = couponStateFor(claimPolicy, observed, fields, clock, true);
    if (coupon.customer_state !== "ready" || safeCodeStatus(fields.status) !== "active") {
      throw new CareBackStoreError(`CARE_BACK_COUPON_${String(coupon.customer_state || "UNAVAILABLE").toUpperCase()}`);
    }
    const normalizedModelLevel = normalizeModelLevel(modelLevel);
    const normalizedJobFormat = normalizeJobFormat(jobFormat);
    if (!normalizedModelLevel || !normalizedJobFormat) throw new CareBackStoreError("CARE_BACK_DISCOUNT_CONTEXT_UNRESOLVED");
    const approved = approvedDiscountFor(normalizedModelLevel, normalizedJobFormat, publicModelPercent);
    if (!approved) throw new CareBackStoreError("CARE_BACK_DISCOUNT_CONTEXT_UNRESOLVED");
    const payload = promoPayload(fields.payload_json);
    const consume = bindingKey ? {
      status: "used",
      used_count: 1
    } : {};
    const desired = compactFields2({
      model_level: normalizedModelLevel,
      job_format: normalizedJobFormat,
      approved_discount_percent: approved,
      benefit_type: "discount_percent",
      benefit_value: null,
      ...consume,
      payload_json: JSON.stringify({
        ...payload,
        schema_version: 3,
        claim_id: derived.claimId,
        policy_state: "ready",
        wish_submitted: true,
        coupon_policy: couponPolicySnapshot(),
        discount_authority: "backend_verified",
        ...bindingKey ? { redemption: { session_id: bindingKey, percent: approved, redeemed_at: clock.toISOString(), source: "booking_confirm" } } : {}
      })
    });
    const updated = needsPatch(fields, desired) ? await this.patch(tableName2(this.env, "PROMO_CODES"), promo.id, desired) : promo;
    if (bindingKey) {
      const check = await this.list(tableName2(this.env, "PROMO_CODES"), `{code}=${formulaString5(derived.code)}`, 2);
      const winner = check.length === 1 ? promoPayload(check[0].fields?.payload_json).redemption : null;
      if (!winner || winner.session_id !== bindingKey) throw new CareBackStoreError("CARE_BACK_COUPON_USED");
    }
    const updatedFields = updated.fields || {};
    return {
      code: String(updatedFields.code || derived.code),
      status: safeCodeStatus(updatedFields.status),
      model_level: normalizeModelLevel(updatedFields.model_level),
      job_format: normalizeJobFormat(updatedFields.job_format),
      approved_discount_percent: validatedApprovedDiscount(updatedFields),
      activated_at: safeTimestamp(updatedFields.activated_at) || null,
      expires_at: safeTimestamp(updatedFields.expires_at) || null,
      single_use: true
    };
  }
  // Customer-entered 6-character code redemption (payment confirmation page).
  // The browser only supplies the code; the discount percent is always derived
  // here from Model level x job format. The coupon is consumed (single use) and
  // bound to the confirming session, so replaying the same session is idempotent
  // and any other session is rejected.
  async redeemCouponByCode({
    code: code4,
    sessionId,
    modelLevel,
    jobFormat,
    publicModelPercent = null,
    memberId = "",
    lineUserIdHash = "",
    now = /* @__PURE__ */ new Date()
  }) {
    const normalizedCode = normalizeEnteredCode(code4);
    if (!normalizedCode) throw new CareBackStoreError("CARE_BACK_CODE_INVALID");
    const session = requiredSessionId(sessionId);
    const clock = requiredClock(now);
    const table2 = tableName2(this.env, "PROMO_CODES");
    const codes = await this.list(table2, `{code}=${formulaString5(normalizedCode)}`, 2);
    if (codes.length > 1) throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    if (!codes.length) throw new CareBackStoreError("CARE_BACK_CODE_NOT_FOUND");
    const promo = codes[0];
    const fields = promo.fields || {};
    if (String(fields.campaign_code || "") !== CAMPAIGN_ID || !promoClaimId(fields.payload_json)) {
      throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    }
    if (!promoWishSubmitted(fields.payload_json)) throw new CareBackStoreError("CARE_BACK_WISH_REQUIRED");
    const identityBound = await this.assertCodeOwner(fields, { memberId, lineUserIdHash });
    const payload = promoPayload(fields.payload_json);
    const status2 = safeCodeStatus(fields.status);
    const used = normalizedUseCount(fields.used_count) >= 1 || status2 === "used";
    if (used) {
      const prior = payload.redemption;
      const percent = validatedApprovedDiscount(fields);
      if (prior && prior.session_id === session && percent) {
        return redemptionResult(fields, normalizedCode, percent, true);
      }
      throw new CareBackStoreError("CARE_BACK_COUPON_USED");
    }
    if (["revoked", "invalid"].includes(status2)) throw new CareBackStoreError("CARE_BACK_COUPON_UNAVAILABLE");
    const activatedAt = safeTimestamp(fields.activated_at);
    const expiresAt = safeTimestamp(fields.expires_at) || (activatedAt ? addCalendarMonths(activatedAt, COUPON_VALIDITY_MONTHS) : "");
    if (status2 === "expired" || expiresAt && Date.parse(expiresAt) <= clock.getTime()) {
      throw new CareBackStoreError("CARE_BACK_COUPON_EXPIRED");
    }
    if (status2 !== "active") throw new CareBackStoreError("CARE_BACK_COUPON_NOT_READY");
    const level = normalizeModelLevel(modelLevel);
    const format = normalizeJobFormat(jobFormat);
    if (!level || !format) throw new CareBackStoreError("CARE_BACK_DISCOUNT_CONTEXT_UNRESOLVED");
    const approved = approvedDiscountFor(level, format, publicModelPercent);
    if (!approved) throw new CareBackStoreError("CARE_BACK_DISCOUNT_CONTEXT_UNRESOLVED");
    const patched = await this.patch(table2, promo.id, {
      model_level: level,
      job_format: format,
      approved_discount_percent: approved,
      benefit_type: "discount_percent",
      status: "used",
      used_count: 1,
      payload_json: JSON.stringify({
        ...payload,
        discount_authority: "backend_verified",
        redemption: { session_id: session, percent: approved, redeemed_at: clock.toISOString(), source: "payment_confirmation_code_entry", identity_bound: identityBound }
      })
    });
    const confirm = await this.list(table2, `{code}=${formulaString5(normalizedCode)}`, 2);
    const winner = confirm.length === 1 ? promoPayload(confirm[0].fields?.payload_json).redemption : null;
    if (!winner || winner.session_id !== session) throw new CareBackStoreError("CARE_BACK_COUPON_USED");
    return { ...redemptionResult(patched.fields || fields, normalizedCode, approved, false), identity_bound: identityBound };
  }
  async assertCodeOwner(promoFields, { memberId = "", lineUserIdHash = "" } = {}) {
    const member = String(memberId || "").trim();
    const lineHash = String(lineUserIdHash || "").trim().toLowerCase();
    if (!member && !lineHash) return false;
    const claimId = promoClaimId(promoFields.payload_json);
    const claims = await this.list(tableName2(this.env, "CLAIMS"), `AND({campaign_id}=${formulaString5(CAMPAIGN_ID)},{claim_id}=${formulaString5(claimId)})`, 2);
    if (claims.length !== 1) throw new CareBackStoreError(claims.length > 1 ? "CARE_BACK_CLAIM_CONFLICT" : "CARE_BACK_CLAIM_REQUIRED");
    const claim = claims[0].fields || {};
    if (lineHash && String(claim.line_user_id_hash || "").toLowerCase() !== lineHash) throw new CareBackStoreError("CARE_BACK_CODE_OWNER_MISMATCH");
    if (member && String(claim.matched_member_id || "") !== member) throw new CareBackStoreError("CARE_BACK_CODE_OWNER_MISMATCH");
    return true;
  }
  // Give a consumed coupon back (cancelled job, wrong job). Only the redemption bound
  // to `sessionId` can be released; history is kept in payload_json.releases.
  async releaseCouponForSession({ sessionId, reason = "", now = /* @__PURE__ */ new Date() }) {
    const session = requiredSessionId(sessionId);
    const clock = requiredClock(now);
    const table2 = tableName2(this.env, "PROMO_CODES");
    const rows = await this.list(table2, `AND({campaign_code}=${formulaString5(CAMPAIGN_ID)},FIND(${formulaString5(`"session_id":${JSON.stringify(session)}`)},{payload_json})>0)`, 3);
    const matches2 = rows.filter((row) => promoPayload(row.fields?.payload_json).redemption?.session_id === session);
    if (matches2.length > 1) throw new CareBackStoreError("CARE_BACK_CODE_CONFLICT");
    if (!matches2.length) throw new CareBackStoreError("CARE_BACK_REDEMPTION_NOT_FOUND");
    const promo = matches2[0];
    const fields = promo.fields || {};
    const payload = promoPayload(fields.payload_json);
    const expiresAt = safeTimestamp(fields.expires_at);
    const expired = expiresAt && Date.parse(expiresAt) <= clock.getTime();
    const { redemption, ...rest } = payload;
    const patched = await this.patch(table2, promo.id, {
      status: expired ? "expired" : "active",
      used_count: 0,
      payload_json: JSON.stringify({
        ...rest,
        releases: [...(Array.isArray(payload.releases) ? payload.releases : []).slice(-9), {
          session_id: session,
          percent: redemption?.percent ?? null,
          released_at: clock.toISOString(),
          reason: String(reason || "").slice(0, 120)
        }]
      })
    });
    return { code: String(patched.fields?.code || fields.code || ""), status: expired ? "expired" : "active", released: true };
  }
  async ensureClaimPolicy(claim, policy, observed) {
    const fields = claim.fields || {};
    const desired = compactFields2({
      match_status: policy.match_status,
      classification_group: policy.classification_group,
      default_months: policy.default_months,
      membership_tier_snapshot: fields.membership_tier_snapshot || observed.tier || void 0,
      payment_status: policy.payment_status,
      payment_required: policy.payment_required,
      review_status: policy.review_status,
      claim_status: policy.claim_status
    });
    if (!needsPatch(fields, desired)) return { record: claim, changed: false };
    return {
      record: await this.patch(tableName2(this.env, "CLAIMS"), claim.id, { ...desired, updated_at: (/* @__PURE__ */ new Date()).toISOString() }),
      changed: true
    };
  }
  async ensurePromoPolicy(promo, claimPolicy, observed, wishSubmitted = false, now = /* @__PURE__ */ new Date()) {
    const fields = promo.fields || {};
    const effectiveWishSubmitted = Boolean(wishSubmitted) || promoWishSubmitted(fields.payload_json);
    const desiredCoupon = couponStateFor(claimPolicy, observed, fields, now, effectiveWishSubmitted);
    const existingApproved = validatedApprovedDiscount(fields);
    const payload = promoPayload(fields.payload_json);
    const desired = compactFields2({
      status: desiredCoupon.status,
      activated_at: desiredCoupon.activated_at || void 0,
      expires_at: desiredCoupon.expires_at || void 0,
      max_uses: 1,
      used_count: normalizedUseCount(fields.used_count),
      package_scope: ["all"],
      benefit_type: "discount_percent",
      benefit_value: null,
      approved_discount_percent: existingApproved,
      payload_json: JSON.stringify({
        ...payload,
        schema_version: 3,
        claim_id: promoClaimId(fields.payload_json),
        policy_state: desiredCoupon.policy_state,
        wish_submitted: effectiveWishSubmitted,
        coupon_policy: couponPolicySnapshot()
      })
    });
    if (!needsPatch(fields, desired)) return { record: promo, changed: false };
    return { record: await this.patch(tableName2(this.env, "PROMO_CODES"), promo.id, desired), changed: true };
  }
  async ensureBenefitApplication({ claim, claimId, benefit }) {
    const idempotencyKey = `${CAMPAIGN_ID}:${claimId}:${benefit.kind}`;
    const records = await this.list(tableName2(this.env, "BENEFIT_APPLICATIONS"), `{idempotency_key}=${formulaString5(idempotencyKey)}`, 2);
    if (records.length > 1) throw new CareBackStoreError("CARE_BACK_BENEFIT_CONFLICT");
    if (records.length) return records[0];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    return this.create(tableName2(this.env, "BENEFIT_APPLICATIONS"), {
      idempotency_key: idempotencyKey,
      claim_id: claimId,
      campaign_id: CAMPAIGN_ID,
      benefit_type: benefit.kind,
      status: "pending",
      before_json: JSON.stringify({ requested_extension_days: benefit.days }),
      retry_count: 0,
      request_id: idempotencyKey,
      created_at: now,
      updated_at: now,
      "Campaign Claim": claim?.id ? [claim.id] : void 0
    });
  }
  async list(table2, filterByFormula, maxRecords) {
    const url = new URL(`${AIRTABLE_API3}/${encodeURIComponent(String(this.env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}`);
    url.searchParams.set("filterByFormula", filterByFormula);
    url.searchParams.set("maxRecords", String(maxRecords));
    return this.request(url, { method: "GET" }).then((payload) => Array.isArray(payload.records) ? payload.records : []);
  }
  async create(table2, fields) {
    const url = new URL(`${AIRTABLE_API3}/${encodeURIComponent(String(this.env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}`);
    const payload = await this.request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ records: [{ fields }], typecast: false })
    });
    const record = payload.records?.[0];
    if (!record?.fields) throw new CareBackStoreError("CARE_BACK_STORAGE_MALFORMED");
    return record;
  }
  async patch(table2, recordId, fields) {
    const id = String(recordId || "").trim();
    if (!/^rec[A-Za-z0-9]{14}$/.test(id)) throw new CareBackStoreError("CARE_BACK_STORAGE_MALFORMED");
    const url = new URL(`${AIRTABLE_API3}/${encodeURIComponent(String(this.env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}/${encodeURIComponent(id)}`);
    const payload = await this.request(url, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fields, typecast: false })
    });
    if (!payload?.fields) throw new CareBackStoreError("CARE_BACK_STORAGE_MALFORMED");
    return payload;
  }
  async request(url, init) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5e3);
    try {
      const response = await fetch(url.toString(), {
        ...init,
        headers: { Authorization: `Bearer ${this.env.AIRTABLE_API_KEY}`, ...init.headers || {} },
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== "object") throw new CareBackStoreError();
      return payload;
    } catch (error) {
      if (error instanceof CareBackStoreError) throw error;
      throw new CareBackStoreError();
    } finally {
      clearTimeout(timeout);
    }
  }
};
async function deriveClaimAndCode(identityHash, secret) {
  const digest = await hmacBytes(secret, `care-back:v1:${requiredHash(identityHash)}`);
  const suffix = [...digest.slice(0, 7)].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  const code4 = [...digest.slice(7, 13)].map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  return { claimId: `CB6-2026-${suffix}`, code: code4 };
}
function addCalendarMonths(value, months = COUPON_VALIDITY_MONTHS) {
  const source = requiredClock(value);
  const amount2 = Number(months);
  if (!Number.isInteger(amount2) || amount2 <= 0 || amount2 > 24) throw new CareBackStoreError("CARE_BACK_VALIDITY_INVALID");
  const day = source.getUTCDate();
  const target = new Date(Date.UTC(
    source.getUTCFullYear(),
    source.getUTCMonth() + amount2,
    1,
    source.getUTCHours(),
    source.getUTCMinutes(),
    source.getUTCSeconds(),
    source.getUTCMilliseconds()
  ));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString();
}
async function hmacBytes(secret, value) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}
function requiredHash(value) {
  const hash = String(value || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new CareBackStoreError("CARE_BACK_IDENTITY_INVALID");
  return hash;
}
function requiredMemberId(value) {
  const memberId = String(value || "").trim();
  if (!memberId || memberId.length > 160 || /[\u0000-\u001f\u007f]/.test(memberId)) throw new CareBackStoreError("CARE_BACK_MEMBER_INVALID");
  return memberId;
}
function tableName2(env, key) {
  return String(env[`AIRTABLE_TABLE_CARE_BACK_${key}`] || TABLE_DEFAULTS2[key]).trim();
}
function formulaString5(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function compactFields2(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== void 0));
}
function promoPayload(value) {
  try {
    const parsed = JSON.parse(String(value || ""));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function promoClaimId(value) {
  return String(promoPayload(value)?.claim_id || "");
}
function observedMemberState(profile) {
  const status2 = ["active", "grace", "expired", "under_review"].includes(String(profile?.membership_status || "")) ? String(profile.membership_status) : "under_review";
  const tier = ["Member", "Standard", "Premium", "Black Card"].includes(String(profile?.tier || "")) ? String(profile.tier) : "Member";
  return { status: status2, tier };
}
function requiredClock(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) throw new CareBackStoreError("CARE_BACK_CLOCK_INVALID");
  return date;
}
function currentCampaignPhase(now) {
  const time = requiredClock(now).getTime();
  if (time <= Date.parse(BIRTHDAY_PHASE_END_AT)) return { id: "birthday", ends_at: BIRTHDAY_PHASE_END_AT };
  if (time <= Date.parse(CONTINUATION_PHASE_END_AT)) return { id: "continuation", ends_at: CONTINUATION_PHASE_END_AT };
  return null;
}
function storedCampaignPhase(value) {
  const parsed = promoPayload(value);
  const id = safeCampaignPhase(parsed?.campaign_phase);
  if (!id || id === "legacy") return null;
  return { id, ends_at: safeTimestamp(parsed?.campaign_phase_end_at) };
}
function legacyCampaignPhase(referenceDate) {
  const date = safeTimestamp(referenceDate);
  const phase = date ? currentCampaignPhase(new Date(date)) : null;
  return phase || { id: "legacy", ends_at: "" };
}
function initialClaimPolicy(observed) {
  if (observed.status === "active" || observed.status === "grace") {
    return {
      match_status: "matched",
      classification_group: "current_member",
      default_months: 12,
      payment_status: "not_required",
      payment_required: false,
      review_status: "not_required",
      claim_status: "benefit_approved",
      membership_benefit: { kind: "membership_extension", days: EXISTING_MEMBER_VERIFY_EXTENSION_DAYS, state: "pending_application" },
      points_policy: {
        reconciliation_state: "pending",
        rate_thb_per_point: POINTS_RATE_THB,
        renewal_bonus_points: 0,
        renewal_bonus_state: "not_offered"
      }
    };
  }
  if (observed.status === "expired") {
    return {
      match_status: "matched",
      classification_group: "inactive_expired",
      default_months: 12,
      payment_status: "not_required",
      payment_required: false,
      review_status: "not_required",
      claim_status: "benefit_approved",
      membership_benefit: { kind: "membership_extension", days: EXISTING_MEMBER_VERIFY_EXTENSION_DAYS, state: "pending_application" },
      points_policy: {
        reconciliation_state: "pending",
        rate_thb_per_point: POINTS_RATE_THB,
        renewal_bonus_points: RENEWED_MEMBER_BONUS_POINTS,
        renewal_bonus_state: "renewal_required"
      }
    };
  }
  return {
    match_status: "manual_review",
    classification_group: "manual_review",
    default_months: void 0,
    payment_status: "not_required",
    payment_required: false,
    review_status: "pending",
    claim_status: "manual_review",
    membership_benefit: null,
    points_policy: {
      reconciliation_state: "manual_review",
      rate_thb_per_point: POINTS_RATE_THB,
      renewal_bonus_points: 0,
      renewal_bonus_state: "not_offered"
    }
  };
}
function resolvedClaimPolicy(fields, observed) {
  const existingGroup = String(fields.classification_group || "");
  if (["current_member", "active_member"].includes(existingGroup)) return initialClaimPolicy(observed);
  if (["inactive_expired", "former_member", "recently_expired", "long_expired"].includes(existingGroup)) {
    const policy = initialClaimPolicy({ ...observed, status: "expired" });
    const paymentVerified2 = String(fields.payment_status || "") === "verified";
    const membershipRestored = observed.status === "active" || observed.status === "grace";
    return {
      ...policy,
      payment_status: paymentVerified2 ? "verified" : "not_required",
      payment_required: false,
      claim_status: "benefit_approved",
      membership_benefit: {
        ...policy.membership_benefit,
        state: "pending_application"
      },
      points_policy: {
        ...policy.points_policy,
        renewal_bonus_state: paymentVerified2 && membershipRestored ? "pending_application" : "renewal_required"
      }
    };
  }
  if (existingGroup === "new_member") {
    const paymentVerified2 = String(fields.payment_status || "") === "verified";
    const reviewApproved = String(fields.review_status || "") === "approved";
    const membershipActivated = observed.status === "active" || observed.status === "grace";
    const approved = paymentVerified2 && reviewApproved && membershipActivated;
    return {
      match_status: "matched",
      classification_group: "new_member",
      default_months: Number(fields.default_months) || 6,
      payment_status: paymentVerified2 ? "verified" : "pending",
      payment_required: true,
      review_status: reviewApproved ? "approved" : "pending",
      claim_status: approved ? "benefit_approved" : paymentVerified2 ? "manual_review" : "payment_pending",
      membership_benefit: null,
      points_policy: {
        reconciliation_state: approved ? "pending" : "manual_review",
        rate_thb_per_point: POINTS_RATE_THB,
        renewal_bonus_points: NEW_MEMBER_WELCOME_POINTS,
        renewal_bonus_state: approved ? "pending_application" : "payment_required"
      }
    };
  }
  return initialClaimPolicy(observed);
}
function couponStateFor(claimPolicy, observed, promoFields, now = /* @__PURE__ */ new Date(), wishSubmitted = false) {
  const clock = requiredClock(now);
  const currentStatus = safeCodeStatus(promoFields.status);
  const used = normalizedUseCount(promoFields.used_count) >= 1 || currentStatus === "used";
  const terminal = used ? "used" : ["revoked", "invalid", "expired"].includes(currentStatus) ? currentStatus : "";
  const isEligibleNow = couponIssuanceGatePassed(claimPolicy, observed, wishSubmitted);
  const rawActivatedAt = safeTimestamp(promoFields.activated_at);
  const rawCreatedAt = safeTimestamp(promoFields.created_at);
  const rawExpiresAt = safeTimestamp(promoFields.expires_at);
  const expired = rawExpiresAt && Date.parse(rawExpiresAt) <= clock.getTime();
  if (terminal === "used") return customerCoupon("used", rawActivatedAt, rawExpiresAt, "used", "\u0E43\u0E0A\u0E49\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E19\u0E35\u0E49\u0E41\u0E25\u0E49\u0E27");
  if (terminal === "expired" || expired) return customerCoupon("expired", rawActivatedAt, rawExpiresAt, "expired", "\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E19\u0E35\u0E49\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38\u0E41\u0E25\u0E49\u0E27");
  if (terminal) return customerCoupon(terminal, rawActivatedAt, rawExpiresAt, terminal, "\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19");
  if (!wishSubmitted) {
    return customerCoupon("draft", "", "", "wish_required", "\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23\u0E27\u0E31\u0E19\u0E40\u0E01\u0E34\u0E14\u0E16\u0E36\u0E07 MMD \u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08\u0E01\u0E48\u0E2D\u0E19 \u0E08\u0E36\u0E07\u0E08\u0E30\u0E40\u0E1B\u0E34\u0E14\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27\u0E44\u0E14\u0E49");
  }
  if (isEligibleNow) {
    const activation = rawActivatedAt || rawCreatedAt || clock.toISOString();
    const canonicalExpiry = addCalendarMonths(activation, COUPON_VALIDITY_MONTHS);
    return customerCoupon("active", activation, canonicalExpiry, "ready", "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E41\u0E25\u0E49\u0E27");
  }
  if (claimPolicy.membership_benefit?.state === "renewal_required") {
    return customerCoupon("draft", "", "", "renewal_required", "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E08\u0E30\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E2B\u0E25\u0E31\u0E07\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E23\u0E30\u0E1A\u0E1A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E40\u0E23\u0E35\u0E22\u0E1A\u0E23\u0E49\u0E2D\u0E22\u0E41\u0E25\u0E49\u0E27");
  }
  return customerCoupon("draft", "", "", "verification_required", "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E08\u0E30\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E2B\u0E25\u0E31\u0E07 MMD \u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E40\u0E23\u0E35\u0E22\u0E1A\u0E23\u0E49\u0E2D\u0E22\u0E41\u0E25\u0E49\u0E27");
}
function couponIssuanceGatePassed(claimPolicy, observed, wishSubmitted) {
  if (!wishSubmitted) return false;
  return ["active", "grace", "expired"].includes(observed.status);
}
function normalizeModelLevel(value) {
  const key = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (["public", "public model", "public models"].includes(key)) return "Public Models";
  if (["standard", "standard model", "standard models"].includes(key)) return "Standard Models";
  if (["premium", "premium model", "premium models"].includes(key)) return "Premium";
  if (["em", "ems", "exclusive model", "exclusive models"].includes(key)) return "EMs";
  if (["gw", "gws", "gorgeous world", "gorgeous worlds"].includes(key)) return "GWs";
  return "";
}
function normalizeJobFormat(value) {
  const key = String(value || "").trim().toUpperCase();
  return key === "PN" || key === "VIP" ? key : "";
}
function approvedDiscountFor(modelLevel, jobFormat, publicModelPercent = null) {
  if (modelLevel === "Public Models") {
    const candidate = Number(publicModelPercent);
    return Number.isFinite(candidate) && candidate >= 3 && candidate <= 5 ? candidate : 0;
  }
  if (modelLevel === "Standard Models") return jobFormat === "PN" ? 5 : jobFormat === "VIP" ? 7 : 0;
  if (["Premium", "EMs", "GWs"].includes(modelLevel)) return jobFormat === "PN" ? 5 : jobFormat === "VIP" ? 10 : 0;
  return 0;
}
function validatedApprovedDiscount(fields = {}) {
  const level = normalizeModelLevel(fields.model_level);
  const format = normalizeJobFormat(fields.job_format);
  const stored = Number(fields.approved_discount_percent);
  if (!level || !format || !Number.isFinite(stored) || stored <= 0 || stored > COUPON_MAX_DISCOUNT_PERCENT) return null;
  const expected = approvedDiscountFor(level, format, level === "Public Models" ? stored : null);
  return expected === stored ? stored : null;
}
function personalizedBenefits(claimPolicy, coupon, approvedDiscountPercent = null) {
  const benefits = [];
  const membership = safeMembershipBenefit(claimPolicy?.membership_benefit);
  if (membership) benefits.push({ type: "membership_extension", value: membership.days, unit: "days", state: membership.state });
  const points = safePointsPolicy(claimPolicy?.points_policy);
  if (points?.renewal_bonus_points > 0) {
    benefits.push({ type: "points_bonus", value: points.renewal_bonus_points, unit: "points", state: points.renewal_bonus_state });
  }
  if (Number.isFinite(approvedDiscountPercent) && approvedDiscountPercent > 0) {
    benefits.push({ type: "personal_coupon", value: approvedDiscountPercent, unit: "percent", state: coupon.customer_state });
  }
  return benefits;
}
function couponWallet(promoFields, coupon) {
  const code4 = /^[A-HJ-NP-Z2-9]{6}$/.test(String(promoFields?.code || "")) ? String(promoFields.code) : "";
  const approved = coupon.customer_state === "ready" ? validatedApprovedDiscount(promoFields) : null;
  return {
    status: coupon.customer_state,
    code: code4,
    approved_discount_percent: approved,
    discount_percent: approved || 0,
    activated_at: code4 ? safeTimestamp(promoFields?.activated_at) || null : null,
    expires_at: code4 ? safeTimestamp(promoFields?.expires_at) || null : null,
    single_use: true
  };
}
function customerCoupon(status2, activatedAt, expiresAt, customerState, message) {
  return {
    status: status2,
    activated_at: activatedAt || null,
    expires_at: expiresAt || null,
    customer_state: customerState,
    customer_message: message,
    policy_state: customerState
  };
}
function couponPolicySnapshot() {
  return {
    benefit_type: "discount_percent",
    max_discount_percent: COUPON_MAX_DISCOUNT_PERCENT,
    rate_authority: "approved_discount_percent",
    rate_basis: "model_level_x_job_format_x_customer_eligibility",
    public_model_discount_band: [3, 5],
    validity_months: COUPON_VALIDITY_MONTHS,
    single_use: true,
    eligible_service_only: true,
    requires_completed_birthday_wish: true,
    not_applicable_to: ["membership_fee", "renewal_fee", "tips", "payment_verification", "black_card_approval"]
  };
}
function pointsPolicySnapshot(claimPolicy) {
  const policy = safePointsPolicy(claimPolicy?.points_policy);
  return policy || {
    reconciliation_state: "pending",
    rate_thb_per_point: POINTS_RATE_THB,
    renewal_bonus_points: 0,
    renewal_bonus_state: "not_offered"
  };
}
function promoWishSubmitted(value) {
  return promoPayload(value)?.wish_submitted === true;
}
function needsPatch(current, desired) {
  return Object.entries(desired).some(([key, value]) => JSON.stringify(current?.[key] ?? null) !== JSON.stringify(value ?? null));
}
function normalizedUseCount(value) {
  const count = Number(value);
  return Number.isInteger(count) && count >= 0 ? count : 0;
}
function safeTimestamp(value) {
  const raw = String(value || "").trim();
  const time = Date.parse(raw);
  return raw && Number.isFinite(time) ? new Date(time).toISOString() : "";
}
function safeMembershipBenefit(value) {
  if (value?.kind !== "membership_extension" || !Number.isInteger(value.days) || value.days <= 0) return null;
  return { type: "membership_extension", days: value.days, state: String(value.state || "pending_application") };
}
function safePointsPolicy(value) {
  const rate = Number(value?.rate_thb_per_point);
  const points = Number(value?.renewal_bonus_points);
  const reconciliationState = String(value?.reconciliation_state || "");
  const bonusState = String(value?.renewal_bonus_state || "");
  if (!Number.isInteger(rate) || rate <= 0 || !Number.isInteger(points) || points < 0) return null;
  if (!["pending", "manual_review", "verified", "reconciliation_required"].includes(reconciliationState)) return null;
  if (!["not_offered", "renewal_required", "payment_required", "pending_application", "applied"].includes(bonusState)) return null;
  return {
    reconciliation_state: reconciliationState,
    rate_thb_per_point: rate,
    renewal_bonus_points: points,
    renewal_bonus_state: bonusState
  };
}
function safeCampaignPhase(value) {
  return ["birthday", "continuation", "legacy"].includes(String(value)) ? String(value) : "";
}
function safeClaimStatus(value) {
  return ["identity_verified", "matched", "manual_review", "payment_pending", "benefit_approved", "applying", "benefit_applied", "blocked", "rejected"].includes(String(value)) ? String(value) : "identity_verified";
}
function safeReviewStatus(value) {
  return ["pending", "in_review", "approved", "blocked", "not_required"].includes(String(value)) ? String(value) : "pending";
}
function safePaymentStatus(value) {
  return ["pending", "verified", "not_required", "rejected"].includes(String(value)) ? String(value) : "pending";
}
function safeClassificationGroup(value) {
  return ["current_member", "recently_expired", "inactive_expired", "former_member", "new_member", "manual_review"].includes(String(value)) ? String(value) : "manual_review";
}
function safeCodeStatus(value) {
  return ["draft", "active", "expired", "used", "revoked", "invalid"].includes(String(value)) ? String(value) : "draft";
}
function normalizeEnteredCode(value) {
  const code4 = String(value || "").trim().toUpperCase();
  return code4.length === 6 && [...code4].every((char) => CODE_ALPHABET.includes(char)) ? code4 : "";
}
function requiredSessionId(value) {
  const id = String(value || "").trim();
  if (!id || id.length > 200 || /[\u0000-\u001f\u007f]/.test(id)) throw new CareBackStoreError("CARE_BACK_SESSION_INVALID");
  return id;
}
function redemptionResult(fields, code4, percent, replayed) {
  return {
    code: code4,
    approved_discount_percent: percent,
    model_level: normalizeModelLevel(fields.model_level),
    job_format: normalizeJobFormat(fields.job_format),
    activated_at: safeTimestamp(fields.activated_at) || null,
    expires_at: safeTimestamp(fields.expires_at) || null,
    single_use: true,
    replayed: Boolean(replayed)
  };
}

// member-pages-worker/src/care-back-birthday-wish-store.js
var AIRTABLE_API4 = "https://api.airtable.com/v0";
var DEFAULT_AIRTABLE_REQUEST_TIMEOUT_MS2 = 4e3;
var MIN_AIRTABLE_REQUEST_TIMEOUT_MS2 = 500;
var MAX_AIRTABLE_REQUEST_TIMEOUT_MS2 = 1e4;
var BIRTHDAY_WISHES_TABLE_ID = "tblvMJjYXy29mgDLb";
var CAMPAIGN_ID2 = "care_back";
var SOURCE2 = "line_liff";
var SOURCE_PATH = "/member/liff";
var DISPLAY_VERSION = "care_back_v1";
var WISH_STATUSES = /* @__PURE__ */ new Set(["submitted", "completed", "revoked", "manual_review"]);
var LANGUAGES = /* @__PURE__ */ new Set(["th", "en"]);
var BirthdayWishStorageError = class extends Error {
  constructor(code4 = "BIRTHDAY_WISH_STORAGE_UNAVAILABLE") {
    super(code4);
    this.code = code4;
  }
};
function getBirthdayWishStore(env = {}) {
  if (isTestStore2(env.BIRTHDAY_WISH_STORE)) return env.BIRTHDAY_WISH_STORE;
  if (!String(env.AIRTABLE_API_KEY || "").trim() || !String(env.AIRTABLE_BASE_ID || "").trim()) return null;
  return new AirtableBirthdayWishStore(env);
}
var AirtableBirthdayWishStore = class {
  constructor(env) {
    this.env = env;
  }
  async getBirthdayWishByClaim({ claimId }) {
    const canonicalClaimId = requiredClaimId(claimId);
    const records = await this.list(
      `AND({campaign_id}=${formulaString6(CAMPAIGN_ID2)},ARRAYJOIN({Campaign Claim})=${formulaString6(canonicalClaimId)})`,
      2
    );
    return oneWish(records);
  }
  async getBirthdayWishByIdempotencyKey({ idempotencyKey }) {
    const key = requiredIdempotencyKey(idempotencyKey);
    const records = await this.list(
      `AND({campaign_id}=${formulaString6(CAMPAIGN_ID2)},{idempotency_key}=${formulaString6(key)})`,
      2
    );
    return oneWish(records);
  }
  async createBirthdayWish(input) {
    const claimId = requiredClaimId(input.claimId);
    const claimRecordId = requiredRecordId(input.claimRecordId);
    const idempotencyKey = requiredIdempotencyKey(input.idempotencyKey);
    const verifiedCustomerRefHash = requiredHash2(input.verifiedCustomerRefHash);
    const wishText = optionalText(input.wishText, 600);
    const wishOption = optionalText(input.wishOption, 120);
    if (!wishText && !wishOption) throw new BirthdayWishStorageError("BIRTHDAY_WISH_CONTENT_REQUIRED");
    const language = LANGUAGES.has(input.language) ? input.language : "th";
    const now = validTimestamp(input.now) || (/* @__PURE__ */ new Date()).toISOString();
    const wishId = `wish_${crypto.randomUUID().replace(/-/g, "")}`;
    const fields = {
      wish_id: wishId,
      "Campaign Claim": [claimRecordId],
      campaign_id: CAMPAIGN_ID2,
      verified_customer_ref_hash: verifiedCustomerRefHash,
      wish_text: wishText || void 0,
      wish_option: wishOption || void 0,
      wish_status: "submitted",
      idempotency_key: idempotencyKey,
      submitted_at: now,
      source: SOURCE2,
      source_path: SOURCE_PATH,
      language,
      display_version: DISPLAY_VERSION,
      payload_json: JSON.stringify({ schema_version: 1, campaign_id: CAMPAIGN_ID2, claim_id: claimId, source: SOURCE2 }),
      created_at: now,
      updated_at: now
    };
    const record = await this.write("POST", { body: { fields: compactFields3(fields), typecast: false } });
    return sanitizeWishRecord(record);
  }
  async completeBirthdayWish({ recordId, publicDisplayText, completedAt }) {
    const id = requiredRecordId(recordId);
    const message = requiredText(publicDisplayText, 1e3);
    const now = validTimestamp(completedAt) || (/* @__PURE__ */ new Date()).toISOString();
    const record = await this.write("PATCH", {
      recordId: id,
      body: {
        fields: {
          wish_status: "completed",
          completed_at: now,
          public_display_text: message,
          updated_at: now
        },
        typecast: false
      }
    });
    return sanitizeWishRecord(record);
  }
  async createOrLoadBirthdayWish(input) {
    const canonical = await this.getBirthdayWishByClaim({ claimId: input.claimId });
    if (canonical) {
      assertBirthdayWishOwnership(canonical, input);
      return this.ensureCompleted(canonical, input);
    }
    const replay = await this.getBirthdayWishByIdempotencyKey({ idempotencyKey: input.idempotencyKey });
    if (replay) {
      assertBirthdayWishOwnership(replay, input, "BIRTHDAY_WISH_IDEMPOTENCY_CONFLICT");
      return this.ensureCompleted(replay, input);
    }
    const created = await this.createBirthdayWish(input);
    return this.ensureCompleted(created, input);
  }
  async ensureCompleted(wish, input) {
    if (wish.wish_status === "completed" || wish.wish_status === "revoked" || wish.wish_status === "manual_review") return wish;
    if (wish.wish_status !== "submitted") throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
    const completed = await this.completeBirthdayWish({
      recordId: wish.record_id,
      publicDisplayText: requiredText(input.publicDisplayText, 1e3),
      completedAt: input.now
    });
    if (completed.record_id !== wish.record_id) {
      throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
    }
    assertBirthdayWishOwnership(completed, input);
    return completed;
  }
  async list(filterByFormula, maxRecords) {
    const payload = await this.write("GET", { query: { filterByFormula, maxRecords } });
    return Array.isArray(payload?.records) ? payload.records : [];
  }
  async write(method, { recordId = "", body, query } = {}) {
    const table2 = String(this.env.AIRTABLE_TABLE_CARE_BACK_BIRTHDAY_WISHES || BIRTHDAY_WISHES_TABLE_ID).trim();
    if (!table2) throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_NOT_CONFIGURED");
    const url = new URL(`${AIRTABLE_API4}/${encodeURIComponent(String(this.env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}${recordId ? `/${encodeURIComponent(recordId)}` : ""}`);
    if (query?.filterByFormula) url.searchParams.set("filterByFormula", query.filterByFormula);
    if (query?.maxRecords) url.searchParams.set("maxRecords", String(query.maxRecords));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), requestTimeoutMs(this.env));
    try {
      const response = await fetch(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${this.env.AIRTABLE_API_KEY}`,
          ...body ? { "content-type": "application/json" } : {}
        },
        body: body ? JSON.stringify(body) : void 0,
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== "object") {
        const code4 = response.status === 401 || response.status === 403 ? "BIRTHDAY_WISH_STORAGE_FORBIDDEN" : "BIRTHDAY_WISH_STORAGE_UNAVAILABLE";
        throw new BirthdayWishStorageError(code4);
      }
      return payload;
    } catch (error) {
      if (error instanceof BirthdayWishStorageError) throw error;
      throw new BirthdayWishStorageError();
    } finally {
      clearTimeout(timeout);
    }
  }
};
function isTestStore2(value) {
  return Boolean(value && typeof value.getBirthdayWishByClaim === "function" && typeof value.getBirthdayWishByIdempotencyKey === "function" && typeof value.createBirthdayWish === "function" && typeof value.completeBirthdayWish === "function" && typeof value.createOrLoadBirthdayWish === "function");
}
function oneWish(records) {
  if (records.length > 1) throw new BirthdayWishStorageError("BIRTHDAY_WISH_CONFLICT");
  if (!records.length) return null;
  return sanitizeWishRecord(records[0]);
}
function sanitizeWishRecord(record) {
  const recordId = requiredRecordId(record?.id);
  const fields = record?.fields;
  if (!fields || typeof fields !== "object") throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
  const wishId = String(fields.wish_id || "").trim();
  const claimLinks = Array.isArray(fields["Campaign Claim"]) ? fields["Campaign Claim"] : [];
  const claimRecordId = claimLinks.length === 1 ? requiredRecordId(claimLinks[0]) : "";
  const campaignId = String(fields.campaign_id || "").trim();
  const status2 = String(fields.wish_status || "").trim();
  const language = String(fields.language || "").trim();
  const idempotencyKey = String(fields.idempotency_key || "").trim();
  const verifiedCustomerRefHash = String(fields.verified_customer_ref_hash || "").trim().toLowerCase();
  const submittedAt = validTimestamp(fields.submitted_at);
  const completedAt = validTimestamp(fields.completed_at);
  const publicDisplayText = optionalText(fields.public_display_text, 1e3);
  const displayVersion = String(fields.display_version || "").trim();
  if (!/^wish_[a-f0-9]{32}$/i.test(wishId) || !claimRecordId || campaignId !== CAMPAIGN_ID2 || !WISH_STATUSES.has(status2) || !LANGUAGES.has(language) || !/^[A-Za-z0-9][A-Za-z0-9._~-]{15,127}$/.test(idempotencyKey) || !/^[a-f0-9]{64}$/.test(verifiedCustomerRefHash) || !submittedAt || String(fields.source || "").trim() !== SOURCE2 || String(fields.source_path || "").trim() !== SOURCE_PATH || displayVersion !== DISPLAY_VERSION || status2 === "completed" && (!completedAt || !publicDisplayText)) {
    throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
  }
  return {
    record_id: recordId,
    claim_record_id: claimRecordId,
    wish_id: wishId,
    campaign_id: CAMPAIGN_ID2,
    wish_text: optionalText(fields.wish_text, 600),
    wish_option: optionalText(fields.wish_option, 120),
    wish_status: status2,
    submitted_at: submittedAt,
    completed_at: completedAt,
    public_display_text: publicDisplayText,
    language,
    display_version: displayVersion,
    idempotency_key: idempotencyKey,
    verified_customer_ref_hash: verifiedCustomerRefHash
  };
}
function assertBirthdayWishOwnership(wish, input, claimConflictCode = "BIRTHDAY_WISH_CLAIM_CONFLICT") {
  if (wish.claim_record_id !== requiredRecordId(input.claimRecordId)) {
    throw new BirthdayWishStorageError(claimConflictCode);
  }
  if (wish.verified_customer_ref_hash !== requiredHash2(input.verifiedCustomerRefHash)) {
    throw new BirthdayWishStorageError("BIRTHDAY_WISH_IDENTITY_CONFLICT");
  }
}
function requiredClaimId(value) {
  const claimId = String(value || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{3,79}$/.test(claimId)) throw new BirthdayWishStorageError("BIRTHDAY_WISH_CLAIM_INVALID");
  return claimId;
}
function requiredRecordId(value) {
  const recordId = String(value || "").trim();
  if (!/^rec[A-Za-z0-9]{14}$/.test(recordId)) throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
  return recordId;
}
function requiredIdempotencyKey(value) {
  const key = String(value || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{15,127}$/.test(key)) throw new BirthdayWishStorageError("BIRTHDAY_WISH_IDEMPOTENCY_INVALID");
  return key;
}
function requiredHash2(value) {
  const hash = String(value || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new BirthdayWishStorageError("BIRTHDAY_WISH_IDENTITY_INVALID");
  return hash;
}
function optionalText(value, maxLength) {
  if (value === void 0 || value === null || value === "") return "";
  const text4 = String(value).replace(/\r\n?/g, "\n").trim();
  if ([...text4].length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text4)) {
    throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
  }
  return text4;
}
function requiredText(value, maxLength) {
  const text4 = optionalText(value, maxLength);
  if (!text4) throw new BirthdayWishStorageError("BIRTHDAY_WISH_CONTENT_REQUIRED");
  return text4;
}
function validTimestamp(value) {
  const input = String(value || "").trim();
  if (!input) return "";
  const timestamp2 = new Date(input);
  if (Number.isNaN(timestamp2.getTime()) || timestamp2.toISOString() !== input) {
    throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
  }
  return input;
}
function compactFields3(fields) {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== void 0 && value !== ""));
}
function requestTimeoutMs(env) {
  const configured3 = Number(env.AIRTABLE_REQUEST_TIMEOUT_MS);
  if (!Number.isInteger(configured3)) return DEFAULT_AIRTABLE_REQUEST_TIMEOUT_MS2;
  return Math.min(MAX_AIRTABLE_REQUEST_TIMEOUT_MS2, Math.max(MIN_AIRTABLE_REQUEST_TIMEOUT_MS2, configured3));
}
function formulaString6(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
var BIRTHDAY_WISH_SCHEMA = Object.freeze({
  table_id: BIRTHDAY_WISHES_TABLE_ID,
  campaign_id: CAMPAIGN_ID2,
  source: SOURCE2,
  source_path: SOURCE_PATH,
  display_version: DISPLAY_VERSION
});

// member-pages-worker/src/bounded-json.js
var PUBLIC_JSON_BODY_MAX_BYTES = 16 * 1024;
var INTERNAL_JSON_BODY_MAX_BYTES = 8 * 1024;
async function readBoundedJsonObject(request, maxBytes) {
  if (!Number.isInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError("maxBytes must be a positive integer");
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "")) {
    return invalidJson();
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredBytes = Number(contentLength);
    if (!Number.isInteger(declaredBytes) || declaredBytes < 0) return invalidJson();
    if (declaredBytes > maxBytes) return oversizedJson();
  }
  const reader = request.body?.getReader();
  if (!reader) return invalidJson();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytesRead = 0;
  let text4 = "";
  try {
    while (true) {
      const { done, value: value2 } = await reader.read();
      if (done) break;
      bytesRead += value2.byteLength;
      if (bytesRead > maxBytes) {
        await reader.cancel("request body exceeds limit").catch(() => void 0);
        return oversizedJson();
      }
      text4 += decoder.decode(value2, { stream: true });
    }
    text4 += decoder.decode();
    const value = JSON.parse(text4);
    if (!value || typeof value !== "object" || Array.isArray(value)) return invalidJson();
    return { ok: true, value };
  } catch {
    return invalidJson();
  } finally {
    reader.releaseLock();
  }
}
function invalidJson() {
  return { ok: false, status: 400, code: "INVALID_INPUT", message: "A valid JSON object is required." };
}
function oversizedJson() {
  return { ok: false, status: 413, code: "REQUEST_BODY_TOO_LARGE", message: "The JSON request body is too large." };
}

// member-pages-worker/src/care-back-birthday-wish-coordinator.js
var INTERNAL_PATH = "/__internal/care-back/birthday-wish";
var INTERNAL_STATE_PATH = "/__internal/care-back/birthday-wish/state";
function coordinatorStub(binding, claimKey) {
  if (!binding?.idFromName || !binding?.get) return null;
  return binding.get(binding.idFromName(String(claimKey)));
}
async function createOrLoadBirthdayWishThroughCoordinator(env, claimKey, input) {
  const binding = env.CARE_BACK_WISH_COORDINATOR;
  if (binding && typeof binding.createOrLoad === "function") return binding.createOrLoad(input);
  const stub = coordinatorStub(binding, claimKey);
  if (!stub) throw new BirthdayWishStorageError("BIRTHDAY_WISH_COORDINATOR_NOT_CONFIGURED");
  const response = await stub.fetch(new Request(`https://care-back-coordinator.internal${INTERNAL_PATH}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  }));
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true || !payload.wish) {
    throw new BirthdayWishStorageError(String(payload?.error?.code || "BIRTHDAY_WISH_COORDINATOR_UNAVAILABLE"));
  }
  return payload.wish;
}
async function getBirthdayWishCoordinatorState(env, claimKey) {
  const binding = env.CARE_BACK_WISH_COORDINATOR;
  if (binding && typeof binding.getState === "function") return binding.getState(claimKey);
  const stub = coordinatorStub(binding, claimKey);
  if (!stub) return { state: "ready" };
  const response = await stub.fetch(`https://care-back-coordinator.internal${INTERNAL_STATE_PATH}`);
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    throw new BirthdayWishStorageError(String(payload?.error?.code || "BIRTHDAY_WISH_COORDINATOR_UNAVAILABLE"));
  }
  return { state: String(payload.state || "ready") };
}

// member-pages-worker/src/customer-360-serializer.js
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var SAFE_TIERS = /* @__PURE__ */ new Set(["Member", "MMD Member", "Elite", "Red Card", "Standard", "Premium", "VIP", "Black Card"]);
var SAFE_MEMBERSHIP_STATES = /* @__PURE__ */ new Set(["active", "grace", "expired", "checking", "under_review", "pending_review", "blocked", "suspended", "revoked"]);
var SAFE_SOURCE_STATES = /* @__PURE__ */ new Set(["verified", "checking", "not_available"]);
var SAFE_PAYMENT_STATES = /* @__PURE__ */ new Set(["verified", "pending_review", "unavailable"]);
var SAFE_JOB_STATES = /* @__PURE__ */ new Set(["upcoming", "active", "completed", "cancelled"]);
var SAFE_HISTORY_TYPES = /* @__PURE__ */ new Set(["service", "membership", "points", "payment", "campaign", "privilege"]);
var FORBIDDEN_TEXT_RE = /\b(?:pn|mk|burn|svip|airtable|telegram|line[_\s-]?user|payment[_\s-]?ref|provider|bank|slip|commission|referral|risk|internal|admin|eligib(?:ility|le)?|proposal|private[_\s-]?model|model[_\s-]?ability|orientation|payload|entitlement|r2|drive)\b|\bU[a-f0-9]{20,}\b/i;
function serializeCustomer360Profile(input = {}) {
  const source = isPlainObject(input) ? input : {};
  const v2 = isPlainObject(source.customer_360) ? serializeV2(source.customer_360) : null;
  if (v2) return compactCompatibilityProfile(source, v2);
  return serializeLegacyCompatibilityProfile(source);
}
function serializeV2(source) {
  const rawMember = isPlainObject(source.member) ? source.member : {};
  const blackCardVisible = rawMember.black_card_customer_visible === true;
  const member = {
    display_name: safeText(rawMember.display_name, 120) || "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 MMD",
    member_id: safeIdentifier(rawMember.member_id),
    tier: safeTier(rawMember.tier, blackCardVisible),
    membership_status: safeChoice(rawMember.membership_status, SAFE_MEMBERSHIP_STATES, "checking"),
    membership_start: safeDate(rawMember.membership_start),
    membership_expires_at: safeDate(rawMember.membership_expires_at)
  };
  if (!member.membership_start) delete member.membership_start;
  if (!member.membership_expires_at) delete member.membership_expires_at;
  return {
    version: "customer_360_v2",
    member,
    membership_worlds: serializeMemberWorlds(source.membership_worlds),
    points: serializePoints(source.points),
    packages: serializePackages(source.packages, blackCardVisible),
    jobs: serializeJobs(source.jobs),
    payments: serializePayments(source.payments),
    history: serializeHistory(source.history),
    requests: serializeRequests(source.requests),
    // Care Back has an independent verified state machine. This V2 profile
    // never turns generic resolver data into a customer privilege.
    care: { status: "checking", privileges: [] },
    mms: serializeMms(source.mms)
  };
}
function compactCompatibilityProfile(source, customer360) {
  const profile = {
    display_name: customer360.member.display_name,
    tier: customer360.member.tier,
    membership_status: customer360.member.membership_status,
    payment_status: customer360.payments.status,
    points: customer360.points.active_points,
    points_records_count: customer360.points.records_count,
    payment_history: customer360.payments.historical_verified,
    history_window: {
      from: customer360.history.from,
      to: customer360.history.to,
      timezone: "Asia/Bangkok"
    },
    history: customer360.history.events,
    membership_worlds: customer360.membership_worlds,
    customer_360: customer360
  };
  const memberId = safeIdentifier(source.member_id) || customer360.member.member_id;
  if (memberId) profile.member_id = memberId;
  if (customer360.member.membership_start) profile.membership_start = customer360.member.membership_start;
  if (customer360.member.membership_expires_at) profile.membership_expires_at = customer360.member.membership_expires_at;
  return profile;
}
function serializeLegacyCompatibilityProfile(source) {
  const history = boundedArray(source.history, 50).map(legacyHistory).filter(Boolean);
  const paymentHistory = boundedArray(source.payment_history, 20).map((item) => safePaymentRecord(item, false)).filter(Boolean);
  const pointsRecordsCount = safeNonNegativeInteger(source.points_records_count);
  const profile = {
    ...source.membership_worlds?.schema === "member_worlds_v1" ? { membership_worlds: serializeMemberWorlds(source.membership_worlds) } : {},
    display_name: safeText(source.display_name, 120) || "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 MMD",
    tier: blockedLegacyTier(source.tier) ? "" : safeTier(source.tier, false),
    membership_status: safeChoice(source.membership_status, SAFE_MEMBERSHIP_STATES, "under_review"),
    payment_status: safeChoice(source.payment_status, SAFE_PAYMENT_STATES, "unavailable"),
    points: pointsRecordsCount === null ? null : safeNonNegativeInteger(source.points),
    points_records_count: pointsRecordsCount,
    payment_history: paymentHistory,
    history_window: {
      from: safeDate(source.history_window?.from),
      to: safeDate(source.history_window?.to),
      timezone: "Asia/Bangkok"
    },
    history
  };
  const memberId = safeIdentifier(source.member_id);
  if (memberId) profile.member_id = memberId;
  const expiry = safeDate(source.membership_expires_at);
  if (["active", "grace"].includes(profile.membership_status) && expiry) profile.membership_expires_at = expiry;
  const start = safeDate(source.membership_start);
  if (["active", "grace"].includes(profile.membership_status) && start) profile.membership_start = start;
  return profile;
}
function serializePoints(value) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "checking");
  const verified = status2 === "verified";
  return {
    status: status2,
    active_points: verified ? safeNonNegativeInteger(source.active_points) : null,
    records_count: verified ? safeNonNegativeInteger(source.records_count) : null,
    rate_policy: { currency: "THB", thb_per_point: 100, rounding: "floor" },
    history: verified ? boundedArray(source.history, 50).map(pointHistory).filter(Boolean) : [],
    expiring_points: verified ? safeNonNegativeInteger(source.expiring_points) : null,
    nearest_expiry: verified ? safeDate(source.nearest_expiry) : null
  };
}
function serializePackages(value, blackCardVisible) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "checking");
  return {
    status: status2,
    current_package: status2 === "verified" ? safePackage(source.current_package, blackCardVisible) : null,
    package_history: status2 === "verified" ? boundedArray(source.package_history, 50).map((item) => safePackage(item, blackCardVisible)).filter(Boolean) : [],
    actions: status2 === "verified" ? boundedArray(source.actions, 4).map(safePackageAction).filter(Boolean) : []
  };
}
function safePackage(value, blackCardVisible) {
  if (!isPlainObject(value)) return null;
  const code4 = safePackageCode(value.code);
  const status2 = safeChoice(value.status, /* @__PURE__ */ new Set(["active", "grace", "expired", "cancelled", "refunded"]), "");
  if (!code4 || !status2) return null;
  const tier = safeTier(value.tier, blackCardVisible);
  const blackCardPackage = /blackcard|black_card/.test(code4) || String(value.tier || "") === "Black Card";
  return compact2({
    code: blackCardPackage && !blackCardVisible ? "membership" : code4,
    customer_safe_name: blackCardPackage && !blackCardVisible ? "MMD Membership" : safeText(value.customer_safe_name, 100) || "MMD Membership",
    tier,
    status: status2,
    start_date: safeDate(value.start_date),
    end_date: safeDate(value.end_date),
    duration_days: boundedInteger(value.duration_days, 1, 3660)
  });
}
function safePackageAction(value) {
  if (!isPlainObject(value)) return null;
  const id = safeChoice(value.id, /* @__PURE__ */ new Set(["renew", "upgrade", "compare_package"]), "");
  return id && value.state === "available" ? { id, state: "available" } : null;
}
function serializeJobs(value) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "checking");
  const result = { status: status2 };
  for (const key of ["upcoming_jobs", "active_jobs", "completed_jobs", "cancelled_jobs"]) {
    result[key] = status2 === "verified" ? boundedArray(source[key], 50).map(safeJob).filter(Boolean) : [];
  }
  return result;
}
function safeJob(value) {
  if (!isPlainObject(value)) return null;
  const status2 = safeChoice(value.status, SAFE_JOB_STATES, "");
  const date = safeDate(value.date);
  if (!status2 || !date) return null;
  return compact2({
    job_number: safeIdentifier(value.job_number),
    date,
    start_time: safeTime(value.start_time),
    end_time: safeTime(value.end_time),
    duration: boundedInteger(value.duration, 1, 1440),
    model_display_name: safeText(value.model_display_name, 80),
    service_title: safeText(value.service_title, 80) || "MMD Service",
    status: status2,
    location_customer_safe: safeText(value.location_customer_safe, 120),
    customer_safe_note: safeText(value.customer_safe_note, 240),
    payment_status: safeChoice(value.payment_status, SAFE_PAYMENT_STATES, "unavailable"),
    amount_due_thb: safeMoney(value.amount_due_thb)
  });
}
function serializePayments(value) {
  const source = isPlainObject(value) ? value : {};
  return {
    status: safeChoice(source.status, SAFE_PAYMENT_STATES, "unavailable"),
    historical_verified: boundedArray(source.historical_verified, 20).map((item) => safePaymentRecord(item, true)).filter(Boolean)
  };
}
function safePaymentRecord(value, requireVerified) {
  if (!isPlainObject(value)) return null;
  const date = safeDate(value.date);
  const status2 = safeChoice(value.status, SAFE_PAYMENT_STATES, "");
  if (!date || !status2 || requireVerified && status2 !== "verified") return null;
  return compact2({ date, title: safeText(value.title, 80) || "MMD payment", amount: safeMoney(value.amount), status: status2 });
}
function serializeHistory(value) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "checking");
  return {
    status: status2,
    from: safeDate(source.from),
    to: safeDate(source.to),
    range_days: source.range_days === 365 ? 365 : 365,
    events: boundedArray(source.events, 50).map(legacyHistory).filter(Boolean)
  };
}
function legacyHistory(value) {
  if (!isPlainObject(value)) return null;
  const type = safeChoice(value.type, SAFE_HISTORY_TYPES, "");
  const date = safeDate(value.date);
  if (!type || !date) return null;
  const event = {
    type,
    date,
    title: safeText(value.title, 80) || "MMD activity",
    status: safeChoice(value.status, /* @__PURE__ */ new Set(["active", "grace", "expired", "upcoming", "completed", "cancelled", "posted", "verified", "pending_review"]), "checking")
  };
  const delta = safeSignedInteger(value.points_delta);
  if (type === "points" && delta !== null) event.points_delta = delta;
  return event;
}
function pointHistory(value) {
  const event = legacyHistory({ ...value, type: "points" });
  return event ? compact2({ date: event.date, title: event.title, points_delta: event.points_delta, status: event.status, expires_at: safeDate(value?.expires_at) }) : null;
}
function serializeRequests(value) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "checking");
  return {
    status: status2,
    items: status2 === "verified" ? boundedArray(source.items, 20).map(safeRequest).filter(Boolean) : []
  };
}
function safeRequest(value) {
  if (!isPlainObject(value)) return null;
  const status2 = safeChoice(value.status, /* @__PURE__ */ new Set(["requested", "submitted", "pending", "under_review", "confirmed", "cancelled"]), "");
  const date = safeDate(value.preferred_date);
  if (!status2 || !date) return null;
  return compact2({
    request_number: safeIdentifier(value.request_number),
    requested_model_display_name: safeText(value.requested_model_display_name, 80),
    preferred_date: date,
    preferred_time: safeTime(value.preferred_time),
    status: status2,
    safe_next_action: safeChoice(value.safe_next_action, /* @__PURE__ */ new Set(["wait_for_review", "wait_for_confirmation", "view_job", "none"]), "none")
  });
}
function serializeMms(value) {
  const source = isPlainObject(value) ? value : {};
  const status2 = safeChoice(source.status, SAFE_SOURCE_STATES, "not_available");
  return {
    status: status2,
    prebookings: status2 === "verified" ? boundedArray(source.prebookings, 20).map(safeMms).filter(Boolean) : []
  };
}
function safeMms(value) {
  if (!isPlainObject(value)) return null;
  const date = safeDate(value.date);
  if (!date) return null;
  return compact2({
    prebooking_number: safeIdentifier(value.prebooking_number),
    therapist_display_name: safeText(value.therapist_display_name, 80),
    service: safeText(value.service, 80) || "MMD Service",
    date,
    time: safeTime(value.time),
    zone: safeText(value.zone, 80),
    status: safeChoice(value.status, /* @__PURE__ */ new Set(["requested", "pending", "confirmed", "scheduled", "completed", "cancelled", "under_review"]), "under_review")
  });
}
function safeTier(value, blackCardVisible) {
  const tier = String(value || "").trim();
  if (tier === "Black Card") return blackCardVisible ? "Black Card" : "Member";
  return SAFE_TIERS.has(tier) && tier !== "Black Card" ? tier : "Member";
}
function blockedLegacyTier(value) {
  const tier = String(value || "").trim().toLowerCase().replace(/[\s_-]+/g, "_");
  return tier === "svip" || tier === "black_card" || tier === "blackcard";
}
function safeChoice(value, choices, fallback) {
  return choices.has(String(value || "")) ? String(value) : fallback;
}
function safeDate(value) {
  const text4 = String(value || "");
  const match = DATE_RE.exec(text4);
  if (!match) return "";
  const [year, month, day] = text4.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? text4 : "";
}
function safeTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || "")) ? String(value) : "";
}
function safeText(value, max) {
  const text4 = String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return text4 && !FORBIDDEN_TEXT_RE.test(text4) ? text4.slice(0, max) : "";
}
function safeIdentifier(value) {
  const text4 = String(value || "").trim();
  return /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/.test(text4) && !/^(?:rec|app|tbl|att)[A-Za-z0-9]+$/i.test(text4) && !/^U[a-f0-9]{20,}$/i.test(text4) && !FORBIDDEN_TEXT_RE.test(text4) ? text4 : "";
}
function safePackageCode(value) {
  const code4 = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code4) && !FORBIDDEN_TEXT_RE.test(code4) ? code4 : "";
}
function safeNonNegativeInteger(value) {
  if (value === void 0 || value === null || String(value).trim() === "") return null;
  const number2 = Number(value);
  return Number.isInteger(number2) && number2 >= 0 && number2 <= 1e6 ? number2 : null;
}
function safeSignedInteger(value) {
  if (value === void 0 || value === null || String(value).trim() === "") return null;
  const number2 = Number(value);
  return Number.isInteger(number2) && Math.abs(number2) <= 1e6 ? number2 : null;
}
function safeMoney(value) {
  if (value === void 0 || value === null || String(value).trim() === "") return null;
  const number2 = Number(value);
  return Number.isInteger(number2) && number2 >= 0 && number2 <= 1e8 ? number2 : null;
}
function boundedInteger(value, min, max) {
  if (value === void 0 || value === null || String(value).trim() === "") return null;
  const number2 = Number(value);
  return Number.isInteger(number2) && number2 >= min && number2 <= max ? number2 : null;
}
function boundedArray(value, max) {
  return Array.isArray(value) ? value.slice(0, max) : [];
}
function compact2(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== void 0 && item !== null && item !== ""));
}
function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// member-pages-worker/src/legacy-member-pages.js
var WORKER = "member-pages-worker";
var VERSION = "20260929-member-profile-digital-v1";
var CANONICAL_MEMBERSHIP_PATH = "/sigil/member/membership";
var LEGACY_MEMBERSHIP_PATH = "/member/membership";
var MEMBER_LIFF_ID = "2010862595-yT4DCEMc";
var PAGE_PATHS = /* @__PURE__ */ new Set([
  CANONICAL_MEMBERSHIP_PATH,
  `${CANONICAL_MEMBERSHIP_PATH}/`,
  "/sigil/membership",
  "/sigil/membership/",
  "/sigil/pay/membership",
  "/sigil/pay/membership/",
  "/sigil/pay/renewal",
  "/sigil/pay/renewal/",
  "/member/membership",
  "/member/membership/",
  "/pay/membership",
  "/pay/membership/",
  "/pay/pending-verification",
  "/pay/pending-verification/",
  "/member/profile",
  "/member/profile/",
  "/member/dashboard",
  "/member/dashboard/"
]);
var LIFF_IDENTIFY_PATHS = /* @__PURE__ */ new Set([
  "/member/api/liff/identify",
  "/member/api/liff/identify/"
]);
var PACKAGES = [
  { key: "7days", aliases: ["7day", "7_days", "guest", "guestpass", "trial"], title: "Trial \xB7 7 Days Guest Pass", eyebrow: "TRIAL ACCESS", price: 1499, duration: "7-day access \xB7 3-month booking window", tier: "guest-pass", copy: "\u0E40\u0E23\u0E34\u0E48\u0E21\u0E17\u0E14\u0E25\u0E2D\u0E07\u0E43\u0E0A\u0E49\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 7 \u0E27\u0E31\u0E19 \u0E41\u0E25\u0E30\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E19\u0E32\u0E22\u0E41\u0E1A\u0E1A\u0E44\u0E14\u0E49\u0E16\u0E36\u0E07\u0E23\u0E30\u0E14\u0E31\u0E1A Premium \u0E2B\u0E25\u0E31\u0E07\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A" },
  { key: "standard", aliases: ["lite", "std"], title: "Standard Membership", eyebrow: "STANDARD ACCESS", price: 1199, duration: "365 days", tier: "standard", copy: "\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E40\u0E23\u0E34\u0E48\u0E21\u0E15\u0E49\u0E19\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19 MMD \u0E2D\u0E22\u0E48\u0E32\u0E07\u0E15\u0E48\u0E2D\u0E40\u0E19\u0E37\u0E48\u0E2D\u0E07 \u0E2B\u0E25\u0E31\u0E07\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E1B\u0E47\u0E19\u0E17\u0E32\u0E07\u0E01\u0E32\u0E23" },
  { key: "premium", aliases: ["prem"], title: "Premium Membership", eyebrow: "PREMIUM ACCESS", price: 2999, duration: "365 days", tier: "premium", copy: "\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E17\u0E35\u0E48\u0E01\u0E27\u0E49\u0E32\u0E07\u0E02\u0E36\u0E49\u0E19\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E01\u0E32\u0E23\u0E04\u0E31\u0E14\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E25\u0E30\u0E01\u0E32\u0E23\u0E14\u0E39\u0E41\u0E25\u0E17\u0E35\u0E48\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E01\u0E27\u0E48\u0E32 \u0E2B\u0E25\u0E31\u0E07\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E1B\u0E47\u0E19\u0E17\u0E32\u0E07\u0E01\u0E32\u0E23" }
];
function isMemberPagePath(url) {
  return PAGE_PATHS.has(url.pathname.toLowerCase());
}
function isLegacyMembershipPath(url) {
  const p = url.pathname.toLowerCase();
  return p === LEGACY_MEMBERSHIP_PATH || p === `${LEGACY_MEMBERSHIP_PATH}/`;
}
function isLiffIdentifyPath(url) {
  return LIFF_IDENTIFY_PATHS.has(url.pathname.toLowerCase());
}
var legacy_member_pages_default = {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    if (isLiffIdentifyPath(url)) return handleLiffIdentify(request, env);
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: headers("text/plain") });
    if (method !== "GET" && method !== "HEAD") return new Response("Method Not Allowed", { status: 405, headers: headers("text/plain; charset=utf-8") });
    if (!isMemberPagePath(url)) return new Response("Not Found", { status: 404, headers: headers("text/plain; charset=utf-8") });
    if (isLegacyMembershipPath(url)) return redirectToCanonicalMembership(request);
    const p = cleanPath(url.pathname);
    if (p === "/sigil/membership") return renderSigilMembership(request);
    if (p === "/sigil/pay/membership") return renderSigilPayMembershipSafety(request);
    if (p === "/sigil/pay/renewal") return renderRenewalLegacySafety(request);
    if (p === "/pay/membership") return renderPay(request, env);
    if (p === "/pay/pending-verification") return renderPending(request);
    if (p === "/member/profile") return renderProfile(request);
    if (p === "/member/dashboard") return renderMemberDashboard(request);
    return renderMembership(request);
  }
};
async function handleLiffIdentify(request, env = {}) {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") return new Response(null, { status: 204, headers: apiHeaders() });
  if (method !== "POST") return liffJson({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "POST required" } }, 405);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return liffJson({ ok: false, error: { code: "INVALID_INPUT", message: "valid JSON object required" } }, 400);
  }
  const lineUserId = clean5(body.line_user_id || body.lineUserId || body.sub);
  if (!lineUserId) return liffJson({ ok: false, error: { code: "LINE_USER_ID_REQUIRED", message: "line_user_id is required" } }, 400);
  const entryRoute = normalizeEntryRoute(body.entry_route || body.entryRoute || body.intent);
  const safeQuery = pickSafeQuery(body, new URL(request.url).searchParams);
  const membership = await resolveMembershipState({ env, lineUserId, entryRoute, safeQuery });
  const status2 = identityStatusFor(entryRoute, safeQuery);
  const dashboardUnlock = dashboardUnlockFor(membership, entryRoute, safeQuery);
  const nextRoute = buildNextRoute(entryRoute, safeQuery, dashboardUnlock, membership);
  return liffJson({
    ok: true,
    data: {
      intent: entryRoute,
      identity_status: status2,
      membership_state: membership.membership_state,
      package_state: membership.package_state,
      rich_menu_target: richMenuTargetFor(membership),
      next_route: nextRoute,
      dashboard_unlock: dashboardUnlock,
      review_required: status2 !== "linked",
      auto_renewal_route_disabled: true,
      customer_safe_summary: {
        line_display_name: clean5(body.line_display_name || body.lineDisplayName),
        line_picture_url: clean5(body.line_picture_url || body.linePictureUrl),
        entry_route: entryRoute,
        identity_only: true
      },
      materialization: {
        membership_active: false,
        points_awarded: false,
        payments_verified: false,
        entitlements_materialized: false,
        reason: "liff_identity_linking_only"
      },
      safe_next: {
        public_membership: appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery),
        sigil_membership: appendSafeQuery("/sigil/membership", safeQuery),
        dashboard: dashboardUnlock.unlocked ? appendSafeQuery("/member/dashboard", safeQuery) : null,
        payment: appendSafeQuery("/pay/membership", safeQuery),
        sigil_payment: appendSafeQuery("/sigil/pay/membership", safeQuery),
        renewal: null,
        booking: canUsePrivateRoute(membership) ? appendSafeQuery("/sigil/booking", safeQuery) : null,
        pending_verification: appendSafeQuery("/pay/pending-verification", safeQuery)
      }
    }
  });
}
function normalizeEntryRoute(value) {
  const route = clean5(value).toLowerCase().replace(/[^a-z0-9_/-]+/g, "_");
  if (route === "member_status" || route.includes("status")) return "member_status";
  if (route === "renewal" || route === "renew" || route.includes("renewal")) return "membership_review";
  if (route === "booking_request" || route.includes("booking")) return "booking_request";
  if (route === "public_membership" || route.includes("public_membership")) return "public_membership";
  if (route === "sigil_membership" || route.includes("sigil")) return "sigil_membership";
  if (route.includes("dashboard")) return "dashboard";
  if (route.includes("pay") || route.includes("payment")) return "pay_membership";
  return "public_membership";
}
function buildNextRoute(entryRoute, safeQuery, dashboardUnlock = { unlocked: false }, membership = defaultMembershipState()) {
  if (entryRoute === "sigil_membership") return appendSafeQuery("/sigil/membership", safeQuery);
  if (entryRoute === "dashboard" && dashboardUnlock.unlocked) return appendSafeQuery("/member/dashboard", safeQuery);
  if (entryRoute === "dashboard") return appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
  if (entryRoute === "pay_membership") return appendSafeQuery("/pay/membership", safeQuery);
  if (entryRoute === "member_status") return routeForMemberStatus(membership, safeQuery);
  if (entryRoute === "membership_review") return appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
  if (entryRoute === "booking_request") return routeForBooking(membership, safeQuery);
  return appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
}
function routeForMemberStatus(membership, safeQuery) {
  if (canUsePrivateRoute(membership)) return appendSafeQuery("/member/profile", safeQuery, { status: "active" });
  return appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
}
function routeForBooking(membership, safeQuery) {
  if (canUsePrivateRoute(membership)) return appendSafeQuery("/sigil/booking", safeQuery);
  return appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
}
function redirectToCanonicalMembership(request) {
  const source = new URL(request.url);
  const target = new URL(source.toString());
  target.pathname = CANONICAL_MEMBERSHIP_PATH;
  const response = Response.redirect(target.toString(), 301);
  if (request.method.toUpperCase() !== "HEAD") return response;
  return new Response(null, { status: response.status, headers: response.headers });
}
function renderMembership(request) {
  const url = new URL(request.url);
  const selected = normalizePlan(url.searchParams.get("plan") || url.searchParams.get("package"));
  const packageCards = PACKAGES.map((pkg) => membershipPackageCard(pkg, selected, url.search)).join("");
  return page(request, "member-membership", `${nav(url.search)}
    <section class="hero membership-hero">
      <div class="panel hero-panel membership-intro">
        <p class="eyebrow">MMD PRIV\xC9 MEMBERSHIP</p>
        <h1>Choose your<br>Priv\xE9 Access</h1>
        <p class="lead">\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E17\u0E35\u0E48\u0E40\u0E2B\u0E21\u0E32\u0E30\u0E01\u0E31\u0E1A\u0E04\u0E38\u0E13 \u0E41\u0E25\u0E49\u0E27\u0E2A\u0E48\u0E07\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E43\u0E2B\u0E49 MMD \u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A \u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E08\u0E30\u0E40\u0E23\u0E34\u0E48\u0E21\u0E40\u0E21\u0E37\u0E48\u0E2D\u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E01\u0E32\u0E23\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E1B\u0E47\u0E19\u0E17\u0E32\u0E07\u0E01\u0E32\u0E23\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19</p>
        <div class="steps" aria-label="Membership verification steps">
          <span><b>01</b>Choose package</span>
          <span><b>02</b>Transfer &amp; proof</span>
          <span><b>03</b>Official verification</span>
        </div>
        <p class="fine proof-note">\u0E2A\u0E25\u0E34\u0E1B\u0E40\u0E1B\u0E47\u0E19\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E1B\u0E23\u0E30\u0E01\u0E2D\u0E1A\u0E01\u0E32\u0E23\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A \u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E40\u0E1B\u0E34\u0E14\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E42\u0E14\u0E22\u0E2D\u0E31\u0E15\u0E42\u0E19\u0E21\u0E31\u0E15\u0E34</p>
      </div>
      <aside class="panel side-card blackcard-note">
        <p class="eyebrow">BLACK CARD NOTE</p>
        <h2>\u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E17\u0E35\u0E48\u0E01\u0E14\u0E0B\u0E37\u0E49\u0E2D\u0E44\u0E14\u0E49\u0E17\u0E31\u0E19\u0E17\u0E35</h2>
        <p>Black Card \u0E40\u0E1B\u0E47\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30 private review \u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E17\u0E35\u0E48\u0E1C\u0E48\u0E32\u0E19\u0E01\u0E32\u0E23\u0E1E\u0E34\u0E08\u0E32\u0E23\u0E13\u0E32\u0E41\u0E25\u0E30\u0E2D\u0E19\u0E38\u0E21\u0E31\u0E15\u0E34\u0E42\u0E14\u0E22 Founder \u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19</p>
        <div class="actions stacked-actions">
          <a class="btn ghost" href="${attr(appendQuery("/blackcard/black-card", url.search))}">\u0E2D\u0E48\u0E32\u0E19\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14 Black Card</a>
          <a class="text-link" href="${attr(appendQuery("/member/dashboard", url.search))}">\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48 Member Dashboard <span aria-hidden="true">\u2197</span></a>
        </div>
      </aside>
    </section>
    <section class="packages-section" aria-labelledby="membership-packages-title">
      <div class="section-heading">
        <div><p class="eyebrow">MEMBERSHIP OPTIONS</p><h2 id="membership-packages-title">\u0E40\u0E23\u0E34\u0E48\u0E21\u0E08\u0E32\u0E01\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E17\u0E35\u0E48\u0E1E\u0E2D\u0E14\u0E35\u0E01\u0E31\u0E1A\u0E04\u0E38\u0E13</h2></div>
        <p>Trial, Standard \u0E41\u0E25\u0E30 Premium \u0E40\u0E1B\u0E47\u0E19\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E17\u0E35\u0E48\u0E2A\u0E21\u0E31\u0E04\u0E23\u0E44\u0E14\u0E49\u0E08\u0E23\u0E34\u0E07 \u0E42\u0E14\u0E22\u0E17\u0E38\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E15\u0E49\u0E2D\u0E07\u0E1C\u0E48\u0E32\u0E19 official verification</p>
      </div>
      <div class="package-grid">${packageCards}</div>
    </section>
    <section class="assurance-strip" aria-label="Membership safeguards">
      <span>Private by design</span><span>Official verification</span><span>Member ledger protected</span>
    </section>`);
}
function renderSigilMembership(request) {
  const url = new URL(request.url);
  return page(request, "sigil-membership", `${nav(url.search)}
    <section class="hero sigil-membership-hero">
      <div class="panel hero-panel membership-intro">
        <p class="eyebrow">SIGIL MEMBERSHIP REVIEW</p>
        <h1>Renewal / Access Conditions</h1>
        <p class="lead">\u0E2B\u0E19\u0E49\u0E32\u0E19\u0E35\u0E49\u0E43\u0E0A\u0E49\u0E17\u0E1A\u0E17\u0E27\u0E19\u0E40\u0E07\u0E37\u0E48\u0E2D\u0E19\u0E44\u0E02\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E01\u0E32\u0E23\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38 \u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48\u0E2B\u0E19\u0E49\u0E32 checkout \u0E41\u0E25\u0E30\u0E44\u0E21\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E08\u0E32\u0E01\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E40\u0E1E\u0E35\u0E22\u0E07\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E14\u0E35\u0E22\u0E27</p>
        <p>Trial, Standard \u0E41\u0E25\u0E30 Premium \u0E08\u0E30\u0E40\u0E23\u0E34\u0E48\u0E21\u0E2B\u0E23\u0E37\u0E2D\u0E01\u0E25\u0E31\u0E1A\u0E21\u0E32\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E44\u0E14\u0E49\u0E2B\u0E25\u0E31\u0E07 official verification \u0E08\u0E32\u0E01\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E08\u0E23\u0E34\u0E07\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19</p>
        <div class="actions"><a class="btn" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">\u0E14\u0E39\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01</a><a class="btn ghost" href="${attr(appendQuery("/member/dashboard", url.search))}">Member Dashboard</a></div>
      </div>
      <aside class="panel side-card blackcard-note">
        <p class="eyebrow">PRIVATE CONSIDERATION</p>
        <h2>Black Card remains invitation-led.</h2>
        <p>Black Card \u0E2D\u0E22\u0E39\u0E48\u0E43\u0E19\u0E02\u0E31\u0E49\u0E19 private consideration/review \u0E2B\u0E25\u0E31\u0E07\u0E01\u0E32\u0E23\u0E2D\u0E19\u0E38\u0E21\u0E31\u0E15\u0E34 \u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E0A\u0E33\u0E23\u0E30\u0E15\u0E23\u0E07</p>
      </aside>
    </section>`);
}
function renderSigilPayMembershipSafety(request) {
  const url = new URL(request.url);
  return page(request, "sigil-pay-membership-safety", `${nav(url.search)}<section class="hero payment-hero"><div class="panel hero-panel"><p class="eyebrow">SIGIL PAYMENT ROUTE LOCK</p><h1>Membership Payment</h1><p class="lead">\u0E40\u0E2A\u0E49\u0E19\u0E17\u0E32\u0E07\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E25\u0E47\u0E2D\u0E01\u0E40\u0E1B\u0E47\u0E19 membership payment route \u0E41\u0E25\u0E30\u0E08\u0E30\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E2A\u0E48\u0E07\u0E44\u0E1B renewal \u0E2D\u0E31\u0E15\u0E42\u0E19\u0E21\u0E31\u0E15\u0E34</p><p>\u0E16\u0E49\u0E32\u0E2B\u0E19\u0E49\u0E32 Webflow \u0E16\u0E39\u0E01\u0E1C\u0E39\u0E01\u0E44\u0E27\u0E49\u0E17\u0E35\u0E48 /sigil/pay/membership \u0E43\u0E2B\u0E49 Cloudflare route \u0E2B\u0E25\u0E31\u0E01 pass-through \u0E44\u0E1B Webflow \u0E44\u0E14\u0E49\u0E42\u0E14\u0E22\u0E44\u0E21\u0E48\u0E43\u0E0A\u0E49 renewal logic</p><p class="actions"><a class="btn" href="${attr(appendQuery("/pay/membership", url.search))}">Fallback Payment Page</a><a class="btn ghost" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">Package Selection</a></p></div><aside class="panel side-card"><p class="eyebrow">Guarded</p><h2>No auto renewal redirect.</h2><p>\u0E23\u0E30\u0E1A\u0E1A identity / status \u0E08\u0E30\u0E44\u0E21\u0E48\u0E2A\u0E48\u0E07\u0E2B\u0E19\u0E49\u0E32\u0E19\u0E35\u0E49\u0E44\u0E1B /sigil/pay/renewal \u0E2D\u0E35\u0E01</p></aside></section>`);
}
function renderRenewalLegacySafety(request) {
  const url = new URL(request.url);
  return page(request, "sigil-pay-renewal-manual-only", `${nav(url.search)}<section class="hero payment-hero"><div class="panel hero-panel"><p class="eyebrow">Manual Legacy Route</p><h1>Renewal route is manual only</h1><p class="lead">\u0E2B\u0E19\u0E49\u0E32\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48 fallback \u0E2D\u0E31\u0E15\u0E42\u0E19\u0E21\u0E31\u0E15\u0E34\u0E02\u0E2D\u0E07 payment membership \u0E41\u0E25\u0E49\u0E27 \u0E16\u0E49\u0E32\u0E25\u0E39\u0E01\u0E04\u0E49\u0E32\u0E40\u0E02\u0E49\u0E32\u0E21\u0E32\u0E1C\u0E34\u0E14\u0E17\u0E32\u0E07\u0E43\u0E2B\u0E49\u0E01\u0E25\u0E31\u0E1A\u0E44\u0E1B\u0E2B\u0E19\u0E49\u0E32\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E2B\u0E23\u0E37\u0E2D payment membership</p><p class="actions"><a class="btn" href="${attr(appendQuery("/sigil/pay/membership", url.search))}">\u0E44\u0E1B Membership Payment</a><a class="btn ghost" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08</a></p></div><aside class="panel side-card"><p class="eyebrow">Guarded</p><h2>\u0E44\u0E21\u0E48\u0E40\u0E1B\u0E34\u0E14\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E2D\u0E31\u0E15\u0E42\u0E19\u0E21\u0E31\u0E15\u0E34</h2><p>Renewal evidence \u0E15\u0E49\u0E2D\u0E07\u0E40\u0E01\u0E34\u0E14\u0E08\u0E32\u0E01\u0E40\u0E08\u0E15\u0E19\u0E32\u0E0A\u0E31\u0E14\u0E40\u0E08\u0E19\u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19 \u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48 default redirect</p></aside></section>`);
}
function renderPay(request, env = {}) {
  const url = new URL(request.url);
  const rawPlan = String(url.searchParams.get("plan") || url.searchParams.get("package") || "").toLowerCase();
  if (rawPlan.includes("black") || rawPlan.includes("review")) return renderBlackCardPaymentBlocked(request);
  const plan = normalizePlan(rawPlan) || "standard";
  const pkg = getPackage(plan);
  const amount2 = positive(url.searchParams.get("amount")) || pkg.price;
  const apiBase = String(env.PAYMENTS_API_BASE || "https://payments-worker.malemodel-bkk.workers.dev").replace(/\/+$/, "");
  return page(request, "pay-membership", `${nav(url.search)}<section class="hero payment-hero"><div class="panel hero-panel"><p class="eyebrow">Payment Evidence</p><h1>Membership Payment</h1><p class="lead">\u0E42\u0E2D\u0E19\u0E40\u0E07\u0E34\u0E19\u0E15\u0E32\u0E21\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E17\u0E35\u0E48\u0E40\u0E25\u0E37\u0E2D\u0E01 \u0E41\u0E25\u0E49\u0E27\u0E2A\u0E48\u0E07\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E43\u0E2B\u0E49\u0E17\u0E35\u0E21\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A \u0E2A\u0E16\u0E32\u0E19\u0E30\u0E08\u0E30\u0E44\u0E21\u0E48 active \u0E08\u0E19\u0E01\u0E27\u0E48\u0E32 official verification \u0E08\u0E30\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08</p><div class="summary"><b>Package</b><span>${html(pkg.title)}</span><b>Amount</b><span>${money2(amount2)} THB</span><b>Verification</b><span>Official review required</span></div></div><aside class="panel side-card"><p class="eyebrow">Safe payment route</p><h2>Proof is not activation.</h2><p>\u0E40\u0E2A\u0E49\u0E19\u0E17\u0E32\u0E07\u0E19\u0E35\u0E49\u0E2A\u0E23\u0E49\u0E32\u0E07 payment intent \u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19 \u0E44\u0E21\u0E48\u0E40\u0E1B\u0E34\u0E14 membership, points, package, access, or dashboard \u0E08\u0E32\u0E01\u0E2A\u0E25\u0E34\u0E1B\u0E40\u0E1E\u0E35\u0E22\u0E07\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E14\u0E35\u0E22\u0E27</p></aside></section><section class="panel form-panel"><p class="eyebrow">Submit payment proof</p><h2>\u0E2A\u0E48\u0E07\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E2A\u0E21\u0E31\u0E04\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01</h2><form id="payform" data-api="${attr(apiBase)}" data-plan="${attr(plan)}" data-amount="${attr(amount2)}"><label>Member Email \u0E2B\u0E23\u0E37\u0E2D username<input name="member_email" value="${attr(url.searchParams.get("email") || "")}" autocomplete="email" /></label><label>Payment Reference<input name="session_id" value="${attr(url.searchParams.get("session_id") || url.searchParams.get("sid") || "")}" placeholder="\u0E40\u0E27\u0E49\u0E19\u0E27\u0E48\u0E32\u0E07\u0E44\u0E14\u0E49 \u0E23\u0E30\u0E1A\u0E1A\u0E08\u0E30\u0E2A\u0E23\u0E49\u0E32\u0E07 evidence id" /></label><label>Slip URL / proof URL<input name="receipt_url" required placeholder="\u0E27\u0E32\u0E07\u0E25\u0E34\u0E07\u0E01\u0E4C\u0E23\u0E39\u0E1B\u0E2A\u0E25\u0E34\u0E1B\u0E2B\u0E23\u0E37\u0E2D\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E01\u0E32\u0E23\u0E42\u0E2D\u0E19" /></label><label>Note<textarea name="notes" rows="3" placeholder="\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E40\u0E15\u0E34\u0E21"></textarea></label><button class="btn" type="submit">Submit Payment Evidence</button></form><div id="payresult" class="notice" hidden></div></section><script>${paymentScript("membership")}<\/script>`);
}
function renderPending(request) {
  const url = new URL(request.url);
  return page(request, "pay-pending-verification", `${nav(url.search)}<section class="hero"><div class="panel hero-panel"><p class="eyebrow">Pending Verification</p><h1>\u0E23\u0E2D\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19</h1><p class="lead">\u0E17\u0E35\u0E21\u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E32\u0E23\u0E40\u0E1B\u0E34\u0E14\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E08\u0E30\u0E40\u0E01\u0E34\u0E14\u0E2B\u0E25\u0E31\u0E07 official verification \u0E40\u0E17\u0E48\u0E32\u0E19\u0E31\u0E49\u0E19</p><div class="summary"><b>Package</b><span>${html(url.searchParams.get("plan") || url.searchParams.get("package") || "membership")}</span><b>Amount</b><span>${html(url.searchParams.get("amount") || "")}</span><b>Status</b><span>pending verification</span></div></div></section>`);
}
function renderMemberDashboard(request) {
  const html2 = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MMD Priv\xE9 | Member Dashboard</title><style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#080807;color:#fff8e9;font-family:Inter,"Segoe UI","Noto Sans Thai",Arial,sans-serif}.mmd-dashboard{min-height:100vh;padding:24px;background:radial-gradient(circle at 85% 0,#34240d 0,transparent 38%),#080807}.mmd-dashboard__inner{width:min(960px,100%);margin:auto}.eyebrow{color:#f3d889;font-size:12px;font-weight:900;letter-spacing:.16em;text-transform:uppercase}.mmd-dashboard h1{margin:10px 0 8px;font-size:clamp(42px,9vw,82px);line-height:.95;letter-spacing:-.05em}.muted{color:#cfc6b5;line-height:1.6}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:26px}.panel{padding:20px;border:1px solid rgba(241,211,137,.23);border-radius:22px;background:rgba(255,255,255,.06);box-shadow:0 18px 50px rgba(0,0,0,.2)}.label{color:#bcb3a2;font-size:12px}.value{margin-top:7px;color:#fff8e9;font-size:clamp(24px,5vw,42px);font-weight:850}.badge{display:inline-flex;margin-top:7px;padding:8px 12px;border-radius:999px;color:#120d05;background:#f3d889;font-weight:850}.state{color:#f3d889}.history{margin-top:12px;padding-left:18px;color:#ddd3c1;line-height:1.8}#error{display:none;color:#ffcfb0}.skeleton{opacity:.7}@media(max-width:680px){.mmd-dashboard{padding:18px}.grid{grid-template-columns:1fr 1fr}.panel:last-child{grid-column:1/-1}}</style></head><body><main class="mmd-dashboard"><div class="mmd-dashboard__inner"><p class="eyebrow">MMD PRIV\xC9 \xB7 MEMBER STATUS</p><h1>My MMD</h1><p id="hello" class="muted skeleton">\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E08\u0E32\u0E01\u0E23\u0E30\u0E1A\u0E1A MMD\u2026</p><p id="error"></p><section class="grid" aria-live="polite"><article class="panel"><div class="label">Points</div><div id="points" class="value">\u2014</div><p class="muted">\u0E04\u0E30\u0E41\u0E19\u0E19\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27</p></article><article class="panel"><div class="label">Membership</div><div id="tier" class="badge">\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A</div><p id="membership-status" class="muted">\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A</p></article><article class="panel"><div class="label">Recent activity</div><ul id="history" class="history"><li>\u0E01\u0E33\u0E25\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25</li></ul></article></section></div></main><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"><\/script><script>(async function(){var id="2010862595-yT4DCEMc";var set=function(id,text){var e=document.getElementById(id);if(e)e.textContent=text};var showError=function(text){set("error",text);var e=document.getElementById("error");if(e)e.style.display="block"};try{await liff.init({liffId:id});if(!liff.isLoggedIn()){liff.login({redirectUri:window.location.href});return}var token=liff.getIDToken();if(!token)throw new Error("LINE identity token unavailable");var start=await fetch("/member/api/liff/start",{method:"POST",credentials:"include",headers:{"content-type":"application/json"},body:JSON.stringify({id_token:token,intent:"status",liff_intent:"status"})});if(!start.ok)throw new Error("\u0E40\u0E23\u0E34\u0E48\u0E21\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08");var profile=await fetch("/member/api/liff/profile",{credentials:"include"});var payload=await profile.json();if(!profile.ok||!payload.ok)throw new Error(payload&&payload.error&&payload.message||"\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E17\u0E35\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27");var data=payload.data||{};set("hello",(data.profile&&data.profile.display_name||"\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 MMD")+" \xB7 \u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E25\u0E48\u0E32\u0E2A\u0E38\u0E14\u0E08\u0E32\u0E01\u0E23\u0E30\u0E1A\u0E1A\u0E17\u0E35\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27");set("points",String(data.profile&&data.profile.points||0)+" pts");set("tier",data.profile&&data.profile.tier||"Member");var status=data.profile&&data.profile.membership_status||"under_review";set("membership-status",status==="active"?"\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E2D\u0E22\u0E39\u0E48":status==="grace"?"\u0E2D\u0E22\u0E39\u0E48\u0E43\u0E19\u0E0A\u0E48\u0E27\u0E07\u0E1C\u0E48\u0E2D\u0E19\u0E1C\u0E31\u0E19":status==="expired"?"\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38":"\u0E2D\u0E22\u0E39\u0E48\u0E23\u0E30\u0E2B\u0E27\u0E48\u0E32\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A");var list=document.getElementById("history");if(list){list.innerHTML="";(data.profile&&data.profile.history||[]).slice(0,5).forEach(function(item){var li=document.createElement("li");li.textContent=item.date+" \xB7 "+item.title+(item.type==="points"&&item.points_delta!=null?" \xB7 "+(item.points_delta>0?"+":"")+item.points_delta+" pts":"");list.appendChild(li)});if(!list.children.length){var li=document.createElement("li");li.textContent="\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E25\u0E48\u0E32\u0E2A\u0E38\u0E14";list.appendChild(li)}}}catch(error){showError(error&&error.message||"\u0E23\u0E30\u0E1A\u0E1A\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E25\u0E2D\u0E07\u0E43\u0E2B\u0E21\u0E48\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07");set("hello","\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E2A\u0E32\u0E21\u0E32\u0E23\u0E16\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E44\u0E14\u0E49");}})();<\/script></body></html>`;
  return new Response(request.method.toUpperCase() === "HEAD" ? null : html2, {
    status: 200,
    headers: {
      ...headers("text/html; charset=utf-8"),
      "x-mmd-page": "member-dashboard",
      "x-mmd-version": VERSION,
      "x-mmd-auto-renewal-route": "disabled",
      "cache-control": "no-store, no-cache, must-revalidate, max-age=0"
    }
  });
}
function renderProfile(request) {
  const url = new URL(request.url);
  return page(request, "member-profile", `<section class="profile-shell" aria-label="MMD member profile">
    <header class="profile-topbar">
      <a class="profile-brand" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">MMD PRIV\xC9 <span>MY MMD</span></a>
      <span class="profile-mode">MEMBER PROFILE</span>
    </header>

    <div class="profile-content">
      <div class="profile-copy">
        <p class="profile-kicker"><span aria-hidden="true"></span> MEMBER SYSTEM</p>
        <h1>MY<br>PROFILE</h1>
        <p class="profile-lead">\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13<br>\u0E2D\u0E49\u0E32\u0E07\u0E2D\u0E34\u0E07\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E1A MMD \u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27</p>
      </div>

      <aside class="profile-console" aria-label="Member profile actions">
        <div class="profile-console-head">
          <div><span>ACCOUNT / MEMBER</span><strong>PROFILE ACCESS</strong></div>
          <b>SYSTEM</b>
        </div>
        <p>\u0E14\u0E39\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E15\u0E48\u0E2D\u0E44\u0E14\u0E49\u0E08\u0E32\u0E01\u0E23\u0E30\u0E1A\u0E1A\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 \u0E42\u0E14\u0E22\u0E2B\u0E19\u0E49\u0E32\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2B\u0E23\u0E37\u0E2D\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E08\u0E32\u0E01\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E17\u0E35\u0E48\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19</p>
        <div class="profile-actions">
          <a class="profile-primary" href="${attr(appendQuery("/member/dashboard", url.search))}">Member Dashboard <span aria-hidden="true">\u2197</span></a>
          <a class="profile-secondary" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">Membership</a>
        </div>
        <div class="profile-meta"><span>PRIVATE SESSION</span><span>VERIFIED DATA ONLY</span></div>
      </aside>
    </div>
  </section>`);
}
function renderBlackCardPaymentBlocked(request) {
  const url = new URL(request.url);
  return page(request, "blackcard-payment-blocked", `${nav(url.search)}<section class="hero"><div class="panel hero-panel"><p class="eyebrow">Black Card Review</p><h1>Payment blocked</h1><p class="lead">Black Card \u0E15\u0E49\u0E2D\u0E07\u0E1C\u0E48\u0E32\u0E19 owner/founder approval \u0E01\u0E48\u0E2D\u0E19 \u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48\u0E01\u0E32\u0E23\u0E01\u0E14\u0E08\u0E48\u0E32\u0E22\u0E15\u0E23\u0E07</p><p class="actions"><a class="btn" href="${attr(appendQuery("/blackcard", url.search))}">Read Black Card</a><a class="btn ghost" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, url.search))}">Back to Membership</a></p></div></section>`);
}
function membershipPackageCard(pkg, selected, query) {
  const isSelected = selected === pkg.key;
  const payUrl = ["standard", "premium"].includes(pkg.key) ? appendSignupQuery(query) : appendQuery("/pay/membership", query, { plan: pkg.key, amount: pkg.price });
  return `<article class="panel package membership-card${isSelected ? " selected" : ""}"${isSelected ? ' aria-current="true"' : ""}><div><p class="eyebrow">${html(pkg.eyebrow)}</p><h3>${html(pkg.title)}</h3><p>${html(pkg.copy)}</p></div><div class="package-footer"><p class="price"><span>${money2(pkg.price)}</span> THB</p><p class="fine">${html(pkg.duration)}</p><p class="actions"><a class="btn" href="${attr(payUrl)}">\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E19\u0E35\u0E49 <span aria-hidden="true">\u2192</span></a></p></div></article>`;
}
function appendSignupQuery(query) {
  const target = new URL(`https://miniapp.line.me/${MEMBER_LIFF_ID}/?intent=signup&view=signup`);
  const source = new URLSearchParams(query || "");
  const promo = clean5(source.get("promo") || source.get("code")).toLowerCase();
  if (/^[a-z0-9][a-z0-9_-]{0,62}$/.test(promo)) target.searchParams.set("promo_code", promo);
  return target.toString();
}
function nav(query = "") {
  return `<nav><a class="brand" href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, query))}">MMD PRIV\xC9</a><span><a href="${attr(appendQuery("/blackcard", query))}">Black Card</a><a href="${attr(appendQuery(CANONICAL_MEMBERSHIP_PATH, query))}">Membership</a><a href="${attr(appendQuery("/member/dashboard", query))}">Dashboard</a></span></nav>`;
}
function page(request, slug, body) {
  const output = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>MMD Priv\xE9 | ${html(slug)}</title><style>${styles()}${slug === "member-profile" ? profileStyles() : ""}</style></head><body><main data-mmd-page="${attr(slug)}" data-mmd-version="${VERSION}">${body}<footer>Payment proof is evidence only. Verification opens access. Member ledger is the source of truth. Auto renewal routing is disabled.</footer></main></body></html>`;
  return new Response(request.method.toUpperCase() === "HEAD" ? null : output, { status: 200, headers: { ...headers("text/html; charset=utf-8"), "x-mmd-page": slug, "x-mmd-version": VERSION, "x-mmd-auto-renewal-route": "disabled", "cache-control": "no-store, no-cache, must-revalidate, max-age=0" } });
}
function headers(type) {
  return { "content-type": type, "x-mmd-worker": WORKER, "x-mmd-version": VERSION };
}
function apiHeaders() {
  return { ...headers("application/json; charset=utf-8"), "cache-control": "no-store, no-cache, must-revalidate, max-age=0", "access-control-allow-origin": "*", "access-control-allow-methods": "POST,OPTIONS", "access-control-allow-headers": "content-type, authorization", "x-mmd-page": "liff-identity-bridge", "x-mmd-auto-renewal-route": "disabled" };
}
function liffJson(data, status2 = 200) {
  return new Response(JSON.stringify(data), { status: status2, headers: apiHeaders() });
}
function clean5(value) {
  return String(value || "").trim().slice(0, 300);
}
function pickSafeQuery(body, searchParams = new URLSearchParams()) {
  const safe = {};
  for (const key of ["t", "code", "promo"]) {
    const value = clean5(body[key] || searchParams.get(key));
    if (value) safe[key] = value;
  }
  return safe;
}
function identityStatusFor(entryRoute, safeQuery) {
  if (entryRoute === "sigil_membership") return "review_required";
  if (safeQuery.t || safeQuery.code) return "possible_match";
  return "new_public_member";
}
function dashboardUnlockFor(membership, entryRoute, safeQuery) {
  const liveStatuses = /* @__PURE__ */ new Set(["confirmed", "en_route", "arrived", "met", "work_started", "completed"]);
  const sessionStatus = clean5(membership.first_session_status || membership.session_status || membership.job_status).toLowerCase();
  const unlocked = Boolean(membership.trusted && truthy(membership.has_first_job) && liveStatuses.has(sessionStatus));
  const holdingRoute = appendSafeQuery(CANONICAL_MEMBERSHIP_PATH, safeQuery);
  return { unlocked, holding_route: unlocked ? null : holdingRoute, reason: unlocked ? "first_real_job_or_session_exists" : "waiting_for_first_real_job_or_session" };
}
async function resolveMembershipState({ env, lineUserId, entryRoute, safeQuery }) {
  const fallback = defaultMembershipState();
  const resolver = env?.MEMBER_STATUS_RESOLVER;
  if (!resolver?.fetch) return fallback;
  try {
    const response = await resolver.fetch(new Request("https://member-status-resolver.local/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ line_user_id: lineUserId, intent: entryRoute, safe_query: safeQuery }) }));
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.ok === false) return { ...fallback, membership_state: "review_required" };
    const data = payload?.data && typeof payload.data === "object" ? payload.data : payload;
    return { trusted: true, membership_state: normalizeMembershipState(data.membership_state || data.membershipStatus || data.member_status), package_state: normalizePackageState(data.package_state || data.packageStatus), has_first_job: truthy(data.has_first_job || data.hasFirstJob || data.first_real_job_exists || data.firstRealJobExists), first_session_status: clean5(data.first_session_status || data.firstSessionStatus || data.session_status || data.job_status).toLowerCase() };
  } catch {
    return { ...fallback, membership_state: "review_required" };
  }
}
function defaultMembershipState() {
  return { trusted: false, membership_state: "unknown", package_state: "unknown", rich_menu_target: "public_member", has_first_job: false, first_session_status: "" };
}
function normalizeMembershipState(value) {
  const state = clean5(value).toLowerCase();
  if (state === "active" || state === "current") return "active";
  if (state === "expired") return "expired";
  if (state === "no_paid_package" || state === "none" || state === "no_package") return "no_paid_package";
  if (state === "review_required") return "review_required";
  return "unknown";
}
function normalizePackageState(value) {
  const state = clean5(value).toLowerCase();
  if (state === "active" || state === "current") return "current";
  if (state === "expired") return "expired";
  if (state === "none" || state === "no_paid_package" || state === "no_package") return "none";
  return "unknown";
}
function canUsePrivateRoute(membership) {
  return membership.trusted && membership.membership_state === "active" && membership.package_state === "current";
}
function isRenewalRequired(membership) {
  return membership.trusted && (membership.membership_state === "expired" || membership.package_state === "expired");
}
function richMenuTargetFor(membership) {
  if (canUsePrivateRoute(membership)) return "private_member";
  if (isRenewalRequired(membership)) return "public_member";
  return "public_member";
}
function truthy(value) {
  return value === true || value === 1 || String(value || "").toLowerCase() === "true" || String(value || "").toLowerCase() === "yes";
}
function appendSafeQuery(base, safeQuery = {}, extra = {}) {
  const params = new URLSearchParams();
  for (const key of ["t", "code", "promo"]) {
    if (safeQuery[key]) params.set(key, safeQuery[key]);
  }
  Object.entries(extra).forEach(([key, value]) => {
    if (value != null && String(value).trim()) params.set(key, String(value));
  });
  const rendered = params.toString();
  return rendered ? `${base}?${rendered}` : base;
}
function appendQuery(base, query, extra = {}) {
  const params = new URLSearchParams(query || "");
  Object.entries(extra).forEach(([k, v]) => {
    if (v != null && String(v).trim()) params.set(k, String(v));
  });
  const rendered = params.toString();
  return rendered ? `${base}?${rendered}` : base;
}
function normalizePlan(value) {
  const plan = String(value || "").toLowerCase().trim().replace(/[^a-z0-9_/-]/g, "").replace(/\//g, "");
  for (const pkg of PACKAGES) {
    if (pkg.key === plan || pkg.aliases.includes(plan)) return pkg.key;
  }
  return "";
}
function getPackage(plan) {
  return PACKAGES.find((pkg) => pkg.key === plan) || PACKAGES[1];
}
function cleanPath(pathname) {
  return pathname.toLowerCase().replace(/\/+$/, "") || "/";
}
function positive(value) {
  const n = Number(String(value || "").replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function money2(value) {
  return new Intl.NumberFormat("th-TH").format(Number(value || 0));
}
function html(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function attr(value) {
  return html(value).replace(/"/g, "&quot;");
}
function paymentScript(stage = "membership") {
  return `(function(){var f=document.getElementById("payform"),r=document.getElementById("payresult");if(!f||!r)return;function out(t){r.hidden=false;r.textContent=t;}function sid(){return "mem_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2,10);}f.addEventListener("submit",function(e){e.preventDefault();var d=new FormData(f),api=f.getAttribute("data-api"),plan=f.getAttribute("data-plan"),amount=Number(f.getAttribute("data-amount")||0),sessionId=String(d.get("session_id")||"").trim()||sid();var payload={session_id:sessionId,payment_stage:${JSON.stringify(stage)},payment_type:${JSON.stringify(stage)},package_code:plan,amount:amount,member_email:String(d.get("member_email")||"").trim(),receipt_url:String(d.get("receipt_url")||"").trim(),notes:String(d.get("notes")||"").trim(),payment_method:"promptpay"};out("\u0E01\u0E33\u0E25\u0E31\u0E07\u0E2A\u0E48\u0E07\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E40\u0E02\u0E49\u0E32\u0E23\u0E30\u0E1A\u0E1A\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A...");fetch(api+"/v1/pay/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}).then(function(x){return x.json().catch(function(){return{}}).then(function(j){return{ok:x.ok,json:j}})}).then(function(o){if(!o.ok||!o.json||o.json.ok===false)throw new Error(o.json&&(o.json.error||o.json.message)||"payment_submit_failed");var ref=o.json.payment_ref||o.json.transaction_ref||"";var next=new URL("/pay/pending-verification",location.origin);new URLSearchParams(location.search||"").forEach(function(v,k){next.searchParams.set(k,v)});next.searchParams.set("status","pending_verification");next.searchParams.set("plan",plan);next.searchParams.set("amount",String(amount));next.searchParams.set("session_id",sessionId);if(ref)next.searchParams.set("payment_ref",ref);location.href=next.toString();}).catch(function(err){out("\u0E2A\u0E48\u0E07\u0E2B\u0E25\u0E31\u0E01\u0E10\u0E32\u0E19\u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08: "+(err&&err.message||err));});});})();`;
}
function styles() {
  return `:root{color-scheme:dark;--bg:#050403;--ink:#fffaf0;--muted:#c9c1b5;--soft:#a69d90;--gold:#f3d47d;--gold2:#b9852d;--line:rgba(243,212,125,.22);--panel:rgba(13,10,7,.88)}*{box-sizing:border-box}html{background:var(--bg);scroll-behavior:smooth}body{margin:0;min-height:100vh;background:radial-gradient(circle at 8% 0,rgba(137,82,18,.26),transparent 34rem),radial-gradient(circle at 90% 18%,rgba(107,28,46,.12),transparent 28rem),linear-gradient(135deg,#090704 0,#050403 52%,#020201 100%);color:var(--ink);font-family:"LINE Seed Sans TH","Noto Sans Thai","Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased}main{width:min(1240px,calc(100% - 32px));margin:0 auto;padding:18px 0 max(84px,env(safe-area-inset-bottom))}nav{display:flex;justify-content:space-between;gap:16px;align-items:center;padding:8px 0 24px}nav a{color:var(--ink);text-decoration:none;font-size:14px;font-weight:750}nav a:hover{color:var(--gold)}.brand{color:var(--gold);letter-spacing:.14em}nav span{display:flex;gap:18px;flex-wrap:wrap}.hero{display:grid;gap:16px;margin:0 0 18px}.panel{border:1px solid var(--line);border-radius:28px;background:linear-gradient(145deg,rgba(19,14,10,.94),rgba(8,6,5,.88));box-shadow:0 24px 80px rgba(0,0,0,.34);backdrop-filter:blur(18px);padding:clamp(22px,4vw,44px)}.hero-panel h1{max-width:850px;margin:0 0 20px;font-size:clamp(48px,9vw,100px);line-height:.91;letter-spacing:-.058em}.hero-panel h1 br{display:block}.eyebrow{margin:0 0 13px;color:var(--gold);font-size:12px;font-weight:850;letter-spacing:.17em;text-transform:uppercase}.lead{max-width:760px;margin:0;color:#e8e0d4;font-size:clamp(17px,2vw,20px);line-height:1.72}p{line-height:1.72;color:var(--muted)}.steps,.summary{display:grid;gap:9px;margin-top:24px}.steps span,.summary span,.summary b{min-width:0;padding:12px 14px;border:1px solid rgba(255,255,255,.09);border-radius:14px;background:rgba(255,255,255,.045)}.steps span{display:flex;gap:10px;align-items:center;color:#f5eee3}.steps b{color:var(--gold);font-size:11px;letter-spacing:.08em}.summary b{color:var(--gold)}.proof-note{margin:18px 0 0;color:#b9b0a4}.side-card{display:flex;flex-direction:column;justify-content:center}.side-card h2{margin:4px 0 14px;font-size:clamp(28px,3.2vw,42px);line-height:1.16;letter-spacing:-.03em}.blackcard-note{background:radial-gradient(circle at 100% 0,rgba(199,151,62,.13),transparent 50%),linear-gradient(145deg,rgba(19,14,10,.95),rgba(7,5,4,.93))}.stacked-actions{align-items:flex-start;flex-direction:column}.text-link{color:#f3e4b3;text-decoration:none;font-weight:750}.text-link:hover{color:#fff}.packages-section{padding:clamp(40px,7vw,76px) 0 18px}.section-heading{display:grid;gap:12px;align-items:end;margin-bottom:22px}.section-heading h2{margin:0;font-size:clamp(32px,5vw,58px);line-height:1.08;letter-spacing:-.04em}.section-heading>p{max-width:520px;margin:0}.package-grid{display:grid;gap:14px}.membership-card{min-height:390px;display:flex;flex-direction:column;justify-content:space-between;transition:transform .22s ease,border-color .22s ease,background .22s ease}.membership-card:hover{transform:translateY(-4px);border-color:rgba(243,212,125,.48);background:linear-gradient(145deg,rgba(25,18,11,.98),rgba(9,7,5,.92))}.membership-card.selected{border-color:rgba(243,212,125,.72);box-shadow:0 24px 80px rgba(108,69,13,.24)}.membership-card h3{margin:4px 0 16px;color:#fffaf0;font-size:clamp(27px,3vw,36px);line-height:1.12;letter-spacing:-.035em}.membership-card p{margin-top:0}.package-footer{padding-top:26px}.price{margin:0;color:#fff;font-size:14px;font-weight:750;letter-spacing:.04em}.price span{font-size:34px;letter-spacing:-.035em}.fine{color:var(--soft);font-size:13px}.assurance-strip{display:grid;gap:1px;margin-top:16px;overflow:hidden;border:1px solid rgba(255,255,255,.08);border-radius:20px;background:rgba(255,255,255,.08)}.assurance-strip span{padding:16px 18px;background:#0c0907;color:#d9d0c3;font-size:13px;font-weight:750;text-align:center}.actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}.btn,button.btn{min-height:50px;display:inline-flex;align-items:center;justify-content:center;gap:14px;border:1px solid var(--gold2);border-radius:999px;padding:0 20px;color:#171005;background:linear-gradient(135deg,#ffe9a8,#bd8630);font-weight:850;text-decoration:none;cursor:pointer}.btn:hover{filter:brightness(1.06)}.btn.ghost{color:var(--ink);background:rgba(255,255,255,.055)}label{display:grid;gap:7px;margin:12px 0;color:#e6ddd0;font-weight:750}input,textarea{width:100%;border:1px solid rgba(255,255,255,.13);border-radius:16px;background:rgba(0,0,0,.3);color:#fffaf0;padding:13px 14px;outline:none}.notice{margin-top:14px;padding:12px;border:1px solid var(--line);border-radius:16px;color:var(--gold)}footer{padding:34px 0 0;color:#8e8579;font-size:12px;text-align:center}@media(max-width:639px){main{width:min(100% - 22px,1240px);padding-top:10px}nav{align-items:flex-start;padding-bottom:16px}nav span{justify-content:flex-end;gap:10px}nav span a:nth-child(2){display:none}.panel{border-radius:23px}.hero-panel h1{font-size:clamp(48px,16vw,70px)}.membership-card{min-height:0}.btn{width:100%}.stacked-actions{align-items:stretch}.text-link{padding:8px 2px}.assurance-strip{grid-template-columns:1fr}}@media(min-width:640px){.assurance-strip{grid-template-columns:repeat(3,1fr)}}@media(min-width:760px){.hero{grid-template-columns:minmax(0,1.48fr) minmax(300px,.72fr);align-items:stretch}.package-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.steps,.summary{grid-template-columns:repeat(3,minmax(0,1fr))}.section-heading{grid-template-columns:minmax(0,1fr) minmax(280px,.65fr)}}`;
}
function profileStyles() {
  return `
main[data-mmd-page="member-profile"]{
  --profile-bg:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a5a18f82474c1d26946c355_Profiles%20Hero%20Desk.webp");
  position:relative;
  isolation:isolate;
  overflow:hidden;
  width:min(1440px,calc(100% - 32px));
  min-height:min(900px,calc(100svh - 32px));
  margin:16px auto 0;
  padding:0;
  border:1px solid rgba(255,255,255,.12);
  border-radius:32px;
  background:#070707 var(--profile-bg) center center/cover no-repeat;
  color:#fff;
  box-shadow:0 30px 90px rgba(0,0,0,.42);
  font-family:"LINE Seed Sans TH","Noto Sans Thai",Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;
}
main[data-mmd-page="member-profile"]::before{
  content:"";
  position:absolute;
  inset:0;
  z-index:-1;
  background:
    linear-gradient(90deg,rgba(3,4,5,.88) 0%,rgba(3,4,5,.64) 38%,rgba(3,4,5,.22) 68%,rgba(3,4,5,.5) 100%),
    linear-gradient(180deg,rgba(0,0,0,.18),rgba(0,0,0,.45));
}
main[data-mmd-page="member-profile"]>footer{display:none}
.profile-shell{
  min-height:inherit;
  display:flex;
  flex-direction:column;
  padding:clamp(22px,3vw,38px);
}
.profile-topbar{
  display:flex;
  align-items:center;
  justify-content:space-between;
  gap:18px;
}
.profile-brand{
  color:#fff;
  text-decoration:none;
  font-size:14px;
  font-weight:900;
  letter-spacing:.16em;
}
.profile-brand span{
  display:block;
  margin-top:5px;
  color:rgba(255,255,255,.62);
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:9px;
  font-weight:700;
  letter-spacing:.19em;
}
.profile-mode{
  display:inline-flex;
  align-items:center;
  min-height:30px;
  padding:0 12px;
  border:1px solid rgba(255,255,255,.2);
  border-radius:999px;
  background:rgba(6,7,8,.36);
  color:rgba(255,255,255,.82);
  backdrop-filter:blur(14px);
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:9px;
  font-weight:800;
  letter-spacing:.14em;
}
.profile-content{
  display:grid;
  grid-template-columns:minmax(0,1fr) minmax(330px,410px);
  gap:clamp(28px,5vw,76px);
  align-items:end;
  margin-top:auto;
}
.profile-copy{padding:clamp(40px,9vh,104px) 0 4px}
.profile-kicker{
  display:flex;
  align-items:center;
  gap:9px;
  margin:0 0 18px;
  color:rgba(255,255,255,.78);
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:10px;
  font-weight:800;
  letter-spacing:.18em;
}
.profile-kicker span{
  width:8px;
  height:8px;
  border-radius:50%;
  background:#e8c76c;
  box-shadow:0 0 18px rgba(232,199,108,.75);
}
.profile-copy h1{
  margin:0;
  max-width:760px;
  color:#fff;
  font-size:clamp(68px,9vw,138px);
  font-weight:900;
  line-height:.78;
  letter-spacing:-.075em;
  text-shadow:0 8px 34px rgba(0,0,0,.34);
}
.profile-lead{
  margin:28px 0 0;
  max-width:420px;
  color:rgba(255,255,255,.78);
  font-size:clamp(15px,1.4vw,18px);
  font-weight:600;
  line-height:1.65;
}
.profile-console{
  align-self:end;
  padding:20px;
  border:1px solid rgba(255,255,255,.18);
  border-radius:24px;
  background:linear-gradient(180deg,rgba(8,10,12,.72),rgba(8,10,12,.9));
  box-shadow:0 22px 70px rgba(0,0,0,.3);
  backdrop-filter:blur(22px) saturate(115%);
}
.profile-console-head{
  display:flex;
  align-items:flex-start;
  justify-content:space-between;
  gap:14px;
  padding-bottom:16px;
  border-bottom:1px solid rgba(255,255,255,.12);
}
.profile-console-head div{display:grid;gap:5px}
.profile-console-head div span,
.profile-meta,
.profile-console-head b{
  font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;
  font-size:9px;
  font-weight:800;
  letter-spacing:.14em;
}
.profile-console-head div span{color:rgba(255,255,255,.5)}
.profile-console-head strong{
  color:#fff;
  font-size:20px;
  font-weight:850;
  letter-spacing:-.025em;
}
.profile-console-head b{
  display:inline-flex;
  min-height:26px;
  align-items:center;
  padding:0 9px;
  border:1px solid rgba(232,199,108,.35);
  border-radius:999px;
  color:#f0d98f;
  background:rgba(232,199,108,.08);
}
.profile-console>p{
  margin:16px 0 18px;
  color:rgba(255,255,255,.66);
  font-size:13px;
  line-height:1.65;
}
.profile-actions{display:grid;grid-template-columns:1fr auto;gap:9px}
.profile-primary,.profile-secondary{
  min-height:48px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:10px;
  border-radius:14px;
  padding:0 16px;
  text-decoration:none;
  font-size:13px;
  font-weight:850;
}
.profile-primary{
  color:#0d0e0f;
  background:#f2ead8;
  box-shadow:0 12px 30px rgba(0,0,0,.2);
}
.profile-primary span{font-size:15px}
.profile-secondary{
  border:1px solid rgba(255,255,255,.16);
  color:#fff;
  background:rgba(255,255,255,.06);
}
.profile-meta{
  display:flex;
  justify-content:space-between;
  gap:12px;
  margin-top:14px;
  color:rgba(255,255,255,.36);
}
@media(max-width:639px){
  body{overflow-x:hidden;background:#050607}
  main[data-mmd-page="member-profile"]{
    --profile-bg:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a5a18f95153d2e545639d72_Profiles%20Hero%20Mob.webp");
    width:100%;
    min-height:100svh;
    margin:0;
    border:0;
    border-radius:0;
    background-position:center top;
    box-shadow:none;
  }
  main[data-mmd-page="member-profile"]::before{
    background:
      linear-gradient(180deg,rgba(2,3,4,.08) 0%,rgba(2,3,4,.12) 28%,rgba(2,3,4,.32) 48%,rgba(3,4,5,.88) 72%,#050607 100%),
      linear-gradient(90deg,rgba(0,0,0,.14),rgba(0,0,0,.02));
  }
  .profile-shell{
    min-height:100svh;
    padding:max(16px,env(safe-area-inset-top)) 14px max(16px,env(safe-area-inset-bottom));
  }
  .profile-topbar{align-items:flex-start}
  .profile-brand{font-size:12px}
  .profile-mode{min-height:28px;padding:0 10px;font-size:8px;background:rgba(5,6,7,.28)}
  .profile-content{
    display:flex;
    flex-direction:column;
    gap:14px;
    align-items:stretch;
    margin-top:auto;
  }
  .profile-copy{padding:0}
  .profile-kicker{margin-bottom:11px;font-size:8px}
  .profile-copy h1{
    max-width:330px;
    font-size:clamp(52px,15vw,70px);
    line-height:.8;
    letter-spacing:-.067em;
  }
  .profile-lead{
    margin-top:16px;
    max-width:300px;
    color:rgba(255,255,255,.76);
    font-size:13px;
    line-height:1.58;
  }
  .profile-console{
    padding:16px;
    border-radius:21px;
    background:linear-gradient(180deg,rgba(7,9,10,.67),rgba(5,6,7,.94));
    backdrop-filter:blur(18px) saturate(120%);
  }
  .profile-console-head{padding-bottom:13px}
  .profile-console-head strong{font-size:17px}
  .profile-console>p{margin:13px 0 14px;font-size:12px;line-height:1.55}
  .profile-actions{grid-template-columns:1fr 112px}
  .profile-primary,.profile-secondary{min-height:45px;border-radius:13px;padding:0 12px;font-size:12px}
  .profile-meta{margin-top:12px;font-size:7px}
}
@media(min-width:640px) and (max-width:900px){
  .profile-content{grid-template-columns:1fr 340px}
  .profile-copy h1{font-size:clamp(64px,10vw,100px)}
}
`;
}

// shared/membership-welcome-copy.mjs
var MEMBERSHIP_WELCOME_COPY = Object.freeze({
  publicUnavailable: "\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E40\u0E1B\u0E34\u0E14\u0E02\u0E32\u0E22\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08 Public \u0E04\u0E23\u0E31\u0E1A \u0E2A\u0E2D\u0E1A\u0E16\u0E32\u0E21\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E40\u0E15\u0E34\u0E21\u0E01\u0E31\u0E1A Per \u0E44\u0E14\u0E49\u0E43\u0E19\u0E41\u0E0A\u0E15\u0E19\u0E35\u0E49\u0E04\u0E23\u0E31\u0E1A",
  welcome: "\u0E2A\u0E27\u0E31\u0E2A\u0E14\u0E35\u0E04\u0E23\u0E31\u0E1A \u0E22\u0E34\u0E19\u0E14\u0E35\u0E15\u0E49\u0E2D\u0E19\u0E23\u0E31\u0E1A\u0E2A\u0E39\u0E48 MMD Priv\xE9 \u0E04\u0E23\u0E31\u0E1A \u{1F60A} Per \u0E0A\u0E48\u0E27\u0E22\u0E41\u0E19\u0E30\u0E19\u0E33\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E01\u0E32\u0E23\u0E43\u0E0A\u0E49\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E43\u0E2B\u0E49\u0E44\u0E14\u0E49\u0E04\u0E23\u0E31\u0E1A \u0E2A\u0E19\u0E43\u0E08\u0E14\u0E39 Membership Package \u0E2B\u0E23\u0E37\u0E2D\u0E21\u0E35\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E2D\u0E22\u0E32\u0E01\u0E2A\u0E2D\u0E1A\u0E16\u0E32\u0E21\u0E2D\u0E22\u0E39\u0E48\u0E41\u0E25\u0E49\u0E27\u0E04\u0E23\u0E31\u0E1A?",
  package: "\u0E2A\u0E19\u0E43\u0E08 Membership Package \u0E44\u0E14\u0E49\u0E40\u0E25\u0E22\u0E04\u0E23\u0E31\u0E1A \u{1F60A} \u0E04\u0E23\u0E31\u0E49\u0E07\u0E19\u0E35\u0E49\u0E15\u0E49\u0E2D\u0E07\u0E01\u0E32\u0E23\u0E2A\u0E21\u0E31\u0E04\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E43\u0E2B\u0E21\u0E48 \u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E40\u0E14\u0E34\u0E21 \u0E2B\u0E23\u0E37\u0E2D\u0E02\u0E2D\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E01\u0E48\u0E2D\u0E19\u0E04\u0E23\u0E31\u0E1A?",
  signup: "\u0E22\u0E34\u0E19\u0E14\u0E35\u0E04\u0E23\u0E31\u0E1A \u{1F60A} \u0E2D\u0E22\u0E32\u0E01\u0E17\u0E23\u0E32\u0E1A\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E44\u0E2B\u0E19\u0E01\u0E48\u0E2D\u0E19\u0E04\u0E23\u0E31\u0E1A \u2014 \u0E23\u0E32\u0E04\u0E32\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08 \u0E2A\u0E34\u0E17\u0E18\u0E34\u0E1B\u0E23\u0E30\u0E42\u0E22\u0E0A\u0E19\u0E4C \u0E2B\u0E23\u0E37\u0E2D\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E2A\u0E21\u0E31\u0E04\u0E23? \u0E1E\u0E34\u0E21\u0E1E\u0E4C\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E17\u0E35\u0E48\u0E2A\u0E19\u0E43\u0E08\u0E21\u0E32\u0E44\u0E14\u0E49\u0E40\u0E25\u0E22\u0E04\u0E23\u0E31\u0E1A",
  details: "\u0E23\u0E32\u0E04\u0E32 \u0E23\u0E30\u0E22\u0E30\u0E40\u0E27\u0E25\u0E32 \u0E41\u0E25\u0E30\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E1B\u0E23\u0E30\u0E42\u0E22\u0E0A\u0E19\u0E4C\u0E15\u0E49\u0E2D\u0E07\u0E2D\u0E49\u0E32\u0E07\u0E2D\u0E34\u0E07\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E17\u0E35\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27\u0E04\u0E23\u0E31\u0E1A \u0E15\u0E49\u0E2D\u0E07\u0E01\u0E32\u0E23\u0E2A\u0E2D\u0E1A\u0E16\u0E32\u0E21\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E44\u0E2B\u0E19 \u0E2B\u0E23\u0E37\u0E2D\u0E43\u0E2B\u0E49 Per \u0E0A\u0E48\u0E27\u0E22\u0E14\u0E39\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E04\u0E23\u0E31\u0E1A?"
});
function classifyMembershipWelcomeIntent(input) {
  const text4 = String(input ?? "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  if (/\bpublic\b|พับลิก|พับลิค/.test(text4)) return "public_package_unavailable";
  const membership = /\bmembership\b|แพ็กเกจสมาชิก|แพคเกจสมาชิก|สมัครสมาชิก|สมัครใหม่|สมาชิกใหม่/.test(text4);
  if (/ต่ออายุ|หมดอายุ|สถานะ|\b(?:renew|renewal|status)\b/.test(text4)) return "";
  if (!membership) return "";
  if (/ราคา|เท่าไร|เท่าไหร่|กี่บาท|สิทธิ|รายละเอียด|ระยะเวลา|\b(?:price|pricing|cost|benefits|details)\b/.test(text4)) return "membership_details";
  if (/สมัคร|สมาชิกใหม่|\b(?:sign\s*up|new\s+member)\b/.test(text4)) return "membership_signup";
  return "membership_package";
}

// member-pages-worker/src/member-history-recovery.js
var POLICY = "member_history_recovery_v2_note_first";
var STATUS_TTL_SECONDS = 30 * 24 * 60 * 60;
var HISTORY_WINDOW_YEARS = 5;
var POINT_RATE_THB = 100;
var POINTS_TTL_MS = 365 * 24 * 60 * 60 * 1e3;
var POINTS_BUCKET = "base_phase1";
var POINTS_SOURCE = "line_ofc_history";
var TABLES = Object.freeze({
  CLIENTS: "tblVv58TCbwh5j1fS",
  MEMBERS: "tblgWc5VRon5o8Mhk",
  LEGACY_STAGING: "tbl1u0foFBvgFpT9G",
  PRIVATE_STAGING: "tblOs8yyLK09SKrCt",
  CONSOLE_INBOX: "tblFHmfpB2TTrzO2e",
  REVIEWS: "tblnpDFQMpo8AmNQv",
  PAYMENT_PROOFS: "tblfJfM4Sqag9zrLi",
  SESSIONS: "tblC98mKWbzmPuNzX",
  POINTS_LEDGER: "tbl5dfnwjUFMLbnWL"
});
async function processNoteCandidate({ db, candidate, trigger, now }) {
  const existing = await db.findOne(TABLES.REVIEWS, `{history_review_id}=${formulaString7(candidate.history_review_id)}`);
  const existingStatus = clean6(existing?.fields?.review_status).toLowerCase();
  const existingReviewer = clean6(existing?.fields?.reviewed_by);
  const explicitlyRejected = existingStatus === "rejected" && existingReviewer && !existingReviewer.startsWith("system:");
  if (explicitlyRejected) return { kind: "cancelled" };
  if (candidate.cancelled) {
    await upsertReview(db, existing, candidate, compact3({
      review_status: "rejected",
      decision: "reject_service_history",
      reviewed_by: `system:${POLICY}`,
      reviewed_at: now.toISOString(),
      review_note: reviewNote(trigger, "explicit_cancel_marker")
    }));
    return { kind: "cancelled" };
  }
  if (!candidate.note_present) {
    await upsertReview(db, existing, candidate, compact3({
      review_status: "needs_more_evidence",
      decision: "hold_for_review",
      reviewed_by: `system:${POLICY}`,
      reviewed_at: now.toISOString(),
      review_note: reviewNote(trigger, "note_evidence_missing")
    }));
    return { kind: "missing_note" };
  }
  const reviewFields = compact3({
    review_status: "approved",
    decision: "approve_service_history",
    approved_service_date: candidate.service_date || void 0,
    approved_service_amount_thb: candidate.service_amount_thb || void 0,
    points_review_status: candidate.points_eligible_amount_thb > 0 ? "approved" : "not_applicable",
    approved_points_eligible_amount_thb: candidate.points_eligible_amount_thb || void 0,
    reviewed_by: existingReviewer && !existingReviewer.startsWith("system:") ? existingReviewer : `system:${POLICY}`,
    reviewed_at: clean6(existing?.fields?.reviewed_at) || now.toISOString(),
    materialization_idempotency_key: candidate.session_id,
    materialized_at: candidate.service_date ? now.toISOString() : void 0,
    review_note: existingReviewer && !existingReviewer.startsWith("system:") ? void 0 : reviewNote(trigger, candidate.service_date ? "note_proves_occurrence" : "note_proves_occurrence_date_pending")
  });
  const review2 = await upsertReview(db, existing, candidate, reviewFields);
  if (!candidate.service_date) return { kind: "approved_points_only" };
  const existingSessions = await db.list(TABLES.SESSIONS, {
    formula: `OR({session_id}=${formulaString7(candidate.session_id)},{imported_source_ref}=${formulaString7(candidate.history_review_id)})`,
    maxRecords: 3
  });
  if (existingSessions.length > 1) throw new Error("history_session_ambiguous");
  if (existingSessions.length === 1) {
    const prior = existingSessions[0];
    if (prior.fields?.session_id !== candidate.session_id || prior.fields?.imported_source_ref !== candidate.history_review_id) throw new Error("history_session_source_mismatch");
    await db.update(TABLES.SESSIONS, prior.id, compact3({
      amount_thb: candidate.service_amount_thb || void 0,
      job_date: candidate.service_date,
      model_name: candidate.model_text || void 0,
      location_name: candidate.location_text || void 0
    }));
    if (review2?.id) await db.update(TABLES.REVIEWS, review2.id, { review_status: "materialized", materialized_at: now.toISOString() });
    return { kind: "duplicate" };
  }
  await writeUnique(db, TABLES.SESSIONS, "session_id", compact3({
    "Session Name": `Historical - ${candidate.service_date}`,
    Client: [candidate.client_id],
    "Session Status": "Completed",
    session_id: candidate.session_id,
    created_at: `${candidate.service_date}T12:00:00.000Z`,
    amount_thb: candidate.service_amount_thb || void 0,
    client_name: candidate.client_display_name || void 0,
    model_name: candidate.model_text || void 0,
    job_type: candidate.service_type || "historical_service",
    job_date: candidate.service_date,
    location_name: candidate.location_text || void 0,
    import_review_status: "approved",
    imported_source_ref: candidate.history_review_id,
    imported_confidence_score: candidate.points_eligible_amount_thb > 0 ? 90 : 75,
    client_note_short: "Recovered from an MMD-owned historical LINE note."
  }));
  if (review2?.id) await db.update(TABLES.REVIEWS, review2.id, { review_status: "materialized", materialized_at: now.toISOString() });
  return { kind: "materialized" };
}
async function reconcileHistoricalPointsTotal({ db, wallet, clientId, pointsTarget, now }) {
  const aggregateKey = `historical_note_total_v2:${clientId}`;
  const rows = await db.list(TABLES.POINTS_LEDGER, {
    formula: walletFormula(wallet),
    maxRecords: 2e3
  });
  const otherHistorical = rows.filter((row) => {
    const fields2 = row?.fields || {};
    const key = clean6(fields2.idempotency_key);
    if (key === aggregateKey) return false;
    return selectName2(fields2.source).toLowerCase() === POINTS_SOURCE || key.startsWith("historical_base:") || key.startsWith("historical_note:");
  });
  const otherHistoricalPoints = otherHistorical.reduce((sum, row) => sum + postedPoints(row?.fields), 0);
  const otherHistoricalSpend = otherHistorical.reduce((sum, row) => sum + historicalEligibleSpend(row?.fields), 0);
  const aggregatePoints = Math.max(0, pointsTarget.points - Math.max(0, otherHistoricalPoints));
  const aggregateSpend = Math.max(0, roundMoney(pointsTarget.eligible_amount_thb - Math.max(0, otherHistoricalSpend)));
  const existing = rows.find((row) => clean6(row?.fields?.idempotency_key) === aggregateKey) || null;
  const previousPoints = existing ? Number(existing.fields?.points || 0) : 0;
  const unchanged = existing && previousPoints === aggregatePoints && Number(existing.fields?.eligible_amount_thb || 0) === aggregateSpend;
  const fields = compact3({
    "Points Entry": `hist_points_total_${await sha24(clientId)}`,
    member_id: wallet.member_id,
    member_email: wallet.member_email || void 0,
    amount_thb: aggregateSpend,
    eligible_amount_thb: aggregateSpend,
    points: aggregatePoints,
    rate_policy: "historical_lifetime_total_100_thb_1_point_v2",
    source: POINTS_SOURCE,
    note: `policy=${POLICY};window_years=${HISTORY_WINDOW_YEARS};expiry=365d_from_entry;notes_primary=true;slips_optional=true`,
    idempotency_key: aggregateKey,
    posted_at: unchanged ? existing.fields.posted_at : now.toISOString(),
    expires_at: unchanged ? existing.fields.expires_at : new Date(now.getTime() + POINTS_TTL_MS).toISOString(),
    transaction_status: "posted",
    created_by: POLICY,
    points_bucket: POINTS_BUCKET
  });
  if (db.upsert) await db.upsert(TABLES.POINTS_LEDGER, "idempotency_key", fields);
  else if (existing?.id) await db.update(TABLES.POINTS_LEDGER, existing.id, fields);
  else await db.create(TABLES.POINTS_LEDGER, fields);
  const afterRows = [
    ...rows.filter((row) => clean6(row?.fields?.idempotency_key) !== aggregateKey),
    { id: existing?.id || "new-history-total", fields }
  ];
  const currentPointsTotal = Math.max(0, afterRows.reduce((sum, row) => sum + activePostedPoints(row?.fields, now), 0));
  return {
    ok: true,
    desired_points: pointsTarget.points,
    desired_eligible_amount_thb: pointsTarget.eligible_amount_thb,
    historical_points_added: aggregatePoints - previousPoints,
    current_points_total: currentPointsTotal
  };
}
function postedPoints(fields = {}) {
  const status2 = selectName2(fields.transaction_status || fields.status).toLowerCase();
  if (!["posted", "completed", "verified"].includes(status2)) return 0;
  if (clean6(fields.reversed_at) || status2 === "reversed") return 0;
  const value = Number(fields.points);
  if (Number.isFinite(value)) return Math.trunc(value);
  const amount2 = Number(fields.eligible_amount_thb ?? fields.amount_thb);
  return Number.isFinite(amount2) ? Math.floor(amount2 / POINT_RATE_THB) : 0;
}
function historicalEligibleSpend(fields = {}) {
  const amount2 = Number(fields.eligible_amount_thb ?? fields.amount_thb);
  return Number.isFinite(amount2) && amount2 > 0 ? amount2 : 0;
}
function walletFormula(wallet) {
  const clauses = [];
  if (wallet.member_id) clauses.push(`{member_id}=${formulaString7(wallet.member_id)}`);
  if (wallet.member_email) clauses.push(`LOWER({member_email}&"")=${formulaString7(wallet.member_email.toLowerCase())}`);
  return clauses.length > 1 ? `OR(${clauses.join(",")})` : clauses[0] || "FALSE()";
}
function consoleInboxCandidate(record, clientId, lineUserId = "") {
  const fields = record?.fields || {};
  const payload = parseObject2(fields.payload_json);
  const rawNote = clean6([
    fields.admin_note,
    fields.note,
    fields.message,
    fields.text,
    typeof fields.payload_json === "string" ? fields.payload_json : "",
    payload.note,
    payload.message,
    payload.text,
    payload.admin_note
  ].filter(Boolean).join("\n"));
  const intent = clean6(fields.intent || payload.intent).toLowerCase();
  if (!rawNote && !intent) return null;
  const cancellationText = `${intent}
${rawNote}
${fields.status || payload.status || ""}`;
  const cancelled = detectExplicitCancellation(cancellationText);
  const amount2 = money3(
    fields.service_amount_thb ?? fields.points_eligible_amount_thb ?? fields.amount_thb ?? payload.service_amount_thb ?? payload.points_eligible_amount_thb ?? payload.amount_thb
  ) || extractAmount(rawNote);
  const explicitDate = yyyyMmDd(fields.service_date || fields.job_date || payload.service_date || payload.job_date || extractDate(rawNote));
  const likelyJob = isLikelyJobNote(rawNote, intent, amount2, explicitDate);
  if (!likelyJob && !cancelled) return null;
  const createdDate = yyyyMmDd(fields.created_at || fields.timestamp || record.createdTime);
  const serviceDate = explicitDate || (likelyJob ? createdDate : "");
  const sourceRecordId = clean6(record.id);
  const sourceRef = clean6(fields.event_id || fields.message_id || fields.inbox_id || sourceRecordId);
  const details = parseObject2(payload.service_details);
  return {
    source_kind: "line_ofc",
    source_record_id: sourceRecordId,
    source_ref: sourceRef,
    source_fingerprint_seed: rawNote || stableJson({ sourceRef, intent, amount: amount2, serviceDate }),
    client_id: clientId,
    line_user_id: lineUserId,
    client_display_name: bounded2(fields.line_display_name || fields.display_name || payload.display_name, 120),
    note_present: Boolean(rawNote || intent),
    service_date: serviceDate,
    service_amount_thb: amount2,
    points_eligible_amount_thb: amount2,
    payment_ref: clean6(fields.payment_ref || payload.payment_ref),
    model_text: bounded2(fields.model_name || payload.model_name || details.model_text, 100),
    location_text: bounded2(fields.location_name || payload.location || details.location_text, 120),
    service_type: bounded2(fields.service_type || fields.job_type || intent || payload.service_type || "historical_service", 80),
    cancelled,
    detail_review_needed: !serviceDate,
    evidence_summary: `source=line_ofc;record=${sourceRecordId || "unknown"};intent=${intent || "note"};note_present=${Boolean(rawNote || intent)};slip_optional=true;policy=line_ofc_source_truth`
  };
}
function isLikelyJobNote(rawNote, intent, amount2, date) {
  if (["service", "booking", "job", "completed", "session", "history", "used_service"].some((token7) => intent.includes(token7))) return true;
  if (date && amount2 > 0) return true;
  if (amount2 > 0 && /(?:งาน|บริการ|ใช้บริการ|คิว|นัด|จอง|session|booking|job|service|completed|เสร็จ|เรียบร้อย)/i.test(rawNote)) return true;
  return /(?:งานเสร็จ|ใช้บริการแล้ว|บริการเรียบร้อย|ปิดงาน|completed service)/i.test(rawNote);
}
function extractAmount(value) {
  const matches2 = String(value || "").match(/(?:฿|บาท|thb)?\s*([0-9]{1,3}(?:[,\s][0-9]{3})+|[0-9]{3,7})(?:\s*(?:บาท|thb|฿))?/gi) || [];
  return matches2.map((item) => money3(item)).filter((item) => item > 0).sort((a, b) => b - a)[0] || 0;
}
function extractDate(value) {
  const text4 = String(value || "");
  const iso = text4.match(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/);
  if (iso) return iso[0].replace(/\//g, "-");
  const dmy = text4.match(/\b\d{1,2}[/-]\d{1,2}[/-](?:20)?\d{2}\b/);
  if (!dmy) return "";
  const parts = dmy[0].split(/[/-]/).map(Number);
  const year = parts[2] < 100 ? 2e3 + parts[2] : parts[2] > 2400 ? parts[2] - 543 : parts[2];
  return `${year}-${String(parts[1]).padStart(2, "0")}-${String(parts[0]).padStart(2, "0")}`;
}
function detectExplicitCancellation(value) {
  const text4 = clean6(value).toLowerCase().replace(/\s+/g, " ");
  if (!text4) return false;
  return /(?:ยกเลิก(?:งาน|คิว|นัด|บริการ)?|งานยกเลิก|คิวยกเลิก|cancel(?:led|ed)?(?:\s+(?:job|booking|session))?|job\s+cancel(?:led|ed)?|booking\s+cancel(?:led|ed)?|เลื่อน(?:งาน|คิว|นัด|บริการ)?|งานเลื่อน|คิวเลื่อน|reschedul(?:e|ed|ing)?|postpon(?:e|ed|ing)?)/i.test(text4);
}
async function normalizeAndDedupeCandidates(candidates) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const candidate of candidates) {
    const sourceHash = await sha24(`${candidate.client_id}|${normalizeFingerprintSeed(candidate.source_fingerprint_seed || candidate.source_ref)}`);
    candidate.source_fingerprint = sourceHash;
    candidate.history_review_id = `hist_review_${sourceHash}`;
    candidate.session_id = `hist_note_${sourceHash}`;
    if (seen.has(sourceHash)) continue;
    seen.add(sourceHash);
    out.push(candidate);
  }
  return out;
}
function normalizeFingerprintSeed(value) {
  return clean6(value).toLowerCase().replace(/\s+/g, " ").slice(0, 2e4);
}
async function upsertReview(db, existing, candidate, fields) {
  const base = compact3({
    history_review_id: candidate.history_review_id,
    ...candidate.source_kind === "legacy" && candidate.source_record_id ? { "LINE OFC Import Row": [candidate.source_record_id] } : {},
    Client: [candidate.client_id],
    candidate_service_date: candidate.service_date || void 0,
    candidate_service_amount_thb: candidate.service_amount_thb || void 0,
    candidate_payment_ref: candidate.payment_ref || void 0,
    candidate_model_text: candidate.model_text || void 0,
    candidate_location_text: candidate.location_text || void 0,
    candidate_service_type: candidate.service_type || void 0,
    evidence_summary: candidate.evidence_summary,
    ...fields
  });
  if (existing?.id) return db.update(TABLES.REVIEWS, existing.id, base);
  return writeUnique(db, TABLES.REVIEWS, "history_review_id", base);
}
function historyCutoff(now, years) {
  const date = now instanceof Date && Number.isFinite(now.getTime()) ? new Date(now) : /* @__PURE__ */ new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}
async function readMemberHistoryRecoveryStatus(env, lineUserId, { readPreloadOnMiss = false, memberId = "" } = {}) {
  if (!env.LIFF_IDENTITY_KV?.get) return statusPayload("checking", { reason: "status_unavailable" });
  const key = await recoveryKey("status", lineUserId);
  let statusReadFailed = false;
  const stored = await env.LIFF_IDENTITY_KV.get(key, "json").catch(() => {
    statusReadFailed = true;
    return null;
  });
  if (!stored && !statusReadFailed && readPreloadOnMiss && clean6(memberId)) {
    try {
      const preload = await readMemberHistoryPreload(env, lineUserId);
      if (preload.available === true && clean6(preload.projection?.member_id) === clean6(memberId) && clean6(preload.projection?.identity?.state) === "ready") {
        const status2 = recoveryStatusFromPreload(preload, "checkpts_read");
        if (status2) return statusPayload(status2.state, status2);
      }
    } catch {
    }
  }
  return stored && typeof stored === "object" ? statusPayload(stored.state, stored) : statusPayload("checking", { reason: "not_started" });
}
function statusPayload(state, extra = {}) {
  const allowed = /* @__PURE__ */ new Set(["checking", "in_progress", "review_required", "reconciled", "blocked"]);
  return {
    state: allowed.has(state) ? state : "checking",
    source_note_count: nonNegativeInt2(extra.source_note_count),
    candidate_count: nonNegativeInt2(extra.candidate_count),
    pending_review_count: nonNegativeInt2(extra.pending_review_count),
    materialized_count: nonNegativeInt2(extra.materialized_count),
    duplicate_count: nonNegativeInt2(extra.duplicate_count),
    rejected_count: nonNegativeInt2(extra.rejected_count),
    undated_note_count: nonNegativeInt2(extra.undated_note_count),
    note_without_amount_count: nonNegativeInt2(extra.note_without_amount_count),
    unmatched_payment_count: nonNegativeInt2(extra.unmatched_payment_count),
    verified_service_spend_thb: roundMoney(extra.verified_service_spend_thb),
    lifetime_service_spend_thb: roundMoney(extra.lifetime_service_spend_thb),
    service_spend_365d_thb: roundMoney(extra.service_spend_365d_thb),
    completed_service_count: nonNegativeInt2(extra.completed_service_count),
    historical_points_recovered: nonNegativeInt2(extra.historical_points_recovered),
    historical_points_added: signedInt(extra.historical_points_added),
    current_points_total: nullableNonNegativeInt(extra.current_points_total),
    points_expire: true,
    history_window_years: HISTORY_WINDOW_YEARS,
    source_pending: extra.source_pending === true,
    preload_source: bounded2(extra.preload_source, 48) || null,
    projection_computed_at: isoDate2(extra.projection_computed_at),
    trigger: bounded2(extra.trigger, 32) || null,
    reason: bounded2(extra.reason, 80) || null,
    started_at: isoDate2(extra.started_at),
    updated_at: isoDate2(extra.updated_at) || (/* @__PURE__ */ new Date()).toISOString(),
    can_refresh: state !== "in_progress"
  };
}
function publicStatus(value) {
  return statusPayload(value?.state, value || {});
}
function reviewNote(trigger, reason) {
  return `policy=${POLICY};trigger=${bounded2(trigger, 32) || "unknown"};reason=${bounded2(reason, 120) || "unknown"};identity=verified_liff_exact_client;note_occurrence=true;old_slip_required=false;points_expiry=365d_from_entry;entitlements=untouched`;
}
async function recoveryKey(kind, lineUserId) {
  return `history-recovery:v2:${kind}:${await sha24(lineUserId)}`;
}
async function sha24(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean6(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
function formulaString7(value) {
  return `'${clean6(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function parseObject2(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(clean6(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function selectName2(value) {
  return clean6(value && typeof value === "object" ? value.name : value);
}
function money3(value) {
  const number2 = typeof value === "number" ? value : Number(String(value || "").replace(/,/g, "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(number2) && number2 > 0 ? roundMoney(number2) : 0;
}
function roundMoney(value) {
  const number2 = Number(value);
  return Number.isFinite(number2) && number2 >= 0 ? Math.round(number2 * 100) / 100 : 0;
}
function nonNegativeInt2(value) {
  const number2 = Number(value);
  return Number.isFinite(number2) && number2 >= 0 ? Math.floor(number2) : 0;
}
function signedInt(value) {
  const number2 = Number(value);
  return Number.isFinite(number2) ? Math.trunc(number2) : 0;
}
function nullableNonNegativeInt(value) {
  if (value === null || value === void 0 || value === "") return null;
  const number2 = Number(value);
  return Number.isFinite(number2) && number2 >= 0 ? Math.floor(number2) : null;
}
function yyyyMmDd(value) {
  const text4 = clean6(value);
  const direct = text4.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (direct) return `${direct[1]}-${direct[2]}-${direct[3]}`;
  const parsed = Date.parse(text4);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : "";
}
function isoDate2(value) {
  const text4 = clean6(value);
  const parsed = Date.parse(text4);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}
function bounded2(value, max = 120) {
  return clean6(value).replace(/[\r\n]+/g, " ").slice(0, max);
}
function clean6(value) {
  return String(value == null ? "" : value).trim();
}
function compact3(object2) {
  return Object.fromEntries(Object.entries(object2).filter(([, value]) => value !== void 0 && value !== null && value !== ""));
}
var __test2 = Object.freeze({
  publicStatus,
  statusPayload,
  normalizeAndDedupeCandidates,
  postedPoints,
  reconcileHistoricalPointsTotal,
  processNoteCandidate,
  consoleInboxCandidate,
  historyCutoff
});
function writeUnique(db, table2, key, fields) {
  return db.upsert ? db.upsert(table2, key, fields) : db.create(table2, fields);
}
function activePostedPoints(fields = {}, now = /* @__PURE__ */ new Date()) {
  const expiry = Date.parse(fields.expires_at || "");
  return Number.isFinite(expiry) && expiry <= now.getTime() ? 0 : postedPoints(fields);
}

// member-pages-worker/src/member-app-client-history.js
var AIRTABLE_API5 = "https://api.airtable.com/v0";
var CLIENTS_TABLE2 = "Clients";
var LEGACY_STAGING_TABLE = "tbl1u0foFBvgFpT9G";
var HISTORY_MAX_RECORDS = 2e3;
var COMMITTED_LINE_MATCH_TYPE = "line_user_id_exact";
var COMMITTED_LINE_DECISION = "link_existing_client";
var COMMITTED_LINE_REVIEW_STATUS = "committed";
async function resolveCanonicalClientForLine(env = {}, lineUserId = "") {
  const lineId = canonicalLineId3(lineUserId);
  if (!lineId || !env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return null;
  const clientsTable = String(env.AIRTABLE_TABLE_CLIENTS || CLIENTS_TABLE2);
  const lineField = String(env.AIRTABLE_CLIENTS_LINE_USER_ID_FIELD || "line_user_id").trim();
  const stagingTable = String(env.AIRTABLE_LINE_OFC_CLIENT_IMPORT_STAGING_TABLE_ID || env.AIRTABLE_TABLE_LINE_OFC_STAGING || LEGACY_STAGING_TABLE).trim();
  const direct = await airtableList3(env, clientsTable, { filterByFormula: `{${lineField}}=${formulaString8(lineId)}`, maxRecords: 2 });
  if (direct.length > 1) return null;
  if (direct.length === 1) return direct[0];
  const committed = await airtableList3(env, stagingTable, { filterByFormula: `AND({line_user_id}=${formulaString8(lineId)},{match_type}=${formulaString8(COMMITTED_LINE_MATCH_TYPE)},{decision}=${formulaString8(COMMITTED_LINE_DECISION)},{review_status}=${formulaString8(COMMITTED_LINE_REVIEW_STATUS)})`, maxRecords: 3 });
  const ids = /* @__PURE__ */ new Set();
  for (const row of committed) {
    const rowFields = row?.fields || {};
    if (rowFields.dry_run_only === true) continue;
    const linked2 = Array.isArray(rowFields.matched_client) ? rowFields.matched_client : [];
    if (linked2.length !== 1) return null;
    const id = safeRecordId2(linked2[0]);
    if (id) ids.add(id);
  }
  if (ids.size !== 1) return null;
  const clientId = ids.values().next().value;
  const linked = await airtableList3(env, clientsTable, { filterByFormula: `RECORD_ID()=${formulaString8(clientId)}`, maxRecords: 2 });
  if (linked.length !== 1 || String(linked[0]?.id || "") !== clientId) return null;
  const existingLine = String(linked[0]?.fields?.[lineField] || "").trim();
  if (existingLine && existingLine !== lineId) return null;
  return linked[0];
}
async function airtableList3(env, tableName3, params = {}) {
  const maxRecords = Math.max(1, Math.min(Number(params.maxRecords || HISTORY_MAX_RECORDS), HISTORY_MAX_RECORDS));
  const records = [];
  let offset = "";
  do {
    const url = new URL(`${AIRTABLE_API5}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableName3)}`);
    if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
    url.searchParams.set("pageSize", String(Math.min(100, maxRecords - records.length)));
    if (offset) url.searchParams.set("offset", offset);
    const init = { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" } };
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(new Request(url.toString(), init)) : await fetch(url.toString(), init);
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(payload.records)) throw new Error(`airtable_${response.status || "malformed"}`);
    records.push(...payload.records.slice(0, maxRecords - records.length));
    offset = typeof payload.offset === "string" ? payload.offset : "";
  } while (offset && records.length < maxRecords);
  return records;
}
function canonicalLineId3(value) {
  const id = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(id) ? id : "";
}
function safeRecordId2(value) {
  const id = String(value || "").trim();
  return /^rec[A-Za-z0-9]{6,32}$/.test(id) ? id : "";
}
function formulaString8(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

// member-pages-worker/src/mms-customer-history.js
var STAGING_TABLE = "tbl1u0foFBvgFpT9G";
var LIMIT = 50;
var token5 = (value) => String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
var text2 = (value) => String(value || "").trim();
var formula = (value) => `'${text2(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
var owns = (fields, clientId) => Array.isArray(fields.Client) && fields.Client.length === 1 && fields.Client[0] === clientId;
var validDate = (value) => {
  const date = text2(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const parsed = /* @__PURE__ */ new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : "";
};
async function readMmsCustomerHistory(env, lineUserId, now = /* @__PURE__ */ new Date()) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("MMS_HISTORY_UNAVAILABLE");
  if (!/^U[0-9a-f]{32}$/i.test(text2(lineUserId))) return { state: "checking", items: [] };
  const client = await resolveCanonicalClientForLine(env, lineUserId);
  if (!client) return { state: "checking", items: [] };
  const fields = client.fields || {};
  const states = [fields.status, fields.membership_status, fields["Client Status"]].map(token5);
  if (states.some((value) => ["blocked", "suspended", "revoked", "pending_review", "review_required"].includes(value))) {
    return { state: "checking", items: [] };
  }
  const email = text2(fields["Contact Email"] || fields.email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { state: "checking", items: [] };
  const [sessions, payments, staging] = await Promise.all([
    list(env, env.AIRTABLE_TABLE_SESSIONS || "Sessions", `AND(LOWER({email}&"")=${formula(email)},LOWER({job_type}&"")='mms')`),
    list(env, env.AIRTABLE_TABLE_PAYMENTS || "Payments", `LOWER({Member Email}&"")=${formula(email)}`),
    list(
      env,
      env.AIRTABLE_LINE_OFC_CLIENT_IMPORT_STAGING_TABLE_ID || env.AIRTABLE_TABLE_LINE_OFC_STAGING || STAGING_TABLE,
      `{line_user_id}=${formula(lineUserId)}`
    )
  ]);
  const allItems = buildMmsHistoryItems({ sessions, payments, clientId: client.id, now });
  const materializedReviews = new Set(sessions.filter((row) => owns(row.fields || {}, client.id) && token5(row.fields?.import_review_status) === "approved").map((row) => text2(row.fields.imported_source_ref)));
  const pending = staging.some((row) => {
    let raw;
    try {
      raw = JSON.parse(row.fields?.raw_row_json || "{}");
    } catch {
      return false;
    }
    if (!/^mms:line_ofc:/.test(text2(raw.source_ref))) return false;
    const importId = text2(row.fields?.import_id);
    return !sessions.some((session) => owns(session.fields || {}, client.id) && materializedReviews.has(text2(session.fields?.imported_source_ref)) && text2(session.fields?.notes).split("; ").includes(`import:${importId}`));
  });
  return {
    state: allItems.length ? "ready" : pending ? "checking" : "empty",
    pendingReview: pending,
    items: allItems.slice(0, LIMIT),
    hasMore: allItems.length > LIMIT
  };
}
function buildMmsHistoryItems({ sessions = [], payments = [], clientId, now = /* @__PURE__ */ new Date() }) {
  const today = now.toISOString().slice(0, 10);
  const seen = /* @__PURE__ */ new Set();
  return sessions.flatMap((record) => {
    const fields = record.fields || {};
    if (!owns(fields, clientId) || token5(fields.job_type) !== "mms") return [];
    if (!["completed", "complete", "done"].includes(token5(fields["Session Status"] || fields.status))) return [];
    const historical = /^hist_sess_/.test(text2(fields.session_id)) || Boolean(fields.imported_source_ref);
    const review2 = token5(fields.import_review_status);
    if (historical && review2 !== "approved" || review2 && review2 !== "approved") return [];
    const date = validDate(fields.job_date || fields["Session Date"] || fields.created_at);
    if (!date || date > today) return [];
    const reference = text2(fields.session_id || record.id);
    if (!/^[A-Za-z0-9_-]{3,120}$/.test(reference) || seen.has(reference)) return [];
    seen.add(reference);
    const linkedPayments = payments.filter((payment) => owns(payment.fields || {}, clientId) && text2(payment.fields?.session_id) === text2(fields.session_id) && fields.session_id);
    const verified = linkedPayments.filter((payment) => {
      const p = payment.fields || {};
      const approval = token5(p.import_review_status);
      if (approval && approval !== "approved") return false;
      return ["paid", "completed", "settled"].includes(token5(p["Payment Status"] || p.payment_status)) && (approval === "approved" || token5(p["Verification Status"] || p.verification_status) === "verified");
    });
    return [{
      id: reference,
      occurredAt: date,
      title: "Male Massage",
      serviceStatus: "completed",
      paymentStatus: verified.length && verified.length === linkedPayments.length ? "verified" : "checking",
      // Keep arbitrary notes, identity anchors, addresses and internal review
      // context out of the self-service projection.
      source: historical ? "reviewed_history" : "service_record"
    }];
  }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
}
async function list(env, table2, filterByFormula) {
  const rows = [];
  let offset = "";
  const offsets = /* @__PURE__ */ new Set();
  for (let page2 = 0; page2 < 50; page2 += 1) {
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}`);
    url.searchParams.set("filterByFormula", filterByFormula);
    url.searchParams.set("pageSize", "100");
    if (offset) url.searchParams.set("offset", offset);
    const request = new Request(url, { headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" } });
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
    const payload = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(payload?.records)) throw new Error("MMS_HISTORY_UNAVAILABLE");
    rows.push(...payload.records);
    offset = text2(payload.offset);
    if (!offset) return rows;
    if (offsets.has(offset)) break;
    offsets.add(offset);
  }
  throw new Error("MMS_HISTORY_READ_INCOMPLETE");
}

// shared/mmd-shop-fulfillment.mjs
var MMD_SHOP_FULFILLMENT_SCHEMA = "mmd_shop_fulfillment_v1";
var MMD_SHOP_FULFILLMENT_PREFIX = MMD_SHOP_FULFILLMENT_SCHEMA + "=";
var STATES = /* @__PURE__ */ new Set([
  "awaiting_payment",
  "confirmed",
  "preparing",
  "ready",
  "shipped",
  "delivered",
  "delivery_failed",
  "completed",
  "return_requested",
  "return_received",
  "refund_pending",
  "refunded",
  "cancelled"
]);
var DELIVERY_METHODS = /* @__PURE__ */ new Set(["delivery", "pickup"]);
function readMmdShopFulfillment(notes) {
  const lines = String(notes || "").split(/\r?\n/);
  const line = lines.find((value) => value.startsWith(MMD_SHOP_FULFILLMENT_PREFIX));
  if (!line) return null;
  const encoded = line.slice(MMD_SHOP_FULFILLMENT_PREFIX.length);
  if (!encoded) return null;
  try {
    const decoded = decodeURIComponent(encoded);
    const parsed = JSON.parse(decoded);
    return sanitizeFulfillment(parsed);
  } catch {
    return null;
  }
}
function publicMmdShopFulfillment(value, options = {}) {
  const item = sanitizeFulfillment(value || {});
  const includeAddress = options.includeAddress === true;
  const maskPhoneValue = options.maskPhone !== false;
  return {
    schema: MMD_SHOP_FULFILLMENT_SCHEMA,
    state: item.state || "awaiting_payment",
    delivery_method: item.delivery_method || null,
    recipient_name: item.recipient_name || null,
    phone: item.phone ? maskPhoneValue ? maskPhone(item.phone) : item.phone : null,
    address: includeAddress && item.delivery_method === "delivery" ? {
      address_line1: item.address_line1 || null,
      address_line2: item.address_line2 || null,
      subdistrict: item.subdistrict || null,
      district: item.district || null,
      province: item.province || null,
      postal_code: item.postal_code || null
    } : null,
    delivery_note: includeAddress ? item.delivery_note || null : null,
    courier: item.courier || null,
    tracking_number: item.tracking_number || null,
    fulfillment_note: item.fulfillment_note || null,
    shipping_notification_status: item.shipping_notification_status || null,
    shipping_notified_at: item.shipping_notified_at || null,
    refund_method: item.refund_method || null,
    refund_amount_thb: Number.isFinite(item.refund_amount_thb) ? item.refund_amount_thb : null,
    updated_at: item.updated_at || null,
    confirmed_at: item.confirmed_at || null,
    preparing_at: item.preparing_at || null,
    ready_at: item.ready_at || null,
    shipped_at: item.shipped_at || null,
    delivered_at: item.delivered_at || null,
    delivery_failed_at: item.delivery_failed_at || null,
    completed_at: item.completed_at || null,
    return_requested_at: item.return_requested_at || null,
    return_received_at: item.return_received_at || null,
    refund_pending_at: item.refund_pending_at || null,
    refunded_at: item.refunded_at || null,
    cancelled_at: item.cancelled_at || null
  };
}
function fulfillmentStateFromOrder(orderStatus, paymentStatus, currentState) {
  const order = code(orderStatus);
  const payment = code(paymentStatus);
  const current = code(currentState);
  const aftercare = /* @__PURE__ */ new Set(["return_requested", "return_received", "refund_pending", "refunded"]);
  if (current && aftercare.has(current)) return current;
  if (order === "fulfilled") return "completed";
  if (order === "cancelled") return "cancelled";
  if (current && STATES.has(current) && current !== "awaiting_payment") return current;
  if (payment === "refunded") return "refunded";
  if (payment === "paid" && order === "confirmed") return "confirmed";
  return "awaiting_payment";
}
function sanitizeFulfillment(value) {
  const state = code(value?.state);
  const deliveryMethod = code(value?.delivery_method);
  return {
    schema: MMD_SHOP_FULFILLMENT_SCHEMA,
    state: STATES.has(state) ? state : "awaiting_payment",
    delivery_method: DELIVERY_METHODS.has(deliveryMethod) ? deliveryMethod : "",
    recipient_name: clean7(value?.recipient_name, 180),
    phone: normalizePhone(value?.phone),
    address_line1: clean7(value?.address_line1, 500),
    address_line2: clean7(value?.address_line2, 300),
    subdistrict: clean7(value?.subdistrict, 180),
    district: clean7(value?.district, 180),
    province: clean7(value?.province, 180),
    postal_code: clean7(value?.postal_code, 20).replace(/[^0-9]/g, "").slice(0, 5),
    delivery_note: clean7(value?.delivery_note, 800),
    courier: clean7(value?.courier, 180),
    tracking_number: clean7(value?.tracking_number, 220),
    fulfillment_note: clean7(value?.fulfillment_note, 1200),
    shipping_notification_status: clean7(value?.shipping_notification_status, 80),
    shipping_notification_key: clean7(value?.shipping_notification_key, 500),
    shipping_notified_at: clean7(value?.shipping_notified_at, 80),
    refund_reference: clean7(value?.refund_reference, 220),
    refund_method: clean7(value?.refund_method, 120),
    refund_amount_thb: moneyOrNull(value?.refund_amount_thb),
    return_note: clean7(value?.return_note, 1200),
    created_at: clean7(value?.created_at, 80),
    updated_at: clean7(value?.updated_at, 80),
    confirmed_at: clean7(value?.confirmed_at, 80),
    preparing_at: clean7(value?.preparing_at, 80),
    ready_at: clean7(value?.ready_at, 80),
    shipped_at: clean7(value?.shipped_at, 80),
    delivered_at: clean7(value?.delivered_at, 80),
    delivery_failed_at: clean7(value?.delivery_failed_at, 80),
    completed_at: clean7(value?.completed_at, 80),
    return_requested_at: clean7(value?.return_requested_at, 80),
    return_received_at: clean7(value?.return_received_at, 80),
    refund_pending_at: clean7(value?.refund_pending_at, 80),
    refunded_at: clean7(value?.refunded_at, 80),
    cancelled_at: clean7(value?.cancelled_at, 80)
  };
}
function maskPhone(value) {
  const phone = normalizePhone(value);
  if (phone.length <= 4) return phone;
  return phone.slice(0, 3) + "\u2022\u2022\u2022" + phone.slice(-3);
}
function normalizePhone(value) {
  return String(value ?? "").replace(/[^0-9+]/g, "").replace(/^\+66/, "0").replace(/\+/g, "").slice(0, 20);
}
function moneyOrNull(value) {
  if (value === null || value === void 0 || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round((n + Number.EPSILON) * 100) / 100 : null;
}
function code(value) {
  return clean7(value, 120).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function clean7(value, max = 5e3) {
  return String(value == null ? "" : value).trim().slice(0, max).replace(/[\u0000-\u001F\u007F]/g, " ");
}

// shared/mmd-shop-stock-reservation.mjs
var TABLES2 = Object.freeze({
  orders: "tblr8lbi2wMuRM1N4",
  orderItems: "tbl37Iprxz4OLL65P",
  inventory: "tblwFgl4et1TOgtNn",
  movements: "tblASifwHdArNKQP2"
});
var ORDER_FIELDS = Object.freeze({
  orderId: "flde515MCoEq08YzU",
  orderStatus: "fldnCO3H5CpJoYmWD",
  paymentStatus: "fldUpDeLdO6D9OUcd",
  notes: "fldWG0u77XQ5W0wpT"
});
var ITEM_FIELDS = Object.freeze({
  order: "fldSVk92UcASTOuOK",
  product: "fld40mHWKpBthoO9T",
  quantity: "fldJkKWMZiVQ3g1a6",
  status: "flddJVVBAjVoyqcpY"
});
var INVENTORY_FIELDS = Object.freeze({
  product: "fldVc73xUxjrfSjHY",
  supplier: "fldrrEXHJeTPKXs0l",
  receivedDate: "fldR9ELxn6t06P7Lb",
  remaining: "fldvjoRuM1mrR6ItQ",
  unitCost: "fldP5LaRWkq0qBJVQ",
  remainingValue: "fldmFhct2jQmIT3gL",
  low: "fldYtzXtBvK3HuqQa",
  status: "fldZW2m1Xq8q0ZH9Z"
});
var MOVEMENT_FIELDS = Object.freeze({
  name: "fldahJshKJkBP8Z7H",
  batch: "fldjF7wcc65dJIxt8",
  product: "fldCRBzBDOsNo3jLM",
  supplier: "fldzf4Hm1bQ9HGb7C",
  type: "fld95ubumrh0GQCgj",
  quantity: "fldRoDWshlUAg8aOy",
  unitCost: "fldqY9wq6NUqnfvFc",
  date: "flddnpCisCrCJhyHM",
  referenceType: "fld6bdKAAa1sOYw0Q",
  referenceId: "flddxY12JXrNsAUpE",
  note: "fldmnXBNlVcDdvkPh"
});
var MMD_SHOP_RESERVATION_SCHEMA = "mmd_shop_reservation_v1";
var MMD_SHOP_RESERVATION_PREFIX = MMD_SHOP_RESERVATION_SCHEMA + "=";
function readMmdShopReservation(notes) {
  const line = String(notes || "").split(/\r?\n/).find((entry) => entry.startsWith(MMD_SHOP_RESERVATION_PREFIX));
  if (!line) return null;
  try {
    return sanitizeReservation(JSON.parse(decodeURIComponent(line.slice(MMD_SHOP_RESERVATION_PREFIX.length))));
  } catch {
    return null;
  }
}
function publicMmdShopReservation(value) {
  const r = sanitizeReservation(value || {});
  return {
    schema: MMD_SHOP_RESERVATION_SCHEMA,
    state: r.state,
    created_at: r.created_at || null,
    expires_at: r.expires_at || null,
    committed_at: r.committed_at || null,
    released_at: r.released_at || null,
    release_reason: r.release_reason || null
  };
}
function sanitizeReservation(value) {
  const state = ["reserved", "payment_review", "committed", "released", "expired"].includes(code2(value?.state)) ? code2(value.state) : "reserved";
  return {
    schema: MMD_SHOP_RESERVATION_SCHEMA,
    order_id: clean8(value?.order_id, 180),
    state,
    created_at: clean8(value?.created_at, 80),
    expires_at: clean8(value?.expires_at, 80),
    committed_at: clean8(value?.committed_at, 80),
    released_at: clean8(value?.released_at, 80),
    release_reason: clean8(value?.release_reason, 180),
    order_record_id: validRecordId(value?.order_record_id),
    payment_review_started_at: clean8(value?.payment_review_started_at, 80),
    payment_review_key: clean8(value?.payment_review_key, 500),
    payment_expiry_synced_at: clean8(value?.payment_expiry_synced_at, 80),
    allocations: Array.isArray(value?.allocations) ? value.allocations.map((item) => ({
      product_id: validRecordId(item?.product_id),
      batch_id: validRecordId(item?.batch_id),
      supplier_ids: linkedIds(item?.supplier_ids),
      quantity: Math.max(0, integer(item?.quantity)),
      unit_cost_thb: Math.max(0, number(item?.unit_cost_thb))
    })).filter((item) => item.product_id && item.batch_id && item.quantity > 0) : []
  };
}
function validRecordId(value) {
  const id = clean8(value, 80);
  return /^rec[A-Za-z0-9]{14}$/.test(id) ? id : "";
}
function linkedIds(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean8(typeof item === "string" ? item : item?.id, 80)).filter((id) => /^rec[A-Za-z0-9]{14}$/.test(id));
}
function code2(value) {
  return clean8(value, 120).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
function integer(value) {
  const n = Number(value);
  return Number.isInteger(n) ? n : 0;
}
function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function clean8(value, max = 5e3) {
  return String(value == null ? "" : value).trim().slice(0, max).replace(/[\u0000-\u001F\u007F]/g, " ");
}

// member-pages-worker/src/line-channel-audiences.js
var CHANNEL_ID_PATTERN = /^[A-Za-z0-9_-]{6,160}$/;
function approvedLineChannelIds(env = {}, { dashboardFirst = false } = {}) {
  const primary = dashboardFirst ? [env.LINE_DASHBOARD_CHANNEL_ID, env.LINE_LOGIN_CHANNEL_ID] : [env.LINE_LOGIN_CHANNEL_ID, env.LINE_DASHBOARD_CHANNEL_ID];
  const values2 = [...primary, env.LINE_BACKUP_CHANNEL_ID].map((value) => String(value || "").trim()).filter((value) => CHANNEL_ID_PATTERN.test(value));
  return [...new Set(values2)].slice(0, 3);
}

// member-pages-worker/src/line-id-token-verification.js
var LINE_VERIFY_URL = "https://api.line.me/oauth2/v2.1/verify";
var VERIFY_TIMEOUT_MS = 5e3;
async function verifyLineIdToken(idToken, env) {
  const channelIds = approvedLineChannelIds(env);
  if (!channelIds.length) return { ok: false, status: 503, code: "LINE_CHANNEL_NOT_CONFIGURED", message: "LINE verification is not configured." };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_VERIFY_TIMEOUT_MS || VERIFY_TIMEOUT_MS));
  try {
    const verifyUrl = env.LINE_ID_TOKEN_VERIFY_URL || LINE_VERIFY_URL;
    let expired = false;
    for (const channelId of channelIds) {
      const verifyInit = {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ id_token: idToken, client_id: channelId }),
        signal: controller.signal
      };
      const response = env.LINE_ID_TOKEN_VERIFIER?.fetch ? await env.LINE_ID_TOKEN_VERIFIER.fetch(new Request(verifyUrl, verifyInit)) : await fetch(verifyUrl, verifyInit);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || typeof payload !== "object") {
        if (response.status === 400 && payload?.error === "invalid_request" && payload?.error_description === "IdToken expired.") expired = true;
        continue;
      }
      const sub = String(payload.sub || "").trim();
      const aud = String(payload.aud || "").trim();
      const exp = Number(payload.exp || 0);
      if (sub && aud === channelId && Number.isFinite(exp) && exp * 1e3 > Date.now()) return { ok: true, sub };
      if (sub && aud === channelId && Number.isFinite(exp) && exp > 0 && exp * 1e3 <= Date.now()) expired = true;
    }
    if (expired) return { ok: false, status: 401, code: "LINE_ID_TOKEN_EXPIRED", message: "LINE identity verification expired." };
    return { ok: false, status: 401, code: "LINE_ID_TOKEN_INVALID", message: "LINE identity verification failed." };
  } catch (error) {
    if (error?.name === "AbortError") return { ok: false, status: 504, code: "LINE_VERIFY_TIMEOUT", message: "LINE identity verification timed out." };
    return { ok: false, status: 502, code: "LINE_VERIFY_FAILED", message: "LINE identity verification failed." };
  } finally {
    clearTimeout(timeout);
  }
}

// member-pages-worker/src/liff-start-diagnostics.js
function createStartDiagnostics({ emit = (value) => console.info(value), now = Date.now, kv, ctx, requestRef } = {}) {
  const stages = /* @__PURE__ */ new Set(["verify_token", "resolve_member", "pending_identity", "issue_session", "persist_gateway", "save_session", "remembered_login", "safe_view"]);
  const started = now();
  const ref = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestRef || "") ? requestRef : crypto.randomUUID();
  let sequence = 0;
  const elapsed = (at) => Math.min(3e5, Math.max(0, Math.round(now() - at)));
  const log = (stage, outcome, duration_ms, status2) => {
    const row = { event: "liff_start_timing", ref, stage, outcome, duration_ms, ...Number.isInteger(status2) && status2 >= 100 && status2 <= 599 ? { status: status2 } : {} };
    try {
      emit({ ...row });
    } catch {
    }
    if (sequence >= 24 || typeof kv?.put !== "function" || typeof ctx?.waitUntil !== "function") return;
    const index = sequence++;
    const observed_at = now();
    try {
      ctx.waitUntil(Promise.resolve().then(() => kv.put(
        `liff_start_timing:${started}:${ref}:${index}`,
        JSON.stringify({ ...row, observed_at }),
        { expirationTtl: 60 * 60 * 48 }
      )).catch(() => {
      }));
    } catch {
    }
  };
  return {
    async step(stage, operation) {
      if (!stages.has(stage)) throw new Error("invalid_diagnostic_stage");
      const at = now();
      log(stage, "begin", 0);
      try {
        const value = await operation();
        log(stage, "returned", elapsed(at));
        return value;
      } catch (error) {
        log(stage, "threw", elapsed(at));
        throw error;
      }
    },
    disconnected() {
      log("request", "aborted", elapsed(started));
    },
    complete(status2) {
      log("request", "complete", elapsed(started), status2);
    },
    failed() {
      log("request", "threw", elapsed(started));
    }
  };
}

// member-pages-worker/src/liff-request-reference.js
var SERVER_REFERENCE = /* @__PURE__ */ Symbol("liff-server-diagnostic-reference");
async function allowed401Reason(response) {
  if (response.status !== 401 || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") || "")) return "";
  let reader, timer;
  try {
    reader = response.clone().body?.getReader();
    if (!reader) return "";
    const read = async () => {
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4096) return "";
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      const code4 = JSON.parse(new TextDecoder().decode(bytes))?.error?.code;
      return code4 === "LIFF_SESSION_REQUIRED" || code4 === "LIFF_SESSION_INVALID" ? code4 : "";
    };
    return await Promise.race([read(), new Promise((resolve) => {
      timer = setTimeout(() => resolve(""), 100);
    })]);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
    try {
      reader?.cancel().catch(() => {
      });
    } catch {
    }
  }
}
async function withRequestReference(request, env, ctx, operation, run) {
  if (!["start", "profile"].includes(operation)) return run();
  if (env?.[SERVER_REFERENCE]) return run(env[SERVER_REFERENCE]);
  const valid = (value) => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const flow = request.headers.get("x-mmd-diag-flow");
  const retry = request.headers.get("x-mmd-diag-retry-of");
  const ref = crypto.randomUUID(), started = Date.now();
  const record = (outcome, status2, reason = "") => {
    const row = {
      event: "liff_request_reference",
      request_ref: ref,
      operation,
      outcome,
      observed_at: Date.now(),
      duration_ms: Math.min(3e5, Math.max(0, Date.now() - started)),
      ...valid(flow) ? { client_flow_ref: flow, correlation_authority: "untrusted_client_reference" } : {},
      ...operation === "profile" && valid(flow) && valid(retry) ? { client_retry_of: retry } : {},
      ...Number.isInteger(status2) ? { status: status2 } : {},
      ...reason ? { reason_code: reason } : {}
    };
    try {
      console.info(row);
    } catch {
    }
    if (typeof ctx?.waitUntil === "function" && typeof env?.LIFF_IDENTITY_KV?.put === "function") {
      try {
        ctx.waitUntil(Promise.resolve().then(() => env.LIFF_IDENTITY_KV.put(
          `liff_request_reference:${started}:${ref}:${outcome}`,
          JSON.stringify(row),
          { expirationTtl: 172800 }
        )).catch(() => {
        }));
      } catch {
      }
    }
  };
  record("begin");
  try {
    const response = await run(ref);
    record("complete", response.status, await allowed401Reason(response));
    const result = new Response(response.body, response);
    result.headers.set("x-mmd-diag-request", ref);
    return result;
  } catch (error) {
    record("threw");
    throw error;
  }
}

// member-pages-worker/src/liff-identity-foundation.js
var WORKER2 = "member-pages-worker";
var VERSION2 = "20260828-care-back-benefits-wallet";
var SESSION_TTL_SECONDS = 30 * 60;
var HALL_TOKEN_TTL_SECONDS = 5 * 60;
var MEMBER_RESOLVER_TIMEOUT_MS = 12e3;
var SESSION_COOKIE = "__Host-mmd_liff_session";
var REMEMBERED_LOGIN_COOKIE = "__Host-mmd_liff_remember";
var REMEMBERED_LOGIN_TTL_SECONDS = 30 * 24 * 60 * 60;
var MEMBER_RESOLVER_PATH = "/__internal/member-status/resolve";
var MEMBER_PROFILE_RESOLVER_PATH = "/__internal/member-profile/read";
var MEMBER_RESOLVER_PURPOSE = "liff_identity_resolution";
var MEMBER_PROFILE_RESOLVER_PURPOSE = "liff_member_profile_read";
var MEMBER_RESOLVER_SECRET_HEADER = "x-mmd-member-resolver-secret";
var PAYMENT_BINDING_STATUS = "contract_unavailable";
var CANONICAL_MEMBER_ROUTE2 = "/sigil/member/membership";
var MEMBER_LIFF_ID2 = "2010862595-yT4DCEMc";
var MEMBERSHIP_SIGNUP_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID2}/?intent=signup&view=signup`;
var MEMBERSHIP_RENEW_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID2}/?intent=renew&view=package`;
var MEMBER_DASHBOARD_URL = `https://miniapp.line.me/${MEMBER_LIFF_ID2}/?intent=status&view=overview`;
var MMD_SHOP_MEMBER_CONTEXT_PATH = "/__internal/mmd-shop/member-context";
var MMD_SHOP_ORDERS_PATHS = /* @__PURE__ */ new Set(["/member/api/shop/orders", "/member/api/shop/orders/"]);
var SHOP_AIRTABLE_API = "https://api.airtable.com/v0";
var SHOP_TABLES = Object.freeze({
  customers: "tbllkfCySeL9fSfZw",
  orders: "tblr8lbi2wMuRM1N4",
  orderItems: "tbl37Iprxz4OLL65P"
});
var SHOP_CUSTOMER_FIELDS = Object.freeze({
  memberId: "fldCjBe9gqIq6y7rR",
  lineUserId: "fldhL0PHPwrkT8X3p"
});
var SHOP_ORDER_FIELDS = Object.freeze({
  orderId: "flde515MCoEq08YzU",
  customer: "fldAY7M0IjvQiWdhH",
  orderDate: "fld7NNIA2kYNQNekl",
  orderStatus: "fldnCO3H5CpJoYmWD",
  paymentStatus: "fldUpDeLdO6D9OUcd",
  total: "fldYIwMzRJdKdznkY",
  notes: "fldWG0u77XQ5W0wpT"
});
var SHOP_ITEM_FIELDS = Object.freeze({
  name: "fldLR9aIu2m6DTr2e",
  order: "fldSVk92UcASTOuOK",
  quantity: "fldJkKWMZiVQ3g1a6",
  price: "fldm746RgAwIbXYL7",
  lineTotal: "fldr7KTPoSbnblo5I",
  status: "flddJVVBAjVoyqcpY"
});
var LEGACY_IDENTIFY_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/identify", "/member/api/liff/identify/"]);
var START_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/start", "/member/api/liff/start/"]);
var LOGOUT_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/logout", "/member/api/liff/logout/"]);
var INTENT_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/intent", "/member/api/liff/intent/"]);
var AUDIENCE_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/audience", "/member/api/liff/audience/"]);
var PACKAGE_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/package", "/member/api/liff/package/"]);
var PAYMENT_INTENT_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/payment-intent", "/member/api/liff/payment-intent/"]);
var STATUS_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/status", "/member/api/liff/status/"]);
var PROFILE_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/profile", "/member/api/liff/profile/"]);
var MEMBERSHIP_ROUTE_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/membership-route", "/member/api/liff/membership-route/"]);
var DASHBOARD_PATHS = /* @__PURE__ */ new Set(["/api/member/dashboard", "/api/member/dashboard/"]);
var MMS_CATALOG_PATHS = /* @__PURE__ */ new Set(["/member/api/mms/catalog", "/member/api/mms/catalog/", "/member/api/liff/mms/catalog", "/member/api/liff/mms/catalog/"]);
var MMS_MATCH_PATHS = /* @__PURE__ */ new Set(["/member/api/mms/match", "/member/api/mms/match/", "/member/api/liff/mms/match", "/member/api/liff/mms/match/"]);
var MMS_PREBOOKING_PATHS = /* @__PURE__ */ new Set(["/member/api/mms/prebookings", "/member/api/mms/prebookings/", "/member/api/liff/mms/prebookings", "/member/api/liff/mms/prebookings/"]);
var MMS_HISTORY_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/mms/history", "/member/api/liff/mms/history/"]);
var CARE_BACK_CLAIM_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/care-back/claim", "/member/api/liff/care-back/claim/"]);
var CARE_BACK_STATE_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/care-back/state", "/member/api/liff/care-back/state/"]);
var CARE_BACK_WALLET_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/care-back/wallet", "/member/api/liff/care-back/wallet/"]);
var CARE_BACK_WISH_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/care-back/wish", "/member/api/liff/care-back/wish/"]);
var CLOSED_LEGACY_CARE_BACK_WISH_PATHS = /* @__PURE__ */ new Set(["/api/care-back-wish", "/api/care-back-wish/"]);
var HALL_TOKEN_PATHS = /* @__PURE__ */ new Set(["/member/api/liff/hall-token", "/member/api/liff/hall-token/"]);
var APPROVED_ORIGINS = /* @__PURE__ */ new Set([
  "https://mmdbkk.com",
  "https://www.mmdbkk.com",
  "https://mmdprive.webflow.io",
  "https://mmdprive.com"
]);
var LIFF_INTENTS2 = /* @__PURE__ */ new Set(["signup", "renew", "status", "promo", "hall", "continue_payment", "mms_booking", "unknown"]);
var HALL_AUDIENCES2 = /* @__PURE__ */ new Set(["female_view", "lgbt_view", "manual_review", "unknown"]);
var START_BODY_KEYS = /* @__PURE__ */ new Set(["id_token", "line_id_token", "intent", "liff_intent", "promo_code", "campaign"]);
var INTENT_BODY_KEYS = /* @__PURE__ */ new Set(["intent", "liff_intent"]);
var AUDIENCE_BODY_KEYS = /* @__PURE__ */ new Set(["hall_audience_context"]);
var PACKAGE_BODY_KEYS = /* @__PURE__ */ new Set(["requested_package_code", "promo_code"]);
var PAYMENT_INTENT_BODY_KEYS = /* @__PURE__ */ new Set(["package_code", "payment_stage"]);
var HALL_BODY_KEYS = /* @__PURE__ */ new Set();
var CARE_BACK_BODY_KEYS = /* @__PURE__ */ new Set();
var CARE_BACK_WISH_BODY_KEYS = /* @__PURE__ */ new Set(["wish_text", "wish_option", "request_id"]);
var CARE_BACK_CAMPAIGN = "care_back";
var BROWSER_IDENTITY_FIELDS = [
  "line_user_id",
  "lineUserId",
  "line_id",
  "line_display_name",
  "lineDisplayName",
  "line_picture_url",
  "linePictureUrl",
  "sub",
  "profile",
  "line_profile",
  "user",
  "member_id",
  "member_ref",
  "mmd_member_id",
  "tier",
  "points",
  "status",
  "membership_status",
  "payment_status",
  "private_access",
  "entitlements",
  "source_channel",
  "entry_token_hash",
  "liff_session_id",
  "amount",
  "amount_thb"
];
var liff_identity_foundation_default = {
  async fetch(request, env = {}, ctx) {
    const path = normalizePath(new URL(request.url).pathname);
    if (path === MMD_SHOP_MEMBER_CONTEXT_PATH) {
      return handleMmdShopMemberContext(request, env);
    }
    if (MMD_SHOP_ORDERS_PATHS.has(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request, env) ? new Response(null, { status: 204, headers: apiHeaders2("GET,OPTIONS") }) : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else {
        response = await handleMmdShopOrders(request, env);
      }
      return withLiffCors(request, response, env);
    }
    if (isMmsMemberPrefix(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request, env) ? new Response(null, { status: 204, headers: apiHeaders2("POST,GET,OPTIONS") }) : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else if (MMS_CATALOG_PATHS.has(path)) {
        response = await handleMmsCatalog(request, env);
      } else if (MMS_MATCH_PATHS.has(path)) {
        response = await handleMmsMatch(request, env);
      } else if (MMS_PREBOOKING_PATHS.has(path)) {
        response = await handleMmsPrebooking(request, env);
      } else if (MMS_HISTORY_PATHS.has(path)) {
        response = await handleMmsCustomerHistory(request, env);
      } else {
        response = json({ ok: false, error: { code: "MMS_ROUTE_NOT_FOUND", message: "Unknown MMS member route." } }, 404);
      }
      return withLiffCors(request, response, env);
    }
    if (isLiffPrefix(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request) ? new Response(null, { status: 204, headers: apiHeaders2("POST,GET,OPTIONS") }) : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else if (LEGACY_IDENTIFY_PATHS.has(path)) {
        response = json({ ok: false, error: { code: "LEGACY_LIFF_IDENTITY_DISABLED", message: "Use the server-verified LIFF identity flow." } }, 410);
      } else if (LOGOUT_PATHS.has(path)) {
        response = await handleLogout(request, env);
      } else if (START_PATHS.has(path)) {
        response = await withRequestReference(request, env, ctx, "start", (ref) => handleStart(request, env, ctx, ref));
      } else if (INTENT_PATHS.has(path)) {
        response = await handleIntent(request, env);
      } else if (AUDIENCE_PATHS.has(path)) {
        response = await handleAudience(request, env);
      } else if (PACKAGE_PATHS.has(path)) {
        response = await handlePackage(request, env);
      } else if (PAYMENT_INTENT_PATHS.has(path)) {
        response = await handlePaymentIntent(request, env);
      } else if (STATUS_PATHS.has(path)) {
        response = await handleStatus(request, env);
      } else if (PROFILE_PATHS.has(path)) {
        response = await withRequestReference(request, env, ctx, "profile", () => handleMemberProfile(request, env));
      } else if (MEMBERSHIP_ROUTE_PATHS.has(path)) {
        response = await handleMembershipRoute(request, env);
      } else if (CARE_BACK_CLAIM_PATHS.has(path)) {
        response = await handleCareBackClaim(request, env);
      } else if (CARE_BACK_STATE_PATHS.has(path)) {
        response = await handleCareBackState(request, env);
      } else if (CARE_BACK_WALLET_PATHS.has(path)) {
        response = await handleCareBackWallet(request, env);
      } else if (CARE_BACK_WISH_PATHS.has(path)) {
        response = await handleCareBackWish(request, env);
      } else if (HALL_TOKEN_PATHS.has(path)) {
        response = await handleHallToken(request, env);
      } else {
        response = json({ ok: false, error: { code: "LIFF_ROUTE_NOT_FOUND", message: "Unknown LIFF identity route." } }, 404);
      }
      return withLiffCors(request, response, env);
    }
    if (DASHBOARD_PATHS.has(path)) {
      let response;
      if (request.method === "OPTIONS") {
        response = isApprovedOrigin(request) ? new Response(null, { status: 204, headers: apiHeaders2("GET,OPTIONS") }) : json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
      } else {
        response = await handleMemberDashboard(request, env);
      }
      return withLiffCors(request, response, env);
    }
    if (CLOSED_LEGACY_CARE_BACK_WISH_PATHS.has(path)) {
      return json({ ok: false, error: { code: "NOT_FOUND", message: "Not found." } }, 404);
    }
    return legacy_member_pages_default.fetch(request, env, ctx);
  }
};
async function handleMmdShopMemberContext(request, env = {}) {
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return json({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  }
  if (url.hostname !== "member-pages.internal" || normalizePath(url.pathname) !== MMD_SHOP_MEMBER_CONTEXT_PATH) {
    return json({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  }
  if (request.method !== "GET") return methodNotAllowed("GET");
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateSession(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return json({ ok: false, error: { code: "MEMBER_REQUIRED" } }, 403);
  }
  const membershipStatus = String(auth.session.member_profile?.membership_status || "").trim().toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(membershipStatus)) {
    return json({ ok: false, error: { code: "MEMBER_REVIEW_REQUIRED" } }, 403);
  }
  return json({
    ok: true,
    authority: "member-pages-worker",
    schema: "mmd_shop_member_context_v1",
    member_id: String(auth.session.member_id).trim().slice(0, 180),
    line_user_id: String(auth.session.line_user_id || "").trim().slice(0, 220) || null
  }, 200);
}
async function handleMmdShopOrders(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (new URL(request.url).search) return browserIdentityRejected();
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return shopCommitJson(env, auth, { ok: false, error: { code: "MEMBER_REQUIRED" } }, 403);
  }
  const membershipStatus = String(auth.session.member_profile?.membership_status || "").trim().toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(membershipStatus)) {
    return shopCommitJson(env, auth, { ok: false, error: { code: "MEMBER_REVIEW_REQUIRED" } }, 403);
  }
  try {
    const memberId = String(auth.session.member_id).trim();
    const lineUserId = String(auth.session.line_user_id || "").trim();
    const customers = await shopAirtableList(env, SHOP_TABLES.customers, Object.values(SHOP_CUSTOMER_FIELDS));
    const customerIds = new Set(
      customers.filter((record) => {
        const fields = record?.fields || {};
        const byMember = String(fields[SHOP_CUSTOMER_FIELDS.memberId] || "").trim() === memberId;
        const byLine = lineUserId && String(fields[SHOP_CUSTOMER_FIELDS.lineUserId] || "").trim() === lineUserId;
        return byMember || byLine;
      }).map((record) => record.id).filter(Boolean)
    );
    if (!customerIds.size) {
      return shopCommitJson(env, auth, {
        ok: true,
        authority: "member-pages-worker",
        schema: "my_mmd_shop_orders_v1",
        orders: [],
        ownership: "server_member_or_line_identity"
      }, 200);
    }
    const orders = (await shopAirtableList(env, SHOP_TABLES.orders, Object.values(SHOP_ORDER_FIELDS))).filter((record) => {
      const linked = Array.isArray(record?.fields?.[SHOP_ORDER_FIELDS.customer]) ? record.fields[SHOP_ORDER_FIELDS.customer] : [];
      return linked.some((id) => customerIds.has(id));
    }).sort((a, b) => String(b?.fields?.[SHOP_ORDER_FIELDS.orderDate] || "").localeCompare(String(a?.fields?.[SHOP_ORDER_FIELDS.orderDate] || ""))).slice(0, 50);
    const orderRecordIds = new Set(orders.map((record) => record.id));
    const items = (await shopAirtableList(env, SHOP_TABLES.orderItems, Object.values(SHOP_ITEM_FIELDS))).filter((record) => {
      const linked = Array.isArray(record?.fields?.[SHOP_ITEM_FIELDS.order]) ? record.fields[SHOP_ITEM_FIELDS.order] : [];
      return linked.some((id) => orderRecordIds.has(id));
    });
    const itemsByOrder = /* @__PURE__ */ new Map();
    for (const item of items) {
      const linked = Array.isArray(item?.fields?.[SHOP_ITEM_FIELDS.order]) ? item.fields[SHOP_ITEM_FIELDS.order] : [];
      for (const orderRecordId of linked) {
        if (!orderRecordIds.has(orderRecordId)) continue;
        const list4 = itemsByOrder.get(orderRecordId) || [];
        list4.push(safeMemberShopItem(item));
        itemsByOrder.set(orderRecordId, list4);
      }
    }
    const output = [];
    for (const order of orders) {
      const fields = order.fields || {};
      const orderId = String(fields[SHOP_ORDER_FIELDS.orderId] || "").trim().slice(0, 180);
      const total = shopNumberOrNull(fields[SHOP_ORDER_FIELDS.total]);
      const token7 = orderId && total > 0 ? await mintMemberShopToken(env, orderId, total) : "";
      const orderStatus = shopCode(fields[SHOP_ORDER_FIELDS.orderStatus]) || "draft";
      const paymentStatus = shopCode(fields[SHOP_ORDER_FIELDS.paymentStatus]) || "pending";
      const fulfillment = readMmdShopFulfillment(fields[SHOP_ORDER_FIELDS.notes]);
      const reservation = readMmdShopReservation(fields[SHOP_ORDER_FIELDS.notes]);
      const fulfillmentState = fulfillmentStateFromOrder(orderStatus, paymentStatus, fulfillment?.state);
      output.push({
        order_id: orderId,
        order_date: String(fields[SHOP_ORDER_FIELDS.orderDate] || "").trim().slice(0, 40) || null,
        order_status: orderStatus,
        payment_status: paymentStatus,
        total_thb: total,
        items: itemsByOrder.get(order.id) || [],
        fulfillment: fulfillment ? publicMmdShopFulfillment({ ...fulfillment, state: fulfillmentState }) : { schema: "mmd_shop_fulfillment_v1", state: fulfillmentState },
        reservation: reservation ? publicMmdShopReservation(reservation) : null,
        status_url: token7 ? `/mmd-shop/order?t=${encodeURIComponent(token7)}` : null,
        payment_url: token7 ? `/pay/checkout?t=${encodeURIComponent(token7)}` : null
      });
    }
    return shopCommitJson(env, auth, {
      ok: true,
      authority: "member-pages-worker",
      schema: "my_mmd_shop_orders_v1",
      ownership: "server_member_or_line_identity",
      orders: output
    }, 200);
  } catch (error) {
    console.warn({ event: "my_mmd_shop_orders_failed", reason: String(error?.message || "unavailable").slice(0, 100) });
    return shopCommitJson(env, auth, { ok: false, error: { code: "SHOP_ORDERS_UNAVAILABLE" } }, 503);
  }
}
async function shopCommitJson(env, auth, payload, status2) {
  try {
    await commitRotatedSession(env, auth);
  } catch {
    return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  }
  return json(payload, status2, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function shopAirtableList(env, tableId, fieldIds) {
  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  if (!apiKey || !baseId) throw new Error("shop_airtable_not_configured");
  const records = [];
  let offset = "";
  let pages = 0;
  do {
    const url = new URL(`${SHOP_AIRTABLE_API}/${encodeURIComponent(baseId)}/${encodeURIComponent(tableId)}`);
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("returnFieldsByFieldId", "true");
    for (const fieldId of fieldIds) url.searchParams.append("fields[]", fieldId);
    if (offset) url.searchParams.set("offset", offset);
    const response = await fetch(url.toString(), {
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`shop_airtable_${response.status}`);
    records.push(...Array.isArray(payload.records) ? payload.records : []);
    offset = String(payload.offset || "");
    pages += 1;
  } while (offset && pages < 20);
  return records;
}
async function mintMemberShopToken(env, orderId, total) {
  if (!env.PAYMENTS_WORKER?.fetch) return "";
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request("https://payments.internal/v1/pay/shop-intent", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ order_id: orderId, session_id: orderId, payment_stage: "shop", amount: total })
    }));
    const payload = await response.json().catch(() => ({}));
    return response.ok && payload?.ok === true ? String(payload.customer_t || "").trim().slice(0, 12e3) : "";
  } catch {
    return "";
  }
}
function safeMemberShopItem(record) {
  const fields = record?.fields || {};
  return {
    item_name: String(fields[SHOP_ITEM_FIELDS.name] || "MMD Shop Item").trim().slice(0, 240),
    quantity: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.quantity]) || 0,
    unit_price_thb: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.price]),
    line_total_thb: shopNumberOrNull(fields[SHOP_ITEM_FIELDS.lineTotal]),
    status: shopCode(fields[SHOP_ITEM_FIELDS.status]) || "draft"
  };
}
function shopNumberOrNull(value) {
  if (value === null || value === void 0 || value === "") return null;
  const number2 = Number(value);
  return Number.isFinite(number2) ? number2 : null;
}
function shopCode(value) {
  return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}
async function handleMmsCatalog(request, env) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  return forwardMmsResponse(await callMmsService(env, "/mms/api/catalog", { method: "GET" }));
}
async function handleMmsMatch(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const allowed = /* @__PURE__ */ new Set(["recipient_gender", "zone", "skills"]);
  if (hasUnexpectedKeys(parsed.body, allowed) || hasBrowserIdentityClaims(parsed.body)) return browserIdentityRejected();
  const auth = await authenticateMmsMember(request, env);
  if (!auth.ok) return auth.response;
  const upstream = await callMmsService(env, "/mms/api/therapists/match", {
    method: "POST",
    body: parsed.body
  });
  return commitMmsResponse(env, auth, upstream);
}
async function handleMmsPrebooking(request, env) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const allowed = /* @__PURE__ */ new Set([
    "idempotency_key",
    "recipient_gender",
    "zone",
    "service_date",
    "service_time",
    "duration_minutes",
    "skills",
    "requested_therapist_ids",
    "note",
    "language"
  ]);
  if (hasUnexpectedKeys(parsed.body, allowed) || hasBrowserIdentityClaims(parsed.body)) return browserIdentityRejected();
  const auth = await authenticateMmsMember(request, env);
  if (!auth.ok) return auth.response;
  const upstream = await callMmsService(env, "/mms/api/prebookings", {
    method: "POST",
    body: { ...parsed.body, member_ref: auth.session.member_id }
  });
  return commitMmsResponse(env, auth, upstream);
}
async function authenticateMmsMember(request, env) {
  if (!env.LIFF_IDENTITY_KV || !env.LIFF_SESSION_SECRET) {
    return { ok: false, response: unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED") };
  }
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth;
  if (!auth.session.member_exists || !auth.session.member_id) {
    return {
      ok: false,
      response: await saveRotatedError(env, auth, "MMS_MEMBER_REQUIRED", "Verified MMD membership is required.", 403)
    };
  }
  return auth;
}
async function callMmsService(env, path, options = {}) {
  if (!env.MMS_WORKER?.fetch) {
    return { ok: false, status: 503, payload: { ok: false, error: { code: "MMS_UPSTREAM_NOT_CONFIGURED", message: "MMS service is temporarily unavailable." } } };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8e3);
  try {
    const headers2 = new Headers({ accept: "application/json" });
    const init = { method: options.method || "GET", headers: headers2, signal: controller.signal };
    if (options.body) {
      headers2.set("content-type", "application/json");
      init.body = JSON.stringify(options.body);
    }
    const response = await env.MMS_WORKER.fetch(new Request(`https://mms.internal${path}`, init));
    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, status: 502, payload: { ok: false, error: { code: "MMS_UPSTREAM_INVALID", message: "MMS service returned an invalid response." } } };
    }
    return { ok: response.ok && payload.ok === true, status: response.status, payload };
  } catch (error) {
    return {
      ok: false,
      status: error?.name === "AbortError" ? 504 : 502,
      payload: { ok: false, error: { code: error?.name === "AbortError" ? "MMS_UPSTREAM_TIMEOUT" : "MMS_UPSTREAM_UNAVAILABLE", message: "MMS service is temporarily unavailable." } }
    };
  } finally {
    clearTimeout(timeout);
  }
}
async function commitMmsResponse(env, auth, upstream) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return forwardMmsResponse(upstream, [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]);
}
function forwardMmsResponse(upstream, cookies = []) {
  const status2 = Number.isInteger(upstream?.status) && upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 502;
  const payload = upstream?.payload && typeof upstream.payload === "object" ? upstream.payload : { ok: false, error: { code: "MMS_UPSTREAM_INVALID", message: "MMS service returned an invalid response." } };
  return json(payload, status2, { cookies });
}
async function handleStart(request, env = {}, ctx, requestRef) {
  const diagnostic = createStartDiagnostics({ kv: env.LIFF_IDENTITY_KV, ctx, requestRef });
  const aborted = () => diagnostic.disconnected();
  request.signal.addEventListener("abort", aborted, { once: true });
  if (request.signal.aborted) aborted();
  try {
    const response = await handleStartTimed(request, env, diagnostic);
    diagnostic.complete(response.status);
    return response;
  } catch (error) {
    diagnostic.failed();
    throw error;
  } finally {
    request.signal.removeEventListener("abort", aborted);
  }
}
async function handleStartTimed(request, env, diagnostic) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, START_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const idToken = singleIdToken(body);
  if (!idToken) return json({ ok: false, error: { code: "ID_TOKEN_REQUIRED", message: "id_token is required" } }, 400);
  const verified = await diagnostic.step("verify_token", () => verifyLineIdToken(idToken, env));
  if (!verified.ok) return json({ ok: false, error: { code: verified.code, message: verified.message } }, verified.status);
  const identityKey = await keyedDigest(env, `identity:${verified.sub}`);
  const memberState = await diagnostic.step("resolve_member", () => resolveMemberIdentity(env, verified.sub));
  if (!memberState.ok) {
    return json({ ok: false, error: { code: "MEMBER_RESOLUTION_FAILED", message: "Member identity could not be resolved safely." } }, 503);
  }
  const pending = memberState.exists ? null : await diagnostic.step("pending_identity", () => getOrCreatePendingIdentity(env, identityKey));
  const intent = normalizeIntent(body.intent);
  const liffIntent = normalizeLiffIntent(body.liff_intent ?? body.intent);
  const continuity = cleanContinuity(new URL(request.url).searchParams.get("t"));
  const session = await diagnostic.step("issue_session", () => issueSession(env, {
    line_user_id: verified.sub,
    verified_at: (/* @__PURE__ */ new Date()).toISOString(),
    renewal_flow_status: "identity_linked",
    identity_key: identityKey,
    member_exists: memberState.exists,
    ...!memberState.exists && memberState.review ? { identity_recovery_state: "review_required" } : {},
    member_id: memberState.member_id || null,
    member_profile: memberState.profile || null,
    pending_identity_id: pending?.pending_identity_id || null,
    intent,
    liff_intent: liffIntent,
    source_channel: "line_liff",
    language: "th",
    hype_decision_status: liffIntent === "unknown" ? "asking_intent" : "not_started",
    hall_audience_context: "unknown",
    model_visibility_mode: "hold_until_selected",
    pricing_lane: "unknown",
    promo_code: normalizePromoCode(body.promo_code),
    promotion_campaign: normalizeCampaign(body.campaign),
    route_after_liff: null,
    next_screen_key: liffIntent === "unknown" ? "start_intent" : nextScreenForIntent(liffIntent, memberState.exists),
    continuity,
    recovery_binding: intent === "signup" || liffIntent === "signup" || liffIntent === "status" && !memberState.exists ? randomToken(24) : null
  }));
  let remembered;
  try {
    await diagnostic.step("persist_gateway", () => persistGatewayStart(env, gatewayStore, session.session));
    await diagnostic.step("save_session", () => saveSession(env, session.hash, session.session, SESSION_TTL_SECONDS));
    remembered = await diagnostic.step("remembered_login", () => issueOrReuseRememberedLogin(request, env, session.session));
  } catch (error) {
    await env.LIFF_IDENTITY_KV.delete(`liff:session:${session.hash}`);
    return error instanceof RememberedLoginStorageError ? unavailable2("REMEMBERED_LOGIN_STORAGE_UNAVAILABLE") : gatewayStorageFailure(error);
  }
  const cookies = [sessionCookie(session.token, SESSION_TTL_SECONDS)];
  if (remembered) cookies.push(rememberedLoginCookie(remembered.token, remembered.expires_at));
  const data = await diagnostic.step("safe_view", () => safeSessionView(gatewayStore, session.session));
  if (liffIntent === "status" && request.headers.get("x-mmd-home-check") === "start") {
    data.home_check = await keyedDigest(env, "home-check:" + session.session.session_id);
    if (memberState.review && !memberState.exists) data.review_required = true;
  }
  return json({ ok: true, data }, 200, { cookies });
}
async function handleIntent(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, INTENT_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  auth.session.intent = normalizeIntent(body.intent);
  const nextLiffIntent = normalizeLiffIntent(body.liff_intent ?? body.intent);
  if (nextLiffIntent !== auth.session.liff_intent) {
    invalidatePackageSelection(auth.session);
    applyGatewayIntent(auth.session, nextLiffIntent);
  }
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function handleAudience(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, AUDIENCE_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const audience = normalizeAudience(body.hall_audience_context);
  if (!audience) return json({ ok: false, error: { code: "INVALID_AUDIENCE_CONTEXT", message: "A valid audience selection is required." } }, 400);
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  try {
    const previousContext = packageContextForSession(auth.session);
    if (audience === "female_view" || audience === "lgbt_view") {
      if (await gatewayStore.hasHallAudienceInventory(audience)) applyAudience(auth.session, audience);
      else applyManualReview(auth.session);
    } else if (audience === "manual_review") {
      applyManualReview(auth.session);
    } else {
      applyUnknownAudience(auth.session);
    }
    if (!samePackageContext(previousContext, packageContextForSession(auth.session))) {
      invalidatePackageSelection(auth.session);
    }
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function handlePackage(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, PACKAGE_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const requestedPackage = normalizePackageCode2(body.requested_package_code);
  if (!requestedPackage) return json({ ok: false, error: { code: "PACKAGE_REQUIRED", message: "A package selection is required." } }, 400);
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  if (Object.prototype.hasOwnProperty.call(body, "promo_code")) {
    const promoCode = normalizePromoCode(body.promo_code);
    if (promoCode !== auth.session.promo_code) {
      auth.session.promo_code = promoCode;
      invalidatePackageSelection(auth.session);
    }
  }
  if (auth.session.hype_decision_status === "manual_review" || requiresAudience(auth.session.liff_intent) && auth.session.hall_audience_context === "unknown" && !isPrivateSignupPackage(auth.session, requestedPackage)) {
    return saveRotatedError(env, auth, "PACKAGE_NOT_READY", "Choose the appropriate route first.", 409);
  }
  let packageRule;
  try {
    packageRule = await gatewayStore.resolvePackage(requestedPackage, isPrivateSignupPackage(auth.session, requestedPackage) ? "signup" : "renew");
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  if (!packageRule || !isPackageAllowedForSession(packageRule, auth.session)) {
    return saveRotatedError(env, auth, "PACKAGE_NOT_AVAILABLE", "This package is not available for the current route.", 409);
  }
  if (packageRule.requires_manual_review) {
    invalidatePackageSelection(auth.session);
    applyManualReview(auth.session);
  } else {
    auth.session.pricing_lane = packageRule.pricing_lane;
    auth.session.hype_decision_status = "decided";
    auth.session.selected_package = selectedPackageForSession(packageRule, auth.session);
    auth.session.payment_intent_session_id = null;
    auth.session.payment_binding_status = null;
    auth.session.route_after_liff = "/member/payments";
    auth.session.next_screen_key = "payment_start";
  }
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const data = await safeSessionView(gatewayStore, auth.session);
  if (!packageRule.requires_manual_review) data.payment_summary = safePaymentSummary(packageRule);
  return json({ ok: true, data }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function handlePaymentIntent(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, PAYMENT_INTENT_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const packageCode = normalizePackageCode2(body.package_code);
  if (!packageCode || !normalizePaymentStage(body.payment_stage)) return json({ ok: false, error: { code: "PAYMENT_INTENT_INVALID", message: "A selected package and payment stage are required." } }, 400);
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (requiresMemberLookupForProtectedFlow(auth.session)) return saveMemberLookupRequired(env, gatewayStore, auth);
  if (isStatusOnlyFlow(auth.session)) return saveStatusFlowOnly(env, gatewayStore, auth);
  const selected = auth.session.selected_package;
  if (!selected || selected.package_code !== packageCode || auth.session.hype_decision_status === "manual_review") {
    return saveRotatedError(env, auth, "PAYMENT_INTENT_NOT_READY", "Select an eligible package first.", 409);
  }
  try {
    const currentPackage = await gatewayStore.resolvePackage(selected.package_code, isPrivateSignupPackage(auth.session, selected.package_code) ? "signup" : "renew");
    if (!currentPackage || !isPackageAllowedForSession(currentPackage, auth.session) || !isSelectedPackageCurrent(selected, currentPackage, auth.session)) {
      return saveRotatedError(env, auth, "PAYMENT_INTENT_STALE_PACKAGE", "Select an eligible package first.", 409);
    }
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  auth.session.payment_intent_session_id = null;
  auth.session.payment_binding_status = PAYMENT_BINDING_STATUS;
  auth.session.route_after_liff = null;
  auth.session.next_screen_key = "payment_unavailable";
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "PAYMENT_TOKEN_CONTRACT_UNAVAILABLE",
    "Payment setup is not available yet.",
    503
  );
}
async function handleStatus(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  await refreshStaleMemberSession(env, auth.session);
  auth.session.next_screen_key = "status_result";
  auth.session.route_after_liff = null;
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({ ok: true, data: await safeSessionView(gatewayStore, auth.session) }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function handleMemberProfile(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const homeCheck = request.headers.get("x-mmd-home-check");
  if (homeCheck !== null && (!auth.session.session_id || auth.session.liff_intent !== "status" || homeCheck !== await keyedDigest(env, "home-check:" + auth.session.session_id))) {
    return json({ ok: false, error: { code: "HOME_SESSION_CHANGED" } }, 401);
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile?.membership_worlds && !auth.session.member_profile?.customer_360?.membership_worlds) {
    const refresh = await refreshStaleMemberSession(env, auth.session, true);
    if (homeCheck && ["member_identity_changed", "line_identity_missing", "member_not_found"].includes(refresh.reason) && auth.session.member_exists) {
      return saveRotatedError(env, auth, "MEMBER_PROFILE_CHANGED", "Member verification changed.", 409);
    }
    if ((!auth.session.member_exists || homeCheck) && refresh.reason === "member_resolver_unavailable") {
      return saveRotatedError(env, auth, "MEMBER_PROFILE_RESOLVER_UNAVAILABLE", "Member verification is temporarily unavailable.", 503);
    }
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile) {
    return saveRotatedError(env, auth, "MEMBER_PROFILE_NOT_FOUND", "No verified member profile is available for this LINE account.", 404);
  }
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const memberBinding = await keyedDigest(env, `member-binding:${auth.session.member_id}`);
  return json({ ok: true, data: { ...safeMemberProfile(auth.session.member_profile), member_binding: memberBinding, ...homeCheck ? { home_checked: true } : {} } }, 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
  });
}
async function handleMmsCustomerHistory(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (new URL(request.url).search) return browserIdentityRejected();
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const status2 = String(auth.session.member_profile?.membership_status || "").toLowerCase();
  if (["blocked", "suspended", "revoked", "pending_review", "review_required"].includes(status2)) {
    return saveRotatedError(env, auth, "MMS_HISTORY_REVIEW_REQUIRED", "Identity review is required.", 403);
  }
  try {
    const data = await readMmsCustomerHistory(env, auth.session.line_user_id);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data }, 200, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
  } catch {
    return saveRotatedError(env, auth, "MMS_HISTORY_UNAVAILABLE", "History is temporarily unavailable.", 503);
  }
}
async function handleMembershipRoute(request, env = {}) {
  if (request.method !== "GET") return membershipRouteResponse("fail_closed", null, "method_not_allowed", 405);
  if (rejectUnapprovedOrigin(request, env)) return membershipRouteResponse("fail_closed", null, "origin_not_allowed", 403);
  if (new URL(request.url).search) return membershipRouteResponse("fail_closed", null, "browser_authority_rejected", 400);
  if (!hasFoundationBindings(env)) return membershipRouteResponse("fail_closed", null, "resolver_unavailable", 503);
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore || typeof gatewayStore.resolveMembershipReview !== "function") {
    return membershipRouteResponse("fail_closed", null, "review_unavailable", 503);
  }
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return membershipRouteResponse("fail_closed", null, "session_invalid", 401, [clearCookie(SESSION_COOKIE)]);
  const lineUserId = String(auth.session.line_user_id || "").trim();
  if (!lineUserId) return commitMembershipRoute(env, auth, "fail_closed", null, "identity_unavailable", 503);
  const member = await resolveExistingMember(env, lineUserId);
  if (!member.ok) return commitMembershipRoute(env, auth, "fail_closed", null, "resolver_unavailable", 503);
  if (member.exists) {
    const profile = await resolveMemberProfile(env, lineUserId);
    if (!profile?.ok) return commitMembershipRoute(env, auth, "fail_closed", null, "member_state_unavailable", 503);
    const status2 = String(profile.profile?.membership_status || "").trim().toLowerCase();
    if (status2 === "active" || status2 === "grace") {
      return commitMembershipRoute(env, auth, "dashboard", MEMBER_DASHBOARD_URL, `${status2}_member`, 200);
    }
    if (status2 === "expired") return commitMembershipRoute(env, auth, "renew", MEMBERSHIP_RENEW_URL, "expired_member", 200);
    return commitMembershipRoute(env, auth, "fail_closed", null, "member_state_unavailable", 200);
  }
  let review2;
  try {
    review2 = await gatewayStore.resolveMembershipReview(lineUserId);
  } catch {
    return commitMembershipRoute(env, auth, "fail_closed", null, "review_unavailable", 503);
  }
  if (review2?.membership_review?.authoritative !== true) {
    return commitMembershipRoute(env, auth, "fail_closed", null, "review_unavailable", 503);
  }
  const state = String(review2.membership_review.state || "");
  if (["pending_application", "pending_payment_review", "approved_awaiting_member_creation"].includes(state)) {
    return commitMembershipRoute(env, auth, "pending_review", null, "authoritative_review_pending", 200);
  }
  if (state === "none") return commitMembershipRoute(env, auth, "signup", MEMBERSHIP_SIGNUP_URL, "no_member_or_pending_review", 200);
  return commitMembershipRoute(env, auth, "fail_closed", null, "review_state_unavailable", 200);
}
async function handleMemberDashboard(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return dashboardError("checking", 503);
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return dashboardError("checking", 401);
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile?.membership_worlds && !auth.session.member_profile?.customer_360?.membership_worlds) {
    await refreshStaleMemberSession(env, auth.session, true);
  }
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.member_profile) {
    try {
      await commitRotatedSession(env, auth);
    } catch {
      return dashboardError("checking", 503);
    }
    const pending = buildCheckingDashboard(request, "member_checking");
    if (auth.session.identity_recovery_state === "review_required") {
      pending.data.identity_recovery = { state: "review_required" };
    }
    return json(pending, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
    });
  }
  try {
    await commitRotatedSession(env, auth);
  } catch {
    return dashboardError("checking", 503);
  }
  const dashboard = buildMemberDashboardData(auth.session.member_profile, request);
  dashboard.identity_recovery = { state: "linked" };
  return json({ ok: true, data: dashboard }, 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
  });
}
function dashboardError(state, status2) {
  return json({
    ok: false,
    state,
    message: "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25",
    error: "checking"
  }, status2);
}
function buildCheckingDashboard(request, code4 = "checking") {
  return {
    ok: true,
    data: {
      dashboard_state: "checking",
      data_status: "checking",
      member: {
        display_name: "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 MMD",
        tier: checkingField("member_profile"),
        membership_status: checkingField("member_profile")
      },
      points: {
        value: null,
        status: "checking",
        source: "points_ledger",
        records_count: null
      },
      history: {
        status: "checking",
        range_days: 365,
        events: [],
        payment_history_status: "checking"
      },
      payment_history: {
        status: "checking",
        records: [],
        note: "Payment records are historical only and do not represent current payment status."
      },
      actions: dashboardActions(request),
      messages: [{ code: code4, text: "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25" }]
    }
  };
}
function buildMemberDashboardData(profile = {}, request) {
  const tier = dashboardTier(profile);
  const membershipStatus = dashboardMembershipStatus(profile);
  const points = dashboardPoints(profile);
  const history = dashboardHistory(profile);
  const paymentHistory = dashboardPaymentHistory(profile);
  const fieldStatuses = [
    tier.status,
    membershipStatus.status,
    points.status,
    history.status,
    paymentHistory.status === "verified_history" || paymentHistory.status === "empty" ? "verified" : "checking"
  ];
  const dataStatus = fieldStatuses.every((status2) => status2 === "verified" || status2 === "empty") ? "complete" : "partial";
  return {
    dashboard_state: dataStatus === "complete" ? "ready" : "partial",
    data_status: dataStatus,
    member: {
      display_name: dashboardDisplayName(profile.display_name),
      tier,
      membership_status: membershipStatus,
      membership_expires_at: profile.membership_expires_at || null,
      worlds: profileWorlds(profile)
    },
    points,
    history,
    payment_history: paymentHistory,
    actions: dashboardActions(request),
    messages: dataStatus === "complete" ? [] : [{ code: "partial_data", text: "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25" }]
  };
}
function checkingField(source) {
  return { value: null, status: "checking", source };
}
function verifiedField(value, source) {
  return { value, status: "verified", source };
}
function dashboardDisplayName(value) {
  return normalizeCustomerText(value, 120) || "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 MMD";
}
function profileWorlds(profile = {}) {
  const worlds = serializeMemberWorlds(profile.membership_worlds || profile.customer_360?.membership_worlds);
  if (["blocked", "suspended", "revoked"].includes(profile.membership_status)) {
    for (const key of ["public", "sigil"]) if (worlds[key].tier) worlds[key].state = "restricted";
  }
  return worlds;
}
function dashboardTier(profile = {}) {
  const value = String(profile.tier || "").trim();
  if (!value || /^svip$/i.test(value)) return checkingField("member_profile");
  if (!["Member", "MMD Member", "Elite", "Red Card", "Standard", "Premium", "VIP", "Black Card"].includes(value)) return checkingField("member_profile");
  return verifiedField(value, "member_profile_resolver");
}
function dashboardMembershipStatus(profile = {}) {
  const status2 = String(profile.membership_status || "").trim().toLowerCase();
  if (["active", "grace", "blocked", "suspended", "revoked", "pending_review"].includes(status2)) return verifiedField(status2, "member_profile_resolver");
  if (status2 === "expired") return verifiedField("expired", "member_profile_resolver");
  if (status2 === "under_review") return verifiedField("pending", "member_profile_resolver");
  return checkingField("member_profile_resolver");
}
function dashboardPoints(profile = {}) {
  const value = profile.points === null || profile.points === void 0 || String(profile.points).trim() === "" ? NaN : Number(profile.points);
  const recordsCount = profile.points_records_count === null || profile.points_records_count === void 0 ? NaN : Number(profile.points_records_count);
  const hasVerifiedCount = Number.isInteger(recordsCount) && recordsCount >= 0;
  if (!Number.isFinite(value) || value < 0 || !hasVerifiedCount) {
    return { value: null, status: "checking", source: "points_ledger", records_count: null };
  }
  return {
    value: Math.trunc(value),
    status: "verified",
    source: "points_ledger",
    records_count: recordsCount,
    ...profile.customer_360?.points?.status === "verified" ? { history: profile.customer_360.points.history } : {}
  };
}
function dashboardHistory(profile = {}) {
  const events = Array.isArray(profile.history) ? profile.history.map(dashboardHistoryEvent).filter(Boolean).slice(0, 50) : [];
  const sourceStatus = profile.customer_360?.history?.status;
  const status2 = sourceStatus && sourceStatus !== "verified" ? "checking" : Array.isArray(profile.history) ? events.length ? "verified" : "empty" : "checking";
  const paymentHistoryStatus = dashboardPaymentHistory(profile).status;
  return {
    status: status2,
    range_days: 365,
    events,
    payment_history_status: paymentHistoryStatus
  };
}
function dashboardHistoryEvent(item = {}) {
  const type = String(item.type || "");
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) ? String(item.date) : "";
  if (!["service", "membership", "points"].includes(type) || !date) return null;
  const title = normalizeCustomerText(item.title, 80) || "MMD activity";
  const event = {
    type,
    occurred_at: `${date}T00:00:00.000Z`,
    title,
    summary: "\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E19\u0E35\u0E49\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27",
    status: String(item.status || "checking")
  };
  if (type === "points" && Number.isFinite(Number(item.points_delta))) {
    event.points_delta = Math.trunc(Number(item.points_delta));
  }
  return event;
}
function dashboardPaymentHistory(profile = {}) {
  const records = Array.isArray(profile.payment_history) ? profile.payment_history.map(dashboardPaymentRecord).filter(Boolean).slice(0, 20) : [];
  return {
    status: records.length ? "verified_history" : "empty",
    records,
    note: "Payment records are historical only and do not represent current payment status."
  };
}
function dashboardPaymentRecord(item = {}) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || "")) ? String(item.date) : "";
  const status2 = String(item.status || "").trim().toLowerCase();
  if (!date || !["verified", "settled", "completed"].includes(status2)) return null;
  return {
    occurred_at: `${date}T00:00:00.000Z`,
    title: normalizeCustomerText(item.title, 80) || "Payment history",
    summary: "\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E0A\u0E33\u0E23\u0E30\u0E40\u0E07\u0E34\u0E19\u0E17\u0E35\u0E48\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E41\u0E25\u0E49\u0E27"
  };
}
function dashboardActions(request) {
  const query = safeDashboardQuery(new URL(request.url).searchParams);
  return {
    dashboard_url: appendDashboardQuery("/member/dashboard", query),
    requests_url: appendDashboardQuery("/sigil/booking", query),
    membership_url: appendDashboardQuery(CANONICAL_MEMBER_ROUTE2, query),
    payments_url: appendDashboardQuery("/member/payments", query)
  };
}
function safeDashboardQuery(searchParams) {
  const safe = new URLSearchParams();
  for (const key of ["t", "code", "promo", "source", "invite"]) {
    const value = String(searchParams.get(key) || "").trim();
    if (value && value.length <= 2048 && /^[A-Za-z0-9._~-]+$/.test(value)) safe.set(key, value);
  }
  return safe;
}
function appendDashboardQuery(path, query) {
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}
async function handleCareBackClaim(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, CARE_BACK_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.identity_key) {
    return saveRotatedError(env, auth, "CARE_BACK_MEMBER_REQUIRED", "CARE BACK is available only after a verified member match.", 409);
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return saveRotatedError(env, auth, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  const store = getCareBackStore(env);
  if (!store) return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  try {
    const result = await store.openOrResume({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id,
      memberProfile: auth.session.member_profile
    });
    applyCareBackClaimToSession(auth.session, result);
    await persistGatewaySession(env, gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data: safeCareBackClaim(result) }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
    });
  } catch (error) {
    const code4 = error instanceof CareBackStoreError ? error.code : "CARE_BACK_STORAGE_UNAVAILABLE";
    const campaignClosed = code4 === "CARE_BACK_CAMPAIGN_CLOSED";
    const status2 = code4.endsWith("_CONFLICT") || campaignClosed ? 409 : 503;
    const message = campaignClosed ? "The CARE BACK campaign period is closed." : "CARE BACK is temporarily unavailable.";
    return saveRotatedError(env, auth, code4, message, status2);
  }
}
async function handleCareBackState(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const eligibility = careBackWishEligibility(auth.session);
  if (eligibility !== "wish_available") {
    return saveCareBackState(env, auth, eligibility, null);
  }
  const store = getBirthdayWishStore(env);
  if (!store) return saveRotatedError(env, auth, "BIRTHDAY_WISH_STORAGE_NOT_CONFIGURED", "Birthday Wish is temporarily unavailable.", 503);
  try {
    const expectedOwnership = {
      claimRecordId: auth.session.campaign_claim_record_id,
      verifiedCustomerRefHash: await keyedDigest(env, `wish-customer:${auth.session.identity_key}`)
    };
    let wish = await store.getBirthdayWishByClaim({ claimId: auth.session.campaign_claim_id });
    if (wish) assertBirthdayWishOwnership(wish, expectedOwnership);
    if (wish?.wish_status === "submitted") {
      const expectedRecordId = wish.record_id;
      wish = await store.completeBirthdayWish({
        recordId: expectedRecordId,
        publicDisplayText: birthdayWishDisplay(auth.session.language),
        completedAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      if (wish?.record_id !== expectedRecordId) {
        throw new BirthdayWishStorageError("BIRTHDAY_WISH_STORAGE_MALFORMED");
      }
      assertBirthdayWishOwnership(wish, expectedOwnership);
    }
    if (!wish) {
      const coordinator = await getBirthdayWishCoordinatorState(env, auth.session.campaign_claim_id);
      if (coordinator.state === "pending_recovery") {
        return saveCareBackState(env, auth, "write_pending", null);
      }
      if (coordinator.state === "reconciliation_required") {
        return saveCareBackState(env, auth, "reconciliation_required", null);
      }
    }
    const state = birthdayWishState(wish);
    let claim = null;
    if (state === "completed") {
      const careBackStore = getCareBackStore(env);
      const gatewayStore = getLiffGatewayStore(env);
      if (!careBackStore || !gatewayStore) {
        return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
      }
      claim = await careBackStore.openOrResume({
        identityHash: auth.session.identity_key,
        memberId: auth.session.member_id,
        memberProfile: auth.session.member_profile,
        wishSubmitted: true
      });
      applyCareBackClaimToSession(auth.session, claim);
      await persistGatewaySession(env, gatewayStore, auth.session);
    }
    return saveCareBackState(env, auth, state, wish, claim);
  } catch (error) {
    if (error instanceof CareBackStoreError) {
      const status2 = error.code.endsWith("_CONFLICT") ? 409 : 503;
      return saveRotatedError(env, auth, error.code, "CARE BACK is temporarily unavailable.", status2);
    }
    return saveBirthdayWishError(env, auth, error);
  }
}
async function handleCareBackWallet(request, env = {}) {
  if (request.method !== "GET") return methodNotAllowed("GET");
  const originFailure = rejectUnapprovedOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (!auth.session.member_exists || !auth.session.member_id || !auth.session.identity_key) {
    return saveRotatedError(env, auth, "CARE_BACK_MEMBER_REQUIRED", "Coupon Wallet requires a verified member match.", 409);
  }
  const store = getCareBackStore(env);
  if (!store || typeof store.readCouponWallet !== "function") {
    return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "Coupon Wallet is temporarily unavailable.", 503);
  }
  try {
    const wallet = await store.readCouponWallet({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id
    });
    await commitRotatedSession(env, auth);
    return json({ ok: true, wallet: safeCouponWallet(wallet) }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
    });
  } catch (error) {
    const code4 = error instanceof CareBackStoreError ? error.code : "CARE_BACK_STORAGE_UNAVAILABLE";
    return saveRotatedError(env, auth, code4, "Coupon Wallet is temporarily unavailable.", code4.endsWith("_CONFLICT") ? 409 : 503);
  }
}
async function handleCareBackWish(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, CARE_BACK_WISH_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const input = normalizeBirthdayWishInput(body);
  if (!input.ok) return json({ ok: false, error: { code: input.code, message: input.message } }, 400);
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const eligibility = careBackWishEligibility(auth.session);
  if (eligibility !== "wish_available") {
    const code4 = eligibility === "verification_required" ? "CARE_BACK_MEMBER_REQUIRED" : eligibility === "claim_required" ? "CARE_BACK_CLAIM_REQUIRED" : eligibility === "manual_review" ? "CARE_BACK_REVIEW_REQUIRED" : "CARE_BACK_WISH_NOT_AVAILABLE";
    return saveRotatedError(env, auth, code4, "Birthday Wish is not available for this verified campaign state.", 409);
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return saveRotatedError(env, auth, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  const careBackStore = getCareBackStore(env);
  if (!careBackStore) return saveRotatedError(env, auth, "CARE_BACK_STORAGE_NOT_CONFIGURED", "CARE BACK is temporarily unavailable.", 503);
  try {
    const wish = await createOrLoadBirthdayWishThroughCoordinator(
      env,
      auth.session.campaign_claim_id,
      {
        claimId: auth.session.campaign_claim_id,
        claimRecordId: auth.session.campaign_claim_record_id,
        idempotencyKey: input.requestId,
        verifiedCustomerRefHash: await keyedDigest(env, `wish-customer:${auth.session.identity_key}`),
        wishText: input.wishText,
        wishOption: input.wishOption,
        language: auth.session.language === "en" ? "en" : "th",
        publicDisplayText: birthdayWishDisplay(auth.session.language),
        now: (/* @__PURE__ */ new Date()).toISOString()
      }
    );
    if (wish?.wish_status === "revoked" || wish?.wish_status === "manual_review") {
      return saveRotatedError(env, auth, "CARE_BACK_REVIEW_REQUIRED", "Birthday Wish is under private review.", 409);
    }
    const claim = await careBackStore.openOrResume({
      identityHash: auth.session.identity_key,
      memberId: auth.session.member_id,
      memberProfile: auth.session.member_profile,
      wishSubmitted: true
    });
    applyCareBackClaimToSession(auth.session, claim);
    await persistGatewaySession(env, gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json(careBackWishResponse(birthdayWishState(wish), wish, claim), 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
    });
  } catch (error) {
    return saveBirthdayWishError(env, auth, error);
  }
}
async function handleHallToken(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  if (!hasFoundationBindings(env)) return unavailable2("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED");
  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  if (hasUnexpectedKeys(body, HALL_BODY_KEYS) || hasBrowserIdentityClaims(body)) return browserIdentityRejected();
  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  if (auth.session.liff_intent !== "hall" || !isVisibleHallMode(auth.session.model_visibility_mode)) {
    return saveRotatedError(env, auth, "HALL_AUDIENCE_REQUIRED", "Choose the appropriate route first.", 409);
  }
  if (!hasAtomicSessionReplayGuard(env)) {
    auth.session.route_after_liff = null;
    auth.session.next_screen_key = "session_guard_required";
    return saveGatewayStateError(
      env,
      gatewayStore,
      auth,
      "LIFF_ATOMIC_SESSION_GUARD_REQUIRED",
      "This protected step is not available yet.",
      503
    );
  }
  try {
    if (!await gatewayStore.hasHallAudienceInventory(auth.session.hall_audience_context)) {
      return saveRotatedError(env, auth, "HALL_REVIEW_REQUIRED", "This route needs private review first.", 409);
    }
    const { token: token7, payload } = await createHallRouteToken(env);
    const tokenHash = await keyedDigest(env, `hall:${token7}`);
    const jtiHash = await keyedDigest(env, `hall-jti:${payload.jti}`);
    auth.session.signed_route_token_hash = tokenHash;
    auth.session.route_after_liff = "/hall";
    auth.session.next_screen_key = "hall_route";
    await env.LIFF_IDENTITY_KV.put(`liff:hall:${jtiHash}`, JSON.stringify({
      session_id: auth.session.session_id,
      model_visibility_mode: auth.session.model_visibility_mode,
      token_hash: tokenHash,
      expires_at: payload.exp
    }), { expirationTtl: HALL_TOKEN_TTL_SECONDS });
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
    return json({ ok: true, data: { redirect_to: `/hall?t=${encodeURIComponent(token7)}`, expires_in: HALL_TOKEN_TTL_SECONDS } }, 200, {
      cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
    });
  } catch (error) {
    return gatewayStorageFailure(error);
  }
}
async function resolveMemberIdentity(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false, exists: false };
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_PROFILE_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_PROFILE_RESOLVER_PURPOSE }),
      signal: controller.signal
    }));
    const payload = await response.json().catch(() => null);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    if (!response.ok || payload?.ok !== true || !data || typeof data.member_exists !== "boolean") {
      console.warn({
        event: "member_profile_resolver_failure",
        stage: "member_profile_read",
        failure_class: response.status >= 500 ? "upstream_5xx" : "invalid_response",
        status: response.status,
        duration_ms: Math.max(0, Date.now() - startedAt)
      });
      return { ok: false, exists: false };
    }
    if (data.member_exists !== true) {
      const reason = response.headers.get("x-mmd-line-identity-recovery");
      const review2 = response.headers.get("x-mmd-identity-authority") === "member-link-review" && /^(?:owner_review_required|[a-z_]+_(?:conflict|ambiguous))$/.test(reason || "");
      return { ok: true, exists: false, member_id: null, profile: null, review: review2 };
    }
    if (typeof data.member_id !== "string" || !data.member_id.trim() || data.member_id.trim().length > 160 || !data.profile || typeof data.profile !== "object" || Array.isArray(data.profile)) {
      console.warn({
        event: "member_profile_resolver_failure",
        stage: "member_profile_read",
        failure_class: "malformed_member_profile",
        status: response.status,
        duration_ms: Math.max(0, Date.now() - startedAt)
      });
      return { ok: false, exists: false };
    }
    return {
      ok: true,
      exists: true,
      member_id: String(data.member_id).trim().slice(0, 160),
      profile: safeMemberProfile(data.profile)
    };
  } catch (error) {
    console.warn({
      event: "member_profile_resolver_failure",
      stage: "member_profile_read",
      failure_class: error?.name === "AbortError" ? "timeout" : "request_failure",
      status: null,
      duration_ms: Math.max(0, Date.now() - startedAt)
    });
    return { ok: false, exists: false };
  } finally {
    clearTimeout(timeout);
  }
}
async function refreshStaleMemberSession(env, session, includeWorlds = false) {
  if (!session || session.member_exists === true && session.member_id && session.member_profile && (!includeWorlds || session.member_profile?.membership_worlds?.schema === "member_worlds_v1" || session.member_profile?.customer_360?.membership_worlds?.schema === "member_worlds_v1")) {
    return { refreshed: false, reason: "session_already_resolved" };
  }
  const lineUserId = String(session?.line_user_id || "").trim();
  if (!lineUserId) return { refreshed: false, reason: "line_identity_missing" };
  const resolved = await resolveMemberIdentity(env, lineUserId);
  if (!resolved?.ok) return { refreshed: false, reason: "member_resolver_unavailable" };
  if (resolved.exists !== true || !resolved.member_id || !resolved.profile) {
    if (!session.member_exists && resolved.review) session.identity_recovery_state = "review_required";
    return { refreshed: false, reason: "member_not_found" };
  }
  if (session.member_exists === true && session.member_id && session.member_profile) {
    if (session.member_id !== resolved.member_id) return { refreshed: false, reason: "member_identity_changed" };
    const worlds = resolved.profile.membership_worlds || resolved.profile.customer_360?.membership_worlds;
    if (worlds?.schema !== "member_worlds_v1") return { refreshed: false, reason: "worlds_projection_unavailable" };
    session.member_profile.membership_worlds = profileWorlds({ ...session.member_profile, membership_worlds: worlds });
    return { refreshed: true, reason: "membership_worlds_projected" };
  }
  if (session.member_id && session.member_id !== resolved.member_id) {
    return { refreshed: false, reason: "member_identity_changed" };
  }
  session.member_exists = true;
  delete session.identity_recovery_state;
  session.member_id = resolved.member_id;
  session.member_profile = resolved.profile;
  session.pending_identity_id = null;
  session.renewal_flow_status = "identity_linked";
  console.info({
    event: "liff_stale_member_session_recovered",
    component: "member-pages-worker",
    source: "member_profile_resolver",
    access_mutated: false
  });
  return { refreshed: true, reason: "member_recovered" };
}
async function resolveExistingMember(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false, exists: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_RESOLVER_PURPOSE }),
      signal: controller.signal
    }));
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.ok === false) return { ok: false, exists: false };
    const data = payload.data && typeof payload.data === "object" ? payload.data : payload;
    if (typeof data.member_exists !== "boolean") return { ok: false, exists: false };
    return { ok: true, exists: data.member_exists };
  } catch {
    return { ok: false, exists: false };
  } finally {
    clearTimeout(timeout);
  }
}
async function resolveMemberProfile(env, lineUserId) {
  const resolver = env.MEMBER_STATUS_RESOLVER;
  const resolverSecret = String(env.MEMBER_STATUS_RESOLVER_SECRET || "");
  if (!resolver?.fetch || resolverSecret.length < 32) return { ok: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(env.LIFF_MEMBER_RESOLVER_TIMEOUT_MS || MEMBER_RESOLVER_TIMEOUT_MS));
  try {
    const response = await resolver.fetch(new Request(`https://mmd-auth-worker.internal${MEMBER_PROFILE_RESOLVER_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [MEMBER_RESOLVER_SECRET_HEADER]: resolverSecret
      },
      body: JSON.stringify({ line_user_id: lineUserId, purpose: MEMBER_PROFILE_RESOLVER_PURPOSE }),
      signal: controller.signal
    }));
    const payload = await response.json().catch(() => null);
    const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
    if (!response.ok || payload?.ok === false || data?.member_exists !== true || !data.member_id || !data.profile) return { ok: false };
    return { ok: true, member_id: String(data.member_id).trim().slice(0, 160), profile: safeMemberProfile(data.profile) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}
async function getOrCreatePendingIdentity(env, identityKey) {
  const key = `liff:pending:${identityKey}`;
  const existing = await env.LIFF_IDENTITY_KV.get(key, "json");
  if (existing?.pending_identity_id) return existing;
  const record = { pending_identity_id: `pid_${identityKey.slice(0, 18)}`, state: "pending_identity", created_at: (/* @__PURE__ */ new Date()).toISOString() };
  await env.LIFF_IDENTITY_KV.put(key, JSON.stringify(record));
  return record;
}
async function issueSession(env, data) {
  const token7 = randomToken(32);
  const hash = await keyedDigest(env, `session:${token7}`);
  const now = Date.now();
  const session = { ...data, session_id: crypto.randomUUID(), issued_at: now, expires_at: now + SESSION_TTL_SECONDS * 1e3, rotation: 0 };
  return { token: token7, hash, session };
}
async function authenticateAndRotate(request, env) {
  let auth = await authenticateSession(request, env);
  if (!auth.ok) {
    if (!cookieValue(request, REMEMBERED_LOGIN_COOKIE)) return auth;
    const restored = await restoreRememberedLogin(request, env);
    if (!restored.ok) return restored;
    auth = { ok: true, session: restored.session, key: "" };
  }
  const newToken = randomToken(32);
  const newHash = await keyedDigest(env, `session:${newToken}`);
  auth.session.rotation = Number(auth.session.rotation || 0) + 1;
  auth.session.expires_at = Date.now() + SESSION_TTL_SECONDS * 1e3;
  return { ok: true, session: auth.session, key: auth.key, newToken, newHash };
}
async function authenticateSession(request, env) {
  const token7 = cookieValue(request, SESSION_COOKIE);
  if (!token7) return authFailure("LIFF_SESSION_REQUIRED", "Authenticated LIFF session required.");
  const hash = await keyedDigest(env, `session:${token7}`);
  const key = `liff:session:${hash}`;
  const session = await env.LIFF_IDENTITY_KV.get(key, "json");
  if (!session || Number(session.expires_at || 0) <= Date.now()) {
    if (session) await env.LIFF_IDENTITY_KV.delete(key);
    return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  }
  return { ok: true, session, key };
}
async function saveSession(env, hash, session, ttl) {
  await env.LIFF_IDENTITY_KV.put(`liff:session:${hash}`, JSON.stringify(session), { expirationTtl: ttl });
}
var RememberedLoginStorageError = class extends Error {
};
async function rememberedLoginRecord(env, token7, method, body) {
  const namespace = env.LIFF_REMEMBERED_LOGIN_DEVICE;
  if (!namespace?.idFromName || !namespace?.get) throw new RememberedLoginStorageError("remembered_login_binding_missing");
  const hash = await keyedDigest(env, `remember:${token7}`);
  const stub = namespace.get(namespace.idFromName(hash));
  let response;
  try {
    response = await stub.fetch(new Request("https://remembered-login.internal/credential", {
      method,
      headers: body ? { "content-type": "application/json" } : void 0,
      body: body ? JSON.stringify(body) : void 0
    }));
  } catch {
    throw new RememberedLoginStorageError("remembered_login_storage_failed");
  }
  if (response.status >= 500) throw new RememberedLoginStorageError("remembered_login_storage_failed");
  return response.json().catch(() => null);
}
async function issueOrReuseRememberedLogin(request, env, session) {
  const currentToken = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  if (session.member_exists !== true) {
    if (currentToken && env.LIFF_REMEMBERED_LOGIN_DEVICE?.idFromName) await rememberedLoginRecord(env, currentToken, "DELETE");
    else if (currentToken) throw new RememberedLoginStorageError("remembered_login_binding_missing");
    return null;
  }
  if (!env.LIFF_REMEMBERED_LOGIN_DEVICE?.idFromName || !env.LIFF_REMEMBERED_LOGIN_DEVICE?.get) {
    if (currentToken) throw new RememberedLoginStorageError("remembered_login_binding_missing");
    return null;
  }
  if (currentToken) {
    const current = await rememberedLoginRecord(env, currentToken, "GET");
    if (current?.ok && current.data?.line_user_id === session.line_user_id && Number(current.data.expires_at) > Date.now()) {
      return { token: currentToken, expires_at: current.data.expires_at };
    }
    if (current?.ok) await rememberedLoginRecord(env, currentToken, "DELETE");
  }
  const token7 = randomToken(32);
  const issued_at = Date.now();
  const expires_at = issued_at + REMEMBERED_LOGIN_TTL_SECONDS * 1e3;
  const record = {
    version: 1,
    line_user_id: String(session.line_user_id || ""),
    identity_key: String(session.identity_key || ""),
    gateway_record_id: String(session.gateway_record_id || "").slice(0, 160),
    issued_at,
    expires_at
  };
  const saved = await rememberedLoginRecord(env, token7, "PUT", record);
  if (!saved?.ok) throw new RememberedLoginStorageError("remembered_login_storage_failed");
  return { token: token7, expires_at };
}
async function restoreRememberedLogin(request, env) {
  const token7 = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  if (!token7) return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  let saved;
  try {
    saved = await rememberedLoginRecord(env, token7, "GET");
  } catch {
    return { ok: false, response: unavailable2("REMEMBERED_LOGIN_STORAGE_UNAVAILABLE") };
  }
  const record = saved?.data;
  if (!saved?.ok || !record || record.version !== 1 || Number(record.expires_at) <= Date.now()) {
    return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  }
  const member = await resolveMemberIdentity(env, record.line_user_id);
  if (!member.ok) return { ok: false, response: unavailable2("MEMBER_RESOLUTION_FAILED") };
  if (!member.exists || !member.member_id || !member.profile) {
    try {
      await rememberedLoginRecord(env, token7, "DELETE");
    } catch {
    }
    return { ok: false, response: json({ ok: false, error: { code: "LIFF_SESSION_INVALID", message: "LIFF session is invalid or expired." } }, 401, { cookies: clearLoginCookies() }) };
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore) return { ok: false, response: unavailable2("LIFF_GATEWAY_STORAGE_NOT_CONFIGURED") };
  const issued = await issueSession(env, {
    line_user_id: record.line_user_id,
    verified_at: new Date(Number(record.issued_at)).toISOString(),
    renewal_flow_status: "identity_linked",
    identity_key: record.identity_key,
    member_exists: true,
    member_id: member.member_id,
    member_profile: member.profile,
    pending_identity_id: null,
    intent: "member_status",
    liff_intent: "status",
    source_channel: "line_liff",
    language: "th",
    hype_decision_status: "not_started",
    hall_audience_context: "unknown",
    model_visibility_mode: "hold_until_selected",
    pricing_lane: "unknown",
    promo_code: "",
    promotion_campaign: "",
    route_after_liff: null,
    next_screen_key: "status_result",
    continuity: null,
    gateway_record_id: record.gateway_record_id || ""
  });
  try {
    await persistGatewayStart(env, gatewayStore, issued.session);
    await recordGatewayDecision(gatewayStore, issued.session);
  } catch (error) {
    return { ok: false, response: gatewayStorageFailure(error) };
  }
  return { ok: true, session: issued.session };
}
async function handleLogout(request, env = {}) {
  if (request.method !== "POST") return methodNotAllowed("POST");
  const originFailure = requireSameOrigin(request, env);
  if (originFailure) return originFailure;
  const sessionToken = cookieValue(request, SESSION_COOKIE);
  const rememberedToken = cookieValue(request, REMEMBERED_LOGIN_COOKIE);
  try {
    if (sessionToken && env.LIFF_IDENTITY_KV?.delete) {
      const sessionHash = await keyedDigest(env, `session:${sessionToken}`);
      await env.LIFF_IDENTITY_KV.delete(`liff:session:${sessionHash}`);
    }
    if (rememberedToken) await rememberedLoginRecord(env, rememberedToken, "DELETE");
  } catch {
    return unavailable2("LIFF_LOGOUT_STORAGE_UNAVAILABLE");
  }
  return json({ ok: true }, 200, { cookies: clearLoginCookies() });
}
async function commitRotatedSession(env, auth) {
  await saveSession(env, auth.newHash, auth.session, SESSION_TTL_SECONDS);
  if (auth.key) await env.LIFF_IDENTITY_KV.delete(auth.key);
}
async function signHallRouteToken(env, payload) {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const signature = await signHmacBase64Url(env, encoded);
  return `${encoded}.${signature}`;
}
async function createHallRouteToken(env = {}) {
  const now = Date.now();
  const payload = {
    v: 1,
    aud: "hall",
    iat: now,
    exp: now + HALL_TOKEN_TTL_SECONDS * 1e3,
    jti: crypto.randomUUID()
  };
  return { token: await signHallRouteToken(env, payload), payload };
}
async function signHmacBase64Url(env, value) {
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(value));
  return base64UrlFromBytes(new Uint8Array(signature));
}
async function persistGatewayStart(env, gatewayStore, session) {
  await persistGatewaySession(env, gatewayStore, session);
}
async function persistGatewaySession(env, gatewayStore, session) {
  const sessionId = String(session.session_id || "").trim();
  if (!sessionId) throw new LiffGatewayStorageError("LIFF_GATEWAY_SESSION_INVALID");
  const mappingHash = await keyedDigest(env, `gateway-record:${sessionId}`);
  const mappingKey = `liff:gateway-record:${mappingHash}`;
  const existing = session.gateway_record_id ? null : await env.LIFF_IDENTITY_KV.get(mappingKey, "json");
  const record = await gatewayStore.upsertSession(gatewaySessionRecord(session), session.gateway_record_id || existing?.record_id || "");
  const recordId = String(record?.record_id || "").trim();
  if (!recordId) throw new LiffGatewayStorageError("LIFF_GATEWAY_STORAGE_MALFORMED");
  session.gateway_record_id = recordId;
  await env.LIFF_IDENTITY_KV.put(mappingKey, JSON.stringify({ record_id: recordId }), { expirationTtl: 60 * 60 * 24 * 30 });
}
async function recordGatewayDecision(gatewayStore, session) {
  await gatewayStore.recordDecision({
    liff_session_id: session.session_id,
    hype_decision_status: session.hype_decision_status,
    hall_audience_context: session.hall_audience_context,
    model_visibility_mode: session.model_visibility_mode,
    pricing_lane: session.pricing_lane,
    route_after_liff: session.route_after_liff
  });
}
function gatewaySessionRecord(session) {
  return {
    session_id: session.session_id,
    line_user_id: session.line_user_id,
    verified_at: session.verified_at,
    renewal_flow_status: session.renewal_flow_status,
    liff_intent: session.liff_intent,
    source_channel: session.source_channel,
    hype_decision_status: session.hype_decision_status,
    hall_audience_context: session.hall_audience_context,
    model_visibility_mode: session.model_visibility_mode,
    pricing_lane: session.pricing_lane,
    payment_intent_session_id: session.payment_intent_session_id,
    route_after_liff: session.route_after_liff,
    signed_route_token_hash: session.signed_route_token_hash,
    campaign_code: session.campaign_code,
    campaign_claim_id: session.campaign_claim_id,
    promo_code: session.promo_code,
    promo_status: session.promo_status
  };
}
function fallbackScreen(key) {
  if (key === "audience_select") {
    return {
      key,
      copy: "\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E41\u0E2A\u0E14\u0E07\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E17\u0E35\u0E48\u0E40\u0E2B\u0E21\u0E32\u0E30\u0E01\u0E31\u0E1A\u0E04\u0E38\u0E13 HYPE \u0E02\u0E2D\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17\u0E01\u0E32\u0E23\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E01\u0E48\u0E2D\u0E19\u0E19\u0E30\u0E04\u0E23\u0E31\u0E1A",
      actions: [{ id: "choose_audience", label: "\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E1B\u0E23\u0E30\u0E40\u0E20\u0E17\u0E01\u0E32\u0E23\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19", endpoint: "/member/api/liff/audience", method: "POST" }]
    };
  }
  if (key === "signup_package") {
    return {
      key,
      copy: MEMBERSHIP_WELCOME_COPY.signup,
      actions: [{ id: "select_package", label: "\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08", endpoint: "/member/api/liff/package", method: "POST" }]
    };
  }
  if (key === "hall_route") {
    return {
      key,
      copy: "HYPE \u0E08\u0E30\u0E1E\u0E32\u0E04\u0E38\u0E13\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48 Hall \u0E41\u0E25\u0E30\u0E41\u0E2A\u0E14\u0E07\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E17\u0E35\u0E48\u0E40\u0E2B\u0E21\u0E32\u0E30\u0E01\u0E31\u0E1A\u0E40\u0E2A\u0E49\u0E19\u0E17\u0E32\u0E07\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E04\u0E23\u0E31\u0E1A",
      actions: [{ id: "open_hall", label: "\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48 Hall", endpoint: "/member/api/liff/hall-token", method: "POST" }]
    };
  }
  if (key === "manual_review") {
    return {
      key,
      copy: "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E1A\u0E32\u0E07\u0E2A\u0E48\u0E27\u0E19\u0E22\u0E31\u0E07\u0E15\u0E49\u0E2D\u0E07\u0E43\u0E2B\u0E49\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E01\u0E48\u0E2D\u0E19 \u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E43\u0E2B\u0E49\u0E01\u0E32\u0E23\u0E14\u0E39\u0E41\u0E25\u0E40\u0E1B\u0E47\u0E19\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27\u0E41\u0E25\u0E30\u0E40\u0E2B\u0E21\u0E32\u0E30\u0E2A\u0E21\u0E17\u0E35\u0E48\u0E2A\u0E38\u0E14\u0E04\u0E23\u0E31\u0E1A",
      actions: []
    };
  }
  if (key === "renew_member_lookup") {
    return { key, copy: "\u0E22\u0E31\u0E07\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E08\u0E32\u0E01 LINE \u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E04\u0E23\u0E31\u0E1A \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E40\u0E1B\u0E2D\u0E23\u0E4C\u0E43\u0E2B\u0E49\u0E15\u0E23\u0E27\u0E08\u0E01\u0E32\u0E23\u0E1C\u0E39\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E01\u0E48\u0E2D\u0E19\u0E0A\u0E33\u0E23\u0E30\u0E40\u0E07\u0E34\u0E19\u0E2B\u0E23\u0E37\u0E2D\u0E2A\u0E48\u0E07\u0E2A\u0E25\u0E34\u0E1B", actions: [] };
  }
  if (key === "status_result") {
    return { key, copy: "HYPE \u0E01\u0E33\u0E25\u0E31\u0E07\u0E14\u0E39\u0E41\u0E25\u0E40\u0E2A\u0E49\u0E19\u0E17\u0E32\u0E07\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E43\u0E2B\u0E49\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E1B\u0E25\u0E2D\u0E14\u0E20\u0E31\u0E22\u0E04\u0E23\u0E31\u0E1A", actions: [] };
  }
  if (key === "payment_start") {
    return {
      key,
      copy: "HYPE \u0E08\u0E30\u0E40\u0E15\u0E23\u0E35\u0E22\u0E21\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E0A\u0E33\u0E23\u0E30\u0E40\u0E07\u0E34\u0E19\u0E43\u0E2B\u0E49\u0E2B\u0E25\u0E31\u0E07\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E41\u0E1E\u0E47\u0E01\u0E40\u0E01\u0E08\u0E04\u0E23\u0E31\u0E1A",
      actions: [{ id: "start_payment", label: "\u0E44\u0E1B\u0E15\u0E48\u0E2D\u0E17\u0E35\u0E48\u0E01\u0E32\u0E23\u0E0A\u0E33\u0E23\u0E30\u0E40\u0E07\u0E34\u0E19", endpoint: "/member/api/liff/payment-intent", method: "POST" }]
    };
  }
  if (key === "payment_unavailable") {
    return {
      key,
      copy: "\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E0A\u0E33\u0E23\u0E30\u0E40\u0E07\u0E34\u0E19\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E43\u0E19\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49\u0E04\u0E23\u0E31\u0E1A",
      actions: []
    };
  }
  if (key === "session_guard_required") {
    return {
      key,
      copy: "\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E2B\u0E49\u0E14\u0E33\u0E40\u0E19\u0E34\u0E19\u0E01\u0E32\u0E23\u0E15\u0E48\u0E2D\u0E43\u0E19\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49\u0E04\u0E23\u0E31\u0E1A",
      actions: []
    };
  }
  return {
    key: "start_intent",
    copy: MEMBERSHIP_WELCOME_COPY.welcome,
    actions: [
      { id: "signup", label: "\u0E2A\u0E21\u0E31\u0E04\u0E23\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E43\u0E2B\u0E21\u0E48", endpoint: "/member/api/liff/intent", method: "POST" },
      { id: "renew", label: "\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01", endpoint: "/member/api/liff/intent", method: "POST" },
      { id: "status", label: "\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01", endpoint: "/member/api/liff/intent", method: "POST" }
    ]
  };
}
function nextScreenForIntent(intent, memberExists = false) {
  if (["signup", "promo", "hall"].includes(intent)) return "audience_select";
  if (intent === "renew") return "renew_member_lookup";
  if (intent === "continue_payment") return memberExists ? "payment_start" : "renew_member_lookup";
  return "status_result";
}
function applyGatewayIntent(session, intent) {
  session.liff_intent = intent;
  session.hall_audience_context = "unknown";
  session.model_visibility_mode = "hold_until_selected";
  session.pricing_lane = "unknown";
  if (intent === "unknown") {
    session.hype_decision_status = "asking_intent";
    session.route_after_liff = null;
    session.next_screen_key = "start_intent";
    return;
  }
  if (["signup", "promo", "hall"].includes(intent) && session.hall_audience_context === "unknown") {
    session.hype_decision_status = "asking_audience";
    session.route_after_liff = null;
    session.next_screen_key = "audience_select";
    return;
  }
  session.hype_decision_status = "decided";
  session.next_screen_key = nextScreenForIntent(intent, session.member_exists === true);
  session.route_after_liff = intent === "renew" && session.member_exists === true ? CANONICAL_MEMBER_ROUTE2 : intent === "continue_payment" && session.member_exists === true ? "/member/payments" : null;
}
function applyAudience(session, audience) {
  session.hall_audience_context = audience;
  session.model_visibility_mode = audience === "female_view" ? "show_female_profiles" : "show_lgbt_profiles";
  session.pricing_lane = audience === "female_view" ? "believe_member_2999" : "gay_extreme_900";
  session.hype_decision_status = "decided";
  if (session.liff_intent === "hall") {
    session.route_after_liff = "/hall";
    session.next_screen_key = "hall_route";
  } else if (session.liff_intent === "promo") {
    session.route_after_liff = "/member/promotion";
    session.next_screen_key = "signup_package";
  } else {
    session.route_after_liff = CANONICAL_MEMBER_ROUTE2;
    session.next_screen_key = "signup_package";
  }
}
function applyManualReview(session) {
  session.hall_audience_context = "manual_review";
  session.model_visibility_mode = "manual_review_only";
  session.pricing_lane = "special_review";
  session.hype_decision_status = "manual_review";
  session.route_after_liff = "manual_review";
  session.next_screen_key = "manual_review";
}
function applyUnknownAudience(session) {
  session.hall_audience_context = "unknown";
  session.model_visibility_mode = "hold_until_selected";
  session.pricing_lane = "unknown";
  session.hype_decision_status = "asking_audience";
  session.route_after_liff = null;
  session.next_screen_key = "audience_select";
}
function invalidatePackageSelection(session) {
  session.selected_package = null;
  session.payment_intent_session_id = null;
  session.payment_binding_status = null;
}
function packageContextForSession(session) {
  return {
    liff_intent: session.liff_intent || "unknown",
    hall_audience_context: session.hall_audience_context || "unknown",
    model_visibility_mode: session.model_visibility_mode || "hold_until_selected",
    pricing_lane: session.pricing_lane || "unknown",
    promo_code: session.promo_code || null,
    hype_decision_status: session.hype_decision_status || "not_started"
  };
}
function selectedPackageForSession(packageRule, session) {
  return {
    ...packageRule,
    context: {
      ...packageContextForSession(session),
      package_code: packageRule.package_code,
      resolved_at: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}
function samePackageContext(a, b) {
  return a.liff_intent === b.liff_intent && a.hall_audience_context === b.hall_audience_context && a.model_visibility_mode === b.model_visibility_mode && a.pricing_lane === b.pricing_lane && a.promo_code === b.promo_code && a.hype_decision_status === b.hype_decision_status;
}
function isSelectedPackageCurrent(selected, currentPackage, session) {
  const context = selected?.context;
  return Boolean(context) && context.package_code === selected.package_code && samePackageContext(context, packageContextForSession(session)) && selected.package_code === currentPackage.package_code && selected.pricing_lane === currentPackage.pricing_lane && selected.amount_thb === currentPackage.amount_thb && selected.duration_days === currentPackage.duration_days && selected.points_after_verification === currentPackage.points_after_verification && selected.requires_manual_review === currentPackage.requires_manual_review;
}
function requiresMemberLookupForProtectedFlow(session) {
  return ["renew", "continue_payment", "status"].includes(session.liff_intent) && session.member_exists !== true;
}
function isStatusOnlyFlow(session) {
  return session.liff_intent === "status";
}
function applyMemberLookupRequired(session) {
  invalidatePackageSelection(session);
  session.route_after_liff = null;
  session.next_screen_key = "renew_member_lookup";
}
async function saveMemberLookupRequired(env, gatewayStore, auth) {
  applyMemberLookupRequired(auth.session);
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "MEMBER_LOOKUP_REQUIRED",
    "Member verification is required before this step.",
    409
  );
}
function applyStatusFlowOnly(session) {
  invalidatePackageSelection(session);
  session.route_after_liff = null;
  session.next_screen_key = "status_result";
}
async function saveStatusFlowOnly(env, gatewayStore, auth) {
  applyStatusFlowOnly(auth.session);
  return saveGatewayStateError(
    env,
    gatewayStore,
    auth,
    "STATUS_FLOW_ONLY",
    "This session is limited to member status.",
    409
  );
}
function isPackageAllowedForSession(packageRule, session) {
  if (!packageRule || typeof packageRule !== "object") return false;
  if (requiresMemberLookupForProtectedFlow(session) || isStatusOnlyFlow(session)) return false;
  if (packageRule.requires_manual_review) return true;
  if (isPrivateSignupPackage(session, packageRule.package_code)) {
    return packageRule.package_code === "standard" && packageRule.pricing_lane === "standard_1199" || packageRule.package_code === "premium" && packageRule.pricing_lane === "premium_2999";
  }
  if (session.hall_audience_context === "female_view") return packageRule.pricing_lane === "believe_member_2999";
  if (session.hall_audience_context === "lgbt_view") return packageRule.pricing_lane === "gay_extreme_900";
  return ["standard_1199", "premium_2999"].includes(packageRule.pricing_lane) && ["renew", "continue_payment"].includes(session.liff_intent);
}
function isPrivateSignupPackage(session, packageCode) {
  return session.liff_intent === "signup" && session.member_exists === false && session.hall_audience_context === "unknown" && ["standard", "premium"].includes(packageCode);
}
function safePaymentSummary(packageRule) {
  return {
    package_code: packageRule.package_code,
    amount_thb: packageRule.amount_thb,
    duration_days: packageRule.duration_days,
    points_after_verification: packageRule.points_after_verification,
    payment_status: "not_paid"
  };
}
async function safeSessionView(gatewayStore, session) {
  const screen = await resolveScreen(gatewayStore, session.next_screen_key || "start_intent");
  return {
    identity_state: session.member_exists ? "existing_member" : "pending_identity",
    member_resolved: Boolean(session.member_exists),
    pending_identity: !session.member_exists,
    intent: session.intent || "member_status",
    next_screen_key: screen.key,
    screen,
    route_after_liff: session.route_after_liff || null,
    ...session.payment_binding_status ? { payment_binding_status: session.payment_binding_status } : {},
    ...session.recovery_binding ? { recovery_binding: session.recovery_binding } : {},
    expires_in: SESSION_TTL_SECONDS,
    grants: noGrants()
  };
}
async function resolveScreen(gatewayStore, screenKey) {
  if (screenKey === "start_intent" || screenKey === "signup_package") return fallbackScreen(screenKey);
  try {
    const configured3 = await gatewayStore.loadScreen(screenKey);
    if (configured3) {
      const customerText = [configured3.copy, ...(configured3.actions || []).flatMap((action) => [action.id, action.label, action.endpoint])].join(" ");
      if (classifyMembershipWelcomeIntent(customerText) === "public_package_unavailable") {
        return { key: screenKey, copy: MEMBERSHIP_WELCOME_COPY.publicUnavailable, actions: [] };
      }
      return configured3;
    }
  } catch {
  }
  return fallbackScreen(screenKey);
}
function requireSameOrigin(request, env) {
  if (!isApprovedOrigin(request, env)) return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
  return null;
}
function rejectUnapprovedOrigin(request, env) {
  const origin = request.headers.get("origin") || "";
  if (origin && !isApprovedOrigin(request, env)) {
    return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
  }
  return null;
}
function isApprovedOrigin(request, env) {
  const origin = request.headers.get("origin") || "";
  if (APPROVED_ORIGINS.has(origin)) return true;
  const url = new URL(request.url);
  if (env?.MY_MMD_QA_MEMBER_SESSION === "true" && env.LINE_LOGIN_CHANNEL_ID === "2012247942" && !env.LINE_ID_TOKEN_VERIFIER && env.CARE_BACK_STAGING_MODE !== "synthetic" && request.method === "POST" && url.pathname === "/member/api/liff/start" && origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" && url.origin === origin) return true;
  if (String(env?.CARE_BACK_STAGING_MODE || "") !== "synthetic") return false;
  return url.hostname.endsWith(".workers.dev") && origin === url.origin;
}
function withLiffCors(request, response, env) {
  const headers2 = new Headers(response.headers);
  const origin = request.headers.get("origin") || "";
  if (isApprovedOrigin(request, env)) headers2.set("access-control-allow-origin", origin);
  else headers2.delete("access-control-allow-origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: headers2 });
}
function sessionCookie(value, maxAge) {
  return hostCookie(SESSION_COOKIE, value, maxAge);
}
function rememberedLoginCookie(value, expiresAt) {
  const maxAge = Math.max(0, Math.ceil((Number(expiresAt) - Date.now()) / 1e3));
  return hostCookie(REMEMBERED_LOGIN_COOKIE, value, maxAge);
}
function hostCookie(name, value, maxAge) {
  return `${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}
function clearCookie(name) {
  return `${name}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}
function clearLoginCookies() {
  return [clearCookie(SESSION_COOKIE), clearCookie(REMEMBERED_LOGIN_COOKIE)];
}
function cookieValue(request, name) {
  const cookie = request.headers.get("cookie") || "";
  for (const part of cookie.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) return exactToken(rest.join("="));
  }
  return "";
}
function hasFoundationBindings(env) {
  return Boolean(env.LIFF_IDENTITY_KV && env.MEMBER_STATUS_RESOLVER?.fetch && hasMemberResolverSecret(env) && env.LINE_LOGIN_CHANNEL_ID && env.LIFF_SESSION_SECRET);
}
function hasMemberResolverSecret(env) {
  return String(env.MEMBER_STATUS_RESOLVER_SECRET || "").length >= 32;
}
function hasAtomicSessionReplayGuard(_env) {
  return false;
}
function isLiffPrefix(path) {
  return path === "/member/api/liff" || path.startsWith("/member/api/liff/");
}
function isMmsMemberPrefix(path) {
  return path === "/member/api/mms" || path.startsWith("/member/api/mms/") || path === "/member/api/liff/mms" || path.startsWith("/member/api/liff/mms/");
}
function hasBrowserIdentityClaims(body) {
  return BROWSER_IDENTITY_FIELDS.some((key) => Object.prototype.hasOwnProperty.call(body, key));
}
function hasUnexpectedKeys(body, allowed) {
  return Object.keys(body || {}).some((key) => !allowed.has(key));
}
function normalizeLiffIntent(value) {
  const intent = String(value || "unknown").trim().toLowerCase();
  return LIFF_INTENTS2.has(intent) ? intent : "unknown";
}
function normalizeCampaign(value) {
  return String(value || "").trim().toLowerCase() === CARE_BACK_CAMPAIGN ? CARE_BACK_CAMPAIGN : "";
}
function normalizeAudience(value) {
  const audience = String(value || "").trim().toLowerCase();
  return HALL_AUDIENCES2.has(audience) ? audience : "";
}
function normalizePackageCode2(value) {
  const code4 = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code4) ? code4 : "";
}
function normalizePromoCode(value) {
  const code4 = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,62}$/.test(code4) ? code4 : "";
}
function normalizePaymentStage(value) {
  const stage = String(value || "").trim().toLowerCase();
  return stage === "membership" || stage === "renewal" ? stage : "";
}
function singleIdToken(body) {
  if (body.id_token && body.line_id_token) return "";
  return exactToken(body.id_token || body.line_id_token);
}
function requiresAudience(intent) {
  return intent === "signup" || intent === "promo" || intent === "hall";
}
function isVisibleHallMode(mode) {
  return mode === "show_female_profiles" || mode === "show_lgbt_profiles";
}
function normalizeIntent(value) {
  const intent = String(value || "member_status").trim().toLowerCase();
  return (/* @__PURE__ */ new Set(["member_status", "dashboard", "booking_request", "public_access", "hall", "signup"])).has(intent) ? intent : "member_status";
}
function cleanContinuity(value) {
  const token7 = String(value || "").trim();
  return token7 && token7.length <= 2048 && /^[A-Za-z0-9._~-]+$/.test(token7) ? token7 : null;
}
function exactToken(value) {
  const token7 = String(value || "").trim();
  return token7 && token7.length <= 8192 && /^[A-Za-z0-9._~-]+$/.test(token7) ? token7 : "";
}
function noGrants() {
  return { membership: false, points: false, payment_status: false, private_access: false };
}
function careBackNoGrants() {
  return {
    payment: false,
    membership: false,
    points: false,
    hall: false,
    black_card: false,
    svip: false,
    booking: false,
    access: false
  };
}
function validAirtableRecordId(value) {
  const recordId = String(value || "").trim();
  return /^rec[A-Za-z0-9]{14}$/.test(recordId) ? recordId : "";
}
function applyCareBackClaimToSession(session, result = {}) {
  session.campaign_code = "6-years-care-back";
  session.campaign_claim_id = String(result.claim_reference || "");
  session.campaign_claim_record_id = validAirtableRecordId(result.claim_record_id);
  session.campaign_claim_status = String(result.claim_status || "identity_verified");
  session.campaign_review_status = String(result.review_status || "pending");
  session.promo_code = String(result.personal_code || "");
  session.promo_status = String(result.code_status || "draft");
}
function careBackWishEligibility(session = {}) {
  if (!session.member_exists || !session.member_id || !session.identity_key) return "verification_required";
  if (session.liff_intent !== "promo" || session.promotion_campaign !== CARE_BACK_CAMPAIGN) return "not_eligible";
  if (!session.campaign_claim_id || !validAirtableRecordId(session.campaign_claim_record_id)) return "claim_required";
  if (["blocked", "rejected"].includes(session.campaign_claim_status)) return "not_eligible";
  if (["manual_review", "in_review", "blocked"].includes(session.campaign_review_status)) return "manual_review";
  return "wish_available";
}
function normalizeBirthdayWishInput(body) {
  const requestId = String(body.request_id || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{15,127}$/.test(requestId)) {
    return { ok: false, code: "BIRTHDAY_WISH_REQUEST_ID_INVALID", message: "A bounded request_id is required." };
  }
  const wishText = normalizeCustomerText(body.wish_text, 600);
  const wishOption = normalizeCustomerText(body.wish_option, 120);
  if (wishText === null || wishOption === null) {
    return { ok: false, code: "BIRTHDAY_WISH_CONTENT_INVALID", message: "Birthday Wish content is invalid." };
  }
  if (!wishText && !wishOption) {
    return { ok: false, code: "BIRTHDAY_WISH_CONTENT_REQUIRED", message: "Birthday Wish content is required." };
  }
  return { ok: true, requestId, wishText, wishOption };
}
function normalizeCustomerText(value, maxLength) {
  if (value === void 0 || value === null || value === "") return "";
  const text4 = String(value).replace(/\r\n?/g, "\n").trim();
  if (!text4 || [...text4].length > maxLength || /[<>]/.test(text4) || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text4)) return null;
  return text4;
}
function birthdayWishDisplay(language) {
  return language === "en" ? "MMD has received your birthday wish. Your message is saved privately and will be here when you return." : "MMD \u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13\u0E41\u0E25\u0E49\u0E27\u0E04\u0E23\u0E31\u0E1A \u0E02\u0E49\u0E2D\u0E04\u0E27\u0E32\u0E21\u0E19\u0E35\u0E49\u0E16\u0E39\u0E01\u0E40\u0E01\u0E47\u0E1A\u0E44\u0E27\u0E49\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E40\u0E1B\u0E47\u0E19\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27 \u0E41\u0E25\u0E30\u0E08\u0E30\u0E22\u0E31\u0E07\u0E2D\u0E22\u0E39\u0E48\u0E40\u0E21\u0E37\u0E48\u0E2D\u0E04\u0E38\u0E13\u0E01\u0E25\u0E31\u0E1A\u0E21\u0E32\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07";
}
function birthdayWishState(wish) {
  if (!wish) return "wish_available";
  if (wish.wish_status === "completed") return "completed";
  if (wish.wish_status === "submitted") return "submitted";
  return "manual_review";
}
function careBackWishResponse(state, wish, claim) {
  const response = { ok: true, state, grants: careBackNoGrants() };
  if (wish) {
    response.wish = {
      text: String(wish.wish_text || ""),
      option: String(wish.wish_option || ""),
      submitted_at: String(wish.submitted_at || "")
    };
  }
  if (state === "completed") {
    response.final_display = {
      message: String(wish?.public_display_text || birthdayWishDisplay(wish?.language)),
      next_action: "return_to_care_back"
    };
  }
  if (claim) response.claim = safeCareBackClaim(claim);
  return response;
}
function safeMemberProfile(input = {}) {
  return serializeCustomer360Profile(input);
}
function safeCareBackClaim(input = {}) {
  const code4 = /^[A-HJ-NP-Z2-9]{6}$/.test(String(input.personal_code || "")) ? String(input.personal_code) : "";
  const codeStatus = ["draft", "active", "expired", "used", "revoked", "invalid"].includes(String(input.code_status)) ? String(input.code_status) : "draft";
  const expiresAt = safeCustomerTimestamp(input.expires_at);
  const discountPercent = Number(input.discount_percent);
  const membershipBenefit = input.membership_benefit?.type === "membership_extension" && Number.isInteger(input.membership_benefit?.days) && input.membership_benefit.days > 0 ? {
    type: "membership_extension",
    days: input.membership_benefit.days,
    state: ["pending_application", "renewal_required"].includes(String(input.membership_benefit.state)) ? String(input.membership_benefit.state) : "pending_application"
  } : null;
  const pointsPolicy = Number.isInteger(input.points_policy?.rate_thb_per_point) && input.points_policy.rate_thb_per_point > 0 && Number.isInteger(input.points_policy?.renewal_bonus_points) && input.points_policy.renewal_bonus_points >= 0 ? {
    reconciliation_state: ["pending", "manual_review", "verified", "reconciliation_required"].includes(String(input.points_policy.reconciliation_state)) ? String(input.points_policy.reconciliation_state) : "pending",
    rate_thb_per_point: input.points_policy.rate_thb_per_point,
    renewal_bonus_points: input.points_policy.renewal_bonus_points,
    renewal_bonus_state: ["not_offered", "renewal_required", "payment_required", "pending_application", "applied"].includes(String(input.points_policy.renewal_bonus_state)) ? String(input.points_policy.renewal_bonus_state) : "not_offered"
  } : null;
  const personalizedBenefits2 = Array.isArray(input.personalized_benefits) ? input.personalized_benefits.map(safePersonalizedBenefit).filter(Boolean).slice(0, 4) : [];
  const couponWallet2 = safeCouponWallet(input.coupon_wallet);
  return {
    campaign_id: "6-years-care-back",
    claim_reference: String(input.claim_reference || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 64),
    claim_status: String(input.claim_status || "identity_verified").slice(0, 32),
    review_status: String(input.review_status || "pending").slice(0, 32),
    personal_code: code4,
    code_status: codeStatus,
    expires_at: expiresAt || null,
    discount_percent: Number.isFinite(discountPercent) && discountPercent > 0 && discountPercent <= 100 ? discountPercent : 0,
    coupon_state: ["ready", "wish_required", "renewal_required", "verification_required", "expired", "used", "revoked", "invalid"].includes(String(input.coupon_state)) ? String(input.coupon_state) : "verification_required",
    coupon_message: normalizeCustomerText(input.coupon_message, 220) || "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27\u0E08\u0E30\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E2B\u0E25\u0E31\u0E07 MMD \u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E40\u0E23\u0E35\u0E22\u0E1A\u0E23\u0E49\u0E2D\u0E22\u0E41\u0E25\u0E49\u0E27\u0E04\u0E23\u0E31\u0E1A",
    membership_benefit: membershipBenefit,
    points_policy: pointsPolicy,
    personalized_benefits: personalizedBenefits2,
    coupon_wallet: couponWallet2,
    wish_submitted: Boolean(input.wish_submitted),
    campaign_phase: ["birthday", "continuation", "legacy"].includes(String(input.campaign_phase)) ? String(input.campaign_phase) : null,
    campaign_phase_ends_at: safeCustomerTimestamp(input.campaign_phase_ends_at) || null,
    resumed: Boolean(input.resumed),
    single_use: true,
    benefit_state: codeStatus === "active" ? "coupon_ready" : "benefit_pending",
    message: codeStatus === "active" ? "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E2A\u0E48\u0E27\u0E19\u0E15\u0E31\u0E27\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E43\u0E0A\u0E49\u0E01\u0E31\u0E1A\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E23\u0E48\u0E27\u0E21\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 1 \u0E04\u0E23\u0E31\u0E49\u0E07 \u0E20\u0E32\u0E22\u0E43\u0E19\u0E23\u0E30\u0E22\u0E30\u0E40\u0E27\u0E25\u0E32\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E38\u0E04\u0E23\u0E31\u0E1A" : "MMD \u0E08\u0E30\u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E15\u0E32\u0E21\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E41\u0E25\u0E30\u0E01\u0E32\u0E23\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E17\u0E35\u0E48\u0E40\u0E01\u0E35\u0E48\u0E22\u0E27\u0E02\u0E49\u0E2D\u0E07\u0E04\u0E23\u0E31\u0E1A"
  };
}
function safePersonalizedBenefit(input = {}) {
  const type = String(input.type || "");
  const unit = String(input.unit || "");
  const value = Number(input.value);
  const allowed = {
    membership_extension: "days",
    points_bonus: "points",
    personal_coupon: "percent"
  };
  if (!allowed[type] || allowed[type] !== unit || !Number.isInteger(value) || value <= 0 || value > 1e4) return null;
  return { type, value, unit, state: String(input.state || "pending").replace(/[^a-z_]/g, "").slice(0, 32) || "pending" };
}
function safeCouponWallet(input = {}) {
  const status2 = ["ready", "wish_required", "renewal_required", "verification_required", "expired", "used", "revoked", "invalid"].includes(String(input.status)) ? String(input.status) : "verification_required";
  const code4 = /^[A-HJ-NP-Z2-9]{6}$/.test(String(input.code || "")) ? String(input.code) : "";
  const percent = Number(input.discount_percent);
  return {
    status: status2,
    code: code4,
    discount_percent: code4 && Number.isFinite(percent) && percent > 0 && percent <= 100 ? percent : 0,
    expires_at: code4 ? safeCustomerTimestamp(input.expires_at) || null : null,
    single_use: true
  };
}
function safeCustomerTimestamp(value) {
  const raw = String(value || "").trim();
  const parsed = Date.parse(raw);
  return raw && Number.isFinite(parsed) ? new Date(parsed).toISOString() : "";
}
async function keyedDigest(env, value) {
  const digest = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hmacKey(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(String(env.LIFF_SESSION_SECRET)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
function randomToken(bytes = 32) {
  const out = new Uint8Array(bytes);
  crypto.getRandomValues(out);
  return [...out].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function readJson(request) {
  const parsed = await readBoundedJsonObject(request, PUBLIC_JSON_BODY_MAX_BYTES);
  if (parsed.ok) return { ok: true, body: parsed.value };
  return {
    ok: false,
    response: json({ ok: false, error: { code: parsed.code, message: parsed.message } }, parsed.status)
  };
}
function normalizePath(pathname) {
  return pathname.toLowerCase().replace(/\/{2,}/g, "/");
}
function browserIdentityRejected() {
  return json({ ok: false, error: { code: "BROWSER_IDENTITY_REJECTED", message: "Browser-supplied identity fields are not accepted." } }, 400);
}
function unavailable2(code4) {
  return json({ ok: false, error: { code: code4, message: "LIFF identity foundation is not configured." } }, 503);
}
function gatewayStorageFailure(error) {
  const code4 = error instanceof LiffGatewayStorageError ? error.code : "LIFF_GATEWAY_STORAGE_UNAVAILABLE";
  return json({ ok: false, error: { code: code4, message: "LIFF session storage is temporarily unavailable." } }, 503);
}
function membershipRouteResponse(decision, destination, reasonCode, status2 = 200, cookies = []) {
  return json({ decision, destination, reason_code: reasonCode }, status2, { cookies });
}
async function commitMembershipRoute(env, auth, decision, destination, reasonCode, status2) {
  try {
    await commitRotatedSession(env, auth);
  } catch {
    return membershipRouteResponse("fail_closed", null, "session_commit_failed", 503);
  }
  return membershipRouteResponse(decision, destination, reasonCode, status2, [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]);
}
async function saveRotatedError(env, auth, code4, message, status2) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  const review2 = code4 === "MEMBER_PROFILE_NOT_FOUND" && auth.session.identity_recovery_state === "review_required";
  return json({ ok: false, error: { code: code4, message, ...review2 ? { review_required: true } : {} } }, status2, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function saveGatewayStateError(env, gatewayStore, auth, code4, message, status2) {
  try {
    await persistGatewaySession(env, gatewayStore, auth.session);
    await recordGatewayDecision(gatewayStore, auth.session);
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json({
    ok: false,
    data: await safeSessionView(gatewayStore, auth.session),
    error: { code: code4, message }
  }, status2, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] });
}
async function saveCareBackState(env, auth, state, wish, claim = null) {
  try {
    await commitRotatedSession(env, auth);
  } catch (error) {
    return gatewayStorageFailure(error);
  }
  return json(careBackWishResponse(state, wish, claim), 200, {
    cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)]
  });
}
async function saveBirthdayWishError(env, auth, error) {
  const code4 = error instanceof BirthdayWishStorageError ? error.code : "BIRTHDAY_WISH_STORAGE_UNAVAILABLE";
  const status2 = code4.endsWith("_CONFLICT") ? 409 : code4.endsWith("_INVALID") || code4 === "BIRTHDAY_WISH_CONTENT_REQUIRED" ? 400 : 503;
  return saveRotatedError(env, auth, code4, "Birthday Wish is temporarily unavailable.", status2);
}
function methodNotAllowed(methods) {
  return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: `${methods} required` } }, 405, { headers: { allow: methods } });
}
function authFailure(code4, message) {
  return { ok: false, response: json({ ok: false, error: { code: code4, message } }, 401, { cookies: clearLoginCookies() }) };
}
function apiHeaders2(methods = "POST,GET,OPTIONS") {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
    "access-control-allow-methods": methods,
    "access-control-allow-headers": "content-type",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-mmd-worker": WORKER2,
    "x-mmd-version": VERSION2
  };
}
function json(body, status2 = 200, options = {}) {
  const headers2 = new Headers({ ...apiHeaders2(), ...options.headers || {} });
  for (const cookie of options.cookies || []) headers2.append("set-cookie", cookie);
  return new Response(JSON.stringify(body), { status: status2, headers: headers2 });
}
function base64UrlEncode(value) {
  return base64UrlFromBytes(new TextEncoder().encode(value));
}
function base64UrlFromBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

// member-pages-worker/src/fixed-tier-expiry.js
var VIP_END = Date.parse("2027-08-31T23:59:59.999+07:00");

// shared/original-booking-evidence.mjs
var F = Object.freeze({ key: "fldrwYcKR7m01F3QC", client: "fldJS42gaiUmLkfaB", type: "fldaBUjLrcLmly7Tw", channel: "fldv1iiuqeOpe9m3a", date: "fldfH7hcGTzSCmPnh", review: "fldPP6tY8J4UTDJnJ", trigger: "fldrAADHp3H3Xw3yP", payload: "fldJRMAwwzxB9DlCi" });

// shared/payment-notification-outbox.mjs
var LEASE_MS = 5 * 6e4;
var MAX_AGE_MS = 23 * 36e5;

// shared/model-meeting-details.mjs
var MEETING_TRANSPORTS = Object.freeze(["grab_taxi", "private_car", "other"]);

// shared/model-travel-store.mjs
var TRAVEL_IMAGE_MAX = 5 * 1024 * 1024;
var TTL = 10 * 6e4;

// admin-worker/src/modelSessionContractV1.js
var MODEL_SESSION_STATES = Object.freeze([
  "offered",
  "offer_declined",
  "offer_expired",
  "confirmed",
  "en_route",
  "nearby",
  "arrived",
  "met_customer",
  "final_payment_pending",
  "final_payment_confirmed",
  "work_started",
  "work_finished",
  "separated",
  "under_review",
  "payout_pending",
  "closed"
]);
var MODEL_SESSION_STATE_SET = new Set(MODEL_SESSION_STATES);
var MODEL_SESSION_STATE_ALIASES = Object.freeze({
  assigned: "confirmed",
  traveling: "en_route",
  met: "met_customer",
  met_client: "met_customer",
  payment_pending: "final_payment_pending",
  payment_confirmed: "final_payment_confirmed",
  working: "work_started",
  finished: "work_finished",
  review: "under_review",
  payout: "payout_pending"
});
var MODEL_SESSION_ACTION_ALIASES = Object.freeze({
  go_en_route: "start_travel",
  accept_offer: "accept_job",
  decline_offer: "decline_job",
  finish_work: "mark_work_finished",
  mark_separated: "confirm_separated"
});
var MODEL_SESSION_PAGE_OWNERSHIP = Object.freeze([
  Object.freeze({
    path: "/model/session/offered",
    states: Object.freeze(["offered", "offer_declined", "offer_expired"])
  }),
  Object.freeze({
    path: "/model/session/assigned",
    states: Object.freeze(["confirmed"])
  }),
  Object.freeze({
    path: "/model/session/on-the-way",
    states: Object.freeze(["en_route", "nearby"])
  }),
  Object.freeze({
    path: "/model/session/arrival-payment",
    states: Object.freeze(["arrived", "met_customer", "final_payment_pending", "final_payment_confirmed"])
  }),
  Object.freeze({
    path: "/model/session/session-live",
    states: Object.freeze(["work_started"])
  }),
  Object.freeze({
    path: "/model/session/wrap-up",
    states: Object.freeze(["work_finished", "separated", "under_review", "payout_pending", "closed"])
  })
]);
var MODEL_SESSION_ALLOWED_ACTIONS = Object.freeze({
  offered: Object.freeze(["accept_job", "decline_job"]),
  offer_declined: Object.freeze([]),
  offer_expired: Object.freeze([]),
  confirmed: Object.freeze(["start_travel"]),
  en_route: Object.freeze(["mark_nearby", "mark_arrived", "send_eta", "report_wrong_location"]),
  nearby: Object.freeze(["mark_arrived", "send_eta", "report_wrong_location"]),
  arrived: Object.freeze(["mark_met_customer", "report_delay", "report_wrong_location"]),
  met_customer: Object.freeze(["mark_final_payment_pending", "request_payment_check"]),
  final_payment_pending: Object.freeze(["request_payment_check"]),
  final_payment_confirmed: Object.freeze(["start_work"]),
  work_started: Object.freeze(["mark_work_finished", "emergency"]),
  work_finished: Object.freeze(["confirm_separated"]),
  separated: Object.freeze(["request_review"]),
  under_review: Object.freeze(["mark_payout_pending"]),
  payout_pending: Object.freeze(["close_session"]),
  closed: Object.freeze([])
});
var MODEL_SESSION_TRANSITIONS = Object.freeze({
  accept_job: Object.freeze({
    from: Object.freeze(["offered"]),
    to: "confirmed"
  }),
  decline_job: Object.freeze({
    from: Object.freeze(["offered"]),
    to: "offer_declined"
  }),
  expire_offer: Object.freeze({
    from: Object.freeze(["offered"]),
    to: "offer_expired"
  }),
  start_travel: Object.freeze({
    from: Object.freeze(["confirmed"]),
    to: "en_route"
  }),
  mark_nearby: Object.freeze({
    from: Object.freeze(["en_route"]),
    to: "nearby"
  }),
  mark_arrived: Object.freeze({
    from: Object.freeze(["en_route", "nearby"]),
    to: "arrived"
  }),
  report_wrong_location: Object.freeze({ from: Object.freeze(["en_route", "nearby", "arrived"]), to: "en_route" }),
  mark_met_customer: Object.freeze({
    from: Object.freeze(["arrived"]),
    to: "met_customer"
  }),
  mark_final_payment_pending: Object.freeze({
    from: Object.freeze(["met_customer"]),
    to: "final_payment_pending"
  }),
  confirm_final_payment: Object.freeze({
    from: Object.freeze(["met_customer", "final_payment_pending"]),
    to: "final_payment_confirmed",
    requires: Object.freeze(["backend_official_payment_confirmation"])
  }),
  start_work: Object.freeze({
    from: Object.freeze(["final_payment_confirmed"]),
    to: "work_started",
    requires: Object.freeze(["current_state_recheck", "payments_worker_live_check"])
  }),
  mark_work_finished: Object.freeze({
    from: Object.freeze(["work_started"]),
    to: "work_finished"
  }),
  confirm_separated: Object.freeze({
    from: Object.freeze(["work_finished"]),
    to: "separated"
  }),
  request_review: Object.freeze({
    from: Object.freeze(["separated"]),
    to: "under_review"
  }),
  mark_payout_pending: Object.freeze({
    from: Object.freeze(["under_review"]),
    to: "payout_pending"
  }),
  close_session: Object.freeze({
    from: Object.freeze(["payout_pending"]),
    to: "closed"
  })
});
var MODEL_SESSION_HARD_RULES = Object.freeze({
  startWorkVisibleOnlyInState: "final_payment_confirmed",
  allowedActionsAreUiHintsOnly: true,
  postTransitionMustRecheckServerState: true,
  startWorkRequiresPaymentsWorkerLiveCheck: true,
  telegramLinksRequireShortLivedSignedLinks: true,
  flashUnlockMustNotUseSlipProofAlone: true
});

// admin-worker/src/model-reconfirm-guard.js
var ICT_OFFSET_MS = 7 * 60 * 60 * 1e3;
var GUARD_ACTIONS = Object.freeze({
  SEND: "send",
  SKIP: "skip",
  OWNER_ACTION: "owner_action",
  REVIEW_REQUIRED: "review_required"
});
var REASON_TEXT = Object.freeze({
  model_not_connected: ["\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E01\u0E32\u0E23\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D LINE \u0E02\u0E2D\u0E07\u0E42\u0E21\u0E40\u0E14\u0E25", "\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E42\u0E21\u0E40\u0E14\u0E25\u0E17\u0E32\u0E07\u0E0A\u0E48\u0E2D\u0E07\u0E17\u0E32\u0E07\u0E2D\u0E37\u0E48\u0E19\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E43\u0E2B\u0E49\u0E23\u0E31\u0E1A\u0E17\u0E23\u0E32\u0E1A\u0E07\u0E32\u0E19 \u0E2B\u0E23\u0E37\u0E2D\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E15\u0E48\u0E2D MY MODEL"],
  model_channel_unavailable: ["\u0E0A\u0E48\u0E2D\u0E07\u0E17\u0E32\u0E07\u0E2A\u0E48\u0E07\u0E02\u0E49\u0E2D\u0E04\u0E27\u0E32\u0E21\u0E42\u0E21\u0E40\u0E14\u0E25\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49", "\u0E15\u0E23\u0E27\u0E08\u0E01\u0E32\u0E23\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E0A\u0E48\u0E2D\u0E07\u0E17\u0E32\u0E07 LINE \u0E02\u0E2D\u0E07\u0E42\u0E21\u0E40\u0E14\u0E25 \u0E41\u0E25\u0E49\u0E27\u0E41\u0E08\u0E49\u0E07\u0E42\u0E21\u0E40\u0E14\u0E25\u0E14\u0E49\u0E27\u0E22\u0E15\u0E19\u0E40\u0E2D\u0E07"],
  assigned_model_missing: ["\u0E07\u0E32\u0E19\u0E19\u0E35\u0E49\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E23\u0E30\u0E1A\u0E38\u0E42\u0E21\u0E40\u0E14\u0E25", "\u0E40\u0E1B\u0E34\u0E14\u0E07\u0E32\u0E19\u0E41\u0E25\u0E30\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E42\u0E21\u0E40\u0E14\u0E25\u0E43\u0E2B\u0E49\u0E0A\u0E31\u0E14\u0E40\u0E08\u0E19"],
  assigned_model_ambiguous: ["\u0E07\u0E32\u0E19\u0E19\u0E35\u0E49\u0E1C\u0E39\u0E01\u0E01\u0E31\u0E1A\u0E42\u0E21\u0E40\u0E14\u0E25\u0E21\u0E32\u0E01\u0E01\u0E27\u0E48\u0E32\u0E2B\u0E19\u0E36\u0E48\u0E07\u0E04\u0E19 \u0E23\u0E30\u0E1A\u0E1A\u0E44\u0E21\u0E48\u0E40\u0E14\u0E32", "\u0E15\u0E23\u0E27\u0E08\u0E07\u0E32\u0E19\u0E41\u0E25\u0E30\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E42\u0E21\u0E40\u0E14\u0E25\u0E17\u0E35\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07\u0E40\u0E1E\u0E35\u0E22\u0E07\u0E04\u0E19\u0E40\u0E14\u0E35\u0E22\u0E27"],
  assigned_model_invalid: ["\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E21\u0E40\u0E14\u0E25\u0E43\u0E19\u0E07\u0E32\u0E19\u0E44\u0E21\u0E48\u0E16\u0E39\u0E01\u0E15\u0E49\u0E2D\u0E07", "\u0E15\u0E23\u0E27\u0E08\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E21\u0E40\u0E14\u0E25\u0E02\u0E2D\u0E07\u0E07\u0E32\u0E19\u0E19\u0E35\u0E49"],
  assigned_model_unreadable: ["\u0E2D\u0E48\u0E32\u0E19\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E21\u0E40\u0E14\u0E25\u0E02\u0E2D\u0E07\u0E07\u0E32\u0E19\u0E19\u0E35\u0E49\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49", "\u0E15\u0E23\u0E27\u0E08\u0E42\u0E21\u0E40\u0E14\u0E25\u0E02\u0E2D\u0E07\u0E07\u0E32\u0E19\u0E19\u0E35\u0E49\u0E43\u0E19\u0E23\u0E30\u0E1A\u0E1A"],
  job_date_invalid: ["\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E07\u0E32\u0E19\u0E2D\u0E48\u0E32\u0E19\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49", "\u0E15\u0E23\u0E27\u0E08\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E07\u0E32\u0E19\u0E02\u0E2D\u0E07 Session \u0E19\u0E35\u0E49"],
  send_failed_repeatedly: ["\u0E2A\u0E48\u0E07\u0E02\u0E49\u0E2D\u0E04\u0E27\u0E32\u0E21\u0E2B\u0E32\u0E42\u0E21\u0E40\u0E14\u0E25\u0E44\u0E21\u0E48\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E01\u0E31\u0E19", "\u0E15\u0E34\u0E14\u0E15\u0E48\u0E2D\u0E42\u0E21\u0E40\u0E14\u0E25\u0E14\u0E49\u0E27\u0E22\u0E15\u0E19\u0E40\u0E2D\u0E07\u0E41\u0E25\u0E49\u0E27\u0E15\u0E23\u0E27\u0E08\u0E0A\u0E48\u0E2D\u0E07\u0E17\u0E32\u0E07\u0E2A\u0E48\u0E07"]
});

// shared/public-session-extension-v1.mjs
var BANGKOK_TZ = "Asia/Bangkok";
var PACKAGE_RULES = Object.freeze({
  pick_me_up: Object.freeze({ mode: "flat", client: 790, worker: 550, midnight: "review" }),
  airport_please: Object.freeze({ mode: "flat", client: 790, worker: 550, midnight: "review" }),
  wait_for_me: Object.freeze({ mode: "flat", client: 790, worker: 550, midnight: "review" }),
  half_day_with_him: Object.freeze({ mode: "flat", client: 790, worker: 550, midnight: "review" }),
  cook_with_me: Object.freeze({ mode: "flat", client: 690, worker: 450, midnight: "review" }),
  dinner_made_for_you: Object.freeze({ mode: "flat", client: 690, worker: 450, midnight: "review" }),
  market_to_table: Object.freeze({ mode: "flat", client: 690, worker: 450, midnight: "review" }),
  private_table: Object.freeze({ mode: "flat", client: 690, worker: 450, midnight: "review" }),
  day_off_short: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  day_off_half_day: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  day_off_full_day: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  move_with_me: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  game_day: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  active_day: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  reset_with_me: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  wellness_day: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  slow_reset: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  business_lunch: Object.freeze({ mode: "clock", before: [1990, 1200], after00: [2490, 1550], after03: [2990, 1900] }),
  smart_presence: Object.freeze({ mode: "clock", before: [1990, 1200], after00: [2490, 1550], after03: [2990, 1900] }),
  context_day: Object.freeze({ mode: "clock", before: [1990, 1200], after00: [2490, 1550], after03: [2990, 1900] }),
  gallery_with_me: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  creative_city: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  creative_day: Object.freeze({ mode: "clock", before: [1690, 1e3], after00: [2190, 1350], after03: [2690, 1700] }),
  night_out: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  dinner_to_midnight: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  own_the_night: Object.freeze({ mode: "clock", before: [990, 650], after00: [1490, 1e3], after03: [1790, 1200] }),
  dinner_guest: Object.freeze({ mode: "clock", before: [1290, 850], after00: [1790, 1200], after03: [2090, 1400] }),
  event_partner: Object.freeze({ mode: "clock", before: [1290, 850], after00: [1790, 1200], after03: [2090, 1400] }),
  formal_evening: Object.freeze({ mode: "clock", before: [1290, 850], after00: [1790, 1200], after03: [2090, 1400] }),
  bangkok_with_me: Object.freeze({ mode: "clock", before: [1190, 800], after00: [1690, 1100], after03: [1990, 1300] }),
  local_bangkok: Object.freeze({ mode: "clock", before: [1190, 800], after00: [1690, 1100], after03: [1990, 1300] }),
  your_bangkok_day: Object.freeze({ mode: "clock", before: [1190, 800], after00: [1690, 1100], after03: [1990, 1300] })
});
var formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BANGKOK_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});
function localParts(date) {
  const parts = Object.fromEntries(formatter.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute)
  };
}
function nextMinute(date) {
  return new Date(date.getTime() + 6e4);
}
function isUnsafeOvernightContinuation(originalEnd, requestedEnd) {
  const origin = localParts(originalEnd);
  for (let t = new Date(originalEnd); t < requestedEnd; t = nextMinute(t)) {
    const p = localParts(t);
    if (p.hour >= 6 && p.hour < 12 && (p.date !== origin.date || origin.hour < 6 || origin.hour >= 18)) return true;
  }
  return false;
}
var PUBLIC_EXTENSION_INTERNALS = Object.freeze({ PACKAGE_RULES, localParts, isUnsafeOvernightContinuation });

// member-pages-worker/src/member-app-session-extension.js
var API = "https://api.airtable.com/v0";
var EXT_TABLE_DEFAULT = "tblbIhMUXMAYlXmpi";
var SESSIONS_DEFAULT = "tblC98mKWbzmPuNzX";
var PAYMENTS_DEFAULT = "tblWGGJJOx5eBvBZJ";
var PAYOUT_DEFAULT = "tbl2624vwyWkOeP0y";
var EF = Object.freeze({
  requestId: "fldWgNAnDzvKFPqgK",
  session: "fldJgynlVTWudlHAq",
  sessionId: "fldYkRVUJkztQ2ThT",
  kind: "flddIurJJZlZHmOtg",
  status: "fld2mTgTg7JZePg9z",
  lane: "fld14fjGt8shKWb73",
  packageCode: "fldO8jptuBhZi6gZd",
  originalEnd: "fld4eFaGprFvrcFrm",
  requestedEnd: "fldVsKOtXr1SP3plX",
  minutes: "fldJBdPuy1jhUwtrk",
  customerAmount: "fldkGgu84J4sQjxfg",
  modelPayout: "fldDdV5lu1GNWrbZZ",
  policy: "fld0otgJgiw1ZXJb1",
  requestNote: "fld4JDK7pbPPx7nBv",
  modelNote: "fldLalD8oFLEV0EV0",
  modelAt: "fldPCYvCRPCTbold6",
  paymentRef: "fldQHdL9CPy52I7aX",
  paymentStage: "fldBbN30nVWgAdZnc",
  paymentVerifiedAt: "fldDXMFpqv9h1kdF5",
  mmdConfirmedAt: "fldnIGX0Cr90NjKS1",
  createdAt: "fldMxXMJpo1zhSofK",
  updatedAt: "fldd3BmpwWa8ylpeb",
  idempotency: "fldudZC4mExHcwQMm",
  audit: "fldSWvZLwv0Uswtu4",
  paymentUrl: "fld5dDpTX3wZHinLq",
  payoutAdjustmentId: "fldPvkTnIw9iHFykM",
  sessionPatchAt: "fld0KR4NfVr7bJCZu",
  confirmedEnd: "fld87sZVYMsT9BlQ7",
  paymentCheckAt: "fldrxFAMis8KsMzpT"
});
var PF = Object.freeze({
  ref: "fldOO6SY49iDw8VBZ",
  amount: "fldvCSwrUW8OMAooS",
  status: "fldEJ1hmm7KwWuI6q",
  verification: "fldJ7a0Ube9F0bmRy",
  sessionId: "fld2wdhBvc8xrV6y5",
  stage: "fldrr9g8ZZjqAbdKQ",
  type: "fldydUWHhqVLMkNSC",
  officialAt: "fldPNK6qgxCSdaJRM",
  officialRef: "flddkMKy5H8RbFwt9"
});
function clean9(v, max = 4e3) {
  return String(v == null ? "" : v).trim().slice(0, max);
}
function code3(v) {
  return clean9(v, 120).toLowerCase().replace(/[\s-]+/g, "_");
}
function formula2(v) {
  return String(v || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
function amount(v) {
  const n = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round((n + Number.EPSILON) * 100) / 100 : null;
}
function table(env, key, fallback) {
  return clean9(env[key] || fallback, 200);
}
async function afetch(env, url, init = {}) {
  if (!clean9(env.AIRTABLE_API_KEY) || !clean9(env.AIRTABLE_BASE_ID)) throw new Error("airtable_not_ready");
  const req = new Request(url, { ...init, headers: { authorization: `Bearer ${clean9(env.AIRTABLE_API_KEY)}`, "content-type": "application/json", accept: "application/json", ...init.headers || {} } });
  const res = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`airtable_${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}
function baseUrl(env, tableName3) {
  return `${API}/${encodeURIComponent(clean9(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(tableName3)}`;
}
async function list2(env, tableName3, filterByFormula, maxRecords = 20, sortField = "") {
  const url = new URL(baseUrl(env, tableName3));
  url.searchParams.set("maxRecords", String(maxRecords));
  if (filterByFormula) url.searchParams.set("filterByFormula", filterByFormula);
  if (sortField) {
    url.searchParams.set("sort[0][field]", sortField);
    url.searchParams.set("sort[0][direction]", "desc");
  }
  const d = await afetch(env, url.toString());
  return Array.isArray(d.records) ? d.records : [];
}
async function getById(env, tableName3, id) {
  return afetch(env, `${baseUrl(env, tableName3)}/${encodeURIComponent(id)}`);
}
async function patch(env, tableName3, id, fields, typecast = false) {
  return afetch(env, `${baseUrl(env, tableName3)}/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ fields, typecast }) });
}
async function create(env, tableName3, fields, typecast = false) {
  const d = await afetch(env, baseUrl(env, tableName3), { method: "POST", body: JSON.stringify({ records: [{ fields }], typecast }) });
  return d.records?.[0] || null;
}
function sessionEndIso(f = {}) {
  const raw = clean9(f.end_time || f["End Time"], 120);
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const date = clean9(f.job_date || f["Session Date"], 20);
  const m = raw.match(/^(\d{1,2}):(\d{2})/);
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && m) {
    const p = Date.parse(`${date}T${m[1].padStart(2, "0")}:${m[2]}:00+07:00`);
    if (Number.isFinite(p)) return new Date(p).toISOString();
  }
  return "";
}
function safeExtension(record) {
  if (!record) return null;
  const f = record.fields || {};
  return {
    request_id: clean9(f[EF.requestId], 180),
    request_kind: code3(f[EF.kind]),
    status: code3(f[EF.status]),
    original_end_at: clean9(f[EF.originalEnd], 120) || null,
    requested_end_at: clean9(f[EF.requestedEnd], 120) || null,
    requested_minutes: Number.isFinite(Number(f[EF.minutes])) ? Number(f[EF.minutes]) : null,
    customer_amount_thb: amount(f[EF.customerAmount]),
    payment_ref: clean9(f[EF.paymentRef], 220) || null,
    payment_stage: code3(f[EF.paymentStage]) || null,
    customer_payment_url: safePaymentUrl(f[EF.paymentUrl]),
    model_decision_at: clean9(f[EF.modelAt], 120) || null,
    payment_verified_at: clean9(f[EF.paymentVerifiedAt], 120) || null,
    mmd_confirmed_at: clean9(f[EF.mmdConfirmedAt], 120) || null,
    confirmed_end_at: clean9(f[EF.confirmedEnd], 120) || null
  };
}
function safePaymentUrl(value) {
  try {
    const u = new URL(clean9(value, 8192));
    if (u.protocol !== "https:" || u.hostname !== "mmdbkk.com" || u.pathname !== "/pay/checkout" || u.hash) return null;
    const keys = [...u.searchParams.keys()];
    if (keys.length !== 1 || keys[0] !== "t" || !u.searchParams.get("t")) return null;
    return u.toString();
  } catch {
    return null;
  }
}
async function paymentRecord(env, paymentRef) {
  if (!paymentRef) return null;
  const rows = await list2(env, table(env, "AIRTABLE_TABLE_PAYMENTS", PAYMENTS_DEFAULT), `{Payment Reference}='${formula2(paymentRef)}'`, 2);
  return rows.length === 1 ? rows[0] : null;
}
function paymentVerified(record, extension) {
  const f = record?.fields || {}, ef = extension?.fields || {};
  const expectedRef = clean9(ef[EF.paymentRef], 220), expectedSession = clean9(ef[EF.sessionId], 220), expectedAmount = amount(ef[EF.customerAmount]);
  const ref = clean9(f[PF.ref] || f["Payment Reference"] || f.payment_ref, 220);
  const sid = clean9(f[PF.sessionId] || f.session_id, 220);
  const gotAmount = amount(f[PF.amount] ?? f.Amount ?? f.amount_thb);
  const stage = code3(f[PF.stage] || f.payment_stage || f[PF.type] || f.payment_type);
  const status2 = code3(f[PF.status] || f["Payment Status"] || f.payment_status);
  const verification = code3(f[PF.verification] || f["Verification Status"] || f.verification_status);
  const officialRef = clean9(f[PF.officialRef] || f.official_verification_ref, 220);
  return ref === expectedRef && sid === expectedSession && gotAmount === expectedAmount && stage === "extension" && (/* @__PURE__ */ new Set(["paid", "completed", "success"])).has(status2) && (/* @__PURE__ */ new Set(["verified", "official_verified", "approved"])).has(verification) && (!officialRef || officialRef === expectedRef);
}
async function findPayoutAdjustment(env, adjustmentId) {
  const rows = await list2(env, table(env, "AIRTABLE_TABLE_MODEL_PAYOUT_ADJUSTMENTS", PAYOUT_DEFAULT), `{adjustment_id}='${formula2(adjustmentId)}'`, 2);
  return rows.length === 1 ? rows[0] : null;
}
async function finalizeVerifiedExtension(env, session, extension) {
  const ef = extension.fields || {}, now = (/* @__PURE__ */ new Date()).toISOString();
  if (code3(ef[EF.status]) === "mmd_confirmed") return extension;
  if (!["payment_required", "payment_pending", "payment_verified", "model_approved"].includes(code3(ef[EF.status]))) return extension;
  const payment = await paymentRecord(env, clean9(ef[EF.paymentRef], 220));
  await patch(env, table(env, "AIRTABLE_TABLE_SESSION_EXTENSION_REQUESTS", EXT_TABLE_DEFAULT), extension.id, { [EF.paymentCheckAt]: now });
  if (!paymentVerified(payment, extension)) {
    if (payment && code3(ef[EF.status]) !== "payment_pending") {
      return patch(env, table(env, "AIRTABLE_TABLE_SESSION_EXTENSION_REQUESTS", EXT_TABLE_DEFAULT), extension.id, { [EF.status]: "payment_pending", [EF.updatedAt]: now }, true);
    }
    return extension;
  }
  const current = await getById(env, table(env, "AIRTABLE_TABLE_SESSIONS", SESSIONS_DEFAULT), session.id);
  const currentEnd = sessionEndIso(current.fields || {});
  const original = clean9(ef[EF.originalEnd], 120), requested = clean9(ef[EF.requestedEnd], 120);
  if (currentEnd !== original && currentEnd !== requested) {
    return patch(env, table(env, "AIRTABLE_TABLE_SESSION_EXTENSION_REQUESTS", EXT_TABLE_DEFAULT), extension.id, {
      [EF.status]: "review_required",
      [EF.updatedAt]: now,
      [EF.paymentVerifiedAt]: now,
      [EF.audit]: JSON.stringify({ schema: "public_session_extension_v1", reason: "session_end_changed_after_request", current_end_at: currentEnd, original_end_at: original, requested_end_at: requested })
    }, true);
  }
  const payoutId = clean9(ef[EF.payoutAdjustmentId], 180) || `payout_${clean9(ef[EF.requestId], 180).replace(/^ext_/, "ext_")}`;
  let adjustment = await findPayoutAdjustment(env, payoutId);
  const basePayout = amount(current.fields?.pay_model_thb) ?? 0, extra = amount(ef[EF.modelPayout]) ?? 0;
  if (!adjustment) {
    adjustment = await create(env, table(env, "AIRTABLE_TABLE_MODEL_PAYOUT_ADJUSTMENTS", PAYOUT_DEFAULT), {
      adjustment_id: payoutId,
      Session: [session.id],
      session_id: clean9(ef[EF.sessionId], 180),
      model_name: clean9(current.fields?.model_name || current.fields?.["Assigned Model"], 160),
      direction: "add",
      adjustment_type: "overtime",
      amount_thb: extra,
      payout_before_thb: basePayout,
      payout_after_thb: basePayout + extra,
      note: `Public Session Extension ${clean9(ef[EF.requestId], 180)} \xB7 ${clean9(ef[EF.originalEnd], 120)} \u2192 ${clean9(ef[EF.requestedEnd], 120)}`,
      created_by: "member-pages-worker:public_session_extension_v1",
      created_at: now,
      source: "public_session_extension_v1",
      idempotency_key: clean9(ef[EF.idempotency], 220)
    }, true);
  }
  if (currentEnd === original) {
    await patch(env, table(env, "AIRTABLE_TABLE_SESSIONS", SESSIONS_DEFAULT), session.id, { end_time: requested });
  }
  return patch(env, table(env, "AIRTABLE_TABLE_SESSION_EXTENSION_REQUESTS", EXT_TABLE_DEFAULT), extension.id, {
    [EF.status]: "mmd_confirmed",
    [EF.paymentVerifiedAt]: now,
    [EF.mmdConfirmedAt]: now,
    [EF.sessionPatchAt]: now,
    [EF.confirmedEnd]: requested,
    [EF.payoutAdjustmentId]: payoutId,
    [EF.updatedAt]: now,
    [EF.audit]: JSON.stringify({ schema: "public_session_extension_v1", event: "mmd_confirmed", payment_ref: clean9(ef[EF.paymentRef], 220), payout_adjustment_id: payoutId, official_end_at: requested })
  }, true);
}
var MEMBER_EXTENSION_INTERNALS = Object.freeze({ sessionEndIso, paymentVerified, safeExtension, finalizeVerifiedExtension });

// member-pages-worker/src/member-app-api-runtime.js
var API_PREFIX = "/api/member/app/";
var SESSION_COOKIE2 = "__Host-mmd_liff_session";
var ROUTES2 = /* @__PURE__ */ new Set([
  `${API_PREFIX}dashboard`,
  `${API_PREFIX}profile`,
  `${API_PREFIX}membership`,
  `${API_PREFIX}points`,
  `${API_PREFIX}coupons`,
  `${API_PREFIX}history`,
  `${API_PREFIX}care`
]);
function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function asString(value, max = 240) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function cookieValue2(request, name) {
  const raw = String(request.headers.get("cookie") || "");
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function canonicalMemberPaymentUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const keys = [...url.searchParams.keys()];
    if (url.protocol !== "https:" || url.hostname !== "mmdbkk.com" || url.port || url.username || url.password || url.hash) return "";
    if (!["/pay/checkout", "/sigil/pay"].includes(url.pathname)) return "";
    if (keys.length !== 1 || keys[0] !== "t" || !asString(url.searchParams.get("t"), 8192)) return "";
    return url.toString();
  } catch {
    return "";
  }
}
function paymentSnapshotFromSession(session = {}) {
  const selected = asObject(session.selected_package);
  const renewal = asObject(session.renewal_offer);
  const amountValue = session.payment_amount_thb ?? renewal.amount_thb ?? selected.amount_thb;
  const amount2 = Number(amountValue);
  const packageCode = asString(session.payment_package_code || renewal.package_code || selected.package_code, 80).toLowerCase().replace(/[^a-z0-9_-]+/g, "");
  return {
    paymentRef: asString(session.payment_ref, 220) || null,
    sessionId: asString(session.payment_intent_session_id || session.session_id, 220) || null,
    paymentStage: asString(session.payment_stage, 80) || null,
    packageCode: packageCode || null,
    amountThb: Number.isFinite(amount2) && amount2 > 0 && amount2 <= 1e8 ? Math.round(amount2 * 100) / 100 : null,
    bindingStatus: asString(session.payment_binding_status, 80) || null,
    customerPaymentUrl: canonicalMemberPaymentUrl(session.customer_payment_url) || null,
    createdAt: asString(session.payment_intent_created_at, 80) || null
  };
}
async function loadMemberAppSessionState(request, env = {}, { throwOnUnavailable = false } = {}) {
  const store = env.LIFF_IDENTITY_KV;
  const secret = String(env.LIFF_SESSION_SECRET || "");
  const token7 = cookieValue2(request, SESSION_COOKIE2);
  if (!token7) return null;
  if (!store?.get || secret.length < 32) {
    if (throwOnUnavailable) throw Error("session_unavailable");
    return null;
  }
  try {
    const hash = await hmacHex(secret, `session:${token7}`);
    const sessionKey2 = `liff:session:${hash}`;
    const session = await store.get(sessionKey2, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = asString(session.line_user_id, 160);
    if (!/^U[a-f0-9]{32}$/i.test(lineUserId)) return null;
    return { store, sessionKey: sessionKey2, session, lineUserId };
  } catch (error) {
    if (throwOnUnavailable) throw error;
    return null;
  }
}
async function readMemberAppSession(request, env = {}, options = {}) {
  const state = await loadMemberAppSessionState(request, env, options);
  if (!state) return null;
  return {
    lineUserId: state.lineUserId,
    memberExists: state.session.member_exists === true,
    readGraceOnly: state.session.read_grace_only === true,
    memberId: asString(state.session.member_id, 160) || null,
    memberProfile: asObject(state.session.member_profile),
    paymentSnapshot: paymentSnapshotFromSession(state.session),
    identityRecoveryState: asString(state.session.identity_recovery_state, 64) || null
  };
}
var MEMBER_PAYMENT_SNAPSHOT_INTERNALS = Object.freeze({
  canonicalMemberPaymentUrl,
  paymentSnapshotFromSession
});

// member-pages-worker/src/booking-member-binding.js
var DEADLINE_MS = 3e3;
var MAX_PAGES = 20;
var unavailable3 = () => ({ ok: false, status: 503, error: "public_identity_unavailable" });
var reviewRequired = () => ({ ok: false, status: 403, error: "public_identity_review_required" });
var object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
function normalizedMemberId(value) {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value)) return "";
  const id = value.trim();
  return id && id.length <= 160 ? id : "";
}
function currentMemberId(row, configuredMemberField) {
  const ids = /* @__PURE__ */ new Set();
  for (const name of /* @__PURE__ */ new Set([configuredMemberField, "member_id", "Member ID", "auth_member_id"])) {
    const value = row.fields[name];
    if (value === void 0 || value === null || value === "") continue;
    const id = normalizedMemberId(value);
    if (!id) return "";
    ids.add(id);
  }
  if (ids.size > 1) return "";
  return ids.size === 1 ? [...ids][0] : "mmd_rec_" + row.id;
}
function configured(env, name, fallback) {
  const value = env[name] === void 0 ? fallback : env[name];
  if (typeof value !== "string" || !value.trim() || /[{}\u0000-\u001f\u007f]/.test(value)) throw Error("identity_configuration");
  return value.trim();
}
async function verifyBookingMemberBinding(env, verifiedLineUserId, sessionMemberId, { requirePaymentMember = false, includeContactFields = false, curatedRead = false } = {}) {
  const memberId = normalizedMemberId(sessionMemberId);
  if (typeof verifiedLineUserId !== "string" || !/^U[0-9a-f]{32}$/i.test(verifiedLineUserId) || !memberId) return reviewRequired();
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return unavailable3();
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      readCurrentBinding(env, verifiedLineUserId, memberId, controller.signal, requirePaymentMember, includeContactFields, curatedRead),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(unavailable3());
        }, DEADLINE_MS);
      })
    ]);
  } catch {
    return unavailable3();
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
async function readCurrentBinding(env, uid, memberId, signal, requirePaymentMember, includeContactFields, curatedRead) {
  const table2 = env.AIRTABLE_TABLE_MEMBERS_ID === void 0 ? configured(env, "AIRTABLE_TABLE_MEMBERS", "Members") : configured(env, "AIRTABLE_TABLE_MEMBERS_ID", "Members");
  const lineField = configured(env, "AIRTABLE_MEMBERS_LINE_USER_ID_FIELD", "line_id");
  const memberField = configured(env, "AIRTABLE_MEMBERS_MEMBER_ID_FIELD", "member_id");
  if (lineField === memberField) throw Error("identity_configuration");
  const offsets = /* @__PURE__ */ new Set();
  const rows = [];
  let offset = "";
  for (let pageCount = 0; pageCount < MAX_PAGES; pageCount++) {
    if (signal.aborted) throw Error("identity_timeout");
    const params = new URLSearchParams({ filterByFormula: `{${lineField}}=${JSON.stringify(uid)}`, pageSize: "100" });
    if (offset) params.set("offset", offset);
    const url = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}?${params}`;
    const redirect = curatedRead === true && !requirePaymentMember ? "manual" : "error";
    const init = { method: "GET", headers: { authorization: "Bearer " + env.AIRTABLE_API_KEY }, signal, redirect };
    const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(new Request(url, init)) : fetch(url, init));
    if (signal.aborted || !response.ok) throw Error("identity_unavailable");
    const page2 = await response.json();
    if (signal.aborted || !object(page2) || !Array.isArray(page2.records)) throw Error("identity_malformed");
    if (Object.hasOwn(page2, "offset") && (typeof page2.offset !== "string" || !page2.offset || page2.offset.length > 4096)) throw Error("identity_incomplete");
    for (const row of page2.records) {
      if (!object(row) || typeof row.id !== "string" || !/^rec[A-Za-z0-9]{14,24}$/.test(row.id) || !object(row.fields)) throw Error("identity_malformed");
      if (row.fields[lineField] !== uid || currentMemberId(row, memberField) !== memberId) return reviewRequired();
      rows.push(row);
      if (rows.length > 1) return reviewRequired();
    }
    if (!Object.hasOwn(page2, "offset")) {
      if (rows.length !== 1) return reviewRequired();
      if (!requirePaymentMember) return { ok: true, memberId, ...includeContactFields ? { contactFields: rows[0].fields } : {} };
      const { id, fields } = rows[0];
      const emails = [...new Set([fields["Contact Email"], fields.email].filter(Boolean).map((value) => String(value).trim().toLowerCase()))];
      if (fields.member_id !== memberId || emails.length !== 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emails[0])) return reviewRequired();
      const address = JSON.stringify(emails[0]);
      const query = new URLSearchParams({
        filterByFormula: `OR(LOWER({Contact Email}&"")=${address},LOWER({email}&"")=${address})`,
        maxRecords: "2"
      });
      const url2 = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}?${query}`;
      const init2 = { method: "GET", headers: { authorization: "Bearer " + env.AIRTABLE_API_KEY }, signal, redirect: "error" };
      const response2 = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(new Request(url2, init2)) : fetch(url2, init2));
      if (!response2.ok) throw Error("identity_unavailable");
      const result = await response2.json();
      if (!Array.isArray(result?.records) || result.offset || result.records.length !== 1 || result.records[0]?.id !== id) return reviewRequired();
      return { ok: true, memberId, memberRecordId: id };
    }
    offset = page2.offset;
    if (offsets.has(offset)) throw Error("identity_incomplete");
    offsets.add(offset);
  }
  throw Error("identity_incomplete");
}

// payments-worker/care-back-premium90-authority.mjs
var ADD_MS = 90 * 864e5;

// scripts/care-back-phase2-premium-preview.mjs
var LEGACY_START = Date.parse("2026-10-01T00:00:00+07:00");
var LEGACY_CONFIRMED_BEFORE_MS = Date.parse("2026-12-04T00:00:00+07:00");
var FINAL_CALL_START_MS = Date.parse("2026-11-27T00:00:00+07:00");
var PHASE2_CONFIRMED_BEFORE_MS = Date.parse("2027-01-01T00:00:00+07:00");

// member-pages-worker/src/vfinal-care-back.js
var premium = { id: "care-back-premium90", title: "\u0E42\u0E1A\u0E19\u0E31\u0E2A\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38 Premium" };
var review = { ...premium, state: "review_required" };

// member-pages-worker/src/member-coupon-presentation.js
function projectCouponPresentation(coupon, now = Date.now()) {
  const result = { ...coupon };
  const expiry = Date.parse(coupon.expiresAt || "");
  if (coupon.state === "issued" && Number.isFinite(expiry) && expiry <= now) result.state = "expired";
  delete result.redeemUrl;
  delete result.actionUrl;
  if (result.state === "issued") result.actionUrl = "/member/liff?intent=status&view=coupons";
  if (result.wishRequired === true && ["checking", "eligible"].includes(result.state)) result.actionUrl = "/promotion/6-years-care-back/wish";
  return result;
}

// shared/membership-promotion-policy.mjs
var CARE_BACK_START_AT = "2026-08-01T00:00:00+07:00";
var CARE_BACK_START_MS = Date.parse(CARE_BACK_START_AT);
var OCTOBER_PUBLIC_ENDS_BEFORE = "2026-11-01T00:00:00+07:00";
var NOVEMBER_START_AT = "2026-11-01T00:00:00+07:00";
var NOVEMBER_START_MS = Date.parse(NOVEMBER_START_AT);
var RENEWAL_BONUS_RECONFIRMED_AT = "2026-11-04T16:00:00+07:00";
var RENEWAL_BONUS_RECONFIRMED_MS = Date.parse(RENEWAL_BONUS_RECONFIRMED_AT);
var PROMO_PUBLIC_ENDS_BEFORE = "2026-12-01T00:00:00+07:00";
var PROMO_HONORED_BEFORE = "2027-01-01T00:00:00+07:00";
var PROMO_HONORED_BEFORE_MS = Date.parse(PROMO_HONORED_BEFORE);
var DECEMBER_PHASE2_START_AT = "2026-12-03T00:00:00+07:00";
var PRIVATE_CARE_BACK = Object.freeze({
  standard: Object.freeze({
    code: "care_back_private_standard_2026",
    bonus_days: 180,
    bonus_years: 0,
    label: "CARE BACK +180 days"
  }),
  premium: Object.freeze({
    code: "care_back_private_premium_2026",
    bonus_days: 0,
    bonus_years: 1,
    label: "CARE BACK +1 year"
  })
});
var NOVEMBER_RETURNING_CARE_BACK = Object.freeze({
  bonus_days: 0,
  bonus_years: 0,
  bonus_months: 6,
  label: "CARE BACK +6 months"
});
var PRIVATE_RENEWAL_BASE_YEARS = Object.freeze({ standard: 1, premium: 1 });
function privateRenewalBaseYears(packageCode) {
  return PRIVATE_RENEWAL_BASE_YEARS[token6(packageCode)] || 0;
}
function privateRenewalPriceEligible(timing) {
  return timing?.expiry_known === true && (timing.active === true || timing.expired_within_90_days === true);
}
function privateRenewalTiming(expireAtValue, renewalAtValue) {
  const renewalAt = new Date(renewalAtValue);
  const expiry = new Date(expireAtValue || "invalid");
  if (!Number.isFinite(renewalAt.getTime())) return null;
  const knownExpiry = Number.isFinite(expiry.getTime());
  const active = knownExpiry && expiry > renewalAt;
  const oneYearAfterExpiry = knownExpiry ? new Date(expiry) : null;
  if (oneYearAfterExpiry) addBangkokCalendarYears(oneYearAfterExpiry, 1);
  return {
    expiry_known: knownExpiry,
    active,
    expired_within_90_days: knownExpiry && !active && renewalAt.getTime() - expiry.getTime() <= 90 * 864e5,
    expired_less_than_one_year: knownExpiry && !active && renewalAt < oneYearAfterExpiry,
    expired_one_year_or_more: knownExpiry && !active && renewalAt >= oneYearAfterExpiry,
    start_at: (active ? expiry : renewalAt).toISOString(),
    expired_over_one_year: !!oneYearAfterExpiry && oneYearAfterExpiry < renewalAt
  };
}
function currentPrivateMembershipPromotion({ package_code = "", paid_at = "", action = "", existing_member = false, prior_expire_at = "" } = {}) {
  const packageCode = token6(package_code);
  const paidMs = Date.parse(String(paid_at || ""));
  if (!Number.isFinite(paidMs) || paidMs < CARE_BACK_START_MS || paidMs >= PROMO_HONORED_BEFORE_MS) return null;
  if (token6(action) === "signup" && existing_member === false) {
    if (packageCode === "standard" && paidMs >= Date.parse(DECEMBER_PHASE2_START_AT)) {
      return { ...PRIVATE_CARE_BACK.standard, code: "care_back_first_standard_december_2026", starts_at: DECEMBER_PHASE2_START_AT };
    }
    return packageCode === "premium" ? { code: "private_premium_signup_total_two_years_2026", total_years: 2, bonus_days: 0, bonus_years: 0, label: "Premium signup total 2 years", starts_at: CARE_BACK_START_AT } : null;
  }
  if (existing_member !== true) return null;
  const timing = privateRenewalTiming(prior_expire_at, paid_at);
  if (!timing?.expiry_known) return null;
  const actionCode = token6(action);
  if (actionCode === "renewal" && paidMs >= RENEWAL_BONUS_RECONFIRMED_MS) {
    const policy2 = PRIVATE_CARE_BACK[packageCode];
    return policy2 ? {
      ...policy2,
      code: `reconfirmed_${policy2.code}`,
      starts_at: RENEWAL_BONUS_RECONFIRMED_AT,
      ends_before: OCTOBER_PUBLIC_ENDS_BEFORE,
      honored_before: PROMO_HONORED_BEFORE
    } : null;
  }
  if (paidMs >= NOVEMBER_START_MS) {
    if (actionCode !== "renewal" && !(actionCode === "signup" && !timing.active)) return null;
    return Object.hasOwn(PRIVATE_CARE_BACK, packageCode) ? {
      ...NOVEMBER_RETURNING_CARE_BACK,
      code: `november_returning_${packageCode}_2026`,
      starts_at: NOVEMBER_START_AT,
      ends_before: PROMO_PUBLIC_ENDS_BEFORE,
      honored_before: PROMO_HONORED_BEFORE
    } : null;
  }
  if (actionCode !== "renewal" || timing.expired_one_year_or_more) return null;
  const policy = PRIVATE_CARE_BACK[packageCode];
  return policy ? { ...policy, code: `october_prepaid_${packageCode}_2026`, starts_at: CARE_BACK_START_AT, ends_before: OCTOBER_PUBLIC_ENDS_BEFORE, honored_before: PROMO_HONORED_BEFORE } : null;
}
function addBangkokCalendarYears(date, years) {
  date.setTime(date.getTime() + 7 * 60 * 60 * 1e3);
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  date.setUTCMonth(month);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  date.setTime(date.getTime() - 7 * 60 * 60 * 1e3);
  return date;
}
function token6(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

// member-pages-worker/src/renewal-offer.js
var PACKAGE_POLICY = Object.freeze({
  standard: Object.freeze({
    label: "Standard",
    years: privateRenewalBaseYears("standard"),
    base_amount_thb: 1e3,
    base_price_rule: "private_standard_renewal"
  }),
  premium: Object.freeze({
    label: "Premium",
    years: privateRenewalBaseYears("premium"),
    base_amount_thb: 2500,
    base_price_rule: "private_premium_renewal"
  })
});
function canonicalRenewalPackageFromTier(value) {
  const tier = String(value || "").trim().toLowerCase();
  if (tier === "standard") return "standard";
  if (tier === "premium") return "premium";
  return "";
}
function renewalPriceForSpend(packageCode, spendThb) {
  const code4 = String(packageCode || "").trim().toLowerCase();
  const policy = PACKAGE_POLICY[code4];
  if (!policy) return null;
  const spend = Number(spendThb);
  const verifiedSpend = Number.isFinite(spend) && spend > 0 ? Math.round((spend + Number.EPSILON) * 100) / 100 : 0;
  return {
    package_code: code4,
    package_label: policy.label,
    amount_thb: policy.base_amount_thb,
    service_spend_365_thb: verifiedSpend,
    price_rule: policy.base_price_rule,
    membership_years: policy.years
  };
}
async function resolveCanonicalRenewalOffer(env = {}, session = {}, now = /* @__PURE__ */ new Date()) {
  if (String(session?.liff_intent || "").trim().toLowerCase() !== "renew" || session?.member_exists !== true) {
    return { status: "not_applicable", reason: "renewal_member_session_required" };
  }
  const packageCode = canonicalRenewalPackageFromTier(session?.member_profile?.tier);
  if (!packageCode) return { status: "review_required", reason: "renewal_current_package_not_supported" };
  if (["blocked", "suspended", "revoked", "pending_review", "under_review"].includes(
    String(session?.member_profile?.membership_status || "").trim().toLowerCase()
  )) {
    return { status: "review_required", reason: "membership_review" };
  }
  const timing = privateRenewalTiming(session?.member_profile?.membership_expires_at, now);
  if (!timing?.expiry_known) return { status: "review_required", reason: "canonical_expiry_required" };
  if (!privateRenewalPriceEligible(timing)) return { status: "review_required", reason: "renewal_expired_over_90_days_review_required" };
  const term = { membership_years: PACKAGE_POLICY[packageCode].years, membership_start_at: timing.start_at };
  const lineUserId = canonicalLineId4(session?.line_user_id);
  if (!lineUserId) return { status: "review_required", reason: "renewal_line_identity_required" };
  return {
    status: "ready",
    ...renewalPriceForSpend(packageCode, 0),
    service_spend_365_thb: null,
    ...term,
    price_rule: timing.active ? `active_advance_${packageCode}` : `expired_within_90_days_${packageCode}`,
    history_status: timing.active ? "not_required_for_advance" : "not_required_for_90_day_renewal",
    discount_verified: true,
    // Provisional bonus at quote time; payment writer re-evaluates canonical paid_at.
    promotion: currentPrivateMembershipPromotion({ package_code: packageCode, paid_at: now.toISOString(), action: "renewal", existing_member: true, prior_expire_at: session.member_profile.membership_expires_at }),
    promotion_requires_verified_payment: true
  };
}
function canonicalLineId4(value) {
  const lineId = String(value || "").trim();
  return /^U[0-9a-f]{32}$/i.test(lineId) ? lineId : "";
}

// member-pages-worker/src/liff-payment-binding.js
var PAYMENT_INTENT_PATHS2 = /* @__PURE__ */ new Set([
  "/member/api/liff/payment-intent",
  "/member/api/liff/payment-intent/"
]);
var SESSION_COOKIE3 = "__Host-mmd_liff_session";
var PAYMENT_TIMEOUT_MS = 8e3;
var LIFF_SESSION_TTL_SECONDS = 15 * 60;
var PAYMENTS_INTENT_URL = "https://payments.internal/v1/pay/verify";
var CANONICAL_STATUS_ROUTE = "/member/payments";
var CONTRACT_UNAVAILABLE = "PAYMENT_TOKEN_CONTRACT_UNAVAILABLE";
var liff_payment_binding_default = {
  async fetch(request, env = {}, ctx) {
    if (!isLiffPaymentIntentRequest(request)) return liff_identity_foundation_default.fetch(request, env, ctx);
    const replay = request.clone();
    const guardedResponse = await liff_identity_foundation_default.fetch(request, env, ctx);
    return completeValidatedLiffPaymentIntent(replay, guardedResponse, env);
  }
};
function isLiffPaymentIntentRequest(request) {
  if (!(request instanceof Request) || request.method !== "POST") return false;
  let path;
  try {
    path = new URL(request.url).pathname.toLowerCase().replace(/\/{2,}/g, "/");
  } catch {
    return false;
  }
  return PAYMENT_INTENT_PATHS2.has(path);
}
async function completeValidatedLiffPaymentIntent(request, guardedResponse, env = {}) {
  if (!isLiffPaymentIntentRequest(request) || !(guardedResponse instanceof Response)) return guardedResponse;
  const guardedPayload = await guardedResponse.clone().json().catch(() => null);
  if (guardedResponse.status !== 503 || guardedPayload?.error?.code !== CONTRACT_UNAVAILABLE) return guardedResponse;
  if (!isNoGrantEnvelope(guardedPayload?.data?.grants)) return failClosed(guardedResponse, "LIFF_PAYMENT_GUARD_INVALID", "Payment setup could not be verified safely.", 503);
  if (!env.PAYMENTS_WORKER?.fetch) return failClosed(guardedResponse, "PAYMENTS_WORKER_BINDING_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  if (!env.LIFF_IDENTITY_KV || !String(env.LIFF_SESSION_SECRET || "").trim()) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  }
  const browserBody = await request.clone().json().catch(() => null);
  const requestedPackage = normalizePackageCode3(browserBody?.package_code);
  const requestedStage = normalizeRequestedStage(browserBody?.payment_stage);
  if (!requestedPackage || !requestedStage) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_REQUEST_INVALID", "Payment setup could not be verified safely.", 400);
  }
  const rotatedToken = responseCookieValue(guardedResponse, SESSION_COOKIE3);
  if (!rotatedToken) return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  const sessionKey2 = `liff:session:${await keyedDigest2(env.LIFF_SESSION_SECRET, `session:${rotatedToken}`)}`;
  const session = await env.LIFF_IDENTITY_KV.get(sessionKey2, "json").catch(() => null);
  if (!validRotatedSession(session)) return failClosed(guardedResponse, "LIFF_PAYMENT_SESSION_UNAVAILABLE", "Payment setup is temporarily unavailable.", 503);
  const selected = session.selected_package;
  let amountThb = Number(selected?.amount_thb);
  if (!selected || normalizePackageCode3(selected.package_code) !== requestedPackage || selected.requires_manual_review === true || !Number.isFinite(amountThb) || amountThb <= 0 || !String(session.session_id || "").trim()) {
    return failClosed(guardedResponse, "LIFF_PAYMENT_SELECTION_INVALID", "Select an eligible package first.", 409);
  }
  let renewalOffer = null;
  if (String(session.liff_intent || "").trim().toLowerCase() === "renew") {
    try {
      renewalOffer = await resolveCanonicalRenewalOffer(env, session);
    } catch {
      renewalOffer = { status: "review_required", reason: "renewal_offer_resolution_failed" };
    }
    if (renewalOffer?.status !== "ready") {
      return failClosed(guardedResponse, "LIFF_RENEWAL_OFFER_UNAVAILABLE", "Renewal pricing could not be verified safely.", 503);
    }
    if (normalizePackageCode3(renewalOffer.package_code) !== requestedPackage) {
      return failClosed(guardedResponse, "LIFF_RENEWAL_PACKAGE_CHANGE_REQUIRES_MEMBERSHIP_FLOW", "Package changes must use the membership flow.", 409);
    }
    amountThb = Number(renewalOffer.amount_thb);
    if (!Number.isFinite(amountThb) || amountThb <= 0) {
      return failClosed(guardedResponse, "LIFF_RENEWAL_OFFER_INVALID", "Renewal pricing could not be verified safely.", 503);
    }
  }
  const canonicalStage = "membership";
  const upstream = await callPaymentsWorker(env, {
    session_id: String(session.session_id).trim(),
    payment_stage: canonicalStage,
    amount: amountThb,
    package_code: requestedPackage,
    notes: paymentIntentNote(session, requestedStage, renewalOffer)
  });
  if (!upstream.ok) {
    return failClosed(guardedResponse, upstream.code, "Payment setup is temporarily unavailable.", upstream.status);
  }
  const payment = validateCanonicalPayment(upstream.payload, session.session_id);
  if (session.liff_intent === "signup" && upstream.payload?.amount !== amountThb) {
    return failClosed(guardedResponse, "LIFF_SIGNUP_PAYMENT_AMOUNT_MISMATCH", "Payment setup could not be verified safely.", 409);
  }
  if (!payment.ok) {
    return failClosed(guardedResponse, "PAYMENTS_WORKER_CONTRACT_INVALID", "Payment setup is temporarily unavailable.", 502);
  }
  const gatewayStore = getLiffGatewayStore(env);
  if (!gatewayStore || !String(session.gateway_record_id || "").trim()) {
    return failClosed(guardedResponse, "LIFF_GATEWAY_STORAGE_NOT_CONFIGURED", "Payment setup is temporarily unavailable.", 503);
  }
  try {
    await gatewayStore.upsertSession({
      session_id: session.session_id,
      payment_intent_session_id: payment.session_id,
      requested_package: requestedPackage,
      renewal_amount_thb: amountThb
    }, session.gateway_record_id);
    session.payment_intent_session_id = payment.session_id;
    session.payment_binding_status = "canonical_pending";
    session.payment_ref = payment.payment_ref;
    session.payment_stage = canonicalStage;
    session.payment_package_code = requestedPackage;
    session.payment_amount_thb = amountThb;
    session.customer_payment_url = payment.customer_payment_url;
    session.payment_intent_created_at = (/* @__PURE__ */ new Date()).toISOString();
    session.route_after_liff = CANONICAL_STATUS_ROUTE;
    session.next_screen_key = "payment_start";
    if (renewalOffer?.status === "ready") {
      session.renewal_offer = {
        package_code: renewalOffer.package_code,
        amount_thb: amountThb,
        price_rule: safeCode(renewalOffer.price_rule),
        history_status: String(renewalOffer.history_status || "").slice(0, 40)
      };
    }
    const remainingSeconds = Math.ceil((Number(session.expires_at || 0) - Date.now()) / 1e3);
    const ttl = Math.min(LIFF_SESSION_TTL_SECONDS, Math.max(60, remainingSeconds));
    await env.LIFF_IDENTITY_KV.put(sessionKey2, JSON.stringify(session), { expirationTtl: ttl });
  } catch {
    return failClosed(guardedResponse, "LIFF_PAYMENT_STATE_PERSIST_FAILED", "Payment setup is temporarily unavailable.", 503);
  }
  return successFromGuard(guardedResponse, guardedPayload, {
    payment_ref: payment.payment_ref,
    session_id: payment.session_id,
    payment_stage: canonicalStage,
    package_code: requestedPackage,
    amount_thb: amountThb,
    payment_status: "pending",
    verification_status: "pending",
    customer_payment_url: payment.customer_payment_url,
    redirect_to: payment.customer_payment_url,
    renewal_price_rule: renewalOffer?.status === "ready" ? safeCode(renewalOffer.price_rule) : "",
    renewal_history_status: renewalOffer?.status === "ready" ? String(renewalOffer.history_status || "").slice(0, 40) : "",
    unified_payment_flow: "v1"
  });
}
async function callPaymentsWorker(env, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PAYMENT_TIMEOUT_MS);
  try {
    const response = await env.PAYMENTS_WORKER.fetch(new Request(PAYMENTS_INTENT_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-mmd-source": "member-pages-worker"
      },
      body: JSON.stringify(body),
      signal: controller.signal
    }));
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true) {
      return {
        ok: false,
        status: response.status >= 500 ? 503 : 502,
        code: response.status >= 500 ? "PAYMENTS_WORKER_UNAVAILABLE" : "PAYMENTS_WORKER_INTENT_REJECTED"
      };
    }
    return { ok: true, payload };
  } catch (error) {
    return {
      ok: false,
      status: 503,
      code: error?.name === "AbortError" ? "PAYMENTS_WORKER_TIMEOUT" : "PAYMENTS_WORKER_UNAVAILABLE"
    };
  } finally {
    clearTimeout(timeout);
  }
}
function validateCanonicalPayment(payload, expectedSessionId) {
  const paymentRef = safeToken(payload?.payment_ref, 220);
  const sessionId = String(payload?.session_id || "").trim();
  const customerPaymentUrl = canonicalSigilPayUrl(payload?.customer_payment_url);
  if (payload?.unified_payment_flow !== "v1" || !paymentRef || !sessionId || sessionId !== String(expectedSessionId || "").trim() || !customerPaymentUrl) {
    return { ok: false };
  }
  return {
    ok: true,
    payment_ref: paymentRef,
    session_id: sessionId,
    customer_payment_url: customerPaymentUrl
  };
}
function canonicalSigilPayUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.hostname !== "mmdbkk.com" || url.port || url.username || url.password || url.pathname !== "/sigil/pay" || url.hash || [...url.searchParams.keys()].some((key) => key !== "t") || !safeToken(url.searchParams.get("t"), 8192)) return "";
    return url.toString();
  } catch {
    return "";
  }
}
function paymentIntentNote(session, requestedStage, renewalOffer = null) {
  const intent = String(session?.liff_intent || "unknown").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 40) || "unknown";
  const parts = [`source=line_liff`, `intent=${intent}`, `requested_stage=${requestedStage}`];
  if (renewalOffer?.status === "ready") {
    const priceRule = safeCode(renewalOffer.price_rule);
    const spend = Number(renewalOffer.service_spend_365_thb);
    if (priceRule) parts.push(`renewal_price_rule=${priceRule}`);
    if (typeof renewalOffer.service_spend_365_thb === "number" && Number.isFinite(spend) && spend >= 0) parts.push(`service_spend_365_thb=${Math.round((spend + Number.EPSILON) * 100) / 100}`);
  }
  return parts.join(";");
}
function normalizeRequestedStage(value) {
  const stage = String(value || "").trim().toLowerCase();
  return stage === "membership" || stage === "renewal" ? stage : "";
}
function normalizePackageCode3(value) {
  const code4 = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{1,62}$/.test(code4) ? code4 : "";
}
function safeCode(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120);
}
function validRotatedSession(session) {
  return Boolean(session && typeof session === "object" && Number(session.expires_at || 0) > Date.now() && String(session.session_id || "").trim());
}
function isNoGrantEnvelope(grants) {
  if (!grants || typeof grants !== "object") return false;
  return grants.membership === false && grants.points === false && grants.payment_status === false && grants.private_access === false;
}
function responseCookieValue(response, name) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [response.headers.get("set-cookie") || ""];
  for (const cookie of cookies) {
    const first3 = String(cookie || "").split(";", 1)[0];
    const index = first3.indexOf("=");
    if (index <= 0 || first3.slice(0, index) !== name) continue;
    return safeToken(first3.slice(index + 1), 8192);
  }
  return "";
}
function safeToken(value, max) {
  const token7 = String(value || "").trim();
  return token7 && token7.length <= max && /^[A-Za-z0-9._~-]+$/.test(token7) ? token7 : "";
}
async function keyedDigest2(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function successFromGuard(guardedResponse, guardedPayload, payment) {
  const headers2 = new Headers(guardedResponse.headers);
  headers2.set("content-type", "application/json; charset=utf-8");
  headers2.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  const baseData = guardedPayload?.data && typeof guardedPayload.data === "object" ? guardedPayload.data : {};
  const grants = isNoGrantEnvelope(baseData.grants) ? baseData.grants : { membership: false, points: false, payment_status: false, private_access: false };
  const data = {
    ...baseData,
    next_screen_key: "payment_start",
    route_after_liff: CANONICAL_STATUS_ROUTE,
    payment_binding_status: "canonical_pending",
    redirect_to: payment.redirect_to,
    customer_payment_url: payment.customer_payment_url,
    payment_ref: payment.payment_ref,
    payment_summary: {
      package_code: payment.package_code,
      amount_thb: payment.amount_thb,
      payment_stage: payment.payment_stage,
      payment_status: payment.payment_status,
      verification_status: payment.verification_status,
      ...payment.renewal_price_rule ? { renewal_price_rule: payment.renewal_price_rule } : {},
      ...payment.renewal_history_status ? { renewal_history_status: payment.renewal_history_status } : {}
    },
    unified_payment_flow: payment.unified_payment_flow,
    grants
  };
  return new Response(JSON.stringify({ ok: true, data }), { status: 200, headers: headers2 });
}
function failClosed(guardedResponse, code4, message, status2 = 503) {
  const headers2 = new Headers(guardedResponse.headers);
  headers2.set("content-type", "application/json; charset=utf-8");
  headers2.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
  return new Response(JSON.stringify({
    ok: false,
    error: { code: code4, message },
    grants: { membership: false, points: false, payment_status: false, private_access: false }
  }), { status: status2, headers: headers2 });
}

// member-pages-worker/src/liff-stable-session-binding.js
var SESSION_COOKIE4 = "__Host-mmd_liff_session";
var READ_GRACE_MS = 3e4;
var KV_GRACE_TTL_SECONDS = 60;
var MIN_KV_TTL_SECONDS = 60;
var MAX_SESSION_TTL_SECONDS = 30 * 60;
function normalizePath2(value) {
  const path = String(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/+$/g, "") : path;
}
function isRotatingSessionPath(request) {
  if (!(request instanceof Request)) return false;
  let path;
  try {
    path = normalizePath2(new URL(request.url).pathname).toLowerCase();
  } catch {
    return false;
  }
  if (path === "/member/api/liff/mms/history") return false;
  return path === "/api/member/dashboard" || path.startsWith("/member/api/liff/");
}
function cookieValue3(request, name) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
function responseCookieValue2(response, name) {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [response.headers.get("set-cookie") || ""];
  for (const cookie of cookies) {
    const first3 = String(cookie || "").split(";", 1)[0];
    const index = first3.indexOf("=");
    if (index <= 0 || first3.slice(0, index) !== name) continue;
    return first3.slice(index + 1).trim();
  }
  return "";
}
async function hmacHex2(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(secret || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function sessionKey(env, token7) {
  const secret = String(env.LIFF_SESSION_SECRET || "").trim();
  if (secret.length < 32 || !token7) return "";
  return `liff:session:${await hmacHex2(secret, `session:${token7}`)}`;
}
async function readSnapshot(request, env) {
  if (!env.LIFF_IDENTITY_KV?.get || !isRotatingSessionPath(request)) return null;
  const token7 = cookieValue3(request, SESSION_COOKIE4);
  const key = await sessionKey(env, token7);
  if (!key) return null;
  try {
    const session = await env.LIFF_IDENTITY_KV.get(key, "json");
    if (!session || typeof session !== "object" || Number(session.expires_at || 0) <= Date.now()) return null;
    if (session.read_grace_only === true && Number(session.read_grace_expires_at || 0) <= Date.now()) return null;
    return { token: token7, key, session };
  } catch {
    return null;
  }
}
function staleWriteResponse() {
  return Response.json({
    ok: false,
    error: {
      code: "LIFF_SESSION_INVALID",
      message: "LIFF session was superseded. Refresh My MMD before continuing."
    }
  }, {
    status: 401,
    headers: {
      "cache-control": "no-store",
      "set-cookie": `${SESSION_COOKIE4}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`,
      "x-mmd-liff-session-overlap": "stale-write-rejected-v1"
    }
  });
}
async function scrubRotatedSession(env, token7) {
  const key = await sessionKey(env, token7);
  if (!key || !env.LIFF_IDENTITY_KV?.get || !env.LIFF_IDENTITY_KV?.put) return false;
  const session = await env.LIFF_IDENTITY_KV.get(key, "json").catch(() => null);
  if (!session || typeof session !== "object" || Number(session.expires_at || 0) <= Date.now()) return false;
  if (session.read_grace_only !== true && !session.read_grace_expires_at && !session.superseded_at) return true;
  const current = { ...session };
  delete current.read_grace_only;
  delete current.read_grace_expires_at;
  delete current.superseded_at;
  const remaining = Math.ceil((Number(current.expires_at || 0) - Date.now()) / 1e3);
  const ttl = Math.max(MIN_KV_TTL_SECONDS, Math.min(MAX_SESSION_TTL_SECONDS, remaining));
  await env.LIFF_IDENTITY_KV.put(key, JSON.stringify(current), { expirationTtl: ttl });
  return true;
}
async function restoreReadGrace(env, snapshot) {
  if (!snapshot?.key || !snapshot?.session || !env.LIFF_IDENTITY_KV?.put) return false;
  const now = Date.now();
  const originalExpiry = Number(snapshot.session.expires_at || 0);
  if (!Number.isFinite(originalExpiry) || originalExpiry <= now) return false;
  const graceExpiry = Math.min(originalExpiry, now + READ_GRACE_MS);
  if (graceExpiry <= now) return false;
  const grace = {
    ...snapshot.session,
    read_grace_only: true,
    read_grace_expires_at: graceExpiry,
    superseded_at: now,
    expires_at: graceExpiry
  };
  await env.LIFF_IDENTITY_KV.put(snapshot.key, JSON.stringify(grace), { expirationTtl: KV_GRACE_TTL_SECONDS });
  return true;
}
function withOverlapHeader(response, value) {
  if (!(response instanceof Response)) return response;
  const headers2 = new Headers(response.headers);
  headers2.set("x-mmd-liff-session-overlap", value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: headers2 });
}
var liff_stable_session_binding_default = {
  ...liff_payment_binding_default,
  async fetch(request, env = {}, ctx) {
    if (!isRotatingSessionPath(request)) return liff_payment_binding_default.fetch(request, env, ctx);
    const snapshot = await readSnapshot(request, env);
    if (snapshot?.session?.read_grace_only === true && request.method !== "GET") {
      return staleWriteResponse();
    }
    const response = await liff_payment_binding_default.fetch(request, env, ctx);
    if (request.method !== "GET" || !snapshot) return response;
    const rotatedToken = responseCookieValue2(response, SESSION_COOKIE4);
    if (!rotatedToken || rotatedToken === snapshot.token) return response;
    try {
      await scrubRotatedSession(env, rotatedToken);
      await restoreReadGrace(env, snapshot);
      return withOverlapHeader(response, "read-only-30s-v1");
    } catch (error) {
      console.warn({
        event: "liff_read_overlap_restore_failed",
        failure_class: String(error?.message || error || "unknown").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80)
      });
      return response;
    }
  }
};
var LIFF_STABLE_SESSION_INTERNALS = Object.freeze({
  READ_GRACE_MS,
  isRotatingSessionPath,
  readSnapshot,
  restoreReadGrace,
  scrubRotatedSession
});

// member-pages-worker/src/care-back-phase1-recovery.js
var AIRTABLE_API6 = "https://api.airtable.com/v0";
var CAMPAIGN_ID3 = "6-years-care-back";
var SESSION_COOKIE5 = "__Host-mmd_liff_session";
var RECOVERY_TABLE_DEFAULT = "MMD \u2014 CARE BACK Recovery Authorizations";
var PROMO_TABLE_DEFAULT = "MMD \u2014 Promo Codes";
var LINE_ID_RE = /^U[0-9a-f]{32}$/i;
var CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
async function readCareBackPhase1RecoveryForRequest(request, env = {}) {
  const session = await readSignedLineSession(request, env);
  if (!session?.lineUserId) return null;
  return readCareBackPhase1Recovery(env, session.lineUserId);
}
async function readCareBackPhase1Recovery(env = {}, lineUserId = "") {
  const line = clean10(lineUserId);
  if (!LINE_ID_RE.test(line) || !configured2(env)) return null;
  const table2 = clean10(env.AIRTABLE_TABLE_CARE_BACK_RECOVERY_AUTHORIZATIONS || RECOVERY_TABLE_DEFAULT);
  const formula3 = `AND({line_user_id}=${formulaString9(line)},{campaign_id}=${formulaString9(CAMPAIGN_ID3)},{approval_status}=${formulaString9("issued")},{wish_equivalent_completed}=TRUE())`;
  const authorizations = await list3(env, table2, formula3, 2);
  if (!authorizations.length) return null;
  if (authorizations.length !== 1) throw recoveryError("CARE_BACK_RECOVERY_CONFLICT");
  const auth = authorizations[0];
  const fields = auth.fields || {};
  const code4 = clean10(fields.coupon_code);
  if (!CODE_RE.test(code4)) throw recoveryError("CARE_BACK_RECOVERY_CODE_INVALID");
  const linkedPromoIds = Array.isArray(fields["Promo Code"]) ? fields["Promo Code"].map(clean10).filter(Boolean) : [];
  if (linkedPromoIds.length !== 1) throw recoveryError("CARE_BACK_RECOVERY_PROMO_CONFLICT");
  const promoTable = clean10(env.AIRTABLE_TABLE_CARE_BACK_PROMO_CODES || env.AIRTABLE_TABLE_CARE_BACK_PROMO_CODES_ID || PROMO_TABLE_DEFAULT);
  const promo = await getRecord(env, promoTable, linkedPromoIds[0]);
  if (!promo?.id) throw recoveryError("CARE_BACK_RECOVERY_PROMO_MISSING");
  const promoFields = promo.fields || {};
  if (clean10(promoFields.code) !== code4 || clean10(promoFields.campaign_code) !== CAMPAIGN_ID3) {
    throw recoveryError("CARE_BACK_RECOVERY_PROMO_CONFLICT");
  }
  return normalizeRecovery(auth, promo);
}
function memberAppRecoveryCoupons(recovery) {
  if (!recovery) return [];
  const state = recovery.customer_state === "ready" ? "issued" : recovery.customer_state === "used" ? "used" : recovery.customer_state === "expired" ? "expired" : "unavailable";
  return [{
    id: `care-back-recovery-${recovery.recovery_id}`,
    title: "CARE BACK",
    description: state === "issued" ? "\u0E04\u0E39\u0E1B\u0E2D\u0E07\u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E08\u0E32\u0E01\u0E0A\u0E48\u0E27\u0E07\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23\u0E02\u0E31\u0E14\u0E02\u0E49\u0E2D\u0E07 \xB7 \u0E23\u0E30\u0E1A\u0E1A\u0E08\u0E30\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E2A\u0E48\u0E27\u0E19\u0E25\u0E14\u0E08\u0E23\u0E34\u0E07\u0E40\u0E21\u0E37\u0E48\u0E2D\u0E08\u0E2D\u0E07" : null,
    state,
    approvedDiscountPercent: recovery.approved_discount_percent,
    issuedAt: recovery.activated_at,
    expiresAt: recovery.expires_at,
    reference: recovery.code,
    recovery: true
  }];
}
function memberAppRecoveryCare(recovery) {
  if (!recovery) return null;
  const payload = {
    stage: recovery.customer_state === "ready" ? "wish_saved" : recovery.customer_state === "used" ? "approved" : "unavailable",
    approvedDiscountPercent: recovery.approved_discount_percent,
    note: recovery.customer_state === "ready" ? "MMD \u0E01\u0E39\u0E49\u0E04\u0E37\u0E19\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C CARE BACK \u0E08\u0E32\u0E01\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23/\u0E01\u0E32\u0E23\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E2D\u0E27\u0E22\u0E1E\u0E23\u0E0A\u0E48\u0E27\u0E07\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E02\u0E31\u0E14\u0E02\u0E49\u0E2D\u0E07\u0E41\u0E25\u0E49\u0E27" : null,
    recovery: true
  };
  if (recovery.wish_text) {
    payload.wish = {
      text: recovery.wish_text,
      option: null,
      submittedAt: recovery.evidence_at || recovery.activated_at,
      status: "completed",
      recovery: true
    };
  }
  return payload;
}
function normalizeRecovery(auth, promo) {
  const fields = auth.fields || {};
  const promoFields = promo.fields || {};
  const status2 = clean10(promoFields.status).toLowerCase();
  const activatedAt = safeTimestamp2(promoFields.activated_at || fields.activated_at);
  const expiresAt = safeTimestamp2(promoFields.expires_at || fields.expires_at);
  const usedCount = Math.max(0, Number(promoFields.used_count || 0) || 0);
  const now = Date.now();
  const expiredByClock = Boolean(expiresAt && Date.parse(expiresAt) <= now);
  const customerState = usedCount >= 1 || status2 === "used" ? "used" : status2 === "expired" || expiredByClock ? "expired" : ["revoked", "invalid"].includes(status2) ? status2 : status2 === "active" ? "ready" : "unavailable";
  const approved = Number(promoFields.approved_discount_percent);
  return {
    recovery_record_id: auth.id,
    recovery_id: clean10(fields.recovery_id),
    line_user_id: clean10(fields.line_user_id),
    display_name: clean10(fields.display_name),
    evidence_kind: clean10(fields.evidence_kind),
    evidence_at: safeTimestamp2(fields.approved_at),
    wish_text: clean10(fields.wish_text).slice(0, 600) || null,
    wish_equivalent_completed: fields.wish_equivalent_completed === true,
    code: clean10(promoFields.code || fields.coupon_code),
    code_status: status2,
    customer_state: customerState,
    activated_at: activatedAt,
    expires_at: expiresAt,
    approved_discount_percent: Number.isFinite(approved) && approved > 0 && approved <= 10 ? approved : null,
    promo_record_id: promo.id,
    authorization_fields: fields
  };
}
function customerWallet(recovery) {
  return {
    status: recovery.customer_state,
    code: recovery.code,
    approved_discount_percent: recovery.approved_discount_percent,
    discount_percent: recovery.approved_discount_percent || 0,
    activated_at: recovery.activated_at,
    expires_at: recovery.expires_at,
    single_use: true,
    recovery: true
  };
}
async function readSignedLineSession(request, env) {
  const token7 = cookieValue4(request, SESSION_COOKIE5);
  const secret = clean10(env.LIFF_SESSION_SECRET);
  if (!token7 || secret.length < 32 || !env.LIFF_IDENTITY_KV?.get) return null;
  try {
    const hash = await hmacHex3(secret, `session:${token7}`);
    const session = await env.LIFF_IDENTITY_KV.get(`liff:session:${hash}`, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const lineUserId = clean10(session.line_user_id);
    return LINE_ID_RE.test(lineUserId) ? { lineUserId } : null;
  } catch {
    return null;
  }
}
async function hmacHex3(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function cookieValue4(request, name) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index >= 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
function configured2(env) {
  return Boolean(clean10(env.AIRTABLE_API_KEY) && clean10(env.AIRTABLE_BASE_ID));
}
async function list3(env, table2, filterByFormula, maxRecords = 2) {
  const url = new URL(`${AIRTABLE_API6}/${encodeURIComponent(clean10(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}`);
  url.searchParams.set("filterByFormula", filterByFormula);
  url.searchParams.set("maxRecords", String(maxRecords));
  const response = await airtableFetch(env, url.toString());
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload?.records)) throw recoveryError("CARE_BACK_RECOVERY_STORAGE_UNAVAILABLE");
  return payload.records;
}
async function getRecord(env, table2, recordId) {
  if (!/^rec[A-Za-z0-9]{14}$/.test(clean10(recordId))) throw recoveryError("CARE_BACK_RECOVERY_STORAGE_MALFORMED");
  const url = `${AIRTABLE_API6}/${encodeURIComponent(clean10(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table2)}/${encodeURIComponent(clean10(recordId))}`;
  const response = await airtableFetch(env, url);
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.id || !payload?.fields) throw recoveryError("CARE_BACK_RECOVERY_STORAGE_UNAVAILABLE");
  return payload;
}
async function airtableFetch(env, url, init = {}) {
  const headers2 = new Headers(init.headers || {});
  headers2.set("authorization", `Bearer ${clean10(env.AIRTABLE_API_KEY)}`);
  headers2.set("accept", "application/json");
  return env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(new Request(url, { ...init, headers: headers2 })) : fetch(url, { ...init, headers: headers2 });
}
function formulaString9(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function safeTimestamp2(value) {
  const text4 = clean10(value);
  return text4 && Number.isFinite(Date.parse(text4)) ? new Date(text4).toISOString() : null;
}
function clean10(value) {
  return String(value ?? "").trim();
}
function recoveryError(code4) {
  const error = new Error(code4);
  error.code = code4;
  return error;
}
var CARE_BACK_PHASE1_RECOVERY_INTERNALS = Object.freeze({
  normalizeRecovery,
  customerWallet,
  readSignedLineSession
});

// member-pages-worker/src/member-app-api.js
var SESSION_COOKIE6 = "__Host-mmd_liff_session";
var CARE_PATHS = /* @__PURE__ */ new Set(["/api/member/app/care", "/api/member/app/care/"]);
var COUPON_PATHS = /* @__PURE__ */ new Set(["/api/member/app/coupons", "/api/member/app/coupons/"]);
var WISH_TABLE_DEFAULT = "tblvMJjYXy29mgDLb";
function cookieValue5(request, name) {
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return "";
}
async function hmacHex4(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(secret || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value || "")));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function readWishIdentitySnapshot(request, env = {}) {
  const secret = String(env.LIFF_SESSION_SECRET || "");
  const token7 = cookieValue5(request, SESSION_COOKIE6);
  if (!env.LIFF_IDENTITY_KV?.get || secret.length < 32 || !token7) return null;
  try {
    const sessionHash = await hmacHex4(secret, `session:${token7}`);
    const session = await env.LIFF_IDENTITY_KV.get(`liff:session:${sessionHash}`, "json");
    if (!session || Number(session.expires_at || 0) <= Date.now()) return null;
    const identityKey = String(session.identity_key || "").trim().toLowerCase();
    const memberId = String(session.member_id || "").trim();
    if (session.member_exists !== true || !memberId || !/^[a-f0-9]{64}$/.test(identityKey)) return null;
    const memberProfile = session.member_profile && typeof session.member_profile === "object" && !Array.isArray(session.member_profile) ? session.member_profile : {};
    return { identityKey, memberId, memberProfile };
  } catch {
    return null;
  }
}
function formulaString10(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function sanitizeLinkedWishFields(fields, expectedHash) {
  if (!fields || typeof fields !== "object") return null;
  if (String(fields.campaign_id || "") !== "care_back" || String(fields.source || "") !== "line_liff" || String(fields.wish_status || "") !== "completed") return null;
  if (String(fields.verified_customer_ref_hash || "").trim().toLowerCase() !== expectedHash) return null;
  const text4 = String(fields.wish_text || "").replace(/\r\n?/g, "\n").trim().slice(0, 600);
  const option = String(fields.wish_option || "").trim().slice(0, 120);
  const submittedAt = String(fields.submitted_at || "").trim();
  if (!text4 && !option) return null;
  if (!Date.parse(submittedAt)) return null;
  return { text: text4 || null, option: option || null, submittedAt: new Date(submittedAt).toISOString(), status: "completed" };
}
async function readLatestLinkedWish(env, identityKey) {
  const apiKey = String(env.AIRTABLE_API_KEY || "").trim();
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  const secret = String(env.LIFF_SESSION_SECRET || "");
  if (!apiKey || !baseId || secret.length < 32 || !/^[a-f0-9]{64}$/.test(identityKey)) return null;
  const expectedHash = await hmacHex4(secret, `wish-customer:${identityKey}`);
  const table2 = String(env.AIRTABLE_TABLE_CARE_BACK_BIRTHDAY_WISHES || WISH_TABLE_DEFAULT).trim();
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(baseId)}/${encodeURIComponent(table2)}`);
  url.searchParams.set("filterByFormula", `AND({campaign_id}='care_back',{source}='line_liff',{wish_status}='completed',{verified_customer_ref_hash}=${formulaString10(expectedHash)})`);
  url.searchParams.set("maxRecords", "1");
  url.searchParams.set("sort[0][field]", "submitted_at");
  url.searchParams.set("sort[0][direction]", "desc");
  try {
    const response = await fetch(url.toString(), { headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" } });
    const payload = await response.json().catch(() => null);
    const fields = response.ok && Array.isArray(payload?.records) ? payload.records[0]?.fields : null;
    return sanitizeLinkedWishFields(fields, expectedHash);
  } catch {
    return null;
  }
}
function isCareRead(request) {
  if (!(request instanceof Request) || request.method !== "GET") return false;
  try {
    return CARE_PATHS.has(new URL(request.url).pathname.toLowerCase());
  } catch {
    return false;
  }
}
function isCouponRead(request) {
  if (!(request instanceof Request) || request.method !== "GET") return false;
  try {
    return COUPON_PATHS.has(new URL(request.url).pathname.toLowerCase());
  } catch {
    return false;
  }
}
function recoveryResponse(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-mmd-member-app-api": "v1",
      "x-mmd-care-back-recovery": "phase1-v1"
    }
  });
}
async function tryRecoveryMemberAppResponse(request, env) {
  if (!isCareRead(request) && !isCouponRead(request)) return null;
  try {
    const recovery = await readCareBackPhase1RecoveryForRequest(request, env);
    if (!recovery) return null;
    if (isCouponRead(request)) return recoveryResponse(memberAppRecoveryCoupons(recovery).map((coupon) => projectCouponPresentation(coupon)));
    return recoveryResponse(memberAppRecoveryCare(recovery));
  } catch (error) {
    console.warn({
      event: "care_back_phase1_recovery_member_app_failed",
      failure_class: String(error?.code || error?.message || "unknown").slice(0, 80)
    });
    return null;
  }
}
async function reconcileCompletedWishCoupon(request, env) {
  if (!isCouponRead(request)) return false;
  const snapshot = await readWishIdentitySnapshot(request, env);
  if (!snapshot) return false;
  const wish = await readLatestLinkedWish(env, snapshot.identityKey);
  if (!wish) return false;
  const store = getCareBackStore(env);
  if (!store || typeof store.openOrResume !== "function") return false;
  try {
    await store.openOrResume({
      identityHash: snapshot.identityKey,
      memberId: snapshot.memberId,
      memberProfile: snapshot.memberProfile,
      wishSubmitted: true
    });
    return true;
  } catch (error) {
    console.warn({
      event: "care_back_coupon_read_repair_failed",
      failure_class: String(error?.code || error?.message || "unknown").slice(0, 80)
    });
    return false;
  }
}
var MEMBER_APP_WISH_READBACK_INTERNALS = Object.freeze({
  hmacHex: hmacHex4,
  sanitizeLinkedWishFields,
  readWishIdentitySnapshot,
  readLatestLinkedWish,
  isCareRead,
  isCouponRead,
  tryRecoveryMemberAppResponse,
  reconcileCompletedWishCoupon
});

// member-pages-worker/src/points-display-source-guard.js
var clean11 = (value) => String(value ?? "").trim();
var status = (value) => clean11(value).toLowerCase();
var selectName3 = (value) => status(value && typeof value === "object" ? value.name : value);
function numeric(value) {
  if (value === null || value === void 0 || clean11(value) === "" || !/^[-+]?\d+(?:\.\d+)?$/.test(clean11(value))) return null;
  const number2 = Number(value);
  return Number.isFinite(number2) ? number2 : null;
}
function isHistoricalPointsRecord(row = {}) {
  const f = row.fields || {};
  if (selectName3(f.source) !== "line_ofc_history") return false;
  const key = clean11(f.idempotency_key);
  return f.created_by === "member_history_recovery_v2_note_first" && f.rate_policy === "historical_lifetime_total_100_thb_1_point_v2" && /^historical_note_total_v2:rec[A-Za-z0-9]+$/.test(key) || isMaterializedHistoricalPointsRecord(row);
}
function isMaterializedHistoricalPointsRecord(row = {}) {
  const f = row.fields || {};
  const reference = clean11(f.payment_ref);
  return selectName3(f.source) === "line_ofc_history" && f.created_by === "history_materializer_v1" && f.rate_policy === "historical_100_thb_1_pt_remainder" && /^[A-Za-z0-9_:.-]{1,180}$/.test(reference) && clean11(f.idempotency_key) === `historical_base:${reference}`;
}
function validHistoricalPoints(row, points) {
  const f = row.fields || {};
  const amount2 = numeric(f.eligible_amount_thb ?? f.amount_thb);
  if (!Number.isSafeInteger(points) || points < 0 || amount2 === null || amount2 < 0 || !Number.isFinite(Date.parse(clean11(f.posted_at)))) return false;
  if (f.rate_policy === "historical_100_thb_1_pt_remainder") {
    const prior = numeric(f.prior_remainder_thb);
    const pool = numeric(f.pool_thb);
    const after = numeric(f.remainder_after_thb);
    return Number.isSafeInteger(amount2) && Number.isSafeInteger(prior) && prior >= 0 && prior < 100 && Number.isSafeInteger(pool) && pool === amount2 + prior && points === Math.floor(pool / 100) && Number.isSafeInteger(after) && after === pool % 100;
  }
  return Number.isSafeInteger(amount2) && canonicalTimestamp(f.expires_at);
}
function canonicalTimestamp(value) {
  const text4 = clean11(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(text4);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return false;
  const milliseconds = Date.parse(text4);
  return Number.isFinite(milliseconds);
}
function linkedClientIds(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => clean11(item && typeof item === "object" ? item.id : item)).filter(Boolean);
}
function ownedByClient(row, clientId) {
  const ids = linkedClientIds(row?.fields?.Client);
  return ids.length === 1 && ids[0] === clientId;
}
function validMaterializedOwnership(row, paymentsByRef, sessionsById, clientId) {
  if (!/^rec[A-Za-z0-9]+$/.test(clean11(clientId))) return false;
  const fields = row?.fields || {};
  const reference = clean11(fields.payment_ref);
  const sessionId = clean11(fields.session_id);
  if (!reference || !sessionId) return false;
  const paymentRows = paymentsByRef.get(reference) || [];
  const sessionRows = sessionsById.get(sessionId) || [];
  return paymentRows.length === 1 && sessionRows.length === 1 && clean11(paymentRows[0]?.fields?.["Payment Reference"]) === reference && clean11(paymentRows[0]?.fields?.session_id) === sessionId && clean11(sessionRows[0]?.fields?.session_id) === sessionId && ownedByClient(paymentRows[0], clientId) && ownedByClient(sessionRows[0], clientId);
}
function validNoteAggregateOwnership(row, clientId) {
  return /^rec[A-Za-z0-9]+$/.test(clean11(clientId)) && clean11(row?.fields?.idempotency_key) === `historical_note_total_v2:${clientId}`;
}
function validCurrentPointsArithmetic(fields, points, amount2) {
  if (fields.rate_policy !== "phase1_100_thb_1_pt_remainder" && selectName3(fields.points_bucket) !== "base_phase1") {
    return points === Math.floor(amount2 / 100);
  }
  const prior = numeric(fields.prior_remainder_thb);
  const pool = numeric(fields.pool_thb);
  const after = numeric(fields.remainder_after_thb);
  return fields.rate_policy === "phase1_100_thb_1_pt_remainder" && selectName3(fields.source) === "system" && selectName3(fields.points_bucket) === "base_phase1" && clean11(fields.idempotency_key) === `base_phase1:${clean11(fields.payment_ref)}` && Number.isSafeInteger(amount2) && Number.isSafeInteger(prior) && prior >= 0 && prior < 100 && Number.isSafeInteger(pool) && pool === prior + amount2 && points === Math.floor(pool / 100) && Number.isSafeInteger(after) && after === pool % 100;
}
function pendingPointsForDisplay(records, payments, clientId) {
  const refs = /* @__PURE__ */ new Map(), keys = /* @__PURE__ */ new Map(), byPayment = /* @__PURE__ */ new Map();
  for (const { fields: f } of records) {
    const ref = clean11(f.payment_ref), key = clean11(f.idempotency_key);
    refs.set(ref, (refs.get(ref) || 0) + 1);
    keys.set(key, (keys.get(key) || 0) + 1);
  }
  for (const row of payments) {
    const ref = clean11(row.fields["Payment Reference"]);
    byPayment.set(ref, byPayment.has(ref) ? null : row);
  }
  let total = 0;
  for (const row of records) {
    const f = row.fields;
    if (status(f.transaction_status || f.status) !== "pending" || f.reversed_at) continue;
    const ref = clean11(f.payment_ref), key = clean11(f.idempotency_key);
    const payment = byPayment.get(ref), proof = payment?.fields;
    const amount2 = numeric(f.eligible_amount_thb ?? f.amount_thb), pts = numeric(f.points);
    if (!ref || refs.get(ref) !== 1 || !key || keys.get(key) !== 1 || isHistoricalPointsRecord(row) || !payment || !ownedByClient(payment, clientId) || !clean11(f.session_id) || clean11(f.session_id) !== clean11(proof.session_id) || status(proof["Payment Status"]) !== "paid" || status(proof["Verification Status"]) !== "verified" || !(amount2 > 0) || numeric(proof.Amount) !== amount2 || !Number.isSafeInteger(pts) || pts < 0 || !validCurrentPointsArithmetic(f, pts, amount2) || !Number.isSafeInteger(total + pts)) return null;
    total += pts;
  }
  return total;
}
function guardPointsDisplaySources(records = [], payments = [], { clientId = "", sessions = [] } = {}) {
  const byRef = /* @__PURE__ */ new Map();
  for (const row of payments) {
    const ref = clean11(row?.fields?.["Payment Reference"]);
    if (ref) byRef.set(ref, [...byRef.get(ref) || [], row.fields]);
  }
  const paymentsByRef = /* @__PURE__ */ new Map();
  for (const row of payments) {
    const ref = clean11(row?.fields?.["Payment Reference"]);
    if (ref) paymentsByRef.set(ref, [...paymentsByRef.get(ref) || [], row]);
  }
  const sessionsById = /* @__PURE__ */ new Map();
  for (const row of sessions) {
    const id = clean11(row?.fields?.session_id);
    if (id) sessionsById.set(id, [...sessionsById.get(id) || [], row]);
  }
  const verifiedRecords = [];
  const acceptedHistoricalRecords = [];
  let gross = 0;
  let unresolved = 0;
  const seen = /* @__PURE__ */ new Map();
  const seenRefs = /* @__PURE__ */ new Set();
  for (const row of records) {
    const f = row?.fields || {};
    if (!["posted", "completed", "verified", "pending", "reversed", "failed"].includes(status(f.transaction_status || f.status))) {
      unresolved += 1;
      continue;
    }
    if (!["posted", "completed", "verified"].includes(status(f.transaction_status || f.status)) || f.reversed_at) continue;
    const key = clean11(f.idempotency_key || f.logical_source_id || f.transaction_id || f.source_event_id || f.service_event_id || f.session_id || row.id);
    const signature = JSON.stringify([f.points, f.eligible_amount_thb ?? f.amount_thb, f.payment_ref, f.session_id, f.posted_at || f.created_at || row.createdTime, f.expires_at, f.source, f.created_by, f.rate_policy, f.prior_remainder_thb, f.pool_thb, f.remainder_after_thb]);
    if (key && seen.has(key)) {
      if (seen.get(key) !== signature) unresolved += 1;
      continue;
    }
    if (key) seen.set(key, signature);
    const points = numeric(f.points);
    if (Number.isSafeInteger(points) && points > 0) gross += points;
    const ref = clean11(f.payment_ref);
    if (ref && seenRefs.has(ref)) {
      unresolved += 1;
      continue;
    }
    if (ref) seenRefs.add(ref);
    if (isHistoricalPointsRecord(row)) {
      const owned = isMaterializedHistoricalPointsRecord(row) ? validMaterializedOwnership(row, paymentsByRef, sessionsById, clientId) : validNoteAggregateOwnership(row, clientId);
      if (owned && validHistoricalPoints(row, points)) {
        verifiedRecords.push(row);
        acceptedHistoricalRecords.push(row);
      } else unresolved += 1;
      continue;
    }
    const candidates = byRef.get(ref) || [];
    const payment = candidates.length === 1 ? candidates[0] : null;
    const amount2 = numeric(payment?.Amount);
    const ledgerAmount = numeric(f.eligible_amount_thb ?? f.amount_thb);
    const sameSession = !clean11(f.session_id) || clean11(f.session_id) === clean11(payment?.session_id);
    const valid = payment && status(payment["Payment Status"]) === "paid" && status(payment["Verification Status"]) === "verified" && Number.isSafeInteger(points) && points >= 0 && amount2 !== null && amount2 > 0 && ledgerAmount === amount2 && validCurrentPointsArithmetic(f, points, amount2) && sameSession && (!clientId || ownedByClient({ fields: payment }, clientId)) && Number.isFinite(Date.parse(clean11(f.posted_at || f.created_at || row.createdTime)));
    if (!valid) {
      unresolved += 1;
      continue;
    }
    verifiedRecords.push(row);
  }
  const noteAggregates = acceptedHistoricalRecords.filter((row) => row?.fields?.created_by === "member_history_recovery_v2_note_first");
  if (noteAggregates.length) {
    const totalSpend = acceptedHistoricalRecords.reduce((sum, row) => {
      const amount2 = numeric(row?.fields?.eligible_amount_thb ?? row?.fields?.amount_thb);
      return amount2 === null ? Number.NaN : sum + amount2;
    }, 0);
    const totalPoints = acceptedHistoricalRecords.reduce((sum, row) => {
      const value = numeric(row?.fields?.points);
      return value === null ? Number.NaN : sum + value;
    }, 0);
    if (noteAggregates.length !== 1 || !Number.isSafeInteger(totalSpend) || !Number.isSafeInteger(totalPoints) || totalPoints !== Math.floor(totalSpend / 100)) unresolved += 1;
  }
  return {
    state: unresolved ? "review_required" : "verified",
    verifiedRecords,
    unresolvedRecords: unresolved,
    historicalPoints: { grossPoints: gross, state: "unverified_estimate", source: "stored_points_ledger", usable: false }
  };
}
function paymentRefsForPoints(records = []) {
  return [...new Set(records.filter((row) => !isHistoricalPointsRecord(row) || isMaterializedHistoricalPointsRecord(row)).map((row) => clean11(row?.fields?.payment_ref)).filter((ref) => /^[A-Za-z0-9_:.-]{1,180}$/.test(ref)))];
}
function sessionIdsForHistoricalPoints(records = []) {
  return [...new Set(records.filter(isMaterializedHistoricalPointsRecord).map((row) => clean11(row?.fields?.session_id)).filter((id) => /^[A-Za-z0-9_:.-]{1,180}$/.test(id)))];
}

// member-pages-worker/src/my-mmd-lifetime-points.js
var AIRTABLE_API7 = "https://api.airtable.com/v0";
var MEMBERS_TABLE = "tblgWc5VRon5o8Mhk";
var POINTS_LEDGER_TABLE = "tbl5dfnwjUFMLbnWL";
var MAX_RECORDS = 2e3;
var TIMEOUT_MS2 = 8e3;
var POLICY2 = "mmd_points_expiring_lots_365d";
var POINTS_TTL_MS2 = 365 * 24 * 60 * 60 * 1e3;
async function readMyMmdVerifiedPointsContext(env = {}, session = {}, onVerifiedOwner) {
  const unavailable4 = { state: "checking", recoveryState: "review_required", pointsRecoveryPending: true };
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID || !session?.memberId || !/^U[0-9a-f]{32}$/i.test(session?.lineUserId || "")) return unavailable4;
  try {
    const recoveryStatus = await readMemberHistoryRecoveryStatus(env, session.lineUserId, {
      readPreloadOnMiss: session.strictIdentity === true,
      memberId: session.memberId
    });
    const recoveryState = normalizeToken2(recoveryStatus?.state);
    const pending = ["checking", "in_progress", "review_required"].includes(recoveryState);
    if (pending && !onVerifiedOwner) {
      return { state: "checking", recoveryState, pointsRecoveryPending: true };
    }
    if (recoveryState === "blocked") {
      return { state: "blocked", recoveryState, pointsRecoveryPending: false };
    }
    const member = await resolveMember(env, session.memberId);
    if (!member) return unavailable4;
    const clients = await airtableList4(env, env.AIRTABLE_TABLE_CLIENTS || "tblVv58TCbwh5j1fS", {
      filterByFormula: `{line_user_id}=${formulaString11(session.lineUserId)}`,
      maxRecords: 3
    });
    if (clients.length !== 1 || clean12(clients[0]?.fields?.line_user_id) !== session.lineUserId) {
      return { ...unavailable4, reason: "canonical_client_unresolved" };
    }
    const clientId = clean12(clients[0]?.id);
    if (!/^rec[A-Za-z0-9]+$/.test(clientId) || member.clientIds.length !== 1 || member.clientIds[0] !== clientId) {
      return { ...unavailable4, reason: "member_client_mismatch" };
    }
    const formula3 = pointsFormula(member.memberId);
    if (!formula3) return unavailable4;
    if (onVerifiedOwner) onVerifiedOwner(clientId, pending);
    if (pending) return { state: "checking", recoveryState, pointsRecoveryPending: true };
    const records = await airtableList4(env, env.AIRTABLE_TABLE_POINTS_LEDGER || POINTS_LEDGER_TABLE, {
      filterByFormula: formula3,
      maxRecords: MAX_RECORDS
    });
    if (records.some((row) => typeof row?.fields?.member_id !== "string" || clean12(row.fields.member_id) !== member.memberId)) {
      return { ...unavailable4, reason: "ledger_owner_mismatch" };
    }
    const refs = paymentRefsForPoints(records);
    const payments = [];
    for (let offset = 0; offset < refs.length; offset += 40) {
      const clauses = refs.slice(offset, offset + 40).map((ref) => `{Payment Reference}=${formulaString11(ref)}`);
      payments.push(...await airtableList4(env, env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ", {
        filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`,
        maxRecords: MAX_RECORDS
      }));
    }
    const currentRefs = new Set(records.filter((row) => !isHistoricalPointsRecord(row)).map((row) => clean12(row?.fields?.payment_ref)).filter(Boolean));
    if (payments.some((row) => currentRefs.has(clean12(row?.fields?.["Payment Reference"])) && clean12(row?.fields?.member_id) && clean12(row?.fields?.member_id) !== member.memberId)) return unavailable4;
    const sessionIds = sessionIdsForHistoricalPoints(records);
    const sessions = [];
    for (let offset = 0; offset < sessionIds.length; offset += 40) {
      const clauses = sessionIds.slice(offset, offset + 40).map((id) => `{session_id}=${formulaString11(id)}`);
      sessions.push(...await airtableList4(env, env.AIRTABLE_TABLE_SESSIONS || "tblC98mKWbzmPuNzX", {
        filterByFormula: clauses.length === 1 ? clauses[0] : `OR(${clauses.join(",")})`,
        maxRecords: MAX_RECORDS
      }));
    }
    const guarded = guardPointsDisplaySources(records, payments, { clientId, sessions });
    if (guarded.state !== "verified") return {
      ...unavailable4,
      sourceReviewRequired: true,
      historicalPoints: guarded.historicalPoints
    };
    const spendRows = guarded.verifiedRecords.filter((row) => Number(row?.fields?.points) > 0);
    const serviceSpendVerified = spendRows.every((row) => {
      if (isHistoricalPointsRecord(row)) return false;
      const matches2 = payments.filter((p) => p?.fields?.["Payment Reference"] === row?.fields?.payment_ref);
      return matches2.length === 1 && row?.fields?.session_id && ["service", "service_payment"].includes(normalizeToken2(matches2[0].fields.payment_kind || matches2[0].fields.payment_type));
    });
    const cutoff = Date.now() - POINTS_TTL_MS2;
    const serviceSpend365Thb = serviceSpendVerified ? spendRows.reduce((sum, row) => {
      const f = row.fields;
      return Date.parse(f.posted_at || f.created_at || row.createdTime) >= cutoff ? sum + Number(f.eligible_amount_thb ?? f.amount_thb) : sum;
    }, 0) : null;
    return {
      ...summarizeLifetimePoints(guarded.verifiedRecords),
      pendingBalance: pendingPointsForDisplay(records, payments, clientId),
      historicalPoints: guarded.historicalPoints,
      sourceVerified: true,
      serviceSpendVerified,
      serviceSpend365Thb,
      recoveryState: normalizeToken2(recoveryStatus?.state) || null,
      pointsRecoveryPending: false
    };
  } catch (error) {
    console.warn({ event: "my_mmd_lifetime_points_lookup_failed", failure_class: safeFailure2(error) });
    return unavailable4;
  }
}
function summarizeLifetimePoints(records = [], now = /* @__PURE__ */ new Date()) {
  const seen = /* @__PURE__ */ new Set();
  let earnedTotal = 0;
  let redeemedTotal = 0;
  let recordsCount = 0;
  const lots = [];
  for (const record of Array.isArray(records) ? records : []) {
    const fields = record?.fields || {};
    const status2 = normalizeToken2(fields.transaction_status || fields.status);
    if (!["posted", "completed", "verified"].includes(status2)) continue;
    if (fields.reversed_at || status2 === "reversed") continue;
    const dedupeKey = clean12(fields.idempotency_key || fields.logical_source_id || fields.transaction_id || fields.source_event_id || fields.service_event_id || fields.session_id || record?.id);
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    const points = pointsValue(fields);
    if (points === null) continue;
    recordsCount += 1;
    if (points > 0) {
      earnedTotal += points;
      const enteredAt = parseDate(fields.posted_at || fields.created_at || record?.createdTime) || now;
      const expiresAt = parseDate(fields.expires_at) || new Date(enteredAt.getTime() + POINTS_TTL_MS2);
      lots.push({ points, remaining: points, enteredAt, expiresAt });
    } else if (points < 0) {
      redeemedTotal += Math.abs(points);
      consumeLots(lots, Math.abs(points), parseDate(fields.posted_at || fields.created_at || record?.createdTime) || now);
    }
  }
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const activeLots = lots.filter((lot) => lot.expiresAt.getTime() > nowMs && lot.remaining > 0);
  const expiredLots = lots.filter((lot) => lot.expiresAt.getTime() <= nowMs && lot.remaining > 0);
  const available = activeLots.reduce((sum, lot) => sum + lot.remaining, 0);
  const nearest = activeLots.sort((a, b) => a.expiresAt - b.expiresAt)[0]?.expiresAt || null;
  const horizon = nowMs + 30 * 24 * 60 * 60 * 1e3;
  return {
    state: "resolved",
    confirmedBalance: Math.max(0, Math.trunc(available)),
    earnedTotal: Math.max(0, Math.trunc(earnedTotal)),
    redeemedTotal: Math.max(0, Math.trunc(redeemedTotal)),
    recordsCount,
    currencyLabel: "MMD Points",
    pointsExpire: true,
    expiryPolicy: "lot_365d_from_entry",
    nearestExpiry: nearest ? nearest.toISOString() : null,
    expiringPoints: activeLots.filter((lot) => lot.expiresAt.getTime() <= horizon).reduce((sum, lot) => sum + lot.remaining, 0),
    expiredPoints: expiredLots.reduce((sum, lot) => sum + lot.remaining, 0),
    policy: POLICY2
  };
}
async function resolveMember(env, memberId) {
  const rows = await airtableList4(env, env.AIRTABLE_TABLE_MEMBERS || MEMBERS_TABLE, {
    filterByFormula: `{member_id}=${formulaString11(memberId)}`,
    maxRecords: 2
  });
  if (rows.length !== 1) return null;
  const fields = rows[0].fields || {};
  const canonicalMemberId = typeof fields.member_id === "string" ? clean12(fields.member_id) : "";
  if (!canonicalMemberId || canonicalMemberId !== memberId) return null;
  return {
    memberId: canonicalMemberId,
    clientIds: Array.isArray(fields.Clients) ? fields.Clients.map((value) => clean12(value?.id || value)) : []
  };
}
function pointsFormula(memberId) {
  return memberId ? `{member_id}=${formulaString11(memberId)}` : "";
}
async function airtableList4(env, table2, { filterByFormula = "", maxRecords = MAX_RECORDS } = {}) {
  const records = [];
  let offset = "";
  do {
    const url = new URL(`${AIRTABLE_API7}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table2)}`);
    if (filterByFormula) url.searchParams.set("filterByFormula", filterByFormula);
    url.searchParams.set("pageSize", String(Math.min(100, Math.max(1, maxRecords - records.length))));
    if (offset) url.searchParams.set("offset", offset);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS2);
    try {
      const request = new Request(url.toString(), {
        headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" },
        signal: controller.signal
      });
      const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(request) : await fetch(request);
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload || !Array.isArray(payload.records)) throw new Error(`airtable_${response.status || "malformed"}`);
      records.push(...payload.records.slice(0, maxRecords - records.length));
      offset = clean12(payload.offset);
    } finally {
      clearTimeout(timeout);
    }
  } while (offset && records.length < maxRecords);
  if (offset) throw new Error("points_source_read_incomplete");
  return records;
}
function pointsValue(fields = {}) {
  const explicit = Number(fields.points);
  if (Number.isFinite(explicit)) return Math.trunc(explicit);
  const amount2 = Number(fields.eligible_amount_thb ?? fields.amount_thb);
  return Number.isFinite(amount2) ? Math.floor(amount2 / 100) : null;
}
function consumeLots(lots, amount2, at) {
  let remaining = Math.max(0, Math.trunc(amount2));
  const eligible2 = lots.filter((lot) => lot.remaining > 0 && lot.expiresAt.getTime() >= at.getTime()).sort((a, b) => a.expiresAt - b.expiresAt);
  for (const lot of eligible2) {
    if (!remaining) break;
    const used = Math.min(lot.remaining, remaining);
    lot.remaining -= used;
    remaining -= used;
  }
}
function parseDate(value) {
  const parsed = value instanceof Date ? value : new Date(value || "");
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}
function formulaString11(value) {
  return `'${clean12(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}
function normalizeToken2(value) {
  return clean12(value).toLowerCase().replace(/[\s-]+/g, "_");
}
function clean12(value) {
  return String(value == null ? "" : value).trim();
}
function safeFailure2(error) {
  return clean12(error?.code || error?.message || "unavailable").replace(/[^A-Za-z0-9_:-]/g, "_").slice(0, 80) || "unavailable";
}

// member-pages-worker/src/model-discovery-viewer.js
function verifiedLifetimePoints(points) {
  return points?.sourceVerified === true && Number.isFinite(points.earnedTotal) && points.earnedTotal >= 0 ? points.earnedTotal : null;
}
async function buildVisibilityViewer(env, session, binding, requirements) {
  const [memberRef, entitlement, points, contactRefs] = await Promise.all([
    visibilityMemberRef(binding.memberId),
    requirements.tiers ? readEntitlementSnapshot(env, { line_user_id: session.lineUserId }) : null,
    requirements.points ? readMyMmdVerifiedPointsContext(env, { ...session, memberId: binding.memberId, strictIdentity: true }) : null,
    requirements.contacts ? verifiedContactRefs(binding.contactFields, env) : null
  ]);
  const verified = entitlement?.source_status === "verified" && entitlement?.fail_closed === true && entitlement.member_blocked !== true;
  return {
    memberRef,
    tiers: verified ? [...canonicalAudiencesFromSnapshot(entitlement)] : [],
    earnedPoints: verifiedLifetimePoints(points),
    contactRefs
  };
}
async function verifiedContactRefs(fields = {}, env = {}) {
  const refs = {};
  for (const kind of CONTACT_KINDS) {
    const verifiedField2 = env["AIRTABLE_MEMBERS_" + kind.toUpperCase() + "_VERIFIED_FIELD"] || kind + "_verified";
    const valueField = env["AIRTABLE_MEMBERS_" + kind.toUpperCase() + "_FIELD"] || (kind === "email" ? "Contact Email" : "Phone Number");
    if (fields[verifiedField2] === false) refs[kind] = [];
    if (fields[verifiedField2] !== true) continue;
    const contact = normalizeVisibilityContact(kind, fields[valueField]);
    if (contact) refs[kind] = [await visibilityContactRef(kind, contact)];
  }
  return refs;
}

// member-pages-worker/src/member-flush-discovery-route.js
var MEMBER_FLUSH_DISCOVERY_BASE = "/member/api/liff/flush-profiles";
function isMemberFlushDiscoveryRequest(request) {
  const path = new URL(request.url).pathname;
  return path === MEMBER_FLUSH_DISCOVERY_BASE || path.startsWith(MEMBER_FLUSH_DISCOVERY_BASE + "/");
}

// member-pages-worker/src/member-flush-discovery.js
var PREFIX = "new-model-production/v1/";
var RELEASES = PREFIX + "main-photo-releases/";
var RECORD = /^rec[A-Za-z0-9]{14,24}$/;
var RUN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var HASH = /^[a-f0-9]{64}$/;
var DENIED = /* @__PURE__ */ new Set(["blocked", "suspended", "revoked", "pending_review", "under_review"]);
var CAPABILITIES2 = /* @__PURE__ */ new Set(["public_member", "elite", "red_card", "private_standard", "private_premium", "vip", "svip", "black_card"]);
var HEADERS = Object.freeze({
  "cache-control": "private, no-store",
  "cdn-cache-control": "no-store",
  "cloudflare-cdn-cache-control": "no-store",
  vary: "Cookie",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin"
});
var normal = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
var json2 = (body, status2 = 200) => Response.json(body, { status: status2, headers: HEADERS });
var failure = (code4, status2) => Object.assign(new Error(code4), { code: code4, status: status2 });
var text3 = (value, limit) => typeof value === "string" && value.trim().length <= limit && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : "";
async function handleMemberFlushDiscovery(request, env, deps = {}) {
  const url = new URL(request.url);
  if (!isMemberFlushDiscoveryRequest(request)) return json2({ ok: false, error: "not_found" }, 404);
  if (request.method !== "GET") return json2({ ok: false, error: "method_not_allowed" }, 405);
  if (!["https://mmdbkk.com", "https://www.mmdbkk.com"].includes(url.origin) || request.headers.get("origin") && request.headers.get("origin") !== url.origin || request.headers.get("sec-fetch-site") === "cross-site") {
    return json2({ ok: false, error: "same_origin_required" }, 403);
  }
  const scope = url.searchParams.get("scope") || "public";
  if (url.searchParams.getAll("scope").length > 1 || !["public", "private"].includes(scope) || [...url.searchParams.keys()].some((key) => key !== "scope")) {
    return json2({ ok: false, error: "request_invalid" }, 400);
  }
  const tail = url.pathname.slice(MEMBER_FLUSH_DISCOVERY_BASE.length);
  const match = /^\/(rec[A-Za-z0-9]{14,24})(\/photo)?$/.exec(tail);
  if (tail && !match) return json2({ ok: false, error: "not_found" }, 404);
  try {
    const access = await readAccess(request, env, scope, deps);
    if (!access.folders.length) return match ? json2({ ok: false, error: "profile_unavailable" }, 404) : json2({ ok: true, scope, items: [] });
    if (!match) {
      const ids = await releaseIds(env, access.folders);
      const items = [];
      items.push(...(await ownerGallery.ownerRows(env, scope, ownerAccess(env, access, deps))).map(row => ownerGallery.ownerItem(row, MEMBER_FLUSH_DISCOVERY_BASE)));
      const owned = new Set(items.map(item => item.id));
      for (const id of ids.slice(0, 50)) {
        if (items.length >= 9) break;
        if (owned.has(id)) continue;
        const photo2 = await loadProof(env, scope, id, access, deps);
        if (photo2) items.push(photo2.item);
        if (items.length === 9) break;
      }
      return json2({ ok: true, scope, items });
    }
    const chosen = (await ownerGallery.ownerRows(env, scope, ownerAccess(env, access, deps))).find(row => row.id === match[1]);
    if (chosen) return await ownerDetail(request, env, scope, access, deps, chosen, !!match[2]);
    const photo = await loadProof(env, scope, match[1], access, deps);
    if (!photo) return json2({ ok: false, error: "profile_unavailable" }, 404);
    if (!match[2]) return json2({ ok: true, scope, item: { ...photo.item, ...photo.profile } });
    const bytes = await checkedBytes(env, photo);
    if (!bytes) return json2({ ok: false, error: "photo_unavailable" }, 404);
    const currentAccess = await readAccess(request, env, scope, deps);
    if (currentAccess.identity !== access.identity) return json2({ ok: false, error: "photo_unavailable" }, 404);
    const current = await loadProof(env, scope, match[1], currentAccess, deps);
    if (!current || current.pin !== photo.pin) return json2({ ok: false, error: "photo_unavailable" }, 404);
    return new Response(bytes, { headers: {
      ...HEADERS,
      "content-type": photo.object.contentType,
      "content-length": String(bytes.byteLength),
      "content-disposition": "inline"
    } });
  } catch (error) {
    const known = ["session_required", "member_link_pending", "member_unavailable", "member_status_unavailable", "discovery_unavailable"];
    return json2(
      { ok: false, error: known.includes(error?.code) ? error.code : "discovery_unavailable" },
      known.includes(error?.code) ? error.status : 503
    );
  }
}
async function readAccess(request, env, scope, deps) {
  const session = await (deps.readSession || readMemberAppSession)(request, env, { throwOnUnavailable: true });
  if (!session?.lineUserId) throw failure("session_required", 401);
  if (!session.memberId || session.memberExists !== true || session.readGraceOnly === true) {
    throw failure("member_link_pending", 409);
  }
  const profile = session.memberProfile || {};
  if ([profile.status, profile.membership_status, profile.customer_360?.member?.membership_status].some((value) => DENIED.has(normal(value)))) {
    throw failure("member_unavailable", 403);
  }
  const entitlement = await (deps.readEntitlement || readEntitlementSnapshot)(env, { line_user_id: session.lineUserId });
  if (entitlement?.source_status !== "verified" || entitlement.fail_closed !== true) throw failure("member_status_unavailable", 503);
  if (entitlement.member_blocked === true || !entitlement.capability_state?.active?.some((value) => CAPABILITIES2.has(value))) {
    throw failure("member_unavailable", 403);
  }
  const binding = await (deps.verifyBinding || verifyBookingMemberBinding)(env, session.lineUserId, session.memberId, { includeContactFields: true, curatedRead: scope === "public" });
  if (!binding?.ok) throw failure(binding?.status === 403 ? "member_unavailable" : "member_status_unavailable", binding?.status === 403 ? 403 : 503);
  if (binding.memberId !== session.memberId) throw failure("member_unavailable", 403);
  const currentMember = binding.contactFields || {};
  if (["Membership Status", "membership_status", "member_lifecycle_status", "status", "Verification Status"].some((key) => DENIED.has(normal(currentMember[key])))) throw failure("member_unavailable", 403);
  return {
    identity: JSON.stringify([session.lineUserId, session.memberId]),
    session,
    binding,
    folders: scope === "public" ? CURATED_FLUSH_CATEGORIES : allowedCustomerModelFolders(entitlement)
  };
}
async function eligible(env, scope, model, access, deps) {
  const viewer = await (deps.buildViewer || buildVisibilityViewer)(env, access.session, access.binding, visibilityRequirements([model]));
  if (!HASH.test(viewer?.memberRef || "")) throw failure("discovery_unavailable", 503);
  const visible = sanitizeModelForBooking(model, {
    scope,
    privateAllowed: scope === "private" && access.folders.length > 0,
    allowedFolders: access.folders,
    viewerRef: viewer,
    env
  });
  return visible?.model_id === model.id && visible.scope === scope;
}
// owner gallery: begin
var ownerGallery=(()=>{var y=Object.defineProperty;var C=Object.getOwnPropertyDescriptor;var O=Object.getOwnPropertyNames;var j=Object.prototype.hasOwnProperty;var N=(e,t)=>{for(var r in t)y(e,r,{get:t[r],enumerable:!0})},U=(e,t,r,o)=>{if(t&&typeof t=="object"||typeof t=="function")for(let n of O(t))!j.call(e,n)&&n!==r&&y(e,n,{get:()=>t[n],enumerable:!(o=C(t,n))||o.enumerable});return e};var x=e=>U(y({},"__esModule",{value:!0}),e);var se={};N(se,{MY_MMD_LIMIT:()=>w,ownerItem:()=>ne,ownerPhoto:()=>ie,ownerRows:()=>re});var $="partner-shortlists/v1/curated/";var ce=$+"records/";function E(e,t){let r=e?.shortlist_review,o=/^[a-f0-9]{32}$/;return e?.application_source==="job_board"&&e.admission_round==="R2"&&/^jbc_[a-f0-9]{32}$/.test(e.job_board_transfer_id)&&t==="pma_jb_"+e.job_board_transfer_id.slice(4)&&o.test(r?.presentation_id)&&o.test(r?.finalization_id)&&Number.isFinite(Date.parse(r?.finalized_at))&&Array.isArray(r?.photos)}function I(e,t){let r=[t,e.mmd_public_model_category,e.mmd_public_model_category_label].filter(Boolean).map(o=>String(o.name||o).trim().toLowerCase().replace(/[_ -]+/g," "));return r.length&&r.every(o=>/^(?:mmd |curated )?extreme(?: models?)?$/.test(o))?"extreme":r.some(o=>!/^(?:mmd |curated )?travel(?: models?)?$/.test(o))?"other":r.length?"travel":"unknown"}function L(e,t,r){let o=/^public-model\/v1\/job-board\/(jbc_[a-f0-9]{32})\/([1-8])-([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(t);return!!o&&o[1]===e.job_board_transfer_id&&r==="image/"+(o[4]==="jpg"?"jpeg":o[4])&&e.shortlist_review.photos.some(n=>n?.slot===Number(o[2])&&n.sha256===o[3])}var m={id:"fldSKeoWClypsbPNF",application:"fldPCr17XtTGH52BZ",kind:"fldGmoadvfKK2NHJn",bucket:"fldOy0nJXvYH1zzrL",key:"fldGTJmeQkiSD4NEP",upload:"fldDhx8xsUUFB8D8N",review:"fldJIwNkFsNKuhgp1",type:"fldE0qlrPfZXzTjnp"};var h=e=>String(e??"").trim(),b=e=>h(e?.name||e);function z(e){try{let t=typeof e=="string"?JSON.parse(e):e;return t&&typeof t=="object"&&!Array.isArray(t)?t:{}}catch{return{}}}function S(e,t,r,o){let n=z(e.mmd_member_profile),i=e.curated_travel_publication,c=I(e,r),s=c==="extreme"?i?.category==="extreme"&&i.travel===!1&&i.channel==="member":c!=="other"&&i?.travel===!0&&(!i.category||i.category==="travel");return!!(E(e,t)&&s&&i.by==="per"&&i.model===o&&["member","both"].includes(i.channel)&&i.at===n.approved_at&&e.share_profile_consent===!0&&e.consent!==!1&&(e.consent===!0||h(i.member_permission_ref))&&/^pmua_jb_[a-f0-9]{32}$/.test(n.asset_id))}function v(e,t){let r=h(e[m.key]),o=h(e[m.type]);if(h(e[m.id])!==t.asset_id||h(e[m.application])!==t.application||b(e[m.kind])!=="photo"||b(e[m.review])!=="approved"||b(e[m.upload])!=="attached"||h(e[m.bucket])!=="mmd-private-public-model-uploads"||!["image/jpeg","image/png","image/webp"].includes(o))return null;if(t.payload.application_source==="job_board")return L(t.payload,r,o)?{key:r,type:o}:null;let n=h(t.payload.upload_session_id),i=Array.isArray(t.payload.uploads)?t.payload.uploads:[],c=/^public-model\/v1\/\d{4}\/\d{2}\/\d{2}\/(pmu_[A-Za-z0-9_-]+)\/(pmu_ref_[A-Za-z0-9_-]+)\.(jpg|png|webp)$/.exec(r);return!c||c[1]!==n||!i.some(s=>s.kind==="photo"&&s.upload_ref===c[2])?null:{key:r,type:o}}var ge=Object.freeze({workingName:"fldShiT60bmCxFxRu"}),Ae=Object.freeze({model:"fldknjo3y47i3lR33",mediaType:"fldJRlyE6RMaze62",reviewStatus:"fldQiEnIJj5LjGy52",teaserSafe:"fldAvK1Xv0lnoZIXv",fileType:"fldakN0VbkG9fuPnI"});var ye=Object.freeze({canonicalModel:"fldBPLNmVfbfjsNeN",workingName:"fldY8Jf7H70Tn1S93",nickname:"fldUIqNSM6Z9dK8Tj",customerScope:"fldEkwim5KmCjA4rg",applicationType:"fld3KMefCywUTNIoQ",reviewStatus:"fldInXMklAz53CiCq",intakeStatus:"fldHk2h9Rf6g5UlZw",submittedAt:"fldRs4JdlxOdtlqp9",payloadJson:"fldJ9ldETtMF2Qbqf",approvedRoles:"fldz20JiFUK9ubk1c",bookingMode:"fldjo1NpDcB0JXk91",publicProfileApproved:"fldcnCF3KrdAd4cfa",publicImageApproved:"fldFm1ouEn5TlyLUo",credentialStatus:"fldFM8T50S1zObdVP",nonMemberImageConsent:"fldUMJEUVK3GNmomA",nonMemberPromoRoles:"fldQgqdiVPTMRfawj",publicPromoConsentStatus:"fldsD2K6T1UGyggvp",publicPromoConsentAt:"fld8M8tXWQsDpsouB",publicPromoConsentVersion:"fldbI0gUNjwtIUXd2",publicPromoConsentRevokedAt:"fld1A7uvWaJIhwjOg",publicPromoConsentSource:"fldB5TqIGAOvF01uj"});var F="mmd-wmd-travel-models";var H=/^media_(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i,G=new Set(["profile_photo","public_gallery","intro_video"]);function R(e){let t=p(e.media_type).toLowerCase(),r=K(e),o=p(e.private_original_key);return H.test(p(e.media_id))&&G.has(t)&&/^rec[a-zA-Z0-9]+$/.test(r)&&e.public_safe===!0&&e.private_safe!==!0&&e.flash_safe!==!0&&(M(e)||t==="public_gallery"&&p(e.review_status).toLowerCase()==="active"&&p(e.asset_role).toLowerCase()!=="profile_main"||t==="intro_video"&&["approved","published"].includes(p(e.review_status).toLowerCase()))&&["public","public_candidate"].includes(p(e.media_visibility).toLowerCase())&&!/private|flash|sensitive/.test(p(e.asset_role).toLowerCase())&&(e.r2_bucket==="mmd-models"||J(e))&&o.startsWith(`models/${r}/`)&&!o.includes("..")&&(t==="intro_video"?/^video\/(mp4|webm|quicktime)$/.test(p(e.file_type)):/^image\/(jpeg|png|webp|avif)$/.test(p(e.file_type)))}function M(e){return["approved","published"].includes(p(e.review_status).toLowerCase())}function K(e){let t=e.Model;return Array.isArray(t)&&t.length===1?p(typeof t[0]=="string"?t[0]:t[0]?.id):""}function J(e){return e.r2_bucket===F&&["profile_photo","public_gallery"].includes(p(e.media_type).toLowerCase())&&M(e)}function p(e){return String(e??"").trim()}var w=9,_={id:"fldE5jq01JlYtvSP7",payload:"fldJ9ldETtMF2Qbqf",model:"fldBPLNmVfbfjsNeN",name:"fldUIqNSM6Z9dK8Tj",category:"fldmyDPx9LMyg4yxt",promoStatus:"fldsD2K6T1UGyggvp",promoRevoked:"fld1A7uvWaJIhwjOg"},W="tblwUa8ySWln8OfaJ",V="tblEhg3dsFzPERpNQ",Z="tblrpQXhHnbTU9RhW",Y="fldSKeoWClypsbPNF",X="fldPCr17XtTGH52BZ",u=e=>String(e?.name??e??"").trim(),A=e=>u(e).toLowerCase(),P=e=>{try{let t=JSON.parse(e);return t&&typeof t=="object"&&!Array.isArray(t)?t:{}}catch{return{}}},k=e=>Array.isArray(e)&&e.length===1?u(e[0]?.id||e[0]):"",T=(e,t)=>Array.from({length:Math.ceil(e.length/t)},(r,o)=>e.slice(o*t,(o+1)*t));async function Q(e){let t=await e(W,{returnFieldsByFieldId:"true",filterByFormula:"AND({application_type}='public_model',{review_status}='accepted',{public_model_intake_status}='approved')","sort[0][field]":"submitted_at","sort[0][direction]":"desc"}),r=new Map;for(let o of t){let n=k(o.fields[_.model]);n&&!r.has(n)&&r.set(n,o)}return r}function q(e,t){let r=e?.fields||{},o=P(r[_.payload]),n=o.mmd_member_profile;if(!n||n.approved!==!0||n.approved_by!=="per"||n.audience!=="mmd_members"||n.canonical_model_id!==t||!Number.isFinite(Date.parse(n.approved_at))||A(r[_.promoStatus])==="revoked"||u(r[_.promoRevoked]))return null;let i=u(r[_.id]);return o.application_source==="job_board"||i.startsWith("pma_jb_")?S(o,i,r[_.category],t)?{at:n.approved_at,photo:n.asset_id}:null:o.consent===!1||o.consent!==!0&&!["website","per"].includes(n.permission)?null:{at:n.approved_at,photo:/^(?:pmua_(?!jb_)[A-Za-z0-9_-]+|media_[a-f0-9-]{32,36})$/.test(n.asset_id||"")?n.asset_id:""}}async function ee(e,t,r=null){let o=new Map,n=(s,l)=>o.set(s,[...o.get(s)||[],l]),i=await e(Z,{filterByFormula:'AND({public_safe}=TRUE(),{r2_bucket}="mmd-models")'});for(let{fields:s}of i){let l=k(s.Model);l&&(!r||r.has(l))&&R(s)&&A(s.media_type)!=="intro_video"&&n(l,{id:u(s.media_id),bucket:"MMD_MODEL_ASSETS",key:u(s.private_original_key),type:u(s.file_type),web:!0})}let c=new Map([...t].filter(([s])=>!r||r.has(s)).map(([s,l])=>[u(l.fields[_.id]),{id:s,payload:P(l.fields[_.payload])}]).filter(([s])=>/^pma_(?!web_)[A-Za-z0-9_-]+$/.test(s)));for(let s of T([...c.keys()],25))for(let{fields:l}of await e(V,{returnFieldsByFieldId:"true",filterByFormula:`OR(${s.map(a=>`{application_id}='${a}'`).join(",")})`})){let a=u(l[X]),d=c.get(a),f=u(l[Y]);if(!d||d.payload.application_source==="job_board"&&!Array.isArray(d.payload.shortlist_review?.photos))continue;let g=v(l,{asset_id:f,application:a,payload:d.payload});g&&n(d.id,{id:f,bucket:"PUBLIC_MODEL_UPLOADS_R2",application:a,...g})}return o}function te(e){let t=e?.fields;return!!t&&["active","approved","live","available"].includes(A(t.status))&&A(t.client_visibility_status)==="approved"&&(!u(t.visibility_review_status)||A(t.visibility_review_status)==="approved")&&["standard","featured"].includes(A(t.approved_client_visibility))&&t.requires_per_approval!==!0&&A(t.catalog_visibility)!=="hidden"}async function D(e,t,r){let o=await Q(e),n=new Map;for(let[a,d]of o){let f=q(d,a);f?.photo&&n.set(a,f)}if(!n.size)return[];let i=[...n.keys()],c=[];for(let a of T(i,50))c.push(...await e(t,{filterByFormula:`OR(${a.map(d=>`RECORD_ID()='${d}'`).join(",")})`}));let s=await r(c.filter(te)),l=await ee(e,o,new Set(s.map(a=>a.id)));return s.map(a=>{let d=n.get(a.id),f=l.get(a.id)?.find(B=>B.id===d.photo),g=u(o.get(a.id).fields[_.name]);return f&&g&&g.length<=120&&!/[\u0000-\u001f\u007f]/.test(g)?{id:a.id,name:g,at:d.at,photo:f,model:a}:null}).filter(Boolean).sort((a,d)=>Date.parse(d.at)-Date.parse(a.at)||a.id.localeCompare(d.id))}function oe(e){return async(t,r)=>{let o=[],n="";do{let i=new URLSearchParams({pageSize:"100",...r,...n?{offset:n}:{}}),c=new Request(`https://api.airtable.com/v0/${encodeURIComponent(e.AIRTABLE_BASE_ID)}/${encodeURIComponent(t)}?${i}`,{headers:{authorization:`Bearer ${e.AIRTABLE_API_KEY}`},signal:AbortSignal.timeout(8e3)}),s=e.AIRTABLE_HTTP?.fetch?await e.AIRTABLE_HTTP.fetch(c):await fetch(c),l=s.ok?await s.json():null;if(!Array.isArray(l?.records))throw new Error("owner_gallery_unavailable");if(o.push(...l.records),n=l.offset||"",n&&o.length>=2e3)throw new Error("owner_gallery_incomplete")}while(n);return o}}async function re(e,t,{viewer:r,sees:o}){if(t!=="public"||!e.AIRTABLE_API_KEY||!e.AIRTABLE_BASE_ID)return[];try{return(await D(oe(e),e.AIRTABLE_TABLE_MODELS_ID||e.AIRTABLE_TABLE_MODELS||"Models",async n=>{if(!n.length)return[];let i=await r(n);return n.filter(c=>o(c,i))})).slice(0,w)}catch(n){return console.error("owner gallery:",n?.message),[]}}function ne(e,t,r=!1){let o={id:e.id,name:e.name,profile_url:`/my-mmd/profiles/${e.id}?scope=public`,image_url:`${t}/${e.id}/photo?scope=public`,first_visible_at:e.at},n=e.model.fields;if(r)for(let[i,c,s]of[["height_cm",130,230],["weight_kg",35,200]])Number.isFinite(n[i])&&n[i]>=c&&n[i]<=s&&(o[i]=n[i]);return o}async function ie(e,t){let r=await e[t.photo.bucket]?.get(t.photo.key);if(!r||!r.size||r.size>25*1024*1024||t.photo.web&&(r.customMetadata?.media_id!==t.photo.id||r.customMetadata?.model_record_id!==t.id))return null;let o=await new Response(r.body).arrayBuffer();if(/^pmua_jb_/.test(t.photo.id)){let n=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",o)),i=>i.toString(16).padStart(2,"0")).join("");if(!t.photo.key.includes(`-${n}.`))return null}return o.byteLength===r.size?o:null}return x(se);})();
function ownerAccess(env, access, deps) {
  return {
    viewer: async models => {
      const viewer = await (deps.buildViewer || buildVisibilityViewer)(env, access.session, access.binding, visibilityRequirements(models));
      if (!HASH.test(viewer?.memberRef || '')) throw failure('discovery_unavailable', 503);
      return viewer;
    },
    sees: (model, viewer) => sanitizeModelForBooking(model, { scope: 'public', privateAllowed: false, allowedFolders: [], viewerRef: viewer, env })?.scope === 'public',
  };
}

async function ownerDetail(request, env, scope, access, deps, row, photo) {
  if (!photo) return json2({ ok: true, scope, item: ownerGallery.ownerItem(row, MEMBER_FLUSH_DISCOVERY_BASE, true) });
  const bytes = await ownerGallery.ownerPhoto(env, row);
  // Closing the Model, changing its photo or losing access while the bytes load stops the reply.
  const current = await readAccess(request, env, scope, deps);
  const fresh = (await ownerGallery.ownerRows(env, scope, ownerAccess(env, current, deps))).find(item => item.id === row.id);
  if (!bytes || current.identity !== access.identity || fresh?.photo.key !== row.photo.key) return json2({ ok: false, error: 'photo_unavailable' }, 404);
  return new Response(bytes, { headers: { ...HEADERS, 'content-type': row.photo.type, 'content-length': String(bytes.byteLength), 'content-disposition': 'inline' } });
}

// owner gallery: end
async function readJson2(bucket, key, limit = 64 * 1024) {
  const object2 = await bucket.get(key);
  if (!object2) return null;
  if (!Number.isSafeInteger(object2.size) || object2.size < 2 || object2.size > limit) {
    await object2.body?.cancel?.();
    return null;
  }
  const raw = await object2.text();
  if (new TextEncoder().encode(raw).byteLength !== object2.size) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
async function releaseIds(env, folders) {
  const bucket = privateBucket(env), entries = /* @__PURE__ */ new Map(), cursors = /* @__PURE__ */ new Set();
  if (typeof bucket.list !== "function") throw failure("discovery_unavailable", 503);
  let cursor;
  for (let pageCount = 0; pageCount < 3; pageCount++) {
    const page2 = await bucket.list({ prefix: RELEASES, limit: 1e3, include: ["customMetadata"], ...cursor ? { cursor } : {} });
    if (!Array.isArray(page2?.objects) || page2.objects.length > 1e3) throw failure("discovery_unavailable", 503);
    for (const entry of page2.objects) {
      const id = typeof entry?.key === "string" && entry.key.startsWith(RELEASES) ? entry.key.slice(RELEASES.length) : "";
      const timestamp2 = entry.customMetadata?.first_visible_at;
      if (!RECORD.test(id) || !folders.includes(entry.customMetadata?.tier) || !Number.isFinite(Date.parse(timestamp2))) continue;
      if (entries.has(id)) throw failure("discovery_unavailable", 503);
      entries.set(id, Date.parse(timestamp2));
    }
    if (page2.truncated === false) return [...entries].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
    if (page2.truncated !== true || !page2.cursor || cursors.has(page2.cursor)) throw failure("discovery_unavailable", 503);
    cursors.add(page2.cursor);
    cursor = page2.cursor;
  }
  throw failure("discovery_unavailable", 503);
}
function approvedModel(model, scope, tier) {
  const fields = model?.fields;
  return fields && ["active", "approved", "live", "available"].includes(normal(fields.status)) && normal(fields.client_visibility_status) === "approved" && (!fields.visibility_review_status || normal(fields.visibility_review_status) === "approved") && ["standard", "featured"].includes(normal(fields.approved_client_visibility)) && fields.requires_per_approval !== true && normal(fields.catalog_visibility) !== "hidden" && (scope === "public" ? CURATED_FLUSH_CATEGORIES.includes(tier) : inferCustomerModelFolder(fields) === tier);
}
async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((value) => value.toString(16).padStart(2, "0")).join("");
}
async function loadProof(env, scope, id, access, deps) {
  if (!RECORD.test(id)) return null;
  const bucket = privateBucket(env);
  const release = await readJson2(bucket, RELEASES + id);
  if (release?.model_id !== id || !RUN.test(release.run_id || "") || !RECORD.test(release.asset_record_id || "") || !FLUSH_MAIN_PHOTO_CATEGORIES.includes(release.tier) || !access.folders.includes(release.tier) || !Number.isFinite(Date.parse(release.first_visible_at))) return null;
  const model = await mediaRequest(env, env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || "Models", "/" + id);
  if (model?.id !== id || !approvedModel(model, scope, release.tier)) return null;
  const run = await readJson2(bucket, PREFIX + "runs/" + release.run_id + ".json", 8 * 1024 * 1024);
  if (!Array.isArray(run?.candidates) || !Array.isArray(run.main_photos) || run.candidates.length > 1e4 || run.scan_index !== 1 || run.scan_state || run.next_index !== run.candidates.length || !Array.isArray(run.failures) || run.failures.length || scope === "public" && run.main_photo_tier !== release.tier) return null;
  const folder = model.fields.drive_folder_id;
  const names = run.main_photo_folder_names;
  const name = names && typeof names === "object" && !Array.isArray(names) && typeof folder === "string" && Object.hasOwn(names, folder) ? text3(names[folder], 120) : "";
  if (!name) return null;
  const choices = run.main_photos.filter((row) => row?.folder_id === folder);
  if (choices.length !== 1) return null;
  const selected = choices[0];
  const candidates = run.candidates.filter((row) => row?.ancestry?.[1] === folder && row.category === release.tier && row.file_id === selected.file_id && row.version === selected.version && row.visibility === "review");
  if (candidates.length !== 1) return null;
  const candidate = candidates[0];
  const intake = await sha256(new TextEncoder().encode(JSON.stringify([candidate.root_id, candidate.file_id, candidate.version, candidate.visibility])));
  const receipt = await readJson2(bucket, PREFIX + "receipts/" + intake + ".json");
  if (receipt?.id !== intake || !HASH.test(receipt.sha256 || "") || !RECORD.test(receipt.review_record_id || "")) return null;
  const approval = await mediaRequest(env, env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || "MMD \u2014 Model Review Requests", "/" + receipt.review_record_id);
  let payload;
  try {
    payload = JSON.parse(approval?.fields?.payload_json);
  } catch {
    return null;
  }
  const source = payload?.source;
  if (approval?.id !== receipt.review_record_id || approval.fields?.request_status !== "approved" || payload?.schema !== "mmd.new_model_production.v1" || payload.sha256 !== receipt.sha256 || payload.intake_id !== (receipt.canonical_intake_id || receipt.id) || source?.root_id !== candidate.root_id || source?.ancestry?.[1] !== folder || source?.file_id !== candidate.file_id || source?.version !== candidate.version || source?.visibility !== "review") return null;
  const asset = await readMediaByRecord(env, release.asset_record_id);
  if (asset?.id !== release.asset_record_id) return null;
  let object2, objectError;
  const resolved = await resolveApprovedFlushMainPhoto({
    model: { ...model, accessFolder: release.tier },
    run,
    receipt,
    approvedAssets: [asset],
    verifiedAccess: {
      kind: scope === "public" ? "curated_discovery" : "booking",
      visibilityEnforced: true,
      allowedFolders: access.folders,
      eligibleModelIds: [id]
    },
    readApprovedObject: async (row) => {
      try {
        object2 = await assertPrivateObject(env, row, true, "private_pic");
        return object2;
      } catch (error) {
        objectError = error;
        throw error;
      }
    }
  });
  if (objectError && (!objectError.status || objectError.status === 503)) throw failure("discovery_unavailable", 503);
  if (!resolved || !object2 || object2.size > 25 * 1024 * 1024 || !await eligible(env, scope, model, access, deps)) return null;
  const query = "?scope=" + scope;
  const item = {
    id,
    name,
    profile_url: "/my-mmd/profiles/" + id + query,
    image_url: MEMBER_FLUSH_DISCOVERY_BASE + "/" + id + "/photo" + query,
    first_visible_at: release.first_visible_at
  };
  const fields = model.fields, profile = {};
  for (const [key, min, max] of [["height_cm", 130, 230], ["weight_kg", 35, 200]]) {
    if (typeof fields[key] === "number" && Number.isFinite(fields[key]) && fields[key] >= min && fields[key] <= max) profile[key] = fields[key];
  }
  if (Array.isArray(fields.languages)) profile.languages = [...new Set(fields.languages.filter((value) => ["thai", "english"].includes(value)))];
  return {
    item,
    profile,
    object: object2,
    modelId: id,
    mediaId: resolved.mediaId,
    pin: JSON.stringify({ release, selected, candidate, receipt, approval, asset, model, object: object2 })
  };
}
async function checkedBytes(env, photo) {
  const stored = await privateBucket(env).get(photo.object.key);
  if (!stored?.body || stored.size !== photo.object.size || stored.httpMetadata?.contentType !== photo.object.contentType || stored.customMetadata?.model_record_id !== photo.modelId || stored.customMetadata?.media_id !== photo.mediaId || stored.customMetadata?.sha256 !== photo.object.sha256) {
    await stored?.body?.cancel?.();
    return null;
  }
  const bytes = await new Response(stored.body).arrayBuffer();
  return bytes.byteLength === photo.object.size && await sha256(bytes) === photo.object.sha256 ? bytes : null;
}
export {
  handleMemberFlushDiscovery,
  isMemberFlushDiscoveryRequest
};
