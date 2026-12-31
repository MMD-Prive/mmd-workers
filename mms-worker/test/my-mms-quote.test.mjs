import test from "node:test";
import assert from "node:assert/strict";
import { customerQuote, maybeHandleMmsQuote, mmsQuoteAmounts, mmsTravelFee } from "../src/my-mms-quote.mjs";
import { handleMmsMemberReadRequest } from "../src/member-read-runtime.mjs";

const PRE = "mmspre_" + "1".repeat(24), JOB = "mmsjob_" + "a".repeat(24), OWNER = "mmst_fixture";
const TABLES = { PREBOOKINGS: "tblnSw3MY79MwWONe", JOBS: "tbl0p7UdOH9BjzmFX", THERAPISTS: "tblTC9ZHQa4hAUwLu" };

function fixture({ state = "ACCEPTED", jobs = true, courses = [{ name: "Aroma 90", duration_minutes: 90, price_thb: 2500 }], meters = 12340, gps = { latitude: 13.72, longitude: 100.53, captured_at: Date.now() } } = {}) {
  const pre = { id: "recPre", fields: { "Prebooking ID": PRE, "Member Ref": "member_001", "Service Date": "2027-01-05", "Duration Minutes": 90, Status: "Pending Coordination" } };
  const accepted = ["ACCEPTED", "IN_PROGRESS"].includes(state);
  const job = { id: "recJob", fields: { "Job ID": JOB, "Prebooking ID": PRE, "Accepted Therapist ID": accepted ? OWNER : "", "Internal Payload JSON": JSON.stringify({ member_ref: "member_001" }) } };
  const calls = { google: [], patches: [], cleared: 0 };
  const env = {
    AIRTABLE_API_TOKEN: "t", AIRTABLE_BASE_ID: "appsV1ILPRfIjkaYg", GOOGLE_ROUTES_API_KEY: "k",
    ...Object.fromEntries(Object.entries(TABLES).map(([k, v]) => [`AIRTABLE_${k}_TABLE_ID`, v])),
    MMS_DISPATCH_COORDINATOR: { idFromName: (id) => id, get: () => ({ snapshot: async (id) => ({ job: { job_id: id, state, winner_therapist_id: accepted ? OWNER : null } }), readTravelOrigin: async (id) => id === OWNER ? gps : null, clearTravelOrigin: async () => { calls.cleared += 1; } }) },
    MMS_PRIVATE_UPLOADS: { get: async () => ({ etag: "e", text: async () => JSON.stringify({ courses, photos: [], public_photo_ids: [] }) }) },
  };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === "routes.googleapis.com") { calls.google.push(JSON.parse(init.body)); return meters ? Response.json({ routes: [{ distanceMeters: meters }] }) : Response.json({ routes: [] }); }
    const record = url.pathname.includes(TABLES.PREBOOKINGS) ? pre : url.pathname.includes(TABLES.JOBS) ? job : null;
    if (init.method === "PATCH") { const { fields } = JSON.parse(init.body); calls.patches.push(fields); Object.assign(record.fields, fields); return Response.json(record); }
    if (record === pre) return Response.json({ records: [pre] });
    if (record === job) return Response.json({ records: jobs ? [job] : [] });
    return Response.json({ records: [{ id: "recT", fields: { "Therapist ID": OWNER, "Display Name": "Tee" } }] });
  };
  return { env, pre, job, calls, fetchImpl };
}

async function using(f, work) { const old = globalThis.fetch; globalThis.fetch = f.fetchImpl; try { return await work(); } finally { globalThis.fetch = old; } }
async function call(f, body, host = "mms.internal") {
  const response = await maybeHandleMmsQuote(new Request(`https://${host}/internal/mms/admin/prebookings/${PRE}/quote`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}), f.env);
  return { status: response.status, ...(await response.json()) };
}
const pick = { course_index: 0, course_name: "Aroma 90" };
const read = async (f) => (await (await handleMmsMemberReadRequest(new Request("https://mms.internal/internal/mms/member/prebookings?member_ref=member_001"), f.env)).json()).data.requests[0];

