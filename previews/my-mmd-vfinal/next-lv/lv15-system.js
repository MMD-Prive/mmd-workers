'use strict';
// Isolated, in-memory demonstration. No auth, membership or booking APIs.
const lv = {customerWorld:'curated', modelRef:null};
const lvBaseContent=content, lvBaseBind=bind, lvBaseRender=render;
const lvBaseMenu=menuPage, lvBaseRequest=requestPage;
const lvName=()=>world==='sigil'?'MY SĪGIL':'MY MMD';
const lvApprovedPublicPortraits=Object.freeze({
  HITO:'E01-HITO-portrait-4x5.webp',
  HIMA:'E02-HIMA-portrait-4x5.webp',
  HIRO:'E03-HIRO-portrait-4x5.webp',
  HIEI:'E04-HIEI-portrait-4x5.webp'
});
const lvPersonImage=name=>world==='sigil'
  ? `lv15/sigil/${name.toLowerCase()}.webp`
  : `approved-ae-20261119/${lvApprovedPublicPortraits[name]}`;
const lvSelectedRequest=()=>previewRequests.find(r=>r.ref===lv.modelRef&&r.rows.some(([k,v])=>k==='Model อันดับ 1'&&v==='White'));
const lvAction=(label,action,secondary=false)=>`<button type="button" class="${secondary?'secondary':'primary'}" data-lv="${action}">${label}${icon('arrow')}</button>`;

homePage=function(privateMode){
 const allowed=!privateMode||state.access==='active';
 const requests=allowed?previewRequests.filter(r=>r.world===world):[];
 return `<section class="lv15-intro"><div class="lv15-signature"><img src="lv15/${privateMode?'sigil':'curated'}/app-wordmark.svg" alt="${lvName()}"><p>Discreet by desire.<br>Elegance by choice.</p></div><div class="eyebrow">${privateMode?'YOUR PRIVATE HOME':'YOUR EVERYDAY SPACE'}</div><h1>พื้นที่${privateMode?'ส่วนตัว':'สมาชิก'}ของคุณ</h1><p>เรื่องที่ต้องรู้ เรื่องที่ต้องทำ<br>และคนที่พร้อมอยู่ข้างคุณ</p></section>
 <section class="lv15-now"><div class="now-heading"><div><div class="eyebrow">THE DAILY EDIT</div><h2>MMD NOW</h2></div><button class="text-button" data-go="news">ดูทั้งหมด ↗</button></div><button class="lv15-editorial" data-go="${privateMode?'concierge':'news'}"><img src="assets/${privateMode?'kenji-underground.png':'companions-mmd-now.webp'}" alt="${privateMode?'Kenji ใน SĪGIL':'สี่หนุ่ม · MMD NOW'}"><span class="lv15-editorial-copy"><small>${privateMode?'SĪGIL · WITH KENJI':'CURATED · YOUR COMPANY'}</small><strong>${privateMode?'เวลาของคุณ<br>ให้ผมช่วยดูแล':'ช่วงเวลาดี ๆ<br>มีคนไปด้วยกัน'}</strong><span>เปิดดู ${icon('arrow')}</span></span></button></section>
 <section class="lv15-status">${icon(allowed?'shield':'lock')}<div><strong>${allowed?'บัญชีสมาชิกตัวอย่าง':'ยังไม่ได้ตรวจสิทธิ์ Private'}</strong><span>${allowed?`${requests.length} คำขอในแท็บนี้ · ข้อมูลจำลอง`:'ยืนยันแบบจำลองก่อนดูข้อมูลส่วนตัว'}</span></div><button class="icon-btn" data-go="${allowed?'membership':'access'}" aria-label="${allowed?'ดูสมาชิก':'ตรวจสิทธิ์'}">${icon('chevron')}</button></section>
 ${section('วันนี้ ต้องการทำอะไรครับ')}<div class="lv15-quick-grid">${quick('calendar','ดูงานของฉัน','history',true)}${quick('search','ค้นหาและจอง','booking')}${quick('card','สมาชิกและสิทธิ์','membership')}${quick('chat','คุยกับผู้ช่วย','concierge')}</div>
 ${btn('เมนูทั้งหมด','menu',true)}${uiCompanionCard()}
 <section class="lv15-services">${section('พื้นที่ของคุณ')}${row(privateMode?'Black Card':'Red Card','บัตรและสถานะสมาชิก',privateMode?'black-card':'red','card')}${row('Recovery','ติดตรงไหน ให้ผมช่วย','recovery','shield')}${row('โปรไฟล์ของคุณ','ชื่อที่ให้เรียกและการติดต่อ','profile','user')}</section>
 <button class="lv15-world-link" data-lv="${privateMode?'curated':'sigil'}"><span>${privateMode?'กลับพื้นที่ Curated':'พบอีกด้านของ MY MMD'}</span><strong>${privateMode?'MY MMD CURATED':'MY SĪGIL'} ${icon('arrow')}</strong></button>`;
};

