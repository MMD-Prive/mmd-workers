import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildPresentation, compose, invert, ANCHOR, DISPATCH, ASSET_NAMES } from './compose-signup22.mjs';

const built = await buildPresentation();
const shellHeaders = (extra = {}) => ({ 'cache-control': 'no-store, no-cache, must-revalidate, max-age=0', 'x-content-type-options': 'nosniff', ...extra });
const publicLiffId = (env) => String(env.LIFF_ID || '');
const { liffSignup22Dispatch } = Function('shellHeaders', 'publicLiffId', built.block + '\nreturn { liffSignup22Dispatch };')(shellHeaders, publicLiffId);
const env = { LIFF_ID: '1234567890-TESTLIFF' };
const get = (q, method = 'GET') => liffSignup22Dispatch(new Request('https://mmdbkk.com/member/liff' + q, { method }), env);
const FORBIDDEN = ['payment-intent', 'public-membership/purchase', '/member/api/liff/package', '/pay/checkout', '/sigil/pay', 'renewal/purchase', '/qa/', 'kenji-membership', 'simulation', 'production_write', 'my-mmd', 'mymmd'];

test('injected code and client reference only start and the public catalog', () => {
  for (const text of [built.presentation, built.client]) for (const word of FORBIDDEN) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word);
  const endpoints = new Set([...built.presentation.matchAll(/"(\/(?:member\/)?api\/[^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...endpoints].sort(), ['/member/api/liff/public-membership/catalog', '/member/api/liff/start']);
  assert.ok(!/\bQA\b/.test(built.client), 'no QA copy in the Production client');
});

test('asset subset is the signup scope only, not the whole assets22 bundle', () => {
  assert.deepEqual(built.assetReceipt.map((a) => a.name), ASSET_NAMES);
  assert.ok(built.assetReceipt.every((a) => !/payment|promptpay|bank|card|proof|review|checkout|expired|confirmed/.test(a.name)));
  assert.deepEqual(Object.keys(built.heroes).sort(), ['02-public', '03-private', '04-public']);
  for (const src of Object.values(built.heroes)) assert.match(src, /^https:\/\/cdn\.prod\.website-files\.com\//);
});

test('dispatch only claims the signup22 entry and its own assets; Production keeps everything else', () => {
  for (const q of ['', '?intent=signup&view=signup', '?intent=signup', '?intent=status&view=overview', '?intent=renew', '?view=signup22']) assert.equal(get(q), null, q);
  assert.equal(get('?intent=signup&view=signup22', 'POST'), null);
});

test('signup22 page renders with a nonce CSP and the v316 markup', async () => {
  const r = get('?intent=signup&view=signup22');
  assert.equal(r.status, 200);
  const html = await r.text();
  const nonce = r.headers.get('content-security-policy').match(/'nonce-([a-f0-9]{32})'/)[1];
  assert.equal([...html.matchAll(/<script nonce="([a-f0-9]+)">/g)].filter((m) => m[1] === nonce).length, 2);
  assert.match(html, /<main class="phone-screen" data-mmd-app="2027" data-mode="signup" data-world="public"/);
  assert.equal(r.headers.get('cache-control'), 'no-store, no-cache, must-revalidate, max-age=0');
  const viaState = get('?liff.state=' + encodeURIComponent('?intent=signup&view=signup22'));
  assert.equal(viaState.status, 200);
  assert.equal((await get('?intent=signup&view=signup22', 'HEAD').text()), '');
});

test('assets are served from the Production handler with immutable caching', async () => {
  const css = get('?signup22_asset=style.css');
  assert.equal(css.status, 200);
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
  assert.match(await css.text(), /url\("\/member\/liff\?signup22_asset=assets%2Ffonts%2Fline-seed-th-regular\.woff2"\)/);
  const hero = get('?signup22_asset=' + encodeURIComponent('assets/hero/public-welcome.webp'));
  assert.equal(hero.headers.get('content-type'), 'image/webp');
  assert.equal(hero.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.equal((await hero.arrayBuffer()).byteLength, built.assetReceipt.find((a) => a.name === 'assets/hero/public-welcome.webp').bytes);
  assert.equal(get('?signup22_asset=assets%2Fhero%2Fpublic-checkout.webp').status, 404);
  assert.equal(get('?signup22_asset=..%2Fsecret').status, 404);
});

test('compose inserts one block at the shell handler and inverse restores the baseline', () => {
  const fake = 'x\nfunction publicLiffId(env) {}\nfunction shellHeaders(extra = {}) {}\n' + ANCHOR + '  return 1;\n}\n';
  assert.throws(() => compose(fake, built.block), /baseline sha256 mismatch/);
  const insertion = built.block + ANCHOR + DISPATCH;
  const output = fake.replace(ANCHOR, () => insertion);
  assert.equal(invert(output, built.block), fake);
});

// ---- client flow (jsdom) ----
async function client({ catalog = { ok: true, packages: [{ package_code: 'mmd_member', label: 'MMD Member', amount_thb: 690, duration_days: 365 }] }, start = { status: 200, body: { ok: true, data: { member_resolved: false } } }, loggedIn = true, inClient = true, storage = {}, url = 'https://mmdbkk.com/member/liff?intent=signup&view=signup22' } = {}) {
  const html = await get('?intent=signup&view=signup22').text();
  const calls = [], liffCalls = [], navigations = [];
  const startResponses = Array.isArray(start) ? [...start] : null;
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/navigation/i.test(e.message)) throw e; });
  const dom = new JSDOM(html, {
    url, runScripts: 'dangerously', virtualConsole: vc,
    beforeParse(window) {
      for (const [k, v] of Object.entries(storage)) window.sessionStorage.setItem(k, v);
      window.liff = {
        init: async (o) => { liffCalls.push(['init', o.liffId]) },
        isLoggedIn: () => loggedIn, isInClient: () => inClient,
        getIDToken: () => 'id-token-1',
        login: (o) => liffCalls.push(['login', o.redirectUri]), logout: () => liffCalls.push(['logout'])
      };
      window.fetch = async (input, init = {}) => {
        const u = String(input); calls.push([init.method || 'GET', u, init.body ? JSON.parse(init.body) : null]);
        if (u === '/member/api/liff/public-membership/catalog') return catalog instanceof Error ? Promise.reject(catalog) : new Response(JSON.stringify(catalog), { status: catalog.ok ? 200 : 503 });
        if (u === '/member/api/liff/start') { const s = startResponses ? startResponses.shift() : start; return new Response(JSON.stringify(s.body), { status: s.status }) }
        return new Response('{}', { status: 599 });
      };
    }
  });
  const { window } = dom;
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)) };
  await settle();
  const $ = (s) => window.document.querySelector(s);
  const buttons = () => [...window.document.querySelectorAll('#signup-plans button')].map((b) => b.textContent);
  const click = async (text) => { const b = [...window.document.querySelectorAll('#signup-plans button')].find((x) => x.textContent === text); assert.ok(b, 'button ' + text + ' in ' + buttons()); b.click(); await settle() };
  return { window, $, calls, liffCalls, navigations, buttons, click, settle, step: () => Number($('main').dataset.step), world: () => $('main').dataset.world };
}
const assertNoPayment = (calls) => { for (const [, u] of calls) assert.ok(['/member/api/liff/start', '/member/api/liff/public-membership/catalog'].includes(u), u) };

