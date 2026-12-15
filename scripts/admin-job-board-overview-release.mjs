// #3643: scope-only Admin bridge release, preserving the live Per Rename artifact.
import assert from 'node:assert/strict';
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { preparePerRenameDisplaySource, buildPerRenameDisplayBundle } from './admin-per-rename-display-release.mjs';
import { verifyOwnerCloseBundle } from './admin-job-board-owner-close-release.mjs';
import { decodeVersionModule, WRANGLER_VERSION } from './admin-job-board-matching-release.mjs';
import { releaseCurrentSession, createTransport, uploadMetadata, validateSourceState, ROOT, ZONE, ACCOUNT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import {createCredentialBoundAdminSession} from '../admin-worker/src/credential-bound-admin-session.js';
import {ADMIN_PATH,FEATURE_SOURCE,overviewOnly,compiledDelta,digest,git} from './job-board-overview-overlay.mjs';
export const BASELINE_VERSION='af6af555-4412-44bc-989f-7c3b5240b9b6';
export const BASELINE_DEPLOYMENT='c3adb389-5aac-4ad2-b860-660bdd67dd6f';
const BASELINE_SOURCE='69b5b56679197ed6b7052ce2d84e5c3f2cadd7f2';
const BASELINE_MODULE_SHA256='abf7df0617929eee002f843eddc2af661aed83c7ee69fbd06c303e2ba0ef6b8e';
const EXPECTED_BINDING_COUNT=153;
function validateBaseline(version,deployment){
  assert.equal(version?.id,BASELINE_VERSION);
  assert.equal(deployment?.id,BASELINE_DEPLOYMENT);
  assert.equal(deployment.strategy,'percentage');
  assert.deepEqual(deployment.versions,[{version_id:BASELINE_VERSION,percentage:100}]);
  assert.equal(version.annotations?.['workers/commit_sha'],BASELINE_SOURCE);
  assert.equal(version.resources?.bindings?.length,EXPECTED_BINDING_COUNT);
}
const validateDelta=(b,a)=>compiledDelta(b,a,BASELINE_MODULE_SHA256,
  '\n// ../source/admin-worker/src/job-board-owner-publish.js\n','\n// ../source/admin-worker/src/applicant-matching.js\n');
async function verifyOverview(artifact){
  const preserved=await verifyOwnerCloseBundle(artifact);
  const worker=(await import(pathToFileURL(artifact))).default;
  const original=globalThis.fetch;globalThis.fetch=async()=>{throw Error('network forbidden')};
  try{
    const origin='https://www.mmdbkk.com',id='JOB-OVERVIEW-FIXTURE',url=origin+'/v1/admin/jobs/broadcast/'+id+'/owner-review';
    const body={kind:'real',completion:'completed',expected_revision:null},calls=[];
    const env={ADMIN_LOGIN_CREDENTIAL:'fixture',ADMIN_SESSION_SECRET:'fixture-secret',PUBLIC_JOB_BOARD_WORKER:{
      async fetch(request){
        calls.push({path:new URL(request.url).pathname,query:new URL(request.url).search,method:request.method,scope:request.headers.get('x-mmd-owner-scope'),body:request.method==='POST'?await request.json():null});
        return request.method==='POST'?Response.json({ok:true,job_id:id,owner_review:{...body,revision:'b9dc579c-0e97-4300-94cf-bcbacef38cad'}}):Response.json({ok:true,jobs:[],next_cursor:null});
      }
    }};
    const make=headers=>new Request(url,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
    assert.equal((await worker.fetch(make({}),env,{})).status,401);
    const token=await createCredentialBoundAdminSession(new Request(url),{id:'fixture-owner',role:'owner'},env);
    const cookie='mmd_admin_gate_v1='+token;
    assert.equal((await worker.fetch(make({cookie,origin:'https://untrusted.example'}),env,{})).status,403);
    assert.equal(calls.length,0);
    const response=await worker.fetch(make({cookie,origin}),env,{});
    assert.equal(response.status,200);assert.equal((await response.json()).owner_review.completion,'completed');
    assert.equal(calls.length,1);assert.equal(calls[0].path,'/__internal/job-board/jobs/'+id+'/owner-review');
    assert.deepEqual(calls[0].body,body);assert.match(calls[0].scope,/^[a-f0-9]{64}$/);
    assert.equal((await worker.fetch(new Request(origin+'/v1/admin/jobs/broadcast?limit=50&owner_review=1',{headers:{cookie}}),env,{})).status,200);
    assert.equal(calls[1].query,'?limit=50&owner_review=1');
    return {preserved,owner_review:'passed',owner_only:true,cross_origin_rejected:true,owner_review_query_forwarded:true,production_requests:false};
  }finally{globalThis.fetch=original;}
}
async function prepare(directory,repo,sha){
  const prepared=preparePerRenameDisplaySource({directory:join(directory,'source'),repository:repo,sourceSha:BASELINE_SOURCE});
  const baseline=buildPerRenameDisplayBundle({prepared,directory:join(directory,'baseline')});
  const file=join(prepared.directory,ADMIN_PATH),candidate=overviewOnly({repo,path:ADMIN_PATH,live:readFileSync(file),sha});
  writeFileSync(file,candidate);prepared.expected[ADMIN_PATH]={hash:digest(candidate),mode:lstatSync(file).mode};
  const built=buildPerRenameDisplayBundle({prepared,directory:join(directory,'build')});
  const delta=validateDelta(baseline.code,built.code);
  assert.throws(()=>validateDelta(baseline.code,Buffer.concat([built.code,Buffer.from('\n// unrelated')])),/unrelated compiled/);
  const proof=await verifyOverview(built.artifact);
  return {baseline,prepared,built,delta,proof};
}
async function main(){
  const mode=process.argv[2],repo=process.cwd(),sha=process.env.GITHUB_SHA||git(repo,'rev-parse','HEAD').toString().trim();
  const directory=mkdtempSync(join(tmpdir(),'mmd-job-board-overview-release-'));
  if(mode==='--test-bundle'){
    try{const {delta,proof}=await prepare(directory,repo,sha);console.log(JSON.stringify({delta,proof}));}
    finally{rmSync(directory,{recursive:true,force:true});}
    return;
  }
  assert.equal(mode, '--execute-approved');
  assert.equal(process.env.PRODUCTION_APPROVED, 'true');
  assert.equal(process.env.PRODUCTION_ENVIRONMENT_NAME, 'mmd-production-mutation');
  assert.equal(process.env.GITHUB_REPOSITORY, 'MMD-Prive/mmd-workers'); assert.equal(process.env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION); assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT);
  const releaseId = process.env.GITHUB_RUN_ID + '.1'; assert.match(releaseId, /^\d+\.1$/); assert.ok(process.env.RUNNER_TEMP);
  const approve = async () => {
    await verifyProductionApproval(process.env); assert.equal((await inspectEnvironment(process.env)).ready, true);
    validateSourceState({ expectedSha: sha, headSha: git(repo, 'rev-parse', 'HEAD').toString().trim(), dirtyStatus: git(repo, 'status', '--porcelain=v1', '--untracked-files=all').toString().trim() });
    git(repo, 'merge-base', '--is-ancestor', BASELINE_SOURCE, sha);
    const response = await fetch('https://api.github.com/repos/MMD-Prive/mmd-workers/git/ref/heads/main', { headers: { Authorization: 'Bearer ' + process.env.GH_TOKEN, Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200); assert.equal((await response.json()).object?.sha, sha, 'approved source is no longer current main');
  };
  const scriptCall = createTransport(process.env.CLOUDFLARE_API_TOKEN), routeCall = createTransport(process.env.CLOUDFLARE_ROUTES_API_TOKEN);
  const baseCall = (path, options) => (path === '/zones/' + ZONE + '/workers/routes' ? routeCall : scriptCall)(path, options);
  const readModule = async id => decodeVersionModule(await baseCall('/accounts/' + ACCOUNT + '/workers/workers/admin-worker/versions/' + id + '?include=modules,sourcemaps'), id, 'worker.js');
  let prepared, built, baseline, delta, proof;
  const call = async (path, options) => {
    const result = await baseCall(path, options);
    if (options?.method === 'POST' && path === ROOT + '/versions?bindings_inherit=strict') assert.equal(digest(await readModule(result.id)), digest(built.code), 'uploaded artifact differs');
    return result;
  };
  const receipt = join(process.env.RUNNER_TEMP, 'admin-job-board-overview-receipt.json');
  const save = value => writeFileSync(receipt, JSON.stringify(value, null, 2), { mode: 0o600 });
  const released = await releaseCurrentSession({ sha, approve, expectedVersion: BASELINE_VERSION, expectedDeployment: BASELINE_DEPLOYMENT, call,
    sourceCheck: async (version, deployment) => {
      validateBaseline(version, deployment); assert.equal(digest(await readModule(BASELINE_VERSION)), BASELINE_MODULE_SHA256);
      ({baseline,prepared,built,delta,proof}=await prepare(directory,repo,sha));
      return { commit_sha: sha, dirty_tree: false, method: 'job-board-overview-over-exact-live-artifact', runtime_paths:[ADMIN_PATH], feature_sha:FEATURE_SOURCE, all_other_source_unchanged:true, baseline_module_sha256: BASELINE_MODULE_SHA256 };
    },
    metadataFactory: (version, commit) => ({ ...uploadMetadata(version, commit), annotations: { 'workers/commit_sha': commit, 'workers/message': 'Job Board overview #3643 only; baseline=' + BASELINE_VERSION + '; runtime=' + commit } }),
    bundle: async () => { assert.ok(proof&&delta); return built.code; },
    buildEvidence: code => ({ release_id: releaseId, toolchain: { node: process.version, wrangler: WRANGLER_VERSION }, artifact: { digest: { algorithm: 'sha256', value: digest(code) } }, preservation: {runtime_paths:[ADMIN_PATH],feature_sha:FEATURE_SOURCE,configuration_unchanged:true}, artifact_delta: delta, compiled_proof: proof, expected_binding_count: EXPECTED_BINDING_COUNT, configuration: 'inherit-live-strict' }),
    now: () => new Date().toISOString(), save,
  });
  assert.equal(released.phase, 'complete'); const actual = digest(await readModule(released.uploaded_version)); assert.equal(actual, digest(built.code));
  save({ ...released, live_artifact_readback: { sha256: actual, checked_at: new Date().toISOString() } });
  console.log(JSON.stringify({ worker: 'admin-worker', version: released.uploaded_version, deployment: released.deployment, scope: 'job-board-overview' }));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
