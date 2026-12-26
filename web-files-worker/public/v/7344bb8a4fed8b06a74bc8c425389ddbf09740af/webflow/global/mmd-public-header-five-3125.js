/* PR #3125 adapter. Exactly five Public routes; preserves existing authentication/menu handlers. */
(()=>{"use strict";
const p=location.pathname.replace(/\/+$/,"")||"/";
const map={"/":"[data-mmdh-header]","/profiles":"#mmdProfilesTravelDraft .pmx-nav","/booking":"#mmd-booking-v4 .bk-nav","/pay/membership":"#mmd-global-public-header","/hall":".mh6-top"};
if(!Object.hasOwn(map,p))return;
const logo="https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-i18n@7878bbf8cc03232ab5321e96c558328243821fe8/assets/brand/mmd-2027-champagne-gold.svg";
const styles="\n/* Extends #3125 compact header on five Public routes; no global selectors. */\n[data-mmd-public-five]{box-sizing:border-box!important;height:58px!important;min-height:58px!important;color:#fff8ed!important;background:rgba(18,12,16,.8)!important;border-bottom:1px solid rgba(205,168,115,.45)!important;box-shadow:0 5px 22px rgba(27,15,20,.22)!important}\n:is([data-mmdh-header],[data-mmd-public-five]) :is(.mmdh-menu-button,.mmdg-menu-button){color:#fff8ed!important}\n:is([data-mmdh-header],[data-mmd-public-five]) :is(.mmdh-menu-button,.mmdg-menu-button) span{background:#fff8ed!important}\n:is([data-mmdh-header] .mmdh-header-inner,[data-mmd-public-five] .mmdg-inner,[data-mmd-public-five].pmx-nav,[data-mmd-public-five].bk-nav,[data-mmd-public-five].mh6-top){box-sizing:border-box!important;display:flex!important;align-items:center!important;min-height:58px!important;height:58px!important;gap:8px!important;padding:4px max(16px,calc((100vw - 1200px)/2))!important}\n[data-mmd-public-five].pmx-nav{width:100vw!important;max-width:none!important;margin-left:calc(50% - 50vw)!important}\n[data-mmd-public-five].bk-nav{width:100%!important;position:relative!important;inset:auto!important;z-index:90!important}\n[data-mmd-public-five].mh6-top{z-index:90!important}\n[data-mmd-public-five] .mmd5-brand{flex:0 0 48px!important;width:48px!important;min-width:48px!important;display:flex!important;align-items:center!important;justify-content:center!important}\n[data-mmd-public-five] .mmd5-brand img{display:block!important;width:44px!important;height:44px!important;min-width:44px!important;max-width:44px!important;max-height:44px!important;object-fit:contain!important}\n[data-mmd-public-five] :is(.pmx-navlinks,.bk-nav__right,.mh6-mymmd){display:none!important}\n[data-mmd-public-five] .mmd5-links{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;align-items:center!important;flex:1 1 auto!important;min-width:0!important;gap:4px!important}\n[data-mmd-public-five] .mmd5-links a{display:flex!important;align-items:center;justify-content:center;min-width:0;min-height:44px;padding:7px 3px!important;color:#fff8ed!important;-webkit-text-fill-color:#fff8ed!important;font:700 12px/1.3 \"LINE Seed Sans TH\",\"Noto Sans Thai\",system-ui,sans-serif!important;text-decoration:none!important;white-space:nowrap}\n[data-mmd-public-five] .mmd5-links a[aria-current=page]{color:#e8c597!important;-webkit-text-fill-color:#e8c597!important}\n[data-mmd-public-five] .mmd5-menu{position:relative!important;flex:0 0 44px!important;min-width:44px!important;color:#fff8ed!important;z-index:110!important}\n[data-mmd-public-five] .mmd5-menu>summary{list-style:none!important;display:grid!important;place-items:center!important;width:44px!important;height:44px!important;cursor:pointer!important;color:#fff8ed!important;font-size:21px!important;line-height:1!important}\n[data-mmd-public-five] .mmd5-menu>summary::-webkit-details-marker{display:none}\n[data-mmd-public-five] .mmd5-panel{position:absolute!important;top:44px;right:0;z-index:120;display:grid;gap:2px;width:min(300px,calc(100vw - 24px));padding:12px;background:#f9f4ee!important;border:1px solid #cba97b!important;border-radius:14px!important;box-shadow:0 18px 45px #11080f50!important}\n[data-mmd-public-five] .mmd5-panel>a{display:flex!important;align-items:center;min-height:42px;padding:8px 12px!important;border-radius:8px;color:#392833!important;-webkit-text-fill-color:#392833!important;font:600 13px/1.45 \"LINE Seed Sans TH\",system-ui,sans-serif!important;text-decoration:none!important}\n[data-mmd-public-five] .mmd5-panel :is(.pmx-langs,.bk-lang){display:flex!important;position:static!important;justify-content:center!important;margin:9px auto 0!important}\n[data-mmd-public-five] :is(.mmd5-menu>summary,.mmd5-links a,.mmd5-panel>a):focus-visible{outline:2px solid #e4bb81!important;outline-offset:2px!important}\n[data-mmd-public-five] :is(.mmdg-nav,.mmdh-primary-nav) a{color:#fff8ed!important;-webkit-text-fill-color:#fff8ed!important}\n@media(max-width:1000px){[data-mmd-public-five] .mmd5-links{grid-template-columns:repeat(3,minmax(0,1fr))!important}[data-mmd-public-five] .mmd5-links a:nth-child(3){display:none!important}#mmd-home-v4 .bh-brand-name{display:none!important}#mmd-global-public-header .mmdg-inner .mmdg-nav{flex:1 1 auto!important;min-width:0!important;gap:3px!important}#mmd-global-public-header .mmdg-inner .mmdg-nav>a{padding-inline:2px!important}}\n@media(max-width:359px){#mmd-home-v4 [data-mmd-public-five] .mmdh-primary-nav>a,#mmd-global-public-header[data-mmd-public-five] .mmdg-inner .mmdg-nav>a{font-size:11px!important;padding-inline:0!important;letter-spacing:-.015em!important}}\n@media(min-width:1001px){[data-mmd-public-five] .mmd5-links a{font-size:13px!important}[data-mmd-public-five] .mmd5-brand{margin-right:12px}}\n";

const smartHeader="html[data-mmd-public-lv3] :is(#mmd-home-v4 [data-mmdh-header],#mmdProfilesTravelDraft .pmx-nav,#mmd-booking-v4 .bk-nav,#mmd-global-public-header,#mmd-hall-v6 .mh6-top)[data-mmd-lv3]";
const smartStyles=`
/* LV3 shares one measured flow slot; the original header and handlers stay in place. */
html[data-mmd-public-lv3]{scroll-padding-top:calc(var(--mmd5-header-height,58px) + 12px)!important}
html[data-mmd-public-lv3] .mmd5-spacer{display:block;height:var(--mmd5-header-height,58px);min-height:var(--mmd5-header-height,58px);flex-shrink:0;visibility:hidden;pointer-events:none}
${smartHeader}{background:rgba(18,12,16,.8)!important;position:fixed!important;inset:0 0 auto!important;width:100%!important;max-width:none!important;margin:0!important;height:calc(58px + env(safe-area-inset-top,0px))!important;min-height:calc(58px + env(safe-area-inset-top,0px))!important;padding:env(safe-area-inset-top,0px) 0 0!important;border-radius:0!important;z-index:90!important;overflow:visible!important;transform:translateY(0)!important;transition:transform 180ms ease!important}
${smartHeader}:is(.pmx-nav,.bk-nav,.mh6-top){padding:calc(4px + env(safe-area-inset-top,0px)) max(16px,env(safe-area-inset-right,0px),calc((100vw - 1200px)/2)) 4px max(16px,env(safe-area-inset-left,0px),calc((100vw - 1200px)/2))!important}
${smartHeader}[data-mmd-header-hidden="true"]{transform:translateY(calc(-100% - 12px))!important;pointer-events:none!important;box-shadow:none!important}
${smartHeader} :is(.mmdh-header-inner,.mmdg-inner){width:100%!important;max-width:none!important;min-height:58px!important;height:58px!important;margin:0!important;padding:4px max(16px,env(safe-area-inset-right,0px),calc((100vw - 1200px)/2)) 4px max(16px,env(safe-area-inset-left,0px),calc((100vw - 1200px)/2))!important;gap:8px!important}
${smartHeader} :is(.mmd5-brand,.bh-mark){border:0!important;border-radius:0!important;padding:0!important;background:transparent!important;box-shadow:none!important}
${smartHeader} :is(.mmdh-primary-nav,.mmdg-nav)>a{color:#fff8ed!important;-webkit-text-fill-color:#fff8ed!important}
${smartHeader} :is(.mmdh-mobile-menu,.mmdg-mobile-menu){background:#f9f4ee!important}
${smartHeader} :is(.mmd5-panel,.mmdh-mobile-menu,.mmdg-mobile-menu) :is(a,a span){color:#392833!important;-webkit-text-fill-color:#392833!important}
${smartHeader} :is(.mmd5-panel,.mmdh-mobile-menu,.mmdg-mobile-menu){box-sizing:border-box!important;max-height:calc(var(--mmd5-viewport-height,100vh) - var(--mmd5-header-height,58px) - 16px - env(safe-area-inset-bottom,0px))!important;overflow-y:auto!important;overscroll-behavior:contain}
${smartHeader} :is(.mmdh-mobile-menu,.mmdg-mobile-menu){position:absolute!important;top:100%!important;left:0!important;right:0!important;width:100%!important}
${smartHeader} :is(.mmdh-mobile-menu,.mmdg-mobile-menu)[hidden],${smartHeader} .mmd5-menu:not([open])>.mmd5-panel{display:none!important}
${smartHeader} .mmd5-panel{top:calc(100% + 8px)!important}
@media(prefers-reduced-motion:reduce){${smartHeader}{transition:none!important}}
`;
function startSmartHeader(bar){
 if(bar.dataset.mmdLv3)return;
 bar.dataset.mmdLv3="1";
 const root=document.documentElement;
 root.dataset.mmdPublicLv3="1";
 const spacer=document.createElement("div");
 spacer.className="mmd5-spacer";
 spacer.setAttribute("aria-hidden","true");
 bar.before(spacer);
 const details=bar.querySelector(".mmd5-menu");
 const trigger=details?.querySelector("summary")||bar.querySelector("[data-mmdh-menu-button],.mmdg-menu-button");
 const isOpen=()=>details?details.open:trigger?.getAttribute("aria-expanded")==="true";
 const position=()=>Math.max(0,Math.min(window.scrollY,Math.max(0,root.scrollHeight-window.innerHeight)));
 let height=58,lastY=position(),turnY=lastY,direction=0,pending=false;
 function show(hidden=false){bar.dataset.mmdHeaderHidden=String(hidden)}
 function reset(){lastY=position();turnY=lastY;direction=0}
 function measure(){
  height=bar.getBoundingClientRect().height;
  root.style.setProperty("--mmd5-header-height",height+"px");
  root.style.setProperty("--mmd5-viewport-height",(window.visualViewport?.height||window.innerHeight)+"px");
 }
 function update(){
  pending=false;
  const y=position(),delta=y-lastY;
  lastY=y;
  if(y<=height||isOpen()||bar.querySelector(":focus-visible")){
   show();turnY=y;direction=0;return;
  }
  const next=Math.sign(delta);
  if(!next)return;
  if(next!==direction){direction=next;turnY=y-delta}
  if(Math.abs(y-turnY)>=12)show(direction>0);
 }
 function schedule(){if(!pending){pending=true;requestAnimationFrame(update)}}
 function closeMenu(restoreFocus=false){
  if(!isOpen())return;
  if(details)details.open=false;else trigger?.click();
  if(restoreFocus)trigger?.focus({preventScroll:true});
  reset();
 }
 if(details){
  const sync=()=>{trigger.setAttribute("aria-expanded",String(details.open));trigger.setAttribute("aria-label",details.open?"ปิดเมนู":"เปิดเมนู");if(details.open)show();reset()};
  details.addEventListener("toggle",sync);sync();
 }
 let menuWasOpen=isOpen();
 const menuObserver=new MutationObserver(()=>{
  const open=isOpen();if(open===menuWasOpen)return;
  menuWasOpen=open;if(open)show();reset();
 });
 menuObserver.observe(details||trigger||bar,{attributes:true,attributeFilter:["aria-expanded","open"]});
 bar.addEventListener("focusin",()=>{show();reset()});
 bar.addEventListener("click",event=>{
  const link=event.target.closest("a[href]");
  if(!link||event.defaultPrevented||event.button>0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  closeMenu();
  // Webflow's delegated smooth-scroll handler conflicts with the fixed Booking nav.
  if(p==="/booking"&&link.getAttribute("href")==="#mmd-request"){
   const target=document.getElementById("mmd-request");if(!target)return;
   event.preventDefault();event.stopPropagation();
   const top=window.scrollY+target.getBoundingClientRect().top-height-12;
   if(location.hash!=="#mmd-request")history.pushState(null,"","#mmd-request");
   target.setAttribute("tabindex","-1");target.focus({preventScroll:true});
   window.scrollTo({top:Math.max(0,top),behavior:window.matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
  }
 });
 document.addEventListener("pointerdown",event=>{if(!bar.contains(event.target))closeMenu()});
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&isOpen()){event.preventDefault();closeMenu(true)}},true);
 window.addEventListener("scroll",schedule,{passive:true});
 window.addEventListener("resize",()=>{measure();show();reset()},{passive:true});
 window.visualViewport?.addEventListener("resize",measure,{passive:true});
 window.addEventListener("pageshow",()=>{measure();show();reset()});
 window.addEventListener("hashchange",()=>{show();reset()});
 if(typeof ResizeObserver!=="undefined")new ResizeObserver(measure).observe(bar);
 measure();show();
}

function boot(){
const bar=document.querySelector(map[p]);if(!bar||bar.dataset.mmdPublicFive)return;
bar.dataset.mmdPublicFive="1";
if(!document.getElementById("mmd-public-header-five-3125")){const style=document.createElement("style");style.id="mmd-public-header-five-3125";style.textContent=styles+smartStyles;document.head.append(style)}
if(p==="/"){startSmartHeader(bar);return}
if(p==="/pay/membership"){const inner=bar.querySelector(".mmdg-inner");if(inner&&!inner.querySelector(".mmd5-brand"))inner.insertAdjacentHTML("afterbegin",'<a class="mmd5-brand" href="/" aria-label="MMD Privé Home"><img src="'+logo+'" alt="MMD Privé"></a>');startSmartHeader(bar);return}
const brand=bar.querySelector('a[href="/"],a[href^="/?"]');if(brand)brand.classList.add("mmd5-brand");
if(p==="/hall"){const img=brand?.querySelector("img");if(img)img.src=logo}
const nav=document.createElement("nav");nav.className="mmd5-links";nav.setAttribute("aria-label","MMD Public navigation");
const booking=p==="/booking"?"#mmd-request":p==="/profiles"?"/booking?from=profiles":"/booking";
nav.innerHTML='<a href="/profiles">Profiles</a><a href="'+booking+'">ส่งคำขอ</a><a href="/pay/membership">Membership</a><a href="/member/liff?intent=status&amp;world=public">My MMD</a>';
const current=p==="/profiles"?0:p==="/booking"?1:-1;if(current>=0)nav.children[current].setAttribute("aria-current","page");
const menu=document.createElement("details");menu.className="mmd5-menu";
menu.innerHTML='<summary aria-label="เปิดเมนู">☰</summary><div class="mmd5-panel"><a href="/">Home</a><a href="/profiles">Profiles</a><a href="/booking">Booking</a><a href="/pay/membership">Membership</a><a href="/hall">Hall</a><a href="/tmib">TMIB</a></div>';
const lang=bar.querySelector(".pmx-langs,.bk-lang");if(lang)menu.querySelector(".mmd5-panel").prepend(lang);
bar.append(nav,menu);
startSmartHeader(bar);
}
function start(){boot();if(document.querySelector(map[p])?.dataset.mmdPublicFive)return;const watcher=new MutationObserver(()=>{if(document.querySelector(map[p])){watcher.disconnect();boot()}});watcher.observe(document.documentElement,{childList:true,subtree:true});setTimeout(()=>watcher.disconnect(),12000)}
document.readyState==="loading"?document.addEventListener("DOMContentLoaded",start,{once:true}):start();
})();