test('public signup: v316 scene 2 with the Production price, LINE verify, scene 5 with payment off', async () => {
  const c = await client();
  assert.equal(c.step(), 2);
  assert.match(c.$('#signup-plans').textContent, /MMD Member.*สมัครใหม่ · 1 ปี.*฿690/);
  assert.equal(c.$('#art .hero img').src, built.heroes['02-public']);
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5);
  assert.equal(c.$('#signup-status').textContent, 'ยืนยันบัญชี LINE แล้วครับ');
  assert.match(c.$('#signup-plans').textContent, /฿690/);
  assert.match(c.$('#signup-plans').textContent, /ระบบชำระเงินในหน้านี้ยังปิดอยู่/);
  assert.deepEqual(c.calls.find((x) => x[1] === '/member/api/liff/start'), ['POST', '/member/api/liff/start', { id_token: 'id-token-1', liff_intent: 'signup' }]);
  assert.ok(c.$('#art .hero img').src.includes('signup22_asset=assets%2Fhero%2Fpublic-welcome.webp'));
  assertNoPayment(c.calls);
});

test('existing member is sent to the existing Production status view', async () => {
  const c = await client({ start: { status: 200, body: { ok: true, data: { member_resolved: true } } } });
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5);
  assert.deepEqual(c.buttons(), ['ดูสถานะสมาชิก', 'กลับหน้าหลัก']);
  assertNoPayment(c.calls);
});

