import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const read=name=>readFileSync(new URL(name,import.meta.url));
export const sha=x=>createHash('sha256').update(x).digest('hex');
export function canonical(x) {
  return JSON.stringify(x, (_,v)=>v && typeof v==='object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
}
export function projection(s,v) {
  const bindings=a=>a.map(b=>b.type.startsWith('secret')?{name:b.name,type:b.type}:b)
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
  const b=bindings(s.bindings), runtime=v.resources.script_runtime;
  if(new Set(b.map(x=>x.name)).size!==b.length || canonical(b)!==canonical(bindings(v.resources.bindings))) throw Error('binding drift');
  for(const k of ['compatibility_date','compatibility_flags','usage_model'])
    if(canonical(s[k]??[])!==canonical(runtime[k]??[])) throw Error('runtime drift');
  const {annotations,bindings:unused,...settings}=s;
  return canonical({settings,runtime,bindings:b});
}

export const pins=JSON.parse(read('release-manifest.json'));
const source='ce6a446cb46361e74629b1be05c0b1b63b787bb5';
const target='mmd-isolated-qa-staging';
// v316 / 10c38b77: projection(settings, version), verified twice on 2026-12-16 UTC.
export const configurationPin='ddf29a0dbef1fa27146a28e646a4fe27393f1c462525792d05be2c6523c4d684';
export function validatePins(p){
  assert.equal(sha(JSON.stringify({...p,release_ready:false,operation:'local_test_only'})),
    '4c87d72149db03c90c928af04ac99b6fc95b8b3f0498251a0ddd24e838e916e2','pin drift');
}
export function ready(p,config){
  validatePins(p);
  assert.equal(p.release_ready,true,'release locked');
  assert.equal(p.operation,'upload_only','operation locked');
  assert.match(config??'',/^[a-f0-9]{64}$/,'configuration not pinned');
}
const root='/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
const script=root+'/scripts/'+target;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const paths={
  scripts:root+'/scripts',active:script+'/deployments',settings:script+'/settings',list:script+'/versions',
  version:id=>script+'/versions/'+id,
  bundle:(tag,id)=>root+'/workers/'+tag+'/versions/'+id+'?include=modules,sourcemaps',
  upload:script+'/versions?bindings_inherit=strict'
};
// Never persist thrown messages, headers, request data or provider response bodies.
class RequestFailure extends Error {
  constructor(kind,status,errors){
    super(kind);
    this.details={kind};
    if(Number.isInteger(status)&&status>=100&&status<=599)this.details.http_status=status;
    if(Array.isArray(errors))this.details.api_codes=errors.map(e=>e?.code)
      .filter(n=>Number.isSafeInteger(n)&&n>0&&n<=99999999).slice(0,5);
  }
}
export function transport(token,request){
  assert(token);
  let attempted=false;
  return async(path,method='GET',body)=>{
    const id=path.split('?')[0].split('/').at(-1);
    if(method==='GET'){
      assert(!body&&([paths.scripts,paths.active,paths.settings,paths.list].includes(path)||
        (uuid.test(id)&&(paths.version(id)===path||(/^[a-f0-9]{32}$/.test(path.split('/').at(-3))&&path===paths.bundle(path.split('/').at(-3),id))))));
    }else{
      assert(!attempted&&method==='POST'&&path===paths.upload&&body instanceof FormData);
      attempted=true;
    }
    let response,data;
    try {
      response=await request('https://api.cloudflare.com/client/v4'+path,{
        method,body,redirect:'error',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(55000)
      });
    } catch(e){
      throw new RequestFailure(e?.name==='TimeoutError'?'timeout':'transport_error');
    }
    try { data=await response.json(); }
    catch { throw new RequestFailure(response.ok?'invalid_response':'http_error',response.status); }
    if(!response.ok||data?.success===false)
      throw new RequestFailure(response.ok?'api_error':'http_error',response.status,data?.errors);
    if(data?.success!==true)throw new RequestFailure('invalid_response',response.status);
    return data.result;
  };
}
export function checkContext(e){
  assert.equal(e.GITHUB_REPOSITORY,'MMD-Prive/mmd-workers');
  assert.equal(e.GITHUB_WORKFLOW_REF,e.GITHUB_REPOSITORY+'/.github/workflows/kenji-qa-switch-v316-upload-only.yml@refs/heads/main');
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

export function decode(a,id,p,hashes){
  assert.equal(a.id,id);assert.equal(a.main_module,p.entry);
  assert(!a.sourcemaps?.length);assert.equal(a.modules.length,Object.keys(hashes).length);
  const parts=new Map();
  for(const m of a.modules){
    assert(!parts.has(m.name)&&Object.hasOwn(hashes,m.name));
    assert.equal(m.content_type,'application/javascript+module');
    const bytes=Buffer.from(m.content_base64,'base64');
    assert.equal(sha(bytes),hashes[m.name],m.name);
    parts.set(m.name,bytes.toString('utf8'));
  }
  return Object.fromEntries(Object.keys(hashes).map(k=>[k,parts.get(k)]));
}
export function assemble(base,p){
  const file='kenji-cta-qa.mjs';
  const lines=base[file].split('\n');
  let at,offset=0;
  const changes=[];
  for(const l of read('kenji-cta-qa.patch').toString().trimEnd().split('\n').slice(2)){
    if(l.startsWith('@@')){at=Number(l.match(/-(\d+)/)[1])-1+offset;continue}
    if(l.startsWith('+')){lines.splice(at,0,l.slice(1));changes.push([at++,1]);offset++}
    else{assert.equal(lines[at],l.slice(1));if(l.startsWith('-')){changes.push([at,0,lines[at]]);lines.splice(at,1);offset--}else at++}
  }
  const result={...base,[file]:lines.join('\n'),'qa-line-switch.mjs':read('qa-line-switch.mjs').toString()};
  for(const args of changes.reverse())lines.splice(...args);
  assert(lines.join('\n')===base[file]);
  assert.equal(sha(JSON.stringify(result)),p.archive_sha256);
  for(const [name,code] of Object.entries(result))assert.equal(sha(code),p.modules_sha256[name]);
  return result;
}
// v316 private UI must remain behind the Worker, including on readback.
const ui={name:'QA_LIFF_PAYMENT_UI',type:'assets'};
const routing={html_handling:'none',not_found_handling:'none',base_path:'/'};
function checkUI(bindings){
  assert.deepEqual(bindings.filter(b=>b.type==='assets'||b.name===ui.name),[ui],'unexpected asset binding');
}
function checkBundle(bundle){
  checkUI(bundle.bindings);
  assert.deepEqual(bundle.assets?.config,{...routing,run_worker_first:true},'asset routing drift');
  return bundle;
}
export async function run(p,{call,approve,save,config}){
  ready(p,config);
  await approve();
  const id=p.baseline_version;
  const workers=(await call(paths.scripts)).filter(x=>x.id===target);
  assert.equal(workers.length,1);
  const tag=workers[0].tag;
  assert.match(tag,/^[a-f0-9]{32}$/);
  async function checkActive(latest){
    const d=(await call(paths.active)).deployments[0];
    assert.equal(d.id,p.baseline_deployment);
    assert.deepEqual(d.versions,[{version_id:id,percentage:100}]);
    assert.equal((await call(paths.list)).items[0]?.id,latest);
  }
  const verifyConfig=async version=>{
    const v=await call(paths.version(version));
    assert.equal(v.id,version);
    const r=v.resources;
    assert(!r.assets&&!r.script.assets&&!r.script.containers);
    checkUI(r.bindings);
    assert.deepEqual(r.script_runtime.assets,{...routing,serve_directly:false,raw_run_worker_first:true},'asset runtime drift');
    assert.equal(sha(projection(await call(paths.settings),v)),config);
    return v;
  };
  await checkActive(id);
  const v=await verifyConfig(id),runtime=v.resources.script_runtime;
  assert.equal(v.number,p.baseline_number);
  assert.equal(runtime.compatibility_date,p.compatibility_date);
  const base=decode(checkBundle(await call(paths.bundle(tag,id))),id,p,p.baseline_modules_sha256);
  const result=assemble(base,p);
  const message='Isolated QA switch upload-only '+p.archive_sha256;
  const metadata={main_module:p.entry,compatibility_date:runtime.compatibility_date,
    compatibility_flags:runtime.compatibility_flags??[],usage_model:runtime.usage_model,
    keep_assets:true,
    bindings:v.resources.bindings.map(({name,type})=>type==='assets'?ui:{name,type:'inherit',version_id:id}),
    annotations:{'workers/message':message,'workers/commit_sha':source}};
  const form=new FormData();
  form.set('metadata',JSON.stringify(metadata));
  for(const [name,code] of Object.entries(result))
    form.set(name,new Blob([code],{type:'application/javascript+module'}),name);
  await verifyConfig(id);await checkActive(id);
  const receipt={worker:target,baseline:id,source,expected:p.archive_sha256,
    keep_assets:true,asset_bytes_verified:false,asset_config_verified:false};
  const stage=status=>save({...receipt,status});
  stage('attempting-no-retry');
  let phase='upload';
  try {
    const uploaded=await call(paths.upload,'POST',form);
    phase='version_id';
    if(typeof uploaded?.id!=='string'||!uuid.test(uploaded.id)||uploaded.id===id)
      throw new RequestFailure('invalid_version_id');
    receipt.version=uploaded.id;
    phase='save_version';
    stage('uploaded-unverified');
    phase='readback_config';
    const next=await verifyConfig(uploaded.id);
    phase='readback_annotation';
    assert.equal(next.annotations?.['workers/message'],message);
    phase='readback_bundle';
    const bundle=await call(paths.bundle(tag,uploaded.id));
    phase='readback_assets';
    checkBundle(bundle);
    phase='readback_hash';
    const after=decode(bundle,uploaded.id,p,p.modules_sha256);
    receipt.archive_sha256=sha(JSON.stringify(after));
    assert.equal(receipt.archive_sha256,p.archive_sha256);
    phase='traffic_and_latest';
    await checkActive(uploaded.id);
    phase='baseline_config';
    await verifyConfig(id);
  } catch(e){
    receipt.diagnostic={phase,...(e instanceof RequestFailure?e.details:{kind:'check_failed'})};
    stage(receipt.version?'uploaded-unverified':'attempting-no-retry');
    throw e;
  }
  receipt.asset_config_verified=true;
  stage('modules-config-verified-asset-bytes-unproven-not-promoted');
}
async function main(){
  if(process.argv[2]==='--check-ready'){
    try { ready(pins,configurationPin); }
    catch { console.error('NOT_READY: check release_ready, operation and staging configuration pin. No upload attempted.');process.exitCode=1; }
    return;
  }
  ready(pins,configurationPin);
  const e={...process.env,PRODUCTION_ENVIRONMENT_NAME:'mmd-production-mutation'};
  checkContext(e);
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  const approve=async()=>{
    const {verifyProductionApproval}=await import('../admin-production-approval.mjs');
    const {inspectEnvironment}=await import('../admin-production-validation.mjs');
    await verifyProductionApproval(e);
    assert.equal((await inspectEnvironment(e)).ready,true);
    assert.equal(git('rev-parse','HEAD'),e.GITHUB_SHA);
    assert.equal(git('status','--porcelain'),'');
    assert.equal(git('merge-base',source,'HEAD'),source);
    git('diff','--quiet',source,'HEAD','--','scripts/kenji-qa-switch-v316/qa-line-switch.mjs',
      'scripts/kenji-qa-switch-v316/kenji-cta-qa.patch');
  };
  const save=data=>writeFileSync(join(e.RUNNER_TEMP,'kenji-qa-switch-v316-upload-receipt.json'),
    JSON.stringify({...data,workflow_sha:e.GITHUB_SHA,run:e.GITHUB_RUN_ID,attempt:e.GITHUB_RUN_ATTEMPT,at:new Date().toISOString()}),{mode:0o600});
  await run(pins,{config:configurationPin,call:transport(e.CLOUDFLARE_API_TOKEN,fetch),approve,save});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Isolated QA stopped. Inspect receipt before any further operation.');process.exitCode=1});
