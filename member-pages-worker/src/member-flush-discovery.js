import { readEntitlementSnapshot } from '../../auth-worker/src/my-mmd-runtime-index.js';
import { allowedCustomerModelFolders, inferCustomerModelFolder } from '../../sigil-booking-worker/src/customer-search-policy.js';
import { visibilityRequirements } from '../../sigil-booking-worker/src/customer-discovery-policy.js';
import { sanitizeModelForBooking } from '../../sigil-booking-worker/src/index.js';
import { assertPrivateObject, mediaRequest, privateBucket, readMediaByRecord } from '../../shared/private-media.mjs';
import { CURATED_FLUSH_CATEGORIES, FLUSH_MAIN_PHOTO_CATEGORIES, resolveApprovedFlushMainPhoto } from '../../r5/flush/curated-hosted-staging-overlay/flush-main-photo-approved.mjs';
const CURATED_DISPLAY_CATEGORIES = Object.freeze(['standard', ...CURATED_FLUSH_CATEGORIES]);
import { readMemberAppSession } from './member-app-api-runtime.js';
import { verifyBookingMemberBinding } from './booking-member-binding.js';
import { buildVisibilityViewer } from './model-discovery-viewer.js';
import { MEMBER_FLUSH_DISCOVERY_BASE as BASE, isMemberFlushDiscoveryRequest } from './member-flush-discovery-route.js';
export { isMemberFlushDiscoveryRequest } from './member-flush-discovery-route.js';

const PREFIX = 'new-model-production/v1/';
const RELEASES = PREFIX + 'main-photo-releases/';
const RECORD = /^rec[A-Za-z0-9]{14,24}$/;
const RUN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const DENIED = new Set(['blocked', 'suspended', 'revoked', 'pending_review', 'under_review']);
const CAPABILITIES = new Set(['public_member', 'elite', 'red_card', 'private_standard', 'private_premium', 'vip', 'svip', 'black_card']);
const HEADERS = Object.freeze({
  'cache-control': 'private, no-store', 'cdn-cache-control': 'no-store',
  'cloudflare-cdn-cache-control': 'no-store', vary: 'Cookie',
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
});
const normal = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const json = (body, status = 200) => Response.json(body, { status, headers: HEADERS });
const failure = (code, status) => Object.assign(new Error(code), { code, status });
const text = (value, limit) => typeof value === 'string' && value.trim().length <= limit
  && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : '';

