import test from 'node:test';
import assert from 'node:assert/strict';
import {read,sha,projection,mapName} from './artifact.mjs';
import {pins,paths,mapReadback,validatePins} from './upload.mjs';
import {promoteTransport,promote,checkContext,target} from './promote.mjs';
globalThis.fetch=()=>{throw Error('offline')};

test('only empty top-level sourcesContent is equivalent to absent',()=>{
  const m={version:3,file:'worker.js',names:[],sources:['a'],mappings:'AAAA'};
  const digest=x=>mapReadback(Buffer.from(JSON.stringify(x)));
  const plain=digest(m),empty=digest({...m,sourcesContent:[]});
  assert.equal(empty.map_canonical_sha256,plain.map_canonical_sha256);
  assert.notEqual(empty.map_raw_sha256,plain.map_raw_sha256);
  for(const sourcesContent of [null,false,{},[null],[''],['code'],''])assert.throws(()=>digest({...m,sourcesContent}));
  for(const edit of [{mappings:'AAAB'},{sources:['b']},{names:['x']},{extra:{sourcesContent:[]}}])
    assert.notEqual(digest({...m,...edit,sourcesContent:[]}).map_canonical_sha256,plain.map_canonical_sha256);
});
test('workflow and manifest match upload receipt 49749544757 attempt 1',()=>{
  assert.equal(target,'0b264e22-a69c-4ae0-8478-e08438f25ddd');
  assert.equal(pins.baseline_version,'2a5d8924-a41f-472f-acf9-95ca144d2d0f');
  assert.equal(pins.candidate_sha256,'759f69246bdf878d49060bd3cda447a031b2273a7041950362e0c697a9c301e6');
  assert.equal(pins.source_map.canonical_sha256,'6cc9ee3957bbb35313f88114481dd8e40d2603622f6b425ffed6da73b7547e6a');
  const wf=read('../.github/workflows/admin-kenji-3647-promote-only.yml').toString();
  assert(wf.includes('Switch Admin traffic to '+target.slice(0,8)+' (100 percent); no Worker upload'));
});
test('manual Owner gate, no dispatch from PR or upload workflow',()=>{
  validatePins(pins);
  const wf=read('../.github/workflows/admin-kenji-3647-promote-only.yml').toString();
  assert(!wf.split('  production-approval:')[0].includes('secrets.'));
  assert(wf.includes('environment: mmd-production-mutation')&&wf.includes('needs: [contracts, production-approval]'));
  assert(wf.includes('uses: ./.github/workflows/admin-production-approval.yml'));
  assert.equal(wf.match(/inputs.approved_sha == github.sha/g).length,2);
  assert(!/wrangler|node delta-3632\/upload.mjs|^  push:/m.test(wf));
  const e={GITHUB_REPOSITORY:'MMD-Prive/mmd-workers',GITHUB_WORKFLOW_REF:'MMD-Prive/mmd-workers/.github/workflows/admin-kenji-3647-promote-only.yml@refs/heads/main',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR:'mmdprive',GITHUB_RUN_ATTEMPT:'1',
    GITHUB_SHA:pins.source_merge_sha,GITHUB_WORKFLOW_SHA:pins.source_merge_sha,APPROVED_SHA:pins.source_merge_sha,PRODUCTION_APPROVED:'true',APPROVAL_REF:'fixture'};
  checkContext(e);
  for(const key of Object.keys(e))assert.throws(()=>checkContext({...e,[key]:''}));
  assert.throws(()=>checkContext({...e,GITHUB_WORKFLOW_REF:e.GITHUB_WORKFLOW_REF.replace('3647-promote','3633-upload')}));
});
test('single fixed allocation, no force, upload, redirect or retry',async()=>{
  let calls=0;
  const call=promoteTransport('mock',async(url,o)=>{
    calls++;assert(url.endsWith(paths.active));assert.equal(o.redirect,'error');
    assert.deepEqual(JSON.parse(o.body),{strategy:'percentage',versions:[{version_id:target,percentage:100}]});
    throw Error('timeout');
  });
  for(const path of [paths.upload,paths.settings,paths.active+'?force=true',paths.version(target)])await assert.rejects(call(path,'POST'));
  assert.equal(calls,0);
  await assert.rejects(call(paths.active,'POST'),/timeout/);
  await assert.rejects(call(paths.active,'POST'));
  assert.equal(calls,1);
});
if(process.env.LOCAL_EXACT_QA==='1'){
  const base=read('baseline.mjs'),code=read('candidate.mjs');
  const {version,file,sources,names,mappings}=JSON.parse(read(mapName));
  const raw=Buffer.from(JSON.stringify({version,file,sources,sourcesContent:[],names,mappings}));
  const bindings=[{name:'KENJI_PAYMENT_QA_EVIDENCE',type:'service',service:'mmd-isolated-qa-staging',entrypoint:'KenjiPaymentQaEvidence',environment:'production'}];
  const runtime={compatibility_date:'2026-01-01',usage_model:'standard'},settings={bindings,...runtime};
  const v={resources:{bindings,script_runtime:runtime},annotations:{'workers/commit_sha':pins.source_merge_sha,'workers/message':'Admin Kenji QA #3633 upload-only '+pins.candidate_sha256}};
  const p={...pins,configuration_sha256:sha(projection(settings,v))};
  for(const fault of ['owner','locked','traffic','latest','config','code','map','rawOnly','lateTraffic','after','none']){
    test('offline promote '+fault,async()=>{
      let writes=0,checks=0,last;
      const next='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
      const call=async(path,method='GET')=>{
        if(method==='POST'){assert.equal(path,paths.active);writes++;return {id:next}}
        if(path===paths.active){
          checks++;
          const drift=fault==='traffic'||fault==='lateTraffic'&&checks===2||fault==='after'&&writes;
          return {deployments:[{id:writes?next:p.baseline_deployment,versions:[{version_id:writes?target:p.baseline_version,percentage:drift?50:100}]}]};
        }
        if(path===paths.list)return {items:[{id:fault==='latest'?next:target}]};
        if(path===paths.settings)return fault==='config'?{...settings,logpush:true}:settings;
        const id=path===paths.version(target)||path===paths.bundle(target)?target:p.baseline_version;
        if(path===paths.version(id))return {...v,id};
        assert.equal(path,paths.bundle(id));
        const part=(name,content_type,b)=>({name,content_type,content_base64:b.toString('base64')});
        const modules=[part('worker.js','application/javascript+module',id===target&&fault!=='code'?code:base)];
        if(id===target){
          const bytes=fault==='map'?Buffer.from('{}'):fault==='rawOnly'?Buffer.concat([raw,Buffer.from('\n')]):raw;
          if(fault==='rawOnly')assert.equal(mapReadback(bytes).map_canonical_sha256,p.source_map.canonical_sha256);
          modules.push(part(mapName,'application/source-map',bytes));
        }
        return {id,main_module:'worker.js',modules};
      };
      const execute=()=>promote({...p,release_ready:fault!=='locked'},{call,approve:async()=>assert(fault!=='owner'),save:r=>last=r});
      if(fault==='none'){await execute();assert.equal(last.status,'verified-promoted');assert.equal(last.map_canonical_sha256,p.source_map.canonical_sha256)}
      else {await assert.rejects(execute());assert.notEqual(last?.status,'verified-promoted')}
      assert.equal(writes,['none','after'].includes(fault)?1:0);
    });
  }
}
