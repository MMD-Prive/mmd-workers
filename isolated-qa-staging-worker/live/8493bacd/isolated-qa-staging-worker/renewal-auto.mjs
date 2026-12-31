import {readStandardReceipt} from '../qa-standard-receipt.mjs';
import {qaCustomerLinks,subjectDigest} from '../private-handoff/customer-identity.mjs';
import {readQaDirectory} from '../staging-access.mjs';
import {loadQaReceiptBytes,verifyLinkedQaReceipt} from '../qa-linked-receipt.mjs';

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
    && !values('next').length && !values('return_to').length;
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
      if(path==='/member/api/liff/start' && res.status===403 && failure.reason==='token_expired'){
        const retry=el('retry');
        retry.textContent='ยืนยัน LINE ผ่าน Home QA';
        retry.onclick=()=>location.assign('/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry');
        throw Object.assign(new Error(),{hint:'การยืนยัน LINE หมดอายุแล้ว กรุณายืนยันผ่าน Home QA แล้วเปิดลิงก์ต่ออายุอีกครั้ง'});
      }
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
    if(!result) return stop('รอตรวจสอบยอด · ยังยืนยันแพ็กเกจของบัญชีนี้ไม่ได้ ระบบยังไม่ได้สร้างรายการชำระ');
    if(result.state==='not_linked'){
      status.textContent='รอตรวจสอบยอด · ยังไม่พบสมาชิกที่เชื่อมกับ LINE นี้ในระบบทดสอบ ลองดูขั้นตอนด้วยข้อมูลจำลองได้โดยไม่ต้องเปลี่ยนบัญชี';
      el('retry').hidden=false;
      return;
    }
    el('tier').textContent=result.tier;
    el('expiry').textContent=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(result.expiresAt));
    el('membership').hidden=false;
    if(result.qaOnly===true){
      el('tier').textContent='Standard · บัตรทดสอบ QA';
      return stop('รอตรวจสอบยอด · พบบัตรทดสอบเดียวกับหน้า Home แต่ยังไม่พบทะเบียนสมาชิกจริงที่เชื่อมกับ LINE นี้');
    }
    if(!result.example) return stop('รอตรวจสอบยอด');
    status.textContent='ตัวอย่างสำหรับทดสอบเท่านั้น ไม่มีการเรียกเก็บเงิน';
    el('price').textContent=new Intl.NumberFormat('th-TH').format(result.example)+' บาท';
    el('offer').hidden=false;
    el('slip').onclick=()=>{el('slip').disabled=true;el('track').hidden=false;el('progress').textContent='01 รับหลักฐานตัวอย่างแล้ว';};
    el('track').onclick=()=>{el('progress').textContent='02 กำลังตรวจสอบ · ตัวอย่าง';};
  } catch (error) {stop(error.hint || 'ตรวจสอบไม่สำเร็จ กรุณาลองอีกครั้ง');}
}

