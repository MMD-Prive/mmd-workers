import assert from "node:assert/strict";
import test from "node:test";
import { handleMembershipPromotionsAdmin, PROMOTIONS_PATH } from "./src/membership-promotions-admin.js";

const ORIGIN = "https://mmdbkk.com", OWNER = { id: "per", role: "owner" }, NOW = Date.parse("2026-12-24T12:00:00+07:00");
const LINE = "U" + "a".repeat(32);
const MEMBERS = "tblgWc5VRon5o8Mhk", ENTITLEMENTS = "tblNImdF9PKAxhXGi", RENEWALS = "tblXjQFwo0A2cHseh", PACKAGES = "tblg2z8dENx75yHka";

function bucket() {
  let object = null, version = 0;
  return { get: async () => object && { etag: object.etag, text: async () => object.text },
    put: async (_key, text, { onlyIf }) => (onlyIf.etagMatches ? object?.etag === onlyIf.etagMatches : !object) ? (object = { text, etag: "e" + (++version) }) : null };
}
function airtable({ member = { member_id: "mem_1", line_id: LINE, "Membership Tier": "Standard", "Membership Status": "Active" },
  expiry = "2026-08-01T00:00:00.000Z", packageCode = "standard", rights = {}, more = [], proofs = [], twins = false } = {}) {
  const sessions = [];
  const table = { sessions, async fetch(request) {
    const url = new URL(request.url), paths = url.pathname.split("/").filter(Boolean), recordId = paths[3];
    const tableId = paths[2], method = request.method;
    if (method === "POST" || method === "PATCH") {
      const body = await request.json();
      if (tableId === RENEWALS) {
        if (method === "POST") { const fields = body.records[0].fields, id = "recSession" + sessions.length; sessions.push({ id, fields }); return Response.json({ records: [{ id, fields }] }); }
        const row = sessions.find(item => item.id === recordId); if (!row) return new Response("", { status: 404 });
        Object.assign(row.fields, body.fields); return Response.json({ id: recordId, fields: row.fields });
      }
      return new Response("", { status: 404 });
    }
    if (tableId === PACKAGES) {
      const code = /"(\w+)"/.exec(url.searchParams.get("filterByFormula"))[1];
      return Response.json({ records: [{ id: code, fields: { code, price: code === "premium" ? 2999 : 1199, renew_price: code === "premium" ? 2500 : 1000 } }] });
    }
    if (tableId === MEMBERS) return Response.json({ records: member ? [{ id: "recMember", fields: member }, ...(twins && (url.searchParams.get("filterByFormula") || "").includes("line_id") ? [{ id: "recTwin", fields: member }] : [])] : [] });
    if (tableId === ENTITLEMENTS) return Response.json({ records: expiry ? [{ id: "recEnt", fields: { member_id: "mem_1", line_user_id: LINE, package_code: packageCode, expire_at: expiry, ...rights } }, ...more.map((fields, i) => ({ id: "recMore" + i, fields }))] : [] });
    if (tableId === "tblfJfM4Sqag9zrLi") return Response.json({ records: proofs.filter(row => (url.searchParams.get("filterByFormula") || "").includes(row.payment_ref)).map(fields => ({ id: "recProof", fields })) });
    return Response.json({ records: [] });
  } };
  return table;
}
function payments(calls = []) {
  return { async fetch(request) {
    const body = await request.json(); calls.push(body);
    return Response.json({ ok: true, payment_ref: "pay_" + String(calls.length).padStart(4, "0"), session_id: body.session_id,
      customer_payment_url: `https://mmdbkk.com/sigil/pay?t=${encodeURIComponent(body.session_id)}`, unified_payment_flow: "v1" });
  } };
}
function store(options = {}) {
  const calls = [], env = { LINE_SLIP_EVIDENCE: bucket(), AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "app",
    AIRTABLE_HTTP: airtable(options), PAYMENTS_WORKER: payments(calls), calls };
  return env;
}
const read = (env, actor = OWNER) => handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH + "?data=1"), env, actor, NOW);
const post = (env, body, actor = OWNER) => handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH, { method: "POST",
  headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) }), env, actor, NOW);
