import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { checkReadback, checkSameResources, cloudflareRequest, makePayload, paths } from './upload-only.mjs';
import { bindings, checkSettings, checkTraffic, fingerprint, pins } from './validate.mjs';

export const candidate = 'ffb894fd-6ad2-40c2-9a33-1a29496a9c5e';
const previousLatest = '747a4e20-e2c0-4774-bb6b-4d88eab9b28a';
const deploymentPath = paths.deployments.split('?')[0];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const label = 'Kenji NEXT LV v844';
const aliasRule = JSON.parse(readFileSync(new URL('./kenji-www-to-apex.json', import.meta.url), 'utf8'));
const { status_code: aliasStatus, target_url: { value: aliasTarget } } = aliasRule.action_parameters.from_value;

export function checkServiceSettings(settings, baseline, previous, promotedVersion) {
  assert.equal(previous.id, previousLatest);
  assert.equal(promotedVersion.id, candidate);
  assert.equal(fingerprint(settings.annotations), fingerprint(promotedVersion.annotations), 'Unexpected current upload annotations');
  // The settings endpoint exposes version annotations from the most recent upload.
  checkSettings({ ...settings, annotations: previous.annotations }, baseline.resources);
}

const traffic = version_id => [{ version_id, percentage: 100 }];
const promotionMessage = runId => label + ' promotion run ' + runId;
const eligibleRollback = (deployment, id, message) => deployment.id === id &&
  deployment.versions.length === 1 && deployment.versions[0].version_id === candidate &&
  deployment.versions[0].percentage === 100 && deployment.annotations?.['workers/message'] === message;

export function deploymentWriter(token, transport = fetch) {
  assert.ok(token, 'Cloudflare credential is required');
  return async (version, message) => {
    assert.ok([candidate, pins.id].includes(version), 'Deployment version is outside the reviewed pair');
    assert.match(message, /^Kenji NEXT LV v844 (promotion|rollback) run \d+$/);
    const response = await transport('https://api.cloudflare.com/client/v4' + deploymentPath, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({
        strategy: 'percentage', versions: traffic(version), annotations: { 'workers/message': message },
      }),
    });
    const payload = await response.json();
    assert.ok(response.ok && payload.success, 'Cloudflare deployment write failed, HTTP ' + response.status);
    return payload.result;
  };
}

export async function publicSmoke(request = fetch) {
  const www = 'https://www.mmdbkk.com';
  const apex = 'https://mmdbkk.com';
  const get = (path, opts) => request(path, { redirect: 'manual', signal: AbortSignal.timeout(8_000), ...opts });
  async function health(path, route) {
    const response = await get(www + path);
    assert.equal(response.status, 200, route);
    const result = await response.json();
    assert.ok(result.ok === true && result.route === route && result.worker === 'member-dashboard-chat-worker', route);
  }
  async function wwwMemberEntry(path, method = 'GET') {
    const response = await get(www + path, { method });
    assert.equal(response.status, aliasStatus, 'www Kenji redirect status for ' + method + ' ' + path);
    assert.equal(response.headers.get('location'), aliasTarget, 'www Kenji redirect target');
  }
  async function apexMemberPage() {
    const page = await get(aliasTarget);
    assert.equal(page.status, 401, 'apex Kenji anonymous page');
    assert.equal(page.headers.get('x-mmd-kenji'), null, 'apex Kenji anonymous UI marker');
  }
  async function memberBff(origin) {
    const bff = await get(origin + '/api/member/kenji/chat', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'ตรวจสถานะสมาชิก' }),
    });
    assert.equal(bff.status, 401, origin + ' Kenji anonymous BFF');
  }
  async function liff() {
    const path = '/member/liff?intent=status';
    const [start, target] = await Promise.all([get(www + path), get(apex + path)]);
    assert.equal(start.status, 303, 'www LIFF');
    assert.equal(start.headers.get('location'), apex + path, 'LIFF redirect');
    assert.equal(target.status, 200, 'apex LIFF');
  }
  const settled = await Promise.allSettled([
    wwwMemberEntry('/member/kenji'), wwwMemberEntry('/member/kenji/', 'HEAD'), apexMemberPage(),
    memberBff(www), memberBff(apex), health('/webhooks/line', 'line_webhook'),
    health('/webhooks/line/mms', 'mms_line_webhook'),
    get(www + '/my-mmd/payments').then(r => assert.equal(r.status, 200, 'MY MMD payments')),
    liff(),
  ]);
  const failed = settled.filter(result => result.status === 'rejected');
  if (failed.length) throw new Error('Public smoke: ' + failed.map(x => x.reason.message).join(', '));
}

