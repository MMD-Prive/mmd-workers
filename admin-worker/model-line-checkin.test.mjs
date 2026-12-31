import test from 'node:test';
import assert from 'node:assert/strict';
import { handleModelTap } from './src/model-tap-api.js';
import { tapPage } from '../shared/model-line-page.mjs';
import { runModelSafetyWatch } from './src/model-safety-watch.js';
import { memoryR2 } from '../shared/test/payment-memory-r2.mjs';

const MODEL = 'recModelAAAAAAAAA', LINE = 'U' + 'a'.repeat(32), START = Date.parse('2026-12-31T12:00:00Z'), END = START + 2 * 3600000, MIN = 60000;
async function world(run, { fields = {}, line = LINE, push = 200, telegram = true, on = 'true' } = {}) {
  const original = globalThis.fetch, pushed = [], sent = [], writes = [];
  const record = { id: 'recSession00000001', fields: { session_id: 'sess-1', model_name: 'ธีร์', 'Canonical Model': [MODEL], job_date: '2026-12-31',
    start_time: new Date(START).toISOString(), end_time: new Date(END).toISOString(), location_name: 'ร้านทดสอบ', model_session_state: 'confirmed', ...fields } };
  const env = { AIRTABLE_BASE_ID: 'app', AIRTABLE_API_KEY: 'test', AIRTABLE_TABLE_MODELS: 'tblModels', MODEL_RECONFIRM_OWNER_CHAT_ID: '12345', AUTH_SERVICE_STUDIO_TO_TELEGRAM: 'test',
    TELEGRAM_INTERNAL_SEND_URL: 'https://telegram.test/send', MODEL_LINE_CHANNEL_ACCESS_TOKEN: 'test', PRIVATE_MODEL_MEDIA: memoryR2(), MODEL_SAFETY_WATCH_ENABLED: 'true', MODEL_LINE_CHECKIN_ENABLED: on };
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init), url = request.url;
    if (url.startsWith('https://api.line.me')) { pushed.push({ body: await request.json(), key: request.headers.get('X-Line-Retry-Key') }); return new Response('{}', { status: push }); }
    if (url.startsWith('https://telegram.test')) { sent.push((await request.json()).text); return Response.json({ telegram: { ok: telegram } }); }
    if (request.method !== 'GET') writes.push(url);
    if (url.includes(MODEL)) return Response.json({ id: MODEL, fields: { line_user_id: line } });
    return Response.json({ records: [structuredClone(record)] });
  };
  try { return await run({ env, pushed, sent, writes, record }); } finally { globalThis.fetch = original; }
}
const links = push => push.body.messages[0].template.actions.map(a => new URL(a.uri));
const tap = (env, url, now, { a = url.searchParams.get('a'), origin = 'https://mmdbkk.com' } = {}) => handleModelTap(new Request('https://mmdbkk.com/v1/model/tap', { method: 'POST', headers: { origin }, body: JSON.stringify({ t: url.searchParams.get('t'), a }) }), env, now);

test('two questions, two taps, and the owner is left alone', () => world(async ({ env, pushed, sent, writes }) => {
  await runModelSafetyWatch(env, { now: START - MIN }); assert.equal(pushed.length, 0);
  assert.equal((await runModelSafetyWatch(env, { now: START })).asked, 1);
  await runModelSafetyWatch(env, { now: START + 5 * MIN }); assert.equal(pushed.length, 1, 'asked once');
  assert.equal(pushed[0].body.to, LINE); assert.match(pushed[0].body.messages[0].template.text, /ถึงยังครับ \(นัด 19:00 น\.\)/);
  assert.match(pushed[0].key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal((await tap(env, links(pushed[0])[0], START + 6 * MIN)).status, 200);
  await runModelSafetyWatch(env, { now: START + 20 * MIN }); assert.equal(sent.length, 0);
  assert.equal((await runModelSafetyWatch(env, { now: END })).asked, 1); assert.match(pushed[1].body.messages[0].template.text, /กลับแล้ว/);
  await tap(env, links(pushed[1])[0], END + 5 * MIN);
  await runModelSafetyWatch(env, { now: END + 20 * MIN }); assert.equal(sent.length, 0); assert.equal(writes.length, 0, 'the job itself is never changed');
}));
test('no tap wakes the owner, and a late tap closes the loop once', () => world(async ({ env, pushed, sent }) => {
  await runModelSafetyWatch(env, { now: START });
  assert.equal((await runModelSafetyWatch(env, { now: START + 15 * MIN })).alerted, 1);
  const url = links(pushed[0])[0];
  await tap(env, url, START + 18 * MIN); await tap(env, url, START + 19 * MIN);
  assert.equal(sent.length, 2); assert.match(sent[1], /✅ ธีร์/);
}));
test('no LINE account or a failed push still ends in an owner alert', async () => {
  for (const options of [{ line: '' }, { push: 500 }]) await world(async ({ env, sent }) => {
    assert.equal((await runModelSafetyWatch(env, { now: START })).asked, 0);
    assert.equal((await runModelSafetyWatch(env, { now: START + 15 * MIN })).alerted, 1); assert.equal(sent.length, 1);
  }, options);
});
test('off by default', () => world(async ({ env, pushed }) => { await runModelSafetyWatch(env, { now: START }); assert.equal(pushed.length, 0); }, { on: 'false' }));
test('help reaches the owner; failure is never shown as sent; a mistap is reported', async () => {
  await world(async ({ env, pushed, sent }) => {
    await runModelSafetyWatch(env, { now: START }); const help = links(pushed[0])[1];
    assert.equal((await tap(env, help, START + MIN)).status, 200); assert.match(sent[0], /ร้านทดสอบ/);
    assert.equal((await tap(env, help, START + MIN, { a: 'oops' })).status, 200); assert.match(sent[1], /กดขอความช่วยเหลือผิด/);
  });
  await world(async ({ env, pushed }) => { await runModelSafetyWatch(env, { now: START }); const r = await tap(env, links(pushed[0])[1], START + MIN); assert.equal(r.status, 503); assert.equal((await r.json()).ok, false); }, { telegram: false });
});
test('opening a link changes nothing; bad, old and cross-site taps are refused', () => world(async ({ env, pushed, sent }) => {
  await runModelSafetyWatch(env, { now: START }); const [ok, help] = links(pushed[0]);
  const page = await handleModelTap(new Request(help), env, START + MIN); assert.equal(page.status, 200); assert.equal(sent.length, 0);
  assert.equal((await tap(env, ok, START + MIN, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await tap(env, ok, START + 25 * 60 * MIN)).status, 410);
  assert.equal((await tap(env, new URL('https://mmdbkk.com/?t=x&a=help'), START)).status, 410); assert.equal(sent.length, 0);
  assert.match(tapPage({ help: true, link: null }), /ลิงก์เก่า[\s\S]*tel:191/);
}));
test('a moved appointment needs a new tap', () => world(async ({ env, pushed, record }) => {
  await runModelSafetyWatch(env, { now: START }); await tap(env, links(pushed[0])[0], START + MIN);
  record.fields.start_time = new Date(START + 30 * MIN).toISOString();
  assert.equal((await runModelSafetyWatch(env, { now: START + 30 * MIN })).asked, 1); assert.equal(pushed.length, 2);
}));
