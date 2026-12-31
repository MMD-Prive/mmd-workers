import {authorizeEnrollmentOwner} from './enrollment-access.mjs';
import {verifyLineToken} from './identity-verification.mjs';
import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';

const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const page='/member/liff?kenji_check=curated';
const endpoint='/qa/kenji/compare-line';
const headers={'cache-control':'private, no-store','referrer-policy':'same-origin','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow'};
const reply=(status,data={})=>Response.json(data,{status,headers});

export async function compareLine(r,e){
 const u=new URL(r.url),check=u.pathname===endpoint;
 if(u.origin!==origin||e.QA_ENABLED!=='true'||(!check&&(u.pathname!=='/member/liff'||!['curated','status'].includes(u.searchParams.get('kenji_check')))))return reply(404);
 if(check?r.method!=='POST'||u.search:r.method!=='GET')return reply(405);
 if(check&&(r.headers.get('origin')!==origin||r.headers.get('content-type')!=='application/json'||!['curated','status'].includes(r.headers.get('x-kenji-check'))))return reply(403);
 let step="access";
 try{
  if(!await authorizeEnrollmentOwner(r,e))return reply(404);
  const id=e.QA_LIFF_ID,channel=e.QA_LINE_CHANNEL_ID;
  if(!/^\d+-[\w-]+$/.test(id)||!id.startsWith(channel+'-'))return reply(503);
  if(!check)return u.searchParams.get('kenji_check')==='status'?renderStatus(id):render(id);
  if(Number(r.headers.get('content-length'))>12288)return reply(413);
  const body=await r.text();
  if(body.length>12288)return reply(413);
  const data=JSON.parse(body);
  if(r.headers.get('x-kenji-check')==='status'){step='status';return await statusCheck(e,data);}
  if(!data||Object.keys(data).join()!=='id_token'||typeof data.id_token!=='string'||!data.id_token)return reply(400);
  step="line";
  const {subject}=await verifyLineToken(data.id_token,channel);
  if(!/^U[a-f0-9]{32}$/i.test(subject||''))return reply(401);
  step='config';
  const links=qaCustomerLinks(e);
  if(links.length!==2||links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||links[0][0]!==e.QA_LINE_SUBJECT||links[0][0].toLowerCase()===links[1][0].toLowerCase())return reply(503,{step});
  if(subject.toLowerCase()===links[1][0].toLowerCase())return reply(200,{result:'unknown'});
  step='registry';
  const match=await e.QA_STANDARD_READER.compareCuratedRegistry(subject,links[1][0]);
  return reply(200,{result:match==='matched'||match==='unmatched'?match:'unknown'});
 }catch(err){return reply(err instanceof SyntaxError?400:503,{step})}
}

