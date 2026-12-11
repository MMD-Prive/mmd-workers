'use strict';
// Presentation only. Run after the staging runtime has applied its existing guards.
(() => {
  const art = {
    'sigil-home': ['home', 'Kenji เปิดประตูต้อนรับในห้องรับรอง SĪGIL'],
    renew: ['renew', 'Kenji เปิดแฟ้มสมาชิกในห้องรับรอง SĪGIL'],
    history: ['history', 'Kenji จัดแฟ้มประวัติในห้องรับรอง SĪGIL'],
  };
  const originalRender = render;
  function applySkin() {
    delete app.dataset.sigilLv15;
    if (world !== 'sigil' || RT.rt.session !== 'ok') return;
    const view = app.dataset.view;
    if (!Object.hasOwn(art, view)) return;
    const [key, alt] = art[view];
    const isHome = key === 'home';
    const main = app.querySelector('main');
    const homeHero = main?.querySelector('.next-private-hero > img');
    if (!main || (isHome && !homeHero)) return;
    const picture = document.createElement('picture');
    picture.className = 'sigil-lv15-art';
    const source = document.createElement('source');
    source.type = 'image/webp';
    source.media = '(max-width: 520px)';
    const assetBase = '/my-mmd-next-lv/lv15/sigil/';
    source.srcset = `${assetBase}kenji-sigil-${key}-mobile-v1.webp`;
    const image = document.createElement('img');
    image.alt = isHome ? rtMemberText(alt, rtLang()) : alt;
    image.decoding = 'async';
    image.src = `${assetBase}kenji-sigil-${key}-desktop-v1.webp`;
    if (isHome) image.fetchPriority = 'high';
    picture.append(source, image);
    if (isHome) homeHero.replaceWith(picture);
    else {
      const frame = document.createElement('div');
      frame.className = 'sigil-lv15-frame';
      frame.append(picture);
      main.prepend(frame);
    }
    app.dataset.sigilLv15 = key;
  }
  render = function (...args) {
    const result = originalRender.apply(this, args);
    applySkin();
    return result;
  };
  applySkin();
})();
