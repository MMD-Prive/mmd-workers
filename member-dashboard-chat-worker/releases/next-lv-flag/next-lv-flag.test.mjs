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

test('pins: baseline 8eb89350 (preview live), round-1 preview origin, no module change, the two preview values replaced', () => {
  assert.ok(BASE.startsWith('8eb89350'));
  const release = JSON.parse(readFileSync(new URL('../../../my-mmd-vfinal-origin/release.json', import.meta.url)));
  assert.equal(pins.origin.release, release.release);
  assert.equal(pins.origin.worker, release.worker);
  assert.notEqual(pins.origin.release.slice(0, 8), 'a526b898', 'round 1 replaces the first preview release');
  assert.equal(pins.from.release.slice(0, 8), 'cfc4d4d3');
  assert.equal(realPatches.size, 0, 'no module changes: Home proxy and preview route stay as live');
  assert.equal(pins.modules[ROUTE], sha(readFileSync(new URL('./live/' + ROUTE, import.meta.url))), 'live preview route copy matches the pinned module');
  assert.deepEqual(pins.writes.map(w => w.name), ['MY_MMD_VFINAL_PREVIEW_ORIGIN', 'MY_MMD_VFINAL_PREVIEW_RELEASE']);
  assert.ok(pins.writes.every(w => pins.bindings.some(([name, type]) => name === w.name && type === w.type)), 'writes replace the existing preview bindings');
  assert.ok(!pins.writes.some(w => /NEXT_LV_(ORIGIN|RELEASE)$|NEXT_LV_ENABLED$/.test(w.name)), 'Home bindings are never written');
  assert.equal(pins.writes[0].service, pins.origin.worker);
  assert.equal(pins.writes[1].text, pins.origin.release);
  const stored = pins.bindings;
  assert.deepEqual(stored, [...stored].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  assert.equal(new Set(stored.map(b => b[0])).size, 116);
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
  patched.clear(); patched.set(ROUTE, Buffer.from('route-vfinal'));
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
  modules: [module('guide-notification-entry.js'), module(ORIGIN), module(ROUTE, 'route-vfinal'), module('guide-notification-entry.js.map', '{ "version": 3, "sources": [] }')],
  bindings: [...structuredClone(baseBindings), ...structuredClone(pins.writes)],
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
    if (path === paths.originDeployments) return deployments('d406ee77-cd96-40d5-867f-9d3ae30ed377');
    if (path === paths.artifact(BASE)) return baseline();
    if (path === paths.artifact(CAND)) return cand;
    throw new Error('unexpected ' + method + ' ' + path);
  };
  return { request, state };
}

test('payload: baseline modules except the route patch; every baseline binding inherits; two preview bindings written', () => {
  stand();
  try {
    const payload = makePayload(baseline());
    const text = name => Buffer.from(payload.modules.find(m => m.name === name).content_base64, 'base64').toString();
    assert.equal(text(ORIGIN), 'origin-old', 'Home proxy unchanged');
    assert.equal(text(ROUTE), 'route-vfinal');
    assert.equal(text('guide-notification-entry.js'), 'main');
    assert.deepEqual(payload.bindings.filter(b => b.type !== 'inherit'), pins.writes);
    assert.deepEqual(payload.bindings.filter(b => b.type === 'inherit').map(b => b.name),
      ['LINE_CHANNEL_SECRET', 'MY_MMD_NEXT_LV_ORIGIN', 'MY_MMD_NEXT_LV_RELEASE', 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED', 'OPENAI_MODEL']);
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

test('candidate must equal the baseline except the route patch and the two preview bindings', () => {
  stand();
  try {
    checkCandidate(baseline(), candidate());
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: [module('guide-notification-entry.js', 'other'), ...c.modules.slice(1)] }))), /Module differs/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: c.modules.map(m => m.name === ORIGIN ? module(ORIGIN, 'origin-vfinal') : m) }))), /Module differs/, 'Home proxy must not change');
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.map(b => b.name === 'MY_MMD_VFINAL_PREVIEW_RELEASE' ? { ...b, text: pins.from.release } : b) }))), /Written bindings/);
    assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.map(b => b.name === 'MY_MMD_NEXT_LV_ORIGIN' ? { ...b, service: pins.origin.worker } : b) }))), /beyond the pinned writes/, 'Home must stay on Level 15');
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
    const homeSwap = makePayload(baseline()); homeSwap.bindings = homeSwap.bindings.map(b => b.name === 'MY_MMD_NEXT_LV_ORIGIN' ? { name: b.name, type: 'service', service: pins.origin.worker } : b);
    await assert.rejects(write(paths.upload, { method: 'POST', body: homeSwap }), /outside/);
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

