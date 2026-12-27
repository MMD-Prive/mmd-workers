import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BASELINE, BASELINE_VERSION, BASELINE_DEPLOYMENT, BASELINE_MODULE_SHA256,
  RUNTIME_SOURCE, RUNTIME_PATHS, validateBaseline, preserveKenjiPins, prepareMatchingSource,
  validatePreparedSource, buildMatchingBundle, decodeVersionModule, digest } from './admin-job-board-matching-release.mjs';

const repo = process.cwd();
const show = (sha, path) => execFileSync('git', ['show', sha + ':' + path], { cwd: repo, maxBuffer: 32 * 1024 * 1024 });

test('only the reviewed live version, deployment, source and 100 percent allocation are eligible', () => {
  const version = { id: BASELINE_VERSION, annotations: { 'workers/message': 'GitHub Actions ' + BASELINE, 'workers/tag': 'gha-' + BASELINE.slice(0, 12) } };
  const deployment = { id: BASELINE_DEPLOYMENT, strategy: 'percentage', versions: [{ version_id: BASELINE_VERSION, percentage: 100 }] };
  assert.doesNotThrow(() => validateBaseline(version, deployment));
  assert.throws(() => validateBaseline({ ...version, id: 'different' }, deployment), /version drift/);
  assert.throws(() => validateBaseline(version, { ...deployment, id: 'different' }), /deployment drift/);
  assert.throws(() => validateBaseline(version, { ...deployment, versions: [{ version_id: BASELINE_VERSION, percentage: 99 }] }));
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/message': 'another source' } }, deployment), /source mismatch/);
  assert.throws(() => validateBaseline({ ...version, annotations: { ...version.annotations, 'workers/tag': 'another tag' } }, deployment), /tag mismatch/);
  assert.equal(BASELINE_MODULE_SHA256, '19ac19bc65632bd140aa2ee8f431ba694f5ef766b4c87cde1cef87b2b8b325cf');
});

