import {verifiedGrants,confirmedStatusText} from './home-grants.mjs';
import {verifiedHomeAccount,kenjiSignupCheckoutQa} from './kenji-cta-qa.mjs';
import {localeCss, localeScript} from './member-locale.mjs';
import {fonts} from './locale-fonts.mjs';
// staging/kenji-session/preview-entry.mjs
import {recentClient} from './recent-qa.mjs';import original from "./booking-qa-gateway.mjs";

// staging/kenji-qa-chat.mjs
var MAX_MESSAGE = 800;
var ALLOWED_CAPABILITIES = Object.freeze(["general_qna", "published_promotions"]);
var QA_BFF_URL = "https://kenji-qa-bff.internal/__internal/kenji/chat";
var RESTRICTED = Object.freeze([
  ["booking", /(จอง|booking|นัดหมาย|สร้างงาน|ยืนยันงาน|booking status)/i],
  ["availability", /(ว่างไหม|ใครว่าง|availability|เช็กคิว|ตรวจคิว|คิวคืนนี้|real[- ]?time)/i],
  ["private_access", /(sigil|private|black\s*card|แบล็ค\s*การ์ด|สิทธิ์ไพรเวท|private access)/i],
  ["points", /(point|points|พอยต์|แต้ม|คะแนนสะสม|ยอดคะแนน)/i],
  ["payment", /(ชำระ|payment|สลิป|โอนเงิน|ยอดเงิน|ใบเสร็จ|refund|คืนเงิน)/i],
  ["history", /(ประวัติ|history|ย้อนหลัง|เคยใช้บริการ)/i],
  ["care", /(ร้องเรียน|หลังบริการ|aftercare|recovery|private care|ปัญหาหลังงาน)/i],
  ["customer_record", /(ลูกค้าคนอื่น|สมาชิกคนอื่น|ข้อมูลคนอื่น|เบอร์โทร|อีเมล|line id|ไลน์ไอดี|ประวัติลูกค้า|customer record)/i],
  [
    "member_coupon",
    /(คูปอง(?:ของฉัน|ของผม|ของเรา|ในบัญชี|ที่ฉันได้|ที่ผมได้)|โค้ด(?:ส่วนลด)?ของฉัน|(?:my|personal)\s*(?:coupon|voucher|promo)|(?:โปรโมชั่น|โปรโมชัน|คูปอง|ส่วนลด|สิทธิ์).*?(?:ของฉัน|ของผม|ฉันใช้ได้ไหม|ผมใช้ได้ไหม|บัญชีของฉัน|บัญชีของผม)|(?:ฉัน|ผม).*(?:ได้รับสิทธิ์|มีสิทธิ์|ใช้คูปองได้ไหม|ได้โปรนี้ไหม))/i
  ],
  ["member_record", /(สถานะสมาชิกของฉัน|เช็กสมาชิก|สมาชิกหมดอายุ|วันหมดอายุ|บัญชีของฉัน|membership status|my membership|my account|ต่ออายุ|renewal)/i]
]);
var PROMOTION = /(โปรโมชั่น|โปรโมชัน|โปรล่าสุด|promotion|promo|campaign|คูปอง|coupon|offer|สิทธิพิเศษที่ประกาศ|care[\s_-]*back|แคร์[\s_-]*แบ[ก็ค]|double[\s_-]*moment|6[\s_-]*years|6[\s_-]*ปี|ส่วนลด)/i;
function text(value, max = MAX_MESSAGE) {
  return value == null ? "" : String(value).trim().replace(/\s+/g, " ").slice(0, max);
}
function json(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
      "x-mmd-staging": "codexmin-v10",
      "x-mmd-route-owner": "my-mmd-skin-qa-20261117",
      "x-mmd-kenji-policy": "public-general-promotions-v1",
      "x-mmd-qa-mode": "synthetic-only"
    }
  });
}
function classifyKenjiQaMessage(value) {
  const message = text(value);
  if (!message) return { capability: "general_qna", allowed: true, reason: null };
  for (const [reason, pattern] of RESTRICTED) {
    if (pattern.test(message)) return { capability: reason, allowed: false, reason };
  }
  if (PROMOTION.test(message)) return { capability: "published_promotions", allowed: true, reason: null };
  return { capability: "general_qna", allowed: true, reason: null };
}
function syntheticQaRequest(message) {
  return new Request(QA_BFF_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "x-mmd-qa-mode": "synthetic-only",
      "x-mmd-qa-origin-worker": "my-mmd-skin-qa-20261117"
    },
    body: JSON.stringify({ message }),
    redirect: "manual",
    signal: AbortSignal.timeout(12e3)
  });
}
var QUESTIONS = Object.freeze({ concierge: "Kenji \u0E0A\u0E48\u0E27\u0E22\u0E2D\u0E30\u0E44\u0E23\u0E44\u0E14\u0E49\u0E1A\u0E49\u0E32\u0E07", member_area: "MY MMD \u0E04\u0E37\u0E2D\u0E2D\u0E30\u0E44\u0E23", general: "MMD \u0E04\u0E37\u0E2D\u0E2D\u0E30\u0E44\u0E23" });
async function askKenjiQaFaq(topic, env) {
  if (!Object.hasOwn(QUESTIONS, topic) || env.KENJI_QA_SYNTHETIC_CHAT_ENABLED !== "true" || typeof env.KENJI_QA_BFF?.fetch !== "function")
    return json({ ok: false, error: "staging_bff_unavailable" }, 503);
  const message = QUESTIONS[topic];
  let response2;
  try {
    response2 = await env.KENJI_QA_BFF.fetch(syntheticQaRequest(message));
  } catch (error) {
    const timeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return json({ ok: false, error: timeout ? "upstream_timeout" : "upstream_unavailable" }, timeout ? 504 : 503);
  }
  if (response2.headers.get("x-mmd-qa-environment") !== "isolated-synthetic") {
    return json({ ok: false, error: "staging_authority_unverified" }, 503);
  }
  const contentType = response2.headers.get("content-type") || "";
  if (!contentType.includes("application/json") || response2.status >= 300 && response2.status < 400) {
    return json({ ok: false, error: "upstream_contract_unavailable" }, 503);
  }
  const payload = await response2.json().catch(() => null);
  if (!response2.ok) {
    const status = [400, 401, 403, 404, 408, 423, 429, 503, 504].includes(response2.status) ? response2.status : 503;
    return json({ ok: false, error: text(payload?.error, 120) || "upstream_unavailable" }, status);
  }
  if (payload?.ok !== true || payload?.schema_version !== "mmd.kenji_qa_chat.v1" || payload?.authority !== "qa-kenji-bff" || payload?.qa_mode !== "synthetic" || payload?.capability !== "general_qna" || text(payload.intent, 80).toLowerCase() !== "general") {
    return json({ ok: false, error: "upstream_capability_mismatch" }, 503);
  }
  const reply = text(payload.reply, 1200);
  if (!reply) return json({ ok: false, error: "upstream_contract_unavailable" }, 503);
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(payload.receipt || ""))
    return json({ ok: false, error: "upstream_receipt_missing" }, 503);
  return json({
    receipt: payload.receipt,
    ok: true,
    reply,
    intent: "general",
    capability: "general_qna",
    // React's existing general-response schema is retained for synthetic UI QA.
    // qa_mode and the response header prevent claiming this is live member truth.
    authority: "ai-worker",
    qa_mode: "synthetic",
    action: null,
    review_required: payload.review_required === true,
    allowed_capabilities: [...ALLOWED_CAPABILITIES]
  });
}

