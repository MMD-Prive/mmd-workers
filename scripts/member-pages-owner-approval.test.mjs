import './member-pages-nightline-artifact.test.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyOwnerApproval, environmentName, createSafePreflightDiagnostics} from './member-pages-owner-approval.mjs';
const sha='a'.repeat(40), user={login:'mmdprive',id:216427112};
function fixture() {
 const env={GITHUB_EVENT_NAME:'workflow_dispatch', GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'MMD-Prive/mmd-workers',GITHUB_REPOSITORY_ID:'1121397236',GITHUB_ACTOR:'mmdprive',GITHUB_ACTOR_ID:'216427112',GITHUB_TRIGGERING_ACTOR:'mmdprive',GITHUB_SHA:sha,APPROVED_SHA:sha,APPROVAL_REF:'owner approval',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',GH_TOKEN:'fixture'};
 const run={repository:{id:1121397236},event:'workflow_dispatch',head_branch:'main',head_sha:sha,path:'.github/workflows/deploy-member-pages-worker-code-only.yml',actor:{...user},triggering_actor:{...user},run_attempt:1};
 const p={name:environmentName,can_admins_bypass:false,protection_rules:[{type:'required_reviewers',prevent_self_review:false,reviewers:[{type:'User',reviewer:{...user}}]}],deployment_branch_policy:{protected_branches:false,custom_branch_policies:true}};
 const branches={total_count:1,branch_policies:[{name:'main',type:'branch'}]}, ref={object:{sha}};
 run.id=123; p.id=456;
 const history=[{state:'approved',user:{...user},environments:[{id:p.id,name:environmentName}]}];
 const requests=[];
 const request=async(url,options)=>{assert.equal(options.method,'GET');assert.equal(options.redirect,'error');requests.push(url);const body=url.endsWith('/approvals')?history:url.includes('/actions/runs/')?run:url.includes('/git/ref/')?ref:url.includes('/deployment-branch-policies')?branches:p;return {status:200,json:async()=>body};};
 return {env,run,p,branches,ref,history,requests,request};
}
test('execution requires the actual owner receipt for this first-attempt run',async()=>{const f=fixture();assert.equal((await verifyOwnerApproval(f.env,f.request)).environment,environmentName);assert.ok(f.requests.some(url=>url.endsWith('/actions/runs/123/approvals')));});
for(const [name,change] of Object.entries({
 'other actor':f=>f.env.GITHUB_ACTOR='ic111nm',
 'forged actor id':f=>f.env.GITHUB_ACTOR_ID='1',
 'other rerunner':f=>f.run.triggering_actor={login:'ic111nm',id:286945879},
 'wrong repo':f=>f.run.repository.id=1,
 'wrong workflow':f=>f.run.path='.github/workflows/other.yml',
 'wrong workflow ref':f=>f.run.path='.github/workflows/deploy-member-pages-worker-code-only.yml@dev',
 'malformed workflow suffix':f=>f.run.path='.github/workflows/deploy-member-pages-worker-code-only.yml@main@dev',
 'automatic event':f=>f.env.GITHUB_EVENT_NAME='push',
 'wrong branch':f=>f.env.GITHUB_REF='refs/heads/dev',
 'wrong approval SHA':f=>f.env.APPROVED_SHA='b'.repeat(40),
 'main drift':f=>f.ref.object.sha='b'.repeat(40),
 'stale run attempt':f=>f.run.run_attempt=2,
 'shared environment':f=>f.p.name='mmd-production-mutation',
 'admin bypass':f=>f.p.can_admins_bypass=true,
 'missing reviewers':f=>f.p.protection_rules=[],
 'additional reviewer':f=>f.p.protection_rules[0].reviewers.push({type:'User',reviewer:user}),
 'wrong reviewer':f=>f.p.protection_rules[0].reviewers[0].reviewer.id=1,
 'self approval disabled':f=>f.p.protection_rules[0].prevent_self_review=true,
 'extra branch':f=>f.branches.total_count=2,
 'tag instead of branch':f=>f.branches.branch_policies[0].type='tag',
 'empty approval ref':f=>f.env.APPROVAL_REF=' ',
})) test(`fail closed: ${name}`,async()=>{const f=fixture();change(f);await assert.rejects(verifyOwnerApproval(f.env,f.request));});
for(const status of [403,404,500]) test(`unavailable protection ${status}`,async()=>{const f=fixture();await assert.rejects(verifyOwnerApproval(f.env,async()=>({status})));});
test('network failure closes gate',async()=>{const f=fixture();await assert.rejects(verifyOwnerApproval(f.env,async()=>{throw Error('offline');}));});
test('shared gate allows owner self-review but keeps admin bypass disabled',()=>{const s=readFileSync(new URL('./admin-production-approval.mjs',import.meta.url),'utf8');assert.match(s,/prevent_self_review, false/);assert.match(s,/mmd-production-mutation/);assert.match(s,/can_admins_bypass, false/);});
test('only scoped release imports owner policy; approval repeats at write boundaries',()=>{
 const release=readFileSync(new URL('./member-pages-code-only-release.mjs',import.meta.url),'utf8');
 assert.match(release,/import \{ verifyOwnerApproval, createSafePreflightDiagnostics \} from '.\/member-pages-owner-approval.mjs'/);
 assert.match(release,/await verifyOwnerApproval\(process.env, fetch, \{diagnostic\}\);\s+if\(renewalMode\) inspectRenewalReleaseCheckout\(releaseSha\);\s+else if\(artifactMode\) inspectCompanionReleaseCheckout\(releaseSha\);\s+else if\(recoveryMode\) inspectRecoveryReleaseCheckout\(releaseSha, sourceDirectory\);\s+else inspectCodeOnlyCheckouts/);
 assert.doesNotMatch(release,/inspectEnvironment|verifyProductionApproval/);
 const workflow=readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml',import.meta.url),'utf8');
 assert.match(workflow,/environment: member-pages-code-only-owner/);
 assert.match(workflow,/node --test scripts\/member-pages-owner-approval.test.mjs/);
 assert.match(release,/only the exact reviewed Graphics V4 startup source may be bundled/);
});

test('API ref-qualified main workflow is accepted',async()=>{const f=fixture();f.run.path += '@main';await verifyOwnerApproval(f.env,f.request);});

test('preflight may inspect protection before approval, but cannot authorize execution',async()=>{
 const f=fixture();f.history.length=0;
 await verifyOwnerApproval(f.env,f.request,{preflight:true});
 assert.equal(f.requests.some(url=>url.endsWith('/approvals')),false);
 await assert.rejects(verifyOwnerApproval(f.env,f.request));
});
for(const [name,change] of Object.entries({
 'no approval despite approval input':f=>f.history.length=0,
 'different run':f=>f.run.id=999,
 'other approver':f=>f.history[0].user.login='ic111nm',
 'forged approver ID':f=>f.history[0].user.id=1,
 'rejected receipt':f=>f.history[0].state='rejected',
 'pending receipt':f=>f.history[0].state='pending',
 'missing environment ID':f=>delete f.p.id,
 'wrong environment ID':f=>f.history[0].environments[0].id=999,
 'shared environment receipt':f=>f.history[0].environments[0].name='mmd-production-mutation',
 'additional receipt':f=>f.history.push(structuredClone(f.history[0])),
 'additional environment':f=>f.history[0].environments.push({id:789,name:'other'}),
 'missing environment':f=>delete f.history[0].environments,
 'missing approver':f=>delete f.history[0].user,
 'owner rerun with old approval':f=>{f.env.GITHUB_RUN_ATTEMPT='2';f.run.run_attempt=2;},
 'missing attempt':f=>delete f.env.GITHUB_RUN_ATTEMPT,
 'wildcard branch':f=>f.branches.branch_policies[0].name='*',
})) test(`receipt fail closed: ${name}`,async()=>{const f=fixture();change(f);await assert.rejects(verifyOwnerApproval(f.env,f.request));});
for(const status of [401,403,404,429,500]) test(`approval-history HTTP ${status} blocks execution`,async()=>{
 const f=fixture();await assert.rejects(verifyOwnerApproval(f.env,(url,options)=>url.endsWith('/approvals')?Promise.resolve({status}):f.request(url,options)));
});
for(const [name,result] of [['malformed',{}],['null',null]]) test(`${name} approval history blocks execution`,async()=>{
 const f=fixture();await assert.rejects(verifyOwnerApproval(f.env,(url,options)=>url.endsWith('/approvals')?Promise.resolve({status:200,json:async()=>result}):f.request(url,options)));
});
for(const name of ['network','timeout','invalid JSON']) test(`approval ${name} blocks execution`,async()=>{
 const f=fixture();await assert.rejects(verifyOwnerApproval(f.env,(url,options)=>url.endsWith('/approvals')?Promise.reject(new Error(name)):f.request(url,options)));
});
test('workflow preflight is explicitly non-executing; release retains strict default at all boundaries',()=>{
 const workflow=readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml',import.meta.url),'utf8');
 const release=readFileSync(new URL('./member-pages-code-only-release.mjs',import.meta.url),'utf8');
 assert.match(workflow,/node scripts\/member-pages-owner-approval.mjs --preflight/);
 assert.match(release,/await verifyOwnerApproval\(process.env, fetch, \{diagnostic\}\);/);
 assert.doesNotMatch(release,/preflight:\s*true/);
 assert.equal((release.match(/await io.approve\((?:diagnostics.mark)?\)/g)||[]).length,3);
});

const workflow=readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml',import.meta.url),'utf8');
const workflowJobs=new Map([...workflow.split('\njobs:\n')[1].matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm)].map(([,id,body])=>[id,body]));
const jobCondition=id=>new Function('github','inputs',`return ${workflowJobs.get(id).match(/^    if: (.+)$/m)[1]};`);
const dispatch={event_name:'workflow_dispatch',ref:'refs/heads/main',sha};
const authorized={production_approved:true,approval_ref:'fixture',approved_sha:sha,execution_mode:'approval_boundary_only',expected_version:'fixture-version',expected_deployment:'fixture-deployment'};

