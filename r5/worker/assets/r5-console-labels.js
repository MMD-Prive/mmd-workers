// Localized navigation and labels only. Do not inspect session storage or decide permissions.
(() => {
  const root = document.getElementById('sigil-model-console-v3');
  if (!root) return;
  function labels(){
    const lang = new URL(location.href).searchParams.get('lang');
    const copy = {
      th:['งานของฉัน','กติกาการทำงาน','หน้าแรก','งาน','Console','ของฉัน','รับต่อเวลา','ปฏิเสธ'],
      en:['My job','Work rules','Home','Jobs','Console','You','Approve extension','Decline'],
      zh:['我的工作','工作规则','首页','工作','Console','我的','同意延时','拒绝'],
    }[lang || 'th'];
    if (!Array.isArray(copy)) return;
    const write=(el,text)=>{if(el && el.textContent!==text)el.textContent=text};
    write(root.querySelector('[data-fold-answer] > summary'),copy[0]);
    const rules=root.querySelector('[data-model-work-rules-links] > summary');
    if(rules) for (const n of rules.childNodes) if(n.nodeType===3 && n.nodeValue.trim()) n.nodeValue=copy[1];
    write(root.querySelector('[data-ext-approve]'),copy[6]);
    write(root.querySelector('[data-ext-decline]'),copy[7]);
    root.querySelectorAll('.lv15-dock a').forEach((a,i)=>{
      const label=a.querySelector('span:last-child');
      if(label && !label.querySelector('svg') && copy[i+2])write(label,copy[i+2]);
    });
    root.querySelectorAll('a[href^="/sigil/model/dashboard"]').forEach(a=>{
      if(!lang)return;
      const url=new URL(a.href);
      url.searchParams.set('lang',lang);
      a.setAttribute('href',url.pathname+url.search+url.hash);
    });
    root.querySelectorAll('button[data-lang]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lang===(lang||'th'))));
  }
  root.addEventListener('click',e=>{if(e.target.closest('[data-lang]'))queueMicrotask(labels)});
  new MutationObserver(records=>{
    if(records.some(r=>Array.from(r.addedNodes).some(n=>n.nodeType===1)))labels();
  }).observe(root,{childList:true,subtree:true});
  labels();
})();