test('smoke needs the old surface, Home unchanged, the preview handoff, and preview files on the preview release', async () => {
  const healthy = async url => {
    const path = new URL(url).pathname;
    if (path === '/webhooks/line') return Response.json({ ok: true, route: 'line_webhook', worker: pins.worker });
    if (path === '/webhooks/line/mms') return Response.json({ ok: true, route: 'mms_line_webhook', worker: pins.worker });
    if (path === '/member/kenji') return new Response(null, { status: 401 });
    if (path === '/my-mmd/') return new Response(null, { status: 303, headers: { location: '/member/liff?intent=status' } });
    if (path === '/my-mmd/vfinal-preview') return new Response(null, { status: 303, headers: { location: '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fvfinal-preview' } });
    if (path.endsWith('/sigil-hero.webp')) return new Response('x', { headers: { 'x-mmd-next-lv-release': pins.from.release } });
    if (path.startsWith('/my-mmd/_vfinal/' + pins.origin.release + '/')) return new Response('x', { headers: { 'x-mmd-next-lv-release': pins.origin.release } });
    if (path.startsWith('/my-mmd/_vfinal/')) return new Response(null, { status: 404 });
    return new Response('ok');
  };
  await smoke(healthy);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('mmd-2027.webp') ? new Response(null, { status: 503 }) : healthy(url)), /mmd-2027\.webp/);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('/sigil-hero.webp') ? new Response('x', { headers: { 'x-mmd-next-lv-release': pins.origin.release } }) : healthy(url)), /Home stays/);
  await assert.rejects(smoke(async url => new URL(url).pathname === '/my-mmd/vfinal-preview' ? new Response('page') : healthy(url)), /preview handoff/);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('.css')
    ? new Response('x', { headers: { 'x-mmd-next-lv-release': pins.from.release } }) : healthy(url)), /V Final release/);
  await assert.rejects(smoke(async url => new URL(url).pathname === '/my-mmd/' ? new Response('old home') : healthy(url)), /handoff/);
});

// The reviewed route patch, exercised directly.
const load = async file => import('data:text/javascript;base64,' + b64(readFileSync(new URL('./' + file, import.meta.url))));
const REL = pins.origin.release;
const env = (respond = () => new Response('<base>', { headers: { 'content-type': 'text/html', 'x-mmd-next-lv-release': REL } })) => ({
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true',
  MY_MMD_VFINAL_PREVIEW_RELEASE: REL,
  MY_MMD_VFINAL_PREVIEW_ORIGIN: { fetch: async req => respond(new URL(req.url).pathname, req) },
});
const req = (path, cookie = true, method = 'GET') => new Request('https://mmdbkk.com' + path,
  { method, headers: cookie ? { cookie: '__Host-mmd_liff_session=abc', accept: 'text/html' } : {} });

test('route patch: everything outside the preview is byte-for-byte the live behaviour', async () => {
  const live = await load('live/my-mmd-production-next-lv.cfc4.js');
  const next = await load('live/' + ROUTE);
  const page = async () => new Response('page'), asset = async () => new Response('asset');
  const loc = async (mod, path, cookie) => { const r = await mod.routeProductionNextLv(req(path, cookie), env(), page, asset); return r && [r.status, r.headers.get('location'), await r.clone().text()]; };
  for (const [path, cookie] of [['/my-mmd/', true], ['/my-mmd/', false], ['/my-mmd', true], ['/my-mmd/entry', true], ['/my-mmd/membership', true], ['/my-mmd/membership', false],
    ['/my-mmd/payments', true], ['/my-mmd/_next-assets/x/assets/a.js', true], ['/my-mmd/my-mmd-next-lv/sigil-membership/assets/sigil-hero.webp', false]]) {
    assert.deepEqual(await loc(next, path, cookie), await loc(live, path, cookie), path);
  }
  const off = { ...env(), MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'false' };
  assert.equal(next.routeProductionNextLv(req('/my-mmd/vfinal-preview'), off, page, asset), null, 'flag off: no preview');
});

