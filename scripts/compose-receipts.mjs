// Offline release composition. Read only the two exact single-module downloads.
// node scripts/compose-receipts.mjs payments|admin <active version id> <input> <new output>
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { strict as assert } from 'node:assert';
import { composeAdmin } from './compose-admin-split.mjs';

export const bases = {
  payments: ['44f5e598-16c1-4409-8e1a-bcb9747efd10','4aa5e45a42d4b341175324eaf3759ce1df3e660cc44572b5543adf06b57cb6f2'],
  admin: ['dd089131-6703-4f95-856f-8d514c6a0c95','6e16ad2014eb5077a4e9db8d1f2eb64ba49fd53cd04fd9f2aa6b03257b90c930']
};
export const sha = s => createHash('sha256').update(s).digest('hex');
function read(file, hash) {
  const s = readFileSync(new URL('../'+file, import.meta.url),'utf8');
  if (hash) assert.equal(sha(s),hash,file+' has changed');
  return s;
}
function patch(s, anchor, change) {
  assert.ok(s.includes(anchor) && s.indexOf(anchor) === s.lastIndexOf(anchor),'non-unique or missing '+anchor);
  return s.replace(anchor,()=>change);
}
// Keep the already-merged reassignment checks that #3976 expects. v461
// carries the neutral issuer exception, but lacks the preceding time check.
// Restrict held replacements to the pending deposit case from the contract.
function restorePaymentLinkGuards(s) {
  const currency = read('shared/model-link-currency.mjs','2becb6cb329ce8b081128d6223839ebfd14890a026dd21779ba170fe61edb1b5');
  const reissue = read('payments-worker/confirmation-link-reissue.js','a813247883798a034cc4b3894f705ad661a98389bc7a7ac18953e2e306416179');
  const first = currency.slice(0,currency.indexOf('// Reissue')).replace(/^export /gm,'');
  const marker = 'function supersededModelConfirmation(fields, claims, token) {';
  s = patch(s,marker,'const {modelChangedAt,modelLinkReplaced}=(()=>{\n'+first+'\nreturn {modelChangedAt,modelLinkReplaced};\n})();\n'+marker);
  for (const fields of ['fields2','session.fields']) {
    const check='supersededModelConfirmation('+fields+', claims, token4)';
    s = patch(s,check,'modelLinkReplaced('+fields+', claims) || '+check);
  }
  const start = reissue.indexOf('    const approved = approvedForConfirmation(');
  const held = reissue.slice(start,reissue.indexOf('    if (!approved && !heldReplacement)',start))
    .replaceAll('PAYMENT_FIELDS.', 'PAYMENT_FIELDS3.').replaceAll('clean(', 'clean21(');
  const boundary = 'async function handleModelConfirmationReissue(';
  const index = s.indexOf(boundary);
  assert(index>0 && s.lastIndexOf(boundary)===index);
  let model = patch(s.slice(index),'    if (!approvedForConfirmation(session, payment, sessionId)) {',held+
    `    const pendingDeposit = heldReplacement &&
      clean21(payment.fields?.[PAYMENT_FIELDS3.paymentStage],80).toLowerCase()==="deposit" &&
      clean21(payment.fields?.[PAYMENT_FIELDS3.paymentStatus],80).toLowerCase()==="pending" &&
      clean21(payment.fields?.[PAYMENT_FIELDS3.verificationStatus],80).toLowerCase()==="pending_review" &&
      clean21(session.fields?.[SESSION_FIELDS4.paymentStatus],80).toLowerCase()==="pending";
    if (!approved && !pendingDeposit) {`);
  const response = reissue.split('\n').find(line=>line.includes('held_until_payment_approval: true'));
  assert(response);
  model = patch(model,'      model_confirmation_url: modelUrl,',response);
  return s.slice(0,index)+model;
}
function composePayments(s) {
  const projection = read('payments-worker/liff-proof-projection.mjs','dc02cc12e8bb321e630f51d6ccceaa87c4d9cc666883fcda8c3116e3f2bd3d55');
  const reviewed = read('payments-worker/reviewed-membership-write-through.js','643a22cea29598ac6b2f0ff6a76f091c57398de928f35cd25864334ef8a59f19');
  const hook = reviewed.slice(reviewed.indexOf('async function withSignupProjection('), reviewed.indexOf('function withReceipt('));
  // Keep v461's original uploader and all payment/entitlement decisions intact.
  const helper = projection.slice(projection.indexOf('const clean'),projection.indexOf('// Bookkeeping')) +
    projection.slice(projection.indexOf('function projectionRequest(')).replace(/^export /gm,'');
  const marker = '// reviewed-membership-write-through.js';
  s = patch(s,marker, 'const syncLiffSignupMaterialization = (()=>{\n'+helper+'\nreturn syncLiffSignupMaterialization;\n})();\n'+hook+marker);
  for(const receipt of ['successReceipt(plan, row.id, true)','receipt2'])
    s = patch(s,'return withReceipt(response, payload, '+receipt+');','return withSignupProjection(env, response, payload, '+receipt+', plan.payment_ref);');
  return restorePaymentLinkGuards(s);
}
export function compose(name,id,source) {
  assert(Object.hasOwn(bases,name));
  assert.deepEqual([id,sha(source)],bases[name],'unexpected base, stop and rebase');
  return name === 'payments' ? composePayments(source) : composeAdmin(source,read,patch);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name,id,input,out] = process.argv.slice(2);
  const code = compose(name,id,readFileSync(input,'utf8'));
  writeFileSync(out,code,{flag:'wx',mode:0o600});
  console.log(name,sha(code));
}
