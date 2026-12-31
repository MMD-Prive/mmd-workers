import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { routeMemberFlushProfiles } from '../src/member-flush-profiles.js';
import { JSDOM } from 'jsdom';
import { memberFlushHomeLinkScript, memberHomeHeaderStyle, memberHomeHeaderLogo } from '../src/member-flush-home-link.js';

const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const home = '/my-mmd/_vfinal/' + release + '/_home';
const script = '(' + memberFlushHomeLinkScript.toString() + ')();';
const marker = '[data-member-flush-nav]';

function fixture(options = {}) {
  const dom = new JSDOM('<!doctype html><html lang="th"><head><base href="/my-mmd/_vfinal/'
    + release + '/"></head><body><div id="app"></div></body></html>', {
    url: options.url || 'https://mmdbkk.com' + home,
    runScripts: 'outside-only',
  });
  const context = dom.getInternalVMContext();
  // These are the actual d713 classic-script interfaces, not window.RT:
  // app.js:23/534, next-lv.js:83/85, next-runtime.js:704-737 and
  // vfinal-production.js:125-135. SĪGIL Home intentionally has no folds.
  vm.runInContext(`
    const app = document.getElementById('app');
    const RT = {isCustomerApp:true,isIsolatedQa:false,rt:{session:'ok',brand:'curated',membership:{data:{access:'granted'}}}};
    const icon = () => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
    const testState = {view:null,lang:'th',renders:0,bookingClicks:0,networkCalls:0,legacy:false,appStamp:'2027',worldStamp:null};
    window.fetch = () => { testState.networkCalls++; throw Error('unexpected network request'); };
    function render(...args) {
      testState.renders++;
      const sigil = RT.rt.brand === 'sigil';
      app.className = testState.legacy ? '' : 'next-lv' + (sigil ? ' dark' : '');
      app.dataset.view = testState.view || (sigil ? 'sigil-home' : 'home');
      document.documentElement.lang = testState.lang;
      document.documentElement.dataset.mmdApp = testState.appStamp;
      document.documentElement.dataset.mmdWorld = testState.worldStamp || (sigil ? 'sigil' : 'public');
      app.innerHTML = '<header class="next-mast"><span>original mast</span></header><main>'
        + '<section class="next-home-hero"><img src="original-hero.webp" alt="original hero"></section>'
        + '<section class="next-member-strip"><div><small>พื้นที่สมาชิก</small><strong>verified account</strong></div><button data-go="membership">ดูสถานะสมาชิก</button></section>'
        + (sigil ? '<section class="vf-book"><h2>จองในแบบของคุณ</h2><a class="primary" href="https://sigil.mmdbkk.com/sigil/booking?scope=private&amp;mode=search">เริ่มจอง</a></section>'
          : '<div class="next-actions"><button class="next-action-primary" data-go="booking">ค้นหาและจอง</button><button data-go="history">งานของฉัน</button></div><section class="next-folds"><details data-fold="work"><summary>งานและการชำระเงิน</summary><div class="next-fold-body"><button class="row" data-go="booking">ค้นหาและจอง</button><a class="row" href="/member/payments">ศูนย์การชำระเงิน</a></div></details></section>')
        + '</main><nav class="bottom-nav"><button data-go="booking">จอง</button><button data-go="menu">เมนู</button></nav>';
      for (const button of app.querySelectorAll('[data-go="booking"]')) button.onclick = () => { testState.bookingClicks++; };
      return {context:this,args};
    }
    render();
  `, context);
  const run = code => vm.runInContext(code, context);
  const set = (expression, value) => run(expression + '=' + JSON.stringify(value));
  for (const [key, value] of Object.entries(options.runtime || {})) set('RT.' + key, value);
  for (const [key, value] of Object.entries(options.state || {})) set('RT.rt.' + key, value);
  for (const [key, value] of Object.entries(options.presentation || {})) set('testState.' + key, value);
  run('render()');
  return { dom, run, set, document: dom.window.document, install: () => run(script), close: () => dom.window.close() };
}

