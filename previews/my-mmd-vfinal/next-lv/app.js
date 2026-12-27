'use strict';
const app=document.querySelector('#app');
const previewMemory=new Map();
// Persist only mock requests on this browser. Never persist membership or access grants.
const persistentPreviewKey='my-mmd-curated-preview-requests-v1';
function readMockRequests(){
  const key='mmd-design-mock:'+persistentPreviewKey;
  const saved=localStorage.getItem(key);
  if(saved!==null)return saved;
  // Carry forward the previous tab-only preview before that tab is closed.
  const previous=sessionStorage.getItem(key);
  if(previous!==null)localStorage.setItem(key,previous);
  return previous;
}
const previewStorage={
  getItem:key=>key===persistentPreviewKey?readMockRequests():previewMemory.get(key)||null,
  setItem:(key,value)=>key===persistentPreviewKey?localStorage.setItem('mmd-design-mock:'+key,value):previewMemory.set(key,value)
};
const previewAssets=window.skinPreviewAssets;
const asset=name=>previewAssets[name];
const q=new URLSearchParams(location.search);
const paths={home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',arrow:'M4 12h16m-6-6 6 6-6 6',back:'M20 12H4m6-6-6 6 6 6',search:'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-3a8 8 0 0 1 16 0v3',card:'M3 4h18v16H3zM3 9h18M6 15h4',gift:'M3 9h18v4H3zM5 13v8h14v-8M12 9v12M12 9C3 9 5 2 8 3c3 0 4 6 4 6s1-6 4-6c4 0 5 6-4 6',calendar:'M4 5h16v16H4zM8 3v4M16 3v4M4 10h16',menu:'M4 6h16M4 12h16M4 18h16',star:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',bell:'M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 21h4',check:'m5 12 4 4L19 6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2',chat:'M3 4h18v13H9l-6 4zM7 9h10M7 12h6',wallet:'M3 5h17v16H3zM3 5l14-3v3M15 11h7v6h-7z',chevron:'m9 5 7 7-7 7',shield:'m12 2 8 3v6c0 6-8 11-8 11S4 17 4 11V5zM8 11l3 3 5-6',sliders:'M4 5h16M4 12h16M4 19h16M8 3v4M16 10v4M10 17v4',book:'M12 5C7 2 3 3 3 3v17s4-1 9 2c5-3 9-2 9-2V3s-4-1-9 2zM12 5v17'};
const icon=n=>`<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[n]||paths.arrow}"/></svg>`;
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const screenList=[
 ['entry','curated','MY MMD · หน้าเปิด'],['loading','curated','หน้ารอเริ่มต้น'],['services','curated','เลือกบริการ'],['promotion','curated','พื้นที่โปรโมชั่น'],['coupon-terms','curated','เงื่อนไขคูปอง'],['line','curated','ยืนยันผ่าน LINE'],['home','curated','Curated · MMD NOW'],['news','curated','MMD NOW · เรื่องที่ควรรู้'],['article','curated','เรื่องราว Partner · Yuki'],
 ['sigil-entry','sigil','SĪGIL · หน้าเปิด'],['sigil-home','sigil','SĪGIL NOW'],['access','sigil','ตรวจสิทธิ์เข้า SĪGIL'],['access-pending','sigil','สิทธิ์อยู่ระหว่างตรวจสอบ'],
 ['booking','sigil','01 · เลือก Model'],['booking-assist','sigil','01 · ให้ช่วยหา Model'],['schedule','sigil','02 · วันเวลาและสถานที่'],['review','sigil','03 · ตรวจคำขอ'],['receipt','sigil','04 · ใบรับคำขอ'],['history','sigil','SĪGIL · งานของฉัน'],['booking-denied','sigil','Private Booking · ไม่มีสิทธิ์'],['booking-error','sigil','Private Booking · ตรวจไม่สำเร็จ'],
 ['care','curated','Care Back · เริ่มต้น'],['wish','curated','Care Back · เขียนคำอวยพร'],['wish-pending','curated','Care Back · รับข้อความแล้ว'],['coupon','curated','Care Back · คูปองพร้อมใช้'],
 ['membership','curated','สมาชิกและสิทธิ์'],['red','curated','Red Card'],['renew','curated','ต่ออายุสมาชิก'],['points','curated','Points'],['wallet','curated','Wallet'],['history','curated','ประวัติบริการ'],['request','sigil','รายละเอียดคำขอ'],['profile','curated','โปรไฟล์'],['concierge','sigil','Kenji · ดูแลสมาชิก'],['notifications','curated','แจ้งเตือน'],['menu','curated','เมนู'],['story','sigil','TMIB · เรื่องราวสี่หนุ่ม'],
 ['model-entry','model','MY MODEL · หน้าเปิด'],['model-home','model','MY MODEL · ภาพรวม'],['model-jobs','model','MY MODEL · งานของฉัน'],['model-job','model','MY MODEL · รายละเอียดงาน'],['model-availability','model','MY MODEL · ความพร้อม'],['model-profile','model','MY MODEL · โปรไฟล์']
];
window.skinScreens=screenList;
const demo=q.get('demo')==='1';
let current=q.get('view')||'entry',world=q.get('world')||screenList.find(x=>x[0]===current)?.[1]||'curated';
const fixture={...(current==='schedule'?{}:{date:'2026-12-15',time:'19:00'}),durationHours:'1.5',guestCount:'2',specialCare:'เจ้าของงาน · ตัวอย่าง',place:'สาทร · สถานที่ตัวอย่าง',area:'กรุงเทพฯ',context:'Dinner',activity:'PN',name:'คุณสมาชิก',contact:'LINE · บัญชีตัวอย่าง',budget:'6500',spec:'บุคลิกสุขุม คุยสบาย',rank1:'ATELIER 01',rank2:'ATELIER 02',rank3:'',alt:'',brief:'ขอคุยรายละเอียดสถานที่ก่อนยืนยัน',mk:false,burn:false};
const state={booking:demo?{...fixture}:{context:'ให้ช่วยแนะนำ',activity:'PN',durationHours:'',guestCount:'',specialCare:'',rank1:'',rank2:'',rank3:'',name:'คุณสมาชิก',contact:'LINE · บัญชีตัวอย่าง'},mode:'pick',access:demo?'active':'unchecked',receipt:demo?'DEMO-1512-001':null,wish:'',wishSent:false,profile:'คุณสมาชิก',availability:'พร้อมรับงาน',modelProfile:'Model Demo',modelPortfolio:'',availabilityDate:'2026-12-15',availabilityTime:'18:00',availabilityNote:'',profileAbout:'',messages:[],modelResponse:null};
const previewNamespace=window.self===window.top?'app':'frame:'+(q.get('view')||'entry');
const previewDefaults=JSON.parse(JSON.stringify(state));
function persistPreviewState(){
  try {previewStorage.setItem('my-mmd-v1-state:'+previewNamespace+':'+world,JSON.stringify(state));return true;}
  catch {return false;}
}
function restorePreviewState(){
  Object.assign(state,JSON.parse(JSON.stringify(previewDefaults)));
  try {
    const stored=JSON.parse(previewStorage.getItem('my-mmd-v1-state:'+previewNamespace+':'+world)||'null');
    if(stored&&typeof stored==='object'&&!Array.isArray(stored)){
      for(const key of Object.keys(previewDefaults)) if(key in stored&&(typeof stored[key]===typeof previewDefaults[key]||(key==='modelResponse'&&typeof stored[key]==='string'))) state[key]=stored[key];
    }
  }catch {}
}
restorePreviewState();
let error='';
const filters={query:'',height:165,weight:95,body:'ทุกแบบ',skin:'ทุกโทน'};
if (q.get('example') === 'body-skin' && current === 'booking' && world === 'curated') {
  filters.body = 'เพรียว';
  filters.skin = 'ผิวขาว';
}

const demoModels=[{name:'White',height:183,weight:76,body:'สมส่วนแบบนักกีฬา',skin:'ผิวสองสี'},{name:'ATELIER 02',height:179,weight:71,body:'เพรียว',skin:'ผิวขาว'},{name:'ATELIER 03',height:188,weight:87,body:'ล่ำ มีกล้าม',skin:'ผิวแทน'}];
const previewRequestKey='my-mmd-curated-preview-requests-v1';
const previewStatus=request=>request?.confirmed?'ยืนยันแล้ว · ตัวอย่าง':'รอตรวจสอบ · ตัวอย่าง';
let previewRequests=[];
try {
  const stored=JSON.parse(previewStorage.getItem(previewRequestKey)||'[]');
  if(Array.isArray(stored)) previewRequests=stored;
} catch {}
function currentPreviewRequest(){
  const ref=new URLSearchParams(location.search).get('ref');
  return previewRequests.find(request=>request.ref===ref&&(request.world||'curated')===world);
}
const sigilBookingViews=['booking','booking-assist','schedule','review'];
const previewAccessKey='my-mmd-sigil-preview-access';
if(demo){
  try {
    const scenario=previewStorage.getItem(previewAccessKey);
    if(['active','pending','renew'].includes(scenario)) state.access=scenario;
  } catch {}
}
const go=(view,w=world,ref)=>{
  const continuing=w===world&&sigilBookingViews.includes(current);
  const draft=['curated','sigil'].includes(w)&&sigilBookingViews.includes(view)
    ? (continuing&&history.state?.draft)||crypto.randomUUID()
    : undefined;
  saveBookingDraft();persistPreviewState();const changedWorld=world!==w;current=view;world=w;if(changedWorld)restorePreviewState();error='';const url=new URL(location.href);url.searchParams.set('view',view);url.searchParams.set('world',w);if(ref)url.searchParams.set('ref',ref);else url.searchParams.delete('ref');history.pushState({view,w,draft},'',url);render();window.scrollTo(0,0)};
