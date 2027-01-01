import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { uploadPoints, verifyParts } from './member-pages-points-4022-upload.mjs';

test('inventory requires identical names, count and bytes including untouched modules', () => {
  const parts = Array.from({length:69},(_,i)=>({name:'file'+i,bytes:Buffer.from(String(i))}));
  const expected = Object.fromEntries(parts.map(p=>[p.name,createHash('sha256').update(p.bytes).digest('hex')]));
  verifyParts(parts,expected);
  for (const changed of [parts.slice(1), [...parts,parts[0]], [...parts.slice(1),parts[1]],
    [...parts.slice(1),{...parts[0],bytes:Buffer.from('different')} ]]) {
    assert.throws(()=>verifyParts(changed,expected));
  }
});
test('owner denial and baseline drift stop before upload',async()=>{
  const env={EXPECTED_VERSION:'40d363cd-8327-4b91-9ad8-c7756df9a303',EXPECTED_DEPLOYMENT:'38e0fec1-6049-41fa-b89b-8ec41008d7fc'};
  let writes=0;
  const io={env,upload:()=>++writes,approve:()=>{throw Error('owner denied')},read:()=>{throw Error('unexpected read')}};
  await assert.rejects(uploadPoints(io),/owner denied/);
  await assert.rejects(uploadPoints({...io,approve:()=>{},read:p=>p.endsWith('/versions')?{items:[]}:{deployments:[{id:'changed'}]}}),/changed/);
  assert.equal(writes,0);
});
