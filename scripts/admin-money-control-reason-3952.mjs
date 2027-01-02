// One reviewed delta on the immutable #3955 Admin artifact. No network on import.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ACCOUNT, ROOT, createBuildEvidence, createTransport, parseWranglerVersion,
  releaseCurrentSession, uploadMetadata, validateSourceState,
} from './admin-current-session-code-only.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';
import { inspectEnvironment } from './admin-production-validation.mjs';

export const pins = Object.freeze({
  version: 'd9aca515-e2f7-4fab-af0a-df96cea4347c',
  deployment: '05b6cdb6-09db-4e8a-89ce-f63ef2e13484',
  input: '9fb498e73333faf788e14b53e282893fd471d529d36ab31a208f80fecb9f3c50',
  output: '7fd7c3e4bb2f0fa9d4c90970b3c132151b6b55f0a06063ff0141bb09e852303f',
  merge: '9d04e8cdc46c18cd4c2d17476e4eb7b2f5786283',
  entry: 'admin-login-hero-worker.js',
});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const runtime = 'admin-worker/src/payment-review-runtime.js';
const before = '  if (reason.length < 5) throw httpError3(400, "admin_reason_required");';
const after = String.raw`  // Exclude invisible padding only for validation. Preserve Thai marks and the original audit text.
  const visibleReason = reason.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/\s+/g, " ").trim();
  if (visibleReason.length < 5) throw httpError3(400, "admin_reason_required");`;

export function overlay(source) {
  assert.equal(source.split(before).length, 2, 'expected one reason guard');
  assert.ok(!source.includes('const visibleReason ='), 'reason guard already applied');
  const result = source.replace(before, after);
  assert.ok(result.replace(after, before) === source, 'unrelated changes');
  return result;
}

export function verifySelection(env) {
  assert.equal(env.MONEY_CONTROL_PATCH, 'reason-3952');
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  assert.equal(env.EXPECTED_VERSION, pins.version);
  assert.equal(env.EXPECTED_DEPLOYMENT, pins.deployment);
}

export async function readModule(call, id, expected) {
  const v = await call('/accounts/' + ACCOUNT + '/workers/workers/admin-worker/versions/' +
    id + '?include=modules,sourcemaps');
  assert.equal(v.id, id, 'version drift');
  assert.equal(v.main_module, pins.entry);
  assert.equal(v.modules?.length, 1, 'unexpected modules');
  const [m] = v.modules;
  assert.equal(m.name, pins.entry);
  assert.equal(m.content_type, 'application/javascript+module');
  const bytes = Buffer.from(m.content_base64, 'base64');
  assert.equal(digest(bytes), expected, 'unexpected module digest');
  return bytes;
}

// Use the same restricted transport, with a byte check at both release readbacks.
export function checkedTransport(call) {
  return async (path, init) => {
    const result = await call(path, init);
    const prefix = ROOT + '/versions/';
    if (path.startsWith(prefix) && path !== prefix + pins.version) {
      const id = path.slice(prefix.length);
      assert.equal(result.id, id, 'uploaded version mismatch');
      await readModule(call, id, pins.output);
    }
    return result;
  };
}

export function buildCandidate(bytes) {
  assert.equal(digest(bytes), pins.input, 'unexpected baseline');
  const code = Buffer.from(overlay(bytes.toString('utf8')));
  assert.equal(digest(code), pins.output, 'unexpected candidate');
  return code;
}

async function run(env) {
  assert.equal(process.argv[2], '--execute-approved');
  verifySelection(env);
  const sha = env.GITHUB_SHA;
  const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim();
  const call = createTransport(env.CLOUDFLARE_API_TOKEN);
  const journal = join(env.RUNNER_TEMP, 'money-control-code-only-receipt.json');
  let input;
  await releaseCurrentSession({
    sha, expectedVersion: pins.version, expectedDeployment: pins.deployment,
    entry: pins.entry, call: checkedTransport(call),
    async approve() {
      await verifyProductionApproval(env);
      assert.equal((await inspectEnvironment(env)).ready, true);
      validateSourceState({expectedSha: sha, headSha: git('rev-parse', 'HEAD'),
        dirtyStatus: git('status', '--porcelain=v1', '--untracked-files=all')});
      git('merge-base', '--is-ancestor', pins.merge, sha);
      assert.equal(git('diff', '--name-only', pins.merge, sha, '--', runtime, 'admin-worker/wrangler.toml'),
        '', 'review source/config changed since #3952');
    },
    metadataFactory(version, sourceSha) {
      const metadata = uploadMetadata(version, sourceSha);
      metadata.main_module = pins.entry;
      metadata.annotations['workers/message'] = 'PR #3952 reason validation only on Admin v1858';
      return metadata;
    },
    async sourceCheck(version, deployment) {
      // v1858 has no commit annotation. Its raw JS digest identifies the artifact.
      assert.equal(version.id, pins.version);
      assert.equal(deployment.id, pins.deployment);
      assert.equal(version.number, 1858);
      assert.equal(version.annotations?.['workers/message'],
        'PR #3955 automatic web membership slips and slip page colours on v1856');
      input = await readModule(call, pins.version, pins.input);
      return {commit_sha: sha, dirty_tree: false, method: 'admin-v1858-3952-pinned-delta',
        baseline_version: version.id, baseline_sha256: pins.input, patch_merge: pins.merge,
        candidate_sha256: pins.output};
    },
    bundle: () => buildCandidate(input),
    buildEvidence: code => createBuildEvidence({code, releaseId: env.GITHUB_RUN_ID + '.' + env.GITHUB_RUN_ATTEMPT,
      nodeVersion: process.version, moduleName: pins.entry,
      wranglerVersion: parseWranglerVersion(execFileSync('wrangler', ['--version'], {encoding:'utf8'})),
      lockfile: readFileSync('package-lock.json'), wranglerConfig: readFileSync(new URL(import.meta.url))}),
    now: () => new Date().toISOString(),
    save: state => writeFileSync(journal, JSON.stringify(state, null, 2), {mode: 0o600}),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run(process.env);