const btn=(text,view,secondary=false,w)=>`<button type="button" class="${secondary?'secondary':'primary'}" data-go="${view}" ${w?`data-world="${w}"`:''}>${text}${icon('arrow')}</button>`;
const row=(title,sub,view,i='chevron',w)=>`<button class="row" data-go="${view}" ${w?`data-world="${w}"`:''}><span>${title}${sub?`<small>${sub}</small>`:''}</span>${icon(i)}</button>`;
const head=(en,title,desc='')=>`<div class="page-head"><div class="eyebrow">${en}</div><h1>${title}</h1>${desc?`<p>${desc}</p>`:''}</div>`;
const section=(title,action='')=>`<div class="section-title"><h2>${title}</h2>${action}</div>`;
const note=(text,i='shield')=>`<div class="hint">${icon(i)}<span>${text}</span></div>`;
const field=(name,label,type='text',placeholder='',required=false)=>`<label class="field"><span>${label}${required?' *':''}</span><input type="${type}" name="${name}" value="${escape(state.booking[name]||'')}" placeholder="${placeholder}" ${required?'required':''} ${type==='date'?`min="${new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date())}"`:''} ${type==='number'?'min="1"':''}></label>`;
const select=(name,label,values)=>`<label class="field"><span>${label}</span><select name="${name}">${values.map(v=>`<option ${state.booking[name]===v?'selected':''}>${v}</option>`).join('')}</select></label>`;
const textarea=(name,label,placeholder='')=>`<label class="field"><span>${label}</span><textarea name="${name}" maxlength="600" placeholder="${placeholder}">${escape(state.booking[name]||'')}</textarea></label>`;
const summary=rows=>`<dl class="summary">${rows.filter(x=>x[1]).map(([k,v])=>`<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>`;
const photoSrc=who=>who==='kenji'?(world==='sigil'?'booking-art/checking-access.webp':'assets/kenji-mmd-prive-suit-v2.webp'):who==='yuki'?'assets/yuki-building.webp':who==='tart'?'assets/tart-public.webp':'assets/boss-per-welcome.webp';
const photo=(who,caption='')=>`<div class="hero-photo ${who}"><img src="${photoSrc(who)}" alt="${who==='boss'?'BossPer · Public Master':who==='kenji'?(world==='sigil'?'Kenji · สูทดำและเชิ้ตดำ':'Kenji · สูทสีกรมเข้มและเชิ้ตดำ'):who==='yuki'?'Yuki · Partner':'TarT · Model Scout'}">${caption?`<span class="photo-caption">${caption}</span>`:''}</div>`;
const feature=(who,en,title,desc,to)=>`<button class="hero-card" data-go="${to}">${photo(who)}<div class="hero-copy"><div class="eyebrow">${en}</div><h2>${title}</h2><p>${desc}</p></div></button>`;
const quick=(i,title,to,highlight=false)=>`<button class="quick ${highlight?'highlight':''}" data-go="${to}">${icon(i)}<span>${title}<b>↗</b></span></button>`;
const bRows=()=>{let b=state.booking;return [['วิธีจอง',state.mode==='assist'?'ให้ Kenji ช่วยหา':'เลือก Model'],['Model อันดับ 1',state.mode==='assist'?'รอเสนอรายชื่อ':b.rank1],['สำรองอันดับ 2',state.mode==='pick'?b.rank2:''],['สำรองอันดับ 3',state.mode==='pick'?b.rank3:''],['วันและเวลา',b.date&&`${b.date} · ${b.time}`],['งานกี่ชั่วโมง',b.durationHours?b.durationHours+' ชั่วโมง':''],['มีแขกในงานกี่ท่าน',b.guestCount?b.guestCount+' ท่าน':''],['ดูแลใครเป็นพิเศษ',(world==='sigil'||(b.needsSpecialCare ?? Boolean(b.specialCare))) ? b.specialCare : ''],['เมือง / ย่าน',world==='sigil'||!b.venueStatus?b.area:b.venueStatus==='unknown'?(b.khet||b.amphoe):''],['สถานที่',world!=='sigil'&&b.venueStatus==='unknown'?'ยังไม่ทราบสถานที่':b.place],['หมุดสถานที่',world!=='sigil'&&b.venueStatus==='known'?b.mapLocation:''],['จุดสังเกต',world!=='sigil'&&b.venueStatus==='known'?b.landmarkName:''],['หมุดจุดสังเกต',world!=='sigil'&&b.venueStatus==='known'?b.landmarkPin:''],['ข้อมูลเพิ่มเติม',world!=='sigil'&&b.venueStatus==='known'?b.venueNote:''],['รูปแบบงาน',b.context],['บริการ',world==='sigil'?[b.activity,b.mk?'MK':'',b.burn?'Burn':''].filter(Boolean).join(' · '):'Curated'],['งบประมาณ',b.budget?`${Number(b.budget).toLocaleString('th-TH')} บาท`:'ขอให้ช่วยแนะนำ'],['วันเวลาสำรอง',b.alt?.replace('T',' · ')],['ชื่อที่ให้เรียก',b.name],['ช่องทางติดต่อ',b.contact],['สเปก',state.mode==='assist'?b.spec:''],['หมายเหตุ',b.brief]]};
function stepper(active){
  const steps = ['เลือก Model','วันเวลา','ตรวจคำขอ','ใบรับ'];
  return `<ol class="steps" aria-label="ขั้นตอนการจอง">${steps.map((label,i)=>
    `<li class="${i===active?'current':i<active?'done':''}" ${i===active?'aria-current="step"':''}><span>${i<active?'✓':'0'+(i+1)}</span>${label}</li>`
  ).join('')}</ol>`;
}
function bookingWelcome(){return `<aside class="booking-welcome"><div class="booking-kenji-photo"><img src="assets/kenji-mmd-prive-suit-v2.webp" alt="Kenji · ผู้ดูแลคำขอ"></div><div><div class="eyebrow">BOOK WITH KENJI</div><p>เลือกคนที่สนใจก่อนได้ครับ<br>รายละเอียดและงบค่อยคุยต่อ</p></div></aside>`}

function bookingHeader(){
  const previous = {schedule:state.mode==='assist'?'booking-assist':'booking',review:'schedule',receipt:world==='sigil'?'sigil-home':'home'};
  return `<header class="mast booking-mast">
    <button type="button" class="icon-btn" data-go="${previous[current]||(world==='sigil'?'sigil-home':'home')}" aria-label="ย้อนกลับ">${icon('back')}</button>
    <div><div class="wordmark">Kenji Booking</div><small class="brand-sub">${world==='sigil'?'SĪGIL · PRIVATE':'MY MMD · CURATED'}</small></div>
    <span class="booking-preview-label">พรีวิว</span>
  </header>`;
}
function opening(type){const sig=type==='sigil',mod=type==='model';return `<div class="opening">
 <header class="opening-header"><img class="opening-logo ${sig?'sigil-logo':''}" src="assets/${sig?'sigil-logo.svg':'mmd-approved-gold-black.png'}" alt="${sig?'SĪGIL System':'MMD Privé'}"><span class="location-label">BANGKOK / TH</span></header>
 <div class="opening-intro"><div class="eyebrow">${sig?'A WORLD OF YOUR OWN':mod?'YOUR NEXT CHAPTER':'CURATED MOMENTS, EVERY DAY'}</div><h1>${sig?'MY SĪGIL':mod?'MY MODEL':'MY MMD'}</h1><p>${sig?'เวลาของคุณ ในพื้นที่ที่เป็นคุณ':mod?'ดูแลงานและโอกาสของคุณ':'ทุกวัน มีเรื่องดี ๆ ให้พบกัน'}</p></div>
 <div class="entry-campaign${mod?' model-casting-campaign':''}"><img src="assets/${sig?'sigil-space.webp':mod?'tart-public.webp':'companions-mmd-now.webp'}" alt="${sig?'พื้นที่ส่วนตัว SĪGIL โทนหินดำและแสงทอง':mod?'TarT ในฝั่ง MY MODEL':'Hito, Hiro, Hiei และ Hima ในบรรยากาศกรุงเทพฯ'}"><div class="campaign-overlay"><span class="campaign-label">${mod?'MY MODEL':sig?'PRIVATE EDITION':'MMD PRIVÉ · EDITORIAL'}</span><strong>${sig?'A quieter kind<br>of extraordinary.':mod?'Your next<br>opportunity.':'Good company.<br>Beautiful moments.'}</strong><span>${sig?'พื้นที่สำหรับสมาชิกที่ได้รับสิทธิ์':'ภาพตัวอย่างพื้นที่แคมเปญ'}</span></div></div>
 <div class="opening-cta">${btn(sig?'เข้าสู่พื้นที่สมาชิก':mod?'เข้าสู่ MY MODEL':'เข้าสู่ MY MMD',sig?'access':mod?'model-home':'line',false,type)}<p class="entry-fine">พรีวิวหน้าตา · ไม่มีการเชื่อมบัญชีหรือส่งข้อมูลจริง</p></div>
 <footer class="entry-footer"><span>Discreet by desire.<br>Elegance by choice.</span><span>${sig?'SĪGIL SYSTEM':'MMD PRIVÉ'}</span></footer></div>`}

function homePage(privateMode){return `
 <div class="home-greeting"><div><div class="eyebrow">${privateMode?'SĪGIL · YOUR PRIVATE HOME':'MY MMD · YOUR EVERYDAY SPACE'}</div><h1>ยินดีที่ได้พบกัน</h1></div><button class="avatar-mini" data-go="profile" aria-label="โปรไฟล์ของคุณ">${icon('user')}</button></div>
 <section class="member-strip" aria-label="ข้อมูลสมาชิก"><button data-go="membership"><small>สมาชิกของคุณ</small><strong>${privateMode?'Private member':'MMD Member'} ${icon('chevron')}</strong></button><button data-go="points"><small>Points</small><strong>— ${icon('chevron')}</strong></button></section>
 <section class="home-campaign" aria-label="พื้นที่โฆษณาและโปรโมชั่น"><img src="assets/${privateMode?'sigil-space.webp':'companions-mmd-now.webp'}" alt="${privateMode?'บรรยากาศ SĪGIL':'สี่หนุ่มในช่วงเวลาสบาย ๆ ของกรุงเทพฯ'}"><span class="campaign-label">${privateMode?'SĪGIL · PRIVATE EDITION':'MMD NOW · FEATURED'}</span><div class="campaign-overlay"><span>${privateMode?'เวลาที่เป็นของคุณ':'ช่วงเวลาดี ๆ เริ่มที่นี่'}</span><h2>${privateMode?'Your private<br>point of view.':'A little more<br>to look forward to.'}</h2><button class="campaign-button" data-go="${privateMode?'concierge':'promotion'}">${privateMode?'ให้ Kenji ช่วยดูแล':'ดูเรื่องพิเศษประจำช่วงนี้'} ${icon('arrow')}</button></div></section>
 <div class="home-shortcuts">${quick('search','ค้นหาและจอง','booking',true)}${quick('clock','คำขอของฉัน','history')}${quick('gift','สิทธิ์และคูปอง','coupon')}${quick('chat','ให้ช่วยดูแล','concierge')}</div>
 <div class="now-heading"><div><div class="eyebrow">YOUR DAILY EDIT</div><h2>${privateMode?'SĪGIL NOW':'MMD NOW'}</h2></div><button class="text-button" data-go="news">ดูทั้งหมด ↗</button></div>
 <div class="feed-tabs" role="tablist" aria-label="หมวดข่าว"><button role="tab" aria-selected="true" class="on" data-feed="all">ทั้งหมด</button><button role="tab" aria-selected="false" data-feed="you">สำหรับคุณ</button><button role="tab" aria-selected="false" data-feed="stories">เรื่องราว</button></div>
 <section class="feed-item needs-you" data-feed-item="you"><span class="feed-icon">${icon('calendar')}</span><div><span class="eyebrow">NEEDS YOU</span><h3>มีแผนสำหรับครั้งถัดไปไหม</h3><p>เลือกคนที่สนใจ แล้วฝากรายละเอียดให้ดูแล</p><button class="text-button" data-go="booking">เริ่มคำขอ ${icon('arrow')}</button></div></section>
 <section class="feed-item" data-feed-item="you"><span class="feed-icon">${icon('gift')}</span><div><span class="eyebrow">FOR YOU</span><h3>สิทธิ์ที่เป็นของคุณ</h3><p>ดูคูปองและรายละเอียดตามบัญชีที่ยืนยัน</p><button class="text-button" data-go="coupon">ดูสิทธิ์ของฉัน ${icon('arrow')}</button></div></section>
 <button class="editorial-tile" data-feed-item="stories" data-go="${privateMode?'story':'news'}"><img src="assets/${privateMode?'hiei.webp':'boss-per-welcome.webp'}" alt="${privateMode?'Hiei · SĪGIL':'BossPer · MMD Privé'}"><span><small>MMD LETTER</small><strong>${privateMode?'เรื่องราวหลังประตูลิฟท์':'พื้นที่เล็ก ๆ สำหรับเรื่องดี ๆ'}</strong><span>เปิดอ่าน ${icon('arrow')}</span></span></button>
 <button class="concierge-strip" data-go="concierge"><img src="${privateMode?'booking-art/checking-access.webp':'assets/kenji-mmd-prive-suit-v2.webp'}" alt="${privateMode?'Kenji ในสูทดำ':'Kenji ในสูทกรมเข้ม'}"><span><small>KENJI · CONCIERGE</small><strong>ให้ผมช่วยดูแลไหมครับ</strong></span>${icon('arrow')}</button>`}

function bookingPage(assist){state.mode=assist?'assist':'pick';return `${head(world==='sigil'?'SĪGIL · PRIVATE BOOKING':'MY MMD · CURATED BOOKING','อยากให้ใครไปด้วย','ค้นหาก่อนได้ ยังไม่ต้องระบุงบ')}${stepper(0)}${bookingWelcome()}<div class="tabs"><button data-mode="pick" class="${state.mode==='pick'?'on':''}">เลือกด้วยตัวเอง</button><button data-mode="assist" class="${state.mode==='assist'?'on':''}">ให้ Kenji ช่วยเลือก</button></div><form id="choose-form">${state.mode==='pick'?`
 <div class="search"><input id="model-search" type="search" value="${escape(filters.query)}" aria-label="ค้นหาชื่อหรือรหัส" placeholder="ชื่อหรือรหัสนายแบบ"><button type="button" data-action="search" aria-label="ค้นหา">${icon('search')}</button></div>
 <details class="filter-panel" ${filters.body!=='ทุกแบบ'||filters.skin!=='ทุกโทน'?'open':''}><summary>${icon('sliders')} ปรับตัวกรอง <span class="filter-count">ส่วนสูง · น้ำหนัก · รูปร่าง · สีผิว</span></summary><label class="range-field"><span>ส่วนสูงอย่างน้อย <output id="height-output">${filters.height} ซม.</output></span><input type="range" id="filter-height" min="165" max="195" value="${filters.height}" aria-label="ส่วนสูงอย่างน้อย"></label><label class="range-field"><span>น้ำหนักไม่เกิน <output id="weight-output">${filters.weight} กก.</output></span><input type="range" id="filter-weight" min="55" max="95" value="${filters.weight}" aria-label="น้ำหนักไม่เกิน"></label><label class="field"><span>รูปร่าง</span><select id="filter-body">${['ทุกแบบ','เพรียว','สมส่วนแบบนักกีฬา','ล่ำ มีกล้าม'].map(v=>`<option ${filters.body===v?'selected':''}>${v}</option>`).join('')}</select></label><label class="field"><span>สีผิว</span><select id="filter-skin">${['ทุกโทน','ผิวขาว','ผิวสองสี','ผิวแทน'].map(v=>`<option ${filters.skin===v?'selected':''}>${v}</option>`).join('')}</select></label><button type="button" class="text-button" data-action="reset-filters">เลือกทั้งหมด · ล้างตัวกรอง</button></details>
 <div class="result-head"><p id="search-status" aria-live="polite">${demoModels.length} โปรไฟล์ตัวอย่าง</p><span>รายการจำลอง</span></div>
 <div class="models">${demoModels.map((m,i)=>`<button type="button" class="model-card ${state.booking.rank1===m.name?'selected':''}" data-model="${m.name}" data-height="${m.height}" data-weight="${m.weight}" data-body="${m.body}" data-skin="${m.skin}" aria-pressed="${state.booking.rank1===m.name}"><div class="model-art">${icon('user')}<small>PROFILE PREVIEW</small><span class="model-index">0${i+1}</span></div><span class="selected-mark" ${state.booking.rank1!==m.name?'hidden':''}>✓</span><div class="model-body"><strong>${m.name}</strong><p>${m.height} ซม. · ${m.weight} กก.</p><small>${m.body} · ${m.skin}</small></div></button>`).join('')}</div>
 <p id="search-empty" class="empty-state" hidden>ยังไม่มีรายการที่ตรงกับตัวกรองนี้<br><button type="button" class="text-button" data-action="reset-filters">กลับไปดูทั้งหมด →</button></p>
 <details><summary>มีชื่อในใจ หรืออยากเลือกสำรอง</summary>${field('rank1','อันดับ 1','text','ชื่อหรือรหัสนายแบบ')}${field('rank2','สำรองอันดับ 2','text','ไม่บังคับ')}${field('rank3','สำรองอันดับ 3','text','ไม่บังคับ')}</details>`:`<div class="quiet-panel"><div class="eyebrow">TELL ME A LITTLE MORE</div><h2>แบบไหนที่ตรงใจคุณ</h2><p class="muted">ไม่ต้องรู้ชื่อก็เริ่มได้ ฝากความต้องการไว้ให้ Kenji ช่วยคัดเลือก</p></div>${textarea('spec','สิ่งที่อยากให้ใส่ใจ','บุคลิก ลุค หรือบรรยากาศที่อยากได้')}${select('body','รูปร่างที่ชอบ',['ให้ช่วยแนะนำ','เพรียว','สมส่วนแบบนักกีฬา','ล่ำ มีกล้าม','ยืดหยุ่นได้'])}`} ${error?`<p class="error" role="alert">${error}</p>`:''}<div class="booking-actions"><button class="primary" type="submit">ต่อไป · วันและรายละเอียด ${icon('arrow')}</button></div></form>${note('ภาพและข้อมูลนายแบบเป็นตัวอย่างเพื่อดูหน้าตา การเลือกยังไม่ใช่การยืนยันคิว')}`}

function bookingEventFields(){
  if(world==='sigil') return `<fieldset class="event-details">
    <legend>รายละเอียดงาน</legend>
    <p class="muted">บอก Kenji ว่ามีใครในงานและอยากให้ดูแลอย่างไร</p>
    <div class="two">
      ${field('guestCount','มีแขกในงานกี่ท่าน','number','จำนวนแขก',true)}
      <label class="field"><span>งานกี่ชั่วโมง *</span><input type="number" name="durationHours" min="0.25" step="any" inputmode="decimal" required value="${escape(state.booking.durationHours||'')}" placeholder="เช่น 1.5"></label>
    </div>
    ${textarea('specialCare','ดูแลใครเป็นพิเศษ · ถ้ามี','ชื่อเรียกหรือบทบาทในงาน')}
  </fieldset>`;
  const needsCare=state.booking.needsSpecialCare ?? Boolean(state.booking.specialCare);
  return `<fieldset class="event-details">
    <legend>รายละเอียดงาน</legend>
    <p class="muted">บอก Kenji ว่ามีใครในงานและอยากให้ดูแลอย่างไร</p>
    <div class="field">
      <label for="guest-count">มีแขกในงานกี่ท่าน *</label>
      <div class="intake-controls">
        <button type="button" data-guest-step="-1" aria-label="ลดจำนวนแขก">−</button>
        <input id="guest-count" name="guestCount" type="number" inputmode="numeric" min="1" step="1" required value="${escape(state.booking.guestCount||'')}">
        <button type="button" data-guest-step="1" aria-label="เพิ่มจำนวนแขก">+</button>
      </div>
    </div>
    <label class="field"><span>งานกี่ชั่วโมง *</span>
      <input id="duration-hours" type="number" name="durationHours" min="0.25" step="any" inputmode="decimal" required value="${escape(state.booking.durationHours||'')}" placeholder="ระบุเอง เช่น 1.5">
    </label>
    <div class="intake-controls" aria-label="เลือกระยะเวลางาน">
      ${[1,2,3,4].map(hours=>`<button type="button" data-hours="${hours}" aria-pressed="${Number(state.booking.durationHours)===hours}">${hours} ชม.</button>`).join('')}
      <button type="button" id="custom-hours">ระบุเอง</button>
    </div>
    <label class="check"><input id="needs-special-care" type="checkbox" name="needsSpecialCare" ${needsCare?'checked':''} aria-controls="special-care-details"> มีคนที่อยากให้ดูแลเป็นพิเศษ</label>
    <div id="special-care-details" ${needsCare?'':'hidden'}>${textarea('specialCare','รายละเอียดการดูแล','ชื่อเรียกหรือบทบาทในงาน')}</div>
  </fieldset>`;
}
function curatedScheduleFields(){
  const b=state.booking;
  const now=new Date();
  const currentSlot=new Date(Math.floor(now.getTime()/1800000)*1800000);
  const date=b.date||new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(currentSlot);
  const time=b.time||new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(currentSlot);
  const options=(values,selected)=>values.map(value=>`<option ${value===selected?'selected':''}>${escape(value)}</option>`).join('');
  const numbers=count=>Array.from({length:count},(_,i)=>String(i).padStart(2,'0'));
  const known=(b.venueStatus||'known')==='known';
  const districts=thaiDistricts['กรุงเทพมหานคร'].map(name=>'เขต'+name);
  const amphoes=Object.entries(thaiDistricts).filter(([province])=>province!=='กรุงเทพมหานคร').map(([province,names])=>
    `<optgroup label="${escape(province)}">${options(names.map(name=>'อำเภอ'+name+' · '+province),b.amphoe)}</optgroup>`).join('');
  const [hour,minute]=time.split(':');
  const minuteOptions=options(['00','30'],Number(minute)>=30?'30':'00');
  return `<div class="field"><label for="booking-date">วันที่ *</label><div class="booking-date-row"><input id="booking-date" class="has-calendar-button" type="date" name="date" required min="${new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(now)}" value="${escape(date)}"><button id="booking-calendar" type="button" class="ghost" aria-label="เปิดปฏิทิน" aria-haspopup="dialog">${icon('calendar')}</button></div></div>
    <dialog id="booking-date-picker" aria-labelledby="booking-date-heading">
      <div class="booking-calendar-header">
        <button type="button" id="booking-prev-month" aria-label="เดือนก่อนหน้า">‹</button>
        <h2 id="booking-date-heading" aria-live="polite"></h2>
        <button type="button" id="booking-next-month" aria-label="เดือนถัดไป">›</button>
      </div>
      <div class="booking-calendar-grid" id="booking-days"></div>
      <button type="button" class="ghost" id="booking-close-calendar">ปิดปฏิทิน</button>
    </dialog>
    <div class="two">
      <label class="field"><span>ชั่วโมง (24 ชม.)</span><select id="booking-hour">${options(numbers(24),hour)}</select></label>
      <label class="field"><span>นาที</span><select id="booking-minute">${minuteOptions}</select></label>
    </div><input type="hidden" name="time" value="${hour}:${Number(minute)>=30?'30':'00'}">
    <fieldset class="event-details"><legend>สถานที่นัดหมาย</legend>
      <label class="field"><span>ทราบสถานที่แล้วหรือยัง</span><select name="venueStatus"><option value="known" ${known?'selected':''}>ทราบสถานที่</option><option value="unknown" ${known?'':'selected'}>ยังไม่ทราบ</option></select></label>
      <div id="venue-known" ${known?'':'hidden'}>
        <div class="venue-map-row">
          ${field('place','ชื่อสถานที่','text','เช่น ชื่อร้าน โรงแรม หรือที่อยู่บ้าน')}
          <a id="map-open" class="venue-map-icon" target="_blank" rel="noopener noreferrer" aria-label="ค้นหาจุดใกล้เคียงใน Google Maps" title="ค้นหาจุดใกล้เคียงใน Google Maps"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></svg></a>
        </div>
        <p class="muted" id="map-value">${b.mapLocation?'บันทึกหมุดตัวอย่างแล้ว':''}</p>
        <input type="hidden" name="mapLocation" value="${escape(b.mapLocation||'')}">
        <button class="text-button" type="button" id="landmark-open">+ เพิ่มจุดสังเกต</button>
        <p class="muted" id="landmark-value">${escape(b.landmarkName||'')}</p>
        <input type="hidden" name="landmarkName" value="${escape(b.landmarkName||'')}">
        <input type="hidden" name="landmarkPin" value="${escape(b.landmarkPin||'')}">
        <dialog id="map-dialog" aria-labelledby="map-heading">
          <h2 id="map-heading">ตรวจสถานที่นัดหมาย</h2>
          <label class="field"><span>ค้นหาชื่อสถานที่หรือจุดสังเกต</span><input id="map-query" type="search"></label>
          <label class="check"><input id="map-as-landmark" type="checkbox"> ใช้เป็นจุดสังเกต</label>
          <p class="muted" id="map-source"></p>
          <button class="btn secondary" type="button" id="landmark-search">ค้นหาใกล้ที่อยู่</button>
          <div id="map-results" aria-live="polite"></div>
          <a class="btn secondary" id="map-nearby" target="_blank" rel="noopener noreferrer">ค้นหาจุดใกล้เคียงใน Google Maps ↗</a>
          <button class="btn secondary" type="button" id="map-cancel">กลับไปแก้ชื่อ</button>
        </dialog>
        ${textarea('venueNote','ข้อมูลเพิ่มเติม','เช่น เลขที่ห้อง ให้รอที่ล็อบบี้ หรือรอหน้าร้านค้า')}
      </div>
      <div id="venue-unknown" ${known?'hidden':''}>
        <p class="muted">เลือกอำเภอหรือเขตอย่างใดอย่างหนึ่ง</p>
        <label class="field"><span>อำเภอ</span><select name="amphoe"><option value="">เลือกอำเภอ</option>${amphoes}</select></label>
        <label class="field"><span>เขตในกรุงเทพฯ</span><select name="khet"><option value="">เลือกเขต</option>${options(districts,b.khet)}</select></label>
      </div>
    </fieldset>`;
}
function bindBookingCalendar(form){
  const date=form.querySelector('#booking-date');
  const dialog=form.querySelector('#booking-date-picker');
  const open=form.querySelector('#booking-calendar');
  const previous=form.querySelector('#booking-prev-month');
  const next=form.querySelector('#booking-next-month');
  const heading=form.querySelector('#booking-date-heading');
  const days=form.querySelector('#booking-days');
  const monthLabel=new Intl.DateTimeFormat('th-TH',{month:'long',year:'numeric',timeZone:'UTC'});
  const dayLabel=new Intl.DateTimeFormat('th-TH',{dateStyle:'full',timeZone:'UTC'});
  const earliestMonth=date.min.slice(0,7);
  let month;
  const renderMonth=()=>{
    const year=month.getUTCFullYear();
    const index=month.getUTCMonth();
    const count=new Date(Date.UTC(year,index+1,0)).getUTCDate();
    heading.textContent=monthLabel.format(month);
    previous.disabled=month.toISOString().slice(0,7)<=earliestMonth;
    days.innerHTML=['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'].map(label=>`<span>${label}</span>`).join('')
      +'<span aria-hidden="true"></span>'.repeat(month.getUTCDay())
      +Array.from({length:count},(_,i)=>{
        const day=new Date(Date.UTC(year,index,i+1));
        const value=day.toISOString().slice(0,10);
        return `<button type="button" data-date="${value}" aria-label="${dayLabel.format(day)}" aria-pressed="${date.value===value}" ${value<date.min?'disabled':''}>${i+1}</button>`;
      }).join('');
  };
  open.onclick=()=>{
    const selected=date.value>=date.min?date.value:date.min;
    month=new Date(selected.slice(0,7)+'-01T00:00:00Z');
    renderMonth();
    dialog.showModal();
    (days.querySelector('[aria-pressed="true"]:enabled')||days.querySelector('button:enabled')).focus();
  };
  previous.onclick=()=>{month.setUTCMonth(month.getUTCMonth()-1);renderMonth();};
  next.onclick=()=>{month.setUTCMonth(month.getUTCMonth()+1);renderMonth();};
  days.onclick=event=>{
    const button=event.target.closest('button[data-date]:enabled');
    if(!button)return;
    date.value=button.dataset.date;
    date.dispatchEvent(new Event('change',{bubbles:true}));
    dialog.close();
  };
  form.querySelector('#booking-close-calendar').onclick=()=>dialog.close();
  dialog.onclose=()=>open.focus();
}
function bindCuratedSchedule(form){
  const {venueStatus,place,amphoe,khet,time,mapLocation}=form.elements;
  const find=id=>form.querySelector('#'+id);
  bindBookingCalendar(form);
  const hour=find('booking-hour'),minute=find('booking-minute');
  hour.onchange=minute.onchange=()=>{time.value=hour.value+':'+minute.value;};
  const updateVenue=()=>{
    const known=venueStatus.value==='known';
    find('venue-known').hidden=!known;
    find('venue-unknown').hidden=known;
    place.required=known;
  };
  venueStatus.onchange=updateVenue;
  updateVenue();
  amphoe.onchange=()=>{if(amphoe.value)khet.value='';};
  khet.onchange=()=>{if(khet.value)amphoe.value='';};
  const dialog=find('map-dialog');
  const results=find('map-results');
  const samplePlaces=[
    {name:'Himai Shop · สาขาตัวอย่าง A',address:'พื้นที่ตัวอย่าง A',pin:'13.7200, 100.5300'},
    {name:'Himai Shop · สาขาตัวอย่าง B',address:'พื้นที่ตัวอย่าง B',pin:'13.7400, 100.5500'}
  ];
  const mapButton=find('map-open');
  const updateMapLink=()=>{
    const name=place.value.trim();
    const url=new URL('https://www.google.com/maps/search/');
    url.searchParams.set('api','1');
    url.searchParams.set('query','สถานที่ใกล้ '+name);
    if(name)mapButton.href='#';
    else mapButton.removeAttribute('href');
  };
  updateMapLink();
  mapButton.onclick=event=>{event.preventDefault();openMapSearch();};
  let landmarkAddress=place.value.trim();
  const clearLandmarkForChangedAddress=()=>{
    if(place.value.trim()===landmarkAddress)return;
    landmarkAddress=place.value.trim();
    form.elements.landmarkName.value='';
    form.elements.landmarkPin.value='';
    find('landmark-value').textContent='';
  };
  place.addEventListener('input',()=>{
    updateMapLink();
    clearLandmarkForChangedAddress();
  });
  const searchInput=find('map-query');
  const asLandmark=find('map-as-landmark');
  const searchButton=find('landmark-search');
  const source=find('map-source');
  let activeSearch;
  const showChoices=matches=>{
    for(const result of matches){
      const choice=document.createElement('button');
      choice.type='button';
      choice.className='btn secondary';
      choice.textContent=[result.name,result.address,...(result.attributions||[])].filter(Boolean).join(' · ');
      choice.onclick=()=>{
        if(asLandmark.checked){
          form.elements.landmarkName.value=result.name;
          form.elements.landmarkPin.value=result.pin;
          find('landmark-value').textContent=result.name;
          dialog.close();
          return;
        }
        place.value=result.name;
        clearLandmarkForChangedAddress();
        updateMapLink();
        mapLocation.value=result.pin;
        find('map-value').textContent='บันทึกหมุดตัวอย่างแล้ว · '+result.pin;
        dialog.close();
      };
      results.append(choice);
    }
  };
  const refreshMapResults=()=>{
    activeSearch?.abort();
    results.replaceChildren();
    searchButton.hidden=!asLandmark.checked;
    source.textContent=asLandmark.checked?'จุดสังเกตจำลองสำหรับพรีวิว':'ผลค้นหาจำลองสำหรับพรีวิว';
    if(asLandmark.checked)return;
    const query=searchInput.value.trim().toLowerCase();
    const matches=query?samplePlaces.filter(result=>result.name.toLowerCase().includes(query)):[];
    if(!matches.length)results.textContent='ไม่พบในรายการตัวอย่าง';
    showChoices(matches);
  };
  const searchLandmarks=()=>{
    refreshMapResults();
    const query=searchInput.value.trim();
    if(!query){results.textContent='พิมพ์ชื่อจุดสังเกตจำลองก่อนค้นหา';return;}
    source.textContent='ข้อมูลจำลอง · ไม่ได้ค้นหาหรือยืนยันระยะทางจริง';
    results.replaceChildren();
    showChoices([{name:query+' · จุดสังเกตจำลอง',address:'ใกล้สถานที่ตัวอย่าง',pin:'DEMO-LANDMARK-01',attributions:[]}]);
  };
  searchButton.onclick=searchLandmarks;
  searchInput.oninput=asLandmark.onchange=refreshMapResults;
  dialog.addEventListener('close',()=>{if(!dialog.open)activeSearch?.abort();});
  searchInput.onkeydown=event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    if(asLandmark.checked)searchLandmarks();
  };
  const openMapSearch=(landmark=false)=>{
    const name=place.value.trim();
    if(venueStatus.value!=='known'||dialog.open)return;
    if(!name){place.reportValidity();place.focus();return;}
    searchInput.value=landmark?'':name;
    asLandmark.checked=landmark;
    find('map-nearby').removeAttribute('href');
    refreshMapResults();
    dialog.showModal();
  };
  find('landmark-open').onclick=()=>openMapSearch(true);
  let venueEdited=false;
  place.addEventListener('change',()=>{
    venueEdited=true;
    mapLocation.value='';
    find('map-value').textContent='';
  });
  place.addEventListener('blur',event=>{
    const shouldSearch=venueEdited && event.relatedTarget!==mapButton;
    venueEdited=false;
    if(shouldSearch && place.value.trim())openMapSearch();
  });
  place.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing)return;
    event.preventDefault();
    openMapSearch();
  });
  find('map-cancel').onclick=()=>dialog.close();

}
function schedulePage(){return `${head('BOOK WITH KENJI','วันเวลาและสถานที่','เลือกช่วงเวลาที่คุณสะดวก')}${stepper(1)}<span class="badge gold">${state.mode==='assist'?'ให้ Kenji ช่วยหา':escape(state.booking.rank1||'ยังไม่เลือก Model')}</span><form id="schedule-form">${world==='sigil'?`<div class="two">${field('date','วันที่','date','',true)}${field('time','เวลา','time','',true)}</div>${field('area','เมือง / ย่าน','text','เช่น สาทร',true)}${field('place','สถานที่นัดหมาย','text','ระบุชื่อสถานที่หรือพื้นที่คร่าว ๆ',true)}`:curatedScheduleFields()}${bookingEventFields()}${field('budget','งบประมาณที่สะดวก · บาท','number','เว้นได้หากต้องการคำแนะนำ')}<details><summary>รูปแบบงานและรายละเอียดเพิ่มเติม</summary>${select('context','รูปแบบงาน',['ให้ช่วยแนะนำ','Dinner','Café','City Day','Travel','Event','Companion','Appearance'])}${world==='sigil'?`${select('activity','ประเภทบริการ',['PN','VIP','Private Review'])}<div class="two"><label class="check"><input type="checkbox" name="mk" ${state.booking.mk?'checked':''}> MK</label><label class="check"><input type="checkbox" name="burn" ${state.booking.burn?'checked':''}> Burn</label></div>`:''}${field('alt','วันเวลาสำรอง','datetime-local')}${textarea('brief','บรีฟ / หมายเหตุ')}</details><details><summary>ชื่อและช่องทางติดต่อ</summary>${field('name','ชื่อที่ให้เรียก','text','',true)}${field('contact','ช่องทางติดต่อ','text','LINE หรือช่องทางที่สะดวก',true)}</details>${note('เวลาประเทศไทย · คิวและสถานที่ต้องตรวจสอบก่อนยืนยัน','clock')}${error?`<p class="error" role="alert">${error}</p>`:''}<div class="button-row booking-actions"><button type="submit" class="primary">ต่อไป · ตรวจคำขอ ${icon('arrow')}</button></div></form>`}
function bookingReviewGroups(){
  const rows = bRows();
  const groups = [
    ['Model และรูปแบบงาน','booking',['วิธีจอง','Model อันดับ 1','สำรองอันดับ 2','สำรองอันดับ 3','สเปก','รูปแบบงาน','บริการ','งบประมาณ']],
    ['วันเวลาและสถานที่','schedule',['วันและเวลา','งานกี่ชั่วโมง','วันเวลาสำรอง','เมือง / ย่าน','สถานที่','หมุดสถานที่','จุดสังเกต','หมุดจุดสังเกต','ข้อมูลเพิ่มเติม']],
    ['แขกและการดูแล','schedule',['มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ']],
    ['ข้อมูลติดต่อ','schedule',['ชื่อที่ให้เรียก','ช่องทางติดต่อ','หมายเหตุ']]
  ];
  return groups.map(([label,view,keys])=>`<section class="booking-summary-group">
    <div class="booking-group-head"><h2>${label}</h2><button type="button" class="text-button" data-go="${view==='booking'&&state.mode==='assist'?'booking-assist':view}">แก้ไข</button></div>
    ${summary(rows.filter(([key])=>keys.includes(key)))}
  </section>`).join('');
}
function validateBookingRequest(){
 const b=state.booking;
 if(state.mode==='pick'&&!b.rank1)return 'เลือก Model อันดับ 1 ก่อนส่งคำขอ';
 const ranks=[b.rank1,b.rank2,b.rank3].filter(Boolean).map(x=>x.trim().toLowerCase());
 if(new Set(ranks).size!==ranks.length)return 'Model แต่ละอันดับต้องไม่ซ้ำกัน';
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
 if(!/^\d{4}-\d{2}-\d{2}$/.test(b.date||'')||b.date<today||!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time||''))return 'ระบุวันและเวลาปัจจุบันหรือในอนาคตให้ครบ';
 if(!(Number(b.durationHours)>0)||!Number.isInteger(Number(b.guestCount))||Number(b.guestCount)<1)return 'ระบุระยะเวลาและจำนวนแขกให้ครบ';
 if(world==='sigil'?(!b.area||!b.place):(b.venueStatus==='unknown'?(!b.khet&&!b.amphoe):!b.place))return 'ระบุสถานที่หรือย่านนัดหมายให้ครบ';
 if(!b.name?.trim()||!b.contact?.trim())return 'ระบุชื่อและช่องทางติดต่อ';
 if(b.budget&&!(Number(b.budget)>0))return 'ตรวจงบประมาณอีกครั้ง';
 return '';
}
function reviewPage(){return `${head('ONE LAST LOOK','ตรวจคำขอ','ดูรายละเอียดอีกครั้งก่อนส่งให้ Kenji')}${stepper(2)}${error?`<p class="error" role="alert">${escape(error)}</p>`:''}${bookingReviewGroups()}${note('คำขอนี้ยังไม่ยืนยัน Model คิว ราคา หรือการชำระเงิน')}<label class="field"><span>สถานะส่งคำขอจำลอง</span><select id="send-scenario"><option value="success">ส่งสำเร็จ</option><option value="error">ส่งไม่สำเร็จ · เก็บข้อมูลไว้</option></select></label><form id="review-form"><label class="check"><input type="checkbox" id="confirm" required><span>ตรวจรายละเอียดแล้ว และเข้าใจว่านี่คือการส่งคำขอจำลอง</span></label><div class="button-row booking-actions"><button type="submit" class="primary" id="send-request" disabled>ลองส่งคำขอ ${icon('arrow')}</button></div></form>`}
function receiptPage(){const request=currentPreviewRequest();if(!request&&!demo)return head('REQUEST RECEIPT','ยังไม่มีใบรับคำขอในแท็บนี้')+btn('ดูคำขอของฉัน','history',true);return `${head('REQUEST RECEIPT','ใบรับคำขอ','Kenji จะช่วยดูแลขั้นตอนถัดไปครับ')}${stepper(3)}<div class="receipt"><div class="seal">${icon('check')}</div><span class="badge gold">${previewStatus(request)}</span><h2>ได้รับคำขอแล้ว</h2><div class="receipt-id">${escape(request?.ref||state.receipt||'DEMO-1512-001')}</div>${summary((request?.rows||bRows()).filter(x=>['Model อันดับ 1','วันและเวลา','งานกี่ชั่วโมง','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ','สถานที่','จุดสังเกต','หมุดจุดสังเกต'].includes(x[0])||(world==='sigil'&&x[0]==='งบประมาณ')))}</div><div class="next-step"><span>1</span><p><strong>ตรวจรายละเอียดและคิว</strong>ยังไม่มีการล็อก Model หรือเรียกเก็บเงิน</p></div><div class="next-step"><span>2</span><p><strong>ติดต่อกลับทางช่องทางที่ระบุ</strong>เพื่อให้คุณตรวจและยืนยันรายละเอียดอีกครั้ง</p></div>${request?`<button type="button" class="primary" data-go="request" data-ref="${escape(request.ref)}">ติดตามคำขอ${icon('arrow')}</button>`:btn('ติดตามคำขอ','request')}${world==='sigil'&&request?`<button type="button" class="secondary" data-go="history" data-world="sigil" data-ref="${escape(request.ref)}">ดูงานของฉัน${icon('arrow')}</button>`:''}${world==='sigil'?btn('กลับ SĪGIL NOW','sigil-home',true,'sigil'):btn('กลับ MMD NOW','home',true,'curated')}`}
function carePage(){return `${head('A LITTLE CARE, BACK TO YOU','Care Back','คำอวยพรเล็ก ๆ ที่มีความหมายกับเรา')}<div class="wish-art"><span class="giant">“</span><small>FROM YOU, WITH CARE</small><p>เรื่องดี ๆ ของเรา<br>มีคุณอยู่ด้วยเสมอ</p></div>${section('พื้นที่ของคุณ')}${row('ฝากคำอวยพร','เขียนข้อความในแบบของคุณ','wish','chat')}${row('คูปองของคุณ','ดูสิทธิ์และสถานะในที่เดียว','coupon','gift')}${note('ตัวอย่างหน้าตา Care Back · เงื่อนไขและสิทธิ์จริงแสดงตามข้อมูลที่ยืนยัน')}${btn('เริ่มเขียนคำอวยพร','wish')}`}
function wishPage(){return `${head('YOUR WORDS MATTER','ฝากคำอวยพร','ขอบคุณที่เป็นส่วนหนึ่งของ MMD')}<div class="kicker-line"></div><p class="quote">ข้อความจากคุณ<br>ทำให้วันนี้พิเศษขึ้น</p><form id="wish-form"><label class="field"><span>คำอวยพรของคุณ</span><textarea id="wish-text" required maxlength="600" placeholder="เขียนความรู้สึกหรือคำอวยพรถึง MMD">${escape(state.wish)}</textarea></label><p class="muted"><span id="wish-count">${state.wish.length}</span> / 600 ตัวอักษร</p><label class="check"><input type="checkbox" id="wish-consent"><span>อนุญาตให้ใช้ข้อความนี้ในพื้นที่คำอวยพรของ MMD</span></label><button class="primary" type="submit">ส่งคำอวยพร ${icon('arrow')}</button></form>${btn('กลับ Care Back','care',true)}`}
function pendingWish(){return `${head('WITH THANKS','ได้รับคำอวยพรแล้ว','ขอบคุณที่ฝากความรู้สึกดี ๆ ให้เรา')}<div class="panel"><div class="seal">${icon('check')}</div><div class="eyebrow">YOUR MESSAGE</div><p class="quote">“${escape(state.wish||'ขอให้ MMD เติบโตพร้อมรอยยิ้ม และมีเรื่องราวดี ๆ ต่อไปนะครับ')}”</p><span class="badge gold">อยู่ระหว่างตรวจสอบสิทธิ์</span></div>${note('สถานะคูปองจะแสดงที่ Care Back เมื่อการตรวจสอบเสร็จสิ้น')}${btn('กลับ Care Back','care')}`}
function couponPage(){return `${head('CARE BACK · YOUR COUPON','สิ่งดี ๆ สำหรับคุณ','เก็บคูปองไว้ใช้ในโอกาสที่เหมาะกับคุณ')}<div class="coupon-ticket"><span class="badge gold">พร้อมใช้ · ตัวอย่าง</span><div class="kicker-line"></div><div class="eyebrow">A LITTLE THANK YOU</div><h2>Care Back</h2><p>สิทธิ์พิเศษสำหรับสมาชิก<br>ใช้ตามเงื่อนไขของคูปองที่ได้รับ</p><div class="ticket-code">DEMO · CAREBACK</div><p>วันหมดอายุ · ตามสิทธิ์ที่ได้รับ<br>คูปองนี้เป็นตัวอย่างสำหรับตรวจ Skin</p></div>${row('ดูเงื่อนไขคูปอง','ใช้ได้ตามประเภทบริการและสิทธิ์ที่ระบุ','coupon-terms','book')}${btn('เลือกใช้กับคำขอ','booking',false,'sigil')}${btn('กลับ Care Back','care',true)}`}
function membershipPage(){return `${head('YOUR MEMBERSHIP','สมาชิกของคุณ','พื้นที่สำหรับสิทธิ์ที่เป็นของคุณ')}<div class="member-card"><small>${world==='sigil'?'SĪGIL SYSTEM':'MMD PRIVÉ'} · MEMBER</small><h2>${world==='sigil'?'PRIVATE ACCESS':'RED CARD'}</h2><p>DEMO MEMBER · 0001</p></div><div class="quiet-meta"><span>สถานะตัวอย่าง</span><strong>สมาชิกปัจจุบัน</strong></div>${row('ดูบัตรและสิทธิ์','รายละเอียดสมาชิก','red','card')}${row('ต่ออายุสมาชิก','ตรวจเงื่อนไขก่อนดำเนินการ','renew','calendar')}${row('Points','ยอดแต้มและประวัติ','points','star')}${row('Wallet','ยอดคงเหลือและรายการ','wallet','wallet')}${row('Care Back และคูปอง','คำอวยพรและสิทธิ์พิเศษ','care','gift')}`}
function redPage(){return `${head('MMD PRIVÉ · MEMBER CARD',world==='sigil'?'Private Access':'Red Card','สิทธิ์สมาชิกในพื้นที่ของคุณ')}${world==='sigil'?'<div class="private-card-art"><img src="assets/sigil-logo.svg" alt="SĪGIL System"><span>PRIVATE MEMBERSHIP</span></div>':'<img class="card-art" src="assets/redcard.webp" alt="Red Card">'}${summary([['สมาชิก','คุณสมาชิก · DEMO'],['สถานะ','ตัวอย่างสมาชิกปัจจุบัน'],['รายละเอียดสิทธิ์','แสดงตามสมาชิกที่ยืนยัน']])}${section('บริการสมาชิก')}${row('ค้นหาและจอง','เริ่มคำขอใหม่','booking')}${row('Care Back','คำอวยพรและคูปอง','care')}${btn('ต่ออายุสมาชิก','renew')}${btn('กลับหน้าสมาชิก','membership',true)}`}
function renewPage(){return `${head('STAY WITH US','ให้เราดูแลคุณต่อ','ตรวจข้อมูลก่อนขอต่ออายุสมาชิก')}${photo('boss')}<div class="panel"><div class="eyebrow">YOUR NEXT CHAPTER</div><h2>ต่ออายุสมาชิก</h2>${summary([['บัญชี','คุณสมาชิก · DEMO'],['สมาชิก',world==='sigil'?'Private member':'MMD Member'],['ราคาและสิทธิ์','รอแสดงข้อเสนอที่ยืนยัน']])}</div>${note('พรีวิวนี้ไม่มีการชำระเงินหรือเปลี่ยนสถานะสมาชิก')}${btn('สอบถามข้อเสนอต่ออายุ','concierge')}${btn('กลับสมาชิก','membership',true)}`}
function pointsPage(){return `${head('YOUR MEMBERSHIP','Points','ทุกความสัมพันธ์มีคุณค่า')}<div class="balance"><div class="eyebrow">AVAILABLE POINTS · ตัวอย่าง</div><strong>2,450<span class="muted"> pts</span></strong><small>ยอดนี้เป็นข้อมูลจำลองสำหรับดูหน้าตา</small></div><div class="quiet-meta"><span>แต้มใกล้หมดอายุ · ตัวอย่าง</span><strong>250 pts</strong></div>${section('ประวัติ Points')}<div class="entry-row"><span>รับแต้มสมาชิก<small>15 ต.ค. 2026 · ตัวอย่าง</small></span><b>+ 500</b></div><div class="entry-row"><span>ใช้สิทธิ์สมาชิก<small>02 ต.ค. 2026 · ตัวอย่าง</small></span><b>− 250</b></div><div class="entry-row"><span>รับแต้มจากบริการ<small>28 ก.ย. 2026 · ตัวอย่าง</small></span><b>+ 200</b></div>${btn('กลับสมาชิก','membership',true)}`}
function walletPage(){return `${head('YOUR WALLET','Wallet','ยอดคงเหลือและรายการของคุณ')}<div class="balance"><div class="eyebrow">AVAILABLE BALANCE · ตัวอย่าง</div><strong>฿ 3,000</strong><small>ข้อมูลจำลอง · ไม่มีการทำรายการเงินจริง</small></div>${section('รายการล่าสุด')}<div class="entry-row"><span>เครดิตในบัญชี<small>ข้อมูลสำหรับตรวจ Skin</small></span><b>+ ฿ 3,000</b></div>${note('ยอดเครดิตจริงและเงื่อนไขการใช้จะแสดงตามข้อมูลบัญชีที่ยืนยัน')}${row('คูปองที่ใช้ได้','Care Back และสิทธิ์ของคุณ','coupon','gift')}${btn('กลับสมาชิก','membership',true)}`}
function pendingRequestCards(){
  const requests=previewRequests.filter(request=>(request.world||'curated')===world);
  if(false) return `<button class="hero-card" data-go="request" data-world="sigil"><div class="hero-copy"><div class="eyebrow">SĪGIL · REQUEST</div><h2>คำขอวันที่ 15 ธ.ค.</h2><p>19:00 น. · สาทร · ข้อมูลตัวอย่าง</p><p><span class="badge gold">รอตรวจสอบ</span></p></div></button>`;
  if(!requests.length) return '<div class="quiet-panel"><p class="muted">ยังไม่มีคำขอจำลองในแท็บนี้</p></div>';
  return requests.map(request=>`<button type="button" class="hero-card" data-request-ref="${escape(request.ref)}"><div class="hero-copy"><div class="eyebrow">${world==='sigil'?'SĪGIL':'CURATED'} · REQUEST</div><h2>${escape(request.ref)}</h2><p>${escape(request.rows.find(([label])=>label==='วันและเวลา')?.[1]||'')}</p>${summary(request.rows.filter(([label])=>['Model อันดับ 1','งบประมาณ','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ'].includes(label)))}<p><span class="badge gold">${previewStatus(request)}</span></p></div></button>`).join('');
}
function teamQueuePage(){
  const queue=previewRequests.filter(request=>request.world==='sigil');
  return `${head('SĪGIL · TEAM PREVIEW','คิวทีมจำลอง','คำขอ SĪGIL ในแท็บนี้')}
    ${queue.map(request=>`<section class="panel"><h2>${escape(request.ref)}</h2>
      <p>${previewStatus(request)}</p>${summary(request.rows.filter(([label])=>['วันและเวลา','สถานที่'].includes(label)))}
      ${request.confirmed?'':`<button type="button" class="primary" data-confirm-preview="${escape(request.ref)}">ยืนยันงาน ${escape(request.ref)}</button>`}
    </section>`).join('')||'<p>ยังไม่มีคำขอจำลอง</p>'}
    ${btn('กลับประวัติลูกค้า','history',true)}`;
}
function historyPage(){return `${head('YOUR APPOINTMENTS','งานของฉัน','ดูทุกขั้นตอนในที่เดียว')}<div class="tabs"><button class="on" data-history="pending">กำลังดำเนินการ</button><button data-history="past">ที่ผ่านมา</button></div><div id="history-list">${pendingRequestCards()}</div>${btn('เริ่มคำขอใหม่','booking')}${demo&&world==='sigil'?btn('เปิดคิวทีมจำลอง','team-queue',true):''}`}
function requestPage(){
  const request=currentPreviewRequest();
  if(!request&&!demo)
    return head('YOUR REQUEST','ไม่พบคำขอในแท็บนี้')+btn('กลับประวัติ','history',true);
  return `${head('YOUR REQUEST','ติดตามคำขอ',escape(request?.ref||state.receipt||'DEMO-1512-001'))}<div class="panel"><span class="badge gold">${previewStatus(request)}</span>${summary((request?.rows||bRows()).filter(x=>['Model อันดับ 1','วันและเวลา','งบประมาณ','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ','สถานที่','จุดสังเกต','หมุดจุดสังเกต'].includes(x[0])))}</div>${request?.confirmed?`<div class="timeline"><div><strong>ทีมยืนยันงานแล้ว</strong><p>สถานะจำลองใน Preview</p></div></div>`:`<div class="timeline"><div><strong>ได้รับคำขอแล้ว</strong><p>รายละเอียดถูกบันทึกในพรีวิว</p></div><div><strong>ตรวจรายละเอียดและคิว</strong><p>ยังไม่ใช่การยืนยันงาน</p></div><div><strong>ติดต่อกลับเพื่อยืนยัน</strong><p>หลังจากตกลงรายละเอียดร่วมกัน</p></div></div>`}${btn('สอบถามคำขอนี้','concierge')}${btn('กลับประวัติ','history',true)}`}
function profilePage(model=false){return `${head(model?'MY MODEL · PROFILE':'YOUR ACCOUNT','โปรไฟล์ของคุณ','จัดข้อมูลให้เป็นปัจจุบัน')}<div class="profile-head"><div class="avatar">${icon('user')}</div><div><h1>${escape(model?(state.modelProfile||'Model Demo'):state.profile)}</h1><p>${model?'ข้อมูลโมเดลตัวอย่าง':'เชื่อมผ่าน LINE · ข้อมูลตัวอย่าง'}</p></div></div><form id="profile-form"><label class="field"><span>ชื่อที่ให้เรียก</span><input name="displayName" value="${escape(model?(state.modelProfile||'Model Demo'):state.profile)}" required></label><label class="field"><span>${model?'ข้อความแนะนำตัว':'ช่องทางที่สะดวก'}</span><input name="about" value="${escape(state.profileAbout||(model?'กรุงเทพฯ · ตัวอย่าง':'LINE'))}"></label>${model?`<label class="field"><span>รายละเอียดผลงาน</span><textarea name="portfolio" maxlength="600" placeholder="ข้อมูลผลงานและความถนัด">${escape(state.modelPortfolio)}</textarea></label>`:''}<button class="primary" type="submit">บันทึกในพรีวิว ${icon('check')}</button></form>${note('การแก้ไขนี้อยู่ในพรีวิวเท่านั้น ไม่เปลี่ยนข้อมูลบัญชีจริง')}`}
function conciergePage(){return `${head('KENJI · MEMBER CONCIERGE','วันนี้ให้ช่วยอะไร','เลือกเรื่องที่คุณอยากให้เราดูแล')} ${photo('kenji')}<div class="message">ผมช่วยพาคุณไปยังขั้นตอนที่ต้องการได้ครับ เริ่มจอง ดูคำขอ หรือสอบถามเรื่องสมาชิก</div><div class="quick-grid">${quick('calendar','เริ่มจอง','booking',true)}${quick('clock','ติดตามคำขอ','history')}</div>${row('สมาชิก / ต่ออายุ','ไปยังข้อมูลสมาชิก','membership')}${row('Care Back / คูปอง','ดูคำอวยพรและสิทธิ์','care')}${state.messages.map(m=>`<div class="message mine">${escape(m)}</div>`).join('')}<form id="concierge-form"><label class="field"><span>ฝากข้อความถึงผู้ดูแล</span><textarea name="message" required maxlength="600" placeholder="บอกสิ่งที่อยากให้ช่วย"></textarea></label><button class="primary" type="submit">เก็บข้อความตัวอย่าง ${icon('arrow')}</button></form><p class="muted">พรีวิวนี้ยังไม่ส่งข้อความถึงผู้ดูแลจริง</p>`}
function menuPage(){return `${head('YOUR SPACE','เมนู','ทุกเรื่องของคุณอยู่ที่นี่')}${row(world==='sigil'?'SĪGIL NOW':'MMD NOW','ข่าวสารสำหรับสมาชิก',world==='sigil'?'sigil-home':'home','home',world)}${world==='sigil'?row('พื้นที่ SĪGIL','ตรวจสิทธิ์สมาชิก','access','lock','sigil'):row('เลือกบริการ','เริ่มจากสิ่งที่อยากทำ','services','search','curated')}${row('สมาชิกและสิทธิ์','บัตร ต่ออายุ Points และ Wallet','membership','card')}${row('Care Back และคูปอง','','care','gift')}${row('คำขอและประวัติ','','history','clock')}${row('โปรไฟล์','','profile','user')}${row('ผู้ช่วยสมาชิก','Kenji · Member Concierge','concierge','chat')}${row('กลับหน้าเปิด','','entry','back','curated')}`}
function modelHome(){return `${head('MY MODEL · YOUR WORKSPACE','งานที่ใช่ เริ่มจากคุณ','จัดการความพร้อมและงานในที่เดียว')}${feature('tart','TART · MODEL SCOUT','พร้อมสำหรับงานถัดไป','ข้อมูลและสิ่งที่ต้องเตรียมก่อนเริ่มงาน','model-jobs')}<div class="quiet-meta"><span>สถานะของคุณ</span><strong>${escape(state.availability)}</strong></div><div class="quick-grid">${quick('calendar','งานของฉัน','model-jobs',true)}${quick('clock','ความพร้อม','model-availability')}</div>${row('โปรไฟล์และผลงาน','ตรวจข้อมูลของคุณ','model-profile','user')}`}
function modelJobs(){return `${head('MY MODEL · APPOINTMENTS','งานของฉัน','ดูคำขอและสิ่งที่ต้องเตรียม')}<div class="tabs"><button class="on">รอตอบรับ</button><button data-action="past-jobs">ที่ผ่านมา</button></div><button class="hero-card" data-go="model-job"><div class="hero-copy"><div class="eyebrow">CURATED · DINNER</div><h2>15 ธันวาคม · 19:00 น.</h2><p>กรุงเทพฯ / สาทร · ข้อมูลตัวอย่าง</p><p><span class="badge gold">รอตรวจความพร้อม</span></p></div></button>${note('คำขอไม่ใช่การยืนยันงาน ต้องตกลงรายละเอียดก่อนเสมอ')}`}
function modelJob(){return `${head('MY MODEL · REQUEST','รายละเอียดงาน','ตัวอย่างสำหรับตรวจหน้าตา')}<div class="panel">${summary([['รูปแบบงาน','Dinner'],['วันและเวลา','15 ธ.ค. 2026 · 19:00 น.'],['พื้นที่','สาทร · กรุงเทพฯ'],['ระยะเวลา','90 นาที'],['ค่าตอบแทน','รอตกลงรายละเอียด'],['สถานะ',state.modelResponse||'รอตรวจความพร้อม']])}</div>${note('การตอบความพร้อมยังไม่ยืนยันคิวหรือเริ่มงาน')}<button class="primary" data-action="available">แจ้งว่าพร้อม ${icon('check')}</button><button class="secondary" data-action="unavailable">ไม่สะดวกช่วงนี้ ${icon('arrow')}</button>${btn('กลับงานของฉัน','model-jobs',true)}`}
function modelAvailability(){return `${head('MY MODEL · AVAILABILITY','ความพร้อมของคุณ','แจ้งช่วงเวลาที่สะดวกสำหรับรับงาน')}<div class="panel"><div class="eyebrow">CURRENT STATUS</div><h2>${escape(state.availability)}</h2><div class="toggle"><button class="${state.availability==='พร้อมรับงาน'?'on':''}" data-availability="พร้อมรับงาน">พร้อมรับงาน</button><button class="${state.availability==='พักรับงาน'?'on':''}" data-availability="พักรับงาน">พักรับงาน</button></div></div><form id="availability-form"><div class="two"><label class="field"><span>วันที่</span><input name="availabilityDate" type="date" value="${escape(state.availabilityDate)}" required></label><label class="field"><span>ตั้งแต่</span><input name="availabilityTime" type="time" value="${escape(state.availabilityTime)}" required></label></div><label class="field"><span>หมายเหตุ</span><textarea name="availabilityNote" maxlength="600" placeholder="ช่วงเวลาและพื้นที่ที่สะดวก">${escape(state.availabilityNote)}</textarea></label><button type="submit" class="primary">บันทึกความพร้อม ${icon('check')}</button></form>${note('บันทึกตัวอย่างในหน้านี้ ไม่มีการเปิดรับงานจริง')}`}
function content(){switch(current){
 case 'team-queue':return demo&&world==='sigil'?teamQueuePage():historyPage();
 case 'loading':return loadingPage();case 'services':return servicePage();case 'promotion':return promotionPage();
 case 'entry':return opening('curated');case 'sigil-entry':return opening('sigil');case 'model-entry':return opening('model');
 case 'line':return `${head('WELCOME TO MY MMD','ยืนยันผ่าน LINE','เข้าสู่พื้นที่สมาชิกของคุณ')} ${photo('boss')}<div class="brand-rule"></div><p class="muted">ใช้บัญชี LINE เพื่อดูข้อมูลสมาชิก คำขอ และสิทธิ์ของคุณในที่เดียว</p>${btn('ลองเข้าสู่ MY MMD','home',false,'curated')}${note('ปุ่มนี้เปิดข้อมูลจำลอง ยังไม่ได้ยืนยัน LINE จริง')}${row('ยังไม่เป็นสมาชิก','ดู Red Card','red')}${row('เข้าไม่ได้ / ต้องการความช่วยเหลือ','','concierge')}`;
 case 'home':return homePage(world==='sigil');case 'sigil-home':return homePage(true);
 case 'news':return `${head('MMD NOW','เรื่องที่คัดมาให้คุณ','ข่าวสารและเรื่องราวในพื้นที่สมาชิก')}${feature('boss','FROM BOSSPER','ยินดีที่ได้ต้อนรับคุณกลับ','พื้นที่ของคุณ บริการของคุณ และเรื่องที่ควรรู้','membership')}${feature('yuki','PARTNER DIVISION','รู้จักฝ่าย Partner กับ Yuki','เบื้องหลังการดูแลความร่วมมือของ MMD','article')}${row('Care Back','คำอวยพรและคูปอง','care','gift')}`;
 case 'article':return `${head('MMD NOW · PARTNER DIVISION','รู้จัก Yuki','ผู้ดูแลงาน Partner ของ MMD')}<img class="article-photo" src="assets/yuki-building.webp" alt="Yuki ชี้รายละเอียดในแฟ้มข้อเสนอความร่วมมือ"><div class="article-body"><h2>ความร่วมมือ เริ่มจากความเข้าใจ</h2><p>Yuki ดูแลฝ่าย Partner ตั้งแต่การพิจารณาคำขอความร่วมมือ ไปจนถึงการประสานรายละเอียดในส่วนของ Partner</p><p>สำหรับการดูแลสมาชิกและการใช้บริการ ให้ Kenji ช่วยพาคุณไปยังขั้นตอนที่เหมาะสม</p></div>${btn('กลับ MMD NOW','home',true,'curated')}`;
 case 'access':return `${head('SĪGIL · PRIVATE ACCESS','พื้นที่ที่เป็นส่วนตัว','ตรวจสิทธิ์ก่อนเข้าสู่บริการ')} ${photo('kenji')}<div class="panel"><div class="eyebrow">YOUR MEMBERSHIP</div><h2>บัญชีสมาชิกตัวอย่าง</h2><p>เลือกสถานะเพื่อทดลองดูขั้นตอน</p><label class="field"><span>สถานะสำหรับพรีวิว</span><select id="access-scenario"><option value="active">สมาชิกที่มีสิทธิ์</option><option value="denied">ไม่มีสิทธิ์</option><option value="error">ตรวจสิทธิ์ไม่สำเร็จ</option><option value="pending">อยู่ระหว่างตรวจสอบ</option><option value="renew">ต้องต่ออายุสมาชิก</option></select></label></div><button class="primary" data-action="verify-access">ตรวจสิทธิ์จำลอง ${icon('arrow')}</button>`;
 case 'booking-denied':return `${head('SĪGIL · PRIVATE BOOKING','ยังไม่มีสิทธิ์ใช้บริการนี้','กลับไปตรวจสถานะสมาชิกหรือลองบัญชีจำลองที่มีสิทธิ์')}<img class="campaign-full-image" src="assets/kenji-mmd-prive-suit-v2.webp" alt="Kenji">${btn('เลือกสถานะใหม่','access',true)}${btn('กลับ SĪGIL NOW','sigil-home',true)}`;
 case 'booking-error':return `${head('SĪGIL · PRIVATE BOOKING','ยังตรวจสถานะไม่ได้','ลองอีกครั้งได้ โดยยังไม่เปิดฟอร์มจอง')}${btn('ลองอีกครั้ง','access')}`;
 case 'access-pending':return `${head('SĪGIL · UNDER REVIEW','กำลังดูแลคำขอของคุณ','สถานะสิทธิ์อยู่ระหว่างตรวจสอบ')}<div class="loading-symbol">${icon('shield')}</div><p class="muted center">เมื่อการตรวจสอบเสร็จแล้ว<br>ข้อมูลสิทธิ์จะแสดงในพื้นที่สมาชิก</p>${note('ยังไม่เปิดรายชื่อ Private จนกว่าสิทธิ์จะได้รับการยืนยัน')}${btn('กลับหน้าเข้า SĪGIL','sigil-entry',false,'sigil')}${btn('สอบถามสถานะ','concierge',true)}`;
 case 'booking':return bookingPage(false);case 'booking-assist':return bookingPage(true);case 'schedule':return schedulePage();case 'review':return reviewPage();case 'receipt':return receiptPage();
 case 'care':return carePage();case 'wish':return wishPage();case 'wish-pending':return pendingWish();case 'coupon':return couponPage();
 case 'coupon-terms':return `${head('CARE BACK','เงื่อนไขคูปอง','ตัวอย่างพื้นที่แสดงเงื่อนไข')}<div class="panel"><p>ประเภทบริการ วันหมดอายุ มูลค่าสิทธิ์ และข้อกำหนดจะแสดงตามคูปองที่สมาชิกได้รับ</p><p>พรีวิวนี้ไม่กำหนดส่วนลดหรือออกคูปองจริง</p></div>${btn('กลับคูปอง','coupon',true)}`;
 case 'membership':return membershipPage();case 'red':return redPage();case 'renew':return renewPage();case 'points':return pointsPage();case 'wallet':return walletPage();case 'history':return historyPage();case 'request':return requestPage();case 'profile':return profilePage();case 'concierge':return conciergePage();case 'menu':return menuPage();
 case 'notifications':return `${head('FOR YOUR ATTENTION','แจ้งเตือน','เรื่องที่เกี่ยวข้องกับคุณ')}${row('คำขออยู่ระหว่างตรวจสอบ','ตัวอย่าง · ดูคำขอในแท็บนี้','history','calendar',world)}${row('คูปอง Care Back พร้อมใช้','ตัวอย่าง · ดูรายละเอียดสิทธิ์','coupon','gift')}${row('มีเรื่องใหม่ใน MMD NOW','ข่าวสารสำหรับสมาชิก','news','book')}`;
 case 'story':return `${head('TMIB · PRIVATE STORY','เรื่องราวอีกด้าน','HITO · HIEI · HIRO · HIMA')}<p class="muted">Hiei เป็นคนแรกที่ลงมา ภาพหน้าลิฟท์คือจุดเริ่มต้นของเรื่องราว ส่วนนี้เป็นพื้นที่ Editorial แยกจากรายชื่อนายแบบที่จองได้</p><div class="story-grid">${['hito','hiei','hiro','hima'].map(n=>`<figure><img src="assets/${n}.webp" alt="${n.toUpperCase()} · ภาพอ้างอิง SĪGIL"><figcaption>${n.toUpperCase()}</figcaption><small>หลังปี 4 · SĪGIL</small></figure>`).join('')}</div><details><summary>HITO · ภาพ Final อีกมุม</summary><img class="article-photo" src="assets/hito-alt.webp" alt="HITO Final 4"></details>${btn('กลับ SĪGIL NOW','sigil-home',true,'sigil')}`;
 case 'model-home':return modelHome();case 'model-jobs':return modelJobs();case 'model-job':return modelJob();case 'model-availability':return modelAvailability();case 'model-profile':return profilePage(true);
 default:return homePage(world==='sigil');
}}
function nav(){const model=world==='model';const items=model?[['model-home','home','ภาพรวม'],['model-jobs','calendar','งานของฉัน'],['model-availability','clock','ความพร้อม'],['model-profile','user','โปรไฟล์']]:[[world==='sigil'?'sigil-home':'home','home','หน้าหลัก'],['booking','calendar','จอง'],['membership','card','สมาชิก'],['menu','menu','เมนู']];return `<nav class="bottom-nav" aria-label="เมนูหลัก">${items.map(([v,i,t])=>`<button data-go="${v}" class="${current===v||(v==='booking'&&['booking-assist','schedule','review','receipt'].includes(current))?'active':''}" ${current===v?'aria-current="page"':''}>${icon(i)}${t}</button>`).join('')}</nav>`}
function render(){
  persistPreviewState();
  if(world==='sigil'&&sigilBookingViews.includes(current)&&state.access!=='active'){
    current='access';
    const url=new URL(location.href);
    url.searchParams.set('view',current);
    history.replaceState({},'',url);
  }
  const openingView=['entry','sigil-entry','model-entry'].includes(current);app.className=world==='sigil'?'dark':world==='model'?'model':'';document.body.dataset.world=world;app.dataset.view=current;app.classList.toggle('kenji-booking',['booking','booking-assist','schedule','review','receipt'].includes(current));const body=content();const markup=openingView?body:app.classList.contains('kenji-booking')?`${bookingHeader()}<main>${body}</main>`:`<header class="mast"><div class="mast-left">${['home','sigil-home','model-home'].includes(current)?'<img class="mini-logo" src="assets/'+(world==='sigil'?'sigil-logo.svg':'mmd-approved-gold-black.png')+'" alt="'+(world==='sigil'?'SĪGIL System':'MMD Privé')+'">':'<button class="icon-btn" data-action="back" aria-label="กลับ">'+icon('back')+'</button>'}<div><div class="wordmark">${world==='sigil'?'SĪGIL':world==='model'?'MY MODEL':'MY MMD'}</div><small class="brand-sub">${world==='sigil'?'PRIVATE MEMBER':world==='model'?'MODEL WORKSPACE':'PRIVÉ MEMBER'}</small></div></div><button class="icon-btn" data-go="notifications" aria-label="แจ้งเตือน">${icon('bell')}</button></header><p class="preview-note">พรีวิว Skin · ข้อมูลจำลอง</p><main>${body}</main>${nav()}`;app.innerHTML=markup.replace(/assets\/([a-z0-9-]+\.(?:png|svg))/g,(_,name)=>asset(name));bind();applyModelFilters();updateReviewNav();document.title=`${screenList.find(s=>s[0]===current)?.[2]||'MY MMD'} · Skin Preview`;}
function toast(t){const el=document.querySelector('#toast');el.textContent=t;el.hidden=false;setTimeout(()=>el.hidden=true,4000)}
function saveFields(form){for(const el of form.elements){if(el.name)state.booking[el.name]=el.type==='checkbox'?el.checked:el.value.trim()}state.receipt=null}
function saveBookingDraft(){
  const form=document.querySelector('#schedule-form, #choose-form');
  if(form) saveFields(form);
}
function bindIntake(form){
  const guests=form.elements.guestCount;
  const hours=form.elements.durationHours;
  const presets=form.querySelectorAll('[data-hours]');
  const care=form.elements.needsSpecialCare;
  form.querySelectorAll('[data-guest-step]').forEach(button=>{
    button.onclick=()=>{
      guests.value=Math.max(1,(Number(guests.value)||0)+Number(button.dataset.guestStep));
    };
  });
  hours.oninput=()=>{
    presets.forEach(button=>button.setAttribute('aria-pressed',Number(button.dataset.hours)===Number(hours.value)));
  };
  presets.forEach(button=>{
    button.onclick=()=>{
      hours.value=button.dataset.hours;
      hours.oninput();
    };
  });
  form.querySelector('#custom-hours').onclick=()=>{hours.focus();hours.select();};
  care.onchange=()=>{form.querySelector('#special-care-details').hidden=!care.checked;};
}
function bind(){
 app.querySelectorAll('[data-feed]').forEach(el=>el.onclick=()=>{app.querySelectorAll('[data-feed]').forEach(b=>{b.classList.toggle('on',b===el);b.setAttribute('aria-selected',String(b===el))});app.querySelectorAll('[data-feed-item]').forEach(c=>c.hidden=el.dataset.feed!=='all'&&c.dataset.feedItem!==el.dataset.feed)});
 ['height','weight','body','skin'].forEach(k=>{const el=document.querySelector('#filter-'+k);if(el)el.addEventListener('input',()=>{filters[k]=el.type==='range'?Number(el.value):el.value;applyModelFilters()})});
 const search=document.querySelector('#model-search');if(search){search.addEventListener('input',()=>{filters.query=search.value;applyModelFilters()});search.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();filters.query=search.value;applyModelFilters()}})}

 app.querySelectorAll('[data-go]').forEach(el=>el.onclick=()=>{const next=el.dataset.go;if(['booking','booking-assist'].includes(next)&&world==='sigil'&&state.access!=='active'){go('access');return}go(next,el.dataset.world||world,el.dataset.ref)});
 app.querySelectorAll('[data-mode]').forEach(el=>el.onclick=()=>{const f=document.querySelector('#choose-form');if(f)saveFields(f);state.mode=el.dataset.mode;go(state.mode==='assist'?'booking-assist':'booking')});
 app.querySelectorAll('[data-model]').forEach(el=>el.onclick=()=>{saveFields(document.querySelector('#choose-form'));state.booking.rank1=el.dataset.model;render()});
 app.querySelectorAll('[data-action]').forEach(el=>el.onclick=()=>{switch(el.dataset.action){
 case 'back':go(world==='model'?'model-home':world==='sigil'?'sigil-home':'home');break;
 case 'search':filters.query=document.querySelector('#model-search').value;applyModelFilters();break;
 case 'reset-filters':Object.assign(filters,{query:'',height:165,weight:95,body:'ทุกแบบ',skin:'ทุกโทน'});render();break;
 case 'verify-access':{const value=document.querySelector('#access-scenario').value;state.access=value;
   if(demo){try {previewStorage.setItem(previewAccessKey,value);} catch {}}
   go(value==='active'?'sigil-home':value==='denied'?'booking-denied':value==='error'?'booking-error':value==='pending'?'access-pending':'renew','sigil');break}
 case 'available':state.modelResponse='แจ้งความพร้อมแล้ว · ตัวอย่าง';render();toast('เก็บความพร้อมในพรีวิวแล้ว ยังไม่ยืนยันงาน');break;
 case 'unavailable':state.modelResponse='ไม่สะดวก · ตัวอย่าง';render();toast('เก็บคำตอบในพรีวิวแล้ว');break;
 case 'past-jobs':toast('ยังไม่มีงานที่ผ่านมาในข้อมูลตัวอย่าง');break;
 }});
 const choose=document.querySelector('#choose-form');if(choose)choose.onsubmit=e=>{e.preventDefault();saveFields(choose);const b=state.booking;const ranks=[b.rank1,b.rank2,b.rank3].filter(Boolean).map(n=>n.toLowerCase());error=state.mode==='pick'&&!b.rank1?'เลือก Model หรือระบุชื่ออันดับ 1 ก่อน':new Set(ranks).size!==ranks.length?'ชื่อ Model แต่ละอันดับต้องไม่ซ้ำกัน':'';if(error){render();return}go('schedule')};
 const schedule=document.querySelector('#schedule-form');if(schedule&&world!=='sigil'){bindIntake(schedule);bindCuratedSchedule(schedule);}if(schedule)schedule.onsubmit=e=>{e.preventDefault();saveFields(schedule);const b=state.booking;const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());const venueError=world==='sigil'?(!b.place||!b.area?'ระบุย่านและสถานที่นัดหมาย':''):b.venueStatus==='unknown'?(Boolean(b.amphoe)===Boolean(b.khet)?'เลือกอำเภอหรือเขตอย่างใดอย่างหนึ่ง':''):(!b.place?'ระบุชื่อสถานที่':'');error=venueError||(b.date<today?'เลือกวันปัจจุบันหรือวันข้างหน้า':'');if(error){render();return}go('review')};
 const confirm=document.querySelector('#confirm');if(confirm)confirm.onchange=()=>document.querySelector('#send-request').disabled=!confirm.checked;
 const review=document.querySelector('#review-form');if(review)review.onsubmit=e=>{e.preventDefault();if(!confirm.checked)return;
   if(document.querySelector('#send-scenario').value==='error'){error='ยังส่งคำขอไม่ได้ กรุณาลองอีกครั้ง ข้อมูลที่กรอกยังอยู่ครบ';render();return;}
   error=validateBookingRequest();if(error){render();return;}
   if(world==='sigil'&&state.access!=='active'){go('access');return;}
   let draft=history.state?.draft;
   if(!draft){
     draft=crypto.randomUUID();
     history.replaceState({...history.state,draft},'');
   }
   const existing=draft&&previewRequests.find(request=>request.world===world&&request.draft===draft);
   if(existing){go('receipt',world,existing.ref);return;}
   state.receipt='DEMO-'+String(Date.now()).slice(-8);
   if(world==='curated'||world==='sigil'){
     const labels=['Model อันดับ 1','วันและเวลา','งานกี่ชั่วโมง','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ','สถานที่','จุดสังเกต','หมุดจุดสังเกต'];
     const request={ref:state.receipt,world,draft,rows:bRows()};
     const updated=[request,...previewRequests];
     try {previewStorage.setItem(previewRequestKey,JSON.stringify(updated));}
     catch {toast('บันทึกคำขอจำลองในแท็บนี้ไม่ได้');return;}
     previewRequests=updated;
     go('receipt',world,request.ref);
   }else go('receipt')};
 const wish=document.querySelector('#wish-form');if(wish){const text=document.querySelector('#wish-text');text.oninput=()=>{state.wish=text.value;document.querySelector('#wish-count').textContent=text.value.length};wish.onsubmit=e=>{e.preventDefault();if(!text.value.trim()){text.setCustomValidity('เขียนคำอวยพรก่อนส่ง');text.reportValidity();text.oninput=()=>text.setCustomValidity('');return}state.wish=text.value.trim();state.wishSent=true;go('wish-pending')}}
 const profile=document.querySelector('#profile-form');if(profile)profile.onsubmit=e=>{e.preventDefault();state[current==='model-profile'?'modelProfile':'profile']=profile.elements.displayName.value.trim();state.profileAbout=profile.elements.about.value.trim();if(current==='model-profile')state.modelPortfolio=profile.elements.portfolio.value;toast(persistPreviewState()?'บันทึกข้อมูลในพรีวิวแล้ว':'บันทึกในแท็บนี้ไม่ได้ กรุณาลองใหม่')};
 const concierge=document.querySelector('#concierge-form');if(concierge)concierge.onsubmit=e=>{e.preventDefault();state.messages.push(concierge.elements.message.value.trim());render();toast('เก็บข้อความในพรีวิวแล้ว ยังไม่ได้ส่งจริง')};
 app.querySelectorAll('[data-availability]').forEach(el=>el.onclick=()=>{state.availability=el.dataset.availability;render()});
 const availability=document.querySelector('#availability-form');if(availability)availability.onsubmit=e=>{e.preventDefault();for(const key of ['availabilityDate','availabilityTime','availabilityNote'])state[key]=availability.elements[key].value;toast(persistPreviewState()?'บันทึกความพร้อมในพรีวิวแล้ว':'บันทึกในแท็บนี้ไม่ได้ กรุณาลองใหม่')};
 if(demo&&world==='sigil'&&current==='team-queue'){
   app.querySelectorAll('[data-confirm-preview]').forEach(button=>button.onclick=()=>{
     const updated=previewRequests.map(request=>request.world==='sigil'&&request.ref===button.dataset.confirmPreview
       ? {...request,confirmed:true}
       : request);
     try {previewStorage.setItem(previewRequestKey,JSON.stringify(updated));}
     catch {toast('บันทึกสถานะจำลองไม่ได้');return;}
     previewRequests=updated;
     render();
   });
 }
 const historyList=document.querySelector('#history-list');
 if(historyList)historyList.onclick=event=>{
   const card=event.target.closest('[data-request-ref]');
   if(card)go('request',world,card.dataset.requestRef);
 };
 app.querySelectorAll('[data-history]').forEach(el=>el.onclick=()=>{
   app.querySelectorAll('[data-history]').forEach(b=>b.classList.toggle('on',b===el));
   historyList.innerHTML=el.dataset.history==='past'
     ?'<div class="quiet-panel"><p class="muted">ยังไม่มีประวัติบริการในข้อมูลตัวอย่าง</p></div>'
     :pendingRequestCards();
   const link=historyList.querySelector('[data-go="request"]');
   if(link)link.onclick=()=>go('request',link.dataset.world||world);
 });
}

function applyModelFilters(){if(!document.querySelector('#model-search'))return;let count=0;app.querySelectorAll('[data-model]').forEach(c=>{const show=c.dataset.model.toLowerCase().includes(filters.query.trim().toLowerCase())&&Number(c.dataset.height)>=filters.height&&Number(c.dataset.weight)<=filters.weight&&(filters.body==='ทุกแบบ'||c.dataset.body===filters.body)&&(filters.skin==='ทุกโทน'||c.dataset.skin===filters.skin);c.hidden=!show;if(show)count++});document.querySelector('#search-status').textContent=`${count} โปรไฟล์ตัวอย่าง`;document.querySelector('#search-empty').hidden=count>0;document.querySelector('#height-output').textContent=filters.height+' ซม.';document.querySelector('#weight-output').textContent=filters.weight+' กก.';}
function updateReviewNav(){const host=document.querySelector('#review-pages');if(!host)return;host.innerHTML=screenList.map(([v,w,t])=>`<a class="${v===current?'selected':''}" href="?view=${v}&world=${w}&demo=1">${t.replace(/^\d+ · /,'')}</a>`).join('');host.querySelectorAll('a').forEach(link=>link.onclick=event=>{event.preventDefault();const p=new URL(link.href).searchParams;go(p.get('view'),p.get('world'));});const select=document.querySelector('#preview-page');if(select){select.innerHTML=screenList.map(([v,w,t])=>`<option value="${v}|${w}" ${v===current?'selected':''}>${t}</option>`).join('');select.onchange=()=>{const [v,w]=select.value.split('|');go(v,w)}}}
function servicePage(){return `${head('CURATED EXPERIENCES','เริ่มจากสิ่งที่อยากทำ','เลือกบรรยากาศ แล้วให้ Kenji ช่วยดูแลรายละเอียด')}<div class="service-tiles">${[['chat','เพื่อนคู่ใจ','ช่วงเวลาสบาย ๆ ที่มีคนไปด้วย'],['star','คู่หูออกงาน','งานสำคัญที่อยากมีคนอยู่ข้าง ๆ'],['book','เพื่อนเที่ยวกรุงเทพ','มุมใหม่ ๆ ของเมืองเดิม'],['arrow','คนขับรถหล่อ','ให้การเดินทางเป็นเรื่องง่าย'],['gift','เชฟหล่อ','มื้อพิเศษในบรรยากาศของคุณ'],['clock','หนุ่มสายกีฬา','วันแอคทีฟที่สนุกขึ้น']].map(([i,t,d])=>`<button class="service-tile" data-go="booking">${icon(i)}<strong>${t}</strong><span>${d}</span>${icon('arrow')}</button>`).join('')}</div>${note('รูปแบบงานและรายละเอียดบริการต้องได้รับการยืนยันก่อนเสมอ')}`}
function promotionPage(){return `${head('MMD PRIVÉ · FEATURED','เรื่องพิเศษของช่วงนี้','พื้นที่แคมเปญบนหน้าแรก เปลี่ยนเนื้อหาได้เป็นรอบ')}<img class="campaign-full-image" src="assets/companions-mmd-now.webp" alt="สี่หนุ่ม · MMD Editorial"><div class="campaign-detail"><div class="eyebrow">A LITTLE MORE TO LOOK FORWARD TO</div><h2>เรื่องดี ๆ ในทุกวันที่ได้พบกัน</h2><p>ติดตามข่าวบริการ เรื่องราว และข้อเสนอที่เปิดให้สมาชิกในแต่ละช่วง</p></div>${btn('ดูบัตรและสิทธิ์สมาชิก','red')}${btn('เลือกบริการที่สนใจ','services',true)}${note('ภาพและข้อความเป็นตัวอย่างการจัดวาง ยังไม่มีการประกาศราคา ระยะเวลา หรือสิทธิ์แคมเปญใหม่')}`}
function loadingPage(){return `<div class="loading-preview"><img src="assets/${world==='sigil'?'sigil-logo.svg':'mmd-approved-gold-black.png'}" alt="${world==='sigil'?'SĪGIL System':'MMD Privé'}"><div class="loading-orbit">${icon('star')}</div><h1>กำลังเตรียมพื้นที่ของคุณ</h1><p>เรื่องดี ๆ กำลังรออยู่</p><div class="static-progress"><span></span></div><small>ตัวอย่างหน้ารอ · ไม่มีการตรวจบัญชีจริง</small>${btn('ดูหน้าเริ่มต้น',world==='sigil'?'sigil-entry':'entry')}</div>`}

window.addEventListener('pagehide',()=>{saveBookingDraft();persistPreviewState()});
window.addEventListener('popstate',()=>{saveBookingDraft();persistPreviewState();const p=new URLSearchParams(location.search);current=p.get('view')||'entry';const nextWorld=p.get('world')||'curated';if(nextWorld!==world){world=nextWorld;restorePreviewState()}render()});
render();
