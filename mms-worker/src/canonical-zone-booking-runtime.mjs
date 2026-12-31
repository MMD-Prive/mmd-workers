import { isBookingTherapistEligible } from './booking-therapist-eligibility.mjs';
import {
  catalog,
  matchTherapists,
  prebookingAirtableFields,
  prebookingPayload,
} from "./core.mjs";
import { linkedServiceZoneCodes, loadMmsServiceZoneIndex } from "./service-zones-runtime.mjs";

const AIRTABLE_API = "https://api.airtable.com/v0";
const INTERNAL_HOST = "mms.internal";
const PREBOOKING_PATH = "/mms/api/prebookings";
const MATCH_PATH = "/mms/api/therapists/match";
const CANONICAL_ZONE_RE = /^(BKK|NBI|PTE|SPK|SKN|NPT)-[A-Z0-9-]{2,70}$/;
const PREBOOKING_ID_RE = /^mmspre_[a-f0-9]{24}$/;
const DEFAULT_OFFER_TTL_MS = 5 * 60 * 1000;
const DEFAULT_MAX_OFFERS = 5;
const LEGACY_SURROGATE = "Other Bangkok";

/**
 * Canonical Province → Service Zone bridge.
 *
 * Backwards compatibility is deliberate:
 * - legacy clients keep sending old `zone` values and continue through index.js;
 * - new clients send the canonical Zone Code in the existing `zone` property;
 * - the browser does not gain any new authority field;
 * - exact canonical matching uses Airtable linked Service Zone records only.
 */
export async function maybeHandleCanonicalZoneBooking(request, env = {}) {
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  if (request.method !== "POST" || (path !== PREBOOKING_PATH && path !== MATCH_PATH)) return null;

  const body = await readJsonClone(request);
  const requestedCode = clean(body?.zone, 80).toUpperCase();
  if (!CANONICAL_ZONE_RE.test(requestedCode)) return null;

  requireInternalHost(request, env);
  const zoneIndex = await loadMmsServiceZoneIndex(env);
  const canonicalZone = zoneIndex.byCode.get(requestedCode);
  if (!canonicalZone?.record_id) return json({ ok: false, error: { code: "SERVICE_ZONE_INVALID" } }, 400);

  if (path === MATCH_PATH) {
    const result = await canonicalMatch(env, body, canonicalZone, zoneIndex);
    return json({ ok: true, data: result }, 200);
  }

  return canonicalPrebooking(env, body, canonicalZone, zoneIndex);
}

