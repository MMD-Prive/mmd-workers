import { notifyProtectedRoomChange } from "../../shared/hype-protected-room-change.mjs";
import { isOwnerActor } from "./owner-my-mmd-recovery-diagnostic.js";
import { MEMBERSHIP_CORRECTION_HTML } from "./owner-membership-correction-page.js";
import { draftFromLineRename } from "./line-rename-draft.js";

// Owner page to set which level a member holds and until which day, or to add an earlier
// customer as a member, without opening Airtable. An approved payment writes the same rights row. It keeps the Members row and the
// Member Entitlements row in step and stores the values from before each change.
// It also lists the drafts read from old LINE renames, so the owner can confirm name, level and days
// once into their own fields. A rename counts for nothing until it is confirmed here. Names from the LINE
// chat list have no LINE ID; for those the owner picks the customer, or keeps the draft for later.
export const MEMBERSHIP_CORRECTION_PATH = "/internal/admin/work/membership";
const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi", CLIENTS = "tblVv58TCbwh5j1fS";
const RENAMES = "tblOs8yyLK09SKrCt", INDEX = "tblwn6I9VWie5d7Ui", RENAME_KEY = "line_ofc_per_rename_v1_", CONFIRMED = "customer-fields/v1/", DRAFT_PAGE = 10;
const CHATS = "tblkJST2MefkSZ43i", CHAT_PAGE = 10, PROTECTED = /vip|black\s*card/i;
// Names worth a look: a month, a date, a tag or a level. The draft reader decides what they mean.
const CHAT_HINTS = ["มค", "กพ", "มีค", "เมย", "พค", "มิย", "กค", "สค", "กย", "ตค", "พย", "ธค", "คม", "ยน", "พันธ์", "#", "lite", "vip", "black"];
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
  renames: env.AIRTABLE_TABLE_LINE_OFC_CURRENT_STAGING_ID || RENAMES,
  index: env.AIRTABLE_TABLE_PRE_SESSION_CLIENT_INDEX_ID || INDEX,
  chats: env.AIRTABLE_TABLE_PER_RENAME_MATCH_RESULTS_ID || CHATS,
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
// What the owner calls this customer: its own field, free of dates and levels.
const calledName = f => text(f.mmd_client_name);
const cleanName = value => text(value).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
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

