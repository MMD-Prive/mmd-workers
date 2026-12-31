import { routeMemberFlushProfiles, memberFlushReturnTarget, attachMemberFlushHomeEntry } from './member-flush-presentation.mjs';
import { myMmdProfileReturnTarget } from './my-mmd-home-return.mjs';
function plainHome(url) {
  if (!["/my-mmd", "/my-mmd/", "/my-mmd/home", "/my-mmd/entry"].includes(url.pathname)) return false;
  const allowed = new Map([["view", ["home", "overview", "my_mmd"]], ["lang", ["th", "en", "zh"]]]);
  return [...url.searchParams].every(([k, v]) =>
    url.searchParams.getAll(k).length === 1 && allowed.get(k)?.includes(v));
}
const HOSTS = new Set(["mmdbkk.com", "www.mmdbkk.com"]);
const NEXT_ROOT = "/my-mmd/";
const MEMBERSHIP = "/my-mmd/membership";
const APP_PAGES = new Set(["/my-mmd", NEXT_ROOT, MEMBERSHIP, MEMBERSHIP + "/"]);
const SIGIL_ART = /^\/my-mmd\/my-mmd-next-lv\/sigil-membership\/assets\/(?:(?:standard|premium|vip|svip|black-card|sigil-hero)\.webp|sigil\.svg)$/;
const COOKIE = /(?:^|;\s*)__Host-mmd_liff_session=[^;\s]+/;

// Home and the old preview link use the same approved V Final artifact.
const PREVIEW = "/my-mmd/vfinal-preview";
const PREVIEW_MOUNT = "/my-mmd/_vfinal/";
const PREVIEW_UPSTREAM = "https://my-mmd-vfinal-preview.internal";
const VFINAL_RELEASE = "d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45";
const VFINAL_PREVIOUS_RELEASE = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";
const PREVIEW_FILE = /^(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9_][A-Za-z0-9_.\/-]*$/;

function previewEmpty(status, extra = {}) {
  return new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });
}

