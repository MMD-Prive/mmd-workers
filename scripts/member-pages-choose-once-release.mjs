// Scoped release of the "choose a membership once" pages. One module changes.
// Runs only on the module made by the urgent LINE release (member-pages-line-urgent-release.mjs).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { BASE_DEPLOYMENT, BASE_VERSION } from './member-pages-line-urgent-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { buildCandidate, LIVE_SHA256 } from './member-pages-choose-once-overlay.mjs';

const OVERLAY = 'scripts/member-pages-choose-once-overlay.mjs';

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved']);
  const path = resolve(OVERLAY);
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: LIVE_SHA256 };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  // The version id comes from the urgent LINE receipt; the module digest is what fixes the reviewed bytes.
  assert.notEqual(env.EXPECTED_VERSION, BASE_VERSION, 'release the urgent LINE work first');
  assert.notEqual(env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT, 'release the urgent LINE work first');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT, build: buildCandidate,
    releaseMessage: 'Choose a membership once; base=' + env.EXPECTED_VERSION + '; tooling=' + releaseSha,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-choose-once-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Choose-once release stopped; inspect the receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
