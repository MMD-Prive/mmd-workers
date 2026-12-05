// Manual, independently approved releases. Candidate construction uses deployed bytes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ACCOUNT, activeVersion } from './member-pages-code-only-release.mjs';
import { createKenjiArtifactTransport, createPolicyTransport, releasePolicyPatch, sha256,
  verifyPolicyCheckout, verifyCandidateModules } from './care-back-november-policy-release.mjs';
import { verifyOwnerApproval } from './member-pages-owner-approval.mjs';
import { verifyProductionApproval } from './admin-production-approval.mjs';

const member = 'member-pages-worker';
const kenji = 'member-dashboard-chat-worker';
export const source = 'ac9c7abc83f53ae5829a86c05ca25f2245c1e63f';
const targets = {
  [member]: ['member', '01f24c54ec41639fdb0a5844363b5563562ff0a7c5bf0b3e202798c8679a1f60'],
  [kenji]: ['kenji', '202a34f9451658702f0e17ea41b7ac90fc11e43f5216fd07fd40b59b5ab54b15'],
};

function manifestFile(worker) {
  assert.ok(Object.hasOwn(targets, worker), 'unknown release target');
  return fileURLToPath(new URL('./cta-3359-' + targets[worker][0] + '.json', import.meta.url));
}

export function parseManifest(raw, hash, worker) {
  assert.ok(Object.hasOwn(targets, worker));
  assert.equal(hash, targets[worker][1]);
  assert.equal(sha256(raw), hash, 'reviewed manifest changed');
  const manifest = JSON.parse(raw);
  assert.equal(manifest.worker, worker);
  assert.equal(manifest.source_sha, source);
  return manifest;
}

export function loadManifest(worker) {
  return parseManifest(readFileSync(manifestFile(worker)), targets[worker][1], worker);
}

// The version API omits maps. Cross-check the complete live multipart against
// the pins, and copy the original map and MIME types into the outgoing upload.
export function preserveParts(manifest, request) {
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT + '/workers/scripts/' + manifest.worker;
  return async (url, init) => {
    if (url !== root + '/versions?bindings_inherit=strict' || init.method !== 'POST') return request(url, init);
    const names = manifest.modules.map(m => m.name);
    const mapName = manifest.main_module + '.map';
    const form = init.body;
    assert.deepEqual([...form.keys()].sort(), ['metadata', ...names].sort());
    const response = await request(root + '/content/v2', {
      headers: { Authorization: init.headers.Authorization }, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    assert.equal(response.status, 200);
    const live = await response.formData();
    assert.deepEqual([...live.keys()].sort(), [...names, mapName].sort(), 'live multipart inventory changed');
    for (const module of manifest.modules) {
      const original = live.get(module.name);
      const proposed = form.get(module.name);
      assert.equal(sha256(Buffer.from(await original.arrayBuffer())), module.before_sha256, 'baseline content drift');
      assert.equal(sha256(Buffer.from(await proposed.arrayBuffer())), module.after_sha256, 'upload content drift');
      assert.ok(['application/javascript+module', 'application/javascript', 'text/javascript'].includes(original.type));
      if (original.type !== proposed.type) form.set(module.name, proposed.slice(0, proposed.size, original.type), module.name);
    }
    const map = live.get(mapName);
    assert.equal(map.type, 'application/source-map');
    assert.equal(sha256(Buffer.from(await map.arrayBuffer())), manifest.source_map_sha256, 'source map drift');
    form.set(mapName, map, mapName);
    return request(url, init);
  };
}

export async function requireMemberCandidate(read) {
  const root = '/accounts/' + ACCOUNT + '/workers/';
  const deployments = await read(root + 'scripts/' + member + '/deployments');
  const id = activeVersion(deployments.deployments[0]);
  const artifact = await read(root + 'workers/' + member + '/versions/' + id + '?include=modules');
  verifyCandidateModules(artifact, id, loadManifest(member));
}

export async function release(worker, env, request = fetch) {
  const manifestPath = manifestFile(worker);
  const raw = readFileSync(manifestPath);
  const manifest = parseManifest(raw, targets[worker][1], worker);
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_REPOSITORY_ID, '1121397236');
  assert.equal(env.GITHUB_REPOSITORY.toLowerCase(), 'mmd-prive/mmd-workers');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_ACTOR, 'mmdprive');
  assert.equal(env.GITHUB_TRIGGERING_ACTOR, 'mmdprive');
  assert.equal(env.GITHUB_ACTOR_ID, '216427112');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.PRODUCTION_APPROVED, 'true');
  assert.equal(env.APPROVED_SHA, env.GITHUB_SHA);
  assert.ok(env.APPROVAL_REF?.trim());
  const environment = worker === member ? 'member-pages-code-only-owner' : 'mmd-production-mutation';
  assert.equal(env.PRODUCTION_ENVIRONMENT_NAME, environment);
  const hash = targets[worker][1];
  const sourceCheck = async () => {
    await verifyPolicyCheckout({ ...env, EXPECTED_MANIFEST_SHA256: hash }, manifestPath, request);
    // #3359 was squash merged. Its merged tree matches the reviewed head.
    assert.equal(execFileSync('git', ['rev-parse', source + '^{tree}'], {encoding: 'utf8'}).trim(),
      '43fdaf74c0eb397cb6e347b3552a60b55cc79be1');
    execFileSync('git', ['merge-base', '--is-ancestor', source, env.APPROVED_SHA], { stdio: 'ignore' });
    if (worker === kenji) {
      await requireMemberCandidate(createPolicyTransport(env.CLOUDFLARE_API_TOKEN, member, { request }));
    }
  };
  const options = { allowWrites: true, request: preserveParts(manifest, request) };
  const call = worker === member ? createPolicyTransport(env.CLOUDFLARE_API_TOKEN, member, options)
    : createKenjiArtifactTransport(env.CLOUDFLARE_API_TOKEN, options);
  return releasePolicyPatch({
    worker, mode: 'execute-approved', releaseSha: env.APPROVED_SHA, manifestBytes: raw,
    expectedManifestHash: hash, expectedVersion: manifest.baseline_version, expectedDeployment: manifest.baseline_deployment,
    expectedModuleHash: manifest.modules.find(m => m.name === manifest.main_module).before_sha256,
    call, sourceCheck, approve: () => worker === member ? verifyOwnerApproval(env, request) : verifyProductionApproval(env, request),
    save: receipt => writeFileSync(join(env.RUNNER_TEMP, 'cta-3359-receipt.json'), JSON.stringify(receipt), { mode: 0o600 }),
  }, { parseManifest, releaseLabel: 'LIFF CTA #3359' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  release(process.argv[2], process.env).then(receipt => console.log(JSON.stringify(receipt)), () => {
    console.error('CTA #3359 stopped. Check the release receipt and live traffic before any retry.');
    process.exitCode = 1;
  });
}
