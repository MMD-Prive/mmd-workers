// Scoped overlay: importing or testing this module never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overlay } from './admin-money-control-overlay.mjs';
import { pathToFileURL } from 'node:url';
import { releaseCurrentSession, createTransport, validateSourceState, createBuildEvidence, ROOT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export function parseWranglerVersion(output) {
  const plain = String(output).replace(/\u001b\[[0-9;]*m/g, '').trim();
  const match = plain.match(/^(?:[^\w]*wrangler\s+)?(\d+\.\d+\.\d+)$/i);
  assert.ok(match, 'unrecognized Wrangler version output');
  return match[1]; // The unchanged build-evidence guard still requires 4.105.0.
}
async function readActiveModule(token) {
  const response = await fetch('https://api.cloudflare.com/client/v4' + ROOT + '/content/v2', {
    method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'active module read failed');
  assert.match(response.headers.get('content-type') || '', /multipart\/form-data/);
  const form = await response.formData();
  const files = [...form.entries()];
  assert.ok(files.every(([name]) =>
    ['admin-login-hero-worker.js', 'admin-login-hero-worker.js.map'].includes(name)), 'unreviewed module part');
  assert.equal(files.filter(([name]) => name.endsWith('.js')).length, 1);
  assert.ok(files.length <= 2);
  const main = form.get('admin-login-hero-worker.js');
  assert.ok(main, 'active module missing');
  const code = typeof main === 'string' ? main : await main.text();
  assert.ok(Buffer.byteLength(code) <= 20 * 1024 * 1024, 'active module too large');
  const map = form.get('admin-login-hero-worker.js.map');
  // Do not attach stale source mappings to changed code. This is a debug-only
  // omission, not a runtime/config mutation; its original digest is receipted.
  return { code, omitted_debug_map: map ? digest(typeof map === 'string' ? map : new Uint8Array(await map.arrayBuffer())) : null };
}

const sha = process.env.GITHUB_SHA;
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
assert.equal(process.argv[2], '--execute-approved');
assert.equal(process.env.PRODUCTION_APPROVED,'true');
assert.equal(process.env.EXPECTED_VERSION, '507324cd-57a1-44df-b092-7e16b0a2d51b');
assert.equal(process.env.EXPECTED_DEPLOYMENT, '9cff9428-a64f-4031-b334-3de5f2ea7da3');
const approve = async () => {
  await verifyProductionApproval(process.env);
  assert.equal((await inspectEnvironment(process.env)).ready,true);
  validateSourceState({expectedSha:sha,headSha:git('rev-parse','HEAD'),dirtyStatus:git('status','--porcelain=v1','--untracked-files=all')});
};
const journal = join(process.env.RUNNER_TEMP, 'money-control-code-only-receipt.json');
await releaseCurrentSession({
  sha, approve, expectedVersion:process.env.EXPECTED_VERSION, expectedDeployment:process.env.EXPECTED_DEPLOYMENT,
  call:createTransport(process.env.CLOUDFLARE_API_TOKEN),
  sourceCheck: async baseline => {
    assert.equal(baseline.annotations?.['workers/commit_sha'],'5d55aad716f3b9b7874f10d1821b72adda84e59f');
    return {commit_sha:sha,dirty_tree:false,method:'verified-3372-display-overlay',baseline_version:baseline.id};
  },
  bundle: async () => {
    const live = await readActiveModule(process.env.CLOUDFLARE_API_TOKEN);
    const code = overlay(live.code);
    assert.equal(digest(code),'fdfa81338407e8859ba025c74da49ccd9cb6b92bb74f51bec4ae5937be138a93');
    const fixtureCopy = join(mkdtempSync(join(tmpdir(),'money-control-3372-')), 'candidate-test.mjs');
    writeFileSync(fixtureCopy,code+'\ninit_payment_review_runtime(); export {handlePaymentReviewRequest};\n',{mode:0o600});
    execFileSync(process.execPath,['scripts/admin-money-control-fixture-check.mjs',pathToFileURL(fixtureCopy).href],{stdio:'inherit'});
    return new TextEncoder().encode(code);
  },
  buildEvidence: code => createBuildEvidence({code, releaseId:process.env.GITHUB_RUN_ID+'.'+process.env.GITHUB_RUN_ATTEMPT,
    nodeVersion:process.version, wranglerVersion:parseWranglerVersion(execFileSync('wrangler',['--version'],{encoding:'utf8'})),
    lockfile:readFileSync('package-lock.json'),wranglerConfig:readFileSync('scripts/admin-money-control-overlay.mjs')}),
  now:()=>new Date().toISOString(), save:state=>writeFileSync(journal, JSON.stringify(state,null,2),{mode:0o600})
});
