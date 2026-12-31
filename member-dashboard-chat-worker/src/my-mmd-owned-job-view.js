'use strict';
// Candidate overlay for the pinned V Final; no account data is stored locally.
(() => {
  const id='owned-job-receipts';
  const R=RT;
  let state=null, epoch=0, active=false, needsVerification=false;
  const accountMarker=()=>{
    const matches=String(document.cookie||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-mmd-account-epoch='));
    if(matches.length!==1)return null;
    const value=matches[0].slice('__Host-mmd-account-epoch='.length);
    return /^[a-f0-9]{32}$/.test(value)?value:null;
  };
  const num=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
  const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const checkout=value=>{
    try{const u=new URL(value);const keys=[...u.searchParams.keys()];return u.protocol==='https:'&&u.hostname==='mmdbkk.com'&&!u.port&&!u.username&&!u.password&&!u.hash&&['/pay/checkout','/sigil/pay'].includes(u.pathname)&&keys.length===1&&keys[0]==='t'&&/^[A-Za-z0-9._~-]+$/.test(u.searchParams.get('t')||'')?u.href:null}catch{return null}
  };
  function read(){
    const e=++epoch;
    const marker=accountMarker();
    if(!marker){state={error:true,reauth:true};Promise.resolve().then(()=>{if(e===epoch&&current===id)render()});return}
    const options={credentials:'same-origin',cache:'no-store',redirect:'error'};
    const owner=async binding=>{
      const r=await fetch('/api/member/app/receipt-owner',{...options,headers:{accept:'application/json',...(binding?{'x-mmd-owner-binding':binding}:{})}});
      if(!r.ok)throw Error();const d=await r.json();
      if(d.ok!==true||!/^[a-f0-9]{64}$/.test(d.binding||'')||(binding&&binding!==d.binding))throw Error();
      return d.binding;
    };
    owner().then(async binding=>{
      if(e!==epoch)throw Error();
      const r=await fetch('/api/member/app/owned-job-receipts',{...options,headers:{accept:'application/json','x-mmd-owner-binding':binding}});
      if(!r.ok)throw Error();const d=await r.json();if(d.ok!==true||!Array.isArray(d.items))throw Error();
      if(e!==epoch)throw Error();
      const p=await fetch('/api/member/app/payment-center-read',{...options,headers:{accept:'application/json','x-mmd-owner-binding':binding}});
      if(!p.ok)throw Error();const payments=await p.json();
      if(payments?.ok!==true||payments.schema!=='mmd_member_payments_v1'||!Array.isArray(payments.records))throw Error();
      if(e!==epoch)throw Error();await owner(binding);if(accountMarker()!==marker)throw Error();return {items:d.items,records:payments.records,marker};
    })
      .then(result=>{if(e===epoch&&current===id){state=result;render()}})
      .catch(()=>{if(e===epoch&&current===id){state={error:true};render()}});
  }
  R.LIVE.add(id);
  R.PAGES[id]=function(){
    const title='<div class="next-heading"><p class="eyebrow">YOUR PAYMENTS</p><h2>ศูนย์ชำระเงิน</h2><p>รายการที่ตรวจสอบแล้ว</p></div>';
    const marker=document.body.dataset.localPreview==='true'?'<p class="hint">รายการตัวอย่างสำหรับ QA ในเครื่อง</p>':'';
    if(state?.marker && state.marker!==accountMarker()){state=null;active=false;needsVerification=true;epoch++}
    if(needsVerification)return title+marker+'<p class="hint" role="status">กรุณาตรวจบัญชีอีกครั้งก่อนดูรายการ</p><button class="secondary" data-owned-verify>ตรวจบัญชีอีกครั้ง</button>';
    if(!active){active=true;state=null;read()}
    let body='<p class="hint" role="status">กำลังตรวจสอบรายการ</p>';
    if(state?.reauth)body='<p class="hint" role="status">'+(world==='sigil'?'กรุณาเข้า SĪGIL ใหม่ก่อนดูรายการ':'กรุณาเข้า MY MMD ใหม่ก่อนดูรายการ')+'</p>';
    else if(state?.error)body='<p class="hint" role="status">ยังอ่านรายการไม่ได้ กรุณาลองอีกครั้ง</p>';
    else if(state?.items&&state?.records){
      const labels={confirmed:'ยืนยันแล้ว',awaiting_payment:'รอชำระ',pending_review:'กำลังตรวจสอบ'};
      const records=state.records.map(r=>{
        if(!r||typeof r!=='object')return '';
        const status=r.official_status==='confirmed'?'confirmed':r.official_status;
        if(!Object.hasOwn(labels,status))return '';
        const amount=typeof r.amount_thb==='number'&&Number.isFinite(r.amount_thb)&&r.amount_thb>=0?r.amount_thb.toLocaleString('th-TH')+' บาท':'';
        const url=status==='awaiting_payment'?checkout(r.customer_payment_url):null;
        return `<div class="panel owned-receipt-row"><strong>${escape(r.title||'รายการชำระเงิน')}</strong><p>${labels[status]} ${escape(amount)}</p>${url?`<a class="secondary" href="${escape(url)}">ดูรายการชำระ</a>`:''}</div>`;
      }).join('');
      const jobs=state.items.length?state.items.map((r,i)=>r===null?'<p class="hint">รายการนี้กำลังตรวจสอบ</p>':
        `<details class="panel owned-receipt-row"><summary>งานที่ ${i+1} · ${escape(r.date)}</summary><p>ราคาตามเอกสาร ${num(r.total)}</p><p>มัดจำที่ยืนยันแล้ว ${num(r.received)}</p><p>ชำระแล้วรวมมัดจำ ${num(r.paid)}</p><p>เครดิตที่ใช้ ${num(r.credit)}</p><p>คงเหลือตามยอดที่ยืนยัน ${num(r.left)}</p></details>`).join(''):'<p class="hint">ยังไม่มีรายการงานจองที่แสดงได้</p>';
      body='<h3>รายการชำระเงิน</h3>'+(records||'<p class="hint">ยังไม่มีรายการชำระเงินที่แสดงได้</p>')+'<h3>งานจอง</h3>'+jobs;
    }
    return title+marker+body+'<button class="secondary" data-owned-home>กลับหน้าหลัก</button>';
  };
  const before=bind;
  bind=function(){
    before();
    if(current!==id&&active){active=false;state=null;epoch++}
    if(R.rt.session!=='ok')return;
    if(current===id){app.querySelector('[data-owned-home]')?.addEventListener('click',()=>go(world==='sigil'?'sigil-home':'home',world));app.querySelector('[data-owned-verify]')?.addEventListener('click',()=>location.reload());return}
    if(current!=='menu')return;
    const target=app.querySelector('[data-fold="work"] .next-fold-body');
    if(target&&!target.querySelector('[data-owned-entry],a[href="/member/payments"],[data-go="qa-payments"]')){
      const b=document.createElement('button');b.className='row';b.type='button';b.dataset.ownedEntry='';b.textContent='ศูนย์ชำระเงิน';b.onclick=()=>go(id,world);target.appendChild(b);
    }
  };
  // Clear receipts before a hidden or restored tab is shown again.
  function discard(){
    epoch++; state=null; active=false;
    if(current===id){needsVerification=true;app.replaceChildren();}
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
  window.addEventListener('storage',()=>{discard();if(document.visibilityState==='visible'&&current===id)render()});
  document.addEventListener('mmd:liff:session-changing',()=>{discard();if(document.visibilityState==='visible'&&current===id)render()});
  window.addEventListener('pageshow',event=>{
    if(event.persisted && current===id){discard();render()}
  });
})();
