import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sha256 = /^[a-f0-9]{64}$/;
const safePath = /^(?!.*\.\.)(?!\/)[A-Za-z0-9_./-]+$/;
const sealName = 'artifact-lock.json';
const stagingOrigin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';

function entries(root, prefix = '') {
  return readdirSync(join(root, prefix)).sort().flatMap(name => {
    const key = prefix + name;
    assert.match(key, safePath);
    const stat = lstatSync(join(root, key));
    assert.ok(stat.isFile() || stat.isDirectory(), 'unexpected artifact entry ' + key);
    return stat.isDirectory() ? entries(root, key + '/') : [key];
  });
}

function summarize(dir, pin, source) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  assert.match(pin.release, sha256);
  assert.match(source, /^[a-f0-9]{40}$/);
  assert.equal(manifest.release, pin.release);
  assert.equal(manifest.worker, pin.worker);
  assert.equal(pin.worker, 'my-mmd-vfinal-preview-' + pin.release.slice(0, 16));
  assert.equal(manifest.base, '/my-mmd/_vfinal/' + pin.release + '/');
  const paths = entries(dir).filter(key => key !== sealName);
  const expected = Object.keys(manifest.files).map(key => 'assets/' + key);
  assert.deepEqual(paths.toSorted(), [...expected, 'manifest.json', 'release.mjs', 'worker.mjs', 'wrangler.toml'].toSorted());
  const files = Object.fromEntries(paths.map(key => [key, hash(readFileSync(join(dir, key)))]));
  for (const [key, value] of Object.entries(manifest.files)) {
    assert.equal(files['assets/' + key], value.sha256, key);
    assert.equal(lstatSync(join(dir, 'assets', key)).size, value.bytes, key);
  }
  for (const [key, digest] of Object.entries(manifest.skin)) {
    assert.match(key, safePath);
    assert.match(digest, sha256);
    assert.ok(!Object.hasOwn(manifest.files, key), key);
  }
  const config = readFileSync(join(dir, 'wrangler.toml'), 'utf8');
  assert.ok(config.includes('name = "' + pin.worker + '"'));
  assert.match(config, /^workers_dev = false$/m);
  assert.match(config, /^preview_urls = false$/m);
  assert.doesNotMatch(config, /^\s*(?:routes?\s*=|\[\[routes?\]\])/m);
  assert.ok(readFileSync(join(dir, 'release.mjs'), 'utf8').startsWith('export const RELEASE = ' + JSON.stringify(pin.release) + ';\n'));
  // The build SHA changes per PR. All payload bytes must still match the
  // independent #3529 composition lock, including the Worker and configuration.
  const approved = readFileSync(new URL('../scripts/member-connection-release-20261215/retry/candidate/artifact-lock.json', import.meta.url));
  assert.equal(hash(approved), '70d0c21e71197da96ce1f965f3ea3bba52f2b530cddf413dc02c1236d9857058');
  const lock = JSON.parse(approved);
  assert.equal(pin.release, lock.release);
  assert.equal(pin.worker, lock.worker);
  assert.deepEqual(files, lock.files, 'packaged files differ from approved V Final');
  return {release: pin.release, worker: pin.worker, source, files};
}

export function seal(dir, pin, source) {
  const lock = summarize(dir, pin, source);
  writeFileSync(join(dir, sealName), JSON.stringify(lock, null, 2) + '\n', {flag: 'wx'});
  return hash(readFileSync(join(dir, sealName)));
}

export function verify(dir, pin, source, expectedDigest) {
  const bytes = readFileSync(join(dir, sealName));
  assert.match(expectedDigest, sha256);
  assert.equal(hash(bytes), expectedDigest, 'artifact lock hash mismatch');
  assert.deepEqual(JSON.parse(bytes), summarize(dir, pin, source), 'artifact bytes changed');
}

async function verifyStaging(dir, pin) {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')));
  const headers = {};
  const {MMD_STAGING_ACCESS_CLIENT_ID: id, MMD_STAGING_ACCESS_CLIENT_SECRET: secret} = process.env;
  assert.ok(Boolean(id) === Boolean(secret), 'incomplete staging Access credentials');
  if (id && secret) Object.assign(headers, {'CF-Access-Client-Id': id, 'CF-Access-Client-Secret': secret});
  const expected = {...manifest.skin, ...Object.fromEntries(Object.entries(manifest.files).map(([key, value]) => [key, value.sha256]))};
  for (const [key, sha] of Object.entries(expected)) {
    // This must be the release-aware staging mount, not the unpinned staging Home.
    const response = await fetch(stagingOrigin + manifest.base + key, {headers, redirect: 'manual', signal: AbortSignal.timeout(12000)});
    assert.equal(response.status, 200, key);
    assert.equal(response.headers.get('x-mmd-next-lv-release'), pin.release, key);
    assert.equal(hash(Buffer.from(await response.arrayBuffer())), sha, key);
  }
  console.log('Hosted staging matches', pin.release, Object.keys(expected).length, 'files');
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  const [action, dir, source, expectedDigest] = process.argv.slice(2);
  const pin = JSON.parse(readFileSync(new URL('./release.json', import.meta.url)));
  assert.ok(['seal', 'verify', 'staging'].includes(action), 'unknown action');
  if (action === 'seal') console.log(seal(dir, pin, source));
  else {
    verify(dir, pin, source, expectedDigest);
    if (action === 'staging') await verifyStaging(dir, pin);
  }
}
