// Promotion only: candidate upload is a separate owner-approved code-only step.
// No uploads, route mutations, secret writes, model calls or customer messages.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { versionConfiguration } from './admin-current-session-code-only.mjs';
import { config, paths as readbackPaths, pins, readbackModuleHashes, readOwnerControl, verifyReadbackHashes } from './kenji-3322-upload.mjs';
import { createKillSwitchReadback } from './kenji-3322-upload-evidence.mjs';

export const ROOT = '/accounts/b176eda1172b741fd2e58904cc9d77c5/workers/scripts/member-dashboard-chat-worker';
export const combinedCandidateId = '747a4e20-e2c0-4774-bb6b-4d88eab9b28a';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const canonical = value => JSON.stringify(value, (_, item) => item && !Array.isArray(item) && typeof item === 'object'
  ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

export function validateCandidate(baseline, candidate, sourceSha, snapshotActivation = false, autoReplyActivation = false) {
  assert.ok(!(snapshotActivation && autoReplyActivation), 'Only one activation may be approved per release');
  assert.match(sourceSha, /^[a-f0-9]{40}$/);
  const annotations = candidate.annotations || {};
  const commitSha = annotations['workers/commit_sha'];
  if (commitSha !== undefined) assert.equal(commitSha, sourceSha, 'Candidate source provenance mismatch');
  assert.ok(commitSha === sourceSha || (
    annotations['workers/message'] === `Per AI Support source-sha=${sourceSha}` &&
    annotations['workers/tag'] === `per-support-${sourceSha.slice(0, 12)}`
  ), 'Candidate source provenance mismatch');
  const baselineConfig = versionConfiguration(baseline);
  const candidateConfig = versionConfiguration(candidate);
  if (snapshotActivation || autoReplyActivation) {
    const flag = snapshotActivation ? 'LINE_MEMBER_REPLY_SNAPSHOT_ENABLED' : 'LINE_AUTO_REPLY_ENABLED';
    const readFlag = config => config.bindings.find(item => item.name === flag);
    const before = readFlag(baselineConfig);
    const after = readFlag(candidateConfig);
    assert.ok((snapshotActivation && before === undefined) || (before?.type === 'plain_text' && before.text === 'false'),
      `${flag} baseline must be OFF`);
    assert.equal(after?.type, 'plain_text');
    assert.equal(after.text, 'true', `${flag} candidate must be ON`);
    const normalizedCandidate = { ...candidateConfig,
      bindings: candidateConfig.bindings.flatMap(item => item.name === flag
        ? before === undefined ? [] : [before] : [item]) };
    assert.equal(canonical(normalizedCandidate), canonical(baselineConfig), 'Unapproved configuration delta');
  } else {
    assert.equal(canonical(candidateConfig), canonical(baselineConfig), 'Configuration differs; no promotion');
  }
  for (const name of ['LINE_AUTO_REPLY_ENABLED', 'LINE_KENJI_MODEL_ENABLED', 'KENJI_LINE_CONTEXTUAL_SHADOW_ENABLED']) {
    const binding = candidate.resources.bindings.find(item => item.name === name);
    assert.equal(binding?.type, 'plain_text');
    const expected = name === 'LINE_AUTO_REPLY_ENABLED'
      ? autoReplyActivation ? 'true' : baseline.resources.bindings.find(item => item.name === name)?.text
      : 'false';
    assert.ok(expected === 'true' || expected === 'false', 'Auto-reply baseline must be explicit');
    assert.equal(binding.text, expected,
      `${name} has an unapproved value`);
  }
}

export function createTransport(token, request = fetch) {
  assert.ok(token, 'Missing existing deploy credential');
  const exactReads = [
    readbackPaths.settings, readbackPaths.adminDeployment, readbackPaths.adminVersion,
    readbackPaths.artifact(combinedCandidateId),
  ];
  return async (path, method = 'GET', body) => {
    assert.ok((method === 'GET' && (exactReads.includes(path) || path === ROOT + '/deployments' || new RegExp('^' + ROOT + '/versions/[a-f0-9-]{36}$').test(path)))
      || (method === 'POST' && path === ROOT + '/deployments'), 'Outside Kenji promotion scope');
    const response = await request('https://api.cloudflare.com/client/v4' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json();
    assert.ok(response.ok && payload.success, `Cloudflare ${method} ${response.status}; stop without retry`);
    return payload.result;
  };
}

async function verifyCombinedArtifact(call, baseline, candidate) {
  assert.equal(candidate.annotations?.['workers/commit_sha'], pins.source_merge_sha, 'Combined candidate source annotation drift');
  assert.equal(candidate.annotations?.['workers/message'], 'Kenji #3322 upload-only ' + pins.candidate_sha256, 'Combined candidate upload annotation drift');
  assert.equal(baseline.id, pins.baseline_version);
  assert.equal(candidate.id, combinedCandidateId);
  config(await call(readbackPaths.settings), baseline);
  const artifact = await call(readbackPaths.artifact(combinedCandidateId));
  assert.equal(artifact.id, combinedCandidateId, 'Combined artifact version drift');
  assert.equal(artifact.main_module, pins.module, 'Combined artifact entry drift');
  const modules = new Map(artifact.modules.map(m => [m.name, Buffer.from(m.content_base64, 'base64')]));
  assert.equal(modules.size, artifact.modules.length, 'Duplicate readback module');
  const sidecar = pins.module + '.map';
  const expected = Object.fromEntries(Object.entries(pins.baseline_module_sha256).map(([name, raw_sha256]) => [name, { raw_sha256 }]));
  expected[pins.module] = { raw_sha256: pins.candidate_sha256 };
  expected[sidecar] = { raw_sha256: pins.candidate_source_map.sha256, canonical_sha256: pins.candidate_source_map.sha256 };
  return verifyReadbackHashes(expected, readbackModuleHashes(modules), sidecar);
}

export async function promote({ call, baselineId, candidateId, sourceSha, snapshotActivation = false, autoReplyActivation = false, ownerReadback }) {
  for (const id of [baselineId, candidateId]) assert.match(id || '', uuid);
  assert.notEqual(baselineId, candidateId);
  const combined = candidateId === combinedCandidateId;
  if (combined) {
    assert.equal(pins.release_ready, true, 'Combined candidate is not release-ready');
    assert.equal(baselineId, pins.baseline_version, 'Combined candidate baseline is not pinned');
    assert.equal(sourceSha, pins.source_merge_sha, 'Combined candidate source is not pinned');
    assert.ok(!snapshotActivation && !autoReplyActivation, 'Combined candidate allows no activation flags');
    assert.equal(typeof ownerReadback, 'function', 'Missing authenticated kill-switch reader');
  }
  const active = async () => {
    const deployment = (await call(ROOT + '/deployments')).deployments[0];
    assert.equal(deployment.versions.length, 1, 'Split traffic requires separate review');
    assert.equal(deployment.versions[0].percentage, 100);
    return deployment;
  };
  const before = await active();
  assert.equal(before.versions[0].version_id, baselineId, 'Active baseline drift');
  if (combined) assert.equal(before.id, pins.baseline_deployment, 'Combined baseline deployment drift');
  const baseline = await call(ROOT + '/versions/' + baselineId);
  const candidate = await call(ROOT + '/versions/' + candidateId);
  validateCandidate(baseline, candidate, sourceSha, snapshotActivation, autoReplyActivation);
  const map = combined ? await verifyCombinedArtifact(call, baseline, candidate) : null;
  const killSwitch = combined ? await readOwnerControl(call, ownerReadback) : null;
  const recheck = await active();
  assert.equal(recheck.id, before.id, 'Deployment drift before promotion');
  if (combined) assert.equal(recheck.versions[0].version_id, baselineId, 'Active baseline drift before promotion');
  // One write, no retries even when outcome is unknown.
  const written = await call(ROOT + '/deployments', 'POST', {
    strategy: 'percentage', versions: [{ version_id: candidateId, percentage: 100 }],
  });
  const after = await active();
  assert.equal(after.id, written.id);
  assert.equal(after.versions[0].version_id, candidateId);
  validateCandidate(baseline, await call(ROOT + '/versions/' + candidateId), sourceSha, snapshotActivation, autoReplyActivation);
  return { worker: 'member-dashboard-chat-worker', deployment: after.id, version: candidateId,
    auto_reply: candidate.resources.bindings.find(item => item.name === 'LINE_AUTO_REPLY_ENABLED')?.text === 'true' ? 'ON' : 'OFF', model: 'OFF', config_unchanged: !(snapshotActivation || autoReplyActivation),
    ...(combined ? { exact_code_hash_verified: true, source_map_readback: map, kill_switch_before_promotion: killSwitch } : {}),
    snapshot_enabled: snapshotActivation, route_writes: 0, secret_writes: 0 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await promote({ call: createTransport(process.env.CLOUDFLARE_API_TOKEN),
    baselineId: process.env.BASELINE_VERSION, candidateId: process.env.CANDIDATE_VERSION,
    sourceSha: process.env.SOURCE_SHA, snapshotActivation: process.env.MEMBER_REPLY_SNAPSHOT_ACTIVATION === 'true',
    autoReplyActivation: process.env.KENJI_AUTO_REPLY_ACTIVATION === 'true',
    ownerReadback: process.env.CANDIDATE_VERSION === combinedCandidateId
      ? createKillSwitchReadback(process.env.AIRTABLE_API_KEY) : undefined });
  console.log(JSON.stringify(result));
}
