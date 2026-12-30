import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { memberFlushReturnTarget, routeMemberFlushProfiles } from '../src/member-flush-profiles.js';
import { memberFlushProfileAssets } from '../src/artifacts/member-flush-profile-assets.mjs';
import { attachMemberFlushHomeEntry, attachProductionNextLvReturn, nextLvLiffTarget, routeProductionNextLv } from '../src/my-mmd-production-next-lv.js';
import { handleMemberFlushDiscovery, isMemberFlushDiscoveryRequest } from '../../member-pages-worker/src/member-flush-discovery.js';

const ROOT = '/my-mmd/profiles';
const API = '/member/api/liff/flush-profiles';
const MODEL = 'recModelFlush000001';
const OTHER = 'recModelFlush000002';
const RELEASE = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const MOUNT = '/my-mmd/_vfinal/' + RELEASE;
const OPTIONS = { enabled: true, assetBase: MOUNT };
const COOKIE = '__Host-mmd_liff_session=synthetic-member';
const hash = value => createHash('sha256').update(value).digest('hex');
const request = (path = ROOT, init = {}) => new Request('https://mmdbkk.com' + path,
  { headers: { cookie: COOKIE }, ...init });
const item = (scope = 'public') => ({ id: MODEL, name: 'Fixture <Name> "AB"',
  profile_url: ROOT + '/' + MODEL + '?scope=' + scope, image_url: API + '/' + MODEL + '/photo?scope=' + scope,
  first_visible_at: '2026-12-14T00:00:00.000Z' });
function fixture(payload, status = 200) {
  const calls = [];
  const env = { MEMBER_PAGES_WORKER: { fetch: async req => {
    calls.push(req);
    return Response.json(payload, { status });
  } } };
  return { env, calls, call: (path = ROOT, init) => routeMemberFlushProfiles(request(path, init), env, OPTIONS) };
}

test('missing or expired member session preserves only a validated same-host return through LINE', async () => {
  const target = ROOT + '/' + MODEL + '?scope=private&lang=en';
  const f = fixture({ ok: false }, 401);
  for (const init of [{ headers: {} }, undefined]) {
    const response = await f.call(target, init);
    assert.equal(response.status, 303);
    const verify = new URL(response.headers.get('location'), 'https://mmdbkk.com');
    assert.equal(verify.pathname, '/member/liff');
    assert.equal(verify.searchParams.get('intent'), 'status');
    assert.equal(verify.searchParams.get('return_to'), target);
    assert.deepEqual([...verify.searchParams.keys()], ['intent', 'return_to']);
  }
  assert.equal(f.calls.length, 1, 'no session cookie does not call the member data service');
  const env = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true', MY_MMD_VFINAL_PREVIEW_ORIGIN: { fetch() {} } };
  const callback = new Request('https://mmdbkk.com/member/liff?intent=status&return_to=' + encodeURIComponent(target));
  assert.equal(nextLvLiffTarget(callback, env, new URLSearchParams()), target);
  const original = '<script>const config = {"liffId":"2010862595-yT4DCEMc","entryPath":"/my-mmd/entry","preserved":"identity-check"};</script>';
  const attached = attachProductionNextLvReturn(original, target);
  assert.equal(attached, original.replace('"/my-mmd/entry"', JSON.stringify(target)));
  assert.equal(attachProductionNextLvReturn(original, 'https://outside.invalid/'), original);
  assert.equal(nextLvLiffTarget(new Request(callback.url + '&campaign=other'), env, new URLSearchParams()), '');
});

test('return validator rejects foreign, ambiguous, identity-bearing and non-profile paths', () => {
  assert.equal(memberFlushReturnTarget(ROOT), ROOT + '?scope=public&lang=th');
  assert.equal(memberFlushReturnTarget(ROOT + '/' + MODEL + '?lang=zh&scope=private'), ROOT + '/' + MODEL + '?scope=private&lang=zh');
  for (const value of [
    'https://mmdbkk.com' + ROOT, '//outside.invalid' + ROOT, ROOT + '-other', ROOT + '/not-a-record',
    ROOT + '?scope=public&scope=private', ROOT + '?scope=vip', ROOT + '?lang=xx',
    ROOT + '?member_id=other', ROOT + '?return_to=//outside.invalid', ROOT + '#other', ROOT + '\\other',
    ROOT + '/' + MODEL + '/photo', ROOT + '/%2f' + MODEL,
  ]) assert.equal(memberFlushReturnTarget(value), '', value);
});

