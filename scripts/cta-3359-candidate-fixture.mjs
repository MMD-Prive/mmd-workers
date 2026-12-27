// Offline Node preload for the two reviewed production entry modules. It
// rebuilds and reverses each entry delta, then runs the existing journey tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { loadManifest } from './cta-3359-release.mjs';
import { buildPolicyModules } from './care-back-november-policy-release.mjs';

function entry(worker, path) {
  assert.ok(path, 'provide the two baseline entry files for the offline fixture');
  const manifest = loadManifest(worker);
  const name = manifest.main_module;
  const artifact = {id: manifest.baseline_version, main_module: name,
    modules: [{name, content_base64: readFileSync(path).toString('base64')}]};
  const [result] = buildPolicyModules(artifact, {...manifest, modules: manifest.modules.filter(m => m.name === name)});
  return {url: pathToFileURL(path).href, code: result.bytes.toString()};
}

const member = entry('member-pages-worker', process.env.CTA_MEMBER_BASE);
const kenji = entry('member-dashboard-chat-worker', process.env.CTA_KENJI_BASE);
const linked = new Map([
  ['./member-locale.mjs', 'export const localeCss = "", localeScript = "";'],
  ['./member-home.mjs', 'export const withMemberHome = x => x;'],
  ['./kenji-home-link.mjs', 'export const withKenjiHomeLink = x => x;'],
  ['./kenji-live.mjs', 'export const memberScope = () => {}, kenjiAsset = () => {}, lockedPage = () => {}, continuation = () => {};'],
  ['cloudflare:workers', 'export class WorkerEntrypoint {} export class DurableObject {}'],
]);
registerHooks({
  resolve(id, context, next) {
    if ([kenji.url, member.url].includes(context.parentURL) && linked.has(id)) {
      return {url: 'data:text/javascript,' + encodeURIComponent(linked.get(id)), shortCircuit: true};
    }
    if (/\/(?:liff-kenji-cta-return|kenji-next-action)\.test\.mjs$/.test(context.parentURL || '')) {
      if (id === '../src/model-console-live-entrypoint.js') return {url: member.url, shortCircuit: true};
      if (/\/src\/kenji-(entry-topics|line-next-action|sales-reply-v2-policy)\.mjs$/.test(id)) {
        return {url: kenji.url, shortCircuit: true};
      }
    }
    return next(id, context);
  },
  load(id, context, next) {
    if (id === member.url) return {format: 'module', source: member.code, shortCircuit: true};
    if (id === kenji.url) {
      // Test-only exports for the unchanged harness. No edits to code under test.
      const expose = '\nexport {entryTopicReply, ROUTES2 as KENJI_NEXT_ACTION_ROUTES, SALES_ROUTES, applyKenjiNextAction, resolveKenjiNextAction};';
      return {format: 'module', source: kenji.code + expose, shortCircuit: true};
    }
    return next(id, context);
  },
});