test('serialized script adds the existing row style to both verified Home worlds without touching original UI or booking', () => {
  for (const host of ['mmdbkk.com', 'www.mmdbkk.com']) for (const brand of ['curated', 'sigil']) {
    const f = fixture({ url: 'https://' + host + home, state: { brand } });
    try {
      const app = f.document.getElementById('app');
      const before = app.innerHTML;
      const booking = app.querySelector('[data-go="booking"]');
      const bookingHandler = booking.onclick;
      assert.equal(f.dom.window.RT, undefined, 'RT is a classic-script lexical binding in the pinned runtime');
      f.install();
      const link = app.querySelector(marker);
      assert.ok(link);
      assert.equal(link.tagName, 'A');
      assert.equal(link.className, 'row');
      assert.equal(link.getAttribute('href'), '/my-mmd/profiles?scope=' + (brand === 'sigil' ? 'private' : 'public') + '&lang=th');
      assert.equal(link.previousElementSibling.className, 'next-member-strip');
      assert.equal(link.querySelector('span').firstChild.textContent, 'นายแบบใหม่');
      assert.equal(link.querySelector('small').textContent, 'ดูโปรไฟล์');
      assert.equal(link.querySelector('svg').getAttribute('aria-hidden'), 'true');
      assert.equal(link.hasAttribute('data-go'), false);
      assert.equal(link.onclick, null, 'normal anchor navigation, including opening another tab');
      assert.equal(booking.onclick, bookingHandler);
      booking.click();
      assert.equal(f.run('testState.bookingClicks'), 1);
      assert.equal(f.run('testState.networkCalls'), 0);
      link.remove();
      assert.equal(app.innerHTML, before, 'all original DOM and booking destinations are preserved');
    } finally { f.close(); }
  }
});

test('late session resolution, async rerenders and language changes preserve exactly one navigation row', () => {
  const f = fixture({ state: { session: 'checking' } });
  try {
    f.install();
    assert.equal(f.document.querySelector(marker), null);
    f.set('RT.rt.session', 'ok');
    f.run('render()');
    for (const [locale, label, lang] of [['th', 'นายแบบใหม่', 'th'], ['en', 'New models', 'en'], ['zh-CN', '新模特', 'zh']]) {
      f.set('testState.lang', locale);
      f.run('render(); render()');
      const links = f.document.querySelectorAll(marker);
      assert.equal(links.length, 1);
      assert.equal(links[0].querySelector('span').firstChild.textContent, label);
      assert.equal(links[0].getAttribute('href'), '/my-mmd/profiles?scope=public&lang=' + lang);
    }
    f.set('testState.view', 'history');
    f.run('render()');
    assert.equal(f.document.querySelector(marker), null);
    f.set('testState.view', null);
    f.run('render()');
    assert.equal(f.document.querySelectorAll(marker).length, 1);
    assert.equal(f.run('testState.networkCalls'), 0);
  } finally { f.close(); }
});

test('scope follows current verified RT state and never URL world or stale theme hints', () => {
  const f = fixture({ url: 'https://mmdbkk.com' + home + '?world=sigil&scope=private&lang=bad' });
  try {
    f.install();
    assert.match(f.document.querySelector(marker).getAttribute('href'), /scope=public&lang=th$/);
    f.set('RT.rt.brand', 'sigil');
    f.run('render()');
    assert.match(f.document.querySelector(marker).getAttribute('href'), /scope=private&lang=th$/);
    f.set('RT.rt.membership.data.access', 'restricted');
    f.run('render()');
    assert.equal(f.document.querySelector(marker), null);
    f.set('RT.rt.membership.data.access', 'granted');
    f.run('render()');
    assert.equal(f.document.querySelectorAll(marker).length, 1);
    f.set('RT.rt.session', 'required');
    f.run('render()');
    assert.equal(f.document.querySelector(marker), null);
  } finally { f.close(); }
});

