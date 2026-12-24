// Scoped release: member-pages-worker reads the arrival time from Sessions. One module changes.
// Release it before the events-worker arrival time route.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { overlayEtaReader } from './eta-readers-overlay.mjs';

// The version made by the drive-guard-3864 release on 23 Dec 2026 (UTC); values from its receipt.
export const BASE_VERSION = '67c41e7f-c5f5-4990-adec-48cb1575baf7';
export const BASE_DEPLOYMENT = 'd0440998-b2ca-427c-86d7-62fbc6938907';
export const LIVE_SHA256 = 'e22094b899b6468f130d365e099edc50fb99f2c51a54c20e06e0dccfc11fb071';
export const CANDIDATE_SHA256 = '9c0cc91d7acab258c0c9f6466616be7f2c56b306de54a74b23282f3cbbd63123';
const OVERLAY = 'scripts/eta-readers-overlay.mjs';

export function buildCandidate(bytes) {
  assert.equal(sha256(bytes), LIVE_SHA256, 'active module changed');
  const code = Buffer.from(bytes).toString('utf8');
  assert.ok(Buffer.from(code).equals(Buffer.from(bytes)), 'invalid source encoding');
  // Two readers: the older session page and the current one.
  const candidate = Buffer.from(overlayEtaReader(code, 2));
  assert.equal(sha256(candidate), CANDIDATE_SHA256, 'candidate differs from the reviewed one');
  return candidate;
}

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved']);
  const path = resolve(OVERLAY);
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: LIVE_SHA256 };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  assert.equal(env.EXPECTED_VERSION, BASE_VERSION, 'reviewed version required');
  assert.equal(env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT, 'reviewed deployment required');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: BASE_VERSION, expectedDeployment: BASE_DEPLOYMENT, build: buildCandidate,
    releaseMessage: 'Arrival time read from Sessions; base=' + BASE_VERSION + '; tooling=' + releaseSha,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-eta-reader-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Arrival time reader release stopped; inspect the receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
