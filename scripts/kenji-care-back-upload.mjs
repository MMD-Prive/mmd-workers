import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const pins=JSON.parse(readFileSync(new URL('./kenji-care-back-upload-manifest.json',import.meta.url)));
const sha=x=>createHash('sha256').update(x).digest('hex');
export function applyExact(entry, manifest=pins){
  assert.equal(sha(entry),manifest.baseline_sha256,'baseline entry drift');
  const base=entry.toString('utf8');
  assert.ok(Buffer.from(base).equals(entry),'invalid UTF-8 roundtrip');
  let code=base;
  for(const h of manifest.patches){
    assert.equal(sha(h.before),h.before_sha256,h.id);
    assert.equal(sha(h.after),h.after_sha256,h.id);
    assert.equal(code.split(h.before).length,2,h.id);
    assert.equal(code.indexOf(h.before),h.offset,h.id);
    code=code.slice(0,h.offset)+h.after+code.slice(h.offset+h.before.length);
  }
  assert.equal(sha(code),manifest.candidate_sha256,'candidate drift');
  let restored=code;
  for(const h of [...manifest.patches].reverse()){
    assert.equal(restored.slice(h.offset,h.offset+h.after.length),h.after,h.id);
    restored=restored.slice(0,h.offset)+h.before+restored.slice(h.offset+h.after.length);
  }
  assert.equal(restored,base,'non-reversible delta');
  return Buffer.from(code);
}
export function build({versionId,modules}){
  assert.equal(versionId,pins.baseline_version,'wrong baseline version');
  assert.deepEqual([...modules.keys()].sort(),Object.keys(pins.baseline_module_sha256).sort(),'baseline module set drift');
  for(const [name,bytes] of modules) assert.equal(sha(bytes),pins.baseline_module_sha256[name],name);
  return new Map([...modules,[pins.module,applyExact(modules.get(pins.module))]]);
}
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateSourceState,uploadMetadata,versionConfiguration} from './admin-current-session-code-only.mjs';
import {verifyProductionApproval,environmentName} from './admin-production-approval.mjs';
import {inspectEnvironment} from './admin-production-validation.mjs';
import {createKillSwitchReadback} from './kenji-3322-upload-evidence.mjs';

const root='/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
const script=root+'/scripts/member-dashboard-chat-worker';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const paths={deployment:script+'/deployments',settings:script+'/settings',list:script+'/versions',
  adminDeployment:root+'/scripts/admin-worker/deployments',
  adminVersion:root+'/scripts/admin-worker/versions/'+pins.kill_switch_readback.admin_version,
  version:id=>script+'/versions/'+id, artifact:id=>root+'/workers/0879743e79f14eb1999a93cabe328397/versions/'+id+'?include=modules,sourcemaps',
  upload:script+'/versions?bindings_inherit=strict'};
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const canon=x=>JSON.stringify(stable(x));
const project=b=>b.map(x=>['secret_text','secret_key'].includes(x.type)?{type:x.type,name:x.name}:x).sort((a,b)=>a.name.localeCompare(b.name));
export function config(s,v) {
  assert.equal(canon(project(s.bindings)),canon(project(v.resources.bindings)));
  for(const k of ['compatibility_date','compatibility_flags','usage_model'])
    assert.equal(canon(s[k]??[]),canon(v.resources.script_runtime[k]??[]));
  const fingerprint=sha(canon({bindings:project(s.bindings),compatibility_date:s.compatibility_date,
    compatibility_flags:s.compatibility_flags??[],usage_model:s.usage_model,placement:s.placement??null,
    observability:s.observability??null,logpush:s.logpush??null,tail_consumers:s.tail_consumers??[]}));
  assert.equal(fingerprint,pins.settings_projection_sha256);
  for(const [k,value] of Object.entries(pins.expected_flags)){
    const matches=s.bindings.filter(b=>b.name===k);
    assert.equal(matches.length,1);assert.equal(matches[0].type,'plain_text');assert.equal(matches[0].text,value);
  }
}
export function transport(token,fetcher=fetch,writeAllowed=false) {
  assert.ok(token);
  return async(path,method='GET',body)=>{
    const id=path.match(/\/versions\/([0-9a-f-]+)(?:\?include=modules,sourcemaps)?$/)?.[1];
    const read=[paths.deployment,paths.settings,paths.list,paths.adminDeployment,paths.adminVersion].includes(path)||
      id&&uuid.test(id)&&[paths.version(id),paths.artifact(id)].includes(path);
    assert.ok(method==='GET'&&read || writeAllowed&&method==='POST'&&path===paths.upload&&body instanceof FormData,'outside upload-only scope');
    const res=await fetcher('https://api.cloudflare.com/client/v4'+path,{method,body,redirect:'error',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(55000)});
    assert.ok(res.ok,'Cloudflare request failed');
    const data=await res.json();assert.equal(data.success,true);return data.result;
  };
}

