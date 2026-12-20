import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildQaModule, hookHandoff, HOOK_EDITS } from './compose-qa-rc22.mjs';

const m = await buildQaModule();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-rc22-'));
fs.writeFileSync(path.join(dir, 'm.mjs'), m.source);
const { handleRc22Qa, RC22_CLIENT_SHA256 } = await import(path.join(dir, 'm.mjs'));
const ORIGIN = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env = { QA_ENABLED: 'true', QA_LIFF_ID: '2012247942-w3oDpgpB' };
const get = (q, method = 'GET', e = env, origin = ORIGIN) => handleRc22Qa(new Request(origin + '/member/liff' + q, { method }), e);
const future = new Date(Date.now() + 200 * 864e5).toISOString(), past = new Date(Date.now() - 864e5).toISOString();
const plans = (grantTier, history) => ({
  public: [['mmd_member', 690, 1], ['elite', 4990, 2], ['red_card', 11499, 1]].map(([tier, price, years]) => ({
    package_code: tier, amount_thb: price, total_years: years, bonus_days: 0,
    grant: grantTier === tier ? { count: 1, capability: tier === 'mmd_member' ? 'public_member' : tier, start: past, end: future } : { count: 0 },
    qa_renewal: grantTier === tier ? history : undefined,
  })),
  private: [{ package_code: 'standard', amount_thb: 1199, total_years: 1, grant: grantTier === 'standard' ? { count: 1, capability: 'private_standard', start: past, end: future } : { count: 0 } },
            { package_code: 'premium', amount_thb: 2999, total_years: 2, grant: grantTier === 'premium' ? { count: 1, capability: 'private_premium', start: past, end: future } : { count: 0 } }]
});

test('QA module carries the Production RC client byte for byte', () => {
  const rcClient = fs.readFileSync(new URL('../signup22-client.js', import.meta.url), 'utf8');
  assert.equal(RC22_CLIENT_SHA256, crypto.createHash('sha256').update(rcClient).digest('hex'));
  assert.ok(m.source.includes(JSON.stringify(rcClient)));
});

test('QA entries only: signup22/renew22/status22 on the QA origin; v316 and other entries untouched', async () => {
  for (const q of ['?intent=signup&view=signup', '?intent=signup&view=signup&world=public', '?intent=status&view=status&world=private', '?intent=renew&view=package', '', '?intent=status']) assert.equal(get(q), null, q);
  assert.equal(get('?intent=signup&view=signup22', 'GET', env, 'https://mmdbkk.com'), null);
  assert.equal(get('?intent=signup&view=signup22', 'GET', { QA_ENABLED: 'false', QA_LIFF_ID: env.QA_LIFF_ID }).status, 503);
  assert.equal(get('?intent=signup&view=signup22', 'POST').status, 405);
  for (const mode of ['signup', 'renew', 'status']) {
    const r = get(`?intent=${mode}&view=${mode}22`);
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /data-mmd-app="2027"/);
    assert.match(html, new RegExp(`data-mode="${mode}"`));
    const nonce = r.headers.get('content-security-policy').match(/'nonce-([a-f0-9]{32})'/)[1];
    assert.equal([...html.matchAll(/<script nonce="([a-f0-9]+)">/g)].filter((x) => x[1] === nonce).length, 3);
  }
  assert.equal(get('?liff.state=' + encodeURIComponent('?intent=renew&view=renew22')).status, 200);
});

test('handoff hook is two lines and exactly reversible', () => {
  const src = fs.readFileSync(new URL('../../../isolated-qa-staging-worker/qa/kenji-membership/signup-handoff.mjs', import.meta.url), 'utf8');
  const out = hookHandoff(src);
  assert.equal(out.split('\n').length - src.split('\n').length, 2);
  assert.throws(() => hookHandoff(src + ' '), /baseline drift/);
  assert.equal(HOOK_EDITS.length, 2);
});

