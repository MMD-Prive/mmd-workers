import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_LINES, OLD_PAGE_SOURCE, PAYMENTS_LINES, adminOverlay, paymentsOverlay, readSourceFor, replaceLines } from './private-deposit-v2-overlay.mjs';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';
import { checkCandidate } from './admin-create-job-form-fixture-check.mjs';

// Stand-in for the deployed admin module: the old page as bundled plus the reviewed lines.
function adminBaseline() {
  const source = readSource(OLD_PAGE_SOURCE);
  const start = source.indexOf('const PAGE = `');
  const end = source.indexOf('`;\n', start) + 2;
  return source.slice(0, start) + pageTemplate(source) + source.slice(end).replace(/\bPAGE\b/g, 'PAGE7')
    + '\n/*\n' + ADMIN_LINES.map(([before]) => before).join('\n') + '\n*/\n';
}

test('payments overlay changes exactly the reviewed lines', () => {
  const before = ['top', ...PAYMENTS_LINES.map(([line]) => line), 'bottom'].join('\n');
  const after = paymentsOverlay(before).split('\n');
  assert.equal(after[0], 'top');
  assert.equal(after.at(-1), 'bottom');
  assert.deepEqual(after.slice(1, -1), PAYMENTS_LINES.map(([, line]) => line));
  assert.throws(() => paymentsOverlay(after.join('\n')), /expected one deployed line/);
  assert.throws(() => replaceLines(before + '\n' + PAYMENTS_LINES[0][0], PAYMENTS_LINES), /expected one deployed line/);
});

test('admin overlay swaps the page and the reviewed lines, then renders from source', async () => {
  const after = adminOverlay(adminBaseline());
  for (const [, line] of ADMIN_LINES) assert.ok(after.includes(line));
  const page = await checkCandidate(after, readSourceFor, '');
  assert.ok(page.includes('ยอดบริการหลังลด'));
  assert.throws(() => adminOverlay(after), /differs from the reviewed source/);
});
