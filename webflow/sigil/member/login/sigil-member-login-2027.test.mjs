import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(new URL('./sigil-member-login-2027.html', import.meta.url), 'utf8');
const footer = fs.readFileSync(new URL('./sigil-member-login-2027.footer.html', import.meta.url), 'utf8');
const REF = 'IMR-0123456789ABCDEF0123';
const settle = () => new Promise(r => setTimeout(r, 25));
// Stop the OTP countdown and pending browser timers when each case ends.
const windows = new Set();
afterEach(() => {
  for (const win of windows) win.close();
  windows.clear();
});

async function page({ mode = 'page', wrap = '', url = 'https://www.mmdbkk.com/sigil/member/login', loggedIn = true, replies = {}, ua, tail = '' } = {}) {
  const calls = [], line = { login: [], logout: 0 };
  const dom = new JSDOM('<!doctype html><body><div ' + wrap + '>' + html.replace('data-line-return="liff"\n', `data-line-return="${mode}"\n`) + '</div>' + tail, {
    url, runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      windows.add(w);
      if (ua) Object.defineProperty(w.navigator, 'userAgent', { value: ua });
      w.liff = { init: async () => {}, isLoggedIn: () => loggedIn, getIDToken: () => 'id-token', login: o => line.login.push(o), logout: () => { line.logout++; loggedIn = false; } };
      w.AbortController = AbortController;
      w.fetch = async (path, init) => {
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({ path, method: init.method, headers: init.headers, body });
        const key = path + (body?.op ? ':' + body.op : '');
        const queue = replies[key]; const hit = Array.isArray(queue?.[0]) ? (queue.length > 1 ? queue.shift() : queue[0]) : queue;
        if (hit === 'offline') throw Error('offline');
        const [status, payload] = hit || [401, { ok: false, error: { code: 'NO_SESSION' } }];
        return { status, ok: status < 400, json: async () => payload };
      };
    }
  });
  const $ = s => dom.window.document.querySelector('#sigil-login-2027 ' + s);
  const view = () => [...dom.window.document.querySelectorAll('[data-view]')].filter(e => !e.hidden).map(e => e.dataset.view).join();
  const submit = name => $(`[data-form=${name}]`).dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await settle();
  return { $, view, submit, calls, line, dom };
}
const START = '/member/api/liff/start', REC = '/member/api/liff/recovery', OUT = '/member/api/liff/logout', PROFILE = '/member/api/liff/profile', MEMBERSHIP = '/api/member/app/membership';
const back = 'https://www.mmdbkk.com/sigil/member/login?code=x&liffClientId=2010862595';
const unresolved = [200, { ok: true, data: { member_resolved: false, recovery_binding: 'bind' } }];
const pendingOtp = [200, { ok: true, data: { member_resolved: false, identity_recovery: { state: 'review_required', merge_request_id: REF, email_otp: true } } }];

