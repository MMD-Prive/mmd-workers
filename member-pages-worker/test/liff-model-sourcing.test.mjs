import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelSourcingUI } from '../src/liff-model-sourcing.js';
import { handleLiffMemberShell } from '../src/liff-member-shell.js';

test('new model request preserves existing named requests and carries actionable sourcing details', () => {
  const ids = ['requested-model-mode', 'model-sourcing-fields', 'requested-model-name', 'requested-model-reason', 'requested-model-social', 'sourcing-date', 'sourcing-spec', 'sourcing-budget', 'sourcing-time', 'sourcing-area'];
  const nodes = Object.fromEntries(ids.map(id => [id, { value: '', label: {}, addEventListener(type, callback) { this[type] = callback; }, closest() { return this.label; }, focus() {} }]));
  const panel = {};
  const ui = createModelSourcingUI({ querySelector: selector => nodes[selector.slice(1)], closest: () => panel });
  nodes['requested-model-name'].value = 'Requested name';
  nodes['requested-model-reason'].value = 'Event';
  assert.deepEqual(ui.details(), { model_name: 'Requested name', reason: 'Event' });
  nodes['requested-model-mode'].value = 'named';
  ui.open();
  assert.equal(panel.open, true);
  assert.equal(nodes['requested-model-mode'].value, 'named');
  assert.equal(nodes['model-sourcing-fields'].disabled, true);
  nodes['requested-model-mode'].value = 'new';
  nodes['requested-model-mode'].change();
  assert.match(nodes['sourcing-date'].value, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(nodes['requested-model-name'].required, false);
  assert.equal(nodes['model-sourcing-fields'].disabled, false);
  nodes['sourcing-spec'].value = 'สูง 180 ซม.';
  nodes['sourcing-budget'].value = '10000';
  nodes['sourcing-date'].value = '2026-11-29';
  nodes['sourcing-time'].value = '20:30';
  nodes['sourcing-area'].value = 'สุขุมวิท';
  const details = ui.details();
  assert.equal(details.model_name, 'หาโมเดลใหม่ตามสเปก');
  assert.match(details.reason, /สูง 180 ซม./);
  assert.match(details.reason, /10,000 บาท/);
  assert.match(details.reason, /2026-11-29 20:30 \(Asia\/Bangkok\)/);
  assert.match(details.reason, /สุขุมวิท/);
  nodes['requested-model-mode'].value = 'named';
  ui.reset();
  assert.equal(nodes['model-sourcing-fields'].disabled, true);
  assert.equal(nodes['requested-model-name'].required, true);
});

test('normal MY MMD entry renders the new request and compiles its embedded controller', async () => {
  const response = handleLiffMemberShell(new Request('https://www.mmdbkk.com/member/liff'));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /data-view="my-requests" data-by-your-request><i[^>]*>＋<\/i>By Your Request/);
  assert.match(html, /sourcingUI.details\(\)/);
  assert.match(html, /request_type:"your_request"/);
  for (const script of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) new Function(script[1]);
});
