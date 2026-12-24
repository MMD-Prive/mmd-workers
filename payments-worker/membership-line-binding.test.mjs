// Admin approval -> payments-worker -> member + entitlement, over one in-memory Airtable.
import assert from "node:assert/strict";
import test from "node:test";
import { handlePaymentReviewRequest } from "../admin-worker/src/payment-review-runtime.js";
import payments from "./index.review-wrapper.js";
import { emptyPromotions, PROMOTIONS_KEY } from "../shared/membership-promotions.mjs";
import { memberIdForLine } from "./membership-line-binding.js";
import { resolveWriteThroughPlan } from "./reviewed-membership-write-through.js";

const LINE = "U" + "a".repeat(32);
const T = { proofs: "tblfJfM4Sqag9zrLi", members: "tblgWc5VRon5o8Mhk", clients: "tblVv58TCbwh5j1fS",
  sessions: "tblXjQFwo0A2cHseh", ents: "tblNImdF9PKAxhXGi", packages: "tblg2z8dENx75yHka", payments: "tblWGGJJOx5eBvBZJ", log: "AccessLog",
  renames: "tblOs8yyLK09SKrCt", evidence: "tblWoodj1nWEzazCi" };
const PAID = "2026-12-22T05:00:00.000Z";

const PUBLIC_SESSION = "publicmem_mmd_member_" + "b".repeat(24);
const mmdMember = (extra = {}) => ({ pkg: "mmd_member", amount: 690, requested: "", paySession: PUBLIC_SESSION, ...extra });

