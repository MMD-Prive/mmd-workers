import { notifyProtectedRoomChange } from "../../shared/hype-protected-room-change.mjs";
import { isOwnerActor } from "./owner-my-mmd-recovery-diagnostic.js";
import { MEMBERSHIP_CORRECTION_HTML } from "./owner-membership-correction-page.js";

// Owner page to set which level a member holds and until which day, or to add an earlier
// customer as a member, without opening Airtable. An approved payment writes the same rights row. It keeps the Members row and the
// Member Entitlements row in step and stores the values from before each change.
export const MEMBERSHIP_CORRECTION_PATH = "/internal/admin/work/membership";
const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi", CLIENTS = "tblVv58TCbwh5j1fS";
const HISTORY = "membership-corrections/v1/", DAY = 86400000, BANGKOK = 7 * 3600000, GRACE_DAYS = 14;
// Lowest first. Only values that already exist as choices in the two tables: Public levels have no
// tier or package choice and are named by their label, SVIP is named by its capability.
const LEVELS = Object.freeze({
  mmd_member: { label: "MMD Member", capability: "public_member", entitlement: "public" },
  elite: { label: "Elite Membership", capability: "public_member", entitlement: "public" },
  standard: { label: "Standard", tier: "Standard", capability: "private_standard", entitlement: "standard_basic", package: "standard" },
  premium: { label: "Premium", tier: "Premium", capability: "private_premium", entitlement: "premium", package: "premium" },
  vip: { label: "VIP", tier: "VIP", capability: "vip", entitlement: "vip", package: "vip" },
  svip: { label: "SVIP", tier: "SVIP", capability: "svip" },
  black_card: { label: "Black Card", tier: "Black Card", capability: "black_card", entitlement: "black_card", package: "black_card" },
});
const RANK = Object.keys(LEVELS), rank = level => RANK.indexOf(level);
const ALIASES = { blackcard: "black_card", private_standard: "standard", standard_private: "standard", standard_basic: "standard",
  private_premium: "premium", premium_private: "premium", elite_membership: "elite", public_elite: "elite" };
const levelCode = value => { const name = code(value), level = ALIASES[name] || name; return LEVELS[level] ? level : ""; };
const STOPPED = new Set(["blocked", "suspended", "revoked"]);
const LINE = /^U[0-9a-f]{32}$/i, MEMBER_ID = /^[A-Za-z0-9_-]{1,128}$/, RECORD = /^rec[A-Za-z0-9]{6,32}$/, DATE = /^\d{4}-\d\d-\d\d$/;

export class CorrectionError extends Error {
  constructor(code, status = 409) { super(code); this.code = code; this.status = status; }
}
const stop = (code, status) => { throw new CorrectionError(code, status); };
const text = value => String(value?.name ?? value ?? "").trim();
const code = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const links = value => Array.isArray(value) ? value.map(item => text(item?.id ?? item)).filter(Boolean) : [];
const quote = value => '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "x-content-type-options": "nosniff" } });
const today = now => new Date(now + BANGKOK).toISOString().slice(0, 10);
const realDate = value => DATE.test(value) && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
// docs/ops/MEMBERSHIP_EXPIRY_RULE.md: rights run to the end of the last day in Bangkok.
const endOf = date => date + "T16:59:59.999Z";
// The same rule: the UTC day of every stored form is the last valid day.
const dayOf = value => { const at = Date.parse(text(value)); return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : ""; };

const tables = env => ({
  members: env.AIRTABLE_TABLE_MEMBERS_ID || MEMBERS,
  entitlements: env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID || ENTITLEMENTS,
  clients: env.AIRTABLE_TABLE_CLIENTS_ID || CLIENTS,
});

