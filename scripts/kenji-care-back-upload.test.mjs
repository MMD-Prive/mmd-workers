import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pins,applyExact,locate,build,paths,transport,readOwnerControl,runUpload,careBackSourceMap,readbackModuleHashes,verifyReadbackHashes,
  candidateBindings,uploadBodyInScope,baselineConfig,verifyCandidateConfig,latestSettings,latestVersion,preparePins,checkCandidate,configDiff,bindingsFingerprint} from './kenji-care-back-upload.mjs';
import {report} from './care-back-settings-fingerprint.mjs';
import {createKillSwitchReadback} from './kenji-3322-upload-evidence.mjs';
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
 assert.equal(pins.source_merge_sha,pins.source_merge_shas['3464']);
 assert.match(pins.candidate_sha256,/^[a-f0-9]{64}$/);
 assert.match(pins.candidate_source_map.sha256,/^[a-f0-9]{64}$/);
 assert.match(pins.candidate_source_map.canonical_sha256,/^[a-f0-9]{64}$/);
 assert.ok(pins.patches.every(h=>Number.isInteger(h.offset)));
 assert.ok(!('pending_pins' in pins));
});
test('transport denies all writes by default, and never allows traffic writes',async()=>{
 let calls=0;
 const fetcher=async(url,o)=>{calls++;assert.equal(o.redirect,'error');return Response.json({success:true,result:{}});};
 const call=transport('fixture',fetcher), writer=transport('fixture',fetcher,true);
 const body=okBody();
 await assert.rejects(call(paths.upload,'POST',body),/outside upload-only scope/);
 await assert.rejects(writer(paths.deployment,'POST',body),/outside upload-only scope/);
 await assert.rejects(writer(paths.settings,'PATCH',body),/outside upload-only scope/);
 await assert.rejects(writer(paths.upload,'POST',new FormData()),/outside upload-only scope/);
 assert.equal(calls,0);
 await call(paths.deployment);await writer(paths.upload,'POST',body);
 assert.equal(calls,2);
});
test('only dispatch on reviewed main with existing Owner gates reaches credential job',()=>{
 const y=readFileSync(new URL('../.github/workflows/kenji-care-back-upload-only.yml',import.meta.url),'utf8');
 assert.ok(!/^  push:/m.test(y));
 assert.equal(y.match(/github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main' && github.actor == 'mmdprive' && github.run_attempt == 1/g)?.length,2);
 assert.match(y,/uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
 assert.match(y,/needs: \[contracts, production-approval\]/);
 assert.match(y,/environment: mmd-production-mutation/);
 assert.doesNotMatch(y.split('  production-approval:')[0],/secrets\./);
 assert.equal(y.match(/AIRTABLE_API_KEY:/g)?.length,1);
 const prep=y.split('  prepare-pins:')[1];
 assert.match(prep,/inputs\.production_approved == false/);
 assert.match(prep,/CARE_BACK_OPERATION: prepare/);
 assert.doesNotMatch(prep,/CLOUDFLARE_API_TOKEN|AIRTABLE_API_KEY|environment:/);
});

test('CARE BACK source map leaves only patched lines unmapped and rejects unrelated changes',()=>{
 const P=[{id:'phase2End',before:'phase2End = old;',after:'phase2End = new;'},{id:'phase2Overview',before:'phase2Overview = old;',after:'phase2Overview = new;'}];
 const baseline=Buffer.from('one\nphase2End = old;\nphase2Overview = old;\nfour\n');
 const candidate=Buffer.from('one\nphase2End = new;\nphase2Overview = new;\nfour\n');
 const map=JSON.parse(careBackSourceMap(baseline,candidate,'entry.js',P));
 // b4ea9d5a layout: both assignments share one line.
 const one=JSON.parse(careBackSourceMap(Buffer.from('a\nconst phase2End = old; const phase2Overview = old;\nb'),Buffer.from('a\nconst phase2End = new; const phase2Overview = new;\nb'),'entry.js',P));
 assert.deepEqual(one.mappings.split(';'),['AAAA','','AAEA']);
 assert.throws(()=>careBackSourceMap(baseline,baseline,'entry.js',P),/patched lines unchanged/);
 assert.deepEqual(map.mappings.split(';'),['AAAA','','','AAGA','AACA']);
 assert.deepEqual(map.sources,['baseline/entry.js']);
 assert.equal(map.sourcesContent[0],baseline.toString());
 assert.throws(()=>careBackSourceMap(baseline,Buffer.from(candidate.toString().replace('four','drift')),'entry.js',P),/unexpected source-map line change/);
 assert.throws(()=>careBackSourceMap(baseline,Buffer.from(candidate.toString()+'\n'),'entry.js',P),/line count drift/);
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

const B=pins.baseline_version,G=pins.next_lv_flag.name,OLD='b4ea9d5a-dfc4-4769-951f-bc1ca3f0c20c';
const baselineV=(flag='true')=>({id:B,resources:{script:{},script_runtime:{compatibility_date:'2026-01-01'},bindings:[
  ...Object.entries(pins.expected_flags).map(([name,text])=>({name,type:'plain_text',text})),
  {name:'LINE_AUTO_REPLY_ENABLED',type:'plain_text',text:'true'},
  {name:'MY_MMD_NEXT_LV_ORIGIN',type:'service',service:'my-mmd-next-lv-prod'},
  {name:'TOKEN',type:'secret_text'},
  ...(flag===null?[]:[{name:G,type:'plain_text',text:flag}]),
  ...Array.from({length:pins.latest_settings.baseline_binding_count-Object.keys(pins.expected_flags).length-4},(_,i)=>({name:'FILL_'+i,type:'plain_text',text:String(i)}))]}});
function okBody(){return {main_module:pins.module,modules:[],bindings:candidateBindings(baselineV())};}
test('candidate inherits every binding from 69b204e3 and writes only the Next LV flag "true"',()=>{
 const v=baselineV(),b=candidateBindings(v);
 assert.equal(b.length,pins.latest_settings.binding_count);
 assert.ok(b.filter(x=>x.type==='inherit').every(x=>x.version_id===B&&x.name!==G));
 assert.deepEqual(b.filter(x=>x.type!=='inherit'),[{name:G,type:'plain_text',text:'true'}]);
 assert.ok(B.startsWith('69b204e3'));
 assert.ok(uploadBodyInScope(okBody()));
 const mut=f=>{const x=structuredClone(okBody());f(x);return uploadBodyInScope(x);};
 assert.equal(mut(x=>x.bindings.at(-1).text='false'),false,'flag off would put the old Home back');
 assert.equal(mut(x=>x.bindings[0].version_id='latest'),false,'inherit latest');
 assert.equal(mut(x=>delete x.bindings[0].version_id),false,'implicit latest');
 assert.equal(mut(x=>x.bindings[0].version_id=OLD),false,'inherit b4ea9d5a');
 assert.equal(mut(x=>x.bindings.push({name:G,type:'inherit',version_id:B})),false,'flag both inherited and written');
 assert.equal(mut(x=>x.bindings.push({name:'LINE_AUTO_REPLY_ENABLED',type:'plain_text',text:'false'})),false,'second write');
 assert.equal(mut(x=>x.bindings.pop()),false,'flag missing');
 assert.equal(mut(x=>x.deploy=true),false,'deploy');
 assert.match(paths.upload,/\/versions\?deploy=false$/);assert.doesNotMatch(paths.upload,/bindings_inherit/);
});
test('baseline must be 69b204e3-shaped: 114 bindings, Next LV flag "true", pinned LINE/Kenji flags',()=>{
 baselineConfig(baselineV());
 assert.throws(()=>baselineConfig(baselineV(null)),/count drift|binding/);
 assert.throws(()=>baselineConfig(baselineV('false')),/Next LV flag/);
 const v=baselineV();v.resources.bindings[0].text='drift';assert.throws(()=>baselineConfig(v));
 const w=baselineV();w.resources.bindings=w.resources.bindings.filter(b=>b.name!=='LINE_AUTO_REPLY_ENABLED');assert.throws(()=>baselineConfig(w));
});
test('readback equals baseline; the flag stays "true"; LINE_AUTO_REPLY_ENABLED and every other binding unchanged',()=>{
 const v=baselineV(),read=x=>({id:'c',resources:{...structuredClone(v.resources),bindings:structuredClone(v.resources.bindings).map(b=>b.name===G?{...b,text:x}:b)}});
 verifyCandidateConfig(read('true'),v);
 assert.throws(()=>verifyCandidateConfig(read('false'),v),/Next LV flag readback/);
 const r=read('true');r.resources.bindings.find(b=>b.name==='LINE_AUTO_REPLY_ENABLED').text='false';
 assert.throws(()=>verifyCandidateConfig(r,v),/beyond the Next LV flag/);
 const q=read('true');q.resources.bindings=q.resources.bindings.filter(b=>b.name!=='MY_MMD_NEXT_LV_ORIGIN');
 assert.throws(()=>verifyCandidateConfig(q,v));
});
test('latest upload must be 69b204e3 itself; its Settings keep the flag on',()=>{
 latestVersion({items:[{id:B},{id:OLD}]});
 assert.throws(()=>latestVersion({items:[{id:'417e0c78-0000-0000-0000-000000000000'},{id:B}]}),/latest version drift/);
 assert.throws(()=>latestVersion({items:[]}),/latest version drift/);
 const s={bindings:baselineV().resources.bindings};
 latestSettings(s);
 assert.throws(()=>latestSettings({bindings:baselineV('false').resources.bindings}),/Next LV flag/);
 assert.throws(()=>latestSettings({bindings:s.bindings.slice(1)}),/count drift/);
});
test('candidate modules are the live 69b204e3 set: b4ea9d5a plus the Next LV member-home 53bcdb22',()=>{
 // Frozen Next LV fixture from 719d4b9bc48d (b4ea9d5a), not the moving main fixture.
 const historicalModules={
   'care-back-poster.mjs':'26bcd1f94e69da6b34b44ecdf7fc226b3de0d47defa02b149b54989a8421fad4',
   'cast-portraits.mjs':'a436c11f0fe69f1c29346599513341a439ef6014e5d6be8ce57379606cd1488b',
   'curated-releases.mjs':'10ffd21793eb3841cef552508d1bd17f398c33b1d78059c137188e774c880cd1',
   'entry-brand.mjs':'d4038a051b73ef55b2b9d150f2a869c5621a9fc53f936c35657d386546a4d438',
   'guide-notification-entry.js':'ae0835e7806fa8459765efe771f998f7f2d30577c293353686779be1377c9602',
   'guide-notification-entry.js.map':'826f6f7dd308a91e0afdba9ce58d9820ccc5532b8c9f509a68cdf1a05235475a',
   'home-art.mjs':'6a9c3a19f0b02ab68a8b2fff88991ce7dcc66ef13b627b2115cc9c673aaf652d',
   'kenji-discovery.mjs':'206bbf7007ebb1a3c18ce7b8c5587856ccfdea84b243ce5e634d83913ee3eb3c',
   'kenji-home-link.mjs':'b14a77dd17fa4630a7160650237a112584621cd9bb277b380714e83d468a9574',
   'kenji-live-skin.mjs':'b540ae91bffc54b53b52e4ed52c4e18e2cd8d2ce4a6f97133256b0de468d8f6b',
   'kenji-live.mjs':'25291ca20f096843451e349b8f091797c4eb5994ba163cf57149984591338d59',
   'kenji-lock-assets.mjs':'844b30a4c923951510bbc5cf2797893ea60f3ebb52d849f0a88d5571e337d82b',
   'kenji-sourcing-return.mjs':'a4dc3a4f08a58f90f9c21df361294c21c21da7022fe2764e16324f06d23e645f',
   'liff-home-return-shell.mjs':'2a0c40203c3e350f12dff8b2804f8e28444b8bf0b73e3b0084e8d6a2ac6154b5',
   'locale-art.mjs':'6326f767568c9efb470522ba0240c0c078a41f91c6de51f7bf4c2868cc80ce74',
   'locale-fonts.mjs':'7faceb555f1763138450af416b965aa91582012e8d54d2a7fae745056200c780',
   'member-home.mjs':'80163fb3b52acbb3111b15b1bcd289316aa085f6b8317229326def11d0169b97',
   'member-locale.mjs':'ab8eb6b2dfcb127cef353f1aa57cd3195f4491c14e0d98c5d409d94e2ba67a8b',
   'my-mmd-home-return.mjs':'05bda032c60ad61b4979fa935cb60eecd8e1c8caad74abd08030e5ecfc4aeb32',
   'my-mmd-next-lv-pinned-origin.js':'5aaacda7018a15e7ff892a4ea08cd8667d3e05bf043f075db34d083cceafe824',
   'my-mmd-production-next-lv.js':'ba82e5649cec9b6cab6ce5130c701b9f2b67f735e818b04f2ea4ea28636f2149',
   'payment-center-locale.mjs':'96710e8766915d815f7ca993427ece6830defedfd39c2b5c9da54e7d84f7d507',
 };
 const historicalNextLvMemberHome='53bcdb224eb673c82ba93f7c962ece911f7b76932b30c867b13f054384992f63';
 assert.equal(pins.baseline_version,'69b204e3-7b73-4de3-b01b-9eace4740328');
 assert.deepEqual(pins.baseline_module_sha256,{...historicalModules,'member-home.mjs':historicalNextLvMemberHome});
 assert.equal(pins.baseline_sha256,pins.baseline_module_sha256[pins.module]);
 assert.equal(pins.baseline_sha256,historicalModules[pins.module],'entry is unchanged from b4ea9d5a, so the pinned offsets still hold');
});
test('dry run is read-only and reports live hashes when a module drifts',async()=>{
 const saved=[],calls=[];
 const fakeModules=Object.keys(pins.baseline_module_sha256).map(name=>({name,content_type:'application/javascript+module',content_base64:Buffer.from('x').toString('base64')}));
 const call=async(path,method='GET')=>{
   calls.push(method);
   if(path===paths.deployment)return {deployments:[{versions:[{version_id:B,percentage:100}]}]};
   if(path===paths.version(B))return baselineV();
   if(path===paths.list)return {items:[{id:B}]};
   if(path===paths.settings)return {bindings:baselineV().resources.bindings};
   if(path===paths.artifact(B))return {id:B,main_module:pins.module,modules:fakeModules};
   assert.fail('unexpected '+path);
 };
 await assert.rejects(preparePins({call,save:x=>saved.push(x),syntax:()=>{}}));
 const out=saved.at(-1);
 assert.equal(out.status,'dry-run-stopped');
 assert.equal(out.module_drift.length,Object.keys(pins.baseline_module_sha256).length);
 assert.equal(out.live_module_sha256[pins.module],sha(Buffer.from('x')));
 assert.equal(out.latest_version,B);
 assert.ok(calls.every(m=>m==='GET'));
});
test('pending pins: applyExact refuses; locate derives offsets, candidate and source-map hashes',()=>{
 const base=pins.patches.map(h=>h.before).join('\n// 🔎\n');
 const p={...pins,baseline_sha256:sha(base),candidate_sha256:null,patches:pins.patches.map(h=>({...h,offset:null}))};
 assert.throws(()=>applyExact(Buffer.from(base),p),/candidate pins pending/);
 const r=locate(Buffer.from(base),p);
 assert.deepEqual(r.offsets.map(o=>o.id),['phase2End','phase2Overview']);
 const patches=pins.patches.map((h,i)=>({...h,offset:r.offsets[i].offset}));
 const out=applyExact(Buffer.from(base),{...p,patches,candidate_sha256:r.candidate_sha256});
 assert.match(out.toString(),/2026-12-14T00:00:00\+07:00/);assert.match(out.toString(),/13 ธ\.ค\. 2569 เวลา 23:59/);
 assert.doesNotMatch(out.toString(),/10 ธ\.ค\./);
 assert.throws(()=>locate(Buffer.from(base+'\n'+pins.patches[0].before),{...p,baseline_sha256:sha(base+'\n'+pins.patches[0].before)}),/not unique/);
});
test('Owner projection checker reports formula, counts and flags without needing values of secrets',()=>{
 const s={bindings:baselineV().resources.bindings};
 const r=report({result:s});
 assert.equal(r.binding_count,114);assert.equal(r.fingerprints.bindings_sha256,bindingsFingerprint(s.bindings));
 assert.deepEqual(r.next_lv_flag,{type:'plain_text',text:'true'});assert.equal(r.line_auto_reply.text,'true');
 assert.deepEqual(r.secret_bindings_with_extra_fields,[]);
 const leak=structuredClone(s);leak.bindings.find(b=>b.type==='secret_text').text='x';
 assert.deepEqual(report(leak).secret_bindings_with_extra_fields,['TOKEN']);
});

test('pinned patch text: end 14 Dec 00:00 +07 (gate is now >= phase2End), reviewed copy from the repo source',()=>{
 const [end,ov]=pins.patches;
 assert.equal(end.after,"phase2End = Date.parse('2026-12-14T00:00:00+07:00');");
 assert.equal(Date.parse('2026-12-14T00:00:00+07:00')-1,Date.parse('2026-12-13T23:59:59.999+07:00'));
 const src=readFileSync(new URL('../member-dashboard-chat-worker/src/kenji-reply-category-gate.mjs',import.meta.url),'utf8');
 assert.ok(src.includes('const '+ov.after),'phase2Overview must equal the repo source copy');
 for(const h of pins.patches){assert.equal(sha(h.before),h.before_sha256);assert.equal(sha(h.after),h.after_sha256);}
});
// Runs only when the Owner-supplied b4ea9d5a/69b204e3 entry is available locally (never committed).
test('real b4ea9d5a entry: applyExact, candidate, source map and syntax match the pins',{skip:!process.env.CARE_BACK_BASELINE_ENTRY},async()=>{
 const {execFileSync}=await import('node:child_process');
 const entry=readFileSync(process.env.CARE_BACK_BASELINE_ENTRY);
 assert.equal(sha(entry),pins.baseline_sha256);
 const cand=applyExact(entry);assert.equal(sha(cand),pins.candidate_sha256);
 const map=careBackSourceMap(entry,cand,pins.module);
 assert.equal(sha(map),pins.candidate_source_map.sha256);
 assert.deepEqual(locate(entry),{offsets:pins.patches.map(h=>({id:h.id,offset:h.offset})),candidate_sha256:pins.candidate_sha256,
   source_map_sha256:pins.candidate_source_map.sha256,source_map_canonical_sha256:pins.candidate_source_map.canonical_sha256});
 execFileSync(process.execPath,['--input-type=module','--check'],{input:cand,stdio:['pipe','pipe','pipe']});
});
test('real Owner projection matches the latest-settings pin and the 69b204e3 flag pins',{skip:!process.env.CARE_BACK_SETTINGS_PROJECTION},()=>{
 const s=JSON.parse(readFileSync(process.env.CARE_BACK_SETTINGS_PROJECTION,'utf8'));
 latestSettings(s);
 const r=report(s);assert.deepEqual(r.next_lv_flag,{type:'plain_text',text:'true'});
 baselineConfig({resources:{bindings:s.bindings}});
 assert.equal(r.line_auto_reply.text,'true');
});

test('check-candidate is read-only, never throws, and names what differs without secret values',async()=>{
 const v=baselineV(),read=structuredClone(v);read.id='5b017ff9-e088-4d29-8ec6-fffecbddd4ea';
 read.resources.script={handlers:['fetch']};read.resources.bindings.find(b=>b.name==='TOKEN').text='never-shown';
 read.resources.bindings.find(b=>b.name==='FILL_0').text='changed';
 const d=configDiff(read,v);
 assert.deepEqual(Object.keys(d).sort(),['bindings','script']);
 assert.deepEqual(d.bindings,[{name:'FILL_0',in_candidate:true,in_baseline:true,type:'plain_text',differing_fields:['text']}]);
 assert.ok(!JSON.stringify(d).includes('never-shown'));
 const methods=[],saved=[];
 const call=async(path,method='GET')=>{methods.push(method);
   if(path===paths.deployment)return {deployments:[{versions:[{version_id:B,percentage:100}]}]};
   if(path===paths.version(B))return v;
   if(path===paths.version(read.id))return read;
   if(path===paths.list)return {items:[{id:read.id},{id:B}]};
   if(path===paths.settings)return {bindings:v.resources.bindings};
   throw new Error('no artifact in fixture');};
 assert.throws(()=>latestVersion({items:[{id:read.id}]}),/latest version drift/);
 latestVersion({items:[{id:read.id}]},read.id);
 const out=await checkCandidate({call,save:x=>saved.push(x),syntax:()=>{},candidateVersion:read.id});
 assert.equal(out.status,'candidate-check-failed');
 assert.equal(out.checks.active_is_baseline,'ok');
 assert.match(out.checks.rebuild_expected_candidate,/^FAILED: no artifact/,'gets past the latest-version check');
 assert.equal(out.checks.latest_settings_flag_on,'ok');
 assert.ok(methods.every(m=>m==='GET'));
 await assert.rejects(checkCandidate({call,save:()=>{},syntax:()=>{},candidateVersion:'latest'}),/candidate_version required/);
});

test('readback ignores only the pinned migration_tag gap from a version upload',()=>{
 const tag=pins.version_upload_runtime_gap.migration_tag;
 assert.equal(tag,'v3-svip-photo-reveal-mode-audit');
 const v=baselineV();v.resources.script_runtime={...v.resources.script_runtime,migration_tag:tag};
 const read=structuredClone(v);delete read.resources.script_runtime.migration_tag;
 verifyCandidateConfig(read,v);
 assert.deepEqual(configDiff(read,v),{});
 const other=structuredClone(v);other.resources.script_runtime.migration_tag='v4-other';
 const readOther=structuredClone(other);delete readOther.resources.script_runtime.migration_tag;
 assert.throws(()=>verifyCandidateConfig(readOther,other),/beyond the Next LV flag/);
 const wrong=structuredClone(v);wrong.resources.script_runtime.migration_tag='v2-old';
 assert.throws(()=>verifyCandidateConfig(wrong,v),/beyond the Next LV flag/);
 const date=structuredClone(read);date.resources.script_runtime.compatibility_date='2026-02-02';
 assert.throws(()=>verifyCandidateConfig(date,v),/beyond the Next LV flag/);
 assert.ok(configDiff(date,v).runtime);
});