const issue = (env, revision, extra = {}, actor = OWNER) => post(env, { action: "issue_renewal", revision, member: "mem_1", package_code: "standard", amount_thb: 1199, ...extra }, actor);

test("owner issues one payment link for a member expired more than 90 days", async () => {
  const env = store();
  const before = await (await read(env)).json();
  assert.equal(before.renewal_approvals.length, 0);
  const response = await issue(env, before.revision);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.renewal_approvals.length, 1);
  const [row] = body.renewal_approvals;
  assert.deepEqual([row.package_code, row.amount_thb, row.member_id, row.active], ["standard", 1199, "mem_1", true]);
  assert.match(row.link, /^https:\/\/mmdbkk\.com\/sigil\/pay\?t=/);
  assert.equal(env.calls.length, 1);
  assert.deepEqual([env.calls[0].payment_stage, env.calls[0].amount, env.calls[0].package_code], ["membership", 1199, "standard"]);
  assert.match(env.calls[0].notes, /source=owner_renewal_link;approval=ra_[a-f0-9]{12}/);
  assert.equal(env.AIRTABLE_HTTP.sessions.length, 1);
  const saved = env.AIRTABLE_HTTP.sessions[0].fields;
  assert.deepEqual([saved.line_user_id, saved.liff_intent, saved.requested_package, saved.renewal_amount_thb], [LINE, "renew", "standard", 1199]);
  assert.equal(body.log[0].action, "issue_renewal");
});

test("the same member, package and price returns the same link; a new price supersedes the old one", async () => {
  const env = store();
  const first = await (await issue(env, 0)).json(), link = first.renewal_approvals[0].link;
  const again = await (await issue(env, first.revision)).json();
  assert.equal(again.revision, first.revision);
  assert.equal(again.renewal_approvals.length, 1);
  assert.equal(again.renewal_approvals[0].link, link);
  assert.equal(env.calls.length, 1);
  const changed = await (await issue(env, again.revision, { amount_thb: 1000 })).json();
  assert.equal(changed.revision, first.revision + 1);
  assert.deepEqual(changed.renewal_approvals.map(row => [row.amount_thb, row.active]), [[1000, true], [1199, false]]);
  assert.equal(env.calls.length, 2);
  assert.equal(env.AIRTABLE_HTTP.sessions[0].fields.renewal_flow_status, "cancelled", "the earlier link's session is closed");
  assert.equal(env.AIRTABLE_HTTP.sessions[1].fields.renewal_flow_status, undefined);
});

test("a link near its 30-day expiry is reissued instead of handed out again", async () => {
  const env = store();
  const first = await (await issue(env, 0)).json();
  assert.equal(first.renewal_approvals.length, 1);
  const later = await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH, { method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ action: "issue_renewal", revision: first.revision, member: "mem_1", package_code: "standard", amount_thb: 1199 }) }),
    env, OWNER, NOW + 26 * 86400000);
  const body = await later.json();
  assert.equal(later.status, 200);
  assert.equal(body.renewal_approvals.length, 2);
  assert.deepEqual(body.renewal_approvals.map(row => row.active), [true, false]);
  assert.notEqual(body.renewal_approvals[0].link, first.renewal_approvals[0].link);
  assert.equal(env.calls.length, 2);
  assert.equal(env.AIRTABLE_HTTP.sessions[0].fields.renewal_flow_status, "cancelled");
});

