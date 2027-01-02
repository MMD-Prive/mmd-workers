// Owner-confirmed MMS booking price. A quote never proves that money was collected:
// payments-worker stays the only authority for deposit and balance status.
import { mmsJobPricing } from "./mms-job-pricing.mjs";
import { mmsReadRecords, readSharedMmsJob } from "./shared-booking-state.mjs";
import { computeGoogleDistanceMeters } from "./my-mms-travel-runtime.mjs";
import { readTherapistCourses } from "./therapist-profile-runtime.mjs";

export const MMS_QUOTE_SCHEMA = "mms_booking_quote_v1";
export const MMS_QUOTE_POLICY = Object.freeze({
  course_min_thb: 2000,
  course_max_thb: 5000,
  travel_rate_thb_per_km: 25,
  travel_minimum_thb: 100,
  max_distance_km: 300,
  deposit_percent: 50,
});

const PATH_RE = /^\/internal\/mms\/admin\/prebookings\/(mmspre_[a-f0-9]{24})\/quote$/;
const FIELDS = Object.freeze({ json: "Quote JSON", status: "Quote Status", version: "Quote Version", at: "Quote Confirmed At" });

/** Distance is billed to 0.1 km and rounded up to a whole baht, with a minimum for any real trip. Zero distance stays free. */
export function mmsTravelFee(distanceKm) {
  const tenths = Math.round(Number(distanceKm) * 10);
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm) || distanceKm < 0 || tenths > MMS_QUOTE_POLICY.max_distance_km * 10) {
    throw quoteError(400, "QUOTE_DISTANCE_INVALID");
  }
  const rate = MMS_QUOTE_POLICY.travel_rate_thb_per_km, minimum = MMS_QUOTE_POLICY.travel_minimum_thb;
  return { distance_km: tenths / 10, rate_thb_per_km: rate, minimum_fee_thb: minimum, fee_thb: travelFeeThb(tenths, rate, minimum) };
}

function travelFeeThb(tenths, rate, minimum) {
  return tenths === 0 ? 0 : Math.max(minimum, Math.ceil(tenths * rate / 10));
}

export function mmsQuoteAmounts(coursePriceThb, distanceKm) {
  const price = Number(coursePriceThb);
  if (!Number.isInteger(price) || price < MMS_QUOTE_POLICY.course_min_thb || price > MMS_QUOTE_POLICY.course_max_thb) {
    throw quoteError(409, "QUOTE_COURSE_PRICE_OUT_OF_RANGE");
  }
  const travel = mmsTravelFee(distanceKm);
  const total = price + travel.fee_thb;
  const deposit = Math.ceil(total * MMS_QUOTE_POLICY.deposit_percent / 100);
  return { course_thb: price, travel, total_thb: total, deposit_percent: MMS_QUOTE_POLICY.deposit_percent, deposit_thb: deposit, balance_thb: total - deposit };
}

/** Customer-safe view. Anything unconfirmed, malformed or for another Therapist is absent, never guessed. */
export function customerQuote(fields = {}, acceptedTherapistId = "") {
  if (!["Confirmed", "Locked"].includes(selectName(fields[FIELDS.status])) || !acceptedTherapistId) return null;
  const quote = storedQuote(fields);
  if (!quote || quote.therapist_id !== acceptedTherapistId) return null;
  const { amounts } = quote;
  return {
    version: quote.version,
    course_name: quote.course.name,
    duration_minutes: quote.course.duration_minutes,
    course_thb: amounts.course_thb,
    distance_km: amounts.travel.distance_km,
    travel_rate_thb_per_km: amounts.travel.rate_thb_per_km,
    travel_minimum_thb: amounts.travel.minimum_fee_thb ?? 0,
    travel_thb: amounts.travel.fee_thb,
    total_thb: amounts.total_thb,
    deposit_percent: amounts.deposit_percent,
    deposit_thb: amounts.deposit_thb,
    balance_thb: amounts.balance_thb,
    confirmed_at: quote.confirmed_at,
  };
}

