// Release #3658 only over the exact #3650 artifacts. No full Worker rebuild.
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ACCOUNT, activeVersion, uploadMetadata, versionConfiguration, validateSourceState } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { decodeVersionModule } from './admin-job-board-matching-release.mjs';
import { applicantMatchingScript } from '../admin-worker/src/applicant-matching-page.js';
import { jobBoardCandidateReview } from '../admin-worker/src/job-board-candidate-review.js';

const sha=process.env.GITHUB_SHA;
const digest=s=>createHash('sha256').update(s).digest('hex');
const read=path=>readFileSync(path,'utf8');
const admin=read('admin-worker/src/job-board-owner-publish.js');
const publicSource=read('public-access-worker/src/broadcast-owner-store.js');
const partnerSource=read('partner-shortlist-worker/src/curated-presentation.js');
const reviewHtml=jobBoardCandidateReview();
const once=(s,from,to)=>{
  assert.equal(s.split(from).length,2,'missing or ambiguous anchor '+from.slice(0,70));
  return s.replace(from,()=>to);
};
function section(s,start,end){
  const a=s.indexOf(start),b=s.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a&&a===s.lastIndexOf(start),'scope not found: '+start);
  return s.slice(a,b);
}
function within(s,start,end,edit){
  const old=section(s,start,end),next=edit(old);
  assert.notEqual(old,next);
  return once(s,old,next);
}
const publicHelpers=section(publicSource,'const screeningKey =','function countCandidatePage(').replace(/\bROOT\b/g,'ROOT2').replace(/\bfail\(/g,'fail3(');
const publicScreen=section(publicSource,'  const screening =','  const reviewUpdate =').replace(/\bROOT\b/g,'ROOT2').replace(/\bfail\(/g,'fail3(');
const adminPath=section(admin,'const SCREENING_PATH =','export function isAdminBroadcastReadRequest');
const adminResponse=section(admin,'    if (path.endsWith("/screening"))','    if (path.endsWith("/owner-review"))').replace(/\bjson\(/g,'json99(');
const adminBody=section(admin,'    if (screening) {','    if (!body || !["unknown"').replace(/\bjson\(/g,'json99(');
assert.deepEqual(partnerSource.match(/^import .*$/gm),['import {constantTimeEqual} from "../../payments-worker/lib/payment-primitives.js";']);
assert.deepEqual([...partnerSource.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]),['isCuratedPath','handleCurated']);
const partnerWrap=source=>'const {isCuratedPath,handleCurated} = (()=>{\n'+source.replace(/^import .*$/gm,'').replace(/^export /gm,'')+'\nreturn {isCuratedPath,handleCurated};})();\n\n';
const candidateHTML='function jobBoardCandidateReview(){return '+JSON.stringify(reviewHtml)+';}\n\n';
const matchingVar='var applicantMatchingScript = '+JSON.stringify(applicantMatchingScript)+';\n\n';
assert.ok(reviewHtml.includes('jbScreening')&&reviewHtml.includes('แก้รายชื่อ Presentation')&&reviewHtml.includes('model_telegram_status'));
export function patch(name,s){
  if(name==='public-access-worker')return within(s,'// src/broadcast-owner-store.js','// ../shared/model-job-board-links.mjs',m=>{
    m=once(m,'function countCandidatePage(',publicHelpers+'function countCandidatePage(');
    m=once(m,'  const reviewUpdate =',publicScreen+'  const reviewUpdate =');
    m=once(m,'return withJobBoardTelegramContact(env, view);','return withJobBoardTelegramContact(env, await withScreening(env, view));');
    return once(m,'candidates: await api.listApplications(env, jobId)','candidates: await Promise.all((await api.listApplications(env, jobId)).map(row => withScreening(env, row)))');
  });
  if(name==='partner-shortlist-worker')return within(s,'// src/curated-presentation.js\n','// src/index.js',m=>{
    const baseline=execFileSync('git',['show','6982f8efeea31ee186bcd308556889ea9bcce17a:partner-shortlist-worker/src/curated-presentation.js'],{encoding:'utf8'});
    // Exact prior #3650 module; no other selection behavior can be introduced by a stale overlay.
    assert.equal(m,'// src/curated-presentation.js\n'+partnerWrap(baseline));
    return '// src/curated-presentation.js\n'+partnerWrap(partnerSource);
  });
  if(name==='admin-worker'){
    s=within(s,'// ../source/admin-worker/src/job-board-owner-publish.js','// ../source/admin-worker/src/applicant-matching.js',m=>{
      m=once(m,'function isAdminBroadcastReadRequest(path, method) {',adminPath+'function isAdminBroadcastReadRequest(path, method) {');
      m=once(m,'method === "POST" && OWNER_REVIEW_PATH.test(path)','method === "POST" && (OWNER_REVIEW_PATH.test(path) || SCREENING_PATH.test(path))');
      m=once(m,'    if (path.endsWith("/owner-review")) {',adminResponse+'    if (path.endsWith("/owner-review")) {');
      m=once(m,'    if (!match) return json99({ ok: false, error: "not_found" }, 404);','    const screening = SCREENING_PATH.exec(url.pathname);\n    if (!match && !screening) return json99({ ok: false, error: "not_found" }, 404);');
      return once(m,'    if (!body || !["unknown", "real", "qa"].includes(body.kind)',adminBody+'    if (!body || !["unknown", "real", "qa"].includes(body.kind)');
    });
    s=within(s,'// ../source/admin-worker/src/applicant-matching.js','// ../source/admin-worker/src/applicant-matching-page.js',m=>once(m,'|| row.application_kind === "direct_contact"','|| row.owner_screening?.excluded === true || row.application_kind === "direct_contact"'));
    return within(s,'var applicantMatchingScript = ','// ../source/admin-worker/src/by-your-request-admin.js',()=>matchingVar);
  }
  if(name==='immigrate-worker')return within(s,'function jobBoardCandidateReview(){return ','// src/internal-pages.ts',()=>candidateHTML);
  throw Error('unapproved worker');
}

const pins = [
  {
    "name": "public-access-worker",
    "deploy": "1cd24129-9e68-4607-ba61-1415f7aeba14",
    "base": "06a4558c-c185-42b9-aae6-caf55c35f06c",
    "latest": "06a4558c-c185-42b9-aae6-caf55c35f06c",
    "entry": "index.js",
    "hash": "e43b5a6139031a46f3664bfefeb351aad9d6224f7f8bc59aa454154db0187937",
    "count": 12,
    "expected": "855402ff3bad7feaf65cfdddc3fe36f98405ad8f73677797baf62fdb0f82046b"
  },
  {
    "name": "partner-shortlist-worker",
    "deploy": "61b4a927-2fe5-4527-82a8-30d1c7f3afc9",
    "base": "8b692455-1812-4ec2-9580-5f591814a21b",
    "latest": "8b692455-1812-4ec2-9580-5f591814a21b",
    "entry": "worker.js",
    "hash": "583df4cab8638afcfe6c5aba11a417a22ab5b0aedf888d68e8a3cde156f36967",
    "count": 5,
    "expected": "4f51c0df2c22d770aa16d9978726474188af564ebafdfedb9b71870ca54654bd"
  },
  {
    "name": "admin-worker",
    "deploy": "d296b7b7-004e-40a6-b7c1-d7186bbe7a63",
    "base": "f055fc4a-42b8-49e9-8e32-3c1a48e98bb4",
    "latest": "f055fc4a-42b8-49e9-8e32-3c1a48e98bb4",
    "entry": "worker.js",
    "hash": "cc476f56970b050cab4336408622bada80c7056198062131bd497f6f42d24575",
    "count": 153,
    "expected": "f6226f9a00411c9b9af7c7e5415c6f633adb078414a7df95ea2aa59a91a11429"
  },
  {
    "name": "immigrate-worker",
    "deploy": "20947312-577b-496c-af89-786cd7766ffd",
    "base": "baeb6f46-fbc7-4418-a690-f921ee1ba9d1",
    "latest": "baeb6f46-fbc7-4418-a690-f921ee1ba9d1",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "4d2d2774f9ad62a049794ea70d0958d000ca3c4adc8488d23cd966bb60794280",
    "count": 36,
    "expected": "cbb8d08d18ee28810486eb88ba448f82f74c07845638a2f39117578a35b300eb"
  }
];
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
  assert.ok(pins.includes(pin));
  const root = '/accounts/'+ACCOUNT+'/workers/';
  async function api(suffix,body) {
    const method = body ? 'POST' : 'GET';
    if (body) assert.ok(['/versions?bindings_inherit=strict','/deployments'].includes(suffix));
    const path = (suffix.includes('?include=modules') ? 'workers/' : 'scripts/') + name + suffix;
    const headers = {Authorization: 'Bearer '+process.env.CLOUDFLARE_API_TOKEN};
    if (typeof body === 'string') headers['Content-Type']='application/json';
    const response = await fetch('https://api.cloudflare.com/client/v4'+root+path,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(60000)});
    const result = await response.json();
    assert.ok(response.ok && result.success, name+' '+method+' '+suffix+' HTTP '+response.status+' '+(result.errors||[]).map(e=>e.code).join(','));
    return result.result;
  }
  const moduleFor = async id => decodeVersionModule(await api('/versions/'+id+'?include=modules,sourcemaps'),id,entry);
  async function verify(deployment,active,latest) {
    const current = (await api('/deployments')).deployments[0];
    assert.equal(current.id,deployment);
    assert.equal(activeVersion(current),active);
    assert.equal((await api('/versions')).items[0].id,latest);
  }
  return {api,moduleFor,verify};
}

async function release() {
  await approve();
  const receipts = [];
  const save = () => writeFileSync(join(process.env.RUNNER_TEMP,'job-board-screening-receipt.json'),JSON.stringify({sha,receipts},null,2),{mode:0o600});
  const jobs = [];
  for (const pin of pins) {
    const {name,base,entry,deploy,hash,count} = pin;
    const {api,moduleFor,verify} = client(pin);
    await verify(deploy,base,pin.latest);
    const version = await api('/versions/'+base);
    assert.equal(version.id,base);
    assert.equal(version.resources.bindings.length,count);
    const original = await moduleFor(base);
    assert.equal(digest(original),hash);
    const code = patch(name,original.toString('utf8'));
    assert.notEqual(digest(code),hash);
    assert.equal(digest(code),pin.expected,name+' differs from tested Job Board candidate');
    execFileSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
    const copy = structuredClone(version);
    const assets = copy.resources.script_runtime.assets;
    if (assets) {
      assert.equal(name,'immigrate-worker');
      assert.ok(copy.resources.bindings.some(b=>b.name==='ASSETS'&&b.type==='assets'));
      delete copy.resources.script_runtime.assets;
    }
    const metadata = {...uploadMetadata(copy,sha),main_module:entry,...(assets?{keep_assets:true}:{})};
    metadata.annotations['workers/message']='Job Board reversible screening and roster edit #3658; baseline='+base;
    const receipt = {...pin, candidate:digest(code)};
    receipts.push(receipt);
    jobs.push({pin,api,verify,moduleFor,version,code,metadata,receipt});
  }
  save();
  await approve();
  assert.equal(jobs.length,4);
  // Backend authorities first, then Admin API and owner UI. Upload every candidate before traffic moves.
  for (const {pin,api,verify,moduleFor,version,code,metadata,receipt} of jobs) {
    await verify(pin.deploy,pin.base,pin.latest);
    const form = new FormData();
    form.set('metadata', JSON.stringify(metadata));
    form.set(pin.entry,new Blob([code],{type:'application/javascript+module'}),pin.entry);
    const {id} = await api('/versions?bindings_inherit=strict',form);
    assert.match(id,/^[a-f0-9-]{36}$/);
    receipt.uploaded=id; save();
    const uploaded = await api('/versions/'+id);
    assert.ok(isDeepStrictEqual(versionConfiguration(uploaded),versionConfiguration(version)),pin.name+' configuration drift');
    assert.equal(digest(await moduleFor(id)),receipt.candidate);
  }
  await approve();
  for (const {pin,verify,receipt} of jobs) await verify(pin.deploy,pin.base,receipt.uploaded);
  for (const {pin,api,verify,moduleFor,receipt} of jobs) {
    await approve();
    // Detect another release touching any member of this coordinated set.
    for(const job of jobs) await job.verify(job.receipt.deployment || job.pin.deploy,job.receipt.deployment ? job.receipt.uploaded : job.pin.base,job.receipt.uploaded);
    const response = await api('/deployments',JSON.stringify({strategy:'percentage',versions:[{version_id:receipt.uploaded,percentage:100}]}));
    receipt.deployment=response.id; save();
    await verify(response.id,receipt.uploaded,receipt.uploaded);
    assert.equal(digest(await moduleFor(receipt.uploaded)),receipt.candidate);
    console.log(pin.name+' verified '+receipt.uploaded);
  }
  for(const job of jobs) await job.verify(job.receipt.deployment,job.receipt.uploaded,job.receipt.uploaded);
}
if(process.argv[2]==='--execute-approved') await release();
else if(process.argv[2]==='--test-bundle'){
  for(const source of [publicHelpers, 'async function fixture(request,env,api,action){'+publicScreen+'}', adminPath, 'function fixture(path,data,body){'+adminResponse+'}', 'async function fixture(screening,body,request,env,actor){'+adminBody+'}', partnerWrap(partnerSource), candidateHTML, matchingVar])
    execFileSync(process.execPath,['--input-type=module','--check'],{input:source});
  assert.equal(pins.length,4);assert.ok(pins.every(p=>/^[a-f0-9]{64}$/.test(p.hash)&&/^[a-f0-9]{64}$/.test(p.expected)));
  console.log('Screening scoped overlay syntax and exact baseline / candidate manifests verified.');
}