test("only the owner, and only for an expired member on their own package", async () => {
  const cases = [
    [store({ expiry: "2026-10-01T00:00:00.000Z" }), {}, OWNER, 409, "membership_not_expired_over_90_days"],
    [store({ member: null }), {}, OWNER, 404, "member_not_found"],
    [store(), { package_code: "premium" }, OWNER, 409, "member_package_mismatch"],
    [store(), { member: "bad id" }, OWNER, 400, "member_lookup_invalid"],
    [store(), { amount_thb: 99 }, OWNER, 400, "price_invalid"],
    [store({ member: { member_id: "mem_1", line_id: LINE, "Membership Tier": "VIP", "Membership Status": "Active" } }), {}, OWNER, 409, "protected_member_review_only"],
    [store({ member: { member_id: "mem_1", line_id: LINE, "Membership Tier": "Standard", "Membership Status": "Blocked" } }), {}, OWNER, 409, "member_blocked"],
  ];
  for (const [env, extra, actor, status, error] of cases) {
    const response = await issue(env, 0, extra), body = await response.json();
    assert.deepEqual([response.status, body.error], [status, error], JSON.stringify(extra));
  }
  const env = store();
  assert.equal((await issue(env, 0, {}, { id: "a", role: "admin" })).status, 403);
  assert.equal(env.calls.length, 0);
  assert.equal(env.AIRTABLE_HTTP.sessions.length, 0);
});

test("no link for rights that approval would refuse after taking the money", async () => {
  for (const [options, error] of [[{ rights: { access_status: "revoked" } }, "member_blocked"], [{ rights: { member_lifecycle_status: "Suspended" } }, "member_blocked"],
    [{ more: [{ member_id: "mem_1", access_status: "blocked" }] }, "member_blocked"], [{ more: [{ member_id: "mem_1", package_code: "svip" }] }, "protected_member_review_only"]]) {
    const env = store(options), response = await issue(env, 0);
    assert.deepEqual([response.status, (await response.json()).error], [409, error], JSON.stringify(options));
    assert.equal(env.calls.length + env.AIRTABLE_HTTP.sessions.length, 0);
  }
});

test("no link when the LINE account has two member rows", async () => {
  const env = store({ twins: true }), response = await issue(env, 0);
  assert.deepEqual([response.status, (await response.json()).error], [409, "member_lookup_ambiguous"]);
  assert.equal(env.calls.length, 0);
});

test("a link with a slip waiting is not replaced; after that slip is rejected it can be", async () => {
  const proof = { payment_ref: "pay_0001", status: "pending" }, env = store({ proofs: [proof] });
  const first = await (await issue(env, 0)).json();
  const response = await issue(env, first.revision, { amount_thb: 1000 });
  assert.deepEqual([response.status, (await response.json()).error], [409, "renewal_slip_waiting"]);
  assert.equal(env.calls.length, 1);
  proof.status = "rejected";
  assert.equal((await issue(env, first.revision, { amount_thb: 1000 })).status, 200);
});

test("an admin can read the page but never sees a personal payment link", async () => {
  const env = store();
  await issue(env, 0);
  const owner = await (await read(env)).json(), admin = await (await read(env, { id: "a", role: "admin" })).json();
  assert.equal(owner.renewal_approvals.length, 1);
  assert.deepEqual([admin.can_edit, admin.renewal_approvals.length], [false, 0]);
  const page = await handleMembershipPromotionsAdmin(new Request(ORIGIN + PROMOTIONS_PATH), env, OWNER, NOW);
  const html = await page.text();
  assert.match(html, /id="renewal-form"/);
  assert.match(html, /issue_renewal/);
  const script = html.slice(html.indexOf("<script"), html.indexOf("</script>") + 9).replace(/^<script[^>]*>|<\/script>$/g, "");
  assert.doesNotThrow(() => new Function(script), "page script parses");
});

test("a payment service failure closes the created session and writes no approval", async () => {
  const env = store();
  env.PAYMENTS_WORKER = { fetch: async () => new Response("", { status: 500 }) };
  const response = await issue(env, 0), body = await response.json();
  assert.deepEqual([response.status, body.error], [503, "renewal_payment_link_failed"]);
  assert.equal(env.AIRTABLE_HTTP.sessions.length, 1);
  assert.equal(env.AIRTABLE_HTTP.sessions[0].fields.renewal_flow_status, "cancelled");
  const seen = await (await read(env)).json();
  assert.equal(seen.renewal_approvals.length, 0);
  assert.equal(seen.revision, 0);
});
