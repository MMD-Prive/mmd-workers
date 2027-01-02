// Release #4060 on v909 only. No traffic change; this draft manifest is intentionally not release-ready.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runUpload} from './line-direct-slip-upload.mjs';
import {transport} from './kenji-3322-upload.mjs';
import {validateSourceState} from './admin-current-session-code-only.mjs';
import {verifyProductionApproval,environmentName} from './admin-production-approval.mjs';
import {inspectEnvironment} from './admin-production-validation.mjs';

export const manifest=JSON.parse(readFileSync(new URL('./line-job-review-4060-manifest.json',import.meta.url)));
const sha=x=>createHash('sha256').update(x).digest('hex');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']});
const source=(path)=>git('show',manifest.source_merge_sha+':'+path);
export function validateManifest(m=manifest,readSource=source) {
  assert.equal(m.pull_request,4060);
  assert.equal(m.worker,'member-dashboard-chat-worker');
  assert.equal(m.baseline_version,'93a23fbe-eedc-4475-8470-5e29a63878d8');
  assert.equal(m.baseline_deployment,'ab888d1a-20f0-4e0e-8acf-976fc92e062a');
  assert.equal(m.source_merge_sha,'fb4994c1f3d7603555441acae71d68df6d67a78b');
  assert.equal(m.baseline_percent,100); assert.equal(m.module,'guide-notification-entry.js');
  assert.equal(Object.keys(m.baseline_module_sha256).length,26);
  assert.equal(m.baseline_sha256,m.baseline_module_sha256[m.module]);
  assert.match(m.candidate_sha256,/^[a-f0-9]{64}$/); assert.notEqual(m.baseline_sha256,m.candidate_sha256);
  for(const v of Object.values(m.baseline_module_sha256)) assert.match(v,/^[a-f0-9]{64}$/);
  assert.equal(m.patches.length,2);
  assert.deepEqual(m.patches.map(p=>p.offset),[7063656,7194649]);
  for(const p of m.patches){ assert.equal(sha(p.before),p.before_sha256); assert.equal(sha(p.after),p.after_sha256); }
  const binding=readSource('member-dashboard-chat-worker/src/line-job-evidence-binding.mjs');
  const start=binding.indexOf('  if (!canonical && explicitIds.length !== 1) {');
  const end=binding.indexOf('  if (canonical && explicitIds.length',start);
  assert.ok(start>=0&&end>start);
  const expectedBinding=binding.slice(start,end).replace(/\btext\(/g,'text17(').replace(/\bids\(/g,'ids2(').replace(/\bstopped\(/g,'stopped2(').replace(/\bquote\(/g,'quote2(');
  assert.equal(m.patches[0].after,expectedBinding,'overlay must match merged binding source');
  const ingress=readSource('member-dashboard-chat-worker/src/line-group-ingress-front-gate.js');
  const rstart=ingress.indexOf('  if (status === "unresolved" && correlation.review_candidate');
  const rend=ingress.indexOf('  if (status === "ambiguous") {',rstart);
  assert.ok(rstart>=0&&rend>rstart);
  assert.equal(m.patches[1].after,ingress.slice(rstart,rend).replace(/\bstatus ===/g,'status2 ===')+m.patches[1].before,'overlay must match merged owner alert source');
  assert.equal(m.review.bindings_count,120);
  if(m.release_ready){
    assert.equal(m.review.code_review_status,'passed','Code Review must be complete');
    assert.equal(m.review.security_review_status,'passed','Security Review must be complete');
    assert.match(m.review.review_evidence_sha || '',/^[a-f0-9]{40}$/);
  }
  return true;
}
// The previously approved transport scopes allowed operations. Only translate its
// historical artifact GET route to Cloudflare's current documented version route.
// No fallback, credential changes, or extra mutation endpoint.
export function artifactReadRoute(url, init={}, request=fetch) {
  const u=new URL(url);
  const old=/^\/client\/v4\/accounts\/b176eda1172b741fd2e58904cc9d77c5\/workers\/0879743e79f14eb1999a93cabe328397\/versions\/[a-f0-9-]{36}$/;
  if(u.origin==='https://api.cloudflare.com'&&init.method==='GET'&&old.test(u.pathname)&&u.search==='?include=modules,sourcemaps')
    u.pathname=u.pathname.replace('/workers/0879743e79f14eb1999a93cabe328397/','/workers/workers/0879743e79f14eb1999a93cabe328397/');
  return request(u.toString(),init);
}
async function main(){
  validateManifest();
  if(process.argv.includes('--check-manifest')) { console.log('4060 pinned source overlay contract PASS; no network');return; }
  assert.equal(manifest.release_ready,true,'HOLD: release review not complete');
  const e={...process.env,PRODUCTION_ENVIRONMENT_NAME:environmentName};
  const approve=async()=>{
    assert.equal(e.GITHUB_ACTOR,'mmdprive');assert.equal(e.GITHUB_RUN_ATTEMPT,'1');
    assert.equal(e.GITHUB_EVENT_NAME,'workflow_dispatch');assert.equal(e.GITHUB_REF,'refs/heads/main');
    assert.equal(e.PRODUCTION_APPROVED,'true');assert.equal(e.APPROVED_SHA,e.GITHUB_SHA);
    await verifyProductionApproval(e);assert.equal((await inspectEnvironment(e)).ready,true);
    validateSourceState({expectedSha:e.GITHUB_SHA,headSha:git('rev-parse','HEAD').trim(),dirtyStatus:git('status','--porcelain=v1','--untracked-files=all').trimEnd()});
    assert.equal(git('merge-base',manifest.source_merge_sha,'HEAD').trim(),manifest.source_merge_sha);
  };
  const save=x=>writeFileSync(join(e.RUNNER_TEMP,'line-job-review-4060-upload-receipt.json'),JSON.stringify(x,null,2),{mode:0o600});
  const syntax=bytes=>execFileSync(process.execPath,['--input-type=module','--check'],{input:bytes,stdio:['pipe','pipe','pipe']});
  const receipt=await runUpload({approve,save,syntax,manifest,call:transport(e.CLOUDFLARE_API_TOKEN,artifactReadRoute,true)});
  console.log(JSON.stringify({candidate_version:receipt.candidate_version,phase:receipt.phase,traffic_unchanged:receipt.traffic_unchanged,exact_code_hash_verified:receipt.exact_code_hash_verified}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error('4060 upload-only held/stopped; inspect receipt; do not retry.');process.exitCode=1;});
