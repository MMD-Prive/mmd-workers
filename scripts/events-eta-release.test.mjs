import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ACCOUNT, ZONE } from './admin-current-session-code-only.mjs';
import { ADDED, MIGRATION, PIN, buildEtaModule, createTransport, digest, modulesFor, release } from './events-eta-release.mjs';
import { travelFixture, MODEL } from '../shared/model-travel-fixtures.mjs';
import { resolveTravelEta } from '../shared/model-travel-store.mjs';

const SHA = 'a'.repeat(40), ROOT = `/accounts/${ACCOUNT}/workers/scripts/events-worker`;
const LIVE = Buffer.from(`export default {
  fetch: request => new Response('live ' + new URL(request.url).pathname),
  scheduled: (controller, env) => env.ticks.push(controller.cron),
};\nexport const helper = 1;\n`);
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const eta = await buildEtaModule();
// The reviewed live module is not in this public repository; a stand-in takes its place.
PIN.module_sha256 = digest(LIVE); PIN.version = uuid(1); PIN.deployment = uuid(101);

function cloudflare() {
  const binding = [{ name: 'AIRTABLE_API_KEY', type: 'secret_text' }, { name: 'AIRTABLE_BASE_ID', type: 'plain_text', text: 'app' }];
  const f = { writes: [], receipts: [], approvals: 0, smokes: 0, n: 1, drop: null, failWrite: false,
    settings: { logpush: false, observability: { enabled: false }, tail_consumers: null }, schedules: [{ cron: '*/15 * * * *', modified_on: 'x' }] };
  const version = (id, bindings, runtime, modules) => ({ id, modules, resources: { bindings, script: { etag: id, handlers: ['fetch', 'scheduled'] }, script_runtime: runtime } });
  f.versions = [version(uuid(1), binding, { compatibility_date: '2026-02-27', usage_model: 'standard' }, [{ name: 'model-eta-wrapper.js', bytes: LIVE }])];
  f.deployment = { id: uuid(101), strategy: 'percentage', versions: [{ version_id: uuid(1), percentage: 100 }] };
  const deploy = id => { f.deployment = { id: uuid(100 + ++f.n), strategy: 'percentage', versions: [{ version_id: id, percentage: 100 }] }; };
  f.call = async (path, { method = 'GET', body } = {}) => {
    if (method === 'GET') {
      if (path === ROOT + '/deployments') return { deployments: [f.deployment] };
      if (path === ROOT + '/versions') return { items: f.versions.map(({ id }) => ({ id })) };
      if (path === ROOT + '/script-settings') return structuredClone(f.settings);
      if (path === ROOT + '/schedules') return { schedules: f.schedules };
      if (path === ROOT + '/subdomain') return { enabled: true };
      if (path === `/zones/${ZONE}/workers/routes`) return [];
      const { modules, ...rest } = f.versions.find(({ id }) => path.includes(id));
      return path.endsWith('?include=modules') ? { id: rest.id, modules: modules.map(m => ({ name: m.name, content_base64: m.bytes.toString('base64') })) } : structuredClone(rest);
    }
    f.writes.push(`${method} ${path.slice(ROOT.length)}`);
    if (f.failWrite) throw new Error('no answer');
    if (path === ROOT + '/deployments') { deploy(JSON.parse(body).versions[0].version_id); return {}; }
    const metadata = JSON.parse(body.get('metadata')), latest = f.versions[0], id = uuid(++f.n + 1);
    f.metadata = metadata;
    const modules = [];
    for (const [name, value] of body) if (name !== 'metadata') modules.push({ name, bytes: Buffer.from(await value.arrayBuffer()) });
    const bindings = metadata.bindings.map(b => b.type === 'inherit' ? latest.resources.bindings.find(x => x.name === b.name) : b.class_name ? { ...b, namespace_id: 'f'.repeat(32) } : b)
      .filter(b => b.name !== f.drop);
    const runtime = { compatibility_date: metadata.compatibility_date, usage_model: metadata.usage_model, migration_tag: metadata.migrations?.new_tag };
    f.versions.unshift(version(id, bindings, runtime, modules));
    if (method === 'PUT') { deploy(id); return {}; }
    return { id };
  };
  f.run = (mode, change = {}) => release({ mode, sha: SHA, expected: { version: f.deployment.versions[0].version_id, deployment: f.deployment.id },
    call: f.call, build: async () => eta, approve: async () => { f.approvals++; f.onApprove?.(); }, smoke: async () => { f.smokes++; }, save: r => f.receipts.push(r), ...change });
  return f;
}

