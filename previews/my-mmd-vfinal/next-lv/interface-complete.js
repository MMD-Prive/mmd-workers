'use strict';
/* Design-only extension: no network, account writes or real operations. */
const companionStorageKey = 'mmd-next-lv-preview:primary-companion:';
function readPreviewCompanion(audience) {
  try {
    const name = localStorage.getItem(companionStorageKey + audience);
    return ['HIEI', 'HIRO', 'HITO', 'HIMA'].includes(name) ? name : '';
  } catch {
    return '';
  }
}
const ui = {
  accessReturn:'sigil-home', accessScenario:'active', uncertainRef:null,
  companions:{curated:readPreviewCompanion('curated'),sigil:readPreviewCompanion('sigil')}, selectedCompanion:'',
  recovery:{topic:'เข้าใช้งานไม่ได้',message:'',ref:''},
  review:{rating:0,text:'',sent:false}, phone:'', phoneVerified:false,
  preferences:{updates:true,reminders:true}, notificationsRead:false
};
// app.js may render the access gate before this extension loads; retain the original intent.
if(world==='sigil'&&sigilBookingViews.includes(q.get('view')))ui.accessReturn=q.get('view');
const uiHome=()=>world==='sigil'?'sigil-home':'home';
const uiArt=(file,label)=>`<figure class="state-art"><img src="booking-art/${file}.webp" alt="${label}"><figcaption>KENJI · PRIVATE CONCIERGE</figcaption></figure>`;
const uiStatus=(symbol,title,description)=>`<section class="state-card"><div class="state-mark">${icon(symbol)}</div><h2>${title}</h2><p>${description}</p></section>`;
const uiButton=(label,action,secondary=false)=>`<button type="button" class="${secondary?'secondary':'primary'}" data-ui="${action}">${label}${icon('arrow')}</button>`;
const uiMockFooter=()=>`<p class="interface-footer">ข้อมูลจำลองในแท็บนี้เท่านั้น · ไม่ได้เชื่อมบัญชี ส่งข้อความ หรือทำรายการจริง<br>เบราว์เซอร์นี้จะจำผู้ช่วยหลักที่เลือกไว้</p>`;
const extraScreens=[
 ['booking-checking','sigil','Private · กำลังตรวจสิทธิ์'],
 ['booking-uncertain','sigil','Private · ผลส่งยังไม่ชัดเจน'],
 ['black-card','sigil','Private · Black Card'],
 ['recovery','sigil','SĪGIL Recovery · ขอความช่วยเหลือ'],
 ['recovery-received','sigil','Recovery · รับเรื่องแล้ว'],
 ['session-expired','sigil','Private · เซสชันหมดอายุ'],
 ['network-error','curated','เชื่อมต่อไม่ได้ · ลองใหม่'],
 ['companions','sigil','ผู้ช่วยหลัก · เลือกหรือเปลี่ยน'],
 ['companion-saved','sigil','ผู้ช่วยหลัก · เลือกแล้ว'],
 ['contact','curated','บัญชี · ยืนยันเบอร์จำลอง'],
 ['settings','curated','บัญชี · การตั้งค่า'],
 ['privacy','curated','บัญชี · ข้อมูลและความเป็นส่วนตัว'],
 ['feedback','curated','บริการ · เขียนรีวิวจำลอง'],
 ['feedback-sent','curated','บริการ · รับรีวิวแล้ว']
];
screenList.push(...extraScreens);
// List shared pages in both skins without creating divergent implementations.
for(const v of ['services','booking','booking-assist','schedule','review','receipt']){
  if(!screenList.some(x=>x[0]===v&&x[1]==='curated'))screenList.push([v,'curated','Curated · '+(screenList.find(x=>x[0]===v)?.[2]||v)]);
}
for(const v of ['membership','points','wallet','profile','menu','notifications','settings','contact','feedback']){
  if(!screenList.some(x=>x[0]===v&&x[1]==='sigil'))screenList.push([v,'sigil','Private · '+screenList.find(x=>x[0]===v)[2]]);
}

