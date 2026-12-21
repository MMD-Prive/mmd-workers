// Local adapter contract only: no credentials, network implementation or CLI.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=x=>createHash('sha256').update(x).digest('hex');
const hashes=o=>Object.fromEntries(Object.entries(o).map(([n,z])=>[n,sha(z)]).sort());
export const pin=o=>sha(JSON.stringify(Object.entries(hashes(o)).sort()));
const file=name=>readFileSync(new URL(name,import.meta.url));
const seal='cd7f50a653b6ad71dbd8d4b565bbf8099ca6022b8a213043759a50d8de098542';
export function manifest(){
  const bytes=file('owner-release.json');
  assert.equal(sha(bytes),seal,'unreviewed manifest');
  return JSON.parse(bytes);
}
function scope(m){
  assert(m.operation==='upload_only' && m.owner_approval_required===true &&
    m.model_enabled===false && m.send_locked===true && m.keep_assets===true,'scope');
  assert.equal(m.target,'mmd-isolated-qa-staging');
  assert.equal(m.environment,'mmd-production-mutation');
  assert.equal(m.baseline.version,m.baseline.latest);
  assert.deepEqual(m.baseline.versions,[{version_id:m.baseline.version,percentage:100}]);
  assert.deepEqual(m.baseline.bindings.filter(b=>b.type==='assets'),[{name:'QA_LIFF_PAYMENT_UI',type:'assets'}]);
  assert.equal(m.index.expected,m.reference['/liff-payment/index.html']);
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
    m.index.live===m.index.expected,'assets unproven');
}
export function owner(m,p){
  assert(p?.event==='workflow_dispatch' && p.ref==='refs/heads/main' && p.actor==='mmdprive' &&
    p.attempt===1 && p.environment===m.environment && p.approved===true && p.upload_only_approved===true &&
    p.sha===m.source && p.approved_sha===m.source && p.operation===m.operation &&
    p.target===m.target && p.hash===m.candidate.hash && p.manifest===seal &&
    typeof p.approval_ref==='string' && p.approval_ref.trim(),'owner proof');
}
// The module map comes from build-owner.mjs, outside the checkout.
function form(m,artifact){
  const b=m.baseline,code=JSON.parse(readFileSync(artifact,'utf8'));
  assert.equal(pin(code),m.candidate.hash);
  assert.deepEqual(hashes(code),m.candidate.modules);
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
    modules:m.candidate.modules,config:b.config,runtime:b.runtime,bindings:b.bindings,
    deployment:b.deployment,versions:b.versions},'readback drift');
  return {id,hash:m.candidate.hash,traffic_changed:false,asset_bytes:'NOT_PROVEN'};
}
export function once(adapter,artifact){
  let used=false;
  return async()=>{
    assert(!used,'no retry');used=true;
    const m=manifest();
    preflight(m,await adapter.inspect());
    ready(m);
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
