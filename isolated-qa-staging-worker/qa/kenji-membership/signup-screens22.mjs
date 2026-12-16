import assets from './assets22.mjs';
const root='/qa/kenji-membership/signup';
export function art(name){
  if(name==="mobile.css")return new Response(mobile,{headers:{"Content-Type":"text/css"}});
  const types={css:'text/css; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',woff2:'font/woff2',ttf:'font/ttf'};
  if(!Object.hasOwn(assets,name))return new Response(null,{status:404});
  const data=Uint8Array.from(atob(assets[name]),c=>c.charCodeAt(0));
  return new Response(data,{headers:{'Content-Type':types[name.split('.').pop()],'Cache-Control':'private,max-age=3600','X-Content-Type-Options':'nosniff'}});
}
export function screen(pub){
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${pub?'MY MMD':'SĪGIL'} · Membership QA</title><link rel="stylesheet" href="${root}/review/style.css"><link rel="stylesheet" href="${root}/review/mobile.css"><main class="phone-screen ${pub?'':'private'}" data-mmd-app="2027" data-world="${pub?'public':'private'}"><div id="art"></div><section class="screen-body"><h3 id="heading">Membership</h3><p id="signup-status" role="status">กำลังเปิดหน้าสมาชิก…</p><div id="signup-plans"></div><div id="signup-result" hidden></div><div class="tagline">QA · ไม่มีการเรียกเก็บเงินจริง</div></section></main><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script defer src="${root}/client.js?v=22"></script></html>`;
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
const mobile='body{margin:0;background:#101113}main.phone-screen{width:100%;max-width:520px;margin:auto;height:100dvh;overflow-x:hidden}.phone-screen .hero.public-full{min-height:42dvh;height:42dvh}.hero.public-full .logo-line .mmd-mark{position:static;object-position:center;filter:drop-shadow(0 1px 4px #210712)}.hero.public-full .logo-line span{text-shadow:0 1px 4px #210712}.screen-body{overflow-wrap:anywhere}.screen-body button{width:100%}.screen-body button:disabled{opacity:.6}.panel strong{font-family:var(--latin);font-size:1.5rem}.tagline{padding-bottom:env(safe-area-inset-bottom)}'+focal.map((set,j)=>set.split(',').map((v,i)=>'main[data-world="'+(j?'private':'public')+'"] .s'+(i+1)+'{--focal:'+v.replace(' ','% ')+'%}').join('')).join('');
export function script(old){
  // Share the #3577 SDK login, token expiry recovery and verified LIFF start.
  const shared=old.slice(old.indexOf('function receiptLink'),old.indexOf('function renderPlans'))+old.slice(old.indexOf('function recoveryState'),old.indexOf('  const q=await post('));
  return 'const scenes='+JSON.stringify(scenes)+';\n'+flow.toString().split('/* START */')[1].split('/* END */')[0].replace('/* SDK */',shared+' await quote(); }');
}
function flow(){/* START */
const main=document.querySelector('main'),pub=main.dataset.world==='public',root='/qa/kenji-membership/signup';
const status=document.querySelector('#signup-status'),plans=document.querySelector('#signup-plans'),result=document.querySelector('#signup-result');
const entry=location.origin+'/member/liff?intent=signup&view=signup&world='+main.dataset.world;
const recoveryKey='kenji-line-'+main.dataset.world,selection=recoveryKey+'-tier';
let token,busy=false,recovering=false,leaving=false;
const active=pub?['mmd_member']:['standard','premium'];
const amounts={mmd_member:690,standard:1199,premium:2999},names={mmd_member:'MMD Member',standard:'Standard',premium:'Premium'};
let code=active[0],plan;
function item(parent,tag,text='',cls=''){const n=document.createElement(tag);n.textContent=text;n.className=cls;parent.append(n);return n}
function action(text,fn,cls='cta'){const b=item(plans,'button',text,cls);b.onclick=()=>{if(!busy)fn()};return b}
function page(i,message){
  const [a,b,label,title,heading]=scenes[i-1],art=document.querySelector('#art');
  main.dataset.step=i;art.replaceChildren();plans.replaceChildren();
  const logo=item(art,'div','','logo-line'),base=root+'/review/assets/';
  const img=item(logo,'img','',pub?'mmd-mark':'');img.alt=pub?'MMD Privé':'SĪGIL';img.src=base+(pub?'mmd-2027-champagne-gold.svg':'sigil-logo.webp');
  item(logo,'span','SECURE · QA');
  const hero=item(art,'div','','hero s'+i+(pub?' dark people'+(i===2?' public-full':''):' portrait people')+([1,2,3,7,8,9].includes(i)?'':' compact'));
  const photo=item(hero,'img');photo.alt='';photo.src=base+'hero/'+([8,9].includes(i)?b:(pub&&![3,7,21].includes(i)?'public-'+a:'private-'+b))+'.webp';
  if(pub&&i===2){hero.append(logo);img.src=base+'mmd-2027-white.svg'}
  const h=item(hero,'div','','hero-title');item(h,'small',label);item(h,'h3',i===1&&!pub?'MY SĪGIL':title);
  document.querySelector('#heading').textContent=heading;status.textContent=message;main.scrollTop=0;
}
function summary(){
 const panel=item(plans,'div','','panel');
 if(!pub&&plan.ref){
  const r=plan.existing_receipt;
  item(panel,'b',names[code]+' · รายการ QA เดิม');
  item(panel,'p',[r.total,r.bonus].filter(Boolean).join(' · ')||'รอตรวจรายละเอียดเดิม');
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
 if(!pub&&p.ref&&(!receiptLink(p)||!Number.isSafeInteger(p.existing_receipt.amount_thb)||p.existing_receipt.amount_thb<=0))throw Error('QA_QUOTE');
 return p}
async function quote(){
 const q=await post(root+'/quote',body());if(!q.simulation||q.production_write!==false)throw Error('QA_QUOTE');
 plan=validate(q.plans.find(p=>p.package_code===code));setRecovery(null);sessionStorage.removeItem(selection);recovering=false;
 page(5,'ยืนยันบัญชีทดสอบผ่าน LINE แล้วครับ');summary();action('ตรวจสอบรายการ',review);action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
}
function review(){
 page(plan.review_required?21:10,plan.review_required?'รายการเดิมมีเงื่อนไขต่างจากปัจจุบัน · งดสร้างรายการซ้ำ':plan.ref?'มีรายการทดสอบเดิมแล้ว · ไม่ต้องโอนซ้ำ':'ตรวจยอดก่อนสร้างรายการจำลอง');
 summary();
 if(plan.ref)action('เปิดรายการ QA เดิม',()=>pub?methods():openSaved());
 else if(!plan.review_required)action('สร้างรายการ Checkout QA',start);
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
  if(!plan.review_required)action('ดูวิธีชำระจำลอง',methods);
  action('กลับไปเลือกแพ็กเกจ',choose,'secondary-action');
 }catch{page(22,'ยังยืนยันเจ้าของรายการเดิมไม่ได้ · งดสร้างรายการซ้ำ');action('ตรวจบัญชีอีกครั้ง',verify)}
 finally{busy=false}
}
async function start(){
 if(busy||plan.ref||plan.review_required)return;busy=true;for(const b of plans.querySelectorAll('button'))b.disabled=true;
 try{const r=await post(root+'/start',body({package_code:code}));if(!r.simulation||r.production_write!==false||!r.receipt?.ref)throw Error('QA_CREATE');plan=validate(r.receipt);methods()}
 catch(e){page(isExpired(e)?19:e.message==='QA_HTTP_409'?21:22,'กรุณาตรวจรายการเดิมก่อนดำเนินการต่อ');if(isExpired(e)){try{sessionStorage.setItem(selection,code);expired()}catch{action('กลับไปเลือกแพ็กเกจ',choose)}}else action('ตรวจรายการเดิม',verify)}
 finally{busy=false}
}
function methods(){page(11,'รายการจำลองเท่านั้น · ปิดการจ่ายจริง');summary();['PromptPay QR','โอนผ่านธนาคาร','บัตร / PayPal'].forEach((x,i)=>action(x,()=>preview([12,13,15][i]),'method'));action('กลับไปตรวจรายการ',review,'secondary-action')}
function preview(i){page(i,'ตัวอย่าง QA · ไม่มีการโอนเงินจริง');summary();if(i===13)action('ดูรายละเอียดจำลอง',()=>preview(14));if(i===14)item(plans,'p','บัญชีทดสอบ · ไม่มีเลขสำหรับโอนเงิน');action('ดูขั้นตอนส่งหลักฐาน',()=>previewProof(16));action('กลับ',methods,'secondary-action')}
function previewProof(i){page(i,'ตัวอย่างหน้าจอเท่านั้น · ไม่มีการรับเงินหรือเปลี่ยนสิทธิ์');summary();if(i===16)action('ดูตัวอย่างสถานะรอตรวจ',()=>previewProof(17));if(i===17){action('ดูตัวอย่างยืนยันยอด',()=>previewProof(18));action('ดูตัวอย่างตรวจอีกครั้ง',()=>previewProof(20),'secondary-action')}action('กลับไปตรวจรายการ',review,'secondary-action')}
let saved;try{saved=sessionStorage.getItem(selection)}catch{}
if(active.includes(saved)){code=saved;verify()}else if(new URL(location.href).searchParams.has('code')){page(1,'เลือกแพ็กเกจอีกครั้งเพื่อยืนยันรายการ');action('เลือกแพ็กเกจ',choose)}else choose();
/* END */}
