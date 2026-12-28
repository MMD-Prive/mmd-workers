import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';
import { TOKEN, fakeAirtable, seed, snapshot } from './fake-airtable.mjs';
import { runOriginal } from './run-original.mjs';

const bundle = await readFile(new URL('../dist/index.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../wrangler.toml', import.meta.url), 'utf8');
const setting = name => config.match(new RegExp('^' + name + ' = "([^"]+)"$', 'm'))[1];
const PRELOAD = '17 */6 * * *', EMAIL = '31 2 * * *', IDENTITY = '45 2 * * *';

async function runWorker(cron, db, { mode = 'dry_run', token = TOKEN, fail } = {}) {
  const airtable = fakeAirtable(db, { fail });
  const logs = [];
  const mf = new Miniflare({
    modules: true, script: bundle, compatibilityDate: setting('compatibility_date'), compatibilityFlags: ['nodejs_compat'],
    bindings: { AIRTABLE_BASE_ID: 'appsV1ILPRfIjkaYg', JOBS_MODE: mode, ...(token ? { AIRTABLE_API_KEY: token } : {}) },
    outboundService: request => airtable.handle(request),
    handleRuntimeStdio: (out, err) => { for (const s of [out, err]) s.on('data', data => logs.push(String(data))); },
  });
  try {
    const worker = await mf.getWorker();
    let outcome;
    try { outcome = (await worker.scheduled({ cron, scheduledTime: new Date() })).outcome; } catch (error) { outcome = 'exception'; logs.push(String(error)); }
    return { outcome, logs: logs.join('\n'), airtable };
  } finally { await mf.dispose(); }
}

test('GitHub retains all schedules and the Worker has no timers or public address', async () => {
  for (const [file, cron] of [['my-mmd-batch-preload', PRELOAD], ['line-ofc-email-coverage-reconcile', EMAIL], ['line-canonical-identity-batch-commit', IDENTITY]]) {

    const workflow = await readFile(new URL(`../../.github/workflows/${file}.yml`, import.meta.url), 'utf8');
    assert.match(workflow, /^  workflow_dispatch:$/m);
    assert.match(workflow, /^  schedule:/m);
    assert.ok(workflow.includes('cron: "' + cron + '"'));
  }
  assert.doesNotMatch(config, /^\s*(?:\[triggers\]|crons\s*=)/m);
  assert.equal(setting('JOBS_MODE'), 'dry_run');
  assert.match(config, /^workers_dev = false$/m);
  assert.match(config, /^preview_urls = false$/m);
  assert.doesNotMatch(config, /^routes?\b|^AIRTABLE_API_KEY/m);
});

for (const [name, cron, script] of [
  ['preload', PRELOAD, 'scripts/my-mmd-batch-preload.js'],
  ['email', EMAIL, 'scripts/line-ofc-email-coverage-reconcile.js'],
  ['identity', IDENTITY, 'scripts/line-official-legacy/canonical-identity-batch-commit.js'],
]) {
  test(name + ': reads the same synthetic records as the original CLI without writing', async () => {
    const reference = fakeAirtable(seed());
    const original = await runOriginal(script, [], reference.handle, TOKEN);
    assert.equal(original.code, 0, original.stderr);
    const db = seed();
    const { outcome, airtable, logs } = await runWorker(cron, db);
    assert.equal(outcome, 'ok', logs);
    assert.ok(airtable.calls.length > 0);
    assert.equal(airtable.writes().length, 0);
    const ordered = api => api.calls.map(call => JSON.stringify(call)).sort();
    assert.deepEqual(ordered(airtable), ordered(reference));
    assert.match(logs, /"phase":"dry_run","ok":true/);
    assert.doesNotMatch(logs, /@customer|synthetic-airtable-token|U0{20}/);
    assert.deepEqual(snapshot(db), snapshot(seed()));
    const again = await runWorker(cron, db);
    assert.equal(again.outcome, 'ok');
    assert.equal(again.airtable.writes().length, 0);
    assert.deepEqual(snapshot(db), snapshot(seed()));
  });

  test(name + ': apply is refused before any request', async () => {
    const { outcome, airtable } = await runWorker(cron, seed(), { mode: 'apply' });
    assert.notEqual(outcome, 'ok');
    assert.equal(airtable.calls.length, 0);
  });
}

test('a missing key, an unknown mode and an unknown cron stop before Airtable', async () => {
  for (const [cron, options] of [[PRELOAD, { token: '' }], [PRELOAD, { mode: 'APPLY' }], [PRELOAD, { mode: 'constructor' }], ['* * * * *', {}]]) {
    const { outcome, airtable } = await runWorker(cron, seed(5), options);
    assert.notEqual(outcome, 'ok');
    assert.equal(airtable.calls.length, 0);
  }
});

test('a refused key fails the run without retry, writes or private text in the log', async () => {
  const { outcome, airtable, logs } = await runWorker(PRELOAD, seed(5), { token: 'wrong' });
  assert.notEqual(outcome, 'ok');
  assert.equal(airtable.writes().length, 0);
  assert.match(logs, /"error":"airtable_request_failed:401"/);
  assert.match(logs, /"retry":false/);
  assert.doesNotMatch(logs, /@customer/);
});