// Read-only projection of the persisted Flush approval/release chain. Owner
// gallery data, staged files and ordinary public photos are never fallbacks.
export async function handleMemberFlushDiscovery(request, env, deps = {}) {
  const url = new URL(request.url);
  if (!isMemberFlushDiscoveryRequest(request)) return json({ ok: false, error: 'not_found' }, 404);
  if (request.method !== 'GET') return json({ ok: false, error: 'method_not_allowed' }, 405);
  if (!['https://mmdbkk.com', 'https://www.mmdbkk.com'].includes(url.origin)
    || request.headers.get('origin') && request.headers.get('origin') !== url.origin
    || request.headers.get('sec-fetch-site') === 'cross-site') {
    return json({ ok: false, error: 'same_origin_required' }, 403);
  }
  const scope = url.searchParams.get('scope') || 'public';
  if (url.searchParams.getAll('scope').length > 1 || !['public', 'private'].includes(scope)
    || [...url.searchParams.keys()].some(key => key !== 'scope')) {
    return json({ ok: false, error: 'request_invalid' }, 400);
  }
  const tail = url.pathname.slice(BASE.length);
  const match = /^\/(rec[A-Za-z0-9]{14,24})(\/photo)?$/.exec(tail);
  if (tail && !match) return json({ ok: false, error: 'not_found' }, 404);
  try {
    const access = await readAccess(request, env, scope, deps);
    if (!access.folders.length) return match
      ? json({ ok: false, error: 'profile_unavailable' }, 404)
      : json({ ok: true, scope, items: [] });
    if (!match) {
      const ids = await releaseIds(env, access.folders);
      const items = [];
      // Bound work as well as output. The index orders the latest releases;
      // every returned item must independently pass the complete proof below.
      for (const id of ids.slice(0, 50)) {
        const photo = await loadProof(env, scope, id, access, deps);
        if (photo) items.push(photo.item);
        if (items.length === 9) break;
      }
      if (scope === 'public' && items.length < 9) {
        const extra = await shortlistItems(env, access, deps);
        for (const row of extra) {
          if (!ids.includes(row.id) && !await privateBucket(env).head(RELEASES + row.id)) items.push(shortlistItem(row));
          if (items.length === 9) break;
        }
      }
      return json({ ok: true, scope, items });
    }
    if (scope === 'public' && env.APPROVED_SHORTLIST && !(await privateBucket(env).head(RELEASES + match[1]))) {
      return await shortlistDetail(request, env, access, deps, match[1], !!match[2]);
    }
    const photo = await loadProof(env, scope, match[1], access, deps);
    if (!photo) return json({ ok: false, error: 'profile_unavailable' }, 404);
    if (!match[2]) return json({ ok: true, scope, item: { ...photo.item, ...photo.profile } });

    const bytes = await checkedBytes(env, photo);
    if (!bytes) return json({ ok: false, error: 'photo_unavailable' }, 404);
    // Re-read session, entitlement, Model visibility, release, review, asset and
    // object after reading bytes. A withdrawn/replaced proof cannot serve them.
    const currentAccess = await readAccess(request, env, scope, deps);
    if (currentAccess.identity !== access.identity) return json({ ok: false, error: 'photo_unavailable' }, 404);
    const current = await loadProof(env, scope, match[1], currentAccess, deps);
    if (!current || current.pin !== photo.pin) return json({ ok: false, error: 'photo_unavailable' }, 404);
    return new Response(bytes, { headers: {
      ...HEADERS, 'content-type': photo.object.contentType,
      'content-length': String(bytes.byteLength), 'content-disposition': 'inline',
    } });
  } catch (error) {
    const known = ['session_required', 'member_link_pending', 'member_unavailable', 'member_status_unavailable', 'discovery_unavailable'];
    return json({ ok: false, error: known.includes(error?.code) ? error.code : 'discovery_unavailable' },
      known.includes(error?.code) ? error.status : 503);
  }
}

async function readAccess(request, env, scope, deps) {
  const session = await (deps.readSession || readMemberAppSession)(request, env, { throwOnUnavailable: true });
  if (!session?.lineUserId) throw failure('session_required', 401);
  // A verified LINE session without a current member link must not be sent back
  // to verification: signing in again cannot change the result and loops.
  if (!session.memberId || session.memberExists !== true || session.readGraceOnly === true) {
    throw failure('member_link_pending', 409);
  }
  const profile = session.memberProfile || {};
  if ([profile.status, profile.membership_status, profile.customer_360?.member?.membership_status].some(value => DENIED.has(normal(value)))) {
    throw failure('member_unavailable', 403);
  }
  const entitlement = await (deps.readEntitlement || readEntitlementSnapshot)(env, { line_user_id: session.lineUserId });
  if (entitlement?.source_status !== 'verified' || entitlement.fail_closed !== true) throw failure('member_status_unavailable', 503);
  if (entitlement.member_blocked === true || !entitlement.capability_state?.active?.some(value => CAPABILITIES.has(value))) {
    throw failure('member_unavailable', 403);
  }
  const binding = await (deps.verifyBinding || verifyBookingMemberBinding)(env, session.lineUserId, session.memberId, { includeContactFields: true, curatedRead: scope === 'public' });
  if (!binding?.ok) throw failure(binding?.status === 403 ? 'member_unavailable' : 'member_status_unavailable', binding?.status === 403 ? 403 : 503);
  if (binding.memberId !== session.memberId) throw failure('member_unavailable', 403);
  const currentMember = binding.contactFields || {};
  if (['Membership Status', 'membership_status', 'member_lifecycle_status', 'status', 'Verification Status']
    .some(key => DENIED.has(normal(currentMember[key])))) throw failure('member_unavailable', 403);
  return {
    identity: JSON.stringify([session.lineUserId, session.memberId]),
    session, binding,
    folders: scope === 'public' ? CURATED_DISPLAY_CATEGORIES : allowedCustomerModelFolders(entitlement),
  };
}

