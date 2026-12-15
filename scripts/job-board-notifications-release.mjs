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
const TARGETS = ["events-worker","admin-worker","immigrate-worker"];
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
function section(s,start,end){
  const i=s.indexOf(start), j=s.indexOf(end,i+start.length);
  assert.ok(i>=0 && j>i && i===s.lastIndexOf(start),start);
  return s.slice(i,j);
}
function patch(name,s){
  assert.ok(TARGETS.includes(name));
  if(name==='events-worker'){
    const qa="  if (body.kind === 'qa') {";
    return once(s,qa,section(source('events-worker/src/job-board-model-line.js'),"  if (body.kind === 'invite_telegram') {",qa)+qa);
  }
  assert.ok(html.includes('noticeActions'));
  s=span(s,'function jobBoardCandidateReview(){return ','\n','function jobBoardCandidateReview(){return '+JSON.stringify(html)+';}');
  if(name==='immigrate-worker')return s;
  const publish=source('admin-worker/src/job-board-owner-publish.js');
  assert.ok(publish.includes('const channelReply ='));
  const route='path === ADMIN_BROADCAST_READ_PREFIX + "/channel-check"';
  s=once(s,route,route+' || path === ADMIN_BROADCAST_READ_PREFIX + "/candidate-notice"');
  s=span(s,'if(suffix==="/channel-check"){','const match = OWNER_REVIEW_PATH.exec(url.pathname);',
    'if(suffix==="/channel-check"||suffix==="/candidate-notice"){\nconst clean = value=>String(value??"").trim();\n'+
    publish.slice(publish.indexOf('const channelReply =')).replace(/^export /gm,'')+
    '\nreturn suffix==="/channel-check"?runChannelCheck(request,env,actor):candidateNotice(request,env,actor);\n}\n');
  const notice=section(source('admin-worker/src/job-board-telegram-bridge.js'),'const per =','return json({ ok: true, state: result.state')
    .replace(/\bresult\./g,'result4.').replace('TELEGRAM_ID.test(per)','/^[1-9][0-9]{4,19}$/.test(per)');
  const marker='return json12({ ok: true, state: result4.state, telegram_verified: true,';
  return once(s,marker,notice+marker);
}
const pins=[
  {
    "name": "events-worker",
    "base": "c6e13887-2f1f-4f8b-aabe-88dfd035e8a4",
    "deploy": "51af6c2b-3ec7-40b6-a177-b25509d53ade",
    "entry": "model-eta-wrapper.js",
    "hash": "6e899b9800a900e2def16d74d6464908d69ed25d4d66aeade00a7aebba9921f2",
    "latest": "c6e13887-2f1f-4f8b-aabe-88dfd035e8a4",
    "count": 35
  },
  {
    "name": "admin-worker",
    "base": "fc3a70f5-aa88-466e-b1a6-5afd10bdee6e",
    "deploy": "46acbfe4-0918-4504-ab3b-75ce6ae0b806",
    "entry": "worker.js",
    "hash": "a7d354ed7cf0a0e4ba8618080315c355715abaf75aadba164eb1f5fe935d2073",
    "latest": "fc3a70f5-aa88-466e-b1a6-5afd10bdee6e",
    "count": 153
  },
  {
    "name": "immigrate-worker",
    "base": "8ec5f8bf-f25b-4cfd-b468-6bcb740c24ea",
    "deploy": "1ef76f8d-47b1-4360-857b-a1502828dac2",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "33cfaac4ada5c773cdc9e072884d55b0baa28a6bf01acfa5f182d174c4ae2e96",
    "latest": "8ec5f8bf-f25b-4cfd-b468-6bcb740c24ea",
    "count": 36
  }
];
async function modules(pin,transport,id,expected){
  const result=await transport.api('/versions/'+id+'?include=modules,sourcemaps');
  assert.equal(result.id,id);
  const bytes=decodeVersionModule(result,id,pin.entry);
  assert.equal(digest(bytes),expected||pin.hash);
  return [[pin.entry,'application/javascript+module',bytes]];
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
    metadata.annotations['workers/message'] =  'Job Board individual notices'+'; baseline='+pin.base;

    return metadata;
}
async function deploy(){
  await approve();
  const workers=[],jobs=[],receipts=[];
  const save=()=>writeFileSync(join(process.env.RUNNER_TEMP,'job-board-notifications-receipt.json'),JSON.stringify({sha,receipts},null,2),{mode:0o600});
  // Public is built separately on main. Require live support before exposing the buttons.
  {
    const pin={name:PUBLIC,entry:'index.js'},transport=client(pin),state=await transport.snapshot();
    assert.equal(state.latest,state.base);
    const live=await transport.api('/versions/'+state.base+'?include=modules,sourcemaps');
    const code=decodeVersionModule(live,state.base,pin.entry).toString('utf8');
    for(const marker of ['invite_telegram','resend_final','selection_changed','recipient_conflict'])assert.ok(code.includes(marker),'public build missing '+marker);
    workers.push({pin,transport,state});
  }
  for(const name of TARGETS){
    const pin=pins.find(p=>p.name===name),transport=client(pin),state=await transport.snapshot();
    assert.deepEqual(state,{base:pin.base,deploy:pin.deploy,latest:pin.latest},name+' baseline changed');
    const version=await transport.api('/versions/'+pin.base);
    assert.equal(version.id,pin.base);
    assert.equal(version.resources.bindings.length,pin.count);
    const files=await modules(pin,transport,pin.base);
    workers.push({pin,transport,state});
    const target=files[0];
    const code=patch(name,target[2].toString('utf8'));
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
for (const p of pins) {
    const metadata=prepareMetadata({resources:{script:{},script_runtime:{compatibility_date:"2026-01-01"},bindings:[{type:"secret_text",name:"FIXTURE"}]}},p.name,p,"a".repeat(40));
    assert.equal(metadata.main_module,p.entry);
    assert.deepEqual(metadata.bindings,[{name:"FIXTURE",type:"inherit"}]);
    assert.equal(metadata.annotations["workers/commit_sha"],"a".repeat(40));
  }
  assert.deepEqual(pins.map(p=>p.name),TARGETS);
  const fixture=['function jobBoardCandidateReview(){return "";}','path === ADMIN_BROADCAST_READ_PREFIX + "/channel-check";',
    'if(suffix==="/channel-check"){','}','const match = OWNER_REVIEW_PATH.exec(url.pathname);',
    'return json12({ ok: true, state: result4.state, telegram_verified: true, });'].join('\n');
  for(const name of TARGETS){
    const code=patch(name,name==='events-worker'?"  if (body.kind === 'qa') {}":fixture);
    execFileSync(process.execPath,['--input-type=module','--check'],{input:'async function fixture(){\n'+code+'\n}'});
  }
for(const path of ['admin-worker/src/job-board-curated-admission.js','events-worker/src/job-board-model-line.js'])execFileSync(process.execPath,['--input-type=module','--check'],{input:plain(path)});
}
export {patch};
