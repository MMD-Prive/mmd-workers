import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { composeMemberFlushGateway, MEMBER_FLUSH_GATEWAY_BASELINES } from './gateway-compose.mjs';
import { memberFlushReturnTarget, routeMemberFlushProfiles } from '../../member-dashboard-chat-worker/src/member-flush-profiles.js';
import { attachMemberFlushHomeEntry } from '../../member-dashboard-chat-worker/src/my-mmd-production-next-lv.js';

const baseline = Object.fromEntries(await Promise.all(Object.keys(MEMBER_FLUSH_GATEWAY_BASELINES).map(async name =>
  [name, await readFile(new URL('baseline/' + name, import.meta.url), 'utf8')])));
const changed = composeMemberFlushGateway(baseline);
const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const mount = '/my-mmd/_vfinal/' + release;
const cookie = '__Host-mmd_liff_session=synthetic-session';
const wish = 'mmd_care_back_wish_link=synthetic-stale';
const request = (path, options = {}) => new Request('https://mmdbkk.com' + path, options);
function evaluate(source, names, extra = {}) {
  const executable = source.replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^export (?=(?:async )?function|const)/gm, '');
  return vm.runInNewContext(executable + '\n;({' + names.join(',') + '})', {
    Request, Response, URL, URLSearchParams, Headers, Uint8Array, console,
    crypto: { randomUUID: () => '11111111-2222-3333-4444-555555555555' },
    memberFlushReturnTarget, routeMemberFlushProfiles, attachMemberFlushHomeEntry,
    localeCss: '/* existing locale boundary */', localeScript: () => '/* existing locale boundary */',
    ...extra,
  });
}
const selectorNames = ['isMyMmdHomeLiffRequest', 'MY_MMD_ENTRY_PATH', 'LIFF_HOME_PRESENTATION'];
const oldSelector = evaluate(baseline['my-mmd-home-return.mjs'], selectorNames);
const selector = evaluate(changed['my-mmd-home-return.mjs'], [...selectorNames, 'myMmdProfileReturnTarget']);
const gatewayNames = ['routeProductionNextLv', 'nextLvLiffTarget', 'attachProductionNextLvReturn'];
const oldGateway = evaluate(baseline['my-mmd-production-next-lv.js'], gatewayNames);
const gateway = evaluate(changed['my-mmd-production-next-lv.js'], gatewayNames, selector);
const profile = '/my-mmd/profiles?scope=public&lang=en';
const detail = '/my-mmd/profiles/recAAAAAAAAAAAAAA?scope=private&lang=zh';
const login = target => '/member/liff?intent=status&return_to=' + encodeURIComponent(target);
const nestedLogin = target => '/member/liff?' + new URLSearchParams({ 'liff.state': '?intent=status&return_to=' + encodeURIComponent(target) });
const enabled = (fetch = async () => new Response('unused')) => ({
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'true', MY_MMD_VFINAL_PREVIEW_RELEASE: release,
  MY_MMD_VFINAL_PREVIEW_ORIGIN: { fetch },
});

test('composition pins all four live modules, rejects drift/reapplication, and leaves wrapper/client unchanged', () => {
  assert.deepEqual(Object.keys(changed).sort(), ['liff-home-return-shell.mjs', 'my-mmd-home-return.mjs', 'my-mmd-production-next-lv.js']);
  assert.deepEqual(composeMemberFlushGateway(baseline), changed);
  for (const name of Object.keys(baseline)) {
    assert.throws(() => composeMemberFlushGateway({ ...baseline, [name]: baseline[name] + '\n' }), /baseline SHA mismatch/);
    const incomplete = { ...baseline }; delete incomplete[name];
    assert.throws(() => composeMemberFlushGateway(incomplete), /baseline SHA mismatch/);
  }
  assert.throws(() => composeMemberFlushGateway({ ...baseline, ...changed }), /baseline SHA mismatch/);
  const client = source => source.slice(source.indexOf('const client = String.raw`'), source.indexOf('export function renderLiffHomeReturnShell'));
  assert.equal(client(changed['liff-home-return-shell.mjs']), client(baseline['liff-home-return-shell.mjs']));
  assert.match(baseline['member-home.mjs'], /renderLiffHomeReturnShell\(request, finalHome\)/);
  assert.ok(changed['my-mmd-production-next-lv.js'].includes(baseline['my-mmd-production-next-lv.js'].slice(0, baseline['my-mmd-production-next-lv.js'].indexOf('const HOSTS'))));
});

