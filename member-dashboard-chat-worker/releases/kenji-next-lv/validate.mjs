import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const releaseFile = name => readFileSync(new URL(name, import.meta.url));
export const pins = JSON.parse(releaseFile('./live-baseline.json'));
const skin = 'kenji-live-skin.mjs';
const entry = 'kenji-live.mjs';
const changes = new Set([skin, entry]);
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const stable = x => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map(key => [key, stable(x[key])]))
  : x;
export const fingerprint = x => sha(JSON.stringify(stable(x)));
export const bindings = entries => entries.map(x => x.type === 'secret_text' || x.type === 'secret_key'
  ? { name: x.name, type: x.type } : x).sort((a, b) => a.name.localeCompare(b.name));

const oldRender = "  return reply(kenjiPage(scope.lane,scope.thread),'text/html; charset=utf-8');";
const newRender = [
  "  const page = reply(kenjiPage(scope.lane,scope.thread),'text/html; charset=utf-8');",
  "  const brandCdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';",
  "  page.headers.set('content-security-policy', csp",
  "    .replace('img-src data:;', `img-src data: ${brandCdn};`)",
  "    .replace('font-src data:;', `font-src data: ${brandCdn};`));",
  "  page.headers.set('x-mmd-kenji', 'member-app-next-lv');",
  "  return page;",
].join('\n');

export function verifyEntry(base, next) {
  assert.equal(sha(base), pins.modules[entry].sha256, 'Live Kenji entry differs from reviewed baseline');
  const source = base.toString('utf8');
  assert.equal(source.split(oldRender).length, 2, 'Expected one authorized page response');
  assert.equal(next.toString('utf8'), source.replace(oldRender, newRender), 'Non-presentation Kenji code changed');
}

export function buildReviewedModules(artifact) {
  assert.equal(artifact.id, pins.id, 'Artifact version differs from the approved baseline');
  assert.equal(artifact.main_module, pins.main, 'Worker entrypoint changed');
  assert.deepEqual(artifact.modules.map(m => m.name).sort(), Object.keys(pins.modules).sort(), 'Module list changed');
  return artifact.modules.map(module => {
    const original = Buffer.from(module.content_base64, 'base64');
    const baseline = pins.modules[module.name];
    assert.equal(module.content_type, baseline.type, module.name);
    assert.equal(sha(original), baseline.sha256, module.name);
    const next = changes.has(module.name) ? releaseFile('./' + module.name) : original;
    if (module.name === entry) verifyEntry(original, next);
    if (changes.has(module.name)) {
      assert.notEqual(sha(next), baseline.sha256, module.name + ' did not change');
      execFileSync(process.execPath, ['--input-type=module', '--check'], { input: next });
    }
    return changes.has(module.name) ? { ...module, content_base64: next.toString('base64') } : module;
  });
}

export function verifyArtifact(artifact) {
  return Object.fromEntries(buildReviewedModules(artifact)
    .map(module => [module.name, sha(Buffer.from(module.content_base64, 'base64'))])
    .sort(([a], [b]) => a.localeCompare(b)));
}

export function checkTraffic(value) {
  assert.equal(value.deployments[0].id, pins.deployment);
  assert.deepEqual(value.deployments[0].versions, [{ version_id: pins.id, percentage: 100 }]);
}

export function checkSettings(service, resource) {
  const liveBindings = bindings(service.bindings);
  const deployedBindings = bindings(resource.bindings);
  assert.equal(fingerprint(liveBindings), fingerprint(deployedBindings), 'Binding parity failed');
  assert.equal(fingerprint({ ...service, bindings: liveBindings }), pins.settingsFingerprint, 'Worker settings drift');
  assert.equal(fingerprint({ ...resource, script: undefined, bindings: deployedBindings }), pins.versionFingerprint, 'Version settings drift');
}

async function dryRun() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  assert.ok(token, 'Cloudflare credential is required for baseline readback');
  const root = '/accounts/b176eda1172b741fd2e58904cc9d77c5/workers';
  const worker = root + '/scripts/member-dashboard-chat-worker';
  const deployments = worker + '/deployments?per_page=1';
  const version = worker + '/versions/' + pins.id;
  const artifact = root + '/workers/0879743e79f14eb1999a93cabe328397/versions/' + pins.id + '?include=modules,sourcemaps';
  const settings = worker + '/settings';
  const allowed = new Set([deployments, version, artifact, settings]);
  const get = async path => {
    assert.ok(allowed.has(path), 'Unexpected Cloudflare read');
    const response = await fetch('https://api.cloudflare.com/client/v4' + path, {
      method: 'GET', headers: { authorization: 'Bearer ' + token },
      redirect: 'error', signal: AbortSignal.timeout(60_000),
    });
    assert.ok(response.ok, 'Cloudflare baseline read returned ' + response.status);
    const result = await response.json();
    assert.equal(result.success, true);
    return result.result;
  };

  checkTraffic(await get(deployments));
  const [liveVersion, liveSettings, liveArtifact] = await Promise.all([get(version), get(settings), get(artifact)]);
  checkSettings(liveSettings, liveVersion.resources);
  const candidate = verifyArtifact(liveArtifact);
  checkTraffic(await get(deployments));
  checkSettings(await get(settings), liveVersion.resources);
  console.log(JSON.stringify({ baseline: pins.id, changed: [...changes].sort(), candidate }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await dryRun();
}