const priorContent=content;
const priorHomePage=homePage;
const priorProfilePage=profilePage;
const priorReviewPage=reviewPage;
const priorReceiptPage=receiptPage;
const priorHistoryPage=historyPage;
const priorRequestPage=requestPage;
const priorMembershipPage=membershipPage;
const priorMenuPage=menuPage;
const priorBind=bind;
const priorRender=render;
const priorUpdateReviewNav=updateReviewNav;

function uiCompanionCard(){
 const name=ui.companions[world];
 return `<section class="companion-card">${name&&world==='sigil'?`<img src="assets/${name.toLowerCase()}.webp" alt="${name} · SĪGIL">`:icon('user')}<div><strong>${name||'เลือกผู้ช่วยหลักของคุณ'}</strong><p>${name?'เปลี่ยนได้ ประวัติยังอยู่ครบ':'เลือก 1 คน ตามสไตล์ที่ชอบ'}</p></div><button data-go="companions">${name?'เปลี่ยน':'เลือก'}</button></section>`;
}
homePage=function(privateMode){
 let html=priorHomePage(privateMode);
 // Keep MMD NOW directly after the opening screen, then editorial and services.
 html=html.replace('ยินดีที่ได้พบกัน',privateMode?'พื้นที่ส่วนตัวของคุณ':'MMD NOW');
 if(privateMode&&state.access!=='active') html=html.replace('Private member','รอตรวจสิทธิ์');
 html+=uiCompanionCard()+`<div class="account-toolbar">${world==='sigil'?`<button data-go="black-card">${icon('card')}Black Card</button>`:`<button data-go="services">${icon('search')}เลือกบริการ</button>`}<button data-go="recovery">${icon('shield')}ให้ช่วยแก้ปัญหา</button></div>`;
 return html;
};
profilePage=function(model=false){return priorProfilePage(model)+(model?'':`${section('การดูแลบัญชี')}${row('เบอร์โทรศัพท์',ui.phoneVerified?'ยืนยันแล้ว · ข้อมูลจำลอง':'ยังไม่ยืนยัน','contact','user')}${row('ผู้ช่วยหลัก',ui.companions[world]||'เลือกคนที่เข้ากับคุณ','companions','chat')}${row('การตั้งค่า','การแจ้งเตือนและข้อมูลส่วนตัว','settings')}`)};
menuPage=function(){return priorMenuPage()+`${row('ผู้ช่วยหลัก','เลือกหรือเปลี่ยน ประวัติยังอยู่ครบ','companions','user')}${world==='sigil'?row('Black Card','บัตรและช่องทางดูแลสมาชิก','black-card','card'):''}${row('Recovery','เข้าใช้งานไม่ได้ / ให้ช่วยดูแล','recovery','shield')}${row('การตั้งค่า','การแจ้งเตือนและความเป็นส่วนตัว','settings')}${row('เขียนรีวิวตัวอย่าง','ทดลองแบบฟอร์ม ไม่มีการส่งจริง','feedback','star')}`};
reviewPage=function(){return priorReviewPage().replace('<option value="error">','<option value="uncertain">บันทึกแล้ว แต่ยังไม่ได้รับใบรับ</option><option value="error">')};
receiptPage=function(){
 const request=currentPreviewRequest();
 if(!request)return priorReceiptPage();
 return `${head('REQUEST RECEIPT','ได้รับคำขอแล้ว','ผมจะช่วยตรวจรายละเอียดและคิวให้ครับ')}${stepper(3)}${world==='sigil'?uiArt('request-received','Kenji รับรายละเอียดคำขอ'):''}<section class="receipt"><span class="badge gold">รอตรวจสอบ · จำลอง</span><p class="eyebrow">YOUR REQUEST</p><h2 class="receipt-id">${escape(request.ref)}</h2>${summary(request.rows.filter(([k])=>['Model อันดับ 1','งบประมาณ','มีแขกในงานกี่ท่าน','ดูแลใครเป็นพิเศษ','วันและเวลา','สถานที่'].includes(k)))}</section><div class="receipt-action">${btn('ดูงานของฉัน','history')}${note('รับคำขอแล้ว ยังไม่ใช่การยืนยันคิวหรือชำระเงิน')}</div><div class="timeline"><div><strong>รับรายละเอียดแล้ว</strong><p>ข้อมูลในใบรับและงานของฉันใช้คำขอเดียวกัน</p></div><div><strong>ผมช่วยตรวจคิวให้</strong><p>แล้วกลับมาให้คุณยืนยันรายละเอียดก่อนเริ่มงานครับ</p></div></div><button class="secondary" data-go="request" data-ref="${escape(request.ref)}">ดูรายละเอียดคำขอ${icon('arrow')}</button>${btn('กลับหน้าหลัก',uiHome(),true)}<details class="ui-demo-controls"><summary>เครื่องมือทดสอบ · ส่งคำขอเดิมอีกครั้ง</summary><button data-ui="repeat-request">ลองส่งซ้ำ</button><p class="feedback-copy">ทดสอบกับรายการจำลองเดิมในแท็บนี้</p></details>`;
};
historyPage=function(){
 return priorHistoryPage().replace('<div class="quiet-panel"><p class="muted">ยังไม่มีคำขอจำลองในแท็บนี้</p></div>',`<div class="ui-empty">${icon('calendar')}<h2>แผนครั้งใหม่เริ่มได้ที่นี่</h2><p>คำขอที่ส่งแล้วจะรวมอยู่ในหน้านี้<br>เริ่มเลือก Model ที่สนใจก่อนได้ครับ</p></div>`);
};
requestPage=function(){
 const request=currentPreviewRequest();
 return priorRequestPage()+(request?`<button type="button" class="secondary" data-go="receipt" data-ref="${escape(request.ref)}">เปิดใบรับคำขอ${icon('arrow')}</button>`:'');
};
membershipPage=function(){return world==='sigil'?priorMembershipPage().replace('data-go="red"','data-go="black-card"'):priorMembershipPage()};
function uiAccessPage(){return `${head('SĪGIL · PRIVATE ACCESS','ให้ผมตรวจสิทธิ์ให้ก่อน','ใช้สิทธิ์สมาชิกเพื่อดูบริการในพื้นที่ส่วนตัว')}${uiArt('checking-access','Kenji ตรวจรายละเอียดสิทธิ์')}<div class="state-card"><p class="eyebrow">YOUR PRIVATE SPACE</p><h2>เริ่มจากบัญชีของคุณ</h2><p>เมื่อยืนยันแล้ว จะพากลับไปยังหน้าที่คุณกำลังจะเปิดครับ</p><label class="field"><span>สถานะบัญชีทดสอบ</span><select id="access-scenario">${[['active','มีสิทธิ์ Private'],['denied','ไม่มีสิทธิ์ Private'],['pending','รอตรวจสอบ'],['error','ตรวจไม่สำเร็จ'],['renew','ต้องต่ออายุ']].map(([v,t])=>`<option value="${v}" ${v===ui.accessScenario?'selected':''}>${t}</option>`).join('')}</select></label></div>${uiButton('ลองยืนยันบัญชีจำลอง','check-access')}${btn('เข้าไม่ได้ ให้ผมช่วย','recovery',true)}${uiMockFooter()}`}
function uiCompanionsPage(){return `${head('BY YOUR SIDE','เลือกผู้ช่วยหลักของคุณ','เลือก 1 คน ตามเซนส์และสไตล์ที่เข้ากับคุณ')}${world==='curated'?'<img class="article-photo" src="assets/companions-mmd-now.webp" alt="สี่หนุ่ม · ภาพชุดเดิม">':''}<div class="companion-options">${['HIEI','HIRO','HITO','HIMA'].map(n=>`<button class="companion-option" data-companion="${n}" aria-pressed="${(ui.selectedCompanion||ui.companions[world])===n}">${world==='sigil'?`<img src="assets/${n.toLowerCase()}.webp" alt="${n} · ชุด SĪGIL">`:`<span class="person-initial">${n.slice(0,2)}</span>`}<span class="selected-dot">${(ui.selectedCompanion||ui.companions[world])===n?'✓':'+'}</span><strong>${n}</strong><small>${ui.companions[world]===n?'ผู้ช่วยหลักปัจจุบัน':'เลือกคนนี้'}</small></button>`).join('')}</div>${note('เปลี่ยนภายหลังได้ ประวัติและสิทธิ์เดิมยังอยู่ครบ')}${uiButton('เลือกเป็นผู้ช่วยหลัก','save-companion')}<p class="feedback-copy">Kenji ดูแลคำขอและประสานงานให้คุณต่อเนื่อง ผู้ช่วยที่เลือกไม่ใช่การยืนยัน Model หรือคิวงาน</p>`}
function uiRecoveryPage(){return `${head(world==='sigil'?'SĪGIL · RECOVERY':'MY MMD · RECOVERY','ติดตรงไหน ให้ผมช่วย','บอกปัญหาที่พบ แล้วผมจะช่วยพาไปต่อครับ')}<div class="recovery-hero"><img src="assets/${world==='sigil'?'kenji-underground.png':'kenji-mmd-prive-suit-v2.webp'}" alt="Kenji · ให้ความช่วยเหลือ"></div><form id="recovery-form"><label class="field"><span>เรื่องที่ต้องการให้ช่วย</span><select name="topic">${['เข้าใช้งานไม่ได้','ตรวจสิทธิ์ไม่สำเร็จ','ติดตามคำขอ','ข้อมูลแสดงไม่ครบ'].map(x=>`<option ${ui.recovery.topic===x?'selected':''}>${x}</option>`).join('')}</select></label><label class="field"><span>รายละเอียด</span><textarea name="message" required maxlength="600" placeholder="เล่าอาการที่พบ ไม่ต้องใส่รหัสผ่านหรือข้อมูลยืนยันตัวตน">${escape(ui.recovery.message)}</textarea></label><button type="submit" class="primary">ทดลองฝากเรื่อง${icon('arrow')}</button></form>${btn('กลับ MY MMD',uiHome(),true)}${uiMockFooter()}`}
function uiSettingsPage(){return `${head('YOUR PREFERENCES','ตั้งค่าในแบบของคุณ','ปรับการแจ้งเตือนในชุดตัวอย่าง')}<form id="settings-form">${[['updates','ข่าวสาร MMD NOW','เรื่องใหม่และบทความ'],['reminders','เตือนสถานะคำขอ','เมื่อมีขั้นตอนที่ต้องดูต่อ']].map(([k,t,d])=>`<label class="settings-row"><span>${t}<small>${d}</small></span><input type="checkbox" name="${k}" ${ui.preferences[k]?'checked':''}></label>`).join('')}<button type="submit" class="primary">บันทึกการตั้งค่าจำลอง${icon('check')}</button></form>${row('ข้อมูลและความเป็นส่วนตัว','ขอบเขตการใช้ข้อมูลในพรีวิว','privacy','shield')}${row('ขอความช่วยเหลือ','','recovery','chat')}${uiButton('ลองกรณีเซสชันหมดอายุ','expire',true)}${uiMockFooter()}`}
function uiContactPage(){return `${head('YOUR CONTACT','ช่องทางที่ติดต่อสะดวก','ตัวอย่างการยืนยันเบอร์โทรศัพท์')}${uiStatus('user',ui.phoneVerified?'ยืนยันเบอร์ตัวอย่างแล้ว':'ยังไม่ยืนยันเบอร์','การทดลองนี้ไม่ส่ง SMS และไม่เปลี่ยนบัญชีจริง')}<form id="contact-form"><label class="field"><span>เบอร์โทรศัพท์ทดสอบ</span><input name="phone" type="tel" inputmode="tel" required pattern="[0-9]{9,10}" maxlength="10" placeholder="ใช้ตัวเลขทดสอบเท่านั้น" value="${escape(ui.phone)}"></label><label class="field"><span>รหัสจำลอง · ใช้ 123456</span><input name="code" type="text" inputmode="numeric" required pattern="123456" maxlength="6" placeholder="123456"></label><button type="submit" class="primary">ยืนยันในพรีวิว${icon('check')}</button></form>${btn('กลับโปรไฟล์','profile',true)}${uiMockFooter()}`}
function uiFeedbackPage(){return `${head('YOUR EXPERIENCE','ฝากความรู้สึกให้ผม','ตัวอย่างแบบฟอร์มหลังจบการดูแล')}<div class="state-card"><p class="eyebrow">EXAMPLE ONLY</p><h2>ประสบการณ์ของคุณ</h2><p>หน้านี้แยกจากคำขอที่รอตรวจสอบ ไม่มีการสร้างรีวิวให้ White หรือผูกกับงานจริง</p></div><form id="feedback-form"><fieldset><legend>ความประทับใจ</legend><div class="rating">${[1,2,3,4,5].map(x=>`<button type="button" data-rating="${x}" aria-label="${x} ดาว" aria-pressed="${x<=ui.review.rating}">☆</button>`).join('')}</div></fieldset><label class="field"><span>ข้อความรีวิว</span><textarea name="review" required maxlength="600" placeholder="สิ่งที่อยากฝากถึงผู้ดูแล">${escape(ui.review.text)}</textarea></label><button type="submit" class="primary">บันทึกรีวิวจำลอง${icon('arrow')}</button></form>${uiMockFooter()}`}
content=function(){
 switch(current){
  case 'access':return uiAccessPage();
  case 'booking-checking':return `${head('PRIVATE ACCESS','กำลังตรวจสิทธิ์','รอสักครู่ ให้ผมดูข้อมูลบัญชีให้ครับ')}${uiArt('checking-access','Kenji กำลังตรวจสิทธิ์')}<div class="state-card" role="status"><div class="ui-progress"><span></span></div><p>สถานะสำหรับจำลองขั้นตอนเท่านั้น</p></div>${uiButton('แสดงผลการตรวจจำลอง','finish-access')}${btn('กลับก่อน','access',true)}`;
  case 'booking-denied':return `${head('PRIVATE ACCESS','ยังเข้าใช้พื้นที่นี้ไม่ได้','บัญชีจำลองนี้ยังไม่มีสิทธิ์ Private')}${uiArt('access-unavailable','Kenji ช่วยตรวจสอบสิทธิ์')}${uiStatus('lock','ให้ผมช่วยดูทางเลือกให้','คุณยังดูบริการ Curated หรือฝากเรื่องให้ผมช่วยตรวจได้ครับ')}${btn('ให้ช่วยตรวจสิทธิ์','recovery')}${btn('ดูบริการ Curated','services',true,'curated')}${btn('ลองบัญชีจำลองอื่น','access',true,'sigil')}`;
  case 'booking-error':return `${head('PRIVATE ACCESS','ยังตรวจสิทธิ์ไม่สำเร็จ','ยังไม่เปิดรายชื่อและฟอร์ม Private')}${uiStatus('shield','ลองอีกครั้งได้ครับ','ข้อมูลที่กรอกในแท็บนี้ยังอยู่ครบ')}${btn('ลองตรวจอีกครั้ง','access')}${btn('ให้ผมช่วย','recovery',true)}`;
  case 'booking-uncertain':return `${head('YOUR REQUEST','กำลังตรวจผลการส่ง','ยังไม่ต้องเริ่มคำขอใหม่ครับ')}${uiStatus('clock','ตรวจคำขอเดิมอีกครั้ง','ในเคสจำลองนี้ข้อมูลถูกบันทึกแล้ว แต่ใบรับยังไม่กลับมา การตรวจซ้ำจะใช้คำขอเดิม')}${uiButton('ตรวจผลคำขอเดิม','resolve-request')}${btn('ดูงานของฉัน','history',true)}`;
  case 'black-card':return `${head('SĪGIL · MEMBERSHIP','Black Card','พื้นที่และการดูแลสำหรับคุณ')}${redPage().slice(redPage().indexOf('<div class="private-card-art"')).replace('Private Access','Black Card')}${uiCompanionCard()}${btn('ให้ Kenji ช่วยดูแล','concierge',true)}`;
  case 'recovery':return uiRecoveryPage();
  case 'recovery-received':return `${head('RECOVERY RECEIPT','รับเรื่องไว้แล้ว','ใบรับจำลองสำหรับติดตามในแท็บนี้')}${uiStatus('check','ผมเก็บรายละเอียดให้แล้ว','ยังไม่มีการส่ง Telegram หรือแจ้งผู้ดูแลจริง')}<div class="state-card"><p class="eyebrow">REFERENCE</p><div class="recovery-code">${escape(ui.recovery.ref||'DEMO-HELP-EXAMPLE')}</div>${summary([['เรื่อง',ui.recovery.topic],['รายละเอียด',ui.recovery.message||'ยังไม่มีข้อมูล']])}</div>${btn('กลับ MY MMD',uiHome())}${btn('แก้รายละเอียด','recovery',true)}`;
  case 'companions':return uiCompanionsPage();
  case 'companion-saved':return `${head('BY YOUR SIDE','มีคนอยู่ข้างคุณแล้ว','เปลี่ยนผู้ช่วยได้ โดยประวัติยังอยู่ครบ')}${uiCompanionCard()}${uiStatus('check','พร้อมดูแลในแบบของคุณ','Kenji ยังช่วยประสานคำขอให้คุณเหมือนเดิมครับ')}${btn('เลือกบริการ','services')}${btn('กลับหน้าหลัก',uiHome(),true)}`;
  case 'session-expired':return `${head('YOUR ACCOUNT','ยืนยันอีกครั้งแล้วไปต่อ','เซสชันจำลองหมดอายุ')}${uiStatus('lock','ข้อมูลคำขอในแท็บนี้ยังอยู่','ยืนยันใหม่เพื่อกลับไปทำรายการต่อ ไม่ต้องกรอกใหม่ครับ')}${btn('ยืนยันบัญชีจำลอง',world==='sigil'?'access':'line',false,world)}${btn('เข้าไม่ได้ ให้ผมช่วย','recovery',true)}`;
  case 'network-error':return `${head('CONNECTION','ยังเชื่อมต่อไม่ได้','ลองอีกครั้งเมื่อคุณพร้อม')}${uiStatus('clock','ข้อมูลที่กรอกยังอยู่ครบ','หน้านี้เป็นตัวอย่างสถานะการเชื่อมต่อ ไม่มีการเรียกบริการจริง')}${btn('ลองอีกครั้ง',uiHome())}${btn('ให้ผมช่วย','recovery',true)}`;
  case 'settings':return uiSettingsPage();
  case 'contact':return uiContactPage();
  case 'privacy':return `${head('YOUR PRIVACY','ข้อมูลของคุณในพรีวิว','ความเป็นส่วนตัวเริ่มจากความชัดเจน')}${uiStatus('shield','ข้อมูลอยู่ในแท็บนี้','คำขอ ข้อความ การเลือกผู้ช่วย และการตั้งค่าเป็นข้อมูลจำลอง รีเฟรชแล้วเริ่มใหม่ ไม่มีการส่งเข้าระบบจริง')}${row('กลับการตั้งค่า','','settings')}${btn('กลับหน้าหลัก',uiHome(),true)}`;
  case 'feedback':return uiFeedbackPage();
  case 'feedback-sent':return `${head('THANK YOU','ขอบคุณที่ฝากความรู้สึก','บันทึกไว้ในพรีวิวแล้ว')}${uiStatus('check',ui.review.rating+' / 5 ดาว','ตัวอย่างรีวิว ไม่ได้เผยแพร่หรือส่งให้บุคคลอื่น')}<div class="state-card"><p class="review-text">${escape(ui.review.text||'ยังไม่มีข้อความจำลอง')}</p></div>${btn('กลับงานของฉัน','history')}${btn('กลับหน้าหลัก',uiHome(),true)}`;
 }
 return priorContent();
};

