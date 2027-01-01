import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, VERSION_ROOT, activeVersion, uploadMetadata, versionConfiguration } from './member-pages-code-only-release.mjs';
import { readParts, inventory } from './member-pages-renewal-bonus-release.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';

const BASE = 'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b';
const DEPLOYMENT = '503e9d2d-4302-44d3-bad8-6048c473ea1d';
const ENTRY = 'model-console-live-entrypoint.js';
const manifestPath = new URL('./profiles-4030/hashes.json', import.meta.url);
// Append only the reviewed /profiles delta from #4030 (3fc93cf). No rebuild of the live Worker.
const manifestHash = 'fe15c4f59116e3b612eeafc1ce633ff15968187624c54c5db1b0a6b9321450ca';
const manifest = readFileSync(manifestPath);
assert.equal(sha256(manifest), manifestHash);
const suffix = readFileSync(new URL('./profiles-4030/entry-append.txt', import.meta.url));
assert.equal(sha256(suffix), 'cb961ea333aa7bc8596115923475f1c57c1b38ee641ce050f895289a071ce224');
const { before, changes } = JSON.parse(manifest);
assert.equal(Object.keys(before).length, 69);
assert.deepEqual(Object.keys(changes), [ENTRY]);
assert.ok(Object.hasOwn(before, ENTRY));
const after = { ...before, ...changes };

export function verifyParts(parts, expected) {
  assert.equal(parts.length, Object.keys(expected).length);
  assert.ok(parts.every(p => p.content_type === 'application/javascript+module'), 'module type drift');
  assert.deepEqual(Object.fromEntries(parts.map(p => [p.name, sha256(p.bytes)])), expected);
}

export function buildCandidate(parts) {
  verifyParts(parts, before);
  const candidate = parts.map(part => part.name === ENTRY
    ? { ...part, bytes: Buffer.concat([part.bytes, suffix]) } : part);
  verifyParts(candidate, after);
  checkModuleSyntax(candidate.filter(p => p.name === ENTRY));
  return candidate;
}

export async function uploadProfiles({ env, read, upload, approve, save }) {
  assert.equal(env.EXPECTED_VERSION, BASE);
  assert.equal(env.EXPECTED_DEPLOYMENT, DEPLOYMENT);
  const receipt = { worker: 'member-pages-worker', source: '3fc93cfeb9032a184862496056e044f158796fae',
    manifest_sha256: manifestHash, main_sha256: after[ENTRY], base: BASE, deployment: DEPLOYMENT, release_sha: env.APPROVED_SHA };
  async function checkTraffic(latest) {
    const [d, v] = await Promise.all([read(ROOT+'/deployments'), read(ROOT+'/versions')]);
    assert.equal(d.deployments[0].id, DEPLOYMENT);
    assert.equal(activeVersion(d.deployments[0]), BASE);
    assert.equal(v.items[0].id, latest);
    if (latest !== BASE) assert.equal(v.items[1].id, BASE);
  }
  async function parts(id) {
    return readParts(await read(VERSION_ROOT+'/'+id+'?include=modules,sourcemaps'), id);
  }
  await approve();
  await checkTraffic(BASE);
  const version = await read(ROOT+'/versions/'+BASE);
  assert.equal(version.id, BASE);
  assert.equal(version.resources.script.etag, 'e87f555d675c3f352ea25959aa6973e81d2bca32c3287317fb77c05fdb8676f2');
  assert.equal(version.resources.bindings.length, 63);
  const candidate = buildCandidate(await parts(BASE));
  const expected = inventory(candidate);
  const metadata = uploadMetadata(version, env.APPROVED_SHA);
  metadata.main_module = ENTRY;
  delete metadata.annotations['workers/commit_sha'];
  metadata.annotations['workers/message'] = '#4030 profiles 3fc93cf; base='+BASE+'; tooling='+env.APPROVED_SHA;
  const form = new FormData();
  form.set('metadata', JSON.stringify(metadata));
  for (const p of candidate) form.set(p.name, new Blob([p.bytes], {type:p.content_type}), p.name);
  await approve();
  await checkTraffic(BASE);
  save({...receipt, phase:'upload-attempted-outcome-unknown'});
  const { id } = await upload(form);
  assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.notEqual(id, BASE);
  receipt.uploaded_version = id;
  save({...receipt, phase:'uploaded-pending-verification'});
  const uploaded = await read(ROOT+'/versions/'+id);
  assert.equal(uploaded.id, id);
  assert.deepEqual(versionConfiguration(uploaded), versionConfiguration(version));
  const readback = await parts(id);
  verifyParts(readback, after);
  assert.deepEqual(inventory(readback), expected);
  await checkTraffic(id);
  save({...receipt, phase:'verified-upload-only', verified_modules:readback.length,
    unchanged_modules:68, verified_sha256:after, traffic_percent_on_base:100});
}

async function main(env) {
  assert.deepEqual(process.argv.slice(2), ['--upload-approved']);
  const file = 'scripts/profiles-4030/hashes.json';
  const policy = {...env, CARE_BACK_WORKER:'member-pages-worker', PATCH_MANIFEST:file,
    EXPECTED_MANIFEST_SHA256:manifestHash, EXPECTED_MODULE_SHA256:before[ENTRY]};
  validateReleaseInputs(policy, 'execute-approved');
  const read = createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN);
  const write = createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, {allowWrites:true});
  await uploadProfiles({env, read, upload:form=>write(ROOT+'/versions?bindings_inherit=strict',{method:'POST',body:form}),
    approve:async()=>{await verifyPolicyCheckout(policy,resolve(file)); await verifyOwnerApproval(env);},
    save:r=>writeFileSync(join(env.RUNNER_TEMP,'member-pages-profiles-4030-receipt.json'),JSON.stringify(r,null,2),{mode:0o600})});
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(()=>{console.error('Profiles upload stopped. Inspect the receipt before any new dispatch.');process.exitCode=1;});
}