async function memberState(env, record, now, loaded) {
  const f = record.fields || {}, memberId = text(f.member_id), lineUserId = text(f.line_id);
  const [rows, same] = loaded || await Promise.all([entitlementRows(env, memberId, lineUserId),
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
      line: LINE.test(lineUserId) ? "…" + lineUserId.slice(-6) : "", joined: dayOf(f["Date Joined"]), level: tier, last_day: day, status: text(f["Membership Status"]),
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
  called: calledName(record.fields || {}),
  problem: clientProblem(record.fields || {}), seen: await fingerprint([record.id, text(record.fields?.line_user_id)]) });

async function search(env, query, now) {
  const value = text(query).slice(0, 80);
  if (value.length < 2) stop("search_too_short", 400);
  const has = field => `SEARCH(${quote(value.toLowerCase())},LOWER({${field}}&""))`, line = LINE.test(value);
  const [members, clients] = await Promise.all([
    list(env, tables(env).members, line ? `{line_id}=${quote(value)}` : `OR({member_id}=${quote(value)},${has("Full Name")})`, 10),
    list(env, tables(env).clients, line ? `{line_user_id}=${quote(value)}` : `OR(${has("mmd_client_name")},${has("Client Name")},${has("Client Name (Display)")})`, 10),
  ]);
  // A customer found by name may already be a member under a different name.
  const lines = [...new Set(clients.map(row => text(row.fields?.line_user_id)).filter(id => LINE.test(id)))];
  const known = new Set(members.map(row => row.id));
  const linked = lines.length ? (await list(env, tables(env).members, `OR(${lines.map(id => `{line_id}=${quote(id)}`).join(",")})`, 20)) : [];
  const memberLines = new Set([...members, ...linked].map(row => text(row.fields?.line_id)));
  const names = new Map(clients.map(row => [text(row.fields?.line_user_id), calledName(row.fields || {}) || clientName(row.fields || {})]));
  const called = new Map(clients.map(row => [text(row.fields?.line_user_id), calledName(row.fields || {})]));
  const found = await Promise.all([...members, ...linked.filter(row => !known.has(row.id))].map(row => memberState(env, row, now)));
  return [...found.map(({ record, view }) => ({ ...view, customer_name: names.get(text(record.fields?.line_id)) || "", called: called.get(text(record.fields?.line_id)) || "" })),
    ...await Promise.all(clients.filter(row => !memberLines.has(text(row.fields?.line_user_id))).map(clientView))];
}

// One page of LINE renames with what each one seems to mean, next to what the system already holds.
async function drafts(env, bucket, command, now) {
  const params = new URLSearchParams({ pageSize: String(DRAFT_PAGE) }), field = '{Current LINE Rename}';
  // A few VIP names sit only in another import of the same LINE account. They count today, so they are listed too.
  const vip = `OR(SEARCH("vip",LOWER(${field}&"")),SEARCH("black",LOWER(${field}&"")))`, own = `FIND("${RENAME_KEY}",{Import ID}&"")=1`;
  params.set("filterByFormula", command.only === "vip" ? `AND({LINE User ID}!="",${vip})` : `AND(${field}!="",OR(${own},AND({LINE User ID}!="",${vip})))`);
  for (const name of ["Import ID", "LINE User ID", "Current LINE Rename", "Canonical Client"]) params.append("fields[]", name);
  if (text(command.next)) params.set("offset", text(command.next).slice(0, 200));
  const page = await airtable(env, tables(env).renames, "?" + params);
  if (!Array.isArray(page.records)) stop("members_unavailable", 503);
  const rows = await onePerLine(env, page.records.map(renameRow).filter(Boolean));
  const loaded = await loadDrafts(env, rows, now);
  const items = await Promise.all(loaded.map(async item => ({ ...item.view, confirmed: await confirmedMark(bucket, item) })));
  return { items, next: text(page.offset) };
}

function renameRow(record) {
  const f = record.fields || {}, lineUserId = text(f["LINE User ID"]), rename = text(f["Current LINE Rename"]);
  const own = text(f["Import ID"]) === RENAME_KEY + lineUserId.toLowerCase();
  if (!LINE.test(lineUserId) || !rename || (!own && !PROTECTED.test(rename))) return null;
  const linked = links(f["Canonical Client"]);
  return { id: record.id, own, lineUserId, rename, clientId: linked.length === 1 && RECORD.test(linked[0]) ? linked[0] : "" };
}

// The same LINE account can be in several imports. Its own rename row wins, then one tied to a customer.
async function onePerLine(env, rows) {
  const extra = [...new Set(rows.filter(row => !row.own).map(row => row.lineUserId))];
  if (!extra.length) return rows;
  const all = await list(env, tables(env).renames, `OR(${extra.map(id => `{LINE User ID}=${quote(id)}`).join(",")})`, 100);
  const order = row => [row.own ? 0 : 1, row.clientId ? 0 : 1, row.id].join(" ");
  const others = all.map(renameRow).filter(Boolean);
  return rows.filter(row => row.own || !others.some(other => other.lineUserId === row.lineUserId && order(other) < order(row)));
}

async function loadDrafts(env, rows, now) {
  if (!rows.length) return [];
  const any = terms => `OR(${terms.join(",")})`, ids = [...new Set(rows.map(row => row.clientId).filter(Boolean))];
  const lines = [...new Set(rows.map(row => row.lineUserId))], byLine = name => any(lines.map(id => `{${name}}=${quote(id)}`));
  const [clients, members] = await Promise.all([
    ids.length ? list(env, tables(env).clients, any(ids.map(id => `RECORD_ID()=${quote(id)}`)), 100) : [],
    list(env, tables(env).members, byLine("line_id"), 100),
  ]);
  const memberIds = [...new Set(members.map(row => text(row.fields?.member_id)).filter(id => MEMBER_ID.test(id)))];
  const rights = await list(env, tables(env).entitlements, any([...lines.map(id => `{line_user_id}=${quote(id)}`), ...memberIds.map(id => `{member_id}=${quote(id)}`)]), 100);
  if (rights.length >= 100) stop("too_many_rights");
  return Promise.all(rows.map(async row => {
    const client = clients.find(item => item.id === row.clientId), same = members.filter(item => text(item.fields?.line_id) === row.lineUserId);
    const problem = !row.clientId || !client ? "draft_client_missing" : LINE.test(text(client.fields?.line_user_id)) && text(client.fields.line_user_id) !== row.lineUserId ? "draft_client_conflict" : "";
    const draft = draftFromLineRename(row.rename), memberId = text(same[0]?.fields?.member_id);
    const target = same.length ? (await memberState(env, same[0], now, [rights.filter(item => text(item.fields?.line_user_id) === row.lineUserId || (memberId && text(item.fields?.member_id) === memberId)), same])).view
      : client ? await clientView(client) : { kind: "client", id: "", name: "", problem: "", seen: "" };
    // The system's own rights win over a draft; a difference is for the owner to settle.
    const flags = [...draft.flags];
    if (target.right_level && draft.level && (target.right_level !== draft.level || (draft.last_day && target.right_last_day !== draft.last_day))) flags.push("differs_from_system");
    return { ...row, client, view: { draft_id: row.id, rename: row.rename, draft: { ...draft, flags }, called: calledName(client?.fields || {}),
      target: { ...target, customer_name: calledName(client?.fields || {}) || clientName(client?.fields || {}) }, problem: problem || target.problem, draft_seen: await fingerprint([row.rename, row.clientId]) } };
  }));
}

// A rename changed after it was confirmed comes back as a new draft; the confirmed fields stay as they are.
async function confirmedMark(bucket, item) {
  if (!item.clientId) return "";
  const saved = await (await bucket.get(CONFIRMED + item.clientId + ".json"))?.json().catch(() => null);
  return !saved ? "" : saved.seen === item.view.draft_seen ? "yes" : "changed";
}

async function confirmDraft(env, bucket, command, actor, now) {
  if (!RECORD.test(text(command?.draft_id))) stop("invalid_request", 400);
  const name = cleanName(command?.name), row = renameRow(await airtable(env, tables(env).renames, "/" + encodeURIComponent(text(command.draft_id))));
  if (!name || name.length > 120) stop("name_required", 400);
  const [item] = row ? await loadDrafts(env, [row], now) : [];
  if (!item || item.view.draft_seen !== text(command.draft_seen)) stop("member_changed_reload");
  if (item.view.problem.startsWith("draft_client")) stop(item.view.problem);
  // Without a level only the name is confirmed: this customer is not a private member.
  if (text(command.level)) {
    const target = item.view.target, same = target.kind === "member" && target.matches && target.right_level === code(command.level) && target.right_last_day === text(command.last_day);
    if (!same) await correct(env, bucket, { ...command, name: "", kind: target.kind, id: target.id, reason: text(command.reason) || "ยืนยันข้อมูลเก่าจากชื่อใน LINE" }, actor, now, item.view.draft);
  }
  await saveName(env, bucket, item.client, name, actor, now);
  await bucket.put(CONFIRMED + row.clientId + ".json", JSON.stringify({ seen: item.view.draft_seen, at: new Date(now).toISOString(), by: text(actor.id).slice(0, 120),
    level: code(command.level), last_day: text(command.last_day), used_service: item.view.draft.used_service }), { httpMetadata: { contentType: "application/json" } });
  const [saved] = await loadDrafts(env, [row], now);
  return { ...saved.view, confirmed: "yes" };
}

const CHAT_DATE = "[0-9๐-๙]{1,2}[/.-][0-9๐-๙]{1,2}[/.-][0-9๐-๙]{2}|[0-9๐-๙] *(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";
// One page of the newest LINE chat list: names that look like a customer's but are tied to nobody yet.
async function chats(env, bucket, command, now) {
  const [newest] = (await airtable(env, tables(env).chats, "?maxRecords=1&sort%5B0%5D%5Bfield%5D=Snapshot&sort%5B0%5D%5Bdirection%5D=desc&fields%5B%5D=Snapshot")).records || [];
  const snapshot = text(newest?.fields?.Snapshot);
  if (!snapshot) return { items: [], next: "", snapshot: "" };
  const name = 'SUBSTITUTE(LOWER({Current LINE Rename}&""),".","")', hints = command.only === "vip" ? ["vip", "black"] : CHAT_HINTS;
  const params = new URLSearchParams({ pageSize: String(CHAT_PAGE), filterByFormula: `AND({Snapshot}=${quote(snapshot)},OR(${hints.map(hint => `FIND(${quote(hint)},${name})`).join(",")}${command.only === "vip" ? "" : `,REGEX_MATCH(LOWER({Current LINE Rename}&""),"${CHAT_DATE}")`}))` });
  for (const field of ["Snapshot", "Current LINE Rename", "LINE User ID"]) params.append("fields[]", field);
  if (text(command.next)) params.set("offset", text(command.next).slice(0, 200));
  const page = await airtable(env, tables(env).chats, "?" + params);
  if (!Array.isArray(page.records)) stop("members_unavailable", 503);
  const rows = page.records.map(chatRow).filter(Boolean);
  return { items: await loadChats(env, bucket, rows, now, true), next: text(page.offset), snapshot: snapshot.slice(0, 10) };
}

function chatRow(record) {
  const f = record.fields || {}, rename = text(f["Current LINE Rename"]), draft = draftFromLineRename(rename);
  return rename && text(f.Snapshot) && draft.level ? { id: record.id, rename, snapshot: text(f.Snapshot), lineUserId: LINE.test(text(f["LINE User ID"])) ? text(f["LINE User ID"]) : "", draft } : null;
}

async function loadChats(env, bucket, rows, now, hideTied) {
  if (!rows.length) return [];
  const named = [...new Set(rows.map(row => row.rename))].map(value => `{Current LINE Rename}=${quote(value)}`);
  const lines = [...new Set(rows.map(row => row.lineUserId).filter(Boolean))].map(id => `{LINE User ID}=${quote(id)}`);
  const [same, tied] = await Promise.all([
    list(env, tables(env).chats, `AND({Snapshot}=${quote(rows[0].snapshot)},OR(${named.join(",")}))`, 100),
    hideTied ? list(env, tables(env).renames, `AND(FIND("${RENAME_KEY}",{Import ID}&"")=1,OR(${[...named, ...lines].join(",")}))`, 100) : [],
  ]);
  const known = tied.map(renameRow).filter(Boolean);
  const items = await Promise.all(rows.map(async row => {
    // Two chats with the same name may be two people, so each keeps its own place.
    const twice = same.filter(other => text(other.fields?.["Current LINE Rename"]) === row.rename).length > 1;
    if (known.some(other => (row.lineUserId && other.lineUserId === row.lineUserId) || (!twice && !row.lineUserId && other.rename === row.rename))) return null;
    const key = `${CONFIRMED}chats/${await fingerprint(row.rename)}${twice ? "-" + row.id : ""}.json`;
    const saved = await (await bucket.get(key))?.json().catch(() => null), values = saved?.values;
    const found = row.lineUserId && saved?.state !== "confirmed" ? await search(env, row.lineUserId, now) : [];
    const draft = { ...row.draft, ...(values || {}), flags: [...row.draft.flags, ...(twice ? ["same_name"] : [])] };
    return { row, key, saved, view: { chat_id: row.id, rename: row.rename, draft, target: found.length === 1 && !found[0].problem ? found[0] : null,
      confirmed: saved?.state === "confirmed" ? "yes" : saved?.state === "kept" ? "kept" : "", customer: saved?.state === "confirmed" ? text(saved.customer) : "",
      draft_seen: await fingerprint([row.id, row.rename, saved?.at || ""]) } };
  }));
  return hideTied ? items.filter(Boolean).map(item => item.view) : items;
}

async function oneChat(env, bucket, command, now) {
  if (!RECORD.test(text(command?.chat_id))) stop("invalid_request", 400);
  const row = chatRow(await airtable(env, tables(env).chats, "/" + encodeURIComponent(text(command.chat_id))));
  const [item] = row ? await loadChats(env, bucket, [row], now, false) : [];
  if (!item || item.view.draft_seen !== text(command.draft_seen)) stop("member_changed_reload");
  const values = { name: cleanName(command.name).slice(0, 120), level: code(command.level), last_day: text(command.last_day), joined: text(command.joined) };
  if (!values.name) stop("name_required", 400);
  if (values.level && !LEVELS[values.level]) stop("level_invalid", 400);
  if (values.last_day && !realDate(values.last_day)) stop("last_day_invalid", 400);
  if (values.joined && !realDate(values.joined)) stop("joined_invalid", 400);
  return { item, values };
}
const putJson = (bucket, key, value) => bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: "application/json" } });
const chatView = async (env, bucket, item, now) => (await loadChats(env, bucket, [item.row], now, false))[0].view;

