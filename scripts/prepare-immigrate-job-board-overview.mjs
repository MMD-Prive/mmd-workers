// #3643: overlay only the Job Board review UI on the exact live shortlist.
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareShortlistSource,buildArtifact} from './prepare-immigrate-job-board-shortlist.mjs';
import {PANEL_PATH,validateOwnerClientSource} from './prepare-immigrate-job-board-owner-client.mjs';
import {MODULE_NAME} from './prepare-immigrate-job-board-owner-close.mjs';
import {decodeVersionModule} from './admin-job-board-matching-release.mjs';
import {REVIEW_PATH,FEATURE_SOURCE,overviewOnly,compiledDelta,digest,git} from './job-board-overview-overlay.mjs';
const BASELINE_VERSION='05618086-a7a2-4fb1-ad5c-4570140a3ecf';
const BASELINE_DEPLOYMENT='facde02e-46d4-4eba-85ca-8698d764866e';
const BASELINE_SOURCE='febcde9bb0b2704db509641dd30d4da5ba2dc4c0';
const BASELINE_MODULE_SHA256='cee50e88b84981a28924d44a62fec8760039d2c3172bb2a5ad22b30d72e26e06';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const receiptPath=()=>join(process.env.RUNNER_TEMP,'job-board-overview-source-receipt.json');
const validateDelta=(b,a)=>compiledDelta(b,a,BASELINE_MODULE_SHA256,
  '\n// ../admin-worker/src/job-board-candidate-review.js\n','\n// src/internal-pages.ts\n');
function pinned(){
  assert.equal(process.env.RELEASE_SCOPE,'job_board_overview');
  assert.equal(process.env.GITHUB_SHA,process.env.APPROVED_SHA);
  assert.equal(process.env.EXPECTED_VERSION,BASELINE_VERSION);
  assert.equal(process.env.EXPECTED_DEPLOYMENT,BASELINE_DEPLOYMENT);
  assert.ok(process.env.RUNNER_TEMP);
}
async function readModule(id){
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/b176eda1172b741fd2e58904cc9d77c5/workers/workers/immigrate-worker/versions/'+id+'?include=modules,sourcemaps',{
    headers:{authorization:'Bearer '+process.env.CLOUDFLARE_API_TOKEN},signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200,'Worker module read failed');
  const body=await response.json();assert.equal(body.success,true);
  const result=body.result;
  if(id===BASELINE_VERSION){assert.ok(result.annotations?.['workers/message']?.includes(BASELINE_SOURCE));assert.equal(result.bindings?.length,36);}
  return decodeVersionModule(result,id,MODULE_NAME);
}
function prepare(directory,sha){
  const target=join(directory,'source');let baseline;
  const reconstructed=prepareShortlistSource({repository:repo,directory:target,sourceSha:BASELINE_SOURCE,
    baselineBuild:config=>buildArtifact(config,join(directory,'old-baseline')),
    candidateBuild:config=>{baseline=buildArtifact(config,join(directory,'current-baseline'));return baseline;}});
  assert.equal(digest(baseline),BASELINE_MODULE_SHA256);
  const file=join(target,REVIEW_PATH),live=readFileSync(file),panel=readFileSync(join(target,PANEL_PATH));
  const candidate=overviewOnly({repo,path:REVIEW_PATH,live,sha});
  writeFileSync(file,candidate);
  validateOwnerClientSource({repository:repo,directory:target,candidate,panel});
  const built=buildArtifact(reconstructed.config,join(directory,'overview-build'));
  const delta=validateDelta(baseline,built);
  assert.throws(()=>validateDelta(baseline,Buffer.concat([built,Buffer.from('\n// unrelated')])),/unrelated compiled/);
  return {config:reconstructed.config,receipt:{scope:'job_board_overview',approved_sha:sha,feature_sha:FEATURE_SOURCE,baseline_version:BASELINE_VERSION,baseline_deployment:BASELINE_DEPLOYMENT,baseline_source_sha:BASELINE_SOURCE,runtime_paths:[REVIEW_PATH],source_before:digest(live),source_after:digest(candidate),artifact_delta:delta,all_other_baseline_source_unchanged:true,assets_unchanged:true,config_unchanged:true}};
}
const mode=process.argv[2];
if(mode==='--verify-live'||mode==='--verify-upload'){
  pinned();assert.ok(process.env.CLOUDFLARE_API_TOKEN);
  assert.equal(digest(await readModule(BASELINE_VERSION)),BASELINE_MODULE_SHA256);
  if(mode==='--verify-upload'){
    const receipt=JSON.parse(readFileSync(receiptPath(),'utf8'));
    assert.equal(receipt.approved_sha,process.env.APPROVED_SHA);
    const id=process.argv[3];assert.match(id,/^[0-9a-f-]{36}$/i);
    assert.equal(digest(await readModule(id)),receipt.artifact_delta.candidate_sha256,'uploaded Worker artifact differs');
    receipt.uploaded_version=id;receipt.uploaded_artifact_verified=true;
    writeFileSync(receiptPath(),JSON.stringify(receipt,null,2));
  }
}else{
  const test=mode==='--test-bundle';if(!test){assert.equal(mode,'--prepare');pinned();assert.ok(process.env.GITHUB_ENV);}
  const sha=process.env.GITHUB_SHA||git(repo,'rev-parse','HEAD').toString().trim();
  const directory=mkdtempSync(join(process.env.RUNNER_TEMP||tmpdir(),'job-board-overview-'));
  try{
    const result=prepare(directory,sha);console.log(JSON.stringify(result.receipt));
    if(!test){writeFileSync(receiptPath(),JSON.stringify(result.receipt,null,2));appendFileSync(process.env.GITHUB_ENV,'IMMIGRATE_RELEASE_CONFIG='+result.config+'\n');}
  }finally{if(test)rmSync(directory,{recursive:true,force:true});}
}
