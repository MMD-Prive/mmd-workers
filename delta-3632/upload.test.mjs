import test from 'node:test';
import assert from 'node:assert/strict';
import {SourceMap} from 'node:module';
import {read,build,sha,canonical,mapName,projection} from './artifact.mjs';
import {pins,validatePins,checkContext,assemble,transport,paths,run} from './upload.mjs';

globalThis.fetch=()=>{throw Error('network disabled')};
const workflow=read('../.github/workflows/admin-kenji-3633-upload-only.yml').toString();
test('offline contract and separate reviewed operation',()=>{
  validatePins(pins);
  assert.equal(sha(read('delta.json')),pins.delta_sha256);
  assert.throws(()=>validatePins({...pins,worker:'other'}));
  assert(!workflow.split('  production-approval:')[0].includes('secrets.'));
  assert(workflow.includes('uses: ./.github/workflows/admin-production-approval.yml'));
  assert(workflow.includes('needs: [contracts, production-approval]'));
  assert(workflow.includes('environment: mmd-production-mutation'));
  assert.equal(workflow.match(/inputs.approved_sha == github.sha/g).length,2);
  assert(!/wrangler|routes\/|deployments\/|AIRTABLE|LINE_CHANNEL/.test(workflow));
  assert.deepEqual(workflow.match(/^ +run: .*$/gm).map(x=>x.trim()),['run: node --test delta-3632/upload.test.mjs','run: node delta-3632/upload.mjs']);
});
test('only exact main workflow, Owner, dispatch, first attempt and SHA',()=>{
  const e={GITHUB_REPOSITORY:'MMD-Prive/mmd-workers',GITHUB_WORKFLOW_REF:'MMD-Prive/mmd-workers/.github/workflows/admin-kenji-3633-upload-only.yml@refs/heads/main',
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_ACTOR:'mmdprive',GITHUB_RUN_ATTEMPT:'1',
    GITHUB_SHA:pins.source_merge_sha,GITHUB_WORKFLOW_SHA:pins.source_merge_sha,APPROVED_SHA:pins.source_merge_sha,PRODUCTION_APPROVED:'true',APPROVAL_REF:'fixture'};
  checkContext(e);
  for(const key of Object.keys(e))assert.throws(()=>checkContext({...e,[key]:''}));
});
test('missing or non-boolean readiness cannot attempt writes',async()=>{
  let attempts=0;
  for(const release_ready of [false,null,undefined,1,'true'])
    await assert.rejects(run({...pins,release_ready},{call:()=>attempts++,approve:()=>attempts++}),/release locked/);
  assert.equal(attempts,0);
});
test('only strict version upload, no redirect or retry',async()=>{
  let n=0;
  const call=transport('mock',async(url,o)=>{n++;assert.equal(o.redirect,'error');throw Error('ambiguous')});
  for(const path of [paths.active,paths.settings,paths.list,paths.upload+'x'])
    await assert.rejects(call(path,'POST',new FormData()));
  assert.equal(n,0);
  await assert.rejects(call(paths.upload,'POST',new FormData()),/ambiguous/);
  await assert.rejects(call(paths.upload,'POST',new FormData()));
  assert.equal(n,1);
});
function fixture(fault,real=false){
  const id=pins.baseline_version,next='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const base=real?read('baseline.mjs'):Buffer.from('const a=1;\nconst b=2;\n//# sourceMappingURL='+mapName+'\n');
  const code=real?read('candidate.mjs'):Buffer.from(base.toString().replace('b=2','b=3'));
  const d=real?JSON.parse(read('delta.json')):{...JSON.parse(read('delta.json')),
    baseline:{full:sha(base),start:0,sizeSec:base.length},candidate_sha256:sha(code),edits:[{offset:base.indexOf('b=2'),before:'b=2',after:'b=3'}]};
  const delta=real?read('delta.json'):Buffer.from(JSON.stringify(d));
  const {map,count,total}=build(base,d);
  const bindings=[{name:'KENJI_PAYMENT_QA_EVIDENCE',type:'service',service:'mmd-isolated-qa-staging',entrypoint:'KenjiPaymentQaEvidence',environment:'production'}];
  const runtime={compatibility_date:'2026-01-01',usage_model:'standard'};
  const settings={bindings,...runtime};
  const v={id,resources:{script:{},bindings,script_runtime:runtime}};
  const p={...pins,release_ready:true,configuration_sha256:sha(projection(settings,v)),delta_sha256:sha(delta),baseline_sha256:sha(base),candidate_sha256:sha(code),
    source_map:{name:mapName,sha256:sha(map),canonical_sha256:sha(canonical(JSON.parse(map))),mapped_lines:count,total_lines:total}};
  if(fault==='map')p.source_map.sha256='wrong';
  const log={posts:0,receipts:[]};
  let metadata;
  const call=async(path,method='GET',form)=>{
    if(method==='POST'){
      log.posts++;
      assert.equal(path,paths.upload);assert.deepEqual([...form.keys()],['metadata','worker.js',mapName]);
      metadata=JSON.parse(form.get('metadata'));
      assert.deepEqual(metadata.bindings,[{name:bindings[0].name,type:'inherit'}]);
      assert(code.equals(Buffer.from(await form.get('worker.js').arrayBuffer())));
      assert(map.equals(Buffer.from(await form.get(mapName).arrayBuffer())));
      return {id:next};
    }
    if(path===paths.active)return {deployments:[{id:p.baseline_deployment,versions:[{version_id:id,percentage:fault==='traffic'||fault==='postTraffic'&&log.posts?50:100}]}]};
    if(path===paths.list)return {items:[{id:log.posts||fault==='latest'?next:id}]};
    if(path===paths.settings)return fault==='config'?{...settings,logpush:true}:settings;
    if(path===paths.version(id))return v;
    if(path===paths.version(next))return {...v,id:next,annotations:metadata.annotations};
    const after=path===paths.bundle(next);
    assert(after||path===paths.bundle(id));
    const bytes=after?(fault==='code'?base:code):(fault==='baseline'?code:base);
    const modules=[{name:'worker.js',content_type:'application/javascript+module',content_base64:bytes.toString('base64')}];
    if(after)modules.push({name:mapName,content_type:'application/source-map',content_base64:Buffer.from(fault==='mapAfter'?'{}':JSON.stringify(JSON.parse(map),null,2)).toString('base64')});
    return {id:after?next:id,main_module:'worker.js',modules};
  };
  return {log,execute:()=>run(p,{call,delta,save:x=>log.receipts.push(x),approve:async()=>assert(fault!=='owner')})};
}
for(const fault of ['owner','traffic','latest','config','baseline','map','code','mapAfter','postTraffic']){
  test('stop on '+fault,async()=>{
    const f=fixture(fault);
    await assert.rejects(f.execute());
    assert.equal(f.log.posts,['code','mapAfter','postTraffic'].includes(fault)?1:0);
    assert(!f.log.receipts.some(r=>r.status==='verified-not-promoted'));
  });
}
async function success(real){
  const f=fixture(null,real);
  await f.execute();
  assert.equal(f.log.posts,1);
  const last=f.log.receipts.at(-1);
  assert.equal(last.status,'verified-not-promoted');
  assert.notEqual(last.map_raw_sha256,real?pins.source_map.sha256:last.map_canonical_sha256);
}
test('canonical equivalent JSON, same bytes for code, traffic unchanged',()=>success(false));
if(process.env.LOCAL_EXACT_QA==='1'){
  test('exact local artifact and independent line decoding',()=>{
    const base=read('baseline.mjs'),{code,map}=assemble(base,pins);
    assert(code.equals(read('candidate.mjs'))&&map.equals(read(mapName)));
    const sm=new SourceMap(JSON.parse(map)),old=base.toString().split('\n'),lines=code.toString().split('\n');
    let count=0;
    for(let i=0;i<lines.length;i++){
      const entry=sm.findEntry(i,0);
      if(entry.generatedLine!==i)continue;
      assert(old[entry.originalLine]===lines[i]);count++;
    }
    assert.equal(count,pins.source_map.mapped_lines);
    const changed=lines.findIndex(x=>x.includes('X-Kenji-QA-View'));
    assert(changed>0&&sm.findEntry(changed,0).generatedLine!==changed);
  });
  test('exact local worker and sidecar, mock transport only',()=>success(true));
}
