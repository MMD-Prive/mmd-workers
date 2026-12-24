import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return s === "cloudflare:workers" ? { url: "data:text/javascript,export class DurableObject {constructor(ctx,env){this.ctx=ctx;this.env=env}}", shortCircuit: true } : n(s, c); }`), import.meta.url);
const { MmsDispatchCoordinator, maybeHandleMyMmsDispatch } = await import("../src/my-mms-dispatch-runtime.mjs");
const { TRAVEL_ORIGIN_TTL_MS } = await import("../src/my-mms-travel-origin.mjs");

// node:sqlite stands in for Durable Object SQL and exists from Node 22, the repo baseline.
const sqlite = await import("node:sqlite").catch(() => null);
const options = { skip: sqlite ? false : "node:sqlite is unavailable" };

const JOB = "mmsjob_" + "a".repeat(24), A = "mmst_" + "c".repeat(24), B = "mmst_" + "d".repeat(24), SECRET = "fixture-session-secret-only-1234567890123456", ORIGIN = "https://www.mmdbkk.com";
const FIX = { latitude: 13.72, longitude: 100.53, accuracy: 15 };

function coordinator() {
  const db = new sqlite.DatabaseSync(":memory:");
  const sql = { exec(query, ...args) { if (!args.length && query.includes("CREATE TABLE")) { db.exec(query); return { toArray: () => [] }; } const s = db.prepare(query); if (/^\s*SELECT/i.test(query)) { const rows = s.all(...args); return { toArray: () => rows }; } s.run(...args); return { toArray: () => [] }; } };
  return new MmsDispatchCoordinator({ storage: { sql }, blockConcurrencyWhile: (f) => f() }, {});
}
function accepted() {
  const c = coordinator(), now = Date.now();
  c.initialize(JOB, [{ therapist_id: A, offer_id: "o1", expires_at: now + 60_000 }, { therapist_id: B, offer_id: "o2", expires_at: now + 60_000 }], now);
  assert.equal(c.accept(JOB, A, "k", now).state, "ACCEPTED");
  return c;
}
function cookie(id) {
  const now = Math.floor(Date.now() / 1000), sign = (v) => createHmac("sha256", SECRET).update(v).digest("hex");
  const body = Buffer.from(JSON.stringify({ v: 1, role: "mms_therapist", therapist_id: id, line_binding: sign("mms-therapist-line-binding-v1.fixture-only-hash"), iat: now, exp: now + 3600 })).toString("base64url");
  return `__Secure-mms_therapist_session=v1.${body}.${sign("mms-therapist-session-v1." + body)}`;
}

test("a fix is kept once, only for the accepted Therapist, and expires", options, () => {
  const c = accepted(), now = Date.now();
  assert.equal(c.saveTravelOrigin(JOB, B, FIX, now).code, "NOT_JOB_OWNER");
  assert.equal(c.saveTravelOrigin(JOB, A, FIX, now).saved, true);
  assert.equal(c.saveTravelOrigin(JOB, A, { latitude: 14, longitude: 100 }, now + 1).saved, true);
  assert.equal(c.readTravelOrigin(A, now + 2).latitude, 14);
  assert.equal(c.readTravelOrigin(B, now + 2), null);
  assert.equal(c.readTravelOrigin(A, now + 1 + TRAVEL_ORIGIN_TTL_MS), null);
  c.saveTravelOrigin(JOB, A, FIX, now); c.clearTravelOrigin();
  assert.equal(c.readTravelOrigin(A, now), null);
  c.transition(JOB, A, "s", "start", now);
  assert.equal(c.saveTravelOrigin(JOB, A, FIX, now).code, "JOB_NOT_ACCEPTED");
});

test("HTTP: signed-in owner with a trusted origin can send GPS and never gets coordinates back", options, async (t) => {
  const c = accepted();
  const env = { AIRTABLE_API_TOKEN: "t", AIRTABLE_BASE_ID: "app" + "s".repeat(14), MMS_THERAPIST_SESSION_SECRET: SECRET, ALLOWED_ORIGINS: ORIGIN,
    ...Object.fromEntries(["PREBOOKINGS", "JOBS", "OFFERS", "THERAPISTS"].map((k, i) => [`AIRTABLE_${k}_TABLE_ID`, "tbl" + String(i).repeat(14)])),
    MMS_DISPATCH_COORDINATOR: { idFromName: (id) => id, get: () => c }, MMS_THERAPIST_SCHEDULE_COORDINATOR: { idFromName: (id) => id, get: () => ({}) } };
  t.mock.method(globalThis, "fetch", async (input) => {
    const id = decodeURIComponent(String(input)).includes(B) ? B : A;
    return Response.json({ records: [{ id: "rec" + "t".repeat(14), fields: { "Therapist ID": id, Status: "Active", "Therapist Auth Status": "Active", "LINE Subject Hash": "fixture-only-hash", "MY MMS Access": "Approved" } }] });
  });
  const send = (id, body, origin = ORIGIN) => maybeHandleMyMmsDispatch(new Request(`${ORIGIN}/male-massage/therapists/api/app/jobs/${JOB}/travel-origin`, { method: "POST", headers: { "content-type": "application/json", cookie: id ? cookie(id) : "", origin }, body: JSON.stringify(body) }), env);
  assert.equal((await send("", FIX)).status, 401);
  assert.equal((await send(A, FIX, "https://evil.example")).status, 403);
  assert.equal((await send(B, FIX)).status, 404);
  assert.equal((await send(A, { ...FIX, accuracy: 5000 })).status, 409);
  assert.equal(c.readTravelOrigin(A, Date.now()), null);
  const ok = await send(A, FIX), body = await ok.text();
  assert.equal(ok.status, 200, body); assert.doesNotMatch(body, /13\.72|100\.53/);
  assert.equal(c.readTravelOrigin(A, Date.now()).longitude, 100.53);
});
