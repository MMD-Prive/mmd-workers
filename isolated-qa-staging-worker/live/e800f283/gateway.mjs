import { captureVerifiedQaSubject } from "./isolated-qa-staging-worker/real-member-link-capture.mjs";
import { handleSigilMemberEntry } from "./isolated-qa-staging-worker/sigil-member-entry.mjs";
const recoveryPages = {"600":"<!doctype html><html lang=\"th\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>MY MMD staging</title></head><body><p>สำเนาผลทดสอบ MY MMD · recovery รอตรวจ · 13 พ.ย. 2026</p><nav><a href=\"/qa/my-mmd-recovery/600\">เคส A</a> · <a href=\"/qa/my-mmd-recovery/61320\">เคส B</a></nav><div><div class=\"mmd-app-vnext\"><header class=\"mmd-digital-header sticky top-0 z-20 border-b border-border/70 bg-background/85 backdrop-blur-xl\"><div class=\"mmd-shell-header-inner mx-auto flex w-full max-w-[520px] items-center justify-between px-4 py-2.5\"><span><span class=\"mmd-wordmark text-[1.05rem] text-gold\">MMD</span><span class=\"block text-xs tracking-[0.08em] text-muted-foreground\">สมาชิกส่วนตัว</span></span><div class=\"flex items-center gap-0.5 rounded-full border border-border bg-surface p-0.5 shadow-[var(--hairline)]\"></div></div></header><main class=\"mmd-shell-main mx-auto w-full max-w-[520px] space-y-4 px-4 py-3\"><h1 class=\"px-1 text-xl font-semibold tracking-tight text-foreground\">พอยต์ของฉัน</h1><div class=\"mmd-points-theme mmd-surface--charcoal mmd-surface-panel -mx-1 space-y-4 px-4 pb-6 pt-5\" data-mmd-theme=\"charcoal-champagne\"><div role=\"status\" aria-busy=\"true\" class=\"border-b border-border py-3 text-sm text-foreground\" data-mmd-worker-read=\"unresolved\"><p>พอยต์ของฉัน · กำลังตรวจสอบข้อมูล</p></div><div role=\"status\" aria-busy=\"true\" class=\"border-b border-border py-3 text-sm text-foreground\" data-mmd-worker-read=\"unresolved\"><p>วันหมดอายุใกล้ที่สุด · กำลังตรวจสอบข้อมูล</p></div><section class=\"surface-card p-6 text-center\" role=\"status\" data-mmd-points-review=\"true\"><p>รอตรวจสอบประวัติค่าบริการและวันหมดอายุของแต้มครับ ยังไม่แสดงยอดที่ใช้ได้จนกว่าจะยืนยันครบ</p></section><section class=\"surface-card rise-in p-5\" data-mmd-points-ledger=\"true\"><p class=\"eyebrow text-ink-foreground/45\">ประวัติพอยต์</p><ul class=\"mt-2 divide-y divide-border/60\"><li class=\"flex items-center gap-3 py-3\"><div class=\"min-w-0 flex-1\"><p class=\"truncate text-sm\">Points added</p><p class=\"text-xs text-ink-foreground/45\">2024-08-31 · 20,000 THB · หมดอายุ</p></div><span class=\"text-sm text-gold-soft\">+200</span></li><li class=\"flex items-center gap-3 py-3\"><div class=\"min-w-0 flex-1\"><p class=\"truncate text-sm\">Points added</p><p class=\"text-xs text-ink-foreground/45\">2021-08-18 · 20,000 THB · หมดอายุ</p></div><span class=\"text-sm text-gold-soft\">+200</span></li><li class=\"flex items-center gap-3 py-3\"><div class=\"min-w-0 flex-1\"><p class=\"truncate text-sm\">Points added</p><p class=\"text-xs text-ink-foreground/45\">2021-08-17 · 20,000 THB · หมดอายุ</p></div><span class=\"text-sm text-gold-soft\">+200</span></li></ul></section></div></main><nav class=\"mmd-digital-nav fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-xl\"><ul class=\"mmd-shell-dock-inner mx-auto flex w-full max-w-[520px] items-stretch justify-between px-2 pb-[env(safe-area-inset-bottom,0px)]\"><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-house lucide-home size-5\" aria-hidden=\"true\"><path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"></path><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"></path></svg>หน้าแรก</span></li><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-clock size-5\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M12 6v6l4 2\"></path></svg>ประวัติ</span></li><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-wallet size-5\" aria-hidden=\"true\"><path d=\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\"></path><path d=\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\"></path></svg>กระเป๋า</span></li><li class=\"flex-1\"></li></ul></nav></div></div></body></html>","61320":"<!doctype html><html lang=\"th\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>MY MMD staging</title></head><body><p>สำเนาผลทดสอบ MY MMD · recovery รอตรวจ · 13 พ.ย. 2026</p><nav><a href=\"/qa/my-mmd-recovery/600\">เคส A</a> · <a href=\"/qa/my-mmd-recovery/61320\">เคส B</a></nav><div><div class=\"mmd-app-vnext\"><header class=\"mmd-digital-header sticky top-0 z-20 border-b border-border/70 bg-background/85 backdrop-blur-xl\"><div class=\"mmd-shell-header-inner mx-auto flex w-full max-w-[520px] items-center justify-between px-4 py-2.5\"><span><span class=\"mmd-wordmark text-[1.05rem] text-gold\">MMD</span><span class=\"block text-xs tracking-[0.08em] text-muted-foreground\">สมาชิกส่วนตัว</span></span><div class=\"flex items-center gap-0.5 rounded-full border border-border bg-surface p-0.5 shadow-[var(--hairline)]\"></div></div></header><main class=\"mmd-shell-main mx-auto w-full max-w-[520px] space-y-4 px-4 py-3\"><h1 class=\"px-1 text-xl font-semibold tracking-tight text-foreground\">พอยต์ของฉัน</h1><div class=\"mmd-points-theme mmd-surface--charcoal mmd-surface-panel -mx-1 space-y-4 px-4 pb-6 pt-5\" data-mmd-theme=\"charcoal-champagne\"><div role=\"status\" aria-busy=\"true\" class=\"border-b border-border py-3 text-sm text-foreground\" data-mmd-worker-read=\"unresolved\"><p>พอยต์ของฉัน · กำลังตรวจสอบข้อมูล</p></div><div role=\"status\" aria-busy=\"true\" class=\"border-b border-border py-3 text-sm text-foreground\" data-mmd-worker-read=\"unresolved\"><p>วันหมดอายุใกล้ที่สุด · กำลังตรวจสอบข้อมูล</p></div><section class=\"surface-card p-6 text-center\" role=\"status\" data-mmd-points-review=\"true\"><p>รอตรวจสอบประวัติค่าบริการและวันหมดอายุของแต้มครับ ยังไม่แสดงยอดที่ใช้ได้จนกว่าจะยืนยันครบ</p></section></div></main><nav class=\"mmd-digital-nav fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 backdrop-blur-xl\"><ul class=\"mmd-shell-dock-inner mx-auto flex w-full max-w-[520px] items-stretch justify-between px-2 pb-[env(safe-area-inset-bottom,0px)]\"><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-house lucide-home size-5\" aria-hidden=\"true\"><path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\"></path><path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"></path></svg>หน้าแรก</span></li><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-clock size-5\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M12 6v6l4 2\"></path></svg>ประวัติ</span></li><li class=\"flex-1\"><span><span class=\"size-1 rounded-full bg-transparent\" aria-hidden=\"true\"></span><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide lucide-wallet size-5\" aria-hidden=\"true\"><path d=\"M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1\"></path><path d=\"M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4\"></path></svg>กระเป๋า</span></li><li class=\"flex-1\"></li></ul></nav></div></div></body></html>"};
import { isMyMmdHomeLiffRequest, qaCommerceReturn } from "./my-mmd-home-return.mjs";
import { renderLiffHomeReturnShell } from "./liff-home-return-shell.mjs";
import { page, client } from "./ui.mjs";
import {readScenarios} from './care-qa-scenarios.mjs';
import {linkedCustomerId,subjectDigest as tmibSubjectDigest} from './private-handoff/customer-identity.mjs';
import {linkVerifiedQaSession} from "./private-handoff/served-adapter.mjs";
import {verifyLineToken,identityEvent} from "./identity-verification.mjs";
import {verifyQaCustomerIdentity,registerVerifiedQaCustomer} from "./private-handoff/customer-identity.mjs";