// Checked by the owner but not tied to a customer yet: nobody gets a right or a name from this.
async function keepChat(env, bucket, command, actor, now) {
  const { item, values } = await oneChat(env, bucket, command, now);
  if (item.saved?.state === "confirmed") stop("member_changed_reload");
  await putJson(bucket, item.key, { state: "kept", at: new Date(now).toISOString(), by: text(actor.id).slice(0, 120), values });
  return chatView(env, bucket, item, now);
}

async function confirmChat(env, bucket, command, actor, now) {
  const { item, values } = await oneChat(env, bucket, command, now), id = text(command.id), kind = command.kind;
  if (item.saved?.state === "confirmed") stop("member_changed_reload");
  if (!RECORD.test(id) || !["member", "client"].includes(kind)) stop("customer_required", 400);
  const record = await airtable(env, tables(env)[kind === "member" ? "members" : "clients"], "/" + encodeURIComponent(id));
  const target = kind === "member" ? (await memberState(env, record, now)).view : await clientView(record);
  if (target.problem) stop(target.problem);
  if (target.seen !== text(command.seen)) stop("member_changed_reload");
  const linked = links(record.fields?.Clients), clientId = kind === "client" ? record.id : linked.length === 1 ? linked[0] : "";
  if (!clientId) stop("draft_client_missing");
  // One customer, one confirmed name: a second one here usually means the wrong person was picked.
  if (await bucket.get(CONFIRMED + clientId + ".json")) stop("customer_already_confirmed");
  if (values.level && !(target.matches && target.right_level === values.level && target.right_last_day === values.last_day))
    await correct(env, bucket, { ...command, ...values, name: "", reason: "ยืนยันข้อมูลเก่าจากชื่อใน LINE" }, actor, now, item.row.draft);
  const client = kind === "client" ? record : await airtable(env, tables(env).clients, "/" + encodeURIComponent(clientId));
  await saveName(env, bucket, client, values.name, actor, now);
  const at = new Date(now).toISOString(), by = text(actor.id).slice(0, 120);
  await putJson(bucket, item.key, { state: "confirmed", at, by, values, client_id: clientId, customer: values.name });
  await putJson(bucket, CONFIRMED + clientId + ".json", { seen: "chat:" + item.row.id, at, by, level: values.level, last_day: values.last_day, used_service: item.row.draft.used_service });
  return chatView(env, bucket, item, now);
}

