// Two-step code-only release of member-pages-matching-visibility-overlay.mjs.
//   --upload-approved   uploads the candidate built on the exact active Production version. Traffic stays on Production.
//   --promote-approved  sends 100% to that exact upload if nothing changed in between.
//   --rollback-approved sends 100% back to Production 06d56875, only while this upload is the one serving.
// Five modules change and one is added; every other module, binding, setting, route and schedule stays identical.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ZONE, ROOT, VERSION_ROOT, activeVersion, versionConfiguration, uploadMetadata, versionAnnotations } from './member-pages-code-only-release.mjs';
import { sha256, checkModuleSyntax, validateReleaseInputs, verifyPolicyCheckout } from './care-back-november-policy-release.mjs';
import { createOwnerJobRequestTransport } from './member-pages-job-board-owner-request-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { readParts, inventory } from './member-pages-renewal-bonus-release.mjs';
import { BASE_VERSION, BASE_SHA256, ENTRY, buildCandidateParts } from './member-pages-matching-visibility-overlay.mjs';

const OVERLAY = 'scripts/member-pages-matching-visibility-overlay.mjs';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sort = v => Array.isArray(v) ? v.map(sort) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v;
const canonical = v => JSON.stringify(sort(v));
const same = (a, b, why) => assert.equal(canonical(a), canonical(b), why);
const ordered = values => [...values].sort((a, b) => canonical(a).localeCompare(canonical(b)));
export const MESSAGE_PREFIX = 'Matching visibility + VIP calendar 2028-07-31; base=';

