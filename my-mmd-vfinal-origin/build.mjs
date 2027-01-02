// Builds the Production origin for MY MMD V Final (Curated and SĪGIL Home).
//
// Source of truth is the staging V Final that the owner reviewed, served the same way:
//   - isolated-qa-staging-worker/next-lv/next-lv-assets.mjs  (runtime files, digests, hero and member-card art)
//   - isolated-qa-staging-worker/kenji-booking-art.mjs       (Kenji booking covers)
//   - every other skin file is read at request time from the same skin Worker the
//     staging gateway uses (service binding SKIN), and served only if its sha256
//     matches `digests` (fail closed), exactly like the staging gateway.
//
// The output is a Worker with static assets. It is never deployed by this script.
//   node my-mmd-vfinal-origin/build.mjs --out <dir>
import {RUNTIME_PATCHES as approvedPatches} from './approved-6366/patches.mjs';
import {buildOrigin as assemble} from '../scripts/member-connection-release-20261215/retry/builder-core.mjs';
import {applyStickyRetry} from '../scripts/member-connection-release-20261215/retry/sticky-retry-transform.mjs';
import assert from 'node:assert/strict';
import {customerRuntime} from './customer-runtime.mjs';
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {digests, localFiles, reviewHeroAssets, memberCardAssets} from '../isolated-qa-staging-worker/next-lv/next-lv-assets.mjs';
import {bookingImages} from '../isolated-qa-staging-worker/kenji-booking-art.mjs';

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

export const CURATED_BOOKING_URL = 'https://www.mmdbkk.com/profiles#profiles';
export const SIGIL_BOOKING_URL = 'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search';
export const OVERLAY_FILES = ['vfinal-production.css', 'vfinal-production.js'];

// Files the staging gateway serves from its own modules (they win over the skin copy).
export function moduleFiles(folder = 'overlay') {
  const files = new Map();
  for (const [key, text] of Object.entries(localFiles)) files.set(key, Buffer.from(text));
  for (const [name, data] of Object.entries(reviewHeroAssets)) files.set('hero-review/' + name, b64(data));
  for (const [name, data] of Object.entries(memberCardAssets)) files.set('member-card/' + name, b64(data));
  for (const [key, data] of Object.entries(bookingImages)) files.set(key, b64(data));
  // Production-only overlay (members): read from this folder, loaded after next-runtime.js.
  const overlay = join(dirname(fileURLToPath(import.meta.url)), folder);
  for (const key of OVERLAY_FILES) {
    assert.ok(!files.has(key), 'overlay shadows a staging file: ' + key);
    files.set(key, readFileSync(join(overlay, key)));
  }
  return files;
}
// Skin files the staging gateway reads by digest from the skin Worker.
export const skinDigests = () => Object.fromEntries(Object.keys(digests).filter(key => key !== 'qa-booking.js' && !Object.hasOwn(localFiles, key))
  .sort(byCodePoint).map(key => [key, digests[key]]));

