import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest,once,preflight,ready,owner,rehearse,verify} from './upload-only.mjs';
import {pin,sha} from './upload-only.mjs';
// Neither full Worker belongs in Git. Run the contract checks even without artifacts.
const {QA_V341_BASE:baseFile,QA_V341_CANDIDATE:artifact}=process.env;
const exact=baseFile||artifact?test:test.skip;
const read=path=>JSON.parse(readFileSync(path,'utf8'));
import {readFileSync} from 'node:fs';
const m=manifest(),b=m.baseline,c=m.candidate,copy=structuredClone;
const state={account:m.account,target:m.target,baseline:b};
const id='11111111-1111-4111-8111-111111111111';
const proof={actor:'mmdprive',event:'workflow_dispatch',ref:'refs/heads/main',attempt:1,
 environment:m.environment,approved:true,upload_only_approved:true,sha:m.source,approved_sha:m.source,
 operation:m.operation,target:m.target,hash:c.hash,main_sha:m.source,source:m.source,approval_ref:'Per-3805-3812-v341-'+c.hash+'-upload-only',
 manifest:sha(readFileSync(new URL('release-manifest.json',import.meta.url)))};
const result={account:m.account,target:m.target,id,latest:id,entry:b.entry,maps:0,
 asset_config:b.asset_config,modules:{...b.modules,...m.delta},config:b.config,runtime:b.runtime,bindings:b.bindings,deployment:b.deployment,versions:b.versions};
exact('exact baseline, reversible three-module delta preserves Black Card',()=>{
 const original=read(baseFile);
 const code=read(artifact);
 assert.equal(pin(original),b.hash);
 assert.equal(pin(code),c.hash);
 assert.deepEqual(Object.keys(code).filter(k=>code[k]!==original[k]).sort(),Object.keys(m.delta).sort());
 assert.equal(code['blackcard-page.mjs'],original['blackcard-page.mjs']);
 for(const name of Object.keys(m.delta)){
   if(Object.hasOwn(original,name))code[name]=original[name];
   else delete code[name];
 }
 assert.deepEqual(code,original);
 assert.equal(pin(code),b.hash);
});
test('release false: zero inspections, zero approvals, zero posts, no retry',async()=>{
 let gets=0,approvals=0,posts=0;
 const run=once({inspect(){gets++;return state},ownerEvidence(){approvals++;return proof},postVersion(){posts++}});
 await assert.rejects(run(),/release locked/);
 await assert.rejects(run(),/no retry/);
 assert.deepEqual([gets,approvals,posts],[0,0,0]);
});
for(const key of ['deployment','latest','version','versions','runtime','hash','config','bindings','entry','maps','modules','asset_config'])
 test('preflight rejects '+key,()=>{const s=copy(state);s.baseline[key]=null;assert.throws(()=>preflight(m,s))});
for(const patch of [{operation:'deploy'},{send_locked:false},{model_enabled:true},{keep_assets:false},{owner_approval_required:false}])
 test('scope rejects '+Object.keys(patch)[0],()=>assert.throws(()=>preflight({...m,...patch},state)));
test('readiness alone cannot replace asset evidence',()=>assert.throws(()=>ready({...m,release_ready:true}),/assets unproven/));
test('owner contract accepts complete mock evidence',()=>owner(m,proof));
for(const k of Object.keys(proof))test('missing '+k,()=>assert.throws(()=>owner(m,{...proof,[k]:undefined})));
exact('multipart: fixed asset binding, strict inheritance, exact bytes',async()=>{
 const f=rehearse(artifact),meta=JSON.parse(f.get('metadata')),actual={};
 assert.equal(meta.keep_assets,true);
 assert.deepEqual(meta.bindings,b.bindings.map(x=>x.type==='assets'?x:{name:x.name,type:'inherit',version_id:b.version}));
 for(const [k,v] of f)if(k!=='metadata')actual[k]=sha(Buffer.from(await v.arrayBuffer()));
 assert.deepEqual(actual,{...b.modules,...m.delta});
});
test('readback never asserts static bytes',()=>assert.equal(verify(m,id,result).asset_bytes,'NOT_PROVEN'));
for(const k of Object.keys(result))test('readback rejects '+k,()=>assert.throws(()=>verify(m,id,{...result,[k]:null})));