export async function maybeHandleMmsQuote(request, env = {}) {
  const url = new URL(request.url);
  const match = PATH_RE.exec(url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, ""));
  if (!match) return null;
  if (url.hostname.toLowerCase() !== String(env.MMS_INTERNAL_HOST || "mms.internal").toLowerCase()) return json({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  if (!["GET", "POST"].includes(request.method)) return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  try {
    const context = await readContext(env, match[1]);
    if (request.method === "GET") return json({ ok: true, data: contextView(context) });
    const body = await readBody(request);
    const draft = await buildQuote(env, context, body);
    if (body.action === "preview") return json({ ok: true, data: { saved: false, quote: draft } });
    return json({ ok: true, data: { saved: true, quote: await confirmQuote(env, context, body, draft) } });
  } catch (error) {
    const code = String(error?.code || "QUOTE_UNAVAILABLE");
    return json({ ok: false, error: { code } }, Number(error?.status) || 503);
  }
}

async function readContext(env, prebookingId) {
  const [prebooking, ...rest] = await mmsReadRecords(env, "PREBOOKINGS", `{Prebooking ID}='${prebookingId}'`);
  if (!prebooking) throw quoteError(404, "PREBOOKING_NOT_FOUND");
  if (rest.length) throw quoteError(409, "PREBOOKING_CONFLICT");
  const jobs = await mmsReadRecords(env, "JOBS", `{Prebooking ID}='${prebookingId}'`);
  if (jobs.length > 1) throw quoteError(409, "MMS_JOB_CONFLICT");
  const base = { prebookingId, prebooking, current: storedQuote(prebooking.fields), status: selectName(prebooking.fields?.[FIELDS.status]) };
  if (!jobs.length) return { ...base, blocker: "THERAPIST_NOT_ACCEPTED" };
  const shared = await readSharedMmsJob(env, jobs[0], { prebooking });
  if (shared.state === "CHECKING") throw quoteError(503, "MMS_JOB_STATE_UNAVAILABLE");
  if (shared.state !== "ACCEPTED") return { ...base, blocker: shared.owner ? "MMS_JOB_NOT_QUOTABLE" : "THERAPIST_NOT_ACCEPTED" };
  const [therapist] = await mmsReadRecords(env, "THERAPISTS", `{Therapist ID}='${shared.owner}'`);
  if (!therapist) throw quoteError(503, "THERAPIST_UNAVAILABLE");
  const coordinator = env.MMS_DISPATCH_COORDINATOR.get(env.MMS_DISPATCH_COORDINATOR.idFromName(jobs[0].fields["Job ID"]));
  const [courses, gps] = await Promise.all([readTherapistCourses(shared.owner, env), coordinator.readTravelOrigin(shared.owner, Date.now())]);
  return {
    ...base, job: jobs[0], coordinator, gps, therapistId: shared.owner, courses,
    therapistName: clean(therapist.fields?.["Display Name"], 120),
    destination: clean(shared.record.fields?.["Exact Address Private"], 2000),
  };
}

function contextView(context) {
  const duration = Number(context.prebooking.fields?.["Duration Minutes"]) || null;
  return {
    prebooking_id: context.prebookingId,
    blocker: context.status === "Locked" ? "QUOTE_LOCKED" : context.blocker || (context.courses.length ? null : "THERAPIST_HAS_NO_COURSES"),
    policy: MMS_QUOTE_POLICY,
    booked_duration_minutes: duration,
    therapist: context.therapistId ? { id: context.therapistId, display_name: context.therapistName } : null,
    // Only the time is shown. Coordinates never leave mms-worker except to Google Routes.
    gps_captured_at: context.gps ? new Date(context.gps.captured_at).toISOString() : null,
    destination: context.destination || "",
    courses: (context.courses || []).map((course, index) => ({
      ...course, index, duration_matches: course.duration_minutes === duration,
      price_in_range: course.price_thb >= MMS_QUOTE_POLICY.course_min_thb && course.price_thb <= MMS_QUOTE_POLICY.course_max_thb,
    })),
    current: context.current, current_status: context.status || null,
  };
}

async function buildQuote(env, context, body) {
  if (context.status === "Locked") throw quoteError(409, "QUOTE_LOCKED");
  if (context.blocker) throw quoteError(409, context.blocker);
  // The price comes from the accepted Therapist's own list, never from the form.
  const course = context.courses[body.course_index];
  if (!course) throw quoteError(400, "QUOTE_COURSE_INVALID");
  if (course.name !== body.course_name) throw quoteError(409, "QUOTE_COURSE_CHANGED");
  let distanceKm, source = "owner_entered";
  if (body.distance_km !== undefined) distanceKm = body.distance_km;
  else {
    const destination = clean(body.destination, 2000) || context.destination;
    if (!context.gps) throw quoteError(409, "QUOTE_GPS_REQUIRED");
    if (!destination) throw quoteError(409, "QUOTE_DESTINATION_REQUIRED");
    distanceKm = await computeGoogleDistanceMeters({ latitude: context.gps.latitude, longitude: context.gps.longitude, destination, apiKey: env.GOOGLE_ROUTES_API_KEY }) / 1000;
    source = "therapist_gps";
  }
  return {
    schema: MMS_QUOTE_SCHEMA, version: (context.current?.version || 0) + 1, therapist_id: context.therapistId,
    course: { ...course }, distance_source: source, amounts: mmsQuoteAmounts(course.price_thb, distanceKm), confirmed_at: null,
  };
}

async function confirmQuote(env, context, body, draft) {
  if (body.expected_version !== (context.current?.version || 0)) throw quoteError(409, "QUOTE_VERSION_CONFLICT");
  // The owner must confirm the figure that was on screen, even if a route or course changed since.
  if (body.expected_total_thb !== draft.amounts.total_thb) throw quoteError(409, "QUOTE_TOTAL_CHANGED");
  const now = new Date().toISOString();
  const quote = { ...draft, confirmed_at: now };
  const destination = clean(body.destination, 2000);
  // The address stays in its existing private Job field and is not copied into the quote.
  const pricing = mmsJobPricing(quote.amounts.course_thb, quote.amounts.travel.fee_thb);
  // MMS keeps 30% of the course; travel goes to the Therapist in full, who sees this share in the work app.
  await patch(env, "JOBS", context.job.id, {
    ...(destination ? { "Exact Address Private": destination } : {}),
    "Therapist Payout THB": pricing.therapist_share_thb,
    "Internal Payload JSON": JSON.stringify({ ...privatePayload(context.job), pricing }),
    "Updated At": now,
  });
  await patch(env, "PREBOOKINGS", context.prebooking.id, {
    [FIELDS.json]: JSON.stringify(quote), [FIELDS.status]: "Confirmed", [FIELDS.version]: quote.version, [FIELDS.at]: now, "Updated At": now,
  });
  await context.coordinator.clearTravelOrigin().catch(() => {}); // expires by itself if this fails
  return { ...quote, split: { mms_share_thb: pricing.mms_share_thb, therapist_share_thb: pricing.therapist_share_thb } };
}

function privatePayload(job) {
  const raw = job.fields?.["Internal Payload JSON"];
  if (!raw) return {};
  try { const value = JSON.parse(raw); if (value && typeof value === "object" && !Array.isArray(value)) return value; } catch { /* refused below */ }
  throw quoteError(409, "MMS_JOB_PAYLOAD_INVALID");
}

function storedQuote(fields = {}) {
  try {
    const q = JSON.parse(fields[FIELDS.json] || "null");
    if (q?.schema !== MMS_QUOTE_SCHEMA || !Number.isInteger(q.version) || q.version !== Number(fields[FIELDS.version])) return null;
    if (!q.therapist_id || typeof q.course?.name !== "string" || !Number.isInteger(q.course.duration_minutes) || !Number.isFinite(Date.parse(q.confirmed_at))) return null;
    // Stored totals are recomputed so an edited cell cannot become a customer price.
    const a = q.amounts, travel = a?.travel;
    const minimum = travel?.minimum_fee_thb ?? 0; // quotes confirmed before the minimum existed
    const consistent = [a.course_thb, travel.fee_thb, minimum, a.total_thb, a.deposit_thb, a.balance_thb].every((n) => Number.isInteger(n) && n >= 0)
      && a.course_thb === q.course.price_thb && travel.fee_thb === travelFeeThb(Math.round(travel.distance_km * 10), travel.rate_thb_per_km, minimum)
      && a.total_thb === a.course_thb + travel.fee_thb && a.deposit_thb === Math.ceil(a.total_thb * a.deposit_percent / 100)
      && a.balance_thb === a.total_thb - a.deposit_thb;
    return consistent ? q : null;
  } catch { return null; }
}

async function readBody(request) {
  if (!String(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) throw quoteError(415, "JSON_REQUIRED");
  const raw = await request.text();
  if (raw.length > 8192) throw quoteError(413, "JSON_TOO_LARGE");
  let body;
  try { body = JSON.parse(raw); } catch { throw quoteError(400, "JSON_INVALID"); }
  const allowed = new Set(["action", "course_index", "course_name", "destination", "distance_km", "expected_version", "expected_total_thb"]);
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !allowed.has(key))) throw quoteError(400, "QUOTE_FIELDS_INVALID");
  if (!["preview", "confirm"].includes(body.action)) throw quoteError(400, "QUOTE_ACTION_INVALID");
  if (!Number.isInteger(body.course_index) || body.course_index < 0) throw quoteError(400, "QUOTE_COURSE_INVALID");
  return body;
}

async function patch(env, kind, recordId, fields) {
  const response = await fetch(`https://api.airtable.com/v0/${env.AIRTABLE_BASE_ID}/${env[`AIRTABLE_${kind}_TABLE_ID`]}/${recordId}`, {
    method: "PATCH", headers: { Authorization: `Bearer ${env.AIRTABLE_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }), signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw quoteError(502, "QUOTE_SAVE_FAILED");
}

function selectName(value) { return String(value && typeof value === "object" ? value.name || "" : value || "").trim(); }
function clean(value, max) { return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max); }
function quoteError(status, code) { return Object.assign(new Error(code), { status, code }); }
function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
