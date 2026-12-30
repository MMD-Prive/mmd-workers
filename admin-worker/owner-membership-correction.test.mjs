import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { handleMembershipCorrection, MEMBERSHIP_CORRECTION_PATH as PATH } from "./src/owner-membership-correction.js";
import { draftFromLineRename } from "./src/line-rename-draft.js";
import { resolveMemberEntitlements } from "../auth-worker/src/member-entitlement-resolver.js";
import worker from "./src/admin-login-hero-worker.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const ORIGIN = "https://mmdbkk.com", NOW = Date.parse("2026-12-24T12:00:00+07:00"), OWNER = { id: "per", role: "owner" };
const line = n => "U" + String(n).padStart(32, "0");
const MEMBERS = "tblgWc5VRon5o8Mhk", RIGHTS = "tblNImdF9PKAxhXGi", CLIENTS = "tblVv58TCbwh5j1fS", RENAMES = "tblOs8yyLK09SKrCt", INDEX = "tblwn6I9VWie5d7Ui", CHATS = "tblkJST2MefkSZ43i";

function world({ members = [], rights = [], clients = [], renames = [], index = [], chats = [] } = {}) {
  const rows = { [MEMBERS]: members, [RIGHTS]: rights, [CLIENTS]: clients, [RENAMES]: renames, [INDEX]: index, [CHATS]: chats }, files = new Map(), log = [];
  let made = 0, failOn = "";
  const matches = (fields, formula) => [...formula.matchAll(/SEARCH\("([^"]*)",LOWER\(\{([^}]+)\}&""\)\)|LOWER\(\{([^}]+)\}\)="([^"]*)"|\{([^}]+)\}="([^"]*)"/g)]
    .some(([, needle, a, b, exact, c, same]) => a ? String(fields[a] ?? "").toLowerCase().includes(needle)
      : b ? String(fields[b] ?? "").toLowerCase() === exact : String(fields[c] ?? "") === same);
  const env = { AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "app",
    LINE_SLIP_EVIDENCE: {
      put: async (key, body) => { log.push("history"); files.set(key, body); },
      get: async key => files.has(key) ? { json: async () => JSON.parse(files.get(key)) } : null,
      list: async ({ prefix }) => ({ objects: [...files.keys()].filter(k => k.startsWith(prefix)).sort().map(key => ({ key })) }),
    },
    AIRTABLE_HTTP: { async fetch(request) {
      const url = new URL(request.url), [, , , table, id] = url.pathname.split("/");
      if (request.method === "GET") {
        if (id) { const row = rows[table].find(r => r.id === id); return row ? Response.json(structuredClone(row)) : new Response("", { status: 404 }); }
        const asked = url.searchParams.get("filterByFormula");
        if (table === CHATS && url.searchParams.has("sort[0][field]")) return Response.json({ records: [...chats].sort((a, b) => b.fields.Snapshot.localeCompare(a.fields.Snapshot)).slice(0, 1) });
        if (table === CHATS) {
          const snapshot = asked.match(/\{Snapshot\}="([^"]+)"/)[1], names = [...asked.matchAll(/\{Current LINE Rename\}="([^"]*)"/g)].map(m => m[1]), hints = [...asked.matchAll(/FIND\("([^"]+)"/g)].map(m => m[1]), dated = asked.match(/REGEX_MATCH\([^,]+,"([^"]+)"/)?.[1];
          return Response.json({ records: structuredClone(chats.filter(r => r.fields.Snapshot === snapshot && (names.length ? names.includes(r.fields["Current LINE Rename"]) : (dated && new RegExp(dated).test(r.fields["Current LINE Rename"])) || hints.some(h => r.fields["Current LINE Rename"].toLowerCase().replaceAll(".", "").includes(h))))) });
        }
        if (table === RENAMES && !url.searchParams.has("pageSize")) return Response.json({ records: structuredClone(renames.filter(r => matches(r.fields, asked) && (!asked.includes("Import ID") || r.fields["Import ID"].startsWith("line_ofc_per_rename_v1_")))) });
        if (table === RENAMES) {
          const from = Number(url.searchParams.get("offset") || 0), size = Number(url.searchParams.get("pageSize"));
          const found = renames.filter(r => (asked.includes("FIND(") && r.fields["Import ID"].startsWith("line_ofc_per_rename_v1_")) || /vip|black/i.test(r.fields["Current LINE Rename"]));
          return Response.json({ records: structuredClone(found.slice(from, from + size)), ...(found.length > from + size ? { offset: String(from + size) } : {}) });
        }
        if (asked.includes("RECORD_ID()")) return Response.json({ records: structuredClone(rows[table].filter(r => asked.includes(`"${r.id}"`))) });
        return Response.json({ records: structuredClone(rows[table].filter(r => matches(r.fields, url.searchParams.get("filterByFormula"))).slice(0, Number(url.searchParams.get("maxRecords")))) });
      }
      log.push(table);
      if (failOn === table) return new Response("", { status: 422 });
      const body = await request.json();
      assert.equal(body.typecast, false);
      if (id) { const row = rows[table].find(r => r.id === id); Object.assign(row.fields, body.fields); return Response.json(row); }
      const [key] = body.performUpsert.fieldsToMergeOn, fields = body.records[0].fields;
      let row = rows[table].find(r => r.fields[key] === fields[key]);
      if (row) Object.assign(row.fields, fields); else rows[table].push(row = { id: "recNew" + String(++made).padStart(4, "0"), fields });
      return Response.json({ records: [row] });
    } } };
  return { env, members, rights, clients, index, renames, files, log, fail: table => { failOn = table; } };
}
const member = (n, fields = {}) => ({ id: "recMember" + n, fields: { member_id: "m" + n, line_id: line(n), "Full Name": "Somchai " + n, "Membership Tier": "Standard", "Membership Status": "Active", "Membership Expiry": "2026-11-30", Clients: ["recClient" + n], ...fields } });
const right = (n, fields = {}) => ({ id: "recRight" + n + (fields.tag || ""), fields: { member_id: "m" + n, line_user_id: line(n), package_code: "standard", capability: "private_standard", member_status: "active", access_status: "active", start_at: "2025-12-01T00:00:00Z", expire_at: "2026-11-30T16:59:59.999Z", ...fields } });
const client = (n, fields = {}) => ({ id: "recClient" + n, fields: { line_user_id: line(n), "Client Name": "Lookkaa " + n, ...fields } });
const post = async (env, body, actor = OWNER, headers = { origin: ORIGIN, "content-type": "application/json" }) => {
  const response = await handleMembershipCorrection(new Request(ORIGIN + PATH, { method: "POST", headers, body: JSON.stringify(body) }), env, actor, NOW);
  return { status: response.status, ...await response.json() };
};
const find = async (w, query) => (await post(w.env, { action: "search", query })).items;
const save = (w, item, change = {}) => post(w.env, { action: "save", kind: item.kind, id: item.id, seen: item.seen, level: "standard", last_day: "2027-12-31", reason: "แก้ตามประวัติ", ...change });

test("only the owner may look up or change members", async () => {
  const w = world({ members: [member(1)] }), ask = { action: "search", query: "somchai" };
  assert.equal((await post(w.env, ask, { id: "a", role: "admin" })).error, "owner_required");
  assert.equal((await post(w.env, ask, { id: "p", role: "mms_partner" })).status, 403);
  assert.equal((await post(w.env, ask, null)).status, 403);
  assert.equal((await post(w.env, ask, OWNER, { origin: "https://evil.test", "content-type": "application/json" })).status, 403);
  assert.deepEqual(w.log, []);
});

test("a corrected date reaches both tables, and the old values are stored first", async () => {
  const w = world({ members: [member(1)], rights: [right(1)] });
  const [item] = await find(w, "somchai");
  assert.equal(item.matches, true);
  assert.equal(item.line, "…000001");
  assert.ok(!JSON.stringify(item).includes(line(1)));
  const saved = await save(w, item);
  assert.equal(saved.item.matches, true);
  assert.equal(w.members[0].fields["Membership Expiry"], "2027-12-31");
  assert.equal(w.rights[0].fields.expire_at, "2027-12-31T16:59:59.999Z");
  assert.deepEqual(w.log, ["history", RIGHTS, MEMBERS, "history"]);
  const [{ before, done, reason }] = (await post(w.env, { action: "history", member_id: "m1" })).rows;
  assert.deepEqual([before.last_day, before.right.expire_at, done, reason], ["2026-11-30", "2026-11-30T16:59:59.999Z", true, "แก้ตามประวัติ"]);
  assert.equal((await save(w, item)).error, "member_changed_reload");
});

test("a member without rights gets a row the membership resolver accepts", async () => {
  const w = world({ members: [member(2, { "Date Joined": "2024-05-01" })] });
  const [item] = await find(w, "m2");
  assert.equal(item.matches, false);
  assert.equal((await save(w, item, { level: "premium" })).item.matches, true);
  assert.equal(w.members[0].fields["Membership Tier"], "Premium");
  assert.equal(w.rights.length, 1);
  assert.deepEqual(w.rights[0].fields.member, ["recMember2"]);
  assert.ok(!w.rights[0].fields.payment_ref && !/action=/.test(w.rights[0].fields.notes));
  const snapshot = resolveMemberEntitlements(w.rights, { now: new Date(NOW).toISOString() });
  assert.deepEqual(snapshot.capability_state.active, ["private_premium"]);
});

// The choices that exist in the two tables (read 24 Dec 2026). A write with any other value is refused.
const CHOICES = { "Membership Tier": ["Standard", "Premium", "Black Card", "VIP", "SVIP"], package_code: ["standard", "premium", "vip", "black_card", "guest_pass", "red_card"],
  entitlement_level: ["public", "standard_basic", "guest_limited", "premium", "vip", "black_card", "red_card"], access_status: ["active", "grace", "expired", "pending_payment", "pending_review", "revoked"],
  member_lifecycle_status: ["active", "grace", "expired", "pending_review", "suspended", "blocked", "revoked"], member_status: ["standard", "premium", "vip", "black_card", "guest_pass", "inactive", "blocked", "active"],
  capability: ["public_member", "red_card", "guest_pass", "private_standard", "private_premium", "vip", "svip", "black_card"] };
const listed = w => { for (const { fields } of [...w.members, ...w.rights]) for (const [name, allowed] of Object.entries(CHOICES)) assert.ok(fields[name] == null || allowed.includes(fields[name]), name + "=" + fields[name]); };
const active = w => resolveMemberEntitlements(w.rights, { now: new Date(NOW + 1000).toISOString() });

test("the owner can give any level until any day", async () => {
  for (const [level, capability, tier] of [["mmd_member", "public_member", null], ["elite", "public_member", null], ["standard", "private_standard", "Standard"], ["premium", "private_premium", "Premium"],
    ["vip", "vip", "VIP"], ["svip", "svip", "SVIP"], ["black_card", "black_card", "Black Card"]]) {
    const w = world({ members: [member(2, { "Membership Tier": undefined })] }), [item] = await find(w, "m2");
    const { item: saved } = await save(w, item, { level, last_day: "2028-07-31" });
    assert.deepEqual([saved.matches, saved.right_level, saved.right_last_day, saved.right_source], [true, level, "2028-07-31", "owner"], level);
    assert.equal(w.members[0].fields["Membership Tier"], tier);
    assert.deepEqual(active(w).capability_state.active, [capability]);
    if (level === "elite") assert.equal(active(w).entitlements[0].package_code, "elite");
    listed(w);
  }
});

test("choosing a lower level needs a clear yes, ends the higher right at once and keeps its old values", async () => {
  const w = world({ members: [member(1, { "Membership Tier": "VIP" })], rights: [right(1, { package_code: "vip", capability: "vip", expire_at: "2028-07-31T16:59:59.999Z" })] });
  let [item] = await find(w, "m1");
  assert.equal(item.top_level, "vip");
  assert.equal((await save(w, item, { level: "premium" })).error, "lower_level_unconfirmed");
  assert.deepEqual(w.log, []);
  assert.deepEqual((await save(w, item, { level: "premium", lower: true })).item.right_level, "premium");
  assert.deepEqual(active(w).capability_state.active, ["private_premium"]);
  assert.deepEqual(active(w).capability_state.grace, []);
  assert.equal((await post(w.env, { action: "history", member_id: "m1" })).rows[0].before.ended[0].expire_at, "2028-07-31T16:59:59.999Z");
  listed(w);
  [item] = await find(w, "m1");
  assert.equal((await save(w, item, { level: "vip", last_day: "2028-07-31" })).item.right_level, "vip");
  assert.equal(w.rights.length, 2);
  assert.ok(active(w).capability_state.active.includes("vip"));
});

test("rights from an approved payment show as the current level even when the member row is older", async () => {
  const w = world({ members: [member(1, { "Membership Expiry": "" })], rights: [right(1, { package_code: "premium", capability: "private_premium", payment_ref: "pay_1", expire_at: "2028-12-24T16:59:59.999Z" })] });
  const [item] = await find(w, "m1");
  assert.deepEqual([item.right_level, item.right_last_day, item.right_source, item.matches], ["premium", "2028-12-24", "payment", false]);
});

test("a customer's name is never read as a level", async () => {
  const w = world({ clients: [client(5, { "Client Name": "Lookkaa - SVIP -" })] }), [item] = await find(w, "lookkaa");
  assert.ok(!("named_level" in item));
  assert.equal((await save(w, item, { level: "svip", joined: "2024-02-01" })).item.right_level, "svip");
});

const rename = (n, name, fields = {}) => ({ id: "recRename" + n, fields: { "Import ID": "line_ofc_per_rename_v1_" + line(n).toLowerCase(), "LINE User ID": line(n), "Current LINE Rename": name, "Canonical Client": ["recClient" + n], ...fields } });
const drafts = async (w, more = {}) => post(w.env, { action: "drafts", ...more });
const confirm = (w, item, change = {}) => post(w.env, { action: "confirm", draft_id: item.draft_id, draft_seen: item.draft_seen, seen: item.target.seen, name: item.draft.name, level: item.draft.level, last_day: item.draft.last_day, joined: item.draft.joined, ...change });

test("the owner's naming pattern becomes a draft", () => {
  for (const [name, expected, flags] of [
    ["โก้ 15 ธค 69 x 2", ["โก้", "premium", "2026-12-15", "2028-12-15", ""], ["start_or_renewal"]],
    ["แมม 17 มี.ค. 69 Lite", ["แมม", "standard", "2026-03-17", "2027-03-17", ""], ["one_year_assumed", "start_or_renewal"]],
    ["นนท์ 5/10/2026 x2 #client #purchased", ["นนท์", "premium", "2026-10-05", "2028-10-05", ""], ["start_or_renewal"]],
    ["ต้น 3 พค ๖๙ x 2 #memOct24 #memMay26", ["ต้น", "premium", "2026-05-03", "2028-05-03", "2024-10-01"], ["joined_day_unknown"]],
    ["เอ 3 พค 69 x 2 #mem2024", ["เอ", "premium", "2026-05-03", "2028-05-03", ""], ["tag_date_mismatch", "joined_day_unknown"]],
    ["Lookkaa - SVIP -", ["Lookkaa", "svip", "", "2028-07-31", ""], ["owner_level"]],
    ["Ken Black Card", ["Ken", "black_card", "", "", ""], ["owner_level"]],
    ["บี 31 กพ 69", ["บี", "premium", "", "", ""], ["date_unreadable"]],
    ["ซี #client", ["ซี", "premium", "", "", ""], ["no_date"]],
    ["ดี 1 มค 69 5 กพ 69", ["ดี", "premium", "", "", ""], ["several_dates"]],
    ["อี 1 มค 69 x 12", ["อี", "premium", "2026-01-01", "", ""], ["years_unclear", "start_or_renewal"]],
    ["คุณหมอ", ["คุณหมอ", "", "", "", ""], []],
    ["โก้ Elite 15 ธค 69", ["โก้", "elite", "2026-12-15", "", ""], ["other_package", "start_or_renewal"]],
    ["โก้ MMD Member 15 ธค 69 x 2", ["โก้", "mmd_member", "2026-12-15", "", ""], ["other_package", "start_or_renewal"]],
    ["โก้ Red Card 15 ธค 69", ["โก้", "", "2026-12-15", "", ""], ["other_package", "start_or_renewal"]],
    ["29 กพ 67", ["", "premium", "2024-02-29", "2025-02-28", ""], ["one_year_assumed", "start_or_renewal", "no_name"]],
    // The owner's own example, with every tag.
    ["โก้ 15 พค 69 x 2 #client #purchased #mem2024 #memOct24 #mem2026 #memMay26", ["โก้", "premium", "2026-05-15", "2028-05-15", "2024-10-01"], ["joined_day_unknown"]],
    ["โก้ Lite 15 ธค 69 x 2 ปี", ["โก้", "standard", "2026-12-15", "2028-12-15", ""], ["start_or_renewal"]],
    ["โก้ 15 ธค 69 (2 ปี)", ["โก้", "premium", "2026-12-15", "2028-12-15", ""], ["start_or_renewal"]],
    ["โก้ 15 Dec 26 x2", ["โก้", "premium", "2026-12-15", "2028-12-15", ""], ["start_or_renewal"]],
    ["0123_โก้ 15 ธค 69 x 2", ["โก้", "premium", "2026-12-15", "2028-12-15", ""], ["start_or_renewal"]],
    ["โก้ 15 กก 69", ["โก้", "premium", "", "", ""], ["date_unreadable"]],
    ["โก้ 15 ธค", ["โก้", "premium", "", "", ""], ["date_unreadable"]],
    ["โก้ 7 15 ธค 69 x 2", ["โก้ 7", "premium", "2026-12-15", "2028-12-15", ""], ["start_or_renewal", "number_left"]],
  ]) {
    const draft = draftFromLineRename(name);
    assert.deepEqual([draft.name, draft.level, draft.start, draft.last_day, draft.joined], expected, name);
    assert.deepEqual(draft.flags, flags, name);
  }
  assert.deepEqual(["นนท์ #purchased", "นนท์ #client", "นนท์ 1 มค 69"].map(name => draftFromLineRename(name).used_service), [true, false, null]);
});

test("a confirmed draft fills the separate fields once, and a later rename changes nothing by itself", async () => {
  const w = world({ clients: [client(5)], renames: [rename(5, "โก้ 15 ธค 69 x 2 #purchased")], index: [{ id: "recIndex5", fields: { line_user_id: line(5), linked_client: ["recClient5"], preferred_name: "โก้ 15 ธค 69 x 2 #purchased" } }] });
  let [item] = (await drafts(w)).items;
  assert.deepEqual([item.confirmed, item.target.kind, item.called], ["", "client", ""]);
  assert.ok(!JSON.stringify(item.target).includes(line(5)));
  assert.deepEqual(w.log, []);
  const saved = await confirm(w, item);
  assert.deepEqual([saved.item.confirmed, saved.item.called, saved.item.target.right_level, saved.item.target.right_last_day], ["yes", "โก้", "premium", "2028-12-15"]);
  assert.deepEqual([w.clients[0].fields.mmd_client_name, w.index[0].fields.preferred_name, w.members[0].fields["Date Joined"], w.rights[0].fields.start_at], ["โก้", "โก้", undefined, "2026-12-15T00:00:00+07:00"]);
  assert.ok([...w.files.values()].some(v => v.includes("โก้ 15 ธค 69 x 2 #purchased")), "the old name is kept");
  listed(w);
  [item] = (await drafts(w)).items;
  assert.equal(item.confirmed, "yes");
  const before = JSON.stringify([w.members, w.rights, w.clients]);
  w.renames[0].fields["Current LINE Rename"] = "โก้ VIP";
  [item] = (await drafts(w)).items;
  assert.equal(item.confirmed, "changed");
  assert.ok(item.draft.flags.includes("differs_from_system"));
  assert.equal(JSON.stringify([w.members, w.rights, w.clients]), before);
});

test("a customer who is not a member gets only a name", async () => {
  const w = world({ clients: [client(6)], renames: [rename(6, "คุณหมอ")] }), [item] = (await drafts(w)).items;
  assert.equal((await confirm(w, item)).item.confirmed, "yes");
  assert.deepEqual([w.members.length, w.rights.length, w.clients[0].fields.mmd_client_name], [0, 0, "คุณหมอ"]);
});

test("rights the system already holds win over a rename, and equal ones are not written again", async () => {
  const w = world({ members: [member(1, { "Date Joined": undefined })], rights: [right(1)], clients: [client(1)], renames: [rename(1, "หนึ่ง 30 พย 68 Lite")] });
  let [item] = (await drafts(w)).items;
  assert.deepEqual(item.draft.flags, ["one_year_assumed", "start_or_renewal"]);
  assert.equal((await confirm(w, item)).ok, true);
  assert.ok(!w.log.includes(RIGHTS) && !w.log.includes(MEMBERS));
  w.renames[0].fields["Current LINE Rename"] = "หนึ่ง 1 ธค 69 x 2";
  [item] = (await drafts(w)).items;
  assert.ok(item.draft.flags.includes("differs_from_system"));
});

test("drafts that cannot be tied to one customer are refused, and VIP can be listed first", async () => {
  const w = world({ clients: [client(7), client(8, { line_user_id: line(9) })], renames: [rename(7, "เจ็ด VIP", { "Canonical Client": [] }), rename(8, "แปด"), ...Array.from({ length: 12 }, (_, i) => rename(20 + i, "ลูกค้า"))] });
  const first = await drafts(w), last = await drafts(w, { next: first.next });
  assert.deepEqual([first.items.length, last.items.length, last.next], [10, 4, ""]);
  assert.deepEqual(first.items.slice(0, 2).map(i => i.problem), ["draft_client_missing", "draft_client_conflict"]);
  for (const item of first.items.slice(0, 2)) assert.equal((await confirm(w, item)).error, item.problem);
  assert.deepEqual((await drafts(w, { only: "vip" })).items.map(i => i.rename), ["เจ็ด VIP"]);
  assert.equal((await confirm(w, { ...first.items[1], draft_seen: "old" })).error, "member_changed_reload");
  assert.equal((await confirm(w, first.items[1], { name: " " })).error, "name_required");
  assert.deepEqual(w.log, []);
  assert.equal((await post(w.env, { action: "drafts" }, { id: "a", role: "admin" })).error, "owner_required");
});

test("a past date leaves the member expired instead of reactivating them", async () => {
  const w = world({ members: [member(3, { "Membership Status": "Expired" })], rights: [right(3)] });
  const [item] = await find(w, "m3");
  assert.equal((await save(w, item, { last_day: "2026-10-31" })).ok, true);
  assert.equal(w.members[0].fields["Membership Status"], "Expired");
  assert.equal(resolveMemberEntitlements(w.rights, { now: new Date(NOW).toISOString() }).capability_state.active.length, 0);
});

test("cases a person must check first are refused before anything is written", async () => {
  const cases = [
    ["member_blocked", { members: [member(1, { "Membership Status": "Blocked" })] }],
    ["member_blocked", { members: [member(1)], rights: [right(1, { access_status: "revoked" })] }],
    ["duplicate_member", { members: [member(1), { ...member(1), id: "recMember9" }] }],
    ["lower_level_unconfirmed", { members: [member(1, { "Membership Tier": "Premium" })], rights: [right(1, { package_code: "premium", capability: "private_premium", expire_at: "2027-06-30T16:59:59.999Z" })] }],
    ["several_rights_rows", { members: [member(1)], rights: [right(1, { expire_at: "2029-01-01T00:00:00Z" }), right(1, { tag: "b", expire_at: "2028-06-01T00:00:00Z" })] }],
    ["last_day_before_start", { members: [member(1)], rights: [right(1, { start_at: "2028-01-01T00:00:00Z", expire_at: "2029-01-01T00:00:00Z" })] }],
  ];
  for (const [error, rows] of cases) {
    const w = world(rows), [item] = await find(w, "m1");
    assert.equal((await save(w, item)).error, error);
    assert.deepEqual(w.log, [], error);
  }
  const w = world({ members: [member(1)], rights: [right(1)] }), [item] = await find(w, "m1");
  for (const [error, change] of [["level_invalid", { level: "red_card" }], ["last_day_invalid", { last_day: "2027-02-30" }], ["last_day_invalid", { last_day: "2099-01-01" }], ["reason_required", { reason: " " }]]) {
    assert.equal((await save(w, item, change)).error, error);
  }
  assert.deepEqual(w.log, []);
});

test("an earlier customer becomes a member with the real joining date", async () => {
  const w = world({ clients: [client(5)] });
  const [item] = await find(w, "lookkaa");
  assert.equal(item.kind, "client");
  assert.equal((await save(w, item)).error, "joined_invalid");
  assert.equal((await save(w, item, { joined: "2024-02-01" })).item.matches, true);
  assert.match(w.members[0].fields.member_id, /^mmd_line_[0-9a-f]{16}$/);
  assert.equal(w.members[0].fields["Date Joined"], "2024-02-01");
  assert.deepEqual(w.members[0].fields.Clients, ["recClient5"]);
  const again = await find(w, "lookkaa");
  assert.equal(again.length, 1);
  assert.deepEqual([again[0].kind, again[0].customer_name], ["member", "Lookkaa 5"]);
});

test("a customer who may already be known is not added twice", async () => {
  const joined = "2024-02-01";
  for (const [error, rows] of [
    ["client_line_missing", { clients: [client(5, { line_user_id: "" })] }],
    ["client_already_linked", { clients: [client(5, { Members: ["recMember7"] })] }],
    ["duplicate_client", { clients: [client(5), { ...client(5), id: "recClient8" }] }],
    ["prior_rights_review", { clients: [client(5)], rights: [right(5)] }],
    ["email_belongs_to_member", { clients: [client(5, { "Contact Email": "A@example.com" })], members: [member(6, { "Contact Email": "a@example.com" })] }],
  ]) {
    const w = world(rows), item = (await find(w, "lookkaa")).find(row => row.kind === "client");
    assert.equal((await save(w, item, { joined })).error, error);
    assert.deepEqual(w.log, [], error);
  }
});

test("a save that stops half way says so and can be repeated", async () => {
  const w = world({ members: [member(1)], rights: [right(1)] });
  let [item] = await find(w, "m1");
  w.fail(MEMBERS);
  assert.equal((await save(w, item)).error, "save_incomplete");
  assert.equal([...w.files.values()].filter(v => JSON.parse(v).done).length, 0);
  w.fail("");
  [item] = await find(w, "m1");
  assert.equal(item.matches, false);
  assert.equal((await save(w, item)).item.matches, true);
  assert.equal(w.rights.length, 1);
});

test("the address needs a login", async () => {
  const response = await worker.fetch(new Request(ORIGIN + PATH, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: "{}" }), {}, { waitUntil() {} });
  assert.equal(response.status, 303);
  assert.match(response.headers.get("location"), /\/internal\/admin\/login/);
});

