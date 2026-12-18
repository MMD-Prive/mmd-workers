import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('./confirmation-compact-v1.js', import.meta.url), 'utf8');

function preview(t, slug, html) {
  const dom = new JSDOM('<html lang="th"><body>' + html + '</body></html>', {
    url: 'https://example.invalid/sigil/confirm/' + slug,
    runScripts: 'outside-only', pretendToBeVisual: true,
  });
  // Disconnect before JSDOM removes the document during teardown.
  const observers = [];
  dom.window.MutationObserver = class extends dom.window.MutationObserver {
    constructor(callback) {
      super(callback);
      observers.push(this);
    }
  };
  t.after(() => {
    for (const observer of observers) observer.disconnect();
    dom.window.close();
  });
  const { document } = dom.window;
  const load = () => dom.window.eval(source);
  const tick = () => new Promise(resolve => dom.window.requestAnimationFrame(() =>
    dom.window.requestAnimationFrame(resolve)));
  return { document, load, tick };
}

test('Member keeps the original pricing and consent controls, even after a second load', t => {
  const { document, load } = preview(t, 'job-confirmation',
    '<main id="mmd-job-confirm-v16"><div class="mjc16__grid"><section class="mjc16__card--job"></section>' +
    '<section class="mjc16__card--pricing"><b data-c-balance>฿5,000</b><input type="checkbox"></section></div></main>');
  const consent = document.querySelector('input');
  consent.checked = true;
  load();
  load();
  assert.equal(document.querySelectorAll('#mmd-confirmation-compact').length, 1);
  assert.equal(document.querySelectorAll('details').length, 1);
  assert.equal(document.querySelector('details').open, false);
  assert.equal(document.querySelector('input'), consent);
  assert.ok(consent.checked);
  assert.equal(document.querySelector('[data-c-balance]').closest('details'), null);
});

test('Payment keeps the reason and balance visible, including after a language change', async t => {
  const { document, load, tick } = preview(t, 'payment-confirmation',
    '<section class="mpc-quote-layout"><section class="mpc-quote-cover"><h2>รายละเอียดงาน</h2></section>' +
    '<section class="mpc-quote-cover"><dl><div>10000</div><div>−2000</div><div>8000</div><div>5000</div></dl>' +
    '<details><summary>รายละเอียด</summary><dl><div><dt>รายละเอียดส่วนลด</dt><dd>โปรโมชัน</dd></div>' +
    '<div><dt>บริการ</dt></div></dl></details></section></section>');
  load();
  const rows = document.querySelector('.mpc-quote-cover:last-child > dl');
  assert.equal(rows.children[2].querySelector('dd').textContent, 'โปรโมชัน');
  assert.equal(rows.lastElementChild.textContent, '5000');
  assert.equal(rows.closest('details'), null);
  document.querySelector('h2').textContent = 'Job details';
  await tick();
  assert.equal(document.querySelector('summary').textContent, 'Job details');
  assert.equal(rows.querySelectorAll('[data-reason]').length, 1);
});

test('Model keeps the map with job details and updates payout labels on runtime changes', async t => {
  const { document, load, tick } = preview(t, 'job-model',
    '<main id="mmd-model-confirm-v15"><div class="mm15__rows"></div><a data-m-map></a>' +
    '<section data-m-payout-breakdown-rows><small>6,000 THB · ปรับ −500 THB</small></section></main>');
  load();
  await tick();
  assert.ok(document.querySelector('details [data-m-map]'));
  assert.equal(document.querySelector('.rate-info').closest('details'), null);
  assert.match(document.querySelector('.rate-info').textContent, /Standard Rate6,000 THB.*−500 THB/);
  document.querySelector('small').textContent = '6,000 THB · ปรับ +250 THB';
  await tick();
  assert.equal(document.querySelectorAll('.rate-info').length, 1);
  assert.match(document.querySelector('.rate-info').textContent, /\+250 THB/);
  document.documentElement.lang = 'en';
  await tick();
  assert.equal(document.querySelector('[data-pricing-source], .rate-info'), null);
});

test('Unrelated pages stay untouched', t => {
  const { document, load } = preview(t, 'elsewhere', '<div data-session-tracker></div>');
  load();
  assert.equal(document.querySelector('style, details'), null);
});

test('Model keeps each runtime net visible next to its rate and adjustment', async t => {
  const { document, load, tick } = preview(t, 'job-model',
    '<main id="mmd-model-confirm-v15" data-confirm-surface="private"><section data-m-payout-breakdown-rows>' +
    '<div><span>PN</span><strong>3,500 THB</strong><small>4,000 THB · ปรับ −500 THB</small></div>' +
    '<div><span>Extra</span><strong>2,500 THB</strong><small>2,000 THB · ปรับ +500 THB</small></div>' +
    '</section></main>');
  const nets = [...document.querySelectorAll('strong')];
  load();
  await tick();
  for (const surface of ['private', 'curated']) {
    document.querySelector('main').dataset.confirmSurface = surface;
    assert.equal(document.querySelectorAll('.rate-info').length, 2);
    for (const net of nets) {
      assert.ok(net.isConnected);
      assert.notEqual(document.defaultView.getComputedStyle(net).display, 'none');
    }
    assert.deepEqual(nets.map(el => el.textContent), ['3,500 THB', '2,500 THB']);
  }
});

test('the same Compact set also loads on the Job Partner confirmation route', (t) => {
  const { document, load } = preview(t, 'job-partner', '<main></main>');
  load();
  assert.ok(document.getElementById('mmd-confirmation-compact'));
});

test('a payment fold added by another runtime keeps its own label', async (t) => {
  const { document, load, tick } = preview(t, 'job-confirmation',
    '<div id="mmd-job-confirm-v16"><details class="confirmation-fold" data-mmd-payment-fold="1"><summary>ชำระมัดจำ · QR / เลขบัญชี / บัตร</summary><section>x</section></details></div>');
  load(); await tick();
  assert.equal(document.querySelector('[data-mmd-payment-fold] summary').textContent, 'ชำระมัดจำ · QR / เลขบัญชี / บัตร');
});
