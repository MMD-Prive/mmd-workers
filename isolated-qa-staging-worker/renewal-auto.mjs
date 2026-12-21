import {renewalSkin} from '../member-pages-worker/src/direct-renewal-skin.js';
import {finalCallStatus} from '../shared/renewal-final-call.mjs';

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const route = '/member/liff?intent=renew&view=package';
const read = '/qa/renewal/current';
const headers = {'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const fail = (status,step='unavailable') => Response.json({ok:false,step},{status,headers});

function isRenewal(url) {
  if (!['/member/liff','/member/liff/'].includes(url.pathname)) return false;
  const direct=url.searchParams;
  const raw=direct.get('liff.state')||direct.get('liff_state')||'';
  const state=new URLSearchParams(raw.slice(raw.indexOf('?')+1));
  const values=key=>[...direct.getAll(key),...state.getAll(key)];
  return values('intent').includes('renew') && values('intent').every(v=>v==='renew')
    && !values('world').length && values('view').every(v=>v==='package')
    && !['next','return_to','campaign','t','enroll','pilot'].some(k=>values(k).length);
}

async function client(route, read) {
  const el=id=>document.getElementById(id);
  const status=el('status');
  const stop=message=>{status.textContent=message;el('retry').hidden=false;};
  el('retry').onclick=()=>location.replace(route);
  window.addEventListener('pageshow',event=>{if(event.persisted) location.replace(route);});
  const post=async(path,body)=>{
    const res=await fetch(path,{method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',
      headers:{'Content-Type':'application/json','Accept':'application/json','X-QA-Login-Request':crypto.randomUUID()},
      body:JSON.stringify(body)});
    if(!res.ok){
      const failure=await res.json().catch(()=>({}));
      const hint={
        session:'เซสชันหมดอายุ กรุณายืนยัน LINE อีกครั้ง',
        identity:'บัญชี LINE ไม่ตรงกับเซสชัน กรุณายืนยันอีกครั้ง',
        access:'บัญชีนี้ยังไม่ได้รับอนุญาตให้ดูแพ็กเกจทดสอบ',
        membership:'ยืนยัน LINE แล้ว แต่ยังอ่านแพ็กเกจและวันหมดอายุจากทะเบียนสมาชิกไม่ได้',
        unavailable:'ยังเชื่อมต่อระบบตรวจสอบสมาชิกไม่ได้'
      };
      if(path===read && Object.hasOwn(hint,failure.step)) throw Object.assign(new Error(),{hint:hint[failure.step]});
      return null;
    }
    const data=await res.json();
    return data.ok===true ? data : null;
  };
  try {
    await liff.init({liffId:'2012247942-w3oDpgpB'});
    if(!liff.isLoggedIn()) return liff.login({redirectUri:location.origin+route});
    const id_token=liff.getIDToken();
    if(!id_token || !await post('/member/api/liff/start',{id_token,liff_intent:'status'}))
      return stop('ยังยืนยันบัญชี LINE สำหรับการทดสอบไม่ได้ กรุณาใช้บัญชีที่ได้รับสิทธิ์');
    status.textContent='กำลังตรวจสอบแพ็กเกจของบัญชีนี้';
    const result=await post(read,{id_token});
    if(!result) return stop('ยังยืนยันแพ็กเกจของบัญชีนี้ไม่ได้ ระบบยังไม่ได้สร้างรายการชำระ');
    if(result.state==='not_linked'){
      status.textContent='ยังไม่พบสมาชิกที่เชื่อมกับ LINE นี้ในระบบทดสอบ ลองดูขั้นตอนด้วยข้อมูลจำลองได้โดยไม่ต้องเปลี่ยนบัญชี';
      el('retry').hidden=false;
      return;
    }
    el('tier').textContent=result.tier;
    el('expiry').textContent=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(result.expiresAt));
    el('membership').hidden=false;
    el('care').textContent='CARE BACK 1+1 ปี และ Premium +90 วัน · รอตรวจหลักฐานสิทธิ์';
    if(!result.example) return stop('พบสมาชิกแล้ว กรุณาตรวจสอบสิทธิ์ก่อนต่ออายุ');
    status.textContent='ตัวอย่างสำหรับทดสอบเท่านั้น ไม่มีการเรียกเก็บเงิน';
    el('price').textContent=new Intl.NumberFormat('th-TH').format(result.example)+' บาท';
    el('offer').hidden=false;
    el('slip').onclick=()=>{el('slip').disabled=true;el('track').hidden=false;el('progress').textContent='01 รับหลักฐานตัวอย่างแล้ว';};
    el('track').onclick=()=>{el('progress').textContent='02 กำลังตรวจสอบ · ตัวอย่าง';};
  } catch (error) {stop(error.hint || 'ตรวจสอบไม่สำเร็จ กรุณาลองอีกครั้ง');}
}

