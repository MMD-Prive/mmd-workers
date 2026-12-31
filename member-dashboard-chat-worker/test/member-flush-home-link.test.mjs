import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { memberFlushHomeLinkScript, curatedHeaderCss, curatedAccessCss } from '../src/member-flush-home-link.js';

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
    assert.equal(bar.querySelector('link[rel=stylesheet]').getAttribute('href'), '/my-mmd/profiles/curated-header.css');
    assert.match(curatedHeaderCss, /\.hpfh-header\{position:fixed;inset:0 0 auto/);
    assert.match(bar.querySelector('img').src, /brand\/mmd-2027\.webp$/);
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


// The pinned unauthenticated entry is a fragment without a mast or main.
test('Curated required entry keeps the original LINE controls and locale across rerenders', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url:'https://mmdbkk.com'+home+'?view=entry&world=curated', runScripts:'outside-only'
  });
  const run = code => vm.runInContext(code,dom.getInternalVMContext());
  try {
    run(`
    const app = document.getElementById('app');
    const RT = {isCustomerApp:true, isIsolatedQa:false, rt:{session:'required',brand:null}};
    const display = { view:'entry', world:'curated', lang:'th', clicks:0 };
    const icon = () => '<svg class="icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>';
    function render(){
      document.documentElement.dataset.mmdApp='2027';
      document.documentElement.lang=display.lang;
      document.body.dataset.world=display.world;
      app.className='next-lv';
      app.dataset.view=display.view;
      const en=display.lang==='en';
      app.innerHTML='<nav class="rt-lang"><button data-rt-lang="th" aria-pressed="'+!en+'">TH</button><button data-rt-lang="en" aria-pressed="'+en+'">EN</button></nav>'
        +'<div class="page-head"><div class="eyebrow">MEMBER ACCESS</div><h1>ยืนยันผ่าน LINE ก่อน</h1><p>เพื่อดูข้อมูลที่เป็นของคุณ</p></div>'
        +'<a class="primary" href="https://liff.line.me/example" rel="noopener">'+(en?'Verify with LINE':'ยืนยันผ่าน LINE')+icon()+'</a>'
        +'<button class="secondary" data-go="entry">'+(en?'Back to start':'กลับหน้าเปิด')+icon()+'</button>';
      for(const b of app.querySelectorAll('[data-rt-lang]')) b.onclick=()=>{display.lang=b.dataset.rtLang;render()};
      app.querySelector('.secondary').onclick=()=>display.clicks++;
      app.querySelector('a.primary').onclick=e=>e.preventDefault();
    }
    render();
    `);
    const d=dom.window.document;
    const line=d.querySelector('a.primary'), back=d.querySelector('button.secondary'), nav=d.querySelector('.rt-lang');
    const bar='[data-curated-site-header][data-access]';
    const panel='main[data-curated-access]';
    run(script);
    assert.ok(d.querySelector(bar).shadowRoot.querySelector('header'));
    assert.equal(d.querySelector(panel+' link').getAttribute('href'),'/my-mmd/profiles/curated-access.css');
    assert.match(curatedAccessCss,/--accent:#263b50/);
    assert.equal(d.querySelector(panel+' a.primary'),line);
    assert.equal(line.getAttribute('href'),'https://liff.line.me/example');
    assert.equal(d.querySelector(panel+' .rt-lang'),nav);
    back.click();
    assert.equal(run('display.clicks'),1);
    nav.querySelector('[data-rt-lang="en"]').click();
    assert.equal(d.querySelector('h1').textContent,'Verify with LINE');
    assert.equal(d.querySelectorAll(bar).length,1);
    assert.equal(d.querySelectorAll(panel).length,1);
    d.querySelector('[data-rt-lang="th"]').click();
    assert.equal(d.querySelector('h1').textContent,'ยืนยันผ่าน LINE ก่อน');
    assert.equal(d.querySelector(marker),null);
    for (const [target,other,restore] of [
      ['display.world','sigil','curated'],['display.view','home','entry'],
      ['RT.rt.brand','sigil',null],['RT.rt.session','checking','required'],['RT.rt.session','ok','required'],
      ['RT.isIsolatedQa',true,false],['RT.isCustomerApp',false,true],
    ]) {
      run(target+'='+JSON.stringify(other)+';render()');
      assert.equal(d.querySelector(bar+','+panel),null,target);
      run(target+'='+JSON.stringify(restore)+';render()');
      assert.ok(d.querySelector(panel),target);
    }
  } finally { dom.window.close(); }
});
