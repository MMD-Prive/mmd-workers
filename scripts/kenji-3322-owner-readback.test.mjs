import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {diagnose} from './kenji-3322-owner-readback.mjs';
const row=(version=5,enabled_state='disabled')=>({fields:{scope:'model_keyword_auto_reply',version,enabled_state}});
const mock=(records,status=200)=>async(u,o)=>{
  assert.equal(u.origin,'https://api.airtable.com');
  assert.match(u.pathname,/\/tblPRUGp6AxWMM5gQ$/);
  assert.equal(u.searchParams.get('filterByFormula'),'{scope}="model_keyword_auto_reply"');
  assert.equal(o.method,'GET'); assert.equal(o.redirect,'error');
  return Response.json({records},{status});
};
test('canonical GET separates successful v5 from drift and ambiguous rows',async()=>{
  for(const [rows,result] of [[[row()],'inactive_v5'],[[row(6)],'state_or_version_mismatch'],
    [[row(5,'enabled')],'state_or_version_mismatch'],[[],'row_missing'],[[row(),row()],'row_ambiguous'],[[row(0)],'row_invalid']]){
    assert.equal((await diagnose('fixture',mock(rows))).result,result);
  }
});
test('missing, denied, unavailable and network errors are distinguished without disclosure',async()=>{
  assert.deepEqual(await diagnose('',()=>assert.fail()),{result:'credential_missing'});
  for(const status of [401,403,429,503]){
    assert.deepEqual(await diagnose('fixture',mock([],status)),{result:status<429?'credential_rejected':'source_unavailable'});
  }
  assert.deepEqual(await diagnose('fixture',()=>{throw Error('fixture-secret')}),{result:'source_unavailable'});
});
test('PR has no secret and separately approved main job has only the scoped reader',()=>{
  const y=readFileSync(new URL('../.github/workflows/kenji-3322-owner-readback.yml',import.meta.url),'utf8');
  const [offline,protectedJob]=y.split('\n  readback:');
  assert.doesNotMatch(offline,/secrets\./);
  assert.match(offline,/uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
  assert.match(protectedJob,/needs: \[contracts, production-approval\]/);
  assert.match(protectedJob,/environment: mmd-production-mutation/);
  assert.deepEqual([...y.matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['AIRTABLE_API_KEY']);
  assert.doesNotMatch(y,/CLOUDFLARE|upload\.mjs|wrangler|^  push:/m);
  assert.equal([...y.matchAll(/github\.event_name == 'workflow_dispatch'.*inputs\.approved_sha == github\.sha/g)].length,2);
});
