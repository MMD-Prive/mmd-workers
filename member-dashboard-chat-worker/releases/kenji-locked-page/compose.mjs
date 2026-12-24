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

export function composeEntry(source) {
  assert.equal(sha(source), entrySha256, 'Live kenji-live.mjs drifted; review before composing');
  return edits.reduce((text, [before, after]) => {
    assert.equal(text.split(before).length, 2, 'Expected exactly one match for each edit');
    return text.replace(before, () => after);
  }, source);
}

export function compose(modules) {
  assert.ok(modules.has(entryModule), 'Missing ' + entryModule);
  assert.ok(!modules.has(pageModule), pageModule + ' already exists');
  const next = new Map(modules);
  next.set(entryModule, composeEntry(modules.get(entryModule)));
  next.set(pageModule, readFileSync(new URL('./' + pageModule, import.meta.url), 'utf8'));
  return next;
}
