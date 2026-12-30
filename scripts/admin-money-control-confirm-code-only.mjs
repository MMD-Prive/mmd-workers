// Code-only release of PR #3948 onto the active admin-worker version.
// Replaces only the Money Control page template; every other module byte, binding, var,
// route and cron is inherited from the active version (checked for drift before upload).
// Runs only from the approved workflow_dispatch release job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overlay, digest, SOURCE_SHA, CANDIDATE_BUNDLE_SHA256 } from './admin-money-control-confirm-overlay.mjs';
import { releaseCurrentSession, createTransport, validateSourceState, createBuildEvidence, ROOT } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

// Active Production version reviewed for this release (admin-worker v1856).
export const EXPECTED_VERSION = '12f333ea-5c2a-4b56-9320-813d59103243';
function parseWranglerVersion(output) {
  const plain = String(output).replace(/\u001b\[[0-9;]*m/g, '').trim();
  const match = plain.match(/^(?:[^\w]*wrangler\s+)?(\d+\.\d+\.\d+)$/i);
  assert.ok(match, 'unrecognized Wrangler version output');
  return match[1];
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  const main = form.get('admin-login-hero-worker.js');
  assert.ok(main, 'active module missing');
  const code = typeof main === 'string' ? main : await main.text();
  const map = form.get('admin-login-hero-worker.js.map');
  return { code, omitted_debug_map: map ? digest(typeof map === 'string' ? map : new Uint8Array(await map.arrayBuffer())) : null };
}

const sha = process.env.GITHUB_SHA;
const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
assert.equal(process.argv[2], '--execute-approved');
assert.equal(process.env.PRODUCTION_APPROVED, 'true');
assert.equal(process.env.EXPECTED_VERSION, EXPECTED_VERSION, 'release is pinned to the reviewed active version');
assert.match(process.env.EXPECTED_DEPLOYMENT || '', UUID, 'exact active deployment UUID required');
const approve = async () => {
  await verifyProductionApproval(process.env);
  assert.equal((await inspectEnvironment(process.env)).ready, true);
  validateSourceState({expectedSha: sha, headSha: git('rev-parse', 'HEAD'), dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all')});
  git('merge-base', '--is-ancestor', SOURCE_SHA, sha); // throws unless the reviewed page source is in this release
};
const journal = join(process.env.RUNNER_TEMP, 'money-control-confirm-code-only-receipt.json');
await releaseCurrentSession({
  sha, approve, expectedVersion: EXPECTED_VERSION, expectedDeployment: process.env.EXPECTED_DEPLOYMENT,
  call: createTransport(process.env.CLOUDFLARE_API_TOKEN),
  // The active bundle digest pinned in the overlay is the source identity here; the
  // baseline annotation is recorded for the receipt, not trusted on its own.
  sourceCheck: async baseline => ({commit_sha: sha, dirty_tree: false, method: 'verified-3948-page-overlay',
    baseline_version: baseline.id, baseline_annotation: baseline.annotations?.['workers/commit_sha'] ?? null,
    page_source_sha: SOURCE_SHA}),
  bundle: async () => {
    const live = await readActiveModule(process.env.CLOUDFLARE_API_TOKEN);
    const code = overlay(live.code);
    assert.equal(digest(code), CANDIDATE_BUNDLE_SHA256);
    const copy = join(mkdtempSync(join(tmpdir(), 'money-control-3948-')), 'candidate.mjs');
    writeFileSync(copy, code, {mode: 0o600});
    execFileSync(process.execPath, ['--check', copy], {stdio: 'inherit'});
    execFileSync(process.execPath, ['scripts/admin-money-control-confirm-check.mjs', copy], {stdio: 'inherit'});
    return new TextEncoder().encode(code);
  },
  buildEvidence: code => createBuildEvidence({code, releaseId: process.env.GITHUB_RUN_ID + '.' + process.env.GITHUB_RUN_ATTEMPT,
    nodeVersion: process.version, wranglerVersion: parseWranglerVersion(execFileSync('wrangler', ['--version'], {encoding: 'utf8'})),
    lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync('scripts/admin-money-control-confirm-overlay.mjs')}),
  now: () => new Date().toISOString(), save: state => writeFileSync(journal, JSON.stringify(state, null, 2), {mode: 0o600}),
});
