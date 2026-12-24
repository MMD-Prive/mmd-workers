import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { overlayEtaReader } from './eta-readers-overlay.mjs';
import { checkEtaReader } from './eta-readers-check.mjs';
import * as admin from './admin-eta-reader-release.mjs';
import * as member from './member-pages-eta-reader-release.mjs';

// The live modules are not in this public repository. The last source with the old reader stands in for them.
const SOURCE = 'f3a1183e5ce8eb74bfdfcd880c75942c98413880';
const options = { bundle: true, write: false, format: 'esm', target: 'es2024', keepNames: true, external: ['node:*'],
  plugins: [{ name: 'offline-cloudflare', setup(b) {
    b.onResolve({ filter: /^cloudflare:/ }, args => ({ path: args.path, namespace: 'offline' }));
    b.onLoad({ filter: /./, namespace: 'offline' }, () => ({ contents: 'export class WorkerEntrypoint {}\nexport class DurableObject {}\nexport const env = {};' }));
  } }],
  conditions: ['workerd', 'worker', 'browser'], nodePaths: [join(process.cwd(), 'node_modules')], loader: { '.html': 'text', '.txt': 'text' }, logLevel: 'error' };
async function standIns() {
  const dir = mkdtempSync(join(tmpdir(), 'eta-source-')), tree = join(dir, 'tree');
  execFileSync('git', ['worktree', 'add', '--detach', '--quiet', tree, SOURCE]);
  try {
    const bundle = async (absWorkingDir, input) => (await build({ ...options, absWorkingDir, ...input })).outputFiles[0].text;
    return {
      admin: await bundle(join(tree, 'admin-worker'), { entryPoints: ['src/admin-login-hero-worker.js'] }),
      member: await bundle(join(tree, 'member-pages-worker'), { stdin: { resolveDir: join(tree, 'member-pages-worker'),
        contents: "export * as older from './live-baseline/member-pages-worker.js'; export * as current from './src/member-app-session.js';" } }),
    };
  } finally {
    execFileSync('git', ['worktree', 'remove', '--force', tree]);
    rmSync(dir, { recursive: true, force: true });
  }
}
const live = await standIns();

const copies = code => [...code.matchAll(/^async function resolveTravelEta(\d*)\(/gm)].map(match => match[1]);
const outside = code => code.replace(/^async function resolveTravelEta\d*\([\s\S]*?\n\}\n/gm, '').replace(/^function travelEtaFromSession\d*\([\s\S]*?\n\}\n/gm, '');

test('admin: one reader changes and it reads Sessions, not Jobs', async () => {
  assert.deepEqual(copies(live.admin), ['']);
  const candidate = overlayEtaReader(live.admin, 1);
  assert.equal(outside(candidate), outside(live.admin), 'nothing else may change');
  await checkEtaReader(candidate);
  await assert.rejects(checkEtaReader(live.admin), 'the old reader must fail the same check');
});

test('member pages: both readers change; only the current one shows wrong-location reports', async () => {
  const names = copies(live.member);
  assert.equal(names.length, 2);
  const candidate = overlayEtaReader(live.member, 2);
  assert.equal(outside(candidate), outside(live.member), 'nothing else may change');
  await checkEtaReader(candidate, { copy: names[0], reports: false });
  await checkEtaReader(candidate, { copy: names[1] });
  for (const copy of names) await assert.rejects(checkEtaReader(live.member, { copy, reports: false }));
});

test('stops on a second run, another number of readers or a changed reader', () => {
  assert.throws(() => overlayEtaReader(overlayEtaReader(live.admin, 1), 1), /already present/);
  assert.throws(() => overlayEtaReader(live.admin, 2), /unexpected number/);
  assert.throws(() => overlayEtaReader(live.member, 1), /unexpected number/);
  assert.throws(() => overlayEtaReader(live.admin.replace('"travel_job_unavailable"', '"other"'), 1), /Jobs lookup/);
  assert.throws(() => overlayEtaReader(live.admin.replace('.fields.events_json, now', '.fields.other_json, now'), 1), /Jobs reading/);
});

test('both releases pin the reviewed bytes and refuse anything else', async () => {
  for (const value of [admin.TARGET.live, admin.TARGET.candidate, member.LIVE_SHA256, member.CANDIDATE_SHA256]) assert.match(value, /^[a-f0-9]{64}$/);
  await assert.rejects(admin.buildCandidate(live.admin), /active module digest changed/);
  assert.throws(() => member.buildCandidate(Buffer.from(live.member)), /active module changed/);
  await assert.rejects(admin.main({}));
  await assert.rejects(member.main(['--execute-approved'], {}));
  const workflow = readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml', import.meta.url), 'utf8');
  const job = workflow.slice(workflow.indexOf('\n  eta-reader-release:'));
  assert.ok(job.includes(`'${member.BASE_VERSION}'`) && job.includes(`'${member.BASE_DEPLOYMENT}'`));
});