test('approval-only is the explicit safe default; missing or invalid modes never release',()=>{
 assert.match(workflow,/execution_mode:[\s\S]*?type: choice\s+required: true\s+default: approval_boundary_only/);
 assert.deepEqual([...workflowJobs.keys()],['production-approval','approval-boundary-only','release','lv15-release','nightline-release','care-back-november-release','my-mmd-home-release','private-liff-signup-release','my-status-3337-release','cta-3359-release','renewal-bonus-release','job-board-owner-request-release','drive-guard-3864-release','eta-reader-contracts','eta-reader-release','choose-once-release','matching-visibility-release','profiles-4030-upload','profiles-4030-promote','points-4022-upload','points-4022-promote','recovery-4040-release']);
 for(const execution_mode of [undefined,'','invalid',true,false]) {
   for(const id of workflowJobs.keys()) assert.equal(jobCondition(id)(dispatch,{...authorized,execution_mode}),false);
 }
});

test('approval-only and release are mutually exclusive even with all release inputs present',()=>{
 for(const execution_mode of ['approval_boundary_only','release','promote-existing','companion-artifact','renewal-artifact','renewal-activation']) {
   const inputs={...authorized,execution_mode};
   assert.equal(jobCondition('production-approval')(dispatch,inputs),true);
   assert.equal(jobCondition('approval-boundary-only')(dispatch,inputs),execution_mode==='approval_boundary_only');
   assert.equal(jobCondition('release')(dispatch,inputs),execution_mode!=='approval_boundary_only');
 }
});

