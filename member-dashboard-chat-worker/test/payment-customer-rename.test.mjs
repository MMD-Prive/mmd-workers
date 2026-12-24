import test from 'node:test';
import assert from 'node:assert/strict';
import { projectPaymentCustomerRename } from '../src/payment-proof-intelligence.mjs';
const uid='U1234567890abcdef1234567890abcdef';
const row=(extra={})=>({id:'recClient',fields:{line_user_id:uid,mmd_client_name:'โต',...extra}});
test('the name comes from the exact LINE client\'s own field',()=>{
  assert.deepEqual(projectPaymentCustomerRename(row(),uid),{per_rename:'โต',rename_source:'exact_line_client_per_rename_v1',rename_record_id:'recClient'});
});
test('no client, another LINE account, or no saved name shows nothing',()=>{
  assert.equal(projectPaymentCustomerRename(null,uid),null);
  assert.equal(projectPaymentCustomerRename(row(),'U'+'f'.repeat(32)),null);
  assert.equal(projectPaymentCustomerRename(row({mmd_client_name:''}),uid),null);
  assert.equal(projectPaymentCustomerRename(row(),'not-a-line-id'),null);
});
