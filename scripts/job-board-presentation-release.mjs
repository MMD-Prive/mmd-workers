import { isDeepStrictEqual } from 'node:util';
// Job Board #3648 + #3650. Apply only the reviewed presentation changes to four pinned live modules.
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

import { jobBoardCandidateReview } from '../admin-worker/src/job-board-candidate-review.js';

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

function scopedSource(path, imports, names) {
  let code = read(path);
  const lines = code.match(/^import .*$/gm) || [];
  assert.deepEqual(lines, imports, path + ' imports changed');
  const exports = [...code.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m=>m[1]);
  assert.deepEqual(exports, names, path + ' exports changed');
  return code.replace(/^import .*$/gm,'').replace(/^export /gm,'');
}
const publicNames = ['handleCuratedFinalization','handleCuratedContinuation','withCuratedApplication',
  'curatedReleaseTestInternals','handleCuratedQueueNotice','handleCuratedStatusAuthority','handleCuratedQueueResponse'];
const publicRelease = scopedSource('public-access-worker/src/job-board-curated-release.js', [], publicNames);
const partnerNames = ['isCuratedPath','handleCurated'];
const selection = scopedSource('partner-shortlist-worker/src/curated-presentation.js', [
  'import {constantTimeEqual} from "../../payments-worker/lib/payment-primitives.js";'
], partnerNames);
const adminNames = ['JOB_BOARD_CURATED_ADMISSION_PATH','handleJobBoardCuratedAdmission',
  'handleJobBoardCuratedDurableMutation','drainCuratedReleaseNotices'];