// Production-only runtime changes, applied to the staging V Final text at build time.
// Each must match exactly once, so a change to the staging runtime stops the build.
export const RUNTIME_PATCHES = [
  {
    // Production /api/member/app/* never names the world; the LIFF profile does,
    // and only says SĪGIL when the canonical member account verifies it. Anything
    // else resolved is Curated (the same rule the live Home uses).
    file: 'next-runtime.js',
    find: `        load('membership', () => B.provider.getMembership()),
      ]);
    }`,
    replace: `        load('membership', () => B.provider.getMembership()),
      ]);
      let verifiedWorld = 'public';
      try {
        const options = {credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}};
        const res = await fetch('/member/api/liff/profile', options);
        const body = res.ok || res.status === 404 ? await res.json() : null;
        if (res.status === 401) rt.session = 'required';
        // The LIFF endpoint keeps its 404. Only the current app profile can
        // confirm owner review. Never treat a missing route as a verified user.
        const membership = rt.membership?.data;
        if (res.status === 404 && body?.ok === false && body.error?.code === 'MEMBER_PROFILE_NOT_FOUND'
            && rt.session === 'checking' && rt.dash?.data && membership
            && !B.isMembershipResolved(membership) && membership.identityRecovery !== 'linked') {
          const profile = await fetch('/api/member/app/profile', {...options, signal: AbortSignal.timeout(8000)});
          if (profile.status === 401) rt.session = 'required';
          const data = profile.status === 200 ? await profile.json() : null;
          if (data?.ok !== false && data?.line_connected === true && data.match_state === 'checking'
              && data.identity_recovery?.state === 'review_required' && data.memberRef === null
              && data.actual_access === 'checking') {
            state.access = 'unchecked';
            rt.session = 'waiting';
            render();
            return;
          }
        }
        if (res.headers.get('x-mmd-brand-authority') === 'canonical_member_account_v1' && body?.ok === true && body?.data?.brand_audience === 'sigil') verifiedWorld = 'sigil';
      } catch {}
      const read = rt.membership?.data;
      if (read && !['public', 'sigil'].includes(read.brandAudience) && B.isMembershipResolved(read)) read.brandAudience = verifiedWorld;
    }`,
  },
  {
    // Members book on the live booking pages, by the verified world (owner, 10 Dec):
    // Curated starts from the public profiles catalog, SĪGIL from the private booking
    // (the same targets Kenji uses). Staging keeps its own QA booking.
    file: 'next-runtime.js',
    find: `    if (isCustomerApp || isIsolatedQa) return w === 'sigil' ? '/sigil/booking' : '/booking';`,
    // SĪGIL booking is for current members only (standard / premium / vip / black card);
    // the booking backend also enforces tier and model visibility. A SĪGIL member
    // whose membership is not granted goes to the membership page to renew instead.
    replace: `    if (isCustomerApp) return rt.brand !== 'sigil' ? '${CURATED_BOOKING_URL}'
      : rt.membership?.data?.access === 'granted' ? '${SIGIL_BOOKING_URL}' : location.pathname + '?view=membership&world=sigil';
    if (isIsolatedQa) return w === 'sigil' ? '/sigil/booking' : '/booking';`,
  },
  {
    // A saved error URL is a transient result, never a requested destination.
    file: 'next-runtime.js',
    find: "    const explicit = new URLSearchParams(location.search).get('view');",
    replace: `    const requested = new URLSearchParams(location.search).get('view');
    const explicit = requested === 'network-error' ? null : requested;`,
  },
  {
    // Pending members have no world yet. Keep the signed-in shell and its
    // actions out of the DOM, including when the page is opened via a deep link.
    file: 'next-runtime.js',
    find: '  if (RT.worldPending()) {',
    replace: `  if (R.session === 'waiting') {
    document.body.dataset.world = 'pending';
    delete document.documentElement.dataset.mmdWorld;
    document.title = 'รอเชื่อมข้อมูลสมาชิก';
    app.className = 'world-pending';
    app.dataset.view = 'member-wait';
    app.innerHTML = '<main class="review-wait"><section aria-labelledby="review-heading">' +
      '<div class="review-emblem" aria-hidden="true"><svg width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m16 23 9-9M14 16l-4 4a7 7 0 0 0 10 10l4-4M26 24l4-4A7 7 0 0 0 20 10l-4 4"/></svg></div>' +
      '<div class="review-ok"><span aria-hidden="true">✓</span> ยืนยัน LINE แล้ว</div>' +
      '<h1 id="review-heading">รอเชื่อมข้อมูลสมาชิก</h1>' +
      '<p>เรากำลังตรวจสอบข้อมูลสมาชิกของคุณ<br>กลับมาเช็กได้ด้วยบัญชี LINE เดิม</p>' +
      '<button type="button" id="review-refresh">ตรวจสอบอีกครั้ง<span aria-hidden="true">↻</span></button>' +
      '<div role="status" id="review-status"></div></section></main>';
    const retry = app.querySelector('#review-refresh');
    retry.onclick = () => {
      retry.disabled = true;
      app.querySelector('#review-status').textContent = 'กำลังตรวจสอบ…';
      location.replace(location.pathname);
    };
    return;
  }
  if (RT.worldPending()) {`,
  },
  // Preserve session checks and the canonical wallet renderer.
  {
    file: 'next-runtime.js',
    find: "    load('coupons', () => B.provider.getCoupons());",
    replace: "    load('coupons', () => RT.readReceiptStatus?.() ?? B.provider.getCoupons());",
  },
  {
    file: 'next-runtime.js',
    find: '    const list = c.data.items.map((k) =>',
    replace: '    const walletTickets = items => items.map((k) =>',
  },
  {
    file: 'next-runtime.js',
    find: "    return top + (list || note('ยังไม่มีคูปองในตอนนี้')) + btn('กลับ Care Back','care',true);",
    replace: "    return RT.couponView ? RT.couponView(c.data, walletTickets) : top + checking('คูปอง');",
  },
  {
    // Member-facing fixes from the owner's preview review (overlay/vfinal-production.js).
    file: 'index.live.html',
    find: '<script src="next-intro.js" defer></script>',
    replace: '<script src="next-intro.js" defer></script><link rel="stylesheet" href="vfinal-production.css"><script src="vfinal-production.js" defer></script>',
  },
];

