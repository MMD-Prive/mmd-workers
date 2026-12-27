import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {sha256,validateReleaseInputs,verifyPolicyCheckout} from './care-back-november-policy-release.mjs';
import {createOwnerJobRequestTransport} from './member-pages-job-board-owner-request-release.mjs';
import {verifyOwnerApproval} from './member-pages-owner-approval.mjs';
import {releaseRenewalBonus} from './member-pages-renewal-bonus-release.mjs';

export const BASE_VERSION='3415ff3d-36e1-44a1-b382-20b5dcced1c8';
export const BASE_DEPLOYMENT='fd75e034-98b9-4615-854a-47a56f442d9e';
export const LIVE_SHA256='9313d2d2d2b0b65ca6aa04fa6f8fba46ab6c5f685ed6d3e84f1dd7b477c93ebd';
export const CANDIDATE_SHA256='e22094b899b6468f130d365e099edc50fb99f2c51a54c20e06e0dccfc11fb071';
const GUARD_SRC='member-pages-worker/src/drive-access-reconcile.js';
export const ANCHOR='var membership_offers_entrypoint = {\n  ...member_flush_live_entrypoint,\n  fetch(request, env = {}, ctx) {\n    return scheduledPromotions.withMembershipOffers(request, env, () => member_flush_live_entrypoint.fetch(request, env, ctx));';
export function injectGuard(code, source) {
  assert.equal(code.split(ANCHOR).length,2,'entrypoint anchor drift');
  assert.ok(!code.includes('mmdDriveGuard3864'),'guard already exists');
  const body=source.replaceAll('export function ','function ').replaceAll('export async function ','async function ');
  assert.ok(!/^(?:import|export)\s/m.test(body),'guard must remain self-contained');
  const wrapper='const mmdDriveGuard3864 = (() => {\n'+body+'\nreturn { isDriveReconcileRequest, handleDriveReconcile };\n})();\n\n'+ANCHOR.replace('    return scheduledPromotions','    if (mmdDriveGuard3864.isDriveReconcileRequest(request)) return mmdDriveGuard3864.handleDriveReconcile(request, env);\n    return scheduledPromotions');
  return code.replace(ANCHOR,wrapper);
}
export function buildCandidate(bytes,source=readFileSync(new URL('../'+GUARD_SRC,import.meta.url),'utf8')) {
  assert.equal(sha256(bytes),LIVE_SHA256,'active module changed');
  assert.deepEqual(Buffer.from(bytes.toString('utf8')),bytes,'invalid source encoding');
  const candidate=Buffer.from(injectGuard(bytes.toString('utf8'),source));
  assert.equal(sha256(candidate),CANDIDATE_SHA256,'reviewed candidate drift');
  return candidate;
}
export async function main(argv=process.argv.slice(2),originalEnv=process.env) {
 assert.deepEqual(argv,['--execute-approved']);
 const path=resolve(GUARD_SRC);
 const env={...originalEnv,CARE_BACK_WORKER:'member-pages-worker',PATCH_MANIFEST:GUARD_SRC,
  EXPECTED_MANIFEST_SHA256:sha256(readFileSync(path)),EXPECTED_MODULE_SHA256:LIVE_SHA256};
 const {releaseSha}=validateReleaseInputs(env,'execute-approved');
 assert.equal(env.EXPECTED_VERSION,BASE_VERSION);assert.equal(env.EXPECTED_DEPLOYMENT,BASE_DEPLOYMENT);
 return releaseRenewalBonus({
  releaseSha,expectedVersion:BASE_VERSION,expectedDeployment:BASE_DEPLOYMENT,build:buildCandidate,
  releaseMessage:'Drive guard #3864 only; base='+BASE_VERSION+'; tooling='+releaseSha,
  sourceCheck:()=>verifyPolicyCheckout(env,path),approve:()=>verifyOwnerApproval(env),
  call:createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN,{allowWrites:true}),
  save:value=>writeFileSync(resolve(env.RUNNER_TEMP||'/tmp','member-pages-drive-guard-3864-receipt.json'),JSON.stringify(value,null,2),{mode:0o600}),
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error('Drive guard release stopped; inspect receipt. Never retry automatically.');process.exitCode=1;});