test('canonical same-ID/scope list and detail reuse the 2027 presentation without owner fields or mock actions', async () => {
  for (const scope of ['public', 'private']) {
    const profile = { ...item(scope), height_cm: 184, weight_kg: 74, private_note: 'OWNER-SENSITIVE',
      line_user_id: 'OWNER-IDENTITY', private_original_key: 'private-model-media/OWNER-OBJECT',
      media: [{ k: 'OWNER-GALLERY' }], privateMedia: [{ k: 'OWNER-PRIVATE' }], hasPrivate: true,
      reviews: { average: 5, count: 999, summary: { th: 'MOCK-REVIEW' } }, tier: 'OWNER-TIER' };
    const list = fixture({ ok: true, scope, items: [profile] });
    const response = await list.call(ROOT + '?scope=' + scope + '&lang=en');
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /data-mmd-app="2027"/);
    assert.match(html, /data-curated-flush-photo="recModelFlush000001"/);
    assert.ok(html.includes(API + '/' + MODEL + '/photo?scope=' + scope));
    assert.ok(html.includes(ROOT + '/' + MODEL + '?scope=' + scope + '&amp;lang=en'));
    assert.ok(html.includes(MOUNT + '/brand/' + (scope === 'private' ? 'sigil' : 'mmd') + '-2027.webp'));
    assert.doesNotMatch(html, /Fixture <Name>|OWNER-|MOCK-REVIEW|LOCAL PREVIEW|Mock data|ข้อมูลจำลอง/);
    const detail = fixture({ ok: true, scope, item: profile });
    const detailResponse = await detail.call(ROOT + '/' + MODEL + '?scope=' + scope + '&lang=en');
    const detailHtml = await detailResponse.text();
    assert.equal(detailResponse.status, 200);
    assert.match(detailHtml, /data-mmd-app="2027"/);
    assert.match(detailHtml, /184 cm/);
    assert.match(detailHtml, /74 kg/);
    assert.match(detailHtml, /Fixture &lt;Name&gt;/);
    assert.doesNotMatch(detailHtml, /OWNER-|MOCK-REVIEW|data-open-cart|add-cart|LOCAL PREVIEW|Mock data|model-profile\.js/);
    const csp = detailResponse.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /script-src 'self'/);
    assert.match(csp, /connect-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /unsafe-eval|https:/);
  }
});

test('member service requests stay on the incoming host with cookies, never forward browser authority', async () => {
  const f = fixture({ ok: true, scope: 'public', items: [] });
  const req = new Request('https://www.mmdbkk.com' + ROOT + '?scope=public&lang=zh', { headers: {
    cookie: COOKIE, origin: 'https://www.mmdbkk.com', 'sec-fetch-site': 'same-origin',
    authorization: 'Bearer browser-must-not-forward', 'x-mmd-member-id': 'other-member', 'x-confirm-key': 'not-authority',
  } });
  assert.equal((await routeMemberFlushProfiles(req, f.env, OPTIONS)).status, 200);
  const outgoing = f.calls[0], url = new URL(outgoing.url);
  assert.equal(url.origin, 'https://www.mmdbkk.com');
  assert.equal(url.pathname, API);
  assert.equal(url.search, '?scope=public');
  assert.equal(outgoing.method, 'GET');
  assert.equal(outgoing.redirect, 'manual');
  assert.equal(outgoing.headers.get('cookie'), COOKIE);
  assert.equal(outgoing.headers.get('origin'), url.origin);
  assert.equal(outgoing.headers.get('authorization'), null);
  assert.equal(outgoing.headers.get('x-mmd-member-id'), null);
  assert.equal(outgoing.headers.get('x-confirm-key'), null);
});

