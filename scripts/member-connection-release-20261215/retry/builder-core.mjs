// Extracted from approved #3515 build.mjs, aaa93df2. Algorithms and writer are unchanged.
// Only the default input-loader expressions are omitted: this build supplies the sealed artifact inputs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
export const SKIN_WORKER = 'my-mmd-skin-qa-20261117';
// The skin Worker answers only for its own workers.dev hostname (it returns 404
// otherwise), so requests over the service binding carry that host, exactly as
// the staging gateway's do. A service binding never goes through Cloudflare Access.
export const SKIN_HOST = SKIN_WORKER + '.malemodel-bkk.workers.dev';
export const STAGING_MOUNT = '/my-mmd-next-lv/';
// Preview mount: Production Home stays on its own origin; V Final is reached only at
// /my-mmd/vfinal-preview while it is checked with real LINE sessions.
export const MOUNT = '/my-mmd/_vfinal/';
const PLACEHOLDER = '/__MMD_NEXT_LV_BASE__/';
const SAFE = /^(?!.*\.\.)(?!\/)[A-Za-z0-9_.\/-]+$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const TYPES = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', json: 'application/json',
};
export const typeOf = key => TYPES[key.split('.').pop()] ?? null;
const isText = key => /\.(?:html|js|css|svg|json)$/.test(key);
const b64 = text => Buffer.from(text, 'base64');
// Staging mounts the package at /my-mmd-next-lv/. Production mounts it per release.
export function rebase(key, bytes) {
  if (!isText(key)) return bytes;
  const text = bytes.toString('utf8');
  assert.ok(Buffer.from(text).equals(bytes), 'not UTF-8: ' + key);
  return Buffer.from(text.split(STAGING_MOUNT).join(PLACEHOLDER));
}

export function buildOrigin(files, skin) {
  assert.ok(files.has('index.live.html'), 'index.live.html missing');
  for (const [key, digest] of Object.entries(skin)) {
    assert.ok(SAFE.test(key) && typeOf(key), 'unsafe skin path: ' + key);
    assert.match(digest, /^[a-f0-9]{64}$/, 'skin digest: ' + key);
    assert.ok(!files.has(key), 'skin path shadows a module file: ' + key);
  }
  const staged = new Map();
  for (const [key, bytes] of files) {
    const out = key === 'index.live.html' ? 'index.html' : key;
    assert.ok(SAFE.test(out), 'unsafe path: ' + key);
    assert.ok(typeOf(out), 'unknown type: ' + key);
    assert.ok(!staged.has(out), 'duplicate path: ' + out);
    staged.set(out, rebase(key, bytes));
  }
  const html = staged.get('index.html').toString('utf8');
  assert.ok(html.includes(`<base href="${PLACEHOLDER}">`), 'index base not rebased');
  // Release = every file before the base is filled in, plus every pinned skin digest.
  const release = sha(JSON.stringify({files: [...staged].map(([k, v]) => [k, sha(v)]).sort((a, b) => byCodePoint(a[0], b[0])),
    skin: Object.entries(skin)}));
  const base = MOUNT + release + '/';
  const out = new Map();
  for (const [key, bytes] of staged) {
    out.set(key, isText(key) ? Buffer.from(bytes.toString('utf8').split(PLACEHOLDER).join(base)) : bytes);
  }
  for (const [key, bytes] of out) {
    if (isText(key)) {
      const text = bytes.toString('utf8');
      assert.ok(!text.includes(PLACEHOLDER) && !text.includes(STAGING_MOUNT), 'unrebased mount in ' + key);
    }
  }
  const manifest = Object.fromEntries([...out].sort((a, b) => byCodePoint(a[0], b[0])).map(([k, v]) => [k, {sha256: sha(v), bytes: v.length}]));
  return {release, base, files: out, manifest, skin};
}

export const workerName = release => 'my-mmd-vfinal-preview-' + release.slice(0, 16);

export function write(outDir, built) {
  const here = dirname(fileURLToPath(import.meta.url));
  const assets = join(outDir, 'assets');
  for (const [key, bytes] of built.files) {
    const target = join(assets, key);
    mkdirSync(dirname(target), {recursive: true});
    writeFileSync(target, bytes);
  }
  const paths = Object.keys(built.manifest);
  writeFileSync(join(outDir, 'release.mjs'),
    `export const RELEASE = ${JSON.stringify(built.release)};\nexport const PATHS = new Set(${JSON.stringify(paths)});\n` +
    `export const SKIN_ORIGIN = ${JSON.stringify('https://' + SKIN_HOST + STAGING_MOUNT)};\n` +
    `export const SKIN = ${JSON.stringify(built.skin)};\n`);
  writeFileSync(join(outDir, 'worker.mjs'), readFileSync(join(here, 'worker.mjs')));
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({release: built.release, base: built.base,
    worker: workerName(built.release), files: built.manifest, skin: built.skin}, null, 2) + '\n');
  writeFileSync(join(outDir, 'wrangler.toml'), [
    `name = "${workerName(built.release)}"`,
    'main = "worker.mjs"',
    'compatibility_date = "2026-11-01"',
    'workers_dev = false',
    'preview_urls = false',
    '',
    '# Reached only through the member-dashboard-chat-worker service binding.',
    '[[services]]',
    'binding = "SKIN"',
    `service = "${SKIN_WORKER}"`,
    '',
    '[assets]',
    'directory = "./assets"',
    'binding = "ASSETS"',
    'run_worker_first = true',
    'html_handling = "none"',
    'not_found_handling = "none"',
    '',
  ].join('\n'));
}
