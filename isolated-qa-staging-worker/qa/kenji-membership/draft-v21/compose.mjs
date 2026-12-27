import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function compose(entry) {
  const v25 = "||url.pathname==='/member/kenji/draft-v25'";
  const current = createHash('sha256').update(entry).digest('hex') ===
    '9674e382b7dde1e50cbfd432b0b05d281468baa2ba032853701ebe157ae08318';
  const previous = original(current ? entry.replace(v25, '') : entry);
  const marker = "if(url.pathname==='/member/kenji/draft-v21')return perDraft";
  assert.equal(previous.split(marker).length,2);
  return previous.replace(marker,"if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25'||url.pathname==='/member/kenji/draft-v26')return perDraft");
}

function original(entry) {
  const hash = createHash('sha256').update(entry).digest('hex');
  // V2.2 keeps the verified LIFF handoff and room path intact.
  if (hash === '26ea987327a07a10df2da7b01dcbbb73461fae91c60efff05f8739bc145f4079') return entry;
  const expand = source => source.replace("if(url.pathname==='/member/liff'){\n    const login=draftLogin",
    "if(url.pathname==='/member/liff'||url.pathname==='/member/liff/'){\n    const login=draftLogin");
  if (hash === '754752346037f98ab81c8fb6cc8cc54ff29e11da10e382fd77de885a8386aa93') return expand(entry);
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
  if(url.pathname==='/member/liff'||url.pathname==='/member/liff/'){
    const login=draftLogin(r,e,renderLiffHomeReturnShell);
    if(login)return login;
  }`);
}
