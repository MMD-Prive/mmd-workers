import test from 'node:test';
import assert from 'node:assert/strict';
import { BLACKCARD_POLICY, blackcardDurationYears } from './blackcard-policy.mjs';

test('Black Card term changes at Bangkok midnight starting 1 April 2027', () => {
  assert.equal(blackcardDurationYears('2027-03-31T23:59:59.999+07:00'), 3);
  assert.equal(blackcardDurationYears('2027-04-01T00:00:00+07:00'), 2);
  assert.equal(blackcardDurationYears('2027-03-31T17:00:00Z'), 2);
});

test('the server policy carries the term for the current date', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-31T16:59:59Z') });
  assert.equal({ ...BLACKCARD_POLICY }.duration_years, 3);
  t.mock.timers.setTime(Date.parse('2027-03-31T17:00:00Z'));
  assert.equal({ ...BLACKCARD_POLICY }.duration_years, 2);
});