function preview(care){
  const el=id=>document.getElementById(id);
  function show(tier,price,bonus,after){
    el('tier').textContent=tier;
    el('price').textContent=price+' บาท';
    el('bonus').textContent=bonus;
    el('care').textContent=el('cases').selectedIndex===2 && care.onePlusOne==='check'
      ? 'เข้าเกณฑ์ตรวจสิทธิ์ 1+1 ปี · จำลอง'
      : el('cases').selectedIndex===3 && care.premium90==='eligible'
        ? 'เข้าเกณฑ์ +90 วัน · จำลอง ยังไม่บันทึกสิทธิ์' : '';
    el('slip').disabled=false;
    el('track').hidden=true;
    el('finish').hidden=true;
    el('result').hidden=true;
    el('after').textContent='';
    el('progress').textContent='';
    el('slip').onclick=()=>{
      el('slip').disabled=true;
      el('progress').textContent='01 รับหลักฐานแล้ว · จำลอง';
      el('track').hidden=false;
    };
    el('track').onclick=()=>{
      el('track').hidden=true;
      el('progress').textContent='02 กำลังตรวจสอบ · จำลอง';
      el('finish').hidden=false;
    };
    el('finish').onclick=()=>{
      el('finish').hidden=true;
      el('progress').textContent='03 ต่ออายุสำเร็จ · จำลอง';
      el('care').textContent='';
      el('after').textContent=after;
      el('result').hidden=false;
    };
  }
  const cases=[
    ['Standard','1,000','ต่ออายุ 1 ปี','31 ธ.ค. 2570'],
    ['Premium','2,500','ต่ออายุ 1 ปี','31 ธ.ค. 2570'],
    ['Premium','2,500','CARE BACK · 1+1 ปี','31 ธ.ค. 2571'],
    ['Premium','2,500','ต่ออายุ 1 ปี + 90 วัน','30 มี.ค. 2571']
  ];
  el('cases').onchange=()=>show(...cases[el('cases').selectedIndex]);
  el('cases').selectedIndex=0;
  el('cases').onchange();
}