test('guest sees sign-in; default mode links to the registered LIFF entry and never calls liff.login', async () => {
  const p = await page({ mode: 'liff' });
  assert.equal(p.view(), 'signin');
  assert.equal(p.$('[data-act=line]').href, 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22');
  assert.equal(p.line.login.length, 0);
  assert.equal(p.calls.length, 1);
});
test('a failed session probe does not block login', async () => {
  for (const reply of ['offline', [503, { ok: false }]]) assert.equal((await page({ replies: { [PROFILE]: reply } })).view(), 'signin');
});
test('page mode starts LINE only on a tap, with a clean redirect URL', async () => {
  const p = await page({ loggedIn: false });
  p.$('[data-act=line]').click(); await settle();
  assert.equal(p.line.login[0].redirectUri, 'https://www.mmdbkk.com/sigil/member/login');
  const r = await page({ url: back, loggedIn: false });
  assert.equal(r.line.login.length, 0); assert.equal(r.view(), 'signin');
});
test('linked member reaches success, and SVIP is never named', async () => {
  const p = await page({ url: back, replies: { [START]: [200, { ok: true, data: { member_resolved: true } }],
    [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: true, level: 'svip', status: 'active', expiresAt: '2028-07-31' } }] } });
  assert.equal(p.view(), 'success');
  assert.match(p.$('[data-facts]').textContent, /Private Membership.*31/);
  assert.doesNotMatch(p.dom.window.document.querySelector('main').textContent, /SVIP/);
  const start = p.calls.find(c => c.path === START);
  assert.deepEqual(start.body, { id_token: 'id-token', liff_intent: 'status' });
  assert.equal(start.headers['x-mmd-status-view'], 'status22');
});
test('unverified tier is not displayed', async () => {
  const p = await page({ url: back, replies: { [START]: [200, { ok: true, data: { member_resolved: true } }], [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: false, level: 'premium' } }] } });
  assert.equal(p.$('[data-facts]').hidden, true);
});
test('recovery sends the binding, then email OTP ends in owner review', async () => {
  const p = await page({ url: back, replies: { [START]: [unresolved, pendingOtp],
    [REC]: [200, { ok: true, data: { state: 'review_required', merge_request_id: REF } }],
    [REC + ':send']: [200, { ok: true, data: { state: 'code_sent' } }],
    [REC + ':verify']: [[400, { ok: false }], [200, { ok: true, data: { state: 'owner_review' } }]] } });
  assert.equal(p.view(), 'recovery');
  p.submit('recovery'); await settle();
  assert.equal(p.calls.filter(c => c.path === REC).length, 0, 'empty form is not sent');
  p.$('[name=email]').value = 'Guest@Example.com'; p.submit('recovery'); await settle();
  assert.deepEqual(p.calls.find(c => c.path === REC).body, { email: 'guest@example.com', recovery_binding: 'bind' });
  assert.equal(p.view(), 'pending'); assert.equal(p.$('[data-ref]').textContent, REF);
  p.$('[data-act=send-code]').click(); await settle();
  assert.equal(p.$('[data-act=send-code]').disabled, true);
  p.$('[name=code]').value = '111111'; p.submit('otp'); await settle();
  assert.match(p.$('[data-msg]').textContent, /ไม่ถูกต้อง/);
  p.$('[name=code]').value = '222222'; p.submit('otp'); await settle();
  assert.equal(p.$('[data-otp]').hidden, true);
  assert.match(p.$('[data-pending-copy]').textContent, /รอตรวจเจ้าของบัญชี/);
  assert.equal(p.calls.at(-1).headers['x-mmd-recovery'], 'email-otp');
  assert.equal(p.dom.window.sessionStorage.length + p.dom.window.localStorage.length, 0);
});
test('OTP is withheld when the worker does not offer it', async () => {
  const p = await page({ url: back, replies: { [START]: [200, { ok: true, data: { member_resolved: false, identity_recovery: { state: 'review_required', merge_request_id: REF } } }] } });
  assert.equal(p.view(), 'pending'); assert.equal(p.$('[data-otp]').hidden, true);
});
test('expired LINE token returns to sign-in without looping', async () => {
  const p = await page({ url: back });
  assert.equal(p.view(), 'signin'); assert.equal(p.line.logout, 1); assert.equal(p.line.login.length, 0);
});
test('switch account revokes the server session before LINE logout and reports failure', async () => {
  const linked = { [PROFILE]: [200, { ok: true, data: {} }] };
  const bad = await page({ replies: { ...linked, [OUT]: [503, { ok: false }] } });
  bad.$('[data-view=success] [data-act=switch]').click(); await settle();
  assert.equal(bad.view(), 'error'); assert.equal(bad.line.logout, 0);
  const good = await page({ replies: { ...linked, [OUT]: [200, { ok: true }] } });
  good.$('[data-view=success] [data-act=switch]').click(); await settle();
  assert.equal(good.view(), 'signin'); assert.equal(good.line.logout, 1);
});
test('server failure during start is an error state', async () => {
  assert.equal((await page({ url: back, replies: { [START]: [503, { ok: false }] } })).view(), 'error');
});
test('SIGIL copy rules, embed limit and no second auth system', () => {
  const copy = new JSDOM(html).window.document.querySelector('main').textContent;
  assert.doesNotMatch(copy, /MMD|ทีมงาน|เปอร์|SVIP/);
  assert.ok(html.length < 50000);
  assert.doesNotMatch(html, /svip|care ?back/i);
  assert.doesNotMatch(html, /type="password"|\/v1\/auth\/|\/v1\/admin\/|localStorage|sessionStorage/);
});
test('Private signup is offered to guests and Curated members, never during recovery', async () => {
  const guest = await page();
  assert.equal(guest.$('[data-view=signin] .sl-join a').getAttribute('href'), '/sigil/member/membership?lang=th');
  const curated = await page({ url: back, replies: { [START]: [200, { ok: true, data: { member_resolved: true } }], [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: true, level: 'elite', status: 'active' } }] } });
  assert.equal(curated.$('[data-upgrade]').hidden, false); assert.equal(curated.$('[data-facts]').hidden, true);
  const premium = await page({ url: back, replies: { [START]: [200, { ok: true, data: { member_resolved: true } }], [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: true, level: 'premium', status: 'active' } }] } });
  assert.equal(premium.$('[data-upgrade]').hidden, true);
  const recovery = await page({ url: back, replies: { [START]: unresolved } });
  assert.equal(recovery.view(), 'recovery'); assert.equal(recovery.$('[data-view=recovery] a'), null);
});
test('on www the member goes to the dashboard that shares this session; Curated never does', async () => {
  const profile = { [PROFILE]: [200, { ok: true, data: {} }] };
  const pending = await page({ replies: profile });
  assert.equal(pending.$('[data-dashboard]').hidden, true);
  const www = await page({ replies: { ...profile, [MEMBERSHIP]: [200, {ok:true,data:{levelVerified:true,level:'premium'}}] } });
  assert.equal(www.view(), 'success');
  assert.equal(www.$('[data-dashboard]').hidden, false);
  assert.equal(www.$('[data-dashboard]').getAttribute('href'), '/sigil/member/dashboard');
  assert.equal(www.$('[data-status-main]').hidden, false);
  const apex = await page({ url: 'https://mmdbkk.com/sigil/member/login', replies: profile });
  assert.equal(apex.$('[data-dashboard]').hidden, true);
  const curated = await page({ replies: { ...profile, [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: true, level: 'elite', status: 'active' } }] } });
  assert.equal(curated.$('[data-dashboard]').hidden, true);
});
test('old #existing-member links open the recovery section', async () => {
  const p = await page({ url: 'https://www.mmdbkk.com/sigil/member/login#existing-member' });
  assert.equal(p.view(), 'signin'); assert.equal(p.$('[data-fold=recovery]').open, true);
});
test('expiry uses the Buddhist year, like the dashboard', async () => {
  const p = await page({ replies: { [PROFILE]: [200, { ok: true, data: {} }], [MEMBERSHIP]: [200, { ok: true, data: { levelVerified: true, level: 'vip', status: 'active', expiresAt: '2028-07-31' } }] } });
  assert.match(p.$('[data-facts]').textContent, /31 ก\.ค\. 2571/);
});
test('the Webflow block attribute switches to page mode without a code change', async () => {
  const p = await page({ mode: 'liff', wrap: 'data-line-return="page"', loggedIn: false });
  p.$('[data-act=line]').click(); await settle();
  assert.equal(p.line.login[0].redirectUri, 'https://www.mmdbkk.com/sigil/member/login');
});
test('page footer: browsers outside LINE retain status22; LINE and recovery keep MY STATUS', async () => {
  const status = 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22';
  const web = await page({ mode: 'liff', tail: footer + footer });
  assert.equal(web.$('[data-act=line]').href, status);
  assert.equal(web.dom.window.document.querySelectorAll('[data-browser-note]').length, 1);
  assert.equal(web.$('[data-browser-note] a'), null);
  assert.equal(web.$('[data-fold=recovery] [data-act=line]').href, status);
  const inLine = await page({ mode: 'liff', tail: footer, ua: 'Mozilla/5.0 (iPhone) Safari Line/15.1.0' });
  assert.equal(inLine.$('[data-act=line]').href, status); assert.equal(inLine.$('[data-browser-note]'), null);
  assert.equal(inLine.$('[data-fold=recovery] [data-act=line]').href, status);
});
test('the footer respects page-mode sign-in and does not add a LINE handoff note', async () => {
  const p = await page({ mode: 'liff', wrap: 'data-line-return="page"', loggedIn: false, tail: footer });
  assert.equal(p.$('[data-browser-note]'), null);
  p.$('[data-act=line]').click(); await settle();
  assert.equal(p.line.login.length, 1);
  assert.equal(p.line.login[0].redirectUri, 'https://www.mmdbkk.com/sigil/member/login');
});

