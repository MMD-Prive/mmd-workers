// private_model_v2 overlays (#3715). Pure: importing this never contacts production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pageTemplate, readSource } from './admin-create-job-form-overlay.mjs';

export const digest = value => createHash('sha256').update(value).digest('hex');
export const OLD_PAGE_SOURCE = 'f8cf0e5d1523fe52abb9f1b0a5964bde1d06a220';
export const NEW_PAGE_SOURCE = 'b352fd532a701fbc6bab99cb5b7c2089feef517e';
export const OLD_PAGE_SHA256 = '411ee6e655b4d76451a358c711aa8191394a9b55e4e94325220de9b6bdc509f3';
export const NEW_PAGE_SHA256 = '56522de7c4d750868421cb774561574c20cf18441ce26244b9861eb7c2c6553c';

const LIST = '["private_model_v1", "public_model_v1"]';
const LIST_V2 = '["private_model_v1", "private_model_v2", "public_model_v1"]';
const change = (before, find, put) => {
  assert.ok(before.includes(find));
  return [before, before.replace(find, put)];
};

export const PAYMENTS_LINES = [
  change('  check((' + LIST + '.includes(price.deposit_policy) || readCuratedPaymentTerms(fields)) && price.deposit_below_minimum === false);', LIST, LIST_V2),
  change('    ...' + LIST + '.includes(source.deposit_policy) ? { deposit_policy: source.deposit_policy, deposit_requested_percent: numberOrNull(source.deposit_requested_percent) } : {},', LIST, LIST_V2),
  change('    const privateModelDeposit = !components && paymentStage === "deposit" && body.deposit_policy === "private_model_v1";',
    'body.deposit_policy === "private_model_v1";', '["private_model_v1", "private_model_v2"].includes(body.deposit_policy);'),
  change('    const depositBasisThb = privateModelDeposit || publicModelDeposit ? serviceAmountThb + discountThb : serviceAmountThb;',
    'privateModelDeposit || publicModelDeposit', 'privateModelDeposit && body.deposit_policy !== "private_model_v2" || publicModelDeposit'),
  change('      ...privateModelDeposit ? { deposit_policy: "private_model_v1", deposit_requested_percent: requestedPrivatePercent } : publicModelDeposit ? { deposit_policy: "public_model_v1", deposit_requested_percent: 20 } : {},',
    'privateModelDeposit ? { deposit_policy: "private_model_v1",', 'privateModelDeposit ? { deposit_policy: body.deposit_policy,'),
];

export const ADMIN_LINES = [
  change('  return pricing?.deposit_policy === "private_model_v1" && pricing.deposit_requested_percent === 30 && Number.isFinite(pricing.deposit_due_thb) && pricing.deposit_due_thb > 0 ? pricing.deposit_due_thb : null;',
    'pricing?.deposit_policy === "private_model_v1"', '["private_model_v1", "private_model_v2"].includes(pricing?.deposit_policy)'),
  change('  const deposit_amount_thb = curatedTerms ? curatedTerms.deposit_amount_thb : payment_type !== "deposit" ? void 0 : privateModelDeposit ? Math.min(service_amount_thb, Math.ceil(depositBasis * deposit_percent / 100 / 500) * 500) : Math.min(service_amount_thb, Math.ceil((jobVisibility === "public" ? depositBasis * 20 : service_amount_thb * CUSTOMER_DEPOSIT_PERCENT) / 100));',
    'Math.ceil(depositBasis * deposit_percent', 'Math.ceil(service_amount_thb * deposit_percent'),
  change('    ...curatedTerms ? { deposit_policy: CURATED_DEPOSIT_POLICY, curated_payment_terms: curatedTerms } : privateModelDeposit ? { deposit_policy: "private_model_v1" } : jobVisibility === "public" ? { deposit_policy: "public_model_v1" } : {},',
    'privateModelDeposit ? { deposit_policy: "private_model_v1" }', 'privateModelDeposit ? { deposit_policy: "private_model_v2" }'),
  change('  const grossPolicy = ["public_model_v1", "private_model_v1"].includes(pricing.deposit_policy);',
    '"private_model_v1"]', '"private_model_v1", "private_model_v2"]'),
];

// Each reviewed line must exist exactly once; every other line stays byte-identical.
export function replaceLines(code, pairs) {
  const lines = code.split('\n');
  for (const [before, after] of pairs) {
    const found = lines.flatMap((line, i) => line === before ? [i] : []);
    assert.equal(found.length, 1, 'expected one deployed line: ' + before.trim().slice(0, 70));
    lines[found[0]] = after;
  }
  return lines.join('\n');
}

export const paymentsOverlay = code => replaceLines(code, PAYMENTS_LINES);

export function adminOverlay(code, read = readSource) {
  const before = pageTemplate(read(OLD_PAGE_SOURCE));
  const after = pageTemplate(read(NEW_PAGE_SOURCE));
  assert.equal(digest(before), OLD_PAGE_SHA256, 'reviewed old page changed');
  assert.equal(digest(after), NEW_PAGE_SHA256, 'reviewed new page changed');
  const start = code.indexOf(before);
  assert.ok(start >= 0 && code.indexOf(before, start + 1) === -1, 'deployed Create Job page differs from the reviewed source');
  return replaceLines(code.slice(0, start) + after + code.slice(start + before.length), ADMIN_LINES);
}

// The form render check asks for its own source revision; answer with this release's page.
export const readSourceFor = () => readSource(NEW_PAGE_SOURCE);
