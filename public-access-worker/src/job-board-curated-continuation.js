// Shared by the signed TBC and released views. Only public listing fields are rendered.
function modelJobSummary() {
  return `<style>
  .my-job,.my-job *{box-sizing:border-box;overflow-wrap:anywhere}
  .my-job{margin:16px 0;background:#fffcf7;color:#302720;border:1px solid #ded2c3;border-radius:16px;overflow:hidden;text-align:left}
  .my-job dl{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);margin:0 16px}
  .my-job dl div{padding:12px 0}
  .my-job dl div:nth-child(2){border-left:1px solid #e8ded1;padding-left:12px}
  .my-job dl div:last-child{grid-column:1/-1;border-top:1px solid #e8ded1}
  .my-job dt{font-size:14px;color:#685b50}
  .my-job dd{font-size:clamp(17px,5vw,20px);font-weight:700;line-height:1.45;margin:4px 0 0}
  .my-job [data-field=duration]{display:block;font-weight:400;font-size:15px}
  .my-job .pay{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;background:#5f192b;color:#fff8ea}
  .my-job .pay span{flex-shrink:0;font-size:14px}
  .my-job .pay strong{font-size:clamp(20px,6vw,28px);line-height:1.4;color:inherit;text-align:right}
  .my-job .job-name{font-weight:650;padding:14px 16px;border-bottom:1px solid #e8ded1}
  .my-brand{font:600 22px/1.3 Georgia,serif;letter-spacing:.08em;color:#802338;margin-bottom:16px}
  </style>
  <div class="my-job" hidden>
    <div class="job-name" data-field="title"></div>
    <dl>
      <div><dt>วันที่</dt><dd data-field="date"></dd></div>
      <div><dt>เวลาเริ่มงาน</dt><dd><span data-field="time"></span><span data-field="duration"></span></dd></div>
      <div><dt>สถานที่</dt><dd data-field="area"></dd></div>
    </dl>
    <div class="pay"><span>ค่าตอบแทน<br>ตามประกาศ</span><strong data-field="compensation"></strong></div>
  </div>`;
}

function showModelJob(job) {
  const box = document.querySelector(".my-job");
  if (!box || !job) return;
  for (const node of box.querySelectorAll("[data-field]")) {
    const field = node.dataset.field;
    const value = String(job[field] ?? "").trim();
    node.textContent = field === "duration" ? (value ? "ระยะเวลา " + value : "") : value || "รอแจ้ง";
  }
  box.hidden = false;
}

const TRANSFER_ID = /^jbc_[a-f0-9]{32}$/;

// Insert immediately after <head>, before the shell can request its assets.
export function curatedContinuationBootstrap(transferId) {
  const id = TRANSFER_ID.test(String(transferId || "")) ? transferId : "";
  return `<script>(${consumeCuratedToken.toString()})(${JSON.stringify(id)});</script>`;
}

