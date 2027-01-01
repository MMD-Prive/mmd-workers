import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, VERSION_ROOT, activeVersion, versionConfiguration } from './member-pages-code-only-release.mjs';
import { readParts } from './member-pages-renewal-bonus-release.mjs';
import { sha256, createPolicyTransport, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { verifyParts } from './member-pages-points-4022-upload.mjs';

const BASE = '40d363cd-8327-4b91-9ad8-c7756df9a303';
const DEPLOYMENT = '38e0fec1-6049-41fa-b89b-8ec41008d7fc';
const TARGET = 'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b';
const HASH = 'eaaf85fe65ca924982be855c89355b1ce987f85df89bb6b4ced8d11a0cec6c65';
const bytes = readFileSync(new URL('./points-4022/hashes.json', import.meta.url));
assert.equal(sha256(bytes), HASH);
const { before, changes } = JSON.parse(bytes);
const after = { ...before, ...changes };

export async function verifyPair(read) {
  async function inspect(id, hashes) {
    const version = await read(ROOT + '/versions/' + id);
    assert.equal(version.id, id);
    const parts = readParts(await read(VERSION_ROOT + '/' + id + '?include=modules,sourcemaps'), id);
    assert.equal(parts.length, 69);
    verifyParts(parts, hashes);
    return { config: versionConfiguration(version), types: Object.fromEntries(parts.map(p => [p.name, p.content_type])) };
  }
  assert.deepEqual(await inspect(BASE, before), await inspect(TARGET, after));
}

export async function promotePoints({ env, read, write, approve, save, verify = verifyPair }) {
  assert.equal(env.EXPECTED_VERSION, BASE);
  assert.equal(env.EXPECTED_DEPLOYMENT, DEPLOYMENT);
  assert.equal(env.UPLOADED_VERSION, TARGET);
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  const state = { worker: 'member-pages-worker', base: BASE, previous_deployment: DEPLOYMENT,
    target: TARGET, release_sha: env.APPROVED_SHA, manifest_sha256: HASH };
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
  const file = 'scripts/points-4022/hashes.json';
  const policy = { ...env, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: file,
    EXPECTED_MANIFEST_SHA256: HASH, EXPECTED_MODULE_SHA256: before['model-console-live-entrypoint.js'] };
  validateReleaseInputs(policy, 'execute-approved');
  await promotePoints({ env,
    read: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN),
    write: createPolicyTransport(env.CLOUDFLARE_API_TOKEN, 'member-pages-worker', { allowWrites: true, promoteOnly: true }),
    approve: async () => { await verifyPolicyCheckout(policy, resolve(file)); await verifyOwnerApproval(env); },
    save: r => writeFileSync(join(env.RUNNER_TEMP, 'member-pages-points-4022-promote-receipt.json'), JSON.stringify(r, null, 2), { mode: 0o600 }),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(() => { console.error('Points promotion stopped. Check traffic and receipt before any further action.'); process.exitCode = 1; });
}
