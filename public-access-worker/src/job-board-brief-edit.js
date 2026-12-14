// Scoped amendment of an existing public-facing Job Board brief.
// Does not create a new listing, short link, applicant, Model or payment.
const EDITABLE_TEXT = Object.freeze({
  title: 160, listing_description: 1000, date: 80, time: 80,
  duration: 80, area: 120, venue_name: 160, compensation: 120,
  safe_customer_description: 500, required_appearance_profile: 600,
  owner_note: 1200,
});
const PUBLIC_COPY = new Set(["title", "listing_description", "safe_customer_description", "required_appearance_profile"]);
const COUNTS = new Set(["customer_count", "media_count"]);
const GENDERS = new Set(["male", "female", "couple", "mixed", "unspecified"]);
export const JOB_BRIEF_FIELDS = Object.freeze([...Object.keys(EDITABLE_TEXT), ...COUNTS, "customer_gender"]);

function fail(code) { throw Object.assign(new Error(code), { status: 400 }); }
function oneLine(value, limit) {
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)) fail("job_brief_field_invalid");
  return value.trim();
}
function multipleLines(value, limit) {
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(value)) fail("job_brief_field_invalid");
  return value.trim().replace(/\r\n/g, "\n");
}
function currentValue(job, key) {
  if (key === "owner_note") return job.protected?.owner_note || "";
  if (key === "media_count") return job.public?.media_requirements?.count ?? 8;
  return job.public?.[key] ?? "";
}
function integer(value, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max || value === "") fail("job_brief_count_invalid");
  return n;
}
export function validateBriefAmendment(job, body, sanitizePublicText, ownerHash) {
  if (!job || job.schema !== "mmd_public_job_board_v2.job" || !job.public || !job.protected) fail("job_brief_record_invalid");
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(k => !["expected_updated_at", "reviewed_public_copy", "fields"].includes(k))) fail("job_brief_payload_invalid");
  if (body.reviewed_public_copy !== true) fail("job_brief_review_required");
  if (!body.fields || typeof body.fields !== "object" || Array.isArray(body.fields)) fail("job_brief_fields_required");
  const keys = Object.keys(body.fields);
  if (keys.length === 0 || keys.length > JOB_BRIEF_FIELDS.length || keys.some(key => !JOB_BRIEF_FIELDS.includes(key))) fail("job_brief_field_invalid");
  if (typeof sanitizePublicText !== "function" || typeof ownerHash !== "string" || !/^[a-f0-9]{64}$/.test(ownerHash)) fail("job_brief_authority_unavailable");

  const afterPublic = {...job.public}, afterProtected = {...job.protected};
  const changed = [];
  for (const key of keys) {
    let value = body.fields[key];
    if (key === "customer_count") value = integer(value, 1, 20);
    else if (key === "media_count") value = integer(value, 1, 8);
    else if (key === "customer_gender") {
      if (typeof value !== "string" || !GENDERS.has(value)) fail("job_brief_field_invalid");
    } else if (key === "owner_note" || key === "listing_description" ||
               key === "required_appearance_profile" || key === "safe_customer_description") {
      value = multipleLines(value, EDITABLE_TEXT[key]);
    } else value = oneLine(value, EDITABLE_TEXT[key]);
    if (key === "title" && !value) fail("job_brief_title_required");
    if (PUBLIC_COPY.has(key)) {
      const clean = sanitizePublicText(value, EDITABLE_TEXT[key]);
      // Do not silently publish a distorted brief if it contained private contact data.
      if (clean !== value) fail("job_brief_public_contact_prohibited");
    }
    if (currentValue(job, key) === value) continue;
    changed.push(key);
    if (key === "owner_note") afterProtected.owner_note = value;
    else if (key === "media_count") afterPublic.media_requirements = {...job.public.media_requirements, count: value};
    else afterPublic[key] = value;
  }
  if (changed.length === 0) return {changed: false, job};
  const previous = Number.isSafeInteger(job.public.brief_revision) && job.public.brief_revision > 0 ? job.public.brief_revision : 1;
  if (previous >= 100000) fail("job_brief_revision_limit");
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(job.updated_at || "") + 1 || 0)).toISOString();
  afterPublic.brief_revision = previous + 1;
  afterProtected.brief_history = [...(Array.isArray(job.protected.brief_history) ? job.protected.brief_history : []),
    {revision: previous + 1, edited_at: updatedAt, changed_fields: changed, editor_scope_hash: ownerHash}].slice(-30);
  // Keep source_brief as original evidence, not a mutable browser-facing authority.
  const updated = {...job, public: afterPublic, protected: afterProtected, updated_at: updatedAt};
  return {changed: true, fields: changed, job: updated};
}
