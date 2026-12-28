import test from 'node:test';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { renderMmsAdminPage } from './src/mms-admin-page.js';
import { MMS_QUOTE_UI_MARKER, wireMmsQuoteUi } from './src/mms-admin-quote-ui.js';
import { handleMmsAdminRequest } from './src/mms-admin-runtime.js';

const PRE = 'mmspre_' + '1'.repeat(24);
const url = `https://mmdbkk.com/v1/admin/mms/prebookings/${PRE}`;
const headers = { authorization: 'Bearer synthetic', 'content-type': 'application/json' };

test('pricing panel is wired once and parses', () => {
  const once = wireMmsQuoteUi(renderMmsAdminPage());
  assert.equal(wireMmsQuoteUi(once), once);
  assert.ok(once.includes(MMS_QUOTE_UI_MARKER));
  for (const m of once.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Script(m[1]));
});

test('quote needs admin sign-in and same origin, then reaches only mms-worker', async () => {
  const seen = [];
  const env = { ADMIN_BEARER: 'synthetic', MMS_WORKER: { fetch: async (r) => { seen.push([r.method, new URL(r.url).pathname]); return Response.json({ ok: true, data: {} }); } } };
  assert.equal((await handleMmsAdminRequest(new Request(`${url}/quote`), env)).status, 401);
  assert.equal((await handleMmsAdminRequest(new Request(`${url}/quote`, { method: 'POST', headers: { ...headers, origin: 'https://evil.example' }, body: '{}' }), env)).status, 403);
  assert.equal((await handleMmsAdminRequest(new Request(`${url}/quote`, { method: 'DELETE', headers }), env)).status, 405);
  assert.equal(seen.length, 0);
  assert.equal((await handleMmsAdminRequest(new Request(`${url}/quote`, { headers }), env)).status, 200);
  assert.deepEqual(seen, [['GET', `/internal/mms/admin/prebookings/${PRE}/quote`]]);
});

test('retired MMD job path refuses new bookings', async () => {
  const env = { ADMIN_BEARER: 'synthetic', MMS_WORKER: { fetch: async () => Response.json({ ok: true, applications: [], therapists: [], prebookings: [{ prebooking_id: PRE, status: 'Confirmed' }] }) } };
  const response = await handleMmsAdminRequest(new Request(`${url}/job`, { method: 'POST', headers, body: JSON.stringify({ amount_thb: 2500, payment_type: 'deposit' }) }), env);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, 'mms_job_uses_quote');
});
