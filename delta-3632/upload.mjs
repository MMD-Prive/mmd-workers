import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,read,sha,canonical,projection,mapName} from './artifact.mjs';

export const pins=JSON.parse(read('release.json'));
const root='/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
const script=root+'/scripts/admin-worker';
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const paths={
  active:script+'/deployments',settings:script+'/settings',list:script+'/versions',
  version:id=>script+'/versions/'+id,
  bundle:id=>root+'/workers/2c2bd9363ac249879758f274f3964df3/versions/'+id+'?include=modules,sourcemaps',
  upload:script+'/versions?bindings_inherit=strict'
};
export function transport(token,request){
  assert(token);
  let attempted=false;
  return async(path,method='GET',body)=>{
    const id=path.split('?')[0].split('/').at(-1);
    if(method==='GET'){
      assert(!body&&([paths.active,paths.settings,paths.list].includes(path)||
        (uuid.test(id)&&[paths.version(id),paths.bundle(id)].includes(path))));
    }else{
      assert(!attempted&&method==='POST'&&path===paths.upload&&body instanceof FormData);
      attempted=true;
    }
    const response=await request('https://api.cloudflare.com/client/v4'+path,{
      method,body,redirect:'error',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(55000)
    });
    assert(response.ok);
    const data=await response.json();assert.equal(data.success,true);return data.result;
  };
}
export function validatePins(p){
  assert.equal(sha(JSON.stringify({...p,release_ready:false})),'2f7057cfe2118d0abfa53cf04f3a7dee8d871b5f38b9133a3bc5f4cccac9072a');
}
export function assemble(base,p,raw=read('delta.json')){
  assert.equal(sha(raw),p.delta_sha256);
  const d=JSON.parse(raw);
  assert.deepEqual([d.worker,d.version,d.deployment,d.source,d.entry,d.baseline.full],
    [p.worker,p.baseline_version,p.baseline_deployment,p.qa_source_sha,p.entry,p.baseline_sha256]);
  const {code,map,count,total}=build(base,d);
  assert.equal(sha(code),p.candidate_sha256);
  assert.equal(sha(map),p.source_map.sha256);
  assert.equal(sha(canonical(JSON.parse(map))),p.source_map.canonical_sha256);
  assert.deepEqual([mapName,count,total],[p.source_map.name,p.source_map.mapped_lines,p.source_map.total_lines]);
  execFileSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
  return {code,map};
}
export function modules(a,id,withMap){
  assert.equal(a.id,id);assert.equal(a.main_module,'worker.js');
  assert.equal(a.modules.length,withMap?2:1);
  assert(!a.sourcemaps?.length);
  const parts=new Map(a.modules.map(m=>[m.name,m]));
  assert.equal(parts.get('worker.js')?.content_type,'application/javascript+module');
  if(withMap)assert.equal(parts.get(mapName)?.content_type,'application/source-map');
  return name=>Buffer.from(parts.get(name).content_base64,'base64');
}
// Only the top-level empty array added by the version readback is optional.
export function mapReadback(bytes){
  const map=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  assert(map && typeof map==='object' && !Array.isArray(map));
  const raw=sha(bytes), original=sha(canonical(map));
  if(Object.hasOwn(map,'sourcesContent')){
    assert.deepEqual(map.sourcesContent,[]);
    delete map.sourcesContent;
  }
  return {map_raw_sha256:raw,map_original_canonical_sha256:original,map_canonical_sha256:sha(canonical(map))};
}
export function checkContext(e){
  assert.equal(e.GITHUB_REPOSITORY,'MMD-Prive/mmd-workers');
  assert.equal(e.GITHUB_WORKFLOW_REF,e.GITHUB_REPOSITORY+'/.github/workflows/admin-kenji-3633-upload-only.yml@refs/heads/main');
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

// Only the offline tests inject a synthetic configuration pin.
// The workflow entrypoint always checks the entire release manifest first.
export async function run(p,{call,approve,save,delta}){
  assert.equal(p.release_ready,true,'release locked');
  await approve();
  const id=p.baseline_version;
  async function checkActive(latest){
    const d=(await call(paths.active)).deployments[0];
    assert.equal(d.id,p.baseline_deployment);
    assert.deepEqual(d.versions,[{version_id:id,percentage:100}]);
    assert.equal((await call(paths.list)).items[0]?.id,latest);
  }
  await checkActive(id);
  const v=await call(paths.version(id));
  assert.equal(v.id,id);
  const config=async version=>assert.equal(sha(projection(await call(paths.settings),version)),p.configuration_sha256);
  await config(v);
  const before=modules(await call(paths.bundle(id)),id,false);
  const {code,map}=assemble(before(p.entry),p,delta);
  const runtime=v.resources.script_runtime;
  assert(!v.resources.assets&&!v.resources.script.assets&&!v.resources.script.containers);
  const message='Admin Kenji QA #3633 upload-only '+p.candidate_sha256;
  const metadata={main_module:p.entry,compatibility_date:runtime.compatibility_date,
    compatibility_flags:runtime.compatibility_flags??[],usage_model:runtime.usage_model,
    bindings:v.resources.bindings.map(({name})=>({name,type:'inherit'})),
    annotations:{'workers/message':message,'workers/commit_sha':p.source_merge_sha}};
  const form=new FormData();
  form.set('metadata',JSON.stringify(metadata));
  form.set(p.entry,new Blob([code],{type:'application/javascript+module'}),p.entry);
  form.set(mapName,new Blob([map],{type:'application/source-map'}),mapName);
  await config(v);await checkActive(id);
  const receipt={baseline:id,source:p.source_merge_sha,expected:p.candidate_sha256};
  const stage=status=>save({...receipt,status});
  stage('attempting-no-retry');
  const uploaded=await call(paths.upload,'POST',form);
  assert.match(uploaded.id,uuid);assert.notEqual(uploaded.id,id);
  receipt.version=uploaded.id;stage('uploaded-unverified');
  const next=await call(paths.version(uploaded.id));
  assert.equal(next.id,uploaded.id);
  assert.equal(next.annotations?.['workers/message'],message);
  await config(next);
  const after=modules(await call(paths.bundle(uploaded.id)),uploaded.id,true);
  receipt.entry_sha256=sha(after(p.entry));
  receipt.map_raw_sha256=sha(after(mapName));
  stage('readback-unverified');
  assert.equal(receipt.entry_sha256,p.candidate_sha256);
  Object.assign(receipt,mapReadback(after(mapName)));
  assert.equal(receipt.map_canonical_sha256,p.source_map.canonical_sha256);
  await checkActive(uploaded.id);await config(v);
  stage('verified-not-promoted');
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
  const save=data=>writeFileSync(join(e.RUNNER_TEMP,'admin-kenji-3633-upload-receipt.json'),
    JSON.stringify({...data,workflow_sha:e.GITHUB_SHA,run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,at:new Date().toISOString()}),{mode:0o600});
  await run(pins,{call:transport(e.CLOUDFLARE_API_TOKEN,fetch),approve,save});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Admin QA stopped. Inspect receipt before any further operation.');process.exitCode=1});
