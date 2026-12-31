import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleModelHelpApi } from './src/model-help-api.js';
import { decideSafetyAlert, jobTime, runModelSafetyWatch } from './src/model-safety-watch.js';
import { memoryR2 } from '../shared/test/payment-memory-r2.mjs';
import { helpClientModule } from '../scripts/build-model-console-help.mjs';

const MODEL = 'recModelAAAAAAAAA', OTHER = 'recModelBBBBBBBBB', NOW = Date.parse('2026-12-31T14:20:00Z'); // 21:20 ICT
const base = { session_id: 'sess-1', model_name: 'ธีร์ <b>', 'Canonical Model': [MODEL], job_date: '2026-12-31',
  start_time: '2026-12-31T12:00:00.000Z', end_time: '2026-12-31T14:00:00.000Z', location_name: 'ร้านทดสอบ', model_session_state: 'work_started' };

async function world(run, { fields = {}, telegram = () => Response.json({ telegram: { ok: true } }), airtable } = {}) {
  const original = globalThis.fetch, sent = [], record = { id: 'recSession00000001', fields: { ...base, ...fields } };
  const env = { AIRTABLE_BASE_ID: 'app', AIRTABLE_API_KEY: 'test', MODEL_RECONFIRM_OWNER_CHAT_ID: '12345', AUTH_SERVICE_STUDIO_TO_TELEGRAM: 'test',
    TELEGRAM_INTERNAL_SEND_URL: 'https://telegram.test/send', PRIVATE_MODEL_MEDIA: memoryR2(), MODEL_SAFETY_WATCH_ENABLED: 'true' };
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (request.url.startsWith('https://telegram.test')) { sent.push(await request.json()); return telegram(sent.length); }
    if (airtable) return airtable(request, record);
    return Response.json({ records: [structuredClone(record)] });
  };
  try { return await run({ env, sent, record }); } finally { globalThis.fetch = original; }
}
const ask = (env, { body = { session_id: 'sess-1' }, model = MODEL, origin = 'https://mmdbkk.com', auth = true } = {}) => handleModelHelpApi(
  new Request('https://mmdbkk.com/v1/model/session/help', { method: 'POST', headers: { origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, null,
  async () => auth ? { ok: true, payload: { model_record_id: model } } : { ok: false, status: 401, error: 'model_session_required' }, () => true, NOW);

test('help reaches the owner with the job, escaped, and is recorded', () => world(async ({ env, sent }) => {
  const response = await ask(env);
  assert.equal(response.status, 200); assert.equal((await response.json()).delivered, true);
  assert.equal(sent.length, 1); assert.equal(sent[0].chat_id, '12345');
  assert.match(sent[0].text, /ร้านทดสอบ/); assert.match(sent[0].text, /21:20/); assert.match(sent[0].text, /ธีร์ &lt;b&gt;/);
  assert.equal([...env.PRIVATE_MODEL_MEDIA.objects.keys()].filter(key => key.startsWith('model-help/v1/')).length, 1);
}));
test('help is still sent when the job cannot be read or the body is broken', async () => {
  await world(async ({ env, sent }) => { assert.equal((await ask(env)).status, 200); assert.match(sent[0].text, new RegExp(MODEL)); },
    { airtable: () => new Response('down', { status: 500 }) });
  await world(async ({ env, sent }) => { assert.equal((await ask(env, { body: '{bad' })).status, 200); assert.equal(sent.length, 1); });
});
test('another model never exposes this job, but the alert still goes out', () => world(async ({ env, sent }) => {
  assert.equal((await ask(env, { model: OTHER })).status, 200);
  assert.doesNotMatch(sent[0].text, /ร้านทดสอบ|sess-1/); assert.match(sent[0].text, new RegExp(OTHER));
}));
test('a lost reply is retried once, and failure is never reported as delivered', async () => {
  await world(async ({ env, sent }) => { assert.equal((await ask(env)).status, 200); assert.equal(sent.length, 2); },
    { telegram: n => { if (n === 1) throw new Error('lost'); return Response.json({ telegram: { ok: true } }); } });
  await world(async ({ env, sent }) => { const r = await ask(env), b = await r.json(); assert.equal(r.status, 503); assert.equal(b.ok, false); assert.equal(b.delivered, false); assert.equal(sent.length, 2); },
    { telegram: () => Response.json({ telegram: { ok: false } }) });
  await world(async ({ env, sent }) => { delete env.MODEL_RECONFIRM_OWNER_CHAT_ID; const r = await ask(env); assert.equal(r.status, 503); assert.equal((await r.json()).status, 'owner_destination_missing'); assert.equal(sent.length, 0); });
});
test('signed-out and cross-site requests send nothing', () => world(async ({ env, sent }) => {
  assert.equal((await ask(env, { auth: false })).status, 401); assert.equal((await ask(env, { origin: 'https://evil.test' })).status, 403); assert.equal(sent.length, 0);
}));

const at = (state, minutes, extra = {}) => decideSafetyAlert({ ...base, model_session_state: state, ...extra }, Date.parse(['confirmed', 'en_route', 'nearby'].includes(state) ? base.start_time : base.end_time) + minutes * 60000);
test('quiet-model timing', () => {
  assert.equal(at('en_route', 14).reason, 'on_time');
  assert.deepEqual([at('en_route', 15).kind, at('en_route', 15).level, at('en_route', 30).level], ['not_arrived', 1, 2]);
  assert.equal(at('confirmed', 15).kind, 'not_arrived');
  assert.deepEqual([at('work_started', 15).kind, at('work_finished', 30).level], ['not_separated', 2]);
  assert.equal(at('arrived', -10).reason, 'on_time'); assert.equal(at('work_started', 180).reason, 'stale');
  for (const state of ['separated', 'cancelled', 'completed', 'pending_confirmation']) assert.equal(at(state, 30).action, 'skip');
  assert.equal(at('work_started', 20, { session_state: 'confirmed' }).action, 'alert', 'conflicting fields must not silence it');
  assert.equal(at('work_started', 20, { end_time: null }).reason, 'end_time_unreadable');
  assert.equal(jobTime('19:00', '2026-12-31'), Date.parse('2026-12-31T19:00:00+07:00'));
  const late = { ...base, start_time: '22:00', end_time: '01:00' };
  assert.equal(decideSafetyAlert(late, Date.parse('2026-12-31T23:30:00+07:00')).reason, 'on_time');
  assert.equal(decideSafetyAlert(late, Date.parse('2027-01-01T01:15:00+07:00')).kind, 'not_separated');
});
test('watch is off by default and alerts once per level', async () => {
  await world(async ({ env, sent }) => { delete env.MODEL_SAFETY_WATCH_ENABLED; assert.equal((await runModelSafetyWatch(env, { now: NOW })).enabled, false); assert.equal(sent.length, 0); });
  await world(async ({ env, sent }) => {
    assert.equal((await runModelSafetyWatch(env, { now: NOW })).alerted, 1);
    assert.equal((await runModelSafetyWatch(env, { now: NOW + 5 * 60000 })).alerted, 0);
    assert.equal((await runModelSafetyWatch(env, { now: NOW + 15 * 60000 })).alerted, 1);
    assert.equal(sent.length, 2); assert.match(sent[0].text, /แยกย้ายแล้ว/); assert.match(sent[1].text, /ครั้งที่ 2[\s\S]*191/);
  });
});
test('watch retries a failed alert and reports unreadable jobs', async () => {
  await world(async ({ env, sent }) => {
    assert.equal((await runModelSafetyWatch(env, { now: NOW })).errors, 1);
    assert.equal((await runModelSafetyWatch(env, { now: NOW + 5 * 60000 })).alerted, 1); assert.equal(sent.length, 2);
  }, { telegram: n => { if (n === 1) throw new Error('lost'); return Response.json({ telegram: { ok: true } }); } });
  await world(async ({ env }) => { const r = await runModelSafetyWatch(env, { now: NOW }); assert.equal(r.ok, false); assert.equal(r.error, 'sessions_unavailable'); },
    { airtable: () => new Response('down', { status: 500 }) });
});
test('watch stays quiet when the model answers just before the alert', () => {
  let reads = 0;
  return world(async ({ env, sent }) => { assert.equal((await runModelSafetyWatch(env, { now: NOW })).alerted, 0); assert.equal(sent.length, 0); },
    { airtable: (_, record) => Response.json({ records: [{ ...record, fields: { ...record.fields, model_session_state: reads++ ? 'separated' : 'work_started' } }] }) });
});
test('the served help button matches its source', () => assert.equal(fs.readFileSync(new URL('../model-console-page-worker/src/model-help-client.js', import.meta.url), 'utf8'), helpClientModule()));
