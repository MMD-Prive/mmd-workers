// Offline, one-module delta. The staging bundle reassigns handleStart to
// IdentityPatch.handleStart. Patching handleStartTimed leaves this path untouched.
import {createHash} from 'node:crypto';

const entry = 'model-console-live-entrypoint.js';
const reads = 'member-reads-3522.mjs';
const pins = new Map([
  [entry, '42cb5f26a516dfc59432ee197f98a76322a4cd78690787bd0a87623745ba46a7'],
  [reads, '6720e553010408aa5b17cce3f70e2c1b9685183b9478ce8d9262c42d491dc704'],
  ['vfinal-line-qa-entry.mjs','14e7a59aa57bc2187b40d06da2d071b1bcfe4247116c61f881cfad663c1bffba'],
  ['qa-session-store.mjs','cd26e15c75771782165fe5c730a6ebc7f0a2b2101bb7f5f6900ac4cdf64a2d4a'],
  ['qa-receipt-pages.mjs','a1c1ffd3d81a64e4f37eacf9558ac9212d400496436ff2c942ec62eb27ccdad3'],
]);
const original = '    return json54({ ok: true, data: await safeSessionView3(gatewayStore, session.session) }, 200, { cookies });';
const replacement = `    const data = await safeSessionView3(gatewayStore, session.session);
    if (env.VFINAL_QA_SESSIONS && env.LIFF_IDENTITY_KV === env.VFINAL_QA_SESSIONS &&
        liffIntent === "status" && request.headers.get("x-mmd-home-check") === "start" &&
        request.url === "https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev/member/api/liff/start" &&
        session.session.session_id) {
      data.home_check = await keyedDigest15(env, "home-check:" + session.session.session_id);
      if (memberState.review && !memberState.exists) data.review_required = true;
    }
    return json54({ ok: true, data }, 200, { cookies });`;

export function prepareQaHomeCheck(worker, version, modules) {
  if (worker !== 'member-pages-worker-staging' || version !== '508ce510-a56d-4b6e-acdf-29bd5f853d92')
    throw Error('Unexpected QA baseline');
  for (const [name, hash] of pins) {
    if (typeof modules[name] !== 'string' || createHash('sha256').update(modules[name]).digest('hex') !== hash)
      throw Error('Unexpected QA module ' + name);
  }
  const source = modules[entry];
  const begin = source.indexOf('  async function handleStart3(request, env = {}) {');
  const end = source.indexOf('  __name(handleStart3, "handleStart");', begin);
  if (begin < 0 || end <= begin || !source.slice(begin,end).includes(original) ||
      source.split(original).length !== 2 || !source.includes('handleStart = IdentityPatch.handleStart;'))
    throw Error('Unexpected QA start handler');
  return {[entry]:source.replace(original, () => replacement)};
}
