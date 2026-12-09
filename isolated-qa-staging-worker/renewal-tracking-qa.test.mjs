import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./staging-entry-test-loader.mjs', import.meta.url);
const { default: entry, withRenewalTracking } = await import('./dist/entry3250.mjs');
const { subjectDigest } = await import('./dist/private-handoff/customer-identity.mjs');
const { prepareRenewalPreview } = await import('./renewal-preview-fixtures.mjs');
const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const tracking = '/my-mmd/renewal-tracking/';
const subjects = ['U' + 'a'.repeat(32), 'U' + 'b'.repeat(32)];
const keys = await Promise.all(subjects.map(async s => subjectDigest('kenji-cta/checkout/v2:' + await subjectDigest(s))));

const fixture = (member, step) => {
  const link = { member, ref: 'mock-renewal', payment: 'mock-payment' };
  return {
    ...link, fixture: true, evidence: { ...link, status: step === 3 ? 'verified' : 'received' },
    result: step === 1 ? null : { ...link, status: step === 2 ? 'pending_review' : 'paid', verified: step === 3 },
    entitlement: step !== 3 ? null : { ...link, status: 'materialized', expiresOn: '2030-12-31' },
  };
};

test('built staging entry: LIFF start, MY MMD Home, same-account-only tracking', async t => {
  const objects = new Map();
  const rows = new Map();
  const reads = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === 'https://api.line.me/oauth2/v2.1/verify') {
      const index = Number(options.body.get('id_token'));
      return Response.json({ aud: '12345', sub: subjects[index], exp: Math.floor(Date.now() / 1000) + 900 });
    }
    if (url.hostname === 'api.airtable.com') {
      const client = ['qa-a', 'qa-b'].find(id => url.searchParams.get('filterByFormula') === '{QA Client}=' + JSON.stringify(id));
      assert.ok(client);
      return Response.json({ records: [{ fields: { 'QA Client': client, Active: true, Home: 'Curated' } }] });
    }
    assert.fail('Unexpected outbound request: ' + url.origin);
  });
  const env = {
    QA_ENABLED: 'true', QA_LINE_SUBJECT: subjects[0], QA_LIFF_ID: '12345-qa', QA_LINE_CHANNEL_ID: '12345',
    QA_AUTH_RESOLVER_SECRET: 'fixture'.repeat(5), QA_AUTH: {}, PRIVATE_HANDOFF_QA: 'true',
    PRIVATE_QA_CLIENT_BY_SUBJECT: { [subjects[0]]: 'qa-a', [subjects[1]]: 'qa-b' },
    QA_STORAGE: {
      get: async key => objects.has(key) ? new Response(objects.get(key)) : null,
      put: async (key, value) => { objects.set(key, value); return {}; },
    },
  };
  const app = withRenewalTracking(entry, async account => { reads.push(account); return rows.get(account); });
  const ctx = { waitUntil() {} };
  const request = (path, cookie = '', method = 'GET') =>
    new Request(new URL(path, origin), { method, headers: { Cookie: cookie } });
  const get = (path, cookie, method) => app.fetch(request(path, cookie, method), env, ctx);
  const login = async index => {
    const res = await app.fetch(new Request(origin + '/member/api/liff/start', {
      method: 'POST', headers: { Origin: origin }, body: JSON.stringify({ id_token: String(index) }),
    }), env, ctx);
    assert.equal(res.status, 200);
    return res.headers.get('Set-Cookie').split(';')[0];
  };

  assert.equal((await get('/my-mmd/home')).status, 303);
  assert.equal((await get(tracking)).status, 404);
  assert.deepEqual(reads, []);
  const a = await login(0);
  const b = await login(1);
  assert.equal((await get('/my-mmd/entry', a)).status, 200);
  assert.doesNotMatch(await (await get('/my-mmd/home', a)).text(), /ติดตามผลการต่ออายุ/);

  for (const step of [1, 2, 3]) {
    rows.set(keys[0], fixture(keys[0], step));
    const home = await get('/my-mmd/home', a);
    assert.equal(home.status, 200);
    assert.equal((await home.text()).match(/href="([^"]+)">ติดตามผลการต่ออายุ/)[1], tracking);
    const result = await get(tracking, a);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('Cache-Control'), 'private, no-store');
    const body = await result.text();
    assert.match(body, new RegExp('aria-current="step">0' + step));
    assert.equal(body.includes('2030-12-31'), step === 3);
    assert.ok(!body.includes(keys[0]) && !body.includes('mock-payment'));
  }
  rows.set(keys[1], fixture(keys[0], 3)); // force a wrong-owner response from the fixture reader
  assert.doesNotMatch(await (await get('/my-mmd/home', b)).text(), /ติดตามผลการต่ออายุ/);
  assert.equal((await get(tracking, b)).status, 404);
  assert.equal((await get(tracking + '?variant=private&ref=mock-renewal', b)).status, 404);
  rows.set(keys[1], fixture(keys[1], 1));
  assert.match(await (await get(tracking, b)).text(), /aria-current="step">01/);
  rows.get(keys[0]).entitlement.ref = 'different-renewal';
  assert.equal((await get(tracking, a)).status, 404);
  assert.equal((await get(tracking, a, 'POST')).status, 405);
  assert.notEqual((await get('https://mmdbkk.com' + tracking, a)).status, 200);
  assert.notEqual((await entry.fetch(request(tracking, a), env, ctx)).status, 200);
  {
    assert.equal(prepareRenewalPreview(entry), entry);
    for (const [i, stage] of ['received', 'review', 'complete'].entries()) {
      const preview = prepareRenewalPreview(entry, {enabled:true,cases:[{account:keys[0],stage}]});
      const ownHome = await preview.fetch(request('/my-mmd/home', a), env, ctx);
      assert.match(await ownHome.text(), /ติดตามผลการต่ออายุ/);
      const own = await preview.fetch(request(tracking, a), env, ctx);
      assert.equal(own.status, 200);
      const body = await own.text();
      assert.match(body, new RegExp('aria-current="step">0' + (i + 1)));
      assert.equal(body.includes('2030-12-31'), i === 2);
      const otherHome = await preview.fetch(request('/my-mmd/home', b), env, ctx);
      assert.doesNotMatch(await otherHome.text(), /ติดตามผลการต่ออายุ/);
      assert.equal((await preview.fetch(request(tracking, b), env, ctx)).status, 404);
    }
  }
});