const admission = scopedSource('admin-worker/src/job-board-curated-admission.js', [
  "import { resolvePublicCanonicalModel } from './model-first-time-activation.js';",
  "import { PUBLIC_MODEL_REVIEW_FIELDS as F, PUBLIC_MODEL_ASSET_FIELDS as A } from './public-model-application-review.js';",
  "import { dispatchPaymentNotification, drainPaymentNotifications, readPaymentNotification, notificationDigest } from '../../shared/payment-notification-outbox.mjs';"
], adminNames);
const wrap = (names, source) => 'const {' + names + '} = (()=>{\n' + source + '\nreturn {' + names + '};})();\n';
const reviewHtml = jobBoardCandidateReview();
assert.ok(reviewHtml.includes(ownerHtml) && reviewHtml.includes('id="jb-brief-form"') && reviewHtml.includes('model_telegram_status'));
const routes = publicCode.split('\n').filter(line=>/return await handleCuratedQueueNotice\(|return await handleCuratedStatusAuthority\(|return await handleCuratedQueueResponse\(/.test(line));
assert.equal(routes.length,3);
function replaceModule(s,start,end,code) {
  assert.equal(s.split(end).length,2);
  return span(s,start,end,start+'\n'+code+'\n'+end);
}
function patch(name, s) {
  switch (name) {
    case 'public-access-worker': {
      // 008eb4ef already serves #3648 completion checks and the one-checkbox page.
      assert.ok(s.includes('data-continuation-ack') && s.includes('"curated_job_completed"'));
      s = replaceModule(s,'// src/job-board-curated-release.js','// src/job-board-curated-continuation.js',wrap(publicNames,publicRelease));
      const finalize = '      if (path === "/__internal/job-board/curated-finalize")';
      const resume = '    if (parts[0] === "curated")';
      s = once(s,finalize,routes.slice(0,2).join('\n')+'\n'+finalize);
      return once(s,resume,routes[2]+'\n'+resume);
    }
    case 'partner-shortlist-worker': {
      assert.ok(s.includes('async function constantTimeEqual('));
      s = replaceModule(s,'// src/curated-presentation.js','// src/index.js',wrap(partnerNames,selection));
      const names = '{curatedPresentationPage, CURATED_BANGKOK_EVENING_IMAGE, CURATED_PRESENT_HERO, CURATED_SELECTION_HERO}';
      s = span(s, 'var CURATED_BANGKOK_EVENING_IMAGE =', '__name(mount, "mount");', 'const '+names+' = (()=>{\n'+page+'\nreturn '+names+';})();');
      return once(s, ' + CURATED_BANGKOK_EVENING_IMAGE + ', ' + CURATED_BANGKOK_EVENING_IMAGE + " " + CURATED_PRESENT_HERO + " " + CURATED_SELECTION_HERO + ');
    }
    case 'admin-worker': {
      // Preserve the compiled export table and lazy initialization, including the coordinator's circular import.
      const init = 'var ' + adminNames + ';\nvar init_job_board_curated_admission = __esm({\n' +
        '  "../source/admin-worker/src/job-board-curated-admission.js"() {\n' +
        '    init_model_first_time_activation(); init_public_model_application_review(); init_payment_notification_outbox();\n' +
        '    ({' + adminNames + '} = (()=>{\nconst F=PUBLIC_MODEL_REVIEW_FIELDS, A=PUBLIC_MODEL_ASSET_FIELDS;\n' +
        admission + '\nreturn {' + adminNames + '};})());\n  }\n});\n';
      const next = '// ../source/admin-worker/src/model-first-time-activation.js';
      s = span(s,'function validateReference(input) {',next,init+'\n'+next);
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
    case 'immigrate-worker': {
      // Render the reviewed owner panel, including its existing brief editor and per-applicant notices.
      // The upstream Admin and Public brief handlers are present on the pinned versions.
      s = span(s, 'function jobBoardCandidateReview() {', '__name(jobBoardCandidateReview, "jobBoardCandidateReview");',
        'function jobBoardCandidateReview(){return '+JSON.stringify(reviewHtml)+';}');
      return span(s, '<nav class="jb-navigation"', '</nav>', nav);
    }
    default: throw Error('unapproved worker');
  }
}

// The newer Admin upload is Kenji QA only. Keep the active code as the baseline.
const pins = [
  {
    "name": "admin-worker",
    "expected": "cc476f56970b050cab4336408622bada80c7056198062131bd497f6f42d24575",
    "deploy": "fe8f43f4-3605-425c-8907-01e3367c7d03",
    "base": "bc51492f-e621-40cd-b457-ef617d0003a4",
    "entry": "worker.js",
    "hash": "13ed19d5927802b665b01bb8d67cbbdbb5bc8aed31fb1da2d3649335cbd08e9b",
    "count": 153,
    "latest": "65060882-adf0-4896-97a4-ffcbf83191b6"
  },
  {
    "name": "public-access-worker",
    "expected": "404e34ed2d231cb0ea6adcce30c10e55fc359bd646eb17f3db3de22e9d482a91",
    "deploy": "dcc8ac86-cc15-41db-b74d-ad18397aa87a",
    "base": "008eb4ef-1cdd-47e6-a933-1f2ae967b64f",
    "entry": "index.js",
    "hash": "f5f393a132ac09a1acaf52c969344472eb5a1f83996779761fe2eacc79a3d8c2",
    "count": 12,
    "latest": "008eb4ef-1cdd-47e6-a933-1f2ae967b64f"
  },
  {
    "name": "partner-shortlist-worker",
    "expected": "583df4cab8638afcfe6c5aba11a417a22ab5b0aedf888d68e8a3cde156f36967",
    "deploy": "52348d7d-cf11-430c-90c6-ae824a88a301",
    "base": "23562235-92e1-4ce8-8836-1b46353e909b",
    "entry": "worker.js",
    "hash": "7c0c1a4914244c60919956bd5054e4bbf61ffedd168dd696b189e0995f46c257",
    "count": 5,
    "latest": "23562235-92e1-4ce8-8836-1b46353e909b"
  },
  {
    "name": "immigrate-worker",
    "expected": "4d2d2774f9ad62a049794ea70d0958d000ca3c4adc8488d23cd966bb60794280",
    "deploy": "f6866d06-04ba-4af8-b4a8-707319e8ae53",
    "base": "8222041d-94b9-421f-aea0-81c3a1a1006a",
    "entry": "customer-360-live-ingress-wrapper.js",
    "hash": "5fa3692e8db61124352a381952906704c83041e8a5bccd35f6e6eebfc14d9b04",
    "count": 36,
    "latest": "8222041d-94b9-421f-aea0-81c3a1a1006a"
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
    metadata.annotations['workers/message']='Job Board presentation #3648 + model notices #3650; baseline='+base;
    const receipt = {...pin, candidate:digest(code)};
    receipts.push(receipt);
    jobs.push({pin,api,verify,moduleFor,version,code,metadata,receipt});
  }
  save();
  await approve();
  // Upload and read back ALL four immutable versions before moving any traffic.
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
  for (const src of [wrap(publicNames,publicRelease),wrap(partnerNames,selection),wrap(adminNames,admission)])
    execFileSync(process.execPath,['--input-type=module','--check'],{input:src});
  console.log('Job Board participant page, owner binding and embedded matching controls verified.');
}
