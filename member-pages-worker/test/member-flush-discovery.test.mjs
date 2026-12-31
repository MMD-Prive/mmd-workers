import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleMemberFlushDiscovery, isMemberFlushDiscoveryRequest } from '../src/member-flush-discovery.js';

const BASE = '/member/api/liff/flush-profiles';
const PREFIX = 'new-model-production/v1/';
const MODEL = 'recModelFlush000001';
const OTHER = 'recModelFlush000002';
const ASSET = 'recAssetFlush000001';
const REVIEW = 'recReviewFlush00001';
const RUN = '11111111-2222-4333-8444-555555555555';
const MEDIA = 'media_11111111-2222-4333-8444-555555555555';
const digest = value => createHash('sha256').update(value).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const request = (tail = '', scope = 'public', options = {}) => new Request(
  'https://mmdbkk.com' + BASE + tail + '?scope=' + scope,
  { headers: { origin: 'https://mmdbkk.com', cookie: '__Host-mmd_liff_session=synthetic-member' }, ...options },
);

function fixture(scope = 'public', tier = scope === 'public' ? 'travel' : 'standard') {
  const bytes = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1sAAAAASUVORK5CYII=', 'base64'));
  const hash = digest(bytes), folder = 'fixture-folder', root = 'fixture-root';
  const candidate = { root_id: root, file_id: 'fixture-file', version: '1', visibility: 'review',
    category: tier, ancestry: [root, folder], mimeType: 'image/png' };
  const intake = digest(JSON.stringify([root, candidate.file_id, candidate.version, candidate.visibility]));
  const state = {
    scope, tier, bytes, eligible: true, reads: [], writes: [], index: true,
    identity: { lineUserId: 'U' + '1'.repeat(32), memberId: 'member_fixture', memberExists: true,
      memberProfile: { membership_status: 'active' } },
    member: { id: 'recMemberFixture001', fields: { line_id: 'U' + '1'.repeat(32), member_id: 'member_fixture', status: 'active' } },
    entitlement: { schema_version: 'my_mmd_entitlement_resolver_v1', source_status: 'verified', fail_closed: true,
      member_blocked: false, capability_state: { active: [scope === 'public' ? 'public_member' : 'private_standard'] },
      access: { new_model_reveals_allowed: true, private_visibility_envelope: 'standard' } },
    model: { id: MODEL, fields: { working_name: 'Fresh canonical name', nickname: 'Fresh nickname',
      height_cm: 182, weight_kg: 76, languages: ['thai', 'english'], drive_folder_id: folder,
      status: 'active', sales_layer: scope, client_visibility_status: 'approved',
      visibility_review_status: 'approved', approved_client_visibility: 'standard',
      requires_per_approval: false, catalog_visibility: 'Visible', access_folder: tier,
      private_note: 'never return this', line_user_id: 'never return this' } },
    release: { model_id: MODEL, run_id: RUN, asset_record_id: ASSET, tier, first_visible_at: '2026-12-14T00:00:00.000Z' },
    run: { scan_index: 1, scan_state: null, next_index: 1, failures: [], candidates: [candidate],
      main_photos: [{ folder_id: folder, file_id: candidate.file_id, version: candidate.version }],
      main_photo_tier: tier, main_photo_folder_names: { [folder]: 'Approved Folder AB' } },
    receipt: { id: intake, review_record_id: REVIEW, sha256: hash, key: 'private-staging/never-expose' },
    review: { id: REVIEW, fields: { request_status: 'approved', payload_json: JSON.stringify({
      schema: 'mmd.new_model_production.v1', intake_id: intake, sha256: hash, source: candidate,
      private_staging_key: 'private-staging/never-expose',
    }) } },
    asset: { id: ASSET, fields: { media_id: MEDIA, Model: [MODEL], 'MMD — Model Review Requests': [REVIEW],
      media_type: 'private_gallery', media_visibility: 'private_candidate', asset_role: 'profile_main',
      review_status: 'approved', private_safe: true, public_safe: false,
      r2_bucket: 'mmd-private-model-media', private_original_key: `private-model-media/${MODEL}/${MEDIA}.png`,
      file_type: 'image/png', file_size_bytes: bytes.byteLength } },
  };
  const documents = new Map([
    [PREFIX + 'main-photo-releases/' + MODEL, () => state.release],
    [PREFIX + 'runs/' + RUN + '.json', () => state.run],
    [PREFIX + 'receipts/' + intake + '.json', () => state.receipt],
  ]);
  const metadata = key => ({ key, size: state.asset.fields.file_size_bytes,
    httpMetadata: { contentType: state.asset.fields.file_type },
    customMetadata: { media_id: state.asset.fields.media_id, model_record_id: state.asset.fields.Model[0], sha256: hash } });
  const mutate = operation => { state.writes.push(operation); throw new Error('read-only endpoint attempted a mutation'); };
  const bucket = {
    list: async options => {
      assert.equal(options.prefix, PREFIX + 'main-photo-releases/');
      state.reads.push('list');
      if (state.listPage) return state.listPage(options);
      return { truncated: false, objects: state.index && documents.has(PREFIX + 'main-photo-releases/' + MODEL)
        ? [{ key: PREFIX + 'main-photo-releases/' + MODEL, customMetadata: {
          tier: state.release.tier, first_visible_at: state.release.first_visible_at,
        } }] : [] };
    },
    head: async key => {
      state.reads.push('head:' + key);
      return key === state.asset.fields.private_original_key && !state.objectMissing ? metadata(key) : null;
    },
    get: async key => {
      state.reads.push('get:' + key);
      if (documents.has(key)) {
        const value = documents.get(key)();
        if (value === null) return null;
        const raw = JSON.stringify(value);
        return { key, size: Buffer.byteLength(raw), text: async () => raw };
      }
      if (key !== state.asset.fields.private_original_key || state.objectMissing) return null;
      const meta = clone(metadata(key)), bodyBytes = state.bytes.slice();
      const body = new ReadableStream({ start(controller) {
        controller.enqueue(bodyBytes);
        state.onPhotoRead?.();
        controller.close();
      } });
      return { ...meta, body };
    },
    put: () => mutate('r2.put'), delete: () => mutate('r2.delete'),
  };
  const env = {
    PRIVATE_MODEL_MEDIA: bucket, AIRTABLE_BASE_ID: 'fixture-base', AIRTABLE_API_KEY: 'fixture-only',
    AIRTABLE_HTTP: { fetch: async req => {
      assert.equal(req.method, 'GET');
      const url = new URL(req.url);
      assert.equal(url.hostname, 'api.airtable.com');
      const parts = url.pathname.split('/').map(decodeURIComponent), table = parts[3], id = parts[4];
      state.reads.push('registry:' + table + '/' + id);
      if (table === 'Members') {
        assert.equal(url.searchParams.get('filterByFormula'), '{line_id}="' + state.identity.lineUserId + '"');
        return Response.json({ records: clone(state.memberRows || [state.member]) });
      }
      assert.equal(url.search, '');
      let row = table === 'Models' && id === MODEL ? clone(state.model)
        : table === 'MMD — Model Review Requests' && id === REVIEW ? state.review
        : table === 'tblrpQXhHnbTU9RhW' && id === ASSET ? state.asset : null;
      if (table === 'Models' && row && !state.eligible) row.fields.customer_discovery_policy_json = JSON.stringify({
        schema_version: 'model_customer_discovery_v1', require_verified_customer: true,
        blocked_member_refs: [digest('mmd-discovery-member-v1:member_fixture')],
      });
      return row ? Response.json(clone(row)) : Response.json({ error: 'not_found' }, { status: 404 });
    } },
  };
  const deps = {
    readSession: async () => clone(state.identity),
    readEntitlement: async (_env, identity) => {
      assert.equal(identity.line_user_id, state.identity.lineUserId);
      return clone(state.entitlement);
    },
  };
  return { state, documents, env, deps, call: tail => handleMemberFlushDiscovery(request(tail, scope), env, deps) };
}