test('QA, legacy, unauthorized, non-Home and mismatched runtime surfaces receive no link', () => {
  const cases = [
    { runtime: { isCustomerApp: false } },
    { runtime: { isIsolatedQa: true } },
    { state: { session: 'error' } },
    { state: { session: 'required' } },
    { state: { brand: 'model' } },
    { state: { brand: 'sigil', membership: { data: { access: 'checking' } } } },
    { presentation: { legacy: true } },
    { presentation: { appStamp: '' } },
    { presentation: { worldStamp: 'sigil' } },
    ...['menu', 'membership', 'access', 'network-error', 'line', 'loading'].map(view => ({ presentation: { view } })),
    { url: 'https://mmdbkk.com/member/liff?intent=status' },
    { url: 'https://mmdbkk.com' + home.replace('_home', '_membership') },
    { url: 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' + home },
    { url: 'https://example.test' + home },
    { url: 'http://mmdbkk.com' + home },
  ];
  for (const options of cases) {
    const f = fixture(options);
    try {
      const before = f.document.getElementById('app').innerHTML;
      f.install();
      assert.equal(f.document.querySelector(marker), null, JSON.stringify(options));
      assert.equal(f.document.querySelector('[data-curated-site-header]'), null, JSON.stringify(options));
      assert.equal(f.document.getElementById('app').innerHTML, before);
      assert.equal(f.run('testState.networkCalls'), 0);
    } finally { f.close(); }
  }
});

test('repeated script delivery does not stack render hooks and preserves this, arguments and return value', () => {
  const f = fixture();
  try {
    f.install();
    const installed = f.run('render');
    f.install();
    assert.equal(f.run('render'), installed);
    const calls = f.run('testState.renders');
    const result = f.run('render.call(testState, "booking-read", 7)');
    assert.equal(result.context, f.run('testState'));
    assert.deepEqual(Array.from(result.args), ['booking-read', 7]);
    assert.equal(f.run('testState.renders'), calls + 1);
    assert.equal(f.document.querySelectorAll(marker).length, 1);
  } finally { f.close(); }
});

test('missing runtime or missing Home slot is a harmless no-op', () => {
  const bare = new JSDOM('<main>Original page</main>', { url: 'https://mmdbkk.com' + home, runScripts: 'outside-only' });
  try {
    const before = bare.window.document.body.innerHTML;
    vm.runInContext(script, bare.getInternalVMContext());
    assert.equal(bare.window.document.body.innerHTML, before);
  } finally { bare.window.close(); }
  const f = fixture();
  try {
    f.document.querySelector('.next-member-strip').remove();
    const before = f.document.getElementById('app').innerHTML;
    f.install();
    assert.equal(f.document.querySelector(marker), null);
    assert.equal(f.document.getElementById('app').innerHTML, before);
  } finally { f.close(); }
});

test('verified Curated Home has one fixed Webflow header and retains the member strip and Gallery', () => {
  const f = fixture();
  try {
    f.install();
    const {document: doc, dom: {window}} = f;
    const selector = '[data-curated-site-header]';
    const host = doc.querySelector(selector);
    assert.equal(host.nextElementSibling.id, 'app');
    const bar = host.shadowRoot;
    assert.match(memberHomeHeaderStyle(), /\.hpfh-header\{position:fixed;inset:0 0 auto/);
    const link = bar.querySelector('link[rel="stylesheet"]');
    const logo = bar.querySelector('img');
    assert.equal(link.href, 'https://mmdbkk.com/my-mmd/profiles/home-2027.css');
    assert.equal(logo.src, 'https://mmdbkk.com/my-mmd/profiles/home-2027.svg');
    assert.equal(bar.querySelector('style'), null);
    assert.match(memberHomeHeaderLogo(), /^<svg .*width="1254"/);
    assert.doesNotMatch(memberHomeHeaderLogo(), /<script|\bon\w+\s*=|href="(?!#)/i);
    assert.equal(host.hidden, true);
    Object.defineProperty(link, 'sheet', { value: {} });
    link.dispatchEvent(new window.Event('load'));
    assert.equal(host.hidden, true);
    Object.defineProperty(logo, 'naturalWidth', { value: 1254 });
    logo.dispatchEvent(new window.Event('load'));
    assert.equal(host.hidden, false);
    assert.deepEqual([...bar.querySelectorAll('.hpfh-primary-nav a')].map(a => a.href), [
      'https://mmdbkk.com/profiles', 'https://mmdbkk.com/booking',
      'https://mmdbkk.com/member/liff?intent=signup&world=public', 'https://mmdbkk.com/my-mmd/',
    ]);
    assert.equal(bar.querySelector('a[href*="#mmd-services-overview"]').href,
      'https://mmdbkk.com/#mmd-services-overview');
    const button = bar.querySelector('button');
    const menu = bar.getElementById(button.getAttribute('aria-controls'));
    assert.equal(menu.hidden, true);
    button.click();
    assert.equal(menu.hidden, false);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    menu.querySelector('a').dispatchEvent(new window.KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
    assert.equal(menu.hidden, true);
    assert.equal(bar.activeElement, button);
    button.click();
    doc.body.dispatchEvent(new window.Event('pointerdown', {bubbles:true, composed:true}));
    assert.equal(menu.hidden, true);
    f.install();
    f.run('render(); render()');
    assert.equal(doc.querySelectorAll(selector).length, 1);
    assert.equal(doc.querySelector(selector), host);
    assert.ok(doc.querySelector('.next-mast'));
    assert.ok(doc.querySelector('.next-member-strip + [data-member-flush-nav]'));
    assert.equal(f.run('testState.networkCalls'), 0);
  } finally { f.close(); }
});

test('leaving verified Curated Home removes public navigation on the same render', () => {
  const f = fixture();
  try {
    f.install();
    const present = () => !!f.document.querySelector('[data-curated-site-header]');
    assert.equal(present(), true);
    for (const [key, other, back] of [
      ['RT.rt.session','checking','ok'], ['testState.view','membership',null],
      ['RT.rt.brand','sigil','curated'], ['RT.isCustomerApp',false,true],
    ]) {
      f.set(key, other);
      f.run('render()');
      assert.equal(present(), false, key);
      f.set(key, back);
      f.run('render()');
      assert.equal(present(), true, key);
    }
    f.run('history.pushState({}, "", "/member/liff"); render()');
    assert.equal(present(), false);
  } finally { f.close(); }
});

test('CURATED lists and errors share navigation without opening restricted content', async () => {
  const root = '/my-mmd/profiles';
  const options = { enabled: true, assetBase: '/my-mmd/_vfinal/' + release };
  for (const [scope, status, enabled] of [['public', 200, true], ['private', 200, false],
    ['public', 403, true], ['public', 404, true], ['private', 403, false], ['private', 503, false], ['public', 409, true], ['private', 409, false], ['public', 503, true]]) {
    for (const lang of ['th','en','zh']) {
      const url = 'https://mmdbkk.com' + root + '?scope=' + scope + '&lang=' + lang;
      const env = { MEMBER_PAGES_WORKER: { fetch: () => Response.json({ ok: true, scope, items: [] }, { status }) } };
      const response = await routeMemberFlushProfiles(new Request(url, {
        headers: { cookie: '__Host-mmd_liff_session=synthetic-member' },
      }), env, options);
      assert.equal(response.status, status);
      const dom = new JSDOM(await response.text(), { url, runScripts: 'outside-only' });
      try {
        const doc = dom.window.document;
        assert.equal(!!doc.querySelector('script[src="/my-mmd/profiles/entry.js"]'), enabled);
        assert.equal(!!doc.querySelector('main[data-curated-gallery]'), enabled);
        if (status === 403) {
          assert.equal(!!doc.querySelector('a[href*="view=status22"]'), enabled);
          assert.equal(doc.querySelector('[data-curated-recheck], dialog, .curated-flush-grid'), null);
        }
        if (status === 409) {
          assert.ok(doc.querySelector('[role="status"]'));
          assert.equal(doc.querySelector('dialog, .curated-flush-grid, [data-profile], [data-curated-flush-photo]'), null);
          const detail = await routeMemberFlushProfiles(new Request(url.replace('/profiles?', '/profiles/recModelFlush000001?'), {
            headers: { cookie: '__Host-mmd_liff_session=synthetic-member' },
          }), env, options);
          assert.equal(detail.status, 409);
          const detailBody = await detail.text();
          assert.equal(detailBody.includes('data-curated-gallery'), enabled);
          assert.equal(detailBody.includes('data-curated-recheck'), enabled);
          assert.doesNotMatch(detailBody, /<dialog|data-curated-flush-photo=/);
        }
        const before = doc.querySelector('main').innerHTML;
        vm.runInContext(script + script, dom.getInternalVMContext());
        const bars = doc.querySelectorAll('[data-curated-site-header]');
        assert.equal(bars.length, enabled ? 1 : 0);
        if (enabled && status === 409) {
          const retry = doc.querySelector('[data-curated-recheck]');
          assert.equal(retry.hidden, false);
          assert.ok(doc.querySelector('a[href*="view=status22"]'));
          assert.equal(doc.querySelector('main').innerHTML, before.replace(' hidden="" data-curated-recheck', ' data-curated-recheck'));
        } else {
          assert.equal(doc.querySelector('main').innerHTML, before);
        }
        assert.equal(doc.querySelectorAll('footer nav a').length, 3);
        if (!enabled) continue;
        assert.equal(bars[0].hidden, true);
        const shadow = bars[0].shadowRoot;
        const link = shadow.querySelector('link');
        const logo = shadow.querySelector('img');
        Object.defineProperty(logo, 'naturalWidth', { value: 1254 });
        logo.dispatchEvent(new dom.window.Event('load'));
        assert.equal(bars[0].hidden, true);
        Object.defineProperty(link, 'sheet', { value: {} });
        link.dispatchEvent(new dom.window.Event('load'));
        assert.equal(bars[0].hidden, false);
        shadow.querySelector('button').click();
        assert.equal(shadow.querySelector('.hpfh-mobile-menu').hidden, false);
        assert.equal(doc.querySelector('[data-member-flush-nav]'), null);
      } finally { dom.window.close(); }
    }
  }
});

test('only the public live detail mounts the header, with gallery back link and language preserved', async () => {
  const id = 'recModelFlush000001';
  for (const scope of ['public','private']) for (const lang of ['th','en','zh']) {
    const base = '/my-mmd/profiles';
    const profile_url = base + '/' + id + '?scope=' + scope;
    const url = 'https://mmdbkk.com' + profile_url + '&lang=' + lang;
    const item = { id, name: 'Fixture', profile_url, image_url: '/member/api/liff/flush-profiles/' + id + '/photo?scope=' + scope };
    const env = { MEMBER_PAGES_WORKER: { fetch: () => Response.json({ ok: true, scope, item }) } };
    const response = await routeMemberFlushProfiles(new Request(url, {
      headers: { cookie: '__Host-mmd_liff_session=synthetic-member' },
    }), env, { enabled: true, assetBase: '/my-mmd/_vfinal/' + release });
    assert.equal(response.status, 200);
    const dom = new JSDOM(await response.text(), { url, runScripts: 'outside-only' });
    try {
      const doc = dom.window.document;
      const original = doc.querySelector('main').innerHTML;
      vm.runInContext(script + script, dom.getInternalVMContext());
      assert.equal(doc.querySelectorAll('script[src="/my-mmd/profiles/entry.js"]').length, Number(scope === 'public'));
      assert.equal(doc.querySelectorAll('[data-curated-site-header]').length, Number(scope === 'public'));
      assert.equal(doc.querySelector('main').innerHTML, original);
      assert.equal(doc.querySelector('.back-link').getAttribute('href'), base + '?scope=' + scope + '&lang=' + lang);
      assert.ok(doc.querySelector('dialog'));
      assert.equal(doc.querySelector('.bar nav a[aria-current]').lang, lang);
    } finally { dom.window.close(); }
  }
});

test('recheck uses the existing profile read only after a click and never displays profile data', async () => {
  const url = 'https://mmdbkk.com/my-mmd/profiles?scope=public&lang=th';
  const env = { MEMBER_PAGES_WORKER: { fetch: () => Response.json({ ok:false }, { status:409 }) } };
  const response = await routeMemberFlushProfiles(new Request(url, {
    headers: { cookie: '__Host-mmd_liff_session=synthetic-member' },
  }), env, { enabled:true, assetBase:'/my-mmd/_vfinal/' + release });
  const dom = new JSDOM(await response.text(), { url, runScripts:'outside-only' });
  try {
    const doc = dom.window.document;
    const calls = [];
    let status = 404, reloads = 0;
    dom.window.fetch = async (path, options) => {
      calls.push({ path, options });
      return Response.json({ ok:status === 200, profile:'must-not-render' }, { status });
    };
    const context = dom.getInternalVMContext();
    context.testLocation = { protocol:'https:', hostname:'mmdbkk.com', pathname:'/my-mmd/profiles', reload:()=>reloads++ };
    vm.runInContext('(function(location){' + script + '})(testLocation)', context);
    assert.equal(calls.length, 0);
    const button = doc.querySelector('[data-curated-recheck]');
    for (status of [404, 503, 200]) {
      await Promise.all([button.onclick(),button.onclick()]);
      assert.equal(button.disabled, false);
      assert.equal(reloads, Number(status === 200));
      assert.equal(doc.querySelector('dialog, .thumbnail'), null);
      assert.doesNotMatch(doc.body.textContent, /must-not-render/);
    }
    assert.equal(calls.length, 3);
    for (const call of calls) {
      assert.equal(call.path, '/member/api/liff/profile');
      assert.equal(call.options.method, 'GET');
      assert.equal(call.options.credentials, 'same-origin');
      assert.equal(call.options.redirect, 'error');
    }
  } finally { dom.window.close(); }
});
