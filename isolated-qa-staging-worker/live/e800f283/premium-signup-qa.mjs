import { premiumVerifySandbox, verifyCases } from "./premium-official-verify-sandbox.mjs";

const signup = "/qa/premium-signup";
const status = "/qa/my-status";
const headers = {
  "Cache-Control": "private, no-store",
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
};
const date = new Intl.DateTimeFormat("th-TH", {timeZone:"Asia/Bangkok", dateStyle:"long", timeStyle:"medium"});

function render(title, body) {
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;background:#fbf5ed;color:#25181c;font:16px/1.65 system-ui,sans-serif}main{max-width:480px;margin:auto;padding:34px 24px}small,strong,a{color:#74142d}h1{font-size:2rem;line-height:1.2;margin:12px 0}dl{border-top:1px solid #b79871;padding-top:16px}dt{margin-top:12px}dd{margin:0;font-weight:650}button{background:#74142d;color:white;font:inherit;padding:10px 16px;border:0;border-radius:5px}form{margin:14px 0}</style>
<main><small>SĪGIL · QA · ข้อมูลจำลอง</small><h1>${title}</h1>${body}</main></html>`, {headers});
}

export async function premiumSignupQa(request, store, sessionId) {
  const url = new URL(request.url);
  const scenario = url.searchParams.get("premium_case");
  const readStatus = url.pathname === status;
  const redirect = (path, name) => new Response(null, {status:303, headers:{
    "Cache-Control":"no-store", Location:`${path}?premium_case=${name}`,
  }});
  const form = (path, name, label) => `<form method="post" action="${path}?premium_case=${name}"><button>${label}</button></form>`;
  if (!readStatus && request.method === "GET" && scenario === null) {
    return render("สมัคร Premium · ทดสอบ", `<p>เลือกเคสจำลองเพื่อเทียบผลก่อนและหลังเวลาปิดรับสิทธิ์</p>
${form(signup + "/start","before","เริ่มเคสก่อน cutoff")}
${form(signup + "/start","after","เริ่มเคสหลัง cutoff")}`);
  }
  if (!verifyCases.has(scenario)) return new Response(null, {status:404, headers});
  const sandbox = premiumVerifySandbox(store, sessionId, scenario);
  if (request.method === "POST" && !readStatus) {
    if (url.pathname === signup + "/start") {
      await sandbox.start();
      return redirect(signup, scenario);
    }
    if (url.pathname === signup + "/confirm") {
      if (!await sandbox.confirm()) return new Response(null, {status:409, headers});
      return redirect(status, scenario);
    }
  }
  if (request.method !== "GET") return new Response(null, {status:405, headers});
  if (!readStatus) {
    if (!await sandbox.pending()) return new Response(null, {status:404, headers});
    return render("สมัคร Premium · รอยืนยัน", `<p>รายการ QA · ไม่มีการเรียกเก็บเงิน</p>
${form(signup + "/confirm",scenario,"ยืนยันยอดใน Official Verify sandbox")}`);
  }
  const saved = await sandbox.status();
  if (!saved) return new Response(null, {status:404, headers});
  const {audit, grant, term, replayed} = saved;
  const cutoffLabel = scenario === "before" ? "ก่อน cutoff" : "หลัง cutoff";
  return render("My Status · Premium", `<p>Official Verify sandbox · ${cutoffLabel}</p><dl>
<dt>รายการสมัคร</dt><dd>${audit.paymentRef}</dd>
<dt>ยืนยันยอดตามเวลาไทย</dt><dd>${date.format(audit.confirmedAt)}.${String(audit.confirmedAt % 1000).padStart(3,"0")} น.</dd>
<dt>วันหมดอายุปกติ</dt><dd>${date.format(Date.parse(term.baseExpiry))} น.</dd>
<dt>โบนัส CARE BACK</dt><dd><strong>${grant ? "+" + grant.days : "0"} วัน</strong></dd>
<dt>วันหมดอายุที่มีผล</dt><dd>${date.format(Date.parse(term.effectiveExpiry))} น.</dd>
<dt>ใบรับการยืนยัน</dt><dd style="overflow-wrap:anywhere">${audit.id}</dd>
<dt>จำนวนใบรับโบนัส</dt><dd>${grant ? 1 : 0}</dd>
</dl>${replayed ? "<p>ยืนยันซ้ำแล้ว · ใช้ใบรับเดิม</p>" : ""}
${form(signup + "/confirm",scenario,"ทดสอบยืนยันซ้ำ")}<a href="${signup}">กลับไปเลือกเคสทดสอบ</a>`);
}
