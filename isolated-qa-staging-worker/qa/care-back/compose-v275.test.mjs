import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planV275 } from './compose-v275.mjs';

const base = JSON.parse(readFileSync(new URL('./v275.modules.json',import.meta.url)));
const bytes = readFileSync(new URL('./vfinal-coupons.mjs',import.meta.url));

test('hosted V275 retains its entry, Kenji and all other modules except the V274 coupon reader',()=>{
  const candidate = planV275(base,bytes);
  assert.equal(Object.keys(candidate.hashes).length,93);
  assert.deepEqual(Object.keys(base.hashes).filter(k=>candidate.hashes[k]!==base.hashes[k]),['vfinal-coupons.mjs']);
  for (const name of ['entry3250.mjs','kenji41-entry.mjs','kenji-cta-qa.mjs','my-mmd-home-return.mjs']) {
    assert.ok(base.hashes[name]);
    assert.equal(candidate.hashes[name],base.hashes[name]);
  }
  assert.deepEqual(candidate.gatewayVarsDelta,{QA_CARE_BACK_SOURCE:'verified'});
  assert.equal(candidate.memberPagesPrerequisites.readers.length,3);
});
test('wrong worker, origin, stale base and altered Kenji modules block composition',()=>{
  for (const change of [b=>b.worker='wrong', b=>b.release='wrong', b=>b.versionId='dd623d98-0325-4b30-aaf3-8c4389029894',
    b=>delete b.hashes['entry3250.mjs'], b=>b.hashes.extra='x',
    b=>b.hashes['kenji41-entry.mjs']='0'.repeat(64), b=>b.hashes['kenji-cta-qa.mjs']='0'.repeat(64)]) {
    const altered=structuredClone(base);
    change(altered);
    assert.throws(()=>planV275(altered,bytes),/Expected staging V275/);
  }
  assert.throws(()=>planV275(base,Buffer.concat([bytes,Buffer.from('\n')])),/Unexpected V274/);
});
