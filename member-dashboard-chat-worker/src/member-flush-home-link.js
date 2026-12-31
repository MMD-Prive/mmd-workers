// Served as a separate same-origin script after the pinned V Final scripts.
// Keep this function self-contained: the gateway serializes it for entry.js.
export function memberFlushHomeLinkScript() {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined'
    || typeof RT === 'undefined' || typeof render !== 'function'
    || RT.isCustomerApp !== true || RT.isIsolatedQa === true
    || location.protocol !== 'https:' || !['mmdbkk.com', 'www.mmdbkk.com'].includes(location.hostname)
    || !/^\/my-mmd\/_vfinal\/[a-f0-9]{64}\/_home$/.test(location.pathname)
    || render.memberFlushHomeLinkInstalled === true) return;

  const marker = '[data-member-flush-nav]';
  const copy = {
    th: ['นายแบบใหม่', 'ดูโปรไฟล์'],
    en: ['New models', 'View profiles'],
    zh: ['新模特', '查看资料'],
  };

  // Webflow Home (68f879d646d2f4e2ab186ef1), 31 Dec 2026. Isolate the
  // public navigation from the app's own menu, locale and delegated events.
  let siteBar;
  function syncSiteHeader(root, visible) {
    if (siteBar && (!visible || siteBar.host.nextElementSibling !== root)) {
      siteBar.cleanup();
      siteBar = undefined;
    }
    if (!visible || siteBar || !root?.parentNode) return;
    const host = document.createElement('div');
    host.setAttribute('data-curated-site-header', '');
    const shadow = host.attachShadow({ mode: 'open' });
    // Services lives on the public site. Relative anchors resolve against
    // the V Final release base in the app, so all destinations are absolute.
    shadow.innerHTML = `<style>
:host{all:initial;display:block;--edge:clamp(16px,3.5vw,52px);--safe:env(safe-area-inset-top,0px);--bar:59px;block-size:calc(var(--bar) + var(--safe));font:400 16px/1.6 Seed,Thonburi,system-ui,sans-serif}
*{box-sizing:border-box}
button,a{color:inherit;font:inherit;text-decoration:none;cursor:pointer}
button{background:none;padding:0}
:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.hpfh-header{position:fixed;inset:0 0 auto;z-index:45;padding-top:var(--safe);color:#fff8ef;background:linear-gradient(110deg,#44212a,#662d37 66%,#44212a);border-bottom:1px solid #d6b57a66}
.hpfh-header-inner{margin:auto;max-width:1440px;padding:4px var(--edge);min-height:58px;display:flex;align-items:center;gap:12px;justify-content:space-between}
.hpfh-header .bh-mark{display:flex;align-items:center;gap:10px;flex:none;min-width:0}
.hpfh-header .bh-gold-mark{width:46px;height:46px;object-fit:contain;display:block}
.hpfh-header .bh-brand-name{font-size:11px;font-weight:600;letter-spacing:.17em;color:#e1c39b}
.hpfh-header .hpfh-nav{display:flex;gap:clamp(12px,2vw,26px);align-items:center;margin-left:auto;font-size:14px}
.hpfh-header .hpfh-nav a{min-height:44px;display:flex;align-items:center;white-space:nowrap}
.hpfh-header a:hover{color:#e1c39b}
.hpfh-menu-button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;flex:0 0 44px;width:44px;height:44px;border:1px solid #d9c19b40;border-radius:50%}
.hpfh-menu-button span{width:17px;height:1px;background:currentColor;transition:transform .2s}
.hpfh-menu-button[aria-expanded="true"] span:first-child{transform:translateY(3.5px) rotate(45deg)}
.hpfh-menu-button[aria-expanded="true"] span:last-child{transform:translateY(-3.5px) rotate(-45deg)}
.hpfh-mobile-menu{position:absolute;top:100%;right:var(--edge);width:min(340px,calc(100vw - 2 * var(--edge)));max-height:calc(100vh - 72px);max-height:calc(100dvh - 72px - var(--safe) - env(safe-area-inset-bottom,0px));overscroll-behavior:contain;overflow:auto;background:#fff8ec;color:#261a19;box-shadow:0 18px 48px #150b145c;border:1px solid #d6bc98;border-radius:0 0 15px 15px;padding:8px 15px}
.hpfh-mobile-menu nav{display:grid}
.hpfh-mobile-menu nav a{display:flex;align-items:center;justify-content:space-between;min-height:44px;border-bottom:1px solid #d6bc9866;font-size:15px}
.hpfh-mobile-menu nav a:after{content:"↗";color:#8a6142}
.hpfh-mobile-menu nav a:last-child{border-bottom:0}
@media(max-width:800px){
:host{--bar:55px}
.hpfh-header-inner{min-height:54px;padding-block:3px}
.hpfh-header .bh-gold-mark{width:40px;height:40px}
.hpfh-header .bh-brand-name{font-size:10px}
.hpfh-header .hpfh-nav{display:none}
.hpfh-header .hpfh-nav a{font-size:13px}
.hpfh-menu-button{height:44px}
.hpfh-mobile-menu{right:var(--edge)}
}
.hpfh-mobile-menu nav a:hover{color:#704726}
@media(prefers-reduced-motion:reduce){.hpfh-menu-button span{transition:none}}
</style>
<header class="hpfh-header" data-hpfh-header data-hpf-hidden="false">
 <div class="hpfh-header-inner"><a class="bh-mark" href="https://mmdbkk.com/" aria-label="MMD Privé Home"><img class="bh-gold-mark" src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2c9cd4ef022c4ef32daa38_hp-festive-logo-gold.svg" alt="" width="48" height="48"><span class="bh-brand-name" lang="en">MMD PRIVÉ</span></a>
 <nav class="hpfh-nav hpfh-primary-nav" aria-label="MMD Privé main navigation"><a href="https://mmdbkk.com/profiles">Profiles</a><a href="https://mmdbkk.com/booking">ส่งคำขอ</a><a href="https://mmdbkk.com/member/liff?intent=signup&amp;world=public">Membership</a><a href="https://mmdbkk.com/my-mmd/">My MMD</a></nav>
 <button class="hpfh-menu-button" data-hpfh-menu-button type="button" aria-label="เปิดเมนู" aria-expanded="false" aria-controls="hpfh-mobile-menu"><span></span><span></span></button>
 </div><div class="hpfh-mobile-menu" data-hpfh-mobile-menu id="hpfh-mobile-menu" hidden inert><nav aria-label="Mobile navigation"><a href="https://mmdbkk.com/">Home</a><a href="https://mmdbkk.com/profiles">Profiles</a><a href="https://mmdbkk.com/#mmd-services-overview">Services</a><a href="https://mmdbkk.com/tmib">TMIB</a><a href="https://mmdbkk.com/member/liff?intent=signup&amp;world=public">Membership</a><a href="https://mmdbkk.com/apply/public-model">ร่วมงานกับ MMD</a><a href="https://mmdbkk.com/partner/apply">ร่วมเป็นพาร์ตเนอร์</a><a href="https://mmdbkk.com/my-mmd/">My MMD</a><a href="https://t.me/per_mmd">Contact</a></nav></div>
</header>`;
    const trigger = shadow.querySelector('button');
    const menu = shadow.querySelector('.hpfh-mobile-menu');
    function toggle(open, restore = false) {
      trigger.setAttribute('aria-expanded', String(open));
      trigger.setAttribute('aria-label', open ? 'ปิดเมนู' : 'เปิดเมนู');
      menu.hidden = !open;
      menu.inert = !open;
      if (restore) trigger.focus();
    }
    function outside(event) {
      if (!menu.hidden && !event.composedPath().includes(host)) toggle(false);
    }
    trigger.addEventListener('click', () => toggle(menu.hidden));
    shadow.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !menu.hidden) {
        event.stopPropagation();
        toggle(false, true);
      }
    });
    shadow.addEventListener('click', event => {
      if (event.target.closest('a')) toggle(false);
    });
    root.before(host);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    siteBar = { host, cleanup() {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      host.remove();
    } };
  }

  function applyLink() {
    const root = document.getElementById('app');
    if (!root) return syncSiteHeader(null, false);
    const old = [...root.querySelectorAll(marker)];
    const state = RT.rt;
    const scope = state?.brand === 'curated' && root.dataset.view === 'home' ? 'public'
      : state?.brand === 'sigil' && root.dataset.view === 'sigil-home'
        && state.membership?.data?.access === 'granted' ? 'private' : '';
    const expectedWorld = scope === 'private' ? 'sigil' : 'public';
    const strip = root.querySelector('main > .next-member-strip');
    if (RT.isCustomerApp !== true || RT.isIsolatedQa === true || state?.session !== 'ok' || !scope
      || document.documentElement.dataset.mmdApp !== '2027'
      || document.documentElement.dataset.mmdWorld !== expectedWorld
      || !root.classList.contains('next-lv') || !strip) {
      syncSiteHeader(root, false);
      old.forEach(link => link.remove());
      return;
    }
    const locale = document.documentElement.lang;
    const lang = locale === 'en' ? 'en' : /^zh(?:-|$)/i.test(locale) ? 'zh' : 'th';
    const link = old.shift() || document.createElement('a');
    old.forEach(extra => extra.remove());
    link.className = 'row';
    link.setAttribute('data-member-flush-nav', '');
    link.setAttribute('href', '/my-mmd/profiles?scope=' + scope + '&lang=' + lang);
    const label = document.createElement('span');
    label.append(document.createTextNode(copy[lang][0]));
    const detail = document.createElement('small');
    detail.textContent = copy[lang][1];
    label.append(detail);
    link.replaceChildren(label);
    // Use the original V Final icon, with no new stylesheet or click handler.
    if (typeof icon === 'function') link.insertAdjacentHTML('beforeend', icon('arrow'));
    strip.after(link);
    syncSiteHeader(root, scope === 'public' && /^\/my-mmd\/_vfinal\/[a-f0-9]{64}\/_home$/.test(location.pathname));
  }

  const previousRender = render;
  function withFlushHomeLink(...args) {
    const result = previousRender.apply(this, args);
    // A navigation enhancement must never interrupt the existing Home render.
    try { applyLink(); } catch {}
    return result;
  }
  Object.defineProperty(withFlushHomeLink, 'memberFlushHomeLinkInstalled', { value: true });
  render = withFlushHomeLink;
  try { applyLink(); } catch {}
}