test('Curated Standard requires the approved main photo and model visibility', async () => {
  const f = fixture('public', 'standard');
  const list = await f.call('');
  assert.equal(list.status, 200);
  assert.equal((await list.json()).items[0].name, 'Approved Folder AB');
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 200);
  f.state.eligible = false;
  assert.deepEqual((await (await f.call('')).json()).items, []);
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 404);
  f.state.eligible = true;
  f.state.review.fields.request_status = 'pending_review';
  assert.deepEqual((await (await f.call('')).json()).items, []);
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 404);
});

test('approved Flush list → canonical detail → exact checked photo; all operations remain read-only', async () => {
  const f = fixture();
  const list = await f.call('');
  assert.equal(list.status, 200);
  const body = await list.json();
  assert.deepEqual(body, { ok: true, scope: 'public', items: [{
    id: MODEL, name: 'Approved Folder AB', profile_url: '/my-mmd/profiles/' + MODEL + '?scope=public',
    image_url: BASE + '/' + MODEL + '/photo?scope=public', first_visible_at: f.state.release.first_visible_at,
  }] });
  f.state.model.fields.height_cm = 185;
  const detail = await f.call('/' + MODEL);
  assert.equal(detail.status, 200);
  assert.deepEqual((await detail.json()).item, { ...body.items[0], height_cm: 185, weight_kg: 76, languages: ['thai', 'english'] });
  const image = await f.call('/' + MODEL + '/photo');
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.match(image.headers.get('cache-control'), /no-store/);
  assert.equal(digest(new Uint8Array(await image.arrayBuffer())), f.state.receipt.sha256);
  assert.doesNotMatch(JSON.stringify(body), /private-model-media|private-staging|payload_json|line_user_id|never return|media_id/);
  assert.deepEqual(f.state.writes, []);
});

