import test from 'node:test';
import assert from 'node:assert/strict';
import {CANDIDATE_SHA,runSignup22PostPaymentCheck} from './post-payment-projection-3943.mjs';
import {patchHandoff,BASE_VERSION,SOURCE_PINS} from './compose-3943.mjs';

test('QA adapter uses exact reviewed-proof write-through on four existing synthetic paid entitlements, with no external fetch',async()=>{
  const oldFetch=globalThis.fetch;
  globalThis.fetch=()=>{throw Error('external_fetch_forbidden');};
  try{
    const outcome=await runSignup22PostPaymentCheck();
    assert.equal(outcome.candidate_sha,CANDIDATE_SHA);
    assert.equal(outcome.environment,'isolated-qa');
    assert.equal(outcome.production_write,false);
    assert.equal(outcome.real_payment,false);
    assert.equal(outcome.persistent_write,false);
    assert.equal(outcome.ok,true,JSON.stringify(outcome));
    assert.equal(outcome.approved_packages,4);
    assert.deepEqual(outcome.results.map(r=>r.amount_thb),[690,4990,1199,2999]);
    assert.deepEqual(outcome.results.map(r=>r.bonus_days),[0,0,180,180]);
    for(const r of outcome.results){
      assert.equal(r.receipt,'existing_paid');
      assert.equal(r.liff_status,'materialized');
      assert.equal(r.simulated_session_patches,1);
      for(const key of ['passed','original_expiry_preserved','original_time_preserved','dry_run_no_write','replay_no_write','immutable_payment_proof_member_entitlement'])assert.equal(r[key],true,key);
      assert.equal(r.guards.length,4);
    }
  }finally{globalThis.fetch=oldFetch;}
});
test('QA overlay rejects baseline drift and pins source dependencies',()=>{
  assert.equal(BASE_VERSION,'e73ae30e-4cef-4b0d-80c8-63bb72ed6950');
  assert.equal(Object.keys(SOURCE_PINS).length,13);
  assert.throws(()=>patchHandoff('unexpected new baseline'),/baseline mismatch/);
});
