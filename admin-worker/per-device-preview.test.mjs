import test from 'node:test';
import assert from 'node:assert/strict';
import {perDevicePreview} from './src/model-media-access.mjs';

test('device preview requires both identities, published LINE and an unexpired window',async t=>{
  const now=Date.parse('2026-12-28T15:00:00Z');
  const session={model_record_id:'rec04gITu6cGugwZK',line_environment:'published',line_user_id:'U'+'a'.repeat(32)};
  assert.equal(await perDevicePreview(session,now),false);
  t.mock.method(crypto.subtle,'digest',async()=>Buffer.from('f2e454da52b7199592aab46fb2e9e3c62b1cadf9957cd7bf8b62c94c62501be7','hex'));
  assert.equal(await perDevicePreview(session,now),true);
  for(const patch of [{line_environment:'review'},{line_user_id:''},{model_record_id:'rec00000000000000'}]){
    assert.equal(await perDevicePreview({...session,...patch},now),false);
  }
  assert.equal(await perDevicePreview(session,Date.parse('2027-01-03T17:00:00Z')),false);
});
