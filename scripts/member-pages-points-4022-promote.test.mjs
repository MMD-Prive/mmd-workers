import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOT } from './member-pages-code-only-release.mjs';
import { promotePoints, verifyPair } from './member-pages-points-4022-promote.mjs';

const base = '40d363cd-8327-4b91-9ad8-c7756df9a303';
const target = 'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b';
const old = '38e0fec1-6049-41fa-b89b-8ec41008d7fc';
const next = '11111111-1111-4111-8111-111111111111';
const allocation = version_id => ({ strategy: 'percentage', versions: [{ version_id, percentage: 100 }] });
function fixture() {
  const io = {
    env: { EXPECTED_VERSION: base, EXPECTED_DEPLOYMENT: old, UPLOADED_VERSION: target, GITHUB_RUN_ATTEMPT: '1' },
    writes: [], receipts: [], approvals: 0, checks: 0, latest: target,
    live: { id: old, ...allocation(base) },
    approve() { io.approvals++; },
    verify() { io.checks++; },
    save(r) { io.receipts.push(r); },
    read(path) {
      if (path === ROOT + '/versions') return { items: [{ id: io.latest }, { id: base }] };
      if (path === ROOT + '/deployments') return { deployments: [io.live] };
      if (path === ROOT + '/deployments/' + next) return io.live;
      throw Error('unexpected read');
    },
    write(path, options) {
      io.writes.push([path, options.method, JSON.parse(options.body)]);
      assert.equal(io.approvals, 2);
      assert.equal(io.checks, 1);
      io.live = { id: next, ...allocation(target) };
      return { id: next };
    },
  };
  return io;
}
test('single promotion, fresh owner checks, pre/post verification and traffic receipt', async () => {
  const io = fixture();
  await promotePoints(io);
  assert.deepEqual(io.writes, [[ROOT + '/deployments', 'POST', allocation(target)]]);
  assert.equal(io.checks, 2);
  assert.equal(io.receipts.at(-1).phase, 'verified-promotion');
  assert.equal(io.receipts.at(-1).deployment, next);
});
for (const key of Object.keys(fixture().env)) {
  test('reject drift in ' + key, async () => {
    const io = fixture();
    io.env[key] = 'wrong';
    await assert.rejects(promotePoints(io));
    assert.equal(io.writes.length, 0);
  });
}
for (const [name, change] of Object.entries({
  denied: io => { io.approve = () => { if (++io.approvals === 2) throw Error('denied'); }; },
  traffic: io => { io.live.versions[0].percentage = 99; },
  deployment: io => { io.verify = () => { io.live.id = next; }; },
  latest: io => { io.verify = () => { io.latest = base; }; },
  hashes: io => { io.verify = () => { throw Error('bad digest'); }; },
})) test('no write on ' + name, async () => {
  const io = fixture();
  change(io);
  await assert.rejects(promotePoints(io));
  assert.equal(io.writes.length, 0);
});
test('real verifier rejects 69 corrupted modules', async () => {
  const { before } = JSON.parse(readFileSync(new URL('./points-4022/hashes.json', import.meta.url)));
  const modules = Object.keys(before).map(name => ({ name, content_type: 'application/javascript+module', content_base64: 'YWJj' }));
  await assert.rejects(verifyPair(() => ({ id: base, main_module: 'model-console-live-entrypoint.js', modules })), { code: 'ERR_ASSERTION' });
});
test('unknown outcome and failed readback never retry', async () => {
  for (const unknown of [true, false]) {
    const io = fixture();
    const write = io.write;
    io.write = (...args) => {
      const result = write(...args);
      if (unknown) throw Error('timeout');
      io.live.versions[0].percentage = 50;
      return result;
    };
    await assert.rejects(promotePoints(io));
    assert.equal(io.writes.length, 1);
    assert.equal(io.receipts.at(-1).phase, unknown ? 'promotion-attempted-outcome-unknown' : 'promoted-pending-verification');
  }
});
