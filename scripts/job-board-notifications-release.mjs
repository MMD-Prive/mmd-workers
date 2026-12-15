import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ACCOUNT, activeVersion, uploadMetadata, versionConfiguration, validateSourceState } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { decodeVersionModule } from './admin-job-board-matching-release.mjs';

const sha = process.env.GITHUB_SHA;
const digest = s => createHash('sha256').update(s).digest('hex');
const PUBLIC = 'public-access-worker';
const TARGETS = ['events-worker','admin-worker','telegram-worker','immigrate-worker','partner-shortlist-worker'];
const SHA256 = /^[a-f0-9]{64}$/;

async function approve() {
  assert.equal(process.env.PRODUCTION_APPROVED,'true');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
  await verifyProductionApproval(process.env);
  assert.ok((await inspectEnvironment(process.env)).ready);
  const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
  validateSourceState({expectedSha:sha, headSha:git('rev-parse','HEAD'), dirtyStatus:git('status','--porcelain=v1','--untracked-files=all')});
  const response=await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main',{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);assert.equal((await response.json()).object?.sha,sha,'approved source is no longer current main');
}
function client(pin) {
  const {name,entry} = pin;
  assert.ok(name === PUBLIC || TARGETS.includes(name));
  const root = '/accounts/'+ACCOUNT+'/workers/';
  async function api(suffix,body) {
    const method = body ? 'POST' : 'GET';
    if (body) assert.ok(TARGETS.includes(name) && ['/versions?bindings_inherit=strict','/deployments'].includes(suffix));
    const path = (suffix.includes('?include=modules') ? 'workers/' : 'scripts/') + name + suffix;
    const headers = {Authorization: 'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
    if (typeof body === 'string') headers['Content-Type']='application/json';
    const response = await fetch('https://api.cloudflare.com/client/v4'+root+path,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(60000)});
    const result = await response.json();
    assert.ok(response.ok && result.success, name+' '+method+' '+suffix+' HTTP '+response.status+' '+(result.errors||[]).map(e=>e.code).join(','));
    return result.result;
  }
  return {api,snapshot};
  async function snapshot() {
    const current = (await api('/deployments')).deployments[0];
    const base = activeVersion(current);
    const latest = (await api('/versions')).items[0].id;
    return {deploy:current.id,base,latest};
  }
}
export async function recheck(workers) {
  for (const {pin,transport,state} of workers) {
    assert.deepEqual(await transport.snapshot(),state,pin.name+' changed during release');
  }
}

import {readFileSync} from 'node:fs';
import {jobBoardCandidateReview} from '../admin-worker/src/job-board-candidate-review.js';
import {applicantMatchingScript} from '../admin-worker/src/applicant-matching-page.js';
const source = path=>readFileSync(path,'utf8');
const plain = path=>source(path).replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const html = jobBoardCandidateReview();
assert.ok(html.includes('data-test-channel') && html.includes(applicantMatchingScript));
function once(s,a,b) {
  assert.equal(s.split(a).length,2,'expected exactly one '+a.slice(0,55));
  return s.replace(a,()=>b);
}
function span(s,a,b,value) {
  const i=s.indexOf(a),j=s.indexOf(b,i+a.length);
  assert.ok(i>=0&&j>i&&i===s.lastIndexOf(a));
  return s.slice(0,i)+value+s.slice(j);
}
function patch(name,s){
  if(name==='partner-shortlist-worker'){
    const file=source('partner-shortlist-worker/src/curated-presentation.js');
    const start=file.indexOf('async function measuredProjection('),end=file.indexOf('function projection(value, participant) {');
    assert.ok(start>=0&&end>start);
    assert.equal(s.split('...projection(').length,10);
    return once(s.replaceAll('...projection(','...await measuredProjection(env, h, '),'function projection(value, participant) {',file.slice(start,end)+'function projection(value, participant) {');
  }
  const panel='function jobBoardCandidateReview(){return '+JSON.stringify(html)+';}\n';
  if(name==='immigrate-worker')return span(s,'function jobBoardCandidateReview(){','// src/internal-pages.ts',panel);
  if(name==='events-worker'){
    const marker='var model_eta_wrapper_default = {\n  async fetch(request, env, ctx) {\n    const url = new URL(request.url);\n    const path = normalizePath2(url.pathname);';
    assert.ok(s.includes('function requireAdminServiceAuth('));
    return once(s,marker,marker+'\n    if(path==="/__internal/model/job-board/line"){\n'+plain('events-worker/src/job-board-model-line.js')+'\nreturn handleJobBoardModelLine(request,env,requireAdminServiceAuth);\n}\n');
  }
  assert.equal(name,'admin-worker');
  const publish=source('admin-worker/src/job-board-owner-publish.js');
  assert.ok(publish.includes('const channelReply ='));
  s=once(s,'(OWNER_REVIEW_PATH.test(path) || SCREENING_PATH.test(path))','(path === ADMIN_BROADCAST_READ_PREFIX + "/channel-check" || OWNER_REVIEW_PATH.test(path) || SCREENING_PATH.test(path))');
  const match='const match = OWNER_REVIEW_PATH.exec(url.pathname);';
  s=once(s,match,'if(suffix==="/channel-check"){\nconst clean = value=>String(value??"").trim();\n'+publish.slice(publish.indexOf('const channelReply =')).replace(/^export /gm,'')+'\nreturn runChannelCheck(request,env,actor);\n}\n'+match);
  const bridge=source('admin-worker/src/job-board-telegram-bridge.js');
  const tail=bridge.slice(bridge.indexOf('const notifyTeam ='),bridge.lastIndexOf('} catch')).replace(/\bresult\b/g,'result4').replace('return json(','return json12(');
  assert.ok(tail.includes('application_ref:result4.application_ref'));
  s=once(s,'return json12({ ok: true, state: result4.state, telegram_verified: true, newly_verified: result4.newly_verified === true });',tail);
  const aliases='const F=PUBLIC_MODEL_REVIEW_FIELDS, A=PUBLIC_MODEL_ASSET_FIELDS;';
  s=span(s,aliases,'return {JOB_BOARD_CURATED_ADMISSION_PATH,',aliases+'\n'+plain('admin-worker/src/job-board-curated-admission.js')+'\n');
  s=span(s,'var applicantMatchingScript = "', '\n','var applicantMatchingScript = '+JSON.stringify(applicantMatchingScript)+';');
  return span(s,'function jobBoardCandidateReview() {','__name(jobBoardCandidateReview,',panel);
}