test('profiles upload selects only owner preflight and one pinned upload job',()=>{
 const inputs={...authorized,execution_mode:'profiles-4030-upload',uploaded_version:'',
   expected_version:'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b',
   expected_deployment:'503e9d2d-4302-44d3-bad8-6048c473ea1d'};
 const github={...dispatch,run_attempt:1};
 const job='profiles-4030-upload';
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(github,inputs)),['production-approval',job]);
 for(const bad of [{production_approved:false},{approval_ref:''},{approved_sha:'wrong'},{expected_version:'wrong'},
   {expected_deployment:'wrong'},{uploaded_version:'already-uploaded'},{execution_mode:'release'}])
   assert.equal(jobCondition(job)(github,{...inputs,...bad}),false);
 for(const bad of [{ref:'refs/heads/topic'},{run_attempt:2},{event_name:'push'}])
   assert.equal(jobCondition(job)({...github,...bad},inputs),false);
 const body=workflowJobs.get(job);
 assert.match(body,/needs: \[production-approval\]\s+environment: member-pages-code-only-owner/);
 assert.match(body,/run: node scripts\/member-pages-profiles-4030-upload\.mjs --upload-approved/);
 assert.doesNotMatch(body,/promote|rollback|wrangler|: write/i);
});

test('My Status dispatch selects only the owner preflight and the #3337 release',()=>{
 const inputs={...authorized,execution_mode:'my-status-3337'};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(dispatch,inputs)),['production-approval','my-status-3337-release']);
});

test('CTA dispatch selects only the preflight and the reviewed Member Pages release',()=>{
 const inputs={...authorized,execution_mode:'cta-3359'};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(dispatch,inputs)),['production-approval','cta-3359-release']);
 const job=workflowJobs.get('cta-3359-release');
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/node scripts\/cta-3359-release.mjs member-pages-worker/);
});

test('owner Job Board request dispatch selects only its native protected release on the first attempt',()=>{
 const inputs={...authorized,execution_mode:'job-board-owner-request'};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','job-board-owner-request-release']);
 assert.equal(jobCondition('job-board-owner-request-release')({...first,run_attempt:2},inputs),false);
 const job=workflowJobs.get('job-board-owner-request-release');
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/node scripts\/member-pages-job-board-owner-request-release.mjs --execute-approved/);
});

