import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { curatedPresentationPage, CURATED_PRESENT_HERO, CURATED_SELECTION_HERO } from '../src/curated-presentation-page.js';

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
      response: null, starredModelIds: [], queueRequest: null, needsReview: false, profile: null}, finalization: null };
}
async function until(check) {
  for (let attempt = 0; attempt < 180; attempt++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.ok(check(), 'UI did not settle');
}
async function uiFixture(t, state = projection(), options = {}) {
  const calls = [], errors = [], receipts = options.receipts || new Map();
  const nativeShares = [], clipboardWrites = [], contacts = options.contacts || new Map();
  const links = options.links || [{participant_id: FRIEND, label: 'เพื่อนตัวอย่าง', status: 'pending', invitation_version: 1, link_state: 'ready'}];
  const friendUrl = friend => ORIGIN + '/partner/models?curated=selection#p=' + ID + '&u=' + friend.participant_id + '&t=' + (friend.invitation_version === 1 ? 'g' : 'h').repeat(43);
  const token = (state.participant.role === 'primary' ? 'p' : 'f').repeat(43);
  const key = 'mmd-curated-selection:' + ID + ':' + state.participant.id;
  const console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(options.html || curatedPresentationPage('test-nonce', 'https://approved.example/logo.svg'), {
    url: options.hashless ? ORIGIN + '/partner/models?curated=selection&p=' + ID + '&u=' + state.participant.id : ORIGIN + '/partner/models?curated=selection#p=' + ID + '&u=' + state.participant.id + '&t=' + token,
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: console,
    beforeParse(window) {
      Object.defineProperty(window, 'crypto', {value: globalThis.crypto}); window.AbortController = AbortController;
      window.URL.createObjectURL = () => 'blob:' + ORIGIN + '/fixture'; window.URL.revokeObjectURL = () => {};
      window.matchMedia = () => ({matches: true}); window.HTMLElement.prototype.scrollIntoView = () => {};
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; }; window.HTMLDialogElement.prototype.close = function () { this.open = false; };
      if (options.nativeShare !== false) Object.defineProperty(window.navigator, 'share', {value: async data => { nativeShares.push(clone(data)); if (options.nativeShare) await options.nativeShare(data); }});
      if (options.clipboard !== false) Object.defineProperty(window.navigator, 'clipboard', {value: {writeText: async value => { clipboardWrites.push(value); if (options.clipboard) await options.clipboard(value); }}});
      for (const [name, value] of Object.entries(options.storage || {})) window.sessionStorage.setItem(name, value);
      window.fetch = async (path, init = {}) => {
        const action = new URL(path, ORIGIN).pathname.split('/')[6];
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({action, body, authorization: new Headers(init.headers).get('authorization')});
        assert.equal(init.credentials, 'omit'); assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token);
        if (action === 'media') return new Response('RIFF0000WEBPfixture', {headers: {'content-type': 'image/webp'}});
        if (action === 'view' && options.completed) return Response.json({error: 'session_expired'}, {status: 410});
        if (action === 'view') return Response.json({ok: true, ...clone(state)});
        if (action === 'share-links') {
          assert.equal(state.participant.role, 'primary');
          return Response.json({ok: true, revision: state.participant.revision, selectionVersion: state.selectionVersion, friendSelectionAt: state.deadlines.friendSelectionAt, links: clone(links)});
        }
        if (action === 'payment') return Response.json({ok: true, payment: options.payment || {status: 'awaiting_quote', can_pay: false}});
        assert.ok(body); assert.equal(body.selection_version, state.selectionVersion);
        if (receipts.has(body.operation_id)) {
          const receipt = receipts.get(body.operation_id);
          if (action === 'share-link' && links.find(friend => friend.participant_id === body.participant_id)?.invitation_version !== receipt.invitation.invitation_version) return Response.json({ok: false, error: 'share_link_superseded'}, {status: 409});
          return Response.json({...clone(receipt), duplicate: true});
        }
        assert.equal(body.revision, state.participant.revision);
        if (action === 'stars') state.participant.starredModelIds = [...body.model_ids];
        else if (action === 'save') {
          state.participant.status = body.status; state.participant.needsReview = false;
          state.participant.response = {modelIds: body.model_ids, noMatch: body.no_match, note: body.note, selectionVersion: body.selection_version,
            updatedAt: new Date().toISOString(), submittedAt: body.status === 'submitted' ? new Date().toISOString() : null};
          if (body.profile) {
            const profile = body.profile;
            if (Object.hasOwn(profile, 'contact')) { assert.equal(profile.contact_permission, !!profile.contact); contacts.set(state.participant.id, profile.contact); }
            state.participant.profile = {nickname: profile.nickname ?? state.participant.profile?.nickname ?? '', contactProvided: !!contacts.get(state.participant.id),
              contactPermission: !!contacts.get(state.participant.id), purpose: 'this_request', source: 'self_reported', updatedAt: new Date().toISOString()};
          }
        } else if (action === 'add-friend') {
          assert.equal(state.participant.role, 'primary');
          if (links.length >= 4) return Response.json({ok:false,error:'friend_limit_reached'},{status:409});
          const label = body.label || 'เพื่อน ' + (links.length + 1);
          const id = String(6 + links.length).repeat(32);
          links.push({participant_id:id,label,status:'pending',invitation_version:1,link_state:'ready'});
        } else if (action === 'share-link') {
          assert.equal(state.participant.role, 'primary');
          const friend = links.find(value => value.participant_id === body.participant_id);
          if (!friend || friend.invitation_version !== body.invitation_version) return Response.json({ok: false, error: 'invitation_version_conflict'}, {status: 409});
          if (friend.link_state === 'replacement_required' && body.replace !== true) return Response.json({ok: false, error: 'friend_link_replacement_required'}, {status: 409});
          if (body.replace) friend.invitation_version++;
          friend.link_state = 'ready';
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
        if (action === 'share-link' || action === 'add-friend') {
          const friend = action === 'add-friend' ? links.at(-1) : links.find(value => value.participant_id === body.participant_id);
          result.invitation = {participant_id: friend.participant_id, label: friend.label, invitation_version: friend.invitation_version, expires_at: state.expiresAt, url: friendUrl(friend)};
        }
        receipts.set(body.operation_id, clone(result));
        if (options.loseOnce?.(action)) throw Error('synthetic_lost_response');
        return Response.json(result);
      };
    },
  });
  const q = id => dom.window.document.getElementById(id);
  await until(() => options.gated ? q('gate-copy').textContent.includes(options.gateCopy || 'หมดอายุ') : !q('workspace').hidden);
  t.after(async () => { dom.window.dispatchEvent(new dom.window.PageTransitionEvent('pagehide')); await new Promise(resolve => setImmediate(resolve)); dom.window.close(); });
  return {dom, window: dom.window, q, calls, errors, state, key, token, receipts, links, contacts, nativeShares, clipboardWrites,
    posts: action => calls.filter(call => call.body && (!action || call.action === action)),
    pick: index => dom.window.document.querySelector('[data-choose="' + MODEL[index] + '"]').click(),
    star: index => dom.window.document.querySelector('[data-star="' + MODEL[index] + '"]').click(),
    fill: (id, value) => { q(id).value = value; q(id).dispatchEvent(new dom.window.Event('input', {bubbles: true})); },
    step: () => Number(dom.window.document.querySelector('[data-journey-step]:not([hidden])')?.dataset.journeyStep),
    next: () => q('review').click(), back: () => q('step-back').click(),
    refresh: () => dom.window.document.dispatchEvent(new dom.window.Event('visibilitychange'))};
}

