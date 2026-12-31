// Webflow Home 68f879d646d2f4e2ab186ef1. Match the signed-in Home header.
// This file is pinned by commit and SRI on the listed Webflow pages only.
(() => {
  'use strict';
  const paths = new Set([
    "/services/companion",
    "/public/access",
    "/promotion/6-years-care-back",
    "/promotion/double-moment",
    "/apply/public-model",
    "/partner/apply",
    "/partner/working-guide",
    "/rules",
    "/rules/customer",
    "/privacy-policy",
    "/terms",
    "/journal",
    "/behind-the-story",
    "/per",
    "/hello",
    "/tmib/hito",
    "/tmib/hiro",
    "/tmib/hima",
    "/tmib/hiei",
    "/profiles",
    "/booking",
    "/pay/membership",
    "/hall",
    "/trustme",
    "/tmib",
    "/tmib/stories"
  ]);
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (!['mmdbkk.com', 'www.mmdbkk.com'].includes(location.hostname) || !paths.has(path)) return;
  function mount() {
    if (!document.body || document.querySelector('[data-mmd-home-bar]')) return;
    const host = document.createElement('div');
    host.setAttribute('data-mmd-home-bar','');
    const shadow = host.attachShadow({mode:'open'});
    shadow.innerHTML = `<style>
:host{all:initial;display:block;--edge:clamp(16px,3.5vw,52px);--safe:env(safe-area-inset-top,0px);--bar:59px;flex:none;inline-size:100%;block-size:calc(var(--bar) + var(--safe));font:400 16px/1.6 Seed,Thonburi,system-ui,sans-serif}
*{box-sizing:border-box}
button,a{color:inherit;font:inherit;text-decoration:none;cursor:pointer}
button{background:none;padding:0}
:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.hpfh-header{position:fixed;inset:0 0 auto;z-index:140;padding-top:var(--safe);color:#fff8ef;background:linear-gradient(110deg,#44212a,#662d37 66%,#44212a);border-bottom:1px solid #d6b57a66}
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
.languages{display:flex;gap:12px;border-bottom:1px solid #d6bc9866}
.languages button{min-width:44px;min-height:44px;font-size:14px}
.languages button[aria-pressed=true]{color:#762638;font-weight:bold;text-decoration:underline}
@media(min-width:801px){.hpfh-mobile-menu [data-request]{display:none}}
</style>
<header class="hpfh-header" data-hpfh-header data-hpf-hidden="false">
 <div class="hpfh-header-inner"><a class="bh-mark" href="https://mmdbkk.com/" aria-label="MMD Privé Home"><img class="bh-gold-mark" src="https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6b2c9cd4ef022c4ef32daa38_hp-festive-logo-gold.svg" alt="" width="48" height="48"><span class="bh-brand-name" lang="en">MMD PRIVÉ</span></a>
 <nav class="hpfh-nav hpfh-primary-nav" aria-label="MMD Privé main navigation"><a href="https://mmdbkk.com/profiles">Profiles</a><a data-request href="https://mmdbkk.com/booking">ส่งคำขอ</a><a href="https://mmdbkk.com/member/liff?intent=signup&amp;world=public">Membership</a><a href="https://mmdbkk.com/my-mmd/">My MMD</a></nav>
 <button class="hpfh-menu-button" data-hpfh-menu-button type="button" aria-label="เปิดเมนู" aria-expanded="false" aria-controls="hpfh-mobile-menu"><span></span><span></span></button>
 </div><div class="hpfh-mobile-menu" data-hpfh-mobile-menu id="hpfh-mobile-menu" hidden inert><nav aria-label="Mobile navigation"><a href="https://mmdbkk.com/">Home</a><a href="https://mmdbkk.com/profiles">Profiles</a><a data-request href="https://mmdbkk.com/booking">ส่งคำขอ</a><a href="https://mmdbkk.com/#mmd-services-overview">Services</a><a href="https://mmdbkk.com/tmib">TMIB</a><a href="https://mmdbkk.com/member/liff?intent=signup&amp;world=public">Membership</a><a href="https://mmdbkk.com/apply/public-model">ร่วมงานกับ MMD</a><a href="https://mmdbkk.com/partner/apply">ร่วมเป็นพาร์ตเนอร์</a><a href="https://mmdbkk.com/my-mmd/">My MMD</a><a href="https://t.me/per_mmd">Contact</a></nav></div>
</header>`;
    const trigger = shadow.querySelector('.hpfh-menu-button');
    const menu = shadow.querySelector('.hpfh-mobile-menu');
    const nav = menu.querySelector('nav');
    const early = ['/profiles','/booking','/pay/membership','/hall','/trustme','/tmib','/tmib/stories'].includes(path);
    if (early) {
      const hall = document.createElement('a');
      hall.href = 'https://mmdbkk.com/hall';
      hall.textContent = 'Hall';
      nav.querySelector('a[href$="/tmib"]').before(hall);
    }
    for (const a of shadow.querySelectorAll('a[data-request]')) {
      if (path === '/profiles') a.href = 'https://mmdbkk.com/booking?from=profiles';
      if (path === '/booking' && document.getElementById('mmd-request')) {
        a.href = '#mmd-request';
        a.addEventListener('click', event => {
          const target = document.getElementById('mmd-request');
          if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (location.hash !== '#mmd-request') history.pushState(null,'','#mmd-request');
          target.setAttribute('tabindex','-1');
          target.focus({preventScroll:true});
          target.scrollIntoView({block:'start'});
        });
      }
    }
    // The original controls retain all Webflow listeners and locale state.
    const nativeLang = () => [...document.querySelectorAll('.pmx-langs button,.bk-lang button')];
    function languages() {
      const buttons = nativeLang();
      if (!buttons.length) return;
      const group = document.createElement('div');
      group.className = 'languages';
      buttons.forEach((item,i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = item.textContent.trim();
        btn.setAttribute('aria-pressed',String(item.getAttribute('aria-pressed') === 'true' || item.matches('.active,.is-active,.on')));
        btn.onclick = () => { nativeLang()[i]?.click(); toggle(false,true); };
        group.append(btn);
      });
      menu.querySelector('.languages')?.remove();
      menu.prepend(group);
    }
    function toggle(open, restore = false) {
      if (open) languages();
      trigger.setAttribute('aria-expanded',String(open));
      trigger.setAttribute('aria-label',open?'ปิดเมนู':'เปิดเมนู');
      menu.hidden = !open;
      menu.inert = !open;
      if (restore) trigger.focus();
    }
    trigger.onclick = () => toggle(menu.hidden);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !menu.hidden) toggle(false,true);
    });
    for (const name of ['pointerdown','focusin']) {
      document.addEventListener(name,e => {
        if (!menu.hidden && !e.composedPath().includes(host)) toggle(false);
      },true);
    }
    shadow.addEventListener('click',e=>{if(e.target.closest('a')) toggle(false);});
    // Leave each page's local navigation and form controls in place.
    // Only the seven legacy global bars and their spacers are superseded.
    const style = document.createElement('style');
    style.textContent = `
html:root:has(body > [data-mmd-home-bar]){scroll-padding-top:calc(70px + env(safe-area-inset-top,0px))!important}
html:root[data-mmd-public-lv3]{--mmd5-header-height:calc(59px + env(safe-area-inset-top,0px))!important}
body .dm-skip:focus{top:calc(68px + env(safe-area-inset-top,0px))!important}
body > [data-mmd-home-bar]{display:block!important;position:relative!important;z-index:140!important;transform:none!important;overflow:visible!important}
.mc10-nav{top:calc(55px + env(safe-area-inset-top,0px))!important}
@media(min-width:801px){.mc10-nav{top:calc(59px + env(safe-area-inset-top,0px))!important}}
`;
    if (early) style.textContent += `
html body :is(#tmib-public-lv3,#mmd-global-public-header,.pmx-nav,.bk-nav,.mh6-top,.mmd5-spacer,[data-mmd-public-five]){display:none!important}
`;
    document.body.prepend(host);
    document.head.append(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
})();
