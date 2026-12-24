// Scoped release of the urgent LINE work: renewal spend rule, Public renewal, owner prices. One module changes.
// Release payments-worker first. The price switches stay as they are, so no price changes with this release.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { overlayLineUrgent } from './member-pages-line-urgent-overlay.mjs';

// The version made by the drive-guard-3864 release on 23 Dec 2026 (UTC); values from its receipt.
export const BASE_VERSION = '67c41e7f-c5f5-4990-adec-48cb1575baf7';
export const BASE_DEPLOYMENT = 'd0440998-b2ca-427c-86d7-62fbc6938907';
export const LIVE_SHA256 = 'e22094b899b6468f130d365e099edc50fb99f2c51a54c20e06e0dccfc11fb071';
export const CANDIDATE_SHA256 = 'a441b89c74d65ebf282043230f175f5023164717db2e4200b3064399e1753739';
const OVERLAY = 'scripts/member-pages-line-urgent-overlay.mjs';

export function buildCandidate(bytes) {
  assert.equal(sha256(bytes), LIVE_SHA256, 'active module changed');
  const code = Buffer.from(bytes).toString('utf8');
  assert.ok(Buffer.from(code).equals(Buffer.from(bytes)), 'invalid source encoding');
  const candidate = Buffer.from(overlayLineUrgent(code));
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
    releaseMessage: 'Urgent LINE work: renewal prices and Public renewal; base=' + BASE_VERSION + '; tooling=' + releaseSha,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-line-urgent-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Urgent LINE release stopped; inspect the receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