// staging/kenji-session/page.mjs
import {kenjiPage as page, kenjiCss} from "./kenji-skin.mjs";
function startChat() {
  const form = document.querySelector("form");
  const input = form.elements.question;
  const button = form.querySelector("button");
  const log = document.querySelector('[role="log"]');
  const status = document.querySelector('[role="status"]');
  const login = document.querySelector("[data-login]");
  const storageKey = "kenji.thread." + document.body.dataset.thread;
  let previous = null;
  let turns = [];
  // Sensitive MY STATUS results belong to this live page, never the saved thread.
  const persistable = list => list.filter(turn=>String(turn?.question ?? '').normalize('NFKC').trim().toUpperCase() !== 'MY STATUS');
  const render = () => {
    log.replaceChildren();
    for (const turn of turns) {
      for (const line of ["คุณ · " + turn.question, "Kenji · " + turn.reply]) {
        const p = document.createElement("p");
        p.textContent = line;
        log.append(p);
      }
    }
  };
  try {
    const stored = localStorage.getItem(storageKey) ?? sessionStorage.getItem(storageKey);
    const saved = JSON.parse(stored);
    if (saved && Array.isArray(saved.turns)) {
      turns = persistable(saved.turns.slice(-12));
      previous = saved.previous;
      render();
      localStorage.setItem(storageKey, JSON.stringify({turns,previous}));
      sessionStorage.removeItem(storageKey);
    }
  } catch { /* Storage may be unavailable in a restricted browser. */ }
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  form.onsubmit = async (event) => {
    event.preventDefault();
    await send(input.value.trim(), false);
  };
  const quick = document.querySelector("[data-qa-status]");
  if (quick) quick.onclick = () => send("MY STATUS", true);
  // One temporary line in the live log. Never add it to turns or browser storage.
  async function send(message, shortcut) {
    if (!message || button.disabled) return;
    const qaStarted = shortcut ? performance.now() : null;
    button.disabled = true;
    if (quick) quick.disabled = true;
    input.readOnly = true;
    status.textContent = "Kenji \u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E2D\u0E1A\u2026";
    try {
      const response2 = await fetch(location.pathname, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, previous }),
        signal: AbortSignal.timeout(15e3)
      });
      if (response2.status === 401 || response2.status === 403) {
        previous = null;
        turns = [];
        try { localStorage.removeItem(storageKey); sessionStorage.removeItem(storageKey); } catch {}
        log.replaceChildren();
        login.hidden = false;
        status.textContent = "\u0E01\u0E23\u0E38\u0E13\u0E32\u0E40\u0E02\u0E49\u0E32\u0E2A\u0E39\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E04\u0E23\u0E31\u0E1A";
        return;
      }
      const data = await response2.json();
      if (!response2.ok || !data.reply || !data.receipt) throw Error();
      login.hidden = true;
      if (data.thread !== document.body.dataset.thread) {
        location.reload();
        return;
      }
      if (data.reset) turns = [];
      previous = data.previous;
      turns.push({ question: message, reply: data.reply });
      turns = turns.slice(-12);
      render();
      try { localStorage.setItem(storageKey, JSON.stringify({ turns:persistable(turns), previous })); } catch {}
      status.textContent = qaStarted === null ? "QA " + data.receipt : "QA · " + Math.round(performance.now() - qaStarted) + " ms";
      if(shortcut && data.canCompare){
        const compare=document.createElement('button');
        compare.type='button';
        compare.textContent='เทียบยอดกับ MY MMD · QA';
        log.append(compare);
        compare.onclick=async()=>{
          if(compare.disabled)return;
          compare.disabled=true;
          const started=performance.now();
          compare.textContent='กำลังอ่าน MY MMD';
          try{

            const [p,w]=await Promise.all(['/api/member/app/points','/api/member/app/credits'].map(async path=>{
              const r=await fetch(path,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)});
              if(!r.ok)throw Error();
              return r.json();
            }));
            const values=[p.summary?.confirmedBalance,p.summary?.pendingBalance,p.summary?.expiredBalance,w.balance?.available];
            if(!values.every(x=>Number.isFinite(x)&&x>=0))throw Error();
            const same=data.reply.split('\n').includes('Points ใช้ได้ '+values[0]+' · รอยืนยัน '+values[1]+' · หมดอายุ '+values[2]) &&
              data.reply.split('\n').includes('Wallet '+values[3]+' บาท');
            compare.textContent='MY MMD '+values.slice(0,3).join('/')+' · '+values[3]+' ฿ · '+(same?'ตรงกัน':'ตรวจเพิ่ม')+' · '+Math.round(performance.now()-started)+' ms';
          }catch{compare.textContent='MY MMD · ยังตรวจไม่ได้'}
        };
      }

      if (!shortcut) input.value = "";
    } catch {
      status.textContent = "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E04\u0E33\u0E15\u0E2D\u0E1A\u0E04\u0E23\u0E31\u0E1A \u0E25\u0E2D\u0E07\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07\u0E44\u0E14\u0E49";
    } finally {
      button.disabled = false;
      input.readOnly = false;
      if (quick) quick.disabled = false;
      if (!shortcut) input.focus();
    }
  }
}

