// Reconstruct the deployed Job Board, then add only the reviewed owner-client panel.
// Importing this source preparer never makes a network request.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BASELINE as ARCHIVE_BASELINE, REVIEW_PATH, prepareMessageSource } from './prepare-immigrate-job-board-message.mjs';

export const BASELINE_VERSION = 'eeda822b-9d32-46c4-90a8-7d29e591a16b';
export const BASELINE_DEPLOYMENT = '4d3de071-8c4b-43d9-914f-bcc07d776a6a';
export const LIVE_MESSAGE_SOURCE = '3729026d90a6fee4de43115d2d3dea0b8792564a';
export const REVIEW_BASE = '7a45c686955d7b0f4b9d741e3c9b78eac12e03f1';
export const PANEL_PATH = 'admin-worker/src/job-board-owner-request.js';
export const INTEGRATION_ANCHORS = Object.freeze([
  Object.freeze({ before: 'export function jobBoardCandidateReview() {',
    after: "import { jobBoardOwnerRequest } from './job-board-owner-request.js';\nexport function jobBoardCandidateReview() {" }),
  Object.freeze({ before: '<div id="jb-results"></div>', after: '${jobBoardOwnerRequest()}<div id="jb-results"></div>' }),
  Object.freeze({ before: 'function showEntry(job){entryJob=job?.id?job:null;',
    after: "function showEntry(job){entryJob=job?.id?job:null;root.dispatchEvent?.(new CustomEvent('mmd-job-board-selected',{detail:{job:entryJob}}));" }),
]);
export const digest = value => createHash('sha256').update(value).digest('hex');
const git = (repository, ...args) => execFileSync('git', args, { cwd: repository, maxBuffer: 32 * 1024 * 1024 });
const utf8 = value => {
  const bytes = Buffer.from(value), text = bytes.toString('utf8');
  assert.ok(Buffer.from(text).equals(bytes), 'source must be UTF-8'); return text;
};
const paths = (directory, prefix = '') => readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
  ? paths(join(directory, entry.name), prefix + entry.name + '/') : [prefix + entry.name]).sort();

export function assertOwnerClientBaseline(version, deployment) {
  assert.equal(version, BASELINE_VERSION, 'reviewed live version changed');
  assert.equal(deployment, BASELINE_DEPLOYMENT, 'reviewed live deployment changed');
}

export function ownerClientOnly(liveSource, reviewedSource, originalSource) {
  const live = utf8(liveSource), reviewed = utf8(reviewedSource), original = utf8(originalSource);
  const apply = source => {
    let value = source;
    for (const anchor of INTEGRATION_ANCHORS) {
      assert.equal(value.split(anchor.before).length, 2, 'ambiguous owner-client integration anchor');
      assert.equal(value.includes(anchor.after), false, 'owner-client integration already present');
      value = value.replace(anchor.before, anchor.after);
    }
    return value;
  };
  const undo = source => INTEGRATION_ANCHORS.reduceRight((value, anchor) => {
    assert.equal(value.split(anchor.after).length, 2, 'ambiguous reviewed integration');
    return value.replace(anchor.after, anchor.before);
  }, source);
  assert.equal(apply(original), reviewed, 'unrelated changes in reviewed candidate module');
  assert.equal(undo(reviewed), original, 'reviewed module reverse check failed');
  const candidate = apply(live);
  assert.equal(undo(candidate), live, 'unrelated live Job Board bytes changed');
  return Buffer.from(candidate);
}

