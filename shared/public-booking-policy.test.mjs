import test from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_BOOKING_MINIMUM_BUDGET, readPublicBookingDetails, isSupportedPublicBookingLocationAndDuration } from './member-public-booking.mjs';
import { listPublicBookingOffers } from '../sigil-booking-worker/src/public-rate-catalog.js';

const base = { scope: 'public', public_format: 'dining', duration_minutes: 180, budget_thb: 4000 };

test('Public minimum budget is 4,000 THB', () => {
  assert.equal(PUBLIC_BOOKING_MINIMUM_BUDGET, 4000);
  assert.equal(readPublicBookingDetails({ ...base, budget_thb: 3999 }), null);
  assert.deepEqual(readPublicBookingDetails(base), { public_format: 'dining', duration_minutes: 180, budget_thb: 4000 });
});

test('Public duration is at least 3 hours with no upper cap', () => {
  for (const minutes of [150, 179]) {
    assert.equal(isSupportedPublicBookingLocationAndDuration({ area: 'Bangkok', duration_minutes: minutes }), false);
  }
  for (const minutes of [180, 300, 360, 720]) {
    assert.equal(isSupportedPublicBookingLocationAndDuration({ area: 'Bangkok', duration_minutes: minutes }), true);
  }
  assert.equal(isSupportedPublicBookingLocationAndDuration({ area: 'Pattaya', duration_minutes: 240 }), false);
});

test('approved offers longer than 5 hours are listed, shorter than 3 hours are not', () => {
  const row = minutes => ({ status: 'approved', model_id: 'recM', public_format: 'dining', duration_minutes: minutes,
    approved_by: 'x', approved_at: '2099-01-01', approval_ref: 'ref', price_visibility: 'customer', customer_rate_thb: 9000 });
  assert.deepEqual(listPublicBookingOffers([row(360)], 'recM').map(o => o.duration_minutes), [360]);
  assert.deepEqual(listPublicBookingOffers([row(150)], 'recM'), []);
});
