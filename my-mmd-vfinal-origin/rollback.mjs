import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';

const [expectedGateway, path] = process.argv.slice(2);
assert.match(expectedGateway, /^[a-f0-9-]{36}$/);
const base = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/workers/scripts/`;
async function read(worker, part) {
  const response = await fetch(base + worker + '/' + part, {
    headers: {Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN}, signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, worker + ' ' + part);
  const json = await response.json();
  assert.equal(json.success, true);
  return json.result;
}
async function active(worker) {
  const result = await read(worker, 'deployments');
  const latest = result.deployments.toSorted((a, b) => b.created_on.localeCompare(a.created_on))[0];
  assert.equal(latest.versions.length, 1, 'split traffic: ' + worker);
  assert.equal(latest.versions[0].percentage, 100);
  return latest.versions[0].version_id;
}

const gateway = 'member-dashboard-chat-worker';
assert.equal(await active(gateway), expectedGateway, 'Gateway changed from approved rollback target');
const version = await read(gateway, 'versions/' + expectedGateway);
const binding = name => version.resources.bindings.find(item => item.name === name);
const origin = binding('MY_MMD_NEXT_LV_ORIGIN')?.service;
const release = binding('MY_MMD_NEXT_LV_RELEASE')?.text;
const flag = binding('MY_MMD_PRODUCTION_NEXT_LV_ENABLED')?.text;
assert.match(origin ?? '', /^my-mmd-[a-z0-9-]+$/);
assert.match(release ?? '', /^[a-f0-9]{64}$/);
assert.ok(['true', 'false'].includes(flag), 'unexpected Production flag');
const originVersion = await active(origin);
assert.equal(await active(gateway), expectedGateway, 'Gateway moved during preflight');
writeFileSync(path, JSON.stringify({gateway, gatewayVersion: expectedGateway, origin, originVersion, release, flag}, null, 2) + '\n');