export function validateOwnerClientSource({ repository, directory, candidate, panel }) {
  const entries = git(repository, 'ls-tree', '-r', '-z', ARCHIVE_BASELINE).toString().split('\0').filter(Boolean).map(entry => {
    const match = /^(100644|100755|120000) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    assert.ok(match && !match[3].startsWith('/') && !match[3].split('/').includes('..'), 'invalid baseline tree entry');
    return { mode: match[1], hash: match[2], path: match[3] };
  });
  assert.ok(!entries.some(entry => entry.path === PANEL_PATH), 'panel already exists in baseline');
  assert.deepEqual(paths(directory), [...entries.map(entry => entry.path), PANEL_PATH].sort(), 'unexpected isolated source');
  for (const entry of entries) {
    const file = join(directory, entry.path), stat = lstatSync(file);
    assert.equal(stat.isSymbolicLink(), entry.mode === '120000');
    if (entry.mode !== '120000') assert.equal(Boolean(stat.mode & 0o111), entry.mode === '100755');
    const bytes = entry.mode === '120000' ? Buffer.from(readlinkSync(file)) : readFileSync(file);
    if (entry.path === REVIEW_PATH) assert.deepEqual(bytes, candidate, 'candidate module changed');
    else assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), entry.hash, 'unrelated source changed: ' + entry.path);
  }
  const stat = lstatSync(join(directory, PANEL_PATH));
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o111));
  assert.deepEqual(readFileSync(join(directory, PANEL_PATH)), panel, 'reviewed panel module changed');
  return true;
}

// The reader exists only for credential-free local fixtures. The workflow always
// reads both runtime modules from its exact approved GITHUB_SHA using git show.
export function prepareOwnerClientSource({ repository, directory, sourceSha, readReviewed }) {
  const repo = resolve(repository), target = resolve(directory);
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  const read = readReviewed || (path => git(repo, 'show', sourceSha + ':' + path));
  const reviewed = read(REVIEW_PATH), panel = Buffer.from(read(PANEL_PATH));
  assert.ok(panel.length > 0 && panel.length < 64 * 1024, 'unexpected panel size'); utf8(panel);
  const reconstructed = prepareMessageSource({ repository: repo, directory: target, sourceSha: LIVE_MESSAGE_SOURCE });
  const live = readFileSync(join(target, REVIEW_PATH));
  const candidate = ownerClientOnly(live, reviewed, git(repo, 'show', REVIEW_BASE + ':' + REVIEW_PATH));
  writeFileSync(join(target, REVIEW_PATH), candidate);
  writeFileSync(join(target, PANEL_PATH), panel, { mode: 0o644 });
  validateOwnerClientSource({ repository: repo, directory: target, candidate, panel });
  assert.deepEqual(readFileSync(reconstructed.config), git(repo, 'show', sourceSha + ':immigrate-worker/wrangler.toml'), 'runtime config drift');
  const receipt = { scope: 'job_board_owner_client', approved_sha: sourceSha,
    baseline_version: BASELINE_VERSION, baseline_deployment: BASELINE_DEPLOYMENT,
    archive_baseline_sha: ARCHIVE_BASELINE, live_message_source_sha: LIVE_MESSAGE_SOURCE,
    reviewed_candidate_base_sha: REVIEW_BASE, integration_anchors: INTEGRATION_ANCHORS.length,
    runtime_paths: [REVIEW_PATH, PANEL_PATH], live_candidate_sha256: digest(live),
    candidate_sha256: digest(candidate), panel_sha256: digest(panel), config_sha256: digest(readFileSync(reconstructed.config)),
    all_other_baseline_source_unchanged: true, assets_unchanged: true, config_unchanged: true };
  return { config: reconstructed.config, receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(process.env.RELEASE_SCOPE, 'job_board_owner_client', 'unexpected scoped release');
  assert.equal(process.env.GITHUB_SHA, process.env.APPROVED_SHA, 'approved source mismatch');
  assertOwnerClientBaseline(process.env.EXPECTED_VERSION, process.env.EXPECTED_DEPLOYMENT);
  assert.ok(process.env.GITHUB_ENV && process.env.RUNNER_TEMP);
  const parent = mkdtempSync(join(process.env.RUNNER_TEMP, 'job-board-owner-client-'));
  const result = prepareOwnerClientSource({ repository, directory: join(parent, 'source'), sourceSha: process.env.GITHUB_SHA });
  writeFileSync(join(process.env.RUNNER_TEMP, 'job-board-owner-client-source-receipt.json'), JSON.stringify(result.receipt, null, 2));
  appendFileSync(process.env.GITHUB_ENV, 'IMMIGRATE_RELEASE_CONFIG=' + result.config + '\n');
  console.log(JSON.stringify(result.receipt));
}
