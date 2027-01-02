import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./staging-entry-test-loader.mjs', import.meta.url);
import { stagingBindings, browser, homePath } from './staging-browser-fixture.mjs';
import { withRenewalTracking } from './renewal-tracking-qa.mjs';
const { default: entry } = await import('./dist/entry3250.mjs');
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
    ...stagingBindings(),
  };
  const app = withRenewalTracking(entry, async account => { reads.push(account); return rows.get(account); });
  const ctx = { waitUntil() {} };
  const request = (path, cookie = '', method = 'GET') =>
    new Request(new URL(path, origin), { method, headers: { Cookie: cookie } });
  const get = (path, cookie, method) => app.fetch(request(path, cookie, method), env, ctx);
  const login = index => browser(app,env).start(String(index));
  async function openHome(worker, cookie) {
    const redirect = await worker.fetch(request('/my-mmd/home',cookie),env,ctx);
    assert.equal(redirect.status,303);
    assert.equal(redirect.headers.get('location'),origin+homePath);
    const page = await worker.fetch(request(homePath,cookie),env,ctx);
    assert.equal(page.status,200);
    assert.match(await page.clone().text(), /src="_qa-points-next-runtime\.js"/);
    return page;
  }

  assert.equal((await get('/my-mmd/home')).status, 303);
  assert.equal((await get(tracking)).status, 404);
  assert.deepEqual(reads, []);
  const a = await login(0);
  const b = await login(1);
  assert.equal((await get('/my-mmd/entry', a)).status, 200);
  assert.doesNotMatch(await (await openHome(app, a)).text(), /ติดตามผลการต่ออายุ/);

  for (const step of [1, 2, 3]) {
    rows.set(keys[0], fixture(keys[0], step));
    const home = await openHome(app, a);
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
  assert.doesNotMatch(await (await openHome(app, b)).text(), /ติดตามผลการต่ออายุ/);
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
      const ownHome = await openHome(preview, a);
      assert.match(await ownHome.text(), /ติดตามผลการต่ออายุ/);
      const own = await preview.fetch(request(tracking, a), env, ctx);
      assert.equal(own.status, 200);
      const body = await own.text();
      assert.match(body, new RegExp('aria-current="step">0' + (i + 1)));
      assert.equal(body.includes('2030-12-31'), i === 2);
      const otherHome = await openHome(preview, b);
      assert.doesNotMatch(await otherHome.text(), /ติดตามผลการต่ออายุ/);
      assert.equal((await preview.fetch(request(tracking, b), env, ctx)).status, 404);
    }
  }
});