async function previewProxy(request, env, upstreamPath, page, release, homeEntry = false) {
  const upstreamUrl = new URL(PREVIEW_UPSTREAM);
  upstreamUrl.pathname = upstreamPath;
  const headers = new Headers();
  const accept = request.headers.get("accept");
  if (accept) headers.set("accept", accept);
  let upstream;
  try {
    upstream = await env.MY_MMD_VFINAL_PREVIEW_ORIGIN.fetch(new Request(upstreamUrl, { method: request.method, headers, redirect: "manual" }));
  } catch {
    return previewEmpty(503);
  }
  if (upstream.headers.get("x-mmd-next-lv-release") !== release || (upstream.status >= 300 && upstream.status < 400)) return previewEmpty(503);
  if (!upstream.ok) return previewEmpty(upstream.status === 404 ? 404 : 503);
  const contentType = upstream.headers.get("content-type") || "application/octet-stream";
  if (page !== /text\/html/i.test(contentType)) return previewEmpty(503);
  let body = request.method === "HEAD" ? null : upstream.body;
  if (page && request.method === "GET") {
    const html = await upstream.text();
    const view = homeEntry ? attachMemberFlushHomeEntry(html) : html;
    body = view.replace(/<head(?:\s[^>]*)?>/i, tag => tag + "<script data-mmd-account-change>(function(){\n  const key='__Secure-mmdAccountChange', channel='mmd-home-account-v2';\n  const labels={black_card:'Black Card',red_card:'Red Card',svip:'SVIP',vip:'VIP',private_premium:'Private Premium',private_standard:'Private Standard',private:'Private',elite:'Elite',public_member:'Member 690',guest_pass:'Guest Pass'};\n  const read=()=>{\n    try {const pair=document.cookie.split(/;\\s*/).find(x=>x.startsWith(key+'='));return pair?pair.slice(key.length+1):''} catch {return ''}\n  };\n  let signal=read(), generation=0, controller, label=null, switching=false, moving=false, queued=false;\n  let wake, labelRetry, observer, cover, note, badge, release;\n  function finish(){if(release){release();release=null}}\n  function draw(){\n    if(switching){\n      if(!cover){\n        cover=document.createElement('section');\n        cover.setAttribute('role','status');\n        cover.setAttribute('aria-live','polite');\n        cover.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#10151d;color:#faf5e9;padding:clamp(22px,6vw,64px);font:16px/1.6 system-ui;overflow-wrap:anywhere';\n        note=document.createElement('div');cover.append(note);\n        document.documentElement.append(cover);\n      }\n      if(document.body&&document.body.style.display!=='none'){document.body.inert=true;document.body.style.setProperty('display','none','important')}\n      const left=signal.startsWith('out-');\n      const message=left?'ออกจากบัญชีเดิมแล้ว • กรุณายืนยัน LINE ในแท็บที่เปิดไว้':label?'กำลังเตรียมพื้นที่ของคุณ':'กำลังตรวจบัญชี MY MMD…';\n      if(note.textContent!==message)note.textContent=message;\n    }\n    const loading=switching?cover:document.querySelector('.loading-preview.is-neutral, [data-view=\"loading\"] .loading-preview');\n    const strip=!switching&&document.querySelector('.next-member-strip small');\n    if(release&&!switching&&!loading&&document.querySelector('[data-view]:not([data-view=\"loading\"])'))finish();\n    if(!label)return;\n    if(loading){\n      if(!badge){\n        badge=document.createElement('div');badge.setAttribute('data-mmd-verified-label','');\n        badge.style.cssText='display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:5px 14px;color:inherit;font:500 17px/1.6 system-ui;overflow-wrap:anywhere;margin:12px auto';\n        const name=document.createElement('bdi'),tier=document.createElement('span');\n        name.textContent=label.name;tier.textContent=label.level;badge.append(name,tier);\n      }\n      if(badge.parentNode!==loading)loading.prepend(badge);\n    }\n    if(strip&&label.name){\n      const name=label.name;\n      if(strip.textContent!==name){\n        strip.textContent=name;strip.title=name;\n        strip.style.cssText+=';display:block;max-width:min(52vw,32ch);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-transform:none';\n      }\n    }\n  }\n  // A full reload may briefly see an unconfirmed session. Keep the native\n  // dashboard intact and re-read only the verified display label.\n  const waits=[850,1800,3500,6500,11000,16000,22000];\n  async function lookup(version,stamp,attempt=0){\n    if(version!==generation||read()!==stamp)return;\n    clearTimeout(labelRetry);\n    const retry=()=>{\n      if(!stamp.startsWith('ready-')||attempt>=waits.length||version!==generation||read()!==stamp)return;\n      labelRetry=setTimeout(()=>lookup(version,stamp,attempt+1),waits[attempt]);\n    };\n    const ctl=controller=new AbortController();\n    const deadline=setTimeout(()=>ctl.abort(),13000);\n    try{\n      const home=location.origin==='https://mmdbkk.com';\n      const reply=await fetch(home?'/my-mmd/entry':'https://mmdbkk.com/member/api/liff/tmib/hiei/account',{\n        method:home?'POST':'GET',mode:home?'same-origin':'cors',credentials:home?'same-origin':'include',\n        headers:home?{'X-MMD-Home-Account':'v1'}:{},cache:'no-store',redirect:'error',signal:ctl.signal\n      });\n      if(!reply.ok){\n        if([401,408,429,500,502,503,504].includes(reply.status))retry();\n        return;\n      }\n      const data=await reply.json();\n      if(version!==generation||read()!==stamp||ctl.signal.aborted||typeof data?.name!=='string'||!Array.isArray(data.tiers))return;\n      const level=Object.keys(labels).filter(k=>data.tiers.includes(k)).map(k=>labels[k]).join(' · ');\n      if(!level)return;\n      label={name:data.name.trim().slice(0,80),level};draw();\n    }catch{retry()}finally{clearTimeout(deadline)}\n  }\n  // Only full dashboard loads wait for a free slot. The verified label never waits.\n  function refresh(){\n    if(queued||moving||document.hidden||!switching||!signal.startsWith('ready-'))return;\n    queued=true;\n    const stamp=signal;\n    const run=async lock=>{\n      if(stamp!==read()||stamp!==signal||moving)return;\n      if(document.hidden){queued=false;return}\n      if(!lock){queued=false;wake=setTimeout(refresh,400+Math.random()*300);return}\n      // A short handoff lets one old tab at a time start its navigation.\n      if(navigator.locks?.request)await new Promise(r=>setTimeout(r,220));\n      if(stamp!==read()||stamp!==signal||moving)return;\n      if(document.hidden){queued=false;return}\n      moving=true;\n      location.replace(location.pathname.endsWith('/_membership')?'/my-mmd/membership':'/my-mmd/');\n    };\n    if(navigator.locks?.request)navigator.locks.request(channel+'-load',{ifAvailable:true},run).catch(()=>run(true));\n    else run(true);\n  }\n  function sync(){\n    const next=read();\n    if(next!==signal&&next){\n      generation++;signal=next;switching=true;queued=false;moving=false;\n      clearTimeout(wake);clearTimeout(labelRetry);finish();controller?.abort();label=null;badge?.remove();badge=null;\n      draw();\n      if(next.startsWith('ready-')){\n        // Show the verified identity before any queued full navigation.\n        queued=true;\n        lookup(generation,next).finally(()=>{\n          if(next!==signal)return;\n          queued=false;refresh();\n        });\n      }\n    }else if(switching){draw();refresh()}\n  }\n  function watch(){\n    if(!document.body)return;\n    if(!observer){\n      observer=new MutationObserver(()=>{if(!switching)draw()});\n      observer.observe(document.body,{childList:true,characterData:true,subtree:true});\n    }\n    sync();draw();\n  }\n  if(signal.startsWith('out-')){switching=true;draw()}\n  else{\n    if(signal.startsWith('ready-')&&navigator.locks?.request){\n      const loading=new Promise(resolve=>{release=resolve});\n      setTimeout(finish,24000);\n      navigator.locks.request(channel+'-load',()=>loading).catch(finish);\n    }\n    lookup(generation,signal);\n  }\n  if(document.body)watch();else document.addEventListener('DOMContentLoaded',watch,{once:true});\n  try{const bus=new BroadcastChannel(channel);bus.onmessage=sync;\n    window.addEventListener('pagehide',()=>bus.close(),{once:true});\n  }catch{}\n  try{window.cookieStore?.addEventListener('change',sync)}catch{}\n  window.addEventListener('pagehide',finish);\n  window.addEventListener('pageshow',sync);\n  window.addEventListener('focus',sync);\n  document.addEventListener('visibilitychange',sync);\n  setInterval(sync,900);\n})();</script>");
  }
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": contentType,
      "cache-control": page ? "private, no-store" : "public, max-age=31536000, immutable",
      "x-mmd-next-lv-release": release,
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

export function isProductionNextLvEnabled(request, env) {
  return env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === "true" &&
    HOSTS.has(new URL(request.url).hostname);
}

function redirect(location) {
  return new Response(null, { status: 303, headers: { location, "cache-control": "private, no-store" } });
}

function verify(membership) {
  return redirect("/member/liff?intent=status" + (membership ? "&view=membership" : ""));
}

// Read only the existing account label. No token, raw profile or privilege decision is returned.
async function verifiedHomeLabel(request, env, url) {
  const origin = request.headers.get("Origin");
  const site = request.headers.get("Sec-Fetch-Site");
  if (origin !== url.origin || (site && site !== "same-origin") || url.search ||
      Number(request.headers.get("content-length") || 0) !== 0 || !isProductionNextLvEnabled(request, env)) return previewEmpty(403);
  const cookie = request.headers.get("cookie") || "";
  if (!COOKIE.test(cookie)) return previewEmpty(401);
  try {
    const reply = await env.MEMBER_PAGES_WORKER.fetch(
      new Request("https://mmdbkk.com/member/api/liff/tmib/hiei/account", {
        method: "GET", redirect: "manual", headers: {origin, cookie, accept:"application/json"},
        signal: AbortSignal.timeout(12000)
      })
    );
    if (!reply.ok) return previewEmpty([401,403].includes(reply.status) ? reply.status : 503);
    const value = await reply.json();
    if (typeof value?.name !== "string" || !Array.isArray(value.tiers) ||
        !value.tiers.every(t => typeof t === "string")) return previewEmpty(503);
    return Response.json({name:value.name, tiers:value.tiers}, {headers:{
      "cache-control":"private, no-store", "vary":"Origin, Cookie",
      "x-content-type-options":"nosniff", "cross-origin-resource-policy":"same-origin"
    }});
  } catch { return previewEmpty(503); }
}

export function routeProductionNextLv(request, env) {
  if (request.method === "POST" && request.headers.get("X-MMD-Home-Account") === "v1") {
    const home = new URL(request.url);
    if (home.pathname === "/my-mmd/entry" && home.origin === "https://mmdbkk.com") return verifiedHomeLabel(request, env, home);
  }
  const profiles = routeMemberFlushProfiles(request, env, {
    enabled: isProductionNextLvEnabled(request, env) && env.MY_MMD_VFINAL_PREVIEW_RELEASE === VFINAL_RELEASE &&
      typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch === "function",
    assetBase: PREVIEW_MOUNT + VFINAL_RELEASE,
  });
  if (profiles) return profiles;
  const url = new URL(request.url);
  if (!HOSTS.has(url.hostname)) return null;
  const path = url.pathname;
  const alias = path === PREVIEW || path === PREVIEW + "/";
  const entry = path === "/my-mmd/entry" || path === "/my-mmd/home";
  const asset = path.startsWith(PREVIEW_MOUNT);
  const oldAsset = SIGIL_ART.test(path) || path.startsWith("/my-mmd/_next-assets/") || path === "/my-mmd/hype-l15.webp";
  if (!APP_PAGES.has(path) && !alias && !entry && !asset && !oldAsset) return null;
  // These links belong to the booking-session and Care Back handlers.
  if (!asset && !alias && !oldAsset) {
    if (url.searchParams.has("session_id")) return null;
    const ordinary = isProductionNextLvEnabled(request, env) && ["GET", "HEAD"].includes(request.method) && plainHome(url);
    if (!ordinary && /(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get("cookie") || "")) return null;
  }
  if (!["GET", "HEAD"].includes(request.method)) return previewEmpty(405, { allow: "GET, HEAD" });
  if (oldAsset) return previewEmpty(410);
  if (!isProductionNextLvEnabled(request, env) || env.MY_MMD_VFINAL_PREVIEW_RELEASE !== VFINAL_RELEASE ||
      typeof env.MY_MMD_VFINAL_PREVIEW_ORIGIN?.fetch !== "function") return previewEmpty(503);
  if (asset) {
    const previousPrefix = PREVIEW_MOUNT + VFINAL_PREVIOUS_RELEASE + "/";
    const previousFile = path.startsWith(previousPrefix) ? path.slice(previousPrefix.length) : "";
    if (previousFile === "_home" || previousFile === "_membership") {
      const member = previousFile === "_membership";
      if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
      return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + "/" + previousFile + url.search);
    }
    const prefix = PREVIEW_MOUNT + VFINAL_RELEASE + "/";
    const file = path.startsWith(prefix) ? path.slice(prefix.length) : "";
    if (file === "_home" || file === "_membership") {
      const member = file === "_membership";
      if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
      return previewProxy(request, env, member ? "/membership" : "/", true, VFINAL_RELEASE, !member);
    }
    const version = url.searchParams.get("v");
    if (url.search && ([...url.searchParams.keys()].length !== 1 || !/^[a-zA-Z0-9_.-]{1,80}$/.test(version || ""))) return previewEmpty(404);
    if (!PREVIEW_FILE.test(file)) return previewEmpty(404);
    return previewProxy(request, env, "/" + file, false, VFINAL_RELEASE);
  }
  const view = url.searchParams.get("view");
  const member = path === MEMBERSHIP || path === MEMBERSHIP + "/" || view === "membership";
  if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);
  if (member && (path !== MEMBERSHIP || view !== "membership")) return redirect(MEMBERSHIP + "?view=membership");
  if (!member && path !== NEXT_ROOT) return redirect(NEXT_ROOT + (view ? "?" + new URLSearchParams({view}) : ""));
  return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + (member ? "/_membership" : "/_home") + url.search);
}