function render(id){
 const nonce=crypto.randomUUID().replaceAll('-','');
 return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตรวจบัญชี LINE · MMD QA</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#151615;color:#f6f0e5;font:17px/1.7 system-ui;display:grid;place-items:center;min-height:100svh;padding:20px}main{width:min(100%,470px);padding:clamp(22px,5vw,40px);border:1px solid #544c3f;border-radius:20px;background:#1d1e1c}small{color:#dfc794;letter-spacing:.15em}h1{font-size:28px;margin:.6em 0}p{color:#d1cabe}button{border:0;border-radius:12px;width:100%;padding:14px;background:#e4cc9e;color:#181715;font:inherit;font-weight:650;cursor:pointer}button:disabled{opacity:.55}output{display:block;white-space:pre-line;margin:20px 0;color:#f5dbab}footer{margin-top:22px;font-size:14px;color:#bfb8a9}</style>
<main><small>MMD PRIVÉ　/　KENJI QA</small><h1>ตรวจบัญชี LINE</h1><p>เทียบ LINE ที่ยืนยันแล้วกับทะเบียนสมาชิก Curated จริง แสดงเฉพาะผลจับคู่</p>
<output role="status">กำลังเตรียม LINE…</output><button disabled>ตรวจทะเบียน Curated</button><footer>ผลจับคู่ไม่ยืนยันสิทธิ์ปัจจุบัน · ไม่มีการผูกบัญชี</footer></main>
<script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">
const btn=document.querySelector('button'),out=document.querySelector('output');
const retry=(why='เริ่ม LINE ไม่สำเร็จ',login=false)=>{
 out.textContent=why;btn.disabled=false;
 btn.textContent=login?'ยืนยัน LINE ใหม่':'ลองใหม่';
 btn.onclick=()=>login?liff.login({redirectUri:location.origin+'${page}'}):location.replace('${page}');
};
async function start(){
 try{
  await liff.init({liffId:'${id}'});
  if(location.search!=='?kenji_check=curated'||location.hash)history.replaceState(null,'','${page}');
  if(!liff.isLoggedIn()){
   out.textContent='กรุณาเข้าสู่ LINE ด้วยบัญชี Curated ที่ต้องการตรวจ';
   btn.textContent='เข้าสู่ระบบ LINE';btn.disabled=false;
   btn.onclick=()=>liff.login({redirectUri:location.origin+'${page}'});return;
  }
  out.textContent='พร้อมตรวจบัญชี LINE ที่ล็อกอินอยู่';btn.disabled=false;
  btn.onclick=async()=>{
   btn.disabled=true;out.textContent='กำลังตรวจสอบ…';
   try{
    const proof=liff.getIDToken();if(!proof)return retry('กรุณายืนยันตัวตน LINE อีกครั้ง',true);
    const res=await fetch('${endpoint}',{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Kenji-Check':'curated'},body:JSON.stringify({id_token:proof}),signal:AbortSignal.timeout(15000)});
    if(res.status===401)return retry('LINE ไม่ยืนยันบัญชีนี้ กรุณาเข้าสู่ระบบใหม่',true);
    if(res.status===404)return retry('กรุณายืนยัน Cloudflare Access ใหม่');
    if(res.status===403)return retry('ที่มาของคำขอไม่ตรงกับหน้า QA');
    const data=await res.json().catch(()=>null);
    if(!res.ok||!data)return retry(({access:'ตรวจสิทธิ์เจ้าของ QA ไม่สำเร็จ',line:'ติดต่อ LINE ไม่สำเร็จ',config:'ตรวจการตั้งค่า QA ไม่สำเร็จ',registry:'ติดต่อระบบทะเบียนไม่ได้'})[data?.step]||'คำขอไม่สำเร็จ ('+res.status+')');
    const {result}=data;
    out.textContent=result==='matched'?'พบรายการตรงกันในทะเบียน Curated':result==='unmatched'?'ไม่พบรายการตรงกันในทะเบียน Curated':'ยังยืนยันผลจับคู่ไม่ได้';
    btn.hidden=true;
   }catch(err){retry(err.name==="TimeoutError"?"ระบบตอบช้า กรุณาลองใหม่":"เชื่อมต่อหน้า QA ไม่สำเร็จ กรุณาโหลดใหม่")}
  };
 }catch{retry()}
}
window.addEventListener('pagehide',()=>{out.textContent='';btn.disabled=true});
window.addEventListener('pageshow',e=>{if(e.persisted)location.replace('${page}')});
start();
</script></html>`,{headers:{...headers,'content-type':'text/html;charset=utf-8','content-security-policy':`default-src 'none'; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://access.line.me https://liff.line.me https://liffsdk.line-scdn.net; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`}});
}
async function hmacKey(env) { return crypto.subtle.importKey("raw", new TextEncoder().encode(String(env.LIFF_SESSION_SECRET)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]); }
async function keyedDigest(env, value) {
  const digest = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// One serialized challenge per registered mailbox. No raw addresses or codes in storage.
export function recoveryOtpState(state, { op, scope, proof }) {
  return state.blockConcurrencyWhile(async () => {
    const now = Date.now();
    const saved = await state.storage.get("recoveryOtp");
    const deny = () => Response.json({ok:false}, {status:429});
    if (![scope, proof].every(v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v))) return deny();
    if (op === "send") {
      const sends = (saved?.sends || []).filter(at => at > now - 3600000);
      if (sends.length >= 5 || sends.some(at => at > now - 60000)) return deny();
      await state.storage.put("recoveryOtp", { scope, proof, sends:[...sends,now], until:now+300000, tries:0 });
    } else {
      if (op !== "verify" || !saved || saved.scope !== scope || saved.until <= now || saved.tries >= 5) return deny();
      const ok = saved.proof === proof;
      await state.storage.put("recoveryOtp", ok ? {sends:saved.sends} : {...saved, tries:saved.tries+1});
      if (!ok) return Response.json({ok:false}, {status:400});
    }
    return Response.json({ok:true});
  });
}


// Mailbox serialization uses the isolated QA bucket's conditional put.
// An ETag conflict never sends mail or returns a successful verification.
function otpCoordinator(bucket){
 return {idFromName:k=>k,get:key=>({async fetch(url,init){
  if(url!=='https://identity-recovery/otp')throw Error('Unexpected coordinator path');
  const path='kenji/qa/status/'+key;
  const row=await bucket.get(path);
  const state={blockConcurrencyWhile:fn=>fn(),storage:{
   get:async()=>row?row.json():undefined,
   put:async(_,value)=>{
    const saved=await bucket.put(path,JSON.stringify(value),{onlyIf:row?{etagMatches:row.etag}:{etagDoesNotMatch:'*'}});
    if(!saved)throw Error('Challenge changed');
   }
  }};
  return recoveryOtpState(state,JSON.parse(init.body));
 }})};
}
async function statusCheck(e,data){
 const stop=(status=409)=>reply(status,{step:'verification'});
 const links=qaCustomerLinks(e);
 if(links.length!==2||links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||
    links[0][0]!==e.QA_LINE_SUBJECT||links[0][0]===links[1][0])return stop(503);
 const premium=links[1][0];
 const reader=e.QA_STANDARD_READER;
 const show=async(line,mode)=>{
   const result=await reader.isolatedStatus(line,premium,mode);
   if(!result||result.payment_enabled!==false)return reply(409,{step:'registry'});
   return reply(200,{tier:result.tier,state:result.state,expiresAt:result.expiresAt,
      care:result.care,payment_enabled:false});
 };
 // Owner-only diagnostic of the existing Premium binding, never a member login.
 if(data?.op==='premium'&&Object.keys(data).length===1)return show(premium,'premium');
 if(!['inspect','send','verify'].includes(data?.op)||typeof data.id_token!=='string'||!data.id_token||
    Object.keys(data).some(k=>!['op','id_token','code'].includes(k))||
    (data.op==='verify'?(typeof data.code!=='string'||!/^[0-9]{6}$/.test(data.code)):'code' in data))return stop(400);
 const {subject:line}=await verifyLineToken(data.id_token,e.QA_LINE_CHANNEL_ID);
 if(!line)return reply(401,{step:'line'});
 if(links.some(([id])=>id.toLowerCase()===line.toLowerCase()))return reply(403,{step:'identity'});
 const readCase=()=>reader.isolatedStatus(line,premium,'target');
 const target=await readCase();
 if(!target||!/^[-a-z0-9._+]+@[-a-z0-9.]+\.[a-z]{2,}$/i.test(target.email))return reply(403,{step:'identity'});
 if(data.op==='inspect')return reply(200,{state:'email_otp'});
 if(!e.QA_STORAGE||typeof e.QA_HOME_MEMBERSHIP_SECRET!=='string'||e.QA_HOME_MEMBERSHIP_SECRET.length<32)return stop(503);
 const env={LIFF_SESSION_SECRET:'kenji-status-otp-v1/'+e.QA_HOME_MEMBERSHIP_SECRET,
  RECOVERY_EMAIL:e.RECOVERY_EMAIL,CUSTOMER_REQUEST_MUTATION:otpCoordinator(e.QA_STORAGE)};
 const session={recovery_binding:await keyedDigest(env,'qa-status:'+data.id_token)};
 // Domain-separated challenge, never a merge receipt. No registry writes.
 const body={op:data.op,code:data.code,merge_request_id:'kenji-qa-read-only'};
 const json=value=>reply(200,value.data);
   const scope = await keyedDigest(env, JSON.stringify(["recovery-v1",line,session.recovery_binding,body.merge_request_id,target]));
  const mailbox = await keyedDigest(env, "recovery-mailbox:" + target.email);
  const coordinator = env.CUSTOMER_REQUEST_MUTATION;
  const stub = coordinator.get(coordinator.idFromName("recovery-otp:" + mailbox));
  let code = body.code;
  if (body.op === "send") {
    if (!env.RECOVERY_EMAIL?.send) return stop(503);
    let value;
    do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= 4294000000);
    code = String(value % 1000000).padStart(6,"0");
  }
  const proof = await keyedDigest(env, "recovery-code:" + scope + ":" + code);
  const gate = await stub.fetch("https://identity-recovery/otp", { method:"POST",
    body:JSON.stringify({action:"recovery-otp",op:body.op,scope,proof}) });
  if (!gate.ok || (await gate.json()).ok !== true) return stop(gate.status === 400 ? 400 : 429);
  if (body.op === "send") {
    // Re-read the approved Staging row just before mailing as well.
    if (target.stageRecordId && JSON.stringify(await readCase()) !== JSON.stringify(target)) return stop();
    await env.RECOVERY_EMAIL.send({from:"noreply@mmdbkk.com", to:target.email,
      subject:"ยืนยันอีเมลสำหรับ MY STATUS",
      text:"รหัสยืนยันของคุณคือ " + code + " ใช้ได้ 5 นาที กรอกใน MY STATUS เท่านั้น หากไม่ได้ขอรหัส กรุณาเพิกเฉย"});
    return json({ok:true,data:{state:"code_sent"}});
  }

 return show(line,'verified');
}

function renderStatus(id){
 const nonce=crypto.randomUUID().replaceAll('-','');
 return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ตรวจบัญชี LINE · MMD QA</title>
<style nonce="${nonce}">*{box-sizing:border-box}body{margin:0;background:#151615;color:#f6f0e5;font:17px/1.7 system-ui;display:grid;place-items:center;min-height:100svh;padding:20px}main{width:min(100%,470px);padding:clamp(22px,5vw,40px);border:1px solid #544c3f;border-radius:20px;background:#1d1e1c}small{color:#dfc794;letter-spacing:.15em}h1{font-size:28px;margin:.6em 0}p{color:#d1cabe}button{border:0;border-radius:12px;width:100%;padding:14px;background:#e4cc9e;color:#181715;font:inherit;font-weight:650;cursor:pointer}button:disabled{opacity:.55}output{display:block;white-space:pre-line;margin:20px 0;color:#f5dbab}footer{margin-top:22px;font-size:14px;color:#bfb8a9}input{font:inherit;width:100%;margin:0 0 12px;padding:10px}footer button{margin-top:10px}</style>
<main><small>MMD PRIVÉ　/　KENJI QA</small><h1>MY STATUS</h1><p>Joeka · LINE และอีเมล</p><output role="status">กำลังเตรียม LINE…</output><input hidden aria-label="รหัสยืนยัน 6 หลัก" inputmode="numeric" autocomplete="one-time-code" maxlength="6"><button disabled>ตรวจบัญชี LINE</button><footer>CARE BACK · Dry Run เท่านั้น คงสิทธิ์เดิม ปิดการจ่ายเงิน<button id="premium">ตรวจ Hiright สำหรับ Owner</button><output id="result" role="status"></output></footer></main><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script nonce="${nonce}">
const btn=document.querySelector('button'),out=document.querySelector('output'),otp=document.querySelector('input'),other=document.querySelector('#premium'),result=document.querySelector('#result');
let step='inspect';
async function run(op){
 const admin=op==='premium',el=admin?result:out;
 btn.disabled=other.disabled=true;el.textContent='กำลังตรวจสอบ…';
 try{
  const data={op};
  if(!admin){
   data.id_token=liff.getIDToken();
   if(!data.id_token){step='login';btn.textContent='ยืนยัน LINE ใหม่';el.textContent='กรุณาเข้าสู่ LINE อีกครั้ง';return;}
   if(op==='verify'){data.code=otp.value;otp.value='';}
  }
  const res=await fetch('/qa/kenji/compare-line',{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Kenji-Check':'status'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)});
  const d=await res.json();
  if(!res.ok){
    if(res.status===401){step='login';btn.textContent='ยืนยัน LINE ใหม่';}
    if(res.status===429){step='send';otp.hidden=true;btn.textContent='ขอรหัสใหม่';}
    el.textContent=({identity:'LINE ไม่ตรงกับทะเบียน Joeka หรือข้อมูลยืนยันไม่ครบ',registry:'ยังยืนยันทะเบียน QA ไม่ได้',access:'กรุณาเข้าสู่ QA อีกครั้ง',line:'กรุณายืนยัน LINE ใหม่'})[d.step]||
      (res.status===400?'กรุณาตรวจรหัสอีกครั้ง':res.status===429?'รหัสหมดอายุหรือเกินจำนวนครั้ง กรุณารอก่อนขอใหม่':'ตรวจสอบไม่สำเร็จ ('+res.status+')');
    return;
  }
  if(d.state==='email_otp'){step='send';btn.textContent='ส่ง OTP ไปยังอีเมลในทะเบียน';el.textContent='LINE ตรงกับทะเบียน Joeka';return;}
  if(d.state==='code_sent'){step='verify';btn.textContent='ยืนยันและตรวจสิทธิ์';otp.hidden=false;el.textContent='กรอกรหัสจากอีเมลภายใน 5 นาที';otp.focus();return;}
  if(!d.tier||d.payment_enabled!==false)throw Error();
  const care=d.care;
  el.textContent='MY STATUS · '+d.tier+' · '+d.state+' · '+d.expiresAt+'\\nCARE BACK · '+(care?care.status+' · '+care.reason:'รอหลักฐาน QA')+'\\nยอด 365 วัน · '+(care?.service_spend_365_thb==null?'ยังยืนยันไม่ได้':care.service_spend_365_thb+' บาท');
  if(care){
   if(d.tier==='SVIP'&&care.bonus_status==='applied_365'&&care.bonus_grant_enabled===false&&
      care.extension_days_requested===null&&d.state==='active'&&/^\\d{4}-\\d{2}-\\d{2}$/.test(d.expiresAt)){
     const day=new Intl.DateTimeFormat('th-TH-u-ca-buddhist-nu-latn',
       {timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'}).format(new Date(d.expiresAt+'T00:00:00+07:00'));
     const spend=care.service_spend_365_thb==null?'ยังยืนยันไม่ได้':care.service_spend_365_thb+' บาท';
     el.textContent='MY STATUS · SVIP · active · หมดอายุ '+day+'\\nได้รับโบนัส CARE BACK 365 วันแล้ว\\nยอดบริการ 365 วัน · '+spend;
     btn.hidden=otp.hidden=true;
     return;
   }
   const bonus=({approved_pending_application:'อนุมัติ 365 วันแล้ว · ยังรอเพิ่มวัน',no_matching_claim:'ไม่พบคำขอที่ตรงใน QA',application_evidence_review:'พบประวัติการใช้สิทธิ์ · ต้องตรวจสอบ'})[care.bonus_status]||'รอตรวจหลักฐาน';
   el.textContent=el.textContent.replace('review_required · svip_owner_review','SVIP · ติดต่อเปอร์เพื่อตรวจสิทธิ์').replace('pending_verification · renewal_service_spend_unverified','รอยืนยันยอดบริการ')+'\\nโบนัส CARE BACK · '+bonus;
  }
  if(!admin){btn.hidden=otp.hidden=true;}
 }catch{el.textContent='เชื่อมต่อ QA ไม่สำเร็จ';}
 finally{btn.disabled=other.disabled=false;}
}
other.onclick=()=>run('premium');
btn.onclick=()=>{
 if(step!=='login')return run(step);
 if(liff.isInClient()){out.textContent='กรุณาปิดและเปิดหน้า QA ใน LINE ใหม่';return;}
 btn.disabled=true;
 otp.value='';otp.hidden=true;
 try{
  // Clear only the stale LIFF login when an explicit reauthentication is requested.
  if(liff.isLoggedIn())liff.logout();
  liff.login({redirectUri:location.origin+'/member/liff?kenji_check=status&attempt='+crypto.randomUUID()});
 }catch{btn.disabled=false;out.textContent='เปิด LINE ไม่สำเร็จ กรุณาลองใหม่';}
};
async function start(){
 try{
  await liff.init({liffId:'${id}',withLoginOnExternalBrowser:false});
  history.replaceState(null,'','/member/liff?kenji_check=status');
  if(!liff.isLoggedIn()){step='login';btn.textContent='เข้าสู่ LINE';}
  out.textContent='กรุณาใช้ LINE ของ Joeka';btn.disabled=false;
 }catch{out.textContent='เปิด LINE ไม่สำเร็จ กรุณาโหลดหน้าใหม่';}
}
window.addEventListener('pagehide',()=>{otp.value=out.textContent=result.textContent='';btn.disabled=true});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
start();</script></html>`,{headers:{...headers,'content-type':'text/html;charset=utf-8','content-security-policy':`default-src 'none'; script-src 'nonce-${nonce}' https://static.line-scdn.net; style-src 'nonce-${nonce}'; connect-src 'self' https://api.line.me https://access.line.me https://liff.line.me https://liffsdk.line-scdn.net; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`}});
}