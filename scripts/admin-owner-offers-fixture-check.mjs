// Opens the two pages and saves a price and a promotion against a candidate bundle.
// No network, no real records.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://offline.invalid', PATH = '/internal/admin/work/promotions';

export async function checkOwnerOffersCandidate(candidate) {
  const dir = mkdtempSync(join(tmpdir(), 'owner-offers-')), network = globalThis.fetch;
  try {
    const file = join(dir, 'candidate.mjs');
    const name = base => candidate.match(new RegExp(`^(?:async )?function (${base}\\d*)\\(`, 'm'))[1];
    writeFileSync(file, candidate + `\nexport const checkedOwnerOffers = { page: ${name('isByYourRequestAdminPage')}, api: ${name('isByYourRequestAdminApi')}, promotions: ${name('handleByYourRequestAdmin')}, payments: ${name('handleMoneyControlWorkerHome')} };\n`, { mode: 0o600 });
    globalThis.fetch = () => { throw new Error('unexpected network request'); };
    const { checkedOwnerOffers: checked } = await import(pathToFileURL(file).href);
    assert.deepEqual([checked.page(PATH), checked.api(PATH, 'POST'), checked.api(PATH, 'DELETE'), checked.page(PATH + '/x')], [true, true, false, false]);

    let saved = null;
    const rows = { standard: { code: 'standard', price: 1199, renew_price: 1000 }, premium: { code: 'premium', price: 2999, renew_price: 2500 } };
    const env = { AIRTABLE_API_KEY: 'offline-fixture', AIRTABLE_BASE_ID: 'app-test',
      LINE_SLIP_EVIDENCE: { async get() { return saved && { etag: 'e', text: async () => saved }; }, async put(key, value) { saved = value; return { etag: 'e' }; } },
      AIRTABLE_HTTP: { async fetch(request) {
        const url = new URL(request.url), id = url.pathname.split('/')[4];
        if (request.method === 'PATCH') { Object.assign(rows[id], (await request.json()).fields); return Response.json({ id }); }
        const code = /"(\w+)"/.exec(url.searchParams.get('filterByFormula'))[1];
        return Response.json({ records: [{ id: code, fields: rows[code] }] });
      } } };
    const owner = { id: 'per', role: 'owner' };
    const open = (query = '', actor = owner) => checked.promotions(new Request(ORIGIN + PATH + query), env, actor);
    const send = (body, actor = owner) => checked.promotions(new Request(ORIGIN + PATH, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, actor);
    const page = await open();
    assert.equal(page.status, 200);
    assert.match(await page.text(), /ราคาและโปรโมชัน/);
    assert.equal((await open('', null)).status, 403);
    const before = await (await open('?data=1')).json();
    assert.deepEqual([before.revision, before.prices.find(row => row.package_code === 'standard').signup_thb], [0, 1199]);
    const price = { action: 'set_price', revision: 0, audience: 'signup', package_code: 'standard', amount_thb: 1290 };
    assert.equal((await send(price, { id: 'a', role: 'admin' })).status, 403);
    assert.equal(saved, null, 'a refused change must write nothing');
    assert.equal((await send(price)).status, 200);
    assert.equal(rows.standard.price, 1290);
    const day = offset => new Date(Date.now() + offset * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
    const promoted = await send({ action: 'create', revision: 1, name: 'x', audience: 'signup', package_code: 'premium', bonus: { unit: 'days', amount: 30 }, first_day: day(2), last_day: day(9) });
    assert.equal(promoted.status, 200, await promoted.clone().text());
    assert.equal((await promoted.json()).items.length, 1);

    const payments = query => checked.payments(new Request(ORIGIN + '/internal/admin/payments' + query));
    assert.equal(payments('').headers.get('x-mmd-route-owner'), 'admin-worker-payments-workspace');
    assert.equal(payments('?proof_id=1').headers.get('x-mmd-route-owner'), 'admin-worker-money-control-home');
  } finally {
    globalThis.fetch = network;
    rmSync(dir, { recursive: true, force: true });
  }
}
