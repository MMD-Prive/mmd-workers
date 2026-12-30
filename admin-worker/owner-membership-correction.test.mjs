import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { handleMembershipCorrection, MEMBERSHIP_CORRECTION_PATH as PATH } from "./src/owner-membership-correction.js";
import { resolveMemberEntitlements } from "../auth-worker/src/member-entitlement-resolver.js";
import worker from "./src/admin-login-hero-worker.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const ORIGIN = "https://mmdbkk.com", NOW = Date.parse("2026-12-24T12:00:00+07:00"), OWNER = { id: "per", role: "owner" };
const line = n => "U" + String(n).padStart(32, "0");
const MEMBERS = "tblgWc5VRon5o8Mhk", RIGHTS = "tblNImdF9PKAxhXGi", CLIENTS = "tblVv58TCbwh5j1fS";

function world({ members = [], rights = [], clients = [] } = {}) {
  const rows = { [MEMBERS]: members, [RIGHTS]: rights, [CLIENTS]: clients }, files = new Map(), log = [];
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
  return { env, members, rights, clients, files, log, fail: table => { failOn = table; } };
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
  const [audit] = (await post(w.env, { action: "history", member_id: "m1" })).rows;
  assert.equal(audit.before.ended[0].expire_at, "2028-07-31T16:59:59.999Z");
  assert.equal(audit.confirmed_lower, true);
  assert.equal(audit.done, true);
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

test("an earlier customer named VIP is offered that level", async () => {
  const w = world({ clients: [client(5, { "Client Name": "Lookkaa - SVIP -" })] }), [item] = await find(w, "lookkaa");
  assert.equal(item.named_level, "svip");
  assert.equal((await save(w, item, { level: "svip", joined: "2024-02-01" })).item.right_level, "svip");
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
    assert.equal($("joinedRow").hidden, true);
    const field = $("form").elements;
    field.last_day.value = "2027-12-31"; field.last_day.oninput(); field.reason.value = "ตรวจแล้ว";
    assert.match($("confirm").textContent, /Standard ใช้ได้ถึง 31 ธันวาคม 2570/);
    send($("form")); await wait();
    assert.match($("message").textContent, /กรุณายืนยันระดับและวันหมดอายุ/);
    assert.equal(w.members[0].fields["Membership Expiry"], "2027-01-31");
    field.checked.checked = true; send($("form")); await wait();
    assert.match($("message").textContent, /บันทึกแล้ว/);
    assert.equal(w.members[0].fields["Membership Expiry"], "2027-12-31");
    $("results").querySelector("button").click(); await wait();
    assert.equal($("lower").hidden, true);
    field.level.value = "elite"; field.level.onchange();
    assert.match($("lower").textContent, /สิทธิ์ Standard จะหยุดทันที/);
    field.reason.value = "ลดระดับ"; send($("form")); await wait();
    assert.match($("message").textContent, /กรุณายืนยันระดับและวันหมดอายุ/);
    assert.equal(w.members[0].fields["Membership Tier"], "Standard");
    field.checked.checked = true; send($("form")); await wait();
    assert.match($("message").textContent, /บันทึกแล้ว: Elite/);
  } finally { dom.window.close(); }
});