// staging/kenji-session/gateway.mjs
var ORIGIN = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
var ROOT = "/qa/kenji-chat/";
var HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy": "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
};
var response = (status, body) => Response.json(body, { status, headers: HEADERS });
var faq = [
  [
    "member_area",
    /^(?:my\s*mmd\s*(?:คืออะไร|ใช้ทำอะไร|ช่วยอะไรได้บ้าง|ดูอะไรได้บ้าง)|(?:ใน)?หน้าสมาชิก(?:ใช้ทำอะไร|ดูอะไรได้บ้าง))$/iu
  ],
  [
    "concierge",
    /^(?:(?:kenji|เคนจิ|คุณ|ผู้ช่วย)\s*)?(?:ช่วย(?:เรื่อง)?อะไร(?:ได้)?บ้าง|ทำอะไรได้บ้าง|แนะนำอะไรได้บ้าง)$/iu
  ],
  ["general", /^(?:mmd(?:\s*privé)?\s*(?:คืออะไร|ให้บริการอะไรบ้าง))$/iu]
];
var next = {
  member_area: "\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E1E\u0E37\u0E49\u0E19\u0E17\u0E35\u0E48\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01 \u0E43\u0E2B\u0E49\u0E40\u0E1B\u0E34\u0E14 MY MMD \u0E41\u0E25\u0E49\u0E27\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E14\u0E39\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01\u0E02\u0E2D\u0E07\u0E15\u0E31\u0E27\u0E40\u0E2D\u0E07\u0E04\u0E23\u0E31\u0E1A",
  concierge: "\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E17\u0E35\u0E48\u0E1C\u0E21\u0E0A\u0E48\u0E27\u0E22\u0E44\u0E14\u0E49 \u0E25\u0E2D\u0E07\u0E1A\u0E2D\u0E01\u0E01\u0E48\u0E2D\u0E19\u0E27\u0E48\u0E32\u0E2D\u0E22\u0E32\u0E01\u0E44\u0E1B\u0E2B\u0E19\u0E49\u0E32\u0E44\u0E2B\u0E19\u0E43\u0E19 MY MMD \u0E1C\u0E21\u0E08\u0E30\u0E0A\u0E48\u0E27\u0E22\u0E41\u0E19\u0E30\u0E19\u0E33\u0E17\u0E32\u0E07\u0E43\u0E2B\u0E49\u0E04\u0E23\u0E31\u0E1A",
  general: "\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E1A\u0E23\u0E34\u0E01\u0E32\u0E23\u0E02\u0E2D\u0E07 MMD Priv\xE9 \u0E40\u0E23\u0E34\u0E48\u0E21\u0E08\u0E32\u0E01\u0E14\u0E39\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E42\u0E21\u0E40\u0E14\u0E25\u0E17\u0E35\u0E48\u0E40\u0E1C\u0E22\u0E41\u0E1E\u0E23\u0E48\u0E44\u0E27\u0E49 \u0E41\u0E25\u0E49\u0E27\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E04\u0E19\u0E17\u0E35\u0E48\u0E2A\u0E19\u0E43\u0E08\u0E44\u0E14\u0E49\u0E04\u0E23\u0E31\u0E1A"
};
var followUp = /^(?:(?:แล้ว|งั้น)\s*)?(?:ต้อง)?(?:เริ่ม(?:ยังไง|อย่างไร|ตรงไหน)|ทำ(?:ยังไง|อย่างไร)ต่อ|ขั้นตอนต่อไป(?:คืออะไร)?|ขอขั้นตอน(?:ต่อไป)?|ขอรายละเอียดเพิ่ม)$/u;
var encoder = new TextEncoder();
async function signature(id, world, topic, receipt) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(id),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const bytes = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(["kenji-qa-v1", world, topic, receipt].join("|"))
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function readTurn(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body)
    return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, value = "";
  try {
    for (; ; ) {
      const chunk = await reader.read();
      if (chunk.done) return JSON.parse(value + decoder.decode());
      bytes += chunk.value.length;
      if (bytes > 8192) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk.value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
function withKenjiSession(original2) {
  return {
    ...original2,
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.origin !== ORIGIN || !url.pathname.startsWith(ROOT))
        return original2.fetch(request, env, ctx);
      const world = url.pathname.slice(ROOT.length);
      if (world === "skin.css" && request.method === "GET")
        return new Response(kenjiCss+fonts+localeCss+'[role="log"] p{white-space:pre-line;word-break:normal;overflow-wrap:anywhere}', {headers:{...HEADERS,"content-type":"text/css; charset=utf-8"}});
      if (world === "client.js" && request.method === "GET")
        return new Response("(" + startChat.toString() + ")();("+recentClient.toString()+")();"+localeScript("kenji",null), {
          headers: { ...HEADERS, "content-type": "text/javascript; charset=utf-8" }
        });
      if (!["public", "private"].includes(world)) return response(404, { error: "not_found" });
      if (!["GET", "POST"].includes(request.method)) return response(405, { error: "method_not_allowed" });
      if (request.method === "POST" && request.headers.get("origin") !== ORIGIN)
        return response(403, { error: "origin_required" });
      if ((request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-mmd-qa=/g) || []).length > 1)
        return response(403, { error: "session_required" });
      const id = request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
      if (!id && request.method === "GET") return Response.redirect(ORIGIN + "/member/liff?next=" + encodeURIComponent(url.pathname), 303);
      if (!id) return response(401, { error: "session_required" });
      const probe = await original2.fetch(
        new Request(ORIGIN + "/qa/fixture/evidence", {
          headers: { cookie: "__Host-mmd-qa=" + id },
          redirect: "manual"
        }),
        env,
        ctx
      );
      if (probe.status === 401 && request.method === "GET") return Response.redirect(ORIGIN + "/member/liff?next=" + encodeURIComponent(url.pathname), 303);
      if (probe.status === 401) return response(401, { error: "session_required" });
      if (probe.status !== 200 || await probe.text() !== "MMD QA PAYMENT EVIDENCE \u2014 SYNTHETIC ONLY\n")
        return response(503, { error: "session_authority_unavailable" });
      const thread = await signature(id, world, "chat-storage-v1", "");
      if (request.method === "GET") {
        const html = page(world).replace('<html lang="th">','<html lang="th" data-mmd-world="'+(world==='private'?'sigil':'public')+'">').replace("<form>",'<button type="button" data-recent data-choice-label="recent">ดูคนที่เพิ่งเพิ่ม</button><div data-recent-result aria-live="polite"></div><form>').replace("<body ", '<body data-thread="' + thread + '" ');
        const view = ["private","public"].includes(world) ? html.replace('<button type="button" data-recent', '<button type="button" data-qa-status>MY STATUS</button><br><button type="button" data-recent') : html;

        if(world==="private" && env.QA_ENABLED==="true"){
          // Only after the original session probe. No user values in script or style.
          const nonce=crypto.randomUUID().replaceAll("-","");
          const css=kenjiCss.replaceAll("@font-face{","@font-face{font-display:swap;")+localeCss+'[role="log"] p{white-space:pre-line;word-break:normal;overflow-wrap:anywhere}';
          const client="(" + startChat.toString() + ")();("+recentClient.toString()+")();"+localeScript("kenji",null);
          const fast=view.replace('<header>','<header><a href="/qa/line-menu">QA · 7 ปุ่ม ↗</a>').replace('<link rel="stylesheet" href="/qa/kenji-chat/skin.css">',()=>'<style nonce="'+nonce+'">'+css+'</style>')
            .replace('<script type="module" src="/qa/kenji-chat/client.js"></script>',()=>'<script type="module" nonce="'+nonce+'">'+client+'</script>');
          const csp=HEADERS["content-security-policy"].replace("script-src 'self'","script-src 'self' 'nonce-"+nonce+"'")+"; style-src 'self' 'nonce-"+nonce+"'; img-src data:; font-src data:";
          return new Response(fast,{headers:{...HEADERS,"content-security-policy":csp,"content-type":"text/html; charset=utf-8"}});
        }
        return new Response(view, {
          headers: { ...HEADERS, "content-security-policy": HEADERS["content-security-policy"] + "; style-src 'self'; img-src data:; font-src data:", "content-type": "text/html; charset=utf-8" }
        });
      }
      const turn = await readTurn(request);
      if (typeof turn?.message !== "string" || !turn.message.trim() || turn.message.length > 800)
        return response(400, { error: "invalid_message" });
      if (turn.message.normalize("NFKC").trim().toUpperCase() === "MY STATUS") {
        const unavailable = () => response(200, {
          thread, reply: "ข้อมูลสมาชิกกำลังรอตรวจสอบครับ",
          receipt: crypto.randomUUID(), previous: null, reset: false, review_required: true, model_calls: 0
        });
        try {

          const deadline=Date.now()+12000;
          const quote=await verifiedGrants(request,env,{verifiedHomeAccount,checkout:kenjiSignupCheckoutQa},world);
          if(!quote.ok)return unavailable();
          const grants=await quote.json();
          const {summary,canCompare}=await (async function readStatusActivity(read, deadline) {
  let best = {summary:'', canCompare:false}, score = -1;
  for (let attempt=0; attempt<2; attempt++) {
    const ms = Math.min(5000, deadline-Date.now());
    if (ms < 500) break;
    try {
      const result = await read(AbortSignal.timeout(ms));
      if (!result || result.headers.get('x-mmd-qa-environment') !== 'isolated-synthetic') return {summary:'', canCompare:false};
      if (!result.ok) {
        if ([502,503,504].includes(result.status)) continue;
        return {summary:'', canCompare:false};
      }
      const data = await result.json();
      if (data.model_calls !== 0 || typeof data.reply !== 'string') return {summary:'', canCompare:false};
      const lines = data.reply.split(/\r?\n/);
      const points = lines.find(s=>/^Points ใช้ได้ \d+ · รอยืนยัน \d+ · หมดอายุ \d+$/.test(s));
      const wallet = lines.find(s=>/^Wallet \d+(?:\.\d+)? บาท$/.test(s));
      const history = lines.find(s=>/^คำขอและประวัติ ทั้งหมด \d+ รายการ · ยืนยันนัด \d+ · ใช้บริการแล้ว \d+$/.test(s));
      const count = [points,wallet,history].filter(Boolean).length;
      if (count > score) {
        score = count;
        best = {summary:[points || 'Points รอตรวจสอบ', wallet || 'Wallet รอตรวจสอบ',
          history || 'คำขอและประวัติ รอตรวจสอบ'].join('\n'), canCompare:!!(points && wallet)};
      }
      if (count === 3) break;
    } catch (error) {
      if (!['TimeoutError','AbortError','TypeError'].includes(error?.name)) break;
    }
  }
  return best;
})(signal=>
            env.KENJI_QA_BFF?.fetch(new Request('https://kenji-qa-bff.internal/__internal/kenji/my-status',{
              method:'POST',headers:{'content-type':'application/json',cookie:'__Host-mmd-qa='+id},
              body:JSON.stringify({command:'MY STATUS'}),redirect:'manual',signal
            })),deadline);
          const reply=confirmedStatusText(grants,world,summary);
          return response(200,{thread,reply,receipt:crypto.randomUUID(),previous:null,reset:false,
            review_required:false,model_calls:0,canCompare});
        } catch {
          return unavailable();
        }
      }
      const message = turn.message.normalize("NFC").trim().replace(/[?？\s]+$/u, "").replace(/(?:ครับ|ค่ะ|คะ)$/u, "").trim();
      const policy = classifyKenjiQaMessage(turn.message);
      let topic = null, prior = null, reply, receipt = crypto.randomUUID(), review = false;
      const p = turn.previous;
      if (p && typeof p.topic === "string" && Object.hasOwn(next, p.topic) && typeof p.receipt === "string" && /^[0-9a-f-]{36}$/.test(p.receipt) && p.signature === await signature(id, world, p.topic, p.receipt))
        prior = p;
      const follow = followUp.test(message);
      const reset = p != null && !prior;
      if (!policy.allowed || policy.capability !== "general_qna") {
        reply = "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E19\u0E35\u0E49\u0E15\u0E49\u0E2D\u0E07\u0E43\u0E2B\u0E49\u0E40\u0E1B\u0E2D\u0E23\u0E4C\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E04\u0E23\u0E31\u0E1A";
        review = true;
      } else {
        topic = faq.find(([, pattern]) => pattern.test(message))?.[0] || follow && prior?.topic || null;
        if (topic) {
          const upstream = await askKenjiQaFaq(topic, env);
          if (!upstream.ok) return response(upstream.status, { error: "qa_answer_unavailable" });
          const answer = await upstream.json();
          receipt = answer.receipt;
          review = answer.review_required;
          reply = follow && !review ? next[topic] : answer.reply;
          if (review) topic = null;
        } else {
          reply = follow ? "\u0E2D\u0E22\u0E32\u0E01\u0E43\u0E2B\u0E49\u0E1C\u0E21\u0E41\u0E19\u0E30\u0E19\u0E33\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E02\u0E2D\u0E07\u0E40\u0E23\u0E37\u0E48\u0E2D\u0E07\u0E44\u0E2B\u0E19\u0E04\u0E23\u0E31\u0E1A" : "\u0E1C\u0E21\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E04\u0E33\u0E16\u0E32\u0E21\u0E19\u0E35\u0E49\u0E04\u0E23\u0E31\u0E1A";
          review = true;
        }
      }
      const previous = topic ? { topic, receipt, signature: await signature(id, world, topic, receipt) } : null;
      console.info(
        JSON.stringify({
          event: "kenji_qa_turn",
          world,
          receipt,
          topic,
          follow_up: follow,
          previous_receipt: follow && prior && topic ? prior.receipt : null,
          review_required: review
        })
      );
      return response(200, { thread, reply, receipt, previous, reset, review_required: review });
    }
  };
}

// staging/kenji-session/preview-entry.mjs
var preview_entry_default = withKenjiSession(original);
export {
  preview_entry_default as default
};
