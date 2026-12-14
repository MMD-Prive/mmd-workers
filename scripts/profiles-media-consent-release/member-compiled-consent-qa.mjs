// Offline proof using all exact deployed Member modules and the frozen SIGIL
// candidate. Only external storage/bindings are fictional; no handler response,
// source import, route replacement, network, or production credential is used.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash, createHmac, webcrypto } from 'node:crypto';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = dirname(fileURLToPath(import.meta.url));
const MAIN = 'model-console-live-entrypoint.js';
const READER = 'member-reads-3522.mjs';
const ENDPOINT = '/__internal/booking/discovery-viewer';
const BASE_HASH = '5073933513e6ca671b8a64d9e2b94c59d9f5fd65c6e2f6bce32e5a3db158ea66';
const READER_HASH = 'f1c654401f3378eff1a6fdb15d9fb47e80cf61497504ef179bc12130840f6000';
const SIGIL_HASH = 'b1cf8191d78007e9c76f30307f451f470c714a08a3b39d58b5ec2549474f1482';
const sha = b => createHash('sha256').update(b).digest('hex');
const candidatePath = resolve(process.argv[2] || join(ROOT, 'member-candidate.js'));
const candidateHash = process.argv[3];
assert.match(candidateHash || '', /^[a-f0-9]{64}$/);
const candidateBytes = readFileSync(candidatePath);
assert.equal(sha(candidateBytes), candidateHash, 'frozen Member candidate hash');
const manifest = JSON.parse(readFileSync(join(ROOT, 'member-baseline-manifest.json')));
assert.equal(manifest.length, 65, 'full original multipart manifest');
const original = new Map();
for (const part of manifest) {
  const bytes = readFileSync(join(ROOT, 'member-baseline', part.name));
  assert.equal(bytes.length, part.bytes, part.name + ' bytes');
  assert.equal(sha(bytes), part.sha256, part.name + ' hash');
  if (part.content_type === 'application/javascript+module') original.set(part.name, bytes.toString('utf8'));
}
assert.equal(original.size, 64);
assert.equal(sha(original.get(MAIN)), BASE_HASH);
assert.equal(sha(original.get(READER)), READER_HASH);
const sigilBytes = readFileSync(join(ROOT, 'candidate.mjs'));
assert.equal(sha(sigilBytes), SIGIL_HASH);

async function loadRuntime(mainSource) {
  const sources = new Map(original);
  sources.set(MAIN, mainSource);
  sources.set('sigil-candidate.mjs', sigilBytes.toString('utf8'));
  const counts = { reader: 0, external_network: 0, synthetic_global_reads: 0 };
  let syntheticFetch = null;
  class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class RpcTarget {}
  const context = vm.createContext({
    Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, Blob, FormData,
    AbortController, AbortSignal, ReadableStream, WritableStream, TransformStream, crypto: webcrypto,
    atob, btoa, structuredClone, setTimeout, clearTimeout, setInterval, clearInterval,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    fetch(input, init) {
      if (syntheticFetch) { counts.synthetic_global_reads++; return syntheticFetch(input, init); }
      counts.external_network++;
      throw new Error('Compiled Member proof prohibits network');
    },
  });
  const cache = new Map();
  const native = new vm.SyntheticModule(['WorkerEntrypoint', 'DurableObject', 'RpcTarget'], function () {
    this.setExport('WorkerEntrypoint', WorkerEntrypoint);
    this.setExport('DurableObject', DurableObject);
    this.setExport('RpcTarget', RpcTarget);
  }, { context, identifier: 'cloudflare:workers' });
  cache.set('cloudflare:workers', native);
  function resolveModule(specifier, referencing) {
    if (specifier === 'cloudflare:workers') return specifier;
    assert.ok(specifier.startsWith('.'), 'unreviewed module import');
    const name = posix.normalize(posix.join(posix.dirname(referencing.identifier), specifier));
    assert.ok(!name.startsWith('../') && sources.has(name), 'missing actual artifact module: ' + name);
    return name;
  }
  function getModule(name) {
    if (cache.has(name)) return cache.get(name);
    assert.ok(sources.has(name));
    const module = new vm.SourceTextModule(sources.get(name), {
      context, identifier: name,
      initializeImportMeta(meta) { meta.url = 'https://artifact.invalid/' + name; },
      async importModuleDynamically(specifier, referencing) { return ensure(resolveModule(specifier, referencing)); },
    });
    cache.set(name, module);
    return module;
  }
  const linker = (specifier, referencing) => getModule(resolveModule(specifier, referencing));
  async function ensure(name) {
    const module = getModule(name);
    if (module.status === 'unlinked') await module.link(linker);
    if (module.status === 'linked') await module.evaluate({ timeout: 15000 });
    assert.equal(module.status, 'evaluated');
    return module;
  }
  const main = await ensure(MAIN), reader = await ensure(READER), sigil = await ensure('sigil-candidate.mjs');
  assert.equal(typeof main.namespace.default.fetch, 'function');
  assert.equal(typeof reader.namespace.default.fetch, 'function');
  const originalReaderFetch = reader.namespace.default.fetch;
  reader.namespace.default.fetch = function (...args) {
    counts.reader++;
    return originalReaderFetch.apply(this, args);
  };
  return { main: main.namespace.default, sigil: sigil.namespace.default, counts,
    useSyntheticFetch(fn) { syntheticFetch = fn; } };
}

