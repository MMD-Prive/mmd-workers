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

import {previewLegacyTerm} from './compose-renewal-home.mjs';
function legacyCase(){
  const sourceHash='f'.repeat(64), lineUserId=subject;
  return {lineUserId,now:Date.parse('2026-12-21T00:00Z'),
    clients:[{id:'client',fields:{line_user_id:subject}}],
    staging:[{id:'row',fields:{'LINE User ID':subject,'Canonical Client':['client'],
      'Import ID':'line_ofc_per_rename_v1_'+subject.toLowerCase(),'Current LINE Rename':'ตัวอย่าง 15 พค 69',
      'Source Hash':sourceHash,'Imported At':'2026-12-20T00:00Z'}}],
    snapshot:{lineUserId,sourceHash,tags:'#client #purchased #mem2024 #memoct24 #mem2026 #memMay26'},
    confirmation:{lineUserId,sourceHash,start:'2026-05-15',tier:'Premium',expiresAt:'2027-05-15'}};
}
test('owner-confirmed term preserves signup month, renewal and Bangkok expiry',()=>{
  const x=legacyCase();
  assert.deepEqual(previewLegacyTerm(x),{qaOnly:true,source:'oa_owner_preview',world:'private',
    tier:'Premium',firstTaggedMonth:'2024-10',renewalMonths:['2026-05'],start:'2026-05-15',
    purchasedTag:true,expiresAt:'2027-05-15',state:'active',access_verified:false,payment_available:false,offer:null});
  x.now=Date.parse('2027-05-15T16:59:59.999Z');
  assert.equal(previewLegacyTerm(x).state,'active');
  x.now++;
  assert.equal(previewLegacyTerm(x).state,'expired');
});
test('Lite is Standard, never reuse the Premium confirmation or infer duration',()=>{
  const x=legacyCase();
  x.staging[0].fields['Current LINE Rename']='ตัวอย่าง Lite 15 พ.ค. 69';
  assert.equal(previewLegacyTerm(x),null);
  delete x.confirmation;
  const term=previewLegacyTerm(x);
  assert.equal(term.tier,'Standard');
  assert.equal(term.state,'review');
  assert.equal(term.expiresAt,null);
});
test('reject mismatched, ambiguous and incomplete OA evidence',()=>{
  for(const mutate of [
    x=>x.snapshot.lineUserId=premiumSubject,x=>x.staging.push(x.staging[0]),
    x=>x.confirmation.sourceHash='other',x=>x.snapshot.tags='#purchased #memMay26',
    x=>x.snapshot.tags='#client #memJun26',x=>x.snapshot.tags+=' #vip',x=>x.confirmation.expiresAt='2027-02-30'
  ]){const x=legacyCase();mutate(x);assert.equal(previewLegacyTerm(x),null);}
});