async function eligible(env, scope, model, access, deps) {
  const viewer = await (deps.buildViewer || buildVisibilityViewer)(env, access.session, access.binding, visibilityRequirements([model]));
  if (!HASH.test(viewer?.memberRef || '')) throw failure('discovery_unavailable', 503);
  // Use the existing discovery projection, including protected/excluded Models,
  // audience/contact blocks and current folder policy. Booking's separate
  // Premium-only submit capability must not redefine Standard read access.
  const visible = sanitizeModelForBooking(model, { scope, privateAllowed: scope === 'private' && access.folders.length > 0,
    allowedFolders: access.folders, viewerRef: viewer, env });
  return visible?.model_id === model.id && visible.scope === scope;
}

async function readJson(bucket, key, limit = 64 * 1024) {
  const object = await bucket.get(key);
  if (!object) return null;
  if (!Number.isSafeInteger(object.size) || object.size < 2 || object.size > limit) {
    await object.body?.cancel?.();
    return null;
  }
  const raw = await object.text();
  if (new TextEncoder().encode(raw).byteLength !== object.size) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

async function releaseIds(env, folders) {
  const bucket = privateBucket(env), entries = new Map(), cursors = new Set();
  if (typeof bucket.list !== 'function') throw failure('discovery_unavailable', 503);
  let cursor;
  for (let pageCount = 0; pageCount < 3; pageCount++) {
    const page = await bucket.list({ prefix: RELEASES, limit: 1000, include: ['customMetadata'], ...(cursor ? { cursor } : {}) });
    if (!Array.isArray(page?.objects) || page.objects.length > 1000) throw failure('discovery_unavailable', 503);
    for (const entry of page.objects) {
      const id = typeof entry?.key === 'string' && entry.key.startsWith(RELEASES) ? entry.key.slice(RELEASES.length) : '';
      const timestamp = entry.customMetadata?.first_visible_at;
      if (!RECORD.test(id) || !folders.includes(entry.customMetadata?.tier) || !Number.isFinite(Date.parse(timestamp))) continue;
      if (entries.has(id)) throw failure('discovery_unavailable', 503);
      entries.set(id, { timestamp: Date.parse(timestamp), tier: entry.customMetadata.tier });
    }
    if (page.truncated === false) return [...entries].sort((a, b) =>
      (folders === CURATED_DISPLAY_CATEGORIES ? Number(b[1].tier === 'standard') - Number(a[1].tier === 'standard') : 0)
      || b[1].timestamp - a[1].timestamp || a[0].localeCompare(b[0])).map(([id]) => id);
    if (page.truncated !== true || !page.cursor || cursors.has(page.cursor)) throw failure('discovery_unavailable', 503);
    cursors.add(page.cursor); cursor = page.cursor;
  }
  throw failure('discovery_unavailable', 503);
}

function approvedModel(model, scope, tier) {
  const fields = model?.fields;
  return fields && ['active', 'approved', 'live', 'available'].includes(normal(fields.status))
    && normal(fields.client_visibility_status) === 'approved'
    && (!fields.visibility_review_status || normal(fields.visibility_review_status) === 'approved')
    && ['standard', 'featured'].includes(normal(fields.approved_client_visibility))
    && fields.requires_per_approval !== true && normal(fields.catalog_visibility) !== 'hidden'
    && (scope === 'public' ? CURATED_DISPLAY_CATEGORIES.includes(tier) : inferCustomerModelFolder(fields) === tier);
}

async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
}

