'use strict';
// Candidate overlay for the pinned V Final; no account data is stored locally.
(() => {
  const id='owned-job-receipts';
  const R=RT;
  let state=null, epoch=0, active=false;
  const num=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
  const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function read(){
    const e=++epoch;
    fetch('/api/member/app/owned-job-receipts',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}})
      .then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(d.ok!==true||!Array.isArray(d.items))throw Error();return d.items})
      .then(items=>{if(e===epoch&&current===id){state={items};render()}})
      .catch(()=>{if(e===epoch&&current===id){state={error:true};render()}});
  }
  R.LIVE.add(id);
  R.PAGES[id]=function(){
    if(!active){active=true;state=null;read()}
    const title='<div class="next-heading"><p class="eyebrow">YOUR PAYMENTS</p><h2>ประวัติชำระเงิน</h2><p>รายการงานจองที่ตรวจสอบแล้ว</p></div>';
    const marker=document.body.dataset.localPreview==='true'?'<p class="hint">รายการตัวอย่างสำหรับ QA ในเครื่อง</p>':'';
    let body='<p class="hint" role="status">กำลังตรวจสอบรายการ</p>';
    if(state?.error)body='<p class="hint" role="status">ยังอ่านรายการไม่ได้ กรุณาลองอีกครั้ง</p>';
    else if(state?.items){
      body=state.items.length?state.items.map((r,i)=>r===null?'<p class="hint">รายการนี้กำลังตรวจสอบ</p>':
        `<details class="panel" style="padding:16px;margin-bottom:12px"><summary>งานที่ ${i+1} · ${escape(r.date)}</summary><p>ราคาตามเอกสาร ${num(r.total)}</p><p>มัดจำที่ยืนยันแล้ว ${num(r.received)}</p><p>ชำระแล้วรวมมัดจำ ${num(r.paid)}</p><p>เครดิตที่ใช้ ${num(r.credit)}</p><p>คงเหลือตามยอดที่ยืนยัน ${num(r.left)}</p></details>`).join(''):'<p class="hint">ยังไม่มีรายการงานจองที่แสดงได้</p>';
    }
    return title+marker+body+'<button class="secondary" data-owned-home>กลับหน้าหลัก</button>';
  };
  const before=bind;
  bind=function(){
    before();
    if(current!==id&&active){active=false;state=null;epoch++}
    if(R.rt.session!=='ok')return;
    if(current===id){app.querySelector('[data-owned-home]')?.addEventListener('click',()=>go(world==='sigil'?'sigil-home':'home',world));return}
    if(current!=='menu')return;
    const target=app.querySelector('[data-fold="work"] .next-fold-body');
    if(target&&!target.querySelector('[data-owned-entry]')){
      const b=document.createElement('button');b.className='row';b.type='button';b.dataset.ownedEntry='';b.textContent='ประวัติชำระเงินงานจอง';b.onclick=()=>go(id,world);target.appendChild(b);
    }
  };
  // Clear receipts before a hidden or restored tab is shown again.
  function discard(){
    epoch++; state=null; active=false;
    if(current===id) app.replaceChildren();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState!=='visible') discard();
    else if(current===id){discard();render()}
  });
  // A user can switch accounts in a separate window while this tab remains
  // visible. Remove receipt DOM on blur; re-check the owner on focus.
  window.addEventListener('blur',discard);
  window.addEventListener('focus',()=>{
    if(document.visibilityState==='visible' && current===id){discard();render()}
  });
  window.addEventListener('pagehide',discard);
  window.addEventListener('pageshow',event=>{
    if(event.persisted && current===id){discard();render()}
  });
})();
