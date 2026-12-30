import {ownerReview,pilotConfigured} from './renewal-final-call.js';
import {renewalSkin} from './direct-renewal-skin.js';
import {readMemberAppSession} from './member-app-api.js';
import {handleLiffRenewalCard} from './liff-renewal-card.js';
import {withLiffRenewalEligibility} from './liff-renewal-eligibility.js';
import {readCanonicalMemberProfile} from './my-mmd-canonical-entitlement-bridge.js';
import {RENEWAL_VERIFIED_SESSION} from './renewal-session-context.js';

const origin='https://mmdbkk.com';
const root='/member/api/liff/renewal/';
const denied=status=>Response.json({ok:false},{status,headers:{'cache-control':'private, no-store'}});

function renewalEntry(url){
  const params=url.searchParams;
  const raw=params.get('liff.state')||params.get('liff_state')||'';
  const nested=new URLSearchParams(raw.slice(raw.indexOf('?')+1));
  const all=k=>[...params.getAll(k),...nested.getAll(k)];
  return all('intent').includes('renew') && all('intent').every(v=>v==='renew')
    && all('view').every(v=>v==='package') && all('world').every(v=>v==='private')
    && ['next','return_to','campaign','t','enroll'].every(k=>!all(k).length);
}

// The signed LINE session is a snapshot. A new renewal, block or tier
// change can land elsewhere while the customer is reviewing this quote.
async function currentRenewalSession(request,env){
  const session=await readMemberAppSession(request,env);
  if(!session?.memberExists || !session.memberId || session.readGraceOnly)return null;
  const saved=session.memberProfile;
  const tier=String(saved?.tier||'').toLowerCase();
  if(!['standard','premium'].includes(tier) || !['active','grace','expired'].includes(saved.membership_status))return null;
  const current=await readCanonicalMemberProfile(env,session.lineUserId);
  if(current?.memberId!==session.memberId || !current.profile)return null;
  const {profile,entitlementSnapshot:snapshot}=current;
  const member=profile.customer_360?.member??profile;
  for(const source of [profile,member]){
    if((source.member_id!=null && source.member_id!==session.memberId) ||
      (source.tier!=null && String(source.tier).toLowerCase()!==tier) ||
      (source.membership_status!=null && source.membership_status!==saved.membership_status) ||
      (source.membership_expires_at!=null && source.membership_expires_at!==saved.membership_expires_at))return null;
  }
  if(!member.tier || !member.membership_status || !member.membership_expires_at ||
    snapshot?.schema_version!=='my_mmd_entitlement_resolver_v1' || snapshot.source_status!=='verified' ||
    snapshot.member_blocked!==false || snapshot.fail_closed!==true || snapshot.fast_trust?.active ||
    !Array.isArray(snapshot.entitlements))return null;

  // Prefer the exact instant that settlement will extend. A display date
  // alone loses hours at the 90-day and local calendar boundaries.
  const terms=[];
  for(const item of snapshot.entitlements){
    if(!item || ['blocked','revoked'].includes(item.lifecycle) ||
      ['vip','svip','black_card'].includes(item.capability))return null;
    if(!['private_standard','private_premium'].includes(item.capability))continue;
    if(item.capability!=='private_'+tier){
      if(item.lifecycle!=='expired')return null;
      continue;
    }
    if(!String(item.package_code||'').toLowerCase().includes(tier))return null;
    const expiry=Date.parse(item.expire_at);
    if(!Number.isFinite(expiry) || !['active','expiring_soon','grace','expired','pending'].includes(item.lifecycle))return null;
    terms.push(expiry);
  }
  const end=Math.max(...terms);
  if(!Number.isFinite(end) || terms.filter(value=>value===end).length!==1)return null;
  const date=member.membership_expires_at;
  if(/^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(end+7*3600000).toISOString().slice(0,10)!==date
    : Date.parse(date)!==end)return null;
  return {...session,verifiedRenewalExpiry:new Date(end).toISOString()};
}

