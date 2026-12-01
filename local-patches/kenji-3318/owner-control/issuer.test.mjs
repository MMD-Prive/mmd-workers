import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {issueOwnerEvidence,issuerURL} from './issuer.mjs';
import {controlReader} from './runtime-source.mjs';
import {workflowReader,audience} from './workflow-access.mjs';
import {readOwnerState} from '../workflow/scripts/kenji-3318/owner-readback.mjs';
const pins=JSON.parse(readFileSync(new URL('../workflow/scripts/kenji-3318/release-pins.json',import.meta.url)));
const ctx={worker:pins.worker,repository:'MMD-Prive/mmd-workers',source_merge_sha:pins.source_merge_sha,
  candidate_sha256:pins.candidate.entry_sha256,baseline_version:pins.baseline.version_id,workflow_sha:'b'.repeat(40),run_id:'123'};
const bytes=new TextEncoder().encode('fixture-effective-overlay');
const keys=generateKeyPairSync('ed25519');
const policy={url:issuerURL,kill_enabled:false,kill_version:5,
  overlay_sha256:createHash('sha256').update(bytes).digest('hex'),issuer_public_key:keys.publicKey.export({type:'spki',format:'pem'})};
const row={scope:'model_keyword_auto_reply',enabled_state:'disabled',version:5};
const deps={authenticateOwner:()=>({role:'owner'}),readLatestRawControl:()=>row,
  readEffectiveOverlayBytes:()=>bytes,signEd25519:b=>sign(null,b,keys.privateKey)};
const args={policy,context:ctx,request:(u,i)=>issueOwnerEvidence(new Request(u,i),deps)};
test('signed local evidence round trips through the unchanged preflight verifier',async()=>{
  assert.equal((await readOwnerState(args)).verified,true);
  assert.equal((await readOwnerState({...args,policy:{...policy,kill_version:6}})).reason,'owner_runtime_drift');
  assert.equal((await readOwnerState({...args,policy:{...policy,overlay_sha256:'0'.repeat(64)}})).reason,'owner_runtime_drift');
});
const url=issuerURL+'?'+new URLSearchParams({...ctx,nonce:'a'.repeat(64)});
test('cookie-free workflow to issuer to pinned runtime table; deny other run or unverified JWT',async()=>{
  let reads=0;
  const readLatestRawControl=controlReader({baseId:'app00000000000000',token:'fixture',request:async(u,i)=>{
    reads++;assert.equal(u.pathname,'/v0/app00000000000000/tblPRUGp6AxWMM5gQ');
    assert.equal(u.searchParams.get('sort[0][direction]'),'desc');
    assert.equal(u.searchParams.get('filterByFormula'),'{scope}="model_keyword_auto_reply"');
    assert.equal(i.method,'GET');assert.equal(i.redirect,'error');
    return Response.json({records:[{fields:row}]});
  }});
  const c={iss:'https://token.actions.githubusercontent.com',aud:audience,repository:ctx.repository,
    repository_id:'11',repository_owner_id:'22',environment:'mmd-production-mutation',
    sub:'repo:'+ctx.repository+':environment:mmd-production-mutation',ref:'refs/heads/main',
    workflow_ref:ctx.repository+'/.github/workflows/kenji-3318-release-preflight.yml@refs/heads/main',
    event_name:'workflow_dispatch',actor:'mmdprive',workflow_sha:ctx.workflow_sha,sha:ctx.workflow_sha,
    run_id:ctx.run_id,run_attempt:'1',iat:1,exp:99};
  let invalid=false;
  const authorizeWorkflowRead=workflowReader({verifyGitHubJWT:async()=>{if(invalid)throw Error();return c},
    repositoryId:'11',ownerId:'22',approvedWorkflowSha:ctx.workflow_sha,now:()=>5000});
  const opts={...args,getReadToken:async a=>{assert.equal(a,audience);return 'fixture'},
    request:(u,i)=>{assert.equal(i.credentials,'omit');return issueOwnerEvidence(new Request(u,i),
      {...deps,authenticateOwner:undefined,authorizeWorkflowRead,readLatestRawControl})}};
  assert.equal((await readOwnerState(opts)).verified,true);
  assert.equal((await readOwnerState({...opts,context:{...ctx,run_id:'124'}})).verified,false);
  invalid=true;assert.equal((await readOwnerState(opts)).verified,false);assert.equal(reads,1);
});
test('ambiguous latest runtime record is not evidence',async()=>{
  const read=controlReader({baseId:'app00000000000000',token:'fixture',request:async()=>Response.json({records:[{fields:row},{fields:row}]})});
  await assert.rejects(read(row.scope),/invalid_control_row/);
});
test('no credential or non-owner, wrong method, injected and repeated fields never read state',async()=>{
  let reads=0;const d={...deps,readLatestRawControl:()=>{reads++;return row}};
  for(const actor of [null,{role:'admin'}]) assert.equal((await issueOwnerEvidence(new Request(url),{...d,authenticateOwner:()=>actor})).status,403);
  assert.equal((await issueOwnerEvidence(new Request(url,{method:'POST'}),d)).status,405);
  for(const bad of [url+'&enabled=false',url+'&nonce=x',url.replace(ctx.source_merge_sha,'c'.repeat(40))])
    assert.equal((await issueOwnerEvidence(new Request(bad),d)).status,400);
  assert.equal(reads,0);
});
test('missing, synthetic or malformed control and unavailable overlay are never signed',async()=>{
  let signs=0;
  for(const override of [{readLatestRawControl:()=>null},{readLatestRawControl:()=>({...row,version:0})},
    {readLatestRawControl:()=>({...row,enabled_state:'unknown'})},{readEffectiveOverlayBytes:()=>new Uint8Array()},
    {readEffectiveOverlayBytes:()=>{throw Error('fixture-sensitive')}}]){
    const res=await issueOwnerEvidence(new Request(url),{...deps,...override,signEd25519:()=>{signs++}});
    assert.equal(res.status,503);assert.deepEqual(await res.json(),{error:'owner_evidence_unavailable'});
  }
  assert.equal(signs,0);
});
test('issues only minimal output; unsigned changes rejected',async()=>{
  const res=await issueOwnerEvidence(new Request(url),deps);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const env=await res.json();
  assert.deepEqual(Object.keys(JSON.parse(env.payload)).sort(),[...Object.keys(ctx),'nonce','schema','observed_at_ms','overlay_sha256','model_keyword_auto_reply'].sort());
  const result=await readOwnerState({...args,request:async()=>Response.json({...env,payload:env.payload+' '})});
  assert.equal(result.reason,'invalid_owner_signature');
});
