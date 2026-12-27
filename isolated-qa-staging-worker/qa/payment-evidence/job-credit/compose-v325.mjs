// Offline only. Apply after #3794 and before the #3800 renewal overlay.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const evidence = 'payment-evidence.mjs';
const payments = 'qa-job-payments.mjs';
function verify(name, source, expected) {
  if (typeof source !== 'string' || createHash('sha256').update(source).digest('hex') !== expected)
    throw new Error('Unexpected isolated QA module: ' + name);
}
function once(source, anchor, next) {
  if (source.split(anchor).length !== 2) throw new Error('Unexpected QA source anchor');
  return source.replace(anchor, () => next);
}

export function composeCredit(modules) {
  let e = modules[evidence], p = modules[payments];
  verify(evidence, e, '2a95a6863cbafba93541b86c1b6a54d862a0c87c0f1dc54ab4f5e7c61cab331b');
  const source = readFileSync(new URL('./credit-evidence.mjs', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf('// Sanitized QA observation'), source.indexOf('\nexport {readCreditB}'));
  const marker = '// RPC is read-only';
  e = once(e, marker, '\n' + block + marker);
  e = once(e, 'rows,recentSignup,source:', 'rows,recentSignup,creditJob:await readCreditB(env),source:');

  // Payments already resolves the primary owner and projects confirmed receipts and credit.
  p = "import {observeCreditB} from './payment-evidence.mjs';\n" + p;
  p = once(p, 'return {review,history,date:', 'return {review,history,creditPaid:cents(view.paid_credit_thb),creditBonus:cents(view.bonus_credit_thb),date:');
  const due = '  if(item.review?.due)rows.push';
  p = once(p, due, "  if(credit)rows.splice(-1,0,['ในจำนวนนี้เป็นเครดิตซื้อ',item.creditPaid],['ในจำนวนนี้เป็นเครดิตโบนัส',item.creditBonus]);\n" + due);
  const start = '      if (!env.QA_JOB_FIXTURE_LEDGER_V1) return previous;\n';
  const end = '\n    };\n    signal.throwIfAborted();';
  const from = p.indexOf(start), to = p.indexOf(end, from);
  if (from < 0 || to < 0 || !p.slice(from, to).includes('legacyPanel(env,subject)'))
    throw new Error('Unexpected history panel');
  p = p.slice(0, from) + start + [
    '      let result;',
    '      try {result=(await legacyPanel(env,subject))+previous;} catch {result=section(pending)+previous;}',
    '      signal.throwIfAborted();',
    '      await observeCreditB(env,subject,items);',
    '      return result;'
  ].join('\n') + p.slice(to);

  // Do not return either output if even one byte differs from the tested v326 pair.
  verify(payments, p, '181953265e9e8e431384920c40155e35af3382f3f010eb7ee98ed50b97c3b3e3');
  verify(evidence, e, '2ba5cde73970a86be7d956973afae4bbdccc4750032b9167a9b5483fba10aff3');
  return {[payments]:p, [evidence]:e};
}