test('cross-ID, cross-scope, external or malformed service output cannot become clickable profiles or images', async () => {
  const variants = [
    { ...item(), image_url: API + '/' + OTHER + '/photo?scope=public' },
    { ...item(), profile_url: ROOT + '/' + OTHER + '?scope=public' },
    { ...item(), image_url: API + '/' + MODEL + '/photo?scope=private' },
    { ...item(), profile_url: 'https://outside.invalid/' + MODEL },
    { ...item(), image_url: 'javascript:alert(1)' },
    { ...item(), name: 'bad\u0000name' },
  ];
  for (const bad of variants) {
    const f = fixture({ ok: true, scope: 'public', items: [bad] });
    const response = await f.call();
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /data-curated-flush-photo=|javascript:|outside\.invalid/);
  }
  for (const payload of [
    { ok: true, scope: 'private', items: [] }, { ok: true, scope: 'public', items: [item(), item()] },
    { ok: true, scope: 'public', items: Array.from({ length: 10 }, item) },
    { ok: true, scope: 'public', items: null },
  ]) assert.equal((await fixture(payload).call()).status, 503);
  const wrongDetail = fixture({ ok: true, scope: 'public', item: { ...item(), id: OTHER } });
  assert.equal((await wrongDetail.call(ROOT + '/' + MODEL)).status, 503);
});

test('empty approved list, pending binding, denial and dependency errors stay distinct', async () => {
  const empty = await fixture({ ok: true, scope: 'public', items: [] }).call();
  assert.equal(empty.status, 200);
  const emptyHtml = await empty.text();
  assert.match(emptyHtml, /ยังไม่มีรายการที่แสดงได้/);
  assert.doesNotMatch(emptyHtml, /ยังเชื่อมต่อไม่ได้|data-curated-flush-dialog|data-curated-flush-photo/);
  for (const [status, message] of [[403, 'ยังเปิดรายการนี้ไม่ได้'], [404, 'รายการนี้ยังไม่พร้อมแสดง'],
    [409, 'กำลังตรวจสอบการเชื่อมบัญชี'], [503, 'ยังเชื่อมต่อไม่ได้']]) {
    const response = await fixture({ ok: false }, status).call();
    assert.equal(response.status, status);
    const html = await response.text();
    assert.ok(html.includes(message));
    assert.doesNotMatch(html, /ยังไม่มีรายการที่แสดงได้|data-curated-flush-photo=/);
  }
  const f = fixture({});
  f.env.MEMBER_PAGES_WORKER.fetch = async () => { throw Error('fixture outage'); };
  assert.equal((await f.call()).status, 503);
  f.env.MEMBER_PAGES_WORKER.fetch = async () => new Response('<html>unexpected upstream</html>', { headers: { 'content-type': 'text/html' } });
  assert.equal((await f.call()).status, 503);
});

test('old discovery/profile/photo URLs redirect only to the same validated Model and scope', async () => {
  const f = fixture({});
  const valid = [
    ['/my-mmd/home?view=discovery', ROOT + '?scope=public&lang=th'],
    ['/my-mmd/?model_profile=' + MODEL + '&lang=en&scope=private', ROOT + '/' + MODEL + '?scope=private&lang=en'],
    ['/my-mmd/home?view=profile&model=' + MODEL, ROOT + '/' + MODEL + '?scope=public&lang=th'],
    ['/my-mmd/home?view=discovery&new_model_photo=' + MODEL + '&variant=thumbnail&scope=private', API + '/' + MODEL + '/photo?scope=private'],
  ];
  for (const [path, target] of valid) {
    const response = await f.call(path);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), target);
  }
  for (const path of [
    '/my-mmd/home?view=discovery&model=' + MODEL,
    '/my-mmd/?model_profile=' + MODEL + '&model=' + OTHER,
    '/my-mmd/home?view=discovery&new_model_photo=' + MODEL + '&variant=original',
    '/my-mmd/home?view=discovery&scope=public&scope=private',
    '/my-mmd/home?view=discovery&member_id=other',
  ]) assert.equal((await f.call(path)).status, 400);
  assert.equal(f.call('/my-mmd/?view=profile'), null, 'ordinary member account profile is not a model profile alias');
  assert.equal(f.call('/my-mmd/home?view=discovery&session_id=existing-booking'), null);
  assert.equal(f.calls.length, 0);
});

