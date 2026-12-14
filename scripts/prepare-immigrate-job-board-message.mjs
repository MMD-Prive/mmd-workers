// Build the reviewed owner-message UI over the observed live source. No API calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BASELINE = 'd18802554b97c62cc8672f9436a6407135b7580d';
export const BASELINE_VERSION = '01494790-ae6e-4029-8ed6-37aedf9b06b8';
export const BASELINE_DEPLOYMENT = '0d93da68-0e2f-4bfb-8d90-e5ce391a02bb';
export const REVIEW_BASE = 'cfda8a4b92b5c00710a56d5b3fefef87522a1123';
export const REVIEW_PATH = 'admin-worker/src/job-board-candidate-review.js';
export const MESSAGE_HASH = '379933922fe0f33dd2cb04554e2b611fb8a6dc1ca5398621d3b2514ac21a877e';
const start = "const readiness=document.createElement('p');readiness.textContent=facts.join(' · ');el.append(readiness);";
const end = 'telegramContact(el,a);curatedStatus(el,a);';
const hash = value => createHash('sha256').update(value).digest('hex');
const git = (repo, ...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });

export function messageOnly(baseline, reviewed, original) {
  const sources = [baseline, reviewed, original].map(bytes => {
    const text = Buffer.from(bytes).toString('utf8');
    assert.ok(Buffer.from(text).equals(Buffer.from(bytes)), 'source must be UTF-8');
    assert.equal(text.split(start).length, 2, 'ambiguous message start');
    assert.equal(text.split(end).length, 2, 'ambiguous message end');
    return text;
  });
  const [live, next, before] = sources;
  const from = next.indexOf(start) + start.length, to = next.indexOf(end);
  assert.ok(to > from && to - from < 2048, 'message block missing');
  const block = next.slice(from, to);
  assert.equal(hash(block), MESSAGE_HASH, 'message block differs from reviewed bytes');
  const anchor = start + end, replacement = start + block + end;
  assert.equal(next.replace(replacement, anchor), before, 'unrelated changes in reviewed module');
  assert.equal(live.split(anchor).length, 2, 'live source anchor changed');
  const patched = live.replace(anchor, replacement);
  assert.equal(patched.replace(replacement, anchor), live, 'unrelated live source changed');
  return Buffer.from(patched);
}

export function prepareMessageSource({ repository, directory, sourceSha, readReviewed }) {
  const repo = resolve(repository), target = resolve(directory), outside = relative(repo, target);
  assert.match(sourceSha || '', /^[a-f0-9]{40}$/);
  assert.ok(outside === '..' || outside.startsWith('../'), 'isolated source must be outside the checkout');
  assert.ok(!existsSync(target), 'isolated source already exists');
  const baseline = git(repo, 'show', BASELINE + ':' + REVIEW_PATH);
  const reviewed = readReviewed ? readReviewed() : git(repo, 'show', sourceSha + ':' + REVIEW_PATH);
  const patched = messageOnly(baseline, reviewed, git(repo, 'show', REVIEW_BASE + ':' + REVIEW_PATH));
  mkdirSync(target, { recursive: true });
  const archive = target + '.tar';
  assert.ok(!existsSync(archive));
  git(repo, 'archive', '--format=tar', '--output=' + archive, BASELINE);
  try { execFileSync('tar', ['-xf', archive, '--no-same-owner', '-C', target]); }
  finally { rmSync(archive); }
  const entries = git(repo, 'ls-tree', '-r', '-z', BASELINE).toString().split('\0').filter(Boolean);
  for (const entry of entries) {
    const [, mode, sha, path] = /^(100644|100755|120000) blob ([a-f0-9]{40})\t(.+)$/.exec(entry) || [];
    assert.ok(path && !path.startsWith('/') && !path.split('/').includes('..'), 'unsupported baseline tree entry');
    const stat = lstatSync(join(target, path));
    assert.equal(stat.isSymbolicLink(), mode === '120000');
    if (mode !== '120000') assert.equal(Boolean(stat.mode & 0o111), mode === '100755');
    const bytes = mode === '120000' ? Buffer.from(readlinkSync(join(target, path))) : readFileSync(join(target, path));
    assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), sha, 'baseline file changed: ' + path);
  }
  writeFileSync(join(target, REVIEW_PATH), patched);
  const config = join(target, 'immigrate-worker/wrangler.toml');
  assert.deepEqual(readFileSync(config), git(repo, 'show', sourceSha + ':immigrate-worker/wrangler.toml'), 'runtime config drift');
  const receipt = { baseline_source_sha: BASELINE, approved_sha: sourceSha, scope: 'job_board_customer_message',
    runtime_path: REVIEW_PATH, message_block_sha256: MESSAGE_HASH, module_sha256: hash(patched),
    all_other_baseline_source_unchanged: true, config_unchanged: true };
  return { config, receipt };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(process.env.GITHUB_SHA, process.env.APPROVED_SHA, 'approved source mismatch');
  assert.ok(process.env.GITHUB_ENV && process.env.RUNNER_TEMP);
  let config = join(repository, 'immigrate-worker/wrangler.toml');
  if (process.env.RELEASE_SCOPE === 'job_board_customer_message') {
    assert.equal(process.env.EXPECTED_VERSION, BASELINE_VERSION, 'reviewed live version changed');
    assert.equal(process.env.EXPECTED_DEPLOYMENT, BASELINE_DEPLOYMENT, 'reviewed live deployment changed');
    const parent = mkdtempSync(join(process.env.RUNNER_TEMP, 'job-board-message-'));
    const result = prepareMessageSource({ repository, directory: join(parent, 'source'), sourceSha: process.env.GITHUB_SHA });
    config = result.config;
    writeFileSync(join(process.env.RUNNER_TEMP, 'job-board-message-source-receipt.json'), JSON.stringify(result.receipt, null, 2));
    console.log(JSON.stringify(result.receipt));
  } else assert.equal(process.env.RELEASE_SCOPE || 'full', 'full', 'unknown release scope');
  appendFileSync(process.env.GITHUB_ENV, 'IMMIGRATE_RELEASE_CONFIG=' + config + '\n');
}
