import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { uploadProfiles, verifyParts, buildCandidate } from './member-pages-profiles-4030-upload.mjs';

test('inventory requires identical names, count and bytes including untouched modules', () => {
  const parts = Array.from({length:69},(_,i)=>({content_type:'application/javascript+module',name:'file'+i,bytes:Buffer.from(String(i))}));
  const expected = Object.fromEntries(parts.map(p=>[p.name,createHash('sha256').update(p.bytes).digest('hex')]));
  verifyParts(parts,expected);
  for (const changed of [parts.slice(1), [...parts,parts[0]], [...parts.slice(1),parts[1]],
    [...parts.slice(1),{...parts[0],bytes:Buffer.from('different')}],
    [...parts.slice(1),{...parts[0],content_type:'text/plain'}]]) {
    assert.throws(()=>verifyParts(changed,expected));
  }
});
test('owner denial and baseline drift stop before upload',async()=>{
  const env={EXPECTED_VERSION:'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b',EXPECTED_DEPLOYMENT:'503e9d2d-4302-44d3-bad8-6048c473ea1d'};
  let writes=0;
  const io={env,upload:()=>++writes,approve:()=>{throw Error('owner denied')},read:()=>{throw Error('unexpected read')}};
  await assert.rejects(uploadProfiles(io),/owner denied/);
  await assert.rejects(uploadProfiles({...io,approve:()=>{},read:p=>p.endsWith('/versions')?{items:[]}:{deployments:[{id:'changed'}]}}),/changed/);
  assert.equal(writes,0);
});

test('the reviewed append-only delta changes just the entry and keeps all 69 file names',()=>{
  const {before,changes}=JSON.parse(readFileSync(new URL('./profiles-4030/hashes.json',import.meta.url)));
  assert.equal(Object.keys(before).length,69);
  assert.deepEqual(changes,{'model-console-live-entrypoint.js':'4dc3b30efc5139dfea5f71669e2c1ec9282f2718e915c3e9900db381a3eafe11'});
  const suffix=readFileSync(new URL('./profiles-4030/entry-append.txt',import.meta.url));
  assert.equal(suffix.length,12012);
  assert.equal(before['model-console-live-entrypoint.js'],'5d9700b941e921679ff077f6cec981848920f315bbc358bc56de2f7a8cf144f4');
  assert.throws(()=>buildCandidate([]));
});

test('split traffic or another pending version blocks reading the package and writing',async()=>{
  const env={EXPECTED_VERSION:'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b',EXPECTED_DEPLOYMENT:'503e9d2d-4302-44d3-bad8-6048c473ea1d'};
  let writes=0;
  for(const [percentage,latest] of [[95,env.EXPECTED_VERSION],[100,'another-version']]){
    const active={id:env.EXPECTED_DEPLOYMENT,strategy:'percentage',versions:[{version_id:env.EXPECTED_VERSION,percentage}]};
    const read=async path=>{
      if(path.endsWith('/deployments'))return {deployments:[active]};
      if(path.endsWith('/versions'))return {items:[{id:latest}]};
      throw Error('unexpected read');
    };
    await assert.rejects(uploadProfiles({env,read,approve:()=>{},upload:()=>++writes}),/active baseline required|another-version/);
  }
  assert.equal(writes,0);
});