test('valid direct and primary/secondary LINE returns retain exact approved profile destination', () => {
  for (const target of [profile, detail]) {
    for (const path of [login(target), nestedLogin(target)]) {
      for (const headers of [{}, { cookie: wish }]) {
        const req = request(path, { headers });
        assert.equal(selector.isMyMmdHomeLiffRequest(req, true), true, path);
        assert.equal(selector.myMmdProfileReturnTarget(req, true), target);
        assert.equal(selector.isMyMmdHomeLiffRequest(req, false), false);
        assert.equal(selector.myMmdProfileReturnTarget(req, false), '');
      }
      const callback = new URL('https://mmdbkk.com' + path);
      const redirectUri = callback.href;
      callback.searchParams.set('code', 'synthetic-code');
      callback.searchParams.set('state', 'synthetic-oauth-state');
      callback.searchParams.set('liffRedirectUri', redirectUri);
      const req = new Request(callback);
      assert.equal(selector.isMyMmdHomeLiffRequest(req, true), true, callback.href);
      assert.equal(selector.myMmdProfileReturnTarget(req, true), target);
    }
    assert.equal(gateway.nextLvLiffTarget(request(login(target)), enabled(), new URLSearchParams()), target);
  }
});

test('ambiguous selectors, unsafe destinations and unrelated auth/payment/campaign routes stay rejected', () => {
  const invalidTargets = ['https://evil.invalid/my-mmd/profiles', '//evil.invalid/my-mmd/profiles',
    '/my-mmd/profiles?scope=private&scope=public', '/my-mmd/profiles?scope=staff',
    '/my-mmd/profiles?scope=public&grant=private', '/my-mmd/profiles#skip', '/my-mmd/profiles/recshort'];
  for (const target of invalidTargets) {
    const req = request(login(target));
    assert.equal(selector.isMyMmdHomeLiffRequest(req, true), false, target);
    assert.equal(selector.myMmdProfileReturnTarget(req, true), '');
    assert.equal(gateway.nextLvLiffTarget(req, enabled(), new URLSearchParams()), '');
  }
  for (const suffix of ['&return_to=' + encodeURIComponent(detail), '&intent=status', '&intent=payment',
    '&campaign=x', '&promo_code=x', '&session_id=x', '&grant=private', '&view=membership']) {
    const req = request(login(profile) + suffix);
    assert.equal(selector.isMyMmdHomeLiffRequest(req, true), false, suffix);
    assert.equal(selector.myMmdProfileReturnTarget(req, true), '');
    assert.equal(gateway.nextLvLiffTarget(req, enabled(), new URLSearchParams()), '');
  }
  const conflict = request(nestedLogin(profile) + '&return_to=' + encodeURIComponent(detail));
  assert.equal(selector.myMmdProfileReturnTarget(conflict, true), '');
  const badCallback = request(login(profile) + '&code=x&state=y&liffRedirectUri=' + encodeURIComponent('https://evil.invalid/member/liff'));
  assert.equal(selector.isMyMmdHomeLiffRequest(badCallback, true), false);
  for (const path of ['/member/liff?intent=status', '/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry',
    '/member/liff', '/member/liff?intent=payment', '/member/liff?code=x&state=y', '/member/liff?intent=status&campaign=x']) {
    for (const finalHome of [false, true]) for (const headers of [{}, { cookie: wish }]) {
      const req = request(path, { headers });
      assert.equal(selector.isMyMmdHomeLiffRequest(req, finalHome), oldSelector.isMyMmdHomeLiffRequest(req, finalHome), path);
    }
  }
});

