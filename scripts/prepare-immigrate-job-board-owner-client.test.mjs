import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { BASELINE, REVIEW_BASE as MESSAGE_BASE, REVIEW_PATH, messageOnly } from './prepare-immigrate-job-board-message.mjs';
import { BASELINE_VERSION, BASELINE_DEPLOYMENT, LIVE_MESSAGE_SOURCE, REVIEW_BASE, PANEL_PATH,
  INTEGRATION_ANCHORS, assertOwnerClientBaseline, ownerClientOnly, prepareOwnerClientSource, validateOwnerClientSource } from './prepare-immigrate-job-board-owner-client.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
const show = (sha, path) => git('show', sha + ':' + path);
// Keep this one-off release fixture independent of later close-control edits.
const reviewed = path => show('3526a7ca8578d57e485b260781326c7c0aa5b01b', path);
const liveReview = () => messageOnly(show(BASELINE, REVIEW_PATH), show(LIVE_MESSAGE_SOURCE, REVIEW_PATH), show(MESSAGE_BASE, REVIEW_PATH));
async function until(check) {
  for (let n = 0; n < 100; n++) { if (check()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.ok(check(), 'isolated DOM state did not settle');
}

test('scoped source reproduces the deployed message UI plus exactly three panel anchors, with all assets and config preserved', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'immigrate-owner-client-test-')), directory = join(parent, 'source');
  try {
    const result = prepareOwnerClientSource({ repository: repo, directory, sourceSha: git('rev-parse', 'HEAD').toString().trim(), readReviewed: reviewed });
    const candidate = readFileSync(join(directory, REVIEW_PATH)), panel = readFileSync(join(directory, PANEL_PATH));
    assert.deepEqual(panel, reviewed(PANEL_PATH));
    assert.equal(result.receipt.integration_anchors, 3);
    assert.deepEqual(result.receipt.runtime_paths, [REVIEW_PATH, PANEL_PATH]);
    assert.match(candidate.toString(), /text\.textContent=profile\.customer_message/);
    assert.doesNotMatch(candidate.toString(), /id="jb-brief-settings"/, 'the unreleased brief editor must stay out');
    let restored = candidate.toString();
    for (const anchor of [...INTEGRATION_ANCHORS].reverse()) restored = restored.replace(anchor.after, anchor.before);
    assert.equal(restored, liveReview().toString());
    const asset = git('ls-tree', '-r', '--name-only', BASELINE, 'immigrate-worker/public').toString().trim().split('\n')[0];
    assert.ok(asset);
    for (const path of ['immigrate-worker/src/index.ts', 'immigrate-worker/src/internal-pages.ts', 'immigrate-worker/wrangler.toml', asset]) {
      assert.deepEqual(readFileSync(join(directory, path)), show(BASELINE, path));
    }
    assert.equal(result.receipt.all_other_baseline_source_unchanged, true);
    assert.equal(result.receipt.assets_unchanged, true); assert.equal(result.receipt.config_unchanged, true);

    // Compile the actual isolated renderer, not the current main renderer.
    const compiled = await build({ entryPoints: [join(directory, 'immigrate-worker/src/internal-pages.ts')], bundle: true,
      format: 'esm', platform: 'browser', target: 'es2022', keepNames: true, write: false });
    const runtime = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
    const html = await runtime.renderJobBoardPage().text();
    assert.doesNotMatch(html, /id="jb-brief-settings"/);
    const job = { id: 'JOB-TEST-OWNER', updated_at: '2026-12-15T01:00:00.000Z', status: 'published',
      public: { world: 'public', listing_kind: 'job', title: 'งาน EN', compensation: '8,000 บาทถึงตัว' } };
    const client = { client_id: 'recBBBBBBBBBBBBBB', per_rename: 'ชื่อ <img src=x>', canonical_name: 'Client', line_user_id: 'U' + 'a'.repeat(32),
      per_rename_authoritative: true, identity_status: 'canonical_client_linked', manual_public_only: false };
    const binding = { record_id: 'recAAAAAAAAAAAAAA', canonical_client_id: client.client_id, per_rename: client.per_rename,
      request_id: 'req_owner_job_0123456789abcdef', source_job_id: job.id, status: 'received',
      url: '/internal/admin/my-mmd/your-request?q=req_owner_job_0123456789abcdef' };
    const errors = [], calls = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
    const dom = new JSDOM(html, { url: 'https://mmdbkk.com/internal/admin/jobs/job-board?job_id=' + job.id,
      runScripts: 'dangerously', virtualConsole: console, beforeParse(window) { window.fetch = async (url, options = {}) => {
        assert.equal(options.credentials, 'same-origin'); const u = new URL(url, 'https://mmdbkk.com');
        const body = options.body ? JSON.parse(options.body) : null; calls.push({ url: u.href, body });
        if (u.pathname === '/v1/admin/jobs/broadcast/' + job.id + '/candidates') return Response.json({ ok: true, job, candidates: [] });
        if (u.searchParams.get('owner_job') === job.id) return Response.json({ ok: true, job: { ...job, eligible: true }, binding: null,
          defaults: { spec: 'พิธีกร', area: 'สาทร', budget_thb: null, starts_at: null } });
        if (u.pathname === '/v1/admin/clients/lineage-lookup') {
          assert.equal(body.canonical_only, true); return Response.json({ ok: true, records: [client], manual_fallback: false });
        }
        assert.equal(u.pathname, '/v1/admin/my-mmd/your-request'); assert.equal(body.action, 'create_owner_job_request');
        return Response.json({ ok: true, binding }, { status: 201 });
      }; } });
    try {
      const q = selector => dom.window.document.querySelector(selector), input = (name, value) => {
        const element = q('#jb-owner-request [name=' + name + ']'); element.value = value; element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      };
      await until(() => !q('#jb-owner-request').hidden);
      assert.equal(q('#jb-owner-request').open, false); assert.equal(calls.length, 1);
      q('#jb-owner-request').open = true; q('#jb-owner-request').dispatchEvent(new dom.window.Event('toggle'));
      await until(() => !q('[data-create]').hidden);
      assert.equal(q('[name=budget_thb]').value, ''); assert.equal(q('[name=starts_at]').value, '');
      input('client_query', 'ชื่อ'); await q('[data-client-search]').onsubmit(new dom.window.Event('submit', { cancelable: true }));
      assert.equal(q('[data-client-results] strong').textContent, client.per_rename);
      assert.equal(q('[data-client-results] img'), null);
      q('[name=jb-owner-client]').click(); input('budget_thb', '20000'); input('starts_at', '2030-12-15T18:00');
      assert.equal(q('[data-owner-save]').disabled, true);
      q('[data-owner-confirmed]').click(); await q('[data-owner-form]').onsubmit(new dom.window.Event('submit', { cancelable: true }));
      const saved = calls.filter(call => call.body?.action === 'create_owner_job_request'); assert.equal(saved.length, 1);
      assert.equal(saved[0].body.job_id, job.id); assert.equal(saved[0].body.canonical_client_id, client.client_id);
      assert.deepEqual(saved[0].body.brief, { spec: 'พิธีกร', budget_thb: 20000, starts_at: '2030-12-15T18:00+07:00', area: 'สาทร' });
      assert.equal(q('[data-bound-link]').getAttribute('href'), binding.url); assert.deepEqual(errors, []);
    } finally { dom.window.close(); }

    const validate = () => validateOwnerClientSource({ repository: repo, directory, candidate, panel });
    const added = join(directory, 'admin-worker/src/not-reviewed.js'); writeFileSync(added, 'export default {};');
    assert.throws(validate, /unexpected isolated source/); rmSync(added);
    for (const path of ['immigrate-worker/wrangler.toml', asset, PANEL_PATH]) {
      const original = readFileSync(join(directory, path)); writeFileSync(join(directory, path), Buffer.concat([original, Buffer.from('\nchanged')]));
      assert.throws(validate, /source changed|panel module changed/); writeFileSync(join(directory, path), original);
    }
    assert.equal(validate(), true);
  } finally { rmSync(parent, { recursive: true, force: true }); }
});