test('prepare adds the class, bucket and modules while the live module still serves everything', async () => {
  const f = cloudflare(), receipt = await f.run('prepare');
  assert.deepEqual(f.writes, ['PUT ?bindings_inherit=strict']);
  assert.deepEqual(f.metadata.migrations, MIGRATION);
  assert.deepEqual(f.metadata.bindings, [{ name: 'AIRTABLE_API_KEY', type: 'inherit' }, { name: 'AIRTABLE_BASE_ID', type: 'inherit' }, ...ADDED]);
  assert.deepEqual([f.metadata.logpush, f.metadata.observability, 'tail_consumers' in f.metadata], [false, { enabled: false }, false]);
  assert.equal(receipt.phase, 'complete');
  assert.equal(receipt.modules['model-eta-wrapper.js'], digest(LIVE));
  assert.equal(f.smokes, 1);
  assert.doesNotMatch(JSON.stringify(f.receipts), /"text"|secret/);
});

test('enable and disable switch only the entry module, without another migration', async () => {
  const f = cloudflare();
  const prepared = await f.run('prepare'); f.writes.length = 0;
  const enabled = await f.run('enable');
  assert.deepEqual(f.writes, ['POST /versions?bindings_inherit=strict', 'POST /deployments']);
  assert.equal(f.metadata.migrations, undefined);
  assert.ok(f.metadata.bindings.every(b => b.type === 'inherit') && f.metadata.bindings.length === 4);
  const disabled = await f.run('disable');
  assert.notEqual(enabled.modules['entry.js'], prepared.modules['entry.js']);
  assert.deepEqual(disabled.modules, prepared.modules);
  await assert.rejects(f.run('disable'), /must start from on/);
});

test('nothing is written when the baseline, order or configuration is not the reviewed one', async () => {
  const cases = {
    'other version': [f => f.run('prepare', { expected: { version: uuid(9), deployment: uuid(101) } }), /reviewed one/],
    'other code': [f => { f.versions[0].modules[0].bytes = Buffer.from('changed'); return f.run('prepare'); }, /reviewed baseline/],
    'enable first': [f => f.run('enable'), /must start from off/],
    'unknown mode': [f => f.run('toString'), /mode must be/],
    'newer upload': [f => { f.versions.unshift({ ...f.versions[0], id: uuid(7) }); return f.run('prepare'); }, /changed during/],
    'schedule drift': [f => { f.onApprove = () => { if (f.approvals === 2) f.schedules = [{ cron: '* * * * *' }]; }; return f.run('prepare'); }, /schedule changed/],
    'no approval': [f => f.run('prepare', { approve: async () => { throw new Error('not approved'); } }), /not approved/],
  };
  for (const [name, [run, reason]] of Object.entries(cases)) {
    const f = cloudflare();
    await assert.rejects(run(f), reason, name);
    assert.deepEqual(f.writes, [], name);
  }
});

test('an unclear write or a lost binding stops with a receipt and no second write', async () => {
  const lost = cloudflare(); lost.failWrite = true;
  await assert.rejects(lost.run('prepare'), /no answer/);
  assert.deepEqual([lost.writes.length, lost.receipts.at(-1).stopped_after], [1, 'write-attempted-outcome-unknown']);
  const dropped = cloudflare(); dropped.drop = 'AIRTABLE_API_KEY';
  await assert.rejects(dropped.run('prepare'), /configuration changed/);
  assert.deepEqual([dropped.writes.length, dropped.receipts.at(-1).stopped_after], [1, 'live-not-verified']);
  const staged = cloudflare(); await staged.run('prepare'); staged.writes.length = 0; staged.drop = 'ETA_INTENTS';
  await assert.rejects(staged.run('enable'), /missing binding/);
  assert.deepEqual(staged.writes, ['POST /versions?bindings_inherit=strict'], 'a bad upload is never promoted');
});

