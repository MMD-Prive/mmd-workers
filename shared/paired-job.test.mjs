import test from 'node:test';
import assert from 'node:assert/strict';
import { bothModelNames, isSecondSessionId, moneyRecordFor, pairedFirstId, pairedSecond, secondSessionId, withPairMarker } from './paired-job.mjs';

const first = { session_id: 'sess_1', payment_ref: 'pay_1', customer_ack_at: '2026-12-24T01:00:00.000Z', model_ack_at: '2026-12-24T02:00:00.000Z', note: withPairMarker('kept', { second: { session_id: 'sess_1_m2', model_id: 'recNiko0000000001', model_name: 'Niko' } }) };
const second = { session_id: 'sess_1_m2', note: withPairMarker('', { first: { session_id: 'sess_1' } }) };

test('the marker links two rows both ways and leaves other notes alone', () => {
  assert.equal(secondSessionId('sess_1'), 'sess_1_m2');
  assert.equal(isSecondSessionId('sess_1_m2'), true);
  assert.equal(isSecondSessionId('sess_1'), false);
  assert.equal(pairedSecond(first).model_name, 'Niko');
  assert.equal(pairedFirstId(second), 'sess_1');
  assert.equal(bothModelNames(first, 'Mira'), 'Mira + Niko');
  assert.equal(withPairMarker(first.note, null), 'kept');
  assert.equal(withPairMarker(first.note, { second: { session_id: 'sess_1_m2', model_id: 'recTeo00000000001', model_name: 'Teo' } }).match(/MMD PAIR/g).length, 1);
});
test('a row that names another job as its first one is not a pair', () => {
  assert.ok(!pairedFirstId({ ...second, session_id: 'sess_2_m2' }));
  assert.ok(!pairedFirstId({ session_id: 'sess_1' }));
  assert.equal(bothModelNames({ note: '' }, 'Mira'), 'Mira');
});
test('an ordinary job is its own money record and reads nothing else', async () => {
  const record = { id: 'rec1', fields: { session_id: 'sess_9', payment_ref: 'pay_9' } };
  assert.equal(await moneyRecordFor(record, () => assert.fail('no read expected'), {}), record);
});
test('the second model reads the payment of the first row; a removed one reads nothing', async () => {
  const row = { id: 'rec2', fields: second };
  const money = await moneyRecordFor(row, async id => { assert.equal(id, 'sess_1'); return { id: 'rec1', fields: first }; }, {});
  assert.equal(money.fields.payment_ref, 'pay_1');
  assert.ok(!money.fields.model_ack_at, "the first model's confirmation is not the second's");
  await assert.rejects(moneyRecordFor(row, async () => ({ id: 'rec1', fields: { ...first, note: 'kept' } }), {}), /paired_job_changed/);
});
