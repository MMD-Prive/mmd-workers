// Presentation only. Amounts and ownership come from the existing verified reader.
export function mountOwnedJobPanel() {
  if (!/^\/my-mmd\/payments\/?$/.test(location.pathname)) return;
  let epoch=0, controller=null, section=null;
  const marker=()=>{
    const found=String(document.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-mmd-account-epoch='));
    if(found.length!==1)return null;
    const value=found[0].slice('__Host-mmd-account-epoch='.length);
    return /^[a-f0-9]{32}$/.test(value)?value:null;
  };
  const visible=()=>document.visibilityState==='visible' && document.hasFocus() && /^\/my-mmd\/payments\/?$/.test(location.pathname);
  const money=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
  const node=(name,text)=>{const el=document.createElement(name);if(text!=null)el.textContent=text;return el};
  function clear(){epoch++;if(controller)controller.abort();controller=null;if(section)section.replaceChildren()}
  function ensure(){
    const main=document.querySelector('main');if(!main)return null;
    if(section?.isConnected)return section;
    section=node('section');section.id='mmd-owned-job-panel';section.setAttribute('aria-label','งานจองและการชำระเงิน');
    section.style.cssText='margin:16px 0;padding:16px;border:1px solid currentColor;border-radius:12px;color:inherit';
    main.append(section);return section;
  }
  function pending(message){const box=ensure();if(!box)return;box.replaceChildren(node('h2','งานจองและการชำระเงิน'),node('p',message));}
  async function read(){
    clear();if(!visible())return;
    const box=ensure();if(!box)return;pending('กำลังตรวจสอบรายการ');
    const account=marker();if(!account){pending('ยังอ่านรายการไม่ได้ กรุณาตรวจบัญชีอีกครั้ง');return}
    const my=++epoch;controller=new AbortController();const signal=controller.signal;
    try{
      const verify=async binding=>{
        const r=await fetch('/api/member/app/receipt-owner',{credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{accept:'application/json',...(binding?{'x-mmd-owner-binding':binding}:{})}});
        if(!r.ok)throw Error('unavailable');const d=await r.json();
        if(d?.ok!==true||!/^[a-f0-9]{64}$/.test(d.binding||'')||(binding&&binding!==d.binding))throw Error('invalid owner');
        return d.binding;
      };
      const binding=await verify();if(my!==epoch||!visible())return;
      const r=await fetch('/api/member/app/owned-job-receipts',{credentials:'same-origin',cache:'no-store',redirect:'error',signal,headers:{accept:'application/json','x-mmd-owner-binding':binding}});
      if(!r.ok)throw Error('unavailable');const result=await r.json();
      if(my!==epoch||!visible())return;
      if(result?.ok!==true||!Array.isArray(result.items))throw Error('invalid');
      await verify(binding);if(my!==epoch||!visible()||marker()!==account){clear();return}
      const parts=[node('h2','งานจองและการชำระเงิน')];
      if(!result.items.length)parts.push(node('p','ยังไม่มีรายการงานจองที่แสดงได้'));
      result.items.forEach((row,i)=>{
        if(!row){parts.push(node('p','รายการนี้กำลังตรวจสอบ'));return}
        const detail=node('details'), summary=node('summary',`งานที่ ${i+1} · ${row.date}`);detail.append(summary);
        for(const [label,value] of [['ราคาตามเอกสาร',row.total],['มัดจำที่ยืนยันแล้ว',row.received],['ชำระแล้วรวมมัดจำ',row.paid],['เครดิตที่ใช้',row.credit],['คงเหลือตามยอดที่ยืนยัน',row.left]]){
          if(!Number.isSafeInteger(value)||value<0)throw Error('invalid amount');detail.append(node('p',label+' '+money(value)));
        }
        parts.push(detail);
      });
      box.replaceChildren(...parts);
    }catch(e){if(my===epoch && visible())pending('ยังอ่านรายการไม่ได้ กรุณาลองอีกครั้ง');}
  }
  function lost(){clear()}
  function resume(){if(visible())void read()}
  window.addEventListener('blur',lost);window.addEventListener('focus',resume);
  // Never carry a rendered receipt through same-document navigation or a
  // cross-tab storage change. Re-open/focus the center to verify again.
  window.addEventListener('popstate',lost);window.addEventListener('hashchange',lost);
  window.addEventListener('storage',lost);
  document.addEventListener('mmd:liff:session-changing',lost);
  document.addEventListener('mmd:liff:member-ready',()=>{clear();resume()});
  window.addEventListener('pagehide',lost);window.addEventListener('pageshow',e=>{if(e.persisted)resume()});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume();else lost()});
  // The existing center can re-render its main element during hydration.
  const observer=new MutationObserver(()=>{if(!section?.isConnected && visible())void read()});
  observer.observe(document.body,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',resume,{once:true});else resume();
}
export const ownedJobPanelScript = `(${mountOwnedJobPanel.toString()})();`;