test('scoped integration rejects unrelated current-main edits and duplicate or changed live anchors', () => {
  const live = liveReview(), original = show(REVIEW_BASE, REVIEW_PATH), current = reviewed(REVIEW_PATH);
  assert.throws(() => ownerClientOnly(live, Buffer.concat([current, Buffer.from('\n// unrelated')]), original), /unrelated changes/);
  assert.throws(() => ownerClientOnly(live, current.toString().replace('mmd-job-board-selected', 'other-event'), original), /unrelated changes/);
  assert.throws(() => ownerClientOnly(Buffer.concat([live, live]), current, original), /ambiguous/);
  assert.throws(() => ownerClientOnly(live.toString().replace('id="jb-results"', 'id="changed"'), current, original), /ambiguous/);
  assert.doesNotThrow(() => assertOwnerClientBaseline(BASELINE_VERSION, BASELINE_DEPLOYMENT));
  assert.throws(() => assertOwnerClientBaseline('another-version', BASELINE_DEPLOYMENT), /version changed/);
  assert.throws(() => assertOwnerClientBaseline(BASELINE_VERSION, 'another-deployment'), /deployment changed/);
});

test('new scope keeps native approval, exact-source and live-binding gates around the existing upload and promotion', () => {
  const workflow = readFileSync(join(repo, '.github/workflows/deploy-immigrate-worker-code-only.yml'), 'utf8');
  assert.match(workflow, /- job_board_owner_client/);
  assert.match(workflow, /uses: \.\/\.github\/workflows\/admin-production-approval.yml/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /inputs.approved_sha == github.sha/);
  assert.match(workflow, /github.run_attempt == '1'/);
  assert.match(workflow, /immigrate-worker-code-only-release.mjs --preflight/);
  assert.match(workflow, /immigrate-production-gate.mjs/);
  assert.equal((workflow.match(/--config "\$IMMIGRATE_RELEASE_CONFIG"/g) || []).length, 2);
  assert.match(workflow, /immigrate-worker-code-only-release.mjs --promote/);
  assert.match(workflow, /wrangler@4\.128\.0/);
  assert.match(workflow, /prepare-immigrate-job-board-owner-client.test.mjs/);
  assert.match(workflow, /if \[\[ "\$RELEASE_SCOPE" == 'job_board_owner_client' \]\]/);
  assert.equal(readFileSync(join(repo, 'scripts/immigrate-worker-code-only-release.mjs'), 'utf8'), show(REVIEW_BASE, 'scripts/immigrate-worker-code-only-release.mjs').toString(), 'existing binding and promotion engine is unchanged');
});
