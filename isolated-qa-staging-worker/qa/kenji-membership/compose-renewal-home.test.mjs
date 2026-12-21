import {test} from 'node:test';
import assert from 'node:assert/strict';
import {homeTerm,composeGateway} from './compose-renewal-home.mjs';

const subject='U'+'a'.repeat(32), premiumSubject='U'+'b'.repeat(32);
const env={QA_ENABLED:'true',QA_LINE_SUBJECT:subject};
const access={status:200,subject,standard:true,premiumSubject,privateMember:true,accountKey:'key'};
const receipt={qaOnly:true,source:'isolated_qa_receipt',state:'active',tier:'Standard',expiresAt:'2028-06-13',
  memberKey:'private',amount:1199,verifiedAt:'private'};
const readers={subjectDigest:async()=> 'key',readStandardReceipt:async()=>receipt};
test('only display the QA term, never proof identifiers, spend or a payment',async()=>{
  assert.deepEqual(await homeTerm(env,access,subject,readers),{ok:true,simulation:true,qaOnly:true,
    source:'isolated_qa_receipt',tier:'Standard',expiresAt:'2028-06-13',example:null,payment_available:false});
});
test('no receipt read outside the exact Standard QA session',async()=>{
  let reads=0;
  for(const diff of [{status:403},{standard:false},{privateMember:false},{accountKey:'other'},{subject:premiumSubject},{premiumSubject:subject}]){
    assert.equal(await homeTerm(env,{...access,...diff},subject,{...readers,readStandardReceipt:async()=>{reads++;}}),null);
  }
  assert.equal(reads,0);
});
test('receipt unavailable, invalid, another tier or stale',async()=>{
  for(const diff of [{tier:'Premium'},{state:'expired'},{qaOnly:false},{source:'other'},{expiresAt:'2027-02-29'}]){
    assert.equal(await homeTerm(env,access,subject,{...readers,readStandardReceipt:async()=>({...receipt,...diff})}),null);
  }
  assert.equal(await homeTerm(env,access,subject,{...readers,readStandardReceipt:async()=>{throw Error()}}),null);
});
test('refuse a changed gateway',()=>assert.throws(()=>composeGateway({}),/Unexpected/));

import {freshLogin} from './compose-renewal-home.mjs';
test('expired renewal uses explicit fresh verification instead of a cached Home',()=>{
  const old="retry.onclick=()=>location.assign('/my-mmd/home');";
  const result=freshLogin(old);
  assert.equal(result,"retry.onclick=()=>location.assign('/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry');");
  assert.throws(()=>freshLogin(result));
  assert.throws(()=>freshLogin(old+old));
});