test('SĪGIL private signup stays in the private world without MMD copy or prices', async () => {
  const c = await client();
  await c.click('SĪGIL Private Membership');
  assert.equal(c.step(), 3);
  assert.equal(c.world(), 'private');
  assert.equal(c.$('#art .hero img').src, built.heroes['03-private']);
  const check = () => {
    assert.equal(c.window.document.title, 'SĪGIL · Membership');
    const text = c.$('main').textContent + [...c.window.document.querySelectorAll('main img')].map((i) => i.alt).join(' ');
    for (const word of ['MMD', 'ทีมงาน', 'เปอร์']) assert.ok(!text.includes(word), word + ' in ' + text);
    assert.ok(!/฿/.test(c.$('#signup-plans').textContent));
  };
  check();
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5);
  assert.equal(c.world(), 'private');
  assert.match(c.$('#signup-plans').textContent, /Standard · 1 ปี/);
  check();
  assertNoPayment(c.calls);
});

test('outside LINE shows recovery with the LINE entry, inside LINE starts LINE login', async () => {
  const out = await client({ loggedIn: false, inClient: false });
  await out.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(out.step(), 6);
  assert.ok(out.buttons().includes('เปิดใน LINE'));
  const inside = await client({ loggedIn: false, inClient: true });
  await inside.click('ยืนยัน LINE ก่อนสมัคร');
  assert.deepEqual(inside.liffCalls.at(-1), ['login', 'https://mmdbkk.com/member/liff?intent=signup&view=signup22']);
  assert.ok(!inside.calls.some((x) => x[1] === '/member/api/liff/start'));
});

test('returning from LINE login with a saved selection verifies straight away', async () => {
  const c = await client({ storage: { 'mmd-signup22-selection': 'premium' } });
  assert.equal(c.step(), 5);
  assert.equal(c.world(), 'private');
  assert.match(c.$('#signup-plans').textContent, /Premium · 2 ปี/);
});

test('rejected token gets one fresh LINE login per tab, then recovery scene 6', async () => {
  const c = await client({ start: { status: 401, body: { ok: false, error: { code: 'ID_TOKEN_EXPIRED' } } } });
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.deepEqual(c.liffCalls.filter((x) => x[0] !== 'init').map((x) => x[0]), ['logout', 'login']);
  const again = await client({ start: { status: 401, body: { ok: false } }, storage: { 'mmd-signup22-recovery': '1' } });
  await again.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(again.step(), 6);
  assert.ok(!again.liffCalls.some((x) => x[0] === 'login'));
});

test('start or catalog outage shows scene 22 and never falls back to payment', async () => {
  const down = await client({ start: { status: 503, body: { ok: false } } });
  await down.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(down.step(), 22);
  assert.ok(down.$('#art .hero img').src.includes('public-unavailable.webp'));
  const noCatalog = await client({ catalog: { ok: false } });
  assert.equal(noCatalog.step(), 22);
  assert.deepEqual(noCatalog.buttons(), ['ลองอีกครั้ง']);
  const bad = await client({ catalog: { ok: true, packages: [{ package_code: 'mmd_member', amount_thb: '690', duration_days: 365 }] } });
  assert.equal(bad.step(), 22);
  assertNoPayment([...down.calls, ...noCatalog.calls, ...bad.calls]);
});

test('a CDN hero that fails to load falls back to its v316 hero', async () => {
  const c = await client();
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  await c.click('กลับไปเลือกแพ็กเกจ');
  const img = c.$('#art .hero img');
  assert.equal(img.src, built.heroes['02-public']);
  img.dispatchEvent(new c.window.Event('error'));
  assert.ok(img.src.includes('public-host.webp'));
});