const pins=[{"name":"partner-shortlist-worker","base":"98371129-7af0-4278-be1d-d9b0bb47854a","deploy":"35015386-0770-4319-a45d-472ab392b9cd","entry":"worker.js","hash":"3341b4a3a9380c8b49760bdef13a28e6074416c33aeee7ce8afc38768bc208fe","latest":"98371129-7af0-4278-be1d-d9b0bb47854a","count":5},
  {
    "name": "public-access-worker",
    "base": "f2e07ac4-e2cd-4348-8649-944b58e802ef",
    "deploy": "43f296ef-c141-4ad2-a13b-1e6ec28ac81c",
    "entry": "index.js",
    "hash": "c4e5d3c1e36af14867b9dc8937794c6af8e3c0db5518314cfe25a59d96a31c29",
    "count": 12,
    "latest": "f2e07ac4-e2cd-4348-8649-944b58e802ef"
  },
  {
    "name": "events-worker",
    "base": "88e741df-15bd-40ba-a4ce-f88a2735822b",
    "deploy": "d9617e88-3f2f-4698-a3e5-3853fd197e06",
    "entry": "model-eta-wrapper.js",
    "hash": "d517c7ef259f17f66d1cb991a8cfd69748f08228540ea057b08adc3662cec8ee",
    "count": 35,
    "latest": "88e741df-15bd-40ba-a4ce-f88a2735822b"
  },
  {
    "name": "telegram-worker",
    "base": "86e16840-93fe-4e34-97c9-b2bab22fca99",
    "deploy": "bf2f2ea1-88f5-4c56-a57e-f33e8997e356",
    "entry": "access-runtime.js",
    "hash": "bc5d05ad77e1fb5b43fc4b0f14d729b09cc926dadd754fa3c742e0d33858886e",
    "count": 68,
    "latest": "86e16840-93fe-4e34-97c9-b2bab22fca99"
  },
  {
    "name": "admin-worker",
    "base": "8a997018-04d7-40e0-8b05-95dc44d52d80",
    "deploy": "c7e7b9b1-5058-4f3c-a79a-ab5d0f3734d4",
    "entry": "worker.js",
    "hash": "c6ec4b2b8180456653d8fd3c1785472f1b43211db6bdb9c5370d3dce0448912b",
    "count": 153,
    "latest": "8a997018-04d7-40e0-8b05-95dc44d52d80"
  },
  {
    "name": "immigrate-worker",
    "base": "543ca980-687b-4843-92a8-00808f6a75fc",
    "deploy": "d0a04146-3e75-49de-b266-a11be3c55443",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "e5099e6b18e56edeb7cc3f6eb94d86408a6dd1f68f2a8b928ca2361e89bf3f82",
    "count": 36,
    "latest": "543ca980-687b-4843-92a8-00808f6a75fc"
  }
];
const telegram=[["access-runtime.js","application/javascript+module","bc5d05ad77e1fb5b43fc4b0f14d729b09cc926dadd754fa3c742e0d33858886e"],["job-board-telegram-contact.js","application/javascript+module","78999c72ea990bedc0f53e69d3a396d8a79f5102b8c4f79def7b6e74a46c2408"],["verified-membership-caption-edit.mjs","application/javascript+module","a7add52f5f03c9667683abcad0f0f3655043435a4eeb650ab75f7a10349f1db9"],["access-runtime.js.map","application/source-map","bb203a73f2c8503a460ccba07f9ff48c05d35bf75dcb45580e8d3e66f912b224"]];
const contact='job-board-telegram-contact.js';
async function modules(pin,transport,id,expected){
  const result=await transport.api('/versions/'+id+'?include=modules,sourcemaps');
  assert.equal(result.id,id);
  if(pin.name!=='telegram-worker'){
    const bytes=decodeVersionModule(result,id,pin.entry);
    assert.equal(digest(bytes),expected||pin.hash);
    return [[pin.entry,'application/javascript+module',bytes]];
  }
  assert.equal(result.modules.length,telegram.length);
  return telegram.map(([file,type,hash])=>{
    const m=result.modules.find(item=>item.name===file);
    assert.equal(m.content_type,type);
    const bytes=Buffer.from(m.content_base64,'base64');
    assert.equal(digest(bytes),file===contact&&expected?expected:hash);
    return [file,type,bytes];
  });
}
function prepareMetadata(version,name,pin,sha){

    const copy = structuredClone(version);
    const assets = copy.resources.script_runtime.assets;
    if (assets) {
      assert.equal(name,'immigrate-worker');
      assert.ok(copy.resources.bindings.some(b=>b.name==='ASSETS'&&b.type==='assets'));
      delete copy.resources.script_runtime.assets;
    }
    const metadata = {...uploadMetadata(copy,sha),main_module:pin.entry,...(assets?{keep_assets:true}:{})};
    metadata.annotations['workers/message'] =  'Job Board #3664'+'; baseline='+pin.base;

    return metadata;
}
async function deploy(){
  await approve();
  const workers=[],jobs=[],receipts=[];
  const save=()=>writeFileSync(join(process.env.RUNNER_TEMP,'job-board-notifications-receipt.json'),JSON.stringify({sha,receipts},null,2),{mode:0o600});
  for(const name of [PUBLIC,...TARGETS]){
    const pin=pins.find(p=>p.name===name),transport=client(pin),state=await transport.snapshot();
    assert.deepEqual(state,{base:pin.base,deploy:pin.deploy,latest:pin.latest},name+' baseline changed');
    const version=await transport.api('/versions/'+pin.base);
    assert.equal(version.id,pin.base);
    assert.equal(version.resources.bindings.length,pin.count);
    const files=await modules(pin,transport,pin.base);
    workers.push({pin,transport,state});
    if(name===PUBLIC)continue;
    const target=name==='telegram-worker'?files.find(f=>f[0]===contact):files[0];
    const code=name==='telegram-worker'?source('telegram-worker/src/'+contact):patch(name,target[2].toString('utf8'));
    assert.notEqual(digest(target[2]),digest(code));
    target[2]=Buffer.from(code);
    const receipt={...pin,candidate:digest(code)};
    receipts.push(receipt);
    execFileSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
    const metadata = prepareMetadata(version,name,pin,sha);
    jobs.push({pin,transport,state,version,files,metadata,receipt});
  }
  save();
  await approve();
  await recheck(workers);
  // No traffic moves until every staged module and binding inventory matches.
  for (const {pin,transport,state,version,files,metadata,receipt} of jobs) {
    await recheck(workers);
    const form = new FormData();
    form.set('metadata', JSON.stringify(metadata));
    for(const [file,type,bytes] of files)form.set(file,new Blob([bytes],{type}),file);
    const {id} = await transport.api('/versions?bindings_inherit=strict',form);
    assert.match(id,/^[a-f0-9-]{36}$/);
    state.latest=id;
    receipt.uploaded=id;
    save();
    const uploaded = await transport.api('/versions/'+id);
    assert.equal(uploaded.id,id);
    assert.ok(isDeepStrictEqual(versionConfiguration(uploaded),versionConfiguration(version)),pin.name+' configuration drift');
    await modules(pin,transport,id,receipt.candidate);
  }
  for (const {pin,transport,state,receipt} of jobs) {
    await approve();
    await recheck(workers);
    const response = await transport.api('/deployments',JSON.stringify({strategy:'percentage',versions:[{version_id:receipt.uploaded,percentage:100}]}));
    state.deploy=response.id;
    state.base=receipt.uploaded;
    receipt.deployment=response.id;
    save();
    assert.deepEqual(await transport.snapshot(),state,pin.name+' promotion failed');
    await modules(pin,transport,receipt.uploaded,receipt.candidate);
    console.log(pin.name+' verified '+receipt.uploaded);
  }
  await recheck(workers);
  return receipts;
}

if(process.argv[2]==='--execute-approved')await deploy();
else if(process.argv[2]==='--test-bundle'){
for (const p of pins.slice(1)) {
    const metadata=prepareMetadata({resources:{script:{},script_runtime:{compatibility_date:"2026-01-01"},bindings:[{type:"secret_text",name:"FIXTURE"}]}},p.name,p,"a".repeat(40));
    assert.equal(metadata.main_module,p.entry);
    assert.deepEqual(metadata.bindings,[{name:"FIXTURE",type:"inherit"}]);
    assert.equal(metadata.annotations["workers/commit_sha"],"a".repeat(40));
  }
  assert.equal(pins.length,6);assert.equal(telegram.length,4);assert.ok(source('telegram-worker/src/'+contact).includes('team_notified'));
for(const path of ['admin-worker/src/job-board-curated-admission.js','events-worker/src/job-board-model-line.js'])execFileSync(process.execPath,['--input-type=module','--check'],{input:plain(path)});
}
export {patch};
