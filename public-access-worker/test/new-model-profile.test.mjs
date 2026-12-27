import test from 'node:test';
import assert from 'node:assert/strict';
import { shortProfile } from '../src/job-interest-short-form.js';

test('legacy profiles remain readable while provided age, availability and consent are validated', () => {
  const legacy = { nickname: 'Example', line_id: 'example', phone: '' };
  assert.deepEqual(shortProfile(legacy), { profile: legacy });
  assert.equal(shortProfile({ ...legacy, age: 17 }).error, 'age_invalid');
  assert.equal(shortProfile({ ...legacy, height_cm: 'invalid' }).error, 'height_cm_invalid');
  assert.equal(shortProfile({ ...legacy, available_at: 'tonight' }).error, 'availability_invalid');
  assert.equal(shortProfile({ ...legacy, share_profile_consent: false }).error, 'profile_consent_required');
  const result = shortProfile({ ...legacy, age: 24, height_cm: 180, weight_kg: 70, available_at: '2026-11-29T20:30+07:00', area: 'สุขุมวิท', referral: 'Partner', share_profile_consent: true });
  assert.equal(result.profile.height_cm, 180);
  assert.equal(result.profile.available_at, '2026-11-29T20:30+07:00');
  assert.equal(result.profile.share_profile_consent, true);
});
