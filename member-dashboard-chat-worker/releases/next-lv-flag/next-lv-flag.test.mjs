import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { MESSAGE, checkCandidate, cloudflare, makePayload, patched, paths, pins, run, smoke } from './next-lv-flag.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const b64 = text => Buffer.from(text).toString('base64');
const BASE = pins.baseline;
const CAND = '11111111-2222-4333-8444-555555555555';

// The real baseline holds 22 large modules; tests swap in small stand-ins.
const sources = { 'guide-notification-entry.js': 'main', 'member-home.mjs': 'home', 'guide-notification-entry.js.map': '{"version":3,"sources":[]}' };
pins.modules = Object.fromEntries(Object.entries(sources).map(([name, text]) => [name, sha(text)]));
// The reviewed member-home patch, swapped for a small stand-in.
patched.clear();
patched.set('member-home.mjs', Buffer.from('home-next'));
const baseBindings = [
  { name: 'LINE_CHANNEL_SECRET', type: 'secret_text' },
  { name: 'MY_MMD_NEXT_LV_ORIGIN', type: 'service', service: pins.origin.worker, environment: 'production' },
  { name: 'MY_MMD_NEXT_LV_RELEASE', type: 'plain_text', text: pins.origin.release },
  { name: 'OPENAI_MODEL', type: 'plain_text', text: 'gpt' },
];
pins.bindings = baseBindings.map(b => [b.name, b.type]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const module = (name, text = sources[name]) => ({
  name, content_type: name.endsWith('.map') ? 'application/source-map' : 'application/javascript+module', content_base64: b64(text),
});
const baseline = () => ({
  id: BASE, main_module: pins.main, compatibility_date: '2025-01-01', compatibility_flags: ['nodejs_compat'], usage_model: 'standard',
  urls: [], bindings: structuredClone(baseBindings), modules: Object.keys(sources).map(name => module(name)),
});
const candidate = (edit = c => c) => edit({
  ...baseline(), id: CAND, annotations: { 'workers/message': MESSAGE },
  // Cloudflare may reserialize the source map.
  modules: [module('guide-notification-entry.js'), module('member-home.mjs', 'home-next'), module('guide-notification-entry.js.map', '{ "version": 3, "sources": [] }')],
  bindings: [...structuredClone(baseBindings), { name: pins.flag.name, type: 'plain_text', text: 'true' }],
});
const deployments = (version, created = '2026-12-09T06:38:00Z') => ({ deployments: [
  { id: 'old', created_on: '2026-12-01T00:00:00Z', versions: [{ version_id: 'x', percentage: 100 }] },
  { id: 'dep-' + version, created_on: created, versions: [{ version_id: version, percentage: 100 }] },
] });

function fakeCloudflare({ active = BASE, cand = candidate() } = {}) {
  const state = { active, writes: [] };
  const request = async (path, { method = 'GET', body } = {}) => {
    if (method === 'POST' && path === paths.upload) { state.writes.push(['upload', body]); return { id: CAND }; }
    if (method === 'POST' && path === paths.deployments) {
      state.writes.push(['deploy', body.versions[0].version_id]);
      state.active = body.versions[0].version_id;
      return { id: 'new' };
    }
    if (path === paths.deployments) return deployments(state.active);
    if (path === paths.originDeployments) return deployments(pins.origin.version);
    if (path === paths.artifact(BASE)) return baseline();
    if (path === paths.artifact(CAND)) return cand;
    throw new Error('unexpected ' + method + ' ' + path);
  };
  return { request, state };
}

test('payload keeps every module and binding of the baseline, adds the flag and applies only the reviewed patch', () => {
  const payload = makePayload(baseline());
  assert.deepEqual(payload.modules.filter(m => m.name !== 'member-home.mjs'), baseline().modules.filter(m => m.name !== 'member-home.mjs'));
  assert.equal(Buffer.from(payload.modules.find(m => m.name === 'member-home.mjs').content_base64, 'base64').toString(), 'home-next');
  assert.equal(payload.main_module, pins.main);
  assert.deepEqual(payload.bindings.filter(b => b.type !== 'inherit'), [{ name: pins.flag.name, type: 'plain_text', text: 'true' }]);
  assert.deepEqual(payload.bindings.filter(b => b.type === 'inherit').map(b => [b.name, b.version_id]),
    baseBindings.map(b => [b.name, BASE]).sort((a, b) => a[0].localeCompare(b[0])));
  assert.equal(payload.annotations['workers/message'], MESSAGE);
});

test('binding order is code-point order, as stored in baseline.json', async () => {
  const stored = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./baseline.json', import.meta.url), 'utf8')).bindings;
  const codePoint = [...stored].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  assert.deepEqual(stored, codePoint);
  assert.equal(new Set(stored.map(b => b[0])).size, 113);
  // Same set, delivered in locale order by the API: still accepted.
  const live = baseline();
  live.bindings = [
    { name: 'AI_WORKER', type: 'service' }, { name: 'AIRTABLE_TABLE_CLIENTS_ID', type: 'plain_text', text: 'x' },
    { name: 'AIRTABLE_TABLE_CLIENT_INTELLIGENCE_EVIDENCE_ID', type: 'plain_text', text: 'y' }, ...live.bindings,
  ];
  const saved = pins.bindings;
  pins.bindings = live.bindings.map(b => [b.name, b.type]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  try { makePayload(live); } finally { pins.bindings = saved; }
});

test('baseline checks refuse drift', () => {
  const drifted = baseline(); drifted.modules[1] = module('member-home.mjs', 'changed');
  assert.throws(() => makePayload(drifted), /Module drift/);
  const flagged = baseline(); flagged.bindings.push({ name: pins.flag.name, type: 'plain_text', text: 'false' });
  assert.throws(() => makePayload(flagged), /Binding set changed/);
  const moved = baseline(); moved.bindings[1].service = 'my-mmd-next-lv-prod-other';
  assert.throws(() => makePayload(moved), /Origin binding changed/);
  const preview = baseline(); preview.urls = ['https://x.workers.dev'];
  assert.throws(() => makePayload(preview), /preview URLs/);
});

test('candidate must equal the baseline except the flag', () => {
  checkCandidate(baseline(), candidate());
  assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: [module('guide-notification-entry.js', 'other'), ...c.modules.slice(1)] }))), /Module differs/);
  assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.filter(b => b.name !== pins.flag.name) }))), /Flag binding missing/);
  assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, modules: c.modules.map(m => m.name === 'member-home.mjs' ? module('member-home.mjs') : m) }))), /Module differs: member-home/);
  assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, bindings: c.bindings.map(b => b.name === 'OPENAI_MODEL' ? { ...b, text: 'other' } : b) }))), /beyond the flag/);
  assert.throws(() => checkCandidate(baseline(), candidate(c => ({ ...c, annotations: {} }))), /annotation/);
});

