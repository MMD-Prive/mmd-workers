// Offline delta only. Never replace the rest of the live Worker with a build of main.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
export const version = '8312a675-f799-4668-b758-a3c7600f51db';
const digests = {
  'my-mmd-home-return.mjs':'350116811944ba13dbc02b53d985741390d1a1b10a3b1ecbacda17025778e416',
  'my-mmd-production-next-lv.js':'71623bdf31a827266e9df10990f24749ded274dce89bf3441970912b7a74ebdb',
  'member-flush-presentation.mjs':'6cccc9cf69412b377f5556e9ae4549d85e122cd3a4ac7b3ca5fb7f8abce3ce06',
  'liff-home-return-shell.mjs':'00c94819453e52d511f28d625a5325a3d81ad7b71a0e6827cd17e18eccb91e2e',
  'member-home.mjs':'a1e1bfc02e0f4e2ce6d5dc412c401fa820841011078b85f4640a37f2d54e2439',
  'member-locale.mjs':'ab8eb6b2dfcb127cef353f1aa57cd3195f4491c14e0d98c5d409d94e2ba67a8b'
};
export function compose(activeVersion, modules) {
  if (activeVersion !== version || 'vfinal-entry-lock.mjs' in modules) throw Error('Recheck active Gateway');
  for (const [name,sha] of Object.entries(digests)) {
    if (!modules[name] || createHash('sha256').update(modules[name]).digest('hex') !== sha)
      throw Error('Gateway module drift: '+name);
  }
  const original=modules['member-home.mjs'];
  const anchor='return {...worker,async fetch(request,env,ctx){';
  if (original.split(anchor).length!==2) throw Error('Gateway entry drift');
  const policy=readFileSync(new URL('../../member-dashboard-chat-worker/src/vfinal-entry-lock.mjs',import.meta.url),'utf8');
  const proxy = readFileSync(new URL('../../member-dashboard-chat-worker/src/my-mmd-production-next-lv.js',import.meta.url),'utf8');
  const guard = proxy.match(/  if \(page && request.method === "GET"\) \{[\s\S]*?\n  \}/)?.[0];
  const before = '  if (homeEntry && page && request.method === "GET") body = attachMemberFlushHomeEntry(await upstream.text());';
  const live = modules['my-mmd-production-next-lv.js'];
  if (!guard?.includes('lv15-hero') || live.split(before).length!==2) throw Error('V Final HTML guard drift');
  return {
    'my-mmd-production-next-lv.js':live.replace(before,()=>guard),
    'vfinal-entry-lock.mjs':policy.replace('./member-flush-profiles.js','./member-flush-presentation.mjs'),
    'member-home.mjs':"import { lockedEntry } from './vfinal-entry-lock.mjs';\n"+original.replace(anchor,anchor+
      '\n    const locked=await lockedEntry(request,env,isMyMmdHomeLiffRequest,renderLiffHomeReturnShell);\n    if(locked)return locked;')
  };
}