// This historical example is local to the QA Worker. Never use a live subject or its payment here.
function samplePage(){
  const memberId='demo',paymentRef='demo-renewal';
  const care=finalCallStatus({memberId,onePlusOne:{signupDate:'2026-09-29',grantState:'absent'},
    premium90:{memberId,memberState:'premium',historyComplete:true,grantState:'absent',
      evidence:[{memberId,paymentRef,action:'renewal',tier:'premium',authoritative:true,disposition:'confirmed',
        provenPaidLowerBoundAt:'2026-12-12T10:00:00+07:00',earliestProvenConfirmedAt:'2026-12-12T11:00:00+07:00'}],
      entitlement:{id:'example',memberId,tier:'premium',uniqueCurrentTerm:true,revision:'example',expireAt:'2027-12-31T00:00:00+07:00'}}},
    memberId,Date.parse('2026-12-12T12:00:00+07:00'),paymentRef);
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ทดลองต่ออายุสมาชิก</title>
${renewalSkin(nonce,"DEMO")}<h1>ต่ออายุสมาชิก</h1>
<p>ข้อมูลจำลอง ไม่มีการเก็บเงินหรือเปลี่ยนสิทธิ์</p>
<label for="cases">เลือกกรณีทดสอบ</label><select id="cases"><option>Standard</option><option>Premium</option><option>CARE BACK 1+1 ปี</option><option>Premium +90 วัน</option></select>
<section><div>แพ็กเกจ<strong id="tier"></strong></div><div>หมดอายุเดิม<strong>31 ธ.ค. 2569</strong></div><div>ระยะเวลา<strong id="bonus"></strong></div><div>ยอดตัวอย่าง<strong id="price"></strong></div><div hidden id="result">หมดอายุใหม่<strong id="after"></strong></div></section>
<p id="care"></p><button id="slip">ส่งสลิปตัวอย่าง</button><p id="progress" role="status"></p><button id="track" hidden>ติดตามผลตัวอย่าง</button><button id="finish" hidden>จำลองการยืนยันยอดและบันทึกสิทธิ์</button>
<footer>SĪGIL · PRIVATE · SIMULATION ONLY</footer></div></main>
<script nonce="${nonce}">(${preview.toString()})(${JSON.stringify(care)})</script></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; img-src 'self' data:; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`}});
}

function page() {
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ต่ออายุสมาชิก · QA</title>${renewalSkin(nonce,"STAGING")}<h1>ต่ออายุสมาชิก</h1>
<p id="status" role="status">กำลังยืนยันบัญชี LINE</p>
<section id="membership" class="panel" hidden><div class="receipt-line">แพ็กเกจ <strong id="tier"></strong></div>
<div class="receipt-line">วันหมดอายุเดิม <strong id="expiry"></strong></div></section>
<p id="care"></p><section id="offer" class="panel" hidden><div class="receipt-line">ยอดตัวอย่าง <strong id="price"></strong></div>
<button id="slip">ส่งสลิปตัวอย่าง</button><p id="progress" role="status"></p><button hidden id="track">ติดตามผลตัวอย่าง</button></section>
<a id="sample" href="/qa/renewal/sample">ทดลองด้วยข้อมูลจำลอง</a><button id="retry" hidden>ตรวจสอบอีกครั้ง</button></div></main>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">(${client.toString()})(${JSON.stringify(route)},${JSON.stringify(read)})</script></html>`,{headers:{...headers,
    'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; img-src 'self' data:; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'self' 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`}});
}

export async function autoRenewal(r,env,{verifyLineToken,stageAccess,readSmallBody}) {
  const u=new URL(r.url);
  if(u.origin===origin && u.pathname==='/qa/renewal/sample'){
    if(env.QA_ENABLED!=='true') return fail(404);
    if(r.method!=='GET') return fail(405);
    return samplePage();
  }
  if(u.origin!==origin || (u.pathname!==read && !isRenewal(u))) return null;
  if(env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true'||env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||env.QA_LINE_CHANNEL_ID!=='2012247942') return fail(503);
  if(u.pathname!==read) return r.method==='GET'?page():fail(405);
  if(r.method!=='POST') return fail(405);
  if(u.search||r.headers.get('Origin')!==origin||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||'')) return fail(403);
  try {
    const body=JSON.parse(await readSmallBody(r,8192));
    if(typeof body?.id_token!=='string'||!body.id_token||Object.keys(body).length!==1) return fail(400);
    const {subject}=await verifyLineToken(body.id_token,env.QA_LINE_CHANNEL_ID);
    if(!subject) return fail(401,'session');
    const access=await stageAccess(r,env,true);
    if(access.status===401) return fail(401,'session');
    if(access.status===503) return fail(503);
    if(access.status!==200||!access.privateMember) return fail(403,'access');
    if(access.subject!==subject) return fail(403,'identity');
    // Read the same display-only projection as Home. No payment or entitlement authority.
    if(!access.premiumSubject) return fail(503,'membership');
    if(!env.QA_STANDARD_READER?.readRenewalView) return fail(503,'membership');
    const member=await env.QA_STANDARD_READER.readRenewalView(subject,access.premiumSubject);
    if(member?.state==='not_linked') return Response.json({ok:true,state:'not_linked'},{headers});
    if(!member) return fail(503,'membership');
    if(member.simulated || member.tier!==(access.standard?'Standard':'Premium') ||
       !['active','grace','expired'].includes(member.state)||!/^\d{4}-\d\d-\d\d$/.test(member.expiresAt)||
       new Date(member.expiresAt).toISOString().slice(0,10)!==member.expiresAt) return fail(503);
    const quote=member.renewalPreview;
    const sample=quote?.status==='ready' && quote.package_code===member.tier.toLowerCase() &&
      Number.isSafeInteger(quote.amount_thb) && quote.amount_thb>0 &&
      Number.isSafeInteger(quote.membership_years) && quote.membership_years>0 &&
      typeof quote.membership_start_at==='string' && Number.isFinite(Date.parse(quote.membership_start_at))
      ? quote : {status:'review_required'};
    return Response.json({ok:true,tier:member.tier,expiresAt:member.expiresAt,simulation:true,
      example:sample.status==='ready'?sample.amount_thb:null},{headers});
  } catch {return fail(503);}
}
