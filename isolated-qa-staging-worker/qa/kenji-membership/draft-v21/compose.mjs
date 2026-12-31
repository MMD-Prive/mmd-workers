import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

export function extendV26Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v26')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v26'||url.pathname==='/member/kenji/draft-v27')return perDraft");
}

export function extendV27Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v27')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v27'||url.pathname==='/member/kenji/draft-v28')return perDraft");
}

export function extendV28Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v28')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v28'||url.pathname==='/member/kenji/draft-v29')return perDraft");
}

export function extendV29Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v29')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v29'||url.pathname==='/member/kenji/draft-v30')return perDraft");
}

export function extendV30Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v30')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v30'||url.pathname==='/member/kenji/draft-v31')return perDraft");
}

export function extendV31Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v31')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v31'||url.pathname==='/member/kenji/draft-v32')return perDraft");
}

export function extendV32Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v32')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v32'||url.pathname==='/member/kenji/draft-v33')return perDraft");
}

export function extendV33Dispatch(entry) {
  const marker = "||url.pathname==='/member/kenji/draft-v33')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "||url.pathname==='/member/kenji/draft-v33'||url.pathname==='/member/kenji/draft-v34')return perDraft");
}

export function compose(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    'de9e3ea0d3d48fab7c565ab4834f416bd427a4453cd944bd085c6616cbb56a25';
  return extendV33Dispatch(current ? entry : composeV33(entry));
}
function composeV33(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    'a2dcfbab2949e8aff05faf32e6f14bee055da33283bd9993034008f5e258f569';
  return extendV32Dispatch(current ? entry : composeV32(entry));
}
function composeV32(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    '3c3fa33e8ac049c9e6910c18647fef2b1b4ceebcf8183e7727268dfb7f8285be';
  return extendV31Dispatch(current ? entry : composeV31(entry));
}
function composeV31(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    '5c5627f092e185762718d69cd0b9c81dd022305c540c4e79fd51ea8df47d794f';
  return extendV30Dispatch(current ? entry : composeV30(entry));
}
function composeV30(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    'd4f8278e2300cf2b02aee6130baf2dc344f62a9412b04fba9aeaec6bb06ff05f';
  return extendV29Dispatch(current ? entry : composeV29(entry));
}

function composeV29(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    '6900f6974e004deb44172251465d8c66b76679a49dd6961b22eb19cab6736595';
  return extendV28Dispatch(current ? entry : composeV28(entry));
}

function composeV28(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    'b5ab0db66930671a11acb5ef1cc2832e2776a89fdd0e65bc661245472b9dc340';
  return extendV27Dispatch(current ? entry : composeV27(entry));
}

function composeV27(entry) {
  const current = createHash('sha256').update(entry).digest('hex') ===
    'e59931669e9fdeefdb30e45ca654e7340b4d29ee5ca6c926968370288de98c60';
  return extendV26Dispatch(current ? entry : composeV26(entry));
}

function composeV26(entry) {
  // QA v399 already includes #3919, the V2.5 login hook and the receipt screens.
  // Only extend its room dispatch. Never reconstruct it from an older entry.
  if (createHash('sha256').update(entry).digest('hex') ===
      'e67be280e5209047258e9a4b11bd709a2c6899b46c7da9a6fece85f2d9765701') {
    const result = extendV25Dispatch(entry);
    assert.equal(createHash('sha256').update(result).digest('hex'),
      '08d3dafaf2895edb843177db57763a43c3601c31cc423725e502758c4cca7192');
    return result;
  }
  const v25 = "||url.pathname==='/member/kenji/draft-v25'";
  const current = createHash('sha256').update(entry).digest('hex') ===
    '9674e382b7dde1e50cbfd432b0b05d281468baa2ba032853701ebe157ae08318';
  const previous = original(current ? entry.replace(v25, '') : entry);
  const marker = "if(url.pathname==='/member/kenji/draft-v21')return perDraft";
  assert.equal(previous.split(marker).length,2);
  return previous.replace(marker,"if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25'||url.pathname==='/member/kenji/draft-v26')return perDraft");
}

export function extendV25Dispatch(entry) {
  const marker = "if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25')return perDraft";
  assert.equal(entry.split(marker).length, 2);
  return entry.replace(marker, "if(url.pathname==='/member/kenji/draft-v21'||url.pathname==='/member/kenji/draft-v25'||url.pathname==='/member/kenji/draft-v26')return perDraft");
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