test("the page finds a member, shows the difference and saves", async () => {
  const w = world({ members: [member(1, { "Membership Expiry": "2027-01-31" })], rights: [right(1)] });
  const html = await (await handleMembershipCorrection(new Request(ORIGIN + PATH), w.env, OWNER, NOW)).text();
  const dom = new JSDOM(html, { url: ORIGIN + PATH, runScripts: "dangerously", beforeParse(window) {
    window.Element.prototype.scrollIntoView = () => {};
    window.fetch = (path, init) => handleMembershipCorrection(new Request(ORIGIN + path, { ...init, headers: { ...init.headers, origin: ORIGIN } }), w.env, OWNER, NOW);
  } });
  const $ = id => dom.window.document.getElementById(id), wait = () => new Promise(r => setTimeout(r, 20)), send = form => form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  try {
    $("query").value = "somchai"; send($("find")); await wait();
    assert.match($("results").textContent, /Standard · ถึง 30 พฤศจิกายน 2569.*ตารางสมาชิกยังเป็นค่าเก่า: Standard ถึง 31 มกราคม 2570/s);
    $("results").querySelector("button").click(); await wait();
    assert.deepEqual([$("joinedRow").hidden, $("form").elements.joined.required], [false, false]);
    const field = $("form").elements;
    field.last_day.value = "2027-12-31"; field.last_day.oninput(); field.reason.value = "ตรวจแล้ว";
    assert.match($("confirm").textContent, /Standard ใช้ได้ถึง 31 ธันวาคม 2570/);
    send($("form")); await wait();
    assert.match($("message").textContent, /บันทึกแล้ว/);
    assert.equal(w.members[0].fields["Membership Expiry"], "2027-12-31");
    $("results").querySelector("button").click(); await wait();
    assert.equal($("lower").hidden, true);
    field.level.value = "elite"; field.level.onchange();
    assert.match($("lower").textContent, /สิทธิ์ Standard จะหยุดทันที/);
    field.reason.value = "ลดระดับ"; send($("form")); await wait();
    assert.match($("message").textContent, /บันทึกแล้ว: Elite/);
  } finally { dom.window.close(); }
});

