import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, VERSION_ROOT, activeVersion, uploadMetadata, versionConfiguration } from './member-pages-code-only-release.mjs';
import { readParts, inventory } from './member-pages-renewal-bonus-release.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';

const BASE = '40d363cd-8327-4b91-9ad8-c7756df9a303';
const DEPLOYMENT = '38e0fec1-6049-41fa-b89b-8ec41008d7fc';
const ENTRY = 'model-console-live-entrypoint.js';
const manifestPath = new URL('./points-4022/hashes.json', import.meta.url);
const patch = readFileSync(new URL('./points-4022/runtime.patch', import.meta.url));
const { before, changes } = JSON.parse(readFileSync(manifestPath));
const after = { ...before, ...changes };
assert.equal(Object.keys(before).length, 69);
assert.equal(Object.keys(changes).length, 4);
assert.equal(Object.keys(after).length, 69);
assert.equal(sha256(patch), 'd44afdae6945fb19ba4be62ca5b7b9020463e7897ad1c29812954480b0390de7');

export function verifyParts(parts, expected) {
  assert.equal(parts.length, Object.keys(expected).length);
  assert.deepEqual(Object.fromEntries(parts.map(p => [p.name, sha256(p.bytes)])), expected);
}

export function buildCandidate(parts) {
  verifyParts(parts, before);
  const dir = mkdtempSync(join(tmpdir(), 'points-4022-'));
  try {
    for (const p of parts.filter(p => Object.hasOwn(changes, p.name))) {
      const filename = join(dir, p.name);
      mkdirSync(dirname(filename), { recursive: true });
      writeFileSync(filename, p.bytes);
    }
    execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd: dir, input: patch });
    const candidate = parts.map(p => Object.hasOwn(changes, p.name)
      ? { ...p, bytes: readFileSync(join(dir, p.name)) } : p);
    verifyParts(candidate, after);
    checkModuleSyntax(candidate.filter(p => Object.hasOwn(changes, p.name)));
    return candidate;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function uploadPoints({ env, read, upload, approve, save }) {
  assert.equal(env.EXPECTED_VERSION, BASE);
  assert.equal(env.EXPECTED_DEPLOYMENT, DEPLOYMENT);
  const receipt = { base: BASE, deployment: DEPLOYMENT, release_sha: env.APPROVED_SHA };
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
  const candidate = buildCandidate(await parts(BASE));
  const expected = inventory(candidate);
  const metadata = uploadMetadata(version, env.APPROVED_SHA);
  metadata.main_module = ENTRY;
  delete metadata.annotations['workers/commit_sha'];
  metadata.annotations['workers/message'] = '#4022 points reader; base='+BASE+'; tooling='+env.APPROVED_SHA;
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
  save({...receipt, phase:'verified-upload-only', verified_modules:readback.length, traffic_percent_on_base:100});
}

async function main(env) {
  assert.deepEqual(process.argv.slice(2), ['--upload-approved']);
  const file = 'scripts/points-4022/hashes.json';
  const policy = {...env, CARE_BACK_WORKER:'member-pages-worker', PATCH_MANIFEST:file,
    EXPECTED_MANIFEST_SHA256:sha256(readFileSync(manifestPath)), EXPECTED_MODULE_SHA256:before[ENTRY]};
  validateReleaseInputs(policy, 'execute-approved');
  const read = createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN);
  const write = createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, {allowWrites:true});
  await uploadPoints({env, read, upload:form=>write(ROOT+'/versions?bindings_inherit=strict',{method:'POST',body:form}),
    approve:async()=>{await verifyPolicyCheckout(policy,resolve(file)); await verifyOwnerApproval(env);},
    save:r=>writeFileSync(join(env.RUNNER_TEMP,'member-pages-points-4022-receipt.json'),JSON.stringify(r,null,2),{mode:0o600})});
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(()=>{console.error('Points upload stopped. Inspect the receipt before any new dispatch.');process.exitCode=1;});
}
