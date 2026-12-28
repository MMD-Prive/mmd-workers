// Scoped release of the "choose a membership once" pages. One module changes.
// Accepts the reviewed v657 deployment or the separately reviewed urgent LINE module.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { buildCandidate, LIVE_SHA256, V657_SHA256 } from './member-pages-choose-once-overlay.mjs';

// Exact reviewed #3893 pre-urgent identifiers; #3871 must not require the unrelated release script on main.
export const BASE_VERSION = '67c41e7f-c5f5-4990-adec-48cb1575baf7';
export const BASE_DEPLOYMENT = 'd0440998-b2ca-427c-86d7-62fbc6938907';
export const URGENT_SHA256 = 'a441b89c74d65ebf282043230f175f5023164717db2e4200b3064399e1753739';

export const V657_VERSION = 'f97867b5-3dd9-4848-9ae9-0d9d7c74d7a2';
export const V657_DEPLOYMENT = 'bdc3cf69-d46b-48e2-b409-e28c400fea57';
const OVERLAY = 'scripts/member-pages-choose-once-overlay.mjs';

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved']);
  const path = resolve(OVERLAY);
  const isV657 = originalEnv.EXPECTED_VERSION === V657_VERSION;
  assert.equal(originalEnv.EXPECTED_DEPLOYMENT === V657_DEPLOYMENT, isV657, 'v657 deployment mismatch');
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: isV657 ? V657_SHA256 : LIVE_SHA256 };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  // Reject the old baseline. Both reviewed paths require exact bytes.
  assert.notEqual(env.EXPECTED_VERSION, BASE_VERSION, 'release the urgent LINE work first');
  assert.notEqual(env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT, 'release the urgent LINE work first');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT, build: bytes => {
      assert.equal(sha256(bytes), env.EXPECTED_MODULE_SHA256, 'reviewed module mismatch');
      return buildCandidate(bytes);
    },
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
