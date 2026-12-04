// The version inventory omits the source map. Keep the existing map alongside
// the one reviewed JavaScript module and verify the bytes sent on the wire.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {homeMain} from './my-mmd-home-delta-cli.mjs';
import {sha256} from './care-back-november-policy-release.mjs';
import {ACCOUNT} from './member-pages-code-only-release.mjs';

const worker = 'https://api.cloudflare.com/client/v4/accounts/' + ACCOUNT + '/workers/scripts/member-pages-worker';
const entry = 'model-console-live-entrypoint.js';
const mapName = entry + '.map';
const candidateHash = 'a17b49e572cbf1a7170dcbc75eef6e1b0928e67f79f2cf6b22dbc84a84c37482';
const sourceMapHash = '24ada8fb3f283ee01e653f922f5bde635437b885dbd42663448f7841f3633a1c';

export function withReviewedUpload(request) {
  return async (url, init) => {
    if (url !== worker + '/versions?bindings_inherit=strict' || init.method !== 'POST') {
      return request(url, init);
    }
    const form = init.body;
    assert.deepEqual([...form.keys()].sort(), ['metadata', entry].sort());
    assert.equal(sha256(Buffer.from(await form.get(entry).arrayBuffer())), candidateHash, 'unexpected #3337 upload bytes');
    const response = await request(worker + '/content/v2', {
      headers: {Authorization: init.headers.Authorization}, redirect: 'error', signal: AbortSignal.timeout(30000),
    });
    assert.equal(response.status, 200);
    const live = await response.formData();
    assert.deepEqual([...live.keys()].sort(), [entry, mapName].sort(), 'live multipart inventory changed');
    assert.equal(sha256(Buffer.from(await live.get(entry).arrayBuffer())),
      'e5f5230c58e15b609c5b2c7fbc4360127ef952962c0c18b14269287e39b263be', 'live entry drift');
    const map = live.get(mapName);
    assert.equal(map.type, 'application/source-map');
    assert.equal(sha256(Buffer.from(await map.arrayBuffer())), sourceMapHash, 'source map drift');
    form.set(mapName, map, mapName);
    return request(url, init);
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  homeMain(process.argv.slice(2), process.env, withReviewedUpload(fetch)).then(
    receipt => console.log(JSON.stringify(receipt)),
    () => { console.error('My Status #3337 stopped. Check the release receipt before retrying.'); process.exitCode = 1; },
  );
}
