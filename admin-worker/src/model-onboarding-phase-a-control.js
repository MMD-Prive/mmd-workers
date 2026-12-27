const PAGE_PATH = "/internal/admin/model-onboarding-control";
const API_PATH = "/v1/admin/model-onboarding/control";
const CONTROL_OBJECT_NAME = "phase-a:control:v1";
const OWNER_ROLES = new Set(["owner", "super_admin", "superadmin"]);
const ALLOWED_ORIGINS = new Set(["https://mmdbkk.com", "https://www.mmdbkk.com"]);

const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);

export function isModelOnboardingControlRequest(path, method) {
  return (path === PAGE_PATH && ["GET", "HEAD"].includes(method))
    || (path === API_PATH && ["GET", "HEAD", "POST"].includes(method));
}

async function csrfToken(actor) {
  const input = `model-onboarding-control:${clean(actor?.nonce, 300)}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function json(payload, status = 200) {
  return Response.json(payload, { status, headers: { "cache-control": "no-store, private", "content-type": "application/json; charset=utf-8" } });
}

function sameOrigin(request) {
  const url = new URL(request.url);
  return ALLOWED_ORIGINS.has(url.origin) && request.headers.get("origin") === url.origin;
}

async function controlStub(env) {
  const namespace = env.MODEL_ACTIVATION_COORDINATOR;
  if (!namespace?.idFromName || !namespace?.get) return null;
  return namespace.get(namespace.idFromName(CONTROL_OBJECT_NAME));
}

export async function handleModelOnboardingControl(request, env, actor) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method.toUpperCase();
  if (!actor?.id || !OWNER_ROLES.has(clean(actor.role, 80).toLowerCase()) || !actor.nonce) {
    return json({ ok: false, error: "owner_required" }, 403);
  }
  const stub = await controlStub(env);
  if (!stub) return json({ ok: false, error: "application_control_unavailable" }, 503);
  const token = await csrfToken(actor);
  if (path === PAGE_PATH) {
    if (method === "HEAD") return new Response(null, { status: 200, headers: { "cache-control": "no-store, private" } });
    return new Response(pageHtml(), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private", "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" } });
  }
  if (method === "POST") {
    if (!sameOrigin(request)) return json({ ok: false, error: "forbidden_origin" }, 403);
    if (request.headers.get("x-mmd-csrf") !== token) return json({ ok: false, error: "csrf_invalid" }, 403);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return json({ ok: false, error: "json_required" }, 415);
    const input = await request.json().catch(() => null);
    if (!input || typeof input.accepting_new_applications !== "boolean") return json({ ok: false, error: "control_invalid" }, 400);
    const response = await stub.fetch("https://model-activation.internal/phase-a-control", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accepting_new_applications: input.accepting_new_applications, changed_by: actor.id }),
    });
    return new Response(response.body, { status: response.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, private" } });
  }
  const response = await stub.fetch("https://model-activation.internal/phase-a-control", { method: "GET" });
  const data = await response.json().catch(() => ({}));
  return json(response.ok ? { ...data, csrf_token: token } : { ok: false, error: "application_control_unavailable" }, response.ok ? 200 : 503);
}

function pageHtml() {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>MMD OS · Model Applications</title><style>*{box-sizing:border-box}body{margin:0;background:#f7f1e7;color:#171613;font:16px/1.6 Manrope,"Noto Sans Thai",system-ui,sans-serif}main{max-width:680px;margin:auto;padding:32px 20px}a{color:#171613}article{margin-top:24px;padding:24px;border:1px solid #d7ccba;border-radius:20px;background:#fffaf2;box-shadow:0 16px 40px #4a3a2112}h1{font-size:clamp(30px,8vw,46px);line-height:1.08}button{min-height:48px;border:0;border-radius:12px;padding:12px 18px;background:#171613;color:white;font:inherit;font-weight:800;cursor:pointer}button.secondary{background:#efe5d5;color:#171613;border:1px solid #d7ccba}button:disabled{opacity:.55}.actions{display:flex;gap:10px;flex-wrap:wrap}.meta{color:#6e6558;font-size:14px}#status[aria-busy=true]{opacity:.6}</style></head><body><main><a href="/internal/admin/dashboard">← MMD OS</a><p class="meta">โมเดล &amp; สตูดิโอ</p><h1>การรับสมัครโมเดล</h1><p>ควบคุมเฉพาะผู้สมัครใหม่ที่ยืนยัน LINE แล้ว ผู้ที่ผูก Model อยู่แล้วจะเข้าดashboardตามเดิม</p><article><h2 id="state">กำลังอ่านสถานะ…</h2><p id="meta" class="meta"></p><div class="actions"><button id="open">เปิดรับใบสมัครใหม่</button><button id="pause" class="secondary">พักรับใบสมัครใหม่</button></div><p id="status" role="status" aria-live="polite"></p></article></main><script>(()=>{"use strict";let csrf="";const $=id=>document.getElementById(id);async function load(){const r=await fetch("${API_PATH}",{credentials:"same-origin",cache:"no-store"}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"โหลดสถานะไม่สำเร็จ");csrf=d.csrf_token;$("state").textContent=d.accepting_new_applications?"กำลังเปิดรับใบสมัคร":"พักรับใบสมัครอยู่";$("meta").textContent=d.changed_at?"เปลี่ยนล่าสุด "+new Date(d.changed_at).toLocaleString("th-TH")+" โดย "+(d.changed_by||"—"):"ค่าเริ่มต้น: พักรับใบสมัคร"}async function setState(value){for(const b of document.querySelectorAll("button"))b.disabled=true;$("status").textContent="กำลังบันทึก…";try{const r=await fetch("${API_PATH}",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json","x-mmd-csrf":csrf},body:JSON.stringify({accepting_new_applications:value})}),d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"บันทึกไม่สำเร็จ");$("status").textContent="บันทึกแล้ว";await load()}catch(e){$("status").textContent=e.message}finally{for(const b of document.querySelectorAll("button"))b.disabled=false}}$("open").onclick=()=>setState(true);$("pause").onclick=()=>setState(false);load().catch(e=>{$("state").textContent="อ่านสถานะไม่ได้";$("status").textContent=e.message})})();</script></body></html>`;
}