async function retryPublicSmoke() {
  for (const wait of [0, 3_000, 7_000]) {
    if (wait) await setTimeout(wait);
    try {
      await publicSmoke();
      return;
    } catch (error) {
      if (wait === 7_000) throw error;
    }
  }
}

export async function promote({request, write, smoke, runId, rollbackDeployment, report = console.log}) {
  assert.match(runId, /^\d+$/);
  const active = async () => (await request(paths.deployments)).deployments[0];
  async function rollback(expectedId, expectedMessage) {
    assert.ok(eligibleRollback(await active(), expectedId, expectedMessage), 'Rollback stopped: active deployment is not the reviewed v844 deployment');
    const restored = await write(pins.id, label + ' rollback run ' + runId);
    const now = await active();
    assert.equal(now.id, restored.id);
    assert.deepEqual(now.versions, traffic(pins.id));
    report(JSON.stringify({ status: 'rolled-back', deployment: now.id, version: pins.id }));
    await smoke();
  }

  if (rollbackDeployment) {
    assert.match(rollbackDeployment, uuid);
    const before = await active();
    const message = before.annotations?.['workers/message'] ?? '';
    assert.match(message, /^Kenji NEXT LV v844 promotion run \d+$/);
    return rollback(rollbackDeployment, message);
  }

  checkTraffic({ deployments: [await active()] });
  const [baseline, uploaded, previous, settings, baseArtifact, artifact] = await Promise.all([
    request(paths.legacyVersion(pins.id)), request(paths.legacyVersion(candidate)),
    request(paths.legacyVersion(previousLatest)), request(paths.settings),
    request(paths.artifact(pins.id)), request(paths.artifact(candidate)),
  ]);
  assert.equal(artifact.id, candidate);
  const payload = makePayload(baseArtifact, baseline);
  checkReadback(payload, artifact);
  checkSameResources(baseline.resources, uploaded.resources);
  assert.equal(fingerprint(bindings(baseArtifact.bindings)), fingerprint(bindings(artifact.bindings)), 'Beta bindings differ');
  checkServiceSettings(settings, baseline, previous, uploaded);
  await smoke();
  checkServiceSettings(await request(paths.settings), baseline, previous, uploaded);
  checkTraffic({ deployments: [await active()] });
  const message = promotionMessage(runId);
  let deployed;
  try {
    deployed = await write(candidate, message);
    assert.ok(uuid.test(deployed.id), 'Missing rollout deployment receipt');
    assert.ok(eligibleRollback(await active(), deployed.id, message), 'Could not verify candidate at 100%');
    await smoke();
    assert.ok(eligibleRollback(await active(), deployed.id, message), 'Deployment changed during smoke checks');
    report(JSON.stringify({ status: 'promoted-public-smoke-passed', deployment: deployed.id, version: candidate, member_browser_check: 'required' }));
  } catch (error) {
    const observed = await active();
    if (observed.annotations?.['workers/message'] === message && eligibleRollback(observed, deployed?.id ?? observed.id, message)) {
      await rollback(observed.id, message);
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const e = process.env;
  assert.equal(e.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(e.GITHUB_REF, 'refs/heads/main');
  assert.equal(e.GITHUB_ACTOR, 'mmdprive');
  assert.equal(e.GITHUB_RUN_ATTEMPT, '1');
  assert.match(e.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/);
  assert.equal(e.APPROVED_WORKFLOW_SHA, e.GITHUB_SHA);
  assert.ok(['promote', 'rollback'].includes(e.OPERATION));
  assert.equal(!!e.ROLLBACK_DEPLOYMENT_ID, e.OPERATION === 'rollback');
  await promote({
    request: cloudflareRequest(e.CLOUDFLARE_API_TOKEN),
    write: deploymentWriter(e.CLOUDFLARE_API_TOKEN), smoke: retryPublicSmoke,
    runId: e.GITHUB_RUN_ID, rollbackDeployment: e.ROLLBACK_DEPLOYMENT_ID,
  });
}