test('Cloudflare client only allows the reviewed reads and writes', async () => {
  const calls = [];
  const fetcher = async (url, init) => { calls.push([url, init.method]); return new Response(JSON.stringify({ success: true, result: {} })); };
  const read = cloudflare('t', fetcher);
  await read(paths.deployments);
  await assert.rejects(read(paths.upload, { method: 'POST', body: makePayload(baseline()) }), /outside/);
  await assert.rejects(read('/accounts/x/workers/scripts/other/deployments'), /outside/);
  const write = cloudflare('t', fetcher, { write: true });
  await write(paths.upload, { method: 'POST', body: makePayload(baseline()) });
  const twoFlags = makePayload(baseline()); twoFlags.bindings.push({ name: 'OTHER', type: 'plain_text', text: 'x' });
  await assert.rejects(write(paths.upload, { method: 'POST', body: twoFlags }), /outside/);
  await assert.rejects(write(paths.deployments, { method: 'POST', body: { strategy: 'percentage', versions: [{ version_id: CAND, percentage: 50 }, { version_id: BASE, percentage: 50 }] } }), /outside/);
  assert.equal(calls.length, 2);
});

test('upload creates one inactive candidate and leaves traffic on the baseline', async () => {
  const { request, state } = fakeCloudflare();
  const result = await run({ operation: 'upload', request, report: () => {} });
  assert.equal(result.status, 'uploaded-not-promoted-verified');
  assert.equal(result.candidate, CAND);
  assert.deepEqual(state.writes.map(w => w[0]), ['upload']);
  assert.equal(state.active, BASE);
  const prepare = await run({ operation: 'prepare', request: fakeCloudflare().request });
  assert.equal(prepare.status, 'prepared-no-upload');
  await assert.rejects(run({ operation: 'upload', request: fakeCloudflare({ active: 'f5177057-c42e-4fdd-b35b-f1daeaa571ec' }).request }), /not on the pinned baseline/);
});

test('promote moves traffic, and rolls back to the baseline when smoke fails', async () => {
  const ok = fakeCloudflare();
  const result = await run({ operation: 'promote', candidate: CAND, request: ok.request, check: async () => {}, report: () => {} });
  assert.equal(result.status, 'promoted-smoke-passed');
  assert.equal(ok.state.active, CAND);

  const bad = fakeCloudflare();
  const reports = [];
  await assert.rejects(run({ operation: 'promote', candidate: CAND, request: bad.request, check: async () => { throw new Error('asset 404'); }, report: r => reports.push(r) }), /asset 404/);
  assert.deepEqual(bad.state.writes, [['deploy', CAND], ['deploy', BASE]]);
  assert.equal(bad.state.active, BASE);
  assert.match(reports.at(-1), /rolled-back/);

  const back = fakeCloudflare({ active: CAND });
  assert.equal((await run({ operation: 'rollback', candidate: CAND, request: back.request, report: () => {} })).status, 'rolled-back');
  assert.equal(back.state.active, BASE);
  await assert.rejects(run({ operation: 'rollback', candidate: CAND, request: fakeCloudflare().request }), /not on this candidate/);
});

test('smoke needs the old surface, the LINE handoff and the pinned origin release', async () => {
  const healthy = async url => {
    const path = new URL(url).pathname;
    if (path === '/webhooks/line') return Response.json({ ok: true, route: 'line_webhook', worker: pins.worker });
    if (path === '/webhooks/line/mms') return Response.json({ ok: true, route: 'mms_line_webhook', worker: pins.worker });
    if (path === '/member/kenji') return new Response(null, { status: 401 });
    if (path === '/my-mmd/') return new Response(null, { status: 303, headers: { location: '/member/liff?intent=status' } });
    if (path.endsWith('sigil-hero.webp')) return new Response('x', { headers: { 'x-mmd-next-lv-release': pins.origin.release } });
    return new Response('ok');
  };
  await smoke(healthy);
  await assert.rejects(smoke(async url => new URL(url).pathname.endsWith('.webp')
    ? new Response('x', { headers: { 'x-mmd-next-lv-release': 'other' } }) : healthy(url)), /origin release/);
  await assert.rejects(smoke(async url => new URL(url).pathname === '/my-mmd/' ? new Response('old home') : healthy(url)), /handoff/);
});
