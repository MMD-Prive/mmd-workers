import {createVerifyFoldQaRelease} from './worker-release.mjs';
import {modelPrivate,modelPrivateEnabled,readFoldPrivateJobs} from './private-handoff/served-adapter.mjs';
import loginNextView from './login-next-view.mjs';
import {adaptQaProfile} from './lvmax-qa-adapter.mjs';
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// Test-only QA copy. Do not package model fee records in the offline harness.
var public_model_fees_server_default = [];

// ../public-model-fees.server.mjs
function publicFeesForVerifiedModel(verifiedModelId) {
  if (!verifiedModelId) return { status: 401 };
  const rates = public_model_fees_server_default.filter((row) => row.status === "approved" && row.model_id === verifiedModelId).map(({ public_format, duration_minutes, model_fee_thb, city, currency }) => ({ public_format, duration_minutes, model_fee_thb, city, currency }));
  return { status: 200, rates };
}
__name(publicFeesForVerifiedModel, "publicFeesForVerifiedModel");

// worker.mjs
var path = "/sigil/model/console";
var host = "my-model-developing-console-qa.malemodel-bkk.workers.dev";
var headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "X-Content-Type-Options": "nosniff", "Vary": "Cookie" };
function json(status, data, extra) {
  return Response.json(data, { status, headers: { ...headers, ...extra } });
}
__name(json, "json");
var enc = new TextEncoder();
async function digest(s) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(digest, "digest");
async function mac(key, s) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(mac, "mac");
const lineVerifyReasons = new Map([
  ["Invalid IdToken.", "invalid_id_token"],
  ["Invalid IdToken Issuer.", "issuer_mismatch"],
  ["IdToken expired.", "expired"],
  ["Invalid IdToken Audience.", "audience_mismatch"],
  ["Invalid IdToken Nonce.", "nonce_mismatch"],
  ["Invalid IdToken Subject Identifier.", "subject_mismatch"],
]);