export function nextLvLiffTarget(request, env, state) {
  if (!isProductionNextLvEnabled(request, env)) return "";
  const url = new URL(request.url);
  if (!["/member/liff", "/member/liff/"].includes(url.pathname)) return "";
  const read = (key) => url.searchParams.get(key) ?? state.get(key) ?? "";
  const intent = read("intent") || read("liff_intent");
  if (intent !== "status" || read("campaign") || read("promo_code") || read("code")) return "";
  const view = read("view");
  const target = read("return_to");
  const profileTarget = memberFlushReturnTarget(target);
  if (profileTarget && myMmdProfileReturnTarget(request, true) === profileTarget) return profileTarget;
  if (target === PREVIEW || target === PREVIEW + "/") return NEXT_ROOT;
  if (!["", "/", NEXT_ROOT, "/my-mmd/entry", "/my-mmd/home", MEMBERSHIP].includes(target)) return "";
  if (!["", "home", "overview", "my_mmd", "membership"].includes(view)) return "";
  return target === MEMBERSHIP || view === "membership" ? MEMBERSHIP : NEXT_ROOT;
}

const PROFILE = '      renderProfile(payload.data || {}, response.headers.get("x-mmd-member-display-authority") || "", response.headers.get("x-mmd-brand-authority") || "");';
const EXISTING = '        introContinue.setAttribute("aria-expanded", "true");\n        void hydrateMemberHome();';

