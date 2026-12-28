// A navigation fixture, never a payment token or an assignment.
export const testPath = "/sigil/confirm/job-model?t=qa.PER-1228-01";
export const testEndpoint = "/sigil/model/dashboard/test-job/PER-1228-01";
const origin = "https://mmdbkk.com";
const recipient = "f2e454da52b7199592aab46fb2e9e3c62b1cadf9957cd7bf8b62c94c62501be7";
const expires = Date.parse("2027-01-04T00:00:00+07:00");

export async function testJob(request, liffId) {
  const headers = {
    "cache-control":"private, no-store",
    "referrer-policy":"no-referrer",
    "x-robots-tag":"noindex, nofollow",
    "content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    "content-type":"text/html; charset=utf-8",
  };
  const deny = (status = 403) => new Response("ไม่สามารถเปิดงานทดสอบนี้ได้", {status,headers});
  if (request.url !== origin + testEndpoint) return deny(404);
  if (Date.now() >= expires) return deny(410);
  if (request.method === "GET" || request.method === "HEAD") {
    return new Response(null,{status:302,headers:{...headers,
      location:"https://miniapp.line.me/"+liffId+"/?return_to="+encodeURIComponent(testPath)}});
  }
  if (request.method !== "POST" || request.headers.get("origin") !== origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return deny();
  try {
    const form = new URLSearchParams(await request.text());
    const token = form.get("idToken");
    if (form.size !== 1 || !token || token.length > 8192) return deny();
    const client = liffId.split("-")[0];
    const verified = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      // Workers 2026-01-01 rejects "error". Never forward the token on redirects.
      method:"POST", redirect:"manual", signal:AbortSignal.timeout(8000),
      body:new URLSearchParams({client_id:client,id_token:token}),
    });
    if (!verified.ok) return deny();
    const {sub,aud,iss,exp} = await verified.json();
    if (iss !== "https://access.line.me" || aud !== client || !Number.isFinite(exp) ||
        exp*1000 <= Date.now() || !/^U[0-9a-f]{32}$/i.test(sub)) return deny();
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sub));
    const digest = Array.from(new Uint8Array(bytes), n=>n.toString(16).padStart(2,"0")).join("");
    if (digest !== recipient) return deny();
  } catch { return deny(503); }
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>งานทดสอบ PER-1228-01</title>
<style>body{background:#18191c;color:#fffaf1;margin:0;padding:12vh 6vw;font:17px/1.65 system-ui}
main{max-width:420px;margin:auto}small{color:#dec49b;letter-spacing:.15em}h1{font:40px Georgia;margin:.4em 0}
section{border-block:1px solid #565048;margin:30px 0;padding:22px 0}p{color:#d4d0c9}strong{display:block;font-size:23px}</style>
<main><small>SĪGIL　/　TEST ONLY</small><h1>PER-1228-01</h1>รายละเอียดงานทดสอบ
<section>ผู้รับลิงก์<strong>Per — TEST ONLY</strong></section>เปิดงานทดสอบแล้ว
<p>สำหรับตรวจลิงก์เท่านั้น<br>ไม่มีการรับงานหรือเรียกเก็บเงิน</p></main></html>`,{headers});
}