async function canonicalPrebooking(env, body, canonicalZone, zoneIndex) {
  const legacyZone = canonicalZone.legacy_zone_label || LEGACY_SURROGATE;
  const validated = prebookingPayload({ ...body, zone: legacyZone });
  const canonicalPayload = {
    ...validated,
    zone: canonicalZone.code,
    service_zone_code: canonicalZone.code,
    service_zone_record_id: canonicalZone.record_id,
    service_zone_label: canonicalZone.label_th,
    service_zone_safe_label: canonicalZone.safe_label_th || canonicalZone.label_th,
    province_code: canonicalZone.province_code,
    province_label_th: canonicalZone.province_label_th,
    legacy_zone: canonicalZone.legacy_zone_label || "",
  };

  const prebookingId = `mmspre_${(await sha256Hex(`prebooking:${validated.idempotency_key}`)).slice(0, 24)}`;
  const jobId = await deterministicId("mmsjob", prebookingId);
  const nowIso = new Date().toISOString();
  const coordinatorKey = `${validated.service_date}:${validated.service_time}:${canonicalZone.code}`;

  const matching = await canonicalMatch(env, body, canonicalZone, zoneIndex, validated, jobId);
  const matchedIds = matching.matches.map((item) => item.therapist_id);
  const status = matchedIds.length ? "Options Ready" : "Pending Coordination";

  const prebookingStub = coordinator(env, "MMS_COORDINATOR", prebookingId);
  const saved = await prebookingStub.savePrebooking(prebookingId, canonicalPayload, matchedIds, status, nowIso);

  if (!saved.created) {
    const dispatch = await readExistingDispatch(env, prebookingId);
    return json({
      ok: true,
      duplicate: true,
      prebooking: publicPrebooking(saved.record),
      service_zone: publicServiceZone(canonicalZone),
      dispatch,
    }, 200);
  }

  const lineUserHash = validated.line_user_id ? await sha256Hex(`line:${validated.line_user_id}`) : "";
  const compatibilityPayload = { ...validated, zone: canonicalZone.legacy_zone_label || LEGACY_SURROGATE };
  const fields = prebookingAirtableFields(compatibilityPayload, {
    prebooking_id: prebookingId,
    line_user_hash: lineUserHash,
    matched_therapist_ids: matchedIds,
    status,
    coordinator_key: coordinatorKey,
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (!canonicalZone.legacy_zone_label) delete fields.Zone;
  fields["Service Zone"] = [canonicalZone.record_id];
  fields["Payload JSON"] = JSON.stringify({
    prebooking_id: prebookingId,
    member_ref: validated.member_ref,
    recipient_gender: validated.recipient_gender,
    service_zone_code: canonicalZone.code,
    province_code: canonicalZone.province_code,
    service_date: validated.service_date,
    service_time: validated.service_time,
    duration_minutes: validated.duration_minutes,
    skills: validated.skills,
    requested_therapist_ids: validated.requested_therapist_ids,
  });

  const sync = await createAirtableRecordSafe(env, tableId(env, "PREBOOKINGS"), fields);
  const record = await prebookingStub.setPrebookingSync(prebookingId, {
    airtable_record_id: sync.record_id,
    sync_status: sync.status,
    status,
  }, new Date().toISOString());

  let dispatch = { state: "PENDING_COORDINATION", code: "PREBOOKING_STORAGE_PENDING" };
  if (sync.status === "synced") {
    dispatch = await createCanonicalDispatch(env, {
      prebookingId,
      jobId,
      prebookingRecordId: sync.record_id,
      payload: validated,
      canonicalZone,
      matching,
      zoneIndex,
    });
  }

  return json({
    ok: true,
    prebooking: publicPrebooking(record),
    matched_therapist_ids: matchedIds,
    service_zone: publicServiceZone(canonicalZone),
    dispatch,
    storage: { coordinator: "persisted", airtable: sync.status },
  }, sync.status === "synced" ? 201 : 202);
}

async function canonicalMatch(env, rawBody, canonicalZone, zoneIndex, prevalidated = null, rotationKey = "") {
  const legacyZone = canonicalZone.legacy_zone_label || LEGACY_SURROGATE;
  let validated;
  if (prevalidated) {
    validated = prevalidated;
  } else {
    const matchBody = {
      idempotency_key: "mms-canonical-match-preview",
      member_ref: "mms-match-preview",
      recipient_gender: rawBody.recipient_gender,
      zone: legacyZone,
      service_date: "2099-01-01",
      service_time: "12:00",
      duration_minutes: 90,
      skills: rawBody.skills,
      requested_therapist_ids: [],
      note: "",
      language: rawBody.language || "th",
    };
    validated = prebookingPayload(matchBody);
  }

  const records = await airtableListAll(env, tableId(env, "THERAPISTS"));
  const exactRecords = records
    .filter(isBookingTherapistEligible)
    .filter((record) => therapistCoversCanonicalZone(record, canonicalZone.code, zoneIndex))
    .map((record) => {
      const fields = record.fields || {};
      const isBaseZone = linkedServiceZoneCodes(fields["Base Service Zone"], zoneIndex).includes(canonicalZone.code);
      const isCoverageZone = linkedServiceZoneCodes(fields["Coverage Service Zones"], zoneIndex).includes(canonicalZone.code);
      return {
        ...record,
        fields: {
          ...fields,
          // Keep canonical base-vs-coverage priority in the compatibility view.
          // These values exist only in memory and are never persisted to Airtable.
          "Base Zone": isBaseZone ? legacyZone : "",
          "Coverage Zones": isCoverageZone ? [legacyZone] : [],
        },
      };
    });

  const core = matchTherapists(exactRecords, {
    recipient_gender: validated.recipient_gender,
    zone: legacyZone,
    skills: validated.skills,
    ...(rotationKey ? { rotation_key: rotationKey } : {}),
  });

  return {
    requires_manual_coordination: core.requires_manual_coordination,
    service_zone: publicServiceZone(canonicalZone),
    matches: core.matches.map((item) => ({
      therapist_id: item.therapist_id,
      display_name: item.display_name,
      verified_skills: item.verified_skills,
      availability_status: item.availability_status,
      public_photo_url: item.public_photo_url,
      matched_skills: item.matched_skills,
      match_score: item.match_score,
      service_zone_code: canonicalZone.code,
      service_zone_label: canonicalZone.safe_label_th || canonicalZone.label_th,
    })),
  };
}

function therapistCoversCanonicalZone(record, requestedCode, zoneIndex) {
  const fields = record?.fields || {};
  const base = linkedServiceZoneCodes(fields["Base Service Zone"], zoneIndex);
  const coverage = linkedServiceZoneCodes(fields["Coverage Service Zones"], zoneIndex);
  return base.includes(requestedCode) || coverage.includes(requestedCode);
}

async function createCanonicalDispatch(env, context) {
  const { prebookingId, jobId, payload, canonicalZone, matching, offerUntil } = context;
  requireDispatchConfig(env);

  if (matching.requires_manual_coordination) {
    return { state: "PENDING_COORDINATION", code: "MANUAL_COORDINATION_REQUIRED" };
  }

  const therapists = await airtableListAll(env, tableId(env, "THERAPISTS"));
  const accessById = new Map(therapists.map((record) => [
    clean(record.fields?.["Therapist ID"], 80),
    clean(selectName(record.fields?.["MY MMS Access"]), 40),
  ]));
  const candidates = matching.matches
    .filter((item) => item.availability_status === "Available")
    .filter((item) => accessById.get(item.therapist_id) === "Approved")
    .slice(0, DEFAULT_MAX_OFFERS);
  if (!candidates.length) return { state: "PENDING_COORDINATION", code: "NO_AVAILABLE_APPROVED_THERAPIST" };

  const existing = await findAirtableRecord(env, tableId(env, "JOBS"), "Job ID", jobId);
  if (existing) {
    const offers = await airtableListByFormula(env, tableId(env, "OFFERS"), `{Job ID}=${formulaString(jobId)}`, 20);
    return {
      state: clean(selectName(existing.fields?.["Job Status"]), 40).toUpperCase().replace(/ /g, "_") || "OFFERED",
      job_id: jobId,
      offered_count: offers.length,
      duplicate: true,
    };
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = offerUntil || now + DEFAULT_OFFER_TTL_MS;
  const serviceStartAt = `${payload.service_date}T${payload.service_time}:00+07:00`;
  if (!Number.isFinite(Date.parse(serviceStartAt))) return { state: "PENDING_COORDINATION", code: "SERVICE_TIME_INVALID" };
  const safeArea = canonicalZone.safe_label_th || canonicalZone.label_th;
  const serviceLabel = skillLabels(payload.skills).join(" · ") || "Male Massage";

  const matchingSnapshot = candidates.map((candidate, index) => ({
    therapist_id: candidate.therapist_id,
    rank: index + 1,
    matched_skills: candidate.matched_skills,
    match_score: candidate.match_score,
    availability_status: candidate.availability_status,
    service_zone_code: canonicalZone.code,
  }));

  await airtableCreate(env, tableId(env, "JOBS"), compact({
    "Job ID": jobId,
    "Prebooking ID": prebookingId,
    Service: serviceLabel,
    "Duration Minutes": payload.duration_minutes,
    "Service Start At": serviceStartAt,
    Zone: safeArea,
    "Safe Area Label": safeArea,
    "Service Zone": [canonicalZone.record_id],
    "Job Status": "Offered",
    "Matching Snapshot JSON": JSON.stringify(matchingSnapshot),
    "Internal Payload JSON": JSON.stringify({
      request_key: `auto:${prebookingId}`,
      member_ref: payload.member_ref || null,
      service_zone_code: canonicalZone.code,
    }),
    Version: 1,
    "Created At": nowIso,
    "Updated At": nowIso,
  }));

  const coordinatorOffers = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    const offerId = await deterministicId("mmsoffer", `${jobId}:${candidate.therapist_id}`);
    const safePayload = {
      job_id: jobId,
      service_label: serviceLabel,
      duration_minutes: payload.duration_minutes,
      service_start_at: serviceStartAt,
      area_label: safeArea,
      service_zone_code: canonicalZone.code,
      payout_thb: null,
      expires_at: new Date(expiresAt).toISOString(),
    };
    await airtableCreate(env, tableId(env, "OFFERS"), compact({
      "Offer ID": offerId,
      "Job ID": jobId,
      "Therapist ID": candidate.therapist_id,
      "Offer Status": "Offered",
      "Offered At": nowIso,
      "Expires At": new Date(expiresAt).toISOString(),
      "Match Rank": index + 1,
      "Safe Area Label": safeArea,
      "Safe Payload JSON": JSON.stringify(safePayload),
      Version: 1,
      "Created At": nowIso,
      "Updated At": nowIso,
    }));
    coordinatorOffers.push({ therapist_id: candidate.therapist_id, offer_id: offerId, expires_at: expiresAt });
  }

  await coordinator(env, "MMS_DISPATCH_COORDINATOR", jobId).initialize(jobId, coordinatorOffers, now);
  return {
    state: "OFFERED",
    job_id: jobId,
    offered_count: coordinatorOffers.length,
    expires_at: new Date(expiresAt).toISOString(),
    duplicate: false,
  };
}

const OFFER_PATH_RE = /^\/internal\/mms\/admin\/prebookings\/(mmspre_[a-f0-9]{24})\/offer$/;
const OWNER_OFFER_TTL_MS = 2 * 60 * 60 * 1000;

/**
 * Owner sends a waiting booking to one chosen Therapist. Automatic matching only runs once, when the customer
 * books, so a booking made before anyone was ready would otherwise wait forever.
 */
export async function maybeHandlePrebookingOffer(request, env = {}) {
  const url = new URL(request.url), match = OFFER_PATH_RE.exec(url.pathname);
  if (!match) return null;
  if (url.hostname.toLowerCase() !== String(env.MMS_INTERNAL_HOST || "mms.internal").toLowerCase()) return json({ ok: false, error: { code: "NOT_FOUND" } }, 404);
  if (!["GET", "POST"].includes(request.method)) return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  try {
    requireDispatchConfig(env);
    const context = await offerContext(env, match[1]);
    if (request.method === "GET") return json({ ok: true, data: offerView(context) });
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !/^mmst_[a-f0-9]{24}$/.test(body.therapist_id || "")) offerError(400, "OFFER_INVALID");
    return json({ ok: true, data: await sendOffer(env, context, body.therapist_id) });
  } catch (error) {
    return json({ ok: false, error: { code: error?.offer ? error.message : "OFFER_UNAVAILABLE" } }, error?.offer ? error.status : 503);
  }
}

async function offerContext(env, prebookingId) {
  const record = await findAirtableRecord(env, tableId(env, "PREBOOKINGS"), "Prebooking ID", prebookingId);
  if (!record) offerError(404, "PREBOOKING_NOT_FOUND");
  const f = record.fields || {};
  let stored = {};
  try { stored = JSON.parse(f["Payload JSON"] || "{}") || {}; } catch { /* handled as a missing area below */ }
  const zoneIndex = await loadMmsServiceZoneIndex(env), zone = zoneIndex.byCode.get(String(stored.service_zone_code || ""));
  const booking = {
    id: prebookingId, status: clean(selectName(f.Status), 60), gender: clean(selectName(f["Recipient Gender"]), 80),
    skills: Array.isArray(f["Selected Skills"]) ? f["Selected Skills"].map(selectName) : [],
    date: clean(f["Service Date"], 10), time: clean(f["Service Time"], 5), minutes: Number(f["Duration Minutes"]) || 0,
    member: clean(f["Member Ref"], 120), requested: Array.isArray(stored.requested_therapist_ids) ? stored.requested_therapist_ids : [],
  };
  booking.startsAt = Date.parse(`${booking.date}T${booking.time}:00+07:00`);
  const jobId = await deterministicId("mmsjob", prebookingId);
  const [therapists, job, offers] = await Promise.all([
    airtableListAll(env, tableId(env, "THERAPISTS")),
    findAirtableRecord(env, tableId(env, "JOBS"), "Job ID", jobId),
    airtableListByFormula(env, tableId(env, "OFFERS"), `{Job ID}=${formulaString(jobId)}`, 20),
  ]);
  const snapshot = job ? await coordinator(env, "MMS_DISPATCH_COORDINATOR", jobId).snapshot(jobId) : null;
  return { booking, zone, zoneIndex, therapists, jobId, job, offers, holder: snapshot?.job?.winner_therapist_id || "", jobState: snapshot?.job?.state || "", live: snapshot?.offers || [] };
}

function offerBlocker({ booking, zone, holder, jobState }) {
  if (["Cancelled", "Expired"].includes(booking.status) || jobState === "CANCELLED") return "BOOKING_CLOSED";
  if (holder) return "JOB_ALREADY_TAKEN";
  if (!Number.isFinite(booking.startsAt)) return "BOOKING_TIME_INVALID";
  if (booking.startsAt <= Date.now()) return "BOOKING_DATE_PASSED";
  return zone?.record_id ? null : "BOOKING_AREA_MISSING";
}

/** Why this person cannot take this booking, in the order the owner would fix it. Empty means they can. */
function misfits(record, { booking, zone, zoneIndex }) {
  const reasons = [];
  if (!isBookingTherapistEligible(record)) reasons.push("NOT_READY");
  if (!zone || !therapistCoversCanonicalZone(record, zone.code, zoneIndex)) reasons.push("AREA");
  const legacyZone = zone?.legacy_zone_label || LEGACY_SURROGATE;
  const view = { ...record, fields: { ...record.fields, Status: "Active", "Matching Enabled": true, "Manual Review Only": false, "Base Zone": legacyZone } };
  const fits = (gender) => { try { return matchTherapists([view], { recipient_gender: gender, zone: legacyZone, skills: booking.skills }).matches.length > 0; } catch { return false; } };
  if (!booking.skills.length || !(fits("ผู้ชาย") || fits("ผู้หญิง"))) reasons.push("SERVICE");
  // Other audiences have always been arranged by hand, so there the owner's choice decides.
  else if (["ผู้ชาย", "ผู้หญิง"].includes(booking.gender) && !fits(booking.gender)) reasons.push("CUSTOMER_GENDER");
  return reasons;
}

function offerView(context) {
  const { booking, zone, therapists, holder, live } = context, now = Date.now();
  const people = therapists.filter((r) => clean(selectName(r.fields?.Status), 40) !== "Rejected" && clean(selectName(r.fields?.["MY MMS Access"]), 40) !== "Revoked").map((record) => {
    const id = clean(record.fields?.["Therapist ID"], 80), offer = live.find((item) => item.therapist_id === id);
    const status = String(offer?.status || "").toUpperCase(), open = status === "OFFERED" && Number(new Date(offer.expires_at)) > now;
    const reasons = misfits(record, context);
    return { therapist_id: id, display_name: clean(record.fields?.["Display Name"], 120), can_offer: !reasons.length, reasons, requested: booking.requested.includes(id),
      offer: offer ? { state: open ? "WAITING" : status === "OFFERED" ? "EXPIRED" : status, expires_at: new Date(offer.expires_at).toISOString() } : null };
  });
  return {
    prebooking_id: booking.id, area_label: zone?.label_th || "", province_label: zone?.province_label_th || "", blocker: offerBlocker(context),
    taken_by: holder ? people.find((p) => p.therapist_id === holder)?.display_name || "Therapist" : null,
    therapists: people.sort((a, b) => Number(b.can_offer) - Number(a.can_offer) || Number(b.requested) - Number(a.requested) || a.reasons.length - b.reasons.length),
  };
}

async function sendOffer(env, context, therapistId) {
  const blocker = offerBlocker(context);
  if (blocker) offerError(409, blocker);
  const record = context.therapists.find((r) => clean(r.fields?.["Therapist ID"], 80) === therapistId);
  if (!record) offerError(404, "THERAPIST_NOT_FOUND");
  if (misfits(record, context).length) offerError(409, "THERAPIST_DOES_NOT_FIT");
  const { booking, zone, jobId } = context, now = Date.now(), offerUntil = Math.min(now + OWNER_OFFER_TTL_MS, booking.startsAt);
  const candidate = { therapist_id: therapistId, availability_status: "Available", matched_skills: booking.skills, match_score: booking.skills.length };
  const payload = { service_date: booking.date, service_time: booking.time, duration_minutes: booking.minutes, skills: booking.skills, member_ref: booking.member };
  if (!context.job) await createCanonicalDispatch(env, { prebookingId: booking.id, jobId, payload, canonicalZone: zone, matching: { requires_manual_coordination: false, matches: [candidate] }, offerUntil });
  const offerId = await deterministicId("mmsoffer", `${jobId}:${therapistId}`), iso = new Date(now).toISOString(), until = new Date(offerUntil).toISOString();
  const result = await coordinator(env, "MMS_DISPATCH_COORDINATOR", jobId).offerTo(jobId, { therapist_id: therapistId, offer_id: offerId, expires_at: offerUntil }, now);
  if (!result?.offered) offerError(409, "JOB_ALREADY_TAKEN");
  if (context.job) {
    const existing = context.offers.find((item) => item.fields?.["Offer ID"] === offerId);
    const area = zone.safe_label_th || zone.label_th;
    const fields = { "Offer Status": "Offered", "Offered At": iso, "Expires At": until, "Responded At": null, "Updated At": iso,
      "Safe Payload JSON": JSON.stringify({ job_id: jobId, service_label: skillLabels(booking.skills).join(" · ") || "Male Massage", duration_minutes: booking.minutes, service_start_at: `${booking.date}T${booking.time}:00+07:00`, area_label: area, service_zone_code: zone.code, payout_thb: null, expires_at: until }) };
    if (existing) await airtablePatch(env, tableId(env, "OFFERS"), existing.id, fields);
    else await airtableCreate(env, tableId(env, "OFFERS"), { ...fields, "Offer ID": offerId, "Job ID": jobId, "Therapist ID": therapistId, "Match Rank": 1, "Safe Area Label": area, Version: 1, "Created At": iso });
  }
  return { sent: true, therapist_id: therapistId, display_name: clean(record.fields?.["Display Name"], 120), expires_at: until };
}

function offerError(status, code) { throw Object.assign(new Error(code), { status, offer: true }); }

async function readExistingDispatch(env, prebookingId) {
  try {
    const jobId = await deterministicId("mmsjob", prebookingId);
    const existing = await findAirtableRecord(env, tableId(env, "JOBS"), "Job ID", jobId);
    if (!existing) return { state: "PENDING_COORDINATION" };
    const offers = await airtableListByFormula(env, tableId(env, "OFFERS"), `{Job ID}=${formulaString(jobId)}`, 20);
    return {
      state: clean(selectName(existing.fields?.["Job Status"]), 40).toUpperCase().replace(/ /g, "_") || "OFFERED",
      job_id: jobId,
      offered_count: offers.length,
      duplicate: true,
    };
  } catch {
    return { state: "PENDING_COORDINATION" };
  }
}

function publicServiceZone(zone) {
  return {
    code: zone.code,
    province_code: zone.province_code,
    province_label_th: zone.province_label_th,
    label_th: zone.label_th,
    safe_label_th: zone.safe_label_th || zone.label_th,
  };
}

function publicPrebooking(record) {
  return {
    prebooking_id: clean(record?.prebooking_id, 80),
    status: clean(record?.status, 80),
    sync_status: clean(record?.sync_status, 80),
    created_at: record?.created_at || null,
    updated_at: record?.updated_at || null,
  };
}

function skillLabels(codes) {
  const byCode = new Map((catalog().skills || []).map((item) => [item.code, item.label]));
  return (Array.isArray(codes) ? codes : []).map((code) => byCode.get(code) || code).filter(Boolean);
}

function coordinator(env, bindingName, key) {
  const binding = env[bindingName];
  if (!binding?.get || !binding?.idFromName) throw runtimeError(503, `${bindingName}_NOT_CONFIGURED`);
  return binding.get(binding.idFromName(key));
}

async function airtableListAll(env, table) {
  requireAirtable(env);
  const records = [];
  let offset = "";
  for (let page = 0; page < 5; page += 1) {
    const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
    url.searchParams.set("pageSize", "100");
    if (offset) url.searchParams.set("offset", offset);
    const payload = await airtableFetch(url, { method: "GET" }, env);
    records.push(...(Array.isArray(payload.records) ? payload.records : []));
    offset = clean(payload.offset, 240);
    if (!offset) break;
  }
  return records;
}

async function airtableListByFormula(env, table, formula, maxRecords = 100) {
  requireAirtable(env);
  const url = new URL(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  url.searchParams.set("pageSize", String(Math.min(100, maxRecords)));
  url.searchParams.set("maxRecords", String(maxRecords));
  url.searchParams.set("filterByFormula", formula);
  const payload = await airtableFetch(url, { method: "GET" }, env);
  return Array.isArray(payload.records) ? payload.records : [];
}

async function findAirtableRecord(env, table, field, value) {
  const records = await airtableListByFormula(env, table, `{${field}}=${formulaString(value)}`, 2);
  if (records.length > 1) throw runtimeError(503, "CANONICAL_ID_CONFLICT");
  return records[0] || null;
}

async function airtableCreate(env, table, fields) {
  const url = `${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`;
  return airtableFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields, typecast: false }),
  }, env);
}

