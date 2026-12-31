import {bookingReturn,loginRedirectUri,returnAuditRun,queryReturn} from "./booking-flow.mjs";
export function recoverExpiredToken(data,liff,storage,redirectUri){
  if(data?.reason!=="token_expired"||storage.getItem("mmd-qa-token-refresh")==="1")return false;
  storage.setItem("mmd-qa-token-refresh","1");
  storage.setItem("mmd-qa-liff-return","1");
  liff.logout();
  liff.login({redirectUri});
  return true;
}

export const fixtureEvidence = "MMD QA PAYMENT EVIDENCE — SYNTHETIC ONLY\n";

export function page(liffId) {
  return `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MY MMD · QA Staging</title><script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script type="module" src="/qa.js"></script>
<main data-liff-id="${liffId}"><img src="https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-i18n@7878bbf8cc03232ab5321e96c558328243821fe8/assets/brand/mmd-2027-champagne-gold.svg" width="64" height="64" alt="MMD Privé" data-mmd-qa-brand="2027"><h1>MY MMD · QA Staging</h1><p>สำหรับบัญชี LINE ทดสอบและข้อมูลจำลองเท่านั้น</p>
<button id="login">เข้าสู่ระบบ LINE ทดสอบ</button>
<section id="tools" hidden>
<button id="member">อ่านสมาชิกทดสอบ</button>
<a href="/qa/premium-signup">ทดสอบสมัคร Premium · CARE BACK</a>
<a href="/qa/fixture/evidence">ดาวน์โหลดหลักฐานทดสอบ</a>
<label>ไฟล์หลักฐานทดสอบ <input id="file" type="file" accept=".txt"></label>
<button id="upload">ส่งหลักฐาน QA</button><button id="status">อ่านสถานะ QA</button>
<label>ข้อความ QA <input id="prompt" value="KENJI-QA-001" maxlength="13"></label>
<button id="kenji">ทดสอบ Kenji</button><button id="logout">ออกจากระบบ QA</button>
</section><pre id="result" role="status" aria-live="polite"></pre></main></html>`;
}

