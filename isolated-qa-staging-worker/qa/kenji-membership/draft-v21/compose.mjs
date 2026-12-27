import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function compose(entry) {
  assert.equal(createHash('sha256').update(entry).digest('hex'),
    '86f9a3186a0effc11ea3ba54c83092857b3ac2d871f1bfad133f97de5d7fc0dd');
  const marker = 'export default {\n ...baseLV15,\n fetch(r,e,c){\n  const url=new URL(r.url);';
  assert.equal(entry.split(marker).length,2);
  return entry.replace(marker, `import {draft as perDraft} from './per-draft-v21.mjs';
import {trialOwner as draftOwner} from './qa-job-ledger.mjs';
${marker}
  if(url.pathname==='/member/kenji/draft-v21')return perDraft(r,e,verifiedHomeAccount,draftOwner);`);
}