test("the page confirms a clear draft with one press and asks for a look at the others", async () => {
  const w = world({ clients: [client(5), client(6), client(7)], renames: [rename(5, "โก้ 15 ธค 69 x 2"), rename(6, "Lookkaa SVIP"), rename(7, "คุณหมอ")] });
  const html = await (await handleMembershipCorrection(new Request(ORIGIN + PATH), w.env, OWNER, NOW)).text();
  const dom = new JSDOM(html, { url: ORIGIN + PATH, runScripts: "dangerously", beforeParse(window) {
    window.Element.prototype.scrollIntoView = () => {};
    window.fetch = (path, init) => handleMembershipCorrection(new Request(ORIGIN + path, { ...init, headers: { ...init.headers, origin: ORIGIN } }), w.env, OWNER, NOW);
  } });
  const $ = id => dom.window.document.getElementById(id), wait = () => new Promise(r => setTimeout(r, 40)), cards = () => [...$("results").children];
  const press = (card, label) => [...card.querySelectorAll("button")].find(b => b.textContent === label)?.click();
  try {
    $("every").click(); await wait();
    assert.equal(cards().length, 3);
    assert.match(cards()[0].textContent, /โก้ · Premium · ถึง 15 ธันวาคม 2571/);
    assert.equal(cards()[1].querySelectorAll("button").length, 1);
    press(cards()[0], "ถูกต้อง ยืนยัน"); await wait();
    assert.match($("message").textContent, /ยืนยันแล้ว: โก้ · Premium ถึง 15 ธันวาคม 2571/);
    assert.equal(cards().length, 2);
    press(cards()[0], "แก้ก่อนยืนยัน"); await wait();
    const field = $("form").elements;
    assert.deepEqual([field.called.value, field.level.value, field.last_day.value, $("reasonRow").hidden, field.joined.required], ["Lookkaa", "svip", "2028-07-31", true, false]);
    field.joined.value = "2024-02-01"; field.checked.checked = true;
    $("form").dispatchEvent(new dom.window.Event("submit", { cancelable: true })); await wait();
    assert.match($("message").textContent, /Lookkaa · SVIP/);
    press(cards()[0], "แก้ก่อนยืนยัน"); await wait();
    assert.deepEqual([field.level.value, $("lastRow").hidden, field.last_day.required, field.joined.required], ["", true, false, false]);
    $("cancel").click(); press(cards()[0], "ถูกต้อง ยืนยัน"); await wait();
    assert.match($("message").textContent, /คุณหมอ · บันทึกเฉพาะชื่อ/);
    assert.equal(w.rights.length, 2);
  } finally { dom.window.close(); }
});

