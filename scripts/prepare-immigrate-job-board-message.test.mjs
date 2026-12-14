import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASELINE, REVIEW_BASE, REVIEW_PATH, MESSAGE_HASH, messageOnly, prepareMessageSource } from './prepare-immigrate-job-board-message.mjs';
const repo = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: repo });
const show = (sha, path) => git('show', sha + ':' + path);
// Keep the one-off release fixture independent of future owner UI edits.
const reviewed = () => git('cat-file', 'blob', 'e4259a1bb4250698dfafce9a58bdd9f5678ddfac');

test('release adds the reviewed owner message while preserving the exact live UI and all other source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'job-board-message-test-'));
  try {
    const result = prepareMessageSource({ repository: repo, directory: join(dir, 'source'),
      sourceSha: git('rev-parse', 'HEAD').toString().trim(), readReviewed: reviewed });
    const html = readFileSync(join(dir, 'source', REVIEW_PATH), 'utf8');
    assert.match(html, /text\.textContent=profile\.customer_message/);
    assert.match(html, /ข้อความถึงลูกค้า/);
    assert.doesNotMatch(html, /id="jb-brief-settings"/, 'unreleased brief editor does not enter the live page');
    for (const path of ['immigrate-worker/src/index.ts', 'immigrate-worker/src/internal-pages.ts',
      'immigrate-worker/wrangler.toml', 'admin-worker/src/credential-bound-admin-session.js',
      'admin-worker/src/job-board-owner-publish.js']) {
      assert.deepEqual(readFileSync(join(dir, 'source', path)), show(BASELINE, path), path);
    }
    assert.equal(result.receipt.message_block_sha256, MESSAGE_HASH);
    assert.equal(result.receipt.all_other_baseline_source_unchanged, true);
    assert.equal(result.receipt.config_unchanged, true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('source isolation rejects extra edits, altered display code and duplicate anchors', () => {
  const live = show(BASELINE, REVIEW_PATH), before = show(REVIEW_BASE, REVIEW_PATH), current = reviewed();
  assert.throws(() => messageOnly(live, Buffer.concat([current, Buffer.from('\n// unrelated')]), before), /unrelated/);
  assert.throws(() => messageOnly(live, current.toString().replace('text.textContent=profile.customer_message', 'text.innerHTML=profile.customer_message'), before), /reviewed bytes/);
  assert.throws(() => messageOnly(Buffer.concat([live, live]), current, before), /ambiguous/);
});

test('the existing production approval and baseline gates still wrap both scoped upload and promotion', () => {
  const workflow = readFileSync(join(repo, '.github/workflows/deploy-immigrate-worker-code-only.yml'), 'utf8');
  assert.match(workflow, /uses: \.\/\.github\/workflows\/admin-production-approval.yml/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /inputs.approved_sha == github.sha/);
  assert.match(workflow, /github.run_attempt == '1'/);
  assert.match(workflow, /immigrate-worker-code-only-release.mjs --preflight/);
  assert.match(workflow, /immigrate-production-gate.mjs/);
  assert.equal((workflow.match(/--config "\$IMMIGRATE_RELEASE_CONFIG"/g) || []).length, 2);
  assert.match(workflow, /immigrate-worker-code-only-release.mjs --promote/);
});