uiCompanionCard=function(){
 const name=ui.companions[world];
 return `<section class="companion-card">${name?`<img src="${lvPersonImage(name)}" alt="${name}">`:icon('user')}<div><strong>${name||'เลือกผู้ช่วยหลักของคุณ'}</strong><p>${name?'เปลี่ยนได้ ประวัติยังอยู่ครบ':'เลือก 1 คน ตามสไตล์ที่ชอบ'}</p></div><button data-go="companions">${name?'เปลี่ยน':'เลือก'}</button></section>`;
};
uiCompanionsPage=function(){return `${head('BY YOUR SIDE','เลือกคนที่เข้ากับคุณ','ผู้ช่วยหลัก 1 คน เปลี่ยนได้โดยประวัติยังอยู่ครบ')}<div class="companion-options">${['HIEI','HIRO','HITO','HIMA'].map(n=>`<button type="button" class="companion-option" data-companion="${n}" aria-pressed="${(ui.selectedCompanion||ui.companions[world])===n}"><img src="${lvPersonImage(n)}" alt="${n} · ${lvName()}"><span class="selected-dot">${(ui.selectedCompanion||ui.companions[world])===n?'✓':'+'}</span><strong>${n}</strong><small>${ui.companions[world]===n?'ผู้ช่วยหลักปัจจุบัน':'เลือกคนนี้'}</small></button>`).join('')}</div>${uiButton('เลือกเป็นผู้ช่วยหลัก','save-companion')}${note('Kenji ยังดูแลคำขอให้คุณต่อเนื่อง การเลือกผู้ช่วยไม่ใช่การยืนยัน Model หรือคิวงาน')}`;};

function lvCardPage(){
 return `${head('SĪGIL · MEMBERSHIP','Black Card','บัตรและการดูแลในพื้นที่ส่วนตัว')}<figure class="lv15-card"><img src="lv15/black-card-existing.webp" alt="Black Card · ภาพอ้างอิงเดิม"><figcaption>ภาพอ้างอิงเดิม · รอเทียบกับไฟล์รีทัชล่าสุด</figcaption></figure><div class="state-card">${summary([['บัญชี','สมาชิกตัวอย่าง'],['สิทธิ์ Private',state.access==='active'?'ผ่านการตรวจจำลอง':'ยังไม่ได้ตรวจ'],['ระดับบัตร','—'],['วันหมดอายุ','—']])}</div>${uiCompanionCard()}${btn('เลือกบริการ','booking')}${btn('ให้ Kenji ช่วยดูแล','concierge',true)}${btn('กลับหน้าหลัก','sigil-home',true)}`;
}

menuPage=function(){return lvBaseMenu()+`${section('MY MODEL')}${lvAction('เปิดพื้นที่ Model จำลอง','model',true)}<p class="feedback-copy">สลับบทบาทเพื่อดูขั้นตอนในแท็บนี้ ไม่มีบัญชีหรือคิวงานจริง</p>`;};

