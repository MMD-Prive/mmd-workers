// Scoped release: member-pages-worker stops reading names, levels and dates out of the owner's LINE rename.
// Runs only on the version made by the choose-once release (member-pages-choose-once-release.mjs).
// Do not run it before the owner has confirmed the old VIP, SVIP and Black Card customers: some of them
// may have their level only through that name.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sha256, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { BASE_DEPLOYMENT, BASE_VERSION } from './member-pages-line-urgent-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { releaseRenewalBonus } from './member-pages-renewal-bonus-release.mjs';
import { buildPart, PARTS } from './member-pages-read-fields-overlay.mjs';

const OVERLAY = 'scripts/member-pages-read-fields-overlay.mjs';
const MODULE = 'model-console-live-entrypoint.js';

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved']);
  assert.equal(originalEnv.OLD_LEVELS_CONFIRMED, 'true', 'the owner must confirm the old VIP, SVIP and Black Card customers first');
  const path = resolve(OVERLAY);
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: PARTS[MODULE].live };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  // The version id comes from the choose-once receipt; the part digests are what fix the reviewed bytes.
  assert.notEqual(env.EXPECTED_VERSION, BASE_VERSION, 'release the choose-once pages first');
  assert.notEqual(env.EXPECTED_DEPLOYMENT, BASE_DEPLOYMENT, 'release the choose-once pages first');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT,
    changes: Object.fromEntries(Object.keys(PARTS).map(name => [name, bytes => buildPart(name, bytes)])),
    releaseMessage: 'Read member fields, not the LINE rename; base=' + env.EXPECTED_VERSION + '; tooling=' + releaseSha,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-read-fields-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Read-fields release stopped; inspect the receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
