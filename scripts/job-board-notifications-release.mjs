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
const publicMarkers=['job_application_line','invite_v1','application-line','line_invitation'];
const PUBLIC = 'public-access-worker';
const TARGETS = ["events-worker","admin-worker","model-dashboard-presentation-worker"];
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
const source = path=>readFileSync(path,'utf8');
function once(s,a,b) {
  assert.equal(s.split(a).length,2,'expected exactly one '+a.slice(0,55));
  return s.replace(a,()=>b);
}
function section(s,start,end){
  const i=s.indexOf(start), j=s.indexOf(end,i+start.length);
  assert.ok(i>=0 && j>i && i===s.lastIndexOf(start),start);
  return s.slice(i,j);
}
const ready='if (input?.operation === "job_board_telegram_ready"';
const operations='"job_board_model_contact", "job_board_telegram_ready"';
const resume='if (resolveJobBoardContextFromRequest(request) && hasModelSessionCookie(request))';
const exchange='    var exchange=await fetch';
const notice='  const notice = await template(body);';
const hashLine='  const hash = await digest(notice.key);';
function patch(name,s){
  assert.ok(TARGETS.includes(name));
  if(name==='events-worker'){
    const events=source('events-worker/src/job-board-model-line.js');
    s=once(s,notice,section(events,"  if (body?.kind === 'application_invite')",notice)+notice);
    return once(s,hashLine,section(events,'  return pushJobLine(token,to,notice);',hashLine)+hashLine);
  }
  if(name==='admin-worker'){
    const bridge=source('admin-worker/src/job-board-telegram-bridge.js');
    const block=section(bridge,'if (input?.operation === "job_application_line"',ready)
      .replace(/return json\(/g,'return json12(').replace('await readModel(','await readModel3(');
    assert.ok(s.includes('readModel: readModel3'));
    s=once(s,operations,operations+', "job_application_line"');
    return once(s,ready,block+ready);
  }
  const shell=source('model-dashboard-presentation-worker/src/model-liff-digital-shell.js');
  const entry=source('model-dashboard-presentation-worker/src/index.js');
  const send=section(shell,'    if(${JSON.stringify(jobBoard.source===',exchange);
  const route=section(entry,'if (resolveJobBoardContextFromRequest(request)?.source === "job_application_line")',resume);
  s=once(s,resume,route+resume);
  return once(s,exchange,send+exchange);
}
const pins=[
  {
    "name": "events-worker",
    "base": "56f6f6c8-efdf-4819-9d87-dab1f4deccf5",
    "deploy": "914990a4-35b8-419b-ae02-e48ded8ae6a9",
    "entry": "model-eta-wrapper.js",
    "hash": "dc8ba51e27314df0bbfd770d5e2cbfcd6b024fd3daf542155841d6b4a7807126",
    "latest": "56f6f6c8-efdf-4819-9d87-dab1f4deccf5",
    "count": 35
  },
  {
    "name": "admin-worker",
    "base": "5e76d184-616a-4bca-97f3-287a8e5fd35e",
    "deploy": "50b1f692-961e-442c-834f-1fef100d7918",
    "entry": "worker.js",
    "hash": "ffd4f859d3e0b80a8a7cc9bb51ace0e2736db5a1c49d7104ff65580b657e664b",
    "latest": "5e76d184-616a-4bca-97f3-287a8e5fd35e",
    "count": 153
  },
  {
    "name": "model-dashboard-presentation-worker",
    "base": "6052a123-9d95-478e-a64d-cfaef6f6096e",
    "deploy": "168548ea-7b11-439f-88c9-7bf612189534",
    "entry": "entry.mjs",
    "hash": "d0e0d312b87542ff9e0bdd9170559e165d818469d55e641e17f8203e2c129e13",
    "latest": "6052a123-9d95-478e-a64d-cfaef6f6096e",
    "count": 2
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
      assert.equal(name,'model-dashboard-presentation-worker');
      assert.ok(copy.resources.bindings.some(b=>b.name==='ASSETS'&&b.type==='assets'));
      delete copy.resources.script_runtime.assets;
    }
    const metadata = {...uploadMetadata(copy,sha),main_module:pin.entry,...(assets?{keep_assets:true}:{})};
    metadata.annotations['workers/message'] =  'Job Board LINE login'+'; baseline='+pin.base;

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
    for(const marker of publicMarkers)assert.ok(code.includes(marker),'public build missing '+marker);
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
  const publicSource=['public-job-board-v2','job-application-line','job-interest-short-form'].map(name=>source('public-access-worker/src/'+name+'.js')).join('\n');
  for(const marker of publicMarkers)assert.ok(publicSource.includes(marker),'public source missing '+marker);
  assert.deepEqual(pins.map(p=>p.name),TARGETS);
  const fixtures=[
    'async function send(){\n'+notice+'\n'+hashLine+'\n}',
    'async function bridge({readModel: readModel3}){const ops=['+operations+'];'+ready+'){} }',
    'const shell=`\n'+exchange+'("url");`;function run(){'+resume+'return 1;}'
  ];
  for(const [i,name] of TARGETS.entries()){
    const code=patch(name,fixtures[i]);
    execFileSync(process.execPath,['--input-type=module','--check'],{input:code});
    assert.throws(()=>patch(name,'missing'));
  }
  execFileSync(process.execPath,['--test','public-access-worker/test/job-application-line.test.mjs'],{stdio:'inherit'});
}
export {patch};