function fixture() {
  const secret = 's'.repeat(32), sessionSecret = 'k'.repeat(32), token = 'd'.repeat(64), alias = 'c'.repeat(64);
  const memberId = 'MMD-COMPILED-QA', uid = 'U' + 'a'.repeat(32);
  const memberRef = sha('mmd-discovery-member-v1:' + memberId);
  const sessionKey = 'liff:session:' + createHmac('sha256', sessionSecret).update('session:' + token).digest('hex');
  const state = { mode: 'active', kvReads: 0, kvWrites: 0, members: 0, entitlements: 0, fastTrust: 0, airtableWrites: 0 };
  const session = { expires_at: Date.now() + 3600000, line_user_id: uid, member_exists: true,
    member_id: memberId, member_profile: { membership_status: 'active' } };
  const env = {
    AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: secret, LIFF_SESSION_SECRET: sessionSecret,
    AIRTABLE_API_KEY: 'fictional-offline-key', AIRTABLE_BASE_ID: 'fictional-offline-base',
    AIRTABLE_TABLE_MEMBERS_ID: 'MembersFixture', AIRTABLE_TABLE_MEMBER_ENTITLEMENTS: 'EntitlementsFixture',
    AIRTABLE_FAST_TRUST_LINE_OFC_STAGING_TABLE: 'FastTrustFixture',
    LIFF_IDENTITY_KV: {
      async get(key) {
        state.kvReads++;
        if (key === sessionKey) return structuredClone(session);
        if (key === 'booking-discovery:' + alias) return { session_token: token, expires_at: Date.now() + 3600000 };
        throw new Error('Unexpected fictional KV read');
      },
      async put() { state.kvWrites++; throw new Error('No KV writes allowed'); },
      async delete() { state.kvWrites++; throw new Error('No KV deletes allowed'); },
    },
    AIRTABLE_HTTP: { async fetch(request) {
      assert.ok(request instanceof Request);
      if (request.method !== 'GET') { state.airtableWrites++; throw new Error('No Airtable writes allowed'); }
      const url = new URL(request.url);
      assert.equal(url.origin, 'https://api.airtable.com');
      assert.equal(url.pathname.split('/')[2], 'fictional-offline-base');
      const table = decodeURIComponent(url.pathname.split('/')[3]);
      const formula = url.searchParams.get('filterByFormula');
      assert.ok(formula.includes(uid), 'current verified LINE binding must drive read');
      if (table === 'MembersFixture') {
        state.members++;
        return Response.json({ records: [{ id: 'rec' + 'M'.repeat(14), fields: { line_id: uid, member_id: memberId } }] });
      }
      if (table === 'EntitlementsFixture') {
        state.entitlements++;
        if (state.mode === 'empty') return Response.json({ records: [] });
        const expires = state.mode === 'expired' ? Date.now() - 30 * 86400000 : Date.now() + 30 * 86400000;
        return Response.json({ records: [{ id: 'rec' + 'E'.repeat(14), fields: {
          entitlement_id: 'fictional-membership', line_user_id: uid, capability: 'public_member',
          member_lifecycle_status: state.mode === 'revoked' ? 'revoked' : 'active',
          access_status: state.mode === 'revoked' ? 'revoked' : 'active',
          start_at: '2020-01-01T00:00:00Z', expire_at: new Date(expires).toISOString(),
        } }] });
      }
      if (table === 'FastTrustFixture') { state.fastTrust++; return Response.json({ records: [] }); }
      throw new Error('Unexpected fictional Airtable table');
    } },
  };
  const pending = [];
  const ctx = { waitUntil(promise) { pending.push(Promise.resolve(promise)); }, passThroughOnException() {} };
  const headers = { cookie: '__Secure-mmd_discovery_session=' + alias, 'x-mmd-booking-service-secret': secret };
  return { env, ctx, state, pending, headers, memberRef, session };
}

