import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { memoryR2 } from '../../shared/test/payment-memory-r2.mjs';
import { readSigilOwnerAftercare, resolveSigilOwnerComplaint } from '../../shared/sigil-aftercare.mjs';
import adminWorker from '../../admin-worker/src/index.js';
import ownerWorker from '../../admin-worker/src/job-orchestrator-owner-ops-wrapper.js';
import { createCredentialBoundAdminSession } from '../../admin-worker/src/credential-bound-admin-session.js';
import { handleMemberAppSessionApi } from '../src/member-app-session.js';
import { myMmdSessionPanel } from '../../member-dashboard-chat-worker/src/my-mmd-session-panel.js';
import { statusReturnTarget, stabilizeStatusShell } from '../../member-dashboard-chat-worker/src/mms-line-front-gate.js';

const origin = 'https://mmdbkk.com';
const sessionId = 'SESSION-AFTERCARE';
const id = 'recFixtureSession';
const modelId = 'recFixtureModel';
const lineId = 'U' + '1'.repeat(32);
const secret = 'fixture-aftercare-confirm';
const selector = 'view=sigil-aftercare&session_id=' + sessionId;
const memberPath = '/api/member/app/session/current?' + selector;
const modelRead = '/v1/model/session/current?' + selector;
const modelWrite = '/v1/model/session/action?' + selector;
const identity = async () => ({ lineUserId: lineId });
const owner = { id: 'fixture-owner', role: 'owner' };

async function signModel(subject = modelId) {
  const claims = Buffer.from(JSON.stringify({
    kind: 'model_session', role: 'model', model_record_id: subject, exp: Math.floor(Date.now() / 1000) + 600,
  })).toString('base64url');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(claims));
  return claims + '.' + Buffer.from(sig).toString('hex');
}

function setup(state = 'separated') {
  const record = { id, fields: {
    session_id: sessionId, line_user_id: lineId, 'Canonical Model': [modelId], payment_status: 'paid',
    model_session_state: state, session_state: 'work_finished', model_session_state_updated_at: new Date().toISOString(),
  } };
  const writes = [];
  const store = memoryR2();
  const env = {
    AIRTABLE_API_KEY: 'fixture', AIRTABLE_BASE_ID: 'appFixture', AIRTABLE_TABLE_SESSIONS: 'Sessions',
    CONFIRM_KEY: secret, PRIVATE_MODEL_MEDIA: store,
    AIRTABLE_HTTP: { async fetch(input) {
      const url = new URL(input.url);
      assert.equal(url.hostname, 'api.airtable.com');
      if (input.method === 'PATCH') {
        assert.equal(url.pathname.split('/').at(-1), id);
        const { fields } = await input.json();
        writes.push(fields);
        Object.assign(record.fields, fields);
        return Response.json(record);
      }
      const formula = url.searchParams.get('filterByFormula') || '';
      return Response.json({ records: formula.includes(sessionId) ? [record] : [] });
    } },
  };
  const get = (path, token = '') => new Request(origin + path + (token ? '&t=' + token : ''));
  const post = (path, body, token = '', from = origin) => new Request(origin + path + (token ? '&t=' + token : ''), {
    method: 'POST', body: JSON.stringify(body), headers: { origin: from, 'content-type': 'application/json' },
  });
  return { env, store, record, writes, get, post };
}

const member = (r, env, readIdentity = identity) => handleMemberAppSessionApi(r, env, readIdentity);
const model = (r, env) => adminWorker.fetch(r, env);

test('both sides send SĪGIL-only feedback and independent complaints for the same completed job', async () => {
  const { env, record, writes, get, post } = setup();
  const token = await signModel();
  const home = await member(get('/api/member/app/session/current?session_id=' + sessionId), env);
  const job = await home.json();
  assert.equal(job.lifecycle, 'checking');
  assert.equal(job.completion.status, 'awaiting_customer');
  const initial = await (await member(get(memberPath + '&format=json'), env)).json();
  assert.equal(initial.canApprove, true);
  assert.equal(initial.canReview, false);
  assert.equal(initial.canComplain, true);

  assert.equal((await member(post(memberPath, { action: 'submit_review', rating: 5 }), env)).status, 409);
  const report = { action: 'submit_complaint', message: 'Customer case text' };
  const reportResp = await (await member(post(memberPath, report), env)).json();
  assert.match(reportResp.complaint.reference, /^AC-/);
  assert.equal((await (await member(post(memberPath, report), env)).json()).complaint.reference, reportResp.complaint.reference);
  assert.equal(record.fields.model_session_state, 'separated');

  const modelView = await (await model(get(modelRead + '&format=json', token), env)).json();
  assert.equal(modelView.role, 'model');
  assert.equal(modelView.complaint, null);
  assert.equal(modelView.canApprove, false);
  assert.equal(modelView.canReview, true);
  assert.equal((await model(post(modelWrite, { action: 'approve_completion', confirm_completed: true }, token), env)).status, 400);
  assert.equal((await model(post(modelWrite, { action: 'submit_review', rating: 3, message: 'Model private review' }, token), env)).status, 200);
  const otherReport = await (await model(post(modelWrite, { action: 'submit_complaint', message: 'Model case text' }, token), env)).json();
  assert.notEqual(otherReport.complaint.reference, reportResp.complaint.reference);
  assert.equal(writes.length, 0);

  const approved = await (await member(post(memberPath, { action: 'approve_completion', confirm_completed: true }), env)).json();
  assert.equal(approved.approved, true);
  assert.equal(record.fields.model_session_state, 'under_review');
  const low = { action: 'submit_review', rating: 1, message: 'Customer private review' };
  assert.equal((await (await member(post(memberPath, low), env)).json()).reviewed, true);
  assert.equal(record.fields.completion_review_status, 'pending_review');
  assert.equal(record.fields.payout_hold_reason, undefined);
  assert.equal(JSON.parse(record.fields.customer_aftercare_json).review.private_mmd_message, low.message);
  assert.equal((await member(post(memberPath, low), env)).status, 200);
  assert.equal(writes.length, 2);

  const exact = await readSigilOwnerAftercare(env, { sessionId });
  assert.equal(exact.items.length, 3);
  assert.equal((await readSigilOwnerAftercare(env)).items.length, 2);
  const ownerCase = exact.items.find(item => item.reference === reportResp.complaint.reference);
  assert.equal(ownerCase.message, report.message);
  assert.equal(Object.hasOwn(ownerCase, 'subject_digest'), false);
  await resolveSigilOwnerComplaint(env, owner, { id: ownerCase.id, resolution: 'Reviewed both accounts' });

  const customerStatus = await (await member(get(memberPath + '&format=json'), env)).json();
  assert.equal(customerStatus.complaint.status, 'resolved');
  assert.equal(customerStatus.reviewed, true);
  assert.doesNotMatch(JSON.stringify(customerStatus), /Model case text|Model private review|Reviewed both accounts/);
  const modelStatus = await (await model(get(modelRead + '&format=json', token), env)).json();
  assert.doesNotMatch(JSON.stringify(modelStatus), /Customer case text|Customer private review/);
});

