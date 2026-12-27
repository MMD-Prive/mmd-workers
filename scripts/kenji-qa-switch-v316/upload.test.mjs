import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {read,pins,sha,validatePins,checkContext,transport,paths,projection,run,configurationPin} from './upload.mjs';

const wf='kenji-qa-switch-v316-upload-only.yml';
const unlocked={...pins,release_ready:true,operation:'upload_only'};
const id=pins.baseline_version,next='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ui={type:'assets',name:'QA_LIFF_PAYMENT_UI'};
const bindings=[ui,{type:'secret_text',name:'MOCK_ONLY'}];
const routing={base_path:'/',html_handling:'none',not_found_handling:'none'};
const version={id,number:316,resources:{bindings,script:{},script_runtime:{
  compatibility_date:pins.compatibility_date,assets:{...routing,raw_run_worker_first:true,serve_directly:false}}}};
const settings={bindings,compatibility_date:pins.compatibility_date};
const config=sha(projection(settings,version));
test('v316 configuration pin: locked manifest and drift both prevent POST',async()=>{
  assert.equal(configurationPin,'ddf29a0dbef1fa27146a28e646a4fe27393f1c462525792d05be2c6523c4d684');
  assert.equal(pins.archive_sha256,'10c38b779106aa6f2d91f6bbaefb02c3d80c217ba27066e408aaf21c545ae159');
  const m=mock();
  const options={...m.options,config:configurationPin};
  const locked={...unlocked,release_ready:false};
  await assert.rejects(run(locked,options),/release locked/);
  assert.equal(m.posts.length,0,'release_ready=false must prevent POST');
  await assert.rejects(run(unlocked,options),e=>e.code==='ERR_ASSERTION'&&e.expected===configurationPin&&e.actual===config);
  assert.equal(m.posts.length,0);
});
test('binding order and secret values excluded; binding or runtime mismatch rejected',()=>{
  const rows=[{name:'QA',type:'plain_text',text:'true'},{type:'secret_text',name:'mock'}];
  const s={...settings,bindings:rows};
  const v={...version,resources:{...version.resources,bindings:[{...rows[1],text:'synthetic'},rows[0]]}};
  assert.equal(projection(s,v),projection({...s,bindings:[...rows].reverse()},v));
  assert.throws(()=>projection({...s,bindings:[rows[0],rows[0]]},v),/binding drift/);
  assert.throws(()=>projection({...s,bindings:[rows[1]]},v),/binding drift/);
  assert.throws(()=>projection({...s,compatibility_flags:['changed']},v),/runtime drift/);
});

