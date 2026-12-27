import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repository = 'bb73607fcb40f9a3bff39aa67f99d669a4c2327f';
const source = (ref, name) => execFileSync('git', ['show', ref + ':admin-worker/src/' + name + '.js'], {encoding:'utf8'});
const digest = input => createHash('sha256').update(input).digest('hex');
const ascii = str => str.replace(/[^\x00-\x7f]/gu, char => {
  const code = char.codePointAt(0);
  assert.ok(code <= 65535);
  return (code < 256 ? '\\x' : '\\u') + code.toString(16).toUpperCase().padStart(code < 256 ? 2 : 4, '0');
});

function once(code, before, after) {
  const i = code.indexOf(before);
  assert.ok(i >= 0 && code.indexOf(before, i + before.length) === -1, 'expected one exact anchor: ' + before.slice(0,55));
  return code.slice(0,i) + after + code.slice(i + before.length);
}

export function overlay(code, read = source) {
  assert.equal(digest(code), 'a4747282d61e088af51b8a236b7d680f8f4817fcf7140017f094f444014cc7d8', 'active code digest changed');
  const helper = read(repository, 'payment-review-customer-display')
    .replace(/^import [^\n]+\n/, '').replace(/^export /gm, '');
  // Isolate the source module's private names from Wrangler's flattened namespace.
  const namespace = 'mmdMoneyControl3372';
  assert.ok(!code.includes(namespace));
  code = once(code, '// src/payment-review-display-context.js\n',
    'const ' + namespace + ' = (() => {\n' + helper + '\nreturn { paymentCustomerEvidence, enrichPaymentCustomerDisplay };\n})();\n// src/payment-review-display-context.js\n');
  code = once(code, 'async function enrichPaymentReviewContext(items, proofs, { list: list11, paymentsTable: paymentsTable2, sessionsTable: sessionsTable4 })',
    'async function enrichPaymentReviewContext(items, proofs, { list: list11, paymentsTable: paymentsTable2, sessionsTable: sessionsTable4, collectCustomerEvidence })');
  for (const [original, proof] of [
    ['block(item3, "review_context_unavailable")', 'proofs.find(row => row.id === item3.proof_record_id)?.fields || {}'],
    ['block(item3, matches3.length ? "canonical_payment_ambiguous" : "canonical_payment_context_missing")', 'proofs.find(row => row.id === item3.proof_record_id)?.fields || {}'],
    ['block(item3, "payment_context_mismatch")', 'proof'],
  ]) {
    const capture = '{ const blocked = ' + original + '; collectCustomerEvidence?.(blocked, ' + proof + '); return blocked; }';
    code = original.includes('unavailable')
      ? once(code, 'items.map((item3) => ' + original + ')', 'items.map((item3) => ' + capture + ')')
      : once(code, 'return ' + original + ';', capture);
  }
  code = once(code, 'return issues.reduce((row, issue2) => block(row, issue2), result3);',
    'const reviewed = issues.reduce((row, issue2) => block(row, issue2), result3); collectCustomerEvidence?.(reviewed, proof, p); return reviewed;');
  code = once(code, 'items = await enrichPaymentReviewContext(items, records, {',
    'const customerEvidence = new Map();\n    items = await enrichPaymentReviewContext(items, records, {\n      collectCustomerEvidence(item, proof, payment) { customerEvidence.set(item.proof_record_id, mmdMoneyControl3372.paymentCustomerEvidence(item, proof, payment)); },');
  code = once(code, 'items = await enrichDiscoveryNames(items, discovery);',
    'items = await enrichDiscoveryNames(items, discovery);\n    items = await mmdMoneyControl3372.enrichPaymentCustomerDisplay(items, customerEvidence, {list: discovery.list, clientsTable: clientsTable2(env), membersTable: membersTable2(env), indexTable: discovery.tables.index});');
  const home = 'money-control-worker-home';
  const oldUI = read(repository + '^1', home);
  const newUI = read(repository, home);
  for (const [start, newStart, end] of [
    ['  function row(r)', '  function customerDisplay(r)', '  let evidenceUrl='],
    ['  function renderDetail(r)', '  function renderDetail(r)', '  function chooseDecision('],
  ]) {
    const between = (s, a, b) => {
      const i = s.indexOf('\n' + a), j = s.indexOf('\n' + b, i + 1);
      assert.ok(i >= 0 && j > i);
      return ascii(s.slice(i + 1, j));
    };
    code = once(code, between(oldUI,start,end), between(newUI,newStart,end));
  }
  return code;
}