async function invoke(runtime, fx, suffix = '?context=identity&tiers=1', { method = 'GET', authorized = true } = {}) {
  const before = runtime.counts.reader;
  const response = await runtime.main.fetch(new Request('https://member-pages.internal' + ENDPOINT + suffix,
    { method, headers: authorized ? fx.headers : {} }), fx.env, fx.ctx);
  assert.ok(response instanceof Response);
  assert.equal(response.headers.get('set-cookie'), null, 'read-only authorization cannot rotate session');
  const raw = await response.text();
  return { status: response.status, payload: JSON.parse(raw), cache: response.headers.get('cache-control'),
    reader: runtime.counts.reader - before };
}

const baseline = await loadRuntime(original.get(MAIN));
const candidate = await loadRuntime(candidateBytes.toString('utf8'));
const baseFx = fixture(), nextFx = fixture();
const baselineLegacy = await invoke(baseline, baseFx, '?context=identity');
const candidateLegacy = await invoke(candidate, nextFx, '?context=identity');
assert.deepEqual(candidateLegacy, baselineLegacy, 'ordinary legacy identity response and dispatch unchanged');
assert.equal(candidateLegacy.status, 200);
assert.deepEqual(candidateLegacy.payload, { ok: true, memberRef: nextFx.memberRef });
assert.equal(candidateLegacy.reader, 0);
const baselineExpanded = await invoke(baseline, baseFx);
assert.deepEqual(baselineExpanded.payload, baselineLegacy.payload, 'baseline expanded request lacks current proof');
assert.equal(baselineExpanded.reader, 0);
const active = await invoke(candidate, nextFx);
assert.equal(active.status, 200);
assert.equal(active.payload.identity_binding_verified, true);
assert.equal(active.payload.memberRef, nextFx.memberRef);
assert.deepEqual(active.payload.tiers, ['public_member']);
assert.equal(active.reader, 1);
assert.equal(nextFx.state.members, 1);
assert.equal(nextFx.state.entitlements, 1);
assert.equal(active.cache, 'private, no-store');
const membershipLoss = [];
for (const mode of ['empty', 'expired', 'revoked']) {
  nextFx.state.mode = mode;
  const lost = await invoke(candidate, nextFx);
  assert.equal(lost.status, 200);
  assert.equal(lost.payload.identity_binding_verified, true);
  assert.equal(lost.payload.memberRef, nextFx.memberRef);
  assert.deepEqual(lost.payload.tiers, [], 'current membership loss cannot grant a tier: ' + mode);
  assert.equal(lost.reader, 1);
  membershipLoss.push({ mode, status: lost.status, tiers: lost.payload.tiers });
}
nextFx.state.mode = 'active';
const readsBeforeDenied = nextFx.state.kvReads;
const unauthorized = await invoke(candidate, nextFx, '?context=identity&tiers=1', { authorized: false });
assert.equal(unauthorized.status, 401);
assert.equal(unauthorized.reader, 1);
assert.equal(nextFx.state.kvReads, readsBeforeDenied, 'secret checked before session reads');
const adjacent = [];
for (const [suffix, method] of [
  ['?context=identity&points=1', 'GET'], ['?context=identity&tiers=0', 'GET'],
  ['?context=booking&tiers=1', 'GET'], ['?context=identity&tiers=1', 'POST'],
]) {
  const a = await invoke(baseline, baseFx, suffix, { method, authorized: false });
  const b = await invoke(candidate, nextFx, suffix, { method, authorized: false });
  assert.deepEqual(b, a, 'adjacent request dispatch unchanged');
  assert.equal(b.reader, 0);
  adjacent.push({ suffix, method, status: b.status, reader: b.reader });
}

