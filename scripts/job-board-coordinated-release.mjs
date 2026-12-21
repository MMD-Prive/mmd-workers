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
const TARGETS = ['partner-shortlist-worker', 'admin-worker', 'immigrate-worker'];
const SHA256 = /^[a-f0-9]{64}$/;

export function validatePlan(pins) {
  assert.deepEqual(pins.map(p => p.name).sort(), [PUBLIC, ...TARGETS].sort(), 'unexpected worker set');
  for (const pin of pins) {
    assert.match(pin.hash, SHA256);
    assert.match(pin.expected, SHA256);
    assert.ok(Number.isInteger(pin.count) && pin.count > 0);
    if (pin.readOnly === true) assert.equal(pin.hash, pin.expected, 'read-only worker must retain the exact digest');
    else if (pin.name !== PUBLIC) assert.notEqual(pin.hash, pin.expected);
  }
}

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
  const moduleFor = async id => decodeVersionModule(await api('/versions/'+id+'?include=modules,sourcemaps'),id,entry);
  async function snapshot() {
    const current = (await api('/deployments')).deployments[0];
    const base = activeVersion(current);
    const latest = (await api('/versions')).items[0].id;
    return {deploy:current.id,base,latest};
  }
  return {api,moduleFor,snapshot};
}

// Public Access is owned exclusively by its push workflow. Its deployment IDs
// are assigned AFTER merge. Bind them once to the reviewed Wrangler module
// digest and unchanged configuration, then freeze that snapshot for this run.
export async function planWorker(pin, transport) {
  const {api,moduleFor,snapshot} = transport;
  const {name,base,deploy,latest,hash,count,expected} = pin;
  const state = await snapshot();
  const baseline = {deploy,base,latest};
  const isBaseline = isDeepStrictEqual(state,baseline);
  const version = await api('/versions/'+base);
  assert.equal(version.id,base);
  assert.equal(version.resources.bindings.length,count,name+' baseline binding count');
  const original = await moduleFor(base);
  assert.equal(digest(original),hash,name+' reviewed baseline mismatch');

  if (name === PUBLIC || pin.readOnly === true || !isBaseline) {
    assert.equal(state.base,state.latest,name+' has a pending version; review required');
    const active = state.base === base ? version : await api('/versions/'+state.base);
    assert.equal(active.id,state.base);
    assert.ok(isDeepStrictEqual(versionConfiguration(active),versionConfiguration(version)),name+' configuration drift');
    const live = state.base === base ? original : await moduleFor(state.base);
    assert.equal(digest(live),expected,name+' is not running the reviewed build');
    return {state,existing:true};
  }
  return {state,existing:false,version,original};
}

export async function recheck(workers) {
  for (const {pin,transport,state} of workers) {
    assert.deepEqual(await transport.snapshot(),state,pin.name+' changed during release');
  }
}

export async function coordinate({pins,patch,message,authorize,connect,save,sourceSha}) {
  validatePlan(pins);
  await authorize();
  const workers = [];
  const receipts = [];
  const jobs = [];
  for (const name of [PUBLIC,...TARGETS]) {
    const pin = pins.find(p => p.name === name);
    const transport = connect(pin);
    const {state,existing,version,original} = await planWorker(pin,transport);
    const receipt = {...pin,observed:{...state},verified_existing:existing,candidate:pin.expected};
    receipts.push(receipt);
    workers.push({pin,transport,state});
    if (existing) continue;
    assert.ok(TARGETS.includes(name),'read-only worker');
    const code = patch(name,original.toString('utf8'));
    assert.equal(digest(code),pin.expected,name+' differs from tested Job Board candidate');
    execFileSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
    const copy = structuredClone(version);
    const assets = copy.resources.script_runtime.assets;
    if (assets) {
      assert.equal(name,'immigrate-worker');
      assert.ok(copy.resources.bindings.some(b=>b.name==='ASSETS'&&b.type==='assets'));
      delete copy.resources.script_runtime.assets;
    }
    const metadata = {...uploadMetadata(copy,sourceSha),main_module:pin.entry,...(assets?{keep_assets:true}:{})};
    metadata.annotations['workers/message'] = message+'; baseline='+pin.base;
    jobs.push({pin,transport,state,version,code,metadata,receipt});
  }
  save(receipts);
  await authorize();
  await recheck(workers);
  // No traffic moves until every staged module and binding inventory matches.
  for (const {pin,transport,state,version,code,metadata,receipt} of jobs) {
    await recheck(workers);
    const form = new FormData();
    form.set('metadata', JSON.stringify(metadata));
    form.set(pin.entry,new Blob([code],{type:'application/javascript+module'}),pin.entry);
    const {id} = await transport.api('/versions?bindings_inherit=strict',form);
    assert.match(id,/^[a-f0-9-]{36}$/);
    state.latest=id;
    receipt.uploaded=id;
    save(receipts);
    const uploaded = await transport.api('/versions/'+id);
    assert.equal(uploaded.id,id);
    assert.ok(isDeepStrictEqual(versionConfiguration(uploaded),versionConfiguration(version)),pin.name+' configuration drift');
    assert.equal(digest(await transport.moduleFor(id)),receipt.candidate);
  }
  for (const {pin,transport,state,receipt} of jobs) {
    await authorize();
    await recheck(workers);
    const response = await transport.api('/deployments',JSON.stringify({strategy:'percentage',versions:[{version_id:receipt.uploaded,percentage:100}]}));
    state.deploy=response.id;
    state.base=receipt.uploaded;
    receipt.deployment=response.id;
    save(receipts);
    assert.deepEqual(await transport.snapshot(),state,pin.name+' promotion failed');
    assert.equal(digest(await transport.moduleFor(receipt.uploaded)),receipt.candidate);
    console.log(pin.name+' verified '+receipt.uploaded);
  }
  await recheck(workers);
  return receipts;
}

export async function release({pins,patch,message,receiptName}) {
  const save = receipts => writeFileSync(join(process.env.RUNNER_TEMP,receiptName),JSON.stringify({sha,receipts},null,2),{mode:0o600});
  await coordinate({pins,patch,message,authorize:approve,connect:client,save,sourceSha:sha});
}
