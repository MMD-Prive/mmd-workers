import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,hash,manifest,runUpload,transport,validateManifest} from './kenji-3285-upload.mjs';
const name='member-dashboard-chat-worker', root='/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
const version='b70b0a27-c5c9-46f3-8dba-9ecc94c11899', next='66666666-6666-4666-8666-666666666666';
const module='worker.js', p0=manifest.workers[name];
function mock({drift=false,staged=false,badReadback=false}={}) {
 const baseline=Buffer.from('export default 1'), candidate=Buffer.from('export default 2');
 const etag='a'.repeat(64), script={handlers:['fetch']}, runtime={compatibility_date:'2026-06-20'};
 const bindings=[{name:'LINE_KENJI_MODEL_ENABLED',type:'plain_text',text:'false'}];
 const settings={observability:{enabled:true}}, dep='fixture-deployment', posts=[], phases=[];
 const p={...p0,sidecar:null,version,dep,etag,module,sha:hash(baseline),candidate:hash(candidate),
  cfg:hash(JSON.stringify({bindings,script,runtime})),settings:hash(JSON.stringify(settings)),patches:[{before:'default 1',after:'default 2'}]};
 let approved=0,message='';
 const approve=async()=>{approved++;};
 const call=async (path,method='GET',form)=>{
  if(method==='POST'){
   assert.equal(approved,2);assert(path.endsWith('/versions?bindings_inherit=strict'));
   const m=JSON.parse(form.get('metadata'));message=m.annotations['workers/message'];
   assert.equal(m.main_module,module);
   assert.deepEqual(m.bindings,[{name:'LINE_KENJI_MODEL_ENABLED',type:'inherit'}]);
   assert.equal(await form.get(module).text(),candidate.toString());
   posts.push(path);return {id:next};
  }
  if(path.endsWith('/deployments'))return {deployments:[{id:dep,versions:[{version_id:drift?next:version,percentage:100}]}]};
  if(path.endsWith('/script-settings'))return settings;
  if(path.endsWith('/versions'))return {items:[{id:staged?next:version}]};
  const id=path.includes(next)?next:version;
  if(path.endsWith('?include=modules'))return {id,main_module:module,modules:[{name:module,content_base64:(id===next&&!badReadback?candidate:baseline).toString('base64')}]};
  return {id,resources:{script:{...script,etag},script_runtime:runtime,bindings},annotations:{'workers/message':message}};
 };
 return {args:{name,p,call,approve,save:r=>phases.push(r.phase),syntax:b=>assert.deepEqual(b,candidate)},posts,phases};
}
test('manifest binds only the reviewed Kenji candidate on the Flex baseline',()=>{
 validateManifest(manifest);
 assert.equal(manifest.workers['member-dashboard-chat-worker'].candidate,'e73372f997e64c8d69561914090976a3d3880bcc99c1ce2d22286d09d34a7ac2');
 assert.equal(manifest.workers[name].version,version);
 assert.equal(manifest.workers[name].sha,'77b34dd178b5cf09e1a7cf2a03a2fc3d6304dd4ffac368e00eee73a048740bd3');
 assert.deepEqual(Object.keys(manifest.workers),[name]);
 assert.equal(manifest.workers[name].sidecar.sha,'826f6f7dd308a91e0afdba9ce58d9820ccc5532b8c9f509a68cdf1a05235475a');
});
test('Owner gate stays manual and PR path has no deploy credentials',()=>{
 const y=readFileSync(new URL('../.github/workflows/kenji-3285-upload-only.yml',import.meta.url),'utf8');
 assert.match(y,/environment: mmd-production-mutation/);
 assert.match(y,/needs: \[contracts, production-approval\]/);
 assert.match(y,/github.run_attempt == 1/);
 assert.match(y,/github.event_name == 'workflow_dispatch'.*inputs.approved_sha == github.sha/);
 assert.doesNotMatch(y.split('  production-approval:')[0],/CLOUDFLARE_API_TOKEN|\bpush:/);
});
test('transport never permits promotion, config writes or the other Worker',async()=>{
 let network=0;
 const t=transport(name,p0,'fixture',async()=>{network++;return Response.json({success:true,result:{}});});
 for(const [path,method] of [[root+'/scripts/'+name+'/deployments','POST'],[root+'/scripts/'+name+'/script-settings','PATCH'],[root+'/scripts/member-pages-worker/versions?bindings_inherit=strict','POST']])
  await assert.rejects(t(path,method,new FormData()),/outside upload-only scope/);
 assert.equal(network,0);
});
test('selected version is uploaded once and verified without switching traffic',async()=>{
 const {args,posts,phases}=mock();
 const r=await runUpload(args);assert.equal(r.candidate_version,next);assert.equal(r.baseline_traffic,100);assert.equal(posts.length,1);
 assert.deepEqual(phases,['preflight','upload-attempted-outcome-unknown','uploaded-not-promoted','upload-readback-complete']);
});
test('changed traffic or staged version blocks the upload before first write',async()=>{
 for(const flags of [{drift:true},{staged:true}]){
  const {args,posts,phases}=mock(flags);await assert.rejects(runUpload(args));assert.equal(posts.length,0);assert.deepEqual(phases,['preflight']);
 }
});
test('readback mismatch preserves upload receipt and does not retry',async()=>{
 const {args,posts,phases}=mock({badReadback:true});
 await assert.rejects(runUpload(args));assert.equal(posts.length,1);assert.equal(phases.at(-1),'uploaded-not-promoted');
});
test('wrong baseline or non-unique patches fail closed',()=>{
 const {args}=mock();
 assert.throws(()=>build(Buffer.from('wrong'),args.p));
 const b=Buffer.from('default 1; default 1');
 assert.throws(()=>build(b,{...args.p,sha:hash(b)}),/unique byte anchor/);
});