export function curatedContinuationMarkup(transferId) {
  const id = TRANSFER_ID.test(String(transferId || "")) ? transferId : "";
  return `<main><article class="detail curated-continuation" data-curated-continuation>
  <style>
  .curated-continuation{max-width:600px}
  .curated-continuation h1{font-size:26px;line-height:1.4;margin:4px 0 10px}
  .curated-continuation .continuation-intro{font-size:14px;line-height:1.7}
  .curated-continuation form{margin-top:24px}
  .curated-continuation .continuation-consent{display:flex;align-items:flex-start;gap:12px;padding:14px 0;cursor:pointer;font-size:15px;line-height:1.65;font-weight:400}
  .curated-continuation .continuation-consent input{width:22px;height:22px;min-height:0;margin:2px 0 0;flex:none;accent-color:#8f2636}
  .curated-continuation .continuation-ack,.curated-continuation .continuation-retry{width:100%;min-height:48px;cursor:pointer;border:1px solid var(--line);border-radius:9px;padding:10px 14px;font:inherit;font-size:15px}
  .curated-continuation .continuation-ack{background:#8f2636;color:var(--card);border-color:#8f2636!important;margin-top:10px}
  .curated-continuation .continuation-retry{background:transparent;color:var(--ink)}
  .curated-continuation button:disabled{opacity:.6;cursor:default}
  .curated-continuation [data-continuation-status]{font-size:13px;line-height:1.7;margin:12px 0;overflow-wrap:anywhere}
  .curated-continuation [data-continuation-status]:empty{display:none}
  .curated-continuation .continuation-recovery{display:grid;gap:8px;margin-top:12px}
  .curated-continuation .continuation-recovery .back{font-size:13px;margin:0;justify-content:center}
  </style>
  <div class="my-brand">MY - MODEL</div>
  <h1 data-continuation-heading>กำลังเปิดข้อมูล…</h1>
  <p class="continuation-intro" data-continuation-intro hidden>ขอบคุณที่ส่งโปรไฟล์เข้ามา ข้อมูลและรูปเดิมยังอยู่ หากไม่ต้องการให้ติดต่อเรื่องงานอื่น เอาเครื่องหมายถูกออกก่อนกดรับทราบได้ครับ</p>
  ${modelJobSummary()}
  <section data-continuation-body hidden>
    <form data-continuation-form>
      <label class="continuation-consent"><input type="checkbox" checked name="future_matching_consent"><span>ยินยอมให้ MMD ติดต่อและช่วยดูงานอื่นให้ในอนาคต</span></label>
      <button class="continuation-ack" type="submit" data-continuation-ack>รับทราบ</button>
    </form>
  </section>
  <p data-continuation-status role="status" aria-live="polite">กำลังตรวจลิงก์และข้อมูลที่ส่งไว้…</p>
  <div class="continuation-recovery" data-continuation-recovery hidden>
    <button class="continuation-retry" type="button" data-continuation-retry hidden>ลองเปิดข้อมูลอีกครั้ง</button>
    <a class="back" href="/public/api/jobs">กลับไปงานที่เปิดรับ</a>
  </div>
  <script>(()=>{const __name=(value)=>value;(${mountCuratedContinuation.toString()})(${JSON.stringify(id)},${showModelJob.toString()});})();</script>
  </article></main>`;
}

