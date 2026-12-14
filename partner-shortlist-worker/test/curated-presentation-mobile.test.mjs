import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { curatedPresentationPage } from '../src/curated-presentation-page.js';

const ORIGIN = 'https://mmdbkk.com', ID = 'a'.repeat(32), PRIMARY = 'b'.repeat(32), FRIEND = 'c'.repeat(32);
const MODEL = ['1', '2', '3'].map(character => character.repeat(32));
const clone = value => structuredClone(value);
const future = days => new Date(Date.now() + days * 86400000).toISOString();
function projection(role = 'primary') {
  return { id: ID, selectionVersion: 1, expiresAt: future(3), brief: {title: 'งานสาธิต', details: '<private brief>', selection_limit: 2},
    jobSchedule: {date: '2026-12-18', time: '20:00', endTime: '01:00', timeZone: 'Asia/Bangkok', source: 'owner'},
    deadlines: {friendSelectionAt: future(1), customerReturnAt: future(2)}, revisionRounds: {used: 0, limit: 2, pending: null},
    models: MODEL.slice(0, 2).map((id, index) => ({id, name: 'ตัวอย่าง ' + (index + 1), age: 27, height: 180, weight: 72, photos: [{id: String(index + 4).repeat(32)}]})),
    participant: {id: role === 'primary' ? PRIMARY : FRIEND, label: role === 'primary' ? 'ลูกค้าตัวอย่าง' : 'เพื่อนตัวอย่าง', role, brief: '', revision: 0, status: 'pending',
      response: null, starredModelIds: [], queueRequest: null, needsReview: false}, finalization: null };
}
async function until(check) {
  for (let attempt = 0; attempt < 180; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.ok(check(), 'UI did not settle');
}
async function uiFixture(t, state = projection(), options = {}) {
  const calls = [], errors = [], receipts = options.receipts || new Map();
  const token = (state.participant.role === 'primary' ? 'p' : 'f').repeat(43);
  const key = 'mmd-curated-selection:' + ID + ':' + state.participant.id;
  const console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(curatedPresentationPage('test-nonce', 'https://approved.example/logo.svg'), {
    url: ORIGIN + '/partner/models?curated=selection#p=' + ID + '&u=' + state.participant.id + '&t=' + token,
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: console,
    beforeParse(window) {
      Object.defineProperty(window, 'crypto', {value: globalThis.crypto}); window.AbortController = AbortController;
      window.URL.createObjectURL = () => 'blob:' + ORIGIN + '/fixture'; window.URL.revokeObjectURL = () => {};
      window.matchMedia = () => ({matches: true}); window.HTMLElement.prototype.scrollIntoView = () => {};
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; window.HTMLDialogElement.prototype.close = function () { this.open = false; };
      for (const [name, value] of Object.entries(options.storage || {})) window.sessionStorage.setItem(name, value);
      window.fetch = async (path, init = {}) => {
        const action = new URL(path, ORIGIN).pathname.split('/')[6];
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({action, body, authorization: new Headers(init.headers).get('authorization')});
        assert.equal(init.credentials, 'omit'); assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token);
        if (action === 'media') return new Response('RIFF0000WEBPfixture', {headers: {'content-type': 'image/webp'}});
        if (action === 'view') return Response.json({ok: true, ...clone(state)});
        if (action === 'payment') return Response.json({ok: true, payment: {status: 'awaiting_quote', can_pay: false}});
        assert.ok(body); assert.equal(body.selection_version, state.selectionVersion);
        if (receipts.has(body.operation_id)) return Response.json({...clone(receipts.get(body.operation_id)), duplicate: true});
        assert.equal(body.revision, state.participant.revision);
        if (action === 'stars') state.participant.starredModelIds = [...body.model_ids];
        else if (action === 'save') {
          state.participant.status = body.status; state.participant.needsReview = false;
          state.participant.response = {modelIds: body.model_ids, noMatch: body.no_match, note: body.note, selectionVersion: body.selection_version,
            updatedAt: new Date().toISOString(), submittedAt: body.status === 'submitted' ? new Date().toISOString() : null};
        } else if (action === 'tbc') {
          assert.equal(state.participant.role, 'primary');
          state.participant.queueRequest = body.model_ids.length ? {state: 'TBC', modelIds: body.model_ids, requestedAt: new Date().toISOString(),
            expiresAt: state.deadlines.customerReturnAt, selectionVersion: body.selection_version, confirmed: false, calendarChanged: false} : null;
        } else if (action === 'revision-request') {
          assert.equal(state.participant.role, 'primary'); assert.equal(state.revisionRounds.pending, null); assert.ok(state.revisionRounds.used < 2);
          state.revisionRounds.used++;
          state.revisionRounds.pending = {id: 'd'.repeat(32), round: state.revisionRounds.used, note: body.note, requestedAt: new Date().toISOString()};
          state.participant.needsReview = true;
        } else if (action === 'finalize') {
          assert.equal(state.participant.role, 'primary'); assert.equal(state.participant.needsReview, false); assert.equal(state.revisionRounds.pending, null);
          state.finalization = {id: 'e'.repeat(32), finalizedAt: new Date().toISOString(), deliveryStatus: 'delivered'};
        } else throw Error('Unexpected action: ' + action);
        state.participant.revision++;
        const result = {ok: true, ...clone(state), receipt_id: 'receipt-' + state.participant.revision};
        receipts.set(body.operation_id, clone(result));
        if (options.loseOnce?.(action)) throw Error('synthetic_lost_response');
        return Response.json(result);
      };
    },
  });
  const q = id => dom.window.document.getElementById(id);
  await until(() => !q('workspace').hidden);
  t.after(async () => { dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide')); await new Promise(resolve => setImmediate(resolve)); dom.window.close(); });
  return {dom, window: dom.window, q, calls, errors, state, key, receipts,
    posts: action => calls.filter(call => call.body && (!action || call.action === action)),
    pick: index => dom.window.document.querySelector('[data-choose="' + MODEL[index] + '"]').click(),
    star: index => dom.window.document.querySelector('[data-star="' + MODEL[index] + '"]').click(),
    refresh: () => dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'))};
}

test('mobile presentation shows job and distinct deadlines, folds details, and stars preserve unsaved choices', async t => {
  const ui = await uiFixture(t);
  assert.match(ui.q('job-schedule').textContent, /20:00–01:00 น\. \(วันถัดไป\)/);
  assert.notEqual(ui.q('friend-deadline').textContent, ui.q('customer-deadline').textContent);
  assert.equal(ui.window.document.querySelector('.brief').open, false); assert.equal(ui.q('note-details').open, false);
  assert.equal(ui.posts().length, 0); assert.equal(ui.window.location.hash, '');
  assert.equal(ui.q('share-guide').hidden, false); assert.equal(ui.q('share-guide').querySelectorAll('a,button').length, 0);
  ui.pick(0); ui.star(1);
  await until(() => ui.posts('stars').length === 1 && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.state.participant.starredModelIds, [MODEL[1]]);
  assert.equal(ui.q('conflict').hidden, true); assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/);
  ui.q('submit').click(); await until(() => ui.state.participant.status === 'submitted' && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[0].body.model_ids, [MODEL[0]]); assert.equal(ui.posts('save')[0].body.selection_version, 1);
  assert.deepEqual(ui.errors, []);
});

test('friend can star and send own choices but gets no Final, TBC, revision or payment action; deadline leaves read-only access', async t => {
  const ui = await uiFixture(t, projection('participant'));
  assert.equal(ui.q('primary-workflow').hidden, true); assert.equal(ui.q('share-guide').hidden, true);
  ui.star(0); await until(() => ui.state.participant.starredModelIds.length === 1 && ui.q('status').dataset.kind === 'success');
  ui.pick(1); ui.q('submit').click(); await until(() => ui.state.participant.status === 'submitted' && ui.q('status').dataset.kind === 'success');
  ui.q('revision-open').click(); ui.q('tbc-open').click(); ui.q('finalize-open').click();
  assert.equal(ui.q('revision-dialog').open, false); assert.equal(ui.q('tbc-dialog').open, false); assert.equal(ui.q('final-confirm').open, false);
  assert.equal(ui.q('payment-next-step').hidden, true); assert.equal(ui.calls.some(call => ['payment', 'finalize', 'tbc', 'revision-request'].includes(call.action)), false);
  ui.state.deadlines.friendSelectionAt = new Date(Date.now() - 1000).toISOString(); ui.refresh();
  await until(() => !ui.q('deadline-closed').hidden);
  assert.equal(ui.q('workspace').hidden, false); assert.equal(ui.window.document.querySelector('[data-star]').disabled, true);
  assert.equal(ui.q('edit').disabled, true); assert.deepEqual(ui.errors, []);
});

test('TBC requires explicit confirmation and revisions stop at two; added models require a fresh versioned answer', async t => {
  const ui = await uiFixture(t);
  ui.pick(0); ui.q('primary-workflow').open = true; ui.q('tbc-open').click();
  assert.equal(ui.q('tbc-dialog').open, true); assert.equal(ui.posts('tbc').length, 0);
  ui.q('tbc-back').click(); assert.equal(ui.posts('tbc').length, 0);
  ui.q('tbc-open').click(); ui.q('tbc-submit').click();
  await until(() => ui.state.participant.queueRequest && ui.q('status').dataset.kind === 'success');
  assert.equal(ui.state.participant.queueRequest.confirmed, false); assert.equal(ui.state.participant.queueRequest.calendarChanged, false);
  assert.match(ui.q('tbc-state').textContent, /รอตรวจคิว ยังไม่ยืนยัน/); assert.equal(ui.posts('finalize').length, 0);
  ui.q('revision-open').click(); ui.q('revision-cancel').click(); assert.equal(ui.posts('revision-request').length, 0);
  ui.q('revision-open').click(); ui.q('revision-note').value = 'อยากดูตัวเลือกเพิ่ม'; ui.q('revision-submit').click();
  await until(() => ui.state.revisionRounds.used === 1 && ui.q('status').dataset.kind === 'success');
  assert.equal(ui.q('revision-open').disabled, true); assert.equal(ui.q('finalize-open').disabled, true);
  ui.state.revisionRounds.pending = null; ui.state.selectionVersion = 2; ui.state.participant.needsReview = true;
  ui.state.models.push({id: MODEL[2], name: 'ตัวอย่างเพิ่ม', age: 26, height: 182, photos: [{id: '6'.repeat(32)}]});
  ui.refresh(); await until(() => ui.window.document.querySelectorAll('[data-model]').length === 3);
  assert.equal(ui.q('review-needed').hidden, false);
  ui.q('submit').click(); await until(() => ui.state.participant.response?.selectionVersion === 2 && ui.q('status').dataset.kind === 'success');
  assert.equal(ui.posts('save').at(-1).body.selection_version, 2); assert.equal(ui.q('finalize-open').disabled, false);
  ui.q('revision-open').click(); ui.q('revision-note').value = 'ขอปรับอีกครั้ง'; ui.q('revision-submit').click();
  await until(() => ui.state.revisionRounds.used === 2 && ui.q('status').dataset.kind === 'success');
  ui.state.revisionRounds.pending = null; ui.refresh(); await until(() => ui.q('revision-state').textContent.includes('ครบ 2 รอบ'));
  assert.equal(ui.q('revision-open').disabled, true); ui.q('revision-open').click(); assert.equal(ui.q('revision-dialog').open, false);
  assert.equal(ui.posts('revision-request').length, 2); assert.deepEqual(ui.errors, []);
});

test('an unknown star response remains retryable for a friend after reload using exactly the same operation', async t => {
  const state = projection('participant'); let lose = true;
  const first = await uiFixture(t, state, {loseOnce: action => action === 'stars' && lose && (lose = false, true)});
  first.star(0); await until(() => !first.q('workflow-retry').hidden && first.q('status').dataset.kind === 'error');
  const sent = first.posts('stars')[0].body;
  const pending = first.window.sessionStorage.getItem(first.key + ':pending-action'); assert.ok(pending);
  const next = await uiFixture(t, state, {receipts: first.receipts, storage: {[first.key + ':pending-action']: pending}});
  assert.equal(next.posts().length, 0); assert.equal(next.q('primary-workflow').hidden, true); assert.equal(next.q('workflow-retry').hidden, false);
  next.q('workflow-retry').click(); await until(() => next.q('status').dataset.kind === 'success');
  assert.deepEqual(next.posts('stars')[0].body, sent); assert.equal(next.window.sessionStorage.getItem(next.key + ':pending-action'), null);
  assert.equal(state.participant.revision, 1); assert.deepEqual(first.errors, []); assert.deepEqual(next.errors, []);
});

test('deadline updates preserve local choices and use the new selection version; the primary deadline also becomes read-only', async t => {
  const ui = await uiFixture(t);
  ui.pick(0);
  ui.state.selectionVersion = 2;
  ui.state.deadlines.friendSelectionAt = future(1.1);
  ui.refresh();
  await until(() => ui.calls.filter(call => call.action === 'view').length === 2 && !ui.q('submit').disabled);
  assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/); assert.equal(ui.q('conflict').hidden, true);
  ui.q('submit').click(); await until(() => ui.state.participant.response?.selectionVersion === 2 && ui.q('status').dataset.kind === 'success');
  assert.equal(ui.posts('save')[0].body.selection_version, 2);
  ui.state.deadlines.customerReturnAt = new Date(Date.now() - 1000).toISOString(); ui.refresh();
  await until(() => !ui.q('deadline-closed').hidden);
  assert.match(ui.q('deadline-closed').textContent, /ส่งข้อสรุปกลับ MMD/); assert.equal(ui.q('workspace').hidden, false);
  ui.q('finalize-open').click(); assert.equal(ui.q('final-confirm').open, false); assert.equal(ui.posts('finalize').length, 0);
  assert.equal(ui.window.document.querySelector('[data-star]').disabled, true); assert.deepEqual(ui.errors, []);
});
