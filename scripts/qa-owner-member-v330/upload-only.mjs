// Local adapter contract only: no credentials, network implementation or CLI.
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=x=>createHash('sha256').update(x).digest('hex');
const hashes=o=>Object.fromEntries(Object.entries(o).map(([n,z])=>[n,sha(z)]).sort());
export const pin=o=>sha(JSON.stringify(Object.entries(hashes(o)).sort()));
const file=name=>readFileSync(new URL(name,import.meta.url));
const seal='9be4cd98dda74f0de228063e1a34e94370252854c6c16d9ca8d5674b9bcff879';
export function manifest(){
  const bytes=file('release-manifest.json');
  assert.equal(sha(bytes),seal,'unreviewed manifest');
  return JSON.parse(bytes);
}
function expected(m){return {...m.baseline.modules,...m.delta}}
function scope(m){
  assert(m.operation==='upload_only' && m.owner_approval_required===true &&
    m.model_enabled===false && m.send_locked===true && m.keep_assets===true,'scope');
  assert.equal(m.target,'mmd-isolated-qa-staging');
  assert.equal(m.environment,'mmd-production-mutation');
  assert.equal(m.baseline.version,m.baseline.latest);
  assert.deepEqual(m.baseline.versions,[{version_id:m.baseline.version,percentage:100}]);
  assert.deepEqual(m.baseline.bindings.filter(b=>b.type==='assets'),[{name:'QA_LIFF_PAYMENT_UI',type:'assets'}]);
  const reviewed=manifest();
  for(const key of ['baseline','candidate','delta','source','account','reference','reference_commit','patches'])
    assert.deepEqual(m[key],reviewed[key],'unreviewed '+key);
  assert(Number.isSafeInteger(m.baseline.number) && m.baseline.number>0);
  assert.equal(m.baseline.maps,0);
  assert.equal(m.baseline.entry,'entry3250.mjs');
  assert.deepEqual(Object.keys(m.delta).sort(),['entry3250.mjs','kenji-cta-qa.mjs','owner-member-check.mjs']);
  for(const name of ['blackcard-page.mjs','hima-account-check.mjs','payment-evidence.mjs',m.baseline.entry,'kenji-cta-qa.mjs'])
    assert.match(m.baseline.modules[name],/^[a-f0-9]{64}$/);
  assert.equal(Object.keys(expected(m)).length,Object.keys(m.baseline.modules).length+1);
  assert(!Object.hasOwn(m.baseline.modules,'owner-member-check.mjs'));
  for(const [name,hash] of Object.entries(m.delta)){
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.notEqual(hash,m.baseline.modules[name]);
  }
  for(const hash of Object.values(m.baseline.modules))assert.match(hash,/^[a-f0-9]{64}$/);
  for(const [modules,hash] of [[m.baseline.modules,m.baseline.hash],[expected(m),m.candidate.hash]])
    assert.equal(sha(JSON.stringify(Object.entries(modules).sort())),hash,'module pins');
}
// Diagnostics only: even byte-identical redeployments must pass exact preflight.
export function assessBaseline(actual){
  const b=manifest().baseline;
  const modules=actual?.modules;
  if(!modules || Object.getPrototypeOf(modules)!==Object.prototype)
    return {status:'UNKNOWN',changed:[]};
  const changed=[...new Set([...Object.keys(b.modules),...Object.keys(modules)])]
    .filter(n=>!Object.hasOwn(modules,n)||!Object.hasOwn(b.modules,n)||modules[n]!==b.modules[n]).sort();
  const protectedNames=[b.entry,'kenji-cta-qa.mjs','owner-member-check.mjs','staging-access.mjs',
    'isolated-qa-staging-worker/renewal-auto.mjs','liff2027-rc22-qa.mjs','payment-evidence.mjs',
    'hima-account-check.mjs','blackcard-page.mjs','gateway.mjs','liff-home-return-shell.mjs'];
  if(changed.some(n=>protectedNames.includes(n)))return {status:'CONFLICT',changed};
  if(changed.length)return {status:'UNKNOWN',changed};
  if(isDeepStrictEqual(actual,b))return {status:'UNCHANGED',changed};
  const {version,number,latest,deployment,versions}=actual;
  const compatible=Number.isSafeInteger(number) && number>b.number && version!==b.version &&
    /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version) && latest===version &&
    typeof deployment==='string' && deployment.length>0 && deployment!==b.deployment &&
    isDeepStrictEqual(versions,[{version_id:version,percentage:100}]) &&
    isDeepStrictEqual(actual,{...b,version,number,latest,deployment,versions});
  return {status:compatible?'COMPATIBLE':'UNKNOWN',changed};
}
export function preflight(m,s){
  scope(m);
  assert(s.account===m.account && s.target===m.target,'target drift');
  const report=assessBaseline(s.baseline);
  assert.equal(report.status,'UNCHANGED','baseline drift: '+report.status+' '+report.changed.join(','));
  assert.deepEqual(s.baseline,m.baseline,'baseline drift');
}
export function ready(m){
  scope(m);
  assert(m.release_ready===true,'release locked');
  assert(m.asset_bytes_verified===true && m.static_asset_bytes==='VERIFIED' &&
    m.assets_version===m.baseline.version && Object.keys(m.reference).length===5,'assets unproven');
  assert.deepEqual(m.live_asset_hashes,m.reference,'asset drift');
}
export function owner(m,p){
  assert(p?.event==='workflow_dispatch' && p.ref==='refs/heads/main' && p.actor==='mmdprive' &&
    p.attempt===1 && p.environment===m.environment && p.approved===true && p.upload_only_approved===true &&
    /^[a-f0-9]{40}$/.test(p.sha) && p.sha===p.main_sha && p.approved_sha===p.sha && p.source===m.source && p.operation===m.operation &&
    p.target===m.target && p.hash===m.candidate.hash && p.manifest===seal &&
    p.approval_ref==='Per-3805-3812-v'+m.baseline.number+'-'+m.candidate.hash+'-upload-only','owner proof');
}
// Artifact stays outside the checkout. Hash original bytes before parsing.
export function inheritanceMetadata(b){
  assert.equal(b.latest,b.version,'latest differs from baseline');
  assert.deepEqual(b.versions,[{version_id:b.version,percentage:100}],'traffic differs from baseline');
  return b.bindings.map(({name,type})=>type==='assets'?{name,type}:{name,type:'inherit'});
}
function form(m,artifact){
  const b=m.baseline,raw=readFileSync(artifact);
  assert.equal(raw.length,m.candidate.jsonBytes);
  assert.equal(sha(raw),m.candidate.jsonSha256,'artifact drift');
  const code=JSON.parse(raw);
  assert(Object.values(code).every(v=>typeof v==='string'),'module type');
  assert.equal(pin(code),m.candidate.hash);
  assert.deepEqual(hashes(code),expected(m));
  const meta={main_module:b.entry,compatibility_date:b.runtime.compatibility_date,
    compatibility_flags:b.runtime.compatibility_flags??[],usage_model:b.runtime.usage_model,keep_assets:true,
    bindings:inheritanceMetadata(b)};
  const f=new FormData();
  f.set('metadata',JSON.stringify(meta));
  for(const [k,v] of Object.entries(code))f.set(k,new Blob([v],{type:'application/javascript+module'}),k);
  return f;
}
export function rehearse(artifact){const m=manifest();scope(m);return form(m,artifact)}
export function verify(m,id,r){
  const b=m.baseline;
  assert(typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) && id!==b.version,'version');
  assert.deepEqual(r,{account:m.account,target:m.target,id,latest:id,entry:b.entry,maps:0,
    modules:expected(m),asset_config:b.asset_config,config:b.config,runtime:b.runtime,bindings:b.bindings,
    deployment:b.deployment,versions:b.versions},'readback drift');
  return {id,hash:m.candidate.hash,traffic_changed:false,asset_bytes:'NOT_PROVEN'};
}
export function once(adapter,artifact){
  let used=false;
  return async()=>{
    assert(!used,'no retry');used=true;
    const m=manifest();
    ready(m);
    preflight(m,await adapter.inspect());
    owner(m,await adapter.ownerEvidence());
    const body=form(m,artifact);
    preflight(m,await adapter.inspect());
    const path='/accounts/'+m.account+'/workers/scripts/'+m.target+'/versions?bindings_inherit=strict';
    let id;
    try{
      id=await adapter.postVersion(path,body,{redirect:'error',retry:false});
      assert(typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) && id!==m.baseline.version);
      return verify(m,id,await adapter.readVersionAndTraffic(m.target,id));
    }catch{throw Error('upload or readback unresolved; do not retry')}
  };
}