async function loadProof(env, scope, id, access, deps) {
  if (!RECORD.test(id)) return null;
  const bucket = privateBucket(env);
  const release = await readJson(bucket, RELEASES + id);
  if (release?.model_id !== id || !RUN.test(release.run_id || '') || !RECORD.test(release.asset_record_id || '')
    || !FLUSH_MAIN_PHOTO_CATEGORIES.includes(release.tier) || !access.folders.includes(release.tier)
    || !Number.isFinite(Date.parse(release.first_visible_at))) return null;
  const model = await mediaRequest(env, env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || 'Models', '/' + id);
  if (model?.id !== id || !approvedModel(model, scope, release.tier)) return null;
  const run = await readJson(bucket, PREFIX + 'runs/' + release.run_id + '.json', 8 * 1024 * 1024);
  if (!Array.isArray(run?.candidates) || !Array.isArray(run.main_photos) || run.candidates.length > 10000
    || run.scan_index !== 1 || run.scan_state || run.next_index !== run.candidates.length
    || !Array.isArray(run.failures) || run.failures.length
    || scope === 'public' && run.main_photo_tier !== release.tier) return null;
  const folder = model.fields.drive_folder_id;
  const names = run.main_photo_folder_names;
  const name = names && typeof names === 'object' && !Array.isArray(names) && typeof folder === 'string'
    && Object.hasOwn(names, folder) ? text(names[folder], 120) : '';
  if (!name) return null;
  const choices = run.main_photos.filter(row => row?.folder_id === folder);
  if (choices.length !== 1) return null;
  const selected = choices[0];
  const candidates = run.candidates.filter(row => row?.ancestry?.[1] === folder && row.category === release.tier
    && row.file_id === selected.file_id && row.version === selected.version && row.visibility === 'review');
  if (candidates.length !== 1) return null;
  const candidate = candidates[0];
  const intake = await sha256(new TextEncoder().encode(JSON.stringify([candidate.root_id, candidate.file_id, candidate.version, candidate.visibility])));
  const receipt = await readJson(bucket, PREFIX + 'receipts/' + intake + '.json');
  if (receipt?.id !== intake || !HASH.test(receipt.sha256 || '') || !RECORD.test(receipt.review_record_id || '')) return null;
  const approval = await mediaRequest(env, env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || 'MMD — Model Review Requests', '/' + receipt.review_record_id);
  let payload;
  try { payload = JSON.parse(approval?.fields?.payload_json); } catch { return null; }
  const source = payload?.source;
  if (approval?.id !== receipt.review_record_id || approval.fields?.request_status !== 'approved'
    || payload?.schema !== 'mmd.new_model_production.v1'
    || payload.sha256 !== receipt.sha256 || payload.intake_id !== (receipt.canonical_intake_id || receipt.id)
    || source?.root_id !== candidate.root_id || source?.ancestry?.[1] !== folder
    || source?.file_id !== candidate.file_id || source?.version !== candidate.version || source?.visibility !== 'review') return null;
  const asset = await readMediaByRecord(env, release.asset_record_id);
  if (asset?.id !== release.asset_record_id) return null;
  let object, objectError;
  const resolved = await resolveApprovedFlushMainPhoto({
    model: { ...model, accessFolder: release.tier }, run, receipt, approvedAssets: [asset],
    verifiedAccess: { kind: scope === 'public' ? 'curated_discovery' : 'booking', visibilityEnforced: true,
      allowedFolders: access.folders, eligibleModelIds: [id] },
    readApprovedObject: async row => {
      try { object = await assertPrivateObject(env, row, true, 'private_pic'); return object; }
      catch (error) { objectError = error; throw error; }
    },
  });
  // The pure resolver treats an unavailable object as no proof. Preserve an
  // operational failure here instead of reporting an outage as an empty list.
  if (objectError && (!objectError.status || objectError.status === 503)) throw failure('discovery_unavailable', 503);
  if (!resolved || !object || object.size > 25 * 1024 * 1024 || !await eligible(env, scope, model, access, deps)) return null;
  const query = '?scope=' + scope;
  const item = { id, name, profile_url: '/my-mmd/profiles/' + id + query,
    image_url: BASE + '/' + id + '/photo' + query, first_visible_at: release.first_visible_at };
  const fields = model.fields, profile = {};
  for (const [key, min, max] of [['height_cm', 130, 230], ['weight_kg', 35, 200]]) {
    if (typeof fields[key] === 'number' && Number.isFinite(fields[key]) && fields[key] >= min && fields[key] <= max) profile[key] = fields[key];
  }
  if (Array.isArray(fields.languages)) profile.languages = [...new Set(fields.languages.filter(value => ['thai', 'english'].includes(value)))];
  return { item, profile, object, modelId: id, mediaId: resolved.mediaId,
    pin: JSON.stringify({ release, selected, candidate, receipt, approval, asset, model, object }) };
}

