;(() => {
  function refresh() {
    const app = document?.querySelector('#app.next-lv:is([data-view="home"],[data-view="sigil-home"])');
    const hero = app?.querySelector('main .next-home-hero');
    if (!hero) return;
    const card = hero.parentElement.querySelector(':scope > .next-member-strip');
    if (card && hero.previousElementSibling !== card) hero.before(card);
    let link = app.querySelector('[data-qa-new-models]');
    if (app.dataset.view !== 'home' || document.body.dataset.world !== 'curated') {
      link?.remove();
      return;
    }
    if (!link) {
      link = document.createElement('a');
      link.dataset.qaNewModels = '';
      link.href = '/my-mmd/home?view=discovery';
      hero.after(link);
    }
    const lang = app.querySelector('.rt-lang [aria-pressed="true"]')?.textContent.trim();
    const label = ({ EN:'New models', ZH:'新加入的模特' }[lang] || 'นายแบบใหม่') + '  →';
    if (link.textContent !== label) link.textContent = label;
  }
  new MutationObserver(refresh).observe(document.documentElement, {childList:true,subtree:true,attributes:true,attributeFilter:['data-view','data-world','aria-pressed']});
  refresh();
})();