const chat = (n, name, fields = {}) => ({ id: "recChat" + String(n).padStart(4, "0"), fields: { Snapshot: "2026-10-25T16:36:00+09:00", "Current LINE Rename": name, ...fields } });
const chatList = async (w, more = {}) => post(w.env, { action: "chats", ...more });
const pickBody = (item, target, change = {}) => ({ action: "confirm_chat", chat_id: item.chat_id, draft_seen: item.draft_seen, kind: target.kind, id: target.id, seen: target.seen, name: item.draft.name, level: item.draft.level, last_day: item.draft.last_day, joined: item.draft.joined, ...change });

test("names from the newest LINE chat list are shown until somebody says who they are", async () => {
  const w = world({ clients: [client(5)], renames: [rename(5, "มีแล้ว 1 มค 69")], chats: [chat(1, "เอ 15 ธค 69 x 2"), chat(2, "บี - VIP -"), chat(3, "คุณหมอ"), chat(6, "ซี 15.12.69"), chat(4, "มีแล้ว 1 มค 69"), chat(5, "เก่า 1 มค 68", { Snapshot: "2026-09-06T05:44:00+09:00" })] });
  const all = await chatList(w);
  assert.deepEqual(all.items.map(i => i.rename), ["เอ 15 ธค 69 x 2", "บี - VIP -", "ซี 15.12.69"]);
  assert.deepEqual([all.items[0].draft.level, all.items[0].draft.last_day, all.items[0].target, all.snapshot], ["premium", "2028-12-15", null, "2026-10-25"]);
  assert.deepEqual((await chatList(w, { only: "vip" })).items.map(i => i.rename), ["บี - VIP -"]);
  assert.equal((await post(w.env, { action: "chats" }, { id: "a", role: "admin" })).error, "owner_required");
  assert.deepEqual(w.log, []);
});

