// Add only the selected-job close control over the exact deployed owner-client UI.
// Importing this preparer never reads Cloudflare or changes production state.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REVIEW_PATH } from './prepare-immigrate-job-board-message.mjs';
import { PANEL_PATH, digest, prepareOwnerClientSource, validateOwnerClientSource } from './prepare-immigrate-job-board-owner-client.mjs';

export const BASELINE_VERSION = 'afdec7dc-6046-4979-badd-37b485781530';
export const BASELINE_DEPLOYMENT = '0789b7bd-a67b-4611-8c91-39b6a52068ae';
export const BASELINE_SOURCE = '3526a7ca8578d57e485b260781326c7c0aa5b01b';
export const BASELINE_MODULE_SHA256 = '4eeea2b80c21acd78277911d29a2e5514ee0caaff4dafd04194e5bf429fcc681';
export const WRANGLER_VERSION = '4.128.0';
export const MODULE_NAME = 'customer-360-live-ingress-wrapper.js';
const git = (repository, ...args) => execFileSync('git', args, { cwd: repository, maxBuffer: 32 * 1024 * 1024 });
const utf8 = value => {
  const bytes = Buffer.from(value), source = bytes.toString('utf8');
  assert.deepEqual(Buffer.from(source), bytes, 'source must be UTF-8'); return source;
};

export function assertOwnerCloseBaseline(version, deployment) {
  assert.equal(version, BASELINE_VERSION, 'reviewed live version changed');
  assert.equal(deployment, BASELINE_DEPLOYMENT, 'reviewed live deployment changed');
}

export function ownerCloseOnly(liveSource, reviewedSource, originalSource) {
  const [live, reviewed, original] = [liveSource, reviewedSource, originalSource].map(utf8);
  const apis = [...original.matchAll(/^async function api\(path\)\{.*\}$/gm)];
  assert.equal(apis.length, 1, 'ambiguous API helper');
  const api = apis[0][0] + '\n', start = reviewed.indexOf(api) + api.length;
  assert.equal(reviewed.split(api).length, 2, 'reviewed API helper changed');
  const end = reviewed.indexOf('function showBrief(job) {', start), block = reviewed.slice(start, end);
  assert.ok(end > start && block.length < 8192 && block.startsWith("function showClose(job,message='') {\n"), 'close helper missing');
  assert.equal(block.split('async function closeJob() {').length, 2, 'close action missing');
  const anchors = [
    { before: '<details id="jb-entry-settings"', after: '<div id="jb-close-controls" class="jb-extra" hidden><p id="jb-close-status" role="status" aria-live="polite"></p><button id="jb-close" type="button">ปิดรับสมัครงานนี้</button></div>\n<details id="jb-entry-settings"' },
    { before: ',loadSequence=0;', after: ',closeBusy=false,loadSequence=0;' },
    { before: api, after: api + block },
    { before: "const box=q('#jb-entry-settings');", after: "showClose(entryJob);const box=q('#jb-entry-settings');" },
    { before: "if(q('#jb-entry-mode'))", after: "if(q('#jb-close'))q('#jb-close').onclick=closeJob;\nif(q('#jb-entry-mode'))" },
  ];
  const apply = source => anchors.reduce((value, anchor) => {
    assert.equal(value.split(anchor.before).length, 2, 'ambiguous close integration anchor');
    assert.equal(value.includes(anchor.after), false, 'close integration already present');
    return value.replace(anchor.before, anchor.after);
  }, source);
  const undo = source => [...anchors].reverse().reduce((value, anchor) => {
    assert.equal(value.split(anchor.after).length, 2, 'ambiguous reviewed close integration');
    return value.replace(anchor.after, anchor.before);
  }, source);
  assert.equal(apply(original), reviewed, 'unrelated changes in reviewed candidate module');
  assert.equal(undo(reviewed), original, 'reviewed close reverse check failed');
  const candidate = apply(live);
  assert.equal(undo(candidate), live, 'unrelated live Job Board bytes changed');
  return Buffer.from(candidate);
}

export function validateOwnerCloseBaselineBundle(bytes) {
  const sha256 = digest(bytes);
  assert.equal(sha256, BASELINE_MODULE_SHA256, 'reconstructed baseline differs from the observed live artifact');
  return { baseline_version: BASELINE_VERSION, module: MODULE_NAME, bytes: bytes.length, sha256, byte_identical_to_live_baseline: true };
}