export async function directRenewal(request,env){
  const url=new URL(request.url);
  const directRequest=[root+'offer',root+'purchase'].includes(url.pathname) &&
    request.headers.get('X-MMD-Renewal-View')==='direct-v1';
  const configured=url.origin===origin && env.LIFF_RENEWAL_CARD_ENABLED==='true' &&
    env.LINE_LIFF_ID==='2010862595-yT4DCEMc';
  const enabled=configured && env.LIFF_RENEWAL_OWNER_PREVIEW!=='true' && env.LIFF_DIRECT_RENEWAL_ENABLED==='true';
  // A page opened before rollback must never submit to the legacy handler.
  if(directRequest && !enabled)return denied(409);
  if(!configured)return null;
  if(url.pathname===root+'owner-review')return ownerReview(request,env);
  const nested=url.searchParams.get('liff.state')||url.searchParams.get('liff_state')||'';
  const tags=[...url.searchParams.getAll('pilot'),...new URLSearchParams(nested.slice(nested.indexOf('?')+1)).getAll('pilot')];
  if(tags.includes('final-call') && /^\/member\/liff\/?$/.test(url.pathname) && renewalEntry(url)){
    if(!tags.every(t=>t==='final-call') || !pilotConfigured(env) || request.method!=='GET')return denied(404);
    return render(true);
  }
  if(!enabled)return null;
  if(request.method==='GET' && /^\/member\/liff\/?$/.test(url.pathname) && renewalEntry(url))return render();
  if(!directRequest)return null;
  const buy=url.pathname===root+'purchase';
  if(url.search || request.method!==(buy?'POST':'GET'))return denied(400);
  if(request.headers.get('sec-fetch-site')==='cross-site'||(buy && (request.headers.get('origin')!==origin ||
      !/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))))return denied(403);
  if(!env.PAYMENTS_WORKER?.fetch || !env.LIFF_SESSION_SECRET || env.LIFF_SESSION_SECRET.length<32)return denied(503);
  const current=await currentRenewalSession(request,env);
  if(!current)return denied(409);
  return withLiffRenewalEligibility(request,env,async session=>{
    if(!session?.memberExists||!session.memberId||session.readGraceOnly)return denied(403);
    return handleLiffRenewalCard(request,{...env,[RENEWAL_VERIFIED_SESSION]:session});
  },{readSession:async()=>current});
}