async function checkedBytes(env, photo) {
  const stored = await privateBucket(env).get(photo.object.key);
  if (!stored?.body || stored.size !== photo.object.size || stored.httpMetadata?.contentType !== photo.object.contentType
    || stored.customMetadata?.model_record_id !== photo.modelId || stored.customMetadata?.media_id !== photo.mediaId
    || stored.customMetadata?.sha256 !== photo.object.sha256) {
    await stored?.body?.cancel?.();
    return null;
  }
  const bytes = await new Response(stored.body).arrayBuffer();
  return bytes.byteLength === photo.object.size && await sha256(bytes) === photo.object.sha256 ? bytes : null;
}

// Shortlist approval is independent of Flush. Never replace a failed Flush proof.
async function shortlistItems(env, access, deps, id = null) {
  if (!env.APPROVED_SHORTLIST) return [];
  const rows = await env.APPROVED_SHORTLIST.listApproved(id);
  const allowed = async (key, category) => {
    if (!RECORD.test(key) || !access.folders.includes(category)) return false;
    const model = await mediaRequest(env, env.AIRTABLE_TABLE_MODELS_ID || env.AIRTABLE_TABLE_MODELS || 'Models', '/' + key);
    if (model?.id !== key || !approvedModel(model, 'public', category)) return false;
    const registered = normal(model.fields['MMD Public Category']);
    if (registered && registered !== category) return false;
    return eligible(env, 'public', model, access, deps);
  };
  const visible = [];
  for (const row of rows) {
    if (id !== null && id !== row.id) continue;
    if (!['travel','extreme'].includes(row.category) || !row.version) continue;
    if (await allowed(row.id,row.category)) visible.push(row);
  }
  return visible;
}

function shortlistItem(row) {
  return { id: row.id, name: row.name, profile_url: '/my-mmd/profiles/' + row.id + '?scope=public',
    image_url: BASE + '/' + row.id + '/photo?scope=public', first_visible_at: row.at };
}

async function shortlistDetail(request, env, access, deps, id, photo) {
  const denied = () => json({ ok:false, error:'profile_unavailable' },404);
  const [row] = await shortlistItems(env, access, deps, id);
  if (!row) return denied();
  if (!photo) return json({ok:true, scope:'public', item:shortlistItem(row)});
  const bytes = await env.APPROVED_SHORTLIST.readApprovedPhoto(row.id,row.version);
  if (!bytes) return denied();
  const current = await readAccess(request,env,'public',deps);
  if (current.identity !== access.identity || await privateBucket(env).head(RELEASES+id)) return denied();
  const [fresh] = await shortlistItems(env,current,deps,id);
  if (fresh?.version !== row.version) return denied();
  return new Response(bytes,{headers:{...HEADERS,'content-type':'image/webp',
    'content-length':String(bytes.byteLength),'content-disposition':'inline'}});
}