test('the transport refuses every other Cloudflare request', async () => {
  const call = createTransport('t', async () => Response.json({ success: true, result: 1 }));
  assert.equal(await call(ROOT + '/deployments'), 1);
  for (const [path, method] of [[ROOT, 'DELETE'], [ROOT + '/schedules', 'PUT'], [ROOT + '/secrets', 'GET'], [ROOT.replace('events', 'admin') + '/deployments', 'POST']])
    await assert.rejects(call(path, { method }), /outside this release/);
});

test('the composed modules send only the arrival-time route to the new code', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'events-eta-')), original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; rmSync(directory, { recursive: true, force: true }); });
  writeFileSync(join(directory, 'package.json'), '{"type":"module"}');
  const load = async target => {
    for (const { name, bytes } of modulesFor(target, LIVE, eta)) writeFileSync(join(directory, name), bytes);
    writeFileSync(join(directory, `${target}.js`), readFileSync(join(directory, 'entry.js')));
    return import(pathToFileURL(join(directory, `${target}.js`)).href);
  };
  const on = await load('on'), off = await load('off');
  const { env: travel, record } = travelFixture(), patches = [];
  Object.assign(record.fields, { model_session_state: 'en_route', location_name: 'Agreed Hotel Lobby' });
  delete record.fields.model_eta_minutes; delete record.fields.model_eta_updated_at;
  globalThis.fetch = async (url, init = {}) => {
    const request = new Request(url, init);
    if (request.method === 'GET') return Response.json({ records: [structuredClone(record)] });
    const { fields } = await request.json(); patches.push(fields); Object.assign(record.fields, fields);
    return Response.json(record);
  };
  const saved = new Map(), storage = { get: async k => saved.get(k), delete: async k => [k].flat().forEach(x => saved.delete(x)),
    put: async (k, v) => typeof k === 'string' ? saved.set(k, v) : Object.entries(k).forEach(e => saved.set(...e)), transaction: run => run(storage) };
  // Production has no bucket under the names the source normally uses.
  const env = { AIRTABLE_BASE_ID: 'app', AIRTABLE_API_KEY: 'test', CONFIRM_KEY: 'internal', ETA_TRAVEL_LEDGER: travel.PRIVATE_MODEL_MEDIA, ticks: [] };
  const coordinator = new on.EtaIntentCoordinator({ storage, blockConcurrencyWhile: run => run() }, env);
  env.ETA_INTENTS = { idFromName: name => name, get: () => coordinator };
  const post = (worker, path, body, token = 'internal') => worker.default.fetch(new Request('https://events.test' + path, { method: 'POST', headers: { 'X-Internal-Token': token }, body: JSON.stringify(body) }), env, {});
  const path = '/__internal/model/session/eta', base = { session_id: record.fields.session_id, model_record_id: MODEL };
  const first = { ...base, eta_minutes: 15, intent_key: 'release-intent-0001', expected_eta_updated_at: null };

  assert.equal(await (await post(off, path, first)).text(), 'live ' + path);
  for (const other of ['/health', path + '/current', '/__internal/model/session/new-job-notification'])
    assert.equal(await (await post(on, other, {})).text(), 'live ' + other);
  on.default.scheduled({ cron: '*/15 * * * *' }, env); assert.equal(env.ticks.length, 1);
  assert.equal((await post(on, path, first, 'wrong')).status, 401);
  assert.deepEqual(patches, []);

  const saved1 = await (await post(on, '//__internal/model/session/eta/', first)).json();
  assert.equal(saved1.ok, true, JSON.stringify(saved1));
  assert.equal((await (await post(on, path, first)).json()).eta_updated_at, saved1.eta_updated_at);
  const report = { report_id: 'release-report-0001', current_place: 'Other lobby', transport_mode: 'grab_taxi', eta_minutes: 20 };
  const second = await (await post(on, path, { ...base, eta_minutes: 20, agreed_location: 'Agreed Hotel Lobby', expected_eta_updated_at: saved1.eta_updated_at, location_report: report })).json();
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.deepEqual(patches.map(fields => Object.keys(fields).sort()), Array(2).fill(['model_eta_minutes', 'model_eta_updated_at']));
  assert.equal((await resolveTravelEta(travel, record)).location_report.current_place, 'Other lobby');
});