const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function vlq(n) {
  let v=Math.abs(n)*2+(n<0?1:0),s='';
  do{let d=v&31;v>>>=5;s+=b64[d+(v?32:0)];}while(v);
  return s;
}
// CARE BACK only: exactly two in-place assignments, neither changes line count.
export function careBackSourceMap(baseline, candidate, file) {
  const old=baseline.toString('utf8'), next=candidate.toString('utf8');
  assert.ok(Buffer.from(old).equals(baseline)&&Buffer.from(next).equals(candidate),'invalid UTF-8 roundtrip');
  const before=old.split('\n'), after=next.split('\n');
  assert.equal(after.length,before.length,'CARE BACK line count drift');
  const changed=[];let previous=0;
  const mappings=after.map((line,i)=>{
    if(before[i]!==line){
      const pattern=/^\s*(phase2End|phase2Overview) = /;
      const key=before[i].match(pattern)?.[1];
      assert.ok(key&&line.match(pattern)?.[1]===key,'unexpected source-map line change');
      changed.push(key);return '';
    }
    const seg='AA'+vlq(i-previous)+'A';previous=i;
    return seg;
  }).join(';');
  assert.deepEqual(changed,['phase2End','phase2Overview']);
  return Buffer.from(JSON.stringify({version:3,file,sources:['baseline/'+file],sourcesContent:[old],names:[],mappings})+'\n');
}

