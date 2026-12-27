// LINE-only signup approval overlays: #3844 (overlay) and MMD Member 690 on top of it
// (overlayMmdMember, #3855), then Elite (overlayElite). Pure: importing it never contacts production.
// Edits two functions of payment-review-runtime.js inside the deployed bundle and nothing else.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const digest = value => createHash('sha256').update(value).digest('hex');
const MODULE = '\n// src/payment-review-runtime.js\n';

// The bundler may append a number to a repeated name, so `clean` can print as `clean47`.
const REVIEW = [
  ['approval payload', /( +)\.\.\.approval,\n/,
    (all, pad) => `${all}${pad}...knownCustomerChecked ? { known_customer_checked: true } : {},\n`],
  ['payments request', / +const paymentsResponse = await sendReviewedProofToPayments\d*\(env, \{\n/,
    all => `  const knownCustomerChecked = body.known_customer_checked === true && approval.context_source === "liff_line_member_binding";\n${all}`],
  ['audit reason', /( +idempotency_key: idempotencyKey\d*,\n +)reason,(\n +result: "success",\n +authority: "payments-worker",)/,
    (all, head, tail) => `${head}reason: knownCustomerChecked ? \`\${reason} \\xB7 known_customer_checked\` : reason,${tail}`],
];
const CONTEXT = [
  ['binding state', /  let redCardMember = null;\n/, all => `${all}  let lineBinding = null;\n`],
  ['member count', /( +)if \(members\.length !== 1\) (throw httpError\d*\(409, members\.length \? "canonical_member_context_ambiguous" : "canonical_member_context_missing"\);\n)/,
    (all, pad, stop, names) => `${pad}const lineBindingOn = ${names.clean}(env.MEMBERSHIP_LINE_BINDING_ENABLED).toLowerCase() === "true" && ["standard", "premium"].includes(packageCode);\n`
      + `${pad}const firstSignup = lineBindingOn && members.length === 0 && ${names.safeCode}(rf.liff_intent) === "signup" && !${names.linkedRecordIds}(${names.fields}.member || ${names.fields}.Member).length;\n`
      + `${pad}if (!firstSignup && members.length !== 1) ${stop}`],
  ['linked member', /\(id\) => id !== members\[0\]\.id\)/, () => '(id) => id !== members[0]?.id)'],
  ['member fields', /const memberFields = members\[0\]\.fields \|\| \{\};/, () => 'const memberFields = members[0]?.fields || {};'],
  ['renewal session', /( +)renewalSessionId = safeText\d*\(rf\.renewal_session_id, 180\);\n/,
    (all, pad, names) => `${all}${pad}if (lineBindingOn && !${names.memberEmail}) {\n${pad}  lineBinding = { renewal_record_id: renewal.id };\n`
      + `${pad}  contextSource = "liff_line_member_binding";\n${pad}}\n`],
  ['membership stop', /if \(paymentStage === "membership" && !(memberEmail\d*)\) throw/, (all, email) => `if (paymentStage === "membership" && !${email} && !lineBinding) throw`],
  ['approval context', /( +)\.\.\.redCardMember \|\| \{\},\n/, (all, pad) => `${all}${pad}...lineBinding || {},\n`],
];

// #3855, live since 2026-12-23.
const MMD_MEMBER = [
  ['paid package', /(canonicalPackageCode\d*)\(rf\.requested_package\) !== packageCode/,
    (all, canonical) => `${canonical}(/^publicmem_mmd_member_[a-f0-9]{24}$/.test(String(rf.payment_intent_session_id || "").trim()) ? "mmd_member" : rf.requested_package) !== packageCode`],
  ['signup packages', /(const lineBindingOn = [^\n]*)\["standard", "premium"\]\.includes\(packageCode\);/,
    (all, head) => `${head}["standard", "premium", "mmd_member"].includes(packageCode);`],
];

// Same rule as liffPaidPackage in shared/liff-signup-package.mjs.
const ELITE = [
  ['paid package', /\/\^publicmem_mmd_member_\[a-f0-9\]\{24\}\$\/\.test\((String\(rf\.payment_intent_session_id \|\| ""\)\.trim\(\))\) \? "mmd_member" : rf\.requested_package/,
    (all, session) => `/^publicmem_(mmd_member|elite)_[a-f0-9]{24}$/.exec(${session})?.[1] || rf.requested_package`],
  ['signup packages', /(const lineBindingOn = [^\n]*)\["standard", "premium", "mmd_member"\]\.includes\(packageCode\);/,
    (all, head) => `${head}["standard", "premium", "mmd_member", "elite"].includes(packageCode);`],
];

const count = (text, pattern) => [...text.matchAll(new RegExp(pattern.source, 'g'))].length;

function moduleRange(code) {
  const module = code.indexOf(MODULE);
  assert.ok(module >= 0 && code.indexOf(MODULE, module + 1) === -1, 'expected one payment review module');
  // Earlier overlays left comments inside modules, so only a file path ends one.
  const next = code.slice(module + MODULE.length).search(/^\/\/ [\w@./-]+\.(?:mjs|js|ts|mts|html|json|txt|sql)$/m);
  return [module, next < 0 ? code.length : module + MODULE.length + next];
}

export function functionRange(code, name) {
  const [module, end] = moduleRange(code);
  const opening = new RegExp(`^async function ${name}\\d*\\(`, 'm');
  const body = code.slice(module, end);
  assert.equal([...body.matchAll(new RegExp(opening.source, 'gm'))].length, 1, `expected one ${name}`);
  const start = module + body.search(opening);
  const close = code.indexOf('\n}\n', start);
  assert.ok(close > start && close < end, `${name} is not terminated`);
  return [start, close + 2];
}

function names(module, context) {
  const one = (text, pattern, label) => {
    const found = [...new Set([...text.matchAll(pattern)].map(match => match[1]))];
    assert.equal(found.length, 1, `expected one printed name for ${label}`);
    return found[0];
  };
  return {
    clean: one(module, /^function (clean\d*)\(/gm, 'clean'),
    safeCode: one(module, /^function (safeCode\d*)\(/gm, 'safeCode'),
    linkedRecordIds: one(module, /^function (linkedRecordIds\d*)\(/gm, 'linkedRecordIds'),
    fields: one(context, /linkedRecordIds\d*\((fields\d*)\.member \|\| fields\d*\.Member\)/g, 'fields'),
    memberEmail: one(context, /\blet (memberEmail\d*) = /g, 'memberEmail'),
  };
}

function edit(text, edits, printed) {
  for (const [label, pattern, replace] of edits) {
    assert.equal(count(text, pattern), 1, `expected one place for: ${label}`);
    text = text.replace(pattern, (...args) => {
      const groups = args.slice(0, args.findIndex(value => typeof value === 'number'));
      return replace(...groups, printed);
    });
  }
  return text;
}

export function overlayMmdMember(code) {
  const [start, end] = functionRange(code, 'buildApprovalContext');
  const context = code.slice(start, end);
  assert.ok(!context.includes('publicmem_mmd_member_'), 'MMD Member approval is already present');
  return code.slice(0, start) + edit(context, MMD_MEMBER) + code.slice(end);
}

export function overlayElite(code) {
  const [start, end] = functionRange(code, 'buildApprovalContext');
  const context = code.slice(start, end);
  assert.ok(!context.includes('publicmem_(mmd_member|elite)_'), 'Elite approval is already present');
  return code.slice(0, start) + edit(context, ELITE) + code.slice(end);
}

export function overlay(code) {
  const parts = ['commitReview', 'buildApprovalContext'].map(name => functionRange(code, name));
  const [review, context] = parts.map(([start, end]) => code.slice(start, end));
  assert.ok(![review, context].some(text => /knownCustomerChecked|lineBinding/.test(text)), 'LINE signup approval is already present');
  const after = [edit(review, REVIEW), edit(context, CONTEXT, names(code.slice(...moduleRange(code)), context))];
  assert.ok(parts[0][1] <= parts[1][0], 'unexpected function order');
  return code.slice(0, parts[0][0]) + after[0] + code.slice(parts[0][1], parts[1][0]) + after[1] + code.slice(parts[1][1]);
}
