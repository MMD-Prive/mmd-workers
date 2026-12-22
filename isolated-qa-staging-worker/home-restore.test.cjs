const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
before(async () => { (await import('./scripts/build-artifact.mjs')).build(); });
const settle = () => new Promise(resolve => setImmediate(resolve));

for (const world of ['curated', 'sigil']) {
  test('Restore Home without replacing controls: ' + world, async () => {
    const { skin } = await import('./dist/hardlock-home.mjs');
    const release = 'a'.repeat(64);
    const url = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/my-mmd/_vfinal/' + release + '/next-lv.js';
    const response = await skin(new Request(url), {
      QA_ENABLED: 'true', MY_MMD_VFINAL_STAGING_RELEASE: release,
      MY_MMD_VFINAL_STAGING_ORIGIN: { fetch: async () => new Response('window.loaded = true', {
        headers: { 'x-mmd-next-lv-release': release }
      }) }
    });
    assert.equal(response.status, 200);
    const dom = new JSDOM(`<body data-world="${world}"><div id="app" class="next-lv" data-view="${world === 'sigil' ? 'sigil-home' : 'home'}">
      <nav class="rt-lang"><button aria-pressed="true">TH</button></nav>
      <main><section class="next-home-hero"></section><section class="next-member-strip"></section>
      <button data-go="booking">Book</button></main></div></body>`, {runScripts:'outside-only'});
    const { document } = dom.window;
    const card = document.querySelector('.next-member-strip');
    const booking = document.querySelector('[data-go="booking"]');
    let clicks = 0;
    booking.onclick = () => clicks++;
    dom.window.eval(await response.text());
    await settle();
    assert.equal(dom.window.loaded, true);
    assert.equal(document.querySelector('.next-home-hero').previousElementSibling, card);
    for (const [lang,label] of [['TH','นายแบบใหม่'],['EN','New models'],['ZH','新加入的模特']]) {
      document.querySelector('nav button').textContent = lang;
      await settle();
      const links = document.querySelectorAll('[data-qa-new-models]');
      assert.equal(links.length, world === 'curated' ? 1 : 0);
      if (links.length) {
        assert.equal(links[0].textContent.trim(), label + '  →');
        assert.equal(links[0].getAttribute('href'), '/my-mmd/home?view=discovery');
      }
    }
    document.querySelector('[data-go="booking"]').click();
    assert.equal(clicks, 1);
    document.querySelector('#app').dataset.view = 'menu';
    document.querySelector('main').innerHTML = '<div class="next-fold-body"><button data-go="wallet">Wallet</button></div>';
    await settle();
    const payments = document.querySelectorAll('[data-sigil-payment]');
    assert.equal(payments.length, world === 'sigil' ? 1 : 0);
    if (payments.length) {
      assert.equal(payments[0].getAttribute('href'), '/qa/kenji-cta/resume/member/payments');
      assert.equal(payments[0].nextElementSibling.dataset.go, 'wallet');
      document.querySelector('nav button').textContent = 'TH';
      await settle();
      assert.equal(payments[0].textContent, 'ศูนย์การชำระเงิน');
      assert.equal(document.querySelectorAll('[data-sigil-payment]').length, 1);
      document.body.dataset.world = 'curated';
      await settle();
      assert.equal(document.querySelector('[data-sigil-payment]'), null);
    }
    dom.window.close();
  });
}
