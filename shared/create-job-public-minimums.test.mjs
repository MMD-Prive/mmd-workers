import test from 'node:test';
import assert from 'node:assert/strict';
import {publicMinimumError} from './create-job-public-minimums.js';
const base={job_visibility:'public',amount_thb:4000,start_time:'22:00',end_time:'01:00'};
for(const [name,fields,expected] of [
 ['4000 and 180 minutes overnight',{},null],
 ['travel cannot make 3999 eligible',{amount_thb:4499,travel_fee_thb:500},'public_service_minimum_4000'],
 ['before discount excluding travel',{original_amount_thb:4500,travel_fee_thb:500,amount_thb:3500},null],
 ['short shift',{end_time:'00:30'},'public_duration_minimum_180'],
 ['duration conflicts with time',{duration_minutes:120},'public_duration_minimum_180'],
 ['private unaffected',{job_visibility:'private',model_work_lane:'public_model',amount_thb:3500,end_time:'23:30'},null],
 ['public with private compensation',{model_work_lane:'private_model',amount_thb:3999},'public_service_minimum_4000'],
 ['conflicting visibility',{work:{job_visibility:'private'}},'job_visibility_conflict']
])test(name,()=>assert.equal(publicMinimumError({...base,...fields}),expected));