export function verifyOwnerCloseBaselineBundle({ config, directory, wrangler = 'wrangler' }) {
  assert.ok(!existsSync(directory), 'baseline build directory already exists');
  const options = { cwd: dirname(config), maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_API_KEY: '' } };
  assert.equal(execFileSync(wrangler, ['--version'], options).toString().trim(), WRANGLER_VERSION, 'unexpected Wrangler version');
  execFileSync(wrangler, ['versions', 'upload', '--dry-run', '--keep-vars', '--config', config, '--outdir', directory], options);
  return { ...validateOwnerCloseBaselineBundle(readFileSync(join(directory, MODULE_NAME))), wrangler_version: WRANGLER_VERSION, dry_run: true };
}

// The optional reader and baseline verifier support credential-free local
// fixtures. The native CLI always reads the approved SHA and verifies the build.
export function prepareOwnerCloseSource({ repository, directory, sourceSha, readReviewed, verifyBaseline }) {
  const repo = resolve(repository), target = resolve(directory);
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const reconstructed = prepareOwnerClientSource({ repository: repo, directory: target, sourceSha: BASELINE_SOURCE });
  const live = readFileSync(join(target, REVIEW_PATH)), panel = readFileSync(join(target, PANEL_PATH));
  const baselineBuild = verifyBaseline ? verifyBaseline(reconstructed.config) : null;
  if (verifyBaseline) assert.equal(baselineBuild?.sha256, BASELINE_MODULE_SHA256, 'baseline verifier did not prove the live artifact');
  validateOwnerClientSource({ repository: repo, directory: target, candidate: live, panel });
  const reviewed = readReviewed ? readReviewed(REVIEW_PATH) : git(repo, 'show', sourceSha + ':' + REVIEW_PATH);
  const candidate = ownerCloseOnly(live, reviewed, git(repo, 'show', BASELINE_SOURCE + ':' + REVIEW_PATH));
  writeFileSync(join(target, REVIEW_PATH), candidate);
  validateOwnerClientSource({ repository: repo, directory: target, candidate, panel });
  assert.deepEqual(readFileSync(reconstructed.config), git(repo, 'show', sourceSha + ':immigrate-worker/wrangler.toml'), 'runtime config drift');
  return { config: reconstructed.config, candidate, panel, receipt: {
    scope: 'job_board_owner_close', approved_sha: sourceSha, baseline_version: BASELINE_VERSION,
    baseline_deployment: BASELINE_DEPLOYMENT, baseline_source_sha: BASELINE_SOURCE, baseline_build: baselineBuild,
    runtime_paths: [REVIEW_PATH], integration_anchors: 5,
    live_candidate_sha256: digest(live), candidate_sha256: digest(candidate), preserved_panel_sha256: digest(panel),
    config_sha256: digest(readFileSync(reconstructed.config)), all_other_baseline_source_unchanged: true,
    assets_unchanged: true, config_unchanged: true,
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(process.env.RELEASE_SCOPE, 'job_board_owner_close', 'unexpected scoped release');
  assert.equal(process.env.GITHUB_SHA, process.env.APPROVED_SHA, 'approved source mismatch');
  assertOwnerCloseBaseline(process.env.EXPECTED_VERSION, process.env.EXPECTED_DEPLOYMENT);
  assert.ok(process.env.GITHUB_ENV && process.env.RUNNER_TEMP);
  const parent = mkdtempSync(join(process.env.RUNNER_TEMP, 'job-board-owner-close-'));
  const result = prepareOwnerCloseSource({ repository, directory: join(parent, 'source'), sourceSha: process.env.GITHUB_SHA,
    verifyBaseline: config => verifyOwnerCloseBaselineBundle({ config, directory: join(parent, 'baseline-build') }) });
  writeFileSync(join(process.env.RUNNER_TEMP, 'job-board-owner-close-source-receipt.json'), JSON.stringify(result.receipt, null, 2));
  appendFileSync(process.env.GITHUB_ENV, 'IMMIGRATE_RELEASE_CONFIG=' + result.config + '\n');
  console.log(JSON.stringify(result.receipt));
}
