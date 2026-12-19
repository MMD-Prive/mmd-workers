import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCuratedPaymentTerms, isNoDepositPayBeforeStart } from './curated-payment-terms.mjs';

test('no deposit is valid with either collection time', () => {
  assert.deepEqual(validateCuratedPaymentTerms({ deposit_amount_thb: 0, balance_due_when: 'after_work' }, 4000), { deposit_amount_thb: 0, balance_due_when: 'after_work' });
  const before = validateCuratedPaymentTerms({ deposit_amount_thb: 0, balance_due_when: 'before_start' }, 4000);
  assert.equal(isNoDepositPayBeforeStart(before), true);
});

test('only the agreed no-deposit pay-before-start terms are recognised', () => {
  assert.equal(isNoDepositPayBeforeStart({ deposit_amount_thb: 0, balance_due_when: 'after_work' }), false);
  assert.equal(isNoDepositPayBeforeStart({ deposit_amount_thb: 1000, balance_due_when: 'before_start' }), false);
  assert.equal(isNoDepositPayBeforeStart(null), false);
});

test('invalid terms are still rejected', () => {
  for (const [terms, amount] of [
    [{ deposit_amount_thb: -1, balance_due_when: 'before_start' }, 4000],
    [{ deposit_amount_thb: 4000, balance_due_when: 'before_start' }, 4000],
    [{ deposit_amount_thb: 1500.5, balance_due_when: 'before_start' }, 4000],
    [{ deposit_amount_thb: 0, balance_due_when: 'whenever' }, 4000],
    [{ deposit_amount_thb: 0 }, 4000],
  ]) assert.throws(() => validateCuratedPaymentTerms(terms, amount), /curated_payment_terms_invalid/);
});