// The name goes to the customer's own field and to the search index that Create Job reads.
async function saveName(env, bucket, client, name, actor, now) {
  const lineUserId = text(client.fields?.line_user_id);
  const aliases = LINE.test(lineUserId) ? (await list(env, tables(env).index, `{line_user_id}=${quote(lineUserId)}`, 20)).filter(row => links(row.fields?.linked_client).length === 1 && links(row.fields.linked_client)[0] === client.id) : [];
  const stale = aliases.filter(row => text(row.fields?.preferred_name) !== name), before = calledName(client.fields || {});
  if (before === name && !stale.length) return;
  const at = new Date(now).toISOString();
  await bucket.put(`${CONFIRMED}names/${client.id}/${at.replace(/[:.]/g, "-")}.json`, JSON.stringify({ at, by: text(actor.id).slice(0, 120), before,
    index: stale.map(row => ({ id: row.id, name: text(row.fields?.preferred_name) })), after: name }), { httpMetadata: { contentType: "application/json" } });
  try {
    for (const row of stale) await patch(env, tables(env).index, row.id, { preferred_name: name });
    if (before !== name) await patch(env, tables(env).clients, client.id, { mmd_client_name: name });
  } catch { stop("save_incomplete", 503); }
}

function checkedCommand(command, now) {
  const level = code(command?.level), date = text(command?.last_day), reason = text(command?.reason).slice(0, 300);
  if (!RECORD.test(text(command?.id)) || !["member", "client"].includes(command?.kind)) stop("invalid_request", 400);
  if (!LEVELS[level]) stop("level_invalid", 400);
  if (!realDate(date) || date < "2019-01-01" || date > today(now + 6 * 366 * DAY)) stop("last_day_invalid", 400);
  if (reason.length < 3) stop("reason_required", 400);
  return { id: text(command.id), kind: command.kind, seen: text(command.seen), level, date, reason, name: cleanName(command.name).slice(0, 120), joined: text(command.joined), lower: command.lower === true };
}