test('empty complete release index is truthful even when an ordinary approved owner/public image exists', async () => {
  const f = fixture();
  f.documents.delete(PREFIX + 'main-photo-releases/' + MODEL);
  const response = await f.call('');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, scope: 'public', items: [] });
  assert.equal((await f.call('/' + MODEL)).status, 404);
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 404);
  assert.equal(f.state.reads.some(value => value.startsWith('registry:Models')), false);
  assert.deepEqual(f.state.writes, []);
});

test('Production private bucket binding is required; QA bucket names cannot enable the reader', async () => {
  const f = fixture();
  f.env.QA_CURATED_FLUSH_MEDIA = f.env.PRIVATE_MODEL_MEDIA;
  delete f.env.PRIVATE_MODEL_MEDIA;
  assert.equal((await f.call('')).status, 503);
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 503);
});

for (const [name, change] of [
  ['pending approval', state => { state.asset.fields.review_status = 'pending_review'; }],
  ['review still pending despite approved asset', state => { state.review.fields.request_status = 'pending_review'; }],
  ['review withdrawn despite approved asset', state => { state.review.fields.request_status = 'rejected'; }],
  ['unapproved private asset', state => { state.asset.fields.private_safe = false; }],
  ['cross-model asset', state => { state.asset.fields.Model = [OTHER]; }],
  ['ambiguous Model links', state => { state.asset.fields.Model.push(OTHER); }],
  ['cross-review asset', state => { state.asset.fields['MMD — Model Review Requests'] = ['recOtherReview00001']; }],
  ['wrong release owner', state => { state.release.model_id = OTHER; }],
  ['wrong release asset', state => { state.release.asset_record_id = OTHER; }],
  ['run still scanning', state => { state.run.scan_state = { pending: true }; }],
  ['failed run', state => { state.run.failures = ['fixture-failure']; }],
  ['duplicate chosen candidate', state => { state.run.candidates.push(clone(state.run.candidates[0])); state.run.next_index = 2; }],
  ['duplicate main selection', state => { state.run.main_photos.push(clone(state.run.main_photos[0])); }],
  ['changed source version', state => { const p = JSON.parse(state.review.fields.payload_json); p.source.version = 'other'; state.review.fields.payload_json = JSON.stringify(p); }],
  ['wrong receipt digest', state => { state.receipt.sha256 = 'f'.repeat(64); }],
  ['hidden model', state => { state.model.fields.catalog_visibility = 'Hidden'; }],
  ['visibility awaiting approval', state => { state.model.fields.visibility_review_status = 'pending_review'; }],
  ['VIP visibility cannot downgrade', state => { state.model.fields.approved_client_visibility = 'vip'; }],
  ['public owner photo cannot replace Flush', state => { state.asset.fields.media_type = 'profile_photo'; state.asset.fields.public_safe = true; }],
  ['wrong bucket cannot be relabeled', state => { state.asset.fields.r2_bucket = 'mmd-models'; }],
  ['withdrawn eligible Model', state => { state.eligible = false; }],
]) {
  test(name + ' cannot disclose a Flush profile or photo', async () => {
    const f = fixture(); change(f.state);
    const detail = await f.call('/' + MODEL);
    assert.ok([404, 503].includes(detail.status));
    const photo = await f.call('/' + MODEL + '/photo');
    assert.ok([404, 503].includes(photo.status));
    assert.notEqual(photo.headers.get('content-type'), 'image/png');
    assert.deepEqual(f.state.writes, []);
  });
}