test('shell changes only safe entryPath; existing Verify, artwork and expiry recovery HTML is preserved', async () => {
  const names = ['renderLiffHomeReturnShell'];
  const oldShell = evaluate(baseline['liff-home-return-shell.mjs'], names, oldSelector);
  const shell = evaluate(changed['liff-home-return-shell.mjs'], names, selector);
  const original = await oldShell.renderLiffHomeReturnShell(request('/member/liff?intent=status')).text();
  assert.equal(await shell.renderLiffHomeReturnShell(request('/member/liff?intent=status'), true).text(), original);
  assert.equal(await shell.renderLiffHomeReturnShell(request(login(profile)), false).text(), original);
  for (const target of [profile, detail]) {
    const html = await shell.renderLiffHomeReturnShell(request(nestedLogin(target)), true).text();
    const safeConfig = JSON.stringify(target);
    assert.equal(html, original.replace('"entryPath":"/my-mmd/entry"', '"entryPath":' + safeConfig));
    assert.equal(gateway.attachProductionNextLvReturn(original, target), html);
  }
  assert.equal(gateway.attachProductionNextLvReturn(original, 'https://evil.invalid/'), original);
});

test('profile bridge delegates own-account/booking; only current authenticated Home HTML receives external entry script', async () => {
  const calls = [];
  const fetch = async req => {
    const path = new URL(req.url).pathname; calls.push([path, req.method]);
    return new Response(path === '/static.js' ? 'const unchanged = true;' : '<!doctype html><html><body>original</body></html>', {
      headers: { 'x-mmd-next-lv-release': release, 'content-type': path === '/static.js' ? 'application/javascript' : 'text/html' },
    });
  };
  const env = enabled(fetch), headers = { cookie };
  for (const path of ['/my-mmd/?view=profile', '/my-mmd/?session_id=synthetic', '/my-mmd/?campaign=x', '/my-mmd/']) {
    const req = request(path, { headers: { cookie: cookie + '; ' + wish } });
    const before = await oldGateway.routeProductionNextLv(req, env), after = await gateway.routeProductionNextLv(req, env);
    assert.equal(after?.status, before?.status, path);
    assert.equal(after?.headers.get('location'), before?.headers.get('location'), path);
  }
  const anonymous = await gateway.routeProductionNextLv(request(profile), env);
  assert.equal(anonymous.status, 303);
  assert.equal(anonymous.headers.get('location'), login(profile));
  assert.equal(gateway.routeProductionNextLv(request('/unrelated'), env), null);
  assert.equal((await gateway.routeProductionNextLv(request(profile), { ...env, MY_MMD_PRODUCTION_NEXT_LV_ENABLED: 'false' })).status, 503);
  assert.equal((await gateway.routeProductionNextLv(request(profile, { method: 'POST' }), env)).status, 405);
  const home = await gateway.routeProductionNextLv(request(mount + '/_home', { headers }), env);
  assert.equal(await home.text(), '<!doctype html><html><body>original<script id="mmd-member-flush-entry" src="/my-mmd/profiles/entry.js" defer></script></body></html>');
  assert.equal(home.headers.get('cache-control'), 'private, no-store');
  for (const path of [mount + '/_membership', mount + '/static.js']) {
    const before = await oldGateway.routeProductionNextLv(request(path, { headers }), env);
    const after = await gateway.routeProductionNextLv(request(path, { headers }), env);
    assert.equal(await after.text(), await before.text());
    assert.equal(after.headers.get('cache-control'), before.headers.get('cache-control'));
  }
  const head = await gateway.routeProductionNextLv(request(mount + '/_home', { headers, method: 'HEAD' }), env);
  assert.equal(await head.text(), '');
  const unauthed = await gateway.routeProductionNextLv(request(mount + '/_home'), env);
  assert.equal(unauthed.status, 303);
  assert.equal(unauthed.headers.get('location'), '/member/liff?intent=status');
  const wrongRelease = await gateway.routeProductionNextLv(request(mount + '/_home', { headers }), enabled(async () => new Response('<body>x</body>', {
    headers: { 'x-mmd-next-lv-release': 'unknown', 'content-type': 'text/html' },
  })));
  assert.equal(wrongRelease.status, 503);
  assert.ok(calls.length > 0);
});
