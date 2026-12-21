// Local adapter contract only: no credentials, network implementation or CLI.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=x=>createHash('sha256').update(x).digest('hex');
const hashes=o=>Object.fromEntries(Object.entries(o).map(([n,z])=>[n,sha(z)]).sort());
export const pin=o=>sha(JSON.stringify(Object.entries(hashes(o)).sort()));
const file=name=>readFileSync(new URL(name,import.meta.url));
const seal='418704df890587290a79bfa2ce6d3372be0c8f4a66858720bcd064e09a9e0df7';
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
  assert.equal(m.baseline.number,341);
  assert.equal(m.baseline.maps,0);
  assert.equal(m.baseline.entry,'entry3250.mjs');
  assert.deepEqual(Object.keys(m.delta).sort(),['entry3250.mjs','kenji-cta-qa.mjs','owner-member-check.mjs']);
  assert.equal(m.baseline.modules['blackcard-page.mjs'],'19f60b132119bd6023c74246b65e3046d35ed361d1f556c10198ca47e3b5f23c');
  assert.equal(m.baseline.modules['hima-account-check.mjs'],'f0775aea6b50333019d6aa8067c4bb851cf5dfcdeaa393b70d7a2774cfa14009');
  assert.equal(m.baseline.modules['payment-evidence.mjs'],'b47b3921c495c4da2e863d8c1c5f5aaea1d809df84b5570d2c647e7fb1386b53');
  assert.equal(Object.keys(expected(m)).length,129);
  assert(!Object.hasOwn(m.baseline.modules,'owner-member-check.mjs'));
  for(const [name,hash] of Object.entries(m.delta)){
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.notEqual(hash,m.baseline.modules[name]);
  }
  assert.equal(Object.keys(m.baseline.modules).length,128);
  for(const [modules,hash] of [[m.baseline.modules,m.baseline.hash],[expected(m),m.candidate.hash]])
    assert.equal(sha(JSON.stringify(Object.entries(modules).sort())),hash,'module pins');
}
export function preflight(m,s){
  scope(m);
  assert(s.account===m.account && s.target===m.target,'target drift');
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
    p.approval_ref==='Per-3805-3812-v341-'+m.candidate.hash+'-upload-only','owner proof');
}
// Artifact stays outside the checkout. Hash original bytes before parsing.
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
    bindings:b.bindings.map(({name,type})=>type==='assets'?{name,type}:{name,type:'inherit',version_id:b.version})};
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
