import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertPreloadBoundary, runJob } from '../dist/index.js';

const failing = (times, message) => {
  const seen = [];
  return { seen, job: { name: 'job', counts: () => ({}), run: async options => { seen.push(options); if (seen.length <= times) throw new Error(message); return {}; } } };
};

test('one rate limit or outage is retried once after a quiet period', async () => {
  for (const message of ['airtable_request_failed:429', 'airtable_503:private text', 'airtable_request_timeout:30000', 'Network connection lost.']) {
    const waits = [], { job, seen } = failing(1, message);
    await runJob(job, 'dry_run', { sleep: async ms => waits.push(ms), log: () => {} });
    assert.equal(seen.length, 2, message);
    assert.deepEqual(waits, [35_000]);
    const twice = failing(2, message);
    await assert.rejects(runJob(twice.job, 'dry_run', { sleep: async () => {}, log: () => {} }), /^Error: job:dry_run:/);
    assert.equal(twice.seen.length, 2);
  }
});

test('other failures stop at once and nothing after them runs', async () => {
  const lines = [], { job, seen } = failing(1, 'airtable_422:private person@customer.co.th');
  await assert.rejects(runJob(job, 'apply', { log: text => lines.push(text) }), { message: 'job:dry_run:airtable_422' });
  assert.deepEqual(seen, [{}]);
  assert.doesNotMatch(lines.join(), /private|@/);
});

test('apply follows a passed boundary check; idempotency comes last', async () => {
  const { job, seen } = failing(0);
  await runJob(job, 'apply', { log: () => {} });
  assert.deepEqual(seen, [{}, { apply: true }, { assertIdempotent: true }]);
  const blocked = failing(0);
  await assert.rejects(runJob({ ...blocked.job, check: assertPreloadBoundary }, 'apply', { log: () => {} }), /preload_write_boundary_failed/);
  assert.deepEqual(blocked.seen, [{}]);
});
