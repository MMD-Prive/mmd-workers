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
    assert.equal(payments.length, 1);
    if (payments.length) {
      assert.equal(payments[0].getAttribute('href'), '/qa/kenji-cta/resume/member/payments');
      assert.equal(payments[0].nextElementSibling.dataset.go, 'wallet');
      document.querySelector('nav button').textContent = 'TH';
      await settle();
      assert.equal(payments[0].textContent, 'ศูนย์การชำระเงิน');
      assert.equal(document.querySelectorAll('[data-sigil-payment]').length, 1);
      document.body.dataset.world = 'unknown';
      await settle();
      assert.equal(document.querySelector('[data-sigil-payment]'), null);
    }
    dom.window.close();
  });
}

test('Curated profile reuses only the authenticated Home summary and escapes its values',async()=>{
  const {curatedRuntime}=await import('./dist/hardlock-home.mjs');
  const {localFiles}=await import('./dist/next-lv-assets.mjs');
  const runtime=curatedRuntime(localFiles['next-runtime.js']);
  const render=runtime.slice(runtime.indexOf('function profile()'),runtime.indexOf('function coupons()'));
  const view=new Function('rt','load','head','esc','icon','btn',render+';return profile()');
  const rt={session:'ok',brand:'curated',qaHome:[{qaSummary:'QA',label:'Standard',date:'<May>'}]};
  const run=state=>view(state,()=>{throw Error('original provider')},()=>'',s=>s.replace('<','&lt;'),()=>'',()=>'');
  assert.match(run(rt),/Standard.*&lt;May>/);
  for(const patch of [{session:'checking'},{brand:'sigil'},{qaHome:[]},{qaReadError:'HTTP_403'},{qaHome:[{label:'Standard',date:'May'}]}]){
    assert.throws(()=>run({...rt,...patch}),/original provider/);
  }
});

test('Curated saved IDs remain scoped and only visible entries can reappear',async()=>{
  const {enhanceDiscovery}=await import('./dist/hardlock-home.mjs');
  const html='<html><head></head><body><section class="discovery"><div class="curated-flush-grid"><button data-curated-flush-photo="one">One</button></div><a class="model-card" href="?model=nova">Nova</a></section><section data-page="profile-nova"><h1>Nova</h1></section></body></html>';
  assert.equal(enhanceDiscovery(html,''),html);
  const dom=new JSDOM(html,{url:'https://local.test',runScripts:'outside-only'});
  const {document}=dom.window;
  const mount=(owner,source=html)=>{
    const page=new JSDOM(enhanceDiscovery(source,owner.repeat(64)));
    document.body.innerHTML=page.window.document.body.innerHTML;
    dom.window.eval(document.querySelector('script').textContent);
    page.window.close();
  };
  mount('a');
  document.querySelector('.cur-actions button').click();
  document.querySelector('[data-page] .cur-actions button:last-child').click();
  const counts=()=>[...document.querySelectorAll('.discovery .cur-shelf button')].map(b=>b.textContent.slice(-1));
  assert.deepEqual(counts(),['1','1']);
  mount('b');assert.deepEqual(counts(),['0','0']);
  mount('a');assert.deepEqual(counts(),['1','1']);
  document.querySelector('.cur-shelf button:last-child').click();
  document.querySelector('.cur-shelf + div button:last-child').click();
  assert.deepEqual(counts(),['1','0']);
  mount('a',html.replace('photo="one"','photo="other"'));
  assert.deepEqual(counts(),['0','0']);
  dom.window.close();
});

test('swipe changes the requested photo, revokes the old URL and never marks a denied item',async()=>{
  const {enhanceDiscovery}=await import('./dist/hardlock-home.mjs');
  const html='<html><head></head><body><div class="curated-flush-grid"><button data-curated-flush-photo="one">One</button><button data-curated-flush-photo="two">Two</button></div><dialog data-curated-flush-dialog><button>Back</button><span role="status" data-unavailable="denied"></span><img></dialog><script>(function curatedFlushGalleryScript(){})();</script></body></html>';
  const dom=new JSDOM(enhanceDiscovery(html,''),{url:'https://local.test',runScripts:'outside-only'});
  const w=dom.window,d=w.document,dialog=d.querySelector('dialog'),image=d.querySelector('img');
  const calls=[],revoked=[];
  dialog.showModal=()=>{dialog.open=true};
  dialog.setPointerCapture=()=>{};
  image.decode=async()=>{};
  w.URL.createObjectURL=()=>'blob:one';
  w.URL.revokeObjectURL=value=>revoked.push(value);
  w.fetch=async(url,opts)=>{
    calls.push([url.searchParams.get('new_model_photo'),opts.cache]);
    return calls.length===1?new Response('ok',{headers:{'content-type':'image/png'}}):new Response(null,{status:403});
  };
  w.eval(d.querySelector('script').textContent);
  d.querySelector('button').click();await settle();
  assert.equal(image.getAttribute('src'),'blob:one');
  dialog.onpointerdown({isPrimary:true,clientX:300,clientY:200,pointerId:1});
  dialog.onpointerup({clientX:20,clientY:190,pointerId:1});await settle();
  assert.deepEqual(calls,[['one','no-store'],['two','no-store']]);
  assert.deepEqual(revoked,['blob:one']);
  assert.equal(image.hasAttribute('src'),false);
  assert.equal(d.querySelector('[role=status]').textContent,'denied');
  assert.equal(d.querySelectorAll('.is-viewed').length,1);
  dom.window.close();
});

test('Flush profiles omit legacy publications and recheck the selected record before displaying details', async()=>{
  const {flushOnly,enhanceDiscovery}=await import('./dist/hardlock-home.mjs');
  const html='<html><head></head><body><section class="discovery"><div class="models"><a class="model-card" href="?model=nova">NOVA</a></div><div class="curated-flush-grid"><button data-curated-flush-photo="one">One</button></div></section><section class="subview" data-page="profile-nova"><h1>NOVA</h1></section></body></html>';
  assert.doesNotMatch(flushOnly(html),/nova/i);
  const dom=new JSDOM(enhanceDiscovery(flushOnly(html),'a'.repeat(64)),{url:'https://local.test',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.()};
  let allowed=false;
  const calls=[];
  w.fetch=async(url,opts)=>{
    calls.push([url.searchParams.get('new_model_photo'),opts.redirect,opts.cache]);
    return allowed?new Response('ok',{headers:{'content-type':'image/png'}}):new Response(null,{status:403});
  };
  w.eval(d.querySelector('script').textContent);
  d.querySelector('.cur-info').click();await settle();
  assert.equal(d.querySelector('dialog h2'),null);
  d.querySelector('dialog').close();allowed=true;
  d.querySelector('.cur-info').click();await settle();
  assert.equal(d.querySelector('dialog h2').textContent,'One');
  assert.deepEqual(calls,[['one','error','no-store'],['one','error','no-store']]);
  d.querySelector('dialog .cur-actions button').click();
  assert.equal(d.querySelector('.cur-tile .cur-actions button').getAttribute('aria-pressed'),'true');
  dom.window.close();
});