export async function renewalClient(pilot=false){
  const el=id=>document.getElementById(id);
  const status=el('status'), pay=el('pay');
  const stop=message=>{
    status.textContent=message;
    pay.hidden=true;
    el('quote').hidden=true;
    el('retry').hidden=false;
  };
  const review='ข้อมูลสมาชิกหรือรายการต่ออายุอาจเปลี่ยนไป กรุณาตรวจสอบอีกครั้งก่อนชำระเงิน';
  const day=value=>new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(value));
  const call=async(path,body,quote)=>{
    const response=await fetch('/member/api/liff/'+path,{
      method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{accept:'application/json',...(body?{'content-type':'application/json'}:{}),
        ...(path.startsWith('renewal/')?{'X-MMD-Renewal-View':'direct-v1'}:{}),
        ...(quote?{'X-MMD-Renewal-Quote':quote}:{})},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)
    });
    if(response.status===409 && path.startsWith('renewal/'))throw new Error('review');
    if(!response.ok)throw new Error('unavailable');
    const data=await response.json();
    if(data.ok!==true)throw new Error('invalid');
    return data;
  };
  const route='/member/liff?intent=renew&view=package'+(pilot?'&pilot=final-call':'');
  el('retry').onclick=()=>location.replace(route);
  window.addEventListener('pageshow',e=>{if(e.persisted)location.replace(route)});
  try {
    await liff.init({liffId:'2010862595-yT4DCEMc'});
    if(!liff.isLoggedIn())return liff.login({redirectUri:location.origin+route});
    const id_token=liff.getIDToken();
    if(!id_token)return stop('กรุณายืนยันบัญชี LINE อีกครั้ง');
    const start=await call('start',{id_token,liff_intent:'renew'});
    if(!start.data?.member_resolved || start.data.identity_state!=='existing_member')
      return stop('ไม่พบสมาชิกที่เชื่อมกับบัญชี LINE นี้ กรุณาตรวจสอบกับผู้ดูแลก่อนชำระเงิน');
    if(pilot){
      const review=await call('renewal/owner-review');
      if(review.status!=='preview'||review.payment_available!==false)return stop('ต้องตรวจสอบสถานะสมาชิกก่อนต่ออายุ');
      const labels={applied:'ได้รับแล้ว',review:'รอตรวจ',check:'เข้าเกณฑ์ตรวจสิทธิ์',outside:'ไม่เข้าเกณฑ์',closed:'ปิดตรวจสิทธิ์แล้ว',eligible:'เข้าเกณฑ์ รอบันทึกสิทธิ์'};
      el('tier').textContent=review.package_label;
      el('expiry').textContent=day(review.current_expires_at);
      el('term').textContent=review.membership_years+' ปี';
      el('price').textContent=new Intl.NumberFormat('th-TH').format(review.amount_thb)+' บาท';
      el('one').textContent=labels[review.care.onePlusOne]||labels.review;
      el('ninety').textContent=labels[review.care.premium90]||labels.review;
      if(review.care.premium90==='applied' && review.care.membershipExpiresAt)
        el('ninety').textContent+=' · หมดอายุใหม่ '+day(review.care.membershipExpiresAt);
      const facts=review.facts;
      if(facts && review.care.onePlusOne==='review'){
        if(facts.extended) el('one').textContent='พบประวัติเพิ่ม 12 เดือน · รอตรวจประเภทสิทธิ์';
        else if(facts.joinedBefore===true) el('one').textContent='สมัครก่อนกำหนด · รอตรวจประวัติรับสิทธิ์';
        else if(facts.joinedBefore===false) el('one').textContent='วันที่สมัครไม่เข้าเกณฑ์';
      }
      if(facts && review.care.premium90==='review'){
        if(facts.payment==='session_review') el('ninety').textContent='รอตรวจการเชื่อมสลิปกับรายการ LINE';
        if(facts.payment==='verified_payment') el('ninety').textContent='ยืนยันยอดแล้ว · รอตรวจประวัติโบนัส';
      }
      status.textContent='ตรวจสอบสิทธิ์เท่านั้น ยังไม่มีการเรียกเก็บเงิน';
      el('quote').hidden=false;
      return;
    }
    const q=await call('renewal/offer');
    if(q.status==='pending_verification')return stop('รอตรวจสอบยอดใช้บริการ 365 วันล่าสุด จึงยังไม่แสดงราคาครับ');
    if(q.status==='signup_terms'&&Number.isSafeInteger(q.applicable_price_thb))return stop('ยอดใช้บริการยังไม่ถึงเกณฑ์ราคาต่ออายุ ใช้ราคาสมัครใหม่ '+new Intl.NumberFormat('th-TH').format(q.applicable_price_thb)+' บาท กรุณาติดต่อในแชต LINE ก่อนชำระครับ');
    if(q.schema!=='mmd_liff_renewal_offer_v1'||q.status!=='ready'||q.payment_available!==true||
      !['standard','premium'].includes(q.package_code)||!Number.isSafeInteger(q.amount_thb)||q.amount_thb<=0||
      ![q.current_expires_at,q.new_expires_at].every(v=>typeof v==='string'&&Number.isFinite(Date.parse(v)))||
      !q.quote_key || !q.membership_years)return stop('ต้องตรวจสอบสิทธิ์ก่อนต่ออายุ ยังไม่มีรายการให้ชำระ');
    el('tier').textContent=q.package_label;
    el('expiry').textContent=day(q.current_expires_at);
    el('term').textContent=q.membership_years+' ปี';
    el('bonus').textContent=q.promotion_label||'';
    el('bonus').hidden=!q.promotion_label;
    el('after').textContent=day(q.new_expires_at);
    el('price').textContent=new Intl.NumberFormat('th-TH').format(q.amount_thb)+' บาท';
    status.textContent='ตรวจสอบแพ็กเกจและยอดก่อนชำระเงิน';
    el('quote').hidden=false;
    pay.hidden=false;
    let busy=false;
    pay.onclick=async()=>{
      if(busy)return;
      busy=true; pay.disabled=true;
      status.textContent='กำลังเปิดหน้าชำระเงิน';
      try {
        const p=await call('renewal/purchase',{package_code:q.package_code},q.quote_key);
        const u=new URL(p.customer_payment_url);
        if(p.schema!=='mmd_liff_renewal_purchase_v1'||p.package?.package_code!==q.package_code||
          p.package.amount_thb!==q.amount_thb||!p.payment_ref||p.entitlement_granted!==false||
          p.official_verification_required!==true||u.origin!=='https://mmdbkk.com'||u.username||u.password||
          u.pathname!=='/pay/checkout'||u.hash||[...u.searchParams].length!==1||!u.searchParams.get('t'))throw new Error('invalid');
        location.assign(u.href);
      }catch(error){stop(error.message==='review'?review:'ยังเปิดหน้าชำระเงินไม่ได้ กรุณาตรวจสอบรายการเดิมก่อนชำระอีกครั้ง');}
    };
  }catch(error){stop(error.message==='review'?review:'ยังตรวจสอบข้อมูลไม่ได้ กรุณาลองใหม่อีกครั้ง');}
}