test('existing profile CSS/font bytes are exact and HEAD returns no member data', async () => {
  const f = fixture({ ok: true, scope: 'public', items: [item()] });
  assert.deepEqual(Object.keys(memberFlushProfileAssets).sort(), ['assets/manrope-latin.woff2', 'assets/noto-thai-thai.woff2', 'layout.css', 'model-profile.css']);
  for (const [path, asset] of Object.entries(memberFlushProfileAssets)) {
    const source = await readFile(new URL('../../r5/vfinal/' + path, import.meta.url));
    const response = await f.call(ROOT + '/' + path, { headers: {} });
    const actual = new Uint8Array(await response.arrayBuffer());
    assert.equal(response.status, 200);
    assert.equal(hash(actual), hash(source));
    assert.equal(hash(actual), asset.sha256);
    assert.equal(response.headers.get('content-type'), asset.contentType);
    const head = await f.call(ROOT + '/' + path, { method: 'HEAD', headers: {} });
    assert.equal((await head.arrayBuffer()).byteLength, 0);
    assert.equal(head.headers.get('content-type'), asset.contentType);
    assert.equal((await f.call(ROOT + '/' + path + '?token=unexpected')).status, 404);
  }
  assert.equal(f.calls.length, 0, 'public presentation assets never query member data');
  const head = await f.call(ROOT, { method: 'HEAD', headers: { cookie: COOKIE } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(head.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await f.call(ROOT, { method: 'POST' })).status, 405);
  assert.equal((await f.call(ROOT, { headers: { origin: 'https://outside.invalid' } })).status, 403);
});

test('Production Next LV dispatch mounts profiles and injects only mutable Home HTML, leaving pinned assets exact', async () => {
  const html = '<!doctype html><html data-mmd-app="2027"><body><main>existing Home</main></body></html>';
  const assetBytes = new Uint8Array([1, 4, 9, 16, 25]);
  const originRequests = [], dataRequests = [];
  const env = { MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true', MY_MMD_VFINAL_PREVIEW_RELEASE: RELEASE,
    MEMBER_PAGES_WORKER: { fetch: async req => { dataRequests.push(req); return Response.json({ ok: true, scope: 'public', items: [] }); } },
    MY_MMD_VFINAL_PREVIEW_ORIGIN: { fetch: async req => {
      originRequests.push(req);
      const page = ['/', '/membership'].includes(new URL(req.url).pathname);
      return new Response(req.method === 'HEAD' ? null : page ? html : assetBytes, { headers: {
        'content-type': page ? 'text/html; charset=utf-8' : 'application/octet-stream',
        'x-mmd-next-lv-release': RELEASE, 'set-cookie': 'origin-must-not-set=this',
      } });
    } },
  };
  const profiles = await routeProductionNextLv(request(ROOT), env);
  assert.equal(profiles.status, 200);
  assert.equal(dataRequests.length, 1);
  assert.equal(originRequests.length, 0);
  const home = await routeProductionNextLv(request(MOUNT + '/_home?view=home'), env);
  const homeHtml = await home.text();
  const ownedJobAssets = [
    '<link rel="stylesheet" href="/my-mmd/_owned-job-lv3.css">',
    '<script id="mmd-owned-job-view" src="/my-mmd/_owned-job-view.js" defer></script>',
    '<script id="mmd-owned-job-link" src="/my-mmd/_owned-job-link.js" defer></script>',
    '<script id="mmd-owned-job-lv3" src="/my-mmd/_owned-job-lv3.js" defer></script>',
  ];
  assert.equal(homeHtml, attachMemberFlushHomeEntry(html).replace('</body>', ownedJobAssets.join('') + '</body>'));
  let unmodifiedHome = homeHtml;
  for (const asset of ownedJobAssets) {
    assert.equal(homeHtml.split(asset).length - 1, 1, 'each owned-job overlay asset is injected exactly once');
    unmodifiedHome = unmodifiedHome.replace(asset, '');
  }
  assert.equal(unmodifiedHome.replace('<script id="mmd-member-flush-entry" src="/my-mmd/profiles/entry.js" defer></script>', ''), html);
  assert.equal((homeHtml.match(/id="mmd-member-flush-entry"/g) || []).length, 1);
  assert.equal(attachMemberFlushHomeEntry(homeHtml), homeHtml);
  assert.equal(attachMemberFlushHomeEntry(html + '</body>'), html + '</body>');
  const membership = await routeProductionNextLv(request(MOUNT + '/_membership'), env);
  assert.equal(await membership.text(), html);
  const asset = await routeProductionNextLv(request(MOUNT + '/bridge.js'), env);
  assert.deepEqual(new Uint8Array(await asset.arrayBuffer()), assetBytes);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal(asset.headers.get('x-mmd-next-lv-release'), RELEASE);
  assert.equal(asset.headers.get('set-cookie'), null);
  const head = await routeProductionNextLv(request(MOUNT + '/_home', { method: 'HEAD', headers: { cookie: COOKIE } }), env);
  assert.equal(await head.text(), '');
  for (const req of originRequests) {
    assert.equal(req.headers.get('cookie'), null);
    assert.equal(req.headers.get('authorization'), null);
    assert.equal(new URL(req.url).search, '');
  }
  assert.equal((await routeProductionNextLv(request(ROOT), { ...env, MY_MMD_VFINAL_PREVIEW_RELEASE: 'wrong-release' })).status, 503);
});

test('both maintained and actual Wrangler entry lazily dispatch Flush before legacy handlers', async () => {
  const wrangler = await readFile(new URL('../../member-pages-worker/wrangler.toml', import.meta.url), 'utf8');
  assert.match(wrangler, /^main\s*=\s*"src\/model-console-live-entrypoint\.js"/m);
  const matcher = await readFile(new URL('../../member-pages-worker/src/member-flush-discovery-route.js', import.meta.url), 'utf8');
  assert.doesNotMatch(matcher, /^\s*import\b|\bfrom\s*['"]/m, 'route matching must not load the reader or policy graph');
  for (const [file, later] of [['model-console-live-entrypoint.js', 'const renewal=await directRenewal'],
    ['runtime-index.js', 'request = normalizeCareBackWebViewOrigin']]) {
    const source = await readFile(new URL('../../member-pages-worker/src/' + file, import.meta.url), 'utf8');
    assert.match(source, /from\s*['"]\.\/member-flush-discovery-route\.js['"]/);
    assert.doesNotMatch(source, /^import\s[^;]*from\s*['"]\.\/member-flush-discovery\.js['"]/m);
    const guard = /if\s*\(isMemberFlushDiscoveryRequest\(request\)\)\s*\{\s*const\s*\{\s*handleMemberFlushDiscovery\s*\}\s*=\s*await import\(['"]\.\/member-flush-discovery\.js['"]\);\s*return\s+handleMemberFlushDiscovery\(request,\s*env(?:,\s*\{[^}]*\})?\);\s*\}/.exec(source);
    assert.ok(guard, file + ' must dispatch the new route');
    assert.ok(source.indexOf(guard[0]) < source.indexOf(later), file + ' must run before legacy resolution');
    const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
    const runGuard = new AsyncFunction('request', 'env', 'isMemberFlushDiscoveryRequest', 'loadReader',
      'readMemberAppSession', 'readEntitlementSnapshot',
      guard[0].replace(/import\(['"]\.\/member-flush-discovery\.js['"]\)/, 'loadReader()') + '; return null;');
    let loads = 0;
    const loadReader = async () => { loads++; return { handleMemberFlushDiscovery }; };
    assert.equal(await runGuard(request('/other'), {}, isMemberFlushDiscoveryRequest, loadReader), null);
    assert.equal(loads, 0, 'unrelated routes do not load the reader');
    const response = await runGuard(request(API, { method: 'POST' }), {}, isMemberFlushDiscoveryRequest, loadReader);
    assert.equal(response.status, 405, 'actual captured dispatch reaches the real read-only handler');
    assert.equal(loads, 1, 'the matching route loads the real handler');
  }
});