function world({ pkg = "standard", amount = 1199, requested = pkg, paySession = "liff-1", intent = "signup", on = true, prices = null, members = [], clients = [], ents = [], renames = [], evidence = [], refuseMembers = false, terms = false } = {}) {
  const db = Object.fromEntries(Object.values(T).map(name => [name, []]));
  db["Payout Evidence"] = [];
  db[T.proofs].push({ id: "recProof000000001", fields: { proof_id: "proof-1", payment_ref: "pay-1", amount_thb: amount, status: "pending",
    channel: "web_pay", paid_at: PAID, payment: ["recPayment0000001"], "MMD — LIFF Renewal Sessions": ["recSession0000001"] } });
  db[T.payments].push({ id: "recPayment0000001", fields: { "Payment Reference": "pay-1", payment_ref: "pay-1", session_id: paySession, Amount: amount,
    payment_stage: "membership", "Package Code": pkg, Notes: "source=line_liff;intent=" + intent, "Created At": "2026-12-22T00:00:00.000Z" } });
  db[T.sessions].push({ id: "recSession0000001", fields: { renewal_session_id: "liff-1", payment_intent_session_id: paySession, line_user_id: LINE,
    liff_intent: intent, requested_package: requested, renewal_amount_thb: amount, renewal_flow_status: "renewal_pending_payment" } });
  db[T.packages].push({ id: "recPackageStd0001", fields: { code: "standard", is_active: true, duration_days: 365, price: 1199, renew_price: 1000 } },
    { id: "recPackagePrm0001", fields: { code: "premium", is_active: true, duration_days: 730, price: 2999, renew_price: 2500 } });
  db[T.members].push(...members); db[T.clients].push(...clients); db[T.ents].push(...ents);
  db[T.renames].push(...renames); db[T.evidence].push(...evidence);
  let n = 0;
  const http = { async fetch(request) {
    const url = new URL(request.url);
    const [, , table, id] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const rows = db[table];
    if (!rows) return Response.json({ error: "unknown_table " + table }, { status: 404 });
    if (request.method === "GET") {
      if (id) { const row = rows.find(r => r.id === id); return row ? Response.json(row) : Response.json({}, { status: 404 }); }
      const formula = url.searchParams.get("filterByFormula") || "";
      const wants = [...formula.matchAll(/\{([^}]+)\}\)?=(['"])(.*?)\2/g)].map(m => [m[1], m[3].toLowerCase()]);
      const hit = r => ([f, v]) => String(r.fields[f] ?? "").toLowerCase() === v;
      return Response.json({ records: !wants.length ? rows : rows.filter(r => formula.startsWith("OR(") ? wants.some(hit(r)) : wants.every(hit(r))) });
    }
    if (refuseMembers && table === T.members) return Response.json({ error: { type: "RECORD_LIMIT" } }, { status: 422 });
    const body = await request.json();
    // The live single select refuses a level it does not list.
    const tiers = [body.fields, ...(body.records || []).map(row => row.fields)].map(fields => fields?.["Membership Tier"]).filter(Boolean);
    if (table === T.members && tiers.some(tier => !["Standard", "Premium", "Black Card", "VIP", "SVIP"].includes(tier))) return Response.json({ error: { type: "INVALID_MULTIPLE_CHOICE_OPTIONS" } }, { status: 422 });
    if (id) { const row = rows.find(r => r.id === id); Object.assign(row.fields, body.fields); return Response.json(row); }
    const levels = [body.fields, ...(body.records || []).map(row => row.fields)].filter(Boolean);
    if (table === T.ents && levels.some(f => (f.entitlement_level && !["public", "standard_basic", "guest_limited", "premium", "vip", "black_card", "red_card"].includes(f.entitlement_level))
      || (f.package_code !== undefined && !["standard", "premium", "vip", "black_card", "guest_pass", "red_card"].includes(f.package_code)))) return Response.json({ error: { type: "INVALID_MULTIPLE_CHOICE_OPTIONS" } }, { status: 422 });
    const key = body.performUpsert?.fieldsToMergeOn?.[0];
    return Response.json({ records: body.records.map(record => {
      const row = rows.find(r => record.id ? r.id === record.id : key && r.fields[key] === record.fields[key]);
      if (row) { Object.assign(row.fields, record.fields); return row; }
      const made = { id: `recNew${String(++n).padStart(11, "0")}`, fields: structuredClone(record.fields) };
      rows.push(made); return made;
    }) });
  } };
  const flags = { ...(on ? { MEMBERSHIP_LINE_BINDING_ENABLED: "true" } : {}), ...(terms ? { RENEWAL_SIGNUP_TERMS_ENABLED: "true" } : {}) };
  const base = { AIRTABLE_BASE_ID: "app-test", AIRTABLE_TABLE_PAYOUT_EVIDENCE: "Payout Evidence", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP: http, AIRTABLE_TABLE_PAYMENTS: T.payments,
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: "svc", INTERNAL_TOKEN: "internal", ...flags,
    ...(prices ? { PAYMENT_SLIP_EVIDENCE: { async get(key) { return key === PROMOTIONS_KEY ? { etag: "1", text: async () => JSON.stringify({ ...emptyPromotions(), prices }) } : null; } } } : {}) };
  const awarded = [];
  const paymentsEnv = { ...base, POINTS_PHASE1_COORDINATOR: { idFromName: x => x, get: () => ({ async fetch(_, init) {
    awarded.push(JSON.parse(init.body)); return Response.json({ ok: true, awarded: true });
  } }) } };
  const ctx = { waitUntil(p) { p?.catch?.(() => {}); } };
  const adminEnv = { ...base, AIRTABLE_TABLE_ACCESS_LOG: T.log, PAYMENTS_WORKER: { fetch: r => payments.fetch(r, paymentsEnv, ctx) } };
  const post = async (key, body) => {
    const response = await handlePaymentReviewRequest(new Request("https://mmdbkk.com/v1/admin/payments/review", {
      method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": key || "approve-key-00000001" },
      body: JSON.stringify({ proof_id: "proof-1", ...body }),
    }), adminEnv, { id: "per", role: "owner" });
    return { status: response.status, body: await response.json() };
  };
  const preview = () => post(null, { action: "membership_preview" });
  // As the page does it: look at the term first, then approve with the day it shows.
  const approve = async (key, extra) => {
    const term = (await preview()).body.membership;
    return post(key, { decision: "approve", admin_reason: "Owner checked the slip and bank", ...(term && !term.ready && !term.stops
      ? { membership_no_rights_checked: true } : { membership_last_day: term?.last_day || "2028-01-01" }), ...extra });
  };
  const direct = body => payments.fetch(new Request("https://p.test/v1/internal/payments/reviewed-proof", { method: "POST",
    headers: { authorization: "Bearer svc", "content-type": "application/json" }, body: JSON.stringify({ source: "payment_review_console", decision: "approved",
      proof_id: "proof-1", payment_ref: "pay-1", amount_thb: amount, payment_stage: "membership", package_code: pkg, review_reason: "Owner checked",
      context_source: "liff_line_member_binding", renewal_record_id: "recSession0000001", ...body }) }), paymentsEnv, ctx);
  const untouched = () => {
    assert.equal(db[T.payments][0].fields["Payment Status"], undefined, "money must not be recorded");
    assert.equal(db[T.proofs][0].fields.status, "pending", "slip must stay in the queue");
    assert.equal(db[T.ents].length, ents.length, "no rights granted");
    assert.equal(db[T.members].length, members.length, "no member created");
  };
  return { db, http, approve, preview, post, direct, awarded, untouched };
}
const member = (fields = {}) => ({ id: "recMember00000001", fields: { member_id: "mem-1", line_id: LINE, "Membership Tier": "Standard", ...fields } });
const ent = (fields = {}) => ({ id: "recEnt0000000001", fields: { entitlement_id: "ent-1", member_id: "mem-1", line_user_id: LINE, package_code: "standard",
  capability: "private_standard", entitlement_level: "standard_basic", member_status: "active", member_lifecycle_status: "active", access_status: "active",
  start_at: "2026-01-10T00:00:00.000Z", expire_at: "2027-01-10T00:00:00.000Z", payment_ref: "old", ...fields } });

// Paid 22 December: Standard has its 180 days and Premium its 90 days.
for (const [pkg, amount, expiry] of [["standard", 1199, "2028-06-19"], ["premium", 2999, "2029-03-22"]]) {
  test(`${pkg} signup: one approval creates the member, records the money and grants the term`, async () => {
    const w = world({ pkg, amount });
    const { status, body } = await w.approve();
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
    const [row] = w.db[T.members];
    assert.equal(w.db[T.members].length, 1);
    assert.equal(row.fields.line_id, LINE);
    assert.equal(row.fields.member_id, await memberIdForLine(LINE));
    assert.equal(row.fields["Membership Status"], "Active");
    const [grant] = w.db[T.ents];
    assert.equal(w.db[T.ents].length, 1);
    assert.deepEqual([grant.fields.member_id, grant.fields.line_user_id, grant.fields.package_code], [row.fields.member_id, LINE, pkg]);
    assert.equal(grant.fields.expire_at.slice(0, 10), expiry);
    const pay = w.db[T.payments][0].fields;
    assert.equal(pay["Payment Status"], "Paid");
    assert.match(pay.Notes, /^source=line_liff;intent=signup;/, "original order notes are kept");
    assert.equal(pay["Created At"], "2026-12-22T00:00:00.000Z");
    assert.deepEqual(w.awarded.map(a => [a.member_id, a.amount_thb]), [[row.fields.member_id, amount]]);
  });
}

for (const requested of ["", "standard"]) {
  test(`MMD Member signup is approved when the page last held "${requested}"`, async () => {
    const w = world(mmdMember({ requested }));
    const { status, body } = await w.approve();
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
    assert.deepEqual([w.db[T.members].length, w.db[T.ents].length, w.db[T.payments].length], [1, 1, 1]);
    const [row] = w.db[T.members], [grant] = w.db[T.ents];
    assert.deepEqual([row.fields.line_id, row.fields["Membership Tier"], row.fields["Membership Status"]], [LINE, undefined, "Active"]);
    assert.deepEqual([grant.fields.package_code, grant.fields.capability, grant.fields.entitlement_level, grant.fields.target_package_label, grant.fields.line_user_id], [undefined, "public_member", "public", "MMD Member", LINE]);
    assert.equal(grant.fields.expire_at.slice(0, 10), "2027-12-22", "one year, no promotion");
    assert.equal(w.db[T.payments][0].fields["Payment Status"], "Paid");
    assert.equal(w.db[T.payments][0].fields["Package Code"], "mmd_member");
    assert.equal(w.db[T.proofs][0].fields.status, "verified");
    await w.approve("approve-key-00000002"); await w.direct();
    assert.deepEqual([w.db[T.members].length, w.db[T.ents].length, w.db[T.payments].length], [1, 1, 1]);
    assert.equal(w.db[T.ents][0].fields.expire_at.slice(0, 10), "2027-12-22");
  });
}

test("MMD Member: the next year is added to the one already paid", async () => {
  const w = world(mmdMember());
  await w.approve();
  const plan = await resolveWriteThroughPlan({ AIRTABLE_BASE_ID: "app-test", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP: w.http },
    { payment_ref: "pay-2", amount_thb: 690, package_code: "mmd_member", payment_stage: "membership" },
    { paid_at: "2027-12-01T05:00:00.000Z", line_member: { member_record_id: w.db[T.members][0].id, member_id: w.db[T.members][0].fields.member_id, line_user_id: LINE } });
  assert.deepEqual([plan.status, plan.action, plan.proposed_expire_at?.slice(0, 10)], ["ready", "renewal", "2028-12-22"], JSON.stringify(plan));
});

test("MMD Member approval links the slip to its LIFF signup record", async () => {
  const w = world(mmdMember());
  const response = await w.direct();
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.proof_reconciled, true);
  assert.deepEqual([body.liff_proof_sync.status, body.liff_proof_sync.verified], ["linked", true]);
});

for (const [name, setup] of [
  ["the flag is off", { on: false }],
  ["the member already has another level", { members: [member({ "Membership Tier": "Premium" })] }],
  ["the member was not made by this path", { members: [member({ "Membership Tier": "" })] }],
  ["rights already exist for this LINE account", { ents: [ent()] }],
  ["it is not a signup", { intent: "renew" }],
  ["the amount is not 690", { amount: 1199 }],
  ["the payment session is not an MMD Member one", { paySession: "liff-1" }],
  ["a Standard slip carries an MMD Member session", { pkg: "standard", amount: 1199, requested: "standard" }],
]) test(`MMD Member: refuses and changes nothing when ${name}`, async () => {
  const w = world(mmdMember(setup));
  assert.equal((await w.approve()).status, 409); w.untouched();
});

const elite = (extra = {}) => ({ pkg: "elite", amount: 4990, requested: "", paySession: "publicmem_elite_" + "c".repeat(24), ...extra });

test("Elite signup is approved for two years, once", async () => {
  const w = world(elite());
  const { status, body } = await w.approve();
  assert.equal(status, 200, JSON.stringify(body));
  await w.approve("approve-key-00000002"); await w.direct();
  assert.deepEqual([w.db[T.members].length, w.db[T.ents].length, w.db[T.payments].length], [1, 1, 1]);
  const [grant] = w.db[T.ents];
  assert.deepEqual([grant.fields.package_code, grant.fields.capability, grant.fields.entitlement_level, grant.fields.target_package_label, grant.fields.line_user_id], [undefined, "public_member", "public", "Elite Membership", LINE]);
  assert.equal(grant.fields.expire_at.slice(0, 10), "2028-12-22");
  assert.equal(w.db[T.payments][0].fields["Payment Status"], "Paid");
});

for (const [name, setup] of [
  ["the flag is off", { on: false }],
  ["the amount is not 4,990", { amount: 690 }],
  ["the payment session is an MMD Member one", { paySession: PUBLIC_SESSION }],
  ["the member already has another level", { members: [member({ "Membership Tier": "Premium" })] }],
]) test(`Elite: refuses and changes nothing when ${name}`, async () => {
  const w = world(elite(setup));
  assert.equal((await w.approve()).status, 409); w.untouched();
});

test("approving the same slip again adds no second member, payment or entitlement", async () => {
  const w = world();
  await w.approve();
  const expiry = w.db[T.ents][0].fields.expire_at;
  await w.approve("approve-key-00000002");
  const again = await w.direct();
  assert.equal(again.status, 200);
  assert.deepEqual([w.db[T.members].length, w.db[T.payments].length, w.db[T.ents].length], [1, 1, 1]);
  assert.equal(w.db[T.ents][0].fields.expire_at, expiry);
});

test("flag off: signup is refused exactly as before", async () => {
  const w = world({ on: false });
  const { status, body } = await w.approve();
  assert.equal(status, 409); assert.equal(body.error, "canonical_member_context_missing"); w.untouched();
  const response = await w.direct();
  assert.equal(response.status, 400); assert.equal((await response.json()).error, "member_email_required_for_membership_payment"); w.untouched();
});

test("Airtable refuses new rows: nothing is recorded and the approval can be retried", async () => {
  const w = world({ refuseMembers: true });
  const { status } = await w.approve();
  assert.ok(status >= 400); w.untouched();
});

test("client row is linked and its unused email is copied", async () => {
  const w = world({ clients: [{ id: "recClient00000001", fields: { line_user_id: LINE, "Contact Email": "New@Example.test" } }] });
  assert.equal((await w.approve()).body.entitlement_materialized, true);
  assert.deepEqual(w.db[T.members][0].fields.Clients, ["recClient00000001"]);
  assert.equal(w.db[T.members][0].fields["Contact Email"], "new@example.test");
});

for (const [name, setup] of [
  ["rights already exist for this LINE account", { ents: [ent()] }],
  ["the client email belongs to another member", { clients: [{ id: "recClient00000001", fields: { line_user_id: LINE, "Contact Email": "old@example.test" } }],
    members: [member({ line_id: "", "Contact Email": "old@example.test" })] }],
  ["two client rows share the LINE account", { clients: [1, 2].map(i => ({ id: "recClient0000000" + i, fields: { line_user_id: LINE } })) }],
  ["the client is already linked to a member", { clients: [{ id: "recClient00000001", fields: { line_user_id: LINE, Members: ["recOther000000001"] } }] }],
  ["a renewal has no member row", { intent: "renew", amount: 1000 }],
  ["the member is VIP", { members: [member({ "Membership Tier": "VIP" })] }],
  ["the member is suspended", { members: [member({ "Membership Status": "Suspended" })] }],
]) test(`refuses and changes nothing when ${name}`, async () => {
  const w = world(setup);
  assert.equal((await w.approve()).status, 409); w.untouched();
});

for (const [name, change, body] of [
  ["session amount differs", w => { w.db[T.sessions][0].fields.renewal_amount_thb = 1000; }],
  ["session package differs", w => { w.db[T.sessions][0].fields.requested_package = "premium"; }],
  ["session is held for manual review", w => { w.db[T.sessions][0].fields.hype_decision_status = "manual_review"; }],
  ["payment amount differs", w => { w.db[T.payments][0].fields.Amount = 1; }],
  ["payment belongs to another session", w => { w.db[T.payments][0].fields.session_id = "other"; }],
  ["the slip has no transfer date yet", w => { delete w.db[T.proofs][0].fields.paid_at; }],
  ["proof is not linked to the session", w => { w.db[T.proofs][0].fields["MMD — LIFF Renewal Sessions"] = []; }],
  ["caller names another session", () => {}, { renewal_record_id: "recSomeoneElse001" }],
]) test(`payments-worker re-checks the evidence itself: ${name}`, async () => {
  const w = world(); change(w);
  assert.equal((await w.direct(body)).status, 409); w.untouched();
});

test("existing member without email can renew by LINE and extends from the current expiry", async () => {
  const w = world({ intent: "renew", amount: 1000, members: [member()], ents: [ent()] });
  const { body } = await w.approve();
  assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
  assert.equal(w.db[T.members].length, 1);
  assert.equal(w.db[T.ents].at(-1).fields.start_at, "2027-01-10T00:00:00.000Z");
});

for (const terms of [true, false]) test(`renewal paid at the signup price, flag ${terms ? "on" : "off"}`, async () => {
  const w = world({ intent: "renew", amount: 1199, members: [member()], ents: [ent()], terms });
  const { body } = await w.approve();
  assert.equal(body.entitlement_materialized, terms);
  if (terms) assert.equal(w.db[T.ents].at(-1).fields.start_at, "2027-01-10T00:00:00.000Z");
  else assert.equal(body.membership_write_through.reason, "renewal_price_policy_review_required");
});

const CLIENT = { id: "recClient00000001", fields: { line_user_id: LINE } };
const rename = name => ({ id: "recRename00000001", fields: { "LINE User ID": LINE, "Import ID": "line_ofc_per_rename_v1_" + LINE.toLowerCase(), "Current LINE Rename": name } });
const evidence = (fields = {}) => ({ id: "recEvidence000001", fields: { key: "memstart:" + CLIENT.id, client: [CLIENT.id], review_decision: "pending", ...fields } });

for (const [name, setup] of [
  ["the owner named them in LINE", { renames: [rename("Test 1 มค 68")] }],
  ["the membership evidence table lists them", { clients: [CLIENT], evidence: [evidence()] }],
]) test(`signup by a possible earlier member stops until a reviewer has looked: ${name}`, async () => {
  const w = world(setup);
  const first = await w.approve();
  assert.deepEqual([first.status, first.body.error], [409, "line_binding_known_customer_review_required"]); w.untouched();
  assert.equal((await w.approve("approve-key-00000002", { known_customer_checked: "true" })).status, 409); w.untouched();
  const checked = await w.approve("approve-key-00000001", { known_customer_checked: true });
  assert.equal(checked.body.entitlement_materialized, true, JSON.stringify(checked.body));
  assert.deepEqual([w.db[T.members].length, w.db[T.ents].length], [1, 1]);
  assert.match(JSON.stringify(w.db[T.log]), /known_customer_checked/, "the choice is in the audit log");
});

for (const [name, setup] of [
  ["the owner marked them VIP", { renames: [rename("Test VIP 1 มค 68")] }],
  ["the owner marked them SVIP", { renames: [rename("SVIP Test")] }],
  ["the client carries a member id", { clients: [{ ...CLIENT, fields: { ...CLIENT.fields, "MMD Member ID": "mem-9" } }] }],
  ["the client is linked through MMD Members", { clients: [{ ...CLIENT, fields: { ...CLIENT.fields, "MMD Members": ["recOther000000001"] } }] }],
  ["rights already exist", { ents: [ent()] }],
]) test(`the reviewer's confirmation cannot override: ${name}`, async () => {
  const w = world(setup);
  assert.equal((await w.approve("approve-key-00000001", { known_customer_checked: true })).status, 409); w.untouched();
});

test("a plain client, rejected evidence and other people's records do not stop a real signup", async () => {
  const other = rename("Other 1 มค 68"); other.fields["LINE User ID"] = "U" + "b".repeat(32);
  const w = world({ clients: [CLIENT], renames: [other], evidence: [evidence({ review_decision: "rejected" }), evidence({ key: "memstart:recSomeoneElse001" })] });
  assert.equal((await w.approve()).body.entitlement_materialized, true);
});

test("evidence that cannot be read stops the signup instead of passing it", async () => {
  const w = world(); delete w.db[T.renames];
  assert.ok((await w.approve()).status >= 400); w.untouched();
});

test("Premium at signup terms gets the two-year signup term, at the renewal price one year", async () => {
  const w = world({ members: [member({ "Membership Tier": "Premium" })], ents: [ent({ package_code: "premium", capability: "private_premium", entitlement_level: "premium" })] });
  const env = { AIRTABLE_BASE_ID: "b", AIRTABLE_API_KEY: "k", RENEWAL_SIGNUP_TERMS_ENABLED: "true", AIRTABLE_HTTP: { fetch: r => {
    const table = decodeURIComponent(new URL(r.url).pathname.split("/")[3]); return Response.json({ records: w.db[table].filter(x => table !== T.packages || x.fields.code === "premium") }); } } };
  const plan = amount => resolveWriteThroughPlan(env, { payment_ref: "p", amount_thb: amount, package_code: "premium", payment_stage: "membership" },
    { paid_at: "2027-01-02T00:00:00Z", line_member: { member_record_id: "recMember00000001", member_id: "mem-1", line_user_id: LINE } });
  assert.deepEqual([(await plan(2999)).proposed_expire_at, (await plan(2500)).proposed_expire_at], ["2029-01-10T00:00:00.000Z", "2028-01-10T00:00:00.000Z"]);
});

// Owner, 2026-12-23: the December bonus on 1,199 / 2,999 is "for new signups".
for (const [state, prior, start] of [["active", "2027-01-10T00:00:00.000Z", "2027-01-10"], ["expired", "2026-11-22T05:00:00.000Z", "2026-12-22"]])
  for (const [pkg, amount, years] of [["standard", 1199, 1], ["premium", 2999, 2]])
    test(`${state} ${pkg} member paying the signup price gets the plain term, no bonus`, async () => {
      const held = pkg === "premium" ? { package_code: "premium", capability: "private_premium", entitlement_level: "premium" } : {};
      const w = world({ intent: "renew", pkg, amount, terms: true, members: [member({ "Membership Tier": pkg === "premium" ? "Premium" : "Standard" })],
        ents: [ent({ ...held, expire_at: prior })] });
      const { body } = await w.approve();
      assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
      const grant = w.db[T.ents].at(-1).fields;
      assert.equal(grant.start_at.slice(0, 10), start);
      assert.equal(grant.expire_at.slice(0, 10), String(Number(start.slice(0, 4)) + years) + start.slice(4));
    });

test("a slip transferred after its price ended waits for the reviewer's decision", async () => {
  const price = (amount_thb, set_at) => ({ audience: "signup", package_code: "standard", amount_thb, set_at });
  const back = at => [price(899, "2026-12-15T00:00:00.000Z"), price(1199, at)];
  const late = world({ amount: 899, prices: back("2026-12-21T05:00:00.000Z") }), stopped = await late.approve();
  assert.deepEqual([stopped.status, stopped.body.error], [409, "membership_price_ended_review_required"]); late.untouched();
  assert.equal((await late.approve("approve-key-00000002", { ended_price_checked: "true" })).status, 409); late.untouched();
  const accepted = await late.approve("approve-key-00000001", { ended_price_checked: true });
  assert.equal(accepted.body.entitlement_materialized, true, JSON.stringify(accepted.body));
  assert.match(JSON.stringify(late.db[T.log]), /ended_price_checked/, "the choice is in the audit log");
  const inTime = world({ amount: 899, prices: back("2026-12-23T05:00:00.000Z") });
  assert.equal((await inTime.approve()).body.entitlement_materialized, true, "paid during the promo, approved after it");
});

test("looking at the term writes nothing; the corrected day is what the member gets", async () => {
  const w = world({ pkg: "standard", amount: 1199 }), before = JSON.stringify(w.db);
  const { status, body } = await w.preview();
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([body.membership.ready, body.membership.package_code, body.membership.last_day], [true, "standard", "2028-06-19"]);
  assert.equal(JSON.stringify(w.db), before, "a look writes nothing");
  assert.deepEqual(w.awarded, []);
  const done = await w.approve(null, { membership_last_day: "2028-12-31" });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const [grant] = w.db[T.ents];
  assert.equal(grant.fields.expire_at, "2028-12-31T16:59:59.999Z");
  assert.match(grant.fields.notes, /last_day_set_by_reviewer; calculated=2028-06-19/);
  const again = await w.approve("approve-key-00000002", { membership_last_day: "2028-12-31" });
  assert.equal(w.db[T.ents].length, 1, JSON.stringify(again.body));
  assert.equal(grant.fields.expire_at, "2028-12-31T16:59:59.999Z", "approving again keeps the day");
});

test("a kept day is stored exactly as calculated", async () => {
  const w = world({ pkg: "premium", amount: 2999 });
  await w.approve();
  assert.doesNotMatch(w.db[T.ents][0].fields.notes, /last_day_set_by_reviewer/);
});

for (const [name, extra, error] of [
  ["no day", { membership_last_day: undefined }, "membership_last_day_confirmation_required"],
  ["a day that does not exist", { membership_last_day: "2028-02-31" }, "membership_last_day_invalid"],
  ["a day already over", { membership_last_day: "2020-01-01" }, "membership_last_day_before_start"],
  ["a day far too late", { membership_last_day: "2082-06-19" }, "membership_last_day_out_of_range"],
  ["\"no rights\" when rights are ready", { membership_last_day: undefined, membership_no_rights_checked: true }, "membership_last_day_confirmation_required"],
  ["another package than the one shown", { membership_package_code: "premium" }, "membership_term_changed"],
]) test(`approval with ${name} is refused before the money is recorded`, async () => {
  const w = world({ pkg: "standard", amount: 1199 });
  const { status, body } = await w.approve(null, extra);
  assert.deepEqual([status >= 400 && status < 500, body.error], [true, error]);
  w.untouched();
});

test("a preview request can never record money", async () => {
  const w = world({ pkg: "standard", amount: 1199 });
  assert.equal((await w.direct({ membership_preview: true, decision: "preview" })).status, 200);
  assert.equal((await w.direct({ membership_preview: true })).status, 400, "a look never says approved");
  assert.equal((await w.direct({ decision: "preview" })).status, 400, "a worker without previews refuses it");
  assert.equal((await w.direct({ membership_preview: true, decision: "preview", payment_stage: "full", session_id: "sess-1" })).status, 400);
  w.untouched();
});
