// #3635: overlay only both Job Board browser modules on the observed live close-control build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REVIEW_PATH } from './prepare-immigrate-job-board-message.mjs';
import { PANEL_PATH, digest, validateOwnerClientSource } from './prepare-immigrate-job-board-owner-client.mjs';
import { prepareOwnerCloseSource, WRANGLER_VERSION, MODULE_NAME } from './prepare-immigrate-job-board-owner-close.mjs';

export const BASELINE_VERSION = '66cf8328-c939-49ad-8373-b808dc799b6d';
export const BASELINE_DEPLOYMENT = '1a6d0a59-6499-4990-9a84-729cb4224e8a';
export const BASELINE_SOURCE = 'fb6fc86d447b1796d028d69e42cb95498c4cc0dd';
export const BASELINE_MODULE_SHA256 = '792b116d5594a7934f26f9248ba3aa7c48c14f43a718ebd9f9ab0abac07cba16';
export const FEATURE_SOURCE = 'ad4a67b13bf187d0bd504fa0f4f182934abc2fbc';
export const FEATURE_BASE = '77a7ee61d5d9ba93556dda5eafce0765eb650dda';
const git = (repo, ...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32*1024*1024 });

export function buildArtifact(config,directory,wrangler='wrangler') {
  assert.ok(!existsSync(directory),'build directory already exists');
  const options={cwd:dirname(config),maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe'],
    env:{...process.env,WRANGLER_SEND_METRICS:'false',CLOUDFLARE_API_TOKEN:'',CLOUDFLARE_API_KEY:''}};
  assert.equal(execFileSync(wrangler,['--version'],options).toString().trim(),WRANGLER_VERSION);
  execFileSync(wrangler,['versions','upload','--dry-run','--keep-vars','--config',config,'--outdir',directory],options);
  return readFileSync(join(directory,MODULE_NAME));
}

export function validateShortlistDelta(baseline,candidate) {
  assert.equal(digest(baseline),BASELINE_MODULE_SHA256,'reconstructed baseline differs from live Worker');
  const before=Buffer.from(baseline).toString('utf8'),after=Buffer.from(candidate).toString('utf8');
  assert.deepEqual(Buffer.from(before),Buffer.from(baseline));assert.deepEqual(Buffer.from(after),Buffer.from(candidate));
  const markers=['\n// ../admin-worker/src/job-board-owner-request.js\n','\n// ../admin-worker/src/job-board-candidate-review.js\n','\n// src/internal-pages.ts\n'];
  const split=s=>{const indices=markers.map(marker=>{assert.equal(s.split(marker).length,2,'missing or ambiguous compiled module marker');return s.indexOf(marker)});assert.ok(indices[0]<indices[1]&&indices[1]<indices[2]);return [s.slice(0,indices[0]),s.slice(indices[0],indices[1]),s.slice(indices[1],indices[2]),s.slice(indices[2])]};
  const b=split(before),a=split(after);
  assert.equal(a[0],b[0],'unrelated compiled prefix changed');assert.equal(a[3],b[3],'unrelated compiled suffix changed');
  assert.notEqual(a[1],b[1],'owner panel not updated');assert.notEqual(a[2],b[2],'candidate review not updated');
  assert.match(a[1],/jb-shortlist-next/);assert.match(a[2],/candidates\?page=1/);
  assert.equal(a[0]+b[1]+b[2]+a[3],before,'reverse proof failed');
  return {baseline_sha256:digest(baseline),candidate_sha256:digest(candidate),only_two_compiled_modules_changed:true,reverse_restores_live_baseline:true};
}


// Three reviewed anchors preserve older live UI rather than replacing its whole module.
export function shortlistReviewOnly(live, original, reviewed) {
  const text = bytes => {const s=bytes.toString('utf8');assert.deepEqual(Buffer.from(s),bytes);return s;};
  const before=text(original),after=text(reviewed),baseline=text(live);
  const marker='loadSequence=0;\n';
  const from=after.indexOf(marker)+marker.length,end=after.indexOf('const briefFields=',from);
  assert.equal(after.split(marker).length,2);assert.ok(end>from&&end-from<4096);
  const block=after.slice(from,end);
  assert.match(block,/^const candidateRef=/);assert.match(block,/async function readAllCandidates/);
  const line=(source,prefix)=>{const hits=source.split('\n').filter(s=>s.startsWith(prefix));assert.equal(hits.length,1);return hits[0];};
  const anchors=[{before:marker,after:marker+block},...["async function load()","const media=el.querySelector('.jb-media');for"].map(prefix=>({before:line(before,prefix),after:line(after,prefix)}))];
  function replace(source,oldValue,newValue){assert.equal(source.split(oldValue).length,2,'ambiguous shortlist anchor');return source.replace(oldValue,newValue);}
  const apply=source=>anchors.reduce((s,a)=>replace(s,a.before,a.after),source);
  const undo=source=>[...anchors].reverse().reduce((s,a)=>replace(s,a.after,a.before),source);
  assert.equal(apply(before),after,'unrelated reviewed changes');
  const candidate=apply(baseline);assert.equal(undo(candidate),baseline,'unrelated live source changes');
  return Buffer.from(candidate);
}

