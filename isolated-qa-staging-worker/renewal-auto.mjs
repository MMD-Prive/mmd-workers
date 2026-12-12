import {resolveCanonicalRenewalOffer} from '../member-pages-worker/src/renewal-offer.js';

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
      const hint={
        session:'เซสชันหมดอายุ กรุณายืนยัน LINE อีกครั้ง',
        identity:'บัญชี LINE ไม่ตรงกับเซสชัน กรุณายืนยันอีกครั้ง',
        access:'บัญชีนี้ยังไม่ได้รับอนุญาตให้ดูแพ็กเกจทดสอบ',
        membership:'ยืนยัน LINE แล้ว แต่ยังอ่านแพ็กเกจและวันหมดอายุจากทะเบียนสมาชิกไม่ได้',
        unavailable:'ยังเชื่อมต่อระบบตรวจสอบสมาชิกไม่ได้'
      };
      if(path===read && /^check_[a-z0-9_]+$/.test(failure.step)) throw Object.assign(new Error(),{hint:hint.membership+' · QA '+failure.step.slice(6)});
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
    el('tier').textContent=result.tier;
    el('expiry').textContent=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(result.expiresAt));
    el('membership').hidden=false;
    if(!result.example) return stop('พบสมาชิกแล้ว กรุณาตรวจสอบสิทธิ์ก่อนต่ออายุ');
    status.textContent='ตัวอย่างสำหรับทดสอบเท่านั้น ไม่มีการเรียกเก็บเงิน';
    el('price').textContent=new Intl.NumberFormat('th-TH').format(result.example)+' บาท';
    el('offer').hidden=false;
    el('slip').onclick=()=>{el('slip').disabled=true;el('track').hidden=false;el('progress').textContent='01 รับหลักฐานตัวอย่างแล้ว';};
    el('track').onclick=()=>{el('progress').textContent='02 กำลังตรวจสอบ · ตัวอย่าง';};
  } catch (error) {stop(error.hint || 'ตรวจสอบไม่สำเร็จ กรุณาลองอีกครั้ง');}
}

function page() {
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ต่ออายุสมาชิก · QA</title><link rel="stylesheet" href="/liff-payment/member.css">
<style nonce="${nonce}">body{font-family:system-ui,sans-serif;background:#121415;color:#f6ebda}main{max-width:30rem;margin:auto;padding:8vh 5vw}small{letter-spacing:.18em;color:#cdb48a}button{border:0;border-radius:16px;background:#d1b98f;color:#171717;width:100%;font-weight:600;padding:14px}.panel{border:0;border-radius:22px;background:#202324;padding:18px;margin:16px 0}p{line-height:1.65}strong{color:#f6e0b7}</style>
<main data-mmd-app="2027"><small>RENEWAL · STAGING</small><h1>ต่ออายุสมาชิก</h1>
<p id="status" role="status">กำลังยืนยันบัญชี LINE</p>
<section id="membership" class="panel" hidden><div class="receipt-line">แพ็กเกจ <strong id="tier"></strong></div>
<div class="receipt-line">วันหมดอายุเดิม <strong id="expiry"></strong></div></section>
<section id="offer" class="panel" hidden><div class="receipt-line">ยอดตัวอย่าง <strong id="price"></strong></div>
<button id="slip">ส่งสลิปตัวอย่าง</button><p id="progress" role="status"></p><button hidden id="track">ติดตามผลตัวอย่าง</button></section>
<button id="retry" hidden>ตรวจสอบอีกครั้ง</button></main>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">(${client.toString()})(${JSON.stringify(route)},${JSON.stringify(read)})</script></html>`,{headers:{...headers,
    'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'self' 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`}});
}

export async function autoRenewal(r,env,{verifyLineToken,stageAccess,readSmallBody,skin}) {
  const u=new URL(r.url);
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
    const response=await skin(new Request(origin+'/qa/next-lv/membership',{headers:{Cookie:r.headers.get('Cookie')||''}}),env);
    if(!response?.ok) {
      if(response?.status!==503 || !access.premiumSubject) return fail(503,'membership');
      const reason=await env.QA_STANDARD_READER.renewalReadStatus(subject,access.premiumSubject);
      const known=['binding_invalid','identity_overlap','no_line_match','duplicate_line_match','line_mismatch','member_test_only','missing_member_id','synthetic_member_id','member_mismatch','member_unverified','member_restricted','no_linked_terms','invalid_links','term_owner_conflict','term_restricted','qa_payment_conflict','simulated_term','invalid_term_date','incomplete_links','temporary_only','no_private_terms','unresolved_terms','term_unverified','ambiguous_terms','no_current_term','tier_mismatch','verified_qa_excluded','verified'];
      if(known.includes(reason)) return fail(503,'check_'+reason);
      return fail(503,/^(members|terms)_(missing_config|timeout|provider_(401|403|404|422|429|5xx)|malformed_response|network_failure|unavailable)$/.test(reason)?'check_'+reason:'membership');
    }
    const {member}=await response.json();
    if(!member || member.simulated || member.tier!==(access.standard?'Standard':'Premium') ||
       !['active','grace','expired'].includes(member.state)||!/^\d{4}-\d\d-\d\d$/.test(member.expiresAt)||
       new Date(member.expiresAt).toISOString().slice(0,10)!==member.expiresAt) return fail(503);
    const sample=await resolveCanonicalRenewalOffer({}, {liff_intent:'renew',member_exists:true,line_user_id:subject,
      member_profile:{tier:member.tier,membership_status:member.state,membership_expires_at:member.expiresAt}});
    return Response.json({ok:true,tier:member.tier,expiresAt:member.expiresAt,simulation:true,
      example:sample.status==='ready'?sample.amount_thb:null},{headers});
  } catch {return fail(503);}
}