async function qa({ mode = 'signup', grant = null, history, loggedIn = true, inClient = true, startOk = true, quoteDown = false, storage = {} } = {}) {
  const html = await get(`?intent=${mode}&view=${mode}22`).text();
  const calls = [], liffCalls = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/navigation/i.test(e.message)) throw e; });
  const dom = new JSDOM(html, { url: `${ORIGIN}/member/liff?intent=${mode}&view=${mode}22`, runScripts: 'dangerously', virtualConsole: vc, beforeParse(w) {
    for (const [k, v] of Object.entries(storage)) w.sessionStorage.setItem(k, v);
    w.Response = Response;
    w.liff = { init: async (o) => { liffCalls.push(['init', o.liffId]) }, isLoggedIn: () => loggedIn, isInClient: () => inClient, getIDToken: () => 'qa-token', login: (o) => liffCalls.push(['login', o.redirectUri]), logout: () => liffCalls.push(['logout']), closeWindow: () => liffCalls.push(['close']) };
    w.fetch = async (input, init = {}) => {
      const u = new URL(String(input), ORIGIN); const body = init.body ? JSON.parse(init.body) : null;
      calls.push([init.method || 'GET', u.origin === ORIGIN ? u.pathname : u.href, body]);
      if (u.pathname === '/member/api/liff/start') return new Response(JSON.stringify(startOk ? { ok: true } : { error: 'qa_identity_required' }), { status: startOk ? 200 : 403 });
      if (u.pathname === '/qa/kenji-membership/signup/quote') {
        if (quoteDown) return new Response('{}', { status: 503 });
        const p = plans(grant, history);
        return new Response(JSON.stringify({ ok: true, simulation: true, production_write: false, plans: body.world === 'public' ? p.public : p.private }), { status: 200 });
      }
      return new Response('{}', { status: 599 });
    };
  } });
  const w = dom.window; const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)) };
  await settle();
  const $ = (s) => w.document.querySelector(s);
  const click = async (t) => { const b = [...w.document.querySelectorAll('#signup-plans button')].find((x) => x.textContent === t || x.textContent.startsWith(t) && x.classList.contains('planrow')); assert.ok(b, t + ' in ' + [...w.document.querySelectorAll('#signup-plans button')].map((x) => x.textContent)); b.click(); await settle() };
  return { w, $, calls, liffCalls, click, step: () => Number($('main').dataset.step), world: () => $('main').dataset.world, text: () => $('main').textContent };
}
const qaOnly = (calls) => { for (const [method, p, body] of calls) { assert.ok(['/member/api/liff/start', '/qa/kenji-membership/signup/quote'].includes(p), p); assert.equal(method, 'POST'); if (p.endsWith('/quote')) assert.ok(!('package_code' in body) && !('ref' in body), 'quote is read-only (no package, no ref)') } };

test('QA signup Public: price from the QA quote, LINE start through the QA gateway, payment off', async () => {
  const c = await qa();
  assert.equal(c.step(), 2);
  assert.match(c.$('#signup-plans').textContent, /฿690/);
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5);
  assert.match(c.$('#signup-plans').textContent, /MMD Member · 1 ปี.*฿690.*ระบบชำระเงินในหน้านี้ยังปิดอยู่/);
  qaOnly(c.calls);
});

test('QA signup SĪGIL: private prices from the QA quote after LINE start, no MMD copy', async () => {
  const c = await qa();
  await c.click('SĪGIL Private Membership');
  await c.click('Premium');
  await c.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(c.step(), 5); assert.equal(c.world(), 'private');
  assert.match(c.$('#signup-plans').textContent, /Premium · 2 ปี.*฿2,999/);
  for (const word of ['MMD', 'ทีมงาน', 'เปอร์']) assert.ok(!c.text().includes(word), word);
  qaOnly(c.calls);
});

test('QA renewal: QA grant shown read-only in scene 07; no grant gives the review state', async () => {
  const c = await qa({ mode: 'renew', grant: 'standard' });
  assert.equal(c.step(), 7); assert.equal(c.world(), 'private');
  assert.match(c.$('#signup-plans').textContent, /Standard · 1 ปี.*฿1,199.*ระบบชำระเงินในหน้านี้ยังปิดอยู่/);
  const none = await qa({ mode: 'renew' });
  assert.equal(none.step(), 7); assert.match(none.$('#signup-status').textContent, /ต้องตรวจสอบก่อน/);
  const pub = await qa({ mode: 'renew', grant: 'mmd_member' });
  assert.equal(pub.world(), 'public'); assert.equal(pub.$('#art small').textContent, 'MMD PRIVÉ');
  qaOnly([...c.calls, ...none.calls, ...pub.calls]);
});

