import { CAPABILITIES } from "./member-entitlement-resolver.js";
import { protectedRoomPolicy } from "./protected-telegram-room-policy.js";

const PRIVATE_DRIVE = new Set([
  CAPABILITIES.PRIVATE_STANDARD,
  CAPABILITIES.PRIVATE_PREMIUM,
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD,
]);

const PREMIUM_DRIVE = new Set([
  CAPABILITIES.PRIVATE_PREMIUM,
  CAPABILITIES.VIP,
  CAPABILITIES.SVIP,
  CAPABILITIES.BLACK_CARD,
]);

export function planDownstreamAccess(snapshot, current = {}) {
  const currentDrive = unique(current.drive_layers).filter(layer => ["standard", "premium"].includes(layer));
  const currentTelegram = unique(current.telegram_rooms);
  const invalid = !snapshot || snapshot.schema_version !== "my_mmd_entitlement_resolver_v1";
  if (snapshot?.source_status === "unavailable") return plan(currentDrive, currentDrive, protectedRoomPolicy(snapshot, currentTelegram), "authority_unavailable_review");
  const blocked = invalid || snapshot.member_blocked === true;
  const active = new Set(snapshot?.capability_state?.active || []);
  const grace = new Set(snapshot?.capability_state?.grace || []);
  const access = snapshot?.access || {};
  const telegram = protectedRoomPolicy(snapshot, currentTelegram);

  if (blocked) return plan([], currentDrive, telegram, "fail_closed");

  const activeDrive = [];
  if ([...active].some((cap) => PRIVATE_DRIVE.has(cap))) activeDrive.push("standard");
  if ([...active].some((cap) => PREMIUM_DRIVE.has(cap))) activeDrive.push("premium");

  const graceDrive = [];
  if ([...grace].some((cap) => PRIVATE_DRIVE.has(cap))) graceDrive.push("standard");
  if ([...grace].some((cap) => PREMIUM_DRIVE.has(cap))) graceDrive.push("premium");

  const targetDrive = access.new_drive_grants_allowed === true
    ? unique(activeDrive)
    : currentDrive.filter((layer) => unique([...activeDrive, ...graceDrive]).includes(layer));
  return plan(targetDrive, currentDrive, telegram, grace.size ? "grace_no_new_grants" : "resolver_authoritative");
}

function plan(targetDrive, currentDrive, decisions, reason) {
  const rooms = Object.entries(decisions);
  const grant = rooms.filter(([, result]) => result.state === "invite").map(([room]) => room);
  const retain = rooms.filter(([, result]) => result.state === "retain").map(([room]) => room);
  return {
    schema_version: "my_mmd_downstream_reconciliation_v1",
    authority: "my_mmd_entitlement_resolver_v1",
    desired: {
      drive_layers: [...targetDrive],
      telegram_rooms: [...grant, ...retain],
    },
    drive: diff(targetDrive, currentDrive),
    telegram: { grant, retain, revoke: [], review: decisions },
    reason,
  };
}

function diff(target, current) {
  const targetSet = new Set(target);
  const currentSet = new Set(current);
  return {
    grant: target.filter((value) => !currentSet.has(value)),
    retain: target.filter((value) => currentSet.has(value)),
    revoke: current.filter((value) => !targetSet.has(value)),
  };
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).map((v) => String(v || "").trim().toLowerCase()).filter(Boolean))];
}
