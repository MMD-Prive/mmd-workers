'use strict';
// Additional script for the QA host only. Keep the locked renderer and calendar unchanged.
(()=>{
  const lane=document.body.dataset.lane;
  const rows=JSON.parse(decodeURIComponent(document.body.dataset.catalog));
  if(!['curated','sigil'].includes(lane)||!rows.length) return;
  const locale=document.documentElement.lang;
  const localized=['en','zh'].includes(locale);
  const home=()=>location.assign('/my-mmd/home'+(localized?'?view=discovery&lang='+locale:''));
  window.addEventListener('pageshow',event=>{if(event.persisted)location.replace(location.pathname)});
  window.addEventListener('submit',event=>{
    if(event.target.id==='review-form'||event.target.id==='choose-form' && state.mode==='pick' &&
      !rows.some(r=>r.name===state.booking.rank1)){
      event.stopImmediatePropagation();event.preventDefault();
      if(event.target.id==='choose-form')toast('เลือกโมเดลในรายการก่อน');
    }
  },true);
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-go="home"],[data-go="sigil-home"],[data-return]')){
      event.preventDefault();event.stopImmediatePropagation();home();
    }
  },true);
  demoModels.splice(0,demoModels.length,...rows);
  world=lane;
  current='booking';
  // QA UI only. Neither the client nor this value grants access to member APIs.
  state.access='active';
  const original=render;
  render=function(){
    if(!['booking','booking-assist','review','schedule'].includes(current))return home();
    original();
    if(document.body.dataset.qa==='fixture'){
      const note=document.createElement('p');note.textContent='QA · ข้อมูลจำลอง ไม่มีการส่งจอง';note.className='qa-end';
      app.querySelector('main')?.prepend(note);
    }
    const label=document.querySelector('.booking-preview-label');
    if(label){
      const back=document.createElement('a');back.href='/my-mmd/home';
      back.textContent='หน้าหลัก';back.dataset.return='';back.className='qa-home';back.setAttribute('aria-label','กลับหน้าหลัก');
      label.replaceWith(back);
    }
    const hero=app.querySelector('main .page-head');
    if(hero){
      const img=new Image();
      img.src='kenji-booking/'+({schedule:'schedule-vfinal.webp',review:'review-vfinal.webp'}[current]||'private-booking-cover.webp');
      img.alt='Kenji';hero.prepend(img);hero.classList.add('qa-hero');
    }
    app.querySelector('.booking-welcome')?.remove();
    app.querySelector('#choose-form .models + p + details')?.remove();
    const cardList=app.querySelectorAll('button[data-model]');
    for(const card of cardList){
      const row=rows.find(m=>m.name===card.dataset.model);
      if(!row)continue;
      const group=document.createElement('div');group.className='qa-model';
      card.replaceWith(group);
      const profile=document.createElement('a');
      profile.href='/my-mmd/qa-preview/model-profile.html?model='+encodeURIComponent(row.key);
      if(document.body.dataset.qa==='fixture')profile.href+='&booking=booking-1';
      if(localized)profile.href+='&lang='+locale;
      profile.textContent=({en:'View profile',zh:'查看资料'})[locale]||'ดูโปรไฟล์';
      profile.setAttribute('aria-label',profile.textContent+' '+row.name);
      group.append(card,profile);
    }
    if(current==='review'){
      document.querySelector('#send-scenario')?.closest('label')?.remove();
      const form=document.querySelector('#review-form');
      if(form){
        const note=document.createElement('p');note.className='qa-end';
        note.textContent='สิ้นสุดการทดสอบ · ไม่มีการส่งคำขอ';
        form.replaceWith(note);
      }
    }
    document.title=(lane==='sigil'?'SĪGIL':'Curated')+' · Booking QA';
  };
  history.replaceState({},'',location.pathname+(localized?'?lang='+locale:''));
  render();
  app.hidden=false;app.inert=false;
})();
