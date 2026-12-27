import { ADMIN_BROADCAST_READ_PREFIX, handleAdminBroadcastRead } from './job-board-owner-publish.js';

const reference = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const reviewable = new Set(['candidate_pending_owner', 'owner_approved', 'bound_after_owner_review', 'new_candidate']);
// #3609 submitted this explicitly labelled synthetic upload to a real EN listing.
// Preserve its owner-board evidence, but never present it as a customer candidate.
const excludedCustomerCuration = new Set(['JOB-20261214-4B0C9E512589:APP-20261214-B45593E69F93']);
// A saved explicit profile-sharing consent remains eligible for owner curation.
// Closed listings are a search option, not a new applicant-consent or approval requirement.
const profileNumber = (value, min, max) => Number.isInteger(value) && value >= min && value <= max ? value : null;
const normalizeArea = value => String(value || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

function bangkokTime(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d\+07:00$/.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  const local = new Date(ms + 7 * 3600000).toISOString().slice(0, 16);
  return local === value.slice(0, 16) ? ms : null;
}

// #3298's intake normalizes newlines to spaces. Optional trailing notes are
// indistinguishable from a multiword area. Only a whole-field area match is scored.
export function sourcingBrief(payload) {
  const model = payload.model;
  if (payload.request_type !== 'your_request' || payload.status === 'closed' ||
      model?.display_name !== 'หาโมเดลใหม่ตามสเปก' || !['public', 'private'].includes(model.audience)) return null;
  const reason = String(model.reason || '').replace(/\s+/g, ' ').trim();
  const match = /^คำขอหาโมเดลใหม่ สเปก (.+) งบรวม ([\d,]+) บาท วันเวลา (\d{4}-\d\d-\d\d) (\d\d:\d\d) \(Asia\/Bangkok\) ย่าน (.+)$/.exec(reason);
  if (!match) return null;
  const [, spec, amount, date, time, area] = match;
  const budget = Number(amount.replaceAll(',', ''));
  const start = date + 'T' + time + '+07:00';
  if (!Number.isSafeInteger(budget) || budget <= 0 || bangkokTime(start) === null) return null;
  return { spec, budget, start, area };
}

export function matchApplication(row, jobId, brief, { historical = false } = {}) {
  const profile = row?.applicant;
  if (row?.job_id !== jobId || !reference.test(row.application_ref || '') ||
      excludedCustomerCuration.has(jobId + ':' + row.application_ref) ||
      row.owner_screening?.excluded === true || row.application_kind === 'direct_contact' || String(row.application_ref).startsWith('APP-CONTACT-') ||
      row.submission_status !== 'submitted' || !reviewable.has(row.workflow_status) ||
      profile?.share_profile_consent !== true) return null;
  const ready = bangkokTime(profile.available_at);
  if (!historical && ready !== null && ready > bangkokTime(brief.start)) return null;
  const sameArea = normalizeArea(brief.area) === normalizeArea(profile.area);
  const uploads = Array.isArray(row.uploads) ? row.uploads : [];
  const presentationPhotoSlots = Array.from({ length: 8 }, (_, index) => index + 1).filter(slot => {
    const upload = uploads.find(item => item?.slot === slot);
    return ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].includes(upload?.content_type) && /^[a-f0-9]{64}$/.test(upload?.sha256 || '');
  });
  const heicSlots = presentationPhotoSlots.filter(slot => ['image/heic', 'image/heif'].includes(uploads.find(item => item?.slot === slot)?.content_type));
  return {
    application_ref: row.application_ref,
    nickname: profile.nickname || '',
    age: profileNumber(profile.age, 18, 100),
    height_cm: profileNumber(profile.height_cm, 120, 230),
    weight_kg: profileNumber(profile.weight_kg, 35, 250),
    historical,
    work_scope: profile.work_scope || '',
    ...(typeof profile.customer_message === 'string' && profile.customer_message.trim()
      ? { customer_message: profile.customer_message } : {}),
    area: profile.area || '',
    available_at: ready === null ? null : profile.available_at,
    area_matches: sameArea,
    presentation_photo_slots: presentationPhotoSlots,
    ...(heicSlots.length ? { presentation_heic_slots: heicSlots } : {}),
    media_slots: [...new Set(uploads
      .map(upload => upload?.slot).filter(slot => Number.isInteger(slot) && slot >= 1 && slot <= 10))],
    // Known readiness first, then exact area within each readiness group.
    rank: historical ? 0 : (ready !== null ? 2 : 0) + Number(sameArea),
  };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store, private' } });
}

export async function readApplicantMatches(request, env, actor, item) {
  const url = new URL(request.url);
  const jobId = url.searchParams.get('job');
  const cursor = url.searchParams.get('cursor') || '';
  const includeClosed = url.searchParams.get('include_closed') === '1';
  if (!reference.test(jobId || '') || cursor.length > 2048) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
  const target = new URL(ADMIN_BROADCAST_READ_PREFIX + '/' + jobId + '/candidates', url.origin);
  target.searchParams.set('page', '1');
  if (cursor) target.searchParams.set('cursor', cursor);
  const response = await handleAdminBroadcastRead(new Request(target), env, actor);
  if (!response.ok) return json({ ok: false, error: 'RECRUITMENT_READ_FAILED' }, response.status);
  const { job, candidates, next_cursor } = await response.json();
  const historical = includeClosed && job?.status === 'closed';
  const supported = job?.public?.listing_kind === 'recruitment' ||
    job?.public?.world === 'public' && job.public.listing_kind === 'job';
  if (job?.id !== jobId || (job.status !== 'published' && !historical) || !supported ||
      job.public.world !== item.audience) return json({ ok: false, error: 'RECRUITMENT_UNAVAILABLE' }, 409);
  if (!Array.isArray(candidates) || !(next_cursor === null || typeof next_cursor === 'string' && next_cursor)) {
    return json({ ok: false, error: 'RECRUITMENT_PAGE_UNAVAILABLE' }, 503);
  }
  const matches = candidates.map(row => matchApplication(row, jobId, item.sourcing, { historical })).filter(Boolean);
  return json({ ok: true, matches, next_cursor });
}