test('PR offline only; dispatch requires SHA and protected Owner environment',()=>{
  const w=read('../../.github/workflows/'+wf).toString();
  assert.doesNotMatch(w,/\n  push:|secrets: inherit|wrangler|promote/);
  assert.doesNotMatch(w.split('  reviewed-operation:')[0],/secrets\./);
  assert.match(w,/uses: .\/.github\/workflows\/admin-production-approval.yml/);
  assert.match(w,/needs: \[contracts, production-approval\]\s+environment: mmd-production-mutation/);
  assert.equal(w.match(/inputs.approved_sha == github.sha/g)?.length,2);
  assert.match(w,/--check-ready/);
});
test('wrong run, actor, branch, SHA or retry rejected',()=>{
  const repo='MMD-Prive/mmd-workers',commit='a'.repeat(40);
  const env={GITHUB_REPOSITORY:repo,GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
    GITHUB_ACTOR:'mmdprive',GITHUB_RUN_ATTEMPT:'1',PRODUCTION_APPROVED:'true',APPROVAL_REF:'fixture',
    GITHUB_WORKFLOW_REF:repo+'/.github/workflows/'+wf+'@refs/heads/main',
    GITHUB_SHA:commit,APPROVED_SHA:commit,GITHUB_WORKFLOW_SHA:commit};
  checkContext(env);
  for(const k of Object.keys(env)) assert.throws(()=>checkContext({...env,[k]:''}));
});
test('invalid gates stop before any request regardless of manifest readiness',async()=>{
  validatePins(pins);
  let calls=0;
  const opts={config,approve:async()=>{throw Error('owner denied')},call:()=>calls++};
  for(const value of [false,'true',1,null,undefined])
    await assert.rejects(run({...unlocked,release_ready:value},opts),/release locked/);
  for(const operation of ['local_test_only','deploy','',null,undefined]){
    const wrongOperation={...unlocked,operation};
    await assert.rejects(run(wrongOperation,opts),/operation locked/);
    assert.equal(calls,0,'invalid operation must prevent all requests including POST');
  }
  await assert.rejects(run(unlocked,{...opts,config:null}),/configuration not pinned/);
  await assert.rejects(run(unlocked,opts),/owner denied/);
  for(const patch of [{worker:'other'},{locks:{}},{modules_sha256:{}},{archive_sha256:'bad'}])
    await assert.rejects(run({...unlocked,...patch},opts),/pin drift/);
  assert.equal(calls,0);
});
test('only one POST to strict staging versions; no traffic writes or retry',async()=>{
  let calls=0;
  const call=transport('mock',async()=>{calls++;throw Error('unknown outcome')});
  for(const path of [paths.active,paths.settings,paths.list,paths.upload.replace('mmd-isolated-qa-staging','other')])
    await assert.rejects(call(path,'POST',new FormData()));
  await assert.rejects(call(paths.upload,'POST',new FormData()),/transport_error/);
  await assert.rejects(call(paths.upload,'POST',new FormData()));
  assert.equal(calls,1);
});
const sensitive='MOCK_PRIVATE_DO_NOT_LOG';
const failures=[
  ['timeout',()=>{throw new DOMException(sensitive,'TimeoutError')},{kind:'timeout'}],
  ['network',()=>{throw Error(sensitive)},{kind:'transport_error'}],
  ['denied',()=>Response.json({success:false,errors:[{code:10000,message:sensitive},{code:sensitive}]},{status:403}),
    {kind:'http_error',http_status:403,api_codes:[10000]}],
  ['html',()=>new Response(sensitive,{status:502}),{kind:'http_error',http_status:502}],
  ['api',()=>Response.json({success:false,errors:[{code:123,message:sensitive}]}),
    {kind:'api_error',http_status:200,api_codes:[123]}],
  ['bad-json',()=>new Response(sensitive),{kind:'invalid_response',http_status:200}],
  ['bad-envelope',()=>Response.json({result:{id:next}}),{kind:'invalid_response',http_status:200}]
];
for(const [name,reply,details] of failures)test('safe transport diagnostic: '+name,async()=>{
  let count=0;
  const call=transport(sensitive,async()=>{count++;return reply()});
  await assert.rejects(call(paths.upload,'POST',new FormData()),e=>{
    assert.deepEqual(e.details,details);
    assert(!String(e).includes(sensitive));
    return true;
  });
  await assert.rejects(call(paths.upload,'POST',new FormData()));
  assert.equal(count,1);
});
const tag='b'.repeat(32);
function mock(base={},fault='',v=version,s=settings){
  const posts=[],receipts=[],records=[];
  let latest=id;
  const bundle=(v,modules)=>({id:v,main_module:pins.entry,
    bindings:fault==='bundle-binding'?[]:bindings,
    assets:{config:{...routing,run_worker_first:!(fault==='bundle-routing'||(fault==='after-routing'&&v===next))}},
    modules:Object.entries(modules).map(([name,s])=>({
    name,content_type:'application/javascript+module',content_base64:Buffer.from(s).toString('base64')}))});
  const call=transport('mock',async(url,{method,body})=>{
    const path=url.split('/client/v4')[1];
    const ok=result=>Response.json({success:true,result});
    if(method==='POST'){
      posts.push(body);latest=next;
      const failure=failures.find(([name])=>name===fault);
      if(failure)return failure[1]();
      if(fault==='missing-id')return ok({});
      if(fault==='bad-id')return ok({id:sensitive});
      if(fault==='same-id')return ok({id});
      return ok({id:next});
    }
    if(path===paths.scripts)return ok([{id:pins.worker,tag}]);
    if(path===paths.active)return ok({deployments:[{id:pins.baseline_deployment,
      versions:[{version_id:id,percentage:fault==='split'?50:100}]}]});
    if(path===paths.list)return ok({items:[{id:fault==='latest'?next:latest}]});
    if(path===paths.settings)return ok(fault==='config'?{...s,changed:true}:s);
    if(path===paths.version(id))return ok(v);
    if(path===paths.bundle(tag,id))return ok(bundle(id,base));
    if(path===paths.version(next))return ok({...version,id:next,
      resources:fault==='after-binding'?{...version.resources,bindings:[]}:version.resources,
      annotations:JSON.parse(posts[0].get('metadata')).annotations});
    if(path===paths.bundle(tag,next)){
      const out={};
      for(const [k,v] of posts[0])if(k!=='metadata')out[k]=await v.text();
      if(fault==='readback')out[pins.entry]='changed';
      return ok(bundle(next,out));
    }
    throw Error('unexpected request');
  });
  return {posts,receipts,records,options:{config,call,approve:async()=>{},save:r=>{records.push(r);receipts.push(r.status)}}};
}
for(const fault of ['split','latest','config','missing modules','bundle-binding','bundle-routing'])test(fault+' blocks POST',async()=>{
  const m=mock({},fault);
  await assert.rejects(run(unlocked,m.options),fault.startsWith('bundle-')?/asset/:undefined);
  assert.equal(m.posts.length,0);
});