function lvModelRequests(){return previewRequests.filter(r=>r.rows.some(([k,v])=>k==='Model อันดับ 1'&&v==='White'));}
modelHome=function(){const jobs=lvModelRequests();return `${head('MY MODEL · WHITE','งานและความพร้อมของคุณ','พื้นที่ Model จำลอง · White')}${photo('tart','TarT · ผู้ช่วยฝั่ง Model')}<section class="lv15-status">${icon('calendar')}<div><strong>${jobs.length} คำขอให้ตรวจความพร้อม</strong><span>${escape(state.availability)}</span></div></section><div class="lv15-quick-grid">${quick('calendar','ดูงานของฉัน','model-jobs',true)}${quick('clock','แจ้งความพร้อม','model-availability')}${quick('user','โปรไฟล์','model-profile')}${quick('chat','ขอความช่วยเหลือ','recovery')}</div>${lvAction('กลับฝั่งลูกค้า','customer',true)}`;};
modelJobs=function(){const jobs=lvModelRequests();return `${head('MY MODEL · REQUESTS','งานของฉัน','รายการที่ส่งจาก Booking ในแท็บเดียวกัน')}${jobs.length?jobs.map(r=>`<button type="button" class="lv15-job-card" data-lv-job="${escape(r.ref)}"><span class="eyebrow">${r.world==='sigil'?'SĪGIL':'CURATED'} · WHITE</span><h2>${escape(r.ref)}</h2>${summary(r.rows.filter(([k])=>['วันและเวลา','งบประมาณ','มีแขกในงานกี่ท่าน'].includes(k)))}<span class="badge gold">${r.confirmed?'ยืนยันงานแล้ว · จำลอง':r.modelResponse==='ready'?'แจ้งความพร้อมแล้ว':r.modelResponse==='unavailable'?'แจ้งว่าไม่สะดวก':'รอตรวจความพร้อม'}</span></button>`).join(''):`<div class="ui-empty">${icon('calendar')}<h2>ยังไม่มีคำขอในแท็บนี้</h2><p>ส่งคำขอ White จากฝั่งลูกค้า<br>แล้วกลับมาดูรายการเดิมได้ที่นี่</p></div>`}${lvAction('กลับฝั่งลูกค้า','customer',true)}`;};
modelJob=function(){const r=lvSelectedRequest();if(!r)return head('MY MODEL','ไม่พบคำขอนี้')+btn('กลับงานของฉัน','model-jobs');return `${head('MY MODEL · WHITE','รายละเอียดคำขอ',escape(r.ref))}<div class="state-card">${summary(r.rows.filter(([k])=>['วันและเวลา','สถานที่','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ','งบประมาณ'].includes(k)))}<p><strong>สถานะ:</strong> ${r.confirmed?'ยืนยันงานแล้ว · จำลอง':r.modelResponse==='ready'?'แจ้งความพร้อมแล้ว':r.modelResponse==='unavailable'?'ไม่สะดวก':'รอตรวจความพร้อม'}</p></div>${note('งบนี้เป็นงบของลูกค้า ยังไม่ใช่ค่าตอบแทนหรือราคาที่ตกลงแล้ว')}${!r.confirmed?`${lvAction('สะดวก · แจ้งความพร้อม','model-ready')}${lvAction('ไม่สะดวก','model-unavailable',true)}`:''}${r.modelResponse==='ready'&&!r.confirmed?`<details class="ui-demo-controls"><summary>ทดสอบขั้นยืนยันงาน</summary><p>จำลองว่าตกลงรายละเอียดครบแล้ว ไม่มีการสร้างงานหรือแจ้งใครจริง</p>${lvAction('จำลองยืนยันงานนี้','confirm-job')}</details>`:''}${btn('กลับงานของฉัน','model-jobs',true)}${lvAction('ดูรายการเดียวกันฝั่งลูกค้า','customer-request',true)}`;};
requestPage=function(){const r=currentPreviewRequest();return lvBaseRequest().replace('ทีมยืนยันงานแล้ว','ยืนยันงานแล้ว · จำลอง')+(r?`<div class="state-card"><p class="eyebrow">MODEL RESPONSE · จำลอง</p><p>${r.confirmed?'ยืนยันรายละเอียดครบแล้วในแบบจำลอง · ใช้รหัสคำขอเดิม':r.modelResponse==='ready'?'White แจ้งว่าสะดวกแล้ว ยังต้องตกลงรายละเอียดก่อนยืนยันงาน':r.modelResponse==='unavailable'?'White ไม่สะดวก ให้ Kenji ช่วยดูทางเลือกต่อ':'ยังไม่มีผลตอบความพร้อม'}</p></div><details class="ui-demo-controls"><summary>ทดสอบขั้นตอนฝั่ง MY MODEL</summary>${lvAction('เปิดรายการนี้ฝั่ง Model','model-from-request',true)}</details>`:'');};

content=function(){if(current==='black-card'||(world==='sigil'&&current==='red'))return lvCardPage();return lvBaseContent();};
bind=function(){
 lvBaseBind();
 app.querySelectorAll('[data-lv-job]').forEach(el=>el.onclick=()=>{lv.modelRef=el.dataset.lvJob;go('model-job','model');});
 app.querySelectorAll('[data-lv]').forEach(el=>el.onclick=()=>{
  const action=el.dataset.lv;
  if(action==='sigil')go('sigil-home','sigil');
  if(action==='curated')go('home','curated');
  if(action==='model'||action==='model-from-request'){
   const r=currentPreviewRequest();lv.customerWorld=world;
   lv.modelRef=action==='model-from-request'?r?.ref:null;
   go(lv.modelRef?'model-job':'model-home','model');
  }
  if(action==='customer')go(lv.customerWorld==='sigil'?'sigil-home':'home',lv.customerWorld);
  if(action==='customer-request'){const r=lvSelectedRequest();if(r)go('request',r.world,r.ref);}
  if(['model-ready','model-unavailable','confirm-job'].includes(action)){
   const r=lvSelectedRequest();if(!r)return;
   if(action==='confirm-job'){
    if(r.modelResponse!=='ready'||r.confirmed)return;
    r.confirmed=true;
   }else if(!r.confirmed){r.modelResponse=action==='model-ready'?'ready':'unavailable';}
   previewStorage.setItem(previewRequestKey,JSON.stringify(previewRequests));render();toast('อัปเดตสถานะจำลองของรายการเดิมแล้ว');
  }
 });
 document.querySelectorAll('.review-worlds a').forEach(a=>a.onclick=e=>{e.preventDefault();const p=new URL(a.href).searchParams;go(p.get('view'),p.get('world'));});
 // Scope the in-app recovery return to the Model area as well.
 if(world==='model')app.querySelectorAll('[data-go="home"]').forEach(b=>b.onclick=()=>go('model-home','model'));
};
render=function(){
 lvBaseRender();
 const mast=app.querySelector('.mast');
 if(mast&&!app.classList.contains('kenji-booking'))mast.classList.add('lv15-mast');
 document.title=`${world==='model'?'MY MODEL':lvName()} · LV15 · พรีวิวระบบจำลอง`;
};
render();