test("travel is 25 THB per km on top of the course and the deposit is half of the whole total", () => {
  assert.deepEqual(mmsTravelFee(12.34), { distance_km: 12.3, rate_thb_per_km: 25, minimum_fee_thb: 100, fee_thb: 308 });
  assert.deepEqual([0.1, 2, 4, 4.1].map((km) => mmsTravelFee(km).fee_thb), [100, 100, 100, 103]);
  assert.equal(mmsTravelFee(10).fee_thb, 250);
  assert.equal(mmsTravelFee(0).fee_thb, 0);
  const a = mmsQuoteAmounts(2500, 12.34);
  assert.deepEqual([a.total_thb, a.deposit_thb, a.balance_thb], [2808, 1404, 1404]);
  const odd = mmsQuoteAmounts(2001, 0);
  assert.deepEqual([odd.deposit_thb, odd.balance_thb], [1001, 1000]);
  for (const bad of [-1, 301, NaN, "12", null]) assert.throws(() => mmsTravelFee(bad), { code: "QUOTE_DISTANCE_INVALID" });
  for (const bad of [1999, 5001, 0, 2500.5]) assert.throws(() => mmsQuoteAmounts(bad, 1), { code: "QUOTE_COURSE_PRICE_OUT_OF_RANGE" });
  assert.equal(mmsQuoteAmounts(2000, 0).total_thb, 2000);
  assert.equal(mmsQuoteAmounts(5000, 0).total_thb, 5000);
});

test("a preview is never stored or shown to the customer; only a confirmed quote is", async () => {
  const f = fixture();
  await using(f, async () => {
    const preview = await call(f, { action: "preview", ...pick, destination: "คอนโดลับ 99" });
    assert.equal(preview.status, 200); assert.equal(preview.data.quote.amounts.total_thb, 2808);
    assert.deepEqual(f.calls.google[0].origin, { location: { latLng: { latitude: 13.72, longitude: 100.53 } } });
    assert.equal(f.calls.patches.length, 0);
    assert.equal("quote" in await read(f), false);

    const saved = await call(f, { action: "confirm", ...pick, destination: "คอนโดลับ 99", expected_version: 0, expected_total_thb: 2808 });
    assert.equal(saved.status, 200);
    assert.equal(f.job.fields["Exact Address Private"], "คอนโดลับ 99");
    assert.doesNotMatch(f.pre.fields["Quote JSON"], /คอนโดลับ|13\.72|100\.53/);
    assert.equal(f.calls.cleared, 1);
    assert.doesNotMatch(JSON.stringify([preview, saved, await call(f)]), /13\.72|100\.53/);
    // MMS keeps 30% of the 2,500 course; the 308 travel fee is the Therapist's in full.
    assert.deepEqual(saved.data.quote.split, { mms_share_thb: 750, therapist_share_thb: 2058 });
    assert.equal(f.job.fields["Therapist Payout THB"], 2058);
    const payload = JSON.parse(f.job.fields["Internal Payload JSON"]);
    assert.equal(payload.member_ref, "member_001"); assert.equal(payload.pricing.travel_amount_thb, 308);
    const seen = await read(f);
    assert.equal(seen.quote.total_thb, 2808); assert.equal(seen.quote.deposit_thb, 1404);
    assert.doesNotMatch(JSON.stringify(seen), /คอนโดลับ|mmst_|share/);
    assert.equal(seen.bookingState.payment, "checking");
  });
});

