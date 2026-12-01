import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
export const sha = b => createHash('sha256').update(b).digest('hex');
const read = name => readFileSync(new URL(name, import.meta.url));
const worker = 'member-dashboard-chat-worker';
const workerId = '0879743e79f14eb1999a93cabe328397';
const root = '/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
export const pins = JSON.parse(read('release-pins.json'));
const deltaBytes = read('delta-manifest.json');
export const delta = JSON.parse(deltaBytes);
export const paths = {
  deployments: root+'/scripts/'+worker+'/deployments',
  settings: root+'/scripts/'+worker+'/settings',
  version: root+'/scripts/'+worker+'/versions/'+pins.baseline.version_id,
  artifact: root+'/workers/'+workerId+'/versions/'+pins.baseline.version_id+'?include=modules,sourcemaps',
};
export const companions = {
  ...delta.unchanged_local_companion_sha256,
  // The local smoke used a different member-home fixture; use immutable live bytes.
  'member-home.mjs':'eb9223799e4838724b25b0d776008e4122da24808a16c38aea32d9df1b600f80',
  'liff-home-return-shell.mjs':'40951067baf8917a78f49af73c2a3de6d3f9385b30f3324787fb2157f2cae099',
  'my-mmd-home-return.mjs':'05bda032c60ad61b4979fa935cb60eecd8e1c8caad74abd08030e5ecfc4aeb32',
  'guide-notification-entry.js.map':'826f6f7dd308a91e0afdba9ce58d9820ccc5532b8c9f509a68cdf1a05235475a',
};
const stable = x => Array.isArray(x) ? x.map(stable) : x && typeof x==='object' ?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])) : x;
const canon = x => JSON.stringify(stable(x));
export function configDigest(s) {
  return sha(canon({bindings:s.bindings.map(b=>b.type==='secret_text'?{type:b.type,name:b.name}:b)
    .sort((a,b)=>a.name.localeCompare(b.name)),compatibility_date:s.compatibility_date,
    compatibility_flags:s.compatibility_flags??[],usage_model:s.usage_model,placement:s.placement??null,
    observability:s.observability??null,logpush:s.logpush??null,tail_consumers:s.tail_consumers??[]}));
}
export function validatePins() {
  assert.equal(pins.pull_request,3318);
  assert.equal(pins.worker,worker);
  assert.equal(sha(read('release-pins.json')),'c1e3c1c5ada5b9878d9d6f70bc2a9ebcd57a2734c8bcb459087e3d63542232ef');
  assert.equal(sha(deltaBytes),pins.candidate.manifest_sha256);
  assert.equal(delta.source_merge_sha,pins.source_merge_sha);
  assert.equal(delta.baseline_version,pins.baseline.version_id);
  assert.equal(delta.baseline_sha256,pins.baseline.entry_sha256);
  assert.equal(delta.candidate_sha256,pins.candidate.entry_sha256);
  assert.equal(delta.module,pins.candidate.entry);
  assert.equal(delta.patches.length,6);
}
export function build(entry) {
  assert.equal(sha(entry),pins.baseline.entry_sha256);
  let s=entry.toString('utf8');
  assert.ok(Buffer.from(s).equals(entry));
  for(const q of delta.patches) {
    assert.equal(sha(q.before),q.before_sha256);
    assert.equal(sha(q.after),q.after_sha256);
    assert.equal(s.split(q.before).length,2,q.id);
    assert.equal(s.slice(q.offset,q.offset+q.before.length),q.before,q.id);
    s=s.slice(0,q.offset)+q.after+s.slice(q.offset+q.before.length);
  }
  assert.equal(sha(s),pins.candidate.entry_sha256);
  let reversed=s;
  for(const q of delta.patches.toReversed()) {
    assert.equal(reversed.slice(q.offset,q.offset+q.after.length),q.after,q.id);
    reversed=reversed.slice(0,q.offset)+q.before+reversed.slice(q.offset+q.after.length);
  }
  assert.ok(Buffer.from(reversed).equals(entry));
  return Buffer.from(s);
}
export function validateBundle(a) {
  assert.equal(a.id,pins.baseline.version_id);
  assert.equal(a.main_module,pins.candidate.entry);
  const names=[pins.candidate.entry,...Object.keys(companions)].sort();
  assert.equal(names.length,13);
  assert.deepEqual(a.modules.map(x=>x.name).sort(),names,'module or source map drift');
  for(const m of a.modules) {
    assert.ok(typeof m.content_base64==='string'&&m.content_base64.length>0,'missing module bytes');
    assert.equal(sha(Buffer.from(m.content_base64,'base64')),companions[m.name]??pins.baseline.entry_sha256,'module byte drift: '+m.name);
  }
  return build(Buffer.from(a.modules.find(x=>x.name===pins.candidate.entry).content_base64,'base64'));
}
export function transport(token, request=fetch) {
  assert.ok(token,'readback credential unavailable');
  return async path => {
    assert.ok(Object.values(paths).includes(path),'outside pinned read-only scope');
    const r=await request('https://api.cloudflare.com/client/v4'+path,{method:'GET',redirect:'error',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(45000)});
    assert.ok(r.ok,'Cloudflare readback failed');
    const v=await r.json(); assert.equal(v.success,true,'Cloudflare rejected readback'); return v.result;
  };
}
function checkDeployment(r) {
  const d=r.deployments?.[0];
  assert.equal(d?.id,pins.baseline.deployment_id,'deployment drift');
  assert.deepEqual(d.versions,[{version_id:pins.baseline.version_id,percentage:100}],'traffic drift');
}
export function verifyConfig(v,s) {
  assert.equal(v.id,pins.baseline.version_id);
  assert.ok(canon(v.resources.bindings)===canon(s.bindings),'version and live binding parity failed');
  assert.equal(s.bindings.length,pins.baseline_config.binding_count);
  assert.equal(configDigest(s),pins.baseline_config.settings_projection_sha256,'pinned configuration drift');
  for(const k of ['compatibility_date','compatibility_flags','usage_model']) assert.equal(canon(v.resources.script_runtime[k]??[]),canon(s[k]??[]),'runtime parity failed: '+k);
  for(const [name,text] of [['LINE_KENJI_MODEL_ENABLED','false'],['KENJI_OWNER_LINE_RULES_ENABLED','true'],['KENJI_OWNER_LINE_FAQ_ENABLED','false']]) {
    const rows=s.bindings.filter(b=>b.name===name);
    assert.equal(rows.length,1,'expected unique flag '+name);
    assert.ok(rows[0].type==='plain_text'&&rows[0].text===text,'unexpected flag '+name);
  }
}
export async function preflight({call,save,syntax,runSha,runId}) {
  const r={worker,source_sha:pins.source_merge_sha,baseline_version:pins.baseline.version_id,production_mutation:false,release_ready:false};
  const stage=phase=>{r.phase=phase;save({...r});};
  stage('start');
  validatePins();
  stage('verify-baseline-and-config');
  checkDeployment(await call(paths.deployments));
  verifyConfig(await call(paths.version),await call(paths.settings));
  Object.assign(r,{baseline_traffic:100,config_parity:true,model_off:true,owner_binding_flags_match:true});
  stage('verify-bundle-and-delta');
  syntax(validateBundle(await call(paths.artifact)));
  checkDeployment(await call(paths.deployments));
  r.exact_candidate_sha256=pins.candidate.entry_sha256;
  r.full_bundle_modules_verified=13;
  const {readOwnerState}=await import('./owner-readback.mjs');
  const owner=await readOwnerState({context:{worker,baseline_version:pins.baseline.version_id,
    candidate_sha256:pins.candidate.entry_sha256,source_merge_sha:pins.source_merge_sha,
    repository:'MMD-Prive/mmd-workers',workflow_sha:runSha,run_id:runId}});
  r.owner_overlay_runtime_verified=owner.verified;
  r.kill_switch_runtime_verified=owner.verified;
  r.owner_readback=owner;
  if (!owner.verified) { stage('blocked-owner-runtime-readback'); return r; }
  checkDeployment(await call(paths.deployments));
  verifyConfig(await call(paths.version),await call(paths.settings));
  r.release_ready=true;
  stage('readonly-preflight-complete');
  return r;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const env=process.env, file=join(env.RUNNER_TEMP||'.','kenji-3318-preflight.json');
  const save=r=>writeFileSync(file,JSON.stringify(r,null,2)+'\n',{mode:0o600});
  save({worker,phase:'preflight-started',production_mutation:false,release_ready:false});
  try {
    assert.equal(env.GITHUB_REPOSITORY,'MMD-Prive/mmd-workers');
    assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch');
    assert.equal(env.GITHUB_REF,'refs/heads/main');
    assert.equal(env.GITHUB_ACTOR,'mmdprive');
    assert.equal(env.GITHUB_RUN_ATTEMPT,'1');
    const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
    assert.equal(git('rev-parse','HEAD'),env.GITHUB_SHA);
    assert.equal(git('merge-base',pins.source_merge_sha,'HEAD'),pins.source_merge_sha);
    for(const [name,oid] of Object.entries(pins.source_blobs_git_sha1)) assert.equal(git('rev-parse',pins.source_merge_sha+':'+name),oid);
    const syntax=b=>execFileSync(process.execPath,['--input-type=module','--check'],{input:b,stdio:['pipe','ignore','ignore']});
    const r=await preflight({call:transport(env.CLOUDFLARE_API_TOKEN),save,syntax,runSha:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID});
    assert.equal(r.release_ready,true,'Owner runtime readback required; do not release');
  } catch {
    console.error('Kenji #3318 preflight stopped; inspect sanitized receipt. No production change or retry.');
    process.exitCode=1;
  }
}
