import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const pins=JSON.parse(readFileSync(new URL('./kenji-care-back-upload-manifest.json',import.meta.url)));
const sha=x=>createHash('sha256').update(x).digest('hex');
export function applyExact(entry, manifest=pins){
  assert.equal(sha(entry),manifest.baseline_sha256,'baseline entry drift');
  assert.ok(manifest.patches.every(h=>Number.isInteger(h.offset))&&/^[a-f0-9]{64}$/.test(manifest.candidate_sha256??''),'candidate pins pending');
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
// Read-only: derive the pending pins from the SHA-verified baseline entry.
// Nothing is uploaded; the output is reviewed and written into the manifest by hand.
export function locate(entry, manifest=pins){
  assert.equal(sha(entry),manifest.baseline_sha256,'baseline entry drift');
  let code=entry.toString('utf8');
  assert.ok(Buffer.from(code).equals(entry),'invalid UTF-8 roundtrip');
  const offsets=[];
  for(const h of manifest.patches){
    assert.equal(code.split(h.before).length,2,'anchor not unique in baseline: '+h.id);
    const offset=code.indexOf(h.before);offsets.push({id:h.id,offset});
    code=code.slice(0,offset)+h.after+code.slice(offset+h.before.length);
  }
  const candidate=Buffer.from(code);
  const map=careBackSourceMap(entry,candidate,manifest.module,manifest.patches);
  return {offsets,candidate_sha256:sha(candidate),source_map_sha256:sha(map),source_map_canonical_sha256:sha(canonicalSourceMap(map))};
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
  // Beta Versions API: the only upload path where "inherit" can name a version.
  // The script-level endpoint always inherits from the latest upload and rejects
  // any other version_id with error 10057.
  upload:root+'/workers/0879743e79f14eb1999a93cabe328397/versions?deploy=false'};
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const canon=x=>JSON.stringify(stable(x));
const project=b=>b.map(x=>['secret_text','secret_key'].includes(x.type)?{type:x.type,name:x.name}:x).sort((a,b)=>a.name.localeCompare(b.name));
export const settingsFingerprint=s=>sha(canon({bindings:project(s.bindings),compatibility_date:s.compatibility_date,
  compatibility_flags:s.compatibility_flags??[],usage_model:s.usage_model,placement:s.placement??null,
  observability:s.observability??null,logpush:s.logpush??null,tail_consumers:s.tail_consumers??[]}));
export const bindingsFingerprint=bindings=>sha(canon(project(bindings)));
const one=(bindings,name)=>{const m=bindings.filter(b=>b.name===name);assert.equal(m.length,1,'binding '+name);return m[0];};
// Settings always describe the newest upload. The newest upload must be the active
// baseline itself, so nothing uploaded since (or a dashboard edit) can be picked up.
export function latestVersion(list,expected=pins.latest_settings.version){
  assert.equal(list.items?.[0]?.id,expected,'latest version drift: an upload exists after the active baseline');
}
export function latestSettings(s){
  const L=pins.latest_settings,g=pins.next_lv_flag;
  assert.equal(s.bindings.length,L.binding_count,'latest settings binding count drift');
  const flag=one(s.bindings,g.name);
  assert.deepEqual({type:flag.type,text:flag.text},{type:g.type,text:g.text},'latest settings Next LV flag');
}
// Active 69b204e3 = b4ea9d5a modules + member-home 53bcdb22 + the Next LV flag "true".
// Its LINE/Kenji flags are the parity reference.
export function baselineConfig(v){
  const b=v.resources.bindings,g=pins.next_lv_flag;
  assert.equal(b.length,pins.latest_settings.baseline_binding_count,'baseline binding count drift');
  const flag=one(b,g.name);
  assert.deepEqual({type:flag.type,text:flag.text},{type:g.type,text:g.text},'baseline Next LV flag');
  for(const [k,value] of Object.entries(pins.expected_flags)){
    const m=one(b,k);assert.equal(m.type,'plain_text');assert.equal(m.text,value);
  }
  for(const k of pins.preserved_from_baseline) one(b,k);
}
// Every binding inherits from the pinned baseline version, never from "latest".
// The one written binding keeps the Next LV flag on, so V Final Home stays live on
// this version and on anything that later builds on it.
export function candidateBindings(v){
  const g=pins.next_lv_flag;
  assert.equal(g.text,'true','Next LV must stay on');
  return [...v.resources.bindings.filter(b=>b.name!==g.name).map(b=>({name:b.name,type:'inherit',version_id:pins.baseline_version})),
    {name:g.name,type:g.type,text:g.text}];
}
const stripFlag=x=>({...x,resources:{...x.resources,bindings:x.resources.bindings.filter(b=>b.name!==pins.next_lv_flag.name)}});
// A version upload cannot carry Durable Object migrations, so its runtime has no
// migration_tag; the script keeps its tag. Owner decision (9 Dec 2569 00:20 BKK):
// ignore exactly that one gap. Any other tag, or a tag on the candidate, still fails.
export function runtimeGap(read,v){
  const want=pins.version_upload_runtime_gap?.migration_tag;
  const rr=read.resources.script_runtime??{},br=v.resources.script_runtime??{};
  if(!want||('migration_tag' in rr)||br.migration_tag!==want)return [read,v];
  const {migration_tag,...rest}=br;
  return [read,{...v,resources:{...v.resources,script_runtime:rest}}];
}
export function verifyCandidateConfig(read,v){
  const g=pins.next_lv_flag,rb=read.resources.bindings;
  const flag=one(rb,g.name);assert.deepEqual({type:flag.type,text:flag.text},{type:'plain_text',text:'true'},'Next LV flag readback');
  const [r,b]=runtimeGap(read,v);
  assert.deepEqual(versionConfiguration(stripFlag(r)),versionConfiguration(stripFlag(b)),'candidate differs from baseline beyond the Next LV flag');
  for(const k of pins.preserved_from_baseline) assert.deepEqual(one(rb,k),one(v.resources.bindings,k),k+' changed');
}
// Exactly one written binding (the Next LV flag, "true"); every other binding
// inherits from the pinned baseline; the candidate is never deployed by this call.
export function uploadBodyInScope(body){
  const g=pins.next_lv_flag;
  if(!body||typeof body!=='object'||!Array.isArray(body.bindings)||!Array.isArray(body.modules))return false;
  const written=body.bindings.filter(b=>b.type!=='inherit');
  return written.length===1&&written[0].name===g.name&&written[0].type==='plain_text'&&written[0].text==='true'&&
    body.bindings.every(b=>b.type!=='inherit'||b.version_id===pins.baseline_version&&b.name!==g.name)&&
    body.main_module===pins.module&&!('deploy' in body);
}
export function transport(token,fetcher=fetch,writeAllowed=false) {
  assert.ok(token);
  return async(path,method='GET',body)=>{
    const id=path.match(/\/versions\/([0-9a-f-]+)(?:\?include=modules,sourcemaps)?$/)?.[1];
    const read=[paths.deployment,paths.settings,paths.list,paths.adminDeployment,paths.adminVersion].includes(path)||
      id&&uuid.test(id)&&[paths.version(id),paths.artifact(id)].includes(path);
    assert.ok(method==='GET'&&read&&body===undefined || writeAllowed&&method==='POST'&&path===paths.upload&&uploadBodyInScope(body),'outside upload-only scope');
    const res=await fetcher('https://api.cloudflare.com/client/v4'+path,{method,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',
      headers:{authorization:'Bearer '+token,...(body===undefined?{}:{'content-type':'application/json'})},signal:AbortSignal.timeout(55000)});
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
// CARE BACK only: in-place replacements that never add or remove a line. Only the
// lines that hold a pinned patch may differ; they stay unmapped, every other line
// maps 1:1 to the SHA-verified baseline. (b4ea9d5a keeps both assignments on one line.)
export function careBackSourceMap(baseline, candidate, file, patches=pins.patches) {
  const old=baseline.toString('utf8'), next=candidate.toString('utf8');
  assert.ok(Buffer.from(old).equals(baseline)&&Buffer.from(next).equals(candidate),'invalid UTF-8 roundtrip');
  const before=old.split('\n'), after=next.split('\n');
  assert.equal(after.length,before.length,'CARE BACK line count drift');
  const allowed=new Set();let code=old;
  for(const h of patches){
    assert.ok(!h.before.includes('\n')&&!h.after.includes('\n'),'patch spans lines: '+h.id);
    const at=code.indexOf(h.before);assert.ok(at>=0,'patch anchor missing: '+h.id);
    allowed.add(code.slice(0,at).split('\n').length-1);
    code=code.slice(0,at)+h.after+code.slice(at+h.before.length);
  }
  const changed=[];let previous=0;
  const mappings=after.map((line,i)=>{
    if(before[i]!==line){
      assert.ok(allowed.has(i),'unexpected source-map line change');
      changed.push(i);return '';
    }
    const seg='AA'+vlq(i-previous)+'A';previous=i;
    return seg;
  }).join(';');
  assert.deepEqual(changed,[...allowed].sort((x,y)=>x-y),'patched lines unchanged');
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
const contentTypes=new Map();
const toModules=a=>{
  assert.equal(a.main_module,pins.module);
  const m=new Map(a.modules.map(x=>[x.name,Buffer.from(x.content_base64,'base64')]));
  for(const x of a.modules)if(!contentTypes.has(x.name))contentTypes.set(x.name,x.content_type);
  assert.equal(m.size,a.modules.length);return m;
};
const activeIsBaseline=async call=>{
  // Deployment id is not pinned: rollbacks create new deployments.
  const d=(await call(paths.deployment)).deployments[0];
  assert.deepEqual(d.versions,[{version_id:pins.baseline_version,percentage:100}],'active version drift');
};
// Everything the upload sends, built only from GETs. Shared by the read-only dry run.
export async function assembleCandidate({call,syntax,latest}){
  const v=await call(paths.version(pins.baseline_version));
  assert.equal(v.id,pins.baseline_version);baselineConfig(v);
  latestVersion(await call(paths.list),latest);latestSettings(await call(paths.settings));
  const artifact=await call(paths.artifact(pins.baseline_version));
  const modules=toModules(artifact);
  const candidate=build({versionId:artifact.id,modules});
  syntax(candidate.get(pins.module));
  const map=careBackSourceMap(modules.get(pins.module),candidate.get(pins.module),pins.module);
  assert.equal(sha(map),pins.candidate_source_map.sha256,'corrected source-map hash drift');
  assert.equal(sha(canonicalSourceMap(map)),pins.candidate_source_map.canonical_sha256,'source-map canonical hash drift');
  candidate.set(sidecarName,map);
  const metadata=uploadMetadata(v,pins.source_merge_sha);
  metadata.bindings=candidateBindings(v);
  metadata.main_module=pins.module;
  metadata.annotations['workers/message']='Kenji CARE BACK Dec 13 on 69b204e3 upload-only '+pins.candidate_sha256;
  const body={...metadata,modules:[...candidate].map(([name,bytes])=>({name,
    content_type:name===sidecarName?'application/source-map':contentTypes.get(name)??'application/javascript+module',
    content_base64:bytes.toString('base64')}))};
  assert.ok(uploadBodyInScope(body),'upload body outside scope');
  return {v,modules,candidate,metadata,body};
}
export async function runUpload({approve,call,save,syntax,ownerReadback}) {
  const receipt={worker:pins.worker,source_sha:pins.source_merge_sha,baseline_version:pins.baseline_version,
    candidate_sha256:pins.candidate_sha256,line_parity_scope:pins.line_parity.scope,traffic_change_requested:false};
  const stage=phase=>{receipt.phase=phase;save({...receipt});};
  stage('preflight');
  const active=()=>activeIsBaseline(call);
  await approve();await active();
  assert.equal(pins.release_ready,true,'manifest release_ready must be true');
  const {v,candidate,metadata,body}=await assembleCandidate({call,syntax});
  stage('source-map-alignment');
  receipt.config_parity=true;receipt.next_lv_flag='true';receipt.baseline_traffic=100;receipt.model_off=true;
  await approve();await active();latestVersion(await call(paths.list));latestSettings(await call(paths.settings));
  stage('verify-live-owner-control');
  receipt.kill_switch=await readOwnerControl(call,ownerReadback);
  stage('upload-attempted-outcome-unknown');
  const result=await call(paths.upload,'POST',body);
  assert.match(result.id,uuid);assert.notEqual(result.id,pins.baseline_version);
  receipt.candidate_version=result.id;stage('uploaded-not-promoted');
  const read=await call(paths.version(result.id));assert.equal(read.id,result.id);
  verifyCandidateConfig(read,v);
  assert.equal(read.annotations?.['workers/message'],metadata.annotations['workers/message']);
  const readBundle=await call(paths.artifact(result.id));assert.equal(readBundle.id,result.id);
  const readModules=toModules(readBundle);
  const sourceMap=verifyReadbackHashes(readbackModuleHashes(candidate),readbackModuleHashes(readModules),sidecarName,evidence=>{
    receipt.source_map_readback=evidence;save({...receipt});
  });
  await active();
  const after=await call(paths.settings);
  const flag=one(after.bindings,pins.next_lv_flag.name);
  assert.deepEqual({type:flag.type,text:flag.text},{type:'plain_text',text:'true'},'latest settings Next LV flag after upload');
  receipt.kill_switch_after=await readOwnerControl(call,ownerReadback);
  receipt.exact_code_hash_verified=true;
  receipt.exact_candidate_hash_verified=sourceMap.raw_match;
  stage('upload-readback-complete');return receipt;
}
// Read-only dry run: every check the upload makes before its POST, with the read
// token. No upload, no deploy, no settings write; the transport has no write authority.
// On a module drift it reports the live hashes instead of stopping silently.
export async function preparePins({call,save,syntax}){
  const out={status:'dry-run-started',baseline_version:pins.baseline_version,release_ready:pins.release_ready};
  try{
    await activeIsBaseline(call);
    const {v,modules,candidate,body}=await assembleCandidate({call,syntax});
    Object.assign(out,{status:'dry-run-passed-no-upload',
      line_auto_reply_enabled:one(v.resources.bindings,'LINE_AUTO_REPLY_ENABLED').text,
      next_lv_flag:one(v.resources.bindings,pins.next_lv_flag.name).text,
      written_bindings:body.bindings.filter(b=>b.type!=='inherit'),inherited_bindings:body.bindings.filter(b=>b.type==='inherit').length,
      candidate_sha256:sha(candidate.get(pins.module)),source_map_sha256:sha(candidate.get(sidecarName)),...locate(modules.get(pins.module))});
  }catch(error){
    out.status='dry-run-stopped';out.reason=String(error?.message||error).slice(0,300);
    try{
      const artifact=await call(paths.artifact(pins.baseline_version));
      out.live_module_sha256=Object.fromEntries(artifact.modules.map(x=>[x.name,sha(Buffer.from(x.content_base64,'base64'))]));
      out.module_drift=Object.keys({...out.live_module_sha256,...pins.baseline_module_sha256})
        .filter(k=>out.live_module_sha256[k]!==pins.baseline_module_sha256[k]);
    }catch{}
    try{const d=(await call(paths.deployment)).deployments[0];out.active_versions=d.versions;}catch{}
    try{out.latest_version=(await call(paths.list)).items?.[0]?.id??null;}catch{}
    save(out);throw error;
  }
  save(out);return out;
}
// Read-only: re-run every post-upload check on an uploaded candidate and say which
// one fails, with the differing keys (never secret values). No upload, no deploy.
const redact=b=>['secret_text','secret_key'].includes(b?.type)?{name:b.name,type:b.type}:b;
export function configDiff(read,v){
  const [r,bv]=runtimeGap(read,v);
  const a=versionConfiguration(stripFlag(r)),b=versionConfiguration(stripFlag(bv));
  const out={};
  for(const k of ['runtime','script','cache_options'])if(canon(a[k])!==canon(b[k]))out[k]={candidate:a[k],baseline:b[k]};
  const ba=new Map(a.bindings.map(x=>[x.name,x])),bb=new Map(b.bindings.map(x=>[x.name,x]));
  const names=[...new Set([...ba.keys(),...bb.keys()])].sort();
  const bindings=names.filter(n=>canon(ba.get(n))!==canon(bb.get(n))).map(n=>{
    const x=ba.get(n),y=bb.get(n);
    const fields=x&&y?[...new Set([...Object.keys(x),...Object.keys(y)])].filter(f=>canon(x[f])!==canon(y[f])):[];
    return {name:n,in_candidate:!!x,in_baseline:!!y,type:(x??y).type,differing_fields:fields};
  });
  if(bindings.length)out.bindings=bindings;
  return out;
}
export async function checkCandidate({call,save,syntax,candidateVersion}){
  assert.match(candidateVersion??'',uuid,'candidate_version required');
  const out={status:'check-started',candidate_version:candidateVersion,baseline_version:pins.baseline_version,checks:{}};
  const step=async(name,fn)=>{try{const r=await fn();out.checks[name]='ok';return r;}catch(e){out.checks[name]='FAILED: '+String(e?.message||e).slice(0,300);return undefined;}};
  await step('active_is_baseline',()=>activeIsBaseline(call));
  // The candidate is now the newest upload; nothing may have been uploaded after it.
  const built=await step('rebuild_expected_candidate',()=>assembleCandidate({call,syntax,latest:candidateVersion}));
  const read=await step('read_candidate',async()=>{const r=await call(paths.version(candidateVersion));assert.equal(r.id,candidateVersion);return r;});
  if(read){
    out.candidate_annotations=read.annotations??null;
    out.candidate_metadata_keys=Object.keys(read).sort();
    if(built){
      await step('config_matches_baseline',()=>{verifyCandidateConfig(read,built.v);});
      if(out.checks.config_matches_baseline!=='ok')out.config_diff=configDiff(read,built.v);
      await step('annotation',()=>{assert.equal(read.annotations?.['workers/message'],built.metadata.annotations['workers/message']);});
    }
  }
  const bundle=await step('read_candidate_artifact',async()=>{const r=await call(paths.artifact(candidateVersion));assert.equal(r.id,candidateVersion);return r;});
  if(bundle&&built){
    out.source_map_readback=await step('modules_and_source_map',()=>verifyReadbackHashes(readbackModuleHashes(built.candidate),readbackModuleHashes(toModules(bundle)),sidecarName))??null;
  }
  await step('latest_settings_flag_on',async()=>{
    const after=await call(paths.settings);const flag=one(after.bindings,pins.next_lv_flag.name);
    assert.deepEqual({type:flag.type,text:flag.text},{type:'plain_text',text:'true'});
  });
  out.status=Object.values(out.checks).every(v=>v==='ok')&&Object.keys(out.checks).length===8?'candidate-verified-no-deploy':'candidate-check-failed';
  save(out);return out;
}
async function main(){
  const e={...process.env,PRODUCTION_ENVIRONMENT_NAME:environmentName};
  const syntax=b=>execFileSync(process.execPath,['--input-type=module','--check'],{input:b,stdio:['pipe','pipe','pipe']});
  if(e.CARE_BACK_OPERATION==='prepare'){
    const out=await preparePins({call:transport(e.CF_READ_TOKEN,fetch,false),syntax,
      save:x=>writeFileSync(join(e.RUNNER_TEMP,'kenji-care-back-prepare.json'),JSON.stringify(x,null,2),{mode:0o600})});
    console.log(JSON.stringify(out,null,2));return;
  }
  if(e.CARE_BACK_OPERATION==='check-candidate'){
    const out=await checkCandidate({call:transport(e.CF_READ_TOKEN,fetch,false),syntax,candidateVersion:e.CANDIDATE_VERSION,
      save:x=>writeFileSync(join(e.RUNNER_TEMP,'kenji-care-back-check.json'),JSON.stringify(x,null,2),{mode:0o600})});
    console.log(JSON.stringify(out,null,2));
    if(out.status!=='candidate-verified-no-deploy')process.exitCode=1;
    return;
  }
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
  const ownerReadback=()=>createKillSwitchReadback(e.AIRTABLE_API_KEY)();
  await runUpload({approve,save,syntax,ownerReadback,call:transport(e.CLOUDFLARE_API_TOKEN,fetch,true)});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('Kenji CARE BACK Dec 13 (69b204e3) stopped; inspect the receipt or dry-run report. No retry.');process.exitCode=1;});