export function prepareShortlistSource({repository,directory,sourceSha,baselineBuild,candidateBuild}) {
  const repo=resolve(repository),target=resolve(directory);
  assert.match(sourceSha||'',/^[a-f0-9]{40}$/);
  git(repo,'merge-base','--is-ancestor',FEATURE_SOURCE,sourceSha);
  const reconstructed=prepareOwnerCloseSource({repository:repo,directory:target,sourceSha:BASELINE_SOURCE});
  const baseline=baselineBuild(reconstructed.config);
  assert.equal(digest(baseline),BASELINE_MODULE_SHA256,'reconstructed live code mismatch');
  const paths=[REVIEW_PATH,PANEL_PATH],modules=paths.map(path=>{
    const live=readFileSync(join(target,path)),reviewed=git(repo,'show',FEATURE_SOURCE+':'+path);
    const original=git(repo,'show',FEATURE_BASE+':'+path);
    assert.deepEqual(reviewed,git(repo,'show',sourceSha+':'+path),'approved main changed the reviewed source: '+path);
    const candidate=path===REVIEW_PATH?shortlistReviewOnly(live,original,reviewed):reviewed;
    if(path!==REVIEW_PATH)assert.deepEqual(live,original,'live panel differs from #3635 base');
    writeFileSync(join(target,path),candidate);return {path,before_sha256:digest(live),sha256:digest(candidate)};
  });
  validateOwnerClientSource({repository:repo,directory:target,candidate:readFileSync(join(target,REVIEW_PATH)),panel:readFileSync(join(target,PANEL_PATH))});
  assert.deepEqual(readFileSync(reconstructed.config),git(repo,'show',BASELINE_SOURCE+':immigrate-worker/wrangler.toml'),'live config drift');
  const delta=validateShortlistDelta(baseline,candidateBuild(reconstructed.config));
  return {config:reconstructed.config,receipt:{scope:'job_board_shortlist',approved_sha:sourceSha,feature_sha:FEATURE_SOURCE,
    baseline_version:BASELINE_VERSION,baseline_deployment:BASELINE_DEPLOYMENT,baseline_source_sha:BASELINE_SOURCE,
    runtime_paths:paths,runtime_modules:modules,artifact_delta:delta,all_other_baseline_source_unchanged:true,assets_unchanged:true,config_unchanged:true}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const repo=resolve(dirname(fileURLToPath(import.meta.url)),'..'),test=process.argv[2]==='--test-bundle';
  if(!test){
    assert.equal(process.env.RELEASE_SCOPE,'job_board_shortlist');assert.equal(process.env.GITHUB_SHA,process.env.APPROVED_SHA);
    assert.equal(process.env.EXPECTED_VERSION,BASELINE_VERSION);assert.equal(process.env.EXPECTED_DEPLOYMENT,BASELINE_DEPLOYMENT);
    assert.ok(process.env.GITHUB_ENV&&process.env.RUNNER_TEMP);
  }
  const sha=test?FEATURE_SOURCE:(process.env.GITHUB_SHA||git(repo,'rev-parse','HEAD').toString().trim()),parent=mkdtempSync(join(process.env.RUNNER_TEMP||tmpdir(),'job-board-shortlist-'));
  try{
    const result=prepareShortlistSource({repository:repo,directory:join(parent,'source'),sourceSha:sha,
      baselineBuild:config=>buildArtifact(config,join(parent,'baseline-build')),
      candidateBuild:config=>buildArtifact(config,join(parent,'candidate-build'))});
    console.log(JSON.stringify(result.receipt));
    if(!test){
      writeFileSync(join(process.env.RUNNER_TEMP,'job-board-shortlist-source-receipt.json'),JSON.stringify(result.receipt,null,2));
      appendFileSync(process.env.GITHUB_ENV,'IMMIGRATE_RELEASE_CONFIG='+result.config+'\n');
    }
  }finally{if(test)rmSync(parent,{recursive:true,force:true});}
}