// Isolated in-memory fixture: no edited release pins, real adapter, or credentials.
exact('mock-only version request: one attempt, strict path and pre/post drift checks',async()=>{
 const fixture=JSON.stringify({...m,release_ready:true,asset_bytes_verified:true,
   static_asset_bytes:'VERIFIED',assets_version:b.version,live_asset_hashes:m.reference});
 const seal=sha(fixture);
 const src=readFileSync(new URL('upload-only.mjs',import.meta.url),'utf8')
   .replace("file('release-manifest.json')",JSON.stringify(fixture))
   .replace('new URL(name,import.meta.url)','new URL(name,'+JSON.stringify(import.meta.url)+')')
   .replace(proof.manifest,seal);
 const mock=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
 for(const mode of ['ok','missing owner','second drift','timeout','bad version','traffic drift']){
   let gets=0,posts=0,reads=0;
   const run=mock.once({
     inspect(){gets++;return mode==='second drift'&&gets===2?{...state,target:'wrong'}:state},
     ownerEvidence(){return mode==='missing owner'?null:{...proof,manifest:seal}},
     postVersion(path,form,opts){
       posts++;
       assert.equal(path,'/accounts/'+m.account+'/workers/scripts/mmd-isolated-qa-staging/versions?bindings_inherit=strict');
       assert.equal(JSON.parse(form.get('metadata')).keep_assets,true);
       assert.deepEqual(opts,{redirect:'error',retry:false});
       if(mode==='timeout')throw Error('timeout');
       return mode==='bad version'?b.version:id;
     },
     readVersionAndTraffic(target,version){
       reads++;assert.equal(target,m.target);assert.equal(version,id);
       return mode==='traffic drift'?{...result,versions:[]}:result;
     }
   },artifact);
   if(mode==='ok')assert.deepEqual(await run(),{id,hash:c.hash,traffic_changed:false,asset_bytes:'NOT_PROVEN'});
   else await assert.rejects(run(),mode==='missing owner'?/owner proof/:mode==='second drift'?/target drift/:/do not retry/);
   await assert.rejects(run(),/no retry/);
   assert.equal(posts,['missing owner','second drift'].includes(mode)?0:1);
   assert.equal(reads,['ok','traffic drift'].includes(mode)?1:0);
 }
 assert.equal(manifest().release_ready,false);
});

test('old asset proof and incomplete bytes cannot unlock upload',()=>{
 const p={...m,release_ready:true,asset_bytes_verified:true,static_asset_bytes:'VERIFIED',
  assets_version:b.version,live_asset_hashes:m.reference};
 assert.throws(()=>ready({...p,assets_version:'v325'}),/assets unproven/);
 assert.throws(()=>ready({...p,live_asset_hashes:{}}),/asset drift/);
});
test('wrong main, attempt, operation or approval ref fails',()=>{
 for(const change of [{main_sha:'a'.repeat(40)},{attempt:2},{operation:'deploy'},{approval_ref:'old'}])
   assert.throws(()=>owner(m,{...proof,...change}),/owner proof/);
});

test('reject extra overlay and missing Owner handler',()=>{
 const extra={...m.delta,'blackcard-page.mjs':'0'.repeat(64)};
 const missing={...m.delta};
 delete missing['owner-member-check.mjs'];
 for(const delta of [extra,missing]) assert.throws(()=>preflight({...m,delta},state));
});
test('reject prior approval and Black Card drift',()=>{
 assert.throws(()=>owner(m,{...proof,approval_ref:'Per-3805-v327-'+c.hash+'-upload-only'}));
 const drift=copy(state);
 drift.baseline.modules['blackcard-page.mjs']='0'.repeat(64);
 assert.throws(()=>preflight(m,drift),/baseline drift/);
});

test('v339 approval cannot authorize v341 even with the current candidate hash',()=>{
 assert.throws(()=>owner(m,{...proof,approval_ref:'Per-3805-3812-v339-'+c.hash+'-upload-only'}),/owner proof/);
});
for(const name of ['hima-account-check.mjs','payment-evidence.mjs','blackcard-page.mjs']){
 test('reject baseline and readback drift: '+name,()=>{
   const drift=copy(state);
   drift.baseline.modules[name]='0'.repeat(64);
   assert.throws(()=>preflight(m,drift),/baseline drift/);
   const changed=copy(result);
   delete changed.modules[name];
   assert.throws(()=>verify(m,id,changed),/readback drift/);
 });
}
