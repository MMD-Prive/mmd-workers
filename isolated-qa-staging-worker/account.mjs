import {readPointsSummary} from "./points.mjs";
import base from "./kenji41-entry.mjs";
import { fixtures, fixture } from "./cases.mjs";
const host = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const noStore = {"cache-control":"no-store"};
const key = "my-status-qa/selected-case-v1";
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.origin === "https://line-status-qa.internal" && url.pathname === "/resolve" && req.method === "POST") {
      const submitted = await req.json().catch(() => null);
      if (!/^(?:U[a-f0-9]{32})$/i.test(env.QA_LINE_SUBJECT || "") ||
          submitted?.line_user_id !== env.QA_LINE_SUBJECT || env.QA_ENABLED !== "true")
        return Response.json({ok:false},{status:403,headers:noStore});
      const selected = await env.QA_STORAGE.get(key);
      return Response.json({ok:true, scenario:(await selected?.text()) || "active"}, {headers:noStore});
    }
    if (url.origin !== host || url.pathname !== "/qa/my-status") return base.fetch(req,env,ctx);
    if (!["GET","POST"].includes(req.method) || req.method === "POST" && req.headers.get("Origin") !== host)
      return new Response(null,{status:403,headers:noStore});
    const result = await base.fetch(new Request(host+"/qa/fixture/evidence",{
      headers:{Cookie:req.headers.get("cookie") || ""},
    }),env,ctx);
    if (result.status !== 200 || await result.text() !== "MMD QA PAYMENT EVIDENCE — SYNTHETIC ONLY\n") {
      if (req.method === "GET" && result.status === 401) return Response.redirect(host+"/member/liff",303);
      return new Response(null,{status:403,headers:noStore});
    }
    if (req.method === "POST") {
      const body = await req.text();
      const params = new URLSearchParams(body);
      const name = params.get("scenario");
      if (body.length > 60 || !fixtures.includes(name)) return new Response(null,{status:400,headers:noStore});
      await env.QA_STORAGE.put(key,name);
      return Response.redirect(host+"/qa/my-status",303);
    }
    const selected = (await (await env.QA_STORAGE.get(key))?.text()) || "active";
    const data = fixture(selected);
    if (!data) return new Response(null,{status:503,headers:noStore});
    const labels = {active:"สมาชิกปัจจุบัน",expired:"สมาชิกหมดอายุ",prospect:"ลูกค้าที่สนใจ"};
    const d = data.membership?.expire_at || "ไม่มีวันหมดอายุสมาชิก";
    const read = path => base.fetch(new Request(host + path, {
      headers: {Cookie: req.headers.get("cookie") || ""},
    }), env, ctx);
    const pts = (await readPointsSummary(read)).replace(/[<>&"']/g, c => "&#" + c.charCodeAt(0) + ";");
    const history = data.service_history.dates.join(" / ") || "ยังไม่พบรายการที่ยืนยัน";
    return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><title>MY MMD staging · MY STATUS</title>
<main><h1>MY MMD staging · MY STATUS</h1><p>ข้อมูลบัญชีทดสอบสำหรับเทียบคำตอบ LINE</p>
<form method="post"><label>สถานะทดสอบ <select name="scenario">${fixtures.map(k=>`<option value="${k}"${k===selected?" selected":""}>${labels[k]}</option>`).join("")}</select></label> <button>เลือกสถานะ</button></form>
<h2>${labels[selected]}</h2><dl><dt>วันหมดอายุ</dt><dd>${d}</dd><dt>Points</dt><dd>${pts}</dd><dt>ประวัติการใช้บริการ</dt><dd>${history}</dd></dl></main></html>`,{headers:{...noStore,"content-type":"text/html; charset=utf-8","content-security-policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
  }
};