test('route patch: preview needs a LINE session, returns to itself, serves only its pinned origin', async () => {
  const next = await load('live/' + ROUTE);
  const seen = [];
  const e = env((path, r) => { seen.push([path, r.headers.get('cookie')]);
    return path === '/' ? new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8', 'x-mmd-next-lv-release': REL } })
      : new Response('body{}', { headers: { 'content-type': 'text/css', 'x-mmd-next-lv-release': REL } }); });
  const go = (path, cookie, method) => next.routeProductionNextLv(req(path, cookie, method), e, () => assert.fail('Home'), () => assert.fail('Home'));
  const anon = await go('/my-mmd/vfinal-preview', false);
  assert.equal(anon.status, 303);
  assert.equal(anon.headers.get('location'), '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fvfinal-preview');
  const home = await go('/my-mmd/vfinal-preview', true);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'private, no-store');
  assert.equal(home.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await go('/my-mmd/vfinal-preview/?view=points', true)).status, 200);
  const css = await go('/my-mmd/_vfinal/' + REL + '/next-runtime.css', false);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('cache-control'), /immutable/);
  assert.equal((await go('/my-mmd/_vfinal/' + 'f'.repeat(64) + '/next-runtime.css', false)).status, 404, 'other release');
  assert.equal((await go('/my-mmd/_vfinal/' + REL + '/.env', false)).status, 404, 'dot file');
  assert.equal((await go('/my-mmd/vfinal-preview', true, 'POST')).status, 405);
  assert.ok(seen.every(([, cookie]) => cookie === null), 'no cookie reaches the origin');
  const stale = env(() => new Response('<html>', { headers: { 'content-type': 'text/html', 'x-mmd-next-lv-release': pins.from.release } }));
  assert.equal((await next.routeProductionNextLv(req('/my-mmd/vfinal-preview'), stale)).status, 503, 'wrong release');
  const asPage = env(() => new Response('x', { headers: { 'content-type': 'text/html', 'x-mmd-next-lv-release': REL } }));
  assert.equal((await next.routeProductionNextLv(req('/my-mmd/_vfinal/' + REL + '/x.js'), asPage)).status, 503, 'a file is never a page');
  const unbound = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true' };
  assert.equal((await next.routeProductionNextLv(req('/my-mmd/vfinal-preview'), unbound)).status, 404, 'no binding: not found');
});

test('route patch: LINE verification comes back to the preview, and only that new target is added', async () => {
  const live = await load('live/my-mmd-production-next-lv.cfc4.js');
  const next = await load('live/' + ROUTE);
  const on = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true' };
  const target = (mod, qs) => mod.nextLvLiffTarget(new Request('https://mmdbkk.com/member/liff?' + qs), on, new Map());
  assert.equal(target(next, 'intent=status&return_to=%2Fmy-mmd%2Fvfinal-preview'), '/my-mmd/vfinal-preview');
  assert.equal(target(live, 'intent=status&return_to=%2Fmy-mmd%2Fvfinal-preview'), '');
  for (const qs of ['intent=status', 'intent=status&view=membership', 'intent=status&return_to=%2Fmy-mmd%2Fentry', 'intent=signup', 'intent=status&return_to=%2Fevil', 'intent=status&campaign=x&return_to=%2Fmy-mmd%2Fvfinal-preview']) {
    if (qs.endsWith('vfinal-preview') && qs.includes('campaign')) { assert.equal(target(next, qs), ''); continue; }
    assert.equal(target(next, qs), target(live, qs), qs);
  }
  const deployed = 'const config = {"liffId":"2010862595-yT4DCEMc","entryPath":"/my-mmd/entry","x":1};';
  assert.match(next.attachProductionNextLvReturn(deployed, '/my-mmd/vfinal-preview'), /"entryPath":"\/my-mmd\/vfinal-preview"/);
  assert.equal(next.attachProductionNextLvReturn(deployed, '/my-mmd/'), live.attachProductionNextLvReturn(deployed, '/my-mmd/'));
  assert.equal(next.attachProductionNextLvReturn(deployed, '/evil'), deployed);
});
