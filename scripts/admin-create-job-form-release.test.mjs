import test from 'node:test';
import assert from 'node:assert/strict';
import { overlay, pageTemplate, readSource, OLD_SOURCE } from './admin-create-job-form-overlay.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';

// Stand-in for the deployed module: the old source with the page printed as bundled.
function baseline() {
  const source = readSource(OLD_SOURCE);
  const start = source.indexOf('const PAGE = `');
  const end = source.indexOf('`;\n', start) + 2;
  return source.slice(0, start) + pageTemplate(source) + source.slice(end).replace(/\bPAGE\b/g, 'PAGE7');
}

test('replaces only the Create Job page and renders the merged form', async () => {
  const before = baseline();
  const after = overlay(before);
  assert.equal(after.slice(0, after.indexOf('var PAGE7')), before.slice(0, before.indexOf('var PAGE7')));
  assert.ok(after.endsWith(before.slice(before.indexOf('`;\n') + 2)));
  const page = await checkCandidate(after, readSource, '');
  assert.ok(!page.includes('data-progress="6"'));
});

test('stops when the deployed page is not the reviewed one', () => {
  const drifted = baseline().replace('data-progress="6"', 'data-progress="x"');
  assert.throws(() => overlay(drifted), /differs from the reviewed source/);
  assert.throws(() => overlay(overlay(baseline())), /differs from the reviewed source/);
});
