import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { BASELINE as ARCHIVE_BASELINE, REVIEW_PATH } from './prepare-immigrate-job-board-message.mjs';
import { PANEL_PATH, validateOwnerClientSource } from './prepare-immigrate-job-board-owner-client.mjs';
import { BASELINE_SOURCE, BASELINE_VERSION, BASELINE_DEPLOYMENT, BASELINE_MODULE_SHA256,
  assertOwnerCloseBaseline, ownerCloseOnly, prepareOwnerCloseSource, validateOwnerCloseBaselineBundle } from './prepare-immigrate-job-board-owner-close.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
const show = (sha, path) => git('show', sha + ':' + path);
const reviewed = path => readFileSync(join(repo, path));

test('close-only source preserves the deployed page and assets and its isolated compiled control closes only the selected job', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'immigrate-owner-close-test-')), directory = join(parent, 'source');
  try {
    const result = prepareOwnerCloseSource({ repository: repo, directory, sourceSha: git('rev-parse', 'HEAD').toString().trim(), readReviewed: reviewed });
    assert.deepEqual(result.receipt.runtime_paths, [REVIEW_PATH]);
    assert.equal(result.receipt.integration_anchors, 5);
    assert.equal(result.receipt.all_other_baseline_source_unchanged, true);
    assert.equal(result.receipt.assets_unchanged, true); assert.equal(result.receipt.config_unchanged, true);
    assert.deepEqual(result.panel, show(BASELINE_SOURCE, PANEL_PATH));
    const candidate = result.candidate.toString();
    assert.match(candidate, /id="jb-close-controls"/);
    assert.doesNotMatch(candidate, /id="jb-brief-settings"/, 'unreleased brief editor stays out of the live page');
    const asset = git('ls-tree', '-r', '--name-only', ARCHIVE_BASELINE, 'immigrate-worker/public').toString().trim().split('\n')[0];
    for (const path of ['immigrate-worker/src/index.ts', 'immigrate-worker/src/internal-pages.ts', 'immigrate-worker/wrangler.toml', asset])
      assert.deepEqual(readFileSync(join(directory, path)), show(ARCHIVE_BASELINE, path), path);

    const compiled = await build({ entryPoints: [join(directory, 'immigrate-worker/src/internal-pages.ts')], bundle: true,
      format: 'esm', platform: 'browser', target: 'es2022', keepNames: true, write: false });
    const runtime = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
    const html = await runtime.renderJobBoardPage().text();
    assert.doesNotMatch(html, /id="jb-brief-settings"/);
    let job = { id: 'JOB-TEST-CLOSE', updated_at: '2026-12-15T01:00:00.000Z', status: 'published',
      public: { world: 'public', listing_kind: 'job', title: 'ประกาศ QA' } };
    const calls = [], errors = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(html, { url: 'https://mmdbkk.com/internal/admin/jobs/job-board?job_id=' + job.id,
      runScripts: 'dangerously', virtualConsole: console, beforeParse(window) { window.fetch = async (url, options = {}) => {
        assert.equal(options.credentials, 'same-origin'); calls.push({ url, options });
        if (url === '/v1/admin/jobs/broadcast/' + job.id + '/candidates') {
          assert.equal(options.method, undefined);
          return Response.json({ ok: true, job, candidates: [{ application_ref: 'APP-QA-CLOSE', submission_status: 'submitted',
            workflow_status: 'candidate_pending_owner', applicant: { nickname: 'QA ผู้สมัคร' }, uploads: [] }] });
        }
        assert.equal(url, '/v1/admin/jobs/broadcast/' + job.id + '/close'); assert.equal(options.method, 'POST');
        assert.deepEqual(JSON.parse(options.body), { expected_updated_at: job.updated_at });
        job = { ...job, status: 'closed', updated_at: '2026-12-15T01:01:00.000Z' };
        return Response.json({ ok: true, job });
      }; } });
    try {
      const q = selector => dom.window.document.querySelector(selector), until = Date.now() + 5000;
      while (q('#jb-close-controls').hidden && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
      assert.equal(q('#jb-close-controls').hidden, false); assert.equal(calls.length, 1, 'opening the page does not close intake');
      const cards = q('#jb-results').innerHTML;
      await q('#jb-close').onclick();
      assert.equal(job.status, 'closed'); assert.equal(q('#jb-close').hidden, true);
      assert.match(q('#jb-close-status').textContent, /ปิดรับสมัครแล้ว.*คัดเลือกต่อได้/);
      assert.equal(q('#jb-results').innerHTML, cards); assert.equal(q('#jb-owner-request').hidden, false);
      await q('#jb-close').onclick(); assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
      assert.deepEqual(errors, []);
    } finally { dom.window.close(); }

    const validate = () => validateOwnerClientSource({ repository: repo, directory, candidate: result.candidate, panel: result.panel });
    for (const path of ['immigrate-worker/wrangler.toml', asset, PANEL_PATH, REVIEW_PATH]) {
      const file = join(directory, path), original = readFileSync(file); writeFileSync(file, Buffer.concat([original, Buffer.from('\n// drift')]));
      assert.throws(validate, /changed/); writeFileSync(file, original);
    }
    const extra = join(directory, 'admin-worker/src/unreviewed-close.js'); writeFileSync(extra, 'export default {};');
    assert.throws(validate, /unexpected isolated source/); rmSync(extra);
    assert.equal(validate(), true);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('close integration refuses unrelated edits, ambiguous anchors and any other live baseline', () => {
  const original = show(BASELINE_SOURCE, REVIEW_PATH), current = reviewed(REVIEW_PATH);
  assert.throws(() => ownerCloseOnly(original, Buffer.concat([current, Buffer.from('\n// unrelated')]), original), /unrelated changes/);
  assert.throws(() => ownerCloseOnly(Buffer.concat([original, original]), current, original), /ambiguous/);
  assert.throws(() => ownerCloseOnly(original.toString().replace('id="jb-entry-settings"', 'id="changed"'), current, original), /ambiguous/);
  assert.doesNotThrow(() => assertOwnerCloseBaseline(BASELINE_VERSION, BASELINE_DEPLOYMENT));
  assert.throws(() => assertOwnerCloseBaseline('different-version', BASELINE_DEPLOYMENT), /version changed/);
  assert.throws(() => assertOwnerCloseBaseline(BASELINE_VERSION, 'different-deployment'), /deployment changed/);
  assert.throws(() => validateOwnerCloseBaselineBundle(Buffer.from('unreviewed artifact')), /observed live artifact/);
});

test('close scope retains native approval and strict source, baseline, binding and promotion gates', () => {
  const workflow = readFileSync(join(repo, '.github/workflows/deploy-immigrate-worker-code-only.yml'), 'utf8');
  const script = readFileSync(join(repo, 'scripts/prepare-immigrate-job-board-owner-close.mjs'), 'utf8');
  assert.match(workflow, /- job_board_owner_close/);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/admin-production-approval.yml/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /inputs.approved_sha == github.sha/); assert.match(workflow, /github.run_attempt == '1'/);
  assert.match(workflow, /immigrate-worker-code-only-release.mjs --preflight/);
  assert.match(workflow, /immigrate-production-gate.mjs/); assert.match(workflow, /immigrate-worker-code-only-release.mjs --promote/);
  assert.match(workflow, /wrangler@4\.128\.0/); assert.match(workflow, /prepare-immigrate-job-board-owner-close.test.mjs/);
  assert.match(workflow, /elif \[\[ "\$RELEASE_SCOPE" == 'job_board_owner_close' \]\]/);
  assert.equal((workflow.match(/--config "\$IMMIGRATE_RELEASE_CONFIG"/g) || []).length, 2);
  assert.ok(script.includes(BASELINE_MODULE_SHA256)); assert.match(script, /process.env.GITHUB_SHA, process.env.APPROVED_SHA/);
  assert.match(script, /verifyBaseline: config => verifyOwnerCloseBaselineBundle/);
  assert.match(script, /assert.equal\(baselineBuild\?\.sha256, BASELINE_MODULE_SHA256/);
  for (const path of ['scripts/immigrate-production-gate.mjs', 'scripts/immigrate-worker-code-only-release.mjs'])
    assert.deepEqual(readFileSync(join(repo, path)), show(BASELINE_SOURCE, path), 'existing release gate is unchanged');
});
