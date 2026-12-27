import { CAPABILITIES } from "./member-entitlement-resolver.js";

export const PROTECTED_ROOMS = Object.freeze(["black", "svip"]);
const OWNER_SOURCES = new Set(["owner", "owner_grant", "owner_override"]);
const REVIEW_STATUSES = new Set(["pending", "pending_payment", "pending_review", "payment_pending", "renewal_pending"]);

export function protectedRoomPolicy(snapshot, existing = []) {
  const present = new Set(existing.filter(room => PROTECTED_ROOMS.includes(room)));
  const entitlements = snapshot?.entitlements;
  if (snapshot?.schema_version !== "my_mmd_entitlement_resolver_v1" || snapshot.source_status === "unavailable" || !Array.isArray(entitlements)) {
    return roomDecisions("review", "authority_unavailable");
  }
  if (snapshot.member_blocked || entitlements.some(row => row.lifecycle === "blocked")) {
    return roomDecisions("review", "membership_blocked");
  }
  if (entitlements.some(row => row.lifecycle === "pending" || REVIEW_STATUSES.has(row.member_status) || REVIEW_STATUSES.has(row.access_status))) {
    return roomDecisions("review", "pending_entitlement");
  }

  const approved = entitlements.filter(row => row.capability === CAPABILITIES.SVIP && isActive(row) && OWNER_SOURCES.has(row.source));
  const previousVip = entitlements.some(row => row.capability === CAPABILITIES.VIP
    && ["grace", "expired"].includes(row.lifecycle)
    && OWNER_SOURCES.has(row.source)
    && Boolean(row.start_at && row.expire_at));
  const blackRows = entitlements.filter(row => row.capability === CAPABILITIES.VIP || row.capability === CAPABILITIES.BLACK_CARD);
  const innerRows = entitlements.filter(row => row.capability === CAPABILITIES.SVIP);
  const canGrant = snapshot.access?.new_telegram_grants_allowed === true && snapshot.access?.new_protected_grants_allowed === true;

  return {
    black: decide("black", blackRows, blackRows.some(isActive), Boolean(approved.length && previousVip)),
    svip: decide("svip", innerRows, approved.length > 0, false),
  };

  function decide(room, rows, eligible, carryover) {
    if (rows.some(row => row.lifecycle === "revoked")) return decision("review", "entitlement_revoked");
    if (present.has(room) && (eligible || carryover || rows.some(row => row.lifecycle === "grace"))) {
      return decision("retain", carryover && !eligible ? "authorized_vip_history" : "existing_entitlement");
    }
    if (eligible && canGrant) return decision("invite", "active_entitlement");
    if (room === "svip" && rows.some(isActive) && !eligible) return decision("review", "svip_owner_approval_unverified");
    if (present.has(room) || rows.length) return decision("review", "owner_review_required");
    return decision("none", "no_entitlement");
  }
}

function isActive(row) {
  return row.lifecycle === "active" || row.lifecycle === "expiring_soon";
}

function roomDecisions(state, reason) {
  return Object.fromEntries(PROTECTED_ROOMS.map(room => [room, decision(state, reason)]));
}

function decision(state, reason) {
  return { state, reason };
}