test('QA MY STATUS: QA grants only, private and public, and the empty state', async () => {
  const priv = await qa({ mode: 'status', grant: 'premium' });
  assert.equal(priv.step(), 5); assert.equal(priv.world(), 'private');
  assert.match(priv.$('#signup-plans').textContent, /Premium · ใช้งานอยู่.*ใช้งานได้ถึง/);
  const pub = await qa({ mode: 'status', grant: 'mmd_member' });
  assert.equal(pub.world(), 'public'); assert.match(pub.$('#signup-plans').textContent, /Member · ใช้งานอยู่/);
  const none = await qa({ mode: 'status' });
  assert.equal(none.$('#signup-status').textContent, 'ยังไม่มีสิทธิ์ที่ยืนยันแล้ว');
  qaOnly([...priv.calls, ...pub.calls, ...none.calls]);
});

test('QA navigation stays on QA entries; LINE login return stays on the QA origin; not-allowed account sees recovery', async () => {
  const c = await qa({ mode: 'status' });
  const homeBtn = [...c.w.document.querySelectorAll('#signup-plans button')].find((b) => b.textContent === 'สมัครสมาชิก');
  assert.ok(homeBtn);
  const login = await qa({ loggedIn: false, inClient: true, storage: { 'mmd-signup22-selection': 'mmd_member' } });
  const target = login.liffCalls.find((x) => x[0] === 'login')?.[1] || '';
  assert.ok(target.startsWith(ORIGIN + '/member/liff?intent=signup&view=signup22'), target);
  const denied = await qa({ startOk: false });
  await denied.click('ยืนยัน LINE ก่อนสมัคร');
  assert.equal(denied.step(), 6);
  const down = await qa({ quoteDown: true });
  assert.equal(down.step(), 22);
});

test('External browsers use QA LINE Login for all entries before accessing account data', async () => {
  for (const mode of ['signup', 'renew', 'status']) {
    const c = await qa({ mode, loggedIn: false, inClient: false });
    assert.equal(c.calls.length, 0);
    await c.click('เข้าสู่ระบบ LINE');
    assert.deepEqual(c.liffCalls.filter(x => x[0] === 'login'), [['login', ORIGIN + '/member/liff?intent=' + mode + '&view=' + mode + '22']]);
    assert.equal(c.calls.length, 0);
  }
});

for (const [grant, label, years, threshold, regular, special] of [
  ['mmd_member', 'MMD Member', 1, 5000, 590, 490],
  ['elite', 'Elite', 2, 20000, 4490, 3990],
  ['red_card', 'Red Card', 1, 50000, 10499, 9499],
]) {
  const verified = { account_verified: true, history_complete: true, verified_service_thb_365d: threshold };
  for (const spend of [0, threshold - 0.01, threshold, threshold + 1]) {
    test('Public renewal ' + grant + ' verified service spend ' + spend, async () => {
      const c = await qa({ mode: 'renew', grant, history: { ...verified, verified_service_thb_365d: spend } });
      assert.equal(c.step(), 7);
      assert.equal(c.world(), 'public');
      const panel = c.$('#signup-plans');
      assert.ok(panel.textContent.includes(label + ' · ' + years + ' ปี'));
      assert.equal(panel.querySelector('strong').textContent, '฿' + (spend >= threshold ? special : regular).toLocaleString('en-US'));
      assert.match(panel.textContent, /ระบบชำระเงินในหน้านี้ยังปิดอยู่/);
      qaOnly(c.calls);
      c.w.close();
    });
  }
  test('Public renewal ' + grant + ' requires complete verified evidence', async () => {
    for (const history of [undefined, { ...verified, history_complete: false }, { ...verified, account_verified: false },
      { ...verified, verified_service_thb_365d: -1 }, { ...verified, verified_service_thb_365d: String(threshold) }]) {
      const c = await qa({ mode: 'renew', grant, history, storage: { verified_service_thb_365d: '999999' } });
      assert.match(c.$('#signup-status').textContent, /ต้องตรวจสอบก่อน/);
      assert.doesNotMatch(c.$('#signup-plans').textContent, /฿/);
      qaOnly(c.calls);
      c.w.close();
    }
  });
}
