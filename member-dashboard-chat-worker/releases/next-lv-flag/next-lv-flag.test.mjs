import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MESSAGE, checkCandidate, cloudflare, makePayload, patched, paths, pins, run, smoke } from './next-lv-flag.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const b64 = text => Buffer.from(text).toString('base64');
const BASE = pins.baseline;
const CAND = '11111111-2222-4333-8444-555555555555';
const ORIGIN = 'my-mmd-next-lv-pinned-origin.js', ROUTE = 'my-mmd-production-next-lv.js';
const realPatches = new Map(patched);

test('pins: baseline 5b017ff9, V Final origin a5bf719e / ee016198, two reviewed patches, two writes', () => {
  assert.ok(BASE.startsWith('5b017ff9'));
  assert.equal(pins.origin.worker, 'my-mmd-next-lv-vfinal-ee0161982d723d02');
  assert.equal(pins.origin.release, JSON.parse(readFileSync(new URL('../../../my-mmd-vfinal-origin/release.json', import.meta.url))).release);
  assert.equal(pins.from.release.slice(0, 8), 'cfc4d4d3');
  assert.deepEqual([...realPatches.keys()].sort(), [ORIGIN, ROUTE]);
  assert.deepEqual(pins.writes.map(w => w.name), ['MY_MMD_NEXT_LV_ORIGIN', 'MY_MMD_NEXT_LV_RELEASE']);
  assert.equal(pins.writes[0].service, pins.origin.worker);
  assert.equal(pins.writes[1].text, pins.origin.release);
  const stored = pins.bindings;
  assert.deepEqual(stored, [...stored].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  assert.equal(new Set(stored.map(b => b[0])).size, 114);
  assert.equal(Object.keys(pins.modules).length, 22);
  assert.equal(pins.modules['guide-notification-entry.js'].slice(0, 8), '82686418', 'CARE BACK Dec 13 entry stays');
});

// The real baseline holds 22 large modules; tests swap in small stand-ins.
const sources = { 'guide-notification-entry.js': 'main', [ORIGIN]: 'origin-old', [ROUTE]: 'route-old', 'guide-notification-entry.js.map': '{"version":3,"sources":[]}' };
const savedModules = pins.modules, savedBindings = pins.bindings;
const baseBindings = [
  { name: 'LINE_CHANNEL_SECRET', type: 'secret_text' },
  { name: 'MY_MMD_NEXT_LV_ORIGIN', type: 'service', service: pins.from.worker, environment: 'production' },
  { name: 'MY_MMD_NEXT_LV_RELEASE', type: 'plain_text', text: pins.from.release },
  { name: 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED', type: 'plain_text', text: 'true' },
  { name: 'OPENAI_MODEL', type: 'plain_text', text: 'gpt' },
];
const stand = () => {
  pins.modules = Object.fromEntries(Object.entries(sources).map(([name, text]) => [name, sha(text)]));
  patched.clear(); patched.set(ORIGIN, Buffer.from('origin-vfinal')); patched.set(ROUTE, Buffer.from('route-vfinal'));
  pins.bindings = baseBindings.map(b => [b.name, b.type]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
};
const restore = () => { pins.modules = savedModules; pins.bindings = savedBindings; };
const module = (name, text = sources[name]) => ({
  name, content_type: name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module', content_base64: b64(text),
});
const baseline = () => ({
  id: BASE, main_module: pins.main, compatibility_date: '2025-01-01', compatibility_flags: ['nodejs_compat'], usage_model: 'standard',
  urls: [], bindings: structuredClone(baseBindings), modules: Object.keys(sources).map(name => module(name)),
});
const candidate = (edit = c => c) => edit({
  ...baseline(), id: CAND, annotations: { 'workers/message': MESSAGE },
  modules: [module('guide-notification-entry.js'), module(ORIGIN, 'origin-vfinal'), module(ROUTE, 'route-vfinal'), module('guide-notification-entry.js.map', '{ "version": 3, "sources": [] }')],
  bindings: structuredClone(baseBindings).map(b => pins.writes.find(w => w.name === b.name) ?? b),
});
const deployments = version => ({ deployments: [
  { id: 'old', created_on: '2026-12-01T00:00:00Z', versions: [{ version_id: 'x', percentage: 100 }] },
  { id: 'dep-' + version, created_on: '2026-12-09T17:00:00Z', versions: [{ version_id: version, percentage: 100 }] },
] });
function fakeCloudflare({ active = BASE, cand = candidate() } = {}) {
  const state = { active, writes: [] };
  const request = async (path, { method = 'GET', body } = {}) => {
    if (method === 'POST' && path === paths.upload) { state.writes.push(['upload', body]); return { id: CAND }; }
    if (method === 'POST' && path === paths.deployments) {
      state.writes.push(['deploy', body.versions[0].version_id]); state.active = body.versions[0].version_id; return { id: 'new' };
    }
    if (path === paths.deployments) return deployments(state.active);
    if (path === paths.originDeployments) return deployments(pins.origin.version);
    if (path === paths.artifact(BASE)) return baseline();
    if (path === paths.artifact(CAND)) return cand;
    throw new Error('unexpected ' + method + ' ' + path);
  };
  return { request, state };
}

test('payload: baseline modules except the two patches; bindings inherit except origin and release', () => {
  stand();
  try {
    const payload = makePayload(baseline());
    const text = name => Buffer.from(payload.modules.find(m => m.name === name).content_base64, 'base64').toString();
    assert.equal(text(ORIGIN), 'origin-vfinal');
    assert.equal(text(ROUTE), 'route-vfinal');
    assert.equal(text('guide-notification-entry.js'), 'main');
    assert.deepEqual(payload.bindings.filter(b => b.type !== 'inherit'), pins.writes);
    assert.deepEqual(payload.bindings.filter(b => b.type === 'inherit').map(b => b.name),
      ['LINE_CHANNEL_SECRET', 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED', 'OPENAI_MODEL']);
    assert.ok(payload.bindings.filter(b => b.type === 'inherit').every(b => b.version_id === BASE));
    assert.equal(payload.annotations['workers/message'], MESSAGE);
  } finally { restore(); }
});

test('baseline checks refuse drift: modules, old origin, flag off, preview URLs', () => {
  stand();
  try {
    const drifted = baseline(); drifted.modules[1] = module(ORIGIN, 'changed');
    assert.throws(() => makePayload(drifted), /Module drift/);
    const moved = baseline(); moved.bindings[1].service = 'my-mmd-next-lv-prod-other';
    assert.throws(() => makePayload(moved), /Origin binding changed/);
    const off = baseline(); off.bindings[3].text = 'false';
    assert.throws(() => makePayload(off), /flag is not on/);
    const preview = baseline(); preview.urls = ['https://x.workers.dev'];
    assert.throws(() => makePayload(preview), /preview URLs/);
  } finally { restore(); }
});

test('candidate must equal the baseline except the patches and the two writes', () => {
  stand();
  try {
    checkCandidate(baseline(), candidate());
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: [module('guide-notification-entry.js', 'other'), ...c.modules.slice(1)] }))), /Module differs/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: c.modules.map(m => m.name === ORIGIN ? module(ORIGIN) : m) }))), /Module differs/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.map(b => b.name === 'MY_MMD_NEXT_LV_RELEASE' ? { ...b, text: pins.from.release } : b) }))), /Written bindings/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.map(b => b.name === 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED' ? { ...b, text: 'false' } : b) }))), /beyond the pinned writes/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, annotations: {} }))), /annotation/);
  } finally { restore(); }
});

