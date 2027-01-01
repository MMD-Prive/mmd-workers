import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { composeStatusRecovery22, buildPresentation, compose, invert, ANCHOR, DISPATCH, CATALOG_ANCHOR, CATALOG_DISPATCH, ASSET_NAMES, LOCAL_ASSETS } from './compose-signup22.mjs';

const built = await buildPresentation();
const shellHeaders = (extra = {}) => ({ 'cache-control': 'no-store, no-cache, must-revalidate, max-age=0', 'x-content-type-options': 'nosniff', ...extra });
const publicLiffId = (env) => String(env.LIFF_ID || '');
const { liffSignup22Dispatch } = Function('shellHeaders', 'publicLiffId', built.block + '\nreturn { liffSignup22Dispatch };')(shellHeaders, publicLiffId);
const env = { LIFF_ID: '1234567890-TESTLIFF' };
const get = (q, method = 'GET') => liffSignup22Dispatch(new Request('https://mmdbkk.com/member/liff' + q, { method }), env);
const FORBIDDEN = ['payment-intent', 'public-membership/purchase', '/member/api/liff/package', '/pay/checkout', '/sigil/pay', 'renewal/purchase', '/qa/', 'kenji-membership', 'simulation', 'production_write', 'my-mmd', 'mymmd'];

