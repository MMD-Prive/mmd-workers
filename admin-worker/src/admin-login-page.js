import { ADMIN_LOGIN_MMS_LOGO_DATA } from "./admin-login-image-a-assets.js";
import * as brand from "./admin-login-2027-assets.js";

export const ADMIN_LOGIN_SESSION_PATH = "/internal/admin/login/session";
export const APPROVED_ADMIN_LOGIN_PAGE_ID = "admin-login-approved-hero";
export const APPROVED_ADMIN_LOGIN_HERO = brand.hero;
export const APPROVED_ADMIN_LOGIN_PRIVACY_BG =
  "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a99809b35879b57714758cd_Privacy%20AI%20Stewardship.webp";
export const APPROVED_ADMIN_LOGIN_WALL_BG =
  "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a08f5600edcaaa6514e25f6_SigilWall.webp";
export const APPROVED_ADMIN_LOGIN_LOGO = brand.sigil;
export const APPROVED_ADMIN_LOGIN_FAVICON =
  "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a0ea3f9421cae9dd223f50b_SIGIL%20only%20logo.webp";
export const APPROVED_ADMIN_LOGIN_APPLE_TOUCH_ICON =
  "https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/69e34c91250ec9f6ee29d319_MMD%20SIGIL%20Logo.png";
export const ADMIN_CANONICAL_ORIGIN = "https://mmdbkk.com";

const MMS_PARTNER_PATH = "/internal/admin/mms";
const STAGING_ORIGIN = "https://mmd-admin-console-3143-staging.malemodel-bkk.workers.dev";
const LOGIN_NOTICES = {
  session_expired: "เซสชันหมดอายุแล้ว กรุณาเข้าสู่ระบบอีกครั้งด้วยรหัสเดิม",
  session_required: "กรุณาเข้าสู่ระบบอีกครั้ง หากเซสชันหมดอายุ ไม่จำเป็นต้องเปลี่ยนรหัส",
};

function loginEnvironment(request) {
  const url = new URL(request.url);
  const production = [ADMIN_CANONICAL_ORIGIN, "https://www.mmdbkk.com"].includes(url.origin);
  return {
    name: production ? "Production" : url.origin === STAGING_ORIGIN ? "Staging" : "Preview",
    description: production ? "ระบบจริง" : url.origin === STAGING_ORIGIN ? "ระบบทดสอบ" : "สภาพแวดล้อมอื่น · ตรวจสอบที่อยู่ก่อนเข้าสู่ระบบ",
    origin: production ? ADMIN_CANONICAL_ORIGIN : url.origin,
    host: url.host,
  };
}