function uiSaveRequest(draftId=history.state?.draft){
 let draft=draftId;
 if(!draft){draft=crypto.randomUUID();history.replaceState({...history.state,draft},'');}
 let request=previewRequests.find(r=>r.world===world&&r.draft===draft);
 if(!request){
  request={ref:'DEMO-'+crypto.randomUUID().slice(0,8).toUpperCase(),world,draft,rows:bRows()};
  const updated=[request,...previewRequests];
  previewStorage.setItem(previewRequestKey,JSON.stringify(updated));
  previewRequests=updated;
 }
 state.receipt=request.ref;
 return request;
}
bind=function(){
 priorBind();
 app.querySelectorAll('[data-go]').forEach(el=>{
  const original=el.onclick;
  el.onclick=()=>{
   const next=el.dataset.go;
   if(world==='sigil'&&sigilBookingViews.includes(next)&&state.access!=='active'){
    ui.accessReturn=next;go('access','sigil');return;
   }
   if(next==='companions')ui.selectedCompanion='';
   original();
  };
 });
 app.querySelectorAll('[data-companion]').forEach(el=>el.onclick=()=>{ui.selectedCompanion=el.dataset.companion;render()});
 app.querySelectorAll('[data-rating]').forEach(el=>el.onclick=()=>{
  ui.review.text=document.querySelector('#feedback-form textarea').value;
  ui.review.rating=Number(el.dataset.rating);render();
 });
 app.querySelectorAll('[data-ui]').forEach(el=>el.onclick=()=>{
  switch(el.dataset.ui){
   case 'check-access':ui.accessScenario=document.querySelector('#access-scenario').value;state.access='checking';go('booking-checking','sigil');break;
   case 'finish-access':state.access=ui.accessScenario;go(state.access==='active'?ui.accessReturn:state.access==='denied'?'booking-denied':state.access==='error'?'booking-error':state.access==='pending'?'access-pending':'renew','sigil');break;
   case 'repeat-request':{const r=currentPreviewRequest();if(r){const repeated=uiSaveRequest(r.draft);go('receipt',world,repeated.ref);toast('ได้ ID เดิม · บันทึกจำลองยังมี '+previewRequests.filter(x=>x.ref===r.ref).length+' รายการ')}break;}
   case 'resolve-request':{const r=previewRequests.find(x=>x.world===world&&x.ref===ui.uncertainRef);if(r)go('receipt',world,r.ref);else toast('ยังไม่พบคำขอในแท็บนี้');break;}
   case 'save-companion':{const name=ui.selectedCompanion||ui.companions[world];if(!name){toast('เลือกผู้ช่วย 1 คนก่อนครับ');return}ui.companions[world] = name;
     try {
       localStorage.setItem(companionStorageKey + world, name);
     } catch {
       // Keep the selection usable on this page when storage is blocked.
     }
     go('companion-saved');break;}
   case 'expire':ui.accessReturn=uiHome();state.access='expired';go('session-expired',world);break;
  }
 });
 const form=document.querySelector('#review-form');
 if(form)form.onsubmit=e=>{
  e.preventDefault();if(!document.querySelector('#confirm').checked)return;
  error=validateBookingRequest();if(error){render();return;}
  if(world==='sigil'&&state.access!=='active'){ui.accessReturn='review';go('access');return;}
  const scenario=document.querySelector('#send-scenario').value;
  if(scenario==='error'){error='ยังส่งไม่สำเร็จ ข้อมูลยังอยู่ครบ ลองอีกครั้งได้ครับ';render();return;}
  let request;
  try {request=uiSaveRequest();}
  catch {error='เบราว์เซอร์ยังเก็บคำขอจำลองไม่ได้ กรุณาอนุญาตพื้นที่จัดเก็บแล้วลองอีกครั้ง';render();return;}
  if(scenario==='uncertain'){ui.uncertainRef=request.ref;go('booking-uncertain');return;}
  go('receipt',world,request.ref);
 };
 const recovery=document.querySelector('#recovery-form');
 if(recovery)recovery.onsubmit=e=>{e.preventDefault();ui.recovery.topic=recovery.elements.topic.value;ui.recovery.message=recovery.elements.message.value.trim();ui.recovery.ref||='DEMO-HELP-'+crypto.randomUUID().slice(0,6).toUpperCase();go('recovery-received')};
 const settings=document.querySelector('#settings-form');
 if(settings)settings.onsubmit=e=>{e.preventDefault();for(const k of Object.keys(ui.preferences))ui.preferences[k]=settings.elements[k].checked;toast('บันทึกการตั้งค่าในพรีวิวแล้ว')};
 const contact=document.querySelector('#contact-form');
 if(contact)contact.onsubmit=e=>{e.preventDefault();if(!contact.reportValidity())return;ui.phone=contact.elements.phone.value;ui.phoneVerified=true;render();toast('ยืนยันเบอร์จำลองแล้ว ไม่มี SMS')};
 const feedback=document.querySelector('#feedback-form');
 if(feedback)feedback.onsubmit=e=>{e.preventDefault();if(!ui.review.rating){toast('เลือกระดับความประทับใจก่อนครับ');return}ui.review.text=feedback.elements.review.value.trim();ui.review.sent=true;go('feedback-sent')};
 // Query-driven screen picker is a review aid; retain the current in-tab session.
 const pageSelect=document.querySelector('#preview-page');
 if(pageSelect)pageSelect.value=current+'|'+world;
};
render=function(){
 const privateViews=['black-card','red','membership','points','wallet','history','request','receipt','booking-uncertain','companions','companion-saved','profile','notifications','settings','contact','privacy','feedback','feedback-sent','coupon'];
 if(world==='sigil'&&privateViews.includes(current)&&state.access!=='active'){
  ui.accessReturn=current;current='access';
  const url=new URL(location.href);url.searchParams.set('view','access');history.replaceState(history.state,'',url);
 }
 priorRender();
 document.title=`${screenList.find(s=>s[0]===current&&s[1]===world)?.[2]||'MY MMD'} · Skin Preview`;
};
updateReviewNav=function(){
 priorUpdateReviewNav();
 const select=document.querySelector('#preview-page');if(select)select.value=current+'|'+world;
 document.querySelectorAll('#review-pages a').forEach(a=>{
  const params=new URL(a.href).searchParams;
  a.classList.toggle('selected',params.get('view')===current&&params.get('world')===world);
 });
};
// Use the same labels and values as the agreed latest reference, without inserting a request.
if(demo){Object.assign(state.booking,{rank1:'White',rank2:'',rank3:'',budget:'10000',guestCount:'3',specialCare:'ขอทางเข้าที่เดินทางสะดวก'});}
render();
