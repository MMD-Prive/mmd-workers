import test from 'node:test';
import assert from 'node:assert/strict';
import { adminOverlay, FN_LINES, OLD_FN_LINES } from './admin-partner-link-fix-overlay.mjs';
import { TARGET } from './admin-partner-link-fix-release.mjs';
import { partnerJobLink } from '../admin-worker/src/partner-job-link.js';

const live = () => ['const a = 1;', OLD_FN_LINES.join('\n'), 'tail();'].join('\n');

test('overlay swaps only the helper', () => {
  const before = live(), after = adminOverlay(before);
  assert.ok(after.includes(FN_LINES.join('\n')) && !after.includes(OLD_FN_LINES.join('\n')));
  assert.equal(after.replace(FN_LINES.join('\n'), OLD_FN_LINES.join('\n')), before);
});

test('overlay refuses a module that no longer matches', () => {
  assert.throws(() => adminOverlay('nothing'), /differs from the reviewed one/);
  assert.throws(() => adminOverlay(live() + '\n' + OLD_FN_LINES.join('\n')), /differs from the reviewed one/);
});

test('fixed helper behaves like the reviewed source helper', () => {
  const impl = new Function('__name', FN_LINES.join('\n') + '\nreturn partnerJobLinkOverlay;')(f => f);
  const j = o => JSON.stringify(o);
  const cases = [
    [j({ source_kind: 'partner', partner_name: 'Kendo' }), 'sess_1'],
    [j({ partner_record_id: 'recjegeHuesDmm7QP', source: 'canonical_agreement_capture' }), 'sess_1'],
    [j({ source_kind: 'direct', partner_record_id: 'recjegeHuesDmm7QP' }), 'sess_1'],
    [j({ source_kind: 'direct', partner_record_id: null }), 'sess_1'],
    [j({ partner_record_id: 'nope' }), 'sess_1'], ['not json', 'sess_1'], [null, 'sess_1'],
    [j({ partner_record_id: 'recjegeHuesDmm7QP' }), 'a/b?x'],
  ];
  for (const [raw, id] of cases) assert.deepEqual(impl(raw, id), partnerJobLink(raw, id), String(raw));
});

test('release target pins the active version', () => {
  assert.equal(TARGET.worker, 'admin-worker');
  assert.match(TARGET.version, /^[0-9a-f-]{36}$/);
  assert.match(TARGET.deployment, /^[0-9a-f-]{36}$/);
});