test('injected code and client allow only LINE start and explicit recovery submission as POSTs', () => {
  for (const text of [built.presentation, built.client, built.privateCatalog]) for (const word of FORBIDDEN) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word);
  const endpoints = new Set([...built.presentation.matchAll(/"(\/(?:member\/)?api\/[^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...endpoints].sort(), ['/api/member/app/membership', '/member/api/liff/private-membership/catalog', '/member/api/liff/public-membership/catalog', '/member/api/liff/renewal/offer', '/member/api/liff/start']);
  assert.ok(!/method:\s*'(PUT|PATCH|DELETE)'/.test(built.client));
  assert.equal([...built.client.matchAll(/method:\s*'POST'/g)].length, 3, 'only LINE start, recovery evidence and recovery OTP are POSTs');
  assert.ok(!/\bQA\b/.test(built.client), 'no QA copy in the Production client');
});

test('asset subset is the signup, renewal and status scope only, not the whole assets22 bundle', () => {
  assert.deepEqual(built.assetReceipt.map((a) => a.name), [...ASSET_NAMES, ...Object.keys(LOCAL_ASSETS)]);
  assert.ok(built.assetReceipt.every((a) => !/payment|promptpay|bank|card-payment|proof|review|checkout|expired|confirmed/.test(a.name)));
  assert.deepEqual(Object.keys(built.heroes).sort(), ['02-public', '03-private', '04-public', '07-private', '08-private', '08-public']);
  assert.match(built.heroes['02-public'], /6b23a4f6bbaf6095bf54eb06_liff-2027-hero-02-public-membership\.webp$/);
  for (const src of Object.values(built.heroes)) assert.match(src, /^https:\/\/cdn\.prod\.website-files\.com\//);
});

test('dispatch only claims the 22 Scenes entries and its own assets; Production keeps everything else', () => {
  for (const q of ['', '?intent=signup&view=signup', '?intent=signup', '?intent=status&view=overview', '?intent=status', '?intent=renew', '?intent=renew&view=package', '?view=signup22', '?intent=renew&view=status22', '?intent=status&view=signup22']) assert.equal(get(q), null, q);
  assert.equal(get('?intent=signup&view=signup22', 'POST'), null);
  for (const q of ['?intent=renew&view=renew22', '?intent=status&view=status22']) assert.equal(get(q).status, 200, q);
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

test('compose inserts at both anchors and inverse restores the baseline', () => {
  const fake = 'x\nfunction publicLiffId(env) {}\nfunction shellHeaders(extra = {}) {}\nasync function authenticateSession(r, e) {}\nfunction isPrivateSignupPackage(s, c) {}\nasync function readKenjiPrivateSignupCatalog(e) {}\n' + ANCHOR + '  return 1;\n}\n' + CATALOG_ANCHOR + '    return 2;\n  }\n};\n';
  assert.throws(() => compose(fake, built.block, built.catalogBlock), /baseline sha256 mismatch/);
  const { output } = compose(fake, built.block, built.catalogBlock, { checkSha: false });
  assert.ok(output.includes(ANCHOR + DISPATCH) && output.includes(CATALOG_ANCHOR + CATALOG_DISPATCH));
  assert.equal(invert(output, built.block, built.catalogBlock), fake);
  assert.throws(() => compose(fake + ANCHOR, built.block, built.catalogBlock, { checkSha: false }), /exactly once/);
});

// ---- read-only private catalog route ----
function catalogRoute({ session = { liff_intent: 'signup', member_exists: false, hall_audience_context: 'unknown' }, catalog = { authority: 'canonical_private_signup_catalog_v1', status: 'verified', packages: [{ code: 'standard', price_thb: 1199, base_years: 1 }, { code: 'premium', price_thb: 2999, base_years: 2 }] } } = {}) {
  const reads = [];
  const authenticateSession = async () => { reads.push('session'); return session ? { ok: true, session } : { ok: false } };
  const isPrivateSignupPackage = (s, c) => s.liff_intent === 'signup' && s.member_exists === false && s.hall_audience_context === 'unknown' && ['standard', 'premium'].includes(c);
  const readKenjiPrivateSignupCatalog = async () => { reads.push('catalog'); return catalog };
  const { liffPrivateCatalogRoute } = Function('authenticateSession', 'isPrivateSignupPackage', 'readKenjiPrivateSignupCatalog', built.catalogBlock + '\nreturn { liffPrivateCatalogRoute };')(authenticateSession, isPrivateSignupPackage, readKenjiPrivateSignupCatalog);
  return { reads, call: (method = 'GET', p = '/member/api/liff/private-membership/catalog', env = { LIFF_IDENTITY_KV: {} }) => liffPrivateCatalogRoute(new Request('https://mmdbkk.com' + p, { method }), env) };
}

test('private catalog: verified private signup session gets the existing catalog prices', async () => {
  const c = catalogRoute();
  const r = await c.call();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await r.json(), { ok: true, authority: 'canonical_private_signup_catalog_v1', packages: [{ package_code: 'standard', amount_thb: 1199, duration_days: 365 }, { package_code: 'premium', amount_thb: 2999, duration_days: 730 }] });
  assert.deepEqual(c.reads, ['session', 'catalog']);
});

test('private catalog: GET only, session required, private signup rule enforced, catalog outage is 503', async () => {
  assert.equal(await catalogRoute().call('/member/api/liff/start'.length ? 'GET' : 'GET', '/member/api/liff/start'), null);
  assert.equal((await catalogRoute().call('POST')).status, 405);
  assert.equal((await catalogRoute().call('GET', '/member/api/liff/private-membership/catalog', {})).status, 503);
  assert.equal((await catalogRoute({ session: null }).call()).status, 401);
  for (const session of [{ liff_intent: 'renew', member_exists: false, hall_audience_context: 'unknown' }, { liff_intent: 'signup', member_exists: true, hall_audience_context: 'unknown' }, { liff_intent: 'signup', member_exists: false, hall_audience_context: 'female_view' }]) {
    const c = catalogRoute({ session });
    assert.equal((await c.call()).status, 403);
    assert.deepEqual(c.reads, ['session'], 'catalog not read for ineligible session');
  }
  assert.equal((await catalogRoute({ catalog: { status: 'unavailable', packages: [] } }).call()).status, 503);
});

// ---- client flow (jsdom) ----
async function client({ recovery, catalog = { ok: true, packages: [{ package_code: 'mmd_member', label: 'MMD Member', amount_thb: 690, duration_days: 365 }] }, start = { status: 200, body: { ok: true, data: { member_resolved: false } } }, privateCatalog = { status: 200, body: { ok: true, packages: [{ package_code: 'standard', amount_thb: 1199, duration_days: 365 }, { package_code: 'premium', amount_thb: 2999, duration_days: 730 }] } }, offer = { status: 200, body: { ok: true, status: 'ready', payment_available: true, package_code: 'premium', package_label: 'Premium', amount_thb: 2999, membership_years: 1, bonus_years: 1, current_expires_at: '2027-01-10T00:00:00Z', new_expires_at: '2029-01-10T00:00:00Z', renewal_starts_at: '2027-01-10T00:00:00Z' } }, membership = { status: 200, body: { ok: true, data: { level: 'black_card', levelVerified: true, status: 'active', expiresAt: '2027-06-30T00:00:00Z' } } }, loggedIn = true, inClient = true, storage = {}, mode = 'signup' } = {}) {
  const query = '?intent=' + mode + '&view=' + mode + '22';
  const url = 'https://mmdbkk.com/member/liff' + query;
  const html = await get(query).text();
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
        if (u === '/member/api/liff/recovery') {
          assert.equal(init.credentials, 'same-origin');
          const reply = Array.isArray(recovery) ? recovery.shift() : recovery;
          return new Response(JSON.stringify(reply.body), { status: reply.status });
        }
        const reads = { '/member/api/liff/private-membership/catalog': privateCatalog, '/member/api/liff/renewal/offer': offer, '/api/member/app/membership': membership };
        if (reads[u]) { assert.equal(init.method, 'GET'); return new Response(JSON.stringify(reads[u].body), { status: reads[u].status }) }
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
const ALLOWED = ['/member/api/liff/start', '/member/api/liff/public-membership/catalog', '/member/api/liff/private-membership/catalog', '/member/api/liff/renewal/offer', '/api/member/app/membership'];
const assertNoPayment = (calls) => { for (const [method, u] of calls) { assert.ok(ALLOWED.includes(u), u); if (method === 'POST') assert.equal(u, '/member/api/liff/start') } };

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
  assert.match(c.$('#signup-plans').textContent, /Standard · 1 ปี.*฿1,199/);
  assert.equal(c.window.document.title, 'SĪGIL · Membership');
  const text = c.$('main').textContent;
  for (const word of ['MMD', 'ทีมงาน', 'เปอร์']) assert.ok(!text.includes(word), word);
  assert.ok(c.calls.some((x) => x[1] === '/member/api/liff/private-membership/catalog'));
  assertNoPayment(c.calls);
});

test('private prices stay hidden when the private catalog refuses the session', async () => {
  const c = await client({ privateCatalog: { status: 403, body: { ok: false } } });
  await c.click('SĪGIL Private Membership');
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5);
  assert.ok(!/฿/.test(c.$('#signup-plans').textContent));
  assert.match(c.$('#signup-plans').textContent, /ยังแสดงราคาไม่ได้ในตอนนี้/);
});

test('v316 info scenes: CARE BACK, Black Card and renewal entry from the SĪGIL page', async () => {
  const c = await client();
  await c.click('SĪGIL Private Membership');
  await c.click('Black Card');
  assert.equal(c.step(), 9);
  assert.equal(c.world(), 'private');
  await c.click('กลับไปเลือกแพ็กเกจ');
  await c.click('ดูสิทธิ์ CARE BACK');
  assert.equal(c.step(), 8);
  assert.equal(c.$('#art .hero img').src, built.heroes['08-private']);
  assert.ok(!c.$('main').textContent.includes('MMD'));
});

test('renewal: verified renewal offer shown read-only in scene 7, payment off, no purchase call', async () => {
  const c = await client({ mode: 'renew' });
  assert.equal(c.step(), 7);
  assert.equal(c.world(), 'private');
  assert.equal(c.$('#art .hero img').src, built.heroes['07-private']);
  assert.equal(c.$('#art small').textContent, 'SĪGIL');
  assert.deepEqual(c.calls.find((x) => x[1] === '/member/api/liff/start')[2], { id_token: 'id-token-1', liff_intent: 'renew' });
  const text = c.$('#signup-plans').textContent;
  assert.match(text, /Premium · 1 ปี/);
  assert.match(text, /฿2,999/);
  assert.match(text, /ใช้ได้ถึง \(หลังต่อ\)/);
  assert.match(text, /ระบบชำระเงินในหน้านี้ยังปิดอยู่/);
  for (const word of ['MMD', 'ทีมงาน', 'เปอร์']) assert.ok(!c.$('main').textContent.includes(word), word);
  await c.click('ดูสิทธิ์ CARE BACK');
  assert.equal(c.step(), 8);
  assert.match(c.$('#signup-plans').textContent, /CARE BACK เพิ่ม 1 ปี/);
  assertNoPayment(c.calls);
});

test('renewal: signup_instead, review and outage states', async () => {
  const instead = await client({ mode: 'renew', offer: { status: 200, body: { ok: true, status: 'signup_instead', package_code: 'mmd_member' } } });
  assert.equal(instead.step(), 7);
  assert.equal(instead.world(), 'public');
  assert.deepEqual(instead.buttons(), ['สมัครสมาชิกใหม่', 'กลับหน้าหลัก']);
  assert.equal(instead.$('#art small').textContent, 'MMD PRIVÉ', 'public renewal uses the MMD label');
  assert.ok(!instead.$('main').textContent.includes('SĪGIL'));
  const review = await client({ mode: 'renew', offer: { status: 409, body: { ok: false, status: 'review' } } });
  assert.equal(review.step(), 7);
  assert.match(review.$('#signup-status').textContent, /ต้องตรวจสอบก่อน/);
  const down = await client({ mode: 'renew', offer: { status: 503, body: { ok: false } } });
  assert.equal(down.step(), 22);
  const expired = await client({ mode: 'renew', offer: { status: 401, body: { ok: false } } });
  assert.deepEqual(expired.liffCalls.filter((x) => x[0] !== 'init').map((x) => x[0]), ['logout', 'login']);
  assertNoPayment([...instead.calls, ...review.calls, ...down.calls]);
});

test('MY STATUS: verified private level shows tier, lifecycle and expiry; public and unverified cases', async () => {
  const c = await client({ mode: 'status' });
  assert.equal(c.step(), 5);
  assert.equal(c.world(), 'private');
  assert.deepEqual(c.calls.find((x) => x[1] === '/member/api/liff/start')[2], { id_token: 'id-token-1', liff_intent: 'status' });
  assert.equal(c.$('#art h3').textContent, 'MY STATUS');
  assert.equal(c.$('#heading').textContent, 'สมาชิก Private');
  assert.match(c.$('#signup-plans').textContent, /Black Card · ใช้งานอยู่.*ใช้งานได้ถึง/);
  assert.equal(c.window.document.title, 'SĪGIL · MY STATUS');
  for (const word of ['MMD', 'ทีมงาน', 'เปอร์']) assert.ok(!c.$('main').textContent.includes(word), word);
  const pub = await client({ mode: 'status', membership: { status: 200, body: { ok: true, data: { level: 'public_member', levelVerified: true, status: 'grace', renewalDueAt: '2027-02-01T00:00:00Z' } } } });
  assert.equal(pub.world(), 'public');
  assert.match(pub.$('#signup-plans').textContent, /Member · อยู่ในช่วงต่ออายุ/);
  assert.ok(pub.buttons().includes('ตรวจสิทธิ์ต่ออายุ'));
  const none = await client({ mode: 'status', membership: { status: 200, body: { ok: true, data: { level: 'vip', levelVerified: false } } } });
  assert.equal(none.world(), 'public');
  assert.equal(none.step(), 6);
  assert.doesNotMatch(none.$('main').textContent, /สมาชิก Public|สมัครสมาชิก/);
  assert.deepEqual(none.buttons(), ['ยืนยัน LINE อีกครั้ง', 'ใช้ LINE บัญชีอื่น', 'กลับไปที่ LINE']);
  const beforeCopy = none.calls.length;
  await none.click('ใช้ LINE บัญชีอื่น');
  assert.equal(none.$('input[readonly]').value, 'https://liff.line.me/' + env.LIFF_ID + '/?intent=status&view=status22');
  assert.equal(none.calls.length, beforeCopy);
  const down = await client({ mode: 'status', membership: { status: 502, body: { ok: false } } });
  assert.equal(down.step(), 22);
  assertNoPayment([...c.calls, ...pub.calls, ...none.calls, ...down.calls]);
});

test('MY STATUS: verified membership without expiry shows an explicit unconfirmed date', async () => {
  for (const level of ['public_member', 'premium']) {
    for (const dates of [{}, { expiresAt: 'invalid-date' }, { expiresAt: '2027-02-30' }, { expiresAt: '2027-02' }, { expiresAt: '2027' }]) {
      const c = await client({ mode: 'status', membership: { status: 200, body: {
        ok: true, data: { level, levelVerified: true, status: 'expired', ...dates }
      } } });
      assert.equal(c.step(), 5);
      assert.match(c.$('#signup-plans').textContent, /ยังไม่มีวันหมดอายุที่ยืนยันได้/);
      assert.doesNotMatch(c.$('#signup-plans').textContent, /ใช้งานได้ถึง/);
      assertNoPayment(c.calls);
    }
    const dated = await client({ mode: 'status', membership: { status: 200, body: {
      ok: true, data: { level, levelVerified: true, status: 'active', expiresAt: '2028-02-29' }
    } } });
    assert.match(dated.$('#signup-plans').textContent, /ใช้งานได้ถึง/);
    assert.doesNotMatch(dated.$('#signup-plans').textContent, /ยังไม่มีวันหมดอายุที่ยืนยันได้/);
    assertNoPayment(dated.calls);
  }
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
  const again = await client({ start: { status: 401, body: { ok: false } }, storage: { 'mmd-liff22-recovery-signup': '1' } });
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

test('renewal: spend outcomes never show a payment control, and unverified shows no price', async () => {
  const base = { ok: true, payment_available: false, package_code: 'premium', current_expires_at: '2027-01-10T00:00:00Z' };
  const pending = await client({ mode: 'renew', offer: { status: 200, body: { ...base, status: 'pending_verification' } } });
  assert.match(pending.$('#signup-plans').textContent, /รอตรวจสอบ/);
  assert.doesNotMatch(pending.$('#signup-plans').textContent, /฿/);
  const terms = await client({ mode: 'renew', offer: { status: 200, body: { ...base, status: 'signup_terms', applicable_price_thb: 2999, membership_years: 2, service_spend_365_thb: 12000 } } });
  assert.match(terms.$('#signup-plans').textContent, /฿12,000.*฿2,999/);
  for (const view of [pending, terms]) assert.deepEqual(view.buttons(), ['ดู MY STATUS', 'กลับหน้าหลัก']);
});

test('old recovery URLs and nested LIFF state use the Status22 shell only for status', async () => {
  for (const q of ['?intent=status&view=account_recovery', '?liff.state=%2F%3Fintent%3Dstatus%26view%3Daccount_recovery']) {
    const res = get(q);
    assert.match(await res.text(), /"mode":"status","entryView":"status22"/);
  }
  assert.equal(get('?intent=renew&view=account_recovery'), null);
  assert.equal(get('?intent=status&view=account_recovery', 'POST'), null);
});

const recoveryUrl = '/member/api/liff/recovery';
const pending = {
  member_resolved: false, pending_identity: true, recovery_binding: 'fixture-only',
  screen: { key: 'status_unresolved', actions: [{ id: 'recovery_evidence', method: 'POST', endpoint: recoveryUrl }] }
};
const pendingStart = data => ({ status: 200, body: { ok: true, data } });
test('pending status stays on scene 6, requires a server-authorized action and binding', async () => {
  for (const data of [{...pending, recovery_binding:''}, {...pending, screen:{...pending.screen,actions:[]}}, {...pending, screen:{...pending.screen,actions:[{...pending.screen.actions[0],endpoint:'/other'}]}}]) {
    const c = await client({mode:'status',start:pendingStart(data)});
    assert.equal(c.step(), 6);
    assert.equal(c.$('form'), null);
    assert.deepEqual(c.calls.map(x=>x[1]), ['/member/api/liff/start']);
    assert.doesNotMatch(c.$('main').textContent,/สมัครสมาชิก|สมาชิก Public/);
  }
});
test('only the two unresolved status screens show the HIRO photo; a failed load restores the drawn scene', async () => {
  const hiro = 'signup22_asset=assets%2Fhero%2Fmy-status-hiro.webp';
  for (const start of [pending, { member_resolved: true }]) {
    const c = await client({ mode: 'status', start: pendingStart(start), membership: { status: 200, body: { ok: true, data: { levelVerified: false } } } });
    const photo = c.$('#art .hero img');
    assert.equal(c.step(), 6);
    assert.ok(photo.src.includes(hiro));
    assert.equal(photo.style.objectPosition, '50% 8%');
    photo.onerror();
    assert.ok(photo.src.includes('assets%2Fhero%2Fpublic-recovery.webp'));
    assert.equal(photo.style.objectPosition, '');
  }
  const verified = await client({ mode: 'status', start: pendingStart({ member_resolved: true }) });
  assert.equal(verified.step(), 5);
  assert.ok(!verified.$('#art .hero img').src.includes(hiro));
  const pendingReview = await client({ mode: 'status', start: pendingStart({ member_resolved: false, pending_identity: true, identity_recovery: { state: 'review_required', merge_request_id: 'IMR-' + 'A'.repeat(20) } }) });
  assert.ok(!pendingReview.$('#art .hero img').src.includes(hiro));
});
test('recovery accepts 1–3 populated fields, rejects empty, and submits once without granting membership', async () => {
  const ref = 'IMR-' + 'A'.repeat(20);
  const inputs = { email: 'test@example.com', phone: '0812345678', nickname: 'Test' };
  for (const names of [['email'], ['email', 'phone'], ['email', 'phone', 'nickname']]) {
    const c = await client({mode:'status',start:pendingStart(pending), recovery:{status:200,body:{ok:true,data:{merge_request_id:ref}}}});
    assert.equal(c.step(),6);
    assert.equal(c.calls.length,1);
    await c.click('ส่งให้เปอร์ตรวจ');
    assert.equal(c.calls.length,1);
    for (const name of names) c.$('[name=' + name + ']').value = ' ' + inputs[name] + ' ';
    const send = c.$('form button');
    send.click(); send.click(); await c.settle();
    const expected = Object.fromEntries(names.map(name => [name, inputs[name]]));
    assert.deepEqual(c.calls.slice(1),[['POST',recoveryUrl,{...expected,recovery_binding:'fixture-only'}]]);
    assert.equal(c.$('form'),null);
    assert.match(c.$('#signup-status').textContent,new RegExp(ref));
    assert.doesNotMatch(c.$('main').textContent,/สมาชิก Public|สมัครสมาชิก|test@example/);
  }
});
test('recovery rejects expired sessions and unconfirmed success; already linked rechecks status', async () => {
  for (const status of [401,409,200]) {
    const c = await client({mode:'status',start:pendingStart(pending),recovery:{status,body:{ok:true,data:{}}}});
    c.$('[name=nickname]').value='Test';
    await c.click('ส่งให้เปอร์ตรวจ');
    assert.doesNotMatch(c.$('main').textContent,/ส่งข้อมูลให้เปอร์ตรวจแล้ว|สมัครสมาชิก/);
    if (status !== 200) assert.equal(c.$('form'),null);
  }
  const linked = await client({mode:'status',start:[pendingStart(pending),pendingStart({member_resolved:true})],recovery:{status:200,body:{ok:true,data:{state:'already_linked'}}}});
  linked.$('[name=phone]').value='123';
  await linked.click('ส่งให้เปอร์ตรวจ');
  assert.equal(linked.step(),5);
  assert.match(linked.$('#signup-plans').textContent,/Black Card/);
});

test('status-only release rejects drift and double application', () => {
  assert.throws(() => composeStatusRecovery22(''), /wrapper/);
  assert.throws(() => composeStatusRecovery22(built.block), /wrapper/);
});

test('Status22 resumes an existing review without another submission or checkout', async () => {
  const ref = 'IMR-' + 'E'.repeat(20);
  for (const state of ['review_required', 'unavailable']) {
    const c = await client({mode:'status',start:pendingStart({...pending,identity_recovery:{state,merge_request_id:ref}})});
    assert.equal(c.$('form'),null);
    assert.equal(c.step(),6);
    assert.equal(c.$('main').textContent.includes(ref),state==='review_required');
    assert.match(c.$('main').textContent,/ตรวจสถานะอีกครั้ง/);
    assert.deepEqual(c.calls.map(x=>x[1]),['/member/api/liff/start']);
  }
});

test('alternate LINE entry only copies a clean same-environment Status22 URL', async () => {
  const ref = 'IMR-' + '1'.repeat(20);
  const link = 'https://liff.line.me/' + env.LIFF_ID + '/?intent=status&view=status22';
  for (const allowed of [true, false]) {
    const c = await client({mode:'status',start:pendingStart({...pending,identity_recovery:{state:'review_required',merge_request_id:ref}})});
    let copied;
    Object.defineProperty(c.window.navigator, 'clipboard', {value:{writeText:async value=>{
      if (!allowed) throw Error('denied');
      copied = value;
    }}});
    await c.click('ใช้ LINE บัญชีอื่น');
    if (allowed) {
      assert.equal(copied, link);
      await c.click('คัดลอกลิงก์อีกครั้ง');
      assert.equal(c.window.document.querySelectorAll('#signup-plans [role=status]').length,1);
    } else {
      assert.equal(c.$('input[readonly]').value, link);
    }
    assert.ok(c.$('main').textContent.includes(ref));
    assert.deepEqual(c.calls.map(x=>x[1]),['/member/api/liff/start']);
    assert.deepEqual(c.liffCalls.map(x=>x[0]),['init']);
  }
});

test('Status22 only requests a code on click and waits for owner review after verification', async () => {
  const ref='IMR-'+'A'.repeat(20);
  const c=await client({mode:'status',start:pendingStart({...pending,identity_recovery:{state:'review_required',merge_request_id:ref,email_otp:true}}),
    recovery:[pendingStart({state:'code_sent'}),pendingStart({state:'owner_review'})]});
  assert.equal(c.calls.length,1);
  await c.click('ขอรหัสทางอีเมลเดิม');
  assert.deepEqual(c.calls[1],['POST',recoveryUrl,{op:'send',merge_request_id:ref}]);
  c.$('input[autocomplete="one-time-code"]').value='001234';
  await c.click('ยืนยันรหัส');
  assert.deepEqual(c.calls[2],['POST',recoveryUrl,{op:'verify',merge_request_id:ref,code:'001234'}]);
  assert.match(c.$('#signup-plans').textContent,/รอผู้ดูแลตรวจเจ้าของบัญชี/);
  assert.equal(c.calls.length,3);
});
