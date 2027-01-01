// #4040 exact code-only recovery patch. No network requests on import.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, VERSION_ROOT, ZONE, activeVersion, uploadMetadata, versionConfiguration } from './member-pages-code-only-release.mjs';
import { readParts, inventory } from './member-pages-renewal-bonus-release.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';

const FILE='scripts/recovery-4040/hashes.json';
const HASH='e27923fb870457de509a67f031dc1e3ed24e72189a363885ab6bb693e144e9b6';
const raw=readFileSync(new URL('./recovery-4040/hashes.json', import.meta.url));
assert.equal(sha256(raw),HASH,'reviewed manifest drift');
const M=JSON.parse(raw);
const ENTRY='model-console-live-entrypoint.js';
const READS='member-reads-3522.mjs';
const CHANGED=[ENTRY,READS].sort();
assert.equal(M.version,'8ab294d4-6860-4885-bacc-be19486266eb');
assert.equal(M.deployment,'141fe125-fc09-4b7e-a584-ee48b4a7c257');
assert.equal(M.source,'bfd4f4c7f138bb5852a81440e3ee80de92d38139');
assert.equal(M.main,ENTRY);
assert.equal(Object.keys(M.before).length,69);
assert.deepEqual(Object.keys(M.before).sort(),Object.keys(M.after).sort());
assert.deepEqual(Object.keys(M.before).filter(n=>M.before[n]!==M.after[n]).sort(),CHANGED);
const escapeUnicode=s=>Array.from(s,c=>c.charCodeAt(0)>127?'\\u'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'):c).join('');
export function patchPairs(name) {
  assert.ok(CHANGED.includes(name),'unexpected patch module');
  const entry=name===ENTRY;
  const pairs=[
    ['evidence.length < 1 || evidence.length > 2','evidence.length < 1',entry?3:1],
    [escapeUnicode('กรอกข้อมูลเดิม 1–2 อย่างเพื่อให้เปอร์ช่วยตรวจบัญชีครับ'),escapeUnicode('กรอกข้อมูลเดิมอย่างน้อย 1 ช่องเพื่อให้เปอร์ช่วยตรวจบัญชีครับ'),entry?2:1],
    [escapeUnicode('กรอก 1–2 อย่างที่เคยให้ไว้: อีเมล / เบอร์ / ชื่อเล่นหรือนามแฝง แล้วกด Verify'),escapeUnicode('กรอกอย่างน้อย 1 ช่องที่เคยให้ไว้ (กรอกได้ครบทั้ง 3 ช่อง): อีเมล / เบอร์ / ชื่อเล่นหรือนามแฝง แล้วกด Verify'),1],
  ];
  if(entry)pairs.push(['กรอกข้อมูลที่เคยใช้สมัคร 1–2 อย่าง เพื่อให้เปอร์ตรวจบัญชีเดิมครับ','กรอกข้อมูลที่เคยใช้สมัครอย่างน้อย 1 ช่อง (กรอกได้ครบทั้ง 3 ช่อง) เพื่อให้เปอร์ตรวจบัญชีเดิมครับ',1],['กรุณากรอกข้อมูลเดิม 1–2 อย่างครับ','กรุณากรอกข้อมูลเดิมอย่างน้อย 1 ช่องครับ',1]);
  return pairs;
}
export function patchModule(name,original) {
  const text=original.toString('utf8');
  assert.deepEqual(Buffer.from(text),original,'invalid UTF-8 module');
  let out=text;
  for(const [old,next,count] of patchPairs(name)){
    assert.equal(out.split(old).length-1,count,'reviewed source occurrence drift: '+name);
    out=out.replaceAll(old,next);
  }
  // The baseline hash and candidate hash make this transformation exact.
  return Buffer.from(out);
}
function verifyParts(parts,expected){
  assert.equal(parts.length,69);
  assert.ok(parts.every(p=>p.content_type==='application/javascript+module'),'module type drift');
  assert.equal(new Set(parts.map(p=>p.name)).size,parts.length);
  assert.deepEqual(Object.fromEntries(parts.map(p=>[p.name,sha256(p.bytes)])),expected);
}
export function buildCandidate(parts){
  verifyParts(parts,M.before);
  const next=parts.map(p=>CHANGED.includes(p.name)?{...p,bytes:patchModule(p.name,p.bytes)}:p);
  verifyParts(next,M.after);
  checkModuleSyntax(next.filter(p=>CHANGED.includes(p.name)));
  return next;
}
export async function release4040({env,read,write,approve,save}){
  assert.equal(env.EXPECTED_VERSION,M.version);
  assert.equal(env.EXPECTED_DEPLOYMENT,M.deployment);
  const receipt={worker:'member-pages-worker',source:M.source,release_sha:env.APPROVED_SHA,manifest_sha256:HASH,base:M.version,previous_deployment:M.deployment};
  const record=phase=>save({...receipt,phase});
  const sort=value=>Array.isArray(value)?value.map(sort):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,sort(value[k])])):value;
  const ordered=values=>values.map(sort).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  async function snapshot(){
    const [d,v,settings,routes,schedules,subdomain]=await Promise.all([read(ROOT+'/deployments'),read(ROOT+'/versions'),read(ROOT+'/script-settings'),read('/zones/'+ZONE+'/workers/routes'),read(ROOT+'/schedules'),read(ROOT+'/subdomain')]);
    assert.ok(Array.isArray(routes)&&Array.isArray(schedules?.schedules),'incomplete boundary');
    return {deployment:d.deployments[0],latest:v.items[0]?.id,previous:v.items[1]?.id,boundary:sort({settings,routes:ordered(routes),schedules:ordered(schedules.schedules),subdomain})};
  }
  const parts=async id=>readParts(await read(VERSION_ROOT+'/'+id+'?include=modules,sourcemaps'),id);
  await approve();
  const before=await snapshot();
  assert.equal(before.deployment.id,M.deployment);assert.equal(activeVersion(before.deployment),M.version);assert.equal(before.latest,M.version);
  const assertBoundary=async (deployment,version,latest)=>{const d=await snapshot();assert.equal(d.deployment.id,deployment);assert.equal(activeVersion(d.deployment),version);assert.equal(d.latest,latest);assert.deepEqual(d.boundary,before.boundary);return d};
  const version=await read(ROOT+'/versions/'+M.version);
  assert.equal(version.id,M.version);assert.equal(version.resources.bindings.length,63);
  const config=versionConfiguration(version);
  const candidate=buildCandidate(await parts(M.version));
  const expected=inventory(candidate);
  const metadata=uploadMetadata(version,env.APPROVED_SHA);
  metadata.main_module=ENTRY;delete metadata.annotations['workers/commit_sha'];
  metadata.annotations['workers/message']='#4040 recovery; base='+M.version+'; tooling='+env.APPROVED_SHA;
  const form=new FormData();form.set('metadata',JSON.stringify(metadata));
  for(const p of candidate)form.set(p.name,new Blob([p.bytes],{type:p.content_type}),p.name);
  await approve();await assertBoundary(M.deployment,M.version,M.version);
  record('upload-attempted-outcome-unknown');
  const uploaded=await write(ROOT+'/versions?bindings_inherit=strict',{method:'POST',body:form});
  assert.match(uploaded.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);assert.notEqual(uploaded.id,M.version);
  receipt.uploaded_version=uploaded.id;record('uploaded-pending-verification');
  const verify=async()=>{const v=await read(ROOT+'/versions/'+uploaded.id);assert.equal(v.id,uploaded.id);assert.deepEqual(versionConfiguration(v),config);const p=await parts(uploaded.id);verifyParts(p,M.after);assert.deepEqual(inventory(p),expected);};
  await verify();receipt.verified_modules=69;receipt.unchanged_modules=67;record('verified-upload');
  await approve();const pre=await assertBoundary(M.deployment,M.version,uploaded.id);assert.equal(pre.previous,M.version);
  record('promotion-attempted-outcome-unknown');
  const promoted=await write(ROOT+'/deployments',{method:'POST',body:JSON.stringify({strategy:'percentage',versions:[{version_id:uploaded.id,percentage:100}]})});
  assert.match(promoted.id,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);assert.notEqual(promoted.id,M.deployment);
  receipt.deployment=promoted.id;record('promoted-pending-verification');
  const d=await read(ROOT+'/deployments/'+promoted.id);assert.equal(d.id,promoted.id);assert.equal(activeVersion(d),uploaded.id);
  await assertBoundary(promoted.id,uploaded.id,uploaded.id);await verify();receipt.traffic_percent=100;record('verified-promotion');
}
async function main(env){
  assert.deepEqual(process.argv.slice(2),['--execute-approved']);
  const policy={...env,CARE_BACK_WORKER:'member-pages-worker',PATCH_MANIFEST:FILE,EXPECTED_MANIFEST_SHA256:HASH,EXPECTED_MODULE_SHA256:M.before[ENTRY]};
  validateReleaseInputs(policy,'execute-approved');
  const sourceCheck=()=>verifyPolicyCheckout(policy,resolve(FILE));
  await release4040({env,read:createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN),write:createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN,{allowWrites:true}),approve:async()=>{await sourceCheck();await verifyOwnerApproval(env);},save:r=>writeFileSync(resolve(env.RUNNER_TEMP,'member-pages-recovery-4040-receipt.json'),JSON.stringify(r,null,2),{mode:0o600})});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main(process.env).catch(()=>{console.error('Recovery #4040 release stopped; inspect sanitized receipt and traffic before new dispatch.');process.exitCode=1;});