for(const kind of ['missing','wrong','multiple','runtime','direct','worker-last'])test('asset '+kind+' blocks POST even with matching fingerprint',async()=>{
  const other={name:'STATIC',type:'assets'};
  const bindings=kind==='missing'?[]:kind==='wrong'?[other]:kind==='multiple'?[ui,other]:[ui];
  const runtime=structuredClone(version.resources.script_runtime);
  if(kind==='runtime')delete runtime.assets;
  if(kind==='direct')runtime.assets.serve_directly=true;
  if(kind==='worker-last')runtime.assets.raw_run_worker_first=false;
  const s={...settings,bindings};
  const v={...version,resources:{...version.resources,bindings,script_runtime:runtime}};
  const m=mock({},'',v,s);
  await assert.rejects(run(unlocked,{...m.options,config:sha(projection(s,v))}),/asset/);
  assert.equal(m.posts.length,0);
});
const dir=process.env.QA_V316_FIXTURES;
if(dir){
  const base=Object.assign({},...Array.from({length:9},(_,i)=>JSON.parse(readFileSync(join(dir,'part'+i+'.json')))));
  const expected=new Map(failures.map(([name,,details])=>[name,{phase:'upload',...details}]));
  for(const fault of ['missing-id','bad-id','same-id'])
    expected.set(fault,{phase:'version_id',kind:'invalid_version_id'});
  for(const [fault,phase] of Object.entries({readback:'readback_hash','after-routing':'readback_assets','after-binding':'readback_config'}))
    expected.set(fault,{phase,kind:'check_failed'});
  for(const fault of ['success',...expected.keys()])test('offline v316 '+fault,async()=>{
    const m=mock(base,fault);
    const result=run(unlocked,m.options);
    if(fault==='success'){
      await result;
      assert.equal(m.receipts.at(-1),'modules-config-verified-asset-bytes-unproven-not-promoted');
      assert.equal(m.records.at(-1).asset_config_verified,true);
      assert.equal(m.records.at(-1).archive_sha256,pins.archive_sha256);
      assert.equal(m.records.at(-1).diagnostic,undefined);
    }else{
      await assert.rejects(result);
      const last=m.records.at(-1);
      const known=expected.get(fault).phase.startsWith('readback_');
      assert.equal(last.status,known?'uploaded-unverified':'attempting-no-retry');
      assert.equal(last.version,known?next:undefined);
      assert.equal(last.asset_config_verified,false);
      assert.deepEqual(last.diagnostic,expected.get(fault));
      assert(!JSON.stringify(m.records).includes(sensitive));
    }
    assert.equal(m.posts.length,1);
    assert.equal(m.records.at(-1).asset_bytes_verified,false);
    const metadata=JSON.parse(m.posts[0].get('metadata'));
    assert.equal(metadata.keep_assets,true);
    assert(!Object.hasOwn(metadata,'assets'));
    assert.deepEqual(metadata.bindings,[ui,{name:'MOCK_ONLY',type:'inherit',version_id:id}]);
    assert.equal([...m.posts[0].keys()].length,127);
  });
}
