import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from './src/owner-job-edit.js';
import { planSecondModel, projectPair, timesOverlap } from './src/owner-job-second-model.js';
import { pairedFirstId, pairedSecond } from '../shared/paired-job.mjs';

const MIRA = 'recMira0000000001', NIKO = 'recNiko0000000001', TEO = 'recTeo00000000001', now = '2026-12-24T05:00:00.000Z', actor = { id: 'per' };
const model = (id, name, status = 'Active') => ({ id, fields: { fldShiT60bmCxFxRu: name, fldRcAE3bL8dKmURH: status } });
const data = (extra = {}, second = {}) => ({
  session: { id: 'rec1', fields: { [S.id]: 'sess_1', [S.model]: [MIRA], [S.name]: 'Mira', [S.date]: '2026-12-28', [S.start]: '2026-12-28T12:00:00.000Z', [S.end]: '2026-12-28T14:00:00.000Z', [S.location]: 'Hotel', [S.amount]: 20000, [S.payout]: 8000, [S.status]: 'Pending', [S.customerAck]: now, [S.ack]: now, [S.note]: 'kept', [S.paymentRef]: 'pay_1', ...extra } },
  job: { id: 'recJ', fields: {} }, second: { attached: false, session: null, job: null, ...second },
});
const body = extra => ({ session_id: 'sess_1', revision: 'x', request_id: 'request-0000000001', reason: 'two models', action: 'set', model_id: NIKO, payout: 6000, ...extra });
const plan = (d, b, m = model(NIKO, 'Niko')) => planSecondModel(d, b, m, actor, now);
const attached = (d, p) => ({ ...d, session: { ...d.session, fields: { ...d.session.fields, ...p.firstPatch } }, second: { attached: true, session: { id: 'rec2', fields: p.secondPatch }, job: { id: 'recJ2', fields: {} } } });

test('adding keeps the price and the first confirmation, and asks the customer again', () => {
  const p = plan(data(), body());
  assert.ok(!(S.amount in p.firstPatch) && !(S.payout in p.firstPatch) && !(S.ack in p.firstPatch));
  assert.equal(p.firstPatch[S.customerAck], null);
  assert.equal(pairedSecond({ ...data().session.fields, session_id: 'sess_1', note: p.firstPatch[S.note] }).model_name, 'Niko');
  assert.match(p.firstPatch[S.note], /kept/);
  assert.equal(p.secondPatch[S.amount], 0);
  assert.equal(p.secondPatch[S.payout], 6000);
  assert.ok(!(S.paymentRef in p.secondPatch));
  assert.equal(pairedFirstId({ session_id: p.secondPatch[S.id], note: p.secondPatch[S.note] }), 'sess_1');
  assert.equal(p.after.payout, 14000);
});
test('changing only the payout keeps both confirmations', () => {
  const d = attached(data(), plan(data(), body()));
  const p = plan(d, body({ payout: 7000 }));
  assert.equal(p.changed, false);
  assert.ok(!(S.customerAck in p.firstPatch) && !(S.ack in p.secondPatch));
});
test('replacing resets only the second model and the customer', () => {
  const p = plan(attached(data(), plan(data(), body())), body({ model_id: TEO }), model(TEO, 'Teo'));
  assert.equal(p.secondPatch[S.ack], null);
  assert.equal(p.firstPatch[S.customerAck], null);
  assert.ok(!(S.ack in p.firstPatch));
});
test('removing leaves an ordinary job', () => {
  const p = planSecondModel(attached(data(), plan(data(), body())), { ...body({ action: 'remove' }), model_id: undefined, payout: undefined }, null, actor, now);
  assert.equal(pairedSecond({ session_id: 'sess_1', note: p.firstPatch[S.note] }), null);
  assert.equal(p.secondPatch[S.status], 'Cancelled');
});
for (const [label, d, b, m, code] of [
  ['same model', data(), body({ model_id: MIRA }), model(MIRA, 'Mira'), 'same_model_twice'],
  ['payouts above the price', data(), body({ payout: 12000.01 }), undefined, 'settlement_review_required'],
  ['no payout', data(), body({ payout: 0 }), undefined, 'invalid_amount'],
  ['inactive model', data(), body(), model(NIKO, 'Niko', 'Inactive'), 'model_unavailable'],
  ['started job', data({ [S.state]: 'work_started' }), body(), undefined, 'job_already_started'],
  ['cancelled job', data({ [S.status]: 'Cancelled' }), body(), undefined, 'job_already_started'],
  ['partner job', data({ [S.partner]: 'x' }), body(), undefined, 'partner_settlement_review_required'],
  ['nothing to remove', data(), body({ action: 'remove' }), undefined, 'second_model_missing'],
  ['unknown key', data(), body({ amount: 1 }), undefined, 'invalid_edit'],
]) test('refuses: ' + label, () => assert.throws(() => plan(d, b, m), { message: code }));

test('the owner sees who has not confirmed', () => {
  const d = attached(data(), plan(data(), body()));
  assert.deepEqual([projectPair(d).confirmed, projectPair(d).waiting_for], [1, ['Niko']]);
  assert.equal(projectPair(data()).second, null);
});
test('time clash: overlap, touching times, past midnight and missing times', () => {
  const at = (start, end, date = '2026-12-28') => ({ [S.date]: date, [S.start]: start, [S.end]: end });
  assert.equal(timesOverlap(at('19:00', '21:00'), at('20:00', '22:00')), true);
  assert.equal(timesOverlap(at('19:00', '21:00'), at('21:00', '22:00')), false);
  assert.equal(timesOverlap(at('23:00', '02:00'), at('01:00', '03:00', '2026-12-29')), true);
  assert.equal(timesOverlap(at('19:00', '21:00'), at('2026-12-28T13:00:00.000Z', '2026-12-28T15:00:00.000Z')), true);
  assert.equal(timesOverlap(at('19:00', '21:00'), at(null, null)), true);
  assert.equal(timesOverlap(at('19:00', '21:00'), at(null, null, '2026-12-29')), false);
});