export const client = `
function showCareBack(cases) {
  const old=document.getElementById('qa-care-status');
  if(old)old.remove();
  if(!Array.isArray(cases)||cases.length!==3)return;
  const create=(tag,text,style)=>{
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    Object.assign(el.style,style);
    return el;
  };
  const card=create('section','',{margin:'14px auto 22px',padding:'20px',borderRadius:'18px',
    background:'#172824',color:'#fffaf0',font:'17px/1.5 system-ui',maxWidth:'440px'});
  card.id='qa-care-status';
  card.append(create('div','MY STATUS   /   CARE BACK',{fontSize:'14px',letterSpacing:'1.6px',color:'#e9ca8c'}),
    create('div','สมาชิก Premium',{fontWeight:'600',fontSize:'24px',marginTop:'6px'}),
    create('div','ข้อมูลจำลอง · เฉพาะ LINE QA',{fontSize:'15px',color:'#d2dfd8'}));
  const nav=create('div','',{display:'flex',gap:'6px',margin:'18px 0'});
  const body=create('div','',{minHeight:'152px'});
  body.setAttribute('aria-live','polite');
  const labels={check:'ผ่านเกณฑ์วันสมัคร',outside:'นอกช่วงวันสมัคร',eligible:'มีสิทธิ์ +90 วัน',recorded:'มีประวัติรับสิทธิ์ · รอตรวจใบรับ',review:'รอตรวจ',applied:'ได้รับแล้ว',closed:'ปิดรับแล้ว',not_premium:'แพ็กเกจอื่น'};
  function draw(i){
    const c=cases[i];
    [...nav.children].forEach((el,n)=>{
      el.style.background=n===i?'#f5da9b':'#31463f';
      el.style.color=n===i?'#14221e':'white';
      el.setAttribute('aria-pressed',String(n===i));
    });
    body.replaceChildren();
    for(const [name,key] of [['CARE BACK 1+1','onePlusOne'],['Premium +90 วัน','premium90']]){
      const line=create('div','',{borderTop:'1px solid #52665d',padding:'12px 0'});
      line.append(create('div',name,{color:'#c8d7cf',fontSize:'15px'}),
        create('strong',labels[c[key]]||'รอตรวจ',{fontSize:'21px'}));
      body.append(line);
    }
    body.append(create('div',c.premium90==='eligible'?'พบหลักฐานยืนยันยอดทดสอบ · ยังไม่ได้เพิ่มวัน':
      c.premium90==='recorded'?'ไม่เพิ่มวันซ้ำ':c.premium90==='applied'?'ใช้ได้ถึง '+c.expiresAt+' · ไม่เพิ่มวันซ้ำ':'ประวัติยังไม่ครบ · รอตรวจหลักฐาน',
      {fontSize:'15px',color:'#f4d599',marginTop:'5px'}));
  }
  ['เคส 1','เคส 2','เคส 3'].forEach((title,i)=>{
    const tab=create('button',title,{flex:'1',minHeight:'46px',border:'0',borderRadius:'11px',font:'600 16px system-ui'});
    tab.type='button';tab.addEventListener('click',()=>draw(i));nav.append(tab);
  });
  card.append(nav,body);draw(0);
  const login=document.getElementById('login');
  login.before(card);
  card.scrollIntoView({block:'center'});
}

const bookingReturn=${bookingReturn.toString().replace("const u=new URL(value,origin)","const origin=location.origin;const u=new URL(value,origin)")};
const loginRedirectUri=${loginRedirectUri.toString()};
const returnAuditRun=${returnAuditRun.toString()};
const queryReturn=${queryReturn.toString()};
function readBookingReturn(){try{return sessionStorage.getItem("mmd-qa-booking-return-v1");}catch{return null;}}
function qaLoginRedirect(){return loginRedirectUri(location.origin,queryReturn(location.search),readBookingReturn());}
const el = id => document.getElementById(id);
const show = result => { el("result").textContent = JSON.stringify(result, null, 2); };
async function request(path, options) {
  if(path==="/qa/member"||path==="/qa/logout"||path==="/qa/session")showCareBack(null);
  const res = await fetch(path, {credentials:"same-origin", ...(path==="/qa/member"?{headers:{"X-MMD-QA-Care":"status"},cache:"no-store"}:{}), ...options});
  const data = await res.json();
  if(path==="/qa/member"&&res.ok&&data.fixture===true&&data.careBackQa){
    showCareBack(data.careBackQa);delete data.careBackQa;
  }
  if(path!=="/qa/session"||!kenjiReturn()||!res.ok&&data.reason!=="token_expired")show(data);
  if(path==="/qa/session"){
    if(res.ok)sessionStorage.removeItem("mmd-qa-token-refresh");
    else if(kenjiReturn()&&data.reason==="token_expired"){refreshKenji();return false;}
    else if((${recoverExpiredToken.toString()})(data,liff,sessionStorage,qaLoginRedirect()))return false;
  }
  if (path === "/qa/member" && res.ok) {
    if (data.fixture === true && data.member === "MMD-STAGING-CURRENT-01") return true;
    show({error:"qa_fixture_unavailable"});
    return false;
  }
  return res.ok;
}
function run(id, action) {
  el(id).addEventListener("click", async () => {
    try { await action(); } catch { show({ error: "qa_request_failed" }); }
  });
}
const sdkReady = new Promise((resolve, reject) => {
  document.addEventListener("DOMContentLoaded", () => {
    if (!window.liff) return reject(new Error("LIFF SDK unavailable"));
    liff.init({ liffId: document.querySelector("main").dataset.liffId }).then(resolve, reject);
  }, { once: true });
});
function kenjiReturn(){return (queryReturn(location.search)||bookingReturn(readBookingReturn()))==='/qa/kenji-chat/private'}
function refreshKenji(){
 const started=(${recoverExpiredToken.toString()})({reason:"token_expired"},liff,sessionStorage,qaLoginRedirect());
 el("result").textContent=started?"กำลังเข้าสู่ระบบ LINE อีกครั้ง":"เซสชันหมดอายุ กรุณาเปิดลิงก์อีกครั้ง";
 return started;
}
let loginInFlight=null;
function login(source='button') {
  if(loginInFlight)return loginInFlight;
  const trigger=['button','callback'].includes(source)?source:'unknown';
  el('login').disabled=true;
  loginInFlight=(async()=>{
  await sdkReady;
  if (!liff.isLoggedIn()) {
    sessionStorage.setItem("mmd-qa-liff-return", "1");
    liff.login({ redirectUri: qaLoginRedirect() });return true;
  }
  if(kenjiReturn()){
    const exp=Number(liff.getDecodedIDToken?.()?.exp);
    if(Number.isFinite(exp)&&exp<=Date.now()/1000+3)return refreshKenji();
  }
  const target=new URL(queryReturn(location.search)||bookingReturn(readBookingReturn())||location.pathname,location.origin);
  const ok = await request("/qa/session", { method:"POST", headers:{"Content-Type":"application/json","X-QA-Login-Source":trigger,"X-QA-Login-Request":crypto.randomUUID(),"X-QA-Run":returnAuditRun(target.href)||"unlabelled","X-QA-World":target.searchParams.get("world")||"unknown"},
    body: JSON.stringify({ idToken: liff.getIDToken() }) });
  if (ok) {
    const memberVerified = await request("/qa/member",kenjiReturn()?{headers:{}}:undefined);
    el("tools").hidden = !memberVerified;
    return memberVerified;
  }
  return ok||(!kenjiReturn()&&sessionStorage.getItem("mmd-qa-token-refresh")==="1");
  })();
  loginInFlight.then(ok=>{if(!ok){loginInFlight=null;el('login').disabled=false;}},()=>{loginInFlight=null;el('login').disabled=false;});
  return loginInFlight;
}
const switchParams = new URLSearchParams(location.search);
const switchingLine = switchParams.get("switch_line") === "1";
if (switchingLine) el("login").disabled = true;
run("login", ()=>login('button'));
sdkReady.then(async () => {
  if (switchingLine) {
    let redirectUri = qaLoginRedirect();
    if (switchParams.get("intent") === "status" && queryReturn(location.search) === "/my-mmd/") {
      // End the previous MY MMD session before handing this tab to another LINE account.
      const ended = await fetch("/qa/logout", {
        method:"POST", credentials:"same-origin", redirect:"error", cache:"no-store",
        signal:AbortSignal.timeout(10000)
      });
      if (ended.status !== 401 && (!ended.ok || (await ended.json()).ok !== true)) {
        throw new Error("qa_switch_logout_failed");
      }
      // Keep this destination explicit across both LIFF redirects.
      const home = new URL("/member/liff",location.origin);
      home.searchParams.set("intent","status");
      home.searchParams.set("return_to","/my-mmd/entry");
      redirectUri = home.href;
    } else {
      sessionStorage.setItem("mmd-qa-liff-return","1");
    }
    if (liff.isLoggedIn()) liff.logout();
    await liff.login({redirectUri});
    return;
  }
  if (sessionStorage.getItem("mmd-qa-liff-return") === "1") {
    sessionStorage.removeItem("mmd-qa-liff-return");
    if (liff.isLoggedIn()) return login('callback');
  }
}).catch(() => show({ error: "qa_liff_unavailable" }));
run("member", () => request("/qa/member"));
run("upload", async () => {
  const file = el("file").files[0];
  if (!file || file.size > 128) return show({error:"qa_fixture_file_required"});
  const content = await file.text();
  if (content !== ${JSON.stringify(fixtureEvidence)}) return show({error:"qa_fixture_file_required"});
  await request("/qa/payment", {method:"POST", body:content, headers:{"Content-Type":"text/plain"}});
});
run("status", () => request("/qa/payment"));
run("kenji", () => request("/qa/kenji", {method:"POST",body:el("prompt").value}));
run("logout", async () => {
  if (await request("/qa/logout", {method:"POST"})) {
    el("tools").hidden = true;
    loginInFlight = null;
    el("login").disabled = false;
  }
});
`;
