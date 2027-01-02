import test from 'node:test';
import assert from 'node:assert/strict';
import { lineJobWorld } from '../shared/model-line-steps.fixture.mjs';
import { pushModelReconfirm } from './src/model-reconfirm-runtime.js';
import { jobView } from '../shared/model-line-steps.mjs';

async function world(options, run) { const original = globalThis.fetch, w = lineJobWorld(options); globalThis.fetch = w.fetch; try { return await run(w, w.record.fields); } finally { globalThis.fetch = original; } }
const labels = result => result.view.buttons.map(button => button.label);

test('the whole job, one button at a time, and payment still guards the start', () => world({ state: 'offered' }, async (w, f) => {
  assert.equal((await w.watch(Date.now())).asked, 1);
  let url = w.card()[0], r = await w.post(url, { a: 'view' });
  assert.deepEqual(labels(r), ['รับงาน', 'ไม่รับ']); assert.deepEqual([r.view.place, r.view.scope, r.view.pay], ['ร้านอาหารย่านสาทร\nจุดนัด หน้าร้าน', 'กินข้าวอย่างเดียว ไม่ถ่ายรูป', '5,000 บาท']); assert.equal(f.model_session_state, 'offered', 'looking accepts nothing');
  r = await w.step(url, 'accept_job'); assert.equal(f.model_session_state, 'confirmed', JSON.stringify(r));
  if (r.view.buttons[0]?.action === 'acknowledge_reconfirm') r = await w.step(url, 'acknowledge_reconfirm');
  assert.equal((await w.watch(Date.now())).asked, 1); url = w.card()[0];
  r = await w.post(url, { a: 'ok' }); assert.equal(f.model_session_state, 'en_route', JSON.stringify(r)); assert.ok(r.view.eta);
  assert.equal((await w.step(url, 'send_eta', { minutes: 15 })).ok, true); assert.deepEqual(w.etas, [15]);
  r = await w.step(url, 'mark_arrived'); assert.deepEqual(labels(r), ['เจอลูกค้าแล้ว']); assert.ok(w.calls.some(path => path.endsWith('/final/activate')));
  r = await w.step(url, 'mark_met_customer'); assert.match(r.view.note, /กำลังเช็กยอด/); assert.deepEqual(labels(r), ['เช็กอีกครั้ง']);
  r = await w.step(url, 'start_work'); assert.equal(f.model_session_state, 'met_customer', 'unpaid work cannot start');
  w.paid = true; f.model_session_state = 'final_payment_confirmed';
  r = await w.post(url, { a: 'view' }); assert.deepEqual(labels(r), ['เริ่มงาน']);
  r = await w.step(url, 'start_work'); assert.deepEqual(labels(r), ['จบงานแล้ว']);
  r = await w.step(url, 'mark_work_finished'); assert.deepEqual(labels(r), ['กลับแล้ว']);
  r = await w.step(url, 'confirm_separated'); assert.equal(f.model_session_state, 'separated'); assert.deepEqual(labels(r), []);
}));
test('payment is asked again at the moment of starting', () => world({ state: 'final_payment_confirmed' }, async (w, f) => {
  await w.watch(Date.parse(f.end_time)); const r = await w.step(w.card()[0], 'start_work');
  assert.equal(r.ok, false); assert.equal(r.error, 'payment_not_confirmed'); assert.equal(f.model_session_state, 'final_payment_confirmed');
}));
test('an offer that does not say what the job is cannot be accepted', () => world({ state: 'offered', fields: { note: '[MMD Model Remark v1] {"text":"","meeting_point":"Lobby"}' } }, async (w, f) => {
  await w.watch(Date.now()); const url = w.card()[0], r = await w.post(url, { a: 'view' });
  assert.deepEqual(labels(r), ['ไม่รับ']); assert.match(r.view.note, /งานนี้ทำอะไรบ้าง/);
  await w.step(url, 'accept_job'); assert.equal(f.model_session_state, 'offered');
  await w.step(url, 'decline_job'); assert.equal(f.model_session_state, 'offer_declined');
}));
test('one tap covers skipped steps, and going home from an unstarted job tells the owner', async () => {
  await world({}, async (w, f) => { await w.watch(Date.parse(f.start_time)); await w.post(w.card()[0], { a: 'ok' }); assert.equal(f.model_session_state, 'arrived'); });
  await world({ state: 'work_started' }, async (w, f) => { await w.watch(Date.parse(f.end_time)); await w.post(w.card()[0], { a: 'ok' }); assert.equal(f.model_session_state, 'separated'); });
  await world({ state: 'met_customer' }, async (w, f) => {
    await w.watch(Date.parse(f.end_time)); const r = await w.post(w.card()[0], { a: 'ok' });
    assert.equal(r.ok, true); assert.match(r.view.title, /เปอร์จะดูต่อให้/); assert.equal(f.model_session_state, 'met_customer'); assert.match(w.owner.at(-1), /ยังไม่ขยับ/);
  });
});
test('help works at every step and steps stay off by default', async () => {
  await world({}, async (w, f) => { await w.watch(Date.parse(f.start_time)); assert.equal((await w.post(w.card()[1], { a: 'help' })).ok, true); assert.match(w.owner[0], /🆘/); });
  await world({ steps: 'false' }, async (w, f) => { await w.watch(Date.now()); assert.equal(w.pushed.length, 0); await w.watch(Date.parse(f.start_time)); const r = await w.post(w.card()[0], { a: 'ok' }); assert.equal(r.view, undefined); assert.equal(f.model_session_state, 'confirmed'); });
  for (const state of ['confirmed', 'en_route', 'nearby', 'arrived', 'met_customer', 'final_payment_pending', 'final_payment_confirmed', 'work_started', 'work_finished']) assert.equal(jobView({ normalized_state: state, allowed_actions: [] }).help, true, state);
});
test('the day before: one card, one acknowledgement, then nothing to press', () => {
  const start = Date.now() + 24 * 3600000, day = new Date(start + 7 * 3600000).toISOString().slice(0, 10), at = hour => `${new Date(start - 17 * 3600000).toISOString().slice(0, 10)}T${hour}:00:00+07:00`;
  return world({ fields: { job_date: day, start_time: new Date(start).toISOString(), end_time: new Date(start + 7200000).toISOString(), reconfirm_status: 'pending', reconfirm_required_at: at('12'), reconfirm_reminder_at: at('16'), reconfirm_overdue_at: at('19'), reconfirm_notified_at: at('12') } }, async (w, f) => {
    assert.equal((await pushModelReconfirm(w.env, w.record, false)).ok, true);
    assert.equal(w.pushed[0].messages.length, 1); assert.match(w.pushed[0].messages[0].altText, /พรุ่งนี้มีงาน/);
    const url = w.card()[0]; let r = await w.post(url, { a: 'view' });
    assert.deepEqual(labels(r), ['รับทราบ']); assert.equal(f.reconfirm_status, 'pending');
    r = await w.step(url, 'acknowledge_reconfirm'); assert.equal(f.reconfirm_status, 'acknowledged'); assert.deepEqual(labels(r), []); assert.match(r.view.note, /ถึงวันงาน/);
    w.env.MODEL_LINE_STEPS_ENABLED = 'false'; await pushModelReconfirm(w.env, w.record, false); assert.equal(w.pushed[1].messages.length, 2, 'unchanged when off');
  });
});
test('SĪGIL jobs get their own page, without the other brand', () => world({ state: 'offered', fields: { model_work_lane: 'private_model' } }, async (w, f) => {
  await w.watch(Date.now()); const html = await (await w.request(new Request(w.card()[0]))).text(), copy = html.replace(/url\([^)]*\)/g, '');
  assert.match(copy, /class="word sigil"/); assert.doesNotMatch(copy, /MMD|ทีมงาน/); assert.deepEqual(html.match(/https?:\/\/[^"']+/g), ['https://line.me/ti/p/LpWd-MVcJA']);
  f.model_session_state = 'met_customer'; const r = await w.post(w.card()[0], { a: 'view' }); assert.doesNotMatch(JSON.stringify(r), /MMD/);
}));