test('renewal bonus dispatch selects only its protected release on the first attempt',()=>{
 const inputs={...authorized,execution_mode:'renewal-bonus'};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','renewal-bonus-release']);
 assert.equal(jobCondition('renewal-bonus-release')({...first,run_attempt:2},inputs),false);
 const job=workflowJobs.get('renewal-bonus-release');
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/node scripts\/member-pages-renewal-bonus-release.mjs --execute-approved/);
});

test('every job rejects automatic events, wrong branch, SHA drift and missing owner authorization',()=>{
 for(const id of workflowJobs.keys()) {
   const evaluate=jobCondition(id);
   for(const event_name of ['push','pull_request','workflow_run','schedule']) assert.equal(evaluate({...dispatch,event_name},authorized),false);
   for(const ref of ['refs/heads/dev','refs/tags/main']) assert.equal(evaluate({...dispatch,ref},authorized),false);
   for(const overrides of [{production_approved:false},{approved_sha:'b'.repeat(40)},{approval_ref:''}]) assert.equal(evaluate(dispatch,{...authorized,...overrides}),false);
 }
});

test('approval-only needs no baseline; release still requires both baseline identifiers',()=>{
 const inputs={...authorized,expected_version:'',expected_deployment:''};
 assert.equal(jobCondition('approval-boundary-only')(dispatch,inputs),true);
 for(const key of ['expected_version','expected_deployment']) assert.equal(jobCondition('release')(dispatch,{...authorized,execution_mode:'release',[key]:''}),false);
});

test('approval-only waits for preflight and actual environment approval, never uses preflight authorization',()=>{
 const job=workflowJobs.get('approval-boundary-only');
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/permissions:\s+contents: read\s+actions: read/);
 assert.match(job,/ref: \$\{\{ github.sha \}\}\s+persist-credentials: false/);
 assert.match(job,/run: node scripts\/member-pages-owner-approval.mjs\s*$/);
 assert.doesNotMatch(job,/--preflight/);
});

