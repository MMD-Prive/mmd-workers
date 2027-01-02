import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return s === "cloudflare:workers" ? { url: "data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env}}", shortCircuit: true } : n(s, c); }`));
const { maybeHandlePrebookingOffer } = await import("../src/canonical-zone-booking-runtime.mjs");
const { MmsDispatchCoordinator } = await import("../src/my-mms-dispatch-runtime.mjs");
const sqlite = await import("node:sqlite").catch(() => null);
const options = { skip: sqlite ? false : "node:sqlite is unavailable" };
const PRE = "mmspre_" + "a".repeat(24), A = "mmst_" + "1".repeat(24), B = "mmst_" + "2".repeat(24), Z = "recZone0000000001", Z2 = "recZone0000000002";
const T = Object.fromEntries(["PREBOOKINGS", "JOBS", "OFFERS", "THERAPISTS", "SERVICE_ZONES"].map((k, i) => [k, "tbl" + String(i + 1).repeat(14)]));

function fixture({ start = Date.now() + 5 * 86400_000, gender = "ผู้ชาย", status = "Pending Coordination" } = {}) {
  const local = new Date(start + 7 * 3600_000).toISOString();
  const person = (id, name, extra = {}) => ({ id: "rec" + name.padEnd(14, "0"), fields: { "Therapist ID": id, "Display Name": name, Status: "Active", "Therapist Auth Status": "Active", "LINE Subject Hash": "private-hash", "MY MMS Access": "Approved", "Matching Enabled": true, "Availability Status": "Available", "Customer Gender Scope": "ได้ทั้งคู่", "Verified Skills": ["Thai Massage"], "Base Service Zone": [Z], "Coverage Service Zones": [Z], ...extra } });
  const zone = (id, code, th) => ({ id, fields: { "Zone Code": code, "Province Code": "BKK", "Province TH": "กรุงเทพมหานคร", "Zone Name TH": th, "Customer Safe Label TH": th, Active: true, Status: "Active", "Sort Order": 1 } });
  const db = { [T.PREBOOKINGS]: [{ id: "recPre00000000001", fields: { "Prebooking ID": PRE, "Member Ref": "private-member", Status: status, "Recipient Gender": gender, "Selected Skills": ["Thai Massage"], "Service Date": local.slice(0, 10), "Service Time": local.slice(11, 16), "Duration Minutes": 90, "Payload JSON": JSON.stringify({ service_zone_code: "BKK-DONMUEANG-LAKSI", requested_therapist_ids: [B] }) } }],
    [T.JOBS]: [], [T.OFFERS]: [], [T.THERAPISTS]: [person(A, "Tamp"), person(B, "Boss")], [T.SERVICE_ZONES]: [zone(Z, "BKK-DONMUEANG-LAKSI", "ดอนเมือง"), zone(Z2, "BKK-SILOM", "สีลม")] };
  const mem = new sqlite.DatabaseSync(":memory:");
  const sql = { exec(q, ...a) { if (!a.length && q.includes("CREATE TABLE")) { mem.exec(q); return { toArray: () => [] }; } const s = mem.prepare(q); if (/^\s*SELECT/i.test(q)) { const rows = s.all(...a); return { toArray: () => rows, one: () => rows[0] }; } s.run(...a); return { toArray: () => [] }; } };
  const c = new MmsDispatchCoordinator({ storage: { sql }, blockConcurrencyWhile: (f) => f() }, {});
  const env = { AIRTABLE_API_TOKEN: "t", AIRTABLE_BASE_ID: "app" + "s".repeat(14), ...Object.fromEntries(Object.entries(T).map(([k, v]) => [`AIRTABLE_${k}_TABLE_ID`, v])), MMS_DISPATCH_COORDINATOR: { idFromName: (x) => x, get: () => c }, MMS_COORDINATOR: { idFromName: (x) => x, get: () => ({}) } };
  const writes = [];
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input)), [, , , table, id] = url.pathname.split("/"), rows = db[table], body = init.body ? JSON.parse(init.body) : null;
    if (init.method === "POST") { const r = { id: "rec" + String(rows.length + 1).padStart(14, "0"), fields: body.fields }; rows.push(r); writes.push(table); return Response.json(r); }
    if (init.method === "PATCH") { const r = rows.find((x) => x.id === id); Object.assign(r.fields, body.fields); writes.push(table); return Response.json(r); }
    const m = /^\{(.+)\}\s*=\s*['"](.+)['"]$/.exec(url.searchParams.get("filterByFormula") || "");
    return Response.json({ records: m ? rows.filter((r) => r.fields[m[1]] === m[2]) : rows });
  };
  return { env, db, c, writes, fetchImpl };
}
async function using(f, work) { const old = globalThis.fetch; globalThis.fetch = f.fetchImpl; try { return await work(); } finally { globalThis.fetch = old; } }
const call = async (f, body, host = "mms.internal") => { const r = await maybeHandlePrebookingOffer(new Request(`https://${host}/internal/mms/admin/prebookings/${PRE}/offer`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}), f.env); const text = await r.text(); return { status: r.status, text, ...JSON.parse(text) }; };

