// Code-only release of member-pages-renewal-bonus-overlay.mjs onto the active member-pages-worker.
// One module changes. Every other part, the configuration, routes and schedules must stay identical.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ZONE, ROOT, VERSION_ROOT, activeVersion, versionConfiguration, uploadMetadata, versionAnnotations } from './member-pages-code-only-release.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { buildCandidate, LIVE_SHA256 } from './member-pages-renewal-bonus-overlay.mjs';

export const MODULE = 'model-console-live-entrypoint.js';
const OVERLAY = 'scripts/member-pages-renewal-bonus-overlay.mjs';
const JS = 'application/javascript+module';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sort = v => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
const canonical = v => JSON.stringify(sort(v));
const same = (a, b, why) => assert.equal(canonical(a), canonical(b), why);
const ordered = values => [...values].sort((a, b) => canonical(a).localeCompare(canonical(b)));

export function readParts(artifact, id) {
  assert.equal(artifact?.id, id, 'artifact version drift');
  assert.equal(artifact.main_module, MODULE, 'main module drift');
  assert.ok(Array.isArray(artifact.modules) && artifact.modules.length > 0, 'artifact modules missing');
  const parts = artifact.modules.map(p => {
    assert.ok(p.name && p.content_type && p.content_base64, 'incomplete artifact part');
    return { name: p.name, content_type: p.content_type, bytes: Buffer.from(p.content_base64, 'base64') };
  });
  assert.equal(new Set(parts.map(p => p.name)).size, parts.length, 'duplicate artifact part');
  return parts;
}
export const inventory = parts => parts.map(p => [p.name, p.content_type, p.bytes.length, sha256(p.bytes)]).sort((a, b) => a[0] < b[0] ? -1 : 1);

export async function releaseRenewalBonus(io) {
  const base = io.expectedVersion;
  // Part name -> its build step. Usually only the main module changes.
  const changes = io.changes || { [MODULE]: io.build || buildCandidate };
  const state = { phase: 'preflight', worker: 'member-pages-worker', release_sha: io.releaseSha, baseline_version: base, baseline_deployment: io.expectedDeployment };
  const save = phase => { state.phase = phase; io.save?.({ ...state }); };
  const call = (suffix, options) => io.call(ROOT + suffix, options);
  const modulesPath = id => VERSION_ROOT + '/' + id + '?include=modules,sourcemaps';
  const snapshot = async () => {
    const [deployments, versions, settings, routes, schedules, subdomain] = await Promise.all([
      call('/deployments'), call('/versions'), call('/script-settings'),
      io.call('/zones/' + ZONE + '/workers/routes'), call('/schedules'), call('/subdomain'),
    ]);
    assert.ok(Array.isArray(routes) && Array.isArray(schedules?.schedules), 'boundary inventory incomplete');
    return { deployment: deployments?.deployments?.[0], latest: versions?.items?.[0]?.id, previous: versions?.items?.[1]?.id,
      boundary: { settings, routes: ordered(routes), schedules: ordered(schedules.schedules), subdomain } };
  };
  try {
    await io.sourceCheck(); await io.approve();
    const before = await snapshot();
    assert.equal(activeVersion(before.deployment), base, 'active version drift');
    assert.equal(before.deployment.id, io.expectedDeployment, 'active deployment drift');
    assert.equal(before.latest, base, 'unreviewed newer upload');
    const unchanged = async (deployment, latest) => {
      const now = await snapshot();
      same(now.deployment, deployment, 'active deployment changed');
      assert.equal(now.latest, latest, 'latest upload changed');
      same(now.boundary, before.boundary, 'settings, routes, schedules or subdomain changed');
      return now;
    };
    const [version, artifact] = await Promise.all([call('/versions/' + base), io.call(modulesPath(base))]);
    assert.equal(version.id, base, 'baseline identity drift');
    const config = versionConfiguration(version);
    const parts = readParts(artifact, base);
    const changed = p => Object.hasOwn(changes, p.name);
    assert.equal(parts.filter(changed).length, Object.keys(changes).length, 'a part to change is missing');
    const candidate = parts.map(p => changed(p) ? { ...p, bytes: changes[p.name](p.bytes) } : p);
    checkModuleSyntax(candidate.filter(changed));
    const expected = inventory(candidate);
    state.changed_module = expected.find(row => row[0] === MODULE);
    if (Object.keys(changes).length > 1) state.changed_modules = expected.filter(row => Object.hasOwn(changes, row[0]));
    state.unchanged_modules = expected.length - Object.keys(changes).length;
    const metadata = uploadMetadata(version, io.releaseSha);
    metadata.main_module = MODULE;
    delete metadata.annotations['workers/commit_sha'];
    metadata.annotations['workers/message'] = io.releaseMessage || 'Elite signup, owner prices and promotions; base=' + base + '; tooling=' + io.releaseSha;
    const form = new FormData();
    form.set('metadata', JSON.stringify(metadata));
    for (const p of candidate) form.set(p.name, new Blob([p.bytes], { type: p.content_type }), p.name);

    await io.sourceCheck(); await io.approve(); await unchanged(before.deployment, base);
    save('upload-attempted-outcome-unknown');
    const uploaded = await call('/versions?bindings_inherit=strict', { method: 'POST', body: form });
    assert.match(uploaded?.id || '', UUID, 'upload identity missing');
    assert.notEqual(uploaded.id, base, 'upload identity did not change');
    state.uploaded_version = uploaded.id;
    save('uploaded-not-promoted');
    const verifyUpload = async () => {
      const [v, a] = await Promise.all([call('/versions/' + uploaded.id), io.call(modulesPath(uploaded.id))]);
      assert.equal(v.id, uploaded.id, 'uploaded identity drift');
      same(versionConfiguration(v), config, 'uploaded configuration changed');
      same(inventory(readParts(a, uploaded.id)), expected, 'uploaded modules differ');
    };
    await verifyUpload();
    same(versionAnnotations(await io.call(VERSION_ROOT + '/' + uploaded.id)),
      { ...metadata.annotations, 'workers/triggered_by': 'version_upload' }, 'uploaded annotations changed');

    await io.sourceCheck(); await io.approve();
    assert.equal((await unchanged(before.deployment, uploaded.id)).previous, base, 'uploaded predecessor changed');
    save('promotion-attempted-outcome-unknown');
    const promoted = await call('/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: uploaded.id, percentage: 100 }] }) });
    assert.match(promoted?.id || '', UUID, 'promotion identity missing');
    state.deployment = promoted.id;
    const receipt = await call('/deployments/' + promoted.id);
    assert.equal(receipt.id, promoted.id, 'deployment receipt identity mismatch');
    assert.equal(activeVersion(receipt), uploaded.id, 'uploaded version is not serving all traffic');
    await unchanged(receipt, uploaded.id);
    await verifyUpload();
    save('complete');
    return state;
  } catch (error) { state.stopped_after = state.phase; save('stopped'); throw error; }
}

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.deepEqual(argv, ['--execute-approved'], 'unsupported arguments');
  const path = resolve(OVERLAY);
  // The overlay file stands in for the patch manifest: it must be the tracked blob at the approved SHA.
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: LIVE_SHA256 };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  return releaseRenewalBonus({
    releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-renewal-bonus-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result)))
    .catch(() => { console.error('Renewal bonus release stopped; inspect the sanitized receipt. Do not retry automatically.'); process.exitCode = 1; });
}