const dashboard = fs.readFileSync(new URL('../dashboard/sigil-member-dashboard-2027.html', import.meta.url), 'utf8');
for (const [code, tier, state] of [[401], [403], [404], [200,'Elite'], [200,'Premium','checking'], [200,'Premium','active'], [503]]) {
  test('Dashboard routing ' + [code,tier,state].join(' '), async () => {
    const dom = new JSDOM(dashboard, {
      url: 'https://www.mmdbkk.com/sigil/member/dashboard', runScripts:'dangerously',
      beforeParse(w) {
        windows.add(w);
        w.matchMedia = () => ({matches:false});
        w.fetch = async () => ({status:code, json:async () => ({
          error: code === 404 ? {code:'MEMBER_PROFILE_NOT_FOUND'} : undefined,
          data:{member:{worlds:{sigil:{tier,state}}}}
        })});
      }
    });
    await settle();
    const get = id => dom.window.document.getElementById('sgd-' + id);
    assert.equal(get('f').hidden, state !== 'active');
    if (state !== 'active' && code !== 503)
      assert.equal(get('go').href, 'https://liff.line.me/2010862595-yT4DCEMc/?intent=status&view=status22');
    if (code === 503) assert.match(get('go').href, /^https:\/\/lin\.ee\//);
    assert.equal(dom.window.location.pathname, '/sigil/member/dashboard');
  });
}
