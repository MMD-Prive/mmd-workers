import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, VERSION_ROOT, activeVersion, versionConfiguration } from './member-pages-code-only-release.mjs';
import { readParts } from './member-pages-renewal-bonus-release.mjs';
import { sha256, createPolicyTransport, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { verifyParts } from './member-pages-profiles-4030-upload.mjs';

const BASE = 'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b';
const DEPLOYMENT = '503e9d2d-4302-44d3-bad8-6048c473ea1d';
const TARGET = '8ab294d4-6860-4885-bacc-be19486266eb';
const HASH = 'fe15c4f59116e3b612eeafc1ce633ff15968187624c54c5db1b0a6b9321450ca';
const bytes = readFileSync(new URL('./profiles-4030/hashes.json', import.meta.url));
assert.equal(sha256(bytes), HASH);
const { before, changes } = JSON.parse(bytes);
const after = { ...before, ...changes };
assert.equal(Object.keys(before).length, 69);
assert.deepEqual(Object.keys(changes), ['model-console-live-entrypoint.js']);
assert.equal(Object.keys(after).length, 69);

export async function verifyPair(read) {
  async function inspect(id, hashes) {
    const version = await read(ROOT + '/versions/' + id);
    assert.equal(version.id, id);
    assert.equal(version.resources.bindings.length, 63);
    const parts = readParts(await read(VERSION_ROOT + '/' + id + '?include=modules,sourcemaps'), id);
    assert.equal(parts.length, 69);
    verifyParts(parts, hashes);
    return { config: versionConfiguration(version), types: Object.fromEntries(parts.map(p => [p.name, p.content_type])) };
  }
  assert.deepEqual(await inspect(BASE, before), await inspect(TARGET, after));
}

export async function promoteProfiles({ env, read, write, approve, save, verify = verifyPair }) {
  assert.equal(env.EXPECTED_VERSION, BASE);
  assert.equal(env.EXPECTED_DEPLOYMENT, DEPLOYMENT);
  assert.equal(env.UPLOADED_VERSION, TARGET);
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  const state = { worker: 'member-pages-worker', base: BASE, previous_deployment: DEPLOYMENT,
    target: TARGET, source: '3fc93cfeb9032a184862496056e044f158796fae',
    main_sha256: after['model-console-live-entrypoint.js'], unchanged_modules: 68, release_sha: env.APPROVED_SHA, manifest_sha256: HASH };
  const record = phase => save({ ...state, phase });
  function allocation(d, deployment, version) {
    assert.equal(d.id, deployment);
    assert.equal(activeVersion(d), version);
  }
  async function current(deployment, version) {
    const { items } = await read(ROOT + '/versions');
    assert.equal(items[0].id, TARGET);
    assert.equal(items[1].id, BASE);
    allocation((await read(ROOT + '/deployments')).deployments[0], deployment, version);
  }
  await approve();
  await current(DEPLOYMENT, BASE);
  await verify(read);
  state.verified_before_per_version = 69;
  await approve();
  await current(DEPLOYMENT, BASE);
  record('promotion-attempted-outcome-unknown');
  const { id } = await write(ROOT + '/deployments', { method: 'POST', body: JSON.stringify({
    strategy: 'percentage', versions: [{ version_id: TARGET, percentage: 100 }],
  }) });
  assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.notEqual(id, DEPLOYMENT);
  state.deployment = id;
  record('promoted-pending-verification');
  allocation(await read(ROOT + '/deployments/' + id), id, TARGET);
  await verify(read);
  await current(id, TARGET);
  state.verified_after_per_version = 69;
  state.traffic_percent_on_target = 100;
  record('verified-promotion');
}

async function main(env) {
  assert.deepEqual(process.argv.slice(2), ['--promote-approved']);
  const file = 'scripts/profiles-4030/hashes.json';
  const policy = { ...env, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: file,
    EXPECTED_MANIFEST_SHA256: HASH, EXPECTED_MODULE_SHA256: before['model-console-live-entrypoint.js'] };
  validateReleaseInputs(policy, 'execute-approved');
  await promoteProfiles({ env,
    read: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN),
    write: createPolicyTransport(env.CLOUDFLARE_API_TOKEN, 'member-pages-worker', { allowWrites: true, promoteOnly: true }),
    approve: async () => { await verifyPolicyCheckout(policy, resolve(file)); await verifyOwnerApproval(env); },
    save: r => writeFileSync(join(env.RUNNER_TEMP, 'member-pages-profiles-4030-promote-receipt.json'), JSON.stringify(r, null, 2), { mode: 0o600 }),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(() => { console.error('Profiles promotion stopped. Check traffic and receipt before any further action.'); process.exitCode = 1; });
}
