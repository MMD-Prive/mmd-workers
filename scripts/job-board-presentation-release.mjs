import { isDeepStrictEqual } from 'node:util';
// #3648. Apply only the reviewed presentation changes to four pinned live modules.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ACCOUNT, activeVersion, uploadMetadata, versionConfiguration, validateSourceState } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';
import { decodeVersionModule } from './admin-job-board-matching-release.mjs';
import { jobBoardOwnerRequest } from '../admin-worker/src/job-board-owner-request.js';
import { applicantMatchingScript } from '../admin-worker/src/applicant-matching-page.js';

const sha = process.env.GITHUB_SHA;
const digest = s => createHash('sha256').update(s).digest('hex');
const read = path => readFileSync(path, 'utf8');
const publicCode = read('public-access-worker/src/public-job-board-v2.js');
const continuation = read('public-access-worker/src/job-board-curated-continuation.js').replace(/^export /gm,'');
assert.ok(continuation.includes('data-continuation-ack') && continuation.includes('future_matching_consent'));

const page = read('partner-shortlist-worker/src/curated-presentation-page.js').replace(/^export /gm,'');
const binding = read('admin-worker/src/job-board-owner-request-create.js').match(/^function binding\([^]*?^\}/m)[0];
const nav = read('immigrate-worker/src/internal-pages.ts').match(/<nav class="jb-navigation".*?<\/nav>/)[0];
const check = publicCode.slice(publicCode.indexOf('  if (input.source_job_id != null) {'), publicCode.indexOf('  const reviewed = new Set(["candidate_pending_owner"'));
assert.ok(check.length < 1000 && check.includes('curated_job_completed'));
assert.ok(binding.includes('curated_source:') && nav.includes('Presentation'));
assert.ok(page.includes('Expired Session') && page.includes('690 บาท') && page.includes('mmd_member'));
const ownerHtml = jobBoardOwnerRequest();
assert.ok(ownerHtml.includes(applicantMatchingScript));
function once(s, from, to) {
  assert.equal(s.split(from).length, 2, 'missing or ambiguous marker ' + from.slice(0,50));
  return s.replace(from, () => to);
}
function span(s, start, end, replacement) {
  const at = s.indexOf(start), until = s.indexOf(end, at);
  assert.ok(at >= 0 && until > at && at === s.lastIndexOf(start));
  return s.slice(0,at) + replacement + s.slice(until+end.length);
}
function patch(name, s) {
  switch (name) {
    case 'public-access-worker': {
      const marker = 'const reviewed = /* @__PURE__ */ new Set(["candidate_pending_owner"';
      s = once(s, marker, check + marker);
      s = once(s, 'for (const [name, max] of Object.entries(limits)) {\n    const value = input.extras[name] ?? "";',
        'if (Object.keys(input.extras).length === 0) return {operation_id: input.operation_id, future_matching_consent: input.future_matching_consent, extras};\n  for (const [name, max] of Object.entries(limits)) {\n    const value = input.extras[name] ?? "";');
      const names = '{curatedContinuationBootstrap,curatedContinuationMarkup}';
      return span(s, '// src/job-board-curated-continuation.js', '__name(mountCuratedContinuation, "mountCuratedContinuation");', 'const '+names+' = (()=>{\n'+continuation+'\nreturn '+names+';})();');
    }
    case 'partner-shortlist-worker': {
      s = once(s, 'audience: value.audience,', 'audience: value.audience, ...(value.sourceJobId ? {source_job_id:value.sourceJobId} : {}),');
      s = once(s, 'fail(response.status === 409', 'if (response.status === 410 && data?.error === "curated_job_completed") fail("session_expired", 410);\n    fail(response.status === 409');
      s = once(s, 'await Promise.all([assertRequestActive(env, value), assertSources(env, value)]);', 'await assertRequestActive(env, value); await assertSources(env, value);');
      s = once(s, 'return finalizedResponse(env, h, value, participant.id, true);\n    }\n    await assertAccessible(env, value);', 'return finalizedResponse(env, h, value, participant.id, true);\n    }');
      s = once(s, 'if (participant.role !== "primary") fail("primary_participant_required", 403);\n    if (value.finalization) {', 'if (participant.role !== "primary") fail("primary_participant_required", 403);\n    await assertAccessible(env, value);\n    if (value.finalization) {');
      const names = '{curatedPresentationPage, CURATED_BANGKOK_EVENING_IMAGE, CURATED_PRESENT_HERO, CURATED_SELECTION_HERO}';
      s = span(s, 'var CURATED_BANGKOK_EVENING_IMAGE =', '__name(mount, "mount");', 'const '+names+' = (()=>{\n'+page+'\nreturn '+names+';})();');
      return once(s, ' + CURATED_BANGKOK_EVENING_IMAGE + ', ' + CURATED_BANGKOK_EVENING_IMAGE + " " + CURATED_PRESENT_HERO + " " + CURATED_SELECTION_HERO + ');
    }
    case 'admin-worker': {
      s = span(s, 'function binding(record, payload = recordPayload(record)) {', '__name(binding, "binding");', binding);
      s = span(s, 'var applicantMatchingScript = String.raw\u0060', '\u0060;', 'var applicantMatchingScript = '+JSON.stringify(applicantMatchingScript)+';');
      s = once(s, 'card.append(kenjiFollowup(item3));\n    if (item3.sourcing) {', `card.append(kenjiFollowup(item3));\n    if (item3.source_job_id) {
        const link = node('a','เปิดงานใน Job Board');
        link.href='/internal/admin/jobs/job-board?job_id='+encodeURIComponent(item3.source_job_id);
        card.append(link);
      }
      if (item3.sourcing && !item3.source_job_id) {`);
      return once(s, 'if (item3.audience === "public" && item3.canonical_client_id) {', 'if (item3.audience === "public" && item3.canonical_client_id && !item3.source_job_id) {');
    }
    case 'immigrate-worker':
      s = once(s, s.match(/<p>[^<>]+<\/p>(?=<button type="button" id="jb-review-save">)/)[0],
        read('admin-worker/src/job-board-candidate-review.js').match(/<p>[^<>]+<\/p>(?=<button type="button" id="jb-review-save">)/)[0]);
      s = span(s, 'function jobBoardOwnerRequest() {', '__name(jobBoardOwnerRequest, "jobBoardOwnerRequest");', 'function jobBoardOwnerRequest(){ return '+JSON.stringify(ownerHtml)+'; }');
      return span(s, '<nav class="jb-navigation"', '</nav>', nav);
    default: throw Error('unapproved worker');
  }
}