test('approval-only execution surface has no write credential, release command, or extra action',()=>{
 const job=workflowJobs.get('approval-boundary-only');
 assert.doesNotMatch(job,/secrets\.|secrets:|: write|id-token|CLOUDFLARE|AIRTABLE|wrangler|npm |curl |--execute-approved|SOURCE_DIRECTORY|release-source|environment: mmd-production-mutation/i);
 assert.deepEqual([...job.matchAll(/uses: (.+)/g)].map(match=>match[1]),['actions/checkout@v5','actions/setup-node@v5']);
 assert.deepEqual([...job.matchAll(/^\s+run: (.+)$/gm)].map(match=>match[1]),['node scripts/member-pages-owner-approval.mjs']);
 assert.deepEqual([...job.matchAll(/^          ([A-Z_]+):/gm)].map(match=>match[1]),['GH_TOKEN','APPROVAL_REF','APPROVED_SHA']);
 const header=workflow.split('\njobs:')[0];
 assert.doesNotMatch(header,/secrets\.|^env:|: write|id-token/);
 assert.equal((workflow.match(/secrets\./g)||[]).length,23);
 assert.deepEqual([...workflowJobs.get('recovery-4040-release').matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['CLOUDFLARE_API_TOKEN']);
 assert.deepEqual([...workflowJobs.get('profiles-4030-upload').matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['CLOUDFLARE_API_TOKEN']);
 assert.deepEqual([...workflowJobs.get('profiles-4030-promote').matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['CLOUDFLARE_API_TOKEN']);
 assert.deepEqual([...workflowJobs.get('points-4022-upload').matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['CLOUDFLARE_API_TOKEN']);
 assert.deepEqual([...workflowJobs.get('points-4022-promote').matchAll(/secrets\.([A-Z_]+)/g)].map(m=>m[1]),['CLOUDFLARE_API_TOKEN']);
 assert.equal((workflowJobs.get('matching-visibility-release').match(/secrets\./g)||[]).length,1);
 assert.equal((workflowJobs.get('drive-guard-3864-release').match(/secrets\./g)||[]).length,1);
 assert.ok(workflowJobs.get('release').includes('secrets.CLOUDFLARE_API_TOKEN'));
});

test('test concurrency cannot block or bypass the production release queue',()=>{
 assert.match(workflow,/group: \$\{\{ inputs.execution_mode == 'approval_boundary_only' && 'member-pages-approval-boundary-test' \|\| 'deploy-member-pages-worker-production' \}\}/);
 assert.match(workflow,/cancel-in-progress: false/);
});

test('November artifact mode is isolated and requires every exact artifact pin behind the existing owner gate',()=>{
 for(const execution_mode of ['care-back-november','care-back-november-resume']) {
  const inputs={...authorized,execution_mode,patch_manifest:'scripts/fixtures/reviewed.json',expected_manifest_sha256:'a'.repeat(64),expected_module_sha256:'b'.repeat(64)};
  assert.equal(jobCondition('production-approval')(dispatch,inputs),true);
  assert.equal(jobCondition('care-back-november-release')(dispatch,inputs),true);
  for(const id of ['approval-boundary-only','release','lv15-release']) assert.equal(jobCondition(id)(dispatch,inputs),false);
  for(const key of ['expected_version','expected_deployment','patch_manifest','expected_manifest_sha256','expected_module_sha256']) assert.equal(jobCondition('care-back-november-release')(dispatch,{...inputs,[key]:''}),false);
  assert.equal(jobCondition('care-back-november-release')(dispatch,{...inputs,production_approved:false}),false);
 }
 const job=workflowJobs.get('care-back-november-release');
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.ok(job.includes("run: node scripts/care-back-november-policy-release.mjs ${{ inputs.execution_mode == 'care-back-november-resume' && '--promote-reviewed-upload' || '--execute-approved' }}"));
 assert.doesNotMatch(job,/--preflight|wrangler|SOURCE_DIRECTORY|release-source/);
});

test('Node 18/20/22 CI runs owner and release mocks without production credentials',()=>{
 const ci=readFileSync(new URL('../.github/workflows/node.js.yml',import.meta.url),'utf8');
 assert.match(ci,/node-version: \[18.x, 20.x, 22.x\]/);
 assert.match(ci,/run: node --experimental-global-webcrypto --test scripts\/member-pages-owner-approval.test.mjs scripts\/member-pages-code-only-release.test.mjs/);
 assert.doesNotMatch(ci,/secrets\.|environment: member-pages-code-only-owner|--execute-approved/);
});


test('safe owner diagnostics separate each assertion group without leaking evidence',async()=>{
 const cases=[
  ['OWNER_INPUT','OWNER_INPUT_INVALID',f=>f.env.GITHUB_ACTOR='other'],
  ['OWNER_RUN_CHECK','RUN_IDENTITY_INVALID',f=>f.run.head_sha='b'.repeat(40)],
  ['OWNER_MAIN_CHECK','MAIN_DRIFT',f=>f.ref.object.sha='b'.repeat(40)],
  ['OWNER_POLICY_CHECK','OWNER_POLICY_INVALID',f=>f.p.can_admins_bypass=true],
  ['OWNER_BRANCH_CHECK','BRANCH_POLICY_INVALID',f=>f.branches.total_count=2],
  ['OWNER_APPROVAL_CHECK','APPROVAL_RECEIPT_INVALID',f=>f.history.length=0],
 ];
 for(const [stage,reason,change] of cases){
  const f=fixture(),d=createSafePreflightDiagnostics();f.env.GH_TOKEN='secret-token-must-not-appear';change(f);
  await assert.rejects(verifyOwnerApproval(f.env,f.request,{diagnostic:d.mark}));
  assert.deepEqual(d.snapshot(),{stage,reason});assert.doesNotMatch(JSON.stringify(d.snapshot()),/secret-token|Bearer|https:|fixture/);
 }
});

test('owner evidence diagnostics distinguish request, HTTP and JSON failures at each endpoint',async()=>{
 for(const [path,stage] of [['/actions/runs/123','OWNER_RUN'],['/git/ref/heads/main','OWNER_MAIN'],
  ['/environments/'+environmentName,'OWNER_POLICY'],['/deployment-branch-policies?per_page=100','OWNER_BRANCH'],['/approvals','OWNER_APPROVAL']]){
  for(const [mode,suffix,reason] of [['request','REQUEST','EVIDENCE_REQUEST_FAILED'],['http','HTTP','EVIDENCE_HTTP_403'],['json','JSON','EVIDENCE_JSON_INVALID']]){
   const f=fixture(),d=createSafePreflightDiagnostics();
   const request=(url,options)=>{
    if(!url.endsWith(path))return f.request(url,options);
    if(mode==='request')throw Error('private-token cookie customer-id');
    if(mode==='http')return {status:403,json:()=>{throw Error('must not read body');}};
    return {status:200,json:()=>{throw Error('private provider response');}};
   };
   await assert.rejects(verifyOwnerApproval(f.env,request,{diagnostic:d.mark}));
   assert.deepEqual(d.snapshot(),{stage:stage+'_'+suffix,reason});
   assert.doesNotMatch(JSON.stringify(d.snapshot()),/private|cookie|customer-id|https:/);
  }
 }
});

test('diagnostic allowlist rejects arbitrary values and snapshots cannot mutate its state',()=>{
 const d=createSafePreflightDiagnostics();d.mark('OWNER_MAIN_CHECK');const s=d.snapshot();s.stage='secret';
 assert.equal(d.snapshot().stage,'OWNER_MAIN_CHECK');
 for(const value of ['secret-token','__proto__','OWNER_SECRET_REQUEST',{},null,undefined]){
  d.mark(value);assert.deepEqual(d.snapshot(),{stage:'UNKNOWN',reason:'DIAGNOSTIC_UNAVAILABLE'});
 }
});


test('HTTP diagnostics expose only allowlisted numeric statuses, never caller strings',()=>{
 const d=createSafePreflightDiagnostics();
 for(const status of [401,403,404,409,422,429,500,502,503,504]){
  d.mark('OWNER_APPROVAL_HTTP',status);assert.equal(d.snapshot().reason,'EVIDENCE_HTTP_'+status);
 }
 for(const status of ['403 secret-token',{toString(){throw Error('must not coerce');}},999,200,null]){
  d.mark('OWNER_APPROVAL_HTTP',status);assert.deepEqual(d.snapshot(),{stage:'OWNER_APPROVAL_HTTP',reason:'EVIDENCE_HTTP_STATUS'});
 }
});


test('LV15 mode is isolated behind the same owner gate and requires exact baseline inputs',()=>{
 const inputs={...authorized,execution_mode:'lv15-artifact'};
 assert.equal(jobCondition('production-approval')(dispatch,inputs),true);
 assert.equal(jobCondition('lv15-release')(dispatch,inputs),true);
 assert.equal(jobCondition('release')(dispatch,inputs),false);
 assert.equal(jobCondition('approval-boundary-only')(dispatch,inputs),false);
 for(const key of ['expected_version','expected_deployment','approval_ref','approved_sha'])
  assert.equal(jobCondition('lv15-release')(dispatch,{...inputs,[key]:''}),false);
 for(const execution_mode of ['release','renewal-artifact','renewal-activation','companion-artifact','promote-existing','approval_boundary_only'])
  assert.equal(jobCondition('lv15-release')(dispatch,{...inputs,execution_mode}),false);
 const job=workflowJobs.get('lv15-release');
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/node scripts\/member-pages-lv15-artifact.mjs --execute-approved/);
 assert.match(job,/node scripts\/verify-my-mmd-lv15-live.mjs --read-only/);
 assert.doesNotMatch(job,/wrangler|secret put|AIRTABLE|permissions:[\s\S]*write/);
 assert.equal((job.match(/secrets\./g)||[]).length,1);
});

 test('Nightline mode is manual, isolated and requires exact baseline inputs',()=>{
 const job=workflowJobs.get('nightline-release');
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/needs: \[production-approval\]/);
 for(const changes of [{production_approved:false},{approved_sha:'wrong'},{expected_version:''},{expected_deployment:''},{execution_mode:'lv15-artifact'}])assert.equal(jobCondition('nightline-release')(dispatch,{...authorized,execution_mode:'nightline-artifact',...changes}),false);
 assert.equal(jobCondition('nightline-release')(dispatch,{...authorized,execution_mode:'nightline-artifact'}),true);
 assert.equal(jobCondition('nightline-release')({...dispatch,event_name:'push'},{...authorized,execution_mode:'nightline-artifact'}),false);
 assert.doesNotMatch(job,/wrangler|routes|migration|secret put|release-source/);
 });

test('Private LIFF signup release requires exact inputs and existing owner approval',()=>{
 const job=workflowJobs.get('private-liff-signup-release');
 const inputs={...authorized,execution_mode:'private-liff-signup-delta',patch_manifest:'manifest',expected_manifest_sha256:'manifest-hash',expected_module_sha256:'module-hash'};
 assert.match(job,/needs: \[production-approval\]/);
 assert.match(job,/environment: member-pages-code-only-owner/);
 assert.match(job,/APPROVED_SOURCE_SHA: acb03e584b53bb8a8b2b4da21d7ad9dfe5ae5563/);
 for(const id of workflowJobs.keys())assert.equal(jobCondition(id)(dispatch,inputs),['production-approval','private-liff-signup-release'].includes(id));
 for(const key of Object.keys(inputs))assert.equal(jobCondition('private-liff-signup-release')(dispatch,{...inputs,[key]:''}),false);
});

// The named team account may start and approve a release, but only while Per stays a listed reviewer.
const team = { login: 'ittchie', id: 59117682 };
const startedByTeam = f => { Object.assign(f.env, { GITHUB_ACTOR: team.login, GITHUB_ACTOR_ID: String(team.id), GITHUB_TRIGGERING_ACTOR: team.login }); f.run.actor = { ...team }; f.run.triggering_actor = { ...team }; };
const listTeam = f => f.p.protection_rules[0].reviewers.push({ type: 'User', reviewer: { ...team } });
for (const [name, change] of Object.entries({
  'team account starts, Per approves': f => startedByTeam(f),
  'team account starts and approves as a listed reviewer': f => { startedByTeam(f); listTeam(f); f.history[0].user = { ...team }; },
  'Per starts, listed team account approves': f => { listTeam(f); f.history[0].user = { ...team }; },
})) test(`accepted: ${name}`, async () => { const f = fixture(); change(f); await verifyOwnerApproval(f.env, f.request); });
for (const [name, change] of Object.entries({
  'team account approves without being a listed reviewer': f => { startedByTeam(f); f.history[0].user = { ...team }; },
  'team account is the only reviewer': f => { startedByTeam(f); f.p.protection_rules[0].reviewers = [{ type: 'User', reviewer: { ...team } }]; f.history[0].user = { ...team }; },
  'forged team account id': f => { startedByTeam(f); f.env.GITHUB_ACTOR_ID = '1'; },
  'run started by someone else than the environment says': f => { startedByTeam(f); f.run.actor = { ...user }; },
  'third reviewer': f => { listTeam(f); f.p.protection_rules[0].reviewers.push({ type: 'User', reviewer: { login: 'ic111nm', id: 286945879 } }); },
})) test(`fail closed: ${name}`, async () => { const f = fixture(); change(f); await assert.rejects(verifyOwnerApproval(f.env, f.request)); });

test('Drive guard only executes for its pinned live version and deployment with existing protected owner gate', ()=>{
 const inputs={...authorized,execution_mode:'drive-guard-3864',expected_version:'3415ff3d-36e1-44a1-b382-20b5dcced1c8',expected_deployment:'fd75e034-98b9-4615-854a-47a56f442d9e'};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','drive-guard-3864-release']);
 for (const change of [{expected_version:'old'},{expected_deployment:'wrong'},{production_approved:false},{approved_sha:'wrong'},{approval_ref:''}]) assert.equal(jobCondition('drive-guard-3864-release')(first,{...inputs,...change}),false);
 assert.equal(jobCondition('drive-guard-3864-release')({...first,run_attempt:2},inputs),false);
 const job=workflowJobs.get('drive-guard-3864-release');assert.match(job,/environment: member-pages-code-only-owner/);assert.match(job,/needs: \[production-approval\]/);
});

test('arrival time mode selects only its own jobs and needs the reviewed version',()=>{
 const inputs={...authorized,execution_mode:'eta-reader',expected_version:'67c41e7f-c5f5-4990-adec-48cb1575baf7',expected_deployment:'d0440998-b2ca-427c-86d7-62fbc6938907'};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','eta-reader-contracts','eta-reader-release']);
 for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:'other'},{expected_deployment:'other'}]) assert.equal(jobCondition('eta-reader-release')(first,{...inputs,...change}),false);
 assert.equal(jobCondition('eta-reader-release')({...dispatch,run_attempt:2},inputs),false);
 assert.match(workflowJobs.get('eta-reader-release'),/needs: \[production-approval, eta-reader-contracts\][\s\S]*environment: member-pages-code-only-owner/);
 assert.doesNotMatch(workflowJobs.get('eta-reader-contracts'),/secrets\.|: write/);
});