test('ownership, exact job binding, origin and separation gate private writes', async () => {
  const { env, record, get, post, writes, store } = setup('work_finished');
  const token = await signModel();
  const review = { action: 'submit_review', message: 'Private note without a rating' };
  assert.equal((await model(post(modelWrite, review, token), env)).status, 409);
  assert.equal((await member(post(memberPath, review), env)).status, 409);
  record.fields.model_session_state = 'separated';
  assert.equal((await member(get(memberPath), env, async () => null)).status, 401);
  assert.equal((await member(get(memberPath), env, async () => ({ lineUserId: 'U' + '9'.repeat(32) }))).status, 404);
  assert.equal((await model(get(modelRead, await signModel('recDifferentModel')), env)).status, 404);
  assert.equal((await model(post(modelWrite, review, token, 'https://other.invalid'), env)).status, 403);
  assert.equal((await member(post(memberPath, review, '', 'https://other.invalid'), env)).status, 403);
  assert.equal((await model(post(modelWrite + '&session_id=OTHER', review, token), env)).status, 400);
  assert.equal((await member(post(memberPath, review), env, async () => ({ lineUserId: lineId, readGraceOnly: true }))).status, 401);
  assert.equal((await member(post(memberPath, { ...review, role: 'model' }), env)).status, 400);
  assert.equal(writes.length, 0);
  assert.equal(store.objects.size, 0);
  assert.equal((await model(post(modelWrite, review, token), env)).status, 200);
});

test('MY MMD shows a confirmation CTA for the selected job when the older status is stale', async () => {
  const { env, get } = setup();
  const response = await member(get('/api/member/app/session/current?session_id=' + sessionId), env);
  const projection = await response.json();
  const { window } = new JSDOM(myMmdSessionPanel(), {
    url: origin + '/my-mmd/?session_id=' + sessionId,
    runScripts: 'dangerously',
    beforeParse(w) { w.fetch = async () => Response.json(projection); },
  });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(window.document.querySelector('[data-session-status]').textContent, 'รอคุณยืนยันจบงาน');
    const link = window.document.querySelector('[data-session-aftercare]');
    assert.equal(link.hidden, false);
    assert.equal(new URL(link.href).searchParams.get('session_id'), sessionId);
  } finally { window.close(); }
});

test('LINE verification carries only one safe same-origin job selector', () => {
  const direct = new Request(origin + '/member/liff?intent=status&session_id=' + sessionId);
  const state = new URLSearchParams({ 'liff.state': '?intent=status&session_id=' + sessionId });
  const carried = new Request(origin + '/member/liff?' + state);
  for (const request of [direct, carried]) {
    assert.equal(statusReturnTarget(request), '/my-mmd/?session_id=' + sessionId);
    const verifiedAnchor = '      if (started && started.member_resolved) await readProfile();';
    assert.match(stabilizeStatusShell(verifiedAnchor, request), /window.location.replace\("\/my-mmd\/\?session_id=SESSION-AFTERCARE"\)/);
  }
  assert.equal(statusReturnTarget(new Request(direct.url + '&session_id=OTHER')), '');
  assert.equal(statusReturnTarget(new Request(origin + '/member/liff?intent=status&session_id=..%2Faftercare')), '');
});

test('only a credential-bound SĪGIL owner can see the complaint queue', async () => {
  const { env, post } = setup();
  env.ADMIN_LOGIN_CREDENTIAL = 'fixture-admin-credential';
  env.ADMIN_SESSION_SECRET = 'fixture-admin-secret';
  await member(post(memberPath, { action: 'submit_complaint', message: 'Owner-only matter' }), env);
  const url = origin + '/v1/admin/jobs/owner-actions?view=sigil-aftercare';
  const reqAs = async role => {
    const session = await createCredentialBoundAdminSession(new Request(origin), { id: 'fixture-' + role, role }, env);
    return new Request(url, { headers: { cookie: 'mmd_admin_gate_v1=' + session } });
  };
  assert.equal((await ownerWorker.fetch(new Request(url), env)).status, 401);
  const denied = await ownerWorker.fetch(await reqAs('admin'), env);
  assert.equal(denied.status, 403);
  assert.doesNotMatch(await denied.text(), /Owner-only matter/);
  const allowed = await ownerWorker.fetch(await reqAs('owner'), env);
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).items[0].message, 'Owner-only matter');
});