function preview(){
  const el=id=>document.getElementById(id);
  function show(tier,price,bonus,after){
    el('tier').textContent=tier;
    el('price').textContent=price+' บาท';
    el('bonus').textContent=bonus;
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

function renewalSkin(nonce,mode){
  return `<style nonce="${nonce}">
:root{color-scheme:dark;--surface:#181c1e;--text:#f3f0e8;--soft:#c6b8a3;--accent:#c9b38b;--outline:#4b4640;--button-text:#171b1d}
*{box-sizing:border-box}body{margin:0;background:#090b0c;color:var(--text);font:16px/1.55 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}main{max-width:390px;min-height:100dvh;margin:auto;background:linear-gradient(180deg,#212526,#0b0e10 52%)}
header{display:flex;align-items:center;justify-content:space-between;min-height:52px;padding:0 5%;background:#101314;color:var(--accent);font-size:10px;letter-spacing:.14em;font-weight:700}header img{width:115px;height:auto;display:block}
.hero{position:relative;isolation:isolate;background:#151719;aspect-ratio:2.23;overflow:hidden;color:#f4e3c7;display:flex;align-items:end;padding:0 5% 8%}
.cover,.veil,.curve{position:absolute;inset:0;width:100%;height:100%;z-index:-2}.cover{object-fit:cover;object-position:60% 18%}.veil{z-index:-1;background:linear-gradient(90deg,#0b0e10f0,#0b0e1099 35%,transparent 70%)}.curve{z-index:0;pointer-events:none}
.hero small{display:block;letter-spacing:.14em;font-size:10px;font-weight:700}.hero b{font:500 clamp(30px,9vw,40px)/1.25 Georgia,serif}
.body{padding:14px 5% max(24px,env(safe-area-inset-bottom))}h1{font-size:clamp(23px,6.4vw,27px);line-height:1.4;margin:0 0 5px}p{color:var(--soft);margin:0 0 14px;font-size:15px}
label{display:block;font-size:14px;margin-bottom:5px}select,button,a{font:inherit;width:100%;min-height:48px;border-radius:13px;display:block;cursor:pointer}
select{background:#232729;color:var(--text);padding:8px 12px;border:1px solid var(--accent);font-weight:600}
section{border-radius:18px;background:var(--surface);border:1px solid var(--outline);margin:14px 0;padding:5px 15px}
section>div{display:flex;justify-content:space-between;gap:10px;align-items:center;color:var(--soft);font-size:15px;padding:9px 0}
section>div+div{border-top:1px solid #353635}strong{text-align:right;color:var(--text);font-size:16px}#price{font-size:21px;color:#edd6ad}#after{color:#edd6ad}
button,a{margin-top:10px;padding:12px 8px;border:0;text-decoration:none;text-align:center;background:var(--accent);color:var(--button-text);font-weight:700;transition:background .15s ease}
button:active,a:active{background:#e7d3b3}button:disabled{display:none}#retry{background:transparent;color:var(--accent);border:1px solid var(--outline)}
:focus-visible{outline:3px solid #f4e3c7;outline-offset:3px}#progress{color:#f4e3c7;text-align:center;background:#222627;padding:12px;border-radius:12px;margin:12px 0}#progress:empty,[hidden]{display:none!important}
footer{text-align:center;font-size:12px;color:var(--soft);padding-top:16px;letter-spacing:.1em}
@media(max-width:355px){section{padding:4px 10px}section>div{font-size:14px}strong{font-size:15px}.hero small{font-size:9px}}
@media(prefers-reduced-motion:reduce){*{transition:none}}
</style><main data-mmd-app="2027"><header><img src="/liff-payment/sigil.svg" alt="SĪGIL"><span>RENEWAL · ${mode}</span></header>
<div class="hero"><img class="cover" src="/liff-payment/sigil-hero.webp" alt=""><div class="veil"></div>
<div><small>PRIVATE MEMBERSHIP</small><b>Renewal</b></div>
<svg class="curve" aria-hidden="true" viewBox="0 0 390 175" preserveAspectRatio="none"><path fill="#a48b62" opacity=".55" d="M0 175Q120 175 390 132V175Z"/><path fill="#16191a" d="M0 173Q192 174 390 150V175H0Z"/><path fill="none" stroke="#dbc299" stroke-width=".85" d="M0 173Q192 171 390 139"/></svg></div><div class="body">`;
}

function samplePage(){
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ทดลองต่ออายุสมาชิก</title>
${renewalSkin(nonce,"DEMO")}<h1>ต่ออายุสมาชิก</h1>
<p>ข้อมูลจำลอง ไม่มีการเก็บเงินหรือเปลี่ยนสิทธิ์</p>
<label for="cases">เลือกกรณีทดสอบ</label><select id="cases"><option>Standard</option><option>Premium</option><option>CARE BACK 1+1 ปี</option><option>Premium +90 วัน</option></select>
<section><div>แพ็กเกจ<strong id="tier"></strong></div><div>หมดอายุเดิม<strong>31 ธ.ค. 2569</strong></div><div>ระยะเวลา<strong id="bonus"></strong></div><div>ยอดตัวอย่าง<strong id="price"></strong></div><div hidden id="result">หมดอายุใหม่<strong id="after"></strong></div></section>
<button id="slip">ส่งสลิปตัวอย่าง</button><p id="progress" role="status"></p><button id="track" hidden>ติดตามผลตัวอย่าง</button><button id="finish" hidden>จำลองการยืนยันยอดและบันทึกสิทธิ์</button>
<footer>SĪGIL · PRIVATE · SIMULATION ONLY</footer></div></main>
<script nonce="${nonce}">(${preview.toString()})()</script></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; img-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`}});
}

function page() {
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ต่ออายุสมาชิก · QA</title>${renewalSkin(nonce,"STAGING")}<h1>ต่ออายุสมาชิก</h1>
<p id="status" role="status">กำลังยืนยันบัญชี LINE</p>
<section id="membership" class="panel" hidden><div class="receipt-line">แพ็กเกจ <strong id="tier"></strong></div>
<div class="receipt-line">วันหมดอายุเดิม <strong id="expiry"></strong></div></section>
<section id="offer" class="panel" hidden><div class="receipt-line">ยอดตัวอย่าง <strong id="price"></strong></div>
<button id="slip">ส่งสลิปตัวอย่าง</button><p id="progress" role="status"></p><button hidden id="track">ติดตามผลตัวอย่าง</button></section>
<a id="sample" href="/qa/renewal/sample">ทดลองด้วยข้อมูลจำลอง</a><button id="retry" hidden>ตรวจสอบอีกครั้ง</button></div></main>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">(${client.toString()})(${JSON.stringify(route)},${JSON.stringify(read)})</script></html>`,{headers:{...headers,
    'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; img-src 'self'; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'self' 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`}});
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
    const displayRead=['rc22','rc22-renew'].includes(r.headers.get('X-Kenji-View'));
    const access=await stageAccess(r,env,true,null,null,false,{rc22Read:displayRead});
    if(access.status===401) return fail(401,'session');
    if(access.status===503) return fail(503,displayRead && access.step==='member-read'?'qa_directory':'unavailable');
    if(access.status!==200||!access.privateMember) return fail(403,'access');
    if(access.subject!==subject) return fail(403,'identity');
    // Read the same display-only projection as Home. No payment or entitlement authority.
    if(!access.premiumSubject) return fail(503,'membership');


    if(r.headers.get('X-Kenji-View')==='rc22-care-preview'){
      const example=(function careExample(access,subject,primary,now){
  if(access.status!==200 || access.privateMember!==true || !subject ||
     access.subject!==subject || !access.accountKey || !access.qaDirectoryRecord ||
     !primary || !access.premiumSubject || primary===access.premiumSubject ||
     !Number.isFinite(now) || now>=Date.parse('2027-01-01T00:00:00+07:00'))return null;
  const standard=subject===primary && access.standard===true;
  const premium=subject===access.premiumSubject && access.standard===undefined;
  if(!standard && !premium)return null;
  return {ok:true,simulation:true,payment_available:false,production_write:false,
    scenario:'eligible_unused',tier:standard?'Standard':'Premium',
    amount:standard?1000:2500,threshold:standard?10000:20000,
    extraYears:standard?0:1,days:standard?180:90};
})(access,subject,env.QA_LINE_SUBJECT,Date.now());
      return example?Response.json(example,{headers}):fail(403,'access');
    }
    const renewal22=r.headers.get('X-Kenji-View')==='rc22-renew';
    const rc22=renewal22||r.headers.get('X-Kenji-View')==='rc22';
    if(rc22 && !renewal22 && access.standard && subject!==access.premiumSubject)
      return Response.json({ok:true,simulation:true,route:'standard-qa'},{headers});
    if(rc22 && !(access.standard===true ? renewal22 && subject!==access.premiumSubject : subject===access.premiumSubject))return fail(403,'identity');
    // MY STATUS and renewal inquiry are display-only. The pinned Premium QA member uses
    // the isolated registry. A verified term alone never authorizes a renewal offer.
    if(rc22 && access.standard===undefined && subject===access.premiumSubject){
      if(!access.accountKey || !access.qaDirectoryRecord) return fail(403,'access');
      let m;
      try { m=await env.QA_STANDARD_READER.isolatedStatus(subject,access.premiumSubject,renewal22?'premium-inquiry':'premium-display'); }
      catch { return fail(503,'qa_reader'); }
      if(!m || m.payment_enabled!==false || m.tier!=='Premium' || m.state!=='active' ||
        typeof m.expiresAt!=='string' || !/^\d{4}-\d\d-\d\d$/.test(m.expiresAt) ||
        new Date(m.expiresAt).toISOString().slice(0,10)!==m.expiresAt ||
        m.expiresAt<new Date(Date.now()+25200000).toISOString().slice(0,10))return fail(503,'qa_reader');
      return Response.json({ok:true,simulation:true,tier:m.tier,state:m.state,
        expiresAt:m.expiresAt,...(renewal22?inquiryResponse(m.assessment):{offer:null}),payment_available:false},{headers});
    }
    const member=await env.QA_STANDARD_READER.readRenewalView(subject,access.premiumSubject);
    if(!rc22 && member?.state==='not_linked' && Object.keys(member).length===1){
      const term=await homeTerm(env,access,subject,{readStandardReceipt,qaCustomerLinks,subjectDigest,
        readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt});
      if(term)return Response.json(term,{headers});
    }
    if(member?.state==='not_linked') return Response.json({ok:true,state:'not_linked'},{headers});
    if(!member) return fail(503,'membership');
    if(rc22 && !access.standard && isReview(member))return Response.json({
      ok:true,simulation:true,tier:'Premium',state:'expired',expiresAt:null,
      reviewRequired:true,offer:null,payment_available:false
    },{headers});
    if(member.simulated || member.tier!==(access.standard?'Standard':'Premium') ||
       !['active','grace','expired'].includes(member.state)||!/^\d{4}-\d\d-\d\d$/.test(member.expiresAt)||
       new Date(member.expiresAt).toISOString().slice(0,10)!==member.expiresAt) return fail(503);
    const quote=member.renewalPreview;
    const sample=quote?.status==='ready' && quote.package_code===member.tier.toLowerCase() &&
      Number.isSafeInteger(quote.amount_thb) && quote.amount_thb>0 &&
      Number.isSafeInteger(quote.membership_years) && quote.membership_years>0 &&
      typeof quote.membership_start_at==='string' && Number.isFinite(Date.parse(quote.membership_start_at))
      ? quote : {status:'review_required'};
    if(rc22){
      const offer=sample.status==='ready' && sample.membership_years===1 && (sample.package_code==='premium' ? sample.amount_thb===2500 : renewal22 && sample.package_code==='standard' && sample.amount_thb===1000) ?
        {amount_thb:sample.amount_thb,membership_years:sample.membership_years,renewal_starts_at:sample.membership_start_at,...(renewal22 && Date.now()<Date.parse('2027-01-01T00:00:00+07:00') ? {promotion_label:sample.package_code==='standard'?'ยอดใช้บริการ 10,000 บาทขึ้นไปใน 365 วัน · รับเพิ่ม 180 วันตามเงื่อนไข · ถึง 31 ธ.ค. 2569 เวลา 23:59 น.':'ยอดใช้บริการ 20,000 บาทขึ้นไปใน 365 วัน · เพิ่ม 90 วันหากยังไม่เคยรับโบนัสนี้ และเพิ่ม 1 ปีหากยังไม่เคยรับ CARE BACK · รอตรวจประวัติสิทธิ์ · ถึง 31 ธ.ค. 2569 เวลา 23:59 น.'}:{})}:null;
      return Response.json({ok:true,simulation:true,tier:member.tier,state:member.state,expiresAt:member.expiresAt,offer},{headers});
    }
    return Response.json({ok:true,tier:member.tier,expiresAt:member.expiresAt,simulation:true,
      example:sample.status==='ready'?sample.amount_thb:null},{headers});
  } catch {return fail(503);}
}

function isReview(m) {
  return m?.tier==='Premium' && m.state==='expired' && m.reviewRequired===true &&
    m.expiresAt===null && !m.simulated && m.offer==null && m.amount_thb==null;
}

async function homeTerm(env,access,subject,readers){
  if(env.QA_ENABLED!=='true'||access.status!==200||access.privateMember!==true||
     access.standard!==true||access.subject!==subject||subject!==env.QA_LINE_SUBJECT||
     !access.premiumSubject||access.premiumSubject===subject||!access.accountKey)return null;
  try {
    const {subjectDigest,readStandardReceipt}=readers;
    if(access.accountKey!==await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject)))return null;
    const receipt=await readStandardReceipt(env,subject,readers);
    if(receipt?.qaOnly!==true||receipt.source!=='isolated_qa_receipt'||receipt.state!=='active'||
       receipt.tier!=='Standard'||!/^\d{4}-\d\d-\d\d$/.test(receipt.expiresAt)||
       new Date(receipt.expiresAt).toISOString().slice(0,10)!==receipt.expiresAt)return null;
    return {ok:true,simulation:true,qaOnly:true,source:'isolated_qa_receipt',tier:'Standard',
      expiresAt:receipt.expiresAt,example:null,payment_available:false};
  }catch{return null;}
}

function inquiryResponse(q) {
  const pending = {assessment:'pending_verification',offer:null};
  if (q?.state==='below_threshold'||q?.state==='pending_refresh') return {assessment:q.state,offer:null};
  if (q?.state!=='eligible'||q.amount_thb!==2500||q.membership_years!==1||
      typeof q.renewal_starts_at!=='string'||!Number.isFinite(Date.parse(q.renewal_starts_at))||
      new Date(q.renewal_starts_at).toISOString()!==q.renewal_starts_at) return pending;
  return {assessment:'eligible',offer:{amount_thb:q.amount_thb,membership_years:q.membership_years,renewal_starts_at:q.renewal_starts_at}};
}
