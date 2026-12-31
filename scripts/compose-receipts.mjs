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
  return s;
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