async function airtable(env, table, path = "", init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) stop("members_unavailable", 503);
  const request = new Request(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}${path}`, {
    ...init, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request)).catch(() => null);
  if (!response?.ok) stop(response?.status === 404 ? "member_not_found" : "members_unavailable", response?.status === 404 ? 404 : 503);
  return response.json();
}
const list = async (env, table, formula, max) => {
  const { records } = await airtable(env, table, `?maxRecords=${max}&filterByFormula=${encodeURIComponent(formula)}`);
  return Array.isArray(records) ? records : stop("members_unavailable", 503);
};
const patch = (env, table, id, fields) => airtable(env, table, "/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify({ fields, typecast: false }) });

const clientName = f => text(f["Client Name (Display)"]) || text(f["Client Name"]);
const clientLinked = f => ["Members", "Member", "member", "MMD Members", "MMD Member ID"].some(name => links(f[name]).length);
const nameLevel = value => /black\s*card/i.test(value) ? "black_card" : (value.match(/(?:^|[^a-z])(S?VIP)(?![a-z])/i)?.[1] || "").toLowerCase();
const stopped = f => [f.member_lifecycle_status, f.member_status, f.access_status, f["Membership Status"]].some(value => STOPPED.has(code(value)));
// The capability decides, as it does in the membership resolver. Red Card and Guest Pass are not levels here.
function levelOf(f) {
  if (code(f.capability) === "public_member" || (!code(f.capability) && code(f.entitlement_level) === "public"))
    return [f.package_code, f.target_package_label].some(value => levelCode(value) === "elite") ? "elite" : "mmd_member";
  if (code(f.capability)) return levelCode(f.capability);
  return levelCode(f.entitlement_level) || levelCode(f.package_code);
}
const sourceOf = f => text(f.payment_ref) ? "payment" : /^owner-correction:/.test(text(f.source_ref)) ? "owner" : "";

async function entitlementRows(env, memberId, lineUserId) {
  const terms = [MEMBER_ID.test(memberId) && `{member_id}=${quote(memberId)}`, LINE.test(lineUserId) && `{line_user_id}=${quote(lineUserId)}`].filter(Boolean);
  return terms.length ? list(env, tables(env).entitlements, `OR(${terms.join(",")})`, 100) : [];
}

async function fingerprint(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

// Why this member cannot be changed here, or "" when the owner may.
function memberProblem(f, rows, sameLine) {
  if (!MEMBER_ID.test(text(f.member_id))) return "member_id_missing";
  if (stopped(f) || rows.some(row => stopped(row.fields || {}))) return "member_blocked";
  if (sameLine > 1) return "duplicate_member";
  if (rows.length >= 100) return "too_many_rights";
  return "";
}

async function memberState(env, record, now) {
  const f = record.fields || {}, memberId = text(f.member_id), lineUserId = text(f.line_id);
  const [rows, same] = await Promise.all([entitlementRows(env, memberId, lineUserId),
    LINE.test(lineUserId) ? list(env, tables(env).members, `{line_id}=${quote(lineUserId)}`, 2) : [record]]);
  const rights = rows.map(row => ({ id: row.id, level: levelOf(row.fields || {}), expire_at: text(row.fields?.expire_at), start_at: text(row.fields?.start_at),
    grace_until: text(row.fields?.grace_until), source: sourceOf(row.fields || {}) }))
    .filter(row => row.level).sort((a, b) => (Date.parse(b.expire_at) || 0) - (Date.parse(a.expire_at) || 0));
  const held = rights.filter(row => !((Date.parse(row.grace_until) || Date.parse(row.expire_at) + GRACE_DAYS * DAY) <= now)); // No date means no end.
  const best = [...held].sort((a, b) => rank(b.level) - rank(a.level))[0] || rights[0];
  // The Members table cannot name a Public level, so an empty tier agrees with one.
  const written = levelCode(f["Membership Tier"]) || code(f["Membership Tier"]);
  const tier = written || (best && !LEVELS[best.level].tier ? best.level : ""), day = dayOf(f["Membership Expiry"]);
  return { record, rows, rights, held, problem: memberProblem(f, rows, same.length),
    view: { kind: "member", id: record.id, name: text(f["Full Name"]) || "สมาชิก MMD", member_id: memberId,
      line: LINE.test(lineUserId) ? "…" + lineUserId.slice(-6) : "", level: tier, last_day: day, status: text(f["Membership Status"]),
      right_level: best?.level || "", right_last_day: best ? dayOf(best.expire_at) : "", right_source: best?.source || "",
      top_level: [...held].sort((a, b) => rank(b.level) - rank(a.level))[0]?.level || "",
      matches: Boolean(best) && best.level === tier && dayOf(best.expire_at) === day, problem: memberProblem(f, rows, same.length),
      seen: await fingerprint([record.id, tier, day, text(f["Membership Status"]), rights]) } };
}

function clientProblem(f) {
  if (!LINE.test(text(f.line_user_id))) return "client_line_missing";
  return clientLinked(f) ? "client_already_linked" : "";
}
const clientView = async record => ({ kind: "client", id: record.id, name: clientName(record.fields || {}) || "ไม่มีชื่อ",
  line: LINE.test(text(record.fields?.line_user_id)) ? "…" + text(record.fields.line_user_id).slice(-6) : "",
  named_level: nameLevel(clientName(record.fields || {})),
  problem: clientProblem(record.fields || {}), seen: await fingerprint([record.id, text(record.fields?.line_user_id)]) });

async function search(env, query, now) {
  const value = text(query).slice(0, 80);
  if (value.length < 2) stop("search_too_short", 400);
  const has = field => `SEARCH(${quote(value.toLowerCase())},LOWER({${field}}&""))`, line = LINE.test(value);
  const [members, clients] = await Promise.all([
    list(env, tables(env).members, line ? `{line_id}=${quote(value)}` : `OR({member_id}=${quote(value)},${has("Full Name")})`, 10),
    list(env, tables(env).clients, line ? `{line_user_id}=${quote(value)}` : `OR(${has("Client Name")},${has("Client Name (Display)")})`, 10),
  ]);
  // A customer found by name may already be a member under a different name.
  const lines = [...new Set(clients.map(row => text(row.fields?.line_user_id)).filter(id => LINE.test(id)))];
  const known = new Set(members.map(row => row.id));
  const linked = lines.length ? (await list(env, tables(env).members, `OR(${lines.map(id => `{line_id}=${quote(id)}`).join(",")})`, 20)) : [];
  const memberLines = new Set([...members, ...linked].map(row => text(row.fields?.line_id)));
  const names = new Map(clients.map(row => [text(row.fields?.line_user_id), clientName(row.fields || {})]));
  const found = await Promise.all([...members, ...linked.filter(row => !known.has(row.id))].map(row => memberState(env, row, now)));
  return [...found.map(({ record, view }) => ({ ...view, customer_name: names.get(text(record.fields?.line_id)) || "" })),
    ...await Promise.all(clients.filter(row => !memberLines.has(text(row.fields?.line_user_id))).map(clientView))];
}

function checkedCommand(command, now) {
  const level = code(command?.level), date = text(command?.last_day), reason = text(command?.reason).slice(0, 300);
  if (!RECORD.test(text(command?.id)) || !["member", "client"].includes(command?.kind)) stop("invalid_request", 400);
  if (!LEVELS[level]) stop("level_invalid", 400);
  if (!realDate(date) || date < "2019-01-01" || date > today(now + 6 * 366 * DAY)) stop("last_day_invalid", 400);
  if (reason.length < 3) stop("reason_required", 400);
  return { id: text(command.id), kind: command.kind, seen: text(command.seen), level, date, reason, joined: text(command.joined), lower: command.lower === true };
}

async function newMember(env, input, now) {
  if (!realDate(input.joined) || input.joined < "2019-01-01" || input.joined > today(now)) stop("joined_invalid", 400);
  if (input.joined > input.date) stop("last_day_before_joined", 400);
  const client = await airtable(env, tables(env).clients, "/" + encodeURIComponent(input.id));
  const f = client.fields || {}, view = await clientView(client);
  if (view.problem) stop(view.problem);
  if (view.seen !== input.seen) stop("member_changed_reload");
  const lineUserId = text(f.line_user_id), email = text(f["Contact Email"] || f.email).toLowerCase();
  const [members, sameClient, rows] = await Promise.all([
    list(env, tables(env).members, `{line_id}=${quote(lineUserId)}`, 2),
    list(env, tables(env).clients, `{line_user_id}=${quote(lineUserId)}`, 2),
    entitlementRows(env, "", lineUserId),
  ]);
  if (members.length) stop("member_changed_reload");
  if (sameClient.length > 1) stop("duplicate_client");
  // Rights without a member row belong to somebody a person has to look at first.
  if (rows.length) stop("prior_rights_review");
  const contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
  if (contact && (await list(env, tables(env).members, `LOWER({Contact Email})=${quote(contact)}`, 1)).length) stop("email_belongs_to_member");
  // The same id the paid signup would give this LINE account.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`line:${lineUserId}`));
  const memberId = `mmd_line_${[...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 16)}`;
  return { lineUserId, clientId: client.id, fields: { line_id: lineUserId, member_id: memberId, "Full Name": "สมาชิก MMD", "Date Joined": input.joined,
    ...(contact ? { "Contact Email": contact } : {}), Clients: [client.id] } };
}

// Which rights row carries the change, and which higher rights end because the owner chose a lower
// level. Never leaves another row of the same level that outlives the new date.
function rightsPlan(state, input) {
  const higher = state.held.filter(row => rank(row.level) > rank(input.level));
  if (higher.length && !input.lower) stop("lower_level_unconfirmed");
  const own = state.rights.filter(row => row.level === input.level), end = Date.parse(endOf(input.date));
  const [latest, ...others] = own;
  if (others.some(row => !(Date.parse(row.expire_at) <= end))) stop("several_rights_rows");
  if (latest && Date.parse(latest.start_at) >= end) stop("last_day_before_start");
  return { target: latest || null, higher };
}

async function correct(env, bucket, command, actor, now) {
  const input = checkedCommand(command, now), created = input.kind === "client";
  let state, member, clientId;
  if (created) {
    const draft = await newMember(env, input, now);
    clientId = draft.clientId;
    member = { id: "", fields: draft.fields };
    state = { rights: [], held: [] };
  } else {
    member = await airtable(env, tables(env).members, "/" + encodeURIComponent(input.id));
    state = await memberState(env, member, now);
    if (state.problem) stop(state.problem);
    if (state.view.seen !== input.seen) stop("member_changed_reload");
    clientId = links(member.fields.Clients).length === 1 ? links(member.fields.Clients)[0] : "";
  }
  const { target, higher } = rightsPlan(state, input), level = LEVELS[input.level];
  const memberId = text(member.fields.member_id), lineUserId = text(member.fields.line_id);
  const entry = { at: new Date(now).toISOString(), by: text(actor.id).slice(0, 120), member_id: memberId, created, reason: input.reason,
    before: created ? null : { level: state.view.level, last_day: state.view.last_day, status: state.view.status, right: target, ended: higher },
    after: { level: input.level, last_day: input.date }, confirmed_lower: higher.length > 0 && input.lower };
  const key = `${HISTORY}${memberId}/${entry.at.replace(/[:.]/g, "-")}.json`;
  const record = done => bucket.put(key, JSON.stringify({ ...entry, done }), { httpMetadata: { contentType: "application/json" } });
  await record(false); // The old values are safe before anything changes.

  if (created) {
    const saved = await airtable(env, tables(env).members, "", { method: "PATCH", body: JSON.stringify({
      performUpsert: { fieldsToMergeOn: ["line_id"] }, typecast: false, records: [{ fields: member.fields }] }) });
    member = saved?.records?.[0] || stop("save_incomplete", 503);
    if (!RECORD.test(member.id)) stop("save_incomplete", 503);
  }
  try {
    // The new right is written before a higher one ends, so a stop half way never leaves the member with nothing.
    if (target) await patch(env, tables(env).entitlements, target.id, { expire_at: endOf(input.date), ...(target.grace_until ? { grace_until: null } : {}), member_status: "active", member_lifecycle_status: "active", access_status: "active" });
    else {
      const joined = dayOf(member.fields?.["Date Joined"]);
      const start = joined && joined <= today(now) && joined <= input.date ? joined + "T00:00:00+07:00" : input.date >= today(now) ? new Date(now).toISOString() : "";
      await airtable(env, tables(env).entitlements, "", { method: "PATCH", body: JSON.stringify({ performUpsert: { fieldsToMergeOn: ["entitlement_id"] }, typecast: false, records: [{ fields: {
        entitlement_id: `owner_${memberId}_${input.level}`, member: [member.id], ...(clientId ? { client: [clientId] } : {}),
        member_id: memberId, ...(LINE.test(lineUserId) ? { line_user_id: lineUserId } : {}),
        member_status: "active", member_lifecycle_status: "active", access_status: "active",
        capability: level.capability, ...(level.entitlement ? { entitlement_level: level.entitlement } : {}), ...(level.package ? { package_code: level.package } : {}), target_package_label: level.label,
        ...(start ? { start_at: start } : {}), expire_at: endOf(input.date), source_ref: `owner-correction:${memberId}`,
        notes: "Set by the owner on the membership page; no payment is implied.",
      } }] }) });
    }
    // Ending now, with no grace days: the owner replaced this level.
    const ended = new Date(now).toISOString();
    for (const row of higher) await patch(env, tables(env).entitlements, row.id, { expire_at: ended, grace_until: ended, member_lifecycle_status: "expired", access_status: "expired" });
    await patch(env, tables(env).members, member.id, { "Membership Tier": level.tier || null, "Membership Expiry": input.date,
      ...(Date.parse(endOf(input.date)) + GRACE_DAYS * DAY > now ? { "Membership Status": "Active" } : {}) });
  } catch { stop("save_incomplete", 503); }
  await record(true).catch(() => {});
  await notifyProtectedRoomChange(env, "admin", lineUserId);
  return (await memberState(env, await airtable(env, tables(env).members, "/" + encodeURIComponent(member.id)), now)).view;
}

async function history(bucket, memberId) {
  if (!MEMBER_ID.test(memberId)) stop("invalid_request", 400);
  const { objects = [], truncated } = await bucket.list({ prefix: `${HISTORY}${memberId}/`, limit: 100 });
  const rows = await Promise.all(objects.slice(-10).reverse().map(async item => (await bucket.get(item.key))?.json().catch(() => null)));
  return { more: Boolean(truncated), rows: rows.filter(Boolean).map(({ at, by, reason, created, before, after, done, confirmed_lower }) => ({ at, by, reason, created, before, after, done, confirmed_lower: confirmed_lower === true })) };
}

export async function handleMembershipCorrection(request, env, actor, now = Date.now()) {
  if (!actor?.id || !["owner", "admin"].includes(actor.role)) return json({ ok: false, error: "forbidden" }, 403);
  const url = new URL(request.url);
  if (["GET", "HEAD"].includes(request.method)) return page(request);
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  // Searches are sent as a body too, so names and LINE ids never land in an address or a log.
  if (request.headers.get("origin") !== url.origin || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return json({ ok: false, error: "origin_required" }, 403);
  if (!isOwnerActor(actor)) return json({ ok: false, error: "owner_required" }, 403);
  const bucket = env.LINE_SLIP_EVIDENCE;
  try {
    if (!bucket?.get || !bucket?.put || !bucket?.list) stop("history_unavailable", 503);
    const command = await request.json().catch(() => null);
    if (command?.action === "search") return json({ ok: true, today: today(now), items: await search(env, command.query, now) });
    if (command?.action === "history") return json({ ok: true, ...await history(bucket, text(command.member_id)) });
    if (command?.action === "save") return json({ ok: true, item: await correct(env, bucket, command, actor, now) });
    stop("invalid_request", 400);
  } catch (error) {
    if (error instanceof CorrectionError) return json({ ok: false, error: error.code }, error.status);
    console.error("owner_membership_correction_failed", error?.name);
    return json({ ok: false, error: "members_unavailable" }, 503);
  }
}

function page(request) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(request.method === "HEAD" ? null : MEMBERSHIP_CORRECTION_HTML.replaceAll("__NONCE__", nonce), { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private",
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-robots-tag": "noindex, nofollow",
  } });
}