import { requestLink } from './developing-request.mjs';
async function exchange(req, env) {
  if (req.headers.get("origin") !== "https://" + host) return json(403, { error: "origin" });
  if (!env.QA_SESSION_KEY) return json(503, { error: "session_unavailable" });
  const body = await req.json().catch(() => null);
  if (typeof body?.idToken !== "string" || body.idToken.length > 8192 || !body.idToken) return json(400, { error: "identity_required" });
  const r = await fetch("https://api.line.me/oauth2/v2.1/verify", { method: "POST", body: new URLSearchParams({ id_token: body.idToken, client_id: "2010864852" }), redirect: "manual", signal: AbortSignal.timeout(5e3) });
  if (!r.ok) {
    const failure = await r.json().catch(() => null);
    const reason = lineVerifyReasons.get(failure?.error_description) ?? "unknown";
    console.warn({ line_verify_http_status: r.status, line_verify_reason: reason });
    const recovery = r.status === 400 && reason === "expired"
      ? { "X-QA-ID-Token": "expired" } : {};
    return json(r.status >= 500 ? 503 : 401, { error: "verification_failed" }, recovery);
  }
  const v = await r.json();
  const now = Math.floor(Date.now() / 1e3);
  if (v.aud !== "2010864852" || v.iss !== "https://access.line.me" || !Number.isSafeInteger(v.exp) || v.exp <= now || !/^U[0-9a-f]{32}$/.test(v.sub)) return json(401, { error: "invalid_identity" });
  const ref = await mac(env.QA_SESSION_KEY, "QA-account:" + v.sub);
  const linkRequest = body.requestLink === true ? await requestLink(env, v.name, ref, req.headers.get('User-Agent')) : null;
  const ttl = Math.min(v.exp - now, 900);
  const payload = ref + "." + (now + ttl);
  const signature = await mac(env.QA_SESSION_KEY, payload);
  return json(200, { ok: true, ...(linkRequest ? {linkRequest} : {}) }, { "Set-Cookie": "__Host-modelqa=" + payload + "." + signature + "; Max-Age=" + ttl + "; Path=/; Secure; HttpOnly; SameSite=Lax" });
}
__name(exchange, "exchange");
async function readModelSession(req, env) {
  const match = (req.headers.get("cookie") || "").match(/(?:^|;\s*)__Host-modelqa=([0-9a-f]{64})\.(\d{1,12})\.([0-9a-f]{64})(?:;|$)/);
  if (!match || !env.QA_SESSION_KEY || Number(match[2]) <= Date.now() / 1e3) return {error:'session_required',status:401};
  if (await digest(await mac(env.QA_SESSION_KEY, match[1] + "." + match[2])) !== await digest(match[3])) return {error:'invalid_session',status:401};
  const ref = match[1].slice(0, 32);
  const modelId = env.QA_MODEL_BY_REF?.[ref];
  if (typeof modelId !== "string") return {error:'model_link_pending',status:403,reference:ref,accountRef:match[1]};
  return {modelId,accountRef:match[1]};
}
async function profile(req, env, includePrivate = false) {
  const session = await readModelSession(req,env);
  if (session.error) return json(session.status,{error:session.error});
  const {modelId} = session;
  try {
    let jobs = await env.MODEL_JOBS_QA.jobs(modelId);
    if (includePrivate && Array.isArray(jobs)) {
      jobs = jobs.concat(await readFoldPrivateJobs(env, modelId));
    }
    const model = {jobs,public_model_fees:publicFeesForVerifiedModel(modelId).rates};
    if (modelPrivateEnabled(env,modelId)) model.private_jobs_enabled = true;
    return json(200,{ok:true,model});
  } catch { return json(503,{error:'jobs_unavailable'}); }
}
__name(profile, "profile");
const html = `<!doctype html><html lang="th">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MY MODEL · Login Next Version · QA</title>
<style>
 body{margin:0;background:#121418;color:#f3eddd;font:17px/1.55 system-ui}
 main{max-width:32rem;margin:auto;padding:2rem 1.25rem}
 h1{font-size:1.65rem;margin:.25rem 0}
 h2{font-size:1.1rem}
 p{margin:.75rem 0}
 button{min-height:48px;width:100%;padding:.6rem 1rem;border:0;border-radius:8px;background:#dfc58d;color:#17130c;font:inherit;font-weight:700}
 button:disabled{opacity:.6}
 button:focus-visible{outline:2px solid white;outline-offset:4px}
 #reference{display:block;overflow-wrap:anywhere;user-select:all;background:#24262a;padding:.75rem;border-radius:8px;margin:.75rem 0}
 #reference-box{margin-top:1.5rem}
#mmd-model-welcome-v2[hidden],#details[hidden]{display:none!important}
 #details{max-width:42rem;margin:1rem auto;padding:1.5rem;background:oklch(0.959 0.007 81);color:oklch(0.223 0.009 318);border-radius:20px}
 #details h2{font-size:1.6rem}
 #details p{padding:1rem;border:1px solid oklch(0.869 0.013 75);border-radius:12px;background:oklch(0.98 0.006 85)}
</style>
<section id="qa-verification">
 <p id="intro">ยืนยัน LINE เพื่อดูงานของคุณบน MY MODEL QA</p>
 <button id="verify" type="button" disabled>ยืนยันผ่าน LINE</button>
 <p id="status" role="status">กำลังเตรียม LINE…</p>
 <section id="reference-box" hidden aria-labelledby="reference-title">
  <h2 id="reference-title">รหัสอ้างอิงของคุณ</h2>
  <p>ส่งรหัส 32 ตัวนี้ให้เปอร์ในแชตเดิม เพื่อเปิดให้บัญชีของคุณดูงานในแอปทดสอบ</p>
  <code id="reference"></code>
  <button id="copy" type="button">คัดลอกรหัส</button>
 </section>
 <noscript>เปิดลิงก์เดิมจากแชต LINE บนมือถือเพื่อยืนยันบัญชี</noscript>
</section>
${loginNextView}
<style>body:has(#mmd-model-welcome-v2) > #details:not([hidden]){display:block!important}</style>
<section id="details" aria-label="งานของฉัน" hidden></section>
<script defer src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
<script defer src="/console-qa.js"></script>
</html>`;