function consumeCuratedToken(id) {
  const marker = { id, error: "" };
  const key = "mmd.job-board.curated." + id;
  try {
    const hash = new URLSearchParams(location.hash.slice(1));
    const supplied = hash.has("t");
    const token = hash.get("t") || "";
    // Strip even malformed fragments before parsing the rest of the document.
    if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
    if (!id) throw Error("invalid_link");
    if (supplied && (token.length < 16 || token.length > 4089 || /[\u0000-\u0020\u007f]/.test(token))) throw Error("missing_token");
    let state;
    try { state = JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { state = {}; }
    if (!state || typeof state !== "object" || Array.isArray(state)) state = {};
    if (supplied) {
      const next = { token, ...(state.operation ? { operation: state.operation } : {}) };
      sessionStorage.setItem(key, JSON.stringify(next));
      if (sessionStorage.getItem(key) !== JSON.stringify(next)) throw Error("storage_unavailable");
    } else if (typeof state.token !== "string" || !state.token) throw Error("missing_token");
  } catch (error) {
    marker.error = ["invalid_link", "missing_token"].includes(error.message) ? error.message : "storage_unavailable";
  }
  window.__mmdCuratedBootstrap = marker;
}

function mountCuratedContinuation(id, showModelJob) {
  const root = document.querySelector("[data-curated-continuation]");
  const q = selector => root.querySelector(selector);
  const heading = q("[data-continuation-heading]");
  const intro = q("[data-continuation-intro]");
  const body = q("[data-continuation-body]");
  const status = q("[data-continuation-status]");
  const form = q("[data-continuation-form]");
  const recovery = q("[data-continuation-recovery]");
  const retry = q("[data-continuation-retry]");
  const key = "mmd.job-board.curated." + id;
  const endpoint = "/public/api/jobs/curated/" + encodeURIComponent(id);
  const limits = { occupation: 160, work_scope: 1500, available_at: 120, note: 1000 };
  let data = null, busy = false, pending = null, readVersion = 0;
  const consentBox = form.elements.namedItem("future_matching_consent");

  function readState() {
    let state;
    try { state = JSON.parse(sessionStorage.getItem(key) || "{}"); } catch { throw Error("storage_unavailable"); }
    if (!state || typeof state.token !== "string" || state.token.length < 16 || state.token.length > 4089 || /[\u0000-\u0020\u007f]/.test(state.token)) throw Error("missing_token");
    return state;
  }
  function saveOperation(operation) {
    const state = readState();
    if (operation) state.operation = operation; else delete state.operation;
    const serialized = JSON.stringify(state);
    try { sessionStorage.setItem(key, serialized); if (sessionStorage.getItem(key) !== serialized) throw Error(); }
    catch { throw Error("storage_unavailable"); }
    pending = operation;
  }
  function validOperation(operation) {
    return operation && typeof operation.operation_id === "string" && /^[a-f0-9-]{36}$/i.test(operation.operation_id)
      && typeof operation.future_matching_consent === "boolean" && operation.extras
      && Object.keys(operation.extras).every(name => Object.hasOwn(limits, name) && typeof operation.extras[name] === "string" && operation.extras[name].length <= limits[name]);
  }
  function lockForm(locked) { form.querySelectorAll("input,textarea,button").forEach(element => { element.disabled = locked; }); }
  function showRecovery(label, allowRetry = true) {
    recovery.hidden = false;
    retry.hidden = !allowRetry;
    retry.textContent = label;
    retry.disabled = busy;
  }
  function safeError(error, hasPending = false) {
    const code = String(error?.code || error?.message || "");
    if (error?.status === 410 || /expired/i.test(code)) return "ลิงก์นี้หมดอายุแล้ว กรุณาเปิดลิงก์ล่าสุดที่ได้รับ";
    if (error?.status === 401 || error?.status === 403 || /missing_token|invalid_link|token_invalid/.test(code)) return "ลิงก์ไม่ครบหรือใช้เปิดข้อมูลนี้ไม่ได้ กรุณาเปิดจากข้อความล่าสุดอีกครั้ง";
    if (code === "storage_unavailable") return "หน้าต่างนี้เก็บรายการที่กำลังส่งไม่ได้ กรุณาเปิดลิงก์เดิมในหน้าต่างปกติแล้วลองอีกครั้ง";
    if (code === "curated_completion_conflict") return "มีคำตอบก่อนหน้ารอยืนยันอยู่ กรุณากลับไปแท็บเดิมเพื่อส่งรายการเดิมอีกครั้ง";
    return hasPending ? "ยังยืนยันผลไม่ได้ รายการเดิมยังอยู่ กดตรวจและส่งรายการเดิมอีกครั้งได้" : "ยังเปิดข้อมูลไม่ได้ กดลองอีกครั้งได้โดยไม่ต้องส่งโปรไฟล์ใหม่";
  }
  async function request(path, options = {}) {
    const state = readState();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(endpoint + path, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", ...options,
        headers: { authorization: "Bearer " + state.token, ...(options.body ? { "content-type": "application/json" } : {}), ...options.headers }, signal: controller.signal });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) throw Object.assign(Error(result.error || "request_failed"), { code: result.error || "request_failed", status: response.status });
      return result;
    } finally { clearTimeout(timer); }
  }
  function completionState(result) {
    const state = result?.completion?.state;
    if (!["pending", "completed", "declined"].includes(state)) throw Error("invalid_response");
    return state;
  }
  function render(result) {
    if (result.transfer_id !== id || !result.profile || typeof result.profile !== "object") throw Error("invalid_response");
    const state = completionState(result);
    data = result;
    showModelJob(result.job);
    heading.textContent = "คิวงานนี้คืนให้แล้ว";
    intro.hidden = false;
    body.hidden = false;
    recovery.hidden = true;
    if (state !== "pending") {
      try { saveOperation(null); } catch { pending = null; }
      form.hidden = true;
      intro.textContent = state === "completed" ? "รับทราบแล้ว MMD เก็บข้อมูลเดิมไว้ หากมีงานที่เหมาะสมจะติดต่อกลับ" : "รับทราบแล้ว คุณยังไม่ต้องรับงานเพิ่มเติม";
      status.textContent = state === "completed" ? "ได้รับความยินยอมให้ช่วยดูงานอื่นต่อแล้ว" : "ยังไม่ได้ให้ความยินยอมสำหรับดูงานอื่นต่อ";
      return;
    }
    form.hidden = false;
    intro.textContent = "ขอบคุณที่ส่งโปรไฟล์เข้ามา ข้อมูลและรูปเดิมยังอยู่ หากไม่ต้องการให้ติดต่อเรื่องงานอื่น เอาเครื่องหมายถูกออกก่อนกดรับทราบได้ครับ";
    consentBox.checked = pending ? pending.future_matching_consent === true : true;
    lockForm(!!pending || busy);
    status.textContent = pending ? "มีรายการเดิมรอยืนยัน ข้อมูลถูกเก็บไว้ในแท็บนี้แล้ว" : "";
    if (pending) showRecovery("ตรวจและส่งรายการเดิมอีกครั้ง");
  }
  async function load() {
    const version = ++readVersion;
    retry.disabled = true;
    try {
      const result = await request("/data");
      if (version !== readVersion) return false;
      const operation = readState().operation;
      if (operation && !validOperation(operation)) throw Error("stored_operation_invalid");
      pending = operation || null;
      render(result);
      return true;
    } catch (error) {
      if (version !== readVersion) return false;
      if (!data) { heading.textContent = "เปิดข้อมูลยังไม่สำเร็จ"; body.hidden = true; intro.hidden = true; }
      status.textContent = safeError(error, !!pending);
      const terminal = [401, 403, 410].includes(error.status) || /missing_token|invalid_link|storage_unavailable/.test(error.message);
      showRecovery("ลองเปิดข้อมูลอีกครั้ง", !terminal);
      return false;
    } finally { retry.disabled = busy; }
  }
  async function sendOperation(operation) {
    if (busy) return;
    busy = true;
    lockForm(true);
    retry.disabled = true;
    status.textContent = "กำลังบันทึกคำตอบ…";
    try {
      await request("/complete", { method: "POST", body: JSON.stringify(operation) });
      // Read back the authoritative outcome; a successful transport alone is not a saved UI state.
      await load();
    } catch (error) {
      if (error.status === 409 && await load() && completionState(data) !== "pending") return;
      status.textContent = safeError(error, true);
      showRecovery("ตรวจและส่งรายการเดิมอีกครั้ง", ![401, 403, 410].includes(error.status) && error.code !== "curated_completion_conflict");
    } finally {
      busy = false;
      lockForm(!!pending);
      retry.disabled = false;
    }
  }
  async function choose(consent) {
    if (busy || pending || !data || completionState(data) !== "pending") return;
    try {
      const operation = { operation_id: crypto.randomUUID(), future_matching_consent: consent, extras: {} };
      saveOperation(operation);
      await sendOperation(operation);
    } catch (error) {
      status.textContent = safeError(error, !!pending);
      if (!pending) lockForm(false);
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); choose(consentBox.checked); });
  retry.addEventListener("click", async () => {
    if (busy) return;
    if (await load() && pending && completionState(data) === "pending") await sendOperation(pending);
  });
  const bootstrap = window.__mmdCuratedBootstrap;
  if (!bootstrap || bootstrap.id !== id || bootstrap.error) {
    heading.textContent = "ลิงก์นี้เปิดข้อมูลไม่ได้";
    status.textContent = safeError(Error(bootstrap?.error || "missing_token"));
    showRecovery("", false);
    return;
  }
  load();
}

