import test from 'node:test';
import assert from 'node:assert/strict';
import {readOwnedPaymentCenter} from '../src/owned-payment-center-read.js';
import {handleMemberPaymentsBff} from '../src/member-payments-bff.js';
import {serializeCustomer360Profile} from '../src/customer-360-serializer.js';

const owner={memberId:'MMD-TEST',lineUserId:'U'+'a'.repeat(32)};
const req=new Request('https://mmdbkk.com/v1/member/payments');
const profile={membership_worlds:{schema:'member_worlds_v1'},display_name:'Test',tier:'Premium',membership_status:'active',payment_status:'pending_review',
  payment_history:[{date:'2026-12-01',title:'Membership',amount:2999,status:'verified'}]};
const snapshot={paymentRef:'test',packageCode:'premium',paymentStage:'membership',amountThb:2999,bindingStatus:'canonical_pending',createdAt:'2026-12-01'};
const session={...owner,memberExists:true,readGraceOnly:false,memberProfile:profile,paymentSnapshot:snapshot};

test('verified session snapshot uses existing payment BFF projection without rotating cookie',async()=>{
  const delegate={fetch:async()=>Response.json({ok:true,data:serializeCustomer360Profile(profile)},{headers:{'set-cookie':'__Host-mmd_liff_session=rotated; Secure; HttpOnly; Path=/'}})};
  const expected=await handleMemberPaymentsBff(req,{},delegate,async()=>session);
  const actual=await readOwnedPaymentCenter(req,{},owner,async()=>session);
  assert.equal(actual.status,200);assert.equal(actual.headers.get('set-cookie'),null);
  assert.deepEqual(await actual.json(),await expected.json());
});
test('wrong owner, unavailable session or incomplete world fail closed',async()=>{
  assert.equal((await readOwnedPaymentCenter(req,{},owner,async()=>({...session,memberId:'other'}))).status,401);
  assert.equal((await readOwnedPaymentCenter(req,{},owner,async()=>({...session,readGraceOnly:true}))).status,401);
  assert.equal((await readOwnedPaymentCenter(req,{},owner,async()=>null)).status,401);
  assert.equal((await readOwnedPaymentCenter(req,{},owner,async()=>({...session,memberProfile:{}}))).status,503);
});