test("a name kept for later gives nobody a right, and survives a new chat list", async () => {
  const w = world({ clients: [client(5)], chats: [chat(1, "เอ 15 ธค 69 x 2")] }), [item] = (await chatList(w)).items;
  const kept = await post(w.env, { action: "keep_chat", chat_id: item.chat_id, draft_seen: item.draft_seen, name: "พี่เอ", level: "vip", last_day: "2028-07-31", joined: "" });
  assert.deepEqual([kept.item.confirmed, kept.item.draft.name, kept.item.draft.level], ["kept", "พี่เอ", "vip"]);
  assert.deepEqual([w.log, w.rights.length, w.members.length, w.clients[0].fields.mmd_client_name], [["history"], 0, 0, undefined]);
  const next = chat(9, "เอ 15 ธค 69 x 2", { Snapshot: "2027-01-02T10:00:00+07:00" });
  const later = world({ clients: [client(5)], chats: [chat(1, "เอ 15 ธค 69 x 2"), next] }); for (const [key, body] of w.files) later.files.set(key, body);
  assert.deepEqual((await chatList(later)).items.map(i => [i.chat_id, i.confirmed, i.draft.name]), [[next.id, "kept", "พี่เอ"]]);
});

test("choosing the customer gives them the confirmed name, level and day, once", async () => {
  const w = world({ clients: [client(5), client(6)], chats: [chat(1, "เอ 15 ธค 69 x 2"), chat(2, "เอก 1 มค 69")] }), [first, second] = (await chatList(w)).items;
  const [five] = await find(w, "lookkaa 5"), [six] = await find(w, "lookkaa 6");
  assert.equal((await post(w.env, pickBody(first, {}))).error, "customer_required");
  assert.equal((await post(w.env, pickBody(first, five, { draft_seen: "old" }))).error, "member_changed_reload");
  assert.equal((await post(w.env, pickBody(first, { ...five, seen: "old" }))).error, "member_changed_reload");
  assert.deepEqual(w.log, []);
  const done = await post(w.env, pickBody(first, five));
  assert.deepEqual([done.item.confirmed, done.item.customer], ["yes", "เอ"]);
  assert.equal(w.clients[0].fields.mmd_client_name, "เอ");
  assert.deepEqual([w.rights[0].fields.capability, w.rights[0].fields.expire_at], ["private_premium", "2028-12-15T16:59:59.999Z"]);
  const [again] = await find(w, "lookkaa 5");
  assert.equal((await post(w.env, pickBody(second, again))).error, "customer_already_confirmed");
  assert.equal((await post(w.env, pickBody(done.item, six))).error, "member_changed_reload");
  assert.equal((await post(w.env, pickBody(second, six, { level: "", last_day: "" }))).item.confirmed, "yes");
  assert.equal(w.rights.length, 1);
  listed(w);
});