async function createAirtableRecordSafe(env, table, fields) {
  if (!clean(env.AIRTABLE_API_TOKEN, 500)) return { status: "pending_airtable_secret", record_id: "" };
  try {
    const record = await airtableCreate(env, table, fields);
    return { status: "synced", record_id: clean(record?.id, 80) };
  } catch (error) {
    console.error(JSON.stringify({ event: "mms_canonical_zone_prebooking_sync_failed", code: error?.code || error?.message || "AIRTABLE_ERROR" }));
    return { status: "pending_airtable_retry", record_id: "" };
  }
}

async function airtablePatch(env, table, recordId, fields) {
  return airtableFetch(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}/${encodeURIComponent(recordId)}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields, typecast: false }),
  }, env);
}

async function airtableFetch(url, init, env) {
  requireAirtable(env);
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${env.AIRTABLE_API_TOKEN}`, ...(init.headers || {}) },
    });
  } catch {
    throw runtimeError(503, "AIRTABLE_UNAVAILABLE");
  }
  if (!response.ok) throw runtimeError(503, `AIRTABLE_${response.status}`);
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object") throw runtimeError(503, "AIRTABLE_INVALID_RESPONSE");
  return payload;
}

function tableId(env, suffix) {
  const value = clean(env[`AIRTABLE_${suffix}_TABLE_ID`], 80);
  if (!/^tbl[A-Za-z0-9]{14}$/.test(value)) throw runtimeError(503, `AIRTABLE_${suffix}_TABLE_INVALID`);
  return value;
}

function requireDispatchConfig(env) {
  requireAirtable(env);
  tableId(env, "JOBS");
  tableId(env, "OFFERS");
  if (!env.MMS_DISPATCH_COORDINATOR?.get || !env.MMS_DISPATCH_COORDINATOR?.idFromName) throw runtimeError(503, "DISPATCH_COORDINATOR_NOT_CONFIGURED");
}

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_BASE_ID, 80) || !clean(env.AIRTABLE_API_TOKEN, 500)) throw runtimeError(503, "AIRTABLE_NOT_CONFIGURED");
}

function requireInternalHost(request, env) {
  const expected = clean(env.MMS_INTERNAL_HOST || INTERNAL_HOST, 160).toLowerCase();
  if (new URL(request.url).hostname.toLowerCase() !== expected) throw runtimeError(404, "NOT_FOUND");
}

async function readJsonClone(request) {
  const clone = request.clone();
  const type = clean(clone.headers.get("content-type"), 120).toLowerCase();
  if (type && !type.startsWith("application/json")) throw runtimeError(415, "JSON_REQUIRED");
  const text = await clone.text();
  if (text.length > 64 * 1024) throw runtimeError(413, "JSON_TOO_LARGE");
  try {
    const value = JSON.parse(text || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    return value;
  } catch {
    throw runtimeError(400, "INVALID_JSON");
  }
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function deterministicId(prefix, input) {
  return `${prefix}_${(await sha256Hex(input)).slice(0, 24)}`;
}

function formulaString(value) {
  return `'${String(value || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

function compact(value) {
  return Object.fromEntries(Object.entries(value || {}).filter(([, item]) => item !== undefined && item !== null && item !== ""));
}

function selectName(value) {
  return value && typeof value === "object" && typeof value.name === "string" ? value.name : value;
}

function clean(value, max = 500) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizePath(value) {
  const path = String(value || "/").replace(/\/{2,}/g, "/");
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

class CanonicalZoneRuntimeError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function runtimeError(status, code) {
  return new CanonicalZoneRuntimeError(status, code);
}

export function canonicalZoneErrorResponse(error) {
  const status = Number(error?.status) || 503;
  const code = clean(error?.code || error?.message, 120) || "CANONICAL_ZONE_UNAVAILABLE";
  return json({ ok: false, error: { code } }, status);
}

export const canonicalZoneBookingContract = Object.freeze({
  transport_field: "zone",
  canonical_code_pattern: CANONICAL_ZONE_RE.source,
  legacy_fallback: "legacy values continue through index.js",
  exact_authority: "linked Base Service Zone / Coverage Service Zones",
  provinces: Object.freeze(["BKK", "NBI", "PTE", "SPK", "SKN", "NPT"]),
});