test("browser cannot set a price, and stale totals or versions are refused", async () => {
  const f = fixture();
  await using(f, async () => {
    const code = async (body) => (await call(f, body)).error.code;
    const base = { action: "confirm", ...pick, distance_km: 10, expected_version: 0, expected_total_thb: 2750 };
    assert.equal(await code({ ...base, price_thb: 1 }), "QUOTE_FIELDS_INVALID");
    assert.equal(await code({ ...base, course_name: "Other" }), "QUOTE_COURSE_CHANGED");
    assert.equal(await code({ ...base, expected_total_thb: 2000 }), "QUOTE_TOTAL_CHANGED");
    assert.equal(f.calls.patches.length, 0);
    assert.equal((await call(f, base)).status, 200);
    assert.equal(await code(base), "QUOTE_VERSION_CONFLICT");
    f.pre.fields["Quote Status"] = "Locked";
    assert.equal(await code({ ...base, expected_version: 1 }), "QUOTE_LOCKED");
  });
});

test("no price before acceptance, without an address, or when the route is unknown", async () => {
  for (const [options, body, expected] of [
    [{ jobs: false }, { distance_km: 1 }, "THERAPIST_NOT_ACCEPTED"],
    [{ state: "OFFERED" }, { distance_km: 1 }, "THERAPIST_NOT_ACCEPTED"],
    [{ state: "IN_PROGRESS" }, { distance_km: 1 }, "MMS_JOB_NOT_QUOTABLE"],
    [{}, {}, "QUOTE_DESTINATION_REQUIRED"],
    [{ gps: null }, { destination: "x" }, "QUOTE_GPS_REQUIRED"],
    [{}, { destination: "x", origin: "typed place" }, "QUOTE_FIELDS_INVALID"],
    [{ meters: 0 }, { destination: "x" }, "GOOGLE_DISTANCE_UNAVAILABLE"],
  ]) {
    const f = fixture(options);
    await using(f, async () => { const out = await call(f, { action: "preview", ...pick, ...body }); assert.equal(out.error.code, expected); });
  }
  const empty = fixture({ courses: [] });
  await using(empty, async () => assert.equal((await call(empty)).data.blocker, "THERAPIST_HAS_NO_COURSES"));
  const outside = fixture();
  assert.equal((await call(outside, null, "mms-worker.example.com")).status, 404);
});

test("an edited cell or a different Therapist never becomes a customer price", async () => {
  const f = fixture();
  await using(f, async () => { await call(f, { action: "confirm", ...pick, distance_km: 10, expected_version: 0, expected_total_thb: 2750 }); });
  const fields = f.pre.fields;
  assert.equal(customerQuote(fields, OWNER).total_thb, 2750);
  assert.equal(customerQuote(fields, "mmst_other"), null);
  assert.equal(customerQuote(fields, null), null);
  assert.equal(customerQuote({ ...fields, "Quote Status": "Cancelled" }, OWNER), null);
  assert.equal(customerQuote({ ...fields, "Quote JSON": fields["Quote JSON"].replace('"total_thb":2750', '"total_thb":1') }, OWNER), null);
  assert.equal(customerQuote({ ...fields, "Quote JSON": "{" }, OWNER), null);
});

test("a short trip charges the minimum, and a quote confirmed before the minimum stays valid", async () => {
  const f = fixture();
  await using(f, async () => { assert.equal((await call(f, { action: "confirm", ...pick, distance_km: 2, expected_version: 0, expected_total_thb: 2600 })).status, 200); });
  const seen = customerQuote(f.pre.fields, OWNER);
  assert.deepEqual([seen.travel_thb, seen.travel_minimum_thb, seen.total_thb], [100, 100, 2600]);
  const edit = (change) => { const q = JSON.parse(f.pre.fields["Quote JSON"]); change(q.amounts); return customerQuote({ ...f.pre.fields, "Quote JSON": JSON.stringify(q) }, OWNER); };
  const old = edit((a) => { delete a.travel.minimum_fee_thb; a.travel.fee_thb = 50; a.total_thb = 2550; a.deposit_thb = a.balance_thb = 1275; });
  assert.deepEqual([old.travel_thb, old.travel_minimum_thb, old.total_thb], [50, 0, 2550]);
  assert.equal(edit((a) => { a.travel.fee_thb = 50; a.total_thb = 2550; a.deposit_thb = a.balance_thb = 1275; }), null);
});
