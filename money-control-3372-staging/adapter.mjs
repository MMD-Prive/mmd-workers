import { applyAdminNight } from '../admin-worker/src/admin-night.js';
import {runPath,runs,panel,saveRun} from './runs.mjs';
import auth, { applyCredentialBoundAdminGate } from "../admin-worker/src/admin-login-hero-worker-core.js";
import { readCredentialBoundAdminActor } from "../admin-worker/src/credential-bound-admin-session.js";
import { handleMoneyControlWorkerHome } from "../admin-worker/src/money-control-worker-home.js";
import { handlePaymentReviewRequest } from "../admin-worker/src/payment-review-runtime.js";
import { cases, FIXTURE_BASE, FIXTURE_TABLES } from "./fixtures.mjs";

export const SHA = "a2d8ddef36c21f1520d5c64d6f082edc244450a3";
import { ORIGIN } from "./origin.mjs";
const page = "/internal/admin/payments";
const login = "/internal/admin/login";
const queue = "/v1/admin/payments/review-queue";
const evidence = "/v1/admin/payments/evidence";
const stagingTheme = `<style>
@layer adminNight {
  html[data-sigil-internal-theme="night-2027"],html body {background:#0e0e0f!important;color:#faf6ef!important}
  body>div[role="status"]{color:#edd199!important;background:#191817!important;border-bottom:1px solid #514b40}
  html main :is(.brand,.brand span,.detail-head p,#detail-meta,.q-head p,#queue-scope){color:#ded9d0!important}
  html main .brand strong,html main .brand b{color:#e7c584!important}
  html main :is(.queue,.detail,#proof-detail,.q-head,.detail-head,section,details){background:#1c1c1f!important;color:#faf6ef!important;border-color:#514b40!important}
  html main :is(.brand,.detail-head,.q-head){border-color:#514b40!important}
  html main :is(#detail-grid dt,#detail-grid dd){color:#f6edda!important}
  html main #proof-detail .detail-actions{display:none!important}
  html body #qa-panel{width:min(1120px,calc(100% - 32px));margin:0 auto 32px;border:1px solid #514b40;border-radius:16px}
  #qa-panel h2{margin-top:0}
  #qa-panel #qa-start{font:inherit;font-weight:700;background:#e7c584!important;color:#17130d!important;border:1px solid #f4daa4!important;min-height:48px;border-radius:10px;padding:10px 18px;margin:0 14px 10px 0}
  #qa-panel #qa-start:disabled{background:#292620!important;color:#f4daa4!important}
  #qa-panel #qa-link,#qa-panel summary{display:inline-block;min-height:44px;line-height:1.5;padding:10px 0;color:#ffe1a6!important}
  #qa-panel summary{display:list-item;cursor:pointer}
  #qa-panel details{padding:0 12px;border-radius:10px}
  #qa-panel #qa-state{color:#ded9d0!important}
  @media(max-width:600px){#qa-panel #qa-start{width:100%;margin-right:0}}
}
</style>`;
const preview = '<div role="status" style="padding:12px;text-align:center">Money Control · Staging fixture</div>';
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+B6S8AAAAASUVORK5CYII=";

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (url.origin !== ORIGIN) return new Response(null, {status:421});
  if (request.method === "POST" && path === login + "/session") {
    const input = await request.clone().formData().catch(() => null);
    if (request.headers.get("Origin") !== ORIGIN || input?.get("action") !== "owner_login"
        || typeof input.get("credential") !== "string" || input.get("next") !== page) {
      return new Response(null, {status:403});
    }
    if (!env.ADMIN_LOGIN_CREDENTIAL || !env.ADMIN_SESSION_SECRET) return new Response(null, {status:503});
    return auth.fetch(request, {
      ADMIN_LOGIN_CREDENTIAL: env.ADMIN_LOGIN_CREDENTIAL, ADMIN_SESSION_SECRET: env.ADMIN_SESSION_SECRET,
    }, ctx);
  }
  if (path === runPath) {
    const actor = await readCredentialBoundAdminActor(request, {
      ADMIN_LOGIN_CREDENTIAL: env.ADMIN_LOGIN_CREDENTIAL, ADMIN_SESSION_SECRET: env.ADMIN_SESSION_SECRET
    });
    if (actor?.role !== 'owner') return new Response(null,{status:403});
    return runs(request,env.QA_RUNS);
  }
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status:405});
  if (![login, page, queue, evidence].includes(path)) return new Response(null, {status:404});
  if (!env.ADMIN_LOGIN_CREDENTIAL || !env.ADMIN_SESSION_SECRET) return new Response(null, {status:503});
  const authEnv = { ADMIN_LOGIN_CREDENTIAL: env.ADMIN_LOGIN_CREDENTIAL, ADMIN_SESSION_SECRET: env.ADMIN_SESSION_SECRET };
  if (path === login) {
    if (url.searchParams.get("next") !== page) return Response.redirect(ORIGIN + login + "?next=" + encodeURIComponent(page), 303);
    const response=(await applyCredentialBoundAdminGate(request, authEnv, path, request.method)).response;
    const focus=url.searchParams.get('proof_id');
    if(!focus || !cases.some(row=>row.id===focus) || request.method!=='GET'||!response.ok)return response;
    const body=(await response.text()).replace('</head>', '<script>sessionStorage.setItem("qa3372focus",'+JSON.stringify(focus)+')</script></head>');
    return new Response(body,{status:response.status,headers:response.headers});
  }
  const actor = await readCredentialBoundAdminActor(request, authEnv);
  if (actor?.role !== "owner") {
    const focus=url.searchParams.get('proof_id');
    const suffix=cases.some(row=>row.id===focus)?'&proof_id='+encodeURIComponent(focus):'';
    return path === page ? Response.redirect(ORIGIN + login + "?next=" + encodeURIComponent(page)+suffix, 303)
      : new Response(null, {status:403});
  }
  if (typeof env.AIRTABLE_HTTP?.fetch !== "function") return Response.json({error:"fixture_binding_missing"}, {status:503});
  const id = url.searchParams.get("proof_id");
  if (id !== null && !cases.some(item => item.id === id)) return new Response(null, {status:404});
  if (path === page) {
    if ([...url.searchParams.keys()].some(key => key !== "proof_id")) return new Response(null, {status:404});
    const original = await applyAdminNight(request,handleMoneyControlWorkerHome(request));
    if (request.method === "HEAD") return original;
    const resume='<script data-qa-resume>try{const k="qa3372focus",v=sessionStorage.getItem(k);sessionStorage.removeItem(k);if(!location.search&&'+JSON.stringify(cases.map(c=>c.id))+'.includes(v))history.replaceState(null,"",location.pathname+"?proof_id="+encodeURIComponent(v))}catch{}</script>';
    const html = (await original.text()).replace('</head>',resume+'</head>').replace('</body>',panel+'</body>');
    return new Response(html.replace(/(<body[^>]*>)/i, "$1" + preview)
      .replace("</head>", stagingTheme+'<style>.detail-actions,#decision-confirm,#upload-panel,section[aria-label="งานที่อาจตรงกับสลิป"],section[aria-label="ผูกสลิปกับงาน"]{display:none!important}</style></head>'),
      {status: original.status, headers: original.headers});
  }
  if (path === evidence && id) {
    const bytes = Uint8Array.from(atob(png), value => value.charCodeAt(0));
    return new Response(request.method === "HEAD" ? null : bytes, {headers:{"Content-Type":"image/png"}});
  }
  if (path !== queue || request.method !== "GET" ||
      [...url.searchParams.keys()].some(key => !["limit", "include_context", "proof_id"].includes(key))) {
    return new Response(null, {status:404});
  }
  return handlePaymentReviewRequest(request, {
    AIRTABLE_HTTP: {fetch(req){
      if(req.method==='GET' && decodeURIComponent(new URL(req.url).pathname)==='/v0/'+FIXTURE_BASE+'/Payout Evidence')
        return Response.json({records:[]});
      return env.AIRTABLE_HTTP.fetch(req);
    }},
    AIRTABLE_BASE_ID: FIXTURE_BASE,
    AIRTABLE_API_KEY: "fixture-only",
    ...FIXTURE_TABLES,
  }, actor);
}

export default {
  async scheduled(event, env) { await saveRun(env.QA_RUNS,"scheduled"); },
  async fetch(request, env = {}, ctx) {
    const response = await route(request, env, ctx);
    const headers = new Headers(response.headers);
    headers.set("X-MMD-Staging-Source", SHA);
    headers.set("X-MMD-QA-Mode", "isolated-rehearsal-1");
    headers.set("Cache-Control", "no-store, private");
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, {status: response.status, headers});
  },
};
