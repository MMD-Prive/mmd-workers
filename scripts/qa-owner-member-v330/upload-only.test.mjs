import test from 'node:test';
import assert from 'node:assert/strict';
import {manifest,once,preflight,ready,owner,rehearse,verify} from './upload-only.mjs';
import {pin,sha,assessBaseline,inheritanceMetadata} from './upload-only.mjs';
// Neither full Worker belongs in Git. Run the contract checks even without artifacts.
const m=manifest(),b=m.baseline,c=m.candidate,copy=structuredClone;
const prefix='QA_V'+b.number;
const baseFile=process.env[prefix+'_BASE'],artifact=process.env[prefix+'_CANDIDATE'];
const exact=baseFile||artifact?test:test.skip;
const read=path=>JSON.parse(readFileSync(path,'utf8'));
import {readFileSync} from 'node:fs';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const state={account:m.account,target:m.target,baseline:b};
const id='11111111-1111-4111-8111-111111111111';
const proof={actor:'mmdprive',event:'workflow_dispatch',ref:'refs/heads/main',attempt:1,
 environment:m.environment,approved:true,upload_only_approved:true,sha:m.source,approved_sha:m.source,
 operation:m.operation,target:m.target,hash:c.hash,main_sha:m.source,source:m.source,approval_ref:'Per-3805-3812-v'+b.number+'-'+c.hash+'-upload-only',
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
 assert.deepEqual(meta.bindings,b.bindings.map(x=>x.type==='assets'?x:{name:x.name,type:'inherit'}));
 for(const [k,v] of f)if(k!=='metadata')actual[k]=sha(Buffer.from(await v.arrayBuffer()));
 assert.deepEqual(actual,{...b.modules,...m.delta});
});
test('script version inheritance has no unsupported version_id and rejects latest or traffic drift',()=>{
 const fixture={...b,bindings:[...b.bindings,{name:'TEST_AI',type:'ai'},{name:'TEST_EMAIL',type:'send_email'}]};
 const bindings=inheritanceMetadata(fixture);
 assert.deepEqual(bindings.at(-2),{name:'TEST_AI',type:'inherit'});
 assert.deepEqual(bindings.at(-1),{name:'TEST_EMAIL',type:'inherit'});
 assert(bindings.every(x=>!Object.hasOwn(x,'version_id')));
 assert.throws(()=>inheritanceMetadata({...fixture,latest:'other'}),/latest differs/);
 assert.throws(()=>inheritanceMetadata({...fixture,versions:[{version_id:'other',percentage:100}]}),/traffic differs/);
});
test('mock strict inherit checks latest and traffic before and after, without network',async()=>{
 const original={'entry3250.mjs':'entry','kenji-cta-qa.mjs':'kenji','blackcard-page.mjs':'black',
  'hima-account-check.mjs':'hima','payment-evidence.mjs':'evidence'};
 const code={...original,'entry3250.mjs':'new entry','kenji-cta-qa.mjs':'new kenji','owner-member-check.mjs':'owner'};
 const hashes=x=>Object.fromEntries(Object.entries(x).map(([n,v])=>[n,sha(v)]));
 const base={...b,modules:hashes(original),hash:pin(original)};
 const bytes=Buffer.from(JSON.stringify(code));
 const fake={...m,baseline:base,delta:hashes({'entry3250.mjs':code['entry3250.mjs'],
   'kenji-cta-qa.mjs':code['kenji-cta-qa.mjs'],'owner-member-check.mjs':code['owner-member-check.mjs']}),
   candidate:{...c,hash:pin(code),jsonSha256:sha(bytes),jsonBytes:bytes.length},
   release_ready:true,asset_bytes_verified:true,static_asset_bytes:'VERIFIED',assets_version:base.version,live_asset_hashes:m.reference};
 const serialized=JSON.stringify(fake),seal=sha(serialized);
 const source=readFileSync(new URL('upload-only.mjs',import.meta.url),'utf8')
   .replace("file('release-manifest.json')",JSON.stringify(serialized))
   .replace('new URL(name,import.meta.url)','new URL(name,'+JSON.stringify(import.meta.url)+')')
   .replace(proof.manifest,seal);
 const mod=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const path=join(mkdtempSync(join(tmpdir(),'kenji-guard-')),'mock.json');
 writeFileSync(path,bytes,{flag:'wx',mode:0o600});
 const ownerProof={...proof,manifest:seal,hash:fake.candidate.hash,
  approval_ref:'Per-3805-3812-v'+base.number+'-'+fake.candidate.hash+'-upload-only'};
 const readback={...result,modules:hashes(code)};
 for(const mode of ['ok','before-latest','before-traffic','second-latest','after-latest','after-traffic']){
  let inspections=0,posts=0,reads=0;
  const run=mod.once({inspect(){inspections++;const drift=mode==='before-latest'&&inspections===1||mode==='second-latest'&&inspections===2;
    return {account:m.account,target:m.target,baseline:{...base,latest:drift?id:base.latest,
     versions:mode==='before-traffic'&&inspections===1?[]:base.versions}}},
   ownerEvidence(){return ownerProof},
   postVersion(url,form,options){posts++;assert.match(url,/bindings_inherit=strict$/);
    const meta=JSON.parse(form.get('metadata'));assert(meta.bindings.every(x=>!Object.hasOwn(x,'version_id')));
    assert.deepEqual(options,{redirect:'error',retry:false});return id},
   readVersionAndTraffic(){reads++;return {...readback,
     latest:mode==='after-latest'?base.version:id,versions:mode==='after-traffic'?[]:base.versions}}
  },path);
  if(mode==='ok')assert.equal((await run()).traffic_changed,false);
  else await assert.rejects(run());
  await assert.rejects(run(),/no retry/);
  assert.equal(posts,['ok','after-latest','after-traffic'].includes(mode)?1:0);
  assert.equal(reads,['ok','after-latest','after-traffic'].includes(mode)?1:0);
 }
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

test('v339 approval cannot authorize current baseline even with the current candidate hash',()=>{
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

test('identical modules on a new deployment are diagnostic only',()=>{
 assert.equal(assessBaseline(b).status,'UNCHANGED');
 const next={...b,version:id,latest:id,number:b.number+1,deployment:id,versions:[{version_id:id,percentage:100}]};
 assert.equal(assessBaseline(next).status,'COMPATIBLE');
 assert.throws(()=>preflight(m,{...state,baseline:next}),/baseline drift/);
 for(const key of ['config','bindings','runtime','asset_config','versions','hash'])
   assert.equal(assessBaseline({...next,[key]:null}).status,'UNKNOWN');
});
test('reject conflicts, additions, omissions and unreviewed replacement pins',()=>{
 for(const name of [b.entry,'gateway.mjs','liff-home-return-shell.mjs','payment-evidence.mjs','kenji-cta-qa.mjs']){
   const drift=copy(state);
   drift.baseline.modules[name]=sha('changed');
   assert.deepEqual(assessBaseline(drift.baseline),{status:'CONFLICT',changed:[name]});
   assert.throws(()=>preflight(m,drift),/baseline drift/);
   assert.throws(()=>preflight({...m,baseline:drift.baseline},drift),/unreviewed/);
 }
 const extra=copy(b);
 extra.modules['unknown.mjs']=sha('extra');
 assert.equal(assessBaseline(extra).status,'UNKNOWN');
 delete extra.modules['unknown.mjs'];
 delete extra.modules[b.entry];
 assert.equal(assessBaseline(extra).status,'CONFLICT');
});
