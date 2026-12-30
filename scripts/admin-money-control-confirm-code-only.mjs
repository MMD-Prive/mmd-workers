// Code-only release of PR #3948 onto the active admin-worker version.
// Replaces only the Money Control page template; every other module byte, binding, var,
// route and cron is inherited from the active version (checked for drift before upload).
// Runs only from the approved workflow_dispatch release job.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { overlay, digest, SOURCE_SHA, SOURCE_PATH, PAGE_SOURCE_SHA256, BASE_SOURCE_SHA256,
  EXPECTED_VERSION, EXPECTED_DEPLOYMENT, ACTIVE_BUNDLE_SHA256, CANDIDATE_BUNDLE_SHA256 } from './admin-money-control-confirm-overlay.mjs';
import { releaseCurrentSession, createTransport, validateSourceState, createBuildEvidence, ROOT, uploadMetadata } from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

import { readModule } from './admin-money-control-reason-3952.mjs';

const entry = 'admin-login-hero-worker.js';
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
assert.equal(process.env.EXPECTED_DEPLOYMENT, EXPECTED_DEPLOYMENT, 'unreviewed deployment');
const approve = async () => {
  await verifyProductionApproval(process.env);
  assert.equal((await inspectEnvironment(process.env)).ready, true);
  validateSourceState({expectedSha: sha, headSha: git('rev-parse', 'HEAD'), dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all')});
  git('merge-base', '--is-ancestor', SOURCE_SHA, sha);
  const show = ref => execFileSync('git', ['show', ref + ':' + SOURCE_PATH]);
  assert.equal(digest(show(SOURCE_SHA)), BASE_SOURCE_SHA256, 'unexpected #3955 page');
  assert.equal(digest(show(sha)), PAGE_SOURCE_SHA256, 'approved commit has a different page');
};
const journal = join(process.env.RUNNER_TEMP, 'money-control-confirm-code-only-receipt.json');
const call = createTransport(process.env.CLOUDFLARE_API_TOKEN);
await releaseCurrentSession({
  sha, approve, expectedVersion: EXPECTED_VERSION, expectedDeployment: process.env.EXPECTED_DEPLOYMENT,
  entry,
  metadataFactory(version, sourceSha) {
    const metadata = uploadMetadata(version, sourceSha);
    metadata.main_module = entry;
    metadata.annotations['workers/message'] = 'Money Control #3948 confirm and package receipt on v1859';
    return metadata;
  },
  async call(path, init) {
    const result = await call(path, init);
    // Verify the exact module after upload (before promotion) and after promotion.
    const prefix = ROOT + '/versions/';
    if (path.startsWith(prefix) && path !== prefix + EXPECTED_VERSION) {
      const id = path.slice(prefix.length);
      assert.equal(result.id, id);
      await readModule(call, id, CANDIDATE_BUNDLE_SHA256);
    }
    return result;
  },
  // The active bundle digest pinned in the overlay is the source identity here; the
  // baseline annotation is recorded for the receipt, not trusted on its own.
  sourceCheck: async baseline => ({commit_sha: sha, dirty_tree: false, method: 'verified-3948-page-overlay',
    baseline_version: baseline.id, baseline_annotation: baseline.annotations?.['workers/commit_sha'] ?? null,
    page_base_sha: SOURCE_SHA, page_source_sha: sha, page_source_sha256: PAGE_SOURCE_SHA256,
    baseline_sha256: ACTIVE_BUNDLE_SHA256, candidate_sha256: CANDIDATE_BUNDLE_SHA256}),
  bundle: async () => {
    const live = await readActiveModule(process.env.CLOUDFLARE_API_TOKEN);
    const active = await readModule(call, EXPECTED_VERSION, ACTIVE_BUNDLE_SHA256);
    assert.ok(active.equals(Buffer.from(live.code)), 'active bytes differ from approved version');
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
