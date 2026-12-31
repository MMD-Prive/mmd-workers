import {scope3534} from './qa-pr3534.mjs';
import { premiumCheckoutStatusResponse } from "./kenji-cta-qa.mjs";
import {premiumSignupQa} from "./premium-signup-qa.mjs";
import {skin} from "./hardlock-home.mjs";
import base from "./kenji41-entry.mjs";

const host = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const noStore = {"cache-control":"no-store"};
const key = "my-status-qa/selected-case-v1";

// Invoke the same authenticated handler as MY MMD. No HTTP loopback or client-selected identity.
async function readLinkedMyStatus(request, env) {
  if (env.QA_ENABLED !== "true") return null;
  const response = await skin(new Request(host + "/qa/next-lv/membership", {
    headers:{cookie:request.headers.get("cookie") || ""}, redirect:"manual"
  }), env, undefined, undefined, true);
  if (response.status !== 200) return null;
  const {member,activity} = await response.json();
  if (!["Standard","Premium"].includes(member?.tier)) return null;
  return {package:member.tier, expireAt:member.expiresAt,state:member.state,activity:scope3534(member,activity)};
}
export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.href === "https://line-status-qa.internal/linked-my-status" && req.method === "GET") {
      try {
        const status = await readLinkedMyStatus(req, env);
        return status
          ? Response.json(status, {headers:noStore})
          : Response.json({status:"review"}, {status:403,headers:noStore});
      } catch {
        return Response.json({status:"review"}, {status:503,headers:noStore});
      }
    }
    if (url.origin === "https://line-status-qa.internal" && url.pathname === "/resolve" && req.method === "POST") {
      const submitted = await req.json().catch(() => null);
      if (!/^(?:U[a-f0-9]{32})$/i.test(env.QA_LINE_SUBJECT || "") ||
          submitted?.line_user_id !== env.QA_LINE_SUBJECT || env.QA_ENABLED !== "true")
        return Response.json({ok:false},{status:403,headers:noStore});
      const selected = await env.QA_STORAGE.get(key);
      return Response.json({ok:true, scenario:(await selected?.text()) || "active"}, {headers:noStore});
    }
    const premiumSignup = ["/qa/premium-signup", "/qa/premium-signup/start", "/qa/premium-signup/confirm"].includes(url.pathname);
    if (url.origin !== host || (!premiumSignup && url.pathname !== "/qa/my-status")) return base.fetch(req,env,ctx);
    if (!["GET","POST"].includes(req.method) || req.method === "POST" && req.headers.get("Origin") !== host)
      return new Response(null,{status:403,headers:noStore});
    const result = await base.fetch(new Request(host+"/qa/fixture/evidence",{
      headers:{Cookie:req.headers.get("cookie") || ""},
    }),env,ctx);
    if (result.status !== 200 || await result.text() !== "MMD QA PAYMENT EVIDENCE — SYNTHETIC ONLY\n") {
      if (req.method === "GET" && result.status === 401) return Response.redirect(host+"/member/liff",303);
      return new Response(null,{status:403,headers:noStore});
    }
    if (url.pathname === "/qa/my-status" && url.searchParams.has("premium_checkout_ref")) {
      const refs = url.searchParams.getAll("premium_checkout_ref");
      if (url.searchParams.get("qa_command") === "MY STATUS") {
        const session = req.headers.get("cookie")?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
        if (req.method !== "GET" || !session || refs.length !== 1 || !/^QA-[a-f0-9-]{36}$/.test(refs[0]))
          return Response.json({status:"review"}, {status:403,headers:noStore});
        if (!env.KENJI_QA_BFF?.fetch) return Response.json({status:"review"}, {status:503,headers:noStore});
        return env.KENJI_QA_BFF.fetch(new Request("https://kenji-qa-bff.internal/__internal/kenji/my-status", {
          method:"POST", headers:{"content-type":"application/json",cookie:"__Host-mmd-qa="+session},
          body:JSON.stringify({command:"MY STATUS",ref:refs[0]})
        }));
      }
      return premiumCheckoutStatusResponse(req, env, refs.length === 1 ? refs[0] : null);
    }
    if (premiumSignup || url.searchParams.has("premium_case")) {
      const sessionId = (req.headers.get("cookie") || "").match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
      if (!sessionId) return new Response(null,{status:401,headers:noStore});
      return premiumSignupQa(req,env.QA_STORAGE,sessionId);
    }
    if (req.method !== "GET") return new Response(null, {status:405,headers:noStore});
    const linkedStatus = await readLinkedMyStatus(req, env).catch(() => null);
    if (!linkedStatus) {
      return new Response("ข้อมูลสมาชิกกำลังรอตรวจสอบครับ",
        {headers:{...noStore,"content-type":"text/plain; charset=utf-8"}});
    }
    return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>MY MMD staging · MY STATUS</title><main><h1>MY STATUS · ข้อมูลทดสอบ</h1>
<dl><dt>แพ็กเกจ</dt><dd>${linkedStatus.package}</dd><dt>วันหมดอายุ</dt><dd>${linkedStatus.expireAt}</dd></dl></main></html>`,
        {headers:{...noStore,"content-type":"text/html; charset=utf-8","content-security-policy":"default-src 'none'; frame-ancestors 'none'"}});
  }
};
