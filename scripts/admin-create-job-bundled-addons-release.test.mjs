import test from 'node:test';
import assert from 'node:assert/strict';
import { overlay, OLD_SOURCE, readSourceFor } from './admin-create-job-bundled-addons-overlay.mjs';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';
import { BASELINE_VERSION, BASELINE_DEPLOYMENT, LIVE_SHA256 } from './admin-create-job-bundled-addons-release.mjs';

// Stand-in for the deployed module: the live source with the page printed as bundled.
function baseline() {
  const source = readSource(OLD_SOURCE);
  const start = source.indexOf('const PAGE = `');
  const end = source.indexOf('`;\n', start) + 2;
  return source.slice(0, start) + pageTemplate(source) + source.slice(end).replace(/\bPAGE\b/g, 'PAGE7');
}

test('pins the reviewed active version after the v2 release', () => {
  assert.equal(BASELINE_VERSION, '36066ee2-a00b-4a69-9b43-a5e53cf69375');
  assert.equal(BASELINE_DEPLOYMENT, 'c8ab9a30-fdae-4b95-b8dd-20e406b8d298');
  assert.match(LIVE_SHA256, /^[0-9a-f]{64}$/);
});

test('replaces only the Create Job page and renders blank add-on rates as optional', async () => {
  const before = baseline();
  const after = overlay(before);
  assert.equal(after.slice(0, after.indexOf('var PAGE7')), before.slice(0, before.indexOf('var PAGE7')));
  assert.ok(after.endsWith(before.slice(before.indexOf('`;\n') + 2)));
  const page = await checkCandidate(after, readSourceFor, '');
  assert.ok(page.includes('ว่าง = รวมในเรทเหมา'));
  assert.ok(!page.includes('ยอดลูกค้า (บาท) *'));
});

test('stops when the deployed page is not the reviewed one, and is not repeatable', () => {
  const drifted = baseline().replace('data-progress="1"', 'data-progress="x"');
  assert.throws(() => overlay(drifted), /differs from the reviewed source/);
  assert.throws(() => overlay(overlay(baseline())), /differs from the reviewed source/);
});