export async function releaseMatchingVisibility(io) {
  const base = io.expectedVersion;
  assert.equal(base, BASE_VERSION, 'this overlay is reviewed only for Production 06d56875');
  assert.ok(['upload', 'promote', 'rollback'].includes(io.step), 'unknown step');
  const state = { phase: 'preflight', step: io.step, worker: 'member-pages-worker', release_sha: io.releaseSha,
    baseline_version: base, baseline_deployment: io.expectedDeployment };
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
  async function rollback(before) {
    const target = io.uploadedVersion;
    assert.match(target || '', UUID, 'uploaded version required');
    assert.equal(activeVersion(before.deployment), target, 'rollback only while this upload is serving');
    assert.ok(String(versionAnnotations(await io.call(VERSION_ROOT + '/' + target))?.['workers/message'] || '').startsWith(MESSAGE_PREFIX + base), 'not an upload from this release');
    const baseVersion = await call('/versions/' + base);
    assert.equal(baseVersion.id, base, 'base version missing');
    state.uploaded_version = target;
    save('rollback-attempted-outcome-unknown');
    const promoted = await call('/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: base, percentage: 100 }] }) });
    assert.match(promoted?.id || '', UUID, 'rollback identity missing');
    state.deployment = promoted.id;
    const receipt = await call('/deployments/' + promoted.id);
    assert.equal(activeVersion(receipt), base, 'base is not serving all traffic');
    save('rolled-back');
    return state;
  }
  try {
    await io.sourceCheck(); await io.approve();
    const before = await snapshot();
    if (io.step === 'rollback') return await rollback(before);
    assert.equal(activeVersion(before.deployment), base, 'active version drift');
    assert.equal(before.deployment.id, io.expectedDeployment, 'active deployment drift');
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
    const hashes = io.hashes || BASE_SHA256;
    for (const [name, hash] of Object.entries(hashes)) {
      assert.equal(sha256(parts.find(p => p.name === name)?.bytes || Buffer.alloc(0)), hash, 'baseline bytes drift: ' + name);
    }
    const candidate = buildCandidateParts(parts, io.visibility, hashes);
    const changedNames = candidate.filter(p => { const o = parts.find(x => x.name === p.name); return !o || o.bytes.compare(p.bytes) !== 0; }).map(p => p.name);
    checkModuleSyntax(candidate.filter(p => changedNames.includes(p.name)));
    const expected = inventory(candidate);
    state.changed_modules = expected.filter(row => changedNames.includes(row[0]));
    state.unchanged_modules = expected.length - changedNames.length;
    const verifyUpload = async id => {
      const [v, a] = await Promise.all([call('/versions/' + id), io.call(modulesPath(id))]);
      assert.equal(v.id, id, 'uploaded identity drift');
      same(versionConfiguration(v), config, 'uploaded configuration changed');
      same(inventory(readParts(a, id)), expected, 'uploaded modules differ from the reviewed candidate');
      return v;
    };

    if (io.step === 'upload') {
      assert.equal(before.latest, base, 'unreviewed newer upload');
      const metadata = uploadMetadata(version, io.releaseSha);
      metadata.main_module = ENTRY;
      delete metadata.annotations['workers/commit_sha'];
      metadata.annotations['workers/message'] = MESSAGE_PREFIX + base + '; tooling=' + io.releaseSha;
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
      await verifyUpload(uploaded.id);
      same(versionAnnotations(await io.call(VERSION_ROOT + '/' + uploaded.id)),
        { ...metadata.annotations, 'workers/triggered_by': 'version_upload' }, 'uploaded annotations changed');
      assert.equal((await unchanged(before.deployment, uploaded.id)).previous, base, 'uploaded predecessor changed');
      save('uploaded-awaiting-owner-line-test');
      return state;
    }

    // promote: only the exact upload from the upload step, still latest, still on top of the same base.
    const target = io.uploadedVersion;
    assert.match(target || '', UUID, 'uploaded version required');
    assert.equal(before.latest, target, 'the reviewed upload is no longer the latest version');
    assert.equal(before.previous, base, 'the reviewed upload is not directly on top of the base');
    await verifyUpload(target);
    assert.ok(String(versionAnnotations(await io.call(VERSION_ROOT + '/' + target))?.['workers/message'] || '').startsWith(MESSAGE_PREFIX + base), 'not an upload from this release');
    state.uploaded_version = target;
    await io.sourceCheck(); await io.approve(); await unchanged(before.deployment, target);
    save('promotion-attempted-outcome-unknown');
    const promoted = await call('/deployments', { method: 'POST', body: JSON.stringify({ strategy: 'percentage', versions: [{ version_id: target, percentage: 100 }] }) });
    assert.match(promoted?.id || '', UUID, 'promotion identity missing');
    state.deployment = promoted.id;
    const receipt = await call('/deployments/' + promoted.id);
    assert.equal(receipt.id, promoted.id, 'deployment receipt identity mismatch');
    assert.equal(activeVersion(receipt), target, 'uploaded version is not serving all traffic');
    await unchanged(receipt, target);
    await verifyUpload(target);
    state.rollback = { version: base, note: 'promote the base version back at 100% if anything is wrong' };
    save('complete');
    return state;
  } catch (error) { state.stopped_after = state.phase; save('stopped'); throw error; }
}

export async function main(argv = process.argv.slice(2), originalEnv = process.env) {
  assert.equal(argv.length, 1, 'one step required');
  const step = { '--upload-approved': 'upload', '--promote-approved': 'promote', '--rollback-approved': 'rollback' }[argv[0]];
  assert.ok(step, 'unsupported arguments');
  const path = resolve(OVERLAY);
  const env = { ...originalEnv, CARE_BACK_WORKER: 'member-pages-worker', PATCH_MANIFEST: OVERLAY,
    EXPECTED_MANIFEST_SHA256: sha256(readFileSync(path)), EXPECTED_MODULE_SHA256: BASE_SHA256[ENTRY] };
  const { releaseSha } = validateReleaseInputs(env, 'execute-approved');
  return releaseMatchingVisibility({
    step, releaseSha, expectedVersion: env.EXPECTED_VERSION, expectedDeployment: env.EXPECTED_DEPLOYMENT,
    uploadedVersion: env.UPLOADED_VERSION,
    sourceCheck: () => verifyPolicyCheckout(env, path), approve: () => verifyOwnerApproval(env),
    call: createOwnerJobRequestTransport(env.CLOUDFLARE_API_TOKEN, { allowWrites: true }),
    save: value => writeFileSync(resolve(env.RUNNER_TEMP || '/tmp', 'member-pages-matching-visibility-receipt.json'), JSON.stringify(value, null, 2), { mode: 0o600 }),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error('Matching visibility release stopped; inspect the sanitized receipt. Never retry automatically.');
    process.exitCode = 1;
  });
}