export function queuePage(event, transfer) {
  // Token remains in the fragment and is consumed before loading anything else; no third-party assets.
  const path = "/public/api/jobs/curated-queue/" + event + "/" + transfer;
  const body = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>MY - MODEL · ขอเช็กคิว</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3efe8;color:#302720;font:16px/1.55 system-ui,sans-serif}
main{max-width:480px;margin:auto;padding:22px 16px calc(22px + env(safe-area-inset-bottom))}
h1{font-size:25px;margin:0}p{margin:8px 0;overflow-wrap:anywhere}#brief{white-space:pre-wrap}
#status{color:#802338;font-weight:600}.note{font-size:14px;color:#685b50;margin:16px 0}
button{width:100%;margin-bottom:10px;padding:14px;border:1px solid #802338;background:#802338;color:#fff;font:650 16px system-ui;border-radius:11px;cursor:pointer}
button+button{background:transparent;color:#802338}button:disabled{opacity:.55}[hidden]{display:none!important}
</style></head><body><main><div class="my-brand">MY - MODEL</div>
<h1>ขอเช็กคิว</h1><p id="status" role="status">กำลังตรวจลิงก์…</p>
${modelJobSummary()}
<section id="details" hidden><p id="brief" hidden></p>
<p class="note">การตอบว่างยังไม่ล็อกคิวหรือยืนยันงาน กรุณารอ MMD ติดต่อกลับอีกครั้ง</p>
<button id="yes">ว่างและสะดวกรับงาน</button><button id="no">ไม่สะดวก</button></section></main><script>
(()=>{const path=${JSON.stringify(path)},key="mmd.queue."+path,q=id=>document.getElementById(id);let token;
try{const hash=new URLSearchParams(location.hash.slice(1));token=hash.get("t")||sessionStorage.getItem(key);history.replaceState(null,"",location.pathname);if(!token)throw Error();sessionStorage.setItem(key,token)}catch{q("status").textContent="ลิงก์ไม่สมบูรณ์ กรุณาขอลิงก์ใหม่";return}
const api=async(body)=>{const r=await fetch(path+"/response",{method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error();return r.json()};
const __name=value=>value,showModelJob=${showModelJob.toString()};
const show=data=>{q("status").textContent=data.availability?(data.availability.available?"รับทราบว่าสะดวกแล้วครับ กรุณารอ MMD ยืนยันงานอีกครั้ง":"รับทราบว่าไม่สะดวกแล้วครับ ขอบคุณที่แจ้ง MMD"):"กรุณาตรวจวันและเวลางาน";showModelJob(data.job);q("brief").textContent=data.job.brief?"บรีฟจากประกาศงาน\\n"+data.job.brief:"";q("brief").hidden=!data.job.brief;q("details").hidden=!!data.availability;};
api().then(show).catch(()=>q("status").textContent="ลิงก์หมดอายุหรือเปิดไม่ได้ กรุณาติดต่อ MMD");
for(const [id,value] of [["yes",true],["no",false]])q(id).onclick=async()=>{q("yes").disabled=q("no").disabled=true;try{show(await api({available:value}))}catch{q("status").textContent="ยังบันทึกไม่ได้ กรุณาตรวจลิงก์อีกครั้ง";q("yes").disabled=q("no").disabled=false}};
})();</script></body></html>`;
  return new Response(body, {headers: {"content-type":"text/html; charset=utf-8","cache-control":"private, no-store","referrer-policy":"no-referrer","x-robots-tag":"noindex,nofollow","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