test('choose-once mode selects only its own job and never runs on the version before the urgent LINE release',()=>{
 const inputs={...authorized,execution_mode:'choose-once'};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','choose-once-release']);
 for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:''},{expected_deployment:''},{expected_version:'67c41e7f-c5f5-4990-adec-48cb1575baf7'}]) assert.equal(jobCondition('choose-once-release')(first,{...inputs,...change}),false);
 assert.equal(jobCondition('choose-once-release')({...dispatch,run_attempt:2},inputs),false);
 assert.match(workflowJobs.get('choose-once-release'),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
});

test('matching-visibility steps select only their own job, only on Production 06d56875 and only on the first attempt',()=>{
 const base='06d56875-04cb-4467-aa5e-8871ffcac28d';
 for(const execution_mode of ['matching-visibility-upload','matching-visibility-promote','matching-visibility-rollback']) {
   const inputs={...authorized,execution_mode,expected_version:base};
   const first={...dispatch,run_attempt:1};
   assert.deepEqual([...workflowJobs.keys()].filter(id=>jobCondition(id)(first,inputs)),['production-approval','matching-visibility-release']);
   for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:'fixture-version'},{expected_deployment:''}]) assert.equal(jobCondition('matching-visibility-release')(first,{...inputs,...change}),false);
   assert.equal(jobCondition('matching-visibility-release')({...dispatch,run_attempt:2},inputs),false);
 }
 assert.match(workflowJobs.get('matching-visibility-release'),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
});

