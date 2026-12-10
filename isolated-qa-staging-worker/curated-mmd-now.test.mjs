import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from './scripts/build-artifact.mjs';
import {localFiles} from './next-lv/next-lv-assets.mjs';

test('Curated Home uses the supplied group image and the QA route serves WebP', async () => {
  assert.match(localFiles['next-lv.js'], /sigilHeroFile\(\) : 'hero-review\/curated-mmd-now\.webp'/);
  assert.match(localFiles['hero-slots.css'], /data-view="home"[\s\S]*?object-fit: contain/);
  build();
  const {skin} = await import('./dist/hardlock-home.mjs');
  const url = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/my-mmd-next-lv/hero-review/curated-mmd-now.webp';
  const response = await skin(new Request(url), {QA_ENABLED:'true'}, {}, null);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/webp');
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(data.subarray(0, 4).toString(), 'RIFF');
  assert.equal(data.subarray(8, 12).toString(), 'WEBP');
  assert.equal(createHash('sha256').update(data).digest('hex'), 'e16e62535b8a1ce2ac4eb9de054cb320b2887f8dca30a42773072e657409bdac');
  const head = await skin(new Request(url, {method:'HEAD'}), {QA_ENABLED:'true'}, {}, null);
  assert.equal(head.status, 200);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});
