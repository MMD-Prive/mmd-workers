import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ROOT, combinedCandidateId, createTransport, promote, validateCandidate } from './kenji-code-only-promote.mjs';
import { paths, pins } from './kenji-3322-upload.mjs';
import { deployRequired } from './kenji-pause-release-scope.mjs';
const baselineId = '11111111-1111-1111-1111-111111111111';
const candidateId = '22222222-2222-2222-2222-222222222222';
const sha = 'a'.repeat(40);
const version = () => ({ annotations: { 'workers/commit_sha': sha }, resources: {
  script: {}, script_runtime: { compatibility_date: '2026-07-02' }, bindings: [
    ...['LINE_AUTO_REPLY_ENABLED', 'LINE_KENJI_MODEL_ENABLED', 'KENJI_LINE_CONTEXTUAL_SHADOW_ENABLED'].map(name => ({ name, type: 'plain_text', text: 'false' })),
    { name: 'LINE_MEMBER_REPLY_SNAPSHOT_ENABLED', type: 'plain_text', text: 'false' },
    { name: 'SECRET_FIXTURE', type: 'secret_text' },
    { name: 'ADMIN_WORKER', type: 'service', service: 'admin-worker' },
  ],
} });
test('matching configuration and owner-approved source accepted', () => validateCandidate(version(), version(), sha));
test('protected Per AI upload tag and message bind the exact reviewed source', () => {
  const candidate = version();
  candidate.annotations = {
    'workers/message': `Per AI Support source-sha=${sha}`,
    'workers/tag': `per-support-${sha.slice(0, 12)}`,
  };
  validateCandidate(version(), candidate, sha);
  candidate.annotations['workers/tag'] = 'unrelated';
  assert.throws(() => validateCandidate(version(), candidate, sha));
  candidate.annotations['workers/tag'] = `per-support-${sha.slice(0, 12)}`;
  candidate.annotations['workers/commit_sha'] = 'b'.repeat(40);
  assert.throws(() => validateCandidate(version(), candidate, sha));
});
test('ON flags, binding drift and source mismatch block promotion', () => {
  for (let index = 0; index < 3; index++) {
    const candidate = version(); candidate.resources.bindings[index].text = 'true';
    assert.throws(() => validateCandidate(version(), candidate, sha));
  }
  const drift = version(); drift.resources.bindings.pop();
  assert.throws(() => validateCandidate(version(), drift, sha));
  assert.throws(() => validateCandidate(version(), version(), 'b'.repeat(40)));
});
test('snapshot activation permits exactly one flag and keeps general auto-reply paused', () => {
  const candidate = version();
  candidate.resources.bindings.find(item => item.name === 'LINE_MEMBER_REPLY_SNAPSHOT_ENABLED').text = 'true';
  validateCandidate(version(), candidate, sha, true);
  assert.throws(() => validateCandidate(version(), candidate, sha));
  candidate.resources.bindings.find(item => item.name === 'LINE_KENJI_MODEL_ENABLED').text = 'true';
  assert.throws(() => validateCandidate(version(), candidate, sha, true));
});
test('snapshot activation accepts an absent OFF baseline and no other configuration delta', () => {
  const baseline = version();
  baseline.resources.bindings = baseline.resources.bindings.filter(item => item.name !== 'LINE_MEMBER_REPLY_SNAPSHOT_ENABLED');
  const candidate = version();
  candidate.resources.bindings.find(item => item.name === 'LINE_MEMBER_REPLY_SNAPSHOT_ENABLED').text = 'true';
  validateCandidate(baseline, candidate, sha, true);
  assert.throws(() => validateCandidate(baseline, candidate, sha));
  candidate.resources.bindings.find(item => item.name === 'ADMIN_WORKER').service = 'other-worker';
  assert.throws(() => validateCandidate(baseline, candidate, sha, true));
});
test('owner-approved LINE auto-reply activation changes only that flag', () => {
  const candidate = version();
  candidate.resources.bindings.find(item => item.name === 'LINE_AUTO_REPLY_ENABLED').text = 'true';
  validateCandidate(version(), candidate, sha, false, true);
  assert.throws(() => validateCandidate(version(), candidate, sha));
  assert.throws(() => validateCandidate(version(), candidate, sha, true, true));
  candidate.resources.bindings.find(item => item.name === 'ADMIN_WORKER').service = 'other-worker';
  assert.throws(() => validateCandidate(version(), candidate, sha, false, true));
});
test('transport rejects routes, secrets, uploads and other Workers before any request', async () => {
  let calls = 0;
  const call = createTransport('fixture', async () => { calls++; });
  for (const [path, method] of [[ROOT + '/secrets', 'PUT'], [ROOT + '/versions', 'POST'], ['/zones/fixture/workers/routes', 'POST'], [ROOT.replace('member-dashboard-chat-worker', 'admin-worker') + '/deployments', 'POST']]) {
    await assert.rejects(call(path, method));
  }
  assert.equal(calls, 0);
});
test('one Worker promotion and readback; no retries or side effects', async () => {
  const calls = []; let promoted = false;
  const call = async (path, method = 'GET') => {
    calls.push([path, method]);
    if (method === 'POST') { promoted = true; return { id: 'new-deployment' }; }
    if (path.endsWith('/deployments')) return { deployments: [{ id: promoted ? 'new-deployment' : 'old-deployment', versions: [{ version_id: promoted ? candidateId : baselineId, percentage: 100 }] }] };
    return version();
  };
  const result = await promote({ call, baselineId, candidateId, sourceSha: sha });
  assert.equal(result.version, candidateId);
  assert.deepEqual(calls.filter(([, method]) => method === 'POST'), [[ROOT + '/deployments', 'POST']]);
});
test('baseline or config drift causes zero writes', async () => {
  let writes = 0;
  const call = async (path, method = 'GET') => {
    if (method !== 'GET') writes++;
    if (path.endsWith('/deployments')) return { deployments: [{ id: 'drift', versions: [{ version_id: candidateId, percentage: 100 }] }] };
    return version();
  };
  await assert.rejects(promote({ call, baselineId, candidateId, sourceSha: sha }));
  assert.equal(writes, 0);
});
test('ambiguous promotion failure is not retried', async () => {
  let writes = 0;
  const call = async (path, method = 'GET') => {
    if (method !== 'GET') { writes++; throw new Error('unknown write outcome'); }
    if (path.endsWith('/deployments')) return { deployments: [{ id: 'baseline', versions: [{ version_id: baselineId, percentage: 100 }] }] };
    return version();
  };
  await assert.rejects(promote({ call, baselineId, candidateId, sourceSha: sha }));
  assert.equal(writes, 1);
});
test('combined promote-only requires exact modules, canonical map, config and fresh inactive v5', async () => {
  const saved = { ...pins };
  const sidecar = pins.module + '.map';
  const map = {version:3,file:pins.module,sources:['baseline.js'],sourcesContent:['ไทย'],names:[],mappings:'AAAA'};
  const rawMap = JSON.stringify(map);
  const entry = 'export default 1;', companion = 'export const flag = false;';
  const digest = x => createHash('sha256').update(x).digest('hex');
  const canonical = x => JSON.stringify(x, (_, v) => v && !Array.isArray(v) && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  const fixture = () => {
    const b = { ...version(), id: pins.baseline_version };
    for (const [name,text] of Object.entries(pins.expected_flags)) {
      const existing = b.resources.bindings.find(x => x.name === name);
      if (existing) existing.text = text;
      else b.resources.bindings.push({name,type:'plain_text',text});
    }
    const c = structuredClone(b);
    c.id = combinedCandidateId;
    c.annotations = {'workers/commit_sha': pins.source_merge_sha, 'workers/message': 'Kenji #3322 upload-only ' + digest(entry)};
    const settings = { bindings:b.resources.bindings, compatibility_date:b.resources.script_runtime.compatibility_date };
    const projection = {...settings,bindings:[...settings.bindings].sort((a,b)=>a.name.localeCompare(b.name)),
      compatibility_flags:[],placement:null,observability:null,logpush:null,tail_consumers:[]};
    pins.settings_projection_sha256 = digest(canonical(projection));
    const asModule = (name,text) => ({name,content_base64:Buffer.from(text).toString('base64')});
    const artifact = {id:combinedCandidateId,main_module:pins.module,modules:[
      asModule(pins.module,entry),asModule('companion.mjs',companion),asModule(sidecar,JSON.stringify(map,null,2)),
    ]};
    const control = {verified:true,enabled:false,version:5};
    return { b,c,settings,artifact,control,asModule };
  };
  Object.assign(pins,{release_ready:true,candidate_sha256:digest(entry),candidate_source_map:{sha256:digest(rawMap)},
    baseline_module_sha256:{[pins.module]:digest('old entry'),'companion.mjs':digest(companion),[sidecar]:digest('old map')}});
  const execute = async ({ alter = () => {}, error, flags = {} } = {}) => {
    const f = fixture();
    alter(f);
    const calls = [];
    let promoted = false, activeReads = 0;
    const run = promote({
      baselineId:pins.baseline_version,candidateId:combinedCandidateId,sourceSha:pins.source_merge_sha,
      ownerReadback:async()=>{calls.push('kill-switch');if(f.readError)throw f.readError;return f.control;},
      ...flags,
      call:async (path,method='GET',body)=>{
        calls.push(method+' '+path);
        if(method==='POST'){
          assert.equal(path,ROOT+'/deployments');
          assert.deepEqual(body,{strategy:'percentage',versions:[{version_id:combinedCandidateId,percentage:100}]});
          promoted=true;return {id:'new-deployment'};
        }
        if(path===ROOT+'/deployments'){
          activeReads++;
          return {deployments:[{id:promoted?'new-deployment':f.drift&&activeReads>1?'drift':pins.baseline_deployment,
            versions:[{version_id:promoted?combinedCandidateId:pins.baseline_version,percentage:100}]}]};
        }
        if(path===paths.version(pins.baseline_version))return f.b;
        if(path===paths.version(combinedCandidateId))return f.c;
        if(path===paths.settings)return f.settings;
        if(path===paths.artifact(combinedCandidateId))return f.artifact;
        if(path===paths.adminDeployment)return {deployments:[{versions:[{version_id:pins.kill_switch_readback.admin_version,percentage:100}]}]};
        if(path===paths.adminVersion)return {id:pins.kill_switch_readback.admin_version,resources:{bindings:[
          {name:'AIRTABLE_BASE_ID',type:'plain_text',text:'appsV1ILPRfIjkaYg'},
        ]}};
        assert.fail(path);
      },
    });
    const writes = () => calls.filter(x=>x.startsWith('POST '));
    if(error){
      await assert.rejects(run,error);
      assert.deepEqual(writes(),[]);
    }else{
      const result = await run;
      assert.equal(result.model,'OFF');
      assert.equal(result.exact_code_hash_verified,true);
      assert.equal(result.source_map_readback.raw_match,false);
      assert.equal(result.source_map_readback.expected_raw_sha256,digest(rawMap));
      assert.equal(result.source_map_readback.readback_raw_sha256,digest(JSON.stringify(map,null,2)));
      assert.equal(result.source_map_readback.readback_canonical_sha256,digest(rawMap));
      assert.deepEqual(result.kill_switch_before_promotion,f.control);
      assert.deepEqual(writes(),['POST '+ROOT+'/deployments']);
      assert.deepEqual(calls.slice(calls.indexOf('kill-switch'),calls.indexOf(writes()[0])),['kill-switch','GET '+ROOT+'/deployments']);
    }
  };
  try {
    await execute();
    await execute({alter:f=>{f.artifact.modules[0]=f.asModule(pins.module,entry+'\n');},error:/guide-notification-entry/});
    await execute({alter:f=>{f.artifact.modules[1]=f.asModule('companion.mjs',companion+'\n');},error:/companion\.mjs/});
    await execute({alter:f=>{f.artifact.modules[2]=f.asModule(sidecar,JSON.stringify({...map,mappings:'AAAC'}));},error:/canonical JSON drift/});
    await execute({alter:f=>{f.artifact.modules.push(f.artifact.modules[1]);},error:/Duplicate readback module/});
    await execute({alter:f=>{f.artifact.modules.pop();},error:/readback module set drift/});
    await execute({alter:f=>{f.settings={...f.settings,usage_model:'drift'};},error:/Expected values/});
    await execute({alter:f=>{f.c.resources.bindings.find(x=>x.name==='LINE_KENJI_MODEL_ENABLED').text='true';},error:/Configuration differs/});
    await execute({alter:f=>{f.control.enabled=true;},error:/Expected values/});
    await execute({alter:f=>{f.control.version=6;},error:/Expected values/});
    await execute({alter:f=>{f.readError=Error('kill-switch source unavailable');},error:/source unavailable/});
    await execute({alter:f=>{f.drift=true;},error:/Deployment drift before promotion/});
    await execute({flags:{snapshotActivation:true},error:/no activation flags/});
    await execute({flags:{ownerReadback:undefined},error:/Missing authenticated kill-switch reader/});
  } finally { Object.assign(pins,saved); }
});
test('Kenji context diff skips broad auto job but mixed runtime changes do not qualify', () => {
  const files = ['member-dashboard-chat-worker/src/kenji-context-followup.mjs', '.github/workflows/deploy-member-dashboard-chat-worker.yml', 'scripts/kenji-pause-release-scope.mjs', '.github/workflows/kenji-code-only-promote.yml'];
  assert.equal(deployRequired('push', files), false);
  assert.equal(deployRequired('push', [...files, 'mms-member-worker/src/index.js']), true);
});
test('manual-only protected workflow has no route sync, uploads, sibling deploy or message smoke', () => {
  const workflow = readFileSync(new URL('../.github/workflows/kenji-code-only-promote.yml', import.meta.url), 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /\n  (?:push|pull_request):|wrangler|route_sync|CLOUDFLARE_ROUTES_API_TOKEN|mms-member-worker|secret put|webhook/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /github.ref == 'refs\/heads\/main'/);
  assert.equal(workflow.match(/AIRTABLE_API_KEY:/g)?.length,1);
  assert.ok(workflow.includes("inputs.candidate_version == '"+combinedCandidateId+"' && secrets.AIRTABLE_API_KEY || ''"));
  assert.equal(deployRequired('push', [
    '.github/workflows/kenji-code-only-promote.yml',
    'scripts/kenji-code-only-promote.mjs',
    'scripts/kenji-code-only-promote.test.mjs',
  ]),false);
});
test('Per AI release uploads under protection and promotes only exact reviewed code', () => {
  const path = '.github/workflows/per-support-code-only-release.yml';
  const workflow = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  assert.equal(deployRequired('push', [
    'member-dashboard-chat-worker/src/kenji-seed-line-runtime.mjs',
    'member-dashboard-chat-worker/test/rich-menu-navigation-webhook.test.mjs',
    path,
    'scripts/kenji-code-only-promote.mjs',
    'scripts/kenji-code-only-promote.test.mjs',
    'scripts/kenji-pause-release-scope.mjs',
  ]), false);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /wrangler@4 versions upload --keep-vars/);
  assert.match(workflow, /node scripts\/kenji-code-only-promote\.mjs/);
  assert.doesNotMatch(workflow, /\n  (?:push|pull_request):|wrangler@4 deploy|route_sync|CLOUDFLARE_ROUTES_API_TOKEN|secret put|mms-member-worker/);
});

test('code-only release preserves an already approved ON auto-reply flag', () => {
  const baseline = version(); const candidate = version();
  for (const item of [baseline, candidate]) item.resources.bindings.find(x => x.name === 'LINE_AUTO_REPLY_ENABLED').text = 'true';
  validateCandidate(baseline, candidate, sha);
  candidate.resources.bindings.find(x => x.name === 'LINE_AUTO_REPLY_ENABLED').text = 'false';
  assert.throws(() => validateCandidate(baseline, candidate, sha));
});