async function newMember(env, input, now, old) {
  // An old name may not say when the customer first joined; that day then stays empty.
  if (!(old && !input.joined) && (!realDate(input.joined) || input.joined < "2019-01-01" || input.joined > today(now))) stop("joined_invalid", 400);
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
  return { lineUserId, clientId: client.id, fields: { line_id: lineUserId, member_id: memberId, "Full Name": "สมาชิก MMD", ...(input.joined ? { "Date Joined": input.joined } : {}),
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

async function correct(env, bucket, command, actor, now, old) {
  const input = checkedCommand(command, now), created = input.kind === "client";
  let state, member, clientId;
  if (created) {
    const draft = await newMember(env, input, now, old);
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
  // A member who has no joining date yet may get one here; a known date is never replaced.
  const joinedNow = !created && input.joined && !dayOf(member.fields["Date Joined"]) ? input.joined : "";
  if (joinedNow && (!realDate(joinedNow) || joinedNow < "2019-01-01" || joinedNow > today(now))) stop("joined_invalid", 400);
  if (joinedNow > input.date) stop("last_day_before_joined", 400);
  const { target, higher } = rightsPlan(state, input), level = LEVELS[input.level];
  const memberId = text(member.fields.member_id), lineUserId = text(member.fields.line_id);
  const entry = { at: new Date(now).toISOString(), by: text(actor.id).slice(0, 120), member_id: memberId, created, reason: input.reason,
    before: created ? null : { level: state.view.level, last_day: state.view.last_day, status: state.view.status, right: target, ended: higher },
    after: { level: input.level, last_day: input.date } };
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
      const joined = old?.start || dayOf(member.fields?.["Date Joined"]) || joinedNow;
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
    await patch(env, tables(env).members, member.id, { "Membership Tier": level.tier || null, "Membership Expiry": input.date, ...(joinedNow ? { "Date Joined": joinedNow } : {}),
      ...(Date.parse(endOf(input.date)) + GRACE_DAYS * DAY > now ? { "Membership Status": "Active" } : {}) });
  } catch { stop("save_incomplete", 503); }
  if (input.name && clientId) await saveName(env, bucket, await airtable(env, tables(env).clients, "/" + encodeURIComponent(clientId)), input.name, actor, now);
  await record(true).catch(() => {});
  await notifyProtectedRoomChange(env, "admin", lineUserId);
  return (await memberState(env, await airtable(env, tables(env).members, "/" + encodeURIComponent(member.id)), now)).view;
}

async function history(bucket, memberId) {
  if (!MEMBER_ID.test(memberId)) stop("invalid_request", 400);
  const { objects = [], truncated } = await bucket.list({ prefix: `${HISTORY}${memberId}/`, limit: 100 });
  const rows = await Promise.all(objects.slice(-10).reverse().map(async item => (await bucket.get(item.key))?.json().catch(() => null)));
  return { more: Boolean(truncated), rows: rows.filter(Boolean).map(({ at, by, reason, created, before, after, done }) => ({ at, by, reason, created, before, after, done })) };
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
    if (command?.action === "drafts") return json({ ok: true, today: today(now), ...await drafts(env, bucket, command, now) });
    if (command?.action === "confirm") return json({ ok: true, item: await confirmDraft(env, bucket, command, actor, now) });
    if (command?.action === "chats") return json({ ok: true, today: today(now), ...await chats(env, bucket, command, now) });
    if (command?.action === "keep_chat") return json({ ok: true, item: await keepChat(env, bucket, command, actor, now) });
    if (command?.action === "confirm_chat") return json({ ok: true, item: await confirmChat(env, bucket, command, actor, now) });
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
