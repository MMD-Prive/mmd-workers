import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { candidate, deploymentWriter, promote, publicSmoke } from './promote-844.mjs';
import { paths } from './upload-only.mjs';
import { pins } from './validate.mjs';

test('the only write is a traffic change on the reviewed Worker and version pair', async () => {
  const requests = [];
  const write = deploymentWriter('fixture', async (url, req) => {
    requests.push({ url, method: req.method, body: JSON.parse(req.body) });
    return Response.json({ success: true, result: {} });
  });
  const reason = 'Kenji NEXT LV v844 promotion run 55';
  await assert.rejects(write('747a4e20-e2c0-4774-bb6b-4d88eab9b28a', reason), /outside/);
  await write(candidate, reason);
  const [request] = requests;
  assert.equal(requests.length, 1);
  assert.match(request.url, /\/scripts\/member-dashboard-chat-worker\/deployments$/);
  assert.equal(request.method, 'POST');
  assert.deepEqual(request.body.versions, [{ version_id: candidate, percentage: 100 }]);
});

test('rollback requires exact v844 deployment ownership and restores the pinned baseline once', async () => {
  const id = '9e00e00e-0e00-4e00-a000-000000000001';
  const restored = '9e00e00e-0e00-4e00-a000-000000000002';
  let current = { id, versions: [{ version_id: candidate, percentage: 100 }], annotations: { 'workers/message': 'Kenji NEXT LV v844 promotion run 55' } };
  const writes = [];
  let smokeChecks = 0;
  const args = {
    runId: '56',
    request: async endpoint => {
      assert.equal(endpoint, paths.deployments);
      return { deployments: [current] };
    },
    write: async (version, message) => {
      writes.push({ version, message });
      current = { id: restored, versions: [{ version_id: version, percentage: 100 }] };
      return current;
    },
    smoke: async () => { smokeChecks++; },
    report: () => {},
  };
  await assert.rejects(promote({ ...args, rollbackDeployment: restored }), /active deployment is not/);
  assert.equal(writes.length, 0);
  await promote({ ...args, rollbackDeployment: id });
  assert.deepEqual(writes, [{ version: pins.id, message: 'Kenji NEXT LV v844 rollback run 56' }]);
  assert.equal(smokeChecks, 1);
});

test('the Cloudflare rule is limited to www Kenji page navigation', () => {
  const rule = JSON.parse(readFileSync(new URL('./kenji-www-to-apex.json', import.meta.url), 'utf8'));
  assert.equal(rule.action, 'redirect');
  assert.equal(rule.expression, '(http.host eq "www.mmdbkk.com" and http.request.uri.path in {"/member/kenji" "/member/kenji/"} and http.request.method in {"GET" "HEAD"})');
  assert.deepEqual(rule.action_parameters.from_value, {
    target_url: { value: 'https://mmdbkk.com/member/kenji' },
    status_code: 302,
    preserve_query_string: false,
  });
});

test('public checks assert the www redirect, apex page, both BFF hosts, health ownership and LIFF return', async () => {
  const calls = [];
  const fixture = async (url, options) => {
    const parsed = new URL(url);
    calls.push([parsed.hostname, parsed.pathname, options.method ?? 'GET']);
    if (parsed.hostname.startsWith('www.') && ['/member/kenji', '/member/kenji/'].includes(parsed.pathname)) {
      return Response.redirect('https://mmdbkk.com/member/kenji', 302);
    }
    if (parsed.pathname === '/member/kenji' || parsed.pathname === '/api/member/kenji/chat') {
      return new Response(null, { status: 401 });
    }
    if (parsed.pathname.startsWith('/webhooks/line')) {
      return Response.json({ ok: true, worker: 'member-dashboard-chat-worker', route: parsed.pathname.endsWith('/mms') ? 'mms_line_webhook' : 'line_webhook' });
    }
    if (parsed.pathname === '/member/liff' && parsed.hostname.startsWith('www.')) {
      return Response.redirect('https://mmdbkk.com/member/liff?intent=status', 303);
    }
    return new Response('fixture');
  };
  await publicSmoke(fixture);
  for (const host of ['mmdbkk.com', 'www.mmdbkk.com']) {
    assert.ok(calls.some(([n, p, m]) => n === host && p === '/member/kenji' && m === 'GET'));
    assert.ok(calls.some(([n, p, m]) => n === host && p === '/api/member/kenji/chat' && m === 'POST'));
  }
  assert.ok(calls.some(([n, p, m]) => n === 'www.mmdbkk.com' && p === '/member/kenji/' && m === 'HEAD'));
  await assert.rejects(publicSmoke((url, o) => url === 'https://www.mmdbkk.com/member/kenji'
    ? Promise.resolve(Response.redirect('https://www.mmdbkk.com/member/kenji/', 302))
    : fixture(url, o)), /www Kenji redirect target/);
  await assert.rejects(publicSmoke((url, o) => url.endsWith('/webhooks/line/mms')
    ? Promise.resolve(Response.json({ ok: true, worker: 'different-worker', route: 'mms_line_webhook' }))
    : fixture(url, o)), /mms_line_webhook/);
});