async function composedMedia(runtime, fx, expectMemberAllowed) {
  const modelId = 'recModel000000001', mediaId = 'media_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const media = { Model: [modelId], media_id: mediaId, media_type: 'profile_photo', asset_role: 'profile_main',
    media_visibility: 'public_candidate', review_status: 'approved', public_safe: true,
    r2_bucket: 'mmd-models', file_type: 'image/webp', file_size_bytes: 100,
    private_original_key: 'models/' + modelId + '/asset/' + mediaId + '.webp' };
  const counts = { r2: 0, applications: 0, memberCalls: 0 };
  runtime.useSyntheticFetch(async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, 'https://api.airtable.com');
    assert.ok(!init.method || init.method === 'GET');
    if (url.pathname.endsWith('/tblrpQXhHnbTU9RhW')) return Response.json({ records: [{ id: 'recAssetFixture', fields: media }] });
    if (url.pathname.endsWith('/Models/' + modelId)) return Response.json({ id: modelId, fields: {
      can_work_public: true, status: 'active', customer_discovery_policy_json: JSON.stringify({
        schema_version: 'model_customer_discovery_v1', require_verified_customer: true, blocked_member_refs: [],
      }),
    } });
    if (url.pathname.endsWith('/tblwUa8ySWln8OfaJ')) { counts.applications++; return Response.json({ records: [] }); }
    throw new Error('Unexpected synthetic global fetch');
  });
  const object = async (key, options) => {
    counts.r2++; assert.equal(key, media.private_original_key);
    return { body: new Uint8Array(options?.range?.length || 100), size: 100,
      httpMetadata: { contentType: 'image/webp' },
      customMetadata: { media_id: mediaId, model_record_id: modelId, sha256: 'a'.repeat(64) } };
  };
  const env = { AIRTABLE_API_KEY: 'fictional-offline-key', AIRTABLE_BASE_ID: 'fictional-offline-base',
    MMD_MODEL_ASSETS: { get: object, head: object },
    AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: fx.env.AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES,
    MEMBER_PAGES_WORKER: { async fetch(request) {
      counts.memberCalls++;
      return runtime.main.fetch(request, fx.env, fx.ctx);
    } },
  };
  const url = 'https://sigil.mmdbkk.com/sigil/api/models/media/' + mediaId;
  const variants = [['GET', {}, 200], ['HEAD', {}, 200], ['GET', { range: 'bytes=0-9' }, 206]];
  const statuses = [];
  fx.state.mode = 'active';
  for (const [method, extra, status] of variants) {
    const response = await runtime.sigil.fetch(new Request(url, { method, headers: { cookie: fx.headers.cookie, ...extra } }), env, fx.ctx);
    statuses.push(response.status);
    assert.equal(response.status, expectMemberAllowed ? status : 404, 'composed actual Member -> SIGIL result');
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    await response.arrayBuffer();
  }
  assert.equal(counts.memberCalls, 3, 'exactly one expanded actual Member call per media request');
  assert.equal(counts.r2, expectMemberAllowed ? 3 : 0);
  const before = counts.r2;
  fx.state.mode = 'empty';
  const afterLoss = await runtime.sigil.fetch(new Request(url, { headers: { cookie: fx.headers.cookie } }), env, fx.ctx);
  assert.equal(afterLoss.status, 404);
  assert.equal(counts.r2, before, 'membership loss denies before R2');
  if (expectMemberAllowed) assert.equal(counts.applications, 1, 'loss falls back to absent nonmember consent');
  return { status_active_get_head_range: statuses, status_after_loss: afterLoss.status, ...counts };
}
const baselineComposed = await composedMedia(baseline, baseFx, false);
const candidateComposed = await composedMedia(candidate, nextFx, true);
await Promise.allSettled([...baseFx.pending, ...nextFx.pending]);
for (const [runtime, fx] of [[baseline, baseFx], [candidate, nextFx]]) {
  assert.equal(runtime.counts.external_network, 0);
  assert.equal(fx.state.kvWrites, 0);
  assert.equal(fx.state.airtableWrites, 0);
}
const receipt = {
  ok: true, schema: 'mmd.profiles.media-consent.composed-runtime-qa.v1',
  baseline_main_sha256: BASE_HASH, candidate_main_sha256: candidateHash, immutable_reader_sha256: READER_HASH,
  sigil_candidate_sha256: SIGIL_HASH, original_modules_verified: manifest.length, executable_member_modules: original.size,
  harness_sha256: sha(readFileSync(fileURLToPath(import.meta.url))),
  member_active: { status: active.status, marker: active.payload.identity_binding_verified, tiers: active.payload.tiers, reader: active.reader },
  current_membership_loss: membershipLoss, legacy_identity_unchanged: true, legacy_identity_reader_calls: candidateLegacy.reader,
  unauthorized_status: unauthorized.status, unauthorized_session_reads: 0, adjacent_unchanged: adjacent,
  baseline_composed_media: baselineComposed, candidate_composed_media: candidateComposed,
  external_network_calls: 0, production_records_or_notifications: false, kv_or_airtable_writes: 0,
  source_imports: 0, service_response_mocks: 0,
};
writeFileSync(join(ROOT, 'member-composed-runtime-qa-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt, null, 2));
