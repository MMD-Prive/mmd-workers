import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const versionId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const gateway = 'member-dashboard-chat-worker';

async function read(worker, part) {
  const base = 'https://api.cloudflare.com/client/v4/accounts/' + process.env.CLOUDFLARE_ACCOUNT_ID + '/workers/scripts/';
  const response = await fetch(base + worker + '/' + part, {
    headers: {Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN},
    signal: AbortSignal.timeout(15000), redirect: 'error',
  });
  assert.equal(response.status, 200, worker + ' ' + part);
  const json = await response.json();
  assert.equal(json.success, true);
  return json.result;
}

export async function rollbackSnapshot(expectedGateway, get = read) {
  async function active(worker) {
    const {deployments} = await get(worker, 'deployments');
    const latest = deployments.toSorted((a,b) => b.created_on.localeCompare(a.created_on))[0];
    assert.equal(latest?.versions.length, 1, 'missing or split traffic: ' + worker);
    const [version] = latest.versions;
    assert.equal(version.percentage, 100);
    assert.match(version.version_id, versionId);
    return version.version_id;
  }
  assert.match(expectedGateway, versionId);
  assert.equal(await active(gateway), expectedGateway, 'Gateway changed from approved rollback target');
  const {resources} = await get(gateway, 'versions/' + expectedGateway);
  function binding(name) {
    const rows = resources.bindings.filter(row => row.name === name);
    assert.equal(rows.length, 1, 'missing or ambiguous binding: ' + name);
    return rows[0];
  }
  // The customer route uses the V Final service even though its original
  // binding name still contains PREVIEW. Never fall back to NEXT_LV_ORIGIN.
  const origin = binding('MY_MMD_VFINAL_PREVIEW_ORIGIN').service;
  const release = binding('MY_MMD_VFINAL_PREVIEW_RELEASE').text;
  const memberPages = binding('MEMBER_PAGES_WORKER').service;
  const flag = binding('MY_MMD_PRODUCTION_NEXT_LV_ENABLED').text;
  assert.match(release, /^[a-f0-9]{64}$/);
  assert.equal(origin, 'my-mmd-vfinal-preview-' + release.slice(0,16));
  assert.equal(memberPages, 'member-pages-worker');
  assert.ok(['true','false'].includes(flag), 'unexpected Production flag');
  const originVersion = await active(origin);
  const memberPagesVersion = await active(memberPages);
  assert.equal(await active(origin), originVersion, 'Origin moved during preflight');
  assert.equal(await active(memberPages), memberPagesVersion, 'Member Pages moved during preflight');
  assert.equal(await active(gateway), expectedGateway, 'Gateway moved during preflight');
  return {gateway, gatewayVersion:expectedGateway, origin, originVersion, release, flag,
    memberPages, memberPagesVersion};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [expectedGateway, path] = process.argv.slice(2);
  const snapshot = await rollbackSnapshot(expectedGateway);
  writeFileSync(path, JSON.stringify(snapshot, null, 2) + '\n', {flag:'wx'});
}