test('points #4022 permits only the pinned owner-gated upload, once, on main',()=>{
 const inputs={...authorized,execution_mode:'points-4022-upload',expected_version:'40d363cd-8327-4b91-9ad8-c7756df9a303',expected_deployment:'38e0fec1-6049-41fa-b89b-8ec41008d7fc'};
 const first={...dispatch,run_attempt:1};
 const id='points-4022-upload';
 assert.deepEqual([...workflowJobs.keys()].filter(job=>jobCondition(job)(first,inputs)),['production-approval',id]);
 for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:'other'},{expected_deployment:'other'}])
   assert.equal(jobCondition(id)(first,{...inputs,...change}),false);
 for(const change of [{run_attempt:2},{ref:'refs/heads/other'},{event_name:'pull_request'}])
   assert.equal(jobCondition(id)({...first,...change},inputs),false);
 assert.match(workflowJobs.get(id),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
 assert.match(workflowJobs.get(id),/member-pages-points-4022-upload.mjs --upload-approved/);
 assert.doesNotMatch(workflowJobs.get(id),/--promote|--rollback|wrangler deploy/);
});

test('points #4022 permits only the pinned owner-gated promotion, once, on main',()=>{
 const inputs={...authorized,execution_mode:'points-4022-promote',expected_version:'40d363cd-8327-4b91-9ad8-c7756df9a303',expected_deployment:'38e0fec1-6049-41fa-b89b-8ec41008d7fc',uploaded_version:'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b'};
 const first={...dispatch,run_attempt:1};
 const id='points-4022-promote';
 assert.deepEqual([...workflowJobs.keys()].filter(job=>jobCondition(job)(first,inputs)),['production-approval',id]);
 for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:'other'},{expected_deployment:'other'},{uploaded_version:''},{uploaded_version:'other'}])
   assert.equal(jobCondition(id)(first,{...inputs,...change}),false);
 for(const change of [{run_attempt:2},{ref:'refs/heads/other'},{event_name:'pull_request'}])
   assert.equal(jobCondition(id)({...first,...change},inputs),false);
 assert.match(workflowJobs.get(id),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
 assert.match(workflowJobs.get(id),/member-pages-points-4022-promote.mjs --promote-approved/);
 assert.doesNotMatch(workflowJobs.get(id),/--upload|--rollback|wrangler deploy/);
});

