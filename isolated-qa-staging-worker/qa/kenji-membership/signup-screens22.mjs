import assets from './assets22.mjs';
// Filled by compose-hero-assets.mjs only when preparing a reviewed QA overlay.
const heroBundle = {"files":{},"data":{}};
const root='/qa/kenji-membership/signup';
export function art(name){
  if(name==="mobile.css")return new Response(mobile+landscape,{headers:{"Content-Type":"text/css"}});
  const types={css:'text/css; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',png:'image/png',woff2:'font/woff2',ttf:'font/ttf'};
  const source=Object.hasOwn(heroBundle.data,name)?heroBundle.data:assets;
  if(!Object.hasOwn(source,name))return new Response(null,{status:404});
  const data=Uint8Array.from(atob(source[name]),c=>c.charCodeAt(0));
  return new Response(data,{headers:{'Content-Type':types[name.split('.').pop()],'Cache-Control':'private,max-age=3600','X-Content-Type-Options':'nosniff'}});
}
export function screen(pub,statusView=false){
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${pub?'MY MMD':'SĪGIL'} · ${statusView?'MY STATUS':'Membership'} QA</title><link rel="stylesheet" href="${root}/review/style.css"><link rel="stylesheet" href="${root}/review/mobile.css"><main class="phone-screen ${pub?'':'private'}" data-mmd-app="2027" data-mode="${statusView?'status':'signup'}" data-world="${pub?'public':'private'}"><div id="art"></div><section class="screen-body"><h3 id="heading">Membership</h3><p id="signup-status" role="status">กำลังเปิดหน้าสมาชิก…</p><div id="signup-plans"></div><div id="signup-result" hidden></div><div class="tagline">QA · ไม่มีการเรียกเก็บเงินจริง</div></section></main><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script defer src="${root}/client.js?v=22"></script></html>`;
}
const scenes=[
 ['city','door','MEMBER EXPERIENCE','MY MMD','เชื่อมบัญชีผ่าน LINE'],
 ['host','host','MMD PRIVÉ','Membership','เลือก Membership'],
 ['signup','signup','SĪGIL','Private Membership','สมัครสมาชิกใหม่'],
 ['lounge','verify','LINE IDENTITY','Verify your account','ยืนยันบัญชี LINE'],
 ['welcome','welcome','IDENTITY CONFIRMED','Welcome back','ยืนยันบัญชีแล้ว'],
 ['recovery','recovery','LINE IDENTITY','Account recovery','ยังยืนยันบัญชีไม่ได้'],
 ['return','return','SĪGIL','Membership Renewal','ตรวจสิทธิ์ต่ออายุ'],
 ['care-back','care-back','PHASE 2','6 Years Care Back','CARE BACK Phase 2'],
 ['black-card','black-card','SĪGIL','Black Card','เลือกทางเข้า Black Card'],
 ['checkout','checkout','PAYMENT DETAILS','Secure Checkout','ตรวจสอบรายการ'],
 ['payment-options','payment-options','SECURE CHECKOUT','Payment Methods','เลือกวิธีชำระเงิน'],
 ['promptpay','promptpay','PAYMENT','PromptPay QR','PromptPay QR'],
 ['bank-transfer','bank-transfer','PAYMENT','Bank Transfer','โอนผ่านธนาคาร'],
 ['bank-details','bank-details','ACCOUNT DETAILS','Bank Transfer','โอนผ่านธนาคาร'],
 ['card-payment','card-payment','PAYMENT','Card & PayPal','บัตร / PayPal'],
 ['submit-proof','submit-proof','VERIFY PAYMENT','Payment Proof','ส่งหลักฐานการชำระเงิน'],
 ['reviewing','reviewing','PAYMENT STATUS','Under Review','ได้รับหลักฐานแล้ว'],
 ['payment-confirmed','payment-confirmed','PAYMENT STATUS','Payment Confirmed','ยืนยันการชำระเงินแล้ว'],
 ['expired','expired','PAYMENT STATUS','Link Expired','ลิงก์ชำระเงินหมดอายุ'],
 ['review-proof','review-proof','PAYMENT STATUS','Review Your Proof','ต้องตรวจหลักฐานอีกครั้ง'],
 ['review-quote','review-quote','PAYMENT DETAILS','Review Your Quote','รายการนี้ต้องตรวจยอดอีกครั้ง'],
 ['unavailable','smoke','PAYMENT STATUS','Payment Unavailable','เปิดรายการไม่ได้']
];
const focal=['50 18,54 15,51 7,70 48,66 0,72 46,50 6,73 5,54 54,68 13,71 30,69 52,69 52,67 5,69 53,50 30,53 16,67 3,69 49,66 57,69 57,57 52','56 9,54 15,51 7,53 8,67 8,55 7,50 6,73 5,54 54,69 53,73 4,69 56,69 52,69 59,69 53,65 7,55 36,80 0,71 4,58 53,69 57,62 58'];
const mobile='body{margin:0;background:#101113}main.phone-screen{width:100%;max-width:520px;margin:auto;height:100dvh;overflow-x:hidden}.phone-screen .hero.public-full{min-height:42dvh;height:42dvh}.hero.public-full .logo-line .mmd-mark{position:static;object-position:center;filter:drop-shadow(0 1px 4px #210712)}.hero.public-full .logo-line span{text-shadow:0 1px 4px #210712}.screen-body{overflow-wrap:anywhere}.screen-body button{width:100%}.screen-body input.upload{padding:14px;font:inherit;overflow:hidden;margin:6px 0 10px}.upload::file-selector-button{border:0;border-radius:10px;padding:8px;background:var(--accent);color:var(--button-text);font:inherit;margin-right:10px}.screen-body button:disabled{opacity:.6}.panel strong{font-family:var(--latin);font-size:1.5rem}.tagline{padding-bottom:env(safe-area-inset-bottom)}'+focal.map((set,j)=>set.split(',').map((v,i)=>'main[data-world="'+(j?'private':'public')+'"] .s'+(i+1)+'{--focal:'+v.replace(' ','% ')+'%}').join('')).join('');
// Only the mapped landscape images use these rules. Restore portrait framing on error.
const landscape = `
#art .hero.wide > img { width:100%; object-position:50% 0; }
#art .hero.wide.s4 { aspect-ratio:16/9; }
#art .hero.wide.s4::before { background:linear-gradient(0deg,#1d0c18f5 0%,#1d0c18b8 25%,transparent 56%); }
#art .hero.wide.s4 .hero-title { max-width:100%; }
#art .hero.wide.s8 .hero-title { max-width:52%; }
#art .hero.wide.s8 > img { object-position:90% 0; }
#art .hero.wide.s8::before { background:linear-gradient(90deg,var(--hero-scrim) 0%,color-mix(in srgb,var(--hero-scrim) 85%,transparent) 32%,transparent 62%); }
`;
export function script(old){
  // Share the #3577 SDK login, token expiry recovery and verified LIFF start.
  const shared=old.slice(old.indexOf('function receiptLink'),old.indexOf('function renderPlans'))+old.slice(old.indexOf('function recoveryState'),old.indexOf('  const q=await post('));
  return 'const heroFiles='+JSON.stringify(heroBundle.files)+';\nconst scenes='+JSON.stringify(scenes)+';\n'+flow.toString().split('/* START */')[1].split('/* END */')[0].replace('/* SDK */',shared+' await quote(); }');
}
function flow(){/* START */
const main=document.querySelector('main'),pub=main.dataset.world==='public',root='/qa/kenji-membership/signup';
const status=document.querySelector('#signup-status'),plans=document.querySelector('#signup-plans'),result=document.querySelector('#signup-result');
const statusOnly=main.dataset.mode==='status';
const statusUrl=world=>location.origin+'/member/liff?intent=status&view=overview&world='+world;
const entry=statusOnly?statusUrl(main.dataset.world):location.origin+'/member/liff?intent=signup&view=signup&world='+main.dataset.world;
const recoveryKey=(statusOnly?'kenji-status-':'kenji-line-')+main.dataset.world,selection=recoveryKey+'-tier';
let token,busy=false,recovering=false,leaving=false;
const active=pub?['mmd_member']:['standard','premium'];
const amounts={mmd_member:690,elite:4990,standard:1199,premium:2999},names={mmd_member:'MMD Member',elite:'Elite',standard:'Standard',premium:'Premium'};
let code=active[0],plan,originalPlan;
function item(parent,tag,text='',cls=''){const n=document.createElement(tag);n.textContent=text;n.className=cls;parent.append(n);return n}
function action(text,fn,cls='cta'){const b=item(plans,'button',text,cls);b.onclick=()=>{if(!busy)fn()};return b}
function page(i,message){
  const [a,b,label,title,heading]=scenes[i-1],art=document.querySelector('#art');
  main.dataset.step=i;art.replaceChildren();plans.replaceChildren();
  const logo=item(art,'div','','logo-line'),base=root+'/review/assets/';
  const img=item(logo,'img','',pub?'mmd-mark':'');img.alt=pub?'MMD Privé':'SĪGIL';img.src=base+(pub?'mmd-2027-champagne-gold.svg':'sigil-logo.webp');
  item(logo,'span','SECURE · QA');
  const hero=item(art,'div','','hero s'+i+(pub?' dark people'+(i===2?' public-full':''):' portrait people')+([1,2,3,7,8,9].includes(i)?'':' compact'));
  const photo=item(hero,'img');photo.alt='';
  const original=base+'hero/'+([8,9].includes(i)?b:(pub&&![3,7,21].includes(i)?'public-'+a:'private-'+b))+'.webp';
  const selected=heroFiles[String(i).padStart(2,'0')+'-'+main.dataset.world];
  if(selected){
    const originalClass=hero.className;
    if((pub&&i===4)||i===8)hero.className+=' wide';
    photo.onerror=()=>{photo.onerror=null;hero.className=originalClass;photo.src=original};
  }
  photo.src=selected?base+'hero/'+selected:original;
  if(pub&&i===2){hero.append(logo);img.src=base+'mmd-2027-white.svg'}
  const h=item(hero,'div','','hero-title');item(h,'small',label);item(h,'h3',i===1&&!pub?'MY SĪGIL':title);
  document.querySelector('#heading').textContent=heading;status.textContent=message;main.scrollTop=0;
}
function summary(){
 const panel=item(plans,'div','','panel');
 if(plan.trial)item(panel,"p","รายการทดสอบแยก · ไม่เปลี่ยนใบเดิม");
 if(!pub&&!plan.trial&&plan.ref){
  const r=plan.existing_receipt;
  item(panel,'b',names[code]+' · รายการ QA เดิม');
  item(panel,'p',(r.total?.startsWith('รวม')?[r.bonus,r.total]:[r.total,r.bonus]).filter(Boolean).join(' · ')||'รอตรวจรายละเอียดเดิม');
  item(panel,'strong','฿'+r.amount_thb.toLocaleString('en-US'));
  item(panel,'p','เลขอ้างอิง '+r.ref);
  if(plan.review_required)item(panel,'p','คงเงื่อนไขตามใบเดิม · งดสร้างรายการซ้ำ');
  return;
 }
 item(panel,'b',names[code]+' · '+plan.total_years+' ปี'+(plan.bonus_days?' + '+plan.bonus_days+' วัน':''));
 item(panel,'p');item(panel,'strong','฿'+plan.amount_thb.toLocaleString('en-US'));
 if(plan.ref)item(panel,'p','เลขอ้างอิง '+plan.ref);
}
function choose(){
 if(statusOnly)return verify();
 page(pub?2:3,pub?'เลือกสมาชิกสำหรับ 365 วัน':'เลือกแพ็กเกจใหม่ใน SĪGIL ครับ');
 for(const tier of active){
  const row=action('',()=>{code=tier;for(const el of plans.querySelectorAll('.planrow'))el.setAttribute('aria-pressed',String(el===row))},'planrow');
  row.setAttribute('aria-pressed',String(code===tier));
  if(pub)item(row,'img').src=root+'/review/assets/member.webp';
  const text=item(row,'span','','text');item(text,'b',names[tier]);item(text,'small','สมัครใหม่ · '+(tier==='premium'?2:1)+' ปี');item(row,'strong','฿'+amounts[tier].toLocaleString('en-US'));item(row,'span','','selection');
 }
 action('ยืนยัน LINE ก่อนสมัคร',()=>{try{sessionStorage.setItem(selection,code)}catch{status.textContent='กรุณาเปิดใช้งานพื้นที่จัดเก็บของเบราว์เซอร์ครับ';return}verify()});
 if(!pub)action('เคยเป็นสมาชิก · ตรวจสิทธิ์ต่ออายุ',()=>info(7),'secondary-action');
 action('ดูสิทธิ์ CARE BACK',()=>info(8),'secondary-action');
 if(!pub)action('Black Card',()=>info(9),'secondary-action');
}
function info(i){page(i,'แยกจากรายการสมัครใหม่ · ดูข้อมูลผ่าน Kenji QA');action('กลับไปที่ Kenji',()=>location.assign('/qa/kenji-cta'));action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action')}
/* SDK */
function verify(){page(4,'กำลังยืนยันตัวตนผ่าน LINE…');load().catch(e=>{page(6,'กรุณายืนยัน LINE อีกครั้ง');if(isExpired(e))expired();else if(e.message==='QA_IDENTITY_MISMATCH'){status.textContent='บัญชี LINE นี้ยังไม่ได้รับอนุญาตสำหรับ QA ครับ';sessionStorage.removeItem(selection);setRecovery(null);action('กลับไปเลือกแพ็กเกจ',choose)}else if(e.message==='QA_HTTP_503'||e.message==='QA_QUOTE'){page(22,'ยังตรวจยอดไม่ได้ · งดสร้างรายการซ้ำ');action('ตรวจรายการอีกครั้ง',verify)}else cancelled()})}
function body(extra={}){return {id_token:token,...(pub?{world:'public'}:{}),...extra}}
function validate(p){if(!p||p.package_code!==code||p.amount_thb!==amounts[code]||(p.ref&&!/^QA-[a-f0-9-]{36}$/.test(p.ref)))throw Error('QA_QUOTE');
 if(!pub&&!p.trial&&p.ref&&(!receiptLink(p)||!Number.isSafeInteger(p.existing_receipt.amount_thb)||p.existing_receipt.amount_thb<=0))throw Error('QA_QUOTE');
 return p}
function membership(rows){
 const dates=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'});
 const items=[];
 // Status can show an existing Elite receipt. Checkout stays unchanged.
 for(const tier of pub?['mmd_member','elite']:active){
  const record=rows.find(p=>p.package_code===tier);
  const p=record?.sample??record;
  const g=p?.grant;
  if(!g?.count)continue;
  const capability=pub?'public_member':'private_'+tier;
  if(tier==='elite'&&(p.total_years!==2||p.bonus_days!==0||p.review_required!==false||
     p.proof_pending!==true||!/^QA-[a-f0-9-]{36}$/.test(p.ref)||record.sample||
     rows.filter(r=>r.package_code===tier).length!==1))throw Error('QA_QUOTE');
  if(g.count!==1||g.capability!==capability||p.package_code!==tier||p.amount_thb!==amounts[tier]||
     !p.proof_pending||!p.ref||!(Date.parse(g.start)<=Date.now()&&Date.now()<Date.parse(g.end)))throw Error('QA_QUOTE');
  items.push({tier,p,g});
 }
 setRecovery(null);
 page(5,items.length?'สิทธิ์ที่ยืนยันแล้ว · แยกตามใบ QA':'ยังไม่มีสิทธิ์ที่ยืนยันแล้วในพื้นที่นี้');
 document.querySelector('#art small').textContent=pub?'PUBLIC · QA':'PRIVATE · QA';
 document.querySelector('#art h3').textContent='MY STATUS';
 document.querySelector('#heading').textContent=pub?'สมาชิก Public':'สมาชิก Private';
 for(const {tier,p,g} of items){
  const panel=item(plans,'div','','panel');
  item(panel,'b',names[tier]+' · ฿'+amounts[tier].toLocaleString('en-US'));
  item(panel,'p','ใช้งานได้ถึง '+dates.format(new Date(g.end)));
  item(panel,'small','เริ่ม '+dates.format(new Date(g.start))+' · ใบ …'+p.ref.slice(-5));
 }
 action(pub?'ดูสิทธิ์ Private':'ดูสิทธิ์ Public',()=>location.assign(statusUrl(pub?'private':'public')));
 action('กลับหน้าหลัก',()=>{
   try{sessionStorage.setItem('kenji-qa-return-world',main.dataset.world)}catch{}
   location.assign('/member/liff?intent=status');
 },'secondary-action');
}
async function quote(){
 const q=await post(root+'/quote',body());if(!q.simulation||q.production_write!==false)throw Error('QA_QUOTE');
 if(statusOnly)return membership(q.plans);
 plan=validate(q.plans.find(p=>p.package_code===code));setRecovery(null);sessionStorage.removeItem(selection);recovering=false;
 originalPlan=plan;
 if(plan.sample?.ref){plan=validate(plan.sample);if(!plan.trial)throw Error('QA_TRIAL')}
 if(plan.proof_pending)return pending();
 page(5,'ยืนยันบัญชีทดสอบผ่าน LINE แล้วครับ');summary();action('ตรวจสอบรายการ',review);action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
}
async function confirmQA(){
 if(busy||!plan.grant)return;
 busy=true;for(const b of plans.querySelectorAll('button'))b.disabled=true;
 try{
  const r=await post(root+'/confirm',body({package_code:code,ref:plan.ref}));
  if(!r.simulation||r.production_write!==false||r.ref!==plan.ref||r.grant?.count!==1)throw Error('QA_CONFIRM');
  plan.grant=r.grant;pending(r.grant.created?'เพิ่มสิทธิ์ QA ครั้งแรกแล้ว':'คงสิทธิ์ QA เดิม · ไม่เพิ่มซ้ำ');
 }catch{page(22,'ตรวจผลยืนยันจากใบเดิมก่อนลองใหม่');action('ตรวจสถานะรายการเดิม',verify)}
 finally{busy=false}
}
function pending(message){
 const g=plan.grant;
 if(g?.count===1){
  page(18,typeof message==='string'?message:'ยืนยันยอดจำลองแล้ว · สิทธิ์ QA ใช้งานได้');
  summary();item(plans,'p',g.capability+' · 1 สิทธิ์ต่อใบ');
  item(plans,'p','เริ่ม '+g.start+' ถึง '+g.end);
  action('ดู MY STATUS',()=>location.assign(statusUrl(main.dataset.world)));
  action('ทดสอบยืนยันซ้ำใน QA',confirmQA);
  action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');return;
 }
 page(17,'ได้รับภาพทดสอบแล้ว · รอตรวจ ไม่ต้องส่งหรือชำระซ้ำ');
 summary();
 item(plans,'p','รายการนี้ยังไม่ยืนยันยอดและไม่เพิ่มสิทธิ์สมาชิก');
 if(g?.count===0)action('ยืนยันยอดจำลองและเพิ่มสิทธิ์ QA',confirmQA);
 if(plan.trial)action('ดูใบเก่าแบบอ่านอย่างเดียว',()=>{plan=originalPlan;openSaved()},'secondary-action');
 if(!pub&&!plan.trial)action('ดูใบเดิมแบบอ่านอย่างเดียว',openSaved,'secondary-action');
 action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
}
function review(){
 if(plan.proof_pending)return pending();
 page(plan.review_required?21:10,plan.review_required?'รายการเดิมมีเงื่อนไขต่างจากปัจจุบัน · งดสร้างรายการซ้ำ':plan.ref?'มีรายการทดสอบเดิมแล้ว · ไม่ต้องโอนซ้ำ':'ตรวจยอดก่อนสร้างรายการจำลอง');
 summary();
 if(plan.ref)action('เปิดรายการ QA เดิม',()=>pub||plan.trial?methods():openSaved());
 else if(!plan.review_required)action('สร้างรายการ Checkout QA',start);
 if(plan.sample&&!plan.sample.ref)action('สร้างรายการทดสอบแยก',async()=>{
  if(busy)return;busy=true;for(const b of plans.querySelectorAll('button'))b.disabled=true;
  try{
   const r=await post(root+'/trial/start',body({package_code:code}));
   if(!r.simulation||r.production_write!==false||!r.receipt?.trial||!r.receipt.ref||r.receipt.ref===plan.ref)throw Error('QA_TRIAL');
   plan=validate(r.receipt);methods();
  }catch{page(22,'กรุณาตรวจรายการทดสอบอีกครั้ง');action('ตรวจสถานะรายการเดิม',verify)}
  finally{busy=false}
 });
 action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
}
// #3577 read-only GET rechecks ownership. Render only the projected receipt, never inject HTML.
async function openSaved(){
 if(busy||!receiptLink(plan))return;
 busy=true;for(const b of plans.querySelectorAll('button'))b.disabled=true;
 try{
  const r=await fetch(receiptLink(plan),{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store'});
  if(!r.ok||!(await r.text()).includes('<code>'+plan.ref+'</code>'))throw Error('QA_RECEIPT');
  page(10,'ใบรับรายการจำลอง · อ่านอย่างเดียว');summary();
  if(plan.proof_pending)action('ดูสถานะรอตรวจ',pending);else if(!plan.review_required)action('ดูวิธีชำระจำลอง',methods);
  action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
 }catch{page(22,'ยังยืนยันเจ้าของรายการเดิมไม่ได้ · งดสร้างรายการซ้ำ');action('ตรวจบัญชีอีกครั้ง',verify)}
 finally{busy=false}
}
async function start(){
 if(busy||plan.ref||plan.review_required||plan.proof_pending)return;busy=true;for(const b of plans.querySelectorAll('button'))b.disabled=true;
 try{const r=await post(root+'/start',body({package_code:code}));if(!r.simulation||r.production_write!==false||!r.receipt?.ref)throw Error('QA_CREATE');plan=validate(r.receipt);methods()}
 catch(e){page(isExpired(e)?19:e.message==='QA_HTTP_409'?21:22,'กรุณาตรวจรายการเดิมก่อนดำเนินการต่อ');if(isExpired(e)){try{sessionStorage.setItem(selection,code);expired()}catch{action('กลับไปเลือกแพ็กเกจ',choose)}}else action('ตรวจรายการเดิม',verify)}
 finally{busy=false}
}
function methods(){if(plan.proof_pending)return pending();if(plan.review_required||!plan.ref)return review();page(11,'รายการจำลองเท่านั้น · ปิดการจ่ายจริง');summary();['PromptPay QR','โอนผ่านธนาคาร','บัตร / PayPal'].forEach((x,i)=>action(x,()=>preview([12,13,15][i]),'method'));action('กลับไปตรวจรายการ',review,'secondary-action')}
function preview(i){page(i,'ตัวอย่าง QA · ไม่มีการโอนเงินจริง');summary();if(i===13)action('ดูรายละเอียดจำลอง',()=>preview(14));if(i===14)item(plans,'p','บัญชีทดสอบ · ไม่มีเลขสำหรับโอนเงิน');action('แนบภาพทดสอบ QA',upload);action('กลับ',methods,'secondary-action')}
function upload(){
 if(!plan.ref||plan.review_required||plan.proof_pending)return review();
 page(16,'ใช้ภาพทดสอบเท่านั้น ห้ามส่งสลิปจริงหรือข้อมูลส่วนบุคคล');
 summary();
 const label=item(plans,'label','เลือกรูป PNG หรือ JPEG ไม่เกิน 1 MB');
 const file=item(label,'input','','upload');file.type='file';file.accept='image/png,image/jpeg';
 const submit=action('ส่งภาพเข้า QA',()=>sendProof(file.files[0]));submit.disabled=true;
 file.onchange=()=>{
  const f=file.files[0];
  submit.disabled=!f||!['image/jpeg','image/png'].includes(f.type)||!f.size||f.size>1048576;
  status.textContent=submit.disabled?'เลือกภาพ PNG หรือ JPEG ไม่เกิน 1 MB':'ตรวจสอบว่าเป็นภาพจำลองก่อนส่ง เมื่อส่งแล้วจะเปลี่ยนรูปไม่ได้';
 };
 action('กลับ',methods,'secondary-action');
}
async function sendProof(file){
 if(!file||busy||!plan.ref||plan.review_required||plan.proof_pending)return;
 busy=true;for(const b of plans.querySelectorAll('button,input'))b.disabled=true;
 status.textContent='กำลังบันทึกภาพทดสอบ…';
 try{
  const image_base64=await new Promise((ok,fail)=>{
   const reader=new FileReader();
   reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=reader.onabort=()=>fail(Error('QA_FILE'));
   reader.readAsDataURL(file);
  });
  const r=await post(root+(plan.trial?'/trial/proof':'/proof'),body({package_code:code,ref:plan.ref,image_base64}));
  if(!r.simulation||r.production_write!==false||r.proof_pending!==true||r.ref!==plan.ref)throw Error('QA_PROOF');
  plan.proof_pending=true;pending();
 }catch(e){
  if(isExpired(e)){
   page(19,'กรุณายืนยัน LINE ใหม่');
   try{sessionStorage.setItem(selection,code);expired()}catch{action('กลับไปเลือกแพ็กเกจ',choose)}
  }else if(['QA_FILE','QA_HTTP_400'].includes(e.message)){
   page(20,'อ่านภาพไม่ได้ กรุณาเลือกไฟล์ทดสอบใหม่');action('เลือกรูปใหม่',upload);
  }else{
   page(22,'ยังยืนยันผลรับภาพไม่ได้ กรุณาตรวจรายการเดิมก่อนส่งอีกครั้ง');
   action('ตรวจสถานะรายการเดิม',verify);
  }
 }finally{busy=false}
}
let saved;try{saved=sessionStorage.getItem(selection)}catch{}
if(statusOnly)verify();else if(active.includes(saved)){code=saved;verify()}else if(new URL(location.href).searchParams.has('code')){page(1,'เลือกแพ็กเกจอีกครั้งเพื่อยืนยันรายการ');action('เลือกแพ็กเกจ',choose)}else choose();
/* END */}
