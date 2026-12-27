// Read-only multi-room view for the owner control page (#2141). Reads Entitlements + Clients + Telegram presence (getChatMember).
// Sends nothing, removes nothing, writes nothing. Actionable items are linked members confirmed present in a room they should not be in.
import { resolveMemberEntitlements } from "../../../auth-worker/src/member-entitlement-resolver.js";
import { clean } from "../hype-job-daily/util.js";
import { maskId, groupByMember } from "./audit.js";
import { ROOMS, ROOM_STATE, evaluateRoom, promoGraceUntilMs } from "./rooms.js";

const POLICY_ROOMS = ["standard", "premium", "black", "inner"];
const MAX_LOOKUPS = 80;
const PROTECTED_TIERS = { vip: "VIP", black_card: "Black Card", svip: "SVIP" };
const ITEM_CAP = 150;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function buildRoomsPreview({ records = [], now = Date.now(), env = {}, lookupTelegram, checkPresence } = {}) {
  const promoGraceUntil = promoGraceUntilMs(env);
  const policy = Object.fromEntries(POLICY_ROOMS.map((r) => [r, { ok: 0, grace_promo: 0, remove_candidate: 0, review_required: 0 }]));
  const unlinked = Object.fromEntries(POLICY_ROOMS.map((r) => [r, 0]));
  const items = [];
  const eligible = Object.fromEntries(POLICY_ROOMS.map((room) => [room, []]));
  const protectedReview = { black: [], inner: [] };
  let lookups = 0;
  let truncated = false;

  for (const group of groupByMember(records)) {
    let resolved;
    try { resolved = resolveMemberEntitlements(group.rows, { now }); } catch { continue; }
    const ents = resolved.entitlements || [];
    const states = {};
    for (const room of POLICY_ROOMS) {
      states[room] = evaluateRoom(room, ents, { now, promoGraceUntil, blocked: Boolean(resolved.member_blocked) });
      policy[room][states[room].state] = (policy[room][states[room].state] || 0) + 1;
    }
    const rooms = POLICY_ROOMS.filter((r) => states[r].state !== ROOM_STATE.OK);
    const memberRef = maskId(group.key.split(":").slice(1).join(":"));
    const clientIds = [...new Set(group.rows.flatMap((row) => Array.isArray(row.client) ? row.client : []))];
    const clientId = clientIds.length === 1 ? clientIds[0] : "";
    const canLookup = typeof lookupTelegram === "function" && (group.line_user_id || clientId);
    let match;
    if (canLookup && lookups < MAX_LOOKUPS) {
      lookups += 1;
      try { match = await lookupTelegram(group.line_user_id, { includeProfile: true, clientId }); }
      catch { match = { state: "lookup_failed" }; }
    } else if (canLookup) {
      truncated = true;
    }
    const profile = clientIds.length > 1 ? {} : {
      customer_name: match?.display_name || "",
      customer_photo_url: match?.photo_url || "",
    };
    const tiers = ents.filter((entitlement) => Object.hasOwn(PROTECTED_TIERS, entitlement.capability));
    const membership = tiers.map(({ capability, lifecycle }) => ({
      tier: PROTECTED_TIERS[capability], lifecycle,
    })).filter((entry, index, all) => all.findIndex((other) => other.tier === entry.tier && other.lifecycle === entry.lifecycle) === index);
    const tgId = clean(match?.telegram_user_id, 40);
    const verified = clientIds.length < 2 && match?.state === "linked" && /^\d+$/.test(tgId);
    const telegramLink = verified ? "verified" : clientIds.length > 1 || match?.state === "ambiguous" ? "ambiguous"
      : match?.state === "not_linked" ? "not_linked" : "unverified";
    const presenceByRoom = new Map();
    async function presenceFor(room) {
      if (presenceByRoom.has(room)) return presenceByRoom.get(room);
      let presence = "not_checked";
      if (verified && typeof checkPresence === "function") {
        try { presence = (await checkPresence(tgId, room))?.presence || "unknown"; } catch { presence = "unknown"; }
      }
      presenceByRoom.set(room, presence);
      return presence;
    }
    for (const room of POLICY_ROOMS) {
      const isProtected = room === "black" || room === "inner";
      const destination = states[room].state === ROOM_STATE.OK ? eligible[room]
        : isProtected && states[room].reason !== "no_entitlement" && tiers.some((tier) => room === "black"
          ? tier.capability === "vip" || tier.capability === "black_card"
          : tier.capability === "svip") ? protectedReview[room] : null;
      if (!destination) continue;
      if (destination.length >= ITEM_CAP) { truncated = true; continue; }
      destination.push({ member_ref: memberRef, ...profile, membership, telegram_link: telegramLink,
        room_state: states[room].state, reason: states[room].reason,
        ...(isProtected ? { room_presence: await presenceFor(room) } : {}),
      });
    }
    if (!rooms.length) continue;
    if (!group.line_user_id || typeof lookupTelegram !== "function") {
      rooms.forEach((room) => (unlinked[room] += 1));
      continue;
    }
    if (!match) continue;
    if (!verified) { rooms.forEach((r) => (unlinked[r] += 1)); continue; }
    const latest = Math.max(0, ...ents.map((e) => Date.parse(e.expire_at) || 0));
    for (const room of rooms) {
      const presence = await presenceFor(room);
      if (presence === "absent") continue;
      items.push({
        member_ref: memberRef,
        ...profile,
        room,
        room_label: ROOMS[room].label,
        state: states[room].state,
        reason: states[room].reason,
        telegram_user_id_masked: maskId(tgId),
        telegram_presence: presence,
        expired_at: latest && latest < now ? new Date(latest).toISOString().slice(0, 10) : null,
        days_since_expiry: latest && latest < now ? Math.floor((now - latest) / DAY_MS) : null,
      });
    }
  }
  const order = { [ROOM_STATE.REMOVE_CANDIDATE]: 0, [ROOM_STATE.REVIEW]: 1, [ROOM_STATE.GRACE_PROMO]: 2 };
  items.sort((a, b) => (order[a.state] ?? 9) - (order[b.state] ?? 9));
  return {
    promo_grace_until: promoGraceUntil ? new Date(promoGraceUntil).toISOString() : null,
    rooms: [
      ...POLICY_ROOMS.map((room) => ({ room, label: ROOMS[room].label, can_remove: ROOMS[room].canRemove, policy: policy[room], eligible_members: eligible[room], protected_review: protectedReview[room] || [], unlinked_non_entitled: unlinked[room] })),
      { room: "preview", label: ROOMS.preview.label, can_remove: false, view_only: true },
    ],
    items: items.slice(0, ITEM_CAP),
    items_truncated: items.length > ITEM_CAP || POLICY_ROOMS.some((room) => policy[room].ok > ITEM_CAP),
    lookups_truncated: truncated,
  };
}