export const origin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const cookieName = "__Host-mmd-qa";
const fixtureUser = "U00000000000000000000000000000001";
const fixtureEvidence = "MMD QA PAYMENT EVIDENCE — SYNTHETIC ONLY\n";
const sessionAge = 900;
const lineId = /^U[a-f0-9]{32}$/i;
const headers = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; script-src 'self' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};

function json(status, body, extra = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extra } });
}

function sessionCookie(id, age) {
  return `${cookieName}=${id}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}


async function memberFixture(env, markFixtureCheck, diagnosticHeaders) {
  const response = await env.QA_AUTH.fetch("https://qa-auth.invalid/__internal/member-status/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-mmd-member-resolver-secret": env.QA_AUTH_RESOLVER_SECRET },
    body: JSON.stringify({ line_user_id: fixtureUser, purpose: "liff_identity_resolution" }),
    redirect: "manual",
  });
  markFixtureCheck();
  if (!response.ok || (await response.json())?.data?.member_exists !== true) {
    return json(503, { error: "qa_fixture_unavailable" }, diagnosticHeaders("fixture_check"));
  }
  return json(200, { member: "MMD-STAGING-CURRENT-01", fixture: true }, diagnosticHeaders());
}

export async function readSmallBody(request, limit) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

async function paymentFixture(request, store) {
  if (request.headers.get("Content-Type") !== "text/plain") {
    return json(400, { error: "qa_fixture_file_required" });
  }
  if (await readSmallBody(request, 128) !== fixtureEvidence) return json(400, { error: "qa_fixture_file_required" });
  const key = "payment/astra-evidence-v1";
  const created = await store.put(key, fixtureEvidence, { onlyIf: { etagDoesNotMatch: "*" } });
  return json(created ? 201 : 200, { id: "astra-evidence-v1", status: "qa_received", duplicate: !created });
}

export function createGateway(verify = verifyLineToken) {
  return {
    async fetch(request, env) {
      let memberStage;
      let memberSessionVerified = false;
      const diagnosticHeaders = stage => ({
        "X-QA-Revision": "5bacb9f-member-response-v1",
        ...(stage ? { "X-QA-Failure-Stage": stage } : {}),
      });
      try {
        const { origin: host, pathname } = new URL(request.url);
        if (host !== origin) return json(421, { error: "qa_host_required" });
        const snapshot = pathname.match(/^\/qa\/my-mmd-recovery\/(600|61320)$/);
        if (snapshot) {
          if (request.method !== "GET") return new Response(null, { status: 405 });
          return new Response(recoveryPages[snapshot[1]], { headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'","X-Content-Type-Options":"nosniff"} });
        }
        const { QA_STORAGE: store, QA_LINE_SUBJECT: subject, QA_LINE_CHANNEL_ID: channel, QA_LIFF_ID: liffId } = env;
        if (env.QA_ENABLED !== "true" || !store || !env.QA_AUTH || !lineId.test(subject ?? "")
          || !/^\d+$/.test(channel ?? "") || !/^[\d]+-[\w-]+$/.test(liffId ?? "")
          || !liffId.startsWith(channel + "-") || (env.QA_AUTH_RESOLVER_SECRET ?? "").length < 32) {
          return json(503, { error: "qa_disabled" });
        }
        const { method } = request;
        if (method === "POST" && pathname === "/member/api/liff/start") {
          const trace = request.headers.get("X-QA-Login-Request");
          const traceId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(trace || "") ? trace : null;
          console.info("MY MMD LINE QA", { stage: "start_received", traceId, sameOrigin: request.headers.get("Origin") === origin });
        }
        if (method === "POST" && request.headers.get("Origin") !== origin) return json(403, { error: "qa_origin_required" });
        const sigilEntry = await handleSigilMemberEntry(request, env, { verify, readSmallBody });
        if (sigilEntry) return sigilEntry;
        const commerceReturn = qaCommerceReturn(request);
        if (commerceReturn || isMyMmdHomeLiffRequest(request)) {
          return renderLiffHomeReturnShell(request, { LINE_LIFF_ID: liffId }, commerceReturn);
        }
        if (method === "GET" && pathname === "/member/liff") {
          return new Response(page(liffId), { headers: { ...headers, "Content-Security-Policy": headers["Content-Security-Policy"] + "; img-src https://cdn.jsdelivr.net/gh/MMD-Prive/mmd-i18n@7878bbf8cc03232ab5321e96c558328243821fe8/assets/brand/mmd-2027-champagne-gold.svg", "Content-Type": "text/html; charset=utf-8" } });
        }
        if (method === "GET" && pathname === "/qa.js") {
          return new Response(client, { headers: { ...headers, "Content-Type": "text/javascript; charset=utf-8" } });
        }
        const homeStart = pathname === "/member/api/liff/start";
        if (method === "POST" && (homeStart || pathname === "/qa/session")) {
          const body = await readSmallBody(request, 8192);
          let token;
          try { const parsed = JSON.parse(body); token = homeStart ? parsed?.id_token : parsed?.idToken; } catch { /* malformed body */ }
          const identity=await verifyQaCustomerIdentity(token,channel,env,verify);
          const attemptId=await identityEvent(request,store,identity);
          // Only verify the same-origin LINE handoff. This cannot issue a fixture session.
          if(homeStart && request.headers.get("X-MMD-QA-TMIB")==="verify" &&
             env.QA_ENABLED==="true" && !identity.allowed && identity.reason==="identity_mismatch" &&
             identity.tokenVerified===true && identity.subjectMatched===false &&
             /^U[a-f0-9]{32}$/i.test(identity.subject||"") && identity.subject!==env.QA_LINE_SUBJECT){
            if((request.headers.get('Cookie')||'').split(';').some(p=>p.trim().startsWith('__Host-mmd-qa=')))
              return json(409,{error:"qa_switch_required"});
            const pin=await tmibSubjectDigest(identity.subject);
            if(pin!==env.QA_TMIB_SECONDARY_SUBJECT_SHA256)return json(403,{error:"qa_line_unmatched"});
            const approved=await env.QA_STANDARD_READER.verifyTmibSecondary(identity.subject);
            if(approved!==true)return json(403,{error:"qa_registry_unconfirmed"});
            if(request.headers.get('X-MMD-Film')==='hiei-035'){
              if(request.headers.get('origin')!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||env.PRIVATE_HANDOFF_QA!=='true')return json(403,{error:'qa_scope'});
              const sid=crypto.randomUUID();
              return Response.json({ok:true,scope:'tmib-verification'},{headers:{'cache-control':'private, no-store','set-cookie':'__Host-mmd-tmib-qa='+sid+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=1800'}});
            }
            return json(200,{ok:true,scope:"tmib-verification"});
          }
          if (!identity.allowed) {
            // This negative decision is not a member session. Do not register an unlinked LINE user.
            if (homeStart && identity.reason==='identity_mismatch' && identity.tokenVerified===true &&
                identity.subjectMatched===false && request.headers.get('X-MMD-QA-View')==='member-status' &&
                !request.headers.has('X-QA-Run')) {
              const h=new Headers(headers);
              h.append('Set-Cookie',sessionCookie('',0));
              h.append('Set-Cookie','__Host-mmd-qa-denial='+attemptId+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600');
              return Response.json({ok:false,error:'qa_identity_required',reason:identity.reason,
                tokenVerified:true,subjectMatched:false,actual_access:'restricted',qaOnly:true},{status:403,headers:h});
            }
            const registrationRef = homeStart ? null : await registerVerifiedQaCustomer(env,identity);
            return json(403, { error: "qa_identity_required", reason:identity.reason, ...(registrationRef ? {registrationRef} : {}), attemptId, tokenVerified:identity.tokenVerified, subjectMatched:identity.subjectMatched });
          }
          const id = crypto.randomUUID();
          const expiresAt = Date.now() + sessionAge * 1000;
          await store.put("session/" + id, String(expiresAt));
          if (identity.subject === env.QA_LINE_SUBJECT && identity.tokenVerified === true) {
            try { await captureVerifiedQaSubject(env, identity.subject); } catch { /* optional QA provisioning */ }
          }
          // The partner row is issued only after the existing LINE verification succeeds.
          await linkVerifiedQaSession(env,id,expiresAt,identity.subject).catch(() => {});
          if(request.headers.get('cookie')?.includes('__Host-mmd-qa-denial=')){
            const h=new Headers(headers);
            h.append('Set-Cookie',sessionCookie(id,sessionAge));
            h.append('Set-Cookie','__Host-mmd-qa-denial=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
            return Response.json(homeStart?{ok:true}:{fixture:true},{status:200,headers:h});
          }
          return json(200, homeStart ? { ok: true } : { fixture: true }, { "Set-Cookie": sessionCookie(id, sessionAge) });
        }
        const id = (request.headers.get("Cookie") ?? "").match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
        if (method === "GET" && pathname === "/qa/member") memberStage = "session_get";
        const session = id ? await store.get("session/" + id) : null;
        if (session && memberStage) memberStage = "session_text";
        if (!session || !(Number(await session.text()) > Date.now())) return json(401, { error: "qa_session_required" });
        if (method === "GET" && pathname === "/member/api/liff/profile") return json(200, { ok: true });
        if (method === "POST" && pathname === "/qa/logout") {
          await store.delete("session/" + id);
          return json(200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
        }
        if (memberStage) {
          memberSessionVerified = true;
          memberStage = "auth_resolve";
          const verifiedMember=await memberFixture(env, () => { memberStage = "fixture_check"; }, diagnosticHeaders);
          if (verifiedMember.ok && request.headers.get('X-MMD-QA-Care')==='status' &&
              !new URL(request.url).search && (request.headers.get('Sec-Fetch-Site')??'same-origin')==='same-origin') {
            try {
              const cases=await readScenarios(env,id,linkedCustomerId);
              if(cases)return json(200,{member:'MMD-STAGING-CURRENT-01',fixture:true,careBackQa:cases},diagnosticHeaders());
            } catch { /* isolated QA status cannot block normal membership */ }
          }
          return verifiedMember;
        }
        if (method === "GET" && pathname === "/qa/fixture/evidence") {
          return new Response(fixtureEvidence, { headers: { ...headers, "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": 'attachment; filename="qa-evidence.txt"' } });
        }
        if (method === "POST" && pathname === "/qa/payment") return await paymentFixture(request, store);
        if (method === "GET" && pathname === "/qa/payment") {
          const found = await store.head("payment/astra-evidence-v1");
          return json(found ? 200 : 404, { status: found ? "qa_received" : "qa_missing" });
        }
        if (method === "POST" && pathname === "/qa/kenji") {
          if (await readSmallBody(request, 128) !== "KENJI-QA-001") return json(400, { error: "qa_prompt_required" });
          return json(200, { reply: "KENJI-QA-001 · fixture reply", fixture: true });
        }
        return json(404, { error: "qa_route_not_found" });
      } catch {
        if (memberStage) console.warn("qa_dependency_failed", memberStage);
        return json(503, { error: "qa_unavailable" }, memberSessionVerified ? diagnosticHeaders(memberStage) : {});
      }
    },
  };
}

export default createGateway();
