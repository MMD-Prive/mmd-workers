import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';
import { TOKEN, fakeAirtable, seed, snapshot, tables } from './fake-airtable.mjs';
import { runOriginal } from './run-original.mjs';

const bundle = await readFile(new URL('../dist/index.js', import.meta.url), 'utf8');
const config = await readFile(new URL('../wrangler.toml', import.meta.url), 'utf8');
const crons = JSON.parse(config.match(/^crons = (\[.*\])$/m)[1]);
const setting = name => config.match(new RegExp('^' + name + ' = "([^"]+)"$', 'm'))[1];
const PRELOAD = '17 */6 * * *', EMAIL = '31 2 * * *', IDENTITY = '45 2 * * *';

async function runWorker(cron, db, { mode = 'apply', token = TOKEN, fail } = {}) {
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

test('the configuration has the workflow times, starts read-only, and has no public address', async () => {
  for (const [file, cron] of [['my-mmd-batch-preload', PRELOAD], ['line-ofc-email-coverage-reconcile', EMAIL], ['line-canonical-identity-batch-commit', IDENTITY]]) {
    assert.ok(crons.includes(cron));
    const workflow = await readFile(new URL(`../../.github/workflows/${file}.yml`, import.meta.url), 'utf8');
    assert.match(workflow, /^  workflow_dispatch:$/m);
    assert.doesNotMatch(workflow, /^\s*schedule:/m, 'GitHub must not run the same job on a timer too');
  }
  assert.equal(crons.length, 3);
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
  test(name + ': the Worker leaves Airtable exactly as the GitHub script does', async () => {
    const expected = seed(), actual = seed(), before = snapshot(seed());
    const original = await runOriginal(script, ['--apply'], fakeAirtable(expected).handle, TOKEN);
    assert.equal(original.code, 0, original.stderr);
    const { outcome, logs, airtable } = await runWorker(cron, actual);
    assert.equal(outcome, 'ok', logs);
    assert.notDeepEqual(snapshot(expected), before, 'the fixture must exercise real writes');
    assert.deepEqual(snapshot(actual), snapshot(expected));
    assert.equal((logs.match(/"phase":"(?:dry_run|apply|idempotency)","ok":true/g) || []).length, 3, logs);
    const allowed = { preload: [tables.reconciliation], email: [tables.clients, tables.members], identity: [tables.clients, tables.legacy] }[name];
    assert.ok(airtable.writes().every(call => allowed.includes(call.table)));
    assert.doesNotMatch(logs, /@customer|synthetic-airtable-token|U0{20}/);

    const again = await runWorker(cron, actual);
    assert.equal(again.outcome, 'ok');
    assert.equal(again.airtable.writes().length, 0, 'a second run in the same window writes nothing');
  });

  test(name + ': dry_run never writes', async () => {
    const db = seed();
    const { outcome, airtable, logs } = await runWorker(cron, db, { mode: 'dry_run' });
    assert.equal(outcome, 'ok', logs);
    assert.ok(airtable.calls.length > 0);
    assert.equal(airtable.writes().length, 0);
    assert.deepEqual(snapshot(db), snapshot(seed()));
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
