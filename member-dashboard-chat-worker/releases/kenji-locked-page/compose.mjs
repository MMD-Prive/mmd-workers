// Offline overlay over the live module map of member-dashboard-chat-worker.
// Has no Cloudflare client and cannot upload or publish anything.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const pageModule = 'kenji-locked-page.mjs';
export const entryModule = 'kenji-live.mjs';
// The version uploaded by releases/kenji-next-lv and still listed as live on 23 Dec 2026
// (scripts/line-direct-slip-upload-manifest.json).
export const entrySha256 = '25291ca20f096843451e349b8f091797c4eb5994ba163cf57149984591338d59';
// Bundled gateway of the live version 50b983bc (deployment 28c516e9, read on 26 Dec 2026).
export const gatewayModule = 'guide-notification-entry.js';
export const gatewaySha256 = '7112565d4a7b3e8e909bceb846acda7d57a63eec4f67ede13c62812d01b74e3a';
export const sha = value => createHash('sha256').update(value).digest('hex');

const edits = [
  [
    "import {kenjiPage,kenjiCss} from './kenji-live-skin.mjs';\n",
    "import {kenjiPage,kenjiCss} from './kenji-live-skin.mjs';\nimport {kenjiLockedPage,lockedCss,lockedState} from './kenji-locked-page.mjs';\n",
  ],
  [
    `  if(!scope)return reply('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ถาม Kenji</title><main><h1>ถาม Kenji</h1><p>กรุณาตรวจสถานะสมาชิกใน MY MMD ก่อนเปิดบทสนทนา</p><a href="/my-mmd/">กลับ MY MMD เพื่อยืนยัน LINE</a></main></html>','text/html; charset=utf-8',truth.ok?403:truth.status);\n`,
    `  if(!scope)return lockedResponse(truth);\n`,
  ],
  [
    'export async function lockedPage(request,truth){\n',
    `async function lockedResponse(truth){
  const page=reply(kenjiLockedPage(lockedState(truth)),'text/html; charset=utf-8',truth.ok?403:truth.status);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(lockedCss)));
  const assets='https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
  page.headers.set('content-security-policy',"default-src 'none'; style-src 'sha256-"+btoa(String.fromCharCode(...digest))+"'; img-src "+assets+"; font-src "+assets+"; frame-ancestors 'self'; form-action 'none'; base-uri 'none'");
  return page;
}
export async function lockedPage(request,truth){
`,
  ],
];

const applyOnce = (text, [before, after]) => {
  assert.equal(text.split(before).length, 2, 'Expected exactly one match for each edit');
  return text.replace(before, () => after);
};

export function composeEntry(source) {
  assert.equal(sha(source), entrySha256, 'Live kenji-live.mjs drifted; review before composing');
  return edits.reduce(applyOnce, source);
}

// Without a purpose the reader reports a verified visitor who has no entitlement as 503, the same
// as an outage. The existing 'member-home' purpose keeps the reason and only maps it to 403.
export const gatewayEdit = [
  'if (isKenjiMemberPage(request)) return lockedPage(request,await readMemberTruth2(request,env));',
  'if (isKenjiMemberPage(request)) return lockedPage(request,await readMemberTruth2(request,env,"member-home"));',
];
export const editGateway = source => applyOnce(source, gatewayEdit);
export function composeGateway(source) {
  assert.equal(sha(source), gatewaySha256, 'Live gateway drifted; review before composing');
  return editGateway(source);
}

export function composePage(modules) {
  const next = new Map(modules);
  next.set(entryModule, composeEntry(modules.get(entryModule)));
  next.set(pageModule, readFileSync(new URL('./' + pageModule, import.meta.url), 'utf8'));
  return next;
}

export function compose(modules) {
  for (const name of [gatewayModule, entryModule]) assert.ok(modules.has(name), 'Missing ' + name);
  assert.ok(!modules.has(pageModule), pageModule + ' already exists');
  const next = composePage(modules);
  next.set(gatewayModule, composeGateway(modules.get(gatewayModule)));
  return next;
}