test('actual central discovery grants Standard/Premium only their current folders without booking authority', async () => {
  const standard = fixture('private');
  assert.equal((await standard.call('/' + MODEL + '/photo')).status, 200);
  const premium = fixture('private', 'premium');
  assert.deepEqual(await (await premium.call('')).json(), { ok: true, scope: 'private', items: [] });
  assert.equal((await premium.call('/' + MODEL + '/photo')).status, 404);
  premium.state.entitlement.access.private_visibility_envelope = 'premium';
  premium.state.entitlement.capability_state.active = ['private_premium'];
  assert.equal((await premium.call('/' + MODEL + '/photo')).status, 200);
  premium.state.eligible = false;
  assert.equal((await premium.call('/' + MODEL + '/photo')).status, 404);
  premium.state.entitlement.access.private_visibility_envelope = 'vip';
  assert.deepEqual(await (await premium.call('')).json(), { ok: true, scope: 'private', items: [] });
});

test('public scope cannot reinterpret a private release', async () => {
  const f = fixture('private');
  const response = await handleMemberFlushDiscovery(request('/' + MODEL + '/photo', 'public'), f.env, f.deps);
  assert.equal(response.status, 404);
  assert.equal(f.state.reads.some(value => value.startsWith('registry:Models')), true);
});

test('central discovery preserves approved dual-lane Models without reinterpreting the release scope', async () => {
  const publicModel = fixture();
  publicModel.state.model.fields.sales_layer = 'private';
  publicModel.state.model.fields.can_work_public = true;
  assert.equal((await publicModel.call('/' + MODEL + '/photo')).status, 200);
  delete publicModel.state.model.fields.can_work_public;
  assert.equal((await publicModel.call('/' + MODEL)).status, 404);
  const privateModel = fixture('private');
  privateModel.state.model.fields.sales_layer = 'public';
  privateModel.state.model.fields.can_work_private = true;
  assert.equal((await privateModel.call('/' + MODEL + '/photo')).status, 200);
  privateModel.state.release.tier = 'travel';
  assert.equal((await privateModel.call('/' + MODEL)).status, 404);
});

test('rechecks after photo bytes reject withdrawal, replacement and changed member/visibility', async t => {
  const cases = [
    ['release withdrawn', f => f.documents.delete(PREFIX + 'main-photo-releases/' + MODEL)],
    ['asset approval withdrawn', f => { f.state.asset.fields.review_status = 'rejected'; }],
    ['visibility withdrawn', f => { f.state.eligible = false; }],
    ['session changed', f => { f.state.identity.memberId = 'different_member'; }],
    ['entitlement revoked', f => { f.state.entitlement.member_blocked = true; }],
    ['release replaced with another valid run', f => {
      const nextRun = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
      f.documents.set(PREFIX + 'runs/' + nextRun + '.json', () => f.state.run);
      f.state.release.run_id = nextRun;
    }],
  ];
  for (const [name, change] of cases) await t.test(name, async () => {
    const f = fixture();
    f.state.onPhotoRead = () => change(f);
    const response = await f.call('/' + MODEL + '/photo');
    assert.ok([403, 404].includes(response.status));
    assert.notEqual(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(f.state.writes, []);
  });
});

test('approved metadata cannot authorize altered object bytes', async () => {
  const f = fixture();
  f.state.bytes[20] ^= 1;
  const response = await f.call('/' + MODEL + '/photo');
  assert.equal(response.status, 404);
  assert.notEqual(response.headers.get('content-type'), 'image/png');
});

test('bounded list rejects repeated cursors rather than returning an incomplete success', async () => {
  const f = fixture();
  f.state.listPage = () => ({ objects: [], truncated: true, cursor: 'same-cursor' });
  const response = await f.call('');
  assert.equal(response.status, 503);
});

test('canonical binding and storage failures are not disguised as an empty ready list', async () => {
  for (const status of [403, 503]) {
    const f = fixture();
    f.deps.verifyBinding = async () => ({ ok: false, status });
    const response = await f.call('');
    assert.equal(response.status, status);
    assert.equal((await response.json()).ok, false);
  }
  const f = fixture();
  f.env.PRIVATE_MODEL_MEDIA.head = async () => { throw new Error('storage temporarily unavailable'); };
  const response = await f.call('');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).ok, false);
});

