import test from 'node:test';
import assert from 'node:assert/strict';
import {careExample,composeCarePreview} from './compose-care-preview.mjs';
const now=Date.parse('2026-12-28T01:00:00Z');
const access={subject:'a',standard:true,privateMember:true,premiumSubject:'b',status:200,accountKey:'k',qaDirectoryRecord:'d'};
const second={...access,subject:'b',standard:undefined};
for(const [owner,tier,amount,days,years] of [[access,'Standard',1000,180,0],[second,'Premium',2500,90,1]]){
  test(tier+' scenario',()=>{
    assert.deepEqual(careExample(owner,owner.subject,'a',now),{ok:true,simulation:true,
      payment_available:false,production_write:false,scenario:'eligible_unused',tier,amount,
      threshold:years?20000:10000,days,extraYears:years});
  });
  for(const [name,change] of Object.entries({expired:{status:401},blocked:{privateMember:false},
    missing:{qaDirectoryRecord:null},unbound:{accountKey:null},overlap:{premiumSubject:'a'},
    reversed:{standard:!owner.standard}})){
    test(tier+' '+name,()=>assert.equal(careExample({...owner,...change},owner.subject,'a',now),null));
  }
  test(tier+' other LINE',()=>assert.equal(careExample(owner,'other','a',now),null));
  test(tier+' midnight Bangkok',()=>assert.equal(careExample(owner,owner.subject,'a',Date.parse('2026-12-31T17:00:00Z')),null));
}
test('drift',()=>assert.throws(()=>composeCarePreview({'liff2027-rc22-qa.mjs':'changed'}),/baseline/));