test('profiles #4030 permits only the pinned owner-gated promotion, once, on main',()=>{
 const inputs={...authorized,execution_mode:'profiles-4030-promote',expected_version:'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b',expected_deployment:'503e9d2d-4302-44d3-bad8-6048c473ea1d',uploaded_version:'8ab294d4-6860-4885-bacc-be19486266eb'};
 const first={...dispatch,run_attempt:1};
 const id='profiles-4030-promote';
 assert.deepEqual([...workflowJobs.keys()].filter(job=>jobCondition(job)(first,inputs)),['production-approval',id]);
 for(const change of [{production_approved:false},{approval_ref:''},{approved_sha:'other'},{expected_version:'other'},{expected_deployment:'other'},{uploaded_version:''},{uploaded_version:'other'}])
   assert.equal(jobCondition(id)(first,{...inputs,...change}),false);
 for(const change of [{run_attempt:2},{ref:'refs/heads/other'},{event_name:'pull_request'}])
   assert.equal(jobCondition(id)({...first,...change},inputs),false);
 assert.match(workflowJobs.get(id),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
 assert.match(workflowJobs.get(id),/member-pages-profiles-4030-promote.mjs --promote-approved/);
 assert.doesNotMatch(workflowJobs.get(id),/--upload|--rollback|wrangler deploy/);
});

 test('recovery #4040 selects only the exact owner-gated release mode',()=>{
 const id='recovery-4040-release';
 const inputs={...authorized,execution_mode:id,expected_version:'8ab294d4-6860-4885-bacc-be19486266eb',expected_deployment:'141fe125-fc09-4b7e-a584-ee48b4a7c257',uploaded_version:''};
 const first={...dispatch,run_attempt:1};
 assert.deepEqual([...workflowJobs.keys()].filter(job=>jobCondition(job)(first,inputs)),['production-approval',id]);
 for(const override of [{expected_version:'other'},{expected_deployment:'other'},{uploaded_version:'other'}])assert.equal(jobCondition(id)(first,{...inputs,...override}),false);
 assert.equal(jobCondition(id)({...first,run_attempt:2},inputs),false);
 assert.match(workflowJobs.get(id),/needs: \[production-approval\][\s\S]*environment: member-pages-code-only-owner/);
});