test('default session reader distinguishes absent/expired login from unavailable session storage', async () => {
  const f = fixture();
  delete f.deps.readSession;
  assert.equal((await f.call('')).status, 503, 'present cookie without configured storage is unavailable');
  f.env.LIFF_SESSION_SECRET = 'fixture-only-session-secret-minimum-32-characters';
  f.env.LIFF_IDENTITY_KV = { get: async () => { throw new Error('fixture KV outage'); } };
  assert.equal((await f.call('')).status, 503);
  f.env.LIFF_IDENTITY_KV.get = async () => null;
  assert.equal((await f.call('')).status, 401);
  assert.equal(f.state.reads.length, 0);
});

test('fresh canonical member mismatch or duplicate LINE rows cannot authorize an old session', async () => {
  const f = fixture();
  f.state.member.fields.member_id = 'different_member';
  assert.equal((await f.call('')).status, 403);
  f.state.member.fields.member_id = 'member_fixture';
  f.state.memberRows = [f.state.member, clone(f.state.member)];
  assert.equal((await f.call('')).status, 403);
  f.state.memberRows = [f.state.member];
  f.state.member.fields.status = 'revoked';
  assert.equal((await f.call('')).status, 403);
});

test('path, scope, method, origin and browser authority inputs cannot select another identity', async () => {
  const f = fixture();
  assert.equal(isMemberFlushDiscoveryRequest(request('')), true);
  assert.equal(isMemberFlushDiscoveryRequest(new Request('https://mmdbkk.com/member/api/liff/flush-profiles-other')), false);
  const invalid = [
    new Request('https://mmdbkk.com' + BASE + '/' + MODEL + '?scope=public&scope=private'),
    new Request('https://mmdbkk.com' + BASE + '/' + MODEL + '?scope=public&member_id=other'),
    new Request('https://mmdbkk.com' + BASE + '/' + MODEL + '?scope=vip'),
    new Request('https://mmdbkk.com' + BASE + '/not-a-record?scope=public'),
    new Request('https://mmdbkk.com' + BASE + '/' + MODEL + '/photo/extra?scope=public'),
    request('', 'public', { method: 'POST' }),
    request('', 'public', { headers: { origin: 'https://other.invalid' } }),
    request('', 'public', { headers: { 'sec-fetch-site': 'cross-site' } }),
  ];
  for (const req of invalid) assert.ok([400, 403, 404, 405].includes((await handleMemberFlushDiscovery(req, f.env, f.deps)).status));
  assert.equal(f.state.reads.length, 0);
});

test('anonymous, grace-only, blocked and unverified member reads fail before the release store', async () => {
  for (const change of [
    state => { state.identity = null; },
    state => { state.identity.readGraceOnly = true; },
    state => { state.identity.memberProfile.membership_status = 'revoked'; },
    state => { state.entitlement.source_status = 'unavailable'; },
    state => { state.entitlement.capability_state.active = []; },
  ]) {
    const f = fixture(); change(f.state);
    const response = await f.call('');
    assert.ok([401, 403, 409, 503].includes(response.status));
    assert.equal(f.state.reads.length, 0);
  }
});

