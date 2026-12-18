import test from 'node:test';
import assert from 'node:assert/strict';
import { LINES, overlay, replaceLines } from './partner-bridge-notify-overlay.mjs';
import { runNotifyScenarios } from './partner-bridge-notify-fixture-check.mjs';
import { TARGET } from './partner-bridge-notify-release.mjs';
import { notifyPartnerJobAfterOfficialVerify } from '../payments-worker/partner-job-confirm.js';

test('pins the reviewed active payments version after the v2 release', () => {
  assert.equal(TARGET.version, '41b4af5c-cc6c-46d1-ac53-58d38943f015');
  assert.match(TARGET.deployment, /^[0-9a-f-]{36}$/);
  assert.match(TARGET.live, /^[0-9a-f]{64}$/);
  assert.match(TARGET.candidate, /^[0-9a-f]{64}$/);
  assert.notEqual(TARGET.live, TARGET.candidate);
});

test('overlay changes exactly the reviewed lines and refuses drift or a second run', () => {
  const before = ['top', ...LINES.map(([line]) => line), 'bottom'].join('\n');
  const after = overlay(before).split('\n');
  assert.equal(after[0], 'top');
  assert.equal(after.at(-1), 'bottom');
  assert.equal(after.slice(1, -1).join('\n'), LINES.map(([, line]) => line).join('\n'));
  assert.throws(() => overlay(after.join('\n')), /expected one deployed line/);
  assert.throws(() => replaceLines(before + '\n' + LINES[0][0]), /expected one deployed line/);
});

test('the Bridge notice reaches the Partner with the model rate and never the customer amount', async () => {
  await runNotifyScenarios(notifyPartnerJobAfterOfficialVerify);
});