const pins = [
  {
    "name": "public-access-worker",
    "deploy": "fd8bd1cb-6458-475b-9964-514290413b0d",
    "base": "d45801bf-a2a3-4182-ac72-82f21131b8e5",
    "entry": "index.js",
    "hash": "f4866d8be5c748eccd21225e4c6b8ae2f2c8bdb2ebf8ad3573ed3a556368a6bb",
    "count": 12
  },
  {
    "name": "partner-shortlist-worker",
    "deploy": "52348d7d-cf11-430c-90c6-ae824a88a301",
    "base": "23562235-92e1-4ce8-8836-1b46353e909b",
    "entry": "worker.js",
    "hash": "7c0c1a4914244c60919956bd5054e4bbf61ffedd168dd696b189e0995f46c257",
    "count": 5
  },
  {
    "name": "admin-worker",
    "deploy": "fe8f43f4-3605-425c-8907-01e3367c7d03",
    "base": "bc51492f-e621-40cd-b457-ef617d0003a4",
    "entry": "worker.js",
    "hash": "13ed19d5927802b665b01bb8d67cbbdbb5bc8aed31fb1da2d3649335cbd08e9b",
    "count": 153
  },
  {
    "name": "immigrate-worker",
    "deploy": "f6866d06-04ba-4af8-b4a8-707319e8ae53",
    "base": "8222041d-94b9-421f-aea0-81c3a1a1006a",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "5fa3692e8db61124352a381952906704c83041e8a5bccd35f6e6eebfc14d9b04",
    "count": 36
  }
];
async function approve() {
  assert.equal(process.env.PRODUCTION_APPROVED,'true');
  assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
  await verifyProductionApproval(process.env);
  assert.ok((await inspectEnvironment(process.env)).ready);
  const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
  validateSourceState({expectedSha:sha, headSha:git('rev-parse','HEAD'), dirtyStatus:git('status','--porcelain=v1','--untracked-files=all')});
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
  const save = () => writeFileSync(join(process.env.RUNNER_TEMP,'job-board-presentation-receipt.json'),JSON.stringify({sha,receipts},null,2),{mode:0o600});
  const jobs = [];
  for (const pin of pins) {
    const {name,base,entry,deploy,hash,count} = pin;
    const {api,moduleFor,verify} = client(pin);
    await verify(deploy,base,base);
    const version = await api('/versions/'+base);
    assert.equal(version.id,base);
    assert.equal(version.resources.bindings.length,count);
    const original = await moduleFor(base);
    assert.equal(digest(original),hash);
    const code = patch(name,original.toString('utf8'));
    assert.notEqual(digest(code),hash);
    execFileSync(process.execPath,['--input-type=module','--check'],{input:code,stdio:['pipe','ignore','ignore']});
    const copy = structuredClone(version);
    const assets = copy.resources.script_runtime.assets;
    if (assets) {
      assert.equal(name,'immigrate-worker');
      assert.ok(copy.resources.bindings.some(b=>b.name==='ASSETS'&&b.type==='assets'));
      delete copy.resources.script_runtime.assets;
    }
    const metadata = {...uploadMetadata(copy,sha),main_module:entry,...(assets?{keep_assets:true}:{})};
    metadata.annotations['workers/message']='Job Board presentation #3648 only; baseline='+base;
    const receipt = {...pin, candidate:digest(code)};
    receipts.push(receipt);
    jobs.push({pin,api,verify,moduleFor,version,code,metadata,receipt});
  }
  save();
  await approve();
  // Upload and read back ALL four immutable versions before moving any traffic.
  for (const {pin,api,verify,moduleFor,version,code,metadata,receipt} of jobs) {
    await verify(pin.deploy,pin.base,pin.base);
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
    await verify(pin.deploy,pin.base,receipt.uploaded);
    const response = await api('/deployments',JSON.stringify({strategy:'percentage',versions:[{version_id:receipt.uploaded,percentage:100}]}));
    receipt.deployment=response.id; save();
    await verify(response.id,receipt.uploaded,receipt.uploaded);
    assert.equal(digest(await moduleFor(receipt.uploaded)),receipt.candidate);
    console.log(pin.name+' verified '+receipt.uploaded);
  }
}
if(process.argv[2]==='--execute-approved') await release();
else {
  assert.equal(process.argv[2],'--test-bundle');
  execFileSync(process.execPath,['--input-type=module','--check'],{input:page});
  execFileSync(process.execPath,['--input-type=module','--check'],{input:continuation});
  console.log('Job Board participant page, owner binding and embedded matching controls verified.');
}
