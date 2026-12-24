// Scoped release: member-pages-worker shows both names of a two-model job (#3895).
// Runs after the choose-once release, before or after read-fields, and before the admin two-models stage.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { BASE_DEPLOYMENT, BASE_VERSION } from './member-pages-line-urgent-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { buildPart, PARTS } from './member-pages-two-model-overlay.mjs';

const OVERLAY = 'scripts/member-pages-two-model-overlay.mjs';
const MODULE = 'model-console-live-entrypoint.js';

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved']);
  const path = resolve(OVERLAY);
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: PARTS[MODULE].known[0].live };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  // The version id comes from the choose-once receipt; the part digests are what fix the reviewed bytes.
  assert.notEqual(env.EXPECTED_VERSION, BASE_VERSION, 'release the choose-once pages first');
  assert.notEqual(env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT, 'release the choose-once pages first');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT,
    changes: Object.fromEntries(Object.keys(PARTS).map(name => [name, bytes => buildPart(name, bytes)])),
    releaseMessage: 'Jobs with two models; base=' + env.EXPECTED_VERSION + '; tooling=' + releaseSha,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-two-model-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Two-model release stopped; inspect the receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
