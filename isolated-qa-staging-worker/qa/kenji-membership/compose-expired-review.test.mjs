import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registryOnly,isReview,reviewView,composeReader,composeGateway} from './compose-expired-review.mjs';

const f={'Membership Tier':'Premium','Membership Status':'Expired','Verification Status':'Verified'};
const read=(changes={},tier='Premium',renewal=true)=>registryOnly({...f,...changes},tier,renewal);

test('verified expired registry is a display result only',()=>{
  assert.deepEqual(read(),{tier:'Premium',state:'expired',expiresAt:null,reviewRequired:true});
  assert.equal(isReview(read()),true);
  assert.deepEqual(reviewView('status').data,{level:'premium',status:'expired',levelVerified:true,expiresAt:null});
});
test('no automatic signup, price or payment in the review view',()=>{
  assert.deepEqual(reviewView('renew'),{ok:true,status:'review_required',package_code:'premium',payment_available:false});
});
test('never synthesize this state for other readers or tiers',()=>{
  assert.equal(read({},'Premium',false),null);
  assert.equal(read({},'Standard'),null);
  assert.equal(read({'Membership Tier':'Standard'}),null);
});
test('unverified, restricted and nonexpired registry records are ineligible',()=>{
  for(const status of [null,'pending','blocked','suspended','active','grace','expired_pending'])
    assert.equal(read({'Membership Status':status}),null);
  assert.equal(read({'Verification Status':'pending'}),null);
});
test('malformed, simulated and priced results cannot be treated as registry-only',()=>{
  for(const change of [{state:'active'},{simulated:true},{tier:'Standard'},{reviewRequired:false},
    {expiresAt:'2026-12-02'},{expiresAt:undefined},{offer:{}},{amount_thb:100}])
    assert.equal(isReview({...read(),...change}),false);
});
test('require exact source modules before composing either worker',()=>{
  for(const compose of [composeReader,composeGateway])assert.throws(()=>compose({}),/baseline changed/);
});