test("two chats with one name are kept apart, and a known LINE account is only suggested", async () => {
  const w = world({ clients: [client(5)], chats: [chat(1, "เอ VIP"), chat(2, "เอ VIP"), chat(3, "บี 1 มค 69", { "LINE User ID": line(5) })] });
  let items = (await chatList(w)).items;
  assert.deepEqual(items.map(i => i.draft.flags.includes("same_name")), [true, true, false]);
  assert.equal(items[2].target.id, "recClient5");
  assert.ok(!JSON.stringify(items).includes(line(5)));
  await post(w.env, { action: "keep_chat", chat_id: items[0].chat_id, draft_seen: items[0].draft_seen, name: "เอ", level: "vip", last_day: "" });
  items = (await chatList(w)).items;
  assert.deepEqual(items.map(i => i.confirmed), ["kept", "", ""]);
});

test("a VIP name that sits only in another import is listed once", async () => {
  const other = (id, n, name, extra = {}) => ({ id, fields: { "Import ID": "line_ofc_identity_" + line(n), "LINE User ID": line(n), "Current LINE Rename": name, ...extra } });
  const w = world({ clients: [client(5), client(6)], renames: [rename(5, "โก้ VIP"), other("recOther0005", 5, "โก้ VIP"), other("recOther0006", 6, "โจ SVIP"), other("recOther0007", 6, "โจ SVIP", { "Canonical Client": ["recClient6"] }), other("recOther0008", 7, "คนทั่วไป")] });
  const { items } = await drafts(w, { only: "vip" });
  assert.deepEqual(items.map(i => [i.draft_id, i.problem]), [[w.renames[0].id, ""], ["recOther0007", ""]]);
  assert.deepEqual((await drafts(w)).items.map(i => i.draft_id), items.map(i => i.draft_id));
});