test('isolation overlays exactly the two fixed reviewed modules and refuses source or configuration drift before building', () => {
  const directory = mkdtempSync(join(tmpdir(), 'job-board-matching-test-'));
  try {
    const prepared = prepareMatchingSource({ directory: join(directory, 'source') });
    assert.equal(RUNTIME_SOURCE, '691baa4bf885a916ef78bacb6960ba05199e27e4');
    assert.deepEqual(RUNTIME_PATHS, ['admin-worker/src/applicant-matching.js', 'admin-worker/src/applicant-matching-page.js']);
    for (const path of RUNTIME_PATHS) assert.deepEqual(readFileSync(join(prepared.directory, path)), show(RUNTIME_SOURCE, path));
    for (const path of ['admin-worker/src/admin-login-hero-worker.js', 'admin-worker/src/credential-bound-admin-session.js',
      'admin-worker/src/job-board-owner-publish.js', 'admin-worker/src/by-your-request-admin.js',
      'admin-worker/wrangler.toml', 'admin-worker/src/index.js', 'package-lock.json']) {
      assert.deepEqual(readFileSync(join(prepared.directory, path)), show(BASELINE, path), path);
    }
    assert.equal(validatePreparedSource(prepared), true);
    assert.deepEqual(prepared.manifest.runtime_modules, RUNTIME_PATHS.map(path => ({ path, sha256: digest(show(RUNTIME_SOURCE, path)) })));
    const unexpected = join(prepared.directory, 'admin-worker/src/unreviewed-module.js');
    writeFileSync(unexpected, 'export default {};');
    assert.throws(() => validatePreparedSource(prepared), /unexpected isolated source/);
    rmSync(unexpected);
    for (const path of ['admin-worker/wrangler.toml', RUNTIME_PATHS[0]]) {
      const file = join(prepared.directory, path), original = readFileSync(file);
      writeFileSync(file, Buffer.concat([original, Buffer.from('\n// unreviewed drift\n')]));
      assert.throws(() => buildMatchingBundle({ prepared, directory: join(directory, 'must-not-build'), wrangler: '/never-run' }), /source changed|runtime bytes changed/);
      writeFileSync(file, original);
    }
    const otherManifest = { ...prepared, manifest: { ...prepared.manifest, runtime_paths: [...RUNTIME_PATHS, 'admin-worker/src/index.js'] } };
    assert.throws(() => validatePreparedSource(otherManifest), /unexpected runtime module/);
    assert.throws(() => validatePreparedSource({ ...prepared, manifest: { ...prepared.manifest, runtime_source_sha: BASELINE } }));
    assert.throws(() => prepareMatchingSource({ directory: prepared.directory }), /already exists/);
    assert.throws(() => prepareMatchingSource({ directory: join(repo, 'forbidden-release-source') }), /outside/);
    assert.equal(validatePreparedSource(prepared), true);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('the exact reviewed version artifact is required and additional or malformed modules are rejected', () => {
  const code = Buffer.from('export default {fetch(){return new Response("fixture")}};');
  const module = { name: 'admin-login-hero-worker.js', content_type: 'application/javascript+module', content_base64: code.toString('base64') };
  const version = { id: BASELINE_VERSION, modules: [module] };
  assert.deepEqual(decodeVersionModule(version, BASELINE_VERSION, module.name), code);
  assert.throws(() => decodeVersionModule({ ...version, id: 'different' }, BASELINE_VERSION, module.name), /version drift/);
  assert.throws(() => decodeVersionModule({ ...version, modules: [module, { ...module, name: 'unreviewed.js' }] }, BASELINE_VERSION, module.name), /unexpected deployed modules/);
  assert.throws(() => decodeVersionModule(version, BASELINE_VERSION, 'worker.js'), /unexpected deployed module/);
  assert.throws(() => decodeVersionModule({ ...version, modules: [{ ...module, content_base64: module.content_base64 + ' ' }] }, BASELINE_VERSION, module.name), /invalid artifact encoding/);
});

test('Kenji asset URLs reproduce the observed live double pins with no surrounding byte changes', () => {
  const prior = '0caeb7176f642fb4866e9bf7687777271fc49f6a';
  const before = Buffer.from(['css', 'js'].map(ext => 'const ' + ext + '="https://models.mmdbkk.com/webflow/internal/admin/kenji/kenji-admin-v1.' + ext + '?v=' + prior + '";').join('\n'));
  const after = preserveKenjiPins(before);
  assert.equal(after.toString(), before.toString().replaceAll('?v=' + prior, '?v=' + BASELINE + '?v=' + prior));
  assert.throws(() => preserveKenjiPins(after));
  assert.throws(() => preserveKenjiPins(Buffer.from(before.toString().replace(prior, 'different'))));
  assert.throws(() => preserveKenjiPins(Buffer.concat([before, before])));
});

test('scoped launcher and manual workflow retain the existing protected code-only engine and fixed reviewed inputs', () => {
  const script = readFileSync(new URL('./admin-job-board-matching-release.mjs', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../.github/workflows/deploy-admin-job-board-matching-code-only.yml', import.meta.url), 'utf8');
  assert.match(script, /releaseCurrentSession\(/);
  assert.match(script, /verifyProductionApproval\(process\.env\)/);
  assert.match(script, /inspectEnvironment\(process\.env\)/);
  assert.match(script, /validateSourceState\(/);
  assert.match(script, /approved source is no longer current main/);
  assert.match(script, /merge-base', '--is-ancestor', RUNTIME_SOURCE, sha/);
  assert.match(script, /digest\(await readVersionModule[\s\S]*?BASELINE_MODULE_SHA256/);
  assert.match(script, /uploadMetadata\(version, commit\)/);
  assert.doesNotMatch(script, /\.patch\(|method:\s*['"](?:PATCH|PUT|DELETE)['"]|wrangler.*\['deploy'/);
  assert.match(workflow, /pull_request:[\s\S]*scripts\/admin-job-board-matching-release\*/);
  assert.match(workflow, /github\.run_attempt == 1/);
  assert.match(workflow, /inputs\.approved_sha == github\.sha/);
  assert.match(workflow, /environment: mmd-production-mutation/);
  assert.match(workflow, /deploy-admin-worker-production/);
  assert.match(workflow, /node-version: '22\.23\.5'/);
  assert.match(workflow, /wrangler@4\.173\.1/);
  assert.match(workflow, /--test-bundle/);
  assert.match(workflow, new RegExp('EXPECTED_VERSION:[^\\n]*' + BASELINE_VERSION));
  assert.match(workflow, new RegExp('EXPECTED_DEPLOYMENT:[^\\n]*' + BASELINE_DEPLOYMENT));
  assert.doesNotMatch(workflow, /inputs\.(?:source|baseline|expected_version|expected_deployment)|wrangler (?:deploy|triggers|secret|kv|r2)/);
});