test('Cloudflare client only allows the reviewed reads and writes', async () => {
  stand();
  try {
    const calls = [];
    const fetcher = async (url, init) => { calls.push([url, init.method]); return new Response(JSON.stringify({ success: true, result: {} })); };
    const read = cloudflare('t', fetcher);
    await read(paths.deployments);
    await assert.rejects(read(paths.upload, { method: 'POST', body: makePayload(baseline()) }), /outside/);
    const write = cloudflare('t', fetcher, { write: true });
    await write(paths.upload, { method: 'POST', body: makePayload(baseline()) });
    const extra = makePayload(baseline()); extra.bindings.push({ name: 'OTHER', type: 'plain_text', text: 'x' });
    await assert.rejects(write(paths.upload, { method: 'POST', body: extra }), /outside/);
    const flagOff = makePayload(baseline()); flagOff.bindings = flagOff.bindings.map(b => b.name === 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED' ? { name: b.name, type: 'plain_text', text: 'false' } : b);
    await assert.rejects(write(paths.upload, { method: 'POST', body: flagOff }), /outside/);
    const oldOrigin = makePayload(baseline()); oldOrigin.bindings = oldOrigin.bindings.map(b => b.name === 'MY_MMD_NEXT_LV_ORIGIN' ? { ...b, service: pins.from.worker } : b);
    await assert.rejects(write(paths.upload, { method: 'POST', body: oldOrigin }), /outside/);
    await assert.rejects(write(paths.deployments, { method: 'POST', body: { strategy: 'percentage', versions: [{ version_id: CAND, percentage: 50 }, { version_id: BASE, percentage: 50 }] } }), /outside/);
    assert.equal(calls.length, 2);
  } finally { restore(); }
});

test('upload, promote with smoke-failure rollback, and rollback', async () => {
  stand();
  try {
    const up = fakeCloudflare();
    const result = await run({ operation: 'upload', request: up.request, report: () => {} });
    assert.equal(result.status, 'uploaded-not-promoted-verified');
    assert.deepEqual(up.state.writes.map(w => w[0]), ['upload']);
    assert.equal(up.state.active, BASE);
    await assert.rejects(run({ operation: 'upload', request: fakeCloudflare({ active: '69b204e3-7b73-4de3-b01b-9eace4740328' }).request }), /not on the pinned baseline/);
    const ok = fakeCloudflare();
    assert.equal((await run({ operation: 'promote', candidate: CAND, request: ok.request, check: async () => {}, report: () => {} })).status, 'promoted-smoke-passed');
    const bad = fakeCloudflare();
    await assert.rejects(run({ operation: 'promote', candidate: CAND, request: bad.request, check: async () => { throw new Error('asset 503'); }, report: () => {} }), /asset 503/);
    assert.deepEqual(bad.state.writes, [['deploy', CAND], ['deploy', BASE]]);
    const back = fakeCloudflare({ active: CAND });
    assert.equal((await run({ operation: 'rollback', candidate: CAND, request: back.request, report: () => {} })).status, 'rolled-back');
    assert.equal(back.state.active, BASE);
  } finally { restore(); }
});

test('smoke needs the old surface, the LINE handoff, and a V Final file and skin file on the new release', async () => {
  const healthy = async url => {
    const path = new URL(url).pathname;
    if (path === '/webhooks/line') return Response.json({ ok: true, route: 'line_webhook', worker: pins.worker });
    if (path === '/webhooks/line/mms') return Response.json({ ok: true, route: 'mms_line_webhook', worker: pins.worker });
    if (path === '/member/kenji') return new Response(null, { status: 401 });
    if (path === '/my-mmd/') return new Response(null, { status: 303, headers: { location: '/member/liff?intent=status' } });
    if (path.startsWith('/my-mmd/_next-assets/' + pins.origin.release + '/')) return new Response('x', { headers: { 'x-mmd-next-lv-release': pins.origin.release } });
    if (path.startsWith('/my-mmd/_next-assets/')) return new Response(null, { status: 404 });
    return new Response('ok');
  };
  await smoke(healthy);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('.webp') ? new Response(null, { status: 503 }) : healthy(url)), /mmd-2027\.webp/);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('.css')
    ? new Response('x', { headers: { 'x-mmd-next-lv-release': pins.from.release } }) : healthy(url)), /V Final release/);
  await assert.rejects(smoke(async url => new URL(url).pathname === '/my-mmd/' ? new Response('old home') : healthy(url)), /handoff/);
});