test("the owner sees who fits and why others do not, without private identity", options, async () => {
  const f = fixture(); Object.assign(f.db[T.THERAPISTS][1].fields, { "Matching Enabled": false, "Base Service Zone": [Z2], "Coverage Service Zones": [Z2], "Verified Skills": ["Women Massage"] });
  await using(f, async () => {
    const r = await call(f); assert.equal(r.status, 200, r.text); assert.equal(r.data.blocker, null); assert.equal(r.data.area_label, "ดอนเมือง");
    assert.deepEqual(r.data.therapists.map((t) => [t.display_name, t.can_offer, t.reasons]), [["Tamp", true, []], ["Boss", false, ["NOT_READY", "AREA", "SERVICE"]]]);
    assert.equal(r.data.therapists[1].requested, true); assert.ok(!/private-/.test(r.text)); assert.equal(f.writes.length, 0);
  });
});
test("sending creates one job and one offer for two hours; sending again renews it for the same person", options, async () => {
  const f = fixture();
  await using(f, async () => {
    const r = await call(f, { therapist_id: A }); assert.equal(r.status, 200, r.text);
    assert.equal(f.db[T.JOBS].length, 1); assert.equal(f.db[T.OFFERS].length, 1); assert.equal(f.db[T.OFFERS][0].fields["Therapist ID"], A);
    assert.ok(Math.abs(Date.parse(r.data.expires_at) - Date.now() - 7200_000) < 5000); assert.equal((await call(f)).data.therapists.find((t) => t.therapist_id === A).offer.state, "WAITING");
    const job = f.db[T.JOBS][0].fields["Job ID"]; f.c.decline(job, A, "d1", Date.now()); assert.equal((await call(f)).data.therapists.find((t) => t.therapist_id === A).offer.state, "DECLINED");
    assert.equal((await call(f, { therapist_id: A })).status, 200); assert.equal((await call(f, { therapist_id: B })).status, 200);
    assert.equal(f.db[T.JOBS].length, 1); assert.equal(f.db[T.OFFERS].length, 2); assert.ok(f.db[T.OFFERS].every((o) => o.fields["Offer Status"] === "Offered"));
    assert.equal(f.c.accept(job, A, "a1", Date.now()).state, "ACCEPTED");
    const taken = await call(f, { therapist_id: B }); assert.equal(taken.status, 409); assert.equal(taken.error.code, "JOB_ALREADY_TAKEN"); assert.equal((await call(f)).data.taken_by, "Tamp");
  });
});
test("an offer never outlives the appointment", options, async () => {
  const start = Math.ceil(Date.now() / 60_000) * 60_000 + 1800_000, f = fixture({ start });
  await using(f, async () => assert.equal(Date.parse((await call(f, { therapist_id: A })).data.expires_at), start));
});
test("past, closed, unfit, malformed and outside requests write nothing", options, async () => {
  for (const [options2, change, body, code] of [[{ start: Date.now() - 3600_000 }, null, { therapist_id: A }, "BOOKING_DATE_PASSED"], [{ status: "Cancelled" }, null, { therapist_id: A }, "BOOKING_CLOSED"],
    [{}, (f) => { f.db[T.THERAPISTS][0].fields["Availability Status"] = "Paused"; }, { therapist_id: A }, "THERAPIST_DOES_NOT_FIT"], [{ gender: "ผู้หญิง" }, (f) => { f.db[T.THERAPISTS][0].fields["Customer Gender Scope"] = "ผู้ชาย"; }, { therapist_id: A }, "THERAPIST_DOES_NOT_FIT"],
    [{}, (f) => { f.db[T.PREBOOKINGS][0].fields["Payload JSON"] = "{}"; }, { therapist_id: A }, "BOOKING_AREA_MISSING"], [{}, null, { therapist_id: "x" }, "OFFER_INVALID"], [{}, null, { therapist_id: A, price: 1 }, "OFFER_INVALID"], [{}, null, { therapist_id: "mmst_" + "f".repeat(24) }, "THERAPIST_NOT_FOUND"]]) {
    const f = fixture(options2); change?.(f); await using(f, async () => { const r = await call(f, body); assert.equal(r.error?.code, code); }); assert.equal(f.writes.length, 0);
  }
  const f = fixture(); await using(f, async () => assert.equal((await call(f, null, "www.mmdbkk.com")).status, 404));
});
test("a booking for an audience arranged by hand can still be sent by the owner", options, async () => {
  const f = fixture({ gender: "อื่น ๆ / ให้ MMS ประสาน" }); await using(f, async () => assert.equal((await call(f, { therapist_id: A })).status, 200));
});
