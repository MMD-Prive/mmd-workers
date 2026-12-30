// Website slip without LINE: admin approval -> payments-worker -> member + entitlement, over one in-memory Airtable.
import assert from "node:assert/strict";
import test from "node:test";
import { handlePaymentReviewRequest } from "../admin-worker/src/payment-review-runtime.js";
import { webMembershipContactFromNote, webMembershipPaidDay } from "../shared/web-membership-order.mjs";
import payments from "./index.review-wrapper.js";
import { webMemberId } from "./web-membership-member.js";

const T = { proofs: "tblfJfM4Sqag9zrLi", members: "tblgWc5VRon5o8Mhk", clients: "tblVv58TCbwh5j1fS", sessions: "tblXjQFwo0A2cHseh",
  ents: "tblNImdF9PKAxhXGi", packages: "tblg2z8dENx75yHka", payments: "tblWGGJJOx5eBvBZJ", log: "AccessLog",
  renames: "tblOs8yyLK09SKrCt", evidence: "tblWoodj1nWEzazCi", contacts: "tbl1u0foFBvgFpT9G" };
const EMAIL = "new@example.com", BILL = "2026-12-30T03:00:00.000Z";

function world({ audience = "signup", pkg = "standard", amount = 1199, slipAt = "2026-12-30T03:05:00.000Z", on = true, members = [], clients = [], renames = [], contacts = [], refuseEnts = false } = {}) {
  const session = `webmem_${audience}_${pkg}_${"a".repeat(24)}`;
  const db = Object.fromEntries(Object.values(T).map(name => [name, []])); db["Payout Evidence"] = []; db.Sessions = []; db.sessions = [];
  db[T.proofs].push({ id: "recProof000000001", createdTime: slipAt, fields: { proof_id: "proof-1", payment_ref: "pay-1", amount_thb: amount, status: "pending",
    channel: "web_pay", created_at: slipAt, payment: ["recPayment0000001"] } });
  db[T.payments].push({ id: "recPayment0000001", fields: { "Payment Reference": "pay-1", payment_ref: "pay-1", session_id: session, Amount: amount,
    payment_stage: "membership", "Package Code": pkg, "Created At": BILL,
    Notes: `source=web_care_back;intent=${audience};requested_stage=membership;official_verify_required=true;membership_status=new;customer_line=New Person;customer_email=${EMAIL};customer_phone=081-234-5678` } });
  db[T.packages].push({ id: "recPackageStd0001", fields: { code: "standard", is_active: true, duration_days: 365, price: 1199, renew_price: 1000 } },
    { id: "recPackagePrm0001", fields: { code: "premium", is_active: true, duration_days: 730, price: 2999, renew_price: 2500 } });
  db[T.members].push(...members); db[T.clients].push(...clients); db[T.renames].push(...renames); db[T.contacts].push(...contacts);
  let n = 0; const state = { refuseEnts };
  const http = { async fetch(request) {
    const url = new URL(request.url), [, , table, id] = url.pathname.split("/").filter(Boolean).map(decodeURIComponent), rows = db[table];
    if (!rows) return Response.json({ error: "unknown_table " + table }, { status: 404 });
    if (request.method === "GET") {
      if (id) { const row = rows.find(r => r.id === id); return row ? Response.json(row) : Response.json({}, { status: 404 }); }
      const formula = url.searchParams.get("filterByFormula") || "";
      const wants = [...formula.matchAll(/\{([^}]+)\}\)?=(['"])(.*?)\2/g)].map(m => [m[1], m[3].toLowerCase()]);
      const hit = r => ([f, v]) => String(r.fields[f] ?? "").toLowerCase() === v;
      return Response.json({ records: !wants.length ? rows : rows.filter(r => formula.startsWith("OR(") ? wants.some(hit(r)) : wants.every(hit(r))) });
    }
    const body = await request.json();
    if (id) { const row = rows.find(r => r.id === id); Object.assign(row.fields, body.fields); return Response.json(row); }
    if (state.refuseEnts && table === T.ents) return Response.json({}, { status: 500 });
    if (!body.records) { const made = { id: `recNew${String(++n).padStart(11, "0")}`, fields: body.fields }; rows.push(made); return Response.json(made); }
    const key = body.performUpsert?.fieldsToMergeOn?.[0];
    return Response.json({ records: body.records.map(record => {
      const row = rows.find(r => record.id ? r.id === record.id : key && r.fields[key] === record.fields[key]);
      if (row) { Object.assign(row.fields, record.fields); return row; }
      const made = { id: `recNew${String(++n).padStart(11, "0")}`, fields: structuredClone(record.fields) }; rows.push(made); return made;
    }) });
  } };
  // The base money writer calls fetch directly; nothing may leave the test.
  globalThis.fetch = (input, init) => { const request = new Request(input, init);
    if (new URL(request.url).hostname !== "api.airtable.com") throw new Error("unexpected network call"); return http.fetch(request); };
  const base = { AIRTABLE_BASE_ID: "app-test", AIRTABLE_TABLE_PAYOUT_EVIDENCE: "Payout Evidence", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP: http, AIRTABLE_TABLE_PAYMENTS: T.payments,
    AUTH_SERVICE_ADMIN_TO_PAYMENTS: "svc", INTERNAL_TOKEN: "internal", ...(on ? { MEMBERSHIP_LINE_BINDING_ENABLED: "true" } : {}) };
  const paymentsEnv = { ...base, POINTS_PHASE1_COORDINATOR: { idFromName: x => x, get: () => ({ fetch: async () => Response.json({ ok: true, awarded: true }) }) } };
  const ctx = { waitUntil(p) { p?.catch?.(() => {}); } };
  const adminEnv = { ...base, AIRTABLE_TABLE_ACCESS_LOG: T.log, PAYMENTS_WORKER: { fetch: r => payments.fetch(r, paymentsEnv, ctx) } };
  const approve = async (extra, key = "approve-key-00000001") => {
    const response = await handlePaymentReviewRequest(new Request("https://mmdbkk.com/v1/admin/payments/review", { method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ decision: "approve", proof_id: "proof-1", admin_reason: "Owner checked the slip and bank", ...extra }) }), adminEnv, { id: "per", role: "owner" });
    return { status: response.status, body: await response.json() };
  };
  const stopped = async (code, extra) => {
    const { status, body } = await approve(extra);
    assert.equal(status, 409, JSON.stringify(body)); assert.equal(body.error, code);
    assert.equal(db[T.payments][0].fields["Payment Status"], undefined, "money must not be recorded");
    assert.equal(db[T.proofs][0].fields.status, "pending");
    assert.equal(db[T.ents].length, 0); assert.equal(db[T.members].length, members.length); assert.equal(db[T.clients].length, clients.length);
  };
  return { db, approve, stopped, state };
}

