import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function compose(entry) {
  const hash = createHash('sha256').update(entry).digest('hex');
  const marker = "  if(url.pathname==='/member/kenji/draft-v21')return perDraft(r,e,verifiedHomeAccount,draftOwner);";
  if (hash === '86f9a3186a0effc11ea3ba54c83092857b3ac2d871f1bfad133f97de5d7fc0dd') {
    const start = 'export default {\n ...baseLV15,\n fetch(r,e,c){\n  const url=new URL(r.url);';
    entry = entry.replace(start, `import {draft as perDraft} from './per-draft-v21.mjs';
import {trialOwner as draftOwner} from './qa-job-ledger.mjs';
${start}
${marker}`);
  }
  assert.equal(createHash('sha256').update(entry).digest('hex'),
    '61f59fd0f852c821699e79ede9b912f8e6f3c588c3d35e592be2940279c5fc0a');
  return entry.replace('import {draft as perDraft}', 'import {draft as perDraft, draftLogin}')
    .replace(marker, `${marker}
  if(url.pathname==='/member/liff'){
    const login=draftLogin(r,e,renderLiffHomeReturnShell);
    if(login)return login;
  }`);
}