function start(adaptProfile) {
 const intro = document.querySelector('#intro');
 const verify = document.querySelector('#verify');
 const status = document.querySelector('#status');
 const box = document.querySelector('#reference-box');
 const reference = document.querySelector('#reference');
 const details = document.querySelector('#details');
 async function initialize() {
  verify.disabled = true;
  try {
   await liff.init({liffId:'2010864852-MuzunIKU'});
   status.textContent = '';
   return true;
  } catch {
   status.textContent = 'เปิด LINE ไม่สำเร็จ ลองกดปุ่มอีกครั้ง หรือเปิดลิงก์เดิมจากแชต LINE บนมือถือ';
   return false;
  } finally {
   verify.disabled = false;
  }
 }
 const retryKey = 'my-model-qa:resume-expired';
 function hasPendingRetry() {
  try {
   const value = sessionStorage.getItem(retryKey);
   if (value == null) return false;
   const age = Date.now() - Number(value);
   if (age >= 0 && age < 10 * 60 * 1000) return true;
   sessionStorage.removeItem(retryKey);
  } catch { /* Normal sign-in also works without session storage. */ }
  return false;
 }
 let busy = false;
 let leaving = false;
 let ready = initialize();
 async function verifyAccount(retrying) {
  if (busy || leaving) return;
  busy = true;
  verify.disabled = true;
  try {
   if (!(await ready)) {
    if (retrying) return;
    ready = initialize();
    if (!(await ready)) return;
   }
   verify.disabled = true;
   status.textContent = 'กำลังยืนยัน LINE…';
   if (!liff.isLoggedIn()) {
    if (retrying || liff.isInClient()) throw Error('login_required');
    liff.login();
    status.textContent = 'กลับมาหน้านี้แล้วกดปุ่มอีกครั้งเพื่อดูรหัส';
    return;
   }
   const token = liff.getIDToken();
   if (!token) throw Error('identity_required');
   if (leaving) return;
   const pending = hasPendingRetry();
   if (retrying && !pending) return;
   if (pending) {
    retrying = true;
    sessionStorage.removeItem(retryKey);
   }
   const exchange = await fetch('/v1/model/liff/exchange', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({idToken:token})
   });
   if (!retrying && exchange.status === 401 && exchange.headers.get('X-QA-ID-Token') === 'expired') {
    sessionStorage.setItem(retryKey, String(Date.now()));
    try {
     if (liff.isInClient()) {
      location.reload(); // LIFF obtains the ID token during initialization.
     } else {
      liff.logout();
      liff.login({redirectUri: location.origin + '/sigil/model/console'});
     }
     leaving = true;
     status.textContent = 'กำลังขอการยืนยันใหม่จาก LINE…';
    } catch (error) {
     sessionStorage.removeItem(retryKey);
     throw error;
    }
    return;
   }
   if (!exchange.ok) throw Error('exchange_failed');
   const response = await fetch('/v1/model/profile', {cache:'no-store'});
   const data = await response.json();
   if (response.status === 403 && data.error === 'model_link_pending' &&
       /^[a-f0-9]{32}$/.test(data.reference ?? '')) {
    reference.textContent = data.reference;
    box.hidden = false;
    status.textContent = 'ยืนยัน LINE แล้ว ส่งรหัสด้านล่างให้เปอร์ได้เลย';
   } else {
    if (!response.ok) throw Error('profile_failed');
    const dashboard = adaptProfile(data);
    const heading = document.createElement('h2');
    heading.textContent = 'งานของฉัน';
    details.append(heading);
    const foldLink = document.createElement('a');
    foldLink.href = '/sigil/model/console/fold';
    foldLink.textContent = 'เปิด Dashboard';
    details.append(foldLink);
    if (dashboard.canOpenPrivateJobs) {
     const privateMenu = document.createElement('a');
     privateMenu.href = '/sigil/model/console/private-jobs';
     privateMenu.textContent = 'งาน Private ของฉัน';
     details.append(privateMenu);
    }
    for (const item of dashboard.jobs) {
     const row = document.createElement('p');
     row.textContent = [item.sessionId, item.format, item.city,
      item.durationMinutes / 60 + ' ชม.',
      typeof item.modelFeeThb === 'number' ? item.modelFeeThb.toLocaleString('th-TH') + ' บาท' : 'ยังไม่มีค่ารับงาน', item.status].join(' · ');
     details.append(row);
    }
    const rates = document.createElement('p');
    rates.textContent = dashboard.publicRates.map(rate => [
     rate.public_format, rate.city, rate.duration_minutes / 60 + ' ชม.',
     'ค่ารับงาน ' + rate.model_fee_thb.toLocaleString('th-TH') + ' บาท'
    ].join(' · ')).join(' / ') || 'ยังไม่มีค่ารับงานที่อนุมัติสำหรับบัญชีนี้';
    details.append(rates);
    const history = document.createElement('p');
    history.textContent = 'ประวัติงาน · ยังไม่พร้อมบน QA';
    details.append(history);
    details.hidden = false;
    document.querySelector('#mmd-model-welcome-v2').hidden = true;
    status.textContent = 'เข้าสู่ MY MODEL แล้ว';
   }
   intro.hidden = true;
   verify.hidden = true;
  } catch {
   status.textContent = retrying ? 'ยืนยันครั้งที่สองไม่สำเร็จ กรุณาเปิด MY MODEL ใหม่เมื่อต้องการลองอีกครั้ง' :
    'ยืนยันไม่สำเร็จ กดปุ่มเดิมเพื่อลองอีกครั้ง';
  } finally {
   busy = false;
   verify.disabled = leaving;
  }
 }
 verify.addEventListener('click', () => verifyAccount(false));
 ready.then(initialized => {
  if (initialized && hasPendingRetry()) return verifyAccount(true);
 });
 document.querySelector('#copy').addEventListener('click', async () => {
  try {
   await navigator.clipboard.writeText(reference.textContent);
   status.textContent = 'คัดลอกรหัสแล้ว กลับไปวางในแชตกับเปอร์ได้เลย';
  } catch {
   status.textContent = 'แตะค้างที่รหัส เลือกคัดลอก แล้วส่งให้เปอร์ในแชตเดิม';
  }
 });
 window.addEventListener('pagehide', () => {
  leaving = true;
  reference.textContent = '';
  box.hidden = true;
  details.replaceChildren();
  details.hidden = true;
 });
 window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
 });
}

var worker_default = { async fetch(req, env) {
  const u = new URL(req.url);
  if (u.hostname !== host) return json(404, {});
  try {
    const privatePage = await modelPrivate(req,env,readModelSession);
    if (privatePage) return privatePage;
    if (req.method === "GET" && (u.pathname === path || u.pathname === path + "/")) return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
    if (req.method === "GET" && u.pathname === "/console-qa.js") return new Response("(" + start.toString() + ")(" + adaptQaProfile.toString() + ")", { headers: { ...headers, "Content-Type": "application/javascript" } });
    if (req.method === "POST" && u.pathname === "/v1/model/liff/exchange") return await exchange(req, env);
    if (req.method === "GET" && u.pathname === "/v1/model/profile") return await profile(req, env);
    return json(404, {});
  } catch {
    return json(503, { error: "qa_unavailable" });
  }
} };
export {VerifyFoldDevelopingQueue} from './worker-release.mjs';
// Only the in-memory local harness supplies a profile preview adapter.
export function createQaWorker(preview = null) {
  return createVerifyFoldQaRelease(worker_default, readModelSession, 'https://' + host, {
    fetch: (request, env) => profile(request, env, true),
  }, preview);
}
export default createQaWorker();
//# sourceMappingURL=worker.js.map