test('customer and friend hero use the authenticated role and exact approved artwork', async t => {
  assert.equal(CURATED_PRESENT_HERO, 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2106757e7c500f1a6d0ff1_MMD%20Present.webp');
  assert.equal(CURATED_SELECTION_HERO, 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2106758cf83d2413bf5c7d_MMD%20Your%20selection.webp');
  for (const role of ['primary','participant']) {
    const state = projection(role), ui = await uiFixture(t,state);
    const hero = ui.q('presentation-hero'), title = role === 'primary' ? 'MMD Present' : 'MMD Your Selection';
    assert.equal(hero.getAttribute('src'),role === 'primary' ? CURATED_PRESENT_HERO : CURATED_SELECTION_HERO);
    assert.equal(hero.closest('.intro-card').dataset.role,role);
    assert.equal(hero.getAttribute('referrerpolicy'),'no-referrer');
    assert.equal(ui.q('intro-heading').textContent,title);
    assert.equal(ui.window.document.title,title + ' · MMD Privé');
    assert.equal(ui.step(),0); assert.equal(ui.posts().length,0);
    assert.deepEqual(ui.errors,[]);
  }
  const invalid = await uiFixture(t,projection('unknown'),{gated:true,gateCopy:'การเชื่อมต่อขัดข้อง'});
  assert.equal(invalid.q('presentation-hero').hasAttribute('src'),false);
  assert.equal(invalid.q('workspace').hidden,true); assert.equal(invalid.posts().length,0);
});

test('mobile presentation shows job and distinct deadlines, folds details, and stars preserve unsaved choices', async t => {
  const ui = await uiFixture(t);
  assert.match(ui.q('job-schedule').textContent, /20:00–01:00 น\. \(วันถัดไป\)/);
  assert.notEqual(ui.q('friend-deadline').textContent, ui.q('customer-deadline').textContent);
  assert.equal(ui.window.document.querySelector('.brief').open, false); assert.equal(ui.q('note-details').open, false);
  assert.equal(ui.posts().length, 0); assert.equal(ui.window.location.hash, '');
  assert.equal(ui.q('share-guide').hidden, false); assert.equal(ui.q('share-guide').open, false); assert.equal(ui.q('share-ready').hidden, true);
  ui.pick(0); ui.star(1);
  await until(() => ui.posts('stars').length === 1 && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.state.participant.starredModelIds, [MODEL[1]]);
  assert.equal(ui.q('conflict').hidden, true); assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/);
  ui.q('submit').click(); await until(() => ui.state.participant.status === 'submitted' && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[0].body.model_ids, [MODEL[0]]); assert.equal(ui.posts('save')[0].body.selection_version, 1);
  assert.deepEqual(ui.errors, []);
});

test('reviewed applicant message reaches the customer as optional literal multiline text without running markup', async t => {
  const state = projection();
  const message = 'ยินดีดูแลงานนี้\n<img src=x onerror="window.messageExecuted=true"> & ข้อความถึงคุณ';
  state.models[0].customer_message = message;
  state.models[1].customer_message = '  ';
  const ui = await uiFixture(t, state);
  const card = ui.window.document.querySelector('[data-model="' + MODEL[0] + '"]');
  const details = card.querySelector('.model-message');
  assert.ok(details);
  assert.equal(details.open, false);
  assert.equal(details.querySelector('summary').textContent, 'ข้อความถึงคุณ');
  assert.equal(details.querySelector('p').textContent, message);
  assert.equal(details.querySelector('p').style.whiteSpace, 'pre-wrap');
  assert.equal(details.querySelector('img'), null);
  assert.equal(ui.window.messageExecuted, undefined);
  assert.equal(ui.window.document.querySelector('[data-model="' + MODEL[1] + '"] .model-message'), null);
  assert.equal(ui.posts().length, 0);
  assert.deepEqual(ui.errors, []);
});

test('friend can star and send own choices but gets no Final, TBC, revision or payment action; deadline leaves read-only access', async t => {
  const ui = await uiFixture(t, projection('participant'));
  assert.equal(ui.q('primary-workflow').hidden, true); assert.equal(ui.q('share-guide').hidden, true);
  ui.star(0); await until(() => ui.state.participant.starredModelIds.length === 1 && ui.q('status').dataset.kind === 'success');
  ui.pick(1); ui.fill('respondent-nickname', 'เพื่อนตัวอย่าง'); ui.q('submit').click(); await until(() => ui.state.participant.status === 'submitted' && ui.q('status').dataset.kind === 'success');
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

test('primary can create and share a friend link with no preallocated names; lost response retries unchanged', async t => {
  const state = projection(), links = []; let lose = true;
  const first = await uiFixture(t, state, {links, loseOnce: action => action === 'add-friend' && lose && (lose=false,true)});
  first.next(); first.next(); first.q('share-guide').open = true;
  await until(() => !first.q('share-add').hidden);
  first.pick(0); first.q('share-add').open = true; first.q('share-add-submit').click();
  await until(() => !first.q('share-retry').hidden && first.q('share-status').dataset.kind === 'error');
  const sent = first.posts('add-friend')[0].body, pending = first.window.sessionStorage.getItem(first.key + ':pending-share');
  assert.equal(sent.label,''); assert.equal(sent.create,undefined); assert.equal(links.length,1);
  const next = await uiFixture(t, state, {links, receipts:first.receipts, storage:{[first.key+':pending-share']:pending}});
  next.next(); next.next(); next.q('share-guide').open=true; next.q('share-retry').click();
  await until(() => !next.q('share-ready').hidden);
  assert.deepEqual(next.posts('add-friend')[0].body,sent); assert.equal(links.length,1); assert.equal(next.state.revisionRounds.used,0);
  next.q('share-copy').click(); await until(() => next.clipboardWrites.length === 1);
  assert.equal(new URLSearchParams(new URL(next.clipboardWrites[0]).hash.slice(1)).get('u'),links[0].participant_id);
  assert.deepEqual(first.errors,[]); assert.deepEqual(next.errors,[]);
});

test('primary prepares a stable separate friend link then explicitly shares or copies; unsaved ranking and note survive', async t => {
  const ui = await uiFixture(t);
  assert.equal(ui.q('respondent').hidden, true);
  assert.ok(ui.q('share-guide').compareDocumentPosition(ui.q('models')) & ui.window.Node.DOCUMENT_POSITION_FOLLOWING);
  ui.pick(0); ui.fill('note', 'ความเห็นที่ยังไม่ได้ส่ง'); ui.q('share-guide').open = true;
  await until(() => ui.q('share-slots').querySelector('button'));
  assert.equal(ui.posts().length, 0); assert.equal(ui.nativeShares.length, 0);
  ui.q('share-slots').querySelector('button').click();
  await until(() => !ui.q('share-ready').hidden && ui.q('share-status').dataset.kind === 'success');
  assert.equal(ui.posts('share-link').length, 1); assert.equal(ui.nativeShares.length, 0);
  assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/); assert.equal(ui.q('note').value, 'ความเห็นที่ยังไม่ได้ส่ง'); assert.equal(ui.q('conflict').hidden, true);
  ui.q('share-native').click(); await until(() => ui.nativeShares.length === 1 && !ui.q('share-native').disabled);
  const sent = ui.nativeShares[0], fragment = new URLSearchParams(new URL(sent.url).hash.slice(1));
  assert.equal(fragment.get('u'), FRIEND); assert.equal(fragment.get('t'), 'g'.repeat(43)); assert.notEqual(fragment.get('t'), 'p'.repeat(43));
  assert.match(sent.text, /เพื่อนส่งภายใน/); assert.match(sent.text, /ลูกค้าส่ง MMD ภายใน/); assert.equal(sent.text.includes('ความเห็นที่ยังไม่ได้ส่ง'), false);
  ui.q('share-copy').click(); await until(() => ui.clipboardWrites.length === 1);
  assert.equal(ui.clipboardWrites[0], sent.url);
  ui.q('share-slots').querySelector('button').click(); assert.equal(ui.posts('share-link').length, 1);
  ui.q('submit').click(); await until(() => ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[0].body.model_ids, [MODEL[0]]); assert.equal(ui.posts('save')[0].body.profile, undefined); assert.equal(ui.posts('save')[0].body.revision, 1);
  assert.deepEqual(ui.errors, []);
});

test('native share cancellation is normal and unsupported or denied clipboard offers one manual friend link', async t => {
  const cancelled = await uiFixture(t, projection(), {nativeShare: () => { throw new DOMException('cancelled', 'AbortError'); }});
  cancelled.q('share-guide').open = true; await until(() => cancelled.q('share-slots').querySelector('button'));
  cancelled.q('share-slots').querySelector('button').click(); await until(() => !cancelled.q('share-ready').hidden);
  cancelled.q('share-native').click(); await until(() => cancelled.q('share-status').textContent.includes('ปิดเมนูแชร์'));
  assert.notEqual(cancelled.q('share-status').dataset.kind, 'error'); assert.equal(cancelled.q('share-manual').hidden, true); assert.equal(cancelled.posts('share-link').length, 1);
  const fallback = await uiFixture(t, projection(), {nativeShare: false, clipboard: () => { throw new DOMException('denied', 'NotAllowedError'); }});
  fallback.q('share-guide').open = true; await until(() => fallback.q('share-slots').querySelector('button'));
  fallback.q('share-slots').querySelector('button').click(); await until(() => !fallback.q('share-ready').hidden);
  fallback.q('share-native').click(); assert.equal(fallback.q('share-manual').hidden, false);
  assert.equal(new URLSearchParams(new URL(fallback.q('share-url').value).hash.slice(1)).get('u'), FRIEND);
  fallback.q('share-copy').click(); await until(() => fallback.q('share-status').textContent.includes('คัดลอกอัตโนมัติไม่ได้'));
  assert.equal(fallback.q('share-url').readOnly, true); assert.deepEqual(cancelled.errors, []); assert.deepEqual(fallback.errors, []);
});

test('legacy replacement needs confirmation; a lost response resumes the exact operation after reload without storing any URL', async t => {
  const state = projection(), links = [{participant_id: FRIEND, label: 'เพื่อนลิงก์เดิม', status: 'submitted', invitation_version: 1, link_state: 'replacement_required'}];
  let lose = true;
  const first = await uiFixture(t, state, {links, loseOnce: action => action === 'share-link' && lose && (lose = false, true)});
  first.q('share-guide').open = true; await until(() => first.q('share-slots').querySelector('button'));
  first.q('share-slots').querySelector('button').click(); assert.equal(first.q('share-replace-dialog').open, true); assert.equal(first.posts().length, 0);
  first.q('share-replace-cancel').click(); assert.equal(first.posts().length, 0);
  first.q('share-slots').querySelector('button').click(); first.q('share-replace-confirm').click();
  await until(() => !first.q('share-retry').hidden && first.q('share-status').dataset.kind === 'error');
  const sent = first.posts('share-link')[0].body, pending = first.window.sessionStorage.getItem(first.key + ':pending-share');
  assert.equal(sent.replace, true); assert.equal(sent.invitation_version, 1); assert.ok(pending); assert.equal(pending.includes('https:'), false); assert.equal(pending.includes('t='), false);
  const next = await uiFixture(t, state, {links, receipts: first.receipts, storage: {[first.key + ':pending-share']: pending}});
  assert.equal(next.posts().length, 0); next.q('share-guide').open = true; next.q('share-retry').click();
  await until(() => !next.q('share-ready').hidden);
  assert.deepEqual(next.posts('share-link')[0].body, sent); assert.equal(next.state.participant.revision, 1); assert.equal(links[0].invitation_version, 2);
  assert.equal(next.window.sessionStorage.getItem(next.key + ':pending-share'), null); assert.equal(next.nativeShares.length, 0);
  next.q('share-copy').click(); await until(() => next.clipboardWrites.length === 1); assert.match(next.clipboardWrites[0], /t=h{43}$/);
  assert.deepEqual(first.errors, []); assert.deepEqual(next.errors, []);
});

test('changed friend invitation is refreshed safely and sharing closes at the friend deadline or Final', async t => {
  const ui = await uiFixture(t); ui.pick(0); ui.q('share-guide').open = true;
  await until(() => ui.q('share-slots').querySelector('button'));
  ui.links[0].invitation_version = 2; ui.links[0].link_state = 'replacement_required';
  ui.q('share-slots').querySelector('button').click(); await until(() => ui.q('share-status').dataset.kind === 'error');
  assert.match(ui.q('share-status').textContent, /เปลี่ยนแล้ว/); assert.equal(ui.q('share-ready').hidden, true); assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/);
  ui.q('share-refresh').click(); await until(() => ui.q('share-slots').textContent.includes('ออกลิงก์ใหม่'));
  ui.state.deadlines.friendSelectionAt = new Date(Date.now() - 1000).toISOString(); ui.refresh();
  await until(() => ui.q('share-deadline').textContent.includes('ปิดการสร้าง') && !ui.q('submit').disabled);
  assert.equal(ui.q('share-ready').hidden, true); assert.equal(ui.q('submit').disabled, false); assert.equal(ui.q('share-slots').querySelector('button')?.disabled ?? true, true);
  const finalState = projection(); finalState.finalization = {id: 'e'.repeat(32), finalizedAt: new Date().toISOString(), deliveryStatus: 'delivered'};
  const finalized = await uiFixture(t, finalState); finalized.q('share-guide').open = true; await new Promise(resolve => setImmediate(resolve));
  assert.equal(finalized.q('share-refresh').disabled, true); assert.equal(finalized.calls.some(call => call.action === 'share-links'), false);
  assert.deepEqual(ui.errors, []); assert.deepEqual(finalized.errors, []);
});

test('friend nickname is only requested on submit; optional contact is write-only, permissioned, and preserved unless explicitly removed', async t => {
  const ui = await uiFixture(t, projection('participant'));
  assert.equal(ui.q('contact-details').open, false); ui.star(0); await until(() => ui.q('status').dataset.kind === 'success');
  ui.pick(1); ui.q('submit').click(); assert.equal(ui.posts('save').length, 0); assert.match(ui.q('status').textContent, /ชื่อเล่น/);
  ui.fill('respondent-nickname', 'เพื่อนสาธิต'); ui.q('contact-details').open = true; ui.fill('respondent-contact', '@private-demo');
  ui.q('submit').click(); assert.equal(ui.posts('save').length, 0); assert.match(ui.q('status').textContent, /ให้ MMD ติดต่อ/);
  ui.q('contact-permission').checked = true; ui.q('contact-permission').dispatchEvent(new ui.window.Event('change'));
  ui.refresh(); await until(() => ui.calls.filter(call => call.action === 'view').length === 2 && !ui.q('submit').disabled);
  assert.equal(ui.q('respondent-contact').value, '@private-demo'); assert.match(ui.q('ranked').textContent, /ตัวอย่าง 2/);
  const storage = Array.from({length: ui.window.sessionStorage.length}, (_, index) => ui.window.sessionStorage.getItem(ui.window.sessionStorage.key(index))).join('');
  assert.equal(storage.includes('@private-demo'), false); assert.equal(ui.window.localStorage.length, 0);
  ui.q('submit').click(); await until(() => ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[0].body.profile, {nickname: 'เพื่อนสาธิต', contact: '@private-demo', contact_permission: true});
  assert.equal(ui.contacts.get(FRIEND), '@private-demo'); assert.equal(ui.state.participant.profile.contact, undefined); assert.equal(ui.state.participant.profile.contactProvided, true);
  assert.equal(ui.q('respondent-contact').value, ''); assert.match(ui.q('contact-state').textContent, /ฝากช่องทางติดต่อไว้กับ MMD แล้ว/);
  ui.q('edit').click(); ui.fill('respondent-nickname', 'ชื่อใหม่'); ui.q('submit').click(); await until(() => ui.posts('save').length === 2 && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[1].body.profile, {nickname: 'ชื่อใหม่'}); assert.equal(ui.contacts.get(FRIEND), '@private-demo');
  ui.q('edit').click(); ui.q('contact-remove').click(); assert.equal(ui.contacts.get(FRIEND), '@private-demo'); ui.q('submit').click();
  await until(() => ui.posts('save').length === 3 && ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[2].body.profile, {nickname: 'ชื่อใหม่', contact: '', contact_permission: false}); assert.equal(ui.state.participant.profile.contactProvided, false);
  assert.deepEqual(ui.errors, []);
});

test('unknown profile save keeps an in-memory retry with the same operation, then clears the contact after confirmation', async t => {
  let lose = true;
  const ui = await uiFixture(t, projection('participant'), {loseOnce: action => action === 'save' && lose && (lose = false, true)});
  ui.pick(0); ui.fill('respondent-nickname', 'สาธิต'); ui.fill('respondent-contact', '0800000000'); ui.q('contact-permission').checked = true;
  ui.q('submit').click(); await until(() => ui.q('status').dataset.kind === 'error');
  assert.equal(ui.q('respondent-contact').value, '0800000000'); assert.equal(ui.state.participant.profile.contact, undefined);
  for (let index = 0; index < ui.window.sessionStorage.length; index++) assert.equal(ui.window.sessionStorage.getItem(ui.window.sessionStorage.key(index)).includes('0800000000'), false);
  ui.q('submit').click(); await until(() => ui.q('status').dataset.kind === 'success');
  assert.deepEqual(ui.posts('save')[1].body, ui.posts('save')[0].body); assert.equal(ui.state.participant.revision, 1); assert.equal(ui.q('respondent-contact').value, '');
  assert.deepEqual(ui.errors, []);
});

test('one-panel journey navigates without mutations and preserves dirty rankings and private profile edits', async t => {
  const ui = await uiFixture(t, projection('participant'));
  const shown = () => [...ui.window.document.querySelectorAll('[data-journey-step]')].filter(panel => !panel.hidden);
  assert.equal(ui.step(), 0); assert.equal(shown().length, 1); assert.equal(ui.q('step-back').hidden, true);
  ui.next(); assert.equal(ui.step(), 1); assert.equal(ui.window.document.activeElement.id, 'heading');
  ui.next(); assert.equal(ui.step(), 2); assert.equal(ui.window.document.activeElement.id, 'models-heading');
  assert.equal(ui.posts().length, 0); ui.pick(0); assert.equal(ui.step(), 2);
  ui.next(); assert.equal(ui.step(), 3); assert.equal(ui.window.document.activeElement.id, 'answers-heading');
  ui.fill('note', 'ความเห็นที่ยังไม่ส่ง'); ui.fill('respondent-nickname', 'เพื่อนสาธิต'); ui.fill('respondent-contact', '@journey_private');
  ui.q('contact-permission').checked = true; ui.q('contact-permission').dispatchEvent(new ui.window.Event('change'));
  ui.back(); assert.equal(ui.step(), 2); ui.pick(1); ui.next();
  assert.equal(ui.q('note').value, 'ความเห็นที่ยังไม่ส่ง'); assert.equal(ui.q('respondent-contact').value, '@journey_private'); assert.equal(ui.q('contact-permission').checked, true);
  assert.match(ui.q('ranked').textContent, /ตัวอย่าง 1/); assert.match(ui.q('ranked').textContent, /ตัวอย่าง 2/);
  ui.refresh(); await until(() => ui.calls.filter(call => call.action === 'view').length === 2 && !ui.q('submit').disabled);
  assert.equal(ui.step(), 3); assert.equal(shown().length, 1); assert.equal(ui.posts().length, 0);
  assert.equal(ui.window.sessionStorage.getItem(ui.key + ':step'), '3');
  for (let index = 0; index < ui.window.sessionStorage.length; index++) assert.equal(ui.window.sessionStorage.getItem(ui.window.sessionStorage.key(index)).includes('@journey_private'), false);
  ui.q('submit').click(); await until(() => ui.q('status').dataset.kind === 'success');
  assert.equal(ui.step(), 3); assert.deepEqual(ui.posts('save')[0].body.model_ids, MODEL.slice(0, 2)); assert.equal(ui.q('respondent-contact').value, '');
  assert.deepEqual(ui.errors, []);
});

test('scoped step restores on hashless reload; fresh invitations start Intro and pending star retry stays reachable', async t => {
  const state = projection('participant'); let lose = true;
  const first = await uiFixture(t, state, {loseOnce: action => action === 'stars' && lose && (lose = false, true)});
  first.next(); first.next(); first.star(0); await until(() => first.q('status').dataset.kind === 'error');
  assert.equal(first.step(), 2); assert.equal(first.q('workflow-retry').closest('[data-journey-step]'), null);
  const sent = first.posts('stars')[0].body, storage = Object.fromEntries(Array.from({length: first.window.sessionStorage.length}, (_, index) => {const key=first.window.sessionStorage.key(index);return [key,first.window.sessionStorage.getItem(key)];}));
  const reloaded = await uiFixture(t, state, {hashless: true, storage, receipts: first.receipts});
  assert.equal(reloaded.step(), 2); assert.equal(reloaded.posts().length, 0);
  reloaded.next(); assert.equal(reloaded.step(), 3); reloaded.back(); assert.equal(reloaded.step(), 2);
  reloaded.q('workflow-retry').click(); await until(() => reloaded.q('status').dataset.kind === 'success');
  assert.deepEqual(reloaded.posts('stars')[0].body, sent); assert.equal(reloaded.step(), 2);
  const fresh = await uiFixture(t, state, {storage}); assert.equal(fresh.step(), 0); assert.equal(fresh.window.sessionStorage.getItem(fresh.key + ':step'), '0');
  const other = await uiFixture(t, projection(), {storage}); assert.equal(other.step(), 0);
  assert.deepEqual(first.errors, []); assert.deepEqual(reloaded.errors, []); assert.deepEqual(fresh.errors, []); assert.deepEqual(other.errors, []);
});

test('step navigation remains available for deadline, Final and payment-locked read-only views without bypassing access', async t => {
  for (const mode of ['deadline', 'final', 'payment']) {
    const state = projection(); state.participant.status = 'submitted';
    state.participant.response = {modelIds:[MODEL[0]],noMatch:false,note:'',selectionVersion:1,submittedAt:new Date().toISOString()};
    if (mode === 'deadline') state.deadlines.customerReturnAt = new Date(Date.now()-1000).toISOString();
    if (mode === 'final') state.finalization = {id:'e'.repeat(32),finalizedAt:new Date().toISOString(),deliveryStatus:'delivered'};
    const payment = {status:'paid',stage:'paid',currency:'THB',session_id:'demo-session',total_thb:10000,deposit_thb:2000,balance_thb:8000,remaining_thb:0,verified_paid_thb:10000,balance_due_when:null,can_pay:false,recovery_url:ORIGIN+'/sigil/recovery?t=demo-recovery',checkout_url:null};
    const ui = await uiFixture(t,state,mode === 'payment' ? {payment} : {});
    if (mode === 'payment') await until(()=>ui.q('payment-summary').textContent.includes('ยอดงานครบแล้ว'));
    ui.next();ui.next();ui.next();assert.equal(ui.step(),3);assert.equal(ui.q('submit').disabled,true);
    assert.equal(ui.q('edit').disabled || ui.q('edit').hidden,true);
    if (mode === 'payment') {assert.equal(ui.q('payment-recovery').hidden,false);assert.equal(ui.q('payment-recovery').getAttribute('href'),payment.recovery_url);}
    if (mode === 'final') assert.match(ui.q('final-state').textContent,/ยืนยันตัวเลือกสุดท้ายแล้ว/);
    ui.back();assert.equal(ui.step(),2);ui.back();assert.equal(ui.step(),1);ui.back();assert.equal(ui.step(),0);assert.equal(ui.posts().length,0);assert.deepEqual(ui.errors,[]);
  }
  const expired = projection();expired.expiresAt = new Date(Date.now()-1000).toISOString();
  const blocked = await uiFixture(t,expired,{gated:true});blocked.next();blocked.back();
  assert.equal(blocked.q('workspace').hidden,true);assert.equal(blocked.q('sticky').hidden,true);assert.equal(blocked.posts().length,0);assert.deepEqual(blocked.errors,[]);
});

test('compiled Worker serves a self-contained browser runtime for the gate and explicit client/friend journeys', async t => {
  // Exercise the deployed keepNames compilation boundary: the browser only gets
  // the returned HTML, never the Worker module's helpers or lexical scope.
  const bundled = await build({entryPoints:[fileURLToPath(new URL('../src/worker.js',import.meta.url))],
    bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',keepNames:true,minifySyntax:true,logLevel:'silent'});
  const {default: worker} = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'));
  const response = await worker.fetch(new Request(ORIGIN + '/partner/models?curated=selection'), {});
  assert.equal(response.status, 200);
  const csp = response.headers.get('content-security-policy');
  const allowedImages = csp.split(';').find(part => part.trim().startsWith('img-src ')).trim().split(/\s+/);
  assert.ok(allowedImages.includes(CURATED_PRESENT_HERO)); assert.ok(allowedImages.includes(CURATED_SELECTION_HERO));
  assert.ok(!allowedImages.includes('https:'));
  const html = await response.text();
  const gated = await uiFixture(t,projection(),{html,hashless:true,gated:true,gateCopy:'เปิดลิงก์ฉบับเต็ม'});
  assert.equal(gated.q('workspace').hidden,true); assert.equal(gated.calls.length,0);
  assert.equal(gated.q('presentation-hero').hasAttribute('src'),false);
  assert.equal(gated.window.__name,undefined); assert.deepEqual(gated.errors,[]);
  for (const role of ['primary','participant']) {
    const ui = await uiFixture(t,projection(role),{html});
    assert.equal(ui.window.__name,undefined); assert.equal(ui.window.location.hash,''); assert.equal(ui.step(),0);
    assert.equal(ui.q('presentation-hero').src, role === 'primary' ? CURATED_PRESENT_HERO : CURATED_SELECTION_HERO);
    assert.equal(ui.q('intro-heading').textContent,role === 'primary' ? 'MMD Present' : 'MMD Your Selection');
    ui.next(); assert.equal(ui.step(),1); ui.next(); assert.equal(ui.step(),2);
    assert.equal(ui.posts().length,0); ui.pick(0); ui.star(1);
    await until(() => ui.q('status').dataset.kind === 'success');
    assert.deepEqual(ui.state.participant.starredModelIds,[MODEL[1]]);
    ui.next(); assert.equal(ui.step(),3); ui.fill('note','คำตอบจากไฟล์ที่ build แล้ว');
    if (role === 'participant') ui.fill('respondent-nickname','เพื่อนสาธิต');
    ui.back(); assert.equal(ui.step(),2); ui.next(); assert.equal(ui.step(),3);
    assert.equal(ui.posts('save').length,0); ui.q('submit').click();
    await until(() => ui.state.participant.status === 'submitted' && ui.q('status').dataset.kind === 'success');
    assert.equal(ui.posts('save').length,1); assert.deepEqual(ui.posts('save')[0].body.model_ids,[MODEL[0]]);
    assert.equal(ui.posts('save')[0].body.note,'คำตอบจากไฟล์ที่ build แล้ว');
    assert.equal(ui.posts('finalize').length,0); assert.equal(ui.nativeShares.length,0); assert.deepEqual(ui.errors,[]);
  }
});

test("completion clears open galleries and offers only the public annual membership through LINE", async t => {
  for (const role of ['primary', 'participant']) {
    const state = projection(); state.participant.role = role;
    const options = {}, ui = await uiFixture(t, state, options);
    assert.equal(ui.q('curated-offer').hidden, true);
    options.completed = true;
    ui.window.document.dispatchEvent(new ui.window.Event('visibilitychange'));
    await until(() => !ui.q('curated-offer').hidden);
    assert.equal(ui.q('gate-title').textContent, 'Expired Session');
    assert.equal(ui.q('workspace').hidden, true);
    assert.equal(ui.q('models').childElementCount + ui.q('gallery').childElementCount, 0);
    assert.match(ui.q('curated-offer').textContent, /MMD Curated.*690 บาท/);
    const cta = new URL(ui.q('curated-offer').querySelector('a').href);
    assert.equal(cta.origin, 'https://miniapp.line.me');
    assert.equal(cta.searchParams.get('return_to'), '/pay/membership?package=mmd_member');
    assert.deepEqual(ui.errors, []);
  }
});

test('Vol. 2 appears before the original choices under the same selection limit',async t=>{
 const state=projection();state.models[1].volume=2;
 const ui=await uiFixture(t,state);
 assert.match(ui.q('models-heading').textContent,/Vol\. 2/);
 assert.equal(ui.q('models').querySelector('[data-model]').dataset.model,state.models[1].id);
 assert.match(ui.q('models').textContent,/Vol\. 1/);
 assert.deepEqual(ui.posts(),[]);
});

test('both roles can filter Vol. 2 and Vol. 1 without clearing their choices or sending a response',async t=>{
 for(const role of ['primary','participant']){
  const state=projection(role);state.models[1].volume=2;
  const ui=await uiFixture(t,state);
  const nav=ui.q('volume-filter');
  assert.equal(nav.hidden,false);
  ui.next();ui.next();
  nav.querySelector('[data-volume="2"]').click();
  const card=id=>ui.q('models').querySelector('[data-model="'+id+'"]');
  assert.equal(card(MODEL[0]).hidden,true);
  assert.equal(card(MODEL[1]).hidden,false);
  ui.pick(1);
  nav.querySelector('[data-volume="1"]').click();
  assert.equal(card(MODEL[0]).hidden,false);
  assert.equal(card(MODEL[1]).hidden,true);
  ui.pick(0);
  nav.querySelector('[data-volume="all"]').click();
  assert.equal(card(MODEL[0]).hidden,false);
  assert.equal(card(MODEL[1]).hidden,false);
  assert.match(ui.q('selection-count').textContent,/2 \/ /);
  assert.deepEqual(ui.posts(),[]);
  assert.deepEqual(ui.errors,[]);
 }
});
