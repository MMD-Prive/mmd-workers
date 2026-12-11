import assert from 'node:assert/strict';
import test from 'node:test';
import { describeBinding, inspect, readOnlyRequest } from './my-mmd-live-gateway-inspect.mjs';

const b64 = text => Buffer.from(text).toString('base64');
const live = {
  '/workers/scripts/member-dashboard-chat-worker/deployments': { deployments: [
    { id: 'old', created_on: '2026-12-01T00:00:00Z', versions: [{ version_id: 'v-old', percentage: 100 }] },
    { id: 'dep', created_on: '2026-12-08T22:39:46Z', versions: [{ version_id: 'v-live', percentage: 100 }] },
  ] },
  '/workers/workers/0879743e79f14eb1999a93cabe328397/versions/v-live?include=modules': {
    id: 'v-live', main_module: 'guide-notification-entry.js',
    modules: [
      { name: 'guide-notification-entry.js', content_type: 'application/javascript+module', content_base64: b64('main') },
      { name: 'my-mmd-next-lv-pinned-origin.js', content_type: 'application/javascript+module', content_base64: b64('origin') },
      { name: 'my-mmd-production-next-lv.js', content_type: 'application/javascript+module', content_base64: b64('route') },
      { name: 'member-home.mjs', content_type: 'application/javascript+module', content_base64: b64('home') },
      { name: 'home-art.mjs', content_type: 'application/javascript+module', content_base64: b64('x'.repeat(70 * 1024)) },
      { name: 'guide-notification-entry.js.map', content_type: 'application/source-map', content_base64: b64('{}') },
    ],
    bindings: [
      { name: 'LINE_CHANNEL_SECRET', type: 'secret_text' },
      { name: 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED', type: 'plain_text', text: 'false' },
      { name: 'OTHER_VAR', type: 'plain_text', text: 'not-reported' },
      { name: 'MY_MMD_NEXT_LV_ORIGIN', type: 'service', service: 'my-mmd-next-lv-prod-cfc4d4d3160f9ae8' },
    ],
  },
};

test('reports the live version, keeps secrets out and saves only the main and Next LV modules', async () => {
  const seen = [];
  const { report, nextLv } = await inspect(async path => { seen.push(path); return live[path]; });
  assert.equal(report.version, 'v-live');
  assert.equal(report.deployment, 'dep');
  assert.deepEqual(nextLv.map(m => [m.name, m.content.toString()]), [['guide-notification-entry.js', 'main'], ['my-mmd-next-lv-pinned-origin.js', 'origin'], ['my-mmd-production-next-lv.js', 'route'], ['member-home.mjs', 'home']]);
  assert.ok(report.modules.every(m => !('content' in m) && m.sha256.length === 64));
  assert.deepEqual(report.bindings.find(b => b.name === 'LINE_CHANNEL_SECRET'), { name: 'LINE_CHANNEL_SECRET', type: 'secret_text' });
  assert.equal(report.bindings.find(b => b.name === 'OTHER_VAR').text, undefined);
  assert.equal(report.bindings.find(b => b.name === 'MY_MMD_PRODUCTION_NEXT_LV_ENABLED').text, 'false');
  assert.equal(report.bindings.find(b => b.name === 'MY_MMD_NEXT_LV_ORIGIN').service, 'my-mmd-next-lv-prod-cfc4d4d3160f9ae8');
  assert.equal(seen.length, 2);
});

test('refuses split traffic and anything but Workers GET reads', async () => {
  const split = { ...live, '/workers/scripts/member-dashboard-chat-worker/deployments': { deployments: [
    { id: 'dep', created_on: '2026-12-08T00:00:00Z', versions: [{ version_id: 'a', percentage: 90 }, { version_id: 'b', percentage: 10 }] },
  ] } };
  await assert.rejects(inspect(async path => split[path]), /split/);
  assert.throws(() => readOnlyRequest(''), /MMD_CLOUDFLARE_WORKERS_READ_TOKEN/);
  const calls = [];
  const request = readOnlyRequest('t', async (url, init) => { calls.push([url, init.method]); return new Response(JSON.stringify({ success: true, result: 1 })); });
  await assert.rejects(request('/zones/x'), /Workers read scope/);
  assert.equal(await request('/workers/scripts/x/deployments'), 1);
  assert.deepEqual(calls.map(c => c[1]), ['GET']);
  assert.equal(describeBinding({ name: 'S', type: 'secret_key', text: 'x' }).text, undefined);
});
