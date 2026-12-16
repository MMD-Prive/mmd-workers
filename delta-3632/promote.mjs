import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha,projection,mapName} from './artifact.mjs';
import {pins,validatePins,paths,modules,mapReadback,assemble} from './upload.mjs';

// Verified upload-only receipt 49749544757, attempt 1.
export const target='0b264e22-a69c-4ae0-8478-e08438f25ddd';
const rawPin='4ebdb2b4700ef173d7f0af387e8731c718e8bc0c98670b0557bf9ba66a33db9f';
const allocation=id=>[{version_id:id,percentage:100}];
const payload=JSON.stringify({strategy:'percentage',versions:allocation(target)});
export function checkContext(e){
  assert.equal(e.GITHUB_REPOSITORY,'MMD-Prive/mmd-workers');
  assert.equal(e.GITHUB_WORKFLOW_REF,e.GITHUB_REPOSITORY+'/.github/workflows/admin-kenji-3647-promote-only.yml@refs/heads/main');
  assert.equal(e.GITHUB_REF,'refs/heads/main');
  assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(e.GITHUB_ACTOR,'mmdprive');
  assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
  assert.equal(e.PRODUCTION_APPROVED,'true');
  assert(e.APPROVAL_REF?.trim());
  assert.match(e.GITHUB_SHA,/^[0-9a-f]{40}$/);
  assert.equal(e.GITHUB_WORKFLOW_SHA,e.GITHUB_SHA);
  assert.equal(e.APPROVED_SHA,e.GITHUB_SHA);
}


export function promoteTransport(token,request){
  assert(token);
  const allow=new Set([paths.active,paths.settings,paths.list,...[pins.baseline_version,target].flatMap(id=>[paths.version(id),paths.bundle(id)])]);
  let attempted=false;
  return async(path,method='GET')=>{
    assert(allow.has(path));
    const headers={authorization:'Bearer '+token};
    let body;
    if(method!=='GET'){
      assert(method==='POST' && path===paths.active && !attempted);
      attempted=true;
      headers['content-type']='application/json';
      body=payload;
    }
    const res=await request('https://api.cloudflare.com/client/v4'+path,{method,body,headers,redirect:'error',signal:AbortSignal.timeout(55000)});
    assert(res.ok);
    const data=await res.json();
    assert.equal(data.success,true);
    return data.result;
  };
}

// Shared by offline fixtures and the pinned, Owner-gated entrypoint.
export async function promote(p,{call,approve,save,delta}){
  assert.equal(p.release_ready,true);
  await approve();
  const base=p.baseline_version;
  async function traffic(id,deployment){
    assert.equal((await call(paths.list)).items[0]?.id,target);
    const d=(await call(paths.active)).deployments[0];
    assert.equal(d.id,deployment);
    assert.deepEqual(d.versions,allocation(id));
  }
  async function version(id){
    const v=await call(paths.version(id));
    assert.equal(v.id,id);
    assert.equal(sha(projection(await call(paths.settings),v)),p.configuration_sha256);
    if(id===target){
      assert.equal(v.annotations?.['workers/commit_sha'],p.source_merge_sha);
      assert.equal(v.annotations?.['workers/message'],'Admin Kenji QA #3633 upload-only '+p.candidate_sha256);
    }
  }
  await traffic(base,p.baseline_deployment);
  await version(base);
  await version(target);
  const before=modules(await call(paths.bundle(base)),base,false);
  const {code}=assemble(before(p.entry),p,delta);
  const after=modules(await call(paths.bundle(target)),target,true);
  assert(code.equals(after(p.entry)),'entry byte drift');
  const hashes=mapReadback(after(mapName));
  assert.equal(hashes.map_raw_sha256,rawPin);
  assert.equal(hashes.map_canonical_sha256,p.source_map.canonical_sha256);
  const receipt={baseline:base,version:target,entry_sha256:sha(code),configuration_sha256:p.configuration_sha256,...hashes};
  await version(target);
  await traffic(base,p.baseline_deployment);
  save({...receipt,status:'attempting-no-retry'});
  const d=await call(paths.active,'POST');
  assert.match(d.id,/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  assert.notEqual(d.id,p.baseline_deployment);
  save({...receipt,deployment:d.id,status:'allocation-unverified'});
  await traffic(target,d.id);
  await version(target);
  save({...receipt,deployment:d.id,status:'verified-promoted'});
}
async function main(){
  validatePins(pins);
  assert.equal(pins.release_ready,true,'release locked');
  const e={...process.env,PRODUCTION_ENVIRONMENT_NAME:'mmd-production-mutation'};
  checkContext(e);
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  const approve=async()=>{
    const {verifyProductionApproval}=await import('../scripts/admin-production-approval.mjs');
    const {inspectEnvironment}=await import('../scripts/admin-production-validation.mjs');
    await verifyProductionApproval(e);
    assert.equal((await inspectEnvironment(e)).ready,true);
    assert.equal(git('rev-parse','HEAD'),e.GITHUB_SHA);
    assert.equal(git('status','--porcelain'),'');
    assert.equal(git('merge-base',pins.source_merge_sha,'HEAD'),pins.source_merge_sha);
    git('diff','--quiet',pins.source_merge_sha,'HEAD','--',...pins.source_files,
      'admin-worker/src/kenji-payment-qa-evidence.mjs','member-dashboard-chat-worker/src/kenji-oa-membership.mjs');
  };
  const save=data=>writeFileSync(join(e.RUNNER_TEMP,'admin-kenji-3647-promote-receipt.json'),
    JSON.stringify({...data,workflow_sha:e.GITHUB_SHA,run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,at:new Date().toISOString()}),{mode:0o600});
  await promote(pins,{call:promoteTransport(e.CLOUDFLARE_API_TOKEN,fetch),approve,save});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Admin QA stopped. Inspect receipt before any further operation.');process.exitCode=1});
