// Local review adapter: LV3 scroll behavior from Public Header #3574.
// Keep V Final's own world-specific logo, menu handlers and colors.
(()=>{
  'use strict';
  const root=document.documentElement;
  let bar=null,last=0,turn=0,direction=0,pending=false;
  const active=()=>typeof current!=='undefined' && current==='owned-job-receipts';
  const position=()=>Math.max(0,Math.min(window.scrollY,Math.max(0,root.scrollHeight-window.innerHeight)));
  function show(hidden=false){if(bar)bar.dataset.paymentLv3Hidden=String(hidden)}
  function reset(){last=position();turn=last;direction=0}
  function find(){
    const next=active()?document.querySelector('#app .next-mast:not(.next-booking-mast)'):null;
    if(next===bar)return;
    if(bar){delete bar.dataset.paymentLv3;delete bar.dataset.paymentLv3Hidden}
    bar=next;
    if(bar){bar.dataset.paymentLv3='1';show();reset()}
  }
  function update(){
    pending=false;find();if(!bar)return;
    const y=position(),delta=y-last;last=y;
    if(y<=bar.getBoundingClientRect().height||bar.querySelector(':focus-visible')){show();turn=y;direction=0;return}
    const next=Math.sign(delta);if(!next)return;
    if(next!==direction){direction=next;turn=y-delta}
    if(Math.abs(y-turn)>=12)show(direction>0);
  }
  // Styles are served as a same-origin stylesheet to comply with V Final CSP.
  new MutationObserver(find).observe(document.getElementById('app'),{childList:true,subtree:true});
  window.addEventListener('scroll',()=>{if(!pending){pending=true;requestAnimationFrame(update)}},{passive:true});
  window.addEventListener('resize',()=>{find();show();reset()},{passive:true});
  window.addEventListener('pageshow',()=>{find();show();reset()});
  document.addEventListener('focusin',event=>{if(bar?.contains(event.target)){show();reset()}});
  find();
})();
