import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digests, localFiles} from '../isolated-qa-staging-worker/next-lv/next-lv-assets.mjs';
import {collect, buildOrigin, fetchedKeys, moduleFiles, write, workerName, MOUNT, STAGING_MOUNT, typeOf} from './build.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
// Offline stand-in for the skin files: real ones only come from the staging gateway in CI.
const fakeFiles = () => {
  const files = moduleFiles();
  for (const key of fetchedKeys()) files.set(key, Buffer.from(typeOf(key)?.startsWith('text/') ? '/* ' + key + ' */' : 'bin:' + key));
  return files;
};

test('downloads only skin files the staging modules do not carry, each checked against its pinned digest', async () => {
  const keys = fetchedKeys();
  assert.ok(keys.length > 90);
  assert.ok(keys.every(k => !Object.hasOwn(localFiles, k)));
  const asked = [];
  await assert.rejects(collect(async key => { asked.push(key); return Buffer.from('wrong'); }), /digest mismatch/);
  assert.equal(asked.length, 1);
  const first = keys[0];
  assert.match(digests[first], /^[a-f0-9]{64}$/);
});

test('V Final skin from staging is what ships: SĪGIL palette, Kenji booking cover, Thai dates', () => {
  const {files} = buildOrigin(fakeFiles());
  const css = files.get('next-runtime.css').toString();
  assert.match(css, /background:#0d0b0a/, 'SĪGIL warm-black palette (#3439)');
  assert.ok(files.has('kenji-booking/private-booking-cover.webp'), 'Kenji booking cover (#3440)');
  const runtime = files.get('next-runtime.js').toString();
  assert.match(runtime, /TH_MONTHS = \['ม\.ค\.'/, 'Thai short dates (#3441)');
  assert.match(runtime, /isCustomerApp = \['https:\/\/mmdbkk\.com'/, 'customer mode on the canonical host');
});

test('every staging mount is rebased onto the release mount; release is stable and content-addressed', () => {
  const a = buildOrigin(fakeFiles()), b = buildOrigin(fakeFiles());
  assert.equal(a.release, b.release);
  assert.match(a.release, /^[a-f0-9]{64}$/);
  assert.equal(a.base, MOUNT + a.release + '/');
  const html = a.files.get('index.html').toString();
  assert.ok(html.includes(`<base href="${a.base}">`));
  assert.ok(html.includes(`<script src="${a.base}sigil-lv15-hero.js" defer></script>`));
  for (const [key, bytes] of a.files) if (/\.(?:html|js|css)$/.test(key)) assert.ok(!bytes.toString().includes(STAGING_MOUNT), key);
  assert.ok(!a.files.has('index.live.html'));
  const changed = fakeFiles(); changed.set('next-lv.css', Buffer.from(changed.get('next-lv.css').toString() + '\n/* x */'));
  assert.notEqual(buildOrigin(changed).release, a.release);
});

test('origin serves the two pages and pinned files only, always with the release header', async () => {
  const built = buildOrigin(fakeFiles());
  const out = mkdtempSync(join(tmpdir(), 'vfinal-'));
  write(out, built);
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.worker, workerName(built.release));
  assert.match(readFileSync(join(out, 'wrangler.toml'), 'utf8'), /workers_dev = false[\s\S]*run_worker_first = true/);
  const {default: worker} = await import(pathToFileURL(join(out, 'worker.mjs')).href);
  const env = {ASSETS: {fetch: async req => {
    const key = new URL(req.url).pathname.slice(1);
    return built.files.has(key) ? new Response(built.files.get(key)) : new Response(null, {status: 404});
  }}};
  const get = (path, method = 'GET') => worker.fetch(new Request('https://origin.internal' + path, {method}), env);
  for (const path of ['/', '/membership']) {
    const res = await get(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-mmd-next-lv-release'), built.release);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(sha(Buffer.from(await res.arrayBuffer())), sha(built.files.get('index.html')));
  }
  const css = await get('/next-runtime.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('cache-control'), /immutable/);
  for (const path of ['/index.live.html', '/../secret', '/nope.js', '/manifest.json']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    assert.equal(res.headers.get('x-mmd-next-lv-release'), built.release);
  }
  assert.equal((await get('/', 'POST')).status, 405);
  assert.equal((await get('/', 'HEAD')).body, null);
});