test('current Elite resolver capability can read public Flush, while guest-pass alone cannot', async () => {
  const { resolveMemberEntitlements } = await import('../../auth-worker/src/member-entitlement-resolver.js');
  const f = fixture();
  const entitlement = resolveMemberEntitlements([{ id: 'recEntitlement00001', fields: {
    capability: 'elite', access_status: 'active', member_lifecycle_status: 'active',
    start_at: '2020-01-01T00:00:00Z', expire_at: '2099-01-01T00:00:00Z',
  } }]);
  assert.equal(entitlement.capability_state.active.includes('elite'), true);
  f.state.entitlement = { ...entitlement, source_status: 'verified' };
  assert.equal((await f.call('/' + MODEL + '/photo')).status, 200);
  f.state.entitlement.capability_state.active = ['guest_pass'];
  assert.equal((await f.call('')).status, 403);
});

test('central protected-model and model-customer policy checks remain authoritative', async () => {
  const f = fixture();
  f.state.model.fields.unique_key = 'gws-01';
  assert.equal((await f.call('/' + MODEL)).status, 404);
  delete f.state.model.fields.unique_key;
  const policy = { schema_version: 'model_customer_discovery_v1', require_verified_customer: true,
    blocked_member_refs: [], customer_tiers: ['premium'], minimum_earned_points: 50,
    blocked_contacts: [{ kind: 'phone', ref: 'a'.repeat(64) }] };
  f.state.model.fields.customer_discovery_policy_json = JSON.stringify(policy);
  let viewer = { memberRef: digest('mmd-discovery-member-v1:member_fixture'), tiers: ['premium'],
    earnedPoints: 50, contactRefs: { phone: [] } };
  f.deps.buildViewer = async (_env, session, binding, requirements) => {
    assert.equal(session.memberId, binding.memberId);
    assert.deepEqual(requirements, { tiers: true, points: true, contacts: true });
    return clone(viewer);
  };
  assert.equal((await f.call('/' + MODEL)).status, 200);
  for (const changed of [
    { ...viewer, tiers: ['standard'] },
    { ...viewer, earnedPoints: 49 },
    { ...viewer, earnedPoints: null },
    { ...viewer, contactRefs: { phone: ['a'.repeat(64)] } },
    { ...viewer, contactRefs: {} },
  ]) {
    const saved = viewer; viewer = changed;
    assert.equal((await f.call('/' + MODEL + '/photo')).status, 404);
    viewer = saved;
  }
  f.state.model.fields.customer_discovery_policy_json = '{}';
  delete f.deps.buildViewer;
  assert.equal((await f.call('/' + MODEL)).status, 404);
  assert.deepEqual(f.state.writes, []);
});

test('verified LINE without a current member link is pending, not a sign-in loop', async () => {
  for (const change of [
    state => { state.identity.memberExists = false; },
    state => { state.identity.memberId = null; },
    state => { state.identity.readGraceOnly = true; },
  ]) {
    const f = fixture(); change(f.state);
    const response = await f.call('');
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'member_link_pending');
    assert.equal(f.state.reads.length, 0);
  }
});

test('CURATED uses a supported non-following Members read and rejects redirects before release lookup', async () => {
  for (const scope of ['public', 'private']) {
    const f = fixture(scope);
    const fetch = f.env.AIRTABLE_HTTP.fetch;
    const modes = [];
    f.env.AIRTABLE_HTTP.fetch = async req => {
      if (new URL(req.url).pathname.endsWith('/Members')) modes.push(req.redirect);
      return fetch(req);
    };
    assert.equal((await f.call('')).status, 200);
    assert.deepEqual(modes, [scope === 'public' ? 'manual' : 'error']);
  }
  for (const status of [301, 302, 303, 307, 308]) {
    const f = fixture();
    let count = 0;
    f.env.AIRTABLE_HTTP.fetch = async () => {
      count++;
      return Response.redirect('https://example.invalid/no-follow', status);
    };
    const response = await f.call('');
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'member_status_unavailable');
    assert.equal(count, 1);
    assert.deepEqual(f.state.reads, []);
    assert.deepEqual(f.state.writes, []);
  }
});
