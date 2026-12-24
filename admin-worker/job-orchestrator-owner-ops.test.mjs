import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_OPS_FIELDS, augmentDashboardPayload, projectOwnerAction, verifiedPaymentForSession } from './src/job-orchestrator-owner-ops-runtime.js';
import { canonicalizeDashboardJobLinks, lifecycleEnv } from './src/job-orchestrator-owner-ops-wrapper.js';

const F = OWNER_OPS_FIELDS;

test('model lifecycle routes use canonical state field without changing unrelated env', () => {
  const env = { AT_SESSIONS__STATE: 'session_state' };
  const scoped = lifecycleEnv(env, '/v1/model/session/action');
  assert.equal(scoped.AT_SESSIONS__STATE, 'model_session_state');
  assert.equal(scoped.AT_SESSIONS__STATE_UPDATED_AT, 'model_session_state_updated_at');
  assert.equal(env.AT_SESSIONS__STATE, 'session_state');
  assert.equal(lifecycleEnv(env, '/v1/admin/dashboard'), env);
});

test('verified payment prefers final or full stage', () => {
  const rows = [
    { id: 'a', fields: { [F.payment.sessionId]: 'SES-1', [F.payment.verification]: 'verified', [F.payment.stage]: 'deposit' } },
    { id: 'b', fields: { [F.payment.sessionId]: 'SES-1', [F.payment.verification]: 'verified', [F.payment.stage]: 'final' } },
  ];
  assert.equal(verifiedPaymentForSession(rows, 'SES-1')?.id, 'b');
});

test('owner projection fail-closes payout when care or completion review is open', () => {
  const session = { fields: { [F.session.sessionId]: 'SES-1', [F.session.state]: 'under_review', [F.session.modelPayout]: 5000, [F.session.completion]: 'pending_review' } };
  const out = projectOwnerAction(session, { payment: { id: 'pay' }, payout: null, openCare: [{ id: 'case' }] });
  assert.equal(out.actions.can_mark_payout_ready, false);
  assert.match(out.payout_hold_reason, /open_private_care_case/);
  assert.match(out.payout_hold_reason, /completion_not_reviewed/);
});

test('owner projection exposes ready-to-pay only after review clear, verified money and no care case', () => {
  const session = { fields: { [F.session.sessionId]: 'SES-2', [F.session.state]: 'under_review', [F.session.modelPayout]: 7500, [F.session.completion]: 'clear', [F.session.customerAckAt]: '2026-09-13', [F.session.modelAckAt]: '2026-09-13' } };
  session.fields.fldj3m3CxELpYZO4f = '2026-09-13T12:00:00Z';
  session.fields.fldflz9XwR9vAQIBZ = JSON.stringify({schema:'mmd_customer_completion_v1',session_id:'SES-2',approved_at:'2026-09-13T12:00:00Z'});
  const out = projectOwnerAction(session, { payment: { id: 'pay', fields:{[F.payment.verification]:'verified',[F.payment.stage]:'final'} }, payout: null, openCare: [] });
  assert.equal(out.confirmation_complete, true);
  assert.equal(out.actions.can_mark_payout_ready, true);
  const payout={fields:{[F.payout.status]:'payout_pending'}};
  const payment={fields:{[F.payment.verification]:'verified',[F.payment.stage]:'final'}};
  assert.equal(projectOwnerAction(session,{payment,payout}).actions.can_mark_payout_ready,true);
  session.fields[F.session.state]='payout_pending';
  const pending=projectOwnerAction(session,{payment,payout});
  assert.equal(pending.actions.can_clear_completion,false);
  assert.equal(pending.actions.can_resend_payout_instructions,true);
  assert.equal(pending.actions.can_mark_payout_paid,true);
  session.fields[F.session.completion]='hold';
  const held=projectOwnerAction(session,{payment,payout});
  assert.equal(held.actions.can_clear_completion,true);
  assert.equal(held.actions.can_resend_payout_instructions,false);
  assert.equal(held.actions.can_mark_payout_paid,false);
});

test('dashboard augmentation preserves existing queues and adds owner queues', () => {
  const base = { ok: true, counts: { payment_review: 2 }, queues: { payment_review: { count: 2, href: '/internal/admin/payments' } } };
  const ops = { ok: true, counts: { completion_review: 3, payout_ready: 1, confirmation_incomplete: 4 }, items: [], telegram: { state: 'configured' } };
  const out = augmentDashboardPayload(base, ops);
  assert.equal(out.counts.payment_review, 2);
  assert.equal(out.counts.completion_review, 3);
  assert.equal(out.queues.payout_ready.href, '/internal/admin/jobs/all?ops=payout');
});

test('dashboard job links never point at nonexistent dynamic admin job routes', () => {
  const out = canonicalizeDashboardJobLinks({
    ok: true,
    jobs: [
      { id: 'sess_A', job_date: '2026-09-16', href: '/internal/admin/jobs/sess_A' },
      { id: 'sess_B', job_date: '', href: '/internal/admin/jobs/sess_B' },
      { id: 'safe', href: '/internal/admin/jobs/create-job' },
    ],
    todos: [
      { title: 'เช็กงาน sess_A', href: '/internal/admin/jobs/sess_A' },
    ],
    queues: {
      jobs_need_confirm: { count: 2, href: '/internal/admin/jobs' },
      payment_review: { count: 1, href: '/internal/admin/payments' },
    },
  });

  assert.equal(out.jobs[0].href, '/internal/admin/jobs/all?session_id=sess_A');
  assert.equal(out.jobs[1].href, '/internal/admin/jobs/all?session_id=sess_B');
  assert.equal(out.jobs[2].href, '/internal/admin/jobs/create-job');
  assert.equal(out.todos[0].href, '/internal/admin/jobs/all?session_id=sess_A');
  assert.equal(out.queues.jobs_need_confirm.href, '/internal/admin/jobs/all?ops=confirm');
  assert.equal(out.queues.payment_review.href, '/internal/admin/payments');
});

test('invalid legacy Session paths do not become exact-case links', () => {
  const out = canonicalizeDashboardJobLinks({
    jobs: [{ href: '/internal/admin/jobs/sess%2Fwrong', job_date: '2026-09-16' }],
  });
  assert.equal(out.jobs[0].href, '/internal/admin/jobs/all?date=2026-09-16');
});

test("the closing queue lists the oldest appointment first and closed jobs last", async () => {
  const { byAppointment } = await import("./src/job-orchestrator-owner-ops-runtime.js");
  const row = (id, date, time, state = "separated") => ({ id, fields: { fldpnqoIsUMfN7y3c: date, fldBeG0FkWwa8kgnp: time, fld57fhdWqIcOy4Jp: state } });
  const rows = [row("closed", "2026-12-01", "10:00", "closed"), row("undated"), row("c", "2026-12-23", "19:00"), row("b", "2026-12-23", "9:00"), row("a", "2026-12-20", "22:00")];
  assert.deepEqual(rows.sort(byAppointment).map(r => r.id), ["a", "b", "c", "undated", "closed"]);
});
