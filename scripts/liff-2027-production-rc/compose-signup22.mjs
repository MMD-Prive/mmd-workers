#!/usr/bin/env node
// Composes the LIFF 2027 22 Scenes signup presentation into a COPY of the live
// member-pages-worker entry module (version 5a1b2c89). The baseline file is
// read only. The output is the baseline plus one contiguous insertion at the
// head of handleLiffMemberShell2; removing that insertion restores the exact
// baseline bytes (inverse check).
//
//   node scripts/liff-2027-production-rc/compose-signup22.mjs \
//     --baseline <dir>/model-console-live-entrypoint.js --out <file> [--receipt <file>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const v316Dir = path.join(repo, 'isolated-qa-staging-worker/qa/kenji-membership');

export const BASELINE_VERSION = '5a1b2c89-9229-4d19-9eeb-29170faa2383';
export const BASELINE_SHA256 = 'fe74f9c36aaa0c802f993f24eeea3bf2f4692f30ae62229bf675069a9e4e971b';
export const ANCHOR = 'function handleLiffMemberShell(request, env = {}) {\n  const method = request.method.toUpperCase();\n';
export const DISPATCH = '  const signup22Response = liffSignup22Dispatch(request, env);\n  if (signup22Response) return signup22Response;\n';
// Second insertion: read-only private catalog route at the head of the live worker.fetch.
export const CATALOG_ANCHOR = 'var worker = {\n  async fetch(request, env, ctx) {\n';
export const CATALOG_DISPATCH = '    const liffPrivateCatalogResponse = await liffPrivateCatalogRoute(request, env);\n    if (liffPrivateCatalogResponse) return liffPrivateCatalogResponse;\n';
// Signup, renewal and MY STATUS scope: scenes 01-09 and 22, public and private worlds.
export const ASSET_NAMES = [
  'style.css', 'mobile.css',
  'assets/fonts/line-seed-th-regular.woff2', 'assets/fonts/line-seed-th-bold.woff2',
  'assets/fonts/NotoSansThai-Regular.ttf', 'assets/fonts/NotoSansThai-Bold.ttf',
  'assets/fonts/outfit.woff2', 'assets/fonts/outfit-ext.woff2',
  'assets/fonts/playfair-display.woff2', 'assets/fonts/playfair-display-ext.woff2',
  'assets/mmd-2027-champagne-gold.svg', 'assets/mmd-2027-white.svg', 'assets/sigil-logo.webp', 'assets/member.webp',
  'assets/hero/public-city.webp', 'assets/hero/public-host.webp', 'assets/hero/private-signup.webp',
  'assets/hero/public-lounge.webp', 'assets/hero/private-verify.webp',
  'assets/hero/public-welcome.webp', 'assets/hero/private-welcome.webp',
  'assets/hero/public-recovery.webp', 'assets/hero/private-recovery.webp',
  'assets/hero/public-unavailable.webp', 'assets/hero/private-smoke.webp',
  'assets/hero/private-return.webp', 'assets/hero/care-back.webp', 'assets/hero/black-card.webp'
];
// Owner-approved photo for the two unresolved MY STATUS screens; not part of the v316 set.
export const LOCAL_ASSETS = { 'assets/hero/my-status-hiro.webp': 'hero-my-status/my-status-hiro.webp' };
// Heroes connected in v316 (#3683) from the owner mapping (#3680, as refreshed in e5385e8 and shipped in v316 a7fe6665), signup scope only.
// 01 stays on its v316 hero as in v316.
// screen -> [mapping world, worlds the hero is used in]
export const CDN_HERO_SCREENS = { '02': ['public', ['public']], '03': ['private', ['private']], '04': ['public', ['public']], '07': ['private', ['private']], '08': ['existing-screen', ['public', 'private']] };
const TYPES = { css: 'text/css; charset=utf-8', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2', ttf: 'font/ttf' };

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

export async function buildPresentation() {
  const v316 = await import(pathToFileURL(path.join(v316Dir, 'signup-screens22.mjs')).href);
  const source = fs.readFileSync(path.join(v316Dir, 'signup-screens22.mjs'), 'utf8');
  const sceneText = source.match(/\nconst scenes=(\[[\s\S]*?\n\]);/)?.[1];
  if (!sceneText) throw Error('v316 scenes not found');
  const scenes = Function('return ' + sceneText)();
  if (scenes.length !== 22) throw Error('v316 scenes must be 22');

  const assets = {}, assetReceipt = [];
  for (const name of ASSET_NAMES) {
    const response = v316.art(name);
    if (response.status !== 200) throw Error('v316 asset missing: ' + name);
    let bytes = Buffer.from(await response.arrayBuffer());
    if (name === 'style.css') {
      // Fonts were relative to the QA review folder; serve them from the Production handler.
      const css = bytes.toString('utf8').replace(/url\("(assets\/fonts\/[^"]+)"\)/g, (_, font) => {
        if (!ASSET_NAMES.includes(font)) throw Error('font not in asset list: ' + font);
        return `url("/member/liff?signup22_asset=${encodeURIComponent(font)}")`;
      });
      if (/url\("assets\//.test(css)) throw Error('unrewritten asset url in style.css');
      bytes = Buffer.from(css, 'utf8');
    }
    const type = TYPES[name.split('.').pop()];
    if (!type) throw Error('unknown asset type: ' + name);
    const digest = sha256(bytes);
    assets[name] = { type, version: digest.slice(0, 12), data: bytes.toString('base64') };
    assetReceipt.push({ name, bytes: bytes.length, sha256: digest, source: name === 'style.css' ? 'v316 style.css (font urls rewritten)' : 'v316 art()' });
  }

  for (const [name, file] of Object.entries(LOCAL_ASSETS)) {
    const bytes = fs.readFileSync(path.join(here, file)), digest = sha256(bytes);
    assets[name] = { type: TYPES[name.split('.').pop()], version: digest.slice(0, 12), data: bytes.toString('base64') };
    assetReceipt.push({ name, bytes: bytes.length, sha256: digest, source: file });
  }

  const map = JSON.parse(fs.readFileSync(path.join(repo, 'docs/design/liff-payment-2027-hero-assets.json'), 'utf8'));
  const heroes = {};
  for (const [screen, [mapWorld, worlds]] of Object.entries(CDN_HERO_SCREENS)) {
    const row = map.assets.find((a) => a.screen === screen);
    if (!row || !/^https:\/\/cdn\.prod\.website-files\.com\/68f879d546d2f4e2ab186e90\/[^\s"'<>]+$/.test(row.src)) throw Error('hero mapping missing or not on the existing CDN: ' + screen);
    if (row.world !== mapWorld) throw Error('hero world mismatch: ' + screen);
    for (const world of worlds) heroes[`${screen}-${world}`] = row.src;
  }

  const client = fs.readFileSync(path.join(here, 'signup22-client.js'), 'utf8');
  if (/<\/script/i.test(client)) throw Error('client must not contain </script');
  const presentation = fs.readFileSync(path.join(here, 'signup22-presentation.js'), 'utf8');
  const privateCatalog = fs.readFileSync(path.join(here, 'private-catalog.js'), 'utf8');
  const catalogBlock = '// src/liff-2027-private-catalog.js (LIFF 2027 Production RC, read-only)\n' + privateCatalog.trimEnd() + '\n';
  const block = [
    '// src/liff-2027-signup22-presentation.js (LIFF 2027 Production RC, presentation only)',
    'var LIFF_SIGNUP22_ASSETS = ' + JSON.stringify(assets) + ';',
    'var LIFF_SIGNUP22_SCENES = ' + JSON.stringify(scenes) + ';',
    'var LIFF_SIGNUP22_HEROES = ' + JSON.stringify(heroes) + ';',
    'var LIFF_SIGNUP22_CLIENT = ' + JSON.stringify(client).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') + ';',
    presentation.trimEnd(),
    ''
  ].join('\n');
  return { block, catalogBlock, client, presentation, privateCatalog, scenes, heroes, assetReceipt };
}

export function compose(baseline, block, catalogBlock, { checkSha = true } = {}) {
  if (checkSha && sha256(baseline) !== BASELINE_SHA256) throw Error('baseline sha256 mismatch: expected live 5a1b2c89 entry');
  if (baseline.split(ANCHOR).length !== 2) throw Error('anchor must occur exactly once');
  if (baseline.split(CATALOG_ANCHOR).length !== 2) throw Error('catalog anchor must occur exactly once');
  for (const name of ['publicLiffId', 'shellHeaders', 'authenticateSession', 'isPrivateSignupPackage', 'readKenjiPrivateSignupCatalog']) if (!new RegExp(`\\n(?:async )?function ${name}\\(`).test(baseline)) throw Error('helper missing in baseline: ' + name);
  for (const name of ['liffSignup22', 'LIFF_SIGNUP22', 'liffPrivateCatalog', 'LIFF_PRIVATE_CATALOG']) if (baseline.includes(name)) throw Error('name collision in baseline: ' + name);
  const insertions = [block + ANCHOR + DISPATCH, catalogBlock + CATALOG_ANCHOR + CATALOG_DISPATCH];
  const output = baseline.replace(ANCHOR, () => insertions[0]).replace(CATALOG_ANCHOR, () => insertions[1]);
  return { output, insertions };
}

export function invert(output, block, catalogBlock) {
  const pairs = [[block + ANCHOR + DISPATCH, ANCHOR], [catalogBlock + CATALOG_ANCHOR + CATALOG_DISPATCH, CATALOG_ANCHOR]];
  let text = output;
  for (const [insertion, anchor] of pairs) {
    if (text.split(insertion).length !== 2) throw Error('insertion must occur exactly once');
    text = text.replace(insertion, () => anchor);
  }
  return text;
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith('--') ? acc.concat([[v.slice(2), all[i + 1]]]) : acc), []));
  if (!args.baseline || !args.out) throw Error('usage: --baseline <entry.js> --out <file> [--receipt <file>]');
  const baseline = fs.readFileSync(args.baseline, 'utf8');
  const built = await buildPresentation();
  const { output, insertions } = compose(baseline, built.block, built.catalogBlock);
  const inverse = invert(output, built.block, built.catalogBlock);
  const insertion = insertions.join('');
  const receipt = {
    schema: 'mmd.liff-2027.production-rc.signup22.v1',
    scope: 'Signup, renewal and MY STATUS presentation port plus a read-only private catalog route. Payment OFF. No package, payment-intent or purchase calls.',
    worker: 'member-pages-worker',
    baseline_version: BASELINE_VERSION,
    module: 'model-console-live-entrypoint.js',
    before_sha256: sha256(baseline),
    after_sha256: sha256(output),
    inverse_sha256: sha256(inverse),
    inverse_matches_before: sha256(inverse) === sha256(baseline),
    before_bytes: Buffer.byteLength(baseline),
    after_bytes: Buffer.byteLength(output),
    insertion_bytes: Buffer.byteLength(insertion),
    insertion_sha256: sha256(insertion),
    insertions: [
      { anchor: 'head of handleLiffMemberShell (live /member/liff)', bytes: Buffer.byteLength(insertions[0]), sha256: sha256(insertions[0]) },
      { anchor: 'head of worker.fetch (live member route)', bytes: Buffer.byteLength(insertions[1]), sha256: sha256(insertions[1]) }
    ],
    entry_views: { signup: 'signup22', renew: 'renew22', status: 'status22' },
    new_route: 'GET /member/api/liff/private-membership/catalog (read-only; existing session, private signup rule and catalog reader)',
    endpoints_used: ['POST /member/api/liff/start', 'POST /member/api/liff/recovery', 'GET /member/api/liff/public-membership/catalog', 'GET /member/api/liff/private-membership/catalog', 'GET /member/api/liff/renewal/offer', 'GET /api/member/app/membership'],
    cdn_heroes: built.heroes,
    assets: built.assetReceipt,
    asset_total_bytes: built.assetReceipt.reduce((n, a) => n + a.bytes, 0)
  };
  if (!receipt.inverse_matches_before) throw Error('inverse check failed');
  fs.writeFileSync(args.out, output);
  if (args.receipt) fs.writeFileSync(args.receipt, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ before: receipt.before_sha256, after: receipt.after_sha256, inverse: receipt.inverse_sha256, inverse_matches_before: receipt.inverse_matches_before, insertion_bytes: receipt.insertion_bytes, asset_total_bytes: receipt.asset_total_bytes }, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main().catch((e) => { console.error(e.message); process.exit(1) });

// Apply only the status change to an already composed worker. Do not regenerate
// unrelated live signup/renewal logic, assets or the rest of the worker.
export function composeStatusRecovery22(source) {
  const marker = 'var LIFF_SIGNUP22_CLIENT = ';
  const dispatch = '  const params = liffSignup22Params(url2);';
  const call = "else if (MODE === 'status') await myStatus();";
  const start = source.indexOf(marker) + marker.length;
  const end = source.indexOf(';\n', start);
  if (source.split(marker).length !== 2 || source.split(dispatch).length !== 2 || end <= start ||
      source.includes('params.view === "account_recovery"')) throw Error('Unexpected Status22 wrapper');
  const client = JSON.parse(source.slice(start, end));
  const old = client.slice(client.indexOf('async function myStatus()'), client.indexOf('function recoverOnce()'));
  if (sha256(old) !== '45f6b006c95f57baf77fd8601b09371a7ee3f388360088f12e658d7adbcfb37c' || client.split(call).length !== 2 ||
      client.includes('function statusRecovery(')) throw Error('Unexpected Status22 client');
  const updated = fs.readFileSync(path.join(here, 'signup22-client.js'), 'utf8');
  const replacement = updated.slice(updated.indexOf('function statusRecovery('), updated.indexOf('function recoverOnce()'));
  if (!replacement.includes('async function myStatus(data)') || /<\/script/i.test(replacement)) throw Error('Invalid Status22 recovery code');
  const next = client.replace(old, () => replacement).replace(call, "else if (MODE === 'status') await myStatus(data);");
  const output = source.slice(0, start) + JSON.stringify(next) + source.slice(end);
  return output.replace(dispatch, dispatch + '\n  if (params.intent === "status" && params.view === "account_recovery") params.view = LIFF_SIGNUP22_ENTRIES.status;');
}
