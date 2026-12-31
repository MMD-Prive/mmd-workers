import {answer as memberAnswer,displaySvip} from './kenji-answers.mjs';
import {skin} from './hardlock-home.mjs';
import {scope3534} from './qa-pr3534.mjs';
import {subjectDigest} from './private-handoff/customer-identity.mjs';

// The existing Standard receipt is presentation-only. No access, checkout or owner changes.
async function statusView(r,e,a,premium=null,ready=null){
 if(e.QA_LIFF_ID!=='2012247942-w3oDpgpB'||a.privateMember!==true||!a.accountKey||
    (premium ? a.subject!==a.premiumSubject : (a.subject!==e.QA_LINE_SUBJECT||await subjectDigest(a.subject)!==e.QA_MODELING_SUBJECT_SHA256)))
   return {error:403};
 const response=await (ready||skin(new Request(origin+'/qa/next-lv/membership',{
   headers:{cookie:r.headers.get('cookie')||''},redirect:'manual',signal:r.signal
 }),e,undefined,undefined,true,a));
 if(!response.ok)return {error:[401,403].includes(response.status)?response.status:503};
 const {source:proofSource,qaOnly,member:receipt,activity}=await response.json();
 if(qaOnly!==true||proofSource!=='isolated_qa_receipt'||receipt?.tier!==(premium?'Premium':'Standard'))return {error:503};
 const member=premium??receipt;
 const source=premium?'verified_qa_membership':proofSource;
 const day=member?.expiresAt;
 if(member.state!=='active'||
    typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day))||
    new Date(day).toISOString().slice(0,10)!==day||day<new Date(Date.now()+25200000).toISOString().slice(0,10))return {error:503};
 const {points:p,walletThb:w}=scope3534(member,activity);
 const values=['confirmedBalance','pendingBalance','expiredBalance'];
 const points=p&&values.every(k=>Number.isSafeInteger(activity?.points?.[k])&&p[k]===activity.points[k]&&p[k]>=0)?p:null;
 const walletThb=Number.isFinite(w)&&w>=0&&w===activity?.walletThb?w:null;
 const carry=activity?.points?.carryThb;
 const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(day));
 const score=points?'ใช้ได้ '+p.confirmedBalance+' แต้ม · รอยืนยัน '+p.pendingBalance+' · หมดอายุ '+p.expiredBalance+
    (Number.isFinite(carry)&&carry>=0&&carry<100?' · เศษสะสม '+carry+' บาท':''):'รอตรวจสอบ';
 const wallet=walletThb==null?'รอตรวจสอบ':walletThb+' บาท';
 return {lane:premium?'private':'curated',source,qaOnly:true,tier:member.tier,state:member.state,expiry:day,date,points,walletThb,balanceSource:'qa_fixture',
   summary:(premium?'ทะเบียนสมาชิกจริง · SĪGIL Private Premium · ใช้ได้ถึง '+date+' | ข้อมูลทดสอบ QA':'ข้อมูลทดสอบ QA · Standard · ใช้ได้ถึง '+date)+' · Points '+score+(!points&&/^QA_[A-Z0-9_]+$/.test(activity?.qaCheck)?' ('+activity.qaCheck+')':'')+' · Wallet '+wallet};
}
import {kenjiDirectory} from './staging-access.mjs';
import originalPage from './kenji-page.mjs';
const html=originalPage.replace("by('qa').textContent=notice;", "by('qa').textContent=notice;{const check=el('a','ตรวจ LINE ID ↗');check.href='/member/kenji?line-check=1';check.style.cssText='display:block;color:inherit;text-decoration:underline;padding:8px';by('qa').append(check)}");
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const path='/member/kenji';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const reply=(status,data={})=>Response.json(data,{status,headers});
async function profile(r,e,deferPremium,ms=null,onOwner=null){const startTime=Date.now();
 if((r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return {error:401};
 // Membership directory validates the original Home and its QA alias together.
 // Keep the independent session and owner check inside skin before returning activity.
 const a=await kenjiDirectory(r,e);if(ms)ms.ownerDirectory=Date.now()-startTime;
 if(a.status!==200)return {error:a.status===401?401:a.status===403?403:503};
 if(a.privateMember!==true||!a.subject||!a.premiumSubject||!a.accountKey||!a.qaDirectoryRecord)return {error:403};
 const curated=a.standard===true&&a.subject!==a.premiumSubject;
 if(!curated&&(a.standard!==undefined||a.subject!==a.premiumSubject))return {error:403};
 if(onOwner)onOwner(a);
 if(curated){
   const p=await statusView(r,e,a);
   if(p.error||r.headers.get('X-QA-View')==='home')return p;
   return displaySvip(r,e,a,p);
 }
 if(r.method==='GET'&&r.headers.get('X-QA-View')==='home')return {otherHome:true};
 
 if(e.QA_LIFF_ID!=='2012247942-w3oDpgpB')return {error:403};
 const t=Date.now();
 const timed=async(name,fn)=>{try{return await fn()}finally{if(ms)ms[name]=Date.now()-t}};
 const [m,ready]=await Promise.all([
 timed('premium',()=>e.QA_STANDARD_READER.readMembership(a.subject,a.premiumSubject,true)),
 ms && !deferPremium ? timed('receiptActivity',()=>skin(new Request(origin+'/qa/next-lv/membership',{
 headers:{cookie:r.headers.get('cookie')||''},redirect:'manual',signal:r.signal
 }),e,undefined,undefined,true,a)):null
 ]);
 if(ms&&!ready)return {error:503};

 if(!m||m.simulated||m.reviewRequired||m.tier!=='Premium'||m.state!=='active'||m.actual_access!=='granted')return {error:403};
 const d=m.expiresAt;
 if(typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||new Date(d).toISOString().slice(0,10)!==d||d<new Date(Date.now()+25200000).toISOString().slice(0,10))return {error:503};
 const read=()=>statusView(r,e,a,{tier:m.tier,state:m.state,expiresAt:d},ready);
 if(!deferPremium)return read();
 deferPremium(read);
 return {lane:'private',tier:m.tier,source:'verified_qa_membership',expiry:d};
}
const topics={match:'Ask which companion style they prefer',booking:'Ask for a preferred date for a draft only',history:'Direct to MY MMD request history',status:'Direct to the membership panel on this page and MY MMD for details',private:'Refer to MY MMD for Private eligibility',proof:'Refer to MY MMD for payment proof, never request a slip in chat',mms:'Ask which massage service they mean',human:'Suggest contacting Per through MY MMD',clarify:'Ask which service they need'};
// Only the two owner-checked pending groups from the QA reader are eligible.
function detailFor(g){
 if(!g)return;
 const key=g.date+'|'+g.slips.map(s=>s.role+':'+s.amount).join('|');
 if(key==='2025-06-04|deposit:5000|balance:10000')return {model:'Red',time:'14:30 – 18:00',refs:['804','834']};
 if(key==='2024-04-25|balance:4000')return {model:'หยาง',time:'23:00 – 04:00',overnight:true,refs:['420']};
}
async function bookingDetail(r,e,owner,p,o){
 if(!owner?.subject||owner.standard!==true||owner.subject!==e.QA_LINE_SUBJECT||
    await subjectDigest(owner.subject)!==e.QA_MODELING_SUBJECT_SHA256||
    !p.qaOnly||p.registry?.source!=='verified_registry'||p.registry.tier!=='SVIP'||p.registry.state!=='active')return reply(403);
 if(typeof o.date!=='string'||!['th','en','zh'].includes(o.lang)||!['summary','balance','deposit','original:balance','original:deposit'].includes(o.part))return reply(400);
 const cards=[];
 await memberAnswer(r,e,owner,p,'history',o.lang,cards);
 const group=cards.find(g=>g.date===o.date),info=detailFor(group);
 if(!info)return reply(404);
 if(o.part==='summary')return reply(200,{...info,...group});
 const original=o.part.startsWith('original:');
 const role=original?o.part.slice(9):o.part;
 const ref=info.refs[group.slips.findIndex(s=>s.role===role)];
 if(!ref)return reply(404);
 const obj=await e.QA_STORAGE.get('kenji-private/receipts/'+(original?'v1':'masked-v1')+'/oa-0003/'+ref);
 if(!obj||obj.size>12582912)return reply(404);
 const data=new Uint8Array(await obj.arrayBuffer());
 const mime=data[0]===255&&data[1]===216&&data[2]===255?'image/jpeg':data[0]===137&&data[1]===80&&data[2]===78&&data[3]===71?'image/png':null;
 if(!mime)return reply(415);
 const expected={'420':'3b380ab2d403a8b0b841b41018cf38c49380af97fb3051e422442cef037b4e20','804':'2620b3a9e89d75eb2b3cffc8a9105e5dd25f7bddd67b033c7a66c511e5360a91','834':'0b21af6bbe091c82b2b2069e10e68b1484148e92ff1a5445fa8d8524beb5aa0b'};
 if(!original&&Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')!==expected[ref])return reply(503);
 return new Response(data,{headers:{...headers,'Content-Type':mime,'Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; sandbox"}});
}
import {verifiedHomeAccount as readKenjiAccount} from './kenji-cta-qa.mjs';
import {verifyLineToken as verifySwitch} from './identity-verification.mjs';
const switchPath='/member/liff?kenji_switch=modeling';
export async function kenjiSwitch(r,e,forward){
 const u=new URL(r.url);
 if(u.origin!==origin||e.QA_ENABLED!=='true'||e.QA_LIFF_ID!=='2012247942-w3oDpgpB'||e.QA_LINE_CHANNEL_ID!=='2012247942')return reply(404);
 if(u.pathname==='/member/liff'&&u.searchParams.get('kenji_switch')==='modeling'){
  if(r.method!=='GET'||u.searchParams.getAll('kenji_switch').length!==1)return reply(405);
  if(u.searchParams.get('check')==='1'){
   if((r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return reply(401,{stage:'missing'});
   try{
    const a=await readKenjiAccount(r,e);
    if(!a?.subject)return reply(401,{stage:'invalid'});
    if(a.subject!==e.QA_LINE_SUBJECT||!a.subject.toLowerCase().endsWith('15a0')||await subjectDigest(a.subject)!==e.QA_MODELING_SUBJECT_SHA256)return reply(403,{stage:'other'});
    return reply(200,{stage:'matched'});
   }catch{return reply(503,{stage:'unavailable'})}
  }
  const nonce=crypto.randomUUID();
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>เปลี่ยน LINE · Kenji QA</title>
<style>*{box-sizing:border-box}body{margin:0;background:#171314;color:#faf5ed;font:17px/1.6 system-ui,sans-serif}main{max-width:440px;margin:8vh auto;padding:24px}small,a{color:#edce98}small{letter-spacing:.12em}h1{font-size:26px}section{background:#faf6ee;color:#231e1d;padding:20px;border-radius:16px}button{display:block;width:100%;background:#792138;color:white;border:0;border-radius:12px;font:inherit;padding:13px 8px}button:disabled{opacity:.55}p{font-size:15px}a{display:block;padding:20px 0}</style>
<main><small>MMD PRIVÉ　/　KENJI QA</small><h1>เปลี่ยนบัญชี LINE</h1>
<section><strong>Modeling · •••• 15a0</strong><div id="diag" style="font:13px monospace;color:#792138;margin-top:12px">QA 415 · 01</div><p id="msg" role="status">กำลังเตรียม LINE…</p><button id="go" disabled>เลือกบัญชี LINE ใหม่</button></section>
<p>หากเห็นบัญชีเดิม ให้เลือก Log in to another account แล้วใช้ LINE ของ Modeling</p>
<a href="/member/kenji?line-check=1">ตรวจเซสชันปัจจุบัน ↗</a></main>
<script nonce="${nonce}" src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">(${switchClient.toString()})()</script></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src https://static.line-scdn.net 'nonce-"+nonce+"'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Robots-Tag':'noindex, nofollow'}});
 }
 if(u.pathname!=='/member/kenji'||u.search!=='?modeling-login=1'||r.method!=='POST')return reply(405);
 if(r.headers.get('origin')!==origin||r.headers.get('content-type')!=='application/json'||r.headers.get('X-Kenji-Switch')!=='modeling')return reply(403);
 if(r.headers.get('cookie')?.includes('__Host-mmd-qa='))return reply(409);
 if(Number(r.headers.get('content-length'))>8192)return reply(413);
 try{
  const raw=await r.text();if(raw.length>8192)return reply(413);
  const token=JSON.parse(raw)?.id_token;
  if(!token||typeof token!=='string'||token.length>7800)return reply(400);
  const {subject}=await verifySwitch(token,e.QA_LINE_CHANNEL_ID);
  if(!subject)return reply(401);
  if(subject!==e.QA_LINE_SUBJECT||!subject.toLowerCase().endsWith('15a0')||await subjectDigest(subject)!==e.QA_MODELING_SUBJECT_SHA256)return reply(403,{mismatch:true});
  const h=new Headers(r.headers);h.delete('content-length');h.delete('X-Kenji-Switch');h.set('X-QA-Login-Request',crypto.randomUUID());
  return await forward(new Request(origin+'/member/api/liff/start',{method:'POST',headers:h,body:JSON.stringify({id_token:token,liff_intent:'status'}),redirect:'manual'}));
 }catch{return reply(503)}
}
async function switchClient(){
 const go=document.getElementById('go'),msg=document.getElementById('msg'),diag=document.getElementById('diag');
 const dest=location.origin+'/member/liff?kenji_switch=modeling',p=new URL(location.href).searchParams,key='kenji-switch-414';
 const flow=p.get('attempt'),returned=!!flow||p.has('state')||p.has('code')||p.has('error');
 const show=(stage,text)=>{diag.textContent='QA 415 · '+stage;msg.textContent=text};
 const button=(label,fn)=>{go.textContent=label;go.disabled=false;go.onclick=fn};
 const stop=(stage,text)=>{show(stage,text);button('เริ่มใหม่',()=>location.replace(dest))};
 const post={method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error'};
 async function check(){
  go.disabled=true;
  show('05','กำลังตรวจเซสชัน MY MMD QA');
  try{
   const res=await fetch(dest+'&check=1',{credentials:'same-origin',cache:'no-store',redirect:'error'});
   const data=await res.json();
   const labels={missing:'เบราว์เซอร์ยังไม่ส่งคุกกี้ QA',invalid:'เซสชันหมดอายุหรือยังไม่เชื่อมบัญชี',other:'เซสชันเป็นบัญชีอื่น',unavailable:'ยังอ่านเซสชันไม่ได้'};
   if(res.ok&&data.stage==='matched'){show('06','ยืนยัน Modeling •••• 15a0 แล้ว');location.replace('/member/kenji?line-check=1');return}
   show('05',labels[data.stage]||labels.unavailable);
  }catch{show('05','ติดต่อ MY MMD QA ไม่ได้')}
  button('ตรวจเซสชันอีกครั้ง',check);
 }
 async function start(){
  go.disabled=true;
  try{
   const attempt=crypto.randomUUID();
   localStorage.removeItem(key);
   const res=await fetch('/qa/logout',post);
   if(res.status!==401&&(!res.ok||!(await res.json()).ok))return stop('01','ออกจากเซสชันเดิมไม่ได้');
   if(liff.isLoggedIn())liff.logout();
   localStorage.setItem(key,JSON.stringify({attempt,at:Date.now()}));
   show('02','กำลังเปิด LINE กรุณากลับเข้า Chrome เดิมภายใน 10 นาที');
   liff.login({redirectUri:dest+'&attempt='+attempt});
  }catch{stop('01','เปิด LINE หรือบันทึกคำขอใน Chrome ไม่ได้')}
 }
 window.addEventListener('pageshow',ev=>{if(ev.persisted)location.replace(dest)});
 window.addEventListener('storage',ev=>{if(ev.key===key+'-done'&&ev.newValue&&!returned)check()});
 try{
  show(returned?'03':'01',returned?'ได้รับการส่งกลับ กำลังเชื่อม LINE':'กำลังเตรียม LINE');
  await liff.init({liffId:'2012247942-w3oDpgpB',withLoginOnExternalBrowser:false});
 }catch{return stop(returned?'03':'01','เริ่มระบบ LINE ไม่สำเร็จ')}
 if(liff.isInClient())return show('01','กรุณาเปิดหน้านี้ใน Chrome');
 if(!returned){
  // An interrupted callback may already have completed LIFF initialization.
  // Only resume on an explicit tap for the same recent browser attempt.
  let prev;
  try{prev=JSON.parse(localStorage.getItem(key))}catch{}
  if(prev&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(prev.attempt)&&Number.isFinite(prev.at)&&Date.now()>=prev.at&&Date.now()-prev.at<600000&&liff.isLoggedIn()){
   show('03','พบคำขอ LINE ที่ยังไม่เสร็จ กดเพื่อตรวจบัญชีกับ Modeling อีกครั้ง');
   button('ตรวจผล LINE ที่ยืนยันแล้ว',()=>{go.disabled=true;other.disabled=true;return finish(prev.attempt)});
   const other=document.createElement('button');other.style.marginTop='12px';other.textContent='เลือกบัญชี LINE ใหม่';other.onclick=()=>{other.remove();go.disabled=true;return start()};go.after(other);
   return;
  }
  show('01','เมื่อกดปุ่ม จะออกจาก MY MMD QA ในเบราว์เซอร์นี้ แล้วให้เลือก LINE ใหม่');
  return button('เลือกบัญชี LINE ใหม่',start);
 }
 history.replaceState(null,'',dest);
 if(p.has('error'))return stop('03','LINE ยกเลิกหรือปฏิเสธการเข้าสู่ระบบ');
 if(!flow||p.getAll('attempt').length!==1||p.getAll('state').length>1||p.getAll('code').length>1)return stop('03','ข้อมูลคำขอไม่ถูกต้อง');
 return finish(flow);
 async function finish(expected){
 let pending;
 try{pending=JSON.parse(localStorage.getItem(key))}catch{return stop('03','อ่านคำขอเดิมใน Chrome ไม่ได้')}
 if(!pending||!expected||expected!==pending.attempt||!Number.isFinite(pending.at))return stop('03','ไม่พบคำขอที่ตรงกัน กรุณาใช้ Chrome โปรไฟล์เดิม');
 const age=Date.now()-pending.at;
 if(!(age>=0&&age<600000))return stop('03','คำขอหมดเวลา กรุณาเริ่มใหม่');
 // LIFF may have consumed the OAuth parameters on the first redirect.
 if(!liff.isLoggedIn())return stop('03','LINE ยังไม่ยืนยันการล็อกอินในแท็บนี้');
 try{
  const token=liff.getIDToken();if(typeof token!=='string'||!token.trim())return stop('03','LINE ไม่ได้ส่งหลักฐานยืนยันบัญชี');
  localStorage.removeItem(key);
  show('04','กำลังเทียบบัญชี Modeling');
  const res=await fetch('/member/kenji?modeling-login=1',{...post,headers:{'Content-Type':'application/json','X-Kenji-Switch':'modeling'},body:JSON.stringify({id_token:token})});
  const data=await res.json();
  if(res.status===409)return check();
  if(!res.ok||data.ok!==true){
   if(liff.isLoggedIn())liff.logout();
   return stop('04',data.mismatch?'บัญชีไม่ตรงกับ Modeling จึงไม่ได้เข้าสู่ระบบ':res.status===401?'LINE ไม่ยอมรับหลักฐานบัญชี':'สร้างเซสชัน QA ไม่สำเร็จ ('+res.status+')');
  }
  try{localStorage.setItem(key+'-done',String(Date.now()))}catch{}
  return check();
 }catch{stop('04','ไม่ได้รับผลจาก MY MMD QA')}
 }
}
async function checkKenjiLine(r,e){
 const render=(status,message,suffix='—')=>new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตรวจ LINE · Kenji QA</title>
<style>*{box-sizing:border-box}body{margin:0;background:#171314;color:#f6f0e6;font:17px/1.6 system-ui,sans-serif}main{width:min(92%,460px);margin:7vh auto;padding:26px 22px;border:1px solid #675543;border-radius:20px}small{color:#ddc292;letter-spacing:.12em}h1{font-size:25px}div{background:#faf6ee;color:#261c1e;padding:18px;border-radius:14px}b{display:block;font:32px monospace;margin:8px 0}strong{display:block;border-top:1px solid #cfc3b3;padding-top:14px;margin-top:14px;color:#76263a}a{display:block;color:#f5ddaf;padding:12px 0}p{font-size:14px}</style>
<main><small>MMD PRIVÉ　/　KENJI QA</small><h1>ตรวจบัญชี LINE</h1><div>เซสชัน MY MMD QA นี้<b>${suffix}</b>เทียบกับ Modeling •••• 15a0<strong>${message}</strong></div><p>ตรวจเฉพาะบัญชีที่ใช้ในเบราว์เซอร์นี้ ไม่ได้ตรวจสิทธิ์สมาชิก</p><a style="border:1px solid #bc9967;border-radius:12px;text-align:center;margin:16px 0" href="/member/liff?kenji_switch=modeling">เปลี่ยนบัญชี LINE ↗</a><a href="/member/kenji?line-check=1">ตรวจอีกครั้ง ↻</a><a href="/member/kenji">← กลับไปหา Kenji</a></main></html>`,{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'X-Robots-Tag':'noindex, nofollow','Vary':'Cookie'}});
 if((r.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length!==1)return render(401,'กรุณายืนยัน LINE ใหม่');
 try{
  const account=await readKenjiAccount(r,e);
  if(!/^U[a-f0-9]{32}$/i.test(account?.subject||''))return render(401,'กรุณายืนยัน LINE ใหม่');
  const id=account.subject, tail=id.slice(-4).toLowerCase();
  if(!/^[a-f0-9]{64}$/.test(e.QA_MODELING_SUBJECT_SHA256||''))return render(503,'ตรวจค่าอ้างอิงไม่ได้');
  const matched=await subjectDigest(id)===e.QA_MODELING_SUBJECT_SHA256;
  if(matched!==(id===e.QA_LINE_SUBJECT)||(matched&&tail!=='15a0'))return render(503,'ค่าอ้างอิง QA ไม่สอดคล้องกัน');
  return render(200,matched?'ตรงกับบัญชี Modeling':'ไม่ตรงกับบัญชี Modeling','•••• '+tail);
 }catch{return render(503,'ยังตรวจสอบไม่ได้')}
}
export async function kenji(r,e){
 const u=new URL(r.url);
 if(u.origin===origin&&e.QA_ENABLED==='true'&&u.pathname===path&&r.method==='GET'&&u.search==='?line-check=1')return checkKenjiLine(r,e);
 const direct=u.pathname===path&&r.method==='GET'&&u.search==='?status=1';
 if(u.origin!==origin||e.QA_ENABLED!=='true'||(u.search&&!direct))return reply(404);
 let page=html;
 if(direct){
   const started=Date.now();
   let data=null;const ms={};
   try {
     const p=await profile(r,e,null,ms);
     if(!p.error && p.qaOnly===true && p.state==='active' && p.summary)data=p;
   }catch{}
   console.info('QA_KENJI_MS_377',{...ms,total:Date.now()-started});
   const payload=JSON.stringify(data).replaceAll('<',String.fromCharCode(92)+'u003c');
   page=html.replace('request().then(p=>',()=> 'Promise.resolve('+payload+').then(p=>');
 }
 if(u.pathname===path&&r.method==='GET')return new Response(page,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src https://cdn.prod.website-files.com https://cdn.jsdelivr.net data: blob:; style-src 'unsafe-inline'; font-src https://cdn.prod.website-files.com https://cdn.jsdelivr.net; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
 const chat=u.pathname===path+'/chat';
 if(chat?r.method!=='POST':u.pathname!==path+'/profile'||r.method!=='GET')return reply(405);
 if(r.headers.get('X-Kenji')!=='15'||(chat&&(r.headers.get('Origin')!==origin||r.headers.get('content-type')!=='application/json')))return reply(403);
 try{
  let readPremium,owner;
  let p=await profile(r,e,chat?fn=>{readPremium=fn}:null,null,a=>{owner=a});
  if(p.error)return reply(p.error);
  if(p.otherHome)return new Response(null,{status:204,headers});
  if(!chat)return reply(200,p);
  if(Number(r.headers.get('content-length'))>512)return reply(413);
  const body=await r.text();
  if(body.length>512)return reply(413);
  const o=JSON.parse(body);
  if(o?.topic==='booking-detail'&&Object.keys(o).sort().join()==='date,lang,part,topic')return await bookingDetail(r,e,owner,p,o);
  if(Object.keys(o).sort().join()!=='lang,occasion,topic'||!['th','en','zh'].includes(o.lang)||typeof o.topic!=='string'||!Object.hasOwn(topics,o.topic)||!['dinner','travel','sport','unspecified'].includes(o.occasion))return reply(400);
  if(['status','history','private'].includes(o.topic)){
    if(readPremium)p=await readPremium();
    if(p.error)return reply(p.error);
    if(p.qaOnly!==true||!p.summary)return reply(503);
    const cards=[];
    const answerText=await memberAnswer(r,e,owner,p,o.topic,o.lang,cards);
    return reply(200,{...p,answer:answerText,...(cards.length?{cards}:{})});
  }
  const out=await e.KENJI_LV15_AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast',{messages:[
    {role:'system',content:'You are Kenji, a discreet concierge. Respond in one short natural sentence only. Thai ends with ครับ. Never claim access, prices, availability or actions. No links, numbers or markdown.'},
    {role:'user',content:'Language: '+o.lang+'. '+topics[o.topic]+'. Occasion: '+o.occasion}
  ],max_tokens:150,temperature:0.25});
  const answer=out?.response?.trim();
  if(!answer||answer.length>500||/https?:|www\.|@|[<>]/i.test(answer))return reply(502);
  return reply(200,{...p,answer});
 }catch(err){return reply(err instanceof SyntaxError?400:503)}
}
