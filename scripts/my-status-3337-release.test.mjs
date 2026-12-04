import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHomeManifest} from './my-mmd-home-delta-adapter.mjs';
import {buildPolicyModules} from './care-back-november-policy-release.mjs';
import {withReviewedUpload} from './my-status-3337-release.mjs';
import {ACCOUNT} from './member-pages-code-only-release.mjs';

const workflow = readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml', import.meta.url), 'utf8');
const job = workflow.split('\n  my-status-3337-release:\n')[1].split(/^  [\w-]+:\n/m)[0];
const pin = name => job.match(new RegExp('^          ' + name + ': (.+)$', 'm'))[1];
const raw = readFileSync(new URL('../' + pin('PATCH_MANIFEST'), import.meta.url));
const manifest = parseHomeManifest(raw, pin('EXPECTED_MANIFEST_SHA256'), 'member-pages-worker');

test('manual Owner job fixes source, deployment and exact bytes', () => {
  assert.match(job, /environment: member-pages-code-only-owner/);
  assert.match(job, /needs: \[production-approval\]/);
  assert.match(job, /inputs\.approved_sha == github\.sha/);
  assert.match(job, /inputs\.execution_mode == 'my-status-3337'/);
  assert.equal(manifest.source_sha, pin('APPROVED_SOURCE_SHA'));
  assert.equal(manifest.baseline_version, pin('EXPECTED_VERSION'));
  assert.equal(manifest.baseline_version, '7601dc6e-259b-458b-837d-091c4e2a931e');
  assert.equal(manifest.baseline_deployment, pin('EXPECTED_DEPLOYMENT'));
  assert.equal(manifest.modules.length, 1);
  assert.equal(manifest.modules[0].before_sha256, pin('EXPECTED_MODULE_SHA256'));
  assert.equal(manifest.modules[0].after_sha256, 'a17b49e572cbf1a7170dcbc75eef6e1b0928e67f79f2cf6b22dbc84a84c37482');
});

test('rejects another source version before constructing the candidate', () => {
  assert.throws(() => buildPolicyModules({id: 'another-version'}, manifest), /artifact version drift/);
});

test('a changed candidate cannot reach the network', async () => {
  const form = new FormData();
  form.set('metadata', '{}');
  form.set(manifest.main_module, new Blob(['changed']), manifest.main_module);
  let calls = 0;
  const send = withReviewedUpload(() => { calls++; });
  await assert.rejects(send('https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT +
    '/workers/scripts/member-pages-worker/versions?bindings_inherit=strict', {method:'POST',body:form}),
    /unexpected #3337 upload bytes/);
  assert.equal(calls, 0);
});
