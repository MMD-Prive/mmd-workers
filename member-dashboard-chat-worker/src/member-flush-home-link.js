// Served as a separate same-origin script after the pinned V Final scripts.
// Keep this function self-contained: the gateway serializes it for entry.js.
export function memberFlushHomeLinkScript() {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined'
    || location.protocol !== 'https:' || !['mmdbkk.com', 'www.mmdbkk.com'].includes(location.hostname)) return;

  // The server opts CURATED views in. URL parameters never authorize access.
  const gallery = /^\/my-mmd\/profiles(?:\/rec[A-Za-z0-9]{14,24})?\/?$/.test(location.pathname)
    && document.querySelector('html[data-mmd-app="2027"] > body.curated > main[data-curated-gallery],html.curated[data-mmd-app="2027"] > body > main.shell[data-curated-gallery]');
  if (!gallery && (typeof RT === 'undefined' || typeof render !== 'function'
    || RT.isCustomerApp !== true || RT.isIsolatedQa === true
    || !/^\/my-mmd\/_vfinal\/[a-f0-9]{64}\/_home$/.test(location.pathname)
    || render.memberFlushHomeLinkInstalled === true)) return;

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
    host.hidden = true;
    host.setAttribute('data-curated-site-header', '');
    const shadow = host.attachShadow({ mode: 'open' });
    // Services lives on the public site. Relative anchors resolve against
    // the V Final release base in the app, so all destinations are absolute.
    shadow.innerHTML = `<link rel="stylesheet" href="/my-mmd/profiles/home-2027.css">
<header class="hpfh-header" data-hpfh-header data-hpf-hidden="false">
 <div class="hpfh-header-inner"><a class="bh-mark" href="https://mmdbkk.com/" aria-label="MMD Privé Home"><img class="bh-gold-mark" src="/my-mmd/profiles/home-2027.svg" alt="" width="48" height="48"><span class="bh-brand-name" lang="en">MMD PRIVÉ</span></a>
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
    // The app permits same-origin stylesheets and images. Keep the app usable
    // without a flash of unstyled navigation if either resource is blocked.
    const sheet = shadow.querySelector('link');
    const logo = shadow.querySelector('img');
    function reveal() {
      if (host.isConnected && sheet.sheet && logo.naturalWidth > 0) host.hidden = false;
    }
    sheet.addEventListener('load', reveal, { once: true });
    logo.addEventListener('load', reveal, { once: true });
    root.before(host);
    reveal();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    siteBar = { host, cleanup() {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      host.remove();
    } };
  }

  if (gallery) {
    const retry = gallery.querySelector('[data-curated-recheck]');
    const note = gallery.querySelector('[role="status"]');
    if (retry && note) {
      retry.hidden = false;
      retry.onclick = async () => {
        if (retry.disabled) return;
        retry.disabled = true;
        note.textContent = retry.dataset.checking;
        try {
          // Use the existing first-party profile refresh. No identity is
          // supplied by the browser. Only the gallery service can grant access.
          const response = await window.fetch('/member/api/liff/profile', {
            method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
            headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000),
          });
          if (!retry.isConnected) return;
          if (response.status === 200 && /^application\/json\b/i.test(response.headers.get('content-type') || '')) {
            location.reload();
            return;
          }
          note.textContent = [401, 403, 404, 409].includes(response.status) ? retry.dataset.unlinked : retry.dataset.unavailable;
        } catch {
          note.textContent = retry.dataset.unavailable;
        } finally {
          retry.disabled = false;
        }
      };
    }
    if (!document.querySelector('[data-curated-site-header]')) syncSiteHeader(gallery, true);
    return;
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

// Exact Home 2027 styles and approved hp-festive-logo-gold.svg. Keep both
// outside the serialized entry script and serve from the existing asset route.
export function memberHomeHeaderStyle() {
  return `:host([hidden]){display:none!important}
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
`;
}

export function memberHomeHeaderLogo() {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1254" height="1254" viewBox="0 0 1254 1254" role="img" aria-labelledby="title">
  <title id="title">MMD 2027 Champagne Gold</title>
  <defs>
    <linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="378" y1="354" x2="680" y2="908">
      <stop stop-color="#dca650"/>
      <stop offset=".18" stop-color="#e6af58"/>
      <stop offset=".58" stop-color="#d9a14a"/>
      <stop offset="1" stop-color="#d29a44"/>
    </linearGradient>
    <linearGradient id="fold" gradientUnits="userSpaceOnUse" x1="510" y1="730" x2="587" y2="788">
      <stop stop-color="#ce943e"/>
      <stop offset=".53" stop-color="#f0bd69"/>
      <stop offset="1" stop-color="#bc822d"/>
    </linearGradient>
    <linearGradient id="sweep" gradientUnits="userSpaceOnUse" x1="608" y1="556" x2="763" y2="646">
      <stop stop-color="#c18a34"/>
      <stop offset=".52" stop-color="#efbc66"/>
      <stop offset="1" stop-color="#d59c45"/>
    </linearGradient>
    <radialGradient id="fold-light">
      <stop stop-color="#ffe1a3" stop-opacity=".33"/>
      <stop offset=".5" stop-color="#fbd08a" stop-opacity=".19"/>
      <stop offset="1" stop-color="#fbd08a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="sweep-light">
      <stop stop-color="#ffdc95" stop-opacity=".35"/>
      <stop offset=".52" stop-color="#f9c677" stop-opacity=".20"/>
      <stop offset="1" stop-color="#f9c677" stop-opacity="0"/>
    </radialGradient>
    <clipPath id="inner-letter-clip"><use xlink:href="#inner-letter"/></clipPath>
    <clipPath id="crossing-underlay-clip">
      <use xlink:href="#outer-m-left"/>
      <use xlink:href="#inner-letter"/>
      <use xlink:href="#lower-ribbon"/>
    </clipPath>
    <clipPath id="lower-ribbon-clip"><use xlink:href="#lower-ribbon"/></clipPath>
    <clipPath id="upper-ribbon-clip"><use xlink:href="#upper-ribbon-and-bowl"/></clipPath>
    <filter id="ribbon-soft-shade" x="440" y="490" width="370" height="435" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="5.2"/>
    </filter>
    <filter id="ribbon-contact-shade" x="440" y="490" width="370" height="435" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feGaussianBlur stdDeviation="1.65"/>
    </filter>
    <filter id="drop-shadow" x="-.12" y="-.12" width="1.24" height="1.27" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation="9"/>
      <feOffset dx="0" dy="10" result="blur"/>
      <feFlood flood-color="#6e4723" flood-opacity=".31"/>
      <feComposite in2="blur" operator="in"/>
      <feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <g id="monogram" fill="url(#gold)" filter="url(#drop-shadow)">
    <path id="outer-m-left" d="M307 376.8H477C490 376.8 498 382 505 393L625 571L650 613L641 629V660L621 684L577 620C573 616 565 620 564 638L559 646L545 618L591 605L624 654V622L480 404C473 394 465 390 453 390H436L568 588Q569 591 566 591H516Q513 591 512 589L448 491V815C448 859 463 882 491 889Q495 890 494 895Q494 898 490 898H307Q303 898 303 894Q303 890 307 889C338 885 359 858 359 813V454C359 420 340 391 307 385Q303 385 303 381Q303 377 307 376.8Z"/>
    <path id="outer-m-right" d="M649 561L760 393C768 381 775 377 787 377H949Q953 377 953 381Q953 385 949 385C917 391 896 419 896 452V817C896 858 917 885 949 889Q953 889 953 894Q953 898 949 898H763Q759 898 759 894Q759 890 763 888C795 885 810 866 810 829V482L719 615L691 598L824 390H805Q797 390 792 398L671 583Q658 574 649 561Z"/>
    <path id="right-hairline" d="M734 615L792 525V840C792 865 782 883 768 891L760 891C776 879 786 868 786 840V545L738 619Z"/>
    <path id="inner-letter" d="M489 605H591L625 657L642 667V888H624V696L577 620C571 615 565 621 565 641V854C565 878 573 887 595 887H643V898H510L504 873V642C504 622 498 614 489 612Q484 609 489 605Z"/>
    <g id="lower-ribbon-cast-shadow" clip-path="url(#inner-letter-clip)" fill="none" stroke-linecap="round">
      <path d="M506 891C504 864 515 833 539 804C565 772 608 754 635 726" stroke="#754611" stroke-opacity=".43" stroke-width="19" filter="url(#ribbon-soft-shade)"/>
      <path d="M507 883C499 850 521 809 552 783C578 761 609 746 632 722" stroke="#754611" stroke-opacity=".41" stroke-width="4" filter="url(#ribbon-contact-shade)"/>
    </g>
    <path id="lower-ribbon" fill="url(#fold)" d="M667 632L689 647C671 667 657 696 631 721C609 744 577 760 551 782C527 802 509 829 505 856C502 870 506 884 511 897C493 871 483 848 484 826C484 783 519 750 565 723C611 695 638 677 667 632Z"/>
    <g id="lower-ribbon-light" clip-path="url(#lower-ribbon-clip)">
      <ellipse cx="557" cy="766" rx="86" ry="23" transform="rotate(-39 557 766)" fill="url(#fold-light)"/>
    </g>
    <g id="crossing-cast-shadow" clip-path="url(#crossing-underlay-clip)" fill="none" stroke-linecap="round">
      <path d="M620 565C623 596 642 617 666 636C680 647 690 658 699 671" stroke="#764710" stroke-opacity=".49" stroke-width="21" filter="url(#ribbon-soft-shade)"/>
      <path d="M626 586C634 611 656 626 676 642C685 649 693 658 699 667" stroke="#67400d" stroke-opacity=".58" stroke-width="5.4" filter="url(#ribbon-contact-shade)"/>
    </g>
    <path id="upper-ribbon-and-bowl" fill="url(#sweep)" d="M627 491L639 491C638 524 640 549 650 564C668 590 699 602 723 620C760 647 785 688 786 744C788 820 739 897 657 898H510L509 891L510 887H627C687 887 731 829 731 760C731 712 709 666 677 641C655 624 634 613 625 587C616 563 625 525 627 491Z"/>
    <g id="upper-ribbon-light" clip-path="url(#upper-ribbon-clip)">
      <ellipse cx="674" cy="604" rx="88" ry="27" transform="rotate(36 674 604)" fill="url(#sweep-light)"/>
    </g>
    <path id="star" d="M632 332Q633 330 633.5 334C636 374 647 389 678 395Q680 396 677 397C650 398 638 414 634 437L630 443C627 418 615 399 586 397Q583 396 586 395C616 391 627 372 632 332Z"/>
    <path id="hollow-star" fill-rule="evenodd" d="M632 423C635 449 644 461 661 465Q664 466 660 467C644 472 639 483 639 504H626C625 483 620 473 604 467Q601 466 604 465C621 461 629 448 632 423ZM632 445C629 457 622 464 614 466C624 472 630 483 632 500C634 483 640 472 651 466C642 463 635 456 632 445Z"/>
    <g id="edge-details" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path stroke="#906021" opacity=".8" stroke-width="1.5" d="M304 384C340 391 359 419 359 454V813M448 491L514 590H568M436 390H454Q470 390 480 404L624 622V653M805 390H824M810 482V829M565 640Q565 615 577 620L621 685M677 641C710 667 731 713 731 760M510 897H656C736 897 785 822 786 744M304 896H492M761 896H951"/>
      <path stroke="#fff1d3" opacity=".92" stroke-width="1.8" d="M504 772C519 752 545 735 565 723C606 698 636 679 666 633M648 562C662 584 684 596 719 617"/>
    </g>
  </g>
</svg>`;
}