export function attachProductionNextLvReturn(html, target) {
  const profileTarget = memberFlushReturnTarget(target);
  if (target !== NEXT_ROOT && target !== MEMBERSHIP && target !== PREVIEW && !profileTarget) return html;
  // The deployed LINE callback verifies the profile before navigating to entryPath.
  const deployedEntry = 'const config = {"liffId":"2010862595-yT4DCEMc","entryPath":"/my-mmd/entry"';
  if (html.indexOf(deployedEntry) >= 0 && html.indexOf(deployedEntry) === html.lastIndexOf(deployedEntry)) {
    const entry = profileTarget || (target === PREVIEW ? PREVIEW : target === MEMBERSHIP ? "/my-mmd/entry?view=membership" : "/my-mmd/entry");
    return html.replace(deployedEntry, deployedEntry.replace('"/my-mmd/entry"', JSON.stringify(entry)));
  }
  if (html.includes("mmd-production-next-lv-return") ||
      ![PROFILE, EXISTING].every((anchor) => html.indexOf(anchor) >= 0 && html.indexOf(anchor) === html.lastIndexOf(anchor))) return html;
  const navigate = `window.location.replace(${JSON.stringify(target)});`;
  // Existing sessions leave only after the original entrance flow accepts
  // the already verified profile. New sessions leave after readProfile passes.
  return html
    .replace(EXISTING, EXISTING.replace("void hydrateMemberHome();", `${navigate} return;`))
    .replace(PROFILE, `      // mmd-production-next-lv-return\n      if (appEntered) { ${navigate} return payload.data || {}; }\n${PROFILE}`);
}