for (const [pkg, amount] of [["standard", 1199], ["premium", 2999]]) {
  test(`${pkg}: one approval creates client and member, records the money and grants the term`, async () => {
    const w = world({ pkg, amount }), { status, body } = await w.approve();
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.entitlement_materialized, true, JSON.stringify(body));
    assert.equal(w.db[T.proofs][0].fields.paid_at, "2026-12-30");
    const [member] = w.db[T.members], [client] = w.db[T.clients], [ent] = w.db[T.ents];
    assert.deepEqual([w.db[T.members].length, w.db[T.clients].length, w.db[T.ents].length], [1, 1, 1]);
    assert.equal(member.fields.member_id, await webMemberId(EMAIL));
    assert.equal(member.fields["Phone Number"], "0812345678");
    assert.equal(member.fields["Membership Status"], "Active");
    assert.equal(member.fields["Membership Tier"], pkg === "premium" ? "Premium" : "Standard");
    assert.deepEqual(member.fields.Clients, [client.id]);
    assert.deepEqual([ent.fields.member_id, ent.fields.package_code], [member.fields.member_id, pkg]);
    assert.match(ent.fields.expire_at, pkg === "premium" ? /^2029-/ : /^2028-06-27/);
    assert.equal(w.db[T.payments][0].fields["Payment Status"], "Paid");
  });
}

test("an earlier customer is stopped until a person confirms, then the existing client is used", async () => {
  const old = { id: "recClientOld00001", fields: { "Client Name": "Old", "Phone Number": "+66812345678" } };
  const w = world({ clients: [old] });
  await w.stopped("line_binding_known_customer_review_required");
  const { status, body } = await w.approve({ known_customer_checked: true }, "approve-key-00000002");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(w.db[T.clients].length, 1);
  assert.deepEqual(w.db[T.members][0].fields.Clients, [old.id]);
});

test("LINE notes with the same email or phone stop too, and VIP cannot be waved through", async () => {
  await world({ contacts: [{ id: "recNote0000000001", fields: { email_candidate: EMAIL } }] }).stopped("line_binding_known_customer_review_required");
  await world({ renames: [{ id: "recName0000000001", fields: { Phone: "0812345678", "Current LINE Rename": "เอ VIP" } }] })
    .stopped("protected_membership_manual_review_required", { known_customer_checked: true });
});

test("a phone that already belongs to a member, or to a linked client, needs a person", async () => {
  await world({ members: [{ id: "recMember00000001", fields: { member_id: "m1", "Contact Email": "other@example.com", "Phone Number": "0812345678" } }] })
    .stopped("web_signup_member_exists_review_required", { known_customer_checked: true });
  await world({ clients: [{ id: "recClientOld00001", fields: { "Contact Email": EMAIL, "Assigned Member Host": ["recMemberX"] } }] })
    .stopped("web_signup_client_review_required", { known_customer_checked: true });
});

test("a renewal bill never creates a member", () => world({ audience: "renewal", amount: 1000 }).stopped("canonical_member_context_missing"));
test("a slip sent on another day needs its transfer date first", () => world({ slipAt: "2026-12-31T03:00:00.000Z" }).stopped("payment_proof_datetime_missing"));
test("switched off, an unknown customer still stops before the money", () => world({ on: false }).stopped("canonical_member_not_found"));

test("a second approval after a failed grant reuses the same member", async () => {
  const w = world({ refuseEnts: true });
  await w.approve(); w.state.refuseEnts = false;
  await w.approve({}, "approve-key-00000002");
  assert.deepEqual([w.db[T.members].length, w.db[T.clients].length], [1, 1]);
  assert.ok(w.db[T.ents].length <= 1);
});

test("the transfer day is only inferred inside one Bangkok day", () => {
  assert.equal(webMembershipPaidDay("2026-12-29T17:01:00Z", "2026-12-30T16:59:00Z"), "2026-12-30");
  assert.equal(webMembershipPaidDay("2026-12-30T16:59:00Z", "2026-12-30T17:01:00Z"), "");
  assert.equal(webMembershipPaidDay("2026-12-30T05:00:00Z", "2026-12-30T04:00:00Z"), "");
  assert.equal(webMembershipPaidDay("", "2026-12-30T04:00:00Z"), "");
  assert.equal(webMembershipContactFromNote("sess_1", "customer_line=x;customer_email=a@b.co"), null);
});
