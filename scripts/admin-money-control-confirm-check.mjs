// Fixture-only check of a candidate admin-worker bundle produced by admin-money-control-confirm-overlay.mjs.
// Usage: node scripts/admin-money-control-confirm-check.mjs <candidate-file>
// It renders the bundled Money Control page and drives the owner flow against fixture responses.
// No network, no production data, no payment writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { templateBody } from './admin-money-control-confirm-overlay.mjs';
import { PAYMENT_JOB_SUGGESTIONS_SCRIPT } from '../admin-worker/src/payment-job-suggestions.mjs';
import { slipLabels } from '../shared/payment-proof-ops-summary.mjs';

export function renderCandidatePage(code) {
  const marker = '// src/money-control-worker-home.js\nvar PAGE6 = `';
  const i = code.indexOf(marker);
  assert.ok(i >= 0 && code.indexOf(marker, i + 1) === -1, 'expected one Money Control page');
  const [from, to] = templateBody(code, i + marker.length);
  const body = code.slice(from, to);
  return new Function('PAYMENT_JOB_SUGGESTIONS_SCRIPT', 'mmd3782_slipLabels', 'return `' + body + '`;')(
    PAYMENT_JOB_SUGGESTIONS_SCRIPT, slipLabels);
}

export async function driveOwnerFlow(html, packageCode = 'premium') {
  const els = new Map(), actions = [];
  class Element {
    constructor() { this.listeners = {}; this.dataset = {}; this.value = ''; this.children = []; this.textContent = ''; this.open = false; }
    addEventListener(k, fn) { this.listeners[k] = fn; }
    replaceChildren(...c) { this.children = c; }
    append(...c) { this.children.push(...c); }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const text = e => [e.textContent, ...e.children.map(c => typeof c === 'string' ? c : text(c))].join(' ');
  const el = k => { if (!els.has(k)) els.set(k, new Element()); return els.get(k); };
  const href = 'https://example.invalid/internal/admin/payments?proof_id=web_test';
  const fetch = async (path, options) => {
    if (path.includes('/evidence?')) return new Response('fixture', {headers: {'Content-Type': 'image/png'}});
    if (path.includes('review-queue')) return Response.json({ok: true, items: [{proof_id: 'web_test', status: 'pending',
      session_id: 'job_test', payment_stage: 'membership', evidence_amount_thb: 2500, channel: 'web_pay'}]});
    const body = JSON.parse(options.body); actions.push(body.action);
    if (body.action === 'owner_preview') return Response.json({ok: true, summary: {customer: 'Synthetic', session_id: 'job_test',
      amount: 2500, stage: 'membership', package_code: 'premium', remaining: 0, snapshot: 'a'.repeat(64), proof_id: 'web_test'}});
    return Response.json({ok: true, proof_id: 'web_test', decision: 'approve', authority: 'payments-worker', money_truth_changed: true,
      payment_ref: 'PAY-T', audit_event_id: 'AUD-T',
      membership_write_through: {status: 'materialized', action: 'activate', package_code: packageCode, expire_at: '2028-12-30T16:59:59Z'}});
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: {getElementById: el, createElement: () => new Element(), createDocumentFragment: () => new Element()},
    location: {href, origin: new URL(href).origin}, URL, URLSearchParams, Date, Set, Intl, Option: Element, fetch, addEventListener() {}});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(actions, ['owner_preview']);
  el('owner-approve').listeners.click();
  assert.deepEqual(actions, ['owner_preview'], 'first tap must not settle');
  assert.equal(el('owner-dialog').open, true, 'confirm dialog must open');
  const confirm = el('owner-confirm');
  await Promise.all([confirm.listeners.click(), confirm.listeners.click()]);
  assert.deepEqual(actions, ['owner_preview', 'owner_receive'], 'exactly one settlement');
  return text(el('owner-receipt'));
}

if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const code = readFileSync(process.argv[2], 'utf8');
  const html = renderCandidatePage(code);
  const receipt = await driveOwnerFlow(html);
  assert.match(receipt, /AUD-T/);
  assert.match(receipt, /ยืนยันสิทธิ์สมาชิกแล้ว/);
  assert.doesNotMatch(receipt, /ไม่ตรงกับที่ตรวจ/);
  const mismatch = await driveOwnerFlow(html, 'standard');
  assert.match(mismatch, /ไม่ตรงกับที่ตรวจ/);
  console.log('Money Control confirm candidate: confirm dialog, one settlement, receipt and package mismatch warning OK');
}
