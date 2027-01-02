import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest, validateManifest, artifactReadRoute} from './line-job-review-4060-upload.mjs';
test('exact merged overlay is pinned to 26 live modules and 120 bindings',()=>assert.equal(validateManifest(),true));
test('draft release hold is explicit, guard rejects scope and content drift',()=>{
  assert.equal(typeof manifest.release_ready,'boolean');
  for(const edit of [
    m=>m.baseline_version='changed', m=>m.patches[0].after+='\n', m=>m.patches.push({id:'extra'}),
    m=>delete m.baseline_module_sha256['private-lead-4024.mjs'],m=>m.review.bindings_count=119,
    m=>{m.release_ready=true;delete m.review.security_review_status}
  ]) {const m=structuredClone(manifest);edit(m);assert.throws(()=>validateManifest(m));}
});
test('artifact read route changes only exact GET route and never posts',async()=>{
  const base='https://api.cloudflare.com/client/v4/accounts/b176eda1172b741fd2e58904cc9d77c5/workers/';
  const old=base+'0879743e79f14eb1999a93cabe328397/versions/'+manifest.baseline_version+'?include=modules,sourcemaps';
  const request=(url,init)=>({url,method:init.method});
  assert.deepEqual(artifactReadRoute(old,{method:'GET'},request),{url:old.replace('/workers/0879743','/workers/workers/0879743'),method:'GET'});
  assert.deepEqual(artifactReadRoute(old,{method:'POST'},request),{url:old,method:'POST'});
});