test("the page keeps a name for later, then ties it to the chosen customer", async () => {
  const w = world({ clients: [client(5)], chats: [chat(1, "เอ 15 ธค 69 x 2"), chat(2, "บี - VIP -"), chat(3, "ซี 1 มค 67")] });
  const html = await (await handleMembershipCorrection(new Request(ORIGIN + PATH), w.env, OWNER, NOW)).text();
  const dom = new JSDOM(html, { url: ORIGIN + PATH, runScripts: "dangerously", beforeParse(window) {
    window.Element.prototype.scrollIntoView = () => {};
    window.fetch = (path, init) => handleMembershipCorrection(new Request(ORIGIN + path, { ...init, headers: { ...init.headers, origin: ORIGIN } }), w.env, OWNER, NOW);
  } });
  const $ = id => dom.window.document.getElementById(id), wait = () => new Promise(r => setTimeout(r, 40)), cards = () => [...$("results").children];
  const press = (card, label) => [...card.querySelectorAll("button")].find(b => b.textContent === label).click(), send = form => form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  try {
    $("chatEvery").click(); await wait();
    assert.equal(cards().length, 3);
    assert.match(cards()[2].textContent, /ถึง 1 มกราคม 2568 \(หมดอายุแล้ว\)/);
    press(cards()[1], "เก็บไว้ก่อน"); await wait();
    assert.match($("message").textContent, /เก็บไว้แล้ว: บี ยังไม่ได้ให้สิทธิ์/);
    assert.match(cards()[1].textContent, /เก็บไว้ว่า: บี · VIP/);
    press(cards()[0], "ตรวจและเลือกลูกค้า");
    assert.match($("was").textContent, /ยังไม่ได้เลือกลูกค้า/);
    send($("form")); await wait();
    assert.match($("message").textContent, /เลือกลูกค้าก่อน/);
    $("pickQuery").value = "lookkaa"; send($("pick")); await wait();
    press($("found"), "คนนี้");
    assert.match($("was").textContent, /เลือกแล้ว: Lookkaa 5/);
    assert.match($("confirm").textContent, /Premium ใช้ได้ถึง 15 ธันวาคม 2571/);
    send($("form")); await wait();
    assert.match($("message").textContent, /ยืนยันแล้ว: เอ · Premium ถึง 15 ธันวาคม 2571/);
    assert.deepEqual([cards().length, w.rights.length, w.clients[0].fields.mmd_client_name], [2, 1, "เอ"]);
    $("every").click(); await wait();
    assert.match($("results").textContent, /ไม่มีรายการที่ต้องยืนยัน/);
  } finally { dom.window.close(); }
});
