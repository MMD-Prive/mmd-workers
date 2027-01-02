import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOT } from './member-pages-code-only-release.mjs';
import { promoteProfiles, verifyPair } from './member-pages-profiles-4030-promote.mjs';

const base = 'ef2d8f56-8f1b-41e1-8dce-7fac5f8e346b';
const target = '8ab294d4-6860-4885-bacc-be19486266eb';
const old = '503e9d2d-4302-44d3-bad8-6048c473ea1d';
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
  await promoteProfiles(io);
  assert.deepEqual(io.writes, [[ROOT + '/deployments', 'POST', allocation(target)]]);
  assert.equal(io.checks, 2);
  assert.equal(io.receipts.at(-1).phase, 'verified-promotion');
  assert.equal(io.receipts.at(-1).deployment, next);
  const receipt = io.receipts.at(-1);
  assert.equal(receipt.verified_before_per_version, 69);
  assert.equal(receipt.verified_after_per_version, 69);
  assert.equal(receipt.traffic_percent_on_target, 100);
  assert.equal(receipt.main_sha256, '4dc3b30efc5139dfea5f71669e2c1ec9282f2718e915c3e9900db381a3eafe11');
});
for (const key of Object.keys(fixture().env)) {
  test('reject drift in ' + key, async () => {
    const io = fixture();
    io.env[key] = 'wrong';
    await assert.rejects(promoteProfiles(io));
    assert.equal(io.writes.length, 0);
  });
}
for (const [name, change] of Object.entries({
  denied: io => { io.approve = () => { if (++io.approvals === 2) throw Error('denied'); }; },
  split: io => { io.live.versions.push({ version_id: target, percentage: 0 }); },
  initialDrift: io => { io.live.id = next; },
  traffic: io => { io.live.versions[0].percentage = 99; },
  deployment: io => { io.verify = () => { io.live.id = next; }; },
  latest: io => { io.verify = () => { io.latest = base; }; },
  hashes: io => { io.verify = () => { throw Error('bad digest'); }; },
})) test('no write on ' + name, async () => {
  const io = fixture();
  change(io);
  await assert.rejects(promoteProfiles(io));
  assert.equal(io.writes.length, 0);
});
test('real verifier rejects 69 corrupted modules', async () => {
  const { before } = JSON.parse(readFileSync(new URL('./profiles-4030/hashes.json', import.meta.url)));
  const modules = Object.keys(before).map(name => ({ name, content_type: 'application/javascript+module', content_base64: 'YWJj' }));
  await assert.rejects(verifyPair(() => ({ id: base, resources: { bindings: Array(63) }, main_module: 'model-console-live-entrypoint.js', modules })), { code: 'ERR_ASSERTION' });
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
    await assert.rejects(promoteProfiles(io));
    assert.equal(io.writes.length, 1);
    assert.equal(io.receipts.at(-1).phase, unknown ? 'promotion-attempted-outcome-unknown' : 'promoted-pending-verification');
  }
});

test('post-promotion hash failure leaves a pending receipt and never resubmits', async () => {
  const io = fixture();
  io.verify = () => { if (++io.checks === 2) throw Error('readback mismatch'); };
  await assert.rejects(promoteProfiles(io), /readback mismatch/);
  assert.equal(io.writes.length, 1);
  assert.equal(io.receipts.at(-1).phase, 'promoted-pending-verification');
  assert.equal(io.receipts.at(-1).deployment, next);
});