function render(pilot=false){
  const nonce=crypto.randomUUID().replaceAll('-','');
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SĪGIL · ต่ออายุสมาชิก</title>${renewalSkin(nonce,'SĪGIL')}<h1>ต่ออายุสมาชิก</h1>
<p id="status" role="status">กำลังยืนยันบัญชี LINE</p>
<section hidden id="quote"><div>แพ็กเกจ<strong id="tier"></strong></div>
<div>วันหมดอายุเดิม<strong id="expiry"></strong></div><div>ระยะเวลาที่ต่อ<strong id="term"></strong></div>
${pilot?'<div>CARE BACK 1+1 ปี<strong id="one"></strong></div><div>Premium +90 วัน<strong id="ninety"></strong></div><p>1+1 ปี สำหรับผู้สมัครก่อน 30 ก.ย. 2569 ที่ยังไม่เคยรับสิทธิ์</p><p>สมัครหรือต่อ Premium ตั้งแต่ 27 พ.ย. 2569 รับเพิ่ม 90 วันได้ครั้งเดียวต่อบัญชี</p><p>สมัครใหม่ช่วง X\'MAS 23–31 ธ.ค. 2569: Standard 1 ปี + 180 วัน · Premium 2 ปี + 180 วัน</p><p>ปิดตรวจสิทธิ์ 1+1 และยืนยันยอด Premium วันที่ 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย</p>':'<div id="bonus" hidden></div><div>คาดว่าจะหมดอายุ<strong id="after"></strong></div>'}
<div>${pilot?'ยอดต่ออายุเบื้องต้น':'ยอดชำระ'}<strong id="price"></strong></div></section>
<button id="pay" hidden>ไปชำระเงิน</button><button id="retry" hidden>ตรวจสอบอีกครั้ง</button>
<footer>สิทธิ์ใหม่จะมีผลเมื่อยืนยันยอดและบันทึกสิทธิ์แล้ว</footer></div></main>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script nonce="${nonce}">(${renewalClient.toString()})(${pilot})</script></html>`,
    {headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','referrer-policy':'no-referrer',
      'content-security-policy':`default-src 'none'; img-src data:; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`}});
}