export function applyRuntimePatches(files, patches = RUNTIME_PATCHES) {
  const out = new Map(files);
  for (const {file, find, replace} of patches) {
    const text = out.get(file)?.toString('utf8') ?? '';
    assert.equal(text.split(find).length - 1, 1, 'runtime patch anchor not found exactly once in ' + file);
    out.set(file, Buffer.from(text.replace(find, replace)));
  }
  return out;
}

// Staging mounts the package at /my-mmd-next-lv/. Production mounts it per release.
export function rebase(key, bytes) {
  if (!isText(key)) return bytes;
  const text = bytes.toString('utf8');
  assert.ok(Buffer.from(text).equals(bytes), 'not UTF-8: ' + key);
  return Buffer.from(text.split(STAGING_MOUNT).join(PLACEHOLDER));
}

// Build 48835602723 plus only the reviewed #3529 retry. Never take the
// CARE BACK candidate transforms or remove a skin pin on this path.
export function buildOrigin() {
  assert.equal(arguments.length, 0, 'locked origin does not accept alternate inputs');
  const input = applyRuntimePatches(moduleFiles('approved-6366'), approvedPatches);
  const pins = Object.fromEntries(Object.keys(digests).filter(key => !Object.hasOwn(localFiles, key))
    .sort(byCodePoint).map(key => [key, digests[key]]));
  const original = assemble(input, pins);
  assert.equal(original.release, '6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb');
  input.set('next-runtime.js', Buffer.from(applyStickyRetry(input.get('next-runtime.js').toString())));
  const built = assemble(input, pins);
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const expected = read('../scripts/member-connection-release-20261215/retry/candidate/manifest.json');
  assert.deepEqual(read('./release.json'), {release: expected.release, worker: expected.worker});
  assert.equal(built.release, expected.release);
  assert.deepEqual(built.manifest, expected.files);
  assert.deepEqual(built.skin, expected.skin);
  return built;
}

export function buildCareBackCandidate(files = applyRuntimePatches(moduleFiles()), skin = skinDigests()) {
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
    staged.set(out, rebase(key, customerRuntime(key, bytes)));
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

// Explicit review build. The normal build and reviewed release pin stay intact.
export function buildProfileReview() {
  const files = applyRuntimePatches(moduleFiles());
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'profile-review');
  for (const name of ['model-profile.html', 'model-profile.css', 'model-profile.js', 'model-profile-entry.js']) {
    files.set(name, readFileSync(join(dir,name)));
  }
  const html = files.get('index.live.html').toString('utf8');
  files.set('index.live.html',Buffer.from(html.replace('</head>',
    '<script src="model-profile-entry.js" defer></script></head>')));
  return buildCareBackCandidate(files);
}

function main() {
  const i = process.argv.indexOf('--out');
  assert.ok(i > 0 && process.argv[i + 1], 'usage: build.mjs --out <dir> [--profile-review]');
  const built = process.argv.includes('--profile-review') ? buildProfileReview() : buildOrigin();
  write(process.argv[i + 1], built);
  const total = Object.values(built.manifest).reduce((n, f) => n + f.bytes, 0);
  console.log(JSON.stringify({release: built.release, worker: workerName(built.release), files: built.files.size,
    bytes: total, skin_files: Object.keys(built.skin).length}, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