const CSP = [
  "default-src 'self'",
  "script-src 'unsafe-inline' 'self'",
  "style-src 'unsafe-inline' 'self'",
  "font-src data:",
  "img-src https://cdn.prod.website-files.com data:",
  "connect-src 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function renderApprovedAdminLogin(
  request,
  { status = 200, error = "", next = "/internal/admin/console", reason = "" } = {},
) {
  const environment = loginEnvironment(request);
  const notice = Object.hasOwn(LOGIN_NOTICES, reason) ? LOGIN_NOTICES[reason] : "";
  const headers = loginHeaders(environment);
  if (String(request?.method || "GET").toUpperCase() === "HEAD") {
    return new Response(null, { status, headers });
  }

  const partnerFirst = next === MMS_PARTNER_PATH;
  const html = `<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <meta name="theme-color" content="#050403">
  <script>(()=>{if(location.protocol==='https:'&&location.hostname==='www.mmdbkk.com'){const path=(location.pathname.replace(/\\/+$/,'')||'/');if(path==='/internal/admin/login'){const canonical=new URL(location.href);canonical.hostname='mmdbkk.com';location.replace(canonical.toString());}}})();</script>
  <title>MMD Privé · ${environment.name} · Internal Login</title>
  <link rel="canonical" href="${escapeAttribute(environment.origin)}/internal/admin/login">
  <link rel="icon" type="image/webp" href="${APPROVED_ADMIN_LOGIN_FAVICON}">
  <link rel="apple-touch-icon" href="${APPROVED_ADMIN_LOGIN_APPLE_TOUCH_ICON}">
  <style>
:root{--portrait:url("${APPROVED_ADMIN_LOGIN_HERO}")}
@font-face{font-family:Display;src:url("${brand.playfair}")}
@font-face{font-family:Sans;src:url("${brand.manrope}");font-weight:200 900}
@font-face{font-family:Thai;src:url("${brand.noto}")}
*{box-sizing:border-box}body,p,h1{margin:0}body{background:#0d0c09;color:#f9efda;font:15px Sans,Thai,sans-serif;color-scheme:dark}
[hidden],.compat-marker,.account-note,.scope,.panel-head,.secure,.privacy:not(#ownerPasswordHint):not(.partner-policy),.recovery:not(.is-visible){display:none!important}
.mmd-login{min-height:100svh;position:relative;display:grid;grid-template-columns:44.5% 1fr}
.art{position:fixed;inset:0 0 0 44.5%;overflow:hidden}
.art:before{content:"";position:absolute;inset:0;background:var(--portrait) no-repeat 100% 0/180.18% auto}
@media(max-aspect-ratio: 177/100){.art:before{background-size:auto 100%;left:-79.4svh;width:177.7svh;background-position:0 0}}
.art:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#0c0b08,transparent 14%),linear-gradient(0deg,#06060466,transparent 27%)}
.stage{display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 0 0,#241e14,transparent 60%),#0c0b08;padding:34px 0}
.access-card{width:min(78%,454px)}
.brandline,.credit,.links,.login-environment{display:flex;align-items:center;justify-content:space-between}
.brandline img{width:154px;display:block;margin-left:-7px}
.login-environment{color:#d7bf93;letter-spacing:.17em;text-transform:uppercase;font-size:10px;gap:9px}
.login-environment:before{content:"";width:6px;height:6px;border-radius:50%;background:#d8b57d;box-shadow:0 0 9px #f2cf8499}
.kicker,.managed-label,label,.credit{font-size:11px;letter-spacing:.19em;text-transform:uppercase;font-weight:700;color:#dac198}
.kicker{margin:clamp(25px,5vh,62px) 0 12px;display:flex;align-items:center;gap:13px}
.kicker:before{content:"";height:1px;width:35px;background:#ba9257}
.title{font:400 clamp(43px,4.65vw,79px)/1.08 Display,serif;letter-spacing:-.045em}
.title em{font-style:normal;color:#e5c48b}
.lead{color:#c8c0b4;margin:16px 0 30px;font-size:15px}
.managed-label,label{color:#ded7c8;letter-spacing:.13em}
.lanes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:11px 0 25px}
button,input{font:inherit;color:inherit;background:none;border:0}button{cursor:pointer}button:focus-visible,.field:focus-within{outline:2px solid #e8c789;outline-offset:3px}
.lane{position:relative;display:grid;grid-template-columns:auto 1fr;align-items:center;text-align:left;border:1px solid #463e32;border-radius:12px;padding:18px 14px;gap:2px 10px;background:#151410}
.lane.is-active,.lane:hover{border-color:#cca766;background:linear-gradient(120deg,#3a2f1e,#19160f)}
.lane-status{position:absolute;right:10px;top:10px;border:1px solid #796949;border-radius:50%;height:11px;width:11px}
.is-active .lane-status{background:#ebca8e;box-shadow:inset 0 0 0 2px #221d13;border-color:#ebca8e}
.lane-brand{grid-row:span 2;display:grid;place-items:center;width:52px}
.lane img{width:100%;height:42px;object-fit:contain}
.lane .mms-brand{width:40px}
.lane b{font-size:16px}
.lane small{color:#c9beab;font-size:11px}
label{display:block;margin:14px 0 0}
.field{display:flex;align-items:center;margin-top:10px;border:1px solid #514737;background:#090906;border-radius:10px;padding:0 16px;height:55px;gap:12px}
.field svg{width:19px;stroke:#ceb181;flex:none}
input{width:100%;min-width:0;font-size:16px;outline:0;font-weight:400;letter-spacing:0}
.toggle{color:#ebcb92;font-size:11px;letter-spacing:.12em;padding:12px 0 12px 12px}
.go{margin-top:19px;background:linear-gradient(115deg,#f3dcae,#dcb677 75%,#c59b5f);color:#201606;display:flex;align-items:center;justify-content:center;gap:16px;width:100%;font-weight:800;height:56px;border-radius:10px;font-size:16px}
.go:after{content:"⟶";font:22px Arial}
.go:hover{filter:brightness(1.09)}
.links,.message,.login-notice,.recovery{font-size:13px;color:#e4c693;margin-top:14px;overflow-wrap:anywhere}
.subpanel{border-top:1px solid #423726;margin-top:12px}
.credit{border-top:1px solid #443826;margin-top:clamp(24px,4.5vh,52px);padding-top:18px;font-size:10px;letter-spacing:.07em;font-weight:500;color:#b9af9d}
.credit span{font:13px Thai;letter-spacing:0;text-transform:none}
@media(max-width:1070px){.mmd-login{grid-template-columns:50% 1fr}
.art{left:50%}
.art:before{background-position:0 0;left:-79.4svh;width:177.7svh;background-size:100% auto}
.access-card{width:87%}
.lane{padding:15px 10px;column-gap:6px}
.lane-brand{width:40px}}
@media(max-width:800px){.mmd-login{display:block}
.art{position:relative;inset:auto;height:clamp(194px,32svh,340px)}
.art:before{inset:0;background: var(--portrait) no-repeat right 12%/180.18% auto;width:auto}
.art:after{background:linear-gradient(0deg,#0c0b08,transparent 44%)}
.stage{padding:0 0 25px;background:none}
.access-card{width:min(89%,465px);position:relative;margin-top:-30px}
.brandline img{width:120px}
.kicker{margin:14px 0 8px;font-size:10px}
.title{font-size:clamp(32px,8.6vw,43px)}
.title br{display:none}
.lead{font-size:14px;margin:10px 0 20px}
.lane b{font-size:14px}
.lane small{font-size:10px}
.lanes{gap:8px;margin-bottom:20px}
.lane-status{right:6px;top:6px;width:9px;height:9px}
.credit{font-size:9px}
.credit span{font-size:11px}
.lane .mms-brand{width:33px}
.lane-brand{width:35px}
.lane{padding:12px 8px}
.managed-label,label{font-size:10px}}
.lane .mms-brand{width:46px;height:39px;clip-path:polygon(15% 44%,18% 25%,26% 14%,39% 6%,56% 5%,70% 11%,80% 22%,85% 40%,83% 60%,73% 76%,59% 84%,48% 85%,33% 98%,34% 83%,22% 71%,16% 58%)}
.brandline img{margin-left:-10%;width:200px}
@media(max-height:790px) and (min-width:801px){.stage{padding:15px 0}
.kicker{margin:16px 0 9px}
.lead{margin:12px 0 21px}
.credit{margin-top:23px;padding-top:14px}
.lanes{margin-bottom:20px}}
@media(max-width:800px){.brandline img{width:150px;margin-left:-34px}
.lane .mms-brand{width:37px;height:31px}}
@media(min-width:801px) and (max-width:1070px) and (min-aspect-ratio: 177/100){.art:before{inset:0;width:100%;background-position:right top;background-size:180.18% auto}}

.login-environment{display:grid;justify-items:end;gap:4px;letter-spacing:.04em;text-align:right;margin-left:6px}
.login-environment:before{display:none}
.login-environment small{font-size:11px;letter-spacing:0;color:#cdc4b7;text-transform:none;overflow-wrap:anywhere}
.login-environment[data-environment="Production"] strong{color:#ffbf91}
.privacy,.message{font-size:12px;line-height:1.55;color:#c6bdad;margin-top:8px;overflow-wrap:anywhere}
.message.is-error,.login-notice{color:#ffb399;font-size:14px}
.message.is-ok{color:#bce8bc}
.go:disabled{opacity:.65;cursor:wait}
.recovery code{display:block;user-select:all}
@media(max-width:480px){.brandline img{width:126px;margin-left:-27px}.login-environment{font-size:9px}.login-environment small{font-size:10px}}
  </style>
</head>
<body data-initial-lane="${partnerFirst ? "partner" : "owner"}">
<section class="mmd-login" data-mmd-login data-mmd-page="${APPROVED_ADMIN_LOGIN_PAGE_ID}" data-layout="mmd-sigil-2027" data-density="compact">
  <aside class="art" aria-hidden="true"></aside>
  <main class="stage">
    <article class="access-card">
      <span class="compat-marker" aria-hidden="true">INVITE ONLY · SECURE SESSION</span>
      <header class="brandline">
        <img src="${APPROVED_ADMIN_LOGIN_LOGO}" alt="MMD SIGIL Internal Admin">
        <p class="login-environment" data-environment="${environment.name}"><strong>${environment.name} · ${environment.description}</strong><small>${escapeHtml(environment.host)}</small></p>
      </header>
      <p class="kicker">Internal Admin</p>
      <h1 class="title">Enter the <br><em>Back Office</em></h1>
      <p class="lead">เลือกบัญชีเพื่อเข้าสู่ระบบหลังบ้าน</p>
      <div class="rule" aria-hidden="true"></div>
      <p class="managed-label">MANAGED ACCOUNTS</p>
      <div class="lanes" role="tablist" aria-label="Business access">
        <button class="lane" type="button" data-lane="owner" role="tab">
          <span class="lane-status" aria-hidden="true"></span>
          <span class="lane-brand"><img class="mmd-brand" src="${brand.mmd}" alt="MMD Privé" width="139" height="58"></span>
          <b>MMD Privé</b><small>SĪGIL System</small>
        </button>
        <button class="lane" type="button" data-lane="partner" role="tab">
          <span class="lane-status" aria-hidden="true"></span>
          <span class="lane-brand"><img class="mms-brand" src="${ADMIN_LOGIN_MMS_LOGO_DATA}" alt="MMS Male Massage" width="72" height="64"></span>
          <b>MMS</b><small>Male Massage</small>
        </button>
      </div>
      <p class="account-note">คุณสามารถดูแลหลายบัญชีได้ พร้อมกันสูงสุด 2 accounts ที่อยู่ภายใต้การดูแลของระบบนี้</p>

      <section class="panel" data-panel="owner">
        <div class="panel-head"><strong>MMD Privé · SIGIL System</strong><br><span>Owner / Internal Admin access</span></div>
        <div class="scope"><span>Approved access</span><span>Secure session</span><span>Private route</span></div>
        <form method="post" action="${ADMIN_LOGIN_SESSION_PATH}" id="ownerLoginForm" autocomplete="on">
          <input type="hidden" name="action" value="owner_login">
          <input type="hidden" name="username" autocomplete="username" value="Owner · ${environment.name}">
          <input id="adminNext" type="hidden" name="next" value="${escapeAttribute(next)}">
          ${notice && !error ? `<p class="login-notice" id="sessionNotice" role="status">${notice}</p>` : ""}
          <label for="adminCredential">Owner Password · ${environment.name}
            <span class="field"><svg viewBox="0 0 24 24" fill="none" stroke-width="1.5" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/></svg><input id="adminCredential" type="password" name="credential" required autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" aria-describedby="ownerPasswordHint ownerMessage"><button class="toggle" type="button" data-toggle="adminCredential" aria-label="แสดงรหัสผ่าน" aria-pressed="false">SHOW</button></span>
          </label>
          <p class="privacy" id="ownerPasswordHint">ใช้รหัส Owner ของ ${environment.name} บนโดเมนนี้ · บันทึกใน Password Manager ได้</p>
          <p class="message${error ? " is-error" : ""}" id="ownerMessage" role="${error ? "alert" : "status"}">${error ? escapeHtml(error) : `Next: ${escapeHtml(next)}`}</p>
          <button class="go" type="submit">Enter Back Office</button>
          <p class="privacy">Secure HttpOnly session · SIGIL System internal route</p>
        </form>
      </section>

      <section class="panel partner-panel" data-panel="partner">
        <div class="panel-head"><strong>MMS Partner · Male Massage</strong><br><span>สำหรับ MMS Partner ใช้เข้าสู่ระบบควบคุมการทำงานหลังบ้านของ Male Massage เท่านั้น</span></div>
        <div class="scope partner"><span>Applications</span><span>Therapists</span><span>Matching</span><span>MMS only</span></div>
        <form id="partnerLoginForm" autocomplete="on">
          <input type="hidden" name="action" value="partner_login">
          <label for="partnerUsername">Username<span class="field"><input id="partnerUsername" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></span></label>
          <label for="partnerPassword">Password<span class="field"><input id="partnerPassword" name="password" type="password" required minlength="12" maxlength="128" autocomplete="current-password"><button class="toggle" type="button" data-toggle="partnerPassword" aria-pressed="false">SHOW</button></span></label>
          <p class="message" id="partnerMessage" role="status">MMS Partner Operations · Male Massage Back Office</p>
          <button class="go" type="submit">Enter Back Office</button>
        </form>
        <div class="links"><button class="linkbtn" type="button" data-open="signup">สร้างบัญชี Partner</button><button class="linkbtn" type="button" data-open="recover">ลืมรหัสผ่าน?</button></div>

        <section class="subpanel" data-subpanel="signup" hidden>
          <form id="partnerSignupForm" autocomplete="off">
            <input type="hidden" name="action" value="partner_signup">
            <label>Username<span class="field"><input name="username" required autocomplete="off" autocapitalize="none" spellcheck="false"></span></label>
            <label>Password<span class="field"><input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></span></label>
            <label>Invite Code<span class="field"><input name="invite_code" type="password" required autocomplete="off"></span></label>
            <p class="message" id="signupMessage" role="status">Invite-only activation · ใช้รหัสเชิญที่ได้รับอนุมัติ</p>
            <button class="go" type="submit">Create Partner Account</button>
          </form>
        </section>

        <section class="subpanel" data-subpanel="recover" hidden>
          <form id="partnerRecoverForm" autocomplete="off">
            <input type="hidden" name="action" value="partner_recover">
            <label>Username<span class="field"><input name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></span></label>
            <label>Recovery Code<span class="field"><input name="recovery_code" type="password" required autocomplete="off"></span></label>
            <label>New Password<span class="field"><input name="new_password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></span></label>
            <p class="message" id="recoverMessage" role="status">Recovery จะเปลี่ยนรหัสผ่านและออก Recovery Code ชุดใหม่</p>
            <button class="go" type="submit">Reset Password</button>
          </form>
        </section>
        <div class="recovery" id="recoveryBox"><b>Recovery Code ใหม่ — เก็บไว้ในที่ปลอดภัย</b><code id="recoveryCode"></code><p>รหัสนี้แสดงหลัง activation/reset เท่านั้น ระบบเก็บเฉพาะ hash</p></div>
        <p class="privacy partner-policy">Partner session จำกัดไว้ที่ /internal/admin/mms และ /v1/admin/mms* เท่านั้น</p>
      </section>

      <footer class="credit">Design &amp; Code by Per · 2027<span>SĪGIL System</span></footer>
    </article>
  </main>
  <div class="secure">SECURE · PRIVATE · INTERNAL</div>
</section>
<script>(()=>{
  const sessionPath='${ADMIN_LOGIN_SESSION_PATH}';
  const initial=document.body.dataset.initialLane==='partner'?'partner':'owner';
  const lanes=[...document.querySelectorAll('[data-lane]')];
  const panels=[...document.querySelectorAll('[data-panel]')];
  function setLane(name){document.body.dataset.activeLane=name;lanes.forEach(b=>{const on=b.dataset.lane===name;b.classList.toggle('is-active',on);b.setAttribute('aria-selected',String(on));});panels.forEach(p=>p.hidden=p.dataset.panel!==name);}
  lanes.forEach(b=>b.addEventListener('click',()=>setLane(b.dataset.lane)));setLane(initial);
  document.querySelectorAll('[data-toggle]').forEach(button=>button.addEventListener('click',()=>{const input=document.getElementById(button.dataset.toggle);if(!input)return;const showing=input.type==='text';button.setAttribute('aria-pressed',String(!showing));button.setAttribute('aria-label',showing?'แสดงรหัสผ่าน':'ซ่อนรหัสผ่าน');button.textContent=showing?'SHOW':'HIDE';input.type=showing?'password':'text';input.focus();}));
  const ownerInput=document.getElementById('adminCredential');
  document.querySelectorAll('[data-open]').forEach(button=>button.addEventListener('click',()=>{const name=button.dataset.open;document.querySelectorAll('[data-subpanel]').forEach(p=>p.hidden=p.dataset.subpanel!==name);document.getElementById('recoveryBox').classList.remove('is-visible');}));
  async function postForm(form){const body=new URLSearchParams(new FormData(form));const response=await fetch(sessionPath,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-MMD-Login-Fetch':'1'},credentials:'same-origin',redirect:'follow',cache:'no-store',body:body.toString()});let payload={};try{payload=await response.clone().json();}catch{}return {response,payload};}
  function setMessage(el,text,type=''){el.classList.remove('is-error','is-ok');if(type)el.classList.add(type);el.setAttribute('role',type==='is-error'?'alert':'status');el.textContent=text;}
  function genericError(status){if(status===429)return 'ลองใหม่อีกครั้งในภายหลัง';if(status>=500)return 'พื้นที่หลังบ้านยังไม่พร้อม ลองใหม่อีกครั้ง';return 'ข้อมูลเข้าสู่ระบบไม่ถูกต้อง หรือยังไม่ได้รับอนุมัติ';}
  const ownerForm=document.getElementById('ownerLoginForm');ownerForm?.addEventListener('submit',async e=>{e.preventDefault();const message=document.getElementById('ownerMessage');const submit=ownerForm.querySelector('.go');const input=ownerInput;const credential=input.value.trim();if(!credential){ownerInput.focus();return;}submit.disabled=true;setMessage(message,'Checking access…');try{const body=new URLSearchParams();body.set('action','owner_login');body.set('credential',credential);body.set('next',document.getElementById('adminNext').value||'/internal/admin/console');const response=await fetch(sessionPath,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-MMD-Login-Fetch':'1'},credentials:'same-origin',redirect:'follow',cache:'no-store',body:body.toString()});let payload={};try{payload=await response.clone().json();}catch{}if(response.ok&&response.redirected){location.assign(response.url);return;}if(response.ok&&payload.ok){location.assign(payload.next||'/internal/admin/console');return;}const notice=document.getElementById('sessionNotice');if(notice)notice.hidden=true;setMessage(message,response.status===401?'รหัส Owner ไม่ถูกต้องสำหรับ ${environment.name} กรุณาตรวจรหัสที่บันทึกไว้':genericError(response.status),'is-error');}catch{setMessage(message,'ติดต่อระบบไม่ได้ ลอง refresh แล้วกดใหม่อีกครั้ง','is-error');}finally{submit.disabled=false;ownerInput.focus();}});
  const partnerForm=document.getElementById('partnerLoginForm');partnerForm?.addEventListener('submit',async e=>{e.preventDefault();const message=document.getElementById('partnerMessage');const submit=partnerForm.querySelector('.go');submit.disabled=true;setMessage(message,'Checking access…');try{const {response,payload}=await postForm(partnerForm);if(response.ok&&payload.ok){location.assign(payload.next||'${MMS_PARTNER_PATH}');return;}setMessage(message,genericError(response.status),'is-error');}catch{setMessage(message,'ติดต่อระบบไม่ได้ ลองใหม่อีกครั้ง','is-error');}finally{submit.disabled=false;}});
  function showRecovery(code){const box=document.getElementById('recoveryBox');document.getElementById('recoveryCode').textContent=code||'';box.classList.toggle('is-visible',Boolean(code));}
  const signupForm=document.getElementById('partnerSignupForm');signupForm?.addEventListener('submit',async e=>{e.preventDefault();const message=document.getElementById('signupMessage');const submit=signupForm.querySelector('.go');submit.disabled=true;showRecovery('');setMessage(message,'Creating account…');try{const {response,payload}=await postForm(signupForm);if(response.ok&&payload.ok){setMessage(message,'สร้างบัญชี Partner แล้ว ใช้ Username และ Password นี้เข้าสู่ระบบได้เลย','is-ok');showRecovery(payload.recovery_code);return;}setMessage(message,response.status===409?'บัญชีนี้เปิดใช้งานแล้ว หรือไม่สามารถเปิดซ้ำได้':genericError(response.status),'is-error');}catch{setMessage(message,'ติดต่อระบบไม่ได้ ลองใหม่อีกครั้ง','is-error');}finally{submit.disabled=false;}});
  const recoverForm=document.getElementById('partnerRecoverForm');recoverForm?.addEventListener('submit',async e=>{e.preventDefault();const message=document.getElementById('recoverMessage');const submit=recoverForm.querySelector('.go');submit.disabled=true;showRecovery('');setMessage(message,'Resetting password…');try{const {response,payload}=await postForm(recoverForm);if(response.ok&&payload.ok){setMessage(message,'เปลี่ยน Password แล้ว ใช้รหัสใหม่เข้าสู่ระบบได้เลย','is-ok');showRecovery(payload.recovery_code);return;}setMessage(message,genericError(response.status),'is-error');}catch{setMessage(message,'ติดต่อระบบไม่ได้ ลองใหม่อีกครั้ง','is-error');}finally{submit.disabled=false;}});
})();</script>
</body></html>`;
  return new Response(html, { status, headers });
}

function loginHeaders(environment) {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store, private, max-age=0",
    "x-mmd-admin-origin": environment.origin,
    "content-security-policy": CSP,
    "x-mmd-admin-login": APPROVED_ADMIN_LOGIN_PAGE_ID,
    "x-mmd-login-ui": "owner-environment-v6",
    "x-mmd-page": APPROVED_ADMIN_LOGIN_PAGE_ID,
    "x-mmd-route-owner": "admin-worker",
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
}
function escapeAttribute(value) { return escapeHtml(value).replace(/`/g, "&#96;"); }
