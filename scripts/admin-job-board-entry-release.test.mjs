import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASELINE, BASELINE_VERSION, BASELINE_DEPLOYMENT, BASELINE_MODULE_SHA256,
  RUNTIME_PATHS, validateBaseline, preserveKenjiPins, prepareEntrySource, digest } from './admin-job-board-entry-release.mjs';

const repo = process.cwd();
const show = (sha, path) => execFileSync('git', ['show', sha + ':' + path], { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
const head = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).toString().trim();

test('Admin overlay accepts only the observed active source, version and 100 percent allocation', () => {
  const version = { id: BASELINE_VERSION, annotations: { 'workers/message': 'GitHub Actions ' + BASELINE, 'workers/tag': 'gha-' + BASELINE.slice(0, 12) } };
  const deployment = { id: BASELINE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: BASELINE_VERSION, percentage: 100 }] };
  assert.doesNotThrow(() => validateBaseline(version, deployment));
  assert.throws(() => validateBaseline({ ...version, id: 'different' }, deployment));
  assert.throws(() => validateBaseline(version, { ...deployment, id: 'different' }));
  assert.throws(() => validateBaseline(version, { ...deployment, versions: [{ version_id: BASELINE_VERSION, percentage: 99 }] }));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/message': 'another source' } }, deployment));
  assert.match(BASELINE_MODULE_SHA256, /^[a-f0-9]{64}$/);
});

test('isolation overlays exactly six entry/Telegram modules and keeps the live Curated composer, auth and configuration', () => {
  const directory = mkdtempSync(join(tmpdir(), 'job-board-entry-test-'));
  try {
    const prepared = prepareEntrySource({ directory: join(directory, 'source'), sourceSha: head(),
      readRuntime: path => readFileSync(join(repo, path)) });
    assert.deepEqual(RUNTIME_PATHS, [
      'admin-worker/src/admin-login-hero-worker.js', 'admin-worker/src/job-board-owner-publish.js',
      'admin-worker/src/job-board-candidate-review.js', 'admin-worker/src/job-board-telegram-bridge.js',
      'admin-worker/src/telegram-identity-bind-authority.js', 'shared/job-board-entry-mode.mjs',
    ]);
    for (const path of RUNTIME_PATHS) assert.deepEqual(readFileSync(join(prepared.directory, path)), readFileSync(join(repo, path)));
    for (const path of ['admin-worker/src/applicant-matching-page.js', 'admin-worker/src/credential-bound-admin-session.js',
      'admin-worker/wrangler.toml', 'admin-worker/src/index.js', 'shared/model-job-board-links.mjs', 'package-lock.json']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), show(BASELINE, path), path);
    }
    const composer = readFileSync(join(prepared.directory, 'admin-worker/src/applicant-matching-page.js'), 'utf8');
    assert.match(composer, /for\(let n=3;n<=5;n\+\+\)/);
    assert.doesNotMatch(composer, /เริ่มจากลูกค้าหลัก 1 คนได้/);
    assert.equal(prepared.manifest.all_other_baseline_files_unchanged, true);
    assert.equal(prepared.manifest.source_configuration_unchanged, true);
    assert.equal(prepared.manifest.curated_composer_sha256, digest(Buffer.from(composer)));
    assert.throws(() => prepareEntrySource({ directory: prepared.directory, sourceSha: head() }), /already exists/);
    assert.throws(() => prepareEntrySource({ directory: join(repo, 'forbidden-release-source'), sourceSha: head() }), /outside/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Kenji asset URLs reproduce the observed live double pin without changing surrounding bytes', () => {
  const prior = '0caeb7176f642fb4866e9bf7687777271fc49f6a';
  const before = Buffer.from(['css', 'js'].map(ext => 'const ' + ext + '="https://models.mmdbkk.com/webflow/internal/admin/kenji/kenji-admin-v1.' + ext + '?v=' + prior + '";').join('\n'));
  const after = preserveKenjiPins(before);
  assert.equal(after.toString(), before.toString().replaceAll('?v=' + prior, '?v=' + BASELINE + '?v=' + prior));
  assert.throws(() => preserveKenjiPins(after));
  assert.throws(() => preserveKenjiPins(Buffer.from(before.toString().replace(prior, 'different'))));
});

test('scoped release retains existing production protection and transport without broad deployment fallback', () => {
  const script = readFileSync(new URL('./admin-job-board-entry-release.mjs', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../.github/workflows/deploy-admin-job-board-entry-code-only.yml', import.meta.url), 'utf8');
  assert.match(script, /releaseCurrentSession\(/);
  assert.match(script, /verifyProductionApproval\(process\.env\)/);
  assert.match(script, /inspectEnvironment\(process\.env\)/);
  assert.match(script, /validateSourceState\(/);
  assert.match(script, /approved source is no longer current main/);
  assert.match(script, /digest\(await readLiveModule[\s\S]*?BASELINE_MODULE_SHA256/);
  assert.match(script, /uploadMetadata\(version, commit\)/);
  assert.doesNotMatch(script, /\.patch\(|method:\s*['"](?:PATCH|PUT|DELETE)['"]|wrangler.*\['deploy'/);
  assert.match(workflow, /pull_request:[\s\S]*scripts\/admin-job-board-entry-release\*/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /deploy-admin-worker-production/);
  assert.match(workflow, /node-version: '22\.23\.5'/);
  assert.match(workflow, /wrangler@4\.173\.1/);
  assert.match(workflow, /--test-bundle/);
  assert.doesNotMatch(workflow, /wrangler (?:deploy|triggers|secret|kv|r2)/);
});
