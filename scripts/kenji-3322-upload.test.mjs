import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pins,applyExact,build,paths,transport,readOwnerControl,runUpload,readbackModuleHashes,verifyReadbackHashes} from './kenji-3322-upload.mjs';
import {alignedSourceMap,createKillSwitchReadback} from './kenji-3322-upload-evidence.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('only source map serialization may differ; preserve both raw digests',()=>{
 const name=pins.module,sidecar=name+'.map';
 const map={version:3,file:name,sources:['baseline.js'],sourcesContent:['ไทย "key": "\\x"'],names:[],mappings:'AAAA'};
 const raw=JSON.stringify(map),reordered=JSON.stringify(Object.fromEntries(Object.entries(map).reverse()),null,2).replace('ไทย','\\u0e44\\u0e17\\u0e22');
 const fixture=(text,entry='export default 1;')=>readbackModuleHashes(new Map([[name,Buffer.from(entry)],[sidecar,Buffer.from(text)]]));
 const expected=fixture(raw),read=fixture(reordered);
 const evidence=verifyReadbackHashes(expected,read,sidecar);
 assert.deepEqual(evidence,{expected_raw_sha256:sha(raw),readback_raw_sha256:sha(reordered),
   expected_canonical_sha256:sha(raw),readback_canonical_sha256:sha(raw),raw_match:false,canonical_match:true});
 assert.throws(()=>verifyReadbackHashes(expected,fixture(reordered,'export default 1;\n'),sidecar),new RegExp(name));
 assert.throws(()=>verifyReadbackHashes(expected,{...read,'extra.js':read[name]},sidecar),/module set drift/);
 for(const changed of [JSON.stringify({...map,mappings:'AAAC'}),JSON.stringify({...map,sourcesContent:['different']}),raw.replace('"version":3','"version":2,"version":3'),'{invalid']){
   let recorded;
   assert.throws(()=>verifyReadbackHashes(expected,fixture(changed),sidecar,m=>recorded=m),/canonical JSON drift/);
   assert.equal(recorded.readback_raw_sha256,sha(changed));
   assert.equal(recorded.canonical_match,false);
 }
});
test('release readiness stops before upload; true still requires remaining preflight',async()=>{
 const fixtureStop=new Error('fixture stops at version read');
 const original=pins.release_ready;
 try {
   for(const ready of [false,undefined,'true',true]){
     pins.release_ready=ready;
     const calls=[], phases=[];
     await assert.rejects(runUpload({
       approve:async()=>{},
       save:receipt=>phases.push(receipt.phase),
       call:async(path,method='GET')=>{
         calls.push([method,path]);
         assert.equal(method,'GET');
         if(path===paths.deployment)return {deployments:[{
           id:pins.baseline_deployment,versions:[{version_id:pins.baseline_version,percentage:100}]
         }]};
         assert.equal(path,paths.version(pins.baseline_version));
         throw fixtureStop;
       }
     }),ready===true?err=>err===fixtureStop:/manifest release_ready must be true/);
     assert.deepEqual(calls,[
       ['GET',paths.deployment],
       ...(ready===true?[['GET',paths.version(pins.baseline_version)]]:[])
     ]);
     assert.deepEqual(phases,['preflight']);
   }
 } finally { pins.release_ready=original; }
});
test('candidate exact anchors and reverse work on UTF-16 fixture',()=>{
 const base=pins.patches.map(h=>h.before).join('\n// 🔎\n');
 let code=base;
 const patches=pins.patches.map(h=>{const offset=code.indexOf(h.before);code=code.replace(h.before,()=>h.after);return {...h,offset};});
 const p={...pins,patches,baseline_sha256:sha(base),candidate_sha256:sha(code)};
 assert.equal(applyExact(Buffer.from(base),p).toString(),code);
 assert.throws(()=>applyExact(Buffer.from(base+'!'),p),/baseline entry drift/);
 assert.throws(()=>build({versionId:pins.baseline_version,modules:new Map()}),/module set drift/);
});
test('scoped LINE parity and source-map hash are pinned, without release authority',()=>{
 assert.match(pins.line_parity.scope,/^LINE approved_qa_promo/);
 assert.equal(pins.line_parity.baseline_entry_sha256,pins.baseline_sha256);
 assert.equal(pins.line_parity.candidate_entry_sha256,pins.candidate_sha256);
 assert.equal(pins.line_parity.unchanged_companion_count,Object.keys(pins.baseline_module_sha256).length-2);
 assert.equal(typeof pins.release_ready,'boolean');
 assert.match(pins.candidate_source_map.sha256,/^[a-f0-9]{64}$/);
});
test('transport denies all writes by default, and never allows traffic writes',async()=>{
 let calls=0;
 const fetcher=async(url,o)=>{calls++;assert.equal(o.redirect,'error');return Response.json({success:true,result:{}});};
 const call=transport('fixture',fetcher), writer=transport('fixture',fetcher,true);
 await assert.rejects(call(paths.upload,'POST',new FormData()),/outside upload-only scope/);
 await assert.rejects(writer(paths.deployment,'POST',new FormData()),/outside upload-only scope/);
 await assert.rejects(writer(paths.settings,'PATCH',new FormData()),/outside upload-only scope/);
 assert.equal(calls,0);
 await call(paths.deployment);await writer(paths.upload,'POST',new FormData());
 assert.equal(calls,2);
});
test('only dispatch on reviewed main with existing Owner gates reaches credential job',()=>{
 const y=readFileSync(new URL('../.github/workflows/kenji-3322-upload-only.yml',import.meta.url),'utf8');
 assert.ok(!/^  push:/m.test(y));
 assert.equal(y.match(/github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main' && github.actor == 'mmdprive' && github.run_attempt == 1/g)?.length,2);
 assert.match(y,/uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
 assert.match(y,/needs: \[contracts, production-approval\]/);
 assert.match(y,/environment: mmd-production-mutation/);
 assert.doesNotMatch(y.split('  production-approval:')[0],/secrets\./);
 assert.equal(y.match(/AIRTABLE_API_KEY:/g)?.length,1);
});

test('candidate map shifts surviving lines and leaves changed lines unmapped',()=>{
 const baseline=Buffer.from('one\n🔎two\nthree\nfour\n');
 const candidate=Buffer.from('one\n🔎TWO\nnew\nthree\nfour\n');
 const map=JSON.parse(alignedSourceMap(baseline,candidate,[{offset:6,before:'two',after:'TWO\nnew'}],
   {file:'entry.js',baselineVersion:'fixture'}));
 assert.deepEqual(map.mappings.split(';'),['AAAA','','','AAEA','AACA','']);
 assert.deepEqual(map.sources,['fixture/entry.js']);
 assert.equal(map.sourcesContent[0],baseline.toString());
});
test('pinned map reconstructs the reviewed raw bytes, rejecting drift and overlaps',()=>{
 const baseline=Buffer.from('one\n🔎two\nthree\n');
 const candidate=Buffer.from('one\nnew\nthree\n');
 const params={file:'entry.js',pinnedLineRuns:[[0,0,1],[2,2,2]]};
 const raw=alignedSourceMap(baseline,candidate,[],params);
 assert.equal(raw.toString(),JSON.stringify({version:3,file:'entry.js',sources:['baseline/entry.js'],
   sourcesContent:[baseline.toString()],names:[],mappings:'AAAA;;AAEA;AACA'})+'\n');
 assert.throws(()=>alignedSourceMap(baseline,Buffer.from('one\nnew\nchanged\n'),[],params),/changed line/);
 assert.throws(()=>alignedSourceMap(baseline,candidate,[],{...params,pinnedLineRuns:[[0,0,1],[0,0,1]]}),/invalid source-map run/);
});
test('authenticated read is scoped; missing, ambiguous, invalid or unavailable rows fail closed',async()=>{
 const f=(version=5,enabled_state='disabled')=>({fields:{scope:'model_keyword_auto_reply',version,enabled_state}});
 const mock=records=>createKillSwitchReadback('fixture',async(u,i)=>{
   assert.equal(u.origin,'https://api.airtable.com');
   assert.equal(u.pathname,'/v0/appsV1ILPRfIjkaYg/tblPRUGp6AxWMM5gQ');
   assert.equal(u.searchParams.get('filterByFormula'),'{scope}="model_keyword_auto_reply"');
   assert.deepEqual(u.searchParams.getAll('fields[]'),['scope','enabled_state','version']);
   assert.equal(i.method,'GET');assert.equal(i.redirect,'error');assert.equal(i.cache,'no-store');
   assert.equal(i.headers.Authorization,'Bearer fixture');
   return Response.json({records});
 });
 assert.deepEqual(await mock([f(),f(4)])(),{verified:true,enabled:false,version:5});
 for(const r of [[],[f(),f()],[f(0)],[f(5,'unknown')]])await assert.rejects(mock(r)());
 await assert.rejects(createKillSwitchReadback('fixture',async()=>new Response(null,{status:403}))(),/unavailable/);
});
test('owner guard rejects Admin drift, active switch and non-v5 before upload authority',async()=>{
 const admin=pins.kill_switch_readback.admin_version;
 const call=async path=>path===paths.adminDeployment?
   {deployments:[{versions:[{version_id:admin,percentage:100}]}]}:
   {id:admin,resources:{bindings:[{name:'AIRTABLE_BASE_ID',type:'plain_text',text:'appsV1ILPRfIjkaYg'}]}};
 assert.equal((await readOwnerControl(call,async()=>({verified:true,enabled:false,version:5}))).version,5);
 for(const row of [{verified:false,enabled:false,version:5},{verified:true,enabled:true,version:5},{verified:true,enabled:false,version:6}])
   await assert.rejects(readOwnerControl(call,async()=>row));
 await assert.rejects(readOwnerControl(async()=>({deployments:[{versions:[]}]}),async()=>assert.fail()),/version drift/);
});