// The two reviewed Gateway patches, exercised directly.
const load = async file => import('data:text/javascript;base64,' + b64(readFileSync(new URL('./' + file, import.meta.url))));
const REL = pins.origin.release;
const originEnv = respond => ({
  MY_MMD_NEXT_LV_RELEASE: REL,
  MY_MMD_NEXT_LV_ORIGIN: { fetch: async req => respond(new URL(req.url).pathname, req) },
});

test('pinned origin patch: pages and safe files only, no rewriting, release header required', async () => {
  const { createPinnedNextLvProxy } = await load('live/' + ORIGIN);
  const seen = [];
  const proxy = createPinnedNextLvProxy(originEnv((path, req) => {
    seen.push([path, req.headers.get('cookie')]);
    const html = path === '/' || path === '/membership';
    return new Response(html ? '<base href="/my-mmd/_next-assets/' + REL + '/">' : 'body{}', {
      headers: { 'content-type': html ? 'text/html; charset=utf-8' : 'text/css', 'x-mmd-next-lv-release': REL },
    });
  }));
  const get = path => proxy(new Request('https://mmdbkk.com' + path, { headers: { cookie: '__Host-mmd_liff_session=x', accept: 'text/html' } }));
  const home = await get('/my-mmd/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'private, no-store');
  assert.equal(await home.text(), '<base href="/my-mmd/_next-assets/' + REL + '/">', 'served as built');
  const file = await get('/my-mmd/_next-assets/' + REL + '/lv15/sigil/app-wordmark.svg');
  assert.equal(file.status, 200);
  assert.match(file.headers.get('cache-control'), /immutable/);
  assert.equal((await get('/my-mmd/_next-assets/' + 'f'.repeat(64) + '/next-lv.css')).status, 404, 'other release');
  assert.equal((await get('/my-mmd/_next-assets/' + REL + '/.hidden')).status, 404, 'dot file');
  assert.equal((await get('/my-mmd/my-mmd-next-lv/sigil-membership/assets/sigil-hero.webp')).status, 404, 'Level 15 art is not served');
  assert.ok(seen.every(([, cookie]) => cookie === null), 'no cookie reaches the origin');
  const stale = createPinnedNextLvProxy(originEnv(() => new Response('<html>', { headers: { 'content-type': 'text/html', 'x-mmd-next-lv-release': 'cfc4' } })));
  assert.equal((await stale(new Request('https://mmdbkk.com/my-mmd/'))).status, 503);
  const asHtml = createPinnedNextLvProxy(originEnv(() => new Response('x', { headers: { 'content-type': 'text/html', 'x-mmd-next-lv-release': REL } })));
  assert.equal((await asHtml(new Request('https://mmdbkk.com/my-mmd/_next-assets/' + REL + '/x.js'))).status, 503, 'a file must not be a page');
  assert.equal((await proxy(new Request('https://mmdbkk.com/my-mmd/', { method: 'POST' }))).status, 405);
});

test('route patch: membership opens as /my-mmd/?view=membership; everything else unchanged', async () => {
  const live = await load('live/my-mmd-production-next-lv.cfc4.js');
  const next = await load('live/' + ROUTE);
  const env = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true' };
  const page = async () => new Response('page'), asset = async () => new Response('asset');
  const at = (mod, path, cookie = true) => mod.routeProductionNextLv(new Request('https://mmdbkk.com' + path,
    { headers: cookie ? { cookie: '__Host-mmd_liff_session=abc' } : {} }), env, page, asset);
  const loc = async (mod, path, cookie) => { const r = await at(mod, path, cookie); return r && [r.status, r.headers.get('location')]; };
  for (const path of ['/my-mmd/membership', '/my-mmd/membership/', '/my-mmd/entry?view=membership']) {
    assert.deepEqual(await loc(next, path), [303, '/my-mmd/?view=membership'], path);
  }
  for (const [path, cookie] of [['/my-mmd/', true], ['/my-mmd', true], ['/my-mmd/entry', true], ['/my-mmd/', false], ['/my-mmd/membership', false], ['/my-mmd/payments', true]]) {
    assert.deepEqual(await loc(next, path, cookie), await loc(live, path, cookie), path);
  }
  assert.equal(await (await at(next, '/my-mmd/?view=membership')).text(), 'page');
  assert.equal(next.nextLvLiffTarget.toString(), live.nextLvLiffTarget.toString());
  assert.equal(next.attachProductionNextLvReturn.toString(), live.attachProductionNextLvReturn.toString());
});
