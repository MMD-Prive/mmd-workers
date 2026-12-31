import test from 'node:test';
import assert from 'node:assert/strict';
import { mmsJobPricing, storedMmsJobPricing, MMS_SPLIT_CURRENT, MMS_SPLIT_LEGACY } from '../src/mms-job-pricing.mjs';
test('MMS receives 30% of the course only; Therapist receives 70% plus all travel',()=>{
  const q=mmsJobPricing(2000,250);assert.equal(q.full_amount_thb,2250);assert.equal(q.mms_share_thb,600);assert.equal(q.therapist_share_thb,1650);assert.equal(q.split_policy,MMS_SPLIT_CURRENT);assert.equal(q.payment_verified,false);assert.equal(q.payout_verified,false);
});
test('explicit zero travel is valid; missing travel is never treated as zero',()=>{
  assert.equal(mmsJobPricing('2000','0').full_amount_thb,2000);
  for(const travel of [undefined,null,'',true,-1])assert.throws(()=>mmsJobPricing(2000,travel));
});
test('satang rounding preserves full amount and rejects malformed or negative amounts',()=>{
  const q=mmsJobPricing('100.01','0.01');assert.equal(q.full_amount_thb,100.02);assert.equal(q.mms_share_thb,30);assert.equal(q.therapist_share_thb,70.02);
  for(const value of [-1,0,'1.234','1e3','NaN',Infinity,{},true])assert.throws(()=>mmsJobPricing(value,0));
});
test('a stored job keeps the split it was agreed under',()=>{
  const old=storedMmsJobPricing({course_amount_thb:2000,travel_amount_thb:300});assert.equal(old.split_policy,MMS_SPLIT_LEGACY);assert.equal(old.mms_share_thb,690);assert.equal(old.therapist_share_thb,1610);
  const now=storedMmsJobPricing(mmsJobPricing(2000,300));assert.equal(now.mms_share_thb,600);assert.equal(now.therapist_share_thb,1700);
  assert.deepEqual(storedMmsJobPricing(old),old);
  assert.throws(()=>storedMmsJobPricing({course_amount_thb:2000,travel_amount_thb:300,split_policy:'other'}));
});