const sidecarName=pins.module+'.map';
// Only the generated v3 sidecar may vary in JSON representation on readback.
// Preserve the generator's key order so the canonical digest uses its existing pin.
export function canonicalSourceMap(bytes){
  const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const m=JSON.parse(raw);
  const keys=['version','file','sources','sourcesContent','names','mappings'];
  if(!m||Array.isArray(m)||Object.keys(m).length!==keys.length||
    !keys.every(k=>Object.hasOwn(m,k))||m.version!==3||
    typeof m.file!=='string'||typeof m.mappings!=='string'||
    ![m.sources,m.sourcesContent,m.names].every(a=>Array.isArray(a)&&a.every(x=>typeof x==='string'))||
    m.sources.length!==m.sourcesContent.length)throw Error('unexpected source-map schema');
  // The supported schema has no nested objects. Count property tokens to reject
  // duplicate keys that JSON.parse would otherwise silently overwrite.
  let properties=0;
  for(let i=0;i<raw.length;i++){
    if(raw[i]!=='"')continue;
    for(i++;i<raw.length&&raw[i]!=='"';i++)if(raw[i]==='\\')i++;
    let end=i+1;
    while(end<raw.length&&/[ \t\r\n]/.test(raw[end]))end++;
    if(raw[end]===':')properties++;
  }
  if(properties!==keys.length)throw Error('duplicate source-map key');
  return JSON.stringify(Object.fromEntries(keys.map(k=>[k,m[k]])));
}
export const readbackModuleHashes=modules=>Object.fromEntries([...modules].map(([name,bytes])=>{
  const hash={raw_sha256:sha(bytes)};
  if(name===sidecarName){
    try{hash.canonical_sha256=sha(canonicalSourceMap(bytes));}
    catch{hash.canonical_sha256=null;}
  }
  return [name,hash];
}));
export function verifyReadbackHashes(expected,read,sidecar,onMap=()=>{}){
  assert.deepEqual(Object.keys(read).sort(),Object.keys(expected).sort(),'readback module set drift');
  const want=expected[sidecar],got=read[sidecar];
  assert.ok(want&&got,'source map evidence missing');
  const map={expected_raw_sha256:want.raw_sha256,readback_raw_sha256:got.raw_sha256,
    expected_canonical_sha256:want.canonical_sha256,readback_canonical_sha256:got.canonical_sha256,
    raw_match:got.raw_sha256===want.raw_sha256,
    canonical_match:Boolean(want.canonical_sha256&&got.canonical_sha256===want.canonical_sha256)};
  onMap(map);
  for(const [name,hash] of Object.entries(read))if(name!==sidecar)
    assert.equal(hash.raw_sha256,expected[name].raw_sha256,name);
  assert.ok(map.canonical_match,'source-map canonical JSON drift');
  return map;
}
export async function readOwnerControl(call,ownerReadback){
  const {admin_version}=pins.kill_switch_readback;
  const d=(await call(paths.adminDeployment)).deployments[0];
  assert.deepEqual(d.versions,[{version_id:admin_version,percentage:100}],'Admin control source version drift');
  const a=await call(paths.adminVersion);
  assert.equal(a.id,admin_version);
  const bindings=a.resources.bindings.filter(b=>b.name==='AIRTABLE_BASE_ID');
  assert.equal(bindings.length,1);
  assert.equal(bindings[0].type,'plain_text');
  assert.equal(bindings[0].text,'appsV1ILPRfIjkaYg','Admin control source base drift');
  const control=await ownerReadback();
  assert.equal(control?.verified,true);
  assert.equal(control?.enabled,pins.kill_switch_expected.enabled);
  assert.equal(control?.version,pins.kill_switch_expected.version);
  return control;
}
const toModules=a=>{
  assert.equal(a.main_module,pins.module);
  const m=new Map(a.modules.map(x=>[x.name,Buffer.from(x.content_base64,'base64')]));
  assert.equal(m.size,a.modules.length);return m;
};
export async function runUpload({approve,call,save,syntax,ownerReadback}) {
  const receipt={worker:pins.worker,source_sha:pins.source_merge_sha,baseline_version:pins.baseline_version,
    candidate_sha256:pins.candidate_sha256,line_parity_scope:pins.line_parity.scope,traffic_change_requested:false};
  const stage=phase=>{receipt.phase=phase;save({...receipt});};
  stage('preflight');
  const versionId=pins.baseline_version;
  const active=async()=>{
    const d=(await call(paths.deployment)).deployments[0];
    assert.equal(d.id,pins.baseline_deployment);assert.deepEqual(d.versions,[{version_id:versionId,percentage:100}]);
  };
  await approve();await active();
  assert.equal(pins.release_ready,true,'manifest release_ready must be true');
  const v=await call(paths.version(versionId));
  assert.equal(v.id,versionId);config(await call(paths.settings),v);
  const artifact=await call(paths.artifact(versionId));
  const modules=toModules(artifact);
  const candidate=build({versionId:artifact.id,modules});
  syntax(candidate.get(pins.module));
  receipt.config_parity=true;receipt.baseline_traffic=100;receipt.model_off=true;
  stage('source-map-alignment');
  const map=careBackSourceMap(modules.get(pins.module),candidate.get(pins.module),pins.module);
  assert.equal(sha(map),pins.candidate_source_map.sha256,'corrected source-map hash drift');
  assert.equal(sha(canonicalSourceMap(map)),pins.candidate_source_map.canonical_sha256,'source-map canonical hash drift');
  candidate.set(sidecarName,map);
  await approve();await active();config(await call(paths.settings),v);
  assert.equal((await call(paths.list)).items[0]?.id,versionId,'strict inheritance baseline is not the latest version');
  const metadata=uploadMetadata(v,pins.source_merge_sha);
  metadata.main_module=pins.module;
  metadata.annotations['workers/message']='Kenji CARE BACK #3447 upload-only '+pins.candidate_sha256;
  const form=new FormData();form.set('metadata',JSON.stringify(metadata));
  for(const [name,bytes] of candidate)form.set(name,new Blob([bytes],{type:name===sidecarName?'application/source-map':'application/javascript+module'}),name);
  stage('verify-live-owner-control');
  receipt.kill_switch=await readOwnerControl(call,ownerReadback);
  stage('upload-attempted-outcome-unknown');
  const result=await call(paths.upload,'POST',form);
  assert.match(result.id,uuid);assert.notEqual(result.id,versionId);
  receipt.candidate_version=result.id;stage('uploaded-not-promoted');
  const read=await call(paths.version(result.id));assert.equal(read.id,result.id);
  assert.deepEqual(versionConfiguration(read),versionConfiguration(v));
  assert.equal(read.annotations?.['workers/message'],metadata.annotations['workers/message']);
  const readBundle=await call(paths.artifact(result.id));assert.equal(readBundle.id,result.id);
  const readModules=toModules(readBundle);
  const sourceMap=verifyReadbackHashes(readbackModuleHashes(candidate),readbackModuleHashes(readModules),sidecarName,evidence=>{
    receipt.source_map_readback=evidence;save({...receipt});
  });
  await active();config(await call(paths.settings),v);
  receipt.kill_switch_after=await readOwnerControl(call,ownerReadback);
  receipt.exact_code_hash_verified=true;
  receipt.exact_candidate_hash_verified=sourceMap.raw_match;
  stage('upload-readback-complete');return receipt;
}
async function main(){
  const e={...process.env,PRODUCTION_ENVIRONMENT_NAME:environmentName};
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trimEnd();
  const approve=async()=>{
    assert.equal(e.GITHUB_ACTOR,'mmdprive');assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
    assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(e.GITHUB_REF,'refs/heads/main');
    assert.equal(e.PRODUCTION_APPROVED,'true');assert.equal(e.APPROVED_SHA,e.GITHUB_SHA);
    await verifyProductionApproval(e);assert.equal((await inspectEnvironment(e)).ready,true);
    validateSourceState({expectedSha:e.GITHUB_SHA,headSha:git('rev-parse','HEAD'),dirtyStatus:git('status','--porcelain=v1','--untracked-files=all')});
    assert.equal(git('merge-base',pins.source_merge_sha,'HEAD'),pins.source_merge_sha);
  };
  const save=x=>writeFileSync(join(e.RUNNER_TEMP,'kenji-care-back-upload-receipt.json'),JSON.stringify(x,null,2),{mode:0o600});
  const syntax=b=>execFileSync(process.execPath,['--input-type=module','--check'],{input:b,stdio:['pipe','pipe','pipe']});
  const ownerReadback=()=>createKillSwitchReadback(e.AIRTABLE_API_KEY)();
  await runUpload({approve,save,syntax,ownerReadback,call:transport(e.CLOUDFLARE_API_TOKEN,fetch,true)});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Kenji CARE BACK #3447 upload-only stopped; inspect receipt. No retry.');process.exitCode=1;});
